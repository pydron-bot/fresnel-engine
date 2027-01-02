/**
 * Public types, melanin pigment formula, and numeric style presets for
 * Real Strand Hair v2 (`src/experimental/strandHair/`).
 * Clean-room implementation grounded in published rod/Marschner/Beer-Lambert literature.
 */

export type HairCutKind = 'long' | 'bob' | 'parted' | 'curly';
export type HairPresetId = 'loose' | 'short' | 'tied_high' | 'tied_low' | 'curly' | 'coily' | 'cropped';
export type HairLod = 'ultra' | 'high' | 'strands' | 'phone' | 'ribbons' | 'locks';
export type HairColorKind = 'black' | 'dark_brown' | 'chestnut' | 'auburn' | 'red' | 'blonde' | 'silver';

export type V3 = [number, number, number];

/** Physical hair pigmentation: `[eumelanin (dark brown/black), pheomelanin (copper/red)]`. */
export type HairMelanin = readonly [number, number];

export interface HairColorPalette {
  readonly rootHex: number;
  readonly tipHex: number;
  readonly melanin: HairMelanin;
  readonly shine: number;
  readonly glow: number;
}

/** Beer-Lambert absorption coefficients (per unit pigment concentration) for RGB linear channels. */
export const EUMELANIN_SIGMA: readonly [number, number, number] = [0.419, 0.697, 1.370];
export const PHEOMELANIN_SIGMA: readonly [number, number, number] = [0.187, 0.400, 1.050];

/**
 * Physical pigment formula: given dark (`eu`) and red (`pheo`) melanin concentrations
 * plus optical depth scale (`depth`: 1 = normal, >1 = darker roots / deeper interior layers),
 * returns linear RGB reflectance. One equation covers black, brown, chestnut, red, blonde, and silver.
 */
export function melaninToLinearRgb(eu: number, pheo: number, depth = 1.0): [number, number, number] {
  const d = Math.max(0.0, depth);
  const ar = (eu * EUMELANIN_SIGMA[0] + pheo * PHEOMELANIN_SIGMA[0]) * d;
  const ag = (eu * EUMELANIN_SIGMA[1] + pheo * PHEOMELANIN_SIGMA[1]) * d;
  const ab = (eu * EUMELANIN_SIGMA[2] + pheo * PHEOMELANIN_SIGMA[2]) * d;
  return [Math.exp(-ar), Math.exp(-ag), Math.exp(-ab)];
}

export const HAIR_PALETTES: Readonly<Record<HairColorKind, HairColorPalette>> = {
  black: { rootHex: 0x090808, tipHex: 0x161210, melanin: [7.6, 0.4], shine: 0.55, glow: 0.25 },
  dark_brown: { rootHex: 0x1e130c, tipHex: 0x452b1b, melanin: [3.2, 0.7], shine: 0.85, glow: 0.55 },
  chestnut: { rootHex: 0x2f190e, tipHex: 0x62371e, melanin: [1.95, 1.05], shine: 1.0, glow: 0.75 },
  auburn: { rootHex: 0x3b1509, tipHex: 0x8a3214, melanin: [1.25, 2.55], shine: 1.05, glow: 0.95 },
  red: { rootHex: 0x5c1f0a, tipHex: 0xc2551f, melanin: [0.35, 3.1], shine: 1.12, glow: 1.15 },
  blonde: { rootHex: 0x7e6032, tipHex: 0xdcc07c, melanin: [0.32, 0.35], shine: 1.22, glow: 1.25 },
  silver: { rootHex: 0x767980, tipHex: 0xd4d8de, melanin: [0.09, 0.03], shine: 1.28, glow: 1.10 },
};

export interface HairTieSpec {
  readonly kind: 'high' | 'low';
  /** Head-local tie ring position relative to head pivot (metres). */
  readonly localPos: V3;
  /** Radius of elastic tie ring (metres). */
  readonly ringRadius: number;
  /** Fraction of strand length where tie gathers (`0..1`). */
  readonly gatherFrac: number;
  /** Tail droop / loft strength. */
  readonly tailLift: number;
}

/** Fully numeric hair style definition — zero baked silhouettes or cut-specific assets. */
export interface HairStyleParams {
  readonly id: HairPresetId;
  /** Base length from scalp root to hem (metres). */
  readonly length: number;
  /** Front/crown layering amount (`0` = blunt one length, `1` = heavily layered). */
  readonly layers: number;
  /** Side parting offset (`-0.5..0.5`, `0` = center, `null` = swept back with no part). */
  readonly part: number | null;
  /** Crown whorl direction center `[azimuthRad, elevationRad]`. */
  readonly whorl: readonly [number, number];
  /** Natural sinusoidal wave amplitude (metres) & wavelength (metres). */
  readonly waveAmp: number;
  readonly waveLen: number;
  /** Helical coil radius (metres) & turns per metre. */
  readonly curlAmp: number;
  readonly curlTurns: number;
  /** Coily texture flag (`0..1`): airy tight coils with varied heights & open curl halo (never a helmet). */
  readonly coily: number;
  /** Root loft / crown volume (metres). */
  readonly volume: number;
  /** Optional ponytail / tie specification. */
  readonly tie: HairTieSpec | null;
  /** Number of loose flyaway hairs (300–400 recommended, grouped in families of ~5). */
  readonly flyawayCount: number;
  /** Base ribbon half-width at root (metres). */
  readonly ribbonWidth: number;
  /** Bending stiffness of elastic rod against its rest curve (`0.05..1`). */
  readonly stiffness: number;
  /** Oil cohesion between neighbors in same lock (`0..1`). */
  readonly cohesion: number;
  /** Very slight charge repulsion preventing lock collapse (`0..1`). */
  readonly repulsion: number;
  /** Default dual melanin `[eu, pheo]`. */
  readonly melanin: HairMelanin;
  /** Hairline contour hint. */
  readonly feminine: boolean;
}

/** Seven numeric presets required by Job 353. */
export const HAIR_PRESETS: Readonly<Record<HairPresetId, HairStyleParams>> = {
  loose: {
    id: 'loose', length: 0.34, layers: 0.34, part: 0.14, whorl: [2.7, 1.15],
    waveAmp: 0.020, waveLen: 0.16, curlAmp: 0.0046, curlTurns: 1.0, coily: 0,
    volume: 0.022, tie: null, flyawayCount: 340, ribbonWidth: 0.00034,
    stiffness: 0.32, cohesion: 0.44, repulsion: 0.08, melanin: [1.95, 1.05], feminine: true,
  },
  short: {
    id: 'short', length: 0.20, layers: 0.36, part: 0.16, whorl: [2.6, 1.18],
    waveAmp: 0.009, waveLen: 0.13, curlAmp: 0.0026, curlTurns: 0.8, coily: 0,
    volume: 0.011, tie: null, flyawayCount: 320, ribbonWidth: 0.00032,
    stiffness: 0.40, cohesion: 0.42, repulsion: 0.07, melanin: [1.95, 1.05], feminine: true,
  },
  tied_high: {
    id: 'tied_high', length: 0.38, layers: 0.24, part: null, whorl: [3.14, 0.95],
    waveAmp: 0.011, waveLen: 0.17, curlAmp: 0.0034, curlTurns: 0.9, coily: 0,
    volume: 0.002, tie: { kind: 'high', localPos: [0, 0.086, -0.072], ringRadius: 0.016, gatherFrac: 0.38, tailLift: 0.036 },
    flyawayCount: 340, ribbonWidth: 0.00032, stiffness: 0.34, cohesion: 0.46, repulsion: 0.06,
    melanin: [1.95, 1.05], feminine: true,
  },
  tied_low: {
    id: 'tied_low', length: 0.34, layers: 0.22, part: 0.05, whorl: [3.14, 1.1],
    waveAmp: 0.008, waveLen: 0.17, curlAmp: 0.0024, curlTurns: 0.8, coily: 0,
    volume: 0.004, tie: { kind: 'low', localPos: [0, -0.046, -0.070], ringRadius: 0.015, gatherFrac: 0.45, tailLift: 0.016 },
    flyawayCount: 320, ribbonWidth: 0.00031, stiffness: 0.36, cohesion: 0.46, repulsion: 0.06,
    melanin: [1.95, 1.05], feminine: true,
  },
  curly: {
    id: 'curly', length: 0.28, layers: 0.42, part: 0.12, whorl: [2.9, 1.1],
    waveAmp: 0.018, waveLen: 0.11, curlAmp: 0.0105, curlTurns: 1.85, coily: 0,
    volume: 0.024, tie: null, flyawayCount: 340, ribbonWidth: 0.00036,
    stiffness: 0.48, cohesion: 0.50, repulsion: 0.09, melanin: [2.4, 0.90], feminine: true,
  },
  coily: {
    id: 'coily', length: 0.076, layers: 0.28, part: null, whorl: [3.0, 1.25],
    waveAmp: 0.0032, waveLen: 0.07, curlAmp: 0.0046, curlTurns: 1.85, coily: 1.0,
    volume: 0.014, tie: null, flyawayCount: 320, ribbonWidth: 0.00044,
    stiffness: 0.68, cohesion: 0.46, repulsion: 0.12, melanin: [5.4, 0.55], feminine: true,
  },
  cropped: {
    id: 'cropped', length: 0.032, layers: 0.50, part: 0.20, whorl: [2.4, 1.18],
    waveAmp: 0.0012, waveLen: 0.08, curlAmp: 0.0006, curlTurns: 0.8, coily: 0,
    volume: 0.0025, tie: null, flyawayCount: 300, ribbonWidth: 0.00028,
    stiffness: 0.85, cohesion: 0.32, repulsion: 0.08, melanin: [3.4, 0.65], feminine: false,
  },
};

export function cutToPreset(cut: HairCutKind): HairPresetId {
  switch (cut) {
    case 'long': return 'loose';
    case 'bob': return 'short';
    case 'curly': return 'curly';
    case 'parted': return 'cropped';
  }
}

export interface ScalpRoot {
  /** Local position relative to head pivot (metres, Y-up, +Z face forward). */
  pos: V3;
  /** Outward scalp unit normal (head-local). */
  normal: V3;
  /** Normalized azimuth around head (`0` = face, `±PI` = nape). */
  az: number;
  /** Elevation angle (`0` = ear level, `PI/2` = crown). */
  el: number;
  /** Layer weight `0` (perimeter/nape) .. `1` (inner crown). */
  layer?: number;
  /** Optional explicit lock/clump ID for sculpted guide imports (locks helical curl phase per clump). */
  clumpIdx?: number;
  /** Optional lock cross-section radii `[rx, ry]` in metres (from sculpted hair locks). */
  clumpRx?: number;
  clumpRy?: number;
  /** Optional deterministic helical curl phase for this clump (radians). */
  clumpPhase?: number;
  /** Optional per-guide helical curl radius (metres, e.g. 0.004–0.012) and turns. */
  curlAmp?: number;
  curlTurns?: number;
  /** Optional part-side sign (`-1` left, `+1` right) preventing guides/strands bridging across the part. */
  sideSign?: number;
  /** Optional explicit rest centerline in head-local coordinates (resampled to `segments`). */
  restCurve?: readonly V3[];
  /** True for short fine baby hairs in the outer wandering hairline transition zone. */
  hairline?: boolean;
}

export interface HeadEllipsoidCollider {
  center: V3;
  /** Radii `[rx, ry, rz]` (metres). */
  radii: V3;
}

export interface CapsuleCollider {
  a: V3;
  b: V3;
  radius: number;
}

export interface HairColliders {
  head: HeadEllipsoidCollider;
  neck: CapsuleCollider;
  shoulders: readonly CapsuleCollider[];
  chest: CapsuleCollider;
  /** Optional face keep-out bounds relative to `head.center` (for tight close portraits). */
  faceKeepOut?: { halfX: number; minY: number; maxY: number; minZ: number };
}

export interface StrandHairMeshOptions {
  /** Keep full ribbon width & opacity up to `taperFrom` (default `0.85`), then taper to tip. */
  fullCover?: boolean;
  /** Normalized strand parameter where tip tapering begins (`0.85` when `fullCover`). */
  taperFrom?: number;
  /** Override base ribbon half-width (metres). */
  ribbonWidth?: number;
  /** Interpolate strands within the same clump/side and spread inside each lock's `(clumpRx, clumpRy)`. */
  lockClump?: boolean;
  /** Lock helical curl phase strictly per clump (zero per-strand random phase). */
  curlPhaseLocked?: boolean;
  /** Override body strand counts per tier. */
  highCount?: number;
  ultraCount?: number;
  phoneCount?: number;
  /** Extra fine baby-hair ribbons spawned on `root.hairline` roots. */
  babyHairCount?: number;
  /** Optional override for rendered ribbon segment count along each strand. */
  segs?: number;
}

export interface HairSimConfig {
  cut?: HairCutKind;
  preset?: HairPresetId;
  style?: HairStyleParams;
  guideCount?: number;
  segments?: number;
  seed?: number;
  feminine?: boolean;
  /** Skip built-in azimuth/elevation hairline filter when caller already sampled exact skull roots. */
  skipHairlineFilter?: boolean;
  /** Optional head-local cranium center & radii so tied hair hugs the caller's exact skull. */
  headCenter?: V3;
  headRadii?: V3;
}
