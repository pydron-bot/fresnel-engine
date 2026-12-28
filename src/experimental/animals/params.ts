/**
 * Unified parametric quadruped anatomy descriptor (`src/experimental/animals/params.ts`).
 * Pure TypeScript (zero Three.js / DOM imports).
 *
 * One set of numbers describes a white-tailed deer, a medium athletic dog (shepherd/pointer),
 * and every smooth morph between them (`blendAnimals(DEER, DOG, t)`).
 * Coordinate frame: `+Z` forward (head), `+Y` up, `+X` animal's left.
 */

export type AnimalGait = 'stand' | 'walk' | 'trot' | 'run';

export interface AnimalParams {
  readonly name: string;
  /** Withers/shoulder height from ground when standing relaxed (m). */
  readonly shoulderHeight: number;
  /** Distance from shoulder socket to hip socket along `+Z` (m). */
  readonly trunkLength: number;
  /** Ribcage vertical depth & half-width (m). */
  readonly chestDepth: number;
  readonly chestWidth: number;
  /** Waist/flank depth & half-width (tuck creates canine vs cervid silhouette!). */
  readonly waistDepth: number;
  readonly waistWidth: number;
  /** Pelvis/haunch depth & half-width (m). */
  readonly rumpDepth: number;
  readonly rumpWidth: number;
  /** Subtle extra rise at shoulder blades / pelvis relative to spine line (m). */
  readonly withersLift: number;
  readonly rumpLift: number;
  /** Spine belly upward tuck curve at waist (m). */
  readonly bellyTuck: number;
  /** Neck length, pitch above horizontal (rad), base/tip radii (m). */
  readonly neckLength: number;
  readonly neckPitchRad: number;
  readonly neckBaseR: number;
  readonly neckTipR: number;
  /** Head cranium & snout dimensions (m). */
  readonly headLength: number;
  readonly headHeight: number;
  readonly headWidth: number;
  readonly snoutLength: number;
  readonly snoutTaper: number;
  /** Forehead "stop" dip between brow and nasal bridge (strong in dogs, smooth wedge in deer). */
  readonly foreheadStop: number;
  /** Ears: length, width, pitch forward/up (rad), lateral splay (rad), tip droop (0..1). */
  readonly earLength: number;
  readonly earWidth: number;
  readonly earPitchRad: number;
  readonly earSplayRad: number;
  readonly earDroop: number;
  /** Branched antlers (0 = none, 1 = mature stag rack). */
  readonly antlerScale: number;
  readonly antlerSpread: number;
  /** Tail: length (m), pitch above horizontal at base (rad), width (m), fluff, upward curve. */
  readonly tailLength: number;
  readonly tailPitchRad: number;
  readonly tailWidth: number;
  readonly tailFluff: number;
  readonly tailCurve: number;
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
  /** Limb slenderness (`0.025` slender deer cannon -> `0.048` sturdy dog). */
  readonly limbRadius: number;
  /** `0` = crisp cloven hoof (unguligrade), `1` = cushioned paw (digitigrade). */
  readonly footBlend: number;
  /** Natural foot pad length & width (m). */
  readonly footLength: number;
  readonly footWidth: number;
  /** Rest elbow/stifle forward/back bias for silhouette tuning. */
  readonly elbowBackOffset: number;
  readonly hockBackOffset: number;
  /** Spine flexibility multiplier during gallop (0.5..1.4). */
  readonly spineFlex: number;
  /** Neutral clay albedo (coat/fur comes in step 2). */
  readonly clayColor: number;
}

/**
 * White-tailed deer (buck): tall slender legs, long high-set arched neck, alert large ears,
 * branched antlers, crisp wedge snout, short tucked flag tail, high narrow hooves.
 */
export const DEER_PARAMS: AnimalParams = {
  name: 'deer',
  shoulderHeight: 0.98,
  trunkLength: 0.96,
  chestDepth: 0.44,
  chestWidth: 0.195,
  waistDepth: 0.38,
  waistWidth: 0.175,
  rumpDepth: 0.42,
  rumpWidth: 0.195,
  withersLift: 0.068,
  rumpLift: 0.032,
  bellyTuck: 0.045,
  neckLength: 0.42,
  neckPitchRad: 1.00, // upright graceful stag carriage
  neckBaseR: 0.132,
  neckTipR: 0.076,
  headLength: 0.24,
  headHeight: 0.125,
  headWidth: 0.082,
  snoutLength: 0.155,
  snoutTaper: 0.38,
  foreheadStop: 0.008,
  earLength: 0.175,
  earWidth: 0.062,
  earPitchRad: 0.42,
  earSplayRad: 0.52,
  earDroop: 0.0,
  antlerScale: 0.85,
  antlerSpread: 0.28,
  tailLength: 0.20,
  tailPitchRad: -0.78,
  tailWidth: 0.058,
  tailFluff: 0.45,
  tailCurve: -0.22,
  frontUpperFrac: 0.30,
  frontLowerFrac: 0.33,
  frontPasternFrac: 0.26,
  hindUpperFrac: 0.33,
  hindLowerFrac: 0.36,
  hindCannonFrac: 0.28,
  frontHalfSpan: 0.125,
  hindHalfSpan: 0.128,
  limbRadius: 0.029,
  footBlend: 0.0,
  footLength: 0.074,
  footWidth: 0.048,
  elbowBackOffset: 0.055,
  hockBackOffset: 0.12,
  spineFlex: 0.90,
  clayColor: 0x9e8870,
};

/**
 * Athletic medium dog (shepherd / pointer build): compact muscular trunk, deep barrel chest,
 * agile waist tuck, strong arched neck, unmistakable forehead stop + boxy muzzle, alert ears,
 * graceful sweeping curved tail, muscular thighs/forearms and solid cushioned paws.
 */
export const DOG_PARAMS: AnimalParams = {
  name: 'dog',
  shoulderHeight: 0.58,
  trunkLength: 0.68,
  chestDepth: 0.33,
  chestWidth: 0.145,
  waistDepth: 0.245,
  waistWidth: 0.118,
  rumpDepth: 0.275,
  rumpWidth: 0.132,
  withersLift: 0.040,
  rumpLift: -0.015,
  bellyTuck: 0.078,
  neckLength: 0.20,
  neckPitchRad: 0.62,
  neckBaseR: 0.115,
  neckTipR: 0.088,
  headLength: 0.205,
  headHeight: 0.128,
  headWidth: 0.094,
  snoutLength: 0.115,
  snoutTaper: 0.68,
  foreheadStop: 0.036,
  earLength: 0.112,
  earWidth: 0.048,
  earPitchRad: 0.24,
  earSplayRad: 0.30,
  earDroop: 0.18,
  antlerScale: 0.0,
  antlerSpread: 0.0,
  tailLength: 0.40,
  tailPitchRad: 0.20,
  tailWidth: 0.038,
  tailFluff: 0.65,
  tailCurve: 0.52,
  frontUpperFrac: 0.33,
  frontLowerFrac: 0.36,
  frontPasternFrac: 0.15,
  hindUpperFrac: 0.36,
  hindLowerFrac: 0.36,
  hindCannonFrac: 0.20,
  frontHalfSpan: 0.098,
  hindHalfSpan: 0.100,
  limbRadius: 0.041,
  footBlend: 1.0,
  footLength: 0.088,
  footWidth: 0.060,
  elbowBackOffset: 0.065,
  hockBackOffset: 0.095,
  spineFlex: 1.05,
  clayColor: 0x9b9082,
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
    headLength: lerp(a.headLength, b.headLength, t),
    headHeight: lerp(a.headHeight, b.headHeight, t),
    headWidth: lerp(a.headWidth, b.headWidth, t),
    snoutLength: lerp(a.snoutLength, b.snoutLength, t),
    snoutTaper: lerp(a.snoutTaper, b.snoutTaper, t),
    foreheadStop: lerp(a.foreheadStop, b.foreheadStop, t),
    earLength: lerp(a.earLength, b.earLength, t),
    earWidth: lerp(a.earWidth, b.earWidth, t),
    earPitchRad: lerp(a.earPitchRad, b.earPitchRad, t),
    earSplayRad: lerp(a.earSplayRad, b.earSplayRad, t),
    earDroop: lerp(a.earDroop, b.earDroop, t),
    antlerScale: lerp(a.antlerScale, b.antlerScale, t),
    antlerSpread: lerp(a.antlerSpread, b.antlerSpread, t),
    tailLength: lerp(a.tailLength, b.tailLength, t),
    tailPitchRad: lerp(a.tailPitchRad, b.tailPitchRad, t),
    tailWidth: lerp(a.tailWidth, b.tailWidth, t),
    tailFluff: lerp(a.tailFluff, b.tailFluff, t),
    tailCurve: lerp(a.tailCurve, b.tailCurve, t),
    frontUpperFrac: lerp(a.frontUpperFrac, b.frontUpperFrac, t),
    frontLowerFrac: lerp(a.frontLowerFrac, b.frontLowerFrac, t),
    frontPasternFrac: lerp(a.frontPasternFrac, b.frontPasternFrac, t),
    hindUpperFrac: lerp(a.hindUpperFrac, b.hindUpperFrac, t),
    hindLowerFrac: lerp(a.hindLowerFrac, b.hindLowerFrac, t),
    hindCannonFrac: lerp(a.hindCannonFrac, b.hindCannonFrac, t),
    frontHalfSpan: lerp(a.frontHalfSpan, b.frontHalfSpan, t),
    hindHalfSpan: lerp(a.hindHalfSpan, b.hindHalfSpan, t),
    limbRadius: lerp(a.limbRadius, b.limbRadius, t),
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
  return Math.max(0.20, frontSocketY);
}
