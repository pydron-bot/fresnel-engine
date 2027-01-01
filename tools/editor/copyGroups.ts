import * as T from 'three/webgpu';
import type { SceneNode } from '../../src/experimental/scene';
import { surfaceKey } from '../../src/experimental/materials';
import { createStudioMaterial, disposeSurfaceMaterial } from './materials';
import { createObject, propParts } from './parts';
import type { ModelCatalog } from './models';
import { copyColor, propFinish, paintInstances, type CopyPart, tintObject } from './copyColor';

type Part = CopyPart & { source: T.Mesh; geometry: T.BufferGeometry };

/** Only change presentation. Keep original roots for picking, colliders, placement
 * and per-copy LOD. A hidden parent leaves each child's own visibility intact. */
export class CopyGroups {
  private readonly proxies = new T.Group();
  private readonly batches = new Map<string, { parts: Part[]; meshes: T.InstancedMesh[] }>();
  private readonly materials = new Map<string, ReturnType<typeof createStudioMaterial>>();
  private readonly parents: Set<string | null>;
  private readonly counts = new Map<string, number>();
  private readonly parts = new Map<T.Object3D, { source: T.Mesh; color: T.Color }[]>();
  private readonly ids = new Set<string>();
  constructor(
    private owner: T.Object3D,
    private catalog: ModelCatalog,
    nodes: SceneNode[],
    private editing: ReadonlySet<string> = new Set(),
  ) {
    this.parents = new Set(nodes.map((n) => n.parent));
    for (const n of nodes) if (n.model) this.counts.set(n.model, (this.counts.get(n.model) ?? 0) + 1);
    this.proxies.visible = false;
    this.proxies.userData.noPrewarm = true;
    this.proxies.name = 'Objects (picking)';
  }
  private eligible(n: SceneNode) {
    return (
      n.parent === null &&
      !this.parents.has(n.id) &&
      !n.falling &&
      // A pickup must disappear independently even when several use one model.
      !('pickup' in n) &&
      !this.editing.has(n.id) &&
      !n.surface.coats?.length &&
      !n.surface.shader
    );
  }
  make(n: SceneNode, missing?: (id: string) => 'loading' | 'failed') {
    if (!this.eligible(n)) return createObject(n, this.catalog, missing);
    const list: { source: T.Mesh; color: T.Color }[] = [];
    let root: T.Object3D;
    if (n.prop) {
      root = new T.Group();
      root.userData.prop = true;
      root.userData.sharedFinish = true;
      for (const part of propParts(n)) {
        const { surface, color } = propFinish(n, part.surface);
        const key = surfaceKey(surface);
        let mat = this.materials.get(key);
        if (!mat) this.materials.set(key, (mat = createStudioMaterial(surface)));
        const source = new T.Mesh(part.geometry, mat);
        source.applyMatrix4(part.local);
        root.add(source);
        list.push({ source, color });
      }
    } else if (
      n.model &&
      this.catalog.has(n.model) &&
      (this.counts.get(n.model) ?? 0) > 1 &&
      !this.catalog.clips(n.model).length
    ) {
      root = this.catalog.instance(n.model);
      const color = copyColor(n);
      let safe = true;
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (
          !o.visible ||
          o instanceof T.LOD ||
          o instanceof T.Line ||
          o instanceof T.Points ||
          o instanceof T.Light ||
          o instanceof T.Sprite
        )
          safe = false;
        if (!(o instanceof T.Mesh)) return;
        if (
          o.matrixWorld.determinant() < 0 ||
          o instanceof T.SkinnedMesh ||
          o instanceof T.InstancedMesh ||
          o.morphTargetInfluences ||
          Array.isArray(o.material) ||
          o.material.transmission > 0
        )
          safe = false;
        list.push({ source: o, color });
      });
      if (!safe || !list.length) {
        tintObject(root, n);
        return root;
      }
    } else return createObject(n, this.catalog, missing);
    this.parts.set(root, list);
    this.ids.add(n.id);
    return root;
  }
  mount() {
    if (!this.parts.size) return;
    this.owner.add(this.proxies);
    for (const [root, list] of this.parts) {
      this.proxies.add(root);
      root.updateMatrix();
      for (const { source, color } of list) {
        const matrix = new T.Matrix4();
        for (let o: T.Object3D | null = source; o && o !== this.proxies; o = o.parent) {
          if (o.matrixAutoUpdate) o.updateMatrix();
          matrix.premultiply(o.matrix);
        }
        const key = [
          // Blended panes need one sortable centre per placement. Keep their
          // opaque frames together without changing transparent draw order.
          (source.material as T.Material).transparent ? source.uuid : '',
          source.geometry.uuid,
          (source.material as T.Material).uuid,
          source.castShadow,
          source.receiveShadow,
          source.renderOrder,
          source.layers.mask,
        ].join('/');
        let batch = this.batches.get(key);
        if (!batch) this.batches.set(key, (batch = { parts: [], meshes: [] }));
        batch.parts.push({ source, matrix, color, geometry: source.geometry });
      }
    }
    this.parts.clear();
    this.sync();
  }
  /** A simplifier may deliver a second index buffer after mount. Keep two
   * buckets only where near and far copies currently share a cell. */
  sync() {
    for (const { parts, meshes } of this.batches.values()) {
      if (meshes.length && parts.every((p) => p.geometry === p.source.geometry)) continue;
      const groups = new Map<T.BufferGeometry, Part[]>();
      for (const p of parts) {
        const g = (p.geometry = p.source.geometry);
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g)!.push(p);
      }
      let i = 0;
      for (const [geometry, items] of groups) {
        const src = items[0].source;
        let mesh = meshes[i++];
        if (!mesh) {
          mesh = new T.InstancedMesh(geometry, src.material, parts.length);
          mesh.name = 'Studio copies';
          mesh.castShadow = src.castShadow;
          mesh.receiveShadow = src.receiveShadow;
          mesh.renderOrder = src.renderOrder;
          mesh.layers.mask = src.layers.mask;
          // The original mesh next to this batch handles the hit with its stable ID.
          mesh.raycast = () => {};
          meshes.push(mesh);
          this.owner.add(mesh);
        }
        mesh.visible = true;
        mesh.geometry = geometry;
        paintInstances(mesh, items);
      }
      while (i < meshes.length) meshes[i++].visible = false;
    }
  }
  get stats() {
    let before = 0,
      draws = 0;
    for (const { parts, meshes } of this.batches.values()) {
      const material = parts[0].source.material as T.Material;
      const passes = material.transparent && material.side === T.DoubleSide && !material.forceSinglePass ? 2 : 1;
      before += parts.length * passes;
      for (const m of meshes) if (m.visible) draws += passes;
    }
    return { copies: this.ids.size, before, draws };
  }
  dispose() {
    for (const { meshes } of this.batches.values())
      for (const mesh of meshes) {
        mesh.removeFromParent();
        mesh.dispose();
      }
    for (const root of [...this.proxies.children]) this.owner.add(root);
    this.proxies.removeFromParent();
    for (const mat of this.materials.values()) disposeSurfaceMaterial(mat);
    this.materials.clear();
    this.batches.clear();
    this.ids.clear();
  }
}
