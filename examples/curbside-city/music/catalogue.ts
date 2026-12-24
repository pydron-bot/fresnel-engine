/** Every piece of music in Curbside by id, for the tools and tests that check it (`scripts/curbside-music.mjs`). */
import type { MusicDef } from '../../../src/index';
import { AFTER_HOURS, MENU, STINGS, TITLE, sting } from './cues';
import { PLACE_THEMES } from './places';
import { ALL_STATIONS } from './stations';

export function allMusic(): Record<string, MusicDef> {
  const all = [
    ...ALL_STATIONS.flatMap((s) => s.tracks.map((t) => t.music)),
    ...Object.values(PLACE_THEMES).flatMap((moods) => Object.values(moods)),
    TITLE, MENU, AFTER_HOURS,
    ...STINGS.map((name) => ({ ...sting(name, 'D minor', 126), id: `sting-${name}` })),
  ];
  return Object.fromEntries(all.map((m) => [m.id!, m]));
}
