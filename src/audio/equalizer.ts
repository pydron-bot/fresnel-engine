/**
 * An equalizer of up to eight bands, each one filter of the browser's (a steep cut: up to four). A band that is off, or
 * has nothing to do, isn't in the chain. A band can follow the sound: it steps back only while there is too much of it.
 */
import { biquadGain, biquadOf } from './biquad';
import { glide, Rack, twoSided, type SoundEffect } from './rack';

export type BandKind = 'bell' | 'low shelf' | 'high shelf' | 'low cut' | 'high cut' | 'notch';

export interface EqualizerBand {
  kind: BandKind;
  hz: number;
  /** dB, for a bell and the shelves. */
  gain?: number;
  /** How narrow a bell or a notch is. Default 1; a notch 8. */
  q?: number;
  /** How steep a cut is, dB an octave. Default 12. */
  slope?: 12 | 24 | 48;
  on?: boolean;
  /** For a bell or a shelf: step back while there is more than this around `hz`. */
  follow?: FollowBand;
}

export interface FollowBand {
  /** dBFS of the sound around `hz` it begins at. */
  above: number;
  /** How far it steps back at most, dB. Default 9. */
  most?: number;
  /** How much of what is over it takes away, 0 … 1. Default 0.6. */
  share?: number;
  /** Seconds it takes to follow. Default 0.03. */
  time?: number;
}

export const MOST_BANDS = 8;

const TYPES: Record<BandKind, BiquadFilterType> = {
  bell: 'peaking', 'low shelf': 'lowshelf', 'high shelf': 'highshelf', 'low cut': 'highpass', 'high cut': 'lowpass', notch: 'notch',
};

/** The resonances of a cut without a hump (Butterworth), dB as the browser wants them. */
function cutQs(slope: 12 | 24 | 48): number[] {
  const n = slope / 6;
  return Array.from({ length: n / 2 }, (_, k) => -20 * Math.log10(2 * Math.cos((Math.PI * (2 * k + 1)) / (2 * n))));
}

const isCut = (k: BandKind): boolean => k === 'low cut' || k === 'high cut';
const qsOf = (b: EqualizerBand): number[] => (isCut(b.kind) ? cutQs(b.slope ?? 12) : [b.q ?? (b.kind === 'notch' ? 8 : 1)]);
const gainOf = (b: EqualizerBand): number => (isCut(b.kind) || b.kind === 'notch' ? 0 : Math.min(30, Math.max(-30, b.gain ?? 0)));

/** Does it change anything? */
export function bandWorks(b: EqualizerBand): boolean {
  return b.on !== false && (isCut(b.kind) || b.kind === 'notch' || gainOf(b) !== 0 || !!b.follow);
}

/** What these bands do to a tone of `hz`, dB, while none of them is following: the curve to draw. */
export function equalizerCurve(bands: readonly EqualizerBand[], hz: number, rate = 48000): number {
  let sum = 0;
  for (const b of bands) if (bandWorks(b)) for (const q of qsOf(b)) sum += biquadGain(biquadOf(TYPES[b.kind], b.hz, gainOf(b), q, rate), hz, rate);
  return sum;
}

/** From how loud it is (0 to 1, a tone's own height) to how many dB the band steps back. */
export function followCurve(f: FollowBand, n = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n), most = f.most ?? 9, share = f.share ?? 0.6;
  for (let i = 0; i < n; i++) {
    const level = Math.max(0, (i / (n - 1)) * 2 - 1);
    const over = 20 * Math.log10(Math.max(1e-9, level)) - f.above;
    curve[i] = over > 0 ? -Math.min(most, over * share) : 0;
  }
  return curve;
}

/** One band: its filters, and what listens for it. */
class Band implements SoundEffect {
  readonly filters: BiquadFilterNode[];
  private ear: { hear: BiquadFilterNode; even: BiquadFilterNode; back: WaveShaperNode; nodes: AudioNode[] } | null = null;
  /** What its curve was made for. */
  private told = '';

  constructor(private readonly context: BaseAudioContext, band: EqualizerBand) {
    this.filters = qsOf(band).map(() => context.createBiquadFilter());
    this.filters.reduce((a, b) => (a.connect(b), b));
    this.set(band, true);
  }

  get input(): AudioNode {
    return this.filters[0];
  }
  get output(): AudioNode {
    return this.filters[this.filters.length - 1];
  }

  /** Can this one become that band, or must there be another? */
  static fits(a: EqualizerBand, b: EqualizerBand): boolean {
    return a.kind === b.kind && qsOf(a).length === qsOf(b).length;
  }

  set(b: EqualizerBand, now = false): void {
    const put = (p: AudioParam, v: number): void => {
      if (now) p.value = v;
      else glide(p, v, this.context, 0.04);
    };
    const qs = qsOf(b), hz = Math.min(this.context.sampleRate / 2 - 100, Math.max(10, b.hz));
    this.filters.forEach((f, i) => {
      if (now) f.type = TYPES[b.kind];
      put(f.frequency, hz);
      put(f.Q, qs[i]);
      put(f.gain, gainOf(b));
    });
    this.follow(b, hz, now);
  }

  private follow(b: EqualizerBand, hz: number, now: boolean): void {
    const c = this.context, f = isCut(b.kind) || b.kind === 'notch' ? undefined : b.follow;
    if (!f) {
      this.deafen();
      return;
    }
    if (!this.ear) {
      // How much there is around `hz`: that part alone, made all positive, evened out, and turned into decibels back.
      const hear = c.createBiquadFilter(), size = c.createWaveShaper(), even = c.createBiquadFilter(), back = c.createWaveShaper();
      size.curve = new Float32Array([Math.PI / 2, 0, Math.PI / 2]);
      even.type = 'lowpass';
      even.Q.value = -6;
      // The two sides as one, so that the middle stays in the middle.
      hear.channelCount = 1;
      hear.channelCountMode = 'explicit';
      this.input.connect(hear);
      hear.connect(size).connect(even).connect(back).connect(this.filters[0].gain);
      this.ear = { hear, even, back, nodes: [hear, size, even, back] };
      this.told = '';
    }
    const { hear, even, back } = this.ear;
    hear.type = b.kind === 'bell' ? 'bandpass' : b.kind === 'low shelf' ? 'lowpass' : 'highpass';
    const put = (p: AudioParam, v: number): void => (now ? void (p.value = v) : glide(p, v, c, 0.04));
    put(hear.frequency, hz);
    put(hear.Q, b.kind === 'bell' ? (b.q ?? 1) : -3);
    put(even.frequency, 1 / (2 * Math.PI * Math.max(0.004, f.time ?? 0.03)));
    const told = `${f.above} ${f.most} ${f.share}`;
    if (told !== this.told) back.curve = followCurve(f);
    this.told = told;
  }

  private deafen(): void {
    if (!this.ear) return;
    this.input.disconnect(this.ear.hear);
    for (const n of this.ear.nodes) n.disconnect();
    this.ear = null;
  }

  dispose(): void {
    this.deafen();
    for (const f of this.filters) f.disconnect();
  }
}

export class Equalizer implements SoundEffect {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly rack: Rack;
  private list: { band: EqualizerBand; filter: Band | null }[] = [];

  constructor(private readonly context: BaseAudioContext, bands: readonly EqualizerBand[] = []) {
    this.input = twoSided(context);
    this.output = context.createGain();
    this.rack = new Rack(context, this.input, this.output);
    this.set(bands);
  }

  /** As they are now; change them with `set`. */
  get bands(): readonly EqualizerBand[] {
    return this.list.map((l) => l.band);
  }

  /** Filters in use. */
  get running(): number {
    return this.rack.running;
  }

  /** All of them anew. A band that keeps its kind and place moves to its new numbers without a click. */
  set(bands: readonly EqualizerBand[]): void {
    if (bands.length > MOST_BANDS) throw new Error(`An equalizer has at most ${MOST_BANDS} bands, not ${bands.length}`);
    for (const l of this.list.splice(bands.length)) if (l.filter) this.rack.remove(l.filter);
    bands.forEach((b, i) => {
      const band = { ...b, ...(b.follow && { follow: { ...b.follow } }) };
      const had = this.list[i];
      const works = bandWorks(band);
      let filter = had?.filter ?? null;
      if (filter && (!works || !Band.fits(had.band, band))) {
        this.rack.remove(filter);
        filter = null;
      }
      if (filter) filter.set(band);
      else if (works) {
        filter = new Band(this.context, band);
        const place = this.list.slice(0, i).filter((l) => l.filter).length;
        this.rack.add(filter, place);
      }
      this.list[i] = { band, filter };
    });
  }

  /** Change one band: `eq.band(2, { gain: -3 })`. */
  band(i: number, change: Partial<EqualizerBand>): void {
    if (!this.list[i]) throw new Error(`The equalizer has no band ${i}`);
    this.set(this.list.map((l, k) => (k === i ? { ...l.band, ...change } : l.band)));
  }

  /** What it does to a tone of `hz`, dB, while no band is following. */
  curve(hz: number): number {
    return equalizerCurve(this.bands, hz, this.context.sampleRate);
  }

  dispose(): void {
    this.rack.dispose();
    this.output.disconnect();
  }
}
