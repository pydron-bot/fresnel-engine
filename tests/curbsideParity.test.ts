import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { CollisionWorld, MapCityBuilder, type CityMapFile } from '../src/index';
import {
  ALL_PERKS,
  SHOP_ITEMS,
  STAMPS,
  ScoreKeeper,
  colourNameFromHex,
  computeCompletionPct,
  credForLife,
  generateExportList,
  levelFor,
} from '../examples/curbside-city/economy';
import { ALL_VEHICLE_ARCHETYPES, VEHICLE_ARCHETYPE_SPECS } from '../examples/curbside-city/vehicles';
import { CURBSIDE_STATIONS } from '../examples/curbside-city/radioAudio';
import { WantedDirector } from '../examples/curbside-city/police';
import { ChaosRunEngine, FrenzyEngine, MissionEngine, SideJobsEngine, type MapContent } from '../examples/curbside-city/missions';
import { CURBSIDE_MAPS, TownsfolkDirector } from '../examples/curbside-city/livingCity';

describe('Fresnel Engine v4.0.0 — Full 1:1 Curbside Parity (All 4 Maps, 25 Vehicles, 31 Jobs, Audio & Police)', () => {
  it('loads all 4 Curbside maps (city, lowkey, northridge, testlake) into MapCityBuilder cleanly', () => {
    let totalJobs = 0;
    let totalFrenzies = 0;
    let totalPackages = 0;

    for (const mapId of ['city', 'lowkey', 'northridge', 'testlake'] as const) {
      const p = resolve(__dirname, `../examples/public/assets/curbside/maps/${mapId}.json`);
      const data = JSON.parse(readFileSync(p, 'utf8')) as CityMapFile & { content?: MapContent };
      const scene = new THREE.Scene();
      const collision = new CollisionWorld(24);
      const built = new MapCityBuilder(scene, data, collision);
      expect(built.graph.nodes.length).toBeGreaterThan(10);
      expect(CURBSIDE_MAPS[mapId].id).toBe(mapId);

      totalJobs += data.content?.jobs?.length ?? 0;
      totalFrenzies += data.content?.frenzies?.length ?? 0;
      totalPackages += data.content?.packages?.length ?? 0;
      built.dispose();
    }

    expect(totalJobs).toBe(31); // 25 City + 3 Low Key + 3 Northridge
    expect(totalFrenzies).toBe(15); // 8 City + 4 Low Key + 3 Northridge
    expect(totalPackages).toBe(61); // 40 City + 10 Low Key + 11 Northridge
  });

  it('supports all 25 vehicles, 7 radio stations (28 songs), 13 shop items, 8 perks & 100% completion', () => {
    expect(ALL_VEHICLE_ARCHETYPES).toHaveLength(25);
    for (const a of ALL_VEHICLE_ARCHETYPES) {
      expect(VEHICLE_ARCHETYPE_SPECS[a].maxSpeed).toBeGreaterThan(15);
      expect(VEHICLE_ARCHETYPE_SPECS[a].maxHp).toBeGreaterThan(40);
    }

    expect(CURBSIDE_STATIONS).toHaveLength(7);
    const totalSongs = CURBSIDE_STATIONS.reduce((acc, s) => acc + s.tracks.length, 0);
    expect(totalSongs).toBe(28);
    expect(SHOP_ITEMS).toHaveLength(13);
    expect(ALL_PERKS).toHaveLength(8);
    expect(STAMPS.length).toBeGreaterThanOrEqual(12);

    const sk = new ScoreKeeper();
    sk.add('STUNT', 500);
    sk.add('DRIFT', 300);
    expect(sk.chainMult).toBe(2);
    const banked = sk.step(5.0, 2, 2);
    expect(banked.bankedCash).toBeGreaterThan(40);

    const cred = credForLife({ points: 20000, seconds: 180, peakStars: 3, cash: 1000 });
    expect(cred).toBeGreaterThan(100);
    expect(levelFor(cred).level).toBeGreaterThanOrEqual(1);

    const exports = generateExportList(1);
    expect(exports).toHaveLength(8);
    expect(colourNameFromHex(0xc8342b)).toBe('RED');
    expect(computeCompletionPct({
      jobsPassed: 25, totalJobs: 25, frenziesPassed: 8, totalFrenzies: 8,
      packagesFound: 40, totalPackages: 40, racesWon: 6, totalRaces: 6,
      exportsDone: 8, taxiFares: 10, chaosMedal: true,
    })).toBe(100);
  });

  it('runs WantedDirector (witness, 3-star cap, search circle, fade), MissionEngine, Frenzy, ChaosRun & Townsfolk', () => {
    const wanted = new WantedDirector();
    // Civilian crime with no cop nearby starts witness countdown instead of instant star
    const r1 = wanted.reportCrime({
      x: 0, z: 0, deltaStars: 2, againstPolice: false, nearestCopDist: 120,
      reason: 'Hit & Run', district: 'Glass Heights', carLabel: 'RED SPORTS',
    });
    expect(r1.witnessStarted).toBe(true);
    expect(wanted.stars).toBe(0);

    // Witness completes 911 call after 3.3s
    const s1 = wanted.step(3.5, 5, 0, 120, false, 0, 'Glass Heights', 'RED SPORTS');
    expect(s1.witnessTriggered).toBe(true);
    expect(wanted.stars).toBeGreaterThanOrEqual(1);
    expect(wanted.searchCircle).not.toBeNull();

    // Attacking police escalates to 5★
    wanted.reportCrime({
      x: 0, z: 0, deltaStars: 5, againstPolice: true, nearestCopDist: 15,
      reason: 'Assaulting Officer', district: 'Glass Heights', carLabel: 'RED SPORTS',
    });
    expect(wanted.stars).toBe(5);

    // MissionEngine completes multi-step job cleanly
    const cityJson = JSON.parse(
      readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8'),
    ) as { content: MapContent };
    const me = new MissionEngine(cityJson.content);
    const job0 = me.nextJobForArc('main')!;
    me.startJob(job0);
    // Step 1: enter getaway -> Step 2: loseHeat
    me.update(1.0, 0, 0, true, 'sports', 2);
    const fin = me.update(2.0, 0, 0, true, 'sports', 0);
    expect(fin.completed?.job.id).toBe(job0.id);

    const fz = new FrenzyEngine();
    fz.start({ id: 'test-fz', x: 0, z: 0, goal: 'knockdown', target: 3, seconds: 30 });
    expect(fz.record('knockdown', 3).passed?.payout).toBe(1000);

    const cr = new ChaosRunEngine();
    cr.start();
    cr.addPoints(45000);
    expect(cr.step(130).finished?.medal).toBe('SILVER');

    const sj = new SideJobsEngine();
    sj.startTaxiFare(10, 0, 100);
    expect(sj.stepTaxi(1, 10, 0, 0).arrived?.pay).toBeGreaterThan(140);

    const tf = new TownsfolkDirector(1337, 50);
    expect(tf.getCitizen(3).name.length).toBeGreaterThan(3);
  });
});
