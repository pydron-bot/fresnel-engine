import { expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { MeshBVH } from 'three-mesh-bvh';
import { PickIndex, pickMeshes, workerBuilder } from '../tools/editor/picking';
import { snapSurface, SurfaceIndex, type SnapShape } from '../tools/editor/surfaceSnap';
import type { Buffers } from '../tools/editor/picking.worker';

async function build({ positions, index }: Buffers) {
  const copy = new T.BufferGeometry();
  copy.setAttribute('position', new T.BufferAttribute(positions, 3));
  if (index) copy.setIndex(new T.BufferAttribute(index, 1));
  return MeshBVH.serialize(new MeshBVH(copy, { indirect: true }));
}
function compare(ray: T.Raycaster, roots: T.Object3D[], cache: PickIndex) {
  const before = ray.intersectObjects(roots, true);
  const after = pickMeshes(ray, roots, cache);
  expect(after.length).toBe(before.length);
  for (const [i, hit] of before.entries()) {
    expect(after[i].object).toBe(hit.object);
    const fields = (h: T.Intersection) => ({ ...h, object: h.object.id });
    expect(fields(after[i])).toEqual(fields(hit));
  }
  return before.length;
}
for (const indexed of [true, false]) {
  it(
    'keeps every face, tie, UV, normal and distance on moving and mirrored objects, indexed=' + indexed,
    async () => {
      const original = new T.SphereGeometry(1, 100, 60);
      const g = indexed ? original : original.toNonIndexed();
      const material = new T.MeshBasicMaterial({ side: T.DoubleSide });
      const mesh = new T.Mesh(g, material),
        shared = new T.Mesh(g, material);
      const root = new T.Group();
      root.add(mesh, shared);
      shared.position.x = 3;
      const cache = new PickIndex(build);
      const pristine = g.index?.array.slice(),
        originalRaycast = mesh.raycast;
      const ray = new T.Raycaster(new T.Vector3(0, 0, 4), new T.Vector3(0, 0, -1));
      root.updateMatrixWorld(true);
      compare(ray, [root], cache);
      await cache.ready();
      expect(cache.get(g)).toBeDefined();
      let misses = 0,
        hits = 0,
        inside = 0;
      for (let i = 0; i < 340; i++) {
        const sign = i % 2 ? -1 : 1;
        root.rotation.set(0.03 * i, 0.021 * i, 0.11);
        mesh.position.set(Math.sin(i), 0.1, 0);
        mesh.scale.set(sign * 1.6, 0.7, 1.2);
        root.updateMatrixWorld(true);
        const center = mesh.getWorldPosition(new T.Vector3());
        const direction = new T.Vector3(Math.sin(i * 4.3), 0.34, Math.cos(i * 0.57)).normalize();
        const from = i % 3 ? center.clone().addScaledVector(direction, -4) : center.clone();
        if (i % 5 === 0) from.y += 5;
        ray.set(from, direction);
        ray.near = i % 11 === 0 ? 0.7 : 0;
        ray.far = i % 13 === 0 ? 1 : Infinity;
        material.side = [T.FrontSide, T.BackSide, T.DoubleSide][Math.floor(i / 3) % 3] as T.Side;
        const n = compare(ray, [root], cache);
        if (n) {
          hits++;
          if (!i || i % 3 === 0) inside++;
        } else misses++;
      }
      expect(hits).toBeGreaterThan(90);
      expect(inside).toBeGreaterThan(10);
      expect(misses).toBeGreaterThan(50);
      g.setDrawRange(0, 12000);
      compare(ray, [root], cache);
      expect(mesh.raycast).toBe(originalRaycast);
      expect(mesh.geometry).toBe(g);
      if (pristine) expect(Buffer.from(g.index!.array.buffer).equals(Buffer.from(pristine.buffer))).toBe(true);
    },
  );
}
it('shares one build, discards stale results and evicts on attribute changes and disposal', async () => {
  let builds = 0;
  const g = new T.PlaneGeometry(8, 8, 100, 50);
  const cache = new PickIndex(async (data) => {
    builds++;
    return build(data);
  });
  cache.get(g);
  cache.get(g);
  await cache.ready();
  expect(builds).toBe(1);
  const a = cache.get(g)!;
  expect(a).toBeDefined();
  g.attributes.position.needsUpdate = true;
  expect(cache.get(g)).toBeUndefined();
  await cache.ready();
  expect(cache.get(g)).not.toBe(a);
  g.index!.needsUpdate = true;
  expect(cache.get(g)).toBeUndefined();
  await cache.ready();
  g.setIndex(g.index!.clone());
  expect(cache.get(g)).toBeUndefined();
  await cache.ready();
  g.dispose();
  expect(cache.get(g)).toBeUndefined();
  await cache.ready();
  expect(builds).toBe(5);
  const race = new PickIndex(async (data) => {
    g.dispose();
    return build(data);
  });
  race.get(g);
  await race.ready();
  expect(race.get(g)).toBeUndefined();
});
it('uses native rays for skin, instance, morph, custom, grouped and small meshes', async () => {
  const g = new T.SphereGeometry(1, 100, 60),
    mat = new T.MeshBasicMaterial();
  const cache = new PickIndex(build);
  const instance = new T.InstancedMesh(g, mat, 1);
  instance.setMatrixAt(0, new T.Matrix4().makeTranslation(0, 0, -1));
  const skin = new T.SkinnedMesh(g, mat);
  const count = g.attributes.position.count;
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(4 * count), 4));
  const weights = new Float32Array(4 * count);
  for (let i = 0; i < count; i++) weights[i * 4] = 1;
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  const bone = new T.Bone();
  skin.add(bone);
  skin.bind(new T.Skeleton([bone]));
  bone.position.x = 0.2;
  skin.updateMatrixWorld(true);
  const morph = new T.Mesh(g.clone(), mat);
  morph.geometry.morphAttributes.position = [g.attributes.position.clone()];
  morph.updateMorphTargets();
  morph.morphTargetInfluences![0] = 0.5;
  const custom = new T.Mesh(g, mat);
  custom.raycast = () => {};
  const grouped = new T.Mesh(g, [mat]);
  g.addGroup(0, 300, 0);
  const small = new T.Mesh(new T.BoxGeometry(), mat);
  const ray = new T.Raycaster(new T.Vector3(0.2, 0, 3), new T.Vector3(0, 0, -1));
  const roots = [instance, skin, custom, morph, grouped, small];
  expect(compare(ray, roots, cache)).toBeGreaterThanOrEqual(4);
  await cache.ready();
  expect(cache.get(g)).toBeUndefined();
});
it('keeps native picking when a worker is unavailable', async () => {
  const cache = new PickIndex(async () => {
    throw Error('Blocked');
  });
  const mesh = new T.Mesh(new T.SphereGeometry(1, 100, 60));
  const ray = new T.Raycaster(new T.Vector3(0, 0, 2), new T.Vector3(0, 0, -1));
  compare(ray, [mesh], cache);
  await cache.ready();
  compare(ray, [mesh], cache);
});
it('matches Surface poses and preserves the deterministic cap on overlapping triangles', async () => {
  const g = new T.PlaneGeometry(12, 12, 100, 100).rotateX(-Math.PI / 2);
  g.computeBoundingBox();
  const cache = new PickIndex(build);
  cache.get(g);
  await cache.ready();
  const shape: SnapShape = {
    geometry: g,
    bounds: g.boundingBox!,
    matrix: new T.Matrix4(),
    owner: 'ground',
    double: true,
  };
  const world = new T.Matrix4().makeTranslation(0, 0.5, 0);
  const bodies = [
    {
      id: 'post',
      world,
      shapes: [{ matrix: world, bounds: new T.Box3(new T.Vector3(-0.5, -0.5, -0.5), new T.Vector3(0.5, 0.5, 0.5)) }],
    },
  ];
  const native = new SurfaceIndex([shape]),
    fast = new SurfaceIndex([{ ...shape, indexedPick: cache }]);
  for (let i = 0; i < 64; i++) {
    const ray = new T.Ray(
      new T.Vector3(Math.sin(i) * 5, i % 2 ? -4 : 4, Math.cos(i)),
      new T.Vector3(0, i % 2 ? 1 : -1, 0),
    );
    const request = { bodies, ray, grid: 0.25, lean: true };
    expect(snapSurface(fast, request).poses).toEqual(snapSurface(native, request).poses);
  }
  const dense = new T.BufferGeometry();
  dense.setAttribute('position', new T.Float32BufferAttribute([-1, 0, -1, 0, 0, 1, 1, 0, -1], 3));
  const indices = new Uint16Array(3 * 530000);
  for (let i = 0; i < indices.length; i++) indices[i] = i % 3;
  dense.setIndex(new T.BufferAttribute(indices, 1));
  cache.get(dense);
  await cache.ready();
  const overlap = new SurfaceIndex([{ ...shape, geometry: dense, indexedPick: cache }]);
  const ray = new T.Ray(new T.Vector3(0, 2, 0), new T.Vector3(0, -1, 0));
  expect(() => snapSurface(overlap, { bodies, ray })).toThrow(/Surface search limit reached/);
});

it.each([0, 200])('meets every vertex of a turned and stretched model as the plain way does, from pose %i', async (first) => {
  const mesh = new T.Mesh(new T.BoxGeometry(2, 2, 2, 50, 50, 50), new T.MeshBasicMaterial({ side: T.DoubleSide }));
  const cache = new PickIndex(build);
  cache.get(mesh.geometry);
  await cache.ready();
  const at = mesh.geometry.attributes.position;
  const target = new T.Vector3(),
    from = new T.Vector3();
  let hits = 0;
  for (let i = first; i < first + 200; i++) {
    mesh.scale.set(0.002 + (i % 7) * 0.4, 1 + (i % 11) * 27, 0.5 + (i % 3));
    mesh.rotation.set(i * 0.37, i * 0.71, i * 0.13);
    mesh.updateMatrixWorld(true);
    target.fromBufferAttribute(at, (i * 7919) % at.count).applyMatrix4(mesh.matrixWorld);
    from.set(Math.sin(i * 1.3), Math.cos(i * 2.1), Math.sin(i * 0.7)).normalize().multiplyScalar(5 + (i % 5) * 200);
    const ray = new T.Raycaster(from.clone(), target.clone().sub(from).normalize());
    if (compare(ray, [mesh], cache)) hits++;
  }
  expect(hits).toBeGreaterThan(125);
});
it('ends an idle worker, opens another for the next model and stays off a failed one', async () => {
  vi.useFakeTimers();
  try {
    type Fake = { onmessage?(e: object): void; onerror?(): void; postMessage(): void; terminate(): void };
    const opened: Fake[] = [];
    let ended = 0,
      broken = false;
    const make = workerBuilder(() => {
      const worker: Fake = {
        postMessage() {
          queueMicrotask(() => (broken ? this.onerror!() : this.onmessage!({ data: { roots: [] } })));
        },
        terminate: () => ended++,
      };
      opened.push(worker);
      return worker as unknown as Worker;
    });
    const data = () => ({ positions: new Float32Array(9) });
    expect(await make(data())).toBeTruthy();
    vi.advanceTimersByTime(1000);
    expect(await make(data())).toBeTruthy();
    vi.advanceTimersByTime(2500);
    expect([opened.length, ended]).toEqual([1, 0]);
    vi.advanceTimersByTime(1000);
    expect(ended).toBe(1);
    expect(await make(data())).toBeTruthy();
    expect([opened.length, ended]).toEqual([2, 1]);
    broken = true;
    expect(await make(data())).toBeNull();
    broken = false;
    expect(await make(data())).toBeNull();
    vi.advanceTimersByTime(9000);
    expect([opened.length, ended]).toEqual([2, 2]);
  } finally {
    vi.useRealTimers();
  }
});
