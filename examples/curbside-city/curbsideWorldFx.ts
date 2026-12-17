/**
 * Curbside's world effects that were left unwired in 6.11.0 (`examples/curbside-city/curbsideWorldFx.ts`, 7.2.0),
 * ported 1:1 from the original on the engine's pure helpers (`src/world/worldEffects.ts`):
 *
 *  - {@link CurbsideFireworks} (`render/fireworks.ts`): from 23:30 to 00:45 shells burst over downtown (within 150 m
 *    of the middle), set off only over the part of the show in view, below the camera: streaks on the effects batch,
 *    a flash in the air and its colour on the road below (glows, stronger on a wet road).
 *  - {@link CurbsideSearchlights} (`world/searchlights.ts`, `render/look.ts`, `world/cityMesh.ts`): up to six lamps on
 *    downtown's tallest roofs sweeping long beams over the streets at night (glows) and their housings (one small mesh).
 *  - {@link CurbsideParkWater} (`world/parkWater.ts`, `render/waterLook.ts`): the plaza fountains' plume and rim arcs,
 *    day and night (lit cyan at night), and the lawn sprinklers' sweeping fans by day while it's dry; every drop a
 *    streak on the effects batch.
 *  - {@link CurbsideFlyovers} (`render/flyovers.ts`): a plane, blimp or (Northridge) water-bomber passing over by day,
 *    seen as its shadow in the island shaders' cloud shade (`islandEnv.flyer`).
 *
 * None of them draws on its own except the searchlights' housings (one merged mesh, City only): the glows go into
 * the cars' glow batch, the particles into the effects batch.
 */
import * as THREE from 'three/webgpu';
import {
  FIREWORKS_CENTRE,
  FIREWORKS_COLOURS,
  FIREWORKS_EVERY,
  FIREWORKS_FLASH,
  FIREWORKS_MAX_BURSTS,
  FIREWORKS_RADIUS,
  Flyovers,
  GLOW,
  SEARCHLIGHT_REACH,
  fireworksLevel,
  mapSprinklers,
  planSearchlights,
  searchlightHeading,
  sprinklerAngle,
  sprinklerOn,
  type SearchlightBuilding,
  type SearchlightSpec,
  type SprinklerSpec,
} from '../../src/index';
import type { FlatGlows, ViewRect } from './curbsidePhase6';

/** What the world effects emit into (`CurbsideFx`). */
export interface WorldFxSink {
  firework(x: number, y: number, z: number, r: number, g: number, b: number, scale: number): void;
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, add: number, gravity: number): void;
}

const inView = (v: ViewRect, x: number, z: number, m: number): boolean => x >= v.minX - m && x <= v.maxX + m && z >= v.minZ - m && z <= v.maxZ + m;

// ---- Fireworks -----------------------------------------------------------------------------------------------------

export class CurbsideFireworks {
  /** Live bursts: x, y, z, r, g, b, age (s); age ≥ FLASH is free. */
  private readonly bursts = new Float32Array(FIREWORKS_MAX_BURSTS * 7);
  /** Shells set off so far (tests). */
  shells = 0;

  constructor(private readonly rand: () => number = Math.random) {
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) this.bursts[i * 7 + 6] = FIREWORKS_FLASH;
  }

  /**
   * `ceiling`: a top-down camera's height. The original's shells burst 14–22 m up, below its overhead camera (27–31 m
   * on foot on a desktop, 26–64 m driving); the port's on-foot camera sits lower (18–25 m), so a shell bursts no higher
   * than 5 m under the eye (not under 6 m), else it would go off round the camera and never be seen.
   */
  update(dt: number, hour: number, view: ViewRect, fx: WorldFxSink | null, scale: number, ceiling = Infinity): void {
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) this.bursts[i * 7 + 6] += dt;
    const level = fireworksLevel(hour);
    const rand = this.rand;
    if (level <= 0 || dt <= 0 || rand() >= (dt / FIREWORKS_EVERY) * level) return;
    // Over the part of the show in view (none if the view is nowhere near downtown).
    const x = view.minX - 10 + rand() * (view.maxX - view.minX + 20);
    const z = view.minZ - 10 + rand() * (view.maxZ - view.minZ + 20);
    if ((x - FIREWORKS_CENTRE[0]) ** 2 + (z - FIREWORKS_CENTRE[1]) ** 2 > FIREWORKS_RADIUS * FIREWORKS_RADIUS) return;
    const y = Math.max(6, Math.min(14 + rand() * 8, ceiling - 5));
    const [cr, cg, cb] = FIREWORKS_COLOURS[Math.floor(rand() * FIREWORKS_COLOURS.length)];
    fx?.firework(x, y, z, cr, cg, cb, scale);
    this.shells++;
    // Into the oldest slot.
    let slot = 0;
    for (let i = 1; i < FIREWORKS_MAX_BURSTS; i++) if (this.bursts[i * 7 + 6] > this.bursts[slot * 7 + 6]) slot = i;
    const o = slot * 7;
    this.bursts[o] = x;
    this.bursts[o + 1] = y;
    this.bursts[o + 2] = z;
    this.bursts[o + 3] = cr;
    this.bursts[o + 4] = cg;
    this.bursts[o + 5] = cb;
    this.bursts[o + 6] = 0;
  }

  /** The bursts' flashes in the air and their colour on the road below. */
  glows(g: FlatGlows, wetness: number): number {
    const d = this.bursts;
    let n = 0;
    for (let i = 0; i < FIREWORKS_MAX_BURSTS; i++) {
      const o = i * 7;
      const age = d[o + 6];
      if (age >= FIREWORKS_FLASH) continue;
      const k = (1 - age / FIREWORKS_FLASH) ** 2;
      const a = 1.4 * k;
      g.addFlat(d[o], d[o + 1], d[o + 2], 0, 9, 9, d[o + 3] * a, d[o + 4] * a, d[o + 5] * a, GLOW.disc);
      const q = k * (0.35 + 0.45 * wetness);
      g.addFlat(d[o], 0.06, d[o + 2], 0, 22, 22, d[o + 3] * q, d[o + 4] * q, d[o + 5] * q, GLOW.disc);
      n++;
    }
    return n;
  }
}

// ---- Searchlights --------------------------------------------------------------------------------------------------

export class CurbsideSearchlights {
  readonly lights: readonly SearchlightSpec[];
  /** The housings (null with no searchlights): a dark base and a bright lamp on each roof, one draw. */
  readonly mesh: THREE.Mesh | null;

  constructor(buildings: readonly SearchlightBuilding[]) {
    this.lights = planSearchlights(buildings);
    this.mesh = this.lights.length ? housings(this.lights) : null;
  }

  /** The beams and the lamps' glare at night (`Look`'s searchlight glow source). */
  glows(g: FlatGlows, night: number, time: number): number {
    if (night < 0.05) return 0;
    const k = 0.3 * night;
    for (const s of this.lights) {
      const h = searchlightHeading(s, time);
      const mid = SEARCHLIGHT_REACH * 0.5;
      g.addFlat(s.x + Math.sin(h) * mid, s.y + 2, s.z + Math.cos(h) * mid, h, 16, SEARCHLIGHT_REACH, 0.55 * k, 0.62 * k, 0.75 * k, GLOW.search);
      g.addFlat(s.x, s.y + 0.6, s.z, 0, 2.4, 2.4, 1.2 * night, 1.25 * night, 1.35 * night, GLOW.disc);
    }
    return this.lights.length;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    (this.mesh?.material as THREE.Material | undefined)?.dispose();
  }
}

/** `cityMesh.ts`: a 1.1 × 0.6 × 1.1 #2a2c33 base 1.2 m under the lamp, a 0.8 m #dfe8ff lamp (emissive 1.6) 0.6 m under. */
function housings(lights: readonly SearchlightSpec[]): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  const base = new THREE.Color('#2a2c33');
  const lamp = new THREE.Color('#dfe8ff').multiplyScalar(1.6);
  const box = (w: number, h: number, x: number, y: number, z: number, c: THREE.Color): void => {
    const g = new THREE.BoxGeometry(w, h, w).toNonIndexed();
    g.translate(x, y, z);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    parts.push(g);
  };
  for (const s of lights) {
    box(1.1, 0.6, s.x, s.y - 1.2, s.z, base);
    box(0.8, 0.8, s.x, s.y - 0.6, s.z, lamp);
  }
  const geo = new THREE.BufferGeometry();
  let total = 0;
  for (const p of parts) total += p.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.getAttribute('position').array as Float32Array, o * 3);
    col.set(p.getAttribute('color').array as Float32Array, o * 3);
    o += p.getAttribute('position').count;
    p.dispose();
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeBoundingSphere();
  const mat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
  mat.name = 'curbside searchlight housings';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'curbside-searchlights';
  return mesh;
}

// ---- Park water ----------------------------------------------------------------------------------------------------

const GRAVITY = 9;
/** Drops a second (at a particle scale of 1): the fountain's middle plume, each of its rim jets, a sprinkler. */
const PLUME = 46;
const RIM_JETS = 8;
const RIM = 11;
const SPRINKLER = 55;
/** The basin's rim radius and the fountain's spout height, m. */
const RIM_R = 3.9;
const SPOUT_Y = 0.9;

/** A map surface as the fountains' plaza test reads it. */
export interface ParkSurface {
  kind: string;
  poly: readonly (readonly [number, number])[];
}

/** 1:1 `mapParkWater`'s fountains: one per plaza, standing in it (the top surface there), others left out. */
export function plazaFountains(surfaces: readonly ParkSurface[], fountains: readonly { x: number; z: number }[]): { x: number; z: number }[] {
  const out: { x: number; z: number; surface: number }[] = [];
  for (const f of fountains) {
    let top = -1;
    for (let k = surfaces.length - 1; k >= 0; k--) {
      if (insidePoly(surfaces[k].poly, f.x, f.z)) {
        top = k;
        break;
      }
    }
    if (top < 0 || surfaces[top].kind !== 'plaza' || out.some((q) => q.surface === top)) continue;
    out.push({ x: f.x, z: f.z, surface: top });
  }
  return out.map(({ x, z }) => ({ x, z }));
}

function insidePoly(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
}

export interface ParkWaterFrame {
  dt: number;
  time: number;
  night: number;
  rain: number;
  view: ViewRect;
  scale: number;
}

export class CurbsideParkWater {
  readonly fountains: readonly { x: number; z: number }[];
  readonly sprinklers: readonly SprinklerSpec[];
  private plumeDebt = 0;
  private rimDebt = 0;
  private sprinklerDebt = 0;
  private dt = 0;
  /** Drops so far (tests). */
  drops = 0;

  constructor(
    map: { seed: number; surfaces?: readonly ParkSurface[]; fountains?: readonly { x: number; z: number }[]; sprinklers?: readonly { x: number; z: number; heading?: number }[] },
    private readonly rand: () => number = Math.random,
  ) {
    this.fountains = plazaFountains(map.surfaces ?? [], map.fountains ?? []);
    this.sprinklers = mapSprinklers(map.seed, map.sprinklers ?? []);
  }

  update(f: ParkWaterFrame, fx: WorldFxSink | null): void {
    if (f.dt <= 0 || !fx) return;
    this.dt = f.dt;
    const rand = this.rand;
    this.plumeDebt += f.dt * PLUME * f.scale;
    this.rimDebt += f.dt * RIM * f.scale;
    const plume = Math.floor(this.plumeDebt);
    const rim = Math.floor(this.rimDebt);
    this.plumeDebt -= plume;
    this.rimDebt -= rim;
    for (const q of this.fountains) {
      if (!inView(f.view, q.x, q.z, 8)) continue;
      for (let k = 0; k < plume; k++) {
        const a = rand() * Math.PI * 2;
        const out = 0.3 + rand() * 0.7;
        this.drop(fx, q.x, SPOUT_Y, q.z, Math.cos(a) * out, 5.6 + rand() * 1.1, Math.sin(a) * out, f.night);
      }
      for (let j = 0; j < RIM_JETS; j++) {
        const a = (j / RIM_JETS) * Math.PI * 2 + 0.2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (let k = 0; k < rim; k++) {
          const v = 1.7 + rand() * 0.3;
          this.drop(fx, q.x + c * RIM_R, 0.5, q.z + s * RIM_R, -c * v, 3.4 + rand() * 0.4, -s * v, f.night);
        }
      }
    }
    // Sprinklers by day, while it's dry.
    if (f.night > 0.35 || f.rain > 0.1) return;
    this.sprinklerDebt += f.dt * SPRINKLER * f.scale;
    const n = Math.floor(this.sprinklerDebt);
    this.sprinklerDebt -= n;
    for (const s of this.sprinklers) {
      if (!inView(f.view, s.x, s.z, 6) || !sprinklerOn(s.phase, f.time)) continue;
      const a = sprinklerAngle(s.facing, s.phase, f.time);
      for (let k = 0; k < n; k++) {
        // A fan: spread a little across the jet and all along its throw.
        const aa = a + (rand() - 0.5) * 0.35;
        const v = 2.2 + rand() * 3;
        this.drop(fx, s.x, 0.15, s.z, Math.cos(aa) * v, 3.6 + rand() * 1.2, Math.sin(aa) * v, f.night);
      }
    }
  }

  /**
   * One drop on a ballistic flight back to the ground, started somewhere in the last frame of its flight, so a slow
   * frame still draws a stream, not a clump at the nozzle.
   */
  private drop(fx: WorldFxSink, x: number, y: number, z: number, vx: number, vy: number, vz: number, night: number): void {
    const life = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * y)) / GRAVITY;
    const a = this.rand() * Math.min(this.dt, life * 0.8);
    // White water by day; at night lit from the basin, cool cyan, adding light.
    fx.drop(x + vx * a, y + (vy - (GRAVITY * a) / 2) * a, z + vz * a, vx, vy - GRAVITY * a, vz, life - a, 0.86 - 0.3 * night, 0.93, 1, 0.55 * night, GRAVITY);
    this.drops++;
  }
}

// ---- Flyovers ------------------------------------------------------------------------------------------------------

/** The flyover over the player and its shadow uniform (`islandEnv.flyer`). */
export class CurbsideFlyovers {
  readonly flyovers: Flyovers;

  constructor(
    mapId: string,
    private readonly uniform: { value: THREE.Vector4 },
    rand: () => number = Math.random,
  ) {
    this.flyovers = new Flyovers(rand);
    // The original sends Northridge's water-bomber on 0.4 of its flyovers (`main.ts`, `WATER_BOMBERS`).
    this.flyovers.bombers = mapId === 'northridge' ? NORTHRIDGE_BOMBERS : 0;
  }

  update(dt: number, hour: number, x: number, z: number): void {
    this.flyovers.update(dt, hour, x, z);
    const s = this.flyovers.shadow;
    this.uniform.value.set(s.x, s.z, s.heading, s.code);
  }
}

/** Northridge's share of water-bomber flyovers. */
export const NORTHRIDGE_BOMBERS = 0.4;
