/**
 * Job 459 (`feat/fire-close`) CPU verification tests:
 *  1. Density fades cleanly to exact 0 strictly BEFORE outer box edges and missing-neighbor brick faces
 *     (ground face y <= 0 stays open), with zero WGSL reserved-word identifiers.
 *  2. Blackbody emission ramp orders incandescent white ONLY at the hot foot, saturated orange in the
 *     body, deep dark red at the cooling tips, and exact 0 on cool smoke — under raw AgX and Curbside
 *     day/night AgX grades.
 *  3. Curbside smoke ambient neutralization removes cobalt/purple cast, and plume profile rises,
 *     leans with the wind, and thins upwards over 2, 5, 10, and 15 s.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { blackbodyTable, BLACKBODY_TABLE_SIZE } from '../src/experimental/fireVolume/engine/blackbody';
import { fireEmissionWgsl } from '../src/experimental/fireVolume/engine/shaders/fireEmission';
import { lightingWgsl, SMOKE_CUTOFF } from '../src/experimental/fireVolume/engine/shaders/lighting';
import { sceneVolumeWgsl } from '../src/experimental/fireVolume/engine/shaders/sceneVolume';
import { volumeBricksWgsl } from '../src/experimental/fireVolume/engine/shaders/volumeBricks';
import { DEBUG_FIELDS, DEBUG_SCALES } from '../src/experimental/fireVolume/library/options';
import { neutralizeSmokeAmbient } from '../src/experimental/fireVolume/fireVolume';
import { evalAgxGradeCpu, packAgxGradeUniforms } from '../src/webgpu/grade/agxGrade';
import { CURBSIDE_GRADE_TUNING } from '../examples/curbside-city/curbsideLook';
import { curbsidePlumeProfile, neutralizeCurbsideSmokeSky } from '../examples/curbside-city/curbsideFx';

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** CPU mirror of `fadedSmoke` extracted directly from `lightingWgsl` constants. */
function evalFadedSmoke(
  side: number,
  local: [number, number, number],
  brickY: number,
  missingNeg: [boolean, boolean, boolean],
  missingPos: [boolean, boolean, boolean],
  density: number,
): number {
  const reach = Math.max(side - 1, 1);
  let weight = 1;
  for (let axis = 0; axis < 3; axis++) {
    if ((axis !== 1 || brickY !== 0) && missingNeg[axis]) {
      weight *= local[axis] / reach;
    }
    if (missingPos[axis]) {
      weight *= (side - 1 - local[axis]) / reach;
    }
  }
  const sFade = smoothstep(0, 1, weight);
  const edgeFade = sFade * sFade;
  return Math.max(0, density) * edgeFade * smoothstep(SMOKE_CUTOFF, 1.6 * SMOKE_CUTOFF, density);
}

/** CPU mirror of `fireProEdgeFade` matching the WGSL shader math exactly. */
function evalEdgeFade(
  boxLo: [number, number, number],
  boxSize: [number, number, number],
  shift: number,
  cell: [number, number, number],
  hasBrick: (bx: number, by: number, bz: number) => boolean,
): number {
  const size = 1 << shift;
  const lo = [boxLo[0] * size, boxLo[1] * size, boxLo[2] * size];
  const hi = [(boxLo[0] + boxSize[0]) * size, (boxLo[1] + boxSize[1]) * size, (boxLo[2] + boxSize[2]) * size];
  const guard = 1.0;
  const boxMargin = 7.0;
  const dLowY = lo[1] <= 0.01 ? 1e3 : cell[1] - lo[1];
  const dLo = [
    Math.max(0, cell[0] - lo[0] - guard),
    Math.max(0, dLowY - guard),
    Math.max(0, cell[2] - lo[2] - guard),
  ];
  const dHi = [
    Math.max(0, hi[0] - cell[0] - guard),
    Math.max(0, hi[1] - cell[1] - guard),
    Math.max(0, hi[2] - cell[2] - guard),
  ];
  const ax = [0, 1, 2].map((i) => clamp(Math.min(dLo[i], dHi[i]) / boxMargin, 0, 1));
  const sm = ax.map((v) => v * v * (3 - 2 * v));
  const fade = sm[0] * sm[1] * sm[2];
  if (fade <= 0) return 0;

  const margin = 1.5;
  const brick = cell.map((v) => Math.floor(v) >> shift);
  const local = cell.map((v, i) => v - brick[i] * size);
  let bf = 1;
  if (local[0] < margin && !hasBrick(brick[0] - 1, brick[1], brick[2])) bf = Math.min(bf, clamp(local[0] / margin, 0, 1));
  if (local[0] > size - margin && !hasBrick(brick[0] + 1, brick[1], brick[2])) bf = Math.min(bf, clamp((size - local[0]) / margin, 0, 1));
  if (local[1] < margin && brick[1] > 0 && !hasBrick(brick[0], brick[1] - 1, brick[2])) bf = Math.min(bf, clamp(local[1] / margin, 0, 1));
  if (local[1] > size - margin && !hasBrick(brick[0], brick[1] + 1, brick[2])) bf = Math.min(bf, clamp((size - local[1]) / margin, 0, 1));
  if (local[2] < margin && !hasBrick(brick[0], brick[1], brick[2] - 1)) bf = Math.min(bf, clamp(local[2] / margin, 0, 1));
  if (local[2] > size - margin && !hasBrick(brick[0], brick[1], brick[2] + 1)) bf = Math.min(bf, clamp((size - local[2]) / margin, 0, 1));
  const bsm = bf * bf * (3 - 2 * bf);
  return fade * bsm;
}

const lut = blackbodyTable();
function sampleLut(kelvin: number): [number, number, number, number] {
  const coord = clamp((kelvin - 500) / 9500, 0, 1) * (BLACKBODY_TABLE_SIZE - 1);
  const i0 = Math.floor(coord);
  const i1 = Math.min(BLACKBODY_TABLE_SIZE - 1, i0 + 1);
  const t = coord - i0;
  return [
    lut[i0 * 4] * (1 - t) + lut[i1 * 4] * t,
    lut[i0 * 4 + 1] * (1 - t) + lut[i1 * 4 + 1] * t,
    lut[i0 * 4 + 2] * (1 - t) + lut[i1 * 4 + 2] * t,
    lut[i0 * 4 + 3] * (1 - t) + lut[i1 * 4 + 3] * t,
  ];
}

function evalFlameEmission(heat: number, life: number, temp = 4400): [number, number, number] {
  const h = Math.max(0, heat);
  const l = clamp(life, 0, 1);
  const tipMask = smoothstep(0.05, 0.22, l) * clamp(l * 4.5, 0, 1);
  if (tipMask <= 0) return [0, 0, 0];
  const tipFactor = smoothstep(0.10, 0.95, l);
  const foot = smoothstep(0.87, 0.99, l) * smoothstep(3.0, 8.0, h);
  const hNorm = Math.pow(h / (h + 2.5), 1.05);
  const energy = clamp(hNorm * (0.20 + 0.56 * tipFactor) * 0.72 + foot * 0.65, 0, 1);
  const kelvin = 850 + energy * (temp - 850);
  const sp = sampleLut(kelvin);
  const logRad = sp[3] > 0 ? sp[3] * 0.12 : sp[3] * 0.28;
  const radScale = 0.76 + foot * 2.2;
  const satBoost = (1 - foot) * smoothstep(880, 1180, kelvin);
  const gain = Math.pow(2, clamp(logRad, -10.0, 1.8)) * radScale * tipMask * Math.min(1, l * 5) * 1.05 * 1.45;
  return [
    sp[0] * gain,
    sp[1] * (1 - 0.36 * satBoost) * gain,
    sp[2] * (1 - 0.88 * satBoost) * gain,
  ];
}

function hueAndSat(rgb: readonly [number, number, number]): { h: number; s: number; v: number } {
  const [r, g, b] = rgb.map((x) => Math.pow(clamp(x, 0, 1), 1 / 2.2));
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 1e-6) {
    if (mx === r) h = 60 * (((g - b) / d) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  return { h, s: mx > 1e-6 ? d / mx : 0, v: mx };
}

describe('Job 459 Defect 1: density fades to exact zero before box & brick boundaries', () => {
  it('zeros smoke density at the outermost coarse and fine cell facing any missing neighbor while keeping ground open', () => {
    expect(lightingWgsl).toContain('let reach = f32(max(side - 1, 1));');
    expect(lightingWgsl).toContain('let sFade = smoothstep(0.0, 1.0, weight);');
    expect(lightingWgsl).not.toMatch(/\blet\s+smooth\s*=/);

    // Coarse smoke grid (side = 4) and fine grid (side = 8)
    for (const side of [4, 8]) {
      expect(evalFadedSmoke(side, [side - 1, 1, 1], 1, [false, false, false], [true, false, false], 8)).toBe(0);
      expect(evalFadedSmoke(side, [0, 1, 1], 1, [true, false, false], [false, false, false], 8)).toBe(0);
      expect(evalFadedSmoke(side, [1, side - 1, 1], 1, [false, false, false], [false, true, false], 8)).toBe(0);
      expect(evalFadedSmoke(side, [1, 0, 1], 1, [false, true, false], [false, false, false], 8)).toBe(0);
      // Ground brick (brickY === 0) keeps its bottom face open so flames sit flush on the car/road.
      expect(evalFadedSmoke(side, [1, 0, 1], 0, [false, true, false], [false, false, false], 4)).toBe(4);
      // Monotonically decreases approaching +X missing wall
      const vals = Array.from({ length: side }, (_, x) =>
        evalFadedSmoke(side, [x, 1, 1], 1, [false, false, false], [true, false, false], 5),
      );
      for (let i = 1; i < vals.length; i++) expect(vals[i]).toBeLessThanOrEqual(vals[i - 1]);
      expect(vals[0]).toBe(5);
      expect(vals[vals.length - 1]).toBe(0);
    }
  });

  it('zeros fireProEdgeFade in the entire 1-voxel outer guard band before the box ends and preserves ground flush', () => {
    expect(volumeBricksWgsl).toContain('let guard = 1.0;');
    expect(volumeBricksWgsl).toContain('let boxMargin = 7.0;');

    const boxLo: [number, number, number] = [0, 0, 0];
    const boxSize: [number, number, number] = [4, 4, 4]; // 0..32 cells
    const full = () => true;

    // Entire outer 1-voxel guard shell on all 5 open faces is strictly 0.
    for (const d of [0, 0.25, 0.5, 0.99, 1.0]) {
      expect(evalEdgeFade(boxLo, boxSize, 3, [d, 12, 16], full)).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [32 - d, 12, 16], full)).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 32 - d, 16], full)).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, d], full)).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, 32 - d], full)).toBe(0);
    }
    // Interior is strictly 1.0.
    expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, 16], full)).toBe(1);
    // Ground face y <= 0.01 stays open at interior XZ.
    expect(evalEdgeFade(boxLo, boxSize, 3, [16, 0.2, 16], full)).toBe(1);
    // Missing neighbor brick interior wall tapers to 0 at boundary.
    const hole = (bx: number) => bx < 2;
    expect(evalEdgeFade(boxLo, boxSize, 3, [15.999, 12, 16], hole)).toBeLessThan(0.01);
  });

  it('registers the pure density-only debug view without changing the shader signature', () => {
    expect(DEBUG_FIELDS[11]).toBe('density');
    expect(DEBUG_SCALES.density).toEqual({ range: 1, signed: false, unit: '' });
    expect(sceneVolumeWgsl).toContain('if displayField > 10.5');
    expect(sceneVolumeWgsl).toContain('return vec4f(vec3f(alpha), alpha);');
    // Still keeps no comment after last parameter (required by Three.js wgslFn parser).
    const signature = sceneVolumeWgsl.slice(
      sceneVolumeWgsl.indexOf('fn fireProSceneVolume('),
      sceneVolumeWgsl.indexOf(') -> vec4f {'),
    );
    expect(signature.trimEnd()).toMatch(/\n {2}\w+: \w+$/);
  });
});

describe('Job 459 Defect 2: white foot -> saturated orange body -> dark red tips (day & night)', () => {
  it('orders luminance, hue, and saturation correctly through raw AgX and Curbside day/night AgX grades', () => {
    expect(fireEmissionWgsl).toContain('let foot = smoothstep(0.87, 0.99, life) * smoothstep(3.0, 8.0, heat);');
    expect(fireEmissionWgsl).toContain('if tipMask <= 0.0');

    const pDay = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: 0.42 });
    const pNight = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: 1.38 });
    const pLab = packAgxGradeUniforms({
      exposure: 1.0,
      saturation: 1 / 1.24,
      darkSaturation: 1 / 0.9,
      violetShadows: 0,
      roseHighlights: 0,
      pinkMids: 0,
      contrast: 1 / 1.08,
    });

    const footLin = evalFlameEmission(10, 0.99);
    const bodyLin = evalFlameEmission(2.2, 0.68);
    const tipLin = evalFlameEmission(0.5, 0.28);
    const coolLin = evalFlameEmission(0.1, 0.03);

    // Cool smoke produces strictly zero glow (no pink/red halo).
    expect(coolLin).toEqual([0, 0, 0]);
    // Linear emission drops sharply from white foot -> orange body -> dark red tip.
    expect(footLin[0]).toBeGreaterThan(bodyLin[0] * 4);
    expect(bodyLin[0]).toBeGreaterThan(tipLin[0] * 4);

    // Day & night grades preserve white foot (low sat, high val), saturated orange body, and dark red tip.
    for (const [label, packed] of [['day', pDay], ['night', pNight]] as const) {
      const foot = hueAndSat(evalAgxGradeCpu(footLin[0] * 0.72, footLin[1] * 0.72, footLin[2] * 0.72, packed));
      const body = hueAndSat(evalAgxGradeCpu(bodyLin[0] * 0.72, bodyLin[1] * 0.72, bodyLin[2] * 0.72, packed));
      const tip = hueAndSat(evalAgxGradeCpu(tipLin[0] * 0.72, tipLin[1] * 0.72, tipLin[2] * 0.72, packed));
      expect(foot.v, `${label} foot val`).toBeGreaterThan(0.95);
      expect(foot.s, `${label} foot sat`).toBeLessThan(0.08);
      expect(body.s, `${label} body sat`).toBeGreaterThan(0.7);
      expect(body.h, `${label} body hue`).toBeGreaterThanOrEqual(18);
      expect(body.h, `${label} body hue`).toBeLessThanOrEqual(42);
      expect(tip.s, `${label} tip sat`).toBeGreaterThan(0.9);
      expect(tip.h <= 12 || tip.h >= 350, `${label} tip red hue ${tip.h}`).toBe(true);
      expect(tip.v, `${label} tip darker than body`).toBeLessThan(body.v);
    }

    // Lab raw AgX also keeps clear white -> orange -> dark red separation (no flat cream body).
    const labFoot = hueAndSat(evalAgxGradeCpu(footLin[0] * 0.72, footLin[1] * 0.72, footLin[2] * 0.72, pLab));
    const labBody = hueAndSat(evalAgxGradeCpu(bodyLin[0] * 0.72, bodyLin[1] * 0.72, bodyLin[2] * 0.72, pLab));
    const labTip = hueAndSat(evalAgxGradeCpu(tipLin[0] * 0.72, tipLin[1] * 0.72, tipLin[2] * 0.72, pLab));
    expect(labFoot.s).toBeLessThan(0.1);
    expect(labBody.s).toBeGreaterThan(0.45);
    expect(labBody.h).toBeGreaterThan(18);
    expect(labBody.h).toBeLessThan(36);
    expect(labTip.s).toBeGreaterThan(0.65);
    expect(labTip.h).toBeLessThan(12);
    expect(labTip.v).toBeLessThan(labBody.v);
  });
});

describe('Job 459 Defect 3: Curbside smoke is neutral (no purple ball), rises, leans with wind, and thins upwards', () => {
  it('neutralizes cobalt sky zenith ambient so smoke never shifts purple under Curbside violetShadows grade', () => {
    const cobalt: [number, number, number] = [0.03, 0.14, 0.55];
    const amb = neutralizeSmokeAmbient(cobalt);
    const out = neutralizeCurbsideSmokeSky(new THREE.Color(cobalt[0], cobalt[1], cobalt[2]), new THREE.Color());
    const pDay = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: 0.42 });

    // Raw cobalt-lit dark smoke goes deeply blue/violet.
    const oldGraded = hueAndSat(evalAgxGradeCpu(0.009 * (cobalt[0] * 0.6 + 0.03) * 12, 0.010 * (cobalt[1] * 0.6 + 0.035) * 12, 0.013 * (cobalt[2] * 0.6 + 0.05) * 12, pDay));
    // Neutralized smoke stays neutral charcoal-grey (tiny saturation, zero purple ball).
    const newGraded = hueAndSat(evalAgxGradeCpu(0.016 * (amb[0] * 0.6 + 0.032) * 12, 0.016 * (amb[1] * 0.6 + 0.032) * 12, 0.016 * (amb[2] * 0.6 + 0.032) * 12, pDay));
    const fxGraded = hueAndSat(evalAgxGradeCpu(0.016 * (out.r * 0.6 + 0.032) * 12, 0.016 * (out.g * 0.6 + 0.032) * 12, 0.016 * (out.b * 0.6 + 0.032) * 12, pDay));

    expect(oldGraded.s).toBeGreaterThan(0.5);
    expect(newGraded.s).toBeLessThan(0.18);
    expect(fxGraded.s).toBeLessThan(0.15);
  });

  it('rises monotonically, leans downwind, and thins upwards over 2, 5, 10, and 15 s', () => {
    const samples = [2, 5, 10, 15].map((t) => curbsidePlumeProfile(t, 1.0, 2.0, 0.8));
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].dy).toBeGreaterThan(samples[i - 1].dy);
      expect(samples[i].dx).toBeGreaterThan(samples[i - 1].dx);
      expect(samples[i].dz).toBeGreaterThan(samples[i - 1].dz);
      expect(samples[i].alpha).toBeLessThan(samples[i - 1].alpha);
      expect(samples[i].darkness).toBeLessThan(samples[i - 1].darkness);
    }
    // At 15 s, plume has climbed well above street height, drifted significantly downwind, and thinned substantially.
    expect(samples[3].dy).toBeGreaterThan(11);
    expect(Math.hypot(samples[3].dx, samples[3].dz)).toBeGreaterThan(20);
    expect(samples[3].alpha).toBeLessThan(0.2);
  });
});
