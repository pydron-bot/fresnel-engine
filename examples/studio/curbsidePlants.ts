/**
 * The street plants Studio adds to a Curbside map. The game adds the same ones to its own maps, after its poles and
 * clutter, so a map made for the game must keep them apart. While in Studio they stand among the props with a mark
 * (`planted`), and an empty `planting` list says that the marks are there.
 */
import { plantFinder, plantedDistrict, plantsOf } from '../curbside-city/districtPlanting';
import { isPlaceId, type CurbsideMapId } from '../curbside-city/places/ids';
import type { MapFile, MapProp } from '../curbside-city/workshop/mapFile';

/** A map in Studio. `plantingUnsure`: how many of the town's plants an older draft no longer had where Studio put them. */
export type StudioMap = import('./townModels').ModelTown & { plantingUnsure?: number };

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
  const known = plantFinder(map.id),
    at = map.props.flatMap((p, i) => (p.planted || known(p) ? [i] : []));
  if (!at.length) return false;
  const missing = plantsKnown(map) - at.length;
  // Studio put them at the end of the list in one run, and what is added goes after them: something else between two of
  // them is one that was moved or changed.
  const run = map.props.slice(at[0], at.at(-1)! + 1);
  for (const p of run.length - at.length <= missing ? run : at.map((i) => map.props[i])) p.planted = true;
  map.planting = [];
  if (missing > 0) map.plantingUnsure = missing;
  return true;
}

/** What to ask before a map goes to the game's folder. Undefined: nothing. */
export function plantsQuestion(map: StudioMap): string | undefined {
  const n = map.plantingUnsure;
  if (!n) return undefined;
  return (
    `The game adds ${plantsKnown(map)} street plants to ${map.name}. In this map ${n} of them ` +
    (n === 1 ? 'is not where it first stood: it was' : 'are not where they first stood: they were') +
    ' moved, changed or removed. The game will show the plants just as they are here. Export it?'
  );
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

/** The same for a stored map, as text, with what to ask first. One that can't be read comes back as it is. */
export function fileForGame(text: string): { text: string; ask?: string } {
  let map: StudioMap;
  try {
    map = JSON.parse(text);
  } catch {
    return { text };
  }
  if (!Array.isArray(map?.props)) return { text };
  markPlants(map);
  return map.planting ? { text: JSON.stringify(mapForGame(map)), ask: plantsQuestion(map) } : { text };
}
