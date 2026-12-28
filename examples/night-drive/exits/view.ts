import * as T from 'three/webgpu';
import type { Vec3d } from '../contract';
import { signFace, type signPainter } from '../ads';
import type { Place } from './site';

// A 4-metre tile. Grain, expansion joints, brick bonds and clapboard laps
// repeat across faces in metres, independent of the size of a building.
function finish(key: string) {
  const size = 256,
    data = new Uint8Array(size * size * 4);
  let seed = 214;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const course = Math.floor(y / 6),
        seam = (x + 8 * (course % 2)) % 16;
      let k = 234 + rand() * 21;
      if (key === 'brick')
        k =
          seam === 0 || y % 6 === 0
            ? 244
            : 149 + 26 * Math.sin(course * 12 + Math.floor((x + 8 * (course % 2)) / 16)) + rand() * 34;
      if (key === 'asphalt') k = 127 + rand() * 117 + 11 * Math.sin(x * 0.098) * Math.cos(y * 0.049);
      if (key === 'concrete') k = x === 0 || y === 0 ? 101 : 175 + rand() * 71;
      if (key === 'siding') k = y % 12 === 0 ? 91 : 237 - (y % 12) * 4;
      data.set([k, k, k, 255], (y * size + x) * 4);
    }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipMapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export async function placeView(p: Place, painter: ReturnType<typeof signPainter>) {
  const group = new T.Group(),
    cleanup: Array<() => void> = [];
  function dispose() {
    group.removeFromParent();
    for (const release of cleanup.splice(0)) release();
    group.clear();
  }
  function update(origin: Vec3d) {
    group.position.set(p.origin[0] - origin[0], p.origin[1] - origin[1], p.origin[2] - origin[2]);
  }
  const painted = await Promise.allSettled(p.signs.map((sign) => painter.draw(sign.ad)));
  try {
    for (const part of p.meshes) {
      const geo = new T.BufferGeometry();
      for (const [name, buf, size] of [
        ['position', part.positions, 3],
        ['normal', part.normals, 3],
        ['uv', part.uvs, 2],
        ['color', part.colors, 3],
      ] as const)
        if (buf) geo.setAttribute(name, new T.BufferAttribute(buf, size));
      if (part.indices) geo.setIndex(new T.BufferAttribute(part.indices, 1));
      const map = ['brick', 'asphalt', 'concrete', 'siding'].includes(part.material)
        ? finish(part.material)
        : null;
      const mat = new T.MeshBasicMaterial({
        side: T.DoubleSide,
        vertexColors: true,
        map,
        transparent: part.material === 'glazing',
        opacity: part.material === 'glazing' ? 0.145 : 1,
        depthWrite: part.material !== 'glazing',
      });
      mat.forceSinglePass = true;
      const mesh = new T.Mesh(geo, mat);
      mesh.name = part.id;
      group.add(mesh);
      cleanup.push(() => {
        geo.dispose();
        map?.dispose();
        mat.dispose();
      });
    }
    for (const [i, sign] of p.signs.entries()) {
      const result = painted[i];
      if (result.status === 'rejected') throw result.reason;
      const face = signFace(sign.ad, result.value);
      face.mesh.position.set(...sign.position);
      face.mesh.rotation.y = sign.yaw;
      group.add(face.mesh);
      cleanup.push(face.dispose);
    }
    if (p.lights.length) {
      const glow = scatter(p);
      group.add(glow.mesh);
      cleanup.push(glow.dispose);
    }
    return { group, dispose, update };
  } catch (e) {
    dispose();
    for (const result of painted) if (result.status === 'fulfilled') result.value.close();
    throw e;
  }
}

/** Night scatter for static fixtures, batched into a single, depth-tested draw. */
function scatter(p: Place) {
  const xyz: number[] = [],
    rgb: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  for (const {
    position: [x, y, z],
    kind,
    color,
  } of p.lights) {
    const radius = kind === 'pole' ? 2.7 : kind === 'canopy' ? 3.4 : 1.3;
    for (const angle of [0, Math.PI / 2]) {
      const n = xyz.length / 3;
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        xyz.push(x + radius * u * Math.cos(angle), y + v * radius, z + radius * u * Math.sin(angle));
        rgb.push(...color);
        uv.push((u + 1) / 2, (v + 1) / 2);
      }
      indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  }
  const geometry = new T.BufferGeometry();
  for (const [key, values] of [
    ['position', xyz],
    ['color', rgb],
    ['uv', uv],
  ] as const)
    geometry.setAttribute(key, new T.Float32BufferAttribute(values, key === 'uv' ? 2 : 3));
  geometry.setIndex(indices);
  const data = new Uint8Array(64 * 64 * 4);
  for (let i = 0; i < 4096; i++) {
    const r = Math.hypot((i % 64) - 31.5, Math.floor(i / 64) - 31.5) / 32;
    data.set([255, 255, 255, Math.round(87 * Math.max(0, 1 - r) ** 4)], i * 4);
  }
  const map = new T.DataTexture(data, 64, 64);
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  const material = new T.MeshBasicMaterial({
    map,
    vertexColors: true,
    side: T.DoubleSide,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
  });
  material.forceSinglePass = true;
  return {
    mesh: new T.Mesh(geometry, material),
    dispose() {
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
