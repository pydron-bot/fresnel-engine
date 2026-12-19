/** M5: headless locomotion handoff, contact interactions (grab/release/pins), body variation & replayable traces. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  DmsRecorder,
  DmsSupervisor,
  bakeWalkReferenceCycle,
  createDefaultWalkPolicy,
  DEFAULT_WALK_REF,
  DEFAULT_WALK_USE_SCAFFOLD,
  DmsWalkPolicyController,
  parseBvhClip,
  type ArticulatedEnvironment,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const rootDir = resolve(__dirname, '..');

describe('DMS longer-term integration checks (M5)', () => {
  it('M5.1: walks with dmsWalkPolicy at zero assist, survives sideways disturbance probe, and hands off cleanly to DmsSupervisor balance', () => {
    const text = readFileSync(resolve(rootDir, DEFAULT_WALK_REF.file), 'utf8');
    const clip = parseBvhClip(text, { facingYaw: 0, restHipsY: new ArticulatedHumanoid().dims.hipY });
    const cycle = bakeWalkReferenceCycle(clip, DEFAULT_WALK_REF.startSec, DEFAULT_WALK_REF.endSec);
    const ctrl = new DmsWalkPolicyController(cycle, createDefaultWalkPolicy(), { enabled: DEFAULT_WALK_USE_SCAFFOLD });

    const rig = new ArticulatedHumanoid();
    rig.config.muscleModel = true;
    ctrl.resetRigToStart(rig, 0, 0, 0, 0, 0.06);
    rig.resetAssistStats();

    const startX = rig.bodies[B.PELVIS].pos.x;
    const startZ = rig.bodies[B.PELVIS].pos.z;
    for (let f = 0; f < 90; f++) {
      if (f === 45) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(6, 0, 0)); // small sideways disturbance
      ctrl.update(rig, DT, FLAT);
      rig.step(DT, FLAT);
    }
    expect(rig.assistStats.work).toBe(0);
    const dist = Math.hypot(rig.bodies[B.PELVIS].pos.x - startX, rig.bodies[B.PELVIS].pos.z - startZ);
    expect(dist).toBeGreaterThan(0.5);
    expect(Number.isFinite(rig.bodies[B.PELVIS].pos.y)).toBe(true);

    // Hand off directly into DmsSupervisor balance (no teleport)
    const dms = new DmsSupervisor(rig);
    dms.send('balance');
    for (let f = 0; f < 120; f++) dms.step(DT, FLAT);
    expect(Number.isFinite(rig.bodies[B.PELVIS].pos.y)).toBe(true);
    expect(dms.getTelemetry().activeBehaviors.length).toBeGreaterThan(0);
  });

  it('M5.2: reachable and unreachable grab interactions leave no lingering pins after release', () => {
    const wallEnv: ArticulatedEnvironment = {
      heightAt: () => 0,
      boxes: [{ cx: 0, cy: 0.5, cz: 0.62, hx: 1.2, hy: 0.5, hz: 0.1 }],
    };
    // Reachable handhold
    {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const dms = new DmsSupervisor(rig);
      for (let f = 0; f < 15; f++) dms.step(DT, wallEnv);
      dms.send('grab', { targetPoint: new THREE.Vector3(0, 1.0, 0.55) }, wallEnv);
      for (let f = 0; f < 40; f++) dms.step(DT, wallEnv);
      dms.send('stopAll');
      for (let f = 0; f < 5; f++) dms.step(DT, wallEnv);
      expect(rig.pins[0].active).toBe(false);
      expect(rig.pins[1].active).toBe(false);
      expect(dms.getTelemetry().grabbing).toBe(false);
    }
    // Unreachable handhold (10 m away)
    {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const dms = new DmsSupervisor(rig);
      dms.send('grab', { targetPoint: new THREE.Vector3(10, 10, 10) }, FLAT);
      for (let f = 0; f < 30; f++) dms.step(DT, FLAT);
      expect(rig.pins[0].active).toBe(false);
      expect(rig.pins[1].active).toBe(false);
      expect(Number.isFinite(rig.bodies[B.PELVIS].pos.y)).toBe(true);
    }
  });

  it('M5.3: varies response delay and strength independently while staying finite against a reference body', () => {
    const runVariant = (tune: Record<string, number>) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const dms = new DmsSupervisor(rig);
      dms.tunables.load(tune);
      dms.reset(0);
      for (let f = 0; f < 180; f++) {
        if (f === 30) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 22));
        dms.step(DT, FLAT);
      }
      return {
        y: rig.bodies[B.PELVIS].pos.y,
        finite: rig.bodies.every((b) => Number.isFinite(b.pos.x + b.pos.y + b.pos.z)),
        work: rig.assistStats.work,
      };
    };
    const ref = runVariant({});
    const delayed = runVariant({ 'sense.stepDelay': 0.25, 'sense.voluntaryDelay': 0.1 });
    const tired = runVariant({ 'balance.stepTriggerDist': 0.2 });
    for (const r of [ref, delayed, tired]) {
      expect(r.finite).toBe(true);
      expect(r.y).toBeGreaterThan(0.5);
    }
  });

  it('M5.4: DmsRecorder produces deterministic replayable traces of behavior spans and motor loads', () => {
    const capture = () => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const dms = new DmsSupervisor(rig);
      const rec = new DmsRecorder(240).attach(dms);
      for (let f = 0; f < 120; f++) {
        if (f === 20) dms.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0.2, 0, -1), impulse: 24 });
        dms.step(DT, FLAT);
      }
      const json = rec.toJSON();
      const spans = rec.spans();
      rec.detach();
      return { json, spans };
    };
    const a = capture();
    const b = capture();
    expect(a.json.series.time.length).toBe(120);
    expect(a.spans.length).toBeGreaterThan(0);
    expect(a).toEqual(b);
  });
});
