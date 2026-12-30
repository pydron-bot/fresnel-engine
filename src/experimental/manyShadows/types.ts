/**
 * Public types for cached paged local shadow maps joining `clusteredLights` & `virtualShadowMaps`
 * principles (`src/experimental/manyShadows/`).
 */

export type ManyShadowsTier = 'phone' | 'high' | 'ultra';

export interface ShadowedLightDesc {
  id: number;
  kind: 'spot' | 'point';
  position: [number, number, number];
  /** Normalized light aim direction (point lights use `[0, -1, 0]` downward cone for street lamps). */
  direction: [number, number, number];
  /** Linear RGB color. */
  color: [number, number, number];
  intensity: number;
  range: number;
  /** Half-angle in radians (spot cone, or wide hemisphere for street lamps). */
  angleRad: number;
  /** True for car headlights or dynamic handheld lamps. */
  isMoving: boolean;
}

export interface MovingBounds {
  cx: number;
  cy: number;
  cz: number;
  radius: number;
}

export interface ShadowTileSlot {
  tileIdx: number;
  tileX: number;
  tileY: number;
  lightId: number | null;
  dirty: boolean;
  lastBakedFrame: number;
  poseSig: string;
}

export interface ManyShadowsStats {
  activeLights: number;
  shadowedLights: number;
  maxSlots: number;
  tilesBakedThisFrame: number;
  tilesCached: number;
  atlasPx: number;
  tilePx: number;
  cpuMs: number;
}
