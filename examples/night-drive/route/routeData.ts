/**
 * Real I-44 route decoder & `RouteService` implementation (IEEE-754 doubles throughout).
 * Decodes `route.bin.gz` (Overture Maps 2026-12-16.0 + USGS lidar heights, 343 km, 10 m spacing)
 * and `exits.json` into double-precision arrays.
 *
 * Coordinate mapping from Lambert plane `(easting, northing)` + elevation `h`:
 *   World X = easting,  World Y = h,  World Z = -northing   (right-handed Y-up, meters).
 */
import type { ExitDef, MainWayId, RampDef, RampId, RoadFrame, RoadPlace, RouteService, Vec3d, Vec3f } from '../contract';

const LANE_WIDTH = 3.66; // 12 ft US Interstate standard
const SHOULDER_RIGHT = 3.05; // 10 ft
const SHOULDER_LEFT = 1.22; // 4 ft
const STEP = 10; // meters per station
const GROUND_STEP = 20; // meters per ground cross-section
const GROUND_COLS = 21; // -80..+80 m in 8 m steps
const GROUND_MIN_OFF = -80;
const GROUND_OFF_STEP = 8;

interface ManifestEntry {
  name: string;
  offset?: number;
  shape?: number[];
  scale?: number;
  delta?: boolean;
  bridges?: [number, number][];
}

interface RawExit {
  dir: 'E' | 'W';
  mile: number;
  exit: string | number;
  kind: string;
  routes: string[];
  to: string[];
  places: string[];
  streets: string[];
}

export interface DecodedWay {
  readonly count: number;
  /** World X (easting) in double-precision meters. */
  readonly x: Float64Array;
  /** World Y (elevation) in double-precision meters. */
  readonly y: Float64Array;
  /** World Z (-northing) in double-precision meters. */
  readonly z: Float64Array;
  /** Cross-slope bank in radians. */
  readonly bank: Float64Array;
  readonly lanes: Uint8Array;
  readonly bridge: Uint8Array;
  /** Posted speed limit in mph. */
  readonly speedMph: Uint8Array;
  /** Terrain height relative to road Y: `[groundRows * 21]` floats. */
  readonly ground: Float32Array;
  readonly groundRows: number;
  readonly length: number;
  /** Double-precision bridge intervals `[sStart, sEnd]`. */
  readonly bridges: readonly [number, number][];
}

export interface DecodedRoute {
  readonly wb: DecodedWay;
  readonly eb: DecodedWay;
  readonly exits: readonly ExitDef[];
  readonly ramps: readonly RampDef[];
}

interface InternalRamp extends RampDef {
  /** Sampled centerline in world doubles (length + 1 points? spaced every 5 m). */
  readonly step: number;
  readonly px: Float64Array;
  readonly py: Float64Array;
  readonly pz: Float64Array;
}

function decodeArray(dv: Int32Array, e: ManifestEntry): Float64Array {
  const rows = e.shape![0];
  const cols = e.shape![1] ?? 1;
  const scale = e.scale!;
  const base = e.offset! / 4;
  const out = new Float64Array(rows * cols);
  for (let c = 0; c < cols; c++) {
    let acc = 0;
    for (let r = 0; r < rows; r++) {
      const q = dv[base + r * cols + c];
      acc = e.delta ? acc + q : q;
      out[r * cols + c] = acc / scale;
    }
  }
  return out;
}

function buildWay(dv: Int32Array, manifest: ManifestEntry[], prefix: MainWayId): DecodedWay {
  const get = (k: string) => manifest.find((m) => m.name === `${prefix}.${k}`)!;
  const xy = decodeArray(dv, get('xy'));
  const h = decodeArray(dv, get('h'));
  const bankRaw = decodeArray(dv, get('bank'));
  const lanesRaw = decodeArray(dv, get('lanes'));
  const bridgeRaw = decodeArray(dv, get('bridge'));
  const speedRaw = decodeArray(dv, get('speed'));
  const groundRaw = decodeArray(dv, get('ground'));
  const meta = get('meta');

  const count = h.length;
  const x = new Float64Array(count);
  const y = new Float64Array(count);
  const z = new Float64Array(count);
  const bank = new Float64Array(count);
  const lanes = new Uint8Array(count);
  const bridge = new Uint8Array(count);
  const speedMph = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    x[i] = xy[i * 2];
    y[i] = h[i];
    z[i] = -xy[i * 2 + 1];
    bank[i] = Math.atan(bankRaw[i]);
    lanes[i] = Math.max(1, Math.min(6, Math.round(lanesRaw[i]) || 2));
    bridge[i] = bridgeRaw[i] > 0.5 ? 1 : 0;
    speedMph[i] = Math.max(35, Math.min(80, Math.round(speedRaw[i]) || 70));
  }
  const ground = new Float32Array(groundRaw.length);
  for (let i = 0; i < groundRaw.length; i++) ground[i] = groundRaw[i];

  return {
    count, x, y, z, bank, lanes, bridge, speedMph, ground,
    groundRows: get('ground').shape![0],
    length: (count - 1) * STEP,
    bridges: meta.bridges ?? [],
  };
}

/** Find station on `way` whose mileage matches an `exits.json` milepost (`wb` runs from exit ~292 downtown STL down to ~74 Springfield). */
function mileToStationS(milepost: number): number {
  // Exact linear fit verified against miles.txt: mile 45 (s=72,400 m) <-> Exit 247, mile 54 (s=86,900 m) <-> Exit 239.
  return Math.max(0, Math.min(342_900, (292.0 - milepost) * 1609.344));
}

function sampleWayXZ(way: DecodedWay, s: number): { x: number; y: number; z: number; fx: number; fy: number; fz: number; rx: number; rz: number; bank: number; lanes: number; bridge: boolean; speedMph: number } {
  const sc = Math.max(0, Math.min(way.length, s));
  const fi = sc / STEP;
  const i0 = Math.min(way.count - 2, Math.floor(fi));
  const t = fi - i0;
  const i1 = i0 + 1;
  const x = way.x[i0] + (way.x[i1] - way.x[i0]) * t;
  const y = way.y[i0] + (way.y[i1] - way.y[i0]) * t;
  const z = way.z[i0] + (way.z[i1] - way.z[i0]) * t;
  const dx = way.x[i1] - way.x[i0];
  const dy = way.y[i1] - way.y[i0];
  const dz = way.z[i1] - way.z[i0];
  const len = Math.hypot(dx, dy, dz) || 1;
  const fx = dx / len, fy = dy / len, fz = dz / len;
  const hl = Math.hypot(fx, fz) || 1;
  const rx = -fz / hl, rz = fx / hl;
  const bank = way.bank[i0] + (way.bank[i1] - way.bank[i0]) * t;
  return {
    x, y, z, fx, fy, fz, rx, rz, bank,
    lanes: way.lanes[i0],
    bridge: way.bridge[i0] === 1,
    speedMph: way.speedMph[i0],
  };
}

function groundOffset(way: DecodedWay, s: number, offset: number): number {
  const r = Math.max(0, Math.min(way.groundRows - 1.0001, s / GROUND_STEP));
  const r0 = Math.floor(r), rt = r - r0;
  const c = Math.max(0, Math.min(GROUND_COLS - 1.0001, (offset - GROUND_MIN_OFF) / GROUND_OFF_STEP));
  const c0 = Math.floor(c), ct = c - c0;
  const g00 = way.ground[r0 * GROUND_COLS + c0];
  const g01 = way.ground[r0 * GROUND_COLS + c0 + 1];
  const g10 = way.ground[(r0 + 1) * GROUND_COLS + c0];
  const g11 = way.ground[(r0 + 1) * GROUND_COLS + c0 + 1];
  const a = g00 + (g01 - g00) * ct;
  const b = g10 + (g11 - g10) * ct;
  return a + (b - a) * rt;
}

function makeOffRamp(way: DecodedWay, exitId: string, anchorS: number, kind: 'off' | 'on', parentWay: MainWayId): InternalRamp {
  const len = 360;
  const step = 5;
  const n = Math.floor(len / step) + 1;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  const signDir = parentWay === 'wb' ? 1 : -1;
  const anchor = sampleWayXZ(way, anchorS);
  const startLat = (anchor.lanes * 0.5 * LANE_WIDTH + 1.8) * (parentWay === 'wb' ? 1 : -1);

  for (let i = 0; i < n; i++) {
    const u = i / (n - 1); // 0 = highway gore, 1 = crossroad stub
    const dist = kind === 'off' ? u * len : (1 - u) * len;
    const sCur = anchorS + dist * signDir;
    const st = sampleWayXZ(way, sCur);
    const flare = u * u * 34; // curves smoothly outward to blocked crossroad pad
    const lat = startLat + flare * (parentWay === 'wb' ? 1 : -1);
    const rise = Math.sin(u * Math.PI * 0.5) * 1.4;
    px[i] = st.x + st.rx * lat;
    pz[i] = st.z + st.rz * lat;
    py[i] = st.y + rise;
  }
  const id: RampId = `ramp:${exitId}:${kind}`;
  return {
    id, exitId, parentWay, kind, anchorS, length: len,
    laneWidth: 4.5, speedLimitMps: 15.65, blockedEnd: true,
    step, px, py, pz,
  };
}

/** Find station on `eb` closest in world XZ to a `wb` station `sWb` (handles cumulative length drift between carriageways). */
export function matchOppositeStationS(src: DecodedWay, dst: DecodedWay, sSrc: number): number {
  const i = Math.max(0, Math.min(src.count - 1, Math.round(sSrc / STEP)));
  const tx = src.x[i], tz = src.z[i];
  const lo = Math.max(0, i - 60);
  const hi = Math.min(dst.count - 1, i + 60);
  let best = i, bestD2 = Infinity;
  for (let j = lo; j <= hi; j++) {
    const dx = dst.x[j] - tx, dz = dst.z[j] - tz;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = j; }
  }
  return best * STEP;
}

export interface RouteUrls {
  readonly binUrl: string;
  readonly manifest: readonly ManifestEntry[];
  readonly rawExits: readonly RawExit[];
}

export async function loadI44Route(urls: RouteUrls): Promise<{ route: DecodedRoute; service: RouteService }> {
  const binRes = await fetch(urls.binUrl);
  if (!binRes.ok) throw new Error(`Failed loading I-44 route binary (${binRes.status})`);
  const manifest = urls.manifest as ManifestEntry[];
  const rawExits = urls.rawExits as RawExit[];
  const rawBuf = await binRes.arrayBuffer();
  const hdr = new Uint8Array(rawBuf, 0, Math.min(2, rawBuf.byteLength));
  let unpacked: ArrayBuffer;
  if (hdr.length === 2 && hdr[0] === 0x1f && hdr[1] === 0x8b) {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    void writer.write(new Uint8Array(rawBuf));
    void writer.close();
    unpacked = await new Response(ds.readable).arrayBuffer();
  } else {
    unpacked = rawBuf;
  }
  const dv = new Int32Array(unpacked);

  const wb = buildWay(dv, manifest, 'wb');
  const eb = buildWay(dv, manifest, 'eb');

  const ramps: InternalRamp[] = [];
  const exits: ExitDef[] = [];
  const seen = new Set<string>();
  for (const r of rawExits) {
    const way: MainWayId = r.dir === 'W' ? 'wb' : 'eb';
    const id = `${r.exit}-${way}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const sApprox = mileToStationS(r.mile);
    const s = way === 'wb' ? sApprox : matchOppositeStationS(wb, eb, sApprox);
    const isTown = ['247', '242', '240', '239', '225', '208', '195', '185', '159', '130', '127', '100', '88', '84'].includes(String(r.exit));
    const exitRamps: RampId[] = [];
    if (isTown) {
      const off = makeOffRamp(way === 'wb' ? wb : eb, id, s, 'off', way);
      const on = makeOffRamp(way === 'wb' ? wb : eb, id, s + (way === 'wb' ? 420 : -420), 'on', way);
      ramps.push(off, on);
      exitRamps.push(off.id, on.id);
    }
    exits.push({
      id,
      number: String(r.exit),
      way,
      s,
      milepost: r.mile,
      routes: r.routes,
      destinations: r.places,
      streets: r.streets,
      hasGas: ['247', '242', '240', '239', '225', '208', '185', '159', '130', '127', '100', '88', '84'].includes(String(r.exit)),
      hasFood: ['242', '240', '239', '208', '185', '159', '130', '100', '84'].includes(String(r.exit)),
      hasLodging: ['240', '185', '130', '84'].includes(String(r.exit)),
      ramps: exitRamps,
    });
  }
  exits.sort((a, b) => a.s - b.s);

  const exitMap = new Map(exits.map((e) => [e.id, e]));
  const rampMap = new Map(ramps.map((r) => [r.id, r]));

  // Full 213-mile (343 km) real I-44 corridor from downtown St. Louis west to Springfield / Exit 84 Glimmerjack's!
  const range: readonly [number, number] = [0, wb.length];

  const sample = (place: RoadPlace): RoadFrame => {
    if (place.way === 'wb' || place.way === 'eb') {
      const w = place.way === 'wb' ? wb : eb;
      const st = sampleWayXZ(w, place.s);
      const travelSign = place.way === 'wb' ? 1 : -1;
      const fwd: Vec3d = [st.fx * travelSign, st.fy * travelSign, st.fz * travelSign];
      const right: Vec3d = [st.rx * travelSign, 0, st.rz * travelSign];
      const bank = st.bank * travelSign;
      const ux = -right[0] * Math.sin(bank) - fwd[0] * fwd[1];
      const uy = Math.cos(bank);
      const uz = -right[2] * Math.sin(bank) - fwd[2] * fwd[1];
      const ul = Math.hypot(ux, uy, uz) || 1;
      const px = st.x + st.rx * place.offset;
      const pz = st.z + st.rz * place.offset;
      const py = st.y - Math.tan(st.bank) * place.offset;
      return {
        position: [px, py, pz],
        forward: fwd,
        right,
        up: [ux / ul, uy / ul, uz / ul],
        heading: Math.atan2(fwd[0], fwd[2]),
        bank,
        grade: Math.asin(Math.max(-0.5, Math.min(0.5, fwd[1]))),
        lanes: st.lanes,
        laneWidth: LANE_WIDTH,
        shoulderRight: SHOULDER_RIGHT,
        shoulderLeft: SHOULDER_LEFT,
        bridge: st.bridge,
        speedLimitMps: st.speedMph * 0.44704,
        groundDeltaY: groundOffset(w, place.s, place.offset),
      };
    }
    const r = rampMap.get(place.way);
    if (!r) return sample({ way: 'wb', s: range[0], offset: 0 });
    const sc = Math.max(0, Math.min(r.length, place.s));
    const fi = sc / r.step;
    const i0 = Math.min(r.px.length - 2, Math.floor(fi));
    const t = fi - i0;
    const i1 = i0 + 1;
    const dx = r.px[i1] - r.px[i0], dy = r.py[i1] - r.py[i0], dz = r.pz[i1] - r.pz[i0];
    const dl = Math.hypot(dx, dy, dz) || 1;
    const fx = dx / dl, fy = dy / dl, fz = dz / dl;
    const hl = Math.hypot(fx, fz) || 1;
    const rx = -fz / hl, rz = fx / hl;
    return {
      position: [
        r.px[i0] + dx * t + rx * place.offset,
        r.py[i0] + dy * t,
        r.pz[i0] + dz * t + rz * place.offset,
      ],
      forward: [fx, fy, fz],
      right: [rx, 0, rz],
      up: [0, 1, 0],
      heading: Math.atan2(fx, fz),
      bank: 0,
      grade: Math.asin(Math.max(-0.5, Math.min(0.5, fy))),
      lanes: 1,
      laneWidth: r.laneWidth,
      shoulderRight: 1.8,
      shoulderLeft: 0.9,
      bridge: false,
      speedLimitMps: r.speedLimitMps,
      groundDeltaY: 0,
    };
  };

  const toLocal = (world: Vec3d, origin: Vec3d): Vec3f => [world[0] - origin[0], world[1] - origin[1], world[2] - origin[2]];

  const s292 = 600;
  const s275 = mileToStationS(275.0);
  const s247 = mileToStationS(246.6);
  const s242 = mileToStationS(241.74);
  const s240 = mileToStationS(240.01);
  const s239 = mileToStationS(238.45);
  const s225 = mileToStationS(225.39);
  const s208 = mileToStationS(207.92);
  const s195 = mileToStationS(195.18);
  const s185 = mileToStationS(185.22);
  const s159 = mileToStationS(159.31);
  const s130 = mileToStationS(129.76);
  const s100 = mileToStationS(100.45);
  const s84 = mileToStationS(84.39);

  const service: RouteService = {
    length: wb.length,
    range,
    sample,
    toLocal,
    groundOffsetY: (way, s, offset) => groundOffset(way === 'wb' ? wb : eb, s, offset),
    exitsInRange: (sMin, sMax) => exits.filter((e) => e.s >= sMin && e.s <= sMax),
    getExit: (id) => exitMap.get(id),
    getRamp: (id) => rampMap.get(id),
    starts: [
      { id: '292', label: 'St. Louis · Start (MP 292)', place: { way: 'wb', s: s292, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '275', label: 'Kirkwood · I-270 (MP 275)', place: { way: 'wb', s: s275, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '247', label: 'Union · Exit 247 (US 50)', place: { way: 'wb', s: s247 - 400, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '242', label: 'St. Clair W · Exit 242 (MO AH)', place: { way: 'wb', s: s242 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '240', label: 'St. Clair · Exit 240 (MO 47)', place: { way: 'wb', s: s240 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '239', label: 'St. Clair · Exit 239 (MO 30)', place: { way: 'wb', s: s239 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '225', label: 'Sullivan · Exit 225', place: { way: 'wb', s: s225 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '208', label: 'Cuba · Exit 208 (MO 19)', place: { way: 'wb', s: s208 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '195', label: 'St. James · Exit 195', place: { way: 'wb', s: s195 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '185', label: 'Rolla · Exit 185 (MO E)', place: { way: 'wb', s: s185 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '159', label: 'Waynesville · Exit 159', place: { way: 'wb', s: s159 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '130', label: 'Lebanon · Exit 130 (MO 32)', place: { way: 'wb', s: s130 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '100', label: 'Marshfield · Exit 100', place: { way: 'wb', s: s100 - 300, offset: LANE_WIDTH * 0.5, lane: 1 } },
      { id: '84', label: "Glimmerjack's · Exit 84", place: { way: 'wb', s: s84 - 1100, offset: LANE_WIDTH * 0.5, lane: 1 } },
    ],
  };

  return { route: { wb, eb, exits, ramps }, service };
}
