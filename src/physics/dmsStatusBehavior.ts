/**
 * Extracted self-contained DMS status behaviors (`electrocute`, `onFire`, `writhe`) — E2 refactoring.
 * Mechanical extraction from `src/physics/dmsSupervisor.ts` preserving exact priority, mask, motor targets,
 * exit semantics, and deterministic replay parity.
 */
import * as THREE from 'three';
import { ARTICULATED_JOINT } from './articulatedBody';
import type { ControllerPerformance } from './balanceController';
import { DMS_REGION, type DmsBehavior, type DmsContext } from './dmsCore';
import { DEFAULT_DMS_TUNE, type DmsTune } from './dmsTune';

const J = ARTICULATED_JOINT;
const SPINE_CHEST = [J.SPINE, J.CHEST] as const;
const ELBOWS = [J.ELBOW_L, J.ELBOW_R] as const;
const HIPS = [J.HIP_L, J.HIP_R] as const;
const KNEES = [J.KNEE_L, J.KNEE_R] as const;

export interface StatusMessage {
  /** Duration (s). Default `1.6` for electrocute, `2.5` for onFire/writhe. */
  duration?: number;
  /** Intensity [0..1]. Default `1.0`. */
  intensity?: number;
}

export class StatusBehavior implements DmsBehavior {
  readonly priority = 40;
  mask: number = DMS_REGION.FULL;
  active = false;
  elapsed = 0;

  private duration = 1.8;
  private intensity = 1.0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  /** Feel constants (set by the supervisor to its own `tune`). */
  tune: DmsTune = DEFAULT_DMS_TUNE;

  constructor(readonly name: 'writhe' | 'electrocute' | 'onFire') {
    this.mask = name === 'onFire' ? DMS_REGION.UPPER : DMS_REGION.FULL;
  }

  trigger(msg?: StatusMessage): void {
    this.active = true;
    this.elapsed = 0;
    this.duration = msg?.duration ?? this.tune[this.name].duration;
    this.intensity = THREE.MathUtils.clamp(msg?.intensity ?? 1.0, 0.1, 1.0);
  }

  canHandle(): number {
    return this.active ? 20 : 0;
  }

  expectedPerformance(): ControllerPerformance {
    return this.elapsed >= this.duration ? 'succeeded' : 'ok';
  }

  onEnter(): void {
    this.active = true;
    this.elapsed = 0;
  }

  step(ctx: DmsContext, dt: number): void {
    this.elapsed += dt;
    const motors = ctx.rig.motors;
    const t = ctx.time;
    const k = this.intensity;

    if (this.name === 'electrocute') {
      // High-frequency rigid tetanic taser spasm (~18 Hz) across whole body
      const et = ctx.tune.electrocute;
      // (A second, slightly slower buzz on the other axes keeps the spasm from looking periodic.)
      const buzz = Math.sin(t * et.buzzRate) * et.buzzAmp * k;
      const buzz2 = Math.cos(t * 97) * 0.18 * k;
      for (const idx of SPINE_CHEST) {
        motors[idx].worldSpace = false;
        motors[idx].targetQuat.setFromEuler(this.euler.set(-0.22 * k + buzz, buzz2, buzz, 'YXZ'));
        motors[idx].strength = et.tone;
        motors[idx].damping = 0.2;
      }
      for (let side = 0; side < 2; side++) {
        const shIdx = side === 0 ? J.SHOULDER_L : J.SHOULDER_R;
        const elIdx = ELBOWS[side];
        const sign = side === 0 ? 1 : -1;
        motors[shIdx].worldSpace = false;
        motors[shIdx].targetQuat.setFromEuler(this.euler.set(-0.65 * k + buzz, 0, (0.55 * k + buzz2) * sign, 'YXZ'));
        motors[shIdx].strength = 0.92;
        motors[elIdx].worldSpace = false;
        motors[elIdx].targetQuat.setFromEuler(this.euler.set(-1.35 * k + buzz, 0, 0, 'YXZ'));
        motors[elIdx].strength = 0.92;
      }
      for (let side = 0; side < 2; side++) {
        const hIdx = HIPS[side];
        const kIdx = KNEES[side];
        motors[hIdx].worldSpace = false;
        motors[hIdx].driveParentWorld = false;
        motors[hIdx].targetQuat.setFromEuler(this.euler.set(0.15 + buzz, 0, buzz2, 'YXZ'));
        motors[hIdx].strength = 0.85;
        motors[kIdx].worldSpace = false;
        motors[kIdx].targetQuat.setFromEuler(this.euler.set(0.35 + Math.abs(buzz), 0, 0, 'YXZ'));
        motors[kIdx].strength = 0.85;
      }
    } else if (this.name === 'onFire') {
      // Frantic overhead arm flailing + arched spine while lower body stumbles
      const ft = ctx.tune.onFire;
      const flail = Math.sin(t * ft.flailRate) * ft.flailAmp * k;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(-0.18 * k, Math.sin(t * 7) * 0.3, 0, 'YXZ'));
      motors[J.SPINE].strength = 0.75;
      motors[J.SHOULDER_L].targetQuat.setFromEuler(this.euler.set(-1.6 + flail, 0, 0.75, 'YXZ'));
      motors[J.SHOULDER_R].targetQuat.setFromEuler(this.euler.set(-1.6 - flail, 0, -0.75, 'YXZ'));
      motors[J.SHOULDER_L].strength = ft.armTone;
      motors[J.SHOULDER_R].strength = ft.armTone;
      motors[J.ELBOW_L].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_R].targetQuat.setFromEuler(this.euler.set(-0.95, 0, 0, 'YXZ'));
      motors[J.ELBOW_L].strength = 0.7;
      motors[J.ELBOW_R].strength = 0.7;
    } else {
      // `writhe` (`bodyWrithe` / `injuredOnGround`): slow asymmetric curl & groan motion
      const wt = ctx.tune.writhe;
      const wave = Math.sin(t * wt.rate) * wt.amp * k;
      const wave2 = Math.cos(t * 2.6) * 0.28 * k;
      motors[J.SPINE].worldSpace = false;
      motors[J.SPINE].targetQuat.setFromEuler(this.euler.set(0.42 * k + wave * 0.4, wave2, wave * 0.3, 'YXZ'));
      motors[J.SPINE].strength = wt.tone;
      motors[J.CHEST].worldSpace = false;
      motors[J.CHEST].targetQuat.setFromEuler(this.euler.set(0.35 * k, -wave2 * 0.6, 0, 'YXZ'));
      motors[J.CHEST].strength = wt.tone;
      motors[J.SHOULDER_L].targetQuat.setFromEuler(this.euler.set(-0.85 + wave, 0.3, 0.25, 'YXZ'));
      motors[J.SHOULDER_R].targetQuat.setFromEuler(this.euler.set(-0.85 - wave, -0.3, -0.25, 'YXZ'));
      motors[J.SHOULDER_L].strength = 0.4;
      motors[J.SHOULDER_R].strength = 0.4;
      motors[J.HIP_L].worldSpace = false;
      motors[J.HIP_L].driveParentWorld = false;
      motors[J.HIP_R].worldSpace = false;
      motors[J.HIP_R].driveParentWorld = false;
      motors[J.HIP_L].targetQuat.setFromEuler(this.euler.set(-0.55 + wave2, 0, 0.1, 'YXZ'));
      motors[J.HIP_R].targetQuat.setFromEuler(this.euler.set(-0.45 - wave2, 0, -0.1, 'YXZ'));
      motors[J.HIP_L].strength = 0.35;
      motors[J.HIP_R].strength = 0.35;
      motors[J.KNEE_L].targetQuat.setFromEuler(this.euler.set(1.1 + wave * 0.5, 0, 0, 'YXZ'));
      motors[J.KNEE_R].targetQuat.setFromEuler(this.euler.set(0.9 - wave * 0.5, 0, 0, 'YXZ'));
      motors[J.KNEE_L].strength = 0.35;
      motors[J.KNEE_R].strength = 0.35;
    }
  }

  onExit(ctx: DmsContext): void {
    const completed = this.elapsed >= this.duration;
    this.active = false;
    if (this.name === 'electrocute' && completed) {
      // After taser shock completes naturally, force a brief collapse into CatchFall.
      // (Forced exits like `stopAll()` must not knock a standing character down.)
      ctx.balance.state = 'fallen';
      ctx.balance.performance = 'failed';
    }
  }
}
