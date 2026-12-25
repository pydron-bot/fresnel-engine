/** Rescue Seven's deck as the people on her know it, in boat space: seats, the way in, the grab line. No graphics. */
import * as THREE from 'three';

/** Where people sit, and which way they face. */
export const SEATS: readonly { x: number; y: number; z: number; yaw: number }[] = [
  { x: 0.86, y: 0.955, z: -1.5, yaw: -Math.PI / 2 }, { x: -0.86, y: 0.955, z: -1.5, yaw: Math.PI / 2 },
  { x: 0.86, y: 0.955, z: -2.22, yaw: -Math.PI / 2 }, { x: -0.86, y: 0.955, z: -2.22, yaw: Math.PI / 2 },
];
export const DECK = 0.45;
/** Half a bench's depth: how far its front edge is from the middle of it. */
export const BENCH = 0.21;
/** The inflated side: the middle of the tube out from the keel, its top over the deck, its radius. */
export const TUBE = { x: 1.42, y: 0.53, top: 0.37, radius: 0.28 };
/** The way in over the tube on either side, between the wheelhouse and the benches. */
export const GATE = -0.84;
/** The rail on the corner of the wheelhouse, at the height of a hand. */
export const HANDRAIL = { x: 0.9, y: 1.4, z: -0.63 };
/** Where people hang on in the water: at the way in, then further forward. */
export const STATIONS = [GATE, 0.2, 1.6];

/** Black bands the grab line hangs from, along the tube, and how long each loop is. */
const LOOPS: readonly [number, number][] = [[-3.57, 1.3], [-2.17, 1.3], [-0.57, 1.3], [0.93, 1.3], [2.23, 1]];
/** The grab line at `z` along the +x side: how far out and how high. */
export function lineAt(z: number, out: THREE.Vector2): THREE.Vector2 {
  let a = 0.55;
  for (const [from, length] of LOOPS) if (z >= from && z <= from + length) a = 0.55 - 1.05 * Math.sin((Math.PI * (z - from)) / length);
  const r = TUBE.radius + 0.02;
  return out.set(TUBE.x + Math.cos(a) * r, TUBE.y + Math.sin(a) * r);
}
