/** Port Sterling, Test Lake and the road between them, without a picture, so that a test drives the same one. */
import { RoadLine, type RoadPlace } from 'fresnel-engine/experimental';
import type { HighwayKind, HighwayRoad } from '../../../src/ai/highway';

export type TownId = 'sterling' | 'testlake';
export interface Town extends RoadPlace { readonly id: TownId; readonly name: string }

/** Test Lake is 5.4 km east of Port Sterling here, and 14 m higher. Its own zero is its middle, as in its map file. */
export const TOWNS: readonly Town[] = [
  { id: 'sterling', name: 'Port Sterling', x: 0, y: 0, z: 0, reach: 480 },
  { id: 'testlake', name: 'Test Lake', x: 5400, y: 14, z: 1700, reach: 330 },
];
const LAKE = TOWNS[1];
/** Where the towns' own streets end and the road begins, in the road's numbers. */
export const MOUTHS = [{ x: 308, z: -95 }, { x: LAKE.x - 158, z: LAKE.z }] as const;
export const WIDTH = 18, LANE = 3.5, MEDIAN = 2;

/** From the first crossing in Port Sterling to the last in Test Lake: one line, straight in both towns. */
export const line = new RoadLine([
  { x: 560, z: -95 }, { x: 1250, z: -40, y: 5 }, { x: 2250, z: 480, y: 20 }, { x: 3250, z: 560, y: 33 }, { x: 4150, z: 1450, y: 17 }, { x: LAKE.x - 420, z: LAKE.z, y: LAKE.y },
], { from: [1, 0], to: [1, 0], before: 700, after: 570 });
export const FROM = line.along(MOUTHS[0].x, MOUTHS[0].z), TO = line.along(MOUTHS[1].x, MOUTHS[1].z, line.length);

/** Half the road's width: the towns' streets are narrower. */
export const half = (s: number): number => WIDTH / 2 - 2 * (1 - smooth(FROM + 40, FROM + 130, s) * smooth(TO - 40, TO - 130, s));

/** Smooth hills out of three sines, m: the same for the ground, the trees and the bridges. */
const hills = (x: number, z: number): number => 9 * Math.sin(x * 0.0021 + 0.4) * Math.cos(z * 0.0026) + 5 * Math.sin(x * 0.0053 + z * 0.0041) + 1.6 * Math.sin(x * 0.017 - z * 0.013);
const smooth = (a: number, b: number, v: number): number => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The land by itself: under water round Port Sterling, then hills, and level round Test Lake. */
export function land(x: number, z: number): number {
  const up = smooth(1080, 1650, x + 60 * Math.sin(z * 0.011)), far = Math.hypot(x - LAKE.x, z - LAKE.z), lake = smooth(1500, 700, far);
  return (-7 + up * (21 + hills(x, z))) * (1 - lake) + (LAKE.y - 0.25) * lake;
}
/** With the road's dams and cuttings: `side` m from its middle, the road at `road` m there. */
export function ground(x: number, z: number, side: number, road: number): number {
  const own = land(x, z), below = road - own, near = 1 - smooth(WIDTH / 2 + 2, WIDTH / 2 + 8 + Math.abs(below) * 2.5, Math.abs(side));
  // More than a few meters over the land it stands on a bridge.
  return own + (below - 0.3) * near * (1 - smooth(4, 6.5, below));
}

export const KINDS = ['sedan', 'pickup', 'crossover', 'suv', 'compact', 'box_truck', 'semi', 'coach'] as const;
const SHARES: readonly HighwayKind[] = [
  [4.82, 1.82, 20, 85, 1.5, 38, false], [5.75, 2.02, 14, 90, 1.4, 37, false], [4.65, 1.86, 16, 80, 1.4, 36, false], [5.18, 2.02, 10, 85, 1.4, 36, false], [4.18, 1.74, 12, 70, 1.3, 35, false], [7.9, 2.4, 5, 19, 0.8, 30, true], [19.2, 2.55, 6, 8.2, 0.55, 29.5, true], [13.7, 2.55, 2, 16, 0.75, 31, true],
].map(([length, width, share, power, accel, top, heavy]) => ({ length, width, share, power, accel, top, heavy }) as HighwayKind);
export { SHARES };

/** The part with traffic of its own: from each town's last crossing. */
export const TRAFFIC = [FROM, TO] as const;
/** One side of the road, unrolled the way it is driven: 1 to Test Lake, -1 to Port Sterling. */
export function carriageway(way: 1 | -1, thick = 9): HighwayRoad {
  const length = TRAFFIC[1] - TRAFFIC[0], at = (x: number): number => (way > 0 ? TRAFFIC[0] + x : TRAFFIC[1] - x), n = Math.ceil(length / 20) + 1, climb = new Float32Array(n), p = { x: 0, y: 0, z: 0, dx: 1, dz: 0, climb: 0, lean: 0, bend: 0 };
  for (let i = 0; i < n; i++) climb[i] = Math.atan(line.at(at(i * 20), 0, p).climb * way);
  return {
    length, laneWidth: LANE, ramps: [], open: true, lanes: () => 2, width: () => 2, laneEnd: () => Infinity, slow: () => Infinity, density: () => thick,
    grade: (x) => climb[Math.max(0, Math.min(n - 1, Math.round(x / 20)))],
    limit: (x) => limit(at(x)),
  };
}
/** Slowly out of town, and slower again into the next, m/s. */
export const limit = (s: number): number => 13 + 14 * smooth(FROM, FROM + 300, s) * smooth(TO, TO - 300, s);
