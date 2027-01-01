import type { GeneratedVehicle } from './types';

/** Allocate once per moving vehicle. Mesh indices, colours and the original rest pose stay shared.
 * Travel is signed metres along local +Z. Positive steering turns the nose towards +X.
 */
export function wheelPose(vehicle: GeneratedVehicle) {
  const { combined: rest, wheelRanges, metadata } = vehicle;
  if (!wheelRanges?.length) throw new Error('Vehicle has no wheel ranges');
  const positions = rest.positions.slice();
  const normals = rest.normals.slice();
  return {
    positions,
    normals,
    set(travel: number, steering: number) {
      for (const range of wheelRanges) {
        const axle = metadata.axles[range.axle];
        const turn = axle.steerable ? steering : 0;
        const roll = range.spin ? travel / axle.radius : 0;
        const c = Math.cos(roll),
          s = Math.sin(roll),
          u = Math.cos(turn),
          v = Math.sin(turn);
        for (let i = range.first * 3; i < range.end * 3; i += 3) {
          const hub = rest.positions[i] < 0 ? -axle.halfTrack : axle.halfTrack;
          const x = rest.positions[i] - hub,
            y = rest.positions[i + 1] - axle.radius,
            z = rest.positions[i + 2] - axle.z;
          const forward = y * s + z * c;
          positions[i] = hub + u * x + v * forward;
          positions[i + 1] = axle.radius + y * c - z * s;
          positions[i + 2] = axle.z + u * forward - v * x;
          const nx = rest.normals[i],
            ny = rest.normals[i + 1],
            nz = rest.normals[i + 2];
          const nf = ny * s + nz * c;
          normals[i] = u * nx + v * nf;
          normals[i + 1] = ny * c - nz * s;
          normals[i + 2] = u * nf - v * nx;
        }
      }
    },
  };
}
