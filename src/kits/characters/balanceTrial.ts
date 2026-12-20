import { Vector3 } from 'three';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../physics/articulatedBody';
import { DmsSupervisor } from '../../physics/dmsSupervisor';

export type BalanceTrialMode = 'learned' | 'baseline';
export type BalanceTrialStatus = 'running' | 'held' | 'fell' | 'unstable' | 'assisted';

export interface BalanceTrialReport {
  mode: BalanceTrialMode;
  status: BalanceTrialStatus;
  duration: number;
  elapsed: number;
  impulseNs: number;
  pushAngle: number;
  dampingScale: number;
  minHeight: number;
  balanceState: DmsSupervisor['balance']['state'];
  /** Final half-second window, populated from tick 151. */
  stability: {
    samples: number;
    maxSpeed: number;
    minUpright: number;
    maxOffset: number;
    supported: number;
  } | null;
  assistJ: number;
  assistLinearNs: number;
  assistAngularNms: number;
  label: string;
}

const HZ = 60;
const END = 3 * HZ;
const PUSH = 36;
const WINDOW = HZ / 2;
const plane = { heightAt: () => 0, groundFriction: 0.9 };

/**
 * Side-by-side fixture for an unassisted standing response on flat ground.
 * Both modes use the same learned policy, varying only internal joint damping.
 * The character faces +Z in local space. Angle in radians from +Z toward +X.
 * One test instance per attempt. Never restart a fallen rig in a scored episode.
 */
export function createBalanceTrial(mode: BalanceTrialMode = 'learned', impulseNs = 25, pushAngle = Math.PI / 2) {
  if (mode !== 'learned' && mode !== 'baseline') throw new RangeError('Unknown balance trial mode');
  if (!Number.isFinite(impulseNs) || impulseNs < 0 || impulseNs > 100 || !Number.isFinite(pushAngle))
    throw new RangeError('Expected a 0–100 N·s impulse and finite angle');
  const dampingScale = mode === 'learned' ? 1.2 : 1;
  const rig = new ArticulatedHumanoid(undefined, { dampingScale });
  rig.resetStanding();
  const supervisor = new DmsSupervisor(rig, {
    useLearnedBalance: true,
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
    supported = 0;
  let assisted = false,
    fell = false;
  const assist = rig.assistStats;
  function sample() {
    if (ticks === PUSH) rig.applyImpulseAtBody(B.CHEST, impulse);
    supervisor.step(1 / HZ, plane);
    rig.computeSensors(sensors);
    minHeight = Math.min(minHeight, sensors.pelvisHeight);
    fell ||= minHeight < 0.5 || supervisor.balance.state === 'fallen';
    assisted ||= !zero(assist.work) || !zero(assist.linearImpulse) || !zero(assist.angularImpulse);
    if (ticks >= END - WINDOW) {
      maxSpeed = Math.max(maxSpeed, sensors.comVel.length());
      minUpright = Math.min(minUpright, up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y);
      maxOffset = Math.max(
        maxOffset,
        Math.hypot(
          sensors.capturePoint.x - sensors.supportCenter.x,
          sensors.capturePoint.z - sensors.supportCenter.z,
        ),
      );
      if (sensors.leftFootContact || sensors.rightFootContact) supported++;
    }
    ticks++;
  }
  function status(): BalanceTrialStatus {
    if (ticks < END) return 'running';
    if (assisted) return 'assisted';
    if (fell) return 'fell';
    // A physically supported but leaning character may still be labelled "stumbling".
    if (minHeight > 0.6 && maxSpeed < 0.32 && minUpright > 0.8 && maxOffset < 0.15 && supported >= 27)
      return 'held';
    return 'unstable';
  }
  return {
    get done() {
      return ticks === END;
    },
    /** Cap work after a stall. Excess wall time is discarded, never simulated with a longer step. */
    update(dt: number) {
      if (!Number.isFinite(dt) || dt <= 0 || ticks === END) return;
      credit += Math.min(dt * HZ, 4);
      while (ticks < END && credit >= 1 - 1e-9) {
        credit -= 1;
        sample();
      }
    },
    /** Pose a standard humanoid under the caller's local coordinate frame. */
    pose(bones: Parameters<ArticulatedHumanoid['poseHumanoidRig']>[0]) {
      rig.poseHumanoidRig(bones, ticks === END || ticks === 0 ? 1 : Math.max(0, credit));
    },
    report(): BalanceTrialReport {
      const result = status(),
        elapsed = ticks / HZ;
      const profile = mode === 'learned' ? 'Damped' : 'Stock';
      const outcome = result === 'running' ? elapsed.toFixed(1) + ' s' : result;
      const label =
        profile +
        ' · ' +
        impulseNs.toFixed(0) +
        ' N·s · ' +
        outcome +
        ' · ' +
        assist.work.toFixed(2) +
        ' J assist';
      return {
        mode,
        status: result,
        elapsed,
        duration: END / HZ,
        impulseNs,
        pushAngle,
        dampingScale,
        minHeight,
        balanceState: supervisor.balance.state,
        stability:
          ticks > END - WINDOW
            ? { samples: ticks - (END - WINDOW), maxSpeed, minUpright, maxOffset, supported }
            : null,
        assistJ: assist.work,
        assistLinearNs: assist.linearImpulse,
        assistAngularNms: assist.angularImpulse,
        label,
      };
    },
  };
}

function zero(value: number) {
  return value >= 0 && value <= 1e-9;
}
