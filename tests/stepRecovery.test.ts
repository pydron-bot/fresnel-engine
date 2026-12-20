import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBalanceTrial } from '../src/kits/characters/balanceTrial';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { DmsSupervisor } from '../src/physics/dmsSupervisor';

function push(impulse: number, heading: number, hz = 60, duration = 3, mode: 'step' | 'recover' = 'step') {
  const trial = createBalanceTrial(mode, impulse, heading, duration);
  for (let tick = 0; tick < hz * duration; tick++) trial.update(1 / hz);
  const result = trial.report();
  expect(result).toMatchObject({ assistJ: 0, assistAngularNms: 0, assistLinearNs: 0 });
  return result;
}

describe('physical protective step', () => {
  it.each([0, Math.PI])('lands and stabilizes after a strong shove toward %f', (heading) => {
    const direction = Math.cos(heading);
    const result = push(25, heading);
    expect(result).toMatchObject({
      stepFoot: 'left',
      stepLanded: true,
      status: 'held',
      stability: { bothFeet: 30, standing: 30 },
    });
    expect(direction * result.stepDistance).toBeGreaterThan(0.15);
    expect(result.rollReversals).toBeLessThanOrEqual(6);
    expect(push(25, heading, 30)).toEqual(result);
    expect(push(25, heading, 144)).toEqual(result);
    const strong = push(32, heading, 60, 15);
    expect(strong.status).toBe('held');
    expect(direction * strong.stepDistance).toBeGreaterThan(direction * result.stepDistance);
  });

  it('retains double support for light pushes and leaves side shoves to the planted controller', () => {
    for (const [impulse, heading] of [
      [0, 0],
      [16, Math.PI],
      [25, Math.PI / 2],
    ]) {
      expect(push(impulse, heading)).toMatchObject({
        status: 'held',
        stepFoot: null,
        stepLanded: false,
        stepDistance: 0,
      });
    }
    expect(push(32, Math.PI / 2)).toMatchObject({ status: 'fell', stepFoot: null });
    expect(push(38, Math.PI)).toMatchObject({ status: 'fell', stepLanded: true });
  });

  it('measures first contact after actual flight on a different push tick, then clears the step on reset', () => {
    const rig = new ArticulatedHumanoid(undefined, { dampingScale: 1.2 });
    rig.resetStanding();
    const supervisor = new DmsSupervisor(rig, {
      usePlantedBalance: true,
      allowProtectiveStep: true,
      balance: { assist: 0 },
      autoGetUp: false,
    });
    supervisor.reset(0);
    const ground = { heightAt: () => 0, groundFriction: 0.9 };
    const tick = () => supervisor.step(1 / 60, ground);
    for (let i = 0; i < 63; i++) tick();
    expect(supervisor.protectiveStep.foot).toBeNull();

    const foot = rig.bodies[B.FOOT_R].pos;
    const initial = foot.clone();
    rig.applyImpulseAtBody(B.CHEST, new Vector3(-3, 0, 25));
    let airTicks = 0;
    let peak = 0;
    let landing = 0;
    for (let i = 0; i < 40; i++) {
      tick();
      if (!rig.computeSensors().rightFootContact) {
        airTicks++;
        peak = Math.max(peak, foot.y - initial.y);
      } else if (airTicks) {
        landing = foot.z - initial.z;
        break;
      }
    }
    tick();
    expect(airTicks).toBeGreaterThan(3);
    expect(peak).toBeGreaterThan(0.04);
    expect(landing).toBeGreaterThan(0.1);
    expect(supervisor.protectiveStep).toMatchObject({ foot: 'right', landed: true });
    expect(supervisor.protectiveStep.distance).toBeCloseTo(landing, 6);
    supervisor.reset(0);
    expect(supervisor.protectiveStep).toMatchObject({ foot: null, landed: false, distance: 0 });
  });
});

describe('multidirectional protective step', () => {
  it.each([-135, -90, -45, 45, 90, 135])('steps toward a %i° shove and holds for a 15 s trial', (degrees) => {
    const heading = (degrees * Math.PI) / 180;
    const result = push(32, heading, 60, 15, 'recover');
    expect(result).toMatchObject({
      stepFoot: degrees > 0 ? 'left' : 'right',
      stepLanded: true,
      status: 'held',
      stability: { bothFeet: 30, standing: 30 },
    });
    expect(Math.sign(degrees) * result.stepLateral).toBeGreaterThan(0.05);
    if (Math.abs(degrees) !== 90) {
      expect(Math.sign(Math.cos(heading)) * result.stepDistance).toBeGreaterThan(0.1);
    }
    expect(result.stepDistance * Math.cos(heading) + result.stepLateral * Math.sin(heading)).toBeGreaterThan(0.14);
    expect(result.rollReversals).toBeLessThanOrEqual(8);
  });

  it('stays planted for mild shoves and preserves the fore/aft response', () => {
    for (const angle of [Math.PI / 4, -Math.PI / 2]) {
      expect(push(16, angle, 60, 3, 'recover')).toMatchObject({
        status: 'held',
        stepFoot: null,
        stepLanded: false,
        stepDistance: 0,
        stepLateral: 0,
      });
    }
    for (const angle of [0, Math.PI]) {
      const original = push(32, angle);
      expect(push(32, angle, 60, 3, 'recover')).toMatchObject({
        status: 'held',
        stepDistance: original.stepDistance,
        stepLateral: original.stepLateral,
        stability: original.stability,
      });
    }
  });

  it('scores independently of render rate and can still fall after stepping', () => {
    const result = push(32, Math.PI / 2, 60, 3, 'recover');
    expect(result.label).toContain(Math.round(Math.hypot(result.stepDistance, result.stepLateral) * 100) + ' cm');
    expect(push(32, Math.PI / 2, 30, 3, 'recover')).toEqual(result);
    expect(push(32, Math.PI / 2, 144, 3, 'recover')).toEqual(result);
    expect(push(38, (7.5 * Math.PI) / 8, 60, 3, 'recover')).toMatchObject({ status: 'fell', stepLanded: true });
  });

  it('measures first touchdown in the original stance frame away from the world origin', () => {
    const yaw = Math.PI / 2;
    const rig = new ArticulatedHumanoid(undefined, { dampingScale: 1.2 });
    rig.resetStanding(7, 0, -3, yaw);
    const supervisor = new DmsSupervisor(rig, {
      usePlantedBalance: true,
      allowProtectiveStep: 'multidirectional',
      balance: { assist: 0 },
      autoGetUp: false,
    });
    supervisor.reset(yaw);
    const ground = { heightAt: () => 0, groundFriction: 0.9 };
    const tick = () => supervisor.step(1 / 60, ground);
    for (let i = 0; i < 51; i++) tick();
    const foot = rig.bodies[B.FOOT_L].pos;
    const initial = foot.clone();
    rig.applyImpulseAtBody(B.CHEST, new Vector3(0, 0, -32));
    let airTicks = 0;
    for (let i = 0; i < 30; i++) {
      tick();
      if (!rig.computeSensors().leftFootContact) airTicks++;
      else if (airTicks) break;
    }
    const delta = foot.clone().sub(initial);
    expect(airTicks).toBeGreaterThanOrEqual(2);
    expect(-delta.z).toBeGreaterThan(0.1);
    for (let i = 0; i < 120; i++) tick();
    expect(supervisor.protectiveStep).toMatchObject({ foot: 'left', landed: true });
    expect(supervisor.protectiveStep.lateral).toBeCloseTo(-delta.z, 6);
    expect(supervisor.protectiveStep.distance).toBeCloseTo(delta.x, 6);
    supervisor.reset(yaw);
    expect(supervisor.protectiveStep).toMatchObject({ foot: null, landed: false, distance: 0, lateral: 0 });
  });
});
