import { describe, expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { Surface } from '../examples/studio-person/mesh';
import { addHand, type Hold } from '../examples/studio-person/hands';
import { street } from '../examples/studio-person/street';
import { people, type Adult } from '../examples/studio-person/cast';
import { HUMANOID_BONES } from '../src/assets/humanoid/rig';

const pose = { look: 0, blink: 0, turn: 0, smile: 0 };
const cast = [undefined, 'sienna', 'petrol', 'cornflower'] as const;
function hand(id: Adult | undefined, high: boolean, side: number, hold?: Hold) {
  const surface = new Surface();
  const weights: Parameters<typeof addHand>[1] = [];
  const { centre, scale } = addHand(surface, weights, side, high, id ? people[id].skin : 0xcf9274, id, hold);
  const points = surface.vertices.map((v) => v.p);
  expect(points.length).toBe(weights.length);
  expect(points.every((p) => Number.isFinite(p.lengthSq()))).toBe(true);
  expect(
    weights.every(
      ([a, b, t]) =>
        b === (side > 0 ? 'handL' : 'handR') &&
        (a === b || a === (side > 0 ? 'lowerArmL' : 'lowerArmR')) &&
        t >= 0 &&
        t <= 1,
    ),
  ).toBe(true);
  return { points, surface, centre, scale };
}
describe.each(cast)('Hand fit · %s', (id) => {
  for (const high of [false, true])
    it('has mirrored knuckles, nails and a middle finger longer than the index at ' + (high ? 'High' : 'Phone'), () => {
      const { points, surface, scale } = hand(id, high, 1);
      const right = hand(id, high, -1);
      expect(right.points.every((p, i) => p.x === -points[i].x && p.z === points[i].z && p.y === points[i].y)).toBe(
        true,
      );
      const { indices } = surface;
      const a = new T.Vector3(),
        b = new T.Vector3();
      let smallest = Infinity;
      for (let j = 0; j < indices.length; j += 3) {
        const p = points[indices[j]];
        a.subVectors(points[indices[j + 1]], p);
        b.subVectors(points[indices[j + 2]], p);
        smallest = Math.min(smallest, a.cross(b).length());
      }
      expect(smallest).toBeGreaterThan(1e-10);
      if (!high) expect(indices.length / 3).toBeLessThanOrEqual(281);
      const reach = (centreZ: number) =>
        Math.max(
          ...points.filter((p) => Math.abs((p.z * 1000) / scale - centreZ) < 6).map((p) => (815 - p.y * 1000) / scale),
        );
      const [little, ring, middle, index] = [-30, -10, 10, 30].map(reach);
      expect(middle).toBeGreaterThan(155);
      expect(middle).toBeLessThan(185);
      expect(index).toBeLessThan(middle);
      expect(ring).toBeLessThan(middle);
      expect(little).toBeLessThan(ring - 12);
      const nailPoints = surface.vertices.filter(
        (v) => v.color!.b > new T.Color(id ? people[id].skin : 0xcf9274).b + 0.06,
      );
      expect(nailPoints.length).toBeGreaterThanOrEqual(20);
    });
  it.each(['Cup', 'Wheel', 'Rail'] as const)('wraps around the %s and keeps it on the wrist across clips', (hold) => {
    const { points, centre, scale } = hand(id, false, 1, hold);
    // All four pads reach round to the side opposite the back of the hand.
    for (const z of [-28, -10, 9, 28]) {
      const pads = points.filter((p) => Math.abs((p.z * 1000) / scale - z) < 6 && p.x < centre.x - 0.012 * scale);
      expect(pads.length).toBeGreaterThan(1);
    }
    const { group, play, handPoint } = street(1, [], id, 'default', hold);
    const object = group.getObjectByName(hold)!;
    expect(object.parent?.name).toBe('handL');
    const mesh = group.children.find((c): c is T.SkinnedMesh => c instanceof T.SkinnedMesh)!;
    expect(mesh.skeleton.bones.map((b) => b.name)).toEqual(HUMANOID_BONES);
    for (const key of ['Rest', 'Idle', 'Walk', 'Run', 'Turn', 'Rest']) {
      play(key, 0.28, pose);
      expect(handPoint().distanceTo(object.getWorldPosition(new T.Vector3()))).toBeLessThan(1e-6);
    }
  });
});
