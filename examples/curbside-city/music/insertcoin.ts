/** INSERT COIN: chiptune. Two pulses, a triangle and a shift register, with a drum machine borrowed from next door. */
import { song } from '../../../src/index';

const CHIP = { basslineTone: 'square', basslineLevel: 0.72, arpTone: 'square', echo: 0.16, space: 0.1, room: 0.8, leadVibrato: 0.35 } as const;

export const chaosRun1989 = song({
  id: 'chaos-run-1989', title: 'Chaos Run 1989', key: 'C minor', bpm: 142,
  play: { ...CHIP, lead: 0.5, leadTone: 'pulse', counter: 0.34, counterTone: 'square', arp: 0.2, arpRate: '16ths', arpMode: 'up', arpGate: 0.4 },
  beats: {
    a: 'chipkick x...x...x...x... .95, chipsnare ....x.......x... .75, chiphat x.x.x.x.x.x.x.x. .5 @0.2',
    b: 'chipkick x..x..x.x..x..x. .95, chipsnare ....x.......x..x .78, chiphat xxxxxxxxxxxxxxxx .4 @0.2',
    f: 'chipkick x...x...x...x... .95, chipsnare ....x.x.x.xxxxxx .7, chiphat x.x.x.x......... .5 @0.2',
  },
  parts: {
    start: { with: 'arp', chords: 'Cm | Ab | Bb | G', bass: '1.8.1.8.1.8.1.8.', beat: 'a', fill: 'f' },
    a: {
      with: 'arp', chords: 'Cm | Ab | Bb | G | Cm | Ab | Bb | Cm', bass: '1.8.1.8.1.8.1.8.', beat: 'a', fill: 'f',
      lead: "1' . 1' 7 1' - 5 - | 3' . 3' 2' 1' - 6 - | 4' . 4' 3' 2' - 7 - | #7 - - - 2' - 5 - | 5' . 5' 4' 3' - 1' - | 6' . 5' 3' 1' - 3' - | 4' 3' 2' 7 2' 4' 7' - | 1'' - - - . . . .",
    },
    b: {
      with: '', chords: 'Fm | Cm | Fm | G | Ab | Bb | Eb | G', bass: '1.1.8.1.1.1.8.b.', beat: 'b', fill: 'f',
      lead: "6 1' 4' 1' 6 1' 4' 1' | 5 1' 3' 1' 5 1' 3' 1' | 6 1' 4' 1' 6' 4' 1' 4' | 5 #7 2' #7 5' 2' #7 2' | 3' - 1' - 6 - 1' - | 4' - 2' - 7 - 2' - | 5' - 3' - 7 - 3' - | 5' - 4' - 2' - #7 -",
      counter: '4 - - - - - - - | 3 - - - - - - - | 4 - - - - - - - | 5 - - - - - - - | 6 - 6 - 6 - 6 - | 7 - 7 - 7 - 7 - | 5 - 5 - 5 - 5 - | 5 - - - - - - - ',
    },
  },
  form: 'start a b a b a',
  octaves: { lead: 4, counter: 4 }, pads: { centre: 60, size: 3 },
});

export const turboToken = song({
  id: 'turbo-token', title: 'Turbo Token', key: 'D major', bpm: 148,
  play: { ...CHIP, basslineTone: 'fm', lead: 0.46, leadTone: 'square', counter: 0.36, counterTone: 'pulse', arp: 0.16, arpRate: '16ths', arpMode: 'updown', arpGate: 0.3, arpOctaves: 2, duck: 0.4, duckRelease: 0.14, comp: 0.36, compTone: 'stab', compPan: -0.2 },
  beats: {
    a: 'punch x...x...x...x... .9, clap ....x.......x... .5, chiphat ..x...x...x...x. .5 @0.2',
    b: 'punch x...x...x...x... .95, clap ....x.......x... .55, chiphat x.xxx.xxx.xxx.xx .42 @0.2, open ..x...x...x...x. .24 @-0.2, tamb ....x.......x... .24 @-0.3',
    f: 'punch x...x...x.x.x.x. .9, chipsnare ....x...x.x.xxxx .65',
  },
  parts: {
    go: { with: 'arp', chords: 'D | A/C# | Bm | G', beat: 'a', fill: 'f', comp: '..x...x...x...x.' },
    a: {
      with: '', chords: 'D | A/C# | Bm | G | D | A/C# | G | A', bass: '1.1.5.8.1.1.5.8.', beat: 'a', fill: 'f', comp: '..x...x...x...x.',
      lead: "5 . 3 . 5 1' - 7 | 5 - . 3 2 - . . | 6 . 5 . 6 1' - 2' | 1' - . 6 4 - . . | 5 . 3 . 5 1' - 3' | 2' - . 7 5 - 7 - | 1' - 6 - 4 - 6 1' | 2' - - - - - . .",
    },
    b: {
      with: 'arp crash', chords: 'G | A | F#m | Bm | G | A | D | D', bass: '1.8.1.8.1.8.1.8.', beat: 'b', fill: 'f',
      lead: "6 - 1' - 4' - 3' 2' | 2' - - - 5 - - - | 3' - 5' - 3' - 7 - | 1' - - - 6 - - - | 6 - 1' - 4' - 5' 6' | 5' - - 4' 3' - 2' - | 1' - - - - - - - | . . 5 . 1' . 3' .",
      counter: "4' . 4' . . 4' . . | 5' . 5' . . 5' . . | 3' . 3' . . 3' . . | 6 . 6 . . 1' . . ",
    },
    key: { with: 'arp', chords: 'Bb | C | D | D', bass: '1...1...1...1...', beat: 'a', fill: 'f', lead: "b6 - 1' - 4' - 1' - | b7 - 2' - 4' - 2' - | 1' - 3' - 5' - 3' - | 1'' - - - . . . ." },
  },
  form: 'go a b a key b b',
  octaves: { lead: 4, counter: 4 }, comps: { centre: 64, size: 3 }, pads: { centre: 62, size: 3 },
});

export const highScoreAlley = song({
  id: 'high-score-alley', title: 'High Score Alley', key: 'A minor', bpm: 138,
  play: { ...CHIP, lead: 0.46, leadTone: 'pulse', leadGlide: 0.02, counter: 0.4, counterTone: 'square', bells: 0.4, bellTone: 'pluck', comp: 0.36, compTone: 'drive', compPan: 0.2 },
  beats: {
    // At the gallop.
    a: 'chipkick x..xx..xx..xx..x .9, chipsnare ....x.......x... .8, chiphat x.xxx.xxx.xxx.xx .4 @0.2',
    b: 'beater x..xx..xx..xx..x .95, crack ....x.......x... .8, open x...x...x...x... .24 @0.2, chiphat x.xxx.xxx.xxx.xx .32 @-0.2',
    f: 'chipkick x..xx..xx..xx..x .9, chipsnare ....x..xx.xxx.xx .75, tom ........x..x..x. .5 @-0.3',
  },
  parts: {
    a: {
      with: '', chords: 'Am | G | F | E | Am | G | F | E', bass: '1.111.111.111.11', beat: 'a', fill: 'f',
      lead: "1' - . 7 1' 2' 3' - | 2' - . 1' 7 - 5 - | 1' - . 7 6 5 6 - | #7 - . 5 #7 - 2' - | 1' - . 7 1' 2' 3' - | 4' - . 3' 2' - 7 - | 6 1' 3' 6' 5' - 3' - | #7' - - - 5' - - -",
    },
    b: {
      with: 'crash', chords: 'F | G | C | Am | F | G | E | E', bass: '1.111.151.111.1b', beat: 'b', fill: 'f', comp: 'x--x----x--x----',
      lead: "6 . 6 1' 3' - 1' - | 7 . 7 2' 4' - 2' - | 5' - 3' - 7 - 5 - | 1' - - - . . . . | 6 . 6 1' 3' - 5' - | 4' - 2' - 7 - 2' - | #7 - - - 2' - - - | 5' - - - 4' - - -",
      counter: "3 - - - 6 - - - | 4 - - - 7 - - - | 3 - - - 5 - - - | 1 - - - 5 - - - | 3 - - - 6 - - - | 4 - - - 7 - - - | 2 - - - 5 - - - | #7 - - - 5 - - -",
    },
    c: { with: '', chords: 'Dm | Am | E | Am', bass: '1...5...8...5...', beat: 'a', fill: 'f', lead: "4 6 1' 4' 6 1' 4' 6' | 3 5 1' 3' 5 1' 3' 5' | 2 5 #7 2' 5 #7 2' 5' | 1' - 3' - 1'' - - -", bells: "4' - . . 1' - . . | 3' - . . 1' - . . | 2' - . . #7 - . . | 1' - . . . . . ." },
  },
  form: 'a b c a b b',
  octaves: { lead: 4, counter: 4, bells: 5 }, comps: { centre: 50, size: 3 },
});

export const continue987 = song({
  id: 'continue-987', title: 'Continue? 9..8..7', key: 'E phrygian', bpm: 145,
  play: { ...CHIP, basslineTone: 'acid', basslineLevel: 0.9, lead: 0.44, leadTone: 'square', leadGlide: 0.05, leadVibrato: 0.8, counter: 0.4, counterTone: 'pulse', pad: 0.24, padTone: 'hollow', arp: 0.16, arpMode: 'down', arpRate: '16ths', arpGate: 0.35, grit: 0.08, duck: 0.25 },
  beats: {
    a: 'chipkick x..x..x...x..x.. 1, chipsnare ....x.......x... .8, chiphat x.x.x.x.x.x.x.x. .44 @0.2, tom x.....x......... .3 @-0.3',
    b: 'punch x.x...x.x.x...x. 1, chipsnare ....x.......x..x .85, chiphat xxxxxxxxxxxxxxxx .34 @0.2, clank x.....x.....x... .16 @-0.3',
    f: 'chipkick x..x..x..x..x.x. 1, chipsnare xx.xx.xx.xx.xxxx .7',
    t: 'chipkick x.......x....... .9, stick ....x.......x... .5',
  },
  parts: {
    count: { with: 'pad', chords: 'Em | F | Em | F', beat: 't', fill: 'f', lead: "5' . 5' . 4' - - - | . . . . . . . . | 4' . 4' . 3' - - - | . . . . . . . ." },
    boss: {
      with: 'arp', chords: 'Em | F | Em | Dm | Em | F | G | F', bass: '1.1.1.3.1.1.5.3.', beat: 'a', fill: 'f',
      lead: "1 . 1 2 . 1 . 5 | 6 - 5 - 4 - 2 - | 1 . 1 2 . 1 . 7 | 1' - 7 - 5 - 4 - | 1' . 1' 2' . 1' . 5' | 6' - 5' - 4' - 2' - | 3' - 5' - 7' - 5' - | 6' - 4' - 2' - - -",
    },
    rage: {
      with: 'crash', chords: 'Am | Em | F | B7b9 | Am | Em | F | B7b9', bass: '1181118111811181', beat: 'b', fill: 'f',
      lead: "4' - - 3' 1' - 4 - | 5 - - 1' 3' - 5' - | 6' - - 5' 4' - 2' - | #7 - #2' - 4' - 5 - | 6' - - 5' 4' - 1' - | 5' - - 3' 1' - 7 - | 6 - 1' - 2' - 4' - | 4' - - - #2' - - -",
      counter: "1 - 4 - 1 - 4 - | 1 - 5 - 1 - 5 - | 2 - 6 - 2 - 6 - | 5 - #7 - 5 - #7 - ",
    },
  },
  form: 'count boss rage count boss rage rage',
  octaves: { lead: 4, counter: 4 }, pads: { centre: 60, size: 3 },
});
