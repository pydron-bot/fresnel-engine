import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CAMPFIRE_EFFECT,
  CpuEffectRunner,
  EFFECT_PRESETS,
  EFFECT_TIER_BUDGETS,
  FIREWORKS_EFFECT,
  PORTAL_EFFECT,
  WATERFALL_MIST_EFFECT,
  bakeColorOpacityLut,
  estimateEffectCost,
  parseEffectFile,
  serializeEffectFile,
  validateEffectFile,
} from '../src/experimental/effects';

describe('fresnel-effect v1 format and CPU runner', () => {
  it('keeps format.ts and cpuRunner.ts pure TypeScript without Three.js or DOM imports', () => {
    for (const rel of ['src/experimental/effects/format.ts', 'src/experimental/effects/cpuRunner.ts']) {
      const src = readFileSync(rel, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(src).not.toMatch(/from\s+['"]three/);
      expect(src).not.toMatch(/\b(window|document|HTMLElement)\b/);
    }
  });

  it('validates and JSON-round-trips all twelve effects within phone and high budgets', () => {
    const expected = [
      'campfire', 'confetti', 'drone_word', 'falling_leaves', 'fireflies', 'fireworks',
      'grate_steam', 'grinder_sparks', 'healing_spell', 'portal', 'sunbeam_dust', 'waterfall_mist',
    ];
    expect(Object.keys(EFFECT_PRESETS).sort()).toEqual(expected);
    for (const fx of Object.values(EFFECT_PRESETS)) {
      const v = validateEffectFile(fx);
      expect(v.ok, `${fx.id}: ${v.errors.join(', ')}`).toBe(true);
      const reparsed = parseEffectFile(serializeEffectFile(fx));
      expect(reparsed.id).toBe(fx.id);
      const phone = estimateEffectCost(fx, 'phone');
      const high = estimateEffectCost(fx, 'high');
      expect(phone.drawCalls).toBeLessThanOrEqual(EFFECT_TIER_BUDGETS.phone.maxDraws);
      expect(phone.peakParticles).toBeLessThanOrEqual(EFFECT_TIER_BUDGETS.phone.maxParticles);
      expect(high.peakParticles).toBeLessThanOrEqual(EFFECT_TIER_BUDGETS.high.maxParticles);
      expect(high.withinBudget).toBe(true);
    }
  });

  it('produces identical deterministic particle states for the same seed', () => {
    const a = new CpuEffectRunner(CAMPFIRE_EFFECT, 'high');
    const b = new CpuEffectRunner(CAMPFIRE_EFFECT, 'high');
    for (let i = 0; i < 40; i++) {
      a.step(1 / 60, 1, 0, -2);
      b.step(1 / 60, 1, 0, -2);
    }
    expect(a.totalLive).toBe(b.totalLive);
    expect(a.totalLive).toBeGreaterThan(20);
    for (let ei = 0; ei < a.emitters.length; ei++) {
      expect(Array.from(a.emitters[ei].posLife)).toEqual(Array.from(b.emitters[ei].posLife));
    }
    expect(a.lights.length).toBeGreaterThan(0);
    expect(a.lights[0].intensity).toBeGreaterThan(1.0);
  });

  it('keeps all four effects NaN-free across 120 simulation steps and bakes valid GPU LUTs', () => {
    for (const fx of Object.values(EFFECT_PRESETS)) {
      const runner = new CpuEffectRunner(fx, 'high');
      for (let i = 0; i < 120; i++) runner.step(1 / 60);
      expect(runner.totalLive).toBeGreaterThan(0);
      for (const em of runner.emitters) {
        for (let i = 0; i < em.posLife.length; i++) expect(Number.isFinite(em.posLife[i])).toBe(true);
        for (let i = 0; i < em.colSize.length; i++) expect(Number.isFinite(em.colSize[i])).toBe(true);
        const lut = bakeColorOpacityLut(em.spec.color, em.spec.opacity, 16);
        expect(lut.length).toBe(64);
        for (let i = 0; i < lut.length; i++) expect(Number.isFinite(lut[i])).toBe(true);
      }
    }
  });
});
