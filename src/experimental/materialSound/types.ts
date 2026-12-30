/**
 * Public types for procedural Material Sound Synthesis (`src/experimental/materialSound/`).
 * Every sound is synthesized in code directly from `src/experimental/materialsShelf/` recipe IDs,
 * object size, shape, and interaction — zero sound files, zero voices, max 24 ringing at once.
 */

export type MaterialSize = 'small' | 'medium' | 'large';
export type ObjectShape = 'plate' | 'bar' | 'drum' | 'block';
export type ExcitationKind = 'hit' | 'drop' | 'scrape' | 'roll' | 'crumple' | 'break';
export type OutputProfile = 'headphones' | 'speaker';

export interface MaterialAcousticProfile {
  /** Exact recipe ID in `src/experimental/materialsShelf/recipes.ts`. */
  readonly recipeId: string;
  readonly label: string;
  readonly defaultShape: ObjectShape;
  /** Physical density (kg/m³). */
  readonly densityKgM3: number;
  /** Effective longitudinal wave speed (m/s). */
  readonly soundSpeedMS: number;
  /** Modal damping / loss factor (higher = shorter dead thud, lower = long ring). */
  readonly damping: number;
  /** Frequency ratio multipliers relative to fundamental `f0`. */
  readonly modes: readonly number[];
  /** Relative excitation weights for each mode. */
  readonly modeWeights: readonly number[];
  /** High-frequency click brightness `[0..1]`. */
  readonly brightness: number;
  /** Surface friction grit for scrape/roll noise `[0..1]`. */
  readonly grit: number;
  /** Whether the object shatters/breaks into crisp higher-pitched shards. */
  readonly brittle: boolean;
  /** Recommended material-appropriate impact pitch scalar. */
  readonly pitchBias: number;
}

export interface ComputedModalVoice {
  readonly recipeId: string;
  readonly size: MaterialSize;
  readonly shape: ObjectShape;
  readonly fundamentalHz: number;
  /** Per-partial frequencies (Hz), clamped to `[48..14500]`. */
  readonly freqsHz: number[];
  /** Per-partial normalized amplitudes modulated by hit position. */
  readonly amps: number[];
  /** Per-partial exponential decay time `tau` (seconds). */
  readonly decaysSec: number[];
  /** Short attack click bandwidth / cutoff (Hz). */
  readonly clickCutoffHz: number;
  readonly clickGain: number;
  readonly grit: number;
  readonly massKg: number;
}

export interface SoundEventTelemetry {
  readonly recipeId: string;
  readonly size: MaterialSize;
  readonly shape: ObjectShape;
  readonly kind: ExcitationKind;
  readonly fundamentalHz: number;
  readonly peakHz: number;
  readonly activeVoices: number;
  readonly cpuMs: number;
}
