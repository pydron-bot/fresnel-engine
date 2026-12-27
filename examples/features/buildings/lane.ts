import { sample } from '../../../src/experimental/buildings/layout';

// A winding lane around the common, just for the example. The two sides
// drift in and out of step and face the local normal of the bend.
const radius = (a: number) => 76 + 5 * Math.sin(a * 3) + 3 * Math.cos(a * 2);
export const vergeDistance = (x: number, z: number) => Math.abs(Math.hypot(x, z) - radius(Math.atan2(x, z)));

export function lot(i: number) {
  const outside = i % 2 === 0;
  const a = Math.PI + ((Math.floor(i / 2) + (outside ? 0 : 0.42) + 0.09 * (sample(345, i) - 0.5)) * Math.PI) / 10;
  const r = radius(a) + (outside ? 1 : -1) * (10.8 + sample(831, i) * 2.9);
  const slope = (15 * Math.cos(3 * a) - 6 * Math.sin(2 * a)) / radius(a);
  const turn = a - Math.atan(slope) + (outside ? Math.PI : 0) + 0.18 * (sample(581, i) - 0.5);
  return { x: Math.sin(a) * r, z: Math.cos(a) * r, turn };
}

export function plot(site: { x: number; z: number; turn?: number }) {
  const c = Math.cos(site.turn ?? 0),
    s = Math.sin(site.turn ?? 0);
  return {
    here: (u: number, w: number) => ({ x: site.x + c * u + s * w, z: site.z + c * w - s * u }),
    local: (dx: number, dz: number) => ({ a: dx * c - dz * s, b: dz * c + dx * s }),
  };
}
