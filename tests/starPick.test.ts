import { describe, expect, it } from 'vitest';
import { decodeStarCatalog } from '../src/webgpu/sky/starCatalog';
import { faintestStar, starsAbove } from '../src/webgpu/sky/nightSky';

const cat = decodeStarCatalog(7.2);
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** How much of a star shows at height `y`: `limitingMag`, `skyglow` and `moonSkyGlow` of the shader, away from the moon, under a sky that adds nothing. */
function shown(mag: number, y: number, limitBase: number, glow: number, dome: boolean, moon: number): number {
  const h = 1 - Math.min(1, Math.max(0, y)), horizon = 1 + 3 * h ** 4;
  const lamps = glow * (dome ? horizon * 0.45 : horizon) * step(-0.05, 0.02, y);
  const moonlit = 0.026 * (0.45 + 0.55 * (1 - Math.max(y, 0))) * moon * step(-0.03, 0.02, y) * (0.42 * 0.2126 + 0.58 * 0.7152 + 0.0722);
  const lg = Math.log10(Math.max((lamps + moonlit * 6) / 0.016, 1));
  const limit = limitBase - lg * 3.5 - Math.max(lg - 1, 0) * 4;
  return Math.min(1, Math.max(0, (limit - mag) / 1.2 + 0.15)) * step(-0.01, 0.03, y);
}

describe('the stars that are drawn', () => {
  it('runs through the catalogue from the brightest star to the faintest, which the cut relies on', () => {
    for (let i = 1; i < cat.mag.length; i++) expect(cat.mag[i]).toBeGreaterThanOrEqual(cat.mag[i - 1]);
    expect(cat.mag.length).toBeLessThan(65536);
  });

  it('leaves out no star that shows, under any glow, at any height', () => {
    for (const base of [6.6, 7.6]) for (const glow of [0, 0.004, 0.03, 0.2, 0.8]) for (const dome of [false, true]) for (const moon of [0, 0.1, 0.5, 1, 1.6]) {
      const cut = faintestStar(base, glow, dome, moon);
      for (let y = -0.0099; y <= 1; y += 0.001) expect(shown(cut, y, base, glow, dome, moon), `${base} ${glow} ${dome} ${moon} at ${y}`).toBe(0);
    }
  });

  it('keeps every star over the horizon while the sky turns within the slack, and drops about half of the sphere', () => {
    const out = new Uint16Array(cat.mag.length);
    for (const a of [0, 0.7, 2.1, 4.4]) {
      const up = { x: Math.cos(a) * 0.8, y: Math.sin(a) * 0.8, z: 0.6 }, b = a + 0.06; // 0.048 of a chord on
      const n = starsAbove(cat.dir, up, -0.06, out), kept = new Set(out.subarray(0, n));
      const later = { x: Math.cos(b) * 0.8, y: Math.sin(b) * 0.8, z: 0.6 };
      for (let i = 0; i < cat.mag.length; i++) if (cat.dir[i * 3] * later.x + cat.dir[i * 3 + 1] * later.y + cat.dir[i * 3 + 2] * later.z > -0.01) expect(kept.has(i)).toBe(true);
      expect(n).toBeLessThan(cat.mag.length * 0.62);
      expect(n).toBeGreaterThan(cat.mag.length * 0.4);
    }
  });
});
