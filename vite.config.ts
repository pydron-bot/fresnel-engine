import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: 'examples',
  base: './',
  server: { port: 5181, host: true },
  build: {
    outDir: '../dist-demo',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        hub: resolve(__dirname, 'examples/index.html'),
        tether: resolve(__dirname, 'examples/tether-arena/index.html'),
        alpine: resolve(__dirname, 'examples/alpine-sandbox/index.html'),
        curbside: resolve(__dirname, 'examples/curbside-city/index.html'),
        collision: resolve(__dirname, 'examples/collision-arena/index.html'),
        exogenesis: resolve(__dirname, 'examples/exogenesis/index.html'),
        signoff: resolve(__dirname, 'examples/signoff/index.html'),
        showcase: resolve(__dirname, 'examples/render-showcase/index.html'),
      },
    },
  },
});
