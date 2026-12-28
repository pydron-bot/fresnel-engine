/**
 * How loud things get over time: a compressor, a gate, an expander, a limiter that looks ahead, a shaper of strokes,
 * and three bands of compression for a whole mix. The compressor is the browser's own node until it has to listen to
 * another sound or look ahead; the rest is worked out on the audio thread (`dynamicsKernels.ts`).
 */
import { dynamicsKernels } from './dynamicsKernels';
import { glide, Rack, twoSided, type SoundEffect } from './rack';
import { WorkletEffect } from './workletEffect';

const MODULE = 'fresnel-dynamics';
/** By how much the browser's compressor holds back all that goes through it, s (Chromium, Safari and Firefox share the code). */
const NODE_DELAY = 0.006;

export interface CompressorOptions {
  /** dBFS it begins at. Default -24. */
  threshold?: number;
  /** 4: of 4 dB too much, 1 is left. Default 4. */
  ratio?: number;
  /** Over how many dB it eases in. Default 6. */
  knee?: number;
  /** Seconds until it has hold, and until it has let go. Default 0.005 and 0.12. */
  attack?: number;
  release?: number;
  /** dB louder afterwards. Default 0. */
  gain?: number;
  /** 1: all of it compressed; 0.5: half of it, beside the sound as it was. Default 1. */
  mix?: number;
  /** Seconds it sees ahead, up to 0.02. Default 0. */
  ahead?: number;
  /** Listen to this sound instead: the music that steps back for the engine. Default its own. */
  side?: AudioNode | null;
}
type Numbers = Required<Omit<CompressorOptions, 'side'>>;

const COMPRESSOR: Numbers = { threshold: -24, ratio: 4, knee: 6, attack: 0.005, release: 0.12, gain: 0, mix: 1, ahead: 0 };

/**
 * The soft part of the browser's compressor, from the threshold to `knee` dB above it: a sound of height x comes out as
 * from + (1 - e^(-k (x - from))) / k. This is the k at which its slope at the end is the ratio's.
 */
function bendOf(threshold: number, knee: number, ratio: number): number {
  const from = 10 ** (threshold / 20), end = 10 ** ((threshold + knee) / 20);
  const slopeAt = (k: number): number => {
    const x2 = end * 1.001;
    return Math.log(softened(x2, from, k) / softened(end, from, k)) / Math.log(x2 / end);
  };
  let lo = 0.1, hi = 10000, k = 5;
  for (let i = 0; i < 15; i++) {
    if (slopeAt(k) < 1 / ratio) hi = k;
    else lo = k;
    k = Math.sqrt(lo * hi);
  }
  return k;
}
const softened = (x: number, from: number, k: number): number => (x < from ? x : from + (1 - Math.exp(-k * (x - from))) / k);

/**
 * What the browser's compressor adds of its own accord, dB: (what it leaves of a sound at full scale) ^ -0.6. Nothing
 * says how to turn that off, so it is worked out here and taken away again.
 */
export function compressorMakeup(threshold: number, knee: number, ratio: number): number {
  if (threshold >= 0 || ratio <= 1) return 0;
  const slope = 1 / ratio;
  if (knee <= 0) return -0.6 * (threshold - threshold * slope);
  const from = 10 ** (threshold / 20), end = 10 ** ((threshold + knee) / 20), k = bendOf(threshold, knee, ratio);
  const full = end >= 1 ? 20 * Math.log10(softened(1, from, k)) : 20 * Math.log10(softened(end, from, k)) - (threshold + knee) * slope;
  return -0.6 * full;
}

/** The browser's compressor with its own gain taken off, and the untouched sound beside it if asked. */
class NodeCompressor implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  readonly node: DynamicsCompressorNode;
  private readonly past: DelayNode;
  /** Takes the node's own gain off. */
  private readonly trim: GainNode;
  private readonly wet: GainNode;
  private readonly dry: GainNode;

  constructor(private readonly context: BaseAudioContext, o: Numbers) {
    const c = context;
    this.input = c.createGain();
    this.output = c.createGain();
    this.node = c.createDynamicsCompressor();
    this.trim = c.createGain();
    this.wet = c.createGain();
    this.dry = c.createGain();
    this.past = c.createDelay(0.02);
    this.past.delayTime.value = Math.floor(NODE_DELAY * c.sampleRate) / c.sampleRate;
    this.input.connect(this.node).connect(this.trim).connect(this.wet).connect(this.output);
    this.past.connect(this.dry).connect(this.output);
    this.set(o, true);
  }

  private beside = false;

  set(o: Numbers, now = false): void {
    const { node } = this;
    const put = (p: AudioParam, v: number): void => (now ? void (p.value = v) : glide(p, v, this.context, 0.03));
    const threshold = Math.min(0, Math.max(-100, o.threshold)), knee = Math.min(40, Math.max(0, o.knee)), ratio = Math.min(20, Math.max(1, o.ratio));
    // These are read once a block, and the node eases how far it goes down. What it adds steps with them, and what
    // takes that off again steps in the same block.
    node.threshold.value = threshold;
    node.knee.value = knee;
    node.ratio.value = ratio;
    node.attack.value = Math.min(1, Math.max(0, o.attack));
    node.release.value = Math.min(1, Math.max(0, o.release));
    this.trim.gain.value = 10 ** (-compressorMakeup(threshold, knee, ratio) / 20);
    put(this.wet.gain, 10 ** (o.gain / 20) * o.mix);
    put(this.dry.gain, 1 - o.mix);
    if (o.mix < 1 !== this.beside) {
      this.beside = o.mix < 1;
      if (this.beside) this.input.connect(this.past);
      else this.input.disconnect(this.past);
    }
  }

  dispose(): void {
    for (const n of [this.input, this.node, this.trim, this.wet, this.dry, this.past, this.output]) n.disconnect();
  }
}

/** So that it bends as the browser's does, and nothing changes but the ears when a side input comes. */
const forKernel = (o: Numbers): Record<string, number> => ({ way: 1, ...o, bend: o.knee > 0 && o.ratio > 1 ? bendOf(o.threshold, o.knee, o.ratio) : 0 });

class KernelCompressor extends WorkletEffect {
  constructor(context: BaseAudioContext, o: Numbers, side: AudioNode | null) {
    super(context, MODULE, dynamicsKernels, 'level', forKernel(o));
    this.listenTo(side);
  }
  set(o: Numbers): void {
    this.tellKernel(forKernel(o));
  }
  hear(side: AudioNode | null): void {
    this.listenTo(side);
  }
}

/** Evens out what is loud and what is quiet; with a `side`, makes room for another sound. */
export class Compressor implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly rack: Rack;
  private numbers: Numbers;
  private side: AudioNode | null;
  private made: NodeCompressor | KernelCompressor;

  constructor(private readonly context: BaseAudioContext, options: CompressorOptions = {}) {
    this.input = context.createGain();
    this.output = context.createGain();
    this.rack = new Rack(context, this.input, this.output);
    const { side = null, ...rest } = options;
    this.side = side;
    this.numbers = { ...COMPRESSOR, ...rest };
    this.made = this.rack.add(this.make());
  }

  private get beyondNode(): boolean {
    return this.side !== null || this.numbers.ahead > 0;
  }

  private make(): NodeCompressor | KernelCompressor {
    return this.beyondNode ? new KernelCompressor(this.context, this.numbers, this.side) : new NodeCompressor(this.context, this.numbers);
  }

  get options(): Readonly<Required<CompressorOptions>> {
    return { ...this.numbers, side: this.side };
  }

  set(change: CompressorOptions): void {
    const { side = this.side, ...rest } = change;
    this.side = side;
    Object.assign(this.numbers, rest);
    if (this.made instanceof KernelCompressor !== this.beyondNode) {
      this.rack.remove(this.made);
      this.made = this.rack.add(this.make());
      return;
    }
    this.made.set(this.numbers);
    if (this.made instanceof KernelCompressor) this.made.hear(side);
  }

  /** Is it at work? At once as the browser's node, else when the code is loaded. */
  get ready(): Promise<boolean> {
    return this.made instanceof KernelCompressor ? this.made.ready : Promise.resolve(true);
  }

  /** How far it is down now, dB. */
  get reduction(): number {
    return this.made instanceof KernelCompressor ? this.made.reduction : this.made.node.reduction;
  }

  dispose(): void {
    this.rack.dispose();
    this.output.disconnect();
  }
}

export interface GateOptions {
  /** dBFS it opens at. Default -45. */
  threshold?: number;
  /** How many dB lower it closes again, so that it doesn't flutter. Default 6. */
  close?: number;
  /** Seconds to open, to stay open after the last loud moment, and to close. Default 0.001, 0.05 and 0.1. */
  attack?: number;
  hold?: number;
  release?: number;
  /** How far down it goes, dB. Default 80. */
  range?: number;
  /** Seconds it sees ahead, up to 0.02, so that the start of a stroke isn't lost. Default 0. */
  ahead?: number;
  /** Open for this sound instead. */
  side?: AudioNode | null;
}
export interface ExpanderOptions extends GateOptions {
  /** 2: every dB under the threshold becomes 2. Default 2. */
  ratio?: number;
}

/** Makes what is quiet quieter still: hiss and rumble between the sounds. */
export class Expander extends WorkletEffect {
  constructor(context: BaseAudioContext, options: ExpanderOptions = {}) {
    const { side = null, ...o } = options;
    super(context, MODULE, dynamicsKernels, 'level', { way: -1, threshold: -45, ratio: 2, close: 6, attack: 0.001, hold: 0.05, release: 0.1, range: 80, ahead: 0, ...o });
    this.listenTo(side);
  }
  set(change: ExpanderOptions): void {
    const { side, ...o } = change;
    if (side !== undefined) this.listenTo(side);
    this.tellKernel(o as Record<string, number>);
  }
}

/** Silent until there is something loud enough. */
export class Gate extends Expander {
  constructor(context: BaseAudioContext, options: GateOptions = {}) {
    super(context, { ...options, ratio: 1000 });
  }
  override set(change: GateOptions): void {
    super.set({ ...change, ratio: 1000 });
  }
}

export interface LimiterOptions {
  /** Nothing gets over it, dBFS. Default -1. */
  ceiling?: number;
  /** dB louder before. Default 0. */
  gain?: number;
  /** Seconds until it has let go. Default 0.1. */
  release?: number;
  /** Seconds it sees ahead, 0.0005 to 0.01, and the sound is late by. Default 0.004. */
  ahead?: number;
  /** Mind the peaks between the samples too, which a loudspeaker plays and a file doesn't show. It costs more. Default true. */
  between?: boolean;
}

const limiterNumbers = ({ between, ...o }: LimiterOptions): Record<string, number> => ({ ...o, ...(between !== undefined && { between: Number(between) }) });

/** Nothing gets past its ceiling, and it doesn't distort: it is down before the peak is there. */
export class Limiter extends WorkletEffect {
  constructor(context: BaseAudioContext, options: LimiterOptions = {}) {
    super(context, MODULE, dynamicsKernels, 'limit', limiterNumbers({ ceiling: -1, gain: 0, release: 0.1, ahead: 0.004, between: true, ...options }));
  }
  set(change: LimiterOptions): void {
    this.tellKernel(limiterNumbers(change));
  }
}

export interface TransientOptions {
  /** dB more (or less) of the stroke itself, up to about 12 either way. Default 0. */
  attack?: number;
  /** dB more (or less) of what rings on. Default 0. */
  sustain?: number;
  /** dB louder afterwards. Default 0. */
  gain?: number;
}

/** Sharper or softer strokes, drier or longer ones, whether the sound is loud or quiet. */
export class TransientShaper extends WorkletEffect {
  constructor(context: BaseAudioContext, options: TransientOptions = {}) {
    super(context, MODULE, dynamicsKernels, 'transient', { attack: 0, sustain: 0, gain: 0, ...options });
  }
  set(change: TransientOptions): void {
    this.tellKernel({ ...change } as Record<string, number>);
  }
}

/** One band of `ThreeBands`: a ratio of 1 leaves it as it is. */
export type BandOptions = Pick<CompressorOptions, 'threshold' | 'ratio' | 'knee' | 'attack' | 'release' | 'gain'>;
export interface ThreeBandsOptions {
  /** Where low ends and where high begins, Hz. Default 160 and 2800. */
  low?: number;
  high?: number;
  bands?: readonly [BandOptions, BandOptions, BandOptions];
}

/** Low, middle and high compressed each by itself, so that the bass doesn't pull down the voices. For a whole mix. */
export class ThreeBands implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly splits: { filter: BiquadFilterNode; at: 'low' | 'high' }[] = [];
  private readonly bands: NodeCompressor[];
  private readonly numbers: Numbers[];
  private edges: { low: number; high: number };

  constructor(private readonly context: BaseAudioContext, options: ThreeBandsOptions = {}) {
    const c = context;
    this.input = twoSided(c);
    this.output = c.createGain();
    this.edges = { low: options.low ?? 160, high: options.high ?? 2800 };
    // One after another two of each filter: what they split adds up again to the same loudness everywhere.
    const filter = (from: AudioNode, type: BiquadFilterType, at: 'low' | 'high'): BiquadFilterNode => {
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = this.edges[at];
      f.Q.value = type === 'allpass' ? Math.SQRT1_2 : 20 * Math.log10(Math.SQRT1_2);
      from.connect(f);
      this.splits.push({ filter: f, at });
      return f;
    };
    const twice = (from: AudioNode, type: BiquadFilterType, at: 'low' | 'high'): BiquadFilterNode => filter(filter(from, type, at), type, at);
    const above = twice(this.input, 'highpass', 'low');
    // The low band turns as the other two do where they part, or the sum would have a dent there.
    const ends = [filter(twice(this.input, 'lowpass', 'low'), 'allpass', 'high'), twice(above, 'lowpass', 'high'), twice(above, 'highpass', 'high')];
    const given = options.bands ?? [
      { threshold: -24, ratio: 3, attack: 0.02, release: 0.2 }, { threshold: -24, ratio: 2, attack: 0.01, release: 0.15 }, { threshold: -30, ratio: 2, attack: 0.003, release: 0.1 },
    ];
    this.numbers = given.map((b) => ({ ...COMPRESSOR, ...b }));
    this.bands = ends.map((end, i) => {
      const band = new NodeCompressor(c, this.numbers[i]);
      end.connect(band.input);
      band.output.connect(this.output);
      return band;
    });
  }

  /** Low, middle and high, how far each is down now, dB. */
  get reductions(): number[] {
    return this.bands.map((b) => b.node.reduction);
  }

  setEdges(low: number, high: number): void {
    this.edges = { low, high };
    for (const { filter, at } of this.splits) glide(filter.frequency, this.edges[at], this.context, 0.05);
  }

  /** 0 low, 1 middle, 2 high. */
  setBand(i: number, change: BandOptions): void {
    if (!this.bands[i]) throw new Error(`There are three bands, 0 to 2, and no ${i}`);
    this.bands[i].set(Object.assign(this.numbers[i], change));
  }

  dispose(): void {
    this.input.disconnect();
    for (const { filter } of this.splits) filter.disconnect();
    for (const b of this.bands) b.dispose();
    this.output.disconnect();
  }
}
