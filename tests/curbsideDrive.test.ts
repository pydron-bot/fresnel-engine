import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildTaggedArchetypeGeometry } from '../src/assets/vehicleGlb';
import { createPhysicsCar, stepCurbsideCar } from '../examples/curbside-city/curbsidePhysics';
import { weatherPixelRatioCaps } from '../examples/curbside-city/roadmapWeather';
import { PhoneWeatherBudget } from '../examples/curbside-city/tierSizes';
import { SportDrive, usesSportDrive } from '../examples/curbside-city/sportDrive';
import { attachSportWheels } from '../examples/curbside-city/sportWheels';
import { resetDamage } from '../src/physics/vehicleDamage';

const gas = { throttle: 1, steer: 0, handbrake: false };
const dt = 1 / 60;

describe('phone weather chase', () => {
  it('keeps regular and full-quality pixel density and opts the night launch into the cap', () => {
    expect(weatherPixelRatioCaps('?sport=1')).toBeUndefined();
    expect(weatherPixelRatioCaps('?afterhours=1')).toEqual({ phone: 1.2 });
    expect(weatherPixelRatioCaps('?afterhours=1&weatherQuality=full')).toBeUndefined();
  });

  it('requires sustained pressure, holds a dead band, recovers slowly and resets on camera switches', () => {
    const b = new PhoneWeatherBudget();
    const normal = b.update(true, 0, 16)!;
    expect(b.update(true, 5, 100)).toBe(normal);
    for (let i = 0; i < 30; i++) b.update(true, 1 / 30, 33);
    const light = b.current!;
    expect(light.density).toBeLessThan(normal.density);
    expect(light.props).toBeLessThan(normal.props);
    for (let i = 0; i < 300; i++) b.update(true, dt, 20);
    for (let i = 0; i < 160; i++) b.update(true, dt, 16.7);
    expect(b.current).toBe(light);
    for (let i = 0; i < 30; i++) b.update(true, dt, 16.7);
    expect(b.current).toBe(normal);
    expect(b.update(false, dt, 16)).toBeNull();
  });
});

describe('Curbside sport package', () => {
  it('is URL opt-in only and leaves bikes on the usual step', () => {
    for (const search of ['', '?roadmap=1', '?bay=1', '?sport=0'])
      expect(usesSportDrive(new URLSearchParams(search))).toBe(false);
    for (const search of ['?sport=1', '?afterhours=1'])
      expect(usesSportDrive(new URLSearchParams(search))).toBe(true);
    const drive = new SportDrive(),
      a = createPhysicsCar('scooter'),
      b = createPhysicsCar('scooter');
    for (let i = 0; i < 90; i++) {
      drive.step(a, gas, dt);
      stepCurbsideCar(b, gas, dt);
    }
    expect(a).toEqual(b);
    expect(drive.active).toBe(false);
  });

  it('squats on launch, transfers weight under braking, rolls and turns the outside wheel faster', () => {
    const d = new SportDrive(),
      s = createPhysicsCar('sports', 0, 0, 0);
    for (let i = 0; i < 65; i++) d.step(s, gas, dt);
    expect(d.snapshot.pitch).toBeLessThan(0);
    expect(d.snapshot.loads.fl).toBeLessThan(d.snapshot.loads.rl);
    for (let i = 0; i < 30; i++) d.step(s, { ...gas, steer: -0.8 }, dt);
    expect(d.snapshot.loads.fr).toBeGreaterThan(d.snapshot.loads.fl);
    expect(d.snapshot.roll).toBeGreaterThan(0);
    expect(d.snapshot.angles[0]).not.toBeCloseTo(d.snapshot.angles[1]);
    for (let i = 0; i < 15; i++) d.step(s, { ...gas, throttle: -1 }, dt);
    expect(d.snapshot.pitch).toBeGreaterThan(0);
    const { fl, fr, rl, rr } = d.snapshot.loads;
    expect(fl + fr + rl + rr).toBeCloseTo(1260 * 9.81);
  });

  it('preserves launch, locks the rear on a moving handbrake turn and releases loads in air', () => {
    const d = new SportDrive(),
      s = createPhysicsCar('sports');
    for (let i = 0; i < 60; i++) d.step(s, { ...gas, handbrake: true }, dt);
    expect(d.snapshot.angles[0]).toBe(0);
    expect(d.snapshot.angles[2]).not.toBe(0);
    for (let i = 0; i < 20; i++) d.step(s, gas, dt);
    const before = d.snapshot.angles[2];
    d.step(s, { ...gas, handbrake: true }, dt);
    expect(d.snapshot.angles[2]).toBe(before);
    s.airborne = true;
    s.y = 1.5;
    d.step(s, gas, dt);
    expect(d.snapshot.loads.lifted).toBe(4);
  });

  it('retains wet traction, reduces engine pull with body damage and restores it on repair', () => {
    const race = (health: number, grip = 1) => {
      const d = new SportDrive(),
        s = createPhysicsCar('sports', 0, 0, 0);
      s.damage.health *= health;
      for (let i = 0; i < 120; i++) d.step(s, gas, dt, s.damage, { grip, top: 1 });
      return { d, s };
    };
    const good = race(1),
      hurt = race(0.4),
      wet = race(1, 0.65);
    expect(hurt.s.vz).toBeLessThan(good.s.vz * 0.9);
    expect(wet.d.snapshot.grip).toBeCloseTo(good.d.snapshot.grip * 0.65);
    resetDamage(hurt.s.damage);
    hurt.d.step(hurt.s, gas, dt);
    expect(hurt.d.snapshot.damage).toBe(0);
  });

  it('animates only player wheels without another draw or edits to shared geometry', () => {
    const source = new THREE.Group(),
      root = new THREE.Group();
    const material = new THREE.MeshStandardMaterial();
    for (const name of ['FL', 'FR', 'RL', 'RR']) {
      const wheel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.6), material);
      wheel.name = 'sports_wheel_' + name;
      wheel.position.set(name[1] === 'L' ? 0.85 : -0.85, 0.31, name[0] === 'F' ? 1.3 : -1.3);
      source.add(wheel);
    }
    const bumper = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.2, 0.1), material);
    bumper.position.set(0, 0.3, 2.1);
    source.add(bumper);
    const geometry = buildTaggedArchetypeGeometry(source)!;
    const player = new THREE.Mesh(geometry, material);
    root.add(player);
    const d = new SportDrive();
    const wheels = attachSportWheels(root, source, d)!;
    d.wheels.fl.angle = 1.3;
    wheels.update(null);
    expect(root.children).toHaveLength(1);
    expect(player.geometry.getAttribute('position').getY(0)).not.toBeCloseTo(
      geometry.getAttribute('position').getY(0),
    );
    expect(player.geometry.getAttribute('position').getY(40)).toBeCloseTo(
      geometry.getAttribute('position').getY(40),
    );
    const bumperIndex = geometry.getAttribute('position').count - 1;
    const bumperZ = geometry.getAttribute('position').getZ(bumperIndex);
    wheels.dent({ x: 10, z: 0, heading: Math.PI / 2 }, { x: 12.1, z: 0 }, 20);
    wheels.update(null);
    expect(player.geometry.getAttribute('position').getZ(bumperIndex)).toBeLessThan(bumperZ);
    wheels.repair();
    wheels.update(null);
    expect(player.geometry.getAttribute('position').getZ(bumperIndex)).toBe(bumperZ);
    wheels.dispose();
    expect(player.geometry).toBe(geometry);
  });
});
