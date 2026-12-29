/**
 * Exact bare-body measurements, analytical SDF collision shell, and rig helpers
 * matching `examples/studio-person/`'s woman (1.70 m tall, identical face/head/bone proportions).
 *
 * Pure TypeScript (no DOM / WebGL / `three/webgpu` imports) so the offline pattern baker
 * can run directly in Node.
 */

export const BONE_NAMES = [
  'root',
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'upperArmL',
  'lowerArmL',
  'handL',
  'upperArmR',
  'lowerArmR',
  'handR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
] as const;

export type BoneName = (typeof BONE_NAMES)[number];
export const BONE_INDEX: Record<BoneName, number> = Object.fromEntries(
  BONE_NAMES.map((name, i) => [name, i]),
) as Record<BoneName, number>;

export type Vec3 = [number, number, number];

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-9), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Monotone cubic Hermite interpolation (matches `examples/studio-person/mesh.ts:curve`). */
export function curve(keys: readonly number[], values: readonly number[], x: number): number {
  let i = 0;
  while (i + 2 < keys.length && keys[i + 1] < x) i++;
  const j = i + 1;
  const l = Math.max(0, i - 1);
  const r = Math.min(keys.length - 1, j + 1);
  const h = keys[j] - keys[i] || 1e-9;
  const t = clamp((x - keys[i]) / h, 0, 1);
  const tangent = (a: number, b: number, c: number) => {
    const d = (values[b] - values[a]) / (keys[b] - keys[a] || 1e-9);
    const e = (values[c] - values[b]) / (keys[c] - keys[b] || 1e-9);
    return d * e > 0 ? (2 * d * e) / (d + e) : 0;
  };
  return (
    lerp(values[i], values[j], t * t * (3 - 2 * t)) +
    h * t * (1 - t) * ((1 - t) * tangent(l, i, j) - t * tangent(i, j, r))
  );
}

/** Exact humanoid proportions of `examples/studio-person/street.ts`. */
export const WOMAN_DIMS = (() => {
  const h = 1.7 / 1.77;
  const sw = 0.81;
  const lw = 0.87;
  const hw = 1.04;
  const hipY = 0.92 * h;
  const shoulderX = 0.165 * sw + 0.035 * lw;
  const hipX = 0.088 * Math.sqrt(sw) * hw;
  const upperArm = 0.285 * h;
  const lowerArm = 0.25 * h;
  const thigh = 0.405 * h;
  const shin = 0.41 * h;
  const ankle = 0.075 * h;

  const hips: Vec3 = [0, hipY, 0];
  const spine: Vec3 = [0, hipY + 0.1 * h, 0];
  const chest: Vec3 = [0, hipY + 0.3 * h, -0.005];
  const neck: Vec3 = [0, hipY + 0.54 * h, -0.015];
  const head: Vec3 = [0, hipY + 0.625 * h, -0.003];

  const upperArmL: Vec3 = [shoulderX, hipY + 0.48 * h, -0.01];
  const lowerArmL: Vec3 = [shoulderX + 0.018, upperArmL[1] - upperArm, -0.01];
  const handL: Vec3 = [shoulderX + 0.024, lowerArmL[1] - lowerArm, -0.006];

  const thighL: Vec3 = [hipX, hipY - 0.03 * h, 0];
  const shinL: Vec3 = [hipX, thighL[1] - thigh, 0.004];
  const footL: Vec3 = [hipX, shinL[1] - shin, -0.002];

  const mirror = (v: Vec3): Vec3 => [-v[0], v[1], v[2]];

  return {
    h,
    sw,
    lw,
    hw,
    hipY,
    shoulderX,
    hipX,
    upperArm,
    lowerArm,
    thigh,
    shin,
    ankle,
    joints: {
      root: [0, 0, 0] as Vec3,
      hips,
      spine,
      chest,
      neck,
      head,
      upperArmL,
      lowerArmL,
      handL,
      upperArmR: mirror(upperArmL),
      lowerArmR: mirror(lowerArmL),
      handR: mirror(handL),
      thighL,
      shinL,
      footL,
      thighR: mirror(thighL),
      shinR: mirror(shinL),
      footR: mirror(footL),
    } satisfies Record<BoneName, Vec3>,
  };
})();

/**
 * Bare-body transverse stations (metres, ascending Y).
 * Derived directly from `examples/studio-person/body.ts` & `street.ts` minus 4–8 mm fabric thickness,
 * so drafted garments sit on her real skin rather than over her old sweater/trousers.
 */
const TORSO_ROWS: ReadonlyArray<readonly [y: number, hw: number, hd: number, zc: number]> = [
  [0.785, 0.145, 0.095, -0.012],
  [0.820, 0.157, 0.104, -0.014],
  [0.865, 0.161, 0.109, -0.014],
  [0.905, 0.160, 0.108, -0.012],
  [0.955, 0.152, 0.101, -0.008],
  [1.005, 0.142, 0.093, -0.005],
  [1.055, 0.132, 0.084, -0.003],
  [1.105, 0.122, 0.076, -0.002],
  [1.155, 0.114, 0.072, -0.001], // waist
  [1.205, 0.119, 0.077, 0.001], // lower ribs
  [1.250, 0.125, 0.091, 0.004], // underbust
  [1.292, 0.130, 0.097, 0.008], // bust apex
  [1.330, 0.132, 0.089, 0.002], // upper chest / armhole mid
  [1.362, 0.136, 0.076, -0.003], // shoulder ridge
  [1.385, 0.114, 0.068, -0.005], // collarbone / trapezius
  [1.404, 0.076, 0.056, -0.006], // base of neck
  [1.428, 0.039, 0.041, -0.004], // neck
  [1.460, 0.036, 0.039, -0.003],
];

const TORSO_Y = TORSO_ROWS.map((r) => r[0]);
const TORSO_HW = TORSO_ROWS.map((r) => r[1]);
const TORSO_HD = TORSO_ROWS.map((r) => r[2]);
const TORSO_ZC = TORSO_ROWS.map((r) => r[3]);

/** Bare left-leg cross sections (metres, ascending Y). Right leg mirrors X. */
const LEG_ROWS: ReadonlyArray<readonly [y: number, hw: number, hd: number, xc: number, zc: number]> = [
  [0.078, 0.028, 0.037, 0.083, 0.000],
  [0.116, 0.030, 0.041, 0.083, -0.001], // inside shoe collar (31x45 mm)
  [0.155, 0.034, 0.042, 0.083, -0.002], // ankle
  [0.230, 0.042, 0.047, 0.083, -0.003],
  [0.320, 0.053, 0.059, 0.083, -0.005], // calf peak
  [0.390, 0.051, 0.058, 0.083, -0.002],
  [0.468, 0.051, 0.056, 0.083, 0.005], // knee
  [0.545, 0.059, 0.066, 0.083, 0.005],
  [0.640, 0.070, 0.079, 0.083, 0.002],
  [0.735, 0.076, 0.087, 0.083, -0.001],
  [0.805, 0.078, 0.092, 0.082, -0.003],
  [0.875, 0.079, 0.097, 0.081, -0.006],
];

const LEG_Y = LEG_ROWS.map((r) => r[0]);
const LEG_HW = LEG_ROWS.map((r) => r[1]);
const LEG_HD = LEG_ROWS.map((r) => r[2]);
const LEG_XC = LEG_ROWS.map((r) => r[3]);
const LEG_ZC = LEG_ROWS.map((r) => r[4]);

/** Left arm stations parameterized by arc distance `s` (m) from `upperArmL` shoulder joint. */
const ARM_S = [0.0, 0.05, 0.11, 0.19, 0.274, 0.34, 0.42, 0.514, 0.54] as const;
const ARM_RX = [0.041, 0.039, 0.037, 0.034, 0.032, 0.034, 0.029, 0.022, 0.021] as const;
const ARM_RZ = [0.044, 0.041, 0.038, 0.035, 0.033, 0.035, 0.030, 0.024, 0.023] as const;

export const ARM_LENGTH = 0.514; // upperArmL (0.2737) + lowerArmL (0.2401)
export const CROTCH_Y = 0.788;
export const WAIST_Y = 1.155;
export const HIP_Y = 0.895;
export const BUST_Y = 1.292;
export const SHOULDER_Y = 1.362;
export const NECK_BASE_Y = 1.404;
export const SHOE_COLLAR_Y = 0.116;

export function torsoSection(y: number): { hw: number; hd: number; zc: number } {
  const cy = clamp(y, TORSO_Y[0], TORSO_Y[TORSO_Y.length - 1]);
  return {
    hw: curve(TORSO_Y, TORSO_HW, cy),
    hd: curve(TORSO_Y, TORSO_HD, cy),
    zc: curve(TORSO_Y, TORSO_ZC, cy),
  };
}

export function legSection(y: number): { hw: number; hd: number; xc: number; zc: number } {
  const cy = clamp(y, LEG_Y[0], LEG_Y[LEG_Y.length - 1]);
  return {
    hw: curve(LEG_Y, LEG_HW, cy),
    hd: curve(LEG_Y, LEG_HD, cy),
    xc: curve(LEG_Y, LEG_XC, cy),
    zc: curve(LEG_Y, LEG_ZC, cy),
  };
}

/** Position along the left arm bone axis for distance `s` (m) from shoulder joint. */
export function armCenter(s: number, side: 1 | -1): Vec3 {
  const sh = WOMAN_DIMS.joints.upperArmL;
  const el = WOMAN_DIMS.joints.lowerArmL;
  const ha = WOMAN_DIMS.joints.handL;
  const len1 = Math.hypot(el[0] - sh[0], el[1] - sh[1], el[2] - sh[2]);
  const len2 = Math.hypot(ha[0] - el[0], ha[1] - el[1], ha[2] - el[2]);
  if (s <= len1) {
    const t = clamp(s / len1, -0.15, 1);
    return [
      side * lerp(sh[0], el[0], t),
      lerp(sh[1], el[1], t),
      lerp(sh[2], el[2], t),
    ];
  }
  const t = clamp((s - len1) / len2, 0, 1.25);
  return [
    side * lerp(el[0], ha[0], t),
    lerp(el[1], ha[1], t),
    lerp(el[2], ha[2], t),
  ];
}

export function armRadius(s: number): { rx: number; rz: number } {
  const cs = clamp(s, ARM_S[0], ARM_S[ARM_S.length - 1]);
  return { rx: curve(ARM_S, ARM_RX, cs), rz: curve(ARM_S, ARM_RZ, cs) };
}

/** Ramanujan ellipse perimeter approximation (metres). */
export function ellipseGirth(hw: number, hd: number): number {
  const h = ((hw - hd) / (hw + hd || 1e-9)) ** 2;
  return Math.PI * (hw + hd) * (1 + (3 * h) / (10 + Math.sqrt(Math.max(1e-9, 4 - 3 * h))));
}

/** Map normalized arc-length parameter `u` in `[-1, 1]` to angle `theta` in `[-PI/2, PI/2]` evenly along ellipse. */
export function ellipseArcAngle(hw: number, hd: number, u: number): number {
  const au = Math.min(1, Math.abs(u));
  const steps = 24;
  let total = 0;
  const ds: number[] = [];
  for (let i = 0; i < steps; i++) {
    const a = ((i + 0.5) / steps) * (Math.PI / 2);
    const d = Math.hypot(hw * Math.cos(a), hd * Math.sin(a));
    ds.push(d);
    total += d;
  }
  const target = au * total;
  let acc = 0;
  for (let i = 0; i < steps; i++) {
    if (acc + ds[i] >= target) {
      const f = (target - acc) / (ds[i] || 1e-9);
      return Math.sign(u) * ((i + f) / steps) * (Math.PI / 2);
    }
    acc += ds[i];
  }
  return Math.sign(u) * (Math.PI / 2);
}

/** Point on bare torso surface with subtle anatomical bust & gluteal relief (`front = +1` or `-1`). */
export function torsoSurfacePoint(y: number, theta: number, front: 1 | -1, ease = 0): Vec3 {
  const s = torsoSection(y);
  const hw = s.hw + ease;
  const hd = s.hd + ease;
  const sn = Math.sin(theta);
  const cs = Math.cos(theta);
  const x = hw * sn;
  let z = s.zc + front * hd * cs;
  // Subtle natural bust mounds (front only) and gluteal contour (back only) so tops & coats drape authentically.
  if (front > 0) {
    const bustBand = Math.exp(-(((y - 1.288) / 0.058) ** 2));
    const mound = Math.exp(-(((Math.abs(x) - 0.058) / 0.048) ** 2));
    const centerBridge = Math.exp(-((x / 0.036) ** 2));
    z += bustBand * (0.014 * mound - 0.004 * centerBridge) * cs;
  } else {
    const gluteBand = Math.exp(-(((y - 0.892) / 0.072) ** 2));
    const cheek = Math.exp(-(((Math.abs(x) - 0.068) / 0.062) ** 2));
    z -= gluteBand * 0.013 * cheek * cs;
  }
  return [x, y, z];
}

/** Closest-distance estimate to bare torso elliptical surface (negative inside). */
function sdfTorso(x: number, y: number, z: number): number {
  const cy = clamp(y, TORSO_Y[0], TORSO_Y[TORSO_Y.length - 1]);
  const s = torsoSection(cy);
  let dzShift = 0;
  if (z > s.zc) {
    const bustBand = Math.exp(-(((cy - 1.288) / 0.058) ** 2));
    const mound = Math.exp(-(((Math.abs(x) - 0.058) / 0.048) ** 2));
    const centerBridge = Math.exp(-((x / 0.036) ** 2));
    dzShift = bustBand * (0.014 * mound - 0.004 * centerBridge);
  } else {
    const gluteBand = Math.exp(-(((cy - 0.892) / 0.072) ** 2));
    const cheek = Math.exp(-(((Math.abs(x) - 0.068) / 0.062) ** 2));
    dzShift = -gluteBand * 0.013 * cheek;
  }
  const ex = x / s.hw;
  const ez = (z - (s.zc + dzShift)) / s.hd;
  const r = Math.hypot(ex, ez);
  const scale = Math.min(s.hw, s.hd);
  const dEll = (r - 1) * (r > 1e-5 ? Math.hypot(ex, ez) / Math.hypot(ex / s.hw, ez / s.hd) : scale);
  if (y < TORSO_Y[0]) return Math.hypot(Math.max(0, dEll), TORSO_Y[0] - y) * (dEll < 0 && y > TORSO_Y[0] - 0.02 ? -1 : 1);
  if (y > TORSO_Y[TORSO_Y.length - 1]) return Math.hypot(Math.max(0, dEll), y - TORSO_Y[TORSO_Y.length - 1]);
  return dEll;
}

function sdfLeg(x: number, y: number, z: number, side: 1 | -1): number {
  const cy = clamp(y, LEG_Y[0], LEG_Y[LEG_Y.length - 1]);
  const s = legSection(cy);
  const ex = (x - side * s.xc) / s.hw;
  const ez = (z - s.zc) / s.hd;
  const r = Math.hypot(ex, ez);
  const dEll = (r - 1) * (r > 1e-5 ? r / Math.hypot(ex / s.hw, ez / s.hd) : Math.min(s.hw, s.hd));
  if (y < LEG_Y[0]) return Math.hypot(Math.max(0, dEll), LEG_Y[0] - y);
  if (y > LEG_Y[LEG_Y.length - 1]) return Math.hypot(Math.max(0, dEll), y - LEG_Y[LEG_Y.length - 1]);
  return dEll;
}

function sdfArm(x: number, y: number, z: number, side: 1 | -1): number {
  const sh = WOMAN_DIMS.joints.upperArmL;
  const el = WOMAN_DIMS.joints.lowerArmL;
  const ha = WOMAN_DIMS.joints.handL;
  const p0: Vec3 = [side * sh[0], sh[1], sh[2]];
  const p1: Vec3 = [side * el[0], el[1], el[2]];
  const p2: Vec3 = [side * ha[0], ha[1], ha[2]];

  const segDist = (a: Vec3, b: Vec3, s0: number) => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const len2 = ux * ux + uy * uy + uz * uz;
    const len = Math.sqrt(len2);
    const t = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / len2, 0, 1);
    const cx = a[0] + ux * t;
    const cy = a[1] + uy * t;
    const cz = a[2] + uz * t;
    const { rx, rz } = armRadius(s0 + t * len);
    const dx = x - cx;
    const dz = z - cz;
    const dy = y - cy;
    const rad = 0.5 * (rx + rz);
    return Math.hypot(dx, dy, dz) - rad;
  };
  const len1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
  return Math.min(segDist(p0, p1, 0), segDist(p1, p2, len1));
}

function smin(a: number, b: number, k = 0.015): number {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return lerp(b, a, h) - k * h * (1 - h);
}

/**
 * Region bitmask for cloth collision filtering:
 *   1 = torso, 2 = armL, 4 = armR, 8 = legL, 16 = legR
 */
export const COL_TORSO = 1;
export const COL_ARM_L = 2;
export const COL_ARM_R = 4;
export const COL_LEG_L = 8;
export const COL_LEG_R = 16;
export const COL_ALL = COL_TORSO | COL_ARM_L | COL_ARM_R | COL_LEG_L | COL_LEG_R;

export function bodySdf(x: number, y: number, z: number, mask = COL_ALL): number {
  let d = 1e6;
  if (mask & COL_TORSO) d = Math.min(d, sdfTorso(x, y, z));
  if (mask & COL_LEG_L) {
    const dl = sdfLeg(x, y, z, 1);
    d = mask & COL_TORSO && y > 0.74 ? smin(d, dl, 0.012) : Math.min(d, dl);
  }
  if (mask & COL_LEG_R) {
    const dr = sdfLeg(x, y, z, -1);
    d = mask & COL_TORSO && y > 0.74 ? smin(d, dr, 0.012) : Math.min(d, dr);
  }
  if (mask & COL_ARM_L) d = Math.min(d, sdfArm(x, y, z, 1));
  if (mask & COL_ARM_R) d = Math.min(d, sdfArm(x, y, z, -1));
  return d;
}

export function bodySdfAndGrad(
  x: number,
  y: number,
  z: number,
  mask = COL_ALL,
): { d: number; nx: number; ny: number; nz: number } {
  const e = 0.0025;
  const d = bodySdf(x, y, z, mask);
  const gx = bodySdf(x + e, y, z, mask) - bodySdf(x - e, y, z, mask);
  const gy = bodySdf(x, y + e, z, mask) - bodySdf(x, y - e, z, mask);
  const gz = bodySdf(x, y, z + e, mask) - bodySdf(x, y, z - e, mask);
  const len = Math.hypot(gx, gy, gz) || 1;
  return { d, nx: gx / len, ny: gy / len, nz: gz / len };
}

export interface SkinWeight4 {
  i0: number;
  i1: number;
  i2: number;
  i3: number;
  w0: number;
  w1: number;
  w2: number;
  w3: number;
}

export type WeightHint = 'torso' | 'neck' | 'head' | 'armL' | 'armR' | 'legL' | 'legR' | 'skirt' | 'coat' | 'footL' | 'footR' | 'handL' | 'handR';

/**
 * Smooth, anatomy-aligned humanoid skin weights transferred from rest vertex positions
 * and garment panel hint. Eliminates hard seam kinks and keeps cuffs glued to wrists.
 */
export function computeSkinWeights(x: number, y: number, z: number, hint: WeightHint): SkinWeight4 {
  const make = (pairs: Array<[BoneName, number]>): SkinWeight4 => {
    const filtered = pairs.filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = filtered.reduce((s, [, w]) => s + w, 0) || 1;
    const p = [0, 1, 2, 3].map((k) => filtered[k] ?? ['hips', 0]);
    return {
      i0: BONE_INDEX[p[0][0] as BoneName],
      i1: BONE_INDEX[p[1][0] as BoneName],
      i2: BONE_INDEX[p[2][0] as BoneName],
      i3: BONE_INDEX[p[3][0] as BoneName],
      w0: (p[0][1] as number) / sum,
      w1: (p[1][1] as number) / sum,
      w2: (p[2][1] as number) / sum,
      w3: (p[3][1] as number) / sum,
    };
  };

  if (hint === 'footL' || hint === 'footR' || hint === 'neck' || hint === 'head') return make([[hint, 1]]);
  if (hint === 'handL' || hint === 'handR') {
    const low = hint === 'handL' ? 'lowerArmL' : 'lowerArmR';
    const t = 1 - smoothstep(0.815, 0.855, y);
    return make([[low, 1 - t], [hint, t]]);
  }
  if (hint === 'armL' || hint === 'armR') {
    const side = hint === 'armL' ? 1 : -1;
    const upper = hint === 'armL' ? 'upperArmL' : 'upperArmR';
    const lower = hint === 'armL' ? 'lowerArmL' : 'lowerArmR';
    const hand = hint === 'armL' ? 'handL' : 'handR';
    const shoulderBlend = smoothstep(0.115, 0.175, Math.abs(x)) * smoothstep(1.255, 1.335, y) +
      (1 - smoothstep(1.255, 1.355, y));
    const wUpperFromChest = clamp(1 - smoothstep(0.125, 0.185, Math.abs(x)) * (1 - 0.5 * smoothstep(1.29, 1.36, y)), 0, 1);
    const wElbow = 1 - smoothstep(1.005, 1.135, y);
    const wHand = 1 - smoothstep(0.815, 0.865, y);
    void shoulderBlend;
    void side;
    if (y > 1.24) return make([['chest', wUpperFromChest * 0.82], [upper, 1 - wUpperFromChest * 0.82]]);
    if (y > 0.87) return make([[upper, 1 - wElbow], [lower, wElbow]]);
    return make([[lower, 1 - wHand], [hand, wHand]]);
  }
  if (hint === 'legL' || hint === 'legR') {
    const thigh = hint === 'legL' ? 'thighL' : 'thighR';
    const shin = hint === 'legL' ? 'shinL' : 'shinR';
    const foot = hint === 'legL' ? 'footL' : 'footR';
    if (y > 0.72) {
      // Smoothly blend pelvis/hips above the fork into thigh bones while keeping crotch shared.
      const xCenter = smoothstep(0.0, 0.072, Math.abs(x));
      const hipW = (1 - smoothstep(0.735, 0.905, y)) * (1 - xCenter) + smoothstep(0.815, 0.935, y);
      const t = clamp(hipW, 0, 1);
      if (y > 0.94) return make([['hips', 1 - smoothstep(0.96, 1.07, y)], ['spine', smoothstep(0.96, 1.07, y)]]);
      return make([['hips', t], [thigh, 1 - t]]);
    }
    if (y > 0.16) {
      const wShin = 1 - smoothstep(0.395, 0.535, y);
      return make([[thigh, 1 - wShin], [shin, wShin]]);
    }
    const wFoot = 1 - smoothstep(0.075, 0.125, y);
    return make([[shin, 1 - wFoot], [foot, wFoot]]);
  }
  if (hint === 'skirt') {
    // Upper skirt hugs hips/spine; below crotch shares thighL/thighR smoothly across midline so strides never tear.
    if (y > 0.93) {
      const wSpine = smoothstep(0.96, 1.12, y);
      return make([['hips', 1 - wSpine], ['spine', wSpine]]);
    }
    const drop = 1 - smoothstep(0.62, 0.92, y);
    const sideShare = smoothstep(-0.085, 0.085, x);
    const hipW = 1 - drop * 0.78;
    const thighShare = 1 - hipW;
    const wKnee = 1 - smoothstep(0.46, 0.65, y);
    return make([
      ['hips', hipW],
      ['thighL', thighShare * sideShare * (1 - wKnee * 0.35)],
      ['thighR', thighShare * (1 - sideShare) * (1 - wKnee * 0.35)],
      [sideShare >= 0.5 ? 'shinL' : 'shinR', thighShare * wKnee * 0.35],
    ]);
  }
  if (hint === 'coat') {
    if (y >= 0.94) {
      const wSpine = smoothstep(0.92, 1.06, y);
      const wChest = smoothstep(1.08, 1.24, y);
      const wNeck = smoothstep(1.37, 1.44, y);
      const wHips = 1 - wSpine;
      if (y > 1.33) return make([['chest', 1 - wNeck * 0.55], ['neck', wNeck * 0.55]]);
      return make([['hips', wHips], ['spine', wSpine * (1 - wChest)], ['chest', wChest]]);
    }
    // Lower coat skirts track thighs closely during strides so jeans never clip through mid-walk!
    const drop = 1 - smoothstep(0.44, 0.90, y);
    const sideShare = smoothstep(-0.045, 0.045, x);
    const hipW = 1 - drop * 0.92;
    const legShare = 1 - hipW;
    const wShin = 1 - smoothstep(0.36, 0.56, y);
    return make([
      ['hips', hipW],
      ['thighL', legShare * sideShare * (1 - wShin * 0.48)],
      ['thighR', legShare * (1 - sideShare) * (1 - wShin * 0.48)],
      [sideShare >= 0.5 ? 'shinL' : 'shinR', legShare * wShin * 0.48],
    ]);
  }

  // Torso (shirts, jackets, cardigans, neckbands, collars)
  if (y > 1.365) {
    const wNeck = smoothstep(1.365, 1.435, y) * (1 - smoothstep(0.06, 0.11, Math.abs(x)));
    return make([['chest', 1 - wNeck * 0.6], ['neck', wNeck * 0.6]]);
  }
  const wSpine = smoothstep(0.92, 1.06, y);
  const wChest = smoothstep(1.07, 1.24, y);
  const wArm = smoothstep(0.115, 0.165, Math.abs(x)) * smoothstep(1.22, 1.31, y) * 0.42;
  const armBone: BoneName = x >= 0 ? 'upperArmL' : 'upperArmR';
  return make([
    ['hips', (1 - wSpine) * (1 - wArm)],
    ['spine', wSpine * (1 - wChest) * (1 - wArm)],
    ['chest', wChest * (1 - wArm)],
    [armBone, wArm],
  ]);
}
