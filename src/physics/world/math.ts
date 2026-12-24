/**
 * Arithmetic both physics backends share. Only +, −, ×, ÷ and square root are used: IEEE 754 fixes those bit for bit,
 * while Math.sin, Math.hypot or a power (`**`, even a square) may differ between browsers and would break replays.
 */
import type { PhysicsRotation, PhysicsVector } from './types';

export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];

/** x², which `x ** 2` need not be to the last bit. */
export const square = (x: number): number => x * x;

export function toV3(v: PhysicsVector, what = 'vector'): V3 {
  const t = v as readonly number[];
  const o = v as { x: number; y: number; z: number };
  const r: V3 = typeof o.x === 'number' ? [o.x, o.y, o.z] : [t[0], t[1], t[2]];
  if (!Number.isFinite(r[0]) || !Number.isFinite(r[1]) || !Number.isFinite(r[2])) throw new RangeError(`Invalid ${what}`);
  return r;
}

export function toQ4(q: PhysicsRotation | null | undefined): Q4 {
  if (!q) return [0, 0, 0, 1];
  const t = q as readonly number[];
  const o = q as { x: number; y: number; z: number; w: number };
  const r: Q4 = typeof o.x === 'number' ? [o.x, o.y, o.z, o.w] : [t[0], t[1], t[2], t[3]];
  const n = Math.sqrt(r[0] * r[0] + r[1] * r[1] + r[2] * r[2] + r[3] * r[3]);
  if (!(n > 1e-9) || !Number.isFinite(n)) throw new RangeError('Invalid rotation');
  // A unit rotation is kept as it is, so a pose read and written back doesn't drift by a bit.
  if (n > 1 + 1e-12 || n < 1 - 1e-12) for (let i = 0; i < 4; i++) r[i] /= n;
  return r;
}

export function unit(v: V3, what = 'direction'): V3 {
  const n = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
  if (!(n > 1e-12)) throw new RangeError(`${what} has no length`);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** out[o…] = q·v for a quaternion at `q[k…]`. */
export function rotate(q: ArrayLike<number>, k: number, x: number, y: number, z: number, out: { [i: number]: number }, o: number): void {
  const qx = q[k], qy = q[k + 1], qz = q[k + 2], qw = q[k + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[o] = x + qw * tx + qy * tz - qz * ty;
  out[o + 1] = y + qw * ty + qz * tx - qx * tz;
  out[o + 2] = z + qw * tz + qx * ty - qy * tx;
}

export function rotateInverse(q: ArrayLike<number>, k: number, x: number, y: number, z: number, out: { [i: number]: number }, o: number): void {
  const qx = -q[k], qy = -q[k + 1], qz = -q[k + 2], qw = q[k + 3];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out[o] = x + qw * tx + qy * tz - qz * ty;
  out[o + 1] = y + qw * ty + qz * tx - qx * tz;
  out[o + 2] = z + qw * tz + qx * ty - qy * tx;
}

/** The nine numbers of the rotation at `q[k…]`, row by row, to out[o…]: cheaper than {@link rotate} for many points. */
export function matrix(q: ArrayLike<number>, k: number, out: Float64Array, o: number): void {
  const x = q[k], y = q[k + 1], z = q[k + 2], w = q[k + 3];
  out[o] = 1 - 2 * (y * y + z * z);
  out[o + 1] = 2 * (x * y - w * z);
  out[o + 2] = 2 * (x * z + w * y);
  out[o + 3] = 2 * (x * y + w * z);
  out[o + 4] = 1 - 2 * (x * x + z * z);
  out[o + 5] = 2 * (y * z - w * x);
  out[o + 6] = 2 * (x * z - w * y);
  out[o + 7] = 2 * (y * z + w * x);
  out[o + 8] = 1 - 2 * (x * x + y * y);
}

export function mulQ(a: Q4, b: Q4): Q4 {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** Turn the quaternion at `q[k…]` by spin (rad/s) for `h` seconds: first order, renormalised. */
export function spinQ(q: Float64Array, k: number, wx: number, wy: number, wz: number, h: number): void {
  const x = q[k], y = q[k + 1], z = q[k + 2], w = q[k + 3], s = 0.5 * h;
  const nx = x + s * (wx * w + wy * z - wz * y);
  const ny = y + s * (wy * w + wz * x - wx * z);
  const nz = z + s * (wz * w + wx * y - wy * x);
  const nw = w - s * (wx * x + wy * y + wz * z);
  const n = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
  q[k] = nx * n;
  q[k + 1] = ny * n;
  q[k + 2] = nz * n;
  q[k + 3] = nw * n;
}

/** atan(x) for 0 ≤ x ≤ 1, by two half-angle steps and a series; good to about 1e-15. */
function atanUnit(x: number): number {
  let t = x / (1 + Math.sqrt(1 + x * x));
  t /= 1 + Math.sqrt(1 + t * t);
  const s = t * t;
  let sum = 0;
  for (let k = 21; k >= 1; k -= 2) sum = 1 / k - s * sum;
  return 4 * t * sum;
}

export function atan2(y: number, x: number): number {
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  if (ax === 0 && ay === 0) return 0;
  let a = ay <= ax ? atanUnit(ay / ax) : Math.PI / 2 - atanUnit(ax / ay);
  if (x < 0) a = Math.PI - a;
  return y < 0 ? -a : a;
}

/** The cosine of an angle within ±π, by a series about its quarter. */
export function cos(a: number): number {
  const q = a / 4, s = q * q;
  let c = 1;
  for (let k = 14; k >= 2; k -= 2) c = 1 - (s / (k * (k - 1))) * c;
  const half = 2 * c * c - 1;
  return 2 * half * half - 1;
}

/** Two unit vectors square to n and to each other, written to out[o…o+5]. */
export function tangents(nx: number, ny: number, nz: number, out: { [i: number]: number }, o: number): void {
  // Duff et al. 2017: no branch jumps away from the poles.
  const s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
  out[o] = 1 + s * nx * nx * a;
  out[o + 1] = s * b;
  out[o + 2] = -s * nx;
  out[o + 3] = b;
  out[o + 4] = s + ny * ny * a;
  out[o + 5] = -ny;
}
