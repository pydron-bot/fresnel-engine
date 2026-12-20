import { Vector3 } from 'three';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../../physics/articulatedBody';
import { DmsSupervisor } from '../../physics/dmsSupervisor';

const ground = { heightAt: () => 0, groundFriction: 0.9 };
const impulse = new Vector3(0, 0, 52);
const hz = 60;

/** A reproducible knockdown on flat ground. Only the get-up may use external assistance.
 * A fresh instance starts another attempt. No pose resets or animation blending during a run. */
export function createFallRecovery(assistRise = true) {
  const rig = new ArticulatedHumanoid(undefined, { dampingScale: 1.2 });
  rig.resetStanding();
  const dms = new DmsSupervisor(rig, {
    usePlantedBalance: true,
    allowProtectiveStep: true,
    autoGetUp: true,
    autoTeeter: false,
    autoFallOverWall: false,
    autoGrab: false,
    autoCollisionReaction: false,
    fixedStep: 0,
    motorBlend: 1,
    balance: { assist: 0 },
    getUpAssist: assistRise ? 1 : 0,
    maxGetUpAttempts: 1,
  });
  dms.reset(0);
  rig.resetAssistStats();
  const pelvis = rig.bodies[B.PELVIS].pos;
  const up = new Vector3();
  let ticks = 0,
    credit = 0,
    stable = 0,
    down = false,
    attempted = false,
    landed = false;
  let phase = 'Ready';
  const sensors = rig.computeSensors();
  function sample() {
    if (ticks === 36) rig.applyImpulseAtBody(B.CHEST, impulse);
    dms.step(1 / hz, ground);
    ticks++;
    const t = dms.getTelemetry();
    rig.computeSensors(sensors);
    const rising = t.getUpStage !== 'none';
    attempted ||= rising;
    down ||= pelvis.y < 0.4;
    landed ||= dms.protectiveStep.landed;
    const upright = up.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat).y;
    const held =
      attempted &&
      down &&
      !rising &&
      t.balanceState === 'standing' &&
      pelvis.y > 0.8 &&
      upright > Math.cos(Math.PI / 36) &&
      sensors.leftFootContact &&
      sensors.rightFootContact &&
      sensors.comVel.length() < 0.1;
    stable = held ? stable + 1 : 0;
    if (t.gaveUpGettingUp) phase = 'Down';
    else if (t.getUpStage === 'rollOver') phase = 'Roll over';
    else if (t.getUpStage === 'pushUp') phase = 'Push up';
    else if (t.getUpStage === 'rise') phase = 'Rise';
    else if (stable >= hz / 2) phase = 'Standing';
    else if (pelvis.y < 0.4) phase = 'Down';
    else if (t.balanceState === 'fallen') phase = 'Fall';
    else if (attempted) phase = 'Settle';
    else if (ticks <= 36) phase = 'Ready';
    else phase = landed ? 'Stumble' : 'Step';
  }
  return {
    update(dt: number) {
      if (!Number.isFinite(dt) || dt <= 0) return;
      credit += Math.min(dt * hz, 4);
      while (credit >= 1 - 1e-9) {
        sample();
        credit -= 1;
      }
    },
    pose(bones: Parameters<ArticulatedHumanoid['poseHumanoidRig']>[0]) {
      rig.poseHumanoidRig(bones, ticks ? Math.max(0, credit) : 1);
    },
    report() {
      return {
        phase,
        elapsed: ticks / hz,
        assistRise,
        assistJ: rig.assistStats.work,
        landed,
        down,
        attempted,
        recovered: stable >= hz / 2,
        x: pelvis.x,
        y: pelvis.y,
        z: pelvis.z,
      };
    },
  };
}
