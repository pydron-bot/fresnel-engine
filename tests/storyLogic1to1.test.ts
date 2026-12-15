import { describe, it, expect } from 'vitest';
import fixture from './fixtures/curbsideStory1to1.json';
import {
  ColdOpenMachine,
  COLD_OPEN_CHASE_WAIT,
  COLD_OPEN_GIVE_UP,
  DEFAULT_WASTED_SECONDS,
  DEFAULT_BUSTED_SECONDS,
} from '../src/index';
import {
  CURBSIDE_CITY_JOBS,
  curbsideArcRings,
  curbsideNextJob,
  HOSPITAL_BILL,
  BUST_FINE_CAP,
  MAXED_LEVEL_CASH,
  GRAB_RANGE,
  GRAB_SECONDS,
  STUNNED_GRAB_SECONDS,
  BOXED_SECONDS,
  credForLife,
  levelFor,
  defaultCred,
  offerFor,
  pickPerk,
  perkEffects,
  hospitalBill,
  bustFine,
  StoryBustMeter,
  migrateCurbsideSave,
  migrateShared,
  loadCurbsideSave,
  storeCurbsideSave,
  createCurbsideLifeCycle,
  CURBSIDE_MAP_SPAWNS,
  type CurbsideSaveStorage,
} from '../examples/curbside-city/story/index';

const EPS = 1e-9;

function makeMemStorage(): CurbsideSaveStorage & { map: Record<string, string> } {
  const map: Record<string, string> = {};
  return {
    map,
    getItem: (k) => (k in map ? map[k] : null),
    setItem: (k, v) => { map[k] = v; },
  };
}

describe('Task 12: Story, progression, save & WASTED/BUSTED 1:1 parity', () => {
  it('matches CRED, levelFor, deterministic perk offers, and perkEffects 1:1', () => {
    expect(HOSPITAL_BILL).toBe(fixture.constants.HOSPITAL_BILL);
    expect(BUST_FINE_CAP).toBe(fixture.constants.BUST_FINE_CAP);
    expect(MAXED_LEVEL_CASH).toBe(fixture.constants.MAXED_LEVEL_CASH);

    for (const s of fixture.lifeSamples) {
      expect(credForLife(s.input)).toBe(s.cred);
    }
    for (const s of fixture.levelSamples) {
      expect(levelFor(s.total)).toEqual(s.out);
    }
    const c = defaultCred();
    c.total = 600;
    const o0 = offerFor(c, 3);
    expect(o0).toEqual(fixture.perkSequence.offer0);
    expect(pickPerk(c, o0[0])).toBe(true);
    const o1 = offerFor(c, 3);
    expect(o1).toEqual(fixture.perkSequence.offer1);
    expect(pickPerk(c, o1[1])).toBe(true);
    expect(c).toEqual(fixture.perkSequence.cState);
    expect(perkEffects(c)).toEqual(fixture.perkSequence.fx);
  });

  it('matches hospitalBill ($200) and bustFine ($1,500 cap) 1:1', () => {
    for (const s of fixture.billSamples) {
      expect(hospitalBill(s.cash)).toBe(s.hospital);
      expect(bustFine(s.cash)).toBe(s.bustFine);
    }
  });

  it('matches curbside.save & curbside.player (shared wallet) migration and corrupt backup 1:1', () => {
    for (const c of fixture.migrateCases) {
      expect(migrateCurbsideSave(c.raw, c.legacyBest)).toEqual(c.out);
    }
    const shared = migrateShared([
      { cash: 500, unlocks: ['armour'], cred: { total: 200, picked: 1, perks: { tough: 1 } } },
      { cash: 800, unlocks: ['scanner'], cred: { total: 450, picked: 2, perks: { hustler: 2 } } },
      { cash: 1200, sharedWallet: true, unlocks: ['spraycard'], cred: { total: 100, picked: 0, perks: {} } },
    ]);
    expect(shared).toEqual(fixture.sharedMigrated);

    // Round-trip load/store & corrupt backup
    const mem = makeMemStorage();
    mem.setItem('curbside.save', '{not valid json');
    const recovered = loadCurbsideSave(mem, 'city');
    expect(mem.getItem('curbside.save.corrupt')).toBe('{not valid json');
    recovered.cash = 900;
    recovered.opening = true;
    expect(storeCurbsideSave(recovered, mem, 'city')).toBe(true);
    const reloaded = loadCurbsideSave(mem, 'city');
    expect(reloaded.cash).toBe(900);
    expect(reloaded.opening).toBe(true);
  });

  it('matches BustMeter arrest timing (boxed in car 2.0 s, stunned on foot 0.5 s) 1:1', () => {
    expect(GRAB_RANGE).toBe(fixture.constants.GRAB_RANGE);
    expect(GRAB_SECONDS).toBe(fixture.constants.GRAB_SECONDS);
    expect(STUNNED_GRAB_SECONDS).toBe(fixture.constants.STUNNED_GRAB_SECONDS);
    expect(BOXED_SECONDS).toBe(fixture.constants.BOXED_SECONDS);

    const bm = new StoryBustMeter();
    for (const exp of fixture.bustTrace) {
      const busted = bm.step(0.55, { stars: 2, onFoot: false, speed: 0.4, stunned: false, copDistance: 10, copCarTouching: true, copAtDoor: false });
      expect(busted).toBe(exp.busted);
      expect(Math.abs(bm.progress - exp.progress)).toBeLessThan(EPS);
    }
    const bm2 = new StoryBustMeter();
    expect(bm2.step(0.55, { stars: 1, onFoot: true, speed: 0, stunned: true, copDistance: 0.8, copCarTouching: false, copAtDoor: false })).toBe(fixture.stunnedBusted);
  });

  it('schedules all 25 story jobs (12 main + 13 night), cold open, BUSTED/WASTED & safe house spawns', () => {
    expect(CURBSIDE_CITY_JOBS.length).toBe(25);
    expect(CURBSIDE_CITY_JOBS.filter((j) => j.arc === 'main').length).toBe(12);
    expect(CURBSIDE_CITY_JOBS.filter((j) => j.arc === 'night').length).toBe(13);

    // Main rings daytime (hour >= 6), night rings after sunset or before sunrise
    expect(curbsideArcRings('main', 12)).toBe(true);
    expect(curbsideArcRings('main', 3)).toBe(false);
    expect(curbsideArcRings('night', 22)).toBe(true);
    expect(curbsideArcRings('night', 14)).toBe(false);

    // Before cold open, s1-wrongstop is direct so main phone returns null; with skipDirect it offers s2-noise
    expect(curbsideNextJob('main', [], 0, false)).toBeNull();
    expect(curbsideNextJob('main', [], 0, true)?.job.id).toBe('s2-noise');
    expect(curbsideNextJob('night', [], 0)?.job.id).toBe('m1-audition');

    // Cold open fallback & getaway enter -> 2 stars + opening done
    const cold = new ColdOpenMachine();
    cold.start();
    expect(cold.step(COLD_OPEN_CHASE_WAIT).phase).toBe('chasing');
    const fb = cold.step(COLD_OPEN_GIVE_UP - COLD_OPEN_CHASE_WAIT);
    expect(fb.spawnFallbackCrash).toBe(true);
    expect(fb.launchOpeningJob).toBe(true);
    const done = cold.step(0.1, false, true);
    expect(done.grantHeatStars).toBe(2);
    expect(done.markOpeningDone).toBe(true);

    // LifeCycle: post-opening load -> safe house; BUSTED in vehicle -> pull out + 3.5 s -> police steps; WASTED -> 3.0 s -> hospital steps
    const lc = createCurbsideLifeCycle('city');
    expect(lc.initialLoadSpawn(false)).toBeNull();
    expect(lc.initialLoadSpawn(true)).toEqual({ kind: 'spawnSafeHouse', pose: CURBSIDE_MAP_SPAWNS.city.safeHouse });

    const pullOut = lc.triggerBusted(true, { x: 12, z: 34, heading: 1 });
    expect(pullOut?.kind).toBe('pullOutOfVehicle');
    expect(lc.step(DEFAULT_BUSTED_SECONDS - 0.1)).toBeNull();
    expect(lc.step(0.2)).toEqual({ kind: 'releasePoliceStation', pose: CURBSIDE_MAP_SPAWNS.city.policeSteps });

    expect(lc.triggerWasted()).toBe(true);
    expect(lc.step(DEFAULT_WASTED_SECONDS - 0.1)).toBeNull();
    expect(lc.step(0.2)).toEqual({ kind: 'respawnHospital', pose: CURBSIDE_MAP_SPAWNS.city.hospitalSteps });
  });
});
