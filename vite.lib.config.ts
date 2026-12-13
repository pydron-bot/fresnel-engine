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
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      // Two entries: the main barrel and the `fresnel-engine/webgpu` subpath (WebGPU/TSL modules).
      entry: { index: resolve(__dirname, 'src/index.ts'), 'webgpu/index': resolve(__dirname, 'src/webgpu/index.ts') },
      formats: ['es'],
    },
    rollupOptions: {
      external: (id) => id === 'three' || id.startsWith('three/'),
      output: {
        preserveModules: true,
        preserveModulesRoot: 'src',
        entryFileNames: '[name].js',
      },
    },
  },
});
