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

import { candidate, exactPositions } from '../scripts/assets/model-policy.mjs';
import { read } from '../scripts/models-table.mjs';

it('preserves every position and bound in the exact-position street and kit models, even when buffers are regrouped', () => {
  expect([...exactPositions].sort()).toEqual([
    'curbside/coachwork.glb',
    'curbside/forest.glb',
    'curbside/harbor.glb',
    'curbside/props.glb',
    'curbside/street_furniture.glb',
    'curbside/vehicles.glb',
  ]);
  function positions(b: Buffer) {
    const length = b.readUInt32LE(12);
    const gltf = JSON.parse(b.toString('utf8', 20, 20 + length));
    const data: Buffer[] = [];
    for (const mesh of gltf.meshes)
      for (const primitive of mesh.primitives) {
        const a = gltf.accessors[primitive.attributes.POSITION];
        const view = gltf.bufferViews[a.bufferView];
        if (a.componentType !== 5126 || a.type !== 'VEC3' || a.sparse)
          throw Error('Expected float positions');
        const first = 28 + length + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
        data.push(Buffer.from(JSON.stringify([a.count, a.min, a.max])));
        const stride = view.byteStride ?? 12;
        for (let i = 0; i < a.count; i++) data.push(b.subarray(first + i * stride, first + i * stride + 12));
      }
    return Buffer.concat(data);
  }
  for (const name of exactPositions) {
    const model = read('examples/public/assets/' + name);
    const bytes = candidate(name, model);
    expect(positions(model.file).equals(positions(bytes)), name).toBe(true);
    expect(gzipSync(bytes, { level: 9 }).length).toBeLessThan(gzipSync(model.file, { level: 9 }).length);
  }
});

it('preserves normalized integer position bounds and saves over 150 KB gzip across the second Curbside group', () => {
  const names = [
    'curbside/park.glb',
    'curbside/forest.glb',
    'curbside/vehicles.glb',
    'curbside/resort.glb',
    'curbside/canopy.glb',
    'curbside/harbor.glb',
    'curbside/rescue_seven.glb',
  ];
  const parse = (b: Buffer) => JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12)));
  let saved = 0;
  for (const name of names) {
    const model = read('examples/public/assets/' + name);
    const bytes = candidate(name, model);
    const before = parse(model.file),
      after = parse(bytes);
    expect(bytes.readUInt32LE(8), name).toBe(bytes.length);
    expect(after.extensionsRequired, name).toEqual(before.extensionsRequired);
    expect(after.nodes, name).toEqual(before.nodes);
    expect(after.materials, name).toEqual(before.materials);
    expect(after.animations, name).toEqual(before.animations);
    expect(after.skins, name).toEqual(before.skins);
    if (name === 'curbside/park.glb' || name === 'curbside/resort.glb') {
      for (const [m, mesh] of before.meshes.entries())
        for (const [p, prim] of mesh.primitives.entries()) {
          const a = before.accessors[prim.attributes.POSITION];
          const b = after.accessors[after.meshes[m].primitives[p].attributes.POSITION];
          expect(a.componentType, name).toBe(5122);
          expect(b.normalized, name).toBe(a.normalized);
          expect(b.min, name).toEqual(a.min);
          expect(b.max, name).toEqual(a.max);
        }
    }
    const gzBefore = gzipSync(model.file, { level: 9 }).length;
    const gzAfter = gzipSync(bytes, { level: 9 }).length;
    expect(gzAfter, name).toBeLessThan(gzBefore);
    saved += gzBefore - gzAfter;
  }
  expect(saved).toBeGreaterThanOrEqual(150 * 1024);
});
