import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { offlineApp } from './src/vite/index';
import { icon } from './scripts/studio-player.mjs';

// The documentation reader: one finished page of HTML for each guide, and a small script. The pages are made in
// `generateBundle`, so that they are in the build when the offline worker lists its files.
export default defineConfig({
  root: 'examples/docs',
  base: './',
  publicDir: false,
  resolve: { alias: { 'fresnel-engine/offline': resolve('src/offline/index.ts') } },
  build: {
    target: 'es2022',
    outDir: '../../dist-demo/docs',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: resolve('examples/docs/main.ts'),
      output: { entryFileNames: 'docs.js', assetFileNames: 'docs[extname]', chunkFileNames: 'examples/[name]-[hash].js' },
    },
  },
  plugins: [
    {
      name: 'docs-pages',
      async generateBundle() {
        for (const n of [180, 192, 512])
          this.emitFile({ type: 'asset', fileName: n + '.png', source: Buffer.from(icon(n), 'base64') });
        // Keep the compiler and the Markdown reader outside Vite's config bundle.
        const { docsFiles } = await import(resolve('scripts/docs/build.mjs'));
        for (const [fileName, source] of docsFiles()) this.emitFile({ type: 'asset', fileName, source });
      },
    },
    offlineApp({
      id: 'fresnel-docs',
      version: JSON.parse(readFileSync('package.json', 'utf8')).version,
      // Text, search and style are kept for reading offline. Pictures are not.
      exclude: (path) => path.startsWith('img/'),
      manifest: {
        name: 'Fresnel Documentation',
        short_name: 'Fresnel Docs',
        description: 'Guides for the Fresnel engine, Studio and its games.',
        id: '/fresnel-docs/',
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
