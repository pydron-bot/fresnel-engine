/**
 * Zero-dependency 2D Constrained Delaunay Triangulation (segment splitting + Bowyer-Watson +
 * Sloan edge-flip constraint enforcement + ear-clipping fallback for simple polygons).
 * Replaces Blender's `mathutils.geometry.delaunay_2d_cdt` for the pure-TS vehicle surface trimmer.
 */

export type Pt2 = [number, number];
export type Tri = [number, number, number];

export interface CdtResult {
  pts: Pt2[];
  tris: Tri[];
  /** Edge label lookup keyed by `"min,max"`. */
  edgeLabels: Map<string, string>;
}

const edgeKey = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
const cross2 = (a: Pt2, b: Pt2, c: Pt2): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function circumContains(a: Pt2, b: Pt2, c: Pt2, p: Pt2): boolean {
  const ax = a[0] - p[0], ay = a[1] - p[1];
  const bx = b[0] - p[0], by = b[1] - p[1];
  const cx = c[0] - p[0], cy = c[1] - p[1];
  const det =
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay);
  // Assumes (a,b,c) is CCW.
  return det > 1e-13;
}

function segIntersectParam(a: Pt2, b: Pt2, c: Pt2, d: Pt2): [number, number] | null {
  const rx = b[0] - a[0], ry = b[1] - a[1];
  const sx = d[0] - c[0], sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) return null;
  const qpx = c[0] - a[0], qpy = c[1] - a[1];
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * ry - qpy * rx) / denom;
  if (t > 1e-7 && t < 1 - 1e-7 && u > 1e-7 && u < 1 - 1e-7) return [t, u];
  return null;
}

function strictSegCross(a: Pt2, b: Pt2, c: Pt2, d: Pt2): boolean {
  const o1 = cross2(a, b, c), o2 = cross2(a, b, d);
  const o3 = cross2(c, d, a), o4 = cross2(c, d, b);
  return ((o1 > 1e-11 && o2 < -1e-11) || (o1 < -1e-11 && o2 > 1e-11)) &&
    ((o3 > 1e-11 && o4 < -1e-11) || (o3 < -1e-11 && o4 > 1e-11));
}

function pointOnSegParam(p: Pt2, a: Pt2, b: Pt2, eps: number): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 < eps * eps) return -1;
  const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  if (t <= 1e-5 || t >= 1 - 1e-5) return -1;
  const px = a[0] + dx * t - p[0], py = a[1] + dy * t - p[1];
  return px * px + py * py <= eps * eps ? t : -1;
}

/**
 * Spatial-hashed point deduplication + planar straight-line graph splitting + Bowyer-Watson CDT
 * + Sloan constraint edge flipping.
 */
export function constrainedDelaunay(
  inputPts: Pt2[],
  inputEdges: [number, number][],
  inputLabels: string[],
  eps = 2e-5,
): CdtResult {
  // 1. Deduplicate points with a spatial grid hash.
  const pts: Pt2[] = [];
  const remap = new Int32Array(inputPts.length);
  const cell = Math.max(eps * 2, 1e-4);
  const buckets = new Map<string, number[]>();
  const getOrAdd = (x: number, y: number): number => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = buckets.get(`${gx + dx},${gy + dy}`);
        if (!list) continue;
        for (const idx of list) {
          const ox = pts[idx][0] - x, oy = pts[idx][1] - y;
          if (ox * ox + oy * oy <= eps * eps) return idx;
        }
      }
    }
    const id = pts.length;
    pts.push([x, y]);
    const key = `${gx},${gy}`;
    const list = buckets.get(key);
    if (list) list.push(id); else buckets.set(key, [id]);
    return id;
  };
  for (let i = 0; i < inputPts.length; i++) remap[i] = getOrAdd(inputPts[i][0], inputPts[i][1]);

  // 2. Collect unique constraint edges + split pairwise crossings (so trimmed curves form a planar graph!).
  interface Seg { a: number; b: number; label: string; }
  const segs: Seg[] = [];
  const seenSeg = new Set<string>();
  const pushSeg = (a: number, b: number, label: string) => {
    if (a === b) return;
    const k = edgeKey(a, b);
    if (seenSeg.has(k)) {
      if (label !== 'edge') {
        const ex = segs.find((s) => edgeKey(s.a, s.b) === k);
        if (ex && ex.label === 'edge') ex.label = label;
      }
      return;
    }
    seenSeg.add(k);
    segs.push({ a, b, label });
  };
  for (let i = 0; i < inputEdges.length; i++) {
    pushSeg(remap[inputEdges[i][0]], remap[inputEdges[i][1]], inputLabels[i] ?? 'edge');
  }

  // Split crossing segments (bounded passes to handle T-junctions & multi-crossings).
  const splitParams: number[][] = segs.map(() => []);
  for (let i = 0; i < segs.length; i++) {
    const si = segs[i];
    const ai = pts[si.a], bi = pts[si.b];
    const minIx = Math.min(ai[0], bi[0]) - eps, maxIx = Math.max(ai[0], bi[0]) + eps;
    const minIy = Math.min(ai[1], bi[1]) - eps, maxIy = Math.max(ai[1], bi[1]) + eps;
    for (let j = i + 1; j < segs.length; j++) {
      const sj = segs[j];
      if (si.a === sj.a || si.a === sj.b || si.b === sj.a || si.b === sj.b) continue;
      const aj = pts[sj.a], bj = pts[sj.b];
      if (Math.max(aj[0], bj[0]) < minIx || Math.min(aj[0], bj[0]) > maxIx ||
          Math.max(aj[1], bj[1]) < minIy || Math.min(aj[1], bj[1]) > maxIy) continue;
      const hit = segIntersectParam(ai, bi, aj, bj);
      if (hit) {
        const ix = ai[0] + (bi[0] - ai[0]) * hit[0];
        const iy = ai[1] + (bi[1] - ai[1]) * hit[0];
        const mid = getOrAdd(ix, iy);
        // Recompute exact params against current pts just in case mid snapped.
        const ti = pointOnSegParam(pts[mid], ai, bi, Math.max(eps * 4, 1e-4));
        const tj = pointOnSegParam(pts[mid], aj, bj, Math.max(eps * 4, 1e-4));
        if (ti > 0) splitParams[i].push(ti);
        if (tj > 0) splitParams[j].push(tj);
      }
    }
  }
  // Also split segments touched by existing constraint endpoints (T-junctions).
  const vertSet = new Set<number>();
  for (const s of segs) { vertSet.add(s.a); vertSet.add(s.b); }
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const a = pts[s.a], b = pts[s.b];
    const minX = Math.min(a[0], b[0]) - eps * 3, maxX = Math.max(a[0], b[0]) + eps * 3;
    const minY = Math.min(a[1], b[1]) - eps * 3, maxY = Math.max(a[1], b[1]) + eps * 3;
    for (const vid of vertSet) {
      if (vid === s.a || vid === s.b) continue;
      const p = pts[vid];
      if (p[0] < minX || p[0] > maxX || p[1] < minY || p[1] > maxY) continue;
      const t = pointOnSegParam(p, a, b, eps * 2.5);
      if (t > 0) splitParams[i].push(t);
    }
  }

  // Rebuild split planar constraint segments & edge label map.
  const finalSegs: Seg[] = [];
  const edgeLabels = new Map<string, string>();
  const addFinal = (a: number, b: number, label: string) => {
    if (a === b) return;
    const k = edgeKey(a, b);
    const prev = edgeLabels.get(k);
    if (!prev || (prev === 'edge' && label !== 'edge')) {
      edgeLabels.set(k, label);
      if (!prev) finalSegs.push({ a, b, label });
    }
  };
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const sp = splitParams[i];
    if (!sp.length) {
      addFinal(s.a, s.b, s.label);
    } else {
      sp.sort((x, y) => x - y);
      const a = pts[s.a], b = pts[s.b];
      const chain: number[] = [s.a];
      for (const t of sp) {
        const vid = getOrAdd(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
        if (vid !== chain[chain.length - 1] && vid !== s.b) chain.push(vid);
      }
      chain.push(s.b);
      for (let c = 0; c < chain.length - 1; c++) addFinal(chain[c], chain[c + 1], s.label);
    }
  }

  // 3. Bowyer-Watson unconstrained Delaunay triangulation (super-triangle outside all pts).
  const nReal = pts.length;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
  }
  const dx = Math.max(1, maxX - minX), dy = Math.max(1, maxY - minY);
  const midX = (minX + maxX) * 0.5, midY = (minY + maxY) * 0.5;
  const dm = Math.max(dx, dy) * 20;
  pts.push([midX - dm, midY - dm], [midX + dm, midY - dm], [midX, midY + dm * 1.4]);
  const s0 = nReal, s1 = nReal + 1, s2 = nReal + 2;

  let tris: Tri[] = [[s0, s1, s2]];
  // Shuffle insertion order deterministically for O(N log N) speed without worst-case spikes.
  const order = Array.from({ length: nReal }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor((Math.sin(i * 12.9898 + 78.233) * 43758.5453 % 1 + 1) % 1 * (i + 1));
    const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
  }

  // Use a simple incremental cavity rebuild (fast for ~1k–8k pts with bbox pre-check).
  const triCx = [midX];
  const triCy = [midY - dm * 0.1];
  const triR2 = [dm * dm * 10];

  const computeCircle = (a: number, b: number, c: number): [number, number, number] => {
    const pa = pts[a], pb = pts[b], pc = pts[c];
    const ax = pb[0] - pa[0], ay = pb[1] - pa[1];
    const bx = pc[0] - pa[0], by = pc[1] - pa[1];
    const d = 2 * (ax * by - ay * bx);
    if (Math.abs(d) < 1e-18) return [0, 0, Infinity];
    const al = ax * ax + ay * ay, bl = bx * bx + by * by;
    const ux = (by * al - ay * bl) / d;
    const uy = (ax * bl - bx * al) / d;
    return [pa[0] + ux, pa[1] + uy, ux * ux + uy * uy];
  };

  for (const pid of order) {
    const px = pts[pid][0], py = pts[pid][1];
    const bad: number[] = [];
    for (let t = 0; t < tris.length; t++) {
      const dx0 = px - triCx[t], dy0 = py - triCy[t];
      if (dx0 * dx0 + dy0 * dy0 < triR2[t] * (1 + 1e-9)) {
        const tr = tris[t];
        if (circumContains(pts[tr[0]], pts[tr[1]], pts[tr[2]], pts[pid])) bad.push(t);
      }
    }
    if (!bad.length) continue;
    const edgeCount = new Map<string, [number, number, number]>();
    for (const bi of bad) {
      const tr = tris[bi];
      for (let e = 0; e < 3; e++) {
        const u = tr[e], v = tr[(e + 1) % 3];
        const k = edgeKey(u, v);
        const cur = edgeCount.get(k);
        if (cur) cur[2]++; else edgeCount.set(k, [u, v, 1]);
      }
    }
    // Remove bad triangles (swap-pop from back).
    bad.sort((a, b) => b - a);
    for (const bi of bad) {
      const last = tris.length - 1;
      tris[bi] = tris[last]; triCx[bi] = triCx[last]; triCy[bi] = triCy[last]; triR2[bi] = triR2[last];
      tris.pop(); triCx.pop(); triCy.pop(); triR2.pop();
    }
    for (const [u, v, cnt] of edgeCount.values()) {
      if (cnt !== 1) continue;
      const cc = cross2(pts[u], pts[v], pts[pid]);
      const tri: Tri = cc >= 0 ? [u, v, pid] : [v, u, pid];
      const [cx, cy, r2] = computeCircle(tri[0], tri[1], tri[2]);
      tris.push(tri); triCx.push(cx); triCy.push(cy); triR2.push(r2);
    }
  }

  // 4. Enforce every constraint edge via Sloan flipping (fast local adjacency map!).
  const edgeToTris = new Map<string, number[]>();
  const linkTri = (ti: number) => {
    const tr = tris[ti];
    for (let e = 0; e < 3; e++) {
      const k = edgeKey(tr[e], tr[(e + 1) % 3]);
      const l = edgeToTris.get(k);
      if (l) l.push(ti); else edgeToTris.set(k, [ti]);
    }
  };
  const unlinkTri = (ti: number) => {
    const tr = tris[ti];
    for (let e = 0; e < 3; e++) {
      const k = edgeKey(tr[e], tr[(e + 1) % 3]);
      const l = edgeToTris.get(k);
      if (!l) continue;
      const idx = l.indexOf(ti);
      if (idx >= 0) l.splice(idx, 1);
    }
  };
  for (let i = 0; i < tris.length; i++) linkTri(i);

  for (const seg of finalSegs) {
    const a = seg.a, b = seg.b;
    if (edgeToTris.get(edgeKey(a, b))?.length) continue;
    // Collect edges intersecting (a, b) by walking across adjacency from triangles incident to `a`.
    const queue: [number, number][] = [];
    const seenEdge = new Set<string>();
    const pa = pts[a], pb = pts[b];
    for (let ti = 0; ti < tris.length; ti++) {
      const tr = tris[ti];
      const hasA = tr[0] === a || tr[1] === a || tr[2] === a;
      if (!hasA) continue;
      const opp = tr.filter((v) => v !== a);
      if (strictSegCross(pa, pb, pts[opp[0]], pts[opp[1]])) {
        const k = edgeKey(opp[0], opp[1]);
        if (!seenEdge.has(k)) { seenEdge.add(k); queue.push([opp[0], opp[1]]); }
      }
    }
    // Walk outward across crossing edges to find complete strip.
    for (let q = 0; q < queue.length && q < 200; q++) {
      const [u, v] = queue[q];
      const ts = edgeToTris.get(edgeKey(u, v));
      if (!ts) continue;
      for (const ti of ts) {
        const tr = tris[ti];
        for (let e = 0; e < 3; e++) {
          const x = tr[e], y = tr[(e + 1) % 3];
          if (x === u && y === v) continue;
          if (x === v && y === u) continue;
          if (x === a || y === a || x === b || y === b) continue;
          const k = edgeKey(x, y);
          if (!seenEdge.has(k) && strictSegCross(pa, pb, pts[x], pts[y])) {
            seenEdge.add(k); queue.push([x, y]);
          }
        }
      }
    }
    // Iteratively flip strictly convex crossing quads until (a,b) exists.
    let guard = queue.length * 6 + 16;
    while (queue.length && guard-- > 0) {
      if (edgeToTris.get(edgeKey(a, b))?.length) break;
      const [u, v] = queue.shift()!;
      const k = edgeKey(u, v);
      const ts = edgeToTris.get(k);
      if (!ts || ts.length !== 2) continue;
      const t0 = ts[0], t1 = ts[1];
      const c = tris[t0].find((w) => w !== u && w !== v)!;
      const d = tris[t1].find((w) => w !== u && w !== v)!;
      if (c === d) continue;
      // Convexity check: (c, d) crosses (u, v) strictly.
      if (!strictSegCross(pts[c], pts[d], pts[u], pts[v])) {
        queue.push([u, v]);
        continue;
      }
      unlinkTri(t0); unlinkTri(t1);
      tris[t0] = cross2(pts[c], pts[d], pts[u]) >= 0 ? [c, d, u] : [d, c, u];
      tris[t1] = cross2(pts[c], pts[d], pts[v]) >= 0 ? [c, d, v] : [d, c, v];
      linkTri(t0); linkTri(t1);
      if (strictSegCross(pa, pb, pts[c], pts[d])) queue.push([c, d]);
    }
  }

  // 5. Strip super-triangle vertices & zero-area slivers, ensure CCW winding.
  pts.length = nReal;
  const cleanTris: Tri[] = [];
  for (const tr of tris) {
    if (tr[0] >= nReal || tr[1] >= nReal || tr[2] >= nReal) continue;
    const ar = cross2(pts[tr[0]], pts[tr[1]], pts[tr[2]]);
    if (Math.abs(ar) <= 1e-12) continue;
    cleanTris.push(ar > 0 ? tr : [tr[0], tr[2], tr[1]]);
  }
  return { pts, tris: cleanTris, edgeLabels };
}

/** Fast ear-clipping triangulation of a 2D closed polygon (`CCW` or `CW`) for `plate()` end caps. */
export function earClip2D(poly: Pt2[]): Tri[] {
  const n = poly.length;
  if (n < 3) return [];
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const idx = Array.from({ length: n }, (_, i) => (area >= 0 ? i : n - 1 - i));
  const out: Tri[] = [];
  let guard = n * n;
  while (idx.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const i0 = idx[(i + idx.length - 1) % idx.length];
      const i1 = idx[i];
      const i2 = idx[(i + 1) % idx.length];
      const a = poly[i0], b = poly[i1], c = poly[i2];
      if (cross2(a, b, c) <= 1e-11) continue;
      let insideAny = false;
      for (let j = 0; j < idx.length; j++) {
        const k = idx[j];
        if (k === i0 || k === i1 || k === i2) continue;
        const p = poly[k];
        if (cross2(a, b, p) >= -1e-11 && cross2(b, c, p) >= -1e-11 && cross2(c, a, p) >= -1e-11) {
          insideAny = true;
          break;
        }
      }
      if (!insideAny) {
        out.push([i0, i1, i2]);
        idx.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}
