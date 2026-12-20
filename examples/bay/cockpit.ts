import * as T from 'three/webgpu';
import { Batch, coupeBonnet } from './coupe';

const carbon = 0x171d24,
  leather = 0x323b45,
  silver = 0xc5cdd1,
  copper = 0xe09559;
const driver = 0.295;
type Point = [number, number, number];

/** Baked trim and stitching, one independent wheel and a small, unlit instrument panel. */
export function createCockpit(phone: boolean) {
  const root = new T.Group();
  root.name = 'bay-cockpit';
  const eye = new T.Object3D();
  eye.position.set(driver, 1.105, -0.44);
  eye.rotation.set(-0.164, Math.PI, 0, 'YXZ');
  root.add(eye);
  const trim = new T.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.14,
    side: T.DoubleSide,
  });
  const light = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, toneMapped: false });
  const paint = new T.MeshStandardMaterial({
    color: 0xe53217,
    roughness: 0.245,
    metalness: 0.52,
    side: T.DoubleSide,
  });
  const buffers: T.BufferGeometry[] = [];
  function mount(name: string, geometry: T.BufferGeometry, material: T.Material) {
    buffers.push(geometry);
    const mesh = new T.Mesh(geometry, material);
    mesh.name = name;
    root.add(mesh);
    return mesh;
  }
  mount('bonnet', coupeBonnet(), paint);
  const dash = new Batch(),
    glow = new Batch(),
    mirrors = new Batch(),
    wheel = new Batch();
  const facets = phone ? 24 : 48;
  const roll = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number) =>
    dash.add(new T.SphereGeometry(1, facets, phone ? 6 : 12).scale(w, h, d).translate(x, y, z), tint);

  // Headliner, window seals, door caps and A pillars. The windshield is an open aperture.
  dash.box([1.35, 0.08, 0.73], [0, 1.295, -0.29], carbon);
  dash.line(
    [
      [-0.62, 1.22, 0.065],
      [0, 1.254, 0.07],
      [0.62, 1.22, 0.065],
    ],
    0.027,
    leather,
  );
  for (const side of [-1, 1]) {
    const pillar: Point[] = [
      [0.58 * side, 1.254, -0.28],
      [0.593 * side, 1.218, 0.16],
      [0.637 * side, 1.094, 0.51],
      [0.708 * side, 0.788, 0.89],
    ];
    dash.line(pillar, 0.043, carbon, 10);
    dash.line(
      pillar.map(([x, y, z]) => [x - 0.024 * side, y - 0.016, z]),
      0.029,
      leather,
      8,
    );
    dash.box([0.14, 0.45, 1.55], [0.793 * side, 0.576, 0.087], carbon);
    dash.box([0.128, 0.042, 1.56], [0.785 * side, 0.805, 0.087], leather);
    dash.box([0.008, 0.009, 1.52], [0.72 * side, 0.771, 0.087], copper);
    // Convex mirror housings. Both faces use scene lighting when a probe is available.
    dash.line(
      [
        [side * 0.78, 0.799, 0.53],
        [side * 0.925, 0.911, 0.51],
      ],
      0.03,
      carbon,
    );
    roll(side * 0.957, 0.925, 0.51, 0.125, 0.065, 0.078, 0xad341c);
    roll(side * 0.957, 0.925, 0.472, 0.119, 0.062, 0.055, carbon);
    mirrors.add(
      new T.SphereGeometry(1, facets, 10)
        .scale(0.113, 0.053, 0.022)
        .rotateY(0.31 * side)
        .translate(side * 0.957, 0.925, 0.413),
    );
  }
  const glass = new T.MeshStandardMaterial({ color: 0xaacadc, metalness: 0.83, roughness: 0.115 });
  mount('wing-mirrors', mirrors.finish(), glass);
  // Dashboard, instrument hood and double seam.
  dash.box([1.52, 0.39, 0.51], [0, 0.592, 0.626], carbon);
  roll(0, 0.766, 0.617, 0.91, 0.069, 0.255, leather);
  roll(driver, 0.84, 0.56, 0.238, 0.06, 0.194, carbon);
  dash.box([1.46, 0.024, 0.05], [0, 0.685, 0.363], silver);
  dash.box([1.46, 0.006, 0.03], [0, 0.699, 0.349], copper);
  dash.line(
    [
      [-0.7, 0.797, 0.467],
      [0, 0.799, 0.376],
      [0.7, 0.797, 0.467],
    ],
    0.002,
    copper,
  );
  for (let i = -27; i <= 27; i++) {
    const x = i * 0.025;
    dash.box([0.015, 0.002, 0.003], [x, 0.799, 0.366 + 0.21 * x * x], silver);
  }
  // Metal-ringed air vents with recessed vanes.
  for (const x of [-0.596, -0.394, 0.603]) {
    dash.add(new T.TorusGeometry(0.049, 0.005, 6, facets).translate(x, 0.751, 0.336), silver);
    dash.add(new T.CircleGeometry(0.049, facets).translate(x, 0.751, 0.339), 0x060a0d);
    for (let i = -2; i <= 2; i++) {
      dash.box(
        [2 * Math.sqrt(0.046 ** 2 - (i * 0.016) ** 2), 0.005, 0.009],
        [x, 0.751 + i * 0.016, 0.335],
        leather,
        0.2,
      );
    }
    dash.box([0.026, 0.006, 0.006], [x, 0.751, 0.328], silver);
  }

  // The screen is a schematic of the Bay ring road. The position and heading use the car simulation.
  const screenX = -0.073,
    screenY = 0.766,
    mapScale = 0.00285;
  dash.box([0.275, 0.17, 0.027], [screenX, screenY, 0.344], carbon);
  glow.box([0.26, 0.154, 0.003], [screenX, screenY, 0.329], 0x102b39);
  glow.box([0.26, 0.022, 0.002], [screenX, screenY + 0.065, 0.326], 0x275969);
  for (const sign of [-1, 1]) {
    glow.box([60 * mapScale, 0.006, 0.002], [screenX, screenY + sign * 12 * mapScale, 0.325], 0x86bcc5);
    glow.box([0.006, 24 * mapScale, 0.002], [screenX + sign * 30 * mapScale, screenY, 0.325], 0x86bcc5);
  }
  // Central blocks, the pier and the hotel strip inland.
  for (let i = 0; i < 6; i++) {
    const x = screenX + (i - 2.5) * 0.024;
    glow.box([0.019, 0.014, 0.002], [x, screenY + 0.011, 0.326], 0x276577);
    glow.box([0.019, 0.018, 0.002], [x, screenY - 0.011, 0.326], 0x295365);
  }
  glow.box([0.061, 0.007, 0.002], [screenX + 0.023, screenY + 0.062, 0.323], 0xaf9463);
  glow.box([0.008, 0.023, 0.002], [screenX, screenY + 0.051, 0.323], 0xaf9463);
  const arrow = new Batch();
  arrow.add(new T.CircleGeometry(0.019, 3, Math.PI / 2).translate(0, 0, 0.002), 0x091421);
  arrow.add(new T.CircleGeometry(0.014, 3, Math.PI / 2), 0xffaa43);
  const pointer = mount('quay-map', arrow.finish(), light);

  // The handwheel rotates around a raked steering column. Preserve a sight line to the cluster.
  const segments = phone ? 44 : 80;
  wheel.add(new T.TorusGeometry(0.168, 0.018, phone ? 8 : 12, segments), carbon);
  wheel.add(new T.TorusGeometry(0.154, 0.0017, 4, segments).translate(0, 0, -0.012), copper);
  for (const side of [-1, 1]) {
    wheel.add(
      new T.BoxGeometry(0.134, 0.041, 0.026).rotateZ(0.19 * side).translate(0.102 * side, -0.014, 0),
      leather,
    );
    wheel.add(
      new T.BoxGeometry(0.111, 0.006, 0.008).rotateZ(0.19 * side).translate(0.105 * side, -0.028, -0.014),
      silver,
    );
    wheel.add(
      new T.BoxGeometry(0.015, 0.137, 0.021).rotateZ(0.27 * side).translate(0.033 * side, -0.099, 0),
      silver,
    );
    for (let k = 0; k < 3; k++)
      wheel.box([0.011, 0.01, 0.003], [side * (0.079 + k * 0.015), -0.017 + k * 0.003, -0.015], carbon);
    const paddleX = driver + side * 0.126;
    dash.box([0.03, 0.103, 0.02], [paddleX, 0.8, 0.244], leather, 0.28);
    dash.box([0.017, 0.003, 0.003], [paddleX, 0.833, 0.242], silver, 0.28);
    if (side < 0) dash.box([0.003, 0.017, 0.003], [paddleX, 0.833, 0.242], silver, 0.28);
  }
  wheel.add(new T.TorusGeometry(0.168, 0.019, 10, 4, 0.077).rotateZ(Math.PI / 2 - 0.0385), copper);
  wheel.add(
    new T.CylinderGeometry(0.052, 0.061, 0.045, facets).rotateX(Math.PI / 2).translate(0, 0, -0.011),
    leather,
  );
  wheel.add(new T.TorusGeometry(0.048, 0.0018, 4, facets).translate(0, 0, -0.034), silver);
  for (let i = 0; i < 3; i++)
    wheel.add(new T.BoxGeometry(0.032 - i * 0.007, 0.005, 0.002).translate(0, 0.009 - i * 0.009, -0.035), copper);
  const rim = mount('steering', wheel.finish(), trim);
  rim.position.set(driver, 0.761, 0.183);
  rim.rotation.order = 'YXZ';
  rim.rotation.x = 0.322;

  // Speedometer. Update segment colours only when the displayed integer changes.
  const dialY = 0.799,
    dialZ = 0.344;
  dash.box([0.361, 0.164, 0.032], [driver, dialY, dialZ + 0.017], carbon);
  dash.box([0.359, 0.003, 0.006], [driver, dialY + 0.081, dialZ], copper);
  glow.box([0.343, 0.149, 0.003], [driver, dialY, dialZ - 0.002], 0x07131a);
  const ticks = 36;
  for (let i = 0; i <= ticks; i++) {
    const a = -1.77 + (i / ticks) * 3.54;
    glow.add(
      new T.BoxGeometry(0.0035, i % 3 === 0 ? 0.014 : 0.007, 0.003)
        .translate(0, 0.063, 0)
        .rotateZ(a)
        .translate(driver, dialY - 0.006, dialZ - 0.006),
      i > 29 ? 0xff904c : 0x87cfd4,
    );
  }
  const digits = new Batch();
  for (let i = 0; i < 3; i++) {
    const x = driver + 0.029 * (1 - i);
    for (const [dx, dy] of [
      [0, 2],
      [-1, 1],
      [-1, -1],
      [0, -2],
      [1, -1],
      [1, 1],
      [0, 0],
    ]) {
      digits.box(
        [dx ? 0.0048 : 0.018, dx ? 0.015 : 0.0048, 0.001],
        [x + dx * 0.01, dialY + 0.006 + dy * 0.01, dialZ - 0.009],
      );
    }
  }
  const display = mount('speed-kmh', digits.finish(), light);
  const colors = display.geometry.attributes.color;
  const perSegment = colors.count / 21;
  const masks = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  const on = new T.Color(0xdbffff),
    off = new T.Color(0x0a1921);
  const needle = new Batch();
  needle.box([0.005, 0.02, 0.002], [0, 0.057, 0], 0xff902e);
  const marker = mount('speed-needle', needle.finish(), light);
  marker.position.set(driver, dialY - 0.006, dialZ - 0.012);
  // Fixed KM/H label in the same batch as the dial and a pair of instrument accents.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      glow.box(
        [0.034 - 0.003 * i, 0.004, 0.003],
        [driver + 0.087 * sign, dialY - 0.029 + i * 0.012, dialZ - 0.008],
        i === 5 ? 0xf99749 : 0x3593a1,
      );
    }
  }
  const letters = ['101110100110101', '101111111101101', '001001010100100', '101101111101101'];
  letters.forEach((mask, k) => {
    for (let i = 0; i < mask.length; i++)
      if (mask[i] === '1')
        glow.box(
          [0.0024, 0.0024, 0.001],
          [driver + (7 - (i % 3) - 4 * k) * 0.0024, dialY - 0.02 - Math.floor(i / 3) * 0.0024, dialZ - 0.008],
          0x96d2d8,
        );
  });
  mount('instruments', glow.finish(), light);
  mount('dashboard', dash.finish(), trim);
  let previous = -1;
  return {
    root,
    update(body: T.Group, steer: number, speed: number, x: number, z: number, heading: number) {
      root.position.copy(body.position);
      root.quaternion.copy(body.quaternion);
      // The driver looks along +Z. A positive steering command turns the wheel clockwise.
      rim.rotation.z = -4.4 * steer;
      pointer.position.set(
        screenX - T.MathUtils.clamp(x, -39, 39) * mapScale,
        screenY - T.MathUtils.clamp(z - 12, -21, 21) * mapScale,
        0.319,
      );
      pointer.rotation.z = Math.PI - heading;
      const kmh = Math.min(999, Math.round(Math.abs(speed) * 3.6));
      marker.rotation.z = -1.77 + 3.54 * Math.min(1, kmh / 180);
      if (kmh === previous) return;
      previous = kmh;
      for (let i = 0; i < 3; i++) {
        const digit = Math.floor(kmh / 10 ** (2 - i));
        const mask = i === 2 || digit ? masks[digit % 10] : 0;
        for (let s = 0; s < 7; s++) {
          const c = mask & (1 << s) ? on : off;
          const start = (7 * i + s) * perSegment;
          for (let v = start; v < start + perSegment; v++) colors.setXYZ(v, c.r, c.g, c.b);
        }
      }
      colors.needsUpdate = true;
    },
    pose(camera: T.PerspectiveCamera) {
      eye.getWorldPosition(camera.position);
      eye.getWorldQuaternion(camera.quaternion);
    },
    dispose() {
      root.removeFromParent();
      for (const geometry of buffers) geometry.dispose();
      for (const material of [paint, light, trim, glass]) material.dispose();
    },
  };
}
