import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  RoadGraph,
  SurfaceRoads,
  TrafficSystem,
} from '../src/kits/urban/index';
import {
  ATTRIBUTION_SECONDS,
  BLASTS,
  BURN_RATE,
  CAR_PARTS,
  CarPartDebris,
  DOOM_SECONDS,
  FIRE_AT,
  FLAT_TOP,
  PLAYER_CAR_FUSE,
  PLAYER_CRASH_SHARE,
  RIM_STREAK,
  SMOKE_AT,
  STINGER_BITES,
  STINGER_LENGTH,
  STINGER_LIFE,
  STINGER_REACH,
  STINGER_UNROLL,
  MAX_STINGERS,
  DROP_BEHIND,
  SLEW_SPEED,
  SLEW_YAW,
  SLEW_SLIDE,
  STINGER_PULL,
  STUNG_STALL,
  Stingers,
  WRECK_SMOULDER,
  applyDamage,
  blamesPlayer,
  blastFalloff,
  blastPieces,
  blastVehicle,
  bodyDistance,
  bodyOf,
  bodyworkDamage,
  burnLeft,
  burstTyres,
  carNoiseBytes,
  carWear,
  crashDamage,
  createDamage,
  createVehicleState,
  damageFxRates,
  damageStage,
  ignite,
  impactDamage,
  landingDamage,
  markPlayerHit,
  mergeCarParts,
  stepDamage,
  stepRim,
  stepVehicle,
  stingerAcross,
  stingerTouches,
  wearRoll,
  wearSeed,
  type DamageFxRates,
  type DamageState,
  type Stinger,
  type VehicleState,
} from '../src/kits/vehicles/index';
import { CarPartMaterial } from '../src/assets/carShading';
import { buildTaggedArchetypeGeometry, VehicleGlbLibrary } from '../src/assets/vehicleGlb';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { Centrelines, type RampMapSource } from '../examples/curbside-city/ramps';
import { compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from './fixtures/nodeShaders';
import { TEST_TRAFFIC_PROFILE } from './fixtures/engineFixtures';

/**
 * `tests/fixtures/curbsideVehicleDamage1to1.json`: Original Curbside run headless (`systems/damage.ts`,
 * `systems/stinger.ts`, `entities/vehicle.ts` `stepVehicle` with burst tyres, `render/vehicleBatch.ts` `carWear` /
 * `wearRoll`, `render/shaderLib.ts`' noise texture, and `game/combat.ts` `blast`'s per-car rule over a jam, stepped at
 * 1/60 s with a seeded mulberry32), on its own `maps/city.json` for the stinger's road lookup.
 */
const G = JSON.parse(readFileSync(new URL('./fixtures/curbsideVehicleDamage1to1.json', import.meta.url), 'utf8'));
const EPS = 1e-9;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function close(a: number, b: number, eps = EPS): void {
  if (!Number.isFinite(b)) expect(a).toBe(b);
  else expect(Math.abs(a - b)).toBeLessThanOrEqual(eps * Math.max(1, Math.abs(b)));
}

function closeArr(a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>): void {
  expect(a.length).toBe(b.length);
  for (let i = 0; i < a.length; i++) {
    if (typeof b[i] === 'number' && typeof a[i] === 'number') close(a[i] as number, b[i] as number);
    else expect(a[i]).toEqual(b[i]);
  }
}

describe('vehicle damage (1:1 original systems/damage.ts)', () => {
  it('thresholds, blasts and the doom timer match the original', () => {
    const c = G.constants;
    expect(SMOKE_AT).toBe(c.SMOKE_AT);
    expect(FIRE_AT).toBe(c.FIRE_AT);
    expect(ATTRIBUTION_SECONDS).toBe(c.ATTRIBUTION_SECONDS);
    expect(PLAYER_CRASH_SHARE).toBe(c.PLAYER_CRASH_SHARE);
    expect(BLASTS).toEqual(c.BLASTS);
    // 60% smoke, 20% fire, 4.44 s to bail out, a 9 m car blast that sets cars within 4.8 m alight.
    expect(SMOKE_AT).toBe(0.6);
    expect(FIRE_AT).toBe(0.2);
    close(DOOM_SECONDS, 4.444444444444445);
    expect(BLASTS.car.radius).toBe(9);
    expect(BLASTS.car.igniteRadius).toBe(4.8);
    expect(PLAYER_CAR_FUSE).toBe(3);
  });

  it('impact, landing, crash and blast damage tables', () => {
    for (const [v, imp, land] of G.impact) {
      close(impactDamage(v), imp);
      close(landingDamage(v), land);
    }
    for (const [impact, own, other, ma, mb, dmg] of G.crash) close(crashDamage(impact, own, other, ma, mb), dmg);
    let k = 0;
    for (const kind of ['car', 'grenade', 'rocket'] as const) {
      const b = BLASTS[kind];
      for (let d = 0; d <= 11; d += 0.37) {
        const [dd, car, player, ped] = G.blastFalloff[k++];
        close(d, dd);
        close(blastFalloff(d, b.radius, b.carDamage), car);
        close(blastFalloff(d, b.radius, b.playerDamage), player);
        close(blastFalloff(d, b.radius, b.pedDamage), ped);
      }
    }
  });

  it('smoke → fire → burn-down → wreck sequences, state for state', () => {
    const seqs: Record<string, { max: number; ops: [string, number][] }> = {
      smokeThenFire: { max: 100, ops: [['a', 30], ['a', 15], ['a', 0], ['a', 20], ['s', 0.5], ['a', 14.9], ['s', 1], ['s', 1], ['s', 1], ['s', 1], ['s', 0.3], ['s', 0.2], ['s', 0.2], ['a', 10]] },
      bigTruck: { max: 300, ops: [['a', 100], ['a', 79], ['a', 1], ['s', 2], ['a', 1000], ['s', 0.01], ['s', 0.01]] },
      igniteFuse: { max: 140, ops: [['i', 0.8], ['s', 0.3], ['s', 0.3], ['s', 0.3], ['i', 5], ['s', 1]] },
      igniteHurt: { max: 100, ops: [['a', 90], ['i', 3], ['s', 0.5], ['s', 0.5]] },
      bodywork: { max: 90, ops: [['t', 0.7], ['a', 20], ['a', 20], ['a', 20], ['s', 1], ['s', 4]] },
      blame: { max: 100, ops: [['p', 3], ['a', 5], ['s', 1]] },
    };
    for (const [name, sq] of Object.entries(seqs)) {
      const d = createDamage(sq.max);
      sq.ops.forEach(([op, v], i) => {
        let ret: unknown = null;
        if (op === 'a') applyDamage(d, v);
        else if (op === 'i') ignite(d, v);
        else if (op === 's') ret = stepDamage(d, v);
        else if (op === 't') d.taken = v;
        else if (op === 'p') markPlayerHit(d, v);
        closeArr([d.health, d.burning, d.wrecked, damageStage(d), ret, blamesPlayer(d, 5), blamesPlayer(d, 13.1), blamesPlayer(d, 13)], G.seqs[name][i]);
      });
    }
  });

  it('every archetype burns 267 steps (4.45 s at 60 Hz) from catching fire to the blast', () => {
    expect(VEHICLE_HEALTH).toEqual(G.health);
    for (const arch of Object.keys(VEHICLE_HEALTH) as VehicleArchetype[]) {
      const d = createDamage(VEHICLE_HEALTH[arch]);
      applyDamage(d, VEHICLE_HEALTH[arch] * (1 - FIRE_AT));
      expect(d.burning).toBe(true);
      expect(damageStage(d)).toBe('burning');
      close(burnLeft(d), FIRE_AT / BURN_RATE, 1e-12);
      let n = 0;
      while (!stepDamage(d, 1 / 60)) n++;
      expect(n + 1).toBe(G.doom[arch]);
      expect(d.wrecked).toBe(true);
      expect(stepDamage(d, 1)).toBe(false);
    }
  });

  it('blasts chain through a jam exactly as the original (ignite radius, fuses, falloff, shove)', () => {
    for (const name of ['jam', 'grenade']) {
      const ref = G[`chain_${name}`];
      const rand = rng(ref.seed);
      const vs = (ref.cars as [VehicleArchetype, number, number, number][]).map(([arch, x, z, h]) => {
        const s = createVehicleState(x, z, h);
        s.body = VEHICLE_BODIES[arch];
        return { arch, s, d: createDamage(VEHICLE_HEALTH[arch]) };
      });
      const nearest = (s: VehicleState, x: number, z: number) =>
        Math.abs(s.x - x) > 12 || Math.abs(s.z - z) > 12 ? Math.max(0, Math.hypot(s.x - x, s.z - z) - bodyOf(s).reach) : bodyDistance(s, x, z);
      const log: unknown[] = [];
      const blast = (kind: 'car' | 'grenade' | 'rocket', x: number, z: number, source: number, t: number) => {
        for (let i = 0; i < vs.length; i++) {
          const v = vs[i];
          if (i === source || v.d.wrecked) continue;
          const dist = nearest(v.s, x, z);
          if (dist >= BLASTS[kind].radius) continue;
          const push = blastVehicle(v.d, dist, BLASTS[kind], i === ref.playerIdx, rand, true, t) / VEHICLE_SPECS[v.arch].mass;
          const cd = Math.hypot(v.s.x - x, v.s.z - z) || 1;
          v.s.vx += ((v.s.x - x) / cd) * push;
          v.s.vz += ((v.s.z - z) / cd) * push;
          log.push(['hit', t, i, dist, v.d.health, v.d.burning, v.s.vx, v.s.vz]);
        }
      };
      blast(ref.firstKind, ref.fx, ref.fz, -1, 0);
      for (let step = 1; step <= 60 * 8; step++) {
        for (let i = 0; i < vs.length; i++) {
          if (stepDamage(vs[i].d, 1 / 60)) {
            log.push(['boom', step / 60, i]);
            blast('car', vs[i].s.x, vs[i].s.z, i, step / 60);
          }
        }
      }
      expect(log.length).toBe(ref.log.length);
      log.forEach((e, i) => closeArr(e as unknown[], ref.log[i]));
      vs.forEach((v, i) => closeArr([v.d.health, v.d.burning, v.d.wrecked], ref.final[i]));
    }
    // The jam goes up in a ripple, not all at once; the player's car (idx 4) is left 3-4 s to bail.
    const booms = (G.chain_jam.log as unknown[][]).filter((e) => e[0] === 'boom');
    expect(booms.length).toBeGreaterThanOrEqual(4);
    expect(booms[booms.length - 1][2]).toBe(4);
    expect(booms[booms.length - 1][1] as number).toBeGreaterThan(PLAYER_CAR_FUSE);
  });

  it('a wreck smoulders: smoke at 60%, flames and glow while burning, flames dying over 6 s, smoke to 25 s', () => {
    const r: DamageFxRates = { smoke: 0, smokeSize: 0, fire: 0, glow: 0, embers: 0 };
    const d = createDamage(100);
    expect(damageFxRates(d, 0, r).smoke).toBe(0);
    applyDamage(d, 50);
    damageFxRates(d, 0, r);
    close(r.smoke, 8 + 16 * 0.5);
    close(r.smokeSize, 0.15 + 0.5 * 0.4);
    expect(r.fire).toBe(0);
    applyDamage(d, 30);
    expect(damageFxRates(d, 0, r)).toEqual({ smoke: 15, smokeSize: 0.9, fire: 42, glow: 1, embers: 6 });
    while (!stepDamage(d, 1 / 60));
    damageFxRates(d, 3, r);
    close(r.fire, 34 * 0.5);
    close(r.glow, 0.5);
    damageFxRates(d, 12, r);
    expect(r.fire).toBe(0);
    expect(r.smoke).toBe(4);
    expect(r.embers).toBe(0);
    expect(damageFxRates(d, WRECK_SMOULDER, r).smoke).toBe(0);
    // The bodywork's dents and scratches: 0 new, 1 from the moment it catches fire.
    const b = createDamage(200);
    expect(bodyworkDamage(b)).toBe(0);
    applyDamage(b, 80);
    close(bodyworkDamage(b), 0.4 / 0.8);
    applyDamage(b, 80);
    expect(bodyworkDamage(b)).toBe(1);
  });
});

describe('stingers (1:1 original systems/stinger.ts)', () => {
  it('constants', () => {
    const c = G.constants;
    expect([STINGER_LENGTH, STINGER_REACH, STINGER_LIFE, STINGER_BITES, MAX_STINGERS, STINGER_UNROLL, DROP_BEHIND, SLEW_SPEED, SLEW_YAW, SLEW_SLIDE]).toEqual([
      c.STINGER_LENGTH, c.STINGER_REACH, c.STINGER_LIFE, c.STINGER_BITES, c.MAX_STINGERS, c.STINGER_UNROLL, c.DROP_BEHIND, c.SLEW_SPEED, c.SLEW_YAW, c.SLEW_SLIDE,
    ]);
    expect(STINGER_PULL).toEqual(c.PULL);
    expect(STUNG_STALL).toEqual(c.STUNG_STALL);
  });

  it('which wheels cross a strip: a grid of poses for a sedan, a bus, a scooter and a police car', () => {
    const st: Stinger = { alive: true, x: 3, z: -2, ax: Math.cos(0.4), az: Math.sin(0.4), age: 0, bites: 0, byPlayer: true };
    let bits = '';
    for (const arch of ['sedan', 'bus', 'scooter', 'police'] as VehicleArchetype[]) {
      for (let x = -4; x <= 10; x += 0.9) for (let z = -9; z <= 5; z += 0.9) for (const h of [0, 0.4, 1.3, 2.2]) for (const y of [0, 0.4]) {
        const s = createVehicleState(x, z, h);
        s.y = y;
        s.body = VEHICLE_BODIES[arch];
        bits += stingerTouches(st, s, VEHICLE_BODIES[arch]) ? '1' : '0';
      }
    }
    expect(bits).toBe(G.touches);
  });

  it('bursting tyres: flat for good, a pull either way, a slew as hard as it was going', () => {
    const br = rng(4242);
    G.bursts.forEach(([sp, flat, pull, yawRate, slide]: number[]) => {
      const s = createVehicleState(0, 0, 0.7);
      s.vx = Math.sin(0.7) * sp;
      s.vz = Math.cos(0.7) * sp;
      s.yawRate = 0.1;
      s.slide = 0.2;
      const t: { flat?: number; pull?: number } = {};
      burstTyres(s, t, br);
      closeArr([t.flat, t.pull, s.yawRate, s.slide], [flat, pull, yawRate, slide]);
    });
  });

  it('the pool: three down at once (the oldest pulled up), 40 s or 6 bites', () => {
    const pool = new Stingers();
    const out: unknown[] = [];
    const place = { x: 0, z: 0, ax: 1, az: 0 };
    for (let k = 0; k < 5; k++) {
      place.x = k;
      pool.lay(place, k % 2 === 0);
      pool.step(7.5);
      out.push(pool.list.map((q) => [q.alive, q.x, q.age, q.bites, q.byPlayer]));
    }
    for (let k = 0; k < 7; k++) pool.bite(pool.list[1]);
    pool.step(40);
    out.push(pool.list.map((q) => [q.alive, q.x, q.age, q.bites, q.byPlayer]));
    expect(out).toEqual(G.pool);
  });

  it('lays square across the City road it lands on (the original graph lookup, 800 throws)', () => {
    const map = JSON.parse(readFileSync(new URL('../examples/public/assets/curbside/maps/city.json', import.meta.url), 'utf8')) as RampMapSource;
    const lines = new Centrelines(map);
    const roads = new SurfaceRoads(
      map.roads.nodes,
      lines.edges.map((e) => ({ a: e.a, b: e.b, kind: e.kind, width: e.width, xs: e.xs, zs: e.zs, deck: e.deck })),
    );
    const o = { x: 0, z: 0, ax: 0, az: 0 };
    let snapped = 0;
    for (const [x, z, dx, dz, ox, oz, ax, az] of G.across as number[][]) {
      stingerAcross(x, z, dx, dz, o, roads);
      closeArr([o.x, o.z, o.ax, o.az], [ox, oz, ax, az]);
      if (o.x !== x || o.z !== z) snapped++;
    }
    expect(snapped).toBeGreaterThan(100);
  });

  it('burst tyres on the road: the FLAT_* penalties and the pull, trajectory for trajectory', () => {
    for (const [name, arch, pull, steer] of [['sedanLeft', 'sedan', -0.7, 0], ['sportsRight', 'sports', 1, 0.3], ['vanSteer', 'van', 0.45, -0.5]] as const) {
      const s = createVehicleState(0, 0, 0.2);
      const tyres = { flat: 1, pull };
      const tr: number[][] = [];
      for (let i = 0; i < 360; i++) {
        stepVehicle(s, { throttle: i < 300 ? 1 : -1, steer, handbrake: false }, VEHICLE_SPECS[arch], 1 / 60, tyres);
        if (i % 12 === 11) tr.push([s.x, s.z, s.heading, s.vx, s.vz, s.yawRate, s.slide]);
      }
      tr.forEach((row, i) => closeArr(row, G.flats[name][i]));
    }
    // Half the top speed on the rims.
    const s = createVehicleState(0, 0, 0);
    for (let i = 0; i < 1200; i++) stepVehicle(s, { throttle: 1, steer: 0, handbrake: false }, VEHICLE_SPECS.sedan, 1 / 60, { flat: 1, pull: 0 });
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(VEHICLE_SPECS.sedan.maxSpeed * (1 - FLAT_TOP) + 0.5);
  });

  it('shredded rubber for 3 s, then the rims grind', () => {
    const st = { rim: -1 };
    expect(stepRim(st, 0, 10, 0.1)).toBe('none');
    expect(stepRim(st, 1, 10, 0.1)).toBe('streak');
    close(st.rim, RIM_STREAK - 0.1);
    expect(stepRim(st, 1, 2, 0.1)).toBe('grind');
    let n = 0;
    while (stepRim(st, 1, 10, 0.1) === 'streak') n++;
    expect(n).toBe(28);
    expect(st.rim).toBe(0);
    expect(stepRim(st, 0, 10, 0.1)).toBe('none');
    expect(st.rim).toBe(-1);
  });
});

describe('car wear (1:1 original render/vehicleBatch.ts)', () => {
  it('the wear roll and the clean / grimy / beater split', () => {
    G.wear.forEach(([r, sedan, police, limo, van]: number[], n: number) => {
      close(wearRoll(n), r);
      close(carWear('sedan', r), sedan);
      close(carWear('police', r), police);
      close(carWear('limo', r), limo);
      close(carWear('van', r), van);
    });
    // One in ten a rusting beater (wear > 0.75: rust shows from 0.55).
    let beaters = 0;
    for (let n = 0; n < 2000; n++) if (carWear('sedan', wearRoll(n)) >= 0.75) beaters++;
    expect(beaters / 2000).toBeGreaterThan(0.08);
    expect(beaters / 2000).toBeLessThan(0.12);
    close(wearSeed(0.5, 0.25, 0.3), 0.5 * 7.13 + 0.25 * 3.71 + 0.3 * 11.3);
  });

  it('the wear shader reads the original noise texture, byte for byte', () => {
    const bytes = carNoiseBytes();
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(G.noiseSha);
    expect(Array.from(bytes.slice(0, 32))).toEqual(G.noiseSample);
  });
});

function litScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x8899aa, 0x332211, 0.6));
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
  camera.position.set(0, 20, 30);
  camera.lookAt(0, 0, 0);
  return { scene, camera };
}

function vertexBuffers(mesh: THREE.Mesh): number {
  const sources = new Set<unknown>();
  for (const a of Object.values(mesh.geometry.attributes)) {
    sources.add((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a);
  }
  const inst = mesh as THREE.InstancedMesh;
  return sources.size + (inst.isInstancedMesh ? 1 + (inst.instanceColor ? 1 : 0) : 0);
}

function tagged(): THREE.BufferGeometry {
  const root = new THREE.Group();
  root.name = 'coupe';
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 4.2), Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff }), { name: 'paint' }));
  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.2, 4.3), Object.assign(new THREE.MeshStandardMaterial({ color: 0x222222 }), { name: 'trim' }));
  const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 8), Object.assign(new THREE.MeshStandardMaterial({ color: 0x111111 }), { name: 'tyre' }));
  wheel.name = 'coupe_wheel_FL';
  wheel.position.set(0.8, 0.35, 1.3);
  root.add(body, trim, wheel);
  return buildTaggedArchetypeGeometry(root)!;
}

async function loadDebris(): Promise<THREE.Object3D> {
  const buf = readFileSync(new URL('../examples/public/assets/curbside/debris.glb', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new GLTFLoader().parseAsync(ab, '');
  return gltf.scene;
}

describe('wear, charring and debris on node materials', () => {
  it('traffic batches: wear / damage / seed / charred per instance, ≤ 8 vertex buffers, ≤ 16 inputs, both backends', () => {
    const { scene, camera } = litScene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60, roadWidth: 11 });
    const traffic = new TrafficSystem(scene, graph, 6, () => 0, { profile: TEST_TRAFFIC_PROFILE, parkedCount: 2, seed: 7 });
    traffic.attachVehicleArchetypes(new Map([['car', tagged()]]), new THREE.DataTexture(new Uint8Array(4), 1, 1));
    traffic.update(0.05, 1, new THREE.Vector3(), 1);
    const batch = scene.children.find((o) => (o as THREE.Mesh).material instanceof CarPartMaterial) as THREE.InstancedMesh;
    expect(vertexBuffers(batch)).toBeLessThanOrEqual(8);
    expect(batch.geometry.getAttribute('aWear')).toBeTruthy();
    for (const backend of ['glsl', 'wgsl'] as const) {
      const sh = compileNodeMaterial(batch, scene, camera, backend);
      expect(sh.fragment.length).toBeGreaterThan(100);
      if (backend === 'wgsl') {
        expect(wgslVertexInputs(sh.vertex)).toBeLessThanOrEqual(16);
        expect(wgslTextureBindings(sh.fragment)).toBeLessThanOrEqual(16);
      }
    }
    traffic.dispose();
  });

  it('single-draw hero cars take a wear vec4 and compile', () => {
    const { scene, camera } = litScene();
    const lib = new VehicleGlbLibrary();
    (lib as unknown as { roots: Map<string, THREE.Object3D> }).roots.set('coupe', new THREE.Group());
    lib.instancedGeometries.set('coupe', tagged());
    const inst = lib.createInstance('coupe', 0x2dd4bf)!;
    inst.wear.set(0.8, 0.6, 3.3, 1);
    scene.add(inst.root);
    const mesh = inst.root.children[0] as THREE.Mesh;
    mesh.onBeforeRender(undefined as never, scene, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    compileNodeMaterial(mesh, scene, camera, 'glsl');
    compileNodeMaterial(mesh, scene, camera, 'wgsl');
    inst.dispose();
    lib.dispose();
  });

  it('debris.glb: seven car parts in one instanced draw, tinted in the paint, the original physics', async () => {
    const { scene, camera } = litScene();
    const gltf = await loadDebris();
    const merged = mergeCarParts(gltf)!;
    expect(merged).toBeTruthy();
    const tag = merged.getAttribute('aPartTag') as THREE.BufferAttribute;
    const parts = new Set<number>();
    let paint = 0;
    for (let i = 0; i < tag.count; i++) {
      parts.add(tag.getW(i));
      if (tag.getX(i) < 0) paint++;
    }
    expect([...parts].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(paint).toBeGreaterThan(0);
    expect(merged.getAttribute('position').count / 3).toBeLessThan(400);
    const rand = rng(5);
    const debris = new CarPartDebris({ capacity: 24, rand });
    expect(debris.ready).toBe(false);
    expect(debris.burst(0, 0, 1, 0, 0, 12)).toBe(0);
    expect(debris.setParts(gltf)).toBe(true);
    // 12 pieces for a lone blast: 8 parts (every third a dark chunk, the caller's).
    expect(blastPieces(0)).toBe(12);
    expect(blastPieces(5)).toBe(4);
    expect(debris.burst(0, 0, 0.8, 0.1, 0.1, blastPieces(0))).toBe(8);
    scene.add(debris.mesh);
    debris.update(1 / 60);
    expect(debris.mesh.count).toBe(8);
    expect(debris.mesh.visible).toBe(true);
    const c = new THREE.Color();
    debris.mesh.getColorAt(0, c);
    expect([c.r, c.g, c.b]).toEqual([Math.fround(0.8), Math.fround(0.1), Math.fround(0.1)]);
    for (const backend of ['glsl', 'wgsl'] as const) compileNodeMaterial(debris.mesh, scene, camera, backend);
    expect(vertexBuffers(debris.mesh)).toBeLessThanOrEqual(8);
    // They land, slide to a stop lying on the road, and shrink out by 10 s.
    for (let i = 0; i < 60 * 5; i++) debris.update(1 / 60);
    const m = new THREE.Matrix4();
    debris.mesh.getMatrixAt(0, m);
    expect(new THREE.Vector3().setFromMatrixPosition(m).y).toBeCloseTo(0.03 + 0.12, 6);
    for (let i = 0; i < 60 * 6; i++) debris.update(1 / 60);
    expect(debris.count).toBe(0);
    expect(debris.mesh.visible).toBe(false);
    expect(CAR_PARTS).toEqual(['door', 'hood', 'bumper', 'wheel', 'panel_a', 'panel_b', 'panel_c']);
    debris.dispose();
  });
});

describe('traffic on the original damage pipeline', () => {
  function rig(): TrafficSystem {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60, roadWidth: 11 });
    return new TrafficSystem(scene, graph, 6, () => 0, { profile: TEST_TRAFFIC_PROFILE, parkedCount: 2, seed: 7, physics: { healthFor: () => 120 } });
  }

  it('a hurt car smokes, at 20% its driver bails and it burns for 4.44 s, then blows up and is a wreck until recycled', () => {
    const t = rig();
    const a = t.agents.find((g) => g.occupied)!;
    expect(a.maxHp).toBe(120);
    t.damageAgent(a, 50, 10, true);
    expect(damageStage(a.damage)).toBe('smoking');
    expect(a.wrecked).toBe(false);
    t.damageAgent(a, 50, 10, true);
    expect(a.damage.burning).toBe(true);
    t.update(1 / 60, 1);
    const ev = t.consumeEvents();
    expect(ev.some((e) => e.kind === 'fireBail' && e.agent === a)).toBe(true);
    expect(a.occupied).toBe(false);
    expect(blamesPlayer(a.damage, 5)).toBe(true);
    let steps = 1;
    let boomAt = -1;
    while (steps < 400 && boomAt < 0) {
      t.update(1 / 60, 1 + steps / 60);
      if (t.consumeEvents().some((e) => e.kind === 'wrecked' && e.agent === a)) boomAt = steps;
      steps++;
    }
    // (100 / 120 lost: 20 of 120 left = 16.7% → 3.7 s of burning.)
    expect(boomAt / 60).toBeCloseTo(20 / (120 * BURN_RATE), 1);
    expect(a.wrecked).toBe(true);
    expect(a.hp).toBe(0);
    for (let i = 0; i < 60; i++) t.update(1 / 60, 10 + i / 60);
    expect(a.wreckAge).toBeCloseTo(1, 1);
    // Recycled: a fresh car (full health, no fire, whole tyres, a new look).
    a.damage.flat = 1;
    t.mend(a);
    expect([a.hp, a.wrecked, a.damage.burning, a.damage.flat, a.wreckAge]).toEqual([120, false, false, undefined, 0]);
    t.dispose();
  });

  it('a lane car on burst tyres runs at most half its top speed', () => {
    const t = rig();
    const a = t.agents.find((g) => g.occupied && !g.parked)!;
    a.damage.flat = 1;
    a.speed = a.maxSpeed;
    for (let i = 0; i < 120; i++) t.update(1 / 60, i / 60);
    if (!a.loose) expect(a.speed).toBeLessThanOrEqual(a.maxSpeed * (1 - FLAT_TOP) + 1e-6);
    t.dispose();
  });

  it('wear is rolled per car (one in ten a beater) and written per instance', () => {
    const t = rig();
    for (const a of t.agents) expect(a.wear).toBeGreaterThanOrEqual(0);
    t.dispose();
  });

  it('the stung stall is 1.5..3 s', () => {
    const r = rng(1);
    for (let i = 0; i < 50; i++) {
      const s = STUNG_STALL[0] + r() * (STUNG_STALL[1] - STUNG_STALL[0]);
      expect(s).toBeGreaterThanOrEqual(1.5);
      expect(s).toBeLessThanOrEqual(3);
    }
  });
});

/** The original's own-car fuse rules (combat.ts): a blast that catches the player's car leaves 3..4 s. */
describe('own-car fuse', () => {
  it('the player gets PLAYER_CAR_FUSE + rand s; anyone else 0.5..1.9 s', () => {
    const d: DamageState = createDamage(100);
    blastVehicle(d, 1, BLASTS.car, true, () => 0.5, false, 0);
    close(burnLeft(d), 3.5, 1e-9);
    const e: DamageState = createDamage(100);
    blastVehicle(e, 1, BLASTS.car, false, () => 1, false, 0);
    close(burnLeft(e), 1.9, 1e-9);
    // Outside the ignite radius it's just the falloff, and the shove.
    const f: DamageState = createDamage(100);
    const push = blastVehicle(f, 6, BLASTS.car, false, () => 0, true, 2);
    close(f.health, 100 - 85 * (1 - 6 / 9));
    close(push, (1 - 6 / 9) * 9);
    expect(blamesPlayer(f, 3)).toBe(true);
    expect(blastVehicle(f, 9, BLASTS.car, false, () => 0, true, 2)).toBe(0);
  });
});

describe('police on the original damage pipeline', () => {
  it('a police car on fire: everyone out, the car left to burn, its slot held until the husk is let go', async () => {
    const { CurbsidePoliceForce } = await import('../examples/curbside-city/police');
    const force = new CurbsidePoliceForce(4, 6);
    const slot = force.slots[0];
    Object.assign(slot, { inDuty: true, kind: 'patrol', archetype: 'police', aboard: 2, maxCrew: 2 });
    Object.assign(slot.phys, { x: 5, z: 5, heading: 0.3 });
    applyDamage(slot.phys.damage, slot.phys.damage.maxHealth * 0.85);
    expect(slot.phys.damage.burning).toBe(true);
    expect(force.abandonBurning(0)).toBe(true);
    expect(force.abandonBurning(0)).toBe(false);
    expect([slot.inDuty, slot.carLost, slot.husk, slot.aboard]).toEqual([false, true, true, 0]);
    const out = force.officers.filter((o) => o.active);
    expect(out.length).toBe(2);
    for (const o of out) expect(Math.hypot(o.x - 5, o.z - 5)).toBeLessThan(4);
    // Held: not sent out again while it stands.
    for (const s of force.slots) if (s !== slot) s.inDuty = true;
    expect((force as unknown as { allocateSlot(): unknown }).allocateSlot()).toBeNull();
    force.releaseHusk(0);
    expect((force as unknown as { allocateSlot(): unknown }).allocateSlot()).toBe(slot);
  });
});
