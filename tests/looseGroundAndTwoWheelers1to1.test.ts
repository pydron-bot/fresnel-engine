import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CollisionWorld,
} from '../src/index';
import {
  RoadGraph,
  TrafficSystem,
  DEEP_TAKE,
  DUST_TAKE,
  GROUND_GRIP,
  MUD,
  MUD_WETNESS,
  RURAL,
  RURAL_CELL,
  SNOW_DEEP,
  SNOW_DUST,
  SURFACE,
  SurfaceRoads,
  bakeRuralField,
  crunchOf,
  fillPolygon,
  gripOf,
  isLoose,
  rideGrip,
  ruralAt,
  stampCountryGround,
  surfaceSampler,
  type GroundRide,
  type Surface,
} from '../src/kits/urban/index';
import {
  BIKE_THROW_HURT,
  BIKE_THROW_IMPACT,
  BIKE_THROW_STUN,
  LEAN_FOLLOW,
  MAX_LEAN,
  RIDE_HIP,
  TIPPED_LIFT,
  TIPPED_ROLL,
  bikeLean,
  bikeThrows,
  createVehicleState,
  drawnLean,
  followLean,
  leanOf,
  slideOnSide,
  stepTipped,
  stepVehicle,
  throwPush,
} from '../src/kits/vehicles/index';
import { VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import { isBike, leanShare } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { curbsideGroundFor, rideOf, VehicleSurfaces, type GroundMapSource } from '../examples/curbside-city/looseGround';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { VEHICLE_BODIES, VEHICLE_HEALTH } from '../examples/curbside-city/vehicles';
import { CurbsidePoliceForce } from '../examples/curbside-city/police';

/**
 * Original Curbside, run headless (`world/looseGround.ts` `rideGrip` / `surfaceSampler`, `world/islandField.ts`
 * `bakeIslandField`, `world/countryGround.ts` `stampCountryGround`, `world/mapIsland.ts` `islandFromMap`,
 * `entities/vehicle.ts` `stepVehicle` / `slideOnSide` / `leanOf` / `leanShare`, `game/streetLife.ts`' lean follow)
 * on its own `maps/northridge.json`: grips, the field's bytes (FNV-1a), the surface on a 3.7 m grid (run-length
 * coded), and driving / tipped-over trajectories at 1/60 s.
 */
interface Golden {
  grips: [GroundRide, Surface, number, number, number, number][];
  loose: [boolean, number][];
  field: { bounds: { minX: number; minZ: number; maxX: number; maxZ: number }; minX: number; minZ: number; cell: number; cols: number; rows: number; bareFnv: number; stampedFnv: number };
  surfaces: { step: number; x0: number; z0: number; x1: number; z1: number; rle: string };
  deckPts: [number, number, number, number][];
  samplerOn: Record<'city' | 'lowkey' | 'testlake', boolean>;
  drives: Record<string, number[][]>;
  tipped: Record<string, number[][]>;
  lean: number[];
  throws: boolean[];
  shares: number[];
}
const G = JSON.parse(readFileSync(new URL('./fixtures/curbsideLooseGround1to1.json', import.meta.url), 'utf8')) as Golden;
const mapOf = (id: string) => JSON.parse(readFileSync(new URL(`../examples/public/assets/curbside/maps/${id}.json`, import.meta.url), 'utf8')) as GroundMapSource;
const LIVE = (id: string) => ['city', 'lowkey', 'northridge', 'testlake'].includes(id);
const DT = 1 / 60;

function fnv(b: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

function close(a: readonly number[], b: readonly number[], tol = 1e-9): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i]), `#${i}: ${a[i]} vs ${b[i]}`).toBeLessThanOrEqual(tol);
}

describe('loose ground grip 1:1 (original world/looseGround.ts)', () => {
  it('the tables: tarmac, gravel, dirt, forest floor, meadow; mud; a dusting and packed snow', () => {
    expect(GROUND_GRIP.map((g) => [g.grip, g.top])).toEqual([[1, 1], [0.8, 0.92], [0.75, 0.85], [0.7, 0.55], [0.85, 0.8]]);
    expect(MUD).toEqual({ grip: 0.6, top: 0.6 });
    expect([MUD_WETNESS, SNOW_DUST, SNOW_DEEP]).toEqual([0.45, 0.25, 0.6]);
    expect(DUST_TAKE).toEqual({ grip: 0.82, top: 0.95 });
    expect(DEEP_TAKE).toEqual({ grip: 0.66, top: 0.86 });
  });

  it('every ride on every surface at every wetness / snow threshold matches the original exactly', () => {
    expect(G.grips.length).toBe(3 * 5 * 5 * 6);
    for (const [ride, surf, wet, snow, grip, top] of G.grips) {
      const g = rideGrip(ride, surf, wet, snow);
      expect([ride, surf, wet, snow, g.grip, g.top]).toEqual([ride, surf, wet, snow, grip, top]);
      if (ride === 'tyres') expect(gripOf(surf, wet, snow)).toBe(g);
    }
  });

  it('thresholds are strict: mud past 0.45 wetness on dirt and forest only; snow past 0.25 / 0.6; snow beats mud', () => {
    expect(gripOf(SURFACE.dirt, 0.45)).toBe(GROUND_GRIP[SURFACE.dirt]);
    expect(gripOf(SURFACE.dirt, 0.46)).toBe(MUD);
    expect(gripOf(SURFACE.forest, 0.9)).toBe(MUD);
    expect(gripOf(SURFACE.gravel, 0.9)).toBe(GROUND_GRIP[SURFACE.gravel]);
    expect(gripOf(SURFACE.paved, 0, 0.25)).toBe(GROUND_GRIP[SURFACE.paved]);
    expect(gripOf(SURFACE.paved, 0, 0.26).grip).toBeCloseTo(0.82, 12);
    expect(gripOf(SURFACE.paved, 0, 0.6).grip).toBeCloseTo(0.82, 12);
    expect(gripOf(SURFACE.paved, 0, 0.61).grip).toBeCloseTo(0.66, 12);
    expect(gripOf(SURFACE.dirt, 0.9, 0.3).grip).toBeCloseTo(0.75 * 0.82, 12);
  });

  it('a snowmobile: as good as a road anywhere on snow, top 0.5 on bare tarmac; a quad at home off the tarmac', () => {
    for (let s = 0; s < 5; s++) expect(rideGrip('sled', s as Surface, 0, 0.3)).toEqual({ grip: 1, top: 1 });
    expect(rideGrip('sled', SURFACE.paved, 0, 0)).toEqual({ grip: 0.7, top: 0.5 });
    expect(rideGrip('quad', SURFACE.dirt, 0, 0)).toEqual({ grip: 0.9, top: 1 });
    expect(rideGrip('quad', SURFACE.dirt, 0.5, 0)).toEqual({ grip: 0.8, top: 0.85 });
    expect(rideOf('snowmobile')).toBe('sled');
    expect(rideOf('atv')).toBe('quad');
    expect(rideOf('scooter')).toBe('tyres');
    expect(rideOf('sedan')).toBe('tyres');
  });

  it('loose and crunch', () => {
    expect([0, 1, 2, 3, 4].map((s) => [isLoose(s as Surface), crunchOf(s as Surface)])).toEqual(G.loose);
  });
});

describe('the surface under a car 1:1 (original surfaceSampler on Northridge)', () => {
  const map = mapOf('northridge');

  it("bakes the country's ground and stamps lawns and verges byte for byte (curved centrelines)", () => {
    const ground = curbsideGroundFor(map, LIVE, true)!;
    expect(ground).not.toBeNull();
    expect(ground.bounds).toEqual(G.field.bounds);
    const shapes = map.surfaces.map((s) => ({ kind: s.kind, poly: s.poly.flat() }));
    const field = bakeRuralField(shapes, ground.bounds, RURAL_CELL)!;
    expect([field.minX, field.minZ, field.cell, field.cols, field.rows]).toEqual([G.field.minX, G.field.minZ, G.field.cell, G.field.cols, G.field.rows]);
    expect(fnv(field.rural)).toBe(G.field.bareFnv);
    stampCountryGround(field, map.lots, ground.roads.edges);
    expect(fnv(field.rural)).toBe(G.field.stampedFnv);
  });

  it('samples the same surface as the original everywhere on a 3.7 m grid, and on and under the bridges', () => {
    const { sampler } = curbsideGroundFor(map, LIVE, true)!;
    const S = G.surfaces;
    let codes = '';
    for (let z = S.z0; z < S.z1; z += S.step) for (let x = S.x0; x < S.x1; x += S.step) codes += sampler(x, z);
    let rle = '';
    let prev = codes[0];
    let n = 0;
    for (const ch of codes) {
      if (ch === prev) n++;
      else {
        rle += `${rle ? ',' : ''}${prev}${n}`;
        prev = ch;
        n = 1;
      }
    }
    rle += `,${prev}${n}`;
    expect(codes.length).toBeGreaterThan(300000);
    expect(rle === S.rle).toBe(true);
    for (const [x, z, y, s] of G.deckPts) expect(sampler(x, z, y)).toBe(s);
  });

  it('maps without country ground have no sampler (they drive as before)', () => {
    for (const id of ['city', 'lowkey', 'testlake'] as const) {
      expect(curbsideGroundFor(mapOf(id), LIVE, true) !== null).toBe(G.samplerOn[id]);
      expect(curbsideGroundFor(mapOf(id), LIVE)).toBeNull();
    }
  });

  it('in game the lookup reads the roads as Fresnel draws them (straight junction to junction)', () => {
    const { sampler, roads } = curbsideGroundFor(map, LIVE)!;
    // Every drawn road is its own style kerb to kerb along its chord, past its junction discs.
    const at = new Map(map.roads.nodes.map((n) => [n.id, n]));
    let checked = 0;
    map.roads.edges.forEach((e, i) => {
      const a = at.get(e.a)!, b = at.get(e.b)!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const ra = roads.nodes[roads.edges[i].a].radius, rb = roads.nodes[roads.edges[i].b].radius;
      if (len - ra - rb < 30 || roads.edges[i].deck) return;
      const t = (ra + 12) / len;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const want = e.style === 'gravel' ? SURFACE.gravel : e.style === 'dirt' ? SURFACE.dirt : SURFACE.paved;
      const hit = roads.nearest(x, z, 12, { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 });
      if (hit?.edge !== i) return; // another road crosses or runs alongside here
      expect(sampler(x, z)).toBe(want);
      checked++;
    });
    expect(checked).toBeGreaterThan(100);
  });

  it('a junction is loose only if every road meeting there is (gravel if any is gravel)', () => {
    const roads = new SurfaceRoads(
      [{ x: 0, z: 0 }, { x: 50, z: 0 }, { x: -50, z: 0 }, { x: 0, z: 50 }],
      [
        { a: 0, b: 1, kind: 'dirt', width: 6, xs: [0, 50], zs: [0, 0] },
        { a: 2, b: 0, kind: 'gravel', width: 8, xs: [-50, 0], zs: [0, 0] },
        { a: 0, b: 3, kind: 'dirt', width: 6, xs: [0, 0], zs: [0, 50] },
      ],
    );
    const field = { minX: -100, minZ: -100, cell: 4, cols: 50, rows: 50, rural: new Uint8Array(2500).fill(RURAL.meadow) };
    const at = surfaceSampler(roads, field)!;
    expect(roads.nodes[0].radius).toBe(6);
    expect(at(1, 1)).toBe(SURFACE.gravel);
    expect(at(25, 2.9)).toBe(SURFACE.dirt);
    expect(at(25, 3.1)).toBe(SURFACE.meadow);
    expect(at(-25, 3.9)).toBe(SURFACE.gravel);
    expect(at(25, 30)).toBe(SURFACE.meadow);
    // Off the field: paved.
    expect(at(500, 500)).toBe(SURFACE.paved);
    expect(ruralAt(field, -101, 0)).toBe(-1);
    // The scanline fill takes cells whose centres are inside.
    const m = fillPolygon([0, 0, 8, 0, 8, 8, 0, 8], 0, 0, 4, 3, 3);
    expect([...m]).toEqual([1, 1, 0, 1, 1, 0, 0, 0, 0]);
  });

  it('caches a car\'s surface until it has moved 0.25 m (the original\'s vehicleSurface)', () => {
    let calls = 0;
    const cache = new VehicleSurfaces((x) => {
      calls++;
      return x < 10 ? SURFACE.paved : SURFACE.gravel;
    });
    const s = { x: 9.9, z: 0 };
    expect(cache.surfaceOf(s)).toBe(SURFACE.paved);
    s.x = 10.1;
    expect(cache.surfaceOf(s)).toBe(SURFACE.paved);
    expect(calls).toBe(1);
    s.x = 10.15;
    expect(cache.surfaceOf(s)).toBe(SURFACE.gravel);
    expect(calls).toBe(2);
    expect(cache.gripOf(s, 'atv', 0, 0)).toEqual({ grip: 0.92, top: 1 });
  });
});

describe('two-wheelers 1:1 (original entities/vehicle.ts + game/streetLife.ts + main.ts throwRider)', () => {
  it('constants', () => {
    expect([MAX_LEAN, BIKE_THROW_IMPACT, TIPPED_ROLL, TIPPED_LIFT, RIDE_HIP, LEAN_FOLLOW, BIKE_THROW_STUN, BIKE_THROW_HURT]).toEqual([0.62, 8, 1.38, 0.28, 0.75, 10, 1.6, 1.4]);
    expect(['scooter', 'cop_bike', 'atv', 'snowmobile', 'sedan'].map((a) => leanShare(a as VehicleArchetype))).toEqual(G.shares);
    expect(['scooter', 'cop_bike', 'atv', 'snowmobile'].every((a) => isBike(a as VehicleArchetype))).toBe(true);
    expect(isBike('sedan')).toBe(false);
  });

  it('lean: into the turn, 0.045 rad per m/s², capped at 0.62; off the ground, none', () => {
    expect([-30, -5, -0.3, 0, 0.3, 5, 13.7, 14, 30].map((a) => bikeLean(a) + 0)).toEqual(G.lean); // (+ 0: JSON has no −0)
    const s = createVehicleState(0, 0, 0);
    s.vz = 10;
    s.yawRate = 1;
    expect(leanOf(s)).toBeCloseTo(-0.45, 12);
    s.airborne = true;
    expect(leanOf(s)).toBe(0);
    expect(drawnLean(0.9)).toBe(0.62);
    expect(drawnLean(-0.9)).toBe(-0.62);
    // A wrecked bike sits up.
    s.airborne = false;
    expect(followLean(0.4, s, 1, 1, true)).toBe(0);
  });

  it('throw-off: an impact over 8 m/s (strictly), flung at min(9, 3 + 0.4 × impact)', () => {
    expect([7.9, 8, 8.0000001, 12].map((i) => bikeThrows(i))).toEqual(G.throws);
    expect(throwPush(8.5)).toBeCloseTo(6.4, 12);
    expect(throwPush(20)).toBe(9);
  });

  it('riding on each ground: trajectories and lean (with its follow) match the original to 1e-9', () => {
    const runs: Record<string, [VehicleArchetype, GroundRide | null, Surface, number, number, number]> = {
      scooterPaved: ['scooter', null, 0, 0, 0, 1],
      scooterGravel: ['scooter', 'tyres', 1, 0, 0, 1],
      sedanMud: ['sedan', 'tyres', 2, 0.9, 0, -1],
      atvForest: ['atv', 'quad', 3, 0, 0, 0.7],
      atvDeepSnow: ['atv', 'quad', 4, 0, 0.8, 1],
      sledTarmac: ['snowmobile', 'sled', 0, 0, 0, 1],
      sledSnow: ['snowmobile', 'sled', 3, 0, 0.5, -0.6],
      copBikeDust: ['cop_bike', 'tyres', 0, 0, 0.3, 1],
    };
    for (const [name, [arch, ride, surf, wet, snow, steer]] of Object.entries(runs)) {
      const ground = ride ? rideGrip(ride, surf, wet, snow) : undefined;
      const s = createVehicleState(0, 0, 0.3);
      let lean = 0;
      const tr: number[] = [];
      for (let i = 0; i < 300; i++) {
        stepVehicle(s, { throttle: 1, steer: i > 90 ? steer : 0, handbrake: false }, VEHICLE_SPECS[arch], DT, undefined, ground);
        lean = followLean(lean, s, leanShare(arch), DT);
        if (i % 10 === 9) tr.push(s.x, s.z, s.heading, s.vx, s.vz, s.yawRate, s.slide, leanOf(s), lean, drawnLean(lean));
      }
      close(tr, G.drives[name].flat());
    }
  });

  it('tipped over: scrapes to a stop at exp(-2.4 dt) (yaw exp(-5 dt)), then the integrator with no controls', () => {
    for (const [name, arch, ground] of [
      ['scooter', 'scooter', undefined],
      ['atvMeadow', 'atv', rideGrip('quad', SURFACE.meadow, 0, 0)],
    ] as const) {
      const s = createVehicleState(5, -3, 1.1);
      s.vx = Math.sin(1.1) * 18;
      s.vz = Math.cos(1.1) * 18;
      s.yawRate = 2.2;
      const tr: number[] = [];
      for (let i = 0; i < 240; i++) {
        stepTipped(s, VEHICLE_SPECS[arch as VehicleArchetype], DT, undefined, ground);
        if (i % 12 === 11) tr.push(s.x, s.z, s.heading, s.vx, s.vz, s.yawRate);
      }
      close(tr, G.tipped[name].flat());
    }
    const s = createVehicleState(0, 0, 0);
    s.vx = 10;
    s.yawRate = 3;
    slideOnSide(s, 0.5);
    expect(s.vx).toBeCloseTo(10 * Math.exp(-1.2), 12);
    expect(s.yawRate).toBeCloseTo(3 * Math.exp(-2.5), 12);
  });
});

describe('v6.2.0 — traffic and police two-wheelers (TrafficSystem leanShare / tipOver / groundFor / onCrash; map-owned parking)', () => {
  const physics = {
    specFor: (a: string) => VEHICLE_SPECS[a as VehicleArchetype],
    bodyFor: (a: string) => VEHICLE_BODIES[a as VehicleArchetype],
    healthFor: (a: string) => VEHICLE_HEALTH[a as VehicleArchetype],
  };

  it('Curbside\'s ridden archetypes lean with the original\'s shares', () => {
    const A = CURBSIDE_CITY_TRAFFIC.archetypes;
    expect([A.scooter.leanShare, A.cop_bike.leanShare, A.atv.leanShare, A.snowmobile.leanShare, A.sedan.leanShare]).toEqual([1, 1, 0.12, 0.4, undefined]);
  });

  it('a lane-following bike leans toward leanOf × share at 10/s, capped at 0.62', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64 });
    const profile = { ...CURBSIDE_CITY_TRAFFIC, mix: [['scooter', 1]] as const };
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 4, () => 0, { profile, parkedCount: 0, physics });
    const a = traffic.agents[0];
    expect(a.archetype).toBe('scooter');
    for (let i = 0; i < 400; i++) {
      const lean = a.lean, yawRate = a.yawRate, speed = a.speed;
      traffic.update(DT, i * DT);
      if (a.loose || a.inTurn) continue;
      // The step's own yaw rate and speed (the lane update sets them first).
      const want = lean + (bikeLean(a.yawRate * a.speed) - lean) * Math.min(1, DT * LEAN_FOLLOW);
      if (Math.abs(a.lean - want) > 1e-12) throw new Error(`lean ${a.lean} vs ${want} (was ${lean}, ${yawRate}, ${speed})`);
      expect(a.roll).toBe(drawnLean(a.lean));
    }
  });

  it('tipOver: on its side, nobody aboard, scraping to a stop on physics (slideOnSide + stepVehicle) on its ground', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64 });
    const profile = { ...CURBSIDE_CITY_TRAFFIC, mix: [['scooter', 1]] as const };
    const grounds: string[] = [];
    const crashes: number[] = [];
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 2, () => 0, {
      profile,
      parkedCount: 0,
      physics: {
        ...physics,
        groundFor: (ag) => {
          grounds.push(ag.archetype);
          return rideGrip(rideOf(ag.archetype), SURFACE.gravel, 0, 0);
        },
        onCrash: (_ag, impact) => crashes.push(impact),
      },
    });
    const a = traffic.agents[0];
    traffic.update(DT, 0);
    a.sim.vx = Math.sin(a.sim.heading) * 15;
    a.sim.vz = Math.cos(a.sim.heading) * 15;
    a.sim.yawRate = 1;
    const twin = { ...a.sim };
    expect(traffic.tipOver(a)).toBe(true);
    expect(traffic.tipOver(a)).toBe(false);
    expect([a.tipped, a.occupied, a.loose, a.roll]).toEqual([true, false, true, TIPPED_ROLL]);
    traffic.update(DT, DT);
    stepTipped(twin, VEHICLE_SPECS.scooter, DT, undefined, rideGrip('tyres', SURFACE.gravel, 0, 0));
    close([a.sim.x, a.sim.z, a.sim.vx, a.sim.vz, a.sim.yawRate], [twin.x, twin.z, twin.vx, twin.vz, twin.yawRate], 1e-12);
    expect(grounds).toContain('scooter');
    expect(a.roll).toBe(TIPPED_ROLL);
    // Drawn on its side, raised TIPPED_LIFT (the fallback batch draws every agent).
    const m = new THREE.Matrix4();
    (traffic as unknown as { bodyMesh: THREE.InstancedMesh }).bodyMesh.getMatrixAt(0, m);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    m.decompose(p, q, sc);
    expect(p.y).toBeCloseTo(TIPPED_LIFT, 6);
    expect(new THREE.Euler().setFromQuaternion(q, 'YXZ').z).toBeCloseTo(TIPPED_ROLL, 6);
    // A wall: the game hears the crash.
    const world = new CollisionWorld(16);
    world.addBoxCenter('wall', a.sim.x + Math.sin(a.sim.heading) * 4, a.sim.z + Math.cos(a.sim.heading) * 4, 3, 3);
    a.sim.vx = Math.sin(a.sim.heading) * 20;
    a.sim.vz = Math.cos(a.sim.heading) * 20;
    for (let i = 0; i < 30 && crashes.length === 0; i++) traffic.update(DT, (2 + i) * DT, undefined, 0, world);
    expect(crashes.length).toBeGreaterThan(0);
  });

  it('a map-owned parked vehicle stands at its own spot only; taken, it leaves the world', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64 });
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 2, () => 0, {
      profile: CURBSIDE_CITY_TRAFFIC,
      parkedCount: 3,
      parkingSpots: [
        { x: 10, z: 12, heading: 0.5, archetype: 'snowmobile', paint: 0xc8342b },
        { x: 40, z: 40, heading: 0 },
      ],
      physics,
    });
    const own = traffic.agents.filter((a) => a.home);
    expect(own.length).toBe(1);
    const sled = own[0];
    expect([sled.archetype, sled.paintHex, sled.parked, sled.occupied, sled.x, sled.z, sled.yaw]).toEqual(['snowmobile', 0xc8342b, true, false, 10, 12, 0.5]);
    // Nobody else parks on it, and recycling leaves it home.
    for (const a of traffic.agents) if (a !== sled) expect(a.x === 10 && a.z === 12).toBe(false);
    traffic.update(DT, 0, new THREE.Vector3(500, 0, 500));
    expect([sled.x, sled.z]).toEqual([10, 12]);
    traffic.takeParked(sled, 10, 12, 62, 138);
    expect(sled.away).toBe(true);
    traffic.update(DT, DT, new THREE.Vector3(500, 0, 500));
    expect(sled.x).toBe(1e6);
  });

  it('a police bike down: on its side, its officer thrown off and knocked flat 2.5 s, out of the pursuit', () => {
    const force = new CurbsidePoliceForce(4, 6);
    const slot = force.slots[0];
    Object.assign(slot, { inDuty: true, kind: 'bike', archetype: 'cop_bike', aboard: 1, maxCrew: 1 });
    Object.assign(slot.phys, { x: 5, z: 5, heading: 0 });
    const before = force.activePursuitCount;
    expect(force.tipBike(0)).toBe(true);
    expect(force.tipBike(0)).toBe(false);
    expect([slot.tipped, slot.aboard]).toEqual([true, 0]);
    expect(force.activePursuitCount).toBe(before - 1);
    const thrown = force.officers.filter((o) => o.active);
    expect(thrown.length).toBe(1);
    expect([thrown[0].knocked, thrown[0].stunTimer, thrown[0].unitSlot]).toEqual([2.5, 2.5, -1]);
    // Only a bike tips.
    const car = force.slots[1];
    Object.assign(car, { inDuty: true, kind: 'patrol' });
    expect(force.tipBike(1)).toBe(false);
  });
});
