/**
 * The chart of Skarv: the shape of the land and seabed, where everything stands and what a hull can hit.
 * Plain numbers and functions, x east, z south, metres; the water is at y = 0.
 */

export interface Spot {
  x: number;
  z: number;
}
export interface Placed extends Spot {
  yaw: number;
  scale?: number;
  y?: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function hash(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz);
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), fx), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), fx), fz) * 2 - 1;
}
const fbm = (x: number, z: number): number => noise(x, z) * 0.55 + noise(x * 2.1 + 9, z * 2.1) * 0.28 + noise(x * 4.3, z * 4.3 + 5) * 0.17;

/** Distance inside an ellipse's edge, roughly in metres (negative outside). */
const inside = (x: number, z: number, cx: number, cz: number, rx: number, rz: number): number =>
  (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz);

export const MAP_SIZE = 1400;
/** Where the sea is ours: past this distance from the island the boat is turned back. */
export const PATROL_RADIUS = 660;

/** The two arms of the harbour wall, from the shore out to the entrance. */
export const BREAKWATERS: readonly (readonly Spot[])[] = [
  [{ x: -94, z: 146 }, { x: -100, z: 198 }, { x: -72, z: 246 }, { x: -30, z: 262 }],
  [{ x: 94, z: 146 }, { x: 102, z: 202 }, { x: 78, z: 248 }, { x: 32, z: 262 }],
];

interface Isle {
  x: number;
  z: number;
  rx: number;
  rz: number;
  height: number;
  /** How far in from the edge the slope runs, m. */
  bank: number;
}
export const ISLES: readonly Isle[] = [
  { x: 470, z: -120, rx: 54, rz: 46, height: 9.5, bank: 17 },
  { x: -442, z: 30, rx: 32, rz: 23, height: 3.4, bank: 12 },
  { x: 58, z: -486, rx: 27, rz: 17, height: 4.2, bank: 11 },
  { x: -196, z: 476, rx: 48, rz: 36, height: 11, bank: 20 },
  { x: 352, z: 318, rx: 58, rz: 44, height: 15, bank: 22 },
];

/** The harbour front: a granite wall along z, and how high the breakwaters' paving lies. */
export const QUAY = { x0: -90, x1: 90, z: 146.6, y: 2.55 };
export const PIER_TOP = 2.8;

function segmentDistance(x: number, z: number, a: Spot, b: Spot): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
}

/** The one steep bit of shore on the Teeth, where a boat can lie alongside. */
export const TEETH_LANDING: Spot = { x: -401, z: 30 };

/** Height of the ground above the water (the seabed is negative). */
export function heightAt(x: number, z: number): number {
  // Seabed falls away from any shore; the lowest part is never seen.
  let best = -26;

  // `|fbm| <= 1`, so main-island noise shifts `d` by at most 49 m; skip noise and shaping far out at sea.
  const baseD = inside(x, z, -8, -14, 262, 176);
  if (baseD > -139) {
    const wobble = fbm(x / 74, z / 74);
    let d = baseD + wobble * 40 + fbm(x / 29 + 3, z / 29) * 9;
    // The harbour: a bay cut into the south shore, with a straight waterfront.
    const bay = Math.min(150 - z, 88 - Math.abs(x)) * -1;
    if (z > 90 && z < 240 && Math.abs(x) < 130) d = Math.min(d, z > 146 ? -(z - 146) * 1.1 : lerp(d, Math.max(8, 150 - z), smooth(90, 128, z) * smooth(20, -14, bay - 20)));
    if (d > -90) {
      const south = smooth(-10, 120, z);
      const cliff = smooth(0, lerp(20, 54, south), d) * lerp(17, 5.4, south) + smooth(0, 6, d) * 1.7;
      const hill = 46 * smooth(1, 0, Math.hypot((x + 78) / 172, (z + 52) / 104)) + 22 * smooth(1, 0, Math.hypot((x - 104) / 128, (z + 46) / 84));
      const rough = fbm(x / 31 + 4, z / 31) * 3.4 * smooth(14, 60, d);
      let h = d < 0 ? d * 0.42 : cliff + (hill + rough) * smooth(4, 70, d);
      // The village green and the quay behind the waterfront.
      const level = smooth(120, 88, Math.abs(x)) * smooth(74, 122, z) * smooth(0, 5, d);
      h = lerp(h, 2.5 + smooth(136, 92, z) * 3.2, level * 0.92);
      best = Math.max(best, h);
    }
  }
  // Level ground behind the quay wall, right to its edge.
  if (z > 118 && z < 146.4 && Math.abs(x) < 90) best = Math.max(best, lerp(best, QUAY.y - 0.05, smooth(118, 128, z)));
  // Basin floor.
  if (z > 146 && z < 262 && Math.abs(x) < 96) best = Math.min(best, Math.max(-6.5, -(z - 146) * 0.8));

  for (const isle of ISLES) {
    const rawE = inside(x, z, isle.x, isle.z, isle.rx, isle.rz);
    if (rawE < -60 - isle.bank * 1.25) continue;
    const e = rawE + (fbm(x / 33 + isle.x, z / 33) * 0.95 + fbm(x / 13, z / 13 + isle.x) * 0.3) * isle.bank;
    if (e < -60) continue;
    const h = e < 0 ? e * 0.55 : smooth(0, isle.bank, e) * isle.height * (0.9 + fbm(x / 13, z / 13 + isle.z) * 0.22);
    best = Math.max(best, h);
  }
  if (Math.abs(x - TEETH_LANDING.x) < 12 && Math.abs(z - TEETH_LANDING.z) < 18) {
    const landing = Math.hypot(x - TEETH_LANDING.x, (z - TEETH_LANDING.z) * 0.7);
    if (landing < 12) best = Math.min(best, lerp(-4.5, 4, smooth(5.5, 11, landing)));
  }
  if (z > 123 && z < 285 && Math.abs(x) < 125) {
    for (const arm of BREAKWATERS) {
      for (let i = 0; i < arm.length - 1; i++) {
        const s = segmentDistance(x, z, arm[i], arm[i + 1]);
        if (s < 22) best = Math.max(best, lerp(2.7, -7, smooth(3.4, 15, s)));
      }
    }
  }
  return best;
}

/** What people stand on: the ground, the jetty, the walk down to it, the paving on the breakwaters. */
export function footing(x: number, z: number): number {
  if (Math.abs(x - JETTY.x) < 2.4 && z > GANGWAY.z0 && z < JETTY.z1 + 2) return lerp(QUAY.y, JETTY.deck, Math.min(1, (z - GANGWAY.z0) / (GANGWAY.z1 - GANGWAY.z0)));
  if (Math.abs(x - LIGHT_LANDING.x - 2) < 2 && z > -178.5 && z < -165) return 1.5;
  const h = heightAt(x, z);
  for (const arm of BREAKWATERS) for (let i = 0; i < arm.length - 1; i++) if (segmentDistance(x, z, arm[i], arm[i + 1]) < 3) return Math.max(h, PIER_TOP);
  return h;
}

/** Where the ground is bare rock: the breakwaters, the skerries, the edges of the smaller islands. */
export function rockAt(x: number, z: number): number {
  let r = 0;
  if (z > 125 && z < 285 && Math.abs(x) < 125) {
    for (const arm of BREAKWATERS) for (let i = 0; i < arm.length - 1; i++) r = Math.max(r, smooth(17, 13, segmentDistance(x, z, arm[i], arm[i + 1])));
  }
  for (const isle of ISLES) {
    const e = inside(x, z, isle.x, isle.z, isle.rx, isle.rz);
    if (e > -20) r = Math.max(r, smooth(isle.bank * (isle.height < 5 ? 1.7 : 0.8), isle.bank * 0.2, e + fbm(x / 9, z / 9) * 9));
  }
  return r;
}

export const depthAt = (x: number, z: number): number => -heightAt(x, z);

/** Water depth including sea stacks so the sea's coast map wraps foam collars tightly around offshore rocks. */
export function seaDepthAt(x: number, z: number): number {
  let d = -heightAt(x, z);
  for (const s of STACKS) {
    const lim = s.r * 0.85 + 8;
    if (Math.abs(x - s.x) >= lim || Math.abs(z - s.z) >= lim) continue;
    const edge = Math.hypot(x - s.x, z - s.z) - s.r * 0.85;
    if (edge < 8) d = Math.min(d, Math.max(-2.2, edge * 0.42));
  }
  return d;
}

/** 0 … 1: white water round rock that stands steep in the open sea, where no wave has a beach to run out on. */
export function surfAt(x: number, z: number): number {
  const depth = seaDepthAt(x, z);
  if (depth < -1.5 || depth > 4.5) return 0;
  let rock = rockAt(x, z);
  for (const s of STACKS) rock = Math.max(rock, smooth(s.r + 9, s.r + 3, Math.hypot(x - s.x, z - s.z)));
  return rock * smooth(4.5, 1, depth) * smooth(-1.5, -0.3, depth) * shelterAt(x, z);
}

/** 1 on the open sea, nearly 0 behind the breakwaters; the island's own lee is a little calmer. */
export function shelterAt(x: number, z: number): number {
  const basin = smooth(-4, 26, Math.min(96 - Math.abs(x), 254 - z, z - 100));
  const lee = smooth(0.0, 0.5, 1 - Math.hypot((x - 90) / 330, (z + 230) / 130)) * 0.24;
  return (1 - basin * 0.9) * (1 - lee);
}

// ---------------------------------------------------------------- places
export const START: Placed = { x: 20, z: 178, yaw: 0 };
/** Where survivors step ashore: alongside the end of the jetty. */
export const JETTY = { x: 30, z0: 140, z1: 200, deck: 1.55 };
/** The planks' half width, and the steps up from a boat: each at the edge, `side` +1 facing east. Clear of tyres and lamps. */
export const JETTY_HALF = 1.75;
export const LANDINGS: readonly (Spot & { side: 1 | -1 })[] = [
  { x: JETTY.x - JETTY_HALF, z: 182, side: -1 }, { x: JETTY.x - JETTY_HALF, z: 194, side: -1 }, { x: JETTY.x + JETTY_HALF, z: 194, side: 1 },
];
/** The walk down from the quay to the jetty. */
export const GANGWAY = { x: 30, z0: 145.6, z1: 152.2 };
export const DROP_OFF: Spot = { x: 23, z: 190 };
export const STATION: Placed = { x: -30, z: 128, yaw: 0, y: 1.6 };
export const LIGHTHOUSE: Placed = { x: 474, z: -122, yaw: 2.5 };
/** Height of the lens above the lighthouse's foot. */
export const LENS_Y = 23.4;
export const LIGHT_LANDING: Spot = { x: 463, z: -186 };
export const TRAWLER: Placed = { x: 58, z: -466, yaw: Math.PI - 0.28 };
/** Alongside the trawler's quarter, out of the breaking water. */
export const TRAWLER_SIDE: Spot = { x: 67, z: -449 };
export const IDA_START: Spot = { x: 172, z: 458 };

export type RockKind = 'stack_a' | 'stack_b' | 'stack_c';
/** Skerries and stacks standing in deep water. `r` is what a hull hits. */
export const STACKS: readonly (Placed & { kind: RockKind; r: number })[] = [
  { kind: 'stack_a', x: -482, z: -14, yaw: 0.4, scale: 1.25, r: 8.5 },
  { kind: 'stack_b', x: -500, z: 58, yaw: 1.9, scale: 1.1, r: 10 },
  { kind: 'stack_a', x: -446, z: -48, yaw: 2.6, scale: 0.8, r: 6 },
  { kind: 'stack_c', x: -420, z: 92, yaw: 0.7, scale: 1.4, r: 7.5 },
  { kind: 'stack_b', x: -532, z: 10, yaw: 4.1, scale: 1.45, r: 13 },
  { kind: 'stack_a', x: 26, z: -516, yaw: 1.2, scale: 1.1, r: 7.5 },
  { kind: 'stack_b', x: 104, z: -506, yaw: 3.0, scale: 0.9, r: 8.5 },
  { kind: 'stack_c', x: 8, z: -462, yaw: 2.2, scale: 1.1, r: 6 },
  { kind: 'stack_b', x: 536, z: -160, yaw: 0.9, scale: 0.9, r: 8 },
  { kind: 'stack_c', x: 408, z: -66, yaw: 1.4, scale: 1.2, r: 6.5 },
  { kind: 'stack_a', x: -258, z: 222, yaw: 5.2, scale: 0.7, r: 5.5 },
  { kind: 'stack_c', x: 292, z: 128, yaw: 0.2, scale: 1.3, r: 7 },
  { kind: 'stack_a', x: 246, z: -248, yaw: 3.7, scale: 1.0, r: 7 },
  { kind: 'stack_c', x: -236, z: -262, yaw: 5.6, scale: 1.5, r: 8 },
];

export const BUOYS: readonly (Placed & { kind: 'buoy_port' | 'buoy_starboard' })[] = [
  { kind: 'buoy_port', x: -27, z: 306, yaw: 0.2 },
  { kind: 'buoy_starboard', x: 29, z: 306, yaw: 1.1 },
  { kind: 'buoy_port', x: 14, z: 392, yaw: 2.1 },
  { kind: 'buoy_starboard', x: 72, z: 380, yaw: 0.7 },
  { kind: 'buoy_port', x: -330, z: 128, yaw: 1.7 },
  { kind: 'buoy_starboard', x: 388, z: -196, yaw: 2.9 },
];

export const COTTAGES: readonly (Placed & { kind: 'cottage_a' | 'cottage_b' | 'cottage_c' })[] = [
  { kind: 'cottage_c', x: 6, z: 110, yaw: 0.1 },
  { kind: 'cottage_a', x: 26, z: 118, yaw: -0.15 },
  { kind: 'cottage_b', x: 45, z: 112, yaw: 0.2 },
  { kind: 'cottage_a', x: 64, z: 119, yaw: -0.3 },
  { kind: 'cottage_c', x: 79, z: 104, yaw: -0.55 },
  { kind: 'cottage_b', x: -62, z: 112, yaw: 0.3 },
  { kind: 'cottage_a', x: -81, z: 118, yaw: 0.5 },
  { kind: 'cottage_c', x: 18, z: 90, yaw: 0.35 },
  { kind: 'cottage_b', x: 38, z: 84, yaw: -0.2 },
  { kind: 'cottage_a', x: 58, z: 88, yaw: 0.05 },
  { kind: 'cottage_b', x: -14, z: 92, yaw: 0.15 },
  { kind: 'cottage_c', x: -42, z: 90, yaw: -0.1 },
  { kind: 'cottage_a', x: -66, z: 88, yaw: 0.25 },
  { kind: 'cottage_b', x: 6, z: 68, yaw: 0.0 },
  { kind: 'cottage_a', x: -28, z: 66, yaw: 0.4 },
  { kind: 'cottage_c', x: 146, z: 72, yaw: -0.8 },
  { kind: 'cottage_a', x: -164, z: 74, yaw: 0.9 },
];

export const LAMPS: readonly Placed[] = [
  { x: 27.9, z: 152, yaw: Math.PI / 2, y: JETTY.deck }, { x: 32.1, z: 170, yaw: -Math.PI / 2, y: JETTY.deck }, { x: 27.9, z: 188, yaw: Math.PI / 2, y: JETTY.deck },
  { x: 4, z: 138, yaw: 0 }, { x: 52, z: 138, yaw: 0 }, { x: 76, z: 136, yaw: 0 }, { x: -58, z: 137, yaw: 0 }, { x: -80, z: 138, yaw: 0 },
  { x: -96, z: 176, yaw: 1.2, y: 2.6 }, { x: 98, z: 178, yaw: -1.2, y: 2.6 }, { x: -86, z: 224, yaw: 0.6, y: 2.6 }, { x: 91, z: 227, yaw: -0.6, y: 2.6 },
  { x: 16, z: 101, yaw: 0 }, { x: -30, z: 101, yaw: 0 },
];

/** The harbour lights at the ends of the walls: red to port coming in. */
export const PIERHEADS: readonly (Spot & { red: boolean })[] = [
  { x: -31, z: 261.5, red: true },
  { x: 33, z: 261.5, red: false },
];

export const MOORED: readonly (Placed & { kind: 'fishing_boat' | 'rowing_boat' })[] = [
  { kind: 'fishing_boat', x: 36.5, z: 162, yaw: 0.04 },
  { kind: 'fishing_boat', x: 62, z: 178, yaw: 1.1 },
  { kind: 'fishing_boat', x: -58, z: 186, yaw: 0.5 },
  { kind: 'rowing_boat', x: 35.2, z: 178, yaw: 0.1 },
  { kind: 'rowing_boat', x: -66, z: 162, yaw: 1.9 },
  { kind: 'rowing_boat', x: 74, z: 162, yaw: 2.6 },
];

// ---------------------------------------------------------------- contact
export interface Contact {
  nx: number;
  nz: number;
  depth: number;
}

/** Deepest contact of a circle of radius `r` at (x, z) with rocks, the jetty, moored boats or shoal ground. */
export function contactAt(x: number, z: number, r: number, wreck: boolean, out: Contact): boolean {
  out.depth = 0;
  const hit = (nx: number, nz: number, depth: number): void => {
    if (depth <= out.depth) return;
    const l = Math.hypot(nx, nz) || 1;
    out.nx = nx / l;
    out.nz = nz / l;
    out.depth = depth;
  };
  for (const s of STACKS) {
    const dx = x - s.x, dz = z - s.z;
    const d = Math.hypot(dx, dz);
    if (d < s.r + r) hit(dx, dz, s.r + r - d);
  }
  for (const s of BUOYS) {
    const dx = x - s.x, dz = z - s.z;
    const d = Math.hypot(dx, dz);
    if (d < 1 + r) hit(dx, dz, 1 + r - d);
  }
  const box = (cx: number, cz: number, hx: number, hz: number): void => {
    const px = Math.min(hx, Math.max(-hx, x - cx)), pz = Math.min(hz, Math.max(-hz, z - cz));
    const dx = x - cx - px, dz = z - cz - pz;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4) {
      if (d < r) hit(dx, dz, r - d);
    } else if (hx - Math.abs(x - cx) < hz - Math.abs(z - cz)) hit(Math.sign(x - cx) || 1, 0, hx - Math.abs(x - cx) + r);
    else hit(0, Math.sign(z - cz) || 1, hz - Math.abs(z - cz) + r);
  };
  if (z > 130 && z < 210) box(JETTY.x, (JETTY.z0 + JETTY.z1) / 2, 1.9, (JETTY.z1 - JETTY.z0) / 2);
  for (const m of MOORED) if (Math.hypot(x - m.x, z - m.z) < 6) box(m.x, m.z, 1.1, 2.4);
  if (wreck) {
    // The trawler: a capsule along her keel.
    const fx = Math.sin(TRAWLER.yaw), fz = Math.cos(TRAWLER.yaw);
    const t = Math.min(8, Math.max(-8, (x - TRAWLER.x) * fx + (z - TRAWLER.z) * fz));
    const dx = x - TRAWLER.x - fx * t, dz = z - TRAWLER.z - fz * t;
    const d = Math.hypot(dx, dz);
    if (d < 3 + r) hit(dx, dz, 3 + r - d);
  }
  // Ground closer to the surface than the keel: pushed toward deeper water.
  const h = heightAt(x, z);
  if (h > -1) {
    const e = 1.5;
    const gx = heightAt(x + e, z) - heightAt(x - e, z), gz = heightAt(x, z + e) - heightAt(x, z - e);
    const g = Math.hypot(gx, gz) / (2 * e);
    hit(-gx, -gz, Math.min(1.2, (h + 1) / Math.max(0.35, g)));
  }
  return out.depth > 0;
}
