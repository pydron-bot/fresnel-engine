import * as T from 'three/webgpu';
import { TileStream } from '../../src/experimental/tileStream';

type Tree = [number, number, number, number];
// Keep the existing instance counts. Taper the crown in irregular whorls and
// use a darker underside on each skirt to suggest shade without a shadow pass.
function crown(sides: number, near: boolean) {
  const geometry = new T.ConeGeometry(1, 1, sides, near ? 2 : 1);
  const pos = geometry.getAttribute('position');
  const rgb = new T.BufferAttribute(new Float32Array(pos.count * 3), 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i),
      x = pos.getX(i),
      z = pos.getZ(i);
    const a = Math.atan2(x, z);
    const branch = 0.5 + 0.5 * Math.cos(Math.round((a * sides) / (2 * Math.PI)) * 2.62);
    const scale = 1 - (y < 0 ? 0.25 : 0.1) * branch;
    pos.setXYZ(i, x * scale, y - 0.12 * (0.5 - y) * branch, z * scale);
    const light = 0.83 + 0.57 * y + 0.16 * branch;
    rgb.setXYZ(i, light * 0.94, light, light * 0.88);
  }
  geometry.setAttribute('color', rgb);
  geometry.computeVertexNormals();
  return geometry;
}
export function forest(scene: T.Scene, phone: boolean) {
  const cells = Array.from({ length: 18 }, (_, i) => ({
    id: (i % 6) + '-' + Math.floor(i / 6),
    x: -75 + 30 * (i % 6),
    z: 12 + 24 * Math.floor(i / 6),
  })).filter((c) => Math.abs(c.x) > 30 || c.z > 24);
  const groups = new Map<string, T.InstancedMesh[]>();
  const trunks = new T.CylinderGeometry(0.07, 0.12, 1, 6);
  const needles = [crown(phone ? 8 : 12, true), crown(6, false)];
  const bark = new T.MeshStandardMaterial({ color: 0x633924 }),
    green = new T.MeshStandardMaterial({ roughness: 0.92, vertexColors: true });
  const tones = [0x305e48, 0x509765, 0x275650, 0x77a050, 0x427451].map((c) => new T.Color(c));
  const transform = new T.Matrix4(),
    dimensions = new T.Vector3();
  const stream = new TileStream<Tree[]>({
    capacity: phone ? 9 : 16,
    concurrency: phone ? 2 : 4,
    async load(id, signal) {
      const response = await fetch(new URL('../bay-cells/' + id + '.json', document.baseURI), { signal });
      if (!response.ok) throw Error('Missing cell ' + id);
      const data: unknown = await response.json();
      if (
        !Array.isArray(data) ||
        data.length > 100 ||
        !data.every(
          (t) => Array.isArray(t) && t.length === 4 && t.every(Number.isFinite) && t[2] > 0 && tones[t[3]],
        )
      )
        throw Error('Invalid forest cell');
      return data;
    },
    mount(id, data, lod) {
      const layers = lod ? 1 : 3;
      const tree = new T.InstancedMesh(needles[lod], green, data.length * layers);
      const stem = new T.InstancedMesh(trunks, bark, data.length);
      data.forEach(([x, z, h, c], i) => {
        stem.setMatrixAt(i, transform.makeScale(h * 0.3, h * 0.54, h * 0.3).setPosition(x, h * 0.27, z));
        for (let j = 0; j < layers; j++) {
          const w = h * (0.23 - 0.041 * j);
          tree.setMatrixAt(
            i * layers + j,
            transform
              .makeRotationY(x * 3.7 + z * 2.1 + j * 1.2)
              .scale(dimensions.set(w, h * (lod ? 0.87 : 0.48), w))
              .setPosition(x, h * (lod ? 0.565 : 0.39 + 0.18 * j), z),
          );
          tree.setColorAt(i * layers + j, tones[c]);
        }
      });
      tree.castShadow = !phone && !lod;
      tree.receiveShadow = true;
      const objects = lod ? [tree] : [tree, stem];
      if (lod) stem.dispose();
      groups.set(id, objects);
      scene.add(...objects);
    },
    unmount(id) {
      for (const m of groups.get(id) ?? []) {
        m.removeFromParent();
        m.dispose();
      }
      groups.delete(id);
    },
  });
  const far = phone ? 85 : 120;
  return {
    get count() {
      return stream.count;
    },
    update(eye: T.Vector3, near = phone ? 32 : 52) {
      const wanted = cells
        .map(({ id, x, z }) => ({ id, d: Math.hypot(x - eye.x, z - eye.z) }))
        .filter((c) => c.d < far)
        .sort((a, b) => a.d - b.d)
        .map(({ id, d }) => ({ id, lod: d < near ? 0 : 1 }));
      stream.update(wanted, phone ? 1 : 2);
    },
    dispose() {
      stream.dispose();
      for (const item of [green, bark, trunks, ...needles]) item.dispose();
    },
  };
}
