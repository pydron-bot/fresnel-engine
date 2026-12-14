/**
 * Street furniture a car knocks flying instead of stopping dead at — 1:1 port of Original Curbside's
 * `systems/knockables.ts`.
 *
 * Hydrants, bins, newspaper boxes, mailboxes, benches, parking meters, bike racks, café tables, shopping carts, the
 * road works' cones, barrels, barriers and signs, and the lived-in clutter. Each step every moving car's body is
 * checked against the few within reach (a bucket grid); one it touches is knocked (the car loses a little speed, more
 * for a bench) and reported, and it comes back `KNOCK_RESPAWN` s later once nobody's looking. Standing ones are solid
 * to people (`collidePed`), who only bump into them. Pure logic, no three.js: the game hides the prop and throws a
 * copy of it (`src/vfx/knockFx.ts`).
 *
 * Fresnel addition: `stepCar` / `advance` split `step` so a game that steps its cars in separate places (the
 * player, the police, woken traffic) can check each where it collides, before its walls, on one clock.
 */
import { bodyOf } from '../physics/vehicleContacts';
import type { VehicleState } from '../physics/arcadeVehicle';
import type { GroundRect } from './sunShadow';

/** An axis-aligned rectangle on the ground (the original's `Rect`). */
export type { GroundRect };

export interface KnockableItem {
  /** The caller's id for it (the renderer's handle). */
  id: number;
  kind: string;
  x: number;
  z: number;
  radius: number;
  /** Half-sizes of its box (benches, barriers): people and cars collide with this instead of the radius, m. */
  hx?: number;
  hz?: number;
}

/** A person as `collidePed` moves them (the original's `PedState`). */
export interface KnockPed {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** A person's radius (original `systems/physics.ts` PED_RADIUS), m. */
export const PED_RADIUS = 0.35;
/** Slower than this (m/s) a car just nudges things (and stops against nothing: they're not solid). */
export const KNOCK_SPEED = 3;
/** A knocked prop is back this long after, once out of view, s. */
export const KNOCK_RESPAWN = 60;
/** Share of a car's speed a knock costs it (others: `DEFAULT_KNOCK_DRAG`). */
export const KNOCK_DRAG: Readonly<Record<string, number>> = {
  bench: 0.12,
  bike_rack: 0.08,
  cafe_table: 0.05,
  mailbox: 0.06,
  newspaper_box: 0.05,
  hydrant: 0.05,
  parking_meter: 0.05,
  trash_bin: 0.04,
  recycling_bin: 0.04,
  work_barrier: 0.03,
  roadwork_sign: 0.03,
  traffic_barrel: 0.02,
  shopping_cart: 0.02,
  traffic_cone: 0.01,
  pallets: 0.06,
  lawn_chairs: 0.03,
  bicycle: 0.03,
  cardboard_boxes: 0.02,
  trash_bags: 0.02,
  potted_plant: 0.03,
  cooler: 0.02,
  lawn_flamingo: 0.01,
  stop_sign: 0.03,
  street_sign: 0.03,
  mailbox_post: 0.02,
  yard_sign: 0.01,
  garden_gnome: 0.01,
  bird_bath: 0.04,
  wishing_well: 0.1,
  tyres: 0.04,
  mattress: 0.03,
  milk_crates: 0.01,
  old_sofa: 0.08,
  old_fridge: 0.08,
};
/** A kind missing from `KNOCK_DRAG`. */
export const DEFAULT_KNOCK_DRAG = 0.04;
const CELL = 16;

/** Share of its speed a car keeps after knocking a `kind`. */
export function knockKeep(kind: string): number {
  return 1 - (KNOCK_DRAG[kind] ?? DEFAULT_KNOCK_DRAG);
}

export class Knockables {
  private items: KnockableItem[] = [];
  private knockedAt = new Float64Array(0);
  private readonly cells = new Map<number, number[]>();
  private readonly byId = new Map<number, number>();
  /** Sim time, s (stepped by step() / advance()). */
  private time = 0;

  constructor(items: readonly KnockableItem[]) {
    this.replace(items);
  }

  private replace(items: readonly KnockableItem[]): void {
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

  /** Sim time, s. */
  get now(): number {
    return this.time;
  }

  /** Is the item with this id lying knocked over? */
  isKnocked(id: number): boolean {
    const i = this.byId.get(id);
    return i !== undefined && this.knockedAt[i] >= 0;
  }

  /** The item with this id, or undefined. */
  item(id: number): KnockableItem | undefined {
    const i = this.byId.get(id);
    return i === undefined ? undefined : this.items[i];
  }

  /** How many are lying knocked over now. */
  get knockedCount(): number {
    let n = 0;
    for (let i = 0; i < this.knockedAt.length; i++) if (this.knockedAt[i] >= 0) n++;
    return n;
  }

  /**
   * One sim step: cars moving faster than KNOCK_SPEED knock what their body
   * touches; `onKnock(item, car)` hears about each (after the car is slowed).
   */
  step(cars: readonly VehicleState[], dt: number, onKnock: (item: KnockableItem, car: VehicleState) => void): void {
    this.advance(dt);
    for (const s of cars) this.stepCar(s, onKnock);
  }

  /** The sim clock only (pair with `stepCar` per car). */
  advance(dt: number): void {
    this.time += dt;
  }

  /** `step`'s check for one car, at the clock's current time. Allocates nothing. */
  stepCar(s: VehicleState, onKnock: (item: KnockableItem, car: VehicleState) => void): void {
    const now = this.time;
    if (s.y > 0.6) return;
    const v2 = s.vx * s.vx + s.vz * s.vz;
    if (v2 < KNOCK_SPEED * KNOCK_SPEED) return;
    const body = bodyOf(s);
    const cx0 = Math.floor((s.x - body.reach - 1) / CELL);
    const cz0 = Math.floor((s.z - body.reach - 1) / CELL);
    const cx1 = Math.floor((s.x + body.reach + 1) / CELL);
    const cz1 = Math.floor((s.z + body.reach + 1) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (this.knockedAt[i] >= 0) continue;
          if (this.touches(s, this.items[i], body.radius)) {
            this.knockedAt[i] = now;
            const keep = knockKeep(this.items[i].kind);
            s.vx *= keep;
            s.vz *= keep;
            onKnock(this.items[i], s);
          }
        }
      }
    }
  }

  /** The standing `kind` nearest (x, z) within `range` m, passing over any `skip` says no to, or null (a scene bursting a hydrant). */
  nearest(kind: string, x: number, z: number, range: number, skip?: (x: number, z: number) => boolean): KnockableItem | null {
    let best: KnockableItem | null = null;
    let bestD = range * range;
    for (let i = 0; i < this.items.length; i++) {
      const k = this.items[i];
      if (k.kind !== kind || this.knockedAt[i] >= 0) continue;
      const d = (k.x - x) ** 2 + (k.z - z) ** 2;
      if (d < bestD && !skip?.(k.x, k.z)) {
        bestD = d;
        best = k;
      }
    }
    return best;
  }

  /** Knock `item` over without a car (it comes back as usual). False if it's already down. */
  knock(item: KnockableItem): boolean {
    const i = this.byId.get(item.id);
    if (i === undefined || this.knockedAt[i] >= 0) return false;
    this.knockedAt[i] = this.time;
    return true;
  }

  /**
   * Keep a person out of the standing furniture around them (a bench by its
   * box, the rest by their radius): pushed clear, with their speed into it
   * removed. People don't knock things over. Allocates nothing.
   */
  collidePed(p: KnockPed, radius = PED_RADIUS): void {
    const cx0 = Math.floor((p.x - radius - 1) / CELL);
    const cz0 = Math.floor((p.z - radius - 1) / CELL);
    const cx1 = Math.floor((p.x + radius + 1) / CELL);
    const cz1 = Math.floor((p.z + radius + 1) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const list = this.cells.get(cellKey(cx, cz));
        if (!list) continue;
        for (let j = 0; j < list.length; j++) {
          const i = list[j];
          if (this.knockedAt[i] >= 0) continue;
          const k = this.items[i];
          let nx: number;
          let nz: number;
          let depth: number;
          if (k.hx !== undefined && k.hz !== undefined) {
            const dx = p.x - Math.max(k.x - k.hx, Math.min(p.x, k.x + k.hx));
            const dz = p.z - Math.max(k.z - k.hz, Math.min(p.z, k.z + k.hz));
            const d2 = dx * dx + dz * dz;
            if (d2 >= radius * radius) continue;
            if (d2 > 1e-12) {
              const d = Math.sqrt(d2);
              nx = dx / d;
              nz = dz / d;
              depth = radius - d;
            } else {
              // Centre inside the box: out through the nearer side.
              const ox = k.hx - Math.abs(p.x - k.x);
              const oz = k.hz - Math.abs(p.z - k.z);
              nx = ox < oz ? (p.x < k.x ? -1 : 1) : 0;
              nz = ox < oz ? 0 : p.z < k.z ? -1 : 1;
              depth = Math.min(ox, oz) + radius;
            }
          } else {
            const dx = p.x - k.x;
            const dz = p.z - k.z;
            const reach = radius + k.radius;
            const d2 = dx * dx + dz * dz;
            if (d2 >= reach * reach) continue;
            const d = Math.sqrt(d2);
            nx = d > 1e-6 ? dx / d : 1;
            nz = d > 1e-6 ? dz / d : 0;
            depth = reach - d;
          }
          p.x += nx * depth;
          p.z += nz * depth;
          const vn = p.vx * nx + p.vz * nz;
          if (vn < 0) {
            p.vx -= vn * nx;
            p.vz -= vn * nz;
          }
        }
      }
    }
  }

  /**
   * Put back what was knocked over more than KNOCK_RESPAWN ago and is out of
   * `view` (grown by a margin), calling `onRestore` for each.
   */
  restore(view: GroundRect, onRestore: (item: KnockableItem) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      const t = this.knockedAt[i];
      if (t < 0 || this.time - t < KNOCK_RESPAWN) continue;
      const k = this.items[i];
      if (k.x > view.minX - 8 && k.x < view.maxX + 8 && k.z > view.minZ - 8 && k.z < view.maxZ + 8) continue;
      this.knockedAt[i] = -1;
      onRestore(k);
    }
  }

  /** Everything back up (a fresh run). */
  reset(onRestore: (item: KnockableItem) => void): void {
    for (let i = 0; i < this.items.length; i++) {
      if (this.knockedAt[i] < 0) continue;
      this.knockedAt[i] = -1;
      onRestore(this.items[i]);
    }
  }

  /** Does a body circle touch it: its box if it has one (a bench, a work barrier beside a lane), else its radius? */
  private touches(s: VehicleState, k: KnockableItem, radius: number): boolean {
    const reach = radius + k.radius;
    const body = bodyOf(s);
    if (Math.abs(s.x - k.x) > body.reach + k.radius || Math.abs(s.z - k.z) > body.reach + k.radius) return false;
    const offsets = body.offsets;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    const box = k.hx !== undefined && k.hz !== undefined;
    for (let j = 0; j < offsets.length; j++) {
      const cx = s.x + fx * offsets[j];
      const cz = s.z + fz * offsets[j];
      if (box) {
        const dx = cx - Math.max(k.x - k.hx!, Math.min(cx, k.x + k.hx!));
        const dz = cz - Math.max(k.z - k.hz!, Math.min(cz, k.z + k.hz!));
        if (dx * dx + dz * dz < radius * radius) return true;
        continue;
      }
      const dx = cx - k.x;
      const dz = cz - k.z;
      if (dx * dx + dz * dz < reach * reach) return true;
    }
    return false;
  }
}

function cellKey(cx: number, cz: number): number {
  return ((cx + 32768) << 16) | (cz + 32768);
}
