/** Ten people from the same file. */
import type { BodyBuild } from '../../../src/experimental/people';

export const TEN: readonly { name: string; build: BodyBuild }[] = [
  { name: 'average', build: {} },
  { name: 'slim', build: { height: 1.78, weight: -1.6 } },
  { name: 'heavy', build: { height: 1.74, weight: 1.8 } },
  { name: 'tall', build: { height: 1.93, weight: -0.2, legs: 0.6 } },
  { name: 'short', build: { height: 1.56, weight: 0.2, pear: 0.8 } },
  { name: 'strong', build: { height: 1.82, weight: 0, muscle: 1.8, pear: -1 } },
  { name: 'pear', build: { height: 1.66, weight: 0.4, pear: 1.7 } },
  { name: 'lanky', build: { height: 1.88, weight: -1.8, legs: 1 } },
  { name: 'stout', build: { height: 1.62, weight: 1.4, muscle: 0.6 } },
  { name: 'light', build: { height: 1.6, weight: -1.2, pear: 0.9 } },
];
