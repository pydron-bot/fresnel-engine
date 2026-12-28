import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Library build: one ES module per source file (tree-shakeable, valid Node/bundler ESM with
 * explicit `.js` specifiers). `three` (including `three/webgpu`, `three/tsl`, `three/addons`) is
 * a peer dependency and stays external. Type declarations are emitted separately by
 * `tsc -p tsconfig.build.json`.
 */
export default defineConfig({
  publicDir: false,
  plugins: [
    {
      // The measured body is data, not code: it ships beside its reader with its licence, as `fresnel-engine/human.body`.
      name: 'human-body',
      generateBundle() {
        for (const name of ['human.body', 'LICENSE-MHR.txt'])
          this.emitFile({ type: 'asset', fileName: `experimental/people/${name}`, source: readFileSync(resolve(__dirname, 'src/experimental/people', name)) });
      },
    },
  ],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      // Main barrel, `fresnel-engine/webgpu`, and the five 7.0 genre-kit subpaths.
      entry: {
        index: resolve(__dirname, 'src/index.ts'),
        'experimental/index': resolve(__dirname, 'src/experimental/index.ts'),
        'webgpu/index': resolve(__dirname, 'src/webgpu/index.ts'),
        'kits/urban/index': resolve(__dirname, 'src/kits/urban/index.ts'),
        'kits/vehicles/index': resolve(__dirname, 'src/kits/vehicles/index.ts'),
        'kits/characters/index': resolve(__dirname, 'src/kits/characters/index.ts'),
        'kits/combat/index': resolve(__dirname, 'src/kits/combat/index.ts'),
        'kits/stylized/index': resolve(__dirname, 'src/kits/stylized/index.ts'),
        // Offline play: the browser half, and the Vite plugin (Node only).
        'offline/index': resolve(__dirname, 'src/offline/index.ts'),
        'vite/index': resolve(__dirname, 'src/vite/index.ts'),
      },
      formats: ['es'],
    },
    rollupOptions: {
      external: (id) => id === 'three' || id.startsWith('three/') || id.startsWith('node:'),
      output: {
        preserveModules: true,
        preserveModulesRoot: 'src',
        entryFileNames: '[name].js',
      },
    },
  },
});
