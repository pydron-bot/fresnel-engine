/** BREAKNECK 99.1: drum and bass, breakbeat. The drums are the tune. */
import { song } from '../../../src/index';

export const redlineOverpass = song({
  id: 'redline-overpass', title: 'Redline Overpass', key: 'F phrygian', bpm: 162,
  play: {
    pad: 0.34, padTone: 'hollow', brightness: 0.5, basslineTone: 'reese', basslineLevel: 1, duck: 0.35, duckRelease: 0.12, comp: 0.5, compTone: 'stab', compPan: 0.2, lead: 0.42, leadTone: 'fuzz', leadGlide: 0.12,
    counter: 0.3, counterTone: 'glass', echo: 0.3, echoBeats: 1.5, space: 0.3, room: 2, sends: { comp: [0.3, 0.6] },
  },
  beats: {
    a: 'beater x.........x..... 1, crack ....x.......x... .9, closed x.x.x.x.x.x.x.x. .36 @0.2, crack .......o.o.....o .3',
    b: 'beater x.x.......x..... 1, crack ....x..o.o..x..o .92, closed x.xxx.x.x.xxx.x. .34 @0.2, ride x...x...x...x... .3 @-0.3, clank ......x.......x. .14 @0.4',
    f: 'beater x.x...x...x..... 1, crack ....x..x.x.xxxxx .9, tom ........x.x.x.xx .5 @-0.3',
    t: 'ride x.x.x.x.x.x.x.x. .26 @-0.3, stick ....x.......x..o .4 @0.2',
  },
  parts: {
    intro: { with: 'pad', chords: 'Fm | Fm | Gb^7 | Fm | Fm | Fm | Gb^7 | Ebm7', beat: 't', fill: 'f', counter: "1' - - - 5 - - - | . . 6 - 5 - - - | 2' - - - 6 - - - | 5 - - - . . . . " },
    drop: {
      with: 'crash', chords: 'Fm | Fm | Gb | Fm | Fm | Fm | Gb | Ebm', bass: '1-----1-..1-8-1- | 1-----3---1-.... | 1-----1-..1-8-1- | 1---..1-1-5-3-a-', beat: 'a', fill: 'f',
      comp: 'x-...........x-. | ................ | ......x-...x-... | ................',
    },
    drop2: {
      with: 'crash', chords: 'Fm | Fm | Gb | Fm | Fm | Fm | Gb | Ebm', bass: '1-1-..1-8---1-.. | 1---3---1-..7-8- | 1-1-..1-8---1-.. | 1---5-3-1---....', beat: 'b', fill: 'f',
      lead: "1' - - - - - . . | . . 2' - 1' - 7 - | 6 - - - - - 5 - | . . . . . . . . | 1' - - - - - 3' - | 2' - 1' - 7 - 5 - | 6 - - - 2' - - - | 7 - - - . . . .",
    },
    breath: { with: 'pad', chords: 'Db^7 | Ebm7 | Fm9 | Fm9 | Db^7 | Ebm7 | Gb^7 | C7sus4', bass: '1---------------', beat: 't', fill: 'f', counter: "3' - 5 - 1' - 3' - | 2' - 7 - 4 - 2 - | 5 - 1' - 3' - 5' - | 4' - 3' - 1' - 5 - " },
  },
  form: 'intro drop drop2 breath drop drop2',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 58, size: 4 },
});

export const slipstream = song({
  id: 'slipstream', title: 'Slipstream', key: 'A minor', bpm: 168,
  play: {
    pad: 0.44, padTone: 'warm', brightness: 0.75, basslineTone: 'sub', basslineLevel: 0.85, duck: 0.4, duckRelease: 0.16, comp: 0.6, compTone: 'rhodes', compPan: -0.2, lead: 0.5, leadTone: 'flute', leadVibrato: 0.35,
    counter: 0.3, counterTone: 'keys', arp: 0.12, arpTone: 'glass', arpRate: '8ths', arpMode: 'updown', echo: 0.34, space: 0.44, room: 3,
  },
  beats: {
    a: 'beater x.........x..... .9, crack ....x.......x... .72, closed x.o.x.o.x.o.x.o. .3 @0.2, shaker xoxoxoxoxoxoxoxo .2 @-0.3',
    b: 'beater x..x......x..... .92, crack ....x.......x..o .75, ride x.x.x.x.x.x.x.x. .28 @0.25, closed ..o...o...o...o. .24 @-0.2, bongo ......x..x....x. .22 @-0.35',
    f: 'beater x..x......x...x. .92, crack ....x..o.x..xoxx .75, conga ........x.xx.x.x .35 @0.3',
    c: 'shaker xoxoxoxoxoxoxoxo .22 @-0.3, closed ....x.......x... .24 @0.2',
  },
  parts: {
    intro: { with: 'pad arp', chords: 'Am9 | F^9 | C^9 | G6 | Am9 | F^9 | C^9 | G6', beat: 'c', fill: 'f', comp: 'x-----x-----x---', counter: '. . . . . . . . | . . . . . . . . | . . 3 - 5 - 7 - | 6 - - - 5 - - - ' },
    verse: {
      with: 'pad crash', chords: 'Am9 | F^9 | C^9 | G6 | Am9 | F^9 | Dm9 | E7#9', bass: '1-----1---5---8- | 1-----1---3---b-', comp: '..x---..x-----o- | x-----x-....o---', beat: 'a', fill: 'f',
      lead: "5 - - - 3 - 4 - | 5 - - - - - . . | 7 - - - 5 - 4 - | 3 - - - 2 - . . | 5 - - - 3 - 4 - | 1' - - - 7 - 5 - | 4 - - - 3 - 1 - | 2 - - - - - . .",
    },
    lift: {
      with: 'pad arp crash', chords: 'F^9 | G6 | Em7 | Am9 | F^9 | G6 | C^9 | E7', bass: '1---1-1-..5-8-5- | 1---1-1-..5-3-b-', comp: 'x---..x---..x---', beat: 'b', fill: 'f',
      lead: "3' - - 2' 1' - 5 - | 7 - - - 2' - - - | 7 - 5 - 7 - 2' - | 1' - - - - - . . | 3' - - 2' 1' - 3' - | 4' - - - 2' - - - | 3' - 2' - 7 - 5 - | #7 - - - - - . .",
      counter: ". . . . 1' 3' 5' - | . . . . 2' 4' 7' - ",
    },
    dub: { with: 'pad arp', chords: 'Am9 | F^9 | Am9 | F^9', bass: '1---------......', beat: 'c', fill: 'f', comp: 'x---....x---....', counter: "5' - - - 3' - - - | 1' - - - 5 - - - | 7 - 1' - 3' - 5' - | 4' - 3' - 1' - . ." },
  },
  form: 'intro verse lift dub verse lift',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 62, size: 4 },
});

export const threeStarAlley = song({
  id: 'three-star-alley', title: 'Three-Star Alley', key: 'G minor', bpm: 158,
  play: {
    basslineTone: 'square', basslineLevel: 0.95, comp: 0.6, compTone: 'organ', compPan: -0.25, lead: 0.42, leadTone: 'pulse', leadGlide: 0.09, leadVibrato: 0.9, counter: 0.5, counterTone: 'trumpet',
    duck: 0.2, echo: 0.42, echoBeats: 0.75, feedback: 0.55, space: 0.24, room: 1.6, pad: 0, sends: { comp: [0.1, 0.7], counter: [0.15, 0.25] },
  },
  beats: {
    a: 'beater x.x.......xx.... 1, crack ....x..o.o..x..o .95, open ..........x..... .24 @0.2, ride x.x.x.x.x.x.x.x. .26 @0.25',
    b: 'beater x.x.......x..... 1, crack ....x..o.o....x. .95, ride x.x.x.x.x.x.x.x. .28 @0.25, cow x..x..x...x.x... .16 @-0.4, tamb ....x.......x... .3',
    c: 'beater ..xx......x..... 1, crack .o..x..o.o....x. .95, ride x.x.x.x.x.x.x.x. .28 @0.25, crash x............... .3',
    f: 'beater x.......x....... 1, crack ..x.x.x.xxxxxxxx .8, timbale x..x..x......... .5 @-0.3',
    s: 'stick x..x..x...x.x... .5 @0.2, shaker xoxoxoxoxoxoxoxo .24 @-0.2',
  },
  parts: {
    intro: { with: '', chords: 'Gm | Gm | Eb | F', comp: '..x...x...x...x.', beat: 's', fill: 'f' },
    a: {
      with: 'crash', chords: 'Gm | Gm | Eb | F | Gm | Gm | Eb | D7', bass: '1.1..5.8..7.5.1. | 1.1..5.8........ | 1.1..5.8..7.5.1. | 1..1..1.5.5.b.b.', comp: '..x...x...x...x.', beat: 'a', fill: 'f',
      counter: "5 . 5 . 7 . 1' - | . . . . . . . . | 3' - 1' . 7 . 5 - | . . . . . . . . | 5 . 5 . 7 . 1' - | . . 3' - 2' 1' 7 - | 1' - 7 . 5 . 3 - | #7, - - - . . . .",
    },
    siren: {
      with: 'crash', chords: 'Cm7 | Gm | Cm7 | D7', bass: '1.8.1.8.1.8.1.8.', comp: 'x-..x-..x-..x-..', beat: 'b', fill: 'f',
      lead: "3' - - - 1' - - - | 3' - - - 1' - - - | 4' - - - 1' - - - | 4' - - - #7 - - -",
    },
    c: {
      with: 'crash', chords: 'Gm | Bb | Eb | F', bass: '11.1.5.8..11.7.5', comp: '..x...xx..x...x.', beat: 'c', fill: 'f',
      lead: "1' . 1' . 7 1' . 3' | 2' - . . 7 - 5 - | 3' . 3' . 1' 3' . 5' | 4' - - - 2' - - -", counter: '. . . . . . . . | . . . . . . . . | . . . . . . . . | 7 - 7 7 . 7 . .',
    },
    dub: { with: '', chords: 'Gm | Gm | Eb | F', bass: '1------.5---1---', beat: 's', fill: 'f', comp: '..x...........x.', counter: "1' - - - . . . . | . . . . . . . . | 5 - - - . . . . | . . . . . . . ." },
  },
  form: 'intro a siren c c dub a siren c c',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 64, size: 3 },
});

export const fullLock = song({
  id: 'full-lock', title: 'Full Lock', key: 'Bb phrygian', bpm: 170,
  play: {
    basslineTone: 'acid', basslineLevel: 1, comp: 0.4, compTone: 'stab', compPan: -0.3, lead: 0.4, leadTone: 'square', leadGlide: 0.03, counter: 0.36, counterTone: 'bell', pad: 0.26, padTone: 'glass',
    duck: 0.3, duckRelease: 0.1, grit: 0.12, echo: 0.24, echoBeats: 0.5, space: 0.2, room: 1.2,
  },
  beats: {
    a: 'punch x.....x...x..... 1, crack ....x.......x... .9, closed xxoxxxoxxxoxxxox .28 @0.2, clank ..x.....x..x.... .13 @-0.4',
    b: 'punch x..x..x...x..x.. 1, crack ....x.......x..x .92, chiphat x.x.x.x.x.x.x.x. .3 @0.3, clank ..x..x..x..x..x. .16 @-0.4, open ......x.......x. .24',
    f: 'punch x..x..x..x..x.x. 1, crack ....x...x.x.xxxx .9, zap ..........x...x. .5',
    h: 'boom x............... 1, crack ........x....... .9, clank x..x..x..x..x.x. .14 @0.4, chiphat xxxxxxxxxxxxxxxx .16 @-0.3',
  },
  parts: {
    rev: { with: '', chords: 'Bbm | Bbm | Bbm | Cb', bass: '1.1.1.1.1.1.1.1. | 1.1.8.1.1.1.8.1. | 1.8.1.8.1.8.1.8. | 1111111111111111', beat: 'a', fill: 'f' },
    grid: {
      with: 'crash', chords: 'Bbm | Bbm | Cb | Bbm', bass: '1.18..1.7.8.1.3. | 1.18..1.5.3.1.a. | 1.18..1.7.8.1.3. | 1.18..5.3.1.7.8.', beat: 'a', fill: 'f',
      comp: 'x..x..x...x..... | ................ | x..x..x...x..... | ........x.x.xxx.',
    },
    lock: {
      with: 'crash', chords: 'Bbm | Abm | Gb | Cb | Bbm | Abm | Gb | F7', bass: '1.1.8.1.1.8.1.1.', beat: 'b', fill: 'f',
      lead: "1' 1' . 1' . 5 7 . | 4 4 . 4 . 7 4' . | 3' 3' . 3' . 1' 6 . | 2' - 1' - 6 - 5 - | 1' 1' . 1' . 5 7 . | 4' 4' . 4' . 3' 2' . | 1' - 6 - 3 - 6 - | 5 - - - 7 - - -",
    },
    half: { with: 'pad', chords: 'Gb^7 | Gb^7 | Bbm9 | Bbm9', bass: '1-------....1-a-', beat: 'h', fill: 'f', counter: "3' - 1' - 5' - 3' - | 1' - 6 - 3 - . . | 5 - 1' - 2' - 5' - | 4' - 3' - 1' - . ." },
  },
  form: 'rev grid lock grid half rev lock lock',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 58, size: 3 },
});
