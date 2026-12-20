import * as T from 'three/webgpu';
import { GERSTNER_WAVES, gerstnerWaveScale } from '../../src/world/water';

type Point = [number, number, number];
const navy = 0x102f49,
  ink = 0x102130,
  copper = 0xde5529,
  teak = 0xb7763f,
  flax = 0xffcb72,
  ivory = 0xfff5db,
  steel = 0x90acb5;
const yaw = -0.22,
  x0 = -9,
  z0 = -22;
const fleet = [
  [6, -27, 0.37, 0.82],
  [19, -40, 2.85, 0.94],
  [36, -27, 1.79, 0.76],
  [-38, -49, 2.52, 1],
  [-61, -29, 3.41, 0.87],
  [-10, -65, -1.95, 0.74],
];

// Station runs stern to stem. The sheer rises toward the bow, where the
// waterline recedes under the overhanging stem. Port and starboard mirror.
function hull(t: number, side: number, height: number, breadth: number): Point {
  const w = 1.21 * (1 - Math.pow(Math.abs(t - 0.37) / 0.63, 2.18));
  const y = 0.66 + 0.13 * (2 * t - 1) ** 2 + 0.1 * t;
  return [-3.6 + 7.2 * t + (0.2 - 0.59 * t) * (1 - height), height * y, side * w * breadth];
}

/** Bake the fittings, strakes and sailcloth directly into one coloured triangle batch. */
function sloop(hero: boolean, phone: boolean) {
  const coords: number[] = [],
    colors: number[] = [];
  const tint = new T.Color();
  function triangle(a: Point, b: Point, c: Point, color: number) {
    tint.setHex(color);
    coords.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b);
  }
  function quad(a: Point, b: Point, c: Point, d: Point, color: number) {
    triangle(a, b, c, color);
    triangle(a, c, d, color);
  }
  function rod(a: Point, b: Point, r: number, color: number, sides = hero && !phone ? 6 : 4) {
    const axis = new T.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const radial = new T.Vector3(0, 0, 1).cross(axis);
    if (radial.lengthSq() < 0.01) radial.set(0, 1, 0).cross(axis);
    radial.normalize().multiplyScalar(r);
    const other = new T.Vector3().crossVectors(axis, radial);
    function ring(p: Point, i: number): Point {
      const angle = (i * 2 * Math.PI) / sides;
      const c = Math.cos(angle),
        s = Math.sin(angle);
      return [
        p[0] + c * radial.x + s * other.x,
        p[1] + c * radial.y + s * other.y,
        p[2] + c * radial.z + s * other.z,
      ];
    }
    for (let i = 0; i < sides; i++)
      quad(
        ring(a, i),
        ring(a, i + 1),
        ring(b, i + 1),
        ring(b, i),
        i === 1 ? new T.Color(color).multiplyScalar(0.72).getHex() : color,
      );
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    const geo = new T.BoxGeometry(w, h, d);
    geo.translate(x, y, z);
    const p = geo.getAttribute('position');
    function v(i: number): Point {
      const j = geo.index!.getX(i);
      return [p.getX(j), p.getY(j), p.getZ(j)];
    }
    for (let i = 0; i < 36; i += 3) triangle(v(i), v(i + 1), v(i + 2), color);
    geo.dispose();
  }
  const layers = [
    [-0.86, 0.36, 0],
    [-0.26, 0.74, ink],
    [0.04, 0.87, 0x932f22],
    [0.105, 0.9, ivory],
    [0.56, 0.985, navy],
    [0.605, 0.99, flax],
    [0.73, 1, navy],
    [0.92, 1, ivory],
    [0.975, 1.01, teak],
    [1, 1.01, flax],
  ];
  const n = hero ? (phone ? 18 : 28) : 10;
  for (let i = 0; i < n; i++) {
    const a = i / n,
      b = (i + 1) / n;
    for (const side of [-1, 1]) {
      for (let j = 1; j < layers.length; j++) {
        const [h, w] = layers[j - 1],
          [H, W, color] = layers[j];
        quad(hull(a, side, h, w), hull(b, side, h, w), hull(b, side, H, W), hull(a, side, H, W), color);
        if (!i) quad(hull(0, 0, h, w), hull(0, side, h, w), hull(0, side, H, W), hull(0, 0, H, W), color);
      }
      quad(
        hull(a, side, 1, 1),
        hull(b, side, 1, 1),
        hull(b, 0, 1, 1),
        hull(a, 0, 1, 1),
        hero && i % 2 ? 0xbb8554 : 0xbf8b58,
      );
    }
  }
  // Curved coachroof and panoramic glazing.
  for (const side of [-1, 1]) {
    const p = (x: number, y: number, w: number): Point => [x, y, w * side];
    quad(p(-1.53, 0.64, 0.87), p(1.75, 0.64, 0.71), p(1.18, 1.19, 0.55), p(-1.45, 1.27, 0.67), ivory);
    quad(p(-1.45, 1.27, 0.67), p(1.18, 1.19, 0.55), p(1.18, 1.24, 0), p(-1.45, 1.34, 0), 0xe4d6b9);
    quad(p(1.18, 1.19, 0.55), p(1.75, 0.64, 0.71), p(1.75, 0.64, 0), p(1.18, 1.24, 0), ivory);
    quad(p(-1.45, 1.27, 0.67), p(-1.53, 0.64, 0.87), p(-1.53, 0.64, 0), p(-1.45, 1.34, 0), teak);
    for (let j = 0; j < 3; j++) {
      const x = -1.24 + j * 0.82;
      const pane = (X: number, Y: number, offset = 0): Point =>
        p(X, Y, offset + 0.8 - 0.055 * X - 0.3 * (Y - 0.8));
      quad(pane(x, 0.87), pane(x + 0.73, 0.87), pane(x + 0.63, 1.13), pane(x + 0.06, 1.13), ink);
      quad(
        pane(x + 0.09, 1.1, 0.008),
        pane(x + 0.51, 1.1, 0.008),
        pane(x + 0.24, 1.01, 0.008),
        pane(x + 0.06, 1.01, 0.008),
        steel,
      );
    }
    if (hero) {
      // Guard wires, stem pulpit and wood cockpit coamings.
      let previous: Point | undefined;
      for (let j = 0; j <= 9; j++) {
        const t = 0.015 + (0.976 * j) / 9;
        const base = hull(t, side, 1, 0.99),
          top: Point = [base[0], base[1] + 0.38, base[2]];
        rod(base, top, 0.012, steel);
        if (previous) rod(previous, top, j === 9 || j === 1 ? 0.017 : 0.006, steel);
        previous = top;
      }
      box(-2.42, 0.82, 0.61 * side, 1.67, 0.21, 0.19, ivory);
      box(-2.42, 0.93, 0.61 * side, 1.68, 0.046, 0.2, teak);
      rod(p(-1.31, 1.3, 0.49), p(0.85, 1.26, 0.42), 0.023, teak);
      for (const x of [-2.9, -1.78]) rod(p(x, 0.93, 0.61), p(x, 1.05, 0.61), 0.071, steel);
    }
  }
  if (hero) {
    // A life ring suspended from the stern rail and a short tiller.
    const hoop = (i: number, radius: number, depth: number): Point => [
      -3.03 + radius * Math.cos((i * Math.PI) / 12),
      0.975 + radius * Math.sin((i * Math.PI) / 12),
      1.1 + depth,
    ];
    for (let i = 0; i < 24; i++) {
      const color = i % 6 < 2 ? ivory : 0xf84318;
      for (let j = 0; j < 6; j++) {
        const point = (n: number, m: number) =>
          hoop(n, 0.18 + 0.048 * Math.cos((m * Math.PI) / 3), 0.048 * Math.sin((m * Math.PI) / 3));
        quad(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1), color);
      }
    }
    rod([-3.03, 1.14, 1.1], [-3.03, 1.12, 0.91], 0.017, teak);
    rod([-3.55, 0.75, 0], [-3.3, 1.1, 0], 0.052, navy);
    rod([-3.3, 1.1, 0], [-2.23, 1.03, 0], 0.037, teak);
  }
  box(-1.56, 1, 0, 0.12, 0.44, 0.76, ink);
  box(-1.62, 1, 0, 0.045, 0.36, 0.57, 0x835337);
  box(0.28, 1.34, 0, 0.64, 0.075, 0.62, teak);
  rod([0.28, 1.34, 0], [0.28, 8.04, 0], 0.064, steel);
  rod([0.28, 1.68, 0], [-2.8, 1.77, 0.36], 0.055, navy);
  rod([0.28, 7.97, 0], [-3.53, 0.85, 0], 0.011, ink);
  rod([0.28, 7.16, 0], [3.45, 0.9, 0], 0.012, ink);
  triangle([0.27, 8.03, 0], [-0.55, 7.94, 0.12], [0.27, 7.76, 0], copper);
  for (const side of [-1, 1]) {
    const elbow: Point = [0.28, 4.48, 0.76 * side];
    rod([0.28, 4.5, 0], elbow, 0.023, steel);
    rod(elbow, [0.28, 7.84, 0], 0.009, ink);
    rod(elbow, [0.12, 0.75, side * 1.13], 0.01, ink);
  }
  // Loft sailcloth between the luff and leech. Camber peaks ahead of
  // mid-chord and falls off at both ends and toward the head.
  for (const jib of [false, true]) {
    const sheet = (u: number, v: number): Point => {
      const chord = (1 - v) * (jib ? 2.82 : 3.03);
      const belly = Math.sin(Math.PI * Math.pow(u, 0.82)) * (0.09 + 0.11 * Math.sin(v * Math.PI)) * chord;
      return [
        jib ? 0.35 + (1 - v) * 3.02 - u * chord : 0.22 - u * (chord + 0.41 * Math.sin(v * Math.PI)),
        jib ? 1.06 + 5.96 * v + 0.42 * (1 - v) * u : 1.73 + 5.99 * v + 0.08 * u * (1 - v),
        (jib ? 0.48 : 0.36) * u * (1 - v) + belly,
      ];
    };
    const columns = hero ? (phone ? 8 : 14) : 4;
    const cuts = [0, 0.027, 0.14, 0.26, 0.38, 0.5, 0.6, 0.65, 0.673, 0.74, 0.84, 0.93, 1];
    const panels = [
      0xc7ae85,
      0xfff3da,
      0xf5e6c9,
      ivory,
      0xf9ecd2,
      ivory,
      navy,
      flax,
      copper,
      ivory,
      0xf6e5c7,
      copper,
    ];
    for (let j = 0; j < cuts.length - 1; j++) {
      const a = cuts[j],
        b = cuts[j + 1];
      for (let i = 0; i < columns; i++) {
        const l = i / columns,
          r = (i + 1) / columns;
        const color = jib && j >= 6 && j <= 8 ? [ivory, 0xeddaba, ivory][j - 6] : panels[j];
        const seam = hero && j > 0 ? a + 0.003 : a;
        if (seam > a) quad(sheet(l, a), sheet(r, a), sheet(r, seam), sheet(l, seam), 0xb69c76);
        if (b === 1) triangle(sheet(l, seam), sheet(r, seam), sheet(l, b), color);
        else quad(sheet(l, seam), sheet(r, seam), sheet(r, b), sheet(l, b), color);
      }
      if (hero) rod(sheet(1, a), sheet(1, b), 0.012, jib ? 0xbe8640 : ivory);
    }
    if (hero && jib) rod(sheet(1, 0), [-1.26, 0.78, 1.03], 0.012, teak);
    if (hero && !jib) rod(sheet(1, 0), [-2.54, 0.8, 0.11], 0.015, ink);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(coords, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** One detailed sloop, one instanced batch of six offshore boats and one
 * animated waterline. The simulation clock must match createCoast.update. */
export function sailboats(scene: T.Scene, phone: boolean) {
  const paint = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.04,
    side: T.DoubleSide,
  });
  const hero = new T.Mesh(sloop(true, phone), paint);
  hero.name = 'Bay sloop';
  hero.castShadow = true;
  hero.receiveShadow = true;
  const others = new T.InstancedMesh(sloop(false, phone), paint, fleet.length);
  others.name = 'Offshore sloops';
  const water = new T.BufferGeometry();
  const slices = phone ? 34 : 61;
  const count = 2 * (slices + 1) * 4;
  const pos = new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
  const colors = new T.BufferAttribute(new Float32Array(count * 4), 4).setUsage(T.DynamicDrawUsage);
  const indices: number[] = [];
  for (let side = 0; side < 2; side++) {
    for (let i = 0; i < slices; i++)
      for (let j = 0; j < 3; j++) {
        const k = (side * (slices + 1) + i) * 4 + j;
        indices.push(k, k + 4, k + 5, k, k + 5, k + 1);
      }
  }
  water.setAttribute('position', pos);
  water.setAttribute('color', colors);
  water.setIndex(indices);
  const foam = new T.Mesh(
    water,
    new T.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexColors: true,
      forceSinglePass: true,
    }),
  );
  foam.name = 'Bow wave';
  foam.renderOrder = 1;
  water.boundingSphere = new T.Sphere(new T.Vector3(x0, -0.65, z0), 6);
  scene.add(hero, others, foam);
  const frame = new T.Object3D();
  const waves = phone ? GERSTNER_WAVES.slice(0, 4) : GERSTNER_WAVES;
  let scale = 1,
    clock = 0;
  // Match the coast vertex displacement, including its near-shore falloff.
  function elevation(x: number, z: number) {
    let height = 0;
    for (const w of waves) height += w.amp * Math.sin((w.dx * x + w.dz * z) * w.freq + w.speed * clock);
    return -0.65 + height * scale * T.MathUtils.smoothstep(-z - 9, 0, 14);
  }
  function float(object: T.Object3D, x: number, z: number, heading: number, size: number) {
    const c = Math.cos(heading),
      s = Math.sin(heading);
    const d = 2.52 * size;
    const fore = elevation(x + c * d, z - s * d),
      aft = elevation(x - c * d, z + s * d);
    const port = elevation(x + s * size, z + c * size),
      starboard = elevation(x - s * size, z - c * size);
    object.position.set(x, (fore + aft + port + starboard) * 0.25, z);
    object.rotation.set(0.032 + (0.32 * (starboard - port)) / size, heading, (0.45 * (fore - aft)) / d, 'YXZ');
    object.scale.setScalar(size);
  }
  const edge = Array.from({ length: slices + 1 }, (_, i) => hull(i / slices, 1, 0, 0.85));
  // Follow the hull in the horizontal plane. A dark inner edge and breaking
  // highlights are separate bands of a single transparent strip on each side.
  function contact(day: number) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const light = 0.16 + 0.84 * day;
    let k = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i <= slices; i++) {
        const t = i / slices;
        const x = edge[i][0],
          z = side * edge[i][2];
        const wave = Math.sin(37 * t + 2.7 * clock + side) * Math.cos(73 * t + clock);
        const width = 0.12 + 0.24 * t ** 4 + 0.065 * wave;
        const glow = (0.45 + 0.45 * wave + 0.1 * t) * light;
        for (let j = 0; j < 4; j++) {
          const u = z + side * (j === 0 ? -0.18 : j === 1 ? 0.02 : j === 2 ? width * 0.56 : width * 2);
          const X = x0 + c * x + s * u,
            Z = z0 - s * x + c * u;
          pos.setXYZ(k, X, elevation(X, Z) + 0.035 + (j === 2 ? 0.045 * t ** 4 : 0), Z);
          if (j < 2) colors.setXYZW(k, 0.008, 0.054, 0.077, 0.52);
          else colors.setXYZW(k, 0.8 * light, light, light, j === 2 ? glow : 0);
          k++;
        }
      }
    }
    pos.needsUpdate = colors.needsUpdate = true;
  }
  function update(time: number, day: number, rain: number) {
    clock = time;
    scale = 1.15 * gerstnerWaveScale(0.72 + rain * 0.65);
    paint.roughness = 0.56 - 0.24 * rain;
    float(hero, x0, z0, yaw, 1);
    for (let i = 0; i < fleet.length; i++) {
      const [x, z, heading, size] = fleet[i];
      float(frame, x, z, heading, size);
      frame.updateMatrix();
      others.setMatrixAt(i, frame.matrix);
    }
    others.instanceMatrix.needsUpdate = true;
    contact(day);
  }
  update(0, 1, 0);
  return {
    update,
    dispose() {
      scene.remove(hero, others, foam);
      hero.geometry.dispose();
      others.geometry.dispose();
      others.dispose();
      paint.dispose();
      water.dispose();
      foam.material.dispose();
    },
  };
}
