/**
 * Pure TypeScript types for rule-based aging & weathering layered on `materialsShelf` (`src/experimental/weathering/`).
 */

export type WeatherClimate = 'temperate' | 'coastal' | 'arid' | 'industrial';

export interface ClimateParams {
  readonly id: WeatherClimate;
  readonly label: string;
  /** Rainfall frequency & intensity (`0..1`), drives rain streaks & dust washing. */
  readonly rain: number;
  /** Persistent dampness (`0..1`), drives moss growth in shade & crevices. */
  readonly humidity: number;
  /** Salt / airborne corrosion factor (`0..1`), drives steel rust bleed. */
  readonly saltCorrosion: number;
  /** UV irradiance (`0..1`), drives sunny-side paint bleaching & chalkiness. */
  readonly uvSun: number;
  /** Airborne soot & exhaust grime (`0..1`), drives chimney/bridge/exhaust plumes. */
  readonly sootAir: number;
  /** Windblown mineral dust (`0..1`), settles on upward surfaces until rain washes it off. */
  readonly dustAir: number;
}

export interface WeatheringProfile {
  readonly ageYears: number;
  readonly ageNorm: number;
  readonly climate: ClimateParams;
  readonly rainStreaks: number;
  readonly moss: number;
  readonly rust: number;
  readonly sunFade: number;
  readonly soot: number;
  /** Residual settled dust AFTER rainfall wash-off (`dustAir * (1 - 0.65 * rain)`). */
  readonly dust: number;
  /** How strongly rain washes away upward-facing dust (`0..1`). */
  readonly rainWash: number;
  /** Normalized direction toward the prevailing sun (drives sunny-side fade vs shady moss). */
  readonly sunDir: readonly [number, number, number];
}

export interface SurfaceSusceptibility {
  /** How readily the surface absorbs rain-streak mineral staining (`0..1`). */
  readonly streakGain: number;
  /** How readily damp moss grips the surface (`0..1`). */
  readonly mossGain: number;
  /** How readily iron/steel rusts (`0..1`, `0` for brick/stone/wood). */
  readonly rustGain: number;
  /** How strongly UV fades pigments (`0..1`). */
  readonly fadeGain: number;
  /** How readily soot clings (`0..1`). */
  readonly sootGain: number;
  /** How readily dust settles (`0..1`). */
  readonly dustGain: number;
  /** Optional world-Y band center where lower splash/rust concentrates. */
  readonly groundY?: number;
}

export interface WeatherSampleQuery {
  readonly normal: readonly [number, number, number];
  readonly heightAboveGround: number;
  /** `1` directly beneath a window sill / cornice / overhang, `0` elsewhere. */
  readonly sillExposure: number;
  /** `1` directly on/below a rivet, bolt, or chipped seam, `0` far away. */
  readonly boltProximity: number;
  /** `1` directly above a chimney, exhaust, or fire plume, `0` elsewhere. */
  readonly sootExposure: number;
  readonly susceptibility: SurfaceSusceptibility;
}

export interface WeatherSampleResult {
  readonly streak: number;
  readonly moss: number;
  readonly rust: number;
  readonly sunFade: number;
  readonly soot: number;
  readonly dust: number;
}
