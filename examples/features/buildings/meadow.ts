import * as T from 'three/webgpu';
import type { CottageSite } from '../../../src/experimental/buildings/village';
import { plot, vergeDistance } from './lane';
import { sample } from '../../../src/experimental/buildings/layout';

export const hill = (x: number, z: number) =>
  1.6 * Math.sin(x * 0.072 + z * 0.02) + 1.35 * Math.cos(z * 0.089) - 1.35;

// A level terrace under each house blends back into a continuous hillside.
export function meadow(sites: CottageSite[], night: boolean) {
  const many = sites.length > 4;
  const area = many ? 240 : sites.length > 1 ? 96 : 48;
  const plots = sites.map((site) => ({
    site,
    ...plot(site),
    shadowOffset: plot(site).local(1.85, -1.38),
    door: site.house.plan.openings.find((o) => o.door)!,
  }));
  const segments = many ? 200 : 144;
  const plane = new T.PlaneGeometry(area, area, segments, segments).rotateX(-Math.PI / 2);
  const p = plane.attributes.position,
    colors: number[] = [];
  const dark = night ? new T.Color(0x6b7598) : new T.Color(0xffffff);
  const color = new T.Color(),
    grass = new T.Color('#8da559'),
    light = new T.Color('#b4bc68'),
    dirt = new T.Color('#c79d72');
  function ground(x: number, z: number) {
    const height = many ? hill(x, z) : 0;
    let weight = 0,
      level = height,
      path = 0,
      shade = 1;
    if (many) {
      const edge = vergeDistance(x, z);
      path = (1 - T.MathUtils.smoothstep(edge, 2.28, 3.54)) * (0.84 + 0.16 * Math.cos((edge - 1) * 3));
    }
    for (const { site: s, local, door, shadowOffset } of plots) {
      const r = s.house.recipe;
      if (Math.abs(x - s.x) > 19 || Math.abs(z - s.z) > 19) continue;
      const { a, b } = local(x - s.x, z - s.z);
      const dx = Math.max(0, Math.abs(a) - r.width / 2),
        dz = Math.max(0, Math.abs(b) - r.depth / 2);
      const distance = Math.hypot(dx, dz);
      const k = 1 - T.MathUtils.smoothstep(distance, 1.35, 4.1);
      if (k > weight) {
        level = s.y;
        weight = k;
      }
      const off = Math.abs(a - (door.left + door.right) / 2 - 0.42 * Math.sin(dz * 0.76));
      if (b > 0)
        path = Math.max(
          path,
          (1 - T.MathUtils.smoothstep(off, 0.65, 1.27)) *
            (1 - T.MathUtils.smoothstep(dz, many ? 9.5 : 9, many ? 11.6 : 15)),
        );
      if (many && b > 0 && dx < 1.3 && off > 1) {
        const bed = Math.max(Math.abs(dz - 2.38), dx, 2 - off);
        shade = Math.min(shade, 0.44 + 0.56 * T.MathUtils.smoothstep(bed, 0.4, 1.33));
      }
      const shadow = Math.hypot(
        Math.max(0, Math.abs(a - shadowOffset.a) - r.width * 0.5),
        Math.max(0, Math.abs(b - shadowOffset.b) - r.depth * 0.5),
      );
      shade = Math.min(
        shade,
        0.53 + 0.47 * T.MathUtils.smoothstep(distance, 0, 1.25),
        0.65 + 0.35 * T.MathUtils.smoothstep(shadow, 0, 1.26),
      );
    }
    return { y: height + (level - height) * weight - 0.052, path, shade };
  }
  for (let i = 0; i < p.count; i++) {
    const spread = (v: number) => v * (1 + Math.max(0, (Math.abs(v) * 2) / area - 0.87) ** 2 * 200);
    const x = spread(p.getX(i)),
      z = spread(p.getZ(i));
    p.setX(i, x);
    p.setZ(i, z);
    const { y, path, shade } = ground(x, z);
    p.setY(i, y);
    color
      .copy(grass)
      .lerp(
        light,
        0.44 + 0.14 * Math.sin(x * 0.45 + z * 0.37) + 0.18 * Math.cos(z * 0.72) + 0.1 * Math.sin(z * 3 + x),
      );
    color
      .lerp(dirt, path)
      .multiplyScalar(shade * (0.91 + 0.15 * sample(88, i)))
      .multiply(dark);
    colors.push(...color.toArray());
  }
  plane.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const positions: number[] = [],
    inks: number[] = [];
  function tri(a: number[], b: number[], c: number[], paint: number, gain = 1) {
    positions.push(...a, ...b, ...c);
    color.setHex(paint).multiplyScalar(gain).multiply(dark);
    for (let i = 0; i < 3; i++) inks.push(...color.toArray());
  }
  // Wildflower tufts. Leave the path through each doorway clear.
  for (const { site, here } of plots) {
    const { width, depth, seed } = site.house.recipe;
    for (let i = 0; i < (many ? 70 : 320); i++) {
      const { x, z } = here(
        (sample(seed, i * 9) - 0.5) * (width + 6),
        depth / 2 + 0.16 + sample(seed, 1 + i * 9) ** 2 * 3,
      );
      const { path, y } = ground(x, z);
      if (path > 0.03) continue;
      const height = 0.14 + sample(seed, 9 * i + 2) * 0.34;
      const gain = 0.65 + sample(seed, 9 * i + 4) * 0.68;
      for (const k of [-1, 0, 1])
        tri(
          [x - 0.07, y, z - 0.04],
          [x + 0.07, y, z + 0.04],
          [x + k * 0.17, y + height * (k ? 0.8 : 1), z - 0.06],
          k ? 0x738e38 : 0x496c35,
          gain,
        );
      if (i % 3 === 0)
        tri(
          [x - 0.063, y + height, z],
          [x + 0.067, y + height - 0.042, z],
          [x, y + height + 0.082, z + 0.04],
          [0xfce6ac, 0xf6ac43, 0xe28065, 0xf8e7db][i % 4],
        );
    }
  }
  // At the threshold, an irregular sequence of broad worn flagstones.
  for (const { site: s, here, door } of plots) {
    const r = s.house.recipe;
    const cx = (door.left + door.right) / 2;
    for (let j = 0; j < 6; j++) {
      const z = r.depth / 2 + 0.31 + j * 0.46,
        x = cx + Math.sin(j * 0.46) * 0.39,
        w = 0.45 + sample(r.seed, j + 157) * 0.18;
      const point = (dx: number, dz: number) => {
        const p = here(x + dx, z + dz);
        return [p.x, ground(p.x, p.z).y + 0.029, p.z];
      };
      const a = point(-w, -0.19),
        b = point(-w + 0.08, 0.19),
        c = point(w - 0.047, 0.205),
        d = point(w, -0.21);
      const tint = 0.75 + sample(r.seed, j) * 0.28;
      tri(a, b, c, 0xc9b9a1, tint);
      tri(a, c, d, 0xc9b9a1, tint);
    }
    if (!many) continue;
    const seed = r.seed,
      front = r.depth / 2 + 3.38,
      gate = cx + 0.24;
    const paint = [0x81583c, 0x916c49, 0xa08466, 0x785943][seed % 4];
    const at = (u: number, w: number) => {
      const { x, z } = here(u, w);
      return [x, ground(x, z).y, z];
    };
    // A square post and two rails per span, following the slope. Hide
    // rail ends inside the posts so they do not need caps.
    const plank = (a: number[], b: number[], post = false) => {
      const size = post ? 0.085 : 0.052;
      const yaw = post ? (s.turn ?? 0) : Math.atan2(b[0] - a[0], b[2] - a[2]);
      const edge = (p: number[], i: number) => {
        const x = i === 0 || i === 3 ? -size : size,
          z = i < 2 ? -size : size;
        return [
          p[0] + x * Math.cos(yaw) + (post ? z * Math.sin(yaw) : 0),
          p[1] + (post ? 0 : z),
          p[2] - x * Math.sin(yaw) + (post ? z * Math.cos(yaw) : 0),
        ];
      };
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4,
          gain = [0.63, 0.81, 1.28, 1][j];
        tri(edge(a, j), edge(a, k), edge(b, j), paint, gain);
        tri(edge(b, j), edge(a, k), edge(b, k), paint, gain);
      }
      if (post) {
        tri(edge(b, 0), edge(b, 1), edge(b, 2), 0xba9870);
        tri(edge(b, 0), edge(b, 2), edge(b, 3), 0xba9870);
      }
    };
    const lift = ([x, y, z]: number[], h: number) => [x, y + h, z];
    for (const side of [-1, 1]) {
      const end = side * (r.width / 2 + 1.13),
        start = gate + side * 1.21;
      const spans = Math.ceil(Math.abs(end - start) / 2);
      let last = at(start, front);
      for (let j = 0; j <= spans + 4; j++) {
        const pt = at(start + (end - start) * Math.min(1, j / spans), front - Math.max(0, j - spans) * 1.96);
        plank(lift(pt, -0.26), lift(pt, 0.87 + 0.1 * sample(seed, j)), true);
        if (j) for (const level of [0.33, 0.7]) plank(lift(last, level), lift(pt, level));
        last = pt;
      }
      // Low beds inside the rails, in drifts of one colour per side.
      const bloom = [0xffbf42, 0xfff7ce, 0xd479a2, 0xcc5b45, 0xa992db][Math.floor(sample(seed, 70 + side) * 5)];
      for (let j = 0; j < 26; j++) {
        const u = start + (end - start) * (0.04 + 0.88 * sample(seed, j + 180)),
          w = front - 0.46 - 1.24 * sample(seed, j + 140);
        const root = at(u, w);
        const h = 0.34 + 0.28 * sample(seed, j + 210);
        const top = lift(root, h);
        for (let k = 0; k < 4; k++) {
          const leaf = (n: number) => [
            root[0] + 0.32 * Math.cos((n * Math.PI) / 2),
            root[1] - 0.06,
            root[2] + 0.32 * Math.sin((n * Math.PI) / 2),
          ];
          tri(leaf(k), leaf(k + 1), top, k % 2 ? 0x658031 : 0x497243, 0.8 + h * 0.6);
        }
        if (j % 3 !== 0) {
          const [x, y, z] = top;
          tri([x - 0.126, y, z], [x, y + 0.16, z + 0.04], [x + 0.126, y, z - 0.07], bloom);
          tri([x, y, z - 0.115], [x - 0.03, y + 0.14, z], [x, y, z + 0.115], bloom);
        }
      }
    }
  }
  // A broken line of woodland frames the valley and gives the lot some scale.
  for (let i = 0; i < 114; i++) {
    const a = i * 2.39996,
      r = many
        ? i % 3 === 0
          ? 26 + sample(432, i) * 17
          : 108 + sample(431, i) * 12
        : area * (0.38 + sample(431, i) * 0.16);
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r;
    if (!many && z > 0 && Math.abs(x) < area * 0.36) continue;
    const h = (0.8 + sample(680, i) * 0.7) * (many ? 7 : 5),
      y = ground(x, z).y - 0.1;
    const paint = [0x638242, 0x92a94f, 0x587754, 0x93a849][i % 4];
    const gain = 0.72 + 0.25 * sample(i, 974);
    for (let j = 0; j < 7; j++) {
      const point = (q: number, w: number, v: number) => [
        x + Math.sin((q * Math.PI * 2) / 7) * w,
        y + v * h,
        z + Math.cos((q * Math.PI * 2) / 7) * w,
      ];
      const trunk = point(j, 0.13, 0),
        trunk2 = point(j + 1, 0.13, 0),
        top = point(j, 0.087, 0.68);
      tri(trunk, trunk2, top, 0x664635);
      tri(top, trunk2, point(j + 1, 0.087, 0.68), 0x6c5140);
      const ramp = 0.9 + Math.cos(j) * 0.18;
      const m = point(j, h * 0.39, 0.54),
        n = point(j + 1, h * 0.39, 0.54);
      const u = point(j + 0.38, h * 0.31, 0.84 + 0.09 * sample(i, j)),
        v = point(j + 1.38, h * 0.31, 0.84 + 0.09 * sample(i, (j + 1) % 7));
      tri(m, n, point(0, 0, 0.31), paint, gain * 0.58);
      tri(m, n, u, paint, gain * ramp);
      tri(n, u, v, paint, gain * ramp * 1.16);
      tri(u, v, point(0, 0, 1.05), paint, gain * 1.41);
    }
  }
  // Layered hill crests surround the lot beyond its playable apron.
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 96; i++) {
      const top = (n: number, low = false) => {
        const a = (n * Math.PI) / 48,
          rad = area * (0.79 + j * 0.31);
        // Dip below the meadow along the approach so distant views keep the threshold in sight.
        const valley = T.MathUtils.smoothstep(Math.cos(a), 0.51, 0.86);
        return [
          Math.sin(a) * rad,
          low
            ? -12
            : rad *
                (1 - valley) *
                (0.05 + 0.038 * j + 0.042 * Math.sin(a * 4 + j * 2) + 0.018 * sample(40 * j, n % 96)) -
              valley,
          Math.cos(a) * rad,
        ];
      };
      const paint = [0x7f995b, 0x79987e, 0x92aa9f][j];
      tri(top(i, true), top(i + 1, true), top(i), paint);
      tri(top(i), top(i + 1, true), top(i + 1), paint);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(inks, 3));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  const group = new T.Group();
  group.add(new T.Mesh(plane, mat), new T.Mesh(g, mat));
  return {
    group,
    dispose() {
      group.removeFromParent();
      plane.dispose();
      g.dispose();
      mat.dispose();
    },
  };
}
