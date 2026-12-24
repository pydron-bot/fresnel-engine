/**
 * The next place is built a little at a time while this one is played, and may be given up on the way. Whatever comes
 * between two of its steps (another place's build, the running game calling the same code) must not show in it: each map
 * built turn about with another, from what its session has already worked out, is the map built in one go.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { allAtOnce, type Steps } from '../src/index';
import { MapCityBuilder, buildMountainReliefMesh, mountainReliefSteps, type CityMapFile } from '../src/kits/urban/index';
import { CollisionWorld } from '../src/physics/collision';
import { CURBSIDE_MAP_STYLE } from '../examples/curbside-city/mapStyle';
import { CurbsideFoliage } from '../examples/curbside-city/foliage/index';
import { mapFieldSteps } from '../examples/curbside-city/island/islandGround';
import { islandLookSteps, type IslandLook } from '../examples/curbside-city/island/islandLook';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { PLACES } from '../examples/curbside-city/places/index';

type Id = 'city' | 'sterling' | 'lowkey' | 'northridge';
type Tier = 'phone' | 'high';
const load = (id: Id): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, id === 'city' ? '../examples/curbside-city/maps/city.json' : `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

/** Everything of a value that a build can get wrong: numbers, arrays, names, in order. */
function digest(...values: unknown[]): string {
  const h = createHash('sha256');
  const seen = new Set<object>();
  const add = (v: unknown): void => {
    if (v === null || typeof v !== 'object') return void h.update(typeof v === 'function' ? 'f;' : `${String(v)};`);
    if (ArrayBuffer.isView(v)) return void h.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    if (seen.has(v)) return void h.update('again;');
    seen.add(v);
    if (v instanceof Map) for (const [k, x] of v) (h.update(`${String(k)}:`), add(x));
    else for (const [k, x] of Object.entries(v)) if (k !== 'uuid' && k !== 'id') (h.update(`${k}:`), add(x));
  };
  values.forEach(add);
  return h.digest('hex').slice(0, 16);
}

/** Each thing drawn: where, what shape, how many, in what colours and pictures. */
function drawn(root: THREE.Object3D): string[] {
  root.updateMatrixWorld(true);
  const out: string[] = [];
  root.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    const shape = m.geometry ? [Object.entries(m.geometry.attributes).map(([k, a]) => [k, a.itemSize, a.array]), m.geometry.index?.array, m.geometry.groups, m.geometry.drawRange] : [];
    out.push(`${o.name || o.type} ${digest(o.matrixWorld.elements, o.visible, o.renderOrder, o.castShadow, o.receiveShadow, shape, m.instanceMatrix?.array, m.instanceColor?.array, m.count, ([m.material].flat() as THREE.Material[]).map((x) => [x?.name, x?.side, x?.transparent]))}`);
  });
  return out;
}

/** The map as a session builds it; `again` as one that already has its roads and ground field. */
function* build(id: Id, tier: Tier, again: boolean): Steps<Record<string, unknown>> {
  const map = load(id);
  const opts = { tier, assetBase: 'http://127.0.0.1:9/', districtAt: (x: number, z: number) => (['downtown', 'oldtown', 'arts'] as const)[Math.abs(Math.floor(x / 90) + Math.floor(z / 70)) % 3] };
  let made: Pick<IslandLook, 'graph' | 'field'> | undefined;
  if (again) {
    const graph = graphFromMap(map);
    made = { graph, field: yield* mapFieldSteps(map, graph) };
  }
  const look = yield* islandLookSteps(map, { ...opts, made });
  const relief = again ? yield* mountainReliefSteps(map.surfaces, tier) : buildMountainReliefMesh(map.surfaces, tier);
  const plants = yield* CurbsideFoliage.plant(PLACES[id].foliage!, { map, props: map.props ?? [], graph: look.graph, field: look.field, forest: look.forest }, tier);
  const tiles = plants['field']['tiles'];
  return {
    look: drawn(look.group), field: digest(look.field), solids: digest(look.barrierSolids, look.forestSolids, plants.solids),
    relief: relief && drawn(relief.mesh), plants: drawn(plants.group), tiles: digest(tiles.color.image.data, tiles.surface?.image.data, [...tiles.layer]),
  };
}

describe('a map built in steps', () => {
  beforeAll(() => {
    // The scenery's models are asked for and never come: they are the same files either way.
    vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  for (const [a, b, tier] of [['city', 'northridge', 'phone'], ['sterling', 'lowkey', 'phone'], ['northridge', 'city', 'high'], ['lowkey', 'sterling', 'high']] as [Id, Id, Tier][]) {
    it(`${a} and ${b}, turn about, are each what they are alone (${tier})`, { timeout: 120_000 }, () => {
      const alone = { [a]: allAtOnce(build(a, tier, false)), [b]: allAtOnce(build(b, tier, false)) };
      const running = new Map([[a, build(a, tier, true)], [b, build(b, tier, true)]]);
      const together: Record<string, unknown> = {};
      const steps: Record<string, number> = { [a]: 0, [b]: 0 };
      while (running.size) {
        for (const [id, work] of running) {
          const r = work.next();
          steps[id]++;
          if (!r.done) continue;
          together[id] = r.value;
          running.delete(id);
        }
      }
      expect(steps[a]).toBeGreaterThan(100);
      expect(together).toEqual(alone);
    });
  }

  it.each(['city', 'northridge'] as Id[])('the streets and houses of %s: drawn, collided with and lit as when raised in one go', { timeout: 60_000 }, (id) => {
    const site = () => ({ scene: new THREE.Scene(), solid: new CollisionWorld() });
    const told = (at: ReturnType<typeof site>, c: MapCityBuilder) => ({
      drawn: drawn(at.scene), solid: digest(at.solid), more: digest(c.bounds, c.buildingCount, c['steamVents'], c['fountains'], c['signalHeads']),
    });
    const opts = { ...CURBSIDE_MAP_STYLE, skipFlatMountains: id === 'northridge', skipLotBuildings: id !== 'city' };
    const once = site(), whole = new MapCityBuilder(once.scene, load(id), once.solid, opts);
    const site2 = site(), work = MapCityBuilder.build(site2.scene, load(id), site2.solid, opts);
    const names = new Set<string>();
    for (;;) {
      const r = work.next();
      if (!r.done) {
        names.add(r.value);
        continue;
      }
      expect(told(site2, r.value)).toEqual(told(once, whole));
      break;
    }
    expect(names.size).toBeGreaterThan(8);
  });
});
