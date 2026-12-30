import { parseMap } from '../../tethered/src/sim/mapio.ts';
export { arenaBytes } from '../../tethered/src/sim/mapio.ts';
export type { GameMap as Arena } from '../../tethered/src/sim/map.ts';

export const readArena = parseMap;
/** A room owner supplies this file at startup. A network client can only request a registered id. */
export function roomArena(source: string) {
  const map = readArena(source);
  if (!/^custom:[a-z0-9][a-z0-9_-]*$/.test(map.id)) throw Error('Save the arena under a custom id first.');
  return map;
}
