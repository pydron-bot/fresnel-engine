/** NIGHTDRIVE FM: synthwave. Rolling basses, gated snares, one big tune each. */
import { song } from '../../../src/index';

export const velvetAsphalt = song({
  id: 'velvet-asphalt', title: 'Velvet Asphalt', key: 'A minor', bpm: 112,
  play: {
    pad: 0.5, padTone: 'warm', brightness: 0.9, basslineTone: 'fm', basslineLevel: 0.8, duck: 0.45, lead: 0.62, leadTone: 'super', leadGlide: 0.05, leadVibrato: 0.4,
    counter: 0.32, counterTone: 'glass', arp: 0.2, arpTone: 'pluck', arpMode: 'updown', arpRate: '16ths', arpOctaves: 2, arpBright: 0.8, bells: 0, echo: 0.3, space: 0.34, room: 2.6,
  },
  beats: {
    a: 'punch x...x...x...x... .95, gated ....x.......x... .72, closed ..x...x...x...x. .34 @0.2',
    b: 'punch x...x...x...x..x .95, gated ....x.......x... .74, closed x.xox.xox.xox.xo .3 @0.2, open ..........x..... .26 @-0.2, tamb ....x.......x... .3 @-0.3',
    f: 'punch x...x...x......x .95, gated ....x.......x.xx .74, tom ..........x.xx.. .7 @-0.3, timbale .............xx. .4 @0.3',
    c: 'closed ..x...x...x...x. .26 @0.2, stick ....x.......x... .4',
  },
  parts: {
    intro: { with: 'pad arp', chords: 'Am | F^7 | C | G | Am | F^7 | C | G', beat: 'c', fill: 'f' },
    verse: {
      with: 'pad arp crash', chords: 'Am | F^7 | C | G | Am | F^7 | C | G', bass: '1.1.1.1.1.1.8.1. | 1.1.1.1.1.1.5.b.', beat: 'a', fill: 'f',
      lead: "5 - - 3 4 - 5 - | 3 - - - 1 - 2 3 | 5 - 7 - 5 - 3 - | 2 - - - 7, - . . | 5 - - 3 4 - 5 - | 1' - 7 - 5 - 3 - | 3 - 4 - 5 - 3 - | 2 - - - - - . .",
    },
    chorus: {
      with: 'pad arp crash', chords: 'F | G | Am | Em | F | G | Am | Am', bass: '1.111.111.111.1b', beat: 'b', fill: 'f',
      lead: "1' - - 7 1' - 5 - | 7 - - 5 7 - 2' - | 3' - - 2' 1' - 7 - | 5 - - - 7 - 5 - | 1' - - 7 1' - 3' - | 2' - - 1' 7 - 5 - | 1' - - - - - - - | . . . . 5 7 1' 2'",
      counter: '. . 3 - . . 1 - | . . 7 - . . 5 - | . . 5 - . . 3 - | . . 2 - . . 7 - ',
    },
    bridge: { with: 'pad', chords: 'Dm7 | Em7 | F^7 | E7sus4', bass: '1-------1---5---', beat: 'c', fill: 'f', counter: "4 - 1' - 3' - 1' - | 5 - 2' - 7 - 5 - | 3 - 1' - 5' - 3' - | 5 - - - 4 - 2 -" },
    outro: { with: 'pad arp', chords: 'F | G | Am | Am', bass: '1-------........', counter: "1' - - - 5 - - - | 7 - - - 2 - - - | 1' - - - - - - - | . . . . . . . ." },
  },
  form: 'intro verse chorus verse bridge chorus outro',
  octaves: { lead: 4, counter: 5 },
});

export const midnightExpressway = song({
  id: 'midnight-expressway', title: 'Midnight Expressway', key: 'C minor', bpm: 118,
  play: {
    pad: 0.42, padTone: 'strings', brightness: 0.8, basslineTone: 'synth', basslineLevel: 0.82, duck: 0.6, duckRelease: 0.18, lead: 0.55, leadTone: 'fuzz', leadGlide: 0.07, leadVibrato: 0.5,
    counter: 0.4, counterTone: 'pulse', arp: 0.3, arpTone: 'saw', arpMode: 'up', arpRate: '16ths', arpOctaves: 2, arpGate: 0.35, arpBright: 0.55, echo: 0.24, space: 0.28, room: 2,
  },
  beats: {
    a: 'punch x...x...x...x... 1, closed ..x...x...x...x. .38 @0.15, gated ....x.......x... .6',
    b: 'punch x...x...x...x... 1, open ..x...x...x...x. .28 @0.15, closed xx.xxx.xxx.xxx.x .22 @-0.15, gated ....x.......x... .7, clap ....x.......x... .3',
    f: 'punch x...x...x.x.x... 1, gated ....x...x..xx.xx .7, tom ........x.x.xxxx .6 @-0.25',
    h: 'boom x.........x..... .9, gated ........x....... .8, closed x.x.x.x.x.x.x.x. .25 @0.2',
  },
  parts: {
    drive: { with: 'arp', chords: 'Cm | Cm | Ab^7 | Bb', bass: '1181118111811181', beat: 'a' },
    verse: {
      with: 'arp crash', chords: 'Cm | Cm | Ab^7 | Bb | Cm | Cm | Ab^7 | G', bass: '1181118111811181', beat: 'a', fill: 'f',
      counter: ". . . 5 1' - 7 5 | . . 5 - 4 3 1 - | . . . 3 1' - 7 5 | 4 - - - 2 - . . | . . . 5 1' - 7 5 | . . 5 - 7 1' 3' - | 5' - 3' - 1' - 3 - | #7 - - - 2 - . .",
    },
    chorus: {
      with: 'pad arp crash', chords: 'Ab | Bb | Cm | Eb | Ab | Bb | G | G', bass: '1.811.811.811.81', beat: 'b', fill: 'f',
      lead: "3' - - - 1' - 5 - | 4' - - 3' 2' - 7 - | 1' - - - 3' - 5' - | 7' - 5' - 3' - . . | 3' - - - 1' - 5 - | 4' - - 5' 4' - 2' - | #7 - - - 2' - 5' - | 4' - 2' - #7 - - -",
    },
    half: {
      with: 'pad crash', chords: 'Fm9 | Cm9 | Ab^7 | G7sus4', bass: '1-----1-l-------', beat: 'h', fill: 'f',
      lead: "3 - - - - - 4 5 | 7 - - - 5 - - - | 3' - - - 1' - - - | 1' - - - 7 - 5 -",
    },
    out: { with: 'arp pad', chords: 'Cm | Cm | Ab^7 | Cm', bass: '1181118111811181', beat: 'a', fill: 'f' },
  },
  form: 'drive verse chorus drive half verse chorus out',
  octaves: { lead: 4, counter: 5 }, pads: { centre: 62 },
});

export const rainOnChrome = song({
  id: 'rain-on-chrome', title: 'Rain on Chrome', key: 'G dorian', bpm: 106,
  play: {
    pad: 0.34, padTone: 'soft', basslineTone: 'finger', basslineLevel: 0.85, comp: 0.62, compTone: 'rhodes', compPan: -0.15, lead: 0.62, leadTone: 'sax', leadGlide: 0.06, leadVibrato: 0.45,
    counter: 0.3, counterTone: 'bell', swing: 0.14, duck: 0.25, echo: 0.36, space: 0.42, room: 3.2, sends: { melody: [0.15, 0.3] },
  },
  beats: {
    a: 'boom x......x..x..... .85, gated ....x.......x... .58, closed x.xox.xox.xox.xo .3 @0.25',
    b: 'boom x......x..x...x. .88, gated ....x.......x... .62, closed x.xox.xox.xox.xo .32 @0.25, shaker xoxoxoxoxoxoxoxo .22 @-0.3, conga ..o...x..o...x.o .3 @-0.25',
    f: 'boom x......x..x..... .85, gated ....x.......x..x .6, tom ........x..x..x. .55 @-0.3, closed x.xox.xo........ .3 @0.25',
    c: 'shaker xoxoxoxoxoxoxoxo .24 @-0.3, snap ....x.......x... .4',
  },
  parts: {
    intro: { with: 'pad', chords: 'Gm9 | C9 | Gm9 | C9', comp: 'x-----x---o-....', beat: 'c', counter: "5' - - - 2' - - - | 3' - - - . . . . | 5' - - - 7' - - - | 6' - - - . . . ." },
    verse: {
      with: 'pad', chords: 'Gm9 | C9 | Gm9 | C9 | Eb^7 | Dm7 | Cm9 | D7sus4', bass: '1..1..5-..1.8.7. | 1..1..5-..3.5.b.', comp: 'x-----x---o-.... | ..x---..x-----o-', beat: 'a', fill: 'f',
      lead: ". . 5 - 7 - 1' - | 6 - - - 5 - 3 - | . . 2 3 5 - 7 - | 6 - - - - - . . | 3 - - 5 1' - 7 - | 5 - - - 4 - 2 - | 3 - 4 - 5 - 7 - | 1' - - - - - . .",
    },
    chorus: {
      with: 'pad crash', chords: 'Eb^9 | F6 | Gm9 | Gm9/F | Eb^9 | F6 | D7sus4 | D7#9', bass: '1..1..1-5-..8-b-', comp: 'x---..x---..x-o-', beat: 'b', fill: 'f',
      lead: "5' - - 4' 3' - 2' - | 1' - - 7 1' - 2' - | 5 - - - - - 7 1' | 2' - 1' - 7 - 5 - | 5' - - 4' 3' - 2' - | 4' - - 3' 2' - 1' - | 1' - - - 7 - - - | 5 - - - - - . .",
      counter: ". . . . . . 3' 5' | . . . . . . 1' 4' | . . . . . . 2' 5' | . . . . . . . .",
    },
    solo: {
      with: 'pad', chords: 'Gm9 | C9 | Gm9 | C9', bass: '1..1..5-..1.8.7.', comp: '..x---..x-----o-', beat: 'b', fill: 'f',
      lead: "5 . 7 1' 2' . 1' 7 5 - 4 5 7 - . . | 6 - - 5 6 - 1' - 3' - 2' 1' 6 - 5 - | 5' - - 3' 4' 3' 2' 1' 7 - 5 - 7 1' 2' - | 3' - - - - - - - 6 - - - . . . .",
    },
    outro: { with: 'pad', chords: 'Eb^9 | D7sus4 | Gm9 | Gm9', bass: '1-------5---....', comp: 'x-------x-------', beat: 'c', counter: "5' - - - 2' - - - | 1' - - - 7 - - - | 5 - - - 2 - - - | . . . . . . . ." },
  },
  form: 'intro verse chorus verse solo chorus outro',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 60, size: 4 },
});

export const lastBusDowntown = song({
  id: 'last-bus-downtown', title: 'Last Bus Downtown', key: 'D minor', bpm: 116,
  play: {
    pad: 0.4, padTone: 'choir-oo', basslineTone: 'fm', basslineLevel: 0.78, duck: 0.5, comp: 0.5, compTone: 'muted', compPan: 0.3, lead: 0.55, leadTone: 'square', leadGlide: 0.04, leadVibrato: 0.5,
    counter: 0.4, counterTone: 'super', bells: 0.45, bellTone: 'keys', echo: 0.34, space: 0.36, room: 2.4, sends: { comp: [0, 0.35] },
  },
  beats: {
    a: 'punch x.....x.x....... .95, gated ....x.......x... .7, closed x.x.x.x.x.x.x.x. .3 @-0.2',
    b: 'punch x...x...x...x... .95, gated ....x.......x... .74, closed x.x.x.x.x.x.x.x. .28 @-0.2, open ..x...x...x...x. .18 @0.25, cow ......x.......x. .16 @0.4',
    f: 'punch x.....x.x..x..x. .95, gated ....x..x....xxxx .7, tom ......x.x.x..... .6 @0.3',
    c: 'snap ....x.......x... .4, closed x...x...x...x... .24 @-0.2',
  },
  parts: {
    intro: { with: '', chords: 'Dm | Bb | F | C', comp: 'x.xx.x.xx.xx.x.x', beat: 'c', bells: "5 - - - 3 - - - | 4 - - - 1 - - - | 5 - - - 3 - - - | 2 - - - 7, - - -" },
    verse: {
      with: '', chords: 'Dm | Bb | F | C | Dm | Bb | F | A', bass: '1..1..1.1..1..5. | 1..1..1.1.3.5.b.', comp: 'x.xx.x.xx.xx.x.x', beat: 'a', fill: 'f',
      lead: "1' . 1' 7 . 5 7 - | 4 - - - . . 3 4 | 5 . 5 4 . 3 5 - | 2 - - - . . . . | 1' . 1' 7 . 5 1' - | 3' - - - 2' - 1' - | 7 - 5 - 3 - 5 - | #7 - - - 5 - . .",
    },
    lift: {
      with: 'pad crash', chords: 'Bb | C | Dm | F/C | Bb | C | F | A7', bass: '1.1.8.1.1.1.8.1.', comp: '..x...x...x...x.', beat: 'b', fill: 'f',
      counter: "4' - - 3' 1' - - - | 2' - - 7 2' - 4' - | 5' - - 4' 3' - 1' - | 3' - - - 5' - - - | 4' - - 3' 1' - 4' - | 5' - - 4' 2' - 7 - | 3' - - - 5' - 7' - | 5' - - - #7 - - -",
      bells: '1 - 4 - . . . . | 2 - 7 - . . . .',
    },
    stop: { with: 'pad', chords: 'Gm7 | Dm | Bb^7 | A7sus4', bass: '1---------------', beat: 'c', fill: 'f', bells: "4 - 6 - 1' - 3' - | 5 - 1' - 3' - 5' - | 4 - 1' - 6 - 3' - | 5 - - - 4 - 2 -" },
    outro: { with: 'pad', chords: 'Bb | C | Dm | Dm', comp: 'x.xx.x.xx.xx.x.x', beat: 'c', bells: "4' - - - 1' - - - | 2' - - - 7 - - - | 1' - - - 5 - - - | 1 - - - . . . ." },
  },
  form: 'intro verse lift verse stop lift lift outro',
  octaves: { lead: 4, counter: 4, bells: 5 }, comps: { centre: 62, size: 3 },
});
