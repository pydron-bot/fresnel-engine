/**
 * 6.8.0 look parity: the City's buildings carry the original's paint, roofs, shopfronts and neon. The fixture is
 * original Curbside's own output for the shipped City map (`cityBuildings` + `planBuilding` + `awningSign` +
 * `wallColour`, run headless from its sources), so these pin the port to the original building by building.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { awningSign, planCity, roofColour, wallColour, type PlanMap } from '../examples/curbside-city/cityPlan';

interface FixBuilding {
  rect: number[];
  district: string;
  civic: string | null;
  street: number;
  wall: string;
  roof: string;
  seed: number;
  shops: [number, number, number, string | null, string | null, number][];
  neon: { c: string; e: number; k: boolean; f: boolean; ch: boolean; s: [number, number, number, string, number, boolean] | null } | null;
}
const FIX: { seed: number; buildings: FixBuilding[] } = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/curbsideCityLook1to1.json'), 'utf8'));
const MAP = JSON.parse(readFileSync(resolve(process.cwd(), 'examples/public/assets/curbside/maps/city.json'), 'utf8')) as PlanMap;
const near = (a: number, b: number) => Math.abs(a - b) < 2e-6;

describe('City look: the original per-building plan (1:1)', () => {
  const { buildings, looks } = planCity(MAP);

  it('reads the same buildings, street fronts and wall paint', () => {
    expect(buildings.length).toBe(FIX.buildings.length);
    buildings.forEach((b, i) => {
      const f = FIX.buildings[i];
      [b.minX, b.minZ, b.maxX, b.maxZ, b.height].forEach((v, k) => expect(near(v, f.rect[k]), `building ${i} rect`).toBe(true));
      expect(b.district).toBe(f.district);
      expect(b.civic ?? null).toBe(f.civic);
      expect(b.street, `building ${i} street sides`).toBe(f.street);
      expect(wallColour(b), `building ${i} wall`).toBe(f.wall);
    });
  });

  it('gives every building the original roof type and colour', () => {
    looks.forEach((l, i) => {
      expect(l.roof, `building ${i}`).toBe(FIX.buildings[i].roof);
      expect(near(l.seed, FIX.buildings[i].seed)).toBe(true);
      expect(roofColour(l)).toBe(roofColour({ roof: FIX.buildings[i].roof as never, seed: FIX.buildings[i].seed }));
    });
  });

  it('gives every building the original shopfronts (awnings, neon tubes, lettering)', () => {
    looks.forEach((l, i) => {
      const f = FIX.buildings[i].shops;
      expect(l.shopfronts.length, `building ${i} shops`).toBe(f.length);
      l.shopfronts.forEach((s, k) => {
        expect(s.side).toBe(f[k][0]);
        expect(near(s.from, f[k][1]) && near(s.to, f[k][2])).toBe(true);
        expect(s.awning).toBe(f[k][3]);
        expect(s.neon).toBe(f[k][4]);
        expect(awningSign(s, buildings[i], MAP.seed).word).toBe(f[k][5]);
      });
    });
  });

  it('puts the original rooftop neon trims on every building that has them (and none elsewhere)', () => {
    let lit = 0;
    looks.forEach((l, i) => {
      const f = FIX.buildings[i].neon;
      if (!f) {
        expect(l.roofNeon, `building ${i}`).toBeNull();
        return;
      }
      lit++;
      const n = l.roofNeon!;
      expect(n, `building ${i}`).not.toBeNull();
      expect([n.colour, n.edges, n.corners, n.flicker, n.chase]).toEqual([f.c, f.e, f.k, f.f, f.ch]);
      if (!f.s) expect(n.sign).toBeNull();
      else {
        expect(n.sign).not.toBeNull();
        expect([n.sign!.side, n.sign!.colour, n.sign!.anim, n.sign!.painted]).toEqual([f.s[0], f.s[3], f.s[4], f.s[5]]);
        expect(near(n.sign!.from, f.s[1]) && near(n.sign!.to, f.s[2])).toBe(true);
      }
    });
    // The City's neon: 247 lit roofs, 677 lit shop tubes.
    expect(lit).toBe(247);
    expect(looks.reduce((k, l) => k + l.shopfronts.filter((s) => s.neon).length, 0)).toBe(677);
  });
});
