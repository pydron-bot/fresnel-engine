/**
 * A mixing desk: named channels with a volume each, ducking (one sound makes room for another), and a limiter on the
 * way out that leaves quiet passages alone. One per `AudioContext`.
 */
import { holdParamAt } from './lifecycle';

export interface MixerOptions {
  /** Channels and their starting volumes. */
  channels: Readonly<Record<string, number>>;
  /** Decibels under full scale the limiter starts at. Default -4. */
  limit?: number;
}

interface Channel {
  input: GainNode;
  room: GainNode;
  volume: number;
  /** The duck in progress: how deep, and when it lets go. */
  depth: number;
  until: number;
  /** Held ducks by who holds them. */
  held: Map<string, number>;
}

/** Straight up to 0.8 and rounded off above it, never past 0.98: what is faster than the limiter is not clipped square. */
export function ceilingCurve(n = 4097): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  }
  return curve;
}

export class Mixer {
  private readonly channels = new Map<string, Channel>();
  private readonly nodes: AudioNode[];
  /** Everything meets here, before the limiter. */
  readonly bus: GainNode;

  constructor(readonly context: BaseAudioContext, destination: AudioNode, options: MixerOptions) {
    const c = context;
    this.bus = c.createGain();
    const limiter = c.createDynamicsCompressor();
    const at = options.limit ?? -4;
    limiter.threshold.value = at;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.14;
    // The node turns its output up by itself, by (1 / the gain it gives a full-scale input) ^ 0.6: turn that back.
    const trim = c.createGain();
    trim.gain.value = 10 ** (((at - at / 20) * 0.6) / 20);
    const ceiling = c.createWaveShaper();
    ceiling.curve = ceilingCurve();
    this.bus.connect(limiter).connect(trim).connect(ceiling).connect(destination);
    this.nodes = [this.bus, limiter, trim, ceiling];
    for (const [name, volume] of Object.entries(options.channels)) {
      const input = c.createGain(), room = c.createGain();
      input.gain.value = volume;
      input.connect(room).connect(this.bus);
      this.channels.set(name, { input, room, volume, depth: 0, until: 0, held: new Map() });
      this.nodes.push(input, room);
    }
  }

  private of(name: string): Channel {
    const ch = this.channels.get(name);
    if (!ch) throw new Error(`Mixer has no channel "${name}"`);
    return ch;
  }

  /** Connect a sound here to have it on that channel. */
  channel(name: string): GainNode {
    return this.of(name).input;
  }

  volume(name: string): number {
    return this.of(name).volume;
  }

  setVolume(name: string, volume: number, fade = 0.12): void {
    const ch = this.of(name), v = Math.max(0, volume);
    if (ch.volume === v) return;
    ch.volume = v;
    const t = this.context.currentTime;
    holdParamAt(ch.input.gain, t);
    ch.input.gain.setTargetAtTime(v, t, Math.max(0.005, fade / 3));
  }

  /**
   * Turn a channel down by `depth` (0 to 1) for `hold` seconds, then let it back over `release`. Ducks that overlap do
   * not add up: the deepest counts, until the last one ends.
   */
  duck(name: string, depth: number, hold: number, release = 0.6, attack = 0.05): void {
    const ch = this.of(name), t = this.context.currentTime;
    const on = t < ch.until;
    ch.depth = on ? Math.max(ch.depth, depth) : depth;
    ch.until = Math.max(on ? ch.until : 0, t + hold);
    this.settle(ch, t, attack, release);
  }

  /** Keep a channel down by `depth` for as long as `by` says so; 0 lets it go. */
  hold(name: string, by: string, depth: number, time = 0.4): void {
    const ch = this.of(name);
    if ((ch.held.get(by) ?? 0) === depth) return;
    if (depth > 0) ch.held.set(by, depth);
    else ch.held.delete(by);
    this.settle(ch, this.context.currentTime, time, time);
  }

  private settle(ch: Channel, t: number, attack: number, release: number): void {
    const floor = 1 - Math.max(0, ...ch.held.values());
    const g = ch.room.gain;
    holdParamAt(g, t);
    if (t < ch.until) {
      g.setTargetAtTime(Math.min(floor, 1 - ch.depth), t, Math.max(0.004, attack / 3));
      g.setTargetAtTime(floor, ch.until, Math.max(0.01, release / 3));
    } else g.setTargetAtTime(floor, t, Math.max(0.01, attack / 3));
  }

  dispose(): void {
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = 0;
    this.channels.clear();
  }
}
