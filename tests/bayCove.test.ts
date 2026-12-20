import { it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { cove, shelf } from '../examples/bay/cove';
it.each([true, false])('anchors sand below the waves and bounds vegetation (phone %s)', (phone) => {
  const scene = new T.Scene(),
    garden = cove(scene, phone);
  expect(shelf(0, 0)).toBeGreaterThan(0);
  expect(shelf(6, 0)).toBeLessThan(-0.8);
  let triangles = 0,
    draws = 0,
    released = 0;
  scene.traverse((o) => {
    if (o instanceof T.Mesh) {
      draws++;
      const g = o.geometry;
      expect(g.getAttribute('position').array.every(Number.isFinite)).toBe(true);
      triangles += (g.index?.count ?? g.getAttribute('position').count) / 3;
      g.addEventListener('dispose', () => released++);
    }
  });
  expect(draws).toBe(3);
  expect(triangles).toBeLessThan(phone ? 16000 : 31000);
  garden.update(3, 0.5);
  garden.dispose();
  expect(released).toBe(3);
  expect(scene.children).toHaveLength(0);
});
