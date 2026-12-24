/**
 * The score. One tune in six-eight, D minor, that everything grows out of: alone on a piano over the title, driven
 * by low strings and drums in the storm, held back to a few bells while searching in the dark, and in D major when
 * everyone is home. The engine's MusicDirector plays it live, so a cue costs a few kilobytes and follows the game:
 * see `Score` in sound.ts for which layers sound when.
 */
import type { MusicBar, MusicDef } from 'fresnel-engine';

const THEME: MusicBar[] = [
  { chord: 'D3 A3 F4', bass: 'D2', melody: 'A4 - D5 - - E5' },
  { melody: 'F5 - E5 D5 - -' },
  { chord: 'Bb2 F3 D4', bass: 'Bb1', melody: 'D5 - F5 - - G5' },
  { melody: 'A5 - - - G5 F5' },
  { chord: 'G2 D3 Bb3', bass: 'G1', melody: 'G5 - - F5 - D5' },
  { chord: 'C3 G3 E4', bass: 'C2', melody: 'E5 - - C5 - D5' },
  { chord: 'A2 E3 C4', bass: 'A1', melody: 'E5 - - - D5 C5' },
  { chord: 'D3 A3 D4', bass: 'D2', melody: 'D5 - - - - -' },
];
/** The answer: lower, and it doesn't settle. */
const REPLY: MusicBar[] = [
  { chord: 'F3 C4 A4', bass: 'F2', melody: 'C5 - A4 - - C5' },
  { melody: 'D5 - C5 A4 - -' },
  { chord: 'C3 G3 E4', bass: 'C2', melody: 'G4 - A4 - - C5' },
  { melody: 'E5 - - D5 - -' },
  { chord: 'Bb2 F3 D4', bass: 'Bb1', melody: 'D5 - - F5 - E5' },
  { chord: 'G2 D3 Bb3', bass: 'G1', melody: 'D5 - Bb4 - - G4' },
  { chord: 'A2 E3 C#4', bass: 'A1', melody: 'A4 - - B4 - C#5' },
  { chord: 'A2 E3 G3', bass: 'A1', melody: 'E5 - - - - -' },
];
const DAWN: MusicBar[] = [
  { chord: 'D3 A3 F#4', bass: 'D2', melody: 'A4 - D5 - - E5' },
  { melody: 'F#5 - E5 D5 - -' },
  { chord: 'G2 D3 B3', bass: 'G1', melody: 'D5 - G5 - - A5' },
  { melody: 'B5 - - - A5 G5' },
  { chord: 'B2 F#3 D4', bass: 'B1', melody: 'A5 - - F#5 - D5' },
  { chord: 'G2 D3 B3', bass: 'G1', melody: 'E5 - - D5 - B4' },
  { chord: 'A2 E3 C#4', bass: 'A1', melody: 'A4 - - D5 - E5' },
  { chord: 'D3 A3 F#4', bass: 'D2', melody: 'D5 - - - - -' },
];
const bells = (bars: MusicBar[], notes: string[]): MusicBar[] => bars.map((b, i) => ({ ...b, bells: notes[i % notes.length] }));
const silent = (bars: MusicBar[]): MusicBar[] => bars.map(({ melody: _melody, ...b }) => b);

const COMMON = { barSteps: 12, leadStep: '8ths', bellStep: '8ths', scoreThen: 'repeat', echoSync: true } as const;

export const CUES: Record<'title' | 'outbound' | 'storm' | 'search' | 'home' | 'dawn' | 'lanterns', MusicDef> = {
  title: {
    ...COMMON, name: 'Skarv', use: 'title', seed: 3, pulseRate: 62,
    score: [
      { name: 'air', layers: 'pad bass bells', bars: bells(silent(THEME), ['. . D5 . . .', '. . . . A4 .', '. . F5 . . .', '. . . . D5 .']) },
      { name: 'tune', layers: 'pad bass melody', bars: THEME },
      { name: 'reply', layers: 'pad bass melody bells choir', bars: bells(REPLY, ['A5 . . . . .', '. . . . . .', '. . . G5 . .', '. . . . . .']) },
      { name: 'again', layers: 'pad bass melody arp choir', bars: THEME },
    ],
    form: 'air tune reply again', swell: 2.6, release: 4.5, pad: 0.62, padTone: 'strings', brightness: 0.46, bass: 0.7,
    choir: 0.24, choirVowel: 'oo', bells: 0.4, bellTone: 'harp', pulse: 0, lead: 0.85, leadTone: 'piano', arp: 0.34, arpMode: 'updown', arpRate: '8ths', arpTone: 'piano', arpOctaves: 1,
    arpBright: 0.4, air: 0.12, echo: 0.2, space: 0.7, room: 7, level: 1.25,
  },
  outbound: {
    ...COMMON, name: 'Past the buoys', use: 'day', seed: 21, pulseRate: 96,
    score: [
      { name: 'under', layers: 'pad bass arp bassline drums', bars: silent(THEME) },
      { name: 'tune', layers: 'pad bass arp bassline drums melody', bars: THEME },
      { name: 'between', layers: 'pad bass arp bassline drums bells', bars: bells(silent(REPLY), ['F5 . . C5 . .', '. . . . . .', 'E5 . . G5 . .', '. . . . . .']) },
      { name: 'reply', layers: 'pad bass arp bassline drums melody choir', bars: REPLY },
    ],
    form: 'under tune between reply', swell: 1.1, release: 2.2, pad: 0.42, padTone: 'strings', brightness: 0.56, bass: 0.6, bassline: 'x..x..x..x.o', basslineTone: 'strings', basslineLevel: 0.55,
    choir: 0.18, choirVowel: 'ah', bells: 0.34, bellTone: 'marimba', pulse: 0, arp: 0.46, arpMode: 'updown', arpRate: '16ths', arpTone: 'marimba', arpOctaves: 2, arpGate: 0.4, arpBright: 0.55,
    lead: 0.66, leadTone: 'violin', leadVibrato: 0.35, drums: 0.5,
    drumTracks: [
      { sound: 'hand', steps: 'x..o..x..o.o', level: 0.5, pan: -0.15 },
      { sound: 'shaker', steps: 'o.xo.xo.xo.x', level: 0.16, pan: 0.3 },
      { sound: 'thud', steps: 'x.....x.....', level: 0.55 },
    ],
    air: 0.08, echo: 0.16, space: 0.45, room: 4, level: 1.15,
  },
  storm: {
    ...COMMON, name: 'The big ones come in threes', use: 'tension', seed: 33, pulseRate: 122,
    score: [
      { name: 'drive', layers: 'pad bass bassline drums arp', bars: silent(THEME) },
      { name: 'tune', layers: 'pad bass bassline drums arp melody choir crash', bars: THEME },
      { name: 'reply', layers: 'pad bass bassline drums arp melody choir crash', bars: REPLY },
    ],
    form: 'drive tune reply', swell: 0.6, release: 1.4, pad: 0.5, padTone: 'brass', brightness: 0.5, bass: 0.75, bassline: 'x.xx.xx.xx.x', basslineTone: 'strings', basslineLevel: 0.8,
    choir: 0.42, choirVowel: 'ah', bells: 0, bellTone: 'metal', pulse: 0, arp: 0.4, arpMode: 'up', arpRate: '16ths', arpTone: 'bowed', arpOctaves: 2, arpGate: 0.35, arpBright: 0.6,
    lead: 0.72, leadTone: 'violin', leadVibrato: 0.3, drums: 0.95, crash: 0.6,
    drumTracks: [
      { sound: 'taiko', steps: 'x..o..x.oo.x', level: 0.95, pan: -0.1 },
      { sound: 'tom', steps: '...x....x..x', level: 0.5, pan: 0.25 },
      { sound: 'kick', steps: 'x.....x.....', level: 0.7 },
      { sound: 'snare', steps: 'o.oo.oo.oo.x', level: 0.16, pan: 0.12 },
    ],
    air: 0.05, echo: 0.1, space: 0.4, room: 4, level: 1.05,
  },
  search: {
    ...COMMON, name: 'Eleven seconds', use: 'night', seed: 47, pulseRate: 82,
    score: [
      { name: 'dark', layers: 'pad bass bells pulse', bars: bells(silent(THEME), ['D5 . . . . .', '. . . . . .', 'F5 . . . . .', '. . . A5 . .']) },
      { name: 'voices', layers: 'pad bass bells pulse choir drums', bars: bells(silent(REPLY), ['A5 . . . . .', '. . . . . .', 'G5 . . . . .', '. . . . . .']) },
    ],
    form: 'dark voices', swell: 2.8, release: 4, pad: 0.5, padTone: 'hollow', brightness: 0.32, bass: 0.85, choir: 0.4, choirVowel: 'oo', bells: 0.5, bellTone: 'glass', pulse: 0.4, drums: 0.5,
    drumTracks: [{ sound: 'taiko', steps: 'x...........', level: 0.6 }, { sound: 'rim', steps: '......o.....', level: 0.2, pan: 0.4 }],
    air: 0.2, echo: 0.34, space: 0.75, room: 8, level: 1.15,
  },
  home: {
    ...COMMON, name: 'Bring them in', use: 'none', seed: 58, pulseRate: 100,
    score: [
      { name: 'tune', layers: 'pad bass bassline drums melody arp', bars: THEME },
      { name: 'reply', layers: 'pad bass bassline drums melody arp choir', bars: REPLY },
    ],
    form: 'tune reply', swell: 1.2, release: 2.4, pad: 0.6, padTone: 'strings', brightness: 0.56, bass: 0.7, bassline: 'x..x..x..x..', basslineTone: 'strings', basslineLevel: 0.6, choir: 0.34, choirVowel: 'ah',
    bells: 0, bellTone: 'harp', pulse: 0, arp: 0.34, arpMode: 'updown', arpRate: '8ths', arpTone: 'string', arpOctaves: 2, lead: 0.8, leadTone: 'violin', leadVibrato: 0.35, drums: 0.7,
    drumTracks: [{ sound: 'taiko', steps: 'x.....o.....', level: 0.8 }, { sound: 'hand', steps: 'x..o.ox..o.o', level: 0.4, pan: 0.2 }, { sound: 'shaker', steps: 'o.oo.oo.oo.o', level: 0.12, pan: -0.3 }],
    air: 0.06, echo: 0.14, space: 0.5, room: 5, level: 1.12,
  },
  dawn: {
    ...COMMON, name: 'Morning at Skarv', use: 'none', seed: 64, pulseRate: 70,
    score: [
      { name: 'light', layers: 'pad bass bells', bars: bells(silent(DAWN), ['A5 . . . . .', '. . . F#5 . .', 'D6 . . . . .', '. . . B5 . .']) },
      { name: 'tune', layers: 'pad bass melody arp', bars: DAWN },
      { name: 'full', layers: 'pad bass melody arp choir bells drums', bars: bells(DAWN, ['D6 . . . . .', '. . . . . .']) },
    ],
    form: 'light tune full', swell: 2.2, release: 4, pad: 0.66, padTone: 'strings', brightness: 0.62, bass: 0.7, choir: 0.36, choirVowel: 'ah', bells: 0.36, bellTone: 'harp', pulse: 0,
    arp: 0.36, arpMode: 'updown', arpRate: '8ths', arpTone: 'piano', arpOctaves: 2, lead: 0.85, leadTone: 'violin', leadVibrato: 0.35, drums: 0.4, drumTracks: [{ sound: 'thud', steps: 'x.....o.....', level: 0.6 }],
    air: 0.16, echo: 0.2, space: 0.7, room: 7, level: 1.25,
  },
  lanterns: {
    ...COMMON, name: 'Every lantern', use: 'none', seed: 71, pulseRate: 84,
    score: [
      { name: 'one', layers: 'bass bells', bars: bells(silent(DAWN), ['D5 . A4 F#5 . .', '. . E5 D5 . .', 'G5 . D5 B4 . .', '. . A5 G5 . .']) },
      { name: 'some', layers: 'pad bass bells melody', bars: bells(DAWN, ['D5 . . A4 . .', '. . . . . .']) },
      { name: 'all', layers: 'pad bass bells melody choir drums arp', bars: bells(DAWN, ['D6 . . A5 . .', '. . . . . .']) },
    ],
    form: 'one some all', swell: 1.6, release: 3.2, pad: 0.5, padTone: 'organ', brightness: 0.44, bass: 0.7, choir: 0.42, choirVowel: 'ah', bells: 0.5, bellTone: 'kalimba', pulse: 0,
    arp: 0.24, arpMode: 'updown', arpRate: '8ths', arpTone: 'pluck', arpOctaves: 1, lead: 0.75, leadTone: 'flute', leadVibrato: 0.25, drums: 0.45,
    drumTracks: [{ sound: 'hand', steps: 'x..o..x..o.o', level: 0.45, pan: 0.1 }, { sound: 'thud', steps: 'x.....x.....', level: 0.5 }],
    air: 0.1, echo: 0.2, space: 0.6, room: 6, level: 1.2,
  },
};
export type Cue = keyof typeof CUES;
