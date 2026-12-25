/** Everything you see of the playground: instanced bodies, light, sky, water, painted signs and the walker. */
import * as THREE from 'three/webgpu';
import {
  abs, cos, float, floor, fract, max, min, mix, mx_noise_float, normalWorld, positionGeometry, positionWorld, sin, smoothstep, step, transformNormalToView, uniform, uv, vec3,
} from 'three/tsl';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { PhysicsBodyId, PhysicsShape, PhysicsWorld } from 'fresnel-engine/experimental';
import { COLOR, POOL, waves, type Finish } from './yard';

type Node = ReturnType<typeof float>;

function geometry(s: PhysicsShape): THREE.BufferGeometry {
  switch (s.kind) {
    case 'box': {
      const [x, y, z] = s.size as [number, number, number], small = Math.min(x, y, z);
      return new RoundedBoxGeometry(x, y, z, 2, Math.min(0.05, small * 0.22));
    }
    case 'sphere': return new THREE.SphereGeometry(s.radius, 32, 20);
    case 'capsule': return new THREE.CapsuleGeometry(s.radius, s.height - 2 * s.radius, 6, 18);
    case 'convex': {
      const points: THREE.Vector3[] = [];
      for (let i = 0; i < s.points.length; i += 3) points.push(new THREE.Vector3().fromArray(s.points as number[], i));
      const g = new ConvexGeometry(points);
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      return g;
    }
    case 'mesh': return smooth(s.vertices, s.indices);
    case 'heightfield': {
      const { columns, rows, heights, size } = s, vertices: number[] = [], indices: number[] = [];
      for (let i = 0; i < columns * rows; i++) vertices.push(((i % columns) / (columns - 1) - 0.5) * size[0], heights[i], (Math.floor(i / columns) / (rows - 1) - 0.5) * size[1]);
      for (let i = 0; i < columns * (rows - 1); i++) if ((i + 1) % columns) indices.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
      return smooth(vertices, indices);
    }
  }
}

/** Triangles as the solver has them, shaded by their neighbours. */
function smooth(vertices: ArrayLike<number>, indices: ArrayLike<number>): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry().setIndex(Array.from(indices));
  g.setAttribute('position', new THREE.Float32BufferAttribute(Float32Array.from(vertices), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((vertices.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** One material for each finish; the colour comes with each instance. */
function materials(): Record<Finish, THREE.MeshStandardNodeMaterial> {
  const make = (roughness: number, metalness = 0): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  const grain = (scale: number): Node => mx_noise_float(positionWorld.mul(scale)) as unknown as Node;
  const deck = make(0.9), at = positionWorld.xz, tile = fract(at.div(2)), seam = min(min(tile.x, float(1).sub(tile.x)), min(tile.y, float(1).sub(tile.y)));
  const checks = fract(floor(at.div(2)).x.add(floor(at.div(2)).y).mul(0.5)).mul(2), flat = step(0.7, normalWorld.y);
  deck.colorNode = vec3(1).mul(mix(float(1), mix(0.72, 1, smoothstep(0.004, 0.012, seam)).mul(mix(0.955, 1.03, checks)), flat)).mul(grain(1.7).mul(0.05).add(1)).mul(grain(9).mul(0.03).add(1));
  const crate = make(0.78), u = uv(), edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
  const boards = fract(u.y.mul(4)), gap = min(boards, float(1).sub(boards)), inside = smoothstep(0.125, 0.135, edge);
  const wood = mx_noise_float(vec3(u.x.mul(5), u.y.mul(46), positionGeometry.x.add(positionGeometry.y).mul(3))) as unknown as Node;
  crate.colorNode = vec3(1).mul(mix(1.12, mix(0.5, 0.94, smoothstep(0.02, 0.07, gap)), inside)).mul(mix(0.62, 1, smoothstep(0, 0.02, abs(edge.sub(0.13))))).mul(wood.mul(0.16).add(1));
  const tiles = make(0.35), w = positionWorld, side = abs(normalWorld), cell = mix(mix(w.xy, w.zy, step(side.z, side.x)), w.xz, step(0.7, side.y)).mul(2), c = fract(cell);
  tiles.colorNode = vec3(1).mul(mix(1.25, 1, smoothstep(0.02, 0.05, min(min(c.x, float(1).sub(c.x)), min(c.y, float(1).sub(c.y)))))).mul(sin(floor(cell).x.mul(12.99).add(floor(cell).y.mul(78.2))).mul(0.06).add(0.97));
  const paint = make(0.5);
  paint.colorNode = vec3(1).mul(grain(6).mul(0.035).add(1));
  return { deck, crate, tile: tiles, paint, metal: make(0.42, 0.65), rubber: make(0.55) };
}

interface Batch {
  finish: Finish;
  geometry: THREE.BufferGeometry;
  list: { body: PhysicsBodyId; color: number; offset: THREE.Matrix4 }[];
  mesh: THREE.InstancedMesh | null;
}

/** Draws bodies: one instanced mesh per shape and finish. */
export class Painter {
  readonly group = new THREE.Group();
  private readonly finishes = materials();
  private readonly batches = new Map<string, Batch>();
  private readonly known = new Map<PhysicsBodyId, { finish: Finish; color: number }>();
  private dirty = true;
  world!: PhysicsWorld;

  readonly body = (body: PhysicsBodyId, finish: Finish, color: number): void => {
    this.known.set(body, { finish, color });
    this.dirty = true;
  };

  /** Forget every body, for a new world. */
  clear(): void {
    this.known.clear();
    this.dirty = true;
  }

  /** What is drawn now, to put back with a snapshot. */
  save(): Map<PhysicsBodyId, { finish: Finish; color: number }> {
    return new Map(this.known);
  }

  restore(saved: Map<PhysicsBodyId, { finish: Finish; color: number }>): void {
    this.known.clear();
    for (const [body, look] of saved) this.known.set(body, look);
    this.dirty = true;
  }

  private sort(): void {
    for (const b of this.batches.values()) b.list.length = 0;
    for (const [body, look] of this.known) {
      if (!this.world.hasBody(body)) {
        this.known.delete(body);
        continue;
      }
      for (const shape of this.world.bodyShapes(body)) {
        const key = look.finish + JSON.stringify({ ...shape, offset: 0, rotation: 0 });
        let batch = this.batches.get(key);
        if (!batch) this.batches.set(key, (batch = { finish: look.finish, geometry: geometry(shape), list: [], mesh: null }));
        const offset = new THREE.Matrix4();
        if (shape.offset) offset.setPosition(...(shape.offset as [number, number, number]));
        batch.list.push({ body, color: look.color, offset });
      }
    }
    const tint = new THREE.Color();
    for (const b of this.batches.values()) {
      if (!b.mesh || b.mesh.instanceMatrix.count < b.list.length) {
        if (b.mesh) {
          this.group.remove(b.mesh);
          b.mesh.dispose();
        }
        // Thrown balls come later: they get their room now, so that nothing is built while playing.
        b.mesh = new THREE.InstancedMesh(b.geometry, this.finishes[b.finish], b.finish === 'rubber' ? Math.max(24, b.list.length) : Math.max(1, b.list.length));
        b.mesh.castShadow = b.finish !== 'deck' && b.finish !== 'tile';
        b.mesh.receiveShadow = true;
        b.mesh.frustumCulled = false;
        b.mesh.setColorAt(0, tint.set(0xffffff));
        this.group.add(b.mesh);
      }
      b.mesh.count = b.list.length;
      b.list.forEach((e, i) => b.mesh!.setColorAt(i, tint.set(e.color)));
      if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
    }
    this.dirty = false;
  }

  update(): void {
    if (this.dirty) this.sort();
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), m = new THREE.Matrix4();
    for (const { mesh, list } of this.batches.values()) {
      list.forEach((e, i) => {
        this.world.pose(e.body, p, q);
        mesh!.setMatrixAt(i, m.compose(p, q, one).multiply(e.offset));
      });
      mesh!.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Sky, sun, and what the metal reflects. */
export function light(scene: THREE.Scene, renderer: THREE.WebGPURenderer, shadow: number): THREE.DirectionalLight {
  const toward = positionGeometry.normalize(), sky = (glow: number): THREE.MeshBasicNodeMaterial => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }), d = toward.y;
    const near = max(0, toward.dot(vec3(SUN.x, SUN.y, SUN.z)));
    m.colorNode = mix(mix(vec3(0.93, 0.83, 0.72), vec3(0.62, 0.79, 0.9), smoothstep(-0.02, 0.22, d)), vec3(0.2, 0.44, 0.72), smoothstep(0.15, 0.95, d))
      .mul(mix(0.82, 1, smoothstep(-0.6, 0, d))).add(vec3(1, 0.86, 0.62).mul(near.pow(180).mul(glow).add(near.pow(8).mul(0.16))));
    return m;
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), sky(1.6));
  dome.name = 'sky';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), sky(12)));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(room, 0.03).texture;
  scene.environmentIntensity = 0.75;
  pmrem.dispose();
  const sun = new THREE.DirectionalLight(0xffe2b8, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 130 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.035;
  sun.position.copy(SUN).multiplyScalar(60).add(new THREE.Vector3(3, 0, 6));
  sun.target.position.set(3, 0, 6);
  scene.add(sun, sun.target);
  return sun;
}
const SUN = new THREE.Vector3(-0.5, 0.62, 0.45).normalize();

export interface Water {
  mesh: THREE.Mesh;
  time: { value: number };
  size: { value: number };
}
/** The pool's surface: the waves of `waterHeight`, seen. */
export function water(): Water {
  const time = uniform(0), size = uniform(waves.size), p = positionGeometry;
  const a = p.x.mul(0.7).add(time.mul(1.5)), b = p.z.mul(0.9).sub(p.x.mul(0.3)).add(time.mul(1.1));
  const m = new THREE.MeshPhysicalNodeMaterial({ transparent: true, roughness: 0.06, metalness: 0, depthWrite: false });
  m.positionNode = vec3(p.x, p.y.add(size.mul(sin(a).mul(0.6).add(sin(b).mul(0.4)))), p.z);
  // Small ripples are only light: nothing floats on them.
  const ripple = (kx: number, kz: number, speed: number): Node => cos(p.x.mul(kx).add(p.z.mul(kz)).add(time.mul(speed))) as unknown as Node;
  const dx = size.mul(cos(a).mul(0.42).sub(cos(b).mul(0.12))).add(ripple(3.1, 1.7, 2.1).mul(0.045)).add(ripple(-2.3, 5.1, 2.9).mul(0.035)).add(ripple(9, 4, 5).mul(0.02));
  const dz = size.mul(cos(b).mul(0.36)).add(ripple(1.7, 3.6, 2.4).mul(0.05)).add(ripple(5.3, -2.2, 3.1).mul(0.03)).add(ripple(-4, 9, 5.4).mul(0.02));
  m.normalNode = transformNormalToView(vec3(dx.negate(), 1, dz.negate()).normalize());
  const crest = smoothstep(0.55, 1, sin(a).mul(0.6).add(sin(b).mul(0.4))), rim = min(min(p.x.sub(POOL.x0), float(POOL.x1).sub(p.x)), min(p.z.sub(POOL.z0), float(POOL.z1).sub(p.z)));
  const foam = float(1).sub(smoothstep(0.02, 0.16, rim.add(ripple(3, 4, 1.4).mul(0.04)))).mul(0.55);
  m.colorNode = mix(mix(vec3(0.02, 0.26, 0.33), vec3(0.1, 0.52, 0.55), crest), vec3(0.95), foam);
  m.opacityNode = mix(0.7, 0.92, foam);
  const g = new THREE.PlaneGeometry(POOL.x1 - POOL.x0, POOL.z1 - POOL.z0, 56, 80).rotateX(-Math.PI / 2).translate((POOL.x0 + POOL.x1) / 2, POOL.level, (POOL.z0 + POOL.z1) / 2);
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return { mesh, time, size };
}

/** Words painted on the deck, all from one texture. */
export function signs(list: readonly { text: string; at: readonly [number, number]; size: number }[]): THREE.Mesh {
  const canvas = document.createElement('canvas'), row = 128;
  canvas.width = 1024;
  canvas.height = row * list.length;
  const c = canvas.getContext('2d')!, position: number[] = [], uvs: number[] = [], index: number[] = [];
  c.font = '800 92px system-ui, sans-serif';
  c.textBaseline = 'middle';
  c.fillStyle = '#fff';
  list.forEach(({ text, at, size }, i) => {
    c.fillText(text.toUpperCase(), 10, (i + 0.5) * row);
    const w = c.measureText(text.toUpperCase()).width + 20, wide = (size * w) / row, v0 = 1 - (i + 1) / list.length, v1 = 1 - i / list.length, n = position.length / 3;
    for (const [x, z, u, v] of [[0, 0, 0, v1], [wide, 0, w / 1024, v1], [0, size, 0, v0], [wide, size, w / 1024, v0]]) {
      position.push(at[0] + x, 0.012, at[1] + z);
      uvs.push(u, v);
    }
    index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ alphaMap: texture, map: null, color: COLOR.trim, transparent: true, opacity: 0.82, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** The walker: a small explorer in a suit, whose legs and arms follow the ground it covers. */
export class Explorer {
  readonly root = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly arms: THREE.Group[] = [];
  private readonly torso = new THREE.Group();
  private stride = 0;
  private swing = 0;
  private yaw = Math.PI;

  constructor() {
    const suit = new THREE.MeshStandardNodeMaterial({ color: 0xf4f1ea, roughness: 0.62 }), trim = new THREE.MeshStandardNodeMaterial({ color: COLOR.coral, roughness: 0.5 });
    const dark = new THREE.MeshStandardNodeMaterial({ color: COLOR.trim, roughness: 0.55 }), glass = new THREE.MeshPhysicalNodeMaterial({ color: 0x0b1a2b, roughness: 0.08, metalness: 0.4, clearcoat: 1 });
    const put = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    put(this.torso, new RoundedBoxGeometry(0.46, 0.56, 0.32, 4, 0.13), suit, 0, 0.3, 0);
    put(this.torso, new RoundedBoxGeometry(0.47, 0.09, 0.33, 3, 0.04), dark, 0, 0.09, 0);
    put(this.torso, new RoundedBoxGeometry(0.34, 0.44, 0.18, 3, 0.06), trim, 0, 0.34, -0.22);
    put(this.torso, new RoundedBoxGeometry(0.18, 0.1, 0.04, 2, 0.02), dark, 0, 0.36, 0.165);
    put(this.torso, new THREE.SphereGeometry(0.235, 32, 22), suit, 0, 0.76, 0);
    const visor = put(this.torso, new THREE.SphereGeometry(0.2, 32, 20), glass, 0, 0.77, 0.062);
    visor.scale.set(1, 0.78, 1);
    put(this.torso, new THREE.TorusGeometry(0.19, 0.04, 10, 28), trim, 0, 0.58, 0).rotation.x = Math.PI / 2;
    for (const s of [-1, 1]) {
      const leg = new THREE.Group(), arm = new THREE.Group();
      leg.position.set(s * 0.125, 0.8, 0);
      put(leg, new THREE.CapsuleGeometry(0.095, 0.42, 6, 16), suit, 0, -0.32, 0);
      put(leg, new RoundedBoxGeometry(0.2, 0.17, 0.32, 3, 0.06), dark, 0, -0.71, 0.05);
      arm.position.set(s * 0.29, 0.48, 0);
      put(arm, new THREE.CapsuleGeometry(0.075, 0.34, 6, 16), suit, 0, -0.22, 0).rotation.z = s * 0.1;
      put(arm, new THREE.SphereGeometry(0.09, 18, 12), dark, s * 0.02, -0.48, 0);
      this.legs.push(leg);
      this.arms.push(arm);
      this.root.add(leg);
      this.torso.add(arm);
    }
    this.torso.position.y = 0.82;
    this.root.add(this.torso);
    this.root.scale.setScalar(0.98);
  }

  update(feet: THREE.Vector3, x: number, z: number, grounded: boolean, dt: number): void {
    const speed = Math.hypot(x, z);
    if (speed > 0.2) {
      const want = Math.atan2(x, z), off = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      this.yaw += off * (1 - Math.exp(-12 * dt));
    }
    this.stride += speed * dt * 2.7;
    this.swing += ((grounded ? Math.min(1, speed / 3.4) : 0.35) - this.swing) * (1 - Math.exp(-10 * dt));
    const s = Math.sin(this.stride) * this.swing * 0.72;
    this.root.position.copy(feet);
    this.root.rotation.y = this.yaw;
    this.legs[0].rotation.x = s;
    this.legs[1].rotation.x = grounded ? -s : 0.5;
    this.arms[0].rotation.x = -s * 0.85 - (grounded ? 0 : 1.6);
    this.arms[1].rotation.x = s * 0.85 - (grounded ? 0 : 1.6);
    this.torso.position.y = 0.82 + Math.abs(Math.cos(this.stride)) * this.swing * 0.035;
    this.torso.rotation.x = this.swing * 0.09;
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}

/** A glow that reaches the edges of a box: the gate, lit while someone is in it, and the curtain. */
export function glow(size: [number, number, number], color = new THREE.Color(0.1, 0.45, 0.6)): { mesh: THREE.Mesh; lit: { value: number } } {
  const lit = uniform(0), u = uv(), m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
  m.colorNode = mix(vec3(color.r, color.g, color.b), vec3(1, 0.62, 0.12), lit);
  m.opacityNode = mix(0.1, 0.3, lit).add(float(1).sub(smoothstep(0, 0.05, edge)).mul(0.35)).add(step(0.94, fract(u.y.mul(14))).mul(0.12));
  return { mesh: new THREE.Mesh(new THREE.BoxGeometry(...size), m), lit };
}
