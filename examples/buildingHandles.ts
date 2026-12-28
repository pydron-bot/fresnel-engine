import { Vector3, type Camera } from 'three/webgpu';
import { countFor } from '../src/experimental/buildings/metric';
import type { Design } from '../src/experimental/buildings/parcel';
import type { CottageRecipe } from '../src/experimental/buildings/layout';

export type Form = Design | (CottageRecipe & { kind?: 'cottage' });
export type Axis = 'width' | 'depth' | 'floors';
export function axisKey(k: string): k is Axis {
  return k === 'width' || k === 'depth' || k === 'floors';
}
export const storey = (r: Form) => ('storey' in r ? r.storey : r.floorHeight);
export function measurements(r: Form) {
  const label = r.kind === 'garage' ? 'columns' : r.kind === 'factory' ? 'teeth' : 'across';
  const split = (r.kind === 'shop' || r.kind === 'keys') && r.footprint !== 'straight';
  const side = split ? countFor(r, r.depth * 0.435) + countFor(r, r.depth * 0.565) : countFor(r, r.depth);
  const counts = r.bays + ' ' + label + ' · ' + side + ' side';
  return (
    r.width +
    ' × ' +
    r.depth +
    ' m · ' +
    counts +
    (r.kind === 'factory' ? '' : ' · ' + r.floors + (r.floors === 1 ? ' floor' : ' floors'))
  );
}

// Along one line the perspective divide changes linearly. Invert it at the
// original grab point, keeping the mapping fixed until pointer release.
export function projectAxis(camera: Camera, at: Vector3, key: Axis, w: number, h: number) {
  const dir =
    key === 'width' ? new Vector3(1, 0, 0) : key === 'depth' ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0);
  const c = at.clone().applyMatrix4(camera.matrixWorldInverse);
  const d = dir.transformDirection(camera.matrixWorldInverse);
  const m = camera.projectionMatrix.elements;
  const z = Math.max(0.001, m[11] * c.z + m[15]),
    k = (m[11] * d.z) / z;
  let x = (w * 0.5 * m[0] * (d.x - k * c.x)) / z,
    y = (-h * 0.5 * m[5] * (d.y - k * c.y)) / z;
  // Exactly end on, the axis projects to a point. Use a screen-plane ruler.
  if (Math.hypot(x, y) < 0.01) {
    x = key === 'width' ? (w * 0.5 * m[0]) / z : 0;
    y = x ? 0 : (-h * 0.5 * m[5]) / z;
  }
  return {
    angle: Math.atan2(y, x),
    metres(dx: number, dy: number) {
      const t = (x * dx + y * dy) / (x * x + y * y);
      return t / Math.max(0.05, 1 - k * t);
    },
  };
}
export function orient(button: HTMLButtonElement, projection: ReturnType<typeof projectAxis>) {
  if (!button.firstElementChild)
    button.innerHTML =
      '<svg aria-hidden="true" width="28" height="28" viewBox="0 0 32 32" style="display:block;margin:auto;pointer-events:none"><path stroke="currentColor" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M3 16h26M8 11l-5 5 5 5M21 8l8 8-8 8"/></svg>';
  (button.firstElementChild as SVGElement).style.transform = 'rotate(' + projection.angle + 'rad)';
}
