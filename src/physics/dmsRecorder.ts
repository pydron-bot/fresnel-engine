/**
 * DMS history recorder (`src/physics/dmsRecorder.ts`): one sample per fixed supervisor step into preallocated
 * ring buffers, for timeline graphs, batch metrics and exports. Recording allocates nothing.
 *
 * Per step: which behaviors are active, balance state, capture-point offset, pelvis height, COM speed, torso
 * uprightness, joints blending, grab pin forces, and per joint the error between where the motor is driving
 * the joint and where it is (rad) and how much of its torque cap it needed (`motorLoad`, ≥ 1 = saturated).
 */
import * as THREE from 'three';
import { ARTICULATED_BODY, type ArticulatedHumanoid } from './articulatedBody';
import type { BalanceState } from './balanceController';
import type { DmsBehaviorName } from './dmsCore';
import type { DmsSupervisor } from './dmsSupervisor';

/** Scalar series recorded every step. */
export const DMS_SERIES = [
  'time',
  'balanceState',
  'icpOffset',
  'pelvisHeight',
  'comSpeed',
  'upright',
  'blendingJoints',
  'pinForceL',
  'pinForceR',
] as const;
export type DmsSeries = (typeof DMS_SERIES)[number];

/** `balanceState` series values. */
export const BALANCE_STATE_CODE: Readonly<Record<BalanceState, number>> = { standing: 0, stepping: 1, stumbling: 2, fallen: 3 };

/** A run of consecutive steps during which a behavior was active. */
export interface DmsActiveSpan {
  readonly behavior: DmsBehaviorName;
  /** Sample indices (inclusive start, exclusive end), oldest sample = 0. */
  readonly start: number;
  readonly end: number;
}

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** Angle (rad) between where joint `i`'s motor drives its child body and where the child is. */
export function motorError(rig: ArticulatedHumanoid, i: number): number {
  const m = rig.motors[i];
  const j = rig.joints[i];
  const parent = rig.bodies[j.parent].quat;
  const child = rig.bodies[j.child].quat;
  if (m.worldSpace && m.driveParentWorld) return _qa.copy(m.targetQuat).angleTo(parent);
  const desired = m.worldSpace ? _qa.copy(m.targetQuat) : _qa.multiplyQuaternions(parent, m.targetQuat);
  return desired.angleTo(_qb.copy(child));
}

export class DmsRecorder {
  readonly capacity: number;
  /** Joints per sample (`rig.motors.length`), set on the first record. */
  joints = 0;
  /** Behavior names for the `mask` bits, from the supervisor recorded. */
  behaviorNames: readonly DmsBehaviorName[] = [];
  private readonly scalars: Record<DmsSeries, Float32Array>;
  private readonly masks: Uint32Array;
  private errors: Float32Array = new Float32Array(0);
  private loads: Float32Array = new Float32Array(0);
  private head = 0;
  private count = 0;
  private unsubscribe: (() => void) | null = null;

  constructor(capacity = 60 * 60) {
    this.capacity = Math.max(2, Math.floor(capacity));
    this.scalars = {} as Record<DmsSeries, Float32Array>;
    for (const k of DMS_SERIES) this.scalars[k] = new Float32Array(this.capacity);
    this.masks = new Uint32Array(this.capacity);
  }

  /** Record every fixed step of `dms` until {@link detach}. */
  attach(dms: DmsSupervisor): this {
    this.detach();
    this.unsubscribe = dms.onStep((d) => this.record(d));
    return this;
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  /** Samples held (≤ capacity). */
  get length(): number {
    return this.count;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Append one sample of `dms`'s current state. */
  record(dms: DmsSupervisor): void {
    const rig = dms.rig;
    const nj = rig.motors.length;
    if (this.joints !== nj) {
      this.joints = nj;
      this.errors = new Float32Array(this.capacity * nj);
      this.loads = new Float32Array(this.capacity * nj);
      this.clear();
    }
    this.behaviorNames = dms.behaviorNames;
    const i = this.head;
    const s = dms.sensorsView;
    const sc = this.scalars;
    sc.time[i] = dms.simTime;
    sc.balanceState[i] = BALANCE_STATE_CODE[dms.balance.state];
    sc.icpOffset[i] = Math.hypot(s.capturePoint.x - s.supportCenter.x, s.capturePoint.z - s.supportCenter.z);
    sc.pelvisHeight[i] = s.pelvisHeight;
    sc.comSpeed[i] = Math.hypot(s.comVel.x, s.comVel.z);
    const cq = rig.bodies[ARTICULATED_BODY.CHEST].quat;
    // Chest up-vector's y: 1 upright, 0 lying, −1 upside down.
    sc.upright[i] = 1 - 2 * (cq.x * cq.x + cq.z * cq.z);
    sc.blendingJoints[i] = dms.blendingJoints;
    sc.pinForceL[i] = rig.pins[0].active ? rig.pins[0].lastForce : 0;
    sc.pinForceR[i] = rig.pins[1].active ? rig.pins[1].lastForce : 0;
    this.masks[i] = dms.activeMask;
    const o = i * nj;
    for (let j = 0; j < nj; j++) {
      this.errors[o + j] = motorError(rig, j);
      this.loads[o + j] = rig.motorLoad[j];
    }
    this.head = (this.head + 1) % this.capacity;
    if (this.count < this.capacity) this.count++;
  }

  /** Ring index of sample `k` (0 = oldest held). */
  private at(k: number): number {
    return (this.head - this.count + k + this.capacity) % this.capacity;
  }

  /** Value of `series` at sample `k` (0 = oldest held). */
  value(series: DmsSeries, k: number): number {
    return this.scalars[series][this.at(k)];
  }

  /** Active-behavior bitmask at sample `k` (bits over {@link behaviorNames}). */
  mask(k: number): number {
    return this.masks[this.at(k)];
  }

  /** Is `behavior` active at sample `k`? */
  isActive(behavior: DmsBehaviorName, k: number): boolean {
    const bit = this.behaviorNames.indexOf(behavior);
    return bit >= 0 && (this.mask(k) & (1 << bit)) !== 0;
  }

  /** Joint `j`'s target error (rad) at sample `k`. */
  jointError(k: number, j: number): number {
    return this.errors[this.at(k) * this.joints + j];
  }

  /** Joint `j`'s torque-cap load at sample `k` (≥ 1 = saturated). */
  jointLoad(k: number, j: number): number {
    return this.loads[this.at(k) * this.joints + j];
  }

  /** Every run of consecutive samples during which each behavior was active, oldest first. */
  spans(): DmsActiveSpan[] {
    const out: DmsActiveSpan[] = [];
    const names = this.behaviorNames;
    const open = new Array<number>(names.length).fill(-1);
    for (let k = 0; k <= this.count; k++) {
      const m = k < this.count ? this.mask(k) : 0;
      for (let b = 0; b < names.length; b++) {
        const on = (m & (1 << b)) !== 0;
        if (on && open[b] < 0) open[b] = k;
        else if (!on && open[b] >= 0) {
          out.push({ behavior: names[b], start: open[b], end: k });
          open[b] = -1;
        }
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  /** Copy of the held history (oldest first) as plain arrays, for saving / plotting elsewhere. */
  toJSON(): {
    behaviorNames: readonly DmsBehaviorName[];
    joints: number;
    series: Record<DmsSeries, number[]>;
    activeMask: number[];
    jointError: number[][];
    jointLoad: number[][];
  } {
    const series = {} as Record<DmsSeries, number[]>;
    for (const k of DMS_SERIES) series[k] = Array.from({ length: this.count }, (_, i) => this.value(k, i));
    return {
      behaviorNames: this.behaviorNames,
      joints: this.joints,
      series,
      activeMask: Array.from({ length: this.count }, (_, i) => this.mask(i)),
      jointError: Array.from({ length: this.count }, (_, i) => Array.from({ length: this.joints }, (_, j) => this.jointError(i, j))),
      jointLoad: Array.from({ length: this.count }, (_, i) => Array.from({ length: this.joints }, (_, j) => this.jointLoad(i, j))),
    };
  }

  /** CSV with one row per sample: the scalar series, active behavior names (`|`-separated), then per-joint error and load. */
  toCSV(jointNames?: readonly string[]): string {
    const jn = jointNames ?? Array.from({ length: this.joints }, (_, j) => `j${j}`);
    const header = [...DMS_SERIES, 'active', ...jn.map((n) => `${n}_err`), ...jn.map((n) => `${n}_load`)];
    const rows = [header.join(',')];
    for (let k = 0; k < this.count; k++) {
      const active = this.behaviorNames.filter((_, b) => (this.mask(k) & (1 << b)) !== 0).join('|');
      const cells: (string | number)[] = DMS_SERIES.map((s) => +this.value(s, k).toFixed(4));
      cells.push(active);
      for (let j = 0; j < this.joints; j++) cells.push(+this.jointError(k, j).toFixed(4));
      for (let j = 0; j < this.joints; j++) cells.push(+this.jointLoad(k, j).toFixed(3));
      rows.push(cells.join(','));
    }
    return rows.join('\n');
  }
}
