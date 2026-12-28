import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  PortalBudgetScheduler,
  pickPortalResolution,
  reflectPointAcrossPlane,
  transformThroughDoor,
  type PortalViewDesc,
} from '../src/experimental/portals';

describe('src/experimental/portals (Job 156: windows to elsewhere)', () => {
  it('keeps budget.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/portals/budget.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('sizes portal RTs proportionally to screen area and caps Phone smaller than High', () => {
    const tiny = pickPortalResolution(0.015, 1280, 'high');
    const bigDoor = pickPortalResolution(0.32, 1280, 'high');
    const phoneDoor = pickPortalResolution(0.32, 1280, 'phone');
    expect(bigDoor).toBeGreaterThan(tiny);
    expect(phoneDoor).toBeLessThanOrEqual(256);
  });

  it('schedules many visible views in turn within the per-frame draw budget (no starvation!)', () => {
    const views: PortalViewDesc[] = [
      { id: 'door', kind: 'door', screenFraction: 0.25, distance: 5, visible: true },
      { id: 'mL', kind: 'mirror', screenFraction: 0.04, distance: 2, visible: true },
      { id: 'mR', kind: 'mirror', screenFraction: 0.04, distance: 2, visible: true },
      { id: 'mC', kind: 'mirror', screenFraction: 0.05, distance: 1.5, visible: true },
      { id: 'c1', kind: 'camera', screenFraction: 0.05, distance: 6, visible: true },
      { id: 'c2', kind: 'camera', screenFraction: 0.05, distance: 6, visible: true },
      { id: 'c3', kind: 'camera', screenFraction: 0.05, distance: 6, visible: true },
      { id: 'c4', kind: 'camera', screenFraction: 0.05, distance: 6, visible: true },
    ];
    const sched = new PortalBudgetScheduler('high');
    const seen = new Set<string>();
    for (let f = 0; f < 10; f++) {
      const r = sched.planFrame(views, 1280);
      expect(r.toDraw.length).toBeLessThanOrEqual(3);
      for (const d of r.toDraw) seen.add(d.id);
    }
    expect(seen.size).toBe(8); // ALL 8 views updated in turn!
  });

  it('reflects mirror points and transforms doorway cameras accurately', () => {
    const refl = reflectPointAcrossPlane([2, 3, 5], [0, 0, 1], [0, 0, 1]);
    expect(refl).toEqual([2, 3, -3]);
    const through = transformThroughDoor([1, 2, 4], [0, 0, 0], [0, 0, 0]);
    expect(through).toEqual([1, 2, 4]);
  });
});
