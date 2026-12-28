/**
 * Continuous spline-surface parametric body generator for unbadged automotive vehicles.
 * Pure TypeScript, zero Three.js / DOM dependencies.
 *
 * Inspired by `headstart/sedanBody.ts`: every passenger vehicle (`compact`, `sedan`, `coupe`,
 * `crossover`, `suv`, `minivan`, `police`) and `pickup` crew cab is sculpted from a small set of
 * smooth side-profile and plan-view curves (`zFloor`, `zBelt`, `zRoof`, `planHalfWidth`) evaluated
 * over one continuous watertight skin with:
 *   - Real semicircular wheel-well cutouts baked into the body loft + recessed dark inner tubs
 *   - Distinct silhouettes per class (1-box minivan wedge, bluff upright SUV, short-tail compact,
 *     low fastback coupe, 3-box sedan, sporty raised crossover, interceptor cruiser)
 *   - Watertight closed roof, A/B/C/D pillars, and slightly inset curved glass (zero floating roof
 *     plates, zero open glazing edges)
 *   - Hairline surface-hugging panel seams (never protruding black bars)
 *   - Flush contoured headlamps & taillamps following the curved nose/tail corners
 *
 * Working frame: `x` forward, `y` left, `z` up (metres).
 */
import { clamp, cross3, lerp, len3, sm, sub3, unit3, type GeomData, type Tri3, type V3 } from './geometry';
import type { VehicleDoorMeta, VehicleSeatMeta } from './types';

/** Monotone cubic Hermite (Fritsch-Carlson) 1D interpolator — zero overshoot on car silhouettes! */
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
  /** Fraction of length for front overhang (`(xMax - axF) / L`). */
  frontOverhangFrac: number;
  /** Fraction of length from rear bumper (`u=0`) to front bumper (`u=1`) where beltline sits (`h ∈ [0..1]` of `GC..H`). */
  beltPts: [number, number][];
  /** Rear glass base `u`, roof rear shoulder `u`, roof front header `u`, windshield base `u`. */
  uRearGlassBase: number;
  uRoofRear: number;
  uRoofFront: number;
  uWindshieldBase: number;
  /** Roofline height fraction `h ∈ [0..1]` along `[uRearGlassBase..uWindshieldBase]` (normalized over `GC..H`). */
  roofPts: [number, number][];
  /** Roof half-width relative to body half-width (`0.68..0.86`). */
  roofWidthFrac: number;
  /** Extra rear haunch plan flare (0..0.06). */
  haunchFlare: number;
  /** Lower dark cladding band height (m), 0 if painted rockers. */
  claddingHeight: number;
  /** Thin molded arch lip thickness (m) on crossovers/SUVs/pickups (0 = smooth rolled sheet-metal arch). */
  archLipThickness: number;
  /** Nose/tail plan rounding sharpness exponent (higher = wider squared bumper corners, lower = tapered). */
  noseRoundExp: number;
  tailRoundExp: number;
  /** Whether side glazing has 2 panes (coupe) or 3 (compact/suv/minivan/crossover). */
  windowLayout: 'coupe_2' | 'sedan_2' | 'hatch_3' | 'suv_3' | 'minivan_3';
  /** Center B-pillar longitudinal position `u` (interpolated between rear and front glass). */
  uBPillar: number;
  /** Optional C/D intermediate pillar position `u` for 3-pane sides (or null). */
  uCPillar: number | null;
  /** Whether painted metal C-pillar spans thick behind rear door (sedan/coupe) vs blackout D-pillar wrap (suv/minivan). */
  thickCPillar: boolean;
  /** Side glazing upper frame arch sag factor. */
  dloDropFront: number;
  /** Front grille proportions (height fraction of front face, width fraction of front nose). */
  grilleStyle: 'sport_low' | 'wide_sedan' | 'tall_suv' | 'slit_minivan' | 'compact_hex';
  /** Tail lamp style. */
  tailStyle: 'bar_wide' | 'vertical_suv' | 'compact_corner' | 'twin_coupe';
  /** Roof spoiler / rails / pushbar options. */
  hasRearRoofSpoiler: boolean;
  hasDeckLip: boolean;
  hasRoofRails: boolean;
  hasTwoToneDoors: boolean;
  hoodCrown: number;
  roofCrown: number;
  /** Belt-edge vertical tumblehome angle sharpness (`0..1`). */
  shoulderSharpness: number;
}

/**
 * Class silhouettes built from published segment proportion ranges (metres normalized to u ∈ [0..1]
 * rear->front and h ∈ [0..1] ground-clearance->overall-height; measures only, no brand marks).
 */
export const CLASS_SILHOUETTES: Record<'compact' | 'sedan' | 'coupe' | 'crossover' | 'suv' | 'minivan' | 'police', ClassSilhouette> = {
  // 5-door European compact hatch: short stubby tail (0.74m overhang), steep hatch rear, compact nose.
  compact: {
    frontOverhangFrac: 0.20,
    beltPts: [[0.00, 0.34], [0.04, 0.56], [0.16, 0.61], [0.55, 0.58], [0.73, 0.54], [0.90, 0.45], [0.97, 0.36], [1.00, 0.20]],
    uRearGlassBase: 0.045, uRoofRear: 0.145, uRoofFront: 0.525, uWindshieldBase: 0.725,
    roofPts: [[0.045, 0.56], [0.11, 0.87], [0.145, 0.97], [0.34, 1.00], [0.525, 0.96], [0.64, 0.74], [0.725, 0.54]],
    roofWidthFrac: 0.73, haunchFlare: 0.02, claddingHeight: 0.08, archLipThickness: 0.0,
    noseRoundExp: 2.8, tailRoundExp: 3.1, windowLayout: 'hatch_3',
    uBPillar: 0.42, uCPillar: 0.20, thickCPillar: false, dloDropFront: 0.012,
    grilleStyle: 'compact_hex', tailStyle: 'compact_corner',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: false, hasTwoToneDoors: false,
    hoodCrown: 0.026, roofCrown: 0.026, shoulderSharpness: 0.55,
  },
  // Classic 3-box midsize fastback sedan: distinct trunk deck, graceful arch, balanced overhangs.
  sedan: {
    frontOverhangFrac: 0.192,
    beltPts: [[0.00, 0.36], [0.04, 0.58], [0.15, 0.61], [0.32, 0.60], [0.60, 0.57], [0.72, 0.55], [0.91, 0.44], [0.97, 0.35], [1.00, 0.18]],
    uRearGlassBase: 0.125, uRoofRear: 0.265, uRoofFront: 0.555, uWindshieldBase: 0.715,
    roofPts: [[0.125, 0.61], [0.20, 0.86], [0.265, 0.97], [0.43, 1.00], [0.555, 0.96], [0.64, 0.75], [0.715, 0.55]],
    roofWidthFrac: 0.68, haunchFlare: 0.03, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 2.9, tailRoundExp: 2.8, windowLayout: 'sedan_2',
    uBPillar: 0.45, uCPillar: 0.28, thickCPillar: true, dloDropFront: 0.016,
    grilleStyle: 'wide_sedan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasTwoToneDoors: false,
    hoodCrown: 0.030, roofCrown: 0.026, shoulderSharpness: 0.68,
  },
  // Low-slung 2-door fastback sports coupe: long low hood, cab rearward, roof sweeping right into tail!
  coupe: {
    frontOverhangFrac: 0.187,
    beltPts: [[0.00, 0.38], [0.03, 0.60], [0.18, 0.62], [0.42, 0.59], [0.62, 0.56], [0.85, 0.45], [0.96, 0.34], [1.00, 0.16]],
    uRearGlassBase: 0.055, uRoofRear: 0.255, uRoofFront: 0.475, uWindshieldBase: 0.625,
    roofPts: [[0.055, 0.61], [0.16, 0.83], [0.255, 0.96], [0.38, 1.00], [0.475, 0.96], [0.555, 0.76], [0.625, 0.56]],
    roofWidthFrac: 0.64, haunchFlare: 0.055, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 2.5, tailRoundExp: 2.7, windowLayout: 'coupe_2',
    uBPillar: 0.37, uCPillar: null, thickCPillar: true, dloDropFront: 0.020,
    grilleStyle: 'sport_low', tailStyle: 'twin_coupe',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasTwoToneDoors: false,
    hoodCrown: 0.036, roofCrown: 0.024, shoulderSharpness: 0.82,
  },
  // Compact athletic crossover (CUV): raised cladding stance, sporty sloped D-pillar hatch, rising beltline.
  crossover: {
    frontOverhangFrac: 0.196,
    beltPts: [[0.00, 0.36], [0.04, 0.59], [0.22, 0.61], [0.52, 0.57], [0.72, 0.54], [0.92, 0.49], [0.98, 0.40], [1.00, 0.22]],
    uRearGlassBase: 0.055, uRoofRear: 0.195, uRoofFront: 0.525, uWindshieldBase: 0.715,
    roofPts: [[0.055, 0.60], [0.13, 0.86], [0.195, 0.97], [0.37, 1.00], [0.525, 0.97], [0.63, 0.76], [0.715, 0.54]],
    roofWidthFrac: 0.72, haunchFlare: 0.035, claddingHeight: 0.14, archLipThickness: 0.018,
    noseRoundExp: 3.1, tailRoundExp: 3.1, windowLayout: 'hatch_3',
    uBPillar: 0.43, uCPillar: 0.24, thickCPillar: false, dloDropFront: 0.012,
    grilleStyle: 'compact_hex', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: true, hasTwoToneDoors: false,
    hoodCrown: 0.032, roofCrown: 0.026, shoulderSharpness: 0.65,
  },
  // Full-size upright SUV: tall bluff high hood, long horizontal boxy roof, near-vertical rear tailgate!
  suv: {
    frontOverhangFrac: 0.188,
    beltPts: [[0.00, 0.32], [0.02, 0.57], [0.30, 0.59], [0.73, 0.58], [0.95, 0.55], [0.99, 0.46], [1.00, 0.22]],
    uRearGlassBase: 0.022, uRoofRear: 0.068, uRoofFront: 0.600, uWindshieldBase: 0.730,
    roofPts: [[0.022, 0.58], [0.045, 0.88], [0.068, 0.985], [0.32, 1.00], [0.600, 0.985], [0.67, 0.78], [0.730, 0.58]],
    roofWidthFrac: 0.80, haunchFlare: 0.02, claddingHeight: 0.15, archLipThickness: 0.022,
    noseRoundExp: 4.5, tailRoundExp: 4.8, windowLayout: 'suv_3',
    uBPillar: 0.47, uCPillar: 0.26, thickCPillar: false, dloDropFront: 0.006,
    grilleStyle: 'tall_suv', tailStyle: 'vertical_suv',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: true, hasTwoToneDoors: false,
    hoodCrown: 0.034, roofCrown: 0.022, shoulderSharpness: 0.48,
  },
  // 1-box aerodynamic minivan: very short low sloped nose continuing straight up one wedge line to roof!
  minivan: {
    frontOverhangFrac: 0.178,
    beltPts: [[0.00, 0.32], [0.025, 0.50], [0.22, 0.52], [0.62, 0.51], [0.81, 0.47], [0.93, 0.39], [0.98, 0.29], [1.00, 0.16]],
    uRearGlassBase: 0.024, uRoofRear: 0.080, uRoofFront: 0.595, uWindshieldBase: 0.835,
    roofPts: [[0.024, 0.51], [0.052, 0.84], [0.080, 0.97], [0.34, 1.00], [0.595, 0.96], [0.72, 0.71], [0.835, 0.47]],
    roofWidthFrac: 0.78, haunchFlare: 0.015, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.1, tailRoundExp: 4.2, windowLayout: 'minivan_3',
    uBPillar: 0.50, uCPillar: 0.24, thickCPillar: false, dloDropFront: 0.008,
    grilleStyle: 'slit_minivan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: true, hasDeckLip: false, hasRoofRails: false, hasTwoToneDoors: false,
    hoodCrown: 0.022, roofCrown: 0.026, shoulderSharpness: 0.35,
  },
  // State interceptor sedan: authoritative 3-box sedan silhouette + two-tone black/white doors & lightbar.
  police: {
    frontOverhangFrac: 0.194,
    beltPts: [[0.00, 0.37], [0.04, 0.59], [0.16, 0.61], [0.32, 0.60], [0.60, 0.58], [0.72, 0.56], [0.92, 0.47], [0.98, 0.38], [1.00, 0.19]],
    uRearGlassBase: 0.130, uRoofRear: 0.270, uRoofFront: 0.560, uWindshieldBase: 0.720,
    roofPts: [[0.130, 0.61], [0.205, 0.86], [0.270, 0.98], [0.43, 1.00], [0.560, 0.97], [0.645, 0.77], [0.720, 0.56]],
    roofWidthFrac: 0.70, haunchFlare: 0.03, claddingHeight: 0.0, archLipThickness: 0.0,
    noseRoundExp: 3.4, tailRoundExp: 3.1, windowLayout: 'sedan_2',
    uBPillar: 0.45, uCPillar: 0.285, thickCPillar: true, dloDropFront: 0.014,
    grilleStyle: 'wide_sedan', tailStyle: 'bar_wide',
    hasRearRoofSpoiler: false, hasDeckLip: true, hasRoofRails: false, hasTwoToneDoors: true,
    hoodCrown: 0.034, roofCrown: 0.024, shoulderSharpness: 0.65,
  },
};

export interface SurfaceCollector {
  add(g: GeomData, hex: number, mirror?: boolean): void;
}

/** Build a smooth vertex-normal grid mesh with outward winding verification. */
function makeGrid(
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
function addHairlineSeam(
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
    const side = unit3(cross3(n, t));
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

/** Evaluate superellipse-rounded plan half-width for smooth automotive nose/tail corners. */
function evalPlanHalfWidth(u: number, hw: number, sil: ClassSilhouette): number {
  const noseLen = 0.14;
  const tailLen = 0.11;
  let f = 1.0;
  if (u > 1 - noseLen) {
    const q = clamp((u - (1 - noseLen)) / noseLen, 0, 1);
    f = Math.pow(Math.max(0, 1 - Math.pow(q, sil.noseRoundExp)), 1 / sil.noseRoundExp);
    f = Math.max(0.28, f);
  } else if (u < tailLen) {
    const q = clamp((tailLen - u) / tailLen, 0, 1);
    f = Math.pow(Math.max(0, 1 - Math.pow(q, sil.tailRoundExp)), 1 / sil.tailRoundExp);
    f = Math.max(0.32, f);
  }
  // Subtle muscular rear haunch swell around rear wheel (u ≈ 0.18..0.32)
  const haunch = Math.exp(-Math.pow((u - 0.24) / 0.14, 2)) * sil.haunchFlare;
  const waist = -Math.exp(-Math.pow((u - 0.50) / 0.16, 2)) * 0.012;
  return hw * (f + haunch + waist);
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
  const uAxF = (axF - xMin) / L;
  const uAxR = (axR - xMin) / L;
  const archR = wheelR + Math.min(0.052, Math.max(0.032, wheelR * 0.13));

  // Allow user hoodRatio/glassRatio sliders to shift silhouette cleanly without breaking proportions!
  const baseHoodU = 1 - sil.uWindshieldBase;
  const hoodDelta = clamp((cfg.hoodRatio - baseHoodU) * 0.55, -0.06, 0.06);
  const wsBaseU = clamp(sil.uWindshieldBase - hoodDelta, sil.uRoofFront + 0.08, 0.90);
  const beltPtsMod: [number, number][] = sil.beltPts.map(([u, h]) => [u, h]);
  const beltCurve = new PchipCurve(beltPtsMod);
  const roofCurve = new PchipCurve(
    sil.roofPts.map(([u, h]) => [
      u === sil.uWindshieldBase ? wsBaseU : u,
      h,
    ]),
  );

  // Exact lower floor height with smooth circular cutouts over front & rear axles!
  // Compute exact arch-to-rocker intersection half-span so rockers stay dead-flat at `gc` between wheels!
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
    // Slight front bumper chin lip & rear diffuser kick-up
    const u = (x - xMin) / L;
    if (u < 0.035) z = Math.max(z, gc + sm(0.035, 0, u) * 0.09);
    if (u > 0.965) z = Math.max(z, gc + sm(0.965, 1, u) * 0.05);
    return { z, inArch };
  };

  const evalZBelt = (u: number): number => gc + (H - gc) * clamp(beltCurve.eval(u), 0.14, 0.72);
  const evalZRoof = (u: number): number => {
    if (u <= sil.uRearGlassBase || u >= wsBaseU) return evalZBelt(u);
    return Math.max(evalZBelt(u), gc + (H - gc) * clamp(roofCurve.eval(u), 0.35, 1.005));
  };

  // Sample dense sorted `u` stations across nose, arches, pillars, roof, and tail!
  const uSet = new Set<number>([
    0.00, 0.015, 0.04, sil.uRearGlassBase,
    0.08, sil.uRoofRear, sil.uCPillar ?? 0.25, sil.uBPillar,
    0.50, sil.uRoofFront, 0.65, wsBaseU,
    0.80, 0.89, 0.94, 0.975, 0.992, 1.00,
  ]);
  const archSegs = near ? 8 : 5;
  const maxTheta = Math.asin(clamp((gc - wheelR) / archR, -0.95, 0.0));
  for (const ax of [axR, axF]) {
    // Anchor flat rocker immediately outside both arch lips so sill never slants diagonally!
    uSet.add(Number(clamp((ax - archSpanAtGc - 0.018 - xMin) / L, 0.02, 0.98).toFixed(4)));
    uSet.add(Number(clamp((ax + archSpanAtGc + 0.018 - xMin) / L, 0.02, 0.98).toFixed(4)));
    for (let k = 0; k <= archSegs; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / archSegs);
      const u = clamp((ax + Math.cos(a) * archR - xMin) / L, 0.02, 0.98);
      uSet.add(Number(u.toFixed(4)));
    }
  }
  const uBase = Array.from(uSet).sort((a, b) => a - b);
  // Deduplicate ultra-close stations (< 0.006) except exact structural keys
  const uKeys = new Set<number>([0, 1, sil.uRearGlassBase, sil.uRoofRear, sil.uRoofFront, wsBaseU]);
  const us: number[] = [];
  for (const u of uBase) {
    if (!us.length || u - us[us.length - 1] > 0.005 || uKeys.has(u)) us.push(u);
  }
  if (us[us.length - 1] < 1) us.push(1);

  // Lower body continuous side surface (`+y` side, mirrored for `-y`)
  const bodyRows: V3[][] = [];
  const lowerMeta: { u: number; x: number; zBot: number; zBelt: number; hw: number; inArch: boolean }[] = [];
  for (const u of us) {
    const x = xMin + u * L;
    const { z: zBot, inArch } = evalZBot(x);
    const zBelt = Math.max(zBot + 0.06, evalZBelt(u));
    const pw = evalPlanHalfWidth(u, hw, sil);
    lowerMeta.push({ u, x, zBot, zBelt, hw: pw, inArch });

    const zMid1 = lerp(zBot, zBelt, 0.24);
    const zMid2 = lerp(zBot, zBelt, 0.62);
    const zSh = lerp(zBot, zBelt, 0.86);
    const tuck = inArch ? 0.985 : 0.935;
    const belly = 1.0 + (1 - sil.shoulderSharpness * 0.25) * 0.028;
    bodyRows.push([
      [x, pw * tuck, zBot],
      [x, pw * 0.985, zMid1],
      [x, pw * belly, zMid2],
      [x, pw * 0.98, zSh],
      [x, pw * 0.915, zBelt],
    ]);
  }

  // Emit lower body quads with clean per-strip material colors (cladding band, two-tone police doors, body paint!)
  // Compute smooth normals across the whole lower body skin FIRST so curves gleam like real sheet metal!
  const lowerGrid = makeGrid(bodyRows, () => [0, 1, 0]);
  const cols = bodyRows[0].length;
  const colBuckets = new Map<number, Tri3[]>();
  const uDoorF = wsBaseU - 0.04;
  const uDoorR = sil.uRoofRear - 0.05;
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
      if (list) list.push(t1, t2);
      else colBuckets.set(hex, [t1, t2]);
    }
  }
  for (const [hex, F] of colBuckets) {
    B.add({ V: lowerGrid.V, F, N: lowerGrid.N }, hex, true);
  }

  // Build smooth crowned HOOD (wsBaseU -> 1.0) and TRUNK / REAR DECK (0.0 -> uRearGlassBase) seamlessly!
  const buildDeckCap = (iStart: number, iEnd: number, crown: number, hexForU?: (u: number) => number) => {
    const rows: V3[][] = [];
    for (let i = iStart; i <= iEnd; i++) {
      const m = lowerMeta[i];
      const u = m.u;
      const f = i === 0 || i === us.length - 1 ? 0.5 : 1.0;
      const cr = crown * f;
      rows.push([
        [m.x, m.hw * 0.915, m.zBelt],
        [m.x, m.hw * 0.60, m.zBelt + cr * 0.72],
        [m.x, m.hw * 0.28, m.zBelt + cr * 0.96],
        [m.x, 0, m.zBelt + cr],
      ]);
    }
    if (rows.length < 2) return;
    const g = makeGrid(rows, () => [0, 0, 1]);
    if (!hexForU) {
      B.add(g, cfg.paintHex, true);
    } else {
      const buckets = new Map<number, Tri3[]>();
      const nc = rows[0].length;
      for (let r = 0; r < rows.length - 1; r++) {
        const hex = hexForU((us[iStart + r] + us[iStart + r + 1]) * 0.5);
        for (let c = 0; c < nc - 1; c++) {
          const a = r * nc + c, b = (r + 1) * nc + c, c2 = (r + 1) * nc + c + 1, d = r * nc + c + 1;
          const list = buckets.get(hex);
          const t1: Tri3 = g.flipped ? [a, c2, b] : [a, b, c2];
          const t2: Tri3 = g.flipped ? [a, d, c2] : [a, c2, d];
          if (list) list.push(t1, t2);
          else buckets.set(hex, [t1, t2]);
        }
      }
      for (const [hex, F] of buckets) B.add({ V: g.V, F, N: g.N }, hex, true);
    }
  };
  const iRearEnd = us.findIndex((u) => u >= sil.uRearGlassBase - 1e-4);
  const iHoodStart = us.findIndex((u) => u >= wsBaseU - 1e-4);
  if (iRearEnd > 0) buildDeckCap(0, iRearEnd, sil.hoodCrown * 0.65);
  if (iHoodStart >= 0 && iHoodStart < us.length - 1) buildDeckCap(iHoodStart, us.length - 1, sil.hoodCrown);

  // Close FRONT nose & REAR tail fascia smoothly (connecting lower bumper edges across centerline!)
  const closeEndFascia = (idx: number, dirX: number) => {
    const row = bodyRows[idx];
    const rows: V3[][] = [];
    for (let k = 0; k < row.length; k++) {
      const p = row[k];
      const bulge = Math.sin((k / (row.length - 1)) * Math.PI) * 0.032 * dirX;
      rows.push([
        [p[0], p[1], p[2]],
        [p[0] + bulge * 0.72, p[1] * 0.55, p[2]],
        [p[0] + bulge, 0, p[2]],
      ]);
    }
    B.add(makeGrid(rows, () => [dirX, 0, 0]), cfg.paintHex, true);
  };
  closeEndFascia(0, -1);
  closeEndFascia(us.length - 1, 1);

  // Dark rocker-to-undertray closure + flat undertray
  const underRows: V3[][] = us.map((_u, idx) => {
    const m = lowerMeta[idx];
    const zU = Math.min(gc + 0.015, m.zBot);
    return [[m.x, m.hw * 0.88, m.zBot], [m.x, m.hw * 0.50, zU], [m.x, 0, zU]];
  });
  B.add(makeGrid(underRows, () => [0, 0, -1]), cfg.darkHex, true);

  // Recessed DARK INNER WHEEL-WELL TUBS directly behind each semicircular arch cutout!
  for (const ax of [axR, axF]) {
    const uAx = clamp((ax - xMin) / L, 0.05, 0.95);
    const pw = evalPlanHalfWidth(uAx, hw, sil);
    const yOut = pw * 0.975;
    const yIn = pw * 0.975 - (near ? 0.34 : 0.28);
    const wellRows: V3[][] = [];
    const lipRows: V3[][] = [];
    const nSeg = near ? 10 : 6;
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      const wx = ax + Math.cos(a) * archR;
      const wz = Math.max(gc, wheelR + Math.sin(a) * archR);
      wellRows.push([
        [wx, yOut, wz],
        [wx, yIn, wz],
      ]);
      if (sil.archLipThickness > 0 && near) {
        const nx = Math.cos(a), nz = Math.sin(a);
        const rLip = archR + sil.archLipThickness;
        lipRows.push([
          [wx, yOut + 0.008, wz],
          [ax + nx * rLip, yOut + 0.014, Math.max(gc, wheelR + nz * rLip)],
        ]);
      }
    }
    B.add(makeGrid(wellRows, () => [0, 0, -1]), cfg.darkHex, true);
    // Flat dark backing disc closing wheel well toward cabin center
    const discV: V3[] = [[ax, yIn, wheelR]];
    const discF: Tri3[] = [];
    for (let k = 0; k <= nSeg; k++) {
      const a = lerp(maxTheta, Math.PI - maxTheta, k / nSeg);
      discV.push([ax + Math.cos(a) * archR, yIn, Math.max(gc, wheelR + Math.sin(a) * archR)]);
      if (k > 0) discF.push([0, k, k + 1]);
    }
    B.add({ V: discV, F: discF, N: discV.map((): V3 => [0, 1, 0]) }, cfg.darkHex, true);
    if (lipRows.length >= 2) {
      B.add(makeGrid(lipRows, () => [0, 1, 0]), cfg.trimHex, true);
    }
  }

  // ----- CONTINUOUS WATERTIGHT GREENHOUSE (shared beltline edge -> pillars -> flush curved glass -> solid roof!) -----
  const uGStart = sil.uRearGlassBase;
  const uGEnd = wsBaseU;
  const gStationSet = new Set<number>([
    uGStart,
    lerp(uGStart, sil.uRoofRear, 0.5),
    sil.uRoofRear,
    lerp(sil.uRoofRear, sil.uRoofFront, 0.25),
    lerp(sil.uRoofRear, sil.uRoofFront, 0.5),
    lerp(sil.uRoofRear, sil.uRoofFront, 0.75),
    sil.uRoofFront,
    lerp(sil.uRoofFront, uGEnd, 0.5),
    uGEnd,
    // Crisp exact pillar edges on the side DLO!
    Math.max(uGStart + 0.02, sil.uRoofRear - 0.015),
    Math.min(uGEnd - 0.02, sil.uBPillar - 0.012),
    Math.min(uGEnd - 0.02, sil.uBPillar + 0.012),
    Math.min(uGEnd - 0.02, sil.uRoofFront + 0.022),
  ]);
  if (sil.uCPillar !== null) {
    gStationSet.add(clamp(sil.uCPillar - 0.012, uGStart + 0.03, uGEnd - 0.03));
    gStationSet.add(clamp(sil.uCPillar + 0.012, uGStart + 0.03, uGEnd - 0.03));
  }
  const gUs = Array.from(gStationSet).sort((a, b) => a - b).filter((u, i, arr) => i === 0 || u - arr[i - 1] > 0.003);

  const ghRows: V3[][] = [];
  for (const u of gUs) {
    const x = xMin + u * L;
    const zBelt = evalZBelt(u);
    const zRoof = evalZRoof(u);
    const pw = evalPlanHalfWidth(u, hw, sil);
    const yBelt = pw * 0.915; // Exact match with lower body top seam!
    const roofFrac = sil.roofWidthFrac + (1 - sil.roofWidthFrac) * sm(0.0, 0.25, Math.abs((zRoof - zBelt) / (H - zBelt + 1e-4) - 1));
    const yRoof = pw * clamp(roofFrac, 0.60, 0.88);
    // Keep thin tumblehome curvature consistent across entire greenhouse
    const zSpan = Math.max(0.02, zRoof - zBelt);
    ghRows.push([
      [x, yBelt, zBelt],                                                 // 0: beltline sill (matches body!)
      [x, lerp(yBelt, yRoof, 0.14), zBelt + zSpan * 0.07],               // 1: lower glazing molding
      [x, lerp(yBelt, yRoof, 0.56), zBelt + zSpan * 0.54],               // 2: mid glass tumblehome
      [x, lerp(yBelt, yRoof, 0.95), zRoof - Math.min(0.036, zSpan * 0.10)], // 3: glass upper outer edge
      [x, yRoof * 0.87, zRoof + sil.roofCrown * 0.22],                   // 4: narrow A-pillar / cant rail inner edge
      [x, yRoof * 0.44, zRoof + sil.roofCrown * 0.82],                   // 5: roof / windshield mid
      [x, 0, zRoof + sil.roofCrown],                                     // 6: centerline crown
    ]);
  }
  // Smooth normals computed across the ENTIRE closed greenhouse surface (seamless reflections!)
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
    const isThickRearCorner = isSideSpan && sil.thickCPillar && uMid < sil.uRoofRear + 0.015;

    for (let j = 0; j < gCols - 1; j++) {
      const a = i * gCols + j, b = (i + 1) * gCols + j, c = (i + 1) * gCols + j + 1, d = i * gCols + j + 1;
      const t1: Tri3 = ghNormGrid.flipped ? [a, c, b] : [a, b, c];
      const t2: Tri3 = ghNormGrid.flipped ? [a, d, c] : [a, c, d];
      if (isFrontSlope) {
        // Sloped windshield zone: j=0 = lower belt trim, j=1..2 = side front corner glass (under A-pillar!),
        // j=3 = crisp narrow painted A-pillar, j=4..5 = wide curved front windshield glass!
        if (j === 0) {
          pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2);
        } else if (j === 3) {
          pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2);
        } else {
          gTris.push(t1, t2);
        }
      } else if (isRearSlope) {
        // Sloped rear hatch / backlight zone: crisp painted C/D-pillar framing rear glass edge-to-edge!
        if (j === 0) {
          pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2);
        } else if (j >= 4) {
          gTris.push(t1, t2);
        } else if (j === 3) {
          pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2);
        } else {
          // Painted metal C-pillar / D-pillar wraps cleanly down to the beltline shoulder!
          pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2);
        }
      } else {
        // Flat/arched center roof span: j>=3 = solid painted roof & cant rail, j=0 = lower belt molding,
        // j=1..2 = side daylight opening glass split by flush B-pillar and optional C-pillar!
        if (j >= 3) {
          pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2);
        } else if (j === 0) {
          pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2);
        } else if (isBPillar || isCPillar) {
          pushTri(bBuckets, cfg.trimHex, t1); pushTri(bBuckets, cfg.trimHex, t2);
        } else if (isThickRearCorner) {
          pushTri(bBuckets, solidRoofHex, t1); pushTri(bBuckets, solidRoofHex, t2);
        } else {
          gTris.push(t1, t2);
        }
      }
    }
  }
  for (const [hex, F] of bBuckets) B.add({ V: ghNormGrid.V, F, N: ghNormGrid.N }, hex, true);
  if (gTris.length) {
    // Slightly inset glass vertices along inward surface normal (6 mm) for crisp recessed pillar reveal!
    const gV: V3[] = ghNormGrid.V.map((v, k) => [
      v[0] - ghNormGrid.N[k][0] * 0.006,
      v[1] - ghNormGrid.N[k][1] * 0.006,
      v[2] - ghNormGrid.N[k][2] * 0.006,
    ]);
    G.add({ V: gV, F: gTris, N: ghNormGrid.N }, cfg.glassHex, true);
  }

  // ----- ROOF DETAILS, SPOILERS, RAILS, POLICE BAR -----
  const zRoofPeak = evalZRoof((sil.uRoofFront + sil.uRoofRear) * 0.5) + sil.roofCrown;
  const xRoofF = xMin + sil.uRoofFront * L;
  const xRoofR = xMin + sil.uRoofRear * L;
  if (sil.hasRearRoofSpoiler && near) {
    const sw = evalPlanHalfWidth(sil.uRoofRear, hw, sil) * sil.roofWidthFrac * 1.88;
    const spZ = evalZRoof(sil.uRoofRear) + sil.roofCrown * 0.6;
    const spRows: V3[][] = [
      [[xRoofR + 0.06, 0, spZ], [xRoofR - 0.14, 0, spZ + 0.015]],
      [[xRoofR + 0.05, sw * 0.48, spZ - 0.01], [xRoofR - 0.13, sw * 0.46, spZ + 0.005]],
    ];
    B.add(makeGrid(spRows, () => [0, 0, 1]), solidRoofHex, true);
  }
  if (sil.hasDeckLip && near) {
    const uLip = Math.max(0.03, sil.uRearGlassBase * 0.45);
    const xLip = xMin + uLip * L;
    const zLip = evalZBelt(uLip) + sil.hoodCrown * 0.5;
    const lw = evalPlanHalfWidth(uLip, hw, sil) * 0.72;
    const lRows: V3[][] = [
      [[xLip + 0.04, 0, zLip], [xLip - 0.08, 0, zLip + 0.03]],
      [[xLip + 0.04, lw, zLip - 0.01], [xLip - 0.06, lw * 0.96, zLip + 0.02]],
    ];
    B.add(makeGrid(lRows, () => [0, 0, 1]), cfg.trimHex, true);
  }
  if (sil.hasRoofRails && near) {
    const railX0 = xRoofR + 0.16, railX1 = xRoofF - 0.18;
    const railY = hw * sil.roofWidthFrac * 0.80;
    const pts: V3[] = [];
    const ns: V3[] = [];
    for (let k = 0; k <= 5; k++) {
      const x = lerp(railX0, railX1, k / 5);
      const u = (x - xMin) / L;
      pts.push([x, railY, evalZRoof(u) + sil.roofCrown * 0.65 + 0.03]);
      ns.push([0, 0, 1]);
    }
    addHairlineSeam(B, pts, ns, 0.018, 0.0, cfg.chromeHex, true);
  }
  if (kind === 'police') {
    // Sleek low-profile LED lightbar + compact tubular steel pushbar
    const xBar = lerp(xRoofR, xRoofF, 0.62);
    const zBar = evalZRoof((xBar - xMin) / L) + sil.roofCrown + 0.04;
    const mkBar = (y0: number, y1: number, hex: number) => {
      const r: V3[][] = [
        [[xBar - 0.09, y0, zBar + 0.04], [xBar + 0.09, y0, zBar + 0.04]],
        [[xBar - 0.09, y1, zBar + 0.03], [xBar + 0.09, y1, zBar + 0.03]],
      ];
      B.add(makeGrid(r, () => [0, 0, 1]), hex);
    };
    mkBar(0.04, hw * 0.44, cfg.redHex);
    mkBar(-hw * 0.44, -0.04, cfg.blueHex);
    mkBar(-0.04, 0.04, cfg.trimHex);
    cfg.emergency.push([hw * 0.25, zBar + 0.05, xBar, false], [-hw * 0.25, zBar + 0.05, xBar, true]);
    // Pushbar uprights flush on nose
    const zNoseMid = lerp(gc + 0.14, evalZBelt(0.95), 0.55);
    for (const py of [-0.30, 0.30]) {
      const upPts: V3[] = [[xMax + 0.04, py, gc + 0.18], [xMax + 0.06, py, zNoseMid + 0.20]];
      addHairlineSeam(B, upPts, upPts.map(() => [1, 0, 0]), 0.025, 0.0, cfg.trimHex);
    }
    addHairlineSeam(B, [[xMax + 0.06, -0.32, zNoseMid + 0.10], [xMax + 0.06, 0.32, zNoseMid + 0.10]], [[1, 0, 0], [1, 0, 0]], 0.028, 0.0, cfg.trimHex);
  }

  // ----- HAIRLINE SURFACE-HUGGING PANEL SEAMS (never protruding black bars!) -----
  if (near) {
    const sampleSidePos = (u: number, hFrac: number): { p: V3; n: V3 } => {
      const x = xMin + u * L;
      const { z: zBot } = evalZBot(x);
      const zBelt = Math.max(zBot + 0.06, evalZBelt(u));
      const pw = evalPlanHalfWidth(u, hw, sil);
      const belly = 1.0 + (1 - sil.shoulderSharpness * 0.25) * 0.028;
      const yScale = hFrac < 0.24 ? lerp(0.935, 0.985, hFrac / 0.24)
        : hFrac < 0.62 ? lerp(0.985, belly, (hFrac - 0.24) / 0.38)
          : hFrac < 0.86 ? lerp(belly, 0.98, (hFrac - 0.62) / 0.24)
            : lerp(0.98, 0.915, (hFrac - 0.86) / 0.14);
      return { p: [x, pw * yScale, lerp(zBot, zBelt, hFrac)], n: [0, 1, 0.08] };
    };
    const seamU = (u: number, h0: number, h1: number) => {
      const pts: V3[] = [], ns: V3[] = [];
      for (let k = 0; k <= 5; k++) {
        const s = sampleSidePos(u, lerp(h0, h1, k / 5));
        pts.push(s.p); ns.push(s.n);
      }
      addHairlineSeam(B, pts, ns, 0.0045, 0.003, cfg.darkHex, true);
    };
    seamU(wsBaseU - 0.03, 0.18, 0.96);      // front door leading shutline
    seamU(sil.uBPillar, 0.18, 0.96);        // center B-pillar shutline
    if (sil.windowLayout !== 'coupe_2') seamU(sil.uCPillar ?? (sil.uRoofRear + 0.02), 0.22, 0.96);
    // Hood crease along fender crest
    const hPts: V3[] = [], hNs: V3[] = [];
    for (let k = 0; k <= 5; k++) {
      const u = lerp(wsBaseU, 0.955, k / 5);
      const pw = evalPlanHalfWidth(u, hw, sil);
      hPts.push([xMin + u * L, pw * 0.85, evalZBelt(u) + sil.hoodCrown * 0.22]);
      hNs.push([0, 0.15, 0.98]);
    }
    addHairlineSeam(B, hPts, hNs, 0.004, 0.003, cfg.darkHex, true);
    // Door handles + aerodynamic teardrop mirrors hugging A-pillar base!
    const mkHandle = (u: number) => {
      const s = sampleSidePos(u, 0.84);
      addHairlineSeam(B, [[s.p[0] - 0.07, s.p[1], s.p[2]], [s.p[0] + 0.07, s.p[1], s.p[2]]], [s.n, s.n], 0.015, 0.012, cfg.paintHex, true);
    };
    mkHandle(sil.uBPillar + 0.03);
    if (sil.windowLayout !== 'coupe_2') mkHandle((sil.uCPillar ?? sil.uRoofRear + 0.04) + 0.035);

    const mx = xMin + (wsBaseU - 0.04) * L;
    const mz = evalZBelt(wsBaseU - 0.04) + 0.07;
    const my = evalPlanHalfWidth(wsBaseU - 0.04, hw, sil) * 0.92;
    const mRows: V3[][] = [
      [[mx + 0.04, my, mz], [mx - 0.07, my, mz + 0.02]],
      [[mx + 0.02, my + 0.15, mz + 0.02], [mx - 0.08, my + 0.14, mz + 0.04]],
    ];
    B.add(makeGrid(mRows, () => [0, 0, 1]), cfg.paintHex, true);
    B.add(makeGrid(mRows, () => [0, 0, -1]), cfg.trimHex, true);
  }

  // ----- FLUSH CONTOURED GRILLE, LOWER INTAKE, HEADLAMPS, TAILLAMPS & LICENSE PLATE -----
  // Evaluate real hood/front-face height at `u = 0.955` (NOT the rounded tip `u = 1.0` where belt dips low!)
  const zHoodFace = evalZBelt(0.955);
  const noseMeta = lowerMeta[lowerMeta.length - 1];
  const noseMidMeta = lowerMeta[Math.max(0, lowerMeta.length - 3)];
  const noseInnerHW = Math.max(noseMeta.hw, noseMidMeta.hw * 0.78);
  const zNoseBot = gc + 0.12;
  const zNoseTop = Math.max(zNoseBot + 0.24, zHoodFace - 0.04);
  const noseFrontX = (y: number, z: number): number => {
    const fY = Math.min(1, Math.abs(y) / Math.max(0.18, noseInnerHW));
    // Smooth curve back along the hood/bumper plan taper toward the front fender corners!
    const zF = clamp((z - zNoseBot) / Math.max(0.18, zNoseTop - zNoseBot), 0, 1);
    const rakeBack = zF > 0.70 ? (zF - 0.70) * 0.36 : 0;
    return xMax + 0.042 - Math.pow(fY, 2.1) * 0.14 - rakeBack;
  };
  const gHalfW = hw * (sil.grilleStyle === 'sport_low' ? 0.50 : sil.grilleStyle === 'tall_suv' ? 0.56 : 0.44);
  const gH = Math.max(0.14, (zNoseTop - zNoseBot) * (sil.grilleStyle === 'tall_suv' ? 0.56 : sil.grilleStyle === 'slit_minivan' ? 0.26 : 0.40));
  const gZ = clamp(lerp(zNoseBot, zNoseTop, sil.grilleStyle === 'tall_suv' ? 0.62 : sil.grilleStyle === 'sport_low' ? 0.44 : 0.54), zNoseBot + gH * 0.5, zNoseTop - gH * 0.5);
  const gRows: V3[][] = [];
  for (const gz of [gZ - gH * 0.5, gZ, gZ + gH * 0.5]) {
    gRows.push([
      [noseFrontX(-gHalfW, gz), -gHalfW, gz],
      [noseFrontX(0, gz), 0, gz],
      [noseFrontX(gHalfW, gz), gHalfW, gz],
    ]);
  }
  B.add(makeGrid(gRows, () => [1, 0, 0]), cfg.darkHex);
  // Chrome grille slats & surround bar proudly visible over the dark mesh!
  const gBar = (z: number, wFrac: number, thick: number, hex: number) =>
    addHairlineSeam(
      B,
      [
        [noseFrontX(-gHalfW * wFrac, z) + 0.010, -gHalfW * wFrac, z],
        [noseFrontX(0, z) + 0.010, 0, z],
        [noseFrontX(gHalfW * wFrac, z) + 0.010, gHalfW * wFrac, z],
      ],
      [[1, 0, 0], [1, 0, 0], [1, 0, 0]],
      thick,
      0.005,
      hex,
    );
  gBar(gZ + gH * 0.44, 1.0, 0.016, cfg.chromeHex);
  gBar(gZ, 0.94, 0.010, cfg.chromeHex);
  if (sil.grilleStyle === 'tall_suv') gBar(gZ - gH * 0.30, 0.92, 0.010, cfg.chromeHex);
  // Lower bumper air intake vent
  gBar(zNoseBot + 0.07, 1.12, 0.040, cfg.darkHex);

  // Flush contoured headlamps seated high right below the hood crease wrapping around the corners!
  const hlZ = clamp(lerp(zNoseBot, zNoseTop, sil.grilleStyle === 'tall_suv' ? 0.80 : 0.78), zNoseBot + 0.16, zNoseTop - 0.02);
  const hlH = (sil.grilleStyle === 'tall_suv' ? 0.088 : 0.060) * lampScale;
  const uHlSide = 0.915;
  const pwHlSide = evalPlanHalfWidth(uHlSide, hw, sil);
  const hlPts: V3[] = [
    [noseFrontX(hw * 0.44, hlZ) + 0.016, hw * 0.44, hlZ],
    [noseFrontX(hw * 0.74, hlZ) + 0.020, hw * 0.74, hlZ + 0.012],
    [xMin + uHlSide * L, pwHlSide * 1.015, hlZ + 0.028],
  ];
  addHairlineSeam(B, hlPts, hlPts.map(() => [0.70, 0.71, 0.08]), hlH * 0.92, 0.012, cfg.darkHex, true);
  addHairlineSeam(B, hlPts, hlPts.map(() => [0.70, 0.71, 0.08]), hlH * 0.56, 0.018, cfg.ledHex, true);
  cfg.headLamps.push([hw * 0.68, hlZ, xMax + 0.02], [-hw * 0.68, hlZ, xMax + 0.02]);

  // Flush contoured taillamps wrapping the rear hatch / trunk deck corners cleanly!
  const tailMeta = lowerMeta[0];
  const tailMidMeta = lowerMeta[Math.min(2, lowerMeta.length - 1)];
  const tailInnerHW = Math.max(tailMeta.hw, tailMidMeta.hw * 0.82);
  const zTailTop = Math.max(gc + 0.30, evalZBelt(0.05) - 0.04);
  const zTailBot = gc + 0.18;
  const tailBackX = (y: number, _z: number): number => {
    const fY = Math.min(1, Math.abs(y) / Math.max(0.18, tailInnerHW));
    return xMin - 0.040 + Math.pow(fY, 2.2) * 0.11;
  };
  const tlZ = clamp(zTailTop - 0.08, zTailBot + 0.10, zTailTop - 0.03);
  const uTlSide = 0.070;
  const pwTlSide = evalPlanHalfWidth(uTlSide, hw, sil);
  if (sil.tailStyle === 'vertical_suv') {
    const vPts: V3[] = [
      [tailBackX(hw * 0.76, tlZ) - 0.012, hw * 0.76, zTailBot + 0.18],
      [tailBackX(hw * 0.78, tlZ) - 0.012, hw * 0.78, lerp(zTailBot, zTailTop, 0.62)],
      [tailBackX(hw * 0.76, tlZ) - 0.012, hw * 0.76, zTailTop + 0.06],
    ];
    addHairlineSeam(B, vPts, vPts.map(() => [-0.82, 0.57, 0]), 0.058 * lampScale, 0.016, cfg.darkHex, true);
    addHairlineSeam(B, vPts, vPts.map(() => [-0.82, 0.57, 0]), 0.038 * lampScale, 0.022, cfg.redHex, true);
  } else {
    const tPts: V3[] = [
      [tailBackX(sil.tailStyle === 'bar_wide' ? 0.0 : hw * 0.44, tlZ) - 0.014, sil.tailStyle === 'bar_wide' ? 0.0 : hw * 0.44, tlZ],
      [tailBackX(hw * 0.76, tlZ) - 0.012, hw * 0.76, tlZ],
      [xMin + uTlSide * L, pwTlSide * 1.015, tlZ + 0.014],
    ];
    addHairlineSeam(B, tPts, tPts.map(() => [-0.74, 0.67, 0]), 0.052 * lampScale, 0.014, cfg.darkHex, true);
    addHairlineSeam(B, tPts, tPts.map(() => [-0.74, 0.67, 0]), 0.034 * lampScale, 0.020, cfg.redHex, true);
  }
  // Subtle rear white license plate recess
  const lpZ = lerp(zTailBot, tlZ, 0.50);
  addHairlineSeam(B, [[tailBackX(-0.15, lpZ) - 0.014, -0.15, lpZ], [tailBackX(0.15, lpZ) - 0.014, 0.15, lpZ]], [[-1, 0, 0], [-1, 0, 0]], 0.072, 0.008, 0xd8dde4);
  cfg.tailLamps.push([hw * 0.68, tlZ, xMin - 0.02], [-hw * 0.68, tlZ, xMin - 0.02]);

  // Plain interior visible right through translucent glass (`near` LOD only)
  const xCabF = xMin + wsBaseU * L;
  const xCabR = xMin + sil.uRearGlassBase * L;
  const xFrontSeat = lerp(xCabF, xCabR, sil.windowLayout === 'minivan_3' ? 0.28 : 0.36);
  const hasRearRow = sil.windowLayout !== 'coupe_2';
  const xRearSeat = hasRearRow ? lerp(xCabF, xCabR, sil.windowLayout === 'minivan_3' ? 0.56 : 0.68) : null;
  const seatBaseZ = gc + (evalZBelt(0.50) - gc) * 0.50;
  if (near) {
    cfg.addPlainInterior(xCabF - 0.18, xFrontSeat, xRearSeat, seatBaseZ, hw * 0.76, zRoofPeak - 0.05);
  }

  // Record aligned seats, doors, and mirrors metadata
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
    const xC = xMin + (sil.uCPillar ?? sil.uRoofRear) * L;
    cfg.doors.push(
      { id: 'door_rl', side: 'left', hinge: [hw, beltMid - 0.2, xB], zSpan: [xC, xB], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'rear_l' },
      { id: 'door_rr', side: 'right', hinge: [-hw, beltMid - 0.2, xB], zSpan: [xC, xB], ySpan: [gc + 0.12, beltMid], alignedSeatId: 'rear_r' },
    );
  }
  if (sil.windowLayout === 'hatch_3' || sil.windowLayout === 'suv_3' || sil.windowLayout === 'minivan_3') {
    cfg.doors.push({ id: 'hatch', side: 'rear', hinge: [0, zRoofPeak - 0.08, xRoofR], zSpan: [xMin, xMin + 0.2], ySpan: [beltMid - 0.1, zRoofPeak], alignedSeatId: null });
  }
  cfg.mirrors.push(
    [hw * 0.92 + 0.15, evalZBelt(wsBaseU - 0.04) + 0.09, xMin + (wsBaseU - 0.04) * L],
    [-(hw * 0.92 + 0.15), evalZBelt(wsBaseU - 0.04) + 0.09, xMin + (wsBaseU - 0.04) * L],
  );

  // Return axles computed from exact silhouette overhangs so wheels sit DEAD CENTER in arches!
  void uAxF; void uAxR;
  return { axF, axR, uRearGlassBase: sil.uRearGlassBase, uWindshieldBase: wsBaseU };
}
