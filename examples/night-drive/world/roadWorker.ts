/**
 * Web Worker building 100 m pieces of I-44 (both `wb` and `eb` carriageways + real lidar embankment/rock cuts)
 * with **true geometric surface normals** computed from adjacent stations & cross-slope bank/terrain gradients,
 * subtracted against a double-precision chunk origin stored in the packet header.
 *
 * Packet layout:
 *   Bytes [0..23]:  Float64[3] chunk origin (ox, oy, oz)
 *   Bytes [24..31]: Uint32[2]  (vertexCount, indexCount)
 *   Verts (9 floats each): px, py, pz, nx, ny, nz, u, v, kind
 *     kind: 0 = asphalt, 1 = shoulder, 5 = bridge parapet / concrete, 6 = rock cut, 7 = grass verge / terrain
 *   Indices: Uint32Array
 */

export interface WorkerWaySlice {
  count: number;
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  bank: Float64Array;
  lanes: Uint8Array;
  bridge: Uint8Array;
  ground: Float32Array;
  groundRows: number;
}

export interface WorkerFlattenPad {
  ox: number;
  oy: number;
  oz: number;
  yaw: number;
  cx: number;
  cz: number;
  hx: number;
  hz: number;
  fade: number;
}

export interface RoadWorkerInitMsg {
  type: 'init';
  step: number;
  groundStep: number;
  piece: number;
  wb: WorkerWaySlice;
  eb: WorkerWaySlice;
  flattenPads?: WorkerFlattenPad[];
}

export interface RoadWorkerBuildMsg {
  type: 'build';
  piece: number;
  level: number;
  ticket: number;
  buffer: ArrayBuffer;
}

const LANE_W = 3.66;
const SH_R = 3.05;
const SH_L = 1.22;
const GND_MIN = -80;
const GND_STEP = 8;
const GND_COLS = 21;
const FLOATS_PER_VERT = 9;
export const HEADER_BYTES = 32;

let initData: RoadWorkerInitMsg | null = null;

function sampleWay(w: WorkerWaySlice, s: number, step: number) {
  const maxS = (w.count - 1) * step;
  const sc = Math.max(0, Math.min(maxS, s));
  const fi = sc / step;
  const i0 = Math.min(w.count - 2, Math.floor(fi));
  const t = fi - i0;
  const i1 = i0 + 1;
  const x = w.x[i0] + (w.x[i1] - w.x[i0]) * t;
  const y = w.y[i0] + (w.y[i1] - w.y[i0]) * t;
  const z = w.z[i0] + (w.z[i1] - w.z[i0]) * t;
  const dx = w.x[i1] - w.x[i0], dz = w.z[i1] - w.z[i0];
  const hl = Math.hypot(dx, dz) || 1;
  const rx = -dz / hl, rz = dx / hl;
  return {
    x, y, z, rx, rz,
    bank: w.bank[i0] + (w.bank[i1] - w.bank[i0]) * t,
    lanes: w.lanes[i0],
    bridge: w.bridge[i0] === 1,
  };
}

function sampleGround(w: WorkerWaySlice, s: number, off: number, groundStep: number): number {
  const r = Math.max(0, Math.min(w.groundRows - 1.0001, s / groundStep));
  const r0 = Math.floor(r), rt = r - r0;
  const c = Math.max(0, Math.min(GND_COLS - 1.0001, (off - GND_MIN) / GND_STEP));
  const c0 = Math.floor(c), ct = c - c0;
  const a = w.ground[r0 * GND_COLS + c0] * (1 - ct) + w.ground[r0 * GND_COLS + c0 + 1] * ct;
  const b = w.ground[(r0 + 1) * GND_COLS + c0] * (1 - ct) + w.ground[(r0 + 1) * GND_COLS + c0 + 1] * ct;
  return a * (1 - rt) + b * rt;
}

function matchOppositeS(src: WorkerWaySlice, dst: WorkerWaySlice, sSrc: number, step: number): number {
  const i = Math.max(0, Math.min(src.count - 1, Math.round(sSrc / step)));
  const tx = src.x[i], tz = src.z[i];
  const lo = Math.max(0, i - 160), hi = Math.min(dst.count - 1, i + 160);
  let best = i, bestD2 = Infinity;
  for (let j = lo; j <= hi; j++) {
    const dx = dst.x[j] - tx, dz = dst.z[j] - tz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = j; }
  }
  return best * step;
}

function buildPiece(msg: RoadWorkerBuildMsg): ArrayBuffer {
  const d = initData!;
  const s0 = msg.piece * d.piece;
  const s1 = Math.min((d.wb.count - 1) * d.step, s0 + d.piece);
  const segStep = msg.level === 0 ? 5 : msg.level === 1 ? 10 : 25;
  const steps = Math.max(1, Math.ceil((s1 - s0) / segStep));

  const buf = msg.buffer;
  const maxVerts = Math.floor((buf.byteLength - HEADER_BYTES) / ((FLOATS_PER_VERT + 6) * 4));
  const verts = new Float32Array(buf, HEADER_BYTES, maxVerts * FLOATS_PER_VERT);
  const idxOffset = HEADER_BYTES + maxVerts * FLOATS_PER_VERT * 4;
  const idxs = new Uint32Array(buf, idxOffset, Math.floor((buf.byteLength - idxOffset) / 4));

  const mid = sampleWay(d.wb, (s0 + s1) * 0.5, d.step);
  const ox = mid.x, oy = mid.y, oz = mid.z;

  let vc = 0, ic = 0;
  const pushV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, kind: number) => {
    const o = vc * FLOATS_PER_VERT;
    verts[o] = x - ox; verts[o + 1] = y - oy; verts[o + 2] = z - oz;
    verts[o + 3] = nx; verts[o + 4] = ny; verts[o + 5] = nz;
    verts[o + 6] = u; verts[o + 7] = v; verts[o + 8] = kind;
    return vc++;
  };
  const pushQuad = (a: number, b: number, c: number, e: number) => {
    idxs[ic++] = a; idxs[ic++] = b; idxs[ic++] = c;
    idxs[ic++] = b; idxs[ic++] = e; idxs[ic++] = c;
  };

  const emitStrip = (way: WorkerWaySlice, other: WorkerWaySlice, wS0: number, wS1: number, isWb: boolean) => {
    const stRef = sampleWay(way, wS0, d.step);
    const halfW = stRef.lanes * LANE_W * 0.5;
    const lat = (off: number) => (isWb ? off : -off);
    const prof: [number, number, number][] = [];

    const terrL = msg.level === 0
      ? [-80, -56, -34, -20, -(halfW + SH_L + 5.5), -(halfW + SH_L + 1.5), -(halfW + SH_L)]
      : [-80, -40, -(halfW + SH_L)];
    for (const o of terrL) prof.push([lat(o), 7, o]);
    prof.push([lat(-(halfW + SH_L)), 1, -(halfW + SH_L)]);
    prof.push([lat(-halfW), 0, -halfW]);
    if (msg.level <= 1) {
      for (let ln = 1; ln < stRef.lanes; ln++) prof.push([lat(-halfW + ln * LANE_W), 0, -halfW + ln * LANE_W]);
    }
    prof.push([lat(halfW), 0, halfW]);
    prof.push([lat(halfW + SH_R), 1, halfW + SH_R]);
    const terrR = msg.level === 0
      ? [halfW + SH_R, halfW + SH_R + 1.5, halfW + SH_R + 5.5, 20, 34, 56, 80]
      : [halfW + SH_R, 40, 80];
    for (const o of terrR) prof.push([lat(o), 7, o]);
    prof.sort((a, b) => a[0] - b[0]);

    const cols = prof.length;
    const rowStart = vc;
    const gridPos = new Float32Array((steps + 1) * cols * 3);
    const gridSide = new Float32Array((steps + 1) * cols);
    const gridDOther = new Float32Array((steps + 1) * cols);
    const gridWaySide = new Float32Array(steps + 1);
    const otherBaseIdx = Math.round(matchOppositeS(way, other, (wS0 + wS1) * 0.5, d.step) / d.step);

    for (let k = 0; k <= steps; k++) {
      const s = wS0 + (wS1 - wS0) * (k / steps);
      const st = sampleWay(way, s, d.step);
      const iOtherCenter = Math.max(0, Math.min(other.count - 1, otherBaseIdx + Math.round((s - (wS0 + wS1) * 0.5) / d.step)));
      // Signed lateral side of `way`'s centerline relative to `other` (used to cull spanning terrain quads!).
      let wBestD2 = Infinity, wBestJ = iOtherCenter;
      const wLo = Math.max(0, iOtherCenter - 80), wHi = Math.min(other.count - 1, iOtherCenter + 80);
      for (let j = wLo; j <= wHi; j++) {
        const dx = other.x[j] - st.x, dz = other.z[j] - st.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < wBestD2) { wBestD2 = d2; wBestJ = j; }
      }
      const wj1 = Math.min(other.count - 1, wBestJ + 1), wj0 = Math.max(0, wj1 - 1);
      const wOdx = other.x[wj1] - other.x[wj0], wOdz = other.z[wj1] - other.z[wj0];
      const wOhl = Math.hypot(wOdx, wOdz) || 1;
      const waySigned = (st.x - other.x[wBestJ]) * (-wOdz / wOhl) + (st.z - other.z[wBestJ]) * (wOdx / wOhl);
      gridWaySide[k] = waySigned;

      for (let p = 0; p < cols; p++) {
        const [off, kind, u] = prof[p];
        let y = st.y - Math.tan(st.bank) * off;
        let kOut = kind;
        if (kind === 7) {
          const g = sampleGround(way, s, off, d.groundStep);
          const absO = Math.abs(off);
          const edge = halfW + (off > 0 ? SH_R : SH_L);
          const distOut = Math.max(0, absO - edge);
          const blend = Math.min(1, distOut / 10);
          // Job 140: clamp raw lidar overpass/bridge spikes (`2,386` stations across 343 km, e.g. St. Louis MP 291.6!)
          // so terrain never rises above the road inside the paved/ditch envelope and cuts rise smoothly outside.
          const gClamped = distOut < 2.8 ? Math.min(0, g) : Math.min(g, (distOut - 2.2) * 0.55);
          y = st.bridge ? st.y + Math.min(g, -0.8) - 0.8 : st.y + gClamped * blend;
          // Stratified Ozark rock cut bench outside the drainage ditch.
          if (!st.bridge && gClamped > 2.4 && distOut > 3.5 && distOut < 34) {
            kOut = 6;
            const bench = Math.sin(s * 0.14 + off * 0.25) * 0.35;
            y += bench * Math.min(1, (distOut - 3.0) / 8);
          }
        }
        const px = st.x + st.rx * off;
        const pz = st.z + st.rz * off;
        let dOther = 9999;
        let vSide = waySigned;
        // Job 135 + 143: prevent opposite carriageway's 80 m terrain skirt from encroaching onto or spanning over
        // our lanes (permanently fixes St. Louis WB MP 291.6 where eb's +34..+56 quad bridged across wb at y=+0.24 m!).
        if (kind === 7) {
          const lo = Math.max(0, iOtherCenter - 80), hi = Math.min(other.count - 1, iOtherCenter + 80);
          let bestD2 = Infinity, bestJ = iOtherCenter;
          for (let j = lo; j <= hi; j++) {
            const dx = other.x[j] - px, dz = other.z[j] - pz;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
          }
          dOther = Math.sqrt(bestD2);
          const j1 = Math.min(other.count - 1, bestJ + 1), j0 = Math.max(0, j1 - 1);
          const odx = other.x[j1] - other.x[j0], odz = other.z[j1] - other.z[j0];
          const ohl = Math.hypot(odx, odz) || 1;
          vSide = (px - other.x[bestJ]) * (-odz / ohl) + (pz - other.z[bestJ]) * (odx / ohl);
          const otherY = other.y[bestJ];
          const otherEdge = other.lanes[bestJ] * LANE_W * 0.5 + Math.max(SH_R, SH_L) + 2.6;
          if (dOther < otherEdge) {
            y = Math.min(y, otherY - 0.65);
            kOut = 7;
          } else if (dOther < otherEdge + 12.0) {
            const blendO = (dOther - otherEdge) / 12.0;
            const safeMax = Math.min(st.y, otherY) - 0.20;
            y = Math.min(y, safeMax * (1 - blendO) + y * blendO);
          }
        }
        // Job 134: smoothly flatten terrain under integrated exit service lots so ground never clips asphalt.
        if (kind === 7 && d.flattenPads && d.flattenPads.length > 0) {
          for (let pi = 0; pi < d.flattenPads.length; pi++) {
            const pd = d.flattenPads[pi];
            const dx = px - pd.ox, dz = pz - pd.oz;
            if (Math.abs(dx) > pd.hx + pd.hz + pd.fade + 120 || Math.abs(dz) > pd.hx + pd.hz + pd.fade + 120) continue;
            const ca = Math.cos(-pd.yaw), sa = Math.sin(-pd.yaw);
            const lx = dx * ca + dz * sa;
            const lz = dz * ca - dx * sa;
            const qx = Math.max(0, Math.abs(lx - pd.cx) - pd.hx);
            const qz = Math.max(0, Math.abs(lz - pd.cz) - pd.hz);
            const dist = Math.hypot(qx, qz);
            if (dist < pd.fade) {
              const t = dist <= 0 ? 1 : 1 - dist / pd.fade;
              const sT = t * t * (3 - 2 * t);
              const targetY = pd.oy - 0.14;
              y = y * (1 - sT) + targetY * sT;
              if (sT > 0.25) kOut = 7;
            }
          }
        }
        const vIdx = k * cols + p;
        const gi = vIdx * 3;
        gridPos[gi] = px; gridPos[gi + 1] = y; gridPos[gi + 2] = pz;
        gridSide[vIdx] = vSide;
        gridDOther[vIdx] = dOther;
        pushV(px, y, pz, 0, 1, 0, u, s, kOut);
      }
    }

    // Compute smooth area-weighted vertex normals from grid positions (gives crisp headlamp shading on rock cuts!).
    const normAcc = new Float32Array((steps + 1) * cols * 3);
    const addTriN = (ia: number, ib: number, ic: number) => {
      const a = ia * 3, b = ib * 3, c = ic * 3;
      const e1x = gridPos[b] - gridPos[a], e1y = gridPos[b + 1] - gridPos[a + 1], e1z = gridPos[b + 2] - gridPos[a + 2];
      const e2x = gridPos[c] - gridPos[a], e2y = gridPos[c + 1] - gridPos[a + 1], e2z = gridPos[c + 2] - gridPos[a + 2];
      let nx = e1y * e2z - e1z * e2y;
      let ny = e1z * e2x - e1x * e2z;
      let nz = e1x * e2y - e1y * e2x;
      if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      normAcc[a] += nx; normAcc[a + 1] += ny; normAcc[a + 2] += nz;
      normAcc[b] += nx; normAcc[b + 1] += ny; normAcc[b + 2] += nz;
      normAcc[c] += nx; normAcc[c + 1] += ny; normAcc[c + 2] += nz;
    };

    for (let k = 0; k < steps; k++) {
      const ws0 = gridWaySide[k], ws1 = gridWaySide[k + 1];
      for (let p = 0; p < cols - 1; p++) {
        const a = k * cols + p;
        const b = a + 1;
        const c = (k + 1) * cols + p;
        const e = c + 1;
        // Skip any terrain quad that crosses onto the far side of the opposite carriageway (the opposite strip owns it).
        if (prof[p][1] === 7 && prof[p + 1][1] === 7) {
          const minD = Math.min(gridDOther[a], gridDOther[b], gridDOther[c], gridDOther[e]);
          if (minD < 95) {
            const farA = gridSide[a] * ws0 < 0;
            const farB = gridSide[b] * ws0 < 0;
            const farC = gridSide[c] * ws1 < 0;
            const farE = gridSide[e] * ws1 < 0;
            if (farA || farB || farC || farE) continue;
          }
        }
        addTriN(a, b, c);
        addTriN(b, e, c);
        pushQuad(rowStart + a, rowStart + b, rowStart + c, rowStart + e);
      }
    }
    for (let i = 0; i < (steps + 1) * cols; i++) {
      const o = (rowStart + i) * FLOATS_PER_VERT;
      const nx = normAcc[i * 3], ny = normAcc[i * 3 + 1], nz = normAcc[i * 3 + 2];
      const nl = Math.hypot(nx, ny, nz) || 1;
      verts[o + 3] = nx / nl;
      verts[o + 4] = ny / nl;
      verts[o + 5] = nz / nl;
    }

    // Bridge concrete parapets (Jersey barrier profile) + underside apron.
    if (msg.level <= 1) {
      for (let k = 0; k < steps; k++) {
        const sA = wS0 + (wS1 - wS0) * (k / steps);
        const sB = wS0 + (wS1 - wS0) * ((k + 1) / steps);
        const stA = sampleWay(way, sA, d.step);
        if (!stA.bridge) continue;
        const stB = sampleWay(way, sB, d.step);
        const wallTop = stA.y + (Math.floor(sA / 200) % 2 === 0 ? 1.05 : 1.25);
        for (const side of [-(halfW + SH_L), halfW + SH_R]) {
          const o = lat(side);
          const signIn = side < 0 ? 1 : -1;
          const nX = stA.rx * signIn * (isWb ? 1 : -1);
          const nZ = stA.rz * signIn * (isWb ? 1 : -1);
          const a = pushV(stA.x + stA.rx * o, stA.y - 0.8, stA.z + stA.rz * o, nX, 0.15, nZ, 0, sA, 5);
          const b = pushV(stA.x + stA.rx * o, wallTop, stA.z + stA.rz * o, nX, 0.15, nZ, 1, sA, 5);
          const c = pushV(stB.x + stB.rx * o, stB.y - 0.8, stB.z + stB.rz * o, nX, 0.15, nZ, 0, sB, 5);
          const e = pushV(stB.x + stB.rx * o, wallTop, stB.z + stB.rz * o, nX, 0.15, nZ, 1, sB, 5);
          pushQuad(a, b, c, e);
        }
      }
    }
  };

  emitStrip(d.wb, d.eb, s0, s1, true);
  const eb0 = matchOppositeS(d.wb, d.eb, s0, d.step);
  const eb1 = matchOppositeS(d.wb, d.eb, s1, d.step);
  if (Math.abs(eb1 - eb0) > 5) emitStrip(d.eb, d.wb, Math.min(eb0, eb1), Math.max(eb0, eb1), false);

  new Float64Array(buf, 0, 3).set([ox, oy, oz]);
  const counts = new Uint32Array(buf, 24, 2);
  counts[0] = vc; counts[1] = ic;
  return buf;
}

self.onmessage = (ev: MessageEvent<RoadWorkerInitMsg | RoadWorkerBuildMsg>) => {
  const m = ev.data;
  if (m.type === 'init') {
    initData = m;
    (self as unknown as Worker).postMessage({ type: 'ready' });
    return;
  }
  const out = buildPiece(m);
  (self as unknown as Worker).postMessage({ type: 'done', ticket: m.ticket, level: m.level, buffer: out }, [out]);
};
