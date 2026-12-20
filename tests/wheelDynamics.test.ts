import { describe, it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { WheelDynamics, type WheelSampler } from '../src/experimental/wheelDynamics';
import { createTraffic } from '../examples/bay/traffic';
import { CollisionWorld } from 'fresnel-engine';

function replay(steer: number, throttle: number, ticks: number, sample?: WheelSampler, initial = 0) {
  const s = { x: 0, z: 0, heading: 0, vx: 0, vz: initial, yawRate: 0 },
    dynamics = new WheelDynamics();
  for (let i = 0; i < ticks; i++) dynamics.tick(s, throttle, steer, false, sample);
  return { s, dynamics };
}

describe('four wheel driving', () => {
  it('supports rest, acceleration and reverse and conserves vertical load', () => {
    expect(replay(1, 0, 120).s).toMatchObject({ x: 0, z: 0, heading: 0 });
    const { s, dynamics } = replay(0, 1, 120);
    const { fl, fr, rl, rr } = dynamics.loads;
    expect(fl + fr + rl + rr).toBeCloseTo(1270 * 9.81, 6);
    expect(fl).toBeLessThan(rl);
    expect(dynamics.pitch).toBeLessThan(0);
    expect(s.vz).toBeGreaterThan(8);
    expect(replay(0, -1, 120).s.vz).toBeLessThan(-3);
    expect(
      replay(0, 1, 120, (_x, _z, _k, out) => {
        out.grip = 0;
      }).s.vz,
    ).toBe(0);
    expect(() =>
      replay(0, 1, 120, (_x, _z, _k, out) => {
        out.grip = NaN;
      }),
    ).toThrow(RangeError);
  });
  it('mirrors left and right turns and reverses yaw while backing up', () => {
    const left = replay(-0.6, 0.8, 160),
      right = replay(0.6, 0.8, 160);
    expect(left.s.heading).toBeGreaterThan(0.35);
    expect(right.s.heading).toBeCloseTo(-left.s.heading, 7);
    expect(left.s.x).toBeCloseTo(-right.s.x, 7);
    expect(left.dynamics.roll).toBeGreaterThan(0);
    expect(replay(-0.6, -1, 120).s.heading).toBeLessThan(0);
  });
  it('pulls toward the high-grip side under braking and lengthens wet stops', () => {
    const mixed = replay(
      0,
      -1,
      60,
      (_x, _z, k, surface) => {
        if (k.endsWith('r')) surface.grip = 0.35;
      },
      15,
    );
    expect(mixed.s.heading).toBeGreaterThan(0.04);
    expect(mixed.dynamics.loads.fl).toBeGreaterThan(mixed.dynamics.loads.rl);
    const dry = replay(0, -1, 120, undefined, 15);
    const wet = replay(
      0,
      -1,
      120,
      (_x, _z, _k, surface) => {
        surface.grip = 0.55;
      },
      15,
    );
    expect(wet.s.z).toBeGreaterThan(dry.s.z + 2);
    expect(wet.s.vz).toBeGreaterThan(dry.s.vz + 4);
  });
  it('applies the parking brake to a moving car and stays at rest', () => {
    const { s, dynamics } = replay(0, 1, 120);
    for (let i = 0; i < 200; i++) dynamics.tick(s, 1, 1, true);
    expect(s).toMatchObject({ vx: 0, vz: 0, yawRate: 0 });
    const position = s.z;
    dynamics.tick(s, 1, 1, true);
    expect(s.z).toBe(position);
    expect(() => dynamics.tick({ ...s, z: NaN }, 1, 0, false)).toThrow(RangeError);
  });
  it('settles each spring after crossing the ramp', () => {
    const { s, dynamics } = replay(0, 0, 80, (_x, _z, k, out) => {
      if (k === 'fl') out.height = 0.05;
    });
    expect(dynamics.roll).toBeGreaterThan(0.01);
    expect(dynamics.pitch).toBeLessThan(-0.005);
    for (let i = 0; i < 120; i++) dynamics.tick(s, 0, 0, true);
    expect(dynamics.lift).toBeCloseTo(0, 5);
    expect(dynamics.roll).toBeCloseTo(0, 5);
  });
});

describe('handling course', () => {
  it('replays at 30/60/120 Hz including right-side water and suspension travel', () => {
    const run = (hz: number) => {
      const scene = new T.Scene(),
        world = new CollisionWorld();
      const car = createTraffic(scene, true, true);
      expect(car.dynamics).toBeNull();
      expect(scene.getObjectByName('bay-handling-course')).toBeUndefined();
      car.setDynamics(true);
      let wet = false,
        heave = 0;
      for (let i = 0; i < hz * 2.5; i++) {
        car.update(1 / hz, true, 1, 0, 0.44, world);
        const { grip, lift } = car.dynamics!;
        wet ||= grip.fr < grip.fl;
        heave = Math.max(heave, lift);
      }
      expect(wet).toBe(true);
      expect(heave).toBeGreaterThan(0.003);
      car.setDynamics(false);
      expect(car.dynamics).toBeNull();
      expect(scene.getObjectByName('bay-handling-course')!.visible).toBe(false);
      const result = [car.x, car.z, car.yaw, car.speed];
      car.dispose();
      expect(scene.children).toHaveLength(0);
      return result;
    };
    const sixty = run(60);
    expect(run(30)).toEqual(sixty);
    expect(sixty).toEqual(run(120));
  });
  it('dents the nose at impact, keeps wheels independent, and repairs exactly', () => {
    const scene = new T.Scene(),
      world = new CollisionWorld();
    const car = createTraffic(scene, true, true);
    world.addBox('wall', -3, -5, -2, 6);
    const shell = scene.getObjectByName('lacquer') as T.Mesh;
    const positions = shell.geometry.getAttribute('position');
    const original = new Float32Array(positions.array);
    const wheel = (scene.getObjectByName('alloy') as T.Mesh).geometry.getAttribute('position');
    const tire = new Float32Array(wheel.array);
    car.setDynamics(true);
    for (let i = 0; i < 120; i++) car.update(1 / 60, true, 1, 0, 0, world);
    expect(car.dynamics!.damage).toBeGreaterThan(0);
    expect(car.x).toBeLessThan(-5);
    expect(positions.array).not.toEqual(original);
    expect(wheel.array).toEqual(tire);
    car.repair();
    expect(positions.array).toEqual(original);
    expect(car.dynamics!.damage).toBe(0);
    car.dispose();
  });
});
