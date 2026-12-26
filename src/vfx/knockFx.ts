/**
 * What a car hitting street furniture looks like — 1:1 port of Original Curbside's `render/knockFx.ts`.
 *
 * The prop (hidden where it stood) flies off as a copy of its model, tumbling and bouncing (`GRAVITY` 22, 0.3
 * rebound), then shrinks away over the last 20% of its `FLY_LIFE` 2.6 s; a hydrant leaves a column of water gushing
 * from its stump for `SPRAY_SECONDS` 14 s at `SPRAY_RATE` 28 puffs a second, tapering over the last 3 s; a little
 * dust and a few sparks off metal. The copies are dynamic instances in the props' own instanced batches (no extra
 * draw call); the rest goes through the shared particles.
 */
import * as THREE from 'three/webgpu';
import type { GroundRect } from '../world/knockables';
import type { StreetEffects } from './streetEffects';

/** The props' batches as the knocked-over copies need them (`PropInstancer` implements it). */
export interface KnockProps {
  /** Hide the standing prop with this id (a knock) / show it again (put back). */
  knock(id: number): void;
  restore(id: number): void;
  /** One extra instance of `kind` this frame (between the batches' `beginDynamic` and `endDynamic`). */
  addMatrix(kind: string, m: THREE.Matrix4): void;
}

/** Flying props at once (the oldest is dropped past this). */
export const MAX_FLYERS = 24;
export const FLY_LIFE = 2.6;
export const FLY_GRAVITY = 22;
/** A burst hydrant gushes this long, s, emitting this many puffs a second. */
export const SPRAY_SECONDS = 14;
export const SPRAY_RATE = 28;
export const MAX_SPRAYS = 6;
/** Light things fly further. */
export const LIGHT_KINDS: ReadonlySet<string> = new Set(['traffic_cone', 'trash_bin', 'newspaper_box', 'recycling_bin', 'traffic_barrel', 'roadwork_sign', 'shopping_cart']);
/** Plastic and wood: no sparks. */
export const NO_SPARKS: ReadonlySet<string> = new Set(['traffic_cone', 'bench', 'traffic_barrel', 'work_barrier', 'recycling_bin', 'cafe_table']);
/** The geyser's water: cool white (linear). */
const WATER = { r: 0.78, g: 0.88, b: 1.0 };

export interface Flyer {
  kind: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  age: number;
}

export interface Spray {
  x: number;
  z: number;
  left: number;
  debt: number;
}

/**
 * One step of a flying copy (the original's per-frame integration): ballistic under FLY_GRAVITY, a hard landing
 * rebounds 0.3 and halves its tumble, the ground drags it (e^−5dt), and lying still it settles on its side.
 * False once it's past FLY_LIFE (gone).
 */
export function stepFlyer(f: Flyer, dt: number): boolean {
  f.age += dt;
  if (f.age >= FLY_LIFE) return false;
  f.vy -= FLY_GRAVITY * dt;
  f.x += f.vx * dt;
  f.y += f.vy * dt;
  f.z += f.vz * dt;
  if (f.y < 0) {
    f.y = 0;
    if (f.vy < -2) {
      f.vy = -f.vy * 0.3;
      f.wx *= 0.5;
      f.wz *= 0.5;
    } else f.vy = 0;
    const drag = Math.exp(-5 * dt);
    f.vx *= drag;
    f.vz *= drag;
  }
  // Tumbling in the air; on the ground it settles on its side.
  f.rx += f.wx * dt;
  f.ry += f.wy * dt;
  f.rz += f.wz * dt;
  if (f.y === 0 && f.vy === 0) {
    f.rx += (Math.PI / 2 - f.rx) * Math.min(1, dt * 8);
    f.wx *= Math.exp(-6 * dt);
    f.wz *= Math.exp(-6 * dt);
  }
  return true;
}

/** A flyer's scale at its age: whole until 80% of FLY_LIFE, then shrinking to nothing. */
export function flyerScale(age: number): number {
  const t = age / FLY_LIFE;
  return t > 0.8 ? (1 - t) / 0.2 : 1;
}

/** A geyser's strength `left` s before it stops: 1, tapering over the last 3 s. */
export function sprayStrength(left: number): number {
  return Math.min(1, left / 3);
}

export class KnockFx {
  readonly flyers: Flyer[] = [];
  readonly sprays: Spray[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(
    private readonly props: KnockProps,
    private readonly effects: StreetEffects,
    /** Math.random, or a seeded stream (tests). */
    private readonly rand: () => number = Math.random,
  ) {}

  /**
   * `kind` with this prop id at (x, z) was hit by a car moving at (vx, vz): hidden, and a copy flies. Not `whole`: it broke
   * into pieces that something else draws, and only the dust and sparks are made here.
   */
  hit(id: number, kind: string, x: number, z: number, vx: number, vz: number, whole = true): void {
    this.props.knock(id);
    const rand = this.rand;
    const sp = Math.hypot(vx, vz);
    if (whole && this.flyers.length >= MAX_FLYERS) this.flyers.shift();
    const light = LIGHT_KINDS.has(kind);
    const k = light ? 0.95 : 0.7;
    const a = (rand() - 0.5) * 0.9;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    if (whole) this.flyers.push({
      kind,
      x,
      y: 0,
      z,
      vx: (vx * c - vz * sn) * k,
      vy: 3 + Math.min(7, sp * 0.25) + rand() * 2,
      vz: (vx * sn + vz * c) * k,
      rx: 0,
      ry: rand() * 6.3,
      rz: 0,
      wx: (rand() - 0.5) * 14,
      wy: (rand() - 0.5) * 8,
      wz: (rand() - 0.5) * 14,
      age: 0,
    });
    this.effects.dustRing(x, z, 6, 0.4, 2.5);
    if (!NO_SPARKS.has(kind)) this.effects.sparks(x, 0.6, z, 6, 3, 8, vx / (sp || 1), vz / (sp || 1));
    if (kind === 'hydrant') {
      if (this.sprays.length >= MAX_SPRAYS) this.sprays.shift();
      this.sprays.push({ x, z, left: SPRAY_SECONDS, debt: 0 });
    }
  }

  /** Everything gone (a fresh run). */
  clear(): void {
    this.flyers.length = 0;
    this.sprays.length = 0;
  }

  /** Per frame, between the props' beginDynamic() and endDynamic(): fly the copies, gush the hydrants. */
  update(dt: number, view: GroundRect, groundAt?: (x: number, z: number) => number): void {
    dt = Math.min(0.1, Math.max(0, dt));
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      if (!stepFlyer(f, dt)) {
        this.flyers.splice(i, 1);
        continue;
      }
      if (f.x < view.minX - 10 || f.x > view.maxX + 10 || f.z < view.minZ - 10 || f.z > view.maxZ + 10) continue;
      const shrink = flyerScale(f.age);
      this.q.setFromEuler(this.e.set(f.rx, f.ry, f.rz));
      const gy = groundAt ? groundAt(f.x, f.z) : 0;
      this.m.compose(this.p.set(f.x, gy + f.y + 0.3, f.z), this.q, this.s.set(shrink, shrink, shrink));
      this.props.addMatrix(f.kind, this.m);
    }
    const rand = this.rand;
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const s = this.sprays[i];
      s.left -= dt;
      if (s.left <= 0) {
        this.sprays.splice(i, 1);
        continue;
      }
      if (s.x < view.minX - 6 || s.x > view.maxX + 6 || s.z < view.minZ - 6 || s.z > view.maxZ + 6) continue;
      const strength = sprayStrength(s.left);
      s.debt += dt * SPRAY_RATE * strength;
      while (s.debt >= 1) {
        s.debt -= 1;
        const a = rand() * Math.PI * 2;
        const out = 0.4 + rand() * 0.8;
        // Water, not dust: cool white.
        this.effects.puff(s.x, 0.5, s.z, 0.9, 0.25, 1.1 + rand() * 0.6, 0.55, Math.cos(a) * out, 6 + rand() * 4 * strength, Math.sin(a) * out, 0.9 + rand() * 0.4, WATER);
      }
    }
  }
}
