import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createBalanceTrial } from '../src/kits/characters/balanceTrial';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { DmsSupervisor } from '../src/physics/dmsSupervisor';

function push(impulse: number, heading: number, hz = 60, duration = 3) {
  const trial = createBalanceTrial('step', impulse, heading, duration);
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
