/** What the animation page shows: a car one can get into, somebody in a jacket, and a yard. */
import * as THREE from 'three/webgpu';
import { float, fract, min, mix, mx_noise_float, positionWorld, smoothstep, step, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildHumanoid, buildHumanoidRig, mergeRigidParts, type HumanoidAsset, type HumanoidSlot } from '../../../src/assets/humanoid/index';
import { CAR } from './visit';

const X = 0.86, SILL = 0.3, BELT = 0.93;
/** The door opening, from the seat back to the hinge. */
const BACK = CAR.hinge.z - CAR.door, FRONT = CAR.hinge.z;
/** The car's outline from the side, nose to tail: ahead, up. */
const TOP: [number, number][] = [[2.08, 0.34], [2.12, 0.56], [2.02, 0.7], [1.5, 0.83], [0.98, 0.93], [0.28, 1.49], [-0.2, 1.54], [-0.95, 1.5], [-1.62, 1.03], [-2.02, 0.98], [-2.1, 0.8], [-2.08, 0.34]];
const roofAt = (z: number): number => {
  const i = TOP.findIndex((p, k) => k > 0 && p[0] <= z), [a, b] = [TOP[i - 1], TOP[i]];
  return a[1] + ((b[1] - a[1]) * (a[0] - z)) / (a[0] - b[0]);
};

const plate = (shape: THREE.Shape, x: number, thick = 0.05): THREE.BufferGeometry =>
  new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 20 }).rotateY(-Math.PI / 2).translate(x + thick / 2, 0, 0);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
/** One geometry of many, with the same attributes. */
const join = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  return mergeGeometries(flat);
};

/** A side of the car with its arches; `open` leaves the doorway out. */
function side(open: boolean): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(2.08, SILL);
  for (const [z, y] of TOP.slice(1, -1)) s.lineTo(z, y - 0.02);
  s.lineTo(-2.08, SILL);
  s.lineTo(-1.72, SILL);
  s.absarc(-1.32, SILL, 0.4, Math.PI, 0, true);
  if (open) {
    s.lineTo(BACK, SILL);
    s.lineTo(BACK, roofAt(BACK) - 0.1);
    s.lineTo(0.24, roofAt(0.24) - 0.1);
    s.lineTo(FRONT, roofAt(FRONT) - 0.1);
    s.lineTo(FRONT, SILL);
  }
  s.lineTo(0.93, SILL);
  s.absarc(1.33, SILL, 0.4, Math.PI, 0, true);
  s.closePath();
  for (const w of windows(open)) s.holes.push(new THREE.Path(w));
  return s;
}

/** The side windows' outlines; the one in an open door goes with it. */
function windows(open: boolean): THREE.Vector2[][] {
  const pane = (a: number, b: number): THREE.Vector2[] => [
    new THREE.Vector2(a, BELT), new THREE.Vector2(b, BELT), new THREE.Vector2(b, roofAt(b) - 0.1),
    ...[0.24, -0.2, -0.95].filter((z) => z < b && z > a).map((z) => new THREE.Vector2(z, roofAt(z) - 0.1)), new THREE.Vector2(a, Math.max(BELT + 0.01, roofAt(a) - 0.1)),
  ];
  return open ? [pane(-1.5, BACK - 0.1)] : [pane(-1.5, BACK - 0.1), pane(BACK + 0.06, FRONT - 0.02)];
}

/** A strip of the skin from one side to the other, over some points of the outline. */
function skin(from: number, to: number, inset = 0): THREE.BufferGeometry {
  const across = 14, pos: number[] = [], index: number[] = [], pts = TOP.slice(from, to + 1);
  for (const [z, y] of pts) for (let i = 0; i <= across; i++) {
    const u = (i / across) * 2 - 1;
    pos.push(u * (X + 0.025 - inset), y - 0.055 * Math.abs(u) ** 5 - inset * 0.4 + 0.02 * (1 - u * u), z + 0.05 * (z > 1.9 ? 1 - u * u : z < -1.9 ? u * u - 1 : 0));
  }
  for (let r = 0; r < pts.length - 1; r++) for (let i = 0; i < across; i++) {
    const a = r * (across + 1) + i, b = a + across + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export interface Car {
  root: THREE.Group;
  door: THREE.Group;
  wheel: THREE.Object3D;
}

export function car(): Car {
  const paint = new THREE.MeshPhysicalNodeMaterial({ color: 0xc8452f, roughness: 0.34, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardNodeMaterial({ color: 0x23262b, roughness: 0.75, side: THREE.DoubleSide }), cloth = new THREE.MeshStandardNodeMaterial({ color: 0xc8b394, roughness: 0.92 });
  const chrome = new THREE.MeshStandardNodeMaterial({ color: 0xd9dde2, roughness: 0.22, metalness: 0.9 }), lamp = new THREE.MeshStandardNodeMaterial({ color: 0xfff3d8, roughness: 0.2, emissive: 0xffe2ac, emissiveIntensity: 0.5 });
  const glass = new THREE.MeshPhysicalNodeMaterial({ color: 0x9fc4cf, roughness: 0.04, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  const root = new THREE.Group(), door = new THREE.Group();
  const add = (parent: THREE.Object3D, m: THREE.Material, list: THREE.BufferGeometry[]): THREE.Mesh => {
    const mesh = new THREE.Mesh(join(list), m);
    mesh.castShadow = m !== glass;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(root, paint, [plate(side(true), X), plate(side(false), -X), skin(1, 4), skin(5, 7), skin(8, 10), box(1.7, 0.2, 0.1, 0, 0.45, 2.08), box(1.7, 0.36, 0.08, 0, 0.62, -2.07)]);
  add(root, glass, [skin(4, 5, 0.03), skin(7, 8, 0.03), ...windows(true).map((w) => plate(new THREE.Shape(w), X, 0.008)), ...windows(false).map((w) => plate(new THREE.Shape(w), -X, 0.008))]);
  const bench = (x: number): THREE.BufferGeometry[] => [box(0.5, 0.16, 0.52, x, 0.41, -0.12, 0.06), box(0.48, 0.66, 0.14, x, 0.78, -0.45, 0.06), box(0.26, 0.17, 0.1, x, 1.22, -0.5, 0.04)];
  add(root, cloth, [...bench(0.4), ...bench(-0.4), box(1.3, 0.16, 0.5, 0, 0.42, -1.05, 0.06), box(1.3, 0.5, 0.14, 0, 0.72, -1.33, 0.06)]);
  add(root, dark, [
    box(1.66, 0.05, 2.5, 0, 0.21, -0.1), box(1.62, 0.26, 0.34, 0, 0.8, 0.85, 0.08), box(1.62, 0.6, 0.05, 0, 0.5, 0.98), box(0.2, 0.2, 0.9, 0, 0.33, 0.1, 0.05), box(1.74, 0.1, 0.12, 0, 0.36, 2.09), box(1.74, 0.1, 0.12, 0, 0.36, -2.09),
    box(1.2, 0.12, 0.04, 0, 0.58, 2.14), box(0.05, 0.06, 0.4, 0.4, 0.8, 0.62, 0.02),
  ]);
  add(root, lamp, [-1, 1].map((s) => new THREE.SphereGeometry(0.1, 20, 14).scale(1, 0.8, 0.4).translate(s * 0.66, 0.66, 2.1)));
  add(root, new THREE.MeshStandardNodeMaterial({ color: 0x8f1410, roughness: 0.3, emissive: 0x6a0805, emissiveIntensity: 0.7 }), [-1, 1].map((s) => box(0.22, 0.12, 0.04, s * 0.66, 0.8, -2.12, 0.02)));
  const turn = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateZ(Math.PI / 2);
  const at = [[X - 0.05, 1.33], [-X + 0.05, 1.33], [X - 0.05, -1.32], [-X + 0.05, -1.32]];
  add(root, dark, at.map(([x, z]) => new THREE.TorusGeometry(0.235, 0.09, 14, 36).rotateY(Math.PI / 2).translate(x, 0.32, z)));
  add(root, chrome, [...at.flatMap(([x, z]) => [turn(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 28)).translate(x, 0.32, z), turn(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 18)).translate(x, 0.32, z)])]);

  // The door hangs on its hinge: everything of it is measured from there.
  const s = new THREE.Shape(), frame = 0.045, gap = 0.008;
  s.moveTo(BACK + gap, SILL + gap);
  s.lineTo(BACK + gap, roofAt(BACK) - 0.1 - gap);
  s.lineTo(0.24, roofAt(0.24) - 0.1 - gap);
  s.lineTo(FRONT - gap, roofAt(FRONT) - 0.1 - gap);
  s.lineTo(FRONT - gap, SILL + gap);
  s.closePath();
  const pane = (inset: number): [number, number][] => [[BACK + inset, BELT], [FRONT - inset, BELT], [FRONT - inset, Math.max(BELT, roofAt(FRONT) - 0.1 - inset)], [0.24, roofAt(0.24) - 0.1 - inset], [BACK + inset, roofAt(BACK) - 0.1 - inset]];
  s.holes.push(new THREE.Path(pane(frame).map(([z, y]) => new THREE.Vector2(z, y))));
  const local = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.translate(-CAR.hinge.x, 0, -CAR.hinge.z);
  add(door, paint, [local(plate(s, X + 0.002))]);
  add(door, glass, [local(plate(new THREE.Shape(pane(frame).map(([z, y]) => new THREE.Vector2(z, y))), X, 0.008))]);
  add(door, dark, [local(box(0.05, 0.5, CAR.door - 0.08, X - 0.05, 0.62, (BACK + FRONT) / 2)), local(box(0.07, 0.05, 0.3, X - 0.1, 0.78, -0.05, 0.02))]);
  add(door, chrome, [local(box(0.035, 0.03, 0.17, X + 0.055, 0.86, CAR.handle.z, 0.014)), local(box(0.13, 0.1, 0.05, X + 0.1, BELT + 0.07, FRONT - 0.08, 0.03))]);
  const wheel = new THREE.Group();
  add(wheel, dark, [new THREE.TorusGeometry(0.19, 0.018, 10, 40), box(0.36, 0.03, 0.02, 0, 0, 0, 0.008), box(0.03, 0.19, 0.02, 0, -0.09, 0, 0.008), new THREE.CylinderGeometry(0.05, 0.05, 0.04, 20).rotateX(Math.PI / 2)]);
  wheel.position.copy(CAR.wheel);
  wheel.rotation.x = 0.42;
  root.add(wheel);
  return { root, door, wheel };
}

export interface Person {
  asset: HumanoidAsset;
  holder: THREE.Group;
  bones: (THREE.Object3D | null)[];
}

const CLOTHES: Record<HumanoidSlot, number> = { skin: 0xb9805a, hair: 0x2b1c14, shirt: 0x2f6f8f, pants: 0x32384a, shoes: 0x1d1b1a, badge: 0xe9e2d2, accent: 0xe0a33a, lens: 0x111111 };

/** Somebody in one draw, their clothes painted on. */
export function person(names: readonly string[]): Person {
  const asset = buildHumanoid('Visitor', { palette: {}, jacket: true, hair: 'short', wristCuffs: true }), rig = buildHumanoidRig(asset.dims), holder = new THREE.Group();
  holder.add(rig.root);
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.82, vertexColors: true }), tint = new THREE.Color();
  for (const part of asset.parts) {
    if (part.lod !== 0 || part.variant !== undefined) continue;
    const g = part.geometry.clone(), n = g.getAttribute('position').count, shade = g.getAttribute('color'), rgb = new Float32Array(n * 3);
    tint.setHex(CLOTHES[part.slot]);
    for (let i = 0; i < n; i++) {
      const k = shade ? shade.getX(i) : 1;
      rgb.set([tint.r * k, tint.g * k, tint.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    rig.bones[part.bone].add(new THREE.Mesh(g, material));
  }
  for (const m of mergeRigidParts(holder)) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
  }
  return { asset, holder, bones: names.map((n) => rig.bones[n as 'root']) };
}

/** The yard: concrete slabs with a painted bay for the car. */
export function yard(): THREE.Mesh {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93 }), p = positionWorld.xz, tile = fract(p.div(3)), seam = min(min(tile.x, float(1).sub(tile.x)), min(tile.y, float(1).sub(tile.y)));
  const grain = mx_noise_float(positionWorld.mul(2.1)).mul(0.05).add(mx_noise_float(positionWorld.mul(17)).mul(0.035)).add(1);
  const inX = p.x.abs(), inZ = p.y.abs(), line = step(inX, 1.62).mul(step(1.52, inX)).mul(step(inZ, 2.7)).add(step(inZ, 2.7).mul(step(2.6, inZ)).mul(step(inX, 1.62))).clamp(0, 1);
  const worn = smoothstep(-0.35, 0.1, mx_noise_float(positionWorld.mul(5)));
  const far = smoothstep(16, 42, p.length());
  m.colorNode = mix(mix(vec3(0.36, 0.35, 0.33).mul(mix(0.72, 1, smoothstep(0.002, 0.008, seam))).mul(grain), vec3(0.86, 0.82, 0.7), line.mul(worn).mul(0.85)), vec3(0.62, 0.6, 0.55), far);
  const g = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), m);
  g.receiveShadow = true;
  return g;
}

/** Bones as lines and joints, over everything. */
export class Bones {
  readonly object = new THREE.Group();
  private readonly at: Float32Array;
  private readonly lines: THREE.LineSegments;
  private readonly dots: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();

  constructor(private readonly parents: ArrayLike<number>) {
    const n = parents.length;
    this.at = new Float32Array(n * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.at, 3).setUsage(THREE.DynamicDrawUsage));
    const over = { depthTest: false, depthWrite: false, transparent: true, toneMapped: false };
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicNodeMaterial({ color: 0x4ff2d0, ...over }));
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.017, 10, 8), new THREE.MeshBasicNodeMaterial({ color: 0xfff0a8, ...over }), n);
    for (const o of [this.lines, this.dots]) {
      o.frustumCulled = false;
      o.renderOrder = 20;
      this.object.add(o);
    }
  }

  update(world: Float64Array): void {
    for (let i = 0; i < this.parents.length; i++) {
      // From the hips on: the first bone only holds them.
      const p = this.parents[i] > 0 ? this.parents[i] : i;
      for (let k = 0; k < 3; k++) {
        this.at[i * 6 + k] = world[p * 7 + k];
        this.at[i * 6 + 3 + k] = world[i * 7 + k];
      }
      this.dots.setMatrixAt(i, this.m.makeTranslation(world[(i || 1) * 7], world[(i || 1) * 7 + 1], world[(i || 1) * 7 + 2]));
    }
    this.lines.geometry.getAttribute('position').needsUpdate = true;
    this.dots.instanceMatrix.needsUpdate = true;
  }
}

/** Where to walk to. */
export function marker(): { mesh: THREE.Mesh; show: { value: number } } {
  const show = uniform(0), m = new THREE.MeshBasicNodeMaterial({ color: 0xffd27a, transparent: true, depthWrite: false, toneMapped: false });
  m.opacityNode = show;
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 40).rotateX(-Math.PI / 2), m);
  mesh.position.y = 0.015;
  return { mesh, show };
}
