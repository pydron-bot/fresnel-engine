import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { HumanoidBone, HumanoidRig } from '../../src/kits/characters/index';
import { box, ellipsoid, loft, shell, tube } from '../../src/assets/humanoid/shapes';
import { athleteFabric } from './characterFabric';

// The Bay athlete uses the standard 1.77 m rig. All dimensions below are in metres
// relative to a joint, so the clip player and the physical motors see the same pose.
const skin = '#c7754e',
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
  const skinMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.56 });
  const cloth = athleteFabric(phone);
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
    const geometry = mergeGeometries(parts);
    const exposed = bone === 'head' || bone === 'neck' || bone === 'handL' || bone === 'handR';
    if (!exposed) cloth.project(geometry);
    const mesh = new T.Mesh(geometry, exposed ? skinMaterial : cloth.fabric);
    parts.forEach((part) => part.dispose());
    parts.length = 0;
    mesh.name = 'BayAthlete_' + bone;
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    parent.add(mesh);
    meshes.push(mesh);
  }

  function oval(color: string, center: XYZ, radii: XYZ, tilt = 0) {
    const small = Math.max(...radii) < 0.016;
    const sides = small ? (phone ? 5 : 8) : phone ? 8 : 12;
    const geo = ellipsoid(point(0, 0, 0), ...radii, sides, small ? 2 : phone ? 3 : 5);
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
  // Slightly undulating rings model folds in the cloth. The cross-sections
  // narrow and darken at the crease before flaring over the next fold.
  function tailored(color: string, rings: Parameters<typeof loft>[0], creases: number[]) {
    const geometry = loft(rings, slices);
    paint(color, geometry);
    const vertex = geometry.getAttribute('position');
    const tint = geometry.getAttribute('color');
    for (const row of creases) {
      const ring = rings[row];
      for (let j = 0; j < slices; j++) {
        const i = row * slices + j;
        const theta = (2 * Math.PI * j) / slices;
        const fold = 0.55 + 0.45 * Math.sin(2 * theta + row);
        vertex.setXYZ(
          i,
          vertex.getX(i) - 0.003 * fold * Math.cos(theta),
          ring.y + 0.007 * Math.sin(theta + row),
          vertex.getZ(i) - 0.003 * fold * Math.sin(theta),
        );
        const shade = 1 - 0.25 * fold;
        tint.setXYZ(i, tint.getX(i) * shade, tint.getY(i) * shade, tint.getZ(i) * shade);
      }
    }
    geometry.computeVertexNormals();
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

  // Shape the face with a rounded jaw, cheekbones, eye sockets and a raised
  // bridge. Bake soft shading under the hairline and cheek tint into the skin.
  const face = loft(
    [
      { y: -0.006, rx: 0.025, rz: 0.033, z: 0.061 },
      { y: 0.005, rx: 0.044, rz: 0.059, z: 0.047 },
      { y: 0.026, rx: 0.065, rz: 0.079, z: 0.031 },
      { y: 0.048, rx: 0.074, rz: 0.087, z: 0.026 },
      { y: 0.071, rx: 0.083, rz: 0.097, z: 0.017 },
      { y: 0.086, rx: 0.088, rz: 0.101, z: 0.015 },
      { y: 0.103, rx: 0.087, rz: 0.099, z: 0.015 },
      { y: 0.118, rx: 0.088, rz: 0.102, z: 0.015 },
      { y: 0.137, rx: 0.088, rz: 0.104, z: 0.012 },
      { y: 0.16, rx: 0.086, rz: 0.098, z: 0.01 },
      { y: 0.179, rx: 0.075, rz: 0.086, z: 0.011 },
    ],
    phone ? 20 : 36,
    { bottom: { dome: 0.005 }, top: { dome: 0.036 } },
  );
  const vertices = face.getAttribute('position');
  const flush = new T.Color('#d26949');
  const shade = new T.Color('#642c23');
  paint(skin, face);
  const complexion = face.getAttribute('color');
  const base = new T.Color(skin);
  const tint = new T.Color();
  const falloff = (x: number, y: number) => Math.exp(-x * x - y * y);
  for (let i = 0; i < vertices.count; i++) {
    const x = Math.abs(vertices.getX(i)),
      y = vertices.getY(i),
      z = vertices.getZ(i);
    const front = T.MathUtils.smoothstep(z, 0.025, 0.097);
    const eye = front * falloff((x - 0.033) / 0.024, (y - 0.104) / 0.014);
    const cheek = front * falloff((x - 0.038) / 0.028, (y - 0.075) / 0.022);
    const bridge = front * falloff(x / 0.013, (y - 0.09) / 0.032);
    vertices.setZ(i, z + 0.009 * bridge + 0.004 * cheek - 0.006 * eye);
    const occlusion =
      0.42 * eye +
      0.5 * T.MathUtils.smoothstep(y, 0.13, 0.165) +
      0.4 * (1 - T.MathUtils.smoothstep(y, -0.004, 0.019));
    tint
      .copy(base)
      .lerp(flush, cheek * 0.55)
      .lerp(shade, occlusion);
    complexion.setXYZ(i, tint.r, tint.g, tint.b);
  }
  face.computeVertexNormals();

  for (const s of [-1, 1]) {
    oval(skin, [s * 0.086, 0.087, 0.009], [0.016, 0.03, 0.018], -s * 0.19);
    oval(blush, [s * 0.094, 0.09, 0.021], [0.007, 0.019, 0.008]);
    const x = s * 0.032;
    // Recess the white of the eye. Layer the iris and lid along the cheek curve.
    paint(
      '#f6e2c1',
      ellipsoid(point(0, 0, 0), 0.018, 0.009, 0.008, 12, 4)
        .rotateY(s * 0.4)
        .translate(x, 0.103, 0.1),
    );
    paint('#583323', ellipsoid(point(x, 0.103, 0.107), 0.0075, 0.0075, 0.003, phone ? 8 : 12, phone ? 3 : 5));
    oval(ink, [x, 0.103, 0.109], [0.005, 0.005, 0.0025]);
    oval('#fff9ed', [x - 0.002, 0.106, 0.111], [0.002, 0.002, 0.001]);
    seam(
      '#4d2320',
      [0.001, 0.002, 0.002, 0.001],
      [s * 0.018, 0.103, 0.112],
      [s * 0.028, 0.11, 0.111],
      [s * 0.04, 0.11, 0.103],
      [s * 0.051, 0.104, 0.091],
    );
    seam(
      hair,
      [0.003, 0.004, 0.003, 0.0008],
      [s * 0.014, 0.125, 0.117],
      [s * 0.035, 0.131, 0.109],
      [s * 0.05, 0.131, 0.099],
      [s * 0.06, 0.125, 0.09],
    );
    oval(hair, [s * 0.078, 0.129, -0.001], [0.017, 0.044, 0.046], s * 0.17);
  }
  paint(
    skin,
    loft(
      [
        { y: 0.063, rx: 0.008, rz: 0.009, z: 0.116 },
        { y: 0.072, rx: 0.014, rz: 0.014, z: 0.12 },
        { y: 0.082, rx: 0.011, rz: 0.014, z: 0.12 },
        { y: 0.1, rx: 0.009, rz: 0.009, z: 0.115 },
        { y: 0.12, rx: 0.011, rz: 0.007, z: 0.112 },
      ],
      phone ? 8 : 12,
      { bottom: { dome: 0.003 }, top: { dome: 0.005 } },
    ),
  );
  for (const s of [-1, 1]) {
    oval(skin, [s * 0.011, 0.071, 0.118], [0.006, 0.005, 0.007]);
    oval('#713127', [s * 0.009, 0.068, 0.124], [0.004, 0.002, 0.003]);
  }
  oval('#ad4d38', [0, 0.038, 0.112], [0.019, 0.005, 0.004]);
  seam(
    '#642923',
    [0.001, 0.002, 0.002, 0.002, 0.001],
    [-0.024, 0.046, 0.108],
    [-0.012, 0.042, 0.113],
    [0, 0.042, 0.115],
    [0.012, 0.042, 0.113],
    [0.024, 0.046, 0.108],
  );

  const cap = shell(point(0, 0.118, 0.009), 0.098, 0.115, 0.116, 0.28, -0.62, slices * 2, 7);
  // Tuck the open edge into the skull to avoid a floating hairline in profile.
  const rim = cap.getAttribute('position');
  for (let i = 0; i < slices * 2; i++) rim.setXYZ(i, rim.getX(i) * 0.84, rim.getY(i), rim.getZ(i) * 0.81);
  cap.computeVertexNormals();
  paint(hair, cap);
  oval(hair, [0, 0.108, -0.032], [0.087, 0.084, 0.071]);
  // Locks sweep up from the part and taper toward the temples.
  const locks = phone ? 5 : 7;
  for (let i = 0; i < locks; i++) {
    const t = i / (locks - 1);
    const lock = loft(
      [
        { y: -0.063, rx: 0.011, rz: 0.019 },
        { y: -0.038, rx: 0.027, rz: 0.029, x: 0.009 },
        { y: 0, rx: 0.031, rz: 0.033, x: 0.013 },
        { y: 0.028, rx: 0.028, rz: 0.03, x: 0.011 },
        { y: 0.048, rx: 0.024, rz: 0.027, x: 0.0 },
        { y: 0.062, rx: 0.018, rz: 0.018, x: -0.018 },
        { y: 0.068, rx: 0.009, rz: 0.012, x: -0.04 },
      ],
      phone ? 7 : 10,
      { bottom: { dome: 0.004, rings: 0 }, top: { dome: 0.004, rings: 0 } },
    );
    paint(
      i % 2 === 0 ? '#402332' : '#321c29',
      lock.rotateZ(1.34 + 0.19 * t).translate(-0.015, 0.17 + 0.043 * Math.sin(t * 2.8), 0.087 - 0.12 * t),
    );
  }
  oval(hair, [0.059, 0.177, 0.03], [0.034, 0.051, 0.066], 0.58);
  oval('#321c29', [0.059, 0.18, 0.055], [0.025, 0.049, 0.05], 0.84);
  attach('head');

  paint(
    '#aa593b',
    loft(
      [
        { y: -0.012, rx: 0.074, rz: 0.059, z: 0.009 },
        { y: 0.048, rx: 0.054, rz: 0.051, z: 0.012 },
        { y: 0.127, rx: 0.05, rz: 0.047, z: 0.014 },
      ],
      slices,
    ),
  );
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
    0.004,
    [0, -0.032, 0.131],
    [0, 0.093, 0.134],
    [0, 0.145, 0.131],
    [0, 0.2, 0.114],
    [0, 0.24, 0.088],
    [0, 0.291, 0.089],
  );
  paint(gold, box(point(0, 0.255, 0.095), 0.012, 0.029, 0.014));
  paint(navy, box(point(0, 0.249, 0.102), 0.006, 0.008, 0.002));
  for (const sign of [-1, 1]) {
    // Shoulder piping follows the outline of the yoke toward the sleeve.
    seam(
      denim,
      0.0025,
      [sign * 0.067, 0.254, 0.064],
      [sign * 0.124, 0.223, 0.077],
      [sign * 0.159, 0.183, 0.064],
      [sign * 0.179, 0.143, 0.034],
    );
  }
  oval(gold, [0.087, 0.189, 0.104], [0.025, 0.026, 0.01]);
  seam(navy, 0.003, [0.075, 0.18, 0.115], [0.087, 0.203, 0.115], [0.099, 0.18, 0.115]);
  attach('chest');

  tailored(
    jacket,
    [
      { y: -0.061, rx: 0.16, rz: 0.115 },
      { y: -0.023, rx: 0.174, rz: 0.121 },
      { y: -0.009, rx: 0.165, rz: 0.116, z: 0.002 },
      { y: 0.012, rx: 0.17, rz: 0.116, z: 0.004 },
      { y: 0.029, rx: 0.162, rz: 0.112, z: 0.004 },
      { y: 0.06, rx: 0.165, rz: 0.112, z: 0.005 },
      { y: 0.095, rx: 0.153, rz: 0.109, z: 0.005 },
      { y: 0.13, rx: 0.166, rz: 0.116, z: 0.004 },
      { y: 0.199, rx: 0.168, rz: 0.119, z: 0.008 },
    ],
    [2, 4, 6],
  );
  band(navy, -0.068, -0.028, 0.176, 0.123);
  seam(ink, 0.004, [0, -0.065, 0.12], [0, 0.02, 0.122], [0, 0.1, 0.118], [0, 0.173, 0.126]);
  for (const s of [-1, 1]) {
    seam(navy, 0.006, [s * 0.065, 0.072, 0.108], [s * 0.1, 0.019, 0.099], [s * 0.125, -0.017, 0.082]);
    seam(gold, 0.003, [s * 0.065, 0.073, 0.114], [s * 0.069, 0.056, 0.114]);
  }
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
    band(canvas, -0.098, -0.075, 0.074);
    attach(`upperArm${side}`);

    tailored(
      jacket,
      [
        { y: -0.236, rx: 0.044, rz: 0.044, x: s * 0.006, z: 0.004 },
        { y: -0.2, rx: 0.053, rz: 0.053, x: s * 0.005 },
        { y: -0.178, rx: 0.048, rz: 0.048, x: s * 0.005 },
        { y: -0.154, rx: 0.054, rz: 0.054, x: s * 0.005 },
        { y: -0.122, rx: 0.05, rz: 0.052, x: s * 0.002 },
        { y: -0.063, rx: 0.058, rz: 0.058 },
        { y: -0.034, rx: 0.054, rz: 0.054 },
        { y: -0.008, rx: 0.057, rz: 0.057 },
        { y: 0.008, rx: 0.051, rz: 0.051 },
      ],
      [2, 4, 6],
    );
    band(navy, -0.257, -0.214, 0.05, 0.05, s * 0.006, 0.004);
    band(canvas, -0.243, -0.234, 0.051, 0.051, s * 0.006, 0.004);
    if (side === 'L') {
      band(ink, -0.241, -0.222, 0.053, 0.053, 0.006, 0.004);
      paint(ink, box(point(0.057, -0.232, 0.004), 0.015, 0.043, 0.041));
      paint('#488382', box(point(0.065, -0.232, 0.004), 0.003, 0.032, 0.031));
    }
    attach(`lowerArm${side}`);

    oval(skin, [0, -0.04, 0], [0.026, 0.061, 0.045]);
    for (let i = 0; i < 4; i++) {
      const z = 0.029 - i * 0.019;
      const tip = [0.15, 0.159, 0.149, 0.131][i];
      const curled = s * (0.026 + 0.003 * i);
      seam(
        skin,
        [0.012, 0.011, 0.009, 0.008],
        [0, -0.071, z],
        [-s * 0.002, -0.094, z],
        [-s * 0.013, -tip * 0.85, z + 0.002],
        [-curled, -tip, z + 0.004],
      );
      oval(skin, [-curled, -tip, z + 0.004], [0.008, 0.009, 0.008]);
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
    paint('#345479', box(point(s * 0.078, -0.154, 0), 0.018, 0.036, 0.105));
    paint(gold, box(point(s * 0.078, -0.164, 0.046), 0.02, 0.012, 0.017));
    attach(`thigh${side}`);
    tailored(
      denim,
      [
        { y: -0.39, rx: 0.047, rz: 0.05, z: -0.006 },
        { y: -0.337, rx: 0.054, rz: 0.055, z: -0.006 },
        { y: -0.314, rx: 0.049, rz: 0.05, z: -0.006 },
        { y: -0.283, rx: 0.054, rz: 0.055, z: -0.01 },
        { y: -0.251, rx: 0.05, rz: 0.054, z: -0.01 },
        { y: -0.132, rx: 0.062, rz: 0.068, z: -0.013 },
        { y: -0.064, rx: 0.06, rz: 0.061, z: -0.005 },
        { y: -0.035, rx: 0.064, rz: 0.064 },
        { y: 0.005, rx: 0.061, rz: 0.063 },
      ],
      [2, 4, 6],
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
          { y: -0.054, rx: 0.058, rz: 0.131, z: 0.066 },
          { y: -0.025, rx: 0.058, rz: 0.13, z: 0.063 },
          { y: 0.013, rx: 0.055, rz: 0.091, z: 0.025 },
          { y: 0.044, rx: 0.052, rz: 0.06 },
        ],
        slices,
      ),
    );
    // Raised heel tape and a stitched side mark stay clear of the contact patch.
    paint(orange, box(point(0, 0.028, -0.06), 0.023, 0.073, 0.011));
    seam(orange, 0.006, [s * 0.056, 0.004, 0.02], [s * 0.06, -0.028, 0.056], [s * 0.054, -0.029, 0.126]);
    seam(canvas, 0.003, [s * 0.056, -0.013, 0.025], [s * 0.06, -0.038, 0.054], [s * 0.054, -0.039, 0.12]);
    paint(
      orange,
      loft(
        [
          { y: 0.024, rx: 0.057, rz: 0.085, z: 0.016 },
          { y: 0.041, rx: 0.054, rz: 0.067, z: 0.004 },
        ],
        slices,
      ),
    );
    for (let i = 0; i < 3; i++) {
      const y = 0.022 - i * 0.009;
      const z = 0.105 + i * 0.016;
      seam(canvas, 0.0035, [-0.029, y - 0.011, z], [0, y, z + 0.003], [0.029, y - 0.011, z]);
      if (!phone && i < 2)
        seam(canvas, 0.0025, [-0.027, y - 0.017, z + 0.014], [0, y - 0.004, z + 0.012], [0.027, y - 0.012, z]);
    }
    attach(`foot${side}`);
  }

  return () => {
    for (const mesh of meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
    if (meshes.length) {
      skinMaterial.dispose();
      cloth.dispose();
    }
    meshes.length = 0;
  };
}
