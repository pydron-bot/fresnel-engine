/**
 * Types for multi-material skin micro-detail (`src/materials/`) and static prop parallax depth.
 * Zero Three.js or DOM imports.
 */

/** Shared tileable fine-relief material library (4x2 atlas). */
export type SkinMaterialKind =
  | 'knit'
  | 'canvas'
  | 'leather'
  | 'skin_pores'
  | 'short_fur'
  | 'worn_wood'
  | 'cast_iron'
  | 'brushed_metal';

export const SKIN_MATERIAL_KINDS: readonly SkinMaterialKind[] = [
  'knit',
  'canvas',
  'leather',
  'skin_pores',
  'short_fur',
  'worn_wood',
  'cast_iron',
  'brushed_metal',
] as const;

export interface SkinMaterialPreset {
  readonly kind: SkinMaterialKind;
  readonly label: string;
  /** Atlas cell index in the 4x2 shared tile sheet (col = idx % 4, row = floor(idx / 4)). */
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

/** Packed 4x2 shared tile sheet buffer: RGBA = (nx, ny, roughnessDelta, height). */
export interface TileSheetData {
  /** Number of columns in the atlas (4). */
  readonly cols: number;
  /** Number of rows in the atlas (2). */
  readonly rows: number;
  /** Pixel width and height of one square tile (e.g. 256). */
  readonly tileSize: number;
  /** Total atlas width (`cols * tileSize`). */
  readonly width: number;
  /** Total atlas height (`rows * tileSize`). */
  readonly height: number;
  /** Packed RGBA8 buffer (`width * height * 4`). */
  readonly rgba: Uint8Array;
}

/** Normalized 4-channel material weight map (`width * height * 4`, RGBA sums to 255). */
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
