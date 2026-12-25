import { expect, it } from 'vitest';
import { offlineWorkerSource } from 'fresnel-engine/offline';
import { offlineApp } from 'fresnel-engine/vite';

it('generates a worker for a two-file site without a bundler', () => {
  const script = offlineWorkerSource({
    id: 'trail',
    revision: 'v1',
    files: ['index.html', 'trail.js'],
  });
  expect(script).toContain('trail.js');
  expect(script).toContain('index.html');
  expect(script).toContain('v1');
});

it('links the manifest for a Vite build', () => {
  const plugin = offlineApp({
    id: 'trail',
    version: '1',
    manifest: { name: 'Trail', start_url: './', display: 'standalone' },
  });
  expect(plugin.transformIndexHtml('<html><head></head><body></body></html>')[0].attrs.href).toBe('./manifest.webmanifest');
});
