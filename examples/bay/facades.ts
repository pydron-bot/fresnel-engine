import * as T from 'three/webgpu';
import type { SceneDocument, SceneNode } from '../../src/experimental/scene';
import { lift } from './district';

function tile(bytes: Uint8Array, n: number, colour = true) {
  const texture = new T.DataTexture(bytes, n, n);
  if (colour) texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

// Four metres square, staggered joint lines and chipped edges. Derive both maps
// from the same height field so the grazing highlight follows the mortar line.
function ashlar(n: number) {
  const colour = new Uint8Array(n * n * 4);
  const normal = new Uint8Array(colour.length);
  const height = new Float32Array(n * n);
  function grain(x: number, y: number) {
    let a = Math.imul(x + 13, 0x27d4eb2d) ^ Math.imul(y + 7, 0x7382f45b);
    a = Math.imul(a ^ (a >>> 15), 0x85ebca6b);
    return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
  }
  for (let y = 0; y < n; y++) {
    const v = (12 * (y + 0.5)) / n;
    const row = Math.floor(v);
    for (let x = 0; x < n; x++) {
      const u = (6 * (x + 0.5)) / n + 0.5 * (row & 1);
      const noise = grain(x, y);
      const pitting = noise * noise;
      const block = grain(Math.floor(u) % 6, row);
      const seam = Math.min(2 * Math.abs(u - Math.round(u)), Math.abs(v - Math.round(v)));
      const edge = T.MathUtils.smoothstep(seam, 0.006 + pitting * 0.024, 0.09);
      const i = y * n + x;
      const tint = 148 + 60 * edge + block * 26 + noise * 20;
      colour.set([tint, tint - 3 * block, tint - 10 * block, 255], i * 4);
      height[i] = 0.008 * edge + 0.001 * noise + 0.003 * block;
    }
  }
  const h = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)];
  const dir = new T.Vector3();
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      dir.set(h(x - 1, y) - h(x + 1, y), h(x, y - 1) - h(x, y + 1), 8 / n).normalize();
      normal.set([128 + 127 * dir.x, 128 + 127 * dir.y, 128 + 127 * dir.z, 255], 4 * (y * n + x));
    }
  return { map: tile(colour, n), normalMap: tile(normal, n, false) };
}

// A 2x2 atlas. Glass picks up reflections from the district probe while a
// separate emission mask keeps unoccupied rooms and the furniture in shadow.
function interiors(size: number) {
  const n = 2 * size;
  const glass = new Uint8Array(n * n * 4);
  const emission = new Uint8Array(glass.length);
  for (let room = 0; room < 4; room++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const i = 4 * ((y + (room >> 1) * size) * n + x + (room % 2) * size);
        const v = (y + 0.5) / size;
        const u = room % 2 === 0 ? (x + 0.5) / size : 1 - (x + 0.5) / size;
        const edge = Math.min(u, 1 - u);
        const lamp = Math.max(0, 1 - 1.6 * Math.hypot(u - 0.32, v - 0.44));
        let b = 0.44 + 0.26 * v + lamp * lamp * 0.55;
        if (v > 0.88) b *= 0.69;
        // Framed seascape on the far wall.
        if (u > 0.52 && u < 0.84 && v > 0.48 && v < 0.79)
          b *=
            u < 0.55 || u > 0.81 || v < 0.51 || v > 0.76 ? 0.22 : v < 0.63 + Math.sin(u * 22) * 0.033 ? 0.55 : 1.3;
        // Side table, brass reading lamp and chair.
        if ((v < 0.2 && u < 0.48) || (u > 0.55 && v < 0.34 && u < 0.86) || v < 0.08) b *= 0.12;
        if (Math.abs(u - 0.32) < 0.018 && v > 0.19 && v < 0.4) b *= 0.17;
        if (v > 0.37 && v < 0.52 && Math.abs(u - 0.32) < 0.12 - (v - 0.37) * 0.3) b = 1.6;
        if (room === 3 && v > 0.17) b = 0.48 + 0.24 * Math.sin(v * 86);
        // Folded fabric pulled back at the tie. The silhouette varies by room.
        if (edge < (room === 1 ? 0.23 : 0.115) + (v - 0.34) ** 2 * 0.27)
          b = 0.36 + 0.19 * Math.sin((105 * edge) / (1 + (v - 0.34) ** 2)) + v * 0.19;
        if (Math.min(edge, v, 1 - v) < 0.044) b = 0.08;
        const tint = b * 0.83 + v * 0.19;
        glass.set([tint * 71, tint * 119, tint * 139, 255], i);
        if (room >= 2) b = 0;
        emission.set(
          [Math.min(255, 230 * b), Math.min(255, 159 * b), Math.min(255, (room ? 105 : 53) * b), 255],
          i,
        );
      }
  return { map: tile(glass, n), emissiveMap: tile(emission, n) };
}

export const facadeWall = (node: SceneNode) =>
  node.parent?.startsWith('Harbour Row ') && /^(Side|Rear wall|Upper storey|Lintel|Pillar)$/.test(node.name ?? '');

export function facades(
  scene: T.Scene,
  doc: SceneDocument,
  matrices: ReadonlyMap<string, T.Matrix4>,
  phone: boolean,
) {
  const stone = new T.MeshStandardMaterial({ ...ashlar(phone ? 128 : 256), vertexColors: true, roughness: 0.87 });
  const glass = new T.MeshStandardMaterial({
    ...interiors(phone ? 64 : 128),
    roughness: 0.21,
    metalness: 0.23,
    emissive: 0xffffff,
  });
  const walls: number[] = [],
    normals: number[] = [],
    colours: number[] = [],
    stoneUV: number[] = [],
    stoneIndex: number[] = [];
  const windows: number[] = [],
    paneUV: number[] = [],
    paneIndex: number[] = [];
  const cube = new T.BoxGeometry();
  const p = new T.Vector3(),
    n = new T.Vector3(),
    c = new T.Color();
  const basis = new T.Matrix3();
  function block(matrix: T.Matrix4, color: T.ColorRepresentation) {
    const start = walls.length / 3;
    c.set(color);
    basis.getNormalMatrix(matrix);
    for (let j = 0; j < cube.attributes.position.count; j++) {
      p.fromBufferAttribute(cube.attributes.position, j).applyMatrix4(matrix);
      n.fromBufferAttribute(cube.attributes.normal, j).applyMatrix3(basis).normalize();
      walls.push(p.x, p.y, p.z);
      normals.push(n.x, n.y, n.z);
      // World-space UVs keep the stone courses aligned across separate panels.
      const horizontal = Math.abs(n.y) > 0.9;
      stoneUV.push((horizontal ? p.x : p.x * n.z - p.z * n.x) / 4, (horizontal ? -p.z * n.y : p.y) / 4);
      const shade = 0.69 + 0.31 * T.MathUtils.smoothstep(p.y, 0, 2);
      colours.push(c.r * shade, c.g * shade, c.b * shade);
    }
    for (const idx of cube.index!.array) stoneIndex.push(start + idx);
  }
  // Decorative slats reuse the opaque batch and a small patch of a single stone.
  // Each leans out from the shutter so the dark gaps stay visible from the street.
  function slat(x: number, y: number, z: number, w: number, h: number, tint: number, depth: number) {
    const start = walls.length / 3;
    c.setHex(tint);
    n.set(0, depth, -h).normalize();
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      walls.push(x + (0.5 - u) * w, y + (v - 0.5) * h, z + v * depth);
      normals.push(n.x, n.y, n.z);
      stoneUV.push(0.048 + u * 0.065, 0.024 + v * 0.035);
      const shade = v ? 1 : 0.42;
      colours.push(c.r * shade, c.g * shade, c.b * shade);
    }
    stoneIndex.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  let count = 0;
  const panePosition = new T.Vector3();
  function pane(x: number, y: number, z: number, yaw: number, width: number, height: number) {
    const room = (count++ * 3 + 3 + Math.floor(y * 0.64)) % 4;
    const start = windows.length / 3;
    for (const [u, v] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const dx = (u - 0.5) * width;
      windows.push(x + Math.cos(yaw) * dx, y + (v - 0.5) * height, z - Math.sin(yaw) * dx);
      paneUV.push(((room % 2) + 0.012 + u * 0.976) / 2, ((room >> 1) + 0.012 + v * 0.976) / 2);
    }
    paneIndex.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  const trim = new T.Matrix4();
  const scale = new T.Vector3();
  for (const node of doc.nodes) {
    const matrix = matrices.get(node.id)!;
    if (facadeWall(node)) block(matrix, node.surface.color);
    if (node.name !== 'Pane' && node.name !== 'Glazing') continue;
    const { x, y, z } = panePosition.setFromMatrixPosition(matrix);
    if (node.name === 'Pane') {
      pane(x, y, z + 0.006, Math.PI, 1.09, 0.95);
      for (const side of [-1, 1]) {
        const center = x + side * 0.808;
        const rows = phone ? 8 : 12;
        for (let j = 0; j < rows; j++)
          slat(center, y - 0.24 + 1.4 * ((j + 0.5) / rows - 0.5), z - 0.121, 0.24, 1.12 / rows, 0x55827a, 0.038);
        for (const dy of [-0.91, 0.43]) slat(center, y + dy, z - 0.132, 0.273, 0.058, 0xc99355, 0.008);
        // Recessed painted panels below the glazing.
        slat(x + side * 0.272, y - 0.733, z - 0.009, 0.465, 0.376, 0x47727b, 0);
        slat(x + side * 0.272, y - 0.733, z - 0.016, 0.404, 0.308, 0x1c414d, 0);
      }
      // Segmental arch with a dropped keystone over each upper-floor opening.
      for (let j = -3; j <= 3; j++) {
        trim.makeRotationZ(-j * 0.121).scale(scale.set(0.204, j === 0 ? 0.24 : 0.161, 0.159));
        trim.setPosition(x + j * 0.207, y + 0.901 - 0.0129 * j * j, z - 0.031);
        block(trim, j === 0 ? 0xffe1ac : 0xfff6d7);
      }
    } else {
      for (const side of [-1, 1]) {
        for (let j = -2; j <= 2; j++)
          pane(x + j * 1.335, y, z + side * 3.038, side > 0 ? 0 : Math.PI, 1.312, 1.164);
        for (let j = -1; j <= 1; j++) pane(x + side * 3.538, y, z + j * 1.81, (side * Math.PI) / 2, 1.786, 1.164);
      }
    }
  }
  cube.dispose();
  function geometry(positions: number[], uv: number[], indices: number[]) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    return g;
  }
  const wallGeometry = geometry(walls, stoneUV, stoneIndex);
  wallGeometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  wallGeometry.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  const paneGeometry = geometry(windows, paneUV, paneIndex);
  paneGeometry.computeVertexNormals();
  const row = new T.Mesh(wallGeometry, stone);
  row.name = 'Harbour Row · limestone';
  row.castShadow = row.receiveShadow = true;
  const rooms = new T.Mesh(paneGeometry, glass);
  rooms.name = 'Harbour Row · rooms';
  row.position.y = rooms.position.y = lift;
  scene.add(row, rooms);
  return {
    update(day: number, rain: number) {
      stone.roughness = 0.87 - 0.24 * rain;
      glass.roughness = 0.21 + 0.12 * rain;
      glass.emissiveIntensity = 0.02 + (1 - day) * 2.4;
    },
    dispose() {
      scene.remove(row, rooms);
      for (const item of [
        stone.map!,
        stone.normalMap!,
        glass.map!,
        glass.emissiveMap!,
        stone,
        glass,
        wallGeometry,
        paneGeometry,
      ])
        item.dispose();
    },
  };
}
