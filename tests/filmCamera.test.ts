import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FILM_STOCKS,
  adaptExposure,
  pickChaseDirectorShot,
  sampleCameraRig,
  updateRackFocus,
} from '../src/experimental/filmCamera';

describe('src/experimental/filmCamera (Job 158: a camera with a hand behind it)', () => {
  it('keeps rigs.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/filmCamera/rigs.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('adapts exposure faster into bright glare than out into darkness', () => {
    const clampDown = Math.abs(adaptExposure(1.2, 3.5, 0.25) - 1.2);
    const openUp = Math.abs(adaptExposure(0.8, 0.15, 0.25) - 0.8);
    expect(clampDown).toBeGreaterThan(openUp * 1.3);
  });

  it('differentiates all 5 camera rigs, film stocks & lens breathing focus pulls', () => {
    const coupe: [number, number, number] = [1.5, 0, 20];
    const police: [number, number, number] = [0.2, 0, 12];
    const crane = sampleCameraRig('crane', 1.2, coupe, police, 'coupe');
    const heli = sampleCameraRig('helicopter', 1.2, coupe, police, 'coupe');
    const sh = sampleCameraRig('shoulder', 1.2, coupe, police, 'police');
    expect(heli.position[1]).toBeGreaterThan(15);
    expect(heli.fovDeg).toBeLessThan(26);
    expect(crane.position[1]).toBeLessThan(8);
    expect(sh.focusLabel).toBe('Police Interceptor');
    expect(FILM_STOCKS.tungsten_500.letterbox).toBeGreaterThan(0.08);
    expect(FILM_STOCKS.plain.grain).toBe(0);
    expect(updateRackFocus(20, 4, 0.5).breathFovDeltaDeg).toBeGreaterThan(0.5);
  });

  it('selects moment-appropriate director cuts inside tunnels and overtakes', () => {
    expect(pickChaseDirectorShot(2.0, false, true).rig).toBe('shoulder');
    expect(pickChaseDirectorShot(2.0, true, false).rig).toBe('drone');
    expect(pickChaseDirectorShot(0.5, false, false).rig).toBe('crane');
  });
});
