/**
 * Follow-up Section 4 diagnostic probe: walk -> balance handoff under assisted vs strict zero-assist
 * across stop, turn, lateral disturbance, trip, and recovery.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  DmsSupervisor,
  bakeWalkReferenceCycle,
  createDefaultWalkPolicy,
  DEFAULT_WALK_REF,
  DEFAULT_WALK_USE_SCAFFOLD,
  DmsWalkPolicyController,
  type ArticulatedEnvironment,
  parseBvhClip,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const text = readFileSync(resolve(process.cwd(), DEFAULT_WALK_REF.file), 'utf8');
const clip = parseBvhClip(text, { facingYaw: 0, restHipsY: new ArticulatedHumanoid().dims.hipY });
const cycle = bakeWalkReferenceCycle(clip, DEFAULT_WALK_REF.startSec, DEFAULT_WALK_REF.endSec);

function runCase(mode: 'assisted' | 'strict_learned', kind: 'stop' | 'turn' | 'lateral' | 'trip') {
  const ctrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy(), { enabled: DEFAULT_WALK_USE_SCAFFOLD });
  const rig = new ArticulatedHumanoid();
  rig.config.muscleModel = true;
  ctrl.resetRigToStart(rig, 0, 0, 0, 0, 0.06);
  rig.resetAssistStats();

  for (let f = 0; f < 90; f++) {
    if (kind === 'lateral' && f === 45) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(6, 0, 0));
    if (kind === 'trip' && f === 45) rig.applyImpulseAtBody(B.SHIN_L, new THREE.Vector3(0, 0, -18));
    ctrl.update(rig, DT, 0);
    rig.step(DT, FLAT);
  }
  const walkAssist = { ...rig.assistStats };
  const walkEndY = rig.bodies[B.PELVIS].pos.y;
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bodies[B.PELVIS].quat);
  const yaw = Math.atan2(fwd.x, fwd.z);

  rig.resetAssistStats();
  const dms = new DmsSupervisor(rig, mode === 'strict_learned'
    ? { useLearnedBalance: true, useLearnedGetUp: true, getUpAssist: 0, autoGetUp: false }
    : { autoGetUp: false });
  if (mode === 'strict_learned') dms.tunables.load({ 'balance.assist': 0 });
  dms.reset(kind === 'turn' ? yaw + Math.PI / 2 : yaw);

  let fell = false;
  let heldTicks = 0;
  let minY = Infinity;
  let minUp = Infinity;
  const up = new THREE.Vector3();
  for (let f = 0; f < 120; f++) {
    dms.step(DT, FLAT);
    const pY = dms.sensorsView.pelvisHeight;
    const pUp = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.PELVIS].quat).y;
    const cUp = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
    minY = Math.min(minY, pY);
    minUp = Math.min(minUp, Math.min(pUp, cUp));
    if (dms.balance.state === 'fallen' || !dms.isActive('balance')) fell = true;
    else if (pY >= 0.72 && pUp >= 0.75 && cUp >= 0.70 && (dms.sensorsView.leftFootContact || dms.sensorsView.rightFootContact)) {
      heldTicks++;
    }
  }
  return {
    mode,
    kind,
    walkWork: +walkAssist.work.toFixed(1),
    walkEndY: +walkEndY.toFixed(3),
    handoffWork: +rig.assistStats.work.toFixed(2),
    handoffImp: +rig.assistStats.linearImpulse.toFixed(2),
    handoffAng: +rig.assistStats.angularImpulse.toFixed(2),
    fell,
    heldTicks,
    minY: +minY.toFixed(3),
    minUp: +minUp.toFixed(3),
    endState: dms.balance.state,
    endActive: dms.getTelemetry().activeBehaviors,
  };
}

for (const mode of ['assisted', 'strict_learned'] as const) {
  for (const kind of ['stop', 'turn', 'lateral', 'trip'] as const) {
    console.log(JSON.stringify(runCase(mode, kind)));
  }
}
