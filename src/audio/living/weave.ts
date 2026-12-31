/**
 * Rain and leaves as numbers (`src/audio/living/weave.ts`): what a drop sounds like on tin, on leaves, on water, on an umbrella
 * and on the ground, strewn over a few seconds that go round without a seam; and what wind draws from foliage.
 */
import { chance } from './calls';

export type RainOn = 'tin' | 'leaves' | 'water' | 'umbrella' | 'ground';
export const RAIN_ON: readonly RainOn[] = ['tin', 'leaves', 'water', 'umbrella', 'ground'];

/** A drop `big` (0 to 1) falls on it. */
export function drop(on: RainOn, big: number, seed: number, rate: number): Float32Array<ArrayBuffer> {
  const r = chance(seed * 31 + RAIN_ON.indexOf(on)), long = { tin: 0.2, leaves: 0.03, water: 0.05, umbrella: 0.09, ground: 0.012 }[on], out = new Float32Array(Math.ceil(long * rate));
  const ring = (hz: number, gain: number, fade: number, rise = 0, from = 0): void => { let phase = 0; for (let i = Math.round(from * rate); i < out.length; i++) { const t = i / rate - from; phase += (2 * Math.PI * hz * (1 + rise * t)) / rate; out[i] += gain * Math.exp(-t / fade) * Math.min(1, t * 3000) * Math.sin(phase); } };
  const hiss = (gain: number, fade: number, dull: number): void => { let low = 0; for (let i = 0; i < out.length; i++) { low += (r() * 2 - 1 - low) * dull; out[i] += gain * Math.exp(-i / rate / fade) * low; } };
  if (on === 'tin') { for (const hz of [410, 770, 1130, 1720, 2480, 3650, 4900]) ring(hz * (0.94 + r() * 0.12), (0.25 + r() * 0.75) * (hz < 1000 ? 0.4 + big : 1 - big * 0.4), 0.012 + (r() * 45) / hz); hiss(0.9, 0.0015, 0.9); }
  else if (on === 'leaves') { hiss(1.4, 0.003 + big * 0.004, 0.35 - big * 0.2); ring(300 + r() * 500, 0.35 * big, 0.008); }
  else if (on === 'water') {
    // The bubble it takes under rings, higher the smaller it is: 3.26 m/s through its radius.
    const radius = 0.0006 + big * 0.0021 * (0.7 + r() * 0.6);
    hiss(0.25, 0.001, 0.8);
    ring(3.26 / radius, 1, 0.004 + radius * 4.5, 4 + r() * 6, 0.003);
  } else if (on === 'umbrella') { ring(190 + r() * 130, 0.9, 0.018); ring(430 + r() * 260, 0.55, 0.011); hiss(0.9, 0.002, 0.5); }
  else hiss(1.3, 0.0016 + big * 0.0015, 0.6);
  return out;
}

/** `seconds` of rain with so many drops a second, mean loudness 0.1, that go on into themselves. */
export function rainOn(on: RainOn, drops: number, seconds: number, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * rate), out = new Float32Array(n), r = chance(RAIN_ON.indexOf(on) * 7 + Math.round(drops)), kinds = Array.from({ length: 28 }, (_, i) => drop(on, (i / 27) ** 2, i, rate));
  for (let i = 0; i < drops * seconds; i++) {
    // Many small, few big ones, near and far.
    const k = kinds[Math.floor(r() ** 1.6 * 28)], at = Math.floor(r() * n), g = 0.12 + r() ** 6;
    for (let j = 0; j < k.length; j++) out[(at + j) % n] += k[j] * g;
  }
  return even(out, 0.1);
}

/** What the wind goes through. */
export type Foliage = 'pine' | 'broadleaf' | 'grass' | 'reeds';
export const FOLIAGE: readonly Foliage[] = ['pine', 'broadleaf', 'grass', 'reeds'];

/** The stuff of each, unshaped: a breath for needles, thousands of small touches for leaves and blades. Mean loudness 0.1, round. */
export function foliage(kind: Foliage, seconds: number, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * rate), out = new Float32Array(n), r = chance(400 + FOLIAGE.indexOf(kind)), touches = { pine: 0, broadleaf: 1500, grass: 2600, reeds: 420 }[kind];
  for (let i = 0; i < n; i++) out[i] = (r() * 2 - 1) * (kind === 'pine' ? 1 : 0.12);
  for (let i = 0; i < touches * seconds; i++) {
    const at = Math.floor(r() * n), long = Math.floor(rate * (kind === 'reeds' ? 0.004 + r() * 0.012 : 0.001 + r() * 0.004)), g = r() ** 3 * 2.2, dull = kind === 'grass' ? 0.95 : kind === 'reeds' ? 0.4 : 0.6;
    let low = 0;
    for (let j = 0; j < long; j++) { low += (r() * 2 - 1 - low) * dull; out[(at + j) % n] += g * low * Math.sin((Math.PI * j) / long); }
  }
  return even(out, 0.1);
}

/** A town far off: engines, tires and air together, all below 300 Hz. Mean loudness 0.1, round. */
export function townHum(seconds: number, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.round(seconds * rate), out = new Float32Array(n), r = chance(77);
  for (let k = 0; k < 90; k++) {
    // Whole turns in the loop, so that it closes; stronger the lower.
    const turns = Math.round((38 + 262 * (k / 90) ** 1.5) * seconds + r() * 3), phase = r() * 6.283, g = 1 / Math.sqrt(1 + k * 0.4), w = (2 * Math.PI * turns) / n;
    for (let i = 0; i < n; i++) out[i] += g * Math.sin(w * i + phase);
  }
  return even(out, 0.1);
}

function even(x: Float32Array<ArrayBuffer>, mean: number): Float32Array<ArrayBuffer> {
  let sum = 0;
  for (const v of x) sum += v * v;
  const k = mean / (Math.sqrt(sum / x.length) || 1);
  for (let i = 0; i < x.length; i++) x[i] *= k;
  return x;
}
