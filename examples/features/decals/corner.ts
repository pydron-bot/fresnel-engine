import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A loading door at the corner of a wharf. Work in metres, including texture scale.
// Batch parts by finish so a tap on a slat or the kerb finds its actual face.
export function corner(targets: T.Group, road: T.Material, paving: T.Material, brick: T.Material, stucco: T.Material) {
  const parts = new Map<T.Material, T.BufferGeometry[]>();
  const iron = new T.MeshStandardNodeMaterial({ color: 0x29343c, roughness: 0.52, metalness: 0.39 });
  const zinc = new T.MeshStandardNodeMaterial({ color: 0x849494, roughness: 0.61, metalness: 0.32 });
  const shutter = new T.MeshStandardNodeMaterial({ color: 0x35666b, roughness: 0.55, metalness: 0.16 });
  const trim = new T.MeshStandardNodeMaterial({ color: 0xceaa6c, roughness: 0.72 });
  function block(m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const g = new T.BoxGeometry(w, h, d).translate(x, y, z);
    const { position: p, normal: n, uv } = g.attributes;
    const tile = m === brick ? 2.4 : m === paving ? 4 : 3;
    for (let i = 0; i < p.count; i++) {
      const u = Math.abs(n.getX(i)) > 0.5 ? -p.getZ(i) : p.getX(i);
      const v = Math.abs(n.getY(i)) > 0.5 ? -p.getZ(i) : p.getY(i);
      uv.setXY(i, u / tile, v / tile);
    }
    if (!parts.has(m)) parts.set(m, []);
    parts.get(m)!.push(g);
  }
  block(road, 0, -0.1, 0, 32, 0.2, 32);
  block(paving, -6, 0.098, -6.23, 12, 0.196, 10);
  block(paving, 1, 0.098, -6.23, 2, 0.196, 10);
  for (let x = -11.5; x <= 1.5; x++) block(paving, x, 0.11, -1.115, 0.993, 0.22, 0.23);
  for (let z = -1.5; z > -11; z--) block(paving, 2.115, 0.11, z, 0.23, 0.22, 0.993);
  block(brick, -6, 3.1, -3.4, 12, 6.2, 0.4);
  block(stucco, -0.2, 3.1, -7.3, 0.4, 6.2, 7.4);
  block(stucco, -6, 0.35, -3.175, 12, 0.3, 0.05);
  block(iron, -6, 3.62, -3.12, 12, 0.12, 0.18);
  block(paving, -6, 3.74, -3.1, 12, 0.16, 0.27);
  // Raised sill and a shallow tread, guides, roller housing and louvres.
  block(paving, -4.24, 0.27, -2.69, 3.62, 0.15, 1.02);
  block(paving, -4.24, 0.42, -2.94, 3.48, 0.15, 0.52);
  block(iron, -4.24, 1.84, -3.122, 3.22, 2.72, 0.12);
  for (let i = 0; i < 23; i++) block(shutter, -4.24, 0.56 + i * 0.112, -3.048, 3.08, 0.104, 0.046);
  for (const x of [-5.85, -2.63]) block(zinc, x, 1.86, -3.07, 0.105, 2.8, 0.17);
  block(iron, -4.24, 3.24, -3.04, 3.48, 0.26, 0.34);
  block(zinc, -4.24, 0.54, -3, 3.12, 0.09, 0.1);
  block(trim, -4.24, 0.85, -2.98, 0.34, 0.044, 0.06);
  // Side window reveals and transoms.
  for (const z of [-5.48, -8.16]) {
    block(iron, 0.009, 2.35, z, 0.025, 1.44, 1.72);
    for (let j = -1; j < 2; j++) block(shutter, 0.03, 2.35, z + 0.54 * j, 0.04, 1.32, 0.491);
    block(zinc, 0.066, 2.51, z, 0.073, 0.055, 1.72);
    block(paving, 0.09, 1.58, z, 0.22, 0.12, 1.89);
  }
  block(iron, -2.23, 3, -3.102, 0.122, 5.65, 0.14);
  for (const y of [0.45, 1.91, 3.33, 4.9]) block(zinc, -2.23, y, -3.092, 0.194, 0.074, 0.18);
  // Catch basin at the gutter and a flush inspection cover.
  block(iron, -0.65, 0.006, -0.76, 0.82, 0.012, 0.43);
  for (let i = -5; i <= 5; i++) block(zinc, -0.65 + i * 0.07, 0.016, -0.76, 0.026, 0.011, 0.36);
  for (const z of [-0.946, -0.574]) block(zinc, -0.65, 0.016, z, 0.78, 0.011, 0.035);
  for (const [m, pieces] of parts) {
    const mesh = new T.Mesh(mergeGeometries(pieces), m);
    for (const piece of pieces) piece.dispose();
    mesh.castShadow = m !== road;
    mesh.receiveShadow = true;
    targets.add(mesh);
  }
}

export function passingVan() {
  const van = new T.Group();
  van.name = 'passing-van';
  van.userData.isMover = true;
  const blue = new T.MeshStandardNodeMaterial({ color: 0x3d738d, roughness: 0.32, metalness: 0.26 });
  const panel = new T.MeshStandardNodeMaterial({ color: 0xd8d5bb, roughness: 0.62 });
  const black = new T.MeshStandardNodeMaterial({ color: 0x232730, roughness: 0.8 });
  const glass = new T.MeshStandardNodeMaterial({ color: 0x233545, roughness: 0.23 });
  function part(g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) {
    const mesh = new T.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    van.add(mesh);
    return mesh;
  }
  part(new T.BoxGeometry(1.84, 0.65, 4.1), blue, 0, 0.74, 0);
  part(new T.BoxGeometry(1.79, 1.16, 2.36), panel, 0, 1.63, -0.85);
  part(new T.BoxGeometry(1.68, 0.86, 1.22), glass, 0, 1.44, 0.95);
  part(new T.BoxGeometry(1.78, 0.13, 1.3), blue, 0, 1.9, 0.95);
  part(new T.BoxGeometry(1.86, 0.15, 4.24), black, 0, 0.46, 0);
  for (const s of [-1, 1]) {
    part(new T.BoxGeometry(0.42, 0.16, 0.1), panel, 0.6 * s, 0.86, 2.04);
    for (const z of [-1.32, 1.32]) {
      part(new T.CylinderGeometry(0.39, 0.39, 0.24, 16), black, 0.88 * s, 0.39, z).rotation.z = Math.PI / 2;
      part(new T.CylinderGeometry(0.2, 0.2, 0.05, 12), panel, 1 * s, 0.39, z).rotation.z = Math.PI / 2;
    }
  }
  return van;
}
