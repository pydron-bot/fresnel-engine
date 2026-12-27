/** Every place, by id. The rest of the game reads a map's own ways from here; see `types.ts`. */
import { city } from './city';
import { PLACE_IDS, isPlaceId, type CurbsideMapId } from './ids';
import { lowkey } from './lowkey';
import { northpass } from './northpass';
import { northridge } from './northridge';
import { palmera } from './palmera';
import { sterling } from './sterling';
import { testlake } from './testlake';
import type { CurbsidePlace, Spot } from './types';

export { PLACE_IDS, isPlaceId, type CurbsideMapId } from './ids';
export type * from './types';

export const PLACES: Readonly<Record<CurbsideMapId, CurbsidePlace>> = { city, lowkey, northridge, testlake, sterling, northpass, palmera };
/** The place a map file belongs to. One nobody knows (a map built in the Studio, a test's) goes by the City's ways. */
export const placeFor = (id: string | undefined): CurbsidePlace => PLACES[isPlaceId(id) ? id : 'city'];
/** Where a new game's car starts: the place's own start, or the map's spawn once somebody has moved that. */
export function startOf(place: CurbsidePlace, spawn: Spot): Spot {
  const own = place.start;
  return own && own.insteadOf.x === spawn.x && own.insteadOf.z === spawn.z && own.insteadOf.heading === spawn.heading ? own : spawn;
}
export const placeList: readonly CurbsidePlace[] = PLACE_IDS.map((id) => PLACES[id]);
/** One field of every place, keyed by id. */
export const eachPlace = <T>(pick: (p: CurbsidePlace) => T): Record<CurbsideMapId, T> =>
  Object.fromEntries(placeList.map((p) => [p.id, pick(p)])) as Record<CurbsideMapId, T>;
