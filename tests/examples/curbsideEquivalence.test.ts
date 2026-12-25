import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runAllScenarios } from './simHarness';
import { curbsideAdapter } from './curbsideAdapter';

/**
 * Behaviour-equivalence guard: seeded runs of the engine's traffic, sidewalk crowd, wildlife,
 * predator, dog, character-look and map-builder systems driven with Curbside's game data must
 * reproduce the snapshots captured before the engine/game-data split bit-for-bit. 6.6.1 re-captured the traffic ones
 * (lane cars now stop short of every body, length-aware headway, the steadier yaw and recovery driver) and added
 * `trafficCityPhysics` (Curbside's bodies and rear axles, cars knocked onto physics). 6.6.2 re-captured the three
 * traffic ones again: lane changes (overtakes, pull-overs for a siren, a distracted driver's wander) are now S-curves
 * over 2–4 s (`src/ai/laneShift.ts`) instead of a 3.8 / s chase, so cars that change lanes are elsewhere mid-change.
 * 6.8.0 re-captured Low Key's and Northridge's map builds: pads sit lower and driveways are their own concrete mesh.
 * Task 17 (map fidelity) re-captured `mapLowkey`: added Low Key's 6 marina boat slips (`map.slips`) and updated
 * pier decks/pilings to Original Curbside's `islandBuildings.ts` dimensions, plus curved `edge.via` roads.
 * The map-fidelity fix re-captured `mapCity`, `mapLowkey` and `mapNorthridge`: the builder no longer draws the roads,
 * pads, piers, boats, the graph maps' grounds or the City's zones (the original's paving, ground, island buildings and
 * models do: `examples/curbside-city/island/`, pinned in `tests/mapIslandLook1to1.test.ts`), so their meshes are gone.
 * Task 29 (`ext/curved-traffic`) re-captured the traffic, crowd, wildlife and dogs snapshots: `RoadGraph.fromNetwork`
 * now expands curved `via` roads (Low Key, Northridge, and causeway bridges) into `shape: true` nodes, and
 * `buildSidewalkNetwork` / `TrafficSystem` exclude causeways from sidewalks, crossings and kerbside parking.
 * 6.14.1 re-captured the three traffic ones: cars far off come back round the player at most 4 every 0.25 s (the
 * original's population upkeep), not all in one frame, and never onto a causeway lane heading for its dead end.
 * Curbside 0.99.21 re-captured them again: cars wait for room past a junction, go round what stands in their lane, keep
 * off doubled roads, and pull over only for a siren on their own road.
 * Closed roads re-captured `trafficNorthridge` and `wildlife`: no lane runs over Northridge's shut bridge any more, so
 * its cars start on other roads, and the owls, which pick a road from the same list, sit by others. With that map's
 * roads all open and `TrafficSystem.findRoadEnds` left out, every scenario still came out as it was before, bit for bit.
 * Cars at the kerb re-captured `trafficNorthridge` once more: on its 11 and 12 m roads cars keep a little nearer the
 * middle beside parked ones (`TrafficSystem.kerbRoom`). Without that, it came out as before.
 */
const golden = JSON.parse(
  readFileSync(resolve(__dirname, '__fixtures__/curbside-sim-golden.json'), 'utf8'),
) as Record<string, unknown>;

describe('Curbside behaviour equivalence (seeded golden snapshots)', () => {
  const actual = JSON.parse(JSON.stringify(runAllScenarios(curbsideAdapter))) as Record<string, unknown>;
  for (const key of Object.keys(golden)) {
    it(`${key} matches the pre-refactor snapshot`, () => {
      expect(actual[key]).toEqual(golden[key]);
    });
  }
});
