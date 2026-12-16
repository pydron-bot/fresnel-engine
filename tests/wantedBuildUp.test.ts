import { describe, expect, it } from 'vitest';
import { WantedDirector } from '../examples/curbside-city/police';

const at = { x: 0, z: 0, nearestCopDist: 10, district: 'Downtown', carLabel: 'RED SPORTS' } as const;

describe('wanted stars build up less easily', () => {
  it('a run through a crowd is one assault per 5 s window, not one per body', () => {
    const wd = new WantedDirector();
    wd.setHeatDirect(1, 0, 0);
    for (let i = 0; i < 6; i++) wd.commitCrime({ ...at, crime: 'assault' });
    expect(wd.heat).toBeCloseTo(1.45, 6);
    expect(wd.stars).toBe(1);
  });

  it('an empty car off the kerb costs about half a carjacking', () => {
    const a = new WantedDirector();
    a.setHeatDirect(1, 0, 0);
    a.commitCrime({ ...at, crime: 'carTheft' });
    const b = new WantedDirector();
    b.setHeatDirect(1, 0, 0);
    b.commitCrime({ ...at, crime: 'carjack' });
    expect(a.heat - 1).toBeCloseTo(0.18, 6);
    expect(b.heat - 1).toBeCloseTo(0.35, 6);
  });

  it('heat gathered toward the next star bleeds off while unseen, never below the current star', () => {
    const wd = new WantedDirector();
    wd.setHeatDirect(1.8, 0, 0);
    wd.step(0.1, 0, 0, true, false, 0, 'Downtown', 'RED SPORTS');
    // Unseen, still inside the search circle (no evasion): the partial heat goes first.
    // 10 s grace before cooling, then 10 s at 0.04/s.
    for (let i = 0; i < 200; i++) wd.step(0.1, 20, 0, false, false, 0, 'Downtown', 'RED SPORTS');
    expect(wd.stars).toBe(1);
    expect(wd.heat).toBeCloseTo(1.4, 1);
    for (let i = 0; i < 600; i++) wd.step(0.1, 20, 0, false, false, 0, 'Downtown', 'RED SPORTS');
    expect(wd.heat).toBe(1);
  });

  it('seen by the police, partial heat stays', () => {
    const wd = new WantedDirector();
    wd.setHeatDirect(1.8, 0, 0);
    for (let i = 0; i < 300; i++) wd.step(0.1, 0, 0, true, false, 0, 'Downtown', 'RED SPORTS');
    expect(wd.heat).toBeCloseTo(1.8, 6);
  });
});
