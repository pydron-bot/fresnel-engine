import * as T from 'three/webgpu';
import { buildHumanoidRig, humanoidDims, HUMANOID_BONES, type HumanoidRig } from '../../src/assets/humanoid/rig';
import { Pattern, type Point } from './pattern';
import { portrait } from './head';
import { drawnLines } from './lines';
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
  // The design above is in the holding pose. Bind the two objects to
  // their hands in skeleton rest space so they move like rigid props.
  const p = geo.attributes.position;
  const offsets = new Map(
    ['handR', 'handL'].map((k) => {
      const key = k as 'handR' | 'handL',
        bone = rig.bones[key];
      return [
        HUMANOID_BONES.indexOf(key),
        new T.Matrix4()
          .makeTranslation(...restPosition(key).toArray())
          .multiply(bone.matrixWorld.clone().invert()),
      ];
    }),
  );
  function restPosition(key: 'handR' | 'handL') {
    const v = new T.Vector3();
    for (let b: T.Object3D | null = rig.bones[key]; b && b !== rig.root; b = b.parent) v.add(b.position);
    return v;
  }
  const q = new T.Vector3();
  for (let i = 0; i < p.count; i++) {
    q.fromBufferAttribute(p, i).applyMatrix4(offsets.get(geo.attributes.skinIndex.getX(i))!);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createMoGirl(close = false) {
  const rig = buildHumanoidRig(humanoidDims({ height: 0.875, shoulders: 0.78, limbs: 0.82, hips: 1.18 }));
  const group = new T.Group();
  group.add(rig.root);
  const skeleton = new T.Skeleton(HUMANOID_BONES.map((k) => rig.bones[k] as T.Bone));
  const cloth = new T.MeshStandardMaterial({
    map: drawnLines(),
    vertexColors: true,
    roughness: 0.8,
    side: T.DoubleSide,
  });
  const leaf = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, side: T.DoubleSide });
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
    clothes(g, night);
    return attach(night ? 'Dream' : 'Morning', g.geometry(night, true), cloth);
  }
  const day = outfit(false),
    night = outfit(true);
  function stand(dream: boolean) {
    day.visible = !dream;
    night.visible = dream;
    rig.bones.upperArmL.rotation.z = dream ? 0.2 : 0.07;
    rig.bones.upperArmR.rotation.z = dream ? -0.21 : -0.07;
    rig.bones.lowerArmR.rotation.x = dream ? -1.6 : -0.095;
    rig.bones.lowerArmL.rotation.x = dream ? -0.21 : -0.095;
    rig.bones.thighL.rotation.z = 0.039;
    rig.bones.thighR.rotation.z = -0.039;
    rig.bones.footL.rotation.y = 0.145;
    rig.bones.footR.rotation.y = -0.145;
    group.updateMatrixWorld(true);
  }
  stand(true);
  const gear = attach('Bamboo and leaf', props(rig, close), leaf);
  function dress(dream: boolean) {
    stand(dream);
    gear.visible = dream;
    const active = dream ? [night, gear] : [day];
    for (const part of active) part.computeBoundingSphere();
    return {
      triangles: active.reduce((total, p) => total + p.geometry.index!.count / 3, 0),
      draws: active.length,
    };
  }
  dress(false);
  return {
    group,
    rig,
    dress,
    dispose() {
      for (const m of [night, day, gear]) m.geometry.dispose();
      cloth.map?.dispose();
      cloth.dispose();
      leaf.dispose();
      skeleton.dispose();
    },
  };
}
