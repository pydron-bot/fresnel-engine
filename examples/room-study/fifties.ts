import type { FloorPlan } from '../../src/experimental/buildings/rooms';
import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { diner } from '../from-pictures/diner';
import { batch, block, paint, put } from '../from-pictures/forms';

export type DinerPiece = 'booth' | 'stool' | 'counter' | 'register' | 'sign';

export function registerPosition(plan: FloorPlan) {
  const counters = plan.items.filter((a) => a.kind === 'counter' && a.z < plan.rooms[0].bounds.d);
  return counters[1] ?? counters[0];
}

/** Fit the study to Studio's existing footprints. A booth includes two facing
 * benches and a pedestal table. The register belongs on only one counter. */
export function dinerPiece(kind: DinerPiece, phone: boolean) {
  const detail = phone ? 'Phone' : 'Near';
  const result = new T.Group();
  const i = kind === 'booth' ? 0 : kind === 'stool' ? 1 : kind === 'sign' ? 3 : 2;
  const piece = diner(detail, false, i, kind === 'register' ? 'register' : 'room').root;
  result.add(piece);
  if (kind === 'booth') {
    piece.position.z = -0.56;
    const second = piece.clone();
    second.rotation.y = Math.PI;
    second.position.z = 0.56;
    result.add(second);
    const table = new T.Group();
    const metal = paint(0xe4ded4, 0.135, 0.98);
    block(table, metal, [0, 0.737, 0], [1.16, 0.043, 0.69], 0.017);
    block(table, paint(0xffebc9, 0.31), [0, 0.762, 0], [1.145, 0.019, 0.682], 0.009);
    put(
      table,
      new T.LatheGeometry(
        [
          [0.21, 0],
          [0.21, 0.03],
          [0.055, 0.09],
          [0.055, 0.69],
          [0.18, 0.724],
        ].map(([x, y]) => new T.Vector2(x, y)),
        phone ? 10 : 20,
      ),
      metal,
    );
    batch(table);
    result.add(table);
  } else if (i === 2) {
    piece.scale.set(1, 1.08, 0.74 / 0.886);
  } else if (kind === 'sign') {
    piece.scale.setScalar(1.4);
  }
  result.updateMatrixWorld(true);
  return result;
}

// One surface per finish across the room. Color travels in the vertex buffer,
// so repeated red vinyl, enamel, metal and ivory need no per-piece draws.
export function roomSet(phone: boolean) {
  const sources = new Map<DinerPiece, T.Group>();
  const finishes = new Map<string, { mat: T.Material; list: T.BufferGeometry[] }>();
  function place(kind: DinerPiece, x: number, y: number, z: number, yaw: number) {
    let source = sources.get(kind);
    if (!source) sources.set(kind, (source = dinerPiece(kind, phone)));
    const transform = new T.Matrix4().makeRotationY(yaw).setPosition(x, y, -z);
    source.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      const mat = o.material as T.MeshStandardMaterial;
      const luminous = mat.emissive?.getHex() ?? 0;
      const key = mat.transparent
        ? 'halo'
        : luminous
          ? 'lit' + luminous
          : mat.metalness > 0.8
            ? 'metal'
            : mat.roughness > 0.42
              ? 'base'
              : 'vinyl';
      let entry = finishes.get(key);
      if (!entry) {
        const m = mat.clone();
        m.color.setHex(0xffffff);
        m.vertexColors = true;
        finishes.set(key, (entry = { mat: m, list: [] }));
      }
      const g = (o.geometry as T.BufferGeometry).clone().applyMatrix4(o.matrixWorld).applyMatrix4(transform);
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) mat.color.toArray(colors, i);
      g.setAttribute('color', new T.BufferAttribute(colors, 3));
      entry.list.push(g);
    });
  }
  function bake(group: T.Group) {
    for (const { mat, list } of finishes.values()) {
      group.add(new T.Mesh(mergeGeometries(list), mat));
      for (const g of list) g.dispose();
      list.length = 0;
    }
    const used = new Set<T.Material | T.BufferGeometry>();
    for (const source of sources.values())
      source.traverse((o) => {
        if (o instanceof T.Mesh) {
          used.add(o.geometry);
          used.add(o.material);
        }
      });
    for (const resource of used) resource.dispose();
    sources.clear();
  }
  return {
    place,
    bake,
    dispose() {
      for (const { mat } of finishes.values()) mat.dispose();
    },
  };
}
