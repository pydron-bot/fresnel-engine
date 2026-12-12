import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetLibrary, FirstPersonViewModelRig, GameCameraRig } from '../src/index';

describe('Fresnel Engine v2.0 — AssetLibrary, First-Person Camera & ViewModelRig', () => {
  it('AssetLibrary clones scenes with selective material isolation and findMaterials', () => {
    const lib = new AssetLibrary();
    const src = new THREE.Group();
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x2d5fb5 });
    plateMat.name = 'plate';
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x1b2f52 });
    trimMat.name = 'trim';
    const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), plateMat);
    const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), trimMat);
    src.add(m1, m2);
    lib.register('frame_test', src);

    const a = lib.clone('frame_test', { cloneMaterials: ['plate'] })!;
    const b = lib.clone('frame_test', { cloneMaterials: ['plate'] })!;
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();

    const aPlate = AssetLibrary.findMaterials(a, 'plate')[0];
    const bPlate = AssetLibrary.findMaterials(b, 'plate')[0];
    const aTrim = AssetLibrary.findMaterials(a, 'trim')[0];
    const bTrim = AssetLibrary.findMaterials(b, 'trim')[0];

    expect(aPlate).not.toBe(bPlate); // cloned per instance
    expect(aTrim).toBe(bTrim); // shared across instances
  });

  it('GameCameraRig firstPerson mode places camera at eye height with clamped pitch & ADS FOV zoom', () => {
    const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 500);
    const rig = new GameCameraRig(cam);
    rig.mode = 'firstPerson';
    rig.baseFov = 68;
    rig.adsFov = 46;
    rig.yaw = 0.5;
    rig.pitch = 0.1;

    const targetPos = new THREE.Vector3(10, 2, -5);
    for (let i = 0; i < 30; i++) {
      rig.update(1 / 60, { position: targetPos, yaw: 0.5, speed: 0, eyeHeight: 1.62, ads: 1 }, 0, 0.2, 0);
    }

    expect(cam.position.x).toBeCloseTo(10, 3);
    expect(cam.position.y).toBeCloseTo(3.62, 1);
    expect(cam.position.z).toBeCloseTo(-5, 3);
    expect(rig.pitch).toBeLessThanOrEqual(1.35);
    expect(cam.fov).toBeLessThan(52); // smoothly zoomed toward adsFov=46
  });

  it('FirstPersonViewModelRig switches slots, interpolates hip to ADS, kicks recoil & queries muzzle', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(64, 16 / 9, 0.04, 500);
    scene.add(cam);
    const rig = new FirstPersonViewModelRig(cam, 0.38);

    const g0 = new THREE.Group();
    const muzzle0 = new THREE.Object3D();
    muzzle0.position.set(0, 0.02, -0.6);
    g0.add(muzzle0);
    const g1 = new THREE.Group();

    rig.setSlots([{ group: g0, muzzle: muzzle0 }, { group: g1, isMelee: true }]);
    expect(g0.visible).toBe(true);
    expect(g1.visible).toBe(false);

    // Hip-fire position
    for (let i = 0; i < 30; i++) {
      rig.update({ dt: 1 / 60, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: true });
    }
    const hipX = rig.vmRoot.position.x;
    expect(hipX).toBeGreaterThan(0.14);

    // ADS centers the weapon
    for (let i = 0; i < 40; i++) {
      rig.update({ dt: 1 / 60, moveSpeed: 0, onGround: true, ads: true, lookDeltaX: 0, lookDeltaY: 0, visible: true });
    }
    expect(Math.abs(rig.vmRoot.position.x)).toBeLessThan(0.02);

    // Muzzle world position lies in front of the camera (-Z)
    const muzzleWorld = new THREE.Vector3();
    expect(rig.getMuzzleWorldPos(muzzleWorld)).toBe(true);
    expect(muzzleWorld.z).toBeLessThan(0);

    // Slot switch
    rig.setActiveSlot(1);
    expect(rig.activeSlotIndex).toBe(1);
    expect(g0.visible).toBe(false);
    expect(g1.visible).toBe(true);
  });
});
