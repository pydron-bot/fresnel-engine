/**
 * M4 Frozen Evaluation Harness (`scripts/dms-eval-m4.ts`).
 *
 * Evaluates balance (4-way matched-yaw + 250 N x 0.2 s roadmap push), falling (push-to-impact &
 * loss-of-balance-to-impact separately), and recovery (squat -> kneel -> side -> prone -> supine ladder)
 * on disjoint held-out seeds (30001..30024; zero overlap with training seed 42, baseline 1..48, or diagnostic 8101..8105).
 *
 *   npx vite-node scripts/dms-eval-m4.ts
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  DmsSupervisor,
  seededRandom,
  type DmsSupervisorConfig,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };
const EVAL_SEEDS = Array.from({ length: 24 }, (_, i) => 30001 + i);

interface Profile {
  name: string;
  config: Partial<DmsSupervisorConfig>;
  tune: Record<string, number>;
}

const PROFILES: Profile[] = [
  { name: 'assisted', config: {}, tune: {} },
  { name: 'reduced_0.5', config: { getUpAssist: 0.5 }, tune: { 'balance.assist': 0.5 } },
  { name: 'strict_proc', config: { getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
  { name: 'strict_learned', config: { useLearnedBalance: true, useLearnedGetUp: true, getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
];

const qtile = (xs: number[], q: number) => {
  if (!xs.length) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN);
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const wilsonHalf = (k: number, n: number) => {
  if (!n) return 0;
  const z = 1.96;
  const p = k / n;
  return (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n);
};

// ---- Experiment 1: Balance (4 directions + 250 N x 0.2 s roadmap force-over-time push) ----
function evalBalance() {
  console.log('\n=== M4 EXPERIMENT 1: BALANCE (250 N x 0.2 s = 50 N·s, matched yaw, n=24/dir/mode) ===');
  console.log('profile         dir   surv (95% CI)     upright  stepped  pUp_end  slide_m  sat%   work_med  work_p90  imp_med');
  const dirs: Array<{ name: string; rel: number }> = [
    { name: 'fwd', rel: 0 },
    { name: 'back', rel: Math.PI },
    { name: 'latL', rel: -Math.PI / 2 },
    { name: 'latR', rel: Math.PI / 2 },
  ];
  const PUSH_FRAMES = 12; // 0.2 s at 60 Hz
  const PER_TICK = (250 * 0.2) / PUSH_FRAMES; // 50 N·s total over 0.2 s
  for (const prof of PROFILES) {
    for (const dir of dirs) {
      let surv = 0;
      let upright = 0;
      let stepped = 0;
      const pUps: number[] = [];
      const slides: number[] = [];
      const sats: number[] = [];
      const works: number[] = [];
      const imps: number[] = [];
      for (const seed of EVAL_SEEDS) {
        const rand = seededRandom(seed * 1103515245);
        const yaw = rand() * Math.PI * 2;
        const rig = new ArticulatedHumanoid();
        rig.resetStanding(0, 0, 0, yaw);
        const dms = new DmsSupervisor(rig, { ...prof.config, autoGetUp: false });
        if (Object.keys(prof.tune).length) dms.tunables.load(prof.tune);
        dms.reset(yaw);
        rig.resetAssistStats();
        const a = yaw + dir.rel + (rand() - 0.5) * 0.1;
        const push = new THREE.Vector3(Math.sin(a) * PER_TICK, 0, Math.cos(a) * PER_TICK);
        const up = new THREE.Vector3();
        let fell = false;
        let didStep = false;
        let satSteps = 0;
        const startX = rig.bodies[B.PELVIS].pos.x;
        const startZ = rig.bodies[B.PELVIS].pos.z;
        for (let f = 0; f < 360; f++) {
          if (f >= 40 && f < 40 + PUSH_FRAMES) rig.applyImpulseAtBody(B.CHEST, push);
          dms.step(DT, FLAT);
          if (dms.balance.state === 'fallen' || !dms.isActive('balance')) fell = true;
          if (dms.balance.state === 'stepping' || dms.balance.state === 'stumbling') didStep = true;
          for (let j = 0; j < J.COUNT; j++) if (rig.motorLoad[j] >= 1) { satSteps++; break; }
        }
        const p = rig.bodies[B.PELVIS];
        const pUp = up.set(0, 1, 0).applyQuaternion(p.quat).y;
        const cUp = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
        if (!fell) surv++;
        if (dms.sensorsView.pelvisHeight > 0.72 && pUp > 0.75 && cUp > 0.70) upright++;
        if (didStep) stepped++;
        pUps.push(pUp);
        slides.push(Math.hypot(p.pos.x - startX, p.pos.z - startZ));
        sats.push(satSteps / 360);
        works.push(rig.assistStats.work);
        imps.push(rig.assistStats.linearImpulse);
      }
      const ci = Math.round(wilsonHalf(surv, EVAL_SEEDS.length) * 100);
      const pct = Math.round((surv / EVAL_SEEDS.length) * 100);
      console.log(
        `${prof.name.padEnd(15)} ${dir.name.padEnd(5)} ${`${surv}/24 (${pct}%±${ci}%)`.padEnd(17)} ${`${upright}/24`.padEnd(8)} ${`${stepped}/24`.padEnd(8)} ${fmt(qtile(pUps, 0.5), 3).padStart(7)}  ${fmt(qtile(slides, 0.5), 2).padStart(7)}  ${fmt(mean(sats) * 100, 1).padStart(5)}  ${fmt(qtile(works, 0.5), 0).padStart(8)}  ${fmt(qtile(works, 0.9), 0).padStart(8)}  ${fmt(qtile(imps, 0.5), 0).padStart(7)}`,
      );
    }
  }
}

// ---- Experiment 2: Falling (push-to-pelvis impact vs loss-of-balance-to-impact) ----
function evalFalling() {
  console.log('\n=== M4 EXPERIMENT 2: FALLING (hard push 100–140 N·s over 8 ticks, n=24/mode) ===');
  console.log('profile         fell   push->imp_med  push->imp_p90  lob->imp_med  head_p90  minY_pelvis  work_med');
  for (const prof of PROFILES) {
    let fellCount = 0;
    const pushToImp: number[] = [];
    const lobToImp: number[] = [];
    const headSpeeds: number[] = [];
    let minPelvisY = Infinity;
    const works: number[] = [];
    for (const seed of EVAL_SEEDS) {
      const rand = seededRandom(seed * 2246822519);
      const yaw = rand() * Math.PI * 2;
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, yaw);
      const dms = new DmsSupervisor(rig, { ...prof.config, autoGetUp: false });
      if (Object.keys(prof.tune).length) dms.tunables.load(prof.tune);
      dms.reset(yaw);
      rig.resetAssistStats();
      const mag = 100 + rand() * 40;
      const rel = rand() * Math.PI * 2;
      const per = new THREE.Vector3(Math.sin(yaw + rel), 0, Math.cos(yaw + rel)).multiplyScalar(mag / 8);
      const prevHead = new THREE.Vector3();
      let lobAt = -1;
      let impAt = -1;
      let headWasDown = false;
      let headPeak = 0;
      const pushAt = 30;
      for (let f = 0; f < 300; f++) {
        if (f >= pushAt && f < pushAt + 8) rig.applyImpulseAtBody(B.CHEST, per);
        prevHead.copy(rig.bodies[B.HEAD].vel);
        dms.step(DT, FLAT);
        minPelvisY = Math.min(minPelvisY, rig.bodies[B.PELVIS].pos.y);
        if (lobAt < 0 && (dms.balance.state === 'fallen' || !dms.isActive('balance'))) lobAt = f;
        if (lobAt >= 0 && impAt < 0 && rig.bodies[B.PELVIS].inContact && rig.bodies[B.PELVIS].pos.y < 0.45) impAt = f;
        if (lobAt >= 0) {
          const down = rig.bodies[B.HEAD].inContact;
          if (down && !headWasDown) headPeak = Math.max(headPeak, prevHead.length());
          headWasDown = down;
        }
      }
      if (lobAt >= 0) {
        fellCount++;
        if (impAt >= 0) {
          pushToImp.push((impAt - pushAt) * DT);
          lobToImp.push((impAt - lobAt) * DT);
        }
        headSpeeds.push(headPeak);
      }
      works.push(rig.assistStats.work);
    }
    console.log(
      `${prof.name.padEnd(15)} ${`${fellCount}/24`.padEnd(6)} ${fmt(qtile(pushToImp, 0.5), 3).padStart(13)}  ${fmt(qtile(pushToImp, 0.9), 3).padStart(13)}  ${fmt(qtile(lobToImp, 0.5), 3).padStart(12)}  ${fmt(qtile(headSpeeds, 0.9), 2).padStart(8)}  ${fmt(minPelvisY, 3).padStart(11)}  ${fmt(qtile(works, 0.5), 0).padStart(8)}`,
    );
  }
}

// ---- Experiment 3: Recovery ladder (squat -> kneel -> sideL -> prone -> supine) ----
type StartPose = 'squat' | 'kneel' | 'sideL' | 'prone' | 'supine';
function setupStartPose(rig: ArticulatedHumanoid, pose: StartPose, yaw: number) {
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

function evalRecovery() {
  console.log('\n=== M4 EXPERIMENT 3: RECOVERY LADDER (n=12/pose/mode for speed, held-out seeds 30001..30012) ===');
  console.log('profile         pose    init   rose   handoff  hold2s  work_med  peakLoad');
  const poses: StartPose[] = ['squat', 'kneel', 'sideL', 'prone', 'supine'];
  for (const prof of PROFILES) {
    for (const pose of poses) {
      let init = 0;
      let rose = 0;
      let handoff = 0;
      let hold2s = 0;
      const works: number[] = [];
      let peakLoad = 0;
      for (const seed of EVAL_SEEDS.slice(0, 12)) {
        const rand = seededRandom(seed * 3266489917);
        const yaw = rand() * Math.PI * 2;
        const rig = new ArticulatedHumanoid();
        const dms = new DmsSupervisor(rig, { ...prof.config, autoGetUp: true });
        if (Object.keys(prof.tune).length) dms.tunables.load(prof.tune);
        setupStartPose(rig, pose, yaw);
        dms.reset(yaw);
        dms.send('getUp');
        rig.resetAssistStats();
        let sawInit = false;
        let sawLow = pose !== 'squat';
        let sawRose = false;
        let sawHandoff = false;
        let holdTicks = 0;
        let maxHoldTicks = 0;
        let handoffCount = 0;
        let riseDropReason = '';
        for (let f = 0; f < 900; f++) {
          dms.step(DT, FLAT);
          if (dms.isActive('getUp')) sawInit = true;
          if (dms.sensorsView.pelvisHeight < 0.65) sawLow = true;
          if (sawInit && sawLow && dms.sensorsView.pelvisHeight >= 0.72) sawRose = true;
          if (sawInit && dms.isActive('balance') && dms.balance.state !== 'fallen') {
            if (!sawHandoff) handoffCount++;
            sawHandoff = true;
            if (dms.sensorsView.pelvisHeight >= 0.72) holdTicks++;
            else {
              if (!riseDropReason) riseDropReason = `h=${dms.sensorsView.pelvisHeight.toFixed(2)}`;
              holdTicks = 0;
            }
            maxHoldTicks = Math.max(maxHoldTicks, holdTicks);
          } else {
            if (sawHandoff && !riseDropReason) riseDropReason = `state=${dms.balance.state},active=${dms.getTelemetry().activeBehaviors.join('+')}`;
            holdTicks = 0;
          }
          for (let j = 0; j < J.COUNT; j++) peakLoad = Math.max(peakLoad, rig.motorLoad[j]);
        }
        if (sawInit) init++;
        if (sawRose) rose++;
        if (sawHandoff) handoff++;
        if (maxHoldTicks >= 120) hold2s++;
        works.push(rig.assistStats.work);
      }
      console.log(
        `${prof.name.padEnd(15)} ${pose.padEnd(7)} ${`${init}/12`.padEnd(6)} ${`${rose}/12`.padEnd(6)} ${`${handoff}/12`.padEnd(8)} ${`${hold2s}/12`.padEnd(7)} ${fmt(qtile(works, 0.5), 0).padStart(8)}  ${fmt(peakLoad, 2).padStart(8)}`,
      );
    }
  }
}

evalBalance();
evalFalling();
evalRecovery();
