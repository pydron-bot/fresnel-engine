import { describe, expect, it } from 'vitest';
import { RUNTIME_EFFECT_TIERS, runtimeEffectStep } from '../src/index';

/** Simulate per-frame setter calls and count chain rebuilds the way GamePipeline applies the steps. */
function rebuildsFor(wants: boolean[], o: { allowed: boolean; faded: boolean; forced?: boolean }): number {
  let enabled = false;
  let rebuilds = 0;
  for (const want of wants) {
    const step = runtimeEffectStep({ want, enabled, allowed: o.allowed, faded: o.faded, forced: o.forced ?? false });
    if (step === 'enable') { enabled = true; rebuilds++; }
    if (step === 'disable') { enabled = false; rebuilds++; }
  }
  return rebuilds;
}

describe('runtime effect latching (no post-chain rebuild thrash)', () => {
  // A car hovering around the motion-blur speed threshold: the effect wants on/off every other frame.
  const flicker = Array.from({ length: 600 }, (_, i) => i % 2 === 0);

  it('a faded effect (SSR, motion blur) compiles once and never rebuilds again however often it toggles', () => {
    expect(rebuildsFor(flicker, { allowed: true, faded: true })).toBe(1);
  });

  it('is never enabled on tiers that cannot afford it (no rebuild at all)', () => {
    expect(rebuildsFor(flicker, { allowed: false, faded: true })).toBe(0);
    expect(RUNTIME_EFFECT_TIERS.ssr).not.toContain('phone');
    expect(RUNTIME_EFFECT_TIERS.motionBlur).not.toContain('phone');
    expect(RUNTIME_EFFECT_TIERS.motionBlur).not.toContain('low');
  });

  it('an unfaded effect (DoF) rebuilds only on real switches, and an explicit override is never taken out', () => {
    expect(rebuildsFor([true, true, false, false, true], { allowed: true, faded: false })).toBe(3);
    expect(rebuildsFor([true, false, true, false], { allowed: true, faded: false, forced: true })).toBe(1);
  });
});
