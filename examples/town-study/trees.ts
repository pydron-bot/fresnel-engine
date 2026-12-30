import * as T from 'three/webgpu';
import { SeededRandom } from '../../src/core/random';
import type { townBlocks } from '../../src/experimental/townBlocks';

/** Field margins, clumps of woodland and yard trees, in two instanced draws. */
export function trees(plan: ReturnType<typeof townBlocks>, height: (x: number, z: number) => number) {
  const rng = new SeededRandom(plan.seed + 940);
  const sites: { x: number; y: number; z: number; size: number }[] = [];
  function plant(x: number, z: number, size: number) {
    if (plan.lots.some((l) => Math.abs(l.x - x) < l.halfX + 1 && Math.abs(l.z - z) < l.halfZ + 1)) return;
    if (
      plan.streets.some(
        (s) =>
          x >= Math.min(s.a.x, s.b.x) - 8 &&
          x <= Math.max(s.a.x, s.b.x) + 8 &&
          z >= Math.min(s.a.z, s.b.z) - 8 &&
          z <= Math.max(s.a.z, s.b.z) + 8,
      )
    )
      return;
    sites.push({ x, z: -z, y: height(x, z), size });
  }
  for (let i = 0; i < 240; i++) plant(rng.range(-144, 144), rng.range(64, 472), rng.range(0.65, 1.22));
  for (let i = 0; i < 74; i++) {
    const x = rng.range(-245, 245),
      z = rng.range(84, 535);
    if (Math.abs(x) < 145 && z < 468) continue;
    for (let j = 0; j < 28; j++) plant(x + rng.range(-22, 22), z + rng.range(-18, 18), rng.range(0.8, 1.75));
  }
  const trunks = new T.InstancedMesh(
    new T.CylinderGeometry(0.14, 0.28, 5, 6),
    new T.MeshLambertMaterial({ color: 0x725941 }),
    sites.length,
  );
  const leaves = new T.InstancedMesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshLambertMaterial({ flatShading: true }),
    sites.length * 3,
  );
  const dummy = new T.Object3D(),
    ink = new T.Color();
  for (const [i, { x, y, z, size }] of sites.entries()) {
    dummy.position.set(x, y + 1.7 * size, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(size);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    const c = [0x799041, 0x587c47, 0x708942, 0x518068, 0x99a345][rng.int(5)];
    for (let j = 0; j < 3; j++) {
      dummy.position.set(x + size * (j - 1) * 1.3, y + size * (j === 1 ? 6.3 : 4.7), z + rng.range(-0.9, 0.9));
      dummy.rotation.set(0, rng.range(0, 6), rng.range(-0.5, 0.5));
      dummy.scale.set(2.15, rng.range(2.2, 3.4), 2.2).multiplyScalar(size);
      dummy.updateMatrix();
      leaves.setMatrixAt(i * 3 + j, dummy.matrix);
      leaves.setColorAt(i * 3 + j, ink.setHex(c).multiplyScalar(j === 1 ? 1.1 : 0.86));
    }
  }
  trunks.castShadow = leaves.castShadow = true;
  return new T.Group().add(trunks, leaves);
}
