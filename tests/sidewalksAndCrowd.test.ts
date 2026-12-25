import { describe, expect, it } from 'vitest';
import {
  buildSidewalkNetwork,
  CityMood,
  crossingClear,
  SidewalkCrowdSim,
  PED_HP,
  RoadGraph,
  walkSignalSecondsLeft,
  type CrowdCombatEvent,
} from '../src/kits/urban/index';
import { TEST_DENSITY_PROFILE } from './fixtures/engineFixtures';

describe('Sidewalk/Crosswalk Graph, CityMood & Pedestrian Combat AI', () => {
  it('builds 1.5m-inset sidewalk polylines, rounded corners & signalized crosswalks from RoadGraph', () => {
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 64, roadWidth: 16 });
    const net = buildSidewalkNetwork(graph, { inset: 1.5 });
    expect(net.segments.length).toBe(24);
    expect(net.walks.length).toBe(48);
    expect(net.crossings.length).toBeGreaterThan(20);

    const c = net.crossings.find((cr) => cr.hasSignal)!;
    expect(c).toBeDefined();
    // Walk signal alternates cleanly across the signal cycle
    const t0 = walkSignalSecondsLeft(graph, c, 0.5);
    const tHalf = walkSignalSecondsLeft(graph, c, graph.signalCycleSec * 0.5 + 0.5);
    expect(Math.max(t0, tHalf)).toBeGreaterThan(4.0);
    expect(Math.min(t0, tHalf)).toBe(0);

    // Approaching car blocks crossingClear; clear road allows crossing
    expect(crossingClear(c, [], 0, 4.0)).toBe(true);
    const closingCar = {
      x: c.x + c.ox * 12,
      z: c.z + c.oz * 12,
      vx: -c.ox * 14,
      vz: -c.oz * 14,
    };
    expect(crossingClear(c, [closingCar], 0, 2.0)).toBe(false);
  });

  it('shifts CityMood crowd density from daytime districts into late-night nightlife districts & rain hurry', () => {
    const mood = new CityMood((x) => (x > 0 ? 'nightlife' : 'works'), 17, 0, TEST_DENSITY_PROFILE);
    mood.set(13, 0);
    const dayInd = mood.densityAt(-50, 0);
    const dayArts = mood.densityAt(50, 0);
    mood.set(23.5, 0);
    const nightInd = mood.densityAt(-50, 0);
    const nightArts = mood.densityAt(50, 0);
    expect(nightArts).toBeGreaterThan(dayArts);
    expect(nightInd).toBeLessThan(dayInd);

    mood.set(23.5, 1.0); // Heavy rain thins streets by ~45%
    expect(mood.densityAt(50, 0)).toBeLessThan(nightArts);
  });

  it('spreads the first people out when asked, and only then uses the dice for it', () => {
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 64, roadWidth: 16 });
    const nearest = (spread: boolean) => {
      const p = new SidewalkCrowdSim(graph, 60, { seed: 2026, spread }).pedestrians;
      return Math.min(...p.flatMap((a, i) => p.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.z - b.z))));
    };
    expect(nearest(true)).toBeGreaterThan(2);
    expect(nearest(false)).toBeLessThan(2);
  });

  it('simulates fighter punches, armed civilian shooting + weapon drops, car-dodge leaps, and 100 HP knockdowns', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64, roadWidth: 16 });
    const sim = new SidewalkCrowdSim(graph, 24, { seed: 2026 });
    sim.seedAround(0, 0);
    expect(sim.pedestrians.length).toBe(24);
    expect(sim.pedestrians[0].hp).toBe(PED_HP);

    // 1. Provoke a fighter pedestrian -> chases and throws punches at on-foot player!
    const fighter = sim.pedestrians[0];
    fighter.temper = 'fighter';
    fighter.x = 1.1;
    fighter.z = 0;
    sim.provoke(fighter, 0, 0);
    expect(fighter.mode).toBe('fight');
    const punchEvents = sim.update(0.05, 1.0, 15, 0, { x: 0, z: 0, inCar: false, alive: true }, [], null);
    expect(punchEvents.some((e) => e.kind === 'punch' && e.ped === fighter)).toBe(true);

    // 2. Provoke an armed pedestrian -> draws pistol & shoots, then drops weapon loot when KO'd!
    const shooter = sim.pedestrians[1];
    shooter.temper = 'armed';
    shooter.x = 8.0;
    shooter.z = 0;
    sim.provoke(shooter, 0, 0);
    expect(shooter.mode).toBe('shoot');
    // Step past initial 0.55s draw beat
    let shotFired = false;
    for (let s = 0; s < 16; s++) {
      const evs = sim.update(0.05, 2.0 + s * 0.05, 15, 0, { x: 0, z: 0, inCar: false, alive: true }, [], null);
      if (evs.some((e) => e.kind === 'shoot' && e.ped === shooter)) shotFired = true;
    }
    expect(shotFired).toBe(true);

    const dropEvents: CrowdCombatEvent[] = [];
    const hurtRes = sim.hurtPed(shooter, 120, 0, 0, 4.0, dropEvents);
    expect(hurtRes).toBe('ko');
    expect(shooter.mode).toBe('down');
    expect(shooter.ko).toBe(true);
    expect(dropEvents.some((e) => e.kind === 'weaponDrop')).toBe(true);

    // 3. Speeding car approaching calm pedestrian -> leaps sideways (`dodge`)!
    const walker = sim.pedestrians[2];
    walker.mode = 'walk';
    walker.x = 0.8;
    walker.z = 10.0;
    sim.update(
      0.05,
      4.0,
      15,
      0,
      { x: 50, z: 50, inCar: false, alive: true },
      [{ x: 0, z: 0, vx: 0, vz: 14.0, halfWidth: 1.0, halfLength: 2.2 }],
      null,
    );
    expect(walker.mode).toBe('flee');
  });
});
