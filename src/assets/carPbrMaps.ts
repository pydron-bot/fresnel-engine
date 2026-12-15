/**
 * `src/assets/carPbrMaps.ts` — Procedural PBR texture sets for vehicles (`kit:vehicles`).
 * Extracted from `src/world/urbanTextures.ts` so `kit:vehicles` (`vehicleGlb.ts`) never imports
 * `kit:urban`, breaking the `kit:urban <-> kit:vehicles` cycle.
 */
import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
}

function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function fbmTile(u: number, v: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = period;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const px = ((u * freq) % freq + freq) % freq;
    const py = ((v * freq) % freq + freq) % freq;
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = (x0 + 1) % freq;
    const y1 = (y0 + 1) % freq;
    const fx = px - x0;
    const fy = py - y0;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = hash2(x0, y0, seed + o * 31);
    const n10 = hash2(x1, y0, seed + o * 31);
    const n01 = hash2(x0, y1, seed + o * 31);
    const n11 = hash2(x1, y1, seed + o * 31);
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    sum += (nx0 + (nx1 - nx0) * sy) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function makeDataTex(data: Uint8Array, w: number, h: number, srgb: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const metalCache = new Map<number, PbrTextureSet>();

/** 128×128 Weathered painted metal / brushed gunmetal PBR set for vehicle chassis/trim. */
export function createUrbanMetalPbrMaps(size = 128): PbrTextureSet {
  const hit = metalCache.get(size);
  if (hit) return hit;
  const alb = new Uint8Array(size * size * 4);
  const rgh = new Uint8Array(size * size * 4);
  const bmp = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const streak = fbmTile(u * 4, v * 0.5, 4, 2, 601);
      const blotch = fbmTile(u, v, 6, 3, 607);
      const scratch = hash2(x, y, 613) > 0.96 ? 18 : 0;
      const seam = (x % 64 === 0 || y % 64 === 0) ? -22 : 0;
      const lum = Math.max(150, Math.min(252, Math.round(224 + (streak - 0.5) * 22 + (blotch - 0.5) * 24 + scratch + seam)));
      const i = (y * size + x) * 4;
      alb[i] = alb[i + 1] = alb[i + 2] = lum; alb[i + 3] = 255;
      const rv = Math.max(70, Math.min(220, Math.round((0.46 + (blotch - 0.5) * 0.24 - scratch * 0.008) * 255)));
      rgh[i] = rgh[i + 1] = rgh[i + 2] = rv; rgh[i + 3] = 255;
      bmp[i] = bmp[i + 1] = bmp[i + 2] = Math.max(0, Math.min(255, Math.round(135 + (streak - 0.5) * 45 + seam * 2 + scratch * 2))); bmp[i + 3] = 255;
    }
  }
  const set: PbrTextureSet = {
    map: makeDataTex(alb, size, size, true),
    roughnessMap: makeDataTex(rgh, size, size, false),
    bumpMap: makeDataTex(bmp, size, size, false),
  };
  metalCache.set(size, set);
  return set;
}

/** 128×128 Metallic micro-flake car paint roughness/bump + ribbed rubber tire tread PBR sets. */
export function createCarDetailPbrMaps(size = 128): { paint: PbrTextureSet; tire: PbrTextureSet } {
  const pAlb = new Uint8Array(size * size * 4);
  const pRgh = new Uint8Array(size * size * 4);
  const pBmp = new Uint8Array(size * size * 4);
  const tAlb = new Uint8Array(size * size * 4);
  const tRgh = new Uint8Array(size * size * 4);
  const tBmp = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const fl = hash2(x, y, 701);
      const sparkle = fl > 0.88 ? 20 : (fl - 0.5) * 10;
      const pl = Math.max(215, Math.min(255, Math.round(244 + sparkle)));
      pAlb[i] = pAlb[i + 1] = pAlb[i + 2] = pl; pAlb[i + 3] = 255;
      pRgh[i] = pRgh[i + 1] = pRgh[i + 2] = Math.round((0.18 + (fl - 0.5) * 0.08) * 255); pRgh[i + 3] = 255;
      pBmp[i] = pBmp[i + 1] = pBmp[i + 2] = Math.round((0.5 + (fl - 0.5) * 0.25) * 255); pBmp[i + 3] = 255;

      const groove = (y % 8 < 2) || ((x + (y >> 2) * 3) % 16 < 2);
      const tl = groove ? 32 : 58 + (hash2(x, y, 709) - 0.5) * 14;
      tAlb[i] = tAlb[i + 1] = tAlb[i + 2] = Math.round(tl); tAlb[i + 3] = 255;
      tRgh[i] = tRgh[i + 1] = tRgh[i + 2] = groove ? 245 : 212; tRgh[i + 3] = 255;
      tBmp[i] = tBmp[i + 1] = tBmp[i + 2] = groove ? 40 : 210; tBmp[i + 3] = 255;
    }
  }
  return {
    paint: {
      map: makeDataTex(pAlb, size, size, true),
      roughnessMap: makeDataTex(pRgh, size, size, false),
      bumpMap: makeDataTex(pBmp, size, size, false),
    },
    tire: {
      map: makeDataTex(tAlb, size, size, true),
      roughnessMap: makeDataTex(tRgh, size, size, false),
      bumpMap: makeDataTex(tBmp, size, size, false),
    },
  };
}
