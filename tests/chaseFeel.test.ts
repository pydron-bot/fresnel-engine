import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GameCameraRig, type ChaseFeel } from '../src/index';
import { CurbsideCarFx } from '../examples/curbside-city/carFx';

const FEEL: ChaseFeel = { surge: 1, speed: 1, lean: 1, shake: 1 };
const DT = 1 / 60;

/** Drive along +z: `speedAt(t)` m/s, turning at `turn` rad/s; returns the rig after `seconds`. */
function drive(feel: ChaseFeel | null, seconds: number, speedAt: (t: number) => number, turn = 0) {
  const rig = new GameCameraRig(new THREE.PerspectiveCamera(58, 1.8, 0.1, 500));
  rig.feel = feel;
  rig.yaw = Math.PI;
  const at = { position: new THREE.Vector3(), yaw: 0, speed: 0 };
  for (let t = 0; t < seconds; t += DT) {
    at.speed = speedAt(t);
    at.yaw += turn * DT;
    at.position.x += Math.sin(at.yaw) * at.speed * DT;
    at.position.z += Math.cos(at.yaw) * at.speed * DT;
    rig.update(DT, at, 0, 0, 0);
  }
  const roll = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.camera.quaternion).y;
  return { rig, at, roll, distance: rig.camera.position.distanceTo(at.position) };
}

describe('the chase camera answers to the drive', () => {
  it('keeps the car about its size at speed: it comes in as the lens opens', () => {
    const plain = drive(null, 6, () => 40);
    const felt = drive(FEEL, 6, () => 40);
    expect(felt.rig.camera.fov).toBeGreaterThan(plain.rig.camera.fov + 4);
    expect(felt.distance).toBeLessThan(plain.distance - 1.5);
    expect(felt.rig.camera.position.y).toBeLessThan(plain.rig.camera.position.y);
  });

  it('is the plain follow at town speed', () => {
    const plain = drive(null, 6, () => 9);
    const felt = drive(FEEL, 6, () => 9);
    expect(felt.distance).toBeCloseTo(plain.distance, 2);
    expect(felt.roll).toBeCloseTo(0, 5);
  });

  it('leans opposite ways in opposite turns, and never far', () => {
    const left = drive(FEEL, 2, () => 22, 0.6).roll;
    const right = drive(FEEL, 2, () => 22, -0.6).roll;
    expect(Math.abs(left)).toBeGreaterThan(0.01);
    expect(Math.abs(left)).toBeLessThan(0.08);
    expect(right).toBeCloseTo(-left, 2);
  });

  it('jolts on a kick and comes back to rest', () => {
    const { rig, at } = drive(FEEL, 3, () => 0);
    const rest = rig.camera.position.clone();
    rig.kick(0, 0, 1, 0.8);
    let far = 0;
    for (let i = 0; i < 90; i++) {
      rig.update(DT, at, 0, 0, 0);
      far = Math.max(far, rig.camera.position.distanceTo(rest));
    }
    expect(far).toBeGreaterThan(0.2);
    expect(far).toBeLessThan(1.6);
    expect(rig.camera.position.distanceTo(rest)).toBeLessThan(0.02);
  });

  it('ignores a kick without feel (reduced motion)', () => {
    const { rig, at } = drive(null, 3, () => 0);
    const rest = rig.camera.position.clone();
    rig.kick(0, 0, 1, 0.8);
    rig.update(DT, at, 0, 0, 0);
    expect(rig.camera.position.distanceTo(rest)).toBeLessThan(1e-3);
  });
});

describe('sparks off the bodywork', () => {
  const rig = () => {
    const fx = new CurbsideCarFx(new THREE.Scene(), { emit() {} } as never, () => 0);
    const seen: { scale: number; dx: number }[] = [];
    fx.spark = (_x, _y, _z, scale, dx) => void seen.push({ scale, dx });
    return { fx, seen };
  };
  it('a crash throws them, a nudge does not, a hard one throws more', () => {
    const { fx, seen } = rig();
    fx.crash(0, 0, 3);
    expect(seen).toHaveLength(0);
    fx.crash(0, 0, 8);
    fx.crash(0, 0, 18);
    expect(seen[1].scale).toBeGreaterThan(seen[0].scale);
  });
  it('a scrape streams them back, not one a physics step, and only at speed', () => {
    const { fx, seen } = rig();
    fx.scrape(0, 0, 3, 0);
    expect(seen).toHaveLength(0);
    fx.scrape(0, 0, 20, 0);
    fx.scrape(0, 0, 20, 0);
    expect(seen).toHaveLength(1);
    expect(seen[0].dx).toBeLessThan(0);
  });
});
