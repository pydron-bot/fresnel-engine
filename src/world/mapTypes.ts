/**
 * Shared leaf map data types (`src/world/mapTypes.ts`) used by both `cityMap.ts` and `propInstancer.ts`.
 * Kept in a cycle-free leaf module so `world/propInstancer.ts` never imports `world/cityMap.ts`.
 */

export type Pt2 = readonly [number, number];

export interface MapPropDef {
  kind: string;
  x: number;
  z: number;
  heading?: number;
  /** Uniform scale of the model (map files carry it; 1 if absent). */
  scale?: number;
}

export interface MapSlipDef {
  x: number;
  z: number;
  rot: number;
  width: number;
  length: number;
}
