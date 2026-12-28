/**
 * Pure TypeScript types and Studio layout metadata for rule-based interior furnishings
 * (`src/experimental/furnishings/types.ts`).
 *
 * Shared convention for ALL 30 items (matches `src/experimental/buildings/rooms.ts`):
 *   - Origin at centre of footprint (`x = 0, z = 0`), base resting on `y = 0`
 *   - Front faces local `+Z` (back against `-Z`)
 *   - Clear approach distance in front (`clearanceFrontM`) in metres
 *
 * Zero Three.js / DOM imports — safe in Node tests, workers, Studio designers, and runtime rooms.
 */

export const FURNISHING_KINDS = [
  'booth',
  'counter',
  'stool',
  'table',
  'chair',
  'coffee_machine',
  'pie_case',
  'menu_board',
  'bed',
  'night_table',
  'lamp',
  'television',
  'curtain',
  'rug',
  'bath',
  'sink',
  'toilet',
  'stove',
  'refrigerator',
  'shelves',
  'cupboard',
  'till',
  'desk',
  'sofa',
  'wardrobe',
  'plates_and_cups',
  'bottles',
  'boxes',
  'plants',
  'pictures',
] as const;

export type FurnishingKind = (typeof FURNISHING_KINDS)[number];
export type FurnishingLod = 'close' | 'mid' | 'far';
export type FurnishSoundMaterial = 'wood' | 'metal' | 'fabric' | 'ceramic' | 'glass' | 'plastic' | 'stone';
export type WallContact = 'back' | 'side' | 'free' | 'wall' | 'top';

export interface FurnishingLayoutSpec {
  readonly kind: FurnishingKind;
  /** Nominal `[width, depth, height]` in metres (`+Z` front, `-Z` back, `y = 0` base). */
  readonly footprint: readonly [number, number, number];
  readonly wallContact: WallContact;
  /** Clear walkable/usable space required in front (`+Z` or aisle side), in metres. */
  readonly clearanceFrontM: number;
}

/**
 * Shared placement specs for ALL 30 items (aligned with Studio `rooms.ts` footprints & clearances).
 */
export const FURNISHING_LAYOUT_SPECS: Readonly<Record<FurnishingKind, FurnishingLayoutSpec>> = {
  booth: { kind: 'booth', footprint: [1.32, 1.88, 1.08], wallContact: 'side', clearanceFrontM: 0.95 },
  counter: { kind: 'counter', footprint: [2.40, 0.74, 1.08], wallContact: 'free', clearanceFrontM: 0.95 },
  stool: { kind: 'stool', footprint: [0.46, 0.46, 1.06], wallContact: 'free', clearanceFrontM: 0.90 },
  table: { kind: 'table', footprint: [1.20, 0.78, 0.75], wallContact: 'free', clearanceFrontM: 0.80 },
  chair: { kind: 'chair', footprint: [0.46, 0.48, 0.86], wallContact: 'free', clearanceFrontM: 0.70 },
  coffee_machine: { kind: 'coffee_machine', footprint: [0.54, 0.38, 0.46], wallContact: 'top', clearanceFrontM: 0.35 },
  pie_case: { kind: 'pie_case', footprint: [0.48, 0.48, 0.62], wallContact: 'top', clearanceFrontM: 0.35 },
  menu_board: { kind: 'menu_board', footprint: [1.32, 0.06, 0.84], wallContact: 'wall', clearanceFrontM: 0.30 },
  bed: { kind: 'bed', footprint: [1.56, 2.04, 1.16], wallContact: 'back', clearanceFrontM: 1.05 },
  night_table: { kind: 'night_table', footprint: [0.52, 0.42, 0.62], wallContact: 'back', clearanceFrontM: 0.90 },
  lamp: { kind: 'lamp', footprint: [0.35, 0.35, 0.58], wallContact: 'top', clearanceFrontM: 0.20 },
  television: { kind: 'television', footprint: [0.92, 0.42, 0.58], wallContact: 'back', clearanceFrontM: 1.00 },
  curtain: { kind: 'curtain', footprint: [1.56, 0.14, 2.22], wallContact: 'wall', clearanceFrontM: 0.25 },
  rug: { kind: 'rug', footprint: [1.90, 1.28, 0.03], wallContact: 'free', clearanceFrontM: 0.0 },
  bath: { kind: 'bath', footprint: [1.62, 0.76, 0.60], wallContact: 'back', clearanceFrontM: 0.95 },
  sink: { kind: 'sink', footprint: [0.58, 0.48, 0.84], wallContact: 'back', clearanceFrontM: 0.90 },
  toilet: { kind: 'toilet', footprint: [0.46, 0.72, 0.80], wallContact: 'back', clearanceFrontM: 0.90 },
  stove: { kind: 'stove', footprint: [0.82, 0.68, 0.92], wallContact: 'back', clearanceFrontM: 0.90 },
  refrigerator: { kind: 'refrigerator', footprint: [0.75, 0.75, 1.80], wallContact: 'back', clearanceFrontM: 1.00 },
  shelves: { kind: 'shelves', footprint: [1.20, 0.36, 1.84], wallContact: 'back', clearanceFrontM: 0.85 },
  cupboard: { kind: 'cupboard', footprint: [1.10, 0.48, 1.88], wallContact: 'back', clearanceFrontM: 0.90 },
  till: { kind: 'till', footprint: [0.46, 0.44, 0.38], wallContact: 'top', clearanceFrontM: 0.50 },
  desk: { kind: 'desk', footprint: [1.20, 0.62, 0.76], wallContact: 'back', clearanceFrontM: 0.90 },
  sofa: { kind: 'sofa', footprint: [1.96, 0.86, 0.84], wallContact: 'back', clearanceFrontM: 0.95 },
  wardrobe: { kind: 'wardrobe', footprint: [1.18, 0.60, 2.02], wallContact: 'back', clearanceFrontM: 0.95 },
  plates_and_cups: { kind: 'plates_and_cups', footprint: [0.58, 0.46, 0.16], wallContact: 'top', clearanceFrontM: 0.20 },
  bottles: { kind: 'bottles', footprint: [0.44, 0.24, 0.34], wallContact: 'top', clearanceFrontM: 0.20 },
  boxes: { kind: 'boxes', footprint: [0.68, 0.50, 0.66], wallContact: 'free', clearanceFrontM: 0.55 },
  plants: { kind: 'plants', footprint: [0.48, 0.48, 0.96], wallContact: 'free', clearanceFrontM: 0.35 },
  pictures: { kind: 'pictures', footprint: [0.86, 0.05, 0.64], wallContact: 'wall', clearanceFrontM: 0.25 },
};

export interface FurnishMeshArrays {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
}

export interface FurnishPart {
  readonly id: string;
  /** Exact recipe ID from `src/experimental/materialsShelf/recipes.ts`. */
  readonly recipeId: string;
  /** Optional sRGB hex tint override (keeps shelf recipe roughness/metalness/relief). */
  readonly colorHex?: number;
  readonly roughnessOverride?: number;
  readonly metalnessOverride?: number;
  readonly emissiveHex?: number;
  readonly emissiveIntensity?: number;
  readonly transparent?: boolean;
  readonly opacity?: number;
  readonly arrays: FurnishMeshArrays;
}

export interface FurnishAnchor {
  readonly role: 'sit' | 'sleep' | 'serve' | 'place_top' | 'mount_wall' | 'use';
  readonly position: [number, number, number];
  readonly facingYawRad: number;
}

export interface FurnishingSpec {
  readonly kind: FurnishingKind;
  readonly seed: number;
  readonly width?: number;
  readonly depth?: number;
  readonly height?: number;
  readonly wear?: number;
  readonly lod?: FurnishingLod;
}

export interface GeneratedFurnishing {
  readonly kind: FurnishingKind;
  readonly seed: number;
  readonly styleName: string;
  readonly lod: FurnishingLod;
  readonly dimensions: [number, number, number];
  readonly clearanceFrontM: number;
  readonly wallContact: WallContact;
  readonly parts: readonly FurnishPart[];
  readonly totalTriangles: number;
  readonly weightKg: number;
  readonly soundMaterial: FurnishSoundMaterial;
  readonly collisionBox: {
    readonly center: [number, number, number];
    readonly halfExtents: [number, number, number];
  };
  readonly anchors: readonly FurnishAnchor[];
  /** Distance-tiered triangle estimates `[close, mid, far]`. */
  readonly lodTriangles: readonly [number, number, number];
}
