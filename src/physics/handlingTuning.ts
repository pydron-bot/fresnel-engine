/**
 * Player handling multipliers (6.6.2): plain scales a game's settings put on a vehicle's handling, without touching
 * its spec tables. Neutral (every multiplier 1) hands back the very same spec object, so the default drives exactly
 * as before, bit for bit.
 */
import type { VehicleSpec } from './arcadeVehicle';

export interface HandlingTuning {
  /**
   * Tyre grip: scales the sideways grip (`grip`, a drift's `driftGrip`) and the cornering limit (`latAccel`). Below 1
   * the car slides more and runs wider; above 1 it sticks. The handbrake's own grip (`handbrakeGrip`) is left alone,
   * so a handbrake turn starts the same.
   */
  grip: number;
}

export const NEUTRAL_HANDLING: Readonly<HandlingTuning> = Object.freeze({ grip: 1 });

/** The sane range of `HandlingTuning.grip` (no setting makes a car undrivable). */
export const HANDLING_GRIP_RANGE: readonly [number, number] = [0.75, 1.3];

const tuned = new WeakMap<VehicleSpec, { grip: number; spec: VehicleSpec }>();

/** `spec` with `tuning` on it (cached per spec; `spec` itself when neutral). */
export function tuneSpec(spec: VehicleSpec, tuning: Readonly<HandlingTuning> | null | undefined): VehicleSpec {
  if (!tuning || tuning.grip === 1) return spec;
  const g = Math.min(HANDLING_GRIP_RANGE[1], Math.max(HANDLING_GRIP_RANGE[0], tuning.grip));
  const hit = tuned.get(spec);
  if (hit && hit.grip === g) return hit.spec;
  const out: VehicleSpec = { ...spec, grip: spec.grip * g, driftGrip: spec.driftGrip * g, latAccel: spec.latAccel * g };
  tuned.set(spec, { grip: g, spec: out });
  return out;
}
