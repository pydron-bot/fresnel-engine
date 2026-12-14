/**
 * Curbside Phase 5 (v6.6.0): knockable poles and street furniture, wall breaches — pinned to the original run
 * headlessly (`tests/fixtures/curbsideKnockablesBreaches1to1.json`: the original's `systems/poles.ts`,
 * `systems/knockables.ts`, `render/knockFx.ts`, `render/poleFx.ts`, `systems/breaches.ts`, `render/breachScars.ts`
 * and `render/rubblePlan.ts`, bundled with esbuild and fed the same seeded inputs).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createVehicleState, type VehicleState } from '../src/physics/arcadeVehicle';
import { collideVehicleStatic } from '../src/physics/vehicleContacts';
import { CollisionWorld, PED_ONLY_TAG } from '../src/physics/collision';
import { Knockables, KNOCK_RESPAWN, KNOCK_SPEED, knockKeep, type KnockableItem } from '../src/world/knockables';
import { Poles, knocksOver, poleDamage, poleKeep, POST_HALF, toppleAngle, toppleDir, TOPPLE_REST, TOPPLE_TIME, POLE_SPEED, type PoleItem } from '../src/world/poles';
import {
  BREACH, BREACH_DEPTH_CAP, BREACH_RADIUS_CAP, Breaches, MAX_BREACHES, MIN_STRENGTH, breachStrength, nearestFace, wallToBlow,
  type AwningSpan, type BreachBuilding, type BreachKind,
} from '../src/world/breaches';
import { BreachScars, addBreaches, breachUniforms, plainBreachSlots } from '../src/world/breachScars';
import { addLivingWindows, addMorningMist, addWorldLight, setLampsOut, worldLight, OUT_LAMP_SLOTS } from '../src/world/worldLight';
import { LAMP_FAR } from '../src/world/lampField';
import { FLY_GRAVITY, FLY_LIFE, KnockFx, SPRAY_RATE, SPRAY_SECONDS, flyerScale, sprayStrength, type KnockProps } from '../src/vfx/knockFx';
import { PoleFx, POLE_LENGTH, POLE_SLIDE } from '../src/vfx/poleFx';
import type { StreetEffects } from '../src/vfx/streetEffects';
import {
  ChunkPlan, RubbleClock, RubbleSlots, RubbleWorld, STYLE, planChunks, resolveStyle, chunkCount, RUBBLE_MAX_HORIZONTAL,
} from '../src/vfx/rubble';
import { Destruction, SPILL_LIFE } from '../src/vfx/destruction';
import { PropInstancer } from '../src/world/propInstancer';
import { VEHICLE_BODIES } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { compileNodeMaterial } from './fixtures/nodeShaders';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const REF: any = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/curbsideKnockablesBreaches1to1.json'), 'utf8'));

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const near = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThan(eps);
const nearAll = (a: ArrayLike<number>, b: ArrayLike<number>, eps = 1e-9) => {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i]), `#${i}: ${a[i]} vs ${b[i]}`).toBeLessThan(eps);
};
const NO_FX: StreetEffects = { sparks() {}, dustRing() {}, puff() {}, chip() {}, windX: 0, windZ: 0 };

describe('snap-at-base poles (1:1 systems/poles.ts)', () => {
  it('has the original thresholds, drag, topple curve and direction', () => {
    expect(POLE_SPEED).toEqual(REF.constants.POLE_SPEED);
    expect(TOPPLE_TIME).toBe(REF.constants.TOPPLE_TIME);
    expect(TOPPLE_REST).toBe(REF.constants.TOPPLE_REST);
    for (const [t, a] of REF.toppleAngle) near(toppleAngle(t), a, 1e-12);
    for (const [vx, vz, nx, nz, x, z] of REF.toppleDir) {
      const o = toppleDir(vx, vz, nx, nz, { x: 0, z: 0 });
      near(o.x, x, 1e-12);
      near(o.z, z, 1e-12);
    }
    for (const [k, a, b, c, d, keep] of REF.poleRules) {
      expect([knocksOver(k, 8.99), knocksOver(k, 9), knocksOver(k, 10.99), knocksOver(k, 11)]).toEqual([a, b, c, d]);
      near(poleKeep(k), keep, 1e-12);
    }
    for (const [v, d] of REF.poleDamage) near(poleDamage(v), d, 1e-9);
    // The plan's numbers: lamp >= 9 m/s and -25%, signal >= 11 m/s and -35%.
    expect(poleKeep('streetlamp')).toBeCloseTo(0.75, 12);
    expect(poleKeep('traffic_light')).toBeCloseTo(0.65, 12);
  });

  it('snaps (or not) as the original for 60 cars into a lamp post or a signal pole', () => {
    const rr = rng(77);
    for (let i = 0; i < 60; i++) {
      const ref = REF.poleSteps[i];
      const kind = i % 3 === 0 ? 'traffic_light' : 'streetlamp';
      const rect = { minX: -0.3, minZ: -0.3, maxX: 0.3, maxZ: 0.3 };
      let removed = 0;
      const poles = new Poles([{ id: 7, kind, x: 0, z: 0, heading: rr() * 6.28, rect }], { add() {}, remove: () => removed++ });
      const arch = (['sedan', 'van', 'sports', 'bus', 'compact'] as const)[i % 5];
      const heading = rr() * Math.PI * 2;
      const sp = 4 + rr() * 22;
      const s = createVehicleState(-Math.sin(heading) * 2.6 + (rr() - 0.5) * 1.2, -Math.cos(heading) * 2.6 + (rr() - 0.5) * 1.2, heading);
      s.body = VEHICLE_BODIES[arch as VehicleArchetype];
      s.vx = Math.sin(heading) * sp + (rr() - 0.5) * 4;
      s.vz = Math.cos(heading) * sp + (rr() - 0.5) * 4;
      const knocks: number[][] = [];
      poles.step([s], 1 / 60, (_k, _c, dx, dz, closing) => knocks.push([dx, dz, closing]));
      near(s.x, ref.x, 1e-12);
      near(s.vx, ref.vx, 1e-12);
      near(s.vz, ref.vz, 1e-12);
      expect(knocks.length).toBe(ref.knocks.length);
      for (let k = 0; k < knocks.length; k++) nearAll(knocks[k], ref.knocks[k], 1e-12);
      expect(removed).toBe(ref.removed);
      expect(poles.isKnocked(7)).toBe(ref.knocked);
    }
    expect(REF.poleSteps.filter((r: { knocked: boolean }) => r.knocked).length).toBeGreaterThan(5);
  });

  it('stands back up 60 s later, only out of view, its box back in the grid', () => {
    const rect = { minX: -0.3, minZ: -0.3, maxX: 0.3, maxZ: 0.3 };
    const item: PoleItem = { id: 1, kind: 'streetlamp', x: 0, z: 0, heading: 0, rect };
    let added = 0;
    const poles = new Poles([item], { add: () => added++, remove() {} });
    poles.knock(item);
    let t = 0;
    for (const [tt, n, knocked] of REF.poleRespawn) {
      poles.step([], 0.5, () => {});
      let got = 0;
      poles.restore({ minX: t < 65 ? -10 : 30, minZ: -10, maxX: t < 65 ? 10 : 50, maxZ: 10 }, () => got++);
      t += 0.5;
      near(t, tt, 1e-9);
      expect([got, poles.isKnocked(1)]).toEqual([n, knocked]);
    }
    expect(added).toBe(1);
    expect(KNOCK_RESPAWN).toBe(60);
  });

  it('a lamp post is solid to a car below 9 m/s and lets it through, slowed, above (Fresnel collision grid)', () => {
    for (const [speed, through] of [[6, false], [14, true]] as const) {
      const world = new CollisionWorld(16);
      const rect = { minX: -POST_HALF, minZ: -POST_HALF, maxX: POST_HALF, maxZ: POST_HALF };
      world.addBox('plamp-0', rect.minX, rect.minZ, rect.maxX, rect.maxZ, 'prop', 6);
      const poles = new Poles([{ id: 0, kind: 'streetlamp', x: 0, z: 0, heading: 0, rect }], {
        add: (r) => world.addBox('plamp-0', r.minX, r.minZ, r.maxX, r.maxZ, 'prop', 6),
        remove: () => world.remove('plamp-0'),
      });
      const s = createVehicleState(0, -4, 0);
      s.vz = speed;
      let snapped = 0;
      for (let k = 0; k < 90; k++) {
        const from = { x: s.x, z: s.z };
        s.x += s.vx / 60;
        s.z += s.vz / 60;
        poles.step([s], 1 / 60, () => snapped++);
        collideVehicleStatic(s, world, undefined, from);
      }
      expect(snapped > 0).toBe(through);
      expect(s.z > 2).toBe(through);
      if (through) near(s.vz, speed * 0.75, 1e-9);
    }
  });
});

describe('knockable street furniture (1:1 systems/knockables.ts)', () => {
  it('knocks what each car touches above 3 m/s with the per-kind drag, as the original', () => {
    expect(KNOCK_SPEED).toBe(REF.constants.KNOCK_SPEED);
    const items: KnockableItem[] = REF.knockSteps.items;
    const knk = new Knockables(items);
    // The items come from the reference: skip their three draws each (x, z, radius).
    const cars: VehicleState[] = [];
    const rr2 = rng(11);
    for (let i = 0; i < 40 * 3; i++) rr2();
    for (let c = 0; c < 6; c++) {
      const s = createVehicleState((rr2() - 0.5) * 30, (rr2() - 0.5) * 30, rr2() * 6.28);
      s.body = VEHICLE_BODIES[(['sedan', 'van', 'bus', 'compact', 'sports', 'scooter'] as const)[c] as VehicleArchetype];
      s.vx = (rr2() - 0.5) * 30;
      s.vz = (rr2() - 0.5) * 30;
      if (c === 5) {
        s.vx = 1;
        s.vz = 1;
      }
      cars.push(s);
    }
    const log: number[][] = [];
    for (let step = 0; step < 120; step++) {
      for (const s of cars) {
        s.x += s.vx / 60;
        s.z += s.vz / 60;
      }
      knk.step(cars, 1 / 60, (it, car) => log.push([step, it.id, cars.indexOf(car), car.vx, car.vz]));
    }
    expect(log.length).toBe(REF.knockSteps.log.length);
    for (let i = 0; i < log.length; i++) nearAll(log[i], REF.knockSteps.log[i], 1e-9);
    cars.forEach((s, i) => nearAll([s.x, s.z, s.vx, s.vz], REF.knockSteps.final[i], 1e-9));
    for (const row of REF.knockPeds) {
      const p = { x: row[0], z: row[1], vx: row[2], vz: row[3] };
      knk.collidePed(p);
      nearAll([p.x, p.z, p.vx, p.vz], row.slice(4), 1e-9);
    }
    // The plan's drags: 1% cone / flamingo, 5% hydrant / meter, 12% bench.
    expect([knockKeep('traffic_cone'), knockKeep('lawn_flamingo'), knockKeep('hydrant'), knockKeep('parking_meter'), knockKeep('bench')].map((k) => +(1 - k).toFixed(4))).toEqual([0.01, 0.01, 0.05, 0.05, 0.12]);
  });

  it('a knockable is solid to people but not to cars (ped-only collider)', () => {
    const world = new CollisionWorld(16);
    const props = [{ kind: 'hydrant', x: 0, z: 0 }, { kind: 'bollard', x: 10, z: 0 }];
    const inst = new PropInstancer(new THREE.Scene(), props as never, world, undefined, { knockable: (k) => k === 'hydrant' });
    expect(world.get('pcyl-0')!.tag).toBe(PED_ONLY_TAG);
    expect(world.get('pcyl-1')!.tag).toBe('prop');
    expect(world.resolveCircle(0.1, 0.1, 0.3).hit).toBe(true);
    const car = createVehicleState(0, 0, 0);
    expect(collideVehicleStatic(car, world)).toBe(0);
    expect(car.x).toBe(0);
    const car2 = createVehicleState(10, 0.5, 0);
    car2.vz = -3;
    collideVehicleStatic(car2, world);
    expect(car2.x !== 10 || car2.z !== 0.5).toBe(true);
    inst.dispose();
  });
});

function stubProps(): KnockProps & { mats: { kind: string; e: number[] }[]; knocked: number[]; restored: number[] } {
  const o = {
    mats: [] as { kind: string; e: number[] }[],
    knocked: [] as number[],
    restored: [] as number[],
    knock: (id: number) => void o.knocked.push(id),
    restore: (id: number) => void o.restored.push(id),
    addMatrix: (kind: string, m: THREE.Matrix4) => void o.mats.push({ kind, e: Array.from(m.elements) }),
  };
  return o;
}

describe('flying props and the hydrant geyser (1:1 render/knockFx.ts)', () => {
  it('launches, tumbles, bounces, shrinks out and gushes exactly as the original', () => {
    const props = stubProps();
    const puffs: number[][] = [];
    const fx = new KnockFx(props, { ...NO_FX, puff: (...a: unknown[]) => void puffs.push((a as number[]).slice(0, 11)) }, rng(99));
    const view = { minX: -100, minZ: -100, maxX: 100, maxZ: 100 };
    fx.hit(0, 'bench', 0, 0, 12, 3);
    fx.hit(1, 'hydrant', 5, 5, -4, 9);
    fx.hit(2, 'traffic_cone', -3, 2, 0, 20);
    expect(props.knocked).toEqual([0, 1, 2]);
    let k = 0;
    for (let f = 0; f < 60 * 16; f++) {
      props.mats.length = 0;
      const pc = puffs.length;
      fx.update(f === 0 ? 0 : f / 60 - (f - 1) / 60, view);
      if (f % 10 === 0 || f < 5) {
        const ref = REF.knockFx.frames[k++];
        expect(ref.f).toBe(f);
        expect(props.mats.length).toBe(ref.mats.length);
        for (let i = 0; i < ref.mats.length; i++) nearAll(props.mats[i].e, ref.mats[i], 1e-6);
        expect(puffs.length - pc).toBe(ref.puffs);
      }
    }
    expect(puffs.length).toBe(REF.knockFx.totalPuffs);
    for (let i = 0; i < REF.knockFx.puffs.length; i++) nearAll(puffs[i], REF.knockFx.puffs[i], 1e-6);
    expect(fx.flyers.length).toBe(0);
    expect(fx.sprays.length).toBe(0);
  });

  it('has the plan numbers: gravity 22, 2.6 s shrink-out, a 14 s 28 puffs/s geyser tapering over its last 3 s', () => {
    expect([FLY_GRAVITY, FLY_LIFE, SPRAY_SECONDS, SPRAY_RATE]).toEqual([22, 2.6, 14, 28]);
    expect(flyerScale(0)).toBe(1);
    expect(flyerScale(FLY_LIFE * 0.8)).toBe(1);
    near(flyerScale(FLY_LIFE * 0.9), 0.5, 1e-9);
    expect([sprayStrength(14), sprayStrength(3), sprayStrength(1.5), sprayStrength(0)]).toEqual([1, 1, 0.5, 0]);
    // 11 s at 28 / s, then a linear taper to 0 over 3 s (half the rate on average): ~350 puffs.
    expect(REF.knockFx.totalPuffs).toBeGreaterThan(340);
    expect(REF.knockFx.totalPuffs).toBeLessThan(355);
  });
});

describe('toppled poles and the lamps they put out (1:1 render/poleFx.ts, uOutLamps)', () => {
  it('falls, twists, slides and lies as the original; the 8 nearest lying lamps go dark', () => {
    const props = stubProps();
    const signals: [number, boolean][] = [];
    const fx = new PoleFx(props, NO_FX, (id, down) => signals.push([id, down]));
    const rr = rng(3);
    const items: PoleItem[] = [];
    for (let i = 0; i < 14; i++) items.push({ id: i, kind: i === 3 ? 'traffic_light' : 'streetlamp', x: (rr() - 0.5) * 200, z: (rr() - 0.5) * 200, heading: rr() * 6.28, rect: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } });
    const read = () => [worldLight.outCount.value, ...worldLight.outLampValues.flatMap((v) => [v.x, v.y, v.z, v.w])];
    const outs: number[][] = [];
    for (let i = 0; i < items.length; i++) {
      const a = rr() * 6.28;
      fx.topple(items[i], Math.cos(a), Math.sin(a));
      outs.push(read());
    }
    fx.update(0, { minX: -10, minZ: -10, maxX: 10, maxZ: 10 });
    let k = 0;
    for (let f = 1; f <= 90; f++) {
      props.mats.length = 0;
      fx.update(f / 60 - (f - 1) / 60, { minX: -1000, minZ: -1000, maxX: 1000, maxZ: 1000 });
      if (f % 6 === 0) {
        const ref = REF.poleFx.frames[k++];
        for (let i = 0; i < ref.length; i++) {
          expect(props.mats[i].kind).toBe(ref[i][0]);
          nearAll(props.mats[i].e, ref[i][1], 1e-5);
        }
      }
    }
    outs.push(read());
    fx.lift(items[0]);
    outs.push(read());
    fx.lift(items[5]);
    outs.push(read());
    expect(outs.length).toBe(REF.poleFx.outs.length);
    for (let i = 0; i < outs.length; i++) nearAll(outs[i], REF.poleFx.outs[i], 1e-3);
    expect(signals).toEqual([[3, true]]);
    expect(props.restored).toEqual([0, 5]);
    expect(OUT_LAMP_SLOTS).toBe(8);
    expect([POLE_LENGTH.streetlamp, POLE_LENGTH.traffic_light, POLE_SLIDE]).toEqual([6, 4.4, 0.5]);
    setLampsOut(new Float32Array(0), 0);
    expect(worldLight.outCount.value).toBe(0);
    expect(worldLight.outLampValues[0].x).toBe(LAMP_FAR);
  });
});

/** The reference block of 30 buildings and their awnings (same draws as the original's dump). */
function refBuildings(rr: () => number): { buildings: BreachBuilding[]; awnings: AwningSpan[][] } {
  const buildings: BreachBuilding[] = [];
  for (let i = 0; i < 30; i++) {
    const x = (i % 6) * 24 + (rr() - 0.5) * 4, z = Math.floor(i / 6) * 24 + (rr() - 0.5) * 4;
    const w = 8 + rr() * 12, d = 8 + rr() * 12;
    buildings.push({ minX: x - w / 2, minZ: z - d / 2, maxX: x + w / 2, maxZ: z + d / 2, height: 3 + rr() * 30, district: 'downtown', wall: 0x808080 });
    rr();
  }
  const awnings = buildings.map((b, i) => (i % 3 === 0 ? [{ side: 2 as const, from: b.minX + 1, to: b.minX + 6 }, { side: 1 as const, from: b.minZ, to: b.maxZ }] : []));
  return { buildings, awnings };
}

describe('wall breaches (1:1 systems/breaches.ts)', () => {
  it('places, merges and recycles 32 craters as the original for 160 blasts', () => {
    expect(MAX_BREACHES).toBe(32);
    expect(BREACH).toEqual(REF.constants.BREACH);
    expect([BREACH_RADIUS_CAP, BREACH_DEPTH_CAP, MIN_STRENGTH]).toEqual([REF.constants.BREACH_RADIUS_CAP, REF.constants.BREACH_DEPTH_CAP, REF.constants.MIN_STRENGTH]);
    expect([BREACH.car.reach, BREACH.grenade.reach, BREACH.rocket.reach]).toEqual([5, 4, 3.5]);
    const rr = rng(21);
    const { buildings, awnings } = refBuildings(rr);
    for (let i = 0; i < 30; i++) for (const k of ['minX', 'minZ', 'maxX', 'maxZ', 'height'] as const) near(buildings[i][k], REF.breaches.buildings[i][k], 1e-12);
    const br = new Breaches(buildings, undefined, undefined, awnings);
    const kinds: BreachKind[] = ['car', 'grenade', 'rocket'];
    for (let i = 0; i < 160; i++) {
      const kind = kinds[i % 3];
      let x = rr() * 140 - 10, z = rr() * 110 - 10;
      if (i % 7 === 0 && i > 0) {
        x = 30;
        z = 13;
      }
      const p = br.probe(kind, x, z);
      expect(p === null).toBe(REF.breaches.probes[i] === null);
      if (p) for (const key of Object.keys(p) as (keyof typeof p)[]) near(p[key] as number, REF.breaches.probes[i][key], 1e-12);
      const r = br.blast(kind, x, z);
      const ref = REF.breaches.res[i];
      expect(r === null).toBe(ref === null);
      if (!r) continue;
      for (const key of ['slot', 'building', 'side', 'x', 'y', 'z', 'nx', 'nz', 'radius', 'depth', 'strength', 'seed', 'hits', 'serial', 'merged', 'kind'] as const) {
        if (typeof ref[key] === 'number') near(r[key] as number, ref[key], 1e-12);
        else expect(r[key]).toBe(ref[key]);
      }
    }
    expect(br.count).toBe(REF.breaches.count);
    expect(REF.breaches.res.some((r: { merged: boolean } | null) => r?.merged)).toBe(true);
    for (const [bi, x, z, face] of REF.faces) {
      rr();
      rr();
      const f = nearestFace(buildings[bi], x, z, { side: 0, px: 0, pz: 0, nx: 0, nz: 0, dist: 0 });
      for (const key of Object.keys(face)) near(f[key as keyof typeof f] as number, face[key], 1e-12);
    }
    for (const [k, d, s] of REF.strengths) near(breachStrength(kinds[k], d), s, 1e-12);
    const br2 = new Breaches(buildings, undefined, undefined, awnings);
    for (const [x, z, h, w] of REF.wallToBlow) {
      const xx = rr() * 140, zz = rr() * 110, hh = rr() * 6.28;
      near(xx, x, 1e-12);
      near(zz, z, 1e-12);
      near(hh, h, 1e-12);
      const got = wallToBlow(br2, x, z, h, x - 5, z - 20, { minX: x - 30, minZ: z - 30, maxX: x + 30, maxZ: z + 30 }, { building: 0, side: 0, x: 0, z: 0, dist: 0, offScreen: false });
      expect(got === null).toBe(w === null);
      if (got) for (const key of Object.keys(w)) near(got[key as keyof typeof got] as number, w[key], 1e-9);
    }
  });

  it('keeps the newest scars under the cap in the shader slots as the original (district in B.x)', () => {
    const u = plainBreachSlots();
    const sc = new BreachScars(u);
    const rr = rng(4);
    for (let i = 0; i < 40; i++) {
      sc.write(i % 32, rr() * 10, rr() * 3, rr() * 10, 0.5 + rr(), i % 4, 0.4, rr(), i % 2 === 0, i * 0.5, 'downtown');
      if (i === 20) sc.setCap(16);
      if (i === 30) sc.restyle(true);
      if (i === 34) sc.setCap(32);
      const [a, b, n, vis] = REF.scars[i];
      nearAll(u.a, a, 1e-5);
      nearAll(u.b, b, 1e-5);
      expect([u.n, sc.visible]).toEqual([n, vis]);
    }
    // Another district rides in B.x (+ 8 × its index) and survives a restyle.
    sc.write(3, 0, 1, 0, 1, 2, 0.5, 0.5, false, 0, 'industrial');
    expect(u.b[12]).toBe(2 + 8 * 3);
    sc.restyle(true);
    expect(u.b[12]).toBe(2 + 4 + 8 * 3);
  });
});

describe('rubble (1:1 render/rubblePlan.ts) and Fresnel\'s rubble world', () => {
  it('plans every chunk, claims and recycles slots, and clocks as the original', () => {
    for (const p of REF.plans) {
      const plan = planChunks(p.site, p.phone ? STYLE.phone : STYLE.desktop, new ChunkPlan(), p.blockers);
      expect(plan.count).toBe(p.arr.length);
      for (let j = 0; j < plan.count; j++) {
        nearAll([plan.px[j], plan.py[j], plan.pz[j], plan.qx[j], plan.qy[j], plan.qz[j], plan.qw[j], plan.hx[j], plan.hy[j], plan.hz[j], plan.vx[j], plan.vy[j], plan.vz[j], plan.wx[j], plan.wy[j], plan.wz[j], plan.shade[j], plan.tone[j]], p.arr[j], 1e-12);
      }
    }
    const removed: number[] = [];
    const slots = new RubbleSlots(64, (i) => removed.push(i));
    const claimed = new Int32Array(64);
    let now = 0;
    for (let k = 0; k < 30; k++) {
      now += 0.9;
      const style = k % 4 === 0 ? STYLE.phone : STYLE.desktop;
      const n = slots.claim(5 + (k % 7), { ...style, maxLive: k % 4 === 0 ? 12 : 40, life: style.life / 10 }, now, claimed);
      for (let i = 0; i < 64; i++) slots.seen[i] = (i + k) % 3 === 0 ? 0 : 1;
      slots.tick(now);
      expect([n, Array.from(claimed.slice(0, n)), slots.live, slots.sinking, removed.length, Array.from(slots.state)]).toEqual(REF.slots[k]);
    }
    const clock = new RubbleClock();
    for (const [dt, n, t] of REF.clock) {
      expect(clock.advance(dt)).toBe(n);
      near(clock.time, t, 1e-12);
    }
    expect(chunkCount(STYLE.desktop, 1)).toBe(40);
    expect([resolveStyle('auto', 'phone'), resolveStyle('auto', 'low'), resolveStyle('auto', 'high'), resolveStyle('off', 'high')]).toEqual(['phone', 'low', 'desktop', 'off']);
  });

  it('drops chunks onto the pavement, puts them to sleep, and lets a car push them (one way)', () => {
    const w = new RubbleWorld(8);
    w.spawnAt(0, 0, 2, 0, 0, 0, 0, 1, 0.2, 0.1, 0.15, 1, 0, 0, 0, 0, 0);
    for (let i = 0; i < 600 && w.awake > 0; i++) w.step(1 / 60);
    expect(w.awake).toBe(0);
    expect(w.pose[1]).toBeGreaterThan(0.09);
    expect(w.pose[1]).toBeLessThan(0.25);
    const x0 = w.pose[0];
    const car = { x: x0 - 3, y: 0, z: 0, heading: Math.PI / 2, vx: 10, vz: 0 };
    for (let i = 0; i < 30; i++) {
      car.x += car.vx / 60;
      w.setProxy(0, car, i === 0);
      w.step(1 / 60);
    }
    expect(w.pose[0]).toBeGreaterThan(x0 + 1);
    expect(car.vx).toBe(10);
    expect(Math.hypot(w.pose[0], w.pose[2])).toBeLessThan(40);
    expect(RUBBLE_MAX_HORIZONTAL).toBe(12);
  });

  it('shows a breach: the scar slot, the 200 s spill decal, dust, and rubble in the style for the tier', () => {
    const rr = rng(21);
    const { buildings, awnings } = refBuildings(rr);
    const breaches = new Breaches(buildings, undefined, undefined, awnings);
    const decals: { kind: string; life?: number }[] = [];
    let puffs = 0;
    const scene = new THREE.Scene();
    let tier = 'high';
    const d = new Destruction({
      scene,
      effects: { ...NO_FX, puff: () => void puffs++ },
      decals: { spawn: (o: { kind: string; life?: number }) => void decals.push(o) } as never,
      breaches,
      cars: () => [],
      playerCar: () => null,
      tier: () => tier,
      time: () => 12,
    });
    d.draw({ minX: -50, minZ: -50, maxX: 200, maxZ: 200 });
    const b = buildings[7];
    const r = d.blast('rocket', (b.minX + b.maxX) / 2, b.minZ - 1);
    expect(r).not.toBeNull();
    expect(d.scars.visible).toBe(1);
    expect(breachUniforms.count.value).toBe(r!.slot + 1);
    expect(breachUniforms.aValues[r!.slot].w).toBeCloseTo(r!.radius, 6);
    expect(breachUniforms.bValues[r!.slot].w).toBe(12);
    expect(decals).toEqual([expect.objectContaining({ kind: 'spill', life: SPILL_LIFE })]);
    expect(puffs).toBeGreaterThan(20);
    d.update(1 / 60);
    expect(d.stats().live).toBeGreaterThan(10);
    expect(d.stats().live).toBeLessThanOrEqual(chunkCount(STYLE.desktop, r!.strength));
    d.settle(12);
    d.draw({ minX: -50, minZ: -50, maxX: 200, maxZ: 200 });
    expect(d.stats().awake).toBe(0);
    expect(d.batch.count).toBe(d.stats().live);
    // A phone-tier breach: a few big chunks that sink away after 7 s; scars capped at 16 and flat.
    tier = 'phone';
    d.update(1 / 60);
    d.blast('grenade', (b.minX + b.maxX) / 2, b.maxZ + 0.5);
    expect(d.stats().scarCap).toBe(16);
    d.clear();
    expect(d.scars.visible).toBe(0);
    expect(breachUniforms.count.value).toBe(0);
  });
});

describe('rubble beside a parked car', () => {
  it('settles and sleeps against the wall and the car (a still car adds nothing), then sinks away (phone style)', () => {
    const b: BreachBuilding = { minX: 100, minZ: -53, maxX: 122, maxZ: -30, height: 12.8, district: 'downtown', wall: 0x808080 };
    const parked = createVehicleState(111, -54.4, Math.PI / 2);
    const d = new Destruction({ scene: new THREE.Scene(), effects: NO_FX, breaches: new Breaches([b]), cars: () => [parked], playerCar: () => null, tier: () => 'phone', time: () => 0 });
    const view = { minX: 80, minZ: -90, maxX: 140, maxZ: -20 };
    d.draw(view);
    expect(d.blast('car', 111, -54.4)).not.toBeNull();
    for (let f = 0; f < 300; f++) {
      d.update(1 / 60);
      d.draw(view);
    }
    expect(d.stats().live).toBeGreaterThan(3);
    expect(d.stats().awake).toBe(0);
    expect(d.stats().drawn).toBe(d.stats().live);
    for (let i = 0; i < 256; i++) if (d.world.live[i]) expect(d.world.pose[i * 7 + 2]).toBeLessThan(-53);
    d.settle(4);
    expect(d.stats().live).toBe(0);
  });
});

describe('the new node materials compile on both backends', () => {
  it('builds the breach craters and the out-lamps on WGSL and GLSL', () => {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, color: 0xffffff });
    addLivingWindows(m);
    addBreaches(m);
    addMorningMist(m, 0.2);
    addWorldLight(m);
    const g = new THREE.BoxGeometry(4, 4, 4);
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(0.5), 3));
    const mesh = new THREE.Mesh(g, m);
    scene.add(mesh);
    for (const backend of ['wgsl', 'glsl'] as const) {
      const out = compileNodeMaterial(mesh, scene, camera, backend);
      // Inline, once per fragment, shared by the colour, glow and normal slots (the rebar colour appears once). No
      // layout functions that read uniforms: their cached code would name another material's uniforms.
      expect(out.fragment.split(backend === 'wgsl' ? 'vec3<f32>( 0.16, 0.07, 0.035 )' : 'vec3( 0.16, 0.07, 0.035 )').length - 1).toBe(1);
      expect(out.fragment).not.toMatch(/feBreachMaps|feLampOut|feBreachNoise/);
      expect(out.fragment).toMatch(/feBreachHash/);
      expect(out.fragment).toMatch(backend === 'wgsl' ? /textureSampleLevel/ : /textureLod/);
    }
  });
});
