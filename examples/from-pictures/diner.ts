import * as T from 'three/webgpu';
import { buildFurnishing, FURNISHING_LAYOUT_SPECS } from '../../src/experimental/furnishings';
import { createShelfMaterial } from '../../src/experimental/materialsShelf/shelfMaterial';
import { getMaterialRecipe } from '../../src/experimental/materialsShelf/recipes';
import { batch, block, paint, pipe, put, sheet, quality, type Detail, type Model, type Point } from './forms';

const kinds = ['booth', 'stool', 'counter', 'menu_board'] as const;
// Gallery positions and camera windows stay the same when comparing.
const places: Point[] = [
  [-1.51, 0, 0],
  [-0.44, 0, 0.71],
  [0.84, 0, -0.05],
  [-1.51, 1.31, -0.23],
];
export const windows = [
  [1.06, 1.07],
  [0.53, 2.06],
  [0.38, 3.46],
  [0.69, 1.94],
  [0.34, 3.23],
];
function original(i: number, detail: Detail) {
  const root = new T.Group(),
    kind = kinds[i];
  const [width, depth, h] = FURNISHING_LAYOUT_SPECS[kind].footprint;
  const source = buildFurnishing({
    kind,
    width,
    depth,
    height: i === 1 ? 0.75 : h,
    seed: 19,
    lod: detail === 'Near' ? 'close' : detail === 'Far' ? 'far' : 'mid',
  });
  for (const part of source.parts) {
    const a = part.arrays,
      r = getMaterialRecipe(part.recipeId);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(a.positions, 3));
    g.setAttribute('normal', new T.BufferAttribute(a.normals, 3));
    g.setAttribute('uv', new T.BufferAttribute(a.uvs, 2));
    g.setIndex(new T.BufferAttribute(a.indices, 1));
    const m = paint(
      part.colorHex ?? r.baseColor,
      part.roughnessOverride ?? r.roughness,
      part.metalnessOverride ?? r.metalness,
    );
    m.emissive.set(part.emissiveHex ?? 0);
    m.emissiveIntensity = part.emissiveIntensity ?? 1;
    put(root, g, m);
  }
  return root;
}

export function diner(detail: Detail, current: boolean, piece = -1, installation?: 'room' | 'register'): Model {
  const root = new T.Group(),
    near = detail === 'Near',
    far = detail === 'Far',
    mid = detail === 'Middle',
    compact = !!installation && detail === 'Phone',
    q = compact ? 0.28 : quality(detail);
  const cherry = paint(0x790f1a, 0.225),
    ivory = paint(0xffebc9, 0.39),
    chrome = paint(0xe4ded4, 0.135, 0.98),
    dark = paint(0x211b1a);
  const steps = (n: number) => Math.max(4, Math.round(n * q));
  function bench(o: T.Group) {
    block(o, dark, [0, 0.05, 0], [1.22, 0.1, 0.63], 0.016);
    for (let i = 0; i < (far ? 1 : 4); i++)
      block(
        o,
        chrome,
        [0, far ? 0.146 : 0.106 + i * 0.029, 0],
        [1.27, far ? 0.113 : 0.031, 0.66],
        far || compact ? 0 : 0.014,
      );
    block(o, cherry, [0, 0.337, 0.095], [1.32, 0.286, 0.52], far ? 0.04 : 0.073);
    block(o, cherry, [0, 0.618, -0.245], [1.269, 0.862, 0.203], 0.087).rotation.x = -0.065;
    const count = far ? 0 : compact ? 6 : mid ? 6 : 12;
    for (let i = 0; i < count; i++) {
      const x = ((i + 0.5) / count - 0.5) * 1.19;
      // Keep the ridged highlight on each cushion with an open curved front.
      if (compact) {
        sheet(o, cherry, 4, 1, (u, v) => [
          x + ((u - 0.5) * 1.19) / count,
          0.43 + v * 0.598,
          -0.101 - 0.055 * v + 0.033 * Math.sin(u * Math.PI),
        ]);
        continue;
      }
      block(o, cherry, [x, 0.729, -0.144], [1.19 / count + 0.001, 0.598, 0.102], 0.049).rotation.x = -0.092;
    }
    // Three scallops, with a soft roll along the lower edge.
    for (const center of [-0.394, 0, 0.394]) {
      const trim = (u: number, v: number): Point => {
        const x = u * 2 - 1,
          y = 1.032 - 0.06 * x * x - v * (0.186 - 0.151 * Math.abs(x) ** 1.2);
        return [center + x * 0.198, y, -0.108 + (1 - y) * 0.12 + 0.015 * Math.sin(v * Math.PI)];
      };
      sheet(o, ivory, steps(22), near ? 7 : 3, trim);
      if (!far)
        pipe(
          o,
          ivory,
          0.006,
          Array.from({ length: 11 }, (_, i) => trim(i / 10, 1)),
          steps(24),
          compact ? 3 : 5,
        );
    }
    if (!far) {
      pipe(
        o,
        ivory,
        0.005,
        [
          [-0.64, 0.219, 0.32],
          [-0.64, 0.395, 0.33],
          [-0.602, 0.438, 0.349],
          [-0.34, 0.441, 0.35],
          [0, 0.443, 0.35],
          [0.34, 0.441, 0.35],
          [0.602, 0.438, 0.349],
          [0.64, 0.395, 0.33],
          [0.64, 0.219, 0.32],
        ],
        steps(70),
        compact ? 3 : 5,
      );
      for (const s of [-1, 1])
        pipe(
          o,
          ivory,
          0.006,
          [
            [s * 0.62, 0.46, -0.094],
            [s * 0.62, 0.77, -0.122],
            [s * 0.607, 0.955, -0.14],
            [s * 0.566, 1.016, -0.148],
            [s * 0.46, 1.035, -0.152],
          ],
          steps(24),
          compact ? 3 : 5,
        );
    }
  }
  function stool(o: T.Group) {
    function lathe(m: T.Material, points: number[][]) {
      put(
        o,
        new T.LatheGeometry(
          points.map(([r, h]) => new T.Vector2(r, h)),
          Math.max(12, steps(56)),
        ),
        m,
      );
    }
    lathe(chrome, [
      [0, 0],
      [0.18, 0],
      [0.183, 0.012],
      [0.178, 0.024],
      [0.119, 0.041],
      [0.084, 0.062],
      [0.059, 0.094],
      [0.04, 0.14],
      [0.038, 0.551],
      [0.113, 0.561],
      [0.208, 0.568],
      [0.211, 0.62],
      [0, 0.622],
    ]);
    lathe(cherry, [
      [0, 0.61],
      [0.208, 0.61],
      [0.219, 0.625],
      [0.22, 0.692],
      [0.213, 0.719],
      [0.185, 0.738],
      [0.129, 0.746],
      [0, 0.75],
    ]);
    function ring(m: T.Material, y: number, r: number, w: number) {
      put(o, new T.TorusGeometry(r, w, steps(10), Math.max(12, steps(52))), m, [0, y, 0]).rotation.x = Math.PI / 2;
    }
    ring(chrome, 0.253, 0.197, 0.013);
    if (!far && !compact) {
      ring(chrome, 0.022, 0.178, 0.006);
      ring(chrome, 0.14, 0.043, 0.004);
    }
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      pipe(
        o,
        chrome,
        0.007,
        [
          [0, 0.253, 0],
          [0.197 * Math.cos(a), 0.253, 0.197 * Math.sin(a)],
        ],
        1,
        6,
      );
    }
    ring(ivory, 0.702, 0.218, 0.0045);
    if (!far && !compact) for (const y of [0.57, 0.59, 0.61]) ring(chrome, y, 0.21, 0.009);
  }
  function counter(o: T.Group) {
    const walnut =
      far || installation ? paint(0x633f2a) : createShelfMaterial(getMaterialRecipe('wood_oiled')).material;
    const mint = paint(0x72bcae, 0.36, 0.08),
      enamel = paint(0x94af8f, 0.31, 0.18);
    block(o, walnut, [0, 0.08, 0], [2.24, 0.16, 0.74], 0.041);
    block(o, far ? mint : paint(0x357e76, 0.48), [0, 0.49, 0], [2.306, 0.694, 0.808], 0.054);
    if (!far) {
      for (let i = -13; i <= 13; i += compact ? 2 : 1)
        for (const s of [-1, 1])
          block(o, mint, [i * 0.082, 0.49, s * 0.404], [compact ? 0.157 : 0.078, 0.687, 0.024], near ? 0.01 : 0);
      if (!compact)
        for (let i = -4; i <= 4; i++)
          for (const s of [-1, 1])
            block(o, mint, [1.15 * s, 0.49, i * 0.081], [0.024, 0.687, 0.077], near ? 0.01 : 0);
    }
    for (let i = 0; i < (far ? 1 : 4); i++)
      block(
        o,
        chrome,
        [0, far ? 0.879 : 0.847 + i * 0.031, 0],
        [2.4, far ? 0.12 : 0.034, 0.886],
        far || compact ? 0 : 0.015,
      );
    block(o, ivory, [0, 0.967, 0], [2.397, 0.065, 0.884], 0.029);
    if (installation === 'room') return;
    // Mint till with a cash drawer, curved key deck and right-hand crank.
    const x = 0.045;
    block(o, enamel, [x, 1.065, 0], [0.51, 0.13, 0.449], 0.017);
    block(o, dark, [x, 1.062, 0.226], [0.467, 0.095, 0.009]);
    block(o, enamel, [x, 1.062, 0.231], [0.456, 0.085, 0.01]);
    block(o, enamel, [x, 1.239, -0.061], [0.424, 0.249, 0.302], 0.058);
    block(o, enamel, [x, 1.355, -0.124], [0.425, 0.115, 0.178], 0.042);
    block(o, enamel, [x, 1.176, 0.125], [0.4, 0.118, 0.094], 0.016);
    block(o, dark, [x, 1.359, -0.034], [0.34, 0.041, 0.009]);
    block(o, enamel, [x, 1.212, 0.085], [0.407, 0.082, 0.263], 0.022).rotation.x = 0.81;
    if (!far) {
      for (let row = 0; row < 4; row++)
        for (let key = 0; key < 4; key++) {
          put(o, new T.CylinderGeometry(0.021, 0.017, 0.031, near ? 14 : 7), ivory, [
            x + (key - 1.5) * 0.07,
            1.179 + 0.042 * row,
            0.202 - 0.04 * row,
          ]).rotation.x = 0.81;
        }
      pipe(
        o,
        chrome,
        0.011,
        [
          [x + 0.2, 1.21, 0],
          [x + 0.24, 1.21, 0],
          [x + 0.245, 1.29, 0],
          [x + 0.301, 1.29, 0],
        ],
        steps(15),
      );
      block(o, ivory, [x + 0.329, 1.29, 0], [0.081, 0.037, 0.038], 0.016);
      put(o, new T.SphereGeometry(0.014, 8, 6), chrome, [x, 1.061, 0.239]);
    }
  }
  function sign(o: T.Group) {
    const navy = paint(0x102942, 0.31, 0.41);
    const body = put(o, new T.CylinderGeometry(0.45, 0.45, 0.108, Math.max(18, steps(72))), navy, [0, 0.281, 0]);
    body.scale.z = 0.623;
    body.rotation.x = Math.PI / 2;
    function luminous(color: number) {
      const m = paint(color, 0.25);
      m.emissive.setHex(color);
      m.emissiveIntensity = 1.5;
      return m;
    }
    const aqua = luminous(0x23fdf7),
      cream = luminous(0xffd082),
      coral = luminous(0xff3822);
    const glow = new T.MeshBasicMaterial({
      color: 0xffba77,
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.105,
      depthWrite: false,
    });
    function tube(m: T.Material, pts: Point[], n = 24) {
      pipe(o, m, 0.008, pts, steps(n), steps(8));
      if (near) pipe(o, glow, 0.018, pts, steps(n), 6);
    }
    function arc(
      m: T.Material,
      x: number,
      y: number,
      w: number,
      h: number,
      from = 0,
      to = Math.PI * 2,
      z = 0.072,
    ) {
      tube(
        m,
        Array.from({ length: 25 }, (_, j) => {
          const a = from + ((to - from) * j) / 24;
          return [x + w * Math.cos(a), y + h * Math.sin(a), z];
        }),
        w > 0.3 ? 64 : 36,
      );
    }
    arc(aqua, 0, 0.281, 0.39, 0.223);
    arc(cream, -0.006, 0.295, 0.154, 0.021);
    tube(cream, [
      [-0.16, 0.295, 0.072],
      [-0.135, 0.217, 0.072],
      [-0.075, 0.157, 0.072],
      [0, 0.144, 0.072],
      [0.081, 0.162, 0.072],
      [0.128, 0.211, 0.072],
      [0.148, 0.295, 0.072],
    ]);
    tube(cream, [
      [0.148, 0.259, 0.073],
      [0.191, 0.284, 0.073],
      [0.22, 0.26, 0.073],
      [0.202, 0.226, 0.073],
      [0.133, 0.201, 0.073],
    ]);
    arc(coral, 0, 0.143, 0.221, 0.051, 2.24, 7.19);
    for (const x of [-0.057, 0, 0.057])
      tube(
        cream,
        [
          [x, 0.337, 0.07],
          [x - 0.011, 0.37, 0.07],
          [x + 0.013, 0.411, 0.07],
          [x, 0.442 + (x === 0 ? 0.026 : 0), 0.07],
        ],
        16,
      );
    if (!far && !compact)
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI * 0.5;
        put(o, new T.SphereGeometry(0.012, 9, 5), chrome, [
          0.425 * Math.cos(a),
          0.281 + 0.259 * Math.sin(a),
          0.055,
        ]);
      }
  }
  for (const [i, build] of [bench, stool, counter, sign].entries()) {
    if (piece >= 0 && i !== piece) continue;
    const o = current ? original(i, detail) : new T.Group();
    if (!current) {
      build(o);
      batch(o);
    }
    if (piece < 0) o.position.set(...places[i]);
    o.name = kinds[i];
    root.add(o);
  }
  return {
    root,
    update(t) {
      root.rotation.y = 0.43 * Math.sin(t * 0.94);
    },
  };
}
