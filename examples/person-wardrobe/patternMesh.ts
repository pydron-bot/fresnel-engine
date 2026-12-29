/**
 * Flat 2D pattern panel primitives, structured warp/weft-aligned meshing,
 * seam edge pairing, and pattern-space SDF detail atlas baking.
 *
 * Pure TypeScript (zero Three.js / DOM imports) — runs offline in Node.
 */
import type { Vec3, WeightHint } from './bodyModel';

export type Pt2 = [number, number];

export interface PatternEdge {
  readonly id: string;
  readonly from: Pt2;
  readonly to: Pt2;
  /** Optional cubic Bézier interior control points `[c1, c2]` (cm). */
  readonly c?: readonly [Pt2, Pt2];
  readonly kind?: 'hem' | 'waist' | 'seam' | 'free';
  /** Width of topstitched hem fold in cm (for detail shader). */
  readonly hemCm?: number;
}

export interface PatternGridSpec {
  /** Columns across the panel (warp/horizontal). */
  readonly cols: number;
  /** Rows along the panel (weft/vertical). */
  readonly rows: number;
  /** Bilinear/curved sampler returning flat `(xCm, yCm)` for `(u, v) ∈ [0, 1]²`. */
  readonly flat: (u: number, v: number) => Pt2;
  /** Optional edge id tags along boundaries for seam welding (`bottom`, `right`, `top`, `left`). */
  readonly edgeIds?: {
    readonly bottom?: string;
    readonly right?: string;
    readonly top?: string;
    readonly left?: string;
  };
  /** Optional explicit hem/waist distances on boundaries. */
  readonly hemEdges?: readonly ('bottom' | 'right' | 'top' | 'left')[];
  readonly waistEdges?: readonly ('bottom' | 'right' | 'top' | 'left')[];
}

export interface PatternPanel {
  readonly id: string;
  readonly garment: string;
  readonly layer: 0 | 1;
  /** Fabric material id mapped into shader atlas (`0..7`). */
  readonly fabricId: number;
  /** Panel role (`0` body, `1` rib/cuff/hemband, `2` waistband, `3` double-faced collar/lapel, `4` pocket/facing). */
  readonly partTag: number;
  /** Primary sRGB tint packed per vertex (multiplied/blended in shader). */
  readonly colorRgb: readonly [number, number, number];
  /** Secondary sRGB accent (stripes, rib tint, worn highlight). */
  readonly altRgb: readonly [number, number, number];
  /** Pattern scale / stripe selector. */
  readonly patternType: number;
  /** Collision mask against bare body SDF (`bodyModel.ts`). */
  readonly colMask: number;
  readonly hint: WeightHint;
  /** Extra outward clearance (m) above bare skin or inner garment on placement. */
  readonly offsetM?: number;
  /** Optional per-vertex swing weight (0..1) for cheap runtime coat/skirt hem sway. */
  readonly swing?: (xCm: number, yCm: number, u: number, v: number, pos: Vec3) => number;
  /** Optional pin weight (0 = free cloth, 1 = anchored to initial rest drape e.g. waistband/collar seam). */
  readonly pin?: (xCm: number, yCm: number, u: number, v: number) => number;
  /** Optional limb centerline point (m) for side-guard preventing wrap-through on sleeves/legs. */
  readonly limbAxis?: (u: number, v: number, pos: Vec3) => Vec3 | null;
  /** Reverse triangle winding (for panels facing -Z). */
  readonly flipWinding?: boolean;
  /** Wrap `(xCm, yCm, u, v)` onto the 3D resting body in metres. */
  readonly place: (xCm: number, yCm: number, u: number, v: number) => Vec3;
  readonly grid: PatternGridSpec;
}

export interface SeamLink {
  readonly a: string;
  readonly edgeA: 'bottom' | 'right' | 'top' | 'left';
  readonly b: string;
  readonly edgeB: 'bottom' | 'right' | 'top' | 'left';
  /** Traverse edge B in reverse order when matching vertices. */
  readonly flip?: boolean;
  /** Optional normalized range `[t0, t1]` along both edges (e.g. split trouser inseam vs center rise). */
  readonly range?: readonly [number, number];
  /** If true, hard-weld seam particles into identical coordinates (single shared seam); otherwise stiff spring. */
  readonly weld?: boolean;
}

export interface TrimLine {
  readonly panel: string;
  readonly kind: 'seam' | 'patch' | 'slit' | 'stitch';
  /** Closed polygon (for `patch`) or polyline in panel flat cm coordinates. */
  readonly points: readonly Pt2[];
}

export interface TrimStud {
  readonly panel: string;
  readonly kind: 'button' | 'metal' | 'rivet' | 'horn' | 'wood';
  /** Flat cm coordinates inside panel. */
  readonly xCm: number;
  readonly yCm: number;
  /** Physical radius in cm. */
  readonly radiusCm: number;
  /** Color RGB 0..1. */
  readonly rgb: readonly [number, number, number];
  /** Thickness in cm. */
  readonly thickCm?: number;
  /** Metallic 0..1. */
  readonly metal?: number;
  /** Roughness 0..1. */
  readonly rough?: number;
}

export interface MeshedPanel {
  readonly panel: PatternPanel;
  readonly vertOffset: number;
  readonly cols: number;
  readonly rows: number;
  /** Sample index of boundary `(side, k)` in local vertex range. */
  edgeVert(side: 'bottom' | 'right' | 'top' | 'left', k: number, flip?: boolean): number;
  edgeLen(side: 'bottom' | 'right' | 'top' | 'left'): number;
}

export interface GarmentMesh {
  readonly name: string;
  readonly layer: 0 | 1;
  readonly fabricKey: 'jersey' | 'denim' | 'twill' | 'knit' | 'coating';
  /** Particle count (`N`). */
  readonly vertCount: number;
  /** Rest positions in metres (`3 * N`). */
  readonly pos: Float32Array;
  /** Initial wrap positions before settle (`3 * N`). */
  readonly initPos: Float32Array;
  /** Flat pattern coordinates in cm (`2 * N`). */
  readonly uvCm: Float32Array;
  /** Normalized `[u, v]` inside panel (`2 * N`). */
  readonly panelUv: Float32Array;
  /** Panel index per vertex (`N`). */
  readonly panelIdx: Uint16Array;
  /** Seam / hem / waist distance in cm (`3 * N`: seam, hem, waist). */
  readonly distCm: Float32Array;
  /** Pin weights `[0..1]` (`N`). */
  readonly pin: Float32Array;
  /** Runtime swing weights `[0..1]` (`N`). */
  readonly swing: Float32Array;
  /** Limb axis points for side-guard (`3 * N`) + active mask (`Uint8Array`). */
  readonly limbAxis: Float32Array;
  readonly hasLimbAxis: Uint8Array;
  /** Triangle indices (`3 * T`). */
  readonly indices: Uint32Array;
  /** Constraint edges: pairs of vertex indices (`2 * E`) + rest lengths in m + kind (0 warp, 1 weft, 2 bias). */
  readonly edges: Uint32Array;
  readonly edgeRest: Float32Array;
  readonly edgeKind: Uint8Array;
  /** Dihedral bending quads: `(a, b, c, d)` where `(a, b)` is shared edge, `c`/`d` opposite vertices (`4 * B`). */
  readonly bends: Uint32Array;
  readonly panels: readonly MeshedPanel[];
  /** Baked per-vertex AO `[0..1]` and compression squeeze magnitude after settle. */
  ao: Float32Array;
  squeeze: Float32Array;
}

export function traceBezier(from: Pt2, to: Pt2, c: readonly [Pt2, Pt2] | undefined, t: number): Pt2 {
  if (!c) return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
  const u = 1 - t;
  const u2 = u * u;
  const t2 = t * t;
  return [
    u2 * u * from[0] + 3 * u2 * t * c[0][0] + 3 * u * t2 * c[1][0] + t2 * t * to[0],
    u2 * u * from[1] + 3 * u2 * t * c[0][1] + 3 * u * t2 * c[1][1] + t2 * t * to[1],
  ];
}

export function pointInPoly(poly: readonly Pt2[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Catmull-Rom smooth polyline in 2D pattern cm. */
export function smoothPoly(pts: readonly Pt2[], sub = 5): Pt2[] {
  const out: Pt2[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function roundedRect(x0: number, x1: number, y0: number, y1: number, r = 1.2): Pt2[] {
  const out: Pt2[] = [[x0, y1]];
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    out.push([x0 + r - r * Math.cos(a), y0 + r - r * Math.sin(a)]);
  }
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    out.push([x1 - r + r * Math.sin(a), y0 + r - r * Math.cos(a)]);
  }
  out.push([x1, y1]);
  return out;
}

export function flipPolyX(pts: readonly Pt2[]): Pt2[] {
  return pts.map(([x, y]) => [-x, y]);
}

/**
 * Assemble a set of pattern panels and seam links into one indexed `GarmentMesh`
 * with rest lengths taken from **flat 2D pattern cm coordinates** (converted to metres),
 * NOT from the curved 3D initial wrap — so draping and folding emerge authentically!
 */
export function buildGarmentMesh(
  name: string,
  layer: 0 | 1,
  fabricKey: GarmentMesh['fabricKey'],
  panels: readonly PatternPanel[],
  seams: readonly SeamLink[],
): { mesh: GarmentMesh; seamPairs: Uint32Array } {
  let totalVerts = 0;
  let totalTris = 0;
  for (const p of panels) {
    totalVerts += (p.grid.cols + 1) * (p.grid.rows + 1);
    totalTris += p.grid.cols * p.grid.rows * 2;
  }

  const pos = new Float32Array(totalVerts * 3);
  const initPos = new Float32Array(totalVerts * 3);
  const uvCm = new Float32Array(totalVerts * 2);
  const panelUv = new Float32Array(totalVerts * 2);
  const panelIdx = new Uint16Array(totalVerts);
  const distCm = new Float32Array(totalVerts * 3);
  const pin = new Float32Array(totalVerts);
  const swing = new Float32Array(totalVerts);
  const limbAxis = new Float32Array(totalVerts * 3);
  const hasLimbAxis = new Uint8Array(totalVerts);
  const indices = new Uint32Array(totalTris * 3);

  const meshed: MeshedPanel[] = [];
  const byId = new Map<string, MeshedPanel>();

  let vo = 0;
  let io = 0;
  for (let pi = 0; pi < panels.length; pi++) {
    const p = panels[pi];
    const { cols, rows, flat, hemEdges = [], waistEdges = [] } = p.grid;
    const base = vo;
    const stride = cols + 1;
    const edgeVert = (side: 'bottom' | 'right' | 'top' | 'left', k: number, flip = false) => {
      if (side === 'bottom') return base + (flip ? cols - k : k);
      if (side === 'top') return base + rows * stride + (flip ? cols - k : k);
      if (side === 'left') return base + (flip ? rows - k : k) * stride;
      return base + (flip ? rows - k : k) * stride + cols;
    };
    const edgeLen = (side: 'bottom' | 'right' | 'top' | 'left') =>
      side === 'bottom' || side === 'top' ? cols + 1 : rows + 1;
    const mp: MeshedPanel = { panel: p, vertOffset: base, cols, rows, edgeVert, edgeLen };
    meshed.push(mp);
    byId.set(p.id, mp);

    // Precompute flat positions to measure real flat seam/hem/waist distances in cm.
    const flatX = new Float32Array((cols + 1) * (rows + 1));
    const flatY = new Float32Array((cols + 1) * (rows + 1));
    for (let j = 0; j <= rows; j++) {
      const v = j / rows;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        const [fx, fy] = flat(u, v);
        const loc = j * stride + i;
        flatX[loc] = fx;
        flatY[loc] = fy;
        const wp = p.place(fx, fy, u, v);
        const vi = base + loc;
        pos[vi * 3] = initPos[vi * 3] = wp[0];
        pos[vi * 3 + 1] = initPos[vi * 3 + 1] = wp[1];
        pos[vi * 3 + 2] = initPos[vi * 3 + 2] = wp[2];
        uvCm[vi * 2] = fx;
        uvCm[vi * 2 + 1] = fy;
        panelUv[vi * 2] = u;
        panelUv[vi * 2 + 1] = v;
        panelIdx[vi] = pi;
        pin[vi] = p.pin ? p.pin(fx, fy, u, v) : 0;
        swing[vi] = p.swing ? p.swing(fx, fy, u, v, wp) : 0;
        if (p.limbAxis) {
          const ax = p.limbAxis(u, v, wp);
          if (ax) {
            limbAxis[vi * 3] = ax[0];
            limbAxis[vi * 3 + 1] = ax[1];
            limbAxis[vi * 3 + 2] = ax[2];
            hasLimbAxis[vi] = 1;
          }
        }
      }
    }

    // Approximate distance to each boundary curve in cm (cheap & accurate for topstitching lines).
    const minDistToEdge = (loc: number, side: 'bottom' | 'right' | 'top' | 'left') => {
      const x = flatX[loc];
      const y = flatY[loc];
      let best = 999;
      if (side === 'bottom' || side === 'top') {
        const j = side === 'bottom' ? 0 : rows;
        for (let i = 0; i <= cols; i++) {
          const l = j * stride + i;
          const d = Math.hypot(x - flatX[l], y - flatY[l]);
          if (d < best) best = d;
        }
      } else {
        const i = side === 'left' ? 0 : cols;
        for (let j = 0; j <= rows; j++) {
          const l = j * stride + i;
          const d = Math.hypot(x - flatX[l], y - flatY[l]);
          if (d < best) best = d;
        }
      }
      return best;
    };
    const isSeamSide = new Set<'bottom' | 'right' | 'top' | 'left'>();
    for (const s of seams) {
      if (s.a === p.id) isSeamSide.add(s.edgeA);
      if (s.b === p.id) isSeamSide.add(s.edgeB);
    }
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const loc = j * stride + i;
        const vi = base + loc;
        let sd = 20;
        let hd = 20;
        let wd = 20;
        for (const side of isSeamSide) sd = Math.min(sd, minDistToEdge(loc, side));
        for (const side of hemEdges) hd = Math.min(hd, minDistToEdge(loc, side));
        for (const side of waistEdges) wd = Math.min(wd, minDistToEdge(loc, side));
        distCm[vi * 3] = sd;
        distCm[vi * 3 + 1] = hd;
        distCm[vi * 3 + 2] = wd;
      }
    }

    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = base + j * stride + i;
        const b = a + 1;
        const d = a + stride;
        const c = d + 1;
        if (p.flipWinding) {
          indices[io++] = a;
          indices[io++] = d;
          indices[io++] = b;
          indices[io++] = b;
          indices[io++] = d;
          indices[io++] = c;
        } else {
          indices[io++] = a;
          indices[io++] = b;
          indices[io++] = d;
          indices[io++] = b;
          indices[io++] = c;
          indices[io++] = d;
        }
      }
    }
    vo += (cols + 1) * (rows + 1);
  }

  // Build stretch & bias edges with **flat 2D rest lengths** (converted cm -> m)!
  const eList: number[] = [];
  const eRest: number[] = [];
  const eKind: number[] = [];
  const pushEdge = (a: number, b: number, kind: number) => {
    const dx = (uvCm[a * 2] - uvCm[b * 2]) * 0.01;
    const dy = (uvCm[a * 2 + 1] - uvCm[b * 2 + 1]) * 0.01;
    const rest = Math.hypot(dx, dy);
    if (rest < 1e-5) return;
    eList.push(a, b);
    eRest.push(rest);
    eKind.push(kind);
  };
  for (const mp of meshed) {
    const { vertOffset: base, cols, rows } = mp;
    const stride = cols + 1;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const a = base + j * stride + i;
        if (i < cols) pushEdge(a, a + 1, 1); // weft
        if (j < rows) pushEdge(a, a + stride, 0); // warp
        if (i < cols && j < rows) {
          pushEdge(a, a + stride + 1, 2); // bias
          pushEdge(a + 1, a + stride, 2); // bias
        }
      }
    }
  }

  // Build dihedral bending pairs from shared interior edges across panels.
  const edgeMap = new Map<string, number[]>();
  const triCount = indices.length / 3;
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    const triEdges: Array<[number, number, number]> = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1],
    ];
    for (const [u, v, opp] of triEdges) {
      const key = u < v ? `${u}:${v}` : `${v}:${u}`;
      let arr = edgeMap.get(key);
      if (!arr) {
        arr = [];
        edgeMap.set(key, arr);
      }
      arr.push(u < v ? u : v, u < v ? v : u, opp);
    }
  }
  const bendList: number[] = [];
  for (const arr of edgeMap.values()) {
    if (arr.length === 6) {
      bendList.push(arr[0], arr[1], arr[2], arr[5]);
    }
  }

  // Seam stitch constraints (paired vertex-for-vertex or ranged along edge).
  const seamPairsList: number[] = [];
  for (const s of seams) {
    const ma = byId.get(s.a);
    const mb = byId.get(s.b);
    if (!ma || !mb) continue;
    const lenA = ma.edgeLen(s.edgeA);
    const lenB = mb.edgeLen(s.edgeB);
    const [r0, r1] = s.range ?? [0, 1];
    const kStart = Math.round(r0 * (Math.max(lenA, lenB) - 1));
    const kEnd = Math.round(r1 * (Math.max(lenA, lenB) - 1));
    const steps = Math.max(lenA, lenB);
    for (let k = kStart; k <= kEnd; k++) {
      const ia = Math.round((k / Math.max(1, steps - 1)) * (lenA - 1));
      const ib = Math.round((k / Math.max(1, steps - 1)) * (lenB - 1));
      const va = ma.edgeVert(s.edgeA, ia, false);
      const vb = mb.edgeVert(s.edgeB, ib, Boolean(s.flip));
      if (va !== vb) seamPairsList.push(va, vb);
    }
  }

  // Pre-snap welded seam vertices slightly toward their midpoint so sewing settles crisply.
  for (let i = 0; i < seamPairsList.length; i += 2) {
    const a = seamPairsList[i];
    const b = seamPairsList[i + 1];
    const pa = pin[a];
    const pb = pin[b];
    const wSum = (pa > 0.9 ? 0 : 1) + (pb > 0.9 ? 0 : 1);
    if (!wSum) continue;
    const wa = pa > 0.9 ? 0 : 1 / wSum;
    const wb = pb > 0.9 ? 0 : 1 / wSum;
    const mx = (pos[a * 3] + pos[b * 3]) * 0.5;
    const my = (pos[a * 3 + 1] + pos[b * 3 + 1]) * 0.5;
    const mz = (pos[a * 3 + 2] + pos[b * 3 + 2]) * 0.5;
    pos[a * 3] = pos[a * 3] * (1 - wa * 0.5) + mx * wa * 0.5;
    pos[a * 3 + 1] = pos[a * 3 + 1] * (1 - wa * 0.5) + my * wa * 0.5;
    pos[a * 3 + 2] = pos[a * 3 + 2] * (1 - wa * 0.5) + mz * wa * 0.5;
    pos[b * 3] = pos[b * 3] * (1 - wb * 0.5) + mx * wb * 0.5;
    pos[b * 3 + 1] = pos[b * 3 + 1] * (1 - wb * 0.5) + my * wb * 0.5;
    pos[b * 3 + 2] = pos[b * 3 + 2] * (1 - wb * 0.5) + mz * wb * 0.5;
  }

  return {
    mesh: {
      name,
      layer,
      fabricKey,
      vertCount: totalVerts,
      pos,
      initPos,
      uvCm,
      panelUv,
      panelIdx,
      distCm,
      pin,
      swing,
      limbAxis,
      hasLimbAxis,
      indices,
      edges: new Uint32Array(eList),
      edgeRest: new Float32Array(eRest),
      edgeKind: new Uint8Array(eKind),
      bends: new Uint32Array(bendList),
      panels: meshed,
      ao: new Float32Array(totalVerts).fill(1),
      squeeze: new Float32Array(totalVerts),
    },
    seamPairs: new Uint32Array(seamPairsList),
  };
}

export interface BakedDetailAtlas {
  readonly width: number;
  readonly height: number;
  /** RGBA8 texels (`R`: seam dist, `G`: signed patch pocket SDF, `B`: slit dist, `A`: stitch dist). */
  readonly data: Uint8Array;
  readonly uvFor: (panelId: string, xCm: number, yCm: number) => [number, number];
}

/**
 * Rasterize flat-pattern trim lines (seams, patch pockets, pocket slits, topstitching)
 * into a crisp packed SDF atlas (`0..2.5 cm` distance range).
 */
export function bakeDetailAtlas(
  panels: readonly PatternPanel[],
  lines: readonly TrimLine[],
  cmPerTexel = 0.25,
  spanCm = 2.5,
): BakedDetailAtlas {
  const byPanel = new Map<string, TrimLine[]>();
  for (const l of lines) {
    if (!byPanel.has(l.panel)) byPanel.set(l.panel, []);
    byPanel.get(l.panel)!.push(l);
  }
  interface Box {
    id: string;
    lines: TrimLine[];
    x0: number;
    y0: number;
    w: number;
    h: number;
    ox: number;
    oy: number;
  }
  const boxes: Box[] = [];
  for (const [id, pLines] of byPanel) {
    const panel = panels.find((p) => p.id === id);
    if (!panel) continue;
    let x0 = 1e9;
    let y0 = 1e9;
    let x1 = -1e9;
    let y1 = -1e9;
    for (let j = 0; j <= 10; j++) {
      for (let i = 0; i <= 10; i++) {
        const [x, y] = panel.grid.flat(i / 10, j / 10);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
    const pad = 1.5;
    x0 -= pad;
    y0 -= pad;
    x1 += pad;
    y1 += pad;
    boxes.push({
      id,
      lines: pLines,
      x0,
      y0,
      w: Math.ceil((x1 - x0) / cmPerTexel) + 1,
      h: Math.ceil((y1 - y0) / cmPerTexel) + 1,
      ox: 0,
      oy: 0,
    });
  }
  if (!boxes.length) {
    const data = new Uint8Array([255, 0, 255, 255]);
    return { width: 1, height: 1, data, uvFor: () => [0.5, 0.5] };
  }
  boxes.sort((a, b) => b.h - a.h);
  const area = boxes.reduce((s, b) => s + (b.w + 2) * (b.h + 2), 0);
  const W = Math.max(256, ...boxes.map((b) => b.w + 8), Math.ceil(Math.sqrt(area * 1.2)));
  let cx = 2;
  let cy = 2;
  let rowH = 0;
  for (const b of boxes) {
    if (cx + b.w + 2 > W) {
      cx = 2;
      cy += rowH + 2;
      rowH = 0;
    }
    b.ox = cx;
    b.oy = cy;
    cx += b.w + 2;
    rowH = Math.max(rowH, b.h);
  }
  const H = Math.max(64, cy + rowH + 2);
  const F = new Float32Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    F[i * 4] = spanCm;
    F[i * 4 + 1] = -spanCm * 0.5;
    F[i * 4 + 2] = spanCm;
    F[i * 4 + 3] = spanCm;
  }
  const chanOf = { seam: 0, patch: 1, slit: 2, stitch: 3 } as const;
  for (const b of boxes) {
    for (const line of b.lines) {
      const ch = chanOf[line.kind];
      const closed = line.kind === 'patch';
      const pts = closed ? [...line.points, line.points[0]] : line.points;
      const lim = closed ? spanCm * 0.5 : spanCm;
      const patchBuf = closed ? new Float32Array(b.w * b.h).fill(lim) : null;
      const rTex = lim / cmPerTexel + 1.5;
      for (let s = 1; s < pts.length; s++) {
        const ax = (pts[s - 1][0] - b.x0) / cmPerTexel;
        const ay = (pts[s - 1][1] - b.y0) / cmPerTexel;
        const bx = (pts[s][0] - b.x0) / cmPerTexel;
        const by = (pts[s][1] - b.y0) / cmPerTexel;
        const ux = bx - ax;
        const uy = by - ay;
        const l2 = ux * ux + uy * uy || 1e-9;
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx) - rTex));
        const i1 = Math.min(b.w - 1, Math.ceil(Math.max(ax, bx) + rTex));
        const j0 = Math.max(0, Math.floor(Math.min(ay, by) - rTex));
        const j1 = Math.min(b.h - 1, Math.ceil(Math.max(ay, by) + rTex));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const t = Math.min(1, Math.max(0, ((i - ax) * ux + (j - ay) * uy) / l2));
            const d = Math.hypot(ax + ux * t - i, ay + uy * t - j) * cmPerTexel;
            if (patchBuf) {
              const idx = j * b.w + i;
              if (d < patchBuf[idx]) patchBuf[idx] = d;
            } else {
              const off = ((j + b.oy) * W + (i + b.ox)) * 4 + ch;
              if (d < F[off]) F[off] = d;
            }
          }
        }
      }
      if (patchBuf) {
        for (let j = 0; j < b.h; j++) {
          const yCm = b.y0 + j * cmPerTexel;
          for (let i = 0; i < b.w; i++) {
            const xCm = b.x0 + i * cmPerTexel;
            const d = patchBuf[j * b.w + i];
            const signed = pointInPoly(line.points, xCm, yCm) ? d : -d;
            const off = ((j + b.oy) * W + (i + b.ox)) * 4 + 1;
            if (signed > F[off]) F[off] = signed;
          }
        }
      }
    }
  }
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    data[o] = Math.round(Math.min(255, Math.max(0, (F[o] / spanCm) * 255)));
    data[o + 1] = Math.round(Math.min(255, Math.max(0, 127.5 + (F[o + 1] / spanCm) * 255)));
    data[o + 2] = Math.round(Math.min(255, Math.max(0, (F[o + 2] / spanCm) * 255)));
    data[o + 3] = Math.round(Math.min(255, Math.max(0, (F[o + 3] / spanCm) * 255)));
  }
  const map = new Map(boxes.map((b) => [b.id, b]));
  return {
    width: W,
    height: H,
    data,
    uvFor: (id, xCm, yCm) => {
      const b = map.get(id);
      if (!b) return [0.5 / W, 0.5 / H];
      return [(b.ox + (xCm - b.x0) / cmPerTexel + 0.5) / W, (b.oy + (yCm - b.y0) / cmPerTexel + 0.5) / H];
    },
  };
}
