#!/usr/bin/env node
/**
 * Compare fixed scenes with their approved pictures (after `npm run build:demo`).
 *
 *   npm run test:visual -- [--only=curbside-city,bay] [--skip=curbside-city-high] [--backend=webgpu|webgl|both] [--shard=1/2]
 *                          [--approve[=all]] [--out=visual-diffs] [--dist=dist-demo] [--keep=dir: every picture, as PNG]
 *
 * A picture that differs fails the run and leaves `<out>/<scene>-<renderer>.png`: approved, now and where they differ,
 * side by side, and the new picture next to it as `.webp`. Look at it. If the change is meant, run again with
 * `--approve`, or copy the `.webp` to `scripts/visual/approved/`, and commit it. Pictures that still match are kept;
 * `--approve=all` renews those too, when small changes have added up.
 * `npm run test:visual:self` proves the comparison notices a missing model and a broken material.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { blank, compare, LIMITS } from './compare.mjs';
import { PAGES } from './scenes.mjs';
import { grab, held, holdStill, redrawWith, reseed, step } from './still.mjs';

/** The window, unless a scene asks for another. */
const VIEW = { width: 480, height: 270 };
/** The width pictures are compared and kept at. */
export const WIDTH = 480;
const APPROVED = fileURLToPath(new URL('./approved/', import.meta.url));

/** Serve a built showcase on a free port. */
export async function serve(dist = 'dist-demo') {
  const outDir = resolve(dist);
  if (!existsSync(`${outDir}/index.html`)) throw new Error(`${dist} is not built: run npm run build:demo first`);
  const server = await preview({ logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 0, strictPort: false } });
  return { url: server.resolvedUrls.local[0], close: () => server.close() };
}

/** Open a scene's page with the clock held, and wait until it is ready. */
export async function open(browser, base, scene, backend, { before } = {}) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, serviceWorkers: 'block', ...scene.context });
  const page = await context.newPage();
  page.setDefaultTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.split('\n')[0]));
  // three only writes this down, and leaves out what it was for.
  page.on('console', (m) => void (/pipeline creation failed/.test(m.text()) && errors.push(m.text().split('\n')[0].slice(0, 300))));
  await holdStill(page, scene);
  await before?.(page);
  try {
    await page.goto(`${base}${scene.path}?${scene.query}${backend === 'webgl' ? '&backend=webgl&webgl' : ''}`);
    await held(page);
  } catch (e) {
    // A page that never gets ready has usually said why.
    throw new Error([String(e).split('\n')[0], ...errors].join('; '));
  }
  return { page, errors, close: () => context.close() };
}

/** Put one shot's scene in place and read it. */
export async function shoot(page, shot, backend, { fault } = {}) {
  await reseed(page);
  if (shot.pose) await page.evaluate(shot.pose, shot.arg ?? null);
  if (shot.until) {
    // The frame that sees what `pose` asked for. What is built then draws random numbers, as many as there is to build.
    await step(page, 1, 0);
    await page.waitForFunction(shot.until, null, { polling: 250 });
    await reseed(page);
  }
  await redrawWith(page, shot.redraw);
  await fault?.(page);
  await step(page, shot.frames);
  await step(page, shot.settle ?? 4, 0);
  const picture = await grab(page, WIDTH, shot.moving ? 1000 / 60 : 0);
  // Pages fall back to WebGL 2 by themselves, and it looks the same: that would pass for a WebGPU picture.
  if (picture.backend !== backend) throw new Error(`${picture.backend} drew this, not ${backend}`);
  return picture;
}

/** A blank page that reads, writes and lays out pictures: the browser has the codecs, so no image library is needed. */
export async function studio(browser) {
  const page = await browser.newPage();
  await page.evaluate(() => {
    const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
    const toBase64 = (bytes) => {
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    };
    const toBytes = (text) => Uint8ClampedArray.from(atob(text), (c) => c.charCodeAt(0));
    const paint = ({ data, width, height }) => {
      const c = canvas(width, height);
      c.getContext('2d').putImageData(new ImageData(toBytes(data), width, height), 0, 0);
      return c;
    };
    const file = async (c, type, quality) => toBase64(new Uint8Array(await (await new Promise((r) => c.toBlob(r, type, quality))).arrayBuffer()));
    window.pictures = {
      async read(text) {
        const image = await createImageBitmap(new Blob([toBytes(text)]));
        const c = canvas(image.width, image.height);
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(image, 0, 0);
        return { data: toBase64(g.getImageData(0, 0, c.width, c.height).data), width: c.width, height: c.height };
      },
      write: (picture, type, quality) => file(paint(picture), type, quality),
      sheet(title, columns, at) {
        const [w, h] = [columns[0].picture.width, columns[0].picture.height];
        const c = canvas(columns.length * (w + 12) + 12, h + 66);
        const g = c.getContext('2d');
        g.fillStyle = '#15181d';
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#e8ecf1';
        g.font = '15px system-ui, sans-serif';
        g.fillText(title, 12, 22);
        columns.forEach(({ label, picture }, i) => {
          const x = 12 + i * (w + 12);
          g.fillStyle = '#9aa7b4';
          g.fillText(label, x, 46);
          g.drawImage(paint(picture), x, 54);
          if (at) {
            g.strokeStyle = '#ffd166';
            g.lineWidth = 2;
            g.strokeRect(x + at.x - 4, 54 + at.y - 4, at.size + 8, at.size + 8);
          }
        });
        return file(c, 'image/png');
      },
    };
  });
  const pack = (p) => ({ data: Buffer.from(p.data.buffer, p.data.byteOffset, p.data.byteLength).toString('base64'), width: p.width, height: p.height });
  return {
    async read(path) {
      const p = await page.evaluate((text) => window.pictures.read(text), readFileSync(path).toString('base64'));
      return { ...p, data: new Uint8ClampedArray(Buffer.from(p.data, 'base64')) };
    },
    async write(path, picture, type = 'image/png', quality) {
      const text = await page.evaluate(([p, t, q]) => window.pictures.write(p, t, q), [pack(picture), type, quality]);
      writeFileSync(path, Buffer.from(text, 'base64'));
    },
    async sheet(path, title, expected, actual, result) {
      const columns = [
        { label: 'approved', picture: pack(expected) },
        { label: 'now', picture: pack(actual) },
        { label: 'difference', picture: pack(result.difference) },
      ];
      const text = await page.evaluate(([t, c, at]) => window.pictures.sheet(t, c, at), [title, columns, { ...result.at, size: 12 }]);
      writeFileSync(path, Buffer.from(text, 'base64'));
    },
    close: () => page.close(),
  };
}

export const percent = (x) => `${(100 * x).toFixed(2)}%`;
export const approvedPath = (name) => `${APPROVED}${name}.webp`;

async function main() {
  const args = Object.fromEntries(
    process.argv.slice(2).map((a) => {
      const [key, value] = a.replace(/^--/, '').split('=');
      return [key, value ?? 'true'];
    }),
  );
  const only = args.only?.split(',');
  const skip = args.skip?.split(',') ?? [];
  const [part, parts] = (args.shard ?? '1/1').split('/').map(Number);
  const backends = !args.backend || args.backend === 'both' ? ['webgpu', 'webgl'] : [args.backend];
  const pages = PAGES.filter((p) => !skip.includes(p.name) && (!only || only.some((o) => p.name.startsWith(o)))).filter((_, i) => i % parts === part - 1);
  if (!pages.length) throw new Error(`no scene matches --only=${args.only ?? ''} --shard=${args.shard ?? ''}`);
  const out = resolve(args.out ?? 'visual-diffs');
  const approve = args.approve !== undefined;
  mkdirSync(APPROVED, { recursive: true });
  const server = await serve(args.dist);
  let failed = 0;
  const fail = (name, why) => {
    failed++;
    console.log(`FAIL ${name}: ${why}`);
  };
  /** The form pictures are approved in; a shot that is `exact`, without loss. */
  const keep = (pictures, path, picture, shot) => pictures.write(path, picture, 'image/webp', shot.exact ? 1 : 0.86);
  try {
    for (const backend of backends)
      for (const scene of pages) {
        // A browser each: the software renderer gives up after many heavy pages in one process.
        const browser = await launchGpuBrowser('vulkan');
        const t0 = Date.now();
        try {
          const pictures = await studio(browser);
          const { page, errors } = await open(browser, server.url, scene, backend);
          for (const shot of scene.shots) {
            const name = `${scene.name}-${shot.name}-${backend}`;
            const now = await shoot(page, shot, backend);
            const path = approvedPath(name);
            const known = existsSync(path);
            const before = known ? await pictures.read(path) : null;
            const resized = before && (before.width !== now.width || before.height !== now.height);
            const result = before && !resized && compare(before, now, scene.limits);
            const numbers = result
              ? `${percent(result.area)} changed, worst block ${percent(result.block)}, mean ${result.mean.toFixed(4)}`
              : resized
                ? `${before.width}×${before.height} approved, now ${now.width}×${now.height}`
                : 'nothing approved yet';
            if (blank(now)) {
              mkdirSync(out, { recursive: true });
              if (result) await pictures.sheet(`${out}/${name}.png`, `${name} · blank`, before, now, result);
              else await pictures.write(`${out}/${name}.png`, now);
              fail(name, `the picture is blank; see ${out}/${name}.png`);
            } else if (approve) {
              if (result?.same && args.approve !== 'all') console.log(`ok   ${name}: ${numbers}, kept`);
              else {
                await keep(pictures, path, now, shot);
                console.log(`new  ${name}: ${numbers}`);
              }
            } else if (!result) {
              mkdirSync(out, { recursive: true });
              await pictures.write(`${out}/${name}.png`, now);
              await keep(pictures, `${out}/${name}.webp`, now, shot);
              fail(name, `${numbers}; see ${out}/${name}.png`);
            } else if (!result.same) {
              mkdirSync(out, { recursive: true });
              const { area, block } = { ...LIMITS, ...scene.limits };
              await pictures.sheet(`${out}/${name}.png`, `${name} · ${numbers} (limits ${percent(area)} and ${percent(block)})`, before, now, result);
              await keep(pictures, `${out}/${name}.webp`, now, shot);
              fail(name, `${numbers}; see ${out}/${name}.png`);
            } else console.log(`ok   ${name}: ${numbers}`);
            if (args.keep) {
              mkdirSync(args.keep, { recursive: true });
              await pictures.write(`${args.keep}/${name}.png`, now);
            }
          }
          for (const e of new Set(errors)) fail(`${scene.name}-${backend}`, `page error: ${e}`);
        } catch (e) {
          fail(`${scene.name}-${backend}`, String(e).split('\n')[0]);
        } finally {
          await browser.close();
        }
        console.log(`     ${scene.name} on ${backend}: ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      }
  } finally {
    await server.close();
  }
  console.log(failed ? `\n${failed} failed` : `\nevery picture ${approve ? 'approved' : 'matches'}`);
  process.exitCode = failed ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
