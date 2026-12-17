/**
 * Adapter binding the simulation harness to the engine API + Curbside game data.
 * The engine is game-agnostic; every Curbside number comes from the example's data modules.
 */
import * as THREE from 'three';
import {
  DogPackSystem,
  MapCityBuilder,
  OffshorePredatorSystem,
  SidewalkCrowdSim,
  TrafficSystem,
  WildlifeHerdSystem,
  type CityMapFile,
  type RoadGraph,
  type SidewalkNetwork,
  type WildlifeAnimal,
} from '../../src/kits/urban/index';
import { CURBSIDE_CROWD_PROFILE, classifyDistrictName } from '../../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC } from '../../examples/curbside-city/trafficProfile';
import { NORTHRIDGE_SPECIES, SHARK_WATERS } from '../../examples/curbside-city/wildlifeProfile';
import { CURBSIDE_MAP_STYLE } from '../../examples/curbside-city/mapStyle';
import { pickCrowdBody, randomCrowdOutfit } from '../../examples/curbside-city/characterProfile';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../../examples/curbside-city/economy';

export interface CurbsideSimAdapter {
  createTraffic(
    scene: THREE.Scene,
    graph: RoadGraph,
    count: number,
    o: { country: boolean; parkedCount: number; seed: number; rng?: () => number; physics?: boolean },
  ): TrafficSystem;
  createCrowd(graph: RoadGraph, count: number, o: { seed: number; areaName: (x: number, z: number) => string }): SidewalkCrowdSim;
  createWildlife(scene: THREE.Scene, graph: RoadGraph, o: { rng: () => number }): WildlifeHerdSystem;
  wildlifePose(sys: WildlifeHerdSystem, animal: WildlifeAnimal): string;
  wildlifeFallbackColors(sys: WildlifeHerdSystem): ArrayLike<number>;
  createShark(scene: THREE.Scene, waterLevel: number): OffshorePredatorSystem;
  createDogs(scene: THREE.Scene, net: SidewalkNetwork, count: number, leashed: number): DogPackSystem;
  pickCrowdBody(rand: () => number): string;
  randomCrowdOutfit(body: string, rand: () => number, tourist: boolean): unknown;
  createMapCity(scene: THREE.Scene, map: CityMapFile): MapCityBuilder;
}

export const curbsideAdapter: CurbsideSimAdapter = {
  createTraffic: (scene, graph, count, o) =>
    new TrafficSystem(scene, graph, count, () => 0, {
      profile: o.country ? CURBSIDE_COUNTRY_TRAFFIC : CURBSIDE_CITY_TRAFFIC,
      parkedCount: o.parkedCount,
      seed: o.seed,
      rng: o.rng,
      // 6.6.1: with Curbside's handling tables (bodies, specs and the long vehicles' rear axles, health).
      physics: o.physics
        ? {
            specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
            bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
            healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
          }
        : undefined,
    }),
  createCrowd: (graph, count, o) =>
    new SidewalkCrowdSim(graph, count, {
      seed: o.seed,
      inset: 1.5,
      districtLookup: (x, z) => classifyDistrictName(o.areaName(x, z)),
      profile: CURBSIDE_CROWD_PROFILE,
    }),
  createWildlife: (scene, graph, o) =>
    new WildlifeHerdSystem(scene, graph, true, { rng: o.rng, species: NORTHRIDGE_SPECIES }),
  // Private internals are probed deliberately: pose selection & fallback colours have no public accessor.
  wildlifePose: (sys, animal) => (sys as unknown as { poseNameFor(a: WildlifeAnimal): string }).poseNameFor(animal),
  wildlifeFallbackColors: (sys) =>
    (sys as unknown as { fallbackMesh: THREE.InstancedMesh }).fallbackMesh.instanceColor?.array ?? [],
  createShark: (scene, wl) => new OffshorePredatorSystem(scene, wl, true, { safeDistance: SHARK_WATERS }),
  createDogs: (scene, net, count, leashed) => new DogPackSystem(scene, net, count, leashed),
  pickCrowdBody: (rand) => pickCrowdBody(rand),
  randomCrowdOutfit: (body, rand, tourist) => randomCrowdOutfit(body, rand, tourist),
  createMapCity: (scene, map) => new MapCityBuilder(scene, map, undefined, CURBSIDE_MAP_STYLE),
};
