/**
 * Pure-TypeScript stroke cleanup, shape recognition, and presets for living drawings.
 *
 * Preserves the crooked character of a child's hand while cleaning duplicates, noise spikes,
 * winding direction, and open/closed classification. Zero Three.js dependencies.
 */

export interface StrokePoint {
  x: number;
  y: number;
  t?: number;
  p?: number;
}

export type StrokeInput = readonly StrokePoint[];

export type DrawingShapeKind = 'line' | 'circle' | 'zigzag' | 'closed_free';

export interface DrawingBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  /** Largest dimension (`max(width, height)`), clamped above `1e-5`. */
  scale: number;
}

export interface LocalStroke {
  /** Interleaved `[x0, y0, x1, y1, ...]` in normalized local drawing space (`+Y` up, max span `1.0`). */
  points: Float32Array;
  count: number;
}

export interface DrawingShapeDetails {
  /** Raw stroke length before normalization. */
  rawLength: number;
  /** Normalized endpoint-to-endpoint / arc-length ratio (`0..1`). */
  straightness: number;
  /** Best-fit line angle in radians (`-PI..PI`). */
  lineAngle: number;
  /** Max perpendicular distance to endpoint chord normalized by chord length. */
  lineDeviation: number;
  /** Isoperimetric quotient `4 * PI * area / perimeter^2` (`0..1`). */
  circularity: number;
  /** Standard deviation / mean radius around centroid for closed shapes. */
  radialVariance: number;
  /** Bounding aspect ratio `max(w, h) / min(w, h)`. */
  aspectRatio: number;
  /** Number of alternating sharp direction reversals (`>= 2` indicates a zigzag). */
  zigzagCorners: number;
  /** Peak lateral deviation of zigzag relative to dominant axis length. */
  zigzagAmplitude: number;
  /** Signed area of the normalized contour (`> 0` is CCW). */
  signedArea: number;
  /** Count of prominent sharp corners kept on the silhouette (e.g. cat ears). */
  sharpCorners: number;
}

export interface RecognizedDrawing {
  kind: DrawingShapeKind;
  confidence: number;
  closed: boolean;
  /** Normalized primary stroke/contour interleaved XY (`+Y` up, centered on bbox center, max span `1.0`). */
  points: Float32Array;
  pointCount: number;
  /** Extra strokes (eyes, whiskers, nose, stripes) mapped into the same normalized local space. */
  innerStrokes: LocalStroke[];
  rawBounds: DrawingBounds;
  /** Normalized bounds after centering and scaling (`max(width, height) == 1`). */
  bounds: DrawingBounds;
  details: DrawingShapeDetails;
}

export interface CleanStrokeOptions {
  /** Maximum vertices kept on the cleaned primary contour/stroke. */
  maxPoints?: number;
  /** Minimum vertices kept on the cleaned primary contour/stroke. */
  minPoints?: number;
  /** Laplacian smoothing strength (`0..0.45`). Kept gentle so crookedness remains. */
  smoothWeight?: number;
  /** Smoothing iterations (`0..2`). */
  smoothPasses?: number;
  /** Force open (`false`) or closed (`true`); omit to detect automatically. */
  forceClosed?: boolean;
  /** Endpoint distance relative to `max(width, height)` below which a stroke snaps closed. */
  closeRatio?: number;
  /** Flip input Y axis (e.g. `true` for HTML canvas pixels where `+Y` points down). */
  flipY?: boolean;
  /** Optional extra strokes (eyes, whiskers, mouth, markings) drawn on top of the body. */
  innerStrokes?: readonly StrokeInput[];
  /** Optional target bounding span in world units (kept as metadata; default normalized is `1.0`). */
  preserveCornersDeg?: number;
}

export interface DrawingPreset {
  id: string;
  label: string;
  expectedKind: DrawingShapeKind;
  fillColor: string;
  inkColor: string;
  accentColor: string;
  /** Primary silhouette stroke (`+Y` up). */
  stroke: StrokeInput;
  /** Optional inner hand-drawn details (`+Y` up, same coordinates as `stroke`). */
  innerStrokes?: readonly StrokeInput[];
  /** Optional inflation thickness multiplier relative to contour span. */
  thickness?: number;
}

const EPS = 1e-6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function computeBounds(pts: readonly { x: number; y: number }[]): DrawingBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5, width: 1, height: 1, cx: 0, cy: 0, scale: 1 };
  }
  const width = Math.max(maxX - minX, EPS);
  const height = Math.max(maxY - minY, EPS);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
    scale: Math.max(width, height, EPS),
  };
}

function computeBoundsFlat(xy: Float32Array, count: number): DrawingBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < count; i++) {
    const x = xy[i * 2];
    const y = xy[i * 2 + 1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5, width: 1, height: 1, cx: 0, cy: 0, scale: 1 };
  }
  const width = Math.max(maxX - minX, EPS);
  const height = Math.max(maxY - minY, EPS);
  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    cx: (minX + maxX) * 0.5,
    cy: (minY + maxY) * 0.5,
    scale: Math.max(width, height, EPS),
  };
}

export function polygonSignedArea(xy: Float32Array, count: number): number {
  if (count < 3) return 0;
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    sum += xy[i * 2] * xy[j * 2 + 1] - xy[j * 2] * xy[i * 2 + 1];
  }
  return sum * 0.5;
}

function polylineLength(pts: readonly { x: number; y: number }[], closed: boolean): number {
  let len = 0;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len;
}

function dedupe(input: StrokeInput, flipY: boolean, minDist: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < input.length; i++) {
    const p = input[i];
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const x = p.x;
    const y = flipY ? -p.y : p.y;
    if (out.length === 0) {
      out.push({ x, y });
    } else {
      const prev = out[out.length - 1];
      if (Math.hypot(x - prev.x, y - prev.y) >= minDist) out.push({ x, y });
    }
  }
  return out;
}

function smoothLight(pts: { x: number; y: number }[], closed: boolean, weight: number, passes: number): { x: number; y: number }[] {
  if (pts.length < 4 || weight <= 0 || passes <= 0) return pts;
  const w = clamp(weight, 0, 0.45);
  let cur = pts.map((p) => ({ x: p.x, y: p.y }));
  const n = cur.length;
  for (let pass = 0; pass < passes; pass++) {
    const next = cur.map((p) => ({ x: p.x, y: p.y }));
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const a = cur[(i - 1 + n) % n];
      const b = cur[i];
      const c = cur[(i + 1) % n];
      // Preserve sharp hand-drawn corners (cat ears, zigzag peaks) by reducing smoothing at high curvature.
      const v1x = b.x - a.x;
      const v1y = b.y - a.y;
      const v2x = c.x - b.x;
      const v2y = c.y - b.y;
      const l1 = Math.hypot(v1x, v1y);
      const l2 = Math.hypot(v2x, v2y);
      let cornerKeep = 1;
      if (l1 > EPS && l2 > EPS) {
        const cosA = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
        // If turn >= ~45 deg, strongly preserve the point so ears and zigzags stay crisp.
        if (cosA < 0.7) cornerKeep = clamp((cosA + 1) * 0.15, 0, 0.25);
      }
      const eff = w * cornerKeep;
      next[i].x = b.x * (1 - eff) + (a.x + c.x) * 0.5 * eff;
      next[i].y = b.y * (1 - eff) + (a.y + c.y) * 0.5 * eff;
    }
    cur = next;
  }
  return cur;
}

function segmentsCross(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  return ((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0));
}

function hasAnySelfIntersection(xy: Float32Array, count: number): boolean {
  for (let i = 0; i < count; i++) {
    const i2 = (i + 1) % count;
    for (let j = i + 2; j < count; j++) {
      const j2 = (j + 1) % count;
      if (j2 === i) continue;
      if (
        segmentsCross(
          xy[i * 2], xy[i * 2 + 1], xy[i2 * 2], xy[i2 * 2 + 1],
          xy[j * 2], xy[j * 2 + 1], xy[j2 * 2], xy[j2 * 2 + 1],
        )
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Corner-aware arc-length resampling: distributes vertices evenly along the stroke while
 * snapping in sharp high-curvature vertices (cat ears, zigzag peaks) so they never get rounded away.
 */
function resamplePreserveCorners(
  pts: { x: number; y: number }[],
  closed: boolean,
  targetCount: number,
  cornerDeg: number,
): { x: number; y: number }[] {
  const n = pts.length;
  if (n <= 2) return pts;
  const totalLen = polylineLength(pts, closed);
  if (totalLen <= EPS) return [pts[0], pts[n - 1]];

  // Compute cumulative arc lengths.
  const segCount = closed ? n : n - 1;
  const cum = new Float64Array(segCount + 1);
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    cum[i + 1] = cum[i] + Math.hypot(b.x - a.x, b.y - a.y);
  }

  // Uniformly sample candidate arc positions.
  const desired = clamp(targetCount, 4, 96);
  const sampleAt = (s: number): { x: number; y: number } => {
    const cs = clamp(s, 0, totalLen);
    let idx = 0;
    while (idx < segCount - 1 && cum[idx + 1] < cs) idx++;
    const segLen = Math.max(cum[idx + 1] - cum[idx], EPS);
    const t = clamp((cs - cum[idx]) / segLen, 0, 1);
    const a = pts[idx];
    const b = pts[(idx + 1) % n];
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };

  // Detect sharp corner arc positions.
  const cosThresh = Math.cos((cornerDeg * Math.PI) / 180);
  const minCornerGap = totalLen / Math.max(desired * 1.15, 8);
  const corners: { s: number; p: { x: number; y: number }; sharpness: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 <= EPS || l2 <= EPS) continue;
    const cosA = clamp((v1x * v2x + v1y * v2y) / (l1 * l2), -1, 1);
    if (cosA < cosThresh) {
      const s = cum[i];
      if (corners.length === 0 || Math.abs(s - corners[corners.length - 1].s) >= minCornerGap) {
        corners.push({ s, p: { x: curr.x, y: curr.y }, sharpness: 1 - cosA });
      } else if (1 - cosA > corners[corners.length - 1].sharpness) {
        corners[corners.length - 1] = { s, p: { x: curr.x, y: curr.y }, sharpness: 1 - cosA };
      }
    }
  }

  // Merge uniform samples with exact corner anchors, replacing the nearest uniform sample when close.
  const step = closed ? totalLen / desired : totalLen / (desired - 1);
  const anchors: { s: number; p: { x: number; y: number }; pinned: boolean }[] = [];
  for (let k = 0; k < desired; k++) {
    const s = k * step;
    anchors.push({ s, p: sampleAt(s), pinned: false });
  }
  for (const c of corners) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let k = 0; k < anchors.length; k++) {
      let d = Math.abs(anchors[k].s - c.s);
      if (closed) d = Math.min(d, totalLen - d);
      if (!anchors[k].pinned && d < bestD) {
        bestD = d;
        bestIdx = k;
      }
    }
    if (bestD < step * 1.6) {
      anchors[bestIdx] = { s: c.s, p: c.p, pinned: true };
    }
  }
  anchors.sort((a, b) => a.s - b.s);
  return anchors.map((a) => a.p);
}

/**
 * Fallback convex hull (Andrew's monotone chain) used only when a messy hand-drawn loop
 * contains unavoidable self-intersections after trimming, guaranteeing valid triangulation.
 */
function convexHullCCW(xy: Float32Array, count: number): Float32Array<ArrayBuffer> {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < count; i++) pts.push({ x: xy[i * 2], y: xy[i * 2 + 1] });
  pts.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: { x: number; y: number }[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);
  const out = new Float32Array(hull.length * 2);
  for (let i = 0; i < hull.length; i++) {
    out[i * 2] = hull[i].x;
    out[i * 2 + 1] = hull[i].y;
  }
  return out;
}

function measureCorners(xy: Float32Array, count: number, closed: boolean): {
  sharpCorners: number;
  zigzagCorners: number;
  zigzagAmplitude: number;
} {
  if (count < 4) return { sharpCorners: 0, zigzagCorners: 0, zigzagAmplitude: 0 };
  const turnThresh = Math.cos((138 * Math.PI) / 180); // interior angle < 138 deg -> turn >= 42 deg
  let sharpCorners = 0;
  let zigzagCorners = 0;
  let prevSign = 0;

  // Dominant axis for zigzag amplitude measurement (PCA-lite via endpoint chord or bbox).
  const sx = xy[0];
  const sy = xy[1];
  const ex = xy[(count - 1) * 2];
  const ey = xy[(count - 1) * 2 + 1];
  let dx = ex - sx;
  let dy = ey - sy;
  let axisLen = Math.hypot(dx, dy);
  if (axisLen < 1e-3) {
    const b = computeBoundsFlat(xy, count);
    if (b.width >= b.height) {
      dx = 1;
      dy = 0;
      axisLen = b.width;
    } else {
      dx = 0;
      dy = 1;
      axisLen = b.height;
    }
  } else {
    dx /= axisLen;
    dy /= axisLen;
  }
  const px = -dy;
  const py = dx;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (let i = 0; i < count; i++) {
    const lat = (xy[i * 2] - sx) * px + (xy[i * 2 + 1] - sy) * py;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const zigzagAmplitude = (maxLat - minLat) / Math.max(axisLen, EPS);

  // Measure turns with a stride window so dense hand-drawn strokes don't miss wider zigzags.
  const win = closed ? Math.max(1, Math.floor(count / 24)) : Math.max(1, Math.floor(count / 18));
  let lastCornerIdx = -win * 2;
  const start = closed ? 0 : win;
  const end = closed ? count : count - win;
  for (let i = start; i < end; i++) {
    const iPrev = (i - win + count) % count;
    const iNext = (i + win) % count;
    const ax = xy[i * 2] - xy[iPrev * 2];
    const ay = xy[i * 2 + 1] - xy[iPrev * 2 + 1];
    const bx = xy[iNext * 2] - xy[i * 2];
    const by = xy[iNext * 2 + 1] - xy[i * 2 + 1];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < 1e-4 || lb < 1e-4) continue;
    const dot = (ax * bx + ay * by) / (la * lb);
    // Turning angle >= 42 deg => dot <= cos(42 deg) ~= 0.743
    const isTurn = closed ? dot < Math.cos((50 * Math.PI) / 180) : dot < Math.cos((42 * Math.PI) / 180);
    if (isTurn && i - lastCornerIdx >= win) {
      const cross = ax * by - ay * bx;
      const sign = cross >= 0 ? 1 : -1;
      sharpCorners++;
      lastCornerIdx = i;
      if (!closed && Math.abs(cross) / (la * lb) > 0.35 && dot < -turnThresh) {
        if (prevSign === 0 || sign !== prevSign) {
          zigzagCorners++;
          prevSign = sign;
        }
      } else if (!closed && (prevSign === 0 || sign !== prevSign)) {
        zigzagCorners++;
        prevSign = sign;
      }
    }
  }
  return { sharpCorners, zigzagCorners, zigzagAmplitude };
}

/**
 * Clean a raw stroke (and optional inner detail strokes) and recognize it as one of the
 * four supported drawing kinds: `line`, `circle`, `zigzag`, or `closed_free`.
 */
export function recognizeDrawing(raw: StrokeInput, opts: CleanStrokeOptions = {}): RecognizedDrawing {
  const maxPoints = clamp(Math.floor(opts.maxPoints ?? 44), 12, 96);
  const minPoints = clamp(Math.floor(opts.minPoints ?? 12), 4, maxPoints);
  const flipY = opts.flipY ?? false;
  const closeRatio = opts.closeRatio ?? 0.24;
  const smoothWeight = opts.smoothWeight ?? 0.24;
  const smoothPasses = opts.smoothPasses ?? 1;
  const preserveCornersDeg = opts.preserveCornersDeg ?? 36;

  // Fallback degenerate drawing if input is empty or tiny.
  const dedupedRaw = dedupe(raw, flipY, 1e-5);
  if (dedupedRaw.length < 2) {
    const circlePts = makeCircleStroke(24, 0.5).map((p) => ({ x: p.x, y: p.y }));
    const xy = new Float32Array(circlePts.length * 2);
    for (let i = 0; i < circlePts.length; i++) {
      xy[i * 2] = circlePts[i].x;
      xy[i * 2 + 1] = circlePts[i].y;
    }
    const bounds = computeBoundsFlat(xy, circlePts.length);
    return {
      kind: 'circle',
      confidence: 0.2,
      closed: true,
      points: xy,
      pointCount: circlePts.length,
      innerStrokes: [],
      rawBounds: bounds,
      bounds,
      details: {
        rawLength: 0,
        straightness: 0,
        lineAngle: 0,
        lineDeviation: 0,
        circularity: 1,
        radialVariance: 0,
        aspectRatio: 1,
        zigzagCorners: 0,
        zigzagAmplitude: 0,
        signedArea: polygonSignedArea(xy, circlePts.length),
        sharpCorners: 0,
      },
    };
  }

  const rawBounds = computeBounds(dedupedRaw);
  const minStep = rawBounds.scale * 0.008;
  const filtered = dedupe(raw, flipY, minStep);
  const working = filtered.length >= 2 ? filtered : dedupedRaw;

  const openLen = polylineLength(working, false);
  const endDist = Math.hypot(
    working[working.length - 1].x - working[0].x,
    working[working.length - 1].y - working[0].y,
  );
  const autoClosed =
    working.length >= 4 &&
    (endDist <= rawBounds.scale * closeRatio || endDist <= openLen * 0.14);
  const closed = opts.forceClosed ?? autoClosed;

  // Drop duplicated closing point before resampling closed loop.
  let loopPts = working;
  if (closed && loopPts.length >= 4 && endDist < rawBounds.scale * 0.04) {
    loopPts = loopPts.slice(0, loopPts.length - 1);
  }

  const smoothed = smoothLight(loopPts, closed, smoothWeight, smoothPasses);
  const targetN = closed
    ? clamp(Math.max(minPoints, Math.min(maxPoints, smoothed.length)), minPoints, maxPoints)
    : clamp(Math.max(Math.min(smoothed.length, maxPoints), Math.min(minPoints, smoothed.length)), 4, maxPoints);
  const resampled =
    smoothed.length > targetN || (closed && smoothed.length < minPoints)
      ? resamplePreserveCorners(smoothed, closed, closed ? Math.max(targetN, 20) : Math.max(targetN, 12), preserveCornersDeg)
      : smoothed;

  // Normalize into centered local space (`max(width, height) == 1.0`, `+Y` up).
  let xy = new Float32Array(resampled.length * 2);
  let count = resampled.length;
  for (let i = 0; i < count; i++) {
    xy[i * 2] = (resampled[i].x - rawBounds.cx) / rawBounds.scale;
    xy[i * 2 + 1] = (resampled[i].y - rawBounds.cy) / rawBounds.scale;
  }

  // Ensure CCW winding and simple polygon safety for closed drawings.
  if (closed && count >= 3) {
    // Strip coincident consecutive vertices after normalization.
    const cleanXY: number[] = [];
    for (let i = 0; i < count; i++) {
      const x = xy[i * 2];
      const y = xy[i * 2 + 1];
      if (cleanXY.length === 0 || Math.hypot(x - cleanXY[cleanXY.length - 2], y - cleanXY[cleanXY.length - 1]) > 1e-4) {
        cleanXY.push(x, y);
      }
    }
    if (
      cleanXY.length >= 6 &&
      Math.hypot(cleanXY[0] - cleanXY[cleanXY.length - 2], cleanXY[1] - cleanXY[cleanXY.length - 1]) <= 1e-4
    ) {
      cleanXY.pop();
      cleanXY.pop();
    }
    xy = new Float32Array(cleanXY);
    count = xy.length >> 1;

    if (count >= 4 && hasAnySelfIntersection(xy, count)) {
      xy = convexHullCCW(xy, count);
      count = xy.length >> 1;
    }

    if (polygonSignedArea(xy, count) < 0) {
      const rev = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        rev[i * 2] = xy[(count - 1 - i) * 2];
        rev[i * 2 + 1] = xy[(count - 1 - i) * 2 + 1];
      }
      xy = rev;
    }
  }

  // Map extra inner strokes (cat eyes, whiskers, smile, stripes) into the exact same normalized frame.
  const innerStrokes: LocalStroke[] = [];
  if (opts.innerStrokes) {
    for (const s of opts.innerStrokes) {
      const d = dedupe(s, flipY, rawBounds.scale * 0.005);
      if (d.length < 1) continue;
      const arr = new Float32Array(d.length * 2);
      for (let i = 0; i < d.length; i++) {
        arr[i * 2] = (d[i].x - rawBounds.cx) / rawBounds.scale;
        arr[i * 2 + 1] = (d[i].y - rawBounds.cy) / rawBounds.scale;
      }
      innerStrokes.push({ points: arr, count: d.length });
    }
  }

  const bounds = computeBoundsFlat(xy, count);
  const aspectRatio = Math.max(bounds.width, bounds.height) / Math.max(Math.min(bounds.width, bounds.height), EPS);

  // Measure geometric descriptors.
  let normLen = 0;
  const segs = closed ? count : count - 1;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % count;
    normLen += Math.hypot(xy[j * 2] - xy[i * 2], xy[j * 2 + 1] - xy[i * 2 + 1]);
  }
  const chordDx = xy[(count - 1) * 2] - xy[0];
  const chordDy = xy[(count - 1) * 2 + 1] - xy[1];
  const chordLen = Math.hypot(chordDx, chordDy);
  const straightness = closed ? 0 : chordLen / Math.max(normLen, EPS);
  const lineAngle = Math.atan2(chordDy, chordDx);

  let maxLineDev = 0;
  if (!closed && chordLen > EPS) {
    const nx = -chordDy / chordLen;
    const ny = chordDx / chordLen;
    for (let i = 0; i < count; i++) {
      const dev = Math.abs((xy[i * 2] - xy[0]) * nx + (xy[i * 2 + 1] - xy[1]) * ny);
      if (dev > maxLineDev) maxLineDev = dev;
    }
  }
  const lineDeviation = chordLen > EPS ? maxLineDev / chordLen : 1;

  const signedArea = closed ? polygonSignedArea(xy, count) : 0;
  const absArea = Math.abs(signedArea);
  const circularity = closed ? clamp((4 * Math.PI * absArea) / Math.max(normLen * normLen, EPS), 0, 1.2) : 0;

  let radialVariance = 1;
  if (closed && count >= 3) {
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < count; i++) {
      cx += xy[i * 2];
      cy += xy[i * 2 + 1];
    }
    cx /= count;
    cy /= count;
    let rSum = 0;
    for (let i = 0; i < count; i++) rSum += Math.hypot(xy[i * 2] - cx, xy[i * 2 + 1] - cy);
    const rMean = Math.max(rSum / count, EPS);
    let varSum = 0;
    for (let i = 0; i < count; i++) {
      const d = Math.hypot(xy[i * 2] - cx, xy[i * 2 + 1] - cy) - rMean;
      varSum += d * d;
    }
    radialVariance = Math.sqrt(varSum / count) / rMean;
  }

  const { sharpCorners, zigzagCorners, zigzagAmplitude } = measureCorners(xy, count, closed);

  // Classify into the 4 requested shapes.
  let kind: DrawingShapeKind;
  let confidence: number;
  if (closed) {
    const looksCircular =
      circularity >= 0.72 &&
      radialVariance <= 0.16 &&
      aspectRatio <= 1.55 &&
      sharpCorners <= 2;
    if (looksCircular) {
      kind = 'circle';
      confidence = clamp(0.65 + (1 - radialVariance * 3) * 0.25 + (circularity - 0.7) * 0.35, 0.55, 0.99);
    } else {
      kind = 'closed_free';
      confidence = clamp(0.7 + Math.min(sharpCorners, 5) * 0.04 + Math.min(radialVariance, 0.5) * 0.2, 0.65, 0.98);
    }
  } else {
    if (zigzagCorners >= 2 && zigzagAmplitude >= 0.11 && straightness < 0.86) {
      kind = 'zigzag';
      confidence = clamp(0.62 + Math.min(zigzagCorners - 1, 5) * 0.07 + Math.min(zigzagAmplitude, 0.6) * 0.2, 0.6, 0.98);
    } else if (straightness >= 0.84 && lineDeviation <= 0.16) {
      kind = 'line';
      confidence = clamp(0.6 + (straightness - 0.8) * 1.8, 0.6, 0.99);
    } else if (zigzagCorners >= 2 && zigzagAmplitude >= 0.08) {
      kind = 'zigzag';
      confidence = clamp(0.55 + Math.min(zigzagCorners, 4) * 0.07, 0.55, 0.9);
    } else {
      // Open curve that loops broadly around becomes a soft closed free shape.
      kind = 'closed_free';
      confidence = 0.52;
    }
  }

  return {
    kind,
    confidence,
    closed: kind === 'circle' || kind === 'closed_free',
    points: xy,
    pointCount: count,
    innerStrokes,
    rawBounds,
    bounds,
    details: {
      rawLength: openLen,
      straightness,
      lineAngle,
      lineDeviation,
      circularity,
      radialVariance,
      aspectRatio,
      zigzagCorners,
      zigzagAmplitude,
      signedArea,
      sharpCorners,
    },
  };
}

/** Generate a gently hand-wobbled closed circle stroke (for tests & preset shield). */
export function makeCircleStroke(count = 28, radius = 0.44, wobble = 0.018): StrokePoint[] {
  const out: StrokePoint[] = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = radius * (1 + wobble * Math.sin(a * 3 + 0.5) + wobble * 0.6 * Math.cos(a * 5 - 0.8));
    out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  out.push({ x: out[0].x, y: out[0].y });
  return out;
}

/**
 * A child's crooked drawing of a cat (`closed_free`): asymmetric pointy ears, slightly lopsided
 * round head, stubby little tail bump, uneven paws, plus inner crayon strokes for eyes, nose,
 * wobbly smile, crooked whiskers, and belly stripes.
 */
export const CROOKED_CAT_DRAWING: DrawingPreset = {
  id: 'crooked-cat',
  label: 'Crooked cat',
  expectedKind: 'closed_free',
  fillColor: '#f5c78e',
  inkColor: '#2a2029',
  accentColor: '#e98d7b',
  thickness: 0.24,
  stroke: [
    // Start near bottom-left paw, walk CCW around belly, right side, crooked tail, ears, head.
    { x: -0.26, y: -0.45 },
    { x: -0.14, y: -0.47 },
    { x: -0.08, y: -0.37 },
    { x: 0.05, y: -0.39 },
    { x: 0.11, y: -0.47 },
    { x: 0.24, y: -0.45 },
    { x: 0.28, y: -0.34 },
    // Tail sticking crookedly out right
    { x: 0.36, y: -0.32 },
    { x: 0.48, y: -0.21 },
    { x: 0.47, y: -0.11 },
    { x: 0.38, y: -0.12 },
    { x: 0.32, y: -0.22 },
    // Right cheek rising into bigger right ear
    { x: 0.35, y: -0.04 },
    { x: 0.36, y: 0.12 },
    { x: 0.30, y: 0.24 },
    { x: 0.34, y: 0.48 }, // tall crooked right ear tip
    { x: 0.16, y: 0.33 },
    // Dip across forehead (slightly tilted!)
    { x: 0.02, y: 0.35 },
    { x: -0.12, y: 0.31 },
    { x: -0.29, y: 0.44 }, // shorter stubbier left ear tip
    { x: -0.31, y: 0.21 },
    // Plump left cheek down to left paw
    { x: -0.38, y: 0.07 },
    { x: -0.34, y: -0.11 },
    { x: -0.35, y: -0.28 },
    { x: -0.31, y: -0.41 },
    { x: -0.26, y: -0.45 },
  ],
  innerStrokes: [
    // Left eye (slightly bigger & higher than right!)
    [
      { x: -0.14, y: 0.13 },
      { x: -0.17, y: 0.17 },
      { x: -0.13, y: 0.20 },
      { x: -0.09, y: 0.16 },
      { x: -0.14, y: 0.13 },
    ],
    // Right eye
    [
      { x: 0.11, y: 0.12 },
      { x: 0.08, y: 0.16 },
      { x: 0.12, y: 0.18 },
      { x: 0.15, y: 0.15 },
      { x: 0.11, y: 0.12 },
    ],
    // Triangle nose
    [
      { x: -0.03, y: 0.06 },
      { x: 0.04, y: 0.07 },
      { x: 0.00, y: 0.01 },
      { x: -0.03, y: 0.06 },
    ],
    // Wobbly smile
    [
      { x: -0.10, y: -0.02 },
      { x: -0.04, y: -0.07 },
      { x: 0.00, y: 0.01 },
      { x: 0.05, y: -0.08 },
      { x: 0.12, y: -0.01 },
    ],
    // Left whiskers
    [
      { x: -0.19, y: 0.05 },
      { x: -0.34, y: 0.09 },
    ],
    [
      { x: -0.20, y: 0.01 },
      { x: -0.33, y: -0.02 },
    ],
    // Right whiskers
    [
      { x: 0.18, y: 0.06 },
      { x: 0.34, y: 0.10 },
    ],
    [
      { x: 0.19, y: 0.01 },
      { x: 0.32, y: -0.03 },
    ],
    // Belly swirl / tabby stripes
    [
      { x: -0.14, y: -0.22 },
      { x: 0.00, y: -0.19 },
      { x: 0.12, y: -0.23 },
    ],
    [
      { x: -0.10, y: -0.29 },
      { x: 0.04, y: -0.27 },
    ],
    // Inner ear triangles
    [
      { x: -0.27, y: 0.27 },
      { x: -0.26, y: 0.37 },
      { x: -0.18, y: 0.29 },
    ],
    [
      { x: 0.21, y: 0.29 },
      { x: 0.29, y: 0.40 },
      { x: 0.29, y: 0.25 },
    ],
  ],
};

/** Hand-drawn circle shield preset (`circle`). */
export const CIRCLE_DRAWING: DrawingPreset = {
  id: 'shield-circle',
  label: 'Circle shield',
  expectedKind: 'circle',
  fillColor: '#88c5e3',
  inkColor: '#212b38',
  accentColor: '#f7df8b',
  thickness: 0.22,
  stroke: makeCircleStroke(30, 0.45, 0.025),
  innerStrokes: [
    makeCircleStroke(18, 0.24, 0.03),
    [
      { x: -0.12, y: 0.0 },
      { x: 0.0, y: 0.14 },
      { x: 0.12, y: 0.0 },
      { x: 0.0, y: -0.14 },
      { x: -0.12, y: 0.0 },
    ],
  ],
};

/** Hand-drawn zigzag lightning bolt preset (`zigzag`). */
export const ZIGZAG_DRAWING: DrawingPreset = {
  id: 'bolt-zigzag',
  label: 'Zigzag bolt',
  expectedKind: 'zigzag',
  fillColor: '#f8da6d',
  inkColor: '#362a16',
  accentColor: '#f09454',
  thickness: 0.12,
  stroke: [
    { x: -0.44, y: 0.28 },
    { x: -0.22, y: 0.08 },
    { x: -0.14, y: 0.22 },
    { x: 0.08, y: -0.06 },
    { x: 0.18, y: 0.10 },
    { x: 0.44, y: -0.26 },
  ],
};

/** Hand-drawn wobbly line / wand preset (`line`). */
export const LINE_DRAWING: DrawingPreset = {
  id: 'wand-line',
  label: 'Line wand',
  expectedKind: 'line',
  fillColor: '#e99eb4',
  inkColor: '#36212a',
  accentColor: '#f7df8b',
  thickness: 0.11,
  stroke: [
    { x: -0.46, y: -0.24 },
    { x: -0.28, y: -0.14 },
    { x: -0.09, y: -0.03 },
    { x: 0.10, y: 0.05 },
    { x: 0.28, y: 0.16 },
    { x: 0.46, y: 0.24 },
  ],
};

export const DRAWING_PRESETS: readonly DrawingPreset[] = [
  CROOKED_CAT_DRAWING,
  CIRCLE_DRAWING,
  ZIGZAG_DRAWING,
  LINE_DRAWING,
];
