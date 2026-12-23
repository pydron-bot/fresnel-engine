import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildTaggedArchetypeGeometry } from '../src/assets/vehicleGlb';
import { createCarBodyPose } from '../src/vfx/carBody';
import { createPhysicsCar } from '../examples/curbside-city/curbsidePhysics';
import { SportDrive } from '../examples/curbside-city/sportDrive';
import { attachSportWheels } from '../examples/curbside-city/sportWheels';

const dt = 1 / 60;
const idle = { throttle: 0, steer: 0, handbrake: false };
const glb = readFileSync('examples/public/assets/curbside/coachwork.glb');

async function fixture(id: 'sports' | 'muscle' = 'sports') {
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer, '');
  const source = scene.getObjectByName(id)!;
  const original = buildTaggedArchetypeGeometry(source)!;
  const mesh = new THREE.Mesh(original, new THREE.MeshStandardMaterial());
  const root = new THREE.Group().add(mesh);
  const drive = new SportDrive();
  const wheels = attachSportWheels(root, source, drive)!;
  const car = createPhysicsCar(id, 0, 0, 0);
  drive.step(car, idle, dt);
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const norm = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
  return { car, drive, wheels, original, pos, norm, mesh };
}

describe('Curbside sport suspension and crumple zones', () => {
  it('deepens repeated strikes through crease and buckle, stays local, and restores normals and positions', async () => {
    const { car, wheels, original, pos, norm, mesh } = await fixture();
    const front = { x: 0, z: 2.15 };
    const base = original.getAttribute('position');
    const normals = original.getAttribute('normal');
    // The wheelhouse also uses tyre rubber. Steering tags isolate the front hubs.
    const pivots = original.getAttribute('aWheelPivot');
    wheels.dent(car, front, 7);
    wheels.dent(car, { x: 12, z: 18 }, 42);
    expect(wheels.snapshot).toEqual({ impacts: 0, stage: 0, maxCrush: 0 });
    wheels.dent(car, front, 12);
    expect(wheels.snapshot.stage).toBe(1);
    wheels.dent(car, front, 12);
    expect(wheels.snapshot.stage).toBe(2);
    for (let i = 0; i < 14; i++) wheels.dent(car, front, 20);
    expect(wheels.snapshot.stage).toBe(3);
    expect(wheels.snapshot.maxCrush).toBeCloseTo(0.29);
    expect(norm.array.some((x, i) => normals.array[i] !== x)).toBe(true);
    let worst = 0;
    for (let i = 0; i < pos.count; i++) {
      const delta = Math.abs(pos.getZ(i) - base.getZ(i));
      if (base.getZ(i) < 0 || pivots.getZ(i) === 1) worst = Math.max(worst, delta);
      if (!Number.isFinite(delta) || delta > 0.29001) throw new Error('invalid crush at vertex ' + i);
    }
    expect(worst).toBe(0);
    wheels.update(null);
    expect(pos.updateRanges).toEqual([{ start: 0, count: pos.count * 3 }]);
    expect(norm.updateRanges).toEqual(pos.updateRanges);
    wheels.repair();
    expect(wheels.snapshot).toEqual({ impacts: 0, stage: 0, maxCrush: 0 });
    expect(pos.array.every((x, i) => base.array[i] === x)).toBe(true);
    expect(norm.array.every((x, i) => normals.array[i] === x)).toBe(true);
    wheels.dispose();
    expect(mesh.geometry).toBe(original);
  });

  it('exposes only the crushed end, hides it on repair and releases it on swap', async () => {
    const { car, wheels, mesh } = await fixture();
    const root = mesh.parent!;
    expect(root.getObjectByName('exposed-frame')).toBeUndefined();
    for (let i = 0; i < 3; i++) wheels.dent(car, { x: 0, z: 2.15 }, 30);
    const frame = root.getObjectByName('exposed-frame') as THREE.Mesh;
    expect(frame.visible).toBe(true);
    const { drawRange, index } = frame.geometry;
    expect(drawRange.start).toBe(0);
    expect(drawRange.count).toBeLessThan(index!.count);
    for (let i = 0; i < 3; i++) wheels.dent(car, { x: 0, z: -2.15 }, 30);
    expect(drawRange.count).toBe(index!.count);
    wheels.repair();
    expect(frame.visible).toBe(false);
    for (let i = 0; i < 3; i++) wheels.dent(car, { x: 0, z: -2.15 }, 30);
    expect(frame.visible).toBe(true);
    expect(drawRange.start).toBeGreaterThan(0);
    wheels.dispose();
    expect(frame.parent).toBeNull();
  });

  it('skips parked wheel uploads and retains a pending full repair across wheel-only updates', async () => {
    const { car, drive, wheels, pos, norm } = await fixture();
    drive.wheels.fl.angle = 1.1;
    wheels.update(null);
    const version = pos.version;
    expect(pos.updateRanges[0].count).toBeLessThan(pos.count * 3);
    pos.clearUpdateRanges();
    norm.clearUpdateRanges();
    wheels.update(null);
    expect(pos.version).toBe(version);
    wheels.dent(car, { x: 0, z: -2 }, 26);
    wheels.repair();
    drive.wheels.fr.angle = 0.7;
    wheels.update(null);
    expect(pos.updateRanges).toEqual([{ start: 0, count: pos.count * 3 }]);
    expect(norm.updateRanges).toEqual(pos.updateRanges);
    wheels.dispose();
  });

  it('uses the authored axle spacing and localizes camber damage to the struck corner until repair', async () => {
    const { car, drive, wheels } = await fixture('muscle');
    expect(drive.snapshot.wheelbase).toBeCloseTo(2 * 1.425, 5); // Authored hub offsets in curbside_vehicles.py.
    car.heading = Math.PI / 2;
    wheels.dent(car, { x: 1.42, z: -0.95 }, 26);
    const bend = drive.snapshot.bend;
    expect(bend[0]).toBeGreaterThan(0.5);
    expect(bend.slice(1)).toEqual([0, 0, 0]);
    for (let i = 0; i < 80; i++) drive.step(car, idle, dt);
    expect(drive.snapshot.travel[0]).toBeGreaterThan(0.02);
    expect(drive.snapshot.roll).toBeLessThan(0);
    const prior = drive.snapshot;
    drive.step(car, idle, 0);
    expect(drive.snapshot).toEqual(prior);
    car.x += 20;
    drive.step(car, idle, dt);
    expect(drive.snapshot.bend).toEqual(bend);
    wheels.repair();
    expect(drive.snapshot.bend).toEqual([0, 0, 0, 0]);
    for (let i = 0; i < 80; i++) drive.step(car, idle, dt);
    expect(drive.snapshot.roll).toBeCloseTo(0, 5);
    wheels.dispose();
    expect(drive.snapshot.wheelbase).toBe(2.6);
  });

  it('extends the wheels during flight, compresses on touchdown and settles without shifting the jump arc', async () => {
    const { car, drive, wheels, original, pos } = await fixture();
    const base = createCarBodyPose();
    car.airborne = true;
    car.y = 7;
    for (let i = 0; i < 25; i++) drive.step(car, idle, dt);
    expect(drive.snapshot.airborne).toBe(true);
    expect(drive.snapshot.travel.every((t) => t < -0.075 && t >= -0.1)).toBe(true);
    const pose = drive.pose(base)!;
    expect(pose.lift).toBe(0);
    wheels.update(pose);
    const i = pos.count - 1;
    expect(pos.getY(i)).toBeLessThan(original.getAttribute('position').getY(i) - 0.06);
    let peak = 0;
    for (let i = 0; i < 160; i++) {
      drive.step(car, idle, dt);
      peak = Math.max(peak, drive.wheels.fl.strut.value);
    }
    expect(car.airborne).toBe(false);
    expect(car.y).toBe(0);
    expect(peak).toBeGreaterThan(0.025);
    expect(peak).toBeLessThanOrEqual(0.115);
    expect(drive.snapshot.travel.every((t) => Math.abs(t) < 0.0001)).toBe(true);
    expect(drive.pose(base)).toBe(pose);
    expect(base).toEqual(createCarBodyPose());
    wheels.dispose();
  });
});
