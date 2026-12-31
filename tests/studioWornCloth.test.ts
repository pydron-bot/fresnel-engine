import { it, expect } from 'vitest';
import { Bone, Group, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
  WornClothRig,
  createFabricMaterial,
  createHumanoidClothColliders,
  recommendPanelGrid,
  recommendSkirtGrid,
} from '../src/experimental/cloth';

it('reduces panel and skirt resolution under load without losing the phone mesh', () => {
  expect(recommendPanelGrid('phone')).toEqual({ cols: 6, rows: 5 });
  expect(recommendPanelGrid('phone', 8)).toEqual({ cols: 4, rows: 3 });
  expect(recommendSkirtGrid('phone')).toEqual({ segments: 12, rows: 4 });
  expect(recommendSkirtGrid('phone', 8)).toEqual({ segments: 8, rows: 3 });
  expect(recommendSkirtGrid('close').segments).toBeGreaterThan(recommendSkirtGrid('phone').segments);
});

it('scales capsules to the available bones and keeps the waist anchored in wind', () => {
  const root = new Group();
  const hips = new Bone();
  root.add(hips);
  const colliders = createHumanoidClothColliders({ hips }, 0.8);
  expect(colliders).toHaveLength(2);
  expect(colliders[0].bone).toBe(hips);
  expect(colliders[0].radius).toBeCloseTo(0.115 * 0.8);
  expect(colliders[0].a[0]).toBeCloseTo(-0.075 * 0.8);
  const rig = new WornClothRig(root, colliders);
  const cloth = createFabricMaterial({ style: 'drawn', color: '#805545', closedWrap: true });
  try {
    expect(cloth).toBeInstanceOf(MeshBasicNodeMaterial);
    const skirt = rig.addSkirt(
      {
        ...recommendSkirtGrid('phone'),
        id: 'skirt',
        pinBone: hips,
        length: 0.48,
        offset: [0, 0, 0],
        radiusXTop: 0.21,
        radiusZTop: 0.18,
        radiusXBottom: 0.32,
        radiusZBottom: 0.3,
      },
      cloth,
    )!;
    const position = skirt.geometry.getAttribute('position');
    hips.position.y = 0.9;
    root.updateMatrixWorld(true);
    rig.reset();
    for (let i = 0; i < 30; i++) rig.step(1 / 60, 0.6, 0, 0.2);
    expect(position.getY(0)).toBeCloseTo(0.9);
    expect(position.getY(position.count - 1)).toBeLessThan(0.9);
    expect(position.array.every(Number.isFinite)).toBe(true);
  } finally {
    rig.dispose();
    cloth.dispose();
  }
});

it('creates a physical woven fabric with a colour node', () => {
  const material = createFabricMaterial({ color: '#446488', weave: 'denim' });
  expect(material).toBeInstanceOf(MeshPhysicalNodeMaterial);
  expect(material.colorNode).toBeTruthy();
  material.dispose();
});
