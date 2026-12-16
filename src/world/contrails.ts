/**
 * Contrails (6.19): airliners crossing the sky at cruise height, each laying a condensation trail that forms a few
 * hundred metres behind the engines, then ages: it spreads (turbulent mixing, ~√age), drifts with the high-altitude
 * wind, thins and fades. How long it lasts is the air's humidity at that height (ice supersaturation): in dry air a
 * short trail that is gone in seconds; in ice-supersaturated air a persistent one that spreads to kilometres wide
 * and lasts the better part of an hour (and turns into cirrus). Pure simulation, no three.js; `sky/contrails.ts`
 * draws it.
 *
 * Positions are world metres (+x east, +y up, −z north), the y the height above the ground (sea level) the camera
 * stands on; `cameraPos` only decides where aircraft appear and how far away a point is.
 */
import { mulberry32 } from './meteors';

export interface ContrailOptions {
  /** Aircraft crossing the sky per hour (default 0: none until a game asks; busy skies near hubs: 30–60). */
  traffic?: number;
  /** Ice supersaturation at cruise height, 0 (dry: trails gone in seconds) … 1 (persistent, spreading). Default 0.5. */
  humidity?: number;
  /** High-altitude wind, m/s along x and z (default 18 m/s toward the east-north-east). */
  wind?: [number, number];
  /** Seed for traffic (default random). */
  seed?: number;
}

/** One aircraft and the trail behind it. */
export interface Contrail {
  /** Aircraft position (m) and velocity (m/s); it keeps flying straight. */
  x: number; y: number; z: number;
  vx: number; vz: number;
  /** Still flying inside the sky's range (else it has gone and only its trail remains). */
  flying: boolean;
  /** Seconds the aircraft has flown, and since its last trail point. */
  age: number;
  sinceEmit: number;
  /** Trail points (oldest first): emission position, the wind drift then, and the time, `STRIDE` floats each. */
  pts: Float64Array;
  count: number;
  /** A per-aircraft random number (raggedness pattern, strobe phase). */
  seed: number;
  /** Engines: 2 or 4 (the young trail shows that many lines before they merge). */
  engines: number;
  /** Bumped whenever `pts` changes (a renderer re-uploads the trail then). */
  version: number;
}

/** Floats per trail point: x, y, z, drift x, drift z, time. */
export const STRIDE = 6;
/** Points kept per trail (one every {@link EMIT_INTERVAL} s: ~25 minutes). */
export const MAX_POINTS = 384;
export const EMIT_INTERVAL = 4;
/** Aircraft (and trails) at most: an airliner takes ~25 min to cross the sky, so ~70 an hour fill it. */
export const MAX_CONTRAILS = 32;
/** Aircraft appear and leave this far from the camera, m (a 10 km-high airliner sits ~3° up at 180 km). */
export const SKY_RANGE = 180000;
const EARTH_R = 6371000;

/** Width (m) of a trail `age` seconds old, for `humidity` 0..1. */
export function contrailWidth(age: number, humidity: number): number {
  const h = Math.max(0, Math.min(1, humidity));
  // ~40 m wide at the wingtips' vortices; persistent ones spread to ~1–2 km within the hour.
  return 40 + Math.sqrt(Math.max(0, age)) * (4 + 26 * h * h);
}

/** Lifetime scale (s) of a trail for `humidity`: seconds in dry air, ~40 minutes when supersaturated. */
export function contrailLifetime(humidity: number): number {
  const h = Math.max(0, Math.min(1, humidity));
  return 5 + 2400 * Math.pow(h, 2.2);
}

/**
 * Opacity of a trail point `age` s old (0..1): zero right behind the engines (the exhaust takes ~0.5 s to cool and
 * freeze), dense once formed, then thinning as it spreads and sublimates.
 */
export function contrailOpacity(age: number, humidity: number): number {
  if (age < 0) return 0;
  const form = Math.min(1, Math.max(0, (age - 0.4) / 1.6));
  const life = contrailLifetime(humidity);
  const spread = Math.sqrt(contrailWidth(0, humidity) / contrailWidth(age, humidity));
  return 0.85 * form * Math.exp(-age / life) * (0.6 + 0.4 * spread);
}

/** Apparent height of a point at `height` m seen `dist` m away over a curved Earth. */
export function curvatureDrop(dist: number): number {
  return (dist * dist) / (2 * EARTH_R);
}

export class ContrailSim {
  traffic: number;
  humidity: number;
  readonly wind: [number, number];
  readonly trails: Contrail[] = [];
  /** Accumulated wind drift, m (every point keeps the drift at its birth; it has moved by the difference since). */
  readonly drift: [number, number] = [0, 0];
  /** Simulation clock, s. */
  time = 0;
  private readonly rnd: () => number;

  constructor(opts: ContrailOptions = {}) {
    this.traffic = opts.traffic ?? 0;
    this.humidity = opts.humidity ?? 0.5;
    this.wind = opts.wind ? [opts.wind[0], opts.wind[1]] : [15, -10];
    this.rnd = mulberry32(opts.seed ?? Math.floor(Math.random() * 2 ** 31));
  }

  /**
   * Send an aircraft across. `offset`: how far from the camera its track passes (m, default random 3–113 km, nearer more often; its sign
   * picks the side: positive to the right of the direction of flight, negative to the left);
   * `heading`: degrees clockwise from north (default random); `altitude` m (default 9–12 km); `along`: where it
   * starts on its track (−1 entering the sky … 0 overhead-ish, default −1). Returns null when the sky is full.
   */
  addAircraft(cameraPos: { x: number; z: number }, opts: { offset?: number; heading?: number; altitude?: number; along?: number; speed?: number } = {}): Contrail | null {
    if (this.trails.length >= MAX_CONTRAILS) {
      // Make room: the faintest gone aircraft's trail goes first.
      const gone = this.trails.findIndex((t) => !t.flying);
      if (gone < 0) return null;
      this.trails.splice(gone, 1);
    }
    const rnd = this.rnd;
    // Tracks pass 3–113 km away, more of them near: evenly spread traffic would put most trails a few degrees above
    // the horizon (behind any scenery); a game's sky wants some overhead.
    const b = Math.abs(opts.offset ?? 3000 + Math.pow(rnd(), 1.8) * 110000);
    const hd = ((opts.heading ?? rnd() * 360) * Math.PI) / 180;
    const dx = Math.sin(hd), dz = -Math.cos(hd); // heading → world (+x east, −z north)
    const half = Math.sqrt(Math.max(0, SKY_RANGE * SKY_RANGE - b * b));
    const s = (opts.along ?? -1) * half;
    const side = opts.offset !== undefined ? (opts.offset < 0 ? -1 : 1) : rnd() < 0.5 ? 1 : -1;
    const speed = opts.speed ?? 220 + rnd() * 40;
    const t: Contrail = {
      x: cameraPos.x + dx * s - dz * b * side,
      z: cameraPos.z + dz * s + dx * b * side,
      y: opts.altitude ?? 9000 + rnd() * 3000,
      vx: dx * speed, vz: dz * speed,
      flying: true, age: 0, sinceEmit: EMIT_INTERVAL,
      pts: new Float64Array(MAX_POINTS * STRIDE), count: 0, seed: rnd(), engines: rnd() < 0.8 ? 2 : 4, version: 0,
    };
    this.trails.push(t);
    return t;
  }

  /** Remove every aircraft and trail. */
  clear(): void {
    this.trails.length = 0;
  }

  /** Advance `dt` seconds: traffic, flight, trail points, wind, and retire trails that have faded. */
  update(dt: number, cameraPos: { x: number; z: number }): void {
    if (dt <= 0) return;
    this.time += dt;
    this.drift[0] += this.wind[0] * dt;
    this.drift[1] += this.wind[1] * dt;
    // Poisson arrivals.
    let expected = (this.traffic / 3600) * dt;
    while (expected > 0) {
      if (this.rnd() < Math.min(1, expected)) this.addAircraft(cameraPos);
      expected -= 1;
    }
    const life = contrailLifetime(this.humidity);
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      if (t.flying) {
        t.x += t.vx * dt;
        t.z += t.vz * dt;
        t.age += dt;
        t.sinceEmit += dt;
        if (t.sinceEmit >= EMIT_INTERVAL) {
          t.sinceEmit = 0;
          this.emit(t);
        }
        const ddx = t.x - cameraPos.x, ddz = t.z - cameraPos.z;
        // Gone past the far side (moving away and out of range).
        if (ddx * ddx + ddz * ddz > SKY_RANGE * SKY_RANGE * 1.02 && ddx * t.vx + ddz * t.vz > 0) {
          t.flying = false;
          this.emit(t);
        }
      }
      // A trail ends when its newest point is too old to see.
      const newest = t.count > 0 ? this.time - t.pts[(t.count - 1) * STRIDE + 5] : 0;
      if (!t.flying && (t.count === 0 || newest > life * 4 + 30)) this.trails.splice(i, 1);
    }
  }

  private emit(t: Contrail): void {
    if (t.count === MAX_POINTS) {
      t.pts.copyWithin(0, STRIDE);
      t.count--;
    }
    const o = t.count * STRIDE;
    t.pts[o] = t.x; t.pts[o + 1] = t.y; t.pts[o + 2] = t.z;
    t.pts[o + 3] = this.drift[0]; t.pts[o + 4] = this.drift[1];
    t.pts[o + 5] = this.time;
    t.count++;
    t.version++;
  }

  /**
   * Where trail point `i` of `t` is now (drifted with the wind), into `out` [x, y, z], and its age (s). Point
   * `t.count` is the aircraft itself (age 0).
   */
  pointAt(t: Contrail, i: number, out: [number, number, number]): number {
    if (i >= t.count) {
      out[0] = t.x; out[1] = t.y; out[2] = t.z;
      return 0;
    }
    const o = i * STRIDE;
    out[0] = t.pts[o] + this.drift[0] - t.pts[o + 3];
    out[1] = t.pts[o + 1];
    out[2] = t.pts[o + 2] + this.drift[1] - t.pts[o + 4];
    return this.time - t.pts[o + 5];
  }
}
