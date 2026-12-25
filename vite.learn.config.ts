import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { offlineApp } from './src/vite/index';
import { icon } from './scripts/studio-player.mjs';
import { learningFiles } from './scripts/learning/files.mjs';

// A separate build makes the reference portable under any path. Its worker never needs
// a demo, the editor, or the Three.js bundle.
export default defineConfig({
  root: 'examples/learn',
  base: './',
  publicDir: false,
  resolve: { alias: { 'fresnel-engine/offline': resolve('src/offline/index.ts') } },
  build: { target: 'es2022', outDir: '../../dist-demo/learn', emptyOutDir: true },
  plugins: [
    {
      name: 'reference',
      async generateBundle() {
        for (const n of [180, 192, 512])
          this.emitFile({ type: 'asset', fileName: n + '.png', source: Buffer.from(icon(n), 'base64') });
        for (const [fileName, source] of await learningFiles()) this.emitFile({ type: 'asset', fileName, source });
      },
    },
    offlineApp({
      id: 'fresnel-reference',
      version: JSON.parse(readFileSync('package.json', 'utf8')).version,
      manifest: {
        name: 'Fresnel Reference',
        short_name: 'Fresnel',
        description: 'Search engine APIs and publish a first game offline.',
        id: '/fresnel-learn/',
        scope: './',
        orientation: 'any',
        icons: [180, 192, 512, 512].map((n, i) => ({
          src: './' + n + '.png',
          type: 'image/png',
          sizes: n + 'x' + n,
          purpose: i === 3 ? 'maskable' : 'any',
        })),
        start_url: './',
        display: 'standalone',
        background_color: '#101923',
        theme_color: '#101923',
      },
    }),
  ],
});
