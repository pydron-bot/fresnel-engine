/**
 * Everything you hear, synthesized: the score, the weather, the sea, two outboards, the radio, gulls, a bell buoy,
 * the foghorn, the Nordlys. Nobody has a voice: lines are read, and the radio only tells you that somebody is on it.
 * What happens somewhere is heard from there, through the engine's `SoundSpace`: how loud is worked out here, which
 * side is worked out there. The score, the radio and your own boat are in the middle. One AudioContext, started by
 * the first tap.
 */
import { getNoiseBuffer, locate, MusicDirector, PlacedSound, SoundSpace, WeatherSound, WideSound, type SoundLaw, type WidePlace } from 'fresnel-engine';
import { BUOYS, heightAt, LENS_Y, LIGHTHOUSE, STACKS, type Spot } from './layout';
import { CUES, type Cue } from './music';
import type { Line } from './script';
import { WIND } from './wind';

/** How loud the open channel hisses, under the sea and the engines. */
const HISS = 0.04;

/** Surf is heard this far off, the Nordlys this far, m. */
const SURF = 130;
const SHIP = 450;
/** In the middle a sound without a place is in both channels, which is as loud as this much of one with a place. */
const BOTH = Math.SQRT2;
/** Only the side comes from the place: every sound here has its own way of getting fainter, and duller, with distance. */
export const sideOnly: SoundLaw = (ear, x, y, z, near, far, out) => {
  locate(ear, x, y, z, near, far, out);
  out.gain = 1;
  out.cutoff = 18000;
  return out;
};
/** How much is left of the surf at this distance, m, and where it breaks: ground that a hull would touch. */
const share = (d: number): number => Math.max(0, 1 - d / SURF) ** 1.6;
const isBeach = (x: number, z: number): number => (heightAt(x, z) > -1 ? 1 : 0);

export interface SoundFrame {
  /** Who listens, and what is ahead of them on the screen. */
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  /** 0 … 1 engine power, and how fast she is going (0 … 1.3). */
  power: number;
  speed: number;
  propWet: boolean;
  sea: number;
  rain: number;
  wind: number;
  /** Distance to the nearest breaking shore, m, the rocks standing in the sea not counted. */
  shore: number;
  /** 0 … 1: how much there is to hear of the gulls, and which of them cries (`pick` 0 … 1). */
  gulls: number;
  crier: (pick: number) => Spot;
  /** The Nordlys. */
  ship: Spot;
  /** 0 … 1: how much is happening. */
  tension: number;
}

/** What the sea does at one rock. */
interface Breaker {
  sound: PlacedSound;
  source: AudioBufferSourceNode;
}

export class GameSound {
  private readonly music = new MusicDirector(CUES, { rng: () => 0.5 });
  private ctx: AudioContext | null = null;
  private world: GainNode | null = null;
  private ui: GainNode | null = null;
  private hiss: GainNode | null = null;
  private weather: WeatherSound | null = null;
  private engines: { osc: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; wash: GainNode; washFilter: BiquadFilterNode } | null = null;
  private space: SoundSpace | null = null;
  /** The sea all round the boat; the wind, mostly from where it blows; the beach, from its side. */
  private readonly around = new WideSound();
  private readonly windward = new WideSound();
  private readonly beach = new WideSound([16, 40, 80], [1, 1, 1], 18);
  private swash: WidePlace | null = null;
  private surf: WidePlace | null = null;
  private readonly breakers: (Breaker | null)[] = STACKS.map(() => null);
  private readonly shares = new Float32Array(STACKS.length);
  private ship: { sound: PlacedSound; osc: OscillatorNode[] } | null = null;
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
    // No walls and no echo at sea. The surf at the Teeth, the Nordlys and a gull or two are all there ever is at once.
    this.space = new SoundSpace(ctx, this.world, { voices: 16, loops: 8, law: sideOnly, echo: 'none' });
    this.space.ear.ease = 0.12;
    this.around.level = this.windward.level = 1;
    this.windward.side = 0.55;
    this.windward.dirX = -WIND.x;
    this.windward.dirZ = -WIND.z;
    this.weather = new WeatherSound(ctx, this.world, 1, this.space.wide(this.windward, BOTH).inputs);
    this.buildEngines(ctx, this.world);
    this.buildSea(this.space);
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

  private buildSea(space: SoundSpace): void {
    const wide = (sound: WideSound, rate: number, type: BiquadFilterType, hz: number, q: number): WidePlace => {
      const place = space.wide(sound, 0);
      place.inputs.forEach((to, i) => this.water(to, rate, type, hz, q, i * 0.5));
      return place;
    };
    this.swash = wide(this.around, 0.5, 'lowpass', 420, 0.3);
    this.surf = wide(this.beach, 0.62, 'bandpass', 520, 0.4);
  }
  /** Water without end: a band of slowed-down noise, from `at` of the way through it. */
  private water(to: AudioNode, rate: number, type: BiquadFilterType, hz: number, q: number, at: number): AudioBufferSourceNode {
    const ctx = this.ctx!, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
    s.buffer = getNoiseBuffer(ctx);
    s.loop = true;
    s.playbackRate.value = rate;
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    s.connect(f).connect(to);
    s.start(0, at * s.buffer.duration);
    s.onended = () => f.disconnect();
    return s;
  }

  /** The sea breaks on every rock near by and along the beach, each from its side; all of it is as loud as the nearest alone would be. */
  private breaking(f: SoundFrame, t: number): void {
    const space = this.space!, { shares } = this;
    let most = share(f.shore), all = most * most;
    this.beach.look(space.ear, isBeach, null, 2);
    this.beach.level = most;
    for (let i = 0; i < STACKS.length; i++) {
      const s = STACKS[i], k = (shares[i] = share(Math.hypot(s.x - f.x, s.z - f.z) - s.r));
      most = Math.max(most, k);
      all += k * k;
    }
    const level = all > 0 ? (0.05 + f.sea * 0.28) * most * BOTH / Math.sqrt(all) : 0;
    this.surf!.gain = level * (0.55 + 0.45 * Math.sin(t * 0.8));
    for (let i = 0; i < STACKS.length; i++) {
      // Not all of them at once.
      const gain = level * shares[i] * (0.55 + 0.45 * Math.sin(t * 0.8 + i * 2.1));
      let b = this.breakers[i];
      if (b && (shares[i] === 0 || !b.sound.live)) {
        b.sound.release(0.5);
        b.source.stop(t + 0.6);
        b = this.breakers[i] = null;
      }
      if (b) b.sound.gain = gain;
      else if (gain > 0.02) {
        const sound = space.place({ x: STACKS[i].x, y: 1, z: STACKS[i].z, gain, loop: true });
        if (sound) this.breakers[i] = { sound, source: this.water(sound.input, 0.62, 'bandpass', 520, 0.4, (i * 0.37) % 1) };
      }
    }
  }

  /** The Nordlys' slow diesel, as she goes by. */
  private sailing(f: SoundFrame, t: number): void {
    const at = f.ship, level = 0.09 * Math.max(0, 1 - Math.hypot(at.x - f.x, at.z - f.z) / SHIP) ** 1.5;
    if (this.ship && (level === 0 || !this.ship.sound.live)) {
      this.ship.sound.release(1);
      for (const o of this.ship.osc) o.stop(t + 1.1);
      this.ship = null;
    }
    if (this.ship) {
      this.ship.sound.gain = level * (0.8 + 0.2 * Math.sin(t * 1.7));
      this.ship.sound.move(at.x, 4, at.z);
    } else if (level > 0.013) {
      const ctx = this.ctx!, sound = this.space!.place({ x: at.x, y: 4, z: at.z, gain: level, loop: true });
      if (!sound) return;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 420;
      lp.connect(sound.input);
      const osc = ([['sawtooth', 43, 0.5], ['sawtooth', 43.6, 0.4], ['triangle', 86.3, 0.5]] as const).map(([type, hz, k]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = type;
        o.frequency.value = hz;
        g.gain.value = k;
        o.connect(g).connect(lp);
        o.start();
        return o;
      });
      osc[0].onended = () => lp.disconnect();
      this.ship = { sound, osc };
    }
  }

  update(dt: number, f: SoundFrame): void {
    const ctx = this.ctx;
    if (!ctx || !this.space) return;
    const t = ctx.currentTime, { ear } = this.space;
    ear.x = f.x;
    ear.y = f.y;
    ear.z = f.z;
    ear.dirX = f.dirX;
    ear.dirZ = f.dirZ;
    this.space.frame(dt);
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
    this.swash!.gain = (0.05 + f.sea * 0.2) * breath * BOTH;
    this.breaking(f, t);
    this.sailing(f, t);

    this.bellWait -= dt * (0.6 + f.sea);
    if (this.bellWait <= 0) {
      this.bellWait = 1.6 + Math.random() * 3.4;
      this.bell(f);
    }
    this.gullWait -= dt;
    if (this.gullWait <= 0) {
      this.gullWait = 2.5 + Math.random() * 7;
      if (f.gulls > 0.05) this.gull(0.05 * f.gulls, f.crier(Math.random()));
    }
    this.hornWait -= dt;
    if (this.hornWait <= 0) {
      this.hornWait = 22;
      if (f.rain > 0.35) this.horn(f);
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
  /**
   * A line comes up. Over the radio the channel opens for it; face to face it only gets one quiet note. `from`: where
   * whoever calls is waiting for you. Their beep then comes from that side.
   */
  speak(line: Line, seconds: number, from: Spot | null = null): void {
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
      this.tone(this.at(from, 2) ?? this.ui, t + 0.04, 0.09, 0.15, 'sine', 1320, 1320, 0.008);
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
  /** A voice for something that happens at `at`, as loud as it would be in the middle. Null: it has no place, or there is no room. */
  private at(at: Spot | null, y: number, gain = BOTH): PlacedSound | null {
    const sound = at && this.space ? this.space.place({ x: at.x, y, z: at.z, gain }) : null;
    // Whatever is played into it keeps it for longer.
    sound?.keep(this.ctx!.currentTime);
    return sound;
  }
  /** Send `from` to a node, or into a place until `ends`. */
  private send(from: AudioNode, to: AudioNode | PlacedSound, ends: number): void {
    if (to instanceof PlacedSound) to.keep(ends);
    from.connect(to instanceof PlacedSound ? to.input : to);
  }
  private noise(out: AudioNode | PlacedSound, at: number, dur: number, level: number, type: BiquadFilterType, from: number, to: number, attack = 0.004, q = 0.7): void {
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
    s.connect(f).connect(g);
    this.send(g, out, at + dur + 0.05);
    s.start(at, Math.random() * 0.5);
    s.stop(at + dur + 0.05);
    s.onended = () => g.disconnect();
  }
  private tone(out: AudioNode | PlacedSound, at: number, dur: number, level: number, type: OscillatorType, from: number, to = from, attack = 0.004): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(level, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    this.send(g, out, at + dur + 0.05);
    o.start(at);
    o.stop(at + dur + 0.05);
    o.onended = () => g.disconnect();
  }
  /** The hull comes down: a thump, then water. */
  slam(speed: number, at: Spot | null = null): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, k = Math.min(1, speed / 8), out = this.at(at, 1) ?? this.world;
    this.tone(out, t, 0.32, 0.42 * k, 'sine', 96, 38);
    this.noise(out, t, 0.7 + k * 0.7, 0.3 * k, 'lowpass', 3200, 420, 0.01);
  }
  crunch(speed: number, at: Spot | null = null): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, k = Math.min(1, 0.25 + speed / 9), out = this.at(at, 1) ?? this.world;
    this.noise(out, t, 0.4, 0.5 * k, 'bandpass', 900, 220, 0.002, 1.1);
    this.tone(out, t, 0.24, 0.4 * k, 'square', 120, 52);
    this.noise(out, t + 0.09, 0.3, 0.22 * k, 'highpass', 2400, 1400, 0.002);
  }
  splash(level: number, at: Spot): void {
    if (this.ctx && this.world) this.noise(this.at(at, 0) ?? this.world, this.ctx.currentTime, 0.9, 0.2 * level, 'bandpass', 1900, 500, 0.02);
  }
  flare(at: Spot): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, out = this.at(at, 20) ?? this.world;
    this.noise(out, t, 1.5, 0.12, 'bandpass', 500, 3800, 0.06, 1.6);
    this.tone(out, t + 1.5, 0.35, 0.18, 'triangle', 190, 70);
  }
  /** From where it struck. */
  thunder(distance: number, at: Spot): void {
    this.weather?.thunder(distance, undefined, this.at(at, NaN) ?? undefined);
  }
  /** The nearest buoy's. */
  private bell(f: Spot): void {
    if (!this.ctx || !this.world) return;
    let near = 170, at: Spot = BUOYS[0];
    for (const b of BUOYS) {
      const d = Math.hypot(b.x - f.x, b.z - f.z);
      if (d < near) [near, at] = [d, b];
    }
    const level = 0.16 * (1 - near / 170) ** 1.5;
    if (level < 0.004) return;
    const t = this.ctx.currentTime, out = this.at(at, 3) ?? this.world;
    for (const [ratio, l, d] of [[1, 1, 2.6], [2.42, 0.5, 1.6], [3.9, 0.3, 0.9], [5.6, 0.16, 0.5]]) this.tone(out, t, d, level * l, 'sine', 392 * ratio);
  }
  private gull(level: number, at: Spot): void {
    if (!this.ctx || !this.world) return;
    const t = this.ctx.currentTime, n = 2 + Math.floor(Math.random() * 4), f = 1150 + Math.random() * 500, out = this.at(at, 12) ?? this.world;
    for (let i = 0; i < n; i++) this.tone(out, t + i * 0.21, 0.19, level * (1 - i * 0.12), 'triangle', f * (1.24 - i * 0.03), f * 0.74, 0.03);
  }
  /** The lighthouse's. */
  private horn(f: Spot): void {
    const out = this.at(LIGHTHOUSE, LENS_Y, 1);
    if (!this.ctx || !out) return;
    const ctx = this.ctx, t = ctx.currentTime, distance = Math.hypot(LIGHTHOUSE.x - f.x, LIGHTHOUSE.z - f.z);
    const level = 0.12 / (1 + distance / 260);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(220, 900 - distance);
    this.send(lp, out, t + 2.7);
    for (const [hz, l] of [[92, 1], [138, 0.6], [184, 0.4]]) this.tone(lp, t, 2.6, level * l, 'sawtooth', hz, hz * 0.985, 0.25);
    setTimeout(() => lp.disconnect(), 3500);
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
    this.space?.dispose();
    this.space = null;
    this.music.dispose();
    this.ctx = null;
  }
}
