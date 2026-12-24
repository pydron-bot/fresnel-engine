/**
 * Writing a piece of music as a lead sheet (`src/audio/songSheet.ts`): chord symbols, scale degrees, a bass pattern on
 * the chord and named beats, laid out in sections. `song()` spells it out as the `MusicDef` that
 * `ProceduralMusicEngine` plays and the music editor opens, and refuses a bar that doesn't add up.
 *
 * ```ts
 * const def = song({
 *   id: 'demo', title: 'Demo', key: 'A minor', bpm: 112,
 *   play: { pad: 0.5, basslineTone: 'fm', lead: 0.6, leadTone: 'saw' },
 *   beats: { a: 'punch x...x...x...x... .9, clap ....x.......x... .6, closed ..x...x...x...x. .4 @0.2' },
 *   parts: { verse: { with: 'pad', chords: 'Am | F^7 | C G/B | Em7', bass: '1.1.1.1.1.1.1.8.', lead: "5 - 3 1 2 - . . | 1 - - - . . . .", beat: 'a' } },
 *   form: 'verse verse',
 * });
 * ```
 */
import { KIT_DRUMS, type KitDrum } from './bandKit';
import { degreeMidi, midiNote, parseChord, parseKey, voiceChord, type ChordSymbol } from './chords';
import { DRUMS, type Drum } from './drums';
import type { MusicBar, MusicDef, MusicDrum, MusicScoreSection } from './musicTypes';

export interface SongPart {
  /** Bars between `|`; two or four chords in a bar share it; an empty bar holds the chord before. */
  chords: string;
  /**
   * A bar (or a run of bars between `|`, repeated) of steps on the chord: `1` its root, `8` an octave up, `3 5 7` its
   * own, `2 4 6` above the root, `l` the fifth below, `b` / `a` a semitone below / above the next chord's root,
   * `-` held, `.` silent.
   */
  bass?: string;
  /** The rhythm instrument's steps (`MusicBar.comp`), a run of bars repeated. */
  comp?: string;
  /** Scale degrees (`5 - b3 1' . 7,`): 4, 8 or 16 to a bar, a run of bars repeated. */
  lead?: string;
  counter?: string;
  bells?: string;
  /** Which beat, and which one instead in the last bar. */
  beat?: string;
  fill?: string;
  /** Which of `pad choir bass arp pulse crash` play; what is written out above always does. */
  with?: string;
}

export interface SongSheet {
  id: string;
  title: string;
  key: string;
  bpm: number;
  /** `4/4`, `3/4`, or `12/8`, whose `bpm` counts dotted quarters. */
  meter?: '4/4' | '3/4' | '12/8';
  use?: MusicDef['use'];
  /** Instruments, levels and effects. */
  play: Partial<MusicDef>;
  /** `kick x... .9, closed x.x. .4 @-0.3`: a drum, its steps, its level and where it sits. */
  beats?: Record<string, string>;
  parts: Record<string, SongPart>;
  form: string;
  /** The octave the tonic of `lead`, `counter` and `bells` is in (5, 5, 5), the middle of the pad's and the rhythm instrument's chords, and how many notes they have. */
  octaves?: { lead?: number; counter?: number; bells?: number };
  pads?: { centre?: number; size?: number };
  comps?: { centre?: number; size?: number };
}

const SOUNDS: ReadonlySet<string> = new Set([...DRUMS, ...KIT_DRUMS]);

/** Read a beat: `kick x...x... .9, hat x.x.x.x. .3 @0.2`. */
export function parseBeat(text: string, where = 'beat'): MusicDrum[] {
  return text.split(',').map((line) => {
    const [sound, ...rest] = line.trim().split(/\s+/);
    if (!SOUNDS.has(sound)) throw new Error(`${where}: no drum '${sound}'`);
    const out: MusicDrum = { sound: sound as Drum | KitDrum, steps: '', level: 0.7 };
    for (const w of rest) {
      if (/^[xXoO.-]+$/.test(w)) out.steps += w;
      else if (/^@-?[\d.]+$/.test(w)) out.pan = Number(w.slice(1));
      else if (/^[\d.]+$/.test(w)) out.level = Number(w);
      else throw new Error(`${where}: can't read '${w}'`);
    }
    if (!out.steps) throw new Error(`${where}: '${sound}' has no steps`);
    return out;
  });
}

/** One token per sixteenth: a bar written in quarters or eighths, spelled out. */
function spread(tokens: string[], steps: number, where: string): string[] {
  const n = steps / tokens.length;
  if (!Number.isInteger(n)) throw new Error(`${where}: ${tokens.length} steps don't fill a bar of ${steps}`);
  return tokens.flatMap((t) => [t, ...Array<string>(n - 1).fill(t === '.' ? '.' : '-')]);
}
const barsOf = (text: string): string[] => text.split('|').map((b) => b.trim());

/** Notes to `parsePhrase` text for each bar of `len` steps; a note held over the bar line keeps its whole length. */
function phrases(grid: string[], len: number): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (let at = 0; at < grid.length; at += len) {
    const words: string[] = [];
    let any = false;
    for (let i = at; i < at + len; i++) {
      if (grid[i] === '-') {
        // Held from the bar before: already counted there.
        words.push(any ? '-' : '.');
        continue;
      }
      if (grid[i] !== '.') any = true;
      words.push(grid[i]);
    }
    if (any) for (let i = at + len; i < grid.length && grid[i] === '-' && words[words.length - 1] !== '.'; i++) words.push('-');
    while (words.length && words[words.length - 1] === '.') words.pop();
    out.push(any ? words.join(' ') : undefined);
  }
  return out;
}

const third = (c: ChordSymbol): number => c.intervals.find((i) => i >= 3 && i <= 5) ?? 4;
const fifth = (c: ChordSymbol): number => (c.intervals.includes(6) ? 6 : c.intervals.includes(8) ? 8 : 7);
const seventh = (c: ChordSymbol): number => c.intervals.find((i) => i >= 9 && i <= 11) ?? (third(c) === 4 ? 9 : 10);
/** The lowest root a bass plays: E1. */
const LOW = 28;
const rootOf = (pc: number): number => LOW + ((((pc - LOW) % 12) + 12) % 12);

function bassNote(ch: string, c: ChordSymbol, next: ChordSymbol, where: string): string {
  if (ch === '-' || ch === '.') return ch;
  const root = rootOf(c.bass);
  // Over a slash chord the pattern sits on the bass note; thirds and sevenths still belong to the chord.
  const chordRoot = rootOf(c.root);
  const on: Record<string, () => number> = {
    1: () => root, 8: () => root + 12, 3: () => chordRoot + third(c), 5: () => chordRoot + fifth(c), 7: () => chordRoot + seventh(c),
    2: () => chordRoot + 2, 4: () => chordRoot + 5, 6: () => chordRoot + 9, l: () => root - 5,
    b: () => near(rootOf(next.bass), root) - 1, a: () => near(rootOf(next.bass), root) + 1,
  };
  if (!on[ch]) throw new Error(`${where}: no bass step '${ch}'`);
  return midiNote(on[ch]());
}
/** The octave of `n` nearest `to`. */
const near = (n: number, to: number): number => {
  while (n - to > 6) n -= 12;
  while (to - n > 6) n += 12;
  return n;
};

/** Spell a sheet out as a mood the engine plays. */
export function song(s: SongSheet): MusicDef {
  const key = parseKey(s.key);
  if (!key) throw new Error(`${s.id}: no key '${s.key}'`);
  const measure = s.meter === '3/4' || s.meter === '12/8' ? 12 : 16;
  const chordBars: Record<string, string[][]> = {};
  let most = 1;
  for (const [name, p] of Object.entries(s.parts)) {
    chordBars[name] = barsOf(p.chords).map((b) => b.split(/\s+/).filter(Boolean));
    for (const b of chordBars[name]) most = Math.max(most, b.length === 3 ? 4 : b.length);
  }
  const len = measure / most;
  if (!Number.isInteger(len) || len < 4) throw new Error(`${s.id}: ${most} chords don't fit a bar of ${measure}`);

  let lastPad: number[] | undefined, lastComp: number[] | undefined;
  const score: MusicScoreSection[] = [];
  for (const [name, p] of Object.entries(s.parts)) {
    const at = `${s.id}/${name}`;
    const bars = chordBars[name];
    // The chord at the start of each engine bar, and the symbol where it changes.
    const chords: ChordSymbol[] = [];
    const starts: (string | null)[] = [];
    bars.forEach((b, i) => {
      if (b.length && most % b.length) throw new Error(`${at} bar ${i + 1}: ${b.length} chords next to a bar of ${most}`);
      for (let k = 0; k < most; k++) {
        const symbol = b.length && k % (most / b.length) === 0 ? b[k / (most / b.length)] : null;
        const c = symbol ? parseChord(symbol) : chords[chords.length - 1];
        if (!c) throw new Error(`${at} bar ${i + 1}: no chord '${symbol ?? ''}'`);
        chords.push(c);
        starts.push(symbol);
      }
    });
    const steps = bars.length * measure;
    const looped = (text: string, split: (bar: string) => string[]): string[] => {
      const run = barsOf(text).map((b, i) => spread(split(b), measure, `${at} bar ${i + 1} '${b}'`));
      if (bars.length % run.length) throw new Error(`${at}: ${run.length} bars don't go into ${bars.length}`);
      return Array.from({ length: bars.length }, (_, i) => run[i % run.length]).flat();
    };
    const melody = (text: string | undefined, octave: number): (string | undefined)[] | null => {
      if (!text) return null;
      return phrases(looped(text, (b) => b.split(/\s+/).filter(Boolean)).map((w) => {
        if (w === '-' || w === '.') return w;
        const n = degreeMidi(key, w, octave);
        if (n === null) throw new Error(`${at}: no degree '${w}'`);
        return midiNote(n);
      }), len);
    };
    const chars = (b: string): string[] => [...b.replace(/\s/g, '')];
    const lead = melody(p.lead, s.octaves?.lead ?? 5);
    const counter = melody(p.counter, s.octaves?.counter ?? 5);
    const bells = melody(p.bells, s.octaves?.bells ?? 5);
    const line = p.bass
      ? phrases(looped(p.bass, chars).map((ch, i) => bassNote(ch, chords[Math.floor(i / len)], chords[Math.floor(i / len) + 1] ?? chords[0], at)), len)
      : null;
    const comp = p.comp ? looped(p.comp, chars) : null;
    if (comp?.some((c) => !'xXoO-.'.includes(c))) throw new Error(`${at}: comp steps are x, X, o, - and .`);
    for (const b of [p.beat, p.fill]) if (b && !s.beats?.[b]) throw new Error(`${at}: no beat '${b}'`);

    const out: MusicBar[] = [];
    for (let i = 0; i < steps / len; i++) {
      const bar: MusicBar = {};
      const c = chords[i];
      if (starts[i]) {
        lastPad = voiceChord(c, { centre: s.pads?.centre ?? 60, size: s.pads?.size ?? 4, last: lastPad });
        bar.chord = lastPad.map(midiNote).join(' ');
        bar.bass = midiNote(rootOf(c.bass) < 33 ? rootOf(c.bass) + 12 : rootOf(c.bass));
      }
      if (comp) {
        bar.comp = comp.slice(i * len, (i + 1) * len).join('');
        lastComp = voiceChord(c, { centre: s.comps?.centre ?? 60, size: s.comps?.size ?? 4, last: lastComp });
        bar.voicing = lastComp.map(midiNote).join(' ');
      }
      if (lead?.[i]) bar.melody = lead[i];
      if (counter?.[i]) bar.counter = counter[i];
      if (bells?.[i]) bar.bells = bells[i];
      if (line?.[i]) bar.line = line[i];
      const beat = p.fill && i >= steps / len - most ? p.fill : p.beat;
      if (beat) bar.beat = beat;
      out.push(bar);
    }
    score.push({ name, layers: `${p.with ?? ''} bells drums bassline melody counter comp`.trim(), bars: out });
  }
  const names = new Set(Object.keys(s.parts));
  for (const w of s.form.split(/\s+/).filter(Boolean)) if (!names.has(w)) throw new Error(`${s.id}: the form asks for '${w}'`);
  // The rhythm section is written against 1 and sits under the tune.
  const { drums = 1, basslineLevel = 0.7, arp = 0, bells = 0.5, level = 1, ...play } = s.play;
  return {
    swell: 0.3, release: 0.7, pad: 0, padTone: 'warm', brightness: 0.8, bass: 0, bellTone: 'keys', pulse: 0, air: 0,
    echo: 0.25, echoSync: true, space: 0.3, room: 2.2, crash: 0.5, swingAll: true,
    ...play,
    drums: drums * 0.5, basslineLevel: basslineLevel * 0.5, arp: Math.min(1, arp * 2.5), bells: Math.min(1, bells * 1.5), level: level * 3,
    id: s.id, name: s.title, use: s.use ?? 'day', key: s.key, seed: s.play.seed ?? 7,
    pulseRate: s.meter === '12/8' ? s.bpm * 0.75 : s.bpm, barSteps: len, measure: most,
    leadStep: '16ths', counterStep: '16ths', bellStep: '16ths',
    beats: Object.fromEntries(Object.entries(s.beats ?? {}).map(([k, v]) => [k, parseBeat(v, `${s.id}/${k}`)])),
    score, form: s.form,
  };
}

/** One pass through a written piece, seconds. */
export function songSeconds(m: MusicDef): number {
  const len = new Map((m.score ?? []).map((p) => [p.name.toLowerCase(), p.bars.length]));
  const form = (m.form ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  const bars = (form.length ? form : [...len.keys()]).reduce((a, w) => a + (len.get(w) ?? 0), 0);
  return (bars * (m.barSteps ?? 16) * 15) / (m.pulseRate ?? 70);
}
