import { describe, expect, it } from 'vitest';
import {
  clampObservePitch,
  dollyObserveCam,
  rotateObserveCam,
  stepObserveCam,
  type ObserveCamState,
} from '../examples/curbside-city/observeSandbox';

describe('Curbside Observe & Sandbox camera math', () => {
  it('flies forward along look direction, strafes right, elevates Q/E, and clamps floor', () => {
    const s: ObserveCamState = { x: 0, y: 10, z: 0, yaw: 0, pitch: 0, speed: 20 };
    // Facing -Z at yaw=0
    stepObserveCam(s, { fwd: 1, right: 0, up: 0, boost: false }, 0.05);
    expect(s.z).toBeCloseTo(-1, 5);
    expect(s.x).toBeCloseTo(0, 5);

    // Strafe right (+X) with boost
    stepObserveCam(s, { fwd: 0, right: 1, up: 0, boost: true }, 0.05);
    expect(s.x).toBeCloseTo(2.6, 4);

    // Drop sharply below floor and confirm clamping
    s.y = 2.0;
    stepObserveCam(s, { fwd: 0, right: 0, up: -1, boost: true }, 0.05, 1.8);
    expect(s.y).toBe(1.8);
  });

  it('rotates yaw/pitch and clamps extreme pitch angles', () => {
    const s: ObserveCamState = { x: 0, y: 10, z: 0, yaw: 0, pitch: 0, speed: 20 };
    rotateObserveCam(s, 100, -1000, 0.01);
    expect(s.yaw).toBeCloseTo(-1, 5);
    expect(s.pitch).toBeCloseTo(clampObservePitch(10), 5);
    expect(s.pitch).toBeLessThanOrEqual(1.42);
  });

  it('dollies smoothly along pitched look vector and respects minY', () => {
    const s: ObserveCamState = { x: 0, y: 5, z: 10, yaw: 0, pitch: -0.5, speed: 20 };
    dollyObserveCam(s, 4, 1.8);
    expect(s.z).toBeLessThan(10);
    expect(s.y).toBeLessThan(5);
    expect(s.y).toBeGreaterThanOrEqual(1.8);
  });
});
