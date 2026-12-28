/**
 * What a sound can be sent through besides equalizer and dynamics: rooms, echoes, everything that sways, dirt, pitch
 * and width. All but the flanger, the crusher and the pitch shifter are the browser's own nodes. Each has plain settings, `set` to
 * change some of them without a click, and a `mix` from 0, the sound as it was, to 1.
 */
import { effectKernels } from './effectKernels';
import { glide, Rack, twoSided, type SoundEffect } from './rack';
import { WorkletEffect } from './workletEffect';

const MODULE = 'fresnel-effects';

/** How much an effect may cost: `low` for phones. */
export type SoundQuality = 'low' | 'medium' | 'high';

/** The common part: the sound as it was beside what the effect makes of it. */
abstract class Mixed<S extends { mix: number }> implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  protected readonly wet: GainNode;
  protected readonly dry: GainNode;
  protected readonly nodes: AudioNode[];
  private readonly sources: AudioScheduledSourceNode[] = [];
  protected now = true;

  constructor(protected readonly context: BaseAudioContext, protected readonly all: S) {
    this.input = twoSided(context);
    this.output = context.createGain();
    this.wet = context.createGain();
    this.dry = context.createGain();
    this.input.connect(this.dry).connect(this.output);
    this.wet.connect(this.output);
    this.nodes = [this.input, this.output, this.wet, this.dry];
  }

  /** Called once by who builds on this, when its nodes are there. */
  protected begin(): void {
    this.set({});
    this.now = false;
  }

  get settings(): Readonly<S> {
    return this.all;
  }

  set(change: Partial<S>): void {
    Object.assign(this.all, change);
    this.put(this.dry.gain, this.dryFor(this.all.mix));
    this.put(this.wet.gain, this.all.mix);
    this.tune();
  }

  /** Every knob to where the settings say. */
  protected abstract tune(): void;
  protected dryFor(mix: number): number {
    return 1 - mix;
  }

  protected put(p: AudioParam, v: number, time = 0.05): void {
    if (this.now) p.value = v;
    else glide(p, v, this.context, time);
  }
  protected own<N extends AudioNode>(n: N): N {
    this.nodes.push(n);
    return n;
  }
  protected gain(v = 1): GainNode {
    const g = this.own(this.context.createGain());
    g.gain.value = v;
    return g;
  }
  protected filter(type: BiquadFilterType, hz: number, q?: number): BiquadFilterNode {
    const f = this.own(this.context.createBiquadFilter());
    f.type = type;
    f.frequency.value = hz;
    if (q !== undefined) f.Q.value = q;
    return f;
  }
  protected delay(most: number): DelayNode {
    return this.own(this.context.createDelay(most));
  }
  /** What sways, up and down by `depth` in whatever it is connected to. `turn` 0.25: the second is a quarter behind. */
  protected sway(turn = 0): { hz: AudioParam; depth: GainNode } {
    const c = this.context, o = this.own(c.createOscillator());
    if (turn) o.setPeriodicWave(c.createPeriodicWave(new Float32Array([0, Math.sin(2 * Math.PI * turn)]), new Float32Array([0, Math.cos(2 * Math.PI * turn)]), { disableNormalization: true }));
    o.frequency.value = 1;
    const depth = this.gain(0);
    o.connect(depth);
    o.start();
    this.sources.push(o);
    return { hz: o.frequency, depth };
  }

  dispose(): void {
    for (const s of this.sources) s.stop();
    for (const n of this.nodes) n.disconnect();
  }
}

const nyquist = (c: BaseAudioContext, hz: number): number => Math.min(c.sampleRate / 2 - 100, Math.max(10, hz));

// ---- Rooms.
export interface ReverbSettings {
  /** Until it is gone (60 dB down), s. Default 1.8. */
  seconds: number;
  /** Until its first echo, s: larger rooms take longer. Default 0.015. */
  wait: number;
  /** Highs over this die sooner, Hz: low for a room with curtains. Default 5000. */
  hz: number;
  /** What it gets of the lows: from here up, Hz. Default 140. */
  low: number;
  /** Default 0.25. In a group that sounds are sent to, use 1. */
  mix: number;
}
export interface ReverbOptions extends Partial<ReverbSettings> {
  /** A recording of a room of your own, in place of the made one. */
  impulse?: AudioBuffer;
  quality?: SoundQuality;
}

const LONGEST: Record<SoundQuality, number> = { low: 1.4, medium: 3, high: 8 };

/** A room's answer to a clap, made in code: two sides that have nothing in common, highs dying before lows. */
export function roomImpulse(seconds: number, hz: number, rate: number, side = 0): Float32Array<ArrayBuffer> {
  const n = Math.max(1, Math.round(seconds * rate)), d = new Float32Array(n);
  let seed = 1779033703 ^ (side * 7919 + 1), low = 0, energy = 0;
  const noise = (): number => {
    seed = Math.imul(seed ^ (seed >>> 15), 2246822507);
    seed = Math.imul(seed ^ (seed >>> 13), 3266489909);
    return (((seed ^= seed >>> 16) >>> 0) / 4294967296) * 2 - 1;
  };
  // First the walls one by one, then so many that they are one sound.
  const dense = 0.05 * rate;
  for (let i = 0; i < n; i++) {
    const t = i / n, fall = 10 ** (-3 * t);
    const x = i < dense ? (noise() > 1 - 0.03 - 0.5 * (i / dense) ** 2 ? noise() * 2.2 : 0) : noise();
    // The filter closes as time goes on.
    const cut = 1 - Math.exp((-2 * Math.PI * Math.min(rate * 0.45, hz * (1 - 0.75 * t))) / rate);
    low += (x - low) * cut;
    d[i] = low * fall;
    energy += d[i] * d[i];
  }
  // As loud whatever its length, so that a longer room isn't a louder one.
  const even = 1 / Math.sqrt(energy);
  for (let i = 0; i < n; i++) d[i] *= even;
  return d;
}

/** A room round the sound. */
export class Reverb extends Mixed<ReverbSettings> {
  private readonly before: DelayNode;
  private readonly cut: BiquadFilterNode;
  private readonly rack: Rack;
  private hall: SoundEffect | null = null;
  private told = '';
  private readonly quality: SoundQuality;
  private readonly impulse?: AudioBuffer;

  constructor(context: BaseAudioContext, { impulse, quality = 'high', ...o }: ReverbOptions = {}) {
    super(context, { seconds: 1.8, wait: 0.015, hz: 5000, low: 140, mix: 0.25, ...o });
    this.quality = quality;
    this.impulse = impulse;
    this.before = this.delay(0.25);
    this.cut = this.filter('highpass', 140, -3);
    this.input.connect(this.before).connect(this.cut);
    this.rack = new Rack(context, this.cut, this.wet);
    this.begin();
  }

  protected tune(): void {
    const { seconds, wait, hz, low } = this.all;
    this.put(this.before.delayTime, Math.min(0.25, Math.max(0, wait)), 0.1);
    this.put(this.cut.frequency, low);
    // Another room only for a change one can hear: making it takes some milliseconds.
    const long = Math.min(LONGEST[this.quality], Math.max(0.1, Math.round(seconds * 20) / 20)), bright = Math.round(12 * Math.log2(Math.max(200, hz) / 200)) / 12;
    const told = this.impulse ? 'own' : `${long} ${bright}`;
    if (told === this.told) return;
    this.told = told;
    const c = this.context, node = c.createConvolver();
    if (this.impulse) node.buffer = this.impulse;
    else {
      const buffer = c.createBuffer(2, Math.max(1, Math.round(long * c.sampleRate)), c.sampleRate);
      for (let side = 0; side < 2; side++) buffer.copyToChannel(roomImpulse(long, 200 * 2 ** bright, c.sampleRate, side), side);
      node.normalize = false;
      node.buffer = buffer;
    }
    if (this.hall) this.rack.remove(this.hall);
    this.hall = this.rack.add({ input: node, output: node, dispose: () => node.disconnect() });
  }

  override dispose(): void {
    this.rack.dispose();
    super.dispose();
  }
}

// ---- Echoes and what sways.
export interface DelaySettings {
  /** Between two echoes, s, up to 4. Default 0.35. */
  seconds: number;
  /** In beats of `bpm` instead: 0.75 for three sixteenths. 0: by the seconds. */
  beats: number;
  bpm: number;
  /** What is left of one echo in the next, 0 … 0.95. Default 0.4. */
  again: number;
  /** Highs over this go with every round, Hz. Default 4500. */
  hz: number;
  /** From one side to the other, 0 … 1. Default 0. */
  sides: number;
  /** Default 0.3. */
  mix: number;
}

/** Two lines that feed each other, so that every second echo can stand on the other side. */
class EchoLine implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly nodes: AudioNode[];
  constructor(private readonly context: BaseAudioContext, readonly time: number, o: DelaySettings) {
    const c = context;
    this.input = twoSided(c);
    this.output = c.createGain();
    const a = c.createDelay(4), b = c.createDelay(4);
    a.delayTime.value = b.delayTime.value = time;
    this.tone = c.createBiquadFilter();
    this.tone.Q.value = -3;
    this.back = c.createGain();
    this.half = c.createGain();
    this.left = c.createStereoPanner();
    this.right = c.createStereoPanner();
    this.input.connect(a).connect(this.tone).connect(this.back).connect(b).connect(this.half).connect(a);
    a.connect(this.left).connect(this.output);
    b.connect(this.right).connect(this.output);
    this.nodes = [this.input, this.output, a, b, this.tone, this.back, this.half, this.left, this.right];
    this.set(o, true);
  }
  private readonly tone: BiquadFilterNode;
  private readonly back: GainNode;
  private readonly half: GainNode;
  private readonly left: StereoPannerNode;
  private readonly right: StereoPannerNode;

  set({ again, hz, sides }: DelaySettings, now = false): void {
    const back = Math.min(0.95, Math.max(0, again));
    for (const [p, v] of [[this.back.gain, back], [this.half.gain, back], [this.tone.frequency, nyquist(this.context, hz)], [this.left.pan, -sides], [this.right.pan, sides]] as const) {
      if (now) p.value = v;
      else glide(p, v, this.context, 0.05);
    }
  }
  dispose(): void {
    for (const n of this.nodes) n.disconnect();
  }
}

/** Echoes, in time with the music if told its beat. */
export class Delay extends Mixed<DelaySettings> {
  private readonly rack: Rack;
  private line: EchoLine | null = null;

  constructor(context: BaseAudioContext, o: Partial<DelaySettings> = {}) {
    super(context, { seconds: 0.35, beats: 0, bpm: 120, again: 0.4, hz: 4500, sides: 0, mix: 0.3, ...o });
    this.rack = new Rack(context, this.input, this.wet);
    this.begin();
  }

  /** Between two echoes now, s. */
  get time(): number {
    const { seconds, beats, bpm } = this.all;
    return Math.min(4, Math.max(0.005, beats > 0 ? (beats * 60) / Math.max(20, bpm) : seconds));
  }
  protected tune(): void {
    // Another time is another line, and a crossfade: one that is stretched while it feeds itself crackles in Chromium,
    // which moves it only once a block.
    if (!this.line || Math.abs(this.line.time - this.time) > 0.0005) {
      if (this.line) this.rack.remove(this.line);
      this.line = this.rack.add(new EchoLine(this.context, this.time, this.all));
    } else this.line.set(this.all);
  }
  protected override dryFor(mix: number): number {
    // The sound itself stays; only from half on it steps back.
    return Math.min(1, 2 - 2 * mix);
  }
  override dispose(): void {
    this.rack.dispose();
    super.dispose();
  }
}

export interface ChorusSettings {
  /** Times a second. Default 0.7. */
  hz: number;
  /** How far, 0 … 1. Default 0.5. */
  depth: number;
  /** Default 0.5. */
  mix: number;
}
/** One becomes several: two copies a little late, their pitch swaying apart. */
export class Chorus extends Mixed<ChorusSettings> {
  private readonly sways: ReturnType<Chorus['sway']>[];
  constructor(context: BaseAudioContext, o: Partial<ChorusSettings> = {}) {
    super(context, { hz: 0.7, depth: 0.5, mix: 0.5, ...o });
    this.sways = [0, 0.25].map((turn, i) => {
      const line = this.delay(0.06), pan = this.own(context.createStereoPanner()), s = this.sway(turn);
      line.delayTime.value = 0.013 + i * 0.006;
      pan.pan.value = i ? 0.8 : -0.8;
      s.depth.connect(line.delayTime);
      this.input.connect(line).connect(pan).connect(this.wet);
      return s;
    });
    this.begin();
  }
  protected tune(): void {
    // Deeper means further, and further is faster in pitch: the slower the sway, the more of it is bearable.
    this.sways.forEach((s, i) => {
      this.put(s.hz, this.all.hz * (i ? 1.13 : 1));
      this.put(s.depth.gain, Math.min(0.011, (0.0035 * this.all.depth) / Math.max(0.2, this.all.hz)));
    });
  }
}

export interface FlangerSettings extends ChorusSettings {
  /** How sharp its comb is, −0.95 … 0.95. Default 0.6. */
  again: number;
}
/**
 * A jet passing over: a copy that sweeps up to the sound and away, fed back into itself. Worked out on the samples: a
 * browser's delay in a loop can't be shorter than 3 ms, and moves only once a block.
 */
export class Flanger extends WorkletEffect {
  readonly settings: FlangerSettings;
  constructor(context: BaseAudioContext, o: Partial<FlangerSettings> = {}) {
    const all = { hz: 0.2, depth: 0.7, again: 0.6, mix: 0.5, ...o };
    super(context, MODULE, effectKernels, 'flange', all);
    this.settings = all;
  }
  set(change: Partial<FlangerSettings>): void {
    this.tellKernel({ ...Object.assign(this.settings, change) });
  }
}

/** Notches that wander through the sound. */
export class Phaser extends Mixed<FlangerSettings> {
  private readonly stages: BiquadFilterNode[];
  private readonly back: GainNode;
  private readonly by: ReturnType<Phaser['sway']>;
  constructor(context: BaseAudioContext, o: Partial<FlangerSettings> = {}) {
    super(context, { hz: 0.35, depth: 0.7, again: 0.35, mix: 0.5, ...o });
    this.by = this.sway();
    this.stages = [300, 550, 1000, 1800, 3200, 5600].map((hz) => {
      const f = this.filter('allpass', hz, 0.6);
      this.by.depth.connect(f.detune);
      return f;
    });
    this.back = this.gain(0);
    // Round again by way of a delay, or a loop would have no beginning.
    const round = this.delay(0.02);
    round.delayTime.value = 128 / context.sampleRate;
    const end = this.stages.reduce((a, b) => (a.connect(b), b));
    this.input.connect(this.stages[0]);
    end.connect(this.wet);
    end.connect(this.back).connect(round).connect(this.stages[0]);
    this.begin();
  }
  protected tune(): void {
    this.put(this.by.hz, this.all.hz);
    this.put(this.by.depth.gain, 1400 * this.all.depth);
    this.put(this.back.gain, Math.min(0.8, Math.max(-0.8, this.all.again)));
  }
}

export interface TremoloSettings {
  hz: number;
  /** How much quieter it gets, 0 … 1. Default 0.6. */
  depth: number;
  /** 1: from one side to the other instead of up and down. Default 0. */
  sides: number;
  /** Default 1. */
  mix: number;
}
/** Louder and quieter, or from side to side. */
export class Tremolo extends Mixed<TremoloSettings> {
  private readonly ups: ReturnType<Tremolo['sway']>;
  private readonly round: ReturnType<Tremolo['sway']>;
  private readonly level: GainNode;
  constructor(context: BaseAudioContext, o: Partial<TremoloSettings> = {}) {
    super(context, { hz: 5, depth: 0.6, sides: 0, mix: 1, ...o });
    this.level = this.gain(1);
    const pan = this.own(context.createStereoPanner());
    this.ups = this.sway();
    this.round = this.sway(0.25);
    this.ups.depth.connect(this.level.gain);
    this.round.depth.connect(pan.pan);
    this.input.connect(this.level).connect(pan).connect(this.wet);
    this.begin();
  }
  protected tune(): void {
    const { hz, depth, sides } = this.all, up = depth * (1 - sides);
    this.put(this.ups.hz, hz);
    this.put(this.round.hz, hz);
    this.put(this.level.gain, 1 - up / 2);
    this.put(this.ups.depth.gain, up / 2);
    this.put(this.round.depth.gain, depth * sides);
  }
}

// ---- Dirt.
export type DriveKind = 'warm' | 'hard' | 'fuzz';
export interface DriveSettings {
  kind: DriveKind;
  /** dB into it. Default 12. */
  drive: number;
  /** Highs over this are left out afterwards, Hz. Default 9000. */
  hz: number;
  /** Default 1. */
  mix: number;
}
/** What comes in comes out bent, −1 … 1. Quiet sounds go through as they are, whatever the kind. */
export function driveCurve(kind: DriveKind, n = 2049): Float32Array<ArrayBuffer> {
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4;
    if (kind === 'warm') d[i] = Math.tanh(x);
    else if (kind === 'hard') d[i] = Math.max(-0.9, Math.min(0.9, x)) * (1 - 0.03 * Math.abs(x));
    // More of it on one side than on the other: even overtones.
    else d[i] = x > 0 ? 1 - Math.exp(-x * 1.6) : -0.6 * (1 - Math.exp(x * 2.7));
  }
  return d;
}
/** From warm to broken. */
export class Drive extends Mixed<DriveSettings> {
  private readonly pre: GainNode;
  private readonly post: GainNode;
  private readonly bend: WaveShaperNode;
  private readonly tone: BiquadFilterNode;
  private told = '';
  constructor(context: BaseAudioContext, { quality = 'high', ...o }: Partial<DriveSettings> & { quality?: SoundQuality } = {}) {
    super(context, { kind: 'warm', drive: 12, hz: 9000, mix: 1, ...o });
    this.pre = this.gain();
    this.post = this.gain();
    this.bend = this.own(context.createWaveShaper());
    this.bend.oversample = quality === 'low' ? 'none' : quality === 'medium' ? '2x' : '4x';
    const still = this.filter('highpass', 12, -3);
    this.tone = this.filter('lowpass', 9000, -3);
    this.input.connect(this.pre).connect(this.bend).connect(still).connect(this.tone).connect(this.post).connect(this.wet);
    this.begin();
  }
  protected tune(): void {
    const { kind, drive, hz } = this.all;
    if (kind !== this.told) this.bend.curve = driveCurve((this.told = kind));
    // The curve goes from -4 to 4.
    this.put(this.pre.gain, 10 ** (drive / 20) / 4);
    // About as loud as before: a sound of a usual height is bent flat by then.
    this.put(this.post.gain, 10 ** (-Math.max(0, drive) / 32));
    this.put(this.tone.frequency, nyquist(this.context, hz));
  }
}

export interface TapeSettings {
  /** dB into it. Default 4. */
  drive: number;
  /** How worn it is, 0 … 1: duller, and less steady. Default 0.4. */
  worn: number;
  /** Default 1. */
  mix: number;
}
/** A tape machine: a little bent, a little dull, a little unsteady. */
export class Tape extends Mixed<TapeSettings> {
  private readonly pre: GainNode;
  private readonly post: GainNode;
  private readonly head: BiquadFilterNode;
  private readonly dull: BiquadFilterNode;
  private readonly wow: ReturnType<Tape['sway']>;
  private readonly flutter: ReturnType<Tape['sway']>;
  constructor(context: BaseAudioContext, { quality = 'high', ...o }: Partial<TapeSettings> & { quality?: SoundQuality } = {}) {
    super(context, { drive: 4, worn: 0.4, mix: 1, ...o });
    const line = this.delay(0.05), bend = this.own(context.createWaveShaper());
    line.delayTime.value = 0.008;
    bend.curve = driveCurve('warm');
    bend.oversample = quality === 'low' ? 'none' : '2x';
    this.pre = this.gain();
    this.post = this.gain();
    this.head = this.filter('peaking', 75, 0.9);
    this.dull = this.filter('lowpass', 15000, -3);
    this.wow = this.sway();
    this.flutter = this.sway();
    this.wow.hz.value = 0.6;
    this.flutter.hz.value = 6.3;
    this.wow.depth.connect(line.delayTime);
    this.flutter.depth.connect(line.delayTime);
    this.input.connect(line).connect(this.pre).connect(bend).connect(this.head).connect(this.dull).connect(this.post).connect(this.wet);
    this.begin();
  }
  protected tune(): void {
    const { drive, worn } = this.all;
    this.put(this.pre.gain, 10 ** (drive / 20) / 4);
    this.put(this.post.gain, 10 ** (-Math.max(0, drive) / 32));
    this.put(this.head.gain, 1 + 2 * worn);
    this.put(this.dull.frequency, nyquist(this.context, 16000 * 2 ** (-2.2 * worn)));
    this.put(this.wow.depth.gain, 0.0016 * worn);
    this.put(this.flutter.depth.gain, 0.00006 * worn);
  }
}

export interface CrusherSettings {
  /** Default 8. */
  bits: number;
  /** Samples a second. Default 11025. */
  rate: number;
  /** Default 1. */
  mix: number;
}
/** Fewer bits, fewer samples: an old game, a toy. */
export class Crusher extends WorkletEffect {
  readonly settings: CrusherSettings;
  constructor(context: BaseAudioContext, o: Partial<CrusherSettings> = {}) {
    const all = { bits: 8, rate: 11025, mix: 1, ...o };
    super(context, MODULE, effectKernels, 'crush', all);
    this.settings = all;
  }
  set(change: Partial<CrusherSettings>): void {
    this.tellKernel({ ...Object.assign(this.settings, change) });
  }
}

export interface PitchShiftSettings {
  /** 12 is an octave up. From −24 to 24. Default 0. */
  semitones: number;
  /** Default 1. */
  mix: number;
}
/** Higher or lower at the same speed. It comes some hundredths of a second late, and suits voices and effects better than music. */
export class PitchShift extends WorkletEffect {
  readonly settings: PitchShiftSettings;
  constructor(context: BaseAudioContext, o: Partial<PitchShiftSettings> = {}) {
    const all = { semitones: 0, mix: 1, ...o };
    super(context, MODULE, effectKernels, 'pitch', all);
    this.settings = all;
  }
  set(change: Partial<PitchShiftSettings>): void {
    this.tellKernel({ ...Object.assign(this.settings, change) });
  }
}

// ---- Width and sweep.
export interface StereoWidthSettings {
  /** 0: the same on both sides. 1: as it is. 2: twice as wide. Default 1.3. */
  width: number;
  /** What is lower than this stays in the middle, Hz; 0: nothing does. Default 120. */
  low: number;
  mix: number;
}
/** Narrower or wider, with the lows kept in the middle. What both sides share doesn't change. */
export class StereoWidth extends Mixed<StereoWidthSettings> {
  private readonly side: GainNode;
  private readonly cut: BiquadFilterNode;
  constructor(context: BaseAudioContext, o: Partial<StereoWidthSettings> = {}) {
    super(context, { width: 1.3, low: 120, mix: 1, ...o });
    const split = this.own(context.createChannelSplitter(2)), join = this.own(context.createChannelMerger(2));
    const middle = this.gain(0.5), sides = this.gain(0.5), minus = this.gain(-1), other = this.gain(-1);
    this.side = this.gain(1);
    this.cut = this.filter('highpass', 10, -3);
    this.input.connect(split);
    split.connect(middle, 0);
    split.connect(middle, 1);
    split.connect(sides, 0);
    split.connect(minus, 1).connect(sides);
    sides.connect(this.cut).connect(this.side);
    middle.connect(join, 0, 0);
    middle.connect(join, 0, 1);
    this.side.connect(join, 0, 0);
    this.side.connect(other).connect(join, 0, 1);
    join.connect(this.wet);
    this.begin();
  }
  protected tune(): void {
    this.put(this.side.gain, Math.max(0, this.all.width));
    this.put(this.cut.frequency, nyquist(this.context, this.all.low));
  }
}

export interface SweepSettings {
  kind: 'low' | 'high' | 'band';
  hz: number;
  /** How it whistles at its edge, 0 … 20. Default 2. */
  q: number;
  /** Times a second it goes up and down, and by how many octaves either way. Default 0. */
  rate: number;
  octaves: number;
  mix: number;
}
/** A filter to move: by hand, by a value of the game, or by itself. */
export class Sweep extends Mixed<SweepSettings> {
  private readonly filters: BiquadFilterNode[];
  private readonly by: ReturnType<Sweep['sway']>;
  constructor(context: BaseAudioContext, o: Partial<SweepSettings> = {}) {
    super(context, { kind: 'low', hz: 1200, q: 2, rate: 0, octaves: 0, mix: 1, ...o });
    this.by = this.sway();
    this.filters = [0, 1].map(() => {
      const f = this.filter('lowpass', 1200);
      this.by.depth.connect(f.detune);
      return f;
    });
    this.input.connect(this.filters[0]).connect(this.filters[1]).connect(this.wet);
    this.begin();
  }
  protected tune(): void {
    const { kind, hz, q, rate, octaves } = this.all;
    for (const f of this.filters) {
      f.type = `${kind}pass`;
      this.put(f.frequency, nyquist(this.context, hz));
      this.put(f.Q, kind === 'band' ? 0.5 + q / 2 : f === this.filters[0] ? q - 3 : -3);
    }
    this.put(this.by.hz, rate);
    this.put(this.by.depth.gain, 1200 * octaves);
  }
}
