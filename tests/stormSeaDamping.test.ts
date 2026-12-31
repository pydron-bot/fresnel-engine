import { describe, expect, it } from 'vitest';
import { StormSea } from '../src/webgpu/water/stormSea';

describe('StormSea damping boundary continuity', () => {
  it('has no step jump in heightAt() or sample() across damp = 0.25 (even in full storm)', () => {
    // Linearly ramp depth so `seaDamping()` sweeps cleanly across 0.25 along +X!
    const sea = new StormSea({
      level: 0,
      steepness: 1.0,
      coastSize: 400,
      coastResolution: 128,
      depthAt: (x) => Math.max(0, (x + 200) * 0.05),
      shelterAt: () => 1.0,
    });
    sea.state = 1.0;

    // Sample a fine grid of positions crossing damp = 0.25 at multiple wave phases.
    let maxStep = 0;
    let maxNormStep = 0;
    const prev = { height: 0, normal: sea.sample(0, 0).normal.clone(), foam: 0 };
    const curr = { height: 0, normal: sea.sample(0, 0).normal.clone(), foam: 0 };

    for (const t of [0, 1.3, 3.7, 7.1]) {
      sea.sample(-180, 0, prev, t);
      for (let x = -179.9; x <= -150; x += 0.1) {
        const h = sea.heightAt(x, 0, t);
        sea.sample(x, 0, curr, t);
        // `heightAt()` and `sample().height` must agree tightly everywhere.
        expect(Math.abs(h - curr.height)).toBeLessThan(1e-5);
        const dh = Math.abs(curr.height - prev.height);
        const dn = curr.normal.distanceTo(prev.normal);
        if (dh > maxStep) maxStep = dh;
        if (dn > maxNormStep) maxNormStep = dn;
        prev.height = curr.height;
        prev.normal.copy(curr.normal);
      }
    }

    // Over 0.1 m steps, a real wave slopes smoothly (< 1 cm / step even at damp=0.25 storm!).
    expect(maxStep).toBeLessThan(0.015);
    expect(maxNormStep).toBeLessThan(0.03);
  });

  it('returns flat water cleanly when sheltered or dry (damp = 0)', () => {
    const sea = new StormSea({
      level: 2.5,
      coastSize: 200,
      coastResolution: 64,
      depthAt: () => -1,
      shelterAt: () => 0,
    });
    sea.state = 1.0;
    const s = sea.sample(0, 0);
    expect(s.height).toBe(2.5);
    expect(s.normal.y).toBe(1);
    expect(s.foam).toBe(0);
    expect(sea.heightAt(0, 0)).toBe(2.5);
  });
});
