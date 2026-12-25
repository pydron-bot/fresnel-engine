/**
 * What a town is worked out from before any of it can be drawn, as plain numbers: its ground's distances to coast and
 * beach, its hills, its paving, and what the sea knows of its coast. Nothing here knows three.js or the page, so that a worker can
 * do it while the player drives there (`town/ahead.ts`); without one the page does the same in small steps.
 */
import type { CityMapFile } from '../../../src/kits/urban/index';
import type { Steps } from '../../../src/core/steps';
import { liftTexelSteps, type LiftTexels } from '../../../src/world/liftGrid';
import type { SeaCoast } from '../../../src/webgpu/water/seaCoast';
import type { IslandField } from '../island/islandField';
import { graphFromMap } from '../island/islandMap';
import { mapFieldSteps } from '../island/mapField';
import { planPavingSteps, type CoastPaving } from '../island/paving';
import { terrainSteps, type Terrain } from '../island/terrain';
import { curbsideCoastSteps, standsInWater, type CoastInput } from './coast';

type Ground = Pick<CityMapFile, 'surfaces' | 'roads' | 'lots' | 'pads' | 'piers' | 'terrain'>;
/** A map as far as its ground goes: the rest, most of a file, isn't sent. */
const groundOf = ({ surfaces, roads, lots, pads, piers, terrain }: CityMapFile): Ground => ({ surfaces, roads, lots, pads, piers, terrain });

export interface LandInput {
  map: Ground;
  /** The map before roads to other places were laid, where that is another one. */
  asMade: Ground | null;
}
export interface Land {
  field: IslandField;
  /** Of the map as it was made; null where that is the same. */
  madeField: IslandField | null;
  /** Null on a flat map. */
  hills: Terrain | null;
  lift: LiftTexels | null;
  /** What is paved, in a town by the sea among hills (`island/coastGround.ts`). */
  paving: CoastPaving | null;
}
export const landInput = (map: CityMapFile, asMade: CityMapFile): LandInput => ({ map: groundOf(map), asMade: asMade === map ? null : groundOf(asMade) });

function* landSteps({ map, asMade }: LandInput): Steps<Land> {
  const whole = map as CityMapFile, graph = graphFromMap(whole);
  yield 'the road graph';
  const field = yield* mapFieldSteps(whole, graph), hills = yield* terrainSteps(whole, graph, field);
  const lift = hills && (yield* liftTexelSteps(hills)), paving = hills && map.terrain?.sea ? yield* planPavingSteps(whole, field) : null;
  if (!asMade) return { field, madeField: null, hills, lift, paving };
  const made = asMade as CityMapFile, madeGraph = graphFromMap(made);
  yield 'the road graph';
  return { field, madeField: yield* mapFieldSteps(made, madeGraph), hills, lift, paving };
}

export type SeaInput = Omit<CoastInput, 'map'> & { map: Ground & Pick<CityMapFile, 'props'> };
export const seaInput = (o: CoastInput & { map: CityMapFile }): SeaInput => ({
  ...o,
  // Of the props only what stands in the water matters: a few rocks among thousands of things.
  map: { ...groundOf(o.map), props: o.map.props?.filter((p) => standsInWater(p.kind)) },
  hills: o.hills && { minX: o.hills.minX, minZ: o.hills.minZ, cell: o.hills.cell, cols: o.hills.cols, rows: o.hills.rows, heights: o.hills.heights, ground: o.hills.ground },
  field: { ...o.field, urban: null, rural: null },
});
function* seaSteps(o: SeaInput): Steps<SeaCoast> {
  const graph = graphFromMap(o.map as CityMapFile);
  yield 'the road graph';
  return yield* curbsideCoastSteps(o, graph);
}

export const TOWN_JOBS = { land: landSteps, sea: seaSteps };
