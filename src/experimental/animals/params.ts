/**
 * Unified parametric quadruped anatomy descriptor (`src/experimental/animals/params.ts`).
 * Pure TypeScript (zero Three.js / DOM imports).
 *
 * One set of numbers describes white-tailed deer, three real-proportioned dog builds
 * (German Shepherd, Golden Retriever, small terrier/beagle), horse, cow, and cat —
 * plus every smooth morph between any pair (`blendAnimals(a, b, t)`).
 *
 * Coordinate frame: `+Z` forward (head), `+Y` up, `+X` animal's left.
 */

export type AnimalGait = 'stand' | 'walk' | 'trot' | 'run';

export type AnimalSpeciesId =
  | 'deer'
  | 'shepherd'
  | 'retriever'
  | 'small_dog'
  | 'horse'
  | 'cow'
  | 'cat';

export type AnimalCoatId = AnimalSpeciesId;

export interface AnimalParams {
  readonly name: string;
  readonly coat: AnimalCoatId;
  /** Withers/shoulder height from ground when standing relaxed (m). */
  readonly shoulderHeight: number;
  /** Distance from shoulder socket to hip socket along `+Z` (m). */
  readonly trunkLength: number;
  /** Ribcage vertical depth & half-width (m). */
  readonly chestDepth: number;
  readonly chestWidth: number;
  /** Waist/flank depth & half-width (tuck creates canine vs bovine vs cervid silhouette). */
  readonly waistDepth: number;
  readonly waistWidth: number;
  /** Pelvis/haunch depth & half-width (m). */
  readonly rumpDepth: number;
  readonly rumpWidth: number;
  /** Subtle extra rise at shoulder blades / pelvis relative to spine line (m). */
  readonly withersLift: number;
  readonly rumpLift: number;
  /** Spine belly upward tuck at waist (m; negative = deep sagging barrel as in cows). */
  readonly bellyTuck: number;
  /** Neck length, pitch above horizontal (rad), base/tip radii (m). */
  readonly neckLength: number;
  readonly neckPitchRad: number;
  readonly neckBaseR: number;
  readonly neckTipR: number;
  /** Dorsal neck arch/crest (strong on horse & stag deer, sleek/straight on dogs & cats). */
  readonly neckArch: number;
  /** Ventral throat/brisket dewlap fold (0 = tight, 1 = deep cow dewlap). */
  readonly dewlapScale: number;
  /** Horse-style arched neck mane crest (0 = none, 1 = full mane). */
  readonly maneScale: number;
  /** Head cranium & snout dimensions (m). */
  readonly headLength: number;
  readonly headHeight: number;
  readonly headWidth: number;
  readonly snoutLength: number;
  readonly snoutTaper: number;
  /** Forehead "stop" dip between brow and nasal bridge (strong in dogs, smooth wedge in deer/horse). */
  readonly foreheadStop: number;
  /** Cheekbone / jaw masseter fullness (0 = dry narrow wedge, 1 = broad jowls). */
  readonly cheekJowl: number;
  /** Squareness of muzzle front (`0` = pointed wedge, `1` = blunt broad cow/retriever muzzle). */
  readonly muzzleBoxy: number;
  /** Ears: length, width, pitch forward/up (rad), lateral splay (rad), tip droop (0 = upright, 0.5 = lateral, 1 = drop). */
  readonly earLength: number;
  readonly earWidth: number;
  readonly earPitchRad: number;
  readonly earSplayRad: number;
  readonly earDroop: number;
  /** Branched antlers (0 = none, 1 = mature stag rack). */
  readonly antlerScale: number;
  readonly antlerSpread: number;
  /** Curved lateral horns (0 = none, 1 = cattle horns). */
  readonly hornScale: number;
  /** Tail: length (m), pitch above horizontal at base (rad), width (m), fluff, upward curve. */
  readonly tailLength: number;
  readonly tailPitchRad: number;
  readonly tailWidth: number;
  readonly tailFluff: number;
  readonly tailCurve: number;
  /** Flowing terminal hair curtain (`0` = solid furred tail, `0.5` = cow tassel switch, `1` = long horse tail curtain). */
  readonly tailFlow: number;
  /** Leg proportions as fractions of `shoulderHeight` (fore + hind). */
  readonly frontUpperFrac: number;
  readonly frontLowerFrac: number;
  readonly frontPasternFrac: number;
  readonly hindUpperFrac: number;
  readonly hindLowerFrac: number;
  readonly hindCannonFrac: number;
  /** Leg stance half-width from midline (m). */
  readonly frontHalfSpan: number;
  readonly hindHalfSpan: number;
  /** Limb bone/cannon radius (m). */
  readonly limbRadius: number;
  /** Upper thigh/shoulder muscular fullness multiplier (0.8..1.35). */
  readonly muscleFullness: number;
  /** `0` = crisp hoof (unguligrade), `1` = cushioned paw (digitigrade). */
  readonly footBlend: number;
  /** Natural foot pad length & width (m). */
  readonly footLength: number;
  readonly footWidth: number;
  /** Rest elbow/stifle forward/back bias for silhouette tuning (m). */
  readonly elbowBackOffset: number;
  readonly hockBackOffset: number;
  /** Spine flexibility multiplier during gallop (0.5..1.4). */
  readonly spineFlex: number;
  /** Neutral clay albedo (used when coat is disabled). */
  readonly clayColor: number;
}

/**
 * White-tailed deer (buck): tall slender legs, upright arched neck, alert cupped ears,
 * branched stag antlers, crisp wedge snout, short tucked flag tail, cloven hooves.
 */
export const DEER_PARAMS: AnimalParams = {
  name: 'deer',
  coat: 'deer',
  shoulderHeight: 0.98,
  trunkLength: 0.96,
  chestDepth: 0.43,
  chestWidth: 0.185,
  waistDepth: 0.37,
  waistWidth: 0.168,
  rumpDepth: 0.40,
  rumpWidth: 0.185,
  withersLift: 0.058,
  rumpLift: 0.022,
  bellyTuck: 0.052,
  neckLength: 0.42,
  neckPitchRad: 1.02,
  neckBaseR: 0.128,
  neckTipR: 0.072,
  neckArch: 0.45,
  dewlapScale: 0.0,
  maneScale: 0.0,
  headLength: 0.24,
  headHeight: 0.118,
  headWidth: 0.072,
  snoutLength: 0.132,
  snoutTaper: 0.22,
  foreheadStop: 0.004,
  cheekJowl: 0.08,
  muzzleBoxy: 0.04,
  earLength: 0.17,
  earWidth: 0.068,
  earPitchRad: 0.50,
  earSplayRad: 0.62,
  earDroop: 0.0,
  antlerScale: 0.85,
  antlerSpread: 0.28,
  hornScale: 0.0,
  tailLength: 0.22,
  tailPitchRad: -0.92,
  tailWidth: 0.052,
  tailFluff: 0.45,
  tailCurve: -0.18,
  tailFlow: 0.0,
  frontUpperFrac: 0.30,
  frontLowerFrac: 0.33,
  frontPasternFrac: 0.26,
  hindUpperFrac: 0.33,
  hindLowerFrac: 0.36,
  hindCannonFrac: 0.28,
  frontHalfSpan: 0.118,
  hindHalfSpan: 0.122,
  limbRadius: 0.027,
  muscleFullness: 0.96,
  footBlend: 0.0,
  footLength: 0.072,
  footWidth: 0.048,
  elbowBackOffset: 0.055,
  hockBackOffset: 0.125,
  spineFlex: 0.90,
  clayColor: 0x9e8870,
};

/**
 * German Shepherd (real proportions): slightly longer than tall (1.16 ratio), deep athletic
 * chest down to elbow, smooth gently sloping topline from withers down to croup (zero hip hump!),
 * distinct forehead stop + long tapered wolfish muzzle, broad triangular upright cupped ears set
 * wide on outer skull corners, long bushy saber tail hanging gently past the hock.
 */
export const SHEPHERD_PARAMS: AnimalParams = {
  name: 'shepherd',
  coat: 'shepherd',
  shoulderHeight: 0.62,
  trunkLength: 0.72,
  chestDepth: 0.315,
  chestWidth: 0.132,
  waistDepth: 0.232,
  waistWidth: 0.106,
  rumpDepth: 0.255,
  rumpWidth: 0.118,
  withersLift: 0.044,
  rumpLift: -0.042,
  bellyTuck: 0.074,
  neckLength: 0.22,
  neckPitchRad: 0.70,
  neckBaseR: 0.108,
  neckTipR: 0.078,
  neckArch: 0.18,
  dewlapScale: 0.0,
  maneScale: 0.0,
  headLength: 0.20,
  headHeight: 0.122,
  headWidth: 0.088,
  snoutLength: 0.122,
  snoutTaper: 0.48,
  foreheadStop: 0.028,
  cheekJowl: 0.42,
  muzzleBoxy: 0.38,
  earLength: 0.128,
  earWidth: 0.064,
  earPitchRad: 0.12,
  earSplayRad: 0.26,
  earDroop: 0.0,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.0,
  tailLength: 0.44,
  tailPitchRad: -1.06,
  tailWidth: 0.036,
  tailFluff: 0.78,
  tailCurve: 0.42,
  tailFlow: 0.0,
  frontUpperFrac: 0.33,
  frontLowerFrac: 0.36,
  frontPasternFrac: 0.14,
  hindUpperFrac: 0.37,
  hindLowerFrac: 0.37,
  hindCannonFrac: 0.20,
  frontHalfSpan: 0.094,
  hindHalfSpan: 0.098,
  limbRadius: 0.035,
  muscleFullness: 1.08,
  footBlend: 1.0,
  footLength: 0.086,
  footWidth: 0.060,
  elbowBackOffset: 0.062,
  hockBackOffset: 0.105,
  spineFlex: 1.02,
  clayColor: 0x9b8f80,
};

/** Legacy alias preserved for external imports. */
export const DOG_PARAMS: AnimalParams = SHEPHERD_PARAMS;

/**
 * Golden Retriever (real proportions): sturdy level topline (zero hip hump!), broad friendly
 * skull and soft boxy muzzle, triangular folded drop ears resting close to cheeks, plush feathered
 * chest/legs, sweeping feathered tail carried slightly below horizontal.
 */
export const RETRIEVER_PARAMS: AnimalParams = {
  name: 'retriever',
  coat: 'retriever',
  shoulderHeight: 0.58,
  trunkLength: 0.69,
  chestDepth: 0.305,
  chestWidth: 0.142,
  waistDepth: 0.242,
  waistWidth: 0.118,
  rumpDepth: 0.268,
  rumpWidth: 0.130,
  withersLift: 0.026,
  rumpLift: -0.008,
  bellyTuck: 0.056,
  neckLength: 0.20,
  neckPitchRad: 0.66,
  neckBaseR: 0.110,
  neckTipR: 0.084,
  neckArch: 0.16,
  dewlapScale: 0.0,
  maneScale: 0.0,
  headLength: 0.195,
  headHeight: 0.126,
  headWidth: 0.096,
  snoutLength: 0.108,
  snoutTaper: 0.62,
  foreheadStop: 0.032,
  cheekJowl: 0.56,
  muzzleBoxy: 0.68,
  earLength: 0.140,
  earWidth: 0.062,
  earPitchRad: -0.10,
  earSplayRad: 0.18,
  earDroop: 1.0,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.0,
  tailLength: 0.41,
  tailPitchRad: -0.22,
  tailWidth: 0.042,
  tailFluff: 0.92,
  tailCurve: 0.24,
  tailFlow: 0.0,
  frontUpperFrac: 0.33,
  frontLowerFrac: 0.36,
  frontPasternFrac: 0.13,
  hindUpperFrac: 0.36,
  hindLowerFrac: 0.36,
  hindCannonFrac: 0.19,
  frontHalfSpan: 0.098,
  hindHalfSpan: 0.100,
  limbRadius: 0.038,
  muscleFullness: 1.04,
  footBlend: 1.0,
  footLength: 0.082,
  footWidth: 0.060,
  elbowBackOffset: 0.052,
  hockBackOffset: 0.086,
  spineFlex: 0.96,
  clayColor: 0xb59b78,
};

/**
 * Small athletic dog (Beagle / terrier proportions): compact sturdy body, round expressive head,
 * strong forehead stop, short boxy snout, soft folded drop ears beside cheeks, lively upright tail.
 */
export const SMALL_DOG_PARAMS: AnimalParams = {
  name: 'small_dog',
  coat: 'small_dog',
  shoulderHeight: 0.34,
  trunkLength: 0.42,
  chestDepth: 0.190,
  chestWidth: 0.090,
  waistDepth: 0.155,
  waistWidth: 0.075,
  rumpDepth: 0.168,
  rumpWidth: 0.082,
  withersLift: 0.015,
  rumpLift: -0.004,
  bellyTuck: 0.034,
  neckLength: 0.125,
  neckPitchRad: 0.78,
  neckBaseR: 0.068,
  neckTipR: 0.054,
  neckArch: 0.12,
  dewlapScale: 0.0,
  maneScale: 0.0,
  headLength: 0.132,
  headHeight: 0.094,
  headWidth: 0.070,
  snoutLength: 0.064,
  snoutTaper: 0.66,
  foreheadStop: 0.028,
  cheekJowl: 0.62,
  muzzleBoxy: 0.66,
  earLength: 0.108,
  earWidth: 0.048,
  earPitchRad: -0.15,
  earSplayRad: 0.16,
  earDroop: 1.0,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.0,
  tailLength: 0.22,
  tailPitchRad: 0.88,
  tailWidth: 0.024,
  tailFluff: 0.55,
  tailCurve: 0.36,
  tailFlow: 0.0,
  frontUpperFrac: 0.32,
  frontLowerFrac: 0.35,
  frontPasternFrac: 0.14,
  hindUpperFrac: 0.35,
  hindLowerFrac: 0.36,
  hindCannonFrac: 0.19,
  frontHalfSpan: 0.064,
  hindHalfSpan: 0.066,
  limbRadius: 0.025,
  muscleFullness: 1.02,
  footBlend: 1.0,
  footLength: 0.052,
  footWidth: 0.040,
  elbowBackOffset: 0.030,
  hockBackOffset: 0.052,
  spineFlex: 1.02,
  clayColor: 0xa99682,
};

/**
 * Riding horse (Quarter Horse / Thoroughbred proportions): ~15.2 hands (1.55 m withers), long
 * arched muscular neck with mane crest, deep chest, clean saddle back, rounded powerful croup,
 * long straight refined legs with solid single hooves, dry wedge head & flowing curtain tail.
 */
export const HORSE_PARAMS: AnimalParams = {
  name: 'horse',
  coat: 'horse',
  shoulderHeight: 1.55,
  trunkLength: 1.62,
  chestDepth: 0.66,
  chestWidth: 0.295,
  waistDepth: 0.60,
  waistWidth: 0.285,
  rumpDepth: 0.62,
  rumpWidth: 0.305,
  withersLift: 0.095,
  rumpLift: 0.028,
  bellyTuck: 0.068,
  neckLength: 0.84,
  neckPitchRad: 0.78,
  neckBaseR: 0.245,
  neckTipR: 0.132,
  neckArch: 0.85,
  dewlapScale: 0.0,
  maneScale: 1.0,
  headLength: 0.38,
  headHeight: 0.220,
  headWidth: 0.128,
  snoutLength: 0.275,
  snoutTaper: 0.34,
  foreheadStop: 0.010,
  cheekJowl: 0.80,
  muzzleBoxy: 0.28,
  earLength: 0.175,
  earWidth: 0.050,
  earPitchRad: 0.26,
  earSplayRad: 0.28,
  earDroop: 0.0,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.0,
  tailLength: 0.34,
  tailPitchRad: -0.95,
  tailWidth: 0.052,
  tailFluff: 0.35,
  tailCurve: -0.22,
  tailFlow: 1.0,
  frontUpperFrac: 0.31,
  frontLowerFrac: 0.33,
  frontPasternFrac: 0.22,
  hindUpperFrac: 0.33,
  hindLowerFrac: 0.35,
  hindCannonFrac: 0.26,
  frontHalfSpan: 0.190,
  hindHalfSpan: 0.198,
  limbRadius: 0.048,
  muscleFullness: 1.12,
  footBlend: 0.0,
  footLength: 0.132,
  footWidth: 0.118,
  elbowBackOffset: 0.088,
  hockBackOffset: 0.165,
  spineFlex: 0.72,
  clayColor: 0x8b6c54,
};

/**
 * Cow (Holstein dairy/beef hybrid proportions): broad deep rectangular barrel body, level wide
 * back, deep throat/brisket dewlap, thick shorter columnar legs, broad flat skull with wide blunt
 * muzzle, horizontal cupped lateral ears, small curved horns, long slim switch tail with tassel.
 */
export const COW_PARAMS: AnimalParams = {
  name: 'cow',
  coat: 'cow',
  shoulderHeight: 1.38,
  trunkLength: 1.62,
  chestDepth: 0.72,
  chestWidth: 0.330,
  waistDepth: 0.74,
  waistWidth: 0.355,
  rumpDepth: 0.68,
  rumpWidth: 0.320,
  withersLift: 0.036,
  rumpLift: 0.022,
  bellyTuck: -0.045,
  neckLength: 0.48,
  neckPitchRad: 0.36,
  neckBaseR: 0.255,
  neckTipR: 0.165,
  neckArch: 0.20,
  dewlapScale: 1.0,
  maneScale: 0.0,
  headLength: 0.31,
  headHeight: 0.215,
  headWidth: 0.148,
  snoutLength: 0.225,
  snoutTaper: 0.88,
  foreheadStop: 0.018,
  cheekJowl: 0.72,
  muzzleBoxy: 0.92,
  earLength: 0.195,
  earWidth: 0.082,
  earPitchRad: 0.0,
  earSplayRad: 1.35,
  earDroop: 0.50,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.62,
  tailLength: 0.78,
  tailPitchRad: -1.42,
  tailWidth: 0.046,
  tailFluff: 0.15,
  tailCurve: 0.05,
  tailFlow: 0.48,
  frontUpperFrac: 0.31,
  frontLowerFrac: 0.32,
  frontPasternFrac: 0.20,
  hindUpperFrac: 0.33,
  hindLowerFrac: 0.33,
  hindCannonFrac: 0.23,
  frontHalfSpan: 0.215,
  hindHalfSpan: 0.220,
  limbRadius: 0.056,
  muscleFullness: 1.06,
  footBlend: 0.0,
  footLength: 0.125,
  footWidth: 0.105,
  elbowBackOffset: 0.068,
  hockBackOffset: 0.135,
  spineFlex: 0.55,
  clayColor: 0xa49b8e,
};

/**
 * Domestic short-hair cat: agile supple elongated spine, rounded face with short dainty muzzle,
 * upright crisp triangular ears, nimble slender paws, long sweeping upright-curved tail.
 */
export const CAT_PARAMS: AnimalParams = {
  name: 'cat',
  coat: 'cat',
  shoulderHeight: 0.25,
  trunkLength: 0.35,
  chestDepth: 0.125,
  chestWidth: 0.062,
  waistDepth: 0.118,
  waistWidth: 0.056,
  rumpDepth: 0.128,
  rumpWidth: 0.064,
  withersLift: 0.006,
  rumpLift: 0.012,
  bellyTuck: 0.016,
  neckLength: 0.088,
  neckPitchRad: 0.68,
  neckBaseR: 0.048,
  neckTipR: 0.042,
  neckArch: 0.14,
  dewlapScale: 0.0,
  maneScale: 0.0,
  headLength: 0.090,
  headHeight: 0.072,
  headWidth: 0.062,
  snoutLength: 0.018,
  snoutTaper: 0.48,
  foreheadStop: 0.016,
  cheekJowl: 0.85,
  muzzleBoxy: 0.40,
  earLength: 0.062,
  earWidth: 0.040,
  earPitchRad: 0.08,
  earSplayRad: 0.26,
  earDroop: 0.0,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  hornScale: 0.0,
  tailLength: 0.34,
  tailPitchRad: 0.72,
  tailWidth: 0.018,
  tailFluff: 0.40,
  tailCurve: 0.52,
  tailFlow: 0.0,
  frontUpperFrac: 0.33,
  frontLowerFrac: 0.36,
  frontPasternFrac: 0.14,
  hindUpperFrac: 0.36,
  hindLowerFrac: 0.37,
  hindCannonFrac: 0.20,
  frontHalfSpan: 0.044,
  hindHalfSpan: 0.046,
  limbRadius: 0.018,
  muscleFullness: 1.00,
  footBlend: 1.0,
  footLength: 0.038,
  footWidth: 0.028,
  elbowBackOffset: 0.024,
  hockBackOffset: 0.046,
  spineFlex: 1.32,
  clayColor: 0xb38a68,
};

export const ANIMAL_SPECIES: Readonly<Record<AnimalSpeciesId, AnimalParams>> = {
  deer: DEER_PARAMS,
  shepherd: SHEPHERD_PARAMS,
  retriever: RETRIEVER_PARAMS,
  small_dog: SMALL_DOG_PARAMS,
  horse: HORSE_PARAMS,
  cow: COW_PARAMS,
  cat: CAT_PARAMS,
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smoothly blend any two animal parameter sets (`0 = a`, `1 = b`). */
export function blendAnimals(a: AnimalParams, b: AnimalParams, tRaw: number): AnimalParams {
  const t = Math.max(0, Math.min(1, tRaw));
  const lerpHex = (c1: number, c2: number): number => {
    const r = Math.round(lerp((c1 >> 16) & 255, (c2 >> 16) & 255, t));
    const g = Math.round(lerp((c1 >> 8) & 255, (c2 >> 8) & 255, t));
    const bl = Math.round(lerp(c1 & 255, c2 & 255, t));
    return (r << 16) | (g << 8) | bl;
  };
  return {
    name: t < 0.2 ? a.name : t > 0.8 ? b.name : `${a.name}-${b.name}`,
    coat: t < 0.5 ? a.coat : b.coat,
    shoulderHeight: lerp(a.shoulderHeight, b.shoulderHeight, t),
    trunkLength: lerp(a.trunkLength, b.trunkLength, t),
    chestDepth: lerp(a.chestDepth, b.chestDepth, t),
    chestWidth: lerp(a.chestWidth, b.chestWidth, t),
    waistDepth: lerp(a.waistDepth, b.waistDepth, t),
    waistWidth: lerp(a.waistWidth, b.waistWidth, t),
    rumpDepth: lerp(a.rumpDepth, b.rumpDepth, t),
    rumpWidth: lerp(a.rumpWidth, b.rumpWidth, t),
    withersLift: lerp(a.withersLift, b.withersLift, t),
    rumpLift: lerp(a.rumpLift, b.rumpLift, t),
    bellyTuck: lerp(a.bellyTuck, b.bellyTuck, t),
    neckLength: lerp(a.neckLength, b.neckLength, t),
    neckPitchRad: lerp(a.neckPitchRad, b.neckPitchRad, t),
    neckBaseR: lerp(a.neckBaseR, b.neckBaseR, t),
    neckTipR: lerp(a.neckTipR, b.neckTipR, t),
    neckArch: lerp(a.neckArch, b.neckArch, t),
    dewlapScale: lerp(a.dewlapScale, b.dewlapScale, t),
    maneScale: lerp(a.maneScale, b.maneScale, t),
    headLength: lerp(a.headLength, b.headLength, t),
    headHeight: lerp(a.headHeight, b.headHeight, t),
    headWidth: lerp(a.headWidth, b.headWidth, t),
    snoutLength: lerp(a.snoutLength, b.snoutLength, t),
    snoutTaper: lerp(a.snoutTaper, b.snoutTaper, t),
    foreheadStop: lerp(a.foreheadStop, b.foreheadStop, t),
    cheekJowl: lerp(a.cheekJowl, b.cheekJowl, t),
    muzzleBoxy: lerp(a.muzzleBoxy, b.muzzleBoxy, t),
    earLength: lerp(a.earLength, b.earLength, t),
    earWidth: lerp(a.earWidth, b.earWidth, t),
    earPitchRad: lerp(a.earPitchRad, b.earPitchRad, t),
    earSplayRad: lerp(a.earSplayRad, b.earSplayRad, t),
    earDroop: lerp(a.earDroop, b.earDroop, t),
    antlerScale: lerp(a.antlerScale, b.antlerScale, t),
    antlerSpread: lerp(a.antlerSpread, b.antlerSpread, t),
    hornScale: lerp(a.hornScale, b.hornScale, t),
    tailLength: lerp(a.tailLength, b.tailLength, t),
    tailPitchRad: lerp(a.tailPitchRad, b.tailPitchRad, t),
    tailWidth: lerp(a.tailWidth, b.tailWidth, t),
    tailFluff: lerp(a.tailFluff, b.tailFluff, t),
    tailCurve: lerp(a.tailCurve, b.tailCurve, t),
    tailFlow: lerp(a.tailFlow, b.tailFlow, t),
    frontUpperFrac: lerp(a.frontUpperFrac, b.frontUpperFrac, t),
    frontLowerFrac: lerp(a.frontLowerFrac, b.frontLowerFrac, t),
    frontPasternFrac: lerp(a.frontPasternFrac, b.frontPasternFrac, t),
    hindUpperFrac: lerp(a.hindUpperFrac, b.hindUpperFrac, t),
    hindLowerFrac: lerp(a.hindLowerFrac, b.hindLowerFrac, t),
    hindCannonFrac: lerp(a.hindCannonFrac, b.hindCannonFrac, t),
    frontHalfSpan: lerp(a.frontHalfSpan, b.frontHalfSpan, t),
    hindHalfSpan: lerp(a.hindHalfSpan, b.hindHalfSpan, t),
    limbRadius: lerp(a.limbRadius, b.limbRadius, t),
    muscleFullness: lerp(a.muscleFullness, b.muscleFullness, t),
    footBlend: lerp(a.footBlend, b.footBlend, t),
    footLength: lerp(a.footLength, b.footLength, t),
    footWidth: lerp(a.footWidth, b.footWidth, t),
    elbowBackOffset: lerp(a.elbowBackOffset, b.elbowBackOffset, t),
    hockBackOffset: lerp(a.hockBackOffset, b.hockBackOffset, t),
    spineFlex: lerp(a.spineFlex, b.spineFlex, t),
    clayColor: lerpHex(a.clayColor, b.clayColor),
  };
}

/** Approximate physical body mass (kg) from trunk ellipsoid + neck + limb volume. */
export function estimateAnimalMassKg(p: AnimalParams): number {
  const rAvgY = (p.chestDepth + p.waistDepth + p.rumpDepth) / 6;
  const rAvgX = (p.chestWidth + p.waistWidth + p.rumpWidth) / 3;
  const trunkVol = (4 / 3) * Math.PI * rAvgX * rAvgY * (p.trunkLength * 0.58);
  const neckVol = Math.PI * ((p.neckBaseR + p.neckTipR) * 0.5) ** 2 * p.neckLength;
  const limbsVol = 4 * Math.PI * (p.limbRadius * 1.15) ** 2 * p.shoulderHeight;
  return Math.max(2, (trunkVol + neckVol + limbsVol) * 980);
}

/** Effective functional leg length (m) for Froude-number gait selection (`Fr = v² / (g * L)`). */
export function functionalLegLength(p: AnimalParams): number {
  const frontSocketY = p.shoulderHeight - p.chestDepth * 0.24;
  return Math.max(0.16, frontSocketY);
}
