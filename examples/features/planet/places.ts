import type { PlanetPlace } from 'fresnel-engine/experimental';

/** A place to stand on, and the hour by the sun it looks best at. */
export interface Stop extends PlanetPlace {
  id: string;
  name: string;
  hour: number;
}
export const PLACES: readonly Stop[] = [
  { id: 'beach', name: 'Beach', lat: 16.9392, lon: 148.2157, heading: 95, hour: 6.75 },
  { id: 'valley', name: 'Mountain valley', lat: -33.9902, lon: -116.3421, heading: 325, hour: 8.2, up: 24 },
  { id: 'desert', name: 'Desert', lat: 30.621, lon: -49.32, heading: 250, hour: 17.5, up: 9 },
  { id: 'isles', name: 'Islands', lat: 0.2654, lon: -107.4957, heading: 140, hour: 15.5 },
  { id: 'ice', name: 'Ice shelf', lat: 83.7348, lon: 0.0951, heading: 160, hour: 12 },
  { id: 'city', name: 'City at night', lat: 25.335124, lon: 19.854951, heading: -56, hour: 19.1, up: 95 },
];
