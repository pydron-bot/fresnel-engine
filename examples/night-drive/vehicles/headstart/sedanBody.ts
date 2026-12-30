/**
 * Parametric bicubic B-spline midsize sedan body generator (pure TypeScript, zero Three.js imports).
 *
 * Adapted from `headstart/vehicles/body.py` so every body is a pure function of numeric dimensions
 * (`wheelbase`, `length`, `width`, `height`, `roofLine`, `nose`, `tail`, `wheels`, `lamps`)
 * returning plain typed arrays (`Float32Array`, `Uint32Array`) — ready for Studio's future vehicle
 * designer, Web Workers, or runtime rendering.
 *
 * Working frame (matching headstart): `x` forward, `y` left, `z` up (meters).
 * At `DEFAULT_SEDAN_SPEC`, every coordinate matches the sculpted Job 128b sedan identically.
 */
import type { Pt2 } from './cdt2d';
import {
  gapfloor, interp1, len3, panel, resample2, rounded2, sm, spline2, sub3, Surf, trimmed,
  type MeshCollector, type RawMeshBucket, type TrimmedData, type V3,
} from './geo';

/** Baseline reference constants matching the Job 128b sculpted sedan (`DEFAULT_SEDAN_SPEC`). */
export const BASE_SEDAN = {
  fx: 1.52,
  rx: -1.31,
  wheelbase: 2.83,
  xFront: 2.450,
  xRear: -2.440,
  midX: 0.005,
  length: 4.890,
  noseOverhang: 0.930,
  tailOverhang: 1.130,
  width: 1.830,
  halfW: 0.915,
  height: 1.440,
  beltHeight: 0.903,
  hub: 0.335,
  tr: 0.335,
  tw: 0.225,
  track: 0.795,
  arch: 0.372,
  rimR: 0.2355,
  hoodHeight: 0.800,
  cowlHeight: 0.985,
  deckHeight: 1.020,
  hoodCrown: 0.034,
  spoilerLip: 0.030,
  wsBaseX: 1.030,
  roofPeakX: -0.400,
  blBaseX: -1.800,
  roofHalfW: 0.565,
  exhaustSpread: 0.56,
} as const;

// Legacy baseline exports kept for callers importing defaults.
export const FX = BASE_SEDAN.fx;
export const RX = BASE_SEDAN.rx;
export const HUB = BASE_SEDAN.hub;
export const TR = BASE_SEDAN.tr;
export const TW = BASE_SEDAN.tw;
export const TRACK = BASE_SEDAN.track;
export const ARCH = BASE_SEDAN.arch;

export interface VehicleBodySpec {
  wheelbase: number;
  length: number;
  width: number;
  height: number;
  roofLine: {
    beltHeight: number;
    windshieldBaseX: number;
    roofPeakX: number;
    backglassBaseX: number;
    roofHalfWidth: number;
  };
  nose: {
    overhang: number;
    hoodHeight: number;
    cowlHeight: number;
    hoodCrown: number;
    grilleScale: number;
    intakeScale: number;
  };
  tail: {
    deckHeight: number;
    spoilerLip: number;
    diffuserScale: number;
    exhaustSpread: number;
  };
  wheels: {
    radius: number;
    width: number;
    trackHalf: number;
    archClearance: number;
    rimRatio: number;
    spokePairs: number;
    treadBlocks: number;
    caliperFrontDeg: number;
    caliperRearDeg: number;
  };
  lamps: {
    headlampHeightOffset: number;
    headlampWidthScale: number;
    drlEnabled: boolean;
    projectorCount: number;
    taillampHeightOffset: number;
    taillampWidthScale: number;
    tailLightBars: number;
  };
}

export type PartialVehicleBodySpec = {
  wheelbase?: number;
  length?: number;
  width?: number;
  height?: number;
  roofLine?: Partial<VehicleBodySpec['roofLine']>;
  nose?: Partial<VehicleBodySpec['nose']>;
  tail?: Partial<VehicleBodySpec['tail']>;
  wheels?: Partial<VehicleBodySpec['wheels']>;
  lamps?: Partial<VehicleBodySpec['lamps']>;
};

export interface VehicleBodyArrays {
  spec: VehicleBodySpec;
  buckets: RawMeshBucket[];
  wheels: {
    id: string;
    partKey: 'wheel_L' | 'wheel_R';
    brakeKey: 'brake_L' | 'brake_R';
    position: [number, number, number]; // Three.js car frame [X, Y, Z]
    radius: number;
    width: number;
    rear: boolean;
  }[];
  mirrors: {
    leftGlassCenter: [number, number, number];
    rightGlassCenter: [number, number, number];
  };
  lamps: {
    headlampOrigins: [number, number, number][];
    taillampOrigins: [number, number, number][];
  };
  eyeLocal: [number, number, number];
  triangleCount: number;
}

export const DEFAULT_SEDAN_SPEC: VehicleBodySpec = {
  wheelbase: BASE_SEDAN.wheelbase,
  length: BASE_SEDAN.length,
  width: BASE_SEDAN.width,
  height: BASE_SEDAN.height,
  roofLine: {
    beltHeight: BASE_SEDAN.beltHeight,
    windshieldBaseX: BASE_SEDAN.wsBaseX,
    roofPeakX: BASE_SEDAN.roofPeakX,
    backglassBaseX: BASE_SEDAN.blBaseX,
    roofHalfWidth: BASE_SEDAN.roofHalfW,
  },
  nose: {
    overhang: BASE_SEDAN.noseOverhang,
    hoodHeight: BASE_SEDAN.hoodHeight,
    cowlHeight: BASE_SEDAN.cowlHeight,
    hoodCrown: BASE_SEDAN.hoodCrown,
    grilleScale: 1.0,
    intakeScale: 1.0,
  },
  tail: {
    deckHeight: BASE_SEDAN.deckHeight,
    spoilerLip: BASE_SEDAN.spoilerLip,
    diffuserScale: 1.0,
    exhaustSpread: BASE_SEDAN.exhaustSpread,
  },
  wheels: {
    radius: BASE_SEDAN.tr,
    width: BASE_SEDAN.tw,
    trackHalf: BASE_SEDAN.track,
    archClearance: BASE_SEDAN.arch - BASE_SEDAN.tr,
    rimRatio: BASE_SEDAN.rimR / BASE_SEDAN.tr,
    spokePairs: 5,
    treadBlocks: 44,
    caliperFrontDeg: 200,
    caliperRearDeg: -20,
  },
  lamps: {
    headlampHeightOffset: 0.0,
    headlampWidthScale: 1.0,
    drlEnabled: true,
    projectorCount: 3,
    taillampHeightOffset: 0.0,
    taillampWidthScale: 1.0,
    tailLightBars: 2,
  },
};

export function createDefaultSedanSpec(): VehicleBodySpec {
  return {
    ...DEFAULT_SEDAN_SPEC,
    roofLine: { ...DEFAULT_SEDAN_SPEC.roofLine },
    nose: { ...DEFAULT_SEDAN_SPEC.nose },
    tail: { ...DEFAULT_SEDAN_SPEC.tail },
    wheels: { ...DEFAULT_SEDAN_SPEC.wheels },
    lamps: { ...DEFAULT_SEDAN_SPEC.lamps },
  };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function resolveSedanSpec(partial?: PartialVehicleBodySpec): VehicleBodySpec {
  const base = createDefaultSedanSpec();
  if (!partial) return base;
  const wheelbase = clamp(partial.wheelbase ?? base.wheelbase, 1.9, 4.2);
  const noseOverhang = clamp(partial.nose?.overhang ?? base.nose.overhang, 0.55, 1.55);
  const minLength = wheelbase + noseOverhang + 0.50;
  const length = clamp(partial.length ?? base.length, minLength, 6.8);
  const width = clamp(partial.width ?? base.width, 1.45, 2.35);
  const beltHeight = clamp(partial.roofLine?.beltHeight ?? base.roofLine.beltHeight, 0.65, 1.35);
  const height = clamp(partial.height ?? base.height, beltHeight + 0.30, 2.15);
  const radius = clamp(partial.wheels?.radius ?? base.wheels.radius, 0.24, 0.48);
  const widthW = clamp(partial.wheels?.width ?? base.wheels.width, 0.14, 0.38);
  const trackHalf = clamp(partial.wheels?.trackHalf ?? (base.wheels.trackHalf * (width / BASE_SEDAN.width)), 0.55, width * 0.5 - 0.04);
  const archClearance = clamp(partial.wheels?.archClearance ?? base.wheels.archClearance, 0.015, 0.09);
  const rimRatio = clamp(partial.wheels?.rimRatio ?? base.wheels.rimRatio, 0.52, 0.80);

  return {
    wheelbase,
    length,
    width,
    height,
    roofLine: {
      beltHeight,
      windshieldBaseX: partial.roofLine?.windshieldBaseX ?? base.roofLine.windshieldBaseX,
      roofPeakX: partial.roofLine?.roofPeakX ?? base.roofLine.roofPeakX,
      backglassBaseX: partial.roofLine?.backglassBaseX ?? base.roofLine.backglassBaseX,
      roofHalfWidth: clamp(partial.roofLine?.roofHalfWidth ?? (base.roofLine.roofHalfWidth * (width / BASE_SEDAN.width)), 0.42, width * 0.44),
    },
    nose: {
      overhang: noseOverhang,
      hoodHeight: clamp(partial.nose?.hoodHeight ?? base.nose.hoodHeight, 0.55, 1.25),
      cowlHeight: clamp(partial.nose?.cowlHeight ?? base.nose.cowlHeight, 0.72, 1.40),
      hoodCrown: clamp(partial.nose?.hoodCrown ?? base.nose.hoodCrown, 0.0, 0.08),
      grilleScale: clamp(partial.nose?.grilleScale ?? base.nose.grilleScale, 0.55, 1.35),
      intakeScale: clamp(partial.nose?.intakeScale ?? base.nose.intakeScale, 0.55, 1.35),
    },
    tail: {
      deckHeight: clamp(partial.tail?.deckHeight ?? base.tail.deckHeight, 0.70, 1.45),
      spoilerLip: clamp(partial.tail?.spoilerLip ?? base.tail.spoilerLip, 0.0, 0.09),
      diffuserScale: clamp(partial.tail?.diffuserScale ?? base.tail.diffuserScale, 0.55, 1.35),
      exhaustSpread: clamp(partial.tail?.exhaustSpread ?? base.tail.exhaustSpread, 0.25, 0.82),
    },
    wheels: {
      radius,
      width: widthW,
      trackHalf,
      archClearance,
      rimRatio,
      spokePairs: Math.round(clamp(partial.wheels?.spokePairs ?? base.wheels.spokePairs, 3, 10)),
      treadBlocks: Math.round(clamp(partial.wheels?.treadBlocks ?? base.wheels.treadBlocks, 16, 64)),
      caliperFrontDeg: partial.wheels?.caliperFrontDeg ?? base.wheels.caliperFrontDeg,
      caliperRearDeg: partial.wheels?.caliperRearDeg ?? base.wheels.caliperRearDeg,
    },
    lamps: {
      headlampHeightOffset: clamp(partial.lamps?.headlampHeightOffset ?? base.lamps.headlampHeightOffset, -0.35, 0.35),
      headlampWidthScale: clamp(partial.lamps?.headlampWidthScale ?? base.lamps.headlampWidthScale, 0.60, 1.25),
      drlEnabled: partial.lamps?.drlEnabled ?? base.lamps.drlEnabled,
      projectorCount: Math.round(clamp(partial.lamps?.projectorCount ?? base.lamps.projectorCount, 1, 4)),
      taillampHeightOffset: clamp(partial.lamps?.taillampHeightOffset ?? base.lamps.taillampHeightOffset, -0.35, 0.35),
      taillampWidthScale: clamp(partial.lamps?.taillampWidthScale ?? base.lamps.taillampWidthScale, 0.60, 1.25),
      tailLightBars: Math.round(clamp(partial.lamps?.tailLightBars ?? base.lamps.tailLightBars, 1, 3)),
    },
  };
}

export interface BodyContext {
  readonly spec: VehicleBodySpec;
  readonly fx: number;
  readonly rx: number;
  readonly xFront: number;
  readonly xRear: number;
  readonly hub: number;
  readonly tr: number;
  readonly tw: number;
  readonly track: number;
  readonly arch: number;
  readonly rimR: number;
  readonly scaleY: number;
  readonly clearanceLift: number;
  readonly halfW: number;
  readonly L: Surf;
  readonly G: Surf;
  readonly mapX: (x0: number) => number;
  readonly mapY: (y0: number) => number;
  readonly mapZ: (z0: number, x0: number) => number;
  readonly mapGX: (x0: number) => number;
  readonly mapGZ: (z0: number, x0: number) => number;
  readonly VL: (pts: Pt2[]) => Pt2[];
  readonly VG: (pts: Pt2[]) => Pt2[];
}

function linspace(a: number, b: number, n: number): number[] {
  if (n <= 1) return [a];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export function createBodyContext(specInput?: PartialVehicleBodySpec): BodyContext {
  const spec = resolveSedanSpec(specInput);
  const xFront = BASE_SEDAN.midX + spec.length * 0.5;
  const fx = xFront - spec.nose.overhang;
  const rx = fx - spec.wheelbase;
  const xRear = xFront - spec.length;
  const tr = spec.wheels.radius;
  const hub = tr;
  const tw = spec.wheels.width;
  const track = spec.wheels.trackHalf;
  const arch = tr + spec.wheels.archClearance;
  const rimR = tr * spec.wheels.rimRatio;
  const scaleY = spec.width / BASE_SEDAN.width;
  const clearanceLift = tr - BASE_SEDAN.tr;
  const halfW = spec.width * 0.5;

  const dBelt = spec.roofLine.beltHeight - BASE_SEDAN.beltHeight;
  const dNose = spec.nose.hoodHeight - BASE_SEDAN.hoodHeight;
  const dCowl = spec.nose.cowlHeight - BASE_SEDAN.cowlHeight;
  const dDeck = spec.tail.deckHeight - BASE_SEDAN.deckHeight;
  const crownRatio = BASE_SEDAN.hoodCrown > 0 ? spec.nose.hoodCrown / BASE_SEDAN.hoodCrown : 1;

  const mapX = (x0: number): number => {
    if (x0 >= BASE_SEDAN.fx) {
      return fx + ((x0 - BASE_SEDAN.fx) / (BASE_SEDAN.xFront - BASE_SEDAN.fx)) * (xFront - fx);
    }
    if (x0 <= BASE_SEDAN.rx) {
      return rx - ((BASE_SEDAN.rx - x0) / (BASE_SEDAN.rx - BASE_SEDAN.xRear)) * (rx - xRear);
    }
    return rx + ((x0 - BASE_SEDAN.rx) / (BASE_SEDAN.fx - BASE_SEDAN.rx)) * (fx - rx);
  };

  const mapY = (y0: number): number => y0 * scaleY;

  const beltShiftAt = (x0: number): number =>
    dBelt
    + (dNose - dBelt) * sm(1.50, 2.235, x0)
    + (dCowl - dBelt) * sm(0.4, 1.0, x0) * sm(1.75, 1.0, x0)
    + (dDeck - dBelt) * sm(-1.00, -2.30, x0);

  const mapZ = (z0: number, x0: number): number =>
    z0 + clearanceLift * sm(BASE_SEDAN.beltHeight, 0.175, z0) + beltShiftAt(x0) * sm(0.20, BASE_SEDAN.beltHeight, z0);

  // Greenhouse longitudinal landmarks scaled relative to beltline span.
  const wsX = mapX(spec.roofLine.windshieldBaseX);
  const peakX = mapX(spec.roofLine.roofPeakX);
  const blX = mapX(spec.roofLine.backglassBaseX);
  const mapGX = (x0: number): number => {
    if (x0 >= BASE_SEDAN.roofPeakX) {
      return peakX + ((x0 - BASE_SEDAN.roofPeakX) / (BASE_SEDAN.wsBaseX - BASE_SEDAN.roofPeakX)) * (wsX - peakX);
    }
    return peakX - ((BASE_SEDAN.roofPeakX - x0) / (BASE_SEDAN.roofPeakX - BASE_SEDAN.blBaseX)) * (peakX - blX);
  };

  const roofBaseZ = 0.925;
  const roofSpan0 = BASE_SEDAN.height - roofBaseZ;
  const mapGZ = (z0: number, x0: number): number => {
    const baseShift = beltShiftAt(x0);
    const baseNew = roofBaseZ + baseShift;
    const t = (z0 - roofBaseZ) / roofSpan0;
    return baseNew + t * (spec.height - baseNew);
  };

  // Lower body control net (identical to baseline at DEFAULT_SEDAN_SPEC).
  const xs = [1.85, 1.52, 1.10, 0.70, 0.25, -0.20, -0.65, -1.00, -1.31, -1.68, -2.02];
  const rawRows: [number, number, number, number, number, number, number][] = [
    [2.330, 0.180, 0.175, 0.200, 0.255, 0.815, -2.300],
    [2.395, 0.215, 0.205, 0.225, 0.295, 0.868, -2.375],
    [2.440, 0.330, 0.325, 0.335, 0.400, 0.894, -2.420],
    [2.450, 0.460, 0.470, 0.480, 0.530, 0.904, -2.440],
    [2.435, 0.585, 0.600, 0.620, 0.665, 0.912, -2.440],
    [2.390, 0.690, 0.715, 0.760, 0.800, 0.915, -2.425],
    [2.315, 0.758, 0.815, 0.868, 0.925, 0.905, -2.415],
  ];
  const net: V3[][] = Array.from({ length: 20 }, () => new Array<V3>(11));
  const fxW = [0, 0.018, 0.075, 0.205, 0.400];
  const fyW = [0, 0.33, 0.635, 0.865, 0.965];
  const fzW = [0, 0.1, 0.35, 0.7, 0.95];
  const ryW = [0.975, 0.885, 0.65, 0.33, 0];
  const rxW = [0.40, 0.175, 0.055, 0.012, 0];
  const rzW = [0.1, 0.4, 0.75, 1, 1];
  const ryS = [0.985, 0.985, 1, 1, 1];

  const ptL = (x0: number, y0: number, z0: number): V3 => [mapX(x0), mapY(y0), mapZ(z0, x0)];

  for (let k = 0; k < rawRows.length; k++) {
    const [xf, zf, zs0, zs1, zr, Y, xr] = rawRows[k];
    for (let i = 0; i < 5; i++) {
      net[i][k] = ptL(xf - fxW[i], fyW[i] * Y, zf + (zs0 - zf) * sm(0, 1, fzW[i]));
    }
    for (let i = 0; i < 11; i++) {
      const u = i / 10;
      const x = xs[i];
      const yy = Y - 0.012 * Math.pow(Math.abs(x / 2), 3) - 0.02 * sm(-1.3, -2.1, x) - 0.012 * sm(1.5, 1.9, x);
      net[5 + i][k] = ptL(x, yy, zs0 + (zs1 - zs0) * u);
    }
    for (let i = 0; i < 5; i++) {
      net[15 + i][k] = ptL(xr + rxW[i], ryW[i] * Y * ryS[i], zs1 + (zr - zs1) * sm(0, 1, rzW[i]));
    }
  }

  const k7: V3[] = [
    [2.235, 0, 0.800], [2.225, 0.28, 0.800], [2.18, 0.54, 0.801], [2.075, 0.725, 0.812],
    [1.93, 0.815, 0.832], [1.76, 0.862, 0.862], [1.50, 0.880, 0.892], [1.10, 0.882, 0.902],
    [0.70, 0.880, 0.903], [0.25, 0.878, 0.903], [-0.20, 0.876, 0.907], [-0.65, 0.873, 0.915],
    [-1.00, 0.870, 0.925], [-1.31, 0.862, 0.940], [-1.68, 0.838, 0.962], [-1.99, 0.790, 0.984],
    [-2.21, 0.690, 1.000], [-2.325, 0.50, 1.012], [-2.365, 0.26, 1.018], [-2.372, 0, 1.020],
  ];
  const k10: V3[] = [
    [1.00, 0, 0.985], [0.99, 0.15, 0.984], [0.965, 0.30, 0.981], [0.92, 0.44, 0.975],
    [0.86, 0.56, 0.966], [0.79, 0.655, 0.955], [0.70, 0.715, 0.945], [0.58, 0.745, 0.938],
    [0.42, 0.755, 0.935], [0.15, 0.76, 0.938], [-0.20, 0.76, 0.945], [-0.60, 0.755, 0.955],
    [-1.00, 0.735, 0.968], [-1.30, 0.69, 0.985], [-1.50, 0.61, 1.005], [-1.62, 0.50, 1.020],
    [-1.69, 0.37, 1.032], [-1.73, 0.24, 1.040], [-1.745, 0.12, 1.043], [-1.75, 0, 1.044],
  ];
  const hX = [0, 4, 7, 9, 13, 16, 19];
  const hY = [0.034, 0.032, 0.016, 0.010, 0.010, 0.012, 0.012];
  for (let i = 0; i < 20; i++) {
    const hz = interp1(i, hX, hY) * crownRatio;
    const p7 = ptL(k7[i][0], k7[i][1], k7[i][2]);
    const p10 = ptL(k10[i][0], k10[i][1], k10[i][2]);
    net[i][7] = p7;
    net[i][10] = p10;
    const d = sub3(p10, p7);
    net[i][8] = [p7[0] + d[0] * 0.34, p7[1] + d[1] * 0.34, p7[2] + d[2] * 0.34 + hz * 0.95];
    net[i][9] = [p7[0] + d[0] * 0.68, p7[1] + d[1] * 0.68, p7[2] + d[2] * 0.68 + hz * 0.90];
  }

  const sideStart = 0.62 * scaleY;
  const sideEnd = 0.80 * scaleY;
  const spoilerScale = BASE_SEDAN.spoilerLip > 0 ? spec.tail.spoilerLip / BASE_SEDAN.spoilerLip : 1;

  const sculpt = (pIn: V3, s: number, v: number): V3 => {
    let [x, y, z] = pIn;
    const side = sm(sideStart, sideEnd, y);
    for (const ax of [fx, rx]) {
      const r = Math.hypot(x - ax, z - hub);
      const t = (r - arch - 0.01) / 0.055;
      y += side * 0.013 * Math.exp(-t * t) * sm(0.95 + dBelt, 0.8 + dBelt, z);
    }
    const doorF = mapX(1.15), doorF1 = mapX(0.75), doorR = mapX(-1.05), doorR1 = mapX(-0.75);
    const doors = sm(doorF, doorF1, x) * sm(doorR, doorR1, x) * side;
    const dt = (z - (0.47 + dBelt * 0.5)) / 0.10;
    y -= doors * 0.016 * Math.exp(-dt * dt);
    const zc = 0.772 + dBelt + 0.030 * (0.8 - x) * 0.6;
    const run = side * sm(mapX(1.75), mapX(1.2), x) * sm(mapX(-2.15), mapX(-1.7), x);
    const ct = (z - zc - 0.055) / 0.03;
    y += run * (0.0075 * Math.exp(-Math.abs(z - zc) / 0.030) * (z < zc ? 1 : 0.55) - 0.004 * Math.exp(-ct * ct));
    const top = sm(6.9, 7.6, v) * sm(8.5, 6.5, s);
    const w = (0.34 - 0.10 * sm(mapX(1.0), mapX(2.2), x) + 0.10) * scaleY;
    z += top * 0.010 * sm(w + 0.05 * scaleY, w - 0.035 * scaleY, Math.abs(y));
    const nose = sm(mapX(1.95), mapX(2.25), x);
    const nt = (z - (0.405 + dNose * 0.45)) / 0.030;
    x -= nose * 0.016 * Math.exp(-nt * nt) * sm(0.85 * scaleY, 0.55 * scaleY, y);
    const tail = sm(mapX(-1.95), mapX(-2.2), x);
    const tt = (z - (0.60 + dDeck * 0.5)) / 0.10;
    const tl = (z - (1.0 + dDeck)) / 0.022;
    x += tail * spoilerScale * 0.030 * Math.exp(-tt * tt) * sm(0.80 * scaleY, 0.55 * scaleY, Math.abs(y));
    x -= tail * 0.018 * Math.exp(-tl * tl);
    return [x, y, z];
  };

  // Greenhouse control net scaled smoothly by beltHeight, height, roofLine & width.
  const roofScaleY = spec.roofLine.roofHalfWidth / BASE_SEDAN.roofHalfW;
  const st: [number, number, number, number, number, number, number][] = [
    [1.030, 0.972, 0.300, 0.700, 0.948, 0.752, 0.925],
    [0.830, 1.085, 0.275, 0.676, 1.045, 0.760, 0.925],
    [0.560, 1.218, 0.235, 0.642, 1.168, 0.766, 0.926],
    [0.300, 1.322, 0.190, 0.610, 1.268, 0.770, 0.928],
    [0.080, 1.388, 0.140, 0.585, 1.336, 0.772, 0.930],
    [-0.140, 1.424, 0.080, 0.570, 1.374, 0.772, 0.933],
    [-0.400, 1.440, 0.020, 0.565, 1.392, 0.771, 0.940],
    [-0.660, 1.432, 0, 0.562, 1.384, 0.768, 0.948],
    [-0.920, 1.400, -0.030, 0.556, 1.350, 0.760, 0.957],
    [-1.180, 1.338, -0.080, 0.552, 1.284, 0.744, 0.970],
    [-1.420, 1.240, -0.120, 0.552, 1.190, 0.724, 0.985],
    [-1.640, 1.128, -0.130, 0.560, 1.088, 0.700, 1.00],
    [-1.800, 1.036, -0.120, 0.580, 1.010, 0.680, 0.998],
  ];
  const gNet: V3[][] = st.map(([xc, zc, sw, yp0, zp, yb0, zb]) => {
    const yp = yp0 * roofScaleY;
    const yb = yb0 * scaleY;
    const X = (y: number) => mapGX(xc) - sw * Math.pow(y / Math.max(yp, 0.1), 2.2);
    const dx = yp - yb, dz = zp - zb;
    const h = Math.max(zp - zb, 0);
    const nx = 0.010 * Math.min(h / 0.3, 1) * 1.6;
    const row: Pt2[] = [
      [yb + 0.012 * scaleY, zb - 0.05],
      [yb, zb],
      [yb + dx * 0.40 + nx, zb + dz * 0.42],
      [yb + dx * 0.80 + nx * 0.8, zb + dz * 0.82],
      [yp + 0.006 * roofScaleY, zp + 0.002],
      [yp - 0.045 * roofScaleY, zp + (zc - zp) * 0.36],
      [yp - 0.18 * roofScaleY, zp + (zc - zp) * 0.72],
      [0.19 * roofScaleY, zp + (zc - zp) * 0.955],
      [0, zc],
    ];
    return row.map(([y, z], b): V3 => [b <= 1 ? X(yp) : X(Math.min(y, yp + 0.02)), y, mapGZ(z, xc)]);
  });

  const L = new Surf(net, { sym0: true, sym1: true, post: sculpt });
  const G = new Surf(gNet, { vsym1: true });
  const sideThreshL = 0.6 * scaleY;
  const sideThreshG = 0.5 * Math.min(scaleY, roofScaleY);
  const VL = (pts: Pt2[]): Pt2[] => L.inv(pts, [0, 2], (p) => p[1] > sideThreshL);
  const VG = (pts: Pt2[]): Pt2[] => G.inv(pts, [0, 2], (p) => p[1] > sideThreshG);

  return {
    spec, fx, rx, xFront, xRear, hub, tr, tw, track, arch, rimR, scaleY, clearanceLift, halfW,
    L, G, mapX, mapY, mapZ, mapGX, mapGZ, VL, VG,
  };
}

function arclen(surf: Surf, ks: number, kv: number): [number[], number[]] {
  const suOut: number[] = [0];
  let prev = surf.raw(0, kv);
  let acc = 0;
  for (let i = 1; i <= (surf.ns - 1) * 20; i++) {
    const p = surf.raw(i / 20, kv);
    acc += len3(sub3(p, prev));
    prev = p;
    if (i % 20 === 0) suOut.push(acc + suOut.length * 1e-3);
  }
  const svOut: number[] = [0];
  prev = surf.raw(ks, 0);
  acc = 0;
  for (let i = 1; i <= (surf.nv - 1) * 20; i++) {
    const p = surf.raw(ks, i / 20);
    acc += len3(sub3(p, prev));
    prev = p;
    if (i % 20 === 0) svOut.push(acc + svOut.length * 1e-3);
  }
  return [suOut, svOut];
}

function archCurve(ax: number, arch: number, hub: number, n: number): Pt2[] {
  return linspace((-27 * Math.PI) / 180, (207 * Math.PI) / 180, n).map((a) => [
    ax + arch * Math.cos(a),
    hub + arch * Math.sin(a),
  ]);
}

function lodGrid(n: number, q: number[]): number[] {
  const o: number[] = [];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < q[i]; k++) o.push(i + k / q[i]);
  o.push(n - 1);
  return o;
}

export function scaleSV(pts: Pt2[], sCenter: number, vCenter: number, sScale: number, vScale: number, vShift = 0): Pt2[] {
  return pts.map(([s, v]) => [
    sCenter + (s - sCenter) * sScale,
    clamp(vCenter + (v - vCenter) * vScale + vShift, 0.25, 9.75),
  ]);
}

export interface LowerState extends TrimmedData { su: number[]; sv: number[]; }
export interface GreenState extends TrimmedData { su: number[]; sv: number[]; dlo: Pt2[]; ws: Pt2[]; bl: Pt2[]; }

export function buildExterior(M: MeshCollector, ctx: BodyContext, D = 1.0, gaps = true, detail = 3, darkEdges = false): LowerState {
  const { L, VL, fx, rx, hub, arch, mapX, mapZ, spec } = ctx;
  const c = 0.024 * D;
  const [su, svRaw] = arclen(L, 9, 5);
  const sv = svRaw.map((v, i) => v + interp1(i, [0, 6, 10], [0, 0, 0.25]));
  const sIdx = Array.from({ length: 20 }, (_, i) => i);
  const vIdx = Array.from({ length: 11 }, (_, i) => i);
  const P = (q: Pt2[], closed = false): Pt2[] => {
    const m = resample2(q.map((p) => [interp1(p[0], sIdx, su), interp1(p[1], vIdx, sv)]), c, closed);
    return m.map((p) => [interp1(p[0], su, sIdx), interp1(p[1], sv, vIdx)]);
  };
  const na = Math.max(7, Math.floor(40 / D));
  const af = VL(archCurve(fx, arch, hub, na));
  const ar = VL(archCurve(rx, arch, hub, na));
  af[0][1] = af[af.length - 1][1] = ar[0][1] = ar[ar.length - 1][1] = 0;

  const sd = (pts: Pt2[]) => P(VL(spline2(pts.map(([x, z]) => [mapX(x), mapZ(z, x)]), 10)));
  const prm = (pts: Pt2[]) => P(spline2(pts, 10));

  const hlS = spec.lamps.headlampWidthScale;
  const hlV = spec.lamps.headlampHeightOffset * 2.5;
  const tlS = spec.lamps.taillampWidthScale;
  const tlV = spec.lamps.taillampHeightOffset * 2.5;
  const hlMap = (pts: Pt2[]) => scaleSV(pts, 1.62, 5.98, hlS, 1.0, hlV);
  const tlMap = (pts: Pt2[]) => scaleSV(pts, 19.0, 5.77, tlS, 1.0, tlV);

  const HL = prm(hlMap([[1.62, 5.72], [2.1, 5.50], [2.9, 5.36], [3.8, 5.34], [4.6, 5.60], [5.2, 6.05], [5.62, 6.52]]));
  const HU = prm(hlMap([[1.62, 6.24], [2.1, 6.33], [2.9, 6.42], [3.8, 6.52], [4.6, 6.66], [5.2, 6.70], [5.62, 6.52]]));
  const HC = prm(hlMap([[1.62, 5.72], [1.52, 5.98], [1.62, 6.24]]));
  const TL = prm(tlMap([[19, 5.55], [18, 5.54], [17.2, 5.42], [16.2, 5.16], [15.3, 5.26], [14.5, 5.87]]));
  const TU = prm(tlMap([[19, 5.98], [18, 6.0], [17.2, 6.08], [16.2, 6.18], [15.3, 6.20], [14.5, 5.87]]));
  const frontDoor = sd([[0.80, 0.925], [0.835, 0.82], [0.855, 0.66], [0.845, 0.50], [0.79, 0.30]]);
  const bline = sd([[-0.262, 0.945], [-0.262, 0.80], [-0.255, 0.60], [-0.238, 0.30]]);
  const rearDoor = sd([[-1.075, 0.975], [-1.10, 0.88], [-1.075, 0.80], [-0.985, 0.690], [-0.900, 0.56], [-0.858, 0.43], [-0.842, 0.30]]);
  const sill = sd([[1.175, 0.310], [0.80, 0.318], [0, 0.322], [-0.845, 0.325], [-0.97, 0.318]]);
  const hood = prm([[0, 6.50], [1.6, 6.56], [3.0, 6.66], [4.1, 6.93], [4.9, 7.30], [5.5, 7.85], [5.92, 8.65], [6.08, 9.4], [6.12, 10]]);
  const hoodL = prm([[5.62, 6.52], [5.50, 6.95], [5.05, 7.50]]);
  const fbump: Pt2[] = [HL[HL.length - 1], ...P(VL(spline2([[1.885, 0.60], [1.870, 0.53], [1.850, 0.480]].map(([x, z]) => [mapX(x), mapZ(z, x)]), 8)))];
  const rbump: Pt2[] = [TL[TL.length - 1], ...P(VL(spline2([[-1.83, 0.70], [-1.70, 0.60], [-1.640, 0.480]].map(([x, z]) => [mapX(x), mapZ(z, x)]), 8)))];
  const deck = prm([[19, 4.62], [18, 4.62], [17.25, 4.72], [17.0, 5.0], [16.96, 5.7], [16.75, 6.4], [16.2, 6.95], [15.35, 7.6], [14.7, 8.5], [14.35, 9.4], [14.25, 10]]);

  const gScale = spec.nose.grilleScale;
  const iScale = spec.nose.intakeScale;
  const dScale = spec.tail.diffuserScale;
  const grillePts = scaleSV([[0, 5.93], [0.9, 5.93], [1.3, 5.91], [1.41, 5.84], [1.39, 5.70], [1.2, 4.85], [1.05, 4.42], [0.92, 4.31], [0.6, 4.28], [0, 4.28]], 0, 5.10, gScale, 1.0);
  const intakePts = scaleSV([[0, 3.25], [1.2, 3.24], [1.95, 3.12], [2.25, 2.75], [2.15, 2.15], [1.7, 1.85], [0.8, 1.76], [0, 1.75]], 0, 2.50, iScale, 1.0);
  const diffPts = scaleSV([[19, 2.35], [18, 2.35], [17, 2.42], [16.2, 2.5], [15.6, 2.35], [15.5, 1.9], [16.1, 1.55], [17.3, 1.45], [19, 1.45]], 19, 1.90, dScale, 1.0);

  const cl: [string, Pt2[], boolean][] = [
    ['arch', af, false],
    ['arch', ar, false],
    ['gap', [[frontDoor[0][0], 10], ...frontDoor], false],
    ['gap', [[bline[0][0], 10], ...bline], false],
    ['gap', [[rearDoor[0][0], 10], ...rearDoor], false],
    ['gap', sill, false],
    ['gap', hood, false],
    ['gap', hoodL, false],
    ['lamp', HC, false],
    ['lamp', HL, false],
    ['lamp', HU, false],
    ['lamp', TL, false],
    ['lamp', TU, false],
    ['gap', fbump, false],
    ['gap', rbump, false],
    ['gap', deck, false],
    ['hole', P(spline2(grillePts, 6)), false],
    ['hole', P(spline2(intakePts, 8)), false],
    ['hole', P(rounded2([[2.75, 1.95], [3.55, 1.85], [3.95, 2.35], [3.85, 3.35], [3.55, 3.55], [3.05, 3.2]], 0.35, 4), true), true],
    ['hole', P(spline2([[19, 4.25], [18.2, 4.25], [17.75, 4.12], [17.65, 3.75], [17.8, 3.40], [18.3, 3.28], [19, 3.28]], 8)), false],
    ['hole', P(spline2(diffPts, 8)), false],
    ['gap', P([[0, 9.42], [5.0, 9.36], [6.3, 9.1]]), false],
  ];

  const seeds: [string, number, number][] = [
    ['cowl', 1, 9.7], ['hood', 0.3, 8], ['fender', 6.5, 7.2], ['fender', 7.3, 3],
    ['fdoor', 9, 5], ['rdoor', 11, 5], ['quarter', 14, 7], ['quarter', 12.95, 7],
    ['sill', 8.6, 0.8], ['fender', 7.0, 9], ['fbumper', 0.2, 4.2], ['fbumper', 4.6, 4],
    ['fbumper', 0.3, 6.2], ['rbumper', 15.8, 4], ['rbumper', 18.8, 2.8], ['trunk', 18.5, 8],
    ['trunk', 18.5, 4.8], ['hlamp', 1.62 + 1.58 * hlS, 6.1 + hlV],
    ['tlamp', 19 - 1.2 * tlS, 5.7 + tlV], ['tlamp', 19 - 3.4 * tlS, 5.8 + tlV],
    ['grille', 0.3 * gScale, 5.4], ['intake', 0.3 * iScale, 2.6], ['vent', 3.5, 2.6],
    ['plate', 18.8, 3.8], ['diff', 19 - 0.4 * dScale, 1.9], ['wellF', 6, 3], ['wellR', 13, 3], ['sill', 7.2, 0.5],
  ];

  let q = [5, 5, 6, 7, 6, 4, 4, 3, 2, 2, 2, 2, 3, 4, 4, 5, 7, 6, 5];
  let qv = [4, 4, 3, 3, 3, 4, 5, 6, 5, 5];
  if (D > 1) {
    const f = Math.pow(D, 0.8);
    q = q.map((v) => Math.max(1, Math.round(v / f)));
    qv = qv.map((v) => Math.max(1, Math.round(v / f)));
  }
  const an: number[] = [];
  for (let i = 0; i < 19; i++) {
    an.push((su[i + 1] - su[i]) * interp1(i, [0, 4, 6, 14, 15.5, 18], [1, 1, 0.4, 0.4, 1, 1]));
  }
  const sa = [0];
  for (const x of an) sa.push(sa[sa.length - 1] + x);

  const td = trimmed(L, cl, seeds, lodGrid(20, q), lodGrid(11, qv), sa, sv);
  const st = { edgemat: darkEdges ? 'dark' : undefined, strips: detail >= 2, gap: gaps ? 0.0022 : 0, r: gaps ? 0.0018 : 0 };
  for (const n of ['hood', 'fender', 'fdoor', 'rdoor', 'quarter', 'fbumper', 'rbumper', 'trunk']) {
    const T = td.reg.get(n);
    if (T) panel(M, 'body', 'paint', L, td.prm, T, td.lb, st);
  }
  const cowl = td.reg.get('cowl');
  if (cowl) panel(M, 'body', 'trim', L, td.prm, cowl, td.lb, st);
  const sillT = td.reg.get('sill');
  if (sillT) panel(M, 'body', 'paint', L, td.prm, sillT, td.lb, st);
  if (detail >= 2) gapfloor(M, 'body', 'dark', L, td.prm, td.lb, ['gap']);
  return { ...td, su, sv };
}

export function buildGreenhouse(M: MeshCollector, ctx: BodyContext, D = 1.0, detail = 3, darkEdges = false): GreenState {
  const { G, VG, mapGX, mapGZ } = ctx;
  const c = 0.022 * D;
  const su: number[] = [0];
  let prev = G.raw(0, 8);
  let acc = 0;
  for (let i = 1; i <= 240; i++) {
    const p = G.raw(i / 20, 8);
    acc += len3(sub3(p, prev));
    prev = p;
    if (i % 20 === 0) su.push(acc + su.length * 1e-3);
  }
  const sv: number[] = [0];
  prev = G.raw(6, 0);
  acc = 0;
  for (let i = 1; i <= 160; i++) {
    const p = G.raw(6, i / 20);
    acc += len3(sub3(p, prev));
    prev = p;
    if (i % 20 === 0) sv.push(acc + sv.length * 1e-3);
  }
  const sIdx = Array.from({ length: 13 }, (_, i) => i);
  const vIdx = Array.from({ length: 9 }, (_, i) => i);
  const P = (q: Pt2[], closed = false): Pt2[] => {
    const m = resample2(q.map((p) => [interp1(p[0], sIdx, su), interp1(p[1], vIdx, sv)]), c, closed);
    return m.map((p) => [interp1(p[0], su, sIdx), interp1(p[1], sv, vIdx)]);
  };
  const mapG2 = (pts: Pt2[]) => pts.map(([x, z]): Pt2 => [mapGX(x), mapGZ(z, x)]);
  const sg = (pts: Pt2[], r: number[]) => P(VG(rounded2(mapG2(pts), r, 6)), true);
  const prm = (pts: Pt2[]) => P(spline2(pts, 10));
  const ln = (pts: Pt2[]) => P(VG(mapG2(pts)));

  const dlo = sg(
    [[0.625, 0.945], [0.36, 1.090], [0.10, 1.240], [-0.10, 1.322], [-0.40, 1.355], [-0.70, 1.343],
      [-0.95, 1.295], [-1.18, 1.195], [-1.345, 1.085], [-1.335, 1.010], [-1.10, 0.985], [-0.3, 0.953]],
    [0.03, 0.2, 0.3, 0.3, 0.5, 0.4, 0.35, 0.3, 0.05, 0.04, 0.1, 0.3],
  );
  const ws = prm([[0.10, 8], [0.12, 6.6], [0.18, 5.4], [0.30, 4.80], [0.7, 4.68], [1.5, 4.66], [2.5, 4.68], [3.3, 4.74], [3.72, 4.95], [3.86, 5.5], [3.92, 6.6], [3.94, 8]]);
  const bl = prm([[8.42, 8], [8.44, 6.6], [8.52, 5.5], [8.7, 4.95], [9.2, 4.72], [10.2, 4.68], [11.1, 4.72], [11.5, 4.95], [11.62, 5.6], [11.66, 6.8], [11.67, 8]]);
  const wi = prm([[0.36, 8], [0.38, 6.6], [0.44, 5.5], [0.62, 5.02], [1.0, 4.88], [1.6, 4.86], [2.5, 4.88], [3.15, 4.96], [3.50, 5.25], [3.62, 6.0], [3.55, 7.0], [3.36, 7.35], [3.33, 8]]);
  const bi = prm([[8.62, 8], [8.64, 6.6], [8.72, 5.6], [8.95, 5.12], [9.4, 4.94], [10.2, 4.90], [10.9, 4.95], [11.2, 5.2], [11.32, 5.8], [11.36, 6.8], [11.37, 8]]);
  const b1 = ln([[-0.205, 0.93], [-0.235, 1.36]]);
  const b2 = ln([[-0.300, 0.93], [-0.330, 1.37]]);
  const q1 = ln([[-1.065, 0.96], [-1.020, 1.29]]);
  const q2 = ln([[-1.090, 0.96], [-1.045, 1.285]]);

  const cl: [string, Pt2[], boolean][] = [
    ['dlo', dlo, true], ['glass', ws, false], ['glass', bl, false], ['frit', wi, false], ['frit', bi, false],
    ['bar', b1, false], ['bar', b2, false], ['bar', q1, false], ['bar', q2, false],
  ];
  const sideSeeds: [string, number, number][] = (
    [['gf', [0.1, 1.1]], ['bp', [-0.265, 1.1]], ['gr', [-0.7, 1.1]], ['bar', [-1.063, 1.1]], ['gq', [-1.18, 1.1]]] as [string, Pt2][]
  ).map(([n, pt]) => {
    const svp = VG([[mapGX(pt[0]), mapGZ(pt[1], pt[0])]])[0];
    return [n, svp[0], svp[1]];
  });
  const seeds: [string, number, number][] = [
    ['wsf', 0.22, 7.5], ['ws', 2, 7], ['backf', 8.52, 7.5], ['back', 10, 7],
    ...sideSeeds,
    ['roof', 6, 7], ['roof', 1.5, 4.3], ['roof', 0.02, 7.5], ['roof', 11.9, 7],
  ];

  let q = [5, 4, 4, 4, 5, 4, 3, 3, 4, 4, 4, 4];
  let qv = [1, 3, 3, 4, 8, 6, 4, 3];
  if (D > 1) {
    const f = Math.pow(D, 0.8);
    q = q.map((v) => Math.max(1, Math.round(v / f)));
    qv = qv.map((v) => Math.max(1, Math.round(v / f)));
  }
  const td = trimmed(G, cl, seeds, lodGrid(13, q), lodGrid(9, qv), su, sv);
  const roof = td.reg.get('roof');
  if (roof) panel(M, 'body', 'paint', G, td.prm, roof, td.lb, { gap: 0.002, r: 0.002, depth: 0.012, strips: detail >= 2, edgemat: darkEdges ? 'dark' : undefined });
  const a = { strips: false, gap: 0, r: 0, off: -0.004 };
  const glassMap: [string, string][] = [
    ['ws', 'glass'], ['back', 'glassdark'], ['gf', 'glass'], ['gr', 'glassdark'], ['gq', 'glassdark'],
    ['wsf', 'black'], ['backf', 'black'], ['bp', 'black'], ['bar', 'black'],
  ];
  for (const [n, m] of glassMap) {
    const T = td.reg.get(n);
    if (T) panel(M, m.startsWith('g') ? 'glass' : 'body', m, G, td.prm, T, td.lb, a);
  }
  return { ...td, su, sv, dlo, ws, bl };
}
