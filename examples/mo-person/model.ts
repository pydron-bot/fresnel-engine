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
  const { x, z } = right;
  const staff = (height: number, width: number, tone: number, y: number) => {
    g.loft(
      'handR',
      tone,
      [
        [y + height, 1, 1, x, z],
        [y + height, width, width, x, z],
        [y, width, width, x, z],
        [y, 1, 1, x, z],
      ],
      8,
    );
  };
  staff(1452, 14, 0xde9f44, 2);
  for (let i = 0; i < 8; i++) staff(11, 17, 0x955720, 112 + i * 173);
  // Hold the brim at its upper edge. The apex points away from the hip.
  const brim = (u: number, t: number): Point => {
    const a = u * 2 * Math.PI;
    return [
      left.x + 14 + 141 * (1 - t) - t * 36 * Math.cos(a),
      left.y - 185 + t * 185 * Math.cos(a),
      left.z + 187 * t * Math.sin(a),
    ];
  };
  const sides = close ? 48 : 20;
  g.surface(sides, 1, 'handL', 0xf0bc65, (u, v) => brim(u, v), true);
  for (const face of [-1, 1])
    for (const r of [0.22, 0.45, 0.69, 0.86, 1]) {
      g.surface(
        sides,
        1,
        'handL',
        0x99602e,
        (u, v) => {
          const p = brim(u, r - v * (r === 1 ? 0.042 : 0.012));
          p[0] += 2 * face;
          return p;
        },
        true,
      );
    }
  for (let i = 0; i < 10; i++) g.stroke('handL', 0xd29845, [brim(i / 10, 0.04), brim(i / 10, 0.98)], 1, 1, 3);
  const [a, b, c] = brim(0.45, 1);
  g.stroke(
    'handL',
    0xec942a,
    [
      [a, b, c],
      [a + 6, b - 74, c - 8],
      [a - 11, b - 150, c + 24],
    ],
    9,
    13,
  );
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
  const rig = buildHumanoidRig(humanoidDims({ height: 0.875, shoulders: 0.78, limbs: 0.82, hips: 1.18 }));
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
    rig.bones.upperArmL.rotation.z = dream ? 0.2 : 0.07;
    rig.bones.upperArmR.rotation.z = dream ? -0.21 : -0.07;
    rig.bones.lowerArmR.rotation.x = dream ? -1.6 : -0.095;
    rig.bones.lowerArmL.rotation.x = dream ? -0.21 : -0.095;
    rig.bones.thighL.rotation.z = 0.039;
    rig.bones.thighR.rotation.z = -0.039;
    rig.bones.footL.rotation.y = 0.145;
    rig.bones.footR.rotation.y = -0.145;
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
