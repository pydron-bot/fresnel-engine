/**
 * Continuous spline-surface parametric body generator for unbadged automotive vehicles.
 * Pure TypeScript, zero Three.js / DOM dependencies.
 *
 * Covers every passenger vehicle (`compact`, `sedan`, `coupe`, `crossover`, `suv`, `minivan`, `police`)
 * AND continuous spline-body `pickup` / `pickup_trailer` crew cab + flared cargo bed with:
 *   - Real semicircular wheel-well cutouts baked into the body loft + recessed dark inner tubs
 *   - Distinct class silhouettes with zero wheel-arch hood bulge (even on low coupes!)
 *   - Solid painted A/B/C/D pillars (wide upright D-pillar on SUV/crossover/minivan/compact — no glass fishbowls!)
 *   - Curved cant-rail roof shoulders + slightly inset curved glazing
 *   - Crisp surface-hugging panel seams (hood, doors, trunk/tailgate, fuel filler flap)
 *   - Recessed dark grilles with sculpted surround bezels, slats, lower intake & fog-lamp pockets
 *   - Flush contoured headlamp & taillamp housings (dark bowls, projector lenses, DRL/amber/reverse bars)
 *   - Front & rear framed license plates, 3D door handles, sculpted wing mirrors, wipers, reflectors & exhausts
 *   - Exact straight black/white door splits, PIT pushbar, A-pillar spotlight & lightbar on `police`
 *
 * Working frame: `x` forward, `y` left, `z` up (metres).
 */
import {
  clamp, cross3, lerp, len3, makeFrame, rbox, rotG, shiftG, sm, sub3, tube, unit3,
  type GeomData, type Tri3, type V3,
} from './geometry';
import type { VehicleDoorMeta, VehicleSeatMeta } from './types';

/** Monotone cubic Hermite (Fritsch-Carlson) 1D interpolator — zero overshoot on car silhouettes. */
class PchipCurve {
  private readonly xs: number[];
  private readonly ys: number[];
  private readonly ms: number[];

  constructor(pts: readonly [number, number][]) {
    this.xs = pts.map((p) => p[0]);
    this.ys = pts.map((p) => p[1]);
    const n = pts.length;
    const h: number[] = [];
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const dx = Math.max(1e-6, this.xs[i + 1] - this.xs[i]);
      h.push(dx);
      d.push((this.ys[i + 1] - this.ys[i]) / dx);
    }
    const m = new Array<number>(n).fill(0);
    if (n === 2) {
      m[0] = d[0];
      m[1] = d[0];
    } else {
      for (let i = 1; i < n - 1; i++) {
        if (d[i - 1] * d[i] > 0) {
          const w1 = 2 * h[i] + h[i - 1];
          const w2 = h[i] + 2 * h[i - 1];
          m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
        }
      }
      const edgeSlope = (h0: number, h1: number, d0: number, d1: number): number => {
        let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
        if (Math.sign(s) !== Math.sign(d0)) s = 0;
        else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) s = 3 * d0;
        return s;
      };
      m[0] = edgeSlope(h[0], h[1], d[0], d[1]);
      m[n - 1] = edgeSlope(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
    }
    this.ms = m;
  }

  eval(x: number): number {
    const { xs, ys, ms } = this;
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] <= x) lo = mid;
      else hi = mid;
    }
    const h = Math.max(1e-6, xs[lo + 1] - xs[lo]);
    const t = (x - xs[lo]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[lo]
      + (t3 - 2 * t2 + t) * h * ms[lo]
      + (-2 * t3 + 3 * t2) * ys[lo + 1]
      + (t3 - t2) * h * ms[lo + 1];
  }
}

/** Normalized class silhouette specification (measures only — zero real makes, zero marks). */
export interface ClassSilhouette {
  frontOverhangFrac: number;
  beltPts: [number, number][];
  uRearGlassBase: number;
  uRoofRear: number;
  uRoofFront: number;
  uWindshieldBase: number;
  roofPts: [number, number][];
  roofWidthFrac: number;
  haunchFlare: number;
  claddingHeight: number;
  archLipThickness: number;
  noseRoundExp: number;
  tailRoundExp: number;
  windowLayout: 'coupe_2' | 'sedan_2' | 'hatch_3' | 'suv_3' | 'minivan_3';
  uBPillar: number;
  uCPillar: number | null;
  /** Fraction of side glazing behind `uRoofRear` painted solid as a structural C/D-pillar. */
  rearPillarSpan: number;
  /** True when the rear-most pillar is body-colored (`sedan`, `coupe`, `suv`, `crossover`, `compact`, `minivan`). */
  paintedRearPillar: boolean;
  /** Upper cant-rail height fraction trim so windows sit realistically under a solid painted roof edge. */
  dloTopInset: number;
  grilleStyle: 'sport_low' | 'wide_sedan' | 'tall_suv' | 'slit_minivan' | 'compact_hex';
  tailStyle: 'bar_wide' | 'vertical_suv' | 'compact_corner' | 'twin_coupe';
  hasRearRoofSpoiler: boolean;
  hasDeckLip: boolean;
  hasRoofRails: boolean;
  hasRearWiper: boolean;
  hasTwoToneDoors: boolean;
  hoodCrown: number;
  roofCrown: number;
  shoulderSharpness: number;
}

export const CLASS_SILHOUETTES: Record<'compact' | 'sedan' | 'coupe' | 'crossover' | 'suv' | 'minivan' | 'police', ClassSilhouette> = {
  compact: {
    frontOverhangFrac: 0.20,
    beltPts: [[0.00, 0.36], [0.04, 0.56], [0.16, 0.60], [0.55, 0.58], [0.73, 0.55], [0.90, 0.49], [0.97, 0.45], [1.00, 0.38]],
    uRearGlassBase: 0.045, uRoofRear: 0.145, uRoofFront: 0.525, uWindshieldBase: 0.725,
    roofPts: [[0.045, 0.56], [0.105, 0.86], [0.145, 0.97], [0.34, 1.00], [0.525, 0.96], [0.64, 0.75], [0.725, 0.55]],
    roofWidthFrac: 0.74, haunchFlare: 0.024, claddingHeight: 0.075, archLipThickness: 0.0,
    noseRoundExp: 3.3, tailRoundExp: 3.5, windowLayout: 'hatch_3',
    uBPillar: 0.43, uCPillar: 0.22, rearPillarSpan: 0.060, paintedRearPillar: true, dloTopInset: 0.08,
    grilleStyle: 'compact_hex', tailStyle: 'compact_corner',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: false, hasRearWiper: true, hasTwoToneDoors: false,
    hoodCrown: 0.024, roofCrown: 0.028, shoulderSharpness: 0.58,
  },
  sedan: {
    frontOverhangFrac: 0.192,
    beltPts: [[0.00, 0.38], [0.04, 0.59], [0.15, 0.62], [0.32, 0.60], [0.60, 0.58], [0.72, 0.57], [0.91, 0.51], [0.97, 0.46], [1.00, 0.39]],
    uRearGlassBase: 0.125, uRoofRear: 0.265, uRoofFront: 0.555, uWindshieldBase: 0.715,
    roofPts: [[0.125, 0.61], [0.20, 0.86], [0.265, 0.97], [0.43, 1.00], [0.555, 0.96], [0.64, 0.76], [0.715, 0.57]],
    roofWidthFrac: 0.70, haunchFlare: 0.032, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.4, tailRoundExp: 3.3, windowLayout: 'sedan_2',
    uBPillar: 0.45, uCPillar: null, rearPillarSpan: 0.056, paintedRearPillar: true, dloTopInset: 0.085,
    grilleStyle: 'wide_sedan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasRearWiper: false, hasTwoToneDoors: false,
    hoodCrown: 0.030, roofCrown: 0.028, shoulderSharpness: 0.70,
  },
  coupe: {
    frontOverhangFrac: 0.187,
    // Keep front fender crown smoothly above the front tire cutout so hood NEVER bulges over the wheel!
    beltPts: [[0.00, 0.42], [0.03, 0.61], [0.18, 0.63], [0.42, 0.61], [0.62, 0.60], [0.81, 0.60], [0.91, 0.54], [0.97, 0.48], [1.00, 0.40]],
    uRearGlassBase: 0.055, uRoofRear: 0.255, uRoofFront: 0.475, uWindshieldBase: 0.625,
    roofPts: [[0.055, 0.61], [0.16, 0.84], [0.255, 0.96], [0.38, 1.00], [0.475, 0.96], [0.555, 0.77], [0.625, 0.60]],
    roofWidthFrac: 0.67, haunchFlare: 0.052, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.1, tailRoundExp: 3.2, windowLayout: 'coupe_2',
    uBPillar: 0.37, uCPillar: null, rearPillarSpan: 0.068, paintedRearPillar: true, dloTopInset: 0.085,
    grilleStyle: 'sport_low', tailStyle: 'twin_coupe',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasRearWiper: false, hasTwoToneDoors: false,
    hoodCrown: 0.034, roofCrown: 0.026, shoulderSharpness: 0.84,
  },
  crossover: {
    frontOverhangFrac: 0.196,
    beltPts: [[0.00, 0.38], [0.04, 0.59], [0.22, 0.61], [0.52, 0.58], [0.72, 0.55], [0.91, 0.52], [0.975, 0.48], [1.00, 0.40]],
    uRearGlassBase: 0.055, uRoofRear: 0.195, uRoofFront: 0.525, uWindshieldBase: 0.715,
    roofPts: [[0.055, 0.60], [0.13, 0.86], [0.195, 0.97], [0.37, 1.00], [0.525, 0.97], [0.63, 0.77], [0.715, 0.55]],
    roofWidthFrac: 0.74, haunchFlare: 0.035, claddingHeight: 0.13, archLipThickness: 0.020,
    noseRoundExp: 3.6, tailRoundExp: 3.5, windowLayout: 'hatch_3',
    uBPillar: 0.43, uCPillar: 0.255, rearPillarSpan: 0.068, paintedRearPillar: true, dloTopInset: 0.08,
    grilleStyle: 'compact_hex', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: true, hasRearWiper: true, hasTwoToneDoors: false,
    hoodCrown: 0.030, roofCrown: 0.028, shoulderSharpness: 0.65,
  },
  suv: {
    frontOverhangFrac: 0.188,
    beltPts: [[0.00, 0.35], [0.02, 0.57], [0.30, 0.59], [0.73, 0.58], [0.94, 0.56], [0.985, 0.52], [1.00, 0.44]],
    uRearGlassBase: 0.024, uRoofRear: 0.072, uRoofFront: 0.600, uWindshieldBase: 0.730,
    roofPts: [[0.024, 0.58], [0.048, 0.88], [0.072, 0.985], [0.32, 1.00], [0.600, 0.985], [0.67, 0.78], [0.730, 0.58]],
    roofWidthFrac: 0.82, haunchFlare: 0.020, claddingHeight: 0.14, archLipThickness: 0.024,
    noseRoundExp: 4.8, tailRoundExp: 5.0, windowLayout: 'suv_3',
    // Wide authentic painted D-pillar spanning uRoofRear..uRoofRear+0.092 (plus rear liftgate slope)!
    uBPillar: 0.48, uCPillar: 0.29, rearPillarSpan: 0.092, paintedRearPillar: true, dloTopInset: 0.095,
    grilleStyle: 'tall_suv', tailStyle: 'vertical_suv',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: true, hasRearWiper: true, hasTwoToneDoors: false,
    hoodCrown: 0.032, roofCrown: 0.024, shoulderSharpness: 0.50,
  },
  minivan: {
    frontOverhangFrac: 0.178,
    beltPts: [[0.00, 0.34], [0.025, 0.51], [0.22, 0.53], [0.62, 0.52], [0.81, 0.50], [0.93, 0.45], [0.98, 0.40], [1.00, 0.34]],
    uRearGlassBase: 0.026, uRoofRear: 0.084, uRoofFront: 0.595, uWindshieldBase: 0.835,
    roofPts: [[0.026, 0.51], [0.055, 0.84], [0.084, 0.97], [0.34, 1.00], [0.595, 0.96], [0.72, 0.73], [0.835, 0.50]],
    roofWidthFrac: 0.80, haunchFlare: 0.015, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.6, tailRoundExp: 4.6, windowLayout: 'minivan_3',
    // Solid painted rear D-pillar flanking liftgate glass so minivan looks grounded, not an aquarium!
    uBPillar: 0.50, uCPillar: 0.28, rearPillarSpan: 0.072, paintedRearPillar: true, dloTopInset: 0.095,
    grilleStyle: 'slit_minivan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: true, hasRearWiper: true, hasTwoToneDoors: false,
    hoodCrown: 0.022, roofCrown: 0.028, shoulderSharpness: 0.38,
  },
  police: {
    frontOverhangFrac: 0.194,
    beltPts: [[0.00, 0.39], [0.04, 0.60], [0.16, 0.61], [0.32, 0.60], [0.60, 0.58], [0.72, 0.57], [0.92, 0.51], [0.98, 0.46], [1.00, 0.39]],
    uRearGlassBase: 0.130, uRoofRear: 0.270, uRoofFront: 0.560, uWindshieldBase: 0.720,
    roofPts: [[0.130, 0.61], [0.205, 0.86], [0.270, 0.98], [0.43, 1.00], [0.560, 0.97], [0.645, 0.77], [0.720, 0.57]],
    roofWidthFrac: 0.72, haunchFlare: 0.030, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.8, tailRoundExp: 3.4, windowLayout: 'sedan_2',
    uBPillar: 0.45, uCPillar: null, rearPillarSpan: 0.056, paintedRearPillar: true, dloTopInset: 0.085,
    grilleStyle: 'wide_sedan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasRearWiper: false, hasTwoToneDoors: true,
    hoodCrown: 0.032, roofCrown: 0.026, shoulderSharpness: 0.68,
  },
};

export interface SurfaceCollector {
  add(g: GeomData, hex: number, mirror?: boolean): void;
}

/** Build a smooth vertex-normal grid mesh with outward winding verification. */
export function makeGrid(
  rows: V3[][],
  expectedOutDir: (r: number, c: number) => V3,
): GeomData & { flipped: boolean } {
  const R = rows.length;
  const C = rows[0].length;
  const V: V3[] = [];
  for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) V.push(rows[i][j]);
  const F: Tri3[] = [];
  for (let i = 0; i < R - 1; i++) {
    for (let j = 0; j < C - 1; j++) {
      const a = i * C + j, b = (i + 1) * C + j, c = (i + 1) * C + j + 1, d = i * C + j + 1;
      F.push([a, b, c], [a, c, d]);
    }
  }
  let vote = 0;
  for (let k = 0; k < F.length; k++) {
    const [a, b, c] = F[k];
    const fn = cross3(sub3(V[b], V[a]), sub3(V[c], V[a]));
    if (len3(fn) < 1e-10) continue;
    const ri = Math.floor(a / C), ci = a % C;
    const exp = expectedOutDir(ri, ci);
    vote += fn[0] * exp[0] + fn[1] * exp[1] + fn[2] * exp[2];
  }
  const flipped = vote < 0;
  if (flipped) {
    for (let k = 0; k < F.length; k++) {
      const t = F[k][1]; F[k][1] = F[k][2]; F[k][2] = t;
    }
  }
  const N: V3[] = V.map(() => [0, 0, 0]);
  for (const [a, b, c] of F) {
    const fn = cross3(sub3(V[b], V[a]), sub3(V[c], V[a]));
    N[a][0] += fn[0]; N[a][1] += fn[1]; N[a][2] += fn[2];
    N[b][0] += fn[0]; N[b][1] += fn[1]; N[b][2] += fn[2];
    N[c][0] += fn[0]; N[c][1] += fn[1]; N[c][2] += fn[2];
  }
  for (let i = 0; i < N.length; i++) N[i] = len3(N[i]) > 1e-12 ? unit3(N[i]) : [0, 0, 1];
  return { V, F, N, flipped };
}

/** Add a thin ribbon strip hugging a sampled polyline curve (`offset` along `normals`). */
export function addHairlineSeam(
  B: SurfaceCollector,
  pts: V3[],
  normals: V3[],
  halfWidth: number,
  lift: number,
  hex: number,
  mirror = false,
): void {
  if (pts.length < 2) return;
  const V: V3[] = [];
  const N: V3[] = [];
  const F: Tri3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const n = unit3(normals[i]);
    const t = unit3(sub3(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    let side = cross3(n, t);
    if (len3(side) < 1e-6) side = [0, 0, 1];
    side = unit3(side);
    const base: V3 = [p[0] + n[0] * lift, p[1] + n[1] * lift, p[2] + n[2] * lift];
    V.push(
      [base[0] + side[0] * halfWidth, base[1] + side[1] * halfWidth, base[2] + side[2] * halfWidth],
      [base[0] - side[0] * halfWidth, base[1] - side[1] * halfWidth, base[2] - side[2] * halfWidth],
    );
    N.push(n, n);
    if (i < pts.length - 1) {
      const a = i * 2, b = a + 1, c = a + 3, d = a + 2;
      F.push([a, b, c], [a, c, d]);
    }
  }
  if (F.length) B.add({ V, F, N }, hex, mirror);
}

/** Place a clean framed license plate flush on a front (`dirX = +1`) or rear (`dirX = -1`) fascia. */
export function addLicensePlate(
  B: SurfaceCollector,
  xSurface: number,
  yCenter: number,
  zCenter: number,
  dirX: 1 | -1,
  plateW = 0.305,
  plateH = 0.152,
  frameHex = 0x10141a,
  plateHex = 0xdce3ec,
  stripeHex = 0x2f4b78,
): void {
  const hw = plateW * 0.5;
  const hh = plateH * 0.5;
  const ox = (d: number) => xSurface + dirX * d;
  // Dark outer plate frame/recess
  B.add(makeGrid([
    [[ox(0.010), yCenter - hw - 0.014, zCenter - hh - 0.014], [ox(0.010), yCenter + hw + 0.014, zCenter - hh - 0.014]],
    [[ox(0.010), yCenter - hw - 0.014, zCenter + hh + 0.014], [ox(0.010), yCenter + hw + 0.014, zCenter + hh + 0.014]],
  ], () => [dirX, 0, 0]), frameHex);
  // Crisp off-white aluminum plate
  B.add(makeGrid([
    [[ox(0.015), yCenter - hw, zCenter - hh], [ox(0.015), yCenter + hw, zCenter - hh]],
    [[ox(0.015), yCenter - hw, zCenter + hh], [ox(0.015), yCenter + hw, zCenter + hh]],
  ], () => [dirX, 0, 0]), plateHex);
  // Top state-color header strip + subtle varied-height slim character bars (invented, unreadable)
  B.add(makeGrid([
    [[ox(0.018), yCenter - hw * 0.88, zCenter + hh * 0.46], [ox(0.018), yCenter + hw * 0.88, zCenter + hh * 0.46]],
    [[ox(0.018), yCenter - hw * 0.88, zCenter + hh * 0.82], [ox(0.018), yCenter + hw * 0.88, zCenter + hh * 0.82]],
  ], () => [dirX, 0, 0]), stripeHex);
  const glyphOffsets = [-0.36, -0.25, -0.14, 0.06, 0.17, 0.28, 0.37];
  const glyphHeights = [0.24, 0.19, 0.24, 0.22, 0.24, 0.18, 0.24];
  for (let i = 0; i < glyphOffsets.length; i++) {
    const cy = yCenter + glyphOffsets[i] * plateW;
    const gTop = hh * glyphHeights[i];
    B.add(makeGrid([
      [[ox(0.018), cy - plateW * 0.032, zCenter - hh * 0.40], [ox(0.018), cy + plateW * 0.032, zCenter - hh * 0.40]],
      [[ox(0.018), cy - plateW * 0.032, zCenter + gTop], [ox(0.018), cy + plateW * 0.032, zCenter + gTop]],
    ], () => [dirX, 0, 0]), 0x1e293b);
  }
}

/** Add a clean curved flush-mounted grid patch directly over an outer fascia (`front` or `rear`)! */
function addFasciaPatch(
  B: SurfaceCollector,
  y0: number, y1: number, z0: number, z1: number,
  ny: number, nz: number,
  sampleX: (y: number, z: number) => number,
  dirX: 1 | -1,
  hex: number,
  mirror = false,
): void {
  const rows: V3[][] = [];
  for (let iz = 0; iz <= nz; iz++) {
    const z = lerp(z0, z1, iz / nz);
    const r: V3[] = [];
    for (let iy = 0; iy <= ny; iy++) {
      const y = lerp(y0, y1, iy / ny);
      r.push([sampleX(y, z), y, z]);
    }
    rows.push(r);
  }
  B.add(makeGrid(rows, () => [dirX, 0, 0]), hex, mirror);
}

/** Evaluate superellipse-rounded plan half-width for crisp wide automotive bumpers & corners. */
function evalPlanHalfWidth(u: number, hw: number, sil: ClassSilhouette): number {
  const noseLen = 0.085;
  const tailLen = 0.068;
  let f = 1.0;
  if (u > 1 - noseLen) {
    const q = clamp((u - (1 - noseLen)) / noseLen, 0, 1);
    const e = Math.max(3.8, sil.noseRoundExp + 1.0);
    f = Math.pow(Math.max(0, 1 - Math.pow(q, e)), 1 / e);
    f = Math.max(0.84, f);
  } else if (u < tailLen) {
    const q = clamp((tailLen - u) / tailLen, 0, 1);
    const e = Math.max(4.0, sil.tailRoundExp + 1.0);
    f = Math.pow(Math.max(0, 1 - Math.pow(q, e)), 1 / e);
    f = Math.max(0.86, f);
  }
  const haunch = Math.exp(-Math.pow((u - 0.24) / 0.14, 2)) * sil.haunchFlare;
  const waist = -Math.exp(-Math.pow((u - 0.50) / 0.16, 2)) * 0.012;
  return hw * (f + haunch + waist);
}

/** Smooth 3D aerodynamic side mirror: dark mount stalk + painted sculpted cap + bright mirror glass face. */
function addWingMirror(
  B: SurfaceCollector,
  x: number, yBase: number, z: number,
  reachY: number, capW: number, capH: number,
  paintHex: number, trimHex: number, glassHex: number, near: boolean,
): void {
  // Stalk connecting door panel to mirror shell
  B.add(shiftG(rotG(rbox(0.055, reachY * 0.85, 0.036, 0.010, 1, 1), 'x', 12), [x, yBase + reachY * 0.36, z - 0.01]), trimHex, true);
  // Sculpted painted outer housing
  B.add(rbox(0.095, capW, capH, 0.026, near ? 2 : 1, 1, makeFrame([x - 0.02, yBase + reachY * 0.86, z + 0.015])), paintHex, true);
  if (near) {
    // Dark recessed bezel & silver-blue mirror glass on rear-facing side
    B.add(rbox(0.018, capW * 0.84, capH * 0.74, 0.008, 1, 1, makeFrame([x - 0.068, yBase + reachY * 0.86, z + 0.015])), glassHex, true);
    // Thin amber turn repeater strip on outer mirror edge
    B.add(rbox(0.032, capW * 0.24, 0.014, 0.004, 1, 1, makeFrame([x + 0.028, yBase + reachY * 1.12, z + 0.015])), 0xffb340, true);
  }
}

/** Recessed 3D door handle pocket + painted pull bar on side surface. */
function addDoorHandle(
  B: SurfaceCollector,
  x: number, y: number, z: number,
  paintHex: number, darkHex: number,
): void {
  // Dark recessed fingernail pocket
  B.add(makeGrid([
    [[x - 0.078, y + 0.004, z - 0.026], [x + 0.078, y + 0.004, z - 0.026]],
    [[x - 0.078, y + 0.004, z + 0.026], [x + 0.078, y + 0.004, z + 0.026]],
  ], () => [0, 1, 0]), darkHex, true);
  // Proud sculpted painted pull bar
  B.add(rbox(0.145, 0.026, 0.024, 0.008, 1, 1, makeFrame([x, y + 0.015, z + 0.002])), paintHex, true);
}

/** Build detailed flush nose fascia: recessed dark mesh grille, surround bezel, slats, intake, fog lamps, contoured headlamps & license plate! */
function addDetailedFrontFascia(
  B: SurfaceCollector,
  cfg: {
    xMax: number; hw: number; gc: number; zNoseTop: number;
    noseBulge: (y: number, z: number) => number;
    style: 'sport_low' | 'wide_sedan' | 'tall_suv' | 'slit_minivan' | 'compact_hex';
    lampScale: number; chromeHex: number; darkHex: number; trimHex: number; ledHex: number; amberHex: number;
    near: boolean; headLamps: [number, number, number][];
    addPlate?: boolean;
  },
): void {
  const { xMax, hw, gc, zNoseTop, style, lampScale, chromeHex, darkHex, trimHex, ledHex, amberHex, near } = cfg;
  const zNoseBot = gc + 0.08;
  const zSpan = Math.max(0.26, zNoseTop - zNoseBot);
  // Evaluate real bumper outer X safely proud of the closed nose mesh (`+0.028..+0.036` m!).
  const fx = (y: number, z: number, lift = 0): number => cfg.noseBulge(y, z) + lift;

  // Lower front splitter / chin accent
  addFasciaPatch(B, -hw * 0.72, hw * 0.72, zNoseBot - 0.01, zNoseBot + 0.055, 6, 1, (y, z) => fx(y, z, 0.022), 1, trimHex);

  // Main recessed grille (dark honeycomb box proud of nose curve with chrome/trim perimeter frame!)
  const gHalfW = hw * (style === 'tall_suv' ? 0.48 : style === 'sport_low' ? 0.46 : style === 'slit_minivan' ? 0.42 : 0.41);
  const gH = Math.max(0.14, zSpan * (style === 'tall_suv' ? 0.54 : style === 'slit_minivan' ? 0.24 : style === 'sport_low' ? 0.40 : 0.38));
  const gZ = clamp(
    lerp(zNoseBot, zNoseTop, style === 'tall_suv' ? 0.62 : style === 'sport_low' ? 0.44 : style === 'slit_minivan' ? 0.68 : 0.56),
    zNoseBot + gH * 0.5 + 0.08,
    zNoseTop - gH * 0.5 - 0.02,
  );
  // Dark perimeter surround bezel (slightly wider/taller)
  const bez = style === 'tall_suv' ? chromeHex : trimHex;
  addFasciaPatch(B, -gHalfW - 0.026, gHalfW + 0.026, gZ - gH * 0.5 - 0.022, gZ + gH * 0.5 + 0.022, 6, 2, (y, z) => fx(y, z, 0.018), 1, bez);
  // Dark recessed mesh interior
  addFasciaPatch(B, -gHalfW, gHalfW, gZ - gH * 0.5, gZ + gH * 0.5, 6, 2, (y, z) => fx(y, z, 0.024), 1, darkHex);
  // Chrome horizontal slats (or vertical teeth for tall SUV!)
  const slatCount = style === 'tall_suv' ? 3 : style === 'slit_minivan' ? 1 : 2;
  for (let i = 0; i < slatCount; i++) {
    const f = slatCount === 1 ? 0.5 : (i + 0.5) / slatCount;
    const sz = lerp(gZ - gH * 0.38, gZ + gH * 0.38, f);
    addFasciaPatch(B, -gHalfW * 0.96, gHalfW * 0.96, sz - 0.011, sz + 0.011, 6, 1, (y, z) => fx(y, z, 0.032), 1, chromeHex);
  }
  if (near && style === 'tall_suv') {
    for (let i = -3; i <= 3; i++) {
      const sy = i * (gHalfW * 0.24);
      addFasciaPatch(B, sy - 0.012, sy + 0.012, gZ - gH * 0.45, gZ + gH * 0.45, 1, 1, (y, z) => fx(y, z, 0.033), 1, chromeHex);
    }
  }
  // Upper chrome brow accent connecting headlamps
  addFasciaPatch(B, -hw * 0.54, hw * 0.54, gZ + gH * 0.5 + 0.014, gZ + gH * 0.5 + 0.036, 8, 1, (y, z) => fx(y, z, 0.029), 1, chromeHex);

  // Lower bumper air intake vent (wide athletic Curbside-grade span) + twin corner fog-lamp pockets!
  const inTop = Math.min(gZ - gH * 0.5 - 0.055, zNoseBot + zSpan * 0.29);
  if (inTop > zNoseBot + 0.075) {
    addFasciaPatch(B, -hw * 0.48, hw * 0.48, zNoseBot + 0.05, inTop, 8, 1, (y, z) => fx(y, z, 0.022), 1, darkHex);
    if (near) {
      addFasciaPatch(B, -hw * 0.46, hw * 0.46, lerp(zNoseBot + 0.05, inTop, 0.48) - 0.009, lerp(zNoseBot + 0.05, inTop, 0.48) + 0.009, 6, 1, (y, z) => fx(y, z, 0.029), 1, trimHex);
    }
  }
  const fogY0 = hw * 0.55, fogY1 = hw * 0.78;
  const fogZ = clamp(zNoseBot + zSpan * 0.22, zNoseBot + 0.11, zNoseBot + 0.24);
  addFasciaPatch(B, fogY0, fogY1, fogZ - 0.050, fogZ + 0.050, 3, 1, (y, z) => fx(y, z, 0.022), 1, darkHex, true);
  addFasciaPatch(B, fogY0 + 0.04, fogY1 - 0.04, fogZ - 0.024, fogZ + 0.024, 2, 1, (y, z) => fx(y, z, 0.030), 1, 0xeef4ff, true);

  // Contoured recessed HEADLAMP housings strictly FOLLOWING `fx(y, z)` — ZERO bumper clipping!
  const hlY0 = hw * (style === 'tall_suv' ? 0.50 : 0.44);
  const hlY1 = hw * 0.80;
  const hlZ = clamp(lerp(zNoseBot, zNoseTop, style === 'tall_suv' ? 0.78 : 0.76), gZ + 0.04, zNoseTop - 0.05);
  const hlHH = (style === 'tall_suv' ? 0.068 : 0.048) * lampScale;
  // Dark outer housing bowl
  addFasciaPatch(B, hlY0, hlY1, hlZ - hlHH, hlZ + hlHH, 5, 2, (y, z) => fx(y, z, 0.024), 1, 0x161b24, true);
  // Bright silver reflector interior strip + dual projector lenses
  addFasciaPatch(B, hlY0 + 0.02, hlY1 - 0.06, hlZ - hlHH * 0.62, hlZ + hlHH * 0.62, 4, 1, (y, z) => fx(y, z, 0.030), 1, 0x5c6878, true);
  // Crisp LED DRL lower signature bar + outer projector lens
  addFasciaPatch(B, hlY0 + 0.015, hlY1 - 0.025, hlZ - hlHH * 0.78, hlZ - hlHH * 0.44, 4, 1, (y, z) => fx(y, z, 0.036), 1, ledHex, true);
  addFasciaPatch(B, hlY0 + 0.045, lerp(hlY0, hlY1, 0.42), hlZ - hlHH * 0.16, hlZ + hlHH * 0.50, 2, 1, (y, z) => fx(y, z, 0.037), 1, ledHex, true);
  addFasciaPatch(B, lerp(hlY0, hlY1, 0.48), hlY1 - 0.075, hlZ - hlHH * 0.12, hlZ + hlHH * 0.46, 2, 1, (y, z) => fx(y, z, 0.037), 1, ledHex, true);
  // Amber DOT side-marker corner
  addFasciaPatch(B, hlY1 - 0.065, hlY1 - 0.008, hlZ - hlHH * 0.52, hlZ + hlHH * 0.52, 1, 1, (y, z) => fx(y, z, 0.035), 1, amberHex, true);
  cfg.headLamps.push([lerp(hlY0, hlY1, 0.5), hlZ, fx(lerp(hlY0, hlY1, 0.5), hlZ, 0.04)], [-lerp(hlY0, hlY1, 0.5), hlZ, fx(lerp(hlY0, hlY1, 0.5), hlZ, 0.04)]);

  // Front license plate mounted cleanly on lower bumper center
  if (cfg.addPlate !== false) {
    const lpZ = clamp(gZ - gH * 0.5 - 0.11, zNoseBot + 0.10, gZ - gH * 0.5 - 0.055);
    addLicensePlate(B, fx(0, lpZ, 0.015), 0, lpZ, 1, 0.30, 0.148, darkHex, 0xdce3ec, 0x2f4b78);
  }
  void xMax;
}

/** Build detailed rear fascia: recessed taillamp housings, LED signature, white reverse, amber signal, plate pocket, diffuser, reflectors & exhaust tips! */
function addDetailedRearFascia(
  B: SurfaceCollector,
  cfg: {
    xMin: number; hw: number; gc: number; zTailTop: number;
    tailBulge: (y: number, z: number) => number;
    style: 'bar_wide' | 'vertical_suv' | 'compact_corner' | 'twin_coupe';
    lampScale: number; chromeHex: number; darkHex: number; trimHex: number; redHex: number; amberHex: number;
    near: boolean; tailLamps: [number, number, number][];
    isHatch: boolean;
  },
): void {
  const { hw, gc, zTailTop, style, lampScale, chromeHex, darkHex, trimHex, redHex, amberHex, near } = cfg;
  const zTailBot = gc + 0.12;
  const zSpan = Math.max(0.32, zTailTop - zTailBot);
  const bx = (y: number, z: number, lift = 0): number => cfg.tailBulge(y, z) - lift;

  // Lower dark rear valance / diffuser + 4 crisp vertical diffuser strakes + lower bumper red reflectors!
  const diffTop = zTailBot + Math.min(0.18, zSpan * 0.28);
  addFasciaPatch(B, -hw * 0.80, hw * 0.80, zTailBot - 0.01, diffTop, 6, 1, (y, z) => bx(y, z, 0.020), -1, trimHex);
  if (near) {
    for (const fy of [-0.28, -0.10, 0.10, 0.28]) {
      const sy = hw * fy;
      addFasciaPatch(B, sy - 0.014, sy + 0.014, zTailBot - 0.005, diffTop - 0.018, 1, 1, (y, z) => bx(y, z, 0.034), -1, darkHex);
    }
  }
  addFasciaPatch(B, hw * 0.56, hw * 0.78, diffTop - 0.056, diffTop - 0.024, 2, 1, (y, z) => bx(y, z, 0.026), -1, 0xb81818, true);
  // Twin chrome exhaust tips tucked beneath valance
  if (near) {
    const exY = hw * 0.56;
    const exZ = zTailBot + 0.028;
    const exX = bx(exY, exZ, 0.012);
    B.add(tube([[exX + 0.08, exY, exZ], [exX - 0.03, exY, exZ]], 0.036, 10), chromeHex, true);
    B.add(makeGrid([
      [[exX - 0.032, exY - 0.025, exZ - 0.025], [exX - 0.032, exY + 0.025, exZ - 0.025]],
      [[exX - 0.032, exY - 0.025, exZ + 0.025], [exX - 0.032, exY + 0.025, exZ + 0.025]],
    ], () => [-1, 0, 0]), darkHex, true);
  }

  // Contoured recessed taillamp housings + crisp LED red + reverse white + amber bars!
  const tlZ = clamp(zTailTop - 0.09, zTailBot + 0.16, zTailTop - 0.05);
  if (style === 'vertical_suv') {
    const y0 = hw * 0.67, y1 = hw * 0.83;
    const z0 = lerp(zTailBot, zTailTop, 0.34), z1 = zTailTop + 0.08;
    addFasciaPatch(B, y0, y1, z0, z1, 2, 4, (y, z) => bx(y, z, 0.020), -1, darkHex, true);
    addFasciaPatch(B, y0 + 0.015, y1 - 0.015, z0 + 0.02, z1 - 0.02, 2, 3, (y, z) => bx(y, z, 0.028), -1, redHex, true);
    addFasciaPatch(B, y0 + 0.02, y1 - 0.02, lerp(z0, z1, 0.18), lerp(z0, z1, 0.30), 2, 1, (y, z) => bx(y, z, 0.033), -1, 0xeef3f8, true);
    addFasciaPatch(B, y0 + 0.02, y1 - 0.02, lerp(z0, z1, 0.31), lerp(z0, z1, 0.42), 2, 1, (y, z) => bx(y, z, 0.033), -1, amberHex, true);
  } else {
    const hh = 0.056 * lampScale;
    const y0 = style === 'bar_wide' ? 0.0 : hw * 0.36;
    const y1 = hw * 0.84;
    // Full-width recessed dark trim fascia pocket linking both rear lamp clusters
    addFasciaPatch(B, 0.0, y1 + 0.01, tlZ - hh, tlZ + hh, 6, 2, (y, z) => bx(y, z, 0.020), -1, darkHex, true);
    addFasciaPatch(B, y0 + (style === 'bar_wide' ? 0 : 0.014), y1 - 0.012, tlZ - hh * 0.76, tlZ + hh * 0.76, 6, 1, (y, z) => bx(y, z, 0.028), -1, redHex, true);
    // Bright crisp horizontal LED tube accent + white reverse bar + amber turn sliver
    addFasciaPatch(B, y0 + 0.02, y1 - 0.025, tlZ + hh * 0.42, tlZ + hh * 0.62, 5, 1, (y, z) => bx(y, z, 0.034), -1, 0xff8a80, true);
    addFasciaPatch(B, hw * 0.46, hw * 0.62, tlZ - hh * 0.32, tlZ + hh * 0.16, 2, 1, (y, z) => bx(y, z, 0.034), -1, 0xeef3f8, true);
    addFasciaPatch(B, hw * 0.64, hw * 0.80, tlZ - hh * 0.32, tlZ + hh * 0.16, 2, 1, (y, z) => bx(y, z, 0.034), -1, amberHex, true);
  }
  cfg.tailLamps.push([hw * 0.66, tlZ, bx(hw * 0.66, tlZ, 0.03)], [-hw * 0.66, tlZ, bx(hw * 0.66, tlZ, 0.03)]);

  // Recessed dark trunk/liftgate license-plate pocket + chrome garnish + plate
  const lpZ = style === 'vertical_suv' ? lerp(diffTop, zTailTop, 0.46) : lerp(diffTop, tlZ - 0.07, 0.56);
  addFasciaPatch(B, -0.25, 0.25, lpZ - 0.095, lpZ + 0.095, 2, 1, (y, z) => bx(y, z, 0.014), -1, 0x12161d);
  addLicensePlate(B, bx(0, lpZ, 0.014), 0, lpZ, -1, 0.305, 0.152, darkHex, 0xdce3ec, 0x2f4b78);
  addFasciaPatch(B, -0.27, 0.27, lpZ + 0.095, lpZ + 0.120, 2, 1, (y, z) => bx(y, z, 0.022), -1, chromeHex);
  // Subtle liftgate/trunk horizontal shutline
  if (near) {
    addFasciaPatch(B, -hw * 0.56, hw * 0.56, zTailTop - 0.015, zTailTop - 0.002, 6, 1, (y, z) => bx(y, z, 0.018), -1, darkHex);
    addFasciaPatch(B, -hw * 0.56, -hw * 0.548, lpZ - 0.10, zTailTop - 0.002, 1, 2, (y, z) => bx(y, z, 0.018), -1, darkHex, true);
  }
  void cfg.xMin; void cfg.isHatch;
}

/** Build a continuous watertight sculpted passenger vehicle (compact, sedan, coupe, crossover, suv, minivan, police). */
export function buildContinuousPassengerVehicle(
  B: SurfaceCollector,
  G: SurfaceCollector,
  cfg: {
    kind: 'compact' | 'sedan' | 'coupe' | 'crossover' | 'suv' | 'minivan' | 'police';
    L: number; W: number; H: number; gc: number; wb: number;
    wheelR: number; hoodRatio: number; glassRatio: number; lampScale: number;
    paintHex: number; secondaryHex: number; trimHex: number; darkHex: number;
    chromeHex: number; glassHex: number; interiorHex: number; ledHex: number; redHex: number;
    amberHex: number; blueHex: number; near: boolean;
    addPlainInterior: (
      xDash: number, xFrontSeat: number, xRearSeat: number | null,
      seatBaseZ: number, cabHalfW: number, cabTopZ: number,
    ) => void;
    seats: VehicleSeatMeta[];
    doors: VehicleDoorMeta[];
    mirrors: [number, number, number][];
    headLamps: [number, number, number][];
    tailLamps: [number, number, number][];
    markers: [number, number, number, boolean][];
    emergency: [number, number, number, boolean][];
  },
): { axF: number; axR: number; uRearGlassBase: number; uWindshieldBase: number } {
  const { kind, L, W, H, gc, wb, wheelR, lampScale, near } = cfg;
  const sil = CLASS_SILHOUETTES[kind];
  const hw = W * 0.5;
  const xMin = -L * 0.5;
  const xMax = L * 0.5;
  const axF = xMax - L * sil.frontOverhangFrac;
  const axR = axF - wb;
  const archR = wheelR + Math.min(0.032, Math.max(0.020, wheelR * 0.075));

  const baseHoodU = 1 - sil.uWindshieldBase;
  const hoodDelta = clamp((cfg.hoodRatio - baseHoodU) * 0.55, -0.05, 0.05);
  const wsBaseU = clamp(sil.uWindshieldBase - hoodDelta, sil.uRoofFront + 0.08, 0.90);
  const beltCurve = new PchipCurve(sil.beltPts);
  const roofCurve = new PchipCurve(sil.roofPts.map(([u, h]) => [u === sil.uWindshieldBase ? wsBaseU : u, h]));

  const archSpanAtGc = Math.sqrt(Math.max(0.01, archR * archR - Math.pow(Math.max(0, wheelR - gc), 2)));
  const evalZBot = (x: number): { z: number; inArch: boolean } => {
    const dF = Math.abs(x - axF);
    const dR = Math.abs(x - axR);
    let z = gc;
    let inArch = false;
    if (dF < archSpanAtGc) {
      const az = wheelR + Math.sqrt(Math.max(0, archR * archR - dF * dF));
      if (az > z) { z = az; inArch = true; }
    }
    if (dR < archSpanAtGc) {
      const az = wheelR + Math.sqrt(Math.max(0, archR * archR - dR * dR));
      if (az > z) { z = az; inArch = true; }
    }
    const u = (x - xMin) / L;
    // Sweep front & rear bumper lower valances smoothly UP like a sculpted modern car — ZERO hanging brick nose!
    if (u < 0.13) z = Math.max(z, gc + Math.pow(sm(0.13, 0, u), 1.32) * (H * 0.105));
    if (u > 0.86) z = Math.max(z, gc + Math.pow(sm(0.86, 1, u), 1.32) * (H * 0.115));
    return { z, inArch };
  };

  // Guarantee zero wheel-arch bump through the hood/quarter panel on low coupes & sedans!
  const minClearBelt = (x: number): number => {
    const dF = Math.abs(x - axF);
    const dR = Math.abs(x - axR);
    let floor = gc + 0.14;
    if (dF < archSpanAtGc + 0.06) floor = Math.max(floor, wheelR + archR * 0.92 + 0.055 * sm(archSpanAtGc + 0.06, 0, dF));
    if (dR < archSpanAtGc + 0.06) floor = Math.max(floor, wheelR + archR * 0.92 + 0.055 * sm(archSpanAtGc + 0.06, 0, dR));
    return floor;
  };
  const evalZBelt = (u: number): number => {
    const base = gc + (H - gc) * clamp(beltCurve.eval(u), 0.16, 0.72);
    // Keep front/rear beltline comfortably above top of arch without kinking!
    const x = xMin + u * L;
    const smoothPad = (u > 0.12 && u < 0.94) ? minClearBelt(x) : gc + 0.14;
    return Math.max(base, smoothPad);
  };
  const evalZRoof = (u: number): number => {
    if (u <= sil.uRearGlassBase || u >= wsBaseU) return evalZBelt(u);
    return Math.max(evalZBelt(u), gc + (H - gc) * clamp(roofCurve.eval(u), 0.35, 1.005));
  };

  // Exact door split stations so two-tone police doors have RAZOR-CLEAN vertical edges!
  const uDoorF = wsBaseU - 0.035;
  const uDoorR = Math.max(sil.uRearGlassBase + 0.02, sil.uRoofRear - 0.045);

  const uSet = new Set<number>([
    0.00, 0.015, 0.04, sil.uRearGlassBase,
    0.08, sil.uRoofRear, uDoorR, sil.uCPillar ?? 0.25, sil.uBPillar,
    0.50, sil.uRoofFront, 0.65, wsBaseU, uDoorF,
    0.80, 0.89, 0.94, 0.975, 0.992, 1.00,
  ]);
  const archSegs = near ? 16 : 8;
  const maxTheta = Math.asin(clamp((gc - wheelR) / archR, -0.95, 0.0));
  for (const ax of [axR, axF]) {
    uSet.add(Number(clamp((ax - archSpanAtGc - 0.016 - xMin) / L, 0.02, 0.98).toFixed(4)));
    uSet.add(Number(clamp((ax + archSpanAtGc + 0.016 - xMin) / L, 0.02, 0.98).toFixed(4)));
    for (let k = 0; k <= archSegs; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / archSegs);
      uSet.add(Number(clamp((ax + Math.cos(a) * archR - xMin) / L, 0.02, 0.98).toFixed(4)));
    }
  }
  const uBase = Array.from(uSet).sort((a, b) => a - b);
  const uKeys = new Set<number>([0, 1, sil.uRearGlassBase, sil.uRoofRear, sil.uRoofFront, wsBaseU, uDoorF, uDoorR]);
  const us: number[] = [];
  for (const u of uBase) {
    if (!us.length || u - us[us.length - 1] > 0.004 || uKeys.has(u)) us.push(u);
  }
  if (us[us.length - 1] < 1) us.push(1);

  // Lower body continuous side surface sampled at FIXED global height fraction `fZ` so wheel arches
  // NEVER pinch or dent the fender sheet metal above the tire!
  const bodyRows: V3[][] = [];
  const lowerMeta: { u: number; x: number; zBot: number; zBelt: number; hw: number; inArch: boolean }[] = [];
  const belly = 1.0 + (1 - sil.shoulderSharpness * 0.25) * 0.028;
  const sideWidthAtFrac = (pw: number, fZ: number): number => {
    // Smooth tumbled-in lower rocker (0.925), full fender belly (1.0+belly), crisp upper shoulder (0.915)
    if (fZ < 0.20) return pw * lerp(0.925, 0.985, sm(0, 0.20, fZ));
    if (fZ < 0.45) return pw * lerp(0.985, belly * 0.992, sm(0.20, 0.45, fZ));
    if (fZ < 0.72) return pw * lerp(belly * 0.992, belly, sm(0.45, 0.72, fZ));
    if (fZ < 0.90) return pw * lerp(belly, 0.976, sm(0.72, 0.90, fZ));
    return pw * lerp(0.976, 0.915, sm(0.90, 1.0, fZ));
  };
  for (const u of us) {
    const x = xMin + u * L;
    const { z: zBot, inArch } = evalZBot(x);
    const zBelt = Math.max(zBot + 0.06, evalZBelt(u));
    const pw = evalPlanHalfWidth(u, hw, sil);
    lowerMeta.push({ u, x, zBot, zBelt, hw: pw, inArch });
    const span = Math.max(0.18, zBelt - gc);
    const row: V3[] = [];
    const fracs = [0.0, 0.20, 0.45, 0.70, 0.88, 1.0];
    for (let j = 0; j < fracs.length; j++) {
      const z = j === 0 ? zBot : j === fracs.length - 1 ? zBelt : Math.max(zBot + 0.004 * j, lerp(zBot, zBelt, fracs[j]));
      const fGlobal = clamp((z - gc) / span, 0, 1);
      // Slight crisp flare directly at the wheel-arch opening lip, otherwise smooth un-cut side profile!
      const lipBoost = j === 0 && inArch ? 0.012 : 0;
      row.push([x, sideWidthAtFrac(pw, fGlobal) + lipBoost, z]);
    }
    bodyRows.push(row);
  }

  // Compute smooth un-pinched side normals purely from the global side curvature (zero dent blotches!).
  const lowerGrid = makeGrid(bodyRows, () => [0, 1, 0]);
  for (let i = 0; i < us.length; i++) {
    const m = lowerMeta[i];
    const span = Math.max(0.18, m.zBelt - gc);
    const du = i === 0 ? 0.01 : i === us.length - 1 ? -0.01 : 0;
    const pw0 = evalPlanHalfWidth(clamp(m.u - 0.012, 0, 1), hw, sil);
    const pw1 = evalPlanHalfWidth(clamp(m.u + 0.012, 0, 1), hw, sil);
    const dwdx = (pw1 - pw0) / Math.max(0.05, 0.024 * L);
    for (let j = 0; j < 6; j++) {
      const p = bodyRows[i][j];
      const fG = clamp((p[2] - gc) / span, 0, 1);
      const yA = sideWidthAtFrac(m.hw, clamp(fG - 0.04, 0, 1));
      const yB = sideWidthAtFrac(m.hw, clamp(fG + 0.04, 0, 1));
      const dydz = (yB - yA) / Math.max(0.01, 0.08 * span);
      const nx = -dwdx * 0.85 + du * 0;
      const ny = 1.0;
      const nz = -dydz * (j === 5 ? 0.25 : 0.90);
      lowerGrid.N[i * 6 + j] = unit3([nx, ny, nz]);
    }
  }
  const cols = bodyRows[0].length;
  const colBuckets = new Map<number, Tri3[]>();
  for (let i = 0; i < us.length - 1; i++) {
    const uMid = (us[i] + us[i + 1]) * 0.5;
    const zMidBot = (lowerMeta[i].zBot + lowerMeta[i + 1].zBot) * 0.5;
    const isWhiteDoor = sil.hasTwoToneDoors && uMid >= uDoorR && uMid <= uDoorF;
    for (let j = 0; j < cols - 1; j++) {
      const zBand = (bodyRows[i][j][2] + bodyRows[i][j + 1][2]) * 0.5;
      let hex = isWhiteDoor ? cfg.secondaryHex : cfg.paintHex;
      if (sil.claddingHeight > 0 && j === 0 && zBand < gc + sil.claddingHeight + 0.04 && zMidBot < gc + 0.24) {
        hex = cfg.trimHex;
      }
      const a = i * cols + j, b = (i + 1) * cols + j, c = (i + 1) * cols + j + 1, d = i * cols + j + 1;
      const list = colBuckets.get(hex);
      const t1: Tri3 = lowerGrid.flipped ? [a, c, b] : [a, b, c];
      const t2: Tri3 = lowerGrid.flipped ? [a, d, c] : [a, c, d];
      if (list) list.push(t1, t2); else colBuckets.set(hex, [t1, t2]);
    }
  }
  for (const [hex, F] of colBuckets) B.add({ V: lowerGrid.V, F, N: lowerGrid.N }, hex, true);

  // Smooth crowned HOOD and TRUNK / REAR DECK
  const buildDeckCap = (iStart: number, iEnd: number, crown: number) => {
    const rows: V3[][] = [];
    for (let i = iStart; i <= iEnd; i++) {
      const m = lowerMeta[i];
      const f = i === 0 || i === us.length - 1 ? 0.55 : 1.0;
      const cr = crown * f;
      rows.push([
        [m.x, m.hw * 0.915, m.zBelt],
        [m.x, m.hw * 0.62, m.zBelt + cr * 0.72],
        [m.x, m.hw * 0.30, m.zBelt + cr * 0.96],
        [m.x, 0, m.zBelt + cr],
      ]);
    }
    if (rows.length >= 2) B.add(makeGrid(rows, () => [0, 0, 1]), cfg.paintHex, true);
  };
  const iRearEnd = us.findIndex((u) => u >= sil.uRearGlassBase - 1e-4);
  const iHoodStart = us.findIndex((u) => u >= wsBaseU - 1e-4);
  if (iRearEnd > 0) buildDeckCap(0, iRearEnd, sil.hoodCrown * 0.65);
  if (iHoodStart >= 0 && iHoodStart < us.length - 1) buildDeckCap(iHoodStart, us.length - 1, sil.hoodCrown);

  // Close FRONT nose & REAR tail fascia smoothly (exact shared formula with `sampleEndBulge` so lamps NEVER clip!)
  const noseRow = bodyRows[bodyRows.length - 1];
  const tailRow = bodyRows[0];
  const evalRowZ = (row: V3[], z: number): { yEdge: number; xEdge: number; fz: number } => {
    if (z <= row[0][2]) return { yEdge: row[0][1], xEdge: row[0][0], fz: 0 };
    for (let k = 0; k < row.length - 1; k++) {
      if (z <= row[k + 1][2]) {
        const t = (z - row[k][2]) / Math.max(1e-5, row[k + 1][2] - row[k][2]);
        return {
          yEdge: lerp(row[k][1], row[k + 1][1], t),
          xEdge: lerp(row[k][0], row[k + 1][0], t),
          fz: (k + t) / (row.length - 1),
        };
      }
    }
    const last = row[row.length - 1];
    return { yEdge: last[1], xEdge: last[0], fz: 1 };
  };
  const sampleEndBulge = (row: V3[], dirX: 1 | -1, y: number, z: number): number => {
    const { yEdge, xEdge, fz } = evalRowZ(row, z);
    const bulge = Math.sin(fz * Math.PI) * 0.042;
    const t = clamp(Math.abs(y) / Math.max(0.18, yEdge), 0, 1);
    // Exact piecewise-linear/quadratic match to `closeEndFascia` (0 -> 0.56 -> 1.0)!
    const w = t <= 0.56 ? lerp(1.0, 0.80, t / 0.56) : lerp(0.80, 0.0, (t - 0.56) / 0.44);
    return xEdge + dirX * bulge * w;
  };
  const closeEndFascia = (row: V3[], dirX: 1 | -1) => {
    const rows: V3[][] = [];
    for (let k = 0; k < row.length; k++) {
      const p = row[k];
      const fz = k / (row.length - 1);
      const bulge = Math.sin(fz * Math.PI) * 0.042 * dirX;
      rows.push([
        [p[0], p[1], p[2]],
        [p[0] + bulge * 0.80, p[1] * 0.56, p[2]],
        [p[0] + bulge, 0, p[2]],
      ]);
    }
    B.add(makeGrid(rows, () => [dirX, 0, 0]), cfg.paintHex, true);
  };
  closeEndFascia(tailRow, -1);
  closeEndFascia(noseRow, 1);

  // Dark rocker-to-undertray closure
  const underRows: V3[][] = us.map((_u, idx) => {
    const m = lowerMeta[idx];
    const zU = Math.min(gc + 0.015, m.zBot);
    return [[m.x, m.hw * 0.88, m.zBot], [m.x, m.hw * 0.50, zU], [m.x, 0, zU]];
  });
  B.add(makeGrid(underRows, () => [0, 0, -1]), cfg.darkHex, true);

  // Recessed DARK INNER WHEEL-WELL TUBS
  for (const ax of [axR, axF]) {
    const pw = evalPlanHalfWidth(clamp((ax - xMin) / L, 0.05, 0.95), hw, sil);
    const yOut = pw * 0.975;
    const yIn = yOut - (near ? 0.34 : 0.28);
    const wellRows: V3[][] = [];
    const lipRows: V3[][] = [];
    const nSeg = near ? 12 : 6;
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      const wx = ax + Math.cos(a) * archR;
      const wz = Math.max(gc, wheelR + Math.sin(a) * archR);
      wellRows.push([[wx, yOut, wz], [wx, yIn, wz]]);
      if (sil.archLipThickness > 0 && near) {
        const rLip = archR + sil.archLipThickness;
        lipRows.push([[wx, yOut + 0.008, wz], [ax + Math.cos(a) * rLip, yOut + 0.015, Math.max(gc, wheelR + Math.sin(a) * rLip)]]);
      }
    }
    B.add(makeGrid(wellRows, () => [0, 0, -1]), cfg.darkHex, true);
    const discV: V3[] = [[ax, yIn, wheelR]];
    const discF: Tri3[] = [];
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      discV.push([ax + Math.cos(a) * archR, yIn, Math.max(gc, wheelR + Math.sin(a) * archR)]);
      if (k > 0) discF.push([0, k, k + 1]);
    }
    B.add({ V: discV, F: discF, N: discV.map((): V3 => [0, 1, 0]) }, cfg.darkHex, true);
    if (lipRows.length >= 2) B.add(makeGrid(lipRows, () => [0, 1, 0]), cfg.trimHex, true);
  }

  // ----- CONTINUOUS WATERTIGHT GREENHOUSE WITH SOLID D-PILLARS & CURVED CANT RAIL -----
  const uGStart = sil.uRearGlassBase;
  const uGEnd = wsBaseU;
  const uRearPillarEnd = Math.min(sil.uRoofFront - 0.06, sil.uRoofRear + sil.rearPillarSpan);
  const gStationSet = new Set<number>([
    uGStart,
    lerp(uGStart, sil.uRoofRear, 0.5),
    sil.uRoofRear,
    uRearPillarEnd,
    lerp(uRearPillarEnd, sil.uRoofFront, 0.33),
    lerp(uRearPillarEnd, sil.uRoofFront, 0.67),
    sil.uRoofFront,
    lerp(sil.uRoofFront, uGEnd, 0.5),
    uGEnd,
    Math.min(uGEnd - 0.02, sil.uBPillar - 0.014),
    Math.min(uGEnd - 0.02, sil.uBPillar + 0.014),
    Math.min(uGEnd - 0.02, sil.uRoofFront + 0.022),
  ]);
  if (sil.uCPillar !== null) {
    gStationSet.add(clamp(sil.uCPillar - 0.014, uRearPillarEnd + 0.01, uGEnd - 0.03));
    gStationSet.add(clamp(sil.uCPillar + 0.014, uRearPillarEnd + 0.01, uGEnd - 0.03));
  }
  const gUs = Array.from(gStationSet).sort((a, b) => a - b).filter((u, i, arr) => i === 0 || u - arr[i - 1] > 0.003);

  const ghRows: V3[][] = [];
  for (const u of gUs) {
    const x = xMin + u * L;
    const zBelt = evalZBelt(u);
    const zRoof = evalZRoof(u);
    const pw = evalPlanHalfWidth(u, hw, sil);
    const yBelt = pw * 0.915;
    const roofFrac = sil.roofWidthFrac + (1 - sil.roofWidthFrac) * sm(0.0, 0.25, Math.abs((zRoof - zBelt) / (H - zBelt + 1e-4) - 1));
    const yRoof = pw * clamp(roofFrac, 0.64, 0.89);
    const zSpan = Math.max(0.02, zRoof - zBelt);
    ghRows.push([
      [x, yBelt, zBelt],                                                              // 0: belt sill
      [x, lerp(yBelt, yRoof, 0.14), zBelt + zSpan * 0.07],                            // 1: lower trim
      [x, lerp(yBelt, yRoof, 0.56), zBelt + zSpan * 0.52],                            // 2: mid glass curve
      [x, lerp(yBelt, yRoof, 0.92), zRoof - Math.min(0.065, zSpan * sil.dloTopInset + 0.025)], // 3: solid cant-rail shoulder!
      [x, yRoof * 0.90, zRoof + sil.roofCrown * 0.28],                                // 4: roof outer shoulder
      [x, yRoof * 0.45, zRoof + sil.roofCrown * 0.86],                                // 5: roof mid
      [x, 0, zRoof + sil.roofCrown],                                                  // 6: crown center
    ]);
  }
  const ghNormGrid = makeGrid(ghRows, (r, c) => (c >= 4 ? [0, 0, 1] : r === 0 ? [-0.6, 0.5, 0.6] : r === ghRows.length - 1 ? [0.6, 0.5, 0.6] : [0, 0.9, 0.4]));
  const gCols = ghRows[0].length;
  const solidRoofHex = sil.hasTwoToneDoors ? cfg.secondaryHex : cfg.paintHex;
  const bBuckets = new Map<number, Tri3[]>();
  const gTris: Tri3[] = [];
  const pushTri = (map: Map<number, Tri3[]>, hex: number, t: Tri3) => {
    const l = map.get(hex); if (l) l.push(t); else map.set(hex, [t]);
  };

  for (let i = 0; i < gUs.length - 1; i++) {
    const uMid = (gUs[i] + gUs[i + 1]) * 0.5;
    const isRearSlope = uMid < sil.uRoofRear;
    const isFrontSlope = uMid > sil.uRoofFront;
    const isSideSpan = !isRearSlope && !isFrontSlope;

    const isBPillar = isSideSpan && Math.abs(uMid - sil.uBPillar) < 0.020;
    const isCPillar = isSideSpan && sil.uCPillar !== null && Math.abs(uMid - sil.uCPillar) < 0.018;
    const isRearCornerPillar = isSideSpan && sil.paintedRearPillar && uMid < uRearPillarEnd;

    for (let j = 0; j < gCols - 1; j++) {
      const a = i * gCols + j, b = (i + 1) * gCols + j, c = (i + 1) * gCols + j + 1, d = i * gCols + j + 1;
      const t1: Tri3 = ghNormGrid.flipped ? [a, c, b] : [a, b, c];
      const t2: Tri3 = ghNormGrid.flipped ? [a, d, c] : [a, c, d];
      if (isFrontSlope) {
        if (j === 0) { pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2); }
        else if (j === 3) { pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2); }
        else gTris.push(t1, t2);
      } else if (isRearSlope) {
        if (j === 0) { pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2); }
        else if (j >= 4) gTris.push(t1, t2);
        else { pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2); }
      } else {
        if (j >= 3) { pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2); }
        else if (j === 0 || isBPillar || isCPillar) { pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2); }
        else if (isRearCornerPillar) { pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2); }
        else gTris.push(t1, t2);
      }
    }
  }
  for (const [hex, F] of bBuckets) B.add({ V: ghNormGrid.V, F, N: ghNormGrid.N }, hex, true);
  if (gTris.length) {
    const gV: V3[] = ghNormGrid.V.map((v, k) => [
      v[0] - ghNormGrid.N[k][0] * 0.007,
      v[1] - ghNormGrid.N[k][1] * 0.007,
      v[2] - ghNormGrid.N[k][2] * 0.007,
    ]);
    G.add({ V: gV, F: gTris, N: ghNormGrid.N }, cfg.glassHex, true);
  }

  // ----- ROOF DETAILS, SHARK FIN, WIPERS, SPOILERS, RAILS, POLICE GEAR -----
  const zRoofPeak = evalZRoof((sil.uRoofFront + sil.uRoofRear) * 0.5) + sil.roofCrown;
  const xRoofF = xMin + sil.uRoofFront * L;
  const xRoofR = xMin + sil.uRoofRear * L;
  if (near) {
    // Subtle shark-fin roof antenna
    const antX = xRoofR + 0.34;
    const antZ = evalZRoof((antX - xMin) / L) + sil.roofCrown;
    B.add(rbox(0.14, 0.036, 0.068, 0.014, 1, 1, makeFrame([antX, 0, antZ + 0.025])), solidRoofHex);
    // Windshield wiper arms resting neatly at base of windshield
    const xW = xMin + wsBaseU * L - 0.03;
    const zW = evalZBelt(wsBaseU) + 0.035;
    B.add(shiftG(rotG(rbox(0.024, 0.42, 0.018, 0.004, 1, 1), 'z', -8), [xW, 0.24, zW]), cfg.darkHex);
    B.add(shiftG(rotG(rbox(0.024, 0.40, 0.018, 0.004, 1, 1), 'z', -6), [xW, -0.22, zW]), cfg.darkHex);
    if (sil.hasRearWiper) {
      const xRW = xMin + sil.uRearGlassBase * L + 0.06;
      const zRW = evalZBelt(sil.uRearGlassBase) + 0.08;
      B.add(shiftG(rotG(rbox(0.022, 0.32, 0.016, 0.004, 1, 1), 'z', 5), [xRW, -0.14, zRW]), cfg.darkHex);
    }
  }
  if (sil.hasRearRoofSpoiler && near) {
    const sw = evalPlanHalfWidth(sil.uRoofRear, hw, sil) * sil.roofWidthFrac * 1.88;
    const spZ = evalZRoof(sil.uRoofRear) + sil.roofCrown * 0.6;
    B.add(rbox(0.22, sw, 0.042, 0.014, 1, 1, makeFrame([xRoofR - 0.04, 0, spZ + 0.015])), solidRoofHex);
  }
  if (sil.hasDeckLip && near) {
    const uLip = Math.max(0.03, sil.uRearGlassBase * 0.45);
    const xLip = xMin + uLip * L;
    const zLip = evalZBelt(uLip) + sil.hoodCrown * 0.55;
    const lw = evalPlanHalfWidth(uLip, hw, sil) * 0.78;
    B.add(rbox(0.11, lw * 2, 0.036, 0.012, 1, 1, makeFrame([xLip - 0.02, 0, zLip + 0.018])), cfg.trimHex);
  }
  if (sil.hasRoofRails && near) {
    const railX0 = xRoofR + 0.22, railX1 = xRoofF - 0.24;
    const railY = hw * sil.roofWidthFrac * 0.80;
    const pts: V3[] = [], ns: V3[] = [];
    for (let k = 0; k <= 5; k++) {
      const x = lerp(railX0, railX1, k / 5);
      pts.push([x, railY, evalZRoof((x - xMin) / L) + sil.roofCrown * 0.70 + 0.036]);
      ns.push([0, 0, 1]);
    }
    addHairlineSeam(B, pts, ns, 0.022, 0.0, cfg.chromeHex, true);
    for (const rx of [railX0 + 0.06, railX1 - 0.06]) {
      B.add(rbox(0.09, 0.04, 0.048, 0.01, 1, 1, makeFrame([rx, railY, evalZRoof((rx - xMin) / L) + sil.roofCrown * 0.70 + 0.015])), cfg.trimHex, true);
    }
  }
  if (kind === 'police') {
    const xBar = lerp(xRoofR, xRoofF, 0.60);
    const zBar = evalZRoof((xBar - xMin) / L) + sil.roofCrown + 0.045;
    // Mounting feet + sleek low-profile LED lightbar housing
    B.add(rbox(0.18, hw * 0.92, 0.04, 0.01, 1, 1, makeFrame([xBar, 0, zBar - 0.015])), cfg.trimHex);
    B.add(rbox(0.22, hw * 0.42, 0.068, 0.018, 1, 1, makeFrame([xBar, hw * 0.28, zBar + 0.03])), cfg.redHex);
    B.add(rbox(0.22, hw * 0.42, 0.068, 0.018, 1, 1, makeFrame([xBar, -hw * 0.28, zBar + 0.03])), cfg.blueHex);
    B.add(rbox(0.22, 0.16, 0.072, 0.016, 1, 1, makeFrame([xBar, 0, zBar + 0.03])), 0xf1f5f9);
    cfg.emergency.push([hw * 0.28, zBar + 0.06, xBar, false], [-hw * 0.28, zBar + 0.06, xBar, true]);
    // Heavy tubular steel PIT pushbar with twin horizontal crossbars & rubber push pads
    const xPb = xMax + 0.095;
    const zPbBot = gc + 0.14;
    const zPbTop = evalZBelt(0.95) - 0.06;
    for (const py of [-0.30, 0.30]) {
      B.add(rbox(0.10, 0.056, zPbTop - zPbBot, 0.012, 1, 1, makeFrame([xPb, py, (zPbBot + zPbTop) * 0.5])), cfg.darkHex);
      B.add(rbox(0.16, 0.044, 0.06, 0.01, 1, 1, makeFrame([xPb - 0.07, py, zPbBot + 0.12])), cfg.trimHex);
    }
    B.add(rbox(0.055, 0.68, 0.048, 0.01, 1, 1, makeFrame([xPb + 0.01, 0, lerp(zPbBot, zPbTop, 0.72)])), cfg.trimHex);
    B.add(rbox(0.055, 0.68, 0.048, 0.01, 1, 1, makeFrame([xPb + 0.01, 0, lerp(zPbBot, zPbTop, 0.36)])), cfg.trimHex);
    // Driver A-pillar spotlight + dual trunk whip antennas
    if (near) {
      const xSp = xMin + (wsBaseU - 0.05) * L;
      const zSp = evalZBelt(wsBaseU - 0.05) + 0.16;
      B.add(shiftG(rotG(rbox(0.09, 0.09, 0.09, 0.028, 1, 1), 'y', 12), [xSp, hw * 0.90, zSp]), cfg.darkHex);
      B.add(rbox(0.025, 0.068, 0.068, 0.018, 1, 1, makeFrame([xSp + 0.045, hw * 0.90, zSp])), 0xeef5ff);
      B.add(tube([[xMin + 0.38, -0.34, evalZBelt(0.08) + 0.02], [xMin + 0.32, -0.34, evalZBelt(0.08) + 0.56]], 0.008, 4), cfg.darkHex);
      B.add(tube([[xMin + 0.38, 0.34, evalZBelt(0.08) + 0.02], [xMin + 0.32, 0.34, evalZBelt(0.08) + 0.44]], 0.008, 4), cfg.darkHex);
    }
  }

  // ----- CRISP VISIBLE PANEL SEAMS, 3D DOOR HANDLES, FUEL FLAP & SCULPTED MIRRORS -----
  if (near) {
    const sampleSidePos = (u: number, hFrac: number): { p: V3; n: V3 } => {
      const x = xMin + u * L;
      const { z: zBot } = evalZBot(x);
      const zBelt = Math.max(zBot + 0.06, evalZBelt(u));
      const pw = evalPlanHalfWidth(u, hw, sil);
      const yScale = hFrac < 0.20 ? lerp(0.930, 0.982, hFrac / 0.20)
        : hFrac < 0.45 ? lerp(0.982, belly * 0.992, (hFrac - 0.20) / 0.25)
          : hFrac < 0.70 ? lerp(belly * 0.992, belly, (hFrac - 0.45) / 0.25)
            : hFrac < 0.88 ? lerp(belly, 0.978, (hFrac - 0.70) / 0.18)
              : lerp(0.978, 0.915, (hFrac - 0.88) / 0.12);
      return { p: [x, pw * yScale, lerp(zBot, zBelt, hFrac)], n: [0, 1, 0.05] };
    };
    const seamU = (u: number, h0: number, h1: number) => {
      const pts: V3[] = [], ns: V3[] = [];
      for (let k = 0; k <= 6; k++) {
        const s = sampleSidePos(u, lerp(h0, h1, k / 6));
        pts.push(s.p); ns.push(s.n);
      }
      addHairlineSeam(B, pts, ns, 0.0068, 0.0055, cfg.darkHex, true);
    };
    seamU(uDoorF, 0.10, 0.97); // front door leading shutline
    seamU(sil.uBPillar, 0.10, 0.97); // center B-pillar door shutline
    if (sil.windowLayout !== 'coupe_2') seamU(uDoorR, 0.14, 0.97); // rear door trailing shutline
    // Lower door sill horizontal crease line linking door bottoms
    const sillPts: V3[] = [], sillNs: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      const s = sampleSidePos(lerp(uDoorR, uDoorF, k / 6), 0.14);
      sillPts.push(s.p); sillNs.push(s.n);
    }
    addHairlineSeam(B, sillPts, sillNs, 0.0058, 0.005, cfg.darkHex, true);
    // Hood crease along fender crest (both sides) + front nose shutline across hood tip
    const hPts: V3[] = [], hNs: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      const u = lerp(wsBaseU, 0.96, k / 6);
      const pw = evalPlanHalfWidth(u, hw, sil);
      hPts.push([xMin + u * L, pw * 0.84, evalZBelt(u) + sil.hoodCrown * 0.25]);
      hNs.push([0, 0.16, 0.98]);
    }
    addHairlineSeam(B, hPts, hNs, 0.0062, 0.0045, cfg.darkHex, true);
    // Fuel filler flap rectangle (driver-side rear quarter)
    const uf = Math.max(0.11, sil.uRoofRear * 0.70);
    const sf = sampleSidePos(uf, 0.78);
    addHairlineSeam(B, [[sf.p[0] - 0.068, sf.p[1], sf.p[2] - 0.050], [sf.p[0] + 0.068, sf.p[1], sf.p[2] - 0.050]], [sf.n, sf.n], 0.0035, 0.0045, cfg.darkHex);
    addHairlineSeam(B, [[sf.p[0] - 0.068, sf.p[1], sf.p[2] + 0.050], [sf.p[0] + 0.068, sf.p[1], sf.p[2] + 0.050]], [sf.n, sf.n], 0.0035, 0.0045, cfg.darkHex);
    addHairlineSeam(B, [[sf.p[0] - 0.068, sf.p[1], sf.p[2] - 0.050], [sf.p[0] - 0.068, sf.p[1], sf.p[2] + 0.050]], [sf.n, sf.n], 0.0035, 0.0045, cfg.darkHex);
    addHairlineSeam(B, [[sf.p[0] + 0.068, sf.p[1], sf.p[2] - 0.050], [sf.p[0] + 0.068, sf.p[1], sf.p[2] + 0.050]], [sf.n, sf.n], 0.0035, 0.0045, cfg.darkHex);

    // 3D recessed door handles (front + rear)
    const shF = sampleSidePos(sil.uBPillar + 0.045, 0.80);
    addDoorHandle(B, shF.p[0], shF.p[1], shF.p[2], sil.hasTwoToneDoors ? cfg.secondaryHex : cfg.paintHex, cfg.darkHex);
    if (sil.windowLayout !== 'coupe_2') {
      const shR = sampleSidePos(uDoorR + 0.042, 0.80);
      addDoorHandle(B, shR.p[0], shR.p[1], shR.p[2], sil.hasTwoToneDoors ? cfg.secondaryHex : cfg.paintHex, cfg.darkHex);
    }

    // 3D sculpted aerodynamic side mirrors
    const mx = xMin + (wsBaseU - 0.045) * L;
    const mz = evalZBelt(wsBaseU - 0.045) + 0.085;
    const my = evalPlanHalfWidth(wsBaseU - 0.045, hw, sil) * 0.90;
    addWingMirror(B, mx, my, mz, 0.16, 0.155, 0.105, cfg.paintHex, cfg.trimHex, cfg.glassHex, near);
  }

  // ----- DETAILED ZERO-CLIP FRONT & REAR FASCIAS -----
  const zNoseTop = Math.max(gc + 0.34, evalZBelt(0.955) - 0.02);
  addDetailedFrontFascia(B, {
    xMax, hw: noseRow[2][1],
    gc, zNoseTop,
    noseBulge: (y, z) => sampleEndBulge(noseRow, 1, y, z),
    style: sil.grilleStyle, lampScale,
    chromeHex: cfg.chromeHex, darkHex: cfg.darkHex, trimHex: cfg.trimHex, ledHex: cfg.ledHex, amberHex: cfg.amberHex,
    near, headLamps: cfg.headLamps,
  });
  const zTailTop = Math.max(gc + 0.38, evalZBelt(0.05) - 0.02);
  addDetailedRearFascia(B, {
    xMin, hw: tailRow[2][1],
    gc, zTailTop,
    tailBulge: (y, z) => sampleEndBulge(tailRow, -1, y, z),
    style: sil.tailStyle, lampScale,
    chromeHex: cfg.chromeHex, darkHex: cfg.darkHex, trimHex: cfg.trimHex, redHex: cfg.redHex, amberHex: cfg.amberHex,
    near, tailLamps: cfg.tailLamps, isHatch: sil.hasRearWiper,
  });

  // Plain interior visible right through translucent glass (`near` LOD only)
  const xCabF = xMin + wsBaseU * L;
  const xCabR = xMin + sil.uRearGlassBase * L;
  const xFrontSeat = lerp(xCabF, xCabR, sil.windowLayout === 'minivan_3' ? 0.28 : 0.36);
  const hasRearRow = sil.windowLayout !== 'coupe_2';
  const xRearSeat = hasRearRow ? lerp(xCabF, xCabR, sil.windowLayout === 'minivan_3' ? 0.56 : 0.68) : null;
  const seatBaseZ = gc + (evalZBelt(0.50) - gc) * 0.50;
  if (near) cfg.addPlainInterior(xCabF - 0.18, xFrontSeat, xRearSeat, seatBaseZ, hw * 0.76, zRoofPeak - 0.05);

  const ySeat = clamp(hw * 0.42, 0.28, 0.50);
  const beltMid = evalZBelt(0.50);
  cfg.seats.push(
    { id: 'driver', role: 'driver', position: [ySeat, seatBaseZ + 0.10, xFrontSeat] },
    { id: 'front_pass', role: 'passenger', position: [-ySeat, seatBaseZ + 0.10, xFrontSeat] },
  );
  const xB = xMin + sil.uBPillar * L;
  cfg.doors.push(
    { id: 'door_fl', side: 'left', hinge: [hw, beltMid - 0.2, xCabF - 0.10], zSpan: [xB, xCabF - 0.10], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'driver' },
    { id: 'door_fr', side: 'right', hinge: [-hw, beltMid - 0.2, xCabF - 0.10], zSpan: [xB, xCabF - 0.10], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'front_pass' },
  );
  if (xRearSeat !== null) {
    cfg.seats.push(
      { id: 'rear_l', role: 'rear', position: [ySeat, seatBaseZ + 0.10, xRearSeat] },
      { id: 'rear_r', role: 'rear', position: [-ySeat, seatBaseZ + 0.10, xRearSeat] },
    );
    const xC = xMin + uDoorR * L;
    cfg.doors.push(
      { id: 'door_rl', side: 'left', hinge: [hw, beltMid - 0.2, xB], zSpan: [xC, xB], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'rear_l' },
      { id: 'door_rr', side: 'right', hinge: [-hw, beltMid - 0.2, xB], zSpan: [xC, xB], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'rear_r' },
    );
  }
  if (sil.hasRearWiper) {
    cfg.doors.push({ id: 'hatch', side: 'rear', hinge: [0, zRoofPeak - 0.08, xRoofR], zSpan: [xMin, xMin + 0.2], ySpan: [beltMid - 0.1, zRoofPeak], alignedSeatId: null });
  }
  cfg.mirrors.push(
    [hw * 0.92 + 0.16, evalZBelt(wsBaseU - 0.045) + 0.10, xMin + (wsBaseU - 0.045) * L],
    [-(hw * 0.92 + 0.16), evalZBelt(wsBaseU - 0.045) + 0.10, xMin + (wsBaseU - 0.045) * L],
  );
  return { axF, axR, uRearGlassBase: sil.uRearGlassBase, uWindshieldBase: wsBaseU };
}

/**
 * Continuous spline-surface crew-cab PICKUP TRUCK + flared cargo bed (used for BOTH `pickup` and `pickup_trailer` cab!).
 * Zero legacy stacked boxes, zero wheel-arch gaps!
 */
export function buildContinuousPickupTruck(
  B: SurfaceCollector,
  G: SurfaceCollector,
  cfg: {
    xFront: number; cabLength: number; W: number; H: number; gc: number; wheelR: number; lampScale: number;
    paintHex: number; trimHex: number; darkHex: number; chromeHex: number; glassHex: number;
    interiorHex: number; ledHex: number; redHex: number; amberHex: number; near: boolean;
    addPlainInterior: (
      xDash: number, xFrontSeat: number, xRearSeat: number | null,
      seatBaseZ: number, cabHalfW: number, cabTopZ: number,
    ) => void;
    seats: VehicleSeatMeta[];
    doors: VehicleDoorMeta[];
    mirrors: [number, number, number][];
    headLamps: [number, number, number][];
    tailLamps: [number, number, number][];
    markers: [number, number, number, boolean][];
  },
): { axF: number; axR: number; xRear: number } {
  const { xFront, cabLength: L, W, H, gc, wheelR, lampScale, near } = cfg;
  const xMin = xFront - L;
  const hw = W * 0.5;
  const axF = xFront - 0.96;
  const axR = xMin + 1.18;
  const archR = wheelR + Math.min(0.052, wheelR * 0.125);
  const archSpanAtGc = Math.sqrt(Math.max(0.01, archR * archR - Math.pow(Math.max(0, wheelR - gc), 2)));

  // Split positions: upright front hood -> raked windshield -> crew cab -> 2.5 cm gap -> flared cargo bed!
  const xBedFront = xMin + L * 0.34;
  const xCabRear = xBedFront + 0.028;
  const xRoofRear = xCabRear + 0.08;
  const xRoofFront = xFront - L * 0.36;
  const xWsBase = xFront - L * 0.245;
  const xBPillar = lerp(xCabRear, xWsBase, 0.48);

  const beltZ = gc + (H - gc) * 0.62;
  const hoodZ = beltZ - 0.02;
  const evalZBot = (x: number): { z: number; inArch: boolean } => {
    const dF = Math.abs(x - axF), dR = Math.abs(x - axR);
    let z = gc, inArch = false;
    if (dF < archSpanAtGc) { z = Math.max(z, wheelR + Math.sqrt(Math.max(0, archR * archR - dF * dF))); inArch = true; }
    if (dR < archSpanAtGc) { z = Math.max(z, wheelR + Math.sqrt(Math.max(0, archR * archR - dR * dR))); inArch = true; }
    // Subtle chin lift at front & rear bumpers
    if (x > xFront - 0.36) z = Math.max(z, gc + Math.pow(sm(xFront - 0.36, xFront, x), 1.3) * 0.11);
    if (x < xMin + 0.32) z = Math.max(z, gc + Math.pow(sm(xMin + 0.32, xMin, x), 1.3) * 0.10);
    return { z, inArch };
  };
  const evalBeltAt = (x: number): number => {
    if (x > xWsBase) return lerp(hoodZ, hoodZ - 0.075, sm(xWsBase, xFront, x));
    return beltZ;
  };
  const evalHWAt = (x: number): number => {
    if (x > xFront - 0.24) return hw * lerp(1.0, 0.90, sm(xFront - 0.24, xFront, x));
    if (x < xMin + 0.16) return hw * lerp(1.0, 0.95, sm(xMin + 0.16, xMin, x));
    return hw;
  };

  // Sample dense sorted X stations across BOTH cab+hood and cargo bed!
  const buildSideSegment = (x0: number, x1: number, isBed: boolean) => {
    const xsSet = new Set<number>([x0, x1]);
    if (!isBed) {
      xsSet.add(xWsBase); xsSet.add(xWsBase - 0.09); xsSet.add(xBPillar); xsSet.add(xCabRear + 0.06);
      xsSet.add(lerp(xWsBase, x1, 0.5));
      for (let k = 0; k <= (near ? 10 : 6); k++) {
        const a = lerp(-0.5, Math.PI + 0.5, k / (near ? 10 : 6));
        const x = axF + Math.cos(a) * archR;
        if (x > x0 + 0.02 && x < x1 - 0.02) xsSet.add(Number(x.toFixed(4)));
      }
      xsSet.add(Number(clamp(axF - archSpanAtGc - 0.015, x0 + 0.02, x1 - 0.02).toFixed(4)));
      xsSet.add(Number(clamp(axF + archSpanAtGc + 0.015, x0 + 0.02, x1 - 0.02).toFixed(4)));
    } else {
      for (let k = 0; k <= (near ? 10 : 6); k++) {
        const a = lerp(-0.5, Math.PI + 0.5, k / (near ? 10 : 6));
        const x = axR + Math.cos(a) * archR;
        if (x > x0 + 0.02 && x < x1 - 0.02) xsSet.add(Number(x.toFixed(4)));
      }
      xsSet.add(Number(clamp(axR - archSpanAtGc - 0.015, x0 + 0.02, x1 - 0.02).toFixed(4)));
      xsSet.add(Number(clamp(axR + archSpanAtGc + 0.015, x0 + 0.02, x1 - 0.02).toFixed(4)));
    }
    const xs = Array.from(xsSet).sort((a, b) => a - b).filter((x, i, arr) => i === 0 || x - arr[i - 1] > 0.01);
    const rows: V3[][] = [];
    for (const x of xs) {
      const { z: zBot, inArch } = evalZBot(x);
      const zB = evalBeltAt(x);
      const pw = evalHWAt(x);
      const span = Math.max(0.20, zB - gc);
      const fracs = [0.0, 0.22, 0.58, 0.88, 1.0];
      const r: V3[] = [];
      for (let j = 0; j < fracs.length; j++) {
        const z = j === 0 ? zBot : j === fracs.length - 1 ? zB : Math.max(zBot + 0.004 * j, lerp(zBot, zB, fracs[j]));
        const fG = clamp((z - gc) / span, 0, 1);
        const wMul = fG < 0.22 ? lerp(0.935, 0.99, sm(0, 0.22, fG))
          : fG < 0.58 ? lerp(0.99, 1.015, sm(0.22, 0.58, fG))
          : fG < 0.88 ? lerp(1.015, 0.985, sm(0.58, 0.88, fG))
          : lerp(0.985, 0.935, sm(0.88, 1.0, fG));
        r.push([x, pw * wMul + (j === 0 && inArch ? 0.012 : 0), z]);
      }
      rows.push(r);
    }
    const gSeg = makeGrid(rows, () => [0, 1, 0]);
    for (let i = 0; i < xs.length; i++) {
      const pw = evalHWAt(xs[i]);
      const span = Math.max(0.20, evalBeltAt(xs[i]) - gc);
      const dwdx = (evalHWAt(xs[i] + 0.05) - evalHWAt(xs[i] - 0.05)) / 0.10;
      for (let j = 0; j < 5; j++) {
        const fG = clamp((rows[i][j][2] - gc) / span, 0, 1);
        const nz = fG > 0.72 ? 0.24 : fG < 0.22 ? -0.22 : 0.02;
        gSeg.N[i * 5 + j] = unit3([-dwdx * 0.8, 1.0, nz]);
      }
    }
    B.add(gSeg, cfg.paintHex, true);
    // Dark undertray closure
    const uRows: V3[][] = xs.map((x) => {
      const { z: zBot } = evalZBot(x);
      const pw = evalHWAt(x);
      return [[x, pw * 0.88, zBot], [x, 0, Math.min(gc + 0.02, zBot)]];
    });
    B.add(makeGrid(uRows, () => [0, 0, -1]), cfg.darkHex, true);
    return rows;
  };
  const cabRows = buildSideSegment(xCabRear, xFront, false);
  const bedRows = buildSideSegment(xMin, xBedFront, true);

  // Sculpted dark inner wheel-well tubs & matte fender-flare lip moldings!
  const maxTheta = Math.asin(clamp((gc - wheelR) / archR, -0.95, 0.0));
  for (const ax of [axR, axF]) {
    const yOut = hw * 0.985;
    const yIn = yOut - (near ? 0.36 : 0.28);
    const wellRows: V3[][] = [];
    const lipRows: V3[][] = [];
    const nSeg = near ? 12 : 6;
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      const wx = ax + Math.cos(a) * archR;
      const wz = Math.max(gc, wheelR + Math.sin(a) * archR);
      wellRows.push([[wx, yOut, wz], [wx, yIn, wz]]);
      if (near) {
        const rLip = archR + 0.036;
        lipRows.push([[wx, yOut + 0.012, wz], [ax + Math.cos(a) * rLip, yOut + 0.022, Math.max(gc, wheelR + Math.sin(a) * rLip)]]);
      }
    }
    B.add(makeGrid(wellRows, () => [0, 0, -1]), cfg.darkHex, true);
    const discV: V3[] = [[ax, yIn, wheelR]];
    const discF: Tri3[] = [];
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      discV.push([ax + Math.cos(a) * archR, yIn, Math.max(gc, wheelR + Math.sin(a) * archR)]);
      if (k > 0) discF.push([0, k, k + 1]);
    }
    B.add({ V: discV, F: discF, N: discV.map((): V3 => [0, 1, 0]) }, cfg.darkHex, true);
    if (lipRows.length >= 2) B.add(makeGrid(lipRows, () => [0, 1, 0]), cfg.trimHex, true);
  }

  // Crowned hood + crew cab closed greenhouse with flush glass & dark rear cab wall!
  const hRows: V3[][] = [];
  for (let k = 0; k <= 4; k++) {
    const x = lerp(xWsBase, xFront, k / 4);
    const zB = evalBeltAt(x);
    const pw = evalHWAt(x);
    hRows.push([[x, pw * 0.935, zB], [x, pw * 0.52, zB + 0.042], [x, 0, zB + 0.056]]);
  }
  B.add(makeGrid(hRows, () => [0, 0, 1]), cfg.paintHex, true);

  // Crew cab greenhouse (continuous loft matching exact `beltZ`!)
  const ghXs = [xCabRear, xRoofRear, lerp(xRoofRear, xRoofFront, 0.5), xRoofFront, xWsBase];
  const ghZs = [beltZ, H - 0.02, H, H - 0.02, beltZ];
  const ghWs = [hw * 0.92, hw * 0.80, hw * 0.80, hw * 0.80, hw * 0.92];
  const ghRows: V3[][] = ghXs.map((x, i) => [
    [x, hw * 0.935, beltZ],
    [x, lerp(hw * 0.935, ghWs[i], 0.14), lerp(beltZ, ghZs[i], 0.08)],
    [x, lerp(hw * 0.935, ghWs[i], 0.86), lerp(beltZ, ghZs[i], 0.88)],
    [x, ghWs[i] * 0.88, ghZs[i] + 0.02],
    [x, 0, ghZs[i] + 0.036],
  ]);
  const ghGrid = makeGrid(ghRows, (r, c) => (c >= 3 ? [0, 0, 1] : r === 0 ? [-0.9, 0.2, 0.2] : [0, 0.9, 0.3]));
  const gcCols = ghRows[0].length;
  const bTris: Tri3[] = [], pTris: Tri3[] = [], gTris: Tri3[] = [];
  for (let i = 0; i < ghXs.length - 1; i++) {
    const isRearWall = i === 0;
    const isWindshield = i === ghXs.length - 2;
    for (let j = 0; j < gcCols - 1; j++) {
      const a = i * gcCols + j, b = (i + 1) * gcCols + j, c = (i + 1) * gcCols + j + 1, d = i * gcCols + j + 1;
      const t1: Tri3 = ghGrid.flipped ? [a, c, b] : [a, b, c];
      const t2: Tri3 = ghGrid.flipped ? [a, d, c] : [a, c, d];
      if (isWindshield) {
        if (j === 0) bTris.push(t1, t2);
        else if (j === 2) pTris.push(t1, t2);
        else gTris.push(t1, t2);
      } else if (isRearWall) {
        if (j === 3) gTris.push(t1, t2); // rear cab slider glass
        else pTris.push(t1, t2); // painted upright cab wall & C-pillar!
      } else {
        if (j >= 2) pTris.push(t1, t2);
        else if (j === 0) bTris.push(t1, t2);
        else gTris.push(t1, t2);
      }
    }
  }
  B.add({ V: ghGrid.V, F: pTris, N: ghGrid.N }, cfg.paintHex, true);
  B.add({ V: ghGrid.V, F: bTris, N: ghGrid.N }, cfg.trimHex, true);
  if (gTris.length) {
    G.add({ V: ghGrid.V.map((v, k) => [v[0] - ghGrid.N[k][0] * 0.008, v[1] - ghGrid.N[k][1] * 0.008, v[2] - ghGrid.N[k][2] * 0.008] as V3), F: gTris, N: ghGrid.N }, cfg.glassHex, true);
  }
  // Solid crew-cab B-pillar divider + rear cab backing wall + cab roof amber clearance lamps!
  B.add(rbox(0.085, hw * 1.84, H - beltZ - 0.04, 0.015, 1, 1, makeFrame([xBPillar, 0, (H + beltZ) * 0.5])), cfg.trimHex);
  B.add(makeGrid([[[xCabRear, -hw * 0.91, gc + 0.08], [xCabRear, hw * 0.91, gc + 0.08]], [[xCabRear, -hw * 0.91, beltZ], [xCabRear, hw * 0.91, beltZ]]], () => [-1, 0, 0]), cfg.darkHex);
  for (const my of [-0.46, 0, 0.46]) {
    B.add(rbox(0.06, 0.09 * lampScale, 0.036 * lampScale, 0.008, 1, 1, makeFrame([xRoofFront + 0.06, my, H + 0.02])), cfg.amberHex);
    cfg.markers.push([my, H + 0.02, xRoofFront + 0.06, false]);
  }

  // Cargo bed interior recessed dark ribbed liner, rail caps, front headboard wall & tailgate!
  B.add(makeGrid([[[xBedFront, -hw * 0.91, gc + 0.08], [xBedFront, hw * 0.91, gc + 0.08]], [[xBedFront, -hw * 0.91, beltZ], [xBedFront, hw * 0.91, beltZ]]], () => [1, 0, 0]), cfg.darkHex);
  // Inner bed floor + bed walls (dark textured liner)
  const bedFloorZ = gc + 0.42;
  B.add(rbox(xBedFront - xMin - 0.08, W * 0.84, 0.06, 0.01, 1, 1, makeFrame([(xBedFront + xMin) * 0.5, 0, bedFloorZ])), cfg.darkHex);
  B.add(rbox(xBedFront - xMin - 0.04, 0.075, beltZ - bedFloorZ, 0.01, 1, 1, makeFrame([(xBedFront + xMin) * 0.5, hw * 0.88, (beltZ + bedFloorZ) * 0.5])), cfg.darkHex, true);
  // Top matte black plastic bed-rail caps
  B.add(rbox(xBedFront - xMin, 0.11, 0.035, 0.01, 1, 1, makeFrame([(xBedFront + xMin) * 0.5, hw * 0.92, beltZ + 0.01])), cfg.trimHex, true);
  // Closed painted tailgate + top rail cap + latch handle + rear chrome step bumper
  const tailX = (y: number, z: number, lift = 0): number => xMin - 0.022 - Math.sin(clamp((z - gc) / Math.max(0.2, beltZ - gc), 0, 1) * Math.PI) * 0.012 - lift + (y * y) * 0.01;
  const tgRow = bedRows[0];
  B.add(makeGrid([
    [[tgRow[0][0], -hw * 0.92, gc + 0.18], [tgRow[0][0], hw * 0.92, gc + 0.18]],
    [[tgRow[0][0], -hw * 0.92, beltZ], [tgRow[0][0], hw * 0.92, beltZ]],
  ], () => [-1, 0, 0]), cfg.paintHex);
  B.add(rbox(0.08, W * 0.86, 0.035, 0.01, 1, 1, makeFrame([xMin - 0.02, 0, beltZ + 0.01])), cfg.trimHex);
  // Tailgate recessed handle & dark crease
  B.add(rbox(0.03, 0.24, 0.075, 0.012, 1, 1, makeFrame([xMin - 0.026, 0, beltZ - 0.14])), cfg.darkHex);
  // Real chrome rear step bumper with dark center drop step pad & license plate
  B.add(rbox(0.20, W * 0.98, 0.21, 0.03, 1, 1, makeFrame([xMin - 0.05, 0, gc + 0.24])), cfg.chromeHex);
  B.add(rbox(0.22, 0.56, 0.06, 0.01, 1, 1, makeFrame([xMin - 0.055, 0, gc + 0.21])), cfg.trimHex);
  addLicensePlate(B, xMin - 0.155, 0, gc + 0.24, -1, 0.305, 0.152, cfg.darkHex, 0xdce3ec, 0x2f4b78);
  // Vertical truck taillamp bezels (red + reverse white + amber)
  const tlY0 = hw * 0.78, tlY1 = hw * 0.94;
  const tlZ0 = gc + 0.44, tlZ1 = beltZ - 0.10;
  addFasciaPatch(B, tlY0, tlY1, tlZ0, tlZ1, 2, 3, (y, z) => tailX(y, z, 0.008), -1, cfg.darkHex, true);
  addFasciaPatch(B, tlY0 + 0.015, tlY1 - 0.015, tlZ0 + 0.02, tlZ1 - 0.02, 1, 2, (y, z) => tailX(y, z, 0.018), -1, cfg.redHex, true);
  addFasciaPatch(B, tlY0 + 0.02, tlY1 - 0.02, lerp(tlZ0, tlZ1, 0.20), lerp(tlZ0, tlZ1, 0.36), 1, 1, (y, z) => tailX(y, z, 0.024), -1, 0xeef3f8, true);
  cfg.tailLamps.push([hw * 0.86, lerp(tlZ0, tlZ1, 0.55), xMin - 0.03], [-hw * 0.86, lerp(tlZ0, tlZ1, 0.55), xMin - 0.03]);

  // Close bold upright pickup FRONT FASCIA (rounded corners + chrome bumper + tow hooks + tall slatted truck grille + dual-stack headlamps!)
  const noseRow = cabRows[cabRows.length - 1];
  const noseX = (y: number, z: number, lift = 0): number =>
    noseRow[0][0] + 0.022 * Math.pow(Math.max(0, 1 - Math.pow(clamp(Math.abs(y) / hw, 0, 1), 3.4)), 0.5)
    + Math.sin(clamp((z - gc) / Math.max(0.2, hoodZ - gc), 0, 1) * Math.PI) * 0.016 + lift;
  const nfRows: V3[][] = [];
  for (let iz = 0; iz <= 2; iz++) {
    const z = lerp(gc + 0.14, hoodZ - 0.06, iz / 2);
    const r: V3[] = [];
    for (let iy = -4; iy <= 4; iy++) {
      const y = (iy / 4) * hw * 0.93;
      r.push([noseX(y, z, 0), y, z]);
    }
    nfRows.push(r);
  }
  B.add(makeGrid(nfRows, () => [1, 0, 0]), cfg.paintHex);
  // Subtle hood power bulge crease along pickup hood center
  if (near) {
    addHairlineSeam(B, [[xWsBase + 0.08, hw * 0.44, hoodZ + 0.044], [xFront - 0.16, hw * 0.42, hoodZ - 0.02]], [[0, 0.1, 0.99], [0, 0.1, 0.99]], 0.006, 0.006, cfg.darkHex, true);
  }
  // Chrome front bumper + lower dark valance + black tow hooks + front plate
  B.add(rbox(0.22, W * 0.98, 0.24, 0.04, 2, 1, makeFrame([xFront + 0.03, 0, gc + 0.26])), cfg.chromeHex);
  B.add(rbox(0.18, W * 0.94, 0.09, 0.02, 1, 1, makeFrame([xFront + 0.01, 0, gc + 0.12])), cfg.darkHex);
  B.add(rbox(0.08, 0.08, 0.055, 0.012, 1, 1, makeFrame([xFront + 0.13, 0.42, gc + 0.24])), cfg.darkHex, true);
  addLicensePlate(B, xFront + 0.138, 0, gc + 0.26, 1, 0.30, 0.148, cfg.darkHex, 0xdce3ec, 0x2f4b78);
  // Tall bold truck chrome-surround slatted grille
  const grZ0 = gc + 0.44, grZ1 = hoodZ - 0.10;
  const grHW = hw * 0.56;
  addFasciaPatch(B, -grHW - 0.04, grHW + 0.04, grZ0 - 0.03, grZ1 + 0.03, 6, 2, (y, z) => noseX(y, z, 0.016), 1, cfg.chromeHex);
  addFasciaPatch(B, -grHW, grHW, grZ0, grZ1, 6, 2, (y, z) => noseX(y, z, 0.024), 1, cfg.darkHex);
  for (const f of [0.22, 0.50, 0.78]) {
    const gz = lerp(grZ0, grZ1, f);
    addFasciaPatch(B, -grHW * 0.96, grHW * 0.96, gz - 0.026, gz + 0.026, 6, 1, (y, z) => noseX(y, z, 0.034), 1, cfg.chromeHex);
  }
  // Dual-stack truck headlamps (dark housing + upper/lower bright LEDs + amber corner!)
  const hlY0 = grHW + 0.045, hlY1 = hw * 0.90;
  addFasciaPatch(B, hlY0, hlY1, grZ0 + 0.02, grZ1 - 0.02, 3, 2, (y, z) => noseX(y, z, 0.022), 1, cfg.darkHex, true);
  addFasciaPatch(B, hlY0 + 0.015, hlY1 - 0.05, lerp(grZ0, grZ1, 0.56), grZ1 - 0.055, 2, 1, (y, z) => noseX(y, z, 0.032), 1, cfg.ledHex, true);
  addFasciaPatch(B, hlY0 + 0.015, hlY1 - 0.05, grZ0 + 0.055, lerp(grZ0, grZ1, 0.44), 2, 1, (y, z) => noseX(y, z, 0.032), 1, cfg.ledHex, true);
  addFasciaPatch(B, hlY1 - 0.045, hlY1 - 0.008, grZ0 + 0.04, grZ1 - 0.04, 1, 1, (y, z) => noseX(y, z, 0.032), 1, cfg.amberHex, true);
  // Fog lamp cutouts inside bumper
  addFasciaPatch(B, hw * 0.62, hw * 0.78, gc + 0.21, gc + 0.30, 2, 1, (y, z) => xFront + 0.145, 1, cfg.darkHex, true);
  addFasciaPatch(B, hw * 0.65, hw * 0.75, gc + 0.23, gc + 0.28, 1, 1, (y, z) => xFront + 0.151, 1, 0xeef4ff, true);
  cfg.headLamps.push([lerp(hlY0, hlY1, 0.45), lerp(grZ0, grZ1, 0.55), xFront + 0.06], [-lerp(hlY0, hlY1, 0.45), lerp(grZ0, grZ1, 0.55), xFront + 0.06]);

  if (near) {
    // Crew-cab side step bars, crisp door seams, handles, tow mirrors, wipers!
    B.add(rbox(xWsBase - xCabRear - 0.18, 0.14, 0.055, 0.012, 1, 1, makeFrame([(xWsBase + xCabRear) * 0.5, hw * 0.99, gc + 0.06])), cfg.trimHex, true);
    for (const sx of [xWsBase - 0.04, xBPillar, xCabRear + 0.06]) {
      addHairlineSeam(B, [[sx, hw * 0.985, gc + 0.14], [sx, hw * 0.985, beltZ - 0.04]], [[0, 1, 0], [0, 1, 0]], 0.007, 0.008, cfg.darkHex, true);
    }
    addDoorHandle(B, xBPillar + 0.14, hw * 0.985, beltZ - 0.15, cfg.paintHex, cfg.darkHex);
    addDoorHandle(B, xCabRear + 0.20, hw * 0.985, beltZ - 0.15, cfg.paintHex, cfg.darkHex);
    addWingMirror(B, xWsBase - 0.16, hw * 0.94, beltZ + 0.12, 0.22, 0.16, 0.20, cfg.trimHex, cfg.darkHex, cfg.glassHex, near);
    B.add(rbox(0.026, 0.48, 0.02, 0.004, 1, 1, makeFrame([xWsBase - 0.02, 0.28, beltZ + 0.04])), cfg.darkHex);
    B.add(rbox(0.026, 0.46, 0.02, 0.004, 1, 1, makeFrame([xWsBase - 0.02, -0.28, beltZ + 0.04])), cfg.darkHex);
    // Mudflaps behind rear tires
    B.add(rbox(0.02, 0.30, 0.32, 0.005, 1, 1, makeFrame([axR - wheelR - 0.08, hw * 0.80, gc + 0.06])), cfg.darkHex, true);
  }

  // Interior + metadata
  const xFrontSeat = lerp(xWsBase, xCabRear, 0.36);
  const xRearSeat = lerp(xWsBase, xCabRear, 0.72);
  const seatBaseZ = gc + (beltZ - gc) * 0.52;
  if (near) cfg.addPlainInterior(xWsBase - 0.20, xFrontSeat, xRearSeat, seatBaseZ, hw * 0.78, H - 0.08);
  const ySeat = clamp(hw * 0.44, 0.32, 0.52);
  cfg.seats.push(
    { id: 'driver', role: 'driver', position: [ySeat, seatBaseZ + 0.12, xFrontSeat] },
    { id: 'front_pass', role: 'passenger', position: [-ySeat, seatBaseZ + 0.12, xFrontSeat] },
    { id: 'rear_l', role: 'rear', position: [ySeat, seatBaseZ + 0.12, xRearSeat] },
    { id: 'rear_r', role: 'rear', position: [-ySeat, seatBaseZ + 0.12, xRearSeat] },
  );
  cfg.doors.push(
    { id: 'door_fl', side: 'left', hinge: [hw, beltZ - 0.2, xWsBase - 0.06], zSpan: [xBPillar, xWsBase - 0.06], ySpan: [gc + 0.16, beltZ], alignedSeatId: 'driver' },
    { id: 'door_fr', side: 'right', hinge: [-hw, beltZ - 0.2, xWsBase - 0.06], zSpan: [xBPillar, xWsBase - 0.06], ySpan: [gc + 0.16, beltZ], alignedSeatId: 'front_pass' },
    { id: 'door_rl', side: 'left', hinge: [hw, beltZ - 0.2, xBPillar], zSpan: [xCabRear + 0.06, xBPillar], ySpan: [gc + 0.16, beltZ], alignedSeatId: 'rear_l' },
    { id: 'door_rr', side: 'right', hinge: [-hw, beltZ - 0.2, xBPillar], zSpan: [xCabRear + 0.06, xBPillar], ySpan: [gc + 0.16, beltZ], alignedSeatId: 'rear_r' },
    { id: 'tailgate', side: 'rear', hinge: [0, gc + 0.42, xMin], zSpan: [xMin, xMin + 0.15], ySpan: [gc + 0.4, beltZ], alignedSeatId: null },
  );
  cfg.mirrors.push([hw + 0.22, beltZ + 0.12, xWsBase - 0.16], [-(hw + 0.22), beltZ + 0.12, xWsBase - 0.16]);
  return { axF, axR, xRear: xMin };
}
