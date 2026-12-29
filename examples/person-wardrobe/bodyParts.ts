/**
 * Builds the non-cloth body parts matching `examples/studio-person/`'s exact proportions:
 *   - bare lower legs (shown cleanly below the knee-length skirt in Outfit 2)
 *   - hands + curled fingers aligned squarely onto `handL/handR` bones (eliminates wrist gaps!)
 *   - cream low-top leather sneakers with gum soles & laces
 *   - solid merged button / rivet / horn-toggle hardware placed on **settled** cloth normals
 *   - simplified 15 m & 40 m clothed LOD meshes per outfit (<= 2,200 tris, 2 draws)
 *
 * Pure TypeScript (zero DOM / WebGL imports) — runs offline inside `bake.mjs`.
 */
import {
  WOMAN_DIMS,
  computeSkinWeights,
  ellipseArcAngle,
  legSection,
  lerp,
  smoothstep,
  torsoSection,
  type Vec3,
  type WeightHint,
} from './bodyModel';
import type { GarmentMesh, TrimStud } from './patternMesh';

export interface StaticMeshData {
  pos: number[];
  nrm: number[];
  uv: number[];
  col: number[];
  skinIdx: number[];
  skinWt: number[];
  idx: number[];
}

function emptyMesh(): StaticMeshData {
  return { pos: [], nrm: [], uv: [], col: [], skinIdx: [], skinWt: [], idx: [] };
}

const srgbToLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));

function pushVert(
  out: StaticMeshData,
  p: Vec3,
  uv: [number, number],
  rgb: readonly [number, number, number],
  hint: WeightHint,
) {
  out.pos.push(p[0], p[1], p[2]);
  out.nrm.push(0, 1, 0);
  out.uv.push(uv[0], uv[1]);
  out.col.push(srgbToLin(rgb[0]), srgbToLin(rgb[1]), srgbToLin(rgb[2]));
  const w = computeSkinWeights(p[0], p[1], p[2], hint);
  out.skinIdx.push(w.i0, w.i1, w.i2, w.i3);
  out.skinWt.push(w.w0, w.w1, w.w2, w.w3);
}

function addGrid(
  out: StaticMeshData,
  cols: number,
  rows: number,
  fn: (u: number, v: number) => { p: Vec3; uv?: [number, number]; rgb: readonly [number, number, number] },
  hint: WeightHint,
  flip = false,
) {
  const base = out.pos.length / 3;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const sample = fn(u, v);
      pushVert(out, sample.p, sample.uv ?? [u, 1 - v], sample.rgb, hint);
      if (i && j) {
        const c = base + j * (cols + 1) + i;
        const b = c - cols - 1;
        const a = b - 1;
        const d = c - 1;
        if (flip) out.idx.push(a, b, d, d, b, c);
        else out.idx.push(a, d, b, b, d, c);
      }
    }
  }
}

export function finalizeNormals(m: StaticMeshData) {
  const n = m.pos.length / 3;
  const nx = new Float32Array(n);
  const ny = new Float32Array(n);
  const nz = new Float32Array(n);
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = m.idx[i];
    const b = m.idx[i + 1];
    const c = m.idx[i + 2];
    const abx = m.pos[b * 3] - m.pos[a * 3];
    const aby = m.pos[b * 3 + 1] - m.pos[a * 3 + 1];
    const abz = m.pos[b * 3 + 2] - m.pos[a * 3 + 2];
    const acx = m.pos[c * 3] - m.pos[a * 3];
    const acy = m.pos[c * 3 + 1] - m.pos[a * 3 + 1];
    const acz = m.pos[c * 3 + 2] - m.pos[a * 3 + 2];
    const x = aby * acz - abz * acy;
    const y = abz * acx - abx * acz;
    const z = abx * acy - aby * acx;
    nx[a] += x;
    ny[a] += y;
    nz[a] += z;
    nx[b] += x;
    ny[b] += y;
    nz[b] += z;
    nx[c] += x;
    ny[c] += y;
    nz[c] += z;
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(nx[i], ny[i], nz[i]) || 1;
    m.nrm[i * 3] = nx[i] / l;
    m.nrm[i * 3 + 1] = ny[i] / l;
    m.nrm[i * 3 + 2] = nz[i] / l;
  }
}

function addRings(
  out: StaticMeshData,
  side: 1 | -1,
  rows: ReadonlyArray<readonly [y: number, hw: number, hd: number, xc: number, zc: number, rgb: readonly [number, number, number]]>,
  cols: number,
  hint: WeightHint,
  shadeFn?: (a: number, y: number, rgb: readonly [number, number, number]) => [number, number, number],
) {
  addGrid(
    out,
    cols,
    rows.length - 1,
    (u, v) => {
      const idxF = v * (rows.length - 1);
      const j = Math.min(rows.length - 1, Math.round(idxF));
      const [y, hw, hd, xc, zc, rgb] = rows[j];
      const a = (u - 0.5) * Math.PI * 2;
      const p: Vec3 = [side * (xc + hw * Math.sin(a)), y, zc - hd * Math.cos(a)];
      return { p, rgb: shadeFn ? shadeFn(a, y, rgb) : [rgb[0], rgb[1], rgb[2]] };
    },
    hint,
    side > 0,
  );
}

const SKIN_LIGHT: readonly [number, number, number] = [0.80, 0.57, 0.45];
const SKIN_KNUCKLE: readonly [number, number, number] = [0.73, 0.47, 0.36];
const SHOE_UPPER: readonly [number, number, number] = [0.92, 0.88, 0.79];
const SHOE_MID: readonly [number, number, number] = [0.83, 0.76, 0.66];
const SHOE_GUM: readonly [number, number, number] = [0.58, 0.40, 0.24];
const LACE_WHITE: readonly [number, number, number] = [0.98, 0.96, 0.90];
const EYELET_COL: readonly [number, number, number] = [0.62, 0.52, 0.39];

/** Build hands (aligned precisely onto `handL/handR` wrist joints) + optional bare legs under skirt. */
export function buildSkinMesh(high: boolean, bareLegs: boolean): StaticMeshData {
  const m = emptyMesh();
  const ha = WOMAN_DIMS.joints.handL; // (0.1881, 0.8308, -0.006)
  const handCols = high ? 12 : 7;
  const fingerCols = high ? 8 : 5;

  for (const side of [1, -1] as const) {
    const hint: WeightHint = side === 1 ? 'handL' : 'handR';
    // Palm aligned directly under wrist bone so sleeve cuffs never clip or gap!
    addRings(
      m,
      side,
      [
        [ha[1] + 0.026, 0.017, 0.018, ha[0] - 0.002, ha[2], SKIN_LIGHT],
        [ha[1] + 0.002, 0.020, 0.024, ha[0] - 0.001, ha[2], SKIN_LIGHT],
        [ha[1] - 0.032, 0.020, 0.034, ha[0] + 0.006, ha[2] + 0.004, SKIN_LIGHT],
        [ha[1] - 0.072, 0.019, 0.037, ha[0] + 0.010, ha[2] + 0.003, SKIN_KNUCKLE],
        [ha[1] - 0.088, 0.016, 0.032, ha[0] + 0.009, ha[2] + 0.004, SKIN_LIGHT],
        [ha[1] - 0.095, 0.003, 0.003, ha[0] + 0.004, ha[2] + 0.004, SKIN_LIGHT],
      ],
      handCols,
      hint,
      (a, _y, rgb) => {
        const s = 0.90 + 0.14 * Math.sin(a) - 0.06 * Math.cos(a);
        return [rgb[0] * s, rgb[1] * s, rgb[2] * s];
      },
    );
    // 4 curled fingers.
    for (let k = 0; k < 4; k++) {
      const zOff = ha[2] + k * 0.0175 - 0.025;
      const tipDrop = [0.132, 0.148, 0.153, 0.144][k];
      addRings(
        m,
        side,
        [
          [ha[1] - 0.070, 0.0085, 0.0085, ha[0] + 0.009, zOff, SKIN_KNUCKLE],
          [ha[1] - 0.095, 0.0080, 0.0080, ha[0] + 0.004, zOff, SKIN_LIGHT],
          [ha[1] - (0.075 + tipDrop) * 0.54, 0.0076, 0.0072, ha[0] - 0.008, zOff, SKIN_LIGHT],
          [ha[1] - tipDrop + 0.018, 0.0068, 0.0062, ha[0] - 0.022, zOff + 0.001, SKIN_LIGHT],
          [ha[1] - tipDrop + 0.014, 0.0015, 0.0015, ha[0] - 0.025, zOff + 0.002, SKIN_LIGHT],
        ],
        fingerCols,
        hint,
      );
    }
    // Thumb.
    addRings(
      m,
      side,
      [
        [ha[1] - 0.018, 0.012, 0.012, ha[0] + 0.002, ha[2] + 0.020, SKIN_LIGHT],
        [ha[1] - 0.048, 0.012, 0.012, ha[0] - 0.006, ha[2] + 0.032, SKIN_LIGHT],
        [ha[1] - 0.072, 0.010, 0.010, ha[0] - 0.013, ha[2] + 0.042, SKIN_KNUCKLE],
        [ha[1] - 0.093, 0.008, 0.008, ha[0] - 0.017, ha[2] + 0.042, SKIN_LIGHT],
        [ha[1] - 0.099, 0.0015, 0.0015, ha[0] - 0.018, ha[2] + 0.042, SKIN_LIGHT],
      ],
      fingerCols,
      hint,
    );

    if (bareLegs) {
      const lHint: WeightHint = side === 1 ? 'legL' : 'legR';
      const legCols = high ? 20 : 12;
      const ys = high
        ? [0.095, 0.118, 0.155, 0.21, 0.26, 0.31, 0.36, 0.41, 0.45, 0.48, 0.52, 0.58, 0.65, 0.72, 0.78]
        : [0.095, 0.155, 0.25, 0.32, 0.41, 0.47, 0.56, 0.68, 0.78];
      addGrid(
        m,
        legCols,
        ys.length - 1,
        (u, v) => {
          const j = Math.round(v * (ys.length - 1));
          const y = ys[j];
          const ls = legSection(y);
          const a = (u - 0.5) * Math.PI * 2;
          const p: Vec3 = [side * (ls.xc + ls.hw * Math.sin(a)), y, ls.zc - ls.hd * Math.cos(a)];
          const shade = 0.88 + 0.12 * Math.cos(a) - 0.08 * smoothstep(0.60, 0.78, y); // soft skirt underside shadow!
          return { p, rgb: [SKIN_LIGHT[0] * shade, SKIN_LIGHT[1] * shade, SKIN_LIGHT[2] * shade] };
        },
        lHint,
        side > 0,
      );
    }
  }
  finalizeNormals(m);
  return m;
}

/** Low-top cream leather sneakers with gum soles & laces (matches `street.ts` exact foot coordinates). */
export function buildShoesMesh(high: boolean): StaticMeshData {
  const m = emptyMesh();
  const cols = high ? 22 : 12;
  for (const side of [1, -1] as const) {
    const hint: WeightHint = side === 1 ? 'footL' : 'footR';
    addRings(
      m,
      side,
      [
        [122, 38, 54, 83, 0, SHOE_UPPER],
        [86, 48, 79, 83, 12, SHOE_UPPER],
        [62, 51, 115, 83, 47, SHOE_UPPER],
        [46, 53, 132, 83, 63, SHOE_MID],
        [36, 54, 132, 83, 63, [0.70, 0.61, 0.49]],
        [28, 54, 132, 83, 63, SHOE_UPPER],
        [26, 55, 133, 83, 63, [0.72, 0.56, 0.37]],
        [4, 54, 131, 83, 63, SHOE_GUM],
        [2, 1, 1, 83, 62, SHOE_GUM],
      ].map(([y, hw, hd, xc, zc, rgb]) => [
        (y as number) * 0.00095,
        (hw as number) * 0.000819,
        (hd as number) * 0.000837,
        (xc as number) * 0.001,
        (zc as number) * 0.000837,
        rgb as readonly [number, number, number],
      ]),
      cols,
      hint,
      (a, _y, rgb) => {
        const s = 0.90 + 0.12 * Math.sin(a) * side;
        return [rgb[0] * s, rgb[1] * s, rgb[2] * s];
      },
    );
    // Crisp flat sneaker laces!
    const laces = high ? 6 : 4;
    for (let l = 0; l < laces; l++) {
      addGrid(
        m,
        4,
        2,
        (u, v) => {
          const y = (94 - l * 7) * 0.00095 - 0.006 * v + Math.sin(Math.PI * u) * 0.0065;
          const x = side * (0.083 + (u - 0.5) * 0.044);
          const z = (85 + l * (high ? 11.7 : 16.2) + v * 5.8) * 0.00093;
          return { p: [x, y, z], rgb: v < 0.2 ? EYELET_COL : LACE_WHITE };
        },
        hint,
        false,
      );
    }
  }
  finalizeNormals(m);
  return m;
}

/**
 * Sample settled garment mesh by panel + flat cm coordinates `(xCm, yCm)` to get
 * exact 3D position + surface normal + skin weight hint for solid buttons & rivets.
 */
function samplePanelSurface(
  garments: readonly GarmentMesh[],
  panelId: string,
  xCm: number,
  yCm: number,
): { pos: Vec3; nrm: Vec3; hint: WeightHint } | null {
  for (const gm of garments) {
    const mp = gm.panels.find((p) => p.panel.id === panelId);
    if (!mp) continue;
    const { vertOffset: base, cols, rows } = mp;
    const stride = cols + 1;
    let bestVi = base;
    let bestD2 = 1e9;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const vi = base + j * stride + i;
        const dx = gm.uvCm[vi * 2] - xCm;
        const dy = gm.uvCm[vi * 2 + 1] - yCm;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestVi = vi;
        }
      }
    }
    const local = bestVi - base;
    const li = local % stride;
    const lj = Math.floor(local / stride);
    const px = gm.pos[bestVi * 3];
    const py = gm.pos[bestVi * 3 + 1];
    const pz = gm.pos[bestVi * 3 + 2];
    // Finite difference outward normal from adjacent grid vertices.
    const vR = base + lj * stride + Math.min(cols, li + 1);
    const vL = base + lj * stride + Math.max(0, li - 1);
    const vU = base + Math.min(rows, lj + 1) * stride + li;
    const vD = base + Math.max(0, lj - 1) * stride + li;
    const ux = gm.pos[vR * 3] - gm.pos[vL * 3];
    const uy = gm.pos[vR * 3 + 1] - gm.pos[vL * 3 + 1];
    const uz = gm.pos[vR * 3 + 2] - gm.pos[vL * 3 + 2];
    const vx = gm.pos[vU * 3] - gm.pos[vD * 3];
    const vy = gm.pos[vU * 3 + 1] - gm.pos[vD * 3 + 1];
    const vz = gm.pos[vU * 3 + 2] - gm.pos[vD * 3 + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (mp.panel.flipWinding) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    // Sanity check outward direction relative to body centerline.
    const outDot = nx * px + nz * pz;
    if (Math.abs(px) > 0.02 && outDot < -0.1 && Math.abs(nz) < 0.7) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    return { pos: [px, py, pz], nrm: [nx, ny, nz], hint: mp.panel.hint };
  }
  return null;
}

/** Merge solid domed buttons, metal jacket shank buttons, pocket rivets, and wood/horn toggles into 1 mesh. */
export function buildHardwareMesh(garments: readonly GarmentMesh[], studs: readonly TrimStud[], high: boolean): StaticMeshData {
  const m = emptyMesh();
  const segs = high ? 12 : 8;
  for (const s of studs) {
    const hit = samplePanelSurface(garments, s.panel, s.xCm, s.yCm);
    if (!hit) continue;
    const { pos: c, nrm: N, hint } = hit;
    const r = s.radiusCm * 0.01;
    const th = (s.thickCm ?? (s.kind === 'rivet' ? 0.22 : 0.34)) * 0.01;
    // Tangent frame orthogonal to `N`.
    const ref: Vec3 = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let tx = ref[1] * N[2] - ref[2] * N[1];
    let ty = ref[2] * N[0] - ref[0] * N[2];
    let tz = ref[0] * N[1] - ref[1] * N[0];
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    const bx = N[1] * tz - N[2] * ty;
    const by = N[2] * tx - N[0] * tz;
    const bz = N[0] * ty - N[1] * tx;

    const base = m.pos.length / 3;
    // Center crown vertex.
    const lift = th * 1.15;
    pushVert(m, [c[0] + N[0] * lift, c[1] + N[1] * lift, c[2] + N[2] * lift], [0.5, 0.5], s.rgb, hint);
    m.nrm[base * 3] = N[0];
    m.nrm[base * 3 + 1] = N[1];
    m.nrm[base * 3 + 2] = N[2];
    // Rim ring + seated base ring.
    for (let ring = 0; ring < 2; ring++) {
      const rr = ring === 0 ? r : r * 0.98;
      const hh = ring === 0 ? th * 0.72 : 0.0005;
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = c[0] + (tx * ca + bx * sa) * rr + N[0] * hh;
        const py = c[1] + (ty * ca + by * sa) * rr + N[1] * hh;
        const pz = c[2] + (tz * ca + bz * sa) * rr + N[2] * hh;
        const shade = ring === 1 ? 0.78 : 1.0;
        const vi = m.pos.length / 3;
        pushVert(m, [px, py, pz], [0.5 + 0.5 * ca, 0.5 + 0.5 * sa], [s.rgb[0] * shade, s.rgb[1] * shade, s.rgb[2] * shade], hint);
        const nx = ring === 0 ? N[0] * 0.7 + (tx * ca + bx * sa) * 0.7 : tx * ca + bx * sa;
        const ny = ring === 0 ? N[1] * 0.7 + (ty * ca + by * sa) * 0.7 : ty * ca + by * sa;
        const nz = ring === 0 ? N[2] * 0.7 + (tz * ca + bz * sa) * 0.7 : tz * ca + bz * sa;
        const nl = Math.hypot(nx, ny, nz) || 1;
        m.nrm[vi * 3] = nx / nl;
        m.nrm[vi * 3 + 1] = ny / nl;
        m.nrm[vi * 3 + 2] = nz / nl;
      }
    }
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      m.idx.push(base, base + 1 + i, base + 1 + ni);
      const a = base + 1 + i;
      const b = base + 1 + ni;
      const d = base + 1 + segs + i;
      const e = base + 1 + segs + ni;
      m.idx.push(a, d, b, b, d, e);
    }
  }
  return m;
}

/**
 * Simplified clothed whole-body LOD mesh matching existing 15 m / 40 m walker budgets
 * (`<= 2,200 tris`, `2 draws` — body mesh + head hair/face included inside 1 vertex-colored mesh!).
 */
export function buildDistantLod(
  level: 15 | 40,
  palette: {
    upper: readonly [number, number, number];
    inner: readonly [number, number, number];
    lower: readonly [number, number, number];
    legsAreBare: boolean;
    coatHemY?: number;
    skirtHemY?: number;
  },
): StaticMeshData {
  const m = emptyMesh();
  const tiny = level === 40;
  const cols = tiny ? 7 : 10;

  // Torso (upper outer + peeking inner strip).
  const yBot = palette.coatHemY ?? palette.skirtHemY ?? 0.945;
  const rowsY = palette.coatHemY
    ? [yBot, 0.65, 0.88, 1.04, 1.18, 1.31, 1.39]
    : palette.skirtHemY
      ? [yBot, 0.72, 0.90, 1.03, 1.16, 1.29, 1.39]
      : [yBot, 1.05, 1.16, 1.29, 1.39];
  addGrid(
    m,
    cols,
    rowsY.length - 1,
    (u, v) => {
      const y = rowsY[Math.round(v * (rowsY.length - 1))];
      const s = torsoSection(Math.max(0.82, y));
      const skirtFlare = palette.skirtHemY && y < 0.85 ? (0.85 - y) * 0.28 : 0;
      const coatFlare = palette.coatHemY && y < 0.82 ? (0.82 - y) * 0.16 : 0;
      const hw = s.hw + (palette.coatHemY ? 0.030 : 0.018) + skirtFlare + coatFlare;
      const hd = s.hd + (palette.coatHemY ? 0.036 : 0.018) + skirtFlare * 0.8 + coatFlare * 0.7;
      const a = (u - 0.5) * Math.PI * 2;
      const frontStrip = Math.abs(Math.sin(a)) < 0.28 && Math.cos(a) > 0 && y > 0.98;
      const rgb = palette.skirtHemY && y < 1.01
        ? palette.lower
        : frontStrip
          ? palette.inner
          : palette.upper;
      const shade = 0.88 + 0.12 * Math.cos(a);
      return {
        p: [hw * Math.sin(a), y, s.zc + hd * Math.cos(a)],
        rgb: [rgb[0] * shade, rgb[1] * shade, rgb[2] * shade],
      };
    },
    palette.coatHemY ? 'coat' : 'torso',
    true,
  );

  // Arms, legs, shoes.
  for (const side of [1, -1] as const) {
    const sh = WOMAN_DIMS.joints.upperArmL;
    const ha = WOMAN_DIMS.joints.handL;
    addRings(
      m,
      side,
      [
        [sh[1] + 0.02, 0.048, 0.052, sh[0], sh[2], palette.upper],
        [lerp(sh[1], ha[1], 0.5), 0.042, 0.046, lerp(sh[0], ha[0], 0.5), sh[2], palette.upper],
        [ha[1] + 0.01, 0.032, 0.034, ha[0], ha[2], palette.upper],
        [ha[1] - 0.06, 0.020, 0.026, ha[0], ha[2], SKIN_LIGHT],
      ],
      tiny ? 5 : 7,
      side === 1 ? 'armL' : 'armR',
    );
    const legCol = palette.legsAreBare ? SKIN_LIGHT : palette.lower;
    const topLegY = palette.skirtHemY ?? 0.83;
    addRings(
      m,
      side,
      [
        [topLegY, 0.082, 0.095, 0.083, -0.004, legCol],
        [lerp(topLegY, 0.10, 0.5), 0.064, 0.072, 0.083, 0.003, legCol],
        [0.10, 0.048, 0.054, 0.083, -0.002, legCol],
      ],
      tiny ? 6 : 8,
      side === 1 ? 'legL' : 'legR',
    );
    addRings(
      m,
      side,
      [
        [0.105, 0.034, 0.048, 0.083, 0.0, SHOE_UPPER],
        [0.042, 0.045, 0.11, 0.083, 0.052, SHOE_UPPER],
        [0.004, 0.045, 0.11, 0.083, 0.052, SHOE_GUM],
      ],
      tiny ? 6 : 8,
      side === 1 ? 'footL' : 'footR',
    );
  }

  // Neck, head & chestnut bob silhouette.
  addRings(
    m,
    1,
    [
      [1.47, 0.038, 0.041, 0, -0.003, SKIN_LIGHT],
      [1.39, 0.044, 0.048, 0, -0.005, SKIN_LIGHT],
    ],
    tiny ? 6 : 8,
    'neck',
  );
  addRings(
    m,
    1,
    [
      [1.685, 0.015, 0.015, 0, -0.004, SKIN_LIGHT],
      [1.635, 0.071, 0.084, 0, -0.004, SKIN_LIGHT],
      [1.565, 0.072, 0.092, 0, 0.010, SKIN_LIGHT],
      [1.485, 0.056, 0.074, 0, 0.016, SKIN_LIGHT],
      [1.452, 0.020, 0.025, 0, 0.030, SKIN_LIGHT],
    ],
    tiny ? 8 : 11,
    'head',
  );
  const HAIR_DARK: readonly [number, number, number] = [0.25, 0.15, 0.11];
  addGrid(
    m,
    tiny ? 9 : 13,
    tiny ? 4 : 6,
    (u, v) => {
      const angle = (u - 0.5) * 4.8;
      const f = Math.min(1, Math.sin(v * Math.PI) * 1.35 + 0.48);
      return {
        p: [Math.sin(angle) * 0.106 * f, 1.702 - v * 0.246, -0.012 - Math.cos(angle) * 0.118 * f],
        rgb: HAIR_DARK,
      };
    },
    'head',
    false,
  );
  addRings(
    m,
    1,
    [
      [1.708, 0.01, 0.01, 0, -0.006, HAIR_DARK],
      [1.678, 0.080, 0.093, 0, -0.006, HAIR_DARK],
      [1.632, 0.094, 0.105, 0, -0.006, HAIR_DARK],
    ],
    tiny ? 8 : 11,
    'head',
  );

  finalizeNormals(m);
  return m;
}

export { ellipseArcAngle };
