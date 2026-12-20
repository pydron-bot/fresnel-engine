import { expect, it } from 'vitest';
import { Mesh, PlaneGeometry, SkinnedMesh, Vector3 } from 'three/webgpu';
import { readFileSync } from 'node:fs';
import { box } from '../src/experimental/scene';
import { encodeAsset, verifyAsset } from '../src/experimental/worldAssets';
import { validatePrefab } from '../tools/editor/worldPrefabs';
import { WorldLod, farEnough, type DetailBinding } from '../tools/editor/worldLod';
import { WorldPreparation } from '../tools/editor/worldPreparation';
import { prepare } from '../tools/editor/worldPrepareAsset';

const sample = () => new Uint8Array(readFileSync('examples/public/studio-samples/trail-windmill.glb')).buffer;
it('checks prefab hierarchies, offsets and dependency completeness before use', async () => {
  const data = sample();
  const id = await verifyAsset(data);
  const group = {
    x: 0,
    z: 0,
    items: [{ tree: [box('root'), { ...box('child'), parent: 'root', model: id }], dx: 0, dz: 0, clear: 0 }],
  };
  const prefab = { id: 'one', name: 'Prefab', group, assets: [{ id, name: 'mill.glb', bytes: data.byteLength }] };
  expect(validatePrefab(prefab)).toEqual(prefab);
  expect(() => validatePrefab({ ...prefab, assets: [] })).toThrow('Missing');
  group.items[0].tree[1].parent = null;
  expect(() => validatePrefab(prefab)).toThrow('tree');
  group.items[0].clear = NaN;
  expect(() => validatePrefab(prefab)).toThrow('position');
});

it('prepares streamed and imported assets with the same checks when workers are unavailable', async () => {
  const data = sample();
  const queue = new WorldPreparation();
  const first = await queue.model({ source: data, encode: true });
  const next = await queue.model({ source: first.text!, expected: first.id });
  expect(next.metadata.triangles).toBeGreaterThan(0);
  expect(queue.metadata.get(next.data)).toEqual(first.metadata);
  expect(first.text).toBe(encodeAsset(data));
  expect(queue.stats.fallback).toBe(2);
  await expect(prepare({ source: data, expected: 'bad' })).rejects.toThrow('checksum');
  queue.dispose();
});

it('uses hysteresis around scale-dependent distance thresholds', () => {
  expect(farEnough(18, 1, false)).toBe(false);
  expect(farEnough(18, 1, true)).toBe(true);
  expect(farEnough(40, 1, false)).toBe(true);
  expect(farEnough(40, 5, true)).toBe(false);
});

it('shares a reduced mesh across views and frees it only after the last reference leaves', async () => {
  const original = new PlaneGeometry(2, 2, 32, 32);
  let calls = 0;
  const lod = new WorldLod(
    async ({ indices }) => {
      calls++;
      return indices.slice(0, 30);
    },
    () => {},
  );
  const a = new Mesh(original),
    b = new Mesh(original);
  const ba: DetailBinding[] = [],
    bb: DetailBinding[] = [];
  lod.bind(a, ba);
  lod.bind(b, bb);
  await Promise.resolve();
  expect(calls).toBe(1);
  expect(lod.update(ba, new Vector3(0, 0, 50))).toBe(2038);
  expect(a.geometry).not.toBe(original);
  expect(b.geometry).toBe(original);
  const reduced = a.geometry;
  let disposed = 0;
  reduced.addEventListener('dispose', () => disposed++);
  expect(lod.update(ba, new Vector3(0, 0, 1))).toBe(0);
  expect(a.geometry).toBe(original);
  lod.release(ba);
  await Promise.resolve();
  expect(disposed).toBe(0);
  lod.update(bb, new Vector3(50, 0, 0));
  expect(b.geometry).toBe(reduced);
  lod.release(bb);
  await Promise.resolve();
  expect(disposed).toBe(1);
  expect(b.geometry).toBe(original);
});

it('keeps unsupported primitives and declined reductions at full resolution', async () => {
  const lod = new WorldLod(
    async () => new Uint32Array(),
    () => {},
  );
  const bindings: DetailBinding[] = [];
  const original = new PlaneGeometry(2, 2, 32, 32);
  lod.bind(new SkinnedMesh(original), bindings);
  lod.bind(new Mesh(new PlaneGeometry()), bindings);
  expect(bindings).toEqual([]);
  const mesh = new Mesh(original);
  lod.bind(mesh, bindings);
  await Promise.resolve();
  expect(lod.update(bindings, new Vector3(100, 0, 0))).toBe(0);
  expect(mesh.geometry).toBe(original);
  lod.release(bindings);
});
