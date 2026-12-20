import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { tetherRoomVersion } from './scripts/tether-room-version.ts';

const root = resolve(__dirname, 'examples/tethered');
const release = JSON.parse(readFileSync(resolve(root, 'release.json'), 'utf8'));
const engine = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
function buildId() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'local';
  }
}

function standalone(): Plugin {
  return {
    name: 'tether-standalone',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // Keep the shared hub's HTML intact. Every link in the standalone
        // version stays within the installation, even under nested prefixes.
        const page = html
          .replaceAll('../assets/tethered/', '/')
          .replace(/<a\b[^>]*href="\.\.\/index\.html"[^>]*>[\s\S]*?<\/a\s*>/g, '');
        if (ctx.server) return page;
        return page.replace(
          '</head>',
          '\n    <script type="module" src="./src/standalone.ts"></script>\n  </head>',
        );
      },
    },
  };
}
function offline(): Plugin {
  return {
    name: 'tether-offline',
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
      if (!options.dir) throw new Error('TETHER requires a build directory');
      const out = options.dir;
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => path !== 'sw.js')
        .sort();
      const source = readFileSync(resolve(root, 'src/sw.template.js'), 'utf8');
      // Changes to the engine, game, static art or worker rotate the cache,
      // even for a second build of the same game release.
      const hash = createHash('sha256').update(source);
      for (const path of files) hash.update(path).update(readFileSync(resolve(out, path)));
      const revision = release.version + '-' + hash.digest('hex').slice(0, 16);
      writeFileSync(
        resolve(out, 'sw.js'),
        source.replace('__REVISION__', revision).replace('__PRECACHE__', JSON.stringify(files)),
      );
    },
  };
}

export default defineConfig({
  root,
  base: './',
  publicDir: resolve(__dirname, 'examples/public/assets/tethered'),
  appType: 'mpa',
  plugins: [standalone(), offline()],
  define: {
    __VERSION__: JSON.stringify(release.version),
    __TETHER_RULES__: JSON.stringify(tetherRoomVersion()),
    __BUILD__: JSON.stringify('Fresnel ' + engine.version + ' · ' + buildId()),
    'import.meta.env.TETHER_STANDALONE': true,
  },
  server: { port: 5178, fs: { allow: [__dirname] } },
  preview: { port: 4178 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: resolve(__dirname, 'dist-tether'),
    emptyOutDir: true,
    rollupOptions: {
      input: Object.fromEntries(
        ['index', 'editor', 'lab', 'anim'].map((name) => [name, resolve(root, name + '.html')]),
      ),
    },
  },
});
