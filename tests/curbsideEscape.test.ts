import { describe, expect, it } from 'vitest';
import { WantedDirector } from '../examples/curbside-city/police';
import type { SidewalkPed } from '../src/kits/urban/index';

const caller = { id: 0, x: 0, z: -2, yaw: 0, mode: 'walk' } as SidewalkPed;
const at = { x: 0, z: 0, nearestCopDist: 120, peds: [caller], district: 'City', carLabel: 'GT' };
const tick = (w: WantedDirector, x: number, seen = false) => w.step(0.05, x, 0, seen, false, 0, 'City', 'GT');
function run(w: WantedDirector, x: number, seconds: number, seen = false) {
  for (let i = 0; i < Math.round(20 * seconds); i++) tick(w, x, seen);
}
describe('street warnings and low-star escapes', () => {
  it.each([
    ['carTheft', 0.18],
    ['carjack', 0.35],
    ['assault', 0.3],
  ] as const)('a reported %s has the same weight as a direct sighting', (crime, amount) => {
    const w = new WantedDirector();
    expect(w.commitCrime({ ...at, crime }).witnessStarted).toBe(true);
    run(w, 3, 3.5);
    expect(w.witness).toBeNull();
    expect(w.heat).toBeCloseTo(amount);
    expect(w.stars).toBe(0);
    expect(w.scannerTimer).toBe(0);
    run(w, 3, 10);
    expect(w.heat).toBe(0);
  });
  it('ignores an empty street, downed caller or wall between a witness and the crime', () => {
    const w = new WantedDirector();
    for (const peds of [[], [{ ...caller, mode: 'down' } as SidewalkPed]]) {
      w.commitCrime({ ...at, peds, crime: 'carTheft' });
      expect(w.witness).toBeNull();
    }
    w.commitCrime({ ...at, crime: 'carTheft', canWitness: () => false });
    expect(w.witness).toBeNull();
  });
  it('a reported theft across a star threshold dispatches to the report, without adding a full star', () => {
    const w = new WantedDirector();
    w.commitCrime({ ...at, crime: 'explosion' });
    w.commitCrime({ ...at, crime: 'assault', nearestCopDist: 8 });
    w.commitCrime({ ...at, crime: 'carTheft' });
    run(w, 30, 3.5);
    expect(w.heat).toBeCloseTo(1.08);
    expect(w.searchCircle?.x).toBe(0);
    expect(w.stars).toBe(1);
  });
  it('one incident cannot escalate by hitting several cars, and a later bump cannot reveal a hiding player', () => {
    const w = new WantedDirector();
    for (let i = 0; i < 20; i++) w.commitCrime({ ...at, crime: 'nuisance' });
    expect(w.heat).toBeCloseTo(0.1);
    w.setHeatDirect(1);
    run(w, 50, 3.5);
    const previous = w.evadeProgress;
    expect(previous).toBeGreaterThan(0);
    w.commitCrime({ ...at, x: 50, crime: 'nuisance' });
    expect(w.evadeProgress).toBe(previous);
    expect(w.searchCircle?.x).toBe(0);
  });
  it('a stolen cruiser starts at one star, without adding its floor twice', () => {
    const w = new WantedDirector();
    w.commitCrime({ ...at, crime: 'copCarStolen' });
    expect(w.heat).toBe(1);
  });
  it.each([1, 2])('can hide near the last sighting or leave the area faster at %i stars', (stars) => {
    for (const [x, seconds] of [
      [100, stars === 1 ? 4 : 10],
      [12, stars === 1 ? 8.75 : 20.75],
    ]) {
      const w = new WantedDirector();
      w.setHeatDirect(stars);
      tick(w, 0, true);
      run(w, x, seconds - 0.3);
      expect(w.stars).toBe(1);
      run(w, x, 0.6);
      expect(w.stars).toBe(0);
      expect(w.searchCircle).toBeNull();
    }
  });
  it('a real sighting resets escape progress and three-star cordons still have to be left', () => {
    const w = new WantedDirector();
    w.setHeatDirect(2);
    run(w, 80, 6);
    expect(w.evadeProgress).toBeGreaterThan(0);
    tick(w, 80, true);
    expect(w.evadeProgress).toBe(0);
    expect(w.searchCircle?.x).toBe(80);
    w.setHeatDirect(3);
    run(w, 15, 50);
    expect(w.stars).toBe(3);
    run(w, 200, 15.1);
    expect(w.stars).toBe(2);
  });
});
