/**
 * Two-layer Kubelka-Munk spectral skin reflectance LUT (31 wavelengths, 400–700 nm,
 * D65 + CIE 1931 2° observer → linear sRGB), pure TypeScript with zero Three.js dependencies.
 *
 * Adapted from EddizEge/nobody (`src/cizici/renk.ts`).
 * Copyright (c) 2026 Ediz Ege Mercan (MIT License; see LICENSE-nobody.txt).
 *
 * Published optical spectra:
 *  - Hemoglobin extinction (HbO2 / Hb, cm⁻¹/M): Scott Prahl, omlc.org/spectra/hemoglobin
 *  - Melanin & baseline dermal absorption / scattering: Steven L. Jacques, omlc.org/news/jan98/skinoptics.html
 */

export type Vec3Tuple = readonly [number, number, number];

const HBO2 = [
  266232, 466840, 480360, 246072, 102580, 62816, 44480, 33209.2, 26629.2, 23684.4,
  20932.8, 20035.2, 24202.4, 39956.8, 53236, 43016, 32613.2, 44496, 50104, 14400.8,
  3200, 1506, 942, 610, 442, 368, 319.6, 294, 277.6, 276, 290,
] as const;

const HB = [
  223296, 303956, 407560, 528600, 413280, 103292, 23388.8, 16156.4, 14550, 16684,
  20862, 25773.6, 31589.6, 39036.4, 46592, 53412, 53788, 45072, 37020, 28324.4,
  14677.2, 9443.6, 6509.6, 5148.8, 4345.2, 3750.12, 3226.56, 2795.12, 2407.92, 2051.96, 1794.28,
] as const;

const CIE_X = [
  0.01431, 0.04351, 0.13438, 0.2839, 0.34828, 0.3362, 0.2908, 0.19536, 0.09564, 0.03201,
  0.0049, 0.0093, 0.06327, 0.1655, 0.2904, 0.43345, 0.5945, 0.7621, 0.9163, 1.0263,
  1.0622, 1.0026, 0.85445, 0.6424, 0.4479, 0.2835, 0.1649, 0.0874, 0.04677, 0.0227, 0.01136,
] as const;

const CIE_Y = [
  0.000396, 0.00121, 0.004, 0.0116, 0.023, 0.038, 0.06, 0.09098, 0.13902, 0.20802,
  0.323, 0.503, 0.71, 0.862, 0.954, 0.99495, 0.995, 0.952, 0.87, 0.757,
  0.631, 0.503, 0.381, 0.265, 0.175, 0.107, 0.061, 0.032, 0.017, 0.00821, 0.0041,
] as const;

const CIE_Z = [
  0.06785, 0.2074, 0.6456, 1.3856, 1.74706, 1.77211, 1.6692, 1.28764, 0.81295, 0.46518,
  0.272, 0.1582, 0.07825, 0.04216, 0.0203, 0.00875, 0.0039, 0.0021, 0.00165, 0.0011,
  0.0008, 0.00034, 0.00019, 0.00005, 0.00002, 0, 0, 0, 0, 0, 0,
] as const;

const D65 = [
  82.7549, 91.486, 93.4318, 86.6823, 104.865, 117.008, 117.812, 114.861, 115.923, 108.811,
  109.354, 107.802, 104.79, 107.689, 104.405, 104.046, 100, 96.3342, 95.788, 88.6856,
  90.0062, 89.5991, 87.6987, 83.2886, 83.6992, 80.0268, 80.2146, 82.2778, 78.2842, 69.7213, 71.6091,
] as const;

const WAVELENGTHS = Array.from({ length: 31 }, (_, i) => 400 + 10 * i);

function xyzToLinearSrgb(x: number, y: number, z: number): [number, number, number] {
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
}

function spectrumToXyz(sample: (idx: number) => number, illuminant: readonly number[]): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  let norm = 0;
  for (let i = 0; i < 31; i++) {
    const v = sample(i) * illuminant[i];
    x += v * CIE_X[i];
    y += v * CIE_Y[i];
    z += v * CIE_Z[i];
    norm += illuminant[i] * CIE_Y[i];
  }
  return [x / norm, y / norm, z / norm];
}

const WHITE_SCALE = xyzToLinearSrgb(...spectrumToXyz(() => 1, D65));
const OPTICAL_TERMS = WAVELENGTHS.map((nm) => ({
  mel: 6.6e10 * nm ** -3.33,
  base: 7.84e7 * nm ** -3.255,
  scat: 0.5 * 4.6 * (nm / 500) ** -1.421,
}));

/**
 * Evaluate linear sRGB diffuse skin reflectance from physical chromophore concentrations.
 * - `melanin`: epidermal melanosome volume fraction (`0.005` very fair → `0.15` deep dark)
 * - `blood`: dermal blood volume fraction (`0.001` pale → `0.15` heavily flushed/lip)
 * - `oxygen`: oxyhemoglobin saturation (`0.30` venous → `0.95` arterial)
 */
export function skinReflectanceRgb(melanin: number, blood: number, oxygen: number): [number, number, number] {
  const [r, g, b] = xyzToLinearSrgb(
    ...spectrumToXyz((i) => {
      const o = OPTICAL_TERMS[i];
      const s = o.scat;
      const ke = 1.6 * (melanin * o.mel + (1 - melanin) * o.base);
      const kd = 1.6 * (blood * 5.356e-4 * (oxygen * HBO2[i] + (1 - oxygen) * HB[i]) + (1 - blood) * o.base);
      const f = 1 + kd / s;
      const rs = f - Math.sqrt(Math.max(0, f * f - 1));
      const a = 1 + ke / s;
      const q = Math.sqrt(Math.max(0, a * a - 1));
      const x = q * s * 0.06;
      const p = a * Math.sinh(x) + q * Math.cosh(x);
      const r1 = Math.sinh(x) / p;
      const t1 = q / p;
      const ref = r1 + (t1 * t1 * rs) / (1 - r1 * rs);
      // Internal reflection at stratum corneum air interface (IOR ~1.4).
      return (0.47 * ref) / (1 - 0.53 * ref);
    }, D65),
  );
  return [
    Math.max(0, r / WHITE_SCALE[0]),
    Math.max(0, g / WHITE_SCALE[1]),
    Math.max(0, b / WHITE_SCALE[2]),
  ];
}

export const SKIN_LUT_SPEC = {
  size: 64,
  oxygenSlices: 4,
  melMin: 0.005,
  melMax: 0.15,
  bloodMin: 0.001,
  bloodMax: 0.15,
  oxyMin: 0.3,
  oxyMax: 0.95,
} as const;

export interface SkinLutData {
  readonly width: number;
  readonly height: number;
  readonly slices: number;
  readonly data: Float32Array;
}

/**
 * Bake the 64 × 64 × 4 Kubelka-Munk LUT into a stacked 2D RGBA Float32Array (`64 × 256`, 262 KB).
 * Using a stacked 2D texture guarantees identical sampling across WebGPU and WebGL 2.
 */
export function bakeSkinLut(): SkinLutData {
  const { size, oxygenSlices, melMin, melMax, bloodMin, bloodMax, oxyMin, oxyMax } = SKIN_LUT_SPEC;
  const data = new Float32Array(size * size * oxygenSlices * 4);
  const logAxis = (lo: number, hi: number, i: number, n: number): number => lo * (hi / lo) ** (i / (n - 1));
  let ptr = 0;
  for (let k = 0; k < oxygenSlices; k++) {
    const oxy = oxyMin + ((oxyMax - oxyMin) * k) / (oxygenSlices - 1);
    for (let j = 0; j < size; j++) {
      const blood = logAxis(bloodMin, bloodMax, j, size);
      for (let i = 0; i < size; i++, ptr += 4) {
        const mel = logAxis(melMin, melMax, i, size);
        const rgb = skinReflectanceRgb(mel, blood, oxy);
        data[ptr] = rgb[0];
        data[ptr + 1] = rgb[1];
        data[ptr + 2] = rgb[2];
        data[ptr + 3] = 1;
      }
    }
  }
  return { width: size, height: size * oxygenSlices, slices: oxygenSlices, data };
}

/** Convert physical `(melanin, blood, oxygen)` to normalized LUT coordinates. */
export function skinLutCoords(melanin: number, blood: number, oxygen: number): [number, number, number] {
  const { melMin, melMax, bloodMin, bloodMax, oxyMin, oxyMax } = SKIN_LUT_SPEC;
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
  const u = clamp01(Math.log(Math.max(melMin, melanin) / melMin) / Math.log(melMax / melMin));
  const v = clamp01(Math.log(Math.max(bloodMin, blood) / bloodMin) / Math.log(bloodMax / bloodMin));
  const w = clamp01((oxygen - oxyMin) / (oxyMax - oxyMin));
  return [u, v, w];
}

/** Bilinear + slice-interpolated CPU lookup matching the GPU shader. */
export function sampleSkinLutCpu(lut: SkinLutData, melanin: number, blood: number, oxygen: number): [number, number, number] {
  const [u, v, w] = skinLutCoords(melanin, blood, oxygen);
  const s = lut.width;
  const fx = u * (s - 1);
  const fy = v * (s - 1);
  const fz = w * (lut.slices - 1);
  const x0 = Math.floor(fx), x1 = Math.min(s - 1, x0 + 1), tx = fx - x0;
  const y0 = Math.floor(fy), y1 = Math.min(s - 1, y0 + 1), ty = fy - y0;
  const z0 = Math.floor(fz), z1 = Math.min(lut.slices - 1, z0 + 1), tz = fz - z0;
  const read = (x: number, y: number, z: number, c: number): number => lut.data[((z * s + y) * s + x) * 4 + c];
  const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const s0 = lerp(lerp(read(x0, y0, z0, c), read(x1, y0, z0, c), tx), lerp(read(x0, y1, z0, c), read(x1, y1, z0, c), tx), ty);
    const s1 = lerp(lerp(read(x0, y0, z1, c), read(x1, y0, z1, c), tx), lerp(read(x0, y1, z1, c), read(x1, y1, z1, c), tx), ty);
    out[c] = lerp(s0, s1, tz);
  }
  return out;
}

export type SkinToneId = 'light' | 'brown' | 'dark';

export interface SkinTonePreset {
  readonly id: SkinToneId;
  readonly label: string;
  /** Epidermal melanin volume fraction (`0.005..0.15`). */
  readonly melanin: number;
  /** Dermal blood volume fraction (`0.001..0.15`). */
  readonly blood: number;
  /** Hemoglobin oxygen saturation (`0.30..0.95`). */
  readonly oxygen: number;
  /** Lip blood multiplier & subtle natural tint strength. */
  readonly lipBlood: number;
  /** Subtle warm melanin shift on lips for darker tones so lips stay natural. */
  readonly lipMelaninScale: number;
  /** Matching hair & brow linear sRGB base colors. */
  readonly hairHex: number;
  readonly irisHex: number;
  /** Subsurface mean free path (mm RGB) scaled lightly for absorption. */
  readonly sssMfpMm: Vec3Tuple;
  /** Legacy sRGB tint approximation used on the untouched Before reference. */
  readonly beforeHex: number;
}

/**
 * Three skin tones produced from the exact same spectral Kubelka-Munk table —
 * only physical melanin/blood/oxygen concentrations differ.
 */
export const SKIN_TONE_PRESETS: Readonly<Record<SkinToneId, SkinTonePreset>> = {
  light: {
    id: 'light',
    label: 'Light',
    melanin: 0.013,
    blood: 0.018,
    oxygen: 0.78,
    lipBlood: 0.105,
    lipMelaninScale: 0.90,
    hairHex: 0x3b2618,
    irisHex: 0x4c6858,
    sssMfpMm: [12.5, 4.2, 2.3],
    beforeHex: 0xe0b090,
  },
  brown: {
    id: 'brown',
    label: 'Brown',
    melanin: 0.056,
    blood: 0.021,
    oxygen: 0.77,
    lipBlood: 0.118,
    lipMelaninScale: 0.92,
    hairHex: 0x1a110b,
    irisHex: 0x4e321d,
    sssMfpMm: [10.4, 3.2, 1.6],
    beforeHex: 0x8a5a3c,
  },
  dark: {
    id: 'dark',
    label: 'Dark',
    melanin: 0.112,
    blood: 0.028,
    oxygen: 0.74,
    lipBlood: 0.132,
    lipMelaninScale: 0.88,
    hairHex: 0x0d0908,
    irisHex: 0x2d1b11,
    sssMfpMm: [8.4, 2.4, 1.2],
    beforeHex: 0x4c3022,
  },
};

/**
 * Pre-integrated Christensen-Burley (2015) normalized diffusion curvature LUT (`128 × 64` RGBA8).
 * Mirrors `src/experimental/subsurface/lut.ts` (`origin/feat/subsurface`) so `feat/face-close`
 * stays standalone without altering shared engine branches.
 */
export function bakeBurleySssLut(width = 128, height = 64): Uint8Array {
  const data = new Uint8Array(width * height * 4);
  const steps = 96;
  const dRgb: [number, number, number] = [1.0, 0.34, 0.17];
  const burley = (r: number, d: number): number => {
    const s = Math.max(d, 1e-4);
    return (Math.exp(-r / s) + Math.exp(-r / (3 * s))) / (8 * Math.PI * s);
  };
  for (let y = 0; y < height; y++) {
    const curv = Math.max(0.06, (y + 0.5) / height);
    const radius = 1.0 / curv;
    for (let x = 0; x < width; x++) {
      const ndl = (x / (width - 1)) * 2 - 1;
      const theta = Math.acos(Math.max(-1, Math.min(1, ndl)));
      let rA = 0, gA = 0, bA = 0, rW = 0, gW = 0, bW = 0;
      for (let s = 0; s < steps; s++) {
        const phi = ((s + 0.5) / steps - 0.5) * Math.PI * 1.9;
        const arc = Math.abs(phi) * radius * 0.42;
        const c = Math.max(0, Math.cos(theta + phi));
        const wr = burley(arc, dRgb[0]), wg = burley(arc, dRgb[1]), wb = burley(arc, dRgb[2]);
        rA += c * wr; rW += wr;
        gA += c * wg; gW += wg;
        bA += c * wb; bW += wb;
      }
      const lambert = Math.max(0, ndl);
      const o = (y * width + x) * 4;
      data[o] = Math.min(255, Math.round(Math.max(0, rA / Math.max(rW, 1e-6) - lambert) * 2.4 * 255));
      data[o + 1] = Math.min(255, Math.round(Math.max(0, gA / Math.max(gW, 1e-6) - lambert) * 2.4 * 255));
      data[o + 2] = Math.min(255, Math.round(Math.max(0, bA / Math.max(bW, 1e-6) - lambert) * 2.4 * 255));
      data[o + 3] = 255;
    }
  }
  return data;
}
