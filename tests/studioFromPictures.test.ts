import { describe, it, expect } from 'vitest';
import { Mesh, MeshPhysicalNodeMaterial, PointLight, Scene } from 'three/webgpu';
import { sedanLights } from '../examples/from-pictures/sedanLights';
import { sedan } from '../examples/from-pictures/sedan';
import type { Detail } from '../examples/from-pictures/forms';

describe('Night Drive study budgets and hinges', () => {
  it.each<[Detail, number, number]>([
    ['Near', 120000, 44],
    ['Phone', 25000, 14],
    ['Middle', 12000, 14],
    ['Far', 1500, 9],
  ])('%s keeps four hinges and four axles', (detail, max, draws) => {
    const { root, update } = sedan(detail);
    let coats = 0,
      lights = 0,
      glass = 0;
    let faces = 0,
      count = 0;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      count++;
      const g = o.geometry;
      faces += (g.index?.count ?? g.attributes.position.count) / 3;
      g.computeBoundingSphere();
      expect(Number.isFinite(g.boundingSphere.radius)).toBe(true);
      if (o.material.transparent) {
        glass++;
        expect(o.material).toBeInstanceOf(MeshPhysicalNodeMaterial);
        expect(o.material.forceSinglePass).toBe(true);
        expect(o.material.clearcoat).toBe(1);
        expect(o.material.opacity).toBeGreaterThan(0.3);
        expect(o.material.opacity).toBeLessThan(0.7);
      } else {
        expect(o.material).toBeInstanceOf(MeshPhysicalNodeMaterial);
        const surface = g.attributes.surface;
        expect(surface.count).toBe(g.attributes.position.count);
        for (let i = 0; i < surface.count; i++) {
          if (surface.getX(i) > 0) coats++;
          if (surface.getY(i) > 0) lights++;
        }
        expect(g.attributes.finish.count).toBe(g.attributes.position.count);
        expect(g.attributes.color.count).toBe(g.attributes.position.count);
      }
    });
    expect(coats).toBeGreaterThan(0);
    expect(lights).toBeGreaterThan(0);
    expect(glass).toBe(detail === 'Far' ? 0 : 5);
    expect(faces).toBeLessThanOrEqual(max);
    expect(count).toBeLessThanOrEqual(draws);
    const hinges = root.children.filter((c) => c.name && !c.name.endsWith('wheel'));
    const wheels = root.children.filter((c) => c.name.endsWith('wheel'));
    expect(hinges).toHaveLength(4);
    expect(wheels).toHaveLength(4);
    update(0.5, true);
    for (const d of hinges) expect(Math.abs(d.rotation.y)).toBeGreaterThan(0.5);
    for (const w of wheels) expect(w.rotation.x).toBeCloseTo(1);
    update(0, false);
    for (const d of hinges) expect(d.rotation.y).toBe(0);
  });
});

it('uses lot coordinates once and leaves the rest of Night Drive untouched', () => {
  const scene = new Scene(),
    { root } = sedan('Phone');
  const drive = sedanLights(scene, root);
  const material = (root.children.find((o) => o instanceof Mesh) as Mesh).material as MeshPhysicalNodeMaterial;
  const lamps = material.lightsNode!.getLights() as PointLight[];
  expect(lamps).toHaveLength(2);
  expect(scene.children).toHaveLength(0);
  const canopy = {
    kind: 'canopy' as const,
    position: [2, 5, 8] as const,
    color: [1, 0.8, 0.6] as const,
    range: 13,
    candela: 3400,
  };
  const count = drive([1002, 3, -394], 0.1, [], {
    origin: [1000, 3, -400],
    lights: [{ ...canopy, position: [145, 5, 2] }, { ...canopy, kind: 'sign' }, canopy],
  });
  expect(count).toBe(1);
  expect(lamps[0].position.toArray()).toEqual([0, 5, 2]);
  expect(lamps[0].intensity).toBe(340);
  expect(lamps[1].intensity).toBe(0);
  drive([0, 0, 0], 0.2, [{ x: 1, y: 2, z: 3, cd: 200, r: 1, g: 0.43, b: 0.1 }]);
  expect(lamps[0].position.toArray()).toEqual([1, 2, 3]);
  expect(lamps[0].intensity).toBe(40);
  drive([0, 0, 0], 1, []);
  expect(lamps.every((l) => l.intensity === 0)).toBe(true);
});
