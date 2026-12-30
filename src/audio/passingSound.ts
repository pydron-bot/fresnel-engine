/**
 * Other vehicles going by: the few that are loudest where the listener is, each with its tires, its engine, the push of
 * air a truck makes, and its horn; panned, softened by the distance, and at the pitch the ear gets (Doppler).
 *
 * The caller offers everybody near once a frame (`begin`, `offer`, `end`); the voices are made once and handed round,
 * so a busy road costs no more than a quiet one.
 */
import { driveCurve, type CarNoiseBank } from './carSound';
import { tireLevel } from './roadSound';

const SOUND = 343;

/** What the pitch is multiplied by when a source at `x` (ahead of the ear, m), `side` m to the side, moves along the road at `source` and the ear at `ear` (m/s, both + ahead). */
export function dopplerOf(x: number, side: number, source: number, ear: number): number {
  const d = Math.hypot(x, side) || 1e-6;
  // From the source to the ear.
  const n = -x / d;
  return (SOUND - ear * n) / Math.max(60, SOUND - source * n);
}

/** What a vehicle sounds like from outside. */
export interface PassingKind {
  /** 1 a car; a loaded truck about 3. */
  size: number;
  /** Firing pulses a second at highway speed, and how loud the engine is beside the tires (0..1). */
  hz: number;
  engine: number;
  /** Two or more tones of its horn, Hz. */
  horn: readonly number[];
}
export const PASSING_CAR: PassingKind = { size: 1, hz: 70, engine: 0.12, horn: [415, 523] };
export const PASSING_TRUCK: PassingKind = { size: 2.8, hz: 72, engine: 0.6, horn: [185, 233, 277] };
export const PASSING_MOTORCYCLE: PassingKind = { size: 0.6, hz: 140, engine: 1, horn: [392] };

interface Slot {
  id: number;
  tire: GainNode;
  source: AudioBufferSourceNode;
  engine: OscillatorNode;
  engineLevel: GainNode;
  push: GainNode;
  air: BiquadFilterNode;
  out: GainNode;
  pan: StereoPannerNode;
  horn: OscillatorNode[];
  hornLevel: GainNode;
  horns: readonly number[];
  honking: boolean;
  /** Until then it is still fading out as somebody else. */
  from: number;
  // This frame's own.
  x: number;
  side: number;
  speed: number;
  honk: number;
  gas: number;
  kind: PassingKind;
}

interface Offer {
  id: number;
  x: number;
  side: number;
  speed: number;
  honk: number;
  gas: number;
  kind: PassingKind;
  loud: number;
}

const FADE = 0.05;

export class PassingSound {
  private readonly slots: Slot[] = [];
  private readonly offers: Offer[] = [];
  private count = 0;
  private ear = 0;
  private readonly nodes: AudioNode[] = [];
  private readonly sources: AudioScheduledSourceNode[] = [];

  /** `voices`: how many are heard at once. */
  constructor(private readonly ctx: BaseAudioContext, bank: CarNoiseBank, dest: AudioNode, readonly voices = 6) {
    const keep = <T extends AudioNode>(n: T): T => { this.nodes.push(n); return n; };
    const gain = (v = 0): GainNode => { const g = keep(ctx.createGain()); g.gain.value = v; return g; };
    const filter = (type: BiquadFilterType, hz: number, q: number): BiquadFilterNode => {
      const f = keep(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      return f;
    };
    const loop = (buffer: AudioBuffer, rate: number): AudioBufferSourceNode => {
      const s = keep(ctx.createBufferSource());
      s.buffer = buffer;
      s.loop = true;
      s.playbackRate.value = rate;
      s.start();
      this.sources.push(s);
      return s;
    };
    for (let i = 0; i < voices; i++) {
      const out = gain();
      const air = filter('lowpass', 8000, 0.5);
      const pan = keep(ctx.createStereoPanner());
      out.connect(air).connect(pan).connect(dest);
      const tire = gain();
      const source = loop(bank.pink, 1);
      source.connect(filter('bandpass', 850, 0.5)).connect(tire).connect(out);
      const push = gain();
      loop(bank.brown, 0.9 + i * 0.03).connect(filter('lowpass', 140, 0.7)).connect(push).connect(out);
      const engine = keep(ctx.createOscillator());
      engine.type = 'sawtooth';
      engine.start();
      this.sources.push(engine);
      const shape = keep(ctx.createWaveShaper());
      shape.curve = driveCurve(2);
      const engineLevel = gain();
      engine.connect(shape).connect(filter('lowpass', 420, 0.8)).connect(engineLevel).connect(out);
      const hornLevel = gain();
      hornLevel.connect(filter('lowpass', 2600, 0.6)).connect(out);
      this.slots.push({
        id: 0, tire, source, engine, engineLevel, push, air, out, pan, horn: [], hornLevel, horns: [], honking: false, from: 0,
        x: 0, side: 0, speed: 0, honk: 0, gas: 0, kind: PASSING_CAR,
      });
      this.offers.push({ id: 0, x: 0, side: 0, speed: 0, honk: 0, gas: 0, kind: PASSING_CAR, loud: 0 });
    }
  }

  /** The ids heard now (0: nobody), for a test or a readout. */
  get heard(): number[] {
    return this.slots.map((s) => s.id);
  }

  /** `ear`: the listener's own speed, m/s. */
  begin(ear: number): void {
    this.ear = ear;
    this.count = 0;
  }

  /**
   * Somebody `x` m ahead and `side` m to the right, moving at `speed` along the listener's own direction (oncoming is
   * negative). `horn` and `gas` 0..1. `id` is any number but 0 and stays with that vehicle.
   */
  offer(id: number, x: number, side: number, speed: number, kind: PassingKind, horn = 0, gas = 0.4): void {
    const d2 = x * x + side * side;
    const loud = ((0.02 + tireLevel(speed)) * kind.size + horn * 6) ** 2 / (d2 + 9);
    if (loud < 1e-6) return;
    const { offers } = this;
    let at = this.count < this.voices ? this.count++ : this.voices;
    if (at === this.voices) {
      if (loud <= offers[at - 1].loud) return;
      at--;
    }
    const mine = offers[at];
    // Sorted loudest first, by passing one spare record up.
    while (at > 0 && offers[at - 1].loud < loud) {
      offers[at] = offers[at - 1];
      at--;
    }
    offers[at] = mine;
    mine.id = id;
    mine.x = x;
    mine.side = side;
    mine.speed = speed;
    mine.kind = kind;
    mine.honk = horn;
    mine.gas = gas;
    mine.loud = loud;
  }

  end(): void {
    const t = this.ctx.currentTime;
    const { slots, offers } = this;
    for (const s of slots) {
      const mine = this.offerOf(s.id);
      if (mine) this.take(s, mine);
      else if (s.id !== 0) {
        s.id = 0;
        s.from = t + FADE * 4;
        s.out.gain.setTargetAtTime(0, t, FADE);
        this.honk(s, false, t);
      }
    }
    for (let i = 0; i < this.count; i++) {
      const o = offers[i];
      if (slots.some((s) => s.id === o.id)) continue;
      const free = slots.find((s) => s.id === 0 && s.from <= t);
      if (!free) break;
      free.id = o.id;
      this.take(free, o);
    }
    for (const s of slots) if (s.id !== 0) this.push(s, t);
  }

  private offerOf(id: number): Offer | null {
    if (id !== 0) for (let i = 0; i < this.count; i++) if (this.offers[i].id === id) return this.offers[i];
    return null;
  }

  private take(s: Slot, o: Offer): void {
    s.x = o.x;
    s.side = o.side;
    s.speed = o.speed;
    s.kind = o.kind;
    s.honk = o.honk;
    s.gas = o.gas;
  }

  private push(s: Slot, t: number): void {
    const { kind } = s;
    // Never nearer than its own side is.
    const d = Math.max(2.5, Math.hypot(s.x, s.side));
    const pitch = dopplerOf(s.x, s.side, s.speed, this.ear);
    const to = (p: AudioParam, v: number, tau = 0.04): void => { p.setTargetAtTime(v, t, tau); };
    const tires = tireLevel(s.speed);
    // Doppler closes in within a few hundredths of a second when a truck goes by at arm's length: follow it closely.
    to(s.source.playbackRate, pitch * (1.12 - 0.12 * kind.size), 0.02);
    to(s.engine.frequency, kind.hz * (0.45 + (0.55 * Math.abs(s.speed)) / 31) * pitch, 0.02);
    // A little less than the distance takes: the ear picks a truck out of the noise it is measured with.
    to(s.out.gain, (4 / d) ** 0.85);
    to(s.air.frequency, 16000 / (1 + d / 45));
    to(s.pan.pan, Math.max(-0.92, Math.min(0.92, (s.side / d) * 1.1)));
    to(s.tire.gain, 0.6 * tires * kind.size);
    to(s.engineLevel.gain, 0.16 * kind.engine * (0.5 + 0.5 * s.gas));
    // The wall of air a big one pushes: only beside it, and stronger the faster it goes by.
    const by = Math.abs(s.speed - this.ear);
    to(s.push.gain, kind.size > 1.5 ? kind.size * 1.1 * Math.min(1, (by + 4) / 40) / (1 + (d / 6) ** 2) : 0);
    this.honk(s, s.honk > 0, t);
    if (s.honking) for (let i = 0; i < s.horn.length; i++) to(s.horn[i].frequency, s.horns[i] * pitch, 0.02);
  }

  private honk(s: Slot, on: boolean, t: number): void {
    if (on === s.honking) return;
    s.honking = on;
    if (on) {
      s.horns = s.kind.horn;
      for (const hz of s.horns) {
        const o = this.ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz;
        o.connect(s.hornLevel);
        o.start(t);
        s.horn.push(o);
      }
      s.hornLevel.gain.setTargetAtTime(5 / s.horns.length, t, 0.012);
      return;
    }
    s.hornLevel.gain.setTargetAtTime(0, t, 0.02);
    for (const o of s.horn) {
      o.stop(t + 0.16);
      o.onended = () => o.disconnect();
    }
    s.horn = [];
  }

  dispose(): void {
    for (const s of this.slots) for (const o of s.horn) { o.stop(); o.disconnect(); }
    for (const s of this.sources) s.stop();
    for (const n of this.nodes) n.disconnect();
    this.slots.length = this.sources.length = this.nodes.length = this.count = 0;
  }
}
