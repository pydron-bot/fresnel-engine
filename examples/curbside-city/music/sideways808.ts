/** SIDEWAYS 808: boom-bap and street hip-hop. Lazy swing, short loops, room for a voice that never comes. */
import { song } from '../../../src/index';

export const neonMileWalk = song({
  id: 'neon-mile-walk', title: 'Neon Mile Walk', key: 'D minor', bpm: 92,
  play: {
    swing: 0.32, basslineTone: 'double', basslineLevel: 1, comp: 0.72, compTone: 'rhodes', compPan: -0.12, lead: 0.5, leadTone: 'trumpet', leadVibrato: 0.35, leadGlide: 0.03, counter: 0.36, counterTone: 'keys',
    duck: 0.2, lofi: 0.1, echo: 0.2, space: 0.26, room: 1.6,
  },
  beats: {
    a: 'beater x......x..x..... 1, crack ....x.......x..o .85, closed x.x.x.xox.x.x.x. .36 @0.15',
    b: 'beater x..x...x..x..... 1, crack ....x.......x... .88, closed x.x.x.xox.x.x.x. .36 @0.15, ride x...x...x...x... .24 @-0.25, scratch ..............x. .3 @0.4',
    f: 'beater x......x..x..x.. 1, crack ....x....o..x.xx .85, closed x.x.x.xox....... .36 @0.15',
    c: 'closed x.x.x.xox.x.x.x. .3 @0.15, snap ....x.......x... .42',
  },
  parts: {
    intro: { with: '', chords: 'Dm9 | Bb^7 | Gm9 | A7b9', comp: 'x---..x-....x-..', beat: 'c', fill: 'f' },
    verse: {
      with: '', chords: 'Dm9 | Bb^7 | Gm9 | A7b9 | Dm9 | Bb^7 | Gm9 | A7b9', bass: '1--.8.1-..7.5-b- | 1--...1-..3.5-b-', comp: 'x---..x-....x-..', beat: 'a', fill: 'f',
      counter: ". . . . 1' - 7 5 | . . . . . . . . | . . . . 4 - 3 1 | . . . . . . . . | . . . . 1' - 7 5 | . . 3 - 5 - . . | . . . . 4 - 3 1 | #7, - - - . . . .",
    },
    hook: {
      with: 'crash', chords: 'Bb^7 | A7#9 | Dm9 | Dm9 | Bb^7 | A7#9 | Gm9 | A7sus4', bass: '1--.8.1-..5.8-b-', comp: 'x-..x---..x-..x-', beat: 'b', fill: 'f',
      lead: "4 - - 3 4 - 5 - | #7 - - - 5 - . . | 1' - 7 - 5 - 4 - | 5 - - - - - . . | 4 - - 3 4 - 1' - | 6 - - - 5 - #7 - | 1' - 7 - 4 - 3 - | 2 - - - - - . .",
    },
    solo: {
      with: '', chords: 'Dm9 | Bb^7 | Gm9 | A7b9', bass: '1--.8.1-..7.5-b-', comp: 'x---..x-....x-..', beat: 'a', fill: 'f',
      lead: "1' - . 7 5 . 4 5 7 - - - . . . . | . . 3 4 5 - 3 - 1 - - - . . 7, 1 | 4 - 5 - 7 - 1' - 2' 1' 7 5 4 - 3 - | #7 - - - 5 - 6 - 5 - - - . . . .",
    },
  },
  form: 'intro verse hook verse solo hook',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 59, size: 4 },
});

export const boomboxCorner = song({
  id: 'boombox-corner', title: 'Boombox Corner', key: 'G phrygian', bpm: 88,
  play: {
    swing: 0.38, basslineTone: 'finger', basslineLevel: 1, comp: 0.5, compTone: 'pizz', compPan: 0.25, lead: 0.62, leadTone: 'marimba', counter: 0.34, counterTone: 'whistle', lofi: 0.16, grit: 0.08,
    echo: 0.12, space: 0.2, room: 1,
  },
  beats: {
    a: 'beater x.x....x..x..... 1, crack ....x.......x... .9, tamb x.x.x.x.x.x.x.x. .3 @-0.2',
    b: 'beater x.x....x..x....x 1, crack ....x..o....x... .9, tamb x.x.x.x.x.x.x.x. .32 @-0.2, cow ..x.......x..x.. .18 @0.35, scratch x.........x..... .26 @0.4',
    f: 'beater x.x....x..x..... 1, crack ....x....x..x..x .9, scratch ......x.x...x.x. .36 @0.3',
    s: 'stomp x.......x....... .8, snap ....x.......x... .5',
  },
  parts: {
    intro: { with: '', chords: 'Gm | Ab | Gm | Ab', beat: 's', fill: 'f', lead: "1 . . 2 . . 5 . 3 . 2 . 1 . . . | 6, . . 1 . . 3 . 2 . 1 . 6, . . . " },
    loop: {
      with: '', chords: 'Gm | Ab | Gm | Ab | Gm | Ab | Fm | Gm', bass: '1..1...8..1.7.5. | 1..1...8..3.1.b.', comp: '....x.......x...', beat: 'a', fill: 'f',
      lead: "1 . . 2 . . 5 . 3 . 2 . 1 . . . | 6, . . 1 . . 3 . 2 . 1 . 6, . . . | 1 . . 2 . . 5 . 7 . 5 . 3 . . . | 6 . . 5 . . 3 . 2 . . . . . . . ",
    },
    chop: {
      with: '', chords: 'Gm | Gm | Ab | Fm | Gm | Gm | Ab | Bb', bass: '1.1...8.1..5.7.. | 1.1...3.1.......', comp: 'x..x..x...x..x..', beat: 'b', fill: 'f',
      counter: "5 - - - 1' - 2' - | 1' - - - . . . . | 3' - 2' - 1' - 6 - | 7 - - - 5 - . . | 5 - - - 1' - 2' - | 5' - - - . . . . | 3' - 2' - 3' - 1' - | 4' - - - 2' - . .",
    },
    stop: { with: '', chords: 'Gm | Ab | Gm | Ab', beat: 's', fill: 'f', bass: '1-----......1.b.', comp: '..x.......x.....' },
  },
  form: 'intro loop chop loop stop chop chop',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 60, size: 3 },
});

export const kerbCheck = song({
  id: 'kerb-check', title: 'Kerb Check', key: 'F minor', bpm: 72,
  play: {
    basslineTone: 'sub', basslineLevel: 1, comp: 0, lead: 0.6, leadTone: 'bell', counter: 0.42, counterTone: 'fuzz', counterStep: '16ths', leadGlide: 0.08, pad: 0.34, padTone: 'choir-ah', brightness: 0.7,
    bells: 0.5, bellTone: 'pluck', duck: 0.35, echo: 0.3, echoBeats: 0.5, space: 0.36, room: 2.6, grit: 0.1,
  },
  beats: {
    // Written at half its feel: the snare on three, the hats in sixteenths with rolls.
    a: 'boom x......x..x..... 1, crack ........x....... .85, snap ........x....... .4, closed xxxxxxxxxxxxxxxx .34 @0.12',
    b: 'boom x.....x...x..x.. 1, crack ........x....... .85, snap ........x....... .4, closed xxoxxxoxxxoxxxxx .34 @0.12, open ..............x. .24 @-0.2, cow ...x......x..... .14 @0.35',
    f: 'boom x......x..x..... 1, crack ........x..x.xxx .8, closed xxxxxxxxxxxxxxxx .34 @0.12',
    c: 'closed x...x...x...x... .26 @0.12, snap ........x....... .4',
  },
  parts: {
    intro: { with: 'pad', chords: 'Fm | Db^7 | Ab | C7', beat: 'c', lead: "1' . 5 . 3 . 5 . | 1' . 5 . 6 . 5 . | 5 . 3 . 7 . 5 . | #7 . 5 . 2 . 5 ." },
    verse: {
      with: '', chords: 'Fm | Db^7 | Ab | C7 | Fm | Db^7 | Bbm | C7', bass: '1-----.1..8-5-.. | 1------.1.5-b-..', beat: 'a', fill: 'f',
      lead: "1' . 5 . 3 . 5 . | 1' . 5 . 6 . 5 . | 5 . 3 . 7 . 5 . | #7 . 5 . 2 . 5 . | 1' . 5 . 3 . 5 . | 1' . 5 . 6 . 5 . | 4 . 6 . 1' . 4' . | #7 . 5 . 2 . 4 .",
    },
    hook: {
      with: 'pad crash', chords: 'Db^7 | Eb | Fm | Ab | Db^7 | Eb | Fm | C7', bass: '1-----1-..1-8-5- | 1-----1-..5---b-', beat: 'b', fill: 'f',
      lead: "3' - - 1' 5 - - - | 4' - - 2' 7 - - - | 5' - 3' - 1' - 5 - | 7 - 1' - 3' - - - | 3' - - 1' 5 - - - | 4' - - 2' 7 - 2' - | 1' - - - - - - - | #7 - - - 2' - - -",
      counter: '. . . . . . . . | . . . . . . . . | 1 - - - . . 5, - | 3 - - - . . . . | . . . . . . . . | . . . . . . . . | 1 - - - . . 5, - | 2 - - - . . . .',
    },
    ghost: { with: 'pad', chords: 'Fm | Db^7 | Ab | C7', beat: 'c', fill: 'f', bass: '1---------------', bells: "1' - 3' 1' 5 - 3 - | 1' - 6 - 3' - 1' - | 5' - 3' - 7 - 5 - | 5 - 4 - 2 - #7, -" },
  },
  form: 'intro verse hook ghost verse hook hook',
  octaves: { lead: 4, counter: 3, bells: 5 },
});

export const nightShiftFlow = song({
  id: 'night-shift-flow', title: 'Night Shift Flow', key: 'A dorian', bpm: 90,
  play: {
    swing: 0.28, basslineTone: 'finger', basslineLevel: 0.95, comp: 0.62, compTone: 'upright', compPan: -0.2, lead: 0.52, leadTone: 'sax', leadVibrato: 0.5, leadGlide: 0.05, counter: 0.3, counterTone: 'flute',
    lofi: 0.06, echo: 0.24, space: 0.3, room: 2,
  },
  beats: {
    a: 'beater x.....x...x..... .95, crack ....x.......x... .7, ride x..xx..xx..xx..x .3 @0.25, brush ....x.......x... .4',
    b: 'beater x..x..x...x..... .95, crack ....x..o....x..o .74, ride x..xx..xx..xx..x .32 @0.25, shaker xoxoxoxoxoxoxoxo .18 @-0.3',
    f: 'beater x.....x...x..... .95, brush ....x.x.xxxxxxxx .6, crack ....x.......x.xo .7',
    c: 'brush x.x.x.x.x.x.x.x. .4, stick ....x.......x... .3',
  },
  parts: {
    head: { with: '', chords: 'Am9 | D13 | Am9 | D13', comp: 'x---....o-x-....', beat: 'c', fill: 'f', bass: '1-----5-..8---b-' },
    verse: {
      with: '', chords: 'Am9 | D13 | Am9 | D13 | F^7#11 | Em7 | Bm7b5 | E7#9', bass: '1-..1.5-8-..7.5. | 1-..1.3-5-..7.b.', comp: '..x---..x-..o--- | x-..o---....x-..', beat: 'a', fill: 'f',
      lead: "5 - - - 3 4 5 7 | 6 - - - - - . . | 1' - 7 5 4 - 3 - | 3 - 2 - 6, - . . | 1 - 3 - 5 - 7 - | 5 - - 4 2 - . . | 4 - 2 - b6 - 4 - | #7 - - - 5 - . .",
    },
    hook: {
      with: 'crash', chords: 'Dm9 | G13 | C^9 | F^7 | Bm7b5 | E7b9 | Am9 | Am9', bass: '1---5---8---7-5-', comp: 'x---..x-..o---..', beat: 'b', fill: 'f',
      lead: "b6' - - 5' 4' - 3' - | 5' - - - 2' - - - | 7 - 1' - 2' - 5 - | 3' - - - 1' - - - | 4' - 2' - 7 - b6 - | #7 - - - 2' - 4' - | 3' - 1' - 5 - 7 - | 1' - - - - - . .",
      counter: '. . . . 4 - 5 - | 2 - - - . . . . | . . . . 5 - 3 - | . . . . . . . .',
    },
  },
  form: 'head verse hook verse head hook',
  octaves: { lead: 4, counter: 5 }, comps: { centre: 60, size: 4 },
});
