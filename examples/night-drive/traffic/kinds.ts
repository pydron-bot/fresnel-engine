/** Who is on the interstate at night, and how each of them drives. Order and measures as in `vehicles/trafficFleet.ts`. */
import type { HighwayKind } from '../../../src/ai/highway';
import type { VehicleModelId } from '../contract';

type Row = readonly [id: VehicleModelId, length: number, width: number, share: number, power: number, accel: number, top: number, heavy: boolean, mass: number];

const ROWS: readonly Row[] = [
  ['sedan', 4.82, 1.82, 16, 85, 1.5, 38, false, 1600],
  ['pickup', 5.75, 2.02, 12, 90, 1.4, 37, false, 2400],
  ['semi', 19.2, 2.55, 20, 8.2, 0.55, 29.5, true, 34000],
  ['motorcycle', 2.15, 0.78, 1, 180, 2.2, 39, false, 300],
  ['compact', 4.18, 1.74, 8, 70, 1.3, 35, false, 1300],
  ['coupe', 4.56, 1.86, 4, 130, 1.9, 40, false, 1550],
  ['crossover', 4.65, 1.86, 13, 80, 1.4, 36, false, 1750],
  ['suv', 5.18, 2.02, 9, 85, 1.4, 36, false, 2400],
  ['minivan', 5.15, 1.98, 5, 80, 1.3, 35, false, 2100],
  ['pickup_trailer', 11.4, 2.12, 3, 38, 0.8, 30, true, 5200],
  ['delivery_van', 5.95, 2.1, 3, 45, 1, 33, false, 3200],
  ['box_truck', 7.9, 2.4, 3, 19, 0.8, 30, true, 9000],
  ['coach', 13.7, 2.55, 1.5, 16, 0.75, 31, true, 18000],
  ['rv', 9.8, 2.48, 2, 32, 0.8, 30, true, 6500],
  ['day_cab', 6.45, 2.5, 1.5, 36, 1, 31, true, 8500],
  ['tanker', 18.8, 2.55, 4, 7.8, 0.5, 29, true, 36000],
  ['flatbed', 18.6, 2.55, 4, 8, 0.5, 29, true, 35000],
  // Never drives by: it watches from the median.
  ['police', 5.05, 1.94, 0, 140, 2, 40, false, 2000],
];

export const TRAFFIC_MODELS: readonly VehicleModelId[] = ROWS.map((r) => r[0]);
export const TRAFFIC_MASS: readonly number[] = ROWS.map((r) => r[8]);
export const TRAFFIC_KINDS: readonly HighwayKind[] = ROWS.map(([, length, width, share, power, accel, top, heavy]) => ({
  length, width, share, power, accel, top, heavy,
}));
