/**
 * Pure TypeScript tileable procedural height, albedo & normal map builders (`src/experimental/deepSurfaces/heights.ts`).
 * Zero Three.js / DOM imports — safe in Node tests, workers, and WebGPU/WebGL runtimes.
 */
import type { DeepSurfaceKind, DeepSurfacePreset, HeightMapData, RaymarchHit } from './types';

export const DEEP_SURFACE_PRESETS: Readonly<Record<DeepSurfaceKind, DeepSurfacePreset>> = {
  brick: { id: 'brick', label: 'Brick', depthScale: 0.068, roughness: 0.78, creviceRoughness: 0.96, note: 'Deep recessed lime mortar & chipped kiln brick.' },
  cobbles: { id: 'cobbles', label: 'Cobbles', depthScale: 0.085, roughness: 0.52, creviceRoughness: 0.95, note: 'Domed granite setts with sandy joints.' },
  bark: { id: 'bark', label: 'Bark', depthScale: 0.095, roughness: 0.88, creviceRoughness: 0.98, note: 'Furrowed oak bark plates & dark fissures.' },
  roof_tiles: { id: 'roof_tiles', label: 'Roof Tiles', depthScale: 0.092, roughness: 0.64, creviceRoughness: 0.92, note: 'Overlapping curved terracotta barrel tiles.' },
  gravel: { id: 'gravel', label: 'Gravel', depthScale: 0.062, roughness: 0.82, creviceRoughness: 0.96, note: 'Layered sharp river-stone aggregate.' },
  carved_stone: { id: 'carved_stone', label: 'Carved Stone', depthScale: 0.088, roughness: 0.66, creviceRoughness: 0.94, note: 'Beveled ashlar stone blocks & chiseled relief.' },
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const span = b - a;
  const t = clamp01((x - a) / (Math.abs(span) < 1e-6 ? 1e-6 : span));
  return t * t * (3 - 2 * t);
};

/** Tileable integer hash ∈ [0, 1). */
function hash2(ix: number, iy: number, period: number, seed = 0): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth periodic value noise over [0, 1]². */
function tNoise(u: number, v: number, period: number, seed = 0): number {
  const fx = u * period, fy = v * period;
  const ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy, period, seed);
  const b = hash2(ix + 1, iy, period, seed);
  const c = hash2(ix, iy + 1, period, seed);
  const d = hash2(ix + 1, iy + 1, period, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

function tFbm(u: number, v: number, baseP: number, seed = 0): number {
  return tNoise(u, v, baseP, seed) * 0.55
    + tNoise(u, v, baseP * 2, seed + 17) * 0.30
    + tNoise(u, v, baseP * 4, seed + 43) * 0.15;
}

function evalSurfacePixel(kind: DeepSurfaceKind, u: number, v: number): [number, number, number, number] {
  // Returns [height ∈ 0..1, r, g, b ∈ 0..1]
  if (kind === 'brick') {
    const rows = 8, cols = 4;
    const ry = v * rows;
    const ri = Math.floor(ry);
    const fy = ry - ri;
    const rx = u * cols + (ri % 2) * 0.5;
    const ci = Math.floor(rx);
    const fx = rx - ci;
    const warp = (tFbm(u, v, 12, 5) - 0.5) * 0.045;
    const ex = Math.min(fx, 1 - fx) + warp;
    const ey = Math.min(fy, 1 - fy) + warp * 1.4;
    const brickMask = smooth(0.032, 0.11, ex) * smooth(0.055, 0.16, ey);
    const id = hash2(ci, ri, cols * 2, 11);
    const grain = tFbm(u, v, 16, 23);
    const h = brickMask * (0.68 + 0.22 * grain + (id - 0.5) * 0.12) + (1 - brickMask) * (0.08 + 0.06 * grain);
    const br = 0.62 + id * 0.18 + (grain - 0.5) * 0.10;
    const bg = 0.27 + id * 0.08 + (grain - 0.5) * 0.06;
    const bb = 0.19 + id * 0.06 + (grain - 0.5) * 0.05;
    const mr = 0.62 + (grain - 0.5) * 0.08;
    const mg = 0.58 + (grain - 0.5) * 0.07;
    const mb = 0.52 + (grain - 0.5) * 0.06;
    return [clamp01(h), lerp(mr, br, brickMask), lerp(mg, bg, brickMask), lerp(mb, bb, brickMask)];
  }
  if (kind === 'cobbles') {
    const n = 6;
    const rx = u * n, ry = v * n;
    const ri = Math.floor(ry);
    const off = (ri % 2) * 0.5;
    const cx = rx + off;
    const ix = Math.floor(cx), iy = ri;
    let bestD = 9, bestH = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const jx = (hash2(ix + dx, iy + dy, n * 2, 31) - 0.5) * 0.26;
        const jy = (hash2(ix + dx, iy + dy, n * 2, 57) - 0.5) * 0.26;
        const px = ix + dx + 0.5 + jx;
        const py = iy + dy + 0.5 + jy;
        const dist = Math.hypot((cx - px) * 0.94, (ry - py) * 1.06);
        if (dist < bestD) { bestD = dist; bestH = hash2(ix + dx, iy + dy, n * 2, 83); }
      }
    }
    const dome = smooth(0.56, 0.14, bestD);
    const grain = tFbm(u, v, 16, 4);
    const h = dome * (0.72 + 0.24 * Math.sqrt(dome) - 0.06 * bestH) + 0.08 * grain;
    const stoneTone = 0.34 + bestH * 0.22 + (grain - 0.5) * 0.08;
    const warm = bestH > 0.55 ? 0.05 : -0.02;
    const cr = lerp(0.24, stoneTone + warm, dome);
    const cg = lerp(0.22, stoneTone, dome);
    const cb = lerp(0.18, stoneTone - warm * 0.6, dome);
    return [clamp01(h), clamp01(cr), clamp01(cg), clamp01(cb)];
  }
  if (kind === 'bark') {
    const warp = (tFbm(u, v, 6, 9) - 0.5) * 0.14;
    const furrow = Math.sin((u + warp) * Math.PI * 2 * 10);
    const plate = Math.sin((v * 5 + tNoise(u, v, 8, 21) * 1.8) * Math.PI * 2);
    const f1 = smooth(-0.75, 0.55, furrow) * (0.75 + 0.25 * smooth(-0.8, 0.8, plate));
    const grain = tFbm(u * 2, v * 0.7, 16, 13);
    const h = f1 * (0.62 + 0.35 * grain) + 0.05 * grain;
    const moss = clamp01((1 - f1) * tNoise(u, v, 8, 71) * 1.3 - 0.25);
    const r = lerp(lerp(0.12, 0.35, f1), 0.18, moss) + (grain - 0.5) * 0.08;
    const g = lerp(lerp(0.09, 0.26, f1), 0.29, moss) + (grain - 0.5) * 0.06;
    const b = lerp(lerp(0.07, 0.19, f1), 0.11, moss) + (grain - 0.5) * 0.05;
    return [clamp01(h), clamp01(r), clamp01(g), clamp01(b)];
  }
  if (kind === 'roof_tiles') {
    const cols = 6, rows = 5;
    const fx = (u * cols) % 1;
    const fy = (v * rows) % 1;
    const ri = Math.floor(v * rows);
    const ci = Math.floor(u * cols);
    const id = hash2(ci, ri, cols * 2, 19);
    const arch = Math.sqrt(Math.max(0, 1 - Math.pow(fx * 2 - 1, 2)));
    const overlap = smooth(0.0, 0.14, fy) * (1 - 0.42 * fy);
    const grain = tFbm(u, v, 14, 3);
    const h = clamp01(arch * (0.58 + 0.36 * overlap) + 0.05 * grain);
    const r = 0.66 + (id - 0.5) * 0.12 + (grain - 0.5) * 0.08;
    const g = 0.31 + (id - 0.5) * 0.07 + (grain - 0.5) * 0.05;
    const b = 0.19 + (id - 0.5) * 0.05 + (grain - 0.5) * 0.04;
    return [h, clamp01(r * (0.72 + 0.3 * arch)), clamp01(g * (0.72 + 0.3 * arch)), clamp01(b * (0.72 + 0.3 * arch))];
  }
  if (kind === 'gravel') {
    const n = 10;
    const rx = u * n, ry = v * n;
    const ix = Math.floor(rx), iy = Math.floor(ry);
    let d1 = 9, id = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const px = ix + dx + 0.2 + hash2(ix + dx, iy + dy, n, 3) * 0.6;
        const py = iy + dy + 0.2 + hash2(ix + dx, iy + dy, n, 9) * 0.6;
        const dist = Math.hypot(rx - px, ry - py);
        if (dist < d1) { d1 = dist; id = hash2(ix + dx, iy + dy, n, 41); }
      }
    }
    const chip = smooth(0.62, 0.08, d1);
    const fine = tFbm(u, v, 24, 67);
    const h = clamp01(chip * (0.52 + 0.40 * fine) + (1 - chip) * 0.12);
    const base = 0.34 + id * 0.28 + (fine - 0.5) * 0.12;
    return [h, clamp01(base + (id - 0.5) * 0.07), clamp01(base), clamp01(base - (id - 0.5) * 0.06)];
  }
  // carved_stone
  const n = 2;
  const fx = (u * n) % 1, fy = (v * n) % 1;
  const ex = Math.min(fx, 1 - fx), ey = Math.min(fy, 1 - fy);
  const frame = smooth(0.03, 0.11, Math.min(ex, ey));
  const diam = Math.abs(fx - 0.5) + Math.abs(fy - 0.5);
  const boss = smooth(0.42, 0.14, diam);
  const ring = Math.exp(-Math.pow((diam - 0.33) / 0.045, 2));
  const grain = tFbm(u, v, 16, 88);
  const h = clamp01(frame * (0.48 + 0.34 * boss - 0.26 * ring) + 0.08 * grain);
  const tone = 0.58 + (grain - 0.5) * 0.12 + 0.08 * boss - 0.18 * ring - 0.18 * (1 - frame);
  return [h, clamp01(tone * 1.02), clamp01(tone * 0.99), clamp01(tone * 0.91)];
}

export function generateHeightMap(kind: DeepSurfaceKind, size = 256): HeightMapData {
  const height = new Uint8Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const hFloat = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const [h, r, g, b] = evalSurfacePixel(kind, u, v);
      const idx = y * size + x;
      hFloat[idx] = h;
      height[idx] = Math.round(h * 255);
      albedo[idx * 4 + 0] = Math.round(r * 255);
      albedo[idx * 4 + 1] = Math.round(g * 255);
      albedo[idx * 4 + 2] = Math.round(b * 255);
      albedo[idx * 4 + 3] = 255;
    }
  }

  // Tile-wrapping central-difference tangent normals
  const strength = DEEP_SURFACE_PRESETS[kind].depthScale * 38.0;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (hFloat[y * size + xp] - hFloat[y * size + xm]) * strength;
      const dy = (hFloat[yp * size + x] - hFloat[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * inv, ny = -dy * inv, nz = inv;
      const i4 = (y * size + x) * 4;
      normal[i4 + 0] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[i4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[i4 + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[i4 + 3] = 255;
    }
  }
  return { size, height, albedo, normal };
}

/** Deterministic CPU POM reference raymarch (matches GPU shader logic for unit verification). */
export function raymarchHeightField(
  map: HeightMapData,
  u0: number,
  v0: number,
  viewTan: readonly [number, number, number],
  depthScale: number,
  steps = 12,
  clipSilhouette = false,
): RaymarchHit {
  const sample = (u: number, v: number) => {
    const uw = ((u % 1) + 1) % 1;
    const vw = ((v % 1) + 1) % 1;
    const x = Math.min(map.size - 1, Math.floor(uw * map.size));
    const y = Math.min(map.size - 1, Math.floor(vw * map.size));
    return 1 - map.height[y * map.size + x] / 255;
  };
  const vz = Math.max(0.18, Math.abs(viewTan[2]));
  const du = (-viewTan[0] / vz) * depthScale / steps;
  const dv = (-viewTan[1] / vz) * depthScale / steps;
  const dd = 1 / steps;
  let u = u0, v = v0, d = 0, h = sample(u, v);
  for (let i = 0; i < steps && d < h; i++) {
    u += du; v += dv; d += dd;
    h = sample(u, v);
  }
  const clipped = clipSilhouette && (u < 0 || u > 1 || v < 0 || v > 1);
  return { u, v, depth: Math.min(1, d), clipped };
}
