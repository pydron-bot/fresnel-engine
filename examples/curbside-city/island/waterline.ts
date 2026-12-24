/**
 * Where the sea stands at this moment, for the game: the ground's shader draws the swash running up the beach and
 * back (`islandGround.ts`), and a wheel throws water only where that is. The same formula and the same noise bytes,
 * read on the CPU.
 */
import { worldLight } from '../../../src/kits/urban/index';

/** Seconds between two waves on the beach. */
export const WAVE_PERIOD = 7;
/** Farther from the coast than this no wave reaches, m. */
export const WAVES_REACH = 5;
/** How fast it gets deeper going out, m per m, and how deep it is drawn at most here. */
const SLOPE = 0.13;
const DEEPEST = 2.5;

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** `ubNoise` (`worldNoise`) at a point. */
export function noiseAt(x: number, y: number): number {
  const { data, width } = (worldLight.noise.value as { image: { data: Uint8Array; width: number } }).image;
  const mask = width - 1;
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const at = (a: number, b: number): number => data[(b & mask) * width + (a & mask)] / 255;
  const top = at(i, j) * (1 - u) + at(i + 1, j) * u;
  return top * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}
/** `ubFbm`. */
export const fbmAt = (x: number, y: number): number =>
  noiseAt(x, y) * 0.6 + noiseAt(x * 2.13 + 17, y * 2.13 + 17) * 0.28 + noiseAt(x * 4.37 + 41, y * 4.37 + 41) * 0.12;

/**
 * Metres of water over the ground at (x, z), 0 where it is dry now. `coast` and `sand`: the field's distances there
 * (+ on land, + on sand), `time` the shaders' clock.
 */
export function waterDepth(x: number, z: number, coast: number, sand: number, time: number): number {
  if (coast > WAVES_REACH) return 0;
  const shore = coast + (fbmAt(x * 0.09, z * 0.09) - 0.5) * 3 + (noiseAt(x * 0.6, z * 0.6) - 0.5) * 0.8;
  const beachSand = sand > -20 ? sand + (noiseAt(x * 0.12, z * 0.12) - 0.5) * 6 : -100;
  const beach = 1 - smoothstep(3, 20, shore - beachSand);
  const t = time / WAVE_PERIOD + noiseAt(x * 0.017, z * 0.017) * 0.9 + noiseAt(x * 0.07, z * 0.07) * 0.08;
  const wave = t - Math.floor(t);
  const run = wave < 0.2 ? Math.sin((wave / 0.2) * 1.5708) : 1 - smoothstep(0.2, 0.95, wave);
  const edge = (0.5 + 3.5 * beach) * run - 0.6 + (noiseAt(x * 0.9, z * 0.9 + time * 0.15) - 0.5) * 0.7 * beach;
  return Math.min(DEEPEST, Math.max(0, (edge - shore) * SLOPE));
}
