import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { CharacterActor, CollisionWorld, CrowdSystem, MapCityBuilder, TrafficSystem, type CityMapFile } from '../src/index';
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
import {
  CurbsideBustMeter,
  CurbsidePursuitAI,
  UNITS_BY_STARS,
  collideMultiCircleVehicles,
  resolveVehicleStaticWalls,
  screenStickToCarControls,
  stepCurbsidePedestrian,
  stepCurbsidePlayerVehicle,
  stepCurbsideVehicle,
  type PhysicsCarState,
} from '../examples/curbside-city/curbsidePhysics';
import { CurbsideCameraRig } from '../examples/curbside-city/curbsideCamera';
import { RoadGraph } from '../src/index';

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

  it('runs authentic Curbside multi-circle physics, PIT spin-outs, 4-mode Pursuit AI & BustMeter', () => {
    const mkCar = (x: number, z: number, heading: number, vx: number, vz: number, arch: 'sports' | 'police' | 'swat'): PhysicsCarState => ({
      x, z, vx, vz, heading, yawRate: 0, spin: 0, archetype: arch,
      maxSpeed: 34, accel: 18, brakeDecel: 26, steerRate: 2.7, latAccel: 18, health: 120,
    });

    // 1. Multi-circle rear-quarter lateral impact triggers genuine PIT spin-out on rolling target!
    const quarry = mkCar(0, 0, 0, 0, 14, 'sports'); // rolling forward +Z at 14 m/s (rear circle at z=-1.36)
    const cop = mkCar(1.75, -2.55, -0.45, -7.5, 13.5, 'police'); // front bumper slamming quarry's rear-right quarter
    const pitRes = collideMultiCircleVehicles(quarry, cop);
    expect(pitRes.collided).toBe(true);
    expect(pitRes.pitTriggeredOnA).toBe(true);
    expect(quarry.spin).toBeGreaterThanOrEqual(0.5);

    // Stepping quarry during PIT spin-out produces lateral slide & tail-swap rotation
    const prevHeading = quarry.heading;
    stepCurbsideVehicle(quarry, { throttle: 1, steer: 0, handbrake: false }, 0.03);
    expect(Math.abs(quarry.heading - prevHeading)).toBeGreaterThan(0.01);

    // 2. Heavy SWAT vehicle transfers greater impulse onto lighter Sports car (inverse-mass)
    const light = mkCar(0, 0, 0, 0, 0, 'sports');
    const heavy = mkCar(0, -4.0, 0, 0, 14, 'swat');
    const massRes = collideMultiCircleVehicles(light, heavy);
    expect(massRes.collided).toBe(true);
    expect(light.vz).toBeGreaterThan(heavy.vz);

    // 3. Multi-circle static wall collision keeps nose & tail out of walls with glancing alignment
    const cw = new CollisionWorld(16);
    cw.addBoxCenter('wall-1', 4, 0, 4, 20, 'building', 10);
    const scraper = mkCar(1.3, 0, 0.3, 4, 12, 'police');
    const wallHit = resolveVehicleStaticWalls(scraper, cw);
    expect(wallHit.hit).toBe(true);
    expect(scraper.x).toBeLessThan(1.3);

    // 4. 4-Mode Pursuit AI switches cleanly across route -> chase -> pit -> box & stuck reverse
    const graph = RoadGraph.createGrid({ blocksX: 3, blocksZ: 3, spacing: 64 });
    const ai = new CurbsidePursuitAI();
    const unit = mkCar(0, -100, 0, 0, 12, 'police');
    ai.step(unit, { x: 0, z: 0, vx: 0, vz: 0, heading: 0, inCar: true, seen: false }, 3, 0, 0.016, graph, []);
    expect(ai.mode).toBe('route');

    // Box mode when quarry is close & nearly stopped
    unit.x = 0; unit.z = -12;
    ai.step(unit, { x: 0, z: 0, vx: 0, vz: 0.5, heading: 0, inCar: true, seen: true }, 3, 0, 0.016, graph, []);
    expect(ai.mode).toBe('box');

    // PIT mode at 3★+ when alongside moving quarry
    unit.x = 2.6; unit.z = -1.5; unit.heading = 0;
    ai.step(unit, { x: 0, z: 0, vx: 0, vz: 14, heading: 0, inCar: true, seen: true }, 3, 0, 0.016, graph, []);
    expect(ai.mode).toBe('pit');

    // 5. Scaling police force & exact BustMeter (car boxed < 1.0 m/s for 2.0s; on-foot 1.3m for 1.0s)
    expect(UNITS_BY_STARS).toEqual([0, 2, 3, 4, 6, 7]);
    const bm = new CurbsideBustMeter();
    let busted = false;
    for (let i = 0; i < 45; i++) {
      if (bm.step({ dt: 0.05, stars: 2, inCar: true, playerSpeed: 0.2, stunned: false, copCarTouching: true, nearestOfficerDist: 10, slipperyRank: 0 })) {
        busted = true;
        break;
      }
    }
    expect(busted).toBe(true);
  });

  it('runs authentic Curbside player driving (burnout launch, handbrake drift, directional touch stick), on-foot & CurbsideCameraRig', () => {
    // 1. Burnout charge + launch boost + handbrake power-slide (`slide`)
    const car: PhysicsCarState = {
      x: 0, z: 0, vx: 0, vz: 0, heading: 0, yawRate: 0, spin: 0, archetype: 'sports',
      maxSpeed: 42, accel: 20, brakeDecel: 30, steerRate: 3, latAccel: 26, health: 100,
    };
    for (let i = 0; i < 30; i++) stepCurbsidePlayerVehicle(car, { throttle: 1, steer: 0, handbrake: true }, 0.02);
    expect(car.burnout).toBeGreaterThan(0.5);
    // Release handbrake on gas -> burnout launch activates!
    stepCurbsidePlayerVehicle(car, { throttle: 1, steer: 0, handbrake: false }, 0.02);
    expect(car.launchTime).toBeGreaterThan(0.5);
    // Accelerate then pull handbrake at speed -> drift `slide` engages!
    for (let i = 0; i < 40; i++) stepCurbsidePlayerVehicle(car, { throttle: 1, steer: 0, handbrake: false }, 0.02);
    stepCurbsidePlayerVehicle(car, { throttle: 1, steer: 1, handbrake: true }, 0.02);
    expect(car.slide).toBe(1);

    // 2. Directional screen-stick driving steers right toward +X when pushing stick right
    const dCtrl = screenStickToCarControls(Math.PI, 1, 0, 8); // facing north (-Z), pushing right (+X)
    expect(dCtrl.throttle).toBeGreaterThan(0.2);
    expect(dCtrl.steer).toBeGreaterThan(0.5);

    // 3. Screen-relative on-foot movement walks north (-Z) when pushing up (+Y)
    const ped = { x: 0, z: 0, vx: 0, vz: 0, heading: 0 };
    const pedSpd = stepCurbsidePedestrian(ped, 0, 1, true, 0.05);
    expect(pedSpd).toBeGreaterThan(1.0);
    expect(ped.z).toBeLessThan(0);

    // 4. CurbsideCameraRig leads ahead of moving car & climbs smoothly with speed + portrait FOV = 62°
    const cam = new THREE.PerspectiveCamera(45, 393 / 852, 0.5, 400);
    const rig = new CurbsideCameraRig(cam);
    rig.snapTo(0, 0, 26);
    for (let i = 0; i < 30; i++) rig.update(0.03, 0, -i * 0.6, 0, -20);
    expect(rig.currentHeight).toBeGreaterThan(32); // climbs with speed
    expect(rig.focusZ).toBeLessThan(-18); // leads ahead in -Z travel direction
    expect(cam.fov).toBeCloseTo(62, 0); // portrait mobile FOV
  });

  it('prevents cop orbit-circling, recycles traffic & crowd inside camera bubble, and allows 1P player movement', () => {
    // 1. Turning-circle orbit prevention: cop with close perpendicular target brakes/reverses instead of driving forward in donuts!
    const graph = RoadGraph.createGrid({ blocksX: 8, blocksZ: 8, spacing: 64 });
    const ai = new CurbsidePursuitAI();
    const cop: PhysicsCarState = {
      x: 0, z: 0, vx: 0, vz: 0.4, heading: 0, yawRate: 0, spin: 0, archetype: 'police',
      maxSpeed: 36, accel: 18, brakeDecel: 28, steerRate: 2.7, latAccel: 24, health: 130,
    };
    // Target is 5.5m directly to the right (+X, perpendicular 90° inside minimum turning circle)
    const ctrl = ai.step(cop, { x: 5.5, z: 0, vx: 0, vz: 6, heading: 0, inCar: true, seen: true }, 2, 0, 0.016, graph, []);
    expect(ctrl.throttle).toBeLessThan(0); // reverses/pivots instead of orbiting forward!

    // 2. TrafficSystem & CrowdSystem keep vehicles & pedestrians densely concentrated inside the camera bubble!
    const scene = new THREE.Scene();
    const traffic = new TrafficSystem(scene, graph, 24);
    const crowd = new CrowdSystem(scene, graph, 32);
    const playerPos = new THREE.Vector3(64, 0, -64);
    traffic.update(0.016, 1.0, playerPos, 0);
    crowd.update(0.016, 1.0, playerPos, 0);
    const nearbyCars = traffic.agents.filter((a) => Math.hypot(a.x - playerPos.x, a.z - playerPos.z) <= 132).length;
    const nearbyPeds = crowd.pedestrians.filter((p) => Math.hypot(p.x - playerPos.x, p.z - playerPos.z) <= 98).length;
    expect(nearbyCars).toBeGreaterThanOrEqual(20);
    expect(nearbyPeds).toBeGreaterThanOrEqual(28);
    crowd.triggerPanic(playerPos.x, playerPos.z, 90);
    expect(crowd.pedestrians.some((p) => (p.panicTimer ?? 0) > 0)).toBe(true);

    // 3. 1P view mode fix: CharacterActor still moves when `player.group.visible = false`!
    const actor = new CharacterActor(scene, () => 0, new THREE.Vector3(0, 0, 0));
    actor.group.visible = false;
    for (let i = 0; i < 15; i++) {
      actor.update(0.03, i * 0.03, { moveX: 0, moveY: 1, cameraYaw: 0, sprint: true, jump: false });
    }
    expect(actor.position.z).toBeLessThan(-0.8);
  });
});
