/** The room: boards, a wall with pegs, a table, and the things on them. */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { float, floor, fract, min, mix, mx_noise_float, positionLocal, positionWorld, smoothstep, vec3 } from 'three/tsl';
import type { HoldFit } from 'fresnel-engine/characters';

export const TABLE = { x: 0, z: 0.36, wide: 1.5, deep: 0.62, high: 0.84 };
export const WALL = -2.7;
export type ThingName = 'mug' | 'lantern' | 'box' | 'crate';
export type WornName = 'hat' | 'cap' | 'glasses' | 'pack';
/** Something to hold, and where it stands at first. `lift`: how high its handle is above its foot. */
export interface Thing { readonly name: ThingName; readonly object: THREE.Object3D; readonly home: THREE.Vector3; readonly lift: number }
export interface Worn { readonly object: THREE.Object3D; readonly peg: THREE.Vector3; readonly turn: number }

type Node = ReturnType<typeof float>;
/** Sawn wood along one axis. */
function wood(color: number, along: 'x' | 'z', board = 0): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62 }), p = board ? positionWorld : positionLocal, run = along === 'x' ? p.x : p.z, across = along === 'x' ? p.z : p.x, c = new THREE.Color(color);
  const plank = board ? floor(across.div(board)) : float(0), grain = mx_noise_float(vec3(run.mul(1.6).add(plank.mul(7.3)), across.mul(38), p.y.mul(38))) as unknown as Node;
  let shade: Node = grain.mul(0.16).add(1) as unknown as Node;
  if (board) {
    const at = fract(across.div(board)), seam = min(at, float(1).sub(at)).mul(board);
    shade = shade.mul(mix(0.45, 1, smoothstep(0.0008, 0.004, seam))).mul(fract(plank.mul(0.618)).mul(0.22).add(0.88)) as unknown as Node;
  }
  m.colorNode = vec3(c.r, c.g, c.b).mul(shade);
  return m;
}

function box(x: number, y: number, z: number, material: THREE.Material, at: [number, number, number], round = 0.008): THREE.Mesh {
  const mesh = new THREE.Mesh(new RoundedBoxGeometry(x, y, z, 2, Math.min(round, x / 3, y / 3, z / 3)), material);
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function crate(): THREE.Object3D {
  const g = new THREE.Group(), slat = wood(0xb98a55, 'x'), post = wood(0x9a7145, 'x'), w = 0.42, h = 0.24, d = 0.3;
  for (const y of [-0.08, 0, 0.08]) {
    for (const z of [-1, 1]) g.add(box(w, 0.068, 0.012, slat, [0, y, z * (d / 2 - 0.006)], 0.003));
    for (const x of [-1, 1]) g.add(box(0.012, 0.068, d - 0.026, slat, [x * (w / 2 - 0.006), y, 0], 0.003));
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(box(0.024, h, 0.024, post, [x * (w / 2 - 0.025), 0, z * (d / 2 - 0.025)], 0.003));
  g.add(box(w - 0.03, 0.01, d - 0.03, post, [0, -h / 2 + 0.008, 0], 0.003));
  // Something in it.
  const fruit = new THREE.MeshStandardMaterial({ color: 0xc9542b, roughness: 0.45 }), ball = new THREE.SphereGeometry(0.041, 20, 14);
  for (let i = 0; i < 15; i++) {
    const o = new THREE.Mesh(ball, fruit);
    o.position.set(((i % 5) - 2) * 0.073, 0.052 + ((i * 7) % 3) * 0.008, (Math.floor(i / 5) - 1) * 0.08);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  }
  // Flat hands against its two sides.
  g.userData.fit = { both: { L: [w / 2 + 0.022, -0.02, 0], R: [-w / 2 - 0.022, -0.02, 0] } } satisfies HoldFit;
  return g;
}

export class Room {
  readonly group = new THREE.Group();
  readonly things = new Map<ThingName, Thing>();
  readonly worn = new Map<WornName, Worn>();
  private readonly falling = new Map<Thing, { speed: THREE.Vector3; rest: number }>();

  async load(assets: string): Promise<void> {
    const loader = new GLTFLoader(), names = ['coffee-mug', 'lantern', 'tool-box', 'hard-hat', 'knit-cap', 'glasses', 'backpack'];
    const [mug, lantern, tools, hat, cap, glasses, pack] = await Promise.all(names.map(async (n) => {
      const o = (await loader.loadAsync(`${assets}/things/${n}.glb`)).scene.children[0];
      o.traverse((c) => { c.castShadow = c.receiveShadow = true; });
      return o;
    }));
    Object.assign(mug.userData.fit, { level: true, second: [0, 0, 0.1] } satisfies HoldFit);
    const top = TABLE.high, near = TABLE.z - TABLE.deep / 2 + 0.13;
    this.thing('mug', mug, -0.3, near, top);
    this.thing('lantern', lantern, 0.34, near + 0.02, top);
    this.thing('box', tools, -1.2, 0.05, 0);
    this.thing('crate', crate(), 1.25, 0.05, 0);
    const peg = (name: WornName, object: THREE.Object3D, x: number, y: number, out: number, turn = 0): void => {
      this.worn.set(name, { object, peg: new THREE.Vector3(x, y, WALL + out), turn });
      this.hangUp(name);
    };
    peg('pack', pack, -0.95, 1.42, 0.07, Math.PI);
    peg('hat', hat, -0.35, 1.56, 0.17);
    peg('cap', cap, 0.25, 1.56, 0.15);
    peg('glasses', glasses, 0.8, 1.56, 0.12);
  }

  private thing(name: ThingName, object: THREE.Object3D, x: number, z: number, floorAt: number): void {
    const lift = -new THREE.Box3().setFromObject(object).min.y;
    object.position.set(x, floorAt + lift, z);
    this.group.add(object);
    this.things.set(name, { name, object, home: object.position.clone(), lift });
  }

  hangUp(name: WornName): void {
    const { object, peg, turn } = this.worn.get(name)!;
    object.position.copy(peg);
    object.rotation.set(0, turn, 0);
    object.scale.setScalar(1);
    this.group.add(object);
  }

  /** Somebody let go of it. */
  falls(object: THREE.Object3D, speed: THREE.Vector3): void {
    const thing = [...this.things.values()].find((t) => t.object === object)!;
    this.falling.set(thing, { speed: speed.clone(), rest: 0 });
  }

  /** Nothing falls any more. */
  settle(): void {
    this.falling.clear();
  }

  build(): void {
    const boards = new THREE.Mesh(new THREE.PlaneGeometry(14, 12).rotateX(-Math.PI / 2), wood(0xa47a50, 'x', 0.16));
    boards.receiveShadow = true;
    const plaster = new THREE.MeshStandardNodeMaterial({ roughness: 0.95 }), p = positionWorld;
    plaster.colorNode = vec3(0.56, 0.6, 0.56).mul((mx_noise_float(p.mul(1.3)) as unknown as Node).mul(0.05).add((mx_noise_float(p.mul(31)) as unknown as Node).mul(0.025)).add(1));
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 4.6), plaster);
    wall.position.set(0, 2.3, WALL - 0.02);
    wall.receiveShadow = true;
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e2d3, roughness: 0.6 }), oak = wood(0x8b5f38, 'x'), brass = new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.35, metalness: 0.9 });
    this.group.add(boards, wall, box(14, 0.13, 0.024, white, [0, 0.065, WALL], 0.006), box(2.5, 0.1, 0.026, oak, [-0.07, 1.64, WALL], 0.006));
    for (const { peg } of this.worn.values()) {
      const pin = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.07, 4, 12).rotateX(Math.PI / 2 - 0.25), brass);
      pin.position.set(peg.x, 1.655, WALL + 0.045);
      pin.castShadow = true;
      this.group.add(pin);
    }
    const t = TABLE;
    this.group.add(box(t.wide, 0.036, t.deep, oak, [t.x, t.high - 0.018, t.z]), box(t.wide - 0.14, 0.085, 0.022, oak, [t.x, t.high - 0.078, t.z - t.deep / 2 + 0.05]), box(t.wide - 0.14, 0.085, 0.022, oak, [t.x, t.high - 0.078, t.z + t.deep / 2 - 0.05]));
    for (const x of [-1, 1]) for (const z of [-1, 1]) this.group.add(box(0.055, t.high - 0.036, 0.055, oak, [t.x + x * (t.wide / 2 - 0.06), (t.high - 0.036) / 2, t.z + z * (t.deep / 2 - 0.055)]));
  }

  update(dt: number): void {
    const up = new THREE.Quaternion();
    for (const [thing, f] of this.falling) {
      const { object } = thing, at = object.position;
      if (object.parent !== this.group) { this.falling.delete(thing); continue; }
      f.speed.y -= 9.81 * dt;
      at.addScaledVector(f.speed, dt);
      // The room keeps it: on the table's near side, off the walls.
      at.x = THREE.MathUtils.clamp(at.x, -2.2, 2.2);
      at.z = THREE.MathUtils.clamp(at.z, WALL + 0.9, -0.3);
      up.setFromEuler(new THREE.Euler(0, new THREE.Euler().setFromQuaternion(object.quaternion, 'YXZ').y, 0));
      object.quaternion.slerp(up, Math.min(1, dt * 9));
      if (at.y > thing.lift) continue;
      at.y = thing.lift;
      if (f.speed.y < -0.6) f.speed.set(f.speed.x * 0.5, -f.speed.y * 0.22, f.speed.z * 0.5);
      else f.speed.set(f.speed.x * (1 - Math.min(1, dt * 9)), 0, f.speed.z * (1 - Math.min(1, dt * 9)));
      if ((f.rest += dt) > 0.8) this.falling.delete(thing);
    }
  }
}

/** Evening light through a window on the left, and what the room gives back. */
export function light(scene: THREE.Scene, renderer: THREE.WebGPURenderer, shadow: number): void {
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  scene.background = new THREE.Color(0x6f7771);
  const sun = new THREE.DirectionalLight(0xffe3bd, 3.1);
  sun.position.set(-3.6, 5.2, 4.6);
  sun.target.position.set(0, 0.7, -0.8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  Object.assign(sun.shadow.camera, { left: -3.6, right: 3.6, top: 3, bottom: -3, near: 1, far: 13 });
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.012;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xdfe8f2, 0x8d7558, 0.7));
}
