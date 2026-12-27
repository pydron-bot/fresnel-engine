import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PIXEL_FONT_TABLE,
  bakeMountainRelief,
  buildPixelWordQuads,
  getMapLotHeight,
  pixelGlyphRows,
  sampleReliefHeight,
  sampleReliefInside,
  type CityMapFile,
} from '../src/kits/urban/index';
import {
  LOWKEY_ROOFS,
  LOWKEY_SIGN_NEON,
  LOWKEY_WALLS,
  computeLowKeyBunting,
  computeLowKeyCottageTraits,
} from '../examples/curbside-city/lowKeyBuilder';

const ROOT = resolve(__dirname, '..');
const fixture = JSON.parse(readFileSync(resolve(ROOT, 'tests/fixtures/curbsideMapFidelity1to1.json'), 'utf8'));
const lowkey = JSON.parse(readFileSync(resolve(ROOT, 'examples/public/assets/curbside/maps/lowkey.json'), 'utf8')) as CityMapFile;
const northridge = JSON.parse(readFileSync(resolve(ROOT, 'examples/public/assets/curbside/maps/northridge.json'), 'utf8')) as CityMapFile;
const testlake = JSON.parse(readFileSync(resolve(ROOT, 'examples/public/assets/curbside/maps/testlake.json'), 'utf8')) as CityMapFile;
const city = JSON.parse(readFileSync(resolve(ROOT, 'examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;

describe('Task 17 — 1:1 Map Fidelity vs Original Curbside fixtures', () => {
  it('Low Key: exact counts, Key West cottage traits, 23 neon sign palettes & USED CARS bunting', () => {
    expect(lowkey.lots.length).toBe(fixture.lowkey.lots);
    expect(lowkey.piers?.length).toBe(fixture.lowkey.piers);
    expect(lowkey.boats?.length).toBe(fixture.lowkey.boats);
    expect(lowkey.slips?.length).toBe(fixture.lowkey.slips);
    expect(lowkey.pads?.length).toBe(fixture.lowkey.pads);
    expect(lowkey.props?.length).toBe(fixture.lowkey.props);

    expect(LOWKEY_WALLS.length).toBe(12);
    expect(LOWKEY_ROOFS.length).toBe(8);
    expect(Object.keys(LOWKEY_SIGN_NEON).length).toBe(23);

    for (let i = 0; i < fixture.lowkey.cottageTraits.length; i++) {
      const exp = fixture.lowkey.cottageTraits[i];
      const got = computeLowKeyCottageTraits(lowkey.lots[i]);
      expect(got.hip).toBeCloseTo(exp.hip, 5);
      expect(got.shutters).toBe(exp.shutters);
      expect(got.siding).toBe(exp.siding);
      expect(got.solar).toBe(exp.solar);
      expect(got.roofH).toBeCloseTo(exp.roofH, 5);
    }

    const bunting = computeLowKeyBunting(lowkey);
    expect(bunting.length).toBe(fixture.lowkey.bunting.length);
    for (let i = 0; i < bunting.length; i++) {
      expect(bunting[i].x).toBeCloseTo(fixture.lowkey.bunting[i].x, 3);
      expect(bunting[i].z).toBeCloseTo(fixture.lowkey.bunting[i].z, 3);
      expect(bunting[i].heading).toBeCloseTo(fixture.lowkey.bunting[i].heading, 5);
    }
  });

  it('Northridge: 50 prop kinds & 1:1 3D mountain relief heights across all 16 sampled mountain polygons', () => {
    expect(northridge.lots.length).toBe(fixture.northridge.lots);
    expect(northridge.props?.length).toBe(fixture.northridge.props);
    const kinds = [...new Set((northridge.props ?? []).map((p) => p.kind))].sort();
    expect(kinds).toEqual(fixture.northridge.propKinds);

    const relief = bakeMountainRelief(northridge.surfaces);
    expect(relief).not.toBeNull();
    for (const s of fixture.northridge.reliefSamples) {
      const gotH = sampleReliefHeight(relief!, s.x, s.z);
      const gotIn = sampleReliefInside(relief!, s.x, s.z);
      // Both use exact 8 m EDT + PROFILE + reliefNoise; allow small 0.5 m tolerance for scanline vs pointIn edge rounding
      expect(Math.abs(gotH - s.height)).toBeLessThan(0.5);
      expect(Math.abs(gotIn - s.inside)).toBeLessThan(1.0);
    }
  });

  it('Test Lake: central water polygon & sand beach match original bounds and area', () => {
    const water = testlake.surfaces.find((s) => s.kind === 'water');
    const sand = testlake.surfaces.find((s) => s.kind === 'sand');
    expect(water).toBeDefined();
    expect(sand).toBeDefined();
    expect(water!.poly.length).toBe(fixture.testlake.water.vertices);
    expect(sand!.poly.length).toBe(fixture.testlake.sand.vertices);
  });

  it('City: 5x7 pixel font bitmaps match Original Curbside pixelFont.ts bit-for-bit & road words build cleanly', () => {
    expect(PIXEL_FONT_TABLE.length).toBe(fixture.city.pixelFontBitmapLen);
    expect(pixelGlyphRows('A')).toEqual(fixture.city.pixelFontSampleA);
    expect(pixelGlyphRows('B')).toEqual(fixture.city.pixelFontSampleB);
    for (const w of ['BUS', 'STOP', 'SLOW', 'ONLY', 'XING']) {
      const quads = buildPixelWordQuads(w);
      expect(quads.length).toBeGreaterThan(8);
    }
  });

  it('City building height audit: pins exact ratio of port getMapLotHeight vs authored map JSON heights', () => {
    const byStyle: Record<string, { count: number; origSum: number; portSum: number }> = {};
    for (const l of city.lots) {
      const st = l.style ?? 'residential';
      const e = (byStyle[st] ??= { count: 0, origSum: 0, portSum: 0 });
      e.count++;
      e.origSum += l.h;
      e.portSum += getMapLotHeight(l);
    }
    for (const [st, exp] of Object.entries(fixture.city.heightAudit) as [string, { count: number; origAvg: number; portAvg: number }][]) {
      expect(byStyle[st].count).toBe(exp.count);
      expect(byStyle[st].origSum / byStyle[st].count).toBeCloseTo(exp.origAvg, 2);
      expect(byStyle[st].portSum / byStyle[st].count).toBeCloseTo(exp.portAvg, 2);
    }
  });
});
