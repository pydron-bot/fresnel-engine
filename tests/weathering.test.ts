import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeWeatheringProfile,
  defaultSusceptibilityForRecipe,
  evaluateWeatheringAtSample,
} from '../src/experimental/weathering';

describe('src/experimental/weathering (Job 154: time leaves marks)', () => {
  it('keeps rules.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/weathering/rules.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('produces zero weathering at 0 years and strong layered aging at 80 years', () => {
    const p0 = computeWeatheringProfile(0, 'temperate');
    const p80 = computeWeatheringProfile(80, 'temperate');
    expect(p0.rust + p0.moss + p0.sunFade + p0.rainStreaks + p0.soot + p0.dust).toBe(0);
    expect(p80.rainStreaks).toBeGreaterThan(0.6);
    expect(p80.moss).toBeGreaterThan(0.5);
    expect(p80.sunFade).toBeGreaterThan(0.4);
  });

  it('differentiates climates physically (arid < temperate moss, coastal > arid rust, rain washes dust)', () => {
    const temp = computeWeatheringProfile(60, 'temperate');
    const coast = computeWeatheringProfile(60, 'coastal');
    const arid = computeWeatheringProfile(60, 'arid');
    const aridWet = computeWeatheringProfile(60, 'arid', { rainWash: 1.0 });
    expect(arid.moss).toBeLessThan(temp.moss * 0.25);
    expect(coast.rust).toBeGreaterThan(arid.rust * 2.5);
    expect(aridWet.dust).toBeLessThan(arid.dust * 0.5);
  });

  it('fades the sunny side more than the shady side, grows moss in shade, and rusts steel near bolts (not brick)', () => {
    const p = computeWeatheringProfile(80, 'coastal', { sunDir: [1, 0, 0] });
    const steel = defaultSusceptibilityForRecipe('steel');
    const brick = defaultSusceptibilityForRecipe('brick');
    const sunny = evaluateWeatheringAtSample({ normal: [1, 0, 0], heightAboveGround: 1.2, sillExposure: 0, boltProximity: 0.9, sootExposure: 0, susceptibility: steel }, p);
    const shady = evaluateWeatheringAtSample({ normal: [-1, 0, 0], heightAboveGround: 0.5, sillExposure: 1, boltProximity: 0.9, sootExposure: 0.9, susceptibility: brick }, p);
    expect(sunny.sunFade).toBeGreaterThan(shady.sunFade * 3);
    expect(shady.moss).toBeGreaterThan(sunny.moss);
    expect(sunny.rust).toBeGreaterThan(0.6);
    expect(shady.rust).toBe(0);
    expect(shady.soot).toBeGreaterThan(0.35);
    expect(shady.streak).toBeGreaterThan(0.4);
  });
});
