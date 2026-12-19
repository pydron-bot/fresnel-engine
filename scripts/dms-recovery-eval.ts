/**
 * Section 1 — Validated whole-body recovery evaluation (`scripts/dms-recovery-eval.ts`).
 *
 * Replaces the malformed upright `setupStartPose` from `scripts/dms-eval-m4.ts` with validated
 * whole-body fixtures (`resetToGetUpPose` + optional joint-flexion diversity + actual settled-fall cohort).
 *
 * Separates:
 *   - forced get-up (`send('getUp')`) vs automatic initiation (`autoGetUp`, no manual message)
 *   - first handoff vs later retries
 *   - immediate continuous 2 s hold after the FIRST handoff (late retries cannot rescue this metric)
 *   - eventual recovery (>= 2 s upright by end of window)
 *   - attempts, re-falls, timeouts, failures, and all 3 external assist counters
 *
 *   npx vite-node scripts/dms-recovery-eval.ts [--json out.json]
 */
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  DmsSupervisor,
  createSeededRng,
  resetToGetUpPose,
  type DmsSupervisorConfig,
  type GetUpStartPose,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0, groundFriction: 0.92, gravity: -9.81 };
const SEEDS_REGRESSION = Array.from({ length: 24 }, (_, i) => 30001 + i);

export type RecoveryProfileName = 'assisted' | 'strict_proc' | 'strict_learned';
interface ProfileSpec {
  name: RecoveryProfileName;
  config: Partial<DmsSupervisorConfig>;
  tune: Record<string, number>;
}

export const RECOVERY_PROFILES: readonly ProfileSpec[] = [
  { name: 'assisted', config: {}, tune: {} },
  { name: 'strict_proc', config: { getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
  { name: 'strict_learned', config: { useLearnedBalance: true, useLearnedGetUp: true, getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
];

export interface PoseValidation {
  readonly ok: boolean;
  readonly reasons: readonly string[];
  readonly headY: number;
  readonly pelvisY: number;
  readonly maxAnchorResidual: number;
  readonly minShapeY: number;
  readonly pelvisUpY: number;
  readonly pelvisFwdY: number;
  readonly pelvisRightY: number;
  readonly contacts: number;
  readonly finite: boolean;
}

/** Compute the lowest world Y across all body bounding probe spheres (not just center Y). */
export function minRigProbeY(rig: ArticulatedHumanoid): number {
  let minY = Infinity;
  const v = new THREE.Vector3();
  for (const b of rig.bodies) {
    if (b.probes.length) {
      for (const [lx, ly, lz, r] of b.probes) {
        v.set(lx, ly, lz).applyQuaternion(b.quat).add(b.pos);
        if (v.y - r < minY) minY = v.y - r;
      }
    } else {
      const r = Math.min(b.halfSize.x, b.halfSize.y, b.halfSize.z);
      if (b.pos.y - r < minY) minY = b.pos.y - r;
    }
  }
  return minY;
}

/** Compute maximum Euclidean joint-anchor separation across all joints. */
export function maxJointAnchorResidual(rig: ArticulatedHumanoid): number {
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  let maxErr = 0;
  for (const j of rig.joints) {
    const a = rig.bodies[j.parent];
    const b = rig.bodies[j.child];
    pa.copy(j.localAnchorA).applyQuaternion(a.quat).add(a.pos);
    pb.copy(j.localAnchorB).applyQuaternion(b.quat).add(b.pos);
    const err = pa.distanceTo(pb);
    if (err > maxErr) maxErr = err;
  }
  return maxErr;
}

/** Extract horizontal heading yaw from pelvis local +Z axis (fallback 0 if vertical). */
export function pelvisHeadingYaw(rig: ArticulatedHumanoid): number {
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bodies[B.PELVIS].quat);
  if (Math.hypot(fwd.x, fwd.z) > 0.2) return Math.atan2(fwd.x, fwd.z);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rig.bodies[B.PELVIS].quat);
  return Math.hypot(up.x, up.z) > 0.2 ? Math.atan2(up.x, up.z) : 0;
}

/**
 * Validate a whole-body start pose BEFORE running recovery.
 * Rejects malformed upright/partially-lowered poses, broken joints, non-finite state, floating, or tunneling.
 */
export function validateStartPose(rig: ArticulatedHumanoid, pose: GetUpStartPose | 'settledFall'): PoseValidation {
  const reasons: string[] = [];
  let finite = true;
  let contacts = 0;
  for (const b of rig.bodies) {
    if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.quat.x + b.quat.y + b.quat.z + b.quat.w + b.vel.x + b.vel.y + b.vel.z + b.angVel.x + b.angVel.y + b.angVel.z)) {
      finite = false;
    }
    if (b.inContact) contacts++;
  }
  if (!finite) reasons.push('non-finite body state');

  const maxAnchorResidual = maxJointAnchorResidual(rig);
  if (maxAnchorResidual > 0.06) reasons.push(`joint anchor residual ${maxAnchorResidual.toFixed(3)} m > 0.06 m`);

  const minShapeY = minRigProbeY(rig);
  if (minShapeY < -0.05) reasons.push(`floor penetration ${minShapeY.toFixed(3)} m < -0.05 m`);
  if (minShapeY > 0.20) reasons.push(`floating above floor ${minShapeY.toFixed(3)} m > 0.20 m`);

  const headY = rig.bodies[B.HEAD].pos.y;
  const pelvisY = rig.bodies[B.PELVIS].pos.y;
  const qP = rig.bodies[B.PELVIS].quat;
  const pelvisUpY = new THREE.Vector3(0, 1, 0).applyQuaternion(qP).y;
  const pelvisFwdY = new THREE.Vector3(0, 0, 1).applyQuaternion(qP).y;
  const pelvisRightY = new THREE.Vector3(1, 0, 0).applyQuaternion(qP).y;

  if (contacts === 0) reasons.push('no grounded body contacts');

  if (pose === 'squat') {
    if (pelvisY < 0.45 || pelvisY > 0.85) reasons.push(`squat pelvisY ${pelvisY.toFixed(3)} out of [0.45..0.85]`);
    if (headY < 0.95 || headY > 1.55) reasons.push(`squat headY ${headY.toFixed(3)} out of [0.95..1.55]`);
    if (pelvisUpY < 0.65) reasons.push(`squat pelvisUpY ${pelvisUpY.toFixed(3)} < 0.65`);
  } else if (pose === 'kneel') {
    if (pelvisY < 0.28 || pelvisY > 0.72) reasons.push(`kneel pelvisY ${pelvisY.toFixed(3)} out of [0.28..0.72]`);
    if (headY < 0.75 || headY > 1.40) reasons.push(`kneel headY ${headY.toFixed(3)} out of [0.75..1.40]`);
    if (pelvisUpY < 0.55) reasons.push(`kneel pelvisUpY ${pelvisUpY.toFixed(3)} < 0.55`);
  } else if (pose === 'prone') {
    if (headY > 0.55) reasons.push(`prone headY ${headY.toFixed(3)} > 0.55 (still upright?)`);
    if (pelvisY > 0.45) reasons.push(`prone pelvisY ${pelvisY.toFixed(3)} > 0.45`);
    if (pelvisFwdY > -0.35) reasons.push(`prone pelvisFwdY ${pelvisFwdY.toFixed(3)} > -0.35`);
  } else if (pose === 'supine') {
    if (headY > 0.55) reasons.push(`supine headY ${headY.toFixed(3)} > 0.55 (still upright?)`);
    if (pelvisY > 0.45) reasons.push(`supine pelvisY ${pelvisY.toFixed(3)} > 0.45`);
    if (pelvisFwdY < 0.35) reasons.push(`supine pelvisFwdY ${pelvisFwdY.toFixed(3)} < 0.35`);
  } else if (pose === 'sideL' || pose === 'sideR') {
    if (headY > 0.60) reasons.push(`${pose} headY ${headY.toFixed(3)} > 0.60 (still upright?)`);
    if (pelvisY > 0.45) reasons.push(`${pose} pelvisY ${pelvisY.toFixed(3)} > 0.45`);
    if (Math.abs(pelvisRightY) < 0.35) reasons.push(`${pose} |pelvisRightY| ${Math.abs(pelvisRightY).toFixed(3)} < 0.35`);
  } else {
    // settledFall
    if (headY > 0.65) reasons.push(`settledFall headY ${headY.toFixed(3)} > 0.65`);
    if (pelvisY > 0.50) reasons.push(`settledFall pelvisY ${pelvisY.toFixed(3)} > 0.50`);
  }

  return {
    ok: reasons.length === 0,
    reasons,
    headY,
    pelvisY,
    maxAnchorResidual,
    minShapeY,
    pelvisUpY,
    pelvisFwdY,
    pelvisRightY,
    contacts,
    finite,
  };
}

/** Legacy malformed upright fixture (retained strictly for negative-test reproduction of Sec 1 finding). */
export function setupMalformedLegacyPose(rig: ArticulatedHumanoid, pose: 'squat' | 'kneel' | 'sideL' | 'prone' | 'supine', yaw = 0): void {
  rig.resetStanding(0, 0, 0, yaw);
  const p = rig.bodies[B.PELVIS];
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  if (pose === 'squat') {
    p.pos.y = 0.52;
    rig.bodies[B.CHEST].pos.y -= 0.40;
  } else if (pose === 'kneel') {
    p.pos.y = 0.36;
  } else if (pose === 'sideL') {
    p.pos.y = 0.16;
    p.quat.copy(qYaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2));
  } else if (pose === 'prone') {
    p.pos.y = 0.16;
    p.quat.copy(qYaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
  } else {
    p.pos.y = 0.16;
    p.quat.copy(qYaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2));
  }
}

/** Add subtle joint-flexion diversity to a valid lying/crouched pose and re-settle gently. */
export function resetWithFlexionDiversity(rig: ArticulatedHumanoid, pose: GetUpStartPose, seed: number): void {
  resetToGetUpPose(rig, pose, seed);
  if (pose === 'squat' || pose === 'kneel') return; // already physically crouched
  const rng = createSeededRng(seed * 7919 + 13);
  const e = new THREE.Euler(0, 0, 0, 'XZY');
  const armBias = (rng() - 0.5) * 0.6;
  const kneeBias = rng() * 0.7;
  for (let f = 0; f < 18; f++) {
    for (let ji = 0; ji < J.COUNT; ji++) {
      const m = rig.motors[ji];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.strength = 0.25;
      m.damping = 0.5;
      if (ji === J.SHOULDER_L) m.targetQuat.setFromEuler(e.set(-0.35 + armBias, 0, 0.25, 'XZY'));
      else if (ji === J.SHOULDER_R) m.targetQuat.setFromEuler(e.set(-0.35 - armBias, 0, -0.25, 'XZY'));
      else if (ji === J.ELBOW_L || ji === J.ELBOW_R) m.targetQuat.setFromEuler(e.set(-0.5 - rng() * 0.1, 0, 0, 'XZY'));
      else if (ji === J.KNEE_L) m.targetQuat.setFromEuler(e.set(kneeBias, 0, 0, 'XZY'));
      else if (ji === J.KNEE_R) m.targetQuat.setFromEuler(e.set(kneeBias * 0.6, 0, 0, 'XZY'));
    }
    rig.step(DT, FLAT);
  }
  rig.resetAssistStats();
}

/** Generate a genuine settled-fall start state from a randomized knockdown. */
function resetToSettledFall(rig: ArticulatedHumanoid, seed: number): void {
  const rng = createSeededRng(seed * 2654435761 + 7);
  const yaw = rng() * Math.PI * 2;
  rig.config.muscleModel = true;
  rig.resetStanding(0, 0, 0, yaw);
  const dms = new DmsSupervisor(rig, { autoGetUp: false });
  dms.reset(yaw);
  const a = rng() * Math.PI * 2;
  const mag = 55 + rng() * 30;
  rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(Math.sin(a), 3.2, Math.cos(a)).multiplyScalar(mag));
  dms.send('catchFall');
  for (let f = 0; f < 210; f++) {
    dms.step(DT, FLAT);
    if (f > 90 && dms.sensorsView.comVel.length() < 0.22 && dms.sensorsView.pelvisHeight < 0.45) break;
  }
  rig.resetAssistStats();
}

interface RecoveryCaseResult {
  seed: number;
  pose: string;
  mode: string;
  initiation: 'forced' | 'auto';
  poseOk: boolean;
  poseReasons: readonly string[];
  headYInit: number;
  pelvisYInit: number;
  yawInit: number;
  initiated: boolean;
  firstHandoff: boolean;
  firstHandoffAtS: number | null;
  firstHold2s: boolean;
  laterRecovery2s: boolean;
  attempts: number;
  refalls: number;
  timeouts: number;
  failures: number;
  workJ: number;
  impulseNs: number;
  angImpulseNms: number;
}

function runSingleRecovery(
  pose: GetUpStartPose | 'settledFall',
  prof: ProfileSpec,
  seed: number,
  initiation: 'forced' | 'auto',
  diversified: boolean,
): RecoveryCaseResult {
  const rig = new ArticulatedHumanoid();
  if (pose === 'settledFall') resetToSettledFall(rig, seed);
  else if (diversified) resetWithFlexionDiversity(rig, pose, seed);
  else resetToGetUpPose(rig, pose, seed);

  const yaw = pelvisHeadingYaw(rig);
  const dms = new DmsSupervisor(rig, { ...prof.config, autoGetUp: initiation === 'auto' });
  if (Object.keys(prof.tune).length) dms.tunables.load(prof.tune);
  dms.reset(yaw);
  if (pose !== 'squat' && pose !== 'kneel') {
    dms.balance.state = 'fallen';
    dms.balance.performance = 'failed';
  }
  const preCheck = validateStartPose(rig, pose);

  let initiated = false;
  let attempts = 0;
  let timeouts = 0;
  let failures = 0;
  let firstHandoff = false;
  let firstHandoffAt = -1;
  let firstHandoffOpen = false;
  let firstHoldTicks = 0;
  let firstHold2s = false;
  let refalls = 0;
  let curHoldTicks = 0;
  let maxHoldTicks = 0;

  const off = dms.events.onEvent((e) => {
    if (e.kind === 'start' && e.behavior === 'getUp') {
      initiated = true;
      attempts++;
    }
    if (e.kind === 'end' && e.behavior === 'getUp') {
      if (e.reason.startsWith('timed out upright')) timeouts++;
      if (e.reason.startsWith('failed:') || e.reason.includes('timed out on the floor')) failures++;
    }
  });

  if (initiation === 'forced') dms.send('getUp');
  else if (pose !== 'squat' && pose !== 'kneel') dms.send('catchFall');
  rig.resetAssistStats();

  const steps = 900; // 15 s
  for (let f = 0; f < steps; f++) {
    dms.step(DT, FLAT);
    const inBal = initiated && dms.isActive('balance') && dms.balance.state !== 'fallen' && dms.sensorsView.pelvisHeight >= 0.72;
    if (inBal) {
      if (!firstHandoff) {
        firstHandoff = true;
        firstHandoffAt = f;
        firstHandoffOpen = true;
        firstHoldTicks = 1;
      } else if (firstHandoffOpen) {
        firstHoldTicks++;
        if (firstHoldTicks >= 120) firstHold2s = true;
      }
      curHoldTicks++;
      maxHoldTicks = Math.max(maxHoldTicks, curHoldTicks);
    } else {
      if (firstHandoffOpen) {
        if (!firstHold2s) firstHandoffOpen = false; // strictly unbroken immediately after first handoff
        else if (dms.balance.state === 'fallen' || !dms.isActive('balance')) refalls++;
        firstHandoffOpen = false;
      }
      curHoldTicks = 0;
    }
  }
  off();

  return {
    seed,
    pose,
    mode: prof.name,
    initiation,
    poseOk: preCheck.ok,
    poseReasons: preCheck.reasons,
    headYInit: +preCheck.headY.toFixed(3),
    pelvisYInit: +preCheck.pelvisY.toFixed(3),
    yawInit: +yaw.toFixed(3),
    initiated,
    firstHandoff,
    firstHandoffAtS: firstHandoffAt >= 0 ? +(firstHandoffAt * DT).toFixed(2) : null,
    firstHold2s,
    laterRecovery2s: maxHoldTicks >= 120,
    attempts,
    refalls,
    timeouts,
    failures,
    workJ: +rig.assistStats.work.toFixed(1),
    impulseNs: +rig.assistStats.linearImpulse.toFixed(1),
    angImpulseNms: +rig.assistStats.angularImpulse.toFixed(1),
  };
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

function runSuite() {
  const outIdx = process.argv.indexOf('--json');
  const jsonPath = outIdx >= 0 ? process.argv[outIdx + 1] : undefined;

  // 1. Negative demonstration: legacy malformed fixture fails validator
  console.log('=== MALFORMED LEGACY FIXTURE CHECK (expected: FAIL) ===');
  for (const pose of ['squat', 'kneel', 'sideL', 'prone', 'supine'] as const) {
    const rig = new ArticulatedHumanoid();
    setupMalformedLegacyPose(rig, pose, 0);
    const before = validateStartPose(rig, pose);
    const head0 = rig.bodies[B.HEAD].pos.y;
    rig.step(DT, FLAT);
    const head1 = rig.bodies[B.HEAD].pos.y;
    console.log(`  legacy ${pose.padEnd(6)}: ok=${before.ok} headY=${head0.toFixed(3)} -> ${head1.toFixed(3)} (${(head1 - head0).toFixed(3)}m/tick) reasons=${before.reasons.join('; ')}`);
  }

  // 2. Corrected forced get-up (n=24, flexion-diversified for floor poses + yaw-varied crouch)
  const poses: Array<GetUpStartPose | 'settledFall'> = ['squat', 'kneel', 'sideL', 'sideR', 'prone', 'supine', 'settledFall'];
  const allResults: RecoveryCaseResult[] = [];

  for (const initiation of ['forced', 'auto'] as const) {
    console.log(`\n=== CORRECTED RECOVERY (${initiation}, n=24/pose/mode, seeds 30001..30024) ===`);
    console.log('profile         pose         valid  init   hOff1  hold2s_1  later2s  att_tot  refall  tOut  fail  work_med');
    const cohort = initiation === 'auto' ? (['prone', 'supine', 'sideL', 'sideR', 'settledFall'] as const) : poses;
    for (const prof of RECOVERY_PROFILES) {
      for (const pose of cohort) {
        const rows = SEEDS_REGRESSION.map((s) => runSingleRecovery(pose, prof, s, initiation, true));
        allResults.push(...rows);
        const n = rows.length;
        const ok = rows.filter((r) => r.poseOk).length;
        const init = rows.filter((r) => r.initiated).length;
        const h1 = rows.filter((r) => r.firstHandoff).length;
        const hold1 = rows.filter((r) => r.firstHold2s).length;
        const lat = rows.filter((r) => r.laterRecovery2s).length;
        const att = rows.reduce((a, r) => a + r.attempts, 0);
        const ref = rows.reduce((a, r) => a + r.refalls, 0);
        const tout = rows.reduce((a, r) => a + r.timeouts, 0);
        const fail = rows.reduce((a, r) => a + r.failures, 0);
        const wMed = median(rows.map((r) => r.workJ));
        console.log(
          `${prof.name.padEnd(15)} ${pose.padEnd(12)} ${`${ok}/${n}`.padEnd(6)} ${`${init}/${n}`.padEnd(6)} ${`${h1}/${n}`.padEnd(6)} ${`${hold1}/${n}`.padEnd(9)} ${`${lat}/${n}`.padEnd(8)} ${String(att).padStart(7)}  ${String(ref).padStart(6)}  ${String(tout).padStart(4)}  ${String(fail).padStart(4)}  ${wMed.toFixed(0).padStart(8)}`,
        );
      }
    }
  }

  if (jsonPath) {
    writeFileSync(jsonPath, JSON.stringify({ protocol: 'recovery-eval-v2', seeds: SEEDS_REGRESSION, results: allResults }, null, 1));
    console.log(`\nWrote ${allResults.length} per-case records to ${jsonPath}`);
  }
}

if (!process.env.VITEST) runSuite();
