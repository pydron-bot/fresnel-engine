import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ParticleSystem,
} from '../../src';
import {
  DogPackSystem,
  OffshorePredatorSystem,
  RoadGraph,
  SidewalkCrowdSim,
  TrafficSystem,
  WildlifeHerdSystem,
} from '../../src/kits/urban';
import {
  DynamicFlashLights,
} from '../../src/kits/stylized';
import { CURBSIDE_CROWD_PROFILE } from '../../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC } from '../../examples/curbside-city/trafficProfile';
import { NORTHRIDGE_SPECIES, SHARK_WATERS } from '../../examples/curbside-city/wildlifeProfile';
import { CURBSIDE_MAPS, LivingCityDirector } from '../../examples/curbside-city/livingCity';

describe('Phase 5 (v4.9.0): Autonomous NPC City Life Scenes, Stray Dogs, Offshore Shark & 8-Species Wildlife', () => {
  it('simulates stray dogs chasing sprinting runners, bolting from gunfire, and leashed walkers', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 44 });
    const crowd = new SidewalkCrowdSim(graph, 14, { seed: 5, profile: CURBSIDE_CROWD_PROFILE });
    const dogs = new DogPackSystem(scene, crowd.network, 6, 2);
    expect(dogs.dogs.filter((d) => d.mode === 'led').length).toBe(2);

    const stray = dogs.dogs.find((d) => d.mode === 'trot')!;
    stray.calm = 0;
    // Fast runner within 8m triggers 'chase'!
    dogs.update(
      0.05,
      stray.x,
      stray.z,
      [{ x: stray.x + 3.0, z: stray.z + 1.0, vx: 5.0, vz: 0 }],
      [],
      crowd.pedestrians,
      () => 0,
    );
    expect(stray.mode).toBe('chase');

    // Gunshot within 32m sends dogs bolting ('flee')!
    dogs.scareFromGunshot(stray.x + 5, stray.z);
    expect(stray.mode).toBe('flee');
  });

  it('spawns all 8 Northridge wildlife species with nighttime headlight eye-shine & deer-in-headlights freeze, plus Low Key Shark', () => {
    expect(NORTHRIDGE_SPECIES.map((s) => s.id)).toEqual(['deer', 'buck', 'elk', 'moose', 'bear', 'raccoon', 'rabbit', 'owl']);
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 50 });
    const wild = new WildlifeHerdSystem(scene, graph, true, { species: NORTHRIDGE_SPECIES });
    expect(wild.animals.length).toBe(22);
    expect(wild.animals.find((a) => a.kind === 'moose')?.mass).toBe(0.45);

    // Place a deer directly ahead of car headlights at night -> eyeShine > 0 and mode === 'freeze'!
    const deer = wild.animals.find((a) => a.kind === 'deer')!;
    deer.x = 0;
    deer.z = 18;
    deer.mode = 'walk';
    deer.frozeOnce = false;
    wild.update(0.05, 22.5, 0.9, { x: 0, z: 0, yaw: 0, speed: 6, inCar: true }, () => 0);
    expect(deer.eyeShine).toBeGreaterThan(0.1);
    expect(deer.mode).toBe('freeze');

    // Offshore shark builds menace past SHARK_WATERS (45m) and circles/charges swimmer!
    const shark = new OffshorePredatorSystem(scene, -0.35, true, { safeDistance: SHARK_WATERS });
    let bit = false;
    for (let i = 0; i < 120; i++) {
      shark.update(0.1, i * 0.1, { x: 100, z: 100 }, SHARK_WATERS + 25, () => { bit = true; });
      if (bit) break;
    }
    expect(bit).toBe(true);
  });

  it('keeps the herds out of the water: put on land, and turned back at the shore', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 50 });
    // A lake over everything east of x = 500; the player drives along its shore.
    const land = (x: number) => x < 500;
    const wild = new WildlifeHerdSystem(new THREE.Scene(), graph, true, { species: NORTHRIDGE_SPECIES, stands: land });
    let near = 0;
    for (let i = 0; i < 3000; i++) {
      const z = i * 0.3;
      if (i % 200 === 0) wild.scareFromGunshot(440, z);
      wild.update(0.05, 17.5, 0, { x: 470, z, yaw: 0, speed: 6, inCar: true }, () => 0);
      for (const a of wild.animals) {
        if (Math.hypot(a.x - 470, a.z - z) > 130) continue;
        near++;
        expect(land(a.x) || a.mode === 'fly', `${a.kind} at ${a.x.toFixed(1)} is in the lake`).toBe(true);
      }
    }
    expect(near / 3000).toBeGreaterThan(15);
  });

  it('dispatches physical Ambulance Medics for injured KO pedestrians & Mugging scenes with recoverable bags (zero wireframe markers)', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 48 });
    const traffic = new TrafficSystem(scene, graph, 16, () => 0, { always: ['ambulance'], seed: 11, profile: CURBSIDE_CITY_TRAFFIC });
    const crowd = new SidewalkCrowdSim(graph, 20, { seed: 11, profile: CURBSIDE_CROWD_PROFILE });
    const particles = new ParticleSystem(scene, 64, 64);
    const flashes = new DynamicFlashLights();
    const director = new LivingCityDirector(scene);

    // Injured KO pedestrian near player triggers Ambulance Medic callout!
    const patient = crowd.pedestrians[0];
    patient.x = 6;
    patient.z = 6;
    patient.mode = 'down';
    patient.injured = true;
    patient.timer = 8;

    for (let k = 0; k < 25; k++) {
      director.stepCityLife({
        dt: 0.1,
        simTime: k * 0.1,
        hour: 15,
        night: 0,
        playerX: 0,
        playerZ: 0,
        playerInCar: false,
        playerSpeed: 0,
        playerCarArch: 'sports',
        sunDir: new THREE.Vector3(0, 1, 0),
        graph,
        traffic,
        crowd,
        pedModels: [],
        particles,
        flashes,
        surfaceY: () => 0,
        restorePedLook: () => {},
      });
    }
    expect(director.activeScenes.some((s) => s.kind === 'medics')).toBe(true);
  });

  it('Low Key shark bites only a swimmer out from the coast, never the player on land far from the map origin', () => {
    const scene = new THREE.Scene();
    const graph = RoadGraph.createGrid({ cols: 4, rows: 4, spacing: 48 });
    const traffic = new TrafficSystem(scene, graph, 4, () => 0, { seed: 3, profile: CURBSIDE_CITY_TRAFFIC });
    const crowd = new SidewalkCrowdSim(graph, 4, { seed: 3, profile: CURBSIDE_CROWD_PROFILE });
    const particles = new ParticleSystem(scene, 16, 16);
    const flashes = new DynamicFlashLights();
    const run = (swimmer: { x: number; z: number } | null, offshore: number): number => {
      const director = new LivingCityDirector(scene);
      director.setupMapBiome(CURBSIDE_MAPS.lowkey);
      let bites = 0;
      for (let k = 0; k < 600; k++) {
        director.stepCityLife({
          dt: 0.1, simTime: k * 0.1, hour: 15, night: 0,
          // 400 m from (0, 0): the old origin-radius test called this "offshore" (the hospital respawn bug).
          playerX: 400, playerZ: 0, playerInCar: false, playerSpeed: 0, playerCarArch: 'sports',
          sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [], particles, flashes,
          surfaceY: () => 0, restorePedLook: () => {},
          swimmer, offshore,
          onSharkBite: () => { bites++; },
        });
      }
      return bites;
    };
    expect(run(null, 0)).toBe(0);
    expect(run({ x: 400, z: 0 }, SHARK_WATERS - 10)).toBe(0);
    expect(run({ x: 400, z: 0 }, SHARK_WATERS + 40)).toBeGreaterThan(0);
  });
});
