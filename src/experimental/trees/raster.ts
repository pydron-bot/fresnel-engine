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
  const posArr = position.array,
    uvArr = uv.array,
    leafArr = leaf.array,
    colArr = color.array,
    nrmArr = g.attributes.normal.array;
  const posStep = position.itemSize,
    uvStep = uv.itemSize,
    leafStep = leaf.itemSize,
    nrmStep = g.attributes.normal.itemSize;
  const leavesImg = maps.leaves.image,
    woodImg = maps.wood.image;
  const size = position.count,
    x = new Float32Array(size),
    y = new Float32Array(size),
    z = new Float32Array(size);
  const depth = new Float32Array(n * n).fill(-Infinity),
    rgb = new Uint8ClampedArray(n * n * 3);
  const surface = new Uint8ClampedArray(n * n * 4);
  const cp = Math.cos(pitch),
    sp = Math.sin(pitch),
    c = Math.cos(angle),
    s = Math.sin(angle);
  const invH = n / horizontal,
    invE = n / extent,
    halfN = n * 0.5;
  for (let i = 0; i < size; i++) {
    const o = i * posStep;
    const px = posArr[o],
      py = posArr[o + 1],
      pz = posArr[o + 2];
    x[i] = halfN + (px * c - pz * s) * invH;
    const height = py - mid,
      forward = px * s + pz * c;
    y[i] = halfN + (cp * height - sp * forward) * invE;
    z[i] = sp * height + cp * forward;
  }
  for (let j = 0; j < index.length; j += 3) {
    const a = index[j],
      b = index[j + 1],
      d = index[j + 2];
    const ax = x[a],
      ay = y[a],
      az = z[a];
    const bx = x[b] - ax,
      by = y[b] - ay,
      dx = x[d] - ax,
      dy = y[d] - ay,
      det = bx * dy - by * dx;
    if (Math.abs(det) < 1e-6) continue;
    const invDet = 1 / det;
    const dBpx = dy * invDet,
      dDpx = -by * invDet;
    const hiX = Math.min(n - 1, Math.floor(Math.max(ax, x[b], x[d]))),
      hiY = Math.min(n - 1, Math.floor(Math.max(ay, y[b], y[d])));
    const loX = Math.max(0, Math.floor(Math.min(ax, x[b], x[d]))),
      loY = Math.max(0, Math.floor(Math.min(ay, y[b], y[d])));
    if (loX > hiX || loY > hiY) continue;
    const isLeaf = leafArr[a * leafStep];
    const tex = isLeaf ? leavesImg : woodImg;
    const texData = tex.data!,
      tw = tex.width,
      th = tex.height;
    const u0 = uvArr[a * uvStep],
      v0 = uvArr[a * uvStep + 1];
    const duB = uvArr[b * uvStep] - u0,
      dvB = uvArr[b * uvStep + 1] - v0;
    const duD = uvArr[d * uvStep] - u0,
      dvD = uvArr[d * uvStep + 1] - v0;
    const dzB = z[b] - az,
      dzD = z[d] - az;
    const side = det > 0 ? 127 : -127;
    const leafByte = isLeaf * 255;
    const na = a * nrmStep,
      nb = b * nrmStep,
      nd = d * nrmStep;
    const nax = nrmArr[na],
      nay = nrmArr[na + 1],
      naz = nrmArr[na + 2];
    const dnxB = nrmArr[nb] - nax,
      dnyB = nrmArr[nb + 1] - nay,
      dnzB = nrmArr[nb + 2] - naz;
    const dnxD = nrmArr[nd] - nax,
      dnyD = nrmArr[nd + 1] - nay,
      dnzD = nrmArr[nd + 2] - naz;
    const ca = 3 * a,
      cb = 3 * b,
      cd = 3 * d;
    const cr0 = colArr[ca],
      cg0 = colArr[ca + 1],
      cb0 = colArr[ca + 2];
    const dcrB = colArr[cb] - cr0,
      dcgB = colArr[cb + 1] - cg0,
      dcbB = colArr[cb + 2] - cb0;
    const dcrD = colArr[cd] - cr0,
      dcgD = colArr[cd + 1] - cg0,
      dcbD = colArr[cd + 2] - cb0;
    const uStart = loX + 0.5 - ax;
    for (let py = loY; py <= hiY; py++) {
      const v = py + 0.5 - ay;
      let B = (uStart * dy - v * dx) * invDet;
      let D = (v * bx - uStart * by) * invDet;
      const row = py * n;
      for (let px = loX; px <= hiX; px++, B += dBpx, D += dDpx) {
        if (B < 0 || D < 0 || B + D > 1) continue;
        const p = row + px,
          h = az + B * dzB + D * dzD;
        if (depth[p] >= h) continue;
        const tx = Math.floor(tw * (u0 + B * duB + D * duD)) % tw;
        const ty = Math.floor(th * (v0 + B * dvB + D * dvD)) % th;
        const offset = 4 * (ty * tw + tx);
        if (texData[offset + 3] < cut) continue;
        depth[p] = h;
        const nx = nax + B * dnxB + D * dnxD;
        const ny = nay + B * dnyB + D * dnyD;
        const nz = naz + B * dnzB + D * dnzD;
        const forward = nx * s + nz * c;
        const p4 = p * 4,
          p3 = p * 3;
        surface[p4] = 128 + side * (nx * c - nz * s);
        surface[p4 + 1] = 128 + side * (cp * ny - sp * forward);
        surface[p4 + 2] = 128 + side * (sp * ny + cp * forward);
        surface[p4 + 3] = leafByte;
        rgb[p3] = texData[offset] * Math.sqrt(cr0 + B * dcrB + D * dcrD);
        rgb[p3 + 1] = texData[offset + 1] * Math.sqrt(cg0 + B * dcgB + D * dcgD);
        rgb[p3 + 2] = texData[offset + 2] * Math.sqrt(cb0 + B * dcbB + D * dcbD);
      }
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
