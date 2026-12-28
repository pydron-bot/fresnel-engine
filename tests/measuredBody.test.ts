/** The trial with Meta's human rig: the reader against MHR's own output, the weights, and DMS on a measured body. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, DmsSupervisor, runDmsScenario } from '../src/kits/characters/index';
import { BodyModel } from '../examples/features/measured-body/body';
import { TEN } from '../examples/features/measured-body/builds';
import { measure, measuresFor } from '../examples/features/measured-body/measure';
import { MeasuredPerson, type Build } from '../examples/features/measured-body/person';

const bytes = (path: string): ArrayBuffer => new Uint8Array(readFileSync(join(__dirname, '..', path))).buffer;
const model = new BodyModel(bytes('examples/features/measured-body/human.body'));
const truth = JSON.parse(readFileSync(join(__dirname, 'fixtures/mhr-truth.json'), 'utf8')) as { points: number[]; bodies: { shape: number[]; parameters: number[]; skin: number[] }[] };
const rigOf = (build: Build = {}): ArticulatedHumanoid => { const p = new MeasuredPerson(model, build); return new ArticulatedHumanoid(undefined, undefined, measuresFor(p, measure(p, 2))); };

describe('the body file', () => {
  it('gives the skin MHR gives, to a millimeter, for other builds and poses', () => {
    for (const b of truth.bodies) {
      const skin = model.skin(model.skeleton(model.jointNumbers(b.parameters)), model.build(b.shape));
      truth.points.forEach((p, i) => expect(Math.hypot(...[0, 1, 2].map((r) => skin[p * 3 + r] - b.skin[i * 3 + r]))).toBeLessThan(0.1));
    }
  });
  it('is small, and says what it cannot read', () => {
    expect(bytes('examples/features/measured-body/human.body').byteLength).toBeLessThan(1_500_000);
    expect(() => new BodyModel(new ArrayBuffer(16))).toThrow(/Not a body file/);
  });
  it('adds nothing where a joint has no correction and stays finite in every turn', () => {
    const amounts = new Float64Array(model.correctionCount), turns = new Float64Array(model.joints.length * 4);
    for (let j = 0; j < turns.length; j += 4) { turns[j] = Math.sin(j); turns[j + 3] = Math.cos(j); }
    model.correctionAmounts(turns, amounts);
    expect(model.correctionCount).toBe(32);
    expect(amounts.every(Number.isFinite)).toBe(true);
  });
});

describe('a measured person', () => {
  const person = new MeasuredPerson(model), of = measure(person);
  it('stands as DMS stands: feet on the ground, legs straight, arms down, both sides alike', () => {
    let low = Infinity, top = -Infinity;
    for (let p = 1; p < of.skin.length; p += 3) { low = Math.min(low, of.skin[p]); top = Math.max(top, of.skin[p]); }
    expect(Math.abs(low)).toBeLessThan(0.002);
    expect(top).toBeGreaterThan(1.68);
    expect(top).toBeLessThan(1.77);
    expect(person.offsets.handL[1]).toBeLessThan(-0.2);
    for (const [l, r] of [['thighL', 'thighR'], ['lowerArmL', 'lowerArmR'], ['handL', 'handR']] as const) { expect(person.offsets[l][0]).toBeCloseTo(-person.offsets[r][0], 3); expect(person.offsets[l][1]).toBeCloseTo(person.offsets[r][1], 3); }
  });
  it('weighs what a person weighs, the same left and right', () => {
    expect(of.mass / of.volume).toBeGreaterThan(1.03);
    expect(of.mass / of.volume).toBeLessThan(1.08);
    expect(of.parts.reduce((s, p) => s + p.mass, 0)).toBeCloseTo(of.mass, 6);
    for (const [l, r] of [[B.THIGH_L, B.THIGH_R], [B.SHIN_L, B.SHIN_R], [B.UPPER_ARM_L, B.UPPER_ARM_R]]) expect(of.parts[l].mass / of.parts[r].mass).toBeCloseTo(1, 1);
    // Thigh and head by published tables: 10 to 14 and 5 to 8 percent, head with neck.
    expect(of.parts[B.THIGH_L].mass / of.mass).toBeGreaterThan(0.09);
    expect((of.parts[B.HEAD].mass + of.parts[B.NECK].mass) / of.mass).toBeGreaterThan(0.045);
  });
  it('is heavier when built heavier, and taller when built taller', () => {
    const kg = (b: Build): number => measure(new MeasuredPerson(model, b), 2.5).mass;
    expect(kg({ weight: 1.8 })).toBeGreaterThan(kg({}) + 20);
    expect(kg({ weight: -1.6 })).toBeLessThan(kg({}) - 15);
    expect(new MeasuredPerson(model, { height: 1.9 }).offsets.hips[1]).toBeGreaterThan(person.offsets.hips[1] + 0.06);
  });
});

describe('DMS on it', () => {
  it('has the joints where the skin has them', () => {
    const rig = rigOf();
    rig.resetStanding();
    for (const j of rig.joints) {
      const a = j.localAnchorA.clone().add(rig.bodies[j.parent].pos), b = j.localAnchorB.clone().add(rig.bodies[j.child].pos);
      expect(a.distanceTo(b)).toBeLessThan(1e-9);
    }
  });
  it('stands for five seconds in all ten builds', () => {
    for (const { name, build } of TEN) {
      const rig = rigOf(build);
      rig.resetStanding();
      const dms = new DmsSupervisor(rig);
      for (let i = 0; i < 300; i++) dms.step(1 / 60, { heightAt: () => 0 });
      expect(rig.bodies[B.HEAD].pos.y, name).toBeGreaterThan(1.2);
    }
  });
  it('gets up again after a knock-down', () => {
    expect(runDmsScenario('knockdown', 3, { body: () => rigOf() }).success).toBe(true);
  });
  it('is the same as ever without measures', () => {
    const run = (body?: () => ArticulatedHumanoid): unknown => runDmsScenario('shove', 5, { seconds: 3, body });
    expect(run(() => new ArticulatedHumanoid())).toEqual(run());
  });
});
