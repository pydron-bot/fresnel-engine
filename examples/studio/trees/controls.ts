import { family } from '../../../src/experimental/trees/kinds';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';

export const labels = {
  years: 'Age in years',
  height: 'Height',
  spread: 'Spread',
  lean: 'Lean',
  twist: 'Twist',
  limbs: 'Number of limbs',
  angle: 'Limb angle',
  droop: 'Droop',
  bare: 'Bare trunk',
  irregularity: 'Crown irregularity',
  leafSize: 'Leaf size',
  leaves: 'Leaf amount',
  variation: 'Leaf variation',
  fronds: 'Number of fronds',
  arch: 'Frond arch',
  skirt: 'Dry fronds below the crown',
  ribs: 'Ribs',
  arms: 'Arms',
  flowers: 'Flowers',
  phoneNear: 'Near triangles',
  phoneMiddle: 'Middle triangles',
  phoneFar: 'Far triangles',
  highNear: 'Near triangles',
  highMiddle: 'Middle triangles',
  highFar: 'Far triangles',
};
const groups: [string, RegExp][] = [
  ['Conifer', /^(pine|cypress)/],
  ['Palm', /palm/],
  ['Cactus', /^(saguaro|prickly_pear|barrel_cactus)/],
  ['Bush', /^bush/],
  ['Others', /^(trellis|bamboo)/],
];
/** The kinds as somebody would look for them, in groups. */
export function kinds() {
  const list = new Map<string, TreeRecipe['preset'][]>([['Broadleaf', []], ...groups.map(([g]) => [g, []] as [string, []])]);
  for (const kind of DesignedTree.kinds)
    list.get(groups.find(([, named]) => named.test(kind))?.[0] ?? 'Broadleaf')!.push(kind);
  return list;
}
export type Control = keyof typeof labels;
export const controls = Object.keys(labels) as Control[];
export const target = (k: Control) => /^(phone|high)/.test(k);
const whole = new Set<Control>(['years', 'limbs', 'angle', 'fronds', 'ribs', 'arms']);
export const step = (key: Control) => (whole.has(key) || target(key) ? 1 : key === 'height' ? 0.1 : 0.01);
export function value(key: Control, v: number) {
  if (key === 'height') return v.toFixed(1) + ' m';
  if (key === 'years') return v + ' yr';
  if (key === 'angle') return v + '°';
  if (key === 'lean' || key === 'twist' || key === 'droop') return Math.round((v * 180) / Math.PI) + '°';
  if (whole.has(key) || target(key)) return String(v);
  return Math.round(v * 100) + '%';
}
export function label(key: Control, preset: TreeRecipe['preset']) {
  const type = family(preset),
    branch = type === 'branch' || type === 'bough';
  switch (key) {
    case 'limbs':
    case 'angle':
    case 'droop':
    case 'bare':
    case 'irregularity':
      if (!branch) return;
      break;
    case 'arch':
    case 'fronds':
    case 'skirt':
      if (type !== 'frond') return;
      break;
    case 'ribs':
      if (type !== 'cactus' || preset === 'prickly_pear') return;
      break;
    case 'arms':
      if (preset !== 'saguaro') return;
      break;
    case 'flowers':
      if (type !== 'cactus') return;
      break;
    case 'leaves':
      if (!branch && type !== 'cane') return;
      break;
    case 'leafSize':
    case 'variation':
      if (type === 'cactus') return;
      break;
    case 'spread':
      if (preset === 'barrel_cactus') return;
      break;
  }
  return labels[key];
}
export function vary(tree: TreeRecipe, random = Math.random) {
  const result = { ...tree };
  for (const key of controls) {
    if (target(key) || !label(key, tree.preset)) continue;
    const [lo, hi] = DesignedTree.limits[key],
      delta = (random() - 0.5) * 0.14 * (hi - lo);
    result[key] = Math.max(
      lo,
      Math.min(hi, Number((Math.round((tree[key] + delta) / step(key)) * step(key)).toFixed(2))),
    );
  }
  return DesignedTree.recipe(result);
}
