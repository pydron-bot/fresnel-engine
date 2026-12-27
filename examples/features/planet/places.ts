import type { PlanetPlace } from 'fresnel-engine/experimental';

/** A place to stand on, and the hour by the sun it looks best at. */
export interface Stop extends PlanetPlace {
  id: string;
  name: string;
  hour: number;
  /** Which way to look on a screen held upright, where less fits beside each other. */
  upright?: number;
}
export const PLACES: readonly Stop[] = [
  { id: 'beach', name: 'Beach', lat: 16.9913, lon: -6.7252, heading: 98, hour: 6.35, upright: 78 },
  { id: 'valley', name: 'Mountain valley', lat: 44.7108, lon: -138.5522, heading: 235, hour: 7.6, up: 20 },
  { id: 'desert', name: 'Desert', lat: 30.621, lon: -49.32, heading: 250, hour: 17.5, up: 9 },
  { id: 'isles', name: 'Islands', lat: 0.2654, lon: -107.4957, heading: 60, hour: 15.5, up: 500 },
  { id: 'ice', name: 'Ice shelf', lat: 80.838, lon: -47.6427, heading: 38, hour: 6.4, up: 40 },
  { id: 'city', name: 'City at night', lat: -4.986608, lon: -150.845235, heading: -42.7, hour: 18.75, up: 120 },
];
