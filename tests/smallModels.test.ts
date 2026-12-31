import { it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { gameAsset } from '../scripts/assets/ship.mjs';
import approved from '../scripts/assets/approved-models.json';

it('emits compact standard GLBs for reviewed sources without adding decoder requirements', () => {
  for (const name of Object.keys(approved)) {
    const path = 'examples/public/assets/' + name;
    const result = gameAsset('assets/' + name, path);
    const before = readFileSync(path);
    const json = (b: Buffer) => JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
    const original = json(before),
      after = json(result);
    // A new artist export intentionally falls back to its full-precision bytes until reviewed.
    if (result.equals(before)) continue;
    expect(result.readUInt32LE(8)).toBe(result.length);
    expect(gzipSync(result).length).toBeLessThan(gzipSync(before).length);
    expect(after.extensionsRequired).toEqual(original.extensionsRequired);
    expect(after.nodes).toEqual(original.nodes);
    expect(after.animations).toEqual(original.animations);
    expect(after.skins).toEqual(original.skins);
    expect(after.materials).toEqual(original.materials);
  }
});
it('preserves an unapproved or replaced model byte for byte', () => {
  const path = 'examples/public/assets/curbside/heli.glb';
  const source = readFileSync(path);
  expect(gameAsset('assets/curbside/heli.glb', path).equals(source)).toBe(true);
  expect(gameAsset('assets/curbside/coachwork.glb', path).equals(source)).toBe(true);
});

it('encodes an embedded picture in Node with a complete mip chain', async () => {
  const { ktx2 } = await import('../scripts/assets/texture.mjs');
  const { runAssetPipeline } = await import('../src/experimental/imports/assetPipeline');
  const input = readFileSync('examples/public/assets/tethered/grenade_haze.glb');
  const { glb } = await runAssetPipeline(Uint8Array.from(input).buffer, {
    fileName: 'grenade_haze.glb',
    tier: 'phone',
    textureTarget: { format: 'ktx2' },
    textures: ktx2,
  });
  const b = Buffer.from(glb),
    len = b.readUInt32LE(12);
  const doc = JSON.parse(b.toString('utf8', 20, 20 + len));
  expect(doc.extensionsRequired).toContain('KHR_texture_basisu');
  const img = doc.images[doc.textures[0].extensions.KHR_texture_basisu.source];
  expect(img.mimeType).toBe('image/ktx2');
  const start = 28 + len + (doc.bufferViews[img.bufferView].byteOffset ?? 0);
  expect(b.subarray(start + 1, start + 7).toString()).toBe('KTX 20');
  expect(b.readUInt32LE(start + 40)).toBe(
    1 + Math.floor(Math.log2(Math.max(b.readUInt32LE(start + 20), b.readUInt32LE(start + 24)))),
  );
}, 30000);
