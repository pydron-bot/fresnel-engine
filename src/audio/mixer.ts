/**
 * A mixing desk. Named channels with a volume each, ducking (one sound makes room for another), and a limiter on the
 * way out that leaves quiet passages alone. Channels gather in groups, groups in groups; each has a rack for effects, a
 * side, mute and solo, and can send a part of itself to other groups, such as one with a reverb in its rack. One per
 * `AudioContext`.
 */
import { holdParamAt } from './lifecycle';
import { glide, Rack } from './rack';

/** A channel or a group. A number alone is its volume. */
export interface StripOptions {
  /** Default 1. */
  volume?: number;
  /** The group it plays into. Default the desk's own bus. */
  into?: string;
  /** From -1, left, to 1, right. Default 0. */
  side?: number;
  mute?: boolean;
  /** Groups that get a part of it as well, and how much: `{ hall: 0.3 }`. What is sent follows its volume. */
  sends?: Readonly<Record<string, number>>;
}

export interface MixerOptions {
  /** Channels and their starting volumes. */
  channels: Readonly<Record<string, number | StripOptions>>;
  /** Groups, which channels and other groups play into. Their names must differ from the channels'. */
  groups?: Readonly<Record<string, number | StripOptions>>;
  /** Decibels under full scale the limiter starts at. Default -4. */
  limit?: number;
}

/** From one strip to another, or to the bus: closed while something else is heard solo. */
interface Path {
  to: string | null;
  gain: GainNode;
  amount: number;
  open: boolean;
}

interface Channel {
  name: string;
  input: GainNode;
  /** Ducking. */
  room: GainNode;
  /** Volume and mute. */
  fader: GainNode;
  rack: Rack | null;
  pan: StereoPannerNode | null;
  /** After all of these, whatever comes and goes between them: from here it is sent on and listened to. */
  end: GainNode;
  side: number;
  volume: number;
  mute: boolean;
  solo: boolean;
  out: Path;
  sends: Map<string, Path>;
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
  /** The whole mix goes through these on its way from `bus` to the limiter. */
  readonly rack: Rack;
  /** After the limiter: what is heard. */
  readonly output: AudioNode;
  readonly groups: readonly string[];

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
    this.rack = new Rack(c, this.bus, limiter);
    limiter.connect(trim).connect(ceiling).connect(destination);
    this.output = ceiling;
    this.nodes = [this.bus, limiter, trim, ceiling];
    this.groups = Object.keys(options.groups ?? {});
    const all = [...Object.entries(options.groups ?? {}), ...Object.entries(options.channels)]
      .map(([name, o]): [string, StripOptions] => [name, typeof o === 'number' ? { volume: o } : o]);
    for (const [name, o] of all) this.strip(name, o);
    for (const [name, o] of all) {
      this.route(name, o.into ?? null);
      for (const [to, amount] of Object.entries(o.sends ?? {})) this.setSend(name, to, amount);
      if (o.side) this.setSide(name, o.side);
    }
  }

  private strip(name: string, o: StripOptions): void {
    if (this.channels.has(name)) throw new Error(`Mixer has two strips called "${name}"`);
    const c = this.context, volume = Math.max(0, o.volume ?? 1);
    const input = c.createGain(), fader = c.createGain(), room = c.createGain(), end = c.createGain(), gain = c.createGain();
    fader.gain.value = o.mute ? 0 : volume;
    input.connect(room).connect(fader).connect(end).connect(gain);
    this.channels.set(name, {
      name, input, room, fader, end, volume, rack: null, pan: null, side: 0, mute: o.mute ?? false, solo: false,
      out: { to: null, gain, amount: 1, open: true }, sends: new Map(), depth: 0, until: 0, held: new Map(),
    });
    this.nodes.push(input, room, fader, end, gain);
  }

  private of(name: string): Channel {
    const ch = this.channels.get(name);
    if (!ch) throw new Error(`Mixer has no channel "${name}"`);
    return ch;
  }

  /** Every channel and group. */
  get names(): string[] {
    return [...this.channels.keys()];
  }

  /** Connect a sound here to have it on that channel. A group takes sounds of its own too. */
  channel(name: string): GainNode {
    return this.of(name).input;
  }

  /** What this strip sounds like, after its effects, volume and side: for a meter, a recording, another's side input. */
  tap(name: string): AudioNode {
    return this.of(name).end;
  }

  /** The effects of a strip, before its volume. */
  rackOf(name: string): Rack {
    const ch = this.of(name);
    if (!ch.rack) {
      ch.input.disconnect(ch.room);
      ch.rack = new Rack(this.context, ch.input, ch.room);
    }
    return ch.rack;
  }

  volume(name: string): number {
    return this.of(name).volume;
  }

  setVolume(name: string, volume: number, fade = 0.12): void {
    const ch = this.of(name), v = Math.max(0, volume);
    if (ch.volume === v) return;
    ch.volume = v;
    this.fade(ch, fade);
  }

  isMuted(name: string): boolean {
    return this.of(name).mute;
  }

  /** Silent, what it sends too. */
  mute(name: string, on = true, fade = 0.03): void {
    const ch = this.of(name);
    if (ch.mute === on) return;
    ch.mute = on;
    this.fade(ch, fade);
  }

  private fade(ch: Channel, fade: number): void {
    const t = this.context.currentTime;
    holdParamAt(ch.fader.gain, t);
    ch.fader.gain.setTargetAtTime(ch.mute ? 0 : ch.volume, t, Math.max(0.005, fade / 3));
  }

  isSolo(name: string): boolean {
    return this.of(name).solo;
  }

  /**
   * Hear only this one, with others that are solo: a group with all that plays into it, a strip with what it sends, an
   * effect's group with only what is sent there.
   */
  solo(name: string, on = true): void {
    const ch = this.of(name);
    if (ch.solo === on) return;
    ch.solo = on;
    this.open();
  }

  side(name: string): number {
    return this.of(name).side;
  }

  /** From -1, left, to 1, right. In the middle it sounds as it would without. */
  setSide(name: string, side: number, time = 0.05): void {
    const ch = this.of(name), v = Math.min(1, Math.max(-1, side));
    if (ch.side === v) return;
    ch.side = v;
    if (!ch.pan) {
      const pan = (ch.pan = this.context.createStereoPanner());
      // Else a mono sound loses 3 dB in the middle.
      pan.channelCount = 2;
      pan.channelCountMode = 'explicit';
      ch.fader.disconnect(ch.end);
      ch.fader.connect(pan).connect(ch.end);
      this.nodes.push(pan);
    }
    glide(ch.pan.pan, v, this.context, time);
  }

  /** The group this one plays into; null is the desk's own bus. */
  into(name: string): string | null {
    return this.of(name).out.to;
  }

  route(name: string, group: string | null): void {
    const ch = this.of(name);
    const to = this.goal(name, group);
    ch.out.gain.disconnect();
    ch.out.gain.connect(to);
    ch.out.to = group;
    this.open();
  }

  /** How much of this strip goes to `group` besides, 0 when nothing. */
  send(name: string, group: string): number {
    return this.of(name).sends.get(group)?.amount ?? 0;
  }

  setSend(name: string, group: string, amount: number, fade = 0.05): void {
    const ch = this.of(name), v = Math.max(0, amount);
    let path = ch.sends.get(group);
    if (!path) {
      if (v === 0) return;
      const to = this.goal(name, group);
      const gain = this.context.createGain();
      gain.gain.value = 0;
      path = { to: group, gain, amount: 0, open: true };
      ch.sends.set(group, path);
      this.nodes.push(gain);
      this.tap(name).connect(gain).connect(to);
      this.open();
    }
    if (path.amount === v) return;
    path.amount = v;
    glide(path.gain.gain, path.open ? v : 0, this.context, fade);
  }

  /** Where a path to `group` ends, and not in a circle. */
  private goal(from: string, group: string | null): AudioNode {
    if (group === null) return this.bus;
    if (!this.groups.includes(group)) throw new Error(`Mixer has no group "${group}"`);
    const leads = (name: string): boolean => {
      if (name === from) return true;
      const ch = this.of(name);
      return (ch.out.to !== null && leads(ch.out.to)) || [...ch.sends.keys()].some(leads);
    };
    if (leads(group)) throw new Error(`Mixer: "${from}" would play into itself by "${group}"`);
    return this.of(group).input;
  }

  /** Which paths are open, given what is solo. */
  private open(): void {
    const all = [...this.channels.values()];
    const any = all.some((c) => c.solo);
    /** Solo itself, or in a group that is. */
    const chosen = (c: Channel): boolean => c.solo || (c.out.to !== null && chosen(this.of(c.out.to)));
    const goals = (c: Channel): string[] => [...(c.out.to === null ? [] : [c.out.to]), ...c.sends.keys()];
    const after = new Set<Channel>(), before = new Set<Channel>();
    const walk = (c: Channel): void => {
      if (after.has(c)) return;
      after.add(c);
      for (const g of goals(c)) walk(this.of(g));
    };
    if (any) {
      all.filter(chosen).forEach(walk);
      const toward = (c: Channel): boolean => c.solo || goals(c).some((g) => toward(this.of(g)));
      for (const c of all) if (toward(c)) before.add(c);
    }
    for (const c of all) {
      for (const p of [c.out, ...c.sends.values()]) {
        const open = !any || after.has(c) || (p.to !== null && before.has(this.of(p.to)));
        if (open === p.open) continue;
        p.open = open;
        glide(p.gain.gain, open ? p.amount : 0, this.context, 0.03);
      }
    }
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

  /** With every effect in its racks. */
  dispose(): void {
    this.rack.dispose();
    for (const ch of this.channels.values()) ch.rack?.dispose();
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = 0;
    this.channels.clear();
  }
}
