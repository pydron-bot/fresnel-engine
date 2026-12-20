import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Point = [number, number, number];
const rubber = 0x14161d,
  graphite = 0x303844,
  alloy = 0xd6dde1;
const axles = [1.34, -1.32],
  radius = 0.355,
  archRadius = 0.396;

// Skin a sequence of cross-sections. Separate patches preserve the character lines
// between the hood, the raised fenders and the doors when computing normals.
function loft(rows: Point[][], flip = false) {
  const geo = new T.BufferGeometry();
  const n = rows[0].length,
    indices: number[] = [];
  for (let row = 1; row < rows.length; row++)
    for (let col = 1; col < n; col++) {
      const a = (row - 1) * n + col - 1,
        b = a + n;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  geo.setAttribute('position', new T.Float32BufferAttribute(rows.flat(2), 3));
  geo.setIndex(flip ? indices.reverse() : indices);
  geo.computeVertexNormals();
  return geo;
}

// One draw per finish. Paint, glass and lighting are independent of wheel motion.
export class Batch {
  private parts: T.BufferGeometry[] = [];
  add(g: T.BufferGeometry, tint = 0xffffff) {
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    g.deleteAttribute('uv');
    const c = new T.Color(tint);
    const colors = new T.BufferAttribute(new Float32Array(3 * g.attributes.position.count), 3);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    g.setAttribute('color', colors);
    this.parts.push(g);
  }
  line(points: Point[], r: number, tint = graphite, segments = 6) {
    this.add(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
        2 * (points.length - 1),
        r,
        segments,
      ),
      tint,
    );
  }
  box(size: Point, center: Point, tint = graphite, tilt = 0) {
    this.add(new T.BoxGeometry(...size).rotateX(tilt).translate(...center), tint);
  }
  finish(shapeEnds = false) {
    const merged = mergeGeometries(this.parts);
    for (const g of this.parts) g.dispose();
    if (shapeEnds) {
      // Pull both outer bumper corners back and wrap the LED blades with them.
      const pos = merged.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i),
          y = pos.getY(i),
          z = pos.getZ(i);
        const factor = T.MathUtils.smoothstep(Math.abs(z), 1.78, 2.18);
        const setback = (z > 0 ? 0.2 : 0.105) * x * x;
        const rake = (z > 0 ? 0.23 : 0.18) * Math.max(0, 0.403 - y);
        pos.setZ(i, z - Math.sign(z) * factor * (setback + rake));
        pos.setY(i, y + factor * x * x * (z > 0 ? 0.114 : 0.052) * T.MathUtils.smoothstep(y, 0.2, 0.561));
      }
      merged.computeVertexNormals();
    }
    return merged;
  }
}

// Longitudinal stations: z, half beam, centreline height, fender crown.
const profile = [
  [-2.21, 0.814, 0.835, 0.81],
  [-2.1, 0.925, 0.858, 0.866],
  [-1.83, 0.994, 0.827, 0.898],
  [-1.33, 1.015, 0.84, 0.936],
  [-0.86, 0.966, 0.847, 0.896],
  [-0.22, 0.919, 0.845, 0.828],
  [0.47, 0.92, 0.821, 0.81],
  [0.98, 0.97, 0.782, 0.844],
  [1.34, 0.995, 0.744, 0.861],
  [1.72, 0.979, 0.694, 0.803],
  [1.98, 0.915, 0.646, 0.691],
  [2.13, 0.837, 0.615, 0.624],
  [2.21, 0.758, 0.588, 0.56],
];
function section(z: number) {
  let i = 0;
  while (i < profile.length - 2 && profile[i + 1][0] < z) i++;
  const a = profile[i],
    b = profile[i + 1],
    t = (z - a[0]) / (b[0] - a[0]);
  const before = profile[Math.max(0, i - 1)],
    after = profile[Math.min(profile.length - 1, i + 2)];
  const at = (k: number) => {
    const u = ((b[k] - before[k]) * (b[0] - a[0])) / (b[0] - before[0]);
    const v = ((after[k] - a[k]) * (b[0] - a[0])) / (after[0] - a[0]);
    return T.MathUtils.lerp(a[k], b[k], t * t * (3 - 2 * t)) + t * (1 - t) * ((1 - t) * u - t * v);
  };
  const w = at(1),
    h = at(2),
    y = at(3);
  const top: Point[] = [
    [0, h, z],
    [w * 0.21, h - 0.004, z],
    [w * 0.4, h - 0.014, z],
    [w * 0.56, h - 0.029, z],
    [w * 0.68, (h + y) / 2 - 0.024, z],
    [w * 0.803, y - 0.008, z],
    [w * 0.865, y, z],
    [w * 0.945, y - 0.02, z],
    [w * 0.99, y - 0.065, z],
  ];
  const dz = Math.min(...axles.map((center) => Math.abs(z - center)));
  const base = dz <= archRadius + 0.0001 ? radius + Math.sqrt(Math.max(0, archRadius ** 2 - dz ** 2)) : 0.18;
  const shoulder = top[top.length - 1],
    d = shoulder[1] - base;
  const side: Point[] = [
    shoulder,
    [w, base + 0.85 * d, z],
    [w - 0.005, base + 0.66 * d, z],
    [w - 0.063 * d, base + 0.23 * d, z],
    [w - 0.028 * d, base, z],
  ];
  return { top, side };
}
/** Driver's view of the same fender crowns, without the solid shell under the glazing. */
export function coupeBonnet() {
  const rows: Point[][] = [];
  for (let i = 0; i <= 24; i++) {
    const { top } = section(0.74 + (1.47 * i) / 24);
    rows.push([
      ...top
        .slice(1)
        .reverse()
        .map(([x, y, z]): Point => [-x, y, z]),
      ...top,
    ]);
  }
  return loft(rows);
}

function coachwork(paint: Batch, glass: Batch, trim: Batch, phone: boolean) {
  const zs = profile.map((p) => p[0]);
  for (let i = 1; i < profile.length; i++) {
    const steps = phone ? 3 : 5;
    for (let k = 1; k < steps; k++) zs.push(T.MathUtils.lerp(profile[i - 1][0], profile[i][0], k / steps));
  }
  for (const z of axles) {
    const n = phone ? 14 : 24;
    for (let i = 0; i <= n; i++) zs.push(z + archRadius * Math.cos((i * Math.PI) / n));
    zs.push(z - archRadius - 0.022, z + archRadius + 0.022);
  }
  const slices = zs
    .sort((a, b) => a - b)
    .filter((z, i) => i === 0 || z - zs[i - 1] > 0.001)
    .map(section);
  const across = (half: Point[]): Point[] => [
    ...half
      .slice(1)
      .reverse()
      .map(([x, y, z]): Point => [-x, y, z]),
    ...half,
  ];
  paint.add(loft(slices.map((row) => across(row.top))));
  for (const s of [-1, 1]) {
    const mirror = ([x, y, z]: Point): Point => [x * s, y, z];
    paint.add(
      loft(
        slices.map((row) => row.side.map(mirror)),
        s < 0,
      ),
    );
    for (const z of axles)
      trim.add(
        new T.CircleGeometry(0.396, phone ? 18 : 32).rotateY((s * Math.PI) / 2).translate(0.696 * s, 0.365, z),
        0x08090d,
      );
    trim.add(
      loft(
        slices.map(({ side }) => {
          const [x, y, z] = side[side.length - 1];
          return [mirror([x, y, z]), mirror([0.63, y, z])];
        }),
        s < 0,
      ),
      rubber,
    );
    for (const end of [-1, 1]) {
      const { top, side } = slices[end === 1 ? slices.length - 1 : 0];
      paint.add(
        loft(
          side.map((p, i) =>
            top.map(([x, y, z]) =>
              mirror([(x * p[0]) / top[top.length - 1][0], p[1] + (y - top[top.length - 1][1]) * (1 - i / 4), z]),
            ),
          ),
          s * end < 0,
        ),
      );
    }
    // Fastback daylight opening, with continuous A pillars and an integral roof.
    const roof: Point[] = [
      [-1.62, 0.803, 0.64],
      [-1.34, 0.978, 0.629],
      [-0.76, 1.238, 0.55],
      [-0.55, 1.28, 0.533],
      [-0.14, 1.298, 0.524],
      [0.18, 1.273, 0.531],
      [0.31, 1.24, 0.54],
      [0.71, 1.022, 0.606],
      [1.015, 0.748, 0.67],
    ];
    const crown = roof.map(([z, y, w]) =>
      [0, 0.38, 0.7, 0.91, 1].map((t) => mirror([w * t, y - 0.047 * t * t, z])),
    );
    const edge = roof.map(([z, y, w]) => mirror([w, y - 0.047, z]));
    const sill = roof.map(([z], i) => mirror([i <= 1 ? 0.806 : 0.781, 0.814 - z * 0.033, z]));
    if (s === 1) {
      glass.add(loft(crown.slice(0, 3).map(across)));
      paint.add(loft(crown.slice(2, 7).map(across)));
      glass.add(loft(crown.slice(6).map(across)));
    }
    const flank = edge.map((p, i) => [p, sill[i]]);
    glass.add(loft(flank.slice(2), s < 0));
    paint.add(loft(flank.slice(0, 3), s < 0));
    paint.line(edge, 0.029, 0xffffff, 8);
    trim.line(sill, 0.013, rubber);
    trim.line([sill[3], edge[3]], 0.024, rubber);
    paint.line([edge[2], sill[1]], 0.038);
    // Mirror, flush handle, air extractor and side blade.
    trim.line(
      [
        [s * 0.76, 0.782, 0.612],
        [s * 0.825, 0.885, 0.586],
        [s * 0.87, 0.957, 0.546],
        [s * 0.946, 0.977, 0.535],
      ],
      0.026,
      rubber,
    );
    trim.add(
      new T.SphereGeometry(1, 8, 6).scale(0.069, 0.057, 0.096).translate(s * 0.792, 0.819, 0.599),
      graphite,
    );
    paint.add(new T.SphereGeometry(1, 12, 7).scale(0.117, 0.053, 0.077).translate(s * 0.974, 0.997, 0.536));
    trim.add(new T.SphereGeometry(1, 10, 5).scale(0.095, 0.036, 0.012).translate(s * 0.974, 0.999, 0.49), alloy);
    trim.box([0.018, 0.024, 0.16], [s * 0.948, 0.723, -0.52], graphite);
    // Follow the curved door with a narrow shut line near the fender.
    const seam: Point[] = [];
    for (const [height, z] of [
      [0.843, 0.69],
      [0.772, 0.764],
      [0.648, 0.77],
      [0.305, 0.755],
      [0.25, 0.728],
      [0.228, 0.691],
      [0.224, 0.28],
      [0.224, -0.158],
      [0.244, -0.431],
      [0.298, -0.597],
    ]) {
      const { side } = section(z);
      let i = 1;
      while (i < side.length - 1 && side[i][1] > height) i++;
      const [x0, y0] = side[i - 1],
        [x1, y1] = side[i];
      const x = T.MathUtils.lerp(x0, x1, T.MathUtils.clamp((height - y0) / (y1 - y0), 0, 1));
      seam.push([s * x, Math.min(height, side[0][1]), z]);
    }
    trim.line(seam, 0.0045, 0x641e16, 4);
    trim.add(
      loft(
        [
          [
            [0.916, 0.31, -0.12],
            [0.92, 0.311, -0.108],
          ],
          [
            [0.961, 0.667, -0.797],
            [0.943, 0.295, -0.78],
          ],
          [
            [0.978, 0.698, -0.861],
            [0.969, 0.288, -0.898],
          ],
        ].map((r) => (r as Point[]).map(mirror)),
        s < 0,
      ),
      rubber,
    );
    paint.line(
      [
        [s * 0.923, 0.295, -0.085],
        [s * 0.968, 0.36, -0.623],
        [s * 0.975, 0.695, -0.873],
      ],
      0.016,
    );
    trim.box([0.126, 0.065, 1.863], [s * 0.893, 0.169, 0], rubber);
    trim.line(
      [
        [s * 0.962, 0.172, -0.89],
        [s * 0.96, 0.163, 0.35],
        [s * 0.951, 0.191, 0.913],
      ],
      0.011,
      alloy,
    );
    // Twin recessed hood channels.
    const vent = [1.02, 1.11, 1.47, 1.61].map((z, i) => {
      const [, , a, b] = section(z).top;
      return [
        mirror([a[0], a[1] + 0.004, z]),
        mirror([i === 3 ? a[0] + 0.018 : b[0] - 0.029, i === 3 ? a[1] + 0.003 : b[1] + 0.008, z]),
      ];
    });
    trim.add(loft(vent, s < 0), rubber);
  }
  trim.box([1.395, 0.339, 4.32], [0, 0.351, 0], rubber);
}

function fascia(trim: Batch, head: Batch, tail: Batch, phone: boolean) {
  // Inset panels with a swept outer edge, overlaid with continuous luminous blades.
  function panel(z: number, center: number, lower: number, upper: number, y0: number, y1: number, color = rubber) {
    const edge = (y: number, w: number): Point[] =>
      Array.from({ length: 13 }, (_, i) => [center + (i / 6 - 1) * w, y, z]);
    trim.add(loft([edge(y1, upper), edge(y0, lower)], z < 0), color);
  }
  panel(2.218, 0, 0.475, 0.36, 0.198, 0.452);
  panel(-2.221, 0, 0.8, 0.789, 0.57, 0.756);
  panel(-2.22, 0, 0.756, 0.612, 0.176, 0.397);
  function blade(width: number, thickness: number, depth: number, y: number, z: number, color: number) {
    trim.add(new T.BoxGeometry(width, thickness, depth, 16, 1, 1).translate(0, y, z), color);
  }
  blade(1.812, 0.053, 0.396, 0.159, 2.083, rubber);
  blade(1.814, 0.046, 0.36, 0.158, -2.106, rubber);
  blade(1.615, 0.036, 0.169, 0.856, -2.15, graphite);
  blade(0.383, 0.098, 0.015, 0.473, -2.23, graphite);
  blade(0.344, 0.077, 0.011, 0.473, -2.246, alloy);
  // Graphic registration bars stay legible at chase-camera scale.
  for (let j = 0; j < 7; j++)
    trim.box([j === 1 ? 0.008 : 0.021, 0.043, 0.007], [(j - 3) * 0.032, 0.474, -2.253], graphite);
  for (let i = 0; i < 4; i++) blade(0.831 - i * 0.041, 0.012, 0.014, 0.236 + i * 0.056, 2.238, graphite);
  for (let i = -3; i <= 3; i++) trim.box([0.022, 0.107, 0.219], [0.133 * i, 0.179, -2.154], graphite, 0.1);
  tail.line(
    [
      [-0.739, 0.651, -2.234],
      [-0.435, 0.646, -2.235],
      [0, 0.648, -2.238],
      [0.435, 0.646, -2.235],
      [0.739, 0.651, -2.234],
    ],
    0.011,
    0xffffff,
  );
  for (const s of [-1, 1]) {
    panel(2.222, s * 0.624, 0.11, 0.116, 0.224, 0.408);
    panel(2.225, s * 0.542, 0.157, 0.204, 0.439, 0.533);
    head.line(
      [
        [s * 0.36, 0.505, 2.235],
        [s * 0.619, 0.506, 2.236],
        [s * 0.722, 0.505, 2.236],
        [s * 0.667, 0.46, 2.237],
      ],
      0.013,
      0xffffff,
    );
    for (let j = 0; j < 3; j++) {
      head.box([0.043, 0.021, 0.012], [s * (0.47 + j * 0.068), 0.468, 2.236], 0xffffff);
      trim.box([0.179, 0.016, 0.011], [s * 0.625, 0.255 + j * 0.055, 2.237], graphite);
      tail.box([0.057, 0.034, 0.017], [s * (0.49 + j * 0.091), 0.611, -2.237], 0xffffff);
    }
    tail.line(
      [
        [s * 0.288, 0.701, -2.236],
        [s * 0.719, 0.698, -2.236],
        [s * 0.762, 0.68, -2.236],
        [s * 0.728, 0.644, -2.236],
      ],
      0.016,
      0xffffff,
    );
    for (const x of [0.534, 0.682]) {
      trim.add(new T.TorusGeometry(0.061, 0.009, 6, phone ? 12 : 22).translate(s * x, 0.275, -2.25), alloy);
      trim.add(
        new T.CircleGeometry(0.059, phone ? 12 : 22).rotateY(Math.PI).translate(s * x, 0.275, -2.24),
        0x030405,
      );
    }
  }
  for (const z of [2.224, -2.24]) trim.box([0.063, 0.063, 0.017], [0, z > 0 ? 0.504 : 0.68, z], 0xf8b53d);
}

// Revolve a stepped tire profile around the axle. Wheels share this buffer.
function wheel(phone: boolean) {
  const batch = new Batch(),
    n = phone ? 24 : 40;
  const tire = [
    [0.249, 0.125],
    [0.293, 0.128],
    [0.332, 0.12],
    [0.353, 0.096],
    [radius, 0.079],
    [radius, -0.079],
    [0.353, -0.096],
    [0.332, -0.12],
    [0.249, -0.125],
  ];
  batch.add(
    new T.LatheGeometry(
      tire.map(([r, x]) => new T.Vector2(r, x)),
      n,
    ).rotateZ(-Math.PI / 2),
    rubber,
  );
  const disc = (r: number, w: number, x: number, color: number) =>
    batch.add(new T.CylinderGeometry(r, r, w, n).rotateZ(-Math.PI / 2).translate(x, 0, 0), color);
  disc(0.258, 0.211, -0.019, graphite);
  disc(0.209, 0.015, 0.089, 0x525964);
  disc(0.136, 0.017, 0.093, 0x2e333c);
  disc(0.07, 0.039, 0.123, graphite);
  disc(0.025, 0.01, 0.146, 0xfbb54c);
  batch.add(new T.TorusGeometry(0.25, 0.013, 5, n).rotateY(Math.PI / 2).translate(0.121, 0, 0), alloy);
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    for (const side of [-1, 1]) {
      batch.add(
        new T.BoxGeometry(0.021, 0.205, 0.021)
          .rotateX(side * 0.205)
          .translate(0.121, 0.149, 0.03 * side)
          .rotateX(a),
        alloy,
      );
    }
    for (const spread of [-0.31, 0.31])
      batch.add(
        new T.CircleGeometry(0.012, 6)
          .rotateY(Math.PI / 2)
          .translate(0.098, 0.174, 0)
          .rotateX(a + spread),
        rubber,
      );
    if (!phone) batch.add(new T.SphereGeometry(0.007, 6, 4).translate(0.144, 0.051, 0).rotateX(a), alloy);
  }
  return batch.finish();
}

export function buildBayCoupe(phone: boolean, geometries: T.BufferGeometry[], materials: T.Material[]) {
  const root = new T.Group(),
    bodyTilt = new T.Group();
  root.name = 'bay-player-sports';
  root.rotation.order = bodyTilt.rotation.order = 'YXZ';
  root.add(bodyTilt);
  function mesh(name: string, geometry: T.BufferGeometry, material: T.Material) {
    geometries.push(geometry);
    materials.push(material);
    const m = new T.Mesh(geometry, material);
    m.name = name;
    return m;
  }
  const paint = new Batch(),
    glass = new Batch(),
    trim = new Batch(),
    head = new Batch(),
    tail = new Batch();
  coachwork(paint, glass, trim, phone);
  fascia(trim, head, tail, phone);
  const headMat = new T.MeshStandardMaterial({ color: 0xe4f7ff, emissive: 0xa4deff });
  const brakeMat = new T.MeshStandardMaterial({ color: 0xe00708, emissive: 0xff0301 });
  const body = mesh(
    'lacquer',
    paint.finish(true),
    new T.MeshPhysicalMaterial({
      color: 0xe53217,
      metalness: 0.52,
      roughness: 0.245,
      clearcoat: 1,
      clearcoatRoughness: 0.102,
      side: T.DoubleSide,
    }),
  );
  body.castShadow = !phone;
  bodyTilt.add(
    body,
    mesh(
      'panoramic-glass',
      glass.finish(),
      new T.MeshStandardMaterial({ color: 0x172a3f, metalness: 0.62, roughness: 0.11, side: T.DoubleSide }),
    ),
    mesh(
      'trim',
      trim.finish(true),
      new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.31, roughness: 0.4, side: T.DoubleSide }),
    ),
    mesh('running-lights', head.finish(true), headMat),
    mesh('tail-lights', tail.finish(true), brakeMat),
  );
  const sample = mesh(
    'alloy',
    wheel(phone),
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.42, roughness: 0.353, side: T.DoubleSide }),
  );
  const wheels: T.Group[] = [];
  for (const z of axles)
    for (const s of [-1, 1]) {
      const pivot = new T.Group();
      pivot.rotation.order = 'YXZ';
      pivot.position.set(0.863 * s, radius, z);
      const rim = sample.clone();
      rim.rotation.y = s < 0 ? Math.PI : 0;
      pivot.add(rim);
      root.add(pivot);
      wheels.push(pivot);
    }
  // Contact penumbra stays on the ground while the suspension moves.
  const shadow = new T.PlaneGeometry(2.62, 5.08, 12, 20).rotateX(-Math.PI / 2);
  const points = shadow.attributes.position,
    colors = new T.BufferAttribute(new Float32Array(points.count * 4), 4);
  for (let i = 0; i < points.count; i++) {
    const d = Math.hypot(
      Math.max(0, Math.abs(points.getX(i)) - 0.758),
      Math.max(0, Math.abs(points.getZ(i)) - 1.96),
    );
    colors.setXYZW(i, 0, 0, 0, 0.73 * (1 - T.MathUtils.smoothstep(d, 0, 0.54)));
  }
  shadow.setAttribute('color', colors);
  const contact = mesh(
    'contact-shadow',
    shadow,
    new T.MeshBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false }),
  );
  contact.position.y = 0.047;
  root.add(contact);
  return {
    root,
    bodyTilt,
    wheels,
    headMat,
    brakeMat,
    wheelRadius: radius,
    halfWidth: 0.96,
    halfLength: 2.24,
    wheelSpin: 0,
  };
}

/** Damage affects only this car's skin and attached trim. Keep the original vertices for exact repairs.
 * Coordinates are relative to the car centre, with +X toward the driver's left and +Z forward. */
export function coupeDamage(shell: T.Group) {
  const undamaged = new Map<T.BufferGeometry, Float32Array>();
  const paint = shell.getObjectByName('lacquer') as T.Mesh<T.BufferGeometry, T.MeshPhysicalMaterial>;
  let amount = 0;
  return {
    get damage() {
      return amount;
    },
    dent(x: number, z: number, loss: number) {
      if (loss <= 0 || amount >= 1) return;
      amount = Math.min(1, amount + loss);
      const end = Math.abs(z) > 1.65;
      const severity = Math.min(1, loss * 2.8);
      const width = end ? 1.35 : 1.15;
      for (const item of shell.children) {
        if (!(item instanceof T.Mesh)) continue;
        const geo = item.geometry as T.BufferGeometry;
        const p = geo.getAttribute('position');
        if (!undamaged.has(geo)) undamaged.set(geo, new Float32Array(p.array));
        const rest = undamaged.get(geo)!;
        let dirty = false;
        for (let i = 0; i < p.count; i++) {
          const u = rest[i * 3],
            v = rest[i * 3 + 1],
            w = rest[i * 3 + 2];
          const r = Math.hypot(u - x, w - z, 0.85 * (v - 0.57)) / width;
          if (r >= 1) continue;
          const falloff = (1 - r * r) ** 2;
          const fold = Math.sin(u * 18 + w * 10 + v * 7);
          const crush = severity * falloff * (1 + 0.25 * fold);
          const dx = end ? 0 : -Math.sign(x) * 0.13 * crush;
          const dz = end ? -Math.sign(z) * 0.29 * crush : 0;
          const dy = 0.11 * crush * (0.5 + fold * 0.5);
          p.setXYZ(
            i,
            T.MathUtils.clamp(p.getX(i) + dx, u - 0.16, u + 0.16),
            Math.min(v + 0.16, p.getY(i) + dy),
            T.MathUtils.clamp(p.getZ(i) + dz, w - 0.31, w + 0.31),
          );
          dirty = true;
        }
        if (dirty) {
          p.needsUpdate = true;
          geo.computeVertexNormals();
          geo.computeBoundingSphere();
        }
      }
      paint.material.roughness = 0.245 + 0.55 * amount;
      paint.material.clearcoat = 1 - amount;
    },
    repair() {
      for (const [geo, data] of undamaged) {
        const p = geo.getAttribute('position');
        p.array.set(data);
        p.needsUpdate = true;
        geo.computeVertexNormals();
        geo.computeBoundingSphere();
      }
      undamaged.clear();
      amount = 0;
      paint.material.roughness = 0.245;
      paint.material.clearcoat = 1;
    },
  };
}
