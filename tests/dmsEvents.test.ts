/** DMS event log (`src/physics/dmsEvents.ts`, `DmsSupervisor.events`): what started / ended and why. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  DmsEventLog,
  DmsSupervisor,
  formatDmsEvent,
  type DmsEvent,
} from '../src/kits/characters/index';

const DT = 1 / 60;

const find = (events: DmsEvent[], kind: DmsEvent['kind'], behavior: string) =>
  events.filter((e) => e.kind === kind && e.behavior === behavior);

describe('DMS event log', () => {
  it('records a knock-down, the get-up and the hand-back to balance, with reasons', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 12, -160));
    dms.send('catchFall');
    for (let f = 0; f < 600; f++) dms.step(DT);
    const ev = dms.events.all();

    expect(ev[0]).toMatchObject({ kind: 'message', what: 'catchFall' });
    expect(find(ev, 'start', 'catchFall')[0].reason).toBe("message 'catchFall'");
    expect(find(ev, 'end', 'balance')[0].reason).toBe('taken over by catchFall');
    expect(find(ev, 'start', 'getUp')[0].reason).toBe('catchFall settled');
    const stood = find(ev, 'end', 'getUp')[0].reason;
    expect(stood).toMatch(/settled upright|timed out upright/);
    expect(find(ev, 'start', 'balance')[0].reason).toContain('stood up');
    // Ends are listed before starts at the same step.
    const i = ev.indexOf(find(ev, 'end', 'catchFall')[0]);
    expect(ev[i + 1]).toMatchObject({ kind: 'start', behavior: 'getUp' });
    // Steps and times only go forward.
    for (let k = 1; k < ev.length; k++) expect(ev[k].step).toBeGreaterThanOrEqual(ev[k - 1].step);
    expect(formatDmsEvent(find(ev, 'start', 'getUp')[0])).toMatch(/^\d+\.\d\ds {2}start getUp — catchFall settled$/);
  });

  it('explains balance state changes and why balance was lost', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { autoGetUp: false });
    for (let f = 0; f < 30; f++) dms.step(DT);
    for (let f = 0; f < 240; f++) {
      if (f < 10) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 30));
      dms.step(DT);
    }
    const ev = dms.events.all();
    const toStepping = ev.find((e) => e.kind === 'balance' && (e.what === 'stepping' || e.what === 'stumbling'));
    expect(toStepping?.reason).toMatch(/capture point .* > step trigger|COM speed/);
    const lost = find(ev, 'end', 'balance')[0];
    expect(lost.reason).toMatch(/^failed: (pelvis|torso tipped|\d+ stumble steps|still unsettled)/);
    expect(find(ev, 'start', 'catchFall')[0].reason).toMatch(/^balance failed: /);
  });

  it('logs ignored messages and messages that change nothing', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    dms.send('fireWeapon'); // no weapon
    dms.send('configureBullets', { impulseScale: 2 });
    const ev = dms.events.all();
    expect(ev).toHaveLength(2);
    expect(ev[0]).toMatchObject({ kind: 'message', what: 'fireWeapon', reason: 'ignored (could not apply)' });
    expect(ev[1]).toMatchObject({ kind: 'message', what: 'configureBullets', reason: '' });
  });

  it('is a ring buffer with listeners', () => {
    const log = new DmsEventLog(3);
    const heard: number[] = [];
    const off = log.onEvent((e) => heard.push(e.step));
    for (let i = 0; i < 5; i++) log.push({ step: i, time: i / 60, kind: 'message', what: 'x', reason: '' });
    off();
    log.push({ step: 5, time: 5 / 60, kind: 'message', what: 'x', reason: '' });
    expect(log.all().map((e) => e.step)).toEqual([3, 4, 5]);
    expect(log.last(2).map((e) => e.step)).toEqual([4, 5]);
    expect(log.since(4).map((e) => e.step)).toEqual([4, 5]);
    expect(heard).toEqual([0, 1, 2, 3, 4]);
    log.clear();
    expect(log.size).toBe(0);
  });
});
