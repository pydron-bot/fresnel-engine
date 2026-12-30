/**
 * What a road sounds like from a vehicle on it: the tires on its surface, the joints of a concrete road at the beat
 * the axles really strike them, a rumble strip at its real pitch, spray, grass, squeal and wind.
 *
 *  - `JointRhythm` (pure): when each axle reaches each joint. Two axles 2.8 m apart over slabs of 4.6 m at 70 mph make
 *    the "ba-dum, ba-dum" everybody knows; a truck's five make a gallop.
 *  - `RoadSound`: the voices. What comes through the air and what comes through the body go to separate inputs, because a
 *    closed car keeps out the first much better than the second.
 *  - `CabinSound`: the walls between: how much of the outside is heard inside, and of the inside outside.
 *
 * Units are meters, seconds and m/s. Everything is made from noise and oscillators; there are no sound files.
 */
import type { CarNoiseBank } from './carSound';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** The speed every level here is given for: 70 mph. */
export const ROAD_SOUND_SPEED = 31.3;
/** Grooves of a rumble strip, center to center: 12 inches. */
export const RUMBLE_SPACING = 0.305;
/** Grooves across a concrete road, center to center: three quarters of an inch. They are why it whines. */
export const TINE_SPACING = 0.019;

/** Tire noise against {@link ROAD_SOUND_SPEED}: 35 dB for ten times the speed. */
export const tireLevel = (speed: number): number => (Math.abs(speed) / ROAD_SOUND_SPEED) ** 1.75;
/** Wind noise against {@link ROAD_SOUND_SPEED}: 60 dB for ten times the speed. */
export const airLevel = (speed: number): number => Math.min(4, (Math.abs(speed) / ROAD_SOUND_SPEED) ** 3);

/** Calls `visit` for each joint after `from` up to `to` (meters in the direction of travel); `size` 1 is a common one. */
export type RoadJoints = (from: number, to: number, visit: (at: number, size: number) => void) => void;

/** When each axle strikes each joint. */
export class JointRhythm {
  private readonly done: Float64Array;
  private last = NaN;

  /** `axles`: how far each is behind the first, m. */
  constructor(readonly axles: readonly number[]) {
    this.done = new Float64Array(axles.length);
  }

  /**
   * The first axle is at `along` and moves at `speed`: `hit(wait, size, axle)` for every strike in the next `ahead`
   * seconds that was not given before. A jump of the vehicle starts afresh, without the joints in between.
   */
  step(along: number, speed: number, ahead: number, joints: RoadJoints, hit: (wait: number, size: number, axle: number) => void): void {
    const { axles, done } = this;
    if (!(Math.abs(along - this.last) < 12)) for (let i = 0; i < axles.length; i++) done[i] = along - axles[i];
    this.last = along;
    if (speed < 0.3) return;
    for (let i = 0; i < axles.length; i++) {
      const at = along - axles[i];
      const to = at + speed * ahead;
      if (to <= done[i]) continue;
      joints(done[i], to, (x, size) => hit(Math.max(0, (x - at) / speed), size, i));
      done[i] = to;
    }
  }
}

/** What {@link RoadSound} follows. */
export interface RoadSoundState {
  /** Meters traveled, rising in the direction of travel. */
  along: number;
  /** m/s; backwards is negative. */
  speed: number;
  /** 0 asphalt, 1 concrete. */
  concrete: number;
  /** 0 dry, 1 standing water. */
  wet: number;
  /** 0..1 on a rumble strip. */
  rumble: number;
  /** 0..1 off the road, in the grass. */
  rough: number;
  /** 0..1 how much the tires squeal. */
  squeal: number;
  joints: RoadJoints;
}

export interface RoadSoundOptions {
  /** How far each axle is behind the first, m. Default a car's `[0, 2.8]`. */
  axles?: readonly number[];
  /** 1 a car; a truck's tires are louder and lower. Default 1. */
  size?: number;
  /** How much wind this body makes: 1 a car. */
  air?: number;
}

/** Joints are handed to the audio clock this long before they are struck, s: longer than a slow frame. */
const AHEAD = 0.12;
const PUSH = 1 / 45;

/** One strike of a tire on a joint: a thud of the axle and the slap of the tread. */
function thudBuffer(ctx: BaseAudioContext): AudioBuffer {
  const n = Math.floor(ctx.sampleRate * 0.09);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  let low = 0;
  let r = 7;
  for (let i = 0; i < n; i++) {
    const t = i / ctx.sampleRate;
    r = (r * 16807) % 2147483647;
    low += ((r / 1073741823.5 - 1) - low) * 0.16;
    d[i] = Math.min(1, t / 0.0015) * (0.75 * Math.sin(2 * Math.PI * 78 * t) * Math.exp(-t / 0.02) + 0.9 * low * Math.exp(-t / 0.009)) * (1 - i / n);
  }
  return buffer;
}

export class RoadSound {
  readonly rhythm: JointRhythm;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly thud: AudioBuffer;
  private readonly tireBand: BiquadFilterNode;
  private readonly tire: GainNode;
  private readonly roar: GainNode;
  private readonly whineBand: BiquadFilterNode;
  private readonly whine: GainNode;
  private readonly spray: GainNode;
  private readonly wind: GainNode;
  private readonly windLow: BiquadFilterNode;
  private readonly strip: OscillatorNode;
  private readonly stripLevel: GainNode;
  private readonly grass: GainNode;
  private readonly squeal: GainNode;
  private readonly tone: OscillatorNode;
  private readonly size: number;
  private readonly airiness: number;
  private wait = PUSH;
  private gust = 0;

  /** `air`: where sound outside the body goes. `body`: what shakes the vehicle itself. */
  constructor(private readonly ctx: BaseAudioContext, bank: CarNoiseBank, air: AudioNode, private readonly body: AudioNode, o: RoadSoundOptions = {}) {
    this.rhythm = new JointRhythm(o.axles ?? [0, 2.8]);
    this.size = o.size ?? 1;
    this.airiness = o.air ?? 1;
    this.thud = thudBuffer(ctx);
    const pink = this.loop(bank.pink, 1);
    const other = this.loop(bank.pink, 0.83);
    const brown = this.loop(bank.brown, 1);
    this.tireBand = this.filter('bandpass', 800, 0.6);
    this.tire = this.gain();
    pink.connect(this.tireBand).connect(this.tire).connect(air);
    const low = this.filter('lowpass', 210, 0.7);
    this.roar = this.gain();
    brown.connect(low).connect(this.roar).connect(body);
    this.whineBand = this.filter('bandpass', 1600, 14);
    this.whine = this.gain();
    other.connect(this.whineBand).connect(this.whine).connect(air);
    const high = this.filter('highpass', 2600, 0.5);
    this.spray = this.gain();
    this.loop(bank.white, 1).connect(high).connect(this.spray).connect(air);
    this.windLow = this.filter('lowpass', 900, 0.4);
    const floor = this.filter('highpass', 90, 0.5);
    this.wind = this.gain();
    other.connect(floor).connect(this.windLow).connect(this.wind).connect(air);
    this.strip = this.osc('sawtooth', 100);
    const stripLow = this.filter('lowpass', 420, 0.8);
    this.stripLevel = this.gain();
    this.strip.connect(stripLow).connect(this.stripLevel).connect(body);
    const swish = this.filter('bandpass', 2400, 0.5);
    this.grass = this.gain();
    this.loop(bank.crackle, 1.3).connect(this.grass);
    pink.connect(swish).connect(this.grass);
    this.grass.connect(air);
    this.squeal = this.gain();
    this.tone = this.osc('triangle', 950);
    const toneLevel = this.gain(0.25);
    this.tone.connect(toneLevel).connect(this.squeal);
    const screech = this.filter('bandpass', 2000, 5);
    pink.connect(screech).connect(this.squeal);
    this.squeal.connect(air);
  }

  private keep<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }
  private gain(value = 0): GainNode {
    const g = this.keep(this.ctx.createGain());
    g.gain.value = value;
    return g;
  }
  private filter(type: BiquadFilterType, hz: number, q: number): BiquadFilterNode {
    const f = this.keep(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    return f;
  }
  private loop(buffer: AudioBuffer, rate: number): AudioBufferSourceNode {
    const s = this.keep(this.ctx.createBufferSource());
    s.buffer = buffer;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start();
    this.sources.push(s);
    return s;
  }
  private osc(type: OscillatorType, hz: number): OscillatorNode {
    const o = this.keep(this.ctx.createOscillator());
    o.type = type;
    o.frequency.value = hz;
    o.start();
    this.sources.push(o);
    return o;
  }

  /** One frame. */
  update(s: RoadSoundState, dt: number): void {
    const t = this.ctx.currentTime;
    const v = Math.abs(s.speed);
    this.rhythm.step(s.along, s.speed, AHEAD, s.joints, (wait, size) => this.strike(t + wait, size, v));
    this.wait += dt;
    if (this.wait < PUSH) return;
    this.gust += (Math.random() * 2 - 1 - this.gust) * Math.min(1, this.wait * 1.6);
    this.wait = 0;
    const tires = tireLevel(v) * (1 - s.rough * 0.7);
    const to = (p: AudioParam, value: number, tau = 0.06): void => { p.setTargetAtTime(value, t, tau); };
    to(this.tire.gain, 0.5 * tires * this.size * (1 + 0.45 * s.concrete));
    to(this.tireBand.frequency, (700 + 350 * s.concrete + v * 6) / Math.sqrt(this.size));
    to(this.roar.gain, 0.22 * tires * this.size);
    to(this.whine.gain, 0.55 * tires * s.concrete * (1 - 0.7 * s.wet));
    to(this.whineBand.frequency, Math.max(60, v / TINE_SPACING));
    to(this.spray.gain, 0.24 * s.wet * Math.min(1.5, (v / ROAD_SOUND_SPEED) ** 2) * this.size, 0.15);
    to(this.wind.gain, 0.42 * airLevel(v) * this.airiness * (1 + 0.25 * this.gust), 0.2);
    to(this.windLow.frequency, 500 + v * 28, 0.2);
    to(this.strip.frequency, Math.max(4, v / RUMBLE_SPACING), 0.03);
    to(this.stripLevel.gain, 0.3 * s.rumble * Math.min(1, v / 8), 0.025);
    to(this.grass.gain, 0.8 * s.rough * Math.min(1, v / 14), 0.05);
    to(this.squeal.gain, 0.32 * clamp01(s.squeal), 0.05);
    to(this.tone.frequency, 860 + 160 * clamp01(s.squeal) + 40 * this.gust, 0.06);
  }

  private strike(at: number, size: number, v: number): void {
    const level = 0.42 * size * Math.min(1, v / 26) ** 0.8;
    if (level < 0.012) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    src.buffer = this.thud;
    // No two joints are alike.
    src.playbackRate.value = (0.92 + Math.random() * 0.16) / Math.sqrt(Math.sqrt(this.size));
    gain.gain.value = level * (0.8 + Math.random() * 0.4);
    src.connect(gain).connect(this.body);
    src.start(at);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
  }

  dispose(): void {
    for (const s of this.sources) s.stop();
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = this.sources.length = 0;
  }
}

/** How well a body keeps sound out. */
export interface CabinWalls {
  /** What gets through the glass and doors: highest pitch, Hz, and level. */
  cut: number;
  level: number;
  /** No roof and no doors: the outside is simply there. */
  open?: boolean;
}

/** The walls of a vehicle. Mix into `outside`, `body` (what is felt as much as heard) and `inside`. */
export class CabinSound {
  readonly outside: GainNode;
  readonly body: GainNode;
  readonly inside: GainNode;
  private readonly wallOut: BiquadFilterNode;
  private readonly wallBody: BiquadFilterNode;
  private readonly wallIn: BiquadFilterNode;
  private readonly ctx: BaseAudioContext;

  constructor(ctx: BaseAudioContext, to: AudioNode) {
    this.ctx = ctx;
    const pair = (): [GainNode, BiquadFilterNode] => {
      const g = ctx.createGain();
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 18000;
      f.Q.value = 0.5;
      g.connect(f).connect(to);
      return [g, f];
    };
    [this.outside, this.wallOut] = pair();
    [this.body, this.wallBody] = pair();
    [this.inside, this.wallIn] = pair();
  }

  /** The listener sits inside (0) or is outside (1). */
  set(walls: CabinWalls, listener: number, tau = 0.08): void {
    const t = this.ctx.currentTime;
    const out = walls.open ? 1 : clamp01(listener);
    const mix = (a: number, b: number): number => a * (b / a) ** out;
    this.wallOut.frequency.setTargetAtTime(mix(walls.cut, 18000), t, tau);
    this.outside.gain.setTargetAtTime(mix(walls.level, 1.5), t, tau);
    this.wallBody.frequency.setTargetAtTime(mix(1400, 9000), t, tau);
    this.body.gain.setTargetAtTime(mix(1, 0.8), t, tau);
    this.wallIn.frequency.setTargetAtTime(mix(18000, 500), t, tau);
    this.inside.gain.setTargetAtTime(mix(1, 0.08), t, tau);
  }

  dispose(): void {
    for (const n of [this.outside, this.body, this.inside, this.wallOut, this.wallBody, this.wallIn]) n.disconnect();
  }
}
