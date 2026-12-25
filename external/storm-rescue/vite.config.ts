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
        id: '/fresnel-engine/storm-rescue/', // its own path at the address: './' would be the address's root, shared with every game there
        start_url: './',
        scope: './',
        display: 'fullscreen',
        display_override: ['fullscreen', 'standalone'],
        orientation: 'landscape',
        categories: ['games'],
        background_color: '#0b1a26',
        theme_color: '#0b1a26',
        icons: [
          { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: './icons/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        screenshots: [
          { src: './screenshots/alongside.jpg', sizes: '1280x720', type: 'image/jpeg', form_factor: 'wide', label: 'Taking Ida aboard' },
          { src: './screenshots/storm.jpg', sizes: '1280x720', type: 'image/jpeg', form_factor: 'wide', label: 'Out in the storm' },
          { src: './screenshots/phone-alongside.jpg', sizes: '1280x590', type: 'image/jpeg', form_factor: 'narrow', label: 'Taking Ida aboard' },
          { src: './screenshots/phone-storm.jpg', sizes: '1280x590', type: 'image/jpeg', form_factor: 'narrow', label: 'Out in the storm' },
        ],
      },
    }),
  ],
});
