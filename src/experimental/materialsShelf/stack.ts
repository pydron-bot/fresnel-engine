import { canonicalFinish, type Finish } from './pictures';
import { getMaterialRecipe, type MaterialLayerSettings } from './recipes';
import { computeWeatheringProfile } from '../weathering/rules';

export const masks = ['above', 'corners', 'edges', 'height', 'noise', 'paint'] as const;
export type Mask = (typeof masks)[number];
export const brushSize = 32;
export interface Stratum {
  recipe: string;
  finish?: Finish;
  amount: number;
  scale: number;
  mask: Mask;
  hidden?: boolean;
  /** A four-bit coverage map in row-major order, top left first. */
  paint?: string;
}
export function canonicalStack(value: unknown): Stratum[] {
  if (!Array.isArray(value) || value.length > 3)
    throw Error('Use at most four materials including the base.');
  return value.map((s) => {
    if (
      !s ||
      typeof s !== 'object' ||
      Array.isArray(s) ||
      Object.keys(s).some(
        (k) => !['recipe', 'finish', 'amount', 'scale', 'mask', 'hidden', 'paint'].includes(k),
      ) ||
      !Number.isFinite(s.amount) ||
      s.amount < 0 ||
      s.amount > 1 ||
      !Number.isFinite(s.scale) ||
      s.scale < 0.1 ||
      s.scale > 10 ||
      !masks.includes(s.mask) ||
      (s.hidden !== undefined && typeof s.hidden !== 'boolean') ||
      (s.paint !== undefined &&
        (typeof s.paint !== 'string' || s.paint.length !== brushSize ** 2 || /[^a-f0-9]/i.test(s.paint)))
    )
      throw Error('Invalid material stack');
    return {
      recipe: getMaterialRecipe(s.recipe).id,
      amount: s.amount,
      scale: s.scale,
      mask: s.mask,
      ...(s.hidden ? { hidden: true } : {}),
      ...(s.paint ? { paint: s.paint } : {}),
      ...(s.finish === undefined ? {} : { finish: canonicalFinish(s.finish) }),
    };
  });
}
export function visibleStack(stack: Stratum[] | undefined, phone: boolean) {
  return (stack ?? []).filter((s) => !s.hidden && s.amount > 0).slice(0, phone ? 1 : 3);
}
export function weathered(layers: MaterialLayerSettings, years = 0) {
  if (!years) return layers;
  const age = computeWeatheringProfile(years);
  return {
    ...layers,
    wear: 1 - (1 - layers.wear) * (1 - age.rust * 0.65),
    dust: 1 - (1 - layers.dust) * (1 - age.dust),
  };
}
export function stroke(map: string | undefined, x: number, y: number, radius: number, erase: boolean) {
  const size = brushSize,
    bytes = (map ?? '0'.repeat(size * size)).split('');
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      const f = Math.max(0, Math.min(1, radius + 0.5 - Math.hypot(x - col - 0.5, y - row - 0.5)));
      if (!f) continue;
      const n = row * size + col;
      bytes[n] = Math.round(parseInt(bytes[n], 16) * (1 - f) + (erase ? 0 : 15) * f).toString(16);
    }
  return bytes.join('');
}
const layer = (recipe: string, mask: Mask, amount = 1, scale = 1): Stratum => ({
  recipe,
  mask,
  amount,
  scale,
});
export const stackExamples = [
  {
    name: 'Old pickup',
    recipe: 'paint_plain',
    years: 42,
    stack: [layer('rust', 'edges'), layer('steel', 'noise', 0.73, 2)],
  },
  {
    name: 'Harbor wall',
    recipe: 'concrete',
    years: 52,
    stack: [layer('leaves', 'corners'), layer('copper_patina', 'noise', 0.72)],
  },
  { name: 'Snowy bench', recipe: 'wood_oiled', years: 4, stack: [layer('snow', 'above')] },
  {
    name: 'Painted door',
    recipe: 'wood_raw',
    years: 8,
    stack: [layer('wood_painted', 'height'), layer('steel', 'edges', 0.76)],
  },
];
