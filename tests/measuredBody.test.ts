/** The measured body from Meta's human rig: the reader against MHR's own output, the weights, and DMS on a measured body. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MeshBasicMaterial, Triangle, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, DmsSupervisor, LivelyFace, runDmsBatch, runDmsPushProbe, runDmsScenario } from '../src/kits/characters/index';
import { BodyModel, MEASURED_BODY_TUNE, MeasuredPerson, MeasuredSkin, bodyMeasures, bodyStrength, feminineLook, measureBody, someBody, type BodyBuild } from '../src/experimental/people';
import { TEN } from '../examples/features/measured-body/builds';
import { FACE_HEAD } from '../src/assets/humanoid/face';
import { livelyFacePoints } from '../src/assets/livelyFaces';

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
  it('closes its hands toward the palm, and is measured as ever', () => {
    const open = new MeasuredPerson(model), shut = new MeasuredPerson(model), rest = Float64Array.from({ length: B.COUNT * 4 }, (_, i) => +(i % 4 === 3)), tip = model.joint('l_middle3') * 8, wrist = model.joint('l_wrist') * 8;
    shut.close(0.4);
    for (const p of [open, shut]) p.pose(rest, 0, 1, 0);
    expect(shut.states[wrist]).toBe(open.states[wrist]);
    // Up, and in toward the body.
    expect(shut.states[tip + 1]).toBeGreaterThan(open.states[tip + 1] + 0.005);
    expect(shut.states[tip]).toBeLessThan(open.states[tip] - 0.015);
    const other = model.joint('r_middle3') * 8;
    expect(shut.states[other]).toBeCloseTo(-shut.states[tip], 3);
    expect(measureBody(shut, 3).parts).toEqual(measureBody(open, 3).parts);
    expect(shut.fingers).toBe(0.4);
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

describe('from masculine to feminine', () => {
  const make = (build: BodyBuild): { person: MeasuredPerson; of: ReturnType<typeof measureBody> } => { const person = new MeasuredPerson(model, build); return { person, of: measureBody(person, 3) }; };
  /** Half the width of some parts between two heights, as shares of the height. */
  const wide = ({ person, of }: ReturnType<typeof make>, from: number, to: number, parts: readonly number[]): number => { let w = 0; for (let p = 0; p < of.owner.length; p++) { const y = of.skin[p * 3 + 1] / person.height; if (y > from && y < to && parts.includes(of.owner[p])) w = Math.max(w, of.skin[p * 3]); } return w / person.height; };
  const woman = make({ feminine: 1 }), man = make({ feminine: -1 }), trunk = [B.PELVIS, B.SPINE, B.CHEST, B.CLAVICLE_L, B.THIGH_L];

  it('has the height, the shoulders, the hips and the neck of women and of men', () => {
    expect(woman.person.height).toBeCloseTo(1.6285, 4);
    expect(man.person.height).toBeCloseTo(1.7562, 4);
    expect(new MeasuredPerson(model, { feminine: 1, height: 1.8 }).height).toBe(1.8);
    expect(wide(woman, 0.47, 0.53, trunk)).toBeGreaterThan(wide(man, 0.47, 0.53, trunk) * 1.05);
    expect(wide(woman, 0.7, 0.82, [...trunk, B.UPPER_ARM_L])).toBeLessThan(wide(man, 0.7, 0.82, [...trunk, B.UPPER_ARM_L]) * 0.99);
    expect(wide(woman, 0.83, 0.87, [B.NECK])).toBeLessThan(wide(man, 0.83, 0.87, [B.NECK]) * 0.93);
    expect(woman.of.mass).toBeLessThan(man.of.mass - 12);
  });
  it('without it nothing changes', () => {
    expect(new MeasuredPerson(model, { feminine: 0 }).surface).toEqual(new MeasuredPerson(model).surface);
  });
  it('gives the face over the head its shape: a narrower jaw, and lids that stay on the eye', () => {
    const wear = (build: BodyBuild) => { const { person, of } = make(build), face = new LivelyFace({ skin: 0, hair: 0, hairStyle: 'long' }); new MeasuredSkin(person, of, new MeshBasicMaterial(), { face }).dispose(); return { of, face, own: face.own! }; };
    const usual = wear({}), her = wear({ feminine: 1 }), none = usual.own, hers = her.own, { count, points, part } = livelyFacePoints('long');
    // The skin of cheeks, chin, nose and forehead lies on this person's own head, whoever they are.
    const v = new Vector3(), near = new Vector3(), tri = new Triangle();
    for (const { of, face, own } of [usual, her]) {
      const heads: Vector3[][] = [];
      for (let i = 0; i < model.faces.length; i += 3) { const ids = [...model.faces.subarray(i, i + 3)]; if (ids.every((p) => of.owner[p] === B.HEAD)) heads.push(ids.map((p) => new Vector3().fromArray(of.skin, p * 3))); }
      let sum = 0, all = 0;
      for (let i = 0; i < count; i++) {
        const [x, y, z] = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
        if (part[i * 2] !== 0 || z < 0.03 || y > 0.04 || y < -0.1 || Math.hypot((Math.abs(x) - 0.031) / 1.25, y - 0.015) < 0.027 || Math.hypot(x / 1.6, y + 0.0615) < 0.02) continue;
        v.set(x + own[i * 3], y + own[i * 3 + 1], z + own[i * 3 + 2]).applyMatrix4(face.fit);
        let least = Infinity;
        for (const [a, b, c] of heads) { tri.set(a, b, c).closestPointToPoint(v, near); least = Math.min(least, near.distanceTo(v)); }
        sum += least; all++;
      }
      expect(all).toBeGreaterThan(200);
      expect(sum / all).toBeLessThan(0.002);
    }
    let jaw = 0, n = 0;
    for (let i = 0; i < count; i++) if (part[i * 2] === 0 && points[i * 3] > 0.045 && points[i * 3 + 1] < -0.06 && points[i * 3 + 1] > -0.1) { jaw += hers[i * 3] - none[i * 3]; n++; }
    expect(jaw / n).toBeLessThan(-0.002);
    // An eyeball goes as one.
    const ball = [...Array(count).keys()].filter((i) => part[i * 2] === 1 && points[i * 3] > 0);
    for (const i of ball) for (let c = 0; c < 3; c++) expect(hers[i * 3 + c]).toBeCloseTo(hers[ball[0] * 3 + c], 6);
    expect(hers.every(Number.isFinite)).toBe(true);
  }, 30_000);
  it('makes people from a number: always the same, never two alike, of every size', () => {
    const women = Array.from({ length: 60 }, (_, i) => someBody(i, 1));
    expect(someBody(7, 1)).toEqual(women[7]);
    expect(new Set(women.map((w) => JSON.stringify(w.shape))).size).toBe(60);
    const heights = women.map((w) => w.height!), weights = women.map((w) => w.weight!);
    expect(Math.min(...heights)).toBeLessThan(1.56);
    expect(Math.max(...heights)).toBeGreaterThan(1.7);
    expect(Math.min(...weights)).toBeLessThan(-1.2);
    expect(Math.max(...weights)).toBeGreaterThan(1.2);
    const she = feminineLook(1, { brows: 1, lips: 0.2 }), he = feminineLook(-1, { brows: 1, lips: 0.2 });
    expect(she.brows!).toBeLessThan(he.brows! - 0.4);
    expect(she.lips!).toBeGreaterThan(he.lips!);
  });
});
