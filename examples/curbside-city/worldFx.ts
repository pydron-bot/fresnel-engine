/**
 * The original's world effects that Phase 6 left unwired (Unreleased; `docs/archive/curbside/WIRING_TASK9_PHASE6.md`): downtown's rooftop
 * searchlights, the midnight fireworks, the park water (fountains, sprinklers) and the daytime flyovers' shadows. Ports of original Curbside's `world/searchlights.ts` (the plan), `render/look.ts`
 * (the beams), `world/cityMesh.ts` (the lamp housings), `render/fireworks.ts`, `world/parkWater.ts`,
 * `render/waterLook.ts` and `render/flyovers.ts` (its shadow: `island/ubTsl.ts`), pinned against the original's own
 * output (`tests/curbsideWorldFx1to1.test.ts`). The timing maths is the engine's (`src/world/worldEffects.ts`).
 *
 * New draws, City only: the lamp housings (two instanced draws) and the park water's own particle pool (one or two).
 * The beams and the bursts' flashes go into the cars' glow batch, the bursts' streaks into the effects particles.
 */
import * as THREE from 'three/webgpu';
import {
  FIREWORKS_COLOURS, FIREWORKS_CENTRE, FIREWORKS_EVERY, FIREWORKS_FLASH, FIREWORKS_MAX_BURSTS, FIREWORKS_RADIUS,
  SEARCHLIGHT_APART, SEARCHLIGHT_MAX, SEARCHLIGHT_MIN_HEIGHT, SEARCHLIGHT_REACH, fireworksLevel, searchlightHeading,
  sprinklerAngle, sprinklerOn, FLYOVER_GAP_MIN, FLYOVER_GAP_SPREAD, FLYOVER_INITIAL_WAIT, FLYOVER_SPECS, flyoverHours,
  type SearchlightSpec,
} from '../../src/index';
import { keyedStream, type BuildingLook, type PlanBuilding } from './cityPlan';
import type { FlatGlows, ViewRect } from './curbsidePhase6';

/** The glow batch's shapes these use (`GLOW.disc`, `GLOW.search`). */
export interface WorldFxShapes {
  disc: number;
  search: number;
}

// ---- Searchlights ----------------------------------------------------------------------------------------------------

/**
 * Downtown's searchlights (`planSearchlights`): on the tallest downtown roofs of at least 9.5 m, at most 6, at least
 * 110 m apart, each sweeping about a heading toward the city's middle-ish, off its building's plan seed. The choice is
 * the original's (by the map's heights); the lamp sits on the roof the port draws (`roofHeight`: the port draws some
 * districts taller than the map file).
 */
export function planSearchlights(
  buildings: readonly PlanBuilding[],
  looks: readonly Pick<BuildingLook, 'seed'>[],
  roofHeight: (b: PlanBuilding, index: number) => number = (b) => b.height,
): SearchlightSpec[] {
  const tall = buildings
    .map((b, i) => ({ b, seed: looks[i].seed, i }))
    .filter(({ b }) => b.district === 'downtown' && b.height >= SEARCHLIGHT_MIN_HEIGHT)
    .sort((a, b) => b.b.height - a.b.height || a.b.minX - b.b.minX || a.b.minZ - b.b.minZ);
  const out: SearchlightSpec[] = [];
  for (const { b, seed, i } of tall) {
    if (out.length >= SEARCHLIGHT_MAX) break;
    const x = (b.minX + b.maxX) / 2;
    const z = (b.minZ + b.maxZ) / 2;
    if (out.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < SEARCHLIGHT_APART * SEARCHLIGHT_APART)) continue;
    const heading = Math.atan2(-x, -z) + (seed - 0.5) * 1.6;
    out.push({ x, y: roofHeight(b, i) + 1.2, z, heading, phase: seed * Math.PI * 2 });
  }
  return out;
}

/**
 * The beams at night (`Look` glow source): each a long flat streak 16 m wide and 60 m long, centred half a reach out
 * along where the lamp points, 2 m above it, and the lamp's own glare. `k` is the original's SEARCHLIGHTS tuning (1).
 * Optional `rain` (0..1) adds subtle atmospheric scatter to the beam haze on rainy nights (0 keeps exact 1:1 output).
 */
export function drawSearchlights(g: FlatGlows, shapes: WorldFxShapes, lights: readonly SearchlightSpec[], time: number, night: number, k = 1, rain = 0, power?: (x: number, z: number) => boolean): void {
  if (night < 0.05) return;
  const rClamped = rain > 0 ? Math.min(1, rain) : 0;
  const beamW = 16 * (1 + 0.25 * rClamped);
  const scatter = 1 + 0.35 * rClamped;
  for (const s of lights) {
    if (power && !power(s.x, s.z)) continue;
    const h = searchlightHeading(s, time);
    const b = 0.3 * night * k * scatter;
    const r = SEARCHLIGHT_REACH * 0.5;
    g.addFlat(s.x + Math.sin(h) * r, s.y + 2, s.z + Math.cos(h) * r, h, beamW, SEARCHLIGHT_REACH, 0.55 * b, 0.62 * b, 0.75 * b, shapes.search);
    const f = night * k * (1 + 0.15 * rClamped);
    g.addFlat(s.x, s.y + 0.6, s.z, 0, 2.4, 2.4, 1.2 * f, 1.25 * f, 1.35 * f, shapes.disc);
  }
}

/**
 * The lamp housings (`cityMesh.ts`): a dark 1.1 × 0.6 × 1.1 m base on the roof and a 0.8 m pale lamp on it, glowing
 * (the original's prop glow 1.6). Two instanced draws for the whole city; null when there are none.
 */
export function buildSearchlightHousings(lights: readonly SearchlightSpec[]): THREE.Group | null {
  if (!lights.length) return null;
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const base = new THREE.InstancedMesh(box, new THREE.MeshStandardNodeMaterial({ color: '#2a2c33', roughness: 0.7, metalness: 0.2 }), lights.length);
  const lampMat = new THREE.MeshStandardNodeMaterial({ color: '#dfe8ff', roughness: 0.4 });
  lampMat.emissive.set('#dfe8ff');
  lampMat.emissiveIntensity = 1.6;
  const lamp = new THREE.InstancedMesh(box, lampMat, lights.length);
  const m = new THREE.Matrix4();
  lights.forEach((s, i) => {
    base.setMatrixAt(i, m.makeScale(1.1, 0.6, 1.1).setPosition(s.x, s.y - 1.2, s.z));
    lamp.setMatrixAt(i, m.makeScale(0.8, 0.8, 0.8).setPosition(s.x, s.y - 0.6, s.z));
  });
  const group = new THREE.Group();
  group.name = 'searchlight housings';
  for (const [o, name] of [[base, 'searchlight bases'], [lamp, 'searchlight lamps']] as const) {
    o.name = name;
    o.castShadow = true;
    o.receiveShadow = false;
    o.computeBoundingSphere();
    group.add(o);
  }
  return group;
}

// ---- Fireworks -------------------------------------------------------------------------------------------------------

/** Where a burst goes: the effects system's streaks (`CurbsideFx.firework`). */
export interface FireworkSink {
  firework(x: number, y: number, z: number, r: number, g: number, b: number): void;
}

/**
 * Midnight fireworks over downtown (`Fireworks`): from 23:30 to 00:45 shells burst 14–22 m up over the part of the
 * show (150 m round the middle) in view, every 0.7 s at full strength, as spheres of coloured streaks with a flash in
 * the air and their colour on the road below, stronger on a wet road. Elsewhere they cost nothing.
 */
export class Fireworks {
  /** Live bursts: x, y, z, r, g, b, age (s); age ≥ FLASH is free. */
  private readonly bursts = new Float32Array(FIREWORKS_MAX_BURSTS * 7);
  /** Bursts set off so far (tests). */
  launched = 0;

  constructor(private readonly sink: FireworkSink, private readonly rand: () => number = Math.random) {
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) this.bursts[i * 7 + 6] = FIREWORKS_FLASH;
  }

  update(dt: number, hour: number, view: ViewRect): void {
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) this.bursts[i * 7 + 6] += dt;
    const level = fireworksLevel(hour);
    const rand = this.rand;
    if (level <= 0 || dt <= 0 || rand() >= (dt / FIREWORKS_EVERY) * level) return;
    const x = view.minX - 10 + rand() * (view.maxX - view.minX + 20);
    const z = view.minZ - 10 + rand() * (view.maxZ - view.minZ + 20);
    if ((x - FIREWORKS_CENTRE[0]) ** 2 + (z - FIREWORKS_CENTRE[1]) ** 2 > FIREWORKS_RADIUS * FIREWORKS_RADIUS) return;
    const y = 14 + rand() * 8;
    const [cr, cg, cb] = FIREWORKS_COLOURS[Math.floor(rand() * FIREWORKS_COLOURS.length)];
    this.sink.firework(x, y, z, cr, cg, cb);
    this.launched++;
    let slot = 0;
    for (let i = 1; i < FIREWORKS_MAX_BURSTS; i++) if (this.bursts[i * 7 + 6] > this.bursts[slot * 7 + 6]) slot = i;
    this.bursts.set([x, y, z, cr, cg, cb, 0], slot * 7);
  }

  /** The bursts' flashes in the air (9 m) and their colour on the road below (22 m), fading over 0.9 s. */
  glows(g: FlatGlows, shapes: WorldFxShapes, wetness: number): void {
    const d = this.bursts;
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) {
      const o = i * 7;
      const age = d[o + 6];
      if (age >= FIREWORKS_FLASH) continue;
      const k = (1 - age / FIREWORKS_FLASH) ** 2;
      const a = 1.4 * k;
      g.addFlat(d[o], d[o + 1], d[o + 2], 0, 9, 9, d[o + 3] * a, d[o + 4] * a, d[o + 5] * a, shapes.disc);
      const q = k * (0.35 + 0.45 * wetness);
      g.addFlat(d[o], 0.11, d[o + 2], 0, 22, 22, d[o + 3] * q, d[o + 4] * q, d[o + 5] * q, shapes.disc);
    }
  }
}

// ---- Park water: fountains and sprinklers ------------------------------------------------------------------------

/** The original's `SPRINKLER_CYCLE` (s): a sprinkler's on/off cycle, for its seeded phase. */
const SPRINKLER_CYCLE_S = 75;

export interface ParkFountain {
  x: number;
  z: number;
  /** The plaza it stands in (index into the map's surfaces). */
  surface: number;
}

export interface ParkSprinkler {
  x: number;
  z: number;
  /** The middle of its sweep, radians from +X. */
  facing: number;
  /** Where it is in its on/off cycle at time 0, s. */
  phase: number;
}

/** What `planParkWater` reads from a map file. */
export interface ParkWaterMap {
  seed: number;
  surfaces: ReadonlyArray<{ kind: string; poly: ReadonlyArray<readonly [number, number] | readonly number[]> }>;
  fountains?: ReadonlyArray<{ x: number; z: number }>;
  sprinklers?: ReadonlyArray<{ x: number; z: number; heading: number }>;
}

/**
 * A map's park water (`mapParkWater`): a fountain counts where it stands in a plaza (the top surface there, and only
 * the first in each plaza: the plaza draws one basin); a sprinkler stands anywhere, facing out along its heading, its
 * place in the on/off cycle seeded from the map's seed and where it is.
 */
export function planParkWater(map: ParkWaterMap): { fountains: ParkFountain[]; sprinklers: ParkSprinkler[] } {
  const fountains: ParkFountain[] = [];
  for (const f of map.fountains ?? []) {
    const surface = topSurface(map.surfaces, f.x, f.z);
    if (surface < 0 || map.surfaces[surface].kind !== 'plaza' || fountains.some((q) => q.surface === surface)) continue;
    fountains.push({ x: f.x, z: f.z, surface });
  }
  const sprinklers = (map.sprinklers ?? []).map((s) => ({
    x: s.x,
    z: s.z,
    facing: Math.PI / 2 - s.heading,
    phase: keyedStream(map.seed, 0x5a71, Math.round(s.x * 100), Math.round(s.z * 100))() * SPRINKLER_CYCLE_S,
  }));
  return { fountains, sprinklers };
}

function topSurface(surfaces: ParkWaterMap['surfaces'], x: number, z: number): number {
  for (let k = surfaces.length - 1; k >= 0; k--) if (inside(surfaces[k].poly, x, z)) return k;
  return -1;
}

function inside(poly: ParkWaterMap['surfaces'][number]['poly'], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

/** Where the drops go (the engine's `ParticleSystem.emit`). */
export interface SprayEmit {
  emit(o: {
    x: number; y: number; z: number; vx: number; vy: number; vz: number; gravity: number; drag: number; life: number;
    sizeStart: number; sizeEnd: number; rgb: { r: number; g: number; b: number }; alpha: number; additive: boolean;
  }): unknown;
}

const GRAVITY = 9;
/** Drops a second (at a particle scale of 1): the fountain's plume, each of its 8 rim jets, a sprinkler. */
const PLUME = 46;
const RIM_JETS = 8;
const RIM = 11;
const SPRINKLER = 55;
/** The basin's rim radius and the spout's height, m. */
const RIM_R = 3.9;
const SPOUT_Y = 0.9;

/** What `ParkSpray.update` reads each frame. */
export interface ParkSprayFrame {
  dt: number;
  view: ViewRect;
  /** Seconds (the sprinklers' cycles and sweeps run on it). */
  time: number;
  night: number;
  rain: number;
  /** The tier's particle scale. */
  scale: number;
}

/**
 * The park water in view (`WaterLook`): each fountain throws a plume from its spout and a ring of 8 little arcs in
 * from the basin's rim, day and night, with a little mist where the plume falls back; the sprinklers sweep their fans
 * by day while it's dry, each on for 45 s of 75. Drops fly ballistic back to the ground, each started somewhere in its
 * last frame of flight so a slow frame still draws a stream. White water by day; at night lit cyan from the basin.
 *
 * Differences from the original: the engine's soft particles are round, so the drops are dots, not streaks; and the
 * original's partly additive night drops (×0.55 night) go to the additive batch at night ≥ 0.5, the soft one before.
 */
export class ParkSpray {
  private plumeDebt = 0;
  private rimDebt = 0;
  private sprinklerDebt = 0;
  private dt = 0;
  /** Drops emitted so far (tests). */
  drops = 0;
  private readonly rgb = { r: 1, g: 1, b: 1 };
  private readonly mist = { r: 1, g: 1, b: 1 };

  constructor(
    readonly fountains: readonly ParkFountain[],
    readonly sprinklers: readonly ParkSprinkler[],
    private readonly out: SprayEmit,
    private readonly rand: () => number = Math.random,
    /** The original's FOUNTAIN SPRAY and SPRINKLERS tuning (1). */
    private readonly k = { fountains: 1, sprinklers: 1 },
  ) {}

  update(f: ParkSprayFrame): void {
    if (f.dt <= 0) return;
    this.dt = f.dt;
    const rand = this.rand;
    this.plumeDebt += f.dt * PLUME * f.scale * this.k.fountains;
    this.rimDebt += f.dt * RIM * f.scale * this.k.fountains;
    const plume = Math.floor(this.plumeDebt);
    const rim = Math.floor(this.rimDebt);
    this.plumeDebt -= plume;
    this.rimDebt -= rim;
    for (const q of this.fountains) {
      if (!inView(f.view, q.x, q.z, 8)) continue;
      for (let k = 0; k < plume; k++) {
        const a = rand() * Math.PI * 2;
        const o = 0.3 + rand() * 0.7;
        this.drop(q.x, SPOUT_Y, q.z, Math.cos(a) * o, 5.6 + rand() * 1.1, Math.sin(a) * o, f.night);
      }
      for (let j = 0; j < RIM_JETS; j++) {
        const a = (j / RIM_JETS) * Math.PI * 2 + 0.2;
        const c = Math.cos(a), s = Math.sin(a);
        for (let k = 0; k < rim; k++) {
          const v = 1.7 + rand() * 0.3;
          this.drop(q.x + c * RIM_R, 0.5, q.z + s * RIM_R, -c * v, 3.4 + rand() * 0.4, -s * v, f.night);
        }
      }
      // A little mist where the plume falls back (`Effects.puff`: shade 0.95, 1.2 → 2.6 m, alpha 0.18, rising 0.3).
      if (rand() < f.dt * 2 * f.scale) {
        const shade = 0.95;
        this.mist.r = shade * 1.06; this.mist.g = shade; this.mist.b = shade * 0.9;
        this.out.emit({
          x: q.x + (rand() - 0.5) * 2, y: 0.6, z: q.z + (rand() - 0.5) * 2, vx: (rand() - 0.5) * 0.5, vy: 0.3, vz: (rand() - 0.5) * 0.5,
          gravity: 0, drag: 2, life: 1.4 * (0.8 + rand() * 0.4), sizeStart: 1.2, sizeEnd: 2.6, rgb: this.mist, alpha: 0.18, additive: false,
        });
      }
    }
    // Sprinklers by day, while it's dry.
    if (f.night > 0.35 || f.rain > 0.1) return;
    this.sprinklerDebt += f.dt * SPRINKLER * f.scale * this.k.sprinklers;
    const n = Math.floor(this.sprinklerDebt);
    this.sprinklerDebt -= n;
    for (const s of this.sprinklers) {
      if (!inView(f.view, s.x, s.z, 6) || !sprinklerOn(s.phase, f.time)) continue;
      const a = sprinklerAngle(s.facing, s.phase, f.time);
      for (let k = 0; k < n; k++) {
        const aa = a + (rand() - 0.5) * 0.35;
        const v = 2.2 + rand() * 3;
        this.drop(s.x, 0.15, s.z, Math.cos(aa) * v, 3.6 + rand() * 1.2, Math.sin(aa) * v, f.night);
      }
    }
  }

  private drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, night: number): void {
    const life = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * y)) / GRAVITY;
    const a = this.rand() * Math.min(this.dt, life * 0.8);
    this.rgb.r = 0.86 - 0.3 * night;
    this.rgb.g = 0.93;
    this.rgb.b = 1;
    this.out.emit({
      x: x + vx * a, y: y + (vy - (GRAVITY * a) / 2) * a, z: z + vz * a, vx, vy: vy - GRAVITY * a, vz,
      gravity: -GRAVITY, drag: 0, life: life - a, sizeStart: 0.28, sizeEnd: 0.5, rgb: this.rgb, alpha: 0.75, additive: night >= 0.5,
    });
    this.drops++;
  }
}

/** Is (x, z) within `pad` of the view rectangle (`neonReflect.ts` inView)? */
function inView(v: ViewRect, x: number, z: number, pad: number): boolean {
  return x >= v.minX - pad && x <= v.maxX + pad && z >= v.minZ - pad && z <= v.maxZ + pad;
}

// ---- Flyovers ------------------------------------------------------------------------------------------------------

/** `bomber`: Northridge's water-bomber, low and slow: a plane's shadow, no contrail. */
export type FlyerKind = 'plane' | 'blimp' | 'bomber';

export interface FlyoverPath {
  kind: FlyerKind;
  x0: number;
  z0: number;
  /** Heading (0 = +Z) and how long it takes, s. */
  heading: number;
  duration: number;
  speed: number;
}

/** A pass straight over (cx, cz) on `heading` (`flyoverPath`): it starts and ends a reach away, well out of view. */
export function flyoverPath(kind: FlyerKind, cx: number, cz: number, heading: number): FlyoverPath {
  const { reach: r, speed } = FLYOVER_SPECS[kind];
  return { kind, x0: cx - Math.sin(heading) * r, z0: cz - Math.cos(heading) * r, heading, duration: (2 * r) / speed, speed };
}

/**
 * Planes and blimps passing over by day (`Flyovers`), seen only as their shadows sliding across the city (and a plane's
 * faint contrail): every 70–140 s by day one crosses near the player. `out` is the island shaders' `islandFlyer`
 * (x, z, heading, kind). The shadow falls on the island's ground, paving and buildings (`ubCloudShade`), not yet on
 * cars and people, which the original's also darkens.
 */
export class Flyovers {
  private path: FlyoverPath | null = null;
  private t = 0;
  private wait = FLYOVER_INITIAL_WAIT;
  readonly position = { x: 0, z: 0 };
  /** This share of the flyovers are the water-bomber (Northridge: 0.4; 0 elsewhere). */
  bombers = 0;

  constructor(private readonly out: { set(x: number, y: number, z: number, w: number): unknown; w: number }, private readonly rand: () => number = Math.random) {}

  /** The flyover overhead now, or null. */
  get current(): FlyoverPath | null {
    return this.path;
  }

  /** Per frame: maybe send one over (x, z), move it along, publish its shadow. */
  update(dt: number, hour: number, x: number, z: number): void {
    const u = this.out;
    if (this.path) {
      this.t += dt;
      if (this.t >= this.path.duration) {
        this.path = null;
        u.w = 0;
        return;
      }
      this.position.x = this.path.x0 + Math.sin(this.path.heading) * this.path.speed * this.t;
      this.position.z = this.path.z0 + Math.cos(this.path.heading) * this.path.speed * this.t;
      u.set(this.position.x, this.position.z, this.path.heading, FLYOVER_SPECS[this.path.kind].code);
      return;
    }
    u.w = 0;
    if (!flyoverHours(hour)) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    const rand = this.rand;
    this.wait = FLYOVER_GAP_MIN + rand() * FLYOVER_GAP_SPREAD;
    const r = rand();
    const kind: FlyerKind = r < this.bombers ? 'bomber' : r < this.bombers + (1 - this.bombers) * 0.75 ? 'plane' : 'blimp';
    this.path = flyoverPath(kind, x + (rand() - 0.5) * 30, z + (rand() - 0.5) * 20, rand() * Math.PI * 2);
    this.t = 0;
  }

  /** Testing: one passing right over (x, z) now (`ahead` m before it gets there). */
  sendNow(kind: FlyerKind, x: number, z: number, heading = Math.PI / 4, ahead = 0): void {
    this.path = flyoverPath(kind, x, z, heading);
    this.t = Math.max(0, this.path.duration / 2 - ahead / this.path.speed);
  }
}
