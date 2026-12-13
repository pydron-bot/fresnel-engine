/**
 * Render-interpolation helpers for fixed-timestep actors.
 *
 * The `EngineLoop` steps simulation at a fixed rate and renders at the display rate with
 * `alpha ∈ [0, 1)` = fraction of a step accumulated since the last fixed step. Actors keep the pose
 * from the start (`prev`) and end (`curr`) of their latest fixed step and, once per render frame,
 * draw `lerp(prev, curr, alpha)`. This removes the judder caused by frames that run 0 or 2 steps.
 */
import * as THREE from 'three';

/** Shortest-arc interpolation between two angles (radians). */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Previous/current pose pair (position, orientation, yaw) captured at fixed-step boundaries. */
export class InterpolatedPose {
  readonly prevPosition = new THREE.Vector3();
  readonly currPosition = new THREE.Vector3();
  readonly prevQuaternion = new THREE.Quaternion();
  readonly currQuaternion = new THREE.Quaternion();
  prevYaw = 0;
  currYaw = 0;

  /** Shift the current pose into the previous slot (call at the start of a fixed step). */
  capturePrevious(): void {
    this.prevPosition.copy(this.currPosition);
    this.prevQuaternion.copy(this.currQuaternion);
    this.prevYaw = this.currYaw;
  }

  /** Record the pose at the end of a fixed step. */
  commit(position: THREE.Vector3, quaternion: THREE.Quaternion, yaw: number): void {
    this.currPosition.copy(position);
    this.currQuaternion.copy(quaternion);
    this.currYaw = yaw;
  }

  /** Make `prev` equal `curr` (no interpolation across a teleport). */
  snap(): void {
    this.prevPosition.copy(this.currPosition);
    this.prevQuaternion.copy(this.currQuaternion);
    this.prevYaw = this.currYaw;
  }

  /** Write the interpolated transform into `target` (position + quaternion). */
  apply(target: THREE.Object3D, alpha: number): void {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    target.position.lerpVectors(this.prevPosition, this.currPosition, a);
    target.quaternion.slerpQuaternions(this.prevQuaternion, this.currQuaternion, a);
  }

  positionAt(alpha: number, out: THREE.Vector3): THREE.Vector3 {
    return out.lerpVectors(this.prevPosition, this.currPosition, THREE.MathUtils.clamp(alpha, 0, 1));
  }

  yawAt(alpha: number): number {
    return lerpAngle(this.prevYaw, this.currYaw, THREE.MathUtils.clamp(alpha, 0, 1));
  }
}
