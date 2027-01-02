/** Curbside's set pieces: the title, the menus, After Hours, and the short stings the score answers events with. */
import { SCALES, midiNote, parseKey, song, type MusicDef, type ScaleName } from '../../../src/index';

/** The title: the City's tune (1 5 7 5 4) with its collar up. */
export const TITLE = song({
  id: 'title', title: 'Curbside', key: 'D minor', bpm: 104, use: 'title',
  play: {
    pad: 0.42, padTone: 'warm', brightness: 0.85, basslineTone: 'fm', basslineLevel: 0.8, duck: 0.4, comp: 0.42, compTone: 'muted', compPan: 0.3, lead: 0.5, leadTone: 'trumpet', leadVibrato: 0.35, counter: 0.4, counterTone: 'super',
    arp: 0.16, arpTone: 'pluck', arpRate: '16ths', arpMode: 'updown', arpGate: 0.35, arpBright: 0.7, echo: 0.32, space: 0.42, room: 3,
  },
  beats: {
    a: 'punch x.....x...x..... .85, gated ....x.......x... .58, closed x.xxx.xxx.xxx.xx .26 @0.2',
    b: 'punch x.....x.x.x..... .92, gated ....x.......x... .68, closed x.xxx.xxx.xxx.xx .3 @0.2, open ......x.......x. .2 @-0.2, tamb ....x.......x... .28 @-0.3',
    f: 'punch x.....x...x..... .85, gated ....x..x..x.xxxx .6, tom ........x..x.... .55 @-0.3',
    c: 'closed ..x...x...x...x. .2 @0.2, snap ....x.......x... .34',
  },
  parts: {
    street: { with: 'pad arp', chords: 'Dm9 | Bb^7 | Gm9 | A7sus4', beat: 'c', fill: 'f', bass: '1--------------- | 1---------------' },
    tune: {
      with: 'pad arp', chords: 'Dm9 | Bb^7 | Gm9 | A7sus4 | Dm9 | Bb^7 | Gm9 | A7', bass: '1..1..1.1..1.5b.', beat: 'a', fill: 'f', comp: 'x.xx..xxx.xx..x.',
      lead: "1 - 5 - 7 - 5 4 | 5 - - - - - . . | 4 - 1' - 3' - 2' 1' | 2' - - - 7 - . . | 1 - 5 - 7 - 5 4 | 5 - - 3 1' - - - | 7 - 6 - 4 - 6 - | 5 - - - #7 - - -",
    },
    big: {
      with: 'pad arp crash', chords: 'Bb | C | Dm | F | Bb | C | A7sus4 | A7', bass: '1.1.8.1.1.1.8.b.', beat: 'b', fill: 'f', comp: 'x.xx..xxx.xx..x.',
      lead: "4 - 1' - 3' - 1' - | 2' - - - 4' - 2' - | 1' - 5' - 7' - 5' 4' | 5' - - - 3' - - - | 4' - 3' - 1' - 3' - | 2' - - 4' 5' - - - | 4' - - - 2' - - - | #7' - - - 5' - - -",
      counter: '6 - - - - - - - | 7 - - - - - - - | 1 - - - 5 - - - | 3 - - - 5 - - - | 6 - - - - - - - | 7 - - - 2 - - - | 4 - - - - - - - | 5 - - - - - - - ',
    },
  },
  form: 'street tune big street',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 62, size: 3 },
});

/** Behind the pause sheet and the menus: the same room with the band sent home. */
export const MENU = song({
  id: 'menu', title: 'Parked', key: 'D minor', bpm: 84, use: 'title',
  play: { pad: 0.4, padTone: 'soft', basslineTone: 'finger', basslineLevel: 0.7, comp: 0.55, compTone: 'rhodes', compPan: -0.15, counter: 0.28, counterTone: 'keys', lead: 0, swing: 0.2, echo: 0.36, space: 0.42, room: 3, lofi: 0.1 },
  beats: { a: 'beater x.......x....... .42, brush ....x.......x... .42, closed x.xox.xox.xox.xo .16 @0.2' },
  parts: {
    a: { with: 'pad', chords: 'Dm9 | Bb^7 | Gm9 | A7sus4', bass: '1-----5-..1-....', comp: 'x-----o-x---....', beat: 'a' },
    b: { with: 'pad', chords: 'Dm9 | Bb^7 | Gm9 | A7sus4 | Dm9 | F6 | Eb^7 | A7sus4', bass: '1-----5-..1-....', comp: 'x-----o-x---....', beat: 'a', counter: "1 . 5 . 7 . 5 . | 3 . . . . . . . | 4 . 6 . 1' . 6 . | 5 . . . . . . . | 1 . 5 . 7 . 1' . | 5 . . . 3 . . . | b2 . 4 . 6 . 1' . | 2' . . . 5 . . ." },
  },
  form: 'a b',
  octaves: { counter: 5 }, comps: { centre: 60, size: 4 },
});

/** After Hours: the night circuit. Two in the morning, nobody else on the road. */
export const AFTER_HOURS = song({
  id: 'after-hours', title: 'After Hours', key: 'E minor', bpm: 128, use: 'night',
  play: {
    pad: 0.4, padTone: 'warm', brightness: 0.7, basslineTone: 'synth', basslineLevel: 0.85, duck: 0.65, duckRelease: 0.22, arp: 0.24, arpTone: 'saw', arpRate: '16ths', arpMode: 'updown', arpOctaves: 2, arpGate: 0.35, arpBright: 0.55,
    lead: 0.46, leadTone: 'super', leadGlide: 0.06, counter: 0.36, counterTone: 'glass', comp: 0.4, compTone: 'stab', compPan: -0.2, echo: 0.34, space: 0.38, room: 2.6, sends: { comp: [0.15, 0.4] },
    overlays: { drive: 'chase', driveLevel: 0.47, ostinato: '1311131113111315', ostinatoTone: 'saw', ostinatoLevel: 0.5, ostinatoShift: 0, pulse: 0.4 },
  },
  beats: {
    a: 'punch x...x...x...x... .98, clap ....x.......x... .5, closed ..x...x...x...x. .36 @0.2',
    b: 'punch x...x...x...x... 1, clap ....x.......x... .56, open ..x...x...x...x. .32 @0.2, closed xxxxxxxxxxxxxxxx .2 @-0.2, ride x...x...x...x... .2 @-0.3',
    f: 'punch x...x...x...x... .98, clap ....x..x..x.xxxx .5, tom ........x..x..x. .5 @-0.3',
    c: 'closed ..x...x...x...x. .26 @0.2',
    chase: 'crack ....x.......x..o .6, tom ..x..x..x..x..x. .4 @-0.3, cow x..x..x...x.x... .16 @0.35',
  },
  parts: {
    line: { with: 'arp', chords: 'Em | Em | C^7 | D', bass: '..11..11..11..11', beat: 'a', fill: 'f' },
    tune: {
      with: 'arp pad crash', chords: 'Em9 | C^9 | G | D | Em9 | C^9 | Am9 | B7sus4', bass: '..11..11..11..5b', beat: 'b', fill: 'f',
      lead: "5 - - - 7 - 1' - | 7 - - - 5 - 3 - | 5 - - - 7 - 3' - | 2' - - - - - . . | 5' - - - 3' - 2' - | 7 - - 1' 7 - 5 - | 4 - 5 - 7 - 1' - | 1' - - - 7 - 5 - ",
    },
    lamps: { with: 'pad arp', chords: 'C^9 | D6 | Em9 | Em9', beat: 'c', fill: 'f', bass: '1---------------', counter: "3' - - - 7 - - - | 2' - - - 5 - - - | 5' - - - 2' - - - | 1' - - - - - - - " },
    stabs: { with: 'arp', chords: 'Em9 | Em9 | C^9 | D6', bass: '..11..11..11..11', beat: 'b', fill: 'f', comp: 'x..x..x...x..x.. | ................' },
  },
  form: 'line tune stabs lamps tune stabs',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 62, size: 4 },
});

export const STINGS = ['pass', 'fail', 'stamp', 'wasted', 'busted', 'countdown', 'go', 'cash', 'heat', 'clear', 'nearmiss', 'event', 'crossing'] as const;
export type StingName = (typeof STINGS)[number];

interface StingSheet {
  /** Bars of the piece it lands on that it lasts, and the chords under it, as degrees of the key: `1m 6 57 1`. */
  bars: number;
  chords: string;
  play: Partial<MusicDef>;
  beat?: string;
  bass?: string;
  comp?: string;
  lead?: string;
  counter?: string;
  with?: string;
  octave?: number;
  /** How far it pushes the music under it down, and what grid it waits for, sixteenths. */
  duck: number;
  grid: number;
}

/** In the key of whatever is playing. `1` is its home chord, `4 5 6 b2` and so on what grows on those degrees. */
const SHEETS: Record<StingName, StingSheet> = {
  pass: { bars: 2, chords: '6 | 1!', play: { comp: 0.75, compTone: 'horns', basslineTone: 'finger', basslineLevel: 0.9, lead: 0.5, leadTone: 'trumpet', bells: 0 }, beat: 'beater x..x..x.x....... .8, crack ..............xx .5', comp: 'x..x..x-........ | X-------........', bass: '1..1..1-..5-7-8- | 1-------........', lead: "3 . . 3 . . 5 - - - 6 - 7 - 1' - | 5' - - - - - - - - - - - . . . .", duck: 0.8, grid: 4 },
  fail: { bars: 2, chords: '4 | 1', play: { comp: 0.55, compTone: 'horns', basslineTone: 'sub', basslineLevel: 1, lead: 0.5, leadTone: 'sax', leadGlide: 0.1 }, beat: 'boom x............... .8, tom ....x...x...x... .5', comp: 'x---x---x------- | X-----------....', bass: '1---1---1---b--- | 1-----------....', lead: '5 - - - 4 - - - 3 - - - 2 - - - | 1 - - - - - - - - - - - . . . .', duck: 0.8, grid: 4 },
  stamp: { bars: 1, chords: '1', play: { bells: 0.9, bellTone: 'glass', lead: 0.5, leadTone: 'bell', counter: 0 }, beat: 'triangle x...x........... .5, snap x............... .5', lead: "1 3 5 1' . . 5' - - - - - . . . .", duck: 0.4, grid: 2, octave: 5 },
  wasted: { bars: 2, chords: 'b2 | 1', play: { pad: 0.7, padTone: 'brass', swell: 0.08, release: 2.2, basslineTone: 'reese', basslineLevel: 0.6, lead: 0.6, leadTone: 'fuzz', leadGlide: 0.3, space: 0.4 }, beat: 'impact x............... .6, taiko ........x....... .4', bass: '1--------------- | 1---------------', lead: '4 - - - 3 - - - 2 - - - b2 - - - | 1 - - - - - - - - - - - - - - -', with: 'pad', duck: 1, grid: 1 },
  busted: { bars: 2, chords: '5 | 1', play: { comp: 0.7, compTone: 'organ', basslineTone: 'finger', basslineLevel: 1, lead: 0.48, leadTone: 'harmonica' }, beat: 'crack x.x.x.x.xxxxxxxx .5, beater x............... .9', comp: 'x-------x------- | X-----------....', bass: '1-------5---b--- | 1-----------....', lead: '5 - 5 - 5 - 4 - 2 - - - #7, - - - | 1 - - - - - - - . . . . . . . .', duck: 1, grid: 2 },
  countdown: { bars: 1, chords: '1', play: { lead: 0.6, leadTone: 'square' }, beat: 'stick x............... .8, closed x............... .4', lead: '5 - - . . . . . . . . . . . . .', duck: 0.35, grid: 1, octave: 5 },
  go: { bars: 1, chords: '1', play: { comp: 0.7, compTone: 'stab', lead: 0.55, leadTone: 'super', basslineTone: 'synth', basslineLevel: 1 }, beat: 'punch x..x..x......... .95, crash x............... .4', comp: 'x..x..X-----....', bass: '1..1..8-----....', lead: "5 . . 7 . . 1' - - - - - . . . .", duck: 0.6, grid: 2, octave: 5 },
  cash: { bars: 1, chords: '1', play: { lead: 0.42, leadTone: 'keys' }, lead: "5 . 1' . 3' - - - . . . . . . . .", duck: 0.15, grid: 1, octave: 5 },
  heat: { bars: 1, chords: 'b2,1', play: { comp: 0.75, compTone: 'horns', basslineTone: 'reese', basslineLevel: 1 }, beat: 'taiko x.......x.x.x... .5, impact x............... .5', comp: 'X-----..X---....', bass: '1-------1-------', duck: 0.5, grid: 4 },
  clear: { bars: 2, chords: '4 | 1!', play: { pad: 0.6, padTone: 'soft', swell: 0.2, release: 1.6, lead: 0.5, leadTone: 'keys' }, lead: "6 - - - 5 - - - 3 - - - 5 - - - | 1' - - - - - - - . . . . . . . .", with: 'pad', duck: 0.5, grid: 4 },
  nearmiss: { bars: 1, chords: '1', play: { lead: 0.34, leadTone: 'pulse', echo: 0.5 }, beat: 'closed x.x............. .4', lead: "5 1' . . . . . . . . . . . . . .", duck: 0, grid: 1, octave: 5 },
  event: { bars: 2, chords: '1 | b7', play: { pad: 0.55, padTone: 'choir-oo', swell: 0.3, release: 1.6, bells: 0, lead: 0.5, leadTone: 'bell', counter: 0 }, beat: 'taiko x............... .35, triangle x...x...x....... .3', lead: "5 . . 6 . . 1' - - - 5' - - - . . | 4' - - - - - - - . . . . . . . .", with: 'pad', duck: 0.4, grid: 2, octave: 5 },
  crossing: { bars: 2, chords: '4 | 5', play: { pad: 0.75, padTone: 'strings', swell: 0.6, release: 2.6, lead: 0.4, leadTone: 'flute' }, beat: 'taiko x............... .4', lead: "1 - - - 4 - - - 5 - - - 1' - - - | 2' - - - - - - - - - - - . . . .", with: 'pad', duck: 0.35, grid: 4 },
};

/** The key's own triad on a degree; `!` turns it major (a last chord that lifts), `b2` and `b7` borrow from next door. */
function chordOn(word: string, key: { tonic: number; scale: ScaleName }): string {
  const m = /^(b?)([1-7])(!?)$/.exec(word)!;
  const scale = SCALES[key.scale], i = Number(m[2]) - 1;
  if (m[1]) {
    const flat = m[2] === '7' ? 10 : 1;
    return midiNote(60 + key.tonic + flat).replace(/-?\d+$/, '');
  }
  const root = scale[i], third = (scale[(i + 2) % 7] - root + 12) % 12, fifth = (scale[(i + 4) % 7] - root + 12) % 12;
  const name = midiNote(60 + key.tonic + root).replace(/-?\d+$/, '');
  // The fifth of a minor key is played major, as a cadence wants.
  if (m[3] || (m[2] === '5' && third === 3)) return name;
  return name + (third === 4 ? '' : fifth === 6 ? 'dim' : 'm');
}

const made = new Map<string, MusicDef>();
/** A sting in `key` at `bpm`, to be laid over whatever is playing. */
export function sting(name: StingName, keyText: string, bpm: number): MusicDef {
  // Under a fast piece it keeps its own pace: two of the piece's beats to one of its own.
  const pace = bpm > 150 ? bpm / 2 : bpm < 70 ? bpm * 2 : bpm;
  const id = `sting-${name}-${keyText.replace(' ', '-')}-${Math.round(pace)}`;
  const have = made.get(id);
  if (have) return have;
  const key = parseKey(keyText) ?? parseKey('D minor')!;
  const s = SHEETS[name];
  const chords = s.chords.split('|').map((b) => b.trim().split(',').map((w) => chordOn(w, key)).join(' ')).join(' | ');
  const def = song({
    id, title: name, key: keyText, bpm: pace,
    play: { echo: 0.2, space: 0, ...s.play }, beats: s.beat ? { a: s.beat } : {},
    parts: { a: { chords, with: s.with ?? '', beat: s.beat ? 'a' : undefined, bass: s.bass, comp: s.comp, lead: s.lead, counter: s.counter } },
    form: 'a', octaves: { lead: s.octave ?? 4 }, comps: { centre: 60, size: 3 },
  });
  made.set(id, def);
  return def;
}
/** The drums of all stings, to have ready before the first. */
export const stingDrums = (): Set<string> => new Set(STINGS.flatMap((name) => Object.values(sting(name, 'D minor', 120).beats ?? {}).flat().map((track) => track.sound)));

export const stingDuck = (name: StingName): number => SHEETS[name].duck;
export const stingGrid = (name: StingName): number => SHEETS[name].grid;
export const stingSeconds = (name: StingName, def: MusicDef): number => (SHEETS[name].bars * 240) / (def.pulseRate ?? 120);
