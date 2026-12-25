import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { offlineWorkerSource } from '../offline/worker';
import { installScreenshots, manifestProblems, type WebManifest } from './manifest';

export interface OfflineAppOptions {
  /** Names the game's caches, e.g. `storm-rescue`. Two games on one origin need two ids. */
  id: string;
  /** Release number, part of the cache name. */
  version: string;
  /** The web app manifest, or a path to one. It is written to `manifest.webmanifest` and linked from the page. */
  manifest: WebManifest | string;
  /**
   * Files that should not be stored for offline play, by path in the build (e.g. source maps). The manifest's
   * screenshots never are.
   */
  exclude?: (path: string) => boolean;
}

interface HeadTag {
  tag: string;
  attrs: Record<string, string>;
  injectTo: 'head';
}

/** The part of Vite's `Plugin` this uses, so the package needs no Vite types. Goes straight into `plugins`. */
export interface OfflineAppPlugin {
  name: string;
  apply: 'build';
  transformIndexHtml(html: string): HeadTag[];
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): string }): void;
  writeBundle(options: { dir?: string }): void;
}

/**
 * Vite plugin: writes the manifest and a service worker that stores every file of the build, so the game starts
 * without a network. The page gets the manifest's name, colour and 180×180 icon as the tags an iPhone reads, where it
 * has none of its own. Prints what is missing for a whole app. Call `installOffline()` from `fresnel-engine/offline`
 * in the game.
 */
export function offlineApp(opts: OfflineAppOptions): OfflineAppPlugin {
  const source = (): string => (typeof opts.manifest === 'string' ? readFileSync(opts.manifest, 'utf8') : JSON.stringify(opts.manifest, null, 2));
  return {
    name: opts.id + '-offline',
    apply: 'build',
    transformIndexHtml(html) {
      const manifest = JSON.parse(source()) as WebManifest;
      const tags: HeadTag[] = [{ tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' }];
      const add = (tag: string, key: string, name: string, attr: string, value: unknown): void => {
        if (typeof value === 'string' && !new RegExp(`${key}=["']?${name}\\b`).test(html)) tags.push({ tag, attrs: { [key]: name, [attr]: value }, injectTo: 'head' });
      };
      const icons = (manifest.icons as { src: string; sizes: string }[] | undefined) ?? [];
      add('meta', 'name', 'theme-color', 'content', manifest.theme_color);
      add('meta', 'name', 'apple-mobile-web-app-capable', 'content', 'yes'); // iOS shows a launch picture (`drawLaunchImages`) only with it.
      add('meta', 'name', 'apple-mobile-web-app-title', 'content', manifest.short_name ?? manifest.name);
      add('link', 'rel', 'apple-touch-icon', 'href', icons.find((icon) => icon.sizes === '180x180')?.src);
      return tags;
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: source() });
    },
    writeBundle(options) {
      if (!options.dir) throw new Error('Offline installation requires a build directory');
      const out = options.dir;
      const manifest = JSON.parse(source()) as WebManifest;
      const shots = new Set(installScreenshots(manifest));
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => path !== 'sw.js' && !shots.has(path) && !opts.exclude?.(path))
        .sort();
      for (const problem of manifestProblems(manifest, (path) => (existsSync(resolve(out, path)) ? readFileSync(resolve(out, path)) : null))) console.warn(`[${opts.id}] not a whole app: ${problem}`);
      // Changes to the engine, game, static art or worker rotate the cache,
      // even for a second build of the same game release.
      const hash = createHash('sha256').update(offlineWorkerSource({ id: opts.id, revision: '', files }));
      const sizes: number[] = [];
      for (const path of files) {
        const body = readFileSync(resolve(out, path));
        sizes.push(body.byteLength);
        hash.update(path).update(body);
      }
      const revision = opts.version + '-' + hash.digest('hex').slice(0, 16);
      writeFileSync(resolve(out, 'sw.js'), offlineWorkerSource({ id: opts.id, revision, files, sizes }));
    },
  };
}
