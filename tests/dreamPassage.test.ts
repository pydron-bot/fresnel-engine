import { describe, expect, it } from 'vitest';
import {
  DreamPassageController,
  PASSAGE_SCALE,
  computeInkScissorRect,
  computePassageAudioMix,
  computePassageLightMix,
} from '../src/experimental/dreamPassage';

describe('dream passage: state, scissor culling, and crossfades', () => {
  it('skips drawing the hidden world when settled at 0 or 1', () => {
    const c = new DreamPassageController({ duration: 2.0, origin: [1, 0.5, -2] });
    expect(c.drawsWorldA()).toBe(true);
    expect(c.drawsWorldB()).toBe(false);

    c.start('forward');
    for (let i = 0; i < 20; i++) c.update(0.05); // 1.0 s mid-way (clamped <= 0.1/step)
    expect(c.progress).toBeCloseTo(0.5, 4);
    expect(c.drawsWorldA()).toBe(true);
    expect(c.drawsWorldB()).toBe(true);

    for (let i = 0; i < 24; i++) c.update(0.05); // 1.2 s settled in dream
    expect(c.progress).toBe(1);
    expect(c.active).toBe(false);
    expect(c.drawsWorldA()).toBe(false);
    expect(c.drawsWorldB()).toBe(true);

    // Reverse morning wake runs smoothly back to 0.
    c.start('reverse');
    for (let i = 0; i < 44; i++) c.update(0.05); // 2.2 s
    expect(c.progress).toBe(0);
    expect(c.drawsWorldA()).toBe(true);
    expect(c.drawsWorldB()).toBe(false);
  });

  it('computes a tight scissor rect so World B only draws where it actually shows', () => {
    const tiny = computeInkScissorRect(0.32, 0.45, 0.0, 0.05, 390, 844);
    expect(tiny.visible).toBe(true);
    expect(tiny.areaFraction).toBeLessThan(0.15);

    const mid = computeInkScissorRect(0.32, 0.45, 0.25, 0.14, 390, 844);
    expect(mid.visible).toBe(true);
    expect(mid.areaFraction).toBeGreaterThan(tiny.areaFraction);
    expect(mid.areaFraction).toBeLessThan(0.99);

    const full = computeInkScissorRect(0.5, 0.5, 1.5, 0.14, 390, 844);
    expect(full.areaFraction).toBe(1);

    const empty = computeInkScissorRect(0.5, 0.5, 0, 0, 390, 844);
    expect(empty.visible).toBe(false);
    expect(empty.areaFraction).toBe(0);
  });

  it('keeps equal-power audio energy constant and dips low-pass cutoff mid-passage', () => {
    const start = computePassageAudioMix(0);
    const mid = computePassageAudioMix(0.5);
    const end = computePassageAudioMix(1);
    expect(start.gainA).toBeCloseTo(1, 5);
    expect(start.gainB).toBeCloseTo(0, 5);
    expect(end.gainA).toBeCloseTo(0, 5);
    expect(end.gainB).toBeCloseTo(1, 5);

    // Equal-power sum of squares stays strictly 1.0 everywhere.
    for (let i = 0; i <= 20; i++) {
      const m = computePassageAudioMix(i / 20);
      expect(m.gainA * m.gainA + m.gainB * m.gainB).toBeCloseTo(1, 5);
    }
    expect(mid.filterCutoffHz).toBeLessThan(start.filterCutoffHz * 0.35);
    expect(mid.filterCutoffHz).toBeLessThan(end.filterCutoffHz * 0.35);
  });

  it('blends light monotonically and peaks ink rim glow at mid-transition', () => {
    expect(computePassageLightMix(0).blend).toBe(0);
    expect(computePassageLightMix(1).blend).toBe(1);
    expect(computePassageLightMix(0).inkGlow).toBeCloseTo(0, 5);
    expect(computePassageLightMix(0.5).inkGlow).toBeCloseTo(1, 5);
    expect(computePassageLightMix(1).inkGlow).toBeCloseTo(0, 5);
    expect(PASSAGE_SCALE.phone).toBeLessThan(1);
  });
});
