/** DUBWISE 88.8: roots and dub. The bass has the tune, the rest is echo. */
import { song } from '../../../src/index';

export const rustwaterSkank = song({
  id: 'rustwater-skank', title: 'Rustwater Skank', key: 'G minor', bpm: 84,
  play: {
    swing: 0.18, basslineTone: 'finger', basslineLevel: 1.15, comp: 0.7, compTone: 'skank', compPan: 0.25, lead: 0.55, leadTone: 'melodica', leadVibrato: 0.4, counter: 0.44, counterTone: 'organ',
    echo: 0.4, feedback: 0.6, space: 0.34, room: 2.6, sends: { comp: [0.1, 0.45], melody: [0.1, 0.35], drums: [0.15, 0.04] },
  },
  beats: {
    // One drop: nothing on the one.
    a: 'beater ........x....... 1, stick ....o...x....... .75, closed x.xox.xox.xox.xo .32 @0.2',
    b: 'beater ........x....... 1, crack ........x....... .6, stick ....o...x..o.... .6, closed x.xox.xox.xox.xo .34 @0.2, bongo ..x...x...x..xx. .24 @-0.35',
    f: 'beater ........x....... 1, timbale x..x..x...x.x.xx .5 @-0.2, crack ............x.x. .6',
    r: 'timbale ......x.x.xxx... .5 @-0.2, crack ............x... .7',
  },
  parts: {
    roll: { with: '', chords: 'Gm', beat: 'r' },
    verse: {
      with: '', chords: 'Gm | Cm | Gm | D7 | Gm | Cm | Eb | D7', bass: '1---..1-3-..5--- | 1-..5-..8-5-3--- | ....1-1-3-5-1--- | 1---..3-5---b---', beat: 'a', fill: 'f', comp: '....x.......x...',
      lead: "5 - - 4 3 - 1 - | 4 - - - - - . . | 5 - - 7 5 - 3 - | #7 - - - . . . . | 1' - - 7 5 - 3 - | 4 - - 5 6 - 4 - | 3 - - 1 3 - 5 - | 4 - - - - - . .",
    },
    lift: {
      with: '', chords: 'Eb | F | Gm | Gm | Eb | F | Dm | D7', bass: '1---5---8---5--- | 1---5-..3-..b---', beat: 'b', fill: 'f', comp: '....x.x.....x.x.',
      counter: ". . . . 1' - 1' - | . . . . 2' - 2' - | . . . . 3' - 2' 1' | 5 - - - . . . . | . . . . 1' - 1' - | . . . . 2' - 4' - | 1' - 7 - 5 - 4 - | #7, - - - . . . .",
    },
    dub: { with: '', chords: 'Gm | Cm | Gm | D7', bass: '1---..1-3-..5--- | 1-..5-..8-5-3--- | ....1-1-3-5-1--- | ................', beat: 'a', fill: 'f', comp: '....x........... | ................ | ............x... | ................', lead: ". . . . . . . . | 5 - . . . . . . | . . . . . . . . | 1' - . . . . . ." },
  },
  form: 'roll verse lift dub verse dub lift',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 65, size: 3 },
});

export const echoDock = song({
  id: 'echo-dock', title: 'Echo Dock', key: 'A dorian', bpm: 80,
  play: {
    basslineTone: 'sub', basslineLevel: 1.05, comp: 0.6, compTone: 'organ', compPan: -0.2, lead: 0.5, leadTone: 'trumpet', leadVibrato: 0.3, counter: 0.3, counterTone: 'whistle', pad: 0.16, padTone: 'organ',
    echo: 0.5, echoBeats: 0.75, feedback: 0.7, space: 0.4, room: 3, lofi: 0.08, sends: { comp: [0.15, 0.8], melody: [0.2, 0.6], drums: [0.2, 0.07] },
  },
  beats: {
    // Steppers: the kick on every beat.
    a: 'punch x...x...x...x... .85, stick ....x.......x... .6, closed ..x...x...x...x. .36 @0.2, shaker xoxoxoxoxoxoxoxo .16 @-0.3',
    b: 'punch x...x...x...x... .9, crack ....x.......x... .6, open ..x...x...x...x. .24 @0.2, cow ...x.......x.... .16 @-0.4',
    f: 'punch x...x...x...x... .85, crack ....x..x..x.x.xx .6, tom ........x.x..... .6 @-0.3',
    d: 'punch x.......x....... .8, triangle ....x........... .2 @0.4, stick ............x... .5',
  },
  parts: {
    dock: { with: 'pad', chords: 'Am7 | Am7 | D7 | D7', bass: '1-1-..8-7-5-..1- | 1-1-............', beat: 'd', fill: 'f', comp: '..x............. | ................' },
    steps: {
      with: '', chords: 'Am7 | Am7 | D7 | D7 | Am7 | Am7 | Em7 | Em7', bass: '1-1-..8-7-5-..1- | 1-1-..5-7-8-..5-', beat: 'a', fill: 'f', comp: '..x...x...x...x.',
      lead: "1' - - - . . 7 1' | 5 - - - . . . . | 3' - - - . . 2' 1' | 6 - - - . . . . | . . 1' - 2' - 3' - | 2' - 1' - 7 - 5 - | 7 - - - 5 - 7 - | 2' - - - . . . .",
    },
    horns: {
      with: '', chords: 'F^7 | G | Am7 | Am7 | F^7 | G | Em7 | Am7', bass: '1-1-..5-8-5-..3-', beat: 'b', fill: 'f', comp: '..x...x...x...x.',
      lead: "3' . 3' . 3' - 1' - | 2' . 2' . 2' - 7 - | 1' - - - - - . . | . . . . . . . . | 3' . 3' . 3' - 5' - | 4' . 2' . 7 - 5 - | 7 - 1' - 2' - 7 - | 1' - - - - - . .",
      counter: '. . . . . . . . | . . . . . . . . | 5 - - - 3 - 5 - | 7 - - - . . . . ',
    },
    echo: { with: 'pad', chords: 'Am7 | Am7 | D7 | D7', bass: '................ | ................ | 1-1-..8-7-5-..1- | 1-1-............', beat: 'd', fill: 'f', lead: "1' - . . . . . . | . . . . . . . . | 3' - . . 1' - . . | . . . . . . . ." },
  },
  form: 'dock steps horns echo steps horns dock',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 63, size: 3 },
});

export const harbourFog = song({
  id: 'harbour-fog', title: 'Harbour Fog', key: 'F minor', bpm: 86,
  play: {
    swing: 0.2, basslineTone: 'finger', basslineLevel: 1.1, comp: 0.55, compTone: 'clean', compPan: 0.3, lead: 0.56, leadTone: 'soft', leadVibrato: 0.4, leadGlide: 0.09, counter: 0.4, counterTone: 'keys', pad: 0.34, padTone: 'hollow', brightness: 0.6,
    echo: 0.46, echoBeats: 0.75, feedback: 0.62, space: 0.5, room: 4.2, bells: 0.5, bellTone: 'glass', sends: { comp: [0.3, 0.5], drums: [0.25, 0.05] },
  },
  beats: {
    a: 'beater ........x....... 1, stick ....x.......x... .55, shaker x.xox.xox.xox.xo .26 @0.25',
    b: 'beater x.......x....... .95, stick ....x..o....x... .6, shaker x.xox.xox.xox.xo .28 @0.25, conga ...x..x....x..x. .3 @-0.3, congalow x.......x....... .3 @-0.15',
    f: 'beater ........x....... 1, congalow x..x..x.x..x.x.. .4 @-0.2, stick ....x.......x.xx .55',
  },
  parts: {
    fog: { with: 'pad', chords: 'Fm | Eb | Db^7 | C7', bells: "1' - - - - - - - | . . . . 7 - - - | 1' - - - - - - - | . . . . 5 - - -", comp: '....x---........' },
    verse: {
      with: 'pad', chords: 'Fm | Eb | Db^7 | C7 | Fm | Eb | Db^7 | C7', bass: '..1-1---5---3-1- | ..1-1---5---....', beat: 'a', fill: 'f', comp: '....x---....x---',
      lead: "5 - - - 1' - 7 - | 5 - - 4 3 - . . | 6 - - - 5 - 3 - | 5 - - - - - . . | 3' - - - 1' - 7 - | 2' - - 1' 7 - 5 - | 1' - - 6 5 - 3 - | #7, - - - - - . .",
    },
    walk: {
      with: 'pad', chords: 'Bbm7 | Fm | Bbm7 | Fm | Db^7 | Eb | Fm | C7', bass: '1-..3-..5-..6-..', beat: 'b', fill: 'f', comp: '..x-..x-..x-..x-',
      counter: "4' - 3' 1' 6 - . . | 5 - 3 - 1 - . . | 4 - 6 - 1' - 3' - | 1' - - - 5 - . . | 3' - 1' - 6 - 5 - | 7 - 2' - 4' - 2' - | 1' - 5 - 3 - 1 - | 2 - - - 4 - . .",
    },
  },
  form: 'fog verse walk verse fog walk verse',
  octaves: { lead: 4, counter: 5, bells: 5 }, comps: { centre: 62, size: 3 },
});

export const heavyBassline = song({
  id: 'heavy-bassline', title: 'Heavy Bassline', key: 'D minor', bpm: 82,
  play: {
    basslineTone: 'reese', basslineLevel: 1.15, comp: 0.62, compTone: 'stab', compPan: 0.15, lead: 0.42, leadTone: 'organ', leadVibrato: 0.6, counter: 0.44, counterTone: 'bell', duck: 0.35, duckRelease: 0.3,
    echo: 0.44, echoBeats: 0.5, feedback: 0.66, space: 0.36, room: 2.2, grit: 0.1, sends: { comp: [0.2, 0.7], drums: [0.18, 0.06] },
  },
  beats: {
    a: 'boom x.........x..... 1, crack ........x....... .85, closed ..x...x...x...x. .34 @0.2, stick ......o......x.. .4 @-0.3',
    b: 'boom x..x......x..... 1, crack ........x....... .88, closed x.xxx.xxx.xxx.xx .28 @0.2, open ..............x. .24, cow ......x......x.. .16 @-0.4',
    f: 'boom x.........x..... 1, crack ........x..x.xxx .8, timbale ..x..x..x....... .45 @0.3',
    z: 'boom x............... 1, impact x............... .4',
  },
  parts: {
    drop: { with: 'crash', chords: 'Dm | Dm | Dm | Dm', bass: '1--1..8-7--5..3- | 4--4..3-1------- | 1--1..8-7--5..3- | 5--5..4-3-..1---', beat: 'a', fill: 'f' },
    skank: {
      with: '', chords: 'Dm | Dm | Bb | Am | Dm | Dm | Gm | A7', bass: '1--1..8-7--5..3- | 4--4..3-1------- | 1--1..5-3--1..5- | 1--1..5-8--5..b-', beat: 'a', fill: 'f', comp: '....x.......x...',
      lead: ". . 1' . 1' . 7 . | 5 - - - . . . . | . . 1' . 1' . 3' . | 2' - - - . . . . | . . 1' . 1' . 7 . | 5 - 4 - 3 - 1 - | . . 4 . 4 . 6 . | 5 - - - #7 - - -",
    },
    alarm: {
      with: 'crash', chords: 'Dm | Eb | Dm | Eb | Dm | Eb | F | A7', bass: '1-1-..1---1-3-5-', beat: 'b', fill: 'f', comp: 'x-....x-....x-..',
      counter: "1' - 5 - 1' - 5 - | b2' - 6 - b2' - 6 - | 1' - 5 - 3' - 1' - | b2' - - - . . . . | 5' - 3' - 1' - 5 - | b2' - 6 - 4' - 6 - | 5' - 3' - 7 - 5 - | #7 - - - 5' - - -",
    },
    hole: { with: '', chords: 'Dm | Dm', beat: 'z', bass: '1--------------- | ............1.b.', comp: '........x....... | ................' },
  },
  form: 'drop skank alarm hole drop skank alarm',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 60, size: 3 },
});
