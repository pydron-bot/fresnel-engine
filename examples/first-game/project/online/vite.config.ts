import { offlineApp } from 'fresnel-engine/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // the built game works in any folder
  server: { host: true }, // so that your phone can open it too
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [
    // `id` names the stored files: every game at one address needs its own.
    offlineApp({ id: 'night-round', version: '1.0.0', manifest: 'app.json' }),
  ],
});
