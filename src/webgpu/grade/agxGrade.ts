/**
 * `agxGrade.ts` — Custom AgX tone curve + 6-parameter colour grade (TSL node + CPU 1:1 reference).
 *
 * Ports Curbside's exact `_cbAgx` + `CustomToneMapping` grade (`post.ts`) as a standalone, genre-agnostic
 * WebGPU/TSL node (`agxGradeNode`) and CPU evaluator (`evalAgxGradeCpu`, matching original GLSL to < 1e-9).
 *
 * Uniform set (packed into 4 `vec4`s matching `GRADE_UNIFORM`):
 *  - `exposure`       (`u0.x`): linear exposure multiplier (driven by time-of-day × look.exposure)
 *  - `darkSat`        (`u1.x`): shadow saturation (`GRADE_BASE.darkSat * darkSaturation * saturation`)
 *  - `brightSat`      (`u1.y`): highlight saturation (`GRADE_BASE.brightSat * saturation`, shader × 1.06)
 *  - `pinkMids`       (`u1.z`): warm-pink midtone lift (`vec3(0.02, -0.006, 0.014)`)
 *  - `contrast`       (`u1.w`): mid-grey 0.18 pivot power contrast (shader × 1.08)
 *  - `shadowTint`     (`u2.rgb`): shadow colour multiplier (`1 + (shadowTintBase - 1) * violetShadows`)
 *  - `highlightTint`  (`u3.rgb`): highlight colour multiplier (`1 + (highTintBase - 1) * roseHighlights`)
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, Fn, log2, mat3, max, mix, pow, smoothstep, uniform, vec3, vec4 } from 'three/tsl';

/** Base Curbside grade calibration constants (1:1 with original `post.ts` `GRADE_BASE`). */
export const AGX_GRADE_BASE = {
  darkSat: 0.9,
  brightSat: 1.24,
  shadowTint: [0.97, 0.92, 1.12] as readonly [number, number, number],
  highTint: [1.04, 0.99, 0.95] as readonly [number, number, number],
} as const;

export interface AgxGradeTuning {
  exposure: number;
  saturation: number;
  darkSaturation: number;
  violetShadows: number;
  roseHighlights: number;
  pinkMids: number;
  contrast: number;
}

export const DEFAULT_AGX_GRADE_TUNING: Readonly<AgxGradeTuning> = {
  exposure: 1,
  saturation: 1,
  darkSaturation: 1,
  violetShadows: 1,
  roseHighlights: 1,
  pinkMids: 1,
  contrast: 1,
};

/** Named grade presets (neutral, curbside default, and stylized variants). */
export const AGX_GRADE_PRESETS: Readonly<Record<string, Readonly<AgxGradeTuning>>> = {
  curbside: DEFAULT_AGX_GRADE_TUNING,
  neutral: {
    exposure: 1,
    saturation: 1 / 1.24,
    darkSaturation: 1 / 0.9,
    violetShadows: 0,
    roseHighlights: 0,
    pinkMids: 0,
    contrast: 1 / 1.08,
  },
  neonNight: {
    exposure: 1.38,
    saturation: 1.08,
    darkSaturation: 0.95,
    violetShadows: 1.25,
    roseHighlights: 1.15,
    pinkMids: 1.25,
    contrast: 1.04,
  },
  pastelDay: {
    exposure: 1.02,
    saturation: 1.0,
    darkSaturation: 1.0,
    violetShadows: 0.85,
    roseHighlights: 1.05,
    pinkMids: 0.9,
    contrast: 1.0,
  },
};

/** Per-time-of-day exposure & night-factor keyframes (1:1 with original `timeOfDay.ts` `KEYS`). */
export interface GradeTimeKeyframe {
  readonly h: number;
  readonly band: 'night' | 'dawn' | 'day' | 'golden' | 'sunset' | 'dusk';
  readonly exposure: number;
  readonly night: number;
}

export const CURBSIDE_GRADE_TIME_KEYS: readonly GradeTimeKeyframe[] = [
  { h: 0, band: 'night', exposure: 1.38, night: 1 },
  { h: 4.6, band: 'night', exposure: 1.38, night: 1 },
  { h: 5.6, band: 'dawn', exposure: 1.34, night: 0.55 },
  { h: 6.4, band: 'dawn', exposure: 1.08, night: 0.1 },
  { h: 8, band: 'day', exposure: 1, night: 0 },
  { h: 12.5, band: 'day', exposure: 1, night: 0 },
  { h: 16.5, band: 'day', exposure: 1.02, night: 0 },
  { h: 18.2, band: 'golden', exposure: 1.14, night: 0 },
  { h: 19, band: 'sunset', exposure: 1.22, night: 0.25 },
  { h: 19.8, band: 'dusk', exposure: 1.38, night: 0.62 },
  { h: 20.6, band: 'night', exposure: 1.38, night: 0.92 },
  { h: 22, band: 'night', exposure: 1.38, night: 1 },
];

function smoothstepCpu(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Sample 1:1 Curbside `exposure` and `night` for any hour `[0..24)` using cubic Hermite interpolation. */
export function sampleGradeTimePreset(hour: number): { exposure: number; night: number; band: GradeTimeKeyframe['band'] } {
  const h = ((hour % 24) + 24) % 24;
  const keys = CURBSIDE_GRADE_TIME_KEYS;
  let i = keys.length - 1;
  for (let k = 0; k < keys.length; k++) {
    if (keys[k].h <= h) i = k;
  }
  const a = keys[i];
  const b = keys[(i + 1) % keys.length];
  const span = b.h > a.h ? b.h - a.h : b.h + 24 - a.h;
  const dh = h >= a.h ? h - a.h : h + 24 - a.h;
  const u = smoothstepCpu(0, 1, dh / span);
  return {
    exposure: a.exposure + (b.exposure - a.exposure) * u,
    night: a.night + (b.night - a.night) * u,
    band: u < 0.5 ? a.band : b.band,
  };
}

/**
 * Pack `AgxGradeTuning` into the 16-float uniform array layout matching original `post.ts` `writeGrade`:
 *  - `[0..3]`: `[exposure, 0, 0, 0]`
 *  - `[4..7]`: `[darkSat, brightSat, pinkMids, contrast]`
 *  - `[8..11]`: `[shadowTint.r, shadowTint.g, shadowTint.b, 0]`
 *  - `[12..15]`: `[highTint.r, highTint.g, highTint.b, 0]`
 */
export function packAgxGradeUniforms(
  t: Partial<AgxGradeTuning> = DEFAULT_AGX_GRADE_TUNING,
  out: Float32Array = new Float32Array(16),
): Float32Array {
  const exposure = t.exposure ?? DEFAULT_AGX_GRADE_TUNING.exposure;
  const saturation = t.saturation ?? DEFAULT_AGX_GRADE_TUNING.saturation;
  const darkSaturation = t.darkSaturation ?? DEFAULT_AGX_GRADE_TUNING.darkSaturation;
  const violetShadows = t.violetShadows ?? DEFAULT_AGX_GRADE_TUNING.violetShadows;
  const roseHighlights = t.roseHighlights ?? DEFAULT_AGX_GRADE_TUNING.roseHighlights;
  const pinkMids = t.pinkMids ?? DEFAULT_AGX_GRADE_TUNING.pinkMids;
  const contrast = t.contrast ?? DEFAULT_AGX_GRADE_TUNING.contrast;

  out[0] = exposure;
  out[1] = 0;
  out[2] = 0;
  out[3] = 0;
  out[4] = AGX_GRADE_BASE.darkSat * darkSaturation * saturation;
  out[5] = AGX_GRADE_BASE.brightSat * saturation;
  out[6] = pinkMids;
  out[7] = contrast;
  for (let i = 0; i < 3; i++) {
    out[8 + i] = 1 + (AGX_GRADE_BASE.shadowTint[i] - 1) * violetShadows;
    out[12 + i] = 1 + (AGX_GRADE_BASE.highTint[i] - 1) * roseHighlights;
  }
  out[11] = 0;
  out[15] = 0;
  return out;
}

// Column-major AgX inset / outset matrices (exact 1:1 constants from original `post.ts:43-52`)
const AGX_IN_COL0 = [0.842479062253094, 0.0423282422610123, 0.0423756549057051] as const;
const AGX_IN_COL1 = [0.0784335999999992, 0.878468636469772, 0.0784336] as const;
const AGX_IN_COL2 = [0.0792237451477643, 0.0791661274605434, 0.879142973793104] as const;

const AGX_OUT_COL0 = [1.19687900512017, -0.0528968517574562, -0.0529716355144438] as const;
const AGX_OUT_COL1 = [-0.0980208811401368, 1.15190312990417, -0.0980434501171241] as const;
const AGX_OUT_COL2 = [-0.0990297440797205, -0.0989611768448433, 1.15107367264116] as const;

function agxContrastCpu(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

/**
 * Exact CPU reference implementation of `_cbAgx` + `CustomToneMapping` (Curbside grade).
 * Used for 1:1 numeric verification against original Curbside GLSL (`< 1e-9` error).
 */
export function evalAgxGradeCpu(
  r: number,
  g: number,
  b: number,
  packed: Float32Array | readonly number[],
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const exp = packed[0];
  const r0 = Math.max(r * exp, 0);
  const g0 = Math.max(g * exp, 0);
  const b0 = Math.max(b * exp, 0);

  // Column-major mat3 * vec3
  const ix = AGX_IN_COL0[0] * r0 + AGX_IN_COL1[0] * g0 + AGX_IN_COL2[0] * b0;
  const iy = AGX_IN_COL0[1] * r0 + AGX_IN_COL1[1] * g0 + AGX_IN_COL2[1] * b0;
  const iz = AGX_IN_COL0[2] * r0 + AGX_IN_COL1[2] * g0 + AGX_IN_COL2[2] * b0;

  const lx = (Math.min(4.026069, Math.max(-12.47393, Math.log2(Math.max(ix, 1e-6)))) + 12.47393) / 16.5;
  const ly = (Math.min(4.026069, Math.max(-12.47393, Math.log2(Math.max(iy, 1e-6)))) + 12.47393) / 16.5;
  const lz = (Math.min(4.026069, Math.max(-12.47393, Math.log2(Math.max(iz, 1e-6)))) + 12.47393) / 16.5;

  const cx = agxContrastCpu(lx);
  const cy = agxContrastCpu(ly);
  const cz = agxContrastCpu(lz);

  let cr = Math.min(1, Math.max(0, AGX_OUT_COL0[0] * cx + AGX_OUT_COL1[0] * cy + AGX_OUT_COL2[0] * cz));
  let cg = Math.min(1, Math.max(0, AGX_OUT_COL0[1] * cx + AGX_OUT_COL1[1] * cy + AGX_OUT_COL2[1] * cz));
  let cb = Math.min(1, Math.max(0, AGX_OUT_COL0[2] * cx + AGX_OUT_COL1[2] * cy + AGX_OUT_COL2[2] * cz));

  const darkSat = packed[4];
  const brightSat = packed[5];
  const pinkMids = packed[6];
  const contrastPow = packed[7] * 1.08;

  // Contrast around 0.18 mid-grey pivot
  cr = 0.18 * Math.pow(Math.max(cr, 1e-5) / 0.18, contrastPow);
  cg = 0.18 * Math.pow(Math.max(cg, 1e-5) / 0.18, contrastPow);
  cb = 0.18 * Math.pow(Math.max(cb, 1e-5) / 0.18, contrastPow);

  // Split dark/bright saturation
  const l = cr * 0.2126 + cg * 0.7152 + cb * 0.0722;
  const sat = darkSat + (brightSat * 1.06 - darkSat) * smoothstepCpu(0.015, 0.12, l);
  cr = Math.max(l + (cr - l) * sat, 0);
  cg = Math.max(l + (cg - l) * sat, 0);
  cb = Math.max(l + (cb - l) * sat, 0);

  // Shadow -> highlight tint
  const tintT = smoothstepCpu(0.03, 0.5, l);
  cr *= packed[8] + (packed[12] - packed[8]) * tintT;
  cg *= packed[9] + (packed[13] - packed[9]) * tintT;
  cb *= packed[10] + (packed[14] - packed[10]) * tintT;

  // Warm-pink midtone lift
  const midMask = pinkMids * smoothstepCpu(0.08, 0.3, l) * (1 - smoothstepCpu(0.55, 0.9, l));
  cr = Math.min(1, Math.max(0, cr + 0.02 * midMask));
  cg = Math.min(1, Math.max(0, cg - 0.006 * midMask));
  cb = Math.min(1, Math.max(0, cb + 0.014 * midMask));

  out[0] = cr;
  out[1] = cg;
  out[2] = cb;
  return out;
}

type Vec4Uniform = ReturnType<typeof uniform<'vec4'>>;

export interface AgxGradeUniforms {
  /** `(exposure, 0, 0, 0)` */
  readonly u0: Vec4Uniform;
  /** `(darkSat, brightSat, pinkMids, contrast)` */
  readonly u1: Vec4Uniform;
  /** `(shadowTint.r, shadowTint.g, shadowTint.b, 0)` */
  readonly u2: Vec4Uniform;
  /** `(highTint.r, highTint.g, highTint.b, 0)` */
  readonly u3: Vec4Uniform;
  /** Update all grade uniforms from a `AgxGradeTuning` object (zero allocations). */
  apply(tuning: Partial<AgxGradeTuning>): void;
  /** Update only the exposure scalar (`u0.x`). */
  setExposure(exposure: number): void;
  /** Read packed 16-float uniform array for CPU reference / diagnostics. */
  readonly packed: Float32Array;
}

/** Create a reactive uniform block for {@link agxGradeNode}. */
export function createAgxGradeUniforms(initial: Partial<AgxGradeTuning> = DEFAULT_AGX_GRADE_TUNING): AgxGradeUniforms {
  const packed = packAgxGradeUniforms(initial);
  const u0 = uniform(new THREE.Vector4(packed[0], packed[1], packed[2], packed[3]));
  const u1 = uniform(new THREE.Vector4(packed[4], packed[5], packed[6], packed[7]));
  const u2 = uniform(new THREE.Vector4(packed[8], packed[9], packed[10], packed[11]));
  const u3 = uniform(new THREE.Vector4(packed[12], packed[13], packed[14], packed[15]));
  return {
    u0,
    u1,
    u2,
    u3,
    packed,
    apply(tuning: Partial<AgxGradeTuning>) {
      packAgxGradeUniforms(tuning, packed);
      u0.value.set(packed[0], packed[1], packed[2], packed[3]);
      u1.value.set(packed[4], packed[5], packed[6], packed[7]);
      u2.value.set(packed[8], packed[9], packed[10], packed[11]);
      u3.value.set(packed[12], packed[13], packed[14], packed[15]);
    },
    setExposure(exposure: number) {
      packed[0] = exposure;
      u0.value.x = exposure;
    },
  };
}

/**
 * TSL tone-map + colour-grade node (1:1 with original Curbside `post.ts` `_cbAgx` + `CustomToneMapping`).
 * Takes a linear HDR `vec4` or `vec3` node and returns a display-ready graded `vec4` (preserving alpha if vec4).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function agxGradeNode(inputNode: any, uniforms: AgxGradeUniforms): any {
  const mIn = mat3(
    AGX_IN_COL0[0], AGX_IN_COL0[1], AGX_IN_COL0[2],
    AGX_IN_COL1[0], AGX_IN_COL1[1], AGX_IN_COL1[2],
    AGX_IN_COL2[0], AGX_IN_COL2[1], AGX_IN_COL2[2],
  );
  const mOut = mat3(
    AGX_OUT_COL0[0], AGX_OUT_COL0[1], AGX_OUT_COL0[2],
    AGX_OUT_COL1[0], AGX_OUT_COL1[1], AGX_OUT_COL1[2],
    AGX_OUT_COL2[0], AGX_OUT_COL2[1], AGX_OUT_COL2[2],
  );

  return Fn(() => {
    const src = vec4(inputNode);
    const v0 = max(src.rgb.mul(uniforms.u0.x), vec3(0.0));
    const vIn = mIn.mul(v0);
    const vLog = clamp(log2(max(vIn, vec3(1e-6))), -12.47393, 4.026069)
      .add(12.47393)
      .mul(1.0 / 16.5);
    const x2 = vLog.mul(vLog);
    const x4 = x2.mul(x2);
    const poly = x4.mul(x2).mul(15.5)
      .sub(x4.mul(vLog).mul(40.14))
      .add(x4.mul(31.96))
      .sub(x2.mul(vLog).mul(6.868))
      .add(x2.mul(0.4298))
      .add(vLog.mul(0.1191))
      .sub(0.00232);
    const agx = clamp(mOut.mul(poly), 0.0, 1.0);

    const g = uniforms.u1;
    const c0 = pow(max(agx, vec3(1e-5)).mul(1.0 / 0.18), vec3(g.w.mul(1.08))).mul(0.18);
    const l = dot(c0, vec3(0.2126, 0.7152, 0.0722));
    const sat = mix(g.x, g.y.mul(1.06), smoothstep(0.015, 0.12, l));
    const c1 = max(mix(vec3(l), c0, sat), 0.0);
    const c2 = c1.mul(mix(uniforms.u2.rgb, uniforms.u3.rgb, smoothstep(0.03, 0.5, l)));
    const midMask = g.z.mul(smoothstep(0.08, 0.3, l)).mul(float(1.0).sub(smoothstep(0.55, 0.9, l)));
    const c3 = clamp(c2.add(vec3(0.02, -0.006, 0.014).mul(midMask)), 0.0, 1.0);
    return vec4(c3, src.a);
  })();
}
