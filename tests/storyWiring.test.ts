/**
 * `tests/storyWiring.test.ts` — Task 35 (UI port phase 3):
 *  - Save round-trip & migration (`curbside.save` + `curbside.player`) including `CurbsideWeather`
 *  - Original Curbside save compatibility (loads without losing unknown fields)
 *  - WASTED (3.0 s → hospitalSteps) and BUSTED (3.5 s → policeSteps) lifecycle & bills
 *  - CRED level-up, perk offers, perk pick persistence, and HUSTLER/TOUGH/KEVLAR effects
 */
import { describe, expect, it } from 'vitest';
import {
  CURBSIDE_MAP_SPAWNS,
  SHARED_KEY,
  computeLifeLostBill,
  createCurbsideLifeCycle,
  credForLife,
  levelFor,
  loadCurbsideSave,
  migrateCurbsideSave,
  offerFor,
  pendingLevels,
  perkEffects,
  pickPerk,
  rankOf,
  storeCurbsideSave,
  worldSaveKey,
  type CurbsideSaveStorage,
} from '../examples/curbside-city/story/index';
import { CurbsideWeather } from '../examples/curbside-city/curbsidePhase6';
import { formatRunDuration } from '../examples/curbside-city/ui/wastedScreen';

function makeMemoryStorage(initial: Record<string, string> = {}): CurbsideSaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    get length() { return map.size; },
    key: (i) => [...map.keys()][i] ?? null,
  };
}

describe('Task 35: Curbside save round-trip, weather persistence & original compatibility', () => {
  it('round-trips CurbsideWeather.save() / restore() through curbside.save', () => {
    const store = makeMemoryStorage();
    const w = new CurbsideWeather('northridge', () => 0.25);
    w.force('snow', true);
    const snap = w.save();

    const save = loadCurbsideSave(store, 'northridge');
    save.cash = 1850;
    save.opening = true;
    save.missions = ['s1-wrongstop', 's2-corner'];
    save.cred.total = 320;
    save.weather = snap;
    expect(storeCurbsideSave(save, store, 'northridge')).toBe(true);

    const loaded = loadCurbsideSave(store, 'northridge');
    expect(loaded.cash).toBe(1850);
    expect(loaded.opening).toBe(true);
    expect(loaded.missions).toEqual(['s1-wrongstop', 's2-corner']);
    expect(loaded.cred.total).toBe(320);
    expect(loaded.weather).toBeDefined();
    expect(loaded.weather!.raining).toBe(snap.raining);
    expect(loaded.weather!.snowing).toBe(true);
    expect(loaded.weather!.snow).toBeCloseTo(snap.snow ?? 0, 9);
    expect(loaded.weather!.cover).toBeCloseTo(snap.cover ?? 0, 9);

    const w2 = new CurbsideWeather('northridge', () => 0.5);
    w2.restore(loaded.weather!);
    expect(w2.snow).toBeCloseTo(w.snow, 9);
    expect(w2.cover).toBeCloseTo(w.cover, 9);
    expect(w2.wetness).toBeCloseTo(w.wetness, 9);
  });

  it('drops malformed weather snapshots without failing migration', () => {
    const bad = migrateCurbsideSave({ v: 1, cash: 400, weather: { raining: 'yes', rain: NaN, wetness: 0, target: 0, timer: -5 } });
    expect(bad.cash).toBe(400);
    expect(bad.weather).toBeUndefined();
  });

  it('loads a save created by original Curbside (curbside.save + curbside.player) intact', () => {
    const origCity = {
      v: 1,
      cash: 4200,
      stats: {
        playTime: 912.5, chaosPoints: 18500, cashEarned: 9400, cashSpent: 5200,
        bestChain: 22, bestCombo: 5, knockouts: 41, carsWrecked: 14, carjacks: 19,
        wasted: 3, busted: 2, maxStars: 4, fares: 8, exportsDelivered: 5, jobsReplayed: 1,
      },
      best: { free: 24500, chaos: 12000 },
      medals: { chaos: 'silver' },
      raceTimes: { 'harbor-loop': 64.25 },
      packages: [0, 3, 7, 14],
      frenzies: ['f1'],
      exports: { done: ['sports', 'muscle'], lists: 1 },
      taxi: { bestStreak: 6 },
      missions: ['s1-wrongstop', 's2-corner', 's3-drop'],
      unlocks: ['sideModes', 'armour', 'scanner'],
      tutorial: 3,
      opening: true,
      respect: { north: 35, docks: -15 },
      cred: { total: 450, picked: 2, perks: { tough: 1, hustler: 1 } },
      town: { sig: 'city-v1', day: 4, people: { '12': [20, 3, 1, 2] } },
      sharedWallet: true,
      futureOriginalField: { custom: true },
    };
    const origShared = {
      v: 1,
      cash: 4200,
      unlocks: ['armour', 'scanner'],
      cred: { total: 450, picked: 2, perks: { tough: 1, hustler: 1 } },
    };
    const store = makeMemoryStorage({
      [worldSaveKey('city')]: JSON.stringify(origCity),
      [SHARED_KEY]: JSON.stringify(origShared),
    });

    const loaded = loadCurbsideSave(store, 'city');
    expect(loaded.opening).toBe(true);
    expect(loaded.cash).toBe(4200);
    expect(loaded.best.free).toBe(24500);
    expect(loaded.missions).toEqual(['s1-wrongstop', 's2-corner', 's3-drop']);
    expect(loaded.unlocks).toContain('sideModes');
    expect(loaded.unlocks).toContain('armour');
    expect(loaded.unlocks).toContain('scanner');
    expect(loaded.cred.total).toBe(450);
    expect(loaded.cred.picked).toBe(2);
    expect(rankOf(loaded.cred, 'tough')).toBe(1);
    expect(rankOf(loaded.cred, 'hustler')).toBe(1);
    expect(loaded.town?.day).toBe(4);
    expect(loaded.futureOriginalField).toEqual({ custom: true });
    expect(loaded.weather).toBeUndefined();
  });
});

describe('Task 35: WASTED / BUSTED timers, bills, respawns & CRED level-up perks', () => {
  it('runs WASTED (3.0 s → hospitalSteps) and BUSTED (3.5 s → policeSteps) per map', () => {
    const cityLife = createCurbsideLifeCycle('city');
    expect(cityLife.triggerWasted()).toBe(true);
    expect(cityLife.step(2.9)).toBeNull();
    const hosp = cityLife.step(0.2);
    expect(hosp?.kind).toBe('respawnHospital');
    expect(hosp?.pose).toEqual(CURBSIDE_MAP_SPAWNS.city.hospitalSteps);

    cityLife.reset();
    const pull = cityLife.triggerBusted(true, { x: 12, z: 34, heading: 0.5 });
    expect(pull?.kind).toBe('pullOutOfVehicle');
    expect(cityLife.step(3.4)).toBeNull();
    const pol = cityLife.step(0.2);
    expect(pol?.kind).toBe('releasePoliceStation');
    expect(pol?.pose).toEqual(CURBSIDE_MAP_SPAWNS.city.policeSteps);
  });

  it('applies hospital bill ($200), arrest fine ($1,500 cap) and HUSTLER discount', () => {
    expect(computeLifeLostBill(1000, false, 1)).toBe(200);
    expect(computeLifeLostBill(80, false, 1)).toBe(80);
    expect(computeLifeLostBill(10000, true, 1)).toBe(1500);
    expect(computeLifeLostBill(2000, true, 1)).toBe(500);
    // HUSTLER rank 2 → 40% off (billsMultiplier = 0.6)
    expect(computeLifeLostBill(1000, false, 0.6)).toBe(120);
    expect(computeLifeLostBill(10000, true, 0.6)).toBe(900);
  });

  it('earns CRED, levels up, offers 3 deterministic perks, and persists picked perks', () => {
    const store = makeMemoryStorage();
    const save = loadCurbsideSave(store, 'city');
    const gained = credForLife({ points: 24000, seconds: 180, peakStars: 3, cash: 500 });
    expect(gained).toBeGreaterThanOrEqual(100);
    save.cred.total += gained;
    expect(levelFor(save.cred.total).level).toBeGreaterThanOrEqual(1);
    expect(pendingLevels(save.cred)).toBeGreaterThanOrEqual(1);

    const choices = offerFor(save.cred);
    expect(choices).toHaveLength(3);
    expect(pickPerk(save.cred, choices[0])).toBe(true);
    expect(rankOf(save.cred, choices[0])).toBe(1);

    const fx = perkEffects(save.cred);
    expect(fx.maxHealth >= 0 && fx.bills <= 1 && fx.grabTime >= 1).toBe(true);

    storeCurbsideSave(save, store, 'city');
    const reloaded = loadCurbsideSave(store, 'city');
    expect(rankOf(reloaded.cred, choices[0])).toBe(1);
    expect(reloaded.cred.picked).toBe(1);
  });

  it('formats run duration as m:ss matching original WastedScreen', () => {
    expect(formatRunDuration(0)).toBe('0:00');
    expect(formatRunDuration(65)).toBe('1:05');
    expect(formatRunDuration(192.9)).toBe('3:12');
  });
});
