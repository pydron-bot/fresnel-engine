import { defineConfig } from 'vite';

export default defineConfig({
  root: 'examples/alpine-sandbox',
  base: './',
  server: { port: 5181, host: true },
  build: { outDir: '../../dist-demo', emptyOutDir: true },
});
