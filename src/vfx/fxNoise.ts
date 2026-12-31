/**
 * Fresnel Engine — the tileable noise texture the volumetric effects animate (`src/vfx/fxNoise.ts`).
 *
 * 128² RGBA8, four independent tileable fBm value-noise fields (R: 4 octaves from period 4, G: 3 octaves from period
 * 8, B: 2 octaves from period 16, A: cellular "billow" from period 6), built on the CPU with a seeded hash: no canvas,
 * so it also builds in Node and workers. Sampled with repeat wrapping; two scrolled lookups per pixel give the
 * fireball and smoke their moving, domain-warped surface for the price of two texture fetches (no procedural noise
 * in the shader).
 */
import * as THREE from 'three/webgpu';

const SIZE = 128;

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value noise with `period` cells across the texture, smooth (quintic) interpolation. */
function valueNoise(x: number, y: number, period: number, seed: number): number {
  const fx = (x / SIZE) * period;
  const fy = (y / SIZE) * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * tx * (tx * (tx * 6 - 15) + 10);
  const sy = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
  const w = (i: number) => ((i % period) + period) % period;
  const a = hash2(w(x0), w(y0), seed);
  const b = hash2(w(x0 + 1), w(y0), seed);
  const c = hash2(w(x0), w(y0 + 1), seed);
  const d = hash2(w(x0 + 1), w(y0 + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x: number, y: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x, y, p, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Tileable cellular distance (inverted: 1 at cell centres), for billowing puffs. */
function billow(x: number, y: number, period: number, seed: number): number {
  const fx = (x / SIZE) * period;
  const fy = (y / SIZE) * period;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  let best = 9;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i;
      const gy = cy + j;
      const wx = ((gx % period) + period) % period;
      const wy = ((gy % period) + period) % period;
      const px = gx + hash2(wx, wy, seed);
      const py = gy + hash2(wx, wy, seed + 1);
      const d = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      if (d < best) best = d;
    }
  }
  return Math.max(0, 1 - Math.sqrt(best));
}

/** The noise data (RGBA8, row-major), deterministic. Exposed for tests. */
export function buildFxNoiseData(seed = 7): Uint8Array {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const o = (y * SIZE + x) * 4;
      data[o] = Math.round(fbm(x, y, 4, 4, seed) * 255);
      data[o + 1] = Math.round(fbm(x, y, 8, 3, seed + 101) * 255);
      data[o + 2] = Math.round(fbm(x, y, 16, 2, seed + 211) * 255);
      data[o + 3] = Math.round(billow(x, y, 6, seed + 307) * 255);
    }
  }
  return data;
}

let shared: THREE.DataTexture | null = null;

/** The shared effects noise texture (built once, repeat-wrapped, mipmapped, linear data). */
export function getFxNoiseTexture(): THREE.DataTexture {
  if (shared) return shared;
  const tex = new THREE.DataTexture(buildFxNoiseData(), SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.name = 'vfx: noise';
  tex.userData.keepCpuData = true;
  tex.needsUpdate = true;
  shared = tex;
  return tex;
}
