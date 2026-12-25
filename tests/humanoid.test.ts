/**
 * The humanoid person model (`src/assets/humanoid`) and Curbside's 9 people built on it
 * (`examples/public/assets/curbside/<body>.glb`, `npm run build:people`): skeleton, clips, gait speed, ride height,
 * held-weapon grip, ragdoll on the new skeleton and distance LODs.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  buildHumanoid,
  buildHumanoidRig,
  CharacterActor,
  CharacterBatch, CharacterBodies,
  HUMANOID_BONES,
  HUMANOID_CLIP_DURATIONS,
  HUMANOID_PARENT,
  HUMANOID_UPPER_BONES,
  humanoidDims,
  humanoidGlb,
  keepHumanoidLod,
  mergeRigidParts,
  triangleCount,
  UPPER_BONES,
  type HumanoidBone,
} from '../src/kits/characters/index';
import { CURBSIDE_PEOPLE, PEOPLE_RIDE_HIP, PEOPLE_RUN_SPEED, PEOPLE_WALK_SPEED } from '../examples/curbside-city/peopleSpec';
import { BODY_KINDS } from '../examples/curbside-city/characterProfile';

const ASSETS = resolve(__dirname, '../examples/public/assets/curbside');

async function loadGlb(name: string): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }> {
  const buf = readFileSync(resolve(ASSETS, `${name}.glb`));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new GLTFLoader().parseAsync(ab, '');
  return { scene: gltf.scene, animations: gltf.animations };
}

/**
 * The original game's clip lengths (frames at 24 fps, blender/generators/characters.py), but for standing about: a
 * longer `Idle` (6 s, 2 in the original) and two more stances, hand on hip and arms folded.
 */
const ORIGINAL_SECONDS: Record<string, number> = {
  Idle: 6, IdleHip: 8, IdleFold: 8, Walk: 1, Run: 0.625, Punch: 0.3333, Punch2: 0.3333, Uppercut: 0.4167, Aim: 0.2917, AimBoth: 0.2917,
  AimRocket: 0.2917, Shoot: 0.125, ShootBoth: 0.125, ShootRocket: 0.2083, Fall: 0.5, Down: 1, GetUp: 0.9167,
  GetUpFast: 0.5, EnterCar: 0.5, Arrested: 1, Throw: 0.4167, Stagger: 0.2917, Hail: 1, Cower: 1, Cheer: 1, Ride: 1,
};

function sampleBone(scene: THREE.Object3D, clip: THREE.AnimationClip, t: number, bone: string, local?: THREE.Vector3): THREE.Vector3 {
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(t);
  scene.updateMatrixWorld(true);
  const o = scene.getObjectByName(bone)!;
  const p = (local ?? new THREE.Vector3()).clone().applyMatrix4(o.matrixWorld);
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  return p;
}

function angleAt(a: THREE.Vector3, m: THREE.Vector3, b: THREE.Vector3): number {
  return new THREE.Vector3().subVectors(a, m).angleTo(new THREE.Vector3().subVectors(b, m)) * THREE.MathUtils.RAD2DEG;
}

describe('humanoid rig', () => {
  it('has the standard 18 bones (knees, elbows, spine, neck, hands, feet) in one hierarchy with grips in the hands', () => {
    expect(HUMANOID_BONES).toEqual([
      'root', 'hips', 'spine', 'chest', 'neck', 'head',
      'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR',
      'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
    ]);
    const rig = buildHumanoidRig(humanoidDims());
    for (const b of HUMANOID_BONES) {
      const parent = HUMANOID_PARENT[b];
      expect(rig.bones[b].parent?.name ?? null).toBe(parent === null ? null : parent);
      expect(rig.bones[b].quaternion.equals(new THREE.Quaternion())).toBe(true);
    }
    expect(rig.gripR.parent).toBe(rig.bones.handR);
    expect(rig.gripL.parent).toBe(rig.bones.handL);
    // A 1.75 m person: knees about half-way up, the head on top, the hands at mid-thigh.
    const w = (b: HumanoidBone) => rig.bones[b].getWorldPosition(new THREE.Vector3());
    expect(w('shinL').y).toBeCloseTo(0.485, 2);
    expect(w('footL').y).toBeCloseTo(0.075, 2);
    expect(w('head').y).toBeGreaterThan(1.5);
    expect(w('handR').x).toBeLessThan(0);
    expect(w('handL').x).toBeGreaterThan(0);
    // The upper-body mask carries the new arm chain and the legacy arm bones.
    for (const b of HUMANOID_UPPER_BONES) expect(UPPER_BONES).toContain(b);
    expect(UPPER_BONES).toContain('armR');
  });

  it('builds the same GLB bytes from the same spec (reproducible assets)', () => {
    const spec = CURBSIDE_PEOPLE.cop;
    const a = humanoidGlb(buildHumanoid('cop', spec), spec);
    const b = humanoidGlb(buildHumanoid('cop', spec), spec);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Buffer.from(a).equals(readFileSync(resolve(ASSETS, 'cop.glb')))).toBe(true);
  });
});

describe("Curbside's 9 people on the humanoid rig", () => {
  it('every body has the skeleton, both LODs, its colour slots and the walk / run speeds', async () => {
    expect(Object.keys(CURBSIDE_PEOPLE).sort()).toEqual([...BODY_KINDS].sort());
    for (const name of BODY_KINDS) {
      const { scene } = await loadGlb(name);
      const armature = scene.children[0];
      expect(armature.userData.walkSpeed).toBe(1.6);
      expect(armature.userData.runSpeed).toBe(5.5);
      for (const b of HUMANOID_BONES) {
        const o = scene.getObjectByName(b);
        expect(o, `${name} ${b}`).toBeTruthy();
        const parent = HUMANOID_PARENT[b];
        if (parent) expect(o!.parent!.name).toBe(parent);
      }
      expect(scene.getObjectByName('gripR')!.parent!.name).toBe('handR');
      const lods = new Set<number>();
      const slots = new Set<string>();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        expect(HUMANOID_BONES).toContain(m.parent!.name);
        lods.add(m.userData.lod);
        slots.add((m.material as THREE.Material).name.split('_').pop()!);
      });
      expect([...lods].sort()).toEqual([0, 1]);
      for (const s of ['skin', 'hair', 'shirt', 'pants', 'shoes']) expect(slots, `${name} ${s}`).toContain(s);
    }
  });

  it('keeps each body identity: accessories and the crowd variety parts', async () => {
    const names = async (body: string) => {
      const { scene } = await loadGlb(body);
      const out = new Set<string>();
      scene.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && o.userData.lod === 0) out.add(o.name.slice(body.length + 1));
      });
      return out;
    };
    const variety = ['crop', 'afro', 'bun', 'longback', 'crown', 'cappeak', 'brim', 'sunhat', 'visorband', 'visorpeak', 'bucketbrim', 'bucket', 'bandana', 'bandanaknot', 'shades', 'pack', 'bag', 'strap'];
    for (const crowd of ['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat']) {
      const n = await names(crowd);
      for (const v of variety) expect(n, `${crowd} ${v}`).toContain(v);
    }
    expect(await names('player_f')).toContain('ponytail');
    expect(await names('ped_slim')).toContain('backpack');
    expect(await names('ped_stocky')).toContain('peak');
    expect(await names('ped_coat')).toContain('coat');
    expect(await names('ped_coat')).toContain('hairback');
    const cop = await names('cop');
    for (const p of ['cap', 'brim', 'capband', 'badge', 'belt', 'holster', 'sleeveL', 'sleeveR']) expect(cop).toContain(p);
    const vex = await names('vex');
    for (const p of ['bib', 'toolbelt', 'pouchL']) expect(vex).toContain(p);
    const tuna = await names('tuna');
    for (const p of ['hood', 'earcupL', 'headband']) expect(tuna).toContain(p);
    const pike = await names('pike');
    for (const p of ['coat', 'skirtL', 'skirtR', 'collar']) expect(pike).toContain(p);
  });

  it('has the 24 original clips at their durations and two more stances, every one keying every bone', async () => {
    expect(Object.keys(HUMANOID_CLIP_DURATIONS).sort()).toEqual(Object.keys(ORIGINAL_SECONDS).sort());
    for (const name of BODY_KINDS) {
      const { animations } = await loadGlb(name);
      expect(animations.map((a) => a.name).sort()).toEqual(Object.keys(ORIGINAL_SECONDS).sort());
      for (const clip of animations) {
        expect(clip.duration, `${name} ${clip.name}`).toBeCloseTo(ORIGINAL_SECONDS[clip.name], 3);
        const keyed = new Set(clip.tracks.filter((t) => t.name.endsWith('.quaternion')).map((t) => t.name.split('.')[0]));
        expect(keyed.size).toBe(HUMANOID_BONES.length);
      }
    }
  });

  it("Walk's and Run's planted foot moves back at walkSpeed / runSpeed, with real knee bend", async () => {
    const { scene, animations } = await loadGlb('player');
    for (const [clipName, speed, window] of [
      ['Walk', PEOPLE_WALK_SPEED, [0.1, 0.35]],
      ['Run', PEOPLE_RUN_SPEED, [0.06, 0.16]],
    ] as const) {
      const clip = animations.find((a) => a.name === clipName)!;
      const T = clip.duration;
      const t0 = window[0] * T;
      const t1 = window[1] * T;
      const a = sampleBone(scene, clip, t0, 'footL');
      const b = sampleBone(scene, clip, t1, 'footL');
      const v = (b.z - a.z) / (t1 - t0);
      expect(v / -speed, clipName).toBeGreaterThan(0.95);
      expect(v / -speed, clipName).toBeLessThan(1.05);
      // Planted: the ankle stays at its height through mid-stance.
      expect(Math.abs(b.y - a.y)).toBeLessThan(0.01);
      // Knees bend: in swing the knee closes well past standing.
      let minKnee = 180;
      for (let i = 0; i < 12; i++) {
        const t = (i / 12) * T;
        const k = angleAt(sampleBone(scene, clip, t, 'thighL'), sampleBone(scene, clip, t, 'shinL'), sampleBone(scene, clip, t, 'footL'));
        minKnee = Math.min(minKnee, k);
      }
      expect(minKnee, clipName).toBeLessThan(clipName === 'Run' ? 100 : 130);
      // Elbows bend too.
      const elbow = angleAt(sampleBone(scene, clip, 0, 'upperArmR'), sampleBone(scene, clip, 0, 'lowerArmR'), sampleBone(scene, clip, 0, 'handR'));
      expect(elbow).toBeLessThan(clipName === 'Run' ? 110 : 172);
    }
  });

  it('rides with the hips at the seat height (0.75 m) and the knees bent, on every body', async () => {
    for (const name of BODY_KINDS) {
      const { scene, animations } = await loadGlb(name);
      const ride = animations.find((a) => a.name === 'Ride')!;
      for (const t of [0, 0.5]) {
        expect(sampleBone(scene, ride, t, 'hips').y, name).toBeCloseTo(PEOPLE_RIDE_HIP, 3);
        const knee = angleAt(sampleBone(scene, ride, t, 'thighL'), sampleBone(scene, ride, t, 'shinL'), sampleBone(scene, ride, t, 'footL'));
        expect(knee, name).toBeLessThan(150);
      }
    }
  });

  it('kneels when arrested: knees on the ground, hands on the head', async () => {
    const { scene, animations } = await loadGlb('ped_stocky');
    const clip = animations.find((a) => a.name === 'Arrested')!;
    const knee = sampleBone(scene, clip, 0, 'shinL');
    expect(knee.y).toBeLessThan(0.1);
    const head = sampleBone(scene, clip, 0, 'head');
    const hand = sampleBone(scene, clip, 0, 'handR');
    expect(hand.distanceTo(head)).toBeLessThan(0.3);
    expect(hand.y).toBeGreaterThan(head.y);
  });
});

describe('connected bodies', () => {
  const asset = buildHumanoid('player', CURBSIDE_PEOPLE.player);
  const own = asset.parts.filter((p) => p.lod === 0 && p.variant === undefined);

  it('bends the trousers at the knee and the sleeves at the elbow as one surface, with no gap', () => {
    const parts = new Set(own.map((p) => p.name.slice('player_'.length)));
    for (const p of ['torso', 'sleeveL', 'sleeveR', 'legL', 'legR']) expect(parts, p).toContain(p);
    const root = new THREE.Group();
    const rig = buildHumanoidRig(asset.dims);
    root.add(rig.root);
    const pants = new THREE.MeshStandardMaterial({ name: 'pants' });
    const leg = own.find((p) => p.name === 'player_legL')!;
    rig.bones[leg.bone].add(new THREE.Mesh(leg.geometry, pants));
    const [skinned] = mergeRigidParts(root);
    expect(skinned.skeleton.bones.map((b) => b.name)).toEqual(expect.arrayContaining(['thighL', 'shinL', 'hips']));
    const rest = skinned.geometry.getAttribute('position');
    rig.bones.shinL.rotation.x = Math.PI / 2;
    root.updateMatrixWorld(true);
    skinned.skeleton.update();
    // No edge along the leg stretches to a tear: the whole skin follows both bones.
    const index = skinned.geometry.index!;
    const at = (i: number, bent: boolean) => {
      const p = new THREE.Vector3().fromBufferAttribute(rest, i);
      return bent ? skinned.applyBoneTransform(i, p) : p;
    };
    for (let i = 0; i < index.count; i += 3) {
      const [a, b] = [index.getX(i), index.getX(i + 1)];
      expect(at(a, true).distanceTo(at(b, true))).toBeLessThan(at(a, false).distanceTo(at(b, false)) + 0.075);
    }
    // The hem went back with the shin, the hip end stayed.
    const box = new THREE.Box3();
    for (let i = 0; i < rest.count; i++) box.expandByPoint(at(i, true));
    expect(box.min.z).toBeLessThan(-0.35);
    expect(box.max.y).toBeGreaterThan(0.9);
  });

  it('gives every person a face, fingers and baked shade, in the crowd and merged alike', async () => {
    const names = new Set(own.map((p) => p.name.slice('player_'.length)));
    for (const p of ['head', 'whiteL', 'eyeL', 'lidL', 'browL', 'mouth', 'soleL', 'neckline']) expect(names, p).toContain(p);
    const { scene, animations } = await loadGlb('player');
    const batch = new CharacterBatch('', 'player');
    batch.useModel(scene, animations);
    const skin = batch.mesh.geometry.getAttribute('aBone');
    expect(skin.itemSize).toBe(4);
    let blended = 0;
    let darkest = 1;
    for (let i = 0; i < skin.count; i++) {
      if (skin.getZ(i) > 0 && skin.getY(i) !== skin.getX(i)) blended++;
      darkest = Math.min(darkest, skin.getW(i));
      expect(skin.getW(i)).toBeLessThanOrEqual(1);
    }
    expect(blended).toBeGreaterThan(200);
    expect(darkest).toBeLessThan(0.6);
    batch.dispose();
    const again = await loadGlb('player');
    keepHumanoidLod(again.scene, 0);
    for (const m of mergeRigidParts(again.scene)) {
      if (!/_(skin|shirt|pants)$/.test(m.name)) continue;
      expect(m.geometry.getAttribute('color').itemSize).toBe(3);
      expect((m.material as THREE.Material).vertexColors).toBe(true);
    }
  });

  it('stays inside the crowd budget: a near person under 3,600 triangles, a far one under 750', () => {
    for (const [name, spec] of Object.entries(CURBSIDE_PEOPLE)) {
      const count = (lod: 0 | 1) => buildHumanoid(name, spec).parts.filter((p) => p.lod === lod && p.variant === undefined).reduce((n, p) => n + triangleCount(p.geometry), 0);
      expect(count(0), name).toBeLessThan(3600);
      expect(count(1), name).toBeLessThan(750);
    }
  });
});

describe('held weapons on the hand bone', () => {
  it("a crowd model's grip is the right hand's gripR, the barrel level and ahead when aiming", async () => {
    const { scene, animations } = await loadGlb('cop');
    const batch = new CharacterBatch('', 'cop');
    batch.heldWeaponDefs = [{ id: 'pistol', node: 'pistol', pose: 'one', muzzle: 0.2, muzzleHeight: 0.05 }];
    batch.useModel(scene, animations);
    const m = batch.create({});
    m.hold('pistol', true);
    for (let i = 0; i < 60; i++) m.update(1 / 60, 0);
    const g = new THREE.Matrix4();
    expect(m.gripMatrix(g)).toBe(true);
    const pos = new THREE.Vector3().setFromMatrixPosition(g);
    const barrel = new THREE.Vector3().setFromMatrixColumn(g, 2).normalize();
    // Barrel forward and level, the grip ahead of the right shoulder at about shoulder height.
    expect(barrel.z).toBeGreaterThan(0.95);
    expect(pos.z).toBeGreaterThan(0.35);
    expect(pos.y).toBeGreaterThan(1.2);
    expect(pos.y).toBeLessThan(1.5);
    expect(pos.x).toBeLessThan(0);
    // The hand bone's own frame (no slerp) agrees: the gun follows the hand.
    const hand = (m as unknown as { rig: THREE.Object3D }).rig.getObjectByName('handR')!;
    const handBarrel = new THREE.Vector3(0, 0, 1).applyQuaternion(hand.getWorldQuaternion(new THREE.Quaternion()).multiply(scene.getObjectByName('gripR')!.quaternion));
    expect(handBarrel.z).toBeGreaterThan(0.9);
    batch.dispose();
  });

  it("the player's hand mount (CharacterActor) is the grip node on the hand", async () => {
    const { scene, animations } = await loadGlb('player');
    keepHumanoidLod(scene, 0);
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3());
    actor.attachSkinnedModel(scene, animations);
    const mount = actor.getHandMount()!;
    expect(mount.bone.name).toBe('handR');
    const grip = scene.getObjectByName('gripR')!;
    expect(mount.localPos.distanceTo(grip.position)).toBeLessThan(1e-6);
    expect(mount.gripQuat.angleTo(grip.quaternion)).toBeLessThan(1e-6);
  });
});

describe('ragdoll on the new skeleton', () => {
  it('a knocked-down player lies on the road (not in it) with bent knees and elbows, and gets up', async () => {
    const { scene, animations } = await loadGlb('player');
    keepHumanoidLod(scene, 0);
    const draws = mergeRigidParts(scene);
    expect(draws.length).toBeLessThanOrEqual(8);
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3());
    actor.attachSkinnedModel(scene, animations);
    for (let i = 0; i < 10; i++) actor.update(1 / 60, i / 60, { moveX: 0, moveY: 1, cameraYaw: Math.PI, sprint: false, jump: false });
    actor.triggerRagdoll(new THREE.Vector3(0, 0.3, -1), 9);
    for (let i = 0; i < 180; i++) actor.update(1 / 60, 1 + i / 60, null);
    scene.updateMatrixWorld(true);
    const w = (b: string) => scene.getObjectByName(b)!.getWorldPosition(new THREE.Vector3());
    // Lying: the pelvis low, nothing under the road.
    expect(w('hips').y).toBeLessThan(0.35);
    for (const b of HUMANOID_BONES) if (b !== 'root') expect(w(b).y, b).toBeGreaterThan(0.02);
    // Knees and elbows bent, not straight sticks.
    for (const s of ['L', 'R']) {
      expect(angleAt(w(`thigh${s}`), w(`shin${s}`), w(`foot${s}`)), `knee ${s}`).toBeLessThan(170);
      expect(angleAt(w(`upperArm${s}`), w(`lowerArm${s}`), w(`hand${s}`)), `elbow ${s}`).toBeLessThan(170);
    }
    // The skeleton follows the particles: the knee bone sits on the knee particle's side of the leg.
    actor.standUp();
    for (let i = 0; i < 90; i++) actor.update(1 / 60, 4 + i / 60, null);
    scene.updateMatrixWorld(true);
    expect(actor.ragdoll).toBe(false);
    expect(w('head').y).toBeGreaterThan(1.4);
  });
});

describe('distance LODs', () => {
  async function batchWith(split: boolean): Promise<CharacterBatch> {
    const { scene, animations } = await loadGlb('ped_slim');
    const batch = new CharacterBatch('', 'ped_slim');
    batch.useModel(scene, animations);
    batch.lod = { distance: 20, split };
    return batch;
  }
  const tris = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

  it('builds a near and a much cheaper far mesh from the GLB', async () => {
    const batch = await batchWith(true);
    expect(batch.hasFarLod).toBe(true);
    expect(tris(batch.farMesh.geometry)).toBeLessThan(tris(batch.mesh.geometry) * 0.45);
    expect(batch.farMesh.material).toBe(batch.mesh.material);
    batch.dispose();
  });

  it('split: near people draw the near mesh, far ones the far mesh (rows after the near ones), with hysteresis', async () => {
    const batch = await batchWith(true);
    const scene = new THREE.Scene();
    const near = batch.create({});
    const far = batch.create({});
    near.root.position.set(5, 0, 0);
    far.root.position.set(40, 0, 0);
    scene.add(near.root, far.root);
    const eye = new THREE.Vector3(0, 1.6, 0);
    batch.flush(undefined, undefined, eye);
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([1, 1]);
    expect(near.lodFar).toBe(false);
    expect(far.lodFar).toBe(true);
    expect(batch.farMesh.userData.crowdRowOffset).toBe(1);
    // Hysteresis: just past the distance stays near, well past goes far, just inside stays far.
    near.root.position.set(21, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near.lodFar).toBe(false);
    near.root.position.set(23, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near.lodFar).toBe(true);
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([0, 2]);
    expect(batch.mesh.visible).toBe(false);
    near.root.position.set(19, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near.lodFar).toBe(true);
    near.root.position.set(17, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near.lodFar).toBe(false);
    // No eye: everyone near (other games, tests).
    batch.flush();
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([2, 0]);
    batch.dispose();
  });

  it('`near`: only the closest few are drawn near, and two at about the same distance do not swap each frame', async () => {
    const batch = await batchWith(true);
    batch.lod = { distance: 20, split: true, near: 2 };
    const scene = new THREE.Scene(), eye = new THREE.Vector3(0, 1.6, 0);
    const people = [9, 4, 12, 6, 40].map((x) => {
      const m = batch.create({});
      m.root.position.set(x, 0, 0);
      scene.add(m.root);
      return m;
    });
    const near = () => people.map((m) => !m.lodFar);
    batch.flush(undefined, undefined, eye);
    expect(near()).toEqual([false, true, false, true, false]);
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([2, 3]);
    expect(batch.farMesh.userData.crowdRowOffset).toBe(2);
    // A little closer than one of them: the place is kept. Clearly closer: it changes hands.
    people[0].root.position.set(5.9, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near()).toEqual([false, true, false, true, false]);
    people[0].root.position.set(5, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near()).toEqual([true, true, false, false, false]);
    // Fewer than that about: everybody within the distance.
    for (const i of [0, 1]) people[i].root.position.set(60, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect(near()).toEqual([false, false, true, true, false]);
    // Without an eye there is no distance to go by: everyone near, as before.
    batch.flush();
    expect(near()).toEqual([true, true, true, true, true]);
    batch.dispose();
  });

  it('`near` counts all the bodies together', async () => {
    const scene = new THREE.Scene();
    const bodies = new CharacterBodies(scene, '', { bodies: ['ped_slim', 'ped_stocky'], lod: { distance: 20, split: true, near: 3 } });
    for (const batch of bodies.batchList) {
      const { scene: model, animations } = await loadGlb(batch.kind);
      batch.useModel(model, animations);
    }
    const people = [3, 5, 7, 9].flatMap((x) => (['ped_slim', 'ped_stocky'] as const).map((kind, i) => {
      const m = bodies.batches[kind].create({});
      m.root.position.set(x + i, 0, 0);
      scene.add(m.root);
      return m;
    }));
    bodies.flushAll(undefined, undefined, new THREE.Vector3(0, 1.6, 0));
    expect(people.map((m) => !m.lodFar)).toEqual([true, true, true, false, false, false, false, false]);
    expect(bodies.batchList.map((b) => [b.mesh.count, b.farMesh.count])).toEqual([[2, 2], [1, 3]]);
    bodies.dispose();
  });

  it('one draw per body (split off): everyone near while anyone is close, else everyone far', async () => {
    const batch = await batchWith(false);
    const scene = new THREE.Scene();
    const a = batch.create({});
    const b = batch.create({});
    a.root.position.set(5, 0, 0);
    b.root.position.set(60, 0, 0);
    scene.add(a.root, b.root);
    const eye = new THREE.Vector3(0, 1.6, 0);
    batch.flush(undefined, undefined, eye);
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([2, 0]);
    a.root.position.set(30, 0, 0);
    batch.flush(undefined, undefined, eye);
    expect([batch.mesh.count, batch.farMesh.count]).toEqual([0, 2]);
    expect(batch.mesh.visible && batch.farMesh.visible).toBe(false);
    batch.dispose();
  });
});

describe('Curbside player standing still after a blast', () => {
  it.each(['stand', 'interrupted stand', 'respawn'])('plants both feet and can aim after %s', async (cause) => {
    const { scene, animations } = await loadGlb('player');
    keepHumanoidLod(scene, 0);
    mergeRigidParts(scene);
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3());
    actor.attachSkinnedModel(scene, animations);
    const ctrl = { moveX: 0, moveY: 0, cameraYaw: Math.PI, sprint: false, jump: false };
    let frame = 0;
    const advance = (frames: number) => {
      for (let i = 0; i < frames; i++) {
        actor.update(1 / 60, frame++ / 60, ctrl);
        actor.setAimClip(actor.ragdoll ? null : 'aim');
      }
    };
    const knock = () => {
      actor.triggerRagdoll(new THREE.Vector3(0, 0.3, 1), 9);
      advance(120);
      actor.standUp();
    };
    advance(100);
    knock();
    if (cause !== 'stand') {
      advance(12);
      if (cause === 'respawn') actor.resetPose();
      else knock();
    }
    // Idle leg tracks stay constant while the upper-body clip keeps playing.
    // A step forward would animate the legs and mask a stale recovery pose.
    advance(120);
    const w = (b: string) => scene.getObjectByName(b)!.getWorldPosition(new THREE.Vector3());
    for (const side of ['L', 'R']) {
      const foot = w('foot' + side);
      expect(foot.y).toBeCloseTo(0.08, 1);
      expect(Math.abs(foot.z - actor.position.z)).toBeLessThan(0.1);
      expect(angleAt(w('thigh' + side), w('shin' + side), foot)).toBeGreaterThan(165);
    }
    expect(w('handR').z - w('upperArmR').z).toBeGreaterThan(0.35);
  });
});
