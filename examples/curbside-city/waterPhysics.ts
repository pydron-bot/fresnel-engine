/**
 * `examples/curbside-city/waterPhysics.ts` — 1:1 port of original Curbside's `src/systems/water.ts`:
 * swimming/wading in the sea and cars sinking with automatic driver bail-out.
 */

export interface WaterPedSpec {
  readonly walkSpeed: number;
  readonly runSpeed: number;
  readonly accel: number;
  readonly turnRate: number;
}

/** Swimming: slower than walking, sluggish to start and turn. */
export const SWIM: WaterPedSpec = { walkSpeed: 2, runSpeed: 3.2, accel: 5, turnRate: 6 };
/** A swimmer's body sits this far down: the sea's surface (y = 0) hides the rest, m. */
export const SWIM_DEPTH = 1.2;
/** Wading in, the body goes down this much per metre past the waterline, to SWIM_DEPTH, m/m. */
const WADE_SLOPE = 0.5;
/** Wading past the waterline up to WADE_OUT m (waist-deep); further out you swim. */
export const WADE_OUT = 2;
export const WADE: WaterPedSpec = { walkSpeed: 1.8, runSpeed: 3.8, accel: 12, turnRate: 10 };

export interface WaterQuery {
  wet(x: number, z: number, y?: number): boolean;
  shore(x: number, z: number): number;
  deck?(x: number, z: number): boolean;
}

/** Swimming at (x, z) on floor `floor` (up on a bridge you're dry), not just wading. */
export function swimsAt(w: WaterQuery, x: number, z: number, floor = 0): boolean {
  return w.wet(x, z, floor) && w.shore(x, z) < -WADE_OUT;
}

/** Wading at (x, z) on floor `floor`: in the water, but shallow enough to stand. */
export function wadesAt(w: WaterQuery, x: number, z: number, floor = 0): boolean {
  return w.wet(x, z, floor) && !swimsAt(w, x, z, floor);
}

/** Where someone's feet are drawn at (x, z), m: bridge floor, pier deck, down in the sea, else 0. */
export function standHeight(w: WaterQuery, deckTop: number, x: number, z: number, floor = 0): number {
  if (floor > 0) return floor;
  if (w.deck?.(x, z)) return deckTop;
  if (!w.wet(x, z)) return 0;
  return -Math.min(SWIM_DEPTH, Math.max(0.15, -w.shore(x, z) * WADE_SLOPE));
}

/** A car's time from hitting deep water to gone, s. */
export const SINK_SECONDS = 5;
/** How deep it's drawn by then, m. */
export const SINK_DEPTH = 2.4;
/** The driver bails out this long after the car hits deep water, s. */
export const BAIL_AFTER = 0.6;
/** Water drag rate (velocity * exp(-WATER_DRAG * dt)). */
export const WATER_DRAG = 2.2;

export interface SinkSim {
  x: number;
  z: number;
  y: number;
  vx: number;
  vz: number;
  yawRate: number;
  airborne: boolean;
  floor?: number;
}

export interface WetQuery {
  wet(x: number, z: number, y?: number): boolean;
}

export interface SinkHooks<V> {
  splash(v: V): void;
  bail(v: V): void;
  gone(v: V): void;
}

export class Sinking<V extends { sim: SinkSim }> {
  private readonly time = new Map<V, number>();

  constructor(private readonly water: WetQuery) {}

  sinking(v: V): boolean {
    return this.time.has(v);
  }

  depth(v: V): number {
    const t = this.time.get(v);
    if (t === undefined) return 0;
    const k = Math.min(1, t / SINK_SECONDS);
    return SINK_DEPTH * k * k;
  }

  step(vehicles: readonly V[], dt: number, hooks: SinkHooks<V>): void {
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      const s = v.sim;
      let t = this.time.get(v);
      if (t !== undefined && !this.water.wet(s.x, s.z, s.floor)) {
        this.time.delete(v);
        t = undefined;
      }
      if (t === undefined) {
        if (s.airborne || s.y > 0.05 || !this.water.wet(s.x, s.z, s.floor)) continue;
        t = 0;
        hooks.splash(v);
      }
      const before = t;
      t += dt;
      this.time.set(v, t);
      const drag = Math.exp(-WATER_DRAG * dt);
      s.vx *= drag;
      s.vz *= drag;
      s.yawRate *= drag;
      if (before < BAIL_AFTER && t >= BAIL_AFTER) hooks.bail(v);
      if (t >= SINK_SECONDS) {
        this.time.delete(v);
        hooks.gone(v);
      }
    }
  }

  forget(v: V): void {
    this.time.delete(v);
  }

  reset(): void {
    this.time.clear();
  }
}
