/**
 * Ropes, lines and cables as numbers (`src/experimental/ropes/sim.ts`): a chain of points with length and weight
 * between two ends that may move. No renderer, no random numbers and nothing but + − × ÷ and √ on the way, so the same
 * steps give the same rope on every machine. One that hangs still sleeps and costs nothing until something moves it.
 */
export interface RopePoint { readonly x: number; readonly y: number; readonly z: number }
export interface RopeTurn extends RopePoint { readonly w: number }
/** Where an end is tied: a point (read every update, so it may move), or a spot on something that moves and turns. */
export type RopeAnchor = RopePoint | { readonly on: { readonly position: RopePoint; readonly quaternion: RopeTurn }; readonly at: readonly [number, number, number] };
export type RopeEnd = 'from' | 'to';
/** `mooring`, `tow`: laid rope. `power`: a heavy smooth cable. `lights`: a thin cable that lamps hang on. */
export type RopeKind = 'mooring' | 'power' | 'lights' | 'tow';

export interface RopeSpec {
  /** Null: that end hangs free. */
  from: RopeAnchor | null;
  to: RopeAnchor | null;
  /** m. More than the way between the ends makes it sag. Default: 3% more than that. */
  length?: number;
  /** Default `mooring`. The rest comes from it unless given. */
  kind?: RopeKind;
  /** m. */
  radius?: number;
  /** kg a metre. */
  weight?: number;
  /** kg on a free `to` end: a hook, a lamp, a fender. */
  load?: number;
}

export interface RopeSimOptions {
  /** The most ropes there can be (default 32). */
  capacity?: number;
  /** Points in each (default 17). */
  points?: number;
  /** Height of the ground, m; −Infinity where there is none. */
  ground?: (x: number, z: number) => number;
  /** Height of the water, m. A rope in it is light and slow. */
  water?: ((x: number, z: number) => number) | null;
}

export const ROPE_KINDS: Readonly<Record<RopeKind, { readonly radius: number; readonly weight: number }>> = {
  mooring: { radius: 0.022, weight: 0.5 },
  power: { radius: 0.012, weight: 0.8 },
  lights: { radius: 0.006, weight: 0.35 },
  tow: { radius: 0.014, weight: 0.3 },
};

export const ROPE_STEP = 1 / 60;
const SUBSTEPS = 6, MOST_STEPS = 4, GRAVITY = 9.81;
/** Slower than this for so long, and it sleeps: m/s, s. */
const STILL = 0.012, REST = 0.4;
/** An end that moved so far wakes it, m; a wind that changed so much, m/s. */
const NUDGE = 0.0006, GUST = 0.75;
/** How deep in the water its weight counts in full, m. */
const FLOAT = 0.15;
/** Deeper in the ground than its thickness and so many times its way, a point has run into a wall. */
const STEEP = 2;
/** A corner sharper than this is eased: how far a point may be off the middle of its neighbours, in pieces. */
const CORNER = 0.4;

interface Rope {
  readonly slot: number;
  /** The how manieth it is: a slot is used again. */
  readonly made: number;
  from: RopeAnchor | null;
  to: RopeAnchor | null;
  length: number;
  readonly kind: RopeKind;
  readonly radius: number;
  readonly weight: number;
  readonly load: number;
  awake: boolean;
  still: number;
  /** Where an end was tied before it was let go, for `restore`. */
  readonly lost: { from: RopeAnchor | null; to: RopeAnchor | null };
}

const some = (v: number, what: string, least = 0): number => {
  if (!Number.isFinite(v) || !(v > least)) throw new RangeError(`RopeSim: a rope needs a ${what}`);
  return v;
};

export interface RopeSave { readonly version: 1; readonly left: number; readonly wind: readonly [number, number]; readonly ropes: readonly { slot: number; length: number; awake: boolean; still: number; from: boolean; to: boolean; numbers: number[] }[] }

export class RopeSim {
  readonly capacity: number;
  readonly points: number;
  /** x, y, z of every point of every slot: after the last step, and one step before. */
  readonly now: Float64Array;
  readonly before: Float64Array;
  /** How far between the two the picture is, 0 to 1. */
  alpha = 1;
  /** Counts what a picture of the ropes has to follow; it stands still while they all sleep. */
  changes = 0;
  ground: (x: number, z: number) => number;
  water: ((x: number, z: number) => number) | null;
  private readonly speed: Float64Array;
  private readonly old: Float64Array;
  /** Where the ends are, from and to: after the last step, after the one being worked out, in the last update and in this one. */
  private readonly ends: Float64Array;
  private readonly aim: Float64Array;
  private readonly was: Float64Array;
  private readonly goal: Float64Array;
  /** How far the drawn ends are behind what they are tied to: from, to. */
  private readonly lag = new Float64Array(6);
  private readonly ropes: (Rope | null)[];
  private left = 0;
  private made = 0;
  private windX = 0;
  private windZ = 0;
  private feltX = 0;
  private feltZ = 0;

  constructor(options: RopeSimOptions = {}) {
    this.capacity = options.capacity ?? 32;
    this.points = options.points ?? 17;
    if (this.points < 3) throw new Error('RopeSim: a rope needs 3 points or more');
    this.ground = options.ground ?? ((): number => -Infinity);
    this.water = options.water ?? null;
    const n = this.capacity * this.points * 3;
    this.now = new Float64Array(n);
    this.before = new Float64Array(n);
    this.speed = new Float64Array(n);
    this.old = new Float64Array(n);
    this.ends = new Float64Array(this.capacity * 6);
    this.aim = new Float64Array(this.capacity * 6);
    this.was = new Float64Array(this.capacity * 6);
    this.goal = new Float64Array(this.capacity * 6);
    this.ropes = Array.from({ length: this.capacity }, () => null);
  }

  /** Tie one. It starts as it hangs at rest, or nearly. Returns its number. */
  add(spec: RopeSpec): number {
    const slot = this.ropes.indexOf(null);
    if (slot < 0) throw new Error(`RopeSim: room for ${this.capacity} ropes`);
    if (!spec.from && !spec.to) throw new Error('RopeSim: a rope needs an end that is tied');
    const kind = spec.kind ?? 'mooring', g = this.goal, o = slot * 6;
    this.read(spec.from, o);
    this.read(spec.to, o + 3);
    const span = spec.from && spec.to ? Math.sqrt((g[o + 3] - g[o]) ** 2 + (g[o + 4] - g[o + 1]) ** 2 + (g[o + 5] - g[o + 2]) ** 2) : 0;
    const length = spec.length ?? (span > 0 ? span * 1.03 : 2);
    const radius = spec.radius ?? ROPE_KINDS[kind].radius, weight = spec.weight ?? ROPE_KINDS[kind].weight, load = spec.load ?? 0;
    some(length, 'length');
    some(radius, 'radius');
    some(weight, 'weight');
    if (!Number.isFinite(load) || load < 0) throw new RangeError('RopeSim: a load is 0 kg or more');
    const rope: Rope = { slot, made: this.made++, from: spec.from, to: spec.to, length, kind, radius, weight, load, awake: true, still: 0, lost: { from: null, to: null } };
    this.ropes[slot] = rope;
    this.lay(rope);
    this.changes++;
    return slot;
  }

  remove(id: number): void {
    this.get(id);
    this.ropes[id] = null;
    this.changes++;
  }

  has(id: number): boolean {
    return this.ropes[id] != null;
  }

  private get(id: number): Rope {
    const r = this.ropes[id];
    if (!r) throw new Error(`RopeSim: no rope ${id}`);
    return r;
  }

  /** What it is made of. */
  info(id: number): { readonly made: number; readonly kind: RopeKind; readonly radius: number; readonly weight: number; readonly length: number } {
    return this.get(id);
  }

  /** Tie an end somewhere else, or let it go (null). The same again changes nothing. */
  tie(id: number, end: RopeEnd, anchor: RopeAnchor | null): void {
    const r = this.get(id), o = id * 6 + (end === 'to' ? 3 : 0), p = (id * this.points + (end === 'to' ? this.points - 1 : 0)) * 3;
    if (r[end] === anchor) return;
    this.read(anchor, o);
    if (!anchor) r.lost[end] = r[end];
    r[end] = anchor;
    // It is pulled there from where it is now, not from where the anchor was.
    for (let c = 0; c < 3; c++) this.ends[o + c] = this.now[p + c];
    this.stir(r);
  }

  /** Let it hang anew between its ends, after they were put somewhere else at once: it isn't dragged there. */
  rehang(id: number): void {
    const r = this.get(id), o = id * 6;
    if (!r.from && !r.to) throw new Error('RopeSim: a rope needs an end that is tied');
    this.read(r.from, o);
    this.read(r.to, o + 3);
    this.lay(r);
    this.stir(r);
    this.changes++;
  }

  /** Haul in or pay out, m. */
  setLength(id: number, length: number): void {
    const r = this.get(id);
    some(length, 'length');
    if (length === r.length) return;
    r.length = length;
    this.stir(r);
  }

  /** The wind that leans on all of them, m/s. */
  setWind(x: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(z)) throw new RangeError('RopeSim: the wind is no number');
    this.windX = x;
    this.windZ = z;
    // A breath more or less doesn't wake them; the picture sways by itself.
    if ((x - this.feltX) ** 2 + (z - this.feltZ) ** 2 <= GUST ** 2) return;
    this.feltX = x;
    this.feltZ = z;
    this.wake();
  }

  get wind(): { readonly x: number; readonly z: number } {
    return { x: this.windX, z: this.windZ };
  }

  /** Push it at a place, 0 at `from` to 1 at `to`, m/s. */
  knock(id: number, at: number, x: number, y: number, z: number): void {
    if (![at, x, y, z].every(Number.isFinite)) throw new RangeError('RopeSim: the knock is no number');
    const r = this.get(id), n = this.points, middle = at * (n - 1);
    for (let i = 1; i < n - 1; i++) {
      const k = Math.max(0, 1 - Math.abs(i - middle) / 2.5), v = (id * n + i) * 3;
      this.speed[v] += x * k;
      this.speed[v + 1] += y * k;
      this.speed[v + 2] += z * k;
    }
    this.stir(r);
  }

  /** After the ground or the water changed under one that sleeps. */
  wake(id?: number): void {
    if (id !== undefined) this.stir(this.get(id));
    else for (const r of this.ropes) if (r) this.stir(r);
  }

  asleep(id: number): boolean {
    return !this.get(id).awake;
  }

  get awake(): number {
    let n = 0;
    for (const r of this.ropes) if (r?.awake) n++;
    return n;
  }

  get count(): number {
    let n = 0;
    for (const r of this.ropes) if (r) n++;
    return n;
  }

  /** A place on it as it is drawn now, 0 at `from` to 1 at `to`. */
  at(id: number, along: number, out: { x: number; y: number; z: number }): void {
    const w = this.behind(id), f = Math.min(1, Math.max(0, along)) * (this.points - 1), i = Math.min(this.points - 2, Math.floor(f)), t = f - i, o = (id * this.points + i) * 3, a = this.alpha, s = f / (this.points - 1);
    const p = (c: number): number => { const k = o + c, l = k + 3, u = this.before[k] + (this.now[k] - this.before[k]) * a, v = this.before[l] + (this.now[l] - this.before[l]) * a; return u + (v - u) * t + w[c] + (w[c + 3] - w[c]) * s; };
    const x = p(0), y = p(1), z = p(2);
    out.x = x;
    out.y = y;
    out.z = z;
  }

  /** Every point as it is drawn now, x, y, z, from `out[o]` on and `stride` numbers apart. */
  drawn(id: number, out: Float32Array | Float64Array, o = 0, stride = 3): void {
    const w = this.behind(id), n = this.points, k = id * n * 3, a = this.alpha;
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
      const j = k + i * 3 + c;
      out[o + i * stride + c] = this.before[j] + (this.now[j] - this.before[j]) * a + w[c] + ((w[c + 3] - w[c]) * i) / (n - 1);
    }
  }

  /**
   * The picture is up to a step behind, but what the ends are tied to is drawn where it is. So the whole rope is drawn
   * moved on by what its ends are behind, and they sit where they are tied.
   */
  private behind(id: number): Float64Array {
    const r = this.get(id), w = this.lag, g = this.goal, e = id * 6, k = id * this.points * 3, l = k + (this.points - 1) * 3, a = this.alpha;
    for (let c = 0; c < 3; c++) {
      if (r.from) w[c] = g[e + c] - this.before[k + c] - (this.now[k + c] - this.before[k + c]) * a;
      if (r.to) w[c + 3] = g[e + 3 + c] - this.before[l + c] - (this.now[l + c] - this.before[l + c]) * a;
      if (!r.from) w[c] = r.to ? w[c + 3] : 0;
      if (!r.to) w[c + 3] = w[c];
    }
    return w;
  }

  /** How far its ends are apart, against its length: 1 and more is taut. */
  tight(id: number): number {
    const r = this.get(id), a = id * this.points * 3, b = a + (this.points - 1) * 3, p = this.now;
    return Math.sqrt((p[b] - p[a]) ** 2 + (p[b + 1] - p[a + 1]) ** 2 + (p[b + 2] - p[a + 2]) ** 2) / r.length;
  }

  private stir(r: Rope): void {
    r.awake = true;
    r.still = 0;
  }

  private read(anchor: RopeAnchor | null, o: number): void {
    if (!anchor) return;
    if (!('on' in anchor)) {
      this.put(o, anchor.x, anchor.y, anchor.z);
      return;
    }
    const { position: p, quaternion: q } = anchor.on, [x, y, z] = anchor.at;
    const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
    this.put(o, p.x + x + q.w * tx + q.y * tz - q.z * ty, p.y + y + q.w * ty + q.z * tx - q.x * tz, p.z + z + q.w * tz + q.x * ty - q.y * tx);
  }

  private put(o: number, x: number, y: number, z: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new RangeError('RopeSim: what a rope is tied to is nowhere');
    this.goal[o] = x;
    this.goal[o + 1] = y;
    this.goal[o + 2] = z;
  }

  /** The first shape: a parabola of its length between two ends, straight down from one. */
  private lay(r: Rope): void {
    const n = this.points, o = r.slot * n * 3, e = r.slot * 6, g = this.goal, p = this.now;
    const a = r.from ? e : e + 3, b = r.from && r.to ? e + 3 : a, dx = g[b] - g[a], dy = g[b + 1] - g[a + 1], dz = g[b + 2] - g[a + 2];
    const point = (sag: number, t: number, c: number): number => (c === 0 ? g[a] + dx * t : c === 2 ? g[a + 2] + dz * t : g[a + 1] + dy * t - 4 * sag * t * (1 - t));
    const PIECES = 64, way = (sag: number): number => {
      let l = 0;
      for (let i = 0; i < PIECES; i++) l += Math.sqrt((dx * dx + dz * dz) / PIECES ** 2 + (point(sag, (i + 1) / PIECES, 1) - point(sag, i / PIECES, 1)) ** 2);
      return l;
    };
    if (b === a) for (let i = 0; i < n; i++) {
      const down = ((r.from ? i : n - 1 - i) / (n - 1)) * r.length;
      p[o + i * 3] = g[a];
      p[o + i * 3 + 1] = g[a + 1] - down;
      p[o + i * 3 + 2] = g[a + 2];
    } else {
      let lo = 0, hi = r.length;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (way(mid) < r.length) lo = mid;
        else hi = mid;
      }
      // The same way from each point to the next.
      const whole = way(lo);
      let piece = 0, gone = 0;
      for (let i = 0; i < n; i++) {
        const want = (whole * i) / (n - 1);
        let next = 0;
        for (; piece < PIECES; piece++) {
          next = Math.sqrt((dx * dx + dz * dz) / PIECES ** 2 + (point(lo, (piece + 1) / PIECES, 1) - point(lo, piece / PIECES, 1)) ** 2);
          if (gone + next >= want) break;
          gone += next;
        }
        const t = i === n - 1 ? 1 : (piece + (next > 0 ? (want - gone) / next : 0)) / PIECES;
        for (let c = 0; c < 3; c++) p[o + i * 3 + c] = point(lo, t, c);
      }
    }
    // What would hang through the ground lies in a bow beside the way; from one end, stretched out on it.
    const flat = Math.sqrt(dx * dx + dz * dz) || 1;
    for (let i = 0; i < n; i++) {
      const k = o + i * 3, deep = this.ground(p[k], p[k + 2]) + r.radius - p[k + 1];
      if (!(deep > 0)) continue;
      p[k + 1] += deep;
      p[k] += b === a ? deep : (-dz / flat) * deep;
      p[k + 2] += b === a ? 0 : (dx / flat) * deep;
      const top = this.ground(p[k], p[k + 2]) + r.radius;
      if (top > p[k + 1]) p[k + 1] = top;
    }
    this.speed.fill(0, o, o + n * 3);
    this.before.set(p.subarray(o, o + n * 3), o);
    for (let c = 0; c < 6; c++) this.ends[e + c] = g[e + c];
    if (!r.from) for (let c = 0; c < 3; c++) this.ends[e + c] = p[o + c];
    if (!r.to) for (let c = 0; c < 3; c++) this.ends[e + 3 + c] = p[o + (n - 1) * 3 + c];
  }

  /** Let everything come to rest, behind a loading screen. Returns the steps it took; at most `seconds` of them. */
  settle(seconds = 8): number {
    const most = Math.round(seconds / ROPE_STEP);
    for (let i = 0; i < most; i++) {
      if (this.awake === 0) return i;
      this.update(ROPE_STEP);
    }
    return most;
  }

  /** On by a frame. Whole steps of 1/60 s, the rest is kept; after a long frame at most four are made up for. */
  update(dt: number): void {
    if (!Number.isFinite(dt)) throw new RangeError('RopeSim: the time step is no number');
    const g = this.goal, e = this.ends, n = this.points;
    this.was.set(g);
    for (const r of this.ropes) {
      if (!r) continue;
      const o = r.slot * 6;
      this.read(r.from, o);
      this.read(r.to, o + 3);
      if (r.awake) continue;
      let far = 0;
      for (let c = 0; c < 6; c++) if (c < 3 ? r.from : r.to) far = Math.max(far, Math.abs(g[o + c] - e[o + c]));
      if (far > NUDGE) this.stir(r);
    }
    // What a step reaches lies between two pictures: there its ends are where they were at that time.
    const late = this.left;
    this.left += Math.max(0, dt);
    const all = Math.floor(this.left / ROPE_STEP + 1e-9), steps = Math.min(all, MOST_STEPS);
    this.left = Math.max(0, this.left - all * ROPE_STEP);
    let any = false;
    for (const r of this.ropes) {
      if (!r?.awake) continue;
      any = true;
      for (let s = 1; s <= steps; s++) {
        const t = dt > 0 ? Math.min(1, Math.max(0, (((s * all) / steps) * ROPE_STEP - late) / dt)) : 1;
        for (let c = r.slot * 6; c < r.slot * 6 + 6; c++) this.aim[c] = this.was[c] + (g[c] - this.was[c]) * t;
        this.step(r);
        for (let c = 0; c < 6; c++) if (c < 3 ? r.from : r.to) e[r.slot * 6 + c] = this.aim[r.slot * 6 + c];
      }
      if (r.still >= REST) {
        r.awake = false;
        const a = r.slot * n * 3;
        this.speed.fill(0, a, a + n * 3);
        this.before.set(this.now.subarray(a, a + n * 3), a);
      }
    }
    this.alpha = this.left / ROPE_STEP;
    if (any) this.changes++;
  }

  private step(r: Rope): void {
    const n = this.points, o = r.slot * n * 3, last = o + (n - 1) * 3, e = r.slot * 6;
    const p = this.now, v = this.speed, q = this.old, h = ROPE_STEP / SUBSTEPS, g = this.aim, w = this.ends;
    this.before.set(p.subarray(o, last + 3), o);
    // Taut, it gives, for the ends are where they are; drawn a little tighter than that, it hangs straight.
    const cx = (r.from ? g[e] : p[o]) - (r.to ? g[e + 3] : p[last]), cy = (r.from ? g[e + 1] : p[o + 1]) - (r.to ? g[e + 4] : p[last + 1]), cz = (r.from ? g[e + 2] : p[o + 2]) - (r.to ? g[e + 5] : p[last + 2]);
    const rest = Math.max(r.length, r.from && r.to ? Math.sqrt(cx * cx + cy * cy + cz * cz) * 0.994 : 0) / (n - 1);
    // Air on a round line, against its weight.
    const air = (0.72 * 2 * r.radius) / r.weight, first = r.from ? 1 : 0, end = r.to ? n - 1 : n;
    const tip = r.to || r.load <= 0 ? 1 : (r.weight * rest) / (r.weight * rest + r.load);
    let fastest = 0;
    for (let s = 0; s < SUBSTEPS; s++) {
      const t = (s + 1) / SUBSTEPS;
      for (let i = first; i < end; i++) {
        const k = o + i * 3, wet = this.water ? Math.min(1, Math.max(0, (this.water(p[k], p[k + 2]) - p[k + 1]) / FLOAT)) : 0;
        const rx = this.feltX * (1 - wet) - v[k], ry = -v[k + 1], rz = this.feltZ * (1 - wet) - v[k + 2], wind = air * Math.sqrt(rx * rx + ry * ry + rz * rz) * (1 - wet);
        const slow = 1 / (1 + h * (wind + 0.35 + 9 * wet)), lean = h * wind * slow;
        v[k] = v[k] * slow + this.feltX * (1 - wet) * lean;
        v[k + 1] = (v[k + 1] - GRAVITY * (1 - 0.86 * wet) * h) * slow;
        v[k + 2] = v[k + 2] * slow + this.feltZ * (1 - wet) * lean;
        for (let c = 0; c < 3; c++) {
          q[k + c] = p[k + c];
          p[k + c] += v[k + c] * h;
        }
      }
      for (let c = 0; c < 3; c++) {
        if (r.from) p[o + c] = w[e + c] + (g[e + c] - w[e + c]) * t;
        if (r.to) p[last + c] = w[e + 3 + c] + (g[e + 3 + c] - w[e + 3 + c]) * t;
      }
      // Each piece keeps its length: from one end and, the next time, from the other.
      for (let j = 0; j < n - 1; j++) {
        const i = s % 2 ? n - 2 - j : j, a = o + i * 3, b = a + 3;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-9) continue;
        const wa = i === 0 && r.from ? 0 : 1, wb = i === n - 2 ? (r.to ? 0 : tip) : 1, f = (d - rest) / (d * (wa + wb || 1));
        p[a] += dx * f * wa;
        p[a + 1] += dy * f * wa;
        p[a + 2] += dz * f * wa;
        p[b] -= dx * f * wb;
        p[b + 1] -= dy * f * wb;
        p[b + 2] -= dz * f * wb;
      }
      // Tied at one end only, no point is further from the knot than there is rope between: a heavy load doesn't stretch it.
      if (!r.from || !r.to) for (let i = first; i < end; i++) {
        const k = o + i * 3, knot = r.from ? o : last, reach = (r.from ? i : n - 1 - i) * rest, dx = p[k] - p[knot], dy = p[k + 1] - p[knot + 1], dz = p[k + 2] - p[knot + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d <= reach) continue;
        p[k] = p[knot] + (dx * reach) / d;
        p[k + 1] = p[knot + 1] + (dy * reach) / d;
        p[k + 2] = p[knot + 2] + (dz * reach) / d;
      }
      // It bends, but doesn't fold: a sharp corner is eased.
      for (let i = 1; i < n - 1; i++) {
        const k = o + i * 3, bx = (p[k - 3] + p[k + 3]) / 2 - p[k], by = (p[k - 2] + p[k + 4]) / 2 - p[k + 1], bz = (p[k - 1] + p[k + 5]) / 2 - p[k + 2], bend = Math.sqrt(bx * bx + by * by + bz * bz), over = bend - CORNER * rest;
        if (over <= 0) continue;
        const f = (over / bend) * 0.1;
        p[k] += bx * f;
        p[k + 1] += by * f;
        p[k + 2] += bz * f;
      }
      for (let i = first; i < end; i++) {
        const k = o + i * 3;
        let floor = this.ground(p[k], p[k + 2]) + r.radius, way = Infinity;
        if (p[k + 1] < floor) {
          const sx = p[k] - q[k], sy = p[k + 1] - q[k + 1], sz = p[k + 2] - q[k + 2], slid = Math.sqrt(sx * sx + sz * sz);
          way = Math.sqrt(slid * slid + sy * sy);
          if (floor - p[k + 1] > 2 * r.radius + STEEP * way) {
            // No slope is that steep: it ran into the side of something, and stops there.
            p[k] = q[k];
            p[k + 2] = q[k + 2];
            floor = this.ground(p[k], p[k + 2]) + r.radius;
          } else {
            // On the ground it holds, up to as much as it was pressed in.
            const hold = slid > 0 ? Math.min(1, (0.7 * (floor - p[k + 1]) + 2e-5) / slid) : 0;
            p[k] -= sx * hold;
            p[k + 2] -= sz * hold;
          }
          if (floor > p[k + 1]) p[k + 1] = floor;
        }
        for (let c = 0; c < 3; c++) v[k + c] = (p[k + c] - q[k + c]) / h;
        // The ground gives no speed: it goes on no faster than it came.
        const fast = way < Infinity ? Math.sqrt(v[k] * v[k] + v[k + 1] * v[k + 1] + v[k + 2] * v[k + 2]) * h : 0;
        if (fast > way) for (let c = 0; c < 3; c++) v[k + c] *= way / fast;
      }
      // Neighbours drag each other along: that is what takes the shiver out of a rope.
      for (let i = Math.max(1, first); i < Math.min(n - 1, end); i++) {
        const k = o + i * 3;
        for (let c = 0; c < 3; c++) v[k + c] += ((v[k + c - 3] + v[k + c + 3]) / 2 - v[k + c]) * 0.04;
      }
    }
    for (let i = first; i < end; i++) {
      const k = o + i * 3;
      let far = 0;
      for (let c = 0; c < 3; c++) far += (p[k + c] - this.before[k + c]) ** 2;
      fastest = Math.max(fastest, far);
    }
    let pulled = 0;
    for (let c = 0; c < 6; c++) if (c < 3 ? r.from : r.to) pulled = Math.max(pulled, Math.abs(g[e + c] - w[e + c]));
    r.still = fastest < (STILL * ROPE_STEP) ** 2 && pulled <= NUDGE / 4 ? r.still + ROPE_STEP : 0;
  }

  /** Everything needed to go on from here with the same ropes; their ends are not in it, only whether they are tied. */
  save(): RopeSave {
    const n = this.points * 3;
    return {
      version: 1, left: this.left, wind: [this.feltX, this.feltZ],
      ropes: this.ropes.flatMap((r) => (r ? [{ slot: r.slot, length: r.length, awake: r.awake, still: r.still, from: !!r.from, to: !!r.to, numbers: [this.now, this.before, this.speed].flatMap((a) => Array.from(a.subarray(r.slot * n, (r.slot + 1) * n))).concat(Array.from(this.ends.subarray(r.slot * 6, r.slot * 6 + 6))) }] : [])),
    };
  }

  /**
   * Back to a {@link save}. The same ropes must be there, added in the same order. An end that was let go since is tied
   * again to what it was tied to last.
   */
  restore(save: RopeSave): void {
    const n = this.points * 3, there = this.ropes.flatMap((r) => (r ? [r.slot] : []));
    if (save.version !== 1 || save.ropes.length !== there.length || save.ropes.some((r, i) => r.slot !== there[i] || r.numbers.length !== n * 3 + 6)) throw new Error('RopeSim: this save is of other ropes');
    for (const s of save.ropes) for (const end of ['from', 'to'] as const) if (s[end] && !this.ropes[s.slot]![end] && !this.ropes[s.slot]!.lost[end]) throw new Error(`RopeSim: tie the end \`${end}\` of rope ${s.slot} before this save is restored`);
    this.left = save.left;
    this.alpha = save.left / ROPE_STEP;
    [this.feltX, this.feltZ] = save.wind;
    [this.windX, this.windZ] = save.wind;
    for (const s of save.ropes) {
      const r = this.ropes[s.slot]!;
      r.length = s.length;
      r.awake = s.awake;
      r.still = s.still;
      for (const [end, o] of [['from', 0], ['to', 3]] as const) {
        const tied: RopeAnchor | null = r[end] ?? r.lost[end];
        r.lost[end] = s[end] ? null : tied;
        r[end] = s[end] ? tied : null;
        this.read(r[end], s.slot * 6 + o);
      }
      [this.now, this.before, this.speed].forEach((a, i) => a.set(s.numbers.slice(i * n, (i + 1) * n), s.slot * n));
      this.ends.set(s.numbers.slice(n * 3), s.slot * 6);
    }
    this.changes++;
  }
}
