import type { TreeRecipe } from './grow';
import { family } from './kinds';

// Years to mature height, then onset of dieback. These are art controls,
// not growth estimates for plantings in a particular climate.
const curves: Record<string, [number, number]> = {
  oak: [65, 80],
  ash: [48, 76],
  pine: [52, 82],
  aspen: [32, 62],
  bush: [10, 46],
  trellis: [7, 36],
  weeping_willow: [29, 55],
  lombardy_poplar: [29, 52],
  birch: [31, 54],
  cypress: [61, 86],
  umbrella_acacia: [46, 74],
  cherry_blossom: [28, 55],
  baobab: [83, 91],
  coconut_palm: [58, 80],
  date_palm: [65, 82],
  fan_palm: [52, 80],
  saguaro: [100, 98],
  barrel_cactus: [53, 80],
  prickly_pear: [15, 54],
  bamboo: [5, 30],
};
const unit = (v: number) => Math.min(1, Math.max(0, v));

export function development({ preset, years }: TreeRecipe) {
  const [maturity, ageing] = curves[preset] ?? curves[preset.split('_')[0]];
  const t = unit(years / maturity);
  const old = unit((years - ageing) / Math.min(21, 100 - ageing));
  const familyName = family(preset);
  const height =
    familyName === 'frond'
      ? 0.072 + 0.928 * t ** 0.89
      : preset === 'saguaro'
        ? 0.006 + 0.994 * t ** 1.45
        : (1 - Math.exp(-2.48 * t)) / (1 - Math.exp(-2.48));
  return {
    height,
    t,
    old,
    width: 0.38 + 0.62 * Math.sqrt(t) + 0.09 * old,
    girth:
      familyName === 'frond' ? (0.75 + 0.25 * unit(years / 10)) / height : 0.55 + 0.45 * Math.sqrt(t) + 0.28 * old,
    // A twig is larger relative to a sapling than to a full tree.
    leafScale: 1 + 0.48 * (1 - t) ** 2,
    limbs: unit(t * 1.17),
  };
}

// Use integer slot keys instead of array offsets so a new sibling never
// changes an existing limb's stream. Each ancestor owns up to 254 forks.
export const child = (parent: number, index: number) => parent * 256 + index + 1;
