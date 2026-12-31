/**
 * Scale-free burning presets and physical sheet sizes (`src/experimental/burning/presets.ts`).
 *
 * Inspired algorithmically by nk412/burn (commit 402c3caf, MIT — Copyright (c) 2026 Nagarjuna Kumarappan;
 * full license text in ASSETS_CREDITS.md). Zero code, shaders, fonts, or images copied.
 */

export type BurnPresetId = 'paper' | 'cloth' | 'dryLeaf';
export type BurnSizeId = 'letter' | 'poster' | 'flag';

export interface BurnPreset {
  readonly id: BurnPresetId;
  readonly label: string;
  /** Thermal diffusivity relative to `refDim^2 / s`. */
  readonly conduct: number;
  /** Upward plume heating strength (1/s). */
  readonly plumeHeat: number;
  /** Fraction of sheet height over which flame heating decays. */
  readonly plumeReachShare: number;
  /** Ignition temperature threshold (0..2 heat scale). */
  readonly igniteTemp: number;
  /** Pyrolysis rate (1/s). */
  readonly pyrolysis: number;
  /** Heat released by burning fuel. */
  readonly flameHeat: number;
  /** Radiant cooling rate (1/s). */
  readonly cooling: number;
  /** Char crumbling rate once distance > limit (1/s). */
  readonly crumble: number;
  /** Distance (share of `min(w, h)`) char can hang before crumbling. */
  readonly charLimitShare: number;
  /** Overall simulation pace multiplier. */
  readonly pace: number;
  /** Curvature strength for rolling char edge (1/m scaled by refDim). */
  readonly curl: number;
  /** Drying buckle amplitude (share of `refDim`). */
  readonly buckleShare: number;
  /** Link stretch ratio that snaps burnt material. */
  readonly tearStretch: number;
  /** Stiffness before scorching (0..1; cloth starts soft/draped). */
  readonly baseSoft: number;
  /** Soot blackening strength (1/s). */
  readonly sootRate: number;
  /** Base artwork albedo palette hint for procedural demo artwork. */
  readonly glowRgb: readonly [number, number, number];
  readonly scorchRgb: readonly [number, number, number];
  readonly charRgb: readonly [number, number, number];
  readonly smokeDensity: number;
  /** Glossy coating blister (photo paper) vs matte weave (cloth) vs waxy veins (leaf). */
  readonly coatGloss: number;
  /** Flame height multiplier relative to active burning width. */
  readonly flameScale: number;
}

export const BURN_PRESETS: Readonly<Record<BurnPresetId, BurnPreset>> = {
  paper: {
    id: 'paper',
    label: 'Paper',
    conduct: 0.00018,
    plumeHeat: 1.55,
    plumeReachShare: 0.14,
    igniteTemp: 0.42,
    pyrolysis: 4.1,
    flameHeat: 1.85,
    cooling: 0.58,
    crumble: 5.5,
    charLimitShare: 0.085,
    pace: 0.30,
    curl: 5.2,
    buckleShare: 0.032,
    tearStretch: 1.32,
    baseSoft: 0.0,
    sootRate: 0.45,
    glowRgb: [1.0, 0.36, 0.05],
    scorchRgb: [0.36, 0.21, 0.08],
    charRgb: [0.05, 0.045, 0.04],
    smokeDensity: 0.72,
    coatGloss: 0.65,
    flameScale: 1.0,
  },
  cloth: {
    id: 'cloth',
    label: 'Cloth',
    conduct: 0.00022,
    plumeHeat: 1.55,
    plumeReachShare: 0.20,
    igniteTemp: 0.40,
    pyrolysis: 3.2,
    flameHeat: 2.05,
    cooling: 0.48,
    crumble: 3.2,
    charLimitShare: 0.06,
    pace: 0.34,
    curl: 2.2,
    buckleShare: 0.020,
    tearStretch: 1.22,
    baseSoft: 0.52,
    sootRate: 0.62,
    glowRgb: [1.0, 0.28, 0.035],
    scorchRgb: [0.22, 0.14, 0.08],
    charRgb: [0.035, 0.032, 0.032],
    smokeDensity: 0.95,
    coatGloss: 0.0,
    flameScale: 1.15,
  },
  dryLeaf: {
    id: 'dryLeaf',
    label: 'Dry Leaf',
    conduct: 0.00026,
    plumeHeat: 1.85,
    plumeReachShare: 0.22,
    igniteTemp: 0.34,
    pyrolysis: 5.4,
    flameHeat: 2.05,
    cooling: 0.52,
    crumble: 7.2,
    charLimitShare: 0.065,
    pace: 0.42,
    curl: 8.4,
    buckleShare: 0.055,
    tearStretch: 1.28,
    baseSoft: 0.0,
    sootRate: 0.32,
    glowRgb: [1.0, 0.44, 0.07],
    scorchRgb: [0.42, 0.20, 0.05],
    charRgb: [0.07, 0.058, 0.048],
    smokeDensity: 0.55,
    coatGloss: 0.25,
    flameScale: 0.9,
  },
};

export interface BurnSize {
  readonly id: BurnSizeId;
  readonly label: string;
  /** Physical width in metres. */
  readonly widthM: number;
  /** Physical height in metres. */
  readonly heightM: number;
  /** Camera viewing distance in metres. */
  readonly cameraDistM: number;
}

export const BURN_SIZES: Readonly<Record<BurnSizeId, BurnSize>> = {
  letter: { id: 'letter', label: 'Letter (0.28 m)', widthM: 0.216, heightM: 0.279, cameraDistM: 0.58 },
  poster: { id: 'poster', label: 'Poster (0.91 m)', widthM: 0.61, heightM: 0.91, cameraDistM: 1.9 },
  flag: { id: 'flag', label: 'Flag (2.0 m)', widthM: 2.0, heightM: 1.25, cameraDistM: 3.9 },
};
