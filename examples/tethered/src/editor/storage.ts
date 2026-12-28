// Custom maps in localStorage: key "tethered.maps", value Record<id, GameMap JSON>
// with ids "custom:<slug>". The game calls registerStoredMaps() on boot so
// ?map=custom:<slug> works. Kept tiny: the game bundle imports it.

import { keepOriginal } from '../../../../src/core/storage.ts';
import { registerMap, type GameMap } from '../sim/map.ts';
import { mapToData, parseMap } from '../sim/mapio.ts';

export const STORAGE_KEY = 'tethered.maps';
export const CUSTOM_PREFIX = 'custom:';

/** Null when what is stored isn't a set of maps. */
function parseRaw(text: string | null): Record<string, unknown> | null {
  try {
    const v = JSON.parse(text ?? '{}') as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
const readRaw = (): Record<string, unknown> => parseRaw(localStorage.getItem(STORAGE_KEY)) ?? {};

/** Every stored map that parses (bad entries are skipped and reported). */
export function loadStoredMaps(): { maps: Record<string, GameMap>; bad: string[] } {
  const maps: Record<string, GameMap> = {};
  const bad: string[] = [];
  const all = parseRaw(localStorage.getItem(STORAGE_KEY));
  if (!all) return { maps, bad: ['Stored arenas are unreadable. Your original data is still in this browser.'] };
  for (const [id, raw] of Object.entries(all)) {
    try {
      if (!/^custom:[a-z0-9:_-]{1,57}$/.test(id)) throw Error('Expected a custom map id');
      maps[id] = { ...parseMap(JSON.stringify(raw)), id };
    } catch (e) {
      bad.push(`${id}: ${(e as Error).message}`);
    }
  }
  return { maps, bad };
}

/** Adds or replaces one map. A set that can't be read, or a map under this id that this version can't open, is kept. */
export function storeMap(map: GameMap): void {
  const text = localStorage.getItem(STORAGE_KEY);
  const all = parseRaw(text) ?? {};
  if (text !== null && !parseRaw(text)) keepOriginal(localStorage, STORAGE_KEY, text);
  else if (Object.hasOwn(all, map.id)) {
    try {
      parseMap(all[map.id]);
    } catch {
      keepOriginal(localStorage, `${STORAGE_KEY}.${map.id}`, JSON.stringify(all[map.id]));
    }
  }
  all[map.id] = mapToData(map);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
}

export function deleteStoredMap(id: string): void {
  const all = readRaw();
  delete all[id];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
}

/**
 * Register every stored custom map with the sim's map registry (call before
 * setDefaultMap). Returns the ids registered. Never throws.
 */
export function registerStoredMaps(report?: (problem: string) => void): string[] {
  try {
    const { maps, bad } = loadStoredMaps();
    if (bad.length) report?.(bad[0]);
    for (const msg of bad) console.warn('Skipping stored map', msg);
    for (const [id, map] of Object.entries(maps)) registerMap(id, () => structuredClone(map));
    return Object.keys(maps);
  } catch {
    return [];
  }
}
