import * as T from 'three/webgpu';
import { buildHumanoidRig, humanoidDims, type HumanoidRig } from '../../src/assets/humanoid/rig';
import { Pattern, type Point } from './pattern';
import { portrait } from './head';
import { drawnLines } from './lines';
import { followers, joints } from './follow';
import {
  createStylizedRimController,
  applyBandedRimShader,
  addStylizedOutline,
} from '../../src/webgpu/stylized/stylizedShaders';
import { motion } from './moves';
import { clothes } from './clothes';

function props(rig: HumanoidRig, close: boolean) {
  const g = new Pattern(close);
  const mm = (b: T.Object3D) => b.getWorldPosition(new T.Vector3()).multiplyScalar(1000);
  const right = mm(rig.gripR),
    left = mm(rig.gripL);
  const dark = 0x47261b;
  const shaft = (y: number, r: number): [number, number, number, number, number] => [
    y,
    r,
    r,
    right.x + 0.016 * (y - 1110),
    right.z - 0.018 * (y - 1110),
  ];
  g.loft('handR', 0xe2a448, [shaft(1428, 1), shaft(1427, 11), shaft(18, 12), shaft(17, 1)], 10);
  for (let i = 0; i < 8; i++) {
    const h = 48 + 175 * i;
    g.loft('handR', dark, [shaft(h + 11, 12), shaft(h + 7, 15), shaft(h + 3, 14)], 8);
    g.loft('handR', 0xeab950, [shaft(h + 7, 16), shaft(h + 4, 15)], 8);
  }
  for (const s of [-1, 1])
    g.stroke(
      'handR',
      dark,
      [1427, 15].map((y) => [right.x + 0.016 * (y - 1110) + s * 11, y, right.z - 0.018 * (y - 1110) + 4]),
      2.4,
      2.4,
    );
  // The cone leans away from the wrist. Its near edge tucks into her fingers.
  const brim = (u: number, t: number): Point => {
    const a = u * 2 * Math.PI;
    return [
      left.x + 24 + 144 * (1 - t) + t * (85 * Math.sin(a) - 22 * Math.cos(a)),
      left.y - 119 + 185 * t * Math.cos(a) + 19 * (1 - t),
      left.z - 12 - 143 * (1 - t) + t * (73 * Math.sin(a) + 12 * Math.cos(a)),
    ];
  };
  const sides = close ? 42 : 22;
  g.surface(sides, 1, 'handL', 0xf6c978, (u, v) => brim(u, v), true);
  for (const r of [0.25, 0.46, 0.68, 0.86, 1]) {
    g.surface(
      sides,
      1,
      'handL',
      r === 1 ? dark : 0xa97039,
      (u, v) => {
        const p = brim(u, r - v * (r === 1 ? 0.033 : 0.011));
        p[0] -= 2;
        p[2] += 2;
        return p;
      },
      true,
    );
  }
  for (let i = 0; i < 16; i++) {
    const p = brim(i / 16, 0.04),
      q = brim(i / 16, 1);
    g.stroke('handL', i % 4 ? 0xb4773a : dark, [p, q], 1.3, 1.8, 3);
  }
  for (const s of [-1, 1]) {
    const [x, y, z] = brim(0.49 + s * 0.024, 0.99);
    g.loft(
      'handL',
      s > 0 ? 0xe8a43c : 0xb16b22,
      [
        [y + 51, 13, 5, x, z],
        [y + 3, 13, 5, x + s * 6, z],
        [y - 87, 12, 4, x + s * 8, z + 7],
        [y - 131 - s * 25, 15, 4, x + s * 12, z + 10],
      ],
      5,
    );
  }
  const geo = g.geometry();
  // Put both props in the bind frame, centered on their sockets.
  const p = geo.attributes.position,
    ids = geo.attributes.skinIndex;
  const point = new T.Vector3();
  const socket = (name: 'handR' | 'handL', grip: T.Object3D, origin: T.Vector3) => {
    const v = grip.position.clone();
    for (let b: T.Object3D | null = rig.bones[name]; b && b !== rig.root; b = b.parent) v.add(b.position);
    return v.addScaledVector(origin, -0.001);
  };
  const stick = socket('handR', rig.gripR, right),
    hat = socket('handL', rig.gripL, left);
  for (let i = 0; i < p.count; i++) {
    const staff = joints[ids.getX(i)] === 'handR';
    point.fromBufferAttribute(p, i).add(staff ? stick : hat);
    p.setXYZ(i, point.x, point.y, point.z);
    ids.setX(i, joints.indexOf(staff ? 'bamboo' : 'leaf'));
  }
  geo.computeVertexNormals();
  return geo;
}

export function createMoGirl(close = false, ink = false) {
  const rig = buildHumanoidRig(humanoidDims({ height: 0.875, shoulders: 0.64, limbs: 0.82, hips: 1.18 }));
  const group = new T.Group();
  group.add(rig.root);
  const extra = followers(rig, close);
  const bones = { ...rig.bones, ...extra };
  const skeleton = new T.Skeleton(joints.map((k) => bones[k] as T.Bone));
  const cloth = new T.MeshLambertNodeMaterial({
    map: drawnLines(),
    vertexColors: true,

    side: T.DoubleSide,
  });
  const leaf = new T.MeshLambertNodeMaterial({ vertexColors: true, side: T.DoubleSide });
  const paint = createStylizedRimController(0x000000, 0, 1);
  for (const mat of [cloth, leaf]) applyBandedRimShader(mat, paint, { shadowEdge: 0.17 });
  function attach(name: string, geometry: T.BufferGeometry, material: T.Material) {
    const mesh = new T.SkinnedMesh(geometry, material);
    mesh.name = name;
    mesh.bind(skeleton, new T.Matrix4());
    group.add(mesh);
    return mesh;
  }
  function outfit(night: boolean) {
    const g = new Pattern(close);
    portrait(g);
    g.outline = true;
    clothes(g, night);
    return attach(night ? 'Dream' : 'Morning', g.geometry(night, true), cloth);
  }
  const day = outfit(false),
    night = outfit(true);
  // Only the large surfaces go through the second pass. Internal seams,
  // features and small decorations are drawn into the first one.
  function hull(mesh: T.SkinnedMesh) {
    if (!ink) return;
    const [copy] = addStylizedOutline(mesh, 0x361912);
    copy.geometry.setDrawRange(0, mesh.geometry.userData.hull);
    return copy;
  }
  const dayInk = hull(day),
    nightInk = hull(night);
  function show(dream: boolean) {
    day.visible = !dream;
    night.visible = dream;
    if (dayInk) dayInk.visible = !dream;
    if (nightInk) nightInk.visible = dream;
  }
  const browY = extra.brows.position.y;
  function stand(dream: boolean) {
    for (const bone of Object.values(bones)) bone.quaternion.identity();
    rig.root.position.set(0, 0, 0);
    extra.bamboo.position.copy(rig.gripR.position);
    extra.leaf.position.copy(rig.gripL.position);
    extra.bamboo.scale.setScalar(1);
    extra.leaf.scale.setScalar(1);
    extra.eyes.scale.y = extra.smile.scale.y = 1;
    extra.brows.position.y = browY;
    show(dream);
    rig.bones.upperArmL.rotation.z = dream ? 0.145 : 0.095;
    rig.bones.upperArmR.rotation.z = dream ? -0.19 : -0.09;
    rig.bones.upperArmR.rotation.y = dream ? -0.209 : 0;
    rig.bones.upperArmR.rotation.x = dream ? 0.322 : 0;
    rig.bones.lowerArmR.rotation.x = dream ? -2.247 : -0.095;
    rig.bones.lowerArmL.rotation.x = dream ? 0.12 : -0.095;
    rig.bones.thighL.rotation.z = 0;
    rig.bones.thighR.rotation.z = 0;
    rig.bones.footL.rotation.y = dream ? 0.145 : 0.32;
    rig.bones.footR.rotation.y = dream ? -0.145 : -0.32;
    group.updateMatrixWorld(true);
    for (const prop of [extra.bamboo, extra.leaf]) {
      prop
        .parent!.getWorldQuaternion(prop.quaternion)
        .invert()
        .multiply(group.getWorldQuaternion(new T.Quaternion()));
    }
    group.updateMatrixWorld(true);
  }
  stand(true);
  const gear = attach('Bamboo and leaf', props(rig, close), leaf);
  function dress(dream: boolean) {
    stand(dream);
    gear.visible = dream;
    const active = dream ? [night, gear] : [day];
    const outline = dream ? nightInk : dayInk;

    return {
      triangles: active.reduce((total, p) => total + p.geometry.index!.count / 3, 0),
      outlineTriangles: (outline?.geometry.drawRange.count ?? 0) / 3,
      draws: active.length + Number(!!outline),
    };
  }
  dress(false);
  const move = motion(rig, extra, (dream) => {
    show(dream);
    gear.visible = dream;
  });
  // Conservative fixed bounds also cover the outstretched staff.
  for (const mesh of [night, day, gear]) mesh.boundingSphere = new T.Sphere(new T.Vector3(0, 0.8, 0), 2.75);
  return {
    group,
    rig,
    dress,
    move,
    dispose() {
      for (const m of [night, day, gear]) m.geometry.dispose();
      cloth.map?.dispose();
      cloth.dispose();
      leaf.dispose();
      skeleton.dispose();
    },
  };
}
