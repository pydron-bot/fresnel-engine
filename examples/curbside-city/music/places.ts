/**
 * The score: a theme for each place, four times over (day, dusk, night, rain), for when the radio is off or the player
 * is on foot. A place's four share a key, a tempo and a bar count, so one takes over from another on the bar without a
 * seam, and each carries the same silent overlays (`MusicDef.overlays`): a pulse, a figure and a drum part that rise
 * with the trouble the player is in. Every theme leaves long gaps in its tune: it plays for hours.
 */
import { song, type MusicDef, type SongPart, type SongSheet } from '../../../src/index';

export type ScorePlace = 'city' | 'sterling' | 'palmera' | 'lowkey' | 'northridge' | 'northpass';
export type ScoreMood = 'day' | 'dusk' | 'night' | 'rain';
export const SCORE_MOODS: readonly ScoreMood[] = ['day', 'dusk', 'night', 'rain'];

interface Variant {
  play: Partial<MusicDef>;
  parts: Record<string, SongPart>;
  form: string;
  octaves?: SongSheet['octaves'];
  comps?: SongSheet['comps'];
}
interface PlaceTheme {
  title: string;
  key: string;
  bpm: number;
  beats: Record<string, string>;
  overlays: NonNullable<MusicDef['overlays']>;
  moods: Record<ScoreMood, Variant>;
}

function theme(id: ScorePlace, t: PlaceTheme): Record<ScoreMood, MusicDef> {
  return Object.fromEntries(SCORE_MOODS.map((mood) => {
    const v = t.moods[mood];
    return [mood, song({
      id: `${id}-${mood}`, title: `${t.title} (${mood})`, key: t.key, bpm: t.bpm, use: mood === 'night' ? 'night' : 'day',
      play: { overlays: t.overlays, echo: 0.3, space: 0.45, room: 3, ...v.play }, beats: t.beats, parts: v.parts, form: v.form,
      octaves: { lead: 4, counter: 5, bells: 5, ...v.octaves }, comps: v.comps, pads: { centre: 60 },
    })];
  })) as Record<ScoreMood, MusicDef>;
}

/** The City: brass and wet asphalt. Its tune climbs a fifth and falls back a step short: 1 5 7 5 4. */
const city = theme('city', {
  title: 'Kerbs and Sirens', key: 'D minor', bpm: 126,
  overlays: { drive: 'chase', driveLevel: 0.62, ostinato: '1.13.1.31.13.154', ostinatoTone: 'bowed', ostinatoLevel: 0.7, ostinatoShift: 0, pulse: 0.55 },
  beats: {
    chase: 'punch x...x...x...x... .9, crack ....x.......x..o .72, closed x.xxx.xxx.xxx.xx .34 @0.2, tom ......x..x....x. .4 @-0.3',
    walk: 'beater x.........x..... .55, snap ........x....... .36, closed ..x...x...x...x. .2 @0.25',
    late: 'boom x............... .5, brush ........x....... .44, closed ....x.......x... .16 @0.25',
  },
  moods: {
    day: {
      play: { pad: 0.26, padTone: 'warm', basslineTone: 'finger', basslineLevel: 0.75, comp: 0.5, compTone: 'rhodes', compPan: -0.2, lead: 0.4, leadTone: 'trumpet', leadVibrato: 0.3, counter: 0.26, counterTone: 'keys', swing: 0.12 },
      parts: {
        walk: { with: 'pad', chords: 'Dm9 | | G13 | | Bb^7 | | A7sus4 | ', bass: '1-----1-..5-.... | ....8---7-5-....', comp: 'x-----o-..x-.... | ................', beat: 'walk' },
        tune: {
          with: 'pad', chords: 'Dm9 | | G13 | | Bb^7 | | A7sus4 | A7', bass: '1-----1-..5-.... | ....8---7-5-..b-', comp: 'x-----o-..x-.... | ................', beat: 'walk',
          lead: "1 - - - 5 - - - | 7 - 5 - 4 - - - | #6 - - - 5 - 4 - | 2 - - - - - . . | 1 - - - 5 - - - | 1' - 7 - 5 - - - | 4 - - - 5 - 4 - | 2 - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    dusk: {
      play: { pad: 0.42, padTone: 'strings', brightness: 0.7, basslineTone: 'sub', basslineLevel: 0.7, lead: 0.42, leadTone: 'sax', leadVibrato: 0.45, leadGlide: 0.06, bells: 0.4, bellTone: 'keys', counter: 0 },
      parts: {
        walk: { with: 'pad', chords: 'Dm9 | | Bb^7 | | Gm9 | | A7sus4 | ', bass: '1-------....1---', beat: 'late', bells: "5' . . . . . 2' . | . . . . . . . . | 5' . . . . . 1' . | . . . . . . . ." },
        tune: {
          with: 'pad', chords: 'Dm9 | | Bb^7 | | Gm9 | | A7sus4 | A7', bass: '1-------....5---', beat: 'late',
          lead: "1' - - - - - 7 - | 5 - - - - - . . | 4 - - 5 7 - - - | 5 - - - . . . . | 1' - - - 2' - 3' - | 2' - - 1' 7 - - - | 5 - - - - - - - | #7, - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.46, padTone: 'hollow', brightness: 0.45, basslineTone: 'reese', basslineLevel: 0.5, arp: 0.13, arpTone: 'pluck', arpRate: '16ths', arpMode: 'updown', arpGate: 0.3, arpBright: 0.5, lead: 0.3, leadTone: 'fuzz', leadGlide: 0.14, leadVibrato: 0.4, bells: 0.36, bellTone: 'glass', echo: 0.4, space: 0.55 },
      parts: {
        walk: { with: 'pad arp', chords: 'Dm9 | | | | Bb^7 | | Gm9 | ', bass: '1--------------- | ............1-b-', beat: 'late' },
        tune: {
          with: 'pad arp', chords: 'Dm9 | | Bb^7 | | Gm9 | | A7b9 | ', bass: '1--------------- | ............5---', beat: 'late',
          lead: "1 - - - 5 - - - | 7 - 5 - 4 - - - | 3 - - - - - 1 - | 5 - - - . . . . | . . . . . . . . | . . 7 - 1' - 7 - | 5 - - - - - 4 - | #7, - - - - - . .",
        },
        still: { with: 'pad', chords: 'Dm9 | | Eb^7 | | Dm9 | | A7sus4 | ', bells: "5' - - - - - - - | . . . . 2' - - - | 4' - - - - - - - | . . . . . . . . | 5' - - - - - - - | . . . . 1' - - - | 4' - - - - - - - | . . . . . . . ." },
      },
      form: 'walk tune still walk',
    },
    rain: {
      play: { pad: 0.36, padTone: 'soft', basslineTone: 'double', basslineLevel: 0.7, lead: 0.62, leadTone: 'piano', comp: 0.42, compTone: 'rhodes', space: 0.6, room: 4, echo: 0.24, lofi: 0.08 },
      parts: {
        walk: { with: 'pad', chords: 'Dm9 | | Gm9 | | Bb^7 | | A7sus4 | ', bass: '1-------5-------', comp: 'x---------o-----', beat: 'late' },
        tune: {
          with: 'pad', chords: 'Dm9 | | Gm9 | | Bb^7 | | A7sus4 | A7', bass: '1-------5-------', comp: 'x--------------- | ................', beat: 'late',
          lead: "5 . 1' . 2' . 5' . | 4' - - - 1' - - - | 4 . 1' . 3' . 5' . | 2' - - - - - . . | 3 . 6 . 1' . 3' . | 5' - - 4' 3' - 1' - | 2' - - - 1' - - - | #7 - - - . . . .",
        },
      },
      form: 'walk tune walk walk', octaves: { lead: 4 },
    },
  },
});

/** Port Sterling: rust, tide and a foghorn a minor third too low. */
const sterling = theme('sterling', {
  title: 'Slack Water', key: 'A minor', bpm: 116,
  overlays: { drive: 'chase', driveLevel: 0.66, ostinato: '1..1..1.2..1.3..', ostinatoTone: 'bowed', ostinatoLevel: 0.72, ostinatoShift: -1, pulse: 0.6 },
  beats: {
    chase: 'beater x.x...x.x.....x. .95, clank ....x.......x... .4 @0.3, crack ....x.......x... .6, closed x.x.x.x.x.x.x.x. .34 @-0.2, tom x..x..x......... .4 @-0.35',
    yard: 'beater x.......x....... .5, clank ......x......... .1 @0.45, stick ....x.......x... .3 @-0.25, shaker x.o.x.o.x.o.x.o. .15 @0.2',
    tide: 'boom x............... .3, brush ........x....... .5',
  },
  moods: {
    day: {
      play: { pad: 0.2, padTone: 'organ', basslineTone: 'finger', basslineLevel: 0.8, comp: 0.42, compTone: 'clean', compPan: 0.25, lead: 0.42, leadTone: 'melodica', leadVibrato: 0.35, counter: 0.2, counterTone: 'trumpet' },
      parts: {
        walk: { with: 'pad', chords: 'Am | | F^7 | | Dm7 | | E7 | ', bass: '1---..1-..3-5--- | ....5---3-1-....', comp: '....x--.....x--.', beat: 'yard' },
        tune: {
          with: 'pad', chords: 'Am | | F^7 | | Dm7 | | E7 | ', bass: '1---..1-..3-5--- | ....5---3-1-..b-', comp: '....x--.....x--.', beat: 'yard',
          lead: "5 - 3 - 1 - - - | 2 - 3 - 5, - - - | 1 - 3 - 5 - 6 - | 5 - - - - - . . | 4 - 6 - 1' - 6 - | 5 - 4 - 3 - 1 - | 2 - - - 4 - 2 - | #7, - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    dusk: {
      play: { pad: 0.4, padTone: 'brass', brightness: 0.55, swell: 1.4, release: 1.8, basslineTone: 'double', basslineLevel: 0.75, lead: 0.62, leadTone: 'trumpet', leadVibrato: 0.35, bells: 0.36, bellTone: 'metal' },
      parts: {
        walk: { with: 'pad', chords: 'Am | | F^7 | | G6 | | Am | ', bass: '1---------------', beat: 'tide', bells: '. . . . . . . . | 5 - - - - - - - ' },
        tune: {
          with: 'pad', chords: 'Am | | F^7 | | Dm7 | | E7sus4 | E7', bass: '1-------....5---', beat: 'tide',
          lead: "1 - - 5 - - - - | 3' - - 2' 1' - 7 - | 1' - - - - - 5 - | 6 - 5 - 3 - - - | 4 - - 1' - - - - | 6 - - 5 4 - 3 - | 4 - - - 2 - - - | #7, - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.42, padTone: 'choir-oo', basslineTone: 'reese', basslineLevel: 0.55, bells: 0.44, bellTone: 'metal', counter: 0.3, counterTone: 'organ', lead: 0.3, leadTone: 'whistle', leadGlide: 0.1, space: 0.65, room: 4.5, echo: 0.44, feedback: 0.55 },
      parts: {
        walk: { with: 'pad', chords: 'Am9 | | | | Bb^7 | | Am9 | ', bass: '1--------------- | ........l-------', beat: 'tide', bells: "1 - - - - - - - | . . . . . . . . | . . 5 - - - - - | . . . . . . . ." },
        tune: {
          with: 'pad', chords: 'Am9 | | F^7 | | Dm9 | | E7b9 | ', bass: '1---------------', beat: 'tide',
          lead: "5 - 3 - 1 - - - | . . . . . . 7 1' | 3' - - - 1' - - - | 7 - 5 - - - . . | 4' - - 3' 1' - - - | 6 - - - . . 4 5 | 4 - - - 2 - - - | #7 - - - - - . .",
        },
        still: { with: 'pad', chords: 'Am9 | | Bb^7 | | F^7 | | E7sus4 | ', bells: "1' - - - . . . . | . . . . . . . . | b2' - - - . . . . | . . . . . . . . | 1' - - - . . . . | . . . . . . . . | 5' - - - . . . . | . . . . . . . ." },
      },
      form: 'walk tune still walk', octaves: { bells: 4 },
    },
    rain: {
      play: { pad: 0.36, padTone: 'hollow', brightness: 0.5, basslineTone: 'double', basslineLevel: 0.75, lead: 0.6, leadTone: 'clean', comp: 0.36, compTone: 'organ', space: 0.55, room: 3.6, sends: { melody: [0.2, 0.45] } },
      parts: {
        walk: { with: 'pad', chords: 'Am | | Dm7 | | F^7 | | E7 | ', bass: '1-------5---3---', comp: 'x-------........ | ................', beat: 'tide' },
        tune: {
          with: 'pad', chords: 'Am | | Dm7 | | F^7 | | E7 | ', bass: '1-------5---3---', beat: 'tide',
          lead: "1 . 5 . 1' . 7 . | 5 . 3 . 2 . 3 . | 4 . 6 . 1' . 4' . | 3' . 1' . 6 . 4 . | 1 . 3 . 6 . 1' . | 5' . 3' . 1' . 6 . | #7 . 2' . 4' . 2' . | #7 - - - 5 - - -",
        },
      },
      form: 'walk tune walk walk',
    },
  },
});

/** Palmera: two chords, a long beach, and the whole night ahead. */
const palmera = theme('palmera', {
  title: 'Neon Tide', key: 'F# minor', bpm: 118,
  overlays: { drive: 'chase', driveLevel: 0.66, ostinato: '1312131413121315', ostinatoTone: 'saw', ostinatoLevel: 0.5, ostinatoShift: 0, pulse: 0.5 },
  beats: {
    chase: 'punch x...x...x...x... .98, clap ....x.......x... .6, open ..x...x...x...x. .3 @0.2, timbale ...x..x....x.xx. .3 @-0.3, closed xxxxxxxxxxxxxxxx .2 @0.3',
    sand: 'punch x.......x....... .5, shaker xoxoxoxoxoxoxoxo .2 @0.25, conga ..xo..x...xo..x. .24 @-0.3',
    neon: 'boom x.......x....... .55, clap ............x... .2, closed ..x...x...x...x. .2 @0.2',
  },
  moods: {
    day: {
      play: { pad: 0.24, padTone: 'glass', basslineTone: 'finger', basslineLevel: 0.75, comp: 0.55, compTone: 'nylon', compPan: -0.2, lead: 0.42, leadTone: 'marimba', counter: 0.24, counterTone: 'flute' },
      parts: {
        walk: { with: 'pad', chords: 'A^7 | | F#m9 | | D^7 | | E6 | ', bass: '1--1..1-..5---.. | ....1-5-8---....', comp: 'x--x--x-..x--x-- | ................', beat: 'sand' },
        tune: {
          with: 'pad', chords: 'A^7 | | F#m9 | | D^7 | | E6 | ', bass: '1--1..1-..5---.. | ....1-5-8---..b-', comp: 'x--x--x-..x--x-- | ................', beat: 'sand',
          lead: "5 . 7 . 3' . 2' . | 7 . . 5 . . . . | 5 . 7 . 1' . 5' . | 3' . . 1' . . . . | 6 . 1' . 3' . 5' . | 3' . 1' . 6 . . . | 7 . 2' . 4' . 2' . | 7 . . . . . . .",
        },
      },
      form: 'walk tune walk walk', octaves: { lead: 4 },
    },
    dusk: {
      play: { pad: 0.42, padTone: 'warm', brightness: 0.9, basslineTone: 'fm', basslineLevel: 0.62, lead: 0.4, leadTone: 'super', leadGlide: 0.06, bells: 0.36, bellTone: 'keys', duck: 0.3 },
      parts: {
        walk: { with: 'pad', chords: 'F#m9 | | D^7 | | A^7 | | E6 | ', bass: '1.1.1.1.....1.1.', beat: 'neon', bells: "5' . 3' . 1' . 5 . | . . . . . . . . " },
        tune: {
          with: 'pad', chords: 'F#m9 | | D^7 | | A^7 | | E6 | ', bass: '1.1.1.1.....1.5.', beat: 'neon',
          lead: "5 - - - - - 1' - | 2' - 1' - 5 - - - | 3' - - - - - 1' - | 6 - - - - - . . | 7 - - - 3' - - - | 5' - - 4' 3' - 2' - | 4' - - - 2' - - - | 7 - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.36, padTone: 'soft', basslineTone: 'fm', basslineLevel: 0.7, arp: 0.17, arpTone: 'pluck', arpRate: '16ths', arpMode: 'updown', arpOctaves: 2, arpGate: 0.35, arpBright: 0.7, lead: 0.36, leadTone: 'whistle', leadGlide: 0.08, duck: 0.45, echo: 0.42, space: 0.45 },
      parts: {
        walk: { with: 'pad arp', chords: 'F#m9 | | | | D^7 | | E6 | ', bass: '..1...1...1...1. | ..1...1...5...b.', beat: 'neon' },
        tune: {
          with: 'pad arp', chords: 'F#m9 | | D^7 | | Bm9 | | C#7sus4 | ', bass: '..1...1...1...8.', beat: 'neon',
          lead: "1' - - - 5 - - - | 7 - - 5 4 - 3 - | 3 - - - - - 5 6 | 1' - - - - - . . | 4' - - 3' 1' - - - | 2' - 1' - 6 - 4 - | 5 - - - - - - - | . . . . . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    rain: {
      play: { pad: 0.4, padTone: 'choir-oo', basslineTone: 'sub', basslineLevel: 0.75, comp: 0.5, compTone: 'rhodes', lead: 0.36, leadTone: 'sax', leadVibrato: 0.5, leadGlide: 0.07, space: 0.6, room: 4 },
      parts: {
        walk: { with: 'pad', chords: 'D^7 | | E6 | | F#m9 | | C#7sus4 | ', bass: '1-------....5---', comp: 'x-----o-........ | ................', beat: 'neon' },
        tune: {
          with: 'pad', chords: 'D^7 | | E6 | | F#m9 | | C#7sus4 | C#7', bass: '1-------....5---', comp: 'x-----o-........ | ................', beat: 'neon',
          lead: "3' - - 2' 1' - - - | 5 - - - - - . . | 2' - - 3' 2' - 7 - | 5 - - - - - . . | 5 - 1' - 3' - 5' - | 4' - - 3' 1' - - - | 4 - - - 5 - - - | #7 - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
  },
});

/** Low Key: nobody is in a hurry, until they are. */
const lowkey = theme('lowkey', {
  title: 'Island Time', key: 'G major', bpm: 112,
  overlays: { drive: 'chase', driveLevel: 1, ostinato: '1.31.31.1.31.35.', ostinatoTone: 'marimba', ostinatoLevel: 0.8, ostinatoShift: 0, pulse: 0.45 },
  beats: {
    chase: 'beater x..x..x.x..x..x. .9, crack ....x.......x... .6, conga x.xx.xx.x.xx.xxx .45 @-0.3, timbale ..x..x....x..x.x .35 @0.3, shaker xoxoxoxoxoxoxoxo .3 @0.2',
    porch: 'beater x.........x..... .42, shaker x.xox.xox.xox.xo .18 @0.3, bongo ..x...x..x....x. .22 @-0.3, stick ........x....... .26',
    moon: 'boom x............... .42, shaker ....x.......x... .16 @0.3',
  },
  moods: {
    day: {
      play: { pad: 0.18, padTone: 'soft', basslineTone: 'double', basslineLevel: 0.85, comp: 0.62, compTone: 'nylon', compPan: 0.2, lead: 0.42, leadTone: 'marimba', counter: 0.3, counterTone: 'whistle', swing: 0.14 },
      parts: {
        walk: { with: 'pad', chords: 'G6 | | C^7 | | G6 | | D7sus4 | ', bass: '1-----5-....1--- | ....5---6-5-....', comp: '..x-..x-..x-o-x-', beat: 'porch' },
        tune: {
          with: 'pad', chords: 'G6 | | C^7 | | Em7 | | D7sus4 | ', bass: '1-----5-....1--- | ....5---6-5-..b-', comp: '..x-..x-..x-o-x-', beat: 'porch',
          lead: "3 . 5 . 6 5 . 3 | . . 5 . . . . . | 4, . 6, . 1 3 . 5 | . . 3 . . . . . | 6 . 5 . 3 5 . 6 | . . 1' . 6 . 5 . | 4 . 2 . 1 2 . 4 | 5 . . . . . . .",
        },
      },
      form: 'walk tune walk walk', octaves: { lead: 5 },
    },
    dusk: {
      play: { pad: 0.4, padTone: 'warm', brightness: 0.7, basslineTone: 'sub', basslineLevel: 0.7, comp: 0.5, compTone: 'steel', compPan: -0.2, lead: 0.42, leadTone: 'harmonica', leadVibrato: 0.4 },
      parts: {
        walk: { with: 'pad', chords: 'C^9 | | G/B | | Am9 | | D7sus4 | ', bass: '1-------....5---', comp: 'x---..o-x---..o- | ................', beat: 'moon' },
        tune: {
          with: 'pad', chords: 'C^9 | | G/B | | Am9 | | D7sus4 | ', bass: '1-------....5---', comp: 'x---..o-x---..o- | ................', beat: 'moon',
          lead: "5 - - - 3 - - - | 2 - 1 - 6, - - - | 7, - - - 2 - 5 - | 3 - - - - - . . | 5 - - - 6 - 1' - | 3' - - 2' 1' - 6 - | 5 - - - 4 - 2 - | 1 - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.42, padTone: 'choir-oo', basslineTone: 'sub', basslineLevel: 0.6, bells: 0.5, bellTone: 'kalimba', lead: 0.34, leadTone: 'flute', leadVibrato: 0.3, space: 0.6, room: 4, echo: 0.4 },
      parts: {
        walk: { with: 'pad', chords: 'G^9 | | | | C^9 | | | ', bass: '1--------------- | ................', beat: 'moon', bells: "5 . 1' . 2' . . . | . . . . . . . . | . . 3' . 5' . 2' . | . . . . . . . ." },
        tune: {
          with: 'pad', chords: 'G^9 | | Em9 | | C^9 | | D7sus4 | ', bass: '1---------------', beat: 'moon',
          lead: "5 - - - 7 - - - | 2' - - - 1' - 7 - | 5 - - - - - 3 - | 2 - - - - - . . | 3 - - - 5 - 7 - | 3' - - - 2' - 1' - | 5 - - - - - - - | . . . . . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    rain: {
      play: { pad: 0.36, padTone: 'glass', basslineTone: 'double', basslineLevel: 0.75, comp: 0.4, compTone: 'nylon', lead: 0.58, leadTone: 'kalimba', space: 0.55, echo: 0.36 },
      parts: {
        walk: { with: 'pad', chords: 'Em9 | | C^9 | | Am9 | | D7sus4 | ', bass: '1-------5-------', comp: 'x---......x-.... | ................', beat: 'moon' },
        tune: {
          with: 'pad', chords: 'Em9 | | C^9 | | Am9 | | D7sus4 | ', bass: '1-------5-------', beat: 'moon',
          lead: "3 . 6, . 3 . 5 . | 7 . 5 . 3 . 2 . | 3 . 5 . 1' . 7 . | 5 . 3 . 2 . . . | 6, . 3 . 5 . 1' . | 2' . 1' . 6 . 3 . | 4 . 5 . 1' . 6 . | 5 . . . 2 . . .",
        },
      },
      form: 'walk tune walk walk', octaves: { lead: 5 },
    },
  },
});

/** Northridge: a long road between trees. Open fifths and a slow slide of strings. */
const northridge = theme('northridge', {
  title: 'Long Shadows', key: 'B minor', bpm: 120,
  overlays: { drive: 'chase', driveLevel: 1, ostinato: '1.111.121.111.31', ostinatoTone: 'bowed', ostinatoLevel: 0.75, ostinatoShift: -1, pulse: 0.5 },
  beats: {
    chase: 'stomp x...x...x...x... .9, tom x..x..x.x..x..x. .55 @-0.3, crack ....x.......x... .62, tamb x.x.x.x.x.x.x.x. .3 @0.25',
    road: 'stomp x............... .42, brush ........x....... .4, shaker x.o.x.o.x.o.x.o. .13 @0.3',
    dark: 'taiko x............... .22',
  },
  moods: {
    day: {
      play: { pad: 0.22, padTone: 'strings', brightness: 0.7, basslineTone: 'double', basslineLevel: 0.85, comp: 0.6, compTone: 'steel', compPan: 0.2, lead: 0.42, leadTone: 'violin', leadVibrato: 0.4 },
      parts: {
        walk: { with: 'pad', chords: 'D | | A/C# | | Bm | | G | ', bass: '1-------....5--- | 1-------........', comp: 'x---x-o-x-o-x-o- | x---....x-o-x-o-', beat: 'road' },
        tune: {
          with: 'pad', chords: 'D | | A/C# | | Bm | | G | ', bass: '1-------....5--- | 1-------........', comp: 'x---x-o-x-o-x-o- | x---....x-o-x-o-', beat: 'road',
          lead: "5 - - - 7 - 3' - | 2' - 1' - 7 - - - | 2' - - - 7 - 4 - | 5 - - - - - . . | 1' - - - 5 - 1' - | 3' - 2' - 1' - - - | 6 - - - 1' - 3' - | 1' - - - . . . .",
        },
      },
      form: 'walk tune walk walk', comps: { centre: 59, size: 5 },
    },
    dusk: {
      play: { pad: 0.46, padTone: 'strings', brightness: 0.6, swell: 1.2, release: 1.6, basslineTone: 'sub', basslineLevel: 0.5, lead: 0.6, leadTone: 'steel', counter: 0.26, counterTone: 'violin', sends: { melody: [0.2, 0.3] } },
      parts: {
        walk: { with: 'pad', chords: 'G^7 | | D | | Em7 | | A7sus4 | ', bass: '1---------------', beat: 'dark' },
        tune: {
          with: 'pad', chords: 'G^7 | | D/F# | | Em7 | | A7sus4 | ', bass: '1---------------', beat: 'dark',
          lead: "3 . 5 6 1' - 6 - | 5 - - - - - . . | 7, . 3 5 7 - 5 - | 3 - - - - - . . | 4 . 6 1' 4' - 3' - | 1' - 6 - 4 - . . | 4 . 5 7 3' - 2' - | 7 - - - . . . .", counter: "3 - - - - - - - | 5 - - - - - - - | 7 - - - - - - - | 5 - - - - - - -",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.5, padTone: 'hollow', brightness: 0.4, basslineTone: 'sub', basslineLevel: 0.6, bells: 0.38, bellTone: 'soft', lead: 0.3, leadTone: 'soft', leadGlide: 0.12, air: 0.5, space: 0.65, room: 4.5 },
      parts: {
        walk: { with: 'pad', chords: 'Bm9 | | | | G^7 | | | ', bass: '1--------------- | ................', beat: 'dark' },
        tune: {
          with: 'pad', chords: 'Bm9 | | Em9 | | G^7 | | A6 | ', bass: '1---------------', beat: 'dark',
          lead: "1 - - - 5 - - - | 4 - - - 2 - - - | 4 - - - 6 - - - | 5 - - - - - . . | 3 - - - 5 - - - | 1' - - - 3' - - - | 2' - - - - - - - | 7 - - - - - . .",
        },
        still: { with: 'pad', chords: 'Bm9 | | C^7 | | Bm9 | | F#7sus4 | ', bells: "5' - - - - - - - | . . . . . . . . | b2' - - - - - - - | . . . . . . . . | 5' - - - - - - - | . . . . . . . . | 1' - - - - - - - | . . . . . . . ." },
      },
      form: 'walk still tune walk',
    },
    rain: {
      play: { pad: 0.42, padTone: 'strings', brightness: 0.5, basslineTone: 'double', basslineLevel: 0.75, lead: 0.62, leadTone: 'piano', comp: 0, space: 0.6, room: 4 },
      parts: {
        walk: { with: 'pad', chords: 'Bm9 | | D6 | | A6 | | G^7 | ', bass: '1-------........', beat: 'dark' },
        tune: {
          with: 'pad', chords: 'Bm9 | | D6 | | A6 | | G^7 | ', bass: '1-------5-------', beat: 'dark',
          lead: "1' . 5 . 2' . 5 . | 3' . 2' . 1' . 5 . | 3' . 5 . 7 . 5 . | 3' - - - 1' . . . | 2' . 7 . 4 . 7 . | 5 . 4 . 2 . . . | 6 . 1' . 3' . 5' . | 3' . . . 1' . . .",
        },
      },
      form: 'walk tune walk walk',
    },
  },
});

/** Northpass: thin air. A piano somebody left in a lodge, and the wind answering. */
const northpass = theme('northpass', {
  title: 'Above the Larches', key: 'E minor', bpm: 108,
  overlays: { drive: 'chase', driveLevel: 0.55, ostinato: '1..2..3.2..1..2.', ostinatoTone: 'string', ostinatoLevel: 0.95, ostinatoShift: 0, pulse: 0.5 },
  beats: {
    chase: 'taiko x...x.x.x...x.x. .5, tom ..x..x....x..xx. .5 @-0.3, stick ....x.......x... .6 @0.2, stomp x.......x....... .8, tamb ..x...x...x...x. .3 @0.3',
    trail: 'stomp x............... .32, brush ........x....... .34, triangle ............x... .07 @0.4',
    peak: 'taiko x............... .16',
  },
  moods: {
    day: {
      play: { pad: 0.24, padTone: 'soft', basslineTone: 'double', basslineLevel: 0.8, comp: 0.5, compTone: 'nylon', compPan: -0.2, lead: 0.56, leadTone: 'steel', counter: 0.3, counterTone: 'flute', air: 0.3 },
      parts: {
        walk: { with: 'pad', chords: 'G | | D/F# | | Em7 | | C^9 | ', bass: '1-------........ | ....5-------....', comp: 'x---o---x-o-.... | ................', beat: 'trail' },
        tune: {
          with: 'pad', chords: 'G | | D/F# | | Em7 | | C^9 | ', bass: '1-------........ | ....5-------....', comp: 'x---o---x-o-.... | ................', beat: 'trail',
          lead: "3 5 7 . 2' - 7 - | 5 - 3 - - - . . | 7, 2 4 . 7 - 2' - | 4 - - - - - . . | 1 3 5 . 7 - 5 - | 3 - 2 - 1 - . . | 6, 1 3 . 5 - 7 - | 5 - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
    dusk: {
      play: { pad: 0.5, padTone: 'strings', brightness: 0.6, swell: 1.6, release: 2, choir: 0.16, choirVowel: 'oo', basslineTone: 'sub', basslineLevel: 0.6, lead: 0.4, leadTone: 'violin', leadVibrato: 0.45, air: 0.3, space: 0.6, room: 4.5 },
      parts: {
        walk: { with: 'pad choir', chords: 'C^9 | | G/B | | Am9 | | Em9 | ', bass: '1---------------', beat: 'peak' },
        tune: {
          with: 'pad choir', chords: 'C^9 | | G/B | | Am9 | | Bm7 | ', bass: '1---------------', beat: 'peak',
          lead: "5 - - - - - 7 - | 3' - - - 2' - 1' - | 7 - - - - - 5 - | 3 - - - - - . . | 4 - - - 5 - 7 - | 1' - - 2' 3' - 5' - | 4' - - - 2' - - - | 7 - - - - - . .",
        },
      },
      form: 'walk tune walk walk',
    },
    night: {
      play: { pad: 0.46, padTone: 'glass', basslineTone: 'sub', basslineLevel: 0.5, bells: 0.44, bellTone: 'piano', air: 0.6, space: 0.75, room: 5, echo: 0.4, swell: 1.6, release: 2.4 },
      parts: {
        walk: { with: 'pad', chords: 'Em9 | | | | C^9 | | | ', bells: "1' - - - - - - - | . . . . 5 - - - | . . . . . . . . | . . . . . . . ." },
        tune: { with: 'pad', chords: 'Em9 | | C^9 | | G6 | | Bm7 | ', bass: '1---------------', beat: 'peak', bells: "5 - - - 1' - - - | 2' - - - 1' - 7 - | 5 - - - 3 - - - | . . . . . . . . | 5 - - - 7 - - - | 3' - - - 2' - 7 - | 4 - - - - - - - | . . . . . . . ." },
      },
      form: 'walk tune walk walk', octaves: { bells: 4 },
    },
    rain: {
      play: { pad: 0.44, padTone: 'choir-oo', basslineTone: 'double', basslineLevel: 0.7, lead: 0.6, leadTone: 'nylon', space: 0.6, room: 4, air: 0.2 },
      parts: {
        walk: { with: 'pad', chords: 'C^9 | | G6 | | Am9 | | Bm7 | ', bass: '1-------........', beat: 'peak' },
        tune: {
          with: 'pad', chords: 'C^9 | | G6 | | Am9 | | Bm7 | ', bass: '1-------5-------', beat: 'peak',
          lead: "6, 1 3 5 3 1 5, 1 | 3 - - - . . . . | 3 5 7 1' 7 5 3 2 | 5 - - - . . . . | 4, 6, 1 3 4 3 1 6, | 5, - - - . . . . | 5, 7, 2 4 7 4 2 7, | 5, - - - . . . .",
        },
      },
      form: 'walk tune walk walk',
    },
  },
});

export const PLACE_THEMES: Readonly<Record<ScorePlace, Record<ScoreMood, MusicDef>>> = { city, sterling, palmera, lowkey, northridge, northpass };

/** Which theme a map has: its own, or the one it is nearest in spirit. */
export function placeOf(mapId: string): ScorePlace {
  if (mapId in PLACE_THEMES) return mapId as ScorePlace;
  return mapId === 'testlake' ? 'lowkey' : 'city';
}
