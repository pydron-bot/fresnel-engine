import * as T from 'three/webgpu';
import { attribute, uv, vec2, vec3, uniform, texture, normalMap, mix, positionLocal } from 'three/tsl';
import type { Plant, treeMaps } from './grove';
import type { DesignedTree } from './grow';
import type { WindField } from '../../webgpu/foliage/wind';
import { raster } from './raster';

export function atlasSize(count: number, high: boolean) {
  const budget = (high ? 48 : 8) * 1024 ** 2,
    columns = high ? 16 : 8,
    rows = 2;
  let cell = high ? 128 : 64;
  while (cell > 8 && count * columns * rows * cell * cell * 8 > budget) cell /= 2;
  if (count * columns * rows * cell * cell * 8 > budget)
    throw Error('Too many different trees for the picture budget.');
  return { columns, rows, cell, bytes: columns * rows * cell * cell * 8 };
}

// Two pitched rings of azimuths. Retain CPU pixels for device recovery.
// The second image stores the local normal and a leaf mask for winter.
export function pictures(
  tree: DesignedTree,
  capacity: number,
  maps: ReturnType<typeof treeMaps>,
  wind: WindField,
  { columns, rows, cell, bytes }: ReturnType<typeof atlasSize>,
) {
  const g = tree.lod[0],
    box = g.boundingBox!,
    mid = (box.max.y + box.min.y) * 0.5;
  const extent =
    Math.max(
      box.max.y - box.min.y,
      2 * Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z)),
    ) * 1.14;
  function image(srgb: boolean) {
    const t = new T.DataTexture(new Uint8Array(bytes / 2), cell * columns, cell * rows);
    t.magFilter = t.minFilter = T.LinearFilter;
    if (srgb) t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  const paint = image(true),
    normal = image(false);
  const geometry = new T.PlaneGeometry(1, 1),
    material = new T.MeshStandardNodeMaterial({ alphaTest: 0.38, roughness: 0.9, side: T.DoubleSide });
  const offset = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(T.DynamicDrawUsage);
  const fade = new T.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('aDesignCell', offset);
  geometry.setAttribute('aDesignFade', fade);
  const mesh = new T.InstancedMesh(geometry, material, capacity);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  const at = attribute<'vec2'>('aDesignCell', 'vec2')
    .add(
      uv()
        .mul((cell - 1) / cell)
        .add(0.5 / cell),
    )
    .div(vec2(columns, rows));
  const col = texture(paint, at),
    n = texture(normal, at),
    tint = uniform(new T.Color()),
    presence = uniform(1);
  const waving = wind.windAt(vec2(positionLocal.x, positionLocal.z));
  material.positionNode = positionLocal.add(
    vec3(waving.x, 0, waving.y)
      .mul(uv().y.pow(2))
      .mul(Math.min(0.29, extent * 0.035))
      .mul(wind.uStrength.clamp(0, 1)),
  );
  material.colorNode = mix(col.rgb, col.rgb.mul(tint), n.a);
  material.normalNode = normalMap(n.xyz);
  material.emissiveNode = col.rgb.mul(0.14).mul(n.a).mul(tint);
  const opacity = col.a.mul(mix(1, presence, n.a));
  const matrix = new T.Matrix4(),
    q = new T.Quaternion(),
    position = new T.Vector3(),
    size = new T.Vector3(),
    rot = new T.Euler();
  let ready = false;
  return {
    mesh,
    opacity,
    tint,
    presence,
    bytes,
    *bake(force: boolean) {
      if (ready && !force) return;
      ready = false;
      for (let row = 0; row < rows; row++)
        for (let col = 0; col < columns; col++) {
          const { depth, rgb, surface } = raster(
            cell,
            g,
            (col * 2 * Math.PI) / columns,
            extent,
            mid,
            maps.get(tree.shape),
            row * 0.92,
          );
          const rgba = paint.image.data!,
            norm = normal.image.data!;
          for (let y = 0; y < cell; y++)
            for (let x = 0; x < cell; x++) {
              const i = y * cell + x,
                p = 4 * ((row * cell + y) * columns * cell + col * cell + x);
              let sample = i;
              // Bleed the closest silhouette colour into the first transparent pixel.
              if (depth[i] === -Infinity) {
                for (const j of [i - 1, i + 1, i - cell, i + cell])
                  if (depth[j] > -Infinity) {
                    sample = j;
                    break;
                  }
              }
              for (let k = 0; k < 3; k++) rgba[p + k] = rgb[sample * 3 + k];
              rgba[p + 3] = depth[i] > -Infinity ? 255 : 0;
              for (let k = 0; k < 4; k++) norm[p + k] = surface[sample * 4 + k];
            }
          yield;
        }
      paint.needsUpdate = normal.needsUpdate = true;
      ready = true;
    },
    put(p: Plant, camera: T.Camera, weight: number) {
      const i = mesh.count++,
        dx = camera.position.x - p.x,
        dz = camera.position.z - p.z;
      const yaw = Math.atan2(dx, dz);
      const pitch = Math.atan2(camera.position.y - p.y - p.scale * mid, Math.hypot(dx, dz));
      const col = Math.round(((yaw - p.yaw) * columns) / (2 * Math.PI));
      offset.setXY(i, ((col % columns) + columns) % columns, pitch > 0.46 ? 1 : 0);
      fade.setX(i, weight);
      position.set(p.x, p.y + p.scale * mid, p.z);
      size.setScalar(p.scale * extent);
      q.setFromEuler(rot.set(-pitch, yaw, 0, 'YXZ'));
      mesh.setMatrixAt(i, matrix.compose(position, q, size));
    },
    flush() {
      mesh.visible = !!mesh.count;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = offset.needsUpdate = fade.needsUpdate = true;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      paint.dispose();
      normal.dispose();
    },
  };
}
