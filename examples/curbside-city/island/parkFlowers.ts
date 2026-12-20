import * as T from 'three/webgpu';
import { addWorldLight, type CityMapFile } from '../../../src/kits/urban/index';

const turn = 2 * Math.PI;

// A complete annulus is shared by every park. Jitter the plants within staggered rows,
// keeping the path and centre of cityLotPark clear. The dark lower leaves shade the roots.
function flowerGeometry(seed: number, small: boolean) {
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const vertices: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const color = new T.Color();
  function vertex(x: number, y: number, z: number, tint: number, shade = 1) {
    color.setHex(tint).multiplyScalar(shade);
    // Pack RGBA8 to keep a four-byte stride on WebGPU.
    colors.push(Math.round(color.r * 255), Math.round(color.g * 255), Math.round(color.b * 255), 255);
    vertices.push(x, y, z);
    return vertices.length / 3 - 1;
  }
  const rows = small ? 5 : 7;
  for (let row = 0; row < rows; row++) {
    const ring = 2.54 + (2.12 * row) / (rows - 1);
    const count = Math.round((turn * ring) / (small ? 0.44 : 0.34));
    for (let i = 0; i < count; i++) {
      const angle = turn * ((i + rand() * 0.65) / count + row * 0.37);
      const radius = ring + (rand() - 0.5) * 0.16;
      const x = Math.cos(angle) * radius,
        z = Math.sin(angle) * radius;
      const size = 0.76 + rand() * 0.24;
      const h = size * (0.35 + 0.14 * Math.sin((Math.PI * row) / (rows - 1)) + rand() * 0.1);
      const root = vertex(x, 0, z, 0x253417);
      const phase = rand() * turn;
      // Lanceolate leaves, each a pair of triangles with a common root.
      const leaves = i % 2 ? 5 : 6;
      for (let j = 0; j < leaves; j++) {
        const a = phase + (turn * j) / leaves + rand() * 0.3;
        const u = Math.cos(a) * size,
          v = Math.sin(a) * size;
        const tip = (0.22 + 0.48 * rand()) * h;
        const left = vertex(x + u * 0.13 - v * 0.095, tip * 0.77, z + v * 0.13 + u * 0.095, 0x507832);
        const right = vertex(x + u * 0.13 + v * 0.095, tip * 0.77, z + v * 0.13 - u * 0.095, 0x316540);
        const end = vertex(x + u * 0.25, tip, z + v * 0.25, 0x92ba4a, 0.65 + rand() * 0.35);
        indices.push(root, left, right, left, end, right);
      }
      if (rand() < 0.15) continue;
      const cx = x + Math.cos(phase) * 0.09,
        cz = z + Math.sin(phase) * 0.09;
      // Crossed stem faces stay visible from the side.
      for (const side of [-1, 1]) {
        const stem = vertex(cx - 0.012, h, cz - side * 0.01, 0x619335);
        indices.push(root, stem, vertex(cx + 0.012, h, cz + side * 0.01, 0x619335));
      }
      // Drifts of warm and cool colours weave around the ring.
      const arc = Math.sin(angle * 5 + ring * 1.6) + rand() * 0.54;
      const tint = arc > 1 ? 0xffedc9 : arc > 0.35 ? 0xffb323 : arc > -0.6 ? 0xff4660 : 0xbe79ed;
      const disc = vertex(cx, h + 0.02, cz, 0xffbd35);
      const start = disc + 1;
      for (let j = 0; j < 5; j++) {
        const a = phase + (turn * j) / 5;
        const u = Math.cos(a) * size,
          v = Math.sin(a) * size;
        const tip = h + rand() * 0.04;
        const inner = vertex(cx + u * 0.038, h, cz + v * 0.038, tint, 0.66);
        const outer = vertex(cx + u * 0.12, tip, cz + v * 0.12, tint);
        const edge = vertex(cx + u * 0.065 - v * 0.093, tip + 0.02, cz + v * 0.065 + u * 0.093, tint);
        const next = j === 4 ? start : inner + 3;
        indices.push(disc, next, inner, inner, edge, outer, inner, next, edge);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new T.Uint8BufferAttribute(colors, 4, true));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** One opaque draw for the nearest bed. Stock parks are at least 64 m apart. */
export function parkFlowers(map: CityMapFile, small: boolean) {
  const beds: { x: number; z: number; yaw: number }[] = [];
  for (const s of map.surfaces) {
    if (s.kind !== 'park' || s.poly.length !== 4) continue;
    const xs = s.poly.map((p) => p[0]),
      zs = s.poly.map((p) => p[1]);
    const x0 = Math.min(...xs),
      z0 = Math.min(...zs),
      x1 = Math.max(...xs),
      z1 = Math.max(...zs);
    // Irregular or narrow custom parks keep the clipped ground shader.
    if (
      x1 - x0 < 11.2 ||
      z1 - z0 < 11.2 ||
      s.poly.some(([x, z]) => (x !== x0 && x !== x1) || (z !== z0 && z !== z1))
    )
      continue;
    beds.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, yaw: turn * (s.seed ?? 0) });
  }
  if (!beds.length) return null;
  const material = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.91, side: T.DoubleSide });
  material.name = 'curbside-park-flowers';
  addWorldLight(material);
  const mesh = new T.Mesh(flowerGeometry(map.seed, small), material);
  mesh.name = 'park-flowers';
  mesh.receiveShadow = true;
  mesh.visible = false;
  return {
    mesh,
    update(x: number, z: number) {
      let nearest,
        distance = 31 * 31;
      for (const bed of beds) {
        const dx = x - bed.x,
          dz = z - bed.z;
        const d = dx * dx + dz * dz;
        if (d < distance) {
          nearest = bed;
          distance = d;
        }
      }
      mesh.visible = !!nearest;
      if (!nearest) return;
      mesh.position.set(nearest.x, 0.058, nearest.z);
      mesh.rotation.y = nearest.yaw;
      mesh.scale.y = Math.max(0.01, 1 - T.MathUtils.smoothstep(Math.sqrt(distance), 21, 31));
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
