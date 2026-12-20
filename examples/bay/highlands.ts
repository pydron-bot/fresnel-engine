import { fir, firMap, meadow, outcrop, ridgeMap, shadeField } from './ridgeDetail';
import * as T from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  length,
  mix,
  normalLocal,
  positionWorld,
  smoothstep,
  texture,
  vec2,
  vec3,
  uniform,
} from 'three/tsl';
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
  // World-space textures stay aligned as tile edges are restitched and LODs change.
  const grain = ridgeMap(phone);
  const shade = shadeField(phone);
  const contact = texture(shade.map, positionWorld.xz.sub(uniform(shade.origin)).div(shade.span)).r;
  const uv = positionWorld.xz.add(vec2(0.37, 0.23).mul(positionWorld.y));
  const broad = texture(grain, uv.mul(0.017)).r,
    detail = texture(grain, uv.mul(0.17));
  const variation = broad.mul(0.62).add(detail.g.mul(0.38));
  const slope = smoothstep(0.11, 0.34, normalLocal.y.oneMinus().add(broad.sub(0.5).mul(0.25)));
  const snow = smoothstep(108, 120, positionWorld.y.add(variation.sub(0.5).mul(39)).sub(slope.mul(6)));
  const stratum = texture(
    grain,
    vec2(positionWorld.x.add(positionWorld.z.mul(0.45)), positionWorld.y.mul(1.45)).mul(0.052),
  ).b;
  const stone = vec3(0.243, 0.218, 0.185).mul(stratum.mul(0.74).add(0.21).add(broad.mul(0.82)));
  const soil = attribute('color', 'vec3').mul(mix(vec3(0.49, 0.53, 0.56), vec3(1.74, 1.25, 0.9), variation));
  const base = mix(soil, stone, slope.mul(0.91)).mul(contact).mul(detail.a.mul(0.47).add(0.75));
  ground.colorNode = mix(mix(base, vec3(0.83, 0.91, 0.98), snow), vec3(0.38, 0.51, 0.59), haze.mul(0.9));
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
  const atlas = firMap(phone);
  const firMat = new T.MeshLambertNodeMaterial({ map: atlas, alphaTest: 0.37, side: T.DoubleSide });
  firMat.maskNode = distance.lessThan(355);
  const trees = new T.InstancedMesh(fir(phone ? 2 : 3, false), firMat, 4 * profile.treesPerTile);
  const rocks = new T.InstancedMesh(new T.OctahedronGeometry(1), scenery, 4 * profile.rocksPerTile);
  trees.name = 'Highland pines';
  rocks.name = 'Highland scree';
  const near = new T.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: T.DoubleSide });
  const branch = new T.InstancedMesh(fir(phone ? 4 : 6, true), firMat, phone ? 38 : 62);
  const slabs = new T.InstancedMesh(outcrop(), near, phone ? 16 : 24);
  const grass = meadow(phone);
  branch.name = 'Highland firs';
  slabs.name = 'Highland outcrops';
  const batches = [trees, rocks, branch, slabs];
  scene.add(...batches, grass.mesh);
  const matrix = new T.Matrix4(),
    scale = new T.Vector3(),
    tone = new T.Color();
  const pine = new T.Color(0x2d695c),
    sage = new T.Color(0x97a546);
  const front: T.Vector3 = new T.Vector3(Infinity, 0, 0);
  function populate(eye: T.Vector3) {
    front.copy(eye);
    shade.reset(eye);
    for (const group of batches) group.count = 0;
    const neighbours: {
      x: number;
      y: number;
      z: number;
      size: number;
      tint: number;
      distance: number;
      rock: boolean;
    }[] = [];
    for (const { data, vegetation: v } of live.values()) {
      if (!v) continue;
      for (let i = 0; i < v.treeCount; i++) {
        const offset = i * 5,
          x = v.trees[offset],
          z = v.trees[offset + 2],
          h = v.trees[offset + 3];
        const y = tileSurfaceY(data, x, z);
        neighbours.push({
          x,
          y,
          z,
          size: h,
          tint: v.trees[offset + 4],
          distance: (eye.x - x) ** 2 + (eye.z - z) ** 2,
          rock: false,
        });
      }
      for (let i = 0; i < v.rockCount; i++) {
        const offset = i * 5,
          x = v.rocks[offset],
          z = v.rocks[offset + 2],
          size = v.rocks[offset + 3];
        const y = tileSurfaceY(data, x, z);
        neighbours.push({
          x,
          y,
          z,
          size,
          tint: v.rocks[offset + 4],
          distance: (eye.x - x) ** 2 + (eye.z - z) ** 2,
          rock: true,
        });
      }
    }
    neighbours.sort((a, b) => a.distance - b.distance);
    for (const { x, y, z, size, tint, distance, rock } of neighbours) {
      const close = rock ? slabs : branch;
      const detailed = distance < (phone ? 62 : 82) ** 2 && close.count < close.instanceMatrix.count;
      const target = detailed ? close : rock ? rocks : trees;
      if (rock) {
        matrix
          .makeRotationY(tint)
          .scale(scale.set(size, size * 0.9, size * 0.57))
          .setPosition(x, y, z);
        tone.setHex(0x878075).multiplyScalar(0.7 + size * 0.075);
      } else {
        const width = size * (0.145 + tint * 0.097);
        matrix
          .makeRotationY(x * 1.17 + z * 3.2)
          .scale(scale.set(width, size, width))
          .setPosition(x, y, z);
        tone.lerpColors(pine, sage, tint);
      }
      shade.stamp(x, z, rock ? size * 1.65 : size * 0.34);
      target.setMatrixAt(target.count, matrix);
      target.setColorAt(target.count++, tone);
    }
    for (const obj of batches) {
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
  const lastGrass = new T.Vector3(Infinity, 0, 0);
  function heightAt(x: number, z: number) {
    const { tile, xHalf, z0 } = HIGHLANDS;
    const entry = live.get(Math.floor((x + xHalf) / tile) + ',' + Math.floor((z - z0) / tile));
    return entry ? tileSurfaceY(entry.data, x, z) : 0;
  }
  function update(eye: T.Vector3) {
    if (disposed) return;
    sea.position.set(eye.x, -1.15, eye.z);
    sea.visible = Math.hypot(eye.x, eye.z) > 90;
    if (lastGrass.distanceToSquared(eye) > 0.25) {
      grass.fill(eye, heightAt);
      lastGrass.copy(eye);
    }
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
    if (!dirty) {
      if (Math.hypot(eye.x - front.x, eye.z - front.z) > 7) populate(eye);
      return;
    }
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
    populate(eye);
    grass.fill(eye, heightAt);
  }
  return {
    update,
    get count() {
      return live.size;
    },
    heightAt,
    dispose() {
      disposed = true;
      for (const id of live.keys()) remove(id);
      for (const obj of [...batches, grass.mesh]) {
        obj.removeFromParent();
        obj.dispose();
        obj.geometry.dispose();
      }
      sea.removeFromParent();
      sea.geometry.dispose();
      sea.material.dispose();
      grain.dispose();
      grass.mesh.material.dispose();
      near.dispose();
      atlas.dispose();
      shade.map.dispose();
      firMat.dispose();
      ground.dispose();
      scenery.dispose();
    },
  };
}
