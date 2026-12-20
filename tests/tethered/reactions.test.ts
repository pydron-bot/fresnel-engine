import { expect, describe, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  animateFrame,
  animHit,
  animReset,
  ViewSway,
  newAnim,
  type AnimInput,
} from '../../examples/tethered/src/client/frameanim.ts';
import { buildFrame } from '../../examples/tethered/src/client/models.ts';
import { RelayBeacon } from '../../examples/tethered/src/client/relayBeacon.ts';

const idle: AnimInput = {
  vel: { x: 0, y: 0, z: 0 },
  yaw: 0,
  pitch: 0,
  onGround: true,
  crouch: 0,
  sliding: false,
  lunging: false,
};

describe('Tether procedural aiming and reactions', () => {
  it('keeps the ADS forearm aligned while strafing, flinching, turning and crouching', () => {
    const f = buildFrame(0);
    const dot = new THREE.Vector3();
    for (const yaw of [0, -1, 2]) {
      f.root.rotation.y = yaw;
      animHit(f.anim, 30, true, { x: 3, z: -2, yaw });
      for (const pitch of [-0.61, 0, 0.49]) {
        animateFrame(f, { ...idle, yaw, pitch, vel: { x: 5, y: 0, z: -7 }, crouch: 0.8, ads: 1 }, 1 / 30);
        f.root.updateMatrixWorld();
        dot.set(0, -1, 0).transformDirection(f.elbowR.matrixWorld);
        const aim = new THREE.Vector3(
          -Math.sin(yaw) * Math.cos(pitch),
          Math.sin(pitch),
          -Math.cos(yaw) * Math.cos(pitch),
        );
        expect(dot.dot(aim)).toBeCloseTo(1, 6);
      }
    }
  });

  it('mirrors hits in the victim frame, bounds repeated impulses and returns to rest', () => {
    const a = buildFrame(0),
      b = newAnim();
    animHit(a.anim, 40, false, { x: 1, z: 0, yaw: 0 });
    animHit(b, 40, false, { x: 1, z: 0, yaw: Math.PI });
    expect(a.anim.stagger.v).toBeGreaterThan(0);
    expect(a.anim.stagger.v).toBeCloseTo(-b.stagger.v);
    expect(a.anim.twist.v).toBeCloseTo(-b.twist.v);
    for (let i = 0; i < 20; i++) animHit(a.anim, 90, true, { x: 4, z: 3, yaw: 0 });
    expect(a.anim.stagger.v).toBeLessThanOrEqual(21);
    expect(a.anim.rock.v).toBeLessThan(0);
    for (let i = 0; i < 60; i++) animateFrame(a, idle, 1 / 30);
    expect(a.anim.stagger.x).toBeCloseTo(0, 5);
    expect(a.anim.rock.x).toBeCloseTo(0, 4);
    animReset(a.anim);
    expect(a.anim.stagger).toEqual({ x: 0, v: 0 });
  });

  it('wraps weapon inertia across ±pi, steadies in ADS and clears on camera changes', () => {
    const sway = new ViewSway();
    sway.update(Math.PI - 0.01, 0, 0, 1 / 60);
    sway.update(-Math.PI + 0.01, 0, 0, 1 / 60);
    const hip = sway.x;
    expect(hip).toBeGreaterThan(0);
    sway.reset();
    expect(sway.x).toBe(0);
    sway.update(0, 0, 1, 1 / 60);
    sway.update(0.02, 0, 1, 1 / 60);
    expect(sway.x).toBeCloseTo(hip * 0.08);
    for (let i = 0; i < 90; i++) sway.update(0.02, 0, 1, 1 / 60);
    expect(sway.x).toBeCloseTo(0, 6);
  });
});

it('uses three batched draws, a 7m boundary and one capture-clock tick per second', () => {
  const beacon = new RelayBeacon();
  const root = new THREE.Group();
  root.add(beacon.group);
  const r = { x: 0, y: 0, z: 0, owner: 0, index: 0, remaining: 30 };
  beacon.update(r, 0);
  const [ring, clock] = beacon.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
  expect(beacon.group.children).toHaveLength(3);
  expect(ring.material.color.b).toBeGreaterThan(ring.material.color.r);
  const pos = ring.geometry.attributes.position;
  let maxRadius = 0;
  for (let i = 0; i < pos.count; i++) maxRadius = Math.max(maxRadius, Math.hypot(pos.getX(i), pos.getZ(i)));
  expect(maxRadius).toBeCloseTo(7);
  expect(clock.geometry.drawRange.count).toBe(30 * 6);
  beacon.update({ ...r, z: -21, index: 1, owner: 1, remaining: 7 }, 53);
  expect(beacon.group.position.z).toBe(-21);
  expect(clock.geometry.drawRange.count).toBe(7 * 6);
  expect(ring.material.color.r).toBeGreaterThan(ring.material.color.b);
  beacon.dispose();
  expect(root.children).toHaveLength(0);
});
