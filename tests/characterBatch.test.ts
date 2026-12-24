import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CharacterBatch,
  CharacterBodies,
  ClipBank,
  ContactShadows,
  HeldWeapons,
  poseForWeapon,
} from '../src/kits/characters/index';
import { TEST_HELD_WEAPONS } from './fixtures/engineFixtures';

function buildSyntheticRigAndClips(): { rig: THREE.Group; clips: THREE.AnimationClip[] } {
  const rig = new THREE.Group();
  const hips = new THREE.Group();
  hips.name = 'hips';
  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.4, 0);
  const armR = new THREE.Group();
  armR.name = 'armR';
  armR.position.set(-0.22, 0.35, 0);
  const legL = new THREE.Group();
  legL.name = 'legL';
  legL.position.set(0.1, -0.1, 0);
  hips.add(chest, legL);
  chest.add(armR);
  rig.add(hips);

  const torsoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.5, 0.24),
    Object.assign(new THREE.MeshStandardMaterial({ color: 0xe6c43c }), { name: 'ped_shirt' }),
  );
  chest.add(torsoMesh);

  const hatMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.1, 0.24),
    Object.assign(new THREE.MeshStandardMaterial({ color: 0xc84632 }), { name: 'ped_accent' }),
  );
  hatMesh.userData.variant = 1 * 256 + (1 << 2); // hat group (1), option 2 (ball cap)
  chest.add(hatMesh);

  const handMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.08, 0.08),
    Object.assign(new THREE.MeshStandardMaterial({ color: 0xe0ac84 }), { name: 'ped_skin' }),
  );
  handMesh.name = 'ped_handR';
  handMesh.position.set(0, -0.52, 0);
  armR.add(handMesh);

  const q0 = new THREE.Quaternion().toArray();
  const qSwing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.7).toArray();
  const qAim = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.35).toArray();
  const qDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.5).toArray();

  const walkClip = new THREE.AnimationClip('Walk', 0.8, [
    new THREE.QuaternionKeyframeTrack('legL.quaternion', [0, 0.4, 0.8], [...q0, ...qSwing, ...q0]),
  ]);
  const runClip = new THREE.AnimationClip('Run', 0.5, [
    new THREE.QuaternionKeyframeTrack('legL.quaternion', [0, 0.25, 0.5], [...q0, ...qSwing, ...q0]),
  ]);
  const aimClip = new THREE.AnimationClip('Aim', 0.4, [
    new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, 0.4], [...qAim, ...qAim]),
  ]);
  const fallClip = new THREE.AnimationClip('Fall', 0.3, [
    new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 0.3], [...q0, ...qDown]),
    new THREE.VectorKeyframeTrack('hips.position', [0, 0.3], [0, 0.9, 0, 0, 0.15, 0]),
  ]);
  const downClip = new THREE.AnimationClip('Down', 0.5, [
    new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 0.5], [...qDown, ...qDown]),
    new THREE.VectorKeyframeTrack('hips.position', [0, 0.5], [0, 0.15, 0, 0, 0.15, 0]),
  ]);
  const getUpClip = new THREE.AnimationClip('GetUp', 0.6, [
    new THREE.QuaternionKeyframeTrack('hips.quaternion', [0, 0.6], [...qDown, ...q0]),
    new THREE.VectorKeyframeTrack('hips.position', [0, 0.6], [0, 0.15, 0, 0, 0.9, 0]),
  ]);

  return { rig, clips: [walkClip, runClip, aimClip, fallClip, downClip, getUpClip] };
}

describe('Phase 1 (v4.5.0) — CharacterBatch GPU-Skinned GLBs, ClipBank & HeldWeapons', () => {
  it('bakes skeletal clips into ClipBank and layers upper-body Aim over walking legs without GC mixers', () => {
    const { rig, clips } = buildSyntheticRigAndClips();
    const bank = new ClipBank(rig, clips);
    expect(bank.has('Walk')).toBe(true);
    expect(bank.has('Aim')).toBe(true);
    expect(bank.upper.length).toBeGreaterThan(0);

    const scene = new THREE.Scene();
    const batch = new CharacterBatch('', 'slim', 8, 64, true);
    batch.heldWeaponDefs = TEST_HELD_WEAPONS;
    scene.add(batch.mesh);
    batch.useModel(rig, clips);

    const p1 = batch.create({ shirt: '#4f7cc9', look: { hair: 1, hat: 2, back: 1, pattern: 1, face: 1 } });
    const p2 = batch.create({ shirt: '#c94f4f', look: { hair: 2, hat: 0, back: 0, pattern: 5, face: 0 } });
    scene.add(p1.root, p2.root);
    p1.root.position.set(4, 0, -6);
    p2.root.position.set(-8, 0, 5);

    p1.hold('pistol', true);
    expect(p1.armed).toBe('one');
    p1.update(0.12, 2.2, false, Infinity, true);
    p2.update(0.12, 5.0, true, 1.5, true); // knocked down

    const shadows = new ContactShadows(16);
    shadows.begin();
    batch.flush(shadows, { minX: -20, maxX: 20, minZ: -20, maxZ: 20 });
    shadows.end();

    expect(batch.mesh.count).toBe(2);
    expect(batch.mesh.visible).toBe(true);
    expect(batch.shown.length).toBe(2);
    expect(shadows.mesh.count).toBe(2);

    const grip = new THREE.Matrix4();
    expect(p1.gripMatrix(grip)).toBe(true);

    // Transition p2 from Fall -> Down -> GetUp cleanly
    for (let s = 0; s < 10; s++) p2.update(0.1, 0, true, 0.5, true);
    expect(p2.lying || p2.showsWeapon === false).toBe(true);
    p2.update(0.2, 1.5, false, Infinity, true);
  });

  it('merges HeldWeapons into 1 instanced draw call tracking armed CharacterModels and resolves barrel muzzles', () => {
    const { rig, clips } = buildSyntheticRigAndClips();
    const scene = new THREE.Scene();
    const batch = new CharacterBatch('', 'guard', 8, 32, true);
    batch.heldWeaponDefs = TEST_HELD_WEAPONS;
    scene.add(batch.mesh);
    batch.useModel(rig, clips);

    const weaponsScene = new THREE.Group();
    const pistolRoot = new THREE.Group();
    pistolRoot.name = 'pistol';
    pistolRoot.userData.muzzle = 0.24;
    pistolRoot.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.22), new THREE.MeshStandardMaterial({ color: 0x222222 })));
    const smgRoot = new THREE.Group();
    smgRoot.name = 'rifle';
    smgRoot.userData.muzzle = 0.4;
    smgRoot.add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.38), new THREE.MeshStandardMaterial({ color: 0x111111 })));
    weaponsScene.add(pistolRoot, smgRoot);

    const held = new HeldWeapons('', 16, TEST_HELD_WEAPONS);
    scene.add(held.mesh);
    held.useModel(weaponsScene);

    const cop1 = batch.create({ shirt: '#2c4a8a' });
    const cop2 = batch.create({ shirt: '#22262d' });
    scene.add(cop1.root, cop2.root);
    cop1.hold('pistol', true);
    cop2.hold('rifle', true);
    expect(cop2.armed).toBe('two');
    cop1.update(0.1, 1.8, false, Infinity, true);
    cop2.update(0.1, 3.6, false, Infinity, true);

    batch.flush();
    held.flush([batch]);
    expect(held.mesh.count).toBe(2);
    expect(held.mesh.visible).toBe(true);

    const muzzle = new THREE.Vector3();
    expect(held.muzzleOf(cop1, muzzle)).toBe(true);
    expect(poseForWeapon('launcher', TEST_HELD_WEAPONS)).toBe('rocket');
    expect(poseForWeapon('grenade', TEST_HELD_WEAPONS)).toBe(false);
    expect(poseForWeapon('unknown', TEST_HELD_WEAPONS)).toBe(false);
  });
});

describe('CharacterBodies files', () => {
  it('fetches a weapons file only for a cast that can hold something', () => {
    const load = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockReturnValue(new Promise(() => {}));
    const asked = () => load.mock.calls.map(([url]) => url);
    try {
      new CharacterBodies(new THREE.Scene(), './people/', { bodies: ['keeper'] });
      expect(asked()).toEqual(['./people/keeper.glb']);
      load.mockClear();
      new CharacterBodies(new THREE.Scene(), './people/', { bodies: ['keeper'], heldWeapons: TEST_HELD_WEAPONS });
      expect(asked()).toEqual(['./people/keeper.glb', './people/weapons.glb']);
    } finally {
      load.mockRestore();
    }
  });
});
