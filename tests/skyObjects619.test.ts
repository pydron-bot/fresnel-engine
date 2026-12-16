import { describe, expect, it } from 'vitest';
import { computeSkyEphemeris, deltaT, equatorialDirection, julianDay } from '../src/world/astronomy';
import { discOverlap, findNextEclipse, lunarEclipse, solarEclipse } from '../src/world/eclipses';
import { cometInWindow, cometPosition, GREAT_COMETS, planetPosition } from '../src/world/solarSystem';
import { activeShowers, limitingMagnitude, METEOR_SHOWERS, MeteorSpawner, observedRate, showerZhr } from '../src/world/meteors';

const HOUR = 3600000;
const ang = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  (Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180) / Math.PI;

describe('6.19 eclipses', () => {
  it('ΔT is ~69 s in the 2020s', () => {
    expect(deltaT(julianDay(Date.UTC(2024, 0, 1)))).toBeGreaterThan(66);
    expect(deltaT(julianDay(Date.UTC(2024, 0, 1)))).toBeLessThan(73);
  });

  it('disc overlap: none, all, half-ish', () => {
    expect(discOverlap(1, 1, 2.5)).toBe(0);
    expect(discOverlap(1, 1.05, 0)).toBe(1);
    expect(discOverlap(1, 0.9, 0)).toBeCloseTo(0.81, 6);
    expect(discOverlap(1, 1, 1)).toBeGreaterThan(0.38);
    expect(discOverlap(1, 1, 1)).toBeLessThan(0.4);
  });

  // Published circumstances (NASA / Espenak): greatest eclipse for the place, within a few minutes.
  const solar: [string, number, number, number, string][] = [
    ['Dallas 2024-04-08', 32.78, -96.8, Date.UTC(2024, 3, 8, 18, 42), 'total'],
    ['Burgos 2026-08-12', 42.34, -3.7, Date.UTC(2026, 7, 12, 18, 29), 'total'],
    ['Luxor 2027-08-02', 25.69, 32.64, Date.UTC(2027, 7, 2, 10, 7), 'total'],
    ['Albuquerque 2023-10-14', 35.08, -106.65, Date.UTC(2023, 9, 14, 16, 35), 'annular'],
  ];
  for (const [name, lat, lon, t, type] of solar) {
    it(`solar: ${name} is ${type}`, () => {
      const e = findNextEclipse(t - 20 * 24 * HOUR, lat, lon, { kind: 'solar' })!;
      expect(e).not.toBeNull();
      expect(e.type).toBe(type);
      expect(Math.abs(e.maxMs - t)).toBeLessThan(5 * 60000);
      if (type === 'total') expect(e.obscuration).toBe(1);
      else expect(e.obscuration).toBeGreaterThan(0.85);
    });
  }

  it('solar: London sees only a partial on 2026-08-12, and none on an ordinary new moon', () => {
    const e = findNextEclipse(Date.UTC(2026, 7, 1), 51.5, -0.1, { kind: 'solar' })!;
    expect(e.type).toBe('partial');
    expect(Math.abs(e.maxMs - Date.UTC(2026, 7, 12, 18, 13))).toBeLessThan(10 * 60000);
    expect(e.magnitude).toBeGreaterThan(0.8);
    expect(e.magnitude).toBeLessThan(0.95);
    const eph = computeSkyEphemeris(Date.UTC(2024, 1, 9, 22, 59), 51.5, 0);
    expect(solarEclipse(eph).type).toBe('none');
  });

  it('lunar: umbral magnitudes of recent total eclipses', () => {
    // [search from, greatest (UTC), umbral magnitude]
    const cases: [number, number, number][] = [
      [Date.UTC(2025, 2, 1), Date.UTC(2025, 2, 14, 6, 59), 1.178],
      [Date.UTC(2022, 10, 1), Date.UTC(2022, 10, 8, 10, 59), 1.359],
      [Date.UTC(2025, 8, 1), Date.UTC(2025, 8, 7, 18, 12), 1.362],
    ];
    for (const [from, t, mag] of cases) {
      const e = findNextEclipse(from, 0, 0, { kind: 'lunar' })!;
      expect(e.type).toBe('total');
      expect(Math.abs(e.maxMs - t)).toBeLessThan(5 * 60000);
      expect(Math.abs(e.magnitude - mag)).toBeLessThan(0.03);
    }
  });

  it('lunar: the shadow lies toward the antisolar point, and a full moon off the node is not eclipsed', () => {
    const eph = computeSkyEphemeris(Date.UTC(2025, 2, 14, 6, 59), 30, -90);
    const le = lunarEclipse(eph, 30);
    expect(le.type).toBe('total');
    expect(le.umbraRadius).toBeGreaterThan(0.6);
    expect(le.penumbraRadius).toBeGreaterThan(le.umbraRadius + 0.4);
    expect(Math.hypot(...le.shadowToward)).toBeCloseTo(1, 6);
    const off = computeSkyEphemeris(Date.UTC(2024, 0, 25, 17, 54), 30, 0);
    expect(lunarEclipse(off, 30).type).toBe('none');
  });
});

describe('6.19 planets', () => {
  const jd = (ms: number) => julianDay(ms) + 69 / 86400;

  it('the great conjunction of 2020-12-21: Jupiter and Saturn 0.1° apart', () => {
    const t = jd(Date.UTC(2020, 11, 21, 18));
    expect(ang(planetPosition('jupiter', t).dir, planetPosition('saturn', t).dir)).toBeLessThan(0.14);
    const before = jd(Date.UTC(2020, 11, 7));
    expect(ang(planetPosition('jupiter', before).dir, planetPosition('saturn', before).dir)).toBeGreaterThan(0.4);
  });

  it('Venus at greatest elongation (2020-03-24, 46.1°) at about −4.4', () => {
    const v = planetPosition('venus', jd(Date.UTC(2020, 2, 24)));
    expect(Math.abs(v.elongation - 46.1)).toBeLessThan(0.5);
    expect(v.mag).toBeLessThan(-4.1);
    expect(v.mag).toBeGreaterThan(-4.8);
  });

  it('Mars at opposition (2020-10-13): opposite the sun, magnitude about −2.6', () => {
    const m = planetPosition('mars', jd(Date.UTC(2020, 9, 13)));
    expect(m.elongation).toBeGreaterThan(170);
    expect(Math.abs(m.mag + 2.6)).toBeLessThan(0.25);
  });

  it('Venus 1992 Dec 20 (Meeus 33.a) within precession of J2000', () => {
    const v = planetPosition('venus', 2448976.5).dir;
    const ra = ((Math.atan2(v[1], v[0]) * 180) / Math.PI + 360) % 360, dec = (Math.asin(v[2]) * 180) / Math.PI;
    expect(Math.abs(ra - 316.17)).toBeLessThan(0.2);
    expect(Math.abs(dec + 18.89)).toBeLessThan(0.1);
  });
});

describe('6.19 comets', () => {
  const byName = (s: string) => GREAT_COMETS.find((c) => c.name.includes(s))!;

  it('Hale–Bopp in late March 1997: high in the north-west evening sky near mag −0.5, tail away from the sun', () => {
    const c = byName('Hale');
    const p = cometPosition(c, Date.UTC(1997, 2, 25));
    const ra = ((Math.atan2(p.dir[1], p.dir[0]) * 180) / Math.PI + 360) % 360, dec = (Math.asin(p.dir[2]) * 180) / Math.PI;
    expect(Math.abs(ra - 10)).toBeLessThan(5);
    expect(Math.abs(dec - 45)).toBeLessThan(3);
    expect(p.mag).toBeLessThan(0.5);
    expect(p.tailDegrees).toBeGreaterThan(3);
    expect(p.elongation).toBeGreaterThan(30);
  });

  it('NEOWISE mid-July 2020 near mag 2; Tsuchinshan–ATLAS (hyperbolic) mid-October 2024 near mag 1', () => {
    const n = cometPosition(byName('NEOWISE'), Date.UTC(2020, 6, 17));
    expect(n.mag).toBeGreaterThan(0.5);
    expect(n.mag).toBeLessThan(3.5);
    const t = cometPosition(byName('Tsuchinshan'), Date.UTC(2024, 9, 15));
    expect(t.mag).toBeGreaterThan(-0.5);
    expect(t.mag).toBeLessThan(2.5);
    expect(Number.isFinite(t.dir[0])).toBe(true);
  });

  it("apparition windows: Halley shows in 1986 and 2061, not in 2026", () => {
    const h86 = byName('Halley (1986)'), h61 = byName('Halley (2061)');
    expect(cometInWindow(h86, Date.UTC(1986, 2, 1))).toBe(true);
    expect(cometInWindow(h61, Date.UTC(2061, 6, 1))).toBe(true);
    expect(GREAT_COMETS.some((c) => cometInWindow(c, Date.UTC(2026, 11, 16)))).toBe(false);
  });
});

describe('6.19 meteors', () => {
  const lambdaOf = (ms: number) => computeSkyEphemeris(ms, 0, 0).sunLon;

  it('the Perseids peak on Aug 12–13 and the Geminids on Dec 14', () => {
    const per = METEOR_SHOWERS.find((s) => s.code === 'PER')!, gem = METEOR_SHOWERS.find((s) => s.code === 'GEM')!;
    expect(showerZhr(per, lambdaOf(Date.UTC(2026, 7, 12, 20)))).toBeGreaterThan(85);
    expect(showerZhr(per, lambdaOf(Date.UTC(2026, 6, 20)))).toBeLessThan(5);
    expect(showerZhr(gem, lambdaOf(Date.UTC(2026, 11, 14, 12)))).toBeGreaterThan(120);
    expect(activeShowers(lambdaOf(Date.UTC(2026, 11, 14, 12)))[0].shower.code).toBe('GEM');
  });

  it('observed rate falls with a low radiant and a bright sky', () => {
    const dark = observedRate(100, 90, 6.5, 2.2);
    expect(dark).toBeCloseTo(100, 6);
    expect(observedRate(100, 30, 6.5, 2.2)).toBeCloseTo(50, 6);
    expect(observedRate(100, 90, limitingMagnitude(8), 2.2)).toBeLessThan(dark / 5);
    expect(observedRate(100, -5, 6.5, 2.2)).toBe(0);
  });

  it('the spawner: Perseid meteors from the radiant at about the real rate, none by day', () => {
    const t = Date.UTC(2026, 7, 13, 2); // 02:00 UTC, Greenwich: Perseus high in the north-east
    const eph = computeSkyEphemeris(t, 51.5, 0);
    const sky = { sunLon: eph.sunLon, latitude: 51.5, lst: eph.lst, limitingMag: 6.5, darkness: 1 };
    const sp = new MeteorSpawner({ seed: 7, rate: 1 });
    let per = 0, all = 0;
    const dirs: number[][] = [];
    for (let i = 0; i < 3600 * 10; i++) {
      for (const m of sp.update(1 / 10, sky)) {
        all++;
        if (m.shower === 'PER') { per++; dirs.push(m.start, m.end); }
        expect(m.start[1]).toBeGreaterThan(0.08);
        expect(m.duration).toBeGreaterThan(0.1);
      }
    }
    const hr = sp.rates.get('PER')!;
    expect(per).toBeGreaterThan(hr * 0.6);
    expect(per).toBeLessThan(hr * 1.5);
    expect(all).toBeGreaterThan(per);
    // Each Perseid moves away from the radiant.
    const rad = computeSkyEphemeris(t, 51.5, 0);
    const r = equatorialDirection(48, 58, 51.5, rad.lst);
    for (let i = 0; i < dirs.length; i += 2) expect(ang(dirs[i + 1], r)).toBeGreaterThan(ang(dirs[i], r));
    const day = new MeteorSpawner({ seed: 1, rate: 100 });
    for (let i = 0; i < 1000; i++) expect(day.update(1, { ...sky, darkness: 0 }).length).toBe(0);
  });
});

describe('6.19 contrails', async () => {
  const { ContrailSim, contrailOpacity, contrailWidth, contrailLifetime, MAX_CONTRAILS } = await import('../src/world/contrails');

  it('form behind the engines, spread, and last as long as the air is humid', () => {
    expect(contrailOpacity(0, 0.5)).toBe(0);
    expect(contrailOpacity(3, 0.5)).toBeGreaterThan(0.5);
    expect(contrailWidth(600, 0.9)).toBeGreaterThan(contrailWidth(600, 0.1) * 4);
    expect(contrailWidth(600, 0.9)).toBeGreaterThan(contrailWidth(10, 0.9));
    // Dry air: gone within a minute; supersaturated: still there after half an hour.
    expect(contrailOpacity(60, 0)).toBeLessThan(0.01);
    expect(contrailOpacity(1800, 1)).toBeGreaterThan(0.1);
    expect(contrailLifetime(1)).toBeGreaterThan(contrailLifetime(0.3) * 5);
  });

  it('traffic arrives at the set rate, aircraft cross and leave, trails drift with the wind and retire', () => {
    const sim = new ContrailSim({ traffic: 60, humidity: 0, seed: 9, wind: [20, 0] });
    const cam = { x: 0, z: 0 };
    let seen = 0;
    const ids = new Set<object>();
    for (let i = 0; i < 3600; i++) {
      sim.update(1, cam);
      for (const t of sim.trails) if (!ids.has(t)) { ids.add(t); seen++; }
      expect(sim.trails.length).toBeLessThanOrEqual(MAX_CONTRAILS);
    }
    expect(seen).toBeGreaterThan(35);
    expect(seen).toBeLessThan(90);
    // A trail point moves downwind by wind × age.
    const one = new ContrailSim({ traffic: 0, humidity: 1, seed: 1, wind: [20, 0] });
    const t = one.addAircraft(cam, { offset: 5000, heading: 0, along: -0.5 })!;
    one.update(5, cam);
    const p: [number, number, number] = [0, 0, 0];
    const x0 = (one.pointAt(t, 0, p), p[0]);
    one.update(100, cam);
    const age = one.pointAt(t, 0, p);
    expect(age).toBeCloseTo(100, 6);
    expect(p[0] - x0).toBeCloseTo(2000, 3);
    // With no traffic and dry air everything is retired once the aircraft are gone.
    sim.traffic = 0;
    for (let i = 0; i < 2000; i++) sim.update(1, cam);
    expect(sim.trails.length).toBe(0);
  });
});
