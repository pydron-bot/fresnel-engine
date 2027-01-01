/**
 * A `Mixer` as data: every volume, send and effect of it as plain JSON, to save, to edit in Studio, and to change while
 * a game runs. *Snapshots* are whole desks (in the menu, in a tunnel, under water) with a soft way from one to the
 * next; any knob can follow a value of the game, or a curve over time.
 */
import { Compressor, Expander, Gate, Limiter, ThreeBands, TransientShaper, type BandOptions } from './dynamics';
import { Chorus, Crusher, Delay, Drive, Flanger, Phaser, PitchShift, Reverb, StereoWidth, Sweep, Tape, Tremolo, type SoundQuality } from './effects';
import { Equalizer, type EqualizerBand } from './equalizer';
import type { Mixer } from './mixer';
import type { Rack, SoundEffect } from './rack';

export type KnobValue = number | string | boolean;
export type KnobSettings = { [name: string]: KnobValue | KnobSettings | KnobSettings[] };

/** One effect in a rack. */
export interface DeskEffect {
  /** Its name in this rack: the same in every snapshot that has it. */
  id: string;
  effect: EffectKind;
  /** Default true. */
  on?: boolean;
  /** What is left out is as the effect comes. For a compressor or a gate, `side` names the strip it listens to. */
  settings?: KnobSettings;
}
export interface DeskStrip {
  volume?: number;
  side?: number;
  mute?: boolean;
  sends?: Record<string, number>;
  rack?: DeskEffect[];
}
/** What a snapshot leaves out stays as it is on the desk it was made for (`SoundDesk`'s `base`). */
export interface DeskState {
  strips?: Record<string, DeskStrip>;
  /** The effects of the whole mix. */
  mix?: DeskEffect[];
}

/** A knob for a person or a program to turn. */
export interface Knob {
  id: string;
  min: number;
  max: number;
  value: number;
  unit?: string;
  /** Steps that sound even are factors, not sums: pitch, time. */
  log?: boolean;
}
interface EffectMaker {
  label: string;
  knobs: Knob[];
  /** Settings that aren't numbers: the choices, the first one being how it comes. */
  choices?: Record<string, readonly string[]>;
  make(context: BaseAudioContext, settings: KnobSettings, side: AudioNode | null, quality: SoundQuality): SoundEffect & { set(change: never): void };
  /** Does it listen to another strip if told? */
  side?: boolean;
}

const k = (id: string, min: number, max: number, value: number, unit?: string, log?: boolean): Knob => ({ id, min, max, value, ...(unit && { unit }), ...(log && { log }) });
const HZ = (id: string, value: number, min = 20, max = 20000): Knob => k(id, min, max, value, 'Hz', true);
const S = (id: string, min: number, max: number, value: number): Knob => k(id, min, max, value, 's', true);
const MIX = (value: number): Knob => k('mix', 0, 1, value);
const GATE = [k('threshold', -90, 0, -45, 'dB'), k('close', 0, 24, 6, 'dB'), S('attack', 0.0005, 0.1, 0.001), S('hold', 0.001, 1, 0.05), S('release', 0.005, 2, 0.1), k('range', 0, 80, 80, 'dB'), k('ahead', 0, 0.02, 0, 's')];
/** Settings are checked by the knobs, not by the type checker. */
type Any = never;

/** Everything a rack can hold, with its knobs: what Studio's desk draws. */
export const EFFECTS = {
  equalizer: { label: 'Equalizer', knobs: [], make: (c, s) => bandsAsSettings(new Equalizer(c, (s.bands as unknown as EqualizerBand[] | undefined) ?? [])) },
  compressor: {
    label: 'Compressor', side: true, make: (c, s, side) => new Compressor(c, { ...(s as Any as object), side }),
    knobs: [k('threshold', -60, 0, -24, 'dB'), k('ratio', 1, 20, 4, undefined, true), k('knee', 0, 40, 6, 'dB'), S('attack', 0.0005, 0.5, 0.005), S('release', 0.01, 1, 0.12), k('gain', -12, 24, 0, 'dB'), MIX(1), k('ahead', 0, 0.02, 0, 's')],
  },
  gate: { label: 'Gate', side: true, knobs: GATE, make: (c, s, side) => new Gate(c, { ...(s as Any as object), side }) },
  expander: { label: 'Expander', side: true, knobs: [...GATE, k('ratio', 1, 10, 2, undefined, true)], make: (c, s, side) => new Expander(c, { ...(s as Any as object), side }) },
  limiter: { label: 'Limiter', knobs: [k('ceiling', -24, 0, -1, 'dB'), k('gain', -12, 24, 0, 'dB'), S('release', 0.01, 1, 0.1), S('ahead', 0.0005, 0.01, 0.004)], make: (c, s, _, q) => new Limiter(c, { between: q !== 'low', ...(s as Any as object) }) },
  transients: { label: 'Strokes', knobs: [k('attack', -12, 12, 0, 'dB'), k('sustain', -12, 12, 0, 'dB'), k('gain', -12, 12, 0, 'dB')], make: (c, s) => new TransientShaper(c, s as Any) },
  threeBands: { label: 'Three bands', knobs: [HZ('low', 160, 60, 600), HZ('high', 2800, 1000, 10000)], make: (c, s) => threeBandsAsSettings(new ThreeBands(c, s as Any)) },
  reverb: { label: 'Reverb', knobs: [S('seconds', 0.1, 8, 1.8), k('wait', 0, 0.25, 0.015, 's'), HZ('hz', 5000, 500, 16000), HZ('low', 140, 20, 1000), MIX(0.25)], make: (c, s, _, quality) => new Reverb(c, { ...(s as Any as object), quality }) },
  delay: { label: 'Echo', knobs: [S('seconds', 0.01, 4, 0.35), k('beats', 0, 4, 0), k('bpm', 40, 240, 120), k('again', 0, 0.95, 0.4), HZ('hz', 4500, 300, 16000), k('sides', 0, 1, 0), MIX(0.3)], make: (c, s) => new Delay(c, s as Any) },
  chorus: { label: 'Chorus', knobs: [k('hz', 0.05, 8, 0.7, 'Hz', true), k('depth', 0, 1, 0.5), MIX(0.5)], make: (c, s) => new Chorus(c, s as Any) },
  flanger: { label: 'Flanger', knobs: [k('hz', 0.02, 8, 0.2, 'Hz', true), k('depth', 0, 1, 0.7), k('again', -0.95, 0.95, 0.6), MIX(0.5)], make: (c, s) => new Flanger(c, s as Any) },
  phaser: { label: 'Phaser', knobs: [k('hz', 0.02, 8, 0.35, 'Hz', true), k('depth', 0, 1, 0.7), k('again', -0.8, 0.8, 0.35), MIX(0.5)], make: (c, s) => new Phaser(c, s as Any) },
  tremolo: { label: 'Tremolo', knobs: [k('hz', 0.05, 20, 5, 'Hz', true), k('depth', 0, 1, 0.6), k('sides', 0, 1, 0), MIX(1)], make: (c, s) => new Tremolo(c, s as Any) },
  drive: { label: 'Drive', choices: { kind: ['warm', 'hard', 'fuzz'] }, knobs: [k('drive', 0, 48, 12, 'dB'), HZ('hz', 9000, 300, 20000), MIX(1)], make: (c, s, _, quality) => new Drive(c, { ...(s as Any as object), quality }) },
  tape: { label: 'Tape', knobs: [k('drive', 0, 24, 4, 'dB'), k('worn', 0, 1, 0.4), MIX(1)], make: (c, s, _, quality) => new Tape(c, { ...(s as Any as object), quality }) },
  crusher: { label: 'Bit crusher', knobs: [k('bits', 1, 16, 8), k('rate', 500, 48000, 11025, 'Hz', true), MIX(1)], make: (c, s) => new Crusher(c, s as Any) },
  pitch: { label: 'Pitch', knobs: [k('semitones', -24, 24, 0), MIX(1)], make: (c, s) => new PitchShift(c, s as Any) },
  width: { label: 'Width', knobs: [k('width', 0, 2, 1.3), HZ('low', 120, 10, 1000), MIX(1)], make: (c, s) => new StereoWidth(c, s as Any) },
  sweep: { label: 'Sweeping filter', choices: { kind: ['low', 'high', 'band'] }, knobs: [HZ('hz', 1200), k('q', 0, 20, 2), k('rate', 0, 10, 0, 'Hz'), k('octaves', 0, 4, 0), MIX(1)], make: (c, s) => new Sweep(c, s as Any) },
} satisfies Record<string, EffectMaker>;
export type EffectKind = 'equalizer' | 'compressor' | 'gate' | 'expander' | 'limiter' | 'transients' | 'threeBands' | 'reverb' | 'delay' | 'chorus' | 'flanger' | 'phaser' | 'tremolo' | 'drive' | 'tape' | 'crusher' | 'pitch' | 'width' | 'sweep';

/** An equalizer's `set` takes its bands; here all of them come as `{ bands }`, like any effect's settings. */
function bandsAsSettings(eq: Equalizer): SoundEffect & { set(change: { bands?: EqualizerBand[] }): void; eq: Equalizer } {
  return { eq, input: eq.input, output: eq.output, dispose: () => eq.dispose(), set: ({ bands }) => bands && eq.set(bands) };
}
function threeBandsAsSettings(it: ThreeBands): SoundEffect & { set(change: { low?: number; high?: number; bands?: BandOptions[] }): void } {
  return {
    input: it.input, output: it.output, dispose: () => it.dispose(),
    set: ({ low = 160, high = 2800, bands }) => {
      it.setEdges(low, high);
      bands?.forEach((b, i) => it.setBand(i, b));
    },
  };
}

/** Ready chains to put in a rack. */
export const SOUND_CHAINS: Record<'telephone' | 'radio' | 'megaphone' | 'underWater' | 'tunnel' | 'nextRoom', DeskEffect[]> = {
  telephone: [
    { id: 'line', effect: 'equalizer', settings: { bands: [{ kind: 'low cut', hz: 320, slope: 24 }, { kind: 'bell', hz: 1700, gain: 7, q: 1.2 }, { kind: 'high cut', hz: 3300, slope: 48 }] } },
    { id: 'press', effect: 'compressor', settings: { threshold: -28, ratio: 8, gain: 8 } }, { id: 'dirt', effect: 'drive', settings: { drive: 9, hz: 4000 } },
  ],
  radio: [
    { id: 'case', effect: 'equalizer', settings: { bands: [{ kind: 'low cut', hz: 190, slope: 24 }, { kind: 'bell', hz: 900, gain: 5, q: 0.8 }, { kind: 'high cut', hz: 5200, slope: 24 }] } },
    { id: 'worn', effect: 'tape', settings: { drive: 9, worn: 0.35 } }, { id: 'one', effect: 'width', settings: { width: 0 } },
  ],
  megaphone: [
    { id: 'horn', effect: 'equalizer', settings: { bands: [{ kind: 'low cut', hz: 480, slope: 48 }, { kind: 'bell', hz: 2100, gain: 11, q: 1.6 }, { kind: 'high cut', hz: 5500, slope: 24 }] } },
    { id: 'dirt', effect: 'drive', settings: { kind: 'hard', drive: 18, hz: 6000 } }, { id: 'square', effect: 'delay', settings: { seconds: 0.13, again: 0.25, hz: 2500, mix: 0.2 } },
  ],
  underWater: [
    { id: 'water', effect: 'equalizer', settings: { bands: [{ kind: 'low shelf', hz: 160, gain: 4 }, { kind: 'high cut', hz: 520, slope: 48 }] } },
    { id: 'drift', effect: 'chorus', settings: { hz: 0.25, depth: 0.9, mix: 0.6 } },
  ],
  tunnel: [
    { id: 'tube', effect: 'reverb', settings: { seconds: 2.6, wait: 0.01, hz: 3000, low: 180, mix: 0.4 } }, { id: 'slap', effect: 'delay', settings: { seconds: 0.09, again: 0.45, hz: 2200, mix: 0.25 } },
  ],
  nextRoom: [{ id: 'wall', effect: 'equalizer', settings: { bands: [{ kind: 'low cut', hz: 60 }, { kind: 'high cut', hz: 420, slope: 24 }] } }],
};

/** Knobs whose steps are factors: halfway from 100 to 10000 Hz is 1000, not 5050. */
const FACTORS = new Set(['hz', 'low', 'high', 'seconds', 'attack', 'release', 'hold', 'rate', 'ratio', 'q']);

/** Halfway between two values of a knob: numbers move, everything else changes at once. */
export function betweenKnobs<T>(a: T, b: T, t: number, name = ''): T {
  if (t <= 0 || a === undefined) return t <= 0 ? a : b;
  if (t >= 1 || b === undefined) return b;
  if (typeof a === 'number' && typeof b === 'number') {
    if (FACTORS.has(name) && a > 0 && b > 0) return (a * (b / a) ** t) as T;
    return (a + (b - a) * t) as T;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    // Bands of the same kinds in the same places move; of others there is no between.
    const alike = a.length === b.length && a.every((x, i) => (x as { kind?: string }).kind === (b[i] as { kind?: string }).kind && (x as { slope?: number }).slope === (b[i] as { slope?: number }).slope);
    return alike ? (a.map((x, i) => betweenKnobs(x, b[i], t)) as T) : b;
  }
  if (typeof a === 'object' && a && typeof b === 'object' && b) {
    const out: Record<string, unknown> = {};
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = betweenKnobs((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], t, key);
    return out as T;
  }
  return b;
}

/** With every knob said, also those left as they come: only then can they move, and go back. */
function whole(e: DeskEffect): DeskEffect {
  const maker: EffectMaker | undefined = EFFECTS[e.effect];
  if (!maker) throw new Error(`There is no effect "${e.effect}"`);
  const knobs = Object.fromEntries([...maker.knobs.map((o) => [o.id, o.value]), ...Object.entries(maker.choices ?? {}).map(([id, all]) => [id, all[0]])]);
  return { ...e, settings: { ...knobs, ...e.settings } };
}

/** The same effect with nothing to hear of it, for one that comes or goes slowly; undefined where there is no such thing. */
function faint(e: DeskEffect): KnobSettings | undefined {
  if (e.effect === 'equalizer') {
    const bands = (e.settings?.bands ?? []) as KnobSettings[];
    return { ...e.settings, bands: bands.map((b) => ({ ...b, ...(b.kind === 'low cut' ? { hz: 12 } : b.kind === 'high cut' ? { hz: 21000 } : b.kind === 'notch' ? {} : { gain: 0 }) })) };
  }
  return EFFECTS[e.effect].knobs.some((o) => o.id === 'mix') ? { ...e.settings, mix: 0 } : undefined;
}

/** `[[0, -6], [40, 0]]`: −6 up to 0, 0 from 40 on, and even in between. */
export type KnobCurve = readonly (readonly [at: number, value: number])[];
export function onCurve(curve: KnobCurve, x: number): number {
  let i = 0;
  while (i < curve.length - 1 && curve[i + 1][0] <= x) i++;
  const [a, b] = [curve[i], curve[i + 1]];
  if (!b || x <= a[0]) return a[1];
  return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
}

interface Placed {
  spec: DeskEffect;
  made: SoundEffect & { set(change: KnobSettings): void };
  told: string;
}
interface Follower {
  path: string;
  value: () => number;
  last: number;
}

const clone = <T>(x: T): T => (x === undefined ? x : (JSON.parse(JSON.stringify(x)) as T));
const MIX_NAME = 'mix';

export class SoundDesk {
  /** Snapshots by name. `go` looks here. */
  readonly snapshots: Record<string, DeskState>;
  private readonly made = new Map<string, Placed[]>();
  private readonly followers: Follower[] = [];
  private from: DeskState;
  private to: DeskState;
  private now: DeskState;
  private name = '';
  private part = 1;
  private seconds = 0;
  private since = 0;
  private stale = true;

  /**
   * `base` is the desk as it usually is; what it doesn't say is as the mixer has it. On `quality: 'low'` (phones) no
   * more than two reverbs run at once: those that come first, and rooms are shorter.
   */
  constructor(readonly mixer: Mixer, base: DeskState = {}, snapshots: Record<string, DeskState> = {}, private readonly quality: SoundQuality = 'high') {
    this.snapshots = snapshots;
    const strips: Record<string, DeskStrip> = {};
    for (const n of mixer.names) {
      const sends = Object.fromEntries(mixer.groups.filter((g) => mixer.send(n, g) > 0).map((g) => [g, mixer.send(n, g)]));
      strips[n] = { volume: mixer.volume(n), side: mixer.side(n), mute: mixer.isMuted(n), sends, rack: [] };
    }
    for (const n of Object.keys(base.strips ?? {})) if (!strips[n]) throw new Error(`The mixer has no strip "${n}"`);
    this.base = this.over({ strips, mix: [] }, base);
    this.from = this.to = this.now = this.base;
    this.step(0);
  }
  private base: DeskState;

  /** The desk as it stands now, between two snapshots too: to save, or to make a snapshot of. */
  get state(): DeskState {
    return clone(this.now);
  }
  /** The snapshot it is at or on its way to; '' is the base. */
  get at(): string {
    return this.name;
  }

  /** `b` on top of `a`. An effect of `b` that `a` has under the same id changes it; a new one comes after the others. */
  private over(a: DeskState, b: DeskState): DeskState {
    const racks = (x: DeskEffect[] = [], y?: DeskEffect[]): DeskEffect[] => {
      if (!y) return clone(x).map(whole);
      const out = clone(x).map(whole);
      for (const e of y) {
        const had = out.find((o) => o.id === e.id && o.effect === e.effect);
        if (had) Object.assign(had, { on: e.on ?? had.on, settings: { ...had.settings, ...clone(e.settings) } });
        else out.push(whole(clone(e)));
      }
      return out;
    };
    const strips = clone(a.strips) ?? {};
    for (const [n, s] of Object.entries(b.strips ?? {})) {
      const { rack, sends, ...rest } = s, had = strips[n] ?? {};
      strips[n] = { ...had, ...clone(rest), sends: { ...had.sends, ...sends }, rack: racks(had.rack, rack) };
    }
    return { strips, mix: racks(a.mix, b.mix) };
  }

  /** Change the usual desk itself, as an editor does. Where a snapshot is on, it stays on top. */
  edit(change: DeskState): void {
    this.base = this.over(this.base, change);
    this.to = this.name ? this.over(this.base, this.snapshots[this.name] ?? {}) : this.base;
    if (this.part >= 1) this.from = this.to;
    this.stale = true;
  }
  /** The usual desk anew, with only the effects it names: to load a saved one, to undo, to take an effect out or move it. */
  load(state: DeskState): void {
    this.base = clone(state);
    this.edit({});
  }

  /** To a snapshot, or with '' back to the usual desk, in `seconds`. */
  go(name: string, seconds = 0.6): void {
    if (name === this.name && this.part >= 1) return;
    if (name && !this.snapshots[name]) throw new Error(`There is no snapshot "${name}"`);
    this.name = name;
    this.from = this.now;
    this.to = this.over(this.base, name ? this.snapshots[name] : {});
    this.seconds = Math.max(0, seconds);
    this.part = this.seconds > 0 ? 0 : 1;
    this.stale = true;
  }

  /**
   * Let a knob follow a value of the game: `desk.follow('engine/tone/hz', () => car.speed, [[0, 900], [50, 9000]])`.
   * A path is a strip (or `mix`), then `volume`, `side` or `send:hall`, or an effect's id and its knob; in an
   * equalizer `bands.1.gain`. Returns what ends it.
   */
  follow(path: string, value: () => number, curve?: KnobCurve): () => void {
    this.find(this.now, path);
    const f: Follower = { path, value: curve ? () => onCurve(curve, value()) : value, last: NaN };
    this.followers.push(f);
    return () => {
      const i = this.followers.indexOf(f);
      if (i >= 0) this.followers.splice(i, 1);
      this.stale = true;
    };
  }

  /** Move a knob along a curve over time, in seconds from now; at its end the knob goes back to the desk's own unless `stay`. */
  play(path: string, curve: KnobCurve, stay = false): () => void {
    let t = 0, last = this.mixer.context.currentTime;
    const end = this.follow(path, () => {
      const now = this.mixer.context.currentTime;
      t += now - last;
      last = now;
      if (!stay && t >= curve[curve.length - 1][0]) queueMicrotask(end);
      return onCurve(curve, t);
    });
    return end;
  }

  /** Once a frame. About twenty times a second it does something, and only when something changed. */
  step(dt: number): void {
    this.since += dt;
    const first = this.made.size === 0;
    if (!first && this.since < 0.045) return;
    if (this.part < 1) {
      this.part = Math.min(1, this.part + this.since / this.seconds);
      this.stale = true;
    }
    this.since = 0;
    for (const f of this.followers) {
      const v = f.value();
      if (Number.isFinite(v) && Math.abs(v - f.last) > 1e-4 * Math.max(1e-3, Math.abs(f.last))) this.stale = true;
      else if (Number.isNaN(f.last) && Number.isFinite(v)) this.stale = true;
      if (Number.isFinite(v)) f.last = v;
    }
    if (!this.stale && !first) return;
    this.stale = false;
    // Slowly off, quicker, slowly there.
    const t = this.part * this.part * (3 - 2 * this.part);
    this.now = this.part >= 1 ? clone(this.to) : this.between(t);
    for (const f of this.followers) {
      if (!Number.isFinite(f.last)) continue;
      const at = this.find(this.now, f.path);
      if (at) at.in[at.key] = f.last;
    }
    this.apply();
  }

  private between(t: number): DeskState {
    const { from, to } = this;
    const racks = (a: DeskEffect[] = [], b: DeskEffect[] = []): DeskEffect[] => {
      const on = (e?: DeskEffect): e is DeskEffect => !!e && e.on !== false;
      const same = (e: DeskEffect) => (o: DeskEffect): boolean => o.id === e.id && o.effect === e.effect;
      const out = b.map((e) => {
        const had = a.find(same(e));
        if (on(e)) return { ...clone(e), settings: betweenKnobs(on(had) ? had.settings : faint(e), e.settings, t) };
        // On its way out it is there until the end, less and less.
        const less = on(had) ? faint(had) : null;
        return less ? { ...clone(had!), settings: betweenKnobs(had!.settings, less, t) } : clone(e);
      });
      a.forEach((had, i) => {
        const less = on(had) && !b.some(same(had)) ? faint(had) : null;
        if (less) out.splice(Math.min(i, out.length), 0, { ...clone(had), settings: betweenKnobs(had.settings, less, t) });
      });
      return out;
    };
    const strips: Record<string, DeskStrip> = {};
    for (const [n, b] of Object.entries(to.strips ?? {})) {
      const a = from.strips?.[n] ?? b;
      strips[n] = {
        volume: betweenKnobs(a.volume, b.volume, t), side: betweenKnobs(a.side, b.side, t), mute: b.mute,
        sends: Object.fromEntries([...new Set([...Object.keys(a.sends ?? {}), ...Object.keys(b.sends ?? {})])].map((g) => [g, betweenKnobs(a.sends?.[g] ?? 0, b.sends?.[g] ?? 0, t)])),
        rack: racks(a.rack, b.rack),
      };
    }
    return { strips, mix: racks(from.mix, to.mix) };
  }

  /** Where a path ends. Throws for one that leads nowhere, unless it is an effect a snapshot has and the desk now hasn't. */
  private find(state: DeskState, path: string): { in: Record<string, unknown>; key: string } | null {
    const [name, what, ...rest] = path.split('/'), strip = state.strips?.[name];
    const wrong = (): never => {
      throw new Error(`"${path}" is no knob of this desk`);
    };
    if (name !== MIX_NAME && !strip) return wrong();
    if (rest.length === 0) {
      if (!strip) return wrong();
      if (what === 'volume' || what === 'side') return { in: strip as Record<string, unknown>, key: what };
      if (!what?.startsWith('send:') || !this.mixer.groups.includes(what.slice(5))) return wrong();
      return { in: (strip.sends ??= {}), key: what.slice(5) };
    }
    const effect = (name === MIX_NAME ? state.mix : strip!.rack)?.find((e) => e.id === what);
    if (!effect) {
      const known = Object.values(this.snapshots).some((s) => (name === MIX_NAME ? s.mix : s.strips?.[name]?.rack)?.some((e) => e.id === what));
      return known ? null : wrong();
    }
    let at = (effect.settings ??= {}) as Record<string, unknown>;
    const keys = rest.join('/').split('.');
    for (const key of keys.slice(0, -1)) {
      if (typeof at[key] !== 'object' || !at[key]) return wrong();
      at = at[key] as Record<string, unknown>;
    }
    const key = keys[keys.length - 1];
    const maker: EffectMaker = EFFECTS[effect.effect];
    if (keys.length === 1 && !maker.knobs.some((o) => o.id === key)) return wrong();
    return { in: at, key };
  }

  private apply(): void {
    const { mixer, now } = this;
    let rooms = 0;
    const most = this.quality === 'low' ? 2 : Infinity;
    const allowed = (e: DeskEffect): boolean => e.on !== false && (e.effect !== 'reverb' || ++rooms <= most);
    // The whole mix first, so that its room is one of the two.
    this.rack(MIX_NAME, now.mix ?? [], mixer.rack, allowed);
    for (const [n, s] of Object.entries(now.strips ?? {})) {
      if (s.volume !== undefined) mixer.setVolume(n, s.volume);
      if (s.side !== undefined) mixer.setSide(n, s.side);
      if (s.mute !== undefined) mixer.mute(n, s.mute);
      for (const [g, v] of Object.entries(s.sends ?? {})) mixer.setSend(n, g, v);
      if (s.rack?.length || this.made.get(n)?.length) this.rack(n, s.rack ?? [], mixer.rackOf(n), allowed);
    }
  }

  private rack(name: string, want: DeskEffect[], rack: Rack, allowed: (e: DeskEffect) => boolean): void {
    let had = this.made.get(name);
    if (!had) this.made.set(name, (had = []));
    for (const p of [...had]) {
      if (want.some((e) => e.id === p.spec.id && e.effect === p.spec.effect)) continue;
      rack.remove(p.made);
      had.splice(had.indexOf(p), 1);
    }
    want.forEach((e, i) => {
      const settings = e.settings ?? {}, on = allowed(e), told = JSON.stringify(settings);
      const place = had.findIndex((p) => p.spec.id === e.id && p.spec.effect === e.effect);
      if (place < 0) {
        const maker: EffectMaker | undefined = EFFECTS[e.effect];
        if (!maker) throw new Error(`There is no effect "${e.effect}"`);
        const { side, ...rest } = settings;
        const made = maker.make(this.mixer.context, rest, maker.side && typeof side === 'string' ? this.mixer.tap(side) : null, this.quality) as Placed['made'];
        rack.add(made, i, on);
        had.splice(i, 0, { spec: e, made, told });
        return;
      }
      const p = had[place];
      if (told !== p.told) {
        const { side, ...rest } = settings;
        const maker: EffectMaker = EFFECTS[e.effect];
        p.made.set(maker.side ? { ...rest, side: (typeof side === 'string' ? this.mixer.tap(side) : null) as unknown as KnobSettings } : rest);
        p.told = told;
      }
      p.spec = e;
      if (place !== i) {
        had.splice(i, 0, ...had.splice(place, 1));
        rack.move(p.made, i);
      }
      rack.turn(p.made, on);
    });
  }

  /** The effect itself, to read how far a compressor is down or to draw an equalizer's curve. */
  effect(strip: string, id: string): SoundEffect | null {
    const made = this.made.get(strip)?.find((p) => p.spec.id === id)?.made;
    return made ? ((made as unknown as { eq?: Equalizer }).eq ?? made) : null;
  }

  /** Takes its effects off the mixer, which goes on without them. */
  dispose(): void {
    for (const [name, all] of this.made) for (const p of all) (name === MIX_NAME ? this.mixer.rack : this.mixer.rackOf(name)).remove(p.made);
    this.made.clear();
    this.followers.length = 0;
  }
}
