/**
 * Where two shapes touch: closest points (GJK), the axis of least overlap (SAT) and up to a handful of contact points
 * by clipping faces. Shapes arrive as {@link Proxy}s: corners and faces already in world space.
 */
import type { Hull } from './hull';
import { matrix, rotate, square } from './math';
import type { TriangleSet } from './mesh';
import { BOX, CAPSULE, HULL, SPHERE, type Solid } from './shapes';

export class Proxy {
  readonly count: number;
  readonly faces: number;
  /** World corners, face normals and face offsets (n · x = d). */
  readonly v: Float64Array;
  readonly n: Float64Array;
  readonly d: Float64Array;
  cx = 0;
  cy = 0;
  cz = 0;
  /** Exact box, without margin: min then max. */
  readonly box = new Float64Array(6);

  constructor(readonly type: number, readonly radius: number, readonly hull: Hull, readonly half: readonly number[] = [0, 0, 0], private readonly center: readonly number[] = [0, 0, 0]) {
    this.count = hull.verts.length / 3;
    this.faces = hull.normals.length / 3;
    this.v = new Float64Array(hull.verts.length);
    this.n = new Float64Array(hull.normals.length);
    this.d = new Float64Array(this.faces);
  }

  static of(s: Solid): Proxy {
    return new Proxy(s.type, s.radius, s.hull, s.half, s.center);
  }

  /** Put the shape's frame at a world point p[i…] with rotation q[k…]. */
  place(p: ArrayLike<number>, i: number, q: ArrayLike<number>, k: number): void {
    const { v, n, d, hull, box, radius } = this, { verts, normals } = hull, x = p[i], y = p[i + 1], z = p[i + 2];
    matrix(q, k, TURN, 0);
    const a = TURN[0], b = TURN[1], c = TURN[2], e = TURN[3], f = TURN[4], g = TURN[5], l = TURN[6], m = TURN[7], o = TURN[8];
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let j = 0; j < v.length; j += 3) {
      const r = verts[j], s = verts[j + 1], t = verts[j + 2];
      const u = (v[j] = a * r + b * s + c * t + x), w = (v[j + 1] = e * r + f * s + g * t + y), h = (v[j + 2] = l * r + m * s + o * t + z);
      if (u < x0) x0 = u;
      if (w < y0) y0 = w;
      if (h < z0) z0 = h;
      if (u > x1) x1 = u;
      if (w > y1) y1 = w;
      if (h > z1) z1 = h;
    }
    box[0] = x0 - radius;
    box[1] = y0 - radius;
    box[2] = z0 - radius;
    box[3] = x1 + radius;
    box[4] = y1 + radius;
    box[5] = z1 + radius;
    for (let at = 0; at < d.length; at++) {
      const j = at * 3, w = hull.faceVerts[hull.faceStart[at]] * 3, r = normals[j], s = normals[j + 1], t = normals[j + 2];
      n[j] = a * r + b * s + c * t;
      n[j + 1] = e * r + f * s + g * t;
      n[j + 2] = l * r + m * s + o * t;
      d[at] = n[j] * v[w] + n[j + 1] * v[w + 1] + n[j + 2] * v[w + 2];
    }
    const [r, s, t] = this.center;
    this.cx = a * r + b * s + c * t + x;
    this.cy = e * r + f * s + g * t + y;
    this.cz = l * r + m * s + o * t + z;
  }
}
const TURN = new Float64Array(9);

/** Contact points of one flat patch. The normal points from the first shape to the second. */
export class Patch {
  nx = 0;
  ny = 0;
  nz = 0;
  count = 0;
  readonly p = new Float64Array(3 * 80);
  readonly sep = new Float64Array(80);
  readonly id = new Int32Array(80);

  add(x: number, y: number, z: number, sep: number, id: number): void {
    const k = this.count++;
    this.p[k * 3] = x;
    this.p[k * 3 + 1] = y;
    this.p[k * 3 + 2] = z;
    this.sep[k] = sep;
    this.id[k] = id;
  }

  flip(): void {
    this.nx = -this.nx;
    this.ny = -this.ny;
    this.nz = -this.nz;
  }

  deepest(): number {
    let k = 0;
    for (let i = 1; i < this.count; i++) if (this.sep[i] < this.sep[k]) k = i;
    return k;
  }
}

// ---- Closest points between two sets of corners ----

/** What {@link gjk} found: the closest point on each. */
export const near = { ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0 };
const SX = new Float64Array(12);
const IA = new Int32Array(4);
const IB = new Int32Array(4);
const L = new Float64Array(4);
const T = { size: 0, x: 0, y: 0, z: 0 };
const KEEP = new Int32Array(4);

function keep(n: number): void {
  for (let i = 0; i < n; i++) {
    const k = KEEP[i];
    if (k === i) continue;
    SX[i * 3] = SX[k * 3];
    SX[i * 3 + 1] = SX[k * 3 + 1];
    SX[i * 3 + 2] = SX[k * 3 + 2];
    IA[i] = IA[k];
    IB[i] = IB[k];
  }
  T.size = n;
}

const W = new Float64Array(3);
/** Weights of the point of triangle (a, b, c) of the simplex nearest the origin; returns its squared distance. */
function onTriangle(a: number, b: number, c: number): number {
  const ax = SX[a * 3], ay = SX[a * 3 + 1], az = SX[a * 3 + 2];
  const ux = SX[b * 3] - ax, uy = SX[b * 3 + 1] - ay, uz = SX[b * 3 + 2] - az;
  const vx = SX[c * 3] - ax, vy = SX[c * 3 + 1] - ay, vz = SX[c * 3 + 2] - az;
  const d1 = -(ux * ax + uy * ay + uz * az), d2 = -(vx * ax + vy * ay + vz * az);
  let s = 0, t = 0;
  if (d1 <= 0 && d2 <= 0) s = t = 0;
  else {
    const uu = ux * ux + uy * uy + uz * uz, vv = vx * vx + vy * vy + vz * vz, uv = ux * vx + uy * vy + uz * vz;
    const d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv;
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) s = 1;
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) s = d1 / (d1 - d3);
    else if (d6 >= 0 && d5 <= d6) t = 1;
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) t = d2 / (d2 - d6);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      t = (d4 - d3) / (d4 - d3 + (d5 - d6));
      s = 1 - t;
    } else {
      const k = 1 / (va + vb + vc);
      s = vb * k;
      t = vc * k;
    }
  }
  W[0] = 1 - s - t;
  W[1] = s;
  W[2] = t;
  const x = ax + s * ux + t * vx, y = ay + s * uy + t * vy, z = az + s * uz + t * vz;
  return x * x + y * y + z * z;
}

/** Shrinks the simplex to the part nearest the origin. False when the origin is inside. */
function nearest(): boolean {
  if (T.size === 1) L[0] = 1;
  else if (T.size === 2) {
    const dx = SX[3] - SX[0], dy = SX[4] - SX[1], dz = SX[5] - SX[2], dd = dx * dx + dy * dy + dz * dz;
    const t = dd > 0 ? -(SX[0] * dx + SX[1] * dy + SX[2] * dz) / dd : 0;
    if (t <= 0 || t >= 1) {
      KEEP[0] = t <= 0 ? 0 : 1;
      keep(1);
      L[0] = 1;
    } else {
      L[0] = 1 - t;
      L[1] = t;
    }
  } else {
    let a = 0, b = 1, c = 2;
    if (T.size === 4) {
      let best = Infinity, wa = 0, wb = 0, wc = 0;
      for (let f = 0; f < 4; f++) {
        const i = f === 0 ? 1 : 0, j = f <= 1 ? 2 : 1, k = f === 3 ? 2 : 3;
        // Is the origin on the far side of face (i, j, k) from corner f?
        const ux = SX[j * 3] - SX[i * 3], uy = SX[j * 3 + 1] - SX[i * 3 + 1], uz = SX[j * 3 + 2] - SX[i * 3 + 2];
        const vx = SX[k * 3] - SX[i * 3], vy = SX[k * 3 + 1] - SX[i * 3 + 1], vz = SX[k * 3 + 2] - SX[i * 3 + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const so = -(nx * SX[i * 3] + ny * SX[i * 3 + 1] + nz * SX[i * 3 + 2]);
        const sf = nx * (SX[f * 3] - SX[i * 3]) + ny * (SX[f * 3 + 1] - SX[i * 3 + 1]) + nz * (SX[f * 3 + 2] - SX[i * 3 + 2]);
        const flat = sf * sf <= 1e-24 * (nx * nx + ny * ny + nz * nz) * (1 + square(SX[f * 3]) + square(SX[f * 3 + 1]) + square(SX[f * 3 + 2]));
        if (!flat && so * sf >= 0) continue;
        const d = onTriangle(i, j, k);
        if (d < best) {
          best = d;
          a = i;
          b = j;
          c = k;
          wa = W[0];
          wb = W[1];
          wc = W[2];
        }
      }
      if (best === Infinity) return false;
      W[0] = wa;
      W[1] = wb;
      W[2] = wc;
    } else onTriangle(a, b, c);
    let n = 0;
    const at = [a, b, c];
    for (let i = 0; i < 3; i++)
      if (W[i] > 0) {
        KEEP[n] = at[i];
        L[n++] = W[i];
      }
    keep(n);
  }
  T.x = T.y = T.z = 0;
  for (let i = 0; i < T.size; i++) {
    T.x += L[i] * SX[i * 3];
    T.y += L[i] * SX[i * 3 + 1];
    T.z += L[i] * SX[i * 3 + 2];
  }
  return true;
}

/**
 * Distance between the hulls of `na` corners in `a` (moved by o) and `nb` in `b`, 0 when they overlap. The closest
 * points are left in {@link near}.
 */
export function gjk(a: ArrayLike<number>, na: number, ox: number, oy: number, oz: number, b: ArrayLike<number>, nb: number): number {
  IA[0] = IB[0] = 0;
  SX[0] = a[0] + ox - b[0];
  SX[1] = a[1] + oy - b[1];
  SX[2] = a[2] + oz - b[2];
  T.size = 1;
  let last = Infinity;
  for (let turn = 0; turn < 48; turn++) {
    if (!nearest()) return 0;
    const vx = T.x, vy = T.y, vz = T.z, vv = vx * vx + vy * vy + vz * vz;
    if (vv < 1e-18) return 0;
    // No progress: as close as rounding allows.
    if (vv >= last) break;
    last = vv;
    let i = 0, j = 0, lo = Infinity, hi = -Infinity;
    for (let k = 0; k < na; k++) {
      const s = a[k * 3] * vx + a[k * 3 + 1] * vy + a[k * 3 + 2] * vz;
      if (s < lo) {
        lo = s;
        i = k;
      }
    }
    for (let k = 0; k < nb; k++) {
      const s = b[k * 3] * vx + b[k * 3 + 1] * vy + b[k * 3 + 2] * vz;
      if (s > hi) {
        hi = s;
        j = k;
      }
    }
    if (vv - (lo - hi + ox * vx + oy * vy + oz * vz) <= 1e-10 * vv) break;
    let known = false;
    for (let k = 0; k < T.size; k++) if (IA[k] === i && IB[k] === j) known = true;
    if (known) break;
    const s = T.size++;
    IA[s] = i;
    IB[s] = j;
    SX[s * 3] = a[i * 3] + ox - b[j * 3];
    SX[s * 3 + 1] = a[i * 3 + 1] + oy - b[j * 3 + 1];
    SX[s * 3 + 2] = a[i * 3 + 2] + oz - b[j * 3 + 2];
  }
  near.ax = near.ay = near.az = near.bx = near.by = near.bz = 0;
  for (let k = 0; k < T.size; k++) {
    const i = IA[k] * 3, j = IB[k] * 3;
    near.ax += L[k] * (a[i] + ox);
    near.ay += L[k] * (a[i + 1] + oy);
    near.az += L[k] * (a[i + 2] + oz);
    near.bx += L[k] * b[j];
    near.by += L[k] * b[j + 1];
    near.bz += L[k] * b[j + 2];
  }
  const x = near.ax - near.bx, y = near.ay - near.by, z = near.az - near.bz;
  return Math.sqrt(x * x + y * y + z * z);
}

// ---- Clipping ----

let P = new Float64Array(3 * 160);
let Q = new Float64Array(3 * 160);
let PI = new Int32Array(160);
let QI = new Int32Array(160);

/**
 * Cut the face of `inc` that looks at face f of `ref` down to what lies over it, and add what is within `margin`.
 * The patch normal is left alone.
 */
function clip(ref: Proxy, f: number, inc: Proxy, margin: number, out: Patch): void {
  const nx = ref.n[f * 3], ny = ref.n[f * 3 + 1], nz = ref.n[f * 3 + 2];
  let g = 0, low = Infinity;
  for (let i = 0; i < inc.faces; i++) {
    const s = nx * inc.n[i * 3] + ny * inc.n[i * 3 + 1] + nz * inc.n[i * 3 + 2];
    if (s < low - 1e-9) {
      low = s;
      g = i;
    }
  }
  let n = 0;
  for (let i = inc.hull.faceStart[g]; i < inc.hull.faceStart[g + 1]; i++) {
    const v = inc.hull.faceVerts[i] * 3;
    P[n * 3] = inc.v[v];
    P[n * 3 + 1] = inc.v[v + 1];
    P[n * 3 + 2] = inc.v[v + 2];
    PI[n++] = v / 3;
  }
  const from = ref.hull.faceStart[f], to = ref.hull.faceStart[f + 1];
  for (let e = from; e < to && n; e++) {
    const a = ref.hull.faceVerts[e] * 3, b = ref.hull.faceVerts[e + 1 < to ? e + 1 : from] * 3;
    const ex = ref.v[b] - ref.v[a], ey = ref.v[b + 1] - ref.v[a + 1], ez = ref.v[b + 2] - ref.v[a + 2];
    const sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx;
    const sd = sx * ref.v[a] + sy * ref.v[a + 1] + sz * ref.v[a + 2];
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = i + 1 < n ? i + 1 : 0;
      const di = sx * P[i * 3] + sy * P[i * 3 + 1] + sz * P[i * 3 + 2] - sd;
      const dj = sx * P[j * 3] + sy * P[j * 3 + 1] + sz * P[j * 3 + 2] - sd;
      if (di <= 0) {
        Q[m * 3] = P[i * 3];
        Q[m * 3 + 1] = P[i * 3 + 1];
        Q[m * 3 + 2] = P[i * 3 + 2];
        QI[m++] = PI[i];
      }
      if ((di < 0 && dj > 0) || (di > 0 && dj < 0)) {
        const t = di / (di - dj);
        Q[m * 3] = P[i * 3] + t * (P[j * 3] - P[i * 3]);
        Q[m * 3 + 1] = P[i * 3 + 1] + t * (P[j * 3 + 1] - P[i * 3 + 1]);
        Q[m * 3 + 2] = P[i * 3 + 2] + t * (P[j * 3 + 2] - P[i * 3 + 2]);
        QI[m++] = (64 + (e - from) * 32 + (di < 0 ? 16 : 0) + (PI[di < 0 ? i : j] & 15)) & 1023;
      }
    }
    n = m;
    [P, Q] = [Q, P];
    [PI, QI] = [QI, PI];
  }
  for (let i = 0; i < n; i++) {
    const s = nx * P[i * 3] + ny * P[i * 3 + 1] + nz * P[i * 3 + 2] - ref.d[f];
    if (s <= margin) out.add(P[i * 3] - nx * s * 0.5, P[i * 3 + 1] - ny * s * 0.5, P[i * 3 + 2] - nz * s * 0.5, s, PI[i]);
  }
}

/** The part of a round shape's middle line over face f of `ref`: up to two points. */
function clipRound(r: Proxy, ref: Proxy, f: number, margin: number, out: Patch): void {
  const nx = ref.n[f * 3], ny = ref.n[f * 3 + 1], nz = ref.n[f * 3 + 2], v = r.v, two = r.count > 1;
  const dx = two ? v[3] - v[0] : 0, dy = two ? v[4] - v[1] : 0, dz = two ? v[5] - v[2] : 0;
  let lo = 0, hi = 1;
  const from = ref.hull.faceStart[f], to = ref.hull.faceStart[f + 1];
  for (let e = from; e < to; e++) {
    const a = ref.hull.faceVerts[e] * 3, b = ref.hull.faceVerts[e + 1 < to ? e + 1 : from] * 3;
    const ex = ref.v[b] - ref.v[a], ey = ref.v[b + 1] - ref.v[a + 1], ez = ref.v[b + 2] - ref.v[a + 2];
    const sx = ey * nz - ez * ny, sy = ez * nx - ex * nz, sz = ex * ny - ey * nx;
    const at = sx * (v[0] - ref.v[a]) + sy * (v[1] - ref.v[a + 1]) + sz * (v[2] - ref.v[a + 2]), by = sx * dx + sy * dy + sz * dz;
    if (by > 1e-12) hi = Math.min(hi, -at / by);
    else if (by < -1e-12) lo = Math.max(lo, -at / by);
    else if (at > 1e-9) return;
  }
  if (lo > hi) return;
  for (let k = 0; k < (two && hi - lo > 1e-6 ? 2 : 1); k++) {
    const t = k ? hi : lo, x = v[0] + t * dx, y = v[1] + t * dy, z = v[2] + t * dz;
    const s = nx * x + ny * y + nz * z - ref.d[f] - r.radius;
    if (s <= margin) out.add(x - nx * (r.radius + s * 0.5), y - ny * (r.radius + s * 0.5), z - nz * (r.radius + s * 0.5), s, k);
  }
}

const E = new Float64Array(6);
/** Closest points of two segments p + s·d (0 ≤ s ≤ 1), written to E. */
function segments(
  px: number, py: number, pz: number, ax: number, ay: number, az: number, qx: number, qy: number, qz: number, bx: number, by: number, bz: number,
): void {
  const rx = px - qx, ry = py - qy, rz = pz - qz;
  const aa = ax * ax + ay * ay + az * az, bb = bx * bx + by * by + bz * bz, f = bx * rx + by * ry + bz * rz;
  const clamp = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  let s = 0, t = 0;
  if (aa <= 1e-18) t = bb > 1e-18 ? clamp(f / bb) : 0;
  else {
    const c = ax * rx + ay * ry + az * rz;
    if (bb <= 1e-18) s = clamp(-c / aa);
    else {
      const b = ax * bx + ay * by + az * bz, det = aa * bb - b * b;
      s = det > 1e-12 * aa * bb ? clamp((b * f - c * bb) / det) : 0;
      t = (b * s + f) / bb;
      if (t < 0 || t > 1) {
        t = clamp(t);
        s = clamp((b * t - c) / aa);
      }
    }
  }
  E[0] = px + s * ax;
  E[1] = py + s * ay;
  E[2] = pz + s * az;
  E[3] = qx + t * bx;
  E[4] = qy + t * by;
  E[5] = qz + t * bz;
}

// ---- Pairs of convex shapes ----

function roundRound(a: Proxy, b: Proxy, margin: number, out: Patch): void {
  const u = a.v, w = b.v, two = a.count > 1 && b.count > 1;
  const ax = a.count > 1 ? u[3] - u[0] : 0, ay = a.count > 1 ? u[4] - u[1] : 0, az = a.count > 1 ? u[5] - u[2] : 0;
  const bx = b.count > 1 ? w[3] - w[0] : 0, by = b.count > 1 ? w[4] - w[1] : 0, bz = b.count > 1 ? w[5] - w[2] : 0;
  segments(u[0], u[1], u[2], ax, ay, az, w[0], w[1], w[2], bx, by, bz);
  let x = E[3] - E[0], y = E[4] - E[1], z = E[5] - E[2];
  const d = Math.sqrt(x * x + y * y + z * z), r = a.radius + b.radius;
  if (d - r > margin) return;
  if (d > 1e-9) {
    x /= d;
    y /= d;
    z /= d;
  } else {
    // Middle lines cross: part them square to both, or upwards.
    x = ay * bz - az * by;
    y = az * bx - ax * bz;
    z = ax * by - ay * bx;
    const l = Math.sqrt(x * x + y * y + z * z);
    if (l > 1e-9) {
      x /= l;
      y /= l;
      z /= l;
    } else {
      x = z = 0;
      y = 1;
    }
  }
  out.nx = x;
  out.ny = y;
  out.nz = z;
  if (two) {
    // Side by side, one point can't keep them from rocking: use both ends of the stretch they share.
    const aa = ax * ax + ay * ay + az * az, bb = bx * bx + by * by + bz * bz, ab = ax * bx + ay * by + az * bz;
    if (ab * ab > 0.998 * aa * bb) {
      const s0 = ((w[0] - u[0]) * ax + (w[1] - u[1]) * ay + (w[2] - u[2]) * az) / aa, s1 = s0 + ab / aa;
      const lo = Math.max(0, Math.min(s0, s1)), hi = Math.min(1, Math.max(s0, s1));
      if (hi - lo > 0.05) {
        for (let k = 0; k < 2; k++) {
          const s = k ? hi : lo, t = (s - s0) / (s1 - s0);
          const px = u[0] + s * ax, py = u[1] + s * ay, pz = u[2] + s * az;
          const sep = (w[0] + t * bx - px) * x + (w[1] + t * by - py) * y + (w[2] + t * bz - pz) * z - r;
          if (sep <= margin) out.add(px + x * (a.radius + sep * 0.5), py + y * (a.radius + sep * 0.5), pz + z * (a.radius + sep * 0.5), sep, 1 + k);
        }
        if (out.count) return;
      }
    }
  }
  const sep = d - r;
  out.add(E[0] + x * (a.radius + sep * 0.5), E[1] + y * (a.radius + sep * 0.5), E[2] + z * (a.radius + sep * 0.5), sep, 0);
}

/** The face of `h` that a round shape's middle is least inside. */
function shallowest(r: Proxy, h: Proxy): number {
  let best = -Infinity, at = 0;
  for (let f = 0; f < h.faces; f++) {
    let low = Infinity;
    for (let i = 0; i < r.count; i++) low = Math.min(low, h.n[f * 3] * r.v[i * 3] + h.n[f * 3 + 1] * r.v[i * 3 + 1] + h.n[f * 3 + 2] * r.v[i * 3 + 2]);
    if (low - h.d[f] > best) {
      best = low - h.d[f];
      at = f;
    }
  }
  return at;
}

function roundHull(r: Proxy, h: Proxy, margin: number, out: Patch): void {
  const d = gjk(r.v, r.count, 0, 0, 0, h.v, h.count);
  if (d - r.radius > margin) return;
  if (d <= 1e-7) {
    const f = shallowest(r, h);
    out.nx = -h.n[f * 3];
    out.ny = -h.n[f * 3 + 1];
    out.nz = -h.n[f * 3 + 2];
    clipRound(r, h, f, margin, out);
    return;
  }
  const x = (near.bx - near.ax) / d, y = (near.by - near.ay) / d, z = (near.bz - near.az) / d;
  out.nx = x;
  out.ny = y;
  out.nz = z;
  if (r.count > 1) {
    for (let f = 0; f < h.faces; f++) {
      if (h.n[f * 3] * x + h.n[f * 3 + 1] * y + h.n[f * 3 + 2] * z > -0.9999) continue;
      out.nx = -h.n[f * 3];
      out.ny = -h.n[f * 3 + 1];
      out.nz = -h.n[f * 3 + 2];
      clipRound(r, h, f, margin, out);
      if (out.count) return;
    }
  }
  const s = d - r.radius;
  out.add(near.ax + x * (r.radius + s * 0.5), near.ay + y * (r.radius + s * 0.5), near.az + z * (r.radius + s * 0.5), s, 2);
}

/** Faces win over edges, and the first shape's over the second's, unless clearly worse: contacts then stay put. */
const FACE_WINS = 0.002;
const S = { sep: 0, at: 0, i: 0, j: 0, x: 0, y: 0, z: 0 };

/** The face of `a` that `b` is furthest outside of. */
function faceAxis(a: Proxy, b: Proxy, margin: number): boolean {
  S.sep = -Infinity;
  for (let f = 0; f < a.faces; f++) {
    const x = a.n[f * 3], y = a.n[f * 3 + 1], z = a.n[f * 3 + 2];
    let low = Infinity;
    for (let i = 0; i < b.v.length; i += 3) {
      const s = x * b.v[i] + y * b.v[i + 1] + z * b.v[i + 2];
      if (s < low) low = s;
    }
    if (low - a.d[f] > S.sep) {
      S.sep = low - a.d[f];
      S.at = f;
      if (S.sep > margin) return false;
    }
  }
  return true;
}

function hullHull(a: Proxy, b: Proxy, margin: number, out: Patch): void {
  if (!faceAxis(a, b, margin)) return;
  const sa = S.sep, fa = S.at;
  if (!faceAxis(b, a, margin)) return;
  const sb = S.sep, fb = S.at;
  S.sep = -Infinity;
  if (a.type === BOX && b.type === BOX) {
    if (!boxEdges(a, b, margin)) return;
  } else if (!hullEdges(a, b, margin)) return;
  if (S.sep > Math.max(sa, sb) + FACE_WINS) {
    out.nx = S.x;
    out.ny = S.y;
    out.nz = S.z;
    const { sep } = S;
    if (!lying(a, b, margin, out)) out.add((E[0] + E[3]) / 2, (E[1] + E[4]) / 2, (E[2] + E[5]) / 2, sep, 1023);
    return;
  }
  if (sb > sa + FACE_WINS) {
    out.nx = -b.n[fb * 3];
    out.ny = -b.n[fb * 3 + 1];
    out.nz = -b.n[fb * 3 + 2];
    clip(b, fb, a, margin, out);
    for (let i = 0; i < out.count; i++) out.id[i] |= 1024;
  } else {
    out.nx = a.n[fa * 3];
    out.ny = a.n[fa * 3 + 1];
    out.nz = a.n[fa * 3 + 2];
    clip(a, fa, b, margin, out);
  }
}

/** A side this square to the push, or squarer, counts as lying on the other shape. */
const FACING = 0.97;

/** The side of `a` most square to a direction, into {@link S}: its number and the cosine. */
function lookAlong(a: Proxy, x: number, y: number, z: number): void {
  S.sep = -1;
  for (let f = 0; f < a.faces; f++) {
    const s = a.n[f * 3] * x + a.n[f * 3 + 1] * y + a.n[f * 3 + 2] * z;
    if (s <= S.sep) continue;
    S.sep = s;
    S.at = f;
  }
}

/**
 * Two rods that cross touch edge to edge by the numbers, but really where one's side lies on the other. One point there
 * would jump from edge to edge as they rock, and they would never lie still.
 */
function lying(a: Proxy, b: Proxy, margin: number, out: Patch): boolean {
  lookAlong(a, out.nx, out.ny, out.nz);
  const sa = S.sep, fa = S.at;
  lookAlong(b, -out.nx, -out.ny, -out.nz);
  const flip = S.sep > sa + FACE_WINS, facing = flip ? S.sep : sa;
  if (facing < FACING) return false;
  if (flip) clip(b, S.at, a, margin, out);
  else clip(a, fa, b, margin, out);
  for (let i = 0; i < out.count; i++) {
    // Measured along the push, not along the side: never more than the whole overlap.
    out.sep[i] /= facing;
    if (flip) out.id[i] |= 1024;
  }
  return out.count > 0;
}

/** The nine edge-by-edge axes of two boxes. Leaves the best in S and the touching points of those edges in E. */
function boxEdges(a: Proxy, b: Proxy, margin: number): boolean {
  const dx = b.cx - a.cx, dy = b.cy - a.cy, dz = b.cz - a.cz;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const p = i * 6, q = j * 6;
      let x = a.n[p + 1] * b.n[q + 2] - a.n[p + 2] * b.n[q + 1];
      let y = a.n[p + 2] * b.n[q] - a.n[p] * b.n[q + 2];
      let z = a.n[p] * b.n[q + 1] - a.n[p + 1] * b.n[q];
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l < 1e-3) continue;
      x /= l;
      y /= l;
      z /= l;
      let d = dx * x + dy * y + dz * z;
      if (d < 0) {
        d = -d;
        x = -x;
        y = -y;
        z = -z;
      }
      for (let k = 0; k < 3; k++) {
        const ea = x * a.n[k * 6] + y * a.n[k * 6 + 1] + z * a.n[k * 6 + 2], eb = x * b.n[k * 6] + y * b.n[k * 6 + 1] + z * b.n[k * 6 + 2];
        d -= (ea < 0 ? -ea : ea) * a.half[k] + (eb < 0 ? -eb : eb) * b.half[k];
      }
      if (d > margin) return false;
      if (d > S.sep + 1e-9) {
        S.sep = d;
        S.i = i;
        S.j = j;
        S.x = x;
        S.y = y;
        S.z = z;
      }
    }
  if (S.sep === -Infinity) return true;
  const { x, y, z } = S;
  let px = a.cx, py = a.cy, pz = a.cz, qx = b.cx, qy = b.cy, qz = b.cz;
  for (let k = 0; k < 3; k++) {
    const i = k * 6;
    if (k !== S.i) {
      const s = x * a.n[i] + y * a.n[i + 1] + z * a.n[i + 2] > 0 ? a.half[k] : -a.half[k];
      px += s * a.n[i];
      py += s * a.n[i + 1];
      pz += s * a.n[i + 2];
    }
    if (k !== S.j) {
      const s = x * b.n[i] + y * b.n[i + 1] + z * b.n[i + 2] > 0 ? -b.half[k] : b.half[k];
      qx += s * b.n[i];
      qy += s * b.n[i + 1];
      qz += s * b.n[i + 2];
    }
  }
  const i = S.i * 6, j = S.j * 6, h = a.half[S.i], g = b.half[S.j];
  segments(
    px - h * a.n[i], py - h * a.n[i + 1], pz - h * a.n[i + 2], 2 * h * a.n[i], 2 * h * a.n[i + 1], 2 * h * a.n[i + 2],
    qx - g * b.n[j], qy - g * b.n[j + 1], qz - g * b.n[j + 2], 2 * g * b.n[j], 2 * g * b.n[j + 1], 2 * g * b.n[j + 2],
  );
  return true;
}

/**
 * Do the arcs a–b and c–d on the sphere of normals cross? `e` runs along b × a and `g` along d × c (either length).
 * Only such pairs of edges can be what touches (Gregorius, GDC 2013).
 */
function arcsCross(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number, ex: number, ey: number, ez: number,
  cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, gx: number, gy: number, gz: number,
): boolean {
  const cba = cx * ex + cy * ey + cz * ez, dba = dx * ex + dy * ey + dz * ez;
  if (cba * dba >= 0) return false;
  const adc = ax * gx + ay * gy + az * gz, bdc = bx * gx + by * gy + bz * gz;
  return adc * bdc < 0 && cba * bdc > 0;
}

/** Edges of two hulls that can touch. Leaves the best in S and the touching points in E. */
function hullEdges(a: Proxy, b: Proxy, margin: number): boolean {
  const ea = a.hull.edges, eb = b.hull.edges, u = a.v, w = b.v;
  let bi = -1, bj = -1;
  for (let i = 0; i < ea.length; i += 4) {
    const p = ea[i] * 3, q = ea[i + 1] * 3, f = ea[i + 2] * 3, g = ea[i + 3] * 3;
    const ex = u[q] - u[p], ey = u[q + 1] - u[p + 1], ez = u[q + 2] - u[p + 2];
    for (let j = 0; j < eb.length; j += 4) {
      const r = eb[j] * 3, s = eb[j + 1] * 3, h = eb[j + 2] * 3, k = eb[j + 3] * 3;
      const gx = w[s] - w[r], gy = w[s + 1] - w[r + 1], gz = w[s + 2] - w[r + 2];
      if (
        !arcsCross(
          a.n[f], a.n[f + 1], a.n[f + 2], a.n[g], a.n[g + 1], a.n[g + 2], -ex, -ey, -ez,
          -b.n[h], -b.n[h + 1], -b.n[h + 2], -b.n[k], -b.n[k + 1], -b.n[k + 2], -gx, -gy, -gz,
        )
      ) continue;
      let x = ey * gz - ez * gy, y = ez * gx - ex * gz, z = ex * gy - ey * gx;
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l * l < 1e-6 * (ex * ex + ey * ey + ez * ez) * (gx * gx + gy * gy + gz * gz)) continue;
      const out = x * (u[p] - a.cx) + y * (u[p + 1] - a.cy) + z * (u[p + 2] - a.cz) < 0 ? -1 / l : 1 / l;
      x *= out;
      y *= out;
      z *= out;
      const d = x * (w[r] - u[p]) + y * (w[r + 1] - u[p + 1]) + z * (w[r + 2] - u[p + 2]);
      if (d > margin) return false;
      if (d > S.sep + 1e-9) {
        S.sep = d;
        S.x = x;
        S.y = y;
        S.z = z;
        bi = i;
        bj = j;
      }
    }
  }
  if (bi >= 0) {
    const p = ea[bi] * 3, q = ea[bi + 1] * 3, r = eb[bj] * 3, s = eb[bj + 1] * 3;
    segments(
      u[p], u[p + 1], u[p + 2], u[q] - u[p], u[q + 1] - u[p + 1], u[q + 2] - u[p + 2],
      w[r], w[r + 1], w[r + 2], w[s] - w[r], w[s + 1] - w[r + 1], w[s + 2] - w[r + 2],
    );
  }
  return true;
}

/** Where two convex shapes touch, or nearly: points within `margin` of each other. */
export function collide(a: Proxy, b: Proxy, margin: number, out: Patch): void {
  out.count = 0;
  const ra = a.type <= CAPSULE, rb = b.type <= CAPSULE;
  if (ra && rb) roundRound(a, b, margin, out);
  else if (ra) roundHull(a, b, margin, out);
  else if (rb) {
    roundHull(b, a, margin, out);
    out.flip();
  } else hullHull(a, b, margin, out);
}

// ---- A convex shape against one triangle ----

const FLAT: Hull = {
  verts: new Float64Array(9),
  normals: new Float64Array(3),
  faceStart: Int32Array.of(0, 3),
  faceVerts: Int32Array.of(0, 1, 2),
  edges: new Int32Array(0),
};

/** One world-space triangle with what lies across its edges. */
export class TriangleProxy extends Proxy {
  /** Per edge: 0 can't be touched (flat or hollow), 1 a ridge or rim; the normal beyond it; and the way out over it. */
  readonly open = new Uint8Array(3);
  readonly beyond = new Float64Array(9);
  readonly out = new Float64Array(9);
  solid = false;

  constructor() {
    super(HULL, 0, FLAT);
  }

  /** Load triangle t of a set placed at p[i…], q[k…]. */
  load(set: TriangleSet, t: number, p: ArrayLike<number>, i: number, q: ArrayLike<number>, k: number): void {
    const { v, n, d, beyond, out, open } = this;
    for (let c = 0; c < 3; c++) {
      const s = set.tris[t * 3 + c] * 3;
      rotate(q, k, set.verts[s], set.verts[s + 1], set.verts[s + 2], v, c * 3);
      v[c * 3] += p[i];
      v[c * 3 + 1] += p[i + 1];
      v[c * 3 + 2] += p[i + 2];
    }
    rotate(q, k, set.normals[t * 3], set.normals[t * 3 + 1], set.normals[t * 3 + 2], n, 0);
    d[0] = n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
    this.cx = (v[0] + v[3] + v[6]) / 3;
    this.cy = (v[1] + v[4] + v[7]) / 3;
    this.cz = (v[2] + v[5] + v[8]) / 3;
    this.solid = set.grid !== null;
    for (let e = 0; e < 3; e++) {
      const a = e * 3, b = e === 2 ? 0 : a + 3, over = set.across[t * 3 + e];
      const x = v[b] - v[a], y = v[b + 1] - v[a + 1], z = v[b + 2] - v[a + 2], l = 1 / Math.sqrt(x * x + y * y + z * z);
      out[a] = (y * n[2] - z * n[1]) * l;
      out[a + 1] = (z * n[0] - x * n[2]) * l;
      out[a + 2] = (x * n[1] - y * n[0]) * l;
      open[e] = over === -2 ? 0 : 1;
      if (over >= 0) rotate(q, k, set.normals[over * 3], set.normals[over * 3 + 1], set.normals[over * 3 + 2], beyond, a);
      else {
        beyond[a] = out[a];
        beyond[a + 1] = out[a + 1];
        beyond[a + 2] = out[a + 2];
      }
    }
  }

  /** Can something touch this triangle along m (away from it)? Leaning out over a flat or hollow edge means no. */
  allows(x: number, y: number, z: number): boolean {
    const { n, out, beyond, open } = this, up = x * n[0] + y * n[1] + z * n[2];
    if (up < -1e-6) return false;
    for (let a = 0; a < 9; a += 3) {
      const lean = x * out[a] + y * out[a + 1] + z * out[a + 2];
      if (lean < 1e-3) continue;
      if (!open[a / 3]) return false;
      const far = beyond[a] * out[a] + beyond[a + 1] * out[a + 1] + beyond[a + 2] * out[a + 2];
      const rise = beyond[a] * n[0] + beyond[a + 1] * n[1] + beyond[a + 2] * n[2];
      if (lean * rise > far * up + 1e-3) return false;
    }
    return true;
  }
}

/** Where a convex shape touches one triangle. The normal points from the shape into the triangle. */
export function collideTriangle(a: Proxy, t: TriangleProxy, margin: number, out: Patch): void {
  out.count = 0;
  const { n, v } = t, nx = n[0], ny = n[1], nz = n[2];
  // Coming from behind: a mesh lets it out, ground pushes it back up.
  if (!t.solid && nx * a.cx + ny * a.cy + nz * a.cz < t.d[0]) return;
  let low = Infinity;
  for (let i = 0; i < a.v.length; i += 3) low = Math.min(low, nx * a.v[i] + ny * a.v[i + 1] + nz * a.v[i + 2]);
  const face = low - t.d[0] - a.radius;
  if (face > margin) return;
  if (a.type === SPHERE || a.type === CAPSULE) {
    const d = gjk(a.v, a.count, 0, 0, 0, v, 3);
    if (d - a.radius > margin && !(t.solid && low < t.d[0])) return;
    let x = nx, y = ny, z = nz;
    if (d > 1e-7 && low >= t.d[0]) {
      x = (near.ax - near.bx) / d;
      y = (near.ay - near.by) / d;
      z = (near.az - near.bz) / d;
      if (!t.allows(x, y, z)) {
        x = nx;
        y = ny;
        z = nz;
      }
    }
    if (x * nx + y * ny + z * nz > 0.9999) {
      out.nx = -nx;
      out.ny = -ny;
      out.nz = -nz;
      clipRound(a, t, 0, margin, out);
      if (out.count || low < t.d[0]) return;
      const s = nx * near.ax + ny * near.ay + nz * near.az - t.d[0] - a.radius;
      if (s <= margin) out.add(near.ax - nx * (a.radius + s * 0.5), near.ay - ny * (a.radius + s * 0.5), near.az - nz * (a.radius + s * 0.5), s, 2);
      return;
    }
    out.nx = -x;
    out.ny = -y;
    out.nz = -z;
    const s = d - a.radius;
    out.add(near.ax - x * (a.radius + s * 0.5), near.ay - y * (a.radius + s * 0.5), near.az - z * (a.radius + s * 0.5), s, 2);
    return;
  }
  // Faces of the hull that may push along their normal.
  let best = -Infinity, bf = -1;
  for (let f = 0; f < a.faces; f++) {
    const x = a.n[f * 3], y = a.n[f * 3 + 1], z = a.n[f * 3 + 2];
    const s = Math.min(x * v[0] + y * v[1] + z * v[2], x * v[3] + y * v[4] + z * v[5], x * v[6] + y * v[7] + z * v[8]) - a.d[f];
    if (s > margin) return;
    if (s > best && t.allows(-x, -y, -z)) {
      best = s;
      bf = f;
    }
  }
  // Ridges against the hull's edges.
  S.sep = -Infinity;
  let be = -1, bh = -1;
  const edges = a.hull.edges;
  for (let e = 0; e < 3; e++) {
    if (!t.open[e]) continue;
    const p = e * 3, q = e === 2 ? 0 : p + 3;
    const ex = v[q] - v[p], ey = v[q + 1] - v[p + 1], ez = v[q + 2] - v[p + 2], bx = t.beyond[p], by = t.beyond[p + 1], bz = t.beyond[p + 2];
    for (let j = 0; j < edges.length; j += 4) {
      const r = edges[j] * 3, s = edges[j + 1] * 3, h = edges[j + 2] * 3, k = edges[j + 3] * 3;
      const gx = a.v[s] - a.v[r], gy = a.v[s + 1] - a.v[r + 1], gz = a.v[s + 2] - a.v[r + 2];
      if (
        !arcsCross(
          nx, ny, nz, bx, by, bz, -ex, -ey, -ez,
          -a.n[h], -a.n[h + 1], -a.n[h + 2], -a.n[k], -a.n[k + 1], -a.n[k + 2], -gx, -gy, -gz,
        )
      ) continue;
      let x = ey * gz - ez * gy, y = ez * gx - ex * gz, z = ex * gy - ey * gx;
      const l = Math.sqrt(x * x + y * y + z * z);
      if (l * l < 1e-6 * (ex * ex + ey * ey + ez * ez) * (gx * gx + gy * gy + gz * gz)) continue;
      const turn = x * (nx + bx) + y * (ny + by) + z * (nz + bz) < 0 ? -1 / l : 1 / l;
      x *= turn;
      y *= turn;
      z *= turn;
      const d = x * (a.v[r] - v[p]) + y * (a.v[r + 1] - v[p + 1]) + z * (a.v[r + 2] - v[p + 2]);
      if (d > margin) return;
      if (d > S.sep + 1e-9) {
        S.sep = d;
        S.x = x;
        S.y = y;
        S.z = z;
        be = e;
        bh = j;
      }
    }
  }
  if (be >= 0 && S.sep > Math.max(face, best) + FACE_WINS) {
    const p = be * 3, q = be === 2 ? 0 : p + 3, r = edges[bh] * 3, s = edges[bh + 1] * 3;
    segments(
      a.v[r], a.v[r + 1], a.v[r + 2], a.v[s] - a.v[r], a.v[s + 1] - a.v[r + 1], a.v[s + 2] - a.v[r + 2],
      v[p], v[p + 1], v[p + 2], v[q] - v[p], v[q + 1] - v[p + 1], v[q + 2] - v[p + 2],
    );
    out.nx = -S.x;
    out.ny = -S.y;
    out.nz = -S.z;
    out.add((E[0] + E[3]) / 2, (E[1] + E[4]) / 2, (E[2] + E[5]) / 2, S.sep, 1023);
  } else if (bf >= 0 && best > face + FACE_WINS) {
    out.nx = a.n[bf * 3];
    out.ny = a.n[bf * 3 + 1];
    out.nz = a.n[bf * 3 + 2];
    clip(a, bf, t, margin, out);
  } else {
    out.nx = -nx;
    out.ny = -ny;
    out.nz = -nz;
    clip(t, 0, a, margin, out);
    for (let i = 0; i < out.count; i++) out.id[i] |= 1024;
  }
}

// ---- Casts ----

/** What a cast found: how far, and the normal out of what was hit and the point on it. */
export const cast = { t: 0, nx: 0, ny: 0, nz: 0, x: 0, y: 0, z: 0 };

const TOUCH = 1e-5;
const over = new Patch();

/**
 * Move `a` along the unit vector d until it touches `b`, by stepping no further than the gap allows. False when it
 * doesn't within `far`, or already touches but is leaving. `gap` is left between them.
 */
export function castConvex(a: Proxy, dx: number, dy: number, dz: number, far: number, b: Proxy, gap: number): boolean {
  const r = a.radius + b.radius + gap;
  let t = 0, x = 0, y = 0, z = 0;
  for (let turn = 0; turn < 40; turn++) {
    const d = gjk(a.v, a.count, dx * t, dy * t, dz * t, b.v, b.count);
    if (d > 1e-7) {
      x = (near.ax - near.bx) / d;
      y = (near.ay - near.by) / d;
      z = (near.az - near.bz) / d;
    } else if (t === 0) {
      // Deep inside from the start: ask for the way out.
      if (b instanceof TriangleProxy) {
        const side = b.n[0] * a.cx + b.n[1] * a.cy + b.n[2] * a.cz < b.d[0] ? -1 : 1;
        x = b.n[0] * side;
        y = b.n[1] * side;
        z = b.n[2] * side;
      } else {
        collide(a, b, 0.01, over);
        if (!over.count) return false;
        x = -over.nx;
        y = -over.ny;
        z = -over.nz;
      }
    }
    const close = -(x * dx + y * dy + z * dz);
    if (close <= 1e-9) return false;
    const s = d - r;
    if (s <= TOUCH) {
      cast.t = t;
      cast.nx = x;
      cast.ny = y;
      cast.nz = z;
      cast.x = d > 1e-7 ? near.bx + x * b.radius : a.cx;
      cast.y = d > 1e-7 ? near.by + y * b.radius : a.cy;
      cast.z = d > 1e-7 ? near.bz + z * b.radius : a.cz;
      return true;
    }
    t += s / close;
    if (t > far) return false;
  }
  return false;
}

/** A ray from o along the unit vector d against a convex shape. From inside it hits at once. */
export function castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number, s: Proxy): boolean {
  let t = 0, x = -dx, y = -dy, z = -dz;
  if (s instanceof TriangleProxy) {
    const down = dx * s.n[0] + dy * s.n[1] + dz * s.n[2];
    if (down > -1e-12 && down < 1e-12) return false;
    t = (s.d[0] - (ox * s.n[0] + oy * s.n[1] + oz * s.n[2])) / down;
    if (t < 0 || t > far) return false;
    const px = ox + dx * t, py = oy + dy * t, pz = oz + dz * t;
    for (let a = 0; a < 9; a += 3) if (s.out[a] * (px - s.v[a]) + s.out[a + 1] * (py - s.v[a + 1]) + s.out[a + 2] * (pz - s.v[a + 2]) > 1e-9) return false;
    const side = down < 0 ? 1 : -1;
    x = s.n[0] * side;
    y = s.n[1] * side;
    z = s.n[2] * side;
  } else if (s.type <= CAPSULE) {
    const v = s.v, r2 = s.radius * s.radius;
    let ax = 0, ay = 0, az = 0, aa = 0;
    if (s.type === CAPSULE) {
      ax = v[3] - v[0];
      ay = v[4] - v[1];
      az = v[5] - v[2];
      aa = ax * ax + ay * ay + az * az;
    }
    const mx = ox - v[0], my = oy - v[1], mz = oz - v[2];
    const along = (px: number, py: number, pz: number): number => {
      const k = aa ? (px * ax + py * ay + pz * az) / aa : 0;
      return k < 0 ? 0 : k > 1 ? 1 : k;
    };
    let k = along(mx, my, mz);
    if (square(mx - k * ax) + square(my - k * ay) + square(mz - k * az) > r2) {
      // The round side first, then whichever end the ray would pass it by.
      let hit = false;
      const ball = (cx: number, cy: number, cz: number): void => {
        const b = cx * dx + cy * dy + cz * dz, c = cx * cx + cy * cy + cz * cz - r2, h = b * b - c;
        if (h < 0 || b > 0) return;
        const at = -b - Math.sqrt(h);
        if (at >= 0 && (!hit || at < t)) {
          t = at;
          hit = true;
        }
      };
      ball(mx, my, mz);
      if (aa) {
        ball(mx - ax, my - ay, mz - az);
        const ad = ax * dx + ay * dy + az * dz, am = ax * mx + ay * my + az * mz;
        const qa = aa - ad * ad, qb = aa * (mx * dx + my * dy + mz * dz) - ad * am, qc = aa * (mx * mx + my * my + mz * mz - r2) - am * am;
        const h = qb * qb - qa * qc;
        if (qa > 1e-12 && h >= 0) {
          const at = (-qb - Math.sqrt(h)) / qa, on = am + at * ad;
          if (at >= 0 && on >= 0 && on <= aa && (!hit || at < t)) {
            t = at;
            hit = true;
          }
        }
      }
      if (!hit || t > far) return false;
      const px = mx + dx * t, py = my + dy * t, pz = mz + dz * t;
      k = along(px, py, pz);
      x = (px - k * ax) / s.radius;
      y = (py - k * ay) / s.radius;
      z = (pz - k * az) / s.radius;
    }
  } else {
    let lo = 0, hi = far, face = -1;
    for (let f = 0; f < s.faces; f++) {
      const nx = s.n[f * 3], ny = s.n[f * 3 + 1], nz = s.n[f * 3 + 2];
      const gap = nx * ox + ny * oy + nz * oz - s.d[f], down = nx * dx + ny * dy + nz * dz;
      if (down > -1e-12 && down < 1e-12) {
        if (gap > 0) return false;
        continue;
      }
      const at = -gap / down;
      if (down < 0) {
        if (at > lo) {
          lo = at;
          face = f;
        }
      } else if (at < hi) hi = at;
      if (lo > hi) return false;
    }
    if (face >= 0) {
      t = lo;
      x = s.n[face * 3];
      y = s.n[face * 3 + 1];
      z = s.n[face * 3 + 2];
    }
  }
  cast.t = t;
  cast.nx = x;
  cast.ny = y;
  cast.nz = z;
  cast.x = ox + dx * t;
  cast.y = oy + dy * t;
  cast.z = oz + dz * t;
  return true;
}
