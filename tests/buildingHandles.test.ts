import { it, expect } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { dragHandle, projectAxis } from '../examples/buildingHandles';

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

it('uses a predictable depth ruler when looking along a wall, even a little off axis', () => {
  const camera = new PerspectiveCamera(90, 1, 0.1, 500);
  camera.position.z = 20;
  camera.updateMatrixWorld();
  for (const x of [0, -0.2, 0.2]) {
    const axis = projectAxis(camera, new Vector3(x, 0, 0), 'depth', 400, 400);
    expect(axis.metres(1, -10)).toBeCloseTo(1);
    expect(axis.metres(-1, 10)).toBeCloseTo(-1);
  }
});

it('samples a fast release exactly once and ignores other fingers and cancellation coordinates', () => {
  const button = { setPointerCapture(_pointerId: number) {} } as HTMLButtonElement;
  const event = (type: string, clientX: number, pointerId = 1) =>
    ({ type, clientX, clientY: 0, pointerId }) as PointerEvent;
  const samples: number[] = [];
  const begin = () =>
    dragHandle(
      button,
      event('pointerdown', 0),
      (p) => samples.push(p.clientX),
      () => samples.push(-1),
    );
  begin();
  button.onpointerup!(event('pointerup', 70, 2));
  button.onpointerup!(event('pointerup', 24));
  expect(button.onlostpointercapture).toBeNull();
  begin();
  button.onpointermove!(event('pointermove', 6));
  button.onpointerup!(event('pointerup', 6));
  begin();
  button.onpointercancel!(event('pointercancel', 39));
  expect(samples).toEqual([24, -1, 6, -1, -1]);
});
