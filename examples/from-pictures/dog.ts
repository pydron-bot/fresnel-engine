import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mx_noise_float, vec3 } from 'three/tsl';
import * as T from 'three/webgpu';
import { AnimalRig } from '../features/animals/animalRig';
import {
  DOG_PARAMS,
  ANIMAL_BONE,
  buildAnimalRestSkeleton,
  type AnimalParams,
  type AnimalRestSkeleton,
} from '../../src/experimental/animals';
import type { Detail, Model } from './forms';

// The two shoulders are about 270 sheet pixels from the rump sockets.
// The front view gives the spacing at the paws and the width of the bib.
export const sable: AnimalParams = {
  ...DOG_PARAMS,
  shoulderHeight: 0.631,
  trunkLength: 0.66,
  chestDepth: 0.31,
  chestWidth: 0.14,
  waistDepth: 0.224,
  waistWidth: 0.104,
  frontHalfSpan: 0.081,
  hindHalfSpan: 0.096,
  rumpLift: -0.014,
  bellyTuck: 0.041,
  neckLength: 0.191,
  neckPitchRad: 1.038,
  neckBaseR: 0.112,
  neckTipR: 0.071,
  headHeight: 0.143,
  snoutTaper: 0.62,
  muzzleBoxy: 0.76,
  foreheadStop: 0.012,
  headWidth: 0.078,
  headLength: 0.25,
  snoutLength: 0.082,
  earWidth: 0.101,
  earLength: 0.15,
  earPitchRad: 0.24,
  earSplayRad: 0.17,
  tailLength: 0.511,
  tailPitchRad: -0.89,
  tailCurve: -0.59,
  tailFluff: 0.98,
  tailWidth: 0.056,
  limbRadius: 0.0265,
  muscleFullness: 0.98,
  frontPasternFrac: 0.18,
  hindCannonFrac: 0.232,
  hockBackOffset: 0.104,
  elbowBackOffset: 0.084,
  footWidth: 0.084,
  footLength: 0.115,
};
const smooth = T.MathUtils.smoothstep;
const pawSetback = (hind: boolean) => (hind ? 0.061 : 0.043);

// Fit the rest surface before planting strands. Leave the walker, the
// skeleton and the animal gallery's stock shepherd unchanged.
export function fitShepherd(geo: T.BufferGeometry, sk: AnimalRestSkeleton) {
  const { position: p, skinIndex, skinWeight } = geo.attributes;
  const head = sk.restPos[ANIMAL_BONE.HEAD];
  const tail = sk.restPos[ANIMAL_BONE.TAIL1];
  const tip = sk.restPos[ANIMAL_BONE.TAIL3];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const bone = skinIndex.getX(i);
    // The ear cups are rigid on HEAD while the skull blends into the
    // neck. Move the ears forward as units without folding the skull.
    if (bone === ANIMAL_BONE.HEAD && skinWeight.getY(i) === 0) {
      const u = smooth(y - head.y, 0.05, 0.19);
      const a = Math.abs(x) - sable.headWidth * 0.64;
      p.setZ(i, z + 0.021 + 0.59 * (z - head.z) - a * 0.4 - 0.014 * u);
      p.setY(i, y + 0.008 * u);
      continue;
    }
    // Carry the ridge of the forehead toward the eyes, tapering into
    // the bridge above the jaw. Keep the nose clear of this change.
    if (bone === ANIMAL_BONE.HEAD && z > head.z) {
      const bridge = smooth(z - head.z, 0, 0.073) * (1 - smooth(z - head.z, 0.073, 0.18));
      p.setY(i, y + 0.012 * bridge * smooth(y - head.y, -0.034, 0.038));
    }
    if (bone >= ANIMAL_BONE.TAIL1 && bone <= ANIMAL_BONE.TAIL3) {
      const t = T.MathUtils.clamp((tail.y - y) / (tail.y - tip.y), 0, 1);
      p.setX(i, x * (1 + 0.32 * Math.sin(Math.PI * t)));
      p.setZ(i, z - 0.036 * smooth(t, 0.22, 0.64) + 0.022 * smooth(t, 0.77, 1));
    }
    // Narrow above the wrist and hock while keeping the foot planted.
    if (bone >= ANIMAL_BONE.FL_UPPER && y < 0.32) {
      const hind = bone >= ANIMAL_BONE.RL_UPPER;
      const side = Math.sign(x);
      const center = side * (hind ? sable.hindHalfSpan : sable.frontHalfSpan);
      const slim = smooth(y, 0.048, 0.104) * (1 - smooth(y, 0.15, 0.295));
      const bend = smooth(y, 0.1, 0.21) * (1 - smooth(y, 0.21, 0.32));
      p.setX(i, center + (x - center) * (1 - 0.22 * slim));
      p.setZ(i, z - (hind ? 0.019 : 0.007) * bend - pawSetback(hind) * (1 - smooth(y, 0.055, 0.278)));
    }
  }
  geo.computeVertexNormals();
}
export function dog(detail: Detail, current: boolean, camera: T.Camera, renderer: T.WebGPURenderer): Model {
  const high = detail === 'Near',
    far = detail === 'Far';
  const params = current ? DOG_PARAMS : sable;
  const rig = new AnimalRig(params, {
    view: 'coat',
    tier: high ? 'high' : 'phone',
    detail: high ? 'full' : 'low',
    fit: current ? undefined : fitShepherd,
    furLimits:
      current && high
        ? { strands: 44000, segments: 5, under: 32000, shells: 10, shadow: 6000, drops: 0 }
        : {
            strands: high ? 16900 : far ? 0 : detail === 'Middle' ? 1200 : 4600,
            segments: high ? 3 : 2,
            under: high ? 3600 : 0,
            shells: 0,
            shadow: 0,
            drops: 0,
          },
    coat: current
      ? undefined
      : {
          main: 0xcb8846,
          marks: 1,
          light: 0xf1c992,
          dark: 0x201d20,
          base: 0xb78253,
          glow: 0.21,
          shine: 0.1,
          ticking: 0.025,
          width: high ? 0.00057 : 0.00049,
        },
    comb: current
      ? undefined
      : (x, y, z, g) => {
          const a = Math.abs(x);
          const shoulder = smooth(z, 0.13, 0.31) * (1 - smooth(z, 0.35, 0.5)) * smooth(y, 0.31, 0.45);
          // Break the saddle into a sloping mantle, a chest chevron and two
          // charcoal points above the hocks. Preserve the light socks and cheek.
          const feather = 0.013 * Math.sin(42 * z + 31 * y) + 0.007 * Math.cos(61 * y - 54 * z);
          const back = smooth(y + feather, 0.285 + 1.65 * z * z, 0.392 + 1.32 * z * z);
          const mantle = smooth(z, -0.42, -0.28) * (1 - smooth(z, 0.18, 0.34)) * back;
          const mask = smooth(z + 0.45 * feather, 0.437, 0.523) * (1 - smooth(y, 0.733, 0.768));
          const muzzle = Math.max(mask, 0.93 * smooth(z, 0.555, 0.605));
          const cheek = 1 - smooth(Math.hypot((z - 0.498) * 0.97, y - 0.694), 0.014, 0.05);
          const brow =
            (1 - smooth(Math.abs(a - 0.055), 0.008, 0.031)) *
            (1 - smooth(Math.abs(y - 0.756), 0.01, 0.029)) *
            smooth(z, 0.48, 0.54);
          const collar = shoulder * (1 - smooth(Math.abs(y - 0.414 - (z - 0.26) * 0.98 + feather), 0.021, 0.069));
          const hock = smooth(-z, 0.18, 0.31) * (1 - smooth(-z, 0.36, 0.44)) * smooth(y, 0.3, 0.458);
          g.dark =
            Math.min(
              1,
              Math.max(
                g.dark * 0.43,
                mantle,
                muzzle,
                0.96 * collar,
                0.65 * hock,
                0.98 * smooth(y, 0.714, 0.782),
                0.96 * smooth(-z, 0.325, 0.497),
              ),
            ) *
            (1 - 0.24 * brow) *
            (1 - 0.32 * cheek);
          g.light = Math.min(
            1 - g.dark,
            Math.max(g.light * 0.48, brow * 0.84, cheek * 0.59, 0.35 * (1 - smooth(y, 0.14, 0.36))),
          );
          // Clip the coat along the narrow legs, keeping long guards on the brush.
          const short = (1 - smooth(y, 0.28, 0.43)) * (1 - smooth(-z, 0.44, 0.51));
          // Brush the short hairs down the shins. A length cut alone
          // still left little spikes where the surface normal turns.
          // The sampler favors short fur. Reduce density here too, so
          // narrow limbs do not collect isolated clumps in silhouette.
          g.thick *= 1 - 0.94 * short;
          g.flat += (0.96 - g.flat) * short;
          g.wayX *= 1 - short;
          g.wayY += (-1 - g.wayY) * short;
          g.wayZ += (-0.08 - g.wayZ) * short;
          g.length *=
            (1 - 0.91 * short) *
            (0.64 + 0.26 * shoulder + (high ? 0.39 : -0.25) * smooth(-z, 0.36, 0.55)) *
            (1 - 0.91 * smooth(z, 0.474, 0.592));
        },
  });
  let detailMesh: T.SkinnedMesh<T.BufferGeometry, T.MeshStandardMaterial> | undefined;
  if (!current) {
    // At low resolution a thin ear can turn nearly edge-on.
    (rig.bodyMesh.material as T.Material).side = T.DoubleSide;
    // The stock eyeballs may lie under the skull in the low mesh. Intersect
    // the actual rest surface and pin the pads and pupils to the head bone.
    const sk = buildAnimalRestSkeleton(params);
    const test = new T.Mesh(rig.bodyMesh.geometry, new T.MeshBasicMaterial({ side: T.DoubleSide }));
    const pads: T.BufferGeometry[] = [];
    if (!far) {
      // The exposed undercoat follows the undeformed skin through the gait.
      // Short streaks run down the legs and toward the tail on the body.
      const material = rig.bodyMesh.material as T.NodeMaterial;
      const p = attribute('position', 'vec3');
      const grain = mx_noise_float(vec3(p.x.mul(300), p.y.sub(p.z.mul(0.28)).mul(231), p.z.mul(83)));
      const guard = mx_noise_float(vec3(p.x.mul(72), p.y.sub(p.z.mul(0.35)).mul(117), p.z.mul(17)));
      // The lip rises gently towards the hinge. Paint directly in rest
      // coordinates so it follows the jaw without an extra draw.
      const jaw = p.y.sub(0.646).sub(p.z.sub(0.584).mul(0.12)).sub(p.z.sub(0.586).abs().pow(2).mul(3.3));
      const lip = jaw
        .abs()
        .smoothstep(0.002, 0.006)
        .oneMinus()
        .mul(p.z.smoothstep(0.51, 0.547))
        .mul(p.z.smoothstep(0.6, 0.627).oneMinus());
      const eyeMask = p.z.sub(0.503).mul(0.76).abs().add(p.y.sub(0.734).abs()).smoothstep(0.018, 0.05).oneMinus();
      material.colorNode = material
        .colorNode!.mul(grain.mul(0.39).add(guard.mul(0.32)).add(1))
        .mul(lip.mul(0.9).add(eyeMask.mul(0.64)).oneMinus());
    }
    for (const mesh of rig.extras)
      if (mesh.name.endsWith(':eyes') || mesh.name.endsWith(':nose')) mesh.visible = false;
    function attach(g: T.BufferGeometry, bone: number, colour: number) {
      const count = g.attributes.position.count;
      const ids = new Uint16Array(count * 4),
        weights = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        ids[i * 4] = bone;
        weights[i * 4] = 1;
      }
      g.setAttribute('skinIndex', new T.Uint16BufferAttribute(ids, 4));
      g.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
      const c = new T.Color(colour),
        colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) c.toArray(colors, i * 3);
      g.setAttribute('color', new T.BufferAttribute(colors, 3));
      pads.push(g);
    }
    // Merge the toe caps into the same draw as the eyes. Their weights
    // follow the last joint of each foot independently through the stride.
    const B = ANIMAL_BONE;
    if (!far)
      for (const foot of [B.FL_FOOT, B.FR_FOOT, B.RL_FOOT, B.RR_FOOT]) {
        const pivot = sk.restPos[foot];
        for (const toe of [-1.5, -0.5, 0.5, 1.5]) {
          const outer = Math.abs(toe) > 1;
          const cap = new T.SphereGeometry(1, high ? 9 : 6, high ? 6 : 4);
          cap.scale(0.012, outer ? 0.016 : 0.019, 0.023);
          cap.translate(
            pivot.x + toe * 0.021,
            outer ? 0.017 : 0.02,
            pivot.z - pawSetback(foot >= B.RL_FOOT) + (outer ? 0.052 : 0.066),
          );
          attach(cap, foot, outer ? 0x9b693f : 0xb47f4d);
        }
      }
    for (const sign of [-1, 1, 0]) {
      const eye = sign !== 0;
      const target = new T.Vector3().copy(eye ? (sign > 0 ? sk.eyeLeft : sk.eyeRight) : sk.noseTip);
      if (eye) target.y += 0.004;
      const outward = new T.Vector3(0.43 * sign, 0.02, 1).normalize();
      const ray = new T.Raycaster(target.clone().addScaledVector(outward, 0.19), outward.clone().negate());
      const at = ray.intersectObject(test, false)[0]?.point ?? target;
      function pad(radius: number, depth: number, x: number, y: number, offset: number, colour: number) {
        const g = new T.SphereGeometry(1, high ? 14 : 8, high ? 9 : 5);
        g.scale(radius, radius * (eye ? 0.61 : 0.78), depth);
        g.rotateY(0.41 * sign);
        const center = at.clone().addScaledVector(outward, offset);
        g.translate(center.x + x, center.y + y, center.z);
        attach(g, ANIMAL_BONE.HEAD, colour);
      }
      if (eye) {
        pad(0.019, 0.009, 0, 0, -0.001, 0x160f0e);
        pad(0.012, 0.006, 0, 0, 0.0035, 0x442711);
        pad(0.009, 0.003, 0, 0, 0.0075, 0x090807);
        if (!far) pad(0.0018, 0.001, -0.0025, 0.0029, 0.0103, 0xe6d4af);
      } else {
        pad(0.036, 0.019, 0, 0.006, -0.003, 0x1b1716);
        if (!far) for (const s of [-1, 1]) pad(0.007, 0.004, s * 0.014, 0.007, 0.013, 0x080707);
      }
    }
    test.material.dispose();
    const features = new T.SkinnedMesh(
      mergeGeometries(pads),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.54 }),
    );
    features.bindMode = T.DetachedBindMode;
    features.bind(rig.skeleton, new T.Matrix4());
    features.frustumCulled = false;
    rig.group.add(features);
    detailMesh = features;
    for (const pad of pads) pad.dispose();
  }
  if (rig.fur) rig.fur.detail = { strands: far ? 0 : 1, shells: 0, skin: far ? 1 : current ? 0 : 0.72 };
  return {
    root: rig.group,
    update(t) {
      rig.poseAt(t % 1, t === 0 ? 'stand' : 'walk', t === 0 ? 0 : 0.93, camera, renderer);
    },
    dispose() {
      detailMesh?.material.dispose();
      detailMesh?.geometry.dispose();
      rig.dispose();
    },
  };
}
