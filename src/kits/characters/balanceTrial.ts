import { Vector3 } from 'three';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../physics/articulatedBody';
import { DmsSupervisor } from '../../physics/dmsSupervisor';

export type BalanceTrialMode = 'learned' | 'baseline' | 'planted' | 'step' | 'recover';
export type BalanceTrialStatus = 'running' | 'held' | 'fell' | 'unstable' | 'assisted';

export interface BalanceTrialReport {
  mode: BalanceTrialMode;
  status: BalanceTrialStatus;
  duration: number;
  elapsed: number;
  impulseNs: number;
  pushAngle: number;
  dampingScale: number;
  /** Foot commanded to swing, or null if stepping was not triggered. */
  stepFoot: 'left' | 'right' | null;
  /** Signed first touchdown distance along the facing axis (m). Zero before landing. */
  stepDistance: number;
  /** Signed offset toward local +X in metres at the same touchdown. */
  stepLateral: number;
  stepLanded: boolean;
  minHeight: number;
  balanceState: DmsSupervisor['balance']['state'];
  /** Current absolute chest tilt from vertical. */
  leanDegrees: number;
  /** Post-impulse changes between single and double support. */
  supportTransitions: number;
  /** Post-impulse reversals in chest roll above the 0.15 degree/tick noise floor. */
  rollReversals: number;
  /** Final half-second window. */
  stability: {
    samples: number;
    maxSpeed: number;
    minUpright: number;
    maxOffset: number;
    supported: number;
    bothFeet: number;
    standing: number;
  } | null;
  assistJ: number;
  assistLinearNs: number;
  assistAngularNms: number;
  label: string;
}

const profiles: Record<BalanceTrialMode, string> = {
  baseline: 'Stock',
  learned: 'Damped',
  planted: 'Planted',
  step: 'Step',
  recover: 'Recovery',
};
const HZ = 60;
const UPRIGHT = Math.cos((5 * Math.PI) / 180);
const PUSH = 36;
const WINDOW = HZ / 2;
const plane = { heightAt: () => 0, groundFriction: 0.9 };

/**
 * Side-by-side fixture for an unassisted standing response on flat ground.
 * Stock and damped use the same learned policy. Planted drives relative joint angles
 * from body motion and foot contact. Step permits a fore/aft stride. Recover permits
 * a stride in any direction. Use impulseNs = 0 for quiet standing.
 * The character faces +Z in local space. Angle in radians from +Z toward +X.
 * One test instance per attempt. Never restart a fallen rig in a scored episode.
 */
export function createBalanceTrial(
  mode: BalanceTrialMode = 'planted',
  impulseNs = 25,
  pushAngle = Math.PI / 2,
  durationSeconds = 3,
) {
  if (mode !== 'learned' && mode !== 'baseline' && mode !== 'planted' && mode !== 'step' && mode !== 'recover')
    throw new RangeError('Unknown balance trial mode');
  if (!Number.isFinite(impulseNs) || impulseNs < 0 || impulseNs > 100 || !Number.isFinite(pushAngle))
    throw new RangeError('Expected a 0–100 N·s impulse and finite angle');
  if (!Number.isInteger(durationSeconds) || durationSeconds < 3 || durationSeconds > 60)
    throw new RangeError('Expected an integer trial duration from 3 to 60 seconds');
  const endTick = durationSeconds * HZ;
  const dampingScale = mode === 'baseline' ? 1 : 1.2;
  const rig = new ArticulatedHumanoid(undefined, { dampingScale });
  rig.resetStanding();
  const supervisor = new DmsSupervisor(rig, {
    useLearnedBalance: mode === 'learned' || mode === 'baseline',
    usePlantedBalance: mode === 'planted' || mode === 'step' || mode === 'recover',
    allowProtectiveStep: mode === 'recover' ? 'multidirectional' : mode === 'step',
    balance: { assist: 0 },
    autoGetUp: false,
    getUpAssist: 0,
    autoGrab: false,
    autoTeeter: false,
    autoFallOverWall: false,
    autoCollisionReaction: false,
    // This trial owns the fixed step so every measurement sees exactly one physics tick.
    fixedStep: 0,
  });
  supervisor.reset(0);
  rig.resetAssistStats();
  const sensors = rig.computeSensors();
  const impulse = new Vector3(Math.sin(pushAngle), 0, Math.cos(pushAngle)).multiplyScalar(impulseNs);
  const up = new Vector3();
  let ticks = 0,
    credit = 0,
    minHeight = sensors.pelvisHeight;
  let maxSpeed = 0,
    minUpright = 1,
    maxOffset = 0,
    supported = 0,
    bothFeet = 0,
    standing = 0,
    upright = 1;
  let assisted = false,
    fell = false;
  const assist = rig.assistStats;
  let supportTransitions = 0,
    rollReversals = 0,
    direction = 0,
    previousRoll = 0;
  let doubleSupport = false;
  let stepFoot: BalanceTrialReport['stepFoot'] = null;
  let stepDistance = 0,
    stepLateral = 0,
    stepLanded = false;
  let scored: BalanceTrialReport | undefined;
  let live = false,
    extraTicks = 0;
  function sample() {
    if (ticks === PUSH) rig.applyImpulseAtBody(B.CHEST, impulse);
    supervisor.step(1 / HZ, plane);
    rig.computeSensors(sensors);
    // Keep the first touchdown even if a later fall exits the balance behavior.
    const step = supervisor.protectiveStep;
    stepFoot ??= step.foot;
    if (step.landed && !stepLanded) {
      stepDistance = step.distance;
      stepLateral = step.lateral;
      stepLanded = true;
    }
    minHeight = Math.min(minHeight, sensors.pelvisHeight);
    fell ||= minHeight < 0.5 || supervisor.balance.state === 'fallen';
    assisted ||= !zero(assist.work) || !zero(assist.linearImpulse) || !zero(assist.angularImpulse);
    upright = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
    const both = sensors.leftFootContact && sensors.rightFootContact;
    const roll = Math.atan2(up.x, up.y);
    if (ticks >= PUSH) {
      if (both !== doubleSupport) supportTransitions++;
      const delta = roll - previousRoll;
      if (Math.abs(delta) > (0.15 * Math.PI) / 180) {
        if (direction && Math.sign(delta) !== direction) rollReversals++;
        direction = Math.sign(delta);
      }
    }
    previousRoll = roll;
    doubleSupport = both;
    if (ticks >= endTick - WINDOW) {
      maxSpeed = Math.max(maxSpeed, sensors.comVel.length());
      minUpright = Math.min(minUpright, upright);
      maxOffset = Math.max(
        maxOffset,
        Math.hypot(
          sensors.capturePoint.x - sensors.supportCenter.x,
          sensors.capturePoint.z - sensors.supportCenter.z,
        ),
      );
      if (sensors.leftFootContact || sensors.rightFootContact) supported++;
      if (sensors.leftFootContact && sensors.rightFootContact) bothFeet++;
      if (supervisor.balance.state === 'standing') standing++;
    }
    ticks++;
  }
  function status(): BalanceTrialStatus {
    if (ticks < endTick) return 'running';
    if (assisted) return 'assisted';
    if (fell) return 'fell';
    // Reject a quiet lean or an ongoing stumble even when the pelvis stays up.
    if (
      minHeight > 0.6 &&
      maxSpeed < 0.1 &&
      minUpright > UPRIGHT &&
      maxOffset < 0.08 &&
      bothFeet === WINDOW &&
      standing === WINDOW
    )
      return 'held';
    return 'unstable';
  }
  return {
    get done() {
      return ticks === endTick;
    },
    /** Includes any unscored time after the measurement window. */
    get simulatedSeconds() {
      return (ticks + extraTicks) / HZ;
    },
    /** Optionally keep moving after scoring. The report always describes only the scored interval. */
    update(dt: number, continueAfterScore = false) {
      if (!Number.isFinite(dt) || dt <= 0 || (ticks === endTick && !continueAfterScore)) return;
      live = continueAfterScore;
      credit += Math.min(dt * HZ, 4);
      while ((ticks < endTick || live) && credit >= 1 - 1e-9) {
        credit -= 1;
        if (ticks < endTick) {
          sample();
          if (ticks === endTick) scored = report();
        } else {
          supervisor.step(1 / HZ, plane);
          extraTicks++;
        }
      }
    },
    /** Pose a standard humanoid under the caller's local coordinate frame. */
    pose(bones: Parameters<ArticulatedHumanoid['poseHumanoidRig']>[0]) {
      rig.poseHumanoidRig(bones, (!live && ticks === endTick) || ticks === 0 ? 1 : Math.max(0, credit));
    },
    report,
  };

  function report(): BalanceTrialReport {
    if (scored) return { ...scored, stability: scored.stability && { ...scored.stability } };
    const result = status(),
      elapsed = ticks / HZ;
    const leanDegrees = (Math.acos(Math.max(-1, Math.min(1, upright))) * 180) / Math.PI;
    const outcome = result === 'running' ? elapsed.toFixed(1) + ' s' : result;
    const travel = mode === 'recover' ? Math.hypot(stepDistance, stepLateral) : Math.abs(stepDistance);
    const label =
      profiles[mode] +
      ' · ' +
      impulseNs.toFixed(0) +
      ' N·s · ' +
      outcome +
      (stepLanded ? ' · ' + Math.round(travel * 100) + ' cm' : '') +
      ' · ' +
      leanDegrees.toFixed(1) +
      '° · ' +
      assist.work.toFixed(2) +
      ' J assist';
    return {
      mode,
      status: result,
      elapsed,
      duration: endTick / HZ,
      impulseNs,
      pushAngle,
      dampingScale,
      stepFoot,
      stepDistance,
      stepLateral,
      stepLanded,
      minHeight,
      leanDegrees,
      supportTransitions,
      rollReversals,
      balanceState: supervisor.balance.state,
      stability:
        ticks > endTick - WINDOW
          ? {
              samples: ticks - (endTick - WINDOW),
              maxSpeed,
              minUpright,
              maxOffset,
              supported,
              bothFeet,
              standing,
            }
          : null,
      assistJ: assist.work,
      assistLinearNs: assist.linearImpulse,
      assistAngularNms: assist.angularImpulse,
      label,
    };
  }
}

function zero(value: number) {
  return value >= 0 && value <= 1e-9;
}
