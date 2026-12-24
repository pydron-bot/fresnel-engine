import { placeFor, type CurbsideMapId } from './places/index';
import type { MapProp } from './workshop/mapFile';

/** Studio-authored planting additions. The original prop order and indices stay
 * stable for the legacy artwork, missions and damage system. Test Lake's new
 * vegetation is already baked into its map file. Each editor gets its own copy. */
export function plantedDistrict(id: CurbsideMapId): MapProp[] {
  return (placeFor(id).districts.planting ?? []).map((p) => ({ ...p, kind: p.kind as MapProp['kind'] }));
}
