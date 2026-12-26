/**
 * Recorded sounds. A game's clips travel in one file (`SoundPack`: 'FSP1', a JSON index, then the encoded clips) and
 * are decoded when first wanted; `SoundKit` plays them in the world through a `SoundSpace`: louder, brighter and to the
 * side of the listener they are on, a limited number at once, loops that follow what makes them and fade when it stops.
 *
 * Every call says whether it could play. While a pack is loading, or couldn't be, a game falls back to its synth.
 */
import { coarse, FAINT, locate, SoundSpace, type Ear, type PlacedSound, type PlaceOptions, type SoundSpaceOptions } from './soundSpace';
import type { WideSound } from './wideSound';

export interface SoundClip {
  /** The encoded clip (mp3, or anything the browser decodes). */
  data: Uint8Array;
  /** A seamless loop's length, s: it is stored with a little more of itself at both ends (codecs pad and smear). */
  loop: number;
}

const MAGIC = 'FSP1';

/** Read a pack: each sound's name and its takes. Throws on anything that isn't one. */
export function parseSoundPack(file: ArrayBuffer): Map<string, SoundClip[]> {
  const bytes = new Uint8Array(file);
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) throw new Error('Not a sound pack');
  const headLen = new DataView(file).getUint32(4, true);
  if (8 + headLen > bytes.length) throw new Error('Sound pack is cut short');
  const index = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + headLen))) as Record<string, number[][]>;
  const body = 8 + headLen;
  const out = new Map<string, SoundClip[]>();
  for (const [name, takes] of Object.entries(index)) {
    out.set(name, takes.map(([at, length, loop]) => {
      if (body + at + length > bytes.length) throw new Error('Sound pack is cut short');
      return { data: bytes.subarray(body + at, body + at + length), loop: loop ?? 0 };
    }));
  }
  return out;
}

export interface SoundSpec {
  /** Level, 1 as recorded. */
  gain?: number;
  /** Heard in full within this, m, and not at all past `far`. Defaults 8 and 90. */
  near?: number;
  far?: number;
  /** Random change of speed (and pitch) either way, 0 … 0.5. Default 0.05. */
  vary?: number;
  /** Most of this sound at once. Default 4. */
  max?: number;
  /** Least time between two of it, s. */
  every?: number;
  /** How much walls dull it, 0 … 1. Default 1. */
  muffle?: number;
  /** Heard to its end from where it began, however the listener moves on: a recording that already passes by. */
  fixed?: boolean;
  /** Its weight when there are too many sounds: the least heard goes. Default 1. */
  rank?: number;
}

export interface PlayOptions {
  /** Where. Left out: at the listener, in the middle. */
  x?: number;
  z?: number;
  /** Height. Left out: the listener's own. */
  y?: number;
  /** How fast it moves, m/s. Given, its pitch shifts as it passes. */
  vx?: number;
  vz?: number;
  /** How much walls dull it, in place of its spec's. */
  muffle?: number;
  gain?: number;
  /** Speed and pitch, 1 as recorded. */
  rate?: number;
  /** Start after this long, s. */
  delay?: number;
  /** Which take; any when left out. */
  take?: number;
}

interface Shot {
  name: string;
  source: AudioBufferSourceNode;
  sound: PlacedSound;
  until: number;
}

interface Loop {
  id: string;
  name: string;
  clip: SoundClip;
  buffer: AudioBuffer;
  /** Null while it has no voice: too faint, or another has it. It then keeps its place in the clip. */
  source: AudioBufferSourceNode | null;
  sound: PlacedSound | null;
  /** Seconds into the clip. */
  at: number;
  rate: number;
  /** When it was last asked for, last loud enough to be heard, and when it may ask for a voice again. */
  asked: number;
  audible: number;
  retry: number;
}

/** Two voices of one clip, half a loop apart, that together fill a side. */
interface Wide {
  id: string;
  sound: WideSound;
  parts: { source: AudioBufferSourceNode; gain: GainNode; pan: StereoPannerNode | null }[];
  gain: number;
  rate: number;
  asked: number;
  next: number;
  sentGain: number;
  sentRate: number;
  sentPans: [number, number];
}

export interface Heard {
  gain: number;
  /** −1 left … 1 right. */
  pan: number;
  /** Lowpass, Hz. */
  cutoff: number;
}

const EAR: Ear = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 };
/** What the listener at (`ex`, `ez`) looking along (`dx`, `dz`) hears of something at (`x`, `z`). */
export function hear(ex: number, ez: number, dx: number, dz: number, x: number, z: number, near: number, far: number, out: Heard): Heard {
  EAR.x = ex;
  EAR.z = ez;
  EAR.dirX = dx;
  EAR.dirZ = dz;
  return locate(EAR, x, NaN, z, near, far, out);
}

/** A loop not asked for again within this fades out, s. */
const LOOP_HOLD = 0.25;
/** A loop that lost its voice asks for another after this, s; one that got none, after a tenth. */
const LOST = 0.5;
const REFUSED = 0.1;
const PLAIN: PlayOptions = {};
const DEFAULTS: SoundSpec = {};

export class SoundKit {
  /**
   * The listener. `frame` writes where it is and which way it looks; a game that wants more of it (its height and
   * speed, a facing that eases) writes into this itself and calls `step`.
   */
  readonly ear: Ear = { x: 0, y: 0, z: 0, dirX: 0, dirZ: 1, vx: 0, vz: 0, ease: 0, behind: 0 };
  /** Where its sounds play, once there is a context. */
  space: SoundSpace | null = null;
  private readonly packs = new Map<string, SoundClip[]>();
  private readonly decoded = new Map<SoundClip, AudioBuffer | null>();
  private readonly shots: Shot[] = [];
  private readonly loops: Loop[] = [];
  private readonly loopOf = new Map<string, Loop>();
  private readonly wides: Wide[] = [];
  private readonly lastAt = new Map<string, number>();
  private readonly asked: PlaceOptions = { x: undefined, y: undefined, z: undefined, vx: undefined, vz: undefined, gain: 1, near: 8, far: 90, muffle: 1, rank: 1, fixed: false, loop: false };
  private ctx: BaseAudioContext | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private clock = 0;
  private flat = false;

  /** `options`: how many voices there are, what muffles, the echo (`SoundSpaceOptions`). Kept, not copied: see there. */
  constructor(private readonly specs: Readonly<Record<string, SoundSpec>> = {}, private readonly random: () => number = Math.random, readonly options: SoundSpaceOptions = {}) {}

  /** Only louder, quieter, left and right: no walls, echo, pitch shift, or sounds from a whole side. Changes what plays at once. */
  get plain(): boolean {
    return this.flat;
  }
  set plain(on: boolean) {
    this.flat = on;
    if (this.space) this.space.plain = on;
    for (const w of this.wides) w.next = 0;
  }

  /** Fetch a pack and add its sounds. False if it couldn't be had (the game goes on without). */
  async load(url: string, get: (url: string) => Promise<Response> = (u) => fetch(u)): Promise<boolean> {
    try {
      const r = await get(url);
      if (!r.ok) return false;
      this.add(parseSoundPack(await r.arrayBuffer()));
      return true;
    } catch {
      return false;
    }
  }

  add(sounds: Map<string, SoundClip[]>): void {
    for (const [name, clips] of sounds) this.packs.set(name, clips);
  }

  has(name: string): boolean {
    return this.packs.has(name);
  }

  /** Decode these now, so their first play isn't missed. */
  async prepare(names: readonly string[]): Promise<void> {
    for (const n of names) for (const c of this.packs.get(n) ?? []) await this.decode(c);
  }

  /** Once a frame: where to play (null while sound is off), and the listener. */
  frame(ctx: BaseAudioContext | null, dest: AudioNode | null, x: number, z: number, dirX: number, dirZ: number): void {
    const { ear } = this;
    ear.x = x;
    ear.z = z;
    ear.dirX = dirX;
    ear.dirZ = dirZ;
    this.step(ctx, dest, ctx && ctx === this.ctx ? ctx.currentTime - this.clock : 0);
  }

  /** The same for a game that wrote `ear` itself. `dt`: seconds since the last. */
  step(ctx: BaseAudioContext | null, dest: AudioNode | null, dt: number): void {
    if (!ctx || !dest) {
      this.silence();
      return;
    }
    if (ctx !== this.ctx) this.open(ctx, dest);
    this.space!.frame(dt);
    const now = ctx.currentTime, past = now - this.clock;
    this.clock = now;
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      if (s.sound.live && now < s.until) continue;
      if (now < s.until) this.stop(s.source, 0.05);
      else s.source.disconnect();
      this.shots.splice(i, 1);
    }
    for (let i = this.loops.length - 1; i >= 0; i--) {
      const l = this.loops[i];
      l.at += past * l.rate;
      if (l.sound && !l.sound.live) {
        // Louder ones took its voice.
        this.rest(l, 0);
        l.retry = now + LOST;
      } else if (l.sound && now - l.audible > LOOP_HOLD) this.rest(l, 0.3);
      if (l.sound || now - l.asked <= LOOP_HOLD) continue;
      this.loops.splice(i, 1);
      this.loopOf.delete(l.id);
    }
    for (let i = this.wides.length - 1; i >= 0; i--) {
      const w = this.wides[i];
      if (now - w.asked > LOOP_HOLD) {
        this.endWide(w, 0.6);
        this.wides.splice(i, 1);
      } else if (now >= w.next) this.spread(w, now, false);
    }
  }

  private open(ctx: BaseAudioContext, dest: AudioNode): void {
    this.close();
    this.decoded.clear();
    this.lastAt.clear();
    this.ctx = ctx;
    this.clock = ctx.currentTime;
    // Many at once (a pile-up under a siren) are held down together rather than clipping.
    const limiter = (this.limiter = ctx.createDynamicsCompressor());
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.18;
    limiter.connect(dest);
    this.space = new SoundSpace(ctx, limiter, this.options, this.ear);
    this.space.plain = this.flat;
  }

  private close(): void {
    this.silence();
    this.space?.dispose();
    this.space = null;
    this.limiter?.disconnect();
    this.limiter = null;
    this.ctx = null;
  }

  /** What to ask the space for. One object, filled again each time. */
  private ask(o: PlayOptions, spec: SoundSpec, gain: number, loop: boolean): PlaceOptions {
    const a = this.asked;
    a.x = o.x;
    a.y = o.y;
    a.z = o.z;
    a.vx = o.vx;
    a.vz = o.vz;
    a.gain = gain;
    a.near = spec.near ?? 8;
    a.far = spec.far ?? 90;
    a.muffle = o.muffle ?? spec.muffle ?? 1;
    a.rank = spec.rank ?? 1;
    a.fixed = !loop && spec.fixed === true;
    a.loop = loop;
    return a;
  }

  /** Play `name` once. True if it will be heard, or is rightly out of earshot; false if there is nothing to play yet. */
  play(name: string, o: PlayOptions = PLAIN): boolean {
    const ctx = this.ctx, takes = this.packs.get(name);
    if (!ctx || !this.space || !takes || takes.length === 0) return false;
    const spec = this.specs[name] ?? DEFAULTS;
    const clip = takes[o.take !== undefined ? o.take % takes.length : Math.floor(this.random() * takes.length) % takes.length];
    const buffer = this.decoded.get(clip);
    if (!buffer) {
      void this.decode(clip);
      return false;
    }
    const now = ctx.currentTime;
    if (spec.every && now - (this.lastAt.get(name) ?? -Infinity) < spec.every) return true;
    let same = 0;
    for (let i = 0; i < this.shots.length; i++) if (this.shots[i].name === name) same++;
    if (same >= (spec.max ?? 4)) return true;
    const sound = this.space.place(this.ask(o, spec, (o.gain ?? 1) * (spec.gain ?? 1) * evened(buffer, o), false));
    if (!sound) return true;
    this.lastAt.set(name, now);
    const rate = (o.rate ?? 1) * (1 + (this.random() * 2 - 1) * (spec.vary ?? 0.05)), start = now + (o.delay ?? 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(sound.input);
    sound.pitch(source.playbackRate, rate);
    const until = start + buffer.duration / rate + 0.05;
    sound.keep(until);
    source.start(start);
    this.shots.push({ name, source, sound, until });
    return true;
  }

  /**
   * Keep loop `id` of sound `name` going: call it every frame that it should sound, and it fades out when you stop.
   * False if there is nothing to play yet. `o` is read, not kept: the same object can serve every call.
   */
  loop(id: string, name: string, o: PlayOptions = PLAIN): boolean {
    const ctx = this.ctx, clip = this.packs.get(name)?.[0];
    if (!ctx || !this.space || !clip) return false;
    const buffer = this.decoded.get(clip);
    if (!buffer) {
      void this.decode(clip);
      return false;
    }
    const spec = this.specs[name] ?? DEFAULTS, now = ctx.currentTime;
    const gain = (o.gain ?? 1) * (spec.gain ?? 1) * evened(buffer, o);
    let l = this.loopOf.get(id);
    if (!l || l.name !== name) {
      if (l) {
        this.rest(l, 0.2);
        this.loops.splice(this.loops.indexOf(l), 1);
      }
      // Not every siren from the top of its sweep.
      l = { id, name, clip, buffer, source: null, sound: null, at: this.random() * (clip.loop || buffer.duration), rate: 1, asked: now, audible: now, retry: 0 };
      this.loops.push(l);
      this.loopOf.set(id, l);
    }
    l.asked = now;
    if (o.rate !== undefined) l.rate = Math.min(4, Math.max(0.25, o.rate));
    const { sound } = l;
    if (sound?.live) {
      sound.gain = gain;
      if (o.x !== undefined && o.z !== undefined) sound.move(o.x, o.y ?? NaN, o.z, o.vx, o.vz);
      sound.pitch(l.source!.playbackRate, l.rate);
      if (sound.level >= FAINT) l.audible = now;
    } else if (!sound && now >= l.retry) this.wake(l, this.ask(o, spec, gain, true), now);
    return true;
  }

  /** Ask for a voice, and go on from where the clip would be. */
  private wake(l: Loop, a: PlaceOptions, now: number): void {
    const sound = this.space!.place(a);
    if (!sound) {
      l.retry = now + REFUSED;
      return;
    }
    const { clip, buffer } = l, long = clip.loop || buffer.duration;
    const source = this.looping(buffer, clip);
    source.connect(sound.input);
    sound.pitch(source.playbackRate, l.rate);
    l.at %= long;
    source.start(now, source.loopStart + l.at);
    l.source = source;
    l.sound = sound;
    l.audible = now;
  }

  private looping(buffer: AudioBuffer, clip: SoundClip): AudioBufferSourceNode {
    const source = this.ctx!.createBufferSource();
    source.buffer = buffer;
    if (clip.loop > 0) {
      source.loopStart = Math.max(0, (buffer.duration - clip.loop) / 2);
      source.loopEnd = source.loopStart + clip.loop;
    }
    source.loop = true;
    return source;
  }

  /** Let its voice go, but not its place in the clip. */
  private rest(l: Loop, fade: number): void {
    if (!l.sound) return;
    l.sound.release(fade);
    this.stop(l.source!, fade);
    l.sound = l.source = null;
  }

  /**
   * Keep loop `id` going from a whole side (a coast, a road), or from all round, as `wide` says; two voices play it,
   * outside the limit. Like `loop` otherwise.
   */
  wide(id: string, name: string, wide: WideSound, o: Pick<PlayOptions, 'gain' | 'rate'> = PLAIN): boolean {
    const ctx = this.ctx, clip = this.packs.get(name)?.[0];
    if (!ctx || !this.space || !clip) return false;
    const buffer = this.decoded.get(clip);
    if (!buffer) {
      void this.decode(clip);
      return false;
    }
    const gain = wide.level * (o.gain ?? 1) * (this.specs[name]?.gain ?? 1), now = ctx.currentTime;
    let w: Wide | undefined;
    for (let i = 0; i < this.wides.length; i++) if (this.wides[i].id === id) w = this.wides[i];
    if (!w) {
      if (gain < FAINT) return true;
      w = { id, sound: wide, parts: [], gain, rate: o.rate ?? 1, asked: now, next: 0, sentGain: 0, sentRate: 0, sentPans: [0, 0] };
      const long = clip.loop || buffer.duration, from = this.random() * long;
      for (let i = 0; i < 2; i++) {
        const source = this.looping(buffer, clip), level = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
        coarse(level.gain);
        level.gain.value = 0;
        source.connect(level);
        if (pan) {
          coarse(pan.pan);
          level.connect(pan).connect(this.limiter!);
        } else level.connect(this.limiter!);
        source.start(now, source.loopStart + ((from + (i * long) / 2) % long));
        w.parts.push({ source, gain: level, pan });
      }
      this.wides.push(w);
      this.spread(w, now, true);
    }
    w.gain = gain;
    w.rate = o.rate ?? 1;
    if (gain >= FAINT) w.asked = now;
    return true;
  }

  /** The two voices to the side it is on, and as far apart as it is wide. */
  private spread(w: Wide, now: number, first: boolean): void {
    w.next = now + 0.1;
    const { facing } = this.space!, side = this.flat ? 0 : w.sound.side;
    const across = -w.sound.dirX * facing.dirZ + w.sound.dirZ * facing.dirX;
    const middle = 0.65 * across * side, apart = this.flat ? 0 : 0.2 + 0.5 * (1 - side * Math.abs(across));
    // Each half the power: together as loud as one voice in the middle.
    const gain = w.gain * Math.SQRT1_2, rate = Math.min(4, Math.max(0.25, w.rate));
    const louder = Math.abs(gain - w.sentGain) > Math.max(0.001, 0.023 * w.sentGain), faster = first || Math.abs(rate - w.sentRate) > 0.002;
    for (let i = 0; i < 2; i++) {
      const p = w.parts[i], pan = Math.min(0.85, Math.max(-0.85, middle + (i ? apart : -apart)));
      if (louder) p.gain.gain.setTargetAtTime(gain, now, 0.2);
      if (faster) p.source.playbackRate.value = rate;
      if (!p.pan || (!first && Math.abs(pan - w.sentPans[i]) <= 0.01)) continue;
      w.sentPans[i] = pan;
      if (first) p.pan.pan.value = pan;
      else p.pan.pan.setTargetAtTime(pan, now, 0.12);
    }
    if (louder) w.sentGain = gain;
    if (faster) w.sentRate = rate;
  }

  private endWide(w: Wide, fade: number): void {
    for (const p of w.parts) {
      p.gain.gain.setTargetAtTime(0, this.ctx?.currentTime ?? 0, fade / 5);
      this.stop(p.source, fade, p.pan ?? p.gain);
    }
  }

  /** Stop everything (the pause menu, a new context). */
  silence(): void {
    for (const s of this.shots) {
      s.sound.release(0.03);
      this.stop(s.source, 0.03);
    }
    this.shots.length = 0;
    for (const l of this.loops) this.rest(l, 0.05);
    this.loops.length = 0;
    this.loopOf.clear();
    for (const w of this.wides) this.endWide(w, 0.05);
    this.wides.length = 0;
  }

  dispose(): void {
    this.close();
    this.decoded.clear();
    this.packs.clear();
  }

  /** Stop `source` once its voice has faded, and take it (and `last`, if it has a chain of its own) off the graph. */
  private stop(source: AudioBufferSourceNode, fade: number, last?: AudioNode): void {
    source.onended = () => {
      source.disconnect();
      last?.disconnect();
    };
    source.stop((this.ctx?.currentTime ?? 0) + fade + 0.05);
  }

  private async decode(clip: SoundClip): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || this.decoded.has(clip)) return;
    this.decoded.set(clip, null);
    try {
      // decodeAudioData takes the buffer over: hand it a copy.
      const buffer = await ctx.decodeAudioData(clip.data.slice().buffer);
      if (this.ctx === ctx) this.decoded.set(clip, buffer);
    } catch {
      // Left null: asked for again it stays silent, and the synth plays.
    }
  }
}

/** A sound at the listener plays 3 dB down, as a panner has one channel in the middle; one in stereo would not be. */
const evened = (buffer: AudioBuffer, o: PlayOptions): number => (o.x === undefined && buffer.numberOfChannels > 1 ? Math.SQRT2 : 1);

/** A steady recording of an engine firing `hz` times a second. */
export interface EngineLayer {
  name: string;
  hz: number;
}

/** How much of each layer an engine firing at `hz` is made of (equal power between the two it lies between). */
export function engineMix(layers: readonly EngineLayer[], hz: number, out: number[] = []): number[] {
  out.length = layers.length;
  out.fill(0);
  const last = layers.length - 1;
  if (hz <= layers[0].hz) out[0] = 1;
  else if (hz >= layers[last].hz) out[last] = 1;
  else {
    let i = 0;
    while (hz >= layers[i + 1].hz) i++;
    const t = Math.log(hz / layers[i].hz) / Math.log(layers[i + 1].hz / layers[i].hz);
    out[i] = Math.cos((t * Math.PI) / 2);
    out[i + 1] = Math.sin((t * Math.PI) / 2);
  }
  return out;
}

const MIX: number[] = [];
const LAYER: PlayOptions = { gain: 1, rate: 1 };
/** The loop names of each engine's layers, so that no frame puts them together again. */
const LAYER_IDS = new Map<string, string[]>();

/** Keep an engine running on `kit` as loops of its `layers`, each brought to `hz`. `load` 0 … 1: foot off … flat out. */
export function playEngine(kit: SoundKit, id: string, layers: readonly EngineLayer[], hz: number, load: number, gain = 1): void {
  engineMix(layers, hz, MIX);
  let ids = LAYER_IDS.get(id);
  if (!ids || ids.length < layers.length) LAYER_IDS.set(id, (ids = layers.map((_, i) => id + i)));
  for (let i = 0; i < layers.length; i++) {
    LAYER.gain = MIX[i] * gain * (0.45 + 0.55 * load);
    LAYER.rate = hz / layers[i].hz;
    if (LAYER.gain > 0.01) kit.loop(ids[i], layers[i].name, LAYER);
  }
}
