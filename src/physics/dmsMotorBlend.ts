/**
 * Joint hand-over blending for the DMS supervisor (`src/physics/dmsMotorBlend.ts`).
 *
 * Behaviors write motor targets directly and the highest-priority writer of a joint wins, so whenever a
 * different behavior takes a joint over (a shot reaction starts, a grab lets go, balance resumes after a
 * get-up) the joint's target used to jump in one frame. This tracks, per joint, which behavior actually
 * wrote it this frame (by comparing the motor before and after each behavior steps), and when that owner
 * changes it eases the joint from the target it last had to the new owner's over a short blend time.
 *
 * Targets can be in different frames (parent-relative, child world-space, or parent world-space for
 * SIMBICON's stance hip), so the starting pose is stored parent-relative and converted, every frame, into
 * whatever frame the new owner writes, using the bodies' current orientations.
 */
import * as THREE from 'three';
import type { ArticulatedHumanoid } from './articulatedBody';

/** Values per motor in the before-step snapshot: quaternion, strength, damping, two frame flags. */
const SNAP = 8;
/** No behavior has written this joint since the last reset. */
export const NO_OWNER = -1;
/** The joint holds the pose it was handed over in ({@link DmsMotorBlender.hold}). */
export const HELD = -2;

export class DmsMotorBlender {
  /** Owner of each joint this frame (sticky: kept until another writer changes the joint). */
  private readonly owner: Int16Array;
  private readonly prevOwner: Int16Array;
  private readonly left: Float32Array;
  private readonly duration: Float32Array;
  /** Blend start pose per joint, parent-relative. */
  private readonly fromQuat: THREE.Quaternion[];
  private readonly fromStrength: Float32Array;
  private readonly fromDamping: Float32Array;
  /** What each motor was last given (after blending), and in which frame. */
  private readonly lastQuat: THREE.Quaternion[];
  private readonly lastWorld: Uint8Array;
  private readonly lastParentWorld: Uint8Array;
  private readonly lastStrength: Float32Array;
  private readonly lastDamping: Float32Array;
  private hasLast = false;
  private readonly before: Float64Array;
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();

  constructor(private readonly rig: ArticulatedHumanoid) {
    const n = rig.motors.length;
    this.owner = new Int16Array(n).fill(NO_OWNER);
    this.prevOwner = new Int16Array(n).fill(NO_OWNER);
    this.left = new Float32Array(n);
    this.duration = new Float32Array(n);
    this.fromQuat = Array.from({ length: n }, () => new THREE.Quaternion());
    this.fromStrength = new Float32Array(n);
    this.fromDamping = new Float32Array(n);
    this.lastQuat = Array.from({ length: n }, () => new THREE.Quaternion());
    this.lastWorld = new Uint8Array(n);
    this.lastParentWorld = new Uint8Array(n);
    this.lastStrength = new Float32Array(n);
    this.lastDamping = new Float32Array(n);
    this.before = new Float64Array(n * SNAP);
  }

  /** Forget owners and blends (a reset or teleport must not blend from the old pose). */
  reset(): void {
    this.owner.fill(NO_OWNER);
    this.prevOwner.fill(NO_OWNER);
    this.left.fill(0);
    this.hasLast = false;
  }

  /** Every motor holds what it holds now until a behavior writes it, and then eases over instead of jumping. */
  hold(): void {
    this.owner.fill(HELD);
    this.prevOwner.fill(HELD);
    this.left.fill(0);
    this.rig.motors.forEach((m, i) => {
      this.lastQuat[i].copy(m.targetQuat);
      this.lastWorld[i] = m.worldSpace ? 1 : 0;
      this.lastParentWorld[i] = m.driveParentWorld ? 1 : 0;
      this.lastStrength[i] = m.strength;
      this.lastDamping[i] = m.damping;
    });
    this.hasLast = true;
  }

  /** Joints currently blending. */
  activeCount(): number {
    let n = 0;
    for (let i = 0; i < this.left.length; i++) if (this.left[i] > 0) n++;
    return n;
  }

  /** Owner of joint `i` this frame (an id the caller chose, or {@link NO_OWNER}). */
  ownerOf(i: number): number {
    return this.owner[i];
  }

  /** Snapshot every motor, before a writer runs. */
  capture(): void {
    const m = this.rig.motors;
    const s = this.before;
    for (let i = 0; i < m.length; i++) {
      const q = m[i].targetQuat;
      const o = i * SNAP;
      s[o] = q.x;
      s[o + 1] = q.y;
      s[o + 2] = q.z;
      s[o + 3] = q.w;
      s[o + 4] = m[i].strength;
      s[o + 5] = m[i].damping;
      s[o + 6] = m[i].worldSpace ? 1 : 0;
      s[o + 7] = m[i].driveParentWorld ? 1 : 0;
    }
  }

  /** After a writer ran: every motor it changed since {@link capture} is now owned by `id`. */
  claimChanged(id: number): void {
    const m = this.rig.motors;
    const s = this.before;
    for (let i = 0; i < m.length; i++) {
      const q = m[i].targetQuat;
      const o = i * SNAP;
      if (
        s[o] !== q.x || s[o + 1] !== q.y || s[o + 2] !== q.z || s[o + 3] !== q.w ||
        s[o + 4] !== m[i].strength || s[o + 5] !== m[i].damping ||
        s[o + 6] !== (m[i].worldSpace ? 1 : 0) || s[o + 7] !== (m[i].driveParentWorld ? 1 : 0)
      ) {
        this.owner[i] = id;
      }
    }
  }

  /**
   * Start blends for joints whose owner changed this frame, ease every blending joint toward what its owner
   * wrote, and remember the result. `blendTime(from, to)` gives the seconds for a hand-over between owner ids
   * (`from` may be {@link NO_OWNER}); `<= 0` snaps.
   */
  apply(dt: number, blendTime: (from: number, to: number) => number): void {
    const rig = this.rig;
    const m = rig.motors;
    for (let i = 0; i < m.length; i++) {
      const from = this.prevOwner[i];
      const to = this.owner[i];
      if (to !== from && this.hasLast && from !== NO_OWNER) {
        const t = blendTime(from, to);
        if (t > 0) {
          this.toLocal(i, this.fromQuat[i]);
          this.fromStrength[i] = this.lastStrength[i];
          this.fromDamping[i] = this.lastDamping[i];
          this.left[i] = t;
          this.duration[i] = t;
        } else {
          this.left[i] = 0;
        }
      }
      this.prevOwner[i] = to;

      const motor = m[i];
      if (this.left[i] > 0) {
        this.left[i] = Math.max(0, this.left[i] - dt);
        const x = 1 - this.left[i] / this.duration[i];
        const w = x * x * (3 - 2 * x);
        const start = this.inFrame(i, this.fromQuat[i], motor.worldSpace, motor.driveParentWorld, this.q1);
        motor.targetQuat.copy(start.slerp(motor.targetQuat, w)).normalize();
        motor.strength = THREE.MathUtils.lerp(this.fromStrength[i], motor.strength, w);
        motor.damping = THREE.MathUtils.lerp(this.fromDamping[i], motor.damping, w);
      }

      this.lastQuat[i].copy(motor.targetQuat);
      this.lastWorld[i] = motor.worldSpace ? 1 : 0;
      this.lastParentWorld[i] = motor.driveParentWorld ? 1 : 0;
      this.lastStrength[i] = motor.strength;
      this.lastDamping[i] = motor.damping;
    }
    this.hasLast = true;
  }

  /** Joint `i`'s last target, converted to parent-relative with the current body orientations. */
  private toLocal(i: number, out: THREE.Quaternion): THREE.Quaternion {
    const j = this.rig.joints[i];
    const parent = this.rig.bodies[j.parent].quat;
    const child = this.rig.bodies[j.child].quat;
    out.copy(this.lastQuat[i]);
    if (!this.lastWorld[i]) return out;
    const invParent = this.q2.copy(parent).invert();
    if (this.lastParentWorld[i]) {
      // Target is the parent's world orientation; the child keeps its current offset from the parent:
      // local = parent⁻¹ · target · (parent⁻¹ · child).
      out.premultiply(invParent).multiply(invParent).multiply(child);
      return out.normalize();
    }
    // Target is the child's world orientation: local = parent⁻¹ · target.
    return out.premultiply(invParent).normalize();
  }

  /** A parent-relative target expressed in the frame given by `worldSpace` / `driveParentWorld`. */
  private inFrame(i: number, local: THREE.Quaternion, worldSpace: boolean, parentWorld: boolean, out: THREE.Quaternion): THREE.Quaternion {
    out.copy(local);
    if (!worldSpace) return out;
    const j = this.rig.joints[i];
    const parent = this.rig.bodies[j.parent].quat;
    // Child world orientation = parent · local.
    out.premultiply(parent);
    if (!parentWorld) return out;
    // Parent world orientation that puts the child there with its current offset: childWorld · (parent⁻¹ · child)⁻¹.
    const rel = this.q2.copy(parent).invert().multiply(this.rig.bodies[j.child].quat).invert();
    return out.multiply(rel);
  }
}
