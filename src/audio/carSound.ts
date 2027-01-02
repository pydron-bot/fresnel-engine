/**
 * What a driven car sounds like (1:1 original Curbside `audio/carSound.ts` + the `EngineVoice` / `TyreVoice` of
 * `audio/loops.ts` and the exhaust `backfire` of `audio/sfx.ts`):
 *  - `EngineModel`: a five-speed automatic gearbox turns road speed and throttle into engine RPM: launch revs through
 *    a slipping clutch below 4 m/s, upshifts at 90% of the redline, downshifts below 48% (on the gas) / 30% (coasting),
 *    a kickdown when floored low in a tall gear, a 0.17 s throttle cut per shift (0.6 of it down), wheelspin flaring
 *    the revs in a slide, a starter crank (0.55 s) for a parked car or a warm blip (×1.45 idle) for a carjacked one,
 *    and overrun pops when lifting off at high revs;
 *  - `squealAmount` / `roadAmount` / `windAmount`: tyre squeal (slide, handbrake, hard braking), road roar and wind;
 *  - `CarEngineAudio`: the Web Audio voices that follow it (two detuned oscillators soft-clipped and low-passed
 *    brighter under load, a lope for V8 burble / diesel chug, intake hiss, road and wind noise; a wobbling squeal tone
 *    over band-passed noise with a scrub rumble; gravel crunch on loose ground; strings of backfire pops).
 * The engine profiles (timbre and gearing per archetype) are a game's table: Curbside's 25 live in
 * `examples/curbside-city/engineProfiles.ts`. Everything above the voices is pure and unit-tested.
 */

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp01((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

/** The player's car as the audio sees it. */
export interface CarSound {
  archetype: string;
  /** |velocity|, m/s. */
  speed: number;
  /** Signed speed along the nose, m/s (negative when reversing). */
  forwardSpeed: number;
  /** -1..1; negative is brake / reverse. */
  throttle: number;
  /** Sideways slip, m/s (0 when tracking straight). */
  slip: number;
  handbrake: boolean;
  /** Loose ground under the tyres, 0..1 (`crunchOf` of the surface): gravel crunches. */
  loose: number;
}

/** A CarSound to reuse with {@link describeCarSound}. */
export function createCarSound(): CarSound {
  return { archetype: 'sedan', speed: 0, forwardSpeed: 0, throttle: 0, slip: 0, handbrake: false, loose: 0 };
}

/** The sim state a CarSound reads (an arcade `VehicleState` fits). */
export interface CarSoundSim {
  vx: number;
  vz: number;
  heading: number;
}

/** Fill `out` from the car's sim state and the driver's controls (no allocation; the original `describeCar`). */
export function describeCarSound(
  out: CarSound,
  sim: CarSoundSim,
  controls: { throttle: number; handbrake: boolean },
  archetype: string,
  loose = 0,
): CarSound {
  const s = Math.sin(sim.heading);
  const c = Math.cos(sim.heading);
  out.archetype = archetype;
  out.loose = loose;
  out.speed = Math.sqrt(sim.vx * sim.vx + sim.vz * sim.vz);
  out.forwardSpeed = sim.vx * s + sim.vz * c;
  out.throttle = controls.throttle;
  out.slip = Math.abs(sim.vx * c - sim.vz * s);
  out.handbrake = controls.handbrake;
  return out;
}

/** Timbre and gearing of one engine. */
export interface EngineProfile {
  idleRpm: number;
  redlineRpm: number;
  /** Firing pulses per revolution (cylinders / 2), nudged for pitch: Hz = rpm / 60 × pulses. */
  pulses: number;
  waveA: OscillatorType;
  waveB: OscillatorType;
  /** Oscillator B's frequency as a multiple of A's, and its detune in cents. */
  ratioB: number;
  detuneB: number;
  /** Level of oscillator B relative to A. */
  mixB: number;
  /** Soft-clip drive: 1 is clean, 4 is raspy. */
  drive: number;
  /** Lowpass cutoff = cutoff + load × loadOpen + rpmNorm × rpmOpen (Hz). */
  cutoff: number;
  loadOpen: number;
  rpmOpen: number;
  /** Intake / exhaust hiss level. */
  noise: number;
  /** Amplitude lope (0..0.5) at `lopeRate` × the firing frequency: V8 burble, diesel chug. */
  lope: number;
  lopeRate: number;
  /** Chance of overrun pops when lifting off at high revs. */
  backfire: number;
  gain: number;
}

export const GEARS = 5;
/** Ratio between neighbouring gears. */
export const GEAR_STEP = 1.38;
/** Top gear reaches the redline at this multiple of the car's top speed (never bounces off it). */
export const TOP_GEAR_HEADROOM = 1.08;
/** Upshift at this fraction of the redline... */
export const UPSHIFT_AT = 0.9;
/** ...and drop a gear below these (on the gas / coasting or braking). */
export const DOWNSHIFT_DRIVING = 0.48;
export const DOWNSHIFT_COASTING = 0.3;
/** Seconds the throttle is cut while a gear changes. */
export const SHIFT_TIME = 0.17;
/** Below this speed first gear's clutch slips, so throttle revs the engine freely. */
export const CLUTCH_SPEED = 4;
/** Revs a stationary engine reaches at full throttle, as a fraction of the redline. */
export const FREE_REV = 0.62;
/** Starter motor time before the engine catches. */
export const CRANK_TIME = 0.55;
/** Revs (× idle) when taking over a running engine. */
export const WARM_BLIP = 1.45;

/** Firing frequency (Hz) of an engine turning at `rpm`. */
export function engineHz(rpm: number, p: EngineProfile): number {
  return (rpm / 60) * p.pulses;
}

/** The gearbox and revs of one engine (pure; the voice follows it). */
export class EngineModel {
  rpm: number;
  /** 1..GEARS, or -1 in reverse. */
  gear = 1;
  /** Smoothed throttle the engine is pulling against, 0..1; cut to 0 during a shift. */
  load = 0;
  /** The starter motor is turning (see start()). */
  cranking = false;
  /** +1 / -1 on the step a gear change happened, else 0. */
  shifted: -1 | 0 | 1 = 0;
  /** True on the step the driver lifts off at high revs (overrun pops). */
  overrun = false;
  private shiftTimer = 0;
  private crankTimer = 0;
  private lastGas = 0;

  constructor(
    readonly profile: EngineProfile,
    readonly maxSpeed: number,
  ) {
    this.rpm = profile.idleRpm;
  }

  /** 0 at idle, 1 at the redline. */
  get rpmNorm(): number {
    const p = this.profile;
    return clamp01((this.rpm - p.idleRpm) / (p.redlineRpm - p.idleRpm));
  }

  get hz(): number {
    return engineHz(this.rpm, this.profile);
  }

  get shifting(): boolean {
    return this.shiftTimer > 0;
  }

  /** Speed (m/s) at which gear `g` reaches the redline. */
  gearTopSpeed(g: number): number {
    return (this.maxSpeed * TOP_GEAR_HEADROOM) / Math.pow(GEAR_STEP, GEARS - Math.max(1, g));
  }

  /** RPM the wheels force through gear `g` at `v` m/s. */
  wheelRpm(g: number, v: number): number {
    return (v / this.gearTopSpeed(g)) * this.profile.redlineRpm;
  }

  /** Turn the key: crank for CRANK_TIME, then catch with a flare of revs. */
  start(): void {
    this.cranking = true;
    this.crankTimer = CRANK_TIME;
    this.rpm = this.profile.idleRpm * 0.3;
    this.gear = 1;
    this.load = 0;
    this.shiftTimer = 0;
  }

  /** Take over an engine that's already running (a carjack): no starter, just a blip of revs that settles to idle. */
  warm(): void {
    this.cranking = false;
    this.crankTimer = 0;
    this.rpm = this.profile.idleRpm * WARM_BLIP;
    this.gear = 1;
    this.load = 0;
    this.shiftTimer = 0;
  }

  step(dt: number, forward: number, throttle: number, slip = 0): void {
    const p = this.profile;
    this.shifted = 0;
    this.overrun = false;
    if (this.cranking) {
      this.crankTimer -= dt;
      this.load = 0;
      if (this.crankTimer <= 0) {
        this.cranking = false;
        this.rpm = p.idleRpm * 1.9;
      }
      return;
    }

    const v = Math.abs(forward);
    const reversing = forward < -0.5 || (v < 0.5 && throttle < 0);
    const gas = reversing ? Math.max(0, -throttle) : Math.max(0, throttle);

    if (reversing) {
      this.gear = -1;
      this.shiftTimer = 0;
    } else {
      if (this.gear === -1) this.gear = 1;
      if (this.shiftTimer <= 0) this.chooseGear(v, gas);
    }
    const g = this.gear === -1 ? 1 : this.gear;
    const wheel = this.wheelRpm(g, v) * (this.gear === -1 ? 1.15 : 1);

    // A slipping clutch in first (or reverse) lets the throttle rev the engine at a standstill.
    const clutch = g === 1 ? clamp01(1 - v / CLUTCH_SPEED) : 0;
    let target = Math.max(p.idleRpm, wheel);
    if (clutch > 0) target = Math.max(target, p.idleRpm + gas * clutch * (FREE_REV * p.redlineRpm - p.idleRpm));
    // Wheelspin in a slide flares the revs.
    if (gas > 0 && slip > 3) target += p.redlineRpm * Math.min(0.15, (slip - 3) / 25);
    target = Math.min(target, p.redlineRpm * 1.02);

    // Redlines per second the needle can move: locked to the wheels when the clutch is in.
    const rate = this.shiftTimer > 0 ? 2.6 : clutch < 0.5 ? 7 : target > this.rpm ? 1.3 : 0.6;
    const maxDelta = rate * p.redlineRpm * dt;
    this.rpm += clamp(target - this.rpm, -maxDelta, maxDelta);

    const want = this.shiftTimer > 0 ? 0 : gas;
    const k = this.shiftTimer > 0 ? 40 : 14;
    this.load += (want - this.load) * Math.min(1, dt * k);
    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);

    if (this.lastGas > 0.5 && gas < 0.1 && this.rpmNorm > 0.5) this.overrun = true;
    this.lastGas = gas;
  }

  private chooseGear(v: number, gas: number): void {
    const norm = this.wheelRpm(this.gear, v) / this.profile.redlineRpm;
    if (this.gear < GEARS && norm > UPSHIFT_AT && gas > 0.05) {
      this.gear++;
      this.shifted = 1;
      this.shiftTimer = SHIFT_TIME;
      return;
    }
    if (this.gear <= 1) return;
    const lower = this.wheelRpm(this.gear - 1, v) / this.profile.redlineRpm;
    const floor = gas > 0.1 ? DOWNSHIFT_DRIVING : DOWNSHIFT_COASTING;
    // Kickdown: flooring it low in a tall gear drops one for the pull.
    const kickdown = gas > 0.85 && norm < 0.55 && lower < 0.85;
    if (norm < floor || kickdown) {
      this.gear--;
      this.shifted = -1;
      this.shiftTimer = SHIFT_TIME * 0.6;
    }
  }
}

/** What a real drivetrain reports: anything with these can be heard through {@link FollowedEngine}. */
export interface EngineReadout {
  readonly rpm: number;
  readonly gear: number;
  /** 0..1. */
  readonly throttle: number;
  /** Seconds left of a gear change. */
  readonly shifting: number;
}

/** An engine that has its revs and gears from a simulated one (`RoadVehicle`) and models nothing of its own. */
export class FollowedEngine extends EngineModel {
  private pulled = false;

  constructor(profile: EngineProfile, private readonly from: () => EngineReadout) {
    super(profile, 1);
  }

  override get shifting(): boolean {
    return this.from().shifting > 0;
  }

  /** It is already running. */
  override start(): void {}
  override warm(): void {}

  override step(): void {
    const e = this.from();
    this.shifted = e.gear > this.gear ? 1 : e.gear < this.gear ? -1 : 0;
    const load = e.shifting > 0 ? 0 : e.throttle;
    if (load > 0.5) this.pulled = true;
    this.overrun = this.pulled && e.throttle < 0.1 && this.rpmNorm > 0.5;
    if (e.throttle < 0.1) this.pulled = false;
    this.gear = e.gear;
    this.rpm = e.rpm;
    this.load = load;
  }
}

/**
 * Exhaust pops for this step: the profile's `backfire` chance on an overrun, half of it on an upshift past 55% of
 * the redline (`roll` a uniform [0, 1)).
 */
export function backfireChance(m: EngineModel): number {
  const p = m.profile;
  return m.overrun ? p.backfire : m.shifted === 1 && m.rpmNorm > 0.55 ? p.backfire * 0.5 : 0;
}

/** Tyre squeal 0..1: sliding sideways, handbraking at speed, or braking hard. */
export function squealAmount(c: CarSound): number {
  const slide = smoothstep(2.5, 8, c.slip) * smoothstep(3, 9, c.speed);
  const hand = c.handbrake ? 0.55 * smoothstep(3, 14, c.speed) : 0;
  const braking = c.throttle < -0.3 && c.forwardSpeed > 10 ? 0.45 * -c.throttle * smoothstep(10, 26, c.forwardSpeed) : 0;
  return clamp01(Math.max(slide, hand, braking));
}

/** Gravel crunch 0..1 on loose ground: with the speed, harder in a slide (silent on tarmac: loose 0). */
export function crunchAmount(c: CarSound): number {
  return c.loose > 0 ? c.loose * Math.min(1, c.speed / 14) * (0.55 + 0.45 * Math.min(1, c.slip / 4)) : 0;
}

/** Tyre roar on the tarmac, 0..1. */
export function roadAmount(speedMs: number): number {
  return smoothstep(0.5, 40, speedMs);
}

/** Wind rush, 0..1: only at a real lick. */
export function windAmount(speedMs: number): number {
  return smoothstep(18, 48, speedMs);
}

// --- Web Audio --------------------------------------------------------------------------------------------------

/** Parameter smoothing, s: fast enough to track, slow enough not to zipper. */
const SMOOTH = 0.03;
/** The engine sits under the music and effects: present, never droning over them. */
export const ENGINE_LEVEL = 0.36;
/** Synth parameters are pushed at most this often (the model steps every frame), s. */
export const PARAM_INTERVAL = 1 / 45;
/** A car entered within this long of a carjack is already running (a warm blip, no starter), ms. */
export const CARJACK_WINDOW_MS = 1500;

function to(p: AudioParam, v: number, now: number, tau = SMOOTH): void {
  p.setTargetAtTime(v, now, tau);
}

/** The original's pre-generated loop-safe noise (white, Paul Kellet pink, leaky-integrated brown, fire crackle). */
export class CarNoiseBank {
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly crackle: AudioBuffer;

  constructor(ctx: BaseAudioContext, seconds = 2) {
    const rate = ctx.sampleRate;
    const n = Math.floor(rate * seconds);
    this.white = ctx.createBuffer(1, n, rate);
    this.pink = ctx.createBuffer(1, n, rate);
    this.brown = ctx.createBuffer(1, n, rate);
    this.crackle = ctx.createBuffer(1, n, rate);
    const white = this.white.getChannelData(0);
    const pink = this.pink.getChannelData(0);
    const brown = this.brown.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      white[i] = w * 0.5;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      br = (br + 0.02 * w) / 1.02;
      brown[i] = br * 3.5;
    }
    for (const d of [pink, brown]) {
      const drift = d[d.length - 1] - d[0];
      for (let i = 0; i < d.length; i++) d[i] -= (drift * i) / (d.length - 1);
    }
    const c = this.crackle.getChannelData(0);
    let i = 0;
    while (i < c.length) {
      i += Math.floor(rate * (Math.random() < 0.3 ? 0.004 + Math.random() * 0.01 : 0.02 + Math.random() * 0.07));
      const amp = (0.25 + Math.random() * 0.75) * (Math.random() < 0.5 ? -1 : 1);
      const len = Math.floor(rate * (0.0006 + Math.random() * 0.0025));
      for (let k = 0; k < len && i + k < c.length; k++) c[i + k] += amp * Math.exp(-k / (len * 0.3)) * (Math.random() * 2 - 1);
    }
  }

  offset(buffer: AudioBuffer, tail = 0.5): number {
    return Math.random() * Math.max(0, buffer.duration - tail);
  }
}

/** One set of noise for each context: it is the same for every car. */
const BANKS = new WeakMap<BaseAudioContext, CarNoiseBank>();
function noiseBank(ctx: BaseAudioContext): CarNoiseBank {
  let bank = BANKS.get(ctx);
  if (!bank) BANKS.set(ctx, (bank = new CarNoiseBank(ctx)));
  return bank;
}

const curves = new Map<number, Float32Array<ArrayBuffer>>();
/** tanh soft-clip curve; drive 1 is nearly clean, 4 is raspy. Cached per drive. */
export function driveCurve(drive: number): Float32Array<ArrayBuffer> {
  const key = Math.round(drive * 10) / 10;
  let c = curves.get(key);
  if (!c) {
    c = new Float32Array(1024);
    const norm = Math.tanh(key);
    for (let i = 0; i < c.length; i++) {
      const x = (i / (c.length - 1)) * 2 - 1;
      c[i] = Math.tanh(key * x) / norm;
    }
    curves.set(key, c);
  }
  return c;
}

/** Every node of one continuous sound, so it can be released and torn down without leaks (the original `Voice`). */
class CarVoice {
  readonly nodes: AudioNode[] = [];
  readonly sources: AudioScheduledSourceNode[] = [];
  readonly out: GainNode;

  constructor(
    readonly ctx: BaseAudioContext,
    readonly bank: CarNoiseBank,
    level: number,
  ) {
    this.out = this.gain(level);
  }

  gain(value = 0): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = value;
    this.nodes.push(g);
    return g;
  }

  filter(type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    this.nodes.push(f);
    return f;
  }

  shaper(drive: number): WaveShaperNode {
    const s = this.ctx.createWaveShaper();
    s.curve = driveCurve(drive);
    this.nodes.push(s);
    return s;
  }

  osc(type: OscillatorType, freq: number, start: number, stop?: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    this.nodes.push(o);
    this.sources.push(o);
    o.start(start);
    if (stop !== undefined) o.stop(stop);
    return o;
  }

  noise(buffer: AudioBuffer, start: number, stop?: number, rate = 1, loop = false): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buffer;
    const need = stop === undefined ? Infinity : (stop - start) * rate;
    s.loop = loop || need > buffer.duration - 0.05;
    s.playbackRate.value = rate;
    this.nodes.push(s);
    this.sources.push(s);
    s.start(start, s.loop ? this.bank.offset(buffer) : this.bank.offset(buffer, need + 0.02));
    if (stop !== undefined) s.stop(stop);
    return s;
  }

  chain(...nodes: AudioNode[]): AudioNode {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
    return nodes[nodes.length - 1];
  }

  /** Fade out over ~`fade` s and stop the sources; returns when it's silent. */
  release(now: number, fade: number): number {
    this.out.gain.setTargetAtTime(0, now, fade / 4);
    const stop = now + fade + 0.05;
    for (const s of this.sources) {
      try {
        s.stop(stop);
      } catch {
        // Already stopped.
      }
    }
    return stop;
  }

  dispose(): void {
    // 6.19: stop the sources first: looping noise and oscillators keep running (and are kept alive) after a
    // disconnect.
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // Already stopped (or never started).
      }
    }
    for (const n of this.nodes) n.disconnect();
    this.nodes.length = 0;
    this.sources.length = 0;
  }
}

/** The player's engine voice (1:1 `loops.ts` `EngineVoice`); its pitch comes from {@link EngineModel}. */
class EngineVoice {
  readonly v: CarVoice;
  private readonly a: OscillatorNode;
  private readonly b: OscillatorNode;
  private readonly lfo: OscillatorNode;
  private readonly lopeDepth: GainNode;
  private readonly am: GainNode;
  private readonly hissBp: BiquadFilterNode;
  private readonly hiss: GainNode;
  private readonly lp: BiquadFilterNode;
  private readonly body: GainNode;
  private readonly roadLp: BiquadFilterNode;
  private readonly road: GainNode;
  private readonly wind: GainNode;

  constructor(
    ctx: BaseAudioContext,
    bank: CarNoiseBank,
    dest: AudioNode,
    readonly archetype: string,
    readonly model: EngineModel,
    now: number,
  ) {
    const p = model.profile;
    const v = (this.v = new CarVoice(ctx, bank, 0));
    v.out.connect(dest);
    v.out.gain.setTargetAtTime(1, now, 0.05);
    this.a = v.osc(p.waveA, 40, now);
    this.b = v.osc(p.waveB, 40 * p.ratioB, now);
    this.b.detune.value = p.detuneB;
    const ga = v.gain(1);
    const gb = v.gain(p.mixB);
    const shaper = v.shaper(p.drive);
    this.lp = v.filter('lowpass', p.cutoff, 1.1);
    this.am = v.gain(1);
    this.body = v.gain(0);
    v.chain(this.a, ga, shaper);
    v.chain(this.b, gb, shaper);
    // Lope before the lowpass, so a square-wave chug thumps instead of clicking.
    v.chain(shaper, this.am, this.lp, this.body, v.out);
    const pink = v.noise(bank.pink, now, undefined, 1, true);
    this.hissBp = v.filter('bandpass', 1200, 1.5);
    this.hiss = v.gain(0);
    v.chain(pink, this.hissBp, this.hiss, shaper);
    // A deep lope chugs (square); a light one burbles (sine).
    this.lfo = v.osc(p.lope >= 0.3 ? 'square' : 'sine', 10, now);
    this.lopeDepth = v.gain(0);
    v.chain(this.lfo, this.lopeDepth);
    this.lopeDepth.connect(this.am.gain);
    const brown = v.noise(bank.brown, now, undefined, 1, true);
    this.roadLp = v.filter('lowpass', 150, 0.7);
    this.road = v.gain(0);
    v.chain(brown, this.roadLp, this.road, v.out);
    const windHp = v.filter('highpass', 1800, 0.5);
    this.wind = v.gain(0);
    v.chain(pink, windHp, this.wind, v.out);
  }

  /** Steer the synth from the model (stepped by the caller). */
  push(c: CarSound, now: number, level: number): void {
    const m = this.model;
    const p = m.profile;
    if (m.cranking) {
      // Starter motor: a whine stuttering with each compression.
      to(this.a.frequency, 150, now);
      to(this.b.frequency, 150 * p.ratioB, now);
      to(this.lfo.frequency, 7, now);
      to(this.lopeDepth.gain, 0.45, now);
      to(this.am.gain, 0.55, now);
      to(this.lp.frequency, 900, now);
      to(this.hiss.gain, 0, now);
      to(this.body.gain, ENGINE_LEVEL * p.gain * 0.35, now);
    } else {
      const hz = m.hz;
      const load = m.load;
      const rpm = m.rpmNorm;
      const lope = p.lope * (1 - 0.5 * rpm);
      to(this.a.frequency, hz, now);
      to(this.b.frequency, hz * p.ratioB, now);
      to(this.lfo.frequency, hz * p.lopeRate, now);
      to(this.lopeDepth.gain, lope, now);
      to(this.am.gain, 1 - lope, now);
      to(this.lp.frequency, p.cutoff + load * p.loadOpen + rpm * p.rpmOpen, now);
      to(this.hissBp.frequency, clamp(hz * 8, 600, 5000), now);
      to(this.hiss.gain, p.noise * (0.3 + 0.7 * load), now);
      to(this.body.gain, ENGINE_LEVEL * level * p.gain * (0.3 + 0.7 * load) * (0.65 + 0.35 * rpm), now, m.shifting ? 0.012 : SMOOTH);
    }
    to(this.roadLp.frequency, 120 + c.speed * 14, now, 0.08);
    to(this.road.gain, 0.12 * roadAmount(c.speed), now, 0.08);
    to(this.wind.gain, 0.06 * windAmount(c.speed), now, 0.15);
  }
}

/** Tyre squeal, scrub and gravel crunch (1:1 `loops.ts` `TyreVoice`). */
class TyreVoice {
  readonly v: CarVoice;
  private readonly tone: OscillatorNode;
  private readonly bp: BiquadFilterNode;
  private readonly squeal: GainNode;
  private readonly scrub: GainNode;
  private crunch: GainNode | null = null;

  constructor(ctx: BaseAudioContext, bank: CarNoiseBank, dest: AudioNode, now: number) {
    const v = (this.v = new CarVoice(ctx, bank, 1));
    v.out.connect(dest);
    const white = v.noise(bank.white, now, undefined, 1, true);
    this.bp = v.filter('bandpass', 2000, 6);
    const noiseGain = v.gain(0.9);
    this.squeal = v.gain(0);
    v.chain(white, this.bp, noiseGain, this.squeal, v.out);
    this.tone = v.osc('triangle', 950, now);
    const wobble = v.osc('sine', 7.5, now);
    const wobbleDepth = v.gain(35);
    v.chain(wobble, wobbleDepth);
    wobbleDepth.connect(this.tone.frequency);
    const toneGain = v.gain(0.22);
    v.chain(this.tone, toneGain, this.squeal);
    const brown = v.noise(bank.brown, now, undefined, 1, true);
    const lp = v.filter('lowpass', 300, 0.7);
    this.scrub = v.gain(0);
    v.chain(brown, lp, this.scrub, v.out);
  }

  push(c: CarSound, now: number): void {
    const amount = squealAmount(c);
    const crunch = crunchAmount(c);
    if (crunch > 0 && !this.crunch) {
      const v = this.v;
      const grit = v.noise(v.bank.crackle, now, undefined, 1.6, true);
      const gbp = v.filter('bandpass', 1300, 0.9);
      this.crunch = v.gain(0);
      v.chain(grit, gbp, this.crunch, v.out);
    }
    if (this.crunch) to(this.crunch.gain, crunch * 0.32, now, 0.08);
    to(this.squeal.gain, amount * (c.loose > 0.5 ? 0.12 : 0.3), now, 0.04);
    to(this.scrub.gain, amount * 0.25, now, 0.04);
    to(this.tone.frequency, clamp(880 + c.slip * 25, 880, 1400), now, 0.06);
    to(this.bp.frequency, 1900 + c.speed * 15, now, 0.06);
  }
}

/** One exhaust pop (1:1 `sfx.backfire`: a low-passed noise crack over a 95 → 50 Hz thump), `level` gain, at `t`. */
function backfirePop(ctx: BaseAudioContext, bank: CarNoiseBank, dest: AudioNode, t: number, level: number): void {
  const out = ctx.createGain();
  out.gain.value = level;
  out.connect(dest);
  // noiseHit(white, 'lowpass', 1400 · vary(0.2), q 0.8, peak 0.8, attack 0.001, tau 0.012)
  const n = ctx.createBufferSource();
  n.buffer = bank.white;
  const nf = ctx.createBiquadFilter();
  nf.type = 'lowpass';
  nf.frequency.value = 1400 * (1 + (Math.random() * 2 - 1) * 0.2);
  nf.Q.value = 0.8;
  const ng = ctx.createGain();
  perc(ng.gain, t, 0.8, 0.001, 0.012);
  n.connect(nf).connect(ng).connect(out);
  const nEnd = t + 0.001 + 0.012 * 7 + 0.01;
  n.start(t, bank.offset(bank.white, nEnd - t + 0.02));
  n.stop(nEnd);
  // thump(95 → 50 Hz over 0.04 s, peak 0.6, tau 0.02)
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(95, t);
  o.frequency.exponentialRampToValueAtTime(50, t + 0.04);
  const og = ctx.createGain();
  perc(og.gain, t, 0.6, 0.0015, 0.02);
  o.connect(og).connect(out);
  o.start(t);
  const oEnd = t + 0.04 + 0.02 * 7;
  o.stop(oEnd);
  o.onended = () => {
    for (const node of [n, nf, ng, o, og, out]) node.disconnect();
  };
}

function perc(p: AudioParam, t: number, peak: number, attack: number, tau: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, tau);
}

/**
 * The player's car audio (the original `GameAudio.updateCar` + `backfire`): an engine voice per archetype (a new car
 * cranks on the starter, one taken within {@link CARJACK_WINDOW_MS} of a carjack starts warm), the tyre voice, and
 * strings of 1–3 backfire pops 0.06–0.14 s apart. Call {@link update} every frame with the car (null on foot).
 */
export class CarEngineAudio {
  private bank: CarNoiseBank | null = null;
  private engine: EngineVoice | null = null;
  private tyres: TyreVoice | null = null;
  private paramDt = 0;
  private carjackAt = -Infinity;
  private readonly retired: { v: CarVoice; at: number }[] = [];
  /** The engine model of the car being driven (null on foot): gear, rpm, shifts. */
  model: EngineModel | null = null;
  /** How loud the synthesised engine is, 0 … 1: down when a recorded one plays over it (`playEngine`). */
  synthLevel = 1;

  /** @param engineFor the engine for an archetype (a game's profile table and the car's top speed). */
  constructor(
    private readonly engineFor: (archetype: string) => EngineModel,
  ) {}

  /** A carjack just happened: the next car entered starts warm. */
  carjacked(nowMs = performance.now()): void {
    this.carjackAt = nowMs;
  }

  /** Work out the noise the voices are made of, ahead of the first {@link update} with a car. Nothing sounds. */
  prepare(ctx: BaseAudioContext): void {
    this.bank ??= noiseBank(ctx);
  }

  /** One frame: `ctx` / `dest` the audio context and where to mix (`AudioBus.context` / `.output`; null while off). */
  update(ctx: BaseAudioContext | null, dest: AudioNode | null, car: CarSound | null, dt: number, nowMs = performance.now()): void {
    if (!ctx || !dest) {
      if (!car) this.model = null;
      return;
    }
    const now = ctx.currentTime;
    for (let i = this.retired.length - 1; i >= 0; i--) {
      if (now < this.retired[i].at) continue;
      this.retired[i].v.dispose();
      this.retired.splice(i, 1);
    }
    this.paramDt += dt;
    const push = this.paramDt >= PARAM_INTERVAL;
    if (push) this.paramDt = 0;
    if (car) {
      this.prepare(ctx);
      if (!this.engine || this.engine.archetype !== car.archetype || this.engine.v.ctx !== ctx) {
        if (this.engine) this.retire(this.engine.v, this.engine.v.release(now, 0.5));
        const model = this.engineFor(car.archetype);
        this.engine = new EngineVoice(ctx, this.bank!, dest, car.archetype, model, now);
        // A carjacked car is already running; one that was parked needs the starter.
        if (nowMs - this.carjackAt < CARJACK_WINDOW_MS) model.warm();
        else model.start();
        this.model = model;
      }
      // 6.19: rebuilt with the engine when the context changes (it used to stay bound to the closed one, silent).
      if (!this.tyres || this.tyres.v.ctx !== ctx) {
        this.tyres?.v.dispose();
        this.tyres = new TyreVoice(ctx, this.bank!, dest, now);
      }
      const m = this.engine.model;
      m.step(dt, car.forwardSpeed, car.throttle, car.slip);
      const chance = backfireChance(m);
      if (chance > 0 && Math.random() < chance) this.backfire(ctx, dest, now);
      if (push || m.shifted !== 0) this.engine.push(car, now, this.synthLevel);
      if (push) this.tyres.push(car, now);
      return;
    }
    this.model = null;
    if (this.engine) {
      this.retire(this.engine.v, this.engine.v.release(now, 0.5));
      this.engine = null;
    }
    if (this.tyres) {
      this.retire(this.tyres.v, this.tyres.v.release(now, 0.2));
      this.tyres = null;
    }
  }

  private backfire(ctx: BaseAudioContext, dest: AudioNode, now: number): void {
    let delay = 0;
    const pops = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < pops; i++) {
      backfirePop(ctx, this.bank!, dest, now + delay, 0.35 + Math.random() * 0.25);
      delay += 0.06 + Math.random() * 0.08;
    }
  }

  private retire(v: CarVoice, at: number): void {
    this.retired.push({ v, at });
  }

  dispose(): void {
    for (const r of this.retired) r.v.dispose();
    this.retired.length = 0;
    this.engine?.v.dispose();
    this.tyres?.v.dispose();
    this.engine = null;
    this.tyres = null;
    this.model = null;
  }
}
