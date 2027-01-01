import { expect, it } from 'vitest';
import { Matrix4 } from 'three/webgpu';
import { approach, at, cues, event, length, target } from '../examples/tether-trials/replay';
import { Fragments } from '../examples/tether-trials/fragments';
import { riftCrossing } from '../examples/tethered/src/sim/rift';

it('crosses open ground and puts a miss on the real pillar behind the guard', () => {
  const map = riftCrossing();
  for (let i = 0; i <= 60; i++) {
    const p = approach((length * i) / 60);
    expect(
      map.boxes.some(
        (b) =>
          b.min.y < 1.6 &&
          b.max.y > 0 &&
          b.min.x < p.x + 0.34 &&
          b.max.x > p.x - 0.34 &&
          b.min.z < p.z + 0.34 &&
          b.max.z > p.z - 0.34,
      ),
    ).toBe(false);
  }
  const miss = event('wall', 0, 1);
  if (miss.type !== 'impact') throw Error('Expected wall impact');
  expect(
    map.boxes.some(
      (b) =>
        b.kind === 'pillar' &&
        b.max.x < target.x &&
        Math.abs(b.max.x - miss.pos.x) < 0.03 &&
        b.min.z < miss.pos.z &&
        b.max.z > miss.pos.z &&
        b.max.y > miss.pos.y,
    ),
  ).toBe(true);
  expect(approach(at)).toEqual(approach(at + 0.25));
});
it('puts all four sounds in the same instant and gives capture first priority', () => {
  expect(cues.filter((c) => c.start <= at && at < c.end).length).toBe(4);
  expect(cues.filter((c) => c.matters === 1).map((c) => c.name)).toEqual(['Capture warning']);
});
it.each([true, false])(
  'keeps fragments off the line of aim, shares the batch, and omits it for a miss (phone %s)',
  (phone) => {
    const f = new Fragments(phone);
    const matrices = f.mesh.instanceMatrix;
    for (const kind of ['shield', 'armour'] as const) {
      expect(event(kind, 0, 1)).toMatchObject({ type: 'hit', broke: kind });
      for (const time of [0.02, 0.16, 0.44]) {
        f.update(time, kind, true);
        expect(f.mesh.visible).toBe(true);
        expect(f.mesh.instanceMatrix).toBe(matrices);
        for (let i = 0; i < f.count; i++) {
          const m = new Matrix4();
          f.mesh.getMatrixAt(i, m);
          const e = m.elements;
          expect(Math.hypot(e[13] - target.y, e[14] - target.z)).toBeGreaterThan(0.4);
        }
      }
      f.update(1, kind, true);
      expect(f.mesh.visible).toBe(false);
      f.update(0.2, kind, false);
      expect(f.mesh.visible).toBe(false);
    }
    f.update(0.16, 'wall', true);
    expect(f.mesh.visible).toBe(false);
    f.dispose();
  },
);
