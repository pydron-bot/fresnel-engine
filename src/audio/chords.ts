/**
 * Chord symbols, scales and voicings (`src/audio/chords.ts`): `Am7`, `F^7`, `G/B` to notes, and scale degrees
 * (`1 b3 5'`) to notes in a key. No audio here.
 */
import { noteMidi } from './notes';

const SHARPS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
/** A MIDI note's name (`61` is `C#4`). */
export const midiNote = (m: number): string => SHARPS[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
} as const;
export type ScaleName = keyof typeof SCALES;

const QUALITIES: Record<string, readonly number[]> = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 69: [0, 4, 7, 9, 14],
  7: [0, 4, 7, 10], '^7': [0, 4, 7, 11], m7: [0, 3, 7, 10], 'm^7': [0, 3, 7, 11], m7b5: [0, 3, 6, 10], dim: [0, 3, 6], dim7: [0, 3, 6, 9], aug: [0, 4, 8],
  9: [0, 4, 7, 10, 14], '^9': [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14], m11: [0, 3, 7, 10, 17], 13: [0, 4, 10, 14, 21],
  '7b9': [0, 4, 7, 10, 13], '7#9': [0, 4, 7, 10, 15], sus2: [0, 2, 7], sus4: [0, 5, 7], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 7, 10, 14], '^7#11': [0, 4, 7, 11, 18],
};

export interface ChordSymbol {
  /** Pitch class of the root, 0 … 11. */
  root: number;
  /** Semitones above the root. */
  intervals: readonly number[];
  /** Pitch class of the bass note. */
  bass: number;
}

/** Read a chord symbol, or `null` if it isn't one: a root, a quality (`m7`, `^7` for a major seventh …) and `/bass`. */
export function parseChord(symbol: string): ChordSymbol | null {
  const m = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(symbol.trim());
  if (!m) return null;
  const intervals = QUALITIES[m[2].replace('maj', '^')];
  if (!intervals) return null;
  const root = noteMidi(m[1] + '4')! % 12;
  return { root, intervals, bass: m[3] ? noteMidi(m[3] + '4')! % 12 : root };
}

/** Where a pitch class falls at or above `from`. */
const above = (pc: number, from: number): number => from + ((((pc - from) % 12) + 12) % 12);

/**
 * A chord's notes near `centre`, `size` of them, moved as little as possible from `last` (the chord before), so a run
 * of chords sounds played by hand. With five or more notes the root is left to the bass, then the fifth.
 */
export function voiceChord(c: ChordSymbol, o: { centre?: number; size?: number; last?: readonly number[] } = {}): number[] {
  const { centre = 60, size = 4, last } = o;
  let tones = [...c.intervals];
  if (tones.length > size && tones.length > 3) tones = tones.filter((i) => i !== 0);
  if (tones.length > size) tones = tones.filter((i) => i !== 7);
  tones = tones.slice(0, size);
  const pcs = tones.map((i) => (c.root + i) % 12);
  let best: number[] = [], least = Infinity;
  for (let k = 0; k < pcs.length; k++) {
    for (const low of [centre - 12, centre - 8, centre - 4]) {
      const notes: number[] = [];
      let at = low;
      for (let j = 0; j < Math.max(size, pcs.length); j++) {
        const n = above(pcs[(k + j) % pcs.length], at);
        notes.push(n);
        at = n + 1;
      }
      const mean = notes.reduce((a, b) => a + b, 0) / notes.length;
      let cost = Math.abs(mean - centre) * (last ? 0.5 : 1);
      if (last) for (const n of notes) cost += Math.min(...last.map((l) => Math.abs(l - n))) * 1.2;
      // A semitone at the bottom of a chord is mud.
      if (notes.length > 1 && notes[1] - notes[0] === 1) cost += 4;
      if (cost < least) {
        least = cost;
        best = notes;
      }
    }
  }
  return best;
}

export interface MusicKey {
  /** Pitch class of the tonic. */
  tonic: number;
  scale: ScaleName;
}

/** `'A minor'`, `'F# dorian'`. */
export function parseKey(text: string): MusicKey | null {
  const [note, scale = 'major'] = text.trim().split(/\s+/);
  const m = noteMidi(note + '4');
  return m === null || !(scale in SCALES) ? null : { tonic: m % 12, scale: scale as ScaleName };
}

/** A degree of a key's scale to a note: `1` is the tonic from C`octave` up, `'` an octave higher, `,` lower, `b`/`#` a semitone. */
export function degreeMidi(key: MusicKey, token: string, octave = 4): number | null {
  const m = /^([b#]?)([1-7])([',]*)$/.exec(token);
  if (!m) return null;
  let n = 12 * (octave + 1) + key.tonic + SCALES[key.scale][Number(m[2]) - 1];
  n += m[1] === 'b' ? -1 : m[1] === '#' ? 1 : 0;
  for (const ch of m[3]) n += ch === "'" ? 12 : -12;
  return n;
}
