/**
 * A road between two places as numbers (`src/experimental/roads/line.ts`): one smooth line through a few points, asked
 * by the meters along it. All of it in doubles, so that it is as exact after three hundred kilometers as after three.
 */
export interface RoadLinePoint { readonly x: number; readonly z: number; readonly y?: number }

export interface RoadLineOptions {
  /** Which way it sets out and comes in, as x and z. Left out: the way to the next point. */
  from?: readonly [number, number];
  to?: readonly [number, number];
  /** m of quite straight and level road before the first point and after the last, such as a town's own street (default 0). */
  before?: number;
  after?: number;
  /** m between the places it keeps (default 5). */
  step?: number;
  /** The most it leans into a bend, m a metre (default 0.06), and how much lean a bend of 1/m gets (default 40). */
  lean?: number;
  leans?: number;
}

/** A place on the line, or beside it. */
export interface RoadSpot {
  x: number; y: number; z: number;
  /** The way the road goes there, level, of length 1; to its right is (-dz, dx). */
  dx: number; dz: number;
  /** m up a metre. */
  climb: number;
  /** m down to the right a metre. */
  lean: number;
  /** 1/m, + to the right. */
  bend: number;
}
export const roadSpot = (): RoadSpot => ({ x: 0, y: 0, z: 0, dx: 1, dz: 0, climb: 0, lean: 0, bend: 0 });

/** The slopes of a curve through `v` at `t` that bends without a jerk; its first and last slope are given. */
function slopes(t: readonly number[], v: readonly number[], first: number, last: number): number[] {
  const n = t.length, up = new Array<number>(n).fill(0), rhs = new Array<number>(n).fill(0), m = new Array<number>(n).fill(0);
  rhs[0] = first;
  for (let i = 1; i < n - 1; i++) {
    const a = t[i] - t[i - 1], b = t[i + 1] - t[i], k = 2 * (a + b) - b * up[i - 1];
    up[i] = a / k;
    rhs[i] = (3 * ((v[i] - v[i - 1]) * (b / a) + (v[i + 1] - v[i]) * (a / b)) - b * rhs[i - 1]) / k;
  }
  m[n - 1] = last;
  for (let i = n - 2; i >= 0; i--) m[i] = rhs[i] - up[i] * m[i + 1];
  return m;
}

/** The same for heights, which never go past those given: no dip before a hill, and level at both ends. */
function heights(t: readonly number[], v: readonly number[]): number[] {
  return v.map((_, i) => {
    if (i === 0 || i === v.length - 1) return 0;
    const a = (v[i] - v[i - 1]) / (t[i] - t[i - 1]), b = (v[i + 1] - v[i]) / (t[i + 1] - t[i]);
    return a * b > 0 ? (2 * a * b) / (a + b) : 0;
  });
}

export class RoadLine {
  readonly length: number;
  readonly step: number;
  /** Every `step` meters: where, which way, how it climbs and bends. */
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly bend: Float32Array;
  private readonly count: number;
  private readonly most: number;
  private readonly leans: number;
  private readonly ends: readonly [readonly [number, number], readonly [number, number]];

  constructor(points: readonly RoadLinePoint[], options: RoadLineOptions = {}) {
    if (points.length < 2) throw new Error('RoadLine: a road needs two points or more');
    if (!points.every((p) => Number.isFinite(p.x + p.z + (p.y ?? 0)))) throw new RangeError('RoadLine: a point is nowhere');
    this.most = options.lean ?? 0.06;
    this.leans = options.leans ?? 40;
    const n = points.length, t = [0], way = (a: number, b: number): readonly [number, number] => { const l = t[b] - t[a]; return [(points[b].x - points[a].x) / l, (points[b].z - points[a].z) / l]; };
    for (let i = 1; i < n; i++) {
      const l = Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
      if (l < 1e-6) throw new Error(`RoadLine: points ${i - 1} and ${i} are the same`);
      t.push(t[i - 1] + l);
    }
    const unit = (d: readonly [number, number]): readonly [number, number] => { const l = Math.hypot(d[0], d[1]); if (!(l > 0)) throw new Error('RoadLine: a direction has no length'); return [d[0] / l, d[1] / l]; };
    const a = unit(options.from ?? way(0, 1)), b = unit(options.to ?? way(n - 2, n - 1)), xs = points.map((p) => p.x), ys = points.map((p) => p.y ?? 0), zs = points.map((p) => p.z);
    const mx = slopes(t, xs, a[0], b[0]), mz = slopes(t, zs, a[1], b[1]), my = heights(t, ys);
    this.ends = [a, b];
    const curve = (v: readonly number[], m: readonly number[], i: number, u: number): number => { const h = t[i + 1] - t[i], u2 = u * u, u3 = u2 * u; return v[i] * (2 * u3 - 3 * u2 + 1) + m[i] * h * (u3 - 2 * u2 + u) + v[i + 1] * (3 * u2 - 2 * u3) + m[i + 1] * h * (u3 - u2); };
    // Laid out finely, measured, and then marked off in equal steps.
    const fine: number[] = [], long: number[] = [0], { before = 0, after = 0 } = options, end = points[n - 1];
    if (!(before >= 0 && after >= 0)) throw new RangeError('RoadLine: `before` and `after` are lengths');
    for (let k = Math.ceil(before); k > 0; k--) fine.push(xs[0] - (a[0] * before * k) / Math.ceil(before), ys[0], zs[0] - (a[1] * before * k) / Math.ceil(before));
    for (let i = 0; i < n - 1; i++) { const cuts = Math.max(8, Math.ceil(t[i + 1] - t[i])); for (let k = i ? 1 : 0; k <= cuts; k++) fine.push(curve(xs, mx, i, k / cuts), curve(ys, my, i, k / cuts), curve(zs, mz, i, k / cuts)); }
    for (let k = 1; k <= Math.ceil(after); k++) fine.push(end.x + (b[0] * after * k) / Math.ceil(after), ys[n - 1], end.z + (b[1] * after * k) / Math.ceil(after));
    for (let k = 3; k < fine.length; k += 3) long.push(long[long.length - 1] + Math.hypot(fine[k] - fine[k - 3], fine[k + 2] - fine[k - 1]));
    this.length = long[long.length - 1];
    this.count = Math.max(2, Math.round(this.length / (options.step ?? 5))) + 1;
    this.step = this.length / (this.count - 1);
    this.x = new Float64Array(this.count);
    this.y = new Float64Array(this.count);
    this.z = new Float64Array(this.count);
    this.bend = new Float32Array(this.count);
    for (let i = 0, k = 0; i < this.count; i++) {
      const s = i * this.step;
      while (k < long.length - 2 && long[k + 1] < s) k++;
      const u = Math.min(1, (s - long[k]) / (long[k + 1] - long[k] || 1)), o = k * 3;
      this.x[i] = fine[o] + (fine[o + 3] - fine[o]) * u;
      this.y[i] = fine[o + 1] + (fine[o + 4] - fine[o + 1]) * u;
      this.z[i] = fine[o + 2] + (fine[o + 5] - fine[o + 2]) * u;
    }
    // Over 40 m or so: what is laid by hand has no sharper bends, and the marks' own roundness stays out of it.
    const w = Math.max(1, Math.round(20 / this.step));
    for (let k = 0; k < this.count; k++) {
      const i = Math.max(Math.min(w, (this.count - 1) >> 1), Math.min(this.count - 1 - w, k)), p = Math.max(0, i - w), q = Math.min(this.count - 1, i + w), ax = this.x[i] - this.x[p], az = this.z[i] - this.z[p], bx = this.x[q] - this.x[i], bz = this.z[q] - this.z[i], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      this.bend[k] = la > 0 && lb > 0 ? Math.asin(Math.max(-1, Math.min(1, (ax * bz - az * bx) / (la * lb)))) / ((la + lb) / 2) : 0;
    }
  }

  /** The road `s` meters along, `side` meters to its right. Past an end it goes straight on. */
  at(s: number, side: number, out: RoadSpot): RoadSpot {
    if (!Number.isFinite(s + side)) throw new RangeError('RoadLine: the place is no number');
    const f = s / this.step, last = this.count - 1, i = Math.max(0, Math.min(last - 1, Math.floor(f))), t = f - i, u = Math.max(0, Math.min(1, t)), { x, y, z } = this;
    // The way between two marks, turned evenly from one to the next.
    const way = (k: number, r: 0 | 1): number => { if (k <= 0 || k >= last) return this.ends[k <= 0 ? 0 : 1][r]; const p = k - 1, q = k + 1; return r ? z[q] - z[p] : x[q] - x[p]; };
    const ax = way(i, 0), az = way(i, 1), bx = way(i + 1, 0), bz = way(i + 1, 1), la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
    let dx = (ax / la) * (1 - u) + (bx / lb) * u, dz = (az / la) * (1 - u) + (bz / lb) * u;
    const l = Math.hypot(dx, dz);
    dx /= l; dz /= l;
    out.dx = dx;
    out.dz = dz;
    out.bend = this.bend[i] * (1 - u) + this.bend[i + 1] * u;
    out.lean = Math.max(-this.most, Math.min(this.most, out.bend * this.leans));
    const past = (t - u) * this.step, climbs = (k: number): number => { const p = Math.max(0, k - 1), q = Math.min(last, k + 1); return (y[q] - y[p]) / ((q - p) * this.step); };
    out.climb = climbs(i) * (1 - u) + climbs(i + 1) * u;
    out.x = x[i] + (x[i + 1] - x[i]) * u + dx * past - dz * side;
    out.z = z[i] + (z[i + 1] - z[i]) * u + dz * past + dx * side;
    out.y = y[i] + (y[i + 1] - y[i]) * u + out.climb * past - out.lean * side;
    return out;
  }

  /** How far along (x, z) is, m, looked for from `near` on. */
  along(x: number, z: number, near = 0): number {
    let best = Math.max(0, Math.min(this.count - 1, Math.round(near / this.step))), far = (this.x[best] - x) ** 2 + (this.z[best] - z) ** 2;
    for (const way of [1, -1]) for (let i = best + way; i >= 0 && i < this.count; i += way) { const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d > far) break; best = i; far = d; }
    const i = Math.min(this.count - 2, best), a = i > 0 && best > 0 ? best - 1 : i, dx = this.x[a + 1] - this.x[a], dz = this.z[a + 1] - this.z[a], bx = this.x[i + 1] - this.x[i], bz = this.z[i + 1] - this.z[i];
    // Between the marks: on the piece before or after, whichever it is beside.
    const u = ((x - this.x[a]) * dx + (z - this.z[a]) * dz) / (dx * dx + dz * dz), v = ((x - this.x[i]) * bx + (z - this.z[i]) * bz) / (bx * bx + bz * bz);
    return u < 1 && a !== i ? (a + Math.max(a ? 0 : -Infinity, u)) * this.step : (i + (i === this.count - 2 ? v : Math.min(1, v))) * this.step;
  }
}
