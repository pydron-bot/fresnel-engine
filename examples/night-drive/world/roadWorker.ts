/**
 * Web Worker building 100 m pieces of I-44 (both `wb` and `eb` carriageways + real lidar embankment/rock cuts)
 * in double precision, subtracted against a shared floating chunk origin `(ox, oy, oz)` stored in the packet header.
 *
 * Packet layout (Float32Array):
 *   [0..3]: originX, originY, originZ (Float64 packed via header Float64Array view at offset 0..24!)
 *   [6..7]: vertexCount (uint32), indexCount (uint32)
 *   Followed by tightly packed interleaved vertices: px, py, pz, nx, ny, nz, u, v, kind (9 floats/vert)
 *     kind: 0 = asphalt, 1 = shoulder, 2 = dashed lane line, 3 = white edge line, 4 = yellow edge line,
 *           5 = bridge parapet / concrete, 6 = rock cut, 7 = grass verge / terrain
 *   Followed by Uint32Array indices.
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

export interface RoadWorkerInitMsg {
  type: 'init';
  step: number;
  groundStep: number;
  piece: number;
  wb: WorkerWaySlice;
  eb: WorkerWaySlice;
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
export const HEADER_BYTES = 32; // [0..23]: Float64[3] origin, [24..27]: vertCount, [28..31]: idxCount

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
  const lo = Math.max(0, i - 60), hi = Math.min(dst.count - 1, i + 60);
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

  const emitStrip = (way: WorkerWaySlice, wS0: number, wS1: number, isWb: boolean) => {
    const stripRows: number[][] = [];
    // Cross-section offsets: [offset, kind, u]
    // Westbound travels +s (right shoulder at +offset); Eastbound travels -s (right shoulder at -offset).
    const stRef = sampleWay(way, wS0, d.step);
    const halfW = stRef.lanes * LANE_W * 0.5;
    const prof: [number, number, number][] = [];
    const lat = (off: number) => (isWb ? off : -off);

    // Terrain slopes out beyond shoulders (detailed on L0/L1, coarse on L2).
    const terrOffs = msg.level === 0
      ? [-80, -56, -32, -16, -(halfW + SH_L + 4), -(halfW + SH_L)]
      : [-80, -40, -(halfW + SH_L)];
    for (const o of terrOffs) prof.push([lat(o), 7, o]);
    // Paved left shoulder, travel lanes, paved right shoulder.
    prof.push([lat(-(halfW + SH_L)), 1, -(halfW + SH_L)]);
    prof.push([lat(-halfW), 0, -halfW]);
    if (msg.level <= 1) {
      for (let ln = 1; ln < stRef.lanes; ln++) {
        prof.push([lat(-halfW + ln * LANE_W), 0, -halfW + ln * LANE_W]);
      }
    }
    prof.push([lat(halfW), 0, halfW]);
    prof.push([lat(halfW + SH_R), 1, halfW + SH_R]);
    const terrR = msg.level === 0
      ? [halfW + SH_R, halfW + SH_R + 4, 16, 32, 56, 80]
      : [halfW + SH_R, 40, 80];
    for (const o of terrR) prof.push([lat(o), 7, o]);

    // Ensure profile ordered from negative -> positive along local `right`.
    prof.sort((a, b) => a[0] - b[0]);

    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const s = wS0 + (wS1 - wS0) * f;
      const st = sampleWay(way, s, d.step);
      const row: number[] = [];
      for (let p = 0; p < prof.length; p++) {
        const [off, kind, u] = prof[p];
        let y = st.y - Math.tan(st.bank) * off;
        let kOut = kind;
        if (kind === 7) {
          const g = sampleGround(way, s, off, d.groundStep);
          const distOut = Math.max(0, Math.abs(off) - (halfW + SH_R));
          const blend = Math.min(1, distOut / 12);
          y = st.bridge ? st.y + g - 0.5 : st.y + g * blend;
          if (!st.bridge && g > 3.2 && distOut > 2 && distOut < 28) kOut = 6; // rock cut!
        }
        row.push(pushV(st.x + st.rx * off, y, st.z + st.rz * off, 0, 1, 0, u, s, kOut));
      }
      stripRows.push(row);
    }
    for (let k = 0; k < steps; k++) {
      const r0 = stripRows[k], r1 = stripRows[k + 1];
      for (let p = 0; p < prof.length - 1; p++) {
        pushQuad(r0[p], r0[p + 1], r1[p], r1[p + 1]);
      }
    }

    // Bridge concrete parapets on bridge spans (L0/L1).
    if (msg.level <= 1) {
      for (let k = 0; k < steps; k++) {
        const sA = wS0 + (wS1 - wS0) * (k / steps);
        const sB = wS0 + (wS1 - wS0) * ((k + 1) / steps);
        const stA = sampleWay(way, sA, d.step);
        if (!stA.bridge) continue;
        const stB = sampleWay(way, sB, d.step);
        for (const side of [-(halfW + SH_L), halfW + SH_R]) {
          const o = lat(side);
          const a = pushV(stA.x + stA.rx * o, stA.y, stA.z + stA.rz * o, side < 0 ? 1 : -1, 0.2, 0, 0, sA, 5);
          const b = pushV(stA.x + stA.rx * o, stA.y + 1.05, stA.z + stA.rz * o, side < 0 ? 1 : -1, 0.2, 0, 1, sA, 5);
          const c = pushV(stB.x + stB.rx * o, stB.y, stB.z + stB.rz * o, side < 0 ? 1 : -1, 0.2, 0, 0, sB, 5);
          const e = pushV(stB.x + stB.rx * o, stB.y + 1.05, stB.z + stB.rz * o, side < 0 ? 1 : -1, 0.2, 0, 1, sB, 5);
          pushQuad(a, b, c, e);
        }
      }
    }
  };

  emitStrip(d.wb, s0, s1, true);
  const eb0 = matchOppositeS(d.wb, d.eb, s0, d.step);
  const eb1 = matchOppositeS(d.wb, d.eb, s1, d.step);
  if (Math.abs(eb1 - eb0) > 5) emitStrip(d.eb, Math.min(eb0, eb1), Math.max(eb0, eb1), false);

  // Write header
  const originF64 = new Float64Array(buf, 0, 3);
  originF64[0] = ox; originF64[1] = oy; originF64[2] = oz;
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
