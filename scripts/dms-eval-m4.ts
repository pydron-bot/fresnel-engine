/**
 * M4 Frozen Evaluation Harness — Corrected Physical Metrics (`scripts/dms-eval-m4.ts`, Follow-up Sec 3).
 *
 * - Wilson score 95% confidence intervals centered on the Wilson midpoint (endpoints always in [0, 1]).
 * - Post-push foot-off & touchdown stepping detection (never counts stumbling or pre-push chatter).
 * - Tangential planted foot slip reported separately from net pelvis travel.
 * - Falling separates pre-push falls, head contact incidence, and conditional previous-tick head speed proxy.
 * - Per-shape minimum probe clearance across ALL 21 bodies (not pelvis center height alone).
 * - Note: Recovery ladder lives in `scripts/dms-recovery-eval.ts` (validated whole-body fixtures, Sec 1).
 *
 *   npx vite-node scripts/dms-eval-m4.ts [--json out.json]
 */
import { writeFileSync } from 'node:fs';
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
const LIFT_FRAMES = 3;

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

export function wilsonInterval(k: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0];
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return [Math.max(0, center - half), Math.min(1, center + half)];
}

/** Minimum world Y across every body's contact probe spheres (detects non-pelvis tunneling). */
export function minAllBodyProbeClearance(rig: ArticulatedHumanoid): number {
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

const qtile = (xs: number[], q: number) => {
  if (!xs.length) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : Number.NaN);
const fmt = (x: number, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : '—');
const fmtCi = (k: number, n: number) => {
  const [lo, hi] = wilsonInterval(k, n);
  return `${k}/${n} [${Math.round(lo * 100)}–${Math.round(hi * 100)}%]`;
};

function evalBalance(records: unknown[]) {
  console.log('\n=== M4 EXPERIMENT 1: BALANCE (250 N x 0.2 s = 50 N·s, matched yaw, n=24/dir/mode) ===');
  console.log('profile         dir   surv [95% Wilson]    upright  stepOff  touchDn  pUp_end  pelvis_m  slip_m  sat%   work_med  imp_med  ang_med');
  const dirs: Array<{ name: string; rel: number }> = [
    { name: 'fwd', rel: 0 },
    { name: 'back', rel: Math.PI },
    { name: 'latL', rel: -Math.PI / 2 },
    { name: 'latR', rel: Math.PI / 2 },
  ];
  const PUSH_AT = 40;
  const PUSH_FRAMES = 12; // 0.2 s at 60 Hz
  const PER_TICK = (250 * 0.2) / PUSH_FRAMES;
  const FEET = [B.FOOT_L, B.FOOT_R] as const;
  const TOES = [B.TOE_L, B.TOE_R] as const;

  for (const prof of PROFILES) {
    for (const dir of dirs) {
      let surv = 0;
      let upright = 0;
      let stepOff = 0;
      let touchDn = 0;
      const pUps: number[] = [];
      const pelvisTravels: number[] = [];
      const footSlips: number[] = [];
      const sats: number[] = [];
      const works: number[] = [];
      const imps: number[] = [];
      const angs: number[] = [];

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
        let prePushFall = false;
        const airFrames = [0, 0];
        const wasPlanted = [false, false];
        const prevFootX = [rig.bodies[FEET[0]].pos.x, rig.bodies[FEET[1]].pos.x];
        const prevFootZ = [rig.bodies[FEET[0]].pos.z, rig.bodies[FEET[1]].pos.z];
        let tookOff = false;
        let touchedDown = false;
        let plantedSlip = 0;
        let satSteps = 0;
        const startX = rig.bodies[B.PELVIS].pos.x;
        const startZ = rig.bodies[B.PELVIS].pos.z;

        for (let f = 0; f < 360; f++) {
          if (f >= PUSH_AT && f < PUSH_AT + PUSH_FRAMES) rig.applyImpulseAtBody(B.CHEST, push);
          dms.step(DT, FLAT);
          if (dms.balance.state === 'fallen' || !dms.isActive('balance')) {
            fell = true;
            if (f < PUSH_AT) prePushFall = true;
          }
          for (let k = 0; k < 2; k++) {
            const fb = rig.bodies[FEET[k]];
            const tb = rig.bodies[TOES[k]];
            const contact = fb.inContact || tb.inContact;
            if (f >= PUSH_AT) {
              if (contact) {
                if (wasPlanted[k]) {
                  plantedSlip += Math.hypot(fb.pos.x - prevFootX[k], fb.pos.z - prevFootZ[k]);
                }
                if (tookOff && airFrames[k] >= LIFT_FRAMES) touchedDown = true;
                airFrames[k] = 0;
              } else if (!fell) {
                airFrames[k]++;
                if (airFrames[k] === LIFT_FRAMES) tookOff = true;
              }
            }
            wasPlanted[k] = contact;
            prevFootX[k] = fb.pos.x;
            prevFootZ[k] = fb.pos.z;
          }
          for (let j = 0; j < J.COUNT; j++) if (rig.motorLoad[j] >= 1) { satSteps++; break; }
        }
        const p = rig.bodies[B.PELVIS];
        const pUp = up.set(0, 1, 0).applyQuaternion(p.quat).y;
        const cUp = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
        const isUp = dms.sensorsView.pelvisHeight > 0.72 && pUp > 0.75 && cUp > 0.70;
        if (!fell) surv++;
        if (isUp) upright++;
        if (tookOff) stepOff++;
        if (touchedDown) touchDn++;
        const travel = Math.hypot(p.pos.x - startX, p.pos.z - startZ);
        pUps.push(pUp);
        pelvisTravels.push(travel);
        footSlips.push(plantedSlip);
        sats.push(satSteps / 360);
        works.push(rig.assistStats.work);
        imps.push(rig.assistStats.linearImpulse);
        angs.push(rig.assistStats.angularImpulse);
        records.push({
          exp: 'balance',
          profile: prof.name,
          dir: dir.name,
          seed,
          survived: !fell,
          prePushFall,
          upright: isUp,
          steppedOffPostPush: tookOff,
          touchedDownPostPush: touchedDown,
          pelvisUpEnd: +pUp.toFixed(4),
          pelvisTravelM: +travel.toFixed(3),
          plantedFootSlipM: +plantedSlip.toFixed(3),
          workJ: +rig.assistStats.work.toFixed(2),
          impulseNs: +rig.assistStats.linearImpulse.toFixed(2),
          angImpulseNms: +rig.assistStats.angularImpulse.toFixed(2),
        });
      }
      console.log(
        `${prof.name.padEnd(15)} ${dir.name.padEnd(5)} ${fmtCi(surv, EVAL_SEEDS.length).padEnd(20)} ${`${upright}/24`.padEnd(8)} ${`${stepOff}/24`.padEnd(8)} ${`${touchDn}/24`.padEnd(8)} ${fmt(qtile(pUps, 0.5), 3).padStart(7)}  ${fmt(qtile(pelvisTravels, 0.5), 2).padStart(8)}  ${fmt(qtile(footSlips, 0.5), 2).padStart(6)}  ${fmt(mean(sats) * 100, 1).padStart(5)}  ${fmt(qtile(works, 0.5), 0).padStart(8)}  ${fmt(qtile(imps, 0.5), 0).padStart(7)}  ${fmt(qtile(angs, 0.5), 0).padStart(7)}`,
      );
    }
  }
}

function evalFalling(records: unknown[]) {
  console.log('\n=== M4 EXPERIMENT 2: FALLING (hard push 100–140 N·s over 8 ticks, n=24/mode) ===');
  console.log('profile         prePush  postFall  headHit  push->imp_med  lob->imp_med  head_prevTick_p90*  minShapeY  work_med');
  const PUSH_AT = 30;
  for (const prof of PROFILES) {
    let prePush = 0;
    let postFall = 0;
    let headHit = 0;
    const pushToImp: number[] = [];
    const lobToImp: number[] = [];
    const headSpeedsConditional: number[] = [];
    let minShapeY = Infinity;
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
      let didHeadContact = false;
      let headPeakProxy = 0;
      let runMinShape = Infinity;

      for (let f = 0; f < 300; f++) {
        if (f >= PUSH_AT && f < PUSH_AT + 8) rig.applyImpulseAtBody(B.CHEST, per);
        prevHead.copy(rig.bodies[B.HEAD].vel);
        dms.step(DT, FLAT);
        const sy = minAllBodyProbeClearance(rig);
        if (sy < runMinShape) runMinShape = sy;
        if (sy < minShapeY) minShapeY = sy;
        if (lobAt < 0 && (dms.balance.state === 'fallen' || !dms.isActive('balance'))) lobAt = f;
        if (lobAt >= 0 && impAt < 0 && rig.bodies[B.PELVIS].inContact && rig.bodies[B.PELVIS].pos.y < 0.45) impAt = f;
        if (lobAt >= 0) {
          const down = rig.bodies[B.HEAD].inContact;
          if (down && !headWasDown) {
            didHeadContact = true;
            headPeakProxy = Math.max(headPeakProxy, prevHead.length());
          }
          headWasDown = down;
        }
      }
      if (lobAt >= 0 && lobAt < PUSH_AT) prePush++;
      else if (lobAt >= PUSH_AT) {
        postFall++;
        if (impAt >= 0) {
          pushToImp.push((impAt - PUSH_AT) * DT);
          lobToImp.push((impAt - lobAt) * DT);
        }
        if (didHeadContact) {
          headHit++;
          headSpeedsConditional.push(headPeakProxy);
        }
      }
      works.push(rig.assistStats.work);
      records.push({
        exp: 'falling',
        profile: prof.name,
        seed,
        prePushFall: lobAt >= 0 && lobAt < PUSH_AT,
        postPushFall: lobAt >= PUSH_AT,
        headContact: didHeadContact,
        headSpeedPrevTickProxy: didHeadContact ? +headPeakProxy.toFixed(3) : null,
        pushToImpactS: lobAt >= PUSH_AT && impAt >= 0 ? +((impAt - PUSH_AT) * DT).toFixed(3) : null,
        lobToImpactS: lobAt >= PUSH_AT && impAt >= 0 ? +((impAt - lobAt) * DT).toFixed(3) : null,
        minShapeClearanceM: +runMinShape.toFixed(4),
        workJ: +rig.assistStats.work.toFixed(2),
      });
    }
    console.log(
      `${prof.name.padEnd(15)} ${`${prePush}/24`.padEnd(8)} ${`${postFall}/24`.padEnd(9)} ${`${headHit}/${postFall}`.padEnd(8)} ${fmt(qtile(pushToImp, 0.5), 3).padStart(13)}  ${fmt(qtile(lobToImp, 0.5), 3).padStart(12)}  ${fmt(qtile(headSpeedsConditional, 0.9), 2).padStart(18)}  ${fmt(minShapeY, 4).padStart(9)}  ${fmt(qtile(works, 0.5), 0).padStart(8)}`,
    );
  }
  console.log('* head_prevTick_p90 is a pre-step velocity proxy conditional on head ground contact (no substep contact velocity exported).');
}

function main() {
  const outIdx = process.argv.indexOf('--json');
  const jsonPath = outIdx >= 0 ? process.argv[outIdx + 1] : undefined;
  const records: unknown[] = [];
  evalBalance(records);
  evalFalling(records);
  console.log('\nNote: Recovery ladder moved to validated scripts/dms-recovery-eval.ts (Follow-up Sec 1).');
  if (jsonPath) {
    writeFileSync(jsonPath, JSON.stringify({ protocol: 'm4-eval-v2', seeds: EVAL_SEEDS, records }, null, 1));
    console.log(`Wrote ${records.length} per-case records to ${jsonPath}`);
  }
}

if (!process.env.VITEST) main();
