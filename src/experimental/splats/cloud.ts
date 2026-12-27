/**
 * A captured place as a cloud of soft, coloured, stretched spots ("Gaussian splats"), in plain arrays, so it can be read
 * from a file, thinned and packed in a worker.
 */
export interface SplatCloud {
  count: number;
  /** x, y, z of each. */
  position: Float32Array;
  /** Standard deviation along each of its own three axes. */
  scale: Float32Array;
  /** Quaternion x, y, z, w, of length 1. */
  rotation: Float32Array;
  /** Red, green, blue as shown on a screen, and opacity. */
  color: Uint8Array;
  /** How far the colour depends on where it is seen from: 0 not at all, 1 to 3 more and more finely. */
  degree: SplatDegree;
  /** Spherical harmonics above degree 0 as signed bytes (128 is 1): coefficient by coefficient, red, green and blue of each. */
  sh: Int8Array;
  /** How much each gives way to wind, 0 to 255. Scans don't have it. */
  sway?: Uint8Array;
}
export type SplatDegree = 0 | 1 | 2 | 3;

/** Spherical harmonics above degree 0, for each colour. */
export const shCoefficients = (degree: SplatDegree): number => (degree + 1) ** 2 - 1;
/** What degree 0 is multiplied by. */
export const SH0 = 0.28209479177387814;

export function emptyCloud(count: number, degree: SplatDegree = 0): SplatCloud {
  const rotation = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) rotation[i * 4 + 3] = 1;
  return { count, position: new Float32Array(count * 3), scale: new Float32Array(count * 3), rotation, color: new Uint8Array(count * 4), degree, sh: new Int8Array(count * shCoefficients(degree) * 3) };
}

/** The splats named in `keep`, in that order. */
export function pickSplats(cloud: SplatCloud, keep: ArrayLike<number>): SplatCloud {
  const n = keep.length, out = emptyCloud(n, cloud.degree), k = shCoefficients(cloud.degree) * 3;
  if (cloud.sway) out.sway = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const from = keep[i];
    for (let a = 0; a < 3; a++) {
      out.position[i * 3 + a] = cloud.position[from * 3 + a];
      out.scale[i * 3 + a] = cloud.scale[from * 3 + a];
    }
    for (let a = 0; a < 4; a++) {
      out.rotation[i * 4 + a] = cloud.rotation[from * 4 + a];
      out.color[i * 4 + a] = cloud.color[from * 4 + a];
    }
    for (let a = 0; a < k; a++) out.sh[i * k + a] = cloud.sh[from * k + a];
    if (out.sway) out.sway[i] = cloud.sway![from];
  }
  return out;
}

/** Splats nobody would see: not a number, no size, next to no opacity. */
export function visibleSplats(cloud: SplatCloud): Uint32Array {
  const keep = new Uint32Array(cloud.count);
  let n = 0;
  for (let i = 0; i < cloud.count; i++) {
    const p = i * 3, sum = cloud.position[p] + cloud.position[p + 1] + cloud.position[p + 2] + cloud.scale[p] + cloud.scale[p + 1] + cloud.scale[p + 2];
    const wide = Math.max(cloud.scale[p], cloud.scale[p + 1], cloud.scale[p + 2]);
    if (Number.isFinite(sum) && wide > 0 && cloud.color[i * 4 + 3] >= 3) keep[n++] = i;
  }
  return keep.slice(0, n);
}

/**
 * At most `limit` splats, the ones that matter most to the picture: how much of it each can cover, times its opacity.
 * The size counts for less than its full area, or a few huge blurs of the far distance would cost all of the detail near by.
 */
export function thinSplats(cloud: SplatCloud, limit: number): SplatCloud {
  const seen = visibleSplats(cloud);
  if (seen.length <= limit) return seen.length === cloud.count ? cloud : pickSplats(cloud, seen);
  // Counted into fine steps of worth, so millions need no sorting.
  const STEPS = 4096, worth = new Uint16Array(seen.length), steps = new Uint32Array(STEPS);
  for (let j = 0; j < seen.length; j++) {
    const i = seen[j], [a, b, c] = [cloud.scale[i * 3], cloud.scale[i * 3 + 1], cloud.scale[i * 3 + 2]];
    const area = Math.max(a * b, b * c, a * c), w = Math.log2(Math.max(1e-30, (cloud.color[i * 4 + 3] / 255) * Math.pow(area, 0.35)));
    const step = Math.min(STEPS - 1, Math.max(0, Math.floor((w + 36) * 64)));
    worth[j] = step;
    steps[step]++;
  }
  let room = limit, least = STEPS;
  while (least > 0 && steps[least - 1] <= room) room -= steps[--least];
  // Of the step that fits only in part, take some spread over all of them.
  const partly = least - 1, share = partly >= 0 && steps[partly] ? room / steps[partly] : 0, keep = new Uint32Array(limit);
  let n = 0, owed = 0;
  for (let j = 0; j < seen.length; j++) {
    if (worth[j] === partly) {
      owed += share;
      if (owed < 1) continue;
      owed -= 1;
    } else if (worth[j] < least) continue;
    if (n < limit) keep[n++] = seen[j];
  }
  return pickSplats(cloud, keep.subarray(0, n));
}

/** The middle of the place and how far most of it reaches: single stray splats far away hardly count. */
export function splatBounds(cloud: SplatCloud): { center: [number, number, number]; radius: number } {
  const n = cloud.count, step = Math.max(1, Math.floor(n / 20000)), axis: number[][] = [[], [], []];
  for (let i = 0; i < n; i += step) for (let a = 0; a < 3; a++) axis[a].push(cloud.position[i * 3 + a]);
  const center = axis.map((v) => v.sort((x, y) => x - y)[v.length >> 1] ?? 0) as [number, number, number], far: number[] = [];
  for (let i = 0; i < n; i += step) far.push(Math.hypot(cloud.position[i * 3] - center[0], cloud.position[i * 3 + 1] - center[1], cloud.position[i * 3 + 2] - center[2]));
  far.sort((x, y) => x - y);
  return { center, radius: far[Math.floor(far.length * 0.8)] || 1 };
}
