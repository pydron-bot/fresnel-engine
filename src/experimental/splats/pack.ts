/** A cloud packed for the graphics chip: 32 bytes a splat, and 16 more for each lot of harmonics. */
import { shCoefficients, type SplatCloud, type SplatDegree } from './cloud';
import { solidSplats } from './solid';

/** Texels across the textures that hold the splats. Every phone takes 4096. */
export const PACK_WIDTH = 4096;

export interface PackedSplats {
  count: number;
  /** Two texels of four numbers each: x y z colour; shape shape shape, and size with sway. */
  data: Uint32Array;
  /** Rows of `data`'s texture. */
  rows: number;
  degree: SplatDegree;
  /** Harmonics, `shTexels` texels each. */
  sh: Uint32Array | null;
  shRows: number;
  /** The splats in closed surfaces, that hide what is behind them: see `solidSplats`. */
  solid: Uint32Array;
}
/** Texels of 16 bytes that hold a splat's harmonics: 9, 24 or 45 of the bytes are used. */
export const shTexels = (degree: SplatDegree): number => [0, 1, 2, 3][degree];

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
/** The bits of a number as a 16-bit float. */
export function half(v: number): number {
  f32[0] = v;
  const x = u32[0], sign = (x >>> 16) & 0x8000, e = ((x >>> 23) & 255) - 112, m = x & 0x7fffff;
  if (e >= 31) return sign | 0x7bff;
  if (e <= 0) {
    if (e < -10) return sign;
    const all = m | 0x800000, shift = 14 - e;
    return sign | ((all + (1 << (shift - 1))) >>> shift);
  }
  return sign | Math.min(0x7bff, ((e << 10) | (m >>> 13)) + ((m >>> 12) & 1));
}

export function packSplats(cloud: SplatCloud, degree: SplatDegree = cloud.degree): PackedSplats {
  const n = cloud.count, used = Math.min(degree, cloud.degree) as SplatDegree, perRow = PACK_WIDTH / 2, rows = Math.max(1, Math.ceil(n / perRow)), data = new Uint32Array(rows * PACK_WIDTH * 4), bits = new Float32Array(data.buffer);
  const { position: p, scale: s, rotation: r, color: c } = cloud;
  for (let i = 0; i < n; i++) {
    const at = i * 8, q = i * 4, v = i * 3;
    bits[at] = p[v];
    bits[at + 1] = p[v + 1];
    bits[at + 2] = p[v + 2];
    data[at + 3] = (c[q] | (c[q + 1] << 8) | (c[q + 2] << 16) | (c[q + 3] << 24)) >>> 0;
    const x = r[q], y = r[q + 1], z = r[q + 2], w = r[q + 3], size = Math.max(s[v], s[v + 1], s[v + 2], 1e-9);
    const a = (s[v] / size) ** 2, b = (s[v + 1] / size) ** 2, d = (s[v + 2] / size) ** 2;
    const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - w * z), m02 = 2 * (x * z + w * y);
    const m10 = 2 * (x * y + w * z), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - w * x);
    const m20 = 2 * (x * z - w * y), m21 = 2 * (y * z + w * x), m22 = 1 - 2 * (x * x + y * y);
    // The covariance, for a longest axis of 1.
    data[at + 4] = (half(m00 * m00 * a + m01 * m01 * b + m02 * m02 * d) | (half(m00 * m10 * a + m01 * m11 * b + m02 * m12 * d) << 16)) >>> 0;
    data[at + 5] = (half(m00 * m20 * a + m01 * m21 * b + m02 * m22 * d) | (half(m10 * m10 * a + m11 * m11 * b + m12 * m12 * d) << 16)) >>> 0;
    data[at + 6] = (half(m10 * m20 * a + m11 * m21 * b + m12 * m22 * d) | (half(m20 * m20 * a + m21 * m21 * b + m22 * m22 * d) << 16)) >>> 0;
    data[at + 7] = (half(size) | ((cloud.sway?.[i] ?? 0) << 16)) >>> 0;
  }
  const texels = shTexels(used), solid = solidSplats(cloud);
  if (!texels) return { count: n, data, rows, degree: used, sh: null, shRows: 0, solid };
  const shRows = Math.max(1, Math.ceil((n * texels) / PACK_WIDTH)), sh = new Uint32Array(shRows * PACK_WIDTH * 4), bytes = new Uint8Array(sh.buffer), k = shCoefficients(used) * 3, full = shCoefficients(cloud.degree) * 3;
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) bytes[i * texels * 16 + j] = cloud.sh[i * full + j] + 128;
  return { count: n, data, rows, degree: used, sh, shRows, solid };
}
