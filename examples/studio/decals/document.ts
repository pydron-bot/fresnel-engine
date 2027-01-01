import {
  parsePlacedDecalFile,
  type PlacedDecalFile,
  type PlacedDecalSpec,
} from '../../../src/experimental/decals/schema';

export type Mark = PlacedDecalSpec;
export type Marks = PlacedDecalFile;

export const titles = [
  'Window runoff', 'Pipe leak', 'Plaster split', 'Bolt rust', 'Moss', 'Salt bloom',
  'Asphalt crack', 'Road patch', 'Oil spots', 'Manhole ring', 'Gum', 'Tire scuff',
  'Straight', 'Right turn', 'Crossing', 'Lane lines', 'Yield', 'Hatching',
  'Peak poster', 'Fish poster', 'Fruit stickers', 'Chalk rocket', 'Chalk flower', 'Spray wave',
];
export const keys = titles.map((name) => name.toLowerCase().replaceAll(' ', '_'));
export const sizes = [
  2, 1.2, 1, 0.45, 2, 1.5, 2, 2.5, 1.3, 1, 0.45, 2, 3, 3, 4, 3, 2, 3, 1, 0.9, 0.32, 1.3, 0.8, 2,
];

// A project is portable. Neither the player nor the inspector should fetch
// arbitrary image URLs from an imported world.
export function readMarks(input: unknown) {
  const file = parsePlacedDecalFile(input);
  const kinds = new Set(file.atlas.entries.map((e) => e.id));
  for (const image of file.images ?? []) {
    if (kinds.has(image.id)) throw Error('Two decal pictures have the same ID.');
    kinds.add(image.id);
  }
  for (const pic of [file.atlas, ...(file.images ?? [])]) {
    for (const data of [pic.albedo, pic.normal, pic.roughness]) {
      if (data != null && !/^data:image\/(webp|png|jpeg);base64,/i.test(data))
        throw Error('Decal pictures must be embedded in the world.');
    }
  }
  for (const mark of file.decals) {
    if (![mark.wear, mark.opacity, mark.layer].every(Number.isFinite)) throw Error('Check the decal settings.');
  }
  return file;
}

/** Deterministic offsets in the hit plane. Raycast each sample again before
 * committing it, so marks at the end of a wall do not hang in mid-air. */
export function scatter(seed: number, diameter: number) {
  let state = seed >>> 0;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  return [-2, -1, 0, 1, 2].map((i) => ({
    x: diameter * (i * 0.86 + (random() - 0.5) * 0.3),
    y: diameter * (random() - 0.5) * 0.8,
    turn: (random() - 0.5) * 0.5,
    scale: 0.55 + random() * 0.45,
    seed: Math.floor(random() * 0x7fffffff),
  }));
}
