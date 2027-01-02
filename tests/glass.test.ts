import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  GLASS_PRESETS,
  beerLambertRgb,
  computeDispersionOffsets,
  evalDoublePaneTransmission,
  frostBlurRadius,
  projectCausticPoint,
  schlickFresnel,
} from '../src/experimental/glass';

describe('src/experimental/glass (Job 157: glass, ice and crystal)', () => {
  it('keeps optics.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/glass/optics.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('turns thick soda-lime glass green via Beer-Lambert absorption and splits R/G/B rays in crystal', () => {
    const soda = beerLambertRgb(GLASS_PRESETS.clear_soda.sigmaRgb, 2.0);
    expect(soda[1]).toBeGreaterThan(soda[0] * 2.5); // green dominates red!
    expect(soda[1]).toBeGreaterThan(soda[2] * 1.4); // green dominates blue!

    const [r, g, b] = computeDispersionOffsets(GLASS_PRESETS.crystal_prism.ior, GLASS_PRESETS.crystal_prism.dispersion, 0.75);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
  });

  it('counts BOTH sequential panes in double-pane glass and grows frost blur with distance', () => {
    const t1 = evalDoublePaneTransmission(GLASS_PRESETS.clear_soda, 0.85, 0.5, 1);
    const t2 = evalDoublePaneTransmission(GLASS_PRESETS.clear_soda, 0.85, 0.5, 2);
    expect(t2[1]).toBeLessThan(t1[1]);
    expect(schlickFresnel(0.1, 1.52)).toBeGreaterThan(schlickFresnel(0.95, 1.52));
    expect(frostBlurRadius(0.85, 3.0)).toBeGreaterThan(frostBlurRadius(0.85, 0.5));
  });

  it('projects stained-glass caustic rays cleanly across the floor as the sun moves', () => {
    const hitA = projectCausticPoint([0, 3, 0], [0.2, 0.5, -0.8], 0);
    const hitB = projectCausticPoint([0, 3, 0], [-0.4, 0.5, -0.8], 0);
    expect(hitA).not.toBeNull();
    expect(hitB).not.toBeNull();
    expect(hitA![0]).not.toBeCloseTo(hitB![0], 2);
  });

  it('skips frosted noise and 5-tap blur at build time for clear/non-frosted presets', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/glass/material.ts'), 'utf8');
    expect(GLASS_PRESETS.clear_soda.frost).toBe(0);
    expect(GLASS_PRESETS.frosted.frost).toBeGreaterThan(0);
    expect(src).toMatch(/p\.frost\s*>\s*0\.001[\s\S]*mx_noise_float\(wp\.mul\(9\.5\)\)/);
    expect(src).toMatch(/p\.frost\s*>\s*0\.001[\s\S]*const fBlur/);
  });
});
