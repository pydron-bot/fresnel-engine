import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CRITICAL_HEALTH, comboFlash, hurtCritical, hurtStrength, wantedEdgeState } from '../examples/curbside-city/hudEdges';

// 6.7.2: the original Curbside's siren edge, hurt vignette and edge flashes (ui/wantedHud.ts, ui/hud.ts, fxDirector).
describe('siren edge (original .w-edge)', () => {
  it('shows the star level, 0 when not wanted or not live', () => {
    for (let s = 0; s <= 5; s++) expect(wantedEdgeState(s, 'chasing', true)).toEqual({ level: s, searching: false });
    expect(wantedEdgeState(3, 'chasing', false)).toEqual({ level: 0, searching: false });
    expect(wantedEdgeState(7, 'chasing', true).level).toBe(5);
  });
  it('is at half strength while searching (out of sight in the search circle), never at 0 stars', () => {
    expect(wantedEdgeState(2, 'searching', true)).toEqual({ level: 2, searching: true });
    expect(wantedEdgeState(0, 'searching', true)).toEqual({ level: 0, searching: false });
  });
  it('keeps the original CSS: per-level opacity and speed, searching at half', () => {
    const css = readFileSync(resolve(__dirname, '../examples/curbside-city/hudEdges.css'), 'utf8');
    expect(css).toContain(".w-edge[data-level='1'] { opacity: 0.3; --edge-speed: 1.5s; }");
    expect(css).toContain(".w-edge[data-level='5'] { opacity: 0.8; --edge-speed: 0.45s; }");
    expect(css).toMatch(/\.w-edge\.searching \{\s*opacity: calc\(0\.5 \* 0\.55\);/);
    expect(css).toMatch(/@keyframes hurt-critical/);
    expect(css.match(/pointer-events: none/g)?.length).toBe(3);
  });
});

describe('hurt vignette (original #hurt)', () => {
  it('scales each hit 0.35..1 by amount / 28', () => {
    expect(hurtStrength(1)).toBe(0.35);
    expect(hurtStrength(14)).toBe(0.5);
    expect(hurtStrength(28)).toBe(1);
    expect(hurtStrength(200)).toBe(1);
  });
  it('pulses below CRITICAL_HEALTH, not when dead', () => {
    expect(CRITICAL_HEALTH).toBe(30);
    expect(hurtCritical(29.5)).toBe(false);
    expect(hurtCritical(29)).toBe(true);
    expect(hurtCritical(1)).toBe(true);
    expect(hurtCritical(0)).toBe(false);
    expect(hurtCritical(80)).toBe(false);
  });
});

describe('edge flashes (original fxDirector)', () => {
  it('flash gold at combo x5 and pink at x10, once each', () => {
    expect(comboFlash(4, 5)?.colour).toBe('rgb(255 196 64 / 0.75)');
    expect(comboFlash(9, 10)).toEqual({ colour: 'rgb(255 70 170 / 0.8)', strength: 1 });
    expect(comboFlash(5, 6)).toBeNull();
    expect(comboFlash(10, 11)).toBeNull();
  });
});
