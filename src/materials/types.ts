/**
 * Types for multi-material skin micro-detail (`src/materials/`) and static prop parallax depth.
 * Zero Three.js or DOM imports.
 */

/** Shared tileable fine-relief material library (DataArrayTexture layers + virtual `'none'` slot). */
export type SkinMaterialKind =
  | 'knit'
  | 'canvas'
  | 'leather'
  | 'skin_pores'
  | 'short_fur'
  | 'worn_wood'
  | 'cast_iron'
  | 'brushed_metal'
  | 'painted_metal'
  | 'none';

/** Active texture-array layer kinds (indices `0..8`, 9 layers total in `DataArrayTexture`). */
export type SkinMaterialLayerKind = Exclude<SkinMaterialKind, 'none'>;

export const SKIN_MATERIAL_KINDS: readonly SkinMaterialLayerKind[] = [
  'knit',
  'canvas',
  'leather',
  'skin_pores',
  'short_fur',
  'worn_wood',
  'cast_iron',
  'brushed_metal',
  'painted_metal',
] as const;

export interface SkinMaterialPreset {
  readonly kind: SkinMaterialKind;
  readonly label: string;
  /** Array texture layer index (`-1` for `'none'`, which applies zero relief). */
  readonly tileIndex: number;
  /** Default physical repeat size in metres across the body or prop surface. */
  readonly tileMeters: number;
  /** Default tangent-space normal perturbation strength (0..1.5). */
  readonly normalStrength: number;
  /** Default signed roughness offset applied where weight = 1 (-0.35..+0.35). */
  readonly roughnessDelta: number;
  /** Default parallax relief scale when used on rigid props with deep relief. */
  readonly reliefDepth: number;
}

export interface SkinMaterialSlot {
  readonly kind: SkinMaterialKind;
  /** Physical tile size in metres (overrides preset default). */
  readonly tileMeters?: number;
  /** Tangent-space normal perturbation strength (overrides preset default). */
  readonly normalStrength?: number;
  /** Signed roughness delta (overrides preset default). */
  readonly roughnessDelta?: number;
}

/**
 * Multi-layer tileable relief buffer backing a `THREE.DataArrayTexture`:
 *   - `layers` contiguous square RGBA8 slices (`width = height = tileSize`, `depth = layers`)
 *   - Texel format: `(nx, ny, roughnessDelta, height)` in GLB green-up tangent space
 *   - No atlas packing -> repeat wrapping and hardware mipmaps NEVER bleed neighboring materials!
 */
export interface TileSheetData {
  readonly layers: number;
  readonly tileSize: number;
  readonly width: number;
  readonly height: number;
  /** Tightly packed RGBA8 buffer (`tileSize * tileSize * layers * 4`). */
  readonly rgba: Uint8Array;
}

/** Normalized 4-channel material weight map (`width * height * 4`, RGBA sums to exactly 255). */
export interface WeightMapData {
  readonly width: number;
  readonly height: number;
  readonly slots: readonly [SkinMaterialKind, SkinMaterialKind, SkinMaterialKind, SkinMaterialKind];
  readonly rgba: Uint8Array;
}

/** Result of baking fine material detail directly into a model's 2048 normal & ORM maps. */
export interface BakedDetailResult {
  readonly size: number;
  readonly normalRgba: Uint8Array;
  readonly ormRgba: Uint8Array | null;
}
