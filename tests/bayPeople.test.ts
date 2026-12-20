import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createPeople } from '../examples/bay/people';

function pedestrianGroups(scene: THREE.Scene): THREE.Group[] {
  return scene.children.filter(
    (child): child is THREE.Group => child instanceof THREE.Group && child.name.startsWith('bay-pedestrian-'),
  );
}

function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes.push(obj);
  });
  return meshes;
}

describe('bay people', () => {
  it('caps pedestrian count to 3 on phone and 6 on desktop with appropriate shadow settings', () => {
    const phoneScene = new THREE.Scene();
    const phonePeople = createPeople(phoneScene as unknown as Parameters<typeof createPeople>[0], true);
    const phoneGroups = pedestrianGroups(phoneScene);
    expect(phoneGroups).toHaveLength(3);
    for (const group of phoneGroups) {
      const meshes = collectMeshes(group);
      expect(meshes.length).toBeGreaterThan(0);
      expect(meshes.every((m) => m.castShadow === false)).toBe(true);
    }
    phonePeople.dispose();

    const desktopScene = new THREE.Scene();
    const desktopPeople = createPeople(desktopScene as unknown as Parameters<typeof createPeople>[0], false);
    const desktopGroups = pedestrianGroups(desktopScene);
    expect(desktopGroups).toHaveLength(6);
    for (const group of desktopGroups) {
      const meshes = collectMeshes(group);
      expect(meshes.length).toBeGreaterThan(0);
      expect(meshes.every((m) => m.castShadow === true)).toBe(true);
    }
    desktopPeople.dispose();
  });

  it('spawns on sidewalk lanes z=-6 and z=-4 within x=-26..26, y=0 and stays within bounds while walking', () => {
    const scene = new THREE.Scene();
    const people = createPeople(scene as unknown as Parameters<typeof createPeople>[0], false);
    const groups = pedestrianGroups(scene);
    const startX = groups.map((g) => g.position.x);

    for (const g of groups) {
      expect(g.position.x).toBeGreaterThanOrEqual(-26);
      expect(g.position.x).toBeLessThanOrEqual(26);
      expect([-6, -4]).toContain(g.position.z);
      expect(g.position.y).toBe(0);
    }

    // Advance enough simulated time for pedestrians to reach x=±26 and reverse direction.
    for (let i = 0; i < 600; i++) {
      people.update(1 / 30, 0, 0);
      for (const g of groups) {
        expect(g.position.x).toBeGreaterThanOrEqual(-26 - 1e-6);
        expect(g.position.x).toBeLessThanOrEqual(26 + 1e-6);
        expect(g.position.y).toBe(0);
      }
    }

    const movedCount = groups.filter((g, i) => Math.abs(g.position.x - startX[i]) > 0.5).length;
    expect(movedCount).toBe(groups.length);
    people.dispose();
  });

  it('animates bone transforms and keeps feet above the sidewalk plane via IK grounding', () => {
    const scene = new THREE.Scene();
    const people = createPeople(scene as unknown as Parameters<typeof createPeople>[0], true);
    const first = pedestrianGroups(scene)[0];
    const footL = first.getObjectByName('footL');
    const footR = first.getObjectByName('footR');
    expect(footL).toBeDefined();
    expect(footR).toBeDefined();

    const qBefore = footL!.quaternion.clone();
    const worldPos = new THREE.Vector3();
    let changed = false;

    for (let i = 0; i < 40; i++) {
      people.update(1 / 30, 0, 0);
      if (footL!.quaternion.angleTo(qBefore) > 0.02) changed = true;
      footL!.getWorldPosition(worldPos);
      expect(worldPos.y).toBeGreaterThanOrEqual(-1e-3);
      footR!.getWorldPosition(worldPos);
      expect(worldPos.y).toBeGreaterThanOrEqual(-1e-3);
    }

    expect(changed).toBe(true);
    people.dispose();
  });

  it('keeps the walking crowd’s hip excursion under 4 cm through a full cycle', () => {
    const scene = new THREE.Scene();
    const people = createPeople(scene, true);
    const hips = pedestrianGroups(scene)[0].getObjectByName('hips')!;
    const v = new THREE.Vector3();
    const heights = Array.from({ length: 120 }, () => {
      people.update(1 / 60, 0, 0);
      return hips.getWorldPosition(v).y;
    });
    const travel = Math.max(...heights) - Math.min(...heights);
    expect(travel).toBeLessThan(0.04);
    expect(travel).toBeGreaterThan(0.02);
    people.dispose();
  });

  it('triggers a DMS physical shove reaction only on the nearest pedestrian', () => {
    const scene = new THREE.Scene();
    const people = createPeople(scene as unknown as Parameters<typeof createPeople>[0], false);
    const groups = pedestrianGroups(scene);

    // Choose pedestrian 2 and place the player just behind it on -Z so the shove pushes toward +Z.
    const target = groups[2];
    const playerX = target.position.x;
    const playerZ = target.position.z - 0.8;
    people.update(1 / 60, playerX, playerZ);

    const hips = target.getObjectByName('hips');
    expect(hips).toBeDefined();
    const hipsBefore = new THREE.Vector3();
    hips!.getWorldPosition(hipsBefore);

    people.shove();

    // In DMS mode the group sits at the world origin while `poseHumanoidRig` drives `hips` in world space.
    expect(target.position.x).toBe(0);
    expect(target.position.z).toBe(0);

    // Other pedestrians should still be in kinematic walking mode on their sidewalk lanes.
    for (let i = 0; i < groups.length; i++) {
      if (i === 2) continue;
      expect([-6, -4]).toContain(Math.round(groups[i].position.z));
    }

    for (let i = 0; i < 20; i++) {
      people.update(1 / 60, playerX, playerZ);
    }

    const hipsAfter = new THREE.Vector3();
    hips!.getWorldPosition(hipsAfter);
    const displacement = hipsAfter.distanceTo(hipsBefore);
    expect(displacement).toBeGreaterThan(0.15);
    expect(hipsAfter.z).toBeGreaterThan(hipsBefore.z);
    people.dispose();
  });

  it('handles non-positive/NaN dt safely and disposes cleanly and idempotently', () => {
    const scene = new THREE.Scene();
    const people = createPeople(scene as unknown as Parameters<typeof createPeople>[0], true);
    const groups = pedestrianGroups(scene);
    const initialX = groups[0].position.x;

    people.update(0, 0, 0);
    people.update(-0.5, 0, 0);
    people.update(Number.NaN, Number.NaN, Number.POSITIVE_INFINITY);
    expect(groups[0].position.x).toBe(initialX);
    expect(Number.isFinite(groups[0].position.x)).toBe(true);

    people.dispose();
    expect(pedestrianGroups(scene)).toHaveLength(0);

    // Safe to call again after disposal.
    expect(() => people.update(1 / 60, 0, 0)).not.toThrow();
    expect(() => people.shove()).not.toThrow();
    expect(() => people.dispose()).not.toThrow();
  });
});

it('moves one actor between step, fall, trail and flat pavement and releases the course', () => {
  const scene = new THREE.Scene();
  const people = createPeople(scene as unknown as Parameters<typeof createPeople>[0], true);
  people.trial('step', false, 25, 0);
  const actor = scene.getObjectByName('bay-balance-trial')!;
  const shadows = actor.getObjectByName('Bay actor contact shadows')!;
  for (let i = 0; i < 120; i++) people.update(1 / 30, 0, 0);
  expect(people.report()).toMatchObject({ status: 'held', stepLanded: true });
  expect(people.trialSeconds).toBe(4);
  people.playFall(false);
  for (let i = 0; i < 240; i++) people.update(1 / 30, 0, 0);
  expect(people.fall()).toMatchObject({ down: true, recovered: false, assistJ: 0 });
  expect(people.report()).toBeNull();
  people.playTrail();
  expect(shadows.visible).toBe(false);
  expect(people.fall()).toBeNull();
  expect(scene.getObjectByName('Bay · Tidewalk')).toBeTruthy();
  for (let i = 0; i < 180; i++) people.update(1 / 30, 0, 0);
  expect(people.trail()?.phase).toBe('Turn');
  people.playMovement();
  expect(people.trail()).toBeNull();
  expect(scene.getObjectByName('bay-balance-trial')).toBe(actor);
  expect(scene.getObjectByName('Bay · Tidewalk')).toBeUndefined();
  expect(shadows.visible).toBe(true);
  people.dispose();
  expect(actor.parent).toBeNull();
});
