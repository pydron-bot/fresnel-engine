import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { offlineWorkerSource } from '../offline/worker';

/** A web app manifest: name, icons, `display`, `orientation` … written as given. */
export type WebManifest = Record<string, unknown>;

export interface OfflineAppOptions {
  /** Names the game's caches, e.g. `storm-rescue`. Two games on one origin need two ids. */
  id: string;
  /** Release number, part of the cache name. */
  version: string;
  /** The web app manifest, or a path to one. It is written to `manifest.webmanifest` and linked from the page. */
  manifest: WebManifest | string;
  /** Files that should not be stored for offline play, by path in the build (e.g. source maps). */
  exclude?: (path: string) => boolean;
}

/** The part of Vite's `Plugin` this uses, so the package needs no Vite types. Goes straight into `plugins`. */
export interface OfflineAppPlugin {
  name: string;
  apply: 'build';
  transformIndexHtml(): { tag: string; attrs: Record<string, string>; injectTo: 'head' }[];
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): string }): void;
  writeBundle(options: { dir?: string }): void;
}

/**
 * Vite plugin: writes the manifest and a service worker that stores every file of the build, so the game starts
 * without a network. Call `installOffline()` from `fresnel-engine/offline` in the game.
 */
export function offlineApp(opts: OfflineAppOptions): OfflineAppPlugin {
  return {
    name: opts.id + '-offline',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' }];
    },
    generateBundle() {
      const source = typeof opts.manifest === 'string' ? readFileSync(opts.manifest, 'utf8') : JSON.stringify(opts.manifest, null, 2);
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source });
    },
    writeBundle(options) {
      if (!options.dir) throw new Error('Offline installation requires a build directory');
      const out = options.dir;
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => path !== 'sw.js' && !opts.exclude?.(path))
        .sort();
      // Changes to the engine, game, static art or worker rotate the cache,
      // even for a second build of the same game release.
      const hash = createHash('sha256').update(offlineWorkerSource({ id: opts.id, revision: '', files }));
      for (const path of files) hash.update(path).update(readFileSync(resolve(out, path)));
      const revision = opts.version + '-' + hash.digest('hex').slice(0, 16);
      writeFileSync(resolve(out, 'sw.js'), offlineWorkerSource({ id: opts.id, revision, files }));
    },
  };
}
