import { it, expect } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { projectAxis } from '../examples/buildingHandles';

it('measures perspective pulls from all sides, ignoring motion across the arrow', () => {
  const camera = new PerspectiveCamera(44, 390 / 844, 0.1, 500);
  camera.setViewOffset(420, 844, 30, 0, 390, 844);
  for (let i = 0; i < 16; i++) {
    camera.position.set(31 * Math.cos(i * 0.4), 19, 31 * Math.sin(i * 0.4));
    camera.lookAt(0, 4, 0);
    camera.updateMatrixWorld();
    for (const key of ['width', 'depth', 'floors'] as const) {
      const a = new Vector3(-5, 2, -6);
      const axis = projectAxis(camera, a, key, 390, 844);
      const dir =
        key === 'depth' ? new Vector3(0, 0, -1) : key === 'width' ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
      for (const length of [-3, 1, 7]) {
        const delta = a.clone().addScaledVector(dir, length).project(camera).sub(a.clone().project(camera));
        const dx = 195 * delta.x,
          dy = -422 * delta.y;
        expect(axis.metres(dx, dy)).toBeCloseTo(length, 6);
        expect(axis.metres(dx - 23 * Math.sin(axis.angle), dy + 23 * Math.cos(axis.angle))).toBeCloseTo(length, 6);
      }
    }
  }
});
