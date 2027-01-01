import { gameAsset } from './scripts/assets/ship.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { buildId, standalonePwa } from './scripts/standalone-pwa';

const root = resolve(__dirname, 'examples/curbside-city');
const publicDir = resolve(__dirname, 'examples/public');
const release = JSON.parse(readFileSync(resolve(root, 'release.json'), 'utf8'));
const engine = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'));

function standalone(): Plugin {
  return {
    name: 'curbside-standalone',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = html
          .replace(/<a\b[^>]*href="\.\.\/index\.html"[^>]*>[\s\S]*?<\/a\s*>/g, '')
          .replace('<title>Curbside City — Powered by Fresnel Engine</title>', '<title>Curbside</title>')
          .replace(
            'Fresnel Engine v%VITE_APP_VERSION%',
            'Curbside v' + release.version + ' · Fresnel Engine v' + engine.version,
          )
          .replaceAll('%VITE_APP_VERSION%', release.version)
          .replace(
            '<link rel="icon" href="data:," />',
            [
              '<link rel="apple-touch-icon" href="./icons/apple-touch-icon.png" />',
              '<link rel="icon" sizes="32x32" href="./icons/favicon-32.png" />',
            ].join('\n    '),
          );
        if (ctx.server) return page;
        return page.replace(
          '</head>',
          '\n    <script type="module" src="../standalone/register.ts"></script>\n  </head>',
        );
      },
    },
    generateBundle(_options, bundle) {
      // The models on trial are for the web page only. The import is gone from the game here, but not the file it named.
      for (const [name, file] of Object.entries(bundle)) if (file.type === 'chunk' && file.facadeModuleId?.endsWith('/visitors.ts')) delete bundle[name];
      // Runtime loaders address these directories by name. Only ship this
      // game's maps, models and effects, including the WebP fallback.
      for (const [base, folder] of [
        [root, 'icons'],
        [root, 'screenshots'],
        [publicDir, 'assets/curbside'],
        [publicDir, 'assets/vfx/sfxlab'],
        [publicDir, 'assets/render-lab/basis'],
      ]) {
        for (const entry of readdirSync(resolve(base, folder), { recursive: true, withFileTypes: true })) {
          if (!entry.isFile()) continue;
          // Vite already emits the two icons referenced directly in HTML.
          if (folder === 'icons' && !entry.name.startsWith('icon-')) continue;
          const path = resolve(entry.parentPath, entry.name);
          this.emitFile({
            type: 'asset',
            fileName: relative(base, path).split(sep).join('/'),
            source: gameAsset(relative(base, path).split(sep).join('/'), path),
          });
        }
      }
    },
  };
}

export default defineConfig({
  root,
  base: './',
  appType: 'mpa',
  publicDir,
  plugins: [standalone(), standalonePwa(root, 'curbside', release.version)],
  define: {
    __CURBSIDE_BUILD__: JSON.stringify('Fresnel ' + engine.version + ' · ' + buildId()),
  },
  server: { port: 5179, fs: { allow: [__dirname] } },
  preview: { port: 4179 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    copyPublicDir: false,
    outDir: resolve(__dirname, 'dist-curbside'),
    emptyOutDir: true,
  },
});
