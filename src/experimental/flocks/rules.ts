/**
 * What the animals of a flock go by, in numbers: the same for the graphics chip (`chip.ts`) and for the page (`page.ts`).
 *
 * After what has been seen of starlings: each minds the seven or so nearest whatever their distance, those at the border
 * pull inwards, a bird turns by banking and keeps its speed, and all stay over a roost. (Ballerini et al. 2008 for the
 * seven, Hildenbrandt, Carere and Hemelrijk 2010 for border, banking and roost.) The dark wave that runs from a falcon is
 * birds rolling over because those next to them just did.
 */
export interface FlockRules {
  /** Metres a side of the squares neighbours are looked for in: nobody sees further than one and a half of them. */
  cell: number;
  /** How fast they like to go, at least and at most, m/s. */
  speed: number;
  slowest: number;
  fastest: number;
  /** Closer than this is too close, m. */
  near: number;
  /** How strongly, m/s² : away from who is too close, the way the others go, and towards them at the border. */
  apart: number;
  align: number;
  gather: number;
  /** Back over the roost from outside it, and up or down to its height (a second squared). */
  home: number;
  level: number;
  /** Half as thick as this a flock is left alone, m. */
  thick: number;
  /** The slow winding of the whole: how strongly (1/s), over how many metres and how many seconds. */
  wind: number;
  windLong: number;
  windTime: number;
  /** Each its own way a little, m/s². */
  whim: number;
  /** Sideways and up or down at most, m/s², and how quickly they roll into a turn, 1/s. */
  turn: number;
  rise: number;
  roll: number;
  /** How steeply they go up or down at most: metres up a metre of way. */
  steep: number;
  /** From something that frightens, m/s². */
  flee: number;
  /** The wave: how long each is rolled over, how long it then takes no notice (s), and how far it rolls, radians. */
  waveTime: number;
  waveRest: number;
  waveRoll: number;
}

export const STARLINGS: FlockRules = {
  cell: 3, speed: 11, slowest: 8, fastest: 19, near: 2.2, apart: 60, align: 8, gather: 30,
  home: 7, level: 0.12, thick: 9, wind: 0.3, windLong: 190, windTime: 21, whim: 2.4, turn: 13, rise: 5, roll: 5, steep: 0.45, flee: 140,
  waveTime: 0.55, waveRest: 1.6, waveRoll: 1.25,
};
