import { Box3, Mesh, Matrix4, Ray, type BufferGeometry, type Intersection, type Object3D, Raycaster } from 'three';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';
import type { Buffers } from './picking.worker';

const minIndices = 3 * 10_000;
type Builder = (data: Buffers) => Promise<SerializedBVH | null>;
/** A worker with nothing to do goes, and its memory with it. The next model gets a new one. */
const IDLE_MS = 3000;

// Queue one snapshot at a time, including while Vite is loading the worker.
// A blocked worker leaves selection on the normal Three path.
export function workerBuilder(
  open = () => new Worker(new URL('./picking.worker.ts', import.meta.url), { type: 'module' }),
): Builder {
  let worker: Worker | undefined,
    unavailable = false,
    idle: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    worker?.terminate();
    worker = undefined;
  };
  return (data) =>
    new Promise((resolve) => {
      if (unavailable) return resolve(null);
      clearTimeout(idle);
      const failed = () => {
        end();
        unavailable = true;
        resolve(null);
      };
      try {
        worker ??= open();
        worker.onmessage = ({ data }) => {
          idle = setTimeout(end, IDLE_MS);
          resolve(data);
        };
        worker.onmessageerror = worker.onerror = failed;
        worker.postMessage(data, data.index ? [data.positions.buffer, data.index.buffer] : [data.positions.buffer]);
      } catch {
        failed();
      }
    });
}

interface Entry {
  current: () => boolean;
  tree?: MeshBVH;
  drop: () => void;
}

/** Only static triangle data shared by ordinary meshes qualifies. Object transforms stay live. */
export function canPick(mesh: Mesh) {
  return (
    mesh.isMesh &&
    mesh.raycast === Mesh.prototype.raycast &&
    mesh.getVertexPosition === Mesh.prototype.getVertexPosition &&
    !(mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh &&
    !Array.isArray(mesh.material) &&
    !mesh.geometry.morphAttributes.position
  );
}

export class PickIndex {
  private entries = new WeakMap<BufferGeometry, Entry>();
  private queue = Promise.resolve();
  constructor(private build: Builder = workerBuilder()) {}
  /** Useful for measuring the warm path. Pointer handlers never wait for the worker. */
  ready() {
    return this.queue;
  }
  get(g: BufferGeometry) {
    const cached = this.entries.get(g);
    if (cached?.current()) return cached.tree;
    cached?.drop();
    const p = g.getAttribute('position'),
      i = g.index,
      ia = i?.array;
    if (
      !p ||
      !('version' in p) ||
      p.itemSize !== 3 ||
      p.normalized ||
      !(p.array instanceof Float32Array) ||
      (ia && !(ia instanceof Uint16Array || ia instanceof Uint32Array)) ||
      (i && (i.normalized || i.itemSize !== 1))
    )
      return;
    const count = i?.count ?? p.count;
    if (count < minIndices || count % 3 !== 0) return;
    const pa = p.array,
      version = p.version,
      indexVersion = i?.version;
    const drop = () => {
      g.removeEventListener('dispose', drop);
      this.entries.delete(g);
    };
    const entry: Entry = {
      drop,
      current: () =>
        this.entries.get(g) === entry &&
        p === g.attributes.position &&
        pa === p.array &&
        p.version === version &&
        g.index === i &&
        ia === i?.array &&
        indexVersion === i?.version,
    };
    this.entries.set(g, entry);
    g.addEventListener('dispose', drop);
    this.queue = this.queue
      .then(async () => {
        if (!entry.current()) return;
        const data = await this.build({ positions: pa.slice(), index: ia?.slice() });
        if (data && entry.current()) entry.tree = MeshBVH.deserialize(data, g, { setIndex: false });
      })
      .catch(() => {
        /* No index is needed for correctness. */
      });
  }
  /**
   * Ordered vertex-index offsets into the original mesh. Preserve shared edge ties,
   * draw ranges and original face indices. Dense overlap falls back to the bounded scan.
   */
  offsets(g: BufferGeometry, local: Ray) {
    const { start, count } = g.drawRange;
    if (start % 3 || (count % 3 && count !== Infinity)) return;
    const tree = this.get(g);
    if (!tree) return;
    const ids: number[] = [];
    let branches = 0;
    // Three meets a triangle's edge a little outside its box when the ray has been turned and stretched into the
    // model's space. Let every box reach as far as that rounding does.
    const all = tree.getBoundingBox(new Box3()),
      wide = new Box3();
    const slack =
      1e-6 *
      (Math.max(...all.min.toArray().map(Math.abs), ...all.max.toArray().map(Math.abs)) +
        all.distanceToPoint(local.origin));
    const overflow = tree.shapecast({
      // Stop pruning if visiting boxes becomes more costly than a direct scan.
      intersectsBounds: (b) => ++branches <= 4096 && local.intersectsBox(wide.copy(b).expandByScalar(slack)),
      intersectsRange: (offset, n) => {
        if (ids.length + n > 4096) return true;
        for (let j = offset; j < offset + n; j++) {
          const v = tree.resolveTriangleIndex(j) * 3;
          if (v >= start && v < start + count) ids.push(v);
        }
        return false;
      },
    });
    if (!overflow && branches <= 4096) return ids.sort((a, b) => a - b);
  }
}
let shared: PickIndex | undefined;
export function pickIndex() {
  return (shared ??= new PickIndex());
}

/** Preserve Three's triangle routine, UVs, normals, face numbers and material sides.
 * A private mesh view changes only the scanned ranges. No writes to live meshes or prototypes. */
function cast(mesh: Mesh, ray: Raycaster, hits: Intersection[], index: PickIndex) {
  const geometry = mesh.geometry;
  if (
    !canPick(mesh) ||
    (geometry.index?.count ?? geometry.attributes.position?.count ?? 0) < minIndices ||
    !mesh.matrixWorld.determinant()
  )
    return false;
  const local = new Ray().copy(ray.ray).applyMatrix4(new Matrix4().copy(mesh.matrixWorld).invert());
  if (geometry.boundingBox && !local.intersectsBox(geometry.boundingBox)) return true;
  const candidates = index.offsets(geometry, local);
  if (!candidates) return false;
  if (!candidates.length) return true;
  const part: Mesh = Object.create(mesh);
  part.geometry = Object.create(geometry);
  const first = hits.length;
  for (let j = 0; j < candidates.length;) {
    const start = candidates[j++];
    while (j < candidates.length && candidates[j] === candidates[j - 1] + 3) j++;
    part.geometry.drawRange = { start, count: candidates[j - 1] + 3 - start };
    part.raycast(ray, hits);
  }
  for (let i = first; i < hits.length; i++) hits[i].object = mesh;
  return true;
}

/** Traverse the same roots and layers as Raycaster.intersectObjects(roots, true). */
export function pickMeshes(ray: Raycaster, roots: Object3D[], index = pickIndex()) {
  const hits: Intersection[] = [];
  function visit(o: Object3D) {
    if (o.layers.test(ray.layers) && !cast(o as Mesh, ray, hits, index)) {
      const descend: unknown = o.raycast(ray, hits);
      if (descend === false) return;
    }
    for (const child of o.children) visit(child);
  }
  for (const root of roots) visit(root);
  return hits.sort((a, b) => a.distance - b.distance);
}

/** Only the editors opt in. A shared WorldView also ships in the offline game. */
export class EditorRaycaster extends Raycaster {
  override intersectObjects<T extends Object3D>(
    objects: Object3D[],
    recursive = true,
    target?: Intersection<T>[],
  ): Intersection<T>[] {
    if (!recursive || target) return super.intersectObjects(objects, recursive, target);
    return pickMeshes(this, objects) as Intersection<T>[];
  }
}
