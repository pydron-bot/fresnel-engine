import { FLAT_LAT, type VehicleSpec } from '../../src/kits/vehicles/index';
import { VEHICLE_SPECS, isBike } from './vehicles';
import type { VehicleArchetype } from './economy';

export const DRIVE_MODES = [
  { value: 'arcade', label: 'Arcade' },
  { value: 'balanced', label: 'Balanced' },
  { value: 'simulation', label: 'Simulation' },
  { value: 'classic', label: 'Classic' },
] as const;
export type DriveMode = (typeof DRIVE_MODES)[number]['value'];
export function driveMode(value: unknown): DriveMode {
  return DRIVE_MODES.find((m) => m.value === value)?.value ?? 'balanced';
}

export function stickStyle(mode: DriveMode, horizontal: boolean) {
  return horizontal ? 'horizontal' : mode === 'classic' ? 'floating' : 'anchored';
}

// Multipliers preserve the differences between vehicle classes and the rear axles of long bodies.
const profiles = {
  arcade: {
    grip: 1.16,
    corner: 1.14,
    response: 1.32,
    brake: 1.14,
    power: 1.06,
    recover: 1.42,
    assist: 0.54,
    follow: 5.6,
  },
  balanced: { grip: 1.04, corner: 1, response: 1.12, brake: 1, power: 1, recover: 1.14, assist: 0.32, follow: 4.8 },
  simulation: {
    grip: 0.92,
    corner: 0.72,
    response: 0.93,
    brake: 0.76,
    power: 0.88,
    recover: 0.88,
    assist: 0,
    follow: 4.1,
  },
};

export function chassisFor(arch: VehicleArchetype, mode: DriveMode): VehicleSpec {
  const base = VEHICLE_SPECS[arch];
  if (mode === 'classic') return base;
  const p = profiles[mode];
  const bike = isBike(arch);
  // The low-speed radius is fullSpeed / steerRate. Avoid swinging a car around its centre in a parking turn.
  const radius = bike ? 1.65 : 3.7 + Math.max(0, base.mass - 1) * 1.25;
  const steerRate = base.steerRate * (mode === 'arcade' ? 1.04 : mode === 'simulation' ? 0.91 : 1);
  return {
    ...base,
    pivot: base.pivot ?? (bike ? 0.55 : 1.12),
    steerRate,
    steerFullSpeed: Math.max(base.steerFullSpeed, radius * steerRate),
    steerResponse: base.steerResponse * p.response,
    accel: base.accel * p.power,
    brakeDecel: base.brakeDecel * p.brake,
    latAccel: base.latAccel * p.corner,
    grip: base.grip * p.grip,
    driftGrip: base.driftGrip * Math.sqrt(p.grip),
    driftRecover: base.driftRecover * p.recover,
    handbrakeYawBoost: base.handbrakeYawBoost * (mode === 'simulation' ? 0.94 : 1.06),
  };
}

/** Allocate the stick to the corner the tyres can actually hold. The rim still scrubs a little speed. */
export function roadSteer(
  spec: VehicleSpec,
  mode: DriveMode,
  input: number,
  speed: number,
  lateral: number,
  grip: number,
  flat: number,
  slide: number,
  hand: boolean,
  frontLoad: number,
): number {
  if (mode === 'classic') return input;
  const v = Math.abs(speed);
  const fullYaw =
    (spec.steerRate * Math.min(1, v / spec.steerFullSpeed)) /
    (1 + Math.max(0, v - spec.steerFullSpeed) / spec.steerFalloffSpeed);
  const available = spec.latAccel * grip * (1 - FLAT_LAT * flat);
  const limit = Math.min(1, available / Math.max(0.01, fullYaw * v));
  // Unwind the speed limit progressively as the rear breaks free. Keep full authority to catch a slide.
  const loose = hand ? 1 : slide;
  const weight = Math.max(0.85, Math.min(1.1, 1 + (frontLoad - 0.5) * 0.36));
  const lock = limit + (1 - limit) * (0.07 + loose * 0.93);
  const request = input * lock * (1 + (weight - 1) * (1 - loose));
  // Slip toward the driver's left needs left lock. Fade the correction continuously through centre,
  // handing control back as the driver turns the wheel or the car slows to a stop.
  const assist = profiles[mode].assist * slide * Math.min(1, Math.max(0, (speed - 3) / 3));
  const slip = Math.max(-1, Math.min(1, (lateral / Math.max(3, speed)) * 2));
  const help = hand ? 0 : assist * slip * (1 - Math.abs(input));
  return Math.max(-1, Math.min(1, request - help));
}

export function chaseRate(mode: DriveMode) {
  return mode === 'classic' ? 2.8 : profiles[mode].follow;
}

/** Predict a small fraction of a corner. Blend toward travel direction while sliding. */
export function cornerLead(mode: DriveMode, speed: number, yawRate: number, lateral: number, slide: number): number {
  if (mode === 'classic' || speed < 2) return 0;
  const angle = yawRate * 0.115 * (1 - slide) + Math.atan2(lateral, speed) * slide * 0.45;
  return Math.min(1, (speed - 2) / 6) * Math.max(-0.16, Math.min(0.16, angle));
}

/** Discrete events only. A sustained slide and a wheel hovering over a road edge should not buzz continuously. */
export class RoadFeedback {
  private onRoad?: boolean;
  private slipping = false;
  private cooldown = 0;
  reset() {
    this.onRoad = undefined;
    this.slipping = false;
    this.cooldown = 0;
  }
  step(dt: number, speed: number, lateral: number, road?: boolean) {
    this.cooldown -= dt;
    const edge = road !== undefined && this.onRoad !== undefined && road !== this.onRoad;
    this.onRoad = road;
    const slip = Math.abs(lateral) / Math.max(5, Math.abs(speed));
    const start = !this.slipping && slip > 0.22;
    this.slipping = start || (this.slipping && slip > 0.12);
    if (this.cooldown > 0 || Math.abs(speed) < 4 || (!edge && !start)) return 0;
    this.cooldown = 0.35;
    return edge ? 0.24 : 0.16;
  }
}
