/**
 * What a sound measures while it plays: level, true peak, loudness (as `loudness.ts` measures a file), spectrum and how
 * wide it is. And what an effect costs.
 */
import { betweenSamples, kWeights } from './loudness';
import { twoSided, type SoundEffect } from './rack';

/** Loudness of a sound that comes in pieces, by the same standard as `measureLoudness`. It makes nothing while it runs. */
export class RunningLoudness {
  private readonly hop: number;
  private readonly weights: number[];
  /** Two filters with four numbers each, a side. */
  private readonly states: Float64Array[];
  private sum = 0;
  private count = 0;
  /** The last thirty tenths of a second. */
  private readonly tenths = new Float64Array(30);
  private seen = 0;
  /** All moments so far, by loudness in steps of 0.1: a night of them takes no more room than a minute. */
  private readonly counts = new Uint32Array(800);
  private readonly powers = new Float64Array(800);

  constructor(rate: number, channels = 2) {
    this.hop = Math.floor(rate / 10);
    this.weights = kWeights(rate).flat();
    this.states = Array.from({ length: channels }, () => new Float64Array(8));
  }

  /** `count` samples of each side, from `from` on. */
  push(channels: readonly Float32Array[], from = 0, count = channels[0].length - from): void {
    const w = this.weights;
    for (let i = from; i < from + count; i++) {
      for (let c = 0; c < this.states.length; c++) {
        const s = this.states[c];
        let x = (channels[c] ?? channels[0])[i];
        for (let f = 0; f < 2; f++) {
          const k = f * 5, m = f * 4;
          const y = w[k] * x + w[k + 1] * s[m] + w[k + 2] * s[m + 1] - w[k + 3] * s[m + 2] - w[k + 4] * s[m + 3];
          s[m + 1] = s[m];
          s[m] = x;
          s[m + 3] = s[m + 2];
          s[m + 2] = y;
          x = y;
        }
        this.sum += x * x;
      }
      if (++this.count === this.hop) this.tenth();
    }
  }

  private tenth(): void {
    this.tenths[this.seen++ % 30] = this.sum / this.hop;
    this.sum = this.count = 0;
    if (this.seen < 4) return;
    const p = this.power(4), l = lufs(p);
    if (l <= -70) return;
    const bin = Math.min(799, Math.floor((l + 70) * 10));
    this.counts[bin]++;
    this.powers[bin] += p;
  }

  private power(n: number): number {
    let s = 0;
    for (let k = 1; k <= Math.min(n, this.seen); k++) s += this.tenths[(this.seen - k + 30) % 30];
    return s / n;
  }

  /** The last 0.4 seconds, LUFS. */
  get momentary(): number {
    return lufs(this.power(4));
  }
  /** The last three seconds. */
  get shortTerm(): number {
    return lufs(this.power(30));
  }
  /** Since the start or the last `reset`, quiet stretches left out as the standard says. */
  get integrated(): number {
    const over = (bin: number): number => {
      let n = 0, p = 0;
      for (let i = Math.max(0, bin); i < 800; i++) {
        n += this.counts[i];
        p += this.powers[i];
      }
      return n ? p / n : 0;
    };
    const all = over(0);
    return all ? lufs(over(Math.floor((lufs(all) - 10 + 70) * 10))) : lufs(0);
  }

  reset(): void {
    this.counts.fill(0);
    this.powers.fill(0);
    this.tenths.fill(0);
    this.seen = this.sum = this.count = 0;
  }
}

const lufs = (power: number): number => -0.691 + 10 * Math.log10(Math.max(1e-12, power));
const db = (x: number): number => 20 * Math.log10(Math.max(1e-6, x));

export interface SoundReading {
  /** The average and the highest of the two sides over the last look, dBFS. */
  level: number;
  peak: number;
  /** The highest since the last `reset`, between the samples too, dBTP. */
  truePeak: number;
  /** Did it get past full scale since the last `reset`? */
  over: boolean;
  /** LUFS: the last 0.4 s, the last 3 s, and since the last `reset`. */
  momentary: number;
  shortTerm: number;
  integrated: number;
  /** 1: the same on both sides. 0: nothing in common. Below: it is lost where both sides come from one loudspeaker. */
  together: number;
  /** How much of it is only at the sides, 0 … 1. */
  width: number;
}

export interface SoundMeterOptions {
  /** Points of the spectrum are half of this; a power of two. Default 4096. */
  size?: number;
}

/** Listens at one point. Call `read` once a frame; it makes nothing new. */
export class SoundMeter {
  readonly reading: SoundReading = { level: -120, peak: -120, truePeak: -120, over: false, momentary: -120, shortTerm: -120, integrated: -120, together: 1, width: 0 };
  readonly loudness: RunningLoudness;
  /** dBFS from 0 Hz to half the sample rate, as of the last `readSpectrum`. */
  readonly spectrum: Float32Array<ArrayBuffer>;
  private readonly split: ChannelSplitterNode;
  private readonly ears: AnalyserNode[];
  private readonly wave: Float32Array<ArrayBuffer>[];
  private readonly both: AnalyserNode;
  private readonly even: GainNode;
  private at: number;
  private top = 0;

  constructor(private readonly context: BaseAudioContext, private readonly source: AudioNode, options: SoundMeterOptions = {}) {
    const c = context, size = options.size ?? 4096;
    this.even = twoSided(c);
    this.split = c.createChannelSplitter(2);
    const ear = (): AnalyserNode => {
      const a = c.createAnalyser();
      a.fftSize = size;
      a.smoothingTimeConstant = 0;
      return a;
    };
    this.ears = [ear(), ear()];
    this.both = ear();
    this.both.smoothingTimeConstant = 0.6;
    source.connect(this.even).connect(this.split);
    this.ears.forEach((e, i) => this.split.connect(e, i));
    this.wave = this.ears.map(() => new Float32Array(size));
    this.spectrum = new Float32Array(size / 2);
    this.even.connect(this.both);
    this.loudness = new RunningLoudness(c.sampleRate);
    this.at = c.currentTime;
  }

  /** What came since the last call; of a longer pause than the meter remembers (0.08 s), the end. */
  read(): SoundReading {
    const { reading: r, wave, ears } = this, size = wave[0].length;
    const now = this.context.currentTime;
    const count = Math.min(size, Math.round((now - this.at) * this.context.sampleRate));
    if (count <= 0) return r;
    this.at = now;
    ears.forEach((e, i) => e.getFloatTimeDomainData(wave[i]));
    const [a, b] = wave, from = size - count;
    let peak = 0, aa = 0, bb = 0, ab = 0;
    for (let i = from; i < size; i++) {
      const x = a[i], y = b[i];
      peak = Math.max(peak, Math.abs(x), Math.abs(y));
      aa += x * x;
      bb += y * y;
      ab += x * y;
    }
    if (peak > this.top * 0.7) this.top = Math.max(this.top, peak, betweenSamples(a, peak * 0.7, from), betweenSamples(b, peak * 0.7, from));
    this.loudness.push(wave, from, count);
    r.level = db(Math.sqrt((aa + bb) / 2 / count));
    r.peak = db(peak);
    r.truePeak = db(this.top);
    r.over = this.top > 1;
    r.momentary = this.loudness.momentary;
    r.shortTerm = this.loudness.shortTerm;
    r.integrated = this.loudness.integrated;
    const loud = aa + bb;
    r.together = loud > 1e-9 ? (aa > 1e-12 && bb > 1e-12 ? ab / Math.sqrt(aa * bb) : 0) : 1;
    r.width = loud > 1e-9 ? Math.max(0, Math.min(1, (loud - 2 * ab) / (2 * loud))) : 0;
    return r;
  }

  /** For a picture of the pitches in it; only when somebody looks. */
  readSpectrum(): Float32Array {
    this.both.getFloatFrequencyData(this.spectrum);
    return this.spectrum;
  }

  /** Forget the highest peak and the loudness so far. */
  reset(): void {
    this.top = 0;
    this.reading.over = false;
    this.loudness.reset();
  }

  dispose(): void {
    this.source.disconnect(this.even);
    for (const n of [this.even, this.split, ...this.ears, this.both]) n.disconnect();
  }
}

/**
 * What an effect costs on this device: the share of one processor core, 0 … 1, it takes while it plays. Measured by
 * rendering `seconds` of noise with it and without, as fast as it goes; not while a game needs the time.
 */
export async function measureSoundCost(make: (context: OfflineAudioContext) => SoundEffect | Promise<SoundEffect>, seconds = 10, rate = 48000): Promise<number> {
  const run = async (with_: boolean): Promise<number> => {
    const c = new OfflineAudioContext(2, Math.round(seconds * rate), rate);
    const noise = c.createBuffer(2, rate, rate);
    let seed = 1;
    for (let k = 0; k < 2; k++) {
      const d = noise.getChannelData(k);
      for (let i = 0; i < rate; i++) d[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.5;
    }
    const source = c.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    let effect: SoundEffect | null = null;
    if (with_) {
      effect = await make(c);
      await (effect as Partial<{ ready: Promise<unknown> }>).ready;
      source.connect(effect.input);
      effect.output.connect(c.destination);
    } else source.connect(c.destination);
    source.start();
    const t = performance.now();
    await c.startRendering();
    const took = performance.now() - t;
    effect?.dispose();
    return took;
  };
  // The first one warms the code up. Of the rest the quickest: everything else on the machine only adds.
  await run(true);
  const best = async (with_: boolean): Promise<number> => Math.min(await run(with_), await run(with_), await run(with_));
  return Math.max(0, ((await best(true)) - (await best(false))) / 1000 / seconds);
}
