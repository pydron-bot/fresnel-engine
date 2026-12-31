import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  countFrozenTransforms,
  freezeStaticTransforms,
  thawStaticTransforms,
  updateStaticTransform,
} from '../src/core/staticTransforms';

describe('staticTransforms', () => {
  it('freezes static subtrees and skips lights, cameras, skinned meshes, bones, and dynamic subtrees', () => {
    const root = new THREE.Group();
    const building = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    building.position.set(12, 3, -5);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1, 0.2, 1), new THREE.MeshBasicMaterial());
    roof.position.set(0, 1, 0);
    building.add(roof);

    const lamp = new THREE.PointLight(0xffffff, 1);
    const cam = new THREE.PerspectiveCamera();
    const dynGroup = new THREE.Group();
    dynGroup.userData.dynamic = true;
    const dynChild = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    dynGroup.add(dynChild);

    const bone = new THREE.Bone();
    const skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    root.add(building, lamp, cam, dynGroup, bone, skin);

    const stats = freezeStaticTransforms(root, {
      shouldFreeze: (o) => o !== root,
    });

    // When root itself is excluded by predicate, descendants inherit parentDynamic=true unless frozen directly.
    expect(stats.frozen).toBe(0);
    expect(stats.skipped).toBeGreaterThan(0);

    // Freezing the building directly freezes building + roof and computes exact world positions.
    const bStats = freezeStaticTransforms(building);
    expect(bStats).toEqual({ frozen: 2, skipped: 0 });
    expect(building.matrixAutoUpdate).toBe(false);
    expect(building.matrixWorldAutoUpdate).toBe(false);
    expect(roof.matrixWorld.elements[13]).toBeCloseTo(4, 5);
    expect(countFrozenTransforms(root)).toBe(2);

    // Manual update pushes a frozen transform edit cleanly through static children.
    building.position.set(20, 5, -5);
    updateStaticTransform(building);
    expect(roof.matrixWorld.elements[12]).toBeCloseTo(20, 5);
    expect(roof.matrixWorld.elements[13]).toBeCloseTo(6, 5);

    // Thawing restores automatic matrix updates.
    expect(thawStaticTransforms(building)).toBe(2);
    expect(building.matrixAutoUpdate).toBe(true);
    expect(building.matrixWorldAutoUpdate).toBe(true);
    expect(countFrozenTransforms(root)).toBe(0);
  });

  it('respects skipInstanced and leaves dynamic children unfrozen', () => {
    const group = new THREE.Group();
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
    const mover = new THREE.Group();
    mover.userData.dynamic = true;
    const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    mover.add(child);
    group.add(im, mover);

    const res = freezeStaticTransforms(group, { skipInstanced: true });
    expect(res.frozen).toBe(1); // only group itself
    expect(im.matrixAutoUpdate).toBe(true);
    expect(mover.matrixAutoUpdate).toBe(true);
    expect(child.matrixAutoUpdate).toBe(true);
  });
});
