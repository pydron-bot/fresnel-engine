/**
 * Faithful TypeScript port of `headstart/vehicles/geo.py`:
 * Bicubic B-spline `Surf` with exact analytical/finite-difference normals, Newton `inv()` projection,
 * Catmull-Rom `spline`, `rounded`, `resample`, curve-trimmed panel sheets (`trimmed`, `panel`, `gapfloor`)
 * with rolled shut-line bevels, `loft`, `plate`, `box`, `lathe`, `tube`, and `Mesh` collector.
 *
 * Working frame (matching headstart): `x` forward, `y` left, `z` up (meters).
 * Converted to Three.js car frame (`+Z` forward, `+X` left, `+Y` up) via even permutation `(y, z, x)`!
 *
 * Pure TypeScript, zero renderer/Three.js imports — safe in Node, Web Workers, and Studio designers.
 */
import { constrainedDelaunay, earClip2D, type Pt2 } from './cdt2d';

export type V3 = [number, number, number];
export type Tri3 = [number, number, number];
export interface Frame3 { R: [V3, V3, V3]; o: V3; }
export interface GeomData { V: V3[]; F: Tri3[]; N: V3[]; }

export const sm = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul3 = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit3 = (a: V3): V3 => {
  const l = Math.max(len3(a), 1e-12);
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const interp1 = (x: number, xs: number[], ys: number[]): number => {
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let lo = 0, hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  const t = (x - xs[lo]) / Math.max(1e-12, xs[hi] - xs[lo]);
  return ys[lo] + (ys[hi] - ys[lo]) * t;
};

function bsplineBasis(t: number): [number, number, number, number] {
  const u = 1 - t;
  return [
    (u * u * u) / 6,
    (3 * t * t * t - 6 * t * t + 4) / 6,
    (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6,
    (t * t * t) / 6,
  ];
}

export class Surf {
  readonly ns: number;
  readonly nv: number;
  private readonly n: V3[][];
  private readonly post?: (p: V3, s: number, v: number) => V3;
  private tab: { S: number[]; V: number[]; P: V3[] } | null = null;
  flip = 1;

  constructor(
    net: V3[][],
    opts?: { sym0?: boolean; sym1?: boolean; vsym1?: boolean; post?: (p: V3, s: number, v: number) => V3 },
  ) {
    this.ns = net.length;
    this.nv = net[0].length;
    this.post = opts?.post;
    const mir = (p: V3): V3 => [p[0], -p[1], p[2]];
    const lo = net[1].map((p, j) => (opts?.sym0 ? mir(p) : sub3(mul3(net[0][j], 2), p)));
    const hi = net[this.ns - 2].map((p, j) => (opts?.sym1 ? mir(p) : sub3(mul3(net[this.ns - 1][j], 2), p)));
    const ext = [lo, ...net, hi];
    this.n = ext.map((row) => {
      const a = sub3(mul3(row[0], 2), row[1]);
      const last = row.length - 1;
      const b = opts?.vsym1 ? mir(row[last - 1]) : sub3(mul3(row[last], 2), row[last - 1]);
      return [a, ...row, b];
    });
  }

  raw(sIn: number, vIn: number): V3 {
    const s = Math.max(0, Math.min(this.ns - 1, sIn));
    const v = Math.max(0, Math.min(this.nv - 1, vIn));
    const i = Math.min(Math.floor(s), this.ns - 2);
    const j = Math.min(Math.floor(v), this.nv - 2);
    const bs = bsplineBasis(s - i);
    const bv = bsplineBasis(v - j);
    let x = 0, y = 0, z = 0;
    for (let a = 0; a < 4; a++) {
      const row = this.n[i + a];
      const ba = bs[a];
      for (let b = 0; b < 4; b++) {
        const w = ba * bv[b];
        const cp = row[j + b];
        x += w * cp[0]; y += w * cp[1]; z += w * cp[2];
      }
    }
    const out: V3 = [x, y, z];
    return this.post ? this.post(out, s, v) : out;
  }

  pn(s: number, v: number, off = 0): { p: V3; n: V3 } {
    const e = 1e-3;
    const s0 = Math.max(s - e, 0), s1 = Math.min(s + e, this.ns - 1);
    const v0 = Math.max(v - e, 0), v1 = Math.min(v + e, this.nv - 1);
    const ds = unit3(sub3(this.raw(s1, v), this.raw(s0, v)));
    const dv = unit3(sub3(this.raw(s, v1), this.raw(s, v0)));
    const p = this.raw(s, v);
    const n = mul3(unit3(cross3(ds, dv)), this.flip);
    return { p: off ? add3(p, mul3(n, off)) : p, n };
  }

  private table(k = 10) {
    if (this.tab) return this.tab;
    const S: number[] = [], V: number[] = [], P: V3[] = [];
    const nS = (this.ns - 1) * k, nV = (this.nv - 1) * k;
    for (let i = 0; i <= nS; i++) {
      const s = (i / nS) * (this.ns - 1);
      for (let j = 0; j <= nV; j++) {
        const v = (j / nV) * (this.nv - 1);
        S.push(s); V.push(v); P.push(this.raw(s, v));
      }
    }
    this.tab = { S, V, P };
    return this.tab;
  }

  inv(pts: Pt2[], ax: [number, number], ok?: (p: V3) => boolean): Pt2[] {
    const { S, V, P } = this.table();
    const out: Pt2[] = [];
    for (const pt of pts) {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < S.length; i++) {
        if (ok && !ok(P[i])) continue;
        const d0 = P[i][ax[0]] - pt[0], d1 = P[i][ax[1]] - pt[1];
        const d = d0 * d0 + d1 * d1;
        if (d < bestD) { bestD = d; best = i; }
      }
      let s = S[best], v = V[best];
      const e = 1e-4;
      for (let it = 0; it < 12; it++) {
        const p = this.raw(s, v);
        const ps1 = this.raw(s + e, v), ps0 = this.raw(s - e, v);
        const pv1 = this.raw(s, v + e), pv0 = this.raw(s, v - e);
        const js0 = (ps1[ax[0]] - ps0[ax[0]]) / (2 * e), js1 = (ps1[ax[1]] - ps0[ax[1]]) / (2 * e);
        const jv0 = (pv1[ax[0]] - pv0[ax[0]]) / (2 * e), jv1 = (pv1[ax[1]] - pv0[ax[1]]) / (2 * e);
        const r0 = pt[0] - p[ax[0]], r1 = pt[1] - p[ax[1]];
        let det = js0 * jv1 - js1 * jv0;
        if (Math.abs(det) < 1e-9) det = det >= 0 ? 1e-9 : -1e-9;
        const ds = Math.max(-0.3, Math.min(0.3, (r0 * jv1 - r1 * jv0) / det));
        const dv = Math.max(-0.3, Math.min(0.3, (js0 * r1 - js1 * r0) / det));
        s = Math.max(0, Math.min(this.ns - 1, s + ds));
        v = Math.max(0, Math.min(this.nv - 1, v + dv));
      }
      out.push([s, v]);
    }
    return out;
  }
}

export function spline2(pts: Pt2[], n = 12, closed = false): Pt2[] {
  const m = pts.length;
  const q: Pt2[] = closed
    ? [pts[m - 1], ...pts, pts[0], pts[1]]
    : [[2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]], ...pts,
      [2 * pts[m - 1][0] - pts[m - 2][0], 2 * pts[m - 1][1] - pts[m - 2][1]]];
  const out: Pt2[] = [];
  const segs = closed ? m : m - 1;
  for (let i = 0; i < segs; i++) {
    const [a, b, c, d] = [q[i], q[i + 1], q[i + 2], q[i + 3]];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * b[0] + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t3),
        0.5 * (2 * b[1] + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push([pts[m - 1][0], pts[m - 1][1]]);
  return out;
}

export function spline3(pts: V3[], n = 12): V3[] {
  const m = pts.length;
  const q: V3[] = [sub3(mul3(pts[0], 2), pts[1]), ...pts, sub3(mul3(pts[m - 1], 2), pts[m - 2])];
  const out: V3[] = [];
  for (let i = 0; i < m - 1; i++) {
    const [a, b, c, d] = [q[i], q[i + 1], q[i + 2], q[i + 3]];
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * b[0] + (-a[0] + c[0]) * t + (2 * a[0] - 5 * b[0] + 4 * c[0] - d[0]) * t2 + (-a[0] + 3 * b[0] - 3 * c[0] + d[0]) * t3),
        0.5 * (2 * b[1] + (-a[1] + c[1]) * t + (2 * a[1] - 5 * b[1] + 4 * c[1] - d[1]) * t2 + (-a[1] + 3 * b[1] - 3 * c[1] + d[1]) * t3),
        0.5 * (2 * b[2] + (-a[2] + c[2]) * t + (2 * a[2] - 5 * b[2] + 4 * c[2] - d[2]) * t2 + (-a[2] + 3 * b[2] - 3 * c[2] + d[2]) * t3),
      ]);
    }
  }
  out.push([...pts[m - 1]]);
  return out;
}

export function rounded2(pts: Pt2[], r: number | number[], n = 5): Pt2[] {
  const m = pts.length;
  const out: Pt2[] = [];
  for (let i = 0; i < m; i++) {
    const a = pts[(i + m - 1) % m], b = pts[i], c = pts[(i + 1) % m];
    const da = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const dc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const ux = (a[0] - b[0]) / Math.max(da, 1e-12), uy = (a[1] - b[1]) / Math.max(da, 1e-12);
    const wx = (c[0] - b[0]) / Math.max(dc, 1e-12), wy = (c[1] - b[1]) / Math.max(dc, 1e-12);
    const cosv = Math.max(-1, Math.min(1, ux * wx + uy * wy));
    const h = Math.acos(cosv) * 0.5;
    const ri = Array.isArray(r) ? r[i] : r;
    const d = Math.min(ri / Math.max(Math.tan(h), 1e-3), 0.48 * da, 0.48 * dc);
    for (let k = 0; k < n; k++) {
      const t = k / Math.max(1, n - 1), u = 1 - t;
      out.push([
        u * u * (b[0] + ux * d) + 2 * u * t * b[0] + t * t * (b[0] + wx * d),
        u * u * (b[1] + uy * d) + 2 * u * t * b[1] + t * t * (b[1] + wy * d),
      ]);
    }
  }
  return out;
}

export function resample2(pts: Pt2[], d: number, closed = false): Pt2[] {
  const q = closed ? [...pts, pts[0]] : pts;
  const L = [0];
  for (let i = 1; i < q.length; i++) L.push(L[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
  const total = L[L.length - 1];
  const n = Math.max(closed ? 3 : 1, Math.round(total / d));
  const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
  const out: Pt2[] = [];
  const lim = closed ? n : n + 1;
  for (let i = 0; i < lim; i++) {
    const t = (i / n) * total;
    out.push([interp1(t, L, xs), interp1(t, L, ys)]);
  }
  return out;
}

export function vnorm(V: V3[], F: Tri3[]): V3[] {
  const N: V3[] = V.map(() => [0, 0, 0]);
  for (const f of F) {
    const fn = cross3(sub3(V[f[1]], V[f[0]]), sub3(V[f[2]], V[f[0]]));
    for (let k = 0; k < 3; k++) {
      N[f[k]][0] += fn[0]; N[f[k]][1] += fn[1]; N[f[k]][2] += fn[2];
    }
  }
  return N.map(unit3);
}

export function flat(V: V3[], F: Tri3[]): GeomData {
  const oV: V3[] = [], oF: Tri3[] = [], oN: V3[] = [];
  for (const f of F) {
    const a = V[f[0]], b = V[f[1]], c = V[f[2]];
    const n = unit3(cross3(sub3(b, a), sub3(c, a)));
    const idx = oV.length;
    oV.push([...a], [...b], [...c]);
    oF.push([idx, idx + 1, idx + 2]);
    oN.push(n, n, n);
  }
  return { V: oV, F: oF, N: oN };
}

export function gridF(n: number, m: number, cu = false, cv = false, flip = false): Tri3[] {
  const F: Tri3[] = [];
  const iLim = cu ? n : n - 1;
  const jLim = cv ? m : m - 1;
  for (let i = 0; i < iLim; i++) {
    const i1 = (i + 1) % n;
    for (let j = 0; j < jLim; j++) {
      const j1 = (j + 1) % m;
      const a = i * m + j, b = i1 * m + j, c = i1 * m + j1, d = i * m + j1;
      if (!flip) F.push([a, b, c], [a, c, d]);
      else F.push([a, c, b], [a, d, c]);
    }
  }
  return F;
}

export function mergeG(parts: GeomData[]): GeomData {
  const V: V3[] = [], F: Tri3[] = [], N: V3[] = [];
  let base = 0;
  for (const p of parts) {
    for (const v of p.V) V.push(v);
    for (const f of p.F) F.push([f[0] + base, f[1] + base, f[2] + base]);
    for (const n of p.N) N.push(n);
    base += p.V.length;
  }
  return { V, F, N };
}

/** Plain typed-array mesh bucket in Three.js car frame (`+X` left, `+Y` up, `+Z` forward). Zero Three.js dependency. */
export interface RawMeshBucket {
  part: string;
  mat: string;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export class MeshCollector {
  readonly d = new Map<string, GeomData[]>();
  add(part: string, mat: string, g: GeomData, mirror = false): void {
    if (!g.F.length) return;
    const key = `${part}|${mat}`;
    const list = this.d.get(key);
    if (list) list.push(g); else this.d.set(key, [g]);
    if (mirror) {
      const p2 = part.endsWith('_L') ? `${part.slice(0, -2)}_R` : part;
      const mKey = `${p2}|${mat}`;
      const mg: GeomData = {
        V: g.V.map((v) => [v[0], -v[1], v[2]]),
        F: g.F.map((f) => [f[0], f[2], f[1]]),
        N: g.N.map((n) => [n[0], -n[1], n[2]]),
      };
      const ml = this.d.get(mKey);
      if (ml) ml.push(mg); else this.d.set(mKey, [mg]);
    }
  }
  /** Convert one `(part, mat)` bucket directly into plain typed arrays in car frame `(y, z, x)`. */
  toPlainBucket(part: string, mat: string): RawMeshBucket | null {
    const list = this.d.get(`${part}|${mat}`);
    if (!list || !list.length) return null;
    const g = mergeG(list);
    const positions = new Float32Array(g.V.length * 3);
    const normals = new Float32Array(g.V.length * 3);
    for (let i = 0; i < g.V.length; i++) {
      // Even permutation: headstart (x=fwd, y=left, z=up) -> Three.js (X=left, Y=up, Z=fwd).
      positions[i * 3] = g.V[i][1]; positions[i * 3 + 1] = g.V[i][2]; positions[i * 3 + 2] = g.V[i][0];
      normals[i * 3] = g.N[i][1]; normals[i * 3 + 1] = g.N[i][2]; normals[i * 3 + 2] = g.N[i][0];
    }
    const indices = new Uint32Array(g.F.length * 3);
    for (let i = 0; i < g.F.length; i++) {
      indices[i * 3] = g.F[i][0]; indices[i * 3 + 1] = g.F[i][1]; indices[i * 3 + 2] = g.F[i][2];
    }
    return { part, mat, positions, normals, indices };
  }
  /** Export all `(part, mat)` buckets as plain typed arrays (safe to return from a worker or Studio tool). */
  toPlainArrays(): RawMeshBucket[] {
    const out: RawMeshBucket[] = [];
    for (const k of this.d.keys()) {
      const [part, mat] = k.split('|');
      const b = this.toPlainBucket(part, mat);
      if (b) out.push(b);
    }
    return out;
  }
}

export interface TrimmedData {
  prm: Pt2[];
  reg: Map<string, Tri3[]>;
  lb: Map<string, string>;
}

const eKey = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);

export function trimmed(
  surf: Surf,
  curves: [string, Pt2[], boolean][],
  seeds: [string, number, number][],
  S: number[],
  V: number[],
  su: number[],
  sv: number[],
): TrimmedData {
  const sIdx = Array.from({ length: surf.ns }, (_, i) => i);
  const vIdx = Array.from({ length: surf.nv }, (_, i) => i);
  const mx = (s: number) => interp1(s, sIdx, su);
  const my = (v: number) => interp1(v, vIdx, sv);
  const ux = (x: number) => interp1(x, su, sIdx);
  const uy = (y: number) => interp1(y, sv, vIdx);

  const pts: Pt2[] = [];
  const E: [number, number][] = [];
  const lab: string[] = [];
  const poly = (q: Pt2[], l: string, closed: boolean) => {
    const b = pts.length, n = q.length;
    for (const p of q) pts.push([p[0], p[1]]);
    const lim = closed ? n : n - 1;
    for (let i = 0; i < lim; i++) { E.push([b + i, b + ((i + 1) % n)]); lab.push(l); }
  };
  const cp: [number, number, number, number][] = [];
  for (const [l, q, c] of curves) {
    const m: Pt2[] = q.map((p) => [mx(p[0]), my(p[1])]);
    poly(m, l, c);
    const lim = c ? m.length : m.length - 1;
    for (let i = 0; i < lim; i++) {
      const a = m[i], b = m[(i + 1) % m.length];
      cp.push([a[0], a[1], b[0], b[1]]);
    }
  }
  const x1 = su[su.length - 1], y1 = sv[sv.length - 1];
  const bx = [0, ...S.filter((s) => s > 0 && s < surf.ns - 1).map(mx), x1];
  const by = [0, ...V.filter((v) => v > 0 && v < surf.nv - 1).map(my), y1];
  const ring: Pt2[] = [];
  for (const x of bx) ring.push([x, 0]);
  for (let i = 1; i < by.length; i++) ring.push([x1, by[i]]);
  for (let i = bx.length - 2; i >= 0; i--) ring.push([bx[i], y1]);
  for (let i = by.length - 2; i > 0; i--) ring.push([0, by[i]]);
  poly(ring, 'edge', true);

  // Interior grid points kept safely away from constraint curves.
  for (let i = 1; i < bx.length - 1; i++) {
    const dx = (bx[i + 1] - bx[i - 1]) * 0.5;
    for (let j = 1; j < by.length - 1; j++) {
      const dy = (by[j + 1] - by[j - 1]) * 0.5;
      const lim = Math.max(0.002, Math.min(0.022, Math.min(dx, dy) * 0.34));
      const lim2 = lim * lim;
      const gx = bx[i], gy = by[j];
      let keep = true;
      for (let k = 0; k < cp.length; k++) {
        const [ax, ay, ex, ey] = cp[k];
        const sx = ex - ax, sy = ey - ay;
        const l2 = Math.max(1e-12, sx * sx + sy * sy);
        const t = Math.max(0, Math.min(1, ((gx - ax) * sx + (gy - ay) * sy) / l2));
        const rx = gx - (ax + sx * t), ry = gy - (ay + sy * t);
        if (rx * rx + ry * ry <= lim2) { keep = false; break; }
      }
      if (keep) pts.push([gx, gy]);
    }
  }

  const cdt = constrainedDelaunay(pts, E, lab, 2e-5);
  const P = cdt.pts, T = cdt.tris, lb = cdt.edgeLabels;
  const adj = new Map<string, number[]>();
  for (let i = 0; i < T.length; i++) {
    for (let k = 0; k < 3; k++) {
      const key = eKey(T[i][k], T[i][(k + 1) % 3]);
      const l = adj.get(key);
      if (l) l.push(i); else adj.set(key, [i]);
    }
  }
  const regId = new Int32Array(T.length).fill(-1);
  let nReg = 0;
  for (let i = 0; i < T.length; i++) {
    if (regId[i] >= 0) continue;
    const st = [i];
    regId[i] = nReg;
    while (st.length) {
      const ti = st.pop()!;
      for (let k = 0; k < 3; k++) {
        const key = eKey(T[ti][k], T[ti][(k + 1) % 3]);
        if (lb.has(key)) continue;
        const nbs = adj.get(key);
        if (!nbs) continue;
        for (const j of nbs) if (regId[j] < 0) { regId[j] = nReg; st.push(j); }
      }
    }
    nReg++;
  }
  const names = new Map<number, string>();
  const c2 = (a: Pt2, b: Pt2, q: Pt2) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]);
  for (const [nm, s, w] of seeds) {
    const q: Pt2 = [mx(s), my(w)];
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      if (c2(P[t[0]], P[t[1]], q) >= -1e-9 && c2(P[t[1]], P[t[2]], q) >= -1e-9 && c2(P[t[2]], P[t[0]], q) >= -1e-9) {
        if (!names.has(regId[i])) names.set(regId[i], nm);
        break;
      }
    }
  }
  const reg = new Map<string, Tri3[]>();
  for (let i = 0; i < T.length; i++) {
    const nm = names.get(regId[i]) ?? '?';
    const l = reg.get(nm);
    if (l) l.push(T[i]); else reg.set(nm, [T[i]]);
  }
  const prm: Pt2[] = P.map((p) => [ux(p[0]), uy(p[1])]);
  return { prm, reg, lb };
}

export function boundary(T: Tri3[]): [number, number][] {
  const s = new Set<string>();
  const edges: [number, number][] = [];
  for (const t of T) {
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      s.add(`${a},${b}`);
      edges.push([a, b]);
    }
  }
  return edges.filter(([a, b]) => !s.has(`${b},${a}`));
}

export function panel(
  mesh: MeshCollector,
  part: string,
  mat: string,
  surf: Surf,
  prm: Pt2[],
  T: Tri3[],
  lb: Map<string, string>,
  opts?: { gap?: number; r?: number; depth?: number; off?: number; mirror?: boolean; strips?: boolean; edgemat?: string },
): void {
  const gap = opts?.gap ?? 0.0022;
  const r = opts?.r ?? 0.0016;
  const depth = opts?.depth ?? 0.016;
  const off = opts?.off ?? 0;
  const mirror = opts?.mirror ?? true;
  const strips = opts?.strips ?? true;

  const idSet = new Set<number>();
  for (const t of T) { idSet.add(t[0]); idSet.add(t[1]); idSet.add(t[2]); }
  const ids = Array.from(idSet);
  const map = new Map<number, number>();
  ids.forEach((id, i) => map.set(id, i));
  const F: Tri3[] = T.map((t) => {
    const a = map.get(t[0])!, b = map.get(t[1])!, c = map.get(t[2])!;
    return surf.flip < 0 ? [a, c, b] : [a, b, c];
  });
  const P: V3[] = [], N: V3[] = [];
  for (const id of ids) {
    const res = surf.pn(prm[id][0], prm[id][1], off);
    P.push(res.p); N.push(res.n);
  }
  const E = boundary(F).filter(([a, b]) => (lb.get(eKey(ids[a], ids[b])) ?? 'edge') !== 'edge');
  if (!E.length || (gap === 0 && r === 0)) {
    mesh.add(part, mat, { V: P, F, N }, mirror);
    return;
  }
  const vsSet = new Set<number>();
  const inn: V3[] = P.map(() => [0, 0, 0]);
  for (const [a, b] of E) {
    vsSet.add(a); vsSet.add(b);
    const t = unit3(sub3(P[b], P[a]));
    const q = cross3(N[a], t);
    inn[a] = add3(inn[a], q);
    inn[b] = add3(inn[b], q);
  }
  const vs = Array.from(vsSet);
  for (const v of vs) {
    const d = dot3(inn[v], N[v]);
    inn[v] = unit3(sub3(inn[v], mul3(N[v], d)));
  }
  const base = P.map((p): V3 => [...p]);
  for (const v of vs) P[v] = add3(base[v], mul3(inn[v], gap + r));
  mesh.add(part, mat, { V: P, F, N }, mirror);
  if (!strips) return;

  const k = new Map<number, number>();
  vs.forEach((v, i) => k.set(v, i));
  const n = vs.length;
  const VV: V3[] = new Array(n * 4);
  const NN: V3[] = new Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = vs[i];
    const r0 = P[v];
    const r1 = sub3(add3(base[v], mul3(inn[v], gap)), mul3(N[v], r));
    const r2 = sub3(add3(base[v], mul3(inn[v], gap)), mul3(N[v], depth));
    const n1 = unit3(sub3(mul3(N[v], 0.45), inn[v]));
    const ni = mul3(inn[v], -1);
    VV[i] = r0; VV[i + n] = r1; VV[i + 2 * n] = r1; VV[i + 3 * n] = r2;
    NN[i] = N[v]; NN[i + n] = n1; NN[i + 2 * n] = ni; NN[i + 3 * n] = ni;
  }
  const FF: Tri3[] = [];
  for (const [ea, eb] of E) {
    const a = k.get(ea)!, b = k.get(eb)!;
    for (const o of [0, 2 * n]) FF.push([b + o, a + o, a + o + n], [b + o, a + o + n, b + o + n]);
  }
  mesh.add(part, opts?.edgemat ?? mat, { V: VV, F: FF, N: NN }, mirror);
}

export function gapfloor(
  mesh: MeshCollector, part: string, mat: string, surf: Surf, prm: Pt2[], lb: Map<string, string>,
  labels: string[], w = 0.012, depth = 0.0155, mirror = true,
): void {
  const V: V3[] = [], F: Tri3[] = [], N: V3[] = [];
  let base = 0;
  for (const [k, l] of lb.entries()) {
    if (!labels.includes(l)) continue;
    const [aS, bS] = k.split(',');
    const a = Number(aS), b = Number(bS);
    const ra = surf.pn(prm[a][0], prm[a][1], -depth);
    const rb = surf.pn(prm[b][0], prm[b][1], -depth);
    const t = unit3(sub3(rb.p, ra.p));
    const q = mul3(cross3(ra.n, t), w);
    V.push(
      sub3(sub3(ra.p, q), mul3(t, 0.004)),
      add3(sub3(rb.p, q), mul3(t, 0.004)),
      add3(add3(rb.p, q), mul3(t, 0.004)),
      sub3(add3(ra.p, q), mul3(t, 0.004)),
    );
    N.push(ra.n, ra.n, ra.n, ra.n);
    F.push([base, base + 1, base + 2], [base, base + 2, base + 3]);
    base += 4;
  }
  if (F.length) mesh.add(part, mat, { V, F, N }, mirror);
}

export function makeFrame(o: V3 = [0, 0, 0], x: V3 = [1, 0, 0], z: V3 = [0, 0, 1]): Frame3 {
  const ux = unit3(x);
  const uz = unit3(sub3(z, mul3(ux, dot3(ux, z))));
  const uy = cross3(uz, ux);
  return { R: [ux, uy, uz], o };
}

export function place(g: GeomData, fr: Frame3): GeomData {
  const mulR = (v: V3): V3 => [
    v[0] * fr.R[0][0] + v[1] * fr.R[1][0] + v[2] * fr.R[2][0],
    v[0] * fr.R[0][1] + v[1] * fr.R[1][1] + v[2] * fr.R[2][1],
    v[0] * fr.R[0][2] + v[1] * fr.R[1][2] + v[2] * fr.R[2][2],
  ];
  return {
    V: g.V.map((v) => add3(mulR(v), fr.o)),
    F: g.F.map((f): Tri3 => [...f]),
    N: g.N.map(mulR),
  };
}

export function loft(secs: V3[][], cap: [boolean, boolean] = [true, true], closed = true): GeomData {
  const n = secs.length, m = secs[0].length;
  const V: V3[] = [];
  for (const r of secs) for (const p of r) V.push([...p]);
  let F = gridF(n, m, false, closed);
  let N = vnorm(V, F);
  const mid = secs[Math.floor(n / 2)];
  const cc: V3 = [0, 0, 0];
  for (const p of mid) { cc[0] += p[0] / m; cc[1] += p[1] / m; cc[2] += p[2] / m; }
  let signSum = 0;
  const off = Math.floor(n / 2) * m;
  for (let i = 0; i < m; i++) signSum += dot3(sub3(mid[i], cc), N[off + i]);
  if (signSum < 0) {
    F = F.map((f) => [f[0], f[2], f[1]]);
    N = N.map((nv) => mul3(nv, -1));
  }
  const parts: GeomData[] = [{ V, F, N }];
  for (const [k, on] of [[0, cap[0]], [n - 1, cap[1]]] as const) {
    if (!on) continue;
    const ring = secs[k];
    const c: V3 = [0, 0, 0];
    for (const p of ring) { c[0] += p[0] / m; c[1] += p[1] / m; c[2] += p[2] / m; }
    const nb = secs[k === 0 ? 1 : n - 2];
    const nc: V3 = [0, 0, 0];
    for (const p of nb) { nc[0] += p[0] / m; nc[1] += p[1] / m; nc[2] += p[2] / m; }
    const dir = sub3(c, nc);
    const cv: V3[] = [...ring.map((p): V3 => [...p]), c];
    let cf: Tri3[] = Array.from({ length: m }, (_, i) => [i, (i + 1) % m, m]);
    let tot: V3 = [0, 0, 0];
    for (let i = 0; i < m; i++) tot = add3(tot, cross3(sub3(ring[i], c), sub3(ring[(i + 1) % m], c)));
    if (dot3(tot, dir) < 0) { cf = cf.map((f) => [f[0], f[2], f[1]]); tot = mul3(tot, -1); }
    const cn = unit3(tot);
    parts.push({ V: cv, F: cf, N: cv.map(() => cn) });
  }
  return mergeG(parts);
}

export function rrect(w: number, h: number, rIn: number, n = 4): Pt2[] {
  const r = Math.min(rIn, w * 0.5 - 1e-5, h * 0.5 - 1e-5);
  const corners: [number, number, number][] = [
    [w * 0.5 - r, h * 0.5 - r, 0],
    [-w * 0.5 + r, h * 0.5 - r, 90],
    [-w * 0.5 + r, -h * 0.5 + r, 180],
    [w * 0.5 - r, -h * 0.5 + r, 270],
  ];
  const out: Pt2[] = [];
  for (const [cx, cy, a] of corners) {
    for (let k = 0; k < n; k++) {
      const q = ((a + (90 * k) / Math.max(1, n - 1)) * Math.PI) / 180;
      out.push([cx + r * Math.cos(q), cy + r * Math.sin(q)]);
    }
  }
  return out;
}

export function plate(outline: Pt2[], t: number, bev = 0.002, nb = 2, back = false): GeomData {
  const m = outline.length;
  const nrm: Pt2[] = [];
  let ar = 0;
  for (let i = 0; i < m; i++) {
    const nxt = outline[(i + 1) % m], prv = outline[(i + m - 1) % m];
    ar += outline[i][0] * nxt[1] - outline[i][1] * nxt[0];
    const tx = nxt[0] - prv[0], ty = nxt[1] - prv[1];
    const l = Math.max(1e-12, Math.hypot(tx, ty));
    nrm.push([ty / l, -tx / l]);
  }
  if (ar < 0) for (const n of nrm) { n[0] = -n[0]; n[1] = -n[1]; }
  const V: V3[] = [], N: V3[] = [];
  for (let i = 0; i < m; i++) { V.push([outline[i][0], outline[i][1], 0]); N.push([nrm[i][0], nrm[i][1], 0]); }
  for (let k = 0; k <= nb; k++) {
    const a = (Math.PI * 0.5 * k) / nb;
    const c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < m; i++) {
      V.push([outline[i][0] - nrm[i][0] * bev * (1 - c), outline[i][1] - nrm[i][1] * bev * (1 - c), t - bev + bev * s]);
      N.push([nrm[i][0] * c, nrm[i][1] * c, s]);
    }
  }
  let F = gridF(nb + 2, m, false, true, ar < 0);
  const f0 = cross3(sub3(V[F[0][1]], V[F[0][0]]), sub3(V[F[0][2]], V[F[0][0]]));
  if (dot3(f0, N[F[0][0]]) < 0) F = F.map((f) => [f[0], f[2], f[1]]);
  const parts: GeomData[] = [{ V, F, N }];
  const top2: Pt2[] = [];
  const off = (nb + 1) * m;
  for (let i = 0; i < m; i++) top2.push([V[off + i][0], V[off + i][1]]);
  const capF = earClip2D(top2);
  if (capF.length) {
    parts.push({ V: top2.map((p): V3 => [p[0], p[1], t]), F: capF, N: top2.map((): V3 => [0, 0, 1]) });
    if (back) {
      parts.push({ V: top2.map((p): V3 => [p[0], p[1], 0]), F: capF.map((f) => [f[0], f[2], f[1]]), N: top2.map((): V3 => [0, 0, -1]) });
    }
  }
  return mergeG(parts);
}

export function rbox(w: number, h: number, d: number, r = 0.004, n = 3, nb = 2, fr?: Frame3): GeomData {
  const o = rrect(w, h, Math.max(r, 0.0005), n);
  const p = plate(o, d * 0.5, Math.min(r, d * 0.5 - 1e-5), nb);
  const p2: GeomData = {
    V: p.V.map((v) => [v[0], v[1], -v[2]]),
    F: p.F.map((f) => [f[0], f[2], f[1]]),
    N: p.N.map((nv) => [nv[0], nv[1], -nv[2]]),
  };
  const g = mergeG([p, p2]);
  return fr ? place(g, fr) : g;
}

export function lathe(prof: Pt2[], n = 32, axis: 'x' | 'y' | 'z' = 'y', sharp = 40): GeomData {
  const d: Pt2[] = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const dx = prof[i + 1][0] - prof[i][0], dy = prof[i + 1][1] - prof[i][1];
    const l = Math.max(1e-12, Math.hypot(dx, dy));
    d.push([dx / l, dy / l]);
  }
  const runs: number[][] = [];
  let run = [0];
  for (let i = 1; i < prof.length - 1; i++) {
    run.push(i);
    const ang = (Math.acos(Math.max(-1, Math.min(1, d[i - 1][0] * d[i][0] + d[i - 1][1] * d[i][1]))) * 180) / Math.PI;
    if (ang > sharp) { runs.push(run); run = [i]; }
  }
  run.push(prof.length - 1); runs.push(run);

  const ca = Array.from({ length: n }, (_, j) => Math.cos((j * Math.PI * 2) / n));
  const sa = Array.from({ length: n }, (_, j) => Math.sin((j * Math.PI * 2) / n));
  const parts: GeomData[] = [];
  for (const rn of runs) {
    const q = rn.map((idx) => prof[idx]);
    const nn: Pt2[] = q.map((_, i) => {
      let tx: number, ty: number;
      if (q.length === 2) { tx = q[1][0] - q[0][0]; ty = q[1][1] - q[0][1]; }
      else if (i === 0) { tx = q[1][0] - q[0][0]; ty = q[1][1] - q[0][1]; }
      else if (i === q.length - 1) { tx = q[i][0] - q[i - 1][0]; ty = q[i][1] - q[i - 1][1]; }
      else { tx = q[i + 1][0] - q[i - 1][0]; ty = q[i + 1][1] - q[i - 1][1]; }
      const l = Math.max(1e-12, Math.hypot(tx, ty));
      return [ty / l, -tx / l];
    });
    const V: V3[] = [], N: V3[] = [];
    for (let i = 0; i < q.length; i++) {
      for (let j = 0; j < n; j++) {
        V.push([q[i][0] * ca[j], q[i][1], q[i][0] * sa[j]]);
        N.push([nn[i][0] * ca[j], nn[i][1], nn[i][0] * sa[j]]);
      }
    }
    let F = gridF(q.length, n, false, true);
    const f = F[Math.floor(F.length / 2)];
    const c = cross3(sub3(V[f[1]], V[f[0]]), sub3(V[f[2]], V[f[0]]));
    const nSum = add3(add3(N[f[0]], N[f[1]]), N[f[2]]);
    if (dot3(c, nSum) < 0) F = F.map((t) => [t[0], t[2], t[1]]);
    F = F.filter((t) => len3(cross3(sub3(V[t[1]], V[t[0]]), sub3(V[t[2]], V[t[0]]))) > 1e-12);
    parts.push({ V, F, N });
  }
  const g = mergeG(parts);
  if (axis === 'x') return { V: g.V.map((v) => [v[1], v[0], v[2]]), F: g.F.map((f) => [f[0], f[2], f[1]]), N: g.N.map((nv) => [nv[1], nv[0], nv[2]]) };
  if (axis === 'z') return { V: g.V.map((v) => [v[0], v[2], v[1]]), F: g.F.map((f) => [f[0], f[2], f[1]]), N: g.N.map((nv) => [nv[0], nv[2], nv[1]]) };
  return g;
}

export function tube(path: V3[], r: number | number[], n = 8, closed = false, up: V3 = [0, 0, 1], cap = true): GeomData {
  const m = path.length;
  const secs: V3[][] = [];
  for (let i = 0; i < m; i++) {
    const prv = closed ? path[(i + m - 1) % m] : path[Math.max(0, i - 1)];
    const nxt = closed ? path[(i + 1) % m] : path[Math.min(m - 1, i + 1)];
    const t = unit3(sub3(nxt, prv));
    let x = cross3(t, up);
    if (len3(x) < 1e-6) x = cross3(t, [1, 0, 0]);
    x = unit3(x);
    const y = cross3(x, t);
    const ri = Array.isArray(r) ? r[i] : r;
    const ring: V3[] = [];
    for (let j = 0; j < n; j++) {
      const a = (j * Math.PI * 2) / n;
      ring.push(add3(path[i], mul3(add3(mul3(x, Math.cos(a)), mul3(y, Math.sin(a))), ri)));
    }
    secs.push(ring);
  }
  if (closed) {
    let F = gridF(m, n, true, true);
    const V: V3[] = [];
    for (const r0 of secs) for (const p of r0) V.push(p);
    let N = vnorm(V, F);
    let sum = 0;
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) sum += dot3(sub3(secs[i][j], path[i]), N[i * n + j]);
    if (sum < 0) { F = F.map((f) => [f[0], f[2], f[1]]); N = N.map((nv) => mul3(nv, -1)); }
    return { V, F, N };
  }
  return loft(secs, [cap, cap], true);
}

export const shiftG = (g: GeomData, d: V3): GeomData => ({
  V: g.V.map((v) => add3(v, d)), F: g.F.map((f): Tri3 => [...f]), N: g.N.map((n): V3 => [...n]),
});
export const scaleG = (g: GeomData, s: V3): GeomData => ({
  V: g.V.map((v) => [v[0] * s[0], v[1] * s[1], v[2] * s[2]]),
  F: g.F.map((f): Tri3 => [...f]),
  N: g.N.map((n) => unit3([n[0] / s[0], n[1] / s[1], n[2] / s[2]])),
});
export function rotG(g: GeomData, axis: 'x' | 'y' | 'z', deg: number, o: V3 = [0, 0, 0]): GeomData {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const rotV = (v: V3): V3 =>
    axis === 'x' ? [v[0], c * v[1] - s * v[2], s * v[1] + c * v[2]]
      : axis === 'y' ? [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]]
        : [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
  return {
    V: g.V.map((v) => add3(rotV(sub3(v, o)), o)),
    F: g.F.map((f): Tri3 => [...f]),
    N: g.N.map(rotV),
  };
}
