/** The bay the page looks at: plain numbers, x east, z south, metres, the water at 0. A sand beach between two heads of rock. */

export interface Placed {
  x: number;
  z: number;
  yaw?: number;
  scale?: number;
  y?: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const hash = (x: number, z: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = smooth(0, 1, x - ix), fz = smooth(0, 1, z - iz);
  return lerp(lerp(hash(ix, iz), hash(ix + 1, iz), fx), lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), fx), fz) * 2 - 1;
}
const fbm = (x: number, z: number): number => noise(x, z) * 0.55 + noise(x * 2.1 + 9, z * 2.1) * 0.28 + noise(x * 4.3, z * 4.3 + 5) * 0.17;
/** Metres inside an ellipse's edge, roughly. */
const inside = (x: number, z: number, cx: number, cz: number, rx: number, rz: number): number => (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz);

export const SIZE = 900;
/** The beach is an arc of this circle. */
const BAY = { x: -10, z: 104, r: 120 };

/** How much of the ground here is the beach and its bed of sand, 0 … 1. */
export function sandAt(x: number, z: number): number {
  const r = Math.hypot(x - BAY.x, Math.min(0, z - BAY.z));
  return smooth(1, 0.72, Math.abs(x - BAY.x) / (118 + Math.max(0, z - BAY.z) * 0.7)) * smooth(BAY.r + 52, BAY.r + 24, r);
}

export function heightAt(x: number, z: number): number {
  const wobble = fbm(x / 58, z / 58) * 16 + fbm(x / 19 + 3, z / 19) * 5;
  const main = inside(x, z, -10, -170, 330, 210), east = inside(x, z, 186, 34, 74, 96), west = inside(x, z, -206, 20, 84, 78);
  const land = Math.max(main, east, west) + wobble;
  // From the beach's edge: more is further up the sand, less further out.
  const beach = Math.hypot(x - BAY.x, Math.min(0, z - BAY.z)) - BAY.r - Math.max(0, z - BAY.z) * 0.8;
  const sand = sandAt(x, z);
  const useSlope = sand > 0 && (land > -8 || beach < 40);
  const rock = sand >= 1 && useSlope
    ? 0
    : land < 0
      ? Math.max(-24, land * 0.5)
      : smooth(0, 13, land) * 9 + smooth(5, 90, land) * 15 + (land > 6 ? fbm(x / 26, z / 26) * 4 * smooth(6, 40, land) : 0);
  const slope = !useSlope
    ? 0
    : beach < 0
      ? Math.max(-26, beach * (0.052 + 0.026 * smooth(-4, -40, beach)) + 2.3 * smooth(-38, -88, beach)) + (beach < -4 ? noise(x / 9, z / 9) * 0.07 * smooth(-4, -24, beach) : 0)
      : beach * 0.062 + smooth(20, 52, beach) * 3.5;
  const h = !useSlope ? rock : sand >= 1 ? slope : lerp(rock, slope, sand);
  // The sea bed far out: a gentle floor, so that it can be looked at and is not endless. (`-22 + fbm * 2 <= -20` always.)
  return h > -20 ? h : Math.max(-22 + fbm(x / 60, z / 60) * 2, h);
}

/** Bare rock, 0 … 1: the heads' edges. */
export function rockAt(x: number, z: number): number {
  const s = sandAt(x, z);
  if (s >= 1) return 0;
  const h = heightAt(x, z);
  return (1 - s) * smooth(9.5, 5, h + fbm(x / 11, z / 11) * 3);
}

export const LIGHTHOUSE: Placed = { x: 190, z: 62, yaw: 2.5 };
export const LENS_Y = 23.4;
export const JETTY = { x: -74, z0: 34, z1: 82, deck: 1.55 };
export const COTTAGES: readonly (Placed & { name: string })[] = [
  { name: 'cottage_a', x: -64, z: -58, yaw: 0.35 }, { name: 'cottage_c', x: -36, z: -72, yaw: 0.2 }, { name: 'cottage_b', x: -6, z: -75, yaw: 0 },
  { name: 'cottage_a', x: 24, z: -72, yaw: -0.2 }, { name: 'cottage_b', x: 53, z: -60, yaw: -0.4 }, { name: 'cottage_c', x: -92, z: -42, yaw: 0.6 },
  { name: 'cottage_b', x: 150, z: 8, yaw: -0.9 },
];
/** Stacks standing off the heads; `r` is roughly how wide they are at the water. */
export const STACKS: readonly (Placed & { name: string; r: number })[] = [
  { name: 'stack_a', x: 214, z: 152, yaw: 0.4, scale: 1.25, r: 8.5 }, { name: 'stack_b', x: 244, z: 118, yaw: 1.9, scale: 1, r: 9 },
  { name: 'stack_c', x: 176, z: 158, yaw: 0.7, scale: 1.1, r: 6 }, { name: 'stack_b', x: -262, z: 116, yaw: 2.6, scale: 1.3, r: 12 }, { name: 'stack_a', x: -226, z: 128, yaw: 4.1, scale: 0.9, r: 6.5 },
];
const STACK_BOUNDS = STACKS.map((s) => {
  const r = s.r * 0.85;
  const maxD = r + 8;
  return { x: s.x, z: s.z, r, maxD2: maxD * maxD };
});
export const BUOYS: readonly (Placed & { name: string })[] = [
  { name: 'buoy_port', x: -46, z: 238, yaw: 0.2 }, { name: 'buoy_starboard', x: 74, z: 246, yaw: 1.1 }, { name: 'buoy_port', x: 38, z: 392, yaw: 2 },
];
/** On the sand under the clear water: an old rowing boat and the rocks round it. */
export const WRECK: Placed = { x: 16, z: 84, yaw: 0.9 };

/** Depth for the sea's map of the coast: the stacks count as ground, so that foam gathers round them. */
export function depthAt(x: number, z: number): number {
  let d = -heightAt(x, z);
  for (let i = 0; i < STACK_BOUNDS.length; i++) {
    const s = STACK_BOUNDS[i];
    const dx = x - s.x, dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= s.maxD2) continue;
    const edge = Math.sqrt(d2) - s.r;
    if (edge < 8) d = Math.min(d, Math.max(-2.2, edge * 0.42));
  }
  return d;
}
/** 1 out at sea; the bay lies a little in the lee of its heads. */
export const shelterAt = (x: number, z: number): number => 1 - 0.62 * smooth(150, 70, Math.hypot(x - BAY.x, z - BAY.z + 20));
