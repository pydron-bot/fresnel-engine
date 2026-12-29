import { attribute, vec3 } from 'three/tsl';
import * as T from 'three/webgpu';
import { createHeroSedan } from '../night-drive/vehicles/heroSedan';
import { curve, lerp, smooth } from '../studio-person/mesh';
import {
  block as box,
  batch,
  paint,
  put,
  pipe,
  quality,
  sheet,
  type Point,
  type Detail,
  type Model,
} from './forms';

export function currentSedan(detail: Detail): Model {
  const old = createHeroSedan({ showroom: true, phone: detail !== 'Near', paint: 'silver' });
  return {
    root: old.root,
    update(t) {
      for (const w of old.wheels) w.rotation.x = t * 2;
    },
    dispose: () => old.dispose(),
  };
}
// +Z is the nose. Scale the 981-pixel elevation to 4.86 m between bumpers.
export function sedan(detail: Detail): Model {
  const root = new T.Group(),
    middle = detail === 'Middle',
    far = detail === 'Far',
    q = middle ? 0.235 : detail === 'Phone' ? 0.43 : quality(detail),
    n = (v: number) => Math.max(3, Math.round(q * v));
  function block(o: T.Object3D, m: T.Material, p: Point, size: Point, r = 0) {
    return box(o, m, p, size, middle || far ? 0 : r);
  }
  const teal = new T.MeshPhysicalMaterial({
    color: 0x21585e,
    metalness: 0.69,
    roughness: 0.165,
    clearcoat: 1,
    clearcoatRoughness: 0.046,
    envMapIntensity: 1.45,
    side: T.DoubleSide,
  });
  const seal = paint(0x14191b, 0.48),
    rubber = paint(0x222426, 0.86),
    chrome = paint(0xd6d9d8, 0.22, 0.66);
  const leather = paint(0x382e2a, 0.78);
  const glass = new T.MeshPhysicalNodeMaterial({
    color: 0x142933,
    roughness: 0.048,
    metalness: 0.14,
    clearcoat: 1,
    clearcoatRoughness: 0.025,
    envMapIntensity: 1.65,
    transparent: !far,
    opacity: far ? 1 : 0.49,
    depthWrite: far,
    side: T.DoubleSide,
    forceSinglePass: true,
  });
  const white = new T.MeshBasicMaterial({ color: 0xfffdf2, side: T.DoubleSide }),
    red = paint(0xbe3128, 0.25, 0.1);
  red.emissive.setHex(0x591113);
  const front = 1.5,
    rear = -1.51,
    hub = 0.37,
    arch = 0.402;
  const brushed = paint(0x666a6b, 0.4, 0.6);
  const doors: T.Group[] = [],
    wheels: T.Group[] = [];
  const sections = [-2.43, -2.37, -2.21, -1.84, -1.51, -1.04, 0, 0.91, 1.5, 1.91, 2.18, 2.34, 2.43];
  const belt = (z: number) =>
    curve(sections, [0.93, 1.065, 1.095, 1.105, 1.098, 1.085, 1.064, 1.038, 1.018, 0.964, 0.907, 0.847, 0.736], z);
  const half = (z: number) =>
    curve(sections, [0.636, 0.808, 0.908, 0.939, 0.943, 0.922, 0.918, 0.918, 0.944, 0.94, 0.898, 0.804, 0.642], z);
  const direction = (z: number) => (z > 0 ? front : rear);
  function edge(z: number) {
    const dz = Math.abs(z - direction(z));
    return dz <= arch
      ? hub + Math.sqrt(Math.max(0, arch * arch - dz * dz))
      : 0.148 + 0.087 * smooth(-z, 1.89, 2.43);
  }
  function flank(z: number, y: number) {
    const h = belt(z),
      r = Math.hypot(z - direction(z), Math.max(0, y - hub)) - arch;
    return (
      half(z) -
      0.043 * (1 - smooth(y, 0.18, 0.385)) -
      0.086 * smooth(y, h - 0.146, h) +
      0.018 * (1 - smooth(r, 0.008, 0.073)) -
      0.016 * Math.exp(-(((y - 0.4) / 0.084) ** 2))
    );
  }

  for (const s of [-1, 1]) {
    for (const [lo, hi, door] of [
      [-2.43, -0.91, 0],
      [-0.91, -0.23, 1],
      [-0.23, 0.93, 1],
      [0.93, 2.43, 0],
    ]) {
      const node = door ? new T.Group() : root;
      if (door) {
        root.add(node);
        doors.push(node);
        node.name = (hi > 0 ? 'Front' : 'Rear') + (s > 0 ? ' left' : ' right');
        node.position.set(s * 0.896, 0, hi);
      }
      const rel = (x: number, y: number, z: number): Point => [s * x - node.position.x, y, z - node.position.z];
      const a = lo + 0.002,
        b = hi - 0.002;
      // Sample by angle around each opening. Duplicate its end stations at
      // sill height to turn down the two jambs instead of stretching a quad.
      const line: [number, number][] = [];
      function span(x: number, y: number, count: number) {
        for (let i = 0; i <= count; i++) {
          const z = lerp(x, y, i / count);
          line.push([z, edge(z)]);
        }
      }
      if (door) span(a, b, far ? 2 : n(12));
      else {
        const z = lo > 0 ? front : rear;
        span(a, z - arch - 0.0001, n(13));
        for (let j = 0; j <= n(42); j++) {
          const t = (Math.PI * j) / n(42);
          line.push([z - arch * Math.cos(t), hub + arch * Math.sin(t)]);
        }
        span(z + arch + 0.0001, b, n(13));
      }
      sheet(node, teal, line.length - 1, far ? 2 : n(19), (u, v, i) => {
        const [z, y0] = line[i],
          y = lerp(y0, belt(z), v);
        return rel(flank(z, y), y, z);
      });
      sheet(node, seal, line.length - 1, 1, (u, v, i) => {
        const [z, y] = line[i];
        return rel(flank(z, y) - v * 0.222, y, z);
      });
      if (door) {
        if (far) continue;
        sheet(node, seal, 1, 1, (u, v) => rel(0.833, lerp(0.205, 1.04, v), lerp(a, b, u)));
        for (const z of [a, b])
          sheet(node, teal, 1, 6, (u, v) => {
            const y = lerp(0.18, belt(z), v);
            return rel(lerp(0.833, flank(z, y), u), y, z);
          });
        block(node, seal, rel(0.94, 0.912, a + 0.175), [0.022, 0.052, 0.218], 0.01);
        block(node, teal, rel(0.953, 0.916, a + 0.175), [0.012, 0.031, 0.196], 0.006);
      }
    }
    block(root, seal, [s * 0.866, 0.186, 0], [0.064, 0.06, 2.12], 0.024);
    const archSegments = n(44);
    for (const z of [front, rear]) {
      if (!far) {
        sheet(root, seal, archSegments, 1, (u, v) => {
          const a = Math.PI * u;
          return [s * (0.652 + 0.24 * v), hub + (arch - 0.002) * Math.sin(a), z + (arch - 0.002) * Math.cos(a)];
        });
        sheet(root, seal, n(34), 1, (u, v) => [
          s * 0.652,
          lerp(0.182, hub + Math.sin(Math.PI * u) * arch, v),
          z + arch * Math.cos(Math.PI * u),
        ]);
        // Follow the same wheel cut with the rolled edge of the painted fender.
        const lip = Array.from({ length: 25 }, (_, i): Point => {
          const a = (Math.PI * i) / 24,
            y = hub + Math.sin(a) * (arch + 0.012),
            d = z + Math.cos(a) * (arch + 0.012);
          return [s * flank(d, y), y, d];
        });
        pipe(root, teal, 0.008, lip, n(48), 5);
      }
      const wheel = new T.Group();
      wheel.position.set(s * 0.771, hub, z);
      root.add(wheel);
      wheels.push(wheel);
      wheel.name = (z > 0 ? 'Front' : 'Rear') + (s > 0 ? ' left' : ' right') + ' wheel';
      if (far) {
        put(wheel, new T.CylinderGeometry(0.368, 0.368, 0.253, 12), rubber).rotation.z = Math.PI / 2;
        put(wheel, new T.CircleGeometry(0.245, 10), brushed, [s * 0.13, 0, 0]).rotation.y = Math.PI / 2;
        for (let i = 0; i < 3; i++)
          block(wheel, seal, [s * 0.136, 0, 0], [0.01, 0.44, 0.021]).rotation.x = (i * Math.PI) / 3;
        continue;
      }
      const radial = Math.max(16, n(54));
      const tire = [
        [0.242, -0.119],
        [0.322, -0.115],
        [0.363, -0.091],
        [0.372, -0.061],
        [0.372, 0.066],
        [0.367, 0.088],
        [0.352, 0.107],
        [0.294, 0.122],
        [0.259, 0.12],
        [0.252, 0.11],
      ];
      sheet(wheel, rubber, radial, tire.length - 1, (u, v, i, j) => [
        s * tire[j][1],
        tire[j][0] * Math.sin(u * 2 * Math.PI),
        tire[j][0] * Math.cos(u * 2 * Math.PI),
      ]);
      const disc = (mat: T.Material, x: number, r: number, w: number) => {
        put(wheel, new T.CylinderGeometry(r, r, w, radial), mat, [s * x, 0, 0]).rotation.z = Math.PI / 2;
      };
      disc(seal, 0.028, 0.257, 0.13);
      if (q > 0.25) {
        const rotor = brushed;
        disc(rotor, 0.093, 0.199, 0.008);
        for (let i = 0; i < 5; i++) {
          const a = (i * 2 * Math.PI) / 5;
          put(wheel, new T.CylinderGeometry(0.009, 0.009, 0.01, 6), seal, [
            s * 0.125,
            Math.sin(a) * 0.058,
            Math.cos(a) * 0.058,
          ]).rotation.z = Math.PI / 2;
        }
      }
      disc(chrome, 0.107, 0.075, 0.035);
      disc(seal, 0.128, 0.043, 0.006);
      disc(chrome, 0.136, 0.033, 0.01);
      put(wheel, new T.TorusGeometry(0.252, 0.012, 5, radial), chrome, [s * 0.113, 0, 0]).rotation.y = Math.PI / 2;
      for (let i = 0; i < 8; i++) {
        const t = (i * Math.PI) / 4;
        block(
          wheel,
          chrome,
          [s * 0.109, 0.16 * Math.cos(t), 0.16 * Math.sin(t)],
          [0.023, 0.175, 0.065],
          q > 0.6 ? 0.007 : 0,
        ).rotation.x = t;
      }
    }
  }
  const cabin = [-1.97, -1.73, -1.43, -1.17, -0.93, -0.61, -0.28, 0.01, 0.26, 0.51, 0.76, 0.975];
  const roof = (z: number) =>
    curve(cabin, [1.106, 1.204, 1.349, 1.446, 1.504, 1.543, 1.552, 1.532, 1.477, 1.349, 1.192, 1.038], z);
  const roofW = (z: number) =>
    curve(cabin, [0.815, 0.755, 0.687, 0.651, 0.629, 0.624, 0.625, 0.634, 0.656, 0.705, 0.764, 0.828], z);
  for (const [a, b] of [
    [-2.43, -1.97],
    [-1.97, -1.04],
    [-1.04, 0.234],
    [0.234, 0.975],
    [0.975, 2.43],
  ]) {
    sheet(root, a === -1.97 || a === 0.234 ? glass : teal, far ? 3 : n(26), far ? 4 : n(30), (u, v) => {
      const z = lerp(a, b, v),
        t = 2 * u - 1;
      const cover = a === -2.43 || a === 0.975;
      return [t * (cover ? flank(z, belt(z)) : roofW(z)), (cover ? belt(z) : roof(z)) + 0.026 * (1 - t * t), z];
    });
  }
  const pillar = (z: number, s: number, v: number): Point => [
    s * lerp(flank(z, belt(z)), roofW(z), v),
    lerp(belt(z), roof(z), v),
    z,
  ];
  for (const s of [-1, 1]) {
    for (const [lo, hi] of [
      [-1.97, -1.22],
      [-1.22, -0.23],
      [-0.23, 0.975],
    ]) {
      const door = doors[(s > 0 ? 2 : 0) + (hi === 0.975 ? 1 : 0)];
      const parent = lo === -1.97 ? root : door;
      const local = (p: Point): Point => [p[0] - parent.position.x, p[1], p[2] - parent.position.z];
      sheet(parent, lo === -1.97 ? teal : glass, far ? 4 : n(26), far ? 1 : 3, (u, v) =>
        local(pillar(lerp(lo, hi, u), s, v)),
      );
      if (far) {
        sheet(parent, seal, 1, 1, (u, v) => local(pillar(lo + u * 0.065, s, v)));
        continue;
      }
      const at = (u: number, v: number) => local(pillar(lerp(lo, hi, u), s, v));
      const line = (v: number) => Array.from({ length: 11 }, (_, i) => at(i / 10, v));
      pipe(parent, seal, 0.028, line(1), n(25));
      pipe(
        root,
        teal,
        0.014,
        line(1)
          .map(([x, y, z]) => [x + parent.position.x, y, z + parent.position.z] as Point)
          .map(([x, y, z]) => [x, y + 0.019, z]),
        n(25),
      );
      pipe(parent, seal, 0.019, line(0), n(17));
      if (lo !== -1.97) {
        // A bead follows the entire glass opening, including the lower
        // edge that moves with the door. Keep it proud of the rubber.
        for (const v of [0, 1]) {
          const bead: Point[] = line(v).map(([x, y, z]) => [x + s * (v ? 0.027 : 0.019), y + (v ? 0.008 : 0), z]);
          pipe(parent, chrome, 0.008, bead, n(18), 4);
        }
      }
      if (lo !== -1.97)
        sheet(parent, seal, 2, 8, (u, v) => {
          const p = local(pillar(lo + u * 0.085 + 0.032 * v, s, v));
          p[0] += s * 0.007;
          return p;
        });
      if (lo !== -1.97) {
        sheet(parent, seal, 1, 6, (u, v) => local(pillar(hi - 0.025 * u, s, v)));
        const inner = local([s * 0.825, 0.656, (lo + hi) * 0.5]);
        block(parent, leather, inner, [0.035, 0.221, hi - lo - 0.115], 0.017);
        block(parent, seal, [inner[0] - s * 0.029, 0.597, inner[2]], [0.101, 0.058, (hi - lo) * 0.6], 0.02);
      }
      if (hi === 0.975) {
        block(parent, teal, local([s * 0.991, 1.119, 0.63]), [0.24, 0.119, 0.16], 0.055);
        block(parent, chrome, local([s * 1.005, 1.116, 0.553]), [0.185, 0.077, 0.022], 0.011);
        block(parent, seal, local([s * 0.897, 1.046, 0.604]), [0.172, 0.055, 0.065], 0.023);
      }
    }
    if (far) continue;
    for (const z of [0.32, -0.76]) {
      block(root, leather, [s * 0.404, 0.405, z], [0.574, 0.184, 0.537], 0.078);
      block(root, leather, [s * 0.404, 0.776, z - 0.213], [0.554, 0.686, 0.157], 0.077).rotation.x = -0.16;
      block(root, leather, [s * 0.404, 1.186, z - 0.286], [0.301, 0.231, 0.147], 0.071);
    }
  }
  if (!far) {
    block(root, seal, [0, 0.852, 0.855], [1.58, 0.142, 0.403], 0.065);
    block(root, seal, [0, 0.785, 0.925], [1.605, 0.288, 0.393], 0.089);
    put(root, new T.TorusGeometry(0.165, 0.019, 7, n(48)), seal, [0.4, 0.924, 0.608]).rotation.x = 0.38;
    for (const z of [0.234, -1.04]) {
      const w = roofW(z);
      pipe(
        root,
        seal,
        0.019,
        [
          [-w, roof(z), z],
          [0, roof(z) + 0.021, z],
          [w, roof(z), z],
        ],
        n(18),
      );
    }
    for (const s of [-1, 1]) {
      for (const z of [0.32, -0.76]) {
        for (const edge of [-1, 1])
          block(
            root,
            leather,
            [s * 0.404 + edge * 0.219, 0.798, z - 0.142],
            [0.11, 0.554, 0.126],
            0.047,
          ).rotation.x = -0.16;
      }
      const frame = [0.975, 0.87, 0.625, 0.412, 0.234].map((z) => pillar(z, s, 1));
      pipe(root, seal, 0.023, frame, n(21));
      pipe(
        root,
        teal,
        0.025,
        frame.map(([x, y, z]) => [x + s * 0.008, y + 0.008, z]),
        n(21),
      );
    }
  }
  block(root, seal, [0, 0.226, 0], [1.661, 0.068, 2.15]);
  for (const s of [-1, 1]) {
    const z = 2.428 * s;
    if (!far) {
      // Return the lower bumper to the liners. From an oblique view the
      // projecting tyre used to be visible through a gap below the nose.
      for (const side of [-1, 1]) {
        sheet(root, rubber, n(12), 2, (u, v) => {
          const d = s * lerp(1.93, 2.427, u);
          return [side * (flank(d, edge(d)) - 0.017 - v * 0.025), edge(d) + 0.018 - v * 0.058, d];
        });
      }
      block(root, seal, [0, edge(z) - 0.003, z], [1.197, 0.041, 0.055], 0.012);
    }
    sheet(root, teal, far ? 4 : n(32), far ? 3 : n(22), (u, v) => {
      const y = lerp(edge(z), belt(z), v);
      // Crown the face between the two corners. A second shoulder
      // catches the light above the plate recess.
      const across = 2 * u - 1;
      const bow =
        (1 - across ** 2) * (0.023 * Math.sin(Math.PI * v) + (s < 0 ? 0.025 : 0.012) * Math.sin(Math.PI * v * 3));
      return [across * flank(z, y), y, z + s * bow];
    });
    for (const lr of [-1, 1]) {
      const y = s > 0 ? 0.714 : 0.948;
      const path: Point[] = [
        [lr * 0.46, y - 0.016, z - s * 0.008],
        [lr * 0.606, y, z - s * 0.009],
        [lr * 0.735, y + 0.019, s * 2.365],
        [lr * 0.813, y + 0.04, s * 2.286],
      ];
      if (far) {
        block(root, s > 0 ? white : red, [lr * 0.602, y, z], [0.29, 0.076, 0.051]);
        continue;
      }
      // Angle the pods around the bumper. A dark backing, metallic
      // lip and running light sit at different depths behind one lens.
      const shift = (lift: number, depth: number): Point[] =>
        path.map(([x, h, d], i) => [x + (lr * depth * i) / 3, h + lift, d + s * depth * (1 - i / 6)]);
      const steps = n(16);
      pipe(root, seal, 0.063, path, steps, 8);
      pipe(root, chrome, 0.009, shift(-0.042, 0.049), steps, 4);
      pipe(root, s > 0 ? white : red, 0.013, shift(0.025, 0.061), steps, 6);
      sheet(root, glass, steps, 3, (u, v) => {
        const key = Math.min(2, Math.floor(u * 3));
        const pt = shift((v - 0.5) * 0.098, 0.067 + 0.015 * Math.sin(v * Math.PI));
        return pt[key].map((p, i) => lerp(p, pt[key + 1][i], u * 3 - key)) as Point;
      });
      if (!middle) {
        for (const x of [0.506, 0.576]) {
          put(root, new T.CircleGeometry(0.025, 12), chrome, [lr * x, y - 0.017, z + s * 0.055]).rotation.y =
            s < 0 ? Math.PI : 0;
          put(root, new T.CircleGeometry(0.018, 10), s > 0 ? white : red, [
            lr * x,
            y - 0.017,
            z + s * 0.059,
          ]).rotation.y = s < 0 ? Math.PI : 0;
        }
      }
    }
    if (s > 0) {
      sheet(root, seal, far ? 4 : middle ? 10 : 24, far ? 1 : middle ? 2 : 6, (u, v) => [
        (u - 0.5) * (1.401 - 0.21 * v),
        0.233 + 0.306 * v + 0.022 * Math.sin(Math.PI * u),
        z + 0.052 - 0.023 * (2 * u - 1) ** 4,
      ]);
    }
    if (s > 0 && q > 0.25)
      for (let i = -11; i <= 11; i++)
        block(root, rubber, [i * 0.048, 0.395, z + 0.059], [0.009, 0.244, 0.008]).rotation.z = 0.25;
    if (s < 0) {
      block(root, seal, [0, 0.687, -2.451], [0.582, 0.205, 0.016], 0.008);
      if (!far) {
        // A fine red light bar sits below the deck lid, above the plate.
        const brow: Point[] = [
          [-0.61, 0.929, -2.457],
          [0, 0.901, -2.47],
          [0.61, 0.929, -2.457],
        ];
        pipe(root, seal, 0.027, brow, n(23), 5);
        pipe(
          root,
          red,
          0.009,
          brow.map(([x, y, z]) => [x, y + 0.005, z - 0.026]),
          n(24),
          5,
        );
        block(root, seal, [0, 0.291, -2.456], [1.19, 0.126, 0.085], 0.028);
        for (const side of [-1, 1]) {
          block(root, red, [side * 0.494, 0.364, -2.479], [0.152, 0.033, 0.018]);
          block(root, brushed, [side * 0.412, 0.256, -2.504], [0.181, 0.071, 0.027]);
          block(root, seal, [side * 0.412, 0.256, -2.519], [0.157, 0.056, 0.019]);
        }
      }
    }
    block(root, chrome, [0, s > 0 ? 0.434 : 0.708, z + (s > 0 ? 0.064 : 0.045) * s], [0.517, 0.145, 0.046], 0.014);
  }
  for (const s of [-1, 1]) {
    if (far) continue;
    // The hood seam follows the crown in side elevation.
    const points = Array.from({ length: 14 }, (_, i): Point => {
      const z = lerp(0.983, 2.39, i / 13);
      const x = flank(z, belt(z)) * 0.874;
      return [s * x, belt(z) + 0.007, z];
    });
    pipe(root, seal, 0.0038, points, n(28), 4);
    for (const z of [-0.908, -0.229, 0.929]) {
      const seam = Array.from({ length: 10 }, (_, i): Point => {
        const y = lerp(0.193, belt(z), i / 9);
        return [s * flank(z, y), y, z];
      });
      pipe(root, seal, 0.004, seam, n(15), 4);
    }
  }
  {
    // Pack opaque paint, rubber and trim per vertex. Every hinge and axle
    // still moves, but changing finish no longer costs a draw per part.
    const finish = attribute('finish', 'vec2');
    const surface = attribute('surface', 'vec2');
    const material = new T.MeshPhysicalNodeMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      envMapIntensity: teal.envMapIntensity,
      clearcoat: 1,
      clearcoatRoughness: teal.clearcoatRoughness,
    });
    material.roughnessNode = finish.x;
    material.metalnessNode = finish.y;
    material.clearcoatNode = surface.x;
    // The lamp strips share a batch with the body. Retain their light
    // output after merging, including on the phone.
    material.emissiveNode = vec3(attribute('color', 'vec3')).mul(surface.y);
    root.traverse((o) => {
      if (!(o instanceof T.Mesh) || o.material.transparent) return;
      const m = o.material as T.MeshStandardMaterial;
      const g = o.geometry,
        count = g.attributes.position.count;
      const rgb = new Float32Array(count * 3),
        pairs = new Float32Array(count * 2),
        surfaceData = new Float32Array(count * 2);
      for (let j = 0; j < count; j++) {
        m.color.toArray(rgb, j * 3);
        pairs[j * 2] = m.roughness ?? 0.48;
        pairs[j * 2 + 1] = m.metalness ?? 0;
        surfaceData[j * 2] = m === teal || o.material === glass ? 1 : 0;
        surfaceData[j * 2 + 1] = o.material === white ? 1.1 : m === red ? 0.66 : 0;
      }
      g.setAttribute('color', new T.BufferAttribute(rgb, 3));
      g.setAttribute('finish', new T.BufferAttribute(pairs, 2));
      g.setAttribute('surface', new T.BufferAttribute(surfaceData, 2));
      o.material = material;
    });
  }
  batch(root);
  return {
    root,
    update(t, open) {
      wheels.forEach((w) => (w.rotation.x = t * 2));
      doors.forEach((d, i) => (d.rotation.y = open ? (i < 2 ? 1 : -1) * 0.79 : 0));
    },
  };
}
