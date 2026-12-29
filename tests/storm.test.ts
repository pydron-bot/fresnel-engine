import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { WindField } from '../src/experimental/storm';

describe('src/experimental/storm (Job 148: shared seeded wind & tornado field)', () => {
  it('contains zero Three.js or DOM imports', () => {
    const dir = resolve(process.cwd(), 'src/experimental/storm');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const src = readFileSync(resolve(dir, f), 'utf8');
      expect(src, f).not.toMatch(/from\s+['"]three/);
      expect(src, f).not.toMatch(/\b(document|window|HTMLElement)\b/);
    }
  });

  it('produces bit-identical wind vectors and tornado tracks from the same seed', () => {
    const a = new WindField({ seed: 777, intensity: 0.92, baseAngleRad: 0.3 });
    const b = new WindField({ seed: 777, intensity: 0.92, baseAngleRad: 0.3 });
    const c = new WindField({ seed: 999, intensity: 0.92, baseAngleRad: 0.3 });
    for (const t of [0.0, 2.5, 8.2]) {
      const ta = a.sampleTornado(t);
      const tb = b.sampleTornado(t);
      const tc = c.sampleTornado(t);
      expect(ta).toEqual(tb);
      expect(ta.cx).not.toBeCloseTo(tc.cx, 2);
      for (const [x, y, z] of [[0, 1, 0], [5, 3, -4], [-8, 2, 6]]) {
        expect(a.sample(x, y, z, t)).toEqual(b.sample(x, y, z, t));
      }
    }
  });

  it('scales cleanly from calm breeze to EF3 Rankine vortex with peak wind at core radius and strong updraft', () => {
    const breeze = new WindField({ seed: 42, intensity: 0.05 });
    const tornado = new WindField({ seed: 42, intensity: 1.0 });
    const sBreeze = breeze.sample(0, 2, 0, 1.0);
    expect(sBreeze.speed).toBeGreaterThan(1.5);
    expect(sBreeze.speed).toBeLessThan(8.5);
    expect(tornado.sampleTornado(1.0).active).toBe(true);

    const tor = tornado.sampleTornado(1.0);
    const sCore = tornado.sample(tor.cx, 4.0, tor.cz, 1.0);
    const sRightFront = tornado.sample(tor.cx, 4.0, tor.cz + tor.radiusCore, 1.0);
    const sFar = tornado.sample(tor.cx + tor.radiusOuter + 12, 4.0, tor.cz, 1.0);
    expect(sCore.vy).toBeGreaterThan(18.0);
    expect(sRightFront.speed).toBeGreaterThan(sFar.speed + 20.0);
    expect(sRightFront.vortexInfluence).toBeGreaterThan(0.7);
  });
});
