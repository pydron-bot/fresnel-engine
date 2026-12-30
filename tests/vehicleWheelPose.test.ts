import { expect, it } from 'vitest';
import { VEHICLE_PRESETS, wheelPose } from '../src/experimental/vehicles';
import { view, start, levels } from '../examples/studio/vehicles/asset';
import { testTrack } from '../examples/studio/vehicles/track';

for (const { kind } of VEHICLE_PRESETS) {
  it('poses every wheel and only wheels on ' + kind, () => {
    for (const level of levels(kind)) {
      const v = view(start(kind), level);
      const ranges = v.wheelRanges!;
      const rest = v.combined;
      const before = rest.positions.slice();
      const pose = wheelPose(v);
      pose.set(1, 0);
      let end = 0;
      const moved = new Set<number>();
      for (const r of ranges) {
        expect(r.first).toBeGreaterThanOrEqual(end);
        expect(r.end).toBeGreaterThan(r.first);
        const axle = v.metadata.axles[r.axle];
        let delta = 0;
        for (let i = 3 * end; i < 3 * r.first; i++) delta += Math.abs(pose.positions[i] - before[i]);
        expect(delta).toBe(0);
        let error = 0;
        for (let i = 3 * r.first; i < 3 * r.end; i += 3) {
          const y = before[i + 1] - axle.radius,
            z = before[i + 2] - axle.z;
          const theta = r.spin ? 1 / axle.radius : 0;
          error = Math.max(
            error,
            Math.abs(pose.positions[i + 2] - axle.z - y * Math.sin(theta) - z * Math.cos(theta)),
          );
          delta += Math.abs(pose.positions[i + 1] - before[i + 1]);
        }
        expect(error).toBeLessThan(1e-5);
        if (delta > 0.01) moved.add(r.axle);
        end = r.end;
      }
      expect(moved.size).toBe(v.metadata.axles.length);
      expect(end * 3).toBeLessThanOrEqual(before.length);
      pose.set(0, 0.27);
      for (const range of ranges) {
        const a = range.first * 3,
          b = range.end * 3;
        const changed = pose.positions.subarray(a, b).some((x, i) => Math.abs(x - before[a + i]) > 1e-5);
        expect(changed).toBe(v.metadata.axles[range.axle].steerable);
      }
      pose.set(-1, -0.2);
      pose.set(0, 0);
      expect(pose.positions.every((x, i) => Math.abs(x - before[i]) < 1e-6)).toBe(true);
      expect(pose.normals.every((x, i) => Math.abs(x - rest.normals[i]) < 1e-6)).toBe(true);
      expect(before.every((x, i) => x === rest.positions[i])).toBe(true);
    }
  });
}

it('drives backwards and steers at a standstill without spinning', () => {
  const track = testTrack(view(start('pickup'), 'near'));
  track.step(0.1, { steer: 1, throttle: 0, handbrake: false });
  expect(track.steering).toBeLessThan(0);
  expect(track.travel).toBe(0);
  track.step(0.1, { steer: 0, throttle: -1, handbrake: false });
  expect(track.travel).toBeLessThan(0);
});
