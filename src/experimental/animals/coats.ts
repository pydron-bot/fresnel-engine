/**
 * Species coat profiles & anatomical fur-groom evaluator (`src/experimental/animals/coats.ts`).
 * Pure TypeScript (zero Three.js / DOM imports) — feeds directly into `FurCoat` (`furComb`/`furTone`)
 * or any other fur/hair renderer.
 */
import type { AnimalCoatId, AnimalParams } from './params';
import type { AnimalRestSkeleton } from './mesh';

export interface AnimalCoatProfile {
  /** Base look numbers matching `FurLook` (`src/experimental/fur/coat.ts`). */
  readonly length: number;
  readonly vary: number;
  readonly lie: number;
  readonly under: number;
  readonly underLength: number;
  readonly width: number;
  readonly clump: number;
  readonly curl: number;
  readonly turns: number;
  readonly frizz: number;
  readonly droop: number;
  readonly soft: number;
  readonly main: number;
  readonly light: number;
  readonly dark: number;
  readonly marks: number;
  readonly base: number;
  readonly ticking: number;
  readonly shine: number;
  readonly glow: number;
  readonly frost: number;
  /** Physical fur length in metres at the torso flank (`FurAt.length`). */
  readonly bodyFurM: number;
  /** Keratin/mane/tail hair hex color for `hairCurtain` & `hardParts`. */
  readonly maneColor: number;
  readonly hoofColor: number;
  readonly antlerColor: number;
  readonly eyeColor: number;
  readonly noseColor: number;
}

export const ANIMAL_COAT_PROFILES: Readonly<Record<AnimalCoatId, AnimalCoatProfile>> = {
  deer: {
    length: 1.0, vary: 0.24, lie: 1.24, under: 0.45, underLength: 0.68, width: 0.00062, clump: 0.24, curl: 0.005, turns: 0.4, frizz: 0.10, droop: 0.02, soft: 0.5,
    main: 0x996b42, light: 0xf4ead8, dark: 0x3b281c, marks: 1.0, base: 0x734e30, ticking: 0.10, shine: 0.62, glow: 0.72, frost: 0,
    bodyFurM: 0.024, maneColor: 0x5d4129, hoofColor: 0x201d1a, antlerColor: 0xb9aa92, eyeColor: 0x16120e, noseColor: 0x1a1615,
  },
  shepherd: {
    length: 1.0, vary: 0.28, lie: 1.14, under: 0.52, underLength: 0.68, width: 0.00058, clump: 0.36, curl: 0.008, turns: 0.55, frizz: 0.14, droop: 0.08, soft: 0.85,
    main: 0xc28a4e, light: 0xe6c89d, dark: 0x1c1816, marks: 1.0, base: 0x7b5636, ticking: 0.10, shine: 0.78, glow: 0.70, frost: 0,
    bodyFurM: 0.032, maneColor: 0x1c1816, hoofColor: 0x2a2420, antlerColor: 0xb9aa92, eyeColor: 0x2d1e12, noseColor: 0x181515,
  },
  retriever: {
    length: 1.12, vary: 0.26, lie: 1.16, under: 0.42, underLength: 0.64, width: 0.00056, clump: 0.48, curl: 0.022, turns: 0.80, frizz: 0.12, droop: 0.30, soft: 1.15,
    main: 0xd9a157, light: 0xf4dfb4, dark: 0x9b642c, marks: 0.92, base: 0xae793c, ticking: 0.02, shine: 0.95, glow: 0.80, frost: 0,
    bodyFurM: 0.044, maneColor: 0xc68e46, hoofColor: 0x2a2420, antlerColor: 0xb9aa92, eyeColor: 0x2e1e12, noseColor: 0x201a18,
  },
  small_dog: {
    length: 1.0, vary: 0.18, lie: 1.26, under: 0.30, underLength: 0.70, width: 0.00052, clump: 0.18, curl: 0.004, turns: 0.3, frizz: 0.08, droop: 0.02, soft: 0.5,
    main: 0xbc7d46, light: 0xf5efe6, dark: 0x201a18, marks: 1.0, base: 0x8d5c33, ticking: 0.02, shine: 0.72, glow: 0.70, frost: 0,
    bodyFurM: 0.015, maneColor: 0x201a18, hoofColor: 0x2c2623, antlerColor: 0xb9aa92, eyeColor: 0x261a12, noseColor: 0x191514,
  },
  horse: {
    length: 1.0, vary: 0.14, lie: 1.44, under: 0.15, underLength: 0.78, width: 0.00072, clump: 0.10, curl: 0.0, turns: 0.0, frizz: 0.03, droop: 0.0, soft: 0.25,
    main: 0x6f391f, light: 0x995532, dark: 0x151110, marks: 1.0, base: 0x522a16, ticking: 0.0, shine: 1.05, glow: 0.52, frost: 0,
    bodyFurM: 0.018, maneColor: 0x130f0e, hoofColor: 0x221f1c, antlerColor: 0xb9aa92, eyeColor: 0x1a120d, noseColor: 0x221a18,
  },
  cow: {
    length: 1.0, vary: 0.20, lie: 1.30, under: 0.25, underLength: 0.74, width: 0.00070, clump: 0.20, curl: 0.006, turns: 0.4, frizz: 0.09, droop: 0.02, soft: 0.40,
    main: 0xeee9df, light: 0xf8f5ef, dark: 0x1a1817, marks: 1.0, base: 0xd0c8bc, ticking: 0.0, shine: 0.65, glow: 0.65, frost: 0,
    bodyFurM: 0.020, maneColor: 0x1a1817, hoofColor: 0x2b2723, antlerColor: 0xd0c6b2, eyeColor: 0x1e1610, noseColor: 0x5d4542,
  },
  cat: {
    length: 1.0, vary: 0.22, lie: 1.22, under: 0.48, underLength: 0.70, width: 0.00046, clump: 0.28, curl: 0.005, turns: 0.3, frizz: 0.10, droop: 0.02, soft: 0.75,
    main: 0xd47d38, light: 0xf7eee2, dark: 0x5e2c14, marks: 1.0, base: 0xa65c26, ticking: 0.08, shine: 0.85, glow: 0.80, frost: 0,
    bodyFurM: 0.019, maneColor: 0x5e2c14, hoofColor: 0x3b2a22, antlerColor: 0xb9aa92, eyeColor: 0x809c44, noseColor: 0xb67272,
  },
};

export interface AnimalGroomSample {
  wayX: number;
  wayY: number;
  wayZ: number;
  flat: number;
  length: number;
  light: number;
  dark: number;
  thick: number;
  open: number;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Evaluate anatomical hair direction, length, thickness, and light/dark markings at rest vertex `(x, y, z)`. */
export function evaluateAnimalGroom(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  p: AnimalParams,
  sk: AnimalRestSkeleton,
  out: AnimalGroomSample,
): void {
  const profile = ANIMAL_COAT_PROFILES[p.coat];
  const sc = p.shoulderHeight;
  const hPos = sk.restPos[5]; // HEAD bone
  const ax = Math.abs(px);

  const distHead = Math.hypot(px - hPos.x, py - hPos.y, pz - hPos.z);
  const onHead = distHead < p.headLength * 1.45;
  const onEar = onHead && py > hPos.y + p.headHeight * 0.25 && ax > p.headWidth * 0.48;
  const lowLeg = 1 - smooth(sc * 0.08, sc * 0.38, py);
  const onBelly = smooth(-0.15, -0.78, ny) * smooth(sc * 0.16, sc * 0.36, py) * (1 - (onHead ? 1 : 0));
  const onBack = smooth(0.18, 0.85, ny) * (onHead ? 0 : 1);
  const onTail = pz < sk.hindSocketZ - p.rumpDepth * 0.32;
  const onMuzzle = onHead && pz > hPos.z + p.headLength * 0.28;

  // Hair lies backward (`-Z`) & slightly downward (`-Y`) along trunk/neck/head, straight down legs!
  let wx = 0, wy = -0.38, wz = -0.92;
  if (py < sk.chestBottomY + sc * 0.08 && !onHead && !onTail) {
    wy = -0.94; wz = -0.32;
  } else if (onHead) {
    wx = px * 1.4; wy = 0.22; wz = -0.95;
  } else if (onTail) {
    wy = -0.55; wz = -0.82;
  }
  const wl = Math.hypot(wx, wy, wz) || 1;
  out.wayX = wx / wl;
  out.wayY = wy / wl;
  out.wayZ = wz / wl;

  // Length tapers nicely on muzzle, lower legs, ears; thickens on neck ruff/tail!
  let len = profile.bodyFurM;
  if (onHead) len *= (p.coat === 'deer' ? 0.30 : 0.42);
  if (onMuzzle) len *= (p.coat === 'deer' ? 0.48 : 0.55);
  if (onEar) len *= 0.45;
  if (lowLeg > 0.2) len *= 1 - lowLeg * 0.55;
  if (onTail) len *= 1.0 + p.tailFluff * 0.95;
  if (p.coat === 'retriever') {
    // Soft feathering along chest/brisket, belly, and backs of legs!
    const chestRuff = smooth(sk.frontSocketZ - p.chestDepth * 0.3, sk.frontSocketZ + p.chestDepth * 0.3, pz) * smooth(sc * 0.28, sc * 0.56, py);
    len *= 1.0 + chestRuff * 0.55 + onBelly * 0.38 + (onTail ? 0.5 : 0);
  }
  if (p.coat === 'shepherd') {
    const ruff = smooth(sk.frontSocketZ - p.chestDepth * 0.2, sk.frontSocketZ + p.chestDepth * 0.4, pz) * smooth(sc * 0.42, sc * 0.72, py);
    len *= 1.0 + ruff * 0.38;
  }

  const dEyeL = Math.hypot(px - sk.eyeLeft.x, py - sk.eyeLeft.y, pz - sk.eyeLeft.z);
  const dEyeR = Math.hypot(px - sk.eyeRight.x, py - sk.eyeRight.y, pz - sk.eyeRight.z);
  const dEye = Math.min(dEyeL, dEyeR);
  const dNose = Math.hypot(px - sk.noseTip.x, py - sk.noseTip.y, pz - sk.noseTip.z);
  if (p.coat === 'deer') {
    if (dEye < sk.eyeRadius * 1.50) len *= 0.14;
    if (dNose < p.headWidth * 0.36) len *= 0.12;
  }

  let light = 0;
  let dark = 0;
  let open = onEar ? 1.8 : 1.0;

  // Species-specific iconic coat markings!
  switch (p.coat) {
    case 'deer': {
      // Cream white throat, belly, inner thighs, rump flag underside, delicate eye ring & white chin/lip bib!
      const throat = smooth(sk.frontSocketZ, sk.frontSocketZ + p.chestDepth * 0.35, pz) * smooth(0.0, -0.55, ny) * smooth(sc * 0.4, sc * 0.9, py);
      const rumpFlag = (pz < sk.hindSocketZ - p.rumpDepth * 0.14) ? smooth(0.35, -0.25, ny) : 0;
      const eyeRing = (1 - smooth(sk.eyeRadius * 1.05, sk.eyeRadius * 1.65, dEye)) * 0.58;
      const chinWhite = onHead ? smooth(sk.noseTip.z - 0.048, sk.noseTip.z - 0.008, pz) * smooth(0.05, -0.45, ny) * 0.92 : 0;
      light = clamp01(Math.max(onBelly * 0.95, throat * 0.85, rumpFlag * 1.0, onEar ? 0.32 : 0, eyeRing, chinWhite));
      // Sleek dark forehead/nasal bridge stripe, crisp dark nose-muzzle rim, dark lid line, upper tail & ankles!
      const forehead = onHead ? smooth(hPos.y + p.headHeight * 0.06, hPos.y + p.headHeight * 0.44, py) * (1 - smooth(0.010, 0.042, ax)) * 0.68 : 0;
      const noseBorder = (1 - smooth(p.headWidth * 0.24, p.headWidth * 0.46, dNose)) * 0.92;
      const lidDark = (1 - smooth(sk.eyeRadius * 0.85, sk.eyeRadius * 1.24, dEye)) * 0.96;
      const tailTop = onTail ? smooth(-0.1, 0.7, ny) * 0.78 : 0;
      dark = clamp01(Math.max(forehead, noseBorder, lidDark, tailTop, lowLeg * 0.42, onEar ? 0.32 : 0));
      break;
    }
    case 'shepherd': {
      // Classic black-saddle & tan German Shepherd mask/ears/back/upper-tail!
      const saddleZ = smooth(sk.hindSocketZ - 0.18, sk.hindSocketZ + 0.15, pz) * (1 - smooth(sk.frontSocketZ * 0.55, sk.frontSocketZ * 1.05, pz));
      const saddleY = smooth(sc * 0.46, sc * 0.60, py);
      const saddle = saddleZ * Math.max(saddleY, onBack * 0.95);
      const mask = onMuzzle ? 0.92 : (onHead && py > hPos.y - p.headHeight * 0.12 && pz > hPos.z) ? 0.55 : 0;
      const tailDark = onTail ? smooth(-0.2, 0.6, ny) * 0.9 : 0;
      dark = clamp01(Math.max(saddle * 0.96, mask, onEar ? 0.85 : 0, tailDark));
      light = clamp01(Math.max(onBelly * 0.48, (lowLeg * 0.45) * (1 - dark)));
      break;
    }
    case 'retriever': {
      // Warm honey-gold with creamy feathering on belly/chest/tail-under, richer copper back & ears!
      light = clamp01(Math.max(onBelly * 0.88, onTail ? smooth(0.15, -0.5, ny) * 0.75 : 0, lowLeg * 0.25));
      dark = clamp01(Math.max(onBack * 0.42, onEar ? 0.58 : 0));
      break;
    }
    case 'small_dog': {
      // Classic Beagle tricolor: white blaze/muzzle/chest/belly/socks, black saddle & rich tan ears/head!
      const saddle = smooth(sk.hindSocketZ - 0.08, sk.hindSocketZ + 0.08, pz) * (1 - smooth(sk.frontSocketZ * 0.48, sk.frontSocketZ * 0.95, pz)) * smooth(sc * 0.30, sc * 0.42, py);
      const chestWhite = smooth(sk.frontSocketZ - 0.02, sk.frontSocketZ + 0.14, pz) * smooth(sc * 0.34, sc * 0.16, py);
      const blaze = onHead ? (1 - smooth(0.008, 0.024, ax)) * smooth(hPos.z, hPos.z + p.headLength * 0.45, pz) : 0;
      const tailTip = onTail && pz < sk.restPos[8].z + 0.04 ? 0.95 : 0;
      dark = clamp01(Math.max(saddle * 0.98, onTail && tailTip < 0.2 ? onBack * 0.85 : 0));
      light = clamp01(Math.max(onBelly * 0.96, chestWhite * 0.95, lowLeg * 0.90, blaze * 0.92, tailTip) * (1 - dark * 0.85));
      break;
    }
    case 'horse': {
      // Classic Bay: glossy mahogany-bay body with jet-black "points" (lower legs, ear tips, nose, mane/tail)!
      const legPoints = 1 - smooth(sc * 0.22, sc * 0.48, py);
      const earTip = onEar ? smooth(hPos.y + p.headHeight * 0.55, hPos.y + p.headHeight * 0.95, py) : 0;
      dark = clamp01(Math.max(legPoints * 0.96, onMuzzle ? 0.82 : 0, earTip * 0.90, onTail ? 0.85 : 0));
      light = clamp01(onBelly * 0.28 * (1 - dark));
      break;
    }
    case 'cow': {
      // Bold iconic Holstein black-and-white dairy cow blotches!
      const n1 = Math.sin(pz * 3.8 + 0.6) * Math.cos(py * 4.5 - 0.4) + Math.sin(ax * 6.2 + pz * 2.1) * 0.5;
      const patch = smooth(0.28, 0.52, n1);
      const headMask = onHead && (ax > p.headWidth * 0.36 || py > hPos.y + p.headHeight * 0.35);
      const tailDark = onTail && py < sc * 0.45 ? 0.95 : 0;
      dark = clamp01(Math.max(patch * 0.96, headMask ? 0.92 : 0, onEar ? 0.95 : 0, tailDark));
      light = clamp01((1 - dark) * 0.68);
      break;
    }
    case 'cat': {
      // Ginger mackerel tabby: dark russet flank stripes, cream chin/bib/belly/paws, ringed tail!
      const stripe = Math.pow(Math.max(0, Math.sin(pz * 68 + py * 14)), 2.2) * (1 - onBelly) * smooth(0.10, 0.32, py);
      const spineStripe = (1 - smooth(0.010, 0.025, ax)) * onBack;
      const tailRing = onTail ? Math.pow(Math.max(0, Math.sin(pz * 75)), 2.0) : 0;
      dark = clamp01(Math.max(stripe * 0.72, spineStripe * 0.85, tailRing * 0.85, onEar ? 0.35 : 0));
      light = clamp01(Math.max(onBelly * 0.95, lowLeg * 0.88, onMuzzle ? 0.85 : 0) * (1 - dark * 0.7));
      break;
    }
  }

  out.flat = 0.82;
  out.length = Math.max(0.0025, len);
  out.light = light;
  out.dark = dark;
  out.thick = onMuzzle ? 0.55 : onEar ? 0.65 : 1.0;
  out.open = open;
}
