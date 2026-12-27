/**
 * The street plants Studio adds to a Curbside map. The game adds the same ones to its own maps, after its poles and
 * clutter, so a map made for the game must keep them apart. While in Studio they stand among the props with a mark
 * (`planted`), and an empty `planting` list says that the marks are there.
 */
import { plantFinder, plantedDistrict, plantsOf } from '../curbside-city/districtPlanting';
import { isPlaceId, type CurbsideMapId } from '../curbside-city/places/ids';
import type { MapFile, MapProp } from '../curbside-city/workshop/mapFile';

/** A map in Studio. `plantingUnsure`: how many of the town's plants an older draft no longer had where Studio put them. */
export type StudioMap = MapFile & { plantingUnsure?: number };

const mark = (p: MapProp): MapProp => ({ ...p, planted: true });
/** How many street plants the game adds to this map's town. */
export const plantsKnown = (map: { id: string }) => (isPlaceId(map.id) ? plantedDistrict(map.id).length : 0);

/** A town just loaded from the game's folder, with its plants among its props. Undefined: it has none, use the file as it is. */
export function withPlants(map: MapFile, id: CurbsideMapId): MapFile | undefined {
  const plants = plantsOf(map, id);
  return plants.length || map.planting ? { ...map, props: [...map.props, ...plants.map(mark)], planting: [] } : undefined;
}

/**
 * Mark the plants of a map made elsewhere: a file for the game, or a draft, project or campaign from before there were
 * marks. False if there was nothing to do. One without any of the town's plants stays as it is: the game adds its own.
 */
export function markPlants(map: StudioMap): boolean {
  if (map.planting) {
    if (!map.planting.length) return false;
    map.props.push(...map.planting.map(mark));
    map.planting = [];
    return true;
  }
  if (!isPlaceId(map.id)) return false;
  const known = plantFinder(map.id);
  let found = 0;
  for (const p of map.props) if (p.planted || known(p)) (p.planted = true), found++;
  if (!found) return false;
  map.planting = [];
  const missing = plantsKnown(map) - found;
  if (missing > 0) map.plantingUnsure = missing;
  return true;
}

/** The map for the game's folder: the marked plants in `planting`, everything else in `props`, each in its order. */
export function mapForGame({ plantingUnsure: _, ...map }: StudioMap): MapFile {
  if (!map.planting) return map;
  return {
    ...map,
    props: map.props.filter((p) => !p.planted),
    planting: map.props.filter((p) => p.planted).map(({ planted: _mark, ...p }) => p),
  };
}
