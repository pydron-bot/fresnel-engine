/**
 * Fresnel Engine — live tuning registry (`src/input/tuning.ts`), Original Curbside's
 * `core/touchTuning.ts` generalised: named numeric values with a default, a range and a step,
 * adjustable on a device without a redeploy so "the stick feels twitchy" comes back as a number to
 * bake in. Readers read `registry.values` at use time (plain fields: no allocation). Tuning applies
 * only while enabled (a diagnostics overlay, `?debug`); otherwise `values` holds the defaults, so a
 * bad stored value can't follow a player who turned diagnostics off. Every value is clamped to its
 * range and snapped to its step; the player's choices persist under a game-chosen storage key (only
 * the ones that differ from the defaults are stored).
 */

export interface TuneSpec<K extends string = string> {
  key: K;
  label: string;
  def: number;
  min: number;
  max: number;
  step: number;
  unit: string;
}

/** Anything with localStorage's getItem / setItem (localStorage itself, or a test double). */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The virtual controller's touch-feel values, in the order a tuning sheet shows them. Defaults are Curbside's shipped constants. */
export const TOUCH_TUNING_SPECS = [
  { key: 'stickR', label: 'STICK RADIUS', def: 58, min: 40, max: 84, step: 2, unit: 'px' },
  { key: 'dirGain', label: 'STEER GAIN (POINT)', def: 2.2, min: 1, max: 4, step: 0.1, unit: '' },
  { key: 'dirDeadzone', label: 'STEER DEADZONE (POINT)', def: 0.1, min: 0, max: 0.3, step: 0.01, unit: '' },
  { key: 'steerDz', label: 'STEER DEADZONE (CLASSIC)', def: 0.08, min: 0, max: 0.3, step: 0.01, unit: '' },
  { key: 'steerExpo', label: 'STEER EXPO (CLASSIC)', def: 1.5, min: 1, max: 3, step: 0.1, unit: '' },
  { key: 'driveDz', label: 'DRIVE DEADZONE', def: 0.1, min: 0, max: 0.3, step: 0.01, unit: '' },
  { key: 'walkDz', label: 'WALK DEADZONE', def: 0.08, min: 0, max: 0.3, step: 0.01, unit: '' },
  { key: 'aimR', label: 'AIM RADIUS', def: 52, min: 36, max: 80, step: 2, unit: 'px' },
  { key: 'aimDz', label: 'AIM DEADZONE', def: 0.14, min: 0, max: 0.4, step: 0.01, unit: '' },
  { key: 'pedalReach', label: 'PEDAL REACH', def: 1.45, min: 1, max: 2, step: 0.05, unit: '×r' },
  { key: 'pedalScale', label: 'PEDAL SIZE', def: 1, min: 0.8, max: 1.3, step: 0.05, unit: '×' },
] as const satisfies readonly TuneSpec[];

export type TouchTuneKey = (typeof TOUCH_TUNING_SPECS)[number]['key'];
export type TouchTuning = Record<TouchTuneKey, number>;

export interface TuningRegistryOptions {
  /** Storage key the changed values persist under (e.g. `'curbside.tune'`). */
  storageKey: string;
  /** Initial store; `load()` can change it. */
  store?: KeyValueStore | null;
}

export class TuningRegistry<K extends string = string> {
  readonly specs: readonly TuneSpec<K>[];
  readonly storageKey: string;
  /** The shipped constants. */
  readonly defaults: Readonly<Record<K, number>>;
  /** The live values every reader uses: the defaults unless tuning is enabled. */
  readonly values: Record<K, number>;
  /** What the player set (applied only while enabled). */
  private readonly chosen: Record<K, number>;
  private readonly spec = new Map<K, TuneSpec<K>>();
  private _enabled = false;
  private store: KeyValueStore | null;
  private readonly listeners: Array<() => void> = [];

  constructor(specs: readonly TuneSpec<K>[], opts: TuningRegistryOptions) {
    this.specs = specs;
    this.storageKey = opts.storageKey;
    this.store = opts.store ?? null;
    for (const s of specs) this.spec.set(s.key, s);
    this.defaults = Object.freeze(Object.fromEntries(specs.map((s) => [s.key, s.def])) as Record<K, number>);
    this.values = { ...this.defaults };
    this.chosen = { ...this.defaults };
  }

  /** `v` clamped to the key's range and snapped to its step (non-numbers give the default). */
  clamp(key: K, v: unknown): number {
    const s = this.spec.get(key)!;
    if (typeof v !== 'number' || !Number.isFinite(v)) return s.def;
    const snapped = s.min + Math.round((v - s.min) / s.step) * s.step;
    const c = Math.min(s.max, Math.max(s.min, snapped));
    // Rounded to the step's decimals: 0.1 + 0.2 shows as 0.3.
    return Number(c.toFixed(decimals(s.step)));
  }

  /** A stored object to values: unknown keys dropped, bad values defaulted, everything clamped. */
  sanitise(raw: unknown): Record<K, number> {
    const out: Record<K, number> = { ...this.defaults };
    if (!raw || typeof raw !== 'object') return out;
    const r = raw as Record<string, unknown>;
    for (const s of this.specs) if (s.key in r) out[s.key] = this.clamp(s.key, r[s.key]);
    return out;
  }

  /** Reads the stored values (kept as the player's choices; applied once enabled). */
  load(kv: KeyValueStore | null = this.store): void {
    this.store = kv;
    let raw: unknown = null;
    try {
      const text = kv?.getItem(this.storageKey);
      if (text) raw = JSON.parse(text);
    } catch {
      raw = null;
    }
    Object.assign(this.chosen, this.sanitise(raw));
    this.apply();
  }

  /** On while the tuning UI is available (a perf overlay, `?debug`). */
  setEnabled(on: boolean): void {
    if (on === this._enabled) return;
    this._enabled = on;
    this.apply();
  }

  get enabled(): boolean {
    return this._enabled;
  }

  /** The player's value for `key` (what a tuning sheet shows, even while disabled). */
  value(key: K): number {
    return this.chosen[key];
  }

  /** One step up (+1) or down (−1); returns the new value. */
  step(key: K, dir: 1 | -1): number {
    return this.set(key, this.chosen[key] + dir * this.spec.get(key)!.step);
  }

  set(key: K, v: number): number {
    this.chosen[key] = this.clamp(key, v);
    this.save();
    this.apply();
    return this.chosen[key];
  }

  /** Everything back to the shipped constants. */
  reset(): void {
    Object.assign(this.chosen, this.defaults);
    this.save();
    this.apply();
  }

  /** The values that differ from the defaults (for a report: these are the numbers to bake in). */
  changed(): Partial<Record<K, number>> {
    const out: Partial<Record<K, number>> = {};
    for (const s of this.specs) if (this.chosen[s.key] !== s.def) out[s.key] = this.chosen[s.key];
    return out;
  }

  /** One line for a report summary (`TUNE stickR 70 · aimR 60`, `TUNE defaults`). */
  summary(prefix = 'TUNE'): string {
    const c = this.changed();
    const parts = this.specs.filter((s) => s.key in c).map((s) => `${s.key} ${c[s.key]}`);
    return `${prefix} ${parts.length ? parts.join(' · ') : 'defaults'}${parts.length && !this._enabled ? ' (inactive)' : ''}`;
  }

  /** Called after any change to the live values (CSS sizes follow it). Returns an unsubscribe. */
  onChange(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** The value as a sheet shows it (`58 px`, `2.2`). */
  format(key: K, v = this.chosen[key]): string {
    const s = this.spec.get(key)!;
    return `${v.toFixed(decimals(s.step))}${s.unit ? ` ${s.unit}` : ''}`;
  }

  private apply(): void {
    Object.assign(this.values, this._enabled ? this.chosen : this.defaults);
    for (const cb of this.listeners) cb();
  }

  private save(): void {
    try {
      this.store?.setItem(this.storageKey, JSON.stringify(this.changed()));
    } catch {
      // Full or blocked storage: the values still hold for this session.
    }
  }
}

/** A registry of the virtual controller's touch-feel values (`TOUCH_TUNING_SPECS`) persisted under `storageKey`. */
export function createTouchTuning(storageKey: string, store: KeyValueStore | null = null): TuningRegistry<TouchTuneKey> {
  return new TuningRegistry<TouchTuneKey>(TOUCH_TUNING_SPECS, { storageKey, store });
}

function decimals(step: number): number {
  const t = String(step);
  const i = t.indexOf('.');
  return i < 0 ? 0 : t.length - i - 1;
}
