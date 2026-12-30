/** Who is on the interstate at night, and how each of them drives. Order and measures as in `vehicles/trafficFleet.ts`. */
import type { HighwayKind } from '../../../src/ai/highway';
import type { VehicleModelId } from '../contract';

type Row = readonly [id: VehicleModelId, length: number, width: number, share: number, power: number, accel: number, top: number, heavy: boolean, mass: number];

import { VEHICLE_PRESET_MAP } from '../../../src/experimental/vehicles';

const len = (id: VehicleModelId, fb: number): number => VEHICLE_PRESET_MAP.get(id)?.measures.length ?? fb;
const wid = (id: VehicleModelId, fb: number): number => VEHICLE_PRESET_MAP.get(id)?.measures.width ?? fb;

const ROWS: readonly Row[] = [
  ['sedan', len('sedan', 4.86), wid('sedan', 1.85), 16, 85, 1.5, 38, false, 1600],
  ['pickup', len('pickup', 5.75), wid('pickup', 2.02), 12, 90, 1.4, 37, false, 2400],
  ['semi', len('semi', 19.2), wid('semi', 2.56), 20, 8.2, 0.55, 29.5, true, 34000],
  ['motorcycle', len('motorcycle', 2.15), wid('motorcycle', 0.78), 1, 180, 2.2, 39, false, 300],
  ['compact', len('compact', 4.22), wid('compact', 1.79), 8, 70, 1.3, 35, false, 1300],
  ['coupe', len('coupe', 4.60), wid('coupe', 1.91), 4, 130, 1.9, 40, false, 1550],
  ['crossover', len('crossover', 4.58), wid('crossover', 1.86), 13, 80, 1.4, 36, false, 1750],
  ['suv', len('suv', 5.20), wid('suv', 2.02), 9, 85, 1.4, 36, false, 2400],
  ['minivan', len('minivan', 5.16), wid('minivan', 1.99), 5, 80, 1.3, 35, false, 2100],
  ['pickup_trailer', len('pickup_trailer', 11.4), wid('pickup_trailer', 2.12), 3, 38, 0.8, 30, true, 5200],
  ['delivery_van', len('delivery_van', 5.95), wid('delivery_van', 2.10), 3, 45, 1, 33, false, 3200],
  ['box_truck', len('box_truck', 7.90), wid('box_truck', 2.40), 3, 19, 0.8, 30, true, 9000],
  ['coach', len('coach', 13.7), wid('coach', 2.56), 1.5, 16, 0.75, 31, true, 18000],
  ['rv', len('rv', 9.80), wid('rv', 2.48), 2, 32, 0.8, 30, true, 6500],
  ['day_cab', len('day_cab', 6.45), wid('day_cab', 2.50), 1.5, 36, 1, 31, true, 8500],
  ['tanker', len('tanker', 18.8), wid('tanker', 2.56), 4, 7.8, 0.5, 29, true, 36000],
  ['flatbed', len('flatbed', 18.6), wid('flatbed', 2.56), 4, 8, 0.5, 29, true, 35000],
  // Never drives by: it watches from the median.
  ['police', len('police', 5.06), wid('police', 1.93), 0, 140, 2, 40, false, 2000],
];

export const TRAFFIC_MODELS: readonly VehicleModelId[] = ROWS.map((r) => r[0]);
export const TRAFFIC_MASS: readonly number[] = ROWS.map((r) => r[8]);
export const TRAFFIC_KINDS: readonly HighwayKind[] = ROWS.map(([, length, width, share, power, accel, top, heavy]) => ({
  length, width, share, power, accel, top, heavy,
}));
