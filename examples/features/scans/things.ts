/** The things that stand in the scan: a toy car made as one smooth shape, a glass ball and a lantern. All made here. */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, clamp, cubeTexture, Discard, exp, select, dot, float, Fn, max, mix, normalize, normalWorld, positionLocal, positionWorld, cameraPosition, pow, fract, screenCoordinate, sin, uv, vec2, refract, reflect, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { displayColor, forDisplay, type SplatLook } from '../../../src/experimental/splats/splats';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---- Smooth shapes from distances

const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);
const egg = (x: number, y: number, z: number, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz, k = Math.hypot(a, b, c);
  return (k * (k - 1)) / Math.max(1e-6, Math.hypot(a / rx, b / ry, c / rz));
};
const block = (x: number, y: number, z: number, cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, r: number): number => {
  const a = Math.abs(x - cx) - hx + r, b = Math.abs(y - cy) - hy + r, c = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(0, Math.max(a, b, c)) - r;
};
type Shape = (x: number, y: number, z: number) => number;
/** The surface where a distance is 0: a point in each cell it goes through, joined over the cells' edges. */
function skin(f: Shape, lo: number[], hi: number[], h: number): THREE.BufferGeometry {
  const n = lo.map((v, a) => Math.ceil((hi[a] - v) / h)), at = (i: number, j: number, k: number): number => (i * (n[1] + 1) + j) * (n[2] + 1) + k, v = new Float32Array((n[0] + 1) * (n[1] + 1) * (n[2] + 1));
  for (let i = 0; i <= n[0]; i++) for (let j = 0; j <= n[1]; j++) for (let k = 0; k <= n[2]; k++) v[at(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const points: number[] = [], normals: number[] = [], index: number[] = [], known = new Int32Array(v.length).fill(-1);
  const point = (i: number, j: number, k: number): number => {
    const key = at(i, j, k);
    if (known[key] >= 0) return known[key];
    const s = [0, 0, 0];
    let c = 0;
    for (let a = 0; a < 3; a++) for (let q = 0; q < 4; q++) {
      const o = [0, 0, 0];
      o[(a + 1) % 3] = q & 1;
      o[(a + 2) % 3] = q >> 1;
      const p = v[at(i + o[0], j + o[1], k + o[2])], e = v[at(i + o[0] + (a === 0 ? 1 : 0), j + o[1] + (a === 1 ? 1 : 0), k + o[2] + (a === 2 ? 1 : 0))];
      if (p < 0 === e < 0) continue;
      o[a] = p / (p - e);
      for (let b = 0; b < 3; b++) s[b] += o[b];
      c++;
    }
    const p = [i + s[0] / c, j + s[1] / c, k + s[2] / c].map((x, a) => lo[a] + x * h), e = h * 0.35;
    const g = [f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]), f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]), f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e)], l = Math.hypot(...g) || 1;
    points.push(...p);
    normals.push(g[0] / l, g[1] / l, g[2] / l);
    return (known[key] = points.length / 3 - 1);
  };
  for (let i = 1; i < n[0]; i++) for (let j = 1; j < n[1]; j++) for (let k = 1; k < n[2]; k++) {
    const s = v[at(i, j, k)] < 0;
    if (s !== v[at(i + 1, j, k)] < 0) add(s, point(i, j, k), point(i, j - 1, k), point(i, j - 1, k - 1), point(i, j, k - 1));
    if (s !== v[at(i, j + 1, k)] < 0) add(s, point(i, j, k), point(i, j, k - 1), point(i - 1, j, k - 1), point(i - 1, j, k));
    if (s !== v[at(i, j, k + 1)] < 0) add(s, point(i, j, k), point(i - 1, j, k), point(i - 1, j - 1, k), point(i, j - 1, k));
  }
  function add(out: boolean, a: number, b: number, c: number, d: number): void {
    index.push(...(out ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
  }
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return g;
}

/** What lights the things: they stand in the scan's own light. */
export interface ThingLight {
  /** Look-up of the scan's surroundings, already tinted. */
  around: N;
  /** Sun and lamps. */
  lights: N;
}
function lit(m: THREE.MeshStandardNodeMaterial, l: ThingLight): typeof m {
  m.envNode = l.around;
  m.lightsNode = l.lights;
  return forDisplay(m);
}

/** Makes one mesh of all that share a parent and a material: few draws for many small parts. */
function join(root: THREE.Object3D): void {
  const groups = new Map<string, THREE.Mesh[]>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const key = `${m.parent!.id} ${(m.material as THREE.Material).uuid} ${m.userData.noShadow ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  });
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const parts = meshes.map((m) => {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
      return g.applyMatrix4(m.matrix);
    });
    const one = new THREE.Mesh(mergeGeometries(parts), meshes[0].material);
    one.userData = meshes[0].userData;
    meshes[0].parent!.add(one);
    for (const m of meshes) m.removeFromParent();
  }
}

// ---- The car: nose along +z, wheels on y = 0, 0.46 long.

export const CAR = { long: 0.46, wide: 0.2, wheel: 0.044, axle: 0.135, track: 0.084 };
const bodyShape: Shape = (x, y, z) => {
  x = Math.abs(x);
  let d = block(x, y, z, 0, 0.074, 0, 0.074, 0.032, 0.2, 0.03);
  d = smin(d, egg(x, y, z, 0, 0.093, 0.1, 0.066, 0.045, 0.128), 0.03);
  d = smin(d, egg(x, y, z, 0, 0.1, -0.115, 0.07, 0.05, 0.115), 0.04);
  for (const e of [CAR.axle, -CAR.axle]) d = smin(d, egg(x, y, z, 0.083, 0.068, e, 0.03, 0.047, 0.076), 0.018);
  d = smin(d, block(x, y, z, 0.079, 0.048, 0, 0.021, 0.008, 0.09, 0.007), 0.012);
  d = smax(d, -block(x, y, z, 0, 0.142, -0.018, 0.05, 0.05, 0.06, 0.02), 0.012);
  for (const e of [CAR.axle, -CAR.axle]) d = smax(d, -Math.max(Math.hypot(y - CAR.wheel, z - e) - 0.052, 0.062 - x), 0.006);
  return smax(d, 0.034 - y, 0.01);
};

export interface ToyCar {
  root: THREE.Group;
  /** Leans and pitches over the wheels. */
  body: THREE.Group;
  /** Front ones first. */
  wheels: THREE.Group[];
  steering: THREE.Object3D;
  key: THREE.Object3D;
  /** How bright the lamps are, 0 to 1. */
  lamps: { value: number };
}
export function toyCar(l: ThingLight, fine: boolean): ToyCar {
  const root = new THREE.Group(), body = new THREE.Group(), lamps = uniform(0);
  root.add(body);
  const paint = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04 }), p = positionLocal, side = abs(p.x);
  const stripe = smoothstep(0.0185, 0.0175, side).max(smoothstep(0.0265, 0.0258, side).mul(smoothstep(0.0215, 0.0222, side))).mul(smoothstep(0.095, 0.1, p.y));
  const seam = smoothstep(0.0011, 0.0004, abs(abs(p.z.add(0.012)).sub(0.052))).mul(smoothstep(0.066, 0.068, side)).mul(smoothstep(0.058, 0.062, p.y));
  paint.colorNode = mix(mix(vec3(0.62, 0.02, 0.012), vec3(0.82, 0.74, 0.58), stripe), vec3(0.05, 0.004, 0.003), seam.mul(0.85)) as N;
  // Little light gets under it.
  paint.aoNode = smoothstep(0.02, 0.09, p.y).mul(0.75).add(0.25) as N;
  lit(paint, l);
  const chrome = lit(new THREE.MeshStandardNodeMaterial({ color: 0xe8e4dc, metalness: 1, roughness: 0.12 }), l), rubber = lit(new THREE.MeshStandardNodeMaterial({ color: 0x15130f, roughness: 0.8 }), l), cream = lit(new THREE.MeshStandardNodeMaterial({ color: 0xd9cba8, roughness: 0.45 }), l), leather = lit(new THREE.MeshStandardNodeMaterial({ color: 0x5a2f18, roughness: 0.55 }), l), brass = lit(new THREE.MeshStandardNodeMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.22 }), l);
  const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = body): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  put(skin(bodyShape, [-0.13, 0.015, -0.25], [0.13, 0.17, 0.25], fine ? 0.0052 : 0.0075), paint, 0, 0, 0);
  put(new THREE.BoxGeometry(0.12, 0.02, 0.3), rubber, 0, 0.04, 0);
  // Seats, wheel, windscreen.
  const seat = skin((x, y, z) => smin(block(x, y, z, 0, 0.008, 0, 0.02, 0.01, 0.022, 0.008), block(x, y, z - (y - 0.03) * -0.25, 0, 0.032, -0.024, 0.02, 0.026, 0.008, 0.008), 0.01), [-0.03, -0.01, -0.05], [0.03, 0.07, 0.035], 0.004);
  for (const x of [-0.0235, 0.0235]) put(seat, leather, x, 0.09, -0.034);
  const steering = new THREE.Group();
  steering.position.set(-0.0235, 0.126, 0.016);
  steering.rotation.x = 1.05;
  body.add(steering);
  put(new THREE.TorusGeometry(0.0145, 0.0018, 8, 24), cream, 0, 0, 0, steering);
  put(new THREE.BoxGeometry(0.028, 0.0025, 0.0015), chrome, 0, 0, 0, steering);
  const pane = new THREE.MeshPhysicalNodeMaterial({ color: 0xffffff, roughness: 0.05, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
  lit(pane, l);
  const bend = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const a = g.attributes.position;
    for (let i = 0; i < a.count; i++) a.setZ(i, a.getZ(i) - a.getX(i) ** 2 * 6 - a.getY(i) * 0.42);
    g.computeVertexNormals();
    return g;
  };
  const screen = put(bend(new THREE.PlaneGeometry(0.102, 0.036, 14, 3).translate(0, 0.018, 0)), pane, 0, 0.122, 0.047);
  screen.userData.noShadow = true;
  const rim = new THREE.CatmullRomCurve3([[-0.052, 0], [-0.0515, 0.03], [-0.045, 0.037], [0, 0.0385], [0.045, 0.037], [0.0515, 0.03], [0.052, 0]].map(([x, y]) => new THREE.Vector3(x, y, -x * x * 6 - y * 0.42)));
  put(new THREE.TubeGeometry(rim, 40, 0.0017, 6), chrome, 0, 0.121, 0.047);
  // Bumpers, grille, lamps.
  for (const [z, way] of [[0.213, 1], [-0.213, -1]]) {
    const curve = new THREE.CatmullRomCurve3([-1, -0.7, 0, 0.7, 1].map((x) => new THREE.Vector3(x * 0.082, 0, way * (0.006 - x * x * 0.026))));
    put(new THREE.TubeGeometry(curve, 24, 0.0052, 8), chrome, 0, 0.052, z);
  }
  const grille = put(new THREE.SphereGeometry(1, 24, 16), chrome, 0, 0.082, 0.196);
  grille.scale.set(0.026, 0.017, 0.012);
  for (let i = -2; i <= 2; i++) put(new THREE.BoxGeometry(0.0022, 0.026, 0.004), rubber, i * 0.0085, 0.082, 0.2065);
  const glass = lit(new THREE.MeshStandardNodeMaterial({ color: 0xfff4dc, roughness: 0.15 }), l), red = lit(new THREE.MeshStandardNodeMaterial({ color: 0x8a0d08, roughness: 0.25 }), l);
  glass.emissiveNode = vec3(1, 0.82, 0.5).mul((lamps as N).mul(5).add(0.12)) as N;
  red.emissiveNode = vec3(1, 0.06, 0.03).mul((lamps as N).mul(1.4).add(0.05)) as N;
  for (const x of [-0.073, 0.073]) {
    const bowl = put(new THREE.SphereGeometry(0.0165, 20, 14), chrome, x, 0.093, 0.178);
    bowl.scale.z = 1.25;
    const lens = put(new THREE.SphereGeometry(0.0138, 20, 14), glass, x, 0.093, 0.1885);
    lens.scale.z = 0.8;
    const back = put(new THREE.SphereGeometry(0.0085, 14, 10), red, x * 0.97, 0.081, -0.2);
    back.scale.z = 0.7;
  }
  // The key that winds it up.
  const key = new THREE.Group();
  key.position.set(0, 0.135, -0.148);
  key.rotation.x = -0.55;
  body.add(key);
  put(new THREE.CylinderGeometry(0.003, 0.003, 0.04, 10), brass, 0, 0.018, 0, key);
  const blade = new THREE.Group();
  key.add(blade);
  for (const x of [-0.0125, 0.0125]) put(new THREE.TorusGeometry(0.0105, 0.0032, 8, 22), brass, x, 0.05, 0, blade);
  // Wheels.
  const w = CAR.wheel, tyre = new THREE.LatheGeometry([[0.029, -0.0125], [0.038, -0.0135], [0.0425, -0.011], [w, -0.006], [w, 0.006], [0.0425, 0.011], [0.038, 0.0135], [0.029, 0.0125]].map(([r, y]) => new THREE.Vector2(r, y)), 32).rotateZ(-Math.PI / 2);
  const wall = new THREE.TorusGeometry(0.033, 0.0035, 8, 32).rotateY(Math.PI / 2), hub = new THREE.SphereGeometry(0.0285, 24, 12), nut = new THREE.SphereGeometry(0.0085, 12, 8);
  const wheels = [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sz]) => {
    const g = new THREE.Group();
    g.position.set(sx * CAR.track, w, sz * CAR.axle);
    g.rotation.order = 'YXZ';
    root.add(g);
    put(tyre, rubber, 0, 0, 0, g);
    put(wall, cream, sx * 0.0115, 0, 0, g);
    const cap = put(hub, cream, sx * 0.004, 0, 0, g);
    cap.scale.x = 0.32;
    put(nut, chrome, sx * 0.013, 0, 0, g);
    for (let i = 0; i < 5; i++) put(nut, chrome, sx * 0.011, Math.cos(i * 1.2566) * 0.0165, Math.sin(i * 1.2566) * 0.0165, g).scale.setScalar(0.32);
    return g;
  });
  join(root);
  return { root, body, wheels, steering, key: blade, lamps };
}

// ---- The glass ball

/** Bends the look at it twice, in and out, into a picture of the place all round; red, green and blue a little apart. */
export function glassBall(radius: number, around: THREE.CubeTexture, look: SplatLook, sun: N, sunColor: N, flame: { at: N; light: N }): THREE.Mesh {
  const m = new THREE.NodeMaterial();
  m.lights = m.fog = false;
  const see = (d: N): N => look.apply((cubeTexture(around, d) as N).rgb);
  m.fragmentNode = Fn(() => {
    const eye: N = normalize(positionWorld.sub(cameraPosition)).toVar(), n: N = normalize(normalWorld).toVar(), c: N = dot(eye, n).negate().toVar();
    const through = (k: number): N => {
      const inside: N = refract(eye, n, float(1 / k)).toVar();
      // To the far side of the ball, and out again.
      const n2: N = normalize(n.add(inside.mul(dot(inside, n).mul(-2)))).toVar();
      return refract(inside, n2.negate(), float(k));
    };
    const r: N = see(through(1.45)).r, g: N = see(through(1.465)).g, b: N = see(through(1.485)).b;
    const fresnel: N = pow(clamp(float(1).sub(c), 0, 1), 5).mul(0.95).add(0.045), back: N = reflect(eye, n), spark: N = pow(max(dot(back, sun), 0), 900).mul(24).add(pow(max(dot(through(1.46), sun), 0), 60).mul(1.6));
    // The lantern, seen through the ball and in it.
    const toFlame: N = normalize((flame.at as N).sub(positionWorld)).toVar(), warm: N = pow(max(dot(through(1.46), toFlame), 0), 90).mul(3).add(pow(max(dot(through(1.46), toFlame), 0), 9).mul(0.35)).add(pow(max(dot(back, toFlame), 0), 400).mul(5));
    const tint: N = mix(vec3(0.9, 0.97, 0.95), vec3(0.45, 0.6, 0.57), pow(float(1).sub(c), 3));
    return vec4(displayColor(mix(vec3(r, g, b).mul(tint), see(back), fresnel).add((sunColor as N).mul(spark).mul(0.25)).add((flame.light as N).mul(warm))), 1);
  })();
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), m);
}

// ---- The lantern: an old storm lamp.

export interface Lantern {
  root: THREE.Group;
  flame: { value: number };
  /** Height of the flame over the ground. */
  high: number;
}
export function lantern(l: ThingLight): Lantern {
  const root = new THREE.Group(), flame = uniform(1), at = (y: number): number => y * 0.9;
  const iron = lit(new THREE.MeshStandardNodeMaterial({ color: 0x3c4f4a, metalness: 0.55, roughness: 0.42 }), l), brass = lit(new THREE.MeshStandardNodeMaterial({ color: 0xc8963c, metalness: 1, roughness: 0.28 }), l);
  const turned = (points: [number, number][], m: THREE.Material): void => {
    root.add(new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, at(y))), 28), m));
  };
  turned([[0, 0], [0.066, 0], [0.07, 0.008], [0.07, 0.04], [0.06, 0.052], [0.034, 0.058], [0.034, 0.072], [0.042, 0.076], [0.042, 0.084], [0.028, 0.088], [0, 0.088]], iron);
  turned([[0.018, 0.088], [0.018, 0.104], [0.012, 0.11], [0, 0.11]], brass);
  turned([[0.044, 0.208], [0.047, 0.214], [0.04, 0.228], [0.026, 0.236], [0.026, 0.252], [0.034, 0.256], [0.028, 0.268], [0, 0.272]], iron);
  const tube = (points: number[][], r: number, m: THREE.Material): void => {
    root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, at(y), 0))), 30, r, 6), m));
  };
  for (const s of [-1, 1]) tube([[s * 0.05, 0.05], [s * 0.074, 0.08], [s * 0.078, 0.15], [s * 0.066, 0.21], [s * 0.03, 0.245]], 0.0045, iron);
  tube([[-0.074, 0.19], [-0.076, 0.27], [-0.04, 0.33], [0, 0.345], [0.04, 0.33], [0.076, 0.27], [0.074, 0.19]], 0.0022, brass);
  for (const y of [0.115, 0.185]) {
    const wire = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.0016, 6, 32).rotateX(Math.PI / 2), brass);
    wire.position.y = at(y);
    root.add(wire);
  }
  // The flame is all light; bloom makes the glow.
  const fire = new THREE.NodeMaterial(), y: N = positionLocal.y.div(0.024);
  fire.lights = fire.fog = false;
  fire.fragmentNode = vec4(mix(vec3(1.9, 0.95, 0.25), vec3(3, 2.3, 1.2), smoothstep(0.7, -0.4, y)).mul((flame as N).mul(0.9).add(0.1)) as N, 1);
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 14, 12), fire);
  f.scale.set(1, 2.1, 1);
  f.position.y = at(0.135);
  f.userData.noShadow = true;
  root.add(f);
  const chimney = new THREE.MeshPhysicalNodeMaterial({ color: 0xffffff, roughness: 0.03, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false });
  lit(chimney, l);
  chimney.emissiveNode = vec3(1, 0.5, 0.16).mul(flame as N).mul(0.35) as N;
  const g = new THREE.Mesh(new THREE.LatheGeometry([[0.03, 0.086], [0.043, 0.12], [0.046, 0.15], [0.038, 0.19], [0.032, 0.212]].map(([r, h]) => new THREE.Vector2(r, at(h))), 28), chimney);
  g.userData.noShadow = true;
  root.add(g);
  join(root);
  return { root, flame, high: at(0.15) };
}

// ---- Light in the cottage's windows

/** Warm panes just before the glass of the garden's cottage. Bars and flowers are splats, and cover them. `on` 0 to 1. */
export function windowLight(on: N, flicker: N): THREE.Mesh {
  const at: number[] = [], uvs: number[] = [], y0 = 0.89, y1 = 2.14, pane = (ax: number, az: number, bx: number, bz: number): void => {
    at.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  };
  for (const x of [-2.8, 2.8]) pane(x - 0.51, 3.12, x + 0.51, 3.12);
  for (const z of [2.13, 0, -2.13]) pane(4.12, z + 0.51, 4.12, z - 0.51);
  // The far wall of the room behind the open door.
  at.push(-1.35, 0.02, 1.9, 1.35, 0.02, 1.9, 1.35, 2.35, 1.9, -1.35, 0.02, 1.9, 1.35, 2.35, 1.9, -1.35, 2.35, 1.9);
  uvs.push(4, 0, 5, 0, 5, 1, 4, 0, 5, 1, 4, 1);
  const g = new THREE.BufferGeometry(), m = new THREE.NodeMaterial();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  m.lights = m.fog = false;
  m.fragmentNode = Fn(() => {
    // Comes on grain by grain; smoothed by the many small steps of the picture.
    const grain: N = fract(dot(screenCoordinate.xy.floor(), vec2(0.754877, 0.56984)));
    Discard(grain.greaterThan(on));
    const p: N = uv(), curtain: N = smoothstep(0.34, 0.2, p.x).max(smoothstep(0.66, 0.8, p.x)), fold: N = sin(p.x.mul(62).add(sin(p.y.mul(3)).mul(0.6))).mul(0.5).add(0.5);
    const glow: N = smoothstep(0.95, 0.05, vec2(p.x.sub(0.5).mul(1.1), p.y.sub(0.52)).length().mul(1.35));
    const room: N = mix(vec3(0.34, 0.13, 0.035), vec3(1.5, 0.86, 0.36), glow), cloth: N = vec3(0.95, 0.5, 0.2).mul(fold.mul(0.2).add(0.6)).mul(glow.mul(0.8).add(0.25));
    // Behind the door: a plastered wall over boards, with a lamp on a small table and a picture beside it.
    const q: N = vec2(p.x.sub(4), p.y).toVar(), box = (x: number, y: number, w: number, h: number): N => smoothstep(0.004, -0.004, max(q.x.sub(x).abs().sub(w), q.y.sub(y).abs().sub(h)));
    const light: N = exp(q.sub(vec2(0.62, 0.62)).mul(vec2(2.7, 2.35)).length().mul(-2.1)), board: N = smoothstep(0.02, 0.1, fract(q.x.mul(13))).mul(0.35).add(0.65);
    // The shade lets its light out above and below, in two bows on the plaster.
    const dx: N = q.x.sub(0.62).abs().mul(1.16), bows: N = smoothstep(0.03, -0.06, dx.sub(q.y.sub(0.575).abs().mul(0.75))).mul(exp(q.y.sub(0.575).abs().mul(-5)));
    const wall: N = mix(vec3(0.3, 0.135, 0.045).mul(board), vec3(1.05, 0.56, 0.21), smoothstep(0.35, 0.36, q.y)).mul(light.mul(0.8).add(bows.mul(0.75)).add(0.07)).toVar();
    // The picture: hills under an evening sky, in a dark frame, its shadow away from the lamp.
    wall.mulAssign(box(0.386, 0.652, 0.088, 0.083).mul(-0.45).add(1));
    const hills: N = mix(vec3(0.05, 0.08, 0.03), vec3(0.55, 0.3, 0.14), smoothstep(0.63, 0.645, q.y.add(sin(q.x.mul(41)).mul(0.012)).add(sin(q.x.mul(90)).mul(0.004))));
    wall.assign(mix(wall, vec3(0.1, 0.045, 0.018).mul(light.mul(1.6).add(0.4)), box(0.4, 0.66, 0.085, 0.08)));
    wall.assign(mix(wall, hills.mul(light.mul(2.2).add(0.15)), box(0.4, 0.66, 0.072, 0.066)));
    // Table, foot and shade.
    wall.assign(mix(wall, vec3(0.16, 0.07, 0.024).mul(light.add(0.35)), max(box(0.63, 0.405, 0.15, 0.011), max(box(0.5, 0.2, 0.008, 0.2), box(0.76, 0.2, 0.008, 0.2)))));
    wall.assign(mix(wall, vec3(0.42, 0.2, 0.07), box(0.62, 0.46, 0.013, 0.048)));
    const shade: N = smoothstep(0.004, -0.004, max(q.x.sub(0.62).abs().sub(mix(0.062, 0.036, q.y.sub(0.51).div(0.11).clamp(0, 1))), q.y.sub(0.565).abs().sub(0.055)));
    wall.assign(mix(wall, mix(vec3(2.1, 1.3, 0.55), vec3(1.25, 0.6, 0.2), smoothstep(0, 0.07, q.sub(vec2(0.62, 0.55)).length())), shade));
    const inside: N = select(p.x.greaterThan(2), wall, mix(room, cloth, curtain.mul(0.85)));
    return vec4(displayColor(inside.mul(flicker)), 1);
  })();
  const mesh = new THREE.Mesh(g, m);
  mesh.userData.noShadow = true;
  return mesh;
}
