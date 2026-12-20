import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

export function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

export function standalonePwa(root: string, game: 'curbside' | 'tether', version: string): Plugin {
  return {
    name: game + '-offline',
    apply: 'build',
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' }];
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'manifest.webmanifest',
        source: readFileSync(resolve(root, 'manifest.webmanifest'), 'utf8'),
      });
    },
    writeBundle(options) {
      if (!options.dir) throw new Error('Offline installation requires a build directory');
      const out = options.dir;
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => path !== 'sw.js')
        .sort();
      const source = readFileSync(resolve(root, '../standalone/sw.template.js'), 'utf8').replace('__GAME__', game);
      // Changes to the engine, game, static art or worker rotate the cache,
      // even for a second build of the same game release.
      const hash = createHash('sha256').update(source);
      for (const path of files) hash.update(path).update(readFileSync(resolve(out, path)));
      const revision = version + '-' + hash.digest('hex').slice(0, 16);
      writeFileSync(
        resolve(out, 'sw.js'),
        source.replace('__REVISION__', revision).replace('__PRECACHE__', JSON.stringify(files)),
      );
    },
  };
}
