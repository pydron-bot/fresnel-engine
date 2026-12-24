import { defineConfig } from 'vite';
import { offlineApp } from 'fresnel-engine/vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: './',
  define: { __VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  plugins: [
    offlineApp({
      id: 'storm-rescue',
      version: pkg.version,
      manifest: {
        name: 'Storm Rescue',
        short_name: 'Storm Rescue',
        description: 'Take the lifeboat out into a rising storm and bring everyone home.',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        background_color: '#0b1a26',
        theme_color: '#0b1a26',
        icons: [
          { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: './icons/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
