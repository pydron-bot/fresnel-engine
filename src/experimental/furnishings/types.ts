/**
 * Pure TypeScript types for rule-based interior furnishings (`src/experimental/furnishings/`).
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
] as const;

export type FurnishingKind = (typeof FURNISHING_KINDS)[number];
export type FurnishingLod = 'close' | 'mid' | 'far';
export type FurnishSoundMaterial = 'wood' | 'metal' | 'fabric' | 'ceramic' | 'glass' | 'plastic' | 'stone';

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
  readonly role: 'sit' | 'sleep' | 'serve' | 'place_top' | 'mount_wall';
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
