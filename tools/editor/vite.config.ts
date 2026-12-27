import { townPlayer } from '../../scripts/town-player.mjs';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  plugins: [townPlayer()],
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: { fs: { allow: [fileURLToPath(new URL('../../', import.meta.url))] } },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        music: fileURLToPath(new URL('./music.html', import.meta.url)),
        world: fileURLToPath(new URL('./world.html', import.meta.url)),
      },
    },
  },
});
