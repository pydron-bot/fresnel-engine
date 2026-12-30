/**
 * Job 165 — `'close'` bicubic B-spline vehicle builder (pure TypeScript, zero Three.js/DOM imports).
 *
 * Delivers showroom-grade continuous B-spline sheet metal, CDT2D-trimmed real circular wheel-arch
 * cutouts, recessed lamp housings & slatted grilles, flush glazing, clearcoat/trim/glass/alloy
 * material separation (`closeParts`), and plain cabin interiors for:
 *   - `'sedan'` (fastback midsize sedan)
 *   - `'suv'` (long-roof upright full-size SUV with wide solid D-pillar & roof rails)
 *   - `'pickup'` (crew-cab pickup with real cab-to-bed gap & trimmed continuous cargo bed)
 *
 * Target budget: 40,000–80,000 triangles per vehicle. Driven strictly by existing `VehicleMeasures`
 * so Studio's designer contract and all preset numbers stay completely unchanged.
 */
import type { Pt2 } from './cdt2d';
import type {
  CloseMaterialRole,
  VehicleLampSpec,
  VehicleLook,
  VehicleMeasures,
  VehicleMeshArrays, WheelRange,
  VehicleMetadata,
} from '../types';
import { hexToLinear, stylizeCurbsideHex } from '../presets';
import {
  add3, cross3, dot3, flat, gridF, interp1, lathe, len3, loft, makeFrame, mergeG, MeshCollector,
  mul3, panel, place, plate, rbox, rotG, rrect, scaleG, shiftG, sm,
  sub3, Surf, trimmed, tube, unit3, gapfloor,
  type GeomData, type RawMeshBucket, type Tri3, type V3,
} from './geo';
import type { PartialVehicleBodySpec } from './sedanBody';
import { buildSedanBody } from './sedanDetails';

const toCarXYZ = (p: V3): [number, number, number] => [p[1], p[2], p[0]];
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const linspace = (a: number, b: number, n: number): number[] =>
  n <= 1 ? [a] : Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

/** Monotonic knot arc-length arrays `(su, sv)` matching `trimmed()`'s exact length expectations. */
function surfArcs(surf: Surf): [number[], number[]] {
  const sMid = Math.floor(surf.ns * 0.5);
  const vMid = Math.floor(surf.nv * 0.5);
  const su: number[] = [0];
  let prev = surf.raw(0, vMid), acc = 0;
  for (let i = 1; i < surf.ns; i++) {
    const p = surf.raw(i, vMid);
    acc += Math.max(0.02, len3(sub3(p, prev)));
    prev = p;
    su.push(acc);
  }
  const sv: number[] = [0];
  prev = surf.raw(sMid, 0); acc = 0;
  for (let j = 1; j < surf.nv; j++) {
    const p = surf.raw(sMid, j);
    acc += Math.max(0.02, len3(sub3(p, prev)));
    prev = p;
    sv.push(acc);
  }
  return [su, sv];
}

const GLASS_ROLES = new Set<string>(['glass', 'glassdark', 'lens', 'lensred']);

function roleHex(role: string, paintHex: number, secondaryHex: number, look: VehicleLook, trimHex?: number): number {
  switch (role) {
    case 'paint': return paintHex;
    case 'secondary': return secondaryHex;
    case 'trim': return trimHex ?? (look === 'curbside' ? 0x262c36 : 0x1b2028);
    case 'black': return 0x0f1217;
    case 'dark': return 0x090c10;
    case 'under': return 0x12151a;
    case 'satin': return look === 'curbside' ? 0xadb6c2 : 0x9aa4b2;
    case 'chrome': return 0xdce3ec;
    case 'rubber': return 0x14171c;
    case 'tire': return 0x16191e;
    case 'alloy': return 0xc8d1dc;
    case 'alloydark': return 0x3b424d;
    case 'disc': return 0x8b949e;
    case 'caliper': return look === 'curbside' ? 0xd93829 : 0xb42a22;
    case 'glass': return 0x1a2c3e;
    case 'glassdark': return 0x0e1924;
    case 'lens': return 0xdde7f0;
    case 'lensred': return 0x7b1616;
    case 'led': return 0xfff8ea;
    case 'lowbeam': return 0xedf4ff;
    case 'tail': return 0xf22424;
    case 'amber': return 0xff981c;
    case 'reflector': return 0xd92525;
    case 'mirror': return 0xb8c8d8;
    case 'plate': return 0xe9eef4;
    case 'interior': return look === 'curbside' ? 0x453d36 : 0x2b3038;
    default: return paintHex;
  }
}

/** Add a clean plain interior (floor, seats, dashboard, center console, steering wheel) inside the cabin. */
function addPlainCabin(
  M: MeshCollector,
  opts: {
    xFront: number;
    xRear: number;
    width: number;
    floorZ: number;
    beltZ: number;
    roofZ: number;
    twoRow?: boolean;
  },
): void {
  const hw = opts.width * 0.41;
  const xDash = opts.xFront - 0.14;
  const xCushionF = opts.xFront - 0.68;
  const xBackR = opts.xRear + 0.18;
  const len = Math.max(0.8, opts.xFront - opts.xRear);
  const midX = (opts.xFront + opts.xRear) * 0.5;

  // Floor tub & center console
  M.add('body', 'dark', rbox(len, hw * 2.02, 0.06, 0.015, 1, 1, makeFrame([midX, 0, opts.floorZ])));
  M.add('body', 'interior', rbox(len * 0.58, 0.24, 0.30, 0.04, 2, 1, makeFrame([midX + len * 0.08, 0, opts.floorZ + 0.17])));
  // Dashboard & cowl hood
  M.add('body', 'interior', rbox(0.46, hw * 1.96, 0.34, 0.05, 2, 1, makeFrame([xDash, 0, opts.beltZ - 0.18])));
  M.add('body', 'trim', rbox(0.32, 0.42, 0.13, 0.03, 1, 1, makeFrame([xDash - 0.06, hw * 0.46, opts.beltZ + 0.01])));
  // Steering column & rim on driver side (+Y left)
  const wPos: V3 = [xDash - 0.30, hw * 0.46, opts.beltZ - 0.10];
  M.add('body', 'black', shiftG(rotG(lathe([[0.155, 0.016], [0.180, 0.016], [0.180, -0.016], [0.155, -0.016]], 16, 'x'), 'y', 22), wPos));
  M.add('body', 'trim', shiftG(rotG(rbox(0.24, 0.075, 0.075, 0.02, 1, 1), 'y', 22), add3(wPos, [0.11, 0, -0.02])));
  // Front bucket seats + headrests
  for (const s of [1, -1]) {
    const sy = s * hw * 0.46;
    M.add('body', 'interior', rbox(0.48, 0.44, 0.11, 0.03, 2, 1, makeFrame([xCushionF, sy, opts.floorZ + 0.24])));
    M.add('body', 'interior', place(rotG(rbox(0.11, 0.42, 0.56, 0.03, 2, 1), 'y', -14), makeFrame([xCushionF - 0.22, sy, opts.floorZ + 0.54])));
    M.add('body', 'interior', rbox(0.095, 0.22, 0.16, 0.03, 1, 1, makeFrame([xCushionF - 0.31, sy, Math.min(opts.roofZ - 0.16, opts.floorZ + 0.89)])));
  }
  // Rear bench + headrests
  if (opts.twoRow !== false && xCushionF - xBackR > 0.55) {
    M.add('body', 'interior', rbox(0.44, hw * 1.82, 0.11, 0.03, 2, 1, makeFrame([xBackR + 0.24, 0, opts.floorZ + 0.24])));
    M.add('body', 'interior', place(rotG(rbox(0.11, hw * 1.78, 0.52, 0.03, 2, 1), 'y', -12), makeFrame([xBackR + 0.02, 0, opts.floorZ + 0.52])));
    for (const hy of [-hw * 0.54, hw * 0.54]) {
      M.add('body', 'interior', rbox(0.09, 0.21, 0.15, 0.03, 1, 1, makeFrame([xBackR - 0.06, hy, Math.min(opts.roofZ - 0.16, opts.floorZ + 0.85)])));
    }
  }
  // Door card inner shoulders so side glass never looks paper-thin
  for (const s of [1, -1]) {
    M.add('body', 'dark', rbox(len * 0.86, 0.055, Math.max(0.28, opts.beltZ - opts.floorZ - 0.05), 0.015, 1, 1, makeFrame([midX, s * (hw * 1.02), (opts.floorZ + opts.beltZ) * 0.5])));
  }
}

/** Wheel placement helper matching headstart's axle/tire geometry in `x` forward, `y` left, `z` up frame. */
function makeWheelAndBrake(
  tr: number, tw: number, rimRatio: number, spokePairs: number, treadBlocks: number,
  caliperDeg: number, scaleY: number,
): RawMeshBucket[] {
  const M = new MeshCollector();
  const rr = tr * rimRatio;
  const rScale = tr / 0.335;
  const wScale = tw / 0.225;
  const hw = tw * 0.5;
  const n = 52;
  // Detailed tire profile with grooves
  const pr: Pt2[] = [
    [rr - 0.004 * rScale, 0.092 * wScale],
    [rr + 0.008 * rScale, hw * 0.96],
    [rr + (tr - rr) * 0.45, hw],
    [tr - 0.026 * rScale, hw * 0.97],
    [tr - 0.010 * rScale, hw * 0.84],
    [tr - 0.002 * rScale, hw * 0.68],
  ];
  for (const g of [hw * 0.44, hw * 0.14]) {
    pr.push([tr, g + 0.005 * wScale], [tr - 0.008 * rScale, g + 0.003 * wScale], [tr - 0.008 * rScale, g - 0.003 * wScale], [tr, g - 0.005 * wScale]);
  }
  const prof = [...pr, ...pr.slice().reverse().map(([r, y]): Pt2 => [r, -y])];
  M.add('wheel_L', 'tire', lathe(prof, n, 'y', 48), true);

  // Crisp shoulder tread blocks
  const blocks: GeomData[] = [];
  for (let i = 0; i < treadBlocks; i++) {
    for (const s of [1, -1]) {
      const b = rbox(0.016 * rScale, 0.011 * rScale, 0.036 * wScale, 0.002, 1, 1);
      const q: GeomData = {
        V: b.V.map((v) => [v[0], v[2] + s * hw * 0.80, v[1] + tr - 0.0075 * rScale]),
        F: b.F.map((f) => [f[0], f[2], f[1]]),
        N: b.N.map((nv) => [nv[0], nv[2], nv[1]]),
      };
      const t1 = rotG(q, 'x', -s * 16, [0, s * hw * 0.80, tr - 0.0075 * rScale]);
      blocks.push(rotG(t1, 'y', (360 / treadBlocks) * i + (s < 0 ? 180 / treadBlocks : 0)));
    }
  }
  M.add('wheel_L', 'tire', mergeG(blocks), true);

  // Rim barrel + split spokes + center cap + lug nuts
  const rimScale = rr / 0.2355;
  M.add('wheel_L', 'alloy', lathe([
    [rr - 0.004 * rimScale, hw * 0.82],
    [rr + 0.004 * rimScale, hw * 0.88],
    [rr - 0.012 * rimScale, hw * 0.84],
    [rr - 0.018 * rimScale, hw * 0.62],
    [rr - 0.026 * rimScale, -hw * 0.55],
    [rr + 0.002 * rimScale, -hw * 0.84],
  ], n, 'y', 56), true);

  const stepDeg = 360 / spokePairs;
  const spokes: GeomData[] = [];
  for (let i = 0; i < spokePairs; i++) {
    for (const s of [-1, 1]) {
      const secs: V3[][] = [];
      for (let k = 0; k < 4; k++) {
        const t = k / 3;
        const r = 0.048 * rimScale + (rr - 0.015 * rimScale - 0.048 * rimScale) * t;
        const a = s * (0.028 + 0.145 * Math.pow(t, 1.15));
        const y = (0.056 + 0.014 * t) * wScale;
        const wd = (0.017 - 0.004 * Math.sin(Math.PI * t)) * rimScale;
        const dp = (0.020 - 0.007 * t) * wScale;
        const pr2: Pt2[] = [[-wd, -dp], [-wd * 0.85, -0.001], [wd * 0.85, -0.001], [wd, -dp]];
        const c = Math.cos(a), q = Math.sin(a);
        secs.push(pr2.map(([u, v]): V3 => [r * q + u * c, y + v, r * c - u * q]));
      }
      spokes.push(rotG(loft(secs, [false, false]), 'y', stepDeg * i));
    }
  }
  M.add('wheel_L', 'alloy', mergeG(spokes), true);
  M.add('wheel_L', 'alloy', lathe([
    [0.030 * rimScale, 0.068 * wScale], [0.062 * rimScale, 0.060 * wScale], [0.070 * rimScale, 0.032 * wScale],
  ], 18, 'y', 56), true);
  M.add('wheel_L', 'black', lathe([
    [1e-4, 0.070 * wScale], [0.028 * rimScale, 0.068 * wScale], [0.030 * rimScale, 0.062 * wScale],
  ], 14), true);
  for (let i = 0; i < spokePairs; i++) {
    const lug = lathe([[1e-4, 0.066 * wScale], [0.008 * rimScale, 0.065 * wScale], [0.009 * rimScale, 0.052 * wScale]], 6, 'y', 20);
    M.add('wheel_L', 'chrome', rotG(shiftG(lug, [0, 0, 0.050 * rimScale]), 'y', stepDeg * i + stepDeg * 0.5), true);
  }

  // Brake rotor + hat + painted caliper
  M.add('brake_L', 'disc', lathe([
    [0.080 * rimScale, 0.030 * wScale], [0.162 * rimScale, 0.030 * wScale],
    [0.162 * rimScale, 0.005 * wScale], [0.080 * rimScale, 0.005 * wScale],
  ], 20), true);
  M.add('brake_L', 'alloydark', lathe([
    [1e-4, 0.046 * wScale], [0.078 * rimScale, 0.046 * wScale], [0.082 * rimScale, 0.024 * wScale],
  ], 12), true);
  const angs = Array.from({ length: 6 }, (_, i) => ((-34 + (68 * i) / 5) * Math.PI) / 180);
  const ry: Pt2[] = [
    [0.102 * rimScale, 0.040 * wScale], [0.150 * rimScale, 0.052 * wScale],
    [0.172 * rimScale, 0.042 * wScale], [0.172 * rimScale, 0], [0.102 * rimScale, 0],
  ];
  M.add('brake_L', 'caliper', rotG(loft(angs.map((t) => ry.map(([r, y]): V3 => [r * Math.cos(t), y, r * Math.sin(t)]))), 'y', caliperDeg), true);

  void scaleY;
  return M.toPlainArrays();
}

/** Lightweight round wheel & hub for `near` (28-seg + brake) and `traffic` (14-seg, zero tread/brake) LODs. */
function makeWheelNear(tr: number, tw: number, rimRatio: number, spokeCount: number, tireSegs = 28, includeBrake = true): RawMeshBucket[] {
  const M = new MeshCollector();
  const rr = tr * rimRatio;
  const hw = tw * 0.5;
  const n = tireSegs;
  // Closed outer-to-inner tire profile (keeps outward CCW normals identical on both `near` and `traffic`!).
  const prof: Pt2[] = includeBrake
    ? [[rr, hw * 0.85], [tr - 0.032, hw], [tr, hw * 0.72], [tr, -hw * 0.72], [tr - 0.032, -hw], [rr, -hw * 0.85]]
    : [[rr, hw * 0.85], [tr - 0.025, hw], [tr, hw * 0.72], [tr, -hw * 0.72], [tr - 0.025, -hw], [rr, -hw * 0.85]];
  M.add('wheel_L', 'tire', lathe(prof, n, 'y', 48), true);
  // Recessed dark barrel + flat metallic hub face & simple spokes so wheels never look like flat silver discs!
  M.add('wheel_L', includeBrake ? 'alloy' : 'alloydark', lathe(
    [[rr - 0.006, hw * 0.78], [rr + 0.004, hw * 0.84], [rr - 0.015, hw * 0.35], [rr - 0.018, -hw * 0.55]],
    n, 'y', 48,
  ), true);
  M.add('wheel_L', 'alloy', lathe([[1e-4, hw * 0.65], [rr * 0.25, hw * 0.62], [rr * 0.28, hw * 0.20]], 10, 'y', 48), true);
  const sSegs = includeBrake ? spokeCount : Math.min(5, spokeCount);
  for (let i = 0; i < sSegs; i++) {
    const a = (360 / sSegs) * i;
    const sp = rbox(rr * 0.11, hw * 0.16, rr * 0.78, 0.006, 1, 1, makeFrame([0, hw * 0.56, rr * 0.50]));
    M.add('wheel_L', 'alloy', rotG(sp, 'y', a), true);
  }
  if (includeBrake) {
    M.add('brake_L', 'disc', lathe([
      [rr * 0.32, hw * 0.22], [rr * 0.74, hw * 0.22], [rr * 0.74, hw * 0.06], [rr * 0.32, hw * 0.06],
    ], 16), true);
  }
  return M.toPlainArrays();
}

/** Add a recessed bucket cavity on a trimmed surface region (real inset lamp housing / grille opening). */
function addBucket(
  M: MeshCollector, surf: Surf, prm: Pt2[], T: Tri3[], lb: Map<string, string>,
  d: V3, wall: string, floor: string,
  opts?: { lens?: string; lensoff?: number; shrink?: number; inset?: number; floors?: boolean },
): void {
  if (!T.length) return;
  const eKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const idSet = new Set<number>();
  for (const t of T) { idSet.add(t[0]); idSet.add(t[1]); idSet.add(t[2]); }
  const ids = Array.from(idSet);
  const map = new Map<number, number>();
  ids.forEach((id, i) => map.set(id, i));
  const F: Tri3[] = T.map((t) => [map.get(t[0])!, map.get(t[1])!, map.get(t[2])!]);
  const P: V3[] = [], N: V3[] = [];
  for (const id of ids) {
    const r = surf.pn(prm[id][0], prm[id][1]);
    P.push(r.p); N.push(r.n);
  }
  if (opts?.lens) {
    panel(M, 'body', opts.lens, surf, prm, T, lb, { off: opts.lensoff ?? -0.002, strips: false, gap: 0.001, r: 0.0005 });
  }
  // Find boundary edges
  const cnt = new Map<string, [number, number]>();
  for (const [a, b, c] of F) {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = eKey(u, v);
      if (cnt.has(k)) cnt.delete(k); else cnt.set(k, [u, v]);
    }
  }
  const b = Array.from(cnt.values()).filter(([a, q]) => (lb.get(eKey(ids[a], ids[q])) ?? 'edge') !== 'edge');
  const vsSet = new Set<number>();
  for (const [a, q] of b) { vsSet.add(a); vsSet.add(q); }
  const vs = Array.from(vsSet);
  const kMap = new Map<number, number>();
  vs.forEach((v, i) => kMap.set(v, i));
  const c: V3 = [0, 0, 0];
  for (const p of P) { c[0] += p[0] / P.length; c[1] += p[1] / P.length; c[2] += p[2] / P.length; }
  const shrink = opts?.shrink ?? 0.9;
  const inset = opts?.inset ?? 0.004;
  const back = (q: V3): V3 => [c[0] + (q[0] - c[0]) + d[0], c[1] + (q[1] - c[1]) * shrink + d[1], c[2] + (q[2] - c[2]) * shrink + d[2]];
  const n = vs.length;
  const R0 = vs.map((v) => sub3(P[v], mul3(N[v], inset)));
  const R1 = vs.map((v) => back(P[v]));
  const V = [...R0, ...R1];
  const FF: Tri3[] = [];
  for (const [ea, eq] of b) {
    const a = kMap.get(ea)!, q = kMap.get(eq)!;
    FF.push([a, q, q + n], [a, q + n, a + n]);
  }
  M.add('body', wall, flat(V, FF), true);
  if (opts?.floors !== false) M.add('body', floor, { V: P.map(back), F, N }, true);
}

  // Add a smooth wheel-well liner arch + inner tub cap behind a wheel cutout.
function addWellLiner(M: MeshCollector, ax: number, arch: number, hub: number, hw: number, depth = 0.40, mirror = true): void {
  const na = 24;
  const R = arch + 0.004;
  const angs = linspace(-24, 204, na).map((d) => (d * Math.PI) / 180);
  const wV: V3[] = [];
  const yOut = hw - 0.065;
  const yIn = hw - depth;
  for (const yy of [yOut, yOut - depth * 0.6, yIn]) {
    for (const t of angs) wV.push([ax + R * Math.cos(t), yy, hub + R * Math.sin(t)]);
  }
  let wF = gridF(3, na);
  const wN = wV.map((v) => unit3([ax - v[0], 0, hub - v[2]]));
  if (dot3(cross3(sub3(wV[wF[0][1]], wV[wF[0][0]]), sub3(wV[wF[0][2]], wV[wF[0][0]])), wN[0]) < 0) {
    wF = wF.map((f) => [f[0], f[2], f[1]]);
  }
  M.add('body', 'under', { V: wV, F: wF, N: wN }, mirror);
  const inner = wV.slice(2 * na);
  const capV: V3[] = [...inner, [ax, yIn, hub]];
  let capF: Tri3[] = Array.from({ length: na - 1 }, (_, i) => [i, i + 1, na]);
  if (cross3(sub3(capV[capF[0][1]], capV[capF[0][0]]), sub3(capV[capF[0][2]], capV[capF[0][0]]))[1] < 0) {
    capF = capF.map((f) => [f[0], f[2], f[1]]);
  }
  M.add('body', 'under', flat(capV, capF), mirror);
}

/** Add a flat license plate frame with subtle dark top header & registration badge (no barcode!). */
function addClosePlate(M: MeshCollector, sx: 1 | -1, x: number, z: number): void {
  const fr = { R: [[0, sx, 0], [0, 0, 1], [sx, 0, 0]] as [V3, V3, V3], o: [x, 0, z] as V3 };
  M.add('body', 'trim', place(plate(rrect(0.32, 0.168, 0.012, 3), 0.008, 0.002), fr));
  M.add('body', 'plate', place(shiftG(plate(rrect(0.304, 0.152, 0.010, 3), 0.003, 0.001), [0, 0, 0.008]), fr));
  M.add('body', 'trim', place(shiftG(rbox(0.25, 0.015, 0.003, 0.001), [0, 0.055, 0.0105]), fr));
  M.add('body', 'amber', place(shiftG(rbox(0.022, 0.018, 0.003, 0.001), [0.116, 0.050, 0.0105]), fr));
}

function addSurfaceStrip(M: MeshCollector, surf: Surf, pts: Pt2[], off: number, w: number, t: number, mat: string, mirror = true): void {
  if (pts.length < 2) return;
  const P: V3[] = [], N: V3[] = [];
  for (const [s, v] of pts) {
    const r = surf.pn(s, v, off);
    P.push(r.p); N.push(r.n);
  }
  const q = rrect(1, 1, 0.35, 2);
  const secs: V3[][] = P.map((p, i) => {
    const prv = P[Math.max(0, i - 1)], nxt = P[Math.min(P.length - 1, i + 1)];
    const a = unit3(sub3(nxt, prv));
    const u = cross3(N[i], a);
    return q.map(([qx, qy]) => add3(p, add3(mul3(u, qx * w), mul3(N[i], qy * t))));
  });
  M.add('body', mat, loft(secs), mirror);
}

/** Add side mirror housing + stalk + glass + amber turn strip. */
function addCloseMirror(M: MeshCollector, baseX: number, baseY: number, baseZ: number, bigTow = false): [number, number, number] {
  const s = bigTow ? 1.38 : 1.0;
  const c: V3 = [baseX, baseY + 0.16 * s, baseZ + 0.06 * s];
  const housing = loft(
    Array.from({ length: 7 }, (_, i) => {
      const t = i / 6;
      const y = (-0.11 + 0.22 * t) * s;
      const w = t > 0 && t < 1 ? Math.pow(1 - Math.pow(Math.abs(2 * t - 1), 3.0), 0.45) * 0.5 + 0.05 : 0.05;
      const hh = (bigTow ? 0.105 : 0.072) * w * 2 * (1 - 0.12 * t);
      const dd = 0.068 * w * 2 * s;
      return Array.from({ length: 12 }, (_, j) => {
        const a = (j * Math.PI * 2) / 12;
        return [c[0] + (Math.cos(a) > 0 ? Math.cos(a) * dd : Math.cos(a) * 0.018 * s), c[1] + y, c[2] + Math.sin(a) * hh];
      });
    }),
  );
  M.add('body', bigTow ? 'trim' : 'paint', housing, true);
  const R: [V3, V3, V3] = [unit3([0.08, 1, 0]), [0, 0, 1], unit3([-1, 0.08, 0])];
  const gM = place(plate(rrect(0.175 * s, (bigTow ? 0.185 : 0.10) * s, 0.025, 3), 0.004, 0.001, 1), { R, o: add3(c, [-0.036 * s, 0, 0]) });
  M.add('body', 'mirror', gM, true);
  // Dual arms for tow mirror, sleek stalk for SUV/sedan
  if (bigTow) {
    for (const dz of [-0.05, 0.045]) {
      M.add('body', 'black', tube([[baseX, baseY - 0.04, baseZ + dz], [c[0] + 0.02, c[1] - 0.08, c[2] + dz]], 0.016, 6), true);
    }
    M.add('body', 'amber', rbox(0.028, 0.014, 0.09, 0.004, 1, 1, makeFrame([c[0] + 0.062 * s, c[1] + 0.10 * s, c[2]])), true);
  } else {
    M.add('body', 'black', tube([[baseX + 0.01, baseY - 0.06, baseZ - 0.03], [c[0], c[1] - 0.06, c[2] - 0.02]], 0.022, 6), true);
    M.add('body', 'amber', rbox(0.024, 0.10, 0.012, 0.003, 1, 1, makeFrame([c[0] + 0.058, c[1] + 0.02, c[2] - 0.005])), true);
  }
  return toCarXYZ(add3(c, [-0.038, 0, 0]));
}

/** Add flush pulled door handles on left & right sides (mirrored). */
function addCloseHandles(M: MeshCollector, surf: Surf, VL: (pts: Pt2[]) => Pt2[], xs: number[], z: number): void {
  for (const x0 of xs) {
    const q = VL([[x0, z]])[0];
    const { p: P, n: N } = surf.pn(q[0], q[1]);
    const secs = Array.from({ length: 6 }, (_, i) => {
      const t = -1 + (2 * i) / 5;
      const lift = 0.032 * (1 - Math.pow(Math.abs(t), 4)) + 0.006;
      return Array.from({ length: 6 }, (_, j) => {
        const a = (j * Math.PI * 2) / 6;
        return add3(add3(P, mul3(N, lift + Math.cos(a) * 0.006)), [0.105 * t, 0, Math.sin(a) * 0.014]);
      });
    });
    M.add('body', 'chrome', loft(secs), true);
    M.add('body', 'black', shiftG(rbox(0.11, 0.006, 0.044, 0.012, 1, 1), add3(P, [0, 0.002, 0])), true);
  }
}

/** Build the sculpted bicubic B-spline Full-Size SUV (`close` LOD, ~48k–68k tris). */
function buildCloseSuvRaw(m: VehicleMeasures, nearMode = false, isCrossover = false, trafficMode = false): {
  buckets: RawMeshBucket[];
  wheels: { position: [number, number, number]; radius: number; width: number; rear: boolean }[];
  mirrors: [number, number, number][];
  headLamps: [number, number, number][];
  tailLamps: [number, number, number][];
  markers: [number, number, number, boolean][];
} {
  const { length: L, width: W, height: H, wheelbase: WB, groundClearance: GC, wheelRadius: WR, wheelWidth: WW, hoodRatio } = m;
  const hw = W * 0.5;
  const xFront = L * 0.5;
  const xRear = -L * 0.5;
  const noseOver = clamp(L * 0.175, 0.72, 1.15);
  const fx = xFront - noseOver;
  const rx = fx - WB;
  const hub = WR;
  const arch = WR + 0.055;
  const sillZ = Math.max(GC + 0.06, 0.25);
  const beltZ = clamp(H * (1 - m.glassRatio * 0.90), 1.02, 1.24);
  const hoodZ = clamp(beltZ - 0.04, 0.96, 1.18);
  const cowlX = xFront - L * clamp(hoodRatio, 0.22, 0.34);
  const wsTopX = cowlX - 0.56;
  const tailX = xRear + 0.14;

  // Lower SUV control net (20 × 9) — smooth longitudinal flow, upright squared fascia, clean shoulder belt
  const xs = linspace(xFront - 0.48, xRear + 0.36, 10);
  const rows: [number, number, number, number, number, number, number][] = [
    [xFront - 0.09, sillZ, sillZ, sillZ + 0.02, sillZ + 0.08, hw * 0.90, xRear + 0.10],
    [xFront - 0.02, sillZ + 0.08, sillZ + 0.08, sillZ + 0.10, sillZ + 0.18, hw * 0.97, xRear + 0.03],
    [xFront, sillZ + 0.24, sillZ + 0.26, sillZ + 0.27, sillZ + 0.34, hw * 0.995, xRear],
    [xFront - 0.01, sillZ + 0.44, sillZ + 0.46, sillZ + 0.47, sillZ + 0.52, hw, xRear],
    [xFront - 0.03, hoodZ - 0.18, hoodZ - 0.14, beltZ - 0.14, beltZ - 0.10, hw * 0.995, xRear + 0.01],
    [xFront - 0.06, hoodZ - 0.04, beltZ - 0.02, beltZ, beltZ + 0.01, hw * 0.975, xRear + 0.03],
  ];
  const net: V3[][] = Array.from({ length: 20 }, () => new Array<V3>(9));
  const fxW = [0, 0.012, 0.04, 0.10, 0.24];
  const fyW = [0, 0.30, 0.60, 0.84, 0.96];
  const ryW = [0.97, 0.85, 0.60, 0.30, 0];
  const rxW = [0.22, 0.08, 0.03, 0.008, 0];
  for (let k = 0; k < rows.length; k++) {
    const [xf, zf, zs0, zs1, zr, Y, xr] = rows[k];
    for (let i = 0; i < 5; i++) net[i][k] = [xf - fxW[i], fyW[i] * Y, zf + (zs0 - zf) * (i / 4)];
    for (let i = 0; i < 10; i++) {
      const u = i / 9;
      net[5 + i][k] = [xs[i], Y - 0.008 * sm(0.55, 1.0, Math.abs(xs[i]) / (L * 0.5)), zs0 + (zs1 - zs0) * u];
    }
    for (let i = 0; i < 5; i++) net[15 + i][k] = [xr + rxW[i], ryW[i] * Y, zs1 + (zr - zs1) * (i / 4)];
  }
  // Upper shoulder & hood horizontal sheet (`k = 6..8`)
  for (let i = 0; i < 20; i++) {
    const p5 = net[i][5];
    const isHood = i <= 6;
    const innerX = isHood ? cowlX : i >= 14 ? xRear + 0.12 : p5[0];
    const innerY = i <= 4 ? p5[1] : i >= 15 ? p5[1] : hw * 0.84;
    const innerZ = isHood ? hoodZ + 0.07 + 0.022 * (1 - p5[1] / hw) : beltZ + 0.018;
    const p8: V3 = [innerX, innerY, innerZ];
    net[i][6] = [p5[0] + (p8[0] - p5[0]) * 0.35, p5[1] + (p8[1] - p5[1]) * 0.35, p5[2] + (p8[2] - p5[2]) * 0.35 + 0.014];
    net[i][7] = [p5[0] + (p8[0] - p5[0]) * 0.72, p5[1] + (p8[1] - p5[1]) * 0.72, p5[2] + (p8[2] - p5[2]) * 0.72 + 0.016];
    net[i][8] = p8;
  }
  const sculpt = (p: V3): V3 => {
    let [x, y, z] = p;
    const side = sm(hw * 0.72, hw * 0.90, y);
    for (const ax of [fx, rx]) {
      const r = Math.hypot(x - ax, z - hub);
      const t = (r - arch - 0.012) / 0.070;
      y += side * 0.022 * Math.exp(-t * t) * sm(beltZ + 0.02, beltZ - 0.14, z);
    }
    return [x, y, z];
  };
  const LS = new Surf(net, { sym0: true, sym1: true, post: sculpt });
  const VL = (pts: Pt2[]) => LS.inv(pts, [0, 2], (p) => p[1] > hw * 0.68);

  // Build SUV greenhouse (`13 × 9`): upright windshield, long flat roof to tailgate, solid wide D-pillar!
  const roofHalfW = hw * 0.79;
  const gX = linspace(cowlX + 0.05, tailX + 0.04, 13);
  const gNet: V3[][] = gX.map((xc, idx) => {
    const tFront = sm(cowlX + 0.05, wsTopX, xc);
    const tBack = sm(tailX + 0.02, tailX + (isCrossover ? 0.56 : 0.28), xc);
    const roofZ = beltZ + (H - beltZ) * Math.min(1, 0.08 + 0.92 * tFront) * ((isCrossover ? 0.88 : 0.95) + (isCrossover ? 0.12 : 0.05) * tBack);
    const yp = roofHalfW * ((isCrossover ? 0.91 : 0.96) + 0.04 * Math.sin((idx / 12) * Math.PI));
    const yb = hw * 0.95;
    const dx = yp - yb;
    const zb = beltZ - 0.01;
    const zp = roofZ - 0.03;
    const row: Pt2[] = [
      [yb + 0.012, zb - 0.05], [yb, zb], [yb + dx * 0.40, zb + (zp - zb) * 0.40],
      [yb + dx * 0.84, zb + (zp - zb) * 0.82], [yp, zp],
      [yp * 0.84, zp + (roofZ - zp) * 0.55], [yp * 0.58, roofZ - 0.005],
      [yp * 0.28, roofZ], [0, roofZ],
    ];
    return row.map(([y, z]): V3 => [xc - (idx === 12 ? 0.04 * (1 - y / Math.max(yb, 0.1)) : 0), y, z]);
  });
  const GS = new Surf(gNet, { vsym1: true });

  const M = new MeshCollector();
  const af = VL(linspace(-26, 206, trafficMode ? 12 : nearMode ? 14 : 26).map((a) => [fx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  const ar = VL(linspace(-26, 206, trafficMode ? 12 : nearMode ? 14 : 26).map((a) => [rx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  af[0][1] = af[af.length - 1][1] = ar[0][1] = ar[ar.length - 1][1] = 0;

  // Keep continuous body surface unsplit at doors so clearcoat reflections stay silky smooth (zero vertical creases!).
  const cl: [string, Pt2[], boolean][] = [
    ['arch', af, false], ['arch', ar, false],
    ['lamp', [[2.4, 3.6], [4.9, 3.6], [4.9, 4.9], [2.4, 4.9]], true],
    ['lamp', [[14.5, 3.8], [18.8, 3.8], [18.8, 4.9], [14.5, 4.9]], true],
    ['hole', [[0, 2.3], [2.25, 2.3], [2.25, 4.85], [0, 4.85]], false],
    ['hole', [[0, 0.7], [2.5, 0.7], [2.5, 1.9], [0, 1.9]], false],
    ['hole', [[16.4, 0.7], [19, 0.7], [19, 1.9], [16.4, 1.9]], false],
  ];
  const seeds: [string, number, number][] = [
    ['body', 9.0, 4.2], ['hood', 1.2, 6.8],
    ['hlamp', 3.6, 4.2], ['tlamp', 16.8, 4.3],
    ['grille', 0.6, 3.5], ['intake', 0.6, 1.3], ['diff', 18.0, 1.3],
    ['wellF', 6.1, 1.4], ['wellR', 13.0, 1.4],
  ];
  const [suL, svL] = surfArcs(LS);
  const td = trimmed(LS, cl, seeds, linspace(0, 19, trafficMode ? 20 : nearMode ? 26 : 44), linspace(0, 8, trafficMode ? 10 : nearMode ? 14 : 22), suL, svL);
  const bodyT = td.reg.get('body');
  if (bodyT) panel(M, 'body', 'paint', LS, td.prm, bodyT, td.lb, { strips: false, gap: 0, r: 0 });
  const hoodT = td.reg.get('hood');
  if (hoodT) panel(M, 'body', 'paint', LS, td.prm, hoodT, td.lb, { strips: false, gap: 0, r: 0 });
  // Crisp flush hairline door, hood & rocker shutlines lying on the unpinched clearcoat flank
  if (!trafficMode) {
    for (const s of [6.9, 9.4, 11.9]) addSurfaceStrip(M, LS, [[s, 0.55], [s, 2.5], [s, 4.9]], 0.002, 0.004, 0.0025, 'dark');
    addSurfaceStrip(M, LS, [[6.9, 0.55], [9.4, 0.55], [11.9, 0.55]], 0.002, 0.005, 0.0025, 'dark');
    addSurfaceStrip(M, LS, [[0, 5.2], [2.8, 5.2], [5.8, 5.2], [5.8, 8.0]], 0.002, 0.0045, 0.0025, 'dark');
  }
  // Lower SUV matte body cladding strip along rocker between wheel arches
  M.add('body', 'trim', rbox(WB - arch * 2.0, 0.06, 0.14, 0.015, 1, 1, makeFrame([(fx + rx) * 0.5, hw - 0.018, sillZ + 0.09])), true);

  // Recessed SUV grille, lower intake, diffuser, headlamps, taillamps
  const gT = td.reg.get('grille');
  if (gT) {
    if (trafficMode) panel(M, 'body', 'dark', LS, td.prm, gT, td.lb, { strips: false, off: -0.012, gap: 0, r: 0 });
    else {
      addBucket(M, LS, td.prm, gT, td.lb, [-0.085, 0, 0], 'black', 'dark');
      for (const v of [2.75, 3.25, 3.75, 4.25, 4.6]) addSurfaceStrip(M, LS, [[0, v], [1.1, v], [2.1, v]], -0.014, 0.014, 0.020, 'chrome');
    }
  }
  const iT = td.reg.get('intake');
  if (iT) {
    if (trafficMode) panel(M, 'body', 'dark', LS, td.prm, iT, td.lb, { strips: false, off: -0.008, gap: 0, r: 0 });
    else addBucket(M, LS, td.prm, iT, td.lb, [-0.10, 0, 0], 'trim', 'dark');
  }
  const dT = td.reg.get('diff');
  if (dT) {
    if (trafficMode) panel(M, 'body', 'satin', LS, td.prm, dT, td.lb, { strips: false, off: -0.006, gap: 0, r: 0 });
    else addBucket(M, LS, td.prm, dT, td.lb, [0.06, 0, 0.01], 'satin', 'dark');
  }
  const hlT = td.reg.get('hlamp');
  if (hlT) {
    if (trafficMode) panel(M, 'body', 'lowbeam', LS, td.prm, hlT, td.lb, { strips: false, off: 0.004, gap: 0, r: 0 });
    else {
      addBucket(M, LS, td.prm, hlT, td.lb, [-0.09, -0.02, 0], 'black', 'dark', { lens: 'lens' });
      addSurfaceStrip(M, LS, [[2.55, 3.85], [3.65, 3.85], [4.7, 4.0]], -0.016, 0.012, 0.010, 'led');
      addSurfaceStrip(M, LS, [[2.65, 4.35], [3.6, 4.35], [4.55, 4.4]], -0.022, 0.024, 0.014, 'lowbeam');
      addSurfaceStrip(M, LS, [[4.55, 4.05], [4.75, 4.45]], -0.018, 0.014, 0.010, 'amber');
    }
  }
  const tlT = td.reg.get('tlamp');
  if (tlT) {
    if (trafficMode) panel(M, 'body', 'tail', LS, td.prm, tlT, td.lb, { strips: false, off: 0.004, gap: 0, r: 0 });
    else {
      addBucket(M, LS, td.prm, tlT, td.lb, [0.07, -0.02, 0], 'black', 'dark', { lens: 'lensred' });
      addSurfaceStrip(M, LS, [[14.8, 4.35], [16.8, 4.35], [18.6, 4.35]], -0.012, 0.022, 0.008, 'tail');
      addSurfaceStrip(M, LS, [[15.0, 4.05], [17.0, 4.05], [18.5, 4.05]], -0.012, 0.012, 0.006, 'reflector');
    }
  }

  // Airtight `(s, v)` greenhouse trim loops with ZERO collinear boundary overlap!
  const gcl: [string, Pt2[], boolean][] = [
    ['glass', [[0, 4.45], [2.25, 4.45], [2.25, 8.0]], false],
    ['glass', [[10.75, 8.0], [10.75, 4.45], [12.0, 4.45]], false],
    ['dlo', [[2.45, 1.35], [5.25, 1.35], [5.25, 3.65], [3.10, 3.65]], true],
    ['bar', [[5.26, 1.35], [5.71, 1.35], [5.71, 3.65], [5.26, 3.65]], true],
    ['dlo', [[5.72, 1.35], [8.25, 1.35], [8.25, 3.65], [5.72, 3.65]], true],
    ['bar', [[8.26, 1.35], [8.67, 1.35], [8.67, 3.65], [8.26, 3.65]], true],
    ['dlo', [[8.68, 1.35], [10.45, 1.35], [10.45, 3.65], [8.68, 3.65]], true],
  ];
  const gsSeeds: [string, number, number][] = [
    ['ws', 1.1, 6.2], ['back', 11.3, 6.2],
    ['gf', 3.9, 2.5], ['bp', 5.48, 2.5], ['gr', 7.0, 2.5], ['bar', 8.46, 2.5], ['gq', 9.55, 2.5],
    ['roof', 6.2, 6.4], ['roof', 11.2, 2.2], ['roof', 1.1, 2.2],
  ];
  const [suG, svG] = surfArcs(GS);
  const gtd = trimmed(GS, gcl, gsSeeds, linspace(0, 12, trafficMode ? 16 : nearMode ? 22 : 32), linspace(0, 8, trafficMode ? 9 : nearMode ? 14 : 22), suG, svG);
  const roofT = gtd.reg.get('roof');
  if (roofT) panel(M, 'body', 'paint', GS, gtd.prm, roofT, gtd.lb, { gap: 0, r: 0, strips: false });
  // Satin beltline trim molding under SUV side windows
  if (!trafficMode) addSurfaceStrip(M, GS, [[2.35, 1.32], [6.0, 1.32], [10.50, 1.32]], 0.004, 0.012, 0.006, 'satin');
  for (const [n, mat] of [['ws', 'glass'], ['back', 'glassdark'], ['gf', 'glass'], ['gr', 'glassdark'], ['gq', 'glassdark'], ['bp', 'black'], ['bar', 'black']] as const) {
    const T = gtd.reg.get(n);
    if (T) panel(M, mat.startsWith('g') ? 'glass' : 'body', mat, GS, gtd.prm, T, gtd.lb, { strips: false, off: -0.004, gap: 0, r: 0 });
  }
  // Roof rails seated directly onto roof surface + subtle rear hatch spoiler + shark-fin antenna
  if (!trafficMode) {
    for (const y of [roofHalfW * 0.84, -roofHalfW * 0.84]) {
      M.add('body', 'satin', tube([[wsTopX - 0.16, y, H + 0.024], [tailX + 0.24, y, H + 0.018]], 0.016, 6));
      for (const px of [wsTopX - 0.24, (wsTopX + tailX) * 0.5, tailX + 0.30]) {
        M.add('body', 'black', rbox(0.11, 0.036, 0.042, 0.008, 1, 1, makeFrame([px, y, H - 0.004])));
      }
    }
  }
  M.add('body', 'paint', rbox(0.24, roofHalfW * 1.92, 0.05, 0.02, trafficMode ? 1 : 2, 1, makeFrame([tailX + 0.12, 0, H - 0.022])));
  // Solid lower tailgate panel & dark rear-glass perimeter bezel closing the SUV hatch airtight!
  M.add('body', 'paint', rbox(0.10, hw * 1.84, 0.14, 0.02, 1, 1, makeFrame([tailX + 0.10, 0, beltZ - 0.01])));
  for (const s of [1, -1]) {
    M.add('body', 'paint', rbox(0.16, 0.12, H - beltZ - 0.02, 0.02, 1, 1, makeFrame([tailX + 0.12, s * (roofHalfW * 0.96), (beltZ + H) * 0.5])));
  }
  if (!trafficMode) {
    M.add('body', 'black', rbox(0.03, roofHalfW * 1.78, 0.055, 0.01, 1, 1, makeFrame([tailX + 0.05, 0, beltZ + 0.06])));
    M.add('body', 'black', rbox(0.15, 0.036, 0.075, 0.012, 1, 1, makeFrame([tailX + 0.58, 0, H + 0.022])));
    // Front & rear plates + twin chrome exhaust tips
    addClosePlate(M, 1, xFront + 0.006, sillZ + 0.30);
    addClosePlate(M, -1, xRear - 0.004, beltZ - 0.32);
    for (const ey of [hw * 0.58, -hw * 0.58]) {
      M.add('body', 'chrome', shiftG(scaleG(lathe([[0.034, -0.10], [0.038, 0.002], [0.038, -0.10]], 16, 'x'), [-1, 1.35, 0.9]), [xRear + 0.08, ey, sillZ + 0.10]));
    }
  }
  // Underside + wheel wells + interior + mirrors + handles + wheels
  M.add('body', 'under', rbox(L - 0.5, hw * 1.72, 0.05, 0.01, 1, 1, makeFrame([0, 0, sillZ + 0.03])));
  if (!trafficMode) {
    addWellLiner(M, fx, arch, hub, hw, 0.44);
    addWellLiner(M, rx, arch, hub, hw, 0.44);
    addPlainCabin(M, { xFront: cowlX - 0.12, xRear: tailX + 0.55, width: W, floorZ: sillZ + 0.08, beltZ, roofZ: H });
  }
  const mL = trafficMode ? toCarXYZ([cowlX - 0.22, hw * 1.06, beltZ + 0.08]) : addCloseMirror(M, cowlX - 0.22, hw * 0.96, beltZ + 0.02, false);
  const mR: [number, number, number] = [-mL[0], mL[1], mL[2]];
  if (!trafficMode) addCloseHandles(M, LS, VL, [cowlX - 0.96, rx + 0.72], beltZ - 0.12);

  // Wheels + brakes
  const wheelBuckets = trafficMode ? makeWheelNear(WR, WW, 0.64, 5, 12, false) : nearMode ? makeWheelNear(WR, WW, 0.64, 5) : makeWheelAndBrake(WR, WW, 0.64, 6, 48, 200, W / 1.95);

  const track = hw - WW * 0.52;
  const pHl = LS.pn(3.6, 4.2).p;
  const pTl = LS.pn(16.8, 4.3).p;
  return {
    buckets: [...M.toPlainArrays(), ...wheelBuckets],
    wheels: [
      { position: [track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [-track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [track, hub, rx], radius: WR, width: WW, rear: true },
      { position: [-track, hub, rx], radius: WR, width: WW, rear: true },
    ],
    mirrors: [mL, mR],
    headLamps: [toCarXYZ(pHl), toCarXYZ([pHl[0], -pHl[1], pHl[2]])],
    tailLamps: [toCarXYZ(pTl), toCarXYZ([pTl[0], -pTl[1], pTl[2]])],
    markers: [],
  };
}

/** Build the sculpted bicubic B-spline Crew-Cab Pickup (`close` LOD, ~50k–72k tris). */
function buildClosePickupRaw(m: VehicleMeasures, nearMode = false, trafficMode = false): {
  buckets: RawMeshBucket[];
  wheels: { position: [number, number, number]; radius: number; width: number; rear: boolean }[];
  mirrors: [number, number, number][];
  headLamps: [number, number, number][];
  tailLamps: [number, number, number][];
  markers: [number, number, number, boolean][];
} {
  const { length: L, width: W, height: H, wheelbase: WB, groundClearance: GC, wheelRadius: WR, wheelWidth: WW, hoodRatio } = m;
  const hw = W * 0.5;
  const xFront = L * 0.5;
  const xRear = -L * 0.5;
  const noseOver = clamp(L * 0.165, 0.78, 1.15);
  const fx = xFront - noseOver;
  const rx = fx - WB;
  const hub = WR;
  const arch = WR + 0.068;
  const sillZ = Math.max(GC + 0.06, 0.28);
  const beltZ = clamp(H * (1 - m.glassRatio * 0.92), 1.08, 1.32);
  const hoodZ = clamp(beltZ - 0.01, 1.05, 1.28);
  const cowlX = xFront - L * clamp(hoodRatio, 0.20, 0.28);
  const xCabBack = rx + 0.88; // Generous crew cab ending ahead of rear axle
  const xBedFront = xCabBack - 0.04; // Real 4 cm cab-to-bed gap!
  const wsTopX = cowlX - 0.52;

  const M = new MeshCollector();

  // 1) Crew-cab front body (`xFront .. xCabBack`) — smooth continuous B-spline with CDT2D front arch cutout
  const cabXs = linspace(xFront - 0.44, xCabBack, 7);
  const cabRows: [number, number, number, number, number][] = [
    [xFront - 0.09, sillZ, sillZ, hw * 0.90, xCabBack],
    [xFront - 0.01, sillZ + 0.14, sillZ + 0.12, hw * 0.985, xCabBack],
    [xFront, sillZ + 0.36, sillZ + 0.36, hw * 0.998, xCabBack],
    [xFront - 0.01, sillZ + 0.58, sillZ + 0.58, hw, xCabBack],
    [xFront - 0.04, hoodZ - 0.10, beltZ - 0.06, hw * 0.985, xCabBack],
    [xFront - 0.08, hoodZ, beltZ, hw * 0.96, xCabBack],
  ];
  const cNet: V3[][] = Array.from({ length: 12 }, () => new Array<V3>(8));
  const fxW = [0, 0.01, 0.035, 0.09, 0.20];
  const fyW = [0, 0.32, 0.62, 0.86, 0.97];
  for (let k = 0; k < cabRows.length; k++) {
    const [xf, zf, zs, Y] = cabRows[k];
    for (let i = 0; i < 5; i++) cNet[i][k] = [xf - fxW[i], fyW[i] * Y, zf + (zs - zf) * (i / 4)];
    for (let i = 0; i < 7; i++) cNet[5 + i][k] = [cabXs[i], Y, zs];
  }
  for (let i = 0; i < 12; i++) {
    const p5 = cNet[i][5];
    const p7: V3 = i <= 6 ? [cowlX, p5[1], hoodZ + 0.05 + 0.025 * (1 - p5[1] / hw)] : [p5[0], hw * 0.84, beltZ + 0.01];
    cNet[i][6] = [p5[0] + (p7[0] - p5[0]) * 0.5, p5[1] + (p7[1] - p5[1]) * 0.5, p5[2] + (p7[2] - p5[2]) * 0.5 + 0.016];
    cNet[i][7] = p7;
  }
  const cSurf = new Surf(cNet, {
    sym0: true,
    post: (p: V3): V3 => {
      let [x, y, z] = p;
      const side = sm(hw * 0.72, hw * 0.90, y);
      const r = Math.hypot(x - fx, z - hub);
      const t = (r - arch - 0.012) / 0.070;
      y += side * 0.028 * Math.exp(-t * t) * sm(beltZ + 0.02, beltZ - 0.14, z);
      return [x, y, z];
    },
  });
  const VC = (pts: Pt2[]) => cSurf.inv(pts, [0, 2], (p) => p[1] > hw * 0.65);
  const af = VC(linspace(-26, 206, trafficMode ? 10 : nearMode ? 14 : 26).map((a) => [fx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  af[0][1] = af[af.length - 1][1] = 0;
  // Keep cab body continuous & silky smooth across doors (flush hairline shutlines, zero crease pinching!).
  const cabCL: [string, Pt2[], boolean][] = [
    ['arch', af, false],
    ['lamp', [[2.7, 3.2], [4.95, 3.2], [4.95, 4.9], [2.7, 4.9]], true],
    ['hole', [[0, 2.0], [2.45, 2.0], [2.45, 4.8], [0, 4.8]], false],
    ['hole', [[0, 0.7], [2.8, 0.7], [2.8, 1.7], [0, 1.7]], false],
  ];
  const cabSeeds: [string, number, number][] = [
    ['body', 8.4, 3.6], ['hlamp', 3.8, 4.0], ['grille', 0.8, 3.4], ['intake', 0.8, 1.2], ['wellF', 6.1, 1.4],
  ];
  const [suC, svC] = surfArcs(cSurf);
  const ctd = trimmed(cSurf, cabCL, cabSeeds, linspace(0, 11, trafficMode ? 16 : nearMode ? 20 : 28), linspace(0, 7, trafficMode ? 9 : nearMode ? 12 : 20), suC, svC);
  const cBodyT = ctd.reg.get('body');
  if (cBodyT) panel(M, 'body', 'paint', cSurf, ctd.prm, cBodyT, ctd.lb, { strips: false, gap: 0, r: 0 });
  if (!trafficMode) {
    for (const s of [6.9, 9.2]) addSurfaceStrip(M, cSurf, [[s, 0.25], [s, 2.5], [s, 4.9]], 0.002, 0.004, 0.0025, 'dark');
    addSurfaceStrip(M, cSurf, [[0, 5.1], [3.0, 5.1], [5.8, 5.1], [5.8, 7.0]], 0.002, 0.0045, 0.0025, 'dark');
  }
  const cGrille = ctd.reg.get('grille');
  if (cGrille) {
    if (trafficMode) panel(M, 'body', 'dark', cSurf, ctd.prm, cGrille, ctd.lb, { strips: false, off: -0.012, gap: 0, r: 0 });
    else {
      addBucket(M, cSurf, ctd.prm, cGrille, ctd.lb, [-0.095, 0, 0], 'black', 'dark');
      for (const v of [2.5, 3.1, 3.7, 4.35]) addSurfaceStrip(M, cSurf, [[0, v], [1.2, v], [2.3, v]], -0.015, 0.022, 0.022, 'chrome');
    }
  }
  const cIntake = ctd.reg.get('intake');
  if (cIntake) {
    if (trafficMode) panel(M, 'body', 'dark', cSurf, ctd.prm, cIntake, ctd.lb, { strips: false, off: -0.008, gap: 0, r: 0 });
    else addBucket(M, cSurf, ctd.prm, cIntake, ctd.lb, [-0.10, 0, 0], 'trim', 'dark');
  }
  const cHl = ctd.reg.get('hlamp');
  if (cHl) {
    if (trafficMode) panel(M, 'body', 'lowbeam', cSurf, ctd.prm, cHl, ctd.lb, { strips: false, off: 0.004, gap: 0, r: 0 });
    else {
      addBucket(M, cSurf, ctd.prm, cHl, ctd.lb, [-0.09, -0.02, 0], 'black', 'dark', { lens: 'lens' });
      addSurfaceStrip(M, cSurf, [[2.9, 3.5], [4.75, 3.5]], -0.016, 0.012, 0.010, 'led');
      addSurfaceStrip(M, cSurf, [[2.95, 4.2], [4.55, 4.2]], -0.022, 0.028, 0.016, 'lowbeam');
      addSurfaceStrip(M, cSurf, [[4.65, 3.6], [4.80, 4.6]], -0.018, 0.016, 0.010, 'amber');
    }
  }
  // Front chrome tow hooks + license plate + running boards
  if (!trafficMode) {
    for (const ty of [0.38, -0.38]) M.add('body', 'chrome', rbox(0.14, 0.07, 0.06, 0.018, 1, 1, makeFrame([xFront - 0.01, ty, sillZ + 0.14])));
    addClosePlate(M, 1, xFront + 0.008, sillZ + 0.25);
  }
  for (const s of [1, -1]) M.add('body', 'trim', rbox(cowlX - xCabBack - 0.10, 0.17, 0.055, 0.012, 1, 1, makeFrame([(cowlX + xCabBack) * 0.5, s * (hw + 0.03), sillZ - 0.02])));

  // 2) Crew-cab greenhouse (`cowlX .. xCabBack`) — deterministic `(s, v)` windows, GUARANTEED painted roof & pillars!
  const roofHalfW = hw * 0.80;
  const gX = linspace(cowlX + 0.04, xCabBack + 0.02, 9);
  const gNet: V3[][] = gX.map((xc, idx) => {
    const tF = sm(cowlX + 0.04, wsTopX, xc);
    const roofZ = beltZ + (H - beltZ) * (0.08 + 0.92 * tF);
    const yp = roofHalfW * (0.97 + 0.03 * Math.sin((idx / 8) * Math.PI));
    const yb = hw * 0.955;
    const dx = yp - yb;
    const zb = beltZ - 0.01;
    const zp = roofZ - 0.03;
    const row: Pt2[] = [
      [yb + 0.012, zb - 0.05], [yb, zb], [yb + dx * 0.44, zb + (zp - zb) * 0.44],
      [yb + dx * 0.86, zb + (zp - zb) * 0.84], [yp, zp],
      [yp * 0.82, zp + (roofZ - zp) * 0.55], [yp * 0.52, roofZ - 0.004], [yp * 0.24, roofZ], [0, roofZ],
    ];
    return row.map(([y, z]): V3 => [xc, y, z]);
  });
  const cGS = new Surf(gNet, { vsym1: true });
  // Airtight `(s, v)` crew-cab trim loop touching `s = 0` & `v = 8` borders -> GUARANTEED solid painted roof & C-pillar!
  const cgCL: [string, Pt2[], boolean][] = [
    ['glass', [[0, 4.45], [2.15, 4.45], [2.15, 8.0]], false],
    ['dlo', [[2.35, 1.35], [4.55, 1.35], [4.55, 3.65], [2.85, 3.65]], true],
    ['bar', [[4.55, 1.35], [5.00, 1.35], [5.00, 3.65], [4.55, 3.65]], true],
    ['dlo', [[5.00, 1.35], [6.85, 1.35], [6.85, 3.65], [5.00, 3.65]], true],
  ];
  const [suCG, svCG] = surfArcs(cGS);
  const cgtd = trimmed(cGS, cgCL, [
    ['ws', 1.1, 6.2], ['gf', 3.6, 2.5], ['bp', 4.77, 2.5], ['gr', 5.9, 2.5],
    ['roof', 5.0, 6.4], ['roof', 1.1, 2.2], ['roof', 7.4, 2.2],
  ], linspace(0, 8, trafficMode ? 10 : nearMode ? 16 : 22), linspace(0, 8, trafficMode ? 7 : nearMode ? 12 : 18), suCG, svCG);
  const cRoof = cgtd.reg.get('roof');
  if (cRoof) panel(M, 'body', 'paint', cGS, cgtd.prm, cRoof, cgtd.lb, { gap: 0, r: 0, strips: false });
  if (!trafficMode) addSurfaceStrip(M, cGS, [[2.30, 1.32], [4.8, 1.32], [6.90, 1.32]], 0.004, 0.012, 0.006, 'satin');
  for (const [n, mat] of [['ws', 'glass'], ['gf', 'glass'], ['gr', 'glassdark'], ['bp', 'black']] as const) {
    const T = cgtd.reg.get(n);
    if (T) panel(M, mat.startsWith('g') ? 'glass' : 'body', mat, cGS, cgtd.prm, T, cgtd.lb, { strips: false, off: -0.004, gap: 0, r: 0 });
  }
  // Upright solid painted rear cab wall + sliding rear cab glass + amber clearance roof markers!
  M.add('body', 'paint', rbox(0.08, hw * 1.88, beltZ - sillZ + 0.04, 0.02, trafficMode ? 1 : 2, 1, makeFrame([xCabBack, 0, (sillZ + beltZ) * 0.5])));
  M.add('body', 'paint', rbox(0.08, roofHalfW * 2.02, H - beltZ - 0.02, 0.03, trafficMode ? 1 : 2, 1, makeFrame([xCabBack, 0, (beltZ + H) * 0.5])));
  M.add('glass', 'glassdark', rbox(0.04, roofHalfW * 1.62, (H - beltZ) * 0.68, 0.02, 1, 1, makeFrame([xCabBack - 0.038, 0, (beltZ + H) * 0.52])));
  const markers: [number, number, number, boolean][] = [];
  for (const my of [-0.52, -0.26, 0, 0.26, 0.52]) {
    const mp: V3 = [wsTopX - 0.14, my, H + 0.015];
    if (!trafficMode || my === 0 || Math.abs(my) > 0.4) M.add('body', 'amber', rbox(0.065, 0.075, 0.026, 0.008, 1, 1, makeFrame(mp)));
    markers.push([mp[1], mp[2], mp[0], false]);
  }

  // 3) Separate sculpted continuous B-spline pickup bed (`xBedFront .. xRear`) with real CDT2D rear arch cutout!
  const bedTopZ = beltZ - 0.02;
  const bedFloorZ = sillZ + 0.34;
  const bedXs = linspace(xBedFront, xRear + 0.06, 9);
  const bedZs = linspace(sillZ + 0.04, bedTopZ, 7);
  const bedNet: V3[][] = bedXs.map((bx) =>
    bedZs.map((bz) => {
      const yFlare = hw * (0.97 + 0.025 * Math.sin(((bz - sillZ) / Math.max(0.2, bedTopZ - sillZ)) * Math.PI));
      return [bx, yFlare, bz];
    }),
  );
  const bSurf = new Surf(bedNet, {
    post: (p: V3): V3 => {
      let [x, y, z] = p;
      const r = Math.hypot(x - rx, z - hub);
      const t = (r - arch - 0.01) / 0.068;
      y += 0.036 * Math.exp(-t * t) * sm(bedTopZ, bedTopZ - 0.16, z);
      return [x, y, z];
    },
  });
  const VB = (pts: Pt2[]) => bSurf.inv(pts, [0, 2], (p) => p[1] > hw * 0.5);
  const ar = VB(linspace(-26, 206, trafficMode ? 10 : nearMode ? 14 : 26).map((a) => [rx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  ar[0][1] = ar[ar.length - 1][1] = 0;
  const [suB, svB] = surfArcs(bSurf);
  const btd = trimmed(bSurf, [['arch', ar, false]], [['bedside', 1.2, 4.2], ['bedside', 6.8, 4.2], ['wellR', 4.0, 1.4]], linspace(0, 8, trafficMode ? 14 : nearMode ? 16 : 24), linspace(0, 6, trafficMode ? 9 : nearMode ? 12 : 16), suB, svB);
  const bsT = btd.reg.get('bedside');
  if (bsT) panel(M, 'body', 'paint', bSurf, btd.prm, bsT, btd.lb, { strips: !nearMode, gap: nearMode ? 0 : 0.002, r: nearMode ? 0 : 0.0016 });

  // Dark ribbed inner bed liner, rail caps, inner bed walls & upright sculpted tailgate
  const bedLen = xBedFront - xRear;
  const bedMidX = (xBedFront + xRear) * 0.5;
  M.add('body', 'trim', rbox(bedLen - 0.04, hw * 1.72, 0.06, 0.01, 1, 1, makeFrame([bedMidX, 0, bedFloorZ])));
  if (!trafficMode) {
    for (let i = -4; i <= 4; i++) {
      M.add('body', 'dark', rbox(bedLen - 0.16, 0.045, 0.025, 0.005, 1, 1, makeFrame([bedMidX, i * hw * 0.17, bedFloorZ + 0.036])));
    }
  }
  M.add('body', 'trim', rbox(0.08, hw * 1.88, bedTopZ - sillZ, 0.015, 1, 1, makeFrame([xBedFront - 0.04, 0, (sillZ + bedTopZ) * 0.5])));
  for (const s of [1, -1]) {
    M.add('body', 'trim', rbox(bedLen, 0.11, 0.042, 0.012, 1, 1, makeFrame([bedMidX, s * (hw * 0.90), bedTopZ + 0.016])));
    M.add('body', 'trim', rbox(bedLen - 0.08, 0.10, bedTopZ - bedFloorZ, 0.01, 1, 1, makeFrame([bedMidX, s * (hw * 0.85), (bedFloorZ + bedTopZ) * 0.5])));
    // Wheel-well inner bump inside bed
    if (!trafficMode) M.add('body', 'dark', rbox(arch * 1.9, 0.24, arch * 0.85, 0.05, 2, 1, makeFrame([rx, s * (hw * 0.72), bedFloorZ + arch * 0.34])));
  }
  // Sculpted tailgate + handle + vertical LED taillamps + chrome step bumper
  M.add('body', 'paint', rbox(0.11, hw * 1.86, bedTopZ - bedFloorZ + 0.06, 0.02, trafficMode ? 1 : 2, 1, makeFrame([xRear + 0.06, 0, (bedFloorZ + bedTopZ) * 0.5])));
  if (!trafficMode) {
    M.add('body', 'trim', rbox(0.125, hw * 1.84, 0.045, 0.01, 1, 1, makeFrame([xRear + 0.06, 0, bedTopZ + 0.015])));
    M.add('body', 'black', rbox(0.04, 0.22, 0.075, 0.01, 1, 1, makeFrame([xRear - 0.005, 0, bedTopZ - 0.14])));
  }
  for (const s of [1, -1]) {
    const ty = s * (hw * 0.91);
    M.add('body', 'black', rbox(0.09, 0.12, 0.42, 0.015, 1, 1, makeFrame([xRear + 0.02, ty, bedTopZ - 0.28])));
    M.add('body', 'tail', rbox(0.05, 0.085, 0.34, 0.012, 1, 1, makeFrame([xRear - 0.02, ty, bedTopZ - 0.28])));
    if (!trafficMode) M.add('body', 'lens', rbox(0.04, 0.065, 0.08, 0.008, 1, 1, makeFrame([xRear - 0.025, ty, bedTopZ - 0.36])));
  }
  M.add('body', 'chrome', rbox(0.20, hw * 1.98, 0.20, 0.03, trafficMode ? 1 : 2, 1, makeFrame([xRear - 0.02, 0, sillZ + 0.24])));
  if (!trafficMode) {
    M.add('body', 'black', rbox(0.22, hw * 0.72, 0.035, 0.008, 1, 1, makeFrame([xRear - 0.03, 0, sillZ + 0.335])));
    addClosePlate(M, -1, xRear - 0.125, sillZ + 0.22);
  }
  // Underframe + wheel wells + interior + tow mirrors + handles + wheels
  M.add('body', 'under', rbox(L - 0.4, hw * 1.65, 0.06, 0.01, 1, 1, makeFrame([0, 0, sillZ + 0.06])));
  if (!trafficMode) {
    addWellLiner(M, fx, arch, hub, hw, 0.46);
    addWellLiner(M, rx, arch, hub, hw, 0.46);
    addPlainCabin(M, { xFront: cowlX - 0.10, xRear: xCabBack + 0.08, width: W, floorZ: sillZ + 0.10, beltZ, roofZ: H });
  }
  const mL = trafficMode ? toCarXYZ([cowlX - 0.24, hw * 1.12, beltZ + 0.08]) : addCloseMirror(M, cowlX - 0.24, hw * 0.96, beltZ + 0.04, true);
  const mR: [number, number, number] = [-mL[0], mL[1], mL[2]];
  if (!trafficMode) addCloseHandles(M, cSurf, VC, [cowlX - 0.85, xCabBack + 0.38], beltZ - 0.14);

  const wheelBuckets = trafficMode ? makeWheelNear(WR, WW, 0.64, 5, 12, false) : nearMode ? makeWheelNear(WR, WW, 0.64, 5) : makeWheelAndBrake(WR, WW, 0.60, 6, 56, 200, W / 2.02);

  const track = hw - WW * 0.50;
  const pHl = cSurf.pn(3.8, 4.0).p;
  return {
    buckets: [...M.toPlainArrays(), ...wheelBuckets],
    wheels: [
      { position: [track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [-track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [track, hub, rx], radius: WR, width: WW, rear: true },
      { position: [-track, hub, rx], radius: WR, width: WW, rear: true },
    ],
    mirrors: [mL, mR],
    headLamps: [toCarXYZ(pHl), toCarXYZ([pHl[0], -pHl[1], pHl[2]])],
    tailLamps: [[hw * 0.91, bedTopZ - 0.28, xRear - 0.03], [-hw * 0.91, bedTopZ - 0.28, xRear - 0.03]],
    markers,
  };
}

/** Expand raw body/wheel buckets into per-material typed arrays + merged body/glass/combined buffers. */
function packBuckets(
  buckets: RawMeshBucket[],
  wheels: { position: [number, number, number]; radius: number; width: number; rear: boolean }[],
  paintHex: number,
  secondaryHex: number,
  look: VehicleLook,
  trimHex?: number,
): {
  body: VehicleMeshArrays;
  glass: VehicleMeshArrays;
  combined: VehicleMeshArrays;
  wheelRanges: WheelRange[];
  closeParts: Partial<Record<CloseMaterialRole, VehicleMeshArrays>>;
} {
  type Acc = { pos: number[]; norm: number[]; col: number[]; idx: number[] };
  const roleAcc = new Map<string, Acc>();
  const getAcc = (role: string): Acc => {
    let a = roleAcc.get(role);
    if (!a) { a = { pos: [], norm: [], col: [], idx: [] }; roleAcc.set(role, a); }
    return a;
  };
  const bodyAcc: Acc = { pos: [], norm: [], col: [], idx: [] };
  const glassAcc: Acc = { pos: [], norm: [], col: [], idx: [] };
  const combAcc: Acc = { pos: [], norm: [], col: [], idx: [] };

  const pushBucket = (acc: Acc, b: RawMeshBucket, offset: [number, number, number], flipX: boolean, rgb: [number, number, number]) => {
    const base = acc.pos.length / 3;
    const p = b.positions, n = b.normals, ix = b.indices;
    for (let i = 0; i < p.length; i += 3) {
      acc.pos.push((flipX ? -p[i] : p[i]) + offset[0], p[i + 1] + offset[1], p[i + 2] + offset[2]);
      acc.norm.push(flipX ? -n[i] : n[i], n[i + 1], n[i + 2]);
      acc.col.push(rgb[0], rgb[1], rgb[2]);
    }
    if (flipX) {
      for (let i = 0; i < ix.length; i += 3) acc.idx.push(base + ix[i], base + ix[i + 2], base + ix[i + 1]);
    } else {
      for (let i = 0; i < ix.length; i++) acc.idx.push(base + ix[i]);
    }
  };

  for (const b of buckets) {
    if (b.part.startsWith('wheel_') || b.part.startsWith('brake_')) continue;
    const role = b.mat;
    const rgb = hexToLinear(roleHex(role, paintHex, secondaryHex, look, trimHex));
    pushBucket(getAcc(role), b, [0, 0, 0], false, rgb);
    pushBucket(GLASS_ROLES.has(role) ? glassAcc : bodyAcc, b, [0, 0, 0], false, rgb);
    pushBucket(combAcc, b, [0, 0, 0], false, rgb);
  }
  // Stamp wheel/brake template onto all 4 corners (mirrored cleanly on right side)
  const wheelTemplates = buckets.filter((b) => b.part === 'wheel_L' || b.part === 'brake_L');
  const wheelRanges: WheelRange[] = [];
  for (const [index, w] of wheels.entries()) {
    const flipX = w.position[0] < 0;
    for (const b of wheelTemplates) {
      const rgb = hexToLinear(roleHex(b.mat, paintHex, secondaryHex, look, trimHex));
      pushBucket(getAcc(b.mat), b, w.position, flipX, rgb);
      pushBucket(bodyAcc, b, w.position, flipX, rgb);
      const first = combAcc.pos.length / 3;
      pushBucket(combAcc, b, w.position, flipX, rgb);
      const axle = index >> 1, spin = b.mat !== 'caliper', prior = wheelRanges.at(-1);
      if (prior && prior.axle === axle && prior.spin === spin) prior.end = combAcc.pos.length / 3;
      else wheelRanges.push({ first, end: combAcc.pos.length / 3, axle, spin });
    }
  }

  const finalize = (a: Acc): VehicleMeshArrays => ({
    positions: new Float32Array(a.pos),
    normals: new Float32Array(a.norm),
    colors: new Float32Array(a.col),
    indices: new Uint32Array(a.idx),
    triangleCount: Math.floor(a.idx.length / 3),
  });

  const closeParts: Partial<Record<CloseMaterialRole, VehicleMeshArrays>> = {};
  for (const [role, acc] of roleAcc) {
    if (acc.idx.length > 0) closeParts[role as CloseMaterialRole] = finalize(acc);
  }
  return {
    body: finalize(bodyAcc),
    glass: finalize(glassAcc),
    combined: finalize(combAcc),
    wheelRanges,
    closeParts,
  };
}

function buildCloseVanRaw(m: VehicleMeasures, nearMode = false, trafficMode = false): {
  buckets: RawMeshBucket[];
  wheels: { position: [number, number, number]; radius: number; width: number; rear: boolean }[];
  mirrors: [number, number, number][];
  headLamps: [number, number, number][];
  tailLamps: [number, number, number][];
  markers: [number, number, number, boolean][];
} {
  const { length: L, width: W, height: H, wheelbase: WB, groundClearance: GC, wheelRadius: WR, wheelWidth: WW } = m;
  const hw = W * 0.5;
  const xFront = L * 0.5;
  const xRear = -L * 0.5;
  const fx = xFront - clamp(L * 0.165, 0.85, 1.15);
  const rx = fx - WB;
  const hub = WR;
  const arch = WR + 0.056;
  const sillZ = Math.max(GC + 0.04, 0.24);
  const beltZ = clamp(sillZ + 1.02, 1.18, 1.42);
  const roofH = H;
  const wsBaseX = xFront - 0.58;
  const wsTopX = xFront - 1.32;
  const M = new MeshCollector();

  // Continuous sculpted cargo van hull (`xRear .. xFront`) with swept aerodynamic nose & rounded roof crown!
  const xs = linspace(xRear + 0.08, xFront - 0.42, 10).reverse();
  const net: V3[][] = Array.from({ length: xs.length + 5 }, () => new Array<V3>(8));
  const fxW = [0, 0.012, 0.04, 0.10, 0.24];
  const fyW = [0, 0.30, 0.62, 0.86, 0.96];
  const profs: [number, number, number][] = [
    [sillZ + 0.12, sillZ, hw * 0.92],
    [sillZ + 0.28, sillZ + 0.16, hw * 0.99],
    [sillZ + 0.58, sillZ + 0.54, hw],
    [beltZ - 0.16, beltZ - 0.12, hw * 0.995],
    [beltZ, beltZ, hw * 0.97],
    [beltZ + (roofH - beltZ) * 0.48, beltZ + (roofH - beltZ) * 0.52, hw * 0.945],
    [roofH - 0.18, roofH - 0.12, hw * 0.89],
    [roofH - 0.04, roofH, hw * 0.78],
  ];
  for (let k = 0; k < 8; k++) {
    const [zf, zs, Y] = profs[k];
    const xNose = k <= 4 ? xFront - (k === 4 ? 0.18 : 0.04 * Math.abs(2 - k)) : lerp(wsBaseX, wsTopX, (k - 4) / 3);
    for (let i = 0; i < 5; i++) net[i][k] = [xNose - fxW[i], fyW[i] * Y, zf + (zs - zf) * (i / 4)];
    for (let i = 0; i < xs.length; i++) {
      const xr = xs[i];
      const topPull = k >= 5 && xr > wsTopX ? wsTopX : xr;
      net[5 + i][k] = [topPull, Y, zs];
    }
  }
  const surf = new Surf(net, {
    sym0: true,
    post: (p: V3): V3 => {
      let [x, y, z] = p;
      const side = sm(hw * 0.72, hw * 0.90, y);
      for (const ax of [fx, rx]) {
        const r = Math.hypot(x - ax, z - hub);
        const t = (r - arch - 0.01) / 0.055;
        y += side * 0.022 * Math.exp(-t * t) * sm(beltZ + 0.05, beltZ - 0.10, z);
      }
      return [x, y, z];
    },
  });
  const VL = (pts: Pt2[]) => surf.inv(pts, [0, 2], (p) => p[1] > hw * 0.65);
  const na = trafficMode ? 10 : nearMode ? 14 : 26;
  const af = VL(linspace(-22, 202, na).map((a) => [fx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  const ar = VL(linspace(-22, 202, na).map((a) => [rx + arch * Math.cos((a * Math.PI) / 180), hub + arch * Math.sin((a * Math.PI) / 180)]));
  af[0][1] = af[af.length - 1][1] = ar[0][1] = ar[ar.length - 1][1] = 0;
  const CL: [string, Pt2[], boolean][] = [
    ['arch', af, false], ['arch', ar, false],
    ['hole', [[0, 2.0], [2.4, 2.0], [2.4, 3.6], [0, 3.6]], false],
    ['lamp', [[2.7, 2.6], [4.8, 2.6], [4.8, 3.8], [2.7, 3.8]], true],
  ];
  const seeds: [string, number, number][] = [
    ['body', 8.0, 5.2], ['grille', 1.2, 2.8], ['hlamp', 3.7, 3.2], ['wellF', 6.0, 1.0], ['wellR', 11.5, 1.0],
  ];
  const [suV, svV] = surfArcs(surf);
  const tr = trimmed(surf, CL, seeds, linspace(0, surf.ns - 1, trafficMode ? 16 : nearMode ? 26 : 38), linspace(0, surf.nv - 1, trafficMode ? 9 : nearMode ? 14 : 20), suV, svV);
  const bodyT = tr.reg.get('body') ?? [];
  panel(M, 'body', 'paint', surf, tr.prm, bodyT, tr.lb, { off: 0, strips: false, r: 0.002 });
  // Roof cap closing cargo box smoothly
  const makePatch = (xsA: number[], ysA: number[], fn: (x: number, y: number) => V3, flip = false): GeomData => {
    const V: V3[] = [];
    const F: Tri3[] = [];
    const nx = xsA.length, ny = ysA.length;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) V.push(fn(xsA[i], ysA[j]));
    for (let i = 0; i < nx - 1; i++) for (let j = 0; j < ny - 1; j++) {
      const a = i * ny + j, b = (i + 1) * ny + j, c = (i + 1) * ny + j + 1, d = i * ny + j + 1;
      if (flip) F.push([a, c, b], [a, d, c]); else F.push([a, b, c], [a, c, d]);
    }
    return flat(V, F);
  };
  // Flush dark-framed front cab side windows (recessed cleanly inside curved flank!) + sliding rail + door handles
  const rCap = makePatch(linspace(xRear + 0.08, wsTopX, 8), linspace(0, hw * 0.78, 5), (x, y) => [x, y, roofH + 0.065 * (1 - Math.pow(y / (hw * 0.78), 2))]);
  M.add('body', 'paint', rCap, true);
  // Sloped windshield + dark rubber surround + wipers
  M.add('body', 'black', makePatch(linspace(wsTopX - 0.02, wsBaseX + 0.02, 4), linspace(0, hw * 0.90, 5), (x, y) => {
    const t = (x - wsTopX) / Math.max(0.1, wsBaseX - wsTopX);
    return [x + 0.008, y, lerp(roofH - 0.14, beltZ + 0.01, t) + 0.02 * (1 - y / hw)];
  }), true);
  M.add('glass', 'glass', makePatch(linspace(wsTopX + 0.04, wsBaseX - 0.04, 4), linspace(0, hw * 0.84, 5), (x, y) => {
    const t = (x - wsTopX) / Math.max(0.1, wsBaseX - wsTopX);
    return [x + 0.022, y, lerp(roofH - 0.16, beltZ + 0.04, t) + 0.02 * (1 - y / hw)];
  }), true);
  for (const s of [1, -1]) {
    // Sleek A/B pillar trim framing side cab door glass cleanly flush!
    M.add('body', 'black', rbox(1.12, 0.024, roofH - beltZ - 0.56, 0.01, 1, 1, makeFrame([wsTopX - 0.28, s * (hw * 0.945), lerp(beltZ + 0.08, roofH - 0.22, 0.44)])), false);
    M.add('glass', 'glassdark', rbox(1.02, 0.028, roofH - beltZ - 0.64, 0.008, 1, 1, makeFrame([wsTopX - 0.28, s * (hw * 0.947), lerp(beltZ + 0.08, roofH - 0.22, 0.44)])), false);
    // Sliding cargo door seam & lower body protective cladding strip + door handle
    M.add('body', 'trim', rbox(L - 0.55, 0.028, 0.12, 0.01, 1, 1, makeFrame([0.05, s * (hw + 0.004), sillZ + 0.36])), false);
    M.add('body', 'dark', rbox(1.26, 0.018, 0.022, 0.004, 1, 1, makeFrame([-0.38, s * (hw + 0.004), beltZ + 0.08])), false);
    M.add('body', 'dark', rbox(0.018, 0.018, roofH - beltZ + 0.25, 0.004, 1, 1, makeFrame([0.24, s * (hw + 0.004), (sillZ + roofH) * 0.5])), false);
    M.add('body', 'trim', rbox(0.14, 0.032, 0.042, 0.008, 1, 1, makeFrame([0.92, s * (hw + 0.008), beltZ - 0.08])), false);
    // Vertical rear taillights
    M.add('body', 'lensred', rbox(0.06, 0.14, 0.72, 0.015, 1, 1, makeFrame([xRear + 0.08, s * (hw * 0.86), beltZ - 0.08])), false);
    M.add('body', 'tail', rbox(0.03, 0.09, 0.62, 0.01, 1, 1, makeFrame([xRear + 0.055, s * (hw * 0.86), beltZ - 0.08])), false);
  }
  // Rear cargo doors airtight back wall + center double-door seam + step bumper
  M.add('body', 'paint', rbox(0.14, W * 0.96, roofH - sillZ, 0.04, 2, 1, makeFrame([xRear + 0.12, 0, (roofH + sillZ) * 0.5])));
  M.add('body', 'trim', rbox(0.03, 0.025, roofH - sillZ - 0.14, 0.005, 1, 1, makeFrame([xRear + 0.05, 0, (roofH + sillZ) * 0.5])));
  M.add('body', 'trim', rbox(0.24, W * 0.98, 0.18, 0.03, 1, 1, makeFrame([xRear + 0.04, 0, sillZ + 0.08])));
  // Front slatted grille, chrome bumper trim, headlights & license plate
  M.add('body', 'dark', rbox(0.12, hw * 1.12, 0.38, 0.02, 1, 1, makeFrame([xFront - 0.04, 0, sillZ + 0.54])));
  for (const gz of [0.42, 0.54, 0.66]) {
    M.add('body', 'chrome', rbox(0.04, hw * 1.06, 0.024, 0.006, 1, 1, makeFrame([xFront + 0.02, 0, sillZ + gz])), false);
  }
  for (const s of [1, -1]) {
    M.add('body', 'dark', rbox(0.10, 0.32, 0.18, 0.018, 1, 1, makeFrame([xFront - 0.06, s * (hw * 0.72), sillZ + 0.62])));
    M.add('body', 'lowbeam', rbox(0.04, 0.24, 0.11, 0.012, 1, 1, makeFrame([xFront + 0.005, s * (hw * 0.72), sillZ + 0.62])));
    M.add('body', 'amber', rbox(0.03, 0.06, 0.12, 0.008, 1, 1, makeFrame([xFront - 0.01, s * (hw * 0.87), sillZ + 0.62])));
  }
  addClosePlate(M, 1, xFront + 0.025, sillZ + 0.26);
  addClosePlate(M, -1, xRear - 0.01, sillZ + 0.52);
  // Roof amber clearance markers (van commercial silhouette!)
  const markers: [number, number, number, boolean][] = [];
  for (const my of [-0.62, -0.30, 0, 0.30, 0.62]) {
    M.add('body', 'amber', rbox(0.05, 0.075, 0.035, 0.008, 1, 1, makeFrame([wsTopX + 0.04, my, roofH - 0.02])));
    const mc = toCarXYZ([wsTopX + 0.04, my, roofH - 0.02]);
    markers.push([mc[0], mc[1], mc[2], false]);
  }
  M.add('body', 'under', rbox(L - 0.3, hw * 1.72, 0.06, 0.01, 1, 1, makeFrame([0, 0, sillZ + 0.03])));
  addWellLiner(M, fx, arch, hub, hw, 0.38);
  addWellLiner(M, rx, arch, hub, hw, 0.38);
  const mL = addCloseMirror(M, wsBaseX - 0.12, hw * 0.96, beltZ + 0.04, true);
  const mR: [number, number, number] = [-mL[0], mL[1], mL[2]];
  const wheelBuckets = trafficMode ? makeWheelNear(WR, WW, 0.62, 5, 14, false) : nearMode ? makeWheelNear(WR, WW, 0.62, 5) : makeWheelAndBrake(WR, WW, 0.62, 8, 60, 200, W / 2.05);
  const track = hw - WW * 0.52;
  return {
    buckets: [...M.toPlainArrays(), ...wheelBuckets],
    wheels: [
      { position: [track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [-track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [track, hub, rx], radius: WR, width: WW, rear: true },
      { position: [-track, hub, rx], radius: WR, width: WW, rear: true },
    ],
    mirrors: [mL, mR],
    headLamps: [toCarXYZ([xFront + 0.01, hw * 0.72, sillZ + 0.62]), toCarXYZ([xFront + 0.01, -hw * 0.72, sillZ + 0.62])],
    tailLamps: [toCarXYZ([xRear + 0.05, hw * 0.86, beltZ - 0.08]), toCarXYZ([xRear + 0.05, -hw * 0.86, beltZ - 0.08])],
    markers: markers.map((mk) => [mk[0], mk[1], mk[2], false] as [number, number, number, boolean]),
  };
}

function buildCloseDayCabRaw(m: VehicleMeasures, nearMode = false, trafficMode = false): {
  buckets: RawMeshBucket[];
  wheels: { position: [number, number, number]; radius: number; width: number; rear: boolean }[];
  mirrors: [number, number, number][];
  headLamps: [number, number, number][];
  tailLamps: [number, number, number][];
  markers: [number, number, number, boolean][];
} {
  const { length: L, width: W, height: H, wheelbase: WB, wheelRadius: WR, wheelWidth: WW } = m;
  const hw = W * 0.5;
  const xFront = L * 0.5;
  const xRear = -L * 0.5;
  const fx = xFront - 0.78;
  const rxRear = fx - WB;
  const rxMid = rxRear + 1.32;
  const hub = WR;
  const frameZ = WR + 0.34;
  const hoodX0 = xFront - 1.72;
  const cabX0 = hoodX0 - 1.76;
  const hoodH = frameZ + 1.05;
  const M = new MeshCollector();

  // Heavy steel ladder frame rails & fifth-wheel hitch plate
  for (const s of [1, -1]) {
    M.add('body', 'under', rbox(L - 0.65, 0.14, 0.24, 0.02, 1, 1, makeFrame([-0.15, s * 0.44, frameZ])));
    // Cylindrical polished stainless saddle fuel tanks!
    M.add('body', 'chrome', shiftG(lathe([[0.30, -0.78], [0.32, -0.72], [0.32, 0.72], [0.30, 0.78]], nearMode ? 16 : 28, 'x'), [cabX0 + 0.85, s * (hw - 0.32), frameZ - 0.04]));
    // Dual vertical chrome exhaust stacks behind day cab!
    M.add('body', 'chrome', tube([[cabX0 - 0.12, s * (hw * 0.88), frameZ + 0.05], [cabX0 - 0.12, s * (hw * 0.88), H + 0.18], [cabX0 - 0.22, s * (hw * 0.88), H + 0.34]], 0.068, nearMode ? 10 : 16));
    // Sculpted flared front fenders hugging steer wheels
    M.add('body', 'paint', rbox(1.38, 0.46, 0.56, 0.16, 2, 1, makeFrame([fx, s * (hw - 0.23), WR + 0.46])));
    M.add('body', 'dark', rbox(1.18, 0.38, 0.42, 0.12, 1, 1, makeFrame([fx, s * (hw - 0.26), WR + 0.34])));
    // Rear mud flaps & tandem fender skirts
    M.add('body', 'rubber', rbox(0.04, 0.58, 0.56, 0.01, 1, 1, makeFrame([rxRear - 0.62, s * (hw - 0.32), 0.38])));
    // Amber chrome bumper & quad headlamps
    M.add('body', 'dark', rbox(0.14, 0.42, 0.20, 0.02, 1, 1, makeFrame([xFront - 0.10, s * (hw - 0.30), frameZ + 0.26])));
    M.add('body', 'lowbeam', rbox(0.05, 0.30, 0.12, 0.012, 1, 1, makeFrame([xFront - 0.02, s * (hw - 0.30), frameZ + 0.26])));
  }
  // Bold chrome front bumper & slatted semi radiator grille!
  M.add('body', 'chrome', rbox(0.28, W * 0.98, 0.38, 0.045, 2, 1, makeFrame([xFront - 0.04, 0, frameZ - 0.08])));
  M.add('body', 'paint', rbox(1.68, hw * 1.18, 0.96, 0.12, 2, 1, makeFrame([xFront - 0.90, 0, hoodH - 0.46])));
  M.add('body', 'chrome', rbox(0.08, hw * 0.98, 0.92, 0.04, 2, 1, makeFrame([xFront - 0.08, 0, hoodH - 0.44])));
  M.add('body', 'dark', rbox(0.05, hw * 0.86, 0.80, 0.02, 1, 1, makeFrame([xFront - 0.05, 0, hoodH - 0.44])));
  for (let i = -4; i <= 4; i++) {
    M.add('body', 'chrome', rbox(0.04, 0.028, 0.78, 0.008, 1, 1, makeFrame([xFront - 0.025, i * (hw * 0.095), hoodH - 0.44])));
  }
  // Sculpted day cab shell with aerodynamic rounded hood slope, side cab windows, chrome entry steps & door seams!
  const cabZMid = frameZ + (H - frameZ) * 0.50;
  M.add('body', 'paint', rbox(1.78, hw * 1.78, H - frameZ - 0.08, 0.16, 2, 1, makeFrame([cabX0 + 0.88, 0, cabZMid])));
  M.add('body', 'black', rbox(0.09, hw * 1.62, 0.78, 0.03, 1, 1, makeFrame([hoodX0 + 0.01, 0, H - 0.58])));
  M.add('glass', 'glass', rbox(0.08, hw * 1.50, 0.66, 0.02, 1, 1, makeFrame([hoodX0 + 0.03, 0, H - 0.58])));
  M.add('body', 'paint', rbox(0.95, hw * 1.58, 0.24, 0.09, 2, 1, makeFrame([cabX0 + 0.65, 0, H + 0.04])));
  M.add('body', 'trim', rbox(0.45, hw * 1.56, 0.06, 0.02, 1, 1, makeFrame([hoodX0 - 0.02, 0, H - 0.10]))); // sun visor brow!
  for (const s of [1, -1]) {
    // Side door glazing, bezel, chrome door handle & dual chrome entry steps!
    M.add('body', 'black', rbox(1.06, 0.03, 0.66, 0.015, 1, 1, makeFrame([cabX0 + 1.02, s * (hw * 0.89), H - 0.58])));
    M.add('glass', 'glassdark', rbox(0.96, 0.032, 0.56, 0.01, 1, 1, makeFrame([cabX0 + 1.02, s * (hw * 0.895), H - 0.58])));
    M.add('body', 'chrome', rbox(0.14, 0.035, 0.038, 0.008, 1, 1, makeFrame([cabX0 + 0.62, s * (hw * 0.90), frameZ + 0.62])));
    M.add('body', 'chrome', rbox(0.84, 0.22, 0.04, 0.01, 1, 1, makeFrame([cabX0 + 1.12, s * (hw * 0.86), WR + 0.16])));
    M.add('body', 'chrome', rbox(0.84, 0.20, 0.04, 0.01, 1, 1, makeFrame([cabX0 + 1.12, s * (hw * 0.82), WR + 0.42])));
  }
  // Fifth-wheel coupling turntable over rear tandem axles
  M.add('body', 'under', shiftG(lathe([[0.46, 0], [0.46, 0.08], [0.36, 0.14]], 18, 'z'), [(rxMid + rxRear) * 0.5, 0, frameZ + 0.18]), false);
  M.add('body', 'under', rbox(0.95, 0.92, 0.10, 0.02, 1, 1, makeFrame([(rxMid + rxRear) * 0.5, 0, frameZ + 0.20])));
  // 5 amber clearance marker lights on cab roof brow
  const markers: [number, number, number, boolean][] = [];
  for (const my of [-0.66, -0.33, 0, 0.33, 0.66]) {
    M.add('body', 'amber', rbox(0.06, 0.08, 0.04, 0.01, 1, 1, makeFrame([hoodX0 - 0.02, my, H - 0.06])));
    markers.push([my, H - 0.06, hoodX0 - 0.02, false]);
  }
  addClosePlate(M, 1, xFront + 0.11, frameZ - 0.08);
  const mL = addCloseMirror(M, hoodX0 - 0.28, hw * 0.94, H - 0.62, true);
  const mR: [number, number, number] = [-mL[0], mL[1], mL[2]];
  const wheelBuckets = trafficMode ? makeWheelNear(WR, WW, 0.56, 6, 14, false) : nearMode ? makeWheelNear(WR, WW, 0.56, 6) : makeWheelAndBrake(WR, WW, 0.56, 8, 48, 200, W / 2.45);
  const track = hw - WW * 0.52;
  return {
    buckets: [...M.toPlainArrays(), ...wheelBuckets],
    wheels: [
      { position: [track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [-track, hub, fx], radius: WR, width: WW, rear: false },
      { position: [track, hub, rxMid], radius: WR, width: WW, rear: true },
      { position: [-track, hub, rxMid], radius: WR, width: WW, rear: true },
      { position: [track, hub, rxRear], radius: WR, width: WW, rear: true },
      { position: [-track, hub, rxRear], radius: WR, width: WW, rear: true },
    ],
    mirrors: [mL, mR],
    headLamps: [toCarXYZ([xFront, hw - 0.30, frameZ + 0.26]), toCarXYZ([xFront, -(hw - 0.30), frameZ + 0.26])],
    tailLamps: [toCarXYZ([xRear + 0.25, 0.44, frameZ]), toCarXYZ([xRear + 0.25, -0.44, frameZ])],
    markers,
  };
}

export function hasCloseBody(kind: string): kind is Parameters<typeof buildCloseVehicle>[0] {
  return kind === 'sedan' || kind === 'coupe' || kind === 'police' || kind === 'compact' ||
    kind === 'crossover' || kind === 'suv' || kind === 'minivan' || kind === 'pickup' ||
    kind === 'delivery_van' || kind === 'day_cab';
}

export function buildCloseVehicle(
  kind: 'sedan' | 'coupe' | 'police' | 'compact' | 'crossover' | 'suv' | 'minivan' | 'pickup' | 'delivery_van' | 'day_cab',
  m: VehicleMeasures,
  look: VehicleLook,
  lod: 'close' | 'near' | 'traffic' = 'close',
  trimHex?: number,
): {
  body: VehicleMeshArrays;
  glass: VehicleMeshArrays;
  combined: VehicleMeshArrays;
  wheelRanges: WheelRange[];
  closeParts?: Partial<Record<CloseMaterialRole, VehicleMeshArrays>>;
  lamps: VehicleLampSpec;
  metadata: VehicleMetadata;
} {
  const paintHex = look === 'curbside' ? stylizeCurbsideHex(m.paintHex) : m.paintHex;
  const secondaryHex = look === 'curbside' ? stylizeCurbsideHex(m.secondaryHex) : m.secondaryHex;
  const trafficMode = lod === 'traffic';
  const nearMode = lod === 'near' || trafficMode;

  if (kind === 'sedan' || kind === 'coupe' || kind === 'police') {
    const isCoupe = kind === 'coupe';
    const isPolice = kind === 'police';
    const spec: PartialVehicleBodySpec = {
      length: m.length,
      width: m.width,
      height: m.height,
      wheelbase: m.wheelbase,
      nose: { overhang: clamp(m.length * (isCoupe ? 0.185 : 0.19), 0.72, 1.15) },
      wheels: {
        radius: m.wheelRadius,
        width: m.wheelWidth,
        trackHalf: m.width * 0.5 - m.wheelWidth * 0.52,
        treadBlocks: nearMode ? 0 : (isCoupe ? 26 : 22),
        spokePairs: isCoupe ? 7 : 5,
      },
      lamps: { headlampWidthScale: clamp(m.lampScale, 0.7, 1.25), taillampWidthScale: clamp(m.lampScale, 0.7, 1.25) },
    };
    const sb = buildSedanBody(spec, {
      D: trafficMode ? 7.6 : nearMode ? 5.2 : 2.0,
      gaps: !nearMode,
      detail: trafficMode ? 0 : nearMode ? 1 : 2,
    });
    const M = new MeshCollector();
    if (!trafficMode) {
      addPlainCabin(M, { xFront: sb.spec.wheelbase * 0.34, xRear: -sb.spec.wheelbase * 0.48, width: m.width, floorZ: Math.max(0.20, m.groundClearance + 0.08), beltZ: sb.spec.roofLine.beltHeight, roofZ: m.height, twoRow: !isCoupe });
    }
    // State Trooper (`police`): rooftop strobe lightbar + front black pushbar bumper on the sedan curves!
    const emergency: [number, number, number, boolean][] = [];
    if (isPolice) {
      const barZ = m.height + 0.065;
      M.add('body', 'black', rbox(0.22, 1.18, 0.055, 0.015, 1, 1, makeFrame([-0.14, 0, barZ - 0.015])));
      M.add('body', 'tail', rbox(0.18, 0.44, 0.085, 0.018, 1, 1, makeFrame([-0.14, 0.34, barZ + 0.015])));
      M.add('body', 'chrome', rbox(0.18, 0.24, 0.085, 0.018, 1, 1, makeFrame([-0.14, 0, barZ + 0.015])));
      M.add('body', 'amber', rbox(0.18, 0.44, 0.085, 0.018, 1, 1, makeFrame([-0.14, -0.34, barZ + 0.015])));
      // Front black steel pushbar bumper
      const pbX = m.length * 0.5 + 0.05;
      for (const s of [-0.32, 0.32]) {
        M.add('body', 'black', rbox(0.14, 0.05, 0.46, 0.01, 1, 1, makeFrame([pbX, s, 0.52])));
      }
      M.add('body', 'black', rbox(0.06, 0.72, 0.05, 0.01, 1, 1, makeFrame([pbX + 0.05, 0, 0.70])));
      M.add('body', 'black', rbox(0.06, 0.72, 0.05, 0.01, 1, 1, makeFrame([pbX + 0.05, 0, 0.42])));
      emergency.push([0.36, barZ + 0.03, -0.14, true], [-0.36, barZ + 0.03, -0.14, false]);
    }
    const filteredBody = nearMode
      ? sb.buckets.filter((b) => !b.part.startsWith('wheel_') && !b.part.startsWith('brake_') && !(b.mat === 'satin' && b.indices.length > 400) && !(b.mat === 'trim' && b.indices.length > (trafficMode ? 900 : 2400)))
      : sb.buckets;
    const wheelsArr = trafficMode
      ? makeWheelNear(m.wheelRadius, m.wheelWidth, 0.64, 5, 14, false)
      : nearMode ? makeWheelNear(m.wheelRadius, m.wheelWidth, 0.64, isCoupe ? 6 : 5) : [];
    const allBuckets = [...filteredBody, ...M.toPlainArrays(), ...wheelsArr];
    const packed = packBuckets(allBuckets, sb.wheels, paintHex, secondaryHex, look, trimHex);
    const hw = m.width * 0.5;
    const axles = [
      { z: sb.wheels[0].position[2], halfTrack: Math.abs(sb.wheels[0].position[0]), radius: m.wheelRadius, width: m.wheelWidth, steerable: true, driven: true, isTrailerAxle: false },
      { z: sb.wheels[2].position[2], halfTrack: Math.abs(sb.wheels[2].position[0]), radius: m.wheelRadius, width: m.wheelWidth, steerable: false, driven: true, isTrailerAxle: false },
    ];
    return {
      ...packed,
      lamps: { id: kind, headLamps: sb.lamps.headlampOrigins, tailLamps: sb.lamps.taillampOrigins, markers: [], emergency },
      metadata: {
        massKg: Math.round((isCoupe ? 1470 : isPolice ? 1820 : 1540) * (m.length / 4.86) * (m.width / 1.85)),
        axles,
        collisionBox: { center: [0, m.height * 0.5, 0], halfExtents: [hw, m.height * 0.5, m.length * 0.5] },
        seats: [
          { id: 'driver', role: 'driver', position: [hw * 0.42, m.groundClearance + 0.42, 0.16] },
          { id: 'passenger', role: 'passenger', position: [-hw * 0.42, m.groundClearance + 0.42, 0.16] },
          ...(isCoupe ? [] : [
            { id: 'rear_l', role: 'rear' as const, position: [hw * 0.40, m.groundClearance + 0.42, -0.78] as [number, number, number] },
            { id: 'rear_r', role: 'rear' as const, position: [-hw * 0.40, m.groundClearance + 0.42, -0.78] as [number, number, number] },
          ]),
        ],
        driverEye: sb.eyeLocal,
        doors: [],
        mirrors: [sb.mirrors.leftGlassCenter, sb.mirrors.rightGlassCenter],
        glassBounds: { min: [-hw * 0.9, 0.85, -1.85], max: [hw * 0.9, m.height, 1.05] },
        wheelClearanceOk: true,
      },
    };
  }

  const raw =
    kind === 'suv' || kind === 'crossover' || kind === 'compact' || kind === 'minivan'
      ? buildCloseSuvRaw(m, nearMode, kind === 'crossover' || kind === 'compact', trafficMode)
      : kind === 'pickup' ? buildClosePickupRaw(m, nearMode, trafficMode)
        : kind === 'delivery_van' ? buildCloseVanRaw(m, nearMode, trafficMode)
          : buildCloseDayCabRaw(m, nearMode, trafficMode);
  const rawBuckets = raw.buckets;
  const packed = packBuckets(rawBuckets, raw.wheels, paintHex, secondaryHex, look, trimHex);
  const hw = m.width * 0.5;
  const axles = raw.wheels.filter((_, idx) => idx % 2 === 0).map((w, idx) => ({
    z: w.position[2],
    halfTrack: Math.abs(w.position[0]),
    radius: m.wheelRadius,
    width: m.wheelWidth,
    steerable: idx === 0,
    driven: true,
    isTrailerAxle: false,
  }));
  return {
    ...packed,
    lamps: { id: kind, headLamps: raw.headLamps, tailLamps: raw.tailLamps, markers: raw.markers, emergency: [] },
    metadata: {
      massKg: Math.round(
        (kind === 'day_cab' ? 7600 : kind === 'delivery_van' ? 2950 : kind === 'suv' ? 2420 : kind === 'crossover' ? 1710 : 2320)
        * (m.length / (kind === 'day_cab' ? 6.45 : kind === 'delivery_van' ? 5.95 : kind === 'suv' ? 5.20 : kind === 'crossover' ? 4.58 : 5.75))
        * (m.width / 2.02),
      ),
      axles,
      collisionBox: { center: [0, m.height * 0.5, 0], halfExtents: [hw, m.height * 0.5, m.length * 0.5] },
      seats: [
        { id: 'driver', role: 'driver', position: [hw * 0.44, m.groundClearance + 0.56, 0.25] },
        { id: 'passenger', role: 'passenger', position: [-hw * 0.44, m.groundClearance + 0.56, 0.25] },
      ],
      driverEye: [hw * 0.44, m.height - 0.34, 0.22],
      doors: [],
      mirrors: raw.mirrors,
      glassBounds: { min: [-hw * 0.92, m.height * 0.55, -m.length * 0.44], max: [hw * 0.92, m.height, m.length * 0.30] },
      wheelClearanceOk: true,
    },
  };
}
