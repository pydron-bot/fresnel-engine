import { describe, expect, it } from 'vitest';
import { MeshStandardNodeMaterial, Scene, Vector3 } from 'three/webgpu';
import { fx, wetGround } from '../src/webgpu';
import { buildHarbour } from '../examples/bay/harbour';
import { district } from '../examples/bay/district';

describe('rain film', () => {
  it.each([0, 1, 2] as const)('stacks and removes a %i octave film', (ripples) => {
    const material = new MeshStandardNodeMaterial();
    const ground = wetGround({ ripples, lamps: [new Vector3(1, 4, 0)] });
    const stack = fx(material);
    stack.add(ground.feature);
    const original = material.normalNode;
    expect(original).toBeTruthy();
    const revision = material.version;
    ground.update(23, 1, 0.2);
    ground.update(24, 0, 1);
    expect(material.version).toBe(revision);
    expect(material.normalNode).toBe(original);
    stack.remove(ground.feature.id);
    expect(material.normalNode).toBeNull();
    material.dispose();
  });
  it('limits shader size', () => {
    expect(() => wetGround({ lamps: Array(5).fill(new Vector3()) })).toThrow(RangeError);
  });
  it('switches in place and reuses all phone materials', async () => {
    const scene = new Scene();
    const harbour = await buildHarbour(scene, district(), undefined, true);
    const surfaces = () => scene.children.filter((o) => 'material' in o).map((o) => o.material);
    const base = surfaces();
    harbour.setDetail(true);
    const wet = surfaces();
    expect(wet.filter((m, i) => m !== base[i]).length).toBeGreaterThanOrEqual(4);
    harbour.setDetail(false);
    expect(surfaces().every((m, i) => m === base[i])).toBe(true);
    harbour.setDetail(true);
    expect(surfaces().every((m, i) => m === wet[i])).toBe(true);
    harbour.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
