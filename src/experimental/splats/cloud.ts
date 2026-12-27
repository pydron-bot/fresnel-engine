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

/** Where a place is mostly seen from: what is farther away than `reach` counts ever less. */
export interface SplatFocus {
  at: [number, number, number];
  reach: number;
}

/**
 * At most `limit` splats. The more a splat can cover of the picture, the surer it stays; of the small ones a part goes, evenly
 * over the place, and those that stay grow to cover what the others did. So detail is lost, but no holes appear.
 * With a `focus` more of it is lost far from there.
 */
export function thinSplats(cloud: SplatCloud, limit: number, focus?: SplatFocus): SplatCloud {
  const seen = visibleSplats(cloud);
  if (seen.length <= limit) return seen.length === cloud.count ? cloud : pickSplats(cloud, seen);
  const worth = new Float32Array(seen.length);
  for (let j = 0; j < seen.length; j++) {
    const i = seen[j], a = cloud.scale[i * 3], b = cloud.scale[i * 3 + 1], c = cloud.scale[i * 3 + 2];
    worth[j] = (cloud.color[i * 4 + 3] / 255) * Math.pow(Math.max(a * b, b * c, a * c), 0.25);
    if (focus) worth[j] /= 1 + Math.hypot(cloud.position[i * 3] - focus.at[0], cloud.position[i * 3 + 1] - focus.at[1], cloud.position[i * 3 + 2] - focus.at[2]) / focus.reach;
  }
  // The chance to stay is min(1, k × worth); k is found so that as many stay as there is room for.
  let lo = 0, hi = 1;
  const stay = (k: number): number => {
    let sum = 0;
    for (let j = 0; j < worth.length; j++) sum += Math.min(1, k * worth[j]);
    return sum;
  };
  while (stay(hi) < limit && hi < 1e30) hi *= 4;
  for (let step = 0; step < 40; step++) {
    const k = (lo + hi) / 2;
    if (stay(k) > limit) hi = k;
    else lo = k;
  }
  const keep = new Uint32Array(limit), grow = new Float32Array(limit);
  let n = 0, owed = 0.5;
  for (let j = 0; j < seen.length && n < limit; j++) {
    const chance = Math.min(1, lo * worth[j]);
    owed += chance;
    if (owed < 1) continue;
    owed -= 1;
    keep[n] = seen[j];
    grow[n++] = Math.min(2.2, 1 / Math.sqrt(Math.max(1e-6, chance)));
  }
  const out = pickSplats(cloud, keep.subarray(0, n));
  for (let i = 0; i < n; i++) if (grow[i] > 1.001) {
    // Wider, not thicker: the shortest axis is what makes it a surface.
    let thin = 0;
    for (let a = 1; a < 3; a++) if (out.scale[i * 3 + a] < out.scale[i * 3 + thin]) thin = a;
    for (let a = 0; a < 3; a++) if (a !== thin) out.scale[i * 3 + a] *= grow[i];
  }
  return out;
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
