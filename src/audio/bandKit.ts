/**
 * A band's drums and rhythm instruments, synthesised once into short sample buffers (`musicEngine.ts` plays them).
 *
 * The step sequencer's first fifteen drums (`drums.ts`) build oscillators and filters for every hit. These are plain
 * arithmetic instead: a hit costs one buffer source and one gain, whatever went into making it, which is what lets a
 * phone play a full kit. Everything here is a pure function of its arguments (noise is seeded), so it runs, and is
 * tested, without Web Audio.
 */
import { midiHz } from './notes';

/** The sample rate all of these are written for. */
export const KIT_RATE = 32000;

export const KIT_DRUMS = [
  'punch', 'boom', 'beater', 'gated', 'crack', 'snap', 'brush', 'stick', 'closed', 'open', 'ride', 'cow', 'claves',
  'conga', 'congalow', 'bongo', 'timbale', 'guiro', 'tamb', 'triangle', 'stomp', 'scratch',
  'chipkick', 'chipsnare', 'chiphat', 'impact',
] as const;
export type KitDrum = (typeof KIT_DRUMS)[number];

/** Kicks: what a sidechain listens to. */
export const KICKS: ReadonlySet<string> = new Set(['kick', 'punch', 'boom', 'beater', 'chipkick', 'taiko', 'thud', 'stomp']);

export const COMP_TONES = [
  'nylon', 'steel', 'clean', 'muted', 'skank', 'drive', 'banjo', 'clav', 'rhodes', 'upright', 'organ', 'stab', 'horns', 'pizz',
] as const;
/** What plays the chords in rhythm. */
export type CompTone = (typeof COMP_TONES)[number];

export type StringBass = 'finger' | 'slap' | 'double';

const TAU = Math.PI * 2;

function noise(seed: number): () => number {
  let a = seed | 0 || 1;
  return () => {
    a ^= a << 13;
    a ^= a >>> 17;
    a ^= a << 5;
    return (a >>> 0) / 2147483648 - 1;
  };
}
const seedOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h | 0;
};

/** Scale to a peak, and fade the last few milliseconds so a cut buffer never clicks. */
function finish(d: Float32Array, peak: number, tail = 0.006): Float32Array {
  let top = 1e-9;
  for (const v of d) top = Math.max(top, Math.abs(v));
  const k = peak / top;
  for (let i = 0; i < d.length; i++) d[i] *= k;
  const n = Math.min(d.length, Math.floor(KIT_RATE * tail));
  for (let i = 0; i < n; i++) d[d.length - 1 - i] *= i / n;
  return d;
}

const empty = (secs: number): Float32Array => new Float32Array(Math.floor(KIT_RATE * secs));

/** A sine whose pitch falls from `f0` to `f1` with time constant `drop`, dying away over `decay`. */
function drum(d: Float32Array, f0: number, f1: number, drop: number, decay: number, level: number, attack = 0.001): void {
  let ph = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / KIT_RATE;
    ph += (f1 + (f0 - f1) * Math.exp(-t / drop)) / KIT_RATE;
    d[i] += level * Math.sin(TAU * ph) * Math.exp(-t / decay) * Math.min(1, t / attack);
  }
}

/** Noise through a two-pole band (`lo`..`hi`, one-pole each side), with its own attack and decay. */
function wash(d: Float32Array, rnd: () => number, lo: number, hi: number, decay: number, level: number, attack = 0.0005, from = 0): void {
  const a = 1 - Math.exp((-TAU * hi) / KIT_RATE), b = 1 - Math.exp((-TAU * lo) / KIT_RATE);
  let l = 0, l2 = 0, h = 0;
  for (let i = Math.floor(from * KIT_RATE); i < d.length; i++) {
    const t = i / KIT_RATE - from;
    l += a * (rnd() - l);
    l2 += a * (l - l2);
    h += b * (l2 - h);
    d[i] += level * (l2 - h) * Math.exp(-t / decay) * Math.min(1, t / attack);
  }
}

/** Six detuned square waves, high-passed: a struck cymbal's cluster. */
function metal(d: Float32Array, base: number, cut: number, decay: number, level: number, attack = 0.0005): void {
  const at = [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523].map((m) => (m * base) / KIT_RATE);
  const ph = at.map((_, i) => i * 0.17);
  const c = Math.exp((-TAU * cut) / KIT_RATE);
  let x0 = 0, y0 = 0, x1 = 0, y1 = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / KIT_RATE;
    let s = 0;
    for (let k = 0; k < 6; k++) {
      ph[k] += at[k];
      if (ph[k] >= 1) ph[k] -= 1;
      s += ph[k] < 0.5 ? 1 : -1;
    }
    s /= 6;
    y0 = c * (y0 + s - x0);
    x0 = s;
    y1 = c * (y1 + y0 - x1);
    x1 = y0;
    d[i] += level * y1 * Math.exp(-t / decay) * Math.min(1, t / attack);
  }
}

const squash = (d: Float32Array, drive: number): void => {
  for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * drive);
};

/** One drum, struck once. */
export function renderKitDrum(name: KitDrum): Float32Array {
  const r = noise(seedOf(name));
  let d: Float32Array;
  switch (name) {
    case 'punch':
      d = empty(0.42);
      drum(d, 330, 47, 0.022, 0.13, 1.25);
      wash(d, r, 1800, 9000, 0.004, 0.7);
      squash(d, 1.7);
      return finish(d, 0.98);
    case 'boom':
      d = empty(1.15);
      drum(d, 190, 52, 0.03, 0.3, 1);
      // An octave up, for speakers that have no bottom.
      drum(d, 340, 104, 0.03, 0.2, 0.55);
      wash(d, r, 900, 5000, 0.004, 0.4);
      squash(d, 2.4);
      return finish(d, 0.72);
    case 'beater':
      d = empty(0.34);
      drum(d, 150, 58, 0.03, 0.09, 1);
      drum(d, 260, 116, 0.02, 0.035, 0.25);
      wash(d, r, 500, 3800, 0.009, 0.9);
      squash(d, 1.3);
      return finish(d, 0.95);
    case 'gated': {
      d = empty(0.36);
      drum(d, 260, 178, 0.02, 0.07, 0.8);
      wash(d, r, 400, 9500, 0.55, 0.85);
      // The gate slams shut.
      for (let i = 0; i < d.length; i++) {
        const t = i / KIT_RATE;
        if (t > 0.23) d[i] *= Math.exp(-(t - 0.23) / 0.018);
      }
      squash(d, 1.6);
      return finish(d, 0.9);
    }
    case 'crack':
      d = empty(0.3);
      drum(d, 270, 192, 0.012, 0.055, 0.7);
      drum(d, 410, 331, 0.012, 0.035, 0.35);
      wash(d, r, 1400, 12000, 0.075, 1.25);
      wash(d, r, 3500, 14000, 0.012, 0.8);
      squash(d, 1.8);
      return finish(d, 0.92);
    case 'snap':
      d = empty(0.16);
      wash(d, r, 1500, 3600, 0.01, 1);
      wash(d, r, 1700, 3000, 0.035, 0.9, 0.0008, 0.012);
      return finish(d, 0.8);
    case 'brush':
      d = empty(0.3);
      wash(d, r, 1200, 6500, 0.07, 1, 0.03);
      drum(d, 210, 190, 0.02, 0.03, 0.06);
      return finish(d, 0.55);
    case 'stick':
      d = empty(0.09);
      drum(d, 1720, 1680, 0.01, 0.012, 0.7);
      drum(d, 820, 800, 0.01, 0.018, 0.55);
      wash(d, r, 1500, 6000, 0.005, 0.8);
      return finish(d, 0.75);
    case 'closed':
      d = empty(0.09);
      metal(d, 545, 7000, 0.018, 1);
      wash(d, r, 7500, 14000, 0.014, 0.8);
      return finish(d, 0.6);
    case 'open':
      d = empty(0.42);
      metal(d, 545, 6500, 0.13, 1);
      wash(d, r, 7000, 14000, 0.1, 0.7);
      return finish(d, 0.6);
    case 'ride':
      d = empty(1.1);
      metal(d, 410, 4200, 0.34, 0.8);
      drum(d, 3150, 3150, 1, 0.12, 0.09);
      wash(d, r, 5000, 12000, 0.02, 0.5);
      return finish(d, 0.5);
    case 'cow':
      d = empty(0.3);
      for (const [f, l] of [[562, 0.8], [845, 0.7]] as const) {
        for (let i = 0; i < d.length; i++) {
          const t = i / KIT_RATE;
          d[i] += l * (Math.sin(TAU * f * t) + Math.sin(TAU * f * 3 * t) / 3) * (0.75 * Math.exp(-t / 0.018) + 0.25 * Math.exp(-t / 0.085));
        }
      }
      return finish(d, 0.7);
    case 'claves':
      d = empty(0.1);
      drum(d, 2480, 2480, 1, 0.016, 1, 0.0004);
      return finish(d, 0.75);
    case 'conga':
    case 'congalow':
    case 'bongo': {
      const f = name === 'conga' ? 318 : name === 'congalow' ? 212 : 455;
      d = empty(name === 'bongo' ? 0.22 : 0.42);
      drum(d, f * 1.12, f, 0.012, name === 'bongo' ? 0.045 : 0.1, 1);
      drum(d, f * 1.62, f * 1.51, 0.01, 0.028, 0.35);
      wash(d, r, 600, 4200, 0.006, 0.7);
      return finish(d, 0.85);
    }
    case 'timbale':
      d = empty(0.4);
      drum(d, 480, 432, 0.02, 0.1, 0.8);
      drum(d, 790, 762, 0.02, 0.07, 0.45);
      drum(d, 1290, 1262, 0.02, 0.05, 0.25);
      wash(d, r, 2000, 7000, 0.006, 0.7);
      return finish(d, 0.8);
    case 'guiro':
      d = empty(0.3);
      for (let k = 0; k < 15; k++) wash(d, r, 2400, 5200, 0.0035, 0.35 + 0.045 * k, 0.0004, 0.012 * k + 0.0004 * k * k);
      return finish(d, 0.5);
    case 'tamb':
      d = empty(0.22);
      for (const at of [0, 0.009, 0.021]) wash(d, r, 6500, 13000, 0.035, 0.7, 0.0006, at);
      metal(d, 1240, 8000, 0.05, 0.5);
      return finish(d, 0.5);
    case 'triangle':
      d = empty(1.1);
      for (const [f, l, k] of [[4120, 0.6, 0.4], [6230, 0.4, 0.3], [9150, 0.25, 0.18]] as const) drum(d, f, f, 1, k, l, 0.0004);
      return finish(d, 0.35);
    case 'stomp':
      d = empty(0.45);
      drum(d, 95, 62, 0.04, 0.09, 1);
      wash(d, r, 80, 900, 0.03, 1.8);
      for (const at of [0.004, 0.017]) wash(d, r, 300, 2200, 0.012, 0.5, 0.0008, at);
      return finish(d, 0.92);
    case 'scratch': {
      d = empty(0.24);
      let y = 0, h = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / d.length;
        // The record goes forward, then is pulled back.
        const speed = Math.abs(Math.sin(Math.PI * 2 * t)) * (0.35 + 0.65 * Math.min(1, t * 6)) * Math.min(1, (1 - t) * 8);
        const a = 0.05 + 0.6 * speed;
        y += a * (r() - y);
        h += 0.06 * (y - h);
        d[i] = (y - h) * speed + 0.25 * Math.sin(TAU * 380 * t * (0.4 + speed)) * speed;
      }
      return finish(d, 0.7);
    }
    case 'chipkick': {
      d = empty(0.16);
      let ph = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / KIT_RATE;
        ph = (ph + (52 + 420 * Math.exp(-t / 0.02)) / KIT_RATE) % 1;
        // A four-bit triangle, as the old consoles had it.
        d[i] = (Math.round((ph < 0.5 ? 4 * ph - 1 : 3 - 4 * ph) * 7) / 7) * Math.max(0, 1 - t / 0.15);
      }
      return finish(d, 0.9);
    }
    case 'chipsnare':
    case 'chiphat': {
      const hat = name === 'chiphat';
      d = empty(hat ? 0.045 : 0.15);
      // A shift register clocked slower than the sample rate.
      const every = hat ? 2 : 4;
      let v = 0;
      for (let i = 0; i < d.length; i++) {
        if (i % every === 0) v = r() > 0 ? 1 : -1;
        d[i] = v * Math.max(0, Math.round((1 - i / d.length) * 15) / 15);
      }
      return finish(d, hat ? 0.35 : 0.6);
    }
    case 'impact':
      d = empty(1.9);
      drum(d, 120, 33, 0.09, 0.55, 1.2);
      wash(d, r, 40, 700, 0.3, 2.4);
      wash(d, r, 900, 9000, 0.09, 0.5);
      squash(d, 1.4);
      return finish(d, 0.98, 0.2);
  }
}

interface StringSpec {
  /** Seconds to die away (−60 dB) at A2; higher strings go sooner. */
  ring: number;
  /** 0 dull … 1 bright: the string's own damping. */
  bright: number;
  /** How hard the plectrum is: the cut of the noise that starts the string, 0…1. */
  pick: number;
  /** Where along the string it is struck, 0…0.5. */
  at: number;
}
const STRINGS: Record<'nylon' | 'steel' | 'clean' | 'muted' | 'skank' | 'drive' | 'banjo' | 'clav' | 'pizz' | StringBass, StringSpec> = {
  nylon: { ring: 2.4, bright: 0.45, pick: 0.28, at: 0.24 },
  steel: { ring: 4, bright: 0.86, pick: 0.62, at: 0.16 },
  clean: { ring: 3.4, bright: 0.74, pick: 0.5, at: 0.21 },
  muted: { ring: 0.24, bright: 0.6, pick: 0.6, at: 0.14 },
  skank: { ring: 0.7, bright: 0.72, pick: 0.6, at: 0.12 },
  drive: { ring: 5, bright: 0.8, pick: 0.7, at: 0.13 },
  banjo: { ring: 1.1, bright: 0.95, pick: 0.9, at: 0.07 },
  clav: { ring: 1.2, bright: 0.97, pick: 0.95, at: 0.05 },
  pizz: { ring: 0.55, bright: 0.35, pick: 0.35, at: 0.3 },
  finger: { ring: 3, bright: 0.5, pick: 0.2, at: 0.2 },
  slap: { ring: 2.4, bright: 0.9, pick: 0.85, at: 0.08 },
  double: { ring: 1.6, bright: 0.28, pick: 0.14, at: 0.27 },
};

/**
 * One plucked string (Karplus and Strong's, tuned by an all-pass, struck at a point along its length), added into
 * `d` from sample `from`.
 */
function pluck(d: Float32Array, hz: number, s: StringSpec, rnd: () => number, level: number, from = 0): void {
  // The loop's averaging filter holds each pass back by `1 - b` of a sample.
  const b = 0.5 + 0.5 * s.bright;
  const period = KIT_RATE / hz - (1 - b);
  let n = Math.floor(period);
  let frac = period - n;
  // Kept inside the all-pass's good range.
  if (frac < 0.2) { n--; frac++; }
  if (n < 2) return;
  const ap = (1 - frac) / (1 + frac);
  const line = new Float32Array(n);
  const soft = 0.04 + 0.96 * s.pick;
  let y = 0, mean = 0;
  for (let i = 0; i < n; i++) {
    y += soft * (rnd() - y);
    line[i] = y;
    mean += y;
  }
  mean /= n;
  // Striking at a point silences the harmonics with a node there.
  const comb = Math.max(1, Math.round(n * s.at));
  const wave = new Float32Array(n);
  let rms = 0;
  for (let i = 0; i < n; i++) {
    wave[i] = line[i] - mean - (line[(i + n - comb) % n] - mean);
    rms += wave[i] * wave[i];
  }
  rms = Math.sqrt(rms / n) || 1;
  for (let i = 0; i < n; i++) wave[i] *= (0.3 * level) / rms;
  const ring = s.ring * Math.pow(110 / hz, 0.45);
  const loss = Math.pow(0.001, 1 / (hz * ring));
  let p = 0, last = 0, ax = 0, ay = 0;
  const swell = 24;
  for (let i = from; i < d.length; i++) {
    const v = wave[p];
    const f = loss * (b * v + (1 - b) * last);
    last = v;
    ay = ap * (f - ay) + ax;
    ax = f;
    wave[p] = ay;
    if (++p === n) p = 0;
    d[i] += i - from < swell ? (v * (i - from)) / swell : v;
  }
}

/** A resonance of the instrument's body or a cabinet: a two-pole peak added on top. */
function body(d: Float32Array, hz: number, q: number, level: number): void {
  const w = (TAU * hz) / KIT_RATE, rr = 1 - w / (2 * q);
  const a1 = 2 * rr * Math.cos(w), a2 = -rr * rr, g = (1 - rr) * level * 2;
  let y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = g * x + a1 * y1 + a2 * y2;
    y2 = y1;
    y1 = y;
    d[i] = x + y;
  }
}
function lowpass(d: Float32Array, hz: number, poles = 2): void {
  const a = 1 - Math.exp((-TAU * hz) / KIT_RATE);
  for (let p = 0; p < poles; p++) {
    let y = 0;
    for (let i = 0; i < d.length; i++) d[i] = y += a * (d[i] - y);
  }
}
function highpass(d: Float32Array, hz: number): void {
  const a = 1 - Math.exp((-TAU * hz) / KIT_RATE);
  let y = 0;
  for (let i = 0; i < d.length; i++) {
    y += a * (d[i] - y);
    d[i] -= y;
  }
}

/** Sines that die away, by rotation (no `Math.sin` per sample). `[ratio, level, decay seconds]`. */
function partials(d: Float32Array, hz: number, list: readonly (readonly [number, number, number])[], level: number, attack: number): void {
  for (const [ratio, lv, decay] of list) {
    const f = hz * ratio;
    if (f > KIT_RATE * 0.45) continue;
    const w = (TAU * f) / KIT_RATE, c = Math.cos(w), s = Math.sin(w), k = Math.exp(-1 / (decay * KIT_RATE));
    let x = 1, y = 0, e = lv * level;
    const up = Math.max(1, attack * KIT_RATE);
    for (let i = 0; i < d.length; i++) {
      d[i] += y * e * (i < up ? i / up : 1);
      const nx = x * c - y * s;
      y = x * s + y * c;
      x = nx;
      e *= k;
    }
  }
}

/** Band-limited saws, each note twice slightly apart, through a low-pass that opens and closes. */
function saws(d: Float32Array, hz: readonly number[], cents: number, cut: (t: number) => number, decay: number, attack: number): void {
  const voices = hz.flatMap((f) => [-cents, cents].map((c) => ({ dt: (f * 2 ** (c / 1200)) / KIT_RATE, p: (f * 7.13 + (c > 0 ? 0.37 : 0)) % 1 })));
  let l1 = 0, l2 = 0, a = 0;
  for (let i = 0; i < d.length; i++) {
    const t = i / KIT_RATE;
    let s = 0;
    for (const v of voices) {
      v.p += v.dt;
      if (v.p >= 1) v.p -= 1;
      let x = 2 * v.p - 1;
      // The corner of the saw, rounded off (polyBLEP).
      if (v.p < v.dt) { const u = v.p / v.dt; x -= 2 * u - u * u - 1; }
      else if (v.p > 1 - v.dt) { const u = (v.p - 1) / v.dt; x -= u * u + 2 * u + 1; }
      s += x;
    }
    if (i % 32 === 0) a = 1 - Math.exp((-TAU * Math.min(12000, cut(t))) / KIT_RATE);
    l1 += a * (s - l1);
    l2 += a * (l1 - l2);
    d[i] += l2 * Math.exp(-t / decay) * Math.min(1, t / attack);
  }
}

const COMP_SECS: Record<CompTone, number> = {
  nylon: 1.9, steel: 2.4, clean: 2, muted: 0.22, skank: 0.4, drive: 2.2, banjo: 0.9, clav: 0.7, rhodes: 2, upright: 2, organ: 2.4,
  stab: 0.7, horns: 1.3, pizz: 0.5,
};

/** A chord (or a single note), played once: `down` strums low to high, otherwise high to low. */
export function renderComp(tone: CompTone, midis: readonly number[], down = true): Float32Array {
  const d = empty(COMP_SECS[tone]);
  const notes = [...midis].sort((a, b) => (down ? a - b : b - a));
  const rnd = noise(seedOf(tone + notes.join()));
  const each = 1 / Math.sqrt(Math.max(1, notes.length));
  if (tone === 'rhodes') {
    for (const m of notes) partials(d, midiHz(m), [[1, 1, 0.9], [2, 0.22, 0.5], [3, 0.07, 0.25], [6.2, 0.05, 0.05], [14.1, 0.05, 0.03]], each, 0.002);
    squash(d, 0.9);
    return finish(d, 0.8);
  }
  if (tone === 'upright') {
    for (const m of notes) {
      const f = midiHz(m), long = Math.min(1.5, 90 / f + 0.45);
      partials(d, f, [1, 2, 3, 4, 5, 6, 7].map((k) => [k * Math.sqrt(1 + 0.0004 * k * k), 1 / k ** 1.15, long / (0.6 + 0.4 * k)] as const), each, 0.002);
      partials(d, f * 1.0009, [[1, 0.5, long * 0.8], [2, 0.25, long * 0.5]], each, 0.002);
    }
    const hammer = empty(0.03);
    wash(hammer, rnd, 300, 2600, 0.006, 0.5);
    for (let i = 0; i < hammer.length; i++) d[i] += hammer[i];
    return finish(d, 0.85);
  }
  if (tone === 'organ') {
    for (const m of notes) partials(d, midiHz(m), [[0.5, 0.45, 30], [1, 0.8, 30], [1.5, 0.35, 30], [2, 0.5, 30], [3, 0.22, 30], [4, 0.14, 30], [6.01, 0.05, 0.04]], each, 0.004);
    // The Leslie horn, turning.
    for (let i = 0; i < d.length; i++) d[i] *= 1 + 0.12 * Math.sin((TAU * 6.4 * i) / KIT_RATE);
    squash(d, 0.8);
    return finish(d, 0.7);
  }
  if (tone === 'stab') {
    saws(d, notes.map(midiHz), 7, (t) => 500 + 5200 * Math.exp(-t / 0.09), 0.26, 0.002);
    return finish(d, 0.8);
  }
  if (tone === 'horns') {
    saws(d, notes.map(midiHz), 5, (t) => 350 + 3400 * Math.min(1, t / 0.045) * (0.55 + 0.45 * Math.exp(-t / 0.18)), 0.9, 0.016);
    body(d, 1150, 1.6, 0.5);
    highpass(d, 160);
    squash(d, 0.35);
    return finish(d, 0.8);
  }
  const spec = STRINGS[tone];
  // The plectrum crosses the strings: quicker for a chop than for a ballad.
  const gap = tone === 'muted' || tone === 'skank' || tone === 'clav' || tone === 'pizz' ? 0.0035 : tone === 'drive' ? 0.006 : 0.014;
  notes.forEach((m, k) => pluck(d, midiHz(m), spec, rnd, each * (1 - 0.05 * k), Math.floor(k * gap * KIT_RATE)));
  switch (tone) {
    case 'nylon':
      body(d, 108, 3, 0.7);
      body(d, 215, 3, 0.4);
      lowpass(d, 5200, 1);
      break;
    case 'steel':
      body(d, 118, 3, 0.45);
      body(d, 236, 3, 0.3);
      highpass(d, 85);
      break;
    case 'clean':
    case 'muted':
    case 'skank':
      highpass(d, tone === 'clean' ? 110 : 260);
      body(d, 2100, 1.4, 0.45);
      lowpass(d, 5600, 1);
      squash(d, 0.9);
      break;
    case 'drive':
      highpass(d, 120);
      squash(d, 9);
      lowpass(d, 3300);
      body(d, 2500, 1.3, 0.7);
      body(d, 130, 1.6, 0.3);
      break;
    case 'banjo':
      body(d, 720, 2, 0.9);
      highpass(d, 230);
      break;
    case 'clav':
      highpass(d, 220);
      body(d, 1500, 1.5, 0.7);
      squash(d, 1.8);
      break;
    case 'pizz':
      body(d, 290, 2.5, 0.7);
      body(d, 480, 2.5, 0.4);
      break;
  }
  return finish(d, 0.85, 0.02);
}

/** One note of a plucked bass. */
export function renderStringBass(tone: StringBass, midi: number): Float32Array {
  const d = empty(tone === 'double' ? 1.1 : 1.5);
  const f = midiHz(midi);
  const rnd = noise(seedOf(tone + midi));
  pluck(d, f, STRINGS[tone], rnd, 1);
  if (tone === 'finger') {
    partials(d, f, [[1, 0.42, 0.9], [2, 0.12, 0.4]], 1, 0.004);
    lowpass(d, 1500);
    body(d, 700, 1.2, 0.5);
    squash(d, 1.1);
  } else if (tone === 'slap') {
    partials(d, f, [[1, 0.5, 0.6]], 1, 0.002);
    body(d, 2600, 1.6, 0.5);
    lowpass(d, 6000, 1);
    squash(d, 1.5);
  } else {
    partials(d, f, [[1, 0.6, 0.42], [2, 0.2, 0.22]], 1, 0.006);
    const thump = empty(0.05);
    wash(thump, rnd, 60, 700, 0.012, 0.9);
    for (let i = 0; i < thump.length; i++) d[i] += thump[i];
    lowpass(d, 1300, 1);
    body(d, 105, 2, 0.35);
  }
  return finish(d, 0.9, 0.05);
}

/** One plucked note of a rhythm instrument, for arpeggios and picked melodies. */
export const renderPicked = (tone: CompTone, midi: number): Float32Array => renderComp(tone, [midi]);
