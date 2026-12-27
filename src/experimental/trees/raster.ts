import type { BufferGeometry } from 'three/webgpu';

type Image = { width: number; height: number; data: ArrayLike<number> | null };

// Orthographic depth and alpha test shared by the bake and the eight-view outline measurement.
export function raster(
  n: number,
  g: BufferGeometry,
  angle: number,
  extent: number,
  mid: number,
  maps: { wood: { image: Image }; leaves: { image: Image } },
  pitch = 0,
  horizontal = extent,
) {
  const { position, uv, aFoliage: leaf, color } = g.attributes,
    index = g.index!.array;
  const size = position.count,
    x = new Float32Array(size),
    y = new Float32Array(size),
    z = new Float32Array(size);
  const depth = new Float32Array(n * n).fill(-Infinity),
    rgb = new Uint8ClampedArray(n * n * 3);
  const surface = new Uint8ClampedArray(n * n * 4),
    normal = g.attributes.normal;
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    c = Math.cos(angle),
    s = Math.sin(angle);
  for (let i = 0; i < size; i++) {
    x[i] = n * (0.5 + (position.getX(i) * c - position.getZ(i) * s) / horizontal);
    const height = position.getY(i) - mid,
      forward = position.getX(i) * s + position.getZ(i) * c;
    y[i] = n * (0.5 + (cp * height - sp * forward) / extent);
    z[i] = sp * height + cp * forward;
  }
  for (let j = 0; j < index.length; j += 3) {
    const a = index[j],
      b = index[j + 1],
      d = index[j + 2];
    const bx = x[b] - x[a],
      by = y[b] - y[a],
      dx = x[d] - x[a],
      dy = y[d] - y[a],
      det = bx * dy - by * dx;
    if (Math.abs(det) < 1e-6) continue;
    const tex = (leaf.getX(a) ? maps.leaves : maps.wood).image;
    const hiX = Math.min(n - 1, Math.floor(Math.max(x[a], x[b], x[d]))),
      hiY = Math.min(n - 1, Math.floor(Math.max(y[a], y[b], y[d])));
    const loX = Math.max(0, Math.floor(Math.min(x[a], x[b], x[d]))),
      loY = Math.max(0, Math.floor(Math.min(y[a], y[b], y[d])));
    for (let py = loY; py <= hiY; py++)
      for (let px = loX; px <= hiX; px++) {
        const u = px + 0.5 - x[a],
          v = py + 0.5 - y[a];
        const B = (u * dy - v * dx) / det,
          D = (v * bx - u * by) / det,
          A = 1 - B - D;
        if (A < 0 || B < 0 || D < 0) continue;
        const p = py * n + px,
          h = A * z[a] + B * z[b] + D * z[d];
        if (depth[p] >= h) continue;
        const tx = Math.floor(tex.width * (A * uv.getX(a) + B * uv.getX(b) + D * uv.getX(d))) % tex.width;
        const ty = Math.floor(tex.height * (A * uv.getY(a) + B * uv.getY(b) + D * uv.getY(d))) % tex.height;
        const offset = 4 * (ty * tex.width + tx);
        if (tex.data![offset + 3] < cut) continue;
        depth[p] = h;
        // A face seen from behind turns its normal round, as it does when the mesh is drawn.
        const side = det > 0 ? 127 : -127;
        const nx = A * normal.getX(a) + B * normal.getX(b) + D * normal.getX(d);
        const ny = A * normal.getY(a) + B * normal.getY(b) + D * normal.getY(d);
        const nz = A * normal.getZ(a) + B * normal.getZ(b) + D * normal.getZ(d);
        const forward = nx * s + nz * c;
        surface[p * 4] = 128 + side * (nx * c - nz * s);
        surface[p * 4 + 1] = 128 + side * (cp * ny - sp * forward);
        surface[p * 4 + 2] = 128 + side * (sp * ny + cp * forward);
        surface[p * 4 + 3] = leaf.getX(a) * 255;
        for (let k = 0; k < 3; k++)
          rgb[p * 3 + k] =
            tex.data![offset + k] *
            Math.sqrt(A * color.array[3 * a + k] + B * color.array[3 * b + k] + D * color.array[3 * d + k]);
      }
  }
  return { depth, rgb, surface };
}

/** Pictures are taken this many times finer, then made smaller. One sample a pixel would pick single leaves. */
const regularSamples = 2;
/** The least alpha that is drawn. */
export const cut = 97;

type View = Parameters<typeof raster> extends [number, ...infer V] ? V : never;
/** One view for the distant picture, averaged over the samples of every pixel. A pixel is either wood or leaves,
 * because the leaves change with the season. Both get about as many pixels as they cover, and alpha is scaled to
 * let them through. */
export function picture(n: number, ...view: View) {
  const palm = view[6] !== undefined;
  const fine = palm && n <= 64 ? 3 : regularSamples;
  const { depth, rgb, surface } = raster(n * fine, ...view);
  const cover = new Uint8Array(n * n),
    colour = new Uint8Array(n * n * 3),
    side = new Uint8Array(n * n * 4);
  // Samples, red, green, blue and the direction, of leaves and then of wood.
  const sums = new Float32Array(n * n * 14);
  for (let p = 0; p < depth.length; p++) {
    if (depth[p] === -Infinity) continue;
    const pixel = Math.floor(p / n / fine / fine) * n + (Math.floor(p / fine) % n);
    const s = pixel * 14 + (surface[p * 4 + 3] ? 0 : 7);
    sums[s]++;
    for (let k = 0; k < 3; k++) {
      sums[s + 1 + k] += rgb[p * 3 + k];
      sums[s + 4 + k] += surface[p * 4 + k] - 128;
    }
  }
  const all = new Float32Array(n * n),
    wood = all.slice();
  for (let i = 0; i < all.length; i++) {
    wood[i] = sums[i * 14 + 7];
    all[i] = sums[i * 14] + wood[i];
  }
  // A thin limb on the line between two pixels goes to one of them. It would be drawn twice as thick otherwise.
  for (const step of palm ? [] : [1, n])
    for (let b = step; b < all.length; b++) {
      const a = b - step;
      if (!wood[a] || !wood[b] || wood[a] + wood[b] > fine ** 2 || wood[a - step] || wood[b + step]) continue;
      const [to, from] = wood[b] > wood[a] ? [b, a] : [a, b];
      for (let k = 7; k < 14; k++) {
        sums[to * 14 + k] += sums[from * 14 + k];
        sums[from * 14 + k] = 0;
      }
      const moved = wood[from];
      for (const counts of [all, wood]) {
        counts[to] += moved;
        counts[from] -= moved;
      }
    }
  /** Pixels with this many samples or more take about the area of all samples. */
  const least = (counts: Float32Array) => {
    const pixels = Math.round(counts.reduce((a, b) => a + b) / fine ** 2);
    return Math.max(1, counts.slice().sort().at(-Math.max(1, pixels))!);
  };
  const some = palm ? 0 : least(all),
    twig = palm ? 0 : least(wood);
  for (let i = 0; i < all.length; i++) {
    if (!all[i]) continue;
    const bare = palm ? wood[i] >= all[i] * 0.5 : wood[i] >= twig,
      leaves = !bare && wood[i] < all[i],
      s = i * 14 + (leaves ? 0 : 7);
    // Without its leaves a twig stands alone. Filtering would thin it further.
    // A leaning palm needs fractional coverage on both sides of the stem.
    // Snapping both halves into one pixel makes a staircase. Keep the
    // finest tips in the filter footprint without making them solid.
    cover[i] = palm
      ? Math.min(255, Math.round((255 * all[i]) / (fine * fine)))
      : bare
        ? 255
        : Math.min(255, Math.max(1, (cut * all[i]) / some));
    const length = Math.hypot(sums[s + 4], sums[s + 5], sums[s + 6]) || 1;
    for (let k = 0; k < 3; k++) {
      colour[i * 3 + k] = sums[s + 1 + k] / sums[s];
      side[i * 4 + k] = 128 + (127 * sums[s + 4 + k]) / length;
    }
    side[i * 4 + 3] = leaves ? 255 : 0;
  }
  return { cover, rgb: colour, surface: side };
}
