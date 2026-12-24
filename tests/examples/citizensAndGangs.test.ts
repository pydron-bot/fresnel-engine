import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoadGraph, SidewalkCrowdSim } from '../../src/kits/urban';
import { PLACES } from '../../examples/curbside-city/places';
import { CURBSIDE_CROWD_PROFILE } from '../../examples/curbside-city/crowdProfile';
import {
  BARK_CUES,
  BarkSystem,
  CURBSIDE_TALK_CHOICES,
  CitizenMemory,
  CitizenRoster,
  F_ROBBED,
  F_TIPPED,
  GangDirector,
  HI_VIS_HEX,
  MAX_BUBBLES,
  MEMORY_DELTA,
  SCRUBS_HEX,
  SHOP_TRADES,
  TownNews,
  evaluateTalkChoice,
  findCitizenAcquaintance,
  gangStandingOf,
} from '../../examples/curbside-city/citizensAndGangs';

describe('Phase 4 (v4.8.0): ~3,000 Named Citizens, 37 Bark Cues, 7-Choice Talk-To & Street Gangs', () => {
  const sampleLots = Array.from({ length: 120 }, (_, i) => ({
    x: (i % 12) * 32 - 160,
    z: Math.floor(i / 12) * 32 - 160,
    w: 16,
    d: 18,
    h: 9 + (i % 5) * 4,
    style: i % 5 === 0 ? 'downtown' : i % 4 === 0 ? 'industrial' : i % 3 === 0 ? 'arts' : 'residential',
  }));

  it('deterministically builds ~3,000 named citizens across 39 shop trades, hotels & civic stations', () => {
    expect(SHOP_TRADES.length).toBe(39);
    const roster = new CitizenRoster(
      1337,
      sampleLots,
      { police: { x: 20, z: 20 }, fire: { x: -40, z: 20 }, hospital: { x: 60, z: -30 }, sprays: [{ x: 0, z: 0 }] },
      () => 'NEON MILE',
    );
    expect(roster.people.length).toBeGreaterThan(2800);
    expect(roster.people.length).toBeLessThan(3600);
    expect(roster.people.some((p) => p.role === 'tourist')).toBe(true);
    expect(roster.people.some((p) => p.uniformHex === SCRUBS_HEX)).toBe(true);
    expect(roster.people.some((p) => p.uniformHex === HI_VIS_HEX)).toBe(true);
  });

  it('supports all 37 bark cues, TownNews gossip, CitizenMemory circle spread & 7-choice Talk-To', () => {
    expect(BARK_CUES.length).toBe(37);
    expect(CURBSIDE_TALK_CHOICES.length).toBe(7);

    const roster = new CitizenRoster(1337, sampleLots, { hospital: { x: 0, z: 0 } }, () => 'GLASS HEIGHTS');
    const memory = new CitizenMemory(roster);
    const news = new TownNews(() => 'GLASS HEIGHTS');
    const barks = new BarkSystem(roster, news, PLACES.city.life.barks);

    news.note('blast', 10, 20);
    const gossip = news.tell(() => 0.2, 80);
    expect(gossip).toContain('Glass Heights');

    // Enforces MAX_BUBBLES = 3
    for (let i = 0; i < 6; i++) {
      barks.say(i, i, 'hello', 14.0, () => 0.3, true);
    }
    expect(barks.bubbles.length).toBe(MAX_BUBBLES);

    // Social circle spread on tip & robbery + acquaintance lookup
    const target = roster.people.find((p) => p.job >= 0) ?? roster.people[0];
    const acq = findCitizenAcquaintance(roster, target, () => 0.1);
    expect(acq).not.toBeNull();

    const tipRes = evaluateTalkChoice('tip', target, roster, memory, news, 14.0, 100, () => 0.2);
    expect(tipRes.cashDelta).toBe(-20);
    expect(memory.hasFlag(target.id, F_TIPPED)).toBe(true);
    expect(memory.attitudeOf(target.id, 14.0)).toBeGreaterThanOrEqual(MEMORY_DELTA.tip);

    // Nervous citizen complies with mugging ('threaten')
    const nervous = roster.people.find((p) => p.temper === 'nervous')!;
    const mugRes = evaluateTalkChoice('threaten', nervous, roster, memory, news, 14.0, 100, () => 0.1);
    expect(mugRes.cashDelta).toBeGreaterThan(0);
    expect(memory.hasFlag(nervous.id, F_ROBBED)).toBe(true);
  });

  it('makes few passing remarks, none of them twice in five minutes, and none aloud', () => {
    for (const map of ['city', 'lowkey', 'northridge', 'testlake'] as const) {
      const roster = new CitizenRoster(1337, sampleLots, { hospital: { x: 0, z: 0 } }, () => 'GLASS HEIGHTS');
      const barks = new BarkSystem(roster, new TownNews(() => 'x'), PLACES[map].life.barks);
      let seed = 9;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const said: string[] = [];
      for (let t = 0; t < 300; t += 0.48) {
        barks.step(0.48);
        for (let k = 0; k < 12; k++) {
          const id = Math.floor(rand() * roster.people.length);
          const b = barks.say(id, id, rand() < 0.25 ? 'hello' : 'smalltalk', 13, rand);
          if (!b) continue;
          said.push(b.text);
          expect(b.aloud).toBe(false);
        }
      }
      expect(said.length).toBeGreaterThan(12);
      expect(said.length).toBeLessThanOrEqual(31);
      expect(new Set(said).size).toBe(said.length);
      if (map !== 'city') expect(said.join()).not.toMatch(/Mayor|Cobble Row|Neon Mile|Doreen/);
    }
  });

  it('says a reaction aloud, but the same words only once a minute', () => {
    const roster = new CitizenRoster(1337, sampleLots, { hospital: { x: 0, z: 0 } }, () => 'GLASS HEIGHTS');
    const barks = new BarkSystem(roster, new TownNews(() => 'x'), PLACES.lowkey.life.barks);
    const last = new Map<string, number>();
    for (let t = 0, id = 0; t < 240; t += 6, id++) {
      barks.step(6);
      const b = barks.say(id, id, 'nearMiss', 13, () => 0.4, true);
      if (!b?.aloud) continue;
      expect(t - (last.get(b.text) ?? -999)).toBeGreaterThanOrEqual(60);
      last.set(b.text, t);
    }
    expect(last.size).toBeGreaterThan(0);
  });

  it('materialises VIPERS gang hangout crews, tracks respect (-100..+100), and cuts boombox on gunfire/trouble', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 48 });
    const crowd = new SidewalkCrowdSim(graph, 16, { seed: 7, profile: CURBSIDE_CROWD_PROFILE });
    const gangs = new GangDirector(
      scene,
      [{
        id: 'vipers',
        name: 'VIPERS',
        turf: 'arts',
        shirt: '#8dff2e',
        pants: '#16161c',
        bodies: ['ped_slim', 'ped_stocky', 'ped_coat'],
        hangouts: [{ x: 10, z: 10, crew: [[8, 10], [10, 10], [12, 10]] }],
      }],
      undefined,
      () => 0,
    );

    // Calm approach within 70m -> materialises 3 VIPERS & turns boombox ON
    gangs.step(0.1, 1.0, 14, 14, false, crowd, () => {}, () => {});
    expect(gangs.hangouts[0].boomboxOn).toBe(true);
    expect(crowd.pedestrians.filter((p) => p.gangId === 'vipers').length).toBe(3);

    // Gunfire near hangout -> cuts boombox immediately!
    const cutStep = gangs.step(0.1, 1.1, 14, 14, true, crowd, () => {}, () => {});
    expect(cutStep.cutHangout).toBeDefined();
    expect(gangs.hangouts[0].boomboxOn).toBe(false);

    // Knocking out 3 members drops respect below HOSTILE_BELOW (-25)
    gangs.onMemberHurtByPlayer('vipers', 10, 10, true, crowd, 14, 14);
    gangs.onMemberHurtByPlayer('vipers', 10, 10, true, crowd, 14, 14);
    const r3 = gangs.onMemberHurtByPlayer('vipers', 10, 10, true, crowd, 14, 14);
    expect(r3.respect).toBe(-30);
    expect(gangStandingOf(r3.respect)).toBe('hostile');
  });
});
