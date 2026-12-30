/** What the road, its land, the sky over it and the vehicles on it look like. */
import * as THREE from 'three/webgpu';
import { attribute, abs, float, fract, fwidth, mix, mx_noise_float, normalWorld, positionGeometry, smoothstep, step, uniform, vec3, varying } from 'three/tsl';
import { RibbonView, roadSpot, type RibbonPiece } from 'fresnel-engine/experimental';
import { HighwayRole, type HighwayTraffic } from '../../../src/ai/highway';
import { buildTrafficArchetype, FLEET_BY_ID } from '../../night-drive/vehicles/trafficFleet';
import { FROM, ground, half, KINDS, LANE, land, line, MEDIAN, TO, TRAFFIC, WIDTH } from './route';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const HAZE = new THREE.Color(0xb9c9d3);

export function sky(scene: THREE.Scene, sight: number, shadow: number): { sun: THREE.DirectionalLight; follow(at: THREE.Vector3, eye: THREE.Vector3): void; level: { value: number } } {
  scene.fog = new THREE.Fog(HAZE, sight * 0.12, sight);
  const sun = new THREE.DirectionalLight(0xfff0d8, 3.1), fill = new THREE.HemisphereLight(0xcfe0f2, 0x8d8468, 1.35), way = new THREE.Vector3(-0.5, 0.62, 0.42).normalize();
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 320 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.06;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(sight * 1.6, 32, 20), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false })), up = (positionGeometry as N).normalize().y;
  // The haze stands as high as anything that comes out of it.
  (dome.material as THREE.MeshBasicNodeMaterial).colorNode = mix(uniform(HAZE), vec3(0.17, 0.36, 0.63), smoothstep(0.07, 0.75, up)) as N;
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  const water = new THREE.MeshStandardNodeMaterial({ color: 0x2c5a66, roughness: 0.28 }), level = uniform(0), sea = new THREE.Mesh(new THREE.PlaneGeometry(sight * 2.4, sight * 2.4).rotateX(-Math.PI / 2), water);
  sea.receiveShadow = false;
  scene.add(sun, sun.target, fill, dome, sea);
  return {
    sun, level,
    follow(at, eye) {
      sun.target.position.copy(at);
      sun.position.copy(at).addScaledVector(way, 170);
      dome.position.copy(eye);
      sea.position.set(eye.x, level.value, eye.z);
    },
  };
}

const SIDES = [-760, -380, -190, -95, -48, -26, -15, -10.5, 0, 10.5, 15, 26, 48, 95, 190, 380, 760], spot = roadSpot(), mid = roadSpot();
/** Vertices in a row across: the land, the road's top, and for each side the outside, top and inside of its wall. */
const ACROSS = SIDES.length + 2 + 12, STEPS = [5, 10, 25];
export const PIECE = 100;

/** One piece of road with its land, its bridge where it is one, and the bridge's feet. */
export function write(from: number, to: number, level: number, out: RibbonPiece): void {
  const rows = Math.max(1, Math.round((to - from) / STEPS[level])), { position: p, normal: n, meta: m, index } = out;
  line.at((from + to) / 2, 0, mid);
  Object.assign(out.origin, { x: Math.round(mid.x), y: Math.round(mid.y), z: Math.round(mid.z) });
  const { origin } = out;
  let v = 0, q = 0;
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, a: number, b: number, kind: number): void => {
    const o = v++ * 3;
    p[o] = x - origin.x; p[o + 1] = y - origin.y; p[o + 2] = z - origin.z;
    n[o] = nx; n[o + 1] = ny; n[o + 2] = nz;
    m[o] = a; m[o + 1] = b; m[o + 2] = kind;
  };
  /** Two triangles, whichever way round looks the way the first corner's normal does. */
  const quad = (a: number, b: number, c: number, d: number): void => {
    const i = a * 3, j = b * 3, k = c * 3, ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2], vx = p[k] - p[i], vy = p[k + 1] - p[i + 1], vz = p[k + 2] - p[i + 2];
    const out = (uy * vz - uz * vy) * n[i] + (uz * vx - ux * vz) * n[i + 1] + (ux * vy - uy * vx) * n[i + 2] > 0, e = out ? b : c, f = out ? c : b;
    index[q++] = a; index[q++] = e; index[q++] = f; index[q++] = b; index[q++] = out ? d : c; index[q++] = out ? c : d;
  };
  // The paint repeats every 12 m, so that is as far as it has to count.
  const start = from % 12;
  for (let r = 0; r <= rows; r++) {
    const s = from + ((to - from) * r) / rows, along = start + s - from;
    line.at(s, 0, mid);
    const { dx, dz, y: road } = mid, wide = half(s), top = (side: number): number => road - mid.lean * Math.max(-10.5, Math.min(10.5, side));
    for (const side of SIDES) {
      line.at(s, side, spot);
      const { x, z } = spot, h = ground(x, z, side, top(side)), e = 4, hx = ground(x + dx * e, z + dz * e, side, top(side) + mid.climb * e) - h, hs = ground(x - dz * e, z + dx * e, side + e, top(side + e)) - ground(x + dz * e, z - dx * e, side - e, top(side - e));
      const a = hx / e, b = hs / (2 * e), l = 1 / Math.hypot(a, b, 1);
      put(x, h, z, (-a * dx + b * dz) * l, l, (-a * dz - b * dx) * l, 0.5 + 0.5 * Math.sin(x * 0.031 + 2 * Math.sin(z * 0.013)) * Math.sin(z * 0.027), h, 2);
    }
    for (const side of [-wide, wide]) { line.at(s, side, spot); put(spot.x, spot.y, spot.z, dz * mid.lean, 1, -dx * mid.lean, side, along, 0); }
    // A bridge has a wall on each side and a thick edge; on land the wall is a low curb that sinks into the grass.
    const wall = s > FROM + 95 && road - land(mid.x, mid.z) > 4.5 ? 0.85 : -0.02, deep = wall > 0 ? 1.1 : 0.35;
    for (const w of [-1, 1]) {
      line.at(s, w * wide, spot);
      const { x, y, z } = spot, ox = -dz * w * 0.3, oz = dx * w * 0.3;
      put(x + ox, y - deep, z + oz, -dz * w, 0, dx * w, 0, along, 1); put(x + ox, y + wall, z + oz, -dz * w, 0, dx * w, 0, along, 1);
      put(x + ox, y + wall, z + oz, 0, 1, 0, 0, along, 1); put(x, y + wall, z, 0, 1, 0, 0, along, 1);
      put(x, y + wall, z, dz * w, 0, -dx * w, 0, along, 1); put(x, y - 0.05, z, dz * w, 0, -dx * w, 0, along, 1);
    }
    if (!r) continue;
    const b = r * ACROSS, a = b - ACROSS, L = SIDES.length;
    for (let k = 0; k < L - 1; k++) quad(a + k, b + k, a + k + 1, b + k + 1);
    quad(a + L, b + L, a + L + 1, b + L + 1);
    for (let k = 0; k < 6; k++) { const c = L + 2 + k * 2; quad(a + c, a + c + 1, b + c, b + c + 1); }
  }
  if (level < 2) for (let s = Math.ceil(from / 40) * 40; s < to; s += 40) {
    line.at(s, 0, mid);
    const low = land(mid.x, mid.z);
    if (mid.y - low < 5.5) continue;
    for (const side of [-5.5, 5.5]) {
      line.at(s, side, spot);
      const base = v;
      for (const [cx, cz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (const y of [low - 1, mid.y - 0.6]) { const ox = cx * mid.dx * 0.8 - cz * mid.dz * 0.8, oz = cx * mid.dz * 0.8 + cz * mid.dx * 0.8; put(spot.x + ox, y, spot.z + oz, ox, 0, oz, 0, 0, 1); }
      for (let k = 0; k < 4; k++) { const a = base + k * 2, b = base + ((k + 1) % 4) * 2; quad(a, a + 1, b, b + 1); }
    }
  }
  out.vertices = v;
  out.indices = q;
}

export function road(sight: number, changed: (piece: number, level: number) => void): RibbonView {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }), r: N = varying(attribute('ribbon', 'vec3')), side = r.x, along = r.y, kind = r.z;
  const line1 = (at: number, wide: number): N => { const w = fwidth(side).max(0.01), d = abs(abs(side).sub(at)); return smoothstep(float(wide).add(w), float(wide), d).mul(float(wide).div(w).min(1)); };
  const dash = step(fract(along.div(12)), 0.25), white = line1(WIDTH / 2 - 0.45, 0.07).add(line1(MEDIAN / 2 + LANE, 0.06).mul(dash)).min(1), yellow = line1(MEDIAN / 2 - 0.15, 0.07);
  const grain = mx_noise_float(vec3(side.mul(3), along.mul(0.6), 0)).mul(0.06).add(1), worn = smoothstep(1.1, 0.2, abs(abs(abs(side).sub(MEDIAN / 2 + LANE)).sub(LANE / 2)).sub(0.8).abs()).mul(0.1);
  const tar = mix(mix(vec3(0.105, 0.107, 0.112).mul(grain).mul(float(1).sub(worn)), vec3(0.72), white.mul(0.85)), vec3(0.72, 0.5, 0.08), yellow.mul(0.85));
  // Grass, drier on the slopes, sand by the water.
  const grass = mix(vec3(0.15, 0.2, 0.065), vec3(0.27, 0.26, 0.11), side), steep = smoothstep(0.93, 0.8, normalWorld.y), sand = smoothstep(1.6, 0.4, along);
  const soil = mix(mix(grass, vec3(0.25, 0.21, 0.15), steep), vec3(0.5, 0.43, 0.3), sand);
  const beton = vec3(0.45, 0.44, 0.42);
  material.colorNode = mix(mix(tar, beton, step(0.5, kind)), soil, step(1.5, kind));
  const room = (rows: number): { vertices: number; indices: number } => ({ vertices: (rows + 1) * ACROSS + 48, indices: rows * (SIDES.length - 1 + 1 + 6) * 6 + 48 * 3 });
  const view = new RibbonView({
    length: TO - FROM, piece: PIECE, lead: 4, material, changed,
    levels: [{ to: sight * 0.28, ...room(20) }, { to: sight * 0.6, ...room(10) }, { to: sight + 60, ...room(4) }],
    write: (a, b, level, out) => write(FROM + a, FROM + b, level, out),
  });
  return view;
}

/** Trees beside the road: so many to a piece, gone with it. */
export class Trees {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private readonly at = new Map<number, number>();
  private readonly free: number[];
  private readonly m = new THREE.Matrix4();
  constructor(private readonly pieces: number, private readonly each: number) {
    const crown = new THREE.ConeGeometry(1.9, 6.4, 7).translate(0, 5, 0), low = new THREE.ConeGeometry(2.5, 4.6, 7).translate(0, 3, 0), stem = new THREE.CylinderGeometry(0.2, 0.3, 2, 6).translate(0, 0.6, 0);
    this.meshes = ([[crown, 0x2f4a2a], [low, 0x27402a], [stem, 0x4c3a2a]] as const).map(([g, color]) => {
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardNodeMaterial({ color, roughness: 1, flatShading: true }), pieces * each);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      for (let i = 0; i < pieces * each; i++) mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
      this.group.add(mesh);
      return mesh;
    });
    this.free = Array.from({ length: pieces }, (_, i) => i);
  }
  changed(piece: number, level: number): void {
    const { each, m } = this, had = this.at.get(piece);
    if (level >= 0 ? had !== undefined : had === undefined) return;
    const slot = had ?? this.free.pop()!;
    if (had === undefined) this.at.set(piece, slot); else { this.at.delete(piece); this.free.push(slot); }
    for (let i = 0; i < each; i++) {
      const h = (k: number): number => { const v = Math.sin((piece * 57 + i) * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }, s = FROM + (piece + h(1)) * PIECE, side = (h(2) < 0.5 ? -1 : 1) * (24 + h(3) ** 2 * 260);
      line.at(s, side, spot);
      line.at(s, 0, mid);
      const y = ground(spot.x, spot.z, side, mid.y), big = level < 0 || y < 2.5 ? 0 : 0.7 + h(4) * 0.8;
      m.makeRotationY(h(5) * 6.3).scale(new THREE.Vector3(big, big * (0.85 + h(6) * 0.4), big)).setPosition(spot.x, y - 0.2, spot.z);
      for (const mesh of this.meshes) mesh.setMatrixAt(slot * each + i, m);
    }
    for (const mesh of this.meshes) { mesh.instanceMatrix.addUpdateRange(slot * each * 16, each * 16); mesh.instanceMatrix.needsUpdate = true; }
  }
  count(zero: { x: number; y: number; z: number }): void { this.group.position.set(-zero.x, -zero.y, -zero.z); }
}

const PAINTS = [0xc9ced4, 0x23272d, 0x7a1f22, 0x2a4668, 0x56636b, 0xb9b2a2, 0x31493b, 0xe6e6e2];
/** Everybody on the road, one draw for each kind near and one far. */
export class Cars {
  readonly group = new THREE.Group();
  private readonly near: THREE.InstancedMesh[];
  private readonly far: THREE.InstancedMesh[];
  private readonly m = new THREE.Matrix4();
  private readonly colour = new THREE.Color();
  constructor(private readonly sim: HighwayTraffic, private readonly sight: number) {
    // Share one material across all near/far car archetypes so spawning new vehicle kinds never compiles a shader mid-drive.
    const carMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 });
    const make = (lod: 'near' | 'far', most: number): THREE.InstancedMesh[] => KINDS.map((k) => {
      const mesh = new THREE.InstancedMesh(buildTrafficArchetype({ ...FLEET_BY_ID.get(k)!, paintHex: 0xffffff }, lod), carMat, most);
      mesh.frustumCulled = false;
      mesh.castShadow = lod === 'near';
      mesh.setColorAt(0, this.colour.set(0xffffff));
      this.group.add(mesh);
      return mesh;
    });
    this.near = make('near', 24);
    this.far = make('far', sim.most);
  }
  static place(s: number, side: number, way: number, turn: number, zero: { x: number; y: number; z: number }, m: THREE.Matrix4): THREE.Matrix4 {
    line.at(s, side, spot);
    const c = Math.cos(turn), e = Math.sin(turn), fx = (spot.dx * c - spot.dz * e) * way, fz = (spot.dz * c + spot.dx * e) * way, climb = spot.climb * way, lean = spot.lean * way, l = 1 / Math.hypot(1, climb);
    // Forward is +Z, up is square to the road.
    const f = [fx * l, climb * l, fz * l], rx = -fz, rz = fx, right = [rx, -lean, rz], k = 1 / Math.hypot(1, lean), u = [(right[1] * f[2] - right[2] * f[1]) * k, (right[2] * f[0] - right[0] * f[2]) * k, (right[0] * f[1] - right[1] * f[0]) * k];
    return m.set(-right[0] * k, u[0], f[0], spot.x - zero.x, -right[1] * k, u[1], f[1], spot.y - zero.y + 0.01, -right[2] * k, u[2], f[2], spot.z - zero.z, 0, 0, 0, 1);
  }
  update(s: number, zero: { x: number; y: number; z: number }): void {
    const { sim, near, far } = this;
    for (const l of [...near, ...far]) l.count = 0;
    for (let i = 0; i < sim.most; i++) {
      if (sim.role[i] === HighwayRole.Free) continue;
      const way = sim.road[i] ? -1 : 1, x = sim.drawnX(i), at = way > 0 ? TRAFFIC[0] + x : TRAFFIC[1] - x, off = Math.abs(at - s);
      if (off > this.sight) continue;
      const k = sim.kind[i], close = off < 70 && near[k].count < 24 ? near[k] : far[k], n = close.count++;
      close.setMatrixAt(n, Cars.place(at, (MEDIAN / 2 + LANE + sim.y[i]) * way, way, 0, zero, this.m));
      close.setColorAt(n, this.colour.set(PAINTS[Math.floor(sim.look[i] * PAINTS.length)]));
    }
    for (const l of [...near, ...far]) { l.visible = l.count > 0; l.instanceMatrix.needsUpdate = true; l.instanceColor!.needsUpdate = true; }
  }
}
