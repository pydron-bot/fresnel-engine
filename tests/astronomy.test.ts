import { describe, expect, it } from 'vitest';
import {
  computeSkyEphemeris, eclipticToEquatorial, equatorialDirection, julianDay, moonBrightness, moonEcliptic, moonPhaseName,
  sunEcliptic,
} from '../src/world/astronomy';

const deg = (v: [number, number, number]) => ({
  alt: (Math.asin(v[1]) * 180) / Math.PI,
  az: (((Math.atan2(v[0], -v[2]) * 180) / Math.PI) + 360) % 360,
});

describe('astronomy: Meeus worked examples', () => {
  it('julianDay', () => {
    expect(julianDay(Date.UTC(2000, 0, 1, 12))).toBeCloseTo(2451545.0, 6);
    expect(julianDay(Date.UTC(1992, 9, 13))).toBeCloseTo(2448908.5, 6);
  });

  it('sun, example 25.a (1992 Oct 13.0)', () => {
    const s = sunEcliptic(2448908.5);
    expect(s.lon).toBeCloseTo(199.90895, 3);
    const eq = eclipticToEquatorial(s.lon, 0, 2448908.5);
    expect(eq.ra).toBeCloseTo(198.38083, 1);
    expect(eq.dec).toBeCloseTo(-7.78507, 1);
  });

  it('moon, example 47.a (1992 Apr 12.0)', () => {
    const m = moonEcliptic(2448724.5);
    expect(Math.abs(m.lon - 133.162655)).toBeLessThan(0.03);
    expect(Math.abs(m.lat - -3.229126)).toBeLessThan(0.02);
    expect(Math.abs(m.dist - 368409.7)).toBeLessThan(40);
  });

  it('lit fraction, example 48.a (1992 Apr 12.0): k = 0.679', () => {
    const e = computeSkyEphemeris(Date.UTC(1992, 3, 12), 0, 0);
    expect(e.illumination).toBeCloseTo(0.6786, 2);
  });
});

describe('astronomy: phases', () => {
  it('full moon 2024-01-25 17:54 UTC and new moon 2024-02-09 22:59 UTC', () => {
    const full = computeSkyEphemeris(Date.UTC(2024, 0, 25, 17, 54), 51.5, 0);
    expect(full.illumination).toBeGreaterThan(0.995);
    expect(Math.abs(full.elongation - 180)).toBeLessThan(0.3);
    expect(moonPhaseName(full.phase)).toBe('Full moon');
    const nu = computeSkyEphemeris(Date.UTC(2024, 1, 9, 22, 59), 51.5, 0);
    expect(nu.illumination).toBeLessThan(0.005);
    expect(moonPhaseName(nu.phase)).toBe('New moon');
    // A week later: first quarter, waxing.
    const q = computeSkyEphemeris(Date.UTC(2024, 1, 16, 15, 1), 51.5, 0);
    expect(Math.abs(q.illumination - 0.5)).toBeLessThan(0.03);
    expect(moonPhaseName(q.phase)).toBe('First quarter');
  });

  it('a phase override puts the moon at that elongation from the sun', () => {
    const e = computeSkyEphemeris(Date.UTC(2024, 1, 9, 23), 40, 0, undefined, 0.5);
    expect(e.illumination).toBeGreaterThan(0.99);
    // A full moon is roughly opposite the sun.
    const dot = e.sunDir[0] * e.moonDir[0] + e.sunDir[1] * e.moonDir[1] + e.sunDir[2] * e.moonDir[2];
    expect(dot).toBeLessThan(-0.98);
  });

  it("Allen's law: 1 at full, ~0.09 at quarter", () => {
    expect(moonBrightness(0)).toBe(1);
    expect(moonBrightness(90)).toBeGreaterThan(0.07);
    expect(moonBrightness(90)).toBeLessThan(0.11);
  });
});

describe('astronomy: the observer', () => {
  it('Polaris stands at the latitude, due north', () => {
    for (const lat of [10, 40, 60]) {
      for (const lst of [0, 100, 250]) {
        const p = deg(equatorialDirection(37.95, 89.264, lat, lst));
        expect(Math.abs(p.alt - lat)).toBeLessThan(0.8);
        expect(Math.min(p.az, 360 - p.az)).toBeLessThan(1.5);
      }
    }
  });

  it('London midsummer noon: the sun due south at ~62°', () => {
    const e = computeSkyEphemeris(Date.UTC(2024, 5, 21, 12, 2), 51.48, 0);
    const s = deg(e.sunDir);
    expect(Math.abs(s.alt - 61.9)).toBeLessThan(0.3);
    expect(Math.abs(s.az - 180)).toBeLessThan(1.5);
  });

  it('equinox: the sun rises due east at 06:00 on the equator', () => {
    const e = computeSkyEphemeris(Date.UTC(2024, 2, 20, 6, 7), 0, 0);
    const s = deg(e.sunDir);
    expect(Math.abs(s.alt)).toBeLessThan(0.6);
    expect(Math.abs(s.az - 90)).toBeLessThan(0.6);
  });

  it('the celestial matrix maps equatorial vectors like equatorialDirection', () => {
    const e = computeSkyEphemeris(Date.UTC(2026, 3, 2, 21), 35, -100);
    const m = e.celestial;
    const ra = (101.287 * Math.PI) / 180, dec = (-16.716 * Math.PI) / 180; // Sirius
    const v = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
    const w = [0, 1, 2].map((r) => m[r] * v[0] + m[3 + r] * v[1] + m[6 + r] * v[2]);
    const d = equatorialDirection(101.287, -16.716, 35, e.lst);
    for (let k = 0; k < 3; k++) expect(w[k]).toBeCloseTo(d[k], 9);
  });
});

describe('night sky data', async () => {
  const { decodeStarCatalog, STAR_COUNT } = await import('../src/webgpu/sky/starCatalog');
  const { blackbodyRgb } = await import('../src/webgpu/sky/nightSky');

  it('the catalogue decodes brightest first, Sirius at its place', () => {
    expect(STAR_COUNT).toBeGreaterThan(9000);
    const cat = decodeStarCatalog();
    expect(cat.mag.length).toBe(STAR_COUNT);
    expect(cat.mag[0]).toBeCloseTo(-1.46, 1);
    const ra = (Math.atan2(cat.dir[1], cat.dir[0]) * 180) / Math.PI, dec = (Math.asin(cat.dir[2]) * 180) / Math.PI;
    expect(ra).toBeCloseTo(101.29, 1);
    expect(dec).toBeCloseTo(-16.72, 1);
    for (let i = 1; i < cat.mag.length; i++) expect(cat.mag[i]).toBeGreaterThanOrEqual(cat.mag[i - 1]);
    // ~5000 stars to the naked-eye limit of 6.
    expect(decodeStarCatalog(6).mag.length).toBeGreaterThan(4500);
  });

  it('star colours: hot stars blue, cool stars red, luminance 1', () => {
    const hot = blackbodyRgb(25000), cool = blackbodyRgb(3200);
    expect(hot[2]).toBeGreaterThan(hot[0]);
    expect(cool[0]).toBeGreaterThan(cool[2]);
    for (const c of [hot, cool]) expect(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]).toBeCloseTo(1, 5);
  });
});
