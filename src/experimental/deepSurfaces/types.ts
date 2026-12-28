/**
 * Pure TypeScript types for Parallax Occlusion Mapping, self-shadowing & silhouette relief (`src/experimental/deepSurfaces/`).
 */

export type DeepSurfaceKind = 'brick' | 'cobbles' | 'bark' | 'roof_tiles' | 'gravel' | 'carved_stone';
export type DeepSurfaceMode = 'flat' | 'shade' | 'pom';

export interface DeepSurfacePreset {
  readonly id: DeepSurfaceKind;
  readonly label: string;
  /** Physical relief depth in metres relative to UV repeat (`0.03–0.12`). */
  readonly depthScale: number;
  /** Base roughness for raised areas. */
  readonly roughness: number;
  /** Roughness inside recessed mortar/cracks. */
  readonly creviceRoughness: number;
  /** Repeat density (u, v) per tile. */
  readonly note: string;
}

export interface HeightMapData {
  readonly size: number;
  /** Height ∈ [0..255] where `255` = proud top surface, `0` = deep mortar/crack. */
  readonly height: Uint8Array;
  /** RGB sRGB albedo buffer (`size * size * 4` RGBA). */
  readonly albedo: Uint8Array;
  /** Tangent-space RGB normal map (`size * size * 4` RGBA). */
  readonly normal: Uint8Array;
}

export interface RaymarchHit {
  readonly u: number;
  readonly v: number;
  readonly depth: number;
  readonly clipped: boolean;
}
