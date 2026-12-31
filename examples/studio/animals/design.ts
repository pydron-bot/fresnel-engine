import {
  ANIMAL_COAT_PROFILES,
  CAT_PARAMS,
  COW_PARAMS,
  DEER_PARAMS,
  HORSE_PARAMS,
  RETRIEVER_PARAMS,
  SMALL_DOG_PARAMS,
  type AnimalParams,
} from '../../../src/experimental/animals';
import { parseGlb } from '../../../src/experimental/glb';
import { sable } from '../../from-pictures/sable';

export const breeds = {
  Dog: { 'Sable shepherd': sable, 'Golden retriever': RETRIEVER_PARAMS, Beagle: SMALL_DOG_PARAMS },
  Cat: {
    Shorthair: CAT_PARAMS,
    'Maine coon': {
      ...CAT_PARAMS,
      tailFluff: 1.8,
      cheekJowl: 0.7,
      earLength: CAT_PARAMS.earLength * 1.18,
      chestWidth: CAT_PARAMS.chestWidth * 1.21,
    },
  },
  Deer: {
    'White-tailed': DEER_PARAMS,
    'Roe deer': {
      ...DEER_PARAMS,
      antlerScale: 0.42,
      antlerSpread: 0.19,
      neckLength: DEER_PARAMS.neckLength * 0.83,
    },
  },
  Horse: {
    Bay: HORSE_PARAMS,
    'Draft horse': {
      ...HORSE_PARAMS,
      muscleFullness: 1.32,
      chestWidth: HORSE_PARAMS.chestWidth * 1.22,
      limbRadius: HORSE_PARAMS.limbRadius * 1.25,
      maneScale: 1.1,
    },
  },
  Cow: {
    Holstein: { ...COW_PARAMS, hornScale: 0 },
    Longhorn: { ...COW_PARAMS, hornScale: 1.35, dewlapScale: 0.72 },
  },
} satisfies Record<string, Record<string, AnimalParams>>;
export type Species = keyof typeof breeds;
export const sizes = { Near: 20000, Middle: 8500, Far: 3000 };
export const moves = ['Stand', 'Walk', 'Trot', 'Run', 'Sit', 'Sleep'] as const;
export const ages = ['Young', 'Adult', 'Senior'] as const;
export const patterns = ['Natural', 'Solid', 'Socks', 'Spots', 'Saddle', 'Stripes'] as const;
export type Design = {
  species: Species;
  breed: string;
  age: (typeof ages)[number];
  size: number;
  color: number;
  accent: number;
  pattern: (typeof patterns)[number];
  detail: keyof typeof sizes;
  motion: (typeof moves)[number];
};
function breedOf(species: Species, breed: string) {
  const list: Record<string, AnimalParams> = breeds[species];
  if (!list || !Object.hasOwn(list, breed)) throw Error('Choose a breed for the selected species.');
  return list[breed];
}
export function start(species: Species = 'Dog', breed = Object.keys(breeds[species])[0]): Design {
  const coat = ANIMAL_COAT_PROFILES[breedOf(species, breed).coat];
  return {
    species,
    breed,
    age: 'Adult',
    size: 1,
    color: coat.main,
    accent: coat.dark,
    pattern: 'Natural',
    detail: 'Middle',
    motion: 'Walk',
  };
}
export function parameters(d: Design): AnimalParams {
  const b = breedOf(d.species, d.breed);
  if (d.age !== 'Young') return b;
  return {
    ...b,
    headWidth: b.headWidth * 1.16,
    headHeight: b.headHeight * 1.16,
    snoutLength: b.snoutLength * 0.84,
    earLength: b.earLength * 1.13,
    antlerScale: 0,
    hornScale: 0,
    limbRadius: b.limbRadius * 1.09,
    trunkLength: b.trunkLength * 0.93,
  };
}
export const scaleOf = (d: Design) => d.size * (d.age === 'Young' ? 0.65 : 1);
export function readAnimal(bytes: ArrayBuffer): Design {
  const asset = parseGlb(bytes).doc.asset as {
    generator?: string;
    extras?: { fresnelAnimal?: Design & { version: number } };
  };
  const data = asset.extras?.fresnelAnimal;
  if (
    asset.generator !== 'Fresnel Animals' ||
    !data ||
    data.version !== 1 ||
    typeof data.species !== 'string' ||
    !Object.hasOwn(breeds, data.species) ||
    typeof data.breed !== 'string' ||
    !Object.hasOwn(breeds[data.species], data.breed) ||
    !ages.includes(data.age) ||
    !patterns.includes(data.pattern) ||
    typeof data.detail !== 'string' ||
    !Object.hasOwn(sizes, data.detail) ||
    !moves.includes(data.motion) ||
    !Number.isFinite(data.size) ||
    data.size < 0.5 ||
    data.size > 1.8 ||
    [data.color, data.accent].some((v) => !Number.isInteger(v) || v < 0 || v > 0xffffff)
  )
    throw Error('Choose a GLB saved in the Animal designer.');
  const { species, breed, age, size, color, accent, pattern, detail, motion } = data;
  return { species, breed, age, size, color, accent, pattern, detail, motion };
}
