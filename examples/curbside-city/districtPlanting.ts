import { placeFor, type CurbsideMapId } from './places/index';
import type { MapProp } from './workshop/mapFile';

/** The planting additions a place was given in its definition. The original prop order and indices stay
 * stable for the legacy artwork, missions and damage system. Test Lake's new
 * vegetation is already baked into its map file. Each editor gets its own copy. */
export function plantedDistrict(id: CurbsideMapId): MapProp[] {
  return (placeFor(id).districts.planting ?? []).map((p) => ({ ...p, kind: p.kind as MapProp['kind'] }));
}

interface Standing { kind: string; x: number; z: number; heading?: number; scale?: number; tint?: string }
const spot = (p: Standing) => [p.kind, p.x, p.z, p.heading, p.scale ?? 1, p.tint ?? ''].join();

/** Is this prop one of the place's own plants, just where it was put? */
export function plantFinder(id: CurbsideMapId): (p: Standing) => boolean {
  const plants = plantedDistrict(id);
  // (By x first: the City has thousands of props to ask about.)
  const xs = new Set(plants.map((p) => p.x)), known = new Set(plants.map(spot));
  return (p) => xs.has(p.x) && known.has(spot(p));
}

/**
 * What the game plants on its own map of a place, after everything else: the map's `planting` where Studio wrote one,
 * or the place's. A map from an older Studio has them among its props already: none are added to those.
 */
export function plantsOf(map: { props?: readonly Standing[]; planting?: readonly MapProp[] }, id: CurbsideMapId): MapProp[] {
  if (map.planting) return map.planting.map((p) => ({ ...p }));
  return map.props?.some(plantFinder(id)) ? [] : plantedDistrict(id);
}
