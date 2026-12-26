// Mature heights are in metres. The structural families use different growth rules.
export const kinds = {
  weeping_willow: [12, 674, 'bough'],
  lombardy_poplar: [21, 817, 'bough'],
  birch: [12, 398, 'bough'],
  cypress: [16, 948, 'bough'],
  umbrella_acacia: [8, 212, 'bough'],
  cherry_blossom: [6, 42, 'bough'],
  baobab: [13, 598, 'bough'],
  coconut_palm: [14, 650, 'frond'],
  date_palm: [12, 202, 'frond'],
  fan_palm: [10, 533, 'frond'],
  saguaro: [7, 287, 'cactus'],
  prickly_pear: [2, 205, 'cactus'],
  barrel_cactus: [1, 77, 'cactus'],
  bamboo: [8, 125, 'cane'],
} as const;
export type Kind = keyof typeof kinds;
export const special = (s: string): s is Kind => Object.hasOwn(kinds, s);
export const family = (s: string) => (special(s) ? kinds[s][2] : 'branch');

/** What a preset is called where its size does not matter. */
export const species = (preset: string) => (special(preset) ? preset : preset.split('_')[0]);

/** The first flush has individual leaves or small compound leaves. */
export const seedling = (preset: string, years: number) =>
  years === 1 && ['ash', 'aspen', 'bush', 'oak'].includes(species(preset));
