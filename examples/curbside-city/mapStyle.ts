/**
 * Curbside map styling data: the Low Key / Northridge cottage wall & roof palettes (`lowKey.ts`) indexed
 * by a lot's `wall` / `roof` fields, passed to the engine's `MapCityBuilder` and the visual-parity builder.
 */
import type { MapCityBuilderOptions } from '../../src/kits/urban/index';

export const ISLAND_WALL_PALETTE: readonly number[] = [
  0xf4c7b8, 0xf7e3a1, 0xb9e4d0, 0xa9d2ef, 0xf2b5c9, 0xefe9dc,
  0xd9c2ef, 0xf6d0a0, 0xc9e8a8, 0xffffff, 0xe5d3b3, 0x9fd8e0,
];
export const ISLAND_ROOF_PALETTE: readonly number[] = [
  0x8b9096, 0xb45a3c, 0x6d4c3d, 0x5f8f8a, 0xa7a49b, 0x7e5a44, 0x4f6a7a, 0xc0b8a8,
];

/** `MapCityBuilder` options for every Curbside map. */
export const CURBSIDE_MAP_STYLE: MapCityBuilderOptions = {
  lotWallPalette: ISLAND_WALL_PALETTE,
  /**
   * 6.8.0: the original's asphalt, `srgb(0.30, 0.31, 0.33)` (linear 0.071, 0.076, 0.087; `roadMarksGlsl.ts` asphalt), is
   * twice the builder's texture's mean (0.035, 0.037, 0.043): its roads read pale lavender-grey, not near black.
   */
  asphaltGain: 2,
  // The original's paving, ported 1:1, paves every map (`island/islandPaving.ts`).
  skipPaving: true,
  skipCityZones: true,
  // The piers are the original's island buildings' boxes, the boats its models (`island/islandModels.ts`).
  skipWaterfront: true,
  // The graph maps' ground is the original's (`island/islandGround.ts`); the City keeps its paved plane.
  skipGround: true,
  // The props as the original draws them: forest.glb's and props.glb's own paints, at the map's scale.
  propModelPaints: true,
};
