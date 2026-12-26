/** The modelled kits of the towns (`park.glb`, `resort.glb`): models put down where they stand, many in one mesh. */
import * as THREE from 'three/webgpu';
import type { Steps } from '../../src/index';
import type { ParkPiece } from './parkLayout';

/** A model as the kits use it: its corners where they stand in the file's own axes, its normals, and colours of 0 to 255. */
export interface KitModel { place: Float64Array; facing: ArrayLike<number>; paint: Uint8Array; index: ArrayLike<number>; half: boolean }

/** The models of a kit's file, by name. Theirs is all it keeps: the file's geometries and materials are let go of. */
export function* kitModels(scene: THREE.Object3D): Steps<Map<string, KitModel>> {
  const models = new Map<string, KitModel>(), meshes: THREE.Mesh[] = [];
  scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const g = mesh.geometry;
    g.computeVertexNormals();
    const { position, normal, color } = g.attributes, count = position.count, place = new Float64Array(count * 3), facing = new Float64Array(count * 3), paint = new Uint8Array(count * 4);
    for (let k = 0; k < count; k++) {
      v.fromBufferAttribute(position, k).applyMatrix4(mesh.matrixWorld);
      place[k * 3] = v.x; place[k * 3 + 1] = v.y; place[k * 3 + 2] = v.z;
      v.fromBufferAttribute(normal, k);
      facing[k * 3] = v.x; facing[k * 3 + 1] = v.y; facing[k * 3 + 2] = v.z;
      for (let j = 0; j < 4; j++) paint[k * 4 + j] = Math.round(color.getComponent(k, j) * 255);
    }
    models.set(mesh.name, { place, facing, paint, index: g.index!.array, half: !!mesh.userData.half });
    g.dispose();
    for (const m of [mesh.material].flat() as THREE.Material[]) m.dispose();
    yield 'the kit: its models';
  }
  return models;
}

/** What else a corner knows, written at `at`: of piece `own`, a corner that stands at (x, z). */
export interface KitExtra { name: string; size: number; write(out: Float32Array, at: number, p: ParkPiece, own: number, x: number, z: number): void }

/** Corners put down between two rests. */
const AT_ONCE = 6000;

/** Models put down where they stand, in one mesh. A model that comes as its half is put down twice, the second turned about. */
export function* joinKit(put: readonly ParkPiece[], models: ReadonlyMap<string, KitModel>, extra?: KitExtra): Steps<THREE.BufferGeometry> {
  const pieces = put.flatMap((p) => (models.get(p.model)!.half ? [p, { ...p, rot: p.rot + Math.PI }] : [p]));
  let corners = 0, turns = 0;
  for (const p of pieces) { const m = models.get(p.model)!; corners += m.place.length / 3; turns += m.index.length; }
  const place = new Float32Array(corners * 3), facing = new Int8Array(corners * 4), paint = new Uint8Array(corners * 4), more = extra && new Float32Array(corners * extra.size), index = corners > 65535 ? new Uint32Array(turns) : new Uint16Array(turns);
  let c = 0, i = 0, rested = 0;
  for (const [own, p] of pieces.entries()) {
    const m = models.get(p.model)!, count = m.place.length / 3, cs = Math.cos(p.rot), sn = Math.sin(p.rot), up = p.y ?? 0;
    if (c - rested > AT_ONCE) { yield 'the kit: its pieces'; rested = c; }
    for (let k = 0; k < m.index.length; k++) index[i++] = c + m.index[k];
    paint.set(m.paint, c * 4);
    for (let k = 0; k < count; k++, c++) {
      const vx = m.place[k * 3], vz = m.place[k * 3 + 2], nx = m.facing[k * 3], nz = m.facing[k * 3 + 2], x = p.x + vx * cs + vz * sn, z = p.z - vx * sn + vz * cs;
      place[c * 3] = x; place[c * 3 + 1] = m.place[k * 3 + 1] + up; place[c * 3 + 2] = z;
      facing[c * 4] = (nx * cs + nz * sn) * 127; facing[c * 4 + 1] = m.facing[k * 3 + 1] * 127; facing[c * 4 + 2] = (-nx * sn + nz * cs) * 127;
      extra?.write(more!, c * extra.size, p, own, x, z);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(place, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(facing, 4, true));
  out.setAttribute('color', new THREE.BufferAttribute(paint, 4, true));
  if (extra) out.setAttribute(extra.name, new THREE.BufferAttribute(more!, extra.size));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  yield 'the kit: its pieces';
  return out;
}
