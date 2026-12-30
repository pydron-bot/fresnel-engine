import { readDirectory, unpack } from '../../../src/experimental/zipReader';
import { pathProblem } from '../../../src/experimental/projectManifest';
import { decodeAsset } from '../../../src/experimental/worldAssets';
import { parseGlb } from '../../../src/experimental/glb';
import { dimensions } from '../../../src/experimental/materialsShelf/pictures';

export const exportLimit = 384 * 1024 * 1024;
export type Finding = { level: 'error' | 'warning'; path: string; advice: string };
type Files = ReadonlyMap<string, ArrayBuffer>;
const text = (bytes: ArrayBuffer) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

/** Check a Studio download locally. The ZIP reader bounds inflation and checks CRCs. */
export async function checkDownload(blob: Blob, single: boolean) {
  if (blob.size > exportLimit) throw Error('Choose a game under 384 MiB. Reduce the models and audio first.');
  if (single) return preflight(new Map([['index.html', await blob.arrayBuffer()]]));
  const files = new Map<string, ArrayBuffer>();
  let left = exportLimit;
  for (const item of await readDirectory(blob)) {
    if (item.path.endsWith('/')) continue;
    if (files.has(item.path)) throw Error('Duplicate file “' + item.path + '”. Make a clean ZIP.');
    files.set(item.path, await unpack(blob, item, left));
    left -= item.size;
  }
  return preflight(files);
}

/** Inspect Studio's generated page, without executing scripts, loading URLs or mounting DOM. */
export function preflight(files: Files) {
  const findings: Finding[] = [];
  const report = (path: string, advice: string, level: Finding['level'] = 'error') =>
    findings.push({ level, path, advice });
  const texture = (path: string, bytes: Uint8Array) => {
    try {
      const { width, height } = dimensions(bytes);
      if (!width || !height) throw Error();
      if (Math.max(width, height) > 2048)
        report(
          path,
          width + ' × ' + height + ' pixels. Resize the long edge to 2048 or less for phones and re-export.',
          'warning',
        );
    } catch {
      report(
        path,
        'Could not read this image size. Check the original texture or export PNG, JPEG or WebP.',
        'warning',
      );
    }
  };
  const names = new Map<string, string>();
  const leaves = new Map<string, string>();
  for (const [path, data] of files) {
    const problem = pathProblem(path);
    if (problem) report(path, 'Rename this file before publishing. ' + problem + '.');
    const key = path.toLowerCase();
    if (names.has(key)) report(path, 'Rename one of the two files that differ only in case.');
    names.set(key, path);
    leaves.set(key.split('/').pop()!, path);
    if (/\.(png|jpe?g|webp)$/i.test(path)) texture(path, new Uint8Array(data));
  }
  const requireFile = (url: string, from: string) => {
    const raw = url.split(/[?#]/)[0];
    let path = '';
    try {
      path = decodeURIComponent(raw).replace(/^\.\//, '');
    } catch {
      /* invalid path below */
    }
    if (pathProblem(path)) {
      report(
        from,
        'Replace “' +
          url.slice(0, 160) +
          '” with a relative path inside the game folder, such as ./player.js.',
      );
      return;
    }
    const file = files.get(path);
    if (!file?.byteLength) {
      const found = names.get(path.toLowerCase()) ?? leaves.get(path.split('/').pop()!.toLowerCase());
      report(
        path,
        file
          ? 'This file is empty. Restore it from a fresh export.'
          : found
            ? 'Found “' + found + '”. Move or rename it to “' + path + '”, matching case.'
            : 'Missing file referenced by ' + from + '. Restore it from the same export.',
      );
      return;
    }
    return file;
  };
  const page = requireFile('index.html', 'the web host');
  if (!page) return findings;
  let html: string;
  try {
    html = text(page);
  } catch {
    report('index.html', 'Save this page as UTF-8 or export the game again.');
    return findings;
  }
  // The payload comes before the player. Do not scan JS strings for HTML references.
  const marker = '<script type="application/json" id="data">';
  const start = html.indexOf(marker);
  const end = html.indexOf('</script>', start + marker.length);
  if (start < 0 || end < 0) {
    report('index.html', 'Missing Studio game data. Choose the playable export from Publish game.');
    return findings;
  }
  const head = html.slice(0, start);
  if (/<base\b/i.test(head))
    report('index.html', 'Remove the base tag so the player loads from this folder.');
  if (/<script\b/i.test(head)) report('index.html', 'Move the player script after the game data.');
  const boot = html.slice(end + 9).trimStart();
  const external = /^<script\s+src=["']([^"']*)["']\s*>\s*<\/script>/i.exec(boot);
  if (external) {
    requireFile(external[1], 'index.html');
    if (external[1] !== './player.js' && external[1] !== 'player.js')
      report('index.html', 'Keep the player at ./player.js beside index.html and restore its script tag.');
  } else if (!/^<script>\s*[^<\s]/i.test(boot))
    report('index.html', 'Restore the player script immediately after the game data.');
  let manifest = false;
  for (const [, url] of head.matchAll(/<(?:link|img)\b[^>]*?\s(?:src|href)=["']([^"']*)["']/gi)) {
    if (url.startsWith('data:')) continue;
    const data = requireFile(url, 'index.html');
    if (!url.endsWith('.webmanifest')) continue;
    manifest = true;
    requireFile('sw.js', 'the installable app');
    if (data)
      try {
        const app = JSON.parse(text(data));
        if (app.start_url !== './' || app.scope !== './')
          report(url, 'Set start_url and scope to ./ for a game hosted in its own folder.');
        if (!Array.isArray(app.icons) || !app.icons.length) throw Error();
        for (const icon of app.icons) requireFile(icon.src, url);
      } catch {
        report(url, 'Restore the app manifest and icons from the installable export.');
      }
  }
  if (!manifest && (files.has('game.webmanifest') || files.has('sw.js')))
    report('index.html', 'Restore the manifest link or start with an empty folder for a web export.');
  try {
    const game = JSON.parse(html.slice(start + marker.length, end));
    if (!game.models || typeof game.models !== 'object' || Array.isArray(game.models)) throw Error();
    for (const model of Object.values(game.models) as { name: string; bytes: string }[]) {
      try {
        const glb = decodeAsset(model.bytes);
        const { doc, binByteOffset } = parseGlb(glb);
        const views = doc.bufferViews as { byteOffset?: number; byteLength: number }[];
        for (const [i, img] of ((doc.images ?? []) as { bufferView: number }[]).entries()) {
          if (binByteOffset === null) throw Error();
          const v = views[img.bufferView];
          texture(
            model.name + ' · image ' + (i + 1),
            new Uint8Array(glb, binByteOffset + (v.byteOffset ?? 0), v.byteLength),
          );
        }
      } catch {
        report(String(model?.name ?? 'Model'), 'Repair the embedded GLB in Studio and export again.');
      }
    }
  } catch {
    report('index.html', 'Restore the game data from a fresh export. Its JSON or model list is incomplete.');
  }
  return findings;
}
