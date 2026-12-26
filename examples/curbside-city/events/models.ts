/**
 * The things events bring with them, each one geometry with its colours in the vertices: a light aircraft, a shipping
 * container, a film camera, an ostrich and her legs. Built here rather than loaded, so an event never waits for a file.
 * +z is forwards, y = 0 is the ground, metres.
 */
import type { Steps } from '../../../src/core/steps';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tint = new THREE.Color();
const turn = new THREE.Euler();
const quat = new THREE.Quaternion();
const one = new THREE.Vector3(1, 1, 1);
const place = new THREE.Matrix4();

/** Parts put together: each placed, turned (radians, YXZ) and coloured. */
class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    flat.applyMatrix4(place.compose(new THREE.Vector3(x, y, z), quat.setFromEuler(turn.set(rx, ry, rz, 'YXZ')), one));
    const n = flat.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    tint.set(color);
    for (let i = 0; i < n; i++) tint.toArray(c, i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.parts.push(flat);
    return this;
  }

  box(color: number, w: number, h: number, l: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, l), color, x, y, z, rx, ry, rz);
  }

  rod(color: number, r: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sides = 8, top = r): this {
    return this.add(new THREE.CylinderGeometry(top, r, h, sides), color, x, y, z, rx, ry, rz);
  }

  /** A body of revolution lying along z: radius and place of each ring, squashed `wide` × `tall`. */
  hull(color: number, rings: readonly (readonly [z: number, r: number])[], x: number, y: number, z: number, wide = 1, tall = 1, sides = 12, rx = 0, ry = 0): this {
    const g = new THREE.LatheGeometry(rings.map(([at, r]) => new THREE.Vector2(r, at)), sides);
    g.rotateX(Math.PI / 2);
    g.scale(wide, tall, 1);
    return this.add(g, color, x, y, z, rx, ry);
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    g.computeBoundingSphere();
    return g;
  }
}

const STEEL = 0x8d949c, DARK = 0x23262b, RUBBER = 0x17181a, WHITE = 0xf3f1ea, RED = 0xc62f2b, ORANGE = 0xf0701c, WOOD = 0xa9764a;

function crate(): THREE.BufferGeometry {
  const k = new Kit().box(0x9c6b41, 0.92, 0.92, 0.92, 0, 0.48, 0);
  for (const s of [-1, 1]) {
    for (const y of [0.07, 0.89]) {
      k.box(0xc08d5c, 0.98, 0.11, 0.05, 0, y, s * 0.47).box(0xc08d5c, 0.05, 0.11, 0.98, s * 0.47, y, 0);
    }
    for (const t of [-1, 1]) k.box(0xb9834f, 0.11, 0.8, 0.05, t * 0.43, 0.48, s * 0.47).box(0xb9834f, 0.05, 0.8, 0.11, s * 0.47, 0.48, t * 0.43);
    k.box(0xb9834f, 0.09, 1.05, 0.04, 0, 0.48, s * 0.47, 0, 0, s * 0.72);
  }
  return k.build();
}

function barrel(): THREE.BufferGeometry {
  const k = new Kit();
  k.add(new THREE.LatheGeometry([[0, 0], [0.29, 0], [0.3, 0.03], [0.285, 0.06], [0.285, 0.29], [0.305, 0.32], [0.285, 0.35], [0.285, 0.57], [0.305, 0.6], [0.285, 0.63], [0.285, 0.84], [0.3, 0.87], [0.29, 0.9], [0, 0.885]].map(([r, y]) => new THREE.Vector2(r, y)), 14), 0xffffff);
  return k.rod(STEEL, 0.045, 0.03, 0.17, 0.9, 0).build();
}

/** A twenty-foot container: ribbed sides, corner posts, doors with their bars. */
function container(): THREE.BufferGeometry {
  const W = 2.44, H = 2.59, L = 6.06;
  const k = new Kit().box(0xffffff, W - 0.14, H - 0.2, L - 0.14, 0, H / 2, 0);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) k.box(0xdddddd, 0.17, H, 0.17, s * (W / 2 - 0.085), H / 2, t * (L / 2 - 0.085));
    k.box(0xdddddd, 0.12, 0.16, L, s * (W / 2 - 0.06), 0.08, 0).box(0xdddddd, 0.12, 0.12, L, s * (W / 2 - 0.06), H - 0.06, 0);
    k.box(0xdddddd, W, 0.16, 0.12, 0, 0.08, s * (L / 2 - 0.06)).box(0xdddddd, W, 0.12, 0.12, 0, H - 0.06, s * (L / 2 - 0.06));
    for (let i = 0; i < 19; i++) k.box(i % 2 ? 0xe8e8e8 : 0xf6f6f6, 0.08, H - 0.32, 0.17, s * (W / 2 - 0.055), H / 2, (i - 9) * 0.295);
  }
  for (const x of [-0.82, -0.32, 0.32, 0.82]) k.rod(STEEL, 0.022, H - 0.25, x, H / 2, L / 2 + 0.03, 0, 0, 0, 6).box(STEEL, 0.05, 0.05, 0.12, x, 1.05, L / 2 + 0.05);
  k.box(0x555555, 0.03, H - 0.3, 0.04, 0, H / 2, L / 2 - 0.02).box(WHITE, 0.62, 0.3, 0.01, 0.62, H - 0.5, L / 2 - 0.06);
  return k.build();
}

/** A striped trestle with a lamp on top. */
function trestle(): THREE.BufferGeometry {
  const k = new Kit();
  for (const s of [-1, 1]) {
    k.box(WHITE, 0.06, 1.06, 0.05, s * 0.78, 0.52, 0.15, -0.28).box(WHITE, 0.06, 1.06, 0.05, s * 0.78, 0.52, -0.15, 0.28);
  }
  for (const y of [0.92, 0.6]) for (let i = 0; i < 8; i++) k.box(i % 2 ? RED : WHITE, 0.25, 0.2, 0.04, (i - 3.5) * 0.25, y, y > 0.8 ? 0.06 : 0.14);
  return k.rod(0xffc13d, 0.08, 0.14, 0.78, 1.12, 0, 0, 0, 0, 10).build();
}

/** A board on legs: road closed. */
function sign(): THREE.BufferGeometry {
  const k = new Kit().box(DARK, 0.05, 1.5, 0.05, -0.42, 0.75, -0.03).box(DARK, 0.05, 1.5, 0.05, 0.42, 0.75, -0.03);
  k.add(new THREE.CylinderGeometry(0.42, 0.42, 0.03, 24), RED, 0, 1.5, 0.02, Math.PI / 2).add(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 24), WHITE, 0, 1.5, 0.025, Math.PI / 2);
  return k.box(RED, 0.5, 0.1, 0.05, 0, 1.5, 0.03).box(0xf5c518, 1, 0.36, 0.03, 0, 0.85, 0.01).box(DARK, 0.84, 0.05, 0.035, 0, 0.92, 0.012).box(DARK, 0.6, 0.05, 0.035, 0, 0.8, 0.012).build();
}

/** A board outside a shop. */
function pavementBoard(): THREE.BufferGeometry {
  return new Kit().box(0x2d3a32, 0.56, 0.9, 0.04, 0, 0.47, 0.14, -0.26).box(0x2d3a32, 0.56, 0.9, 0.04, 0, 0.47, -0.14, 0.26)
    .box(WOOD, 0.62, 0.05, 0.08, 0, 0.92, 0).box(WHITE, 0.36, 0.05, 0.02, 0, 0.68, 0.115, -0.26).box(0xf3d36b, 0.42, 0.04, 0.02, 0, 0.55, 0.15, -0.26).box(WHITE, 0.3, 0.04, 0.02, 0, 0.44, 0.18, -0.26).build();
}

function filmCamera(): THREE.BufferGeometry {
  const k = new Kit();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.rod(DARK, 0.022, 1.32, Math.sin(a) * 0.27, 0.62, Math.cos(a) * 0.27, -Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4, 6);
  }
  k.rod(STEEL, 0.05, 0.14, 0, 1.22, 0).box(DARK, 0.2, 0.26, 0.5, 0, 1.42, 0).box(0x3a3f46, 0.16, 0.16, 0.18, 0, 1.42, 0.33);
  k.rod(DARK, 0.085, 0.24, 0, 1.42, 0.5, Math.PI / 2, 0, 0, 12, 0.07).box(DARK, 0.3, 0.2, 0.05, 0, 1.44, 0.63);
  for (const z of [-0.1, 0.16]) k.rod(DARK, 0.15, 0.07, 0, 1.68, z, 0, 0, Math.PI / 2, 14);
  return k.box(0x6fb7e8, 0.02, 0.1, 0.15, 0.13, 1.48, -0.16).box(DARK, 0.04, 0.05, 0.34, -0.12, 1.33, -0.36, 0.3).build();
}

/** A film light on its stand. */
function filmLight(): THREE.BufferGeometry {
  const k = new Kit().rod(STEEL, 0.03, 2.5, 0, 1.25, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.rod(DARK, 0.02, 0.8, Math.sin(a) * 0.3, 0.16, Math.cos(a) * 0.3, -Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, 6);
  }
  k.box(DARK, 0.86, 0.6, 0.18, 0, 2.62, 0, 0.18).box(0xfff6dc, 0.78, 0.52, 0.03, 0, 2.61, 0.1, 0.18);
  for (const s of [-1, 1]) k.box(DARK, 0.03, 0.6, 0.3, s * 0.5, 2.6, 0.2, 0.18, s * 0.5).box(DARK, 0.86, 0.03, 0.3, 0, 2.62 + s * 0.34, 0.2, 0.18 - s * 0.5);
  return k.build();
}

/** A high-wing light aircraft, propeller apart (`propeller`). */
function plane(): THREE.BufferGeometry {
  const BLUE = 0x2563a8, GLASS = 0x2c4152;
  const k = new Kit().hull(WHITE, [[-4.1, 0.02], [-4, 0.12], [-2.2, 0.34], [-0.7, 0.58], [0.5, 0.64], [1.35, 0.6], [2.15, 0.5], [2.5, 0.4], [2.56, 0.05]], 0, 1.35, 0, 0.95, 1.06, 16);
  k.hull(BLUE, [[-3.9, 0.02], [-3.9, 0.15], [0.2, 0.6], [2.1, 0.53], [2.2, 0.02]], 0, 1.3, 0, 0.985, 0.3, 16);
  // The cabin: glass all round under the wing.
  k.box(GLASS, 1.04, 0.52, 1.5, 0, 1.94, 0.15).box(GLASS, 0.98, 0.5, 0.05, 0, 1.86, 1.05, 0.72).box(GLASS, 0.8, 0.4, 0.05, 0, 1.86, -0.85, -0.85);
  for (const s of [-1, 1]) {
    for (const z of [0.88, 0.12, -0.6]) k.box(WHITE, 0.05, 0.54, 0.07, s * 0.53, 1.94, z);
    k.box(WHITE, 5.4, 0.13, 1.45, s * 2.75, 2.28, 0.25, 0, 0, s * 0.026).box(WHITE, 5.3, 0.07, 0.4, s * 2.75, 2.28, -0.62, 0.05, 0, s * 0.026);
    k.box(BLUE, 0.9, 0.15, 1.5, s * 4.95, 2.34, 0.23, 0, 0, s * 0.026).rod(STEEL, 0.035, 2.35, s * 1.55, 1.72, 0.3, 0, 0, -s * 1.1);
    k.rod(STEEL, 0.045, 1.1, s * 0.85, 0.72, 0.1, 0, 0, s * 0.95).rod(RUBBER, 0.26, 0.16, s * 1.22, 0.28, 0.1, 0, 0, Math.PI / 2, 16);
    k.box(WHITE, 0.2, 0.2, 0.7, s * 1.22, 0.42, 0.06).box(WHITE, 1.55, 0.07, 0.85, s * 0.86, 1.5, -3.75).box(BLUE, 0.35, 0.08, 0.86, s * 1.5, 1.5, -3.75);
  }
  k.box(WHITE, 0.09, 1.25, 0.95, 0, 2.1, -3.82, -0.35).box(BLUE, 0.1, 0.45, 0.8, 0, 2.55, -4.02, -0.35).rod(STEEL, 0.04, 0.8, 0, 0.62, 2.1, 0.12).rod(RUBBER, 0.21, 0.14, 0, 0.22, 2.16, 0, 0, Math.PI / 2, 16);
  for (const s of [-1, 1]) k.box(DARK, 0.22, 0.12, 0.05, s * 0.22, 1.42, 2.46);
  return k.build();
}

function propeller(): THREE.BufferGeometry {
  const k = new Kit().hull(RED, [[-0.05, 0.17], [0.05, 0.16], [0.22, 0.09], [0.3, 0.01]], 0, 0, 0, 1, 1, 12);
  for (const s of [-1, 1]) k.box(DARK, 0.13, 0.86, 0.035, 0, s * 0.5, 0.05, 0, s * 0.35).box(0xf5c518, 0.12, 0.1, 0.037, 0, s * 0.9, 0.05, 0, s * 0.35);
  return k.build();
}

/** An ostrich without her legs: they are `ostrichLeg`, hung from the hip. */
function ostrich(): THREE.BufferGeometry {
  const PLUME = 0x2a2522, SKIN = 0xd8a58e;
  const k = new Kit().hull(PLUME, [[-0.62, 0.04], [-0.5, 0.2], [-0.15, 0.4], [0.2, 0.4], [0.48, 0.24], [0.6, 0.08]], 0, 1.32, 0, 0.92, 1, 14, -0.12);
  for (const s of [-1, 1]) {
    k.hull(0x37302c, [[-0.55, 0.05], [-0.2, 0.26], [0.25, 0.22], [0.42, 0.05]], s * 0.27, 1.4, 0, 0.5, 1, 10, -0.16);
    for (let i = 0; i < 3; i++) k.hull(WHITE, [[-0.34, 0.02], [-0.16, 0.1], [0.12, 0.05]], s * (0.2 - i * 0.05), 1.25 + i * 0.1, -0.5 - i * 0.05, 0.6, 1, 7, 0.5 + i * 0.14);
  }
  for (let i = 0; i < 4; i++) k.hull(i % 2 ? WHITE : 0xe4ded2, [[-0.38, 0.02], [-0.2, 0.12], [0.1, 0.06]], (i - 1.5) * 0.12, 1.55, -0.6, 0.7, 1, 7, -0.5);
  // Neck in three joints, a small flat head and a wide bill.
  k.rod(SKIN, 0.09, 0.5, 0, 1.66, 0.6, 0.5, 0, 0, 9, 0.062).rod(SKIN, 0.062, 0.45, 0, 2.06, 0.74, 0.12, 0, 0, 9, 0.052).rod(SKIN, 0.052, 0.4, 0, 2.44, 0.75, -0.1, 0, 0, 9, 0.056);
  k.hull(SKIN, [[-0.12, 0.02], [-0.06, 0.085], [0.05, 0.08], [0.13, 0.05]], 0, 2.66, 0.77, 1, 0.9, 9).box(0xc9854f, 0.1, 0.035, 0.18, 0, 2.63, 0.94).box(0xb57442, 0.09, 0.025, 0.16, 0, 2.6, 0.92);
  for (const s of [-1, 1]) k.add(new THREE.SphereGeometry(0.026, 8, 6), 0x0c0a09, s * 0.078, 2.69, 0.81);
  return k.build();
}

function ostrichLeg(): THREE.BufferGeometry {
  const SKIN = 0xd8a58e;
  return new Kit().rod(SKIN, 0.07, 0.58, 0, -0.26, 0.05, -0.18, 0, 0, 9, 0.14).rod(SKIN, 0.035, 0.62, 0, -0.84, 0.05, 0.2, 0, 0, 7, 0.05)
    .box(0xb98a74, 0.09, 0.06, 0.26, 0, -1.15, 0.1).box(0x4a3a33, 0.05, 0.04, 0.08, 0, -1.15, 0.26).build();
}

function duck(): THREE.BufferGeometry {
  const k = new Kit().hull(0xffffff, [[-0.24, 0.02], [-0.17, 0.07], [0, 0.12], [0.13, 0.09], [0.2, 0.02]], 0, 0.14, 0, 0.9, 0.85, 10, -0.12);
  k.rod(0xffffff, 0.045, 0.14, 0, 0.27, 0.15, 0.25, 0, 0, 8, 0.036).add(new THREE.SphereGeometry(0.058, 10, 8), 0xffffff, 0, 0.36, 0.18).box(0xef9a22, 0.05, 0.02, 0.085, 0, 0.345, 0.255);
  for (const s of [-1, 1]) k.box(0xef9a22, 0.045, 0.015, 0.075, s * 0.045, 0.01, 0.02).rod(0xef9a22, 0.01, 0.07, s * 0.045, 0.045, 0).add(new THREE.SphereGeometry(0.011, 6, 4), DARK, s * 0.045, 0.375, 0.215);
  return k.build();
}

/** On the ground, a dozen at a time: as few faces as still make a pigeon. */
function pigeon(): THREE.BufferGeometry {
  const k = new Kit().hull(0xffffff, [[-0.17, 0.015], [-0.08, 0.05], [0.03, 0.065], [0.1, 0.03]], 0, 0.1, 0, 0.9, 0.9, 6, -0.2);
  k.add(new THREE.OctahedronGeometry(0.034, 0), 0x6d7f8c, 0, 0.2, 0.115).box(0xd9a34a, 0.012, 0.012, 0.03, 0, 0.196, 0.155);
  for (const s of [-1, 1]) k.box(0x9aa2ab, 0.014, 0.05, 0.15, s * 0.056, 0.115, -0.03, -0.15);
  return k.box(0xc9705a, 0.05, 0.06, 0.012, 0, 0.03, 0.01).build();
}

/** The same bird in the air, wings out: scaled up and down it beats them. */
function pigeonUp(): THREE.BufferGeometry {
  const k = new Kit().hull(0xffffff, [[-0.18, 0.02], [-0.06, 0.05], [0.05, 0.05], [0.14, 0.02]], 0, 0, 0, 0.9, 0.9, 5);
  for (const s of [-1, 1]) k.box(0xdfe3e6, 0.24, 0.012, 0.13, s * 0.15, 0.07, 0, 0, 0, s * 0.5).box(0x8f979f, 0.14, 0.01, 0.09, s * 0.31, 0.14, -0.02, 0, 0, s * 0.3);
  return k.build();
}

/** Up, in the hand: `y = 0` is the hand. */
function umbrella(): THREE.BufferGeometry {
  const k = new Kit().rod(DARK, 0.011, 1.0, 0, 0.42, 0, 0, 0, 0, 5);
  const dome = new THREE.SphereGeometry(0.66, 8, 4, 0, Math.PI * 2, 0, 1.02);
  dome.scale(1, 0.72, 1);
  k.add(dome, 0xffffff, 0, 0.42, 0);
  const under = new THREE.SphereGeometry(0.645, 8, 3, 0, Math.PI * 2, 0, 1.02);
  under.scale(-1, 0.7, 1);
  return k.add(under, 0x9a9a9a, 0, 0.42, 0).rod(STEEL, 0.008, 0.1, 0, 0.94, 0, 0, 0, 0, 5).rod(WOOD, 0.017, 0.12, 0, -0.06, 0, 0, 0, 0, 6).build();
}

/** Split off a mountain: a ball of flats, the same every time. */
function rock(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.84 + 0.3 * Math.abs(Math.sin(x * 9.1 + 1.3) * Math.cos(z * 7.7 + y * 5.1));
    p.setXYZ(i, x * k, y * k * 0.86, z * k);
  }
  g.computeVertexNormals();
  return new Kit().add(g, 0xffffff, 0, 0.32, 0).build();
}

/** A heap of snow, or of anything tipped out. */
function heap(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const k = 1 + 0.16 * Math.sin(x * 11 + z * 4) + 0.12 * Math.cos(z * 13 - x * 5);
    p.setXYZ(i, x * k, p.getY(i) * (0.9 + 0.25 * Math.sin(x * 9 + z * 6)), z * k);
  }
  g.computeVertexNormals();
  return new Kit().add(g, 0xffffff).build();
}

function holdall(): THREE.BufferGeometry {
  const k = new Kit().hull(0x2f3a2c, [[-0.36, 0.02], [-0.34, 0.16], [0.34, 0.16], [0.36, 0.02]], 0, 0.17, 0, 1, 1, 10);
  for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(0.12, 0.014, 5, 10, Math.PI), DARK, s * 0.07, 0.31, 0, 0, Math.PI / 2);
  return k.box(0x7ec07a, 0.12, 0.05, 0.2, 0, 0.33, 0.08, 0.2, 0.3).box(0x9ad394, 0.12, 0.04, 0.2, 0.04, 0.34, -0.1, -0.1, 0.8).build();
}

/** What a street musician plays: a guitar, its middle at the hand. */
function guitar(): THREE.BufferGeometry {
  const k = new Kit().rod(0xc98638, 0.2, 0.09, 0, 0, 0, Math.PI / 2, 0, 0, 14).rod(0xc98638, 0.155, 0.09, 0, 0.23, 0, Math.PI / 2, 0, 0, 14).rod(DARK, 0.055, 0.092, 0, 0.12, 0, Math.PI / 2, 0, 0, 10);
  return k.box(0x5b3a21, 0.055, 0.6, 0.04, 0, 0.6, 0.02).box(0x3b2413, 0.085, 0.15, 0.035, 0, 0.95, 0.01).build();
}

/** Balloons on their strings, the knot at y = 0. */
function balloons(): THREE.BufferGeometry {
  const k = new Kit();
  const colours = [0xe8413c, 0xf6c22e, 0x3aa1e0, 0x4db566, 0xf07ab2, 0xffffff];
  colours.forEach((c, i) => {
    const a = (i / 6) * Math.PI * 2, r = i % 2 ? 0.34 : 0.2, y = 1.35 + (i % 3) * 0.24;
    const b = new THREE.SphereGeometry(0.2, 10, 8);
    b.scale(1, 1.18, 1);
    k.add(b, c, Math.sin(a) * r, y, Math.cos(a) * r).rod(0xdddddd, 0.004, y, Math.sin(a) * r * 0.5, y / 2 - 0.1, Math.cos(a) * r * 0.5, Math.cos(a) * r * 0.5, 0, -Math.sin(a) * r * 0.5, 3);
  });
  return k.build();
}

/** A float's deck, to sit on a truck's bed: skirts, steps and an arch of stars. */
function carnivalFloat(): THREE.BufferGeometry {
  const k = new Kit().box(0xffffff, 2.3, 0.14, 4.6, 0, 0, 0);
  for (let i = 0; i < 12; i++) for (const s of [-1, 1]) k.box([0xe8413c, 0xf6c22e, 0x3aa1e0][i % 3], 0.04, 0.62, 0.38, s * 1.17, -0.28, (i - 5.5) * 0.385);
  k.box(0xf6c22e, 1.7, 0.4, 1.4, 0, 0.26, -1.2).box(0xe8413c, 1.1, 0.4, 0.9, 0, 0.66, -1.35);
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    k.box([0xe8413c, 0xf6c22e, 0x3aa1e0, 0x4db566][i % 4], 0.34, 0.34, 0.12, Math.cos(a) * 1.05, 0.1 + Math.sin(a) * 2.3, 1.95, 0, 0, a);
  }
  return k.build();
}

/** A finishing arch over a road. */
function arch(): THREE.BufferGeometry {
  const k = new Kit();
  for (const s of [-1, 1]) {
    k.box(0x1d5fa8, 0.5, 4.4, 0.5, s * 5.1, 2.2, 0).box(WHITE, 0.52, 0.3, 0.52, s * 5.1, 1.1, 0).box(WHITE, 0.52, 0.3, 0.52, s * 5.1, 2.9, 0).box(DARK, 0.9, 0.16, 0.9, s * 5.1, 0.08, 0);
  }
  k.box(0x1d5fa8, 10.7, 0.95, 0.42, 0, 4.55, 0);
  for (let i = 0; i < 26; i++) for (let j = 0; j < 2; j++) k.box((i + j) % 2 ? DARK : WHITE, 0.32, 0.26, 0.44, (i - 12.5) * 0.32, 4.42 + j * 0.26, 0);
  return k.build();
}

/** A quay crane's spreader on its four ropes. */
function spreader(): THREE.BufferGeometry {
  const k = new Kit().box(0xf5b81c, 2.3, 0.22, 0.5, 0, 0, 0).box(0xf5b81c, 0.4, 0.26, 5.8, 0, 0.02, 0);
  for (const z of [-2.8, 2.8]) k.box(0xe0a412, 2.4, 0.2, 0.24, 0, -0.02, z);
  for (const x of [-0.7, 0.7]) for (const z of [-1.2, 1.2]) k.rod(DARK, 0.02, 30, x, 15, z, 0, 0, 0, 4);
  return k.build();
}

/** Twelve metres of somebody's money: a raked cabin, a teak deck, rails. y = 0 is the waterline. */
function yacht(): THREE.BufferGeometry {
  const plan = new THREE.Shape();
  plan.moveTo(-1.5, -5.6);
  plan.lineTo(1.5, -5.6);
  plan.bezierCurveTo(1.95, -1, 1.7, 3.4, 0, 6.4);
  plan.bezierCurveTo(-1.7, 3.4, -1.95, -1, -1.5, -5.6);
  const hull = (deep: number, taper: number) => new THREE.ExtrudeGeometry(plan, { depth: deep, bevelEnabled: true, bevelThickness: taper, bevelSize: 0.34, bevelOffset: -0.34, bevelSegments: 2, curveSegments: 9, steps: 1 });
  // Laid flat: its outline runs along z, its depth up.
  const k = new Kit().add(hull(0.5, 0.75), WHITE, 0, 1.25, 0, Math.PI / 2).add(hull(0.02, 0.04), 0x24385c, 0, 0.62, 0, Math.PI / 2).add(new THREE.ExtrudeGeometry(plan, { depth: 0.05, bevelEnabled: false, curveSegments: 9 }), 0xb98652, 0, 1.36, 0, Math.PI / 2);
  k.box(WHITE, 2.5, 0.95, 5.2, 0, 1.85, -0.7).box(0x1b2a36, 2.56, 0.42, 4.4, 0, 1.98, -0.9).box(0x1b2a36, 2.2, 0.08, 1.35, 0, 2.02, 2.2, 0.85).box(WHITE, 2.7, 0.12, 5, 0, 2.38, -1);
  k.box(WHITE, 1.7, 0.6, 1.6, 0, 2.72, -1.7).box(0x1b2a36, 1.5, 0.05, 0.7, 0, 2.95, -0.75, 0.7).box(0xf7ecd2, 1.9, 0.36, 0.7, 0, 1.55, -4.6);
  for (const s of [-1, 1]) { k.rod(STEEL, 0.025, 5.4, s * 1.42, 2.02, 2.1, Math.PI / 2, s * -0.2); for (const z of [0, 1.4, 2.8, 4.2]) k.rod(STEEL, 0.02, 0.66, s * (1.66 - z * 0.13), 1.7, z); }
  return k.rod(STEEL, 0.03, 1.9, 0, 3.7, -2.2).build();
}

/** A stack from the band's own van: two cones and a horn. */
function speaker(): THREE.BufferGeometry {
  const k = new Kit().box(DARK, 1.1, 2.1, 0.9, 0, 1.05, 0);
  for (const y of [0.55, 1.3]) k.rod(RUBBER, 0.4, 0.05, 0, y, 0.46, Math.PI / 2, 0, 0, 14).rod(STEEL, 0.13, 0.07, 0, y, 0.47, Math.PI / 2, 0, 0, 10);
  return k.box(STEEL, 0.8, 0.2, 0.04, 0, 1.87, 0.46).build();
}

const BUILDERS = {
  yacht, speaker,
  box: () => new THREE.BoxGeometry(1, 1, 1),
  cone: () => new Kit().add(new THREE.ConeGeometry(0.17, 0.66, 12), ORANGE, 0, 0.37, 0).add(new THREE.CylinderGeometry(0.105, 0.138, 0.13, 12), WHITE, 0, 0.4, 0).box(0x2a2a2a, 0.42, 0.05, 0.42, 0, 0.025, 0).build(),
  ball: () => { const k = new Kit().add(new THREE.IcosahedronGeometry(0.15, 1), WHITE, 0, 0, 0); for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) k.box(DARK, 0.09, 0.09, 0.09, x * 0.1, y * 0.1, z * 0.1); return k.build(); },
  crate, barrel, container, trestle, sign, board: pavementBoard, camera: filmCamera, light: filmLight, plane, propeller,
  ostrich, ostrichLeg, duck, umbrella, rock, heap, bag: holdall, guitar, balloons, float: carnivalFloat, arch, spreader, pigeon, pigeonUp,
} as const;

export type ModelKind = keyof typeof BUILDERS;

/** How many of each may be out at once. */
export const MODEL_CAP: Readonly<Record<ModelKind, number>> = {
  yacht: 1, speaker: 4,
  box: 90, ball: 1, cone: 28, crate: 16, barrel: 14, container: 3, trestle: 10, sign: 4, board: 8, camera: 2, light: 3, plane: 1, propeller: 1,
  ostrich: 2, ostrichLeg: 4, duck: 9, umbrella: 36, rock: 22, heap: 18, bag: 20, guitar: 2, balloons: 8, float: 3, arch: 1, spreader: 1, pigeon: 24, pigeonUp: 24,
};
/** Big enough to need a shadow. */
export const CASTS: ReadonlySet<ModelKind> = new Set(['yacht', 'container', 'plane', 'ostrich', 'float', 'arch', 'crate', 'barrel', 'rock']);

/** The geometry of `kind`, with colours in its vertices. */
export function buildModel(kind: ModelKind): THREE.BufferGeometry {
  const g = BUILDERS[kind]();
  if (!g.hasAttribute('color')) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
  return g.index ? g.toNonIndexed() : g;
}

/** Every kind's, one a step. */
export function* eventModelSteps(): Steps<Map<ModelKind, THREE.BufferGeometry>> {
  const made = new Map<ModelKind, THREE.BufferGeometry>();
  for (const kind of Object.keys(MODEL_CAP) as ModelKind[]) {
    made.set(kind, buildModel(kind));
    yield 'events: what stands about';
  }
  return made;
}
