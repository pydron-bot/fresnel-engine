/**
 * Everything you hear, synthesized: the score, the weather, the sea, two outboards, the radio, gulls, a bell buoy,
 * the foghorn. Nobody has a voice: lines are read, and the radio only tells you that somebody is on it.
 * One AudioContext, started by the first tap.
 */
import { getNoiseBuffer, MusicDirector, WeatherSound } from 'fresnel-engine';
import { CUES, type Cue } from './music';
import type { Line } from './script';

/** How loud the open channel hisses, under the sea and the engines. */
const HISS = 0.04;

export interface SoundFrame {
  /** 0 … 1 engine power, and how fast she is going (0 … 1.3). */
  power: number;
  speed: number;
  propWet: boolean;
  sea: number;
  rain: number;
  wind: number;
  /** Distance to the nearest breaking shore, m. */
  surf: number;
  /** Bell buoy distance, m, and its tilt speed. */
  buoy: number;
  gulls: number;
  /** −1 … 1: where the lighthouse is, and its distance. */
  hornPan: number;
  hornDistance: number;
  /** 0 … 1: how much is happening. */
  tension: number;
}

export class GameSound {
  private readonly music = new MusicDirector(CUES, { rng: () => 0.5 });
  private ctx: AudioContext | null = null;
  private world: GainNode | null = null;
  private ui: GainNode | null = null;
  private hiss: GainNode | null = null;
  private weather: WeatherSound | null = null;
  private engines: { osc: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; wash: GainNode; washFilter: BiquadFilterNode } | null = null;
  private surf: GainNode | null = null;
  private swash: GainNode | null = null;
  /** Seconds until whoever is on the radio lets go of the key. */
  private onAir = 0;
  private bellWait = 2;
  private gullWait = 3;
  private hornWait = 6;
  private cue: Cue = 'title';
  private musicLevel = 0.7;
  private effectsLevel = 0.9;

  get started(): boolean {
    return !!this.ctx;
  }
  get playing(): string | null {
    return this.music.enabled ? this.music.activeMoodId : null;
  }

  /** Call from a tap or key press: browsers only start sound there. */
  start(): void {
    if (this.ctx) return;
    if (!this.music.enable(this.cue)) return;
    const ctx = (this.ctx = this.music.audioContext);
    if (!ctx) return;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 5;
    // A soft ceiling: thunder over a slam still leaves room for the score, which has its own way out.
    const ceiling = ctx.createWaveShaper();
    ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = (i - 512) / 512, over = Math.max(0, Math.abs(x) - 0.5);
      return Math.sign(x) * (Math.min(Math.abs(x), 0.5) + 0.24 * Math.tanh(over / 0.24));
    });
    limiter.connect(ceiling).connect(ctx.destination);
    const bus = (level: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = level;
      g.connect(limiter);
      return g;
    };
    this.world = bus(this.effectsLevel);
    this.ui = bus(this.effectsLevel);
    this.buildRadio(ctx, this.ui);
    this.weather = new WeatherSound(ctx, this.world, 1);
    this.buildEngines(ctx, this.world);
    this.buildSea(ctx, this.world);
    this.levels(this.musicLevel, this.effectsLevel);
  }

  levels(music: number, effects: number): void {
    this.musicLevel = music;
    this.effectsLevel = effects;
    this.music.setVolume(music);
    const t = this.ctx?.currentTime ?? 0;
    this.world?.gain.setTargetAtTime(effects, t, 0.05);
    this.ui?.gain.setTargetAtTime(effects, t, 0.05);
  }

  /** Paused: the world drops away and the tune goes under water. */
  pause(on: boolean): void {
    this.music.setMuffled(on);
    this.world?.gain.setTargetAtTime(on ? 0 : this.effectsLevel, this.ctx?.currentTime ?? 0, 0.12);
    if (on) this.hush();
  }

  score(cue: Cue, fade = 3): void {
    if (this.cue === cue) return;
    this.cue = cue;
    this.music.holdMood(cue, fade);
  }

  private buildEngines(ctx: AudioContext, out: AudioNode): void {
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    filter.Q.value = 0.8;
    const osc = ([['sawtooth', 1, 0.36], ['sawtooth', 1.012, 0.3], ['square', 0.5, 0.26], ['triangle', 2.02, 0.22]] as const).map(([type, ratio, level], i) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 40 * ratio;
      const g = ctx.createGain();
      g.gain.value = level;
      const pan = ctx.createStereoPanner();
      pan.pan.value = i === 0 ? -0.35 : i === 1 ? 0.35 : 0;
      o.connect(g).connect(pan).connect(filter);
      o.start();
      return o;
    });
    filter.connect(gain).connect(out);
    const noise = ctx.createBufferSource();
    noise.buffer = getNoiseBuffer(ctx);
    noise.loop = true;
    noise.playbackRate.value = 0.8;
    const washFilter = ctx.createBiquadFilter();
    washFilter.type = 'bandpass';
    washFilter.frequency.value = 700;
    washFilter.Q.value = 0.5;
    const wash = ctx.createGain();
    wash.gain.value = 0;
    noise.connect(washFilter).connect(wash).connect(out);
    noise.start();
    this.engines = { osc, filter, gain, wash, washFilter };
  }

  private buildSea(ctx: AudioContext, out: AudioNode): void {
    const loop = (rate: number, type: BiquadFilterType, hz: number, q: number): GainNode => {
      const s = ctx.createBufferSource();
      s.buffer = getNoiseBuffer(ctx);
      s.loop = true;
      s.playbackRate.value = rate;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      s.connect(f).connect(g).connect(out);
      s.start();
      return g;
    };
    this.swash = loop(0.5, 'lowpass', 420, 0.3);
    this.surf = loop(0.62, 'bandpass', 520, 0.4);
  }

  update(dt: number, f: SoundFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.world) return;
    const t = ctx.currentTime;
    if (this.weather) {
      this.weather.rain = f.rain;
      this.weather.wind = f.wind;
      this.weather.update(dt);
    }
    if (this.engines) {
      const e = this.engines;
      const load = Math.abs(f.power);
      // Out of the water the propellers scream.
      const rev = 34 + load * 62 + f.speed * 26 + (f.propWet ? 0 : 46 * load);
      e.osc.forEach((o, i) => o.frequency.setTargetAtTime(rev * [1, 1.012, 0.5, 2.02][i] * (1 + Math.sin(t * (7 + i)) * 0.006), t, 0.07));
      e.filter.frequency.setTargetAtTime(220 + load * 900 + (f.propWet ? 0 : 900), t, 0.08);
      e.gain.gain.setTargetAtTime(0.035 + load * 0.085, t, 0.09);
      e.wash.gain.setTargetAtTime((f.propWet ? 0.05 : 0.01) * load + Math.min(1.2, f.speed) * 0.11, t, 0.12);
      e.washFilter.frequency.setTargetAtTime(480 + f.speed * 900, t, 0.15);
    }
    const breath = 0.6 + 0.4 * Math.sin(t * 0.55) * Math.sin(t * 0.21 + 1);
    this.swash?.gain.setTargetAtTime((0.05 + f.sea * 0.2) * breath, t, 0.3);
    this.surf?.gain.setTargetAtTime((0.05 + f.sea * 0.28) * Math.max(0, 1 - f.surf / 130) ** 1.6 * (0.55 + 0.45 * Math.sin(t * 0.8)), t, 0.25);

    this.bellWait -= dt * (0.6 + f.sea);
    if (this.bellWait <= 0) {
      this.bellWait = 1.6 + Math.random() * 3.4;
      if (f.buoy < 170) this.bell(0.16 * (1 - f.buoy / 170) ** 1.5);
    }
    this.gullWait -= dt;
    if (this.gullWait <= 0) {
      this.gullWait = 2.5 + Math.random() * 7;
      if (f.gulls > 0.05) this.gull(0.05 * f.gulls);
    }
    this.hornWait -= dt;
    if (this.hornWait <= 0) {
      this.hornWait = 22;
      if (f.rain > 0.35) this.horn(f.hornDistance, f.hornPan);
    }
    if (this.onAir > 0 && (this.onAir -= dt) <= 0) this.over();
    // The score follows the sea: more of the band as things get worse.
    const busy = f.tension;
    if (this.cue === 'storm') {
      this.music.setLayer('melody', busy > 0.35);
      this.music.setLayer('choir', busy > 0.6);
      this.music.setLayer('crash', busy > 0.6);
      this.music.setLayer('arp', busy > 0.2);
    } else if (this.cue === 'outbound') {
      this.music.setLayer('drums', busy > 0.12);
      this.music.setLayer('bassline', busy > 0.06);
      this.music.setLayer('melody', true);
    } else {
      for (const l of ['melody', 'choir', 'crash', 'arp', 'drums', 'bassline']) this.music.setLayer(l, true);
    }
  }

  // ---------------------------------------------------------------- the radio
  /** An open channel: a narrow band of hiss that breathes, shut until somebody calls. */
  private buildRadio(ctx: AudioContext, out: AudioNode): void {
    const s = ctx.createBufferSource();
    s.buffer = getNoiseBuffer(ctx);
    s.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 700;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const hiss = this.hiss = ctx.createGain();
    hiss.gain.value = 0;
    s.connect(hp).connect(lp).connect(hiss).connect(out);
    s.start();
  }
  /** A line comes up. Over the radio the channel opens for it; face to face it only gets one quiet note. */
  speak(line: Line, seconds: number): void {
    this.hush();
    if (!this.ctx || !this.ui) return;
    const t = this.ctx.currentTime;
    if (line.near) {
      this.tone(this.ui, t, 0.3, 0.07, 'sine', 587, 587, 0.02);
      return;
    }
    this.key(t);
    // Your own set doesn't hiss at you while you hold the key.
    if (line.who !== 'you') {
      this.hiss?.gain.setTargetAtTime(HISS, t + 0.03, 0.03);
      // One beep: a clear note is heard through rain that covers any click.
      this.tone(this.ui, t + 0.04, 0.09, 0.15, 'sine', 1320, 1320, 0.008);
    }
    this.onAir = seconds * 0.8;
  }
  /** Nobody is on the air any more, at once and without a sound. */
  hush(): void {
    this.onAir = 0;
    if (this.ctx) this.hiss?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
  }
  /** The key is let go: the channel shuts with a short burst. */
  private over(): void {
    this.hush();
    if (!this.ctx || !this.ui) return;
    const t = this.ctx.currentTime;
    this.noise(this.ui, t, 0.12, 0.3, 'bandpass', 1900, 1400);
    this.key(t + 0.1);
  }
  private key(at: number): void {
    if (this.ui) this.noise(this.ui, at, 0.035, 0.42, 'bandpass', 2300, 1500, 0.002);
  }
  /** Somebody comes aboard: boots on the deck. */
  aboard(): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime;
    for (const [at, level] of [[0, 0.2], [0.17, 0.13]]) {
      this.tone(this.world, t + at, 0.14, level, 'sine', 120, 62);
      this.noise(this.world, t + at, 0.07, level * 0.4, 'lowpass', 900, 300, 0.003);
    }
  }

  // ---------------------------------------------------------------- one-shots
  private noise(out: AudioNode, at: number, dur: number, level: number, type: BiquadFilterType, from: number, to: number, attack = 0.004, q = 0.7): void {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = getNoiseBuffer(ctx);
    s.loop = true;
    s.loopStart = 0;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    s.connect(f).connect(g).connect(out);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.05);
    s.onended = () => g.disconnect();
  }
  private tone(out: AudioNode, at: number, dur: number, level: number, type: OscillatorType, from: number, to = from, attack = 0.004): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(out);
    o.start(at);
    o.stop(at + dur + 0.05);
    o.onended = () => g.disconnect();
  }
  /** The hull comes down: a thump, then water. */
  slam(speed: number): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, k = Math.min(1, speed / 8);
    this.tone(this.world, t, 0.32, 0.42 * k, 'sine', 96, 38);
    this.noise(this.world, t, 0.7 + k * 0.7, 0.3 * k, 'lowpass', 3200, 420, 0.01);
  }
  crunch(speed: number): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, k = Math.min(1, 0.25 + speed / 9);
    this.noise(this.world, t, 0.4, 0.5 * k, 'bandpass', 900, 220, 0.002, 1.1);
    this.tone(this.world, t, 0.24, 0.4 * k, 'square', 120, 52);
    this.noise(this.world, t + 0.09, 0.3, 0.22 * k, 'highpass', 2400, 1400, 0.002);
  }
  splash(level: number): void {
    if (this.ctx && this.world) this.noise(this.world, this.ctx.currentTime, 0.9, 0.2 * level, 'bandpass', 1900, 500, 0.02);
  }
  flare(): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime;
    this.noise(this.world, t, 1.5, 0.12, 'bandpass', 500, 3800, 0.06, 1.6);
    this.tone(this.world, t + 1.5, 0.35, 0.18, 'triangle', 190, 70);
  }
  thunder(distance: number): void {
    this.weather?.thunder(distance);
  }
  private bell(level: number): void {
    if (!this.ctx || !this.world || level < 0.004) return;
    const t = this.ctx.currentTime;
    for (const [ratio, l, d] of [[1, 1, 2.6], [2.42, 0.5, 1.6], [3.9, 0.3, 0.9], [5.6, 0.16, 0.5]]) this.tone(this.world, t, d, level * l, 'sine', 392 * ratio);
  }
  private gull(level: number): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, n = 2 + Math.floor(Math.random() * 4), f = 1150 + Math.random() * 500;
    for (let i = 0; i < n; i++) this.tone(this.world, t + i * 0.21, 0.19, level * (1 - i * 0.12), 'triangle', f * (1.24 - i * 0.03), f * 0.74, 0.03);
  }
  private horn(distance: number, pan: number): void {
    if (!this.ctx || !this.world) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const level = 0.12 / (1 + distance / 260);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(220, 900 - distance);
    lp.connect(p).connect(this.world);
    for (const [hz, l] of [[92, 1], [138, 0.6], [184, 0.4]]) this.tone(lp, t, 2.6, level * l, 'sawtooth', hz, hz * 0.985, 0.25);
    setTimeout(() => p.disconnect(), 3500);
  }
  /** Someone is safe aboard, or something is done. */
  chime(kind: 'aboard' | 'done' | 'warn' | 'tick' | 'back' | 'checkpoint'): void {
    if (!this.ctx || !this.ui) return;
    const t = this.ctx.currentTime;
    const notes = { aboard: [587, 880], done: [587, 740, 880, 1175], warn: [330, 311, 330, 311], tick: [1180], back: [740], checkpoint: [440, 587] }[kind];
    const step = kind === 'warn' ? 0.16 : 0.11;
    notes.forEach((hz, i) => {
      const long = kind === 'tick' || kind === 'back' ? 0.06 : 0.7;
      this.tone(this.ui!, t + i * step, long, kind === 'tick' || kind === 'back' ? 0.05 : 0.13, kind === 'warn' ? 'square' : 'triangle', hz);
      if (long > 0.1 && kind !== 'warn') this.tone(this.ui!, t + i * step, long * 1.5, 0.035, 'sine', hz * 2);
    });
  }

  dispose(): void {
    this.weather?.dispose();
    this.music.dispose();
    this.ctx = null;
  }
}
