import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mx_noise_float, vec3 } from 'three/tsl';
import * as T from 'three/webgpu';
import { AnimalRig } from '../features/animals/animalRig';
import {
  DOG_PARAMS,
  ANIMAL_BONE,
  buildAnimalRestSkeleton,
  type AnimalParams,
} from '../../src/experimental/animals';
import type { Detail, Model } from './forms';

// The two shoulders are about 270 sheet pixels from the rump sockets.
// The front view gives the spacing at the paws and the width of the bib.
const sable: AnimalParams = {
  ...DOG_PARAMS,
  shoulderHeight: 0.631,
  trunkLength: 0.626,
  chestDepth: 0.34,
  chestWidth: 0.14,
  waistDepth: 0.224,
  waistWidth: 0.104,
  frontHalfSpan: 0.081,
  hindHalfSpan: 0.089,
  rumpLift: -0.014,
  bellyTuck: 0.041,
  neckLength: 0.191,
  neckPitchRad: 0.908,
  neckBaseR: 0.131,
  neckTipR: 0.094,
  headHeight: 0.136,
  snoutTaper: 0.32,
  muzzleBoxy: 0.47,
  foreheadStop: 0.031,
  headWidth: 0.081,
  headLength: 0.216,
  snoutLength: 0.114,
  earWidth: 0.09,
  earLength: 0.137,
  earPitchRad: 0.24,
  earSplayRad: 0.22,
  tailLength: 0.494,
  tailPitchRad: -1.205,
  tailCurve: 0.18,
  tailFluff: 1.42,
  tailWidth: 0.064,
  limbRadius: 0.037,
  footWidth: 0.074,
  footLength: 0.106,
};
const smooth = T.MathUtils.smoothstep;
export function dog(detail: Detail, current: boolean, camera: T.Camera, renderer: T.WebGPURenderer): Model {
  const high = detail === 'Near',
    far = detail === 'Far';
  const params = current ? DOG_PARAMS : sable;
  const rig = new AnimalRig(params, {
    view: 'coat',
    tier: high ? 'high' : 'phone',
    detail: high ? 'full' : 'low',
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
          shine: 0.23,
          width: high ? 0.00057 : 0.00069,
        },
    comb: current
      ? undefined
      : (x, y, z, g) => {
          const a = Math.abs(x);
          const shoulder = smooth(z, 0.13, 0.31) * (1 - smooth(z, 0.35, 0.5)) * smooth(y, 0.31, 0.45);
          // Break the saddle into a sloping mantle, a chest chevron and two
          // charcoal points above the hocks. Preserve the light socks and cheek.
          const feather = 0.013 * Math.sin(42 * z + 31 * y) + 0.007 * Math.cos(61 * y - 54 * z);
          const back = smooth(y + feather, 0.301 + 1.9 * z * z, 0.419 + 1.43 * z * z);
          const mantle = smooth(z, -0.42, -0.28) * (1 - smooth(z, 0.18, 0.34)) * back;
          const muzzle = smooth(z + feather, 0.477, 0.606) * (1 - smooth(y, 0.731, 0.788));
          const cheek = 1 - smooth(Math.hypot((z - 0.498) * 0.97, y - 0.694), 0.019, 0.069);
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
                g.dark * 0.31,
                mantle,
                muzzle,
                0.84 * collar,
                0.65 * hock,
                0.91 * smooth(y, 0.729, 0.802),
                0.83 * smooth(-z, 0.36, 0.55),
              ),
            ) *
            (1 - 0.76 * brow) *
            (1 - 0.56 * cheek);
          g.light = Math.min(
            1 - g.dark,
            Math.max(g.light * 0.48, brow * 0.84, cheek * 0.59, 0.35 * (1 - smooth(y, 0.14, 0.36))),
          );
          g.length *= (0.56 + 0.26 * shoulder) * (1 - 0.91 * smooth(z, 0.474, 0.592));
        },
  });
  if (!current) {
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
      material.colorNode = material.colorNode!.mul(grain.mul(0.46).add(1));
    }
    for (const mesh of rig.extras)
      if (mesh.name.endsWith(':eyes') || mesh.name.endsWith(':nose')) mesh.visible = false;
    for (const sign of [-1, 1, 0]) {
      const eye = sign !== 0;
      const target = new T.Vector3().copy(eye ? (sign > 0 ? sk.eyeLeft : sk.eyeRight) : sk.noseTip);
      const outward = new T.Vector3(0.56 * sign, 0.02, 1).normalize();
      const ray = new T.Raycaster(target.clone().addScaledVector(outward, 0.19), outward.clone().negate());
      const at = ray.intersectObject(test, false)[0]?.point ?? target;
      function pad(radius: number, depth: number, x: number, y: number, offset: number, colour: number) {
        const g = new T.SphereGeometry(1, high ? 14 : 8, high ? 9 : 5);
        g.scale(radius, radius * 0.78, depth);
        g.rotateY(0.52 * sign);
        const center = at.clone().addScaledVector(outward, offset);
        g.translate(center.x + x, center.y + y, center.z);
        const count = g.attributes.position.count;
        const ids = new Uint16Array(count * 4),
          weights = new Float32Array(count * 4);
        for (let i = 0; i < count; i++) {
          ids[i * 4] = ANIMAL_BONE.HEAD;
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
      if (eye) {
        pad(0.019, 0.011, 0, 0, 0.002, 0x160f0b);
        pad(0.012, 0.007, 0, 0, 0.008, 0x9f571b);
        pad(0.007, 0.004, 0, 0, 0.013, 0x100f0d);
        if (!far) pad(0.0025, 0.0015, -0.002, 0.0035, 0.017, 0xfdf3d4);
      } else {
        pad(0.036, 0.019, 0, 0.006, -0.003, 0x1b1716);
        if (!far) for (const s of [-1, 1]) pad(0.007, 0.004, s * 0.014, 0.007, 0.013, 0x080707);
      }
    }
    test.material.dispose();
    const features = new T.SkinnedMesh(
      mergeGeometries(pads),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.25 }),
    );
    features.bindMode = T.DetachedBindMode;
    features.bind(rig.skeleton, new T.Matrix4());
    features.frustumCulled = false;
    rig.group.add(features);
  }
  if (rig.fur) rig.fur.detail = { strands: far ? 0 : 1, shells: 0, skin: far ? 1 : current ? 0 : 0.72 };
  return {
    root: rig.group,
    update(t) {
      rig.poseAt(t % 1, t === 0 ? 'stand' : 'walk', t === 0 ? 0 : 0.93, camera, renderer);
    },
    dispose: () => rig.dispose(),
  };
}
