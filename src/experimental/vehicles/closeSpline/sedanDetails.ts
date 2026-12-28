/**
 * Parametric sedan detail builder (pure TypeScript, zero Three.js imports).
 *
 * Adapted from `headstart/vehicles/details.py` so every exterior component and `buildSedanBody()`
 * is a pure function of `VehicleBodySpec` returning plain typed arrays (`Float32Array`, `Uint32Array`).
 * At `DEFAULT_SEDAN_SPEC`, geometry matches the sculpted Job 128b sedan identically.
 */
import type { Pt2 } from './cdt2d';
import {
  add3, boundary, cross3, dot3, flat, gridF, interp1, lathe, loft, makeFrame, mergeG, MeshCollector,
  mul3, panel, place, plate, rbox, resample2, rotG, rrect, scaleG, shiftG, spline2, spline3, sub3,
  tube, unit3, vnorm, type GeomData, type Tri3, type V3,
} from './geo';
import {
  BASE_SEDAN, buildExterior, buildGreenhouse, createBodyContext, scaleSV,
  type BodyContext, type GreenState, type LowerState, type PartialVehicleBodySpec, type VehicleBodyArrays,
} from './sedanBody';

function loops(F: Tri3[]): number[][] {
  const e = new Map<number, number>();
  for (const [a, b] of boundary(F)) e.set(a, b);
  const out: number[][] = [];
  while (e.size) {
    const first = e.entries().next().value as [number, number];
    const [a, startB] = first;
    e.delete(a);
    const q = [a];
    let b = startB;
    while (e.has(b)) {
      q.push(b);
      const next = e.get(b)!;
      e.delete(b);
      b = next;
    }
    if (b !== a) q.push(b);
    out.push(q);
  }
  return out;
}

const eKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
const toCarXYZ = (p: V3): [number, number, number] => [p[1], p[2], p[0]];

function insidePoly(poly: Pt2[], s: number, v: number): boolean {
  let r = false;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = poly[i];
    const [c, d] = poly[(i + 1) % poly.length];
    if ((b > v) !== (d > v) && s < ((c - a) * (v - b)) / (d === b ? 1e-9 : d - b) + a) r = !r;
  }
  return r;
}

function outline(LL: LowerState, reg: string): Pt2[] {
  const F = LL.reg.get(reg);
  if (!F) return [];
  const ls = loops(F);
  if (!ls.length) return [];
  const best = ls.reduce((a, b) => (b.length > a.length ? b : a));
  return best.map((idx) => LL.prm[idx]);
}

function bucket(
  M: MeshCollector, ctx: BodyContext, LL: LowerState, reg: string, d: V3, wall: string, floor: string,
  opts?: { part?: string; lens?: string; lensoff?: number; shrink?: number; edge?: number; inset?: number; floors?: boolean },
): void {
  const T = LL.reg.get(reg);
  if (!T || !T.length) return;
  const part = opts?.part ?? 'body';
  const lensoff = opts?.lensoff ?? -0.002;
  const shrink = opts?.shrink ?? 0.9;
  const edge = opts?.edge ?? 0.012;
  const inset = opts?.inset ?? 0.004;
  const floors = opts?.floors ?? true;

  const idSet = new Set<number>();
  for (const t of T) { idSet.add(t[0]); idSet.add(t[1]); idSet.add(t[2]); }
  const ids = Array.from(idSet);
  const m = new Map<number, number>();
  ids.forEach((id, i) => m.set(id, i));
  const F: Tri3[] = T.map((t) => [m.get(t[0])!, m.get(t[1])!, m.get(t[2])!]);
  const P: V3[] = [], N: V3[] = [];
  for (const id of ids) {
    const res = ctx.L.pn(LL.prm[id][0], LL.prm[id][1]);
    P.push(res.p); N.push(res.n);
  }
  if (opts?.lens) panel(M, part, opts.lens, ctx.L, LL.prm, T, LL.lb, { off: lensoff, strips: false, gap: 0.001, r: 0.0005 });

  const b = boundary(F).filter(([a, q]) => (LL.lb.get(eKey(ids[a], ids[q])) ?? 'edge') !== 'edge');
  const vsSet = new Set<number>();
  for (const [a, q] of b) { vsSet.add(a); vsSet.add(q); }
  const vs = Array.from(vsSet);
  const k = new Map<number, number>();
  vs.forEach((v, i) => k.set(v, i));
  const c: V3 = [0, 0, 0];
  for (const p of P) { c[0] += p[0] / P.length; c[1] += p[1] / P.length; c[2] += p[2] / P.length; }
  const back = (q: V3): V3 => [c[0] + (q[0] - c[0]) + d[0], c[1] + (q[1] - c[1]) * shrink + d[1], c[2] + (q[2] - c[2]) * shrink + d[2]];
  const n = vs.length;
  const R0: V3[] = vs.map((v) => sub3(P[v], mul3(N[v], inset)));
  const R1: V3[] = R0.map((r0, i) => sub3(add3(r0, mul3(d, 0.25)), mul3(N[vs[i]], edge * 0.2)));
  const R2: V3[] = vs.map((v) => back(P[v]));
  const V = [...R0, ...R1, ...R2];
  const FF: Tri3[] = [];
  for (const [ea, eq] of b) {
    const a = k.get(ea)!, q = k.get(eq)!;
    for (const o of [0, n]) FF.push([a + o, q + o, q + o + n], [a + o, q + o + n, a + o + n]);
  }
  M.add(part, wall, flat(V, FF), true);
  if (floors) M.add(part, floor, { V: P.map(back), F, N }, true);
}

function along(ctx: BodyContext, sv: Pt2[], off: number): { P: V3[]; N: V3[] } {
  const P: V3[] = [], N: V3[] = [];
  for (const [s, v] of sv) {
    const res = ctx.L.pn(s, v, off);
    P.push(res.p); N.push(res.n);
  }
  return { P, N };
}

function strip(
  M: MeshCollector, ctx: BodyContext, sv: Pt2[], off: number, w: number, t: number, mat: string,
  part = 'body', mirror = true, dome = true,
): void {
  if (sv.length < 2) return;
  const { P, N } = along(ctx, sv, off);
  const q = rrect(1, 1, dome ? 0.45 : 0.2, 1);
  const secs: V3[][] = P.map((p, i) => {
    const prv = P[Math.max(0, i - 1)], nxt = P[Math.min(P.length - 1, i + 1)];
    const a = unit3(sub3(nxt, prv));
    const u = cross3(N[i], a);
    return q.map(([qx, qy]) => add3(p, add3(mul3(u, qx * w), mul3(N[i], qy * t))));
  });
  M.add(part, mat, loft(secs), mirror);
}

function blades(
  M: MeshCollector, ctx: BodyContext, LL: LowerState, reg: string, vs: number[], off: number, h: number, t: number,
  mat: string, ds = 0.12, vert?: number[],
): void {
  const o = outline(LL, reg);
  if (!o.length) return;
  let lo = Infinity, hi = -Infinity, vlo = Infinity, vhi = -Infinity;
  for (const [s, v] of o) {
    if (s < lo) lo = s; if (s > hi) hi = s;
    if (v < vlo) vlo = v; if (v > vhi) vhi = v;
  }
  const rib = (svs: Pt2[]) => {
    const hits = svs.filter(([s, v]) => insidePoly(o, Math.max(s, lo + 1e-3), v));
    if (hits.length < 2) return;
    const i0 = svs.indexOf(hits[0]), i1 = svs.indexOf(hits[hits.length - 1]);
    const seg = svs.slice(i0, i1 + 1);
    const { P, N } = along(ctx, seg, off);
    const q = rrect(1, 1, 0.3, 1);
    const secs: V3[][] = P.map((p, i) => {
      const prv = P[Math.max(0, i - 1)], nxt = P[Math.min(P.length - 1, i + 1)];
      const a = unit3(sub3(nxt, prv));
      const u = cross3(N[i], a);
      return q.map(([qx, qy]) => add3(p, add3(mul3(u, qx * h), mul3(N[i], qy * t))));
    });
    M.add('body', mat, loft(secs), true);
  };
  for (const v of vs) {
    const svs: Pt2[] = [];
    for (let s = lo; s < hi; s += ds * 0.5) svs.push([s, v]);
    rib(svs);
  }
  if (vert) {
    for (const s0 of vert) {
      const svs: Pt2[] = [];
      for (let i = 0; i < 14; i++) svs.push([s0, vlo + ((vhi - vlo) * i) / 13]);
      rib(svs);
    }
  }
}

export function addHeadlamps(M: MeshCollector, ctx: BodyContext, LL: LowerState): [number, number, number][] {
  const { spec } = ctx;
  const hlS = spec.lamps.headlampWidthScale;
  const hlV = spec.lamps.headlampHeightOffset * 2.5;
  const hlMap = (pts: Pt2[]) => scaleSV(pts, 1.62, 5.98, hlS, 1.0, hlV);

  bucket(M, ctx, LL, 'hlamp', [-0.085, -0.035, 0.002], 'black', 'dark', { lens: 'lens', shrink: 0.86 });
  if (spec.lamps.drlEnabled) {
    strip(M, ctx, spline2(hlMap([[2.0, 6.12], [1.78, 5.98], [1.85, 5.78], [2.2, 5.60], [2.9, 5.47], [3.8, 5.46], [4.55, 5.70], [5.1, 6.08]]), 6), -0.020, 0.0085, 0.008, 'led');
  }
  strip(M, ctx, spline2(hlMap([[2.35, 6.27], [3.0, 6.37], [3.8, 6.46], [4.6, 6.58], [5.2, 6.62]]), 6), -0.026, 0.012, 0.010, 'chrome');
  strip(M, ctx, spline2(hlMap([[4.75, 5.98], [5.0, 6.14], [5.3, 6.40]]), 6), -0.022, 0.013, 0.006, 'amber');

  const nProj = spec.lamps.projectorCount;
  const baseLenses: Pt2[] = nProj === 1
    ? [[3.05, 5.95]]
    : nProj === 2
      ? [[2.55, 5.97], [3.55, 5.95]]
      : nProj === 4
        ? [[2.30, 5.99], [2.80, 5.96], [3.30, 5.95], [3.80, 5.97]]
        : [[2.45, 5.98], [3.05, 5.94], [3.65, 5.95]];
  const lenses = hlMap(baseLenses);

  lenses.forEach(([s, v], i) => {
    const p = ctx.L.pn(s, v).p;
    const fr = { R: [[0, 1, 0], [0, 0, 1], [1, 0, 0]] as [V3, V3, V3], o: add3(p, [-0.036, -0.006, 0]) };
    M.add('body', 'black', place(rbox(0.056, 0.040, 0.030, 0.008, 4), fr), true);
    M.add('body', 'chrome', place(shiftG(plate(rrect(0.050, 0.034, 0.007, 4), 0.004, 0.002), [0, 0, 0.014]), fr), true);
    const u = lathe([[1e-5, 0.006], [0.006, 0.0055], [0.011, 0.003], [0.0135, 0]], 18, 'z');
    M.add('body', i === 0 ? 'lens' : 'lowbeam', place(shiftG(scaleG(u, [1.35, 0.95, 1.2]), [0, 0, 0.018]), fr), true);
  });
  blades(M, ctx, LL, 'hlamp', [5.7, 5.85, 6.0, 6.15, 6.3].map((v) => v + hlV), -0.070, 0.003, 0.010, 'trim');

  const midProj = lenses[Math.min(1, lenses.length - 1)];
  const pMid = ctx.L.pn(midProj[0], midProj[1]).p;
  return [toCarXYZ(pMid), toCarXYZ([pMid[0], -pMid[1], pMid[2]])];
}

export function addTaillamps(M: MeshCollector, ctx: BodyContext, LL: LowerState): [number, number, number][] {
  const { spec } = ctx;
  const tlS = spec.lamps.taillampWidthScale;
  const tlV = spec.lamps.taillampHeightOffset * 2.5;
  const tlMap = (pts: Pt2[]) => scaleSV(pts, 19.0, 5.77, tlS, 1.0, tlV);

  bucket(M, ctx, LL, 'tlamp', [0.05, -0.02, 0], 'black', 'dark', { lens: 'lensred', shrink: 0.92 });
  strip(M, ctx, spline2(tlMap([[19, 5.77], [18.2, 5.77], [17.3, 5.74], [16.4, 5.66], [15.6, 5.66], [14.9, 5.83]]), 8), -0.013, 0.010, 0.006, 'tail');
  if (spec.lamps.tailLightBars >= 2) {
    strip(M, ctx, spline2(tlMap([[16.9, 5.55], [16.3, 5.38], [15.7, 5.36], [15.1, 5.60]]), 8), -0.016, 0.006, 0.006, 'tail');
  }
  if (spec.lamps.tailLightBars >= 3) {
    strip(M, ctx, spline2(tlMap([[18.5, 5.60], [17.8, 5.55], [17.1, 5.56]]), 6), -0.015, 0.006, 0.006, 'tail');
  }
  strip(M, ctx, spline2(tlMap([[16.9, 5.98], [16.3, 6.05], [15.7, 6.06], [15.1, 5.98]]), 8), -0.016, 0.006, 0.006, 'tail');
  strip(M, ctx, spline2(tlMap([[17.9, 5.88], [17.5, 5.88], [17.1, 5.88]]), 4), -0.012, 0.016, 0.004, 'reflector');

  const pMid = ctx.L.pn(19 - 2.2 * tlS, 5.74 + tlV).p;
  return [toCarXYZ(pMid), toCarXYZ([pMid[0], -pMid[1], pMid[2]])];
}

export function addOpenings(M: MeshCollector, ctx: BodyContext, LL: LowerState, hi = true): void {
  const { spec } = ctx;
  const gScale = spec.nose.grilleScale;
  const iScale = spec.nose.intakeScale;
  const dScale = spec.tail.diffuserScale;

  bucket(M, ctx, LL, 'grille', [-0.055, 0, 0], 'black', 'dark', { shrink: 0.96 });
  const gVs: number[] = [];
  for (let v = 4.42; v < 5.9; v += 0.185) gVs.push(v);
  const gVert: number[] = [];
  for (let s = 0; s < 1.45 * gScale; s += 0.115) gVert.push(s);
  blades(M, ctx, LL, 'grille', gVs, -0.016, 0.0055, 0.018, 'black', 0.12, hi ? gVert : undefined);
  const o = outline(LL, 'grille').filter(([s]) => s > 0.001)
    .sort((a, b) => Math.atan2(a[1] - 5.1, a[0] - 0.3) - Math.atan2(b[1] - 5.1, b[0] - 0.3));
  if (o.length) strip(M, ctx, [[0, o[0][1]], ...o, [0, o[o.length - 1][1]]], -0.001, 0.010, 0.012, 'satin');

  bucket(M, ctx, LL, 'intake', [-0.10, 0, 0], 'trim', 'dark', { shrink: 0.95 });
  const iVert: number[] = [];
  for (let s = 0; s < 2.2 * iScale; s += 0.20) iVert.push(s);
  blades(M, ctx, LL, 'intake', [2.05, 2.35, 2.65, 2.95], -0.022, 0.007, 0.020, 'trim', 0.12, hi ? iVert : undefined);
  bucket(M, ctx, LL, 'vent', [-0.06, -0.02, 0], 'trim', 'dark', { shrink: 0.8 });
  blades(M, ctx, LL, 'vent', [2.3, 2.7, 3.1], -0.018, 0.010, 0.012, 'trim');
  bucket(M, ctx, LL, 'plate', [0.022, 0, 0], 'trim', 'trim', { shrink: 0.97 });
  bucket(M, ctx, LL, 'diff', [0.05, 0, 0.01], 'trim', 'dark', { shrink: 0.97 });
  blades(M, ctx, LL, 'diff', [], -0.004, 0.008, 0.03, 'trim', 0.12, [19 - 0.2 * dScale, 19 - 0.8 * dScale, 19 - 1.6 * dScale]);

  const frontPlateX = ctx.xFront + 0.002;
  const frontPlateZ = ctx.mapZ(0.435, BASE_SEDAN.xFront);
  const rearPlateX = ctx.xRear + 0.035;
  const rearPlateZ = ctx.mapZ(0.70, BASE_SEDAN.xRear);
  for (const [sx, x, z] of [[1, frontPlateX, frontPlateZ], [-1, rearPlateX, rearPlateZ]] as const) {
    const fr = { R: [[0, sx, 0], [0, 0, 1], [sx, 0, 0]] as [V3, V3, V3], o: [x, 0, z] as V3 };
    M.add('body', 'trim', place(plate(rrect(0.318, 0.165, 0.012, 3), 0.008, 0.002), fr));
    M.add('body', 'plate', place(shiftG(plate(rrect(0.305, 0.152, 0.010, 3), 0.003, 0.001), [0, 0, 0.008]), fr));
    // Crisp dark plate frame strip & subtle registration badge corners (clean, no barcode stripes).
    M.add('body', 'trim', place(shiftG(rbox(0.26, 0.016, 0.003, 0.001), [0, 0.056, 0.0105]), fr));
    M.add('body', 'amber', place(shiftG(rbox(0.022, 0.018, 0.003, 0.001), [0.118, 0.052, 0.0105]), fr));
  }
  for (const y of [0.045, -0.045]) M.add('body', 'lens', shiftG(rbox(0.03, 0.012, 0.010, 0.003), [ctx.xRear + 0.01, y, rearPlateZ + 0.095]));
  const tip = scaleG(lathe([[0.030, -0.10], [0.031, 0], [0.034, 0.002], [0.036, 0], [0.036, -0.10]], 24, 'x'), [-1, 1.45, 0.9]);
  const exhY = Math.min(ctx.halfW * 0.62, spec.tail.exhaustSpread * ctx.scaleY);
  // Sample the actual rear lower bumper surface at `y ≈ exhY` so tips always seat flush inside the diffuser.
  let bestP = ctx.L.raw(17.5, 1.5);
  let bestD = Infinity;
  for (let s = 15.6; s <= 19.0; s += 0.1) {
    const p = ctx.L.raw(s, 1.45);
    const d = Math.abs(p[1] - exhY);
    if (d < bestD) { bestD = d; bestP = p; }
  }
  const exhX = bestP[0] - 0.018;
  const exhZ = bestP[2] - 0.032;
  M.add('body', 'chrome', {
    V: tip.V.map((v) => add3(v, [exhX, exhY, exhZ])),
    F: tip.F.map((f) => [f[0], f[2], f[1]]),
    N: tip.N,
  }, true);
}

export function addWheel(M: MeshCollector, ctx: BodyContext, part: string, detail = 3): void {
  const { tr, tw, rimR: rr, spec } = ctx;
  const rScale = tr / BASE_SEDAN.tr;
  const wScale = tw / BASE_SEDAN.tw;
  const hw = tw * 0.5;
  const n = detail === 3 ? 40 : detail === 2 ? 24 : 14;

  let prof: Pt2[];
  if (detail === 3) {
    const pr: Pt2[] = [
      [rr - 0.004 * rScale, 0.092 * wScale],
      [rr + 0.006 * rScale, 0.104 * wScale],
      [rr + (0.262 - BASE_SEDAN.rimR) * rScale, hw],
      [rr + (0.285 - BASE_SEDAN.rimR) * rScale, 0.1135 * wScale],
      [rr + (0.2865 - BASE_SEDAN.rimR) * rScale, 0.1145 * wScale],
      [rr + (0.2885 - BASE_SEDAN.rimR) * rScale, 0.1145 * wScale],
      [rr + (0.290 - BASE_SEDAN.rimR) * rScale, 0.1135 * wScale],
      [tr - 0.026 * rScale, 0.110 * wScale],
      [tr - 0.013 * rScale, 0.101 * wScale],
      [tr - 0.0045 * rScale, 0.088 * wScale],
    ];
    const trPts: Pt2[] = [[tr - 0.0015 * rScale, 0.074 * wScale]];
    for (const g of [0.052 * wScale, 0.018 * wScale]) {
      trPts.push(
        [tr - 0.0006, g + 0.0055 * wScale],
        [tr - 0.0085 * rScale, g + 0.0035 * wScale],
        [tr - 0.0085 * rScale, g - 0.0035 * wScale],
        [tr, g - 0.0055 * wScale],
      );
    }
    const half = [...pr, ...trPts];
    prof = [...half, ...half.slice().reverse().map(([r, y]): Pt2 => [r, -y])];
  } else {
    prof = [
      [rr - 0.004 * rScale, 0.092 * wScale],
      [rr + (0.262 - BASE_SEDAN.rimR) * rScale, hw],
      [tr - 0.026 * rScale, 0.110 * wScale],
      [tr - 0.0045 * rScale, 0.088 * wScale],
      [tr, 0.06 * wScale], [tr, -0.06 * wScale],
      [tr - 0.0045 * rScale, -0.088 * wScale],
      [rr + (0.262 - BASE_SEDAN.rimR) * rScale, -hw],
      [rr, -0.09 * wScale],
    ];
  }
  M.add(part, 'tire', lathe(prof, n, 'y', 48), true);

  if (detail === 3) {
    const blocks: GeomData[] = [];
    const nBlk = spec.wheels.treadBlocks;
    for (let i = 0; i < nBlk; i++) {
      for (const s of [1, -1]) {
        const b = rbox(0.014 * rScale, 0.010 * rScale, 0.036 * wScale, 0.002, 1, 1);
        const q: GeomData = {
          V: b.V.map((v) => [v[0], v[2] + s * 0.090 * wScale, v[1] + tr - 0.0075 * rScale]),
          F: b.F.map((f) => [f[0], f[2], f[1]]),
          N: b.N.map((nv) => [nv[0], nv[2], nv[1]]),
        };
        const t1 = rotG(q, 'x', -s * 17, [0, s * 0.090 * wScale, tr - 0.0075 * rScale]);
        blocks.push(rotG(t1, 'y', (360 / nBlk) * i + (s < 0 ? 180 / nBlk : 0)));
      }
    }
    M.add(part, 'tire', mergeG(blocks), true);
  }

  const rimScale = rr / BASE_SEDAN.rimR;
  const barrelProf: Pt2[] = detail > 1
    ? [[rr - 0.003 * rimScale, 0.090 * wScale], [rr + 0.004 * rimScale, 0.0985 * wScale], [rr + 0.002 * rimScale, 0.1015 * wScale],
      [rr - 0.004 * rimScale, 0.1005 * wScale], [rr - 0.010 * rimScale, 0.094 * wScale], [rr - 0.013 * rimScale, 0.080 * wScale],
      [rr - 0.020 * rimScale, 0.066 * wScale], [rr - 0.024 * rimScale, 0.02 * wScale], [rr - 0.030 * rimScale, -0.06 * wScale],
      [rr - 0.008 * rimScale, -0.092 * wScale], [rr + 0.004 * rimScale, -0.097 * wScale]]
    : [[rr, 0.098 * wScale], [rr - 0.012 * rimScale, 0.09 * wScale], [rr - 0.02 * rimScale, 0.05 * wScale], [rr - 0.02 * rimScale, 0]];
  M.add(part, 'alloy', lathe(barrelProf, n, 'y', 60), true);

  if (detail === 1) {
    M.add(part, 'alloy', lathe([[1e-4, 0.062 * wScale], [0.06 * rimScale, 0.066 * wScale], [0.12 * rimScale, 0.060 * wScale], [rr - 0.015 * rimScale, 0.078 * wScale]], n), true);
    return;
  }

  const spokePairs = spec.wheels.spokePairs;
  const stepDeg = 360 / spokePairs;
  const spokes: GeomData[] = [];
  const segs = detail === 3 ? 6 : 3;
  for (let i = 0; i < spokePairs; i++) {
    for (const s of [-1, 1]) {
      const secs: V3[][] = [];
      for (let k = 0; k < segs; k++) {
        const t = k / (segs - 1);
        const r = 0.050 * rimScale + (rr - 0.0145 * rimScale - 0.050 * rimScale) * t;
        const a = s * (0.030 + 0.155 * Math.pow(t, 1.15)) * (1 - 0.02 * t);
        const y = (0.058 + 0.012 * Math.sin(t * 2.2) + 0.016 * t * t) * wScale;
        const wd = (0.0165 - 0.0045 * Math.sin(Math.PI * t) + (0.006 * Math.max(0, t - 0.85)) / 0.15) * rimScale;
        const dp = (0.020 - 0.007 * t) * wScale;
        const pr2: Pt2[] = [[-wd, -dp], [-wd * 0.92, -0.002], [-wd * 0.62, 0], [wd * 0.62, 0], [wd * 0.92, -0.002], [wd, -dp]];
        const c = Math.cos(a), q = Math.sin(a);
        secs.push(pr2.map(([u, v]): V3 => [r * q + u * c, y + v, r * c - u * q]));
      }
      spokes.push(rotG(loft(secs, [false, false]), 'y', stepDeg * i));
    }
  }
  M.add(part, 'alloy', mergeG(spokes), true);
  M.add(part, 'alloy', lathe([
    [0.031 * rimScale, 0.070 * wScale], [0.036 * rimScale, 0.069 * wScale], [0.060 * rimScale, 0.061 * wScale],
    [0.068 * rimScale, 0.050 * wScale], [0.070 * rimScale, 0.030 * wScale],
  ], detail === 3 ? 28 : 14, 'y', 60), true);
  M.add(part, 'black', lathe([
    [1e-4, 0.0705 * wScale], [0.020 * rimScale, 0.070 * wScale], [0.029 * rimScale, 0.068 * wScale], [0.031 * rimScale, 0.063 * wScale],
  ], detail === 3 ? 22 : 10), true);
  if (detail === 3) {
    for (let i = 0; i < spokePairs; i++) {
      const u = lathe([[1e-4, 0.066 * wScale], [0.0075 * rimScale, 0.066 * wScale], [0.0095 * rimScale, 0.064 * wScale], [0.0098 * rimScale, 0.050 * wScale]], 6, 'y', 20);
      M.add(part, 'chrome', rotG(shiftG(u, [0, 0, 0.0515 * rimScale]), 'y', stepDeg * i + stepDeg * 0.5), true);
    }
    M.add(part, 'rubber', shiftG(lathe([[1e-4, 0.098 * wScale], [0.003, 0.098 * wScale], [0.0035, 0.080 * wScale]], 8), [0, 0, -(rr - 0.023 * rimScale)]), true);
  }
}

export function addBrake(M: MeshCollector, ctx: BodyContext, part: string, detail = 3, rear = false): void {
  const rimScale = ctx.rimR / BASE_SEDAN.rimR;
  const wScale = ctx.tw / BASE_SEDAN.tw;
  const n = detail === 3 ? 32 : 16;
  M.add(part, 'disc', lathe([
    [0.082 * rimScale, 0.030 * wScale], [0.160 * rimScale, 0.030 * wScale], [0.162 * rimScale, 0.028 * wScale],
    [0.162 * rimScale, 0.006 * wScale], [0.160 * rimScale, 0.004 * wScale], [0.082 * rimScale, 0.004 * wScale],
  ], n), true);
  M.add(part, 'alloydark', lathe([
    [1e-4, 0.046 * wScale], [0.076 * rimScale, 0.046 * wScale], [0.082 * rimScale, 0.042 * wScale], [0.082 * rimScale, 0.020 * wScale],
  ], 18), true);
  if (detail < 3) return;
  const angs = Array.from({ length: 7 }, (_, i) => ((-34 + (68 * i) / 6) * Math.PI) / 180);
  const ry: Pt2[] = [
    [0.100 * rimScale, 0.040 * wScale], [0.104 * rimScale, 0.050 * wScale], [0.150 * rimScale, 0.052 * wScale],
    [0.171 * rimScale, 0.044 * wScale], [0.173 * rimScale, 0], [0.105 * rimScale, -0.004 * wScale], [0.100 * rimScale, 0],
  ];
  const secs: V3[][] = angs.map((t) => ry.map(([r, y]): V3 => [r * Math.cos(t), y, r * Math.sin(t)]));
  const deg = rear ? ctx.spec.wheels.caliperRearDeg : ctx.spec.wheels.caliperFrontDeg;
  M.add(part, 'caliper', rotG(loft(secs), 'y', deg), true);
}

export function addMirrors(M: MeshCollector, ctx: BodyContext, detail = 3): { leftGlassCenter: [number, number, number]; rightGlassCenter: [number, number, number] } {
  const k = detail === 3 ? 14 : 7;
  const n = detail === 3 ? 24 : 12;
  const c: V3 = [ctx.mapGX(0.585), ctx.mapY(0.985), ctx.mapGZ(1.035, 0.585)];
  const secs: V3[][] = [];
  for (let i = 0; i < k; i++) {
    const t = i / (k - 1);
    const y = -0.115 + 0.235 * t;
    const w = t > 0 && t < 1 ? Math.pow(1 - Math.pow(Math.abs(2 * t - 1), 3.2), 0.45) * 0.5 + 0.02 : 0.02;
    const hh = 0.074 * w * 2 * (1 - 0.16 * t);
    const dd = 0.070 * w * 2;
    const ring: V3[] = [];
    for (let j = 0; j < n; j++) {
      const a = (j * Math.PI * 2) / n;
      const ca = Math.cos(a), sa = Math.sin(a);
      const X = ca > 0 ? ca * dd * (1 - 0.25 * sa * sa) : ca * 0.016 * w * 2;
      ring.push([X - 0.10 * (y + 0.115) * 0.55, y, sa * hh - 0.012 * t]);
    }
    secs.push(ring);
  }
  const housing = loft(secs);
  const fUp: Tri3[] = [], fDn: Tri3[] = [];
  for (const f of housing.F) {
    const mz = (housing.V[f[0]][2] + housing.V[f[1]][2] + housing.V[f[2]][2]) / 3;
    if (mz > -0.028) fUp.push(f); else fDn.push(f);
  }
  const hv = housing.V.map((v) => add3(v, c));
  M.add('body', 'paint', { V: hv, F: fUp, N: housing.N }, true);
  M.add('body', 'black', { V: hv, F: fDn, N: housing.N }, true);

  const R: [V3, V3, V3] = [unit3([0.09, 1, 0]), [0, 0, 1], unit3([-1, 0.09, 0])];
  const backM = place(plate(rrect(0.180, 0.112, 0.042, detail === 3 ? 6 : 3), 0.004, 0.0015, 1), { R, o: add3(c, [-0.036, 0.004, -0.004]) });
  const check = dot3(cross3(sub3(backM.V[backM.F[0][1]], backM.V[backM.F[0][0]]), sub3(backM.V[backM.F[0][2]], backM.V[backM.F[0][0]])), backM.N[backM.F[0][0]]);
  if (check < 0) backM.F = backM.F.map((f) => [f[0], f[2], f[1]]);
  M.add('body', 'black', shiftG(backM, [0.0015, 0, 0]), true);

  const glassO = add3(c, [-0.0385, 0.004, -0.004]);
  const gM = place(plate(rrect(0.166, 0.098, 0.036, detail === 3 ? 6 : 3), 0.003, 0.001, 1), { R, o: glassO });
  const gCheck = dot3(cross3(sub3(gM.V[gM.F[0][1]], gM.V[gM.F[0][0]]), sub3(gM.V[gM.F[0][2]], gM.V[gM.F[0][0]])), gM.N[gM.F[0][0]]);
  if (gCheck < 0) gM.F = gM.F.map((f) => [f[0], f[2], f[1]]);
  M.add('mirror_L', 'mirror', gM, true);

  const stalks: [number, number, number][] = [[0.75 * ctx.scaleY, -0.040, 1.5], [0.80 * ctx.scaleY, -0.034, 1.3], [0.85 * ctx.scaleY, -0.018, 1.1], [0.92 * ctx.scaleY, 0.004, 1.0]];
  const sSecs: V3[][] = stalks.map(([y, dz, w]) =>
    Array.from({ length: 12 }, (_, j) => {
      const a = (j * Math.PI * 2) / 12;
      return [c[0] + 0.012 + 0.030 * Math.cos(a) * w, y, c[2] - 0.052 + dz + 0.012 * Math.sin(a) * w];
    }),
  );
  M.add('body', 'black', loft(sSecs), true);
  if (detail === 3) {
    M.add('body', 'amber', tube(spline3([[c[0] + 0.052, c[1] - 0.085, c[2] - 0.004], [c[0] + 0.050, c[1] + 0.015, c[2] - 0.006], [c[0] + 0.018, c[1] + 0.100, c[2] - 0.010]], 8), 0.0045, 8), true);
  }
  return {
    leftGlassCenter: toCarXYZ(glassO),
    rightGlassCenter: toCarXYZ([glassO[0], -glassO[1], glassO[2]]),
  };
}

export function addHandles(M: MeshCollector, ctx: BodyContext, detail = 3): void {
  for (const x0 of [0.035, -0.795]) {
    const z0 = 0.838 + (0.8 - x0) * 0.012;
    const q = ctx.VL([[ctx.mapX(x0), ctx.mapZ(z0, x0)]])[0];
    const { p: P, n: N } = ctx.L.pn(q[0], q[1]);
    const k = detail === 3 ? 15 : 7;
    const m = detail === 3 ? 12 : 6;
    const secs: V3[][] = [];
    for (let i = 0; i < k; i++) {
      const t = -1 + (2 * i) / (k - 1);
      const h = 0.0125 * (1 - Math.pow(Math.abs(t), 6) * 0.45) - 0.002 * t;
      const lift = 0.034 * (1 - Math.pow(Math.abs(t), 5)) + 0.004;
      const th = 0.006 * (1 - Math.pow(Math.abs(t), 6) * 0.3);
      const ring: V3[] = [];
      for (let j = 0; j < m; j++) {
        const a = (j * Math.PI * 2) / m;
        const pt = add3(add3(P, mul3(N, lift + Math.cos(a) * th)), [0.112 * t, 0.002 * t, Math.sin(a) * h]);
        ring.push(pt);
      }
      secs.push(ring);
    }
    M.add('body', 'paint', loft(secs), true);
    if (detail === 3) {
      const sc = scaleG(lathe([[1e-4, 0.0012], [0.030, 0.0012], [0.036, 0.0004]], 24, 'y'), [1.6, 1, 0.8]);
      M.add('body', 'black', shiftG(sc, add3(P, [0.02, 0.0005, -0.002])), true);
    }
  }
  const fuelPts: Pt2[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (i * Math.PI * 2) / 40;
    const ca = Math.cos(a), sa = Math.sin(a);
    const fx0 = -1.66 + 0.078 * Math.sign(ca) * Math.pow(Math.abs(ca), 0.7);
    const fz0 = 0.800 + 0.070 * Math.sign(sa) * Math.pow(Math.abs(sa), 0.7);
    fuelPts.push([ctx.mapX(fx0), ctx.mapZ(fz0, fx0)]);
  }
  const fp = ctx.VL(fuelPts).map(([s, v]) => {
    const p = ctx.L.pn(s, v, 0.0004).p;
    return [p[0], -p[1], p[2]] as V3;
  });
  M.add('body', 'dark', tube(fp, 0.0016, 5, true, [0, 1, 0]));
}

export function addTrims(M: MeshCollector, ctx: BodyContext, GG: GreenState, detail = 3): void {
  const q = resample2(GG.dlo, detail === 3 ? 0.06 : 0.14, true);
  const P: V3[] = [], N: V3[] = [];
  for (const [s, v] of q) {
    const r = ctx.G.pn(s, v, 0.001);
    P.push(r.p); N.push(r.n);
  }
  const sec = rrect(1, 1, 0.35, 3);
  const V: V3[] = [];
  for (let i = 0; i < P.length; i++) {
    const prv = P[(i + P.length - 1) % P.length], nxt = P[(i + 1) % P.length];
    const a = unit3(sub3(nxt, prv));
    const u = cross3(N[i], a);
    for (const [sx, sy] of sec) V.push(add3(P[i], add3(mul3(u, sx * 0.012), mul3(N[i], sy * 0.007))));
  }
  let F = gridF(P.length, sec.length, true, true);
  let NN = vnorm(V, F);
  let sum = 0;
  for (let i = 0; i < P.length; i++) for (let j = 0; j < sec.length; j++) sum += dot3(sub3(V[i * sec.length + j], P[i]), NN[i * sec.length + j]);
  if (sum < 0) { F = F.map((f) => [f[0], f[2], f[1]]); NN = NN.map((nv) => mul3(nv, -1)); }
  M.add('body', 'satin', { V, F, N: NN }, true);

  const xs = Array.from({ length: 24 }, (_, i) => 0.60 + ((-1.32 - 0.60) * i) / 23);
  const stripSV = ctx.VG(xs.map((x0) => [ctx.mapGX(x0), ctx.mapGZ(interp1(x0, [-1.33, -1.1, -0.3, 0.625], [1.006, 0.981, 0.949, 0.941]), x0)]));
  M.add('body', 'black', tube(stripSV.map(([s, v]) => ctx.G.pn(s, v, 0.004).p), 0.009, 6), true);

  // Flush cowl-parked wipers sitting cleanly against the lower windshield glass (zero floating diagonal bars).
  const onGlass = (y: number, a: number): V3 => {
    const v = interp1(Math.abs(y), [0, 0.19, 0.40, 0.57], [8, 7, 6, 5]);
    const p = ctx.G.pn(a, v, 0.004).p;
    return [p[0], p[1] * (Math.sign(y) || 1), p[2]];
  };
  for (const [yPivot, ya, yb, sBase] of [
    [0.44, 0.40, -0.10, 0.14],
    [-0.14, -0.16, -0.56, 0.14],
  ] as const) {
    const piv = onGlass(yPivot * ctx.scaleY, sBase);
    const mid = onGlass(((yPivot + ya + yb) / 3) * ctx.scaleY, sBase + 0.05);
    const end = onGlass(((ya + yb) * 0.5) * ctx.scaleY, sBase + 0.07);
    const arm = spline3([piv, mid, end], 5);
    M.add('body', 'trim', tube(arm, arm.map((_, i) => 0.0055 - (0.002 * i) / Math.max(1, arm.length - 1)), 5));
    const bl = Array.from({ length: 8 }, (_, i) => {
      const t = i / 7;
      return onGlass((ya + (yb - ya) * t) * ctx.scaleY, sBase + 0.06 + 0.03 * t);
    });
    M.add('body', 'rubber', tube(bl, 0.0042, 4));
  }
}

export function addUnderside(M: MeshCollector, ctx: BodyContext, detail = 3): void {
  const { L, fx, rx, arch, hub, scaleY } = ctx;
  const n = detail === 3 ? 60 : 20;
  const pts: V3[] = [];
  for (let i = 0; i < n; i++) pts.push(L.raw((19 * i) / (n - 1), 0));
  pts.sort((a, b) => b[0] - a[0]);
  const V: V3[] = [];
  for (const [x, y, z] of pts) V.push([x, y, z + 0.012], [x, -y, z + 0.012]);
  let F: Tri3[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = 2 * i;
    F.push([a, a + 1, a + 3], [a, a + 3, a + 2]);
  }
  F = F.filter((f) => {
    const mx = (V[f[0]][0] + V[f[1]][0] + V[f[2]][0]) / 3;
    return Math.abs(mx - fx) >= arch + 0.02 && Math.abs(mx - rx) >= arch + 0.02;
  });
  if (F.length) {
    const c = cross3(sub3(V[F[0][1]], V[F[0][0]]), sub3(V[F[0][2]], V[F[0][0]]));
    if (c[2] > 0) F = F.map((f) => [f[0], f[2], f[1]]);
    M.add('body', 'under', flat(V, F));
  }

  for (const ax of [fx, rx]) {
    const na = detail === 3 ? 26 : 12;
    const R = arch - 0.002;
    const angs = Array.from({ length: na }, (_, i) => ((-28 + (236 * i) / (na - 1)) * Math.PI) / 180);
    const wV: V3[] = [];
    for (const y0 of [0.885, 0.60, 0.52]) {
      const yy = (y0 > 0.8 ? y0 - 0.03 : y0) * scaleY;
      for (const t of angs) wV.push([ax + R * Math.cos(t), yy, hub + R * Math.sin(t)]);
    }
    let wF = gridF(3, na);
    const wN = wV.map((v) => unit3([ax - v[0], 0, hub - v[2]]));
    if (dot3(cross3(sub3(wV[wF[0][1]], wV[wF[0][0]]), sub3(wV[wF[0][2]], wV[wF[0][0]])), wN[0]) < 0) {
      wF = wF.map((f) => [f[0], f[2], f[1]]);
    }
    M.add('body', 'under', { V: wV, F: wF, N: wN }, true);

    const innerRing = wV.slice(2 * na);
    const capV: V3[] = [...innerRing, [ax, 0.52 * scaleY, hub]];
    let capF: Tri3[] = Array.from({ length: na - 1 }, (_, i) => [i, i + 1, na]);
    if (cross3(sub3(capV[capF[0][1]], capV[capF[0][0]]), sub3(capV[capF[0][2]], capV[capF[0][0]]))[1] < 0) {
      capF = capF.map((f) => [f[0], f[2], f[1]]);
    }
    M.add('body', 'under', flat(capV, capF), true);
    M.add('body', 'under', rbox(0.12, 1.10 * scaleY, 0.10, 0.02, 3, 1, makeFrame([ax, 0, hub - 0.02])));
  }
}

export interface BuildSedanBodyOpts {
  D?: number;
  gaps?: boolean;
  detail?: 0 | 1 | 2 | 3;
}

/**
 * Pure parametric vehicle body generator: takes numeric dimensions (`VehicleBodySpec` or partial override)
 * and returns plain typed arrays (`Float32Array`, `Uint32Array`) plus wheel, mirror, lamp, and eye anchors.
 * Zero Three.js / DOM dependencies — safe in Web Workers, Node tests, and Studio's future vehicle designer.
 */
export function buildSedanBody(specInput?: PartialVehicleBodySpec, opts?: BuildSedanBodyOpts): VehicleBodyArrays {
  const ctx = createBodyContext(specInput);
  const detail = opts?.detail ?? 3;
  const D = opts?.D ?? (detail === 3 ? 1.48 : detail === 0 ? 9.5 : 2.1);
  const gaps = opts?.gaps ?? detail >= 3;

  const M = new MeshCollector();
  const LL = buildExterior(M, ctx, D, gaps, Math.max(1, detail) as 1 | 2 | 3);
  const GG = buildGreenhouse(M, ctx, D, Math.max(1, detail) as 1 | 2 | 3);
  let headlampOrigins: [number, number, number][];
  let taillampOrigins: [number, number, number][];
  if (detail === 0) {
    // Low-poly traffic LOD: keep outer lamp cavities & glowing lenses from the exact body curves, skip fine projector barrels!
    const hlS = ctx.spec.lamps.headlampWidthScale;
    const hlV = ctx.spec.lamps.headlampHeightOffset * 2.5;
    const pMidH = ctx.L.pn(3.05, 5.95 + hlV).p;
    const tlS = ctx.spec.lamps.taillampWidthScale;
    const tlV = ctx.spec.lamps.taillampHeightOffset * 2.5;
    const pMidT = ctx.L.pn(19 - 2.2 * tlS, 5.74 + tlV).p;
    if (LL.reg.get('hlamp')?.length) panel(M, 'body', 'lowbeam', ctx.L, LL.prm, LL.reg.get('hlamp')!, LL.lb, { off: -0.002, strips: false, gap: 0.001, r: 0.0005 });
    if (LL.reg.get('tlamp')?.length) panel(M, 'body', 'tail', ctx.L, LL.prm, LL.reg.get('tlamp')!, LL.lb, { off: -0.002, strips: false, gap: 0.001, r: 0.0005 });
    if (LL.reg.get('grille')?.length) panel(M, 'body', 'black', ctx.L, LL.prm, LL.reg.get('grille')!, LL.lb, { off: -0.002, strips: false, gap: 0.001, r: 0.0005 });
    if (LL.reg.get('intake')?.length) panel(M, 'body', 'trim', ctx.L, LL.prm, LL.reg.get('intake')!, LL.lb, { off: -0.002, strips: false, gap: 0.001, r: 0.0005 });
    if (LL.reg.get('diff')?.length) panel(M, 'body', 'trim', ctx.L, LL.prm, LL.reg.get('diff')!, LL.lb, { off: -0.002, strips: false, gap: 0.001, r: 0.0005 });
    headlampOrigins = [toCarXYZ(pMidH), toCarXYZ([pMidH[0], -pMidH[1], pMidH[2]])];
    taillampOrigins = [toCarXYZ(pMidT), toCarXYZ([pMidT[0], -pMidT[1], pMidT[2]])];
    void hlS;
  } else {
    headlampOrigins = addHeadlamps(M, ctx, LL);
    taillampOrigins = addTaillamps(M, ctx, LL);
    addOpenings(M, ctx, LL, detail >= 3);
  }
  const mirrors = addMirrors(M, ctx, Math.max(1, detail) as 1 | 2 | 3);
  if (detail > 0) {
    addHandles(M, ctx, detail);
    addTrims(M, ctx, GG, detail);
    addUnderside(M, ctx, detail);
    addWheel(M, ctx, 'wheel_L', detail);
    addBrake(M, ctx, 'brake_L', detail, false);
  }

  const buckets = M.toPlainArrays();
  const bodyTris = buckets
    .filter((b) => !b.part.startsWith('wheel_') && !b.part.startsWith('brake_'))
    .reduce((s, b) => s + b.indices.length / 3, 0);
  const wheelTris = buckets
    .filter((b) => b.part === 'wheel_L' || b.part === 'brake_L')
    .reduce((s, b) => s + b.indices.length / 3, 0);
  const triangleCount = Math.round(bodyTris + wheelTris * 4);

  const wheels: VehicleBodyArrays['wheels'] = [
    { id: 'FL', partKey: 'wheel_L', brakeKey: 'brake_L', position: [ctx.track, ctx.hub, ctx.fx], radius: ctx.tr, width: ctx.tw, rear: false },
    { id: 'FR', partKey: 'wheel_R', brakeKey: 'brake_R', position: [-ctx.track, ctx.hub, ctx.fx], radius: ctx.tr, width: ctx.tw, rear: false },
    { id: 'RL', partKey: 'wheel_L', brakeKey: 'brake_L', position: [ctx.track, ctx.hub, ctx.rx], radius: ctx.tr, width: ctx.tw, rear: true },
    { id: 'RR', partKey: 'wheel_R', brakeKey: 'brake_R', position: [-ctx.track, ctx.hub, ctx.rx], radius: ctx.tr, width: ctx.tw, rear: true },
  ];

  // Driver eye tracks cabin beltline, roof peak, and width cleanly.
  const eyeX = ctx.mapY(0.36);
  const eyeY = ctx.mapGZ(1.115, -0.30);
  const eyeZ = ctx.mapGX(-0.30);

  return {
    spec: ctx.spec,
    buckets,
    wheels,
    mirrors,
    lamps: { headlampOrigins, taillampOrigins },
    eyeLocal: [eyeX, eyeY, eyeZ],
    triangleCount,
  };
}
