import * as T from 'three/webgpu';
import type { townBlocks } from '../../src/experimental/townBlocks';
import { datum } from './landscape';

/** Position street furniture in the same frames as the roads and building entrances. */
export function furnish(plan: ReturnType<typeof townBlocks>) {
  const pieces: { matrix: T.Matrix4; ink: number }[] = [];
  const metal = 0x34464a,
    cream = 0xfff0c3;
  function frame(x: number, y: number, z: number, turn: number) {
    const base = new T.Matrix4().makeRotationY(turn).setPosition(x, y - datum, -z);
    return (ink: number, u: number, h: number, v: number, w: number, b: number, d: number) => {
      const matrix = base.clone().multiply(new T.Matrix4().makeScale(w, b, d).setPosition(u, h, v));
      pieces.push({ ink, matrix });
    };
  }
  for (const [i, { a, b }] of plan.spine.entries()) {
    for (const side of [-1, 1])
      for (const t of i === 0 ? [0.12, 0.88] : [0.12, 0.54, 0.88]) {
        const p = frame(4.52 * side, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, (-side * Math.PI) / 2);
        p(metal, 0, 2.64, 0, 0.106, 5.76, 0.106);
        p(metal, 0, 0.28, 0, 0.23, 0.86, 0.23);
        p(metal, 0, 5.46, 0.66, 0.13, 0.12, 1.58);
        p(metal, 0, 5.42, 1.5, 0.46, 0.16, 0.84);
        p(cream, 0, 5.31, 1.5, 0.4, 0.08, 0.74);
        if (i < 3 && t !== 0.54) {
          p(metal, 0, 4.72, -0.46, 0.08, 0.08, 0.96);
          p(i === 0 ? 0xb75b31 : 0x276057, 0, 3.91, -0.5, 0.06, 1.6, 0.7);
          p(cream, 0, 3.25, -0.5, 0.065, 0.09, 0.69);
        }
      }
  }
  for (const l of plan.lots) {
    const p = frame(l.x, l.y, l.z, l.turn);
    const w = l.street.main ? l.halfZ : l.halfX,
      d = l.street.main ? l.halfX : l.halfZ;
    const reach = Math.hypot(l.x - l.access.x, l.z - l.access.z);
    if (l.recipe.kind === 'shop') {
      for (const side of [-1, 1]) {
        p(0x884d34, side * 5, 0.28, 5.55, 1.48, 0.64, 0.72);
        p(0x487438, side * 5, 0.82, 5.55, 1.36, 0.52, 0.65);
      }
    }
    if (l.recipe.kind !== 'keys' && l.recipe.kind !== 'cabin') continue;
    const face = Math.min(reach - 6.3, d - 1);
    p(metal, -3, 0.58, face, 0.105, 1.37, 0.105);
    p(0x374655, -3, 1.23, face, 0.38, 0.31, 0.5);
    p(0xc24c31, -2.79, 1.38, face, 0.046, 0.29, 0.08);
    const fence = l.recipe.seed % 3 === 0 ? 0xf1dfb8 : 0x986d4d;
    for (let k = 0; k <= 8; k++) p(fence, (k / 4 - 1) * (w - 0.25), 0.5, -d + 0.35, 0.13, 1.35, 0.13);
    for (const h of [0.38, 0.9]) p(fence, 0, h, -d + 0.35, 2 * w - 0.5, 0.16, 0.09);
    for (const side of [-1, 1]) {
      p(0x456836, side * 3.6, 0.42, l.recipe.depth / 2 + 0.6, 2.6, 0.97, 1.08);
      p(0x567d42, side * 3.6, 0.94, l.recipe.depth / 2 + 0.6, 2.45, 0.22, 0.97);
    }
  }
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), pieces.length);
  const c = new T.Color();
  pieces.forEach(({ matrix, ink }, i) => {
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, c.setHex(ink));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
