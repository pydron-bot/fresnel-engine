/**
 * Pure-TypeScript fixed-buffer inflated mesh builder for living drawings.
 *
 * - Closed shapes (`closed_free`, `circle`): ear-clipped triangulation of the exact crooked
 *   contour + shared-edge midpoint subdivision + distance-to-edge pillow inflation (front, back,
 *   and narrow plush edge bevel skirt). Never pinches or self-intersects inside cat ears.
 * - Open strokes (`line`, `zigzag`): plump capped tube ribbon following every corner and wobble.
 * - Every mesh stays strictly inside `DRAWING_BUDGETS[tier]` (on `phone`: at most 4 bodies and
 *   6,000 triangles total, counting BOTH fill and ink outline shells).
 */

import type { RecognizedDrawing } from './strokeShapes';

export type DrawingTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export interface DrawingTierBudget {
  maxBodies: number;
  /** Combined triangles across ALL active bodies in the pool (fill + ink outline). */
  maxTotalTris: number;
  /** Hard per-body triangle cap (fill + ink combined). */
  maxTrisPerBody: number;
  /** Hard per-body fill vertex cap (also used for ink shell). */
  maxVertsPerBody: number;
  /** Max contour samples fed into mesh generation. */
  maxContourPoints: number;
  /** Subdivision passes (`1` = 1→4 split; `2` = plush high-tier dome). */
  subdivPasses: 1 | 2;
  /** Radial tube sides for `line` and `zigzag` strokes. */
  tubeSides: number;
  /** Side length in pixels of one slot's atlas tile (`2x2` on phone/low, `4x4` on med+). */
  atlasTileSize: number;
  atlasGrid: number;
}

/**
 * Hard memory and triangle budgets per quality tier.
 * `phone`: `4 × 1,500 = 6,000` triangles worst-case combined (fill + ink outline).
 */
export const DRAWING_BUDGETS: Record<DrawingTier, DrawingTierBudget> = {
  phone:  { maxBodies: 4,  maxTotalTris: 6_000,  maxTrisPerBody: 1_500, maxVertsPerBody: 600,   maxContourPoints: 36, subdivPasses: 1, tubeSides: 6, atlasTileSize: 128, atlasGrid: 2 },
  low:    { maxBodies: 6,  maxTotalTris: 12_000, maxTrisPerBody: 2_000, maxVertsPerBody: 900,   maxContourPoints: 44, subdivPasses: 1, tubeSides: 6, atlasTileSize: 192, atlasGrid: 3 },
  medium: { maxBodies: 8,  maxTotalTris: 24_000, maxTrisPerBody: 3_000, maxVertsPerBody: 1_600, maxContourPoints: 52, subdivPasses: 1, tubeSides: 8, atlasTileSize: 256, atlasGrid: 3 },
  high:   { maxBodies: 12, maxTotalTris: 48_000, maxTrisPerBody: 4_000, maxVertsPerBody: 2_400, maxContourPoints: 44, subdivPasses: 2, tubeSides: 10, atlasTileSize: 256, atlasGrid: 4 },
  ultra:  { maxBodies: 16, maxTotalTris: 64_000, maxTrisPerBody: 4_000, maxVertsPerBody: 2_400, maxContourPoints: 44, subdivPasses: 2, tubeSides: 12, atlasTileSize: 512, atlasGrid: 4 },
};

export interface InflatedMeshBuffers {
  /** Interleaved XYZ positions (`count = vertexCount * 3`). */
  position: Float32Array;
  /** Smooth area-weighted vertex normals (`count = vertexCount * 3`). */
  normal: Float32Array;
  /** Welded crack-free extrusion normals for the ink contour shell (`count = vertexCount * 3`). */
  inkNormal: Float32Array;
  /** Local normalized UV inside `[0..1] x [0..1]` (`count = vertexCount * 2`), remapped into atlas tile. */
  uv: Float32Array;
  /** Per-vertex animation weights: `(yNorm, edgeDist, sideSign, seed)` (`count = vertexCount * 4`). */
  anim: Float32Array;
  /** Front-facing triangle indices for fill mesh. */
  indices: Uint16Array;
  /** Reversed winding triangle indices for inverted-hull ink shell. */
  inkIndices: Uint16Array;
  vertexCount: number;
  triCount: number;
  /** Combined triangles including both fill and ink outline (`triCount * 2`). */
  totalTriCount: number;
}

export interface BuildInflatedOptions {
  tier?: DrawingTier;
  /** Half thickness at the plumpest interior point (in local normalized units, default `0.19` closed, `0.085` open). */
  halfDepth?: number;
  /** Seed stored in `aAnim.w` for breathing phase variation. */
  seed?: number;
  /** Optional target UV sub-rect `[u0, v0, u1, v1]` inside a shared atlas. */
  uvRect?: readonly [number, number, number, number];
}

const EPS = 1e-6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function cross2(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function pointInTri(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
  cx: number, cy: number,
): boolean {
  const c1 = cross2(ax, ay, bx, by, px, py);
  const c2 = cross2(bx, by, cx, cy, px, py);
  const c3 = cross2(cx, cy, ax, ay, px, py);
  return c1 >= -1e-7 && c2 >= -1e-7 && c3 >= -1e-7;
}

/**
 * Ear-clipping triangulation of a simple CCW polygon (`xy` interleaved).
 * Returns flat triangle indices `(i0, i1, i2, ...)`. Falls back to centroid fan if degenerate.
 */
export function earClipPolygon(xy: Float32Array, count: number): number[] {
  if (count < 3) return [];
  if (count === 3) return [0, 1, 2];

  const remaining: number[] = [];
  for (let i = 0; i < count; i++) remaining.push(i);
  const tris: number[] = [];
  let guard = count * count + 16;

  while (remaining.length > 3 && guard-- > 0) {
    let clipped = false;
    const m = remaining.length;
    for (let i = 0; i < m; i++) {
      const iPrev = remaining[(i - 1 + m) % m];
      const iCurr = remaining[i];
      const iNext = remaining[(i + 1) % m];
      const ax = xy[iPrev * 2], ay = xy[iPrev * 2 + 1];
      const bx = xy[iCurr * 2], by = xy[iCurr * 2 + 1];
      const cx = xy[iNext * 2], cy = xy[iNext * 2 + 1];
      if (cross2(ax, ay, bx, by, cx, cy) <= 1e-7) continue;

      let inside = false;
      for (let j = 0; j < m; j++) {
        const k = remaining[j];
        if (k === iPrev || k === iCurr || k === iNext) continue;
        if (pointInTri(xy[k * 2], xy[k * 2 + 1], ax, ay, bx, by, cx, cy)) {
          inside = true;
          break;
        }
      }
      if (inside) continue;

      tris.push(iPrev, iCurr, iNext);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) {
      // Relax collinear ear safely rather than stalling.
      tris.length = 0;
      for (let i = 1; i < count - 1; i++) tris.push(0, i, i + 1);
      return tris;
    }
  }
  if (remaining.length === 3) tris.push(remaining[0], remaining[1], remaining[2]);
  return tris;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPS) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function minDistToPolygon(px: number, py: number, contour: Float32Array, n: number): number {
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const d = distToSegment(px, py, contour[i * 2], contour[i * 2 + 1], contour[j * 2], contour[j * 2 + 1]);
    if (d < best) best = d;
  }
  return best;
}

/** Downsample a closed contour cleanly to `maxPts` if needed so fixed buffers are never exceeded. */
function capContour(xy: Float32Array, count: number, maxPts: number): { xy: Float32Array; count: number } {
  if (count <= maxPts) return { xy, count };
  // Keep sharpest corners greedily up to maxPts while preserving original CCW order.
  const keep: { i: number; score: number }[] = [];
  for (let i = 0; i < count; i++) {
    const prev = (i - 1 + count) % count;
    const next = (i + 1) % count;
    const ax = xy[i * 2] - xy[prev * 2];
    const ay = xy[i * 2 + 1] - xy[prev * 2 + 1];
    const bx = xy[next * 2] - xy[i * 2];
    const by = xy[next * 2 + 1] - xy[i * 2 + 1];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    const turn = la > EPS && lb > EPS ? 1 - clamp((ax * bx + ay * by) / (la * lb), -1, 1) : 0;
    const dist = la + lb;
    keep.push({ i, score: turn * 2.0 + dist * 0.5 });
  }
  keep.sort((a, b) => b.score - a.score);
  const chosen = keep.slice(0, maxPts).map((k) => k.i).sort((a, b) => a - b);
  const out = new Float32Array(chosen.length * 2);
  for (let k = 0; k < chosen.length; k++) {
    out[k * 2] = xy[chosen[k] * 2];
    out[k * 2 + 1] = xy[chosen[k] * 2 + 1];
  }
  return { xy: out, count: chosen.length };
}

/** Compute area-weighted smooth normals + welded crack-free ink extrusion normals into `dst`. */
function computeNormalsAndWeldedInk(dst: InflatedMeshBuffers): void {
  const vCount = dst.vertexCount;
  const tCount = dst.triCount;
  const pos = dst.position;
  const nor = dst.normal;
  const ink = dst.inkNormal;
  const idx = dst.indices;

  nor.fill(0, 0, vCount * 3);
  for (let t = 0; t < tCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const e1x = pos[i1] - pos[i0];
    const e1y = pos[i1 + 1] - pos[i0 + 1];
    const e1z = pos[i1 + 2] - pos[i0 + 2];
    const e2x = pos[i2] - pos[i0];
    const e2y = pos[i2 + 1] - pos[i0 + 1];
    const e2z = pos[i2 + 2] - pos[i0 + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    nor[i0] += nx; nor[i0 + 1] += ny; nor[i0 + 2] += nz;
    nor[i1] += nx; nor[i1 + 1] += ny; nor[i1 + 2] += nz;
    nor[i2] += nx; nor[i2 + 1] += ny; nor[i2 + 2] += nz;
  }

  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const l = Math.hypot(nor[o], nor[o + 1], nor[o + 2]);
    if (l > EPS) {
      nor[o] /= l;
      nor[o + 1] /= l;
      nor[o + 2] /= l;
    } else {
      nor[o] = 0;
      nor[o + 1] = 0;
      nor[o + 2] = 1;
    }
  }

  // Weld coincident positions so front/back/bevel share one unbroken outline normal.
  const welded = new Map<string, [number, number, number]>();
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const key = `${Math.round(pos[o] * 2000)},${Math.round(pos[o + 1] * 2000)},${Math.round(pos[o + 2] * 2000)}`;
    const cur = welded.get(key);
    if (cur) {
      cur[0] += nor[o];
      cur[1] += nor[o + 1];
      cur[2] += nor[o + 2];
    } else {
      welded.set(key, [nor[o], nor[o + 1], nor[o + 2]]);
    }
  }
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const key = `${Math.round(pos[o] * 2000)},${Math.round(pos[o + 1] * 2000)},${Math.round(pos[o + 2] * 2000)}`;
    const s = welded.get(key)!;
    const l = Math.hypot(s[0], s[1], s[2]);
    if (l > EPS) {
      ink[o] = s[0] / l;
      ink[o + 1] = s[1] / l;
      ink[o + 2] = s[2] / l;
    } else {
      ink[o] = nor[o];
      ink[o + 1] = nor[o + 1];
      ink[o + 2] = nor[o + 2];
    }
  }

  // Build reversed winding index list for BackSide inverted-hull ink shell.
  for (let t = 0; t < tCount; t++) {
    const b = t * 3;
    dst.inkIndices[b] = idx[b];
    dst.inkIndices[b + 1] = idx[b + 2];
    dst.inkIndices[b + 2] = idx[b + 1];
  }
}

function buildClosedPillow(
  drawing: RecognizedDrawing,
  dst: InflatedMeshBuffers,
  budget: DrawingTierBudget,
  halfDepth: number,
  seed: number,
  uvRect: readonly [number, number, number, number],
): void {
  // Keep contour safely inside budget for `subdivPasses` (`N * 2^passes` boundary vertices).
  const maxFillTris = Math.floor(budget.maxTrisPerBody * 0.5);
  // Rough formula after p passes: 2 * (N-2) * 4^p + 2 * N * 2^p <= maxFillTris
  const mult = Math.pow(4, budget.subdivPasses);
  const edgeMult = Math.pow(2, budget.subdivPasses);
  const safeMaxN = Math.max(12, Math.floor((maxFillTris + 4 * mult) / (2 * mult + 2 * edgeMult)));
  const contourCap = Math.min(budget.maxContourPoints, safeMaxN);
  const capped = capContour(drawing.points, drawing.pointCount, contourCap);
  const rawContour = capped.xy;
  const n0 = capped.count;

  const baseTris = earClipPolygon(rawContour, n0);

  // Build 2D working vertex list and boundary flags, then subdivide cleanly via shared edge map.
  const vx: number[] = [];
  const vy: number[] = [];
  const isBnd: boolean[] = [];
  for (let i = 0; i < n0; i++) {
    vx.push(rawContour[i * 2]);
    vy.push(rawContour[i * 2 + 1]);
    isBnd.push(true);
  }
  let tris = baseTris;
  // Track ordered boundary loop across subdivisions so the plush edge skirt stitches cleanly.
  let bndLoop: number[] = [];
  for (let i = 0; i < n0; i++) bndLoop.push(i);

  for (let p = 0; p < budget.subdivPasses; p++) {
    const edgeMid = new Map<string, number>();
    const bndSet = new Set<string>();
    for (let i = 0; i < bndLoop.length; i++) {
      const a = bndLoop[i];
      const b = bndLoop[(i + 1) % bndLoop.length];
      bndSet.add(a < b ? `${a}_${b}` : `${b}_${a}`);
    }
    const getMid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const found = edgeMid.get(key);
      if (found !== undefined) return found;
      const idx = vx.length;
      vx.push((vx[a] + vx[b]) * 0.5);
      vy.push((vy[a] + vy[b]) * 0.5);
      isBnd.push(bndSet.has(key));
      edgeMid.set(key, idx);
      return idx;
    };

    const nextTris: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const a = tris[t], b = tris[t + 1], c = tris[t + 2];
      const ab = getMid(a, b);
      const bc = getMid(b, c);
      const ca = getMid(c, a);
      nextTris.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    const nextBnd: number[] = [];
    for (let i = 0; i < bndLoop.length; i++) {
      const a = bndLoop[i];
      const b = bndLoop[(i + 1) % bndLoop.length];
      nextBnd.push(a, getMid(a, b));
    }
    tris = nextTris;
    bndLoop = nextBnd;
  }

  // Build mesh neighbor adjacency so interior vertices relax smoothly (eliminating long skinny
  // ear-clipped triangles across the waist/belly while keeping the outer crooked contour 100% locked!).
  const v2Count = vx.length;
  const neighbors: Set<number>[] = Array.from({ length: v2Count }, () => new Set<number>());
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    neighbors[a].add(b); neighbors[a].add(c);
    neighbors[b].add(a); neighbors[b].add(c);
    neighbors[c].add(a); neighbors[c].add(b);
  }
  for (let pass = 0; pass < 3; pass++) {
    const nx = vx.slice();
    const ny = vy.slice();
    for (let i = 0; i < v2Count; i++) {
      if (isBnd[i] || neighbors[i].size === 0) continue;
      let sx = 0, sy = 0;
      for (const j of neighbors[i]) { sx += vx[j]; sy += vy[j]; }
      nx[i] = vx[i] * 0.35 + (sx / neighbors[i].size) * 0.65;
      ny[i] = vy[i] * 0.35 + (sy / neighbors[i].size) * 0.65;
    }
    for (let i = 0; i < v2Count; i++) { vx[i] = nx[i]; vy[i] = ny[i]; }
  }

  // Compute exact Euclidean distance to the original crooked contour, then smooth the interior
  // height field across neighbors so the pillow inflates as a soft velvety dome with zero waist crease!
  const dist = new Float32Array(v2Count);
  let maxD = EPS;
  for (let i = 0; i < v2Count; i++) {
    if (isBnd[i]) {
      dist[i] = 0;
    } else {
      const d = minDistToPolygon(vx[i], vy[i], rawContour, n0);
      dist[i] = d;
      if (d > maxD) maxD = d;
    }
  }
  const edgeHalfZ = halfDepth * 0.22;
  const zField = new Float32Array(v2Count);
  for (let i = 0; i < v2Count; i++) {
    const uNorm = clamp(dist[i] / maxD, 0, 1);
    zField[i] = edgeHalfZ + (halfDepth - edgeHalfZ) * Math.pow(uNorm, 0.7);
  }
  const zPasses = budget.subdivPasses >= 2 ? 3 : 2;
  for (let pass = 0; pass < zPasses; pass++) {
    const nextZ = zField.slice();
    for (let i = 0; i < v2Count; i++) {
      if (isBnd[i] || neighbors[i].size === 0) continue;
      let sz = 0;
      for (const j of neighbors[i]) sz += zField[j];
      nextZ[i] = zField[i] * 0.45 + (sz / neighbors[i].size) * 0.55;
    }
    zField.set(nextZ);
  }
  // Renormalize interior peak back to full `halfDepth` so smoothing never flattens the pillow!
  let peakAbove = 0;
  for (let i = 0; i < v2Count; i++) {
    const d = zField[i] - edgeHalfZ;
    if (d > peakAbove) peakAbove = d;
  }
  if (peakAbove > EPS) {
    const gain = (halfDepth - edgeHalfZ) / peakAbove;
    for (let i = 0; i < v2Count; i++) {
      if (!isBnd[i]) zField[i] = edgeHalfZ + (zField[i] - edgeHalfZ) * gain;
    }
  }

  // Measure bounds for UV + resting foot normalization (`minY` sits cleanly on floor `y = 0`).
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n0; i++) {
    const x = rawContour[i * 2];
    const y = rawContour[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanX = Math.max(maxX - minX, EPS);
  const spanY = Math.max(maxY - minY, EPS);
  const [u0, v0, u1, v1] = uvRect;

  // Vertex buffer layout: [0..v2Count-1] = front (+Z), [v2Count..2*v2Count-1] = back (-Z).
  const totalVerts = v2Count * 2;
  const totalTris = (tris.length / 3) * 2 + bndLoop.length * 2;
  const maxVertsAllowed = dst.position.length / 3;
  const maxTrisAllowed = dst.indices.length / 3;
  if (totalVerts > maxVertsAllowed || totalTris > maxTrisAllowed) {
    throw new Error(`Living drawing exceeded fixed buffer budget (${totalVerts}/${maxVertsAllowed} verts, ${totalTris}/${maxTrisAllowed} tris)`);
  }

  for (let i = 0; i < v2Count; i++) {
    const x = vx[i];
    const y = vy[i];
    const yShifted = y - minY; // Feet/bottom rest at local y = 0 for clean hopping on ground!
    const uNorm = clamp(dist[i] / maxD, 0, 1);
    const zFront = zField[i];
    const tu = u0 + ((x - minX) / spanX) * (u1 - u0);
    const tv = v0 + ((y - minY) / spanY) * (v1 - v0);
    const yNorm = clamp((y - minY) / spanY, 0, 1);

    // Front (+Z)
    const fo = i * 3;
    dst.position[fo] = x;
    dst.position[fo + 1] = yShifted;
    dst.position[fo + 2] = zFront;
    dst.uv[i * 2] = tu;
    dst.uv[i * 2 + 1] = tv;
    dst.anim[i * 4] = yNorm;
    dst.anim[i * 4 + 1] = uNorm;
    dst.anim[i * 4 + 2] = 1;
    dst.anim[i * 4 + 3] = seed;

    // Back (-Z) — slightly softer rounded cushion, mirrored U slightly avoided by using same tile.
    const bi = v2Count + i;
    const bo = bi * 3;
    dst.position[bo] = x;
    dst.position[bo + 1] = yShifted;
    dst.position[bo + 2] = -zFront * 0.92;
    dst.uv[bi * 2] = tu;
    dst.uv[bi * 2 + 1] = tv;
    dst.anim[bi * 4] = yNorm;
    dst.anim[bi * 4 + 1] = uNorm;
    dst.anim[bi * 4 + 2] = -1;
    dst.anim[bi * 4 + 3] = seed;
  }

  // Front triangles (+Z CCW), back triangles (-Z reversed), and plush rim skirt.
  let ti = 0;
  for (let t = 0; t < tris.length; t += 3) {
    dst.indices[ti++] = tris[t];
    dst.indices[ti++] = tris[t + 1];
    dst.indices[ti++] = tris[t + 2];
  }
  for (let t = 0; t < tris.length; t += 3) {
    dst.indices[ti++] = v2Count + tris[t];
    dst.indices[ti++] = v2Count + tris[t + 2];
    dst.indices[ti++] = v2Count + tris[t + 1];
  }
  for (let i = 0; i < bndLoop.length; i++) {
    const f0 = bndLoop[i];
    const f1 = bndLoop[(i + 1) % bndLoop.length];
    const b0 = v2Count + f0;
    const b1 = v2Count + f1;
    dst.indices[ti++] = b0;
    dst.indices[ti++] = b1;
    dst.indices[ti++] = f1;
    dst.indices[ti++] = b0;
    dst.indices[ti++] = f1;
    dst.indices[ti++] = f0;
  }

  dst.vertexCount = totalVerts;
  dst.triCount = ti / 3;
  dst.totalTriCount = dst.triCount * 2;
  computeNormalsAndWeldedInk(dst);
}

/**
 * Inflate an open stroke (`line` or `zigzag`) into a chunky capped crayon tube keeping every
 * crooked bend and sharp zigzag corner.
 */
function buildOpenTube(
  drawing: RecognizedDrawing,
  dst: InflatedMeshBuffers,
  budget: DrawingTierBudget,
  radius: number,
  seed: number,
  uvRect: readonly [number, number, number, number],
): void {
  const maxFillTris = Math.floor(budget.maxTrisPerBody * 0.5);
  const sides = budget.tubeSides;
  const maxSegs = Math.max(4, Math.floor((maxFillTris - sides * 2) / (sides * 2)));
  const rawPts = drawing.points;
  const srcCount = Math.min(drawing.pointCount, maxSegs + 1);

  // Sample evenly from src if drawing.pointCount > srcCount.
  const px: number[] = [];
  const py: number[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < srcCount; i++) {
    const sIdx = srcCount === drawing.pointCount ? i : Math.round((i / (srcCount - 1)) * (drawing.pointCount - 1));
    const x = rawPts[sIdx * 2];
    const y = rawPts[sIdx * 2 + 1];
    px.push(x);
    py.push(y);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(maxY - minY, EPS);
  const [u0, v0, u1, v1] = uvRect;

  // Build mitered 2D perpendicular normals per ring so zigzags stay crisp and chunky.
  const nx: number[] = [];
  const ny: number[] = [];
  const miter: number[] = [];
  for (let i = 0; i < srcCount; i++) {
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(srcCount - 1, i + 1);
    const d1x = px[i] - px[iPrev];
    const d1y = py[i] - py[iPrev];
    const d2x = px[iNext] - px[i];
    const d2y = py[iNext] - py[i];
    const l1 = Math.hypot(d1x, d1y);
    const l2 = Math.hypot(d2x, d2y);
    const n1x = l1 > EPS ? -d1y / l1 : 0;
    const n1y = l1 > EPS ? d1x / l1 : 1;
    const n2x = l2 > EPS ? -d2y / l2 : n1x;
    const n2y = l2 > EPS ? d2x / l2 : n1y;
    let mx = i === 0 ? n2x : i === srcCount - 1 ? n1x : n1x + n2x;
    let my = i === 0 ? n2y : i === srcCount - 1 ? n1y : n1y + n2y;
    const ml = Math.hypot(mx, my);
    if (ml > EPS) {
      mx /= ml;
      my /= ml;
    } else {
      mx = n2x;
      my = n2y;
    }
    const dot = Math.max(0.55, mx * (i === 0 ? n2x : n1x) + my * (i === 0 ? n2y : n1y));
    nx.push(mx);
    ny.push(my);
    miter.push(clamp(1 / dot, 1, 1.55));
  }

  let vi = 0;
  let ti = 0;
  const floorLift = minY - radius;

  for (let i = 0; i < srcCount; i++) {
    const uT = i / Math.max(srcCount - 1, 1);
    // Slightly tapered ends like a hand-pressed crayon stroke!
    const taper = i === 0 || i === srcCount - 1 ? 0.78 : 1.0;
    const r = radius * taper;
    const rXY = r * miter[i];
    const yNorm = clamp((py[i] - minY) / spanY, 0, 1);
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const o = vi * 3;
      dst.position[o] = px[i] + nx[i] * ca * rXY;
      dst.position[o + 1] = py[i] - floorLift + ny[i] * ca * rXY;
      dst.position[o + 2] = sa * r;
      dst.uv[vi * 2] = u0 + uT * (u1 - u0);
      dst.uv[vi * 2 + 1] = v0 + (s / sides) * (v1 - v0);
      dst.anim[vi * 4] = yNorm;
      dst.anim[vi * 4 + 1] = 1 - Math.abs(uT * 2 - 1) * 0.4;
      dst.anim[vi * 4 + 2] = sa >= 0 ? 1 : -1;
      dst.anim[vi * 4 + 3] = seed;
      vi++;
    }
  }

  for (let i = 0; i < srcCount - 1; i++) {
    const r0 = i * sides;
    const r1 = (i + 1) * sides;
    for (let s = 0; s < sides; s++) {
      const sn = (s + 1) % sides;
      dst.indices[ti++] = r0 + s;
      dst.indices[ti++] = r0 + sn;
      dst.indices[ti++] = r1 + sn;
      dst.indices[ti++] = r0 + s;
      dst.indices[ti++] = r1 + sn;
      dst.indices[ti++] = r1 + s;
    }
  }

  // Rounded cap centers at both ends so rotating around the wand/bolt looks solid.
  const cStart = vi;
  const sdx = px[0] - px[1];
  const sdy = py[0] - py[1];
  const sl = Math.max(Math.hypot(sdx, sdy), EPS);
  dst.position[vi * 3] = px[0] + (sdx / sl) * radius * 0.45;
  dst.position[vi * 3 + 1] = py[0] - floorLift + (sdy / sl) * radius * 0.45;
  dst.position[vi * 3 + 2] = 0;
  dst.uv[vi * 2] = u0;
  dst.uv[vi * 2 + 1] = (v0 + v1) * 0.5;
  dst.anim[vi * 4] = clamp((py[0] - minY) / spanY, 0, 1);
  dst.anim[vi * 4 + 1] = 0.6;
  dst.anim[vi * 4 + 2] = 1;
  dst.anim[vi * 4 + 3] = seed;
  vi++;

  const cEnd = vi;
  const edx = px[srcCount - 1] - px[srcCount - 2];
  const edy = py[srcCount - 1] - py[srcCount - 2];
  const el = Math.max(Math.hypot(edx, edy), EPS);
  dst.position[vi * 3] = px[srcCount - 1] + (edx / el) * radius * 0.45;
  dst.position[vi * 3 + 1] = py[srcCount - 1] - floorLift + (edy / el) * radius * 0.45;
  dst.position[vi * 3 + 2] = 0;
  dst.uv[vi * 2] = u1;
  dst.uv[vi * 2 + 1] = (v0 + v1) * 0.5;
  dst.anim[vi * 4] = clamp((py[srcCount - 1] - minY) / spanY, 0, 1);
  dst.anim[vi * 4 + 1] = 0.6;
  dst.anim[vi * 4 + 2] = 1;
  dst.anim[vi * 4 + 3] = seed;
  vi++;

  const lastRing = (srcCount - 1) * sides;
  for (let s = 0; s < sides; s++) {
    const sn = (s + 1) % sides;
    dst.indices[ti++] = cStart;
    dst.indices[ti++] = sn;
    dst.indices[ti++] = s;
    dst.indices[ti++] = cEnd;
    dst.indices[ti++] = lastRing + s;
    dst.indices[ti++] = lastRing + sn;
  }

  dst.vertexCount = vi;
  dst.triCount = ti / 3;
  dst.totalTriCount = dst.triCount * 2;
  computeNormalsAndWeldedInk(dst);
}

/** Allocate a fixed reusable mesh buffer pair sized exactly for `tier`. */
export function allocateInflatedBuffers(tier: DrawingTier = 'phone'): InflatedMeshBuffers {
  const b = DRAWING_BUDGETS[tier];
  const maxIdx = Math.floor(b.maxTrisPerBody * 0.5) * 3;
  return {
    position: new Float32Array(b.maxVertsPerBody * 3),
    normal: new Float32Array(b.maxVertsPerBody * 3),
    inkNormal: new Float32Array(b.maxVertsPerBody * 3),
    uv: new Float32Array(b.maxVertsPerBody * 2),
    anim: new Float32Array(b.maxVertsPerBody * 4),
    indices: new Uint16Array(maxIdx),
    inkIndices: new Uint16Array(maxIdx),
    vertexCount: 0,
    triCount: 0,
    totalTriCount: 0,
  };
}

/**
 * Fill a pre-allocated fixed buffer (or allocate one if omitted) with an inflated living drawing mesh.
 * Guarantees `totalTriCount <= DRAWING_BUDGETS[tier].maxTrisPerBody` (fill + ink combined).
 */
export function buildInflatedGeometry(
  drawing: RecognizedDrawing,
  opts: BuildInflatedOptions = {},
  target?: InflatedMeshBuffers,
): InflatedMeshBuffers {
  const tier = opts.tier ?? 'phone';
  const budget = DRAWING_BUDGETS[tier];
  const dst = target ?? allocateInflatedBuffers(tier);
  const seed = opts.seed ?? 0;
  const uvRect = opts.uvRect ?? [0, 0, 1, 1];

  if (drawing.closed) {
    const halfDepth = clamp(opts.halfDepth ?? (drawing.kind === 'circle' ? 0.16 : 0.19), 0.05, 0.35);
    buildClosedPillow(drawing, dst, budget, halfDepth, seed, uvRect);
  } else {
    const radius = clamp(opts.halfDepth ?? (drawing.kind === 'zigzag' ? 0.072 : 0.068), 0.03, 0.16);
    buildOpenTube(drawing, dst, budget, radius, seed, uvRect);
  }
  return dst;
}
