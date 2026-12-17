/**
 * Engine data-injection mechanisms with neutral defaults / neutral fixtures (no demo game content).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  MusicDirector,
  SeededRandom,
} from '../src/index';
import {
  CityMood,
  DEFAULT_CROWD_PROFILE,
  DEFAULT_TRAFFIC_PROFILE,
  RoadGraph,
  SidewalkCrowdSim,
  TrafficSystem,
  WildlifeHerdSystem,
  densityForDistrict,
  rollDriverTrait,
  rollPedTemper,
  rollRageOutcome,
  trafficPaintHex,
  type CrowdCombatEvent,
  type CrowdProfile,
} from '../src/kits/urban/index';
import { TEST_DENSITY_PROFILE, TEST_SPECIES, TEST_TRAFFIC_PROFILE } from './fixtures/engineFixtures';

describe('TrafficProfile injection', () => {
  it('defaults to one neutral `car` archetype driven by `normal` drivers in street paints', () => {
    const t = new TrafficSystem(new THREE.Scene(), RoadGraph.createGrid({ cols: 3, rows: 3 }), 10, () => 0, { parkedCount: 3, seed: 5 });
    expect(t.profile).toBe(DEFAULT_TRAFFIC_PROFILE);
    for (const a of t.agents) {
      expect(a.archetype).toBe('car');
      expect(a.trait).toBe('normal');
      expect(a.isPolice || a.emergency).toBe(false);
      expect(DEFAULT_TRAFFIC_PROFILE.streetPaints).toContain(a.paintHex);
    }
    expect(rollDriverTrait(0.99)).toBe('normal');
    t.dispose();
  });

  it('applies archetype flags, liveries, emergency shares and trait tunings from the profile', () => {
    const rng = new SeededRandom(3);
    const t = new TrafficSystem(new THREE.Scene(), RoadGraph.createGrid({ cols: 4, rows: 4 }), 40, () => 0, {
      profile: TEST_TRAFFIC_PROFILE,
      rng: () => rng.next(),
    });
    for (const a of t.agents) {
      expect(a.isPolice).toBe(a.archetype === 'patrol');
      if (a.archetype === 'patrol') expect(a.paintHex).toBe(0xf2f2f2);
      if (a.emergency) {
        expect(a.archetype).toBe('medic');
        expect(a.maxSpeed).toBe(TEST_TRAFFIC_PROFILE.emergencySpeed);
      }
      if (a.isPolice || a.emergency) expect(a.trait).toBe('normal');
    }
    expect(t.traitTune('speeder').overtakes).toBe(true);
    expect(t.traitTune('no-such-trait')).toBe(TEST_TRAFFIC_PROFILE.driverTraits.normal);
    expect(trafficPaintHex('patrol', () => 0.5, TEST_TRAFFIC_PROFILE)).toBe(0xf2f2f2);
    expect(rollDriverTrait(0.75, TEST_TRAFFIC_PROFILE)).toBe('speeder');
    expect(rollRageOutcome('hothead', 0.1, TEST_TRAFFIC_PROFILE)).toBe('chase');
    expect(rollRageOutcome('hothead', 0.5, TEST_TRAFFIC_PROFILE)).toBe('blows');
    expect(rollRageOutcome('unknown', 0.0, TEST_TRAFFIC_PROFILE)).toBe('argue');
    t.dispose();
  });
});

describe('CrowdProfile injection', () => {
  it('neutral default: one district, everyone calm', () => {
    expect(rollPedTemper(() => 0)).toBe('calm');
    const mood = new CityMood();
    mood.set(13, 0);
    expect(mood.densityAt(10, 10)).toBeCloseTo(1.0, 5);
    expect(densityForDistrict('anything', 13, 0)).toBeCloseTo(1.0, 5);
    const sim = new SidewalkCrowdSim(RoadGraph.createGrid({ cols: 3, rows: 3 }), 30, { seed: 9 });
    expect(sim.profile).toBe(DEFAULT_CROWD_PROFILE);
    expect(sim.pedestrians.every((p) => p.temper === 'calm')).toBe(true);
  });

  it('uses the injected densities, nightlife, temper odds and loot table', () => {
    const profile: CrowdProfile = {
      ...TEST_DENSITY_PROFILE,
      temper: { armedBelow: 1, fighterBelow: 1 },
      loot: { armedWeapon: 'sidearm', gangWeapon: 'carbine', cashMin: 5, cashSpread: 1 },
    };
    const mood = new CityMood((x) => (x > 0 ? 'nightlife' : 'works'), 23, 0, profile);
    expect(mood.nightlifeAt(5, 0)).toBeCloseTo(1, 5);
    expect(mood.nightlifeAt(-5, 0)).toBe(0);
    expect(densityForDistrict('unknown', 12, 0, profile)).toBe(densityForDistrict('nightlife', 12, 0, profile));

    const sim = new SidewalkCrowdSim(RoadGraph.createGrid({ cols: 3, rows: 3 }), 8, { seed: 2, profile });
    expect(sim.pedestrians.every((p) => p.temper === 'armed')).toBe(true);
    const events: CrowdCombatEvent[] = [];
    sim.hurtPed(sim.pedestrians[0], 500, 0, 0, 0, events);
    sim.pedestrians[1].gangId = 'crew';
    sim.hurtPed(sim.pedestrians[1], 500, 0, 0, 0, events);
    const drops = events.flatMap((e) => (e.kind === 'weaponDrop' ? [[e.weapon, e.cash]] : []));
    expect(drops).toEqual([['sidearm', 5], ['carbine', 5]]);
  });
});

describe('WildlifeHerdSystem species injection', () => {
  it('spawns one herd per species with the species physique & behaviour flags', () => {
    const g = RoadGraph.createGrid({ cols: 2, rows: 2 });
    const wild = new WildlifeHerdSystem(new THREE.Scene(), g, true, { species: TEST_SPECIES });
    expect(wild.animals.length).toBe(6);
    expect(wild.animals.filter((a) => a.kind === 'grazer').length).toBe(4);
    const fliers = wild.animals.filter((a) => a.kind === 'flier');
    expect(fliers.every((a) => a.mode === 'perch' && a.y === 1.4 && a.mass === 0.02)).toBe(true);
    wild.dispose();
    const none = new WildlifeHerdSystem(new THREE.Scene(), g, true);
    expect(none.animals.length).toBe(0);
    none.update(0.016, 12, 0, { x: 0, z: 0, yaw: 0, speed: 0, inCar: false }, () => 0);
    none.dispose();
  });
});

describe('MusicDirector', () => {
  it('needs no built-in presets', () => {
    const dir = new MusicDirector();
    expect(dir.allMoods).toEqual([]);
    expect(dir.activeMoodId).toBeNull();
  });
});
