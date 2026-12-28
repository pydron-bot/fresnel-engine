/** The measured body from Meta's human rig: the reader against MHR's own output, the weights, and DMS on a measured body. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshBasicMaterial, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, DmsSupervisor, LivelyFace, runDmsBatch, runDmsPushProbe, runDmsScenario } from '../src/kits/characters/index';
import { BodyModel, MEASURED_BODY_TUNE, MeasuredPerson, MeasuredSkin, bodyMeasures, bodyStrength, measureBody, type BodyBuild } from '../src/experimental/people';
import { TEN } from '../examples/features/measured-body/builds';
import { FACE_HEAD } from '../src/assets/humanoid/face';

const bytes = (path: string): ArrayBuffer => new Uint8Array(readFileSync(join(__dirname, '..', path))).buffer;
const model = new BodyModel(bytes('src/experimental/people/human.body'));
const truth = JSON.parse(readFileSync(join(__dirname, 'fixtures/mhr-truth.json'), 'utf8')) as { points: number[]; bodies: { shape: number[]; parameters: number[]; skin: number[] }[] };
const measuresOf = (build: BodyBuild): ReturnType<typeof bodyMeasures> => { const p = new MeasuredPerson(model, build); return bodyMeasures(p, measureBody(p, 2)); }, average = measuresOf({});
const rigOf = (build?: BodyBuild): ArticulatedHumanoid => new ArticulatedHumanoid(undefined, undefined, build ? measuresOf(build) : average);

/** Where the skin's points are now, as the graphics chip works it out. */
const skinned = (skin: MeasuredSkin): Float32Array => {
  const g = skin.mesh.geometry, from = g.getAttribute('position').array, joint = g.getAttribute('skinIndex').array, weight = g.getAttribute('skinWeight').array, m = skin.mesh.skeleton.boneMatrices!, to = new Float32Array(from.length);
  for (let i = 0; i < from.length / 3; i++) for (let k = 0; k < 4; k++) for (let r = 0; r < 3; r++) { const o = joint[i * 4 + k] * 16; to[i * 3 + r] += weight[i * 4 + k] * (m[o + r] * from[i * 3] + m[o + 4 + r] * from[i * 3 + 1] + m[o + 8 + r] * from[i * 3 + 2] + m[o + 12 + r]); }
  return to;
};

describe('the body file', () => {
  it('gives the skin MHR gives, to a millimeter, for other builds and poses', () => {
    for (const b of truth.bodies) {
      const skin = model.skin(model.skeleton(model.jointNumbers(b.parameters)), model.build(b.shape));
      truth.points.forEach((p, i) => expect(Math.hypot(...[0, 1, 2].map((r) => skin[p * 3 + r] - b.skin[i * 3 + r]))).toBeLessThan(0.1));
    }
  });
  it('is small, and says what it cannot read', () => {
    expect(bytes('src/experimental/people/human.body').byteLength).toBeLessThan(450_000);
    expect(() => new BodyModel(new ArrayBuffer(16))).toThrow(/Not a body file/);
  });
});

describe('a measured person', () => {
  const person = new MeasuredPerson(model), of = measureBody(person);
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
    const kg = (b: BodyBuild): number => measureBody(new MeasuredPerson(model, b), 2.5).mass;
    expect(kg({ weight: 1.8 })).toBeGreaterThan(kg({}) + 20);
    expect(kg({ weight: -1.6 })).toBeLessThan(kg({}) - 15);
    expect(new MeasuredPerson(model, { height: 1.9 }).offsets.hips[1]).toBeGreaterThan(person.offsets.hips[1] + 0.06);
  });
});

describe('its strength and its head', () => {
  const strong = (b: BodyBuild): number => { const p = new MeasuredPerson(model, b); return bodyStrength(p, measureBody(p, 3)); };
  it('goes with muscle and height more than with fat', () => {
    const usual = strong({});
    expect(usual).toBeGreaterThan(1);
    expect(usual).toBeLessThan(1.2);
    expect(strong({ muscle: 1.8 })).toBeGreaterThan(usual * 1.15);
    expect(strong({ height: 1.56 })).toBeLessThan(usual * 0.88);
    const heavy = strong({ weight: 1.8 });
    expect(heavy).toBeGreaterThan(usual);
    expect(heavy).toBeLessThan(usual * 1.2);
  });
  it('reaches the motors', () => {
    const p = new MeasuredPerson(model), m = measureBody(p, 3), still = bodyMeasures(p, m, { strength: false });
    expect(new ArticulatedHumanoid(undefined, undefined, still).strength).toBe(1);
    expect(new ArticulatedHumanoid(undefined, undefined, bodyMeasures(p, m)).strength).toBeCloseTo(bodyStrength(p, m), 9);
    // An arm held out by a third of the strength sinks further.
    const sag = (strength: number): number => {
      const rig = new ArticulatedHumanoid(undefined, undefined, { ...still, strength });
      rig.resetStanding();
      const dms = new DmsSupervisor(rig);
      for (let i = 0; i < 60; i++) dms.step(1 / 60, { heightAt: () => 0 });
      rig.applyImpulseAtBody(B.CHEST, new Vector3(0, 0, 60));
      let most = 0;
      for (let i = 0; i < 60; i++) { dms.step(1 / 60, { heightAt: () => 0 }); most = Math.max(most, Math.abs(rig.bodies[B.CHEST].pos.z - rig.bodies[B.PELVIS].pos.z)); }
      return most;
    };
    expect(sag(0.4)).toBeGreaterThan(sag(1.2));
  });
  it('makes room for a face that moves, in every build, and carries it', () => {
    for (const { name, build } of TEN) {
      const p = new MeasuredPerson(model, build), of = measureBody(p, 3), face = new LivelyFace({ skin: 0xc08a66, hair: 0x2b1c14 }), material = new MeshBasicMaterial(), skin = new MeasuredSkin(p, of, material, { face });
      const whole = new MeasuredSkin(p, of, material), drawn = skin.mesh.geometry.index!.count, all = whole.mesh.geometry.index!.count;
      expect(drawn, name).toBeLessThan(all * 0.85);
      expect(drawn, name).toBeGreaterThan(all * 0.4);
      const up = new Float64Array(B.COUNT * 4);
      for (let b = 0; b < B.COUNT; b++) up[b * 4 + 3] = 1;
      const crown = of.skin.reduce((a, v, i) => (i % 3 === 1 ? Math.max(a, v) : a), 0), top = (): Vector3 => new Vector3(0, FACE_HEAD.ay, 0).applyMatrix4(face.matrix);
      skin.pose(up, ...p.offsets.hips);
      expect(top().y, name).toBeCloseTo(crown, 2);
      // What of the old head is still drawn lies inside the new one, or is neck.
      const into = face.matrix.clone().invert(), v = new Vector3(), at = skinned(skin), joint = skin.mesh.geometry.getAttribute('skinIndex').array, weight = skin.mesh.geometry.getAttribute('skinWeight').array;
      for (const i of new Set(skin.mesh.geometry.index!.array)) if ([0, 1, 2, 3].reduce((w, k) => w + (p.part[joint[i * 4 + k]] === B.HEAD ? weight[i * 4 + k] : 0), 0) > 0.6) { v.fromArray(at, i * 3).applyMatrix4(into); if (v.y > -0.02) expect(Math.hypot(v.x / FACE_HEAD.ax, v.z / FACE_HEAD.az), name).toBeLessThan(0.95); }
      // It goes where the body goes, and where its mesh is put.
      const before = top();
      skin.mesh.position.set(3, 0, 0);
      skin.pose(up, p.offsets.hips[0], p.offsets.hips[1] + 0.5, p.offsets.hips[2]);
      expect(top().distanceTo(before.add(new Vector3(3, 0.5, 0))), name).toBeLessThan(1e-6);
    }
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
  it('counts no head impact for a fall that hands and knees caught', () => {
    let caught = 0;
    for (let seed = 5001; seed < 5017; seed++) {
      const p = runDmsPushProbe(seed, { body: () => rigOf() });
      if (!p.fell) { expect(p.headImpactSpeed).toBeNull(); continue; }
      if (p.fallDuration === null && p.headImpactSpeed === null) caught++;
      if (p.fallDuration !== null) expect(p.headImpactSpeed).not.toBeNull();
    }
    expect(caught).toBeGreaterThan(0);
  });
  it('is the same as ever without measures', () => {
    const run = (body?: () => ArticulatedHumanoid): unknown => runDmsScenario('shove', 5, { seconds: 3, body });
    expect(run(() => new ArticulatedHumanoid())).toEqual(run());
  });
  it('with its own settings a tall person keeps their footing where DMS\'s own lose it', () => {
    const tall = { height: 1.93, weight: -0.2, legs: 0.6 }, measures = measuresOf(tall), body = (): ArticulatedHumanoid => new ArticulatedHumanoid(undefined, undefined, measures);
    const of = (tune?: Readonly<Record<string, number>>): number => runDmsBatch({ scenario: 'shove', runs: 24, seed: 9001, body, tune }).summary.successRate;
    expect(new DmsSupervisor(body()).tunables.load(MEASURED_BODY_TUNE)).toMatchObject({ unknown: [] });
    expect(of(MEASURED_BODY_TUNE)).toBeGreaterThan(of() + 0.05);
    expect(of(MEASURED_BODY_TUNE)).toBeGreaterThan(0.95);
  }, 30000);
});
