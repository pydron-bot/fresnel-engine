/**
 * The four vehicles one can drive. No real model: each is a middling example of its kind, with the figures such a
 * vehicle has on paper. `tests/nightDriving.test.ts` drives each and holds it to them.
 */
import type { RoadVehicleSpec } from '../../../src/physics/roadVehicle';
import type { DrivableModelId } from '../contract';

const gears = (final: number, ...ratios: number[]): number[] => ratios.map((r) => r * final);

/** Family sedan: 2.5 liters, about 190 hp, front wheels driven, eight gears. */
export const SEDAN: RoadVehicleSpec = {
  mass: 1560, inertia: 2700, front: 1.17, rear: 1.61, massHeight: 0.54,
  cornerFront: 12, cornerRear: 17.5, grip: 0.98, wheelRadius: 0.335, lock: 0.62, drive: 'front',
  torque: [800, 150, 1500, 195, 2500, 228, 4000, 247, 5000, 243, 5800, 230, 6400, 205, 6800, 170],
  idle: 700, redline: 6600, engineInertia: 0.16, engineBrake: 55,
  gears: gears(2.8, 5.25, 3.03, 1.95, 1.46, 1.22, 1, 0.81, 0.67), reverse: 4 * 2.8,
  shiftTime: 0.18, converter: 0.8, driveline: 0.9,
  air: 0.38, rolling: 0.011, brakes: 1.05, brakeLag: 0.12, topSpeed: 58, roll: 0.07, pitch: 0.035,
};

/** Full-size pickup: V8, about 420 hp, all wheels driven, ten gears. */
export const PICKUP: RoadVehicleSpec = {
  mass: 2420, inertia: 6200, front: 1.62, rear: 2.06, massHeight: 0.74,
  cornerFront: 10, cornerRear: 15, grip: 0.88, wheelRadius: 0.42, lock: 0.6, drive: 'all',
  torque: [700, 370, 1500, 480, 2500, 550, 4000, 590, 5000, 570, 5700, 525, 6200, 440],
  idle: 600, redline: 6000, engineInertia: 0.28, engineBrake: 95,
  gears: gears(3.55, 4.7, 2.99, 2.15, 1.77, 1.52, 1.28, 1, 0.85, 0.69, 0.64), reverse: 4.9 * 3.55,
  shiftTime: 0.2, converter: 0.8, driveline: 0.87,
  air: 0.72, rolling: 0.012, brakes: 0.95, brakeLag: 0.14, topSpeed: 47.5, roll: 0.085, pitch: 0.045,
};

/** Sleeper tractor with a loaded 53-foot trailer: 36 tonnes (80,000 lb), about 450 hp, twelve gears, governed at 70 mph. */
export const SEMI: RoadVehicleSpec = {
  mass: 8700, inertia: 36000, front: 2.5, rear: 3.4, massHeight: 1.05,
  cornerFront: 6.2, cornerRear: 7.4, grip: 0.72, wheelRadius: 0.51, lock: 0.7, drive: 'rear',
  torque: [600, 1500, 900, 2250, 1050, 2370, 1400, 2370, 1600, 2050, 1800, 1700, 2000, 1000, 2100, 300],
  idle: 650, redline: 1950, engineInertia: 3.4, engineBrake: 1500,
  gears: gears(2.64, 14.9, 11.7, 9, 7, 5.5, 4.4, 3.4, 2.65, 2.05, 1.6, 1.26, 1), reverse: 13.2 * 2.64,
  shiftTime: 0.45, converter: 0, driveline: 0.9,
  air: 3.5, rolling: 0.0058, brakes: 0.6, brakeLag: 0.4, topSpeed: 31.5, roll: 0.06, pitch: 0.02,
  trailer: { mass: 27600, inertia: 470000, hitch: 3.3, toMass: 6.3, toAxle: 12.2, corner: 7, maxAngle: 1.4 },
};

/** Sport tourer with its rider: about 100 hp, six gears. */
export const MOTORCYCLE: RoadVehicleSpec = {
  mass: 305, inertia: 45, front: 0.8, rear: 0.68, massHeight: 0.6,
  cornerFront: 14, cornerRear: 14, grip: 1, wheelRadius: 0.31, lock: 0.55, drive: 'rear',
  torque: [1000, 55, 3000, 82, 5000, 94, 7000, 99, 8500, 90, 9500, 74, 10200, 50],
  idle: 1200, redline: 9800, engineInertia: 0.012, engineBrake: 18,
  gears: gears(4.7, 2.85, 1.95, 1.55, 1.28, 1.1, 0.96), reverse: 13,
  shiftTime: 0.14, converter: 0, driveline: 0.92,
  air: 0.3, rolling: 0.014, brakes: 1.05, brakeLag: 0.12, topSpeed: 62, roll: 0, pitch: 0.05, lean: 0.8,
};

export const DRIVABLE: Record<DrivableModelId, RoadVehicleSpec> = {
  sedan: SEDAN, pickup: PICKUP, semi: SEMI, motorcycle: MOTORCYCLE,
};

/** Outside measures that matter for touching things, m: nose and tail from the middle of mass, half the width, track. */
export const BODY: Record<DrivableModelId, { nose: number; tail: number; half: number; track: number }> = {
  sedan: { nose: 2.1, tail: 2.7, half: 0.92, track: 1.6 },
  pickup: { nose: 2.6, tail: 3.3, half: 1.02, track: 1.75 },
  semi: { nose: 3.6, tail: 18.5, half: 1.3, track: 2.1 },
  motorcycle: { nose: 1.1, tail: 1.1, half: 0.42, track: 0 },
};
