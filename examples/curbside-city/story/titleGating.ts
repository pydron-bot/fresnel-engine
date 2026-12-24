/**
 * 1:1 port of Original Curbside's title gating & side-mode unlock rules (`src/game/opening.ts:144-177`).
 *
 * On a fresh City save:
 * - `CHARACTER` and `HOW TO PLAY` (`extras`) stay hidden until the cold open (`s1-wrongstop`) is passed
 *   (or any job / side-mode unlock exists).
 * - `OBSERVE` (`observe`) stays hidden until past the cold open, or anytime `testTools` is enabled.
 * - `CHAOS RUN` (`sideModes`) stays hidden until `s2-noise` ("MAKE SOME NOISE") is passed or `'sideModes'` is unlocked.
 *
 * On maps with no opening / gate job (Low Key, Northridge, Test Lake): all three are open from the start.
 */
import { isPlaceId, placeFor, PLACES } from '../places/index';

export const CITY_OPENING_JOB = PLACES.city.story.openingJob!;
export const CITY_SIDE_MODES_AFTER = PLACES.city.story.sideModesAfter!;
export const SIDE_MODES_UNLOCK = 'sideModes';

export interface TitleGatingSave {
  opening?: boolean;
  missions?: readonly string[];
  unlocks?: readonly string[];
}

export interface TitleOffer {
  /** CHARACTER and HOW TO PLAY on the title screen. */
  extras: boolean;
  /** OBSERVE on the title screen and pause menu. */
  observe: boolean;
  /** CHAOS RUN (and side modes: frenzies, races, exports, taxi fares). */
  sideModes: boolean;
}

export interface TitleGatingMapConfig {
  /** Map id (`places/ids.ts`). Defaults to `'city'`. */
  mapId?: string;
  /** Override the map's opening job id (`null` = no cold open). */
  openingJob?: string | null;
  /** Override the job id that opens side modes (`null` = open from start). */
  sideModesAfter?: string | null;
}

function resolveJobs(cfg?: TitleGatingMapConfig): { openingJob: string | null; sideModesAfter: string | null } {
  // (A map nobody knows opens everything.)
  const own = !cfg?.mapId || isPlaceId(cfg.mapId) ? placeFor(cfg?.mapId).story : { openingJob: null, sideModesAfter: null };
  const openingJob = cfg && 'openingJob' in cfg ? (cfg.openingJob ?? null) : own.openingJob;
  const sideModesAfter = cfg && 'sideModesAfter' in cfg ? (cfg.sideModesAfter ?? null) : own.sideModesAfter;
  return { openingJob, sideModesAfter };
}

/** Are Chaos Run, frenzies, races, exports and taxi fares open (`src/game/opening.ts:145`)? */
export function sideModesOpen(save: TitleGatingSave, cfg?: TitleGatingMapConfig): boolean {
  const { sideModesAfter } = resolveJobs(cfg);
  if (sideModesAfter === null) return true;
  const missions = save.missions ?? [];
  const unlocks = save.unlocks ?? [];
  return missions.includes(sideModesAfter) || unlocks.includes(SIDE_MODES_UNLOCK);
}

/** Has this save passed the cold open (`src/game/opening.ts:160`)? */
export function pastOpening(save: TitleGatingSave, cfg?: TitleGatingMapConfig): boolean {
  const { openingJob } = resolveJobs(cfg);
  if (openingJob === null) return true;
  const missions = save.missions ?? [];
  return Boolean(save.opening) || missions.length > 0 || sideModesOpen(save, cfg);
}

/** What the title offers past PLAY, world links, MY MAPS and SETTINGS (`src/game/opening.ts:174`). */
export function titleOffer(save: TitleGatingSave, testTools: boolean, cfg?: TitleGatingMapConfig): TitleOffer {
  const past = pastOpening(save, cfg);
  return {
    extras: past,
    observe: past || Boolean(testTools),
    sideModes: sideModesOpen(save, cfg),
  };
}
