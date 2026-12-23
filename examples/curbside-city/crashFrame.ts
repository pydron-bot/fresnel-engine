import { paintedBoxes } from './paintedBoxes';
import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The end rails stay behind the undamaged bumper. A deep hit pushes the shell
// through them. Build only on the first buckle and render only the struck end.
export function crashFrame(root: T.Object3D, positions: T.BufferAttribute | T.InterleavedBufferAttribute) {
  let nose = 0,
    tail = 0;
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getX(i)) > 0.65 || positions.getY(i) > 0.82) continue;
    const z = positions.getZ(i);
    nose = Math.max(nose, z);
    tail = Math.min(tail, z);
  }
  const { parts: pieces, box } = paintedBoxes();
  const steel = 0x82929b,
    iron = 0x25303a;
  const front = nose - 0.2,
    rear = tail + 0.2;
  box(0, 0.54, front, 1.08, 0.34, 0.075, iron);
  for (let i = 0; i < 7; i++) box(0, 0.405 + i * 0.045, front + 0.042, 0.98, 0.014, 0.013, steel);
  for (const s of [-1, 1]) box(s * 0.51, 0.54, front + 0.038, 0.045, 0.37, 0.055, 0xa86731);
  const split = pieces.reduce((n, p) => n + p.index!.count, 0);
  box(0, 0.49, rear, 1.29, 0.175, 0.085, iron);
  for (const y of [0.423, 0.551]) box(0, y, rear - 0.046, 1.22, 0.026, 0.023, steel);
  for (const s of [-1, 1]) box(s * 0.39, 0.48, rear + 0.035, 0.13, 0.22, 0.19, 0x546470);
  const geometry = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.46 });
  const mesh = new T.Mesh(geometry, mat);
  mesh.name = 'exposed-frame';
  root.add(mesh);
  let radiator = false,
    beam = false;
  return {
    reveal(direction: number) {
      if (direction > 0) radiator = true;
      if (direction < 0) beam = true;
      const start = radiator ? 0 : split;
      geometry.setDrawRange(start, (beam ? geometry.index!.count : split) - start);
      mesh.visible = radiator || beam;
    },
    repair() {
      radiator = beam = mesh.visible = false;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      mat.dispose();
    },
  };
}
