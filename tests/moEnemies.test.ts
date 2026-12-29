import { it, expect } from 'vitest';
import { whispers } from '../examples/mo-person/whisper';
import { rollCall } from '../examples/mo-person/rollCall';
import { perfectScore } from '../examples/mo-person/score';

it('packs twelve enemies into three draws within the per-model triangle limits', () => {
  const flock = whispers();
  expect(flock.mesh.isInstancedMesh).toBe(true);
  expect(flock.mesh.count).toBe(10);
  const book = rollCall(),
    stamp = perfectScore();
  for (const [mesh, limit] of [
    [flock.mesh, 500],
    [book, 3000],
    [stamp, 1500],
  ] as const) {
    const { position, normal, color } = mesh.geometry.attributes;
    expect(mesh.geometry.index).toBeNull();
    expect(mesh.geometry.groups).toHaveLength(0);
    expect(Array.isArray(mesh.material)).toBe(false);
    expect(position.count / 3).toBeLessThanOrEqual(limit);
    expect(position.count).toBeGreaterThan(0);
    expect(position.array.every(Number.isFinite) && normal.array.every(Number.isFinite)).toBe(true);
    expect(color.count).toBe(position.count);
    console.log(mesh.name, position.count / 3);
  }
  const { position, hinge } = flock.mesh.geometry.attributes;
  expect(new Set(hinge.array)).toEqual(new Set([-1, 0, 1]));
  const before = position.array.slice();
  flock.setTime(2.1);
  expect(Object.hasOwn(flock.mesh.material, 'setupPosition')).toBe(true);
  expect(position.array).toEqual(before);
});
