import { describe, it, expect } from 'vitest';
import { Mesh } from 'three/webgpu';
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
    let faces = 0,
      count = 0;
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      count++;
      const g = o.geometry;
      faces += (g.index?.count ?? g.attributes.position.count) / 3;
      g.computeBoundingSphere();
      expect(Number.isFinite(g.boundingSphere.radius)).toBe(true);
      if (detail !== 'Near' && !o.material.transparent) {
        expect(g.attributes.finish.count).toBe(g.attributes.position.count);
        expect(g.attributes.color.count).toBe(g.attributes.position.count);
      }
    });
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
