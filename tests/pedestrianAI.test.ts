import { describe, expect, it } from 'vitest';
import {
  AngerMeter,
  applyAttentionToDms,
  checkSightCone,
  CityEventDirector,
  createDriverPersonality,
  decideFightOrFlee,
  DEFAULT_BRAVERY_PROFILES,
  emitWeaponUnease,
  evaluateDecisionRules,
  isScenarioActiveAt,
  notifyVehicleThreatToDms,
  PedTaskChainRunner,
  resolveCarjackReaction,
  rollBraveryFromMix,
  ScenarioPointManager,
  selectAttentionTarget,
  ShockEventBus,
  shouldDespawnAbandonedDriver,
  shouldDespawnFleeingPed,
  shouldFilmCrash,
  shouldStopForFlashyCarPhoto,
} from '../src/ai/pedestrianAI';
import {
  CURBSIDE_BRAVERY_BY_DISTRICT,
  CURBSIDE_DISTRICTS,
  CURBSIDE_SCENARIO_SCHEDULES,
  CURBSIDE_SHOCK_EVENT_OVERRIDES,
} from '../examples/curbside-city/crowdProfile';

const makeRng = (seed = 123) => {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
};

describe('GTA V-class Pedestrian AI (P1-P11 & C1-C4)', () => {
  it('P2: checkSightCone sees long ahead, short sideways, nothing behind unless heard', () => {
    // Facing +Z (yaw = 0)
    expect(checkSightCone(0, 0, 0, 0, 40, 45, 0).seen).toBe(true);
    expect(checkSightCone(0, 0, 0, 4, 0, 45, 0).seen).toBe(true);
    expect(checkSightCone(0, 0, 0, 12, 0, 45, 0).seen).toBe(false);
    const behind = checkSightCone(0, 0, 0, 0, -25, 45, 100);
    expect(behind.seen).toBe(false);
    expect(behind.heard).toBe(true);
    expect(behind.perceived).toBe(true);
  });

  it('P1 & P3: ShockEventBus dispatches via spatial hash with staggered crowd ripple delays', () => {
    const bus = new ShockEventBus(77, CURBSIDE_SHOCK_EVENT_OVERRIDES);
    const peds = [
      { id: 1, x: 0, z: 0, yaw: 0 },
      { id: 2, x: 0, z: 12, yaw: 0 }, // facing +Z (away from gunshot at z=2), still hears it
      { id: 3, x: 0, z: 220, yaw: 0 }, // out of range
    ];
    bus.rebuildIndex(peds);
    const queued = bus.emit('gunshot', 0, 2, { isPlayerSource: true });
    expect(queued).toBe(2);
    expect(bus.tick(0.05)).toHaveLength(0); // ripple hasn't started yet
    const got = [...bus.tick(0.25), ...bus.tick(0.4)];
    expect(got.map((r) => r.pedId).sort()).toEqual([1, 2]);
    expect(got.find((r) => r.pedId === 1)!.seen).toBe(true);
    expect(got.find((r) => r.pedId === 2)!.seen).toBe(false);
    expect(got.find((r) => r.pedId === 2)!.heard).toBe(true);
  });

  it('P4: decision rules return chains and PedTaskChainRunner steps through them', () => {
    const bus = new ShockEventBus(9);
    bus.rebuildIndex([{ id: 10, x: 0, z: 0, yaw: 0 }]);
    bus.emit('deadBody', 0, 5);
    const ready = bus.tick(1.0);
    const chainCiv = evaluateDecisionRules(ready[0], 'calm', false);
    const chainGuard = evaluateDecisionRules(ready[0], 'guard', false);
    expect(chainCiv.map((s) => s.kind)).toEqual(['stare', 'hurryOff']);
    expect(chainGuard.map((s) => s.kind)).toEqual(['checkBody', 'callCops']);

    const runner = new PedTaskChainRunner();
    runner.start(chainCiv);
    expect(runner.activeTask).toBe('stare');
    expect(runner.tick(2.5)).toBe('hurryOff');
    expect(runner.tick(7.0)).toBeNull();
    expect(runner.idle).toBe(true);
  });

  it('P5 & C3: bravery profiles drive fight/flee, group courage, and armed carjack refusal', () => {
    const rng = makeRng(11);
    expect(decideFightOrFlee(DEFAULT_BRAVERY_PROFILES.weak, 'firearm', 4, rng)).toBe('flee');
    let gangFights = 0;
    for (let i = 0; i < 100; i++) {
      if (decideFightOrFlee(DEFAULT_BRAVERY_PROFILES.gang, 'firearm', 3, rng) === 'fight') gangFights++;
    }
    expect(gangFights).toBeGreaterThan(70);

    let shootBack = 0;
    for (let i = 0; i < 100; i++) {
      if (resolveCarjackReaction(DEFAULT_BRAVERY_PROFILES.gang, true, 'fists', rng) === 'shootBack') shootBack++;
    }
    expect(shootBack).toBeGreaterThan(60);
    expect(resolveCarjackReaction(DEFAULT_BRAVERY_PROFILES.weak, false, 'firearm', rng)).toBe('comply');
  });

  it('P6: AngerMeter escalates mouthOff -> squareUp -> swing and fires wonArgument when player leaves', () => {
    const anger = new AngerMeter();
    const tough = DEFAULT_BRAVERY_PROFILES.tough;
    expect(anger.provoke(1, 'bump', tough)?.kind).toBe('mouthOff');
    expect(anger.provoke(1, 'bump', tough)?.kind).toBe('squareUp');
    expect(anger.provoke(1, 'bump', tough)?.kind).toBe('swing');
    expect(anger.tick(1, 5.0, 12.0, false, tough)?.kind).toBe('wonArgument');
  });

  it('P7: AttentionScorer picks highest weighted visible activity and rolls photo/film chances', () => {
    const best = selectAttentionTarget(0, 0, 0, [
      { x: 0, y: 1.5, z: 6, activity: 'walk' },
      { x: 1, y: 1.2, z: 8, activity: 'flashyCar' },
      { x: 0, y: 1.5, z: 3, activity: 'beingHassled' },
      { x: 0, y: 1.5, z: -4, activity: 'beingHassled' }, // behind -> ignored
    ]);
    expect(best?.activity).toBe('beingHassled');
    expect(best?.z).toBe(3);

    const rng = makeRng(5);
    expect(shouldStopForFlashyCarPhoto(12, rng)).toBe(false);
    let photos = 0, films = 0;
    for (let i = 0; i < 200; i++) {
      if (shouldStopForFlashyCarPhoto(6, rng)) photos++;
      if (shouldFilmCrash(true, rng)) films++;
    }
    expect(photos).toBeGreaterThan(50);
    expect(films).toBeGreaterThan(25);
  });

  it('P8: ScenarioPointManager enforces hour/rain schedules and staggers rain switch-over (8 per 3 s)', () => {
    const mgr = new ScenarioPointManager([
      { id: 1, x: 0, z: 0, yaw: 0, activity: 'sleep', startHour: 22, endHour: 6, allowInRain: false },
    ]);
    expect(isScenarioActiveAt(mgr.points[0], 23, 0)).toBe(true);
    expect(isScenarioActiveAt(mgr.points[0], 12, 0)).toBe(false);
    expect(isScenarioActiveAt(mgr.points[0], 23, 0.8)).toBe(false);
    expect(mgr.findFree(1, 1, 5, 23, 0)?.id).toBe(1);
    expect(mgr.consumeRainSwitchAllowance(0.1, 0.8)).toBe(8);
    expect(mgr.consumeRainSwitchAllowance(1.0, 0.8)).toBe(0);
    expect(mgr.consumeRainSwitchAllowance(2.5, 0.8)).toBe(8);
  });

  it('P9, P10 & P11: Director slows while idle, despawn rules work, driver personality scales speed', () => {
    const dir = new CityEventDirector(1, { jaywalker: { minCooldownSec: 10, maxCooldownSec: 10 }, carAlarm: { minCooldownSec: 999, maxCooldownSec: 999 }, recklessDriver: { minCooldownSec: 999, maxCooldownSec: 999 }, streetFight: { minCooldownSec: 999, maxCooldownSec: 999 }, npcPursuit: { minCooldownSec: 999, maxCooldownSec: 999 } });
    expect(dir.tick(10, 0)).toEqual([]); // half speed while standing still!
    expect(dir.tick(10, 0)).toEqual(['jaywalker']);

    expect(shouldDespawnFleeingPed(11, 25, false)).toBe(true);
    expect(shouldDespawnFleeingPed(11, 25, true)).toBe(false);
    expect(shouldDespawnAbandonedDriver(15, 0.2)).toBe(true);
    expect(shouldDespawnAbandonedDriver(15, 0.8)).toBe(false);

    const gang = createDriverPersonality('gang', makeRng(7));
    const old = createDriverPersonality('elderly', makeRng(7));
    expect(gang.aggression).toBeGreaterThan(old.aggression);
    expect(gang.speedScale).toBeGreaterThan(old.speedScale);
    expect(gang.radioGenres).toHaveLength(2);
  });

  it('C1, C2 & C4: Curbside district tables valid, slung weapon causes no unease, DMS bridge wires cleanly', () => {
    const rng = makeRng(99);
    for (const d of CURBSIDE_DISTRICTS) {
      expect(CURBSIDE_BRAVERY_BY_DISTRICT[d]).toBeTruthy();
      expect(CURBSIDE_SCENARIO_SCHEDULES[d].length).toBeGreaterThan(0);
      expect(rollBraveryFromMix(CURBSIDE_BRAVERY_BY_DISTRICT[d], rng)).toBeTruthy();
    }

    const bus = new ShockEventBus(3);
    bus.rebuildIndex([{ id: 1, x: 0, z: 5, yaw: Math.PI }]);
    expect(emitWeaponUnease(bus, 0, 0, 'holstered')).toBe(0);
    expect(emitWeaponUnease(bus, 0, 0, 'slung')).toBe(0);
    expect(emitWeaponUnease(bus, 0, 0, 'held')).toBe(1);

    const sent: { type: string; params: unknown }[] = [];
    const mockDms = { send: (type: string, params?: unknown) => { sent.push({ type, params }); return true; } };
    applyAttentionToDms(mockDms, { x: 1, y: 1.5, z: 3, activity: 'ragdoll', score: 25 });
    const per = notifyVehicleThreatToDms(mockDms, 0, 0, 0, { x: 0, y: 0.5, z: 12 }, { x: 0, y: 0, z: -15 });
    expect(per.seen).toBe(true);
    expect(sent.map((x) => x.type)).toEqual(['headLook', 'threat']);
  });
});

describe('a ripple down the street', () => {
  it('adds travel time to personal delay only when requested and keeps the emission distance', () => {
    for (const speed of [undefined, 0, -1, 4]) {
      const bus = new ShockEventBus(1, { honk: { delayMin: 0.25, delayMax: 0.25, propagationSpeed: speed } });
      const people = [1, 2].map((id) => ({ id, x: id * 4, z: 0, yaw: 0 }));
      bus.rebuildIndex(people);
      expect(bus.emit('honk', 0, 0)).toBe(2);
      people[0].x = 80;
      if (speed === 4) {
        expect(bus.tick(1)).toHaveLength(0);
        expect(bus.tick(0.25).map((p) => p.pedId)).toEqual([1]);
        expect(bus.tick(1).map((p) => p.pedId)).toEqual([2]);
      } else expect(bus.tick(0.25)).toHaveLength(2);
    }
  });
  it('a disabled decision can never fire, even when the first random sample is zero', () => {
    const bus = new ShockEventBus();
    bus.rebuildIndex([{ id: 1, x: 1, z: 1, yaw: 0 }]);
    bus.emit('honk', 0, 0);
    expect(evaluateDecisionRules(bus.tick(2)[0], 'calm', false, {
      honk: [{ maxDist: 2, chance: 0, chain: [{ kind: 'stare', duration: 2 }] }],
    }, () => 0)[0].kind).toBe('ignore');
  });
});
