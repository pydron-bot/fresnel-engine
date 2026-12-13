/**
 * Fresnel Engine — twin-stick aiming helpers (`src/input/aim.ts`), ported from Original Curbside's
 * `core/aim.ts`. Aim vectors are screen-relative like movement (x = screen-right, y = screen-up) on a
 * camera that never rotates its yaw (screen-up is world −Z). `groundUnderCursor` is the mouse-aim ray
 * cast (Curbside `ui/mouseAim.ts`): the ground point under a cursor, where a thrown grenade lands.
 */
import { Vector3, type Camera } from 'three';
import { len2, wrapAngle } from '../physics/arcadeVehicle';
import { screenHeading } from './pointSteering';

/**
 * A deliberate aim (stick, mouse) snaps onto a target within this half-angle,
 * radians (~15°); firing without aiming keeps the wider assist around the
 * way the player faces.
 */
export const AIM_SNAP = 0.26;
/** Aim-stick deflection past which the aim stick fires (twin-stick). */
export const AIM_FIRE_AT = 0.55;
/** How fast a walker turns to face the aim, rad/s. */
export const AIM_TURN_RATE = 18;

/** Merged aim for this frame (`ActionInput.readAim`). */
export interface AimState {
  /** Unit-ish screen-relative direction; meaningless unless `active`. */
  x: number;
  y: number;
  /** The player is aiming: face this way, shoot this way. */
  active: boolean;
  /** Twin-stick fire: keep shooting (at the weapon's rate) while true. */
  fire: boolean;
  /** The aim stick was just let go with a throwable aimed: throw along this aim, once. */
  release: boolean;
}

/** World heading of a screen-relative aim vector. */
export function aimHeading(x: number, y: number): number {
  return screenHeading(x, y);
}

/** Turn `from` toward `to` by at most `maxStep` radians (shortest way round). */
export function approachAngle(from: number, to: number, maxStep: number): number {
  const diff = wrapAngle(to - from);
  if (Math.abs(diff) <= maxStep) return wrapAngle(to);
  return wrapAngle(from + Math.sign(diff) * maxStep);
}

/**
 * Screen-relative aim vector from the player at (px, pz) to a ground point
 * (wx, wz), normalised; (0, 0) when the point is on top of the player.
 * Writes into `out`.
 */
export function aimToward(px: number, pz: number, wx: number, wz: number, out: { x: number; y: number }): void {
  const dx = wx - px;
  const dy = -(wz - pz); // screen-up is world -Z
  const d = len2(dx, dy);
  if (d < 0.25) {
    out.x = out.y = 0;
    return;
  }
  out.x = dx / d;
  out.y = dy / d;
}

const ray = new Vector3();

/**
 * Ground point (plane y = `groundY`) under client pixel (cx, cy) of a `w`×`h` view, written into
 * `out`. Returns false when the ray never reaches the ground.
 */
export function groundUnderCursor(
  camera: Camera,
  cx: number,
  cy: number,
  w: number,
  h: number,
  out: { x: number; z: number },
  groundY = 0,
): boolean {
  if (w <= 0 || h <= 0) return false;
  ray.set((cx / w) * 2 - 1, -(cy / h) * 2 + 1, 0.5).unproject(camera).sub(camera.position);
  if (ray.y > -1e-6) return false;
  const t = (groundY - camera.position.y) / ray.y;
  out.x = camera.position.x + ray.x * t;
  out.z = camera.position.z + ray.z * t;
  return true;
}
