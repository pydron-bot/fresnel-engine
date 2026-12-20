import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HumanoidBone, HumanoidRig } from '../../src/kits/characters/index';
import { box, ellipsoid, loft, shell, tube } from '../../src/assets/humanoid/shapes';

// The Bay athlete uses the standard 1.77 m rig. All dimensions below are in metres
// relative to a joint, so the clip player and the physical motors see the same pose.
const skin = '#b86542',
  blush = '#9e4933',
  hair = '#291824',
  ink = '#171629';
const navy = '#142846',
  denim = '#26466c',
  jacket = '#ca3920',
  orange = '#f76028';
const canvas = '#f8eac9',
  gold = '#ffb636';
const point = (x: number, y: number, z: number) => new T.Vector3(x, y, z);
type XYZ = [number, number, number];

/** Dress a bare standard rig. Dispose once the trial and movement scenes release the actor. */
export function addCharacterDetail(rig: HumanoidRig, phone: boolean): () => void {
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.79 });
  const meshes: T.Mesh[] = [];
  const slices = phone ? 10 : 16;
  const parts: T.BufferGeometry[] = [];
  function paint(color: string, geo: T.BufferGeometry) {
    const rgb = new T.Color(color);
    const count = geo.getAttribute('position').count;
    const data = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(data, i * 3);
    geo.setAttribute('color', new T.BufferAttribute(data, 3));
    parts.push(geo);
  }

  // One draw per articulated segment, including trims, seams and facial features.
  function attach(bone: HumanoidBone) {
    const parent = rig.bones[bone];
    const mesh = new T.Mesh(mergeGeometries(parts), material);
    parts.forEach((part) => part.dispose());
    parts.length = 0;
    mesh.name = 'BayAthlete_' + bone;
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    parent.add(mesh);
    meshes.push(mesh);
  }

  function oval(color: string, center: XYZ, radii: XYZ, tilt = 0) {
    const geo = ellipsoid(point(0, 0, 0), ...radii, phone ? 8 : 12, phone ? 3 : 5);
    paint(color, geo.rotateZ(tilt).translate(...center));
  }
  function seam(color: string, radius: number | number[], ...path: XYZ[]) {
    paint(
      color,
      tube(
        path.map((p) => point(...p)),
        radius,
        phone ? 4 : 6,
      ),
    );
  }
  function band(color: string, y: number, top: number, rx: number, rz = rx, x = 0, z = 0) {
    paint(
      color,
      loft(
        [
          { y, rx, rz, x, z },
          { y: top, rx, rz, x, z },
        ],
        slices,
      ),
    );
  }

  // Tapered jaw, cheeks and forehead. Give the face more sides than tiny trim.
  paint(
    skin,
    loft(
      [
        { y: -0.009, rx: 0.033, rz: 0.043, z: 0.054 },
        { y: 0.022, rx: 0.064, rz: 0.077, z: 0.032 },
        { y: 0.084, rx: 0.087, rz: 0.101, z: 0.017 },
        { y: 0.133, rx: 0.088, rz: 0.103, z: 0.014 },
        { y: 0.175, rx: 0.079, rz: 0.089, z: 0.012 },
      ],
      phone ? 16 : 24,
      { top: { dome: 0.044 } },
    ),
  );
  for (const s of [-1, 1]) {
    oval(skin, [s * 0.086, 0.087, 0.009], [0.016, 0.031, 0.018], -s * 0.19);
    oval(blush, [s * 0.094, 0.09, 0.021], [0.007, 0.019, 0.008]);
    const x = s * 0.034;
    oval(canvas, [x, 0.104, 0.107], [0.019, 0.01, 0.007]);
    oval(ink, [x, 0.105, 0.113], [0.008, 0.009, 0.005]);
    oval('#ffffff', [x - 0.003, 0.109, 0.118], [0.0025, 0.0025, 0.001]);
    seam(
      hair,
      [0.004, 0.006, 0.002],
      [s * 0.014, 0.128, 0.116],
      [s * 0.036, 0.134, 0.109],
      [s * 0.057, 0.129, 0.093],
    );
    oval(hair, [s * 0.079, 0.127, -0.001], [0.016, 0.036, 0.049], s * 0.12);
  }
  oval(skin, [0, 0.078, 0.115], [0.014, 0.018, 0.015]);
  seam('#6c3029', [0.002, 0.0035, 0.002], [-0.025, 0.045, 0.11], [0, 0.04, 0.115], [0.025, 0.046, 0.11]);
  paint(hair, shell(point(0, 0.123, 0.012), 0.1, 0.118, 0.119, 0.27, -0.59, slices * 2, 6));
  oval(hair, [0, 0.108, -0.032], [0.087, 0.084, 0.071]);
  oval(hair, [-0.029, 0.194, 0.067], [0.077, 0.043, 0.059], 0.33);
  oval('#382033', [0.012, 0.207, 0.038], [0.079, 0.045, 0.08], 0.1);
  oval(hair, [0.062, 0.179, 0.046], [0.046, 0.042, 0.062], -0.58);
  attach('head');

  band(skin, -0.009, 0.135, 0.05, 0.048, 0, 0.012);
  attach('neck');

  // Windbreaker, with a yoke, raised collar, zip and a small nautical badge.
  paint(
    jacket,
    loft(
      [
        { y: -0.035, rx: 0.165, rz: 0.117, z: 0.01 },
        { y: 0.093, rx: 0.179, rz: 0.122, z: 0.012 },
        { y: 0.148, rx: 0.183, rz: 0.12, z: 0.006 },
      ],
      slices,
    ),
  );
  band(canvas, 0.124, 0.145, 0.186, 0.124, 0, 0.007);
  paint(
    navy,
    loft(
      [
        { y: 0.143, rx: 0.185, rz: 0.122, z: 0.006 },
        { y: 0.2, rx: 0.194, rz: 0.114 },
        { y: 0.24, rx: 0.154, rz: 0.093, z: -0.005 },
      ],
      slices,
      { top: { dome: 0.032 } },
    ),
  );
  band(jacket, 0.244, 0.286, 0.094, 0.088);
  band(navy, 0.28, 0.294, 0.095, 0.089);
  seam(
    ink,
    0.006,
    [0, -0.03, 0.127],
    [0, 0.093, 0.134],
    [0, 0.145, 0.131],
    [0, 0.2, 0.114],
    [0, 0.24, 0.088],
    [0, 0.291, 0.089],
  );
  paint(gold, box(point(0, 0.255, 0.095), 0.012, 0.034, 0.014));
  oval(gold, [0.087, 0.189, 0.104], [0.025, 0.026, 0.01]);
  seam(navy, 0.003, [0.075, 0.18, 0.115], [0.087, 0.203, 0.115], [0.099, 0.18, 0.115]);
  attach('chest');

  paint(
    jacket,
    loft(
      [
        { y: -0.061, rx: 0.165, rz: 0.116 },
        { y: 0.022, rx: 0.162, rz: 0.118, z: 0.004 },
        { y: 0.1, rx: 0.153, rz: 0.112, z: 0.005 },
        { y: 0.199, rx: 0.168, rz: 0.119, z: 0.008 },
      ],
      slices,
    ),
  );
  band(navy, -0.068, -0.028, 0.167, 0.119);
  seam(ink, 0.006, [0, -0.065, 0.12], [0, 0.02, 0.122], [0, 0.1, 0.118], [0, 0.198, 0.127]);
  for (const s of [-1, 1])
    seam(navy, 0.006, [s * 0.065, 0.072, 0.108], [s * 0.1, 0.019, 0.099], [s * 0.125, -0.017, 0.082]);
  attach('spine');
  paint(
    denim,
    loft(
      [
        { y: -0.109, rx: 0.105, rz: 0.073 },
        { y: -0.052, rx: 0.16, rz: 0.1 },
        { y: 0.079, rx: 0.156, rz: 0.105 },
      ],
      slices,
      { bottom: { dome: 0.006 } },
    ),
  );
  attach('hips');

  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1;
    // Overlap limb caps at each pivot, even when the arms swing or bend.
    paint(
      navy,
      loft(
        [
          { y: -0.074, rx: 0.074, rz: 0.074 },
          { y: -0.009, rx: 0.082, rz: 0.084, x: -s * 0.011 },
          { y: 0.037, rx: 0.069, rz: 0.069, x: -s * 0.027 },
        ],
        slices,
        { top: { dome: 0.027 } },
      ),
    );
    paint(
      orange,
      loft(
        [
          { y: -0.285, rx: 0.052, rz: 0.052, x: s * 0.018 },
          { y: -0.155, rx: 0.059, rz: 0.059, x: s * 0.011 },
          { y: -0.06, rx: 0.073, rz: 0.073 },
        ],
        slices,
        { bottom: { dome: 0.043 } },
      ),
    );
    band(canvas, -0.094, -0.071, 0.074);
    attach(`upperArm${side}`);

    paint(
      jacket,
      loft(
        [
          { y: -0.236, rx: 0.044, rz: 0.044, x: s * 0.006, z: 0.004 },
          { y: -0.19, rx: 0.051, rz: 0.051, x: s * 0.005 },
          { y: -0.062, rx: 0.055, rz: 0.055 },
          { y: 0.008, rx: 0.051, rz: 0.051 },
        ],
        slices,
      ),
    );
    band(navy, -0.257, -0.214, 0.05, 0.05, s * 0.006, 0.004);
    band(canvas, -0.243, -0.234, 0.051, 0.051, s * 0.006, 0.004);
    attach(`lowerArm${side}`);

    oval(skin, [0, -0.04, 0], [0.026, 0.061, 0.045]);
    for (let i = 0; i < 4; i++) {
      const z = 0.029 - i * 0.019;
      const tip = [0.15, 0.159, 0.149, 0.131][i];
      seam(skin, [0.012, 0.01, 0.008], [0, -0.074, z], [-s * 0.006, -0.116, z], [-s * 0.022, -tip, z + 0.004]);
      oval(skin, [-s * 0.022, -tip, z + 0.004], [0.008, 0.009, 0.008]);
    }
    oval(skin, [-s * 0.014, -0.067, 0.04], [0.014, 0.043, 0.016], -s * 0.25);
    attach(`hand${side}`);

    paint(
      denim,
      loft(
        [
          { y: -0.409, rx: 0.062, rz: 0.064, z: 0.004 },
          { y: -0.334, rx: 0.068, rz: 0.073 },
          { y: -0.14, rx: 0.079, rz: 0.093 },
          { y: 0.018, rx: 0.085, rz: 0.098, x: -s * 0.007 },
        ],
        slices,
        { bottom: { dome: 0.054 }, top: { dome: 0.054 } },
      ),
    );
    paint(navy, box(point(s * 0.071, -0.204, 0), 0.023, 0.13, 0.101));
    paint(gold, box(point(s * 0.076, -0.161, 0), 0.021, 0.009, 0.104));
    attach(`thigh${side}`);
    paint(
      denim,
      loft(
        [
          { y: -0.39, rx: 0.047, rz: 0.05, z: -0.006 },
          { y: -0.265, rx: 0.048, rz: 0.054, z: -0.01 },
          { y: -0.132, rx: 0.062, rz: 0.068, z: -0.013 },
          { y: 0.005, rx: 0.061, rz: 0.063 },
        ],
        slices,
      ),
    );
    band(navy, -0.386, -0.345, 0.051, 0.055, 0, -0.006);
    attach(`shin${side}`);

    // Round heel and toe above the contact patch so the shoe can roll through toe-off.
    paint(
      canvas,
      loft(
        [
          { y: -0.075, rx: 0.049, rz: 0.106, z: 0.063 },
          { y: -0.065, rx: 0.059, rz: 0.123, z: 0.065 },
          { y: -0.053, rx: 0.061, rz: 0.135, z: 0.066 },
        ],
        slices,
      ),
    );
    paint(
      navy,
      loft(
        [
          { y: -0.056, rx: 0.06, rz: 0.134, z: 0.066 },
          { y: -0.025, rx: 0.058, rz: 0.13, z: 0.063 },
          { y: 0.013, rx: 0.055, rz: 0.091, z: 0.025 },
          { y: 0.044, rx: 0.052, rz: 0.06 },
        ],
        slices,
      ),
    );
    band(orange, 0.026, 0.04, 0.056, 0.082, 0, 0.011);
    for (let i = 0; i < 3; i++)
      seam(
        canvas,
        0.0035,
        [-0.03, 0.009 - i * 0.008, 0.108 + i * 0.016],
        [0, 0.02 - i * 0.008, 0.112 + i * 0.016],
        [0.03, 0.009 - i * 0.008, 0.108 + i * 0.016],
      );
    attach(`foot${side}`);
  }

  return () => {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    if (meshes.length) material.dispose();
    meshes.length = 0;
  };
}
