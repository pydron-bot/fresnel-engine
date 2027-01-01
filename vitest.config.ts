import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Test imports of the package name resolve to the sources (as tsconfig.examples.json's paths do), not to dist/,
// so the docs snippet tests pass on a fresh checkout before any build.
export default defineConfig({
  resolve: {
    alias: [
      { find: "fresnel-engine/experimental", replacement: fileURLToPath(new URL("./src/experimental/index.ts", import.meta.url)) },
      { find: /^fresnel-engine\/webgpu$/, replacement: fileURLToPath(new URL('./src/webgpu/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/urban$/, replacement: fileURLToPath(new URL('./src/kits/urban/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/vehicles$/, replacement: fileURLToPath(new URL('./src/kits/vehicles/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/characters$/, replacement: fileURLToPath(new URL('./src/kits/characters/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/combat$/, replacement: fileURLToPath(new URL('./src/kits/combat/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/stylized$/, replacement: fileURLToPath(new URL('./src/kits/stylized/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/offline$/, replacement: fileURLToPath(new URL('./src/offline/index.ts', import.meta.url)) },
      { find: /^fresnel-engine\/vite$/, replacement: fileURLToPath(new URL('./src/vite/index.ts', import.meta.url)) },
      { find: /^fresnel-engine$/, replacement: fileURLToPath(new URL('./src/index.ts', import.meta.url)) },
    ],
  },
  test: {
    root: '.',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/helpers/breath.ts'],
  },
});
