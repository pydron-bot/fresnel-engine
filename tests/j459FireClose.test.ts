/**
 * Job 459 (`feat/fire-close`) CPU verification tests:
 *  1. Density fades smoothly over 1.4 bricks (2-brick axial + diagonal concave/convex corners) to exact 0
 *     before missing brick faces and outer box edges (ground face y <= 0 stays open), with zero per-sample
 *     page-table lookups in `fireProEdgeFade` and zero WGSL reserved-word identifiers.
 *  2. Smooth, cliff-free blackbody emission ramp transitions continuously from white-gold base/core ->
 *     luminous saturated orange body (bright by both day and night) -> deep dark red tips -> exact 0 cool smoke.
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
import { volumeMarchWgsl } from '../src/experimental/fireVolume/engine/shaders/volumeMarch';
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

/** CPU mirror of `fadedSmoke` in `lightingWgsl` (2-brick axial + 1-brick plane-diagonal rounding). */
function evalFadedSmoke(
  side: number,
  brick: [number, number, number],
  local: [number, number, number],
  hasBrick: (bx: number, by: number, bz: number) => boolean,
  density: number,
): number {
  if (!hasBrick(brick[0], brick[1], brick[2])) return 0;
  const reach = side * 1.4;
  let weight = 1;
  for (let axis = 0; axis < 3; axis++) {
    const step = [0, 0, 0];
    step[axis] = 1;
    let dNeg = 1e3;
    if (axis !== 1 || brick[1] !== 0) {
      if (!hasBrick(brick[0] - step[0], brick[1] - step[1], brick[2] - step[2])) {
        dNeg = local[axis];
      } else if ((axis !== 1 || brick[1] > 1) && !hasBrick(brick[0] - 2 * step[0], brick[1] - 2 * step[1], brick[2] - 2 * step[2])) {
        dNeg = local[axis] + side;
      }
    }
    let dPos = 1e3;
    if (!hasBrick(brick[0] + step[0], brick[1] + step[1], brick[2] + step[2])) {
      dPos = side - 1 - local[axis];
    } else if (!hasBrick(brick[0] + 2 * step[0], brick[1] + 2 * step[1], brick[2] + 2 * step[2])) {
      dPos = side - 1 - local[axis] + side;
    }
    weight = Math.min(weight, smoothstep(0, reach, Math.min(dNeg, dPos)));
  }
  const pairs: [number, number][] = [[0, 2], [0, 1], [2, 1]];
  for (const [p, q] of pairs) {
    for (const sp of [-1, 1]) {
      const dp = sp > 0 ? side - 1 - local[p] : local[p];
      if (dp >= reach) continue;
      for (const sq of [-1, 1]) {
        if (q === 1 && sq < 0 && brick[1] === 0) continue;
        const dq = sq > 0 ? side - 1 - local[q] : local[q];
        if (dq >= reach) continue;
        const dStep = [0, 0, 0];
        dStep[p] = sp;
        dStep[q] = sq;
        if (!hasBrick(brick[0] + dStep[0], brick[1] + dStep[1], brick[2] + dStep[2])) {
          weight = Math.min(weight, smoothstep(0, reach, Math.hypot(dp, dq)));
        }
      }
    }
  }
  const sFade = smoothstep(0, 1, weight);
  return Math.max(0, density) * sFade * smoothstep(SMOKE_CUTOFF, 1.6 * SMOKE_CUTOFF, density);
}

/** CPU mirror of pure-ALU `fireProEdgeFade` matching `volumeBricksWgsl` exactly. */
function evalEdgeFade(
  boxLo: [number, number, number],
  boxSize: [number, number, number],
  shift: number,
  cell: [number, number, number],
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
  return sm[0] * sm[1] * sm[2];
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
  const tipMask = smoothstep(0.04, 0.16, l);
  if (tipMask <= 0) return [0, 0, 0];
  const lifeCurve = smoothstep(0.06, 0.94, l);
  const heatCurve = Math.pow(h / (h + 2.2), 1.15);
  const eRaw = clamp(heatCurve * (0.28 + 0.88 * lifeCurve), 0, 1);
  const energy = Math.pow(eRaw, 1.85);
  const kelvin = 900 + energy * (temp - 900);
  const sp = sampleLut(kelvin);
  const logRad = sp[3] > 0 ? sp[3] * 0.16 : sp[3] * 0.22;
  const chromaKeep = (1 - smoothstep(0.72, 0.96, energy)) * smoothstep(920, 1180, kelvin);
  const gain = Math.pow(2, clamp(logRad, -7.0, 2.1)) * (1.25 * tipMask) * Math.min(1, l * 5) * 1.05 * 1.45;
  return [
    sp[0] * gain,
    sp[1] * (1 - 0.36 * chromaKeep) * gain,
    sp[2] * (1 - 0.90 * chromaKeep) * gain,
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

describe('Job 459 Defect 1: smooth 1.4-brick smoke fade + pure-ALU outer-box guard', () => {
  it('fades smoke smoothly across 2 bricks and rounds concave/convex brick corners to zero while keeping ground open', () => {
    expect(lightingWgsl).toContain('let reach = f32(side) * 1.4;');
    expect(lightingWgsl).toContain('let sFade = smoothstep(0.0, 1.0, weight);');
    expect(lightingWgsl).not.toMatch(/\blet\s+smooth\s*=/);

    // Wide slab x in [-3..2], y in [0..5], z in [-3..3] except concave missing corner brick (2, 1, 2)
    const wall = (bx: number, by: number, bz: number) =>
      bx >= -3 && bx <= 2 && by >= 0 && by <= 5 && bz >= -3 && bz <= 3 && !(bx === 2 && by === 1 && bz === 2);

    for (const side of [4, 8]) {
      // Rightmost face hits exact 0 at outer cell and fades smoothly across 2 bricks.
      const prevBrickInner = evalFadedSmoke(side, [1, 2, 0], [0, 1, 1], wall, 5);
      const prevBrickEdge = evalFadedSmoke(side, [1, 2, 0], [side - 1, 1, 1], wall, 5);
      const outerBrickInner = evalFadedSmoke(side, [2, 2, 0], [0, 1, 1], wall, 5);
      const outerBrickMid = evalFadedSmoke(side, [2, 2, 0], [Math.floor(side / 2), 1, 1], wall, 5);
      const outerBrickEdge = evalFadedSmoke(side, [2, 2, 0], [side - 1, 1, 1], wall, 5);

      expect(outerBrickEdge).toBe(0);
      expect(outerBrickMid).toBeLessThan(outerBrickInner);
      expect(outerBrickInner).toBeLessThan(prevBrickEdge);
      expect(prevBrickEdge).toBeLessThan(prevBrickInner);

      // Concave missing diagonal corner (2, 1, 2) rounds (1, 1, 1)'s (+x, +z) corner cell to exact 0.
      const cornerCell = evalFadedSmoke(side, [1, 1, 1], [side - 1, 1, side - 1], wall, 5);
      expect(cornerCell).toBe(0);

      // Ground brick (by === 0) keeps bottom face open at interior XZ.
      expect(evalFadedSmoke(side, [0, 0, 0], [1, 0, 1], wall, 4)).toBe(4);
    }
  });

  it('keeps fireProEdgeFade pure ALU (zero fireProPage lookups) with 1-voxel outer guard band', () => {
    const fnBody = volumeBricksWgsl.slice(volumeBricksWgsl.indexOf('fn fireProEdgeFade('), volumeBricksWgsl.indexOf('// Field and smoke pools share slots'));
    expect(fnBody).not.toContain('fireProPage(');
    expect(fnBody).toContain('let guard = 1.0;');
    expect(fnBody).toContain('let boxMargin = 7.0;');

    const boxLo: [number, number, number] = [0, 0, 0];
    const boxSize: [number, number, number] = [4, 4, 4]; // 0..32 cells
    for (const d of [0, 0.25, 0.5, 0.99, 1.0]) {
      expect(evalEdgeFade(boxLo, boxSize, 3, [d, 12, 16])).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [32 - d, 12, 16])).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 32 - d, 16])).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, d])).toBe(0);
      expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, 32 - d])).toBe(0);
    }
    expect(evalEdgeFade(boxLo, boxSize, 3, [16, 12, 16])).toBe(1);
    expect(evalEdgeFade(boxLo, boxSize, 3, [16, 0.2, 16])).toBe(1);
  });

  it('softens close-up flame-neck erosion and registers density-only debug view without changing shader signature', () => {
    expect(volumeMarchWgsl).toContain('billow * flameRim * 0.46');
    expect(volumeMarchWgsl).toContain('billow * flameRim * 0.38');
    expect(DEBUG_FIELDS[11]).toBe('density');
    expect(DEBUG_SCALES.density).toEqual({ range: 1, signed: false, unit: '' });
    expect(sceneVolumeWgsl).toContain('if displayField > 10.5');
    expect(sceneVolumeWgsl).toContain('return vec4f(vec3f(alpha), alpha);');
    const signature = sceneVolumeWgsl.slice(
      sceneVolumeWgsl.indexOf('fn fireProSceneVolume('),
      sceneVolumeWgsl.indexOf(') -> vec4f {'),
    );
    expect(signature.trimEnd()).toMatch(/\n {2}\w+: \w+$/);
  });
});

describe('Job 459 Defect 2: connected bright white-gold base -> orange body -> dark red tips (day & night)', () => {
  it('has no brightness cliff above the base, stays luminous at night, and grades white -> orange -> dark red', () => {
    expect(fireEmissionWgsl).toContain('let energy = pow(eRaw, 1.85);');
    expect(fireEmissionWgsl).not.toContain('let foot =');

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

    const coreMax = evalFlameEmission(12, 1.0);
    const coreTop = evalFlameEmission(4.5, 0.88);
    const bodyHi = evalFlameEmission(3.2, 0.80);
    const bodyMid = evalFlameEmission(2.2, 0.68);
    const tipMid = evalFlameEmission(0.5, 0.28);
    const cool = evalFlameEmission(0.08, 0.03);

    // Cool smoke produces strictly zero glow (no pink/red halo).
    expect(cool).toEqual([0, 0, 0]);
    // Connected flame: no sudden brightness cliff (ratio < 2× per step) and bright body for night readability!
    expect(coreMax[0] / coreTop[0]).toBeLessThan(2.0);
    expect(coreTop[0] / bodyHi[0]).toBeLessThan(2.0);
    expect(bodyMid[0]).toBeGreaterThan(1.3);
    expect(coreMax[0]).toBeGreaterThan(bodyMid[0]);
    expect(bodyMid[0]).toBeGreaterThan(tipMid[0] * 4);

    // Day & night grades preserve white foot, luminous orange body, and dark red tip.
    for (const [label, packed] of [['day', pDay], ['night', pNight]] as const) {
      const foot = hueAndSat(evalAgxGradeCpu(coreMax[0] * 0.72, coreMax[1] * 0.72, coreMax[2] * 0.72, packed));
      const body = hueAndSat(evalAgxGradeCpu(bodyMid[0] * 0.72, bodyMid[1] * 0.72, bodyMid[2] * 0.72, packed));
      const tip = hueAndSat(evalAgxGradeCpu(tipMid[0] * 0.72, tipMid[1] * 0.72, tipMid[2] * 0.72, packed));
      expect(foot.v, `${label} foot val`).toBeGreaterThan(0.95);
      expect(foot.s, `${label} foot sat`).toBeLessThan(0.08);
      expect(body.s, `${label} body sat`).toBeGreaterThan(0.55);
      expect(body.h, `${label} body hue`).toBeGreaterThanOrEqual(22);
      expect(body.h, `${label} body hue`).toBeLessThanOrEqual(48);
      expect(tip.s, `${label} tip sat`).toBeGreaterThan(0.9);
      expect(tip.h <= 12 || tip.h >= 350, `${label} tip red hue ${tip.h}`).toBe(true);
      expect(tip.v, `${label} tip darker than body`).toBeLessThan(body.v);
    }

    // Lab raw AgX keeps white core -> luminous orange body -> dark red tip.
    const labFoot = hueAndSat(evalAgxGradeCpu(coreMax[0] * 0.72, coreMax[1] * 0.72, coreMax[2] * 0.72, pLab));
    const labBody = hueAndSat(evalAgxGradeCpu(bodyMid[0] * 0.72, bodyMid[1] * 0.72, bodyMid[2] * 0.72, pLab));
    const labTip = hueAndSat(evalAgxGradeCpu(tipMid[0] * 0.72, tipMid[1] * 0.72, tipMid[2] * 0.72, pLab));
    expect(labFoot.s).toBeLessThan(0.1);
    expect(labBody.s).toBeGreaterThan(0.4);
    expect(labBody.h).toBeGreaterThan(20);
    expect(labBody.h).toBeLessThan(38);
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

    const oldGraded = hueAndSat(evalAgxGradeCpu(0.009 * (cobalt[0] * 0.6 + 0.03) * 12, 0.010 * (cobalt[1] * 0.6 + 0.035) * 12, 0.013 * (cobalt[2] * 0.6 + 0.05) * 12, pDay));
    const newGraded = hueAndSat(evalAgxGradeCpu(0.016 * (amb[0] * 0.6 + 0.032) * 12, 0.016 * (amb[1] * 0.6 + 0.032) * 12, 0.016 * (amb[2] * 0.6 + 0.032) * 12, pDay));
    const fxGraded = hueAndSat(evalAgxGradeCpu(0.016 * (out.r * 0.6 + 0.032) * 12, 0.016 * (out.g * 0.6 + 0.032) * 12, 0.016 * (out.b * 0.6 + 0.032) * 12, pDay));

    expect(oldGraded.s).toBeGreaterThan(0.5);
    expect(newGraded.s).toBeLessThan(0.15);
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
    expect(samples[3].dy).toBeGreaterThan(11);
    expect(Math.hypot(samples[3].dx, samples[3].dz)).toBeGreaterThan(20);
    expect(samples[3].alpha).toBeLessThan(0.2);
  });
});
