/** GETAWAY 104.3: funk, blues and chase rock. Guitars, horns and a drummer who rushes the fills. */
import { song } from '../../../src/index';

export const hotwireBoogie = song({
  id: 'hotwire-boogie', title: 'Hotwire Boogie', key: 'A dorian', bpm: 126,
  play: {
    swing: 0.08, basslineTone: 'slap', basslineLevel: 0.95, comp: 0.66, compTone: 'clav', compPan: -0.3, lead: 0.5, leadTone: 'trumpet', leadVibrato: 0.3, counter: 0.46, counterTone: 'muted', echo: 0.1, space: 0.18, room: 1.2,
  },
  beats: {
    a: 'beater x..x..x...x..x.. 1, crack ....x..o.o..x..o .85, closed x.xxx.xxx.xxx.xx .32 @0.2',
    b: 'beater x..x..x...x..x.. 1, crack ....x..o.o..x..o .88, closed x.x.x.x.x.x.x.x. .3 @0.2, open ......x.......x. .24 @0.2, tamb ....x.......x... .34 @-0.3, conga x.o..x..x.o..x.. .24 @-0.35',
    f: 'beater x..x..x......... 1, crack ....x..x.xx.xxxx .85, tom ........x..x.... .6 @-0.3',
    b2: 'beater x.........x..... 1, clap ....x.......x... .6, cow x.x.x.x.x.x.x.x. .2 @0.3',
  },
  parts: {
    riff: { with: '', chords: 'Am7 | D9 | Am7 | D9', bass: '1..18..1.7.8.5.7 | 1..18..1.5.7.b..', beat: 'a', fill: 'f', comp: 'x.ox.ox.x.ox..xo' },
    verse: {
      with: '', chords: 'Am7 | D9 | Am7 | D9 | Am7 | D9 | Am7 | E7#9', bass: '1..18..1.7.8.5.7 | 1..18..1.5.7.b..', beat: 'a', fill: 'f', comp: 'x.ox.ox.x.ox..xo',
      counter: '1 . . 1 . . 3 . 4 . 3 . 1 . 7, . | . . . . . . . . . . . . . . . . | 5 . . 5 . . 7 . 5 . 4 . 3 . 1 . | . . . . . . . . . . . . . . . . ',
    },
    horns: {
      with: 'crash', chords: 'F^7 | G6 | Am7 | Am7 | F^7 | G6 | E7#9 | E7#9', bass: '1.1.8.1.1.1.8.b.', beat: 'b', fill: 'f', comp: '..x...x...x...x.',
      lead: "b6 . b6 7 1' - . . | 7 . 7 1' 2' - . . | 3' - 2' 1' 7 - 5 - | . . . . 5 . 5 . | b6 . b6 7 1' - . . | 2' . 2' 3' 4' - . . | 7 - - - 2' - - - | #7 - - - . . . .",
    },
    drop: { with: '', chords: 'Am7 | Am7 | Am7 | Am7', bass: '1..18..1.7.8.5.7', beat: 'b2', fill: 'f', comp: '................ | ................ | x.ox.ox.x.ox..xo | x.ox.ox.x.ox..xo' },
  },
  form: 'riff verse horns verse drop horns horns',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 64, size: 4 },
});

export const bumperToBumper = song({
  id: 'bumper-to-bumper', title: 'Bumper to Bumper', key: 'E minor', bpm: 132,
  play: {
    basslineTone: 'finger', basslineLevel: 1, comp: 0.62, compTone: 'horns', compPan: 0.15, lead: 0.42, leadTone: 'organ', leadVibrato: 0.6, counter: 0.55, counterTone: 'clean', pad: 0, echo: 0.14, echoBeats: 0.5, space: 0.24, room: 1.6,
  },
  beats: {
    a: 'beater x...x...x...x... .9, crack ....x.......x... .85, closed xxxxxxxxxxxxxxxx .28 @0.2, bongo x.xx.xx.x.xx.xxx .26 @-0.35',
    b: 'beater x..x..x.x..x..x. 1, crack ....x.......x..x .88, ride x.x.x.x.x.x.x.x. .3 @0.2, bongo x.xx.xx.x.xx.xxx .28 @-0.35, timbale ......x........x .28 @0.35',
    f: 'beater x...x...x...x... .95, crack ....x.x.x.xxxxxx .85, timbale x..x..x..x..x... .4 @0.3',
    s: 'closed x.x.x.x.x.x.x.x. .26 @0.2, bongo x.xx.xx.x.xx.xxx .3 @-0.35',
  },
  parts: {
    creep: { with: '', chords: 'Em7 | Em7 | A7 | A7', bass: '1...5.7.8.7.5.4.', beat: 's', fill: 'f', counter: ". . . . 7 . 5 . | . . 4 . b5 . 5 . | . . . . 7 . 5 . | . . . . . . . ." },
    chase: {
      with: 'crash', chords: 'Em7 | Em7 | A7 | A7 | Em7 | Em7 | C9 | B7#9', bass: '1.1.5.7.8.7.5.4.', beat: 'a', fill: 'f', comp: '..........x.x... | x-..........x.x. | ..........x.x... | X------.........',
      counter: ". . 1 . 3 . 4 . | #4 5 . . . . . . | . . 1 . 3 . 4 . | . . . . 5 . 7 . | . . 1 . 3 . 4 . | #4 5 . . 7 . 1' . | . . 6 . 1' . 3' . | #7 - - - . . . .",
    },
    brass: {
      with: 'crash', chords: 'C9 | C9 | Em7 | Em7 | F9 | F9 | B7#9 | B7#9', bass: '1.8.1.8.1.8.7.5.', beat: 'b', fill: 'f', comp: 'x.x...X---..x.x. | ................',
      lead: "6 - 7 - 1' - 3' - | 2' - 1' - 6 - . . | 5 - 7 - 1' - 2' - | 3' - - - - - . . | b2' - 6 - 4 - 6 - | b2' - - - 4' - b2' - | #7 - - - 4' - - - | 2' - - - . . . .",
    },
    stand: { with: '', chords: 'Em7 | G | A7 | C9', bass: '1-----..1-----..', beat: 's', fill: 'f', comp: 'X------.........', lead: "1' - - 7 5 - 7 - | 5' - - - 4' - 3' - | 1' - - 7 5 - 7 - | 5' - 4' - 3' - 1' -" },
  },
  form: 'creep chase brass chase stand brass chase',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 63, size: 4 },
});

export const payphoneBlues = song({
  id: 'payphone-blues', title: 'Payphone Blues', key: 'G mixolydian', bpm: 120, meter: '12/8',
  play: {
    basslineTone: 'double', basslineLevel: 1.05, comp: 0.5, compTone: 'organ', compPan: -0.25, lead: 0.56, leadTone: 'harmonica', leadVibrato: 0.6, leadGlide: 0.04, counter: 0.62, counterTone: 'clean', echo: 0.12, space: 0.24, room: 1.4,
  },
  beats: {
    // Twelve eighths to the bar: a shuffle.
    a: 'beater x..x..x..x.. .8, crack ...x..o..x.o .72, ride x.xx.xx.xx.x .34 @0.2',
    b: 'beater x..x.xx..x.. .85, crack ...x.....x.. .8, ride x.xx.xx.xx.x .36 @0.2, tamb ...x.....x.. .3 @-0.3, stomp x.....x..... .4',
    f: 'beater x..x..x..... .85, crack ...x..xxxxxx .78, tom ......x.x... .5 @-0.2',
  },
  parts: {
    // A twelve-bar blues, the turnaround on the fifth.
    chorus1: {
      with: '', chords: 'G7 | C7 | G7 | G7 | C7 | C7 | G7 | E7#9 | A9 | D9 | G7 | D7#9', bass: '1..3..5..6..', beat: 'a', fill: 'f', comp: '..x..x..x..x',
      lead: "5 - - 7 - - 1' - - - - - | 7 - 5 b3 - 1 . . . . . . | . . 1 b3 - 3 5 - - 7 - 5 | 1' - - - - - . . . . . . | b3' - - 1' - - 7 - 5 b3 - 4 | 5 - - - - - . . . . . . | . . 1 b3 - 3 5 - - 7 - 5 | 3 - - - - - 2 - - . . . | 2' - - 7 - - 6 - - 5 - - | 4 - - 3 - 2 1 - - 7, - - | 1 - - - - - . . . . . . | . . . . . . . . . . . .",
    },
    chorus2: {
      with: 'crash', chords: 'G7 | C7 | G7 | G7 | C7 | C7 | G7 | E7#9 | A9 | D9 | G7 | D7#9', bass: '1..3..5..6.. | 8..7..6..5..', beat: 'b', fill: 'f', comp: '..x..x..x..x',
      counter: "1' - 1' b3' - 1' 7 - 5 7 - 5 | b3 - 4 5 - 7 1' - - . . . | 5' - b3' 1' - 7 5 - b3 1 - . | . . . 1' - 1' 1' - 7 5 - . | 4' - 4' b3' - 1' 4' - b3' 1' - 7 | 5 - 7 b3 - 5 1 - - . . . | 3 - 5 7 - 1' b3' - 1' 7 - 5 | 3' - - 2' - - 7 - - 5 - . | 6 - 7 1' - 2' 6 - - . . . | 4 - 5 6 - 1' 4' - 3' 2' - 1' | 7 - 5 b3 - 3 1 - - - - - | 5 - - b6 - 5 #4 - 4 b3 - ."
    },
    turn: { with: '', chords: 'G7 | G7/B | C7 | A9/C#', bass: '1.....1.....', beat: 'a', fill: 'f', comp: 'x.....x.....', lead: "1' - - . . . 1' - - . . . | 7 - - . . . 7 - - . . . | b3' - - . . . b3' - - . . . | 3' - - - - - 2' - - - - - " },
  },
  form: 'chorus1 chorus2 turn chorus1 chorus2',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 62, size: 4 },
});

export const noKerbNoCurbside = song({
  id: 'no-kerb-no-curbside', title: 'No Kerb No Curbside', key: 'A minor', bpm: 136,
  play: {
    basslineTone: 'finger', basslineLevel: 0.9, comp: 0.62, compTone: 'drive', compPan: -0.12, lead: 0.46, leadTone: 'fuzz', leadGlide: 0.05, leadVibrato: 0.7, counter: 0.34, counterTone: 'fuzz', echo: 0.18, echoBeats: 1, space: 0.24, room: 1.8,
  },
  beats: {
    a: 'beater x.....x.x..x.... 1, crack ....x.......x... 1, closed x.x.x.x.x.x.x.x. .4 @0.2',
    b: 'beater x...x.x.x...x.x. 1, crack ....x.......x... 1, open x...x...x...x... .34 @0.2, ride x...x...x...x... .3 @-0.2',
    f: 'beater x.....x.x....... 1, crack ....x.x.x.x.xxxx .9, tom ......x.x.x..... .7 @-0.3',
    t: 'tom x..x..x.x..x..x. .6 @-0.25, beater x.......x....... .9, closed ....x.......x... .4',
  },
  parts: {
    riff: { with: 'crash', chords: 'A5 | A5 | C5 | D5', bass: '1.11.11.1.11.3.b', beat: 'a', fill: 'f', comp: 'X-xx-xx-X-xx-x--' },
    verse: {
      with: '', chords: 'A5 | A5 | C5 | D5 | A5 | A5 | F5 | G5', bass: '1.1.1.1.1.1.1.1.', beat: 'a', fill: 'f', comp: 'x.x.x.x.x.x.x.x.',
      lead: "1' - . 7 1' - 5 - | . . . . 3 4 5 - | 7 - . 5 7 - 1' - | 4 - - - . . . . | 1' - . 7 1' - 3' - | 2' - 1' - 7 - 5 - | 6 - - - 1' - - - | 7 - - - 2' - - -",
    },
    chorus: {
      with: 'crash', chords: 'F5 | C5 | G5 | A5 | F5 | C5 | G5 | G5', bass: '1.1.1.1.1.1.5.b.', beat: 'b', fill: 'f', comp: 'X-------x---x---',
      lead: "3' - - - 1' - 3' - | 5' - - - 3' - - - | 4' - 3' - 2' - 7 - | 1' - - - . . 5 - | 3' - - - 1' - 3' - | 5' - - - 7' - - - | 4' - - 3' 4' - 5' - | 2' - - - - - - -",
      counter: "1' - - - 6 - 1' - | 3' - - - 1' - - - | 2' - 1' - 7 - 5 - | 5 - - - . . . . | 1' - - - 6 - 1' - | 3' - - - 5' - - - | 2' - - 1' 2' - 3' - | 7 - - - - - - -",
    },
    solo: {
      with: 'crash', chords: 'A5 | G5 | F5 | E5', bass: '1.1.1.1.1.1.1.1.', beat: 'b', fill: 'f', comp: 'X-xx-xx-X-xx-xx-',
      lead: "5' - 5' 7' 5' - 3' 1' 7 - 1' 3' 1' - 7 5 | 4' - 4' 5' 4' - 2' 7 5 - 7 2' 4' - 5' - | 6' - 5' 3' 1' - 3' 5' 6' - 5' - 3' - 1' - | #7' - - - - - 5' - 4' - 2' - #7 - - -",
    },
    toms: { with: '', chords: 'A5 | A5 | A5 | A5', beat: 't', fill: 'f', bass: '1-------1-----b-' },
  },
  form: 'riff verse chorus riff verse chorus toms solo chorus',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 50, size: 3 },
});
