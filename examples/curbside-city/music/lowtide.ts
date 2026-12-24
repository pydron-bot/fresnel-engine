/** LOW TIDE: coastline chill. Hands on skins and strings, plenty of air. */
import { song } from '../../../src/index';

export const marinaDusk = song({
  id: 'marina-dusk', title: 'Marina Dusk', key: 'C major', bpm: 94,
  play: {
    pad: 0.42, padTone: 'soft', basslineTone: 'finger', basslineLevel: 0.8, comp: 0.75, compTone: 'nylon', compPan: 0.2, lead: 0.62, leadTone: 'kalimba', counter: 0.34, counterTone: 'flute',
    swing: 0.12, echo: 0.36, space: 0.46, room: 3.4, duck: 0.12,
  },
  beats: {
    a: 'beater x.......x....... .7, stick ....x.......x... .42 @-0.1, shaker xoxoxoxoxoxoxoxo .26 @0.3, conga ..x...o...x..o.x .38 @-0.3, congalow ........o..x.... .4 @-0.2',
    b: 'beater x.....x.x....... .74, stick ....x.......x... .46 @-0.1, shaker xoxoxoxoxoxoxoxo .28 @0.3, conga ..x...o...x..o.x .4 @-0.3, congalow ........o..x.... .42 @-0.2, triangle x.......o....... .18 @0.4',
    f: 'beater x.......x....... .7, bongo ..x.x.xx.x.xx.x. .34 @0.3, congalow x..x....x....x.. .4 @-0.2, shaker xoxoxoxoxoxoxoxo .26 @0.3',
    c: 'shaker xoxoxoxoxoxoxoxo .22 @0.3',
  },
  parts: {
    intro: { with: 'pad', chords: 'C^9 | Am9 | F^9 | G13', comp: 'x---..o-x---o-..', beat: 'c', fill: 'f' },
    a: {
      with: 'pad', chords: 'C^9 | Am9 | F^9 | G13 | C^9 | Am9 | Dm9 | G13', bass: '1-----5-1---..b-', comp: 'x---..o-x---o-..', beat: 'a', fill: 'f',
      lead: "5 . 7 1' . 7 5 - | . . 3 5 . 6 5 - | 3 . 5 6 . 5 3 - | 2 - - - . . 5, 7, | 1 . 3 5 . 7 1' - | . . 3' 2' . 1' 7 - | 1' - 6 - 4 - 3 - | 2 - - - - - . .",
    },
    b: {
      with: 'pad', chords: 'F^9 | Em7 | Dm9 | G13 | F^9 | Em7 | Am9 | Bb^7', bass: '1---1-5-..5-8-b-', comp: '..x---o-..x---o-', beat: 'b', fill: 'f',
      counter: "3' - - - 1' - 6 - | 7 - - - 5 - - - | 4 - - 5 6 - 1' - | 7 - - - 2' - - - | 3' - - 4' 3' - 1' - | 2' - - - 7 - 5 - | 1' - - - 3' - - - | 4' - - - 2' - - -",
    },
    float: { with: 'pad', chords: 'Bb^7 | F^9 | C^9 | C^9', bass: '1-------l-------', beat: 'c', fill: 'f', comp: 'x-------x-------', lead: "2 . 4 . 6 . 1' . | 3' . 1' . 6 . 5 . | 7 . 5 . 3 . 2 . | 1 - - - . . . ." },
  },
  form: 'intro a b a float b a',
  octaves: { lead: 5, counter: 4 }, comps: { centre: 59, size: 5 },
});

export const saltSpray = song({
  id: 'salt-spray', title: 'Salt Spray', key: 'D dorian', bpm: 98,
  play: {
    basslineTone: 'double', basslineLevel: 0.95, comp: 0.62, compTone: 'nylon', compPan: -0.25, lead: 0.55, leadTone: 'flute', leadVibrato: 0.4, leadGlide: 0.04, counter: 0.42, counterTone: 'keys', pad: 0.2, padTone: 'strings', brightness: 0.6,
    echo: 0.2, space: 0.36, room: 1.8,
  },
  beats: {
    // Bossa nova: the stick keeps the clave, the brush the eighths.
    a: 'beater x..xx..xx..xx..x .5, stick x..x..x...x..x.. .42 @0.15, brush x.x.x.x.x.x.x.x. .34 @-0.15',
    b: 'beater x..xx..xx..xx..x .54, stick x..x..x...x..x.. .46 @0.15, ride x.xxx.x.x.xxx.x. .24 @-0.2, shaker xoxoxoxoxoxoxoxo .18 @0.3',
    f: 'beater x..xx..x........ .54, stick x..x..x...x.xxxx .46 @0.15, brush x.x.x.x.xxxxxxxx .36 @-0.15',
  },
  parts: {
    head: {
      with: '', chords: 'Dm9 | G13 | Dm9 | G13 | Bb^7 | A7#9 | Dm9 | A7#9', bass: '1--55--51--55--b', comp: 'x-.x-.x-..x-.x-. | .x-.x-.x-..x-.x-', beat: 'a', fill: 'f',
      lead: "5 - - 4 5 - 7 - | 6 - - 5 3 - 2 - | 5 - - 4 5 - 1' - | 2' - - - - - . . | 3' - 1' - 7 - 5 - | b6 - - 5 #7 - 5 - | 5 - - - 4 - 3 - | 2 - - - . . . .",
    },
    bridge: {
      with: 'pad', chords: 'Gm9 | C13 | F^9 | Bb^7 | Em7b5 | A7b9 | Dm9 | D7#9', bass: '1--55--51--55--b', comp: 'x--.x--.x-..x--.', beat: 'b', fill: 'f',
      lead: "4' - - 3' 1' - 4 - | 5 - - 6 7 - 2' - | 5' - - 4' 3' - 5 - | b6 - - 7 1' - 3' - | 4' - 2' - b6 - 5 - | b6 - 7 - 5 - #7, - | 1 - - - 5 - - - | #3 - - - . . . . ",
    },
    keys: {
      with: '', chords: 'Dm9 | G13 | Dm9 | G13', bass: '1--55--51--55--b', comp: 'x-.x-.x-..x-.x-.', beat: 'b', fill: 'f',
      counter: ". 5 7 1' 2' . 1' 7 5 . 4 5 . 3 1 . | . . 2 3 6 . 5 3 2 - 3 - 7, - . . | 1 3 5 7 2' - 1' - 5' - 4' 3' 1' - 7 - | 6 - 5 - 3 - 2 - 7, - - - . . . .",
    },
  },
  form: 'head head bridge keys keys head',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 58, size: 4 },
});

export const pelicanDrift = song({
  id: 'pelican-drift', title: 'Pelican Drift', key: 'A major', bpm: 90,
  play: {
    pad: 0.36, padTone: 'glass', basslineTone: 'sub', basslineLevel: 0.72, comp: 0.55, compTone: 'clean', compPan: -0.3, lead: 0.5, leadTone: 'whistle', leadGlide: 0.08, leadVibrato: 0.35, counter: 0.6, counterTone: 'steel',
    duck: 0.3, echo: 0.42, echoBeats: 0.75, space: 0.48, room: 3.6, swing: 0.1, sends: { comp: [0.2, 0.4], counter: [0.1, 0.1] },
  },
  beats: {
    a: 'boom x.....x...x..... .72, brush ....x.......x... .7, closed ..x...x...x...x. .2 @0.3, tamb ......x.......x. .16 @-0.35',
    b: 'boom x.....x...x..... .76, clap ....x.......x... .34, brush ....x.......x... .6, shaker x.xox.xox.xox.xo .24 @0.3',
    f: 'boom x.....x...x...x. .72, brush ....x..x....x.xx .7, triangle x............... .2 @0.3',
  },
  parts: {
    pick: { with: '', chords: 'A^7 | F#m7 | D^7 | E9sus4', counter: "1 5 3 7 5 3 1' 5 | 6, 3 1 5 3 1 6 5 | 4, 1 6, 3 1 6, 4 3 | 5, 2 7, 4 2 6 5 2" },
    verse: {
      with: 'pad', chords: 'A^7 | F#m7 | D^7 | E9sus4 | A^7 | F#m7 | Bm7 | E9sus4', bass: '1-----1-..5---b-', beat: 'a', fill: 'f',
      counter: "1 5 3 7 5 3 1' 5 | 6, 3 1 5 3 1 6 5 | 4, 1 6, 3 1 6, 4 3 | 5, 2 7, 4 2 6 5 2 | 1 5 3 7 5 3 1' 5 | 6, 3 1 5 3 1 6 5 | 2 6, 4 1 6 4 1' 6 | 5, 2 7, 4 2 6 5 2",
    },
    tune: {
      with: 'pad', chords: 'D^7 | C#m7 | Bm9 | A^7 | D^7 | C#m7 | Bm9 | E9sus4', bass: '1---..1-5---8---', comp: '..x---..o---x---', beat: 'b', fill: 'f',
      lead: "3' - - 1' 6 - 5 - | 7 - - - 5 - - - | 6 - - 5 4 - 2 - | 3 - - - - - . . | 3' - - 4' 3' - 1' - | 2' - - 7 5 - 7 - | 1' - - 6 4 - 6 - | 5 - - - - - . .",
    },
    sky: { with: 'pad', chords: 'F^7 | G6 | A^7 | A^7', bass: '1---------------', comp: 'x-------o-------', lead: "b3' - - - 1' - - - | 2' - - - b7 - - - | 1' - - - 5 - - - | . . . . . . . ." },
  },
  form: 'pick verse tune verse sky tune pick',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 64, size: 4 },
});

export const lighthouseBeam = song({
  id: 'lighthouse-beam', title: 'Lighthouse Beam', key: 'G major', bpm: 96, meter: '3/4',
  play: {
    pad: 0.5, padTone: 'choir-oo', basslineTone: 'sub', basslineLevel: 0.62, arp: 0.34, arpTone: 'marimba', arpMode: 'updown', arpRate: '8ths', arpOctaves: 1, arpGate: 0.7, lead: 0.62, leadTone: 'piano', counter: 0.36, counterTone: 'violin',
    echo: 0.4, echoBeats: 1, space: 0.55, room: 4, swell: 1,
  },
  beats: {
    a: 'boom x........... .6, triangle ....x....... .12 @0.4, brush ....x...x... .4',
    b: 'boom x.......x... .62, brush ....x...x... .46, shaker x.o.x.o.x.o. .24 @0.3',
  },
  parts: {
    beam: { with: 'pad arp', chords: 'G^7 | Em9 | C^9 | D7sus4' },
    a: {
      with: 'pad arp', chords: 'G^7 | Em9 | C^9 | D7sus4 | G^7 | Bm7 | C^9 | D7sus4', bass: '1-------5---', beat: 'a',
      lead: "3 - 5 - 7 - | 5 - - - 2 - | 3 - 5 - 1' - | 7 - 6 - 5 - | 3 - 5 - 7 - | 2' - - - 7 - | 5 - 3 - 2 - | 1 - - - - - ",
    },
    b: {
      with: 'pad arp', chords: 'C^9 | G/B | Am9 | D7sus4 | Eb^7 | F6 | G^7 | G^7', bass: '1-----5-8---', beat: 'b',
      lead: "5' - - 3' 1' - | 2' - - 7 5 - | 3 - 5 - 1' - | 6 - - - 5 - | b7 - - 5 b3' - | 2' - - 1' 4 - | 5 - - - - - | . . . . . .", counter: "5 - - - - - | 7 - - - - - | 1' - - - - - | 4 - - - - - | b3' - - - - - | 1' - - - - - | 7 - - - - - | . . . . . .",
    },
  },
  form: 'beam a b a b beam',
  octaves: { lead: 4, counter: 4 },
});
