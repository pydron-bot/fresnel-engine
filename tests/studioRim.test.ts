import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { fx, registry } from '../src/webgpu/core/shaderfx';
import { silhouetteRimFeature, SILHOUETTE_RIM_ID } from '../src/webgpu/materials/surfaceFx';
import { canonicalCoats, coatChange } from '../src/experimental/materialsShelf/coats';
import { box, decodeScene, encodeScene } from '../src/experimental/scene';
import { encodeMaterialPreset, decodeMaterialPreset } from '../src/experimental/materials';
import { applyCoats, finishMaterial, releaseCoats } from '../tools/editor/coats';

const steel = { part: '', recipe: 'steel', layers: { dust: 0.4, wear: 0, wetness: 1, frost: 0.1 } };
const rim = { color: '#ffd486', strength: 0.4, exponent: 2.5 };

it('keeps the original cubic falloff by default and exposes a live exponent', () => {
  const current = silhouetteRimFeature(0xffffff);
  expect(current.strength.value).toBe(0.42);
  expect(current.exponent.value).toBe(3);
  const custom = silhouetteRimFeature(0xffffff, 1, 6);
  expect(custom.exponent.value).toBe(6);
  custom.exponent.value = 4;
  expect(current.exponent.value).toBe(3);
});

it('makes no rim or shader feature for ordinary materials and leaves old files alone', () => {
  const h = finishMaterial(steel);
  expect(h.rim).toBeUndefined();
  expect([...registry].some((s) => s.material === h.material)).toBe(false);
  const n = box('test');
  n.surface.coats = [steel];
  const old = encodeScene({ version: 1, nodes: [n] });
  expect(old).not.toContain('"rim"');
  expect(encodeScene(decodeScene(old))).toBe(old);
  h.dispose();
});

it('keeps glow under the edge light and updates the visible material in place', () => {
  const h = finishMaterial({ ...steel, finish: { glow: 1 }, rim });
  const features = fx(h.material);
  expect(features.has(SILHOUETTE_RIM_ID)).toBe(true);
  expect(features.own('emissive')).toBeTruthy();
  expect(h.rim!.exponent.value).toBe(2.5);
  h.dispose();
  const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardNodeMaterial());
  const original = mesh.material;
  const update = applyCoats(mesh, [{ ...steel, rim }])!;
  const { material } = mesh;
  const { version, emissiveNode } = material;
  const key = material.customProgramCacheKey();
  update('', steel.layers, { strength: 3, color: '#cabb00', exponent: 6 });
  expect(mesh.material).toBe(material);
  expect(material.version).toBe(version);
  expect(material.emissiveNode).toBe(emissiveNode);
  expect(material.customProgramCacheKey()).toBe(key);
  releaseCoats(mesh);
  expect(mesh.material).toBe(original);
  mesh.geometry.dispose();
  original.dispose();
});

it('copies a rim through a saved preset without sharing anything with the source', () => {
  const n = box('test');
  n.surface.coats = coatChange([], '', { ...steel, rim });
  const copy = decodeMaterialPreset(
    encodeMaterialPreset({ format: 'fresnel-material-v1', id: 'Edge', surface: n.surface }),
  ).surface.coats![0];
  const second = coatChange(n.surface.coats, '0:1', copy)!;
  expect(second[1].rim).toEqual(rim);
  second[1].rim!.strength = 2;
  expect(second[0].rim).toEqual(rim);
  expect(copy.rim).toEqual(rim);
});

it('refuses malformed and out-of-range edge settings', () => {
  for (const invalid of [null, {}, { ...rim, color: 'red' }, { ...rim, strength: NaN }, { ...rim, exponent: -1 },
    { ...rim, strength: 5 }, { ...rim, exponent: 11 }, { ...rim, extra: true }]) {
    expect(() => canonicalCoats([{ ...steel, rim: invalid }])).toThrow(/rim/);
  }
});
