import * as T from 'three/webgpu';
import { attribute, cameraPosition, length, mix, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import {
  buildHighlandTile,
  highlandProfile,
  selectHighlandTiles,
  stitchHighland,
  tileSurfaceY,
  vegetationForTile,
  HIGHLANDS,
  type HighlandTileMesh,
  type HighlandTileSpec,
  type HighlandVegetation,
} from '../../src/experimental/highlands';

interface Tile {
  lod: number;
  data: HighlandTileMesh;
  mesh: T.Mesh;
  vegetation?: HighlandVegetation;
}

/** Synchronous, bounded terrain streaming. A jump gets a complete coarse surface on
 * its first frame. Replace at most one tile with a more detailed mesh per tick. */
export function highlands(scene: T.Scene, phone: boolean) {
  const profile = highlandProfile(phone);
  const coarse = profile.segments.length - 1;
  const live = new Map<string, Tile>();
  const ground = new T.MeshStandardNodeMaterial({ roughness: 1 });
  const distance = length(positionWorld.xz.sub(cameraPosition.xz));
  const haze = smoothstep(128, 378, distance);
  // Two scales of the same seeded field break up the snow line and rocky slopes.
  let seed = 831;
  const grain = new T.DataTexture(
    Uint8Array.from({ length: 128 * 128 }, () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 24),
    128,
    128,
    T.RedFormat,
  );
  grain.wrapS = grain.wrapT = T.RepeatWrapping;
  grain.minFilter = grain.magFilter = T.LinearFilter;
  grain.needsUpdate = true;
  const uv = positionWorld.xz.add(vec2(0.37, 0.23).mul(positionWorld.y));
  const broad = texture(grain, uv.mul(0.0015)).r,
    detail = texture(grain, uv.mul(0.009)).r;
  const variation = broad.mul(0.7).add(detail.mul(0.3));
  const snow = smoothstep(116, 123, positionWorld.y.add(variation.sub(0.5).mul(30)));
  const stone = attribute('color', 'vec3').mul(variation.mul(0.85).add(0.52));
  ground.colorNode = mix(mix(stone, vec3(0.83, 0.91, 0.98), snow), vec3(0.38, 0.51, 0.59), haze.mul(0.9));
  ground.maskNode = distance.lessThan(380);
  ground.name = 'Highland ridges';
  const sea = new T.Mesh(
    new T.CircleGeometry(460, 48),
    new T.MeshStandardMaterial({ color: 0x78acbe, roughness: 0.48 }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.name = 'Highland sea';
  scene.add(sea);
  const scenery = new T.MeshStandardNodeMaterial({ roughness: 1 });
  scenery.maskNode = distance.lessThan(355);
  // At most four tiles are within the near radius (less than half a tile).
  const trees = new T.InstancedMesh(
    new T.ConeGeometry(1, 1, phone ? 4 : 6, 1, true),
    scenery,
    4 * profile.treesPerTile,
  );
  const rocks = new T.InstancedMesh(new T.OctahedronGeometry(1), scenery, 4 * profile.rocksPerTile);
  trees.name = 'Highland pines';
  rocks.name = 'Highland scree';
  scene.add(trees, rocks);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3(),
    tone = new T.Color();
  const pine = new T.Color(0x173d36),
    sage = new T.Color(0x83a63a);
  function populate() {
    trees.count = rocks.count = 0;
    for (const { data, vegetation: v } of live.values()) {
      if (!v) continue;
      for (let i = 0; i < v.treeCount; i++) {
        const offset = i * 5,
          x = v.trees[offset],
          z = v.trees[offset + 2],
          h = v.trees[offset + 3];
        const y = tileSurfaceY(data, x, z);
        matrix.makeScale(h * 0.19, h, h * 0.19).setPosition(x, y + h * 0.4, z);
        trees.setMatrixAt(trees.count, matrix);
        trees.setColorAt(trees.count++, tone.lerpColors(pine, sage, v.trees[offset + 4]));
      }
      for (let i = 0; i < v.rockCount; i++) {
        const offset = i * 5,
          x = v.rocks[offset],
          z = v.rocks[offset + 2],
          size = v.rocks[offset + 3];
        const y = tileSurfaceY(data, x, z);
        matrix
          .makeRotationY(v.rocks[offset + 4])
          .scale(scale.set(size, size * 0.9, size * 0.57))
          .setPosition(x, y, z);
        rocks.setMatrixAt(rocks.count, matrix);
        rocks.setColorAt(rocks.count++, tone.setHex(0x878075).multiplyScalar(0.7 + size * 0.075));
      }
    }
    for (const obj of [trees, rocks]) {
      obj.visible = obj.count > 0;
      obj.instanceMatrix.needsUpdate = true;
      if (obj.instanceColor) obj.instanceColor.needsUpdate = true;
      obj.computeBoundingSphere();
    }
  }
  function remove(id: string) {
    const entry = live.get(id);
    if (!entry) return;
    entry.mesh.removeFromParent();
    entry.mesh.geometry.dispose();
    live.delete(id);
  }
  function mount(spec: HighlandTileSpec, lod: number) {
    remove(spec.id);
    const data = buildHighlandTile({ ...spec, lod, edges: [lod, lod, lod, lod] }, phone);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new T.BufferAttribute(data.normals, 3));
    geo.setAttribute('color', new T.BufferAttribute(data.colors, 3));
    geo.setIndex(new T.BufferAttribute(data.indices, 1));
    const mesh = new T.Mesh(geo, ground);
    mesh.name = 'Highlands ' + spec.id;
    const vegetation =
      lod <= profile.vegetationLod
        ? vegetationForTile(spec.ix, spec.iz, profile.treesPerTile, profile.rocksPerTile, (x, z) =>
            tileSurfaceY(data, x, z),
          )
        : undefined;
    live.set(spec.id, { lod, mesh, data, vegetation });
    scene.add(mesh);
  }
  let centerX = Infinity,
    centerZ = Infinity,
    settled = false,
    disposed = false;
  function update(eye: T.Vector3) {
    if (disposed) return;
    sea.position.set(eye.x, -1.15, eye.z);
    sea.visible = Math.hypot(eye.x, eye.z) > 90;
    if (settled && Math.hypot(eye.x - centerX, eye.z - centerZ) < 2) return;
    centerX = eye.x;
    centerZ = eye.z;
    const wanted = selectHighlandTiles(eye.x, eye.z, { phone });
    let dirty = false;
    for (const [id, tile] of live) {
      const spec = wanted.find((s) => s.id === id);
      if (!spec || spec.lod > tile.lod) {
        remove(id);
        dirty = true;
      }
    }
    let left = profile.buildsPerUpdate;
    settled = true;
    for (const spec of wanted) {
      const current = live.get(spec.id);
      if (current?.lod === spec.lod) continue;
      if (spec.lod < coarse && left > 0) {
        mount(spec, spec.lod);
        left--;
        dirty = true;
      } else {
        if (!current) {
          mount(spec, coarse);
          dirty = true;
        }
        if (spec.lod < coarse) settled = false;
      }
    }
    if (!dirty) return;
    const neighbour = (x: number, z: number) => live.get(x + ',' + z)?.data.segments ?? 0;
    for (const { id, ix, iz } of wanted) {
      const { mesh, data } = live.get(id)!;
      stitchHighland(data, [
        neighbour(ix, iz - 1),
        neighbour(ix, iz + 1),
        neighbour(ix - 1, iz),
        neighbour(ix + 1, iz),
      ]);
      const geo = mesh.geometry;
      geo.getAttribute('position').needsUpdate = true;
      geo.computeBoundingSphere();
    }
    populate();
  }
  return {
    update,
    get count() {
      return live.size;
    },
    heightAt(x: number, z: number) {
      const { tile, xHalf, z0 } = HIGHLANDS;
      const entry = live.get(Math.floor((x + xHalf) / tile) + ',' + Math.floor((z - z0) / tile));
      return entry ? tileSurfaceY(entry.data, x, z) : 0;
    },
    dispose() {
      disposed = true;
      for (const id of live.keys()) remove(id);
      for (const obj of [trees, rocks]) {
        obj.removeFromParent();
        obj.dispose();
        obj.geometry.dispose();
      }
      sea.removeFromParent();
      sea.geometry.dispose();
      sea.material.dispose();
      grain.dispose();
      ground.dispose();
      scenery.dispose();
    },
  };
}
