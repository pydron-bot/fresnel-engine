import * as T from 'three/webgpu';
import {
  attribute,
  positionLocal,
  texture,
  uniform,
  uv,
  vec3,
  mix,
  sin,
  vec2,
  normalMap,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import { library } from './cluster';
import { buildWind } from '../../webgpu/foliage/wind';
import { buildOctImpostor } from '../../webgpu/foliage/impostor';
import type { DesignedTree } from './grow';

/** Lazy cluster and bark textures. Use 256 px on phone, 512 px on high. Dispose after the last grove. */
export function treeMaps(high = false) {
  return library(high);
}

/** World position in metres, yaw in radians and a positive uniform scale. */
export interface Plant {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}
const noBoat = new T.Vector4();
const seasons = [0xb6cf92, 0xdddcc8, 0xe68640, 0xafc0c8];

/** Batch trees by design and distance. Copies placements. Tree meshes and maps remain owned by the caller.
 * Add group at the origin. Await warm before play. Omit distant pictures with distant=false to save atlas memory.
 * Call update before each render with camera, seconds elapsed, wind strength and season (spring 0 to winter 3).
 * Level -1 follows the camera. Levels 0–3 force near, middle, far mesh or picture. Dispose after use. */
export function grove(
  groups: { tree: DesignedTree; plants: Plant[] }[],
  maps: ReturnType<typeof treeMaps>,
  distant = true,
) {
  for (const { plants } of groups) {
    for (const p of plants) {
      if (![p.x, p.y, p.z, p.yaw, p.scale].every(Number.isFinite) || p.scale <= 0)
        throw Error('Each tree needs a finite placement and positive scale.');
    }
  }
  const group = new T.Group(),
    wind = buildWind();
  const batches = groups.map(({ tree, plants: input }) => {
    const plants = input.map((p) => ({ ...p }));
    const { shape } = tree,
      capacity = plants.length;
    const { wood, normal, leaves } = maps.get(shape);
    const mat = new T.MeshStandardNodeMaterial({ side: T.DoubleSide, roughness: 0.9, alphaTest: 0.38 });
    const foliage = attribute<'vec4'>('aFoliage', 'vec4'),
      leaf = foliage.x;
    const base = texture(wood, uv()),
      sprig = texture(leaves, uv());
    const tint = uniform(new T.Color()),
      presence = uniform(1);
    const waving = wind.windAt(vec2(positionLocal.x, positionLocal.z));
    const sway = foliage.y
      .pow(2)
      .mul(Math.min(0.35, shape.height * 0.04))
      .add(foliage.z.mul(0.065))
      .add(foliage.x.mul(sin(wind.uTime.mul(6).add(positionLocal.x.mul(7))).mul(0.035)));
    // The local position already includes the instance transform. Preserve each tree’s planting.
    mat.positionNode = positionLocal.add(
      vec3(waving.x, 0, waving.y)
        .mul(sway)
        .mul(wind.uStrength.clamp(0, Math.min(1, shape.height * 0.35))),
    );
    mat.colorNode = mix(base.rgb, sprig.rgb.mul(tint), leaf).mul(attribute<'vec3'>('color', 'vec3'));
    mat.opacityNode = mix(base.a, sprig.a.mul(presence), leaf);
    // Both faces of a cluster follow the crown, even where its folds turn away from the eye.
    // Three's NormalMapNode declaration omits the TSL vector extensions.
    const barkNormal = normalMap(texture(normal, uv()).xyz, vec2(0.35)) as unknown as typeof normalView;
    mat.normalNode = mix(barkNormal, normalView, leaf);
    const transmission = normalView.dot(positionViewDirection).abs().oneMinus().mul(0.23).add(0.08);
    mat.emissiveNode = sprig.rgb.mul(tint).mul(transmission).mul(foliage.w).mul(leaf);
    const tiers = tree.lod.map((geometry) => {
      const mesh = new T.InstancedMesh(geometry, mat, capacity);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      group.add(mesh);
      return mesh;
    });
    const box = tree.lod[0].boundingBox!,
      centerY = (box.min.y + box.max.y) * 0.5;
    const radius = Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z), box.max.y - centerY);
    const far = distant
      ? buildOctImpostor({
          name: shape.recipe.preset,
          sourceGeo: tree.lod[1],
          leafMap: leaves,
          barkMap: wood,
          radius,
          centerY,
          bleedColor: 0x45653b,
          wind,
          maxInstances: capacity,
          deciduous: !shape.evergreen,
        })
      : undefined;
    let sprite: T.Mesh | undefined;
    if (far) {
      sprite = new T.Mesh(far.geometry, far.material);
      sprite.frustumCulled = false;
      group.add(sprite);
    }
    const matrices = plants.map((p) =>
      new T.Matrix4().makeRotationY(p.yaw).scale(new T.Vector3().setScalar(p.scale)).setPosition(p.x, p.y, p.z),
    );
    return { shape, tiers, mat, plants, matrices, far, sprite, tint, presence, tris: tree.triangles };
  });
  let time = 0;
  function update(camera: T.Camera, dt: number, strength: number, season: number, level = -1) {
    if (
      !Number.isInteger(level) ||
      level < -1 ||
      level > 3 ||
      !Number.isInteger(season) ||
      season < 0 ||
      season > 3 ||
      !Number.isFinite(dt) ||
      !Number.isFinite(strength)
    )
      throw Error('Check detail, season, time and wind.');
    time += dt;
    wind.update(dt, time, strength, camera, noBoat);
    let draws = 0,
      triangles = 0;
    const counts = [0, 0, 0, 0];
    for (const { shape, plants, matrices, tiers, tint, presence, far, sprite, tris } of batches) {
      tint.value.setHex(seasons[shape.evergreen ? 1 : season]);
      presence.value = season === 3 && !shape.evergreen ? 0 : 1;
      if (far) {
        far.uSeasonTint.value.copy(tint.value);
        far.uLeafPresence.value = presence.value;
        far.geometry.instanceCount = 0;
      }
      for (const t of tiers) t.count = 0;
      for (let i = 0; i < plants.length; i++) {
        const p = plants[i],
          eye = camera.position;
        const distance = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z) / (p.scale * shape.height);
        const l =
          level < 0
            ? distance < 2.6
              ? 0
              : distance < 5
                ? 1
                : distance < 9 || !far
                  ? 2
                  : 3
            : Math.min(level, far ? 3 : 2);
        counts[l]++;
        if (l === 3 && far) {
          const j = far.geometry.instanceCount++;
          far.poseAttr.setXYZW(j, p.x, p.y, p.z, p.scale);
          far.metaAttr.setXYZW(j, p.yaw, 1, (i * 0.618) % 1, p.scale);
          triangles += 2;
        } else {
          const m = tiers[l];
          m.setMatrixAt(m.count++, matrices[i]);
          triangles += tris[l];
        }
      }
      if (far && sprite) {
        sprite.visible = far.geometry.instanceCount > 0;
        far.poseAttr.needsUpdate = far.metaAttr.needsUpdate = true;
        if (sprite.visible) draws++;
      }
      for (const t of tiers) {
        t.visible = t.count > 0;
        if (t.visible) {
          draws++;
          t.instanceMatrix.needsUpdate = true;
        }
      }
    }
    return { draws, triangles, counts };
  }
  return {
    group,
    update,
    async warm(renderer: T.WebGPURenderer, scene: T.Scene, camera: T.Camera) {
      for (const b of batches) {
        b.far?.bake(renderer);
        if (b.sprite) b.sprite.visible = true;
        for (const t of b.tiers) t.visible = true;
      }
      await renderer.compileAsync(scene, camera);
      // Empty batches can be skipped by a renderer. Prime each actual draw before starting the game.
      for (let level = 0; level < (distant ? 4 : 3); level++) {
        update(camera, 0, 0, 1, level);
        renderer.render(scene, camera);
      }
      update(camera, 0, 0, 1);
    },
    dispose() {
      for (const b of batches) {
        for (const m of b.tiers) m.dispose();
        b.mat.dispose();
        b.far?.dispose();
      }
      wind.dispose();
      group.clear();
      group.removeFromParent();
    },
  };
}
