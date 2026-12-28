import { measured, metricLimits } from '../../../src/experimental/buildings/metric';
import { authorLimits, rollDesign, type Design } from '../../../src/experimental/buildings/parcel';
import { cottageLimits, sample } from '../../../src/experimental/buildings/layout';
import type { Recipe, Plan } from './asset';

export const fields = {
  cottage: ['rise', 'overhang', 'wear'],
  keys: ['pitch', 'porch', 'palette', 'wear'],
  shop: ['awning', 'palette', 'wear'],
  tower: ['glass', 'setbacks', 'base', 'machines', 'wear'],
  stone: ['glass', 'setbacks', 'base', 'machines'],
  brick: ['palette', 'machines'],
  apartments: ['palette', 'machines', 'wear'],
  motel: ['porch','palette','wear'],
  fuel: ['palette','wear'],
  diner: ['awning','palette','wear'],
  hotel: ['palette','wear'],
  row: ['palette','wear'],
  church: ['pitch','palette','wear'],
  cabin: ['porch','pitch','palette','wear'],
  garage: [],
  factory: ['pitch', 'chimneys', 'docks', 'tanks', 'yard', 'shed', 'office', 'hall', 'wear'],
} as const;

export function controls(r: Recipe) {
  const keys = [
    'width',
    'depth',
    ...(r.kind === 'factory' ? [] : ['floors']),
    r.kind === 'cottage' ? 'floorHeight' : 'storey',
    'bays',
    ...fields[r.kind],
  ];
  const bounds: Record<string, readonly number[]> =
    r.kind === 'cottage' ? { ...cottageLimits, ...metricLimits('cottage') } : authorLimits(r.kind);
  return keys.filter((key) => bounds[key][0] !== bounds[key][1]).map((key) => ({ key, bounds: bounds[key] }));
}
export function roll(plan: Plan, locks: Set<string>, seed: number): Plan {
  const r = plan.recipe;
  if (r.kind !== 'cottage')
    return { ...plan, recipe: rollDesign(measured(r), new Set([...locks] as (keyof Design)[]), seed) };
  const next = { ...r };
  for (const [i, [key, [lo, hi, step]]] of Object.entries(cottageLimits).entries()) {
    if (!locks.has(key))
      Object.assign(next, {
        [key]: Number((lo + step * Math.floor(sample(seed, i) * (1 + Math.round((hi - lo) / step)))).toFixed(3)),
      });
  }
  if (!locks.has('pattern'))
    next.pattern = (['braces', 'plain', 'cross'] as const)[Math.floor(3 * sample(seed, 21))];
  if (!locks.has('chimney')) next.chimney = sample(seed, 22) < 0.5;
  return { ...plan, recipe: measured(next, locks, 'bays') };
}
