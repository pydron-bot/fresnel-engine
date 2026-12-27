import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built game works in any folder
  server: { host: true }, // so that your phone can open it too
  // es2022: main.ts uses `await` outside a function. 4000: no warning that
  // the game's script is large.
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
