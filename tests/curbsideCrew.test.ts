/** The people on Curbside's boats and in its water (`boatCrew.ts`, `overboard.ts`). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildHumanoidRig, humanoidDims, HumanoidPuppet, HumanoidStance } from '../src/kits/characters/index';
import { BoatCrew, type CrewBody } from '../examples/curbside-city/boatCrew';
import { boatModel } from '../examples/curbside-city/boatModels';
import { BOAT_SPECS, BoatFleet, type BoatKind } from '../examples/curbside-city/boats';
import { airTime, Overboard } from '../examples/curbside-city/overboard';

const DT = 1 / 60, HIP = 0.75, wave = (x: number): number => 0.2 * Math.sin(x * 0.3);

class Body implements CrewBody {
  readonly root = new THREE.Group();
  readonly own = buildHumanoidRig(humanoidDims()).root;
  riding = false;
  rig: THREE.Object3D | null = null;
  disposed = false;
  constructor(readonly kind: BoatKind | null) {}
  update(): void {}
  cloneRig(): THREE.Object3D { return buildHumanoidRig(humanoidDims()).root; }
  followRig(rig: THREE.Object3D | null): void { this.rig = rig; }
  boneMatrix(name: string, out: THREE.Matrix4): boolean {
    this.own.updateMatrixWorld(true);
    out.multiplyMatrices(this.root.matrixWorld, (this.own.name === name ? this.own : this.own.getObjectByName(name)!).matrixWorld);
    return true;
  }
  dispose(): void { this.disposed = true; }
}
/** Open water to the east of a shore at x = 0. */
function sea() {
  const scene = new THREE.Scene(), made: Body[] = [], splashes: number[] = [];
  const at = { height: 0, nx: 0, ny: 1, nz: 0, vx: 0, vy: 0, vz: 0 };
  const fleet = new BoatFleet({ sea: { level: 0, heightAt: wave, depthAt: (x: number) => x * 0.2, shelterAt: () => 0, foam: null, sample: (x: number, _z: number, out: object) => Object.assign(out, at, { height: wave(x) }) } as never, solidAt: () => false });
  const crew = new BoatCrew({
    scene, hip: HIP, range: 300, water: wave, depth: (x) => x * 0.2, splash: (x) => void splashes.push(x),
    make: (kind) => {
      made.push(new Body(kind));
      return made[made.length - 1];
    },
  });
  return { scene, made, splashes, fleet, crew };
}

describe('falling overboard', () => {
  it('flies as far as it says, goes under and comes up swimming, without a jump', () => {
    const p = new HumanoidPuppet(buildHumanoidRig(humanoidDims()).root), o = new Overboard(p), s = new HumanoidStance(), rig = buildHumanoidRig(humanoidDims()).root;
    rig.position.set(50, 0.4, 0);
    rig.updateMatrixWorld(true);
    p.read((n, m) => void m.copy((rig.name === n ? rig : rig.getObjectByName(n)!).matrixWorld), s);
    const height = s.hips.y, t = airTime(height, 3);
    o.throw(s, 5, 3, 0);
    let was = s.hips.clone(), hit = -1, low = 0;
    for (let i = 0; i < 300; i++) {
      if (o.update(DT, () => 0, 1)) hit = i * DT;
      expect(o.stance.hips.distanceTo(was) / DT).toBeLessThan(9);
      was = o.stance.hips.clone();
      low = Math.min(low, was.y);
    }
    expect(hit).toBeCloseTo(t, 1);
    expect(low).toBeLessThan(-0.6);
    expect(o.stance.hips.y).toBeGreaterThan(-0.5);
    expect(o.at.x).toBeGreaterThan(50 + 5 * t);
  });
});

describe('BoatCrew', () => {
  it('has somebody at the helm of each boat that sails, and nobody left when it doesn’t', () => {
    const { crew, fleet, made, scene } = sea(), a = fleet.add('rescue', 60, 0, 0.5), b = fleet.add('police', 90, 20, 2);
    fleet.update(DT);
    crew.draw(DT, { x: 60, y: 5, z: 0 }, [a, b]);
    expect(made.map((m) => m.kind)).toEqual(['rescue', 'police']);
    for (const [i, boat] of [a, b].entries()) {
      const hips = made[i].root.localToWorld(new THREE.Vector3(0, HIP, 0));
      expect(hips.distanceTo(boat.hull.toWorld(boatModel(boat.kind).helm.clone()))).toBeLessThan(1e-6);
      expect(made[i].riding).toBe(true);
    }
    crew.draw(DT, { x: 60, y: 5, z: 0 }, [a]);
    expect(made[1].disposed).toBe(true);
    expect(scene.children.length).toBe(1);
  });

  it('goes over the side, splashes once and makes for the shore, until nobody sees it', () => {
    const { crew, fleet, made, splashes } = sea(), b = fleet.add('speedboat', 80, 0, 0), eye = { x: 80, y: 4, z: 0 };
    fleet.update(DT);
    crew.draw(DT, eye, [b]);
    crew.throw(b, 2.6, 2.4, 0);
    expect(crew.swimming).toBe(1);
    for (let i = 0; i < 60 * 12; i++) crew.draw(DT, eye, []);
    expect(splashes.length).toBe(1);
    const [at] = [...crew.spots()];
    expect(at.x).toBeLessThan(80);
    expect(made[0].rig).not.toBeNull();
    crew.draw(DT, { x: 900, y: 4, z: 0 }, []);
    expect(crew.swimming).toBe(0);
    expect(made[0].disposed).toBe(true);
  });

  it('isn’t thrown onto the shore', () => {
    const { crew, fleet } = sea(), b = fleet.add('jetski', 6, 0, 0);
    fleet.update(DT);
    crew.throw(b, -6, 3, 0);
    for (let i = 0; i < 90; i++) crew.draw(DT, { x: 6, y: 4, z: 0 }, []);
    expect([...crew.spots()][0].x).toBeGreaterThan(6);
  });

  it('shows those who wait, and lets them go once they are picked up', () => {
    const { crew, made } = sea(), spots = [{ x: 50, z: 0 }, { x: 60, z: 9 }], eye = { x: 55, y: 4, z: 0 };
    crew.waiting(spots);
    crew.waiting(spots);
    expect(made.length).toBe(2);
    for (let i = 0; i < 60; i++) crew.draw(DT, eye, []);
    const at = [...crew.spots()];
    expect(Math.hypot(at[1].x - 60, at[1].z - 9)).toBeLessThan(0.01);
    crew.waiting([spots[1]]);
    expect(crew.swimming).toBe(1);
    crew.clear();
    expect(crew.swimming).toBe(0);
    expect(made.every((m) => m.disposed)).toBe(true);
  });

  it('never has more in the water than it can afford', () => {
    const { crew, fleet } = sea();
    for (const kind of [...Object.keys(BOAT_SPECS), ...Object.keys(BOAT_SPECS)] as BoatKind[]) crew.throw(fleet.add(kind, 100, 0, 0), 2, 2, 0);
    expect(crew.swimming).toBeLessThanOrEqual(6);
  });
});
