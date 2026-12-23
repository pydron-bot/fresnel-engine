/**
 * Curbside's handling settings (6.6.2): the model behind Settings → Handling, kept apart from any panel's DOM so the
 * sliders can move into the ported Options screen as they are. Each maps onto a generic engine tuning:
 *  - steering speed / return to centre / steering at speed / stick response → `SteerShaping` (`src/input/steerShaping.ts`);
 *  - tyre grip → `HandlingTuning` (`src/physics/handlingTuning.ts`);
 *  - camera follow → `GameCameraRig.chaseFollowStiffness` and the overhead rig's `followRate`.
 *
 * The defaults are where the 6.6.2 steering investigation landed: the original's car and camera (grip, camera follow
 * at 100%), with the keys ramping the wheel in over 0.22 s and back over 0.1 s, eased off to 65% of full lock by
 * 30 m/s, and a 1.5 stick curve (Original Curbside hands keys and sticks to the car as they are; that's every slider at
 * its "original" end).
 */
import { RAW_STEER, type SteerShaping } from '../../src/index';
import { type HandlingTuning } from '../../src/kits/vehicles/index';

export interface HandlingSettings {
  /** Seconds for a held steering key to turn the wheel fully (0: at once, the original). */
  steerSpeed: number;
  /** Seconds for the wheel to come back to the centre when the key is let go (0: at once, the original). */
  centreSpeed: number;
  /** Share of full lock the keys give at 30 m/s (1: all of it, the original). */
  steerAtSpeed: number;
  /** Tyre grip multiplier (1: the original's). */
  grip: number;
  /** Camera follow multiplier (1: the rigs' own). */
  cameraFollow: number;
  /** Gamepad stick response exponent (1: linear, the original). */
  stickCurve: number;
}

export const HANDLING_DEFAULTS: Readonly<HandlingSettings> = Object.freeze({
  steerSpeed: 0.22,
  centreSpeed: 0.1,
  steerAtSpeed: 0.65,
  grip: 1,
  cameraFollow: 1,
  stickCurve: 1.5,
});

/** Every slider at its original end: the 1:1 car, keys and sticks. */
export const HANDLING_ORIGINAL: Readonly<HandlingSettings> = Object.freeze({
  steerSpeed: 0,
  centreSpeed: 0,
  steerAtSpeed: 1,
  grip: 1,
  cameraFollow: 1,
  stickCurve: 1,
});

export interface HandlingSlider {
  key: keyof HandlingSettings;
  label: string;
  /** One short line under the label. */
  sub: string;
  min: number;
  max: number;
  step: number;
  /** The value as shown. */
  format: (v: number) => string;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const secs = (v: number) => (v <= 0 ? 'instant' : `${v.toFixed(2)} s`);

/** The Handling group's sliders, in order (ranges kept sane: none makes the car undrivable). */
export const HANDLING_SLIDERS: readonly HandlingSlider[] = [
  { key: 'steerSpeed', label: 'Steering Speed', sub: 'How long A/D (←/→) take to turn the wheel fully. Instant is the original.', min: 0, max: 0.45, step: 0.01, format: secs },
  { key: 'centreSpeed', label: 'Return to Centre', sub: 'How long the wheel takes to straighten when you let go. Instant is the original.', min: 0, max: 0.3, step: 0.01, format: secs },
  { key: 'steerAtSpeed', label: 'Steering at Speed', sub: 'Key limit at 30 m/s in Classic. Other profiles apply a quarter of this reduction on top of tyre limits.', min: 0.4, max: 1, step: 0.05, format: pct },
  { key: 'grip', label: 'Tyre Grip', sub: 'Lower slides and drifts more, higher sticks. 100% is the original.', min: 0.8, max: 1.25, step: 0.05, format: pct },
  { key: 'cameraFollow', label: 'Camera Follow', sub: 'How tightly the camera follows the car’s turns. 100% is the original.', min: 0.5, max: 1.6, step: 0.05, format: pct },
  { key: 'stickCurve', label: 'Stick Response', sub: 'Gamepad steering: 1.0 is linear (the original), higher is finer round the centre.', min: 1, max: 2.5, step: 0.1, format: (v) => v.toFixed(1) },
];

const RANGE: Record<keyof HandlingSettings, readonly [number, number]> = Object.fromEntries(HANDLING_SLIDERS.map((s) => [s.key, [s.min, s.max]])) as unknown as Record<
  keyof HandlingSettings,
  readonly [number, number]
>;

/** Saved (or missing, or out-of-range) values made safe: each clamped to its slider, the default where absent. */
export function sanitizeHandling(raw: Partial<HandlingSettings> | null | undefined): HandlingSettings {
  const out = { ...HANDLING_DEFAULTS };
  for (const key of Object.keys(RANGE) as (keyof HandlingSettings)[]) {
    const v = raw?.[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(RANGE[key][1], Math.max(RANGE[key][0], v));
  }
  return out;
}

/** The keys' speed falloff for a share of full lock at 30 m/s (`SteerShaping.keySpeedFalloff`; 0: none). */
function falloffFor(share: number, fullLockSpeed: number): number {
  if (share >= 0.999) return 0;
  return ((30 - fullLockSpeed) * share) / (1 - share);
}

/** The settings as the input layer's shaping (written into `out`, which the input reads live). */
export function handlingShaping(h: Readonly<HandlingSettings>, out: SteerShaping = { ...RAW_STEER }): SteerShaping {
  out.keyRampSeconds = h.steerSpeed;
  out.keyReturnSeconds = h.centreSpeed;
  out.keyFullLockSpeed = RAW_STEER.keyFullLockSpeed;
  out.keySpeedFalloff = falloffFor(h.steerAtSpeed, out.keyFullLockSpeed);
  out.padCurve = h.stickCurve;
  return out;
}

/** The settings as the vehicle's handling tuning (written into `out`). */
export function handlingTuning(h: Readonly<HandlingSettings>, out: HandlingTuning = { grip: 1 }): HandlingTuning {
  out.grip = h.grip;
  return out;
}

/** Modern steering already limits yaw at speed, so only apply a fraction of the keyboard reduction. */
export function drivingShaping(h: Readonly<HandlingSettings>, mode: import('./driving').DriveMode): SteerShaping {
  return handlingShaping(mode === 'classic' ? h : { ...h, steerAtSpeed: 1 - (1 - h.steerAtSpeed) * 0.25 });
}
