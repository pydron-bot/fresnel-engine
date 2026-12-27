import * as T from 'three/webgpu';
import { dilateAlphaBleed, hyperTexturePainters } from '../../webgpu/foliage/hyperTextures';
import { allAtOnce, type Steps } from '../../core/steps';
import { special, family, seedling, species } from './kinds';
import type { TreeShape } from './grow';

// Filter colour by covered area. Rescale alpha at each mip so alpha testing
// still covers the same fraction of the image. Never compound the correction.
export function cutout(data: Uint8Array, size: number) {
  const tex = new T.DataTexture(data, size, size);
  tex.colorSpace = T.SRGBColorSpace;
  tex.magFilter = T.LinearFilter;
  tex.minFilter = T.LinearMipmapLinearFilter;
  const coverage = (bytes: Uint8Array) => {
    let n = 0;
    for (let i = 3; i < bytes.length; i += 4) if (bytes[i] >= 97) n++;
    return (n * 4) / bytes.length;
  };
  const goal = coverage(data);
  tex.mipmaps = [{ data, width: size, height: size }];
  while (size > 1) {
    const next = new Uint8Array(size * size);
    const bins = new Uint32Array(256);
    let j = 0;
    for (let y = 0; y < size; y += 2)
      for (let x = 0; x < size; x += 2) {
        let a = 0,
          r = 0,
          g = 0,
          b = 0;
        for (let row = 0; row < 2; row++)
          for (let col = 0; col < 2; col++) {
            const i = ((y + row) * size + x + col) * 4,
              w = data[i + 3];
            a += w;
            r += w * data[i];
            g += w * data[i + 1];
            b += w * data[i + 2];
          }
        const from = (y * size + x) * 4;
        next[j++] = a ? Math.round(r / a) : data[from];
        next[j++] = a ? Math.round(g / a) : data[from + 1];
        next[j++] = a ? Math.round(b / a) : data[from + 2];
        bins[(next[j++] = Math.round(a / 4))]++;
      }
    size /= 2;
    data = next;
    const pixels = next.slice();
    let threshold = 255,
      n = 0;
    while (threshold > 1 && n + bins[threshold] < goal * size * size) n += bins[threshold--];
    // The first downsample can have thousands of half-covered texels tied
    // at the boundary. Distribute those ties along the edge with an error accumulator.
    const share = (Math.round(goal * size * size) - n) / Math.max(1, bins[threshold]);
    let error = 0.5;
    for (let i = 3; i < pixels.length; i += 4) {
      const a = next[i];
      if (a === threshold) {
        error += share;
        pixels[i] = error >= 1 ? 108 : 86;
        if (error >= 1) error--;
      } else pixels[i] = a > threshold ? Math.max(109, a) : Math.min(85, a);
    }
    tex.mipmaps.push({ data: pixels, width: size, height: size });
  }
  tex.needsUpdate = true;
  return tex;
}

type RGB = [number, number, number];
const inks: Record<string, RGB> = {
  weeping_willow: [145, 166, 70],
  lombardy_poplar: [106, 141, 67],
  birch: [154, 186, 68],
  cypress: [53, 102, 63],
  umbrella_acacia: [158, 169, 80],
  cherry_blossom: [249, 162, 185],
  baobab: [130, 160, 67],
  coconut_palm: [88, 157, 64],
  date_palm: [91, 151, 104],
  fan_palm: [113, 163, 78],
  saguaro: [255, 223, 165],
  prickly_pear: [255, 97, 104],
  barrel_cactus: [255, 175, 45],
  bamboo: [143, 175, 69],
  pine: [74, 125, 83],
  oak: [116, 156, 62],
  aspen: [152, 183, 78],
  ash: [104, 154, 74],
  bush: [78, 147, 78],
  trellis: [99, 143, 56],
};
/** Red, green, blue and alpha of a kind's leaf picture, at any size. */
export function paint(kind: string, size: number, firstFlush: number | boolean) {
  let state = 731;
  for (const c of kind) state = Math.imul(state, 31) + c.charCodeAt(0);
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const data = new Uint8Array(size * size * 4);
  const ink = inks[kind] ?? inks.oak;
  // In local blade coordinates the two halves fold towards the midrib.
  function blade(
    x: number,
    y: number,
    dx: number,
    dy: number,
    width: number,
    col: RGB,
    gain: number,
    stem = false,
  ) {
    const l = Math.hypot(dx, dy),
      c = dx / l,
      s = dy / l;
    const y1 = Math.min(size - 1, Math.ceil((Math.max(y, y + dy) + width) * size));
    const x1 = Math.min(size - 1, Math.ceil((Math.max(x, x + dx) + width) * size));
    for (let j = Math.max(0, Math.floor((Math.min(y, y + dy) - width) * size)); j <= y1; j++)
      for (let i = Math.max(0, Math.floor((Math.min(x, x + dx) - width) * size)); i <= x1; i++) {
        const a = (i + 0.5) / size - x,
          b = (j + 0.5) / size - y;
        const t = (a * c + b * s) / l,
          u = (b * c - a * s) / width;
        if (t < 0 || t > 1) continue;
        const outline = stem
          ? 1 - t * 0.55
          : Math.pow(Math.sin(t * Math.PI), kind === 'aspen' ? 0.45 : 0.72) *
            (kind === 'oak' ? 1 + 0.18 * Math.sin(t * 25) : 1);
        if (Math.abs(u) > outline) continue;
        const f =
          gain *
          (stem
            ? 1
            : 0.85 +
              0.25 * t +
              0.14 * u +
              (Math.abs(u) < 0.07 ? 0.23 : 0) +
              0.035 * Math.cos((t - Math.abs(u) * 0.09) * 38));
        const k = (j * size + i) * 4;
        for (let m = 0; m < 3; m++) data[k + m] = Math.min(255, col[m] * f);
        data[k + 3] = 255;
      }
  }
  /** A leaf that keeps off the border of the picture, where it would be cut straight. */
  function leaf(x: number, y: number, angle: number, length: number, width: number, gain: number) {
    const edge = 0.02 + width * 0.6;
    const dx = length * Math.cos(angle);
    let dy = length * Math.sin(angle);
    if (y + dy < edge) dy = Math.abs(dy);
    const inside = (from: number, d: number) =>
      from + Math.max(0, edge - Math.min(from, from + d)) - Math.max(0, Math.max(from, from + d) - 1 + edge);
    blade(inside(x, dx), inside(y, dy), dx, dy, width, ink, gain);
  }
  const wood: RGB = [104, 86, 48];
  if (firstFlush) {
    // Secondary leaflets grow along the same stalk over the next two years.
    for (let j = 0; j < (Number(firstFlush) - 1) * 3; j++)
      for (const sign of [-1, 1]) {
        const y = 0.08 + j * 0.11;
        const dx = sign * (0.35 + 0.09 * rand());
        blade(0.5, y, dx, 0.22, 0.009, wood, 1, true);
        for (let i = 1; i <= 4; i++)
          blade(
            0.5 + (dx * i) / 5,
            y + (0.22 * i) / 5,
            sign * 0.11,
            i % 2 ? 0.15 : -0.07,
            0.05,
            ink,
            0.8 + rand() * 0.4,
          );
      }
    blade(0.5, 0, 0, 0.82, 0.018, wood, 1.12, true);
    if (kind === 'ash') {
      for (let i = 0; i < 4; i++)
        for (const sign of [-1, 1]) {
          blade(0.5, 0.13 + i * 0.18, sign * (0.42 - i * 0.06), 0.23, 0.069, ink, 1 + 0.09 * i);
        }
      blade(0.5, 0.74, 0, 0.25, 0.067, ink, 1.3);
    } else if (kind === 'bush') {
      for (const sign of [-1, 1]) blade(0.5, 0.13, sign * 0.39, 0.43, 0.14, ink, 1.12);
      blade(0.5, 0.31, 0, 0.67, 0.19, ink, 1.3);
    } else {
      const round = kind === 'aspen';
      blade(0.5, round ? 0.29 : 0.05, 0, round ? 0.66 : 0.93, round ? 0.32 : 0.227, ink, 1.22);
      for (let i = 1; i < 6; i++)
        for (const sign of [-1, 1]) blade(0.5, 0.29 + i * 0.085, sign * 0.14, 0.12, 0.007, ink, 1.52, true);
    }
  } else if (kind === 'weeping_willow') {
    // Four different sprays share the existing cutout. Keep a gutter
    // around each quadrant for bilinear filtering.
    for (let patch = 0; patch < 4; patch++) {
      const x0 = (patch % 2) * 0.5 + 0.25,
        y0 = Math.floor(patch / 2) * 0.5 + 0.016;
      const shoots = [5, 3, 4, 5][patch],
        slope = [-0.015, 0.015, 0.012, -0.013][patch];
      for (let i = 0; i < shoots; i++) {
        const f = i / (shoots - 1) - 0.5;
        const x = x0 + f * 0.083,
          dx = f * 0.252 + slope;
        const dy = 0.447 * (1 - 0.44 * rand() ** 2 - 0.19 * Math.abs(f));
        blade(x, y0, dx, dy, 0.0048, wood, 0.86, true);
        for (let j = 0; j < 16; j++) {
          const t = (j + rand() * 0.89) / 16;
          blade(
            x + t * dx,
            y0 + t * dy,
            (j % 2 ? 1 : -1) * (0.018 + rand() * 0.046),
            0.026 + rand() * 0.032,
            0.011 + rand() * 0.011,
            ink,
            0.6 + 0.55 * rand() + 0.13 * t,
          );
        }
      }
    }
  } else if (family(kind) === 'frond') {
    // The leaflets of a feather are narrow at their root. This closes the gaps along the rib.
    if (kind !== 'fan_palm') blade(0.5, 0.01, 0, 0.97, 0.055, ink, 0.8);
    blade(0.5, 0, 0, 1, 0.022, ink, 0.94, true);
    for (let i = 0; i < 68; i++) {
      const t = i / 68,
        sign = i % 2 ? -1 : 1;
      if (kind === 'fan_palm') {
        const a = 2.87 * (t - 0.5);
        blade(
          0.5,
          0.36,
          Math.sin(a) * 0.465,
          Math.cos(a) * (0.52 + 0.11 * rand()),
          0.021,
          ink,
          0.68 + 0.54 * rand(),
        );
      } else {
        const w = 0.46 * (0.32 + 0.68 * Math.sin(t * 3.1));
        blade(
          0.5,
          0.04 + t * 0.91,
          sign * w * (0.73 + 0.27 * rand()),
          0.11 * (1 - t),
          kind === 'date_palm' ? 0.013 : 0.021,
          ink,
          0.68 + 0.5 * rand(),
        );
      }
    }
  } else if (family(kind) === 'cactus') {
    for (let j = 0; j < 23; j++) {
      const a = j * 2.4,
        l = 0.45 - 0.013 * j;
      blade(0.5, 0.5, l * Math.cos(a), l * Math.sin(a), 0.094, ink, 0.76 + rand() * 0.48);
    }
  } else {
    blade(0.5, 0, 0.01, 0.82, 0.011, wood, 1, true);
    const needles = kind === 'pine' || kind === 'cypress';
    for (let i = 0; i < 10; i++) {
      const sign = i % 2 ? -1 : 1,
        from = 0.08 + i * 0.062,
        x = 0.5 + from * 0.012;
      const dx = sign * (0.13 + 0.17 * Math.sin(0.5 + i * 0.36) + rand() * 0.046),
        dy = 0.14 + rand() * 0.09;
      blade(x, from, dx, dy, 0.007, wood, 1, true);
      for (let k = 0; k < 8; k++) {
        const t = (k + 0.4) / 8,
          a = Math.atan2(dy, dx) + (k % 2 ? 1 : -1) * (0.55 + 0.65 * rand()) * (k === 7 ? 0.16 : 1);
        const length = (needles ? 0.16 : 0.127) * (0.7 + 0.46 * rand());
        const w = needles ? 0.019 : kind === 'ash' || kind === 'bamboo' ? 0.034 : 0.049;
        const px = x + dx * t,
          py = from + dy * t;
        const tone = 0.7 + 0.28 * rand() + 0.22 * t + 0.11 * from;
        if (needles)
          for (let f = -2; f <= 2; f++) {
            const tilt = a + f * 0.22;
            leaf(px, py, tilt, length, 0.005, tone + f * 0.055);
          }
        else if (kind === 'cherry_blossom') {
          for (let m = 0; m < 5; m++)
            leaf(px, py, a + m * 1.257, 0.082, 0.039, tone + 0.18 * rand());
        } else leaf(px, py, a, length, w, tone);
      }
    }
  }
  return data;
}

// Scars run around a palm, bamboo has pale nodes, and cactus areoles
// use a staggered grid with a small star of spines around each centre.
function surface(kind: string, texture: T.DataTexture, size: number, ribs: number) {
  const data = texture.image.data!,
    base = inks[kind],
    type = family(kind);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (x + y * size),
        u = x / size,
        v = y / size;
      const noise = (data[i] + data[i + 1]) * 0.002;
      if (kind === 'birch') {
        // Pale paper, broken horizontal lenticels and a few dark peels.
        const row = Math.floor(v * 16);
        const dash = Math.sin(6.283 * (u * (3 + (row % 5)) + row * 0.37));
        const line = Math.abs(((v * 16) % 1) - 0.49 - 0.09 * Math.sin(12.566 * u + row));
        const scar = line < 0.06 + 0.1 * dash && dash > 0.05;
        const paper = scar ? 43 + noise * 17 : Math.min(251, 217 + data[i] * 0.16);
        data[i] = paper;
        data[i + 1] = paper - 3;
        data[i + 2] = paper - 9;
      } else if (kind === 'lombardy_poplar' || kind === 'cypress') {
        const warm = kind === 'cypress';
        const value = 46 + data[i] * 0.91;
        data[i] = value * (warm ? 1.16 : 1);
        data[i + 1] = value * (warm ? 0.86 : 0.95);
        data[i + 2] = value * (warm ? 0.66 : 0.83);
      } else if (type === 'cactus' || kind === 'bamboo') {
        const stripe = Math.cos(u * Math.PI * ribs * 2);
        const row = v * 6,
          dx = ((u * ribs + Math.floor(row) * 0.5) % 1) - 0.5,
          dy = (row % 1) - 0.5;
        const distance = Math.hypot(dx, dy),
          rays = Math.cos(Math.atan2(dy, dx) * 7);
        const spine = distance < 0.065 || (distance < 0.25 && rays > 0.9);
        const f = kind === 'bamboo' ? (v < 0.06 ? 1.32 : 0.87 + stripe * 0.05) : 0.89 + stripe * 0.14;
        const skin =
          kind === 'saguaro'
            ? [83, 147, 92]
            : kind === 'prickly_pear'
              ? [114, 166, 103]
              : kind === 'bamboo'
                ? [132, 167, 66]
                : [78, 131, 74];
        for (let c = 0; c < 3; c++)
          data[i + c] = spine && type === 'cactus' ? [243, 213, 150][c] : skin[c] * (f + noise * 0.3);
      } else if (type === 'frond') {
        const ring = (v * 4 + 0.03 * Math.sin(19 * u)) % 1;
        const gain = ring < 0.08 ? 0.53 : ring < 0.19 ? 1.18 : 0.81 + noise * 0.57;
        for (let c = 0; c < 3; c++) data[i + c] = [151, 122, 86][c] * gain * (0.86 + base[c] * 0.0016);
      } else {
        const scar = kind === 'cherry_blossom' && Math.sin(173 * v + Math.cos(18 * u)) > 0.92 ? 1.5 : 1;
        for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, data[i + c] * scar * (0.74 + 0.0025 * base[c]));
      }
    }
}

// Build only what is used. A recipe's three levels share one pair of images.
export function library(high: boolean) {
  const side = high ? 512 : 256;
  function* make(kind: string, bark: TreeShape['bark'], ribs: number, firstFlush: number) {
    const wood = yield* hyperTexturePainters.bakeBark(bark, side);
    wood.roughness.dispose();
    yield 'bark';
    if (special(kind)) surface(kind, wood.albedo, side, ribs);
    yield 'surface';
    const leaves = paint(kind, side, firstFlush);
    dilateAlphaBleed(leaves, side, 4);
    return { wood: wood.albedo, normal: wood.normal, leaves: cutout(leaves, side) };
  }
  type Set = ReturnType<typeof make> extends Steps<infer S> ? S : never;
  const cache = new Map<string, Set>();
  let disposed = false;
  return {
    side,
    /** Given back. Whoever still holds a texture frees it again after using it. */
    get disposed() {
      return disposed;
    },
    /** Paint a tree's textures a piece at a time, or return the ones that are there. */
    *steps({ recipe, bark }: TreeShape): Steps<Set> {
      const kind = species(recipe.preset);
      const ribs = kind === 'saguaro' || kind === 'barrel_cactus' ? recipe.ribs : 12;
      const firstFlush = seedling(recipe.preset, recipe.years) ? recipe.years : 0;
      const key = kind + ribs + (firstFlush ? 'young' + firstFlush : '');
      if (!cache.has(key)) {
        const made = yield* make(kind, bark, ribs, firstFlush);
        // Two trees of a kind may have been painted side by side.
        if (!cache.has(key)) cache.set(key, made);
      }
      return cache.get(key)!;
    },
    get(shape: TreeShape) {
      return allAtOnce(this.steps(shape));
    },
    dispose() {
      disposed = true;
      for (const set of cache.values()) for (const image of Object.values(set)) image.dispose();
      cache.clear();
    },
  };
}
