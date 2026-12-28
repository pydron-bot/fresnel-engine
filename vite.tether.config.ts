import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildId, standalonePwa } from './scripts/standalone-pwa';
import { defineConfig, type Plugin } from 'vite';
import { tetherArenas } from './scripts/tether-arenas.ts';
import { tetherRoomVersion } from './scripts/tether-room-version.ts';

const root = resolve(__dirname, 'examples/tethered');
const release = JSON.parse(readFileSync(resolve(root, 'release.json'), 'utf8'));
const engine = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));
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
          .replace(/<a\b[^>]*href="\.\.\/(?:index|studio\/home)\.html"[^>]*>[\s\S]*?<\/a\s*>/g, '');
        if (ctx.server) return page;
        return page.replace(
          '</head>',
          '\n    <script type="module" src="../standalone/register.ts"></script>\n  </head>',
        );
      },
    },
  };
}
export default defineConfig({
  root,
  base: './',
  publicDir: resolve(__dirname, 'examples/public/assets/tethered'),
  appType: 'mpa',
  plugins: [tetherArenas(root), standalone(), standalonePwa(root, 'tether', release.version)],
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
