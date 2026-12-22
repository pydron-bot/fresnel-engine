/**
 * `tests/edgePolish.test.ts` — Task 37 (map edges & night polish):
 *  1. Swimming, wading & car sinking with bail-out (`waterPhysics.ts`)
 *  2. Buoy bob & swell rock (`buoyBobState`)
 *  3. Jersey barriers at Northridge's closed north road (`planClosedRoadBarriers`)
 *  4. Police following a wanted player across a crossing (`CurbsidePoliceForce.spawnCrossingPursuit`)
 *  5. The world's sky light on both NodeMaterial & MeshStandardMaterial (`worldSkylight`)
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import {
  BAIL_AFTER,
  SINK_DEPTH,
  SINK_SECONDS,
  SWIM_DEPTH,
  Sinking,
  standHeight,
  swimsAt,
  wadesAt,
  type WaterQuery,
} from '../examples/curbside-city/waterPhysics';
import { buoyBobState, planClosedRoadBarriers } from '../examples/curbside-city/island/islandModels';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { CurbsidePoliceForce } from '../examples/curbside-city/police';
import { WORLD_SKYLIGHT, worldSkylight } from '../examples/curbside-city/curbsideLook';

describe('Task 37: Map edges & night lighting polish', () => {
  it('computes 1:1 wading, swimming depth, and car sinking with bail-out at 0.6 s', () => {
    const water: WaterQuery = {
      wet: (x, _z, y = 0) => y <= 0 && x > 0,
      shore: (x) => -x, // positive on land (x < 0), negative at sea (x > 0)
    };
    expect(wadesAt(water, 1.0, 0)).toBe(true);
    expect(swimsAt(water, 1.0, 0)).toBe(false);
    expect(swimsAt(water, 3.0, 0)).toBe(true);
    expect(swimsAt(water, 3.0, 0, 2.0)).toBe(false); // up on a bridge deck is dry
    expect(standHeight(water, 1.5, -5, 0)).toBe(0);
    expect(standHeight(water, 1.5, 1.0, 0)).toBeCloseTo(-0.5, 6);
    expect(standHeight(water, 1.5, 5.0, 0)).toBeCloseTo(-SWIM_DEPTH, 6);

    const car = { sim: { x: 5, z: 0, y: 0, vx: 12, vz: 0, yawRate: 1, airborne: false } };
    const sink = new Sinking<typeof car>({ wet: (x, z, y) => water.wet(x, z, y) });
    let splashed = 0, bailed = 0, gone = 0;
    const hooks = {
      splash: () => { splashed++; },
      bail: () => { bailed++; },
      gone: () => { gone++; },
    };
    sink.step([car], 0.3, hooks);
    expect(splashed).toBe(1);
    expect(bailed).toBe(0);
    expect(car.sim.vx).toBeLessThan(12);
    expect(sink.depth(car)).toBeGreaterThan(0);

    sink.step([car], BAIL_AFTER, hooks);
    expect(bailed).toBe(1);
    expect(gone).toBe(0);

    sink.step([car], SINK_SECONDS, hooks);
    expect(gone).toBe(1);
    expect(sink.sinking(car)).toBe(false);
    expect(SINK_DEPTH).toBe(2.4);
  });

  it('bobs and rocks buoys periodically on the swell', () => {
    const a = buoyBobState(10, 20, 0);
    const b = buoyBobState(10, 20, 1.1);
    const c = buoyBobState(45, -12, 0);
    expect(a.dy).not.toBeCloseTo(b.dy, 3);
    expect(a.rock).not.toBeCloseTo(b.rock, 3);
    expect(a.dy).not.toBeCloseTo(c.dy, 3);
  });

  it('places jersey barriers and traffic barrels across Northridge closed north road', () => {
    const nr = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/northridge.json'), 'utf8')) as CityMapFile;
    const graph = graphFromMap(nr);
    const { placements, solids } = planClosedRoadBarriers(graph);
    const barriers = placements.filter((p) => p.kind === 'road_barrier_long');
    const barrels = placements.filter((p) => p.kind === 'traffic_barrel');
    expect(barriers.length).toBeGreaterThanOrEqual(4);
    expect(barrels.length).toBeGreaterThanOrEqual(5);
    expect(solids.length).toBeGreaterThanOrEqual(1);
  });

  it('spawns pursuing police cruisers behind a wanted player crossing onto a new map', () => {
    const force = new CurbsidePoliceForce(6, 8);
    const spawned = force.spawnCrossingPursuit(100, 50, 0, 3);
    expect(spawned).toBe(2);
    const active = force.slots.filter((s) => s.inDuty);
    expect(active).toHaveLength(2);
    expect(active[0].phys.z).toBeLessThan(50);
    expect(active[1].phys.z).toBeLessThan(active[0].phys.z);
    expect(force.seen).toBe(true);
  });

  it('lights both MeshStandardNodeMaterial and MeshStandardMaterial world meshes from the sky, once, and leaves the cars alone', () => {
    const env = { id: 'env' };
    const nodeMat = { isMeshStandardNodeMaterial: true, envMap: null, envMapIntensity: 1, userData: {} };
    const stdMat = { isMeshStandardMaterial: true, envMap: null, envMapIntensity: 1, userData: {} };
    const carMat = { isMeshStandardMaterial: true, envMap: null, envMapIntensity: 1, userData: { keepIbl: true } };
    const root = {
      traverse(fn: (o: { material?: unknown }) => void) {
        fn({ material: nodeMat });
        fn({ material: [stdMat] });
        fn({ material: carMat });
      },
    };
    const count = worldSkylight(root, env);
    expect(count).toBe(2);
    for (const m of [nodeMat, stdMat]) {
      expect(m.envMap).toBe(env);
      expect(m.envMapIntensity).toBe(WORLD_SKYLIGHT);
    }
    expect([carMat.envMap, carMat.envMapIntensity]).toEqual([null, 1]);
    expect(worldSkylight(root, env)).toBe(0);
  });
});
