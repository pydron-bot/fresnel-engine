import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CurbsideRampMesh } from '../examples/curbside-city/rampMesh';
import {
  brakePoolParams,
  LITTER_LIES,
  stepLitterParticles,
  stepShellCasings,
  withBack,
  type LitterPieceState,
  type ShellCasingState,
} from '../examples/curbside-city/curbsideFlourishes';
import {
  ORBIT_EASE_AFTER,
  stepChaseOrbit,
  touchLookCurve,
  type LookState,
} from '../examples/curbside-city/firstPersonLook';

describe('Curbside flourishes & third-person touch overhaul', () => {
  it('a piece of litter is there from both sides, though each triangle is drawn from one', () => {
    const geo = withBack(new THREE.PlaneGeometry(0.24, 0.16));
    const piece = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.FrontSide }));
    for (const z of [1, -1]) {
      const [hit] = new THREE.Raycaster(new THREE.Vector3(0.03, 0.02, z), new THREE.Vector3(0, 0, -z)).intersectObject(piece);
      expect(hit?.face?.normal.z).toBeCloseTo(z);
      expect(hit.normal?.z ?? z).toBeCloseTo(z);
    }
  });

  it('the arrows before a ramp are seen from above and point at it', () => {
    const scene = new THREE.Scene();
    new CurbsideRampMesh(scene, [{ x: 0, z: 0, heading: 0, width: 4, length: 6, height: 1.5 } as ConstructorParameters<typeof CurbsideRampMesh>[1][number]]);
    const arrows = scene.getObjectByName('ramp-chevrons') as THREE.InstancedMesh;
    const at = new THREE.Vector3(), m = new THREE.Matrix4();
    arrows.getMatrixAt(0, m);
    at.setFromMatrixPosition(m);
    const look = (dz: number) => new THREE.Raycaster(new THREE.Vector3(at.x, 5, at.z + dz), new THREE.Vector3(0, -1, 0)).intersectObject(arrows)[0];
    expect(look(0.2)?.uv?.y).toBeGreaterThan(look(-0.2)!.uv!.y);
  });

  it('brakePoolParams computes rear-aligned glow pools scaling with wetness and night', () => {
    expect(brakePoolParams(0, 0, 0, 0.05, 0, 0)).toBeNull();
    const dryDay = brakePoolParams(10, 20, 0, 1, 0, 0)!;
    const wetNight = brakePoolParams(10, 20, 0, 1, 1, 1)!;
    expect(dryDay.backX).toBeCloseTo(10, 4);
    expect(dryDay.backZ).toBeLessThan(20);
    expect(wetNight.r).toBeGreaterThan(dryDay.r * 3);
    expect(wetNight.length).toBeGreaterThan(dryDay.length);
  });

  it('stepShellCasings simulates gravity, ground bounce, and expiration', () => {
    const list: ShellCasingState[] = [{
      active: true, x: 0, y: 1.2, z: 0, vx: 2, vy: 1, vz: 0, rx: 0, ry: 0, rz: 0,
      vrx: 10, vry: 5, age: 0, life: 1.0, scale: 1, bounced: false,
    }];
    let bounced = false;
    for (let i = 0; i < 45; i++) {
      stepShellCasings(list, 1 / 60, () => 0);
      if (list[0].bounced) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(list[0].x).toBeGreaterThan(0.5);
    expect(list[0].y).toBeGreaterThanOrEqual(0.02);

    // Expire past lifetime
    for (let i = 0; i < 30; i++) stepShellCasings(list, 1 / 60, () => 0);
    expect(list[0].active).toBe(false);
  });

  it('stepLitterParticles wraps within focus box and kicks up in car wake', () => {
    const list: LitterPieceState[] = [{
      x: 2, y: 0.2, z: 2, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, phase: 0, scale: 1, kind: 0,
    }];
    stepLitterParticles(list, 0.05, 1.0, 0, 0, 1, 0, 0, 0, 18, 20);
    expect(list[0].vy).toBeGreaterThan(0);

    // Push past wrap boundary
    list[0].x = 45;
    stepLitterParticles(list, 0.016, 1.0, 0, 0, 0, 0, 100, 100, 0, 20);
    expect(Math.abs(list[0].x)).toBeLessThanOrEqual(20);
  });

  describe('litter and leaves', () => {
    const pieces = (y: number): LitterPieceState[] => Array.from({ length: 36 }, (_, i) => ({
      x: ((i * 37.3) % 36) - 18, y, z: ((i * 53.7) % 36) - 18, vx: 0, vy: 0, vz: 0, rx: 1, ry: 1, rz: i, phase: i * 1.618, scale: 1, kind: i % 3,
    }));

    it('glides down once and never climbs by itself, then lies still and flat', () => {
      const list = pieces(3);
      for (let f = 0; f < 60 * 9; f++) {
        const before = list.map((p) => p.y);
        stepLitterParticles(list, 1 / 60, f / 60, 0, 0, 0, 0, 999, 999, 0, 200);
        list.forEach((p, i) => expect(p.y).toBeLessThanOrEqual(before[i]));
      }
      const at = list.map((p) => [p.x, p.z]);
      for (let f = 0; f < 120; f++) stepLitterParticles(list, 1 / 60, 9 + f / 60, 0, 0, 0, 0, 999, 999, 0, 200);
      list.forEach((p, i) => {
        expect(p.y).toBe(LITTER_LIES);
        expect(Math.abs(Math.cos(p.rx)) + Math.abs(Math.sin(p.ry))).toBeLessThan(0.02);
        expect(Math.hypot(p.x - at[i][0], p.z - at[i][1])).toBeLessThan(0.05);
      });
    });

    it('lies on the ground most of the time in a breeze, flies more in a storm, and sticks when it is wet', () => {
      const airborne = (wind: number, wet: number, fps = 60) => {
        const list = pieces(LITTER_LIES);
        let up = 0, lifts = 0;
        for (let f = 0; f < fps * 60; f++) {
          const before = list.map((p) => p.y);
          stepLitterParticles(list, 1 / fps, f / fps, 0, 0, wind * 0.94, wind * 0.34, 999, 999, 0, 200, wet);
          list.forEach((p, i) => { if (p.y > LITTER_LIES) up++; if (p.y > LITTER_LIES && before[i] === LITTER_LIES) lifts++; });
        }
        return { share: up / (fps * 60 * list.length), lifts: lifts / list.length };
      };
      const breeze = airborne(1.17, 0), storm = airborne(6, 0), rain = airborne(1.17, 1), slow = airborne(1.17, 0, 24);
      expect(breeze.share).toBeGreaterThan(0.01);
      expect(breeze.share).toBeLessThan(0.3);
      expect(storm.share).toBeGreaterThan(breeze.share * 1.5);
      // Up with a gust and down again, not hopping.
      expect(storm.lifts).toBeLessThan(10);
      expect(rain.lifts).toBe(0);
      expect(Math.abs(slow.share - breeze.share)).toBeLessThan(0.06);
    });
  });

  it('touchLookCurve provides gentle precision for small drags and accelerates brisk flicks', () => {
    expect(touchLookCurve(0)).toBe(0);
    expect(Math.abs(touchLookCurve(1))).toBeLessThan(1); // precision mode
    expect(touchLookCurve(25)).toBeGreaterThan(25 * 1.5); // brisk flick acceleration
    expect(touchLookCurve(-12)).toBeCloseTo(-touchLookCurve(12), 6); // odd symmetry
  });

  it('stepChaseOrbit respects raised ORBIT_EASE_AFTER and holdRecenter during combat', () => {
    expect(ORBIT_EASE_AFTER).toBeGreaterThanOrEqual(3.0);
    const s: LookState = { yaw: 1.4, pitch: 0.4, idle: 0 };
    stepChaseOrbit(s, 0, 0, 0.1, 0, true, false);
    for (let i = 0; i < 60; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true, true);
    // While holdRecenter is true, camera must stay exactly where the player aimed
    expect(s.yaw).toBeCloseTo(1.4, 5);
    expect(s.pitch).toBeCloseTo(0.4, 5);

    // Once released and idle > ORBIT_EASE_AFTER while moving, it eases back behind
    s.idle = ORBIT_EASE_AFTER + 0.1;
    for (let i = 0; i < 60; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true, false);
    expect(Math.abs(s.yaw)).toBeLessThan(0.5);
  });
});
