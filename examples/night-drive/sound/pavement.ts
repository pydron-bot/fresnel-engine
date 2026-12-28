/**
 * What the road is made of. The route's data doesn't say, so this is made up, the same every night: concrete slabs
 * through St. Louis County and in about one stretch in four beyond it, asphalt elsewhere, and every bridge (those are
 * real) a concrete deck with a steel joint at each end. Stations are in the direction of travel.
 */
import type { RoadJoints } from '../../../src/audio/roadSound';
import type { MainWayId, RouteService } from '../contract';

/** Contraction joints of Missouri's concrete: every 15 feet. */
export const SLAB = 4.572;
/** Deck joints over the piers. */
const SPAN = 32;
const CITY = 46_000;
const STRETCH = 9_000;
const CRACK = 70;
const SCAN = 8;

const hash = (n: number): number => {
  const v = Math.sin(n * 91.7 + 47.3) * 43758.5453;
  return v - Math.floor(v);
};

export interface Pavement {
  /** 0 asphalt, 1 concrete at `x` meters from this way's own beginning. */
  concrete(x: number): number;
  readonly joints: RoadJoints;
  /** Bridges as pairs of beginning and end. */
  readonly bridges: Float64Array;
}

export function pavementOf(route: RouteService, way: MainWayId): Pavement {
  const { length } = route;
  const station = (x: number): number => (way === 'wb' ? x : length - x);
  const place = { way, s: 0, offset: 0 };
  const deck = (x: number): boolean => {
    place.s = station(x);
    return route.sample(place).bridge;
  };
  const ends: number[] = [];
  let was = false;
  for (let x = 0; x < length; x += SCAN) {
    const is = deck(x);
    if (is === was) continue;
    let a = Math.max(0, x - SCAN);
    let b = x;
    while (b - a > 0.05) {
      const m = (a + b) / 2;
      if (deck(m) === was) a = m;
      else b = m;
    }
    ends.push(b);
    was = is;
  }
  if (was) ends.push(length);
  const bridges = Float64Array.from(ends);

  /** The first bridge that ends after `x`. */
  const next = (x: number): number => {
    let lo = 0;
    let hi = bridges.length / 2;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (bridges[m * 2 + 1] <= x) lo = m + 1;
      else hi = m;
    }
    return lo * 2;
  };
  const slabs = (x: number): boolean => {
    const s = station(x);
    return s < CITY || hash(Math.floor(s / STRETCH)) < 0.25;
  };
  const onDeck = (x: number): boolean => {
    const i = next(x);
    return i < bridges.length && x >= bridges[i];
  };

  const joints: RoadJoints = (from, to, visit) => {
    // Pieces of up to a hundred meters are asked for: find what is under each joint, one by one.
    for (let k = Math.floor(from / SLAB) + 1; k * SLAB <= to; k++) {
      const x = k * SLAB;
      if (slabs(x) && !onDeck(x)) visit(x, 0.75 + 0.5 * hash(k));
    }
    for (let k = Math.floor(from / CRACK); k * CRACK <= to; k++) {
      const x = (k + hash(k + 0.5)) * CRACK;
      if (x > from && x <= to && hash(k) < 0.45 && !slabs(x) && !onDeck(x)) visit(x, 0.2 + 0.25 * hash(k + 0.25));
    }
    for (let i = next(from); i < bridges.length && bridges[i] <= to; i += 2) {
      const a = bridges[i];
      const b = bridges[i + 1];
      if (a > from) visit(a, 1.7);
      if (b > from && b <= to) visit(b, 1.7);
      for (let k = Math.max(1, Math.floor((from - a) / SPAN) + 1); a + k * SPAN < Math.min(b - 6, to); k++) visit(a + k * SPAN, 0.55);
    }
  };
  return { concrete: (x) => (slabs(x) || onDeck(x) ? 1 : 0), joints, bridges };
}
