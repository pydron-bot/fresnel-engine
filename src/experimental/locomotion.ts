import { AnimationMixer, Quaternion, Vector3, type AnimationClip, type Object3D } from 'three';
import {
  blendWeights,
  smoothBlendWeights,
  solveTwoBone,
  solveTwoBoneConstrained,
  stabilizePole,
  type ConstrainedTwoBoneResult,
} from './motion';

export interface ContactMarker {
  /** Normalized cycle phase in (0, 1]. */
  phase: number;
  /** Event label emitted when the shared cycle clock crosses this phase. */
  event: string;
}

export interface LocomotionOptions {
  /** Per-clip authored contact markers, parallel to `clips`. */
  markers?: ReadonlyArray<ReadonlyArray<ContactMarker>>;
  /** Exponential blend time constant in seconds. `0` matches immediate weight switching. */
  blendDuration?: number;
  /** Which clip emits authored contact markers while blending. Defaults to `'dominant'`. */
  markerPolicy?: 'dominant' | 'all';
}

const DEFAULT_MARKERS: ReadonlyArray<ContactMarker> = [
  { phase: 0.5, event: 'left' },
  { phase: 1, event: 'right' },
];

function validateMarkers(
  clips: readonly AnimationClip[],
  markers?: ReadonlyArray<ReadonlyArray<ContactMarker>>,
): ContactMarker[][] {
  if (!markers) return clips.map(() => DEFAULT_MARKERS.map((m) => ({ ...m })));
  if (markers.length !== clips.length) throw RangeError('Invalid contact marker list');
  return markers.map((list) => {
    const validated = list.map((m) => {
      if (!Number.isFinite(m.phase) || m.phase <= 0 || m.phase > 1 || !m.event)
        throw RangeError('Invalid contact marker');
      return { phase: m.phase, event: m.event };
    });
    validated.sort((a, b) => a.phase - b.phase);
    return validated;
  });
}

/**
 * Owns a dedicated mixer. A shared cycle clock synchronizes clips of different durations
 * and emits authored normalized contact markers (default: `'left'` at 0.5, `'right'` at 1).
 */
export function locomotion(
  root: Object3D,
  clips: AnimationClip[],
  speeds: number[],
  options: LocomotionOptions = {},
) {
  if (
    clips.length !== speeds.length ||
    new Set(clips).size !== clips.length ||
    clips.some((c) => !Number.isFinite(c.duration) || c.duration <= 0)
  )
    throw Error('Invalid locomotion clips');
  const blendDuration = options.blendDuration ?? 0;
  if (!Number.isFinite(blendDuration) || blendDuration < 0)
    throw RangeError('Invalid blend duration');
  const markerPolicy = options.markerPolicy ?? 'dominant';
  if (markerPolicy !== 'dominant' && markerPolicy !== 'all')
    throw RangeError('Invalid marker policy');
  const clipMarkers = validateMarkers(clips, options.markers);
  const axis = speeds.slice();
  blendWeights(axis, 0);
  const mixer = new AnimationMixer(root);
  const actions = clips.map((c) => mixer.clipAction(c).play());
  let cycles = 0;
  let currentWeights: number[] | undefined;

  const collectEvents = (prevCycles: number, nextCycles: number, weights: readonly number[]) => {
    const crossings: { at: number; order: number; event: string }[] = [];
    const activeClips: number[] = [];
    if (markerPolicy === 'dominant') {
      let best = 0;
      for (let i = 1; i < weights.length; i++) {
        if (weights[i] > weights[best]) best = i;
      }
      activeClips.push(best);
    } else {
      for (let i = 0; i < weights.length; i++) {
        if (weights[i] > 0) activeClips.push(i);
      }
    }
    let order = 0;
    for (const clipIndex of activeClips) {
      for (const marker of clipMarkers[clipIndex]) {
        const previous = Math.floor(prevCycles - marker.phase + 1e-9);
        const boundary = Math.floor(nextCycles - marker.phase + 1e-9);
        if (!Number.isSafeInteger(boundary) || boundary - previous > 1024)
          throw RangeError('Invalid cycle advance');
        for (let k = previous + 1; k <= boundary; k++) {
          crossings.push({ at: k + marker.phase, order: order++, event: marker.event });
          if (crossings.length > 1024) throw RangeError('Invalid cycle advance');
        }
      }
    }
    crossings.sort((a, b) => a.at - b.at || a.order - b.order);
    return crossings.map((c) => c.event);
  };

  return {
    step(speed: number, dt: number) {
      if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid time');
      const targetWeights = blendWeights(axis, speed);
      currentWeights =
        !currentWeights || blendDuration === 0
          ? targetWeights
          : smoothBlendWeights(currentWeights, targetWeights, dt, blendDuration);
      const weights = currentWeights;
      const frequency = actions.reduce((f, a, i) => f + weights[i] / a.getClip().duration, 0);
      const prevCycles = cycles;
      const nextCycles = cycles + frequency * dt;
      if (!Number.isFinite(nextCycles)) throw RangeError('Invalid cycle advance');
      const events = collectEvents(prevCycles, nextCycles, weights);
      cycles = nextCycles;
      const phase = cycles % 1;
      actions.forEach((action, i) => {
        action.time = phase * action.getClip().duration;
        action.setEffectiveWeight(weights[i]);
      });
      mixer.update(0);
      return events;
    },
    weights() {
      return currentWeights ? currentWeights.slice() : blendWeights(axis, axis[0]);
    },
    phase() {
      return cycles % 1;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}

/** World-space position pass after clip sampling. Relinquish the lock on physics handoff. */
export class FootLock {
  private anchor?: Vector3;
  private bend?: Vector3;
  sample(
    owner: 'animation' | 'physics',
    planted: boolean,
    hip: Vector3,
    foot: Vector3,
    pole: Vector3,
    upper: number,
    lower: number,
  ) {
    if (owner === 'physics' || !planted) {
      this.anchor = this.bend = undefined;
      return null;
    }
    this.anchor ??= foot.clone();
    const stableBend = stabilizePole(hip, this.anchor, pole, this.bend);
    const pose = solveTwoBone(hip, this.anchor, hip.clone().add(stableBend), upper, lower);
    this.bend = stabilizePole(hip, this.anchor, pose.joint, stableBend);
    return pose;
  }
}

export interface LimbTargetOptions {
  /** Keep tracking the incoming `target` every frame (hands) instead of anchoring it (planted feet). */
  followTarget?: boolean;
  /** Desired world-space end-effector orientation. */
  targetOrientation?: Quaternion;
  /** Rest orientation used to clamp `targetOrientation` within `maxAngleRad`. */
  restOrientation?: Quaternion;
  /** Maximum angular deviation in radians from `restOrientation`. */
  maxAngleRad?: number;
}

/**
 * World-space limb IK pass for planted feet or constrained hand targets.
 * Immediately relinquishes ownership and clears cached state when `owner === 'physics'` or `!active`.
 */
export class LimbLock {
  private anchor?: Vector3;
  private bend?: Vector3;
  sample(
    owner: 'animation' | 'physics',
    active: boolean,
    root: Vector3,
    target: Vector3,
    pole: Vector3,
    upper: number,
    lower: number,
    options: LimbTargetOptions = {},
  ): ConstrainedTwoBoneResult | null {
    if (owner === 'physics' || !active) {
      this.anchor = this.bend = undefined;
      return null;
    }
    const desired = options.followTarget ? target : (this.anchor ??= target.clone());
    const result = solveTwoBoneConstrained(root, desired, pole, upper, lower, {
      previousBend: this.bend,
      targetOrientation: options.targetOrientation,
      restOrientation: options.restOrientation,
      maxAngleRad: options.maxAngleRad,
    });
    this.bend = result.bend.clone();
    return result;
  }
}
