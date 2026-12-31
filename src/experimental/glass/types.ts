/**
 * Pure TypeScript types for optical glass, ice, crystal dispersion & caustics (`src/experimental/glass/`).
 */

export type GlassPresetId = 'clear_soda' | 'amber_bottle' | 'crystal_prism' | 'frosted' | 'glacial_ice' | 'ruby_stained';
export type GlassSceneId = 'bar' | 'stained' | 'lake';

export interface GlassPreset {
  readonly id: GlassPresetId;
  readonly label: string;
  readonly ior: number;
  /** Abbe-inspired RGB dispersion spread (`0` = none, `0.028` = dramatic crystal rainbow split). */
  readonly dispersion: number;
  /** Beer-Lambert RGB absorption coefficients (per unit optical path; thick soda glass = green!). */
  readonly sigmaRgb: readonly [number, number, number];
  /** Surface frost blur factor (`0..1`, grows stronger with distance behind the pane). */
  readonly frost: number;
  /** Physical base specular roughness (`0.01..0.48`). */
  readonly roughness: number;
  /** Base tint hue for chromatic caustics cast onto surfaces behind. */
  readonly causticColor: readonly [number, number, number];
}
