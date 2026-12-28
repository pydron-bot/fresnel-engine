import { it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { decodeScene, encodeScene, box } from '../src/experimental/scene';
import { canonicalCoats, coatChange } from '../src/experimental/materialsShelf/coats';
import {
  cloneSurface,
  encodeMaterialPreset,
  decodeMaterialPreset,
  surfacesEqual,
} from '../src/experimental/materials';
import { createObject, releaseObject } from '../tools/editor/parts';
import { applyCoats, materialSlots, releaseCoats } from '../tools/editor/coats';
import { ModelCatalog } from '../tools/editor/models';
const steel = { part: '', recipe: 'steel', layers: { dust: 0.4, wear: 0, wetness: 1, frost: 0.1 } };
it('keeps custom layers through scene and preset files and clears overrides on whole-object replacement', () => {
  const n = box('test');
  const old = encodeScene({ version: 1, nodes: [n] });
  n.surface.coats = coatChange(undefined, '', steel);
  n.surface.coats = coatChange(n.surface.coats, '0:4', { ...steel, recipe: 'brick' });
  const file = encodeScene({ version: 1, nodes: [n] });
  expect(decodeScene(file).nodes[0].surface).toEqual(n.surface);
  const copy = decodeMaterialPreset(
    encodeMaterialPreset({ format: 'fresnel-material-v1', id: 'Rain', surface: n.surface }),
  ).surface;
  expect(surfacesEqual(copy, n.surface)).toBe(true);
  const fresh = cloneSurface(copy);
  fresh.coats![0].layers.wear = 0.7;
  expect(surfacesEqual(copy, fresh)).toBe(false);
  expect(coatChange(n.surface.coats, '', steel)).toEqual([steel]);
  n.surface.coats = coatChange(n.surface.coats, '');
  expect(encodeScene({ version: 1, nodes: [n] })).toBe(old);
});
it('refuses invalid recipe IDs, slots and weather inputs', () => {
  for (const bad of [
    { part: '__proto__' },
    { recipe: 'unknown' },
    { layers: null },
    { layers: { ...steel.layers, frost: 1.2 } },
    { layers: { ...steel.layers, dust: NaN } },
  ])
    expect(() => canonicalCoats([{ ...steel, ...bad }])).toThrow();
  expect(() => canonicalCoats([steel, steel])).toThrow();
});
it('paints one box face without mutating shared materials and disposes the override once', () => {
  const n = box('paint');
  const object = createObject(n, new ModelCatalog()) as T.Mesh;
  const original = object.material;
  const front = materialSlots(object).find((s) => s.label === 'Front')!;
  applyCoats(object, coatChange(undefined, front.part, steel));
  const painted = object.material as T.Material[];
  expect(painted[0]).toBe(original);
  let disposed = 0;
  painted[4].addEventListener('dispose', () => disposed++);
  releaseObject(object);
  expect(disposed).toBe(1);
  expect(object.material).toBe(original);
});
it('addresses nested GLB slots individually without painting child objects or sibling instances', () => {
  const root = new T.Group(),
    branch = new T.Group(),
    mat = new T.MeshStandardMaterial();
  const a = new T.Mesh(new T.BoxGeometry(), [mat, mat]),
    other = a.clone(),
    child = a.clone();
  child.userData.node = 'child';
  root.add(branch, child);
  branch.add(a);
  const slots = materialSlots(root);
  expect(slots).toHaveLength(2);
  applyCoats(root, [steel, { ...steel, part: slots[1].part, recipe: 'brick' }]);
  expect(a.material[0]).not.toBe(a.material[1]);
  expect(other.material[0]).toBe(mat);
  expect(child.material[0]).toBe(mat);
  releaseCoats(root);
  expect(a.material).toEqual([mat, mat]);
});
