/**
 * A place that lives by ear (`src/audio/living/livingSound.ts`): animals that call by the hour, wind in the trees it goes through,
 * rain by what it falls on and a town far off, all placed by a `SoundSpace` and made in code. It says nothing when nobody
 * is near, and keeps to a number of voices.
 */
import type { PlacedSound, SoundSpace } from '../soundSpace';
import { CALL_RATE, CALLS, call, type CreatureKind } from './calls';
import { LivingPlace, type LivingState } from './place';
import { foliage, rainOn, townHum, type Foliage, type RainOn } from './weave';

/** How loud each is beside the others, heard in full up to `near` m and not at all from `far` on. */
const VOICE: Readonly<Record<CreatureKind, readonly [gain: number, near: number, far: number]>> = {
  blackbird: [0.42, 7, 170], robin: [0.3, 5, 110], wren: [0.4, 6, 140], tit: [0.3, 5, 110], warbler: [0.26, 5, 110], dove: [0.4, 8, 180], sparrow: [0.2, 4, 60],
  owl: [0.5, 14, 380], cricket: [0.075, 3, 55], treeFrog: [0.34, 5, 150], pondFrog: [0.4, 5, 130],
};
/** Of each foliage: its middle in Hz at 1 m/s and what a m/s adds, how narrow, from which wind on it speaks, and how loud it is at 8 m/s. */
const LEAVES: Readonly<Record<Foliage, readonly [hz: number, more: number, q: number, from: number, loud: number]>> = {
  // Needles sing: the wind sheds eddies behind each, 0.2 of them for each needle's width it goes on.
  pine: [120, 150, 0.9, 0.8, 1.5], broadleaf: [2300, 120, 0.45, 1.6, 2.2], grass: [5200, 130, 0.6, 1.2, 1.1], reeds: [1700, 90, 0.5, 1.8, 1.8],
};
/** Seconds of each loop: none fits into another, so that together they never come round. */
const LOOP = { rain: 3.7, leaves: 5.3, town: 7.9 };
/** Drops a second in a drizzle and in a downpour. */
const DROPS: Readonly<Record<RainOn, readonly [number, number]>> = { tin: [22, 420], leaves: [70, 1100], water: [30, 520], umbrella: [16, 300], ground: [90, 1600] };
const RAINS: Readonly<Record<RainOn, number>> = { tin: 1.5, leaves: 1, water: 1.05, umbrella: 1.2, ground: 0.55 };

export interface LivingSoundOptions {
  /** Calls of animals at once (default 10; 6 are enough on a phone). */
  voices?: number;
  seed?: number;
}

interface Bed { kind: Foliage | RainOn | 'town'; x: number; z: number; y: number; near: number; far: number; gain: number; level: number; held: Held[] }
interface Held { place: PlacedSound; source: AudioBufferSourceNode; filter: BiquadFilterNode | null; gain: GainNode; sent: number; hz: number }

const isLeaves = (k: Bed['kind']): k is Foliage => k in LEAVES;
const smooth = (x: number): number => x * x * (3 - 2 * x);

/** How loud a town is, 0 to 1, by the hour: least at half past three, most when all drive to work and home. */
export function townAt(hour: number): number {
  const at = [0.34, 0.22, 0.15, 0.12, 0.14, 0.3, 0.62, 0.95, 1, 0.86, 0.8, 0.8, 0.82, 0.82, 0.84, 0.9, 0.98, 1, 0.92, 0.78, 0.68, 0.6, 0.52, 0.43], h = ((hour % 24) + 24) % 24, i = Math.floor(h);
  return at[i] + (at[(i + 1) % 24] - at[i]) * smooth(h - i);
}

export class LivingSound {
  /** Who is there. Add them here; `place.disturb` frightens them. */
  readonly place: LivingPlace;
  /** What it is like outside: write it each frame, or when it changes. */
  readonly state: LivingState = { hour: 12, sunrise: 6, sunset: 20, warmth: 18, wind: 2, rain: 0 };
  /** Where the wind goes to. */
  readonly windTo = { x: 1, z: 0 };
  voices: number;
  /** Called when somebody calls and is heard, for a sign on the screen: which creature, for how many seconds. */
  onCall: ((creature: number, seconds: number) => void) | null = null;
  private readonly beds: Bed[] = [];
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly calling: { sound: PlacedSound; source: AudioBufferSourceNode; until: number }[] = [];
  private clock = 0;
  private turn = 0;
  private loud = 1;

  constructor(readonly space: SoundSpace, options: LivingSoundOptions = {}) {
    this.place = new LivingPlace(options.seed);
    this.voices = options.voices ?? 10;
  }

  /** Trees, grass or reeds about here that the wind goes through; `size`: how far they reach, m. */
  addFoliage(kind: Foliage, x: number, z: number, size = 8): void { this.bed(kind, x, z, kind === 'pine' || kind === 'broadleaf' ? 6 : 0.5, size, size * 7 + 25, 1); }

  /** Something that rain falls on, with its middle here. Without a place it goes along with the ear: an umbrella, the ground about. */
  addRoof(on: RainOn, x = NaN, z = NaN, size = 4): void { this.bed(on, x, z, on === 'leaves' ? 5 : on === 'tin' ? 2.5 : 0, size, size * 6 + 14, 1); }

  /** An umbrella opened over the listener, or shut. */
  umbrella(open: boolean): void {
    const i = this.beds.findIndex((b) => b.kind === 'umbrella' && b.x !== b.x);
    if (open && i < 0) this.addRoof('umbrella');
    if (!open && i >= 0) { this.drop(this.beds[i]); this.beds.splice(i, 1); this.turn = 0; }
  }

  /** A town over there. */
  addTown(x: number, z: number, gain = 1): void { this.bed('town', x, z, 20, 1e4, 3e4, gain); }

  private bed(kind: Bed['kind'], x: number, z: number, y: number, near: number, far: number, gain: number): void { this.beds.push({ kind, x, z, y, near, far, gain, level: 0, held: [] }); }

  /** Make all the sounds now, a few at a time, behind a loading screen. Otherwise each is made when it is first heard. */
  async prepare(): Promise<void> {
    const wait = (): Promise<void> => new Promise((done) => { setTimeout(done, 0); });
    for (const kind of new Set(this.place.creatures.map((c) => c.kind))) { for (let i = 0; i < CALLS[kind]; i++) this.voice(kind, i); await wait(); }
    for (const b of this.beds) for (const heavy of [0, 1]) { this.loop(b.kind, heavy); await wait(); }
  }

  private keep(key: string, make: () => Float32Array<ArrayBuffer>): AudioBuffer {
    let b = this.buffers.get(key);
    if (!b) {
      const x = make();
      b = this.space.context.createBuffer(1, x.length, CALL_RATE);
      b.copyToChannel(x, 0);
      this.buffers.set(key, b);
    }
    return b;
  }
  private voice(kind: CreatureKind, which: number): AudioBuffer { return this.keep(`${kind}${which}`, () => call(kind, which)); }
  private loop(kind: Bed['kind'], heavy: number): AudioBuffer {
    if (kind === 'town') return this.keep(kind, () => townHum(LOOP.town, CALL_RATE));
    if (isLeaves(kind)) return this.keep(kind, () => foliage(kind, LOOP.leaves, CALL_RATE));
    return this.keep(kind + heavy, () => rainOn(kind, DROPS[kind][heavy], LOOP.rain + heavy * 0.9, CALL_RATE));
  }

  /** The wind at a place, m/s: gusts come down it, so that one tree speaks after the other. */
  windAt(x: number, z: number): number {
    const { wind } = this.state, l = Math.hypot(this.windTo.x, this.windTo.z) || 1, along = (x * this.windTo.x + z * this.windTo.z) / l, p = this.gone - along;
    const wave = (long: number, off: number): number => { const s = p / long + off, i = Math.floor(s), h = (n: number): number => { const v = Math.sin(n * 127.1 + off * 311.7) * 43758.5453; return v - Math.floor(v); }; return h(i) + (h(i + 1) - h(i)) * smooth(s - i); };
    return wind * (0.45 + 0.75 * wave(48, 1) + 0.35 * wave(17, 2));
  }
  /** How far the air has gone, m: summed up, so that a change of wind moves no gust. */
  private gone = 0;

  /** Once a frame, after the ear is written and before `space.frame`. `speed`: how fast the listener goes, m/s, which animals mind. */
  step(dt: number, speed = Math.hypot(this.space.ear.vx, this.space.ear.vz)): void {
    const { space, state, calling } = this, { ear, context } = space, now = context.currentTime;
    this.clock += dt;
    this.gone += state.wind * dt;
    this.place.passing(ear.x, ear.z, speed);
    for (let i = calling.length - 1; i >= 0; i--) if (now > calling[i].until || !calling[i].sound.live) calling.splice(i, 1);
    for (const c of this.place.step(dt, state)) this.call(c.creature, c.which, c.gain, c.rate, now);
    // A few of the beds each frame: none changes fast.
    if (this.beds.length) for (let k = 0; k < Math.min(3, this.beds.length); k++) this.weave(this.beds[(this.turn = (this.turn + 1) % this.beds.length)], now);
  }

  private call(id: number, which: number, gain: number, rate: number, now: number): void {
    if (this.calling.length >= this.voices || this.loud <= 0) return;
    const { kind, x, y, z } = this.place.creatures[id], [loud, near, far] = VOICE[kind], sound = this.space.place({ x, y, z, gain: loud * gain * this.loud, near, far });
    if (!sound) return;
    const source = this.space.context.createBufferSource(), buffer = this.voice(kind, which), long = buffer.duration / rate;
    source.buffer = buffer;
    source.playbackRate.value = rate;
    source.connect(sound.input);
    source.onended = () => source.disconnect();
    source.start(now);
    sound.keep(now + long);
    this.calling.push({ sound, source, until: now + long });
    this.onCall?.(id, long);
  }

  /** Louder or quieter as wind, rain and hour say; what isn't heard has no voice. */
  private weave(b: Bed, now: number): void {
    const { state, space } = this, { ear } = space, own = b.x !== b.x, x = own ? ear.x : b.x, z = own ? ear.z : b.z, far = Math.hypot(x - ear.x, z - ear.z);
    let levels: readonly number[], hz = 0;
    if (b.kind === 'town') {
      // By night the air lies in layers and carries it.
      const night = state.hour < state.sunrise || state.hour > state.sunset ? 1.7 : 1, over = Math.hypot(x - ear.x, z - ear.z) || 1, with_ = ((ear.x - x) * this.windTo.x + (ear.z - z) * this.windTo.z) / over / (Math.hypot(this.windTo.x, this.windTo.z) || 1);
      levels = [0.5 * townAt(state.hour) * night * (1 + 0.5 * with_ * Math.min(1, state.wind / 5)) * (1 - 0.5 * state.rain)];
    } else if (isLeaves(b.kind)) {
      const [base, more, , from, loud] = LEAVES[b.kind], w = this.windAt(x, z);
      hz = base + more * w;
      // Grows with the wind, and ever less in a storm.
      const much = (Math.max(0, w - from) / (8 - from)) ** 1.7;
      levels = [(loud * much * 1.35) / (1 + 0.35 * much)];
    } else { const r = Math.min(1, Math.max(0, state.rain)), k = RAINS[b.kind], heavy = smooth(Math.min(1, Math.max(0, (r - 0.2) / 0.7))); levels = [k * Math.sqrt(r) * 0.75 * Math.sqrt(1 - heavy), k * r * 2.1 * Math.sqrt(heavy)]; }
    const heard = !(far > b.far) && levels.some((l) => l > 0.01) && this.loud > 0;
    if (!heard) {
      if (b.held.length && levels.every((l) => l < 0.006) || far > b.far * 1.1 || this.loud <= 0) this.drop(b);
      else for (const h of b.held) this.set(h, 0, hz, now);
      return;
    }
    // Taken away by louder ones: ask again.
    if (b.held.some((h) => !h.place.live)) this.drop(b);
    if (!b.held.length) for (let i = 0; i < levels.length; i++) {
      const place = own ? space.place({ gain: b.gain, loop: true, rank: 2 }) : space.place({ x, y: b.y, z, gain: b.gain, near: b.near, far: b.far, loop: true, rank: 2 });
      if (!place) { this.drop(b); return; }
      const c = space.context, source = c.createBufferSource(), gain = c.createGain(), filter = isLeaves(b.kind) ? c.createBiquadFilter() : null;
      source.buffer = this.loop(b.kind, i);
      source.loop = true;
      gain.gain.value = 0;
      if (filter) { filter.type = 'bandpass'; filter.frequency.value = hz; filter.Q.value = LEAVES[b.kind as Foliage][2]; source.connect(filter).connect(gain); } else source.connect(gain);
      gain.connect(place.input);
      // Two trees of a kind start at other places of the loop.
      source.start(now, (Math.abs(x * 0.37 + z * 0.61) + i * 1.3) % source.buffer.duration);
      b.held.push({ place, source, filter, gain, sent: 0, hz });
    }
    b.held.forEach((h, i) => this.set(h, levels[i] * this.loud, hz, now));
  }

  private set(h: Held, level: number, hz: number, now: number): void {
    if (Math.abs(level - h.sent) > Math.max(0.002, 0.03 * h.sent)) h.gain.gain.setTargetAtTime((h.sent = level), now, 0.25);
    if (h.filter && hz && Math.abs(hz - h.hz) > 0.02 * h.hz) h.filter.frequency.setTargetAtTime((h.hz = hz), now, 0.25);
  }

  private drop(b: Bed): void {
    const end = this.space.context.currentTime + 0.4;
    for (const h of b.held) {
      if (h.place.live) h.place.release(0.3);
      h.source.onended = () => { h.source.disconnect(); h.filter?.disconnect(); h.gain.disconnect(); };
      h.source.stop(end);
    }
    b.held.length = 0;
  }

  /** All of it, 0 to 1 and more. At 0 it costs nothing but the animals' clocks. */
  get volume(): number { return this.loud; }
  set volume(v: number) { this.loud = Math.max(0, Number.isFinite(v) ? v : 1); }

  /** Voices now: calls and beds. */
  get playing(): number { return this.calling.length + this.beds.reduce((n, b) => n + b.held.length, 0); }

  dispose(): void {
    for (const b of this.beds) this.drop(b);
    for (const c of this.calling) { if (c.sound.live) c.sound.release(0.1); c.source.stop(this.space.context.currentTime + 0.12); }
    this.beds.length = this.calling.length = 0;
    this.buffers.clear();
  }
}
