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
  /** How strongly, m/s²: away from who is too close, the way the others go, and towards them at the border. */
  apart: number;
  align: number;
  gather: number;
  /** Back over the roost from outside it, m/s², and up or down to its height, 1/s². */
  home: number;
  level: number;
  /** Strays, back to where most of them are, m/s². */
  together: number;
  /** All alike, m/s²: when the thick of the flock is as far from the roost as they may stray, it turns back as one. */
  centre: number;
  /** Half as thick as this a flock is left alone, m. */
  thick: number;
  /** The slow winding of the whole: how strongly (1/s), over how many metres and how many seconds. */
  wind: number;
  windLong: number;
  windTime: number;
  /** Each its own way a little, m/s². */
  whim: number;
  /** What a turn leans against, m/s²: the earth's pull for a bird. */
  weight: number;
  /** Sideways and up or down at most, m/s², and how quickly they roll into a turn, 1/s. */
  turn: number;
  rise: number;
  roll: number;
  /** How steeply they go up or down at most: metres up a metre of way. */
  steep: number;
  /** From something that frightens, m/s². */
  flee: number;
  /** The wave: how long each is rolled over, and how long it then takes no notice, s. */
  waveTime: number;
  waveRest: number;
  /** They keep this far from the ground and from things, m. */
  clear: number;
}

/** Tens of thousands of starlings over their roost. */
export const STARLINGS: FlockRules = {
  cell: 3, speed: 11, slowest: 8, fastest: 19, near: 1.85, apart: 56, align: 8, gather: 30,
  home: 7, level: 0.16, together: 3, centre: 4, thick: 9, wind: 0.3, windLong: 190, windTime: 21, whim: 2.4,
  weight: 9.81, turn: 13, rise: 5, roll: 5, steep: 0.45, flee: 140, waveTime: 0.55, waveRest: 1.6, clear: 5,
};

/** A shoal of sardines that keeps together as a ball. */
export const SARDINES: FlockRules = {
  cell: 0.45, speed: 1.5, slowest: 0.8, fastest: 5, near: 0.3, apart: 14, align: 2.2, gather: 6,
  home: 2.6, level: 0.5, together: 1.1, centre: 0.4, thick: 1.9, wind: 0.35, windLong: 22, windTime: 17, whim: 0.5,
  weight: 4, turn: 3.2, rise: 1.8, roll: 5, steep: 1, flee: 42, waveTime: 0.5, waveRest: 1.2, clear: 0.6,
};

/**
 * The rules for so many of them. A few thousand spread as wide as a hundred thousand would be a swarm of flies: they fly
 * closer together, a little slower and more of one mind, so that they still make one dark cloud.
 */
export function rulesFor(rules: FlockRules, count: number): FlockRules {
  const many = Math.cbrt(count / 60_000), k = Math.min(1.1, Math.max(0.5, many ** 0.6)), wide = Math.max(0.35, many), few = Math.min(1, Math.max(0, (1 - many) / 0.54));
  const less = (n: number, by: number): number => n * (1 - by * few), slow = 0.27;
  return {
    ...rules, cell: rules.cell * k, near: rules.near * k, thick: rules.thick * wide, windLong: rules.windLong * wide, clear: rules.clear * Math.max(0.6, k),
    speed: less(rules.speed, slow), slowest: less(rules.slowest, slow), fastest: less(rules.fastest, slow / 2), align: rules.align * (1 + few), gather: rules.gather * (1 + few / 3), together: rules.together * (1 + few * 1.7), whim: less(rules.whim, 0.5), wind: less(rules.wind, 0.57),
  };
}

/** Seconds a step: what is drawn in between goes on from it. */
export const STEP = 1 / 30;
/** Squares each way neighbours are sorted into (powers of two); what lies further off starts over at the first one. */
export const CELLS = { x: 64, y: 32, z: 64, all: 64 * 32 * 64 } as const;
/** At most so many of one square are looked at, and so many neighbours minded. */
export const LOOKS = 10, MINDED = 7;
/** More than this in the eight squares about one is a crowd. */
export const CROWD = 110;
/** Things that frighten and things in the way, at most, and corners a side of the ground they know. */
export const THREATS = 4, THINGS = 16, GROUND = 64;
/** The slow winding: which way each of its three waves runs, how much shorter and faster it is, where it starts, and how strong. */
export const WINDS = [[0.94, 0.34, 1, 1, 0, 1], [-0.5, 0.87, 1.37, -1.21, 1.7, 1], [-0.71, -0.71, 2.1, 1.7, 4.1, 0.6]] as const;

/** So many of them are asked where the thick of the flock is, and how much of the way there it moves a step. */
export const ASKED = 256, AFTER = 0.12;

/** Something in the way: a tree, a house, a post, from `y0` up to `y1`. */
export interface FlockThing { x: number; z: number; r: number; y0: number; y1: number }
/** What a step goes by besides the rules. Kept by the flock, written in place. */
export interface FlockWorld {
  /** The middle of the roost, and how far they stray from it, m. */
  readonly home: { x: number; y: number; z: number; r: number };
  /** x y z and how far off it frightens, each; 0 far: none. */
  readonly threats: Float32Array;
  /** A hunter, from the thick of the flock, and how far off it frightens; 0: none. */
  readonly hunter: { x: number; y: number; z: number; r: number };
  /** x z r y0, y1 and three to spare, each. */
  readonly things: Float32Array;
  /** Where they are called to, and how strongly, m/s². */
  readonly call: { x: number; y: number; z: number; pull: number };
  /** The ground's height at {@link GROUND}² corners about the roost, how wide a square of them is, and what they stay under. */
  readonly ground: Float32Array;
  readonly middle: { x: number; z: number; wide: number };
  roof: number;
  time: number;
  /** Seconds since they were told to settle, or below 0: they fly. */
  settling: number;
  /** Seconds since they were told to fly up. */
  flying: number;
  /** Places to sit: x y z each, one for the animal of that number. */
  perches: Float32Array;
}

/** A pseudo-random number from 0 to 1 of animal `i`, the same on the chip. */
export function chance(i: number, k: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(k + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Where they start: a flat round cloud over the roost, all going one way. x y z lean, and speed and wave, an animal. */
export function firstPlaces(count: number, q: FlockRules, home: FlockWorld['home'], seed: number): { place: Float32Array; way: Float32Array } {
  const place = new Float32Array(count * 4), way = new Float32Array(count * 4), R = Math.min(home.r * 1.2, Math.cbrt(count) * q.near * 0.8);
  for (let i = 0; i < count; i++) {
    const a = chance(i, seed) * Math.PI * 2, r = R * Math.sqrt(chance(i, seed + 1)), o = i * 4;
    place[o] = home.x + Math.cos(a) * r;
    place[o + 1] = home.y + (chance(i, seed + 2) - 0.5) * R * 0.4;
    place[o + 2] = home.z + Math.sin(a) * r;
    way[o] = q.speed;
    way[o + 2] = (chance(i, seed + 3) - 0.5) * 0.2 * q.speed;
  }
  return { place, way };
}
