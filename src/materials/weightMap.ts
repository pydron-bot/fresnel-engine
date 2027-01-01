/**
 * Pure CPU utilities for Job 399 (`src/materials/weightMap.ts`):
 *   - Reoriented Normal Mapping (`reorientNormals`, Barré-Brisebois & Hill)
 *   - Physical UV-to-world-metres scale estimator (`estimateMetersPerUvUnit`)
 *   - 512x512 RGBA material weight map builder from albedo + ORM textures
 *   - Height-field integration from a tangent-space normal map (for static prop POM depth)
 *   - 2048 normal/ORM baker (phone bake path — zero runtime shader cost!)
 *
 * Zero Three.js or DOM imports.
 */
import { SKIN_MATERIAL_PRESETS } from './tileSheet';
import type { BakedDetailResult, SkinMaterialKind, TileSheetData, WeightMapData } from './types';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Reoriented Normal Mapping (RNM) combining a tangent-space base normal with a tangent-space micro-detail normal.
 * Unlike additive blending, RNM correctly tilts detail along sloped macro surfaces (preserving unit length and steep edges).
 */
export function reorientNormals(
  base: readonly [number, number, number],
  detail: readonly [number, number, number],
): [number, number, number] {
  const tx = base[0];
  const ty = base[1];
  const tz = Math.max(0.01, base[2] + 1);
  const ux = -detail[0];
  const uy = -detail[1];
  const uz = detail[2];
  const dotTU = tx * ux + ty * uy + tz * uz;
  const rx = tx * (dotTU / tz) - ux;
  const ry = ty * (dotTU / tz) - uy;
  const rz = tz * (dotTU / tz) - uz;
  const len = Math.hypot(rx, ry, rz) || 1;
  return [rx / len, ry / len, rz / len];
}

/**
 * Estimates `sqrt(sum(worldTriangleArea) / sum(uvTriangleArea))` across a mesh so tile sizes in metres
 * remain consistent across UV islands.
 */
export function estimateMetersPerUvUnit(
  positions: ArrayLike<number>,
  uvs: ArrayLike<number>,
  indices?: ArrayLike<number> | null,
): number {
  const triCount = indices ? Math.floor(indices.length / 3) : Math.floor(positions.length / 9);
  let worldSum = 0;
  let uvSum = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices ? indices[t * 3] : t * 3;
    const i1 = indices ? indices[t * 3 + 1] : t * 3 + 1;
    const i2 = indices ? indices[t * 3 + 2] : t * 3 + 2;
    const ax = positions[i1 * 3] - positions[i0 * 3];
    const ay = positions[i1 * 3 + 1] - positions[i0 * 3 + 1];
    const az = positions[i1 * 3 + 2] - positions[i0 * 3 + 2];
    const bx = positions[i2 * 3] - positions[i0 * 3];
    const by = positions[i2 * 3 + 1] - positions[i0 * 3 + 1];
    const bz = positions[i2 * 3 + 2] - positions[i0 * 3 + 2];
    const cx = ay * bz - az * by;
    const cy = az * bx - ax * bz;
    const cz = ax * by - ay * bx;
    worldSum += 0.5 * Math.hypot(cx, cy, cz);

    const ua = uvs[i1 * 2] - uvs[i0 * 2];
    const va = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
    const ub = uvs[i2 * 2] - uvs[i0 * 2];
    const vb = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];
    uvSum += 0.5 * Math.abs(ua * vb - va * ub);
  }
  if (uvSum <= 1e-8 || worldSum <= 1e-8) return 1;
  return Math.max(0.05, Math.min(200, Math.sqrt(worldSum / uvSum)));
}

/**
 * Classifies each texel of a model's albedo & ORM buffers into a 512x512 RGBA material weight map
 * (sum of RGBA = 255 per pixel). Custom `classify` callback lets each archetype map its Bloodlathe palette cleanly.
 */
export function buildWeightMap(opts: {
  size?: number;
  slots: readonly [SkinMaterialKind, SkinMaterialKind, SkinMaterialKind, SkinMaterialKind];
  albedoRgba: Uint8Array;
  albedoWidth: number;
  albedoHeight: number;
  ormRgba?: Uint8Array | null;
  ormWidth?: number;
  ormHeight?: number;
  classify: (r: number, g: number, b: number, rough: number, metal: number, u: number, v: number) => readonly [number, number, number, number];
}): WeightMapData {
  const size = opts.size ?? 512;
  const rgba = new Uint8Array(size * size * 4);
  const aw = opts.albedoWidth;
  const ah = opts.albedoHeight;
  const ow = opts.ormWidth ?? aw;
  const oh = opts.ormHeight ?? ah;

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    const ay = Math.min(ah - 1, Math.floor(v * ah));
    const oy = Math.min(oh - 1, Math.floor(v * oh));
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const ax = Math.min(aw - 1, Math.floor(u * aw));
      const ox = Math.min(ow - 1, Math.floor(u * ow));
      const ai = (ay * aw + ax) * 4;
      const r = opts.albedoRgba[ai] / 255;
      const g = opts.albedoRgba[ai + 1] / 255;
      const b = opts.albedoRgba[ai + 2] / 255;
      let rough = 0.72;
      let metal = 0.0;
      if (opts.ormRgba) {
        const oi = (oy * ow + ox) * 4;
        rough = opts.ormRgba[oi + 1] / 255;
        metal = opts.ormRgba[oi + 2] / 255;
      }
      const w = opts.classify(r, g, b, rough, metal, u, v);
      const w0 = Math.max(0, w[0]);
      const w1 = Math.max(0, w[1]);
      const w2 = Math.max(0, w[2]);
      const w3 = Math.max(0, w[3]);
      const sum = w0 + w1 + w2 + w3;
      const dst = (y * size + x) * 4;
      if (sum <= 1e-6) {
        rgba[dst] = 255;
        rgba[dst + 1] = 0;
        rgba[dst + 2] = 0;
        rgba[dst + 3] = 0;
      } else {
        const b0 = Math.round((w0 / sum) * 255);
        const b1 = Math.round((w1 / sum) * 255);
        const b2 = Math.round((w2 / sum) * 255);
        rgba[dst] = b0;
        rgba[dst + 1] = b1;
        rgba[dst + 2] = b2;
        rgba[dst + 3] = Math.max(0, Math.min(255, 255 - b0 - b1 - b2));
      }
    }
  }
  return { width: size, height: size, slots: opts.slots, rgba };
}

/** Built-in heuristic classifiers matching Bloodlathe people, animals, ships, and industrial machines. */
export const WEIGHT_CLASSIFIERS = {
  /** Dock robot: `[cast_iron, brushed_metal, worn_wood/painted? -> cast_iron, brushed_metal]`: orange painted metal, gray armor, bare steel joints, glass lamp. */
  robot(r: number, g: number, b: number, rough: number, metal: number): readonly [number, number, number, number] {
    const isOrange = r > b + 0.16 && r > 0.35 && g > 0.15 && g < r * 0.85;
    const isSteel = metal > 0.55 || (rough < 0.42 && Math.max(r, g, b) - Math.min(r, g, b) < 0.10);
    const isWarm = r > 0.72 && g > 0.50 && b < 0.45;
    if (isWarm) return [0.0, 0.0, 0.15, 0.85];
    if (isOrange) return [0.82, 0.18, 0.0, 0.0];
    if (isSteel) return [0.15, 0.85, 0.0, 0.0];
    return [0.55, 0.45, 0.0, 0.0];
  },
  /** Dock worker: `[knit, canvas, leather, skin_pores]`. */
  worker(r: number, g: number, b: number, rough: number): readonly [number, number, number, number] {
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isSkin = r > g && g > b && r > 0.36 && r - b > 0.14 && g - b > 0.05 && lum < 0.85 && rough > 0.35;
    const isBrownLeather = r > 0.16 && r < 0.48 && g > 0.08 && g < 0.32 && b < 0.22 && r - b > 0.06 && rough < 0.78;
    const isKnit = lum < 0.34 && sat < 0.18 && rough >= 0.72;
    if (isSkin) return [0, 0, 0.05, 0.95];
    if (isBrownLeather) return [0.05, 0.15, 0.80, 0];
    if (isKnit) return [0.85, 0.15, 0, 0];
    return [0.10, 0.90, 0, 0];
  },
  /** Harbor dog: `[short_fur, leather, skin_pores, cast_iron]`. */
  animal(r: number, g: number, b: number, rough: number): readonly [number, number, number, number] {
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isWetNose = lum < 0.16 && rough < 0.55;
    const isCollar = b > r + 0.10 || (r > 0.55 && g < 0.25 && b < 0.25);
    if (isWetNose) return [0.05, 0.10, 0.85, 0];
    if (isCollar) return [0.10, 0.85, 0, 0.05];
    return [0.95, 0.05, 0, 0];
  },
  /** Forklift: `[cast_iron, brushed_metal, leather, worn_wood]` (yellow body, bare steel forks, rubber/seat). */
  forklift(r: number, g: number, b: number, rough: number, metal: number): readonly [number, number, number, number] {
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isSteel = metal > 0.60 || (lum > 0.38 && Math.max(r, g, b) - Math.min(r, g, b) < 0.09);
    const isRubber = lum < 0.22 && rough > 0.65 && metal < 0.25;
    if (isRubber) return [0.15, 0.0, 0.85, 0.0];
    if (isSteel) return [0.20, 0.80, 0.0, 0.0];
    return [0.85, 0.15, 0.0, 0.0];
  },
  /** Fishing boat: `[worn_wood, cast_iron, brushed_metal, canvas]`. */
  boat(r: number, g: number, b: number, rough: number, metal: number): readonly [number, number, number, number] {
    const isBronze = metal > 0.50 && r > b + 0.08;
    const isIron = metal > 0.45 && !isBronze;
    const isCanvas = rough > 0.86 && r > 0.72 && g > 0.72 && b > 0.68;
    if (isBronze) return [0.05, 0.15, 0.80, 0];
    if (isIron) return [0.10, 0.85, 0.05, 0];
    if (isCanvas) return [0.25, 0, 0, 0.75];
    return [0.95, 0.05, 0, 0];
  },
} as const;

/** Sample a tile sheet texel bilinearly with periodic wrap inside the chosen tile cell. */
function sampleAtlasTile(
  sheet: TileSheetData,
  kind: SkinMaterialKind,
  uRaw: number,
  vRaw: number,
): [number, number, number, number] {
  const idx = SKIN_MATERIAL_PRESETS[kind].tileIndex;
  const s = sheet.tileSize;
  const ox = (idx % sheet.cols) * s;
  const oy = Math.floor(idx / sheet.cols) * s;
  const u = ((uRaw % 1) + 1) % 1;
  const v = ((vRaw % 1) + 1) % 1;
  const fx = u * s - 0.5;
  const fy = v * s - 0.5;
  const x0 = ((Math.floor(fx) % s) + s) % s;
  const y0 = ((Math.floor(fy) % s) + s) % s;
  const x1 = (x0 + 1) % s;
  const y1 = (y0 + 1) % s;
  const tx = fx - Math.floor(fx);
  const ty = fy - Math.floor(fy);

  const px = (x: number, y: number, c: number) => sheet.rgba[((oy + y) * sheet.width + (ox + x)) * 4 + c];
  const lerp2 = (c: number) => {
    const a = px(x0, y0, c) + (px(x1, y0, c) - px(x0, y0, c)) * tx;
    const b = px(x0, y1, c) + (px(x1, y1, c) - px(x0, y1, c)) * tx;
    return a + (b - a) * ty;
  };
  return [lerp2(0) / 255 * 2 - 1, lerp2(1) / 255 * 2 - 1, lerp2(2) / 255 * 2 - 1, lerp2(3) / 255];
}

/** Bilinear lookup into an RGBA buffer clamped to edges. */
function sampleRgbaClamp(buf: Uint8Array, w: number, h: number, u: number, v: number): [number, number, number, number] {
  const fx = clamp01(u) * (w - 1);
  const fy = clamp01(v) * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = (y0 * w + x1) * 4;
  const i01 = (y1 * w + x0) * 4;
  const i11 = (y1 * w + x1) * 4;
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let c = 0; c < 4; c++) {
    const a = buf[i00 + c] + (buf[i10 + c] - buf[i00 + c]) * tx;
    const b = buf[i01 + c] + (buf[i11 + c] - buf[i01 + c]) * tx;
    out[c] = (a + (b - a) * ty) / 255;
  }
  return out;
}

/**
 * Integrates a tangent-space normal map + optional luminance cue into a bounded `[0..255]` RGBA height map
 * via multi-pass Gauss-Seidel Poisson relaxation (runs fast in CPU setup for rigid prop POM relief).
 */
export function deriveHeightFromNormalMap(
  normalRgba: Uint8Array,
  size: number,
  iterations = 18,
  albedoRgba?: Uint8Array | null,
  albedoSize?: number,
): Uint8Array {
  const div = new Float32Array(size * size);
  const h = new Float32Array(size * size);

  const gx = new Float32Array(size * size);
  const gy = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const nx = normalRgba[i * 4] / 255 * 2 - 1;
      const ny = normalRgba[i * 4 + 1] / 255 * 2 - 1;
      const nz = Math.max(0.25, normalRgba[i * 4 + 2] / 255 * 2 - 1);
      gx[i] = -nx / nz;
      gy[i] = -ny / nz;
    }
  }
  for (let y = 0; y < size; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(size - 1, y + 1);
    for (let x = 0; x < size; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(size - 1, x + 1);
      div[y * size + x] = 0.5 * (gx[y * size + xp] - gx[y * size + xm] + gy[yp * size + x] - gy[ym * size + x]);
    }
  }

  for (let it = 0; it < iterations; it++) {
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        const i = y * size + x;
        const avg = 0.25 * (h[i - 1] + h[i + 1] + h[i - size] + h[i + size] - div[i]);
        h[i] = avg * 0.992;
      }
    }
  }

  // Blend subtle crevice luminance signal (grooves, plank gaps, rust pits) if albedo is supplied
  if (albedoRgba && albedoSize) {
    for (let y = 0; y < size; y++) {
      const ay = Math.min(albedoSize - 1, Math.floor((y / size) * albedoSize));
      for (let x = 0; x < size; x++) {
        const ax = Math.min(albedoSize - 1, Math.floor((x / size) * albedoSize));
        const ai = (ay * albedoSize + ax) * 4;
        const lum = (0.299 * albedoRgba[ai] + 0.587 * albedoRgba[ai + 1] + 0.114 * albedoRgba[ai + 2]) / 255;
        h[y * size + x] = h[y * size + x] * 0.72 + (lum - 0.5) * 1.4;
      }
    }
  }

  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < size * size; i++) {
    if (h[i] < lo) lo = h[i];
    if (h[i] > hi) hi = h[i];
  }
  const span = Math.max(1e-4, hi - lo);
  const out = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.round(clamp01((h[i] - lo) / span) * 255);
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * Phone bake path: bakes fine multi-material relief (RNM) directly into a 2048x2048 normal map
 * and nudges the ORM roughness channel — zero runtime shader instructions or extra textures!
 */
export function bakeMicroDetailIntoNormalMap(opts: {
  size?: number;
  baseNormalRgba: Uint8Array;
  baseNormalWidth: number;
  baseNormalHeight: number;
  baseOrmRgba?: Uint8Array | null;
  baseOrmWidth?: number;
  baseOrmHeight?: number;
  weightMap: WeightMapData;
  tileSheet: TileSheetData;
  metersPerUvUnit: number;
  strengthScale?: number;
}): BakedDetailResult {
  const size = opts.size ?? 2048;
  const normalRgba = new Uint8Array(size * size * 4);
  const ormRgba = opts.baseOrmRgba ? new Uint8Array(size * size * 4) : null;
  const strMul = opts.strengthScale ?? 1.0;

  const ow = opts.baseOrmWidth ?? opts.baseNormalWidth;
  const oh = opts.baseOrmHeight ?? opts.baseNormalHeight;
  const slotPresets = opts.weightMap.slots.map((k) => SKIN_MATERIAL_PRESETS[k]);
  const slotRepeats = slotPresets.map((p) => opts.metersPerUvUnit / p.tileMeters);

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size;
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const bnS = sampleRgbaClamp(opts.baseNormalRgba, opts.baseNormalWidth, opts.baseNormalHeight, u, v);
      const bLen = Math.hypot(bnS[0] * 2 - 1, bnS[1] * 2 - 1, bnS[2] * 2 - 1) || 1;
      const baseN: [number, number, number] = [
        (bnS[0] * 2 - 1) / bLen,
        (bnS[1] * 2 - 1) / bLen,
        Math.max(0.05, (bnS[2] * 2 - 1) / bLen),
      ];

      const w = sampleRgbaClamp(opts.weightMap.rgba, opts.weightMap.width, opts.weightMap.height, u, v);
      let dx = 0;
      let dy = 0;
      let dRough = 0;
      for (let c = 0; c < 4; c++) {
        const wc = w[c];
        if (wc <= 0.005) continue;
        const p = slotPresets[c];
        const rep = slotRepeats[c];
        const s = sampleAtlasTile(opts.tileSheet, p.kind, u * rep, v * rep);
        dx += s[0] * p.normalStrength * strMul * wc;
        dy += s[1] * p.normalStrength * strMul * wc;
        dRough += s[2] * p.roughnessDelta * wc;
      }
      const dLen = Math.hypot(dx, dy, 1);
      const detailN: [number, number, number] = [dx / dLen, dy / dLen, 1 / dLen];
      const outN = reorientNormals(baseN, detailN);

      const dst = (y * size + x) * 4;
      normalRgba[dst + 0] = Math.round(clamp01(outN[0] * 0.5 + 0.5) * 255);
      normalRgba[dst + 1] = Math.round(clamp01(outN[1] * 0.5 + 0.5) * 255);
      normalRgba[dst + 2] = Math.round(clamp01(outN[2] * 0.5 + 0.5) * 255);
      normalRgba[dst + 3] = 255;

      if (ormRgba && opts.baseOrmRgba) {
        const oS = sampleRgbaClamp(opts.baseOrmRgba, ow, oh, u, v);
        ormRgba[dst + 0] = Math.round(clamp01(oS[0]) * 255);
        ormRgba[dst + 1] = Math.round(clamp01(oS[1] + dRough) * 255);
        ormRgba[dst + 2] = Math.round(clamp01(oS[2]) * 255);
        ormRgba[dst + 3] = 255;
      }
    }
  }
  return { size, normalRgba, ormRgba };
}
