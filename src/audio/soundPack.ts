/**
 * Recorded sounds. A game's clips travel in one file (`SoundPack`: 'FSP1', a JSON index, then the encoded clips) and
 * are decoded when first wanted; `SoundKit` plays them in the world: louder, brighter and to the side of the listener
 * they are on, a limited number at once, loops that follow what makes them and fade when it stops.
 *
 * Every call says whether it could play. While a pack is loading, or couldn't be, a game falls back to its synth.
 */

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
}

export interface PlayOptions {
  x?: number;
  z?: number;
  gain?: number;
  /** Speed and pitch, 1 as recorded. */
  rate?: number;
  /** Start after this long, s. */
  delay?: number;
  /** Which take; any when left out. */
  take?: number;
}

interface Voice {
  name: string;
  source: AudioBufferSourceNode;
  gain: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode | null;
  until: number;
  level: number;
}

interface LoopVoice extends Voice {
  touched: number;
}

export interface Heard {
  gain: number;
  /** −1 left … 1 right. */
  pan: number;
  /** Lowpass, Hz. */
  cutoff: number;
}

/** What the listener at (`ex`, `ez`) looking along (`dx`, `dz`) hears of something at (`x`, `z`). */
export function hear(ex: number, ez: number, dx: number, dz: number, x: number, z: number, near: number, far: number, out: Heard): Heard {
  const rx = x - ex;
  const rz = z - ez;
  const d = Math.hypot(rx, rz);
  const t = Math.min(1, Math.max(0, (d - near) / Math.max(0.01, far - near)));
  // Inverse distance, drawn down to nothing at `far`.
  out.gain = d <= near ? 1 : (near / d) * (1 - t * t);
  const look = Math.hypot(dx, dz) || 1;
  const side = (-rx * dz + rz * dx) / look; // + to the right of the view
  out.pan = d < 0.5 ? 0 : (side / d) * 0.8 * Math.min(1, d / near);
  out.cutoff = 18000 * Math.pow(0.1, t);
  return out;
}

const MAX_VOICES = 28;
/** A loop not asked for again within this fades out, s. */
const LOOP_HOLD = 0.25;

export class SoundKit {
  private readonly packs = new Map<string, SoundClip[]>();
  private readonly decoded = new Map<SoundClip, AudioBuffer | null>();
  private readonly voices: Voice[] = [];
  private readonly loops = new Map<string, LoopVoice>();
  private readonly lastAt = new Map<string, number>();
  private readonly heard: Heard = { gain: 1, pan: 0, cutoff: 18000 };
  private ctx: BaseAudioContext | null = null;
  private out: AudioNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private ex = 0;
  private ez = 0;
  private dx = 0;
  private dz = 1;

  constructor(private readonly specs: Readonly<Record<string, SoundSpec>> = {}, private readonly random: () => number = Math.random) {}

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
    if (!ctx || !dest) {
      this.silence();
      return;
    }
    if (ctx !== this.ctx) {
      this.silence();
      this.limiter?.disconnect();
      this.decoded.clear();
      this.ctx = ctx;
      // Many at once (a pile-up under a siren) are held down together rather than clipping.
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -10;
      this.limiter.ratio.value = 6;
      this.limiter.attack.value = 0.004;
      this.limiter.release.value = 0.18;
      this.limiter.connect(dest);
      this.out = this.limiter;
    }
    this.ex = x;
    this.ez = z;
    this.dx = dirX;
    this.dz = dirZ;
    const now = ctx.currentTime;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      if (now < this.voices[i].until) continue;
      this.release(this.voices[i], 0);
      this.voices.splice(i, 1);
    }
    for (const [id, l] of this.loops) {
      if (now - l.touched <= LOOP_HOLD) continue;
      this.release(l, 0.3);
      this.loops.delete(id);
    }
  }

  /** Play `name` once. True if it will be heard, or is rightly out of earshot; false if there is nothing to play yet. */
  play(name: string, o: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    const takes = this.packs.get(name);
    if (!ctx || !this.out || !takes || takes.length === 0) return false;
    const spec = this.specs[name] ?? {};
    const clip = takes[o.take !== undefined ? o.take % takes.length : Math.floor(this.random() * takes.length) % takes.length];
    const buffer = this.decoded.get(clip);
    if (!buffer) {
      void this.decode(clip);
      return false;
    }
    const now = ctx.currentTime;
    if (spec.every && now - (this.lastAt.get(name) ?? -Infinity) < spec.every) return true;
    const h = this.place(o, spec);
    const level = h.gain * (o.gain ?? 1) * (spec.gain ?? 1);
    if (level < 0.012) return true;
    let same = 0;
    let quietest = -1;
    for (let i = 0; i < this.voices.length; i++) {
      if (this.voices[i].name === name) same++;
      if (quietest < 0 || this.voices[i].level < this.voices[quietest].level) quietest = i;
    }
    if (same >= (spec.max ?? 4)) return true;
    if (this.voices.length >= MAX_VOICES) {
      if (this.voices[quietest].level > level) return true;
      this.release(this.voices[quietest], 0.05);
      this.voices.splice(quietest, 1);
    }
    this.lastAt.set(name, now);
    const vary = spec.vary ?? 0.05;
    const rate = (o.rate ?? 1) * (1 + (this.random() * 2 - 1) * vary);
    const start = now + (o.delay ?? 0);
    const v = this.voice(ctx, name, buffer, level, h);
    v.source.playbackRate.value = rate;
    v.until = start + buffer.duration / rate + 0.05;
    v.source.start(start);
    this.voices.push(v);
    return true;
  }

  /**
   * Keep loop `id` of sound `name` going: call it every frame that it should sound, and it fades out when you stop.
   * False if there is nothing to play yet.
   */
  loop(id: string, name: string, o: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    const clip = this.packs.get(name)?.[0];
    if (!ctx || !this.out || !clip) return false;
    const buffer = this.decoded.get(clip);
    if (!buffer) {
      void this.decode(clip);
      return false;
    }
    const spec = this.specs[name] ?? {};
    const h = this.place(o, spec);
    const level = h.gain * (o.gain ?? 1) * (spec.gain ?? 1);
    const now = ctx.currentTime;
    let l = this.loops.get(id);
    if (l && l.name !== name) {
      this.release(l, 0.2);
      this.loops.delete(id);
      l = undefined;
    }
    if (!l) {
      if (level < 0.012) return true;
      l = { ...this.voice(ctx, name, buffer, 0, h), touched: now };
      const { source } = l;
      if (clip.loop > 0) {
        source.loopStart = Math.max(0, (buffer.duration - clip.loop) / 2);
        source.loopEnd = source.loopStart + clip.loop;
      }
      source.loop = true;
      source.playbackRate.value = o.rate ?? 1;
      // Not every siren from the top of its sweep.
      source.start(now, source.loopStart + this.random() * (clip.loop || buffer.duration));
      this.loops.set(id, l);
    }
    if (level >= 0.012) l.touched = now;
    l.gain.gain.setTargetAtTime(level, now, 0.06);
    l.filter.frequency.setTargetAtTime(h.cutoff, now, 0.08);
    l.pan?.pan.setTargetAtTime(h.pan, now, 0.06);
    if (o.rate !== undefined) l.source.playbackRate.setTargetAtTime(Math.min(4, Math.max(0.25, o.rate)), now, 0.04);
    return true;
  }

  /** Stop everything (the pause menu, a new context). */
  silence(): void {
    for (const v of this.voices) this.release(v, 0.03);
    this.voices.length = 0;
    for (const l of this.loops.values()) this.release(l, 0.05);
    this.loops.clear();
  }

  dispose(): void {
    this.silence();
    this.limiter?.disconnect();
    this.limiter = null;
    this.out = null;
    this.ctx = null;
    this.decoded.clear();
    this.packs.clear();
  }

  private place(o: PlayOptions, spec: SoundSpec): Heard {
    if (o.x === undefined || o.z === undefined) {
      this.heard.gain = 1;
      this.heard.pan = 0;
      this.heard.cutoff = 18000;
      return this.heard;
    }
    return hear(this.ex, this.ez, this.dx, this.dz, o.x, o.z, spec.near ?? 8, spec.far ?? 90, this.heard);
  }

  private voice(ctx: BaseAudioContext, name: string, buffer: AudioBuffer, level: number, h: Heard): Voice {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = h.cutoff;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    source.connect(filter).connect(gain);
    if (pan) {
      pan.pan.value = h.pan;
      gain.connect(pan).connect(this.out!);
    } else gain.connect(this.out!);
    return { name, source, gain, filter, pan, until: Infinity, level };
  }

  private release(v: Voice, fade: number): void {
    const now = this.ctx?.currentTime ?? 0;
    const cut = (): void => {
      v.source.disconnect();
      v.filter.disconnect();
      v.gain.disconnect();
      v.pan?.disconnect();
    };
    if (fade > 0) {
      v.gain.gain.setTargetAtTime(0, now, fade / 3);
      v.source.onended = cut;
      v.source.stop(now + fade * 1.5);
    } else cut();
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

/** Keep an engine running on `kit` as loops of its `layers`, each brought to `hz`. `load` 0 … 1: foot off … flat out. */
export function playEngine(kit: SoundKit, id: string, layers: readonly EngineLayer[], hz: number, load: number, gain = 1): void {
  engineMix(layers, hz, MIX);
  for (let i = 0; i < layers.length; i++) {
    const level = MIX[i] * gain * (0.45 + 0.55 * load);
    if (level > 0.01) kit.loop(id + i, layers[i].name, { gain: level, rate: hz / layers[i].hz });
  }
}
