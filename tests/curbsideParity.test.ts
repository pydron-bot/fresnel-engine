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
import {
  CurbsidePoliceForce,
  HELI_FROM,
  HELI_SPEED,
  POLICE_PAINT_HEX,
  SEARCH_RADII,
  SWAT_PAINT_HEX,
  WantedDirector,
  findRoadblockSite,
  hasPoliceLineOfSight,
} from '../examples/curbside-city/police';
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
    // Regression check for v4.4.1 "phantom cars": all dynamic streaming TrafficSystem & CrowdSystem InstancedMeshes MUST disable stale initial-sphere frustum culling!
    scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        expect(obj.frustumCulled).toBe(false);
      }
    });
    const fakeGeos = new Map<string, THREE.BufferGeometry>([['sedan', new THREE.BoxGeometry(1.8, 0.7, 4.2)]]);
    traffic.attachVehicleArchetypes(fakeGeos, null);
    scene.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh && obj.visible) {
        expect(obj.frustumCulled).toBe(false);
      }
    });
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

  it('enforces 1:1 Curbside Police Livery (#f2f2f2), 5s Allowances, Building LOS (u.direct), Parked Crew/Surrender, 3★+ Roadblocks & 5★ Helicopter', () => {
    // 1. Crisp white police paint (#f2f2f2) for patrol/SUV/bike & dark #1b1f27 for SWAT
    expect(POLICE_PAINT_HEX).toBe(0xf2f2f2);
    expect(SWAT_PAINT_HEX).toBe(0x1b1f27);
    expect(VEHICLE_ARCHETYPE_SPECS.police.defaultHex).toBe(0xf2f2f2);
    expect(VEHICLE_ARCHETYPE_SPECS.police_suv.defaultHex).toBe(0xf2f2f2);
    expect(VEHICLE_ARCHETYPE_SPECS.cop_bike.defaultHex).toBe(0xf2f2f2);
    expect(VEHICLE_ARCHETYPE_SPECS.swat.defaultHex).toBe(0x1b1f27);
    expect(SEARCH_RADII).toEqual([0, 70, 90, 110, 140, 170]);

    // 2. 5-second gunfire Allowance cap (20 SMG shots in 1s add at most +0.50 heat) & 3.999 Civilian Cap
    const wd = new WantedDirector();
    for (let i = 0; i < 20; i++) {
      wd.commitCrime({ crime: 'gunfire', x: 0, z: 0, nearestCopDist: 10, district: 'Downtown', carLabel: 'RED SPORTS' });
    }
    expect(wd.heat).toBeCloseTo(0.5, 2);
    expect(wd.stars).toBe(0);
    for (let i = 0; i < 12; i++) {
      wd.commitCrime({ crime: 'explosion', x: 0, z: 0, nearestCopDist: 10, district: 'Downtown', carLabel: 'RED SPORTS' });
    }
    expect(wd.stars).toBe(3); // Civilian crimes NEVER unlock 4★ or 5★!
    wd.commitCrime({ crime: 'copCarWrecked', x: 0, z: 0, nearestCopDist: 10, district: 'Downtown', carLabel: 'RED SPORTS' });
    expect(wd.stars).toBe(4); // Attacking police unlocks 4★–5★!

    // 3. RESPONSE_GRACE (8s) + star-by-star Search Circle evasion (resets on re-entry!)
    wd.setHeatDirect(2, 0, 0);
    expect(wd.tracked).toBe(true);
    // Once seen once, grace clears; then going unseen outside 90m circle evades 2★ -> 1★ (NOT straight to 0★!)
    wd.step(0.1, 0, 0, true, false, 0, 'Downtown', 'RED SPORTS');
    expect(wd.tracked).toBe(false);
    // Inside 90m circle: evadeTimer stays 0
    wd.step(5.0, 40, 0, false, false, 0, 'Downtown', 'RED SPORTS');
    expect(wd.evadeTimer).toBe(0);
    // Outside 90m circle for 12.5s (`6 + 3*2 = 12s`): drops 1 star from 2★ -> 1★!
    const ev = wd.step(12.5, 130, 0, false, false, 0, 'Downtown', 'RED SPORTS');
    expect(ev.starDropped).toBe(true);
    expect(wd.stars).toBe(1);

    // 4. Per-car Building Line-of-Sight (`u.direct`): solid building blocks direct chase -> cruiser stays in lane `route`!
    const graph = RoadGraph.createGrid({ cols: 9, rows: 9, spacing: 64 });
    const cw = new CollisionWorld(24);
    cw.addBoxCenter('block-bldg', 32, 0, 40, 40, 'building', 18);
    const noSmoke = { inCloud: () => false, blocksSight: () => false };
    expect(hasPoliceLineOfSight(cw, noSmoke, 0, 0, 64, 0)).toBe(false); // blocked by building at x=32!
    expect(hasPoliceLineOfSight(cw, noSmoke, 0, -32, 64, -32)).toBe(true); // clear down street z=-32!

    const force = new CurbsidePoliceForce(10, 14);
    // Place one active cruiser on parallel street across `block-bldg` (`x=0, z=0`) while suspect is at `(64, 0)` (seen by another unit)
    const s0 = force.slots[0];
    s0.inDuty = true;
    s0.role = 'pursuit';
    s0.aboard = 2;
    s0.phys.x = 0; s0.phys.z = 0; s0.phys.vx = 0; s0.phys.vz = 12;
    s0.sightTimer = 0;
    const s1 = force.slots[1];
    s1.inDuty = true;
    s1.role = 'pursuit';
    s1.aboard = 2;
    s1.phys.x = 64; s1.phys.z = -18;
    s1.sightTimer = 0;

    force.step({
      dt: 0.05, simTime: 1, stars: 3, tracked: true,
      suspectX: 64, suspectZ: 0, suspectVx: 0, suspectVz: 0, suspectHeading: 0,
      suspectInCar: true, suspectArmed: true, suspectStunned: false,
      viewRect: null, graph, collision: cw, smoke: noSmoke, otherCars: [],
    });
    expect(force.seen).toBe(true); // s1 sees suspect over radio
    expect(s0.direct).toBe(false); // building blocks s0!
    force.driveSlot(s0, 3, 0.05, graph, []);
    expect(s0.ai.mode).toBe('route'); // s0 follows road lanes instead of ramming the building!

    // 5. Crew deployment parks the cruiser (`PARKED`) + Unarmed Surrender holds fire at 3★+!
    s1.phys.x = 64; s1.phys.z = -8; s1.phys.vx = 0; s1.phys.vz = 0;
    const stepDeploy = force.step({
      dt: 0.05, simTime: 2, stars: 3, tracked: false,
      suspectX: 64, suspectZ: 0, suspectVx: 0, suspectVz: 0, suspectHeading: 0,
      suspectInCar: false, suspectArmed: false, suspectStunned: false, // unarmed & standing still = surrendering!
      viewRect: null, graph, collision: cw, smoke: noSmoke, otherCars: [],
    });
    expect(s1.officerIds.length).toBe(2);
    // Cruiser with officers out on foot MUST park (`throttle === 0, handbrake === true`)!
    const parkedCtrl = force.driveSlot(s1, 3, 0.05, graph, []);
    expect(parkedCtrl.throttle).toBe(0);
    expect(parkedCtrl.handbrake).toBe(true);
    // Unarmed stationary surrender: officers hold fire even at 3★!
    expect(stepDeploy.shots.length).toBe(0);

    // 6. Physical 3★+ Roadblock site finder (`120–170m` ahead off-screen) & 5★-only Helicopter (`HELI_FROM = 5`, `27 m/s`)
    expect(HELI_FROM).toBe(5);
    expect(HELI_SPEED).toBe(27);
    expect(force.heli.active).toBe(false); // NOT active at 3★!
    const rbSite = findRoadblockSite(graph, -128, -128, 16, 0, { minX: -160, maxX: -90, minZ: -160, maxZ: -96 });
    expect(rbSite).not.toBeNull();
    expect(rbSite!.x - (-128)).toBeGreaterThanOrEqual(110);

    // Escalate to 5★ -> Helicopter activates!
    force.step({
      dt: 0.05, simTime: 3, stars: 5, tracked: true,
      suspectX: 64, suspectZ: 0, suspectVx: 0, suspectVz: 0, suspectHeading: 0,
      suspectInCar: true, suspectArmed: true, suspectStunned: false,
      viewRect: null, graph, collision: cw, smoke: noSmoke, otherCars: [],
    });
    expect(force.heli.active).toBe(true);
  });
});
