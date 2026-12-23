/**
 * `examples/curbside-city/story/curbsideSpawns.ts` — 1:1 per-map spawn points (safe house,
 * police station steps, hospital steps) from original Curbside map JSONs.
 */
import { LifeCycleStateMachine, type LifeCycleSpawns } from '../../../src/index';

export type CurbsideMapId = 'city' | 'lowkey' | 'northridge' | 'testlake' | 'sterling';

export const CURBSIDE_MAP_SPAWNS: Readonly<Record<CurbsideMapId, LifeCycleSpawns>> = {
  city: {
    safeHouse: { x: 9.5, z: 9.5, heading: 0 },
    policeSteps: { x: -103.96, z: 118.5, heading: 0 },
    hospitalSteps: { x: 174.67, z: -54.5, heading: 1.5708 },
  },
  lowkey: {
    safeHouse: { x: -51.06, z: -10.26, heading: 1.4325 },
    policeSteps: { x: 41.78, z: -17.13, heading: -0.2069 },
    hospitalSteps: { x: 257.66, z: -5.74, heading: 0.1489 },
  },
  northridge: {
    safeHouse: { x: -48, z: 64, heading: 1.5708 },
    policeSteps: { x: -71, z: 70.5, heading: 3.1416 },
    hospitalSteps: { x: -3.21, z: 211.03, heading: 1.7303 },
  },
  sterling: {
    safeHouse: { x: -245, z: -98, heading: 1.5708 },
    policeSteps: { x: -202, z: -107, heading: 0 },
    hospitalSteps: { x: 201, z: 193, heading: 0 },
  },
  testlake: {
    safeHouse: { x: -60, z: 6, heading: 1.5708 },
    policeSteps: { x: -60, z: 6, heading: 1.5708 },
    hospitalSteps: { x: -60, z: 6, heading: 1.5708 },
  },
};

export function createCurbsideLifeCycle(mapId: CurbsideMapId = 'city'): LifeCycleStateMachine {
  return new LifeCycleStateMachine(CURBSIDE_MAP_SPAWNS[mapId]);
}
