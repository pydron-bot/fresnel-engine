/**
 * Pure CPU utilities for multi-material skin detail (`src/materials/weightMap.ts`):
 *   - Reoriented Normal Mapping (`reorientNormals`, Barré-Brisebois & Hill)
 *   - Physical UV-to-world-metres scale estimator (supports `getX/getY/getZ`, interleaved/quantized data & `matrixWorld`)
 *   - Largest-remainder RGBA weight map builder guaranteeing exact sum = 255 per pixel
 *   - GLB green-up height-field integration (zero flat-stripe carving!)
 *   - Reference tile-layer baker helper for pure tests (production phone baking runs offline in `scripts/lathe/skin_bake.py`)
 *
 * Zero Three.js or DOM imports.
 */
import { SKIN_MATERIAL_PRESETS } from './tileSheet';
import type { BakedDetailResult, SkinMaterialKind, TileSheetData, WeightMapData } from './types';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Reoriented Normal Mapping (RNM) combining a tangent-space base normal with a tangent-space micro-detail normal.
 * Preserves unit length and detail tilt on sloped macro surfaces.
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

/** Minimal attribute reader interface satisfied by `THREE.BufferAttribute` and `THREE.InterleavedBufferAttribute`. */
export interface VecAttrLike {
  readonly count: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ?(index: number): number;
}

/**
 * Estimates `sqrt(sum(worldTriangleArea) / sum(uvTriangleArea))` using `getX/getY/getZ` and an optional
 * column-major 4x4 `matrixWorld` (`elements` length 16), handling quantized, interleaved, and scaled meshes.
 */
export function estimateMetersPerUvUnitFromAttributes(
  posAttr: VecAttrLike,
  uvAttr: VecAttrLike,
  indexAttr?: { readonly count: number; getX(i: number): number } | null,
  matrixWorldElements?: ArrayLike<number> | null,
): number {
  const m = matrixWorldElements;
  const tx = (x: number, y: number, z: number) => (m ? m[0] * x + m[4] * y + m[8] * z + m[12] : x);
  const ty = (x: number, y: number, z: number) => (m ? m[1] * x + m[5] * y + m[9] * z + m[13] : y);
  const tz = (x: number, y: number, z: number) => (m ? m[2] * x + m[6] * y + m[10] * z + m[14] : z);

  const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
  let worldSum = 0;
  let uvSum = 0;
  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
    const p0x = tx(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ!(i0));
    const p0y = ty(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ!(i0));
    const p0z = tz(posAttr.getX(i0), posAttr.getY(i0), posAttr.getZ!(i0));
    const ax = tx(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ!(i1)) - p0x;
    const ay = ty(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ!(i1)) - p0y;
    const az = tz(posAttr.getX(i1), posAttr.getY(i1), posAttr.getZ!(i1)) - p0z;
    const bx = tx(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ!(i2)) - p0x;
    const by = ty(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ!(i2)) - p0y;
    const bz = tz(posAttr.getX(i2), posAttr.getY(i2), posAttr.getZ!(i2)) - p0z;
    worldSum += 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);

    const ua = uvAttr.getX(i1) - uvAttr.getX(i0);
    const va = uvAttr.getY(i1) - uvAttr.getY(i0);
    const ub = uvAttr.getX(i2) - uvAttr.getX(i0);
    const vb = uvAttr.getY(i2) - uvAttr.getY(i0);
    uvSum += 0.5 * Math.abs(ua * vb - va * ub);
  }
  if (uvSum <= 1e-8 || worldSum <= 1e-8) return 1;
  return Math.max(0.05, Math.min(200, Math.sqrt(worldSum / uvSum)));
}

/** Flat-array convenience wrapper around `estimateMetersPerUvUnitFromAttributes`. */
export function estimateMetersPerUvUnit(
  positions: ArrayLike<number>,
  uvs: ArrayLike<number>,
  indices?: ArrayLike<number> | null,
  matrixWorldElements?: ArrayLike<number> | null,
): number {
  const posAttr: VecAttrLike = {
    count: Math.floor(positions.length / 3),
    getX: (i) => positions[i * 3],
    getY: (i) => positions[i * 3 + 1],
    getZ: (i) => positions[i * 3 + 2],
  };
  const uvAttr: VecAttrLike = {
    count: Math.floor(uvs.length / 2),
    getX: (i) => uvs[i * 2],
    getY: (i) => uvs[i * 2 + 1],
  };
  const idxAttr = indices ? { count: indices.length, getX: (i: number) => indices[i] } : null;
  return estimateMetersPerUvUnitFromAttributes(posAttr, uvAttr, idxAttr, matrixWorldElements);
}

/**
 * Largest-remainder (Hamilton) quantization guaranteeing `b0 + b1 + b2 + b3 === 255` for every input!
 */
export function quantizeWeightsTo255(w: readonly [number, number, number, number]): [number, number, number, number] {
  const c0 = Math.max(0, w[0]);
  const c1 = Math.max(0, w[1]);
  const c2 = Math.max(0, w[2]);
  const c3 = Math.max(0, w[3]);
  const sum = c0 + c1 + c2 + c3;
  if (sum <= 1e-8) return [255, 0, 0, 0];
  const exact = [(c0 / sum) * 255, (c1 / sum) * 255, (c2 / sum) * 255, (c3 / sum) * 255];
  const out: [number, number, number, number] = [
    Math.floor(exact[0]),
    Math.floor(exact[1]),
    Math.floor(exact[2]),
    Math.floor(exact[3]),
  ];
  let rem = 255 - (out[0] + out[1] + out[2] + out[3]);
  const order = [0, 1, 2, 3].sort((a, b) => (exact[b] - out[b]) - (exact[a] - out[a]));
  for (let i = 0; i < rem; i++) out[order[i % 4]] += 1;
  return out;
}

/**
 * Classifies each texel into a normalized RGBA material weight map (exact sum = 255 per pixel).
 * When Bloodlathe part names are available, pass `partNames` (same grid or lookup) to prefer names over color.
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
  classify: (
    r: number,
    g: number,
    b: number,
    rough: number,
    metal: number,
    u: number,
    v: number,
    partName?: string,
  ) => readonly [number, number, number, number];
  partNameAt?: (u: number, v: number) => string | undefined;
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
      const partName = opts.partNameAt?.(u, v);
      const q = quantizeWeightsTo255(opts.classify(r, g, b, rough, metal, u, v, partName));
      const dst = (y * size + x) * 4;
      rgba[dst] = q[0];
      rgba[dst + 1] = q[1];
      rgba[dst + 2] = q[2];
      rgba[dst + 3] = q[3];
    }
  }
  return { width: size, height: size, slots: opts.slots, rgba };
}

/**
 * Built-in classifiers ordered carefully so hi-vis orange, reflective bands, and brown leather
 * are matched BEFORE skin, and painted sheet metal uses `painted_metal` instead of `cast_iron`.
 */
export const WEIGHT_CLASSIFIERS = {
  /** Dock robot: `[painted_metal, brushed_metal, cast_iron, none]` (orange/gray painted armor, bare steel joints, lamp = none). */
  robot(r: number, g: number, b: number, rough: number, metal: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/lamp|lens|glass|eye/i.test(part)) return [0, 0, 0, 1];
      if (/joint|hinge|piston|hand|finger/i.test(part)) return [0, 1, 0, 0];
      if (/armor|plate|shell|torso|helmet/i.test(part)) return [1, 0, 0, 0];
    }
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const isLamp = r > 0.72 && g > 0.50 && b < 0.45 && rough < 0.35;
    const isOrangeArmor = r > 0.52 && g > 0.18 && g < r * 0.80 && b < 0.38 && (r - b) > 0.25;
    const isSteel = metal > 0.58 || (rough < 0.48 && sat < 0.10);
    if (isLamp) return [0, 0, 0, 1];
    if (isOrangeArmor) return [0.95, 0.05, 0, 0];
    if (isSteel) return [0.10, 0.90, 0, 0];
    return [0.85, 0.15, 0, 0];
  },

  /**
   * Dock worker: `[knit, canvas, skin_pores, none]`
   *   - Reflective bands -> `none` (smooth!)
   *   - Hi-vis orange vest & gray trousers -> `canvas` (light weave!)
   *   - Navy sweater / beanie -> `knit`
   *   - Warm midtone face/hands (checked AFTER hi-vis orange & brown leather!) -> `skin_pores`
   *   - Dark brown leather boots -> `none`/smooth (or `leather` when a model supplies a `leather` slot)
   */
  worker(r: number, g: number, b: number, rough: number, _metal?: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/band|reflect|stripe/i.test(part)) return [0, 0, 0, 1];
      if (/vest|trouser|pant|canvas/i.test(part)) return [0, 1, 0, 0];
      if (/sweater|knit|beanie|hat|cap/i.test(part)) return [1, 0, 0, 0];
      if (/face|head|hand|skin|neck/i.test(part)) return [0, 0, 1, 0];
      if (/boot|shoe|belt/i.test(part)) return [0, 0.15, 0, 0.85];
    }
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // 1. Silver reflective safety bands: neutral bright low-roughness strips -> smooth `none`
    const isReflectiveBand = sat < 0.14 && lum > 0.56;
    if (isReflectiveBand) return [0, 0, 0, 1];
    // 2. Hi-vis orange safety vest BEFORE skin! (much more saturated orange than human skin)
    const isHiVisOrange = r > 0.62 && g > 0.18 && g < 0.64 && b < 0.30 && (r - b) > 0.42;
    if (isHiVisOrange) return [0, 0.96, 0, 0.04];
    // 3. Brown leather boots/belt BEFORE skin!
    const isBrownLeather = r > 0.12 && r < 0.52 && g > 0.06 && g < 0.35 && b < 0.24 && r > g && g > b && (r - b) > 0.06;
    if (isBrownLeather) return [0, 0.10, 0, 0.90];
    // 4. Navy / dark knit sweater
    const isKnit = lum < 0.36 && (b >= r * 0.95 || sat < 0.18) && rough >= 0.62;
    if (isKnit) return [0.92, 0.08, 0, 0];
    // 5. Real human skin (warm midtone, lower saturation than hi-vis orange, lighter than leather)
    const isSkin = r > 0.46 && g > 0.30 && b > 0.20 && r > g && g > b && (r - b) >= 0.10 && (r - b) <= 0.40 && lum >= 0.42 && lum <= 0.82;
    if (isSkin) return [0, 0, 0.94, 0.06];
    // 6. Default gray canvas work trousers
    return [0.05, 0.95, 0, 0];
  },

  /** Dock worker with leather slot: `[knit, canvas, leather, skin_pores]` (hi-vis orange & brown leather before skin!). */
  workerLeather(r: number, g: number, b: number, rough: number, _metal?: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/boot|shoe|belt|leather/i.test(part)) return [0, 0, 1, 0];
      if (/vest|trouser|pant|canvas/i.test(part)) return [0, 1, 0, 0];
      if (/sweater|knit|beanie|hat|cap/i.test(part)) return [1, 0, 0, 0];
      if (/face|head|hand|skin|neck/i.test(part)) return [0, 0, 0, 1];
    }
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isHiVisOrange = r > 0.62 && g > 0.18 && g < 0.64 && b < 0.30 && (r - b) > 0.42;
    if (isHiVisOrange) return [0, 0.96, 0, 0.04];
    const isBrownLeather = r > 0.12 && r < 0.52 && g > 0.06 && g < 0.35 && b < 0.24 && r > g && g > b && (r - b) > 0.06;
    if (isBrownLeather) return [0, 0.08, 0.92, 0];
    const isKnit = lum < 0.36 && (b >= r * 0.95 || sat < 0.18) && rough >= 0.62;
    if (isKnit) return [0.92, 0.08, 0, 0];
    const isSkin = r > 0.46 && g > 0.30 && b > 0.20 && r > g && g > b && (r - b) >= 0.10 && (r - b) <= 0.40 && lum >= 0.42 && lum <= 0.82;
    if (isSkin) return [0, 0, 0.04, 0.96];
    return [0.05, 0.95, 0, 0];
  },

  /** Harbor dog: `[short_fur, leather, skin_pores, none]`. */
  animal(r: number, g: number, b: number, rough: number, _metal?: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/collar|strap/i.test(part)) return [0, 1, 0, 0];
      if (/nose|pad/i.test(part)) return [0, 0, 1, 0];
      if (/eye/i.test(part)) return [0, 0, 0, 1];
      return [1, 0, 0, 0];
    }
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isWetNose = lum < 0.16 && rough < 0.55;
    const isCollar = b > r + 0.10 || (r > 0.55 && g < 0.25 && b < 0.25);
    if (isWetNose) return [0, 0.10, 0.90, 0];
    if (isCollar) return [0.05, 0.95, 0, 0];
    return [0.96, 0.04, 0, 0];
  },

  /** Forklift: `[painted_metal, brushed_metal, cast_iron, leather]` (yellow painted sheet metal != raw cast iron!). */
  forklift(r: number, g: number, b: number, rough: number, metal: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/fork|piston|rod|chain|hub/i.test(part)) return [0, 1, 0, 0];
      if (/mast|carriage|frame|cage/i.test(part)) return [0, 0, 1, 0];
      if (/tire|seat|grip/i.test(part)) return [0, 0, 0, 1];
      return [1, 0, 0, 0];
    }
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const isRubberOrSeat = lum < 0.28 && rough > 0.55 && metal < 0.30;
    const isBareSteel = metal > 0.72 || (lum > 0.44 && sat < 0.09 && metal > 0.35);
    const isRawCast = metal > 0.32 && lum >= 0.22 && lum <= 0.46 && sat < 0.12;
    if (isRubberOrSeat) return [0, 0, 0, 1];
    if (isBareSteel) return [0, 0.95, 0.05, 0];
    if (isRawCast) return [0.10, 0.10, 0.80, 0];
    return [0.95, 0, 0.05, 0];
  },

  /** Fishing boat: `[worn_wood, cast_iron, brushed_metal, canvas]`. */
  boat(r: number, g: number, b: number, rough: number, metal: number, _u?: number, _v?: number, part?: string): readonly [number, number, number, number] {
    if (part) {
      if (/winch|fitting|iron|prop/i.test(part)) return [0, 0.70, 0.30, 0];
      if (/stay|wire|rail_cap/i.test(part)) return [0, 0.15, 0.85, 0];
      if (/fender|canvas|sail/i.test(part)) return [0, 0, 0, 1];
      return [1, 0, 0, 0];
    }
    const isBronze = metal > 0.50 && r > b + 0.08;
    const isIron = metal > 0.45 && !isBronze;
    const isCanvas = rough > 0.86 && r > 0.72 && g > 0.72 && b > 0.68;
    if (isBronze) return [0.05, 0.15, 0.80, 0];
    if (isIron) return [0.10, 0.85, 0.05, 0];
    if (isCanvas) return [0.20, 0, 0, 0.80];
    return [0.96, 0.04, 0, 0];
  },
} as const;

/** Sample a standalone array-texture layer bilinearly with periodic wrap. */
function sampleLayer(
  sheet: TileSheetData,
  kind: SkinMaterialKind,
  uRaw: number,
  vRaw: number,
): [number, number, number, number] {
  if (kind === 'none') return [0, 0, 0, 0.5];
  const idx = SKIN_MATERIAL_PRESETS[kind].tileIndex;
  const s = sheet.tileSize;
  const off = idx * s * s * 4;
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

  const px = (x: number, y: number, c: number) => sheet.rgba[off + (y * s + x) * 4 + c];
  const lerp2 = (c: number) => {
    const a = px(x0, y0, c) + (px(x1, y0, c) - px(x0, y0, c)) * tx;
    const b = px(x0, y1, c) + (px(x1, y1, c) - px(x0, y1, c)) * tx;
    return a + (b - a) * ty;
  };
  return [lerp2(0) / 255 * 2 - 1, lerp2(1) / 255 * 2 - 1, lerp2(2) / 255 * 2 - 1, lerp2(3) / 255];
}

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
 * Integrates a **GLB green-up** tangent-space normal map (`gx = -nx/nz`, `gy = +ny/nz`) into a bounded
 * `[0..255]` RGBA height map around `0.5` (`128`), WITHOUT stretching flat noise to `[0, 255]` and
 * using only a tiny high-pass luminance cue (`lum - blur(lum)`) so painted black stripes stay flat!
 */
export function deriveHeightFromNormalMap(
  normalRgba: Uint8Array,
  size: number,
  iterations = 24,
  albedoRgba?: Uint8Array | null,
  albedoSize?: number,
): Uint8Array {
  const n = size * size;
  const div = new Float32Array(n);
  const h = new Float32Array(n);
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);

  for (let i = 0; i < n; i++) {
    const nx = normalRgba[i * 4] / 255 * 2 - 1;
    const ny = normalRgba[i * 4 + 1] / 255 * 2 - 1;
    const nz = Math.max(0.25, normalRgba[i * 4 + 2] / 255 * 2 - 1);
    // GLB green-up tangent space: +X right, +Y up (-V row), so dh/dx = -nx/nz, dh/dy = +ny/nz!
    gx[i] = -nx / nz;
    gy[i] = ny / nz;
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
        h[i] = 0.25 * (h[i - 1] + h[i + 1] + h[i - size] + h[i + size] - div[i]) * 0.992;
      }
    }
  }

  // Optional tiny high-pass luminance cue only (radius-2 box blur subtracted, capped strictly to ±0.03)
  // so flat painted stripes (e.g. black stripe on yellow metal) never carve deep trenches!
  if (albedoRgba && albedoSize) {
    const lum = new Float32Array(n);
    for (let y = 0; y < size; y++) {
      const ay = Math.min(albedoSize - 1, Math.floor((y / size) * albedoSize));
      for (let x = 0; x < size; x++) {
        const ax = Math.min(albedoSize - 1, Math.floor((x / size) * albedoSize));
        const ai = (ay * albedoSize + ax) * 4;
        lum[y * size + x] = (0.299 * albedoRgba[ai] + 0.587 * albedoRgba[ai + 1] + 0.114 * albedoRgba[ai + 2]) / 255;
      }
    }
    const tmp = new Float32Array(n);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) s += lum[y * size + Math.max(0, Math.min(size - 1, x + k))];
        tmp[y * size + x] = s / 5;
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let s = 0;
        for (let k = -2; k <= 2; k++) s += tmp[Math.max(0, Math.min(size - 1, y + k)) * size + x];
        const hp = lum[y * size + x] - s / 5;
        h[y * size + x] += Math.max(-0.03, Math.min(0.03, hp * 0.12));
      }
    }
  }

  // Fixed physical height range centered at 0.5 (never stretches tiny noise to [0..255]!).
  const fixedScale = 0.22;
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = Math.round(clamp01(0.5 + h[i] * fixedScale) * 255);
    out[i * 4] = v;
    out[i * 4 + 1] = v;
    out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/**
 * Pure reference baker matching `scripts/lathe/skin_bake.py` (used by unit tests; production phone
 * baking runs offline in Python after `pack.py` so page load stays instant).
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
        const p = slotPresets[c];
        if (wc <= 0.005 || p.kind === 'none') continue;
        const rep = slotRepeats[c];
        const s = sampleLayer(opts.tileSheet, p.kind, u * rep, v * rep);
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
