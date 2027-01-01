import {
  createVehicleState,
  SEDAN,
  stepVehicle,
  speed,
  forwardSpeed,
  type VehicleControls,
} from '../../../src/physics/arcadeVehicle';
import type { GeneratedVehicle } from '../../../src/experimental/vehicles';

export function testTrack(car: GeneratedVehicle) {
  const body = createVehicleState(0, 0, 0);
  const { wheelbase: w, length: l } = car.measures;
  const mass = car.metadata.massKg / 1540,
    agility = Math.min(1.32, Math.sqrt(2.85 / w));
  const spec = {
    ...SEDAN,
    mass,
    accel: SEDAN.accel / Math.max(0.8, Math.sqrt(mass)),
    steerRate: SEDAN.steerRate * agility,
    steerResponse: SEDAN.steerResponse * agility,
    maxSpeed: Math.min(33, 42 / Math.sqrt(mass)),
  };
  let elapsed = 0,
    travel = 0,
    steering = 0;
  const radius = Math.hypot(l, car.measures.width) / 2;
  return {
    body,
    get travel() {
      return travel;
    },
    get steering() {
      return steering;
    },
    step(dt: number, input: VehicleControls) {
      elapsed += Math.min(dt, 0.12);
      const tick = 1 / 120;
      while (elapsed >= tick) {
        stepVehicle(body, input, spec, tick);
        travel += forwardSpeed(body) * tick;
        steering += (-input.steer * 0.32 - steering) * Math.min(1, spec.steerResponse * tick);
        for (const [p, v] of [
          ['x', 'vx'],
          ['z', 'vz'],
        ] as const) {
          if (Math.abs(body[p]) > 125 - radius) {
            body[p] = Math.sign(body[p]) * (125 - radius);
            body[v] *= -0.12;
          }
        }
        elapsed -= tick;
      }
      return Math.round(3.6 * speed(body));
    },
  };
}
