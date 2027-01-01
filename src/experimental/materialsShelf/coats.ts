import { canonicalStack, type Stratum } from './stack';
import { canonicalFinish, type Finish } from './pictures';
import { getMaterialRecipe, DEFAULT_LAYER_SETTINGS, type MaterialLayerSettings } from './recipes';

/** Empty part covers the object. More specific entries override it by mesh path and slot. */
export interface Coat {
  part: string;
  recipe: string;
  layers: MaterialLayerSettings;
  finish?: Finish;
  /** View-dependent edge light on the completed surface, after blending. Absent when disabled. */
  rim?: { color: string; strength: number; exponent: number };
  stack?: Stratum[];
  years?: number;
  baked?: 'box' | 'uv';
  /** Slots restored to their imported material under a whole-object coat. */
  original?: string[];
}
export function canonicalCoats(value: unknown): Coat[] {
  if (!Array.isArray(value) || value.length > 1024) throw Error('Invalid material assignments');
  const seen = new Set<string>();
  return value
    .map((c) => {
      if (
        !c ||
        typeof c.part !== 'string' ||
        c.part.length > 512 ||
        (c.part !== '' && !/^\d+(?:\.\d+)*:\d+$/.test(c.part)) ||
        seen.has(c.part)
      )
        throw Error('Invalid or duplicate material part');
      seen.add(c.part);
      if (c.years !== undefined && (!Number.isFinite(c.years) || c.years < 0 || c.years > 80))
        throw Error('Invalid material age');
      if (c.baked !== undefined && (!['box', 'uv'].includes(c.baked) || !c.finish?.images?.color))
        throw Error('Invalid baked material');
      const rim = c.rim;
      if (rim !== undefined && (
        !rim || typeof rim !== 'object' || Array.isArray(rim) || Object.keys(rim).length !== 3 ||
        typeof rim.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(rim.color) ||
        !Number.isFinite(rim.strength) || rim.strength < 0 || rim.strength > 4 ||
        !Number.isFinite(rim.exponent) || rim.exponent < 0.5 || rim.exponent > 10
      )) throw Error('Invalid rim light');
      const stack = c.stack === undefined ? [] : canonicalStack(c.stack);
      const { id } = getMaterialRecipe(c.recipe);
      const layers = { ...DEFAULT_LAYER_SETTINGS };
      if (
        !c.layers ||
        Object.keys(c.layers).length !== 4 ||
        Object.keys(c).length !==
          3 +
            Number(c.finish !== undefined) +
            Number(rim !== undefined) +
            Number(c.original !== undefined) +
            Number(c.stack !== undefined) +
            Number(c.years !== undefined) +
            Number(c.baked !== undefined)
      )
        throw Error('Invalid material layers');
      for (const key of Object.keys(layers) as (keyof MaterialLayerSettings)[]) {
        const v = c.layers[key];
        if (!Number.isFinite(v) || v < 0 || v > 1) throw Error('Invalid material layer ' + key);
        layers[key] = v;
      }
      if (
        c.original !== undefined &&
        (c.part !== '' ||
          !Array.isArray(c.original) ||
          c.original.length > 1024 ||
          c.original.some(
            (v: unknown) => typeof v !== 'string' || v.length > 512 || !/^\d+(?:\.\d+)*:\d+$/.test(v),
          ) ||
          new Set(c.original).size !== c.original.length)
      )
        throw Error('Invalid original material slots');
      return {
        part: c.part,
        ...(c.original?.length ? { original: [...c.original].sort() } : {}),
        recipe: id,
        ...(rim ? { rim: { color: rim.color.toLowerCase(), strength: rim.strength, exponent: rim.exponent } } : {}),
        ...(stack.length ? { stack } : {}),
        ...(c.years ? { years: c.years } : {}),
        ...(c.baked ? { baked: c.baked } : {}),
        layers,
        ...(c.finish === undefined ? {} : { finish: canonicalFinish(c.finish) }),
      };
    })
    .sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
}
export function coatChange(before: Coat[] = [], part: string, coat?: Coat) {
  const next = part ? before.filter((c) => c.part !== part) : [];
  const whole = next.findIndex((c) => !c.part);
  if (whole >= 0) {
    const original = new Set(next[whole].original);
    if (coat) original.delete(part);
    else original.add(part);
    const updated = { ...next[whole] };
    if (original.size) updated.original = [...original];
    else delete updated.original;
    next[whole] = updated;
  }
  if (coat) {
    const copy = { ...coat, part };
    delete copy.original;
    next.push(copy);
  }
  return next.length ? canonicalCoats(next) : undefined;
}
