import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GROUND_PARAMS,
  GROUND_KINDS,
  computeScrollClearRanges,
  defaultFiveLaneKind,
  worldToToroidalUv,
} from '../src/webgpu/terrain/reactingGround';

describe('reactingGround helpers', () => {
  it('maps world coordinates to wrapped toroidal UVs with zero swimming across tile seams', () => {
    const win = 60;
    const [u0, v0] = worldToToroidalUv(12.5, -7.25, win);
    const [u1, v1] = worldToToroidalUv(12.5 + win, -7.25 + win * 5, win);
    expect(u0).toBeCloseTo(u1, 10);
    expect(v0).toBeCloseTo(v1, 10);
    expect(u0).toBeGreaterThanOrEqual(0);
    expect(u0).toBeLessThan(1);
    expect(v0).toBeGreaterThanOrEqual(0);
    expect(v0).toBeLessThan(1);
  });

  it('computes exact wrapped clear strip ranges when scrolling in either direction', () => {
    // No move -> no clears
    expect(computeScrollClearRanges(10, 10, 1024)).toEqual([]);
    // Positive move within bounds -> 1 strip
    const pos = computeScrollClearRanges(0, 4, 100);
    expect(pos).toEqual([[0, 0.04]]);
    // Positive move wrapping across seam -> 2 strips covering exact 6 texels
    const wrapPos = computeScrollClearRanges(97, 103, 100);
    expect(wrapPos).toEqual([[0.97, 1], [0, 0.03]]);
    const totalPos = wrapPos.reduce((s, [a, b]) => s + (b - a), 0);
    expect(totalPos).toBeCloseTo(0.06, 8);
    // Negative move wrapping across 0 -> 2 strips covering exact 5 texels
    const wrapNeg = computeScrollClearRanges(2, -3, 100);
    expect(wrapNeg).toEqual([[0.97, 1], [0, 0.02]]);
    const totalNeg = wrapNeg.reduce((s, [a, b]) => s + (b - a), 0);
    expect(totalNeg).toBeCloseTo(0.05, 8);
    // Huge jump >= res -> full clear
    expect(computeScrollClearRanges(0, 100, 100)).toEqual([[0, 1]]);
  });

  it('assigns all five ground lanes cleanly side by side', () => {
    expect(GROUND_KINDS).toEqual(['sand', 'mud', 'snow', 'grass', 'gravel']);
    expect(defaultFiveLaneKind(-24, 0, 12)).toBe('sand');
    expect(defaultFiveLaneKind(-12, 0, 12)).toBe('mud');
    expect(defaultFiveLaneKind(0, 0, 12)).toBe('snow');
    expect(defaultFiveLaneKind(12, 0, 12)).toBe('grass');
    expect(defaultFiveLaneKind(24, 0, 12)).toBe('gravel');
    // Clamps outside ends
    expect(defaultFiveLaneKind(-99, 0, 12)).toBe('sand');
    expect(defaultFiveLaneKind(99, 0, 12)).toBe('gravel');
  });

  it('gives distinct physical depths, rims and lifetimes per ground kind', () => {
    const p = DEFAULT_GROUND_PARAMS;
    expect(p.snow.depthMax).toBeGreaterThan(p.mud.depthMax);
    expect(p.mud.depthMax).toBeGreaterThan(p.sand.depthMax);
    expect(p.sand.depthMax).toBeGreaterThan(p.grass.depthMax);
    expect(p.grass.depthMax).toBeGreaterThan(p.gravel.depthMax);
    // Grass springs back quickest; gravel lasts longest
    expect(p.grass.depthFadeSec).toBeLessThan(p.mud.depthFadeSec);
    expect(p.gravel.depthFadeSec).toBeGreaterThan(p.mud.depthFadeSec);
  });
});
