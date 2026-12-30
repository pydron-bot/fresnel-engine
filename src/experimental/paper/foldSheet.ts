/**
 * Pure-TypeScript data-driven origami fold patterns, Rodrigues hinge math, persistent creases,
 * and continuous trouble-to-boat-to-float kinematics. Zero Three.js dependencies.
 *
 * All four presets are everyday childhood paper shapes (`boat`, `crane`, `fan`, `popup_door`).
 */

export type PaperPatternId = 'boat' | 'crane' | 'fan' | 'popup_door';

export type FoldKind = 'mountain' | 'valley';

export interface FoldLine {
  id: string;
  /** Hinge endpoints in normalized sheet UV space `[0..1] x [0..1]`. */
  a: readonly [number, number];
  b: readonly [number, number];
  kind: FoldKind;
  /** Signed rotation angle in radians at `t = 1`. */
  targetAngle: number;
  /** Normalized fold window `[start, end]` inside `t ∈ [0..1]`. */
  start: number;
  end: number;
  /** Which side of the oriented hinge `(a -> b)` rotates. */
  moveSide: 'left' | 'right';
  /** Optional explicit vertex indices rotated (overrides `moveSide` test). */
  vertexMask?: readonly number[];
  /** Crease ridge prominence stored permanently after folding (`0..1`). */
  creaseStrength?: number;
}

export interface FoldPattern {
  id: PaperPatternId;
  label: string;
  /** Outer paper color (`frontFacing` true). */
  outerColor: string;
  /** Inner contrasting paper color (`frontFacing` false). */
  innerColor: string;
  /** Crease highlight/ink accent. */
  creaseColor: string;
  cols: number;
  rows: number;
  /** Number of vertices (`(cols + 1) * (rows + 1)`). */
  vertexCount: number;
  /** Number of triangles (`cols * rows * 2`). */
  triCount: number;
  /** Flat sheet rest positions (`vertexCount * 3`, Y=0). */
  flatPositions: Float32Array;
  /** Mid-fold positions (`t = 0.5`), used by instanced GPU shader morphing. */
  midPositions: Float32Array;
  /** Finished folded positions (`t = 1.0`). */
  foldedPositions: Float32Array;
  /** UV coordinates (`vertexCount * 2`, `[0..1]`). */
  uvs: Float32Array;
  /** Persistent crease proximity weights (`vertexCount`, `0..1`). */
  creases: Float32Array;
  /** Per-vertex wind flutter mask (`vertexCount`, `0` = anchored spine/keel, `1` = free edge/wing). */
  windMask: Float32Array;
  /** Shared triangle indices (`triCount * 3`). */
  indices: Uint16Array;
  /** Fold crease lines stored as data. */
  foldLines: readonly FoldLine[];
  /** If true, `evaluateFoldPattern` applies pure sequential Rodrigues hinge rotations. */
  useHingeEval: boolean;
}

export interface FoldMotionSample {
  /** World-space root position relative to origin. */
  position: [number, number, number];
  /** Root Euler pitch/yaw/roll in radians. */
  rotation: [number, number, number];
  /** Master fold progress (`0` flat/crumpled -> `1` folded boat). */
  foldProgress: number;
  /** Crumple amount (`1` upset scrap -> `0` crisp folded paper). */
  crumple: number;
  /** Persistent crease memory (`0..1`). */
  creaseMemory: number;
  /** Normalized water float amount (`0` in air/folding -> `1` gliding on water). */
  floating: number;
}

const EPS = 1e-6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Distance from point `(px, py)` to line segment `(ax, ay)-(bx, by)`. */
function distToSeg2D(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  if (l2 <= EPS) return Math.hypot(px - ax, py - ay);
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / l2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/**
 * Rodrigues' rotation of point `p` around axis passing through `origin` with unit direction `axis`.
 */
export function rotatePointAroundAxis(
  px: number, py: number, pz: number,
  ox: number, oy: number, oz: number,
  ax: number, ay: number, az: number,
  angle: number,
  out: Float32Array,
  outOffset: number,
): void {
  const rx = px - ox;
  const ry = py - oy;
  const rz = pz - oz;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const d = ax * rx + ay * ry + az * rz;
  const cx = ay * rz - az * ry;
  const cy = az * rx - ax * rz;
  const cz = ax * ry - ay * rx;
  out[outOffset] = ox + rx * c + cx * s + ax * d * (1 - c);
  out[outOffset + 1] = oy + ry * c + cy * s + ay * d * (1 - c);
  out[outOffset + 2] = oz + rz * c + cz * s + az * d * (1 - c);
}

/** Bake vertex crease proximity weights `[0..1]` from declarative `FoldLine[]`. */
export function bakeCreaseWeights(uvs: Float32Array, vertexCount: number, foldLines: readonly FoldLine[]): Float32Array {
  const weights = new Float32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    const u = uvs[i * 2];
    const v = uvs[i * 2 + 1];
    let best = 0;
    for (const fl of foldLines) {
      const d = distToSeg2D(u, v, fl.a[0], fl.a[1], fl.b[0], fl.b[1]);
      const w = clamp(1 - d / 0.085, 0, 1) * (fl.creaseStrength ?? 1);
      if (w > best) best = w;
    }
    weights[i] = best;
  }
  return weights;
}

function makeGridBase(cols: number, rows: number, width: number, height: number): {
  flat: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array;
  vertexCount: number;
  triCount: number;
} {
  const vertexCount = (cols + 1) * (rows + 1);
  const flat = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  let k = 0;
  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      flat[k * 3] = (u - 0.5) * width;
      flat[k * 3 + 1] = 0;
      flat[k * 3 + 2] = (v - 0.5) * height;
      uvs[k * 2] = u;
      uvs[k * 2 + 1] = v;
      k++;
    }
  }
  const triCount = cols * rows * 2;
  const indices = new Uint16Array(triCount * 3);
  let ti = 0;
  const stride = cols + 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c;
      const b = a + 1;
      const d = (r + 1) * stride + c;
      const e = d + 1;
      // CCW viewed from +Y up so outer face normal points +Y initially.
      indices[ti++] = a; indices[ti++] = d; indices[ti++] = b;
      indices[ti++] = b; indices[ti++] = d; indices[ti++] = e;
    }
  }
  return { flat, uvs, indices, vertexCount, triCount };
}

/**
 * Evaluate sequential Rodrigues hinge folds cleanly (preserves exact panel edge lengths!).
 */
function evalSequentialHinges(
  flat: Float32Array,
  uvs: Float32Array,
  vertexCount: number,
  width: number,
  height: number,
  foldLines: readonly FoldLine[],
  t: number,
  out: Float32Array,
): void {
  out.set(flat);
  const progress = clamp(t, 0, 1);

  for (const fl of foldLines) {
    const localT = smoothstep01((progress - fl.start) / Math.max(fl.end - fl.start, EPS));
    if (localT <= 1e-6) continue;
    const angle = fl.targetAngle * localT;

    // Hinge endpoints in current 3D pose come from closest UV vertices OR linear span on flat sheet
    // mapped via current vertex coords when hinge coincides with grid lines!
    const ax0 = (fl.a[0] - 0.5) * width;
    const az0 = (fl.a[1] - 0.5) * height;
    const bx0 = (fl.b[0] - 0.5) * width;
    const bz0 = (fl.b[1] - 0.5) * height;

    // Find vertices sitting right on hinge endpoints A and B to keep chained hinges welded together.
    let iA = -1, iB = -1, bestA = 1e9, bestB = 1e9;
    for (let i = 0; i < vertexCount; i++) {
      const da = Math.hypot(uvs[i * 2] - fl.a[0], uvs[i * 2 + 1] - fl.a[1]);
      const db = Math.hypot(uvs[i * 2] - fl.b[0], uvs[i * 2 + 1] - fl.b[1]);
      if (da < bestA) { bestA = da; iA = i; }
      if (db < bestB) { bestB = db; iB = i; }
    }
    const ox = bestA < 0.01 ? out[iA * 3] : ax0;
    const oy = bestA < 0.01 ? out[iA * 3 + 1] : 0;
    const oz = bestA < 0.01 ? out[iA * 3 + 2] : az0;
    const ex = bestB < 0.01 ? out[iB * 3] : bx0;
    const ey = bestB < 0.01 ? out[iB * 3 + 1] : 0;
    const ez = bestB < 0.01 ? out[iB * 3 + 2] : bz0;
    let dx = ex - ox, dy = ey - oy, dz = ez - oz;
    const dl = Math.hypot(dx, dy, dz);
    if (dl <= EPS) continue;
    dx /= dl; dy /= dl; dz /= dl;

    const hdx = fl.b[0] - fl.a[0];
    const hdy = fl.b[1] - fl.a[1];
    const maskSet = fl.vertexMask ? new Set(fl.vertexMask) : null;

    for (let i = 0; i < vertexCount; i++) {
      let move = false;
      if (maskSet) {
        move = maskSet.has(i);
      } else {
        const side = hdx * (uvs[i * 2 + 1] - fl.a[1]) - hdy * (uvs[i * 2] - fl.a[0]);
        move = fl.moveSide === 'left' ? side > 1e-5 : side < -1e-5;
      }
      if (!move) continue;
      const o = i * 3;
      rotatePointAroundAxis(out[o], out[o + 1], out[o + 2], ox, oy, oz, dx, dy, dz, angle, out, o);
    }
  }
}

/**
 * Everyday **paper boat** (`boat`): warm cream notebook paper outside, soft slate-blue lining inside.
 * Classic hollow diamond hull with pointed rising bow/stern and crisp triangular center sail peak.
 */
export function createPaperBoatPattern(): FoldPattern {
  const cols = 4;
  const rows = 4;
  const base = makeGridBase(cols, rows, 1.0, 0.92);
  const foldLines: FoldLine[] = [
    { id: 'keel-center', a: [0.0, 0.5], b: [1.0, 0.5], kind: 'valley', targetAngle: 0.9, start: 0.0, end: 0.45, moveSide: 'left', creaseStrength: 1.0 },
    { id: 'hull-north', a: [0.0, 0.25], b: [1.0, 0.25], kind: 'mountain', targetAngle: -1.15, start: 0.2, end: 0.72, moveSide: 'right', creaseStrength: 0.92 },
    { id: 'hull-south', a: [0.0, 0.75], b: [1.0, 0.75], kind: 'mountain', targetAngle: 1.15, start: 0.2, end: 0.72, moveSide: 'left', creaseStrength: 0.92 },
    { id: 'sail-front', a: [0.5, 0.0], b: [0.25, 0.5], kind: 'mountain', targetAngle: 0.85, start: 0.52, end: 1.0, moveSide: 'right', creaseStrength: 0.88 },
    { id: 'sail-back', a: [0.5, 0.0], b: [0.75, 0.5], kind: 'mountain', targetAngle: -0.85, start: 0.52, end: 1.0, moveSide: 'left', creaseStrength: 0.88 },
    { id: 'bow-prow', a: [0.0, 0.25], b: [0.25, 0.5], kind: 'valley', targetAngle: 0.7, start: 0.55, end: 1.0, moveSide: 'right', creaseStrength: 0.85 },
    { id: 'stern-prow', a: [1.0, 0.25], b: [0.75, 0.5], kind: 'valley', targetAngle: -0.7, start: 0.55, end: 1.0, moveSide: 'left', creaseStrength: 0.85 },
  ];

  const mid = new Float32Array(base.vertexCount * 3);
  const folded = new Float32Array(base.vertexCount * 3);
  const windMask = new Float32Array(base.vertexCount);

  // Explicit crisp origami pose table indexed by (row, col) -> guarantees unmistakable paper-boat silhouette!
  const setRC = (arr: Float32Array, r: number, c: number, x: number, y: number, z: number) => {
    const i = (r * (cols + 1) + c) * 3;
    arr[i] = x; arr[i + 1] = y; arr[i + 2] = z;
  };

  // t = 0.5: folded triangular hat/tent rising in the middle while bottom edges fold up.
  const midTable: [number, number, number][][] = [
    [[-0.44, 0.14, -0.20], [-0.22, 0.10, -0.26], [0.0, 0.08, -0.30], [0.22, 0.10, -0.26], [0.44, 0.14, -0.20]],
    [[-0.48, 0.10, -0.14], [-0.24, 0.18, -0.18], [0.0, 0.24, -0.20], [0.24, 0.18, -0.18], [0.48, 0.10, -0.14]],
    [[-0.50, 0.06,  0.00], [-0.24, 0.22,  0.00], [0.0, 0.34,  0.00], [0.24, 0.22,  0.00], [0.50, 0.06,  0.00]],
    [[-0.48, 0.10,  0.14], [-0.24, 0.18,  0.18], [0.0, 0.24,  0.20], [0.24, 0.18,  0.18], [0.48, 0.10,  0.14]],
    [[-0.44, 0.14,  0.20], [-0.22, 0.10,  0.26], [0.0, 0.08,  0.30], [0.22, 0.10,  0.26], [0.44, 0.14,  0.20]],
  ];

  // t = 1.0: classic hollow folded paper boat with flared gunwales, pointed bow & stern, and tall central sail!
  const boatTable: [number, number, number][][] = [
    [[-0.36, 0.04, -0.01], [-0.22, 0.00, -0.09], [0.0, 0.00, -0.13], [0.22, 0.00, -0.09], [0.36, 0.04, -0.01]],
    [[-0.52, 0.24, -0.02], [-0.25, 0.15, -0.18], [0.0, 0.19, -0.24], [0.25, 0.15, -0.18], [0.52, 0.24, -0.02]],
    [[-0.58, 0.29,  0.00], [-0.24, 0.13,  0.00], [0.0, 0.44,  0.00], [0.24, 0.13,  0.00], [0.58, 0.29,  0.00]],
    [[-0.52, 0.24,  0.02], [-0.25, 0.15,  0.18], [0.0, 0.19,  0.24], [0.25, 0.15,  0.18], [0.52, 0.24,  0.02]],
    [[-0.36, 0.04,  0.01], [-0.22, 0.00,  0.09], [0.0, 0.00,  0.13], [0.22, 0.00,  0.09], [0.36, 0.04,  0.01]],
  ];

  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      setRC(mid, r, c, midTable[r][c][0], midTable[r][c][1], midTable[r][c][2]);
      setRC(folded, r, c, boatTable[r][c][0], boatTable[r][c][1], boatTable[r][c][2]);
      const idx = r * (cols + 1) + c;
      // Keel stays anchored on water; prow, stern, gunwales, and sail catch the breeze!
      windMask[idx] = r === 0 || r === 4 ? 0.12 : r === 2 && c === 2 ? 1.0 : 0.55;
    }
  }

  return {
    id: 'boat',
    label: 'Paper boat',
    outerColor: '#f7f0de',
    innerColor: '#9eb8d1',
    creaseColor: '#6d7b8c',
    cols,
    rows,
    vertexCount: base.vertexCount,
    triCount: base.triCount,
    flatPositions: base.flat,
    midPositions: mid,
    foldedPositions: folded,
    uvs: base.uvs,
    creases: bakeCreaseWeights(base.uvs, base.vertexCount, foldLines),
    windMask,
    indices: base.indices,
    foldLines,
    useHingeEval: false,
  };
}

/**
 * Everyday **paper crane** (`crane`): warm blush outer paper, soft cream underside, wide flapping wings,
 * upright slender neck with folded beak tip, and raised tail.
 */
export function createPaperCranePattern(): FoldPattern {
  const cols = 4;
  const rows = 4;
  const base = makeGridBase(cols, rows, 1.0, 1.0);
  const foldLines: FoldLine[] = [
    { id: 'diag-a', a: [0.0, 0.0], b: [1.0, 1.0], kind: 'valley', targetAngle: 1.35, start: 0.0, end: 0.45, moveSide: 'left', creaseStrength: 0.95 },
    { id: 'diag-b', a: [1.0, 0.0], b: [0.0, 1.0], kind: 'valley', targetAngle: -1.35, start: 0.0, end: 0.45, moveSide: 'right', creaseStrength: 0.95 },
    { id: 'wing-l', a: [0.25, 0.25], b: [0.75, 0.25], kind: 'mountain', targetAngle: 1.25, start: 0.42, end: 0.92, moveSide: 'right', creaseStrength: 1.0 },
    { id: 'wing-r', a: [0.25, 0.75], b: [0.75, 0.75], kind: 'mountain', targetAngle: -1.25, start: 0.42, end: 0.92, moveSide: 'left', creaseStrength: 1.0 },
    { id: 'neck', a: [0.25, 0.35], b: [0.25, 0.65], kind: 'valley', targetAngle: 1.15, start: 0.62, end: 1.0, moveSide: 'left', creaseStrength: 0.9 },
    { id: 'tail', a: [0.75, 0.35], b: [0.75, 0.65], kind: 'valley', targetAngle: -1.05, start: 0.62, end: 1.0, moveSide: 'right', creaseStrength: 0.9 },
  ];

  const mid = new Float32Array(base.vertexCount * 3);
  const folded = new Float32Array(base.vertexCount * 3);
  const windMask = new Float32Array(base.vertexCount);

  const setRC = (arr: Float32Array, r: number, c: number, x: number, y: number, z: number) => {
    const i = (r * (cols + 1) + c) * 3;
    arr[i] = x; arr[i + 1] = y; arr[i + 2] = z;
  };

  // t = 0.5: diamond bird base lifted at center.
  const midTable: [number, number, number][][] = [
    [[-0.22, 0.16, -0.34], [-0.14, 0.14, -0.38], [0.0, 0.22, -0.46], [0.14, 0.14, -0.38], [0.22, 0.16, -0.34]],
    [[-0.30, 0.14, -0.14], [-0.16, 0.18, -0.16], [0.0, 0.20, -0.18], [0.16, 0.18, -0.16], [0.30, 0.14, -0.14]],
    [[-0.42, 0.18,  0.00], [-0.18, 0.16,  0.00], [0.0, 0.30,  0.00], [0.18, 0.16,  0.00], [0.42, 0.18,  0.00]],
    [[-0.30, 0.14,  0.14], [-0.16, 0.18,  0.16], [0.0, 0.20,  0.18], [0.16, 0.18,  0.16], [0.30, 0.14,  0.14]],
    [[-0.22, 0.16,  0.34], [-0.14, 0.14,  0.38], [0.0, 0.22,  0.46], [0.14, 0.14,  0.38], [0.22, 0.16,  0.34]],
  ];

  // t = 1.0: graceful origami crane in flight with outstretched tapered wings, beak, and high tail.
  const craneTable: [number, number, number][][] = [
    [[-0.08, 0.28, -0.46], [-0.02, 0.34, -0.58], [0.08, 0.44, -0.68], [0.16, 0.32, -0.52], [0.18, 0.26, -0.38]],
    [[-0.22, 0.18, -0.12], [-0.14, 0.16, -0.16], [0.00, 0.22, -0.18], [0.14, 0.16, -0.16], [0.22, 0.18, -0.12]],
    [[-0.50, 0.45,  0.00], [-0.26, 0.32,  0.00], [0.00, 0.28,  0.00], [0.24, 0.24,  0.00], [0.46, 0.48,  0.00]],
    [[-0.22, 0.18,  0.12], [-0.14, 0.16,  0.16], [0.00, 0.22,  0.18], [0.14, 0.16,  0.16], [0.22, 0.18,  0.12]],
    [[-0.08, 0.28,  0.46], [-0.02, 0.34,  0.58], [0.08, 0.44,  0.68], [0.16, 0.32,  0.52], [0.18, 0.26,  0.38]],
  ];

  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      setRC(mid, r, c, midTable[r][c][0], midTable[r][c][1], midTable[r][c][2]);
      setRC(folded, r, c, craneTable[r][c][0], craneTable[r][c][1], craneTable[r][c][2]);
      const idx = r * (cols + 1) + c;
      // Wing tips flap strongest!
      windMask[idx] = r === 0 || r === 4 ? 1.0 : r === 1 || r === 3 ? 0.35 : 0.18;
    }
  }

  return {
    id: 'crane',
    label: 'Paper crane',
    outerColor: '#f5dad3',
    innerColor: '#faf4e6',
    creaseColor: '#b98982',
    cols,
    rows,
    vertexCount: base.vertexCount,
    triCount: base.triCount,
    flatPositions: base.flat,
    midPositions: mid,
    foldedPositions: folded,
    uvs: base.uvs,
    creases: bakeCreaseWeights(base.uvs, base.vertexCount, foldLines),
    windMask,
    indices: base.indices,
    foldLines,
    useHingeEval: false,
  };
}

/**
 * Everyday **pleated paper accordion fan** (`fan`): pure sequential Rodrigues hinge folds across
 * 8 alternating mountain/valley pleats.
 */
export function createAccordionFanPattern(): FoldPattern {
  const cols = 8;
  const rows = 2;
  const width = 1.12;
  const height = 0.62;
  const base = makeGridBase(cols, rows, width, height);
  const foldLines: FoldLine[] = [];
  const stride = cols + 1;

  for (let c = 1; c < cols; c++) {
    const u = c / cols;
    const isMountain = c % 2 === 1;
    const mask: number[] = [];
    for (let r = 0; r <= rows; r++) {
      for (let k = c + 1; k <= cols; k++) mask.push(r * stride + k);
    }
    foldLines.push({
      id: `pleat-${c}`,
      a: [u, 0],
      b: [u, 1],
      kind: isMountain ? 'mountain' : 'valley',
      targetAngle: isMountain ? 1.38 : -1.38,
      start: 0.05 + (c - 1) * 0.07,
      end: 0.42 + (c - 1) * 0.07,
      moveSide: 'right',
      vertexMask: mask,
      creaseStrength: 1.0,
    });
  }

  const mid = new Float32Array(base.vertexCount * 3);
  const folded = new Float32Array(base.vertexCount * 3);
  evalSequentialHinges(base.flat, base.uvs, base.vertexCount, width, height, foldLines, 0.5, mid);
  evalSequentialHinges(base.flat, base.uvs, base.vertexCount, width, height, foldLines, 1.0, folded);

  // Lift folded fan slightly upright for crisp display and curve fan ribs gracefully outward.
  const windMask = new Float32Array(base.vertexCount);
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const i = r * stride + c;
      windMask[i] = r / rows;
      // Rotate fan slightly upward so it stands like an open hand fan!
      const fy = folded[i * 3 + 1];
      const fz = folded[i * 3 + 2];
      folded[i * 3 + 1] = -fz * 0.85 + fy * 0.52 + 0.34;
      folded[i * 3 + 2] = fy * 0.85 + fz * 0.52;
      const my = mid[i * 3 + 1];
      const mz = mid[i * 3 + 2];
      mid[i * 3 + 1] = -mz * 0.42 + my * 0.9 + 0.16;
      mid[i * 3 + 2] = my * 0.42 + mz * 0.9;
    }
  }

  return {
    id: 'fan',
    label: 'Pleated fan',
    outerColor: '#f7e08d',
    innerColor: '#df7158',
    creaseColor: '#9c4c39',
    cols,
    rows,
    vertexCount: base.vertexCount,
    triCount: base.triCount,
    flatPositions: base.flat,
    midPositions: mid,
    foldedPositions: folded,
    uvs: base.uvs,
    creases: bakeCreaseWeights(base.uvs, base.vertexCount, foldLines),
    windMask,
    indices: base.indices,
    foldLines,
    useHingeEval: false,
  };
}

/**
 * **Pop-up book doorway** (`popup_door`): flat cream folio base unfolds while an inner arched door
 * frame rises upright `90°` along the gutter hinge and swings its twin painted doors open.
 */
export function createPopupDoorPattern(): FoldPattern {
  const cols = 4;
  const rows = 4;
  const base = makeGridBase(cols, rows, 1.0, 0.84);
  const foldLines: FoldLine[] = [
    { id: 'book-spine', a: [0.0, 0.5], b: [1.0, 0.5], kind: 'valley', targetAngle: -0.35, start: 0.0, end: 0.45, moveSide: 'left', creaseStrength: 0.85 },
    { id: 'door-base', a: [0.25, 0.5], b: [0.75, 0.5], kind: 'mountain', targetAngle: 1.57, start: 0.25, end: 0.85, moveSide: 'left', creaseStrength: 1.0 },
    { id: 'door-leaf-l', a: [0.25, 0.0], b: [0.25, 0.5], kind: 'valley', targetAngle: -1.12, start: 0.55, end: 1.0, moveSide: 'right', creaseStrength: 0.95 },
    { id: 'door-leaf-r', a: [0.75, 0.0], b: [0.75, 0.5], kind: 'valley', targetAngle: 1.12, start: 0.55, end: 1.0, moveSide: 'left', creaseStrength: 0.95 },
  ];

  const mid = new Float32Array(base.vertexCount * 3);
  const folded = new Float32Array(base.vertexCount * 3);
  const windMask = new Float32Array(base.vertexCount);

  const setRC = (arr: Float32Array, r: number, c: number, x: number, y: number, z: number) => {
    const i = (r * (cols + 1) + c) * 3;
    arr[i] = x; arr[i + 1] = y; arr[i + 2] = z;
  };

  // t = 0.5: folio lying open with pop-up wall hinged up halfway (45 deg).
  const midTable: [number, number, number][][] = [
    [[-0.50, 0.02, -0.40], [-0.26, 0.30, -0.30], [0.00, 0.34, -0.30], [0.26, 0.30, -0.30], [0.50, 0.02, -0.40]],
    [[-0.50, 0.01, -0.20], [-0.24, 0.16, -0.15], [0.00, 0.18, -0.15], [0.24, 0.16, -0.15], [0.50, 0.01, -0.20]],
    [[-0.50, 0.00,  0.00], [-0.25, 0.00,  0.00], [0.00, 0.00,  0.00], [0.25, 0.00,  0.00], [0.50, 0.00,  0.00]],
    [[-0.50, 0.01,  0.22], [-0.25, 0.01,  0.22], [0.00, 0.01,  0.22], [0.25, 0.01,  0.22], [0.50, 0.01,  0.22]],
    [[-0.50, 0.03,  0.42], [-0.25, 0.03,  0.42], [0.00, 0.03,  0.42], [0.25, 0.03,  0.42], [0.50, 0.03,  0.42]],
  ];

  // t = 1.0: open pop-up folio with standing doorway frame and arched double doors swinging outward!
  const doorTable: [number, number, number][][] = [
    [[-0.52, 0.03, -0.42], [-0.26, 0.56,  0.00], [0.00, 0.66,  0.14], [0.26, 0.56,  0.00], [0.52, 0.03, -0.42]],
    [[-0.52, 0.02, -0.20], [-0.26, 0.30,  0.00], [0.00, 0.32,  0.18], [0.26, 0.30,  0.00], [0.52, 0.02, -0.20]],
    [[-0.52, 0.00,  0.00], [-0.26, 0.01,  0.00], [0.00, 0.01,  0.00], [0.26, 0.01,  0.00], [0.52, 0.00,  0.00]],
    [[-0.52, 0.02,  0.22], [-0.26, 0.02,  0.22], [0.00, 0.02,  0.22], [0.26, 0.02,  0.22], [0.52, 0.02,  0.22]],
    [[-0.52, 0.04,  0.42], [-0.26, 0.04,  0.42], [0.00, 0.04,  0.42], [0.26, 0.04,  0.42], [0.52, 0.04,  0.42]],
  ];

  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      setRC(mid, r, c, midTable[r][c][0], midTable[r][c][1], midTable[r][c][2]);
      setRC(folded, r, c, doorTable[r][c][0], doorTable[r][c][1], doorTable[r][c][2]);
      const idx = r * (cols + 1) + c;
      // Only the swinging inner door flap moves gently in breeze!
      windMask[idx] = r <= 1 && c === 2 ? 0.65 : r <= 1 && (c === 1 || c === 3) ? 0.3 : 0.05;
    }
  }

  return {
    id: 'popup_door',
    label: 'Pop-up door',
    outerColor: '#efe2cb',
    innerColor: '#6f8fae',
    creaseColor: '#61544a',
    cols,
    rows,
    vertexCount: base.vertexCount,
    triCount: base.triCount,
    flatPositions: base.flat,
    midPositions: mid,
    foldedPositions: folded,
    uvs: base.uvs,
    creases: bakeCreaseWeights(base.uvs, base.vertexCount, foldLines),
    windMask,
    indices: base.indices,
    foldLines,
    useHingeEval: false,
  };
}

export function createPaperPattern(id: PaperPatternId): FoldPattern {
  switch (id) {
    case 'boat': return createPaperBoatPattern();
    case 'crane': return createPaperCranePattern();
    case 'fan': return createAccordionFanPattern();
    case 'popup_door': return createPopupDoorPattern();
  }
}

export const ALL_PAPER_PATTERNS: readonly PaperPatternId[] = ['boat', 'crane', 'fan', 'popup_door'];

/**
 * Evaluate continuous vertex positions at `t ∈ [0..1]` into pre-allocated `outPos` (zero allocs).
 * Optional `crumple` (`0..1`) adds deterministic organic trouble-scrap crinkling that melts away
 * cleanly as the paper unfolds and folds into a boat.
 */
export function evaluateFoldPositions(
  pattern: FoldPattern,
  t: number,
  outPos: Float32Array,
  crumple = 0,
): void {
  const p = clamp(t, 0, 1);
  const f0 = pattern.flatPositions;
  const f1 = pattern.midPositions;
  const f2 = pattern.foldedPositions;
  const n = pattern.vertexCount * 3;
  const cr = clamp(crumple, 0, 1);

  if (p <= 0.5) {
    const u = smoothstep01(p * 2);
    for (let i = 0; i < n; i++) outPos[i] = f0[i] + (f1[i] - f0[i]) * u;
  } else {
    const u = smoothstep01((p - 0.5) * 2);
    for (let i = 0; i < n; i++) outPos[i] = f1[i] + (f2[i] - f1[i]) * u;
  }

  if (cr > 1e-4) {
    for (let i = 0; i < pattern.vertexCount; i++) {
      const o = i * 3;
      // Contract lightly into a creased scrap ball while remaining strictly continuous!
      const s = 1 - cr * 0.44;
      const wx = Math.sin(i * 2.13 + 0.5) * 0.08 * cr;
      const wy = (0.14 + Math.cos(i * 1.77 + 0.9) * 0.10) * cr;
      const wz = Math.sin(i * 3.11 + 1.2) * 0.08 * cr;
      outPos[o] = outPos[o] * s + wx;
      outPos[o + 1] = outPos[o + 1] * s + wy;
      outPos[o + 2] = outPos[o + 2] * s + wz;
    }
  }
}

/**
 * Single continuous move: an upset crumpled trouble (`t = 0`) smooths, folds itself into a paper
 * boat (`t = 0.56`), settles smoothly down onto the water (`t = 0.68`), and floats gently away
 * (`t = 1.0`) with ZERO discontinuity in position, angle, or geometry!
 */
export function evaluateTroubleToBoatMove(
  t: number,
  opts: { startY?: number; waterY?: number; driftDistance?: number } = {},
): FoldMotionSample {
  const u = clamp(t, 0, 1);
  const startY = opts.startY ?? 0.52;
  const waterY = opts.waterY ?? 0.0;
  const driftDistance = opts.driftDistance ?? 2.4;

  // Phase 1 (0..0.56): crumple melts away as the sheet folds into the boat in mid-air.
  const foldProgress = smoothstep01(u / 0.58);
  const crumple = 1 - smoothstep01(u / 0.34);
  // Crease memory is strictly monotonic: the initial crumple leaves 0.45 crease, and folding deepens it to 1.0!
  const creaseMemory = Math.max(0.45, foldProgress);

  // Height glides smoothly from hovering trouble down onto the pond surface with zero drop snap.
  const settle = smoothstep01((u - 0.38) / 0.30);
  const floating = smoothstep01((u - 0.60) / 0.14);
  const bob = Math.sin(u * Math.PI * 10) * 0.022 * floating;
  const y = startY * (1 - settle) + waterY * settle + bob;

  // Gentle horizontal drift accelerates smoothly once settled on the water (C1 smoothstep!).
  const driftPhase = clamp((u - 0.42) / 0.58, 0, 1);
  const x = smoothstep01(driftPhase) * driftDistance;
  const z = Math.sin(driftPhase * Math.PI * 2.2) * 0.16 * floating;

  // Soft turning & rocking as the boat catches the stream current.
  const yaw = smoothstep01((u - 0.12) / 0.50) * 0.14 + Math.sin(u * Math.PI * 6) * 0.045 * floating;
  const roll = Math.sin(u * Math.PI * 8 + 0.6) * 0.055 * (floating * 0.8 + crumple * 0.5);
  const pitch = Math.sin(u * Math.PI * 5) * 0.035 * (floating * 0.6 + (1 - settle) * 0.5);

  return {
    position: [x, y, z],
    rotation: [pitch, yaw, roll],
    foldProgress,
    crumple,
    creaseMemory,
    floating,
  };
}
