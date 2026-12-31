/** The page about import paths says what package.json and the export list say. `node scripts/docs/entry-points.mjs` writes it. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { entryPointsPage, makePage, PAGE, PURPOSES } from '../scripts/docs/entry-points.mjs';

const manifest = {
  name: 'fresnel-engine',
  exports: Object.fromEntries(['.', './webgpu', './package.json'].map((path) => [path, {}])),
  peerDependencies: { three: '>=0.188.0' },
};
const api = {
  three: '0.188.0',
  entries: {
    'fresnel-engine': { supported: { EngineLoop: 'class', Early: 'class' }, experimental: {} },
    'fresnel-engine/webgpu': { supported: { GamePipeline: 'class' }, experimental: { Soon: 'type', Later: 'type' } },
  },
};
const purposes = {
  'fresnel-engine': { text: 'The loop.', names: ['EngineLoop'] },
  'fresnel-engine/webgpu': { text: 'The picture.', names: ['GamePipeline'] },
};

describe('documentation: the page about import paths', () => {
  it('is as the package is (run npm run docs:sync)', () => {
    expect(readFileSync(PAGE, 'utf8') === makePage()).toBe(true);
  });

  it('counts what each path exports', () => {
    const page = entryPointsPage(manifest, api, purposes);
    expect(page).toContain('| `fresnel-engine` | 2 | 0 |');
    expect(page).toContain('| `fresnel-engine/webgpu` | 1 | 2 |');
  });

  it('needs a sentence for a new path, and none for one that went', () => {
    const { 'fresnel-engine/webgpu': _, ...fewer } = purposes;
    expect(() => entryPointsPage(manifest, api, fewer)).toThrow(/webgpu has no sentence/);
    expect(() => entryPointsPage(manifest, api, { ...purposes, 'fresnel-engine/gone': PURPOSES['fresnel-engine'] })).toThrow(/no longer exports fresnel-engine\/gone/);
    expect(() => entryPointsPage(manifest, api, { ...purposes, 'fresnel-engine': { text: 'The loop.', names: ['NoSuchName'] } })).toThrow(/exports no NoSuchName/);
  });
});
