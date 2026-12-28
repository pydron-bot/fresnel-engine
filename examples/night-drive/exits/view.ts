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
      const mat = new T.MeshBasicMaterial({ side: T.DoubleSide, vertexColors: true, map });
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
    return { group, dispose, update };
  } catch (e) {
    dispose();
    for (const result of painted) if (result.status === 'fulfilled') result.value.close();
    throw e;
  }
}
