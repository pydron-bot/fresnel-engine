import { parseMap, BOX_KINDS, PICKUP_KINDS } from '../../tethered/src/sim/mapio.ts';
import type { GameMap } from '../../tethered/src/sim/map.ts';
import { readRules, type ArenaRules } from './rules.ts';
export type Arena = GameMap & ArenaRules;
export const arenaBytes = 2 * 1024 * 1024;
export function readArena(source: unknown): Arena {
  if (typeof source === 'string') {
    if (new TextEncoder().encode(source).length > arenaBytes) throw Error('Choose a map under 2 MiB.');
    source = JSON.parse(source);
  }
  const map = parseMap(source);
  if (
    map.boxes.some((b) => !BOX_KINDS.includes(b.kind)) ||
    map.pickups.some((p) => !PICKUP_KINDS.includes(p.kind))
  )
    throw Error('Unknown arena item.');
  const extra = source as { relays?: { radius?: number; yaw?: number }[]; vehicles?: { radius?: number }[] };
  for (const group of ['relays', 'vehicles'] as const) {
    map[group]?.forEach((entry, i) => {
      const pad = extra[group]![i];
      if (pad.radius !== undefined) {
        if (!Number.isFinite(pad.radius) || pad.radius < 1 || pad.radius > 20)
          throw Error('Pad radius must be 1 to 20 metres.');
        Object.assign(entry, { radius: pad.radius });
      }
      if (group === 'relays' && 'yaw' in pad) {
        if (!Number.isFinite(pad.yaw)) throw Error('Invalid relay angle.');
        Object.assign(entry, { yaw: pad.yaw });
      }
    });
  }
  return Object.assign(map, readRules(source as ArenaRules));
}
/** A room owner supplies this file at startup. A network client can only request a registered id. */
export function roomArena(source: string) {
  const map = readArena(source);
  if (!/^custom:[a-z0-9][a-z0-9_-]*$/.test(map.id)) throw Error('Save the arena under a custom id first.');
  return map;
}
