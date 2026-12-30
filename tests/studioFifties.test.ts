import { it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { dinerPiece, roomSet } from '../examples/room-study/fifties';
import { freshRoom, roomPlan, fitRoom } from '../examples/studio/towns/room';
import { buildFurnishing, FURNISHING_LAYOUT_SPECS as specs } from '../src/experimental/furnishings';

function cost(root: T.Object3D) {
  let faces = 0,
    draws = 0;
  root.traverse((m) => {
    if (m instanceof T.Mesh) {
      draws++;
      faces += (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3;
    }
  });
  return { faces, draws };
}
it('keeps saved designs and all three diner layouts unchanged', () => {
  for (const size of [0, 1, 2]) {
    const r = { ...freshRoom('diner', 309), size };
    const plan = roomPlan(r);
    expect(r.style).toBe('Sea glass');
    for (const style of ['Cherry', 'Indigo', 'Fifties'] as const) {
      const copy = JSON.parse(JSON.stringify({ ...r, style }));
      expect(roomPlan(copy)).toEqual(plan);
    }
  }
  expect(() => fitRoom({ ...freshRoom('motel', 9), style: 'Fifties' }, 'motel')).toThrow();
});
const pieces = ['booth', 'stool', 'counter', 'register', 'sign'] as const;
it.each(pieces)('fits %s inside the original phone footprint and triangle budget', (kind) => {
  const item = kind === 'sign' ? 'menu_board' : kind === 'register' ? 'counter' : kind;
  const [width, depth, h] = specs[item].footprint;
  const price = (name: typeof item | 'till', seed: number) => {
    const [width, depth, h] = specs[name].footprint;
    return buildFurnishing({ kind: name, width, depth, height: name === 'stool' ? 0.75 : h, seed, lod: 'mid' })
      .totalTriangles;
  };
  const original = Math.min(
    ...Array.from({ length: 16 }, (_, i) => price(item, i) + (kind === 'register' ? price('till', i) : 0)),
  );
  const mesh = dinerPiece(kind, true);
  const size = new T.Box3().setFromObject(mesh).getSize(new T.Vector3());
  const { faces } = cost(mesh);
  console.log(kind, faces, original, size.toArray());
  expect(faces).toBeLessThanOrEqual(original);
  expect(size.x).toBeLessThanOrEqual(width + 1e-5);
  if (kind !== 'sign') expect(size.z).toBeLessThanOrEqual(depth + 1e-5);
  if (kind !== 'register') expect(size.y).toBeLessThanOrEqual(h + 1e-5);
});
it('shares finishes across repeated seats, counters and trim', () => {
  const kit = roomSet(true),
    root = new T.Group();
  for (const kind of pieces) for (let i = 0; i < 9; i++) kit.place(kind, i * 3, 0, 0, 0);
  kit.bake(root);
  const { faces, draws } = cost(root);
  expect(draws).toBeLessThanOrEqual(7);
  expect(faces).toBeGreaterThan(10000);
  kit.dispose();
});
