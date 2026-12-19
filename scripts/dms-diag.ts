/**
 * Headless DMS diagnostic runner (M1a): separates physical outcome, supervisor state label, and scenario judge
 * across default, procedural-zero, learned-balance-only, and learned-both modes.
 *
 *   npx vite-node scripts/dms-diag.ts
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DmsSupervisor,
  seededRandom,
  type DmsBehaviorName,
  type DmsSupervisorConfig,
} from '../src/kits/characters/index';

const B = ARTICULATED_BODY;
const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };
const FALL_REACTIONS: readonly DmsBehaviorName[] = ['catchFall', 'smartFall', 'bodyRollUp', 'bodyRelax'];

interface ModeSpec {
  name: string;
  config: Partial<DmsSupervisorConfig>;
  tune: Record<string, number>;
}

const MODES: ModeSpec[] = [
  { name: 'default', config: {}, tune: {} },
  { name: 'proc_zero', config: { getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
  { name: 'learned_bal', config: { useLearnedBalance: true, useLearnedGetUp: false, getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
  { name: 'learned_both', config: { useLearnedBalance: true, useLearnedGetUp: true, getUpAssist: 0 }, tune: { 'balance.assist': 0 } },
];

type FixtureKind =
  | 'quiet_old_yaw'
  | 'quiet_matched_yaw'
  | 'quiet_mismatch_yaw'
  | 'shove_old_yaw'
  | 'shove_matched_yaw'
  | 'shove_mismatch_yaw'
  | 'knockdown';

interface RunDiag {
  fixture: FixtureKind;
  mode: string;
  seed: number;
  inputYaw: number;
  targetYaw: number;
  impulseMag: number;
  finalPelvisH: number;
  minPelvisH: number;
  finalPelvisUpY: number;
  minPelvisUpY: number;
  finalChestUpY: number;
  finalSpeedSq: number;
  maxSpeedSq: number;
  stumbleFrames: number;
  standingFrames: number;
  finalState: string;
  activeAtEnd: string[];
  firstFallAt: number | null;
  firstFallBehavior: string | null;
  firstPelvisImpactAt: number | null;
  recoveredAt: number | null;
  physicalUprightAtEnd: boolean;
  scenarioPass: boolean;
  scenarioReason: string | null;
  assistWork: number;
  assistImpulse: number;
  assistAngularImpulse: number;
  stateTransitions: Array<{ t: number; from: string; to: string }>;
  tailSamples?: Array<{ t: number; pelvisH: number; pelvisUpY: number; chestUpY: number; horizV: number; vertV: number; speedSq: number; state: string; feet: string }>;
}

const lerp = THREE.MathUtils.lerp;

function runDiag(fixture: FixtureKind, mode: ModeSpec, seed: number, captureTail = false): RunDiag {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig, { ...mode.config });
  if (Object.keys(mode.tune).length) dms.tunables.load(mode.tune);

  const rand = seededRandom(seed * 2654435761);
  const isQuiet = fixture.startsWith('quiet');
  const isKnockdown = fixture === 'knockdown';
  const seconds = isKnockdown ? 25 : 8;
  const steps = Math.round(seconds / DT);

  let inputYaw = 0;
  let targetYaw = 0;
  let impulseMag = 0;
  const push = new THREE.Vector3();

  if (isKnockdown) {
    const yaw = rand() * Math.PI * 2;
    inputYaw = yaw;
    targetYaw = yaw;
    rig.resetStanding(0, 0, 0, yaw);
    dms.reset(yaw);
    const a = rand() * Math.PI * 2;
    const mag = lerp(45, 75, rand());
    impulseMag = mag * Math.hypot(1, 4);
    rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(Math.sin(a), 4, Math.cos(a)).multiplyScalar(mag));
    dms.send('catchFall');
  } else {
    const rYaw = rand() * Math.PI * 2;
    inputYaw = rYaw;
    if (fixture.endsWith('old_yaw')) targetYaw = dms.balance.config.desiredYaw; // 0
    else if (fixture.endsWith('matched_yaw')) targetYaw = rYaw;
    else targetYaw = rYaw + Math.PI / 2;
    rig.resetStanding(0, 0, 0, inputYaw);
    dms.reset(targetYaw);

    const a = rand() * Math.PI * 2;
    const mag = lerp(10, 60, rand());
    const per = mag / 8;
    push.set(Math.sin(a) * per, 0, Math.cos(a) * per);
    impulseMag = isQuiet ? 0 : mag;
  }

  let firstFallAt: number | null = null;
  let firstFallBehavior: string | null = null;
  let firstPelvisImpactAt: number | null = null;
  let recoveredAt: number | null = null;
  let fell = false;
  let stoodAfterFall = false;

  const off = dms.events.onEvent((e) => {
    if (e.kind === 'start' && e.behavior && FALL_REACTIONS.includes(e.behavior)) {
      if (!fell) {
        firstFallAt = e.step * DT;
        firstFallBehavior = e.behavior;
      }
      fell = true;
      stoodAfterFall = false;
    }
    if (e.kind === 'balance' && e.what === 'standing' && fell && !stoodAfterFall) {
      recoveredAt = e.step * DT;
      stoodAfterFall = true;
    }
  });

  rig.resetAssistStats();
  const up = new THREE.Vector3();
  let minPelvisH = Infinity;
  let minPelvisUpY = Infinity;
  let maxSpeedSq = 0;
  let stumbleFrames = 0;
  let standingFrames = 0;
  let prevState = dms.balance.state;
  const stateTransitions: Array<{ t: number; from: string; to: string }> = [];
  const tailSamples: RunDiag['tailSamples'] = captureTail ? [] : undefined;

  for (let f = 0; f < steps; f++) {
    if (!isQuiet && !isKnockdown && f >= 30 && f < 38) {
      rig.applyImpulseAtBody(B.CHEST, push);
    }
    dms.step(DT, FLAT);
    const pelvis = rig.bodies[B.PELVIS];
    const chest = rig.bodies[B.CHEST];
    const pelvisUpY = up.set(0, 1, 0).applyQuaternion(pelvis.quat).y;
    const chestUpY = up.set(0, 1, 0).applyQuaternion(chest.quat).y;
    const pelvisH = dms.sensorsView.pelvisHeight;
    const speedSq = pelvis.frameVel.lengthSq();
    minPelvisH = Math.min(minPelvisH, pelvisH);
    minPelvisUpY = Math.min(minPelvisUpY, pelvisUpY);
    maxSpeedSq = Math.max(maxSpeedSq, speedSq);
    if (firstPelvisImpactAt === null && pelvis.inContact && pelvisH < 0.45) {
      firstPelvisImpactAt = f * DT;
    }
    const st = dms.balance.state;
    if (st === 'stumbling') stumbleFrames++;
    if (st === 'standing') standingFrames++;
    if (st !== prevState) {
      if (stateTransitions.length < 20) stateTransitions.push({ t: +(f * DT).toFixed(3), from: prevState, to: st });
      prevState = st;
    }
    if (tailSamples && (f >= steps - 30 || f % 60 === 0)) {
      tailSamples.push({
        t: +(f * DT).toFixed(3),
        pelvisH: +pelvisH.toFixed(3),
        pelvisUpY: +pelvisUpY.toFixed(4),
        chestUpY: +chestUpY.toFixed(4),
        horizV: +Math.hypot(pelvis.frameVel.x, pelvis.frameVel.z).toFixed(3),
        vertV: +pelvis.frameVel.y.toFixed(3),
        speedSq: +speedSq.toFixed(4),
        state: st,
        feet: `${dms.sensorsView.leftFootContact ? 'L' : '-'}${dms.sensorsView.rightFootContact ? 'R' : '-'}`,
      });
    }
  }
  off();

  const pelvis = rig.bodies[B.PELVIS];
  const chest = rig.bodies[B.CHEST];
  const finalPelvisH = dms.sensorsView.pelvisHeight;
  const finalPelvisUpY = up.set(0, 1, 0).applyQuaternion(pelvis.quat).y;
  const finalChestUpY = up.set(0, 1, 0).applyQuaternion(chest.quat).y;
  const finalSpeedSq = pelvis.frameVel.lengthSq();
  const physicalUprightAtEnd = finalPelvisH > 0.72 && finalPelvisUpY > 0.75 && finalChestUpY > 0.70;
  const tel = dms.getTelemetry();

  let scenarioPass: boolean;
  let scenarioReason: string | null = null;
  if (isKnockdown) {
    scenarioPass = dms.isActive('balance') && dms.balance.state === 'standing';
    if (!scenarioPass) scenarioReason = `not standing (${tel.activeBehaviors.join(',')}; bal=${dms.balance.state})`;
  } else {
    scenarioPass = !fell && dms.isActive('balance') && dms.balance.state === 'standing';
    if (fell) scenarioReason = `fell (${firstFallBehavior} @ ${firstFallAt?.toFixed(2)}s)`;
    else if (!scenarioPass) scenarioReason = `still ${dms.balance.state}`;
  }

  return {
    fixture,
    mode: mode.name,
    seed,
    inputYaw: +inputYaw.toFixed(3),
    targetYaw: +targetYaw.toFixed(3),
    impulseMag: +impulseMag.toFixed(1),
    finalPelvisH: +finalPelvisH.toFixed(3),
    minPelvisH: +minPelvisH.toFixed(3),
    finalPelvisUpY: +finalPelvisUpY.toFixed(4),
    minPelvisUpY: +minPelvisUpY.toFixed(4),
    finalChestUpY: +finalChestUpY.toFixed(4),
    finalSpeedSq: +finalSpeedSq.toFixed(4),
    maxSpeedSq: +maxSpeedSq.toFixed(4),
    stumbleFrames,
    standingFrames,
    finalState: dms.balance.state,
    activeAtEnd: [...tel.activeBehaviors],
    firstFallAt: firstFallAt === null ? null : +firstFallAt.toFixed(3),
    firstFallBehavior,
    firstPelvisImpactAt: firstPelvisImpactAt === null ? null : +firstPelvisImpactAt.toFixed(3),
    recoveredAt: recoveredAt === null ? null : +recoveredAt.toFixed(3),
    physicalUprightAtEnd,
    scenarioPass,
    scenarioReason,
    assistWork: +rig.assistStats.work.toFixed(2),
    assistImpulse: +rig.assistStats.linearImpulse.toFixed(2),
    assistAngularImpulse: +rig.assistStats.angularImpulse.toFixed(2),
    stateTransitions,
    tailSamples,
  };
}

const seeds = [8101, 8102, 8103, 8104, 8105];
const fixtures: FixtureKind[] = [
  'quiet_old_yaw',
  'quiet_matched_yaw',
  'quiet_mismatch_yaw',
  'shove_old_yaw',
  'shove_matched_yaw',
  'shove_mismatch_yaw',
  'knockdown',
];

console.log('=== SUMMARY TABLE (seeds 8101-8105) ===');
console.log('fixture              mode          pass  upright  fell  impact  stumb  finalState  pH_end  pUp_end  v2_end   workJ');
for (const fix of fixtures) {
  for (const mode of MODES) {
    const rows = seeds.map((s) => runDiag(fix, mode, s));
    const pass = rows.filter((r) => r.scenarioPass).length;
    const up = rows.filter((r) => r.physicalUprightAtEnd).length;
    const fell = rows.filter((r) => r.firstFallAt !== null).length;
    const imp = rows.filter((r) => r.firstPelvisImpactAt !== null).length;
    const stumb = rows.reduce((a, r) => a + r.stumbleFrames, 0) / rows.length;
    const pH = rows.reduce((a, r) => a + r.finalPelvisH, 0) / rows.length;
    const pUp = rows.reduce((a, r) => a + r.finalPelvisUpY, 0) / rows.length;
    const v2 = rows.reduce((a, r) => a + r.finalSpeedSq, 0) / rows.length;
    const work = rows.reduce((a, r) => a + r.assistWork, 0) / rows.length;
    const st = [...new Set(rows.map((r) => r.finalState))].join('/');
    console.log(
      `${fix.padEnd(20)} ${mode.name.padEnd(13)} ${`${pass}/5`.padEnd(5)} ${`${up}/5`.padEnd(8)} ${`${fell}/5`.padEnd(5)} ${`${imp}/5`.padEnd(7)} ${stumb.toFixed(0).padStart(5)}  ${st.padEnd(11)} ${pH.toFixed(2).padStart(6)}  ${pUp.toFixed(3).padStart(7)}  ${v2.toFixed(4).padStart(7)}  ${work.toFixed(0).padStart(6)}`,
    );
  }
}

console.log('\n=== DIRECT SUPERVISOR CONTROL (autoGetUp=false, 10s, yaw 0/1/2) ===');
for (const mode of MODES) {
  for (const yaw of [0, 1, 2]) {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, yaw);
    const dms = new DmsSupervisor(rig, { ...mode.config, autoGetUp: false });
    if (Object.keys(mode.tune).length) dms.tunables.load(mode.tune);
    dms.reset(yaw);
    rig.resetAssistStats();
    const up = new THREE.Vector3();
    let prev = dms.balance.state;
    const trans: string[] = [];
    for (let f = 0; f < 600; f++) {
      dms.step(DT, FLAT);
      if (dms.balance.state !== prev) {
        if (trans.length < 8) trans.push(`${(f * DT).toFixed(2)}:${prev}->${dms.balance.state}`);
        prev = dms.balance.state;
      }
    }
    const p = rig.bodies[B.PELVIS];
    const pUp = up.set(0, 1, 0).applyQuaternion(p.quat).y;
    const cUp = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
    console.log(
      `${mode.name.padEnd(13)} yaw=${yaw}  state=${dms.balance.state.padEnd(10)} pH=${dms.sensorsView.pelvisHeight.toFixed(3)} pUp=${pUp.toFixed(4)} cUp=${cUp.toFixed(4)} v2=${p.frameVel.lengthSq().toFixed(5)} work=${rig.assistStats.work.toFixed(1)}J  trans=[${trans.join(', ')}]`,
    );
  }
}

console.log('\n=== LEARNED BALANCE QUIET_MATCHED_YAW DETAIL (seed 8101-8105) ===');
for (const s of seeds) {
  const r = runDiag('quiet_matched_yaw', MODES[2], s, s === 8101);
  console.log(`seed ${s}: state=${r.finalState} up=${r.physicalUprightAtEnd} pH=${r.finalPelvisH} pUp=${r.finalPelvisUpY} (min ${r.minPelvisUpY}) v2=${r.finalSpeedSq} (max ${r.maxSpeedSq}) stumb=${r.stumbleFrames}/480 trans=${JSON.stringify(r.stateTransitions)}`);
  if (r.tailSamples) {
    for (const smp of r.tailSamples.filter((_, i) => i < 8 || i > r.tailSamples!.length - 8)) {
      console.log(`  t=${smp.t.toFixed(2)} pH=${smp.pelvisH} pUp=${smp.pelvisUpY} cUp=${smp.chestUpY} hV=${smp.horizV} vV=${smp.vertV} v2=${smp.speedSq} st=${smp.state} feet=${smp.feet}`);
    }
  }
}
