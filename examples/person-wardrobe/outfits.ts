/**
 * Drafts all three Job 204 A outfits from flat 2D pattern panels, seam graphs,
 * and pattern-space trimmings (pockets, yokes, flies, cuffs, collars, lapels,
 * button bands, topstitching, buttons, rivets).
 *
 * Every outfit is derived dynamically from `bodyModel.ts` measurements so her
 * exact proportions stay unchanged across all outfits and tiers.
 *
 * Pure TypeScript (zero Three.js / DOM imports).
 */
import {
  ARM_LENGTH,
  COL_ARM_L,
  COL_ARM_R,
  COL_LEG_L,
  COL_LEG_R,
  COL_TORSO,
  CROTCH_Y,
  HIP_Y,
  WAIST_Y,
  armCenter,
  armRadius,
  clamp,
  ellipseArcAngle,
  ellipseGirth,
  legSection,
  lerp,
  smoothstep,
  torsoSection,
  torsoSurfacePoint,
  type Vec3,
} from './bodyModel';
import {
  buildGarmentMesh,
  flipPolyX,
  roundedRect,
  smoothPoly,
  type GarmentMesh,
  type PatternPanel,
  type SeamLink,
  type TrimLine,
  type TrimStud,
} from './patternMesh';

export type OutfitId = 'denim-jacket' | 'knit-cardigan' | 'wool-coat';

export interface OutfitSpec {
  readonly id: OutfitId;
  readonly label: string;
  readonly hasBareLegs: boolean;
  readonly garments: Array<{
    mesh: GarmentMesh;
    seamPairs: Uint32Array;
    settleSteps: number;
    tether: number;
    shellPad?: number;
  }>;
  readonly allPanels: readonly PatternPanel[];
  readonly trimLines: readonly TrimLine[];
  readonly studs: readonly TrimStud[];
  /** Coarse colors for 15 m / 40 m distant LOD meshes. */
  readonly lodPalette: {
    readonly upper: readonly [number, number, number];
    readonly inner: readonly [number, number, number];
    readonly lower: readonly [number, number, number];
    readonly legsAreBare: boolean;
    readonly coatHemY?: number;
    readonly skirtHemY?: number;
  };
}

/** Fabric IDs matching `fabricShader.ts`. */
export const FAB = {
  jersey: 0,
  denim: 1,
  twill: 2,
  knit: 3,
  coating: 4,
} as const;

/** Wrap `(x, y)` around torso surface at height `yM` using equal arc-length ellipse mapping. */
function wrapTorsoPanel(
  yTop: number,
  yBot: number,
  easeM: number,
  front: 1 | -1,
  halfSpanU: number,
  shoulderDrop = 0,
  flareBot = 0,
  splitGapM = 0,
  centerShiftX = 0,
): (xCm: number, yCm: number, u: number, v: number) => Vec3 {
  return (_xCm, _yCm, u, v) => {
    const y = lerp(yBot, yTop, v);
    const s = torsoSection(y);
    const flare = (1 - v) * (1 - v) * flareBot;
    const ease = easeM + flare;
    const hw = s.hw + ease;
    const hd = s.hd + ease;
    // Map u ∈ [0, 1] either across full half (-halfSpan..+halfSpan) or split front (gap..halfSpan / -halfSpan..-gap).
    let angleFrac: number;
    if (splitGapM > 0) {
      const gapFrac = clamp(splitGapM / Math.max(0.05, ellipseGirth(hw, hd) * 0.25), 0, 0.35);
      angleFrac = centerShiftX >= 0 ? lerp(gapFrac, halfSpanU, u) : lerp(-halfSpanU, -gapFrac, u);
    } else {
      angleFrac = lerp(-halfSpanU, halfSpanU, u);
    }
    const theta = ellipseArcAngle(hw, hd, angleFrac);
    const p = torsoSurfacePoint(y, theta, front, ease);
    // Natural trapezius drop near shoulders.
    const drop = shoulderDrop * smoothstep(0.68, 1.0, Math.abs(angleFrac)) * smoothstep(0.76, 1.0, v);
    p[1] -= drop;
    return p;
  };
}

/** Wrap a sleeve panel around `armCenter(s, side)` following the real round of the shoulder bone (no costume puff!). */
function wrapSleevePanel(
  side: 1 | -1,
  sStart: number,
  sEnd: number,
  easeTop: number,
  easeBot: number,
  extraFlare = 0,
  isCap = false,
  capApexY = 1.358,
  naturalFit = false,
): (xCm: number, yCm: number, u: number, v: number) => Vec3 {
  return (_xCm, _yCm, u, v) => {
    const s = lerp(sEnd, sStart, v);
    const c = armCenter(Math.max(0, s), side);
    const r = armRadius(Math.max(0, s));
    const ease = lerp(easeBot, easeTop, v) + (1 - v) * extraFlare;
    const phi = u * Math.PI * 2;
    const outX = -side * Math.cos(phi);
    const outZ = Math.sin(phi);
    if (naturalFit) {
      // Real set-in sleeve: zero puff, zero shelf, zero gap!
      // At s=0 (shoulder bone), armCenter is (0.164, 1.345, -0.01).
      // Above v=0.80, the sleeve ring smoothly rounds into the jacket's sewn shoulder cap
      // (x = 0.125..0.186, y = 1.374..1.344) matching the torso shoulder edge flush!
      const capT = isCap ? smoothstep(0.72, 1.0, v) : 0;
      const tIn = 0.5 * (1 - outX * side); // 1 = inner toward neck, 0 = outer deltoid
      const rx = r.rx + ease;
      const rz = r.rz + ease;
      const baseX = c[0] + outX * rx;
      // Outer arm flows smoothly around the rounded deltoid ball: zero corner, zero shelf!
      const capX = side * lerp(0.178, 0.122, tIn);
      const x = lerp(baseX, capX, capT * capT * lerp(0.55, 0.94, tIn));
      const domeY = lerp(1.334, 1.374, tIn);
      const y = lerp(c[1], domeY, capT * lerp(0.72, 0.96, tIn));
      const z = c[2] + outZ * rz * (1 - capT * capT * 0.22);
      return [x, y, z];
    }
    const capT = isCap ? smoothstep(0.76, 1.0, v) : 0;
    const rx = (r.rx + ease) * (1 - capT * 0.28);
    const rz = (r.rz + ease) * (1 - capT * 0.18);
    const archX = lerp(c[0] + outX * rx, side * 0.114 + outX * rx * 0.45, capT * capT);
    const archY = lerp(c[1], capApexY, capT * 0.85) - capT * Math.max(0, outX * side) * 0.010;
    const archZ = c[2] + outZ * rz;
    return [archX, archY, archZ];
  };
}

function makeTorsoFlat(halfGirthCm: number, botHalfCm: number, heightCm: number, splitGapCm = 0, sideDir = 0) {
  return (u: number, v: number): [number, number] => {
    const w = lerp(botHalfCm, halfGirthCm, v);
    const y = -heightCm * (1 - v);
    if (splitGapCm > 0) {
      const x = sideDir >= 0 ? lerp(splitGapCm, w, u) : lerp(-w, -splitGapCm, u);
      return [x, y];
    }
    return [lerp(-w, w, u), y];
  };
}

/** Shared helper for sleeves (`left` & `right`) on any shirt/jacket/cardigan/coat. */
function addSleeves(
  panels: PatternPanel[],
  seams: SeamLink[],
  garment: string,
  layer: 0 | 1,
  fabricId: number,
  colorRgb: readonly [number, number, number],
  altRgb: readonly [number, number, number],
  opts: {
    sStart: number;
    sEnd: number;
    easeTop: number;
    easeBot: number;
    cols: number;
    rows: number;
    hasCuff?: boolean;
    cuffLenM?: number;
    cuffColor?: readonly [number, number, number];
    cuffTag?: number;
    patternType?: number;
    cuffRows?: number;
    extraFlare?: number;
    naturalFit?: boolean;
    cuffEase?: number;
    noPinBelowTop?: boolean;
  },
) {
  const sleeveLenM = opts.sEnd - opts.sStart;
  const girthTopCm = ellipseGirth(armRadius(opts.sStart).rx + opts.easeTop, armRadius(opts.sStart).rz + opts.easeTop) * 100;
  const girthBotCm = ellipseGirth(armRadius(opts.sEnd).rx + opts.easeBot, armRadius(opts.sEnd).rz + opts.easeBot) * 100;
  const cuffM = opts.hasCuff ? opts.cuffLenM ?? 0.05 : 0;

  for (const side of [1, -1] as const) {
    const tag = side === 1 ? 'L' : 'R';
    const pid = `${garment}_sleeve${tag}`;
    const colMask = side === 1 ? COL_ARM_L : COL_ARM_R;
    const hint = side === 1 ? 'armL' : 'armR';
    const place = wrapSleevePanel(
      side,
      opts.sStart,
      opts.sEnd - cuffM,
      opts.easeTop,
      opts.easeBot,
      opts.extraFlare ?? 0,
      true,
      layer === 1 ? 1.378 : 1.348,
      opts.naturalFit ?? false,
    );

    panels.push({
      id: pid,
      garment,
      layer,
      fabricId,
      partTag: 0,
      colorRgb,
      altRgb,
      patternType: opts.patternType ?? 0,
      colMask,
      hint,
      flipWinding: side < 0,
      pin: (_x, _y, _u, v) =>
        opts.noPinBelowTop
          ? (v > 0.94 ? 1 : v > 0.86 ? smoothstep(0.86, 0.94, v) : 0.14) // soft drape keeps natural arm tube!
          : (v > 0.84 ? 1 : v > 0.68 ? smoothstep(0.68, 0.84, v) : 0),
      limbAxis: (_u, v) => armCenter(lerp(opts.sEnd - cuffM, opts.sStart, v), side),
      place,
      grid: {
        cols: opts.cols,
        rows: opts.rows,
        hemEdges: opts.hasCuff ? [] : ['bottom'],
        flat: (u, v) => {
          const g = lerp(girthBotCm, girthTopCm, v);
          return [(u - 0.5) * g, -sleeveLenM * 100 * (1 - v)];
        },
      },
    });
    seams.push({ a: pid, edgeA: 'left', b: pid, edgeB: 'right', weld: true });

    if (opts.hasCuff) {
      const cid = `${garment}_cuff${tag}`;
      const rC = armRadius(opts.sEnd);
      const cuffEase = opts.cuffEase ?? opts.easeBot * 0.65;
      const gCuffCm = ellipseGirth(rC.rx + cuffEase, rC.rz + cuffEase) * 100;
      panels.push({
        id: cid,
        garment,
        layer,
        fabricId,
        partTag: opts.cuffTag ?? 1,
        colorRgb: opts.cuffColor ?? colorRgb,
        altRgb,
        patternType: 0,
        colMask,
        hint,
        flipWinding: side < 0,
        pin: (_x, _y, _u, v) => (opts.naturalFit ? (v > 0.7 ? 0.85 : 0.75) : (v > 0.85 ? 0.65 : 0.35)),
        limbAxis: (_u, v) => armCenter(lerp(opts.sEnd, opts.sEnd - cuffM, v), side),
        place: wrapSleevePanel(side, opts.sEnd - cuffM, opts.sEnd, opts.easeBot * 0.94, cuffEase, 0, false, 1.358, opts.naturalFit ?? false),
        grid: {
          cols: opts.cols,
          rows: opts.cuffRows ?? 3,
          hemEdges: ['bottom'],
          flat: (u, v) => [(u - 0.5) * gCuffCm, -cuffM * 100 * (1 - v)],
        },
      });
      seams.push(
        { a: pid, edgeA: 'bottom', b: cid, edgeB: 'top', weld: true },
        { a: cid, edgeA: 'left', b: cid, edgeB: 'right', weld: true },
      );
    }
  }
}

/** Trousers / 5-pocket jeans builder shared by Outfit 1 (charcoal twill) & Outfit 3 (indigo jeans). */
function buildTrousers(
  garment: string,
  high: boolean,
  variant: 'chinos' | 'jeans',
): {
  panels: PatternPanel[];
  seams: SeamLink[];
  trimLines: TrimLine[];
  studs: TrimStud[];
} {
  const isJeans = variant === 'jeans';
  const fabricId = isJeans ? FAB.denim : FAB.twill;
  const col: readonly [number, number, number] = isJeans
    ? [0.19, 0.29, 0.46] // true deep indigo denim
    : [0.28, 0.31, 0.36]; // tailored slate charcoal cotton twill
  const alt: readonly [number, number, number] = isJeans
    ? [0.46, 0.56, 0.70] // light washed cotton weft / thigh fade
    : [0.36, 0.39, 0.44];

  const panels: PatternPanel[] = [];
  const seams: SeamLink[] = [];
  const trimLines: TrimLine[] = [];
  const studs: TrimStud[] = [];

  const yWaist = 1.015;
  const yBandTop = 1.052;
  const yHem = 0.094;
  const riseY = 0.790;
  const easePelvis = isJeans ? 0.008 : 0.011;
  const easeLeg = isJeans ? 0.012 : 0.016;
  const legHemExtra = isJeans ? 0.026 : 0.028;

  const legCols = high ? 20 : 12;
  const legRows = high ? 32 : 16;
  const pelvisRows = high ? 12 : 7;
  const bandCols = high ? 20 : 12;
  const bandRows = high ? 3 : 2;
  const riseFrac = (riseY - yHem) / (yWaist - yHem);

  const waistSec = torsoSection(yWaist);
  const halfWaistCm = ellipseGirth(waistSec.hw + easePelvis, waistSec.hd + easePelvis) * 50;

  // One seamless leg panel per (side, front/back), split cleanly at crotch into pelvis + leg tube.
  const placeLeg = (side: 1 | -1, front: 1 | -1) => (_xCm: number, _yCm: number, u: number, v: number): Vec3 => {
    const y = lerp(yHem, yWaist, v);
    const inPelvis = smoothstep(riseY - 0.02, riseY + 0.06, y);
    // Leg ellipse around leg centerline.
    const ls = legSection(Math.max(0.095, y));
    const hemTaper = 1 - smoothstep(0.095, 0.45, y);
    const lhw = ls.hw + lerp(easeLeg, legHemExtra, hemTaper);
    const lhd = ls.hd + lerp(easeLeg, legHemExtra, hemTaper);
    const thetaL = ellipseArcAngle(lhw, lhd, u * 2 - 1);
    const lx = side * (ls.xc + lhw * Math.sin(thetaL));
    const lz = ls.zc + 0.006 * hemTaper + front * lhd * Math.cos(thetaL);

    // Pelvis half-ellipse joining across center front/back (u=0 = centerline, u=1 = outseam).
    const ts = torsoSection(y);
    const phw = ts.hw + easePelvis;
    const phd = ts.hd + easePelvis;
    const thetaP = ellipseArcAngle(phw, phd, u);
    const pP = torsoSurfacePoint(y, thetaP, front, easePelvis);
    const px = side * Math.abs(pP[0]);
    const pz = pP[2];

    return [lerp(lx, px, inPelvis), y, lerp(lz, pz, inPelvis)];
  };

  for (const side of [1, -1] as const) {
    const sTag = side === 1 ? 'L' : 'R';
    const colMask = side === 1 ? COL_LEG_L | COL_TORSO : COL_LEG_R | COL_TORSO;
    const hint = side === 1 ? 'legL' : 'legR';
    for (const front of [1, -1] as const) {
      const fTag = front === 1 ? 'front' : 'back';
      const pid = `${garment}_${fTag}${sTag}`;
      const halfGirthTop = halfWaistCm * 0.5;
      panels.push({
        id: pid,
        garment,
        layer: 0,
        fabricId,
        partTag: 0,
        colorRgb: col,
        altRgb: alt,
        patternType: isJeans ? 1 : 0,
        colMask,
        hint,
        flipWinding: side * front < 0,
        pin: (_x, _y, _u, v) => (v > 0.94 ? 1 : v < 0.04 ? 1 : 0),
        limbAxis: (_u, v) => {
          const y = lerp(yHem, yWaist, v);
          if (y > riseY + 0.03) return null;
          const ls = legSection(y);
          return [side * ls.xc, y, ls.zc];
        },
        place: placeLeg(side, front),
        grid: {
          cols: legCols,
          rows: legRows + pelvisRows,
          hemEdges: ['bottom'],
          waistEdges: ['top'],
          flat: (u, v) => {
            const y = lerp(yHem, yWaist, v);
            const yCm = (y - yWaist) * 100;
            const w = lerp(19.5, halfGirthTop, smoothstep(0.0, 1.0, v));
            return [side * u * w, yCm];
          },
        },
      });
    }
    seams.push(
      { a: `${garment}_front${sTag}`, edgeA: 'right', b: `${garment}_back${sTag}`, edgeB: 'right', weld: true },
      // Below the crotch fork, left edge is the inseam meeting the back of the same leg.
      { a: `${garment}_front${sTag}`, edgeA: 'left', b: `${garment}_back${sTag}`, edgeB: 'left', range: [0, riseFrac - 0.03], weld: true },
    );
  }
  // Above the crotch fork, left edge is center-front / center-back meeting the opposite side!
  seams.push(
    { a: `${garment}_frontL`, edgeA: 'left', b: `${garment}_frontR`, edgeB: 'left', range: [riseFrac + 0.03, 1], weld: true },
    { a: `${garment}_backL`, edgeA: 'left', b: `${garment}_backR`, edgeB: 'left', range: [riseFrac + 0.03, 1], weld: true },
  );

  // Waistband front & back strips.
  for (const front of [1, -1] as const) {
    const fTag = front === 1 ? 'F' : 'B';
    const bid = `${garment}_band${fTag}`;
    panels.push({
      id: bid,
      garment,
      layer: 0,
      fabricId,
      partTag: 2,
      colorRgb: col,
      altRgb: alt,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      flipWinding: front < 0,
      pin: () => 1,
      place: (_x, _y, u, v) => {
        const y = lerp(yWaist, yBandTop, v);
        const s = torsoSection(y);
        const hw = s.hw + easePelvis + 0.002;
        const hd = s.hd + easePelvis + 0.002;
        const theta = ellipseArcAngle(hw, hd, u * 2 - 1);
        return torsoSurfacePoint(y, theta, front, easePelvis + 0.002);
      },
      grid: {
        cols: bandCols,
        rows: bandRows,
        hemEdges: ['top'],
        waistEdges: ['bottom'],
        flat: (u, v) => [(u - 0.5) * halfWaistCm * 2, v * (yBandTop - yWaist) * 100],
      },
    });
    seams.push(
      { a: bid, edgeA: 'left', b: `${garment}_band${front === 1 ? 'B' : 'F'}`, edgeB: 'left', weld: true },
      { a: bid, edgeA: 'right', b: `${garment}_band${front === 1 ? 'B' : 'F'}`, edgeB: 'right', weld: true },
    );
  }

  // ---- Trimmings: fly, pockets, yoke, belt loops, rivets, button ----
  const flyPts = smoothPoly([[3.4, -0.5], [3.4, -10.5], [2.9, -13.2], [1.8, -14.8], [0.0, -15.6]]);
  trimLines.push({ panel: `${garment}_frontL`, kind: 'stitch', points: flyPts });
  if (isJeans) {
    trimLines.push({ panel: `${garment}_frontL`, kind: 'stitch', points: flyPts.map(([x, y]) => [x - 0.55, y]) });
  }
  const brass = isJeans ? ([0.72, 0.52, 0.25] as const) : ([0.16, 0.16, 0.18] as const);
  studs.push({
    panel: `${garment}_bandF`,
    kind: isJeans ? 'metal' : 'button',
    xCm: 0.4,
    yCm: 1.85,
    radiusCm: 0.85,
    rgb: brass,
    metal: isJeans ? 0.9 : 0.05,
    rough: isJeans ? 0.34 : 0.45,
  });

  // Belt loops on front & back waistbands.
  for (const x of [-10, 10]) {
    trimLines.push({
      panel: `${garment}_bandF`,
      kind: 'patch',
      points: [[x - 0.55, 0.2], [x + 0.55, 0.2], [x + 0.55, 3.5], [x - 0.55, 3.5]],
    });
  }
  for (const x of [-12, 0, 12]) {
    trimLines.push({
      panel: `${garment}_bandB`,
      kind: 'patch',
      points: [[x - 0.55, 0.2], [x + 0.55, 0.2], [x + 0.55, 3.5], [x - 0.55, 3.5]],
    });
  }

  for (const side of [1, -1] as const) {
    const sTag = side === 1 ? 'L' : 'R';
    const sx = (pts: [number, number][]) => (side === 1 ? pts : flipPolyX(pts));
    if (isJeans) {
      // Classic curved front scoop pocket + double topstitch + copper rivets.
      const scoop = smoothPoly([[9.5, -0.3], [10.0, -3.2], [11.8, -5.8], [15.0, -7.2], [18.5, -7.7]]);
      trimLines.push(
        { panel: `${garment}_front${sTag}`, kind: 'slit', points: sx(scoop) },
        { panel: `${garment}_front${sTag}`, kind: 'stitch', points: sx(scoop.map(([x, y]) => [x + 0.3, y - 0.35])) },
        { panel: `${garment}_front${sTag}`, kind: 'stitch', points: sx(scoop.map(([x, y]) => [x + 0.8, y - 0.9])) },
      );
      studs.push(
        { panel: `${garment}_front${sTag}`, kind: 'rivet', xCm: side * 9.0, yCm: -0.9, radiusCm: 0.42, rgb: [0.76, 0.48, 0.28], metal: 0.92, rough: 0.3 },
        { panel: `${garment}_front${sTag}`, kind: 'rivet', xCm: side * 17.2, yCm: -8.3, radiusCm: 0.42, rgb: [0.76, 0.48, 0.28], metal: 0.92, rough: 0.3 },
      );
      // Back yoke V-seam + pointed patch pocket + arcuate stitching.
      trimLines.push({
        panel: `${garment}_back${sTag}`,
        kind: 'seam',
        points: sx([[0.0, -6.4], [9.5, -4.4], [19.5, -3.2]]),
      });
      const pm = 10.0;
      const pt = -7.8;
      trimLines.push(
        {
          panel: `${garment}_back${sTag}`,
          kind: 'patch',
          points: sx([[pm - 5.4, pt], [pm - 4.9, pt - 9.4], [pm, pt - 11.4], [pm + 4.9, pt - 9.4], [pm + 5.4, pt]]),
        },
        { panel: `${garment}_back${sTag}`, kind: 'stitch', points: sx([[pm - 5.1, pt - 1.1], [pm + 5.1, pt - 1.1]]) },
        {
          panel: `${garment}_back${sTag}`,
          kind: 'stitch',
          points: sx(smoothPoly([[pm - 4.9, pt - 3.9], [pm - 2.4, pt - 4.8], [pm, pt - 6.3], [pm + 2.4, pt - 4.8], [pm + 4.9, pt - 3.9]])),
        },
      );
    } else {
      // Tailored trouser slanted pockets + back welt pockets + horn buttons.
      trimLines.push(
        { panel: `${garment}_front${sTag}`, kind: 'slit', points: sx([[12.2, -0.3], [18.5, -13.0]]) },
        { panel: `${garment}_front${sTag}`, kind: 'stitch', points: sx([[11.5, -0.3], [17.8, -13.2]]) },
        { panel: `${garment}_back${sTag}`, kind: 'patch', points: sx([[5.2, -7.2], [14.8, -7.2], [14.8, -8.3], [5.2, -8.3]]) },
        { panel: `${garment}_back${sTag}`, kind: 'slit', points: sx([[5.3, -7.75], [14.7, -7.75]]) },
      );
      studs.push({
        panel: `${garment}_back${sTag}`,
        kind: 'button',
        xCm: side * 10.0,
        yCm: -9.6,
        radiusCm: 0.55,
        rgb: [0.16, 0.14, 0.13],
        metal: 0.05,
        rough: 0.42,
      });
    }
  }

  return { panels, seams, trimLines, studs };
}

/** Shared fitted inner top (Breton striped tee / plain cotton top / crew sweater). */
function buildInnerTop(
  garment: string,
  high: boolean,
  opts: {
    fabricId: number;
    colorRgb: readonly [number, number, number];
    altRgb: readonly [number, number, number];
    patternType: number;
    yHem: number;
    yTop?: number;
    longSleeve: boolean;
    easeM: number;
    ribColor?: readonly [number, number, number];
    naturalFit?: boolean;
    shortSleeveEnd?: number;
    noSleeves?: boolean;
  },
): { panels: PatternPanel[]; seams: SeamLink[]; trimLines: TrimLine[] } {
  const panels: PatternPanel[] = [];
  const seams: SeamLink[] = [];
  const trimLines: TrimLine[] = [];

  const yTop = opts.yTop ?? 1.388;
  const cols = high ? 24 : 13;
  const rows = high ? 24 : 12;
  const waistSec = torsoSection(WAIST_Y);
  const chestSec = torsoSection(1.29);
  const halfChestCm = ellipseGirth(chestSec.hw + opts.easeM, chestSec.hd + opts.easeM) * 25;
  const halfWaistCm = ellipseGirth(waistSec.hw + opts.easeM, waistSec.hd + opts.easeM) * 25;
  const heightCm = (yTop - opts.yHem) * 100;

  for (const front of [1, -1] as const) {
    const id = `${garment}_${front === 1 ? 'front' : 'back'}`;
    panels.push({
      id,
      garment,
      layer: 0,
      fabricId: opts.fabricId,
      partTag: 0,
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: opts.patternType,
      colMask: COL_TORSO,
      hint: 'torso',
      flipWinding: front < 0,
      pin: (_x, _y, u, v) => {
        if (v > 0.90) return 1;
        if (v > 0.78 && Math.abs(u - 0.5) > 0.25) return smoothstep(0.78, 0.90, v);
        return 0;
      },
      place: (_x, _y, u, v) => {
        // Scoop neck gently in front (and slightly higher in back), hiding bottom edge of studio neck mesh!
        const neckAmp = opts.naturalFit ? (front > 0 ? 0.022 : 0.012) : (front > 0 ? 0.048 : 0.015);
        const neckCut = neckAmp * Math.exp(-(((u - 0.5) / 0.22) ** 2));
        const sDrop = opts.naturalFit ? 0.036 * smoothstep(0.60, 1.0, Math.abs(u - 0.5) * 2) * smoothstep(0.72, 1.0, v) : 0;
        const y = lerp(opts.yHem, yTop, v) - neckCut * smoothstep(0.65, 1.0, v) - sDrop;
        const s = torsoSection(y);
        const hw = s.hw + opts.easeM;
        const hd = s.hd + opts.easeM;
        const theta = ellipseArcAngle(hw, hd, lerp(-0.98, 0.98, u));
        return torsoSurfacePoint(y, theta, front, opts.easeM);
      },
      grid: {
        cols,
        rows,
        hemEdges: ['bottom'],
        flat: makeTorsoFlat(halfChestCm, halfWaistCm, heightCm),
      },
    });
  }
  seams.push(
    { a: `${garment}_front`, edgeA: 'left', b: `${garment}_back`, edgeB: 'left', weld: true },
    { a: `${garment}_front`, edgeA: 'right', b: `${garment}_back`, edgeB: 'right', weld: true },
  );

  // Ribbed neckline crew band.
  for (const front of [1, -1] as const) {
    const nid = `${garment}_neck${front === 1 ? 'F' : 'B'}`;
    panels.push({
      id: nid,
      garment,
      layer: 0,
      fabricId: opts.fabricId,
      partTag: 1,
      colorRgb: opts.ribColor ?? opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      flipWinding: front < 0,
      pin: () => 1,
      place: (_x, _y, u, v) => {
        const arc = lerp(-0.46, 0.46, u);
        const neckAmp = opts.naturalFit ? (front > 0 ? 0.022 : 0.012) : (front > 0 ? 0.048 : 0.015);
        const neckDip = neckAmp * Math.exp(-((arc / 0.22) ** 2));
        const yBase = yTop - neckDip;
        const y = yBase + v * 0.016;
        const s = torsoSection(y);
        const hw = s.hw + opts.easeM * 0.65;
        const hd = s.hd + opts.easeM * 0.65;
        const theta = ellipseArcAngle(hw, hd, arc * 1.05);
        return torsoSurfacePoint(y, theta, front, opts.easeM * 0.65);
      },
      grid: {
        cols: high ? 14 : 8,
        rows: 2,
        hemEdges: ['top'],
        flat: (u, v) => [(u - 0.5) * 22, v * 1.8],
      },
    });
  }

  if (!opts.noSleeves) {
    addSleeves(panels, seams, garment, 0, opts.fabricId, opts.colorRgb, opts.altRgb, {
      sStart: opts.naturalFit ? 0.012 : 0.008,
      sEnd: opts.longSleeve ? ARM_LENGTH - 0.022 : (opts.shortSleeveEnd ?? 0.18),
      easeTop: Math.min(opts.easeM, 0.002),
      easeBot: opts.longSleeve ? Math.min(opts.easeM, 0.002) : opts.easeM + (opts.naturalFit ? 0.001 : 0.004),
      cols: high ? 14 : 8,
      rows: high ? (opts.longSleeve ? 18 : 8) : opts.longSleeve ? 9 : 4,
      hasCuff: opts.longSleeve,
      cuffLenM: 0.048,
      cuffColor: opts.ribColor ?? opts.colorRgb,
      patternType: opts.patternType,
      naturalFit: opts.naturalFit,
    });
  }

  // Topstitched sleeve hems / shoulder seams.
  trimLines.push({ panel: `${garment}_front`, kind: 'stitch', points: [[-halfWaistCm + 1, -heightCm + 1.4], [halfWaistCm - 1, -heightCm + 1.4]] });
  return { panels, seams, trimLines };
}

/**
 * Shared outer-layer open-front jacket / cardigan / long wool coat builder.
 * Collides against settled inner layer so outer garments genuinely layer on top.
 */
function buildOuterLayer(
  garment: string,
  high: boolean,
  opts: {
    fabricId: number;
    fabricKey: GarmentMesh['fabricKey'];
    colorRgb: readonly [number, number, number];
    altRgb: readonly [number, number, number];
    yTop: number;
    yHem: number;
    easeChest: number;
    easeHem: number;
    splitGapM: number;
    hemBandM?: number;
    collar?: 'shirt' | 'band' | 'lapel';
    flareBot?: number;
    backVentM?: number;
    hint: 'torso' | 'coat';
    swingBelowY?: number;
    neckDipFrontM?: number;
    cuffLenM?: number;
    naturalFit?: boolean;
    sleeveEaseTop?: number;
    sleeveEaseBot?: number;
    sleeveEndOffset?: number;
    cuffEase?: number;
    straightPlacket?: boolean;
  },
): { panels: PatternPanel[]; seams: SeamLink[]; trimLines: TrimLine[]; studs: TrimStud[] } {
  const panels: PatternPanel[] = [];
  const seams: SeamLink[] = [];
  const trimLines: TrimLine[] = [];
  const studs: TrimStud[] = [];

  const bandM = opts.hemBandM ?? 0;
  const bodyBotY = opts.yHem + bandM;
  const heightCm = (opts.yTop - bodyBotY) * 100;
  const chestSec = torsoSection(1.29);
  const botSec = torsoSection(Math.max(0.79, bodyBotY));
  const halfChestCm = ellipseGirth(chestSec.hw + opts.easeChest, chestSec.hd + opts.easeChest) * 25;
  const halfBotCm = ellipseGirth(botSec.hw + opts.easeHem, botSec.hd + opts.easeHem) * 25 + (opts.flareBot ?? 0) * 150;
  const gapCm = opts.splitGapM * 100;

  const colsF = high ? 18 : 11;
  const colsB = high ? 30 : 16;
  const rows = high ? (opts.hint === 'coat' ? 36 : 26) : opts.hint === 'coat' ? 20 : 13;
  const flare = opts.flareBot ?? 0;
  const neckDip = opts.neckDipFrontM ?? (opts.collar === 'band' ? 0.14 : opts.collar === 'lapel' ? 0.16 : 0.045);

  const swingFn = opts.swingBelowY !== undefined
    ? (_x: number, _y: number, _u: number, _v: number, pos: Vec3) => {
        const y = pos[1];
        return smoothstep(opts.swingBelowY!, opts.yHem, y);
      }
    : undefined;

  // Split left/right front panels (real opening exposing inner T-shirt/top/sweater!).
  for (const side of [1, -1] as const) {
    const tag = side === 1 ? 'L' : 'R';
    const fid = `${garment}_front${tag}`;
    const shoulderDrop = opts.naturalFit ? 0.018 : 0.014;
    const placeBase = wrapTorsoPanel(opts.yTop, bodyBotY, opts.easeChest, 1, 0.99, shoulderDrop, flare, opts.splitGapM, side);
    panels.push({
      id: fid,
      garment,
      layer: 1,
      fabricId: opts.fabricId,
      partTag: 0,
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: opts.hint === 'coat' ? COL_TORSO | COL_LEG_L | COL_LEG_R : COL_TORSO,
      hint: opts.hint,
      flipWinding: false, // Both frontL (gap..+0.99) and frontR (-0.99..-gap) sweep +X -> outward +Z!
      swing: swingFn,
      pin: (_x, _y, u, v) => {
        if (v > 0.92) return 1;
        if (v > 0.78 && (side === 1 ? u > 0.55 : u < 0.45)) return smoothstep(0.78, 0.92, v);
        // Hold center placket edge ruler-straight down front (jacket, cardigan, and coat!).
        const nearCf = side === 1 ? u < 0.08 : u > 0.92;
        if (nearCf && v > 0.04) return opts.straightPlacket ? 0.78 : 0.45;
        return 0;
      },
      place: (x, y, u, v) => {
        const p = placeBase(x, y, u, v);
        // Full-shoulder tailoring: at y=1.396 torsoSection.hw is only 0.092 m — widen upper
        // shoulder smoothly out across the collarbone to the real shoulder bone (0.168 m)!
        if (opts.naturalFit) {
          const shV = smoothstep(0.66, 1.0, v);
          const shU = side === 1 ? smoothstep(0.28, 1.0, u) : smoothstep(0.72, 0.0, u);
          p[0] += side * 0.036 * shV * shU;
          p[1] -= 0.012 * shV * shU;
        }
        // Gently open front V around neckline (collar/lapel/cardigan opening).
        const cfT = side === 1 ? 1 - smoothstep(0.0, 0.35, u) : smoothstep(0.65, 1.0, u);
        if (opts.collar === 'shirt') {
          p[1] -= neckDip * cfT * smoothstep(0.75, 1.0, v);
        } else {
          // Cardigan & wool coat open gently wider near chest so inner layer clearly reads!
          const vOpen = smoothstep(0.45, 1.0, v);
          p[0] += side * (opts.collar === 'lapel' ? 0.028 : 0.020) * cfT * vOpen;
          p[2] += 0.004 * cfT * vOpen;
        }
        return p;
      },
      grid: {
        cols: colsF,
        rows,
        hemEdges: opts.hemBandM ? [] : ['bottom'],
        flat: makeTorsoFlat(halfChestCm, halfBotCm, heightCm, gapCm, side),
      },
    });
  }

  // Back panel (full width, optional bottom walking vent on wool coat).
  const placeBack = wrapTorsoPanel(opts.yTop, bodyBotY, opts.easeChest, -1, 0.99, opts.naturalFit ? 0.018 : 0.014, flare);
  panels.push({
    id: `${garment}_back`,
    garment,
    layer: 1,
    fabricId: opts.fabricId,
    partTag: 0,
    colorRgb: opts.colorRgb,
    altRgb: opts.altRgb,
    patternType: 0,
    colMask: opts.hint === 'coat' ? COL_TORSO | COL_LEG_L | COL_LEG_R : COL_TORSO,
    hint: opts.hint,
    flipWinding: true,
    swing: swingFn,
    pin: (_x, _y, u, v) => {
      if (v > 0.92) return 1;
      if (v > 0.80 && Math.abs(u - 0.5) > 0.28) return smoothstep(0.80, 0.92, v);
      return 0;
    },
    place: (x, y, u, v) => {
      const p = placeBack(x, y, u, v);
      if (opts.naturalFit) {
        const shV = smoothstep(0.66, 1.0, v);
        const sDir = Math.sign(u - 0.5);
        const shU = smoothstep(0.14, 0.5, Math.abs(u - 0.5));
        p[0] += sDir * 0.036 * shV * shU;
        p[1] -= 0.012 * shV * shU;
      }
      // Slight gentle curve for back vent opening on coat.
      if (opts.backVentM && v < 0.28) {
        const c = Math.exp(-(((u - 0.5) / 0.05) ** 2));
        p[2] -= c * 0.006 * (1 - v / 0.28);
      }
      return p;
    },
    grid: {
      cols: colsB,
      rows,
      hemEdges: opts.hemBandM ? [] : ['bottom'],
      flat: makeTorsoFlat(halfChestCm, halfBotCm, heightCm),
    },
  });

  // Side seams & continuous sewn shoulder yoke caps (zero cold-shoulder cutout!).
  seams.push(
    { a: `${garment}_frontL`, edgeA: 'right', b: `${garment}_back`, edgeB: 'right', weld: true },
    { a: `${garment}_frontR`, edgeA: 'left', b: `${garment}_back`, edgeB: 'left', weld: true },
  );
  if (opts.naturalFit) {
    for (const side of [1, -1] as const) {
      const tag = side === 1 ? 'L' : 'R';
      panels.push({
        id: `${garment}_shoulder${tag}`,
        garment,
        layer: 1,
        fabricId: opts.fabricId,
        partTag: 0,
        colorRgb: opts.colorRgb,
        altRgb: opts.altRgb,
        patternType: 0,
        colMask: COL_TORSO | (side === 1 ? COL_ARM_L : COL_ARM_R),
        hint: 'torso',
        flipWinding: side > 0, // (+X) x (+Z) = -Y -> flip left so shoulder normal faces +Y upward!
        pin: () => 1,
        // Bridges smoothly from front collarbone edge (v=1) over rounded deltoid to back yoke (v=0)!
        place: (_x, _y, u, v) => {
          const x = side * lerp(0.048, 0.184, u);
          const roundDrop = Math.pow(u, 2.2) * 0.022;
          const yBase = lerp(opts.yTop - 0.004, 1.356, smoothstep(0.0, 0.85, u)) - roundDrop;
          const arch = Math.sin(v * Math.PI) * 0.015 * (1 - 0.35 * u);
          const halfDepth = lerp(0.056, 0.046, u);
          const z = -0.006 + lerp(-halfDepth, halfDepth, v);
          return [x, yBase + arch, z];
        },
        grid: {
          cols: high ? 10 : 6,
          rows: high ? 6 : 4,
          flat: (u, v) => [side * (5 + u * 12.5), (v - 0.5) * 10],
        },
      });
    }
  }

  // Hem waistband (denim jacket waistband / cardigan ribbed bottom band).
  if (bandM > 0) {
    for (const side of [1, -1] as const) {
      const tag = side === 1 ? 'L' : 'R';
      const bid = `${garment}_bandF${tag}`;
      panels.push({
        id: bid,
        garment,
        layer: 1,
        fabricId: opts.fabricId,
        partTag: 1,
        colorRgb: opts.colorRgb,
        altRgb: opts.altRgb,
        patternType: 0,
        colMask: COL_TORSO,
        hint: 'torso',
        flipWinding: false, // Both bandFL and bandFR sweep +X -> outward +Z!
        pin: () => 0.3,
        place: wrapTorsoPanel(bodyBotY, opts.yHem, opts.easeChest * 0.9, 1, 0.99, 0, 0, opts.splitGapM, side),
        grid: {
          cols: colsF,
          rows: 2,
          hemEdges: ['bottom'],
          flat: makeTorsoFlat(halfBotCm, halfBotCm * 0.96, bandM * 100, gapCm, side),
        },
      });
      seams.push({ a: `${garment}_front${tag}`, edgeA: 'bottom', b: bid, edgeB: 'top', weld: true });
    }
    const bb = `${garment}_bandB`;
    panels.push({
      id: bb,
      garment,
      layer: 1,
      fabricId: opts.fabricId,
      partTag: 1,
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      flipWinding: true,
      pin: () => 0.3,
      place: wrapTorsoPanel(bodyBotY, opts.yHem, opts.easeChest * 0.9, -1, 0.99),
      grid: {
        cols: colsB,
        rows: 2,
        hemEdges: ['bottom'],
        flat: makeTorsoFlat(halfBotCm, halfBotCm * 0.96, bandM * 100),
      },
    });
    seams.push(
      { a: `${garment}_back`, edgeA: 'bottom', b: bb, edgeB: 'top', weld: true },
      { a: `${garment}_bandFL`, edgeA: 'right', b: bb, edgeB: 'right', weld: true },
      { a: `${garment}_bandFR`, edgeA: 'left', b: bb, edgeB: 'left', weld: true },
    );
  }

  // Collar / cardigan ribbed button band / wool coat notched lapel!
  if (opts.collar === 'shirt') {
    const cid = `${garment}_collar`;
    panels.push({
      id: cid,
      garment,
      layer: 1,
      fabricId: opts.fabricId,
      partTag: 3, // double-faced shirt collar
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      pin: () => 1,
      place: (_x, _y, u, v) => {
        // Real folded denim trucker collar hugging the clavicle & back yoke (no flared side wings!):
        const ang = lerp(-Math.PI * 0.72, Math.PI * 0.72, u);
        const rx = 0.049;
        const rz = 0.052;
        const nx = Math.sin(ang);
        const nz = -Math.cos(ang);
        const isFront = Math.max(0, -nz);
        const stand = Math.min(v, 0.34) / 0.34;
        const fold = Math.max(0, (v - 0.34) / 0.66);
        const leafOut = fold * 0.040;
        const downDrop = fold * (0.042 + isFront * 0.010);
        const up = stand * 0.024 - downDrop;
        const dipFront = isFront * 0.022;
        return [
          nx * (rx + leafOut * 0.78),
          opts.yTop + 0.004 + up - dipFront,
          -0.005 + nz * (rz + leafOut * 0.96) + isFront * fold * 0.016,
        ];
      },
      grid: {
        cols: high ? 24 : 12,
        rows: high ? 5 : 3,
        hemEdges: ['top'],
        flat: (u, v) => [(u - 0.5) * 34, v * 6.8],
      },
    });
  // Ribbed cardigan placket running continuously and straight down both fronts (no overlap Z-fight!).
  } else if (opts.collar === 'band') {
    for (const side of [1, -1] as const) {
      const tag = side === 1 ? 'L' : 'R';
      const placeBase = wrapTorsoPanel(opts.yTop, opts.yHem, opts.easeChest + 0.003, 1, 0.99, 0.018, flare, opts.splitGapM, side);
      panels.push({
        id: `${garment}_placket${tag}`,
        garment,
        layer: 1,
        fabricId: opts.fabricId,
        partTag: 1,
        colorRgb: opts.colorRgb,
        altRgb: opts.altRgb,
        patternType: 0,
        colMask: COL_TORSO,
        hint: 'torso',
        flipWinding: false, // Both placketL and placketR sweep +X -> outward +Z!
        pin: (_x, _y, _u, v) => (v > 0.04 ? 0.85 : 0.45),
        place: (x, y, u, v) => {
          // Sit strictly flush over inner strip (u ∈ [0, 0.14] of front panel), offset +0.0035 m forward!
          const uMapped = side === 1 ? lerp(0.0, 0.13, u) : lerp(0.87, 1.0, u);
          const p = placeBase(x, y, uMapped, v);
          if (opts.naturalFit) {
            const shV = smoothstep(0.66, 1.0, v);
            const shU = side === 1 ? smoothstep(0.28, 1.0, uMapped) : smoothstep(0.72, 0.0, uMapped);
            p[0] += side * 0.036 * shV * shU;
            p[1] -= 0.012 * shV * shU;
          }
          p[2] += 0.0035;
          return p;
        },
        grid: {
          cols: 3,
          rows: high ? 18 : 9,
          hemEdges: ['bottom'],
          flat: (u, v) => [side * (u * 3.0), -((opts.yTop - opts.yHem) * 100) * (1 - v)],
        },
      });
    }
    // Back ribbed collar trim hugging the nape cleanly.
    panels.push({
      id: `${garment}_collarB`,
      garment,
      layer: 1,
      fabricId: opts.fabricId,
      partTag: 1,
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      pin: () => 1,
      place: (_x, _y, u, v) => {
        const ang = lerp(-Math.PI * 0.50, Math.PI * 0.50, u);
        return [
          Math.sin(ang) * (0.052 + v * 0.003),
          opts.yTop + 0.005 + v * 0.020,
          -0.007 - Math.cos(ang) * (0.052 + v * 0.003),
        ];
      },
      grid: { cols: high ? 14 : 8, rows: 2, hemEdges: ['top'], flat: (u, v) => [(u - 0.5) * 20, v * 2.0] },
    });
  } else if (opts.collar === 'lapel') {
    // Tailored overcoat folded collar hugging the neckline & back yoke (same clean fold as accepted jacket!).
    panels.push({
      id: `${garment}_collar`,
      garment,
      layer: 1,
      fabricId: opts.fabricId,
      partTag: 3,
      colorRgb: opts.colorRgb,
      altRgb: opts.altRgb,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      pin: () => 1,
      place: (_x, _y, u, v) => {
        const ang = lerp(-Math.PI * 0.68, Math.PI * 0.68, u);
        const rx = 0.051;
        const rz = 0.054;
        const nx = Math.sin(ang);
        const nz = -Math.cos(ang);
        const isFront = Math.max(0, -nz);
        const stand = Math.min(v, 0.36) / 0.36;
        const fold = Math.max(0, (v - 0.36) / 0.64);
        const leafOut = fold * 0.036;
        const downDrop = fold * (0.038 + isFront * 0.012);
        return [
          nx * (rx + leafOut * 0.72),
          opts.yTop + 0.004 + stand * 0.026 - downDrop - isFront * 0.018,
          -0.005 + nz * (rz + leafOut * 0.88) + isFront * fold * 0.014,
        ];
      },
      grid: { cols: high ? 22 : 11, rows: high ? 5 : 3, hemEdges: ['top'], flat: (u, v) => [(u - 0.5) * 32, v * 7.2] },
    });
    // Twin notched lapels lying flat and flush directly over the upper front coat panels (never detached!).
    for (const side of [1, -1] as const) {
      const tag = side === 1 ? 'L' : 'R';
      const placeBase = wrapTorsoPanel(opts.yTop, bodyBotY, opts.easeChest, 1, 0.99, 0.018, flare, opts.splitGapM, side);
      panels.push({
        id: `${garment}_lapel${tag}`,
        garment,
        layer: 1,
        fabricId: opts.fabricId,
        partTag: 3,
        colorRgb: opts.colorRgb,
        altRgb: opts.altRgb,
        patternType: 0,
        colMask: COL_TORSO,
        hint: 'torso',
        flipWinding: false, // Both lapelL and lapelR sweep +X -> outward +Z!
        pin: () => 1,
        place: (x, y, u, v) => {
          const vBody = lerp(0.76, 0.995, v);
          // Classic slim tapered lapel widest near chest notch (v=0.75) tapering cleanly to button break (v=0).
          const widthFrac = 0.04 + 0.24 * Math.pow(v, 0.8) * (1 - 0.22 * Math.max(0, v - 0.82) / 0.18);
          const uBody = side === 1 ? u * widthFrac : 1 - (1 - u) * widthFrac;
          const p = placeBase(x, y, uBody, vBody);
          if (opts.naturalFit) {
            const shV = smoothstep(0.66, 1.0, vBody);
            const shU = side === 1 ? smoothstep(0.28, 1.0, uBody) : smoothstep(0.72, 0.0, uBody);
            p[0] += side * 0.036 * shV * shU;
            p[1] -= 0.012 * shV * shU;
          }
          // Sit strictly flush 4–6 mm outside coat front with clean outer bevel crease.
          p[2] += 0.0055 + (1 - Math.abs(u - 0.5) * 2) * 0.0018;
          return p;
        },
        grid: { cols: high ? 5 : 3, rows: high ? 12 : 6, hemEdges: ['right'], flat: (u, v) => [side * u * 5.2, -(1 - v) * 24] },
      });
    }
  }

  // Sleeves (outer layer eases cleanly over inner layer sleeves with tailored natural shoulder!).
  addSleeves(panels, seams, garment, 1, opts.fabricId, opts.colorRgb, opts.altRgb, {
    sStart: opts.naturalFit ? 0.006 : -0.024,
    sEnd: ARM_LENGTH - (opts.sleeveEndOffset ?? 0.012),
    easeTop: opts.sleeveEaseTop ?? (opts.easeChest - 0.002),
    easeBot: opts.sleeveEaseBot ?? (opts.collar === 'shirt' ? 0.011 : opts.collar === 'band' ? 0.015 : 0.014),
    cols: high ? 16 : 9,
    rows: high ? 20 : 10,
    hasCuff: true,
    cuffLenM: opts.cuffLenM ?? 0.046,
    cuffTag: opts.collar === 'band' ? 1 : 0,
    extraFlare: opts.collar === 'lapel' ? 0.004 : 0,
    naturalFit: opts.naturalFit,
    cuffEase: opts.cuffEase,
    noPinBelowTop: opts.naturalFit,
  });

  // ---- Trimmings (pockets, yoke seams, topstitch, buttons) ----
  const cfYTop = -2.0;
  const cfYBot = -heightCm + 2.0;
  if (garment === 'jacket') {
    const g = gapCm;
    for (const side of [1, -1] as const) {
      const sTag = side === 1 ? 'L' : 'R';
      const sx = (pts: [number, number][]) => (side === 1 ? pts : flipPolyX(pts));
      // Chest yoke seam + flap patch pocket + brass button!
      trimLines.push(
        { panel: `${garment}_front${sTag}`, kind: 'seam', points: sx([[g, -11.5], [halfChestCm, -11.5]]) },
        { panel: `${garment}_front${sTag}`, kind: 'patch', points: sx([[5.5, -11.6], [5.5, -15.6], [9.8, -17.3], [14.1, -15.6], [14.1, -11.6]]) },
        // Twin front princess vertical seams typical of a Type-III trucker jacket.
        { panel: `${garment}_front${sTag}`, kind: 'seam', points: sx([[6.2, -16.0], [7.8, cfYBot]]) },
        { panel: `${garment}_front${sTag}`, kind: 'seam', points: sx([[13.4, -16.0], [11.8, cfYBot]]) },
        // Angled welt hand pocket.
        { panel: `${garment}_front${sTag}`, kind: 'patch', points: sx([[11.5, cfYBot + 14], [13.8, cfYBot + 3.5], [15.6, cfYBot + 3.9], [13.3, cfYBot + 14.4]]) },
        { panel: `${garment}_front${sTag}`, kind: 'slit', points: sx([[13.3, cfYBot + 14.4], [15.6, cfYBot + 3.9]]) },
        // Contrast placket topstitch.
        { panel: `${garment}_front${sTag}`, kind: 'stitch', points: sx([[g + 2.8, cfYTop], [g + 2.8, cfYBot]]) },
      );
      studs.push(
        { panel: `${garment}_front${sTag}`, kind: 'metal', xCm: side * 9.8, yCm: -16.1, radiusCm: 0.65, rgb: [0.76, 0.56, 0.28], metal: 0.9, rough: 0.32 },
        { panel: `${garment}_cuff${sTag}`, kind: 'metal', xCm: 0, yCm: -2.4, radiusCm: 0.62, rgb: [0.76, 0.56, 0.28], metal: 0.9, rough: 0.32 },
      );
    }
    // Front placket brass shank buttons.
    for (let i = 0; i < 5; i++) {
      const y = lerp(cfYTop - 2.5, cfYBot + 2.5, i / 4);
      studs.push({ panel: `${garment}_frontL`, kind: 'metal', xCm: gapCm + 1.4, yCm: y, radiusCm: 0.72, rgb: [0.76, 0.56, 0.28], metal: 0.9, rough: 0.30 });
    }
    // Back yoke & vertical trucker seams.
    trimLines.push(
      { panel: `${garment}_back`, kind: 'seam', points: [[-halfChestCm, -11.5], [halfChestCm, -11.5]] },
      { panel: `${garment}_back`, kind: 'seam', points: [[-10.5, -11.5], [-8.0, cfYBot]] },
      { panel: `${garment}_back`, kind: 'seam', points: [[10.5, -11.5], [8.0, cfYBot]] },
    );
  } else if (garment === 'cardigan') {
    for (const side of [1, -1] as const) {
      const sTag = side === 1 ? 'L' : 'R';
      const sx = (pts: [number, number][]) => (side === 1 ? pts : flipPolyX(pts));
      // Rounded knit patch pockets near bottom hem.
      const pocket = roundedRect(6.2, 16.0, cfYBot + 2.2, cfYBot + 14.0, 1.4);
      trimLines.push(
        { panel: `${garment}_front${sTag}`, kind: 'patch', points: sx(pocket) },
        { panel: `${garment}_front${sTag}`, kind: 'slit', points: sx([[6.3, cfYBot + 14.0], [15.9, cfYBot + 14.0]]) },
        { panel: `${garment}_front${sTag}`, kind: 'seam', points: sx([[6.3, cfYBot + 11.8], [15.9, cfYBot + 11.8]]) },
      );
    }
    // Tortoise/wood buttons along left placket + buttonholes on right.
    for (let i = 0; i < 5; i++) {
      const y = lerp(-15, cfYBot - 2, i / 4);
      studs.push({ panel: `${garment}_placketL`, kind: 'wood', xCm: 1.7, yCm: y, radiusCm: 0.92, rgb: [0.34, 0.21, 0.12], metal: 0.02, rough: 0.58 });
      trimLines.push({ panel: `${garment}_placketR`, kind: 'slit', points: [[-0.8, y], [-2.6, y]] });
    }
  } else if (garment === 'coat') {
    for (const side of [1, -1] as const) {
      const sTag = side === 1 ? 'L' : 'R';
      const sx = (pts: [number, number][]) => (side === 1 ? pts : flipPolyX(pts));
      // Deep overcoat flap pockets at hip height!
      const pocket = roundedRect(6.8, 19.0, -45.5, -39.0, 1.4);
      trimLines.push(
        { panel: `${garment}_front${sTag}`, kind: 'patch', points: sx(pocket) },
        { panel: `${garment}_front${sTag}`, kind: 'slit', points: sx([[6.9, -39.0], [18.9, -39.0]]) },
      );
    }
    // 3 large horn overcoat buttons.
    for (const y of [-25, -38, -51]) {
      studs.push({ panel: `${garment}_frontL`, kind: 'horn', xCm: gapCm + 2.4, yCm: y, radiusCm: 1.15, rgb: [0.22, 0.15, 0.10], metal: 0.05, rough: 0.44 });
    }
    // Center back seam + walking vent slit!
    trimLines.push(
      { panel: `${garment}_back`, kind: 'seam', points: [[0, -2], [0, cfYBot + 26]] },
      { panel: `${garment}_back`, kind: 'slit', points: [[0, cfYBot + 26], [0, cfYBot]] },
    );
  }

  return { panels, seams, trimLines, studs };
}

/** Multi-panel A-line knee-length skirt with pre-fluted cone start & runtime swing weights. */
function buildSkirt(garment: string, high: boolean): {
  panels: PatternPanel[];
  seams: SeamLink[];
  trimLines: TrimLine[];
} {
  const panels: PatternPanel[] = [];
  const seams: SeamLink[] = [];
  const trimLines: TrimLine[] = [];

  const yWaist = 1.045;
  const yBandBot = 1.008;
  const yHem = 0.515; // knee-length right above knee (`0.468`)!
  const skirtColor: readonly [number, number, number] = [0.27, 0.31, 0.39]; // soft heather charcoal-navy wool twill
  const skirtAlt: readonly [number, number, number] = [0.36, 0.40, 0.48];

  const cols = high ? 26 : 14;
  const rows = high ? 26 : 14;
  const lenCm = (yBandBot - yHem) * 100;
  const wSec = torsoSection(yBandBot);
  const halfWaistCm = ellipseGirth(wSec.hw + 0.008, wSec.hd + 0.008) * 50;

  // Front & back half-cone A-line panels with gentle natural flutes baked into initial wrap so XPBD settles into rich vertical drapery!
  for (const front of [1, -1] as const) {
    const id = `${garment}_${front === 1 ? 'front' : 'back'}`;
    panels.push({
      id,
      garment,
      layer: 0,
      fabricId: FAB.twill,
      partTag: 0,
      colorRgb: skirtColor,
      altRgb: skirtAlt,
      patternType: 0,
      colMask: COL_TORSO | COL_LEG_L | COL_LEG_R,
      hint: 'skirt',
      flipWinding: front < 0,
      pin: (_x, _y, _u, v) => (v > 0.94 ? 1 : 0),
      swing: (_x, _y, _u, v) => smoothstep(0.75, 0.0, v),
      place: (_x, _y, u, v) => {
        const y = lerp(yHem, yBandBot, v);
        const drop = 1 - v;
        const ts = torsoSection(Math.max(0.80, y));
        // Smooth tailored A-line flare clears hips/knees cleanly (zero crumpled curls, zero thigh poke!).
        const flareHw = Math.max(ts.hw + 0.015, lerp(0.146, 0.208, Math.pow(drop, 0.85)));
        const flareHd = Math.max(ts.hd + 0.016, lerp(0.096, 0.146, Math.pow(drop, 0.85)));
        const theta = ellipseArcAngle(flareHw, flareHd, lerp(-1, 1, u));
        // Gentle subtle vertical pleats tapered cleanly to zero at side seams.
        const sideSmooth = Math.sin(u * Math.PI);
        const flutePhase = (front > 0 ? u : 2 - u) * Math.PI * 5;
        const fluteAmp = drop * drop * 0.008 * sideSmooth;
        const rBump = Math.sin(flutePhase) * fluteAmp;
        return [
          (flareHw + rBump) * Math.sin(theta),
          y,
          ts.zc + front * (flareHd + rBump) * Math.cos(theta),
        ];
      },
      grid: {
        cols,
        rows,
        hemEdges: ['bottom'],
        waistEdges: ['top'],
        flat: (u, v) => {
          // Match 3D hem perimeter 1:1 (halfWaistCm is full half-girth, so hem half-width is ~0.74x, NOT 1.48x!).
          const halfW = lerp(halfWaistCm * 0.74, halfWaistCm * 0.50, v);
          return [(u - 0.5) * halfW * 2, -lenCm * (1 - v)];
        },
      },
    });
    // Waistband strip.
    const bid = `${garment}_band${front === 1 ? 'F' : 'B'}`;
    panels.push({
      id: bid,
      garment,
      layer: 0,
      fabricId: FAB.twill,
      partTag: 2,
      colorRgb: skirtColor,
      altRgb: skirtAlt,
      patternType: 0,
      colMask: COL_TORSO,
      hint: 'torso',
      flipWinding: front < 0,
      pin: () => 1,
      place: (_x, _y, u, v) => {
        const y = lerp(yBandBot, yWaist, v);
        const s = torsoSection(y);
        const hw = s.hw + 0.008;
        const hd = s.hd + 0.008;
        const theta = ellipseArcAngle(hw, hd, lerp(-1, 1, u));
        return torsoSurfacePoint(y, theta, front, 0.008);
      },
      grid: {
        cols: high ? 18 : 9,
        rows: 2,
        hemEdges: ['top'],
        waistEdges: ['bottom'],
        flat: (u, v) => [(u - 0.5) * halfWaistCm * 1.04, v * (yWaist - yBandBot) * 100],
      },
    });
  }
  seams.push(
    { a: `${garment}_front`, edgeA: 'left', b: `${garment}_back`, edgeB: 'left', weld: true },
    { a: `${garment}_front`, edgeA: 'right', b: `${garment}_back`, edgeB: 'right', weld: true },
    { a: `${garment}_bandF`, edgeA: 'left', b: `${garment}_bandB`, edgeB: 'left', weld: true },
    { a: `${garment}_bandF`, edgeA: 'right', b: `${garment}_bandB`, edgeB: 'right', weld: true },
  );

  trimLines.push(
    { panel: `${garment}_front`, kind: 'stitch', points: [[-halfWaistCm * 1.3, -lenCm + 1.8], [halfWaistCm * 1.3, -lenCm + 1.8]] },
    { panel: `${garment}_back`, kind: 'stitch', points: [[-halfWaistCm * 1.3, -lenCm + 1.8], [halfWaistCm * 1.3, -lenCm + 1.8]] },
    { panel: `${garment}_back`, kind: 'seam', points: [[0, 0], [0, -14]] },
  );

  return { panels, seams, trimLines };
}

/** Build any of the 3 outfits at `'high'` or `'phone'` pattern mesh resolution. */
export function draftOutfit(id: OutfitId, high: boolean): OutfitSpec {
  if (id === 'denim-jacket') {
    const tee = buildInnerTop('tee', high, {
      fabricId: FAB.jersey,
      colorRgb: [0.91, 0.89, 0.85], // warm cream cotton jersey
      altRgb: [0.14, 0.21, 0.34], // crisp navy Breton stripes
      patternType: 1, // horizontal yarn-dyed stripes
      yHem: 0.995,
      yTop: 1.368, // tucked cleanly below jacket shoulder seam so tee never peeks on top!
      longSleeve: false,
      easeM: 0.003,
      ribColor: [0.14, 0.21, 0.34],
      naturalFit: true,
      noSleeves: true, // long-sleeved jacket covers arms fully -> zero sleeve poke-through & fewer tris!
    });
    const trousers = buildTrousers('trousers', high, 'chinos');
    const jacket = buildOuterLayer('jacket', high, {
      fabricId: FAB.denim,
      fabricKey: 'denim',
      colorRgb: [0.22, 0.34, 0.50], // classic medium-indigo denim jacket
      altRgb: [0.49, 0.59, 0.72],
      yTop: 1.396,
      yHem: 0.985,
      easeChest: 0.014,
      easeHem: 0.012,
      splitGapM: 0.040, // ruler-straight front opening over striped tee!
      hemBandM: 0.042,
      collar: 'shirt',
      hint: 'torso',
      cuffLenM: 0.044,
      naturalFit: true,
      sleeveEaseTop: 0.008,
      sleeveEaseBot: 0.010,
      sleeveEndOffset: 0.020,
      cuffEase: 0.009,
      straightPlacket: true,
    });
    const gTee = buildGarmentMesh('tee', 0, 'jersey', tee.panels, tee.seams);
    const gTrs = buildGarmentMesh('trousers', 0, 'twill', trousers.panels, trousers.seams);
    const gJkt = buildGarmentMesh('jacket', 1, 'denim', jacket.panels, jacket.seams);
    return {
      id,
      label: 'Denim jacket · striped tee · trousers',
      hasBareLegs: false,
      garments: [
        { mesh: gTee.mesh, seamPairs: gTee.seamPairs, settleSteps: high ? 65 : 45, tether: 0.08 },
        { mesh: gTrs.mesh, seamPairs: gTrs.seamPairs, settleSteps: high ? 80 : 55, tether: 0.06 },
        { mesh: gJkt.mesh, seamPairs: gJkt.seamPairs, settleSteps: high ? 85 : 55, tether: 0.16, shellPad: 0.004 },
      ],
      allPanels: [...tee.panels, ...trousers.panels, ...jacket.panels],
      trimLines: [...tee.trimLines, ...trousers.trimLines, ...jacket.trimLines],
      studs: [...trousers.studs, ...jacket.studs],
      lodPalette: {
        upper: [0.22, 0.34, 0.50],
        inner: [0.85, 0.82, 0.77],
        lower: [0.22, 0.24, 0.27],
        legsAreBare: false,
      },
    };
  }

  if (id === 'knit-cardigan') {
    const top = buildInnerTop('top', high, {
      fabricId: FAB.jersey,
      colorRgb: [0.89, 0.86, 0.80], // warm ivory cotton top
      altRgb: [0.82, 0.79, 0.73],
      patternType: 0,
      yHem: 0.99,
      yTop: 1.366, // tucked cleanly below cardigan shoulder yoke!
      longSleeve: false,
      easeM: 0.003,
      naturalFit: true,
      noSleeves: true, // prevents inner sleeve peeking out of cardigan wrists!
    });
    const skirt = buildSkirt('skirt', high);
    const cardigan = buildOuterLayer('cardigan', high, {
      fabricId: FAB.knit,
      fabricKey: 'knit',
      colorRgb: [0.64, 0.36, 0.26], // warm terracotta-rust chunky knit cardigan
      altRgb: [0.50, 0.28, 0.20],
      yTop: 1.394,
      yHem: 0.895,
      easeChest: 0.016,
      easeHem: 0.016,
      splitGapM: 0.044,
      hemBandM: 0.048,
      collar: 'band',
      hint: 'torso',
      cuffLenM: 0.046,
      naturalFit: true,
      sleeveEaseTop: 0.009,
      sleeveEaseBot: 0.011,
      sleeveEndOffset: 0.020,
      cuffEase: 0.010,
      straightPlacket: true,
    });
    const gTop = buildGarmentMesh('top', 0, 'jersey', top.panels, top.seams);
    const gSkt = buildGarmentMesh('skirt', 0, 'twill', skirt.panels, skirt.seams);
    const gCrd = buildGarmentMesh('cardigan', 1, 'knit', cardigan.panels, cardigan.seams);
    return {
      id,
      label: 'Knit cardigan · plain top · skirt',
      hasBareLegs: true,
      garments: [
        { mesh: gTop.mesh, seamPairs: gTop.seamPairs, settleSteps: high ? 60 : 40, tether: 0.08 },
        { mesh: gSkt.mesh, seamPairs: gSkt.seamPairs, settleSteps: high ? 60 : 40, tether: 0.14 },
        { mesh: gCrd.mesh, seamPairs: gCrd.seamPairs, settleSteps: high ? 85 : 55, tether: 0.16, shellPad: 0.004 },
      ],
      allPanels: [...top.panels, ...skirt.panels, ...cardigan.panels],
      trimLines: [...top.trimLines, ...skirt.trimLines, ...cardigan.trimLines],
      studs: [...cardigan.studs],
      lodPalette: {
        upper: [0.64, 0.36, 0.26],
        inner: [0.89, 0.86, 0.80],
        lower: [0.22, 0.25, 0.31],
        legsAreBare: true,
        skirtHemY: 0.515,
      },
    };
  }

  // Outfit 3: Long camel wool overcoat over chunky forest-charcoal sweater & indigo 5-pocket jeans.
  const sweater = buildInnerTop('sweater', high, {
    fabricId: FAB.knit,
    colorRgb: [0.24, 0.30, 0.28], // deep slate-pine chunky knit sweater
    altRgb: [0.19, 0.24, 0.22],
    patternType: 0,
    yHem: 0.99,
    yTop: 1.366, // tucked cleanly below coat shoulder yoke!
    longSleeve: false,
    easeM: 0.005,
    ribColor: [0.20, 0.25, 0.24],
    naturalFit: true,
    noSleeves: true, // eliminates inner/outer sleeve poke-through!
  });
  const jeans = buildTrousers('jeans', high, 'jeans');
  const coat = buildOuterLayer('coat', high, {
    fabricId: FAB.coating,
    fabricKey: 'coating',
    colorRgb: [0.56, 0.44, 0.32], // classic camel wool overcoat
    altRgb: [0.44, 0.34, 0.24],
    yTop: 1.396,
    yHem: 0.415, // mid-calf long wool coat below knee!
    easeChest: 0.018,
    easeHem: 0.046,
    splitGapM: 0.046, // straight tailored opening over sweater & jeans!
    collar: 'lapel',
    flareBot: 0.056,
    backVentM: 0.26,
    hint: 'coat',
    swingBelowY: 0.88,
    cuffLenM: 0.046,
    naturalFit: true,
    sleeveEaseTop: 0.012,
    sleeveEaseBot: 0.014,
    sleeveEndOffset: 0.020,
    cuffEase: 0.012,
    straightPlacket: true,
  });
  const gSwt = buildGarmentMesh('sweater', 0, 'knit', sweater.panels, sweater.seams);
  const gJns = buildGarmentMesh('jeans', 0, 'denim', jeans.panels, jeans.seams);
  const gCot = buildGarmentMesh('coat', 1, 'coating', coat.panels, coat.seams);
  return {
    id,
    label: 'Wool coat · sweater · jeans',
    hasBareLegs: false,
    garments: [
      { mesh: gSwt.mesh, seamPairs: gSwt.seamPairs, settleSteps: high ? 65 : 45, tether: 0.08 },
      { mesh: gJns.mesh, seamPairs: gJns.seamPairs, settleSteps: high ? 80 : 55, tether: 0.06 },
      { mesh: gCot.mesh, seamPairs: gCot.seamPairs, settleSteps: high ? 95 : 65, tether: 0.16, shellPad: 0.004 },
    ],
    allPanels: [...sweater.panels, ...jeans.panels, ...coat.panels],
    trimLines: [...sweater.trimLines, ...jeans.trimLines, ...coat.trimLines],
    studs: [...jeans.studs, ...coat.studs],
    lodPalette: {
      upper: [0.56, 0.44, 0.32],
      inner: [0.24, 0.30, 0.28],
      lower: [0.16, 0.25, 0.40],
      legsAreBare: false,
      coatHemY: 0.415,
    },
  };
}

/** Silence unused helper warning. */
export { CROTCH_Y, HIP_Y };
