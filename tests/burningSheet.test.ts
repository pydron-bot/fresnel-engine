import { describe, expect, it } from 'vitest';
import { BURN_PRESETS, BURN_SIZES, BurnField, BurnSheet } from '../src/experimental/burning';

describe('burning sheet (Job 306)', () => {
  it('burns all 3 presets across letter, poster, and 2 m flag scales without NaN and climbs upward faster than sideways', () => {
    for (const presetId of ['paper', 'cloth', 'dryLeaf'] as const) {
      const preset = BURN_PRESETS[presetId];
      for (const sizeId of ['letter', 'poster', 'flag'] as const) {
        const size = BURN_SIZES[sizeId];
        const field = new BurnField(size.widthM, size.heightM, preset, 64, 7);
        const sheet = new BurnSheet(size.widthM, size.heightM, preset, 24, 11);

        // Ignite near bottom center; compare equal physical distance upward vs sideways while front climbs.
        field.heatUv(0.5, 0.14, 0.08, 1.45);
        for (let f = 0; f < 22; f++) {
          field.step(1 / 30, 0, 1);
          sheet.step(1 / 30, field, 0.15);
        }
        const ref = Math.min(size.widthM, size.heightM);
        const du = (0.20 * ref) / size.widthM;
        const dv = (0.20 * ref) / size.heightM;
        const aboveK = field.indexUv(0.5, 0.14 + dv);
        const sideK = field.indexUv(0.5 + du, 0.14);
        expect(1 - field.F[aboveK], `${presetId}/${sizeId} climbs faster`).toBeGreaterThanOrEqual(
          1 - field.F[sideK],
        );

        let peakPower = 0;
        for (let f = 22; f < 160; f++) {
          field.step(1 / 30, 0, 1);
          sheet.step(1 / 30, field, 0.15);
          const p = field.blocks.reduce((s, b) => s + b.power, 0);
          if (p > peakPower) peakPower = p;
        }

        expect(field.lit, `${presetId}/${sizeId} lit`).toBe(true);
        expect(field.burntFraction, `${presetId}/${sizeId} burnt`).toBeGreaterThan(0.01);
        expect(peakPower, `${presetId}/${sizeId} firelight`).toBeGreaterThan(0);

        for (let i = 0; i < field.T.length; i++) {
          expect(Number.isFinite(field.T[i])).toBe(true);
          expect(Number.isFinite(field.F[i])).toBe(true);
          expect(Number.isFinite(field.C[i])).toBe(true);
        }
        for (let i = 0; i < sheet.pos.length; i++) {
          expect(Number.isFinite(sheet.pos[i])).toBe(true);
        }
      }
    }
  });
});
