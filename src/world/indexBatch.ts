/**
 * Many still things in one draw, only those in view: their vertices sit in one buffer and stay there, and the index
 * buffer lists the parts the camera sees, each at the detail its distance calls for. For what would otherwise be a draw
 * for every square of kerb or every kind of street furniture. Follow it with `pipeline.instanceCuller.follow(batch)`.
 */
import * as THREE from 'three/webgpu';

export class IndexBatch {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** World bounding spheres, x y z r an item. */
  private spheres: Float32Array = new Float32Array(0);
  /** Start and count in {@link source} near, then far (count 0: the near one at any distance), an item. */
  private ranges: Uint32Array = new Uint32Array(0);
  private count = 0;
  private source: Uint32Array | null = null;
  /** The items drawn last, their number doubled plus one when far. */
  private shown: Uint32Array = new Uint32Array(0);
  private shownCount = -1;
  private readonly sphere = new THREE.Sphere();

  /**
   * `geometry`: the vertices (no index), `capacity`: the most indices ever drawn at once, `farFrom`: from how far away
   * (m, to an item's sphere) its far range is drawn.
   */
  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number, private readonly farFrom = Infinity, instanced = false) {
    const index = new THREE.BufferAttribute(new Uint32Array(Math.max(3, capacity)), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setIndex(index);
    // Something to draw while nothing is in view yet: a prewarm shows the mesh to compile it.
    geometry.setDrawRange(0, 3);
    if (instanced) {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.setMatrixAt(0, new THREE.Matrix4());
      mesh.instanceMatrix.needsUpdate = true;
      this.mesh = mesh;
    } else {
      this.mesh = new THREE.Mesh(geometry, material);
    }
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  /** The indices that fit. */
  get capacity(): number {
    return this.mesh.geometry.index!.count;
  }

  /** Items drawn, near or far. */
  get drawn(): number {
    return Math.max(0, this.shownCount);
  }

  /**
   * What there is to draw: `count` items of `spheres` and `ranges`, over `source` (null: vertices three by three, a
   * range being vertices). The arrays are kept, not copied; call again after writing them.
   */
  setItems(count: number, spheres: Float32Array, ranges: Uint32Array, source: Uint32Array | null = null): void {
    this.count = count;
    this.spheres = spheres;
    this.ranges = ranges;
    this.source = source;
    if (this.shown.length < count) this.shown = new Uint32Array(count);
    this.shownCount = -1;
  }

  /** List what `frustum` (world space; null: everything) sees from `eye`. Uploads only when that changed. */
  view(frustum: THREE.Frustum | null, eye: THREE.Vector3): void {
    const { spheres, ranges, shown, sphere } = this;
    let n = 0;
    let changed = false;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      sphere.center.set(spheres[o], spheres[o + 1], spheres[o + 2]);
      sphere.radius = spheres[o + 3];
      if (frustum && !frustum.intersectsSphere(sphere)) continue;
      const far = ranges[o + 3] > 0 && sphere.distanceToPoint(eye) > this.farFrom;
      const item = i * 2 + (far ? 1 : 0);
      if (shown[n] !== item) {
        shown[n] = item;
        changed = true;
      }
      n++;
    }
    if (!changed && n === this.shownCount) return;
    this.shownCount = n;
    const geometry = this.mesh.geometry;
    const index = geometry.index!;
    const out = index.array as Uint32Array;
    let k = 0;
    // The first and the last that are not what was there: only what lies between goes to the GPU.
    let first = Infinity;
    let last = -1;
    const { source } = this;
    for (let j = 0; j < n; j++) {
      const o = (shown[j] >> 1) * 4 + (shown[j] & 1) * 2;
      const start = ranges[o];
      const count = Math.min(ranges[o + 1], out.length - k);
      for (let v = 0; v < count; v++, k++) {
        const at = source ? source[start + v] : start + v;
        if (out[k] === at) continue;
        out[k] = at;
        if (k < first) first = k;
        last = k;
      }
    }
    this.mesh.visible = k > 0;
    if (k === 0) return;
    geometry.setDrawRange(0, k);
    if (last < 0) return;
    // (What an earlier call changed may not have gone yet: nobody drew the mesh since.)
    for (const r of index.updateRanges) {
      first = Math.min(first, r.start);
      last = Math.max(last, r.start + r.count - 1);
    }
    index.clearUpdateRanges();
    index.addUpdateRange(first, last - first + 1);
    index.needsUpdate = true;
  }

  /** Frees the geometry; the material is the caller's. */
  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
