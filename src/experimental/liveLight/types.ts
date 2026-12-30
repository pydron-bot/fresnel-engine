/**
 * Public types for Live Emissive Global Illumination (`src/experimental/liveLight/`).
 * Any glowing surface (neon, screen, fire, window, headlight, tube lamp) becomes a live light
 * with soft occluder shadows and bounce — zero baked textures, zero manual point-light lists.
 */

export type LiveLightMode = 'off' | 'cascades' | 'restir';
export type LiveLightTier = 'phone' | 'high' | 'ultra';
export type LiveLightSceneKind = 'room' | 'street' | 'reststop';

/** Axis-aligned glowing surface emitter discovered from the scene. */
export interface EmissiveSurface {
  id: string;
  /** World-space center `[x, y, z]` (m). */
  center: [number, number, number];
  /** Half-extents `[hx, hy, hz]` (m). */
  halfExtents: [number, number, number];
  /** Primary emission direction `[nx, ny, nz]`, or `[0, 0, 0]` for omnidirectional tubes/fires. */
  normal: [number, number, number];
  /** Linear HDR radiance `[r, g, b]` (`cd/m²` scale). */
  radiance: [number, number, number];
  /** Dynamic brightness multiplier (`0` when shot out, flickering for fire, etc.). */
  power: number;
  /** True if the user can shoot this lamp out to verify decay lag. */
  shootable?: boolean;
  /** Label shown in the UI. */
  label?: string;
}

/** Solid occluder box casting soft colored shadows and providing diffuse bounce. */
export interface OccluderBox {
  id: string;
  center: [number, number, number];
  halfExtents: [number, number, number];
  /** Linear diffuse albedo `[r, g, b]` for secondary bounce estimation. */
  albedo: [number, number, number];
}

export interface LiveLightBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Representative slice heights (m) for 2.5D radiance cascades. */
  sliceHeights: readonly [number, number];
}

export interface LiveLightCascadeStats {
  gridSize: number;
  slices: number;
  activeEmitters: number;
  solveMs: number;
}
