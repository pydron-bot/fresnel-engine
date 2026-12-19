/**
 * Simulation & BVH worker for DMS Workbench (`scripts/dms-workbench/sim-worker.mjs`).
 *
 * Uses `dist/kits/characters/index.js` to:
 *  - Inspect BVH files (duration, frames, missing bones, stride speed, loop-closure RMS, suggested window)
 *  - Record compact 3D skeleton playback clips for BVH previews, walk policies, and DMS scenarios
 *  - Run `runDmsBatch()` and `runDmsRealism()` off the HTTP server event loop
 *  - Export all registered `DmsSupervisor` tunables + defaults
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import {
  evaluateBatchOutcome,
  evaluateRealismOutcome,
  normalizeEvalParams,
  summarizeBatchAssistance,
  unwrapBaselineSummaries,
} from './eval-helpers.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '../..');
const distEntry = resolve(rootDir, 'dist/kits/characters/index.js');

const m = await import(distEntry);
const {
  ARTICULATED_BODY: B,
  ARTICULATED_JOINT: J,
  ArticulatedHumanoid,
  DmsSupervisor,
  DMS_SCENARIOS,
  DEFAULT_WALK_REF,
  WALK_POLICY_DEFAULT_HIDDEN,
  parseBvhClip,
  bakeBvhDriverCycle,
  DmsBvhDriver,
  bakeWalkReferenceCycle,
  DmsWalkPolicyController,
  createDefaultWalkPolicy,
  createSeededRng,
  createWalkPolicyTemplate,
  decodePolicyBase64,
  formatDmsEvent,
  runDmsBatch,
  runDmsRealism,
  compareDmsBaseline,
  compareDmsRealism,
  formatDmsRealism,
} = m;

const r3 = (n) => Math.round(n * 1000) / 1000;
const r1 = (n) => Math.round(n * 10) / 10;

const JOINT_EDGES = new ArticulatedHumanoid().joints.map((j) => [j.parent, j.child]);
const BODY_NAMES = Array.from({ length: B.COUNT }, (_, i) =>
  Object.entries(B).find(([k, v]) => typeof v === 'number' && v === i && k !== 'COUNT')?.[0] ?? `B${i}`,
);

function flattenBodies(rig) {
  const arr = new Array(B.COUNT * 3);
  for (let i = 0; i < B.COUNT; i++) {
    const p = rig.bodies[i].pos;
    arr[i * 3] = r3(p.x);
    arr[i * 3 + 1] = r3(p.y);
    arr[i * 3 + 2] = r3(p.z);
  }
  return arr;
}

/** Pose a scratch rig from a BVH clip at time `t` along topological order and return flat world body positions. */
function poseRigFromBvh(scratch, clip, t, quats, qPel, pPel, v1, v2, groundOffsetY = 0, originOffset = null) {
  clip.sampleJointQuats(t, quats, false);
  clip.samplePelvis(t, qPel, pPel, false);
  const pelvis = scratch.bodies[B.PELVIS];
  pelvis.quat.copy(qPel);
  pelvis.pos.set(
    pPel.x + (originOffset ? originOffset.x : 0),
    pPel.y + groundOffsetY,
    pPel.z + (originOffset ? originOffset.z : 0),
  );
  for (let k = 0; k < scratch.joints.length; k++) {
    const j = scratch.joints[k];
    const pa = scratch.bodies[j.parent];
    const ch = scratch.bodies[j.child];
    ch.quat.copy(pa.quat).multiply(quats[k]);
    v1.copy(j.localAnchorA).applyQuaternion(pa.quat).add(pa.pos);
    v2.copy(j.localAnchorB).applyQuaternion(ch.quat);
    ch.pos.copy(v1).sub(v2);
  }
}

/** Estimate lowest foot sole offset across a time range so the BVH stands cleanly on y = 0. */
function computeBvhGroundOffset(scratch, clip, startSec, endSec) {
  const quats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const qPel = new THREE.Quaternion();
  const pPel = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  let minY = Infinity;
  const n = Math.min(24, Math.max(2, Math.round((endSec - startSec) * 10)));
  for (let i = 0; i < n; i++) {
    const t = startSec + (i / (n - 1)) * (endSec - startSec);
    poseRigFromBvh(scratch, clip, t, quats, qPel, pPel, v1, v2, 0, null);
    for (const fi of [B.FOOT_L, B.FOOT_R, B.TOE_L, B.TOE_R]) {
      const fy = scratch.bodies[fi].pos.y - scratch.dims.ankle;
      if (fy < minY) minY = fy;
    }
  }
  return Number.isFinite(minY) ? -minY : 0;
}

/** Measure stride speed and loop-closure pose RMS across `[startSec, endSec]`. */
function measureWindow(clip, startSec, endSec) {
  const s = Math.max(0, Math.min(clip.duration - 0.1, startSec));
  const e = Math.max(s + 0.1, Math.min(clip.duration, endSec));
  const dur = e - s;
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  clip.samplePelvis(s, q0, p0, false);
  clip.samplePelvis(e, q1, p1, false);
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const horizDist = Math.hypot(dx, dz);
  const speed = horizDist / dur;
  const qa = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const qb = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  clip.sampleJointQuats(s, qa, false);
  clip.sampleJointQuats(e, qb, false);
  let rmsSq = 0;
  for (let j = 0; j < J.COUNT; j++) {
    const ang = qa[j].angleTo(qb[j]);
    rmsSq += ang * ang;
  }
  const loopRmsDeg = (Math.sqrt(rmsSq / J.COUNT) * 180) / Math.PI;
  const yawDeg = (Math.atan2(dx, dz) * 180) / Math.PI;
  return {
    startSec: r3(s),
    endSec: r3(e),
    duration: r3(dur),
    strideDistM: r3(horizDist),
    strideDx: r3(dx),
    strideDz: r3(dz),
    speedMps: r3(speed),
    loopRmsDeg: r1(loopRmsDeg),
    travelYawDeg: r1(yawDeg),
  };
}

/** Auto-suggest a clean repeating ~0.8–1.6 s stride window by minimizing loop-closure RMS. */
function suggestStrideWindow(clip) {
  if (clip.duration <= 1.2) return measureWindow(clip, 0, clip.duration);
  let best = null;
  const startMax = Math.min(clip.duration * 0.45, 2.0);
  for (let s = 0; s <= startMax; s += 0.1) {
    for (let dur = 0.8; dur <= 1.6; dur += 0.1) {
      if (s + dur > clip.duration) continue;
      const mWin = measureWindow(clip, s, s + dur);
      const score = mWin.loopRmsDeg + (mWin.speedMps < 0.25 ? 25 : 0);
      if (!best || score < best.score) best = { score, ...mWin };
    }
  }
  if (!best) return measureWindow(clip, 0, Math.min(clip.duration, 1.1));
  delete best.score;
  return best;
}

export function inspectBvh({ bvhPath, startSec, endSec }) {
  const text = readFileSync(bvhPath, 'utf8');
  const dims = new ArticulatedHumanoid().dims;
  const clip = parseBvhClip(text, { facingYaw: 0, restHipsY: dims.hipY });
  const fps = clip.duration > 0 ? Math.round((clip.frames - 1) / clip.duration) : 0;
  const suggested = suggestStrideWindow(clip);
  const win =
    startSec !== undefined && endSec !== undefined
      ? measureWindow(clip, Number(startSec), Number(endSec))
      : suggested;
  return {
    duration: r3(clip.duration),
    frames: clip.frames,
    fps,
    missing: [...clip.missing],
    suggested,
    window: win,
  };
}

export function recordBvhClip({ bvhPath, startSec = 0, endSec, label = 'BVH Preview', facingYawDeg = 0 }) {
  const text = readFileSync(bvhPath, 'utf8');
  const scratch = new ArticulatedHumanoid();
  const clip = parseBvhClip(text, {
    facingYaw: (Number(facingYawDeg) * Math.PI) / 180,
    restHipsY: scratch.dims.hipY,
  });
  const s = Math.max(0, Math.min(clip.duration, Number(startSec) || 0));
  const e = endSec !== undefined ? Math.max(s + 0.05, Math.min(clip.duration, Number(endSec))) : clip.duration;
  const dur = Math.max(0.05, e - s);
  const sampleHz = 30;
  const maxFrames = 360;
  const stepDt = Math.max(1 / sampleHz, dur / maxFrames);
  const groundOffset = computeBvhGroundOffset(scratch, clip, s, e);

  const p0 = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  clip.samplePelvis(s, q0, p0, false);
  const originOffset = new THREE.Vector3(-p0.x, 0, -p0.z);

  const quats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const qPel = new THREE.Quaternion();
  const pPel = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  const frames = [];
  for (let t = 0; t <= dur + 1e-6; t += stepDt) {
    const ct = Math.min(e, s + t);
    poseRigFromBvh(scratch, clip, ct, quats, qPel, pPel, v1, v2, groundOffset, originOffset);
    frames.push({
      t: r3(t),
      phase: r3((ct - s) / dur),
      ref: flattenBodies(scratch),
      dist: r3(Math.hypot(scratch.bodies[B.PELVIS].pos.x, scratch.bodies[B.PELVIS].pos.z)),
      pelY: r3(scratch.bodies[B.PELVIS].pos.y),
    });
  }
  const win = measureWindow(clip, s, e);
  return {
    kind: 'bvh',
    label,
    joints: JOINT_EDGES,
    bodyNames: BODY_NAMES,
    duration: r3(dur),
    dt: r3(stepDt),
    summary: { ...win, missing: [...clip.missing], frameCount: frames.length },
    frames,
  };
}

export function recordWalkClip({
  bvhPath,
  startSec = DEFAULT_WALK_REF.startSec,
  endSec = DEFAULT_WALK_REF.endSec,
  weightsB64 = null,
  hiddenDim = WALK_POLICY_DEFAULT_HIDDEN,
  maxSec = 6.0,
  startPhase = 0,
  zeroResidual = false,
  useScaffold = undefined,
  label = 'Walk rollout',
  facingYawDeg = 0,
}) {
  const text = readFileSync(bvhPath, 'utf8');
  const rig = new ArticulatedHumanoid();
  const scratch = new ArticulatedHumanoid();
  const clip = parseBvhClip(text, {
    facingYaw: (Number(facingYawDeg) * Math.PI) / 180,
    restHipsY: rig.dims.hipY,
  });
  const s = Math.max(0, Math.min(clip.duration - 0.1, Number(startSec)));
  const e = Math.max(s + 0.1, Math.min(clip.duration, Number(endSec)));
  const cycle = bakeWalkReferenceCycle(clip, s, e);

  let policy;
  if (zeroResidual) policy = createWalkPolicyTemplate(hiddenDim);
  else if (weightsB64) policy = decodePolicyBase64(weightsB64);
  else policy = createDefaultWalkPolicy();

  const scOpt = useScaffold === undefined ? undefined : { enabled: !!useScaffold };
  const ctrl = new DmsWalkPolicyController(cycle, policy, scOpt);
  const dt = 1 / 60;
  const maxSteps = Math.round(Math.min(12, Math.max(0.5, Number(maxSec))) / dt);
  const sampleEvery = 2; // 30 Hz playback keeps clips compact & silky smooth

  ctrl.resetRigToStart(rig, 0, 0, 0, 0, Number(startPhase) || 0);
  rig.resetAssistStats();
  const z0 = rig.bodies[B.PELVIS].pos.z;

  // Prepare BVH reference stride alignment
  const groundOffset = computeBvhGroundOffset(scratch, clip, s, e);
  const pStart = new THREE.Vector3();
  const pEnd = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();
  clip.samplePelvis(s, qTmp, pStart, false);
  clip.samplePelvis(e, qTmp, pEnd, false);
  const strideDx = pEnd.x - pStart.x;
  const strideDz = pEnd.z - pStart.z;
  const refOffset = new THREE.Vector3();
  const refQuats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const pPel = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const vUp = new THREE.Vector3();
  const env = { heightAt: () => 0 };

  const frames = [];
  let fell = false;
  let fellAt = null;
  let fellReason = null;
  let poseSum = 0;
  let speedSum = 0;
  let reward = 0;
  let steps = 0;
  let totalPhase = Number(startPhase) || 0;

  for (let f = 0; f < maxSteps; f++) {
    const curPhase = ctrl.phase;
    ctrl.update(rig, dt, 0, env.heightAt);
    rig.step(dt, env);
    steps++;
    totalPhase += dt / cycle.duration;

    const pel = rig.bodies[B.PELVIS];
    const ch = rig.bodies[B.CHEST];
    const pelUp = vUp.set(0, 1, 0).applyQuaternion(pel.quat).y;
    const chUp = vUp.set(0, 1, 0).applyQuaternion(ch.quat).y;
    const sen = rig.computeSensors();
    const vFwd = sen.comVel.z;
    const vLat = sen.comVel.x;
    const poseRms = ctrl.lastPoseRms;

    poseSum += poseRms;
    speedSum += vFwd;
    const rPose = Math.exp(-2.5 * poseRms * poseRms);
    const rVel = Math.exp(-1.5 * ((vFwd - cycle.targetSpeed) ** 2 + vLat * vLat));
    const rH = Math.exp(-18 * (pel.pos.y - ctrl.lastRefPelvisY) ** 2);
    const rUp = Math.max(0, Math.min(1, pelUp));
    reward += (0.5 + 0.45 * rPose + 0.25 * rVel + 0.15 * rH + 0.15 * rUp) * dt;

    if (!fell) {
      if (!Number.isFinite(pel.pos.y)) { fell = true; fellReason = 'NaN'; }
      else if (sen.pelvisHeight < 0.58) { fell = true; fellReason = 'pelvis low (<0.58 m)'; }
      else if (pelUp < 0.45) { fell = true; fellReason = 'pelvis tilt'; }
      else if (chUp < 0.35) { fell = true; fellReason = 'chest tilt'; }
      if (fell) fellAt = r3(steps * dt);
    }

    if (f % sampleEvery === 0 || fell || f === maxSteps - 1) {
      const loopIdx = Math.floor(totalPhase);
      const wrapPhase = totalPhase - loopIdx;
      const clipT = s + wrapPhase * cycle.duration;
      refOffset.set(-pStart.x + loopIdx * strideDx, 0, -pStart.z + loopIdx * strideDz);
      poseRigFromBvh(scratch, clip, clipT, refQuats, qTmp, pPel, v1, v2, groundOffset, refOffset);
      frames.push({
        t: r3(steps * dt),
        phase: r3(curPhase),
        bodies: flattenBodies(rig),
        ref: flattenBodies(scratch),
        lFoot: sen.leftFootContact ? 1 : 0,
        rFoot: sen.rightFootContact ? 1 : 0,
        com: [r3(sen.com.x), r3(sen.com.z)],
        icp: [r3(sen.com.x), r3(sen.com.z)],
        dist: r3(pel.pos.z - z0),
        speed: r3(vFwd),
        pelY: r3(pel.pos.y),
        rmsDeg: r1((poseRms * 180) / Math.PI),
        assist: r3(rig.assistStats.work),
        fell: fell ? 1 : 0,
      });
    }

    if (fell) break;
  }

  return {
    kind: 'walk',
    label,
    joints: JOINT_EDGES,
    bodyNames: BODY_NAMES,
    duration: r3(steps * dt),
    dt: r3(dt * sampleEvery),
    summary: {
      survivedSec: r3(steps * dt),
      distanceM: r3(rig.bodies[B.PELVIS].pos.z - z0),
      meanSpeedMps: r3(steps > 0 ? speedSum / steps : 0),
      targetSpeedMps: r3(cycle.targetSpeed),
      meanPoseRmsDeg: r1(steps > 0 ? ((poseSum / steps) * 180) / Math.PI : 180),
      reward: r3(reward),
      assistWork: r3(rig.assistStats.work),
      startPhase: r3(Number(startPhase) || 0),
      zeroResidual: !!zeroResidual,
      fell,
      fellAt,
      fellReason,
    },
    frames,
  };
}

export function recordScenarioClip({ scenarioId, seed = 1, tune = null, seconds = null, label = null }) {
  const sc = DMS_SCENARIOS[scenarioId];
  if (!sc) throw new Error(`Unknown scenario "${scenarioId}". Available: ${Object.keys(DMS_SCENARIOS).join(', ')}`);

  const env = sc.env?.() ?? { heightAt: () => 0, boxes: [] };
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig, sc.config);
  if (tune && typeof tune === 'object') {
    const map = tune.tunables && typeof tune.tunables === 'object' ? tune.tunables : tune;
    dms.tunables.load(map, false);
  }
  const rand = createSeededRng((Number(seed) || 1) * 2654435761);
  const each = sc.setup({ rig, dms, env, rand });
  const totalSec = Math.min(15, Math.max(1, Number(seconds ?? sc.seconds) || 6));
  const dt = 1 / 60;
  const maxSteps = Math.round(totalSec / dt);
  const sampleEvery = 2;

  rig.resetAssistStats();
  const frames = [];
  let maxIcp = 0;
  let fell = false;
  let lastBehaviors = '';

  const boxes = (env.boxes ?? []).map((b) => ({
    cx: r3(b.cx ?? ((b.minX ?? 0) + (b.maxX ?? 0)) * 0.5),
    cy: r3(((b.minY ?? 0) + (b.maxY ?? b.topY ?? 0)) * 0.5),
    cz: r3(b.cz ?? ((b.minZ ?? 0) + (b.maxZ ?? 0)) * 0.5),
    sx: r3(b.hx !== undefined ? b.hx * 2 : (b.maxX ?? 0) - (b.minX ?? 0)),
    sy: r3(b.hy !== undefined ? b.hy * 2 : (b.maxY ?? b.topY ?? 0) - (b.minY ?? 0)),
    sz: r3(b.hz !== undefined ? b.hz * 2 : (b.maxZ ?? 0) - (b.minZ ?? 0)),
  }));

  for (let f = 0; f < maxSteps; f++) {
    each?.(f);
    dms.step(dt, env);
    const sen = rig.computeSensors();
    const active = dms.behaviorNames.filter((_, i) => (dms.activeMask & (1 << i)) !== 0).join('+');
    lastBehaviors = active;
    if (dms.isActive('balance')) {
      if (dms.balance.icpOffset > maxIcp) maxIcp = dms.balance.icpOffset;
    }
    if (dms.isActive('catchFall') || dms.isActive('smartFall') || dms.isActive('bodyRollUp') || dms.isActive('bodyRelax')) {
      fell = true;
    }
    if (f % sampleEvery === 0 || f === maxSteps - 1) {
      frames.push({
        t: r3((f + 1) * dt),
        bodies: flattenBodies(rig),
        lFoot: sen.leftFootContact ? 1 : 0,
        rFoot: sen.rightFootContact ? 1 : 0,
        com: [r3(sen.com.x), r3(sen.com.z)],
        icp: [r3(dms.balance.icp?.x ?? sen.com.x), r3(dms.balance.icp?.z ?? sen.com.z)],
        pelY: r3(rig.bodies[B.PELVIS].pos.y),
        assist: r3(rig.assistStats.work),
        state: active || dms.balance.state,
        fell: fell ? 1 : 0,
      });
    }
  }

  const judged = sc.judge ? sc.judge({ rig, dms, fell }) : undefined;
  const standingAtEnd = dms.isActive('balance') && dms.balance.state === 'standing';
  const passed = judged !== undefined ? judged === null : sc.expected === 'standing' ? standingAtEnd : sc.expected === 'down' ? !standingAtEnd : true;
  const recentEvents = dms.events.last(10).map((ev) => formatDmsEvent(ev));

  return {
    kind: 'scenario',
    label: label ?? `${scenarioId} (seed ${seed})`,
    joints: JOINT_EDGES,
    bodyNames: BODY_NAMES,
    boxes,
    duration: r3(totalSec),
    dt: r3(dt * sampleEvery),
    summary: {
      scenarioId,
      seed: Number(seed) || 1,
      passed,
      failure: typeof judged === 'string' ? judged : null,
      fell,
      maxIcp: r3(maxIcp),
      assistWork: r3(rig.assistStats.work),
      finalBehaviors: lastBehaviors,
      events: recentEvents,
    },
    frames,
  };
}

export function listTunables() {
  const dms = new DmsSupervisor(new ArticulatedHumanoid());
  const keys = dms.tunables.keys();
  const items = keys.map((key) => {
    const sp = dms.tunables.spec(key);
    const group = key.split('.')[0];
    return {
      key,
      group,
      label: sp.label,
      min: sp.min,
      max: sp.max,
      step: sp.step,
      unit: sp.unit ?? '',
      description: sp.description ?? '',
      defaultValue: dms.tunables.defaultValue(key),
    };
  });
  const groups = [...new Set(items.map((it) => it.group))];
  return { count: items.length, groups, items, scenarios: Object.keys(DMS_SCENARIOS) };
}

export function recordDriverClip({
  bvhPath,
  startSec = 0,
  endSec,
  duration = 10,
  pinWeight = 0.85,
  strength = 1.75,
  speedScale = 1.0,
  injury = 0,
  fatigue = 0,
  surfaceDrag = 0,
  impact = 'none', // 'none' | 'shove' | 'knockdown' | 'shot'
  impactAt = 2.2,
  label = 'Game Active-Ragdoll BVH',
  facingYawDeg = 0,
}) {
  const text = readFileSync(bvhPath, 'utf8');
  const rig = new ArticulatedHumanoid();
  const scratch = new ArticulatedHumanoid();
  const clip = parseBvhClip(text, {
    facingYaw: (Number(facingYawDeg) * Math.PI) / 180,
    restHipsY: rig.dims.hipY,
  });
  const s = Math.max(0, Math.min(clip.duration - 0.1, Number(startSec) || 0));
  const e = endSec !== undefined && Number(endSec) > s + 0.1 ? Math.min(clip.duration, Number(endSec)) : clip.duration;
  const cycle = bakeBvhDriverCycle({ name: label, clip, startSec: s, endSec: e, loop: true });
  const dms = new DmsSupervisor(rig);
  const driver = new DmsBvhDriver(
    cycle,
    { pinWeight: Number(pinWeight), strength: Number(strength), speedScale: Number(speedScale) },
    { injury: Number(injury), fatigue: Number(fatigue), surfaceDrag: Number(surfaceDrag) },
  );
  driver.resetRigToStart(rig, 0, 0, 0, 0, 0);
  rig.resetAssistStats();

  const totalSec = Math.min(20, Math.max(2, Number(duration) || 10));
  const dt = 1 / 60;
  const maxSteps = Math.round(totalSec / dt);
  const sampleEvery = 2;
  const impactStep = Math.round(Math.max(0.5, Number(impactAt) || 2.2) / dt);
  const env = { heightAt: () => 0 };

  // Prepare BVH reference side-by-side offset
  const groundOffset = computeBvhGroundOffset(scratch, clip, s, e);
  const pStart = new THREE.Vector3();
  const pEnd = new THREE.Vector3();
  const qTmp = new THREE.Quaternion();
  clip.samplePelvis(s, qTmp, pStart, false);
  clip.samplePelvis(e, qTmp, pEnd, false);
  const strideDx = pEnd.x - pStart.x;
  const strideDz = pEnd.z - pStart.z;
  const refOffset = new THREE.Vector3();
  const refQuats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const pPel = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();

  const frames = [];
  let impactDone = false;
  let resumedAt = null;
  let sawRagdoll = false;
  let minY = 9;
  let rmsSum = 0;

  for (let f = 0; f < maxSteps; f++) {
    if (!impactDone && impact !== 'none' && f === impactStep) {
      impactDone = true;
      if (impact === 'shove') {
        driver.applyImpact(rig, dms, B.CHEST, new THREE.Vector3(24, 0, -10));
      } else if (impact === 'knockdown') {
        driver.applyImpact(rig, dms, B.CHEST, new THREE.Vector3(0, 0, -56));
      } else if (impact === 'shot') {
        driver.applyImpact(rig, dms, B.CHEST, new THREE.Vector3(6, 0, -45), { shot: true, damage: 0.35 });
      }
    }
    driver.step(rig, dms, dt, 0, env);
    if (driver.state === 'ragdoll') sawRagdoll = true;
    if (sawRagdoll && resumedAt === null && driver.state === 'tracking') resumedAt = r3((f + 1) * dt);

    const pel = rig.bodies[B.PELVIS];
    if (pel.pos.y < minY) minY = pel.pos.y;
    rmsSum += driver.lastPoseRms;

    if (f % sampleEvery === 0 || f === maxSteps - 1) {
      const sen = rig.computeSensors();
      const totalPhase = driver.time / cycle.duration;
      const loopIdx = Math.floor(totalPhase);
      const wrapPhase = totalPhase - loopIdx;
      const clipT = s + wrapPhase * cycle.duration;
      refOffset.set(-pStart.x + loopIdx * strideDx, 0, -pStart.z + loopIdx * strideDz);
      poseRigFromBvh(scratch, clip, clipT, refQuats, qTmp, pPel, v1, v2, groundOffset, refOffset);
      frames.push({
        t: r3((f + 1) * dt),
        phase: r3(driver.phase),
        bodies: flattenBodies(rig),
        ref: flattenBodies(scratch),
        lFoot: sen.leftFootContact ? 1 : 0,
        rFoot: sen.rightFootContact ? 1 : 0,
        com: [r3(sen.com.x), r3(sen.com.z)],
        dist: r3(pel.pos.z),
        speed: r3(sen.comVel.z),
        pelY: r3(pel.pos.y),
        rmsDeg: r1((driver.lastPoseRms * 180) / Math.PI),
        assist: r3(rig.assistStats.work),
        state: driver.state,
        fell: driver.state === 'ragdoll' ? 1 : 0,
      });
    }
  }

  return {
    kind: 'walk',
    label,
    joints: JOINT_EDGES,
    bodyNames: BODY_NAMES,
    duration: r3(totalSec),
    dt: r3(dt * sampleEvery),
    summary: {
      survivedSec: r3(totalSec),
      distanceM: r3(rig.bodies[B.PELVIS].pos.z),
      meanSpeedMps: r3(rig.bodies[B.PELVIS].pos.z / totalSec),
      targetSpeedMps: r3(cycle.targetSpeed * Number(speedScale)),
      meanPoseRmsDeg: r1(((rmsSum / maxSteps) * 180) / Math.PI),
      assistWork: r3(rig.assistStats.work),
      impact,
      stumbleCount: driver.stumbleCount,
      ragdollCount: driver.ragdollCount,
      resumedAt,
      minPelvisY: r3(minY),
      fell: false,
      fellAt: null,
      fellReason: null,
    },
    frames,
  };
}

export function runBatchEval(rawOpts = {}) {
  const opts = normalizeEvalParams(rawOpts, 'batch');
  const requested = opts.scenarios ?? Object.keys(DMS_SCENARIOS);
  const unknownScenarios = requested.filter((id) => !Object.hasOwn(DMS_SCENARIOS, id));
  const validIds = requested.filter((id) => Object.hasOwn(DMS_SCENARIOS, id));
  const map = opts.tune;
  const summaries = [];
  const failures = {};
  const perRunByScenario = {};
  for (const id of validIds) {
    const res = runDmsBatch({
      scenario: id,
      runs: opts.runs,
      seed: opts.seed,
      seconds: opts.seconds,
      tune: map,
    });
    summaries.push(res.summary);
    perRunByScenario[res.summary.scenario] = res.results;
    const failed = res.results.filter((r) => !r.success).slice(0, 8).map((r) => ({ seed: r.seed, failure: r.failure ?? '' }));
    if (failed.length) failures[id] = failed;
  }

  let baselineDiff = [];
  let baselineError = null;
  const baselineWarnings = [];
  let baselineRuns = null;
  let baselineSeed = null;
  const allowSubset = opts.allowSubset;
  try {
    const rawBase = JSON.parse(readFileSync(resolve(rootDir, 'docs/dms-baseline.json'), 'utf8'));
    const baseSummaries = unwrapBaselineSummaries(rawBase);
    if (!baseSummaries) {
      baselineError = 'docs/dms-baseline.json is missing a summaries array';
    } else {
      if (rawBase && !Array.isArray(rawBase)) {
        baselineRuns = typeof rawBase.runs === 'number' ? rawBase.runs : null;
        baselineSeed = typeof rawBase.seed === 'number' ? rawBase.seed : null;
        if (baselineRuns !== opts.runs || baselineSeed !== opts.seed) {
          baselineWarnings.push(`Baseline was ${baselineRuns} runs from seed ${baselineSeed}; comparing anyway (exploratory unless protocols match).`);
        }
      }
      if (summaries.length > 0) {
        baselineDiff = compareDmsBaseline(summaries, baseSummaries, {
          allowSubset,
          strictZero: opts.strictZero,
          perRunByScenario,
        });
      } else if (opts.strictZero) {
        baselineDiff = [];
      }
    }
  } catch (err) {
    baselineError = err?.message || 'Failed to read docs/dms-baseline.json';
  }

  const assistSummary = summarizeBatchAssistance(summaries, perRunByScenario);
  const outcome = evaluateBatchOutcome({
    summaries,
    regressions: baselineDiff,
    unknownScenarios,
    strictZero: opts.strictZero,
    baselineError,
  });

  return {
    timestamp: new Date().toISOString(),
    runs: opts.runs,
    seed: opts.seed,
    seconds: opts.seconds ?? null,
    scenarios: requested,
    unknownScenarios,
    allowSubset,
    strictZero: opts.strictZero,
    hasTune: Boolean(map && Object.keys(map).length > 0),
    tuneCount: map ? Object.keys(map).length : 0,
    summaries,
    failures,
    regressions: baselineDiff,
    assistSummary,
    status: outcome.passed && baselineWarnings.length ? 'exploratory' : outcome.status,
    passed: outcome.passed && !baselineWarnings.length,
    reasons: outcome.reasons,
    strictZeroViolations: outcome.strictZeroViolations,
    baselineWarnings,
    baselineError,
  };
}

export function runRealismEval(rawOpts = {}) {
  const opts = normalizeEvalParams(rawOpts, 'realism');
  const map = opts.tune;
  const report = runDmsRealism({ runs: opts.runs, seed: opts.seed, tune: map });
  let baselineDiff = [];
  let baselineError = null;
  const baselineWarnings = [];
  try {
    const base = JSON.parse(readFileSync(resolve(rootDir, 'docs/dms-realism-baseline.json'), 'utf8'));
    if (base.runs !== opts.runs || base.seed !== opts.seed) {
      baselineWarnings.push(`Baseline was ${base.runs} runs from seed ${base.seed}; comparing anyway (exploratory unless protocols match).`);
    }
    if (base.complete === undefined || !base.diagnostic) {
      baselineWarnings.push('Baseline predates M2b coverage fields; coverage history is incomplete.');
    }
    baselineDiff = compareDmsRealism(report, base);
  } catch (err) {
    baselineError = err?.message || 'Failed to read docs/dms-realism-baseline.json';
  }
  const outcome = evaluateRealismOutcome({
    report,
    regressions: baselineDiff,
    strictZero: opts.strictZero,
    baselineError,
  });
  return {
    timestamp: new Date().toISOString(),
    runs: opts.runs,
    seed: opts.seed,
    strictZero: opts.strictZero,
    hasTune: Boolean(map && Object.keys(map).length > 0),
    tuneCount: map ? Object.keys(map).length : 0,
    report,
    formatted: formatDmsRealism(report),
    regressions: baselineDiff,
    assistCounters: report.assistCounters ?? null,
    coverage: outcome.coverage,
    status: outcome.passed && baselineWarnings.length ? 'exploratory' : outcome.status,
    passed: outcome.passed && !baselineWarnings.length,
    reasons: outcome.reasons,
    strictZeroViolations: outcome.strictZeroViolations,
    baselineWarnings,
    baselineError,
  };
}

// CLI mode (when spawned by server.mjs so heavy sims never block HTTP/SSE)
if (process.argv[1] && resolve(process.argv[1]) === resolve(__filenameFix())) {
  const cmd = process.argv[2];
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const payload = input.trim() ? JSON.parse(input) : {};
  let out;
  switch (cmd) {
    case 'inspectBvh': out = inspectBvh(payload); break;
    case 'recordBvhClip': out = recordBvhClip(payload); break;
    case 'recordWalkClip': out = recordWalkClip(payload); break;
    case 'recordDriverClip': out = recordDriverClip(payload); break;
    case 'recordScenarioClip': out = recordScenarioClip(payload); break;
    case 'listTunables': out = listTunables(); break;
    case 'runBatchEval': out = runBatchEval(payload); break;
    case 'runRealismEval': out = runRealismEval(payload); break;
    default: throw new Error(`Unknown command: ${cmd}`);
  }
  process.stdout.write(JSON.stringify(out));
}

function __filenameFix() {
  return fileURLToPath(import.meta.url);
}
