# Curbside's music

All of it is written out as notes and played by `ProceduralMusicEngine`. There are no recordings.

## What plays when

| Situation | Music |
|---|---|
| In a car, radio on | One of nine stations, 36 songs. They go round on the clock whether or not you listen, so the song is part way through when you tune in, and the same station picks up where it would be |
| Getting out | The car's radio plays on for a while, through the bodywork and from where the car stands. Walk away and it is gone |
| On foot, or radio off | The place's own theme |
| After Hours | Its own piece |
| Title | Its own piece. Pause is silent unless **Music when paused** is on |

Two stations came with the new places: CALOR 101.7 (Latin house) in Palmera and HIGH PASS 90.3 (folk and ambient) in Northpass. The car starts on the local station until you turn the dial; after that your choice stays, the next time you play too.

Each of the six places has one theme in four versions: day, dusk, night and rain. The four share a key, a tempo and a length, so one hands over to another at the next bar line without starting again.

Tension runs from 0 to 1. Stars, a close patrol car, races, the stages of a job and unexpected events raise it. The layers come in on the bar: first a pulse, then a figure in the strings, then drums as the tune drops out. They leave once the tension has stayed down for six seconds, or at the next bar when you are wasted or busted. The radio gets a string figure of its own during a chase.

Stings (passed, failed, wasted, busted, stamp, countdown, go, cash, heat, clear, near miss, event) start on the next beat in the key of whatever is playing. A `crossing` sting and `brace()`, which writes music ahead of a loading stall, are there for travel between places; nothing calls them yet.

The desk has channels for score, radio, stings, menu and effects. Voices, the scanner and explosions turn the music down while they last. **Settings → Audio** has volumes for the score, the car radio, effects and voices.

Phones play a lighter version: about 40 sounding voices to a piece (the tune and the bass always play), smaller halls, and ornaments left out first.

## Writing a piece

Pieces are song sheets in `examples/curbside-city/music/`: chord names, tunes in degrees of the scale, bass and rhythm patterns, drum beats, and a form.

```ts
import { song } from 'fresnel-engine';

export const quay = song({
  id: 'quay', title: 'Quay', key: 'A minor', bpm: 104,
  play: { basslineTone: 'finger', basslineLevel: 0.8, comp: 0.5, compTone: 'clean', lead: 0.4, leadTone: 'sax', duck: 0.3 },
  beats: { a: 'punch x...x...x...x... .9, snap ....x.......x... .5, closed ..x...x...x...x. .2 @0.3' },
  parts: {
    a: { chords: 'Am9 | F^7 | Dm9 | E7', bass: '1..1..5...8...5.', comp: 'x..o..x.....x...', beat: 'a', lead: "1 - 3 - 5 - - - | . . . . . . . . | 4 - 3 - 1 - - - | #7, - - - . . . ." },
  },
  form: 'a a',
});
```

In a minor key `3` is already the minor third; the major third of the fifth chord is `#7`. A bar that does not add up, a chord that cannot be read or a part that is missing throws at load.

## Checking it

```sh
npm run test:curbside:music                      # render and measure every piece
node scripts/curbside-music.mjs --write-levels   # after changing a piece
node scripts/curbside-music.mjs --only=city- --wav=/tmp/city   # to listen
```

The script renders each piece in Chromium without a sound card and checks loudness, true peak, gaps, balance over the spectrum and the key it sounds in, then renders a chase, a change to night, a sting and a crossing through the desk. `levels.json` holds the trim that makes the pieces equally loud, with a stamp of the piece it was measured on.

`tests/curbsideMusic.test.ts` reads the notes themselves: tunes in key, parts that do not grate against each other, no two songs alike, the four versions of a place on one grid, and trims that are up to date. It also runs the radio, score, pause and title in the controller against a stand-in for Web Audio.

None of this says whether the music is good. A person has to listen, on a phone speaker and on headphones.
