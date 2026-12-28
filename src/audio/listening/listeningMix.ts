/**
 * A mix that listens (`src/audio/listening/listeningMix.ts`): give it every sound of a place with how loud it really is and how much it matters.
 * It weighs them (`LoudnessWindow`), plays those worth a voice through a `SoundSpace`, and says where what one ought to
 * notice comes from. Sounds without a voice cost no node, only their place in the list.
 */
import { locate, type PlacedSound, type SoundSpace } from '../soundSpace';
import { FadeRing } from './fade';
import { HEARING, LoudnessWindow, NOTICE, type Outlet, type Weighed } from './window';

export interface HeardOptions {
  buffer: AudioBuffer;
  x: number;
  /** Left out: at the ear's height. */
  y?: number;
  z: number;
  /** How loud it is `near` metres off, dB as a meter shows it: 40 a quiet room, 60 talk, 75 a car going by, 95 a siren, 130 and more a blast. */
  loud: number;
  /** Default 3, and 90 times as far it is not heard at all, or at `far`. */
  near?: number;
  far?: number;
  /** 0 the world's (default), 0.5 good to know, from 0.6 on something to notice: others make room. 1: one must hear this. */
  matters?: number;
  /** It goes on until it is stopped. */
  loop?: boolean;
  rate?: number;
  /** How much walls dull it, 0 … 1. Default 1. */
  muffle?: number;
  /** For the ring on the screen, in a word: "glass", "a car". */
  about?: string;
}

/** A sound in the mix. Move it, change how much it matters, stop it. */
export class HeardSound implements Weighed {
  x: number; y: number; z: number;
  loud: number;
  matters: number;
  rate: number;
  readonly near: number;
  readonly far: number;
  readonly loop: boolean;
  readonly about: string;
  /** False once it is over. */
  live = true;
  /** dB at the ear, before the mix. */ level = -Infinity;
  /** Seconds it has gone on. */ old = 0;
  /** dB below full as it is heard; -Infinity: it isn't. */ out = -Infinity;
  /** @internal */ voice: PlacedSound | null = null;
  /** @internal */ source: AudioBufferSourceNode | null = null;
  /** @internal */ share = 1;
  /** @internal */ until = Infinity;
  /** @internal */ from = 0;
  /** @internal */ score = 0;
  /** @internal */ faded = 0;

  /** @internal */
  constructor(/** @internal */ readonly o: HeardOptions) {
    ({ x: this.x, z: this.z, loud: this.loud } = o);
    this.y = o.y ?? NaN;
    this.matters = o.matters ?? 0;
    this.rate = o.rate ?? 1;
    this.near = o.near ?? 3;
    this.far = o.far ?? this.near * 90;
    this.loop = o.loop ?? false;
    this.about = o.about ?? '';
  }
  stop(): void { this.live = false; }
}

/** Something to notice, as one would point at it. */
export interface SoundSign {
  /** Radians from straight ahead, to the right. */
  angle: number;
  /** 0 to 1: how loud it is heard. */
  strength: number;
  matters: number;
  about: string;
  /** Metres off. */
  far: number;
}

export interface ListeningMixOptions {
  /** Sounds playing at once (default 24, on a phone 14). The space needs as many voices, and loops. */
  voices?: number;
  outlet?: Outlet;
  /** Seconds between two weighings. Default 0.04. */
  every?: number;
}

/** What is at the top is played this loud, as the mean of its loudest tenth of a second: room is left for what comes on top. */
const FULL = 0.28;
const strengths = new WeakMap<AudioBuffer, number>();
/** How loud a buffer is by itself: its loudest tenth of a second. So it doesn't matter how loud a file was made. */
function strengthOf(b: AudioBuffer): number {
  let most = strengths.get(b);
  if (most === undefined) {
    const x = b.getChannelData(0), n = Math.max(1, Math.round(b.sampleRate / 10));
    let sum = 0;
    most = 0;
    for (let i = 0; i < x.length; i += 2) { sum += x[i] * x[i]; if (i >= n) sum -= x[i - (n - (n % 2))] ** 2; most = Math.max(most, sum); }
    strengths.set(b, (most = Math.max(1e-3, Math.sqrt((most * 2) / Math.min(n, x.length)))));
  }
  return most;
}
const fades = new WeakMap<AudioBuffer, Float32Array>();
/** How far a buffer is under its loudest `at` seconds in, dB, 0 or less: a blast that has died away holds nothing down any more. */
function fadedTo(b: AudioBuffer, at: number): number {
  let f = fades.get(b);
  if (!f) {
    const x = b.getChannelData(0), n = Math.max(1, Math.round(b.sampleRate / 10)), top = strengthOf(b);
    f = Float32Array.from({ length: Math.ceil(x.length / n) }, (_, k) => {
      let sum = 0;
      for (let i = k * n; i < Math.min(x.length, k * n + n); i += 2) sum += x[i] * x[i];
      return Math.max(-60, Math.min(0, 20 * Math.log10(Math.sqrt((sum * 2) / n) / top + 1e-6)));
    });
    // Until its loudest it counts as that.
    const peak = f.indexOf(Math.max(...f));
    f.fill(0, 0, peak + 1);
    fades.set(b, f);
  }
  return f[Math.min(f.length - 1, Math.max(0, Math.floor(at * 10)))];
}
/** Without listening: what is full, dB. */
const PLAIN = 84;
/** Speed of sound, m/s; and the least time before a blast in which the rest steps back. */
const SOUND = 343, BEFORE = 0.07, BLAST = 105;

export class ListeningMix {
  readonly sounds: HeardSound[] = [];
  readonly window: LoudnessWindow;
  voices: number;
  /** All of it, 0 to 1 and more. */
  volume = 1;
  /** False: no window, no making room. Each as loud as its distance says and the loudest first, as a plain game has it. */
  listens = true;
  /** Called when something loud reaches the ear: `dB` there and when, in the context's time. `Ears.hit` takes it. */
  onLoud: ((level: number, at: number) => void) | null = null;
  private kind: Outlet;
  private readonly heard = { gain: 1, pan: 0, cutoff: 18000 };
  private readonly every: number;
  private wait = 0;
  private readonly signsNow: SoundSign[] = [];
  private readonly rank: HeardSound[] = [];
  private readonly rings = new FadeRing();

  constructor(readonly space: SoundSpace, options: ListeningMixOptions = {}) {
    this.kind = options.outlet ?? 'speakers';
    this.window = new LoudnessWindow(HEARING[this.kind]);
    this.voices = options.voices ?? 24;
    this.every = options.every ?? 0.04;
  }

  get outlet(): Outlet { return this.kind; }
  set outlet(o: Outlet) { this.kind = o; this.window.range = HEARING[o]; }

  /** Voices in use. */
  get playing(): number { return this.sounds.reduce((n, s) => n + (s.voice ? 1 : 0), 0); }

  /**
   * Add a sound that goes on, or play one once. One that is played once comes later the farther off it is, as sound does;
   * `atOnce` leaves that out. Before a blast the rest steps back.
   */
  add(o: HeardOptions, atOnce = false): HeardSound {
    const s = new HeardSound(o), now = this.space.context.currentTime;
    this.sounds.push(s);
    if (s.loop) return s;
    const { ear } = this.space, d = Math.hypot(s.x - ear.x, s.z - ear.z), level = this.weigh(s), blast = level >= BLAST;
    s.from = now + Math.max(atOnce ? 0 : d / SOUND, blast ? BEFORE : 0);
    s.until = s.from + o.buffer.duration / s.rate;
    if (blast) {
      this.window.brace(level, s.from - now);
      this.onLoud?.(level, s.from);
    }
    // Not at the next weighing: now.
    this.wait = 0;
    return s;
  }

  /** How loud it is at the ear, dB. */
  private weigh(s: HeardSound): number {
    locate(this.space.facing, s.x, s.y, s.z, s.near, s.far, this.heard);
    s.share = this.heard.gain;
    return s.share > 1e-5 ? s.loud + 20 * Math.log10(s.share) - 8 * (s.voice?.wall ?? 0) * (s.o.muffle ?? 1) : -Infinity;
  }

  /** Once a frame, after the ear is written and before `space.frame`. */
  step(dt: number): void {
    this.rings.step(dt);
    this.wait -= dt;
    if (this.wait > 0) return;
    const past = this.every - this.wait, { sounds, window, rank } = this, now = this.space.context.currentTime;
    this.wait = this.every;
    rank.length = 0;
    for (let i = sounds.length - 1; i >= 0; i--) {
      const s = sounds[i];
      if (!s.live || now > s.until) { this.silence(s, 0.12); s.live = false; sounds.splice(i, 1); continue; }
      const was = s.level;
      s.faded = s.loop || !this.listens ? 0 : fadedTo(s.o.buffer, (now - s.from) * s.rate);
      s.level = this.weigh(s) + s.faded;
      // What gets louder or quieter by itself is heard anew.
      s.old = Math.abs(s.level - was) > 24 * past ? 0 : s.old + past;
      if (s.level > -Infinity && now >= s.from - 0.05) rank.push(s); else if (s.voice) this.silence(s, 0.2);
    }
    if (this.listens) window.step(past, rank);
    else for (const s of rank) s.out = s.level - PLAIN;
    // Those one hears best have the voices, what matters first; who has one keeps it against an equal.
    let n = 0;
    for (const s of rank) { s.score = s.out + (this.listens && s.matters >= NOTICE ? 40 : 0) + (s.voice ? 3 : 0); if (s.out > -70) rank[n++] = s; else this.silence(s, 0.3); }
    rank.length = n;
    rank.sort(louder);
    for (let i = rank.length - 1; i >= this.voices; i--) this.silence(rank[i], 0.15);
    for (let i = 0; i < Math.min(this.voices, rank.length); i++) this.sound(rank[i], now);
  }

  private sound(s: HeardSound, now: number): void {
    // The space makes it fainter with distance once more: only what the mix wants on top of that.
    // (It dies away by itself; as the ear opens again, its tail is brought up a little.)
    const gain = Math.min(24, (FULL * this.volume * 10 ** (Math.min(6, s.out - s.faded) / 20)) / (Math.max(1e-4, s.share) * strengthOf(s.o.buffer)));
    if (s.voice?.live) { s.voice.gain = gain; s.voice.move(s.x, s.y, s.z); if (s.source && s.source.playbackRate.value !== s.rate) s.source.playbackRate.setTargetAtTime(s.rate, now, 0.05); return; }
    if (!s.loop && s.source) return; // It was heard and lost its voice: it doesn't begin again.
    if (gain * s.share < 0.013 && s.out < -45) return;
    const { space } = this, voice = space.place({ x: s.x, y: s.y, z: s.z, gain, near: s.near, far: s.far, loop: s.loop, muffle: s.o.muffle, rank: 1e3 });
    if (!voice) return;
    const source = space.context.createBufferSource();
    source.buffer = s.o.buffer;
    source.playbackRate.value = s.rate;
    source.loop = s.loop;
    source.connect(voice.input);
    source.onended = () => source.disconnect();
    // Two of a kind don't go in step.
    if (s.loop) source.start(now, (Math.abs(s.x * 0.73 + s.z * 0.31) * 0.9) % s.o.buffer.duration);
    else { source.start(Math.max(now, s.from), Math.max(0, now - s.from) * s.rate); voice.keep(s.until); }
    s.voice = voice;
    s.source = source;
  }

  private silence(s: HeardSound, fade: number): void {
    const { voice, source } = s;
    if (!voice) return;
    s.voice = null;
    if (s.loop) s.source = null;
    if (!voice.live) { if (s.loop) source?.stop(); return; }
    voice.release(fade);
    source?.stop(this.space.context.currentTime + fade + 0.05);
  }

  /**
   * What there is to notice now, the most important first: for a ring on the screen (`SoundRing`). It lingers for half a second,
   * so that a click can be seen. The list is the mix's own and written over.
   */
  signs(least = 0.3): readonly SoundSign[] {
    const { facing: e } = this.space, list = this.signsNow;
    list.length = 0;
    for (const s of this.sounds) {
      const heard = s.voice?.live && s.out > -Infinity ? Math.min(1, Math.max(0.12, 1 + s.out / (HEARING[this.kind].deep * HEARING[this.kind].keep))) : 0;
      if (s.matters < least && s.level < BLAST) continue;
      this.rings.see(s, heard, s.loop && s.old > 12 && s.matters < NOTICE ? 0.4 : 1);
    }
    for (const [s, strength] of this.rings.all) {
      const x = s.x - e.x, z = s.z - e.z;
      list.push({ angle: Math.atan2(-x * e.dirZ + z * e.dirX, x * e.dirX + z * e.dirZ), strength, matters: s.level >= BLAST ? 1 : s.matters, about: s.about, far: Math.hypot(x, z) });
    }
    return list.sort((a, b) => b.matters * b.strength - a.matters * a.strength);
  }

  dispose(): void {
    for (const s of this.sounds) { this.silence(s, 0.05); s.live = false; }
    this.sounds.length = 0;
  }
}
const louder = (a: HeardSound, b: HeardSound): number => b.score - a.score;
