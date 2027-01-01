import * as T from 'three/webgpu';
import { count, segments, span, stride } from '../../src/experimental/landscape';
import {
  groundTint,
  tileKey,
  tileNormals,
  tileSize,
  type StudioTile,
  type TileKey,
} from '../../src/experimental/worldTiles';
import { nodeAssets } from '../../src/experimental/worldAssets';
import { CopyGroups } from './copyGroups';
import { releaseObject } from './parts';
import type { ModelCatalog } from './models';
import type { DetailBinding, WorldLod } from './worldLod';
import type { ModelResidency } from './worldModels';

const terrainMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
/** Share immutable CPU indices. Three releases GPU buffers per geometry, so each tile owns its attribute. */
const index = (() => {
  const out = new Uint16Array(segments * segments * 6);
  let k = 0;
  for (let row = 0; row < segments; row++)
    for (let col = 0; col < segments; col++) {
      const a = row * stride + col,
        b = a + stride,
        c = b + 1,
        d = a + 1;
      out.set([a, b, d, b, c, d], k);
      k += 6;
    }
  return out;
})();

/**
 * Tell the renderer an object is gone for good. Three's WebGPU renderer (also behind its WebGL 2
 * backend) keeps a render object per mesh until the mesh or its material is disposed; disposing
 * only the geometry is not enough. Tiles share the terrain material and model instances share
 * their model's materials, so without this every hidden tile and rebuilt model instance kept its
 * buffers alive.
 */
export function forget(root: T.Object3D) {
  root.traverse((o) =>
    (o as unknown as T.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' }),
  );
}
interface View {
  tile: StudioTile;
  terrain: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  objects: T.Group;
  ids: Map<string, T.Object3D>;
  /** Models this tile's objects use. */
  models: string[];
  mixers: T.AnimationMixer[];
  details: DetailBinding[];
  copies?: CopyGroups;
}
export interface WorldViewOptions {
  /** Shared model residency. Each shown tile holds the models it uses under `${user}:${key}`. */
  residency?: ModelResidency;
  user?: string;
  lod?: WorldLod;
  /** Loop each model's first clip, as classic Play does. */
  animate?: boolean;
}
/** Renders tiles from a WorldDocument (edit) or a WorldRuntime (play). Border normals use
 * whichever neighbors are shown, so they refresh when a neighbor arrives or changes. */
export class WorldView {
  readonly root = new T.Group();
  private readonly views = new Map<TileKey, View>();
  private editing = new Set<string>();
  editCopies(ids: string[]) {
    const next = new Set(ids);
    for (const v of this.views.values()) {
      if (v.tile.nodes.some((n) => (n.prop || n.model) && this.editing.has(n.id) !== next.has(n.id)))
        this.buildObjects(v, next);
    }
    this.editing = next;
  }
  get copyStats() {
    const counts = { copies: 0, before: 0, draws: 0 };
    for (const v of this.views.values())
      if (v.copies) {
        const stats = v.copies.stats;
        counts.copies += stats.copies;
        counts.before += stats.before;
        counts.draws += stats.draws;
      }
    return counts;
  }
  private readonly unsubscribe?: () => void;
  constructor(
    private readonly models: ModelCatalog,
    private readonly options: WorldViewOptions = {},
  ) {
    this.root.name = 'World tiles';
    // Swap stand-ins for the real model, or for an error marker, when a load settles.
    this.unsubscribe = options.residency?.subscribe((id) => {
      for (const v of this.views.values()) if (v.models.includes(id)) this.buildObjects(v);
    });
  }
  /** Rebuild tiles that use a model, e.g. after a repaired re-import. */
  reloadModel(id: string) {
    for (const v of this.views.values()) if (v.models.includes(id)) this.buildObjects(v);
  }
  /** Call after animation updates, before rendering. */
  savedTriangles = 0;
  detail(eye: T.Vector3) {
    this.savedTriangles = 0;
    if (this.options.lod)
      for (const v of this.views.values()) {
        this.savedTriangles += this.options.lod.update(v.details, eye);
        v.copies?.sync();
      }
  }
  /** Advance model animation (Play). */
  update(dt: number) {
    for (const v of this.views.values()) for (const m of v.mixers) m.update(dt);
  }
  /** Objects currently showing a stand-in instead of their model. */
  standIns() {
    let n = 0;
    for (const v of this.views.values())
      v.objects.traverse((o) => {
        if (o.userData.standIn) n++;
      });
    return n;
  }
  get mixers() {
    return [...this.views.values()].flatMap((v) => v.mixers);
  }
  get size() {
    return this.views.size;
  }
  has(key: TileKey) {
    return this.views.has(key);
  }
  keys() {
    return [...this.views.keys()];
  }
  terrainMeshes() {
    return [...this.views.values()].map((v) => v.terrain);
  }
  surfaceItems() {
    const items: import('./surfacePlacement').SurfaceItem[] = [];
    for (const v of this.views.values()) {
      const nodes = new Map(v.tile.nodes.map((n) => [n.id, n]));
      v.objects.traverse((object) => {
        const node = nodes.get(object.userData.node);
        if (node) items.push({ node, object });
      });
    }
    return items;
  }
  objectGroups() {
    return [...this.views.values()].map((v) => v.objects);
  }
  /** Root object for an ID, if its tile is shown. */
  object(id: string) {
    for (const v of this.views.values()) {
      const o = v.ids.get(id);
      if (o) return o;
    }
    return undefined;
  }
  private neighbor = (key: TileKey) => this.views.get(key)?.tile;
  /** Reuse plain root meshes for inspector edits and undo. Validate the whole tile
   * first. A changed material, hierarchy or batched copy needs a normal rebuild. */
  moveBoxes(nodes: StudioTile['nodes']) {
    const v = this.views.get(tileKey(0, 0));
    if (!v || this.views.size !== 1 || v.tile.nodes.length !== nodes.length || v.ids.size !== nodes.length)
      return false;
    const plain = (n: StudioTile['nodes'][number]) =>
      n.parent === null && !n.group && !n.prop && !n.model && !n.light && !n.variation &&
      !n.surface.coats && !n.surface.map && !n.surface.roughnessMap && !n.surface.shader;
    for (let i = 0; i < nodes.length; i++) {
      const a = v.tile.nodes[i], b = nodes[i];
      if (a.id !== b.id || !plain(a) || !plain(b) || a.surface.color !== b.surface.color ||
          a.surface.metalness !== b.surface.metalness || a.surface.roughness !== b.surface.roughness) return false;
    }
    for (const n of nodes) {
      const o = v.ids.get(n.id)!;
      o.position.fromArray(n.position);
      o.quaternion.fromArray(n.rotation);
      o.scale.fromArray(n.scale);
    }
    // Surface placement and picking must see the latest document too.
    v.tile = { ...v.tile, nodes };
    return true;
  }
  /** Show or refresh a tile. Pass terrainOnly during a brush stroke to skip object rebuilds. */
  show(tile: StudioTile, terrainOnly = false) {
    const key = tileKey(tile.x, tile.z);
    let v = this.views.get(key);
    if (!v) {
      const g = new T.BufferGeometry();
      const pos = new Float32Array(count * 3);
      const step = span / segments;
      for (let row = 0; row <= segments; row++)
        for (let col = 0; col <= segments; col++) {
          const i = (row * stride + col) * 3;
          pos[i] = col * step - span / 2;
          pos[i + 2] = row * step - span / 2;
        }
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('normal', new T.BufferAttribute(new Float32Array(count * 3), 3));
      g.setAttribute('color', new T.BufferAttribute(new Float32Array(count * 3), 3));
      g.setIndex(new T.BufferAttribute(index, 1));
      const terrain = new T.Mesh(g, terrainMaterial);
      terrain.position.set(tile.x * tileSize, 0, tile.z * tileSize);
      terrain.userData.tile = key;
      terrain.receiveShadow = true;
      const objects = new T.Group();
      objects.name = 'Objects ' + key;
      v = { tile, terrain, objects, ids: new Map(), models: [], mixers: [], details: [] };
      this.views.set(key, v);
      this.root.add(terrain, objects);
      terrainOnly = false;
    }
    v.tile = tile;
    this.paintTerrain(v);
    if (!terrainOnly) this.buildObjects(v);
    // Border normals of shown neighbors depend on this tile.
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const n = (i || j) && this.views.get(tileKey(tile.x + i, tile.z + j));
        if (n) this.normals(n);
      }
  }
  private normals(v: View) {
    const attr = v.terrain.geometry.getAttribute('normal') as T.BufferAttribute;
    tileNormals(v.tile, this.neighbor, attr.array as Float32Array);
    attr.needsUpdate = true;
  }
  private paintTerrain(v: View) {
    const g = v.terrain.geometry,
      pos = g.getAttribute('position') as T.BufferAttribute,
      color = g.getAttribute('color') as T.BufferAttribute;
    const { heights, paint } = v.tile.terrain;
    for (let i = 0; i < count; i++) {
      pos.setY(i, heights[i]);
      const [r, gr, b] = groundTint(heights[i], paint[i]);
      color.setXYZ(i, r, gr, b);
    }
    pos.needsUpdate = color.needsUpdate = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    this.normals(v);
  }
  private clearObjects(v: View) {
    for (const m of v.mixers) {
      m.stopAllAction();
      m.uncacheRoot(m.getRoot());
    }
    v.mixers = [];
    v.copies?.dispose();
    v.copies = undefined;
    this.options.lod?.release(v.details);
    const all: T.Object3D[] = [];
    v.objects.traverse((o) => o !== v.objects && o.userData.node && all.push(o));
    for (const o of all) o.removeFromParent();
    for (const o of all) {
      releaseObject(o);
      forget(o);
    }
    v.ids.clear();
  }
  private hold(v: View, models: string[]) {
    v.models = models;
    this.options.residency?.use(`${this.options.user ?? 'view'}:${tileKey(v.tile.x, v.tile.z)}`, models);
  }
  private suspended = false;
  /** An editor hidden behind Play keeps its terrain and document, but must not pin
   * offscreen model libraries or keep their instances in the renderer's cache. */
  suspendObjects(suspended: boolean) {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    for (const v of this.views.values()) this.buildObjects(v);
  }
  private buildObjects(v: View, editing = this.editing) {
    this.clearObjects(v);
    if (this.suspended) {
      this.hold(v, []);
      return;
    }
    // Hold the models before building, so a model shared with another tile never unloads.
    this.hold(v, nodeAssets(v.tile.nodes));
    const residency = this.options.residency;
    const missing = (id: string) => (!residency || residency.state(id) === 'failed' ? 'failed' : 'loading');
    const copies = (v.copies = new CopyGroups(v.objects, this.models, v.tile.nodes, editing));
    const made = new Map<string, T.Object3D>();
    for (const n of v.tile.nodes) {
      const obj = copies.make(n, missing);
      if (n.model && !obj.userData.standIn) this.options.lod?.bind(obj, v.details);
      if (n.model && this.options.animate && !obj.userData.standIn) {
        const clip = this.models.clips(n.model)[0];
        if (clip) {
          const mixer = new T.AnimationMixer(obj.children[0]);
          mixer.clipAction(clip).play();
          v.mixers.push(mixer);
        }
      }
      if (obj.userData.handle) obj.userData.handle.visible = true;
      obj.position.fromArray(n.position);
      obj.quaternion.fromArray(n.rotation);
      obj.scale.fromArray(n.scale);
      obj.userData.node = n.id;
      made.set(n.id, obj);
    }
    for (const n of v.tile.nodes) {
      (n.parent === null ? v.objects : made.get(n.parent)!).add(made.get(n.id)!);
      if (n.parent === null) v.ids.set(n.id, made.get(n.id)!);
    }
    copies.mount();
  }
  hide(key: TileKey) {
    const v = this.views.get(key);
    if (!v) return;
    this.clearObjects(v);
    this.hold(v, []);
    v.terrain.removeFromParent();
    v.objects.removeFromParent();
    forget(v.terrain);
    v.terrain.geometry.dispose();
    this.views.delete(key);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const n = (i || j) && this.views.get(tileKey(v.tile.x + i, v.tile.z + j));
        if (n) this.normals(n);
      }
  }
  /** Find the root object under a ray, returning its node ID. */
  pick(ray: T.Raycaster) {
    const hit = ray.intersectObjects(this.objectGroups(), true)[0];
    let o: T.Object3D | null = hit?.object ?? null;
    while (o && !(o.parent && o.parent.name.startsWith('Objects '))) o = o.parent;
    return o?.userData.node as string | undefined;
  }
  dispose() {
    this.unsubscribe?.();
    for (const key of this.keys()) this.hide(key);
    this.root.removeFromParent();
  }
}
