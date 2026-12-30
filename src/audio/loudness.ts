/**
 * Measuring rendered music (`src/audio/loudness.ts`): loudness (ITU-R BS.1770, in LUFS), peaks, silence, spectral
 * balance, chroma and the pulse. Plain arithmetic on samples, for tools and tests that check a piece nobody has listened to yet.
 */

type Channels = readonly Float32Array[];

function biquad(d: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float32Array {
  const out = new Float32Array(d.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < d.length; i++) {
    const x = d[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    out[i] = y1 = y;
  }
  return out;
}

/** The standard's weighting for how the ear hears level: a high shelf, then a high-pass. Each b0 b1 b2 a1 a2. */
export function kWeights(rate: number): [number, number, number, number, number][] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: [number, number, number, number, number] = [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]];
}

export function kWeighted(d: Float32Array, rate: number): Float32Array {
  const [shelf, cut] = kWeights(rate);
  return biquad(biquad(d, ...shelf), ...cut);
}

const lufs = (power: number): number => -0.691 + 10 * Math.log10(Math.max(1e-12, power));

export interface Loudness {
  /** Whole-piece loudness, LUFS, with the standard's gates. */
  integrated: number;
  /** The loudest three seconds. */
  shortTerm: number;
  /** Between the quiet and the loud three-second stretches (10th and 95th percentile), LU. */
  range: number;
  /** Highest sample, dBFS, and the highest between samples (four times oversampled). */
  peak: number;
  truePeak: number;
  /** The longest stretch below −50 LUFS, seconds. */
  silence: number;
}

export function measureLoudness(channels: Channels, rate: number): Loudness {
  const hop = Math.floor(rate / 10), n = channels[0].length;
  const blocks = Math.max(0, Math.floor(n / hop));
  const tenth = new Float64Array(blocks);
  let peak = 0;
  for (const d of channels) {
    const w = kWeighted(d, rate);
    for (let b = 0; b < blocks; b++) {
      let s = 0;
      for (let i = b * hop, e = i + hop; i < e; i++) s += w[i] * w[i];
      tenth[b] += s / hop;
    }
    for (const v of d) peak = Math.max(peak, Math.abs(v));
  }
  const over = (len: number): number[] => {
    const out: number[] = [];
    let s = 0;
    for (let b = 0; b < blocks; b++) {
      s += tenth[b];
      if (b >= len) s -= tenth[b - len];
      if (b >= len - 1) out.push(Math.max(0, s / len));
    }
    return out;
  };
  const momentary = over(4), short = over(30);
  const mean = (v: number[]): number => (v.length ? v.reduce((a, x) => a + x, 0) / v.length : 0);
  const heard = momentary.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(heard)) - 10;
  const levels = short.map(lufs).filter((l) => l > -70).sort((a, b) => a - b);
  let run = 0, silence = 0;
  for (const p of momentary) {
    run = lufs(p) < -50 ? run + 0.1 : 0;
    silence = Math.max(silence, run);
  }
  return {
    integrated: lufs(mean(heard.filter((p) => lufs(p) > gate))),
    shortTerm: levels[levels.length - 1] ?? -120,
    range: levels.length ? levels[Math.floor(levels.length * 0.95)] - levels[Math.floor(levels.length * 0.1)] : 0,
    peak: 20 * Math.log10(Math.max(1e-9, peak)),
    truePeak: 20 * Math.log10(Math.max(1e-9, peak, ...channels.map((d) => betweenSamples(d, peak * 0.7)))),
    silence,
  };
}

/** Peaks between samples, near the samples already above `from` (a 12-point windowed sinc), from sample `start` on. */
export function betweenSamples(d: Float32Array, from: number, start = 0): number {
  let top = 0;
  for (let i = Math.max(6, start - 6); i < d.length - 6; i++) {
    if (Math.abs(d[i]) < from) continue;
    for (const f of [0.25, 0.5, 0.75]) {
      let s = 0;
      for (let k = -5; k <= 6; k++) {
        const x = f - k;
        s += d[i + k] * (Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5));
      }
      top = Math.max(top, Math.abs(s));
    }
  }
  return top;
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + half; k++) {
        const j = k + half;
        const xr = re[j] * cr - im[j] * ci, xi = re[j] * ci + im[j] * cr;
        re[j] = re[k] - xr;
        im[j] = im[k] - xi;
        re[k] += xr;
        im[k] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export const BANDS = [['sub', 20, 60], ['bass', 60, 250], ['low mid', 250, 800], ['mid', 800, 2500], ['presence', 2500, 6000], ['air', 6000, 16000]] as const;

export interface Spectrum {
  /** Share of the energy in each of `BANDS`, dB below the whole. */
  bands: number[];
  /** Energy by pitch class from C, summing to 1. */
  chroma: number[];
  /** How much new sound arrives in each hop (`hop` seconds). */
  onsets: Float32Array;
  hop: number;
}

export function measureSpectrum(channels: Channels, rate: number): Spectrum {
  const n = 4096, hop = 1024;
  const frames = Math.max(1, Math.floor((channels[0].length - n) / hop));
  const window = Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  const re = new Float64Array(n), im = new Float64Array(n), was = new Float64Array(n / 2);
  const bands = BANDS.map(() => 0), chroma = Array<number>(12).fill(0);
  const onsets = new Float32Array(frames);
  const bandOf = new Int8Array(n / 2).fill(-1), pcOf = new Int8Array(n / 2).fill(-1);
  for (let k = 1; k < n / 2; k++) {
    const f = (k * rate) / n;
    bandOf[k] = BANDS.findIndex(([, lo, hi]) => f >= lo && f < hi);
    const m = 69 + 12 * Math.log2(f / 440);
    // Where a semitone is wider than a bin, and only near the note itself.
    if (f > 190 && f < 2100 && Math.abs(m - Math.round(m)) < 0.35) pcOf[k] = ((Math.round(m) % 12) + 12) % 12;
  }
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < n; i++) {
      let x = 0;
      for (const d of channels) x += d[t * hop + i];
      re[i] = x * window[i];
      im[i] = 0;
    }
    fft(re, im);
    let flux = 0;
    for (let k = 1; k < n / 2; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      if (bandOf[k] >= 0) bands[bandOf[k]] += p;
      if (pcOf[k] >= 0) chroma[pcOf[k]] += Math.sqrt(p);
      const l = Math.log1p(Math.sqrt(p) * 4);
      if (l > was[k]) flux += l - was[k];
      was[k] = l;
    }
    onsets[t] = flux;
  }
  const all = bands.reduce((a, b) => a + b, 0) || 1, tones = chroma.reduce((a, b) => a + b, 0) || 1;
  return { bands: bands.map((b) => 10 * Math.log10(Math.max(1e-9, b / all))), chroma: chroma.map((c) => c / tones), onsets, hop: hop / rate };
}

/**
 * How strongly the onsets repeat every `beat` seconds, 0 … 1, set against the periods either side of it that are no
 * musical fraction of it: well above their level, the piece is in time at that tempo.
 */
export function pulseClarity(s: Pick<Spectrum, 'onsets' | 'hop'>, beat: number): { at: number; off: number } {
  const { onsets } = s;
  const mean = onsets.reduce((a, b) => a + b, 0) / Math.max(1, onsets.length);
  const x = onsets.map((v) => v - mean);
  let power = 0;
  for (const v of x) power += v * v;
  const corr = (secs: number): number => {
    const lag = secs / s.hop, i = Math.floor(lag), f = lag - i;
    let a = 0;
    for (let t = 0; t + i + 1 < x.length; t++) a += x[t] * (x[t + i] * (1 - f) + x[t + i + 1] * f);
    return power > 0 ? a / power : 0;
  };
  // Four beats and eight smooth out a groove whose strokes fall between them.
  const score = (b: number): number => Math.max(corr(b * 4), corr(b * 8));
  return { at: score(beat), off: Math.max(score(beat * 0.93), score(beat * 1.07)) };
}

const PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};
/** The keys a chroma fits, best first (Krumhansl and Kessler's profiles). */
export function guessKeys(chroma: readonly number[]): { tonic: number; mode: 'major' | 'minor'; fit: number }[] {
  const norm = (v: readonly number[]): number[] => {
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    const d = v.map((x) => x - m);
    const l = Math.hypot(...d) || 1;
    return d.map((x) => x / l);
  };
  const c = norm(chroma);
  const out = [];
  for (const mode of ['major', 'minor'] as const) {
    const p = norm(PROFILES[mode]);
    for (let tonic = 0; tonic < 12; tonic++) out.push({ tonic, mode, fit: c.reduce((a, v, i) => a + v * p[(i - tonic + 12) % 12], 0) });
  }
  return out.sort((a, b) => b.fit - a.fit);
}
