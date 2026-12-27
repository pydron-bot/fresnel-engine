import type { RoadStation } from '../../src/experimental/worldRoads';
import { roadGround } from '../../src/experimental/worldRoads';
import type { TownHouse } from '../../src/experimental/town';
import type { RoadProject } from './roadProject';
import { Batch } from './roadMesh';

// The same local frame as the front door. Fit the strip in the available
// setback and stop at an intersecting road, a new neighbour or water.
export function garden(b: Batch, p: RoadStation, h: TownHouse, project: RoadProject) {
  const point = (side: number, d: number) => ({
    x: p.x + p.dx * d - p.dz * side,
    z: p.z + p.dz * d + p.dx * side,
  });
  const front = h.depth / 2,
    half = h.width / 2;
  const hard =
    h.kind === 'shop' ||
    h.kind === 'brick' ||
    h.kind === 'warehouse' ||
    h.kind === 'factory' ||
    h.kind === 'garage';
  function clear(length: number) {
    for (const u of [-half, 0, half]) {
      const q = point(u, front + length);
      if (Math.max(Math.abs(q.x), Math.abs(q.z)) > 59.9) return false;
      const y = roadGround(project.plan.tiles, q.x, q.z);
      if (Math.abs(y - p.y) > 0.55 || y <= (project.town.water ?? -12)) return false;
      if (
        project.layout.roads.some((r) =>
          r.line.some(
            (t) => (q.x - t.x) ** 2 + (q.z - t.z) ** 2 < (r.style.width * 0.5 + r.style.sidewalk - 0.1) ** 2,
          ),
        )
      )
        return false;
      if (
        project.plan.houses.some(
          (o) =>
            o.id !== h.id &&
            Math.abs((q.x - o.x) * Math.cos(o.turn) - (q.z - o.z) * Math.sin(o.turn)) < o.width / 2 + 0.05 &&
            Math.abs((q.z - o.z) * Math.cos(o.turn) + (q.x - o.x) * Math.sin(o.turn)) < o.depth / 2 + 0.05,
        )
      )
        return false;
    }
    return true;
  }
  let depth = 0.25;
  for (let d = 0.5; d <= 5.75 && clear(d); d += 0.25) depth = d;
  if (depth < 0.75) return;
  const mid = front + depth / 2;
  const drive = depth >= 4.5 && half >= 3.7 && !hard;
  const lawn = [0x60944b, 0x77a454, 0x81a65e][h.seed % 3];
  b.box(p, 0, -0.65, h.width, depth, 0.68, hard ? 0xb9b09e : lawn, mid);
  b.box(p, 0, 0.03, 1.25, depth, 0.04, hard ? 0xd8cbb2 : 0xc8b493, mid);
  const n = Math.ceil(depth / 0.63);
  for (let i = 1; i < n; i++) b.box(p, 0, 0.07, 1.22, 0.032, 0.005, 0x948873, front + (i * depth) / n);
  if (hard) {
    if (h.kind === 'shop') {
      for (let i = 0; i < 10; i++)
        b.box(
          p,
          (i - 4.5) * 0.47,
          2.55,
          0.47,
          1.18,
          i % 2 ? 0.14 : 0.15,
          i % 2 ? (h.seed % 2 ? 0x197976 : 0xb74a39) : 0xffeccb,
          front + 0.58,
        );
      b.box(p, half - 0.2, 3.3, 0.1, 1.65, 0.08, 0x273249, front + 0.75);
      b.box(p, half - 0.2, 2.6, 0.18, 0.96, 0.62, 0x165361, front + 0.94);
      b.box(p, half - 0.2, 2.85, 0.2, 0.71, 0.11, 0xffb54e, front + 0.94);
    }
    return;
  }
  for (const side of [-1, 1]) {
    const x = side * (half - 0.14);
    const hedge = h.seed % 3 !== 0;
    b.box(p, x, 0.03, 0.25, depth, hedge ? 0.69 : 0.43, hedge ? 0x316847 : 0xb59572, mid);
    b.box(p, x, hedge ? 0.72 : 0.46, 0.31, depth, 0.09, hedge ? 0x50844c : 0xdecfa8, mid);
    if (drive && side === 1) continue;
    b.box(p, side * (half * 0.5 + 0.52), 0.03, half - 1.05, 0.29, 0.43, 0x417444, front + depth - 0.2);
    const bed = side * (half - 0.85);
    b.box(p, bed, 0.03, 0.62, depth - 0.36, 0.04, 0x895c41, mid);
    for (let i = 0; i < 6; i++) {
      const v = front + 0.14 + ((i + 0.5) * (depth - 0.55)) / 6;
      b.box(p, bed + Math.sin(i * 3) * 0.16, 0.07, 0.14, 0.14, 0.23, 0x4c823f, v);
      b.box(
        p,
        bed + Math.sin(i * 3) * 0.16,
        0.29,
        0.19,
        0.18,
        0.11,
        [0xff9a35, 0xffede4, 0xc64751][(i + h.seed) % 3],
        v,
      );
    }
  }
  if (drive) {
    b.box(p, 2.18, 0.03, 2.4, depth, 0.045, 0x9a8e79, mid);
    for (const u of [1.5, 2.86]) b.box(p, u, 0.075, 0.35, depth, 0.012, 0x7a725f, mid);
    if (h.seed % 3 !== 1) {
      const paint = [0xcc6843, 0x5b93aa, 0xddbc88, 0x44566b][h.seed % 4];
      b.box(p, 2.18, 0.24, 1.72, 3.65, 0.58, paint, mid);
      b.box(p, 2.18, 0.82, 1.48, 2, 0.51, 0x203749, mid - 0.12);
      b.box(p, 2.18, 1.33, 1.5, 1.94, 0.08, paint, mid - 0.12);
      for (const u of [1.42, 2.94])
        for (const v of [-1.17, 1.17]) b.box(p, u, 0.09, 0.29, 0.56, 0.51, 0x222835, mid + v);
      for (const u of [1.61, 2.75]) b.box(p, u, 0.55, 0.39, 0.08, 0.16, 0xfce8b9, mid + 1.83);
    }
  }
}
