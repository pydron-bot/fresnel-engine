/**
 * What each piece is turned up or down by so that they all come out equally loud, measured by
 * `scripts/curbside-music.mjs --write-levels` (`levels.json`: trim in decibels, and a stamp of the piece it was
 * measured on; `tests/curbsideMusic.test.ts` fails when a piece has changed since).
 */
import type { MusicDef } from '../../../src/index';
import data from './levels.json';

export interface PieceLevel {
  trim: number;
  stamp: string;
}
export const LEVELS: Readonly<Record<string, PieceLevel | undefined>> = data;

/** Changes when anything in a piece that can be heard does. */
export function stampOf(m: MusicDef): string {
  let h = 2166136261;
  for (const ch of JSON.stringify({ ...m, level: 1 })) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}

const done = new WeakMap<MusicDef, MusicDef>();
/** `m` at its measured level. The same object every time. `as`: another piece's id to go by (a sting in another key). */
export function levelled(m: MusicDef, as = m.id!): MusicDef {
  let out = done.get(m);
  if (!out) {
    const trim = LEVELS[as]?.trim ?? 0;
    done.set(m, (out = { ...m, level: m.level * 10 ** (trim / 20) }));
  }
  return out;
}
