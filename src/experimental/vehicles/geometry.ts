/**
 * Pure TypeScript 3D geometry primitives for parametric rule-based vehicles.
 * Zero Three.js / DOM dependencies — safe in Node, Web Workers, Studio, and headless pipelines.
 *
 * Working frame: `x` forward, `y` left, `z` up (metres).
 * Output conversion to Three.js car frame (`+Z` forward, `+X` left, `+Y` up) uses even permutation `(y, z, x)`.
 */

export type Pt2 = [number, number];
export type V3 = [number, number, number];
export type Tri3 = [number, number, number];

export interface Frame3 {
  R: [V3, V3, V3];
  o: V3;
}

export interface GeomData {
  V: V3[];
  F: Tri3[];
  N: V3[];
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sm = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / Math.max(1e-9, b - a), 0, 1);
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

/** Deterministic mulberry32 PRNG keyed by an integer seed. */
export function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gridF(n: number, m: number, closeU = false, closeV = false, flip = false): Tri3[] {
  const F: Tri3[] = [];
  const ni = closeU ? n : n - 1;
  const mj = closeV ? m : m - 1;
  for (let i = 0; i < ni; i++) {
    const i1 = (i + 1) % n;
    for (let j = 0; j < mj; j++) {
      const j1 = (j + 1) % m;
      const a = i * m + j, b = i1 * m + j, c = i1 * m + j1, d = i * m + j1;
      if (flip) F.push([a, c, b], [a, d, c]);
      else F.push([a, b, c], [a, c, d]);
    }
  }
  return F;
}

function vnorm(V: V3[], F: Tri3[]): V3[] {
  const N: V3[] = V.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const n = cross3(sub3(V[b], V[a]), sub3(V[c], V[a]));
    N[a][0] += n[0]; N[a][1] += n[1]; N[a][2] += n[2];
    N[b][0] += n[0]; N[b][1] += n[1]; N[b][2] += n[2];
    N[c][0] += n[0]; N[c][1] += n[1]; N[c][2] += n[2];
  }
  return N.map((n) => (len3(n) > 1e-12 ? unit3(n) : [0, 0, 1]));
}

export function mergeG(parts: GeomData[]): GeomData {
  const V: V3[] = [], F: Tri3[] = [], N: V3[] = [];
  let off = 0;
  for (const g of parts) {
    for (let i = 0; i < g.V.length; i++) { V.push(g.V[i]); N.push(g.N[i]); }
    for (let i = 0; i < g.F.length; i++) F.push([g.F[i][0] + off, g.F[i][1] + off, g.F[i][2] + off]);
    off += g.V.length;
  }
  return { V, F, N };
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
    F: g.F.map((f): Tri3 => [f[0], f[1], f[2]]),
    N: g.N.map(mulR),
  };
}

export const shiftG = (g: GeomData, d: V3): GeomData => ({
  V: g.V.map((v) => add3(v, d)),
  F: g.F.map((f): Tri3 => [f[0], f[1], f[2]]),
  N: g.N.map((n): V3 => [n[0], n[1], n[2]]),
});

export const scaleG = (g: GeomData, s: V3): GeomData => ({
  V: g.V.map((v) => [v[0] * s[0], v[1] * s[1], v[2] * s[2]]),
  F: g.F.map((f): Tri3 => [f[0], f[1], f[2]]),
  N: g.N.map((n) => unit3([n[0] / s[0], n[1] / s[1], n[2] / s[2]])),
});

export function rotG(g: GeomData, axis: 'x' | 'y' | 'z', deg: number, o: V3 = [0, 0, 0]): GeomData {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const rotV = (v: V3): V3 =>
    axis === 'x' ? [v[0], c * v[1] - s * v[2], s * v[1] + c * v[2]]
      : axis === 'y' ? [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]]
        : [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
  return {
    V: g.V.map((v) => add3(rotV(sub3(v, o)), o)),
    F: g.F.map((f): Tri3 => [f[0], f[1], f[2]]),
    N: g.N.map(rotV),
  };
}

/** Loft a closed/open sequence of equal-length 3D rings with outward-verified winding and optional end caps. */
export function loft(secs: V3[][], cap: [boolean, boolean] = [true, true], closed = true): GeomData {
  const n = secs.length;
  const m = secs[0].length;
  const V: V3[] = [];
  for (const r of secs) for (const p of r) V.push([p[0], p[1], p[2]]);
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
    if (!on || n < 2) continue;
    const ring = secs[k];
    const c: V3 = [0, 0, 0];
    for (const p of ring) { c[0] += p[0] / m; c[1] += p[1] / m; c[2] += p[2] / m; }
    const nb = secs[k === 0 ? 1 : n - 2];
    const nc: V3 = [0, 0, 0];
    for (const p of nb) { nc[0] += p[0] / m; nc[1] += p[1] / m; nc[2] += p[2] / m; }
    const dir = sub3(c, nc);
    const cv: V3[] = [...ring.map((p): V3 => [p[0], p[1], p[2]]), c];
    let cf: Tri3[] = Array.from({ length: m }, (_, i) => [i, (i + 1) % m, m]);
    let tot: V3 = [0, 0, 0];
    for (let i = 0; i < m; i++) tot = add3(tot, cross3(sub3(ring[i], c), sub3(ring[(i + 1) % m], c)));
    if (dot3(tot, dir) < 0) { cf = cf.map((f) => [f[0], f[2], f[1]]); tot = mul3(tot, -1); }
    const cn = len3(tot) > 1e-12 ? unit3(tot) : unit3(len3(dir) > 1e-12 ? dir : [1, 0, 0]);
    parts.push({ V: cv, F: cf, N: cv.map(() => cn) });
  }
  return mergeG(parts);
}

/** Generate a strictly convex rounded rectangle outline in CCW order. */
export function rrect(w: number, h: number, rIn: number, n = 3): Pt2[] {
  const r = Math.max(1e-4, Math.min(rIn, w * 0.5 - 1e-4, h * 0.5 - 1e-4));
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

/** Extrude a convex CCW outline from `z = 0` to `z = t` with rounded top bevel. */
export function plate(outline: Pt2[], t: number, bev = 0.004, nb = 2): GeomData {
  const m = outline.length;
  const nrm: Pt2[] = [];
  for (let i = 0; i < m; i++) {
    const nxt = outline[(i + 1) % m], prv = outline[(i + m - 1) % m];
    const tx = nxt[0] - prv[0], ty = nxt[1] - prv[1];
    const l = Math.max(1e-12, Math.hypot(tx, ty));
    nrm.push([ty / l, -tx / l]);
  }
  const V: V3[] = [], N: V3[] = [];
  for (let i = 0; i < m; i++) { V.push([outline[i][0], outline[i][1], 0]); N.push([nrm[i][0], nrm[i][1], 0]); }
  for (let k = 0; k <= nb; k++) {
    const a = (Math.PI * 0.5 * k) / nb;
    const c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < m; i++) {
      V.push([
        outline[i][0] - nrm[i][0] * bev * (1 - c),
        outline[i][1] - nrm[i][1] * bev * (1 - c),
        t - bev + bev * s,
      ]);
      N.push([nrm[i][0] * c, nrm[i][1] * c, s]);
    }
  }
  let F = gridF(nb + 2, m, false, true);
  const f0 = cross3(sub3(V[F[0][1]], V[F[0][0]]), sub3(V[F[0][2]], V[F[0][0]]));
  if (dot3(f0, N[F[0][0]]) < 0) F = F.map((f) => [f[0], f[2], f[1]]);
  const parts: GeomData[] = [{ V, F, N }];
  const off = (nb + 1) * m;
  const capV: V3[] = [[0, 0, t]];
  const capN: V3[] = [[0, 0, 1]];
  const capF: Tri3[] = [];
  for (let i = 0; i < m; i++) {
    capV.push([V[off + i][0], V[off + i][1], t]);
    capN.push([0, 0, 1]);
    capF.push([0, 1 + i, 1 + ((i + 1) % m)]);
  }
  parts.push({ V: capV, F: capF, N: capN });
  return mergeG(parts);
}

/** Rounded chamfered box centered at frame origin. */
export function rbox(w: number, h: number, d: number, r = 0.02, n = 2, nb = 1, fr?: Frame3): GeomData {
  const safeW = Math.max(0.008, w);
  const safeH = Math.max(0.008, h);
  const safeD = Math.max(0.008, d);
  const cr = Math.min(Math.max(0.001, r), safeW * 0.45, safeH * 0.45, safeD * 0.45);
  const o = rrect(safeW, safeH, cr, n);
  const p = plate(o, safeD * 0.5, cr, nb);
  const p2: GeomData = {
    V: p.V.map((v) => [v[0], v[1], -v[2]]),
    F: p.F.map((f) => [f[0], f[2], f[1]]),
    N: p.N.map((nv) => [nv[0], nv[1], -nv[2]]),
  };
  const g = mergeG([p, p2]);
  return fr ? place(g, fr) : g;
}

/** Axis-symmetric revolved profile (`[radius, axial]` pairs) with crisp creases above `sharp` degrees. */
export function lathe(prof: Pt2[], n = 20, axis: 'x' | 'y' | 'z' = 'y', sharp = 42): GeomData {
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
    const ang = (Math.acos(clamp(d[i - 1][0] * d[i][0] + d[i - 1][1] * d[i][1], -1, 1)) * 180) / Math.PI;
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
      if (q.length === 2 || i === 0) { tx = q[1][0] - q[0][0]; ty = q[1][1] - q[0][1]; }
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
    if (F.length) parts.push({ V, F, N });
  }
  const g = mergeG(parts);
  if (axis === 'x') return { V: g.V.map((v) => [v[1], v[0], v[2]]), F: g.F.map((f) => [f[0], f[2], f[1]]), N: g.N.map((nv) => [nv[1], nv[0], nv[2]]) };
  if (axis === 'z') return { V: g.V.map((v) => [v[0], v[2], v[1]]), F: g.F.map((f) => [f[0], f[2], f[1]]), N: g.N.map((nv) => [nv[0], nv[2], nv[1]]) };
  return g;
}

/** Sweep a circular tube along a 3D polyline. */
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

/** Generate a rounded cross-section ring in the `(y, z)` plane at station `x` (tumblehome-aware). */
export function stationRing(
  x: number,
  halfWBottom: number,
  halfWTop: number,
  zBottom: number,
  zTop: number,
  cornerBot = 0.08,
  cornerTop = 0.14,
  crown = 0.02,
  beltRatio = 0.52,
): V3[] {
  const zb = zBottom;
  const zm = lerp(zBottom, zTop, beltRatio);
  const zt = zTop;
  const hb = Math.max(0.05, halfWBottom);
  const ht = Math.max(0.05, halfWTop);
  const hm = lerp(hb, ht, 0.18) + 0.025; // subtle sculpted door/fender shoulder swell!
  const cb = Math.min(cornerBot, hb * 0.45, (zTop - zBottom) * 0.35);
  const ct = Math.min(cornerTop, ht * 0.45, (zTop - zBottom) * 0.35);
  return [
    [x, 0, zb],
    [x, hb - cb, zb],
    [x, hb, zb + cb],
    [x, hm, zm],
    [x, ht, zt - ct],
    [x, ht - ct, zt],
    [x, 0, zt + crown],
    [x, -(ht - ct), zt],
    [x, -ht, zt - ct],
    [x, -hm, zm],
    [x, -hb, zb + cb],
    [x, -(hb - cb), zb],
  ];
}
