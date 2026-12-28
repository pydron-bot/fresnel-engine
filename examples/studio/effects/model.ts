import saved from './campfire-v1.json';
import { CAMPFIRE_EFFECT, EFFECT_PRESETS } from '../../../src/experimental/effects/presets';
import { validateEffectFile, type EffectFile, type EmitterSpec } from '../../../src/experimental/effects/format';
import { SeededRandom } from '../../../src/core/random';

export const campfire = () => structuredClone(CAMPFIRE_EFFECT);
// Keep the original Job 62 recipe available for saved scenes and JSON files.
export const originalCampfire = saved as unknown as EffectFile;
export const starters = Object.values(EFFECT_PRESETS);
export function template(f: EffectFile) {
  if (f.id === 'campfire' && f.description === originalCampfire.description) return originalCampfire;
  const preset = starters.find((s) => s.id === f.id);
  if (!preset) throw Error('Unknown effect preset');
  return preset;
}
export const ceiling = (index: number, file: EffectFile = CAMPFIRE_EFFECT) =>
  Math.max(...template(file).emitters[index].size.keys.map((k) => k.v)) * 2;
export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const bounded = (x: number, max: number) => Number.isFinite(x) && x >= 0 && x <= max;
export type Track = 'size' | 'color';

function shapeEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false;
  const aa = a as Record<string, unknown>,
    bb = b as Record<string, unknown>;
  return (
    Object.keys(aa).length === Object.keys(bb).length &&
    Object.keys(aa).every((key) => Object.hasOwn(bb, key) && shapeEqual(aa[key], bb[key]))
  );
}

/** Accept the shipped starters and changes to their controls only. Never let
 * an imported scene substitute unbounded particle counts, spawn graphs or force fields. */
export function readFire(raw: unknown): EffectFile {
  const fail = () => {
    throw Error('Open a preset or effect saved by this designer.');
  };
  if (!validateEffectFile(raw).ok) fail();
  const file = raw as EffectFile;
  const starter = template(file);
  if (file.emitters.length !== starter.emitters.length) fail();
  const expected: EffectFile = {
    ...starter,
    emitters: starter.emitters.map((base, i) => {
      const e = file.emitters[i];
      if (e.behaviors.length !== base.behaviors.length) fail();
      const check = (list: readonly { t: number }[], n: number) => {
        if (
          !Array.isArray(list) ||
          list.length !== n ||
          list[0].t !== 0 ||
          list[n - 1].t !== 1 ||
          list.some((p, j) => !bounded(p.t, 1) || (j && p.t - list[j - 1].t < 0.01999))
        )
          fail();
      };
      check(e.size.keys, base.size.keys.length);
      check(e.color.stops, base.color.stops.length);
      return {
        ...base,
        size: {
          ...base.size,
          keys: e.size.keys.map(({ t, v }) => {
            if (!bounded(v, ceiling(i, file))) fail();
            return { t, v };
          }),
        },
        color: {
          ...base.color,
          stops: e.color.stops.map(({ t, rgb }) => {
            if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every((c) => bounded(c, 8))) fail();
            return { t, rgb };
          }),
        },
        behaviors: base.behaviors.map((b, j) =>
          typeof e.behaviors[j].enabled === 'boolean' ? { ...b, enabled: e.behaviors[j].enabled } : b,
        ),
      };
    }),
  };
  if (!shapeEqual(expected, file)) fail();
  return structuredClone(expected);
}

export function update(file: EffectFile, index: number, fn: (e: EmitterSpec) => EmitterSpec): EffectFile {
  return { ...file, emitters: file.emitters.map((e, i) => (i === index ? fn(e) : e)) };
}
export function move(file: EffectFile, index: number, track: Track, j: number, t: number, v: number) {
  return update(file, index, (e) => {
    const list = track === 'size' ? e.size.keys : e.color.stops;
    const time =
      j === 0 || j === list.length - 1 ? list[j].t : clamp(t, list[j - 1].t + 0.02, list[j + 1].t - 0.02);
    return track === 'size'
      ? {
          ...e,
          size: {
            ...e.size,
            keys: e.size.keys.map((k, i) => (i === j ? { t: time, v: clamp(v, 0, ceiling(index, file)) } : k)),
          },
        }
      : { ...e, color: { ...e.color, stops: e.color.stops.map((k, i) => (i === j ? { ...k, t: time } : k)) } };
  });
}
export function roll(file: EffectFile, index: number, seed: number) {
  const rng = new SeededRandom(seed);
  return update(file, index, (e) => ({
    ...e,
    size: {
      ...e.size,
      keys: e.size.keys.map((k, j) => ({
        ...k,
        v: template(file).emitters[index].size.keys[j].v * rng.range(0.4, 1.85),
      })),
    },
    color: {
      ...e.color,
      stops: e.color.stops.map((k, j) => {
        const [r, g, b] = template(file).emitters[index].color.stops[j].rgb;
        const tint = rng.range(0.15, 1);
        return {
          ...k,
          rgb: [r * tint, Math.min(8, g * rng.range(0.6, 1.4)), Math.min(8, b + r * (1 - tint))] as const,
        };
      }),
    },
  }));
}

/** Coalesce all changes between pointer down and up into a single undo. */
export class History {
  private past: EffectFile[] = [];
  private start?: EffectFile;
  constructor(public file: EffectFile) {}
  get canUndo() {
    return !!this.past.length;
  }
  begin() {
    this.start ??= this.file;
  }
  change(next: EffectFile) {
    this.begin();
    this.file = next;
  }
  commit() {
    if (this.start && !shapeEqual(this.file, this.start)) {
      this.past.push(this.start);
      if (this.past.length > 50) this.past.shift();
    }
    this.start = undefined;
  }
  cancel() {
    if (this.start) this.file = this.start;
    this.start = undefined;
  }
  undo() {
    this.cancel();
    this.file = this.past.pop() ?? this.file;
  }
}
