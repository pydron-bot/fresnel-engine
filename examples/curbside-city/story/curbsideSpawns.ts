/**
 * `examples/curbside-city/story/curbsideSpawns.ts` — 1:1 per-map spawn points (safe house,
 * police station steps, hospital steps) from original Curbside map JSONs.
 */
import { LifeCycleStateMachine, type LifeCycleSpawns } from '../../../src/index';
import { eachPlace, type CurbsideMapId } from '../places/index';

export type { CurbsideMapId };
export const CURBSIDE_MAP_SPAWNS: Readonly<Record<CurbsideMapId, LifeCycleSpawns>> = eachPlace((p) => p.spawns);

export function createCurbsideLifeCycle(mapId: CurbsideMapId = 'city'): LifeCycleStateMachine {
  return new LifeCycleStateMachine(CURBSIDE_MAP_SPAWNS[mapId]);
}
