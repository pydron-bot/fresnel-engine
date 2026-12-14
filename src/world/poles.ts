/**
 * Thin poles a car can knock down — 1:1 port of Original Curbside's `systems/poles.ts`.
 *
 * Street lamps (every map) and traffic-light poles. Unlike the knockables they're solid: slower than the pole's speed
 * a car bumps off it as off a wall (its box is in the collision grid); faster, the pole snaps at its base, its box
 * leaves the grid, the car loses some speed and takes a little damage, and the pole topples the way it was hit and
 * lies there. It's back KNOCK_RESPAWN later once out of view, or on a fresh run, as the knockables. Pure logic, no
 * three.js: the game hides the prop and draws the fall, and puts the light out (`src/vfx/poleFx.ts`).
 *
 * Fresnel addition: `stepCar` / `advance` split `step` (see `knockables.ts`).
 */
import { bodyOf } from '../physics/vehicleContacts';
import type { VehicleState } from '../physics/arcadeVehicle';
import { impactDamage } from '../physics/vehicleDamage';
import { KNOCK_RESPAWN, type GroundRect } from './knockables';

export interface PoleItem {
  /** The street prop's index (the renderer's handle). */
  id: number;
  kind: string;
  /** The foot of the pole. */
  x: number;
  z: number;
  /** Its facing (a lamp's arm points this way: (sin, cos)). */
  heading: number;
  /** Its box in the collision grid (taken out while it lies). */
  rect: GroundRect;
}

/** The collision grid, as far as the poles need it (the original's StaticGrid). */
export interface PoleGrid {
  add(r: GroundRect): void;
  remove(r: GroundRect): void;
}

/** A circle-vs-box contact: the normal points out of the box toward the circle (original `world/collision.ts`). */
export interface PoleContact {
  nx: number;
  nz: number;
  depth: number;
}

/** Closing speed (m/s) that snaps one; slower, the car just bumps off it. */
export const POLE_SPEED: Readonly<Record<string, number>> = {
  streetlamp: 9,
  traffic_light: 11,
};
/** Share of a car's speed snapping one costs it. */
export const POLE_DRAG: Readonly<Record<string, number>> = {
  streetlamp: 0.25,
  traffic_light: 0.35,
};
/** A pole gives: this share of a wall's damage at the same speed. */
export const POLE_HURT = 0.3;
/** Seconds from the snap to the pole hitting the ground. */
export const TOPPLE_TIME = 0.75;
/** Lying, tipped this far from upright (a touch short of flat: it rests on its head). */
export const TOPPLE_REST = Math.PI / 2 - 0.05;
/** The bounce on landing (radians up off the ground) and how long it rings, s. */
export const POLE_BOUNCE = 0.09;
export const POLE_BOUNCE_TIME = 0.5;
/** How much the hit's direction (the car's travel) outweighs the push off the contact. */
export const ALONG_TRAVEL = 0.75;
/** A lying pole reaches this far from its foot: the view must be clear of it before it's put back, m. */
export const LYING_REACH = 7;
/** A lamp post's box half-size (original `world/lowKey.ts` POST_HALF), m. */
export const POST_HALF = 0.3;
const CELL = 16;

/** The poles' kinds. */
export const POLE_KINDS: ReadonlySet<string> = new Set(Object.keys(POLE_SPEED));

/** Does a hit closing at `closing` m/s snap a pole of `kind`? */
export function knocksOver(kind: string, closing: number): boolean {
  return closing >= (POLE_SPEED[kind] ?? Infinity);
}

/** Share of its speed a car keeps after snapping one. */
export function poleKeep(kind: string): number {
  return 1 - (POLE_DRAG[kind] ?? 0.25);
}

/** A car's damage from snapping a pole at `closing` m/s (before the player's crash share). */
export function poleDamage(closing: number): number {
  return impactDamage(closing) * POLE_HURT;
}

/**
 * The way a pole falls: mostly the way the car was going (vx, vz), partly
 * along the push off the contact (nx, nz, from the car into the pole), as a
 * unit vector into `out`.
 */
export function toppleDir(vx: number, vz: number, nx: number, nz: number, out: { x: number; z: number }): { x: number; z: number } {
  const sp = Math.hypot(vx, vz);
  let x = (sp > 1e-6 ? vx / sp : 0) * ALONG_TRAVEL + nx * (1 - ALONG_TRAVEL);
  let z = (sp > 1e-6 ? vz / sp : 0) * ALONG_TRAVEL + nz * (1 - ALONG_TRAVEL);
  const d = Math.hypot(x, z);
  if (d < 1e-6) {
    x = 0;
    z = 1;
  } else {
    x /= d;
    z /= d;
  }
  out.x = x;
  out.z = z;
  return out;
}

/**
 * How far a pole is tipped from upright `t` s after it snapped, radians:
 * slow to start and quickening (falling), on the ground at TOPPLE_TIME, a
 * little bounce, then lying at TOPPLE_REST.
 */
export function toppleAngle(t: number): number {
  if (t <= 0) return 0;
  if (t < TOPPLE_TIME) {
    const u = t / TOPPLE_TIME;
    return TOPPLE_REST * u * u;
  }
  const b = t - TOPPLE_TIME;
  if (b >= POLE_BOUNCE_TIME) return TOPPLE_REST;
  return TOPPLE_REST - POLE_BOUNCE * Math.abs(Math.sin((b / POLE_BOUNCE_TIME) * Math.PI * 2)) * (1 - b / POLE_BOUNCE_TIME);
}

/** A circle against an axis-aligned box (original `circleVsRectInto`): false when apart. */
export function circleVsRectInto(x: number, z: number, r: number, b: GroundRect, out: PoleContact): boolean {
  const px = Math.max(b.minX, Math.min(x, b.maxX));
  const pz = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - px;
  const dz = z - pz;
  const d2 = dx * dx + dz * dz;
  if (d2 > 0) {
    if (d2 >= r * r) return false;
    const d = Math.sqrt(d2);
    return setContact(out, dx / d, dz / d, r - d);
  }
  // Centre is inside the box: push out through the nearest face.
  const left = x - b.minX;
  const right = b.maxX - x;
  const top = z - b.minZ;
  const bottom = b.maxZ - z;
  const m = Math.min(left, right, top, bottom);
  if (m === left) return setContact(out, -1, 0, left + r);
  if (m === right) return setContact(out, 1, 0, right + r);
  if (m === top) return setContact(out, 0, -1, top + r);
  return setContact(out, 0, 1, bottom + r);
}

function setContact(out: PoleContact, nx: number, nz: number, depth: number): true {
  out.nx = nx;
  out.nz = nz;
  out.depth = depth;
  return true;
}

export type PoleKnockHandler = (item: PoleItem, car: VehicleState, dirX: number, dirZ: number, closing: number) => void;

export class Poles {
  private items: PoleItem[] = [];
  private knockedAt = new Float64Array(0);
  private readonly cells = new Map<number, number[]>();
  private readonly byId = new Map<number, number>();
  /** Sim time, s (stepped by step() / advance()). */
  private time = 0;
  private readonly contact: PoleContact = { nx: 0, nz: 0, depth: 0 };
  private readonly dir = { x: 0, z: 0 };
  /** The slowest any of them snaps at (cars slower than this are skipped outright). */
  private readonly slowest = Math.min(...Object.values(POLE_SPEED));

  constructor(
    items: readonly PoleItem[],
    private readonly grid: PoleGrid,
  ) {
    this.replace(items);
  }

  private replace(items: readonly PoleItem[]): void {
    this.cells.clear();
    this.byId.clear();
    this.items = items.slice();
    this.knockedAt = new Float64Array(this.items.length).fill(-1);
    this.items.forEach((k, i) => {
      this.byId.set(k.id, i);
      const key = cellKey(Math.floor(k.x / CELL), Math.floor(k.z / CELL));
      let list = this.cells.get(key);
      if (!list) this.cells.set(key, (list = []));
      list.push(i);
    });
  }

  get count(): number {
    return this.items.length;
  }

  /** How many are lying knocked down now. */
  get knockedCount(): number {
    let n = 0;
    for (let i = 0; i < this.knockedAt.length; i++) if (this.knockedAt[i] >= 0) n++;
    return n;
  }

  /** Is the pole with this id lying knocked down? */
  isKnocked(id: number): boolean {
    const i = this.byId.get(id);
    return i !== undefined && this.knockedAt[i] >= 0;
  }

  /** The standing pole nearest (x, z) within `range` m, of `kind` if given, or null (tests, the TEST tools). */
  nearest(x: number, z: number, range: number, kind?: string): PoleItem | null {
    let best: PoleItem | null = null;
    let bestD = range * range;
    for (let i = 0; i < this.items.length; i++) {
      const k = this.items[i];
      if ((kind && k.kind !== kind) || this.knockedAt[i] >= 0) continue;
      const d = (k.x - x) ** 2 + (k.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  /**
   * One sim step, before the static collision: a car whose body is into a
   * pole, closing on it faster than the pole's speed, snaps it (its box
   * leaves the grid, so the collision lets the car through, slowed).
   * `onKnock(item, car, dirX, dirZ, closing)` hears about each, after the
   * car is slowed; (dirX, dirZ) is the way it falls. `canKnock` can rule a
   * car out (a bike bounces off). Allocates nothing.
   */
  step(cars: readonly VehicleState[], dt: number, onKnock: PoleKnockHandler, canKnock?: (car: VehicleState) => boolean): void {
    this.advance(dt);
    for (const s of cars) this.stepCar(s, onKnock, canKnock);
  }

  /** The sim clock only (pair with `stepCar` per car). */
  advance(dt: number): void {
    this.time += dt;
  }

  /** `step`'s check for one car, at the clock's current time. Allocates nothing. */
  stepCar(s: VehicleState, onKnock: PoleKnockHandler, canKnock?: (car: VehicleState) => boolean): void {
    const now = this.time;
    const c = this.contact;
    const v2 = s.vx * s.vx + s.vz * s.vz;
    if (v2 < this.slowest * this.slowest) return;
    const body = bodyOf(s);
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const cx0 = Math.floor((s.x - body.reach - 1) / CELL);
    const cz0 = Math.floor((s.z - body.reach - 1) / CELL);
    const cx1 = Math.floor((s.x + body.reach + 1) / CELL);
    const cz1 = Math.floor((s.z + body.reach + 1) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const i = list[j];
          if (this.knockedAt[i] >= 0) continue;
          const k = this.items[i];
          for (let o = 0; o < body.offsets.length; o++) {
            if (!circleVsRectInto(s.x + fx * body.offsets[o], s.z + fz * body.offsets[o], body.radius, k.rect, c)) continue;
            // The contact's normal points out of the pole, toward the car.
            const closing = -(s.vx * c.nx + s.vz * c.nz);
            if (!knocksOver(k.kind, closing) || (canKnock && !canKnock(s))) break;
            this.knockedAt[i] = now;
            this.grid.remove(k.rect);
            toppleDir(s.vx, s.vz, -c.nx, -c.nz, this.dir);
            const keep = poleKeep(k.kind);
            s.vx *= keep;
            s.vz *= keep;
            onKnock(k, s, this.dir.x, this.dir.z, closing);
            break;
          }
        }
      }
    }
  }

  /** Knock `item` down without a car (the TEST tools). False if it's already down. */
  knock(item: PoleItem): boolean {
    const i = this.byId.get(item.id);
    if (i === undefined || this.knockedAt[i] >= 0) return false;
    this.knockedAt[i] = this.time;
    this.grid.remove(item.rect);
    return true;
  }

  /**
   * Stand back up what was knocked down more than KNOCK_RESPAWN ago and is
   * out of `view` (grown by what a lying pole reaches), its box back in the
   * grid, calling `onRestore` for each.
   */
  restore(view: GroundRect, onRestore: (item: PoleItem) => void): void {
    const m = 8 + LYING_REACH;
    for (let i = 0; i < this.items.length; i++) {
      const t = this.knockedAt[i];
      if (t < 0 || this.time - t < KNOCK_RESPAWN) continue;
      const k = this.items[i];
      if (k.x > view.minX - m && k.x < view.maxX + m && k.z > view.minZ - m && k.z < view.maxZ + m) continue;
      this.stand(i);
      onRestore(k);
    }
  }

  /** Everything back up (a fresh run). */
  reset(onRestore: (item: PoleItem) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      if (this.knockedAt[i] < 0) continue;
      this.stand(i);
      onRestore(this.items[i]);
    }
  }

  private stand(i: number): void {
    this.knockedAt[i] = -1;
    this.grid.add(this.items[i].rect);
  }
}

function cellKey(cx: number, cz: number): number {
  return ((cx + 32768) << 16) | (cz + 32768);
}
