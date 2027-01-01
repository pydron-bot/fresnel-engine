import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  applySkinMicroDetail,
  bakeMicroDetailIntoNormalMap,
  buildWeightMap,
  deriveHeightFromNormalMap,
  estimateMetersPerUvUnit,
  estimateMetersPerUvUnitFromAttributes,
  generateSharedTileSheet,
  measureTileSeamError,
  quantizeWeightsTo255,
  reorientNormals,
  SKIN_MATERIAL_KINDS,
  SKIN_MATERIAL_PRESETS,
  WEIGHT_CLASSIFIERS,
} from '../src/materials';

describe('src/materials (Job 399 + feat/skin-materials-2 review fixes)', () => {
  it('generates a seamless multi-layer DataArrayTexture sheet covering all 9 active relief kinds', () => {
    const sheet = generateSharedTileSheet(256);
    expect(sheet.layers).toBe(SKIN_MATERIAL_KINDS.length);
    expect(sheet.tileSize).toBe(256);
    expect(sheet.rgba.length).toBe(256 * 256 * sheet.layers * 4);
    for (const kind of SKIN_MATERIAL_KINDS) {
      const seam = measureTileSeamError(sheet, kind);
      const idx = SKIN_MATERIAL_PRESETS[kind].tileIndex;
      const off = idx * 256 * 256 * 4;
      let intSum = 0;
      for (let i = 0; i < 256; i++) {
        const a = off + (i * 256 + 127) * 4;
        const b = off + (i * 256 + 128) * 4;
        const c = off + (127 * 256 + i) * 4;
        const d = off + (128 * 256 + i) * 4;
        intSum += Math.abs(sheet.rgba[a] - sheet.rgba[b]) + Math.abs(sheet.rgba[a + 1] - sheet.rgba[b + 1]);
        intSum += Math.abs(sheet.rgba[c] - sheet.rgba[d]) + Math.abs(sheet.rgba[c + 1] - sheet.rgba[d + 1]);
      }
      const interior = intSum / (256 * 4 * 255);
      expect(seam).toBeLessThan(0.16);
      expect(seam / Math.max(0.005, interior)).toBeLessThan(1.55);
    }
  });

  it('gives painted_metal subtle orange peel (< 1/5 normal tilt of cast_iron)', () => {
    const sheet = generateSharedTileSheet(128);
    const meanTilt = (kind: typeof SKIN_MATERIAL_KINDS[number]) => {
      const off = SKIN_MATERIAL_PRESETS[kind].tileIndex * 128 * 128 * 4;
      let sum = 0;
      for (let i = 0; i < 128 * 128; i++) {
        const nx = sheet.rgba[off + i * 4] / 255 * 2 - 1;
        const ny = sheet.rgba[off + i * 4 + 1] / 255 * 2 - 1;
        sum += Math.hypot(nx, ny);
      }
      return sum / (128 * 128);
    };
    const iron = meanTilt('cast_iron') * SKIN_MATERIAL_PRESETS.cast_iron.normalStrength;
    const painted = meanTilt('painted_metal') * SKIN_MATERIAL_PRESETS.painted_metal.normalStrength;
    expect(painted).toBeLessThan(iron * 0.15);
  });

  it('reorients normals cleanly (RNM identities & unit length)', () => {
    const flat: [number, number, number] = [0, 0, 1];
    const tilt: [number, number, number] = [0.6, 0, 0.8];
    const id1 = reorientNormals(flat, tilt);
    expect(id1[0]).toBeCloseTo(0.6, 5);
    expect(id1[1]).toBeCloseTo(0, 5);
    expect(id1[2]).toBeCloseTo(0.8, 5);

    const detail: [number, number, number] = [0.3, -0.25, Math.sqrt(1 - 0.09 - 0.0625)];
    const r = reorientNormals(tilt, detail);
    expect(Math.hypot(r[0], r[1], r[2])).toBeCloseTo(1, 5);
    expect(r[0]).toBeGreaterThan(tilt[0]);
  });

  it('estimates exact physical metres per UV unit with getX/getY/getZ and matrixWorld scale', () => {
    const positions = new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0]);
    const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    expect(estimateMetersPerUvUnit(positions, uvs, indices)).toBeCloseTo(2.0, 4);

    // 3x uniform scale matrixWorld & interleaved/quantized-style getter attributes
    const scale3 = new Float32Array([3, 0, 0, 0, 0, 3, 0, 0, 0, 0, 3, 0, 1, 2, 3, 1]);
    const interPos = {
      count: 4,
      getX: (i: number) => [0, 2, 2, 0][i],
      getY: (i: number) => [0, 0, 2, 2][i],
      getZ: () => 0,
    };
    const interUv = {
      count: 4,
      getX: (i: number) => [0, 1, 1, 0][i],
      getY: (i: number) => [0, 0, 1, 1][i],
    };
    const idxAttr = { count: 6, getX: (i: number) => indices[i] };
    expect(estimateMetersPerUvUnitFromAttributes(interPos, interUv, idxAttr, scale3)).toBeCloseTo(6.0, 4);
  });

  it('quantizes adversarial weight tuples so RGBA always sums to exactly 255', () => {
    const cases: Array<readonly [number, number, number, number]> = [
      [0.3335, 0.3335, 0.3335, 0],
      [1 / 3, 1 / 3, 1 / 3, 0],
      [0.251, 0.251, 0.251, 0.247],
      [0.1428, 0.1428, 0.1428, 0.5716],
      [0, 0, 0, 0],
    ];
    for (const c of cases) {
      const q = quantizeWeightsTo255(c);
      expect(q[0] + q[1] + q[2] + q[3]).toBe(255);
      for (const b of q) expect(b).toBeGreaterThanOrEqual(0);
    }

    const w = 8;
    const alb = new Uint8Array(w * w * 4).fill(200);
    const wm = buildWeightMap({
      size: 16,
      slots: ['painted_metal', 'brushed_metal', 'cast_iron', 'none'],
      albedoRgba: alb,
      albedoWidth: w,
      albedoHeight: w,
      classify: () => [0.3335, 0.3335, 0.3335, 0],
    });
    for (let i = 0; i < 16 * 16; i++) {
      expect(wm.rgba[i * 4] + wm.rgba[i * 4 + 1] + wm.rgba[i * 4 + 2] + wm.rgba[i * 4 + 3]).toBe(255);
    }
  });

  it('classifies named reference colors correctly before skin (hi-vis orange, bands, leather, painted armor)', () => {
    // Worker slots: [knit, canvas, skin_pores, none]
    const wBand = WEIGHT_CLASSIFIERS.worker(0.84, 0.85, 0.86, 0.55);
    expect(wBand[3]).toBeGreaterThan(0.9); // reflective band -> none (smooth!)
    const wOrange = WEIGHT_CLASSIFIERS.worker(0.94, 0.38, 0.08, 0.80);
    expect(wOrange[1]).toBeGreaterThan(0.9); // hi-vis orange vest -> canvas (NOT skin_pores!)
    const wSkin = WEIGHT_CLASSIFIERS.worker(0.76, 0.56, 0.44, 0.62);
    expect(wSkin[2]).toBeGreaterThan(0.85); // human face -> skin_pores
    const wSweater = WEIGHT_CLASSIFIERS.worker(0.14, 0.17, 0.25, 0.88);
    expect(wSweater[0]).toBeGreaterThan(0.85); // navy knit sweater -> knit

    // WorkerLeather slots: [knit, canvas, leather, skin_pores]
    const wlBoot = WEIGHT_CLASSIFIERS.workerLeather(0.36, 0.22, 0.14, 0.58);
    expect(wlBoot[2]).toBeGreaterThan(0.85); // brown leather boots -> leather (NOT skin!)
    const wlOrange = WEIGHT_CLASSIFIERS.workerLeather(0.94, 0.38, 0.08, 0.80);
    expect(wlOrange[1]).toBeGreaterThan(0.9); // hi-vis orange vest -> canvas

    // Robot slots: [painted_metal, brushed_metal, cast_iron, none]
    const rArmor = WEIGHT_CLASSIFIERS.robot(0.82, 0.46, 0.20, 0.46, 0.25);
    expect(rArmor[0]).toBeGreaterThan(0.9); // sunlit orange armor -> painted_metal (NOT lamp!)
    const rSteel = WEIGHT_CLASSIFIERS.robot(0.42, 0.43, 0.44, 0.38, 0.90);
    expect(rSteel[1]).toBeGreaterThan(0.85); // steel joint -> brushed_metal
    const rLamp = WEIGHT_CLASSIFIERS.robot(0.95, 0.78, 0.22, 0.15, 0.10);
    expect(rLamp[3]).toBeGreaterThan(0.9); // glass lamp lens -> none

    // Forklift slots: [painted_metal, brushed_metal, cast_iron, leather]
    const fYellow = WEIGHT_CLASSIFIERS.forklift(0.80, 0.58, 0.24, 0.46, 0.05);
    expect(fYellow[0]).toBeGreaterThan(0.9); // yellow painted steel -> painted_metal (NOT cast_iron!)
    const fRawCast = WEIGHT_CLASSIFIERS.forklift(0.30, 0.31, 0.32, 0.56, 0.65);
    expect(fRawCast[2]).toBeGreaterThan(0.7); // dark cast frame -> cast_iron
    const fTire = WEIGHT_CLASSIFIERS.forklift(0.18, 0.17, 0.17, 0.85, 0.05);
    expect(fTire[3]).toBeGreaterThan(0.9); // rubber tire -> leather/matte

    // Part-name override wins over color
    expect(WEIGHT_CLASSIFIERS.worker(0.82, 0.58, 0.44, 0.6, 0, 0, 0, 'reflective_band')[3]).toBe(1);
    expect(WEIGHT_CLASSIFIERS.robot(0.95, 0.78, 0.22, 0.15, 0.1, 0, 0, 'armor_plate')[0]).toBe(1);
  });

  it('integrates a round bump AND a groove across V accurately in GLB green-up convention', () => {
    const s = 32;
    // 1. Round bump: h(r) = exp(-r²); GLB green-up: nx = -dh/dx = +2x·g, ny = +dh/dy(row-down) = -2y·g!
    const bumpN = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dx = (x - s / 2) / 6;
        const dy = (y - s / 2) / 6;
        const r2 = dx * dx + dy * dy;
        const g = r2 < 1.5 ? Math.exp(-r2 * 2) : 0;
        const nx = dx * g * 2;
        const ny = -dy * g * 2; // top slope (dy < 0) faces UP (+Y green)!
        const inv = 1 / Math.hypot(nx, ny, 1);
        const i = (y * s + x) * 4;
        bumpN[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        bumpN[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        bumpN[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        bumpN[i + 3] = 255;
      }
    }
    const bh = deriveHeightFromNormalMap(bumpN, s, 40);
    expect(bh[((s / 2) * s + (s / 2)) * 4]).toBeGreaterThan(bh[0] + 25);

    // 2. Horizontal groove across V (valley along y = s/2): h(y) = -exp(-dy²)
    const grooveN = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dy = (y - s / 2) / 3.5;
        const g = Math.exp(-dy * dy);
        // dh/dy(row-down) = +2·dy·g -> GLB green-up ny = +dh/dy = +2·dy·g (bottom wall faces UP +Y!)
        const ny = dy * g * 2;
        const inv = 1 / Math.hypot(ny, 1);
        const i = (y * s + x) * 4;
        grooveN[i] = 128;
        grooveN[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        grooveN[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        grooveN[i + 3] = 255;
      }
    }
    const gh = deriveHeightFromNormalMap(grooveN, s, 48);
    const valley = gh[((s / 2) * s + (s / 2)) * 4];
    const bank = gh[(4 * s + (s / 2)) * 4];
    expect(valley).toBeLessThan(bank - 20);
  });

  it('keeps a flat painted yellow panel with a black stripe essentially flat (does not carve stripe into a trench)', () => {
    const s = 32;
    const flatN = new Uint8Array(s * s * 4);
    const alb = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const i = (y * s + x) * 4;
        flatN[i] = 128; flatN[i + 1] = 128; flatN[i + 2] = 255; flatN[i + 3] = 255;
        const isStripe = Math.abs(x - s / 2) < 4;
        alb[i] = isStripe ? 12 : 210;
        alb[i + 1] = isStripe ? 12 : 160;
        alb[i + 2] = isStripe ? 12 : 55;
        alb[i + 3] = 255;
      }
    }
    const h = deriveHeightFromNormalMap(flatN, s, 24, alb, s);
    let lo = 255;
    let hi = 0;
    for (let i = 0; i < s * s; i++) {
      lo = Math.min(lo, h[i * 4]);
      hi = Math.max(hi, h[i * 4]);
    }
    expect(hi - lo).toBeLessThan(12);
  });

  it('ref-counts shared materials across two clones and double-apply without losing normalMap', () => {
    const nMap = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    const rMap = new THREE.DataTexture(new Uint8Array([255, 160, 0, 255]), 1, 1);
    const sharedMat = new THREE.MeshStandardNodeMaterial({ normalMap: nMap, roughnessMap: rMap });
    const g = new THREE.BoxGeometry(1, 1, 1);
    const cloneA = new THREE.Mesh(g, sharedMat);
    const cloneB = new THREE.Mesh(g, sharedMat);
    const wm = {
      width: 1,
      height: 1,
      slots: ['painted_metal', 'brushed_metal', 'cast_iron', 'none'] as const,
      rgba: new Uint8Array([255, 0, 0, 0]),
    };
    const hA1 = applySkinMicroDetail(cloneA, { enabled: true, slots: wm.slots, weightMap: wm });
    const hA2 = applySkinMicroDetail(cloneA, { enabled: true, slots: wm.slots, weightMap: wm });
    const hB = applySkinMicroDetail(cloneB, { enabled: true, slots: wm.slots, weightMap: wm });

    hA1.dispose();
    // Still active on cloneA (second handle) and cloneB: normalMap stays cleared while wrapped
    expect(sharedMat.normalMap).toBeNull();
    hA2.dispose();
    expect(sharedMat.normalMap).toBeNull();
    // Final dispose restores original normalMap and roughnessMap cleanly!
    hB.dispose();
    expect(sharedMat.normalMap).toBe(nMap);
    expect(sharedMat.roughnessMap).toBe(rMap);
    g.dispose();
    nMap.dispose();
    rMap.dispose();
    sharedMat.dispose();
  });

  it('bakes GLB green-up micro-detail matching reference orientation', () => {
    const sheet = generateSharedTileSheet(64);
    const srcSize = 32;
    const baseN = new Uint8Array(srcSize * srcSize * 4);
    const baseOrm = new Uint8Array(srcSize * srcSize * 4);
    const wmBuf = new Uint8Array(srcSize * srcSize * 4);
    for (let i = 0; i < srcSize * srcSize; i++) {
      baseN[i * 4] = 128; baseN[i * 4 + 1] = 128; baseN[i * 4 + 2] = 255; baseN[i * 4 + 3] = 255;
      baseOrm[i * 4] = 255; baseOrm[i * 4 + 1] = 140; baseOrm[i * 4 + 2] = 40; baseOrm[i * 4 + 3] = 255;
      wmBuf[i * 4] = 255;
    }
    const baked = bakeMicroDetailIntoNormalMap({
      size: 64,
      baseNormalRgba: baseN,
      baseNormalWidth: srcSize,
      baseNormalHeight: srcSize,
      baseOrmRgba: baseOrm,
      baseOrmWidth: srcSize,
      baseOrmHeight: srcSize,
      weightMap: { width: srcSize, height: srcSize, slots: ['knit', 'canvas', 'leather', 'none'], rgba: wmBuf },
      tileSheet: sheet,
      metersPerUvUnit: 0.4,
    });
    expect(baked.normalRgba.length).toBe(64 * 64 * 4);
    let variedN = 0;
    for (let i = 0; i < 64 * 64; i++) {
      if (baked.normalRgba[i * 4] !== 128 || baked.normalRgba[i * 4 + 1] !== 128) variedN++;
      const nx = baked.normalRgba[i * 4] / 255 * 2 - 1;
      const ny = baked.normalRgba[i * 4 + 1] / 255 * 2 - 1;
      const nz = baked.normalRgba[i * 4 + 2] / 255 * 2 - 1;
      expect(Math.hypot(nx, ny, nz)).toBeGreaterThan(0.92);
      expect(Math.hypot(nx, ny, nz)).toBeLessThan(1.08);
    }
    expect(variedN).toBeGreaterThan(1000);
  });

  it('uses signed negative-denominator POM linear refinement in both applyDeepPropRelief and deepSurfaces', () => {
    const a = readFileSync(resolve(process.cwd(), 'src/materials/applyDeepPropRelief.ts'), 'utf8');
    const b = readFileSync(resolve(process.cwd(), 'src/experimental/deepSurfaces/material.ts'), 'utf8');
    expect(a).toContain('min(afterH.sub(prevH), float(-0.0001))');
    expect(b).toContain('min(afterH.sub(prevH), float(-0.0001))');
    expect(a).not.toContain('MeshBasicNodeMaterial');
    expect(a).not.toContain('lights = false');
  });
});
