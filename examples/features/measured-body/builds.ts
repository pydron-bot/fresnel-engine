/** Ten people from the same file, and six women and six men. */
import { someBody, type BodyBuild } from '../../../src/experimental/people';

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

/** Nobody described these: each is a number. */
export const TWELVE: readonly { name: string; build: BodyBuild }[] = [2, 5, 9, 14, 21, 30].flatMap((seed) => [-1, 1].map((sex) => ({ name: `${sex > 0 ? 'woman' : 'man'} ${seed}`, build: someBody(seed * 2 + +(sex > 0), sex) }))).sort((a, b) => b.name.length - a.name.length);
