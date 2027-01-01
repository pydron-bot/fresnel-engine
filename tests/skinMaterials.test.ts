import { describe, expect, it } from 'vitest';
import {
  bakeMicroDetailIntoNormalMap,
  buildWeightMap,
  deriveHeightFromNormalMap,
  estimateMetersPerUvUnit,
  generateSharedTileSheet,
  measureTileSeamError,
  reorientNormals,
  SKIN_MATERIAL_KINDS,
  SKIN_MATERIAL_PRESETS,
  WEIGHT_CLASSIFIERS,
} from '../src/materials';

describe('Job 399 · src/materials pure helpers', () => {
  it('generates a seamless 4x2 shared tile sheet covering all 8 material kinds', () => {
    const sheet = generateSharedTileSheet(256);
    expect(sheet.cols).toBe(4);
    expect(sheet.rows).toBe(2);
    expect(sheet.width).toBe(1024);
    expect(sheet.height).toBe(512);
    expect(sheet.rgba.length).toBe(1024 * 512 * 4);
    for (const kind of SKIN_MATERIAL_KINDS) {
      const seam = measureTileSeamError(sheet, kind);
      const idx = SKIN_MATERIAL_PRESETS[kind].tileIndex;
      const ox = (idx % sheet.cols) * 256;
      const oy = Math.floor(idx / sheet.cols) * 256;
      let intSum = 0;
      for (let i = 0; i < 256; i++) {
        const a = (oy + i) * sheet.width + ox + 127;
        const b = (oy + i) * sheet.width + ox + 128;
        const c = (oy + 127) * sheet.width + ox + i;
        const d = (oy + 128) * sheet.width + ox + i;
        intSum += Math.abs(sheet.rgba[a * 4] - sheet.rgba[b * 4]) + Math.abs(sheet.rgba[a * 4 + 1] - sheet.rgba[b * 4 + 1]);
        intSum += Math.abs(sheet.rgba[c * 4] - sheet.rgba[d * 4]) + Math.abs(sheet.rgba[c * 4 + 1] - sheet.rgba[d * 4 + 1]);
      }
      const interior = intSum / (256 * 4 * 255);
      // Border gradient matches interior adjacent-pixel gradient (true periodic wrap, no tile seam).
      expect(seam).toBeLessThan(0.16);
      expect(seam / Math.max(0.01, interior)).toBeLessThan(1.5);
    }
  });

  it('reorients normals cleanly (RNM identities & unit length)', () => {
    const flat: [number, number, number] = [0, 0, 1];
    const tilt: [number, number, number] = [0.6, 0, 0.8];
    const id1 = reorientNormals(flat, tilt);
    expect(id1[0]).toBeCloseTo(0.6, 5);
    expect(id1[1]).toBeCloseTo(0, 5);
    expect(id1[2]).toBeCloseTo(0.8, 5);

    const id2 = reorientNormals(tilt, flat);
    expect(id2[0]).toBeCloseTo(0.6, 5);
    expect(id2[2]).toBeCloseTo(0.8, 5);

    const detail: [number, number, number] = [0.3, -0.25, Math.sqrt(1 - 0.09 - 0.0625)];
    const r = reorientNormals(tilt, detail);
    expect(Math.hypot(r[0], r[1], r[2])).toBeCloseTo(1, 5);
    // Sloped base + positive X detail tilts further toward +X than additive normalization fails to preserve Z.
    expect(r[0]).toBeGreaterThan(tilt[0]);
  });

  it('estimates exact physical metres per UV unit for a 2m x 2m quad', () => {
    const positions = new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0]);
    const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
    const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
    expect(estimateMetersPerUvUnit(positions, uvs, indices)).toBeCloseTo(2.0, 4);
  });

  it('builds normalized RGBA weight maps summing to 255 at every texel', () => {
    const w = 16;
    const h = 16;
    const alb = new Uint8Array(w * h * 4);
    const orm = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      alb[i * 4] = i % 2 === 0 ? 204 : 110;
      alb[i * 4 + 1] = i % 2 === 0 ? 118 : 112;
      alb[i * 4 + 2] = i % 2 === 0 ? 56 : 116;
      alb[i * 4 + 3] = 255;
      orm[i * 4] = 255;
      orm[i * 4 + 1] = i % 2 === 0 ? 120 : 80;
      orm[i * 4 + 2] = i % 2 === 0 ? 60 : 210;
      orm[i * 4 + 3] = 255;
    }
    const wm = buildWeightMap({
      size: 64,
      slots: ['cast_iron', 'brushed_metal', 'leather', 'knit'],
      albedoRgba: alb,
      albedoWidth: w,
      albedoHeight: h,
      ormRgba: orm,
      ormWidth: w,
      ormHeight: h,
      classify: WEIGHT_CLASSIFIERS.robot,
    });
    expect(wm.width).toBe(64);
    expect(wm.height).toBe(64);
    for (let i = 0; i < 64 * 64; i++) {
      const sum = wm.rgba[i * 4] + wm.rgba[i * 4 + 1] + wm.rgba[i * 4 + 2] + wm.rgba[i * 4 + 3];
      expect(sum).toBe(255);
    }
  });

  it('bakes RNM micro-detail into a target normal map and nudges ORM roughness', () => {
    const sheet = generateSharedTileSheet(64);
    const srcSize = 32;
    const baseN = new Uint8Array(srcSize * srcSize * 4);
    const baseOrm = new Uint8Array(srcSize * srcSize * 4);
    const wmBuf = new Uint8Array(srcSize * srcSize * 4);
    for (let i = 0; i < srcSize * srcSize; i++) {
      baseN[i * 4] = 128; baseN[i * 4 + 1] = 128; baseN[i * 4 + 2] = 255; baseN[i * 4 + 3] = 255;
      baseOrm[i * 4] = 255; baseOrm[i * 4 + 1] = 140; baseOrm[i * 4 + 2] = 40; baseOrm[i * 4 + 3] = 255;
      wmBuf[i * 4] = 255; wmBuf[i * 4 + 3] = 0;
    }
    const baked = bakeMicroDetailIntoNormalMap({
      size: 64,
      baseNormalRgba: baseN,
      baseNormalWidth: srcSize,
      baseNormalHeight: srcSize,
      baseOrmRgba: baseOrm,
      baseOrmWidth: srcSize,
      baseOrmHeight: srcSize,
      weightMap: { width: srcSize, height: srcSize, slots: ['knit', 'canvas', 'leather', 'skin_pores'], rgba: wmBuf },
      tileSheet: sheet,
      metersPerUvUnit: 0.4,
    });
    expect(baked.size).toBe(64);
    expect(baked.normalRgba.length).toBe(64 * 64 * 4);
    expect(baked.ormRgba).not.toBeNull();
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

  it('integrates a centered bump height peak from a tangent-space normal map', () => {
    const s = 32;
    const n = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
      for (let x = 0; x < s; x++) {
        const dx = (x - s / 2) / 6;
        const dy = (y - s / 2) / 6;
        const r2 = dx * dx + dy * dy;
        const g = r2 < 1 ? Math.exp(-r2 * 2) : 0;
        // For a raised bump h(r) = exp(-r²), dh/dx = -2x·g, so tangent normal nx = -dh/dx = +2x·g.
        const nx = dx * g * 2;
        const ny = dy * g * 2;
        const inv = 1 / Math.hypot(nx, ny, 1);
        const i = (y * s + x) * 4;
        n[i] = Math.round((nx * inv * 0.5 + 0.5) * 255);
        n[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255);
        n[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
        n[i + 3] = 255;
      }
    }
    const h = deriveHeightFromNormalMap(n, s, 28);
    const center = h[((s / 2) * s + (s / 2)) * 4];
    const corner = h[0];
    expect(center).toBeGreaterThan(corner + 40);
  });
});
