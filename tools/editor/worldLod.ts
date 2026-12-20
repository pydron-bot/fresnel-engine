import { BufferAttribute, BufferGeometry, Mesh, Sphere, type Object3D, type Vector3 } from 'three/webgpu';
import type { Simplify } from './worldPrepareAsset';

interface Pair {
  full: BufferGeometry;
  far?: BufferGeometry;
  refs: number;
}
export interface DetailBinding {
  mesh: Mesh;
  pair: Pair;
}

/** Hysteresis limits changes around the handover. Big meshes retain full detail farther away. */
export function farEnough(distance: number, radius: number, reduced: boolean) {
  return distance > Math.max(18, radius * 14) * (reduced ? 0.9 : 1.1);
}

/** Share one reduced index buffer across copies of each static mesh, including Edit and
 * Play. Meshopt keeps the original vertex attributes, material and UV seams. */
export class WorldLod {
  private readonly pairs = new Map<BufferGeometry, Pair>();
  private readonly bounds = new Sphere();
  constructor(
    private simplify: (input: Simplify) => Promise<Uint32Array>,
    private invalidate: () => void,
  ) {}

  bind(root: Object3D, bindings: DetailBinding[]) {
    root.traverse((obj) => {
      if (!(obj instanceof Mesh) || 'isSkinnedMesh' in obj || 'isInstancedMesh' in obj) return;
      const g = obj.geometry as BufferGeometry;
      const pos = g.attributes.position;
      const idx = g.index;
      if (
        !idx ||
        idx.count < 384 ||
        idx.count % 3 ||
        pos?.itemSize !== 3 ||
        !(pos instanceof BufferAttribute) ||
        !(pos.array instanceof Float32Array) ||
        g.groups.length ||
        g.drawRange.start ||
        g.drawRange.count !== Infinity ||
        Object.keys(g.morphAttributes).length
      )
        return;
      let pair = this.pairs.get(g);
      if (!pair) {
        if (!g.boundingSphere) g.computeBoundingSphere();
        pair = { full: g, refs: 0 };
        this.pairs.set(g, pair);
        void this.build(pair, pos.array, idx);
      }
      pair.refs++;
      bindings.push({ mesh: obj, pair });
    });
  }
  private async build(pair: Pair, positions: Float32Array, index: BufferAttribute) {
    try {
      const indices = await this.simplify({ positions: positions.slice(), indices: new Uint32Array(index.array) });
      if (!indices.length || !pair.refs) return;
      const far = new BufferGeometry();
      far.attributes = { ...pair.full.attributes };
      far.boundingBox = pair.full.boundingBox?.clone() ?? null;
      far.boundingSphere = pair.full.boundingSphere!.clone();
      far.setIndex(new BufferAttribute(indices, 1));
      pair.far = far;
      this.invalidate();
    } catch {
      // Simplification is optional. Worker or WASM failures keep full resolution.
    }
  }
  update(bindings: DetailBinding[], eye: Vector3) {
    let saved = 0;
    for (const { mesh, pair } of bindings) {
      if (!pair.far) continue;
      mesh.updateWorldMatrix(true, false);
      const sphere = this.bounds.copy(pair.full.boundingSphere!).applyMatrix4(mesh.matrixWorld);
      const far = farEnough(eye.distanceTo(sphere.center), sphere.radius, mesh.geometry === pair.far);
      mesh.geometry = far ? pair.far : pair.full;
      if (far) saved += (pair.full.index!.count - pair.far.index!.count) / 3;
    }
    return saved;
  }
  release(bindings: DetailBinding[]) {
    for (const { mesh, pair } of bindings) {
      mesh.geometry = pair.full;
      if (--pair.refs === 0)
        queueMicrotask(() => {
          if (pair.refs || this.pairs.get(pair.full) !== pair) return;
          pair.far?.dispose();
          this.pairs.delete(pair.full);
        });
    }
    bindings.length = 0;
  }
}
