/** HIGH PASS 90.3: Northpass's own. Wood, wire and breath, and long quiet stretches. */
import { song } from '../../../src/index';

export const larchRoad = song({
  id: 'larch-road', title: 'Larch Road', key: 'D major', bpm: 84,
  play: {
    basslineTone: 'double', basslineLevel: 0.85, comp: 0.5, compTone: 'steel', compPan: 0.2, lead: 0.5, leadTone: 'harmonica', leadVibrato: 0.5, leadGlide: 0.05, counter: 0.85, counterTone: 'steel', bells: 0, echo: 0.1, space: 0.34, room: 2.4,
  },
  beats: {
    a: 'stomp x.......x....... .5, brush ....x.......x... .42, shaker x.o.x.o.x.o.x.o. .16 @0.3',
    b: 'stomp x.......x..x.... .55, brush ....x.......x... .5, tamb ....x.......x... .22 @-0.3, shaker x.o.x.o.x.o.x.o. .18 @0.3',
  },
  parts: {
    pick: {
      with: '', chords: 'D | G/D | D | A7sus4',
      counter: "1, . 5, 3 1 5 3 5, 1, . 5, 3 1 5 3 1 | 1, . 6, 4 1 6 4 1 1, . 6, 4 1 6 4 1 | 1, . 5, 3 1 5 3 5, 1, . 5, 3 1 5 3 1 | 5, . 1 4 2 5 4 1 5, . 1 4 2 5 4 2",
    },
    verse: {
      with: '', chords: 'D | G/D | D | A7sus4 | Bm | G | D/F# | A', beat: 'a', bass: '1-------5-------',
      counter: "1, . 5, 3 1 5 3 5, 1, . 5, 3 1 5 3 1 | 1, . 6, 4 1 6 4 1 1, . 6, 4 1 6 4 1 | 1, . 5, 3 1 5 3 5, 1, . 5, 3 1 5 3 1 | 5, . 1 4 2 5 4 1 5, . 1 4 2 5 4 2 | 6, . 3 1 6, 6 3 1 6, . 3 1 6, 6 3 1 | 4, . 1 4 6, 6 4 1 4, . 1 4 6, 6 4 1 | 3, . 1 3 5, 5 3 1 3, . 1 3 5, 5 3 1 | 5, . 2 5 7, 7 5 2 5, . 2 5 7, 7 5 2",
      lead: "5 - - - 3 - 2 - | 1 - - 2 4 - - - | 3 - - 2 1 - 6, - | 5, - - - - - . . | 6, - 1 - 3 - 5 - | 6 - - 5 4 - 3 - | 5 - - 3 1 - 3 - | 2 - - - - - . .",
    },
    chorus: {
      with: '', chords: 'G | D | Em7 | A | G | D/F# | Em7 | A7sus4', beat: 'b', bass: '1---..1-5---b---', comp: 'x---x-o-x---x-o-',
      lead: "1' - - 7 6 - 4 - | 5 - - - 3 - - - | 4 - - 5 6 - 4 - | 5 - - - - - . . | 1' - - 2' 1' - 6 - | 5 - - 3 1 - 3 - | 4 - 3 - 2 - 6, - | 1 - - - - - . .",
    },
  },
  form: 'pick verse chorus verse chorus pick',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 58, size: 5 },
});

export const firstSnow = song({
  id: 'first-snow', title: 'First Snow on the Ridge', key: 'E minor', bpm: 66,
  play: {
    pad: 0.62, padTone: 'strings', brightness: 0.55, swell: 1.6, release: 2.4, choir: 0.22, choirVowel: 'oo', basslineTone: 'sub', basslineLevel: 0.6, lead: 0.72, leadTone: 'piano', counter: 0.34, counterTone: 'violin', bells: 0.36, bellTone: 'glass',
    air: 0.7, echo: 0.36, echoBeats: 1.5, space: 0.7, room: 5,
  },
  parts: {
    snow: { with: 'pad', chords: 'Em9 | C^9 | G6 | D/F#', lead: "5 . 7 . 2' . 1' . | 7 . 5 . 3 . . . | 5 . 7 . 3' . 2' . | 7 . . . . . . .", bells: "5' - - - - - - - | . . . . . . . . | 7' - - - - - - - | . . . . . . . ." },
    ridge: {
      with: 'pad choir', chords: 'Em9 | C^9 | G6 | D/F# | Am9 | Em9 | C^9 | Bm7', bass: '1---------------',
      lead: "1' - 7 5 3 - 5 - | 7 - 5 3 6, - 3 - | 3' - 2' 7 5 - 7 - | 2' - - - 4 - 7 - | 4 - 1' 3' 5' - 3' - | 2' - 1' - 7 - 5 - | 3 - 5 - 6 - 7 - | 2 - - - 4 - - -",
      counter: "5 - - - - - - - | 3 - - - - - 5 - | 7 - - - - - - - | 4 - - - - - 2 - | 1' - - - - - - - | 7 - - - 5 - - - | 6 - - - - - 5 - | 7 - - - - - - -",
    },
    hush: { with: 'pad', chords: 'C^9 | D6 | Em9 | Em9', bells: "3' - - - 7 - - - | 4' - - - 7 - - - | 5' - - - 2' - - - | . . . . . . . .", counter: "3 - - - 5 - - - | 4 - - - - - - - | 5 - - - - - - - | . . . . . . . ." },
  },
  form: 'snow ridge hush ridge snow',
  octaves: { lead: 4, counter: 4, bells: 5 }, pads: { centre: 57 },
});

export const rangersWaltz = song({
  id: 'rangers-waltz', title: "Ranger's Waltz", key: 'G major', bpm: 132, meter: '3/4',
  play: {
    basslineTone: 'double', basslineLevel: 1, comp: 0.62, compTone: 'nylon', compPan: 0.2, lead: 0.55, leadTone: 'violin', leadVibrato: 0.5, leadGlide: 0.03, counter: 0.7, counterTone: 'banjo', echo: 0.05, space: 0.26, room: 1.6,
  },
  beats: {
    a: 'brush ....x...x... .5, stomp x........... .4',
    b: 'brush ....x...x... .54, stomp x........... .5, tamb ....x...x... .2 @0.3, stick ..........x. .2',
  },
  parts: {
    vamp: { with: '', chords: 'G | C | G | D7', bass: '1---........', comp: '....x---x---', beat: 'a' },
    a: {
      with: '', chords: 'G | C | G | D7 | G | C | D7 | G', bass: '1---........ | l---........', comp: '....x---x---', beat: 'a',
      lead: "5 - 6 - 7 - | 1' - - - 6 - | 7 - 5 - 3 - | 2 - - - - - | 5 - 6 - 7 - | 1' - 2' - 3' - | 2' - 7 - 4 - | 5 - - - - . ",
    },
    b: {
      with: '', chords: 'Em | Bm | C | G | Am7 | G/B | C | D7', bass: '1---....5---', comp: '....x---x---', beat: 'b',
      lead: "3' - - 2' 1' - | 7 - - - 5 - | 1' - - 7 6 - | 5 - - - - - | 4 - 6 - 1' - | 2' - 7 - 5 - | 3' - 1' - 6 - | 2' - - - - . ",
      counter: "3 . 6 1' 3' 1' | 5 . 7 2' 5' 2' | 1 . 4 6 1' 6 | 5 . 7 2' 5' 2' ",
    },
    pickin: {
      with: '', chords: 'G | C | G | D7 | G | C | D7 | G', bass: '1---....5---', comp: '....x---x---', beat: 'b',
      counter: "5 6 5 3 1 3 5 1' 7 5 3 5 | 1' 7 6 4 1 4 6 1' 3' 1' 6 4 | 7 5 3 5 7 2' 1' 7 5 3 1 3 | 2 4 6 7 1' 7 6 4 2 7, 6, 7, | 1 3 5 1' 7 5 3 5 7 2' 7 5 | 1' 3' 4' 3' 1' 6 4 6 1' 6 4 1 | 2 4 6 1' 7 6 4 2 7, 2 4 7 | 5 - 3 - 1 - - - . . . . ",
    },
  },
  form: 'vamp a a b pickin a b a',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 59, size: 4 },
});

export const campfireRadio = song({
  id: 'campfire-radio', title: 'Campfire Radio', key: 'A mixolydian', bpm: 92,
  play: {
    basslineTone: 'double', basslineLevel: 0.95, comp: 0.75, compTone: 'steel', compPan: -0.2, lead: 0.52, leadTone: 'whistle', leadVibrato: 0.35, leadGlide: 0.05, counter: 0.6, counterTone: 'banjo', pad: 0.2, padTone: 'organ', swing: 0.14, echo: 0.1, space: 0.28, room: 2,
  },
  beats: {
    a: 'stomp x.......x....... .85, clap ....x.......x... .4, tamb ..o.x.o...o.x.o. .2 @0.3',
    b: 'stomp x.....x.x....... .9, clap ....x.......x... .46, tamb x.o.x.o.x.o.x.o. .24 @0.3, snap ....x.......x... .3 @-0.3',
    f: 'stomp x.x.x.x.x.x.x.x. .7, clap ....x.......x.xx .44',
  },
  parts: {
    strum: { with: '', chords: 'A | G | D | A', comp: 'x---x-xo.oxoxoxo', beat: 'a', fill: 'f' },
    verse: {
      with: '', chords: 'A | G | D | A | A | G | D | E', bass: '1---....5---..b-', comp: 'x---x-xo.oxoxoxo', beat: 'a', fill: 'f',
      lead: "3 . 3 4 5 - 3 - | 2 - - 1 7, - . . | 4 . 4 5 6 - 4 - | 5 - - 3 1 - . . | 3 . 3 4 5 - 1' - | 7 - - 5 4 - 2 - | 4 . 4 3 2 - 1 - | 2 - - - - - . .",
    },
    chorus: {
      with: 'pad', chords: 'D | A | G | A | D | A | G | A', bass: '1---5---8---5-b-', comp: 'x-xox-xox-xox-xo', beat: 'b', fill: 'f',
      lead: "6 - - 4 1' - 6 - | 5 - - 3 5 - . . | 7 - - 6 4 - 2 - | 3 - - - - - . . | 6 - - 4 1' - 2' - | 3' - - 1' 5 - 3 - | 4 - - 3 2 - 7, - | 1 - - - - - . .",
      counter: "4 6 1' 6 4 6 1' 6 | 3 5 1' 5 3 5 1' 5 | 2 4 7 4 2 4 7 4 | 1 3 5 3 1 3 5 1' ",
    },
  },
  form: 'strum verse chorus strum verse chorus chorus',
  octaves: { lead: 5, counter: 4 }, comps: { centre: 57, size: 5 },
});
