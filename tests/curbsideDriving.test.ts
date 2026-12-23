import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { GameCameraRig } from '../src/core/camera';
import { shapeAxis } from '../src/input/stick';
import { forwardSpeed, lateralSpeed, vehicleSpeed } from '../src/kits/vehicles/index';
import {
  chassisFor,
  chaseRate,
  cornerLead,
  DRIVE_MODES,
  driveMode,
  RoadFeedback,
  roadSteer,
  stickStyle,
  type DriveMode,
} from '../examples/curbside-city/driving';
import { CourseRun, gates, courseSurface } from '../examples/curbside-city/drivingCourse';
import { SportDrive } from '../examples/curbside-city/sportDrive';
import { createPhysicsCar, stepCurbsideCar } from '../examples/curbside-city/curbsidePhysics';
import { ALL_VEHICLE_ARCHETYPES, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';

const dt = 1 / 60;
const gas = { throttle: 1, steer: 0, handbrake: false };
function pulse(mode: DriveMode, stick: number, speed = 30) {
  const car = createPhysicsCar('sedan', 0, 0, 0);
  car.vz = speed;
  const driver = new SportDrive(mode, false);
  for (let i = 0; i < 60; i++) driver.step(car, { ...gas, steer: i < 15 ? shapeAxis(stick, 0.08, 1.5) : 0 }, dt);
  return (-car.heading * 180) / Math.PI;
}

describe('player driving profiles', () => {
  it('upgrades old or damaged saves to Balanced and retains explicit choices', () => {
    for (const v of [undefined, null, 'unknown', 42]) expect(driveMode(v)).toBe('balanced');
    for (const { value } of DRIVE_MODES) expect(driveMode(value)).toBe(value);
    expect(stickStyle('classic', false)).toBe('floating');
    expect(stickStyle('balanced', false)).toBe('anchored');
    expect(stickStyle('balanced', true)).toBe('horizontal');
  });

  it('gives a meaningful last quarter of the stick and preserves full emergency lock', () => {
    const result = DRIVE_MODES.map(({ value }) => [
      value,
      ...[0.25, 0.5, 0.75, 1].map((x) => pulse(value, x).toFixed(2)),
    ]);
    console.table(result);
    expect(pulse('balanced', 0.75)).toBeLessThan(pulse('balanced', 1) * 0.8);
    expect(pulse('balanced', 1)).toBeGreaterThan(0.85 * pulse('classic', 1));
    expect(pulse('balanced', 0.25)).toBeLessThan(pulse('classic', 0.25));
    expect(pulse('balanced', -0.5)).toBeCloseTo(-pulse('balanced', 0.5));
    expect(pulse('arcade', 1)).toBeGreaterThan(pulse('balanced', 1));
    expect(pulse('simulation', 1)).toBeLessThan(pulse('balanced', 1));
  });

  it('uses the original integrator unchanged for Classic and never alters shared AI specs', () => {
    for (const arch of ALL_VEHICLE_ARCHETYPES) {
      const a = createPhysicsCar(arch),
        b = createPhysicsCar(arch);
      const spec = { ...VEHICLE_SPECS[arch] };
      const driver = new SportDrive('classic', false);
      for (let i = 0; i < 120; i++) {
        const c = { ...gas, steer: Math.sin(i * dt * 4), handbrake: i > 85 };
        driver.step(a, c, dt);
        stepCurbsideCar(b, c, dt);
      }
      expect(a).toEqual(b);
      driver.mode = 'balanced';
      driver.step(a, gas, dt);
      expect(Number.isFinite(a.heading)).toBe(true);
      expect(VEHICLE_SPECS[arch]).toEqual(spec);
    }
  });

  it('retains the long rear axle and gives bikes a smaller turning radius', () => {
    const bus = chassisFor('bus', 'balanced'),
      bike = chassisFor('scooter', 'balanced');
    expect(bus.pivot).toBe(VEHICLE_SPECS.bus.pivot);
    expect(bus.steerFullSpeed / bus.steerRate).toBeGreaterThan(bike.steerFullSpeed / bike.steerRate);
    expect(chassisFor('sedan', 'balanced').pivot).toBeGreaterThan(0);
  });

  it('responds to wet grip and load, with a limited correction on drift release', () => {
    const spec = chassisFor('sports', 'balanced');
    const steer = (grip: number, load: number) => roadSteer(spec, 'balanced', 0.6, 25, 0, grip, 0, 0, false, load);
    expect(steer(0.7, 0.5)).toBeLessThan(steer(1, 0.5));
    expect(steer(1, 0.65)).toBeGreaterThan(steer(1, 0.4));
    const correct = (mode: DriveMode) => roadSteer(spec, mode, 0, 20, 8, 1, 0, 1, false, 0.5);
    expect(correct('arcade')).toBeLessThan(correct('balanced'));
    expect(correct('balanced')).toBeLessThan(0);
    expect(correct('simulation')).toBe(0);
    const tiny = roadSteer(spec, 'balanced', -0.001, 20, 8, 1, 0, 1, false, 0.5);
    expect(Math.abs(tiny - correct('balanced'))).toBeLessThan(0.002);
    expect(roadSteer(spec, 'balanced', -1, 20, 8, 1, 0, 1, false, 0.5)).toBe(-1);
    expect(roadSteer(spec, 'balanced', 1, 23, 5, 1, 0, 1, true, 0.5)).toBe(1);
  });

  it('recovers after a handbrake turn and keeps reverse steering inverted', () => {
    const driver = new SportDrive('balanced', false);
    const car = createPhysicsCar('sports', 0, 0, 0);
    car.vz = 20;
    for (let i = 0; i < 20; i++) driver.step(car, { ...gas, steer: 0.8, handbrake: true }, dt);
    expect(car.slide).toBe(1);
    expect(lateralSpeed(car)).toBeGreaterThan(2);
    for (let i = 0; i < 100; i++) driver.step(car, { ...gas, throttle: 0 }, dt);
    expect(car.slide).toBe(0);
    expect(Math.abs(lateralSpeed(car))).toBeLessThan(0.1);
    expect(Math.abs(car.yawRate)).toBeLessThan(0.01);
    car.heading = 0;
    car.vx = 0;
    car.vz = -6;
    driver.step(car, { ...gas, throttle: -1, steer: 1 }, dt);
    expect(car.yawRate).toBeGreaterThan(0);
  });

  it('dips under braking and forgets spring state on a reset', () => {
    const driver = new SportDrive('balanced', false);
    const car = createPhysicsCar('pickup', 0, 0, 0);
    car.vz = 24;
    for (let i = 0; i < 14; i++) driver.step(car, { ...gas, throttle: -1 }, dt);
    expect(driver.snapshot.pitch).toBeGreaterThan(0);
    expect(forwardSpeed(car)).toBeLessThan(24);
    driver.reset();
    expect(driver.snapshot.travel).toEqual([0, 0, 0, 0]);
  });

  it('limits corner anticipation, respects orbit and keeps the classic follow rate', () => {
    const rig = new GameCameraRig(new THREE.PerspectiveCamera());
    rig.yaw = 0;
    rig.chaseFollowRate = chaseRate('balanced');
    const target = {
      yaw: -Math.PI,
      speed: 20,
      position: new THREE.Vector3(),
      chaseYawLead: cornerLead('balanced', 20, 3, 0, 0),
    };
    expect(target.chaseYawLead).toBe(0.16);
    rig.holdFollow = true;
    rig.update(dt, target, 0, 0, 0);
    expect(rig.yaw).toBe(0);
    rig.holdFollow = false;
    rig.update(dt, target, 0, 0, 0);
    expect(rig.yaw).toBeGreaterThan(0);
    expect(chaseRate('classic')).toBe(2.8);
    expect(cornerLead('classic', 20, 3, 0, 0)).toBe(0);
    expect(cornerLead('balanced', -4, 3, 0, 0)).toBe(0);
  });

  it('fires once per road edge or loss of grip', () => {
    const f = new RoadFeedback();
    expect(f.step(dt, 18, 0, true)).toBe(0);
    expect(f.step(dt, 18, 0, false)).toBeGreaterThan(0);
    expect(f.step(dt, 18, 0, true)).toBe(0);
    expect(f.step(1, 18, 7, true)).toBeGreaterThan(0);
    expect(f.step(1, 18, 7, true)).toBe(0);
  });
});

describe('Proving Ground', () => {
  it('requires every gate in sequence and a full stop inside the box', () => {
    const run = new CourseRun();
    run.step(dt, 60, 0, 5, 0);
    expect(run.next).toBe(0);
    for (const gate of gates) run.step(dt, gate.x, gate.z, 20, 5);
    expect(run.complete).toBe(false);
    run.step(dt, 60, 0, 0, 0);
    expect(run.complete).toBe(true);
    expect(run.peakSlip).toBeGreaterThan(10);
    expect(courseSurface(60, -80)).toBe('wet');
    expect(courseSurface(30, -80)).toBe('grass');
  });

  for (const { value } of DRIVE_MODES)
    it('can drive the full route at a moderate pace in ' + value, () => {
      const run = new CourseRun(),
        car = createPhysicsCar('sports'),
        driver = new SportDrive(value, false);
      for (let i = 0; i < 3600 && !run.complete; i++) {
        const { x, z } = run.target;
        const diff = Math.atan2(x - car.x, z - car.z) - car.heading;
        const steer = Math.max(-1, Math.min(1, -Math.atan2(Math.sin(diff), Math.cos(diff)) * 1.3));
        const dist = Math.hypot(x - car.x, z - car.z);
        const want = run.next === gates.length - 1 ? Math.min(12, dist * 1.2) : 12;
        const throttle = Math.max(-1, Math.min(1, (want - vehicleSpeed(car)) * 0.5));
        const surface = courseSurface(car.x, car.z);
        expect(surface).not.toBe('grass');
        driver.step(car, { steer, throttle, handbrake: false }, dt, car.damage, {
          grip: surface === 'wet' ? 0.7 : 1,
          top: 1,
        });
        run.step(dt, car.x, car.z, vehicleSpeed(car), lateralSpeed(car));
      }
      expect(run.complete).toBe(true);
    });
});
