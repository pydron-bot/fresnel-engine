/** Getting into Curbside's boats and out again (`boatBoarding.ts`), watched frame by frame. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildHumanoidRig, humanoidDims, HumanoidStance } from '../src/kits/characters/index';
import { BoatBoarding } from '../examples/curbside-city/boatBoarding';
import { boatModel } from '../examples/curbside-city/boatModels';
import { BOAT_SPECS, BoatFleet, type Boat, type BoatKind } from '../examples/curbside-city/boats';

const KINDS = Object.keys(BOAT_SPECS) as BoatKind[], DT = 1 / 60, HIP = 0.75, PIER = 0.75;
const rigs = (): THREE.Object3D => buildHumanoidRig(humanoidDims()).root;
/** Sitting as the game's `Ride` clip has it: hips at 0.75, thighs forward. */
const RIDE = new THREE.AnimationClip('Ride', 1, [
  new THREE.VectorKeyframeTrack('hips.position', [0], [0, HIP, 0]),
  new THREE.QuaternionKeyframeTrack('thighL.quaternion', [0], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.4).toArray()),
  new THREE.QuaternionKeyframeTrack('thighR.quaternion', [0], new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.4).toArray()),
]);

/** A boat beside a pier whose edge lies `gap` m off its side, on waves of this height. */
function scene(kind: BoatKind, side: 1 | -1, waves: number, gap = 0.4) {
  let time = 0;
  const wave = (x: number, z: number): number => waves * Math.sin(time * 1.5 + x * 0.2 + z * 0.1), at = { height: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0 };
  const sea = { level: 0, heightAt: wave, depthAt: () => 6, shelterAt: () => 0, foam: null, sample: (x: number, z: number, out: typeof at) => Object.assign(out, at, { height: wave(x, z) }) };
  const fleet = new BoatFleet({ sea: sea as never, solidAt: () => false }), boat = fleet.add(kind, 40, 25, 0.7, { tied: true });
  const edge = boatModel(kind).side.outer + gap, across = (x: number, z: number): number => (Math.cos(0.7) * (x - 40) - Math.sin(0.7) * (z - 25)) * side;
  const shore = { dry: (x: number, z: number) => across(x, z) > edge, ground: () => PIER, water: wave };
  const step = (): void => {
    time += DT;
    fleet.update(DT);
    boat.hull.interpolate(fleet.alpha);
  };
  for (let i = 0; i < 120; i++) step();
  /** `out` m from the boat's middle on this side, `along` ahead of it. */
  const spot = (out: number, along: number): THREE.Vector3 => new THREE.Vector3(40 + Math.cos(0.7) * out * side + Math.sin(0.7) * along, 0, 25 - Math.sin(0.7) * out * side + Math.cos(0.7) * along);
  return { boat, shore, step, spot, edge };
}
const look = (b: BoatBoarding, rig: THREE.Object3D): HumanoidStance => {
  const out = new HumanoidStance();
  rig.updateMatrixWorld(true);
  b.puppet.read((n, m) => void m.copy((rig.name === n ? rig : rig.getObjectByName(n)!).matrixWorld), out);
  return out;
};
/** Plays it to the end; how fast anything moved against the boat, and how far the body had to give way. */
function watch(b: BoatBoarding, boat: Boat, step: () => void, each?: (s: HumanoidStance, t: number) => void): { fastest: number; seconds: number; end: HumanoidStance } {
  let was: HumanoidStance | null = null, fastest = 0, n = 0;
  for (; n < 900; n++) {
    step();
    const rig = b.update(DT);
    if (!rig) break;
    const s = look(b, rig);
    for (const p of [s.hips, s.armL.at, s.armR.at, s.legL.at, s.legR.at]) expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
    if (was) for (const k of ['armL', 'armR', 'legL', 'legR'] as const) fastest = Math.max(fastest, s[k].at.distanceTo(was[k].at) / DT);
    if (was) fastest = Math.max(fastest, s.hips.distanceTo(was.hips) / DT);
    each?.(s, n * DT);
    was = s;
  }
  expect(n).toBeLessThan(900);
  expect(boat.alive).toBe(true);
  return { fastest, seconds: n * DT, end: was! };
}

describe.each(KINDS)('boarding the %s', (kind) => {
  for (const side of [1, -1] as const) for (const waves of [0, 0.35]) {
    const sea = waves ? 'in a sea' : 'in a calm', port = side > 0 ? 'port' : 'starboard';
    for (const from of ['pier', 'water'] as const) it(`from the ${from}, ${port}, ${sea}: no limb jumps, and they end at the helm`, () => {
      const w = scene(kind, side, waves), model = rigs(), b = new BoatBoarding({ rig: rigs(), clips: [RIDE] }, w.shore, HIP);
      const at = w.spot(from === 'pier' ? w.edge + 0.9 : w.edge + 0.6, boatModel(kind).gate + (from === 'pier' ? 1.6 : 0.5));
      if (from === 'water') w.shore.dry = () => false;
      model.position.set(at.x, from === 'pier' ? PIER : -1.2, at.z);
      b.board(w.boat, model);
      expect(b.outside).toBe(true);
      const { fastest, seconds, end } = watch(b, w.boat, w.step);
      expect(fastest).toBeLessThan(11);
      expect(seconds).toBeLessThan(6);
      const helm = boatModel(kind).helm.clone().applyQuaternion(w.boat.hull.renderQuaternion).add(w.boat.hull.renderPosition);
      expect(end.hips.distanceTo(helm)).toBeLessThan(0.15);
      expect(b.outside).toBe(false);
    });
    for (const dry of [true, false]) it(`and ${dry ? 'back onto the pier' : 'over the side'}, ${port}, ${sea}`, () => {
      const w = scene(kind, side, waves), b = new BoatBoarding({ rig: rigs(), clips: [RIDE] }, w.shore, HIP), model = rigs();
      const helm = boatModel(kind).helm;
      model.quaternion.copy(w.boat.hull.renderQuaternion);
      model.position.copy(helm).setY(helm.y - HIP).applyQuaternion(model.quaternion).add(w.boat.hull.renderPosition);
      const to = w.spot(w.edge + (dry ? 0.35 : 1.2), boatModel(kind).gate);
      b.leave(w.boat, model, { x: to.x, y: dry ? PIER : -1.2, z: to.z, yaw: 0.7, dry });
      expect(b.outside).toBe(false);
      const { fastest, seconds, end } = watch(b, w.boat, w.step);
      expect(fastest).toBeLessThan(12);
      expect(seconds).toBeLessThan(4);
      expect(Math.hypot(end.hips.x - to.x, end.hips.z - to.z)).toBeLessThan(0.1);
    });
  }
});

describe('boarding', () => {
  it('stops when the boat goes down', () => {
    const w = scene('rescue', 1, 0), b = new BoatBoarding({ rig: rigs(), clips: [RIDE] }, w.shore, HIP), model = rigs();
    model.position.copy(w.spot(w.edge + 0.5, 0));
    b.board(w.boat, model);
    expect(b.update(DT)).not.toBeNull();
    w.boat.sinking = 0;
    expect(b.update(DT)).toBeNull();
    expect(b.busy).toBe(false);
  });
});

describe('the player in the water', () => {
  /** How far their back leans from upright, rad. */
  const lean = (s: HumanoidStance): number => new THREE.Vector3(0, 1, 0).applyQuaternion(s.turn).angleTo(new THREE.Vector3(0, 1, 0));
  const swimmer = () => {
    const model = rigs(), b = new BoatBoarding({ rig: rigs(), clips: [RIDE] }, { dry: () => false, ground: () => 0, water: (x) => 0.1 * Math.sin(x) }, HIP), at = { x: 0, z: 0, yaw: 0, speed: 0, swims: true, model };
    let fastest = 0, was: HumanoidStance | null = null;
    const go = (seconds: number, speed: number, swims = true): HumanoidStance | null => {
      let s: HumanoidStance | null = null;
      for (let t = 0; t < seconds; t += DT) {
        Object.assign(at, { speed, swims, z: at.z + speed * DT });
        model.position.set(at.x, swims ? -1.2 : 0, at.z);
        const rig = b.update(DT, at);
        s = rig && look(b, rig);
        if (s && was) fastest = Math.max(fastest, s.hips.distanceTo(was.hips) / DT, s.legL.at.distanceTo(was.legL.at) / DT);
        was = s;
      }
      return s;
    };
    return { go, b, get fastest() { return fastest; } };
  };
  it('lies on their front while they get on, treads water upright when they don’t, and no limb jumps', () => {
    const w = swimmer();
    expect(lean(w.go(2, 0)!)).toBeLessThan(0.5);
    const s = w.go(3, 3)!;
    expect(lean(s)).toBeGreaterThan(0.9);
    // At the surface, not under it and not on it.
    expect(s.hips.y).toBeLessThan(0);
    expect(s.hips.y).toBeGreaterThan(-0.5);
    expect(w.b.busy).toBe(false);
    expect(lean(w.go(2, 0)!)).toBeLessThan(0.5);
    expect(w.fastest).toBeLessThan(11);
  });
  it('stands up again where it gets shallow, and is the clips’ from then on', () => {
    const w = swimmer();
    w.go(3, 3);
    expect(w.go(0.2, 3, false)).not.toBeNull();
    expect(w.go(0.6, 3, false)).toBeNull();
  });
});
