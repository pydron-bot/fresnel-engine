import { canonicalFinish, type Finish } from './pictures';
import { getMaterialRecipe, DEFAULT_LAYER_SETTINGS, type MaterialLayerSettings } from './recipes';

/** Empty part covers the object. More specific entries override it by mesh path and slot. */
export interface Coat {
  part: string;
  recipe: string;
  layers: MaterialLayerSettings;
  finish?: Finish;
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
      const { id } = getMaterialRecipe(c.recipe);
      const layers = { ...DEFAULT_LAYER_SETTINGS };
      if (
        !c.layers ||
        Object.keys(c.layers).length !== 4 ||
        Object.keys(c).length !== (c.finish === undefined ? 3 : 4)
      )
        throw Error('Invalid material layers');
      for (const key of Object.keys(layers) as (keyof MaterialLayerSettings)[]) {
        const v = c.layers[key];
        if (!Number.isFinite(v) || v < 0 || v > 1) throw Error('Invalid material layer ' + key);
        layers[key] = v;
      }
      return {
        part: c.part,
        recipe: id,
        layers,
        ...(c.finish === undefined ? {} : { finish: canonicalFinish(c.finish) }),
      };
    })
    .sort((a, b) => (a.part < b.part ? -1 : a.part > b.part ? 1 : 0));
}
export function coatChange(before: Coat[] = [], part: string, coat?: Coat) {
  const next = part ? before.filter((c) => c.part !== part) : [];
  if (coat) next.push({ ...coat, part });
  return next.length ? canonicalCoats(next) : undefined;
}
