import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built game works in any folder
  server: { host: true }, // so that your phone can open it too
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 }, // es2022: main.ts uses `await` outside a function
});
