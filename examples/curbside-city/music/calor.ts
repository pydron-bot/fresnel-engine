/** CALOR 101.7: Palmera's own. Neon on the seafront, a piano in every doorway. */
import { song } from '../../../src/index';

export const palmaNeon = song({
  id: 'palma-neon', title: 'Palma Neon', key: 'B minor', bpm: 120,
  play: {
    pad: 0.4, padTone: 'warm', brightness: 1, basslineTone: 'fm', basslineLevel: 0.85, duck: 0.6, duckRelease: 0.24, comp: 0.46, compTone: 'stab', compPan: 0.2, lead: 0.56, leadTone: 'whistle', leadGlide: 0.06, leadVibrato: 0.3,
    counter: 0.4, counterTone: 'super', bells: 0.42, bellTone: 'marimba', echo: 0.34, space: 0.38, room: 2.6, sends: { comp: [0.2, 0.35] },
  },
  beats: {
    a: 'punch x...x...x...x... .95, clap ....x.......x... .56, open ..x...x...x...x. .3 @0.2, conga ..xo..x...xo..x. .26 @-0.3',
    b: 'punch x...x...x...x... .98, clap ....x.......x... .6, open ..x...x...x...x. .32 @0.2, closed xxoxxxoxxxoxxxox .24 @-0.2, conga ..xo..x...xo..x. .28 @-0.3, timbale ......x.......xx .2 @0.35',
    f: 'punch x...x...x...x... .95, timbale x..x..x..xx.xxxx .4 @0.25, clap ....x.......x... .56',
    c: 'shaker xoxoxoxoxoxoxoxo .24 @0.2, conga ..xo..x...xo..x. .28 @-0.3, snap ....x.......x... .36',
  },
  parts: {
    pier: { with: 'pad', chords: 'Bm9 | G^7 | D^7 | A6', beat: 'c', fill: 'f', bells: "5 . 1' . 3' . 5 . | 3 . 6 . 1' . 3 . | 5 . 7 . 3' . 5 . | 4 . 7 . 2' . 4 ." },
    verse: {
      with: 'pad', chords: 'Bm9 | G^7 | D^7 | A6 | Bm9 | G^7 | Em9 | F#7sus4', bass: '..1...1...1...8. | ..1...1...5...b.', beat: 'a', fill: 'f',
      bells: "5 . 1' . 3' . 5 . | 3 . 6 . 1' . 3 . | 5 . 7 . 3' . 5 . | 4 . 7 . 2' . 4 .",
      lead: "5 - - - - 7 1' - | 3' - - - 1' - . . | 5' - - 3' - 7 - - | 2' - - - - - . . | 5 - - - - 7 1' - | 3' - - 4' - 3' 1' - | 4' - - 3' 1' - 4 - | 5 - - - - - . .",
    },
    chorus: {
      with: 'pad crash', chords: 'G^7 | A6 | F#m7 | Bm9 | G^7 | A6 | Bm9 | Bm9', bass: '1..1..1.1..1..5. | 1..1..1.1..8..b.', beat: 'b', fill: 'f', comp: 'x..x..x...x..x..',
      counter: "3' - - 5' - - 3' - | 2' - - 4' - - 2' - | 7 - - 2' - - 5' - | 1' - - - - - 5 7 | 3' - - 5' - - 6' - | 7' - - 5' - - 4' - | 5' - - - 3' - - - | 1' - - - - - - -",
    },
    dusk: { with: 'pad', chords: 'Em9 | F#7sus4 | G^7 | A6', bass: '1-------........', beat: 'c', fill: 'f', lead: "4 - - - 1' - 7 - | 5 - - - - - 4 - | 3 - - - 6 - 1' - | 2' - - - - - . ." },
  },
  form: 'pier verse chorus dusk verse chorus chorus',
  octaves: { lead: 4, counter: 4, bells: 5 }, comps: { centre: 62, size: 4 },
});

export const avenidaDelMar = song({
  id: 'avenida-del-mar', title: 'Avenida del Mar', key: 'A minor', bpm: 124,
  play: {
    basslineTone: 'finger', basslineLevel: 0.95, comp: 0.5, compTone: 'horns', compPan: 0.15, lead: 0.5, leadTone: 'trumpet', leadVibrato: 0.35, counter: 0.95, counterTone: 'piano', duck: 0.35, duckRelease: 0.18, echo: 0.14, space: 0.24, room: 1.6,
  },
  beats: {
    // Three-two son clave over four to the floor.
    a: 'punch x...x...x...x... .92, claves x..x..x.....x.x. .3 @0.35, shaker xoxoxoxoxoxoxoxo .24 @0.25, conga ..x...oo..x...oo .34 @-0.3, congalow ......x.......xx .3 @-0.2',
    b: 'punch x...x...x...x... .95, clap ....x.......x... .5, claves x..x..x.....x.x. .3 @0.35, open ..x...x...x...x. .28 @0.2, conga ..x...oo..x...oo .36 @-0.3, cow x...x.x.x...x.x. .2 @-0.4, guiro x...x.x.x...x.x. .16 @0.4',
    f: 'punch x...x...x...x... .92, timbale x.xx.xx.xxx.xxxx .4 @0.25, congalow ......x.......x. .3 @-0.2',
    c: 'claves x..x..x.....x.x. .32 @0.35, conga ..x...oo..x...oo .34 @-0.3, stomp x.......x....... .5',
  },
  parts: {
    piano: { with: '', chords: 'Am | Dm | E7 | Am', beat: 'c', fill: 'f', counter: "1' . 5 1' . 3 5 . 1' . 5 1' . 3 5 . | 1' . 6 1' . 4 6 . 1' . 6 1' . 4 6 . | 2' . #7 2' . 5 #7 . 4' . 2' 4' . #7 2' . | 1' . 5 1' . 3 5 . 1' . 1' . 7 . 5 ." },
    verse: {
      with: '', chords: 'Am | Dm | E7 | Am | Am | Dm | E7 | Am', bass: '1-.1..5---.1..8-', beat: 'a', fill: 'f',
      counter: "1' . 5 1' . 3 5 . 1' . 5 1' . 3 5 . | 1' . 6 1' . 4 6 . 1' . 6 1' . 4 6 . | 2' . #7 2' . 5 #7 . 4' . 2' 4' . #7 2' . | 1' . 5 1' . 3 5 . 1' . 1' . 7 . 5 .",
      lead: ". . . . . . . . | . . . . . . . . | . . . . . . . . | . . . . . . . . | 5' - - 3' 1' - 3' - | 4' - - - 1' - . . | 2' - - 4' 3' - 2' - | 1' - - - - - . .",
    },
    coro: {
      with: 'crash', chords: 'F | G | Am | Am | F | G | E7 | E7', bass: '1-.1..5---.1..b-', beat: 'b', fill: 'f', comp: '..x...x.x..x.... | ................',
      counter: "6 . 3 6 . 1' 3' . 6 . 3 6 . 1' 3' . | 7 . 4 7 . 2' 4' . 7 . 4 7 . 2' 4' . | 1' . 5 1' . 3' 5' . 1' . 5 1' . 3' 5' . | 1' . 5 1' . 3' 5' . 7 . 7 . 5 . 5 . | 6 . 3 6 . 1' 3' . 6 . 3 6 . 1' 3' . | 7 . 4 7 . 2' 4' . 7 . 4 7 . 2' 4' . | 5 . 2 5 . #7 2' . 5 . 2 5 . #7 2' . | 4' . 2' 4' . #7 2' . #7 . #7 . 5 . . .",
      lead: "3' . 3' - 1' . 3' - | 4' . 4' - 2' - - - | 5' . 5' - 3' . 1' - | . . . . . . . . | 3' . 3' - 1' . 3' - | 4' . 4' - 5' - - - | 2' - - 4' 2' - #7 - | 5' - - - . . . .",
    },
    timba: { with: '', chords: 'Am | Am | Dm | E7', beat: 'b', fill: 'f', bass: '1...1.1.....1.1.', comp: 'x..x..x.....x.x. | ................' },
  },
  form: 'piano verse coro timba verse coro coro',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 62, size: 3 },
});

export const flamingoMotel = song({
  id: 'flamingo-motel', title: 'Flamingo Motel', key: 'F major', bpm: 102,
  play: {
    pad: 0.42, padTone: 'glass', basslineTone: 'finger', basslineLevel: 0.9, comp: 0.6, compTone: 'clean', compPan: -0.3, lead: 0.52, leadTone: 'sax', leadVibrato: 0.5, leadGlide: 0.07, counter: 0.38, counterTone: 'marimba',
    swing: 0.1, duck: 0.2, echo: 0.32, space: 0.44, room: 3, sends: { comp: [0.15, 0.3], melody: [0.2, 0.25] },
  },
  beats: {
    a: 'punch x......x..x..... .85, gated ....x.......x... .56, closed x.xxx.xxx.xxx.xx .26 @0.2, cow ..x..x....x..x.. .14 @-0.35',
    b: 'punch x......x..x...x. .88, gated ....x.......x... .6, closed x.xxx.xxx.xxx.xx .28 @0.2, conga ..x.o.x...x.ox.. .3 @-0.3, triangle x...x...x...x... .1 @0.4',
    f: 'punch x......x..x..... .85, gated ....x.....x.x.xx .56, tom ......x.x....... .6 @-0.3',
  },
  parts: {
    pool: { with: 'pad', chords: 'Bb^7 | C6 | F^9 | Dm9', comp: 'x---..x-..x---..', counter: "1' . 5 . 3 . 5 . | 2' . 6 . 3 . 6 . | 7 . 5 . 3 . 5 . | 1' . 5 . 3 . 1 ." },
    verse: {
      with: 'pad', chords: 'Bb^7 | C6 | F^9 | Dm9 | Bb^7 | C6 | F^9 | F9', bass: '1--.5-1-..8-5-3-', beat: 'a', fill: 'f', comp: 'x---..x-..x---..',
      lead: "3 - - 4 6 - 5 - | 5 - - - 3 - 2 - | 3 - - - - - 5 6 | 1' - - 6 5 - 3 - | 4 - - 5 6 - 1' - | 2' - - 1' 6 - 5 - | 7 - - 6 5 - 3 - | 5 - - - - - . .",
    },
    hook: {
      with: 'pad crash', chords: 'Gm9 | C9sus4 | Am7 | Dm9 | Gm9 | C9sus4 | F^9 | Db^7', bass: '1--.8-1-..5-3-b-', beat: 'b', fill: 'f', comp: '..x---o-..x---o-',
      lead: "1' - - - 6 - 4 - | 5 - - 6 1' - 2' - | 3' - - 2' 1' - 5 - | 6 - - - 1' - - - | 4' - - 3' 2' - 6 - | 1' - - 2' 3' - 5' - | 3' - - - - - 2' 1' | 1' - - - - - . .",
      counter: '2 . 4 . 6 . 4 . | . . . . . . . . | 5 . 7 . 3 . 7 . | . . . . . . . . ',
    },
  },
  form: 'pool verse hook verse hook pool',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 63, size: 4 },
});

export const medianoche = song({
  id: 'medianoche', title: 'Medianoche', key: 'C# minor', bpm: 94,
  play: {
    basslineTone: 'sub', basslineLevel: 1.05, comp: 0.72, compTone: 'nylon', compPan: 0.15, lead: 0.62, leadTone: 'nylon', counter: 0.34, counterTone: 'flute', pad: 0.24, padTone: 'choir-oo', duck: 0.4, echo: 0.3, echoBeats: 0.75, space: 0.36, room: 2.2, leadVibrato: 0.3,
  },
  beats: {
    // The dembow.
    a: 'boom x...x...x...x... .95, crack ...x..x....x..x. .6, stick ...x..x....x..x. .4 @0.2, closed x.x.x.x.x.x.x.x. .22 @-0.2',
    b: 'boom x...x...x...x... 1, crack ...x..x....x..x. .7, snap ...x..x....x..x. .4 @0.2, closed xoxoxoxoxoxoxoxo .24 @-0.2, cow ............x.x. .16 @0.4, guiro x.......x....... .16 @-0.4',
    f: 'boom x...x...x....... .95, crack ...x..x....xxxxx .6, bongo ........x.xx.x.x .34 @0.3',
    c: 'snap ....x.......x... .36, shaker xoxoxoxoxoxoxoxo .18 @0.3',
  },
  parts: {
    luna: { with: 'pad', chords: 'C#m | A^7 | F#m9 | G#7', beat: 'c', fill: 'f', comp: 'x-----o-x---o---' },
    verse: {
      with: '', chords: 'C#m | A^7 | F#m9 | G#7 | C#m | A^7 | F#m9 | G#7', bass: '1-----1---1-..5- | 1-----1---1-..b-', beat: 'a', fill: 'f', comp: 'x-----o-x---o---',
      lead: "5 . 5 6 5 . 4 3 | 3 - - - . . 1 3 | 4 . 4 5 4 . 3 1 | 2 - - - . . . . | 5 . 5 6 5 . 1' - | 7 - 6 5 3 - . . | 4 - 6 - 1' - 6 - | #7 - - - 5 - . .",
    },
    coro: {
      with: 'pad crash', chords: 'A^7 | B | C#m | E | F#m9 | G#7 | C#m | G#7', bass: '1---..1-1---5---', beat: 'b', fill: 'f', comp: 'x--x--x-x--x--x-',
      lead: "3' - 1' - 5 - 1' - | 2' - 7 - 4 - 7 - | 3' - - 2' 1' - 5 - | 5 - - - 7 - . . | 1' - - 7 6 - 4 - | 2' - - 1' #7 - 5 - | 1' - - - - - . . | . . . . 5 6 #7 2'",
      counter: ". . . . 3' - 5' - | . . . . 4' - 2' - | . . . . 5' - 3' - | . . . . 2' - 7 - ",
    },
    solo: { with: 'pad', chords: 'F#m9 | C#m | G#7 | C#m', bass: '1-------1-------', beat: 'c', fill: 'f', lead: "1' - 6 1' 4' - 3' 1' 6 - 4 6 1' - - - | 5 - 3 5 1' - 7 5 3' - 1' - 5 - - - | #7 - 2' 4' 6' - 5' 4' 2' - #7 - 5 - 4 2 | 1 - 3 - 5 - 1' - 3' - - - . . . ." },
  },
  form: 'luna verse coro solo verse coro coro',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 57, size: 4 },
});
