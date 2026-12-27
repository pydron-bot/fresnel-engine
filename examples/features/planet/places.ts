import type { PlanetPlace } from 'fresnel-engine/experimental';

/** A place to stand on, and the hour by the sun it looks best at. */
export interface Stop extends PlanetPlace {
  id: string;
  name: string;
  hour: number;
}
export const PLACES: readonly Stop[] = [
  { id: 'beach', name: 'Beach', lat: 16.9392, lon: 148.2157, heading: 0, hour: 17.4 },
  { id: 'valley', name: 'Mountain valley', lat: 44.5581, lon: -46.5842, heading: 0, hour: 8.2 },
  { id: 'desert', name: 'Desert', lat: 30.621, lon: -49.32, heading: 0, hour: 17.2 },
  { id: 'isles', name: 'Islands', lat: 1.1839, lon: 103.8176, heading: 0, hour: 15.5 },
  { id: 'ice', name: 'Ice shelf', lat: 83.7348, lon: 0.0951, heading: 0, hour: 12 },
  { id: 'city', name: 'City at night', lat: 36.2256, lon: -14.727, heading: -90, hour: 20.2, up: 130 },
];
