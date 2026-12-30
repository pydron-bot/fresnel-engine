/** The crossing without a picture: two cars that come apart, and all that stands in their way. Everything that goes back in time is in here. */
import { Quaternion, Vector3 } from 'three/webgpu';
import { createPhysicsWorld, Rewind, type PhysicsBodyId, type PhysicsJointId, type PhysicsShape, type PhysicsWorld } from 'fresnel-engine/experimental';

export type PieceName = 'body' | 'nose' | 'tail' | 'hood' | 'trunk' | 'wheel0' | 'wheel1' | 'wheel2' | 'wheel3';
/** The boxes a car's pieces take up, in its own meters: x to its left, z ahead. The model is cut by them, too. */
export const BOXES: Readonly<Record<Exclude<PieceName, 'body' | `wheel${number}`>, readonly [min: readonly [number, number, number], max: readonly [number, number, number]]>> = {
  nose: [[-0.95, 0.2, 1.8], [0.95, 0.78, 2.5]], tail: [[-0.95, 0.2, -2.5], [0.95, 0.78, -1.68]],
  hood: [[-0.88, 0.58, 0.55], [0.88, 0.98, 2.42]], trunk: [[-0.88, 0.6, -2.42], [0.88, 1.02, -1.55]],
};
export interface Car { readonly body: PhysicsBodyId; readonly pieces: Map<PieceName, PhysicsBodyId>; readonly joints: Map<PieceName, PhysicsJointId>; readonly wheels: { readonly x: number; readonly z: number; readonly r: number }[] }
export interface Thing { readonly id: PhysicsBodyId; readonly kind: 'crate' | 'melon' | 'barrel' | 'brick' | 'cone' | 'bin'; readonly tone: number }
/** A blow: where, which way, how hard; and on which car, in that car's own meters. */
export interface Blow { x: number; y: number; z: number; nx: number; ny: number; nz: number; power: number; car: number; at: [number, number, number]; into: [number, number, number]; seed: number }

export const SIZES = { crate: [0.62, 0.42, 0.44], brick: [0.46, 0.2, 0.22] } as const;
export const wheel = (r: number, w: number, n = 14): number[] => Array.from({ length: n * 2 }, (_, i) => { const a = ((i >> 1) / n) * Math.PI * 2; return [i % 2 ? w / 2 : -w / 2, Math.cos(a) * r, Math.sin(a) * r]; }).flat();
const cylinder = (r: number, h: number, r2 = r, n = 12): number[] => Array.from({ length: n * 2 }, (_, i) => { const a = ((i >> 1) / n) * Math.PI * 2, q = i % 2 ? r2 : r; return [Math.cos(a) * q, i % 2 ? h / 2 : -h / 2, Math.sin(a) * q]; }).flat();
export const HULLS = { barrel: cylinder(0.3, 0.88), cone: cylinder(0.2, 0.62, 0.05), bin: cylinder(0.34, 1.0, 0.38) } as const;

const Y = new Vector3(0, 1, 0);
/** How fast they come, m/s. */
const PACE = [21, 17] as const;
/** N·m at each wheel to keep that up, until something is hit. */
const DRIVE = 700;

export class Crash {
  readonly world: PhysicsWorld = createPhysicsWorld();
  readonly cars: Car[] = [];
  readonly things: Thing[] = [];
  readonly time: Rewind<Blow>;
  /** Is the first car's driver on the brake? Goes back in time too. */
  braking = false;
  private readonly owner = new Map<PhysicsBodyId, { car: number; piece: PieceName }>();
  private blows = 0;
  private readonly gone = [false, false];

  constructor(small: boolean) {
    const { world } = this;
    world.addBody({ kind: 'static', shape: { kind: 'box', size: [160, 1, 160] }, position: [0, -0.5, 0], friction: 0.85 });
    // The pavements' corners and the houses behind them.
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      world.addBody({ kind: 'static', shape: { kind: 'box', size: [40, 0.14, 40] }, position: [x * 26, 0.07, z * 26], friction: 0.8 });
      world.addBody({ kind: 'static', shape: { kind: 'box', size: [30, 12, 30] }, position: [x * 26.5, 6, z * 26.5] });
    }
    this.car(0, -PACE[0] * 1.6, -1.6, Math.PI / 2, PACE[0]);
    this.car(1, 1.7, -PACE[1] * 1.6 - 1.2, 0, PACE[1]);
    let n = 0;
    const thing = (kind: Thing['kind'], shape: PhysicsShape, x: number, y: number, z: number, mass: number, turn = 0): void => { this.things.push({ kind, tone: (n++ * 0.618) % 1, id: world.addBody({ shape, position: [x, y, z], rotation: new Quaternion().setFromAxisAngle(Y, turn), mass, friction: kind === 'melon' ? 0.5 : 0.65, hitImpulse: 160 }) }); };
    // A stall's crates and melons on the far corner, barrels, a wall being built, cones round it.
    const box: PhysicsShape = { kind: 'box', size: SIZES.crate }, brick: PhysicsShape = { kind: 'box', size: SIZES.brick }, kerb = 0.141;
    for (let i = 0; i < (small ? 18 : 30); i++) thing('crate', box, 7.2 + (i % 3) * 0.68, kerb + 0.211 + Math.floor(i / 6) * 0.425, 7 + (Math.floor(i / 3) % 2) * 0.5, 9);
    for (let i = 0; i < (small ? 10 : 22); i++) thing('melon', { kind: 'sphere', radius: 0.15 }, 9.4 + (i % 4) * 0.31, kerb + 0.15 + Math.floor(i / 8) * 0.27, 6.9 + (Math.floor(i / 4) % 2) * 0.31, 4);
    for (let i = 0; i < 6; i++) thing('barrel', { kind: 'convex', points: HULLS.barrel }, 10.2 + (i % 3) * 0.64, kerb + 0.441 + Math.floor(i / 3) * 0.882, -6.9, 32);
    for (let i = 0; i < (small ? 30 : 60); i++) { const row = Math.floor(i / 10); thing('brick', brick, 7 + (i % 10) * 0.465 + (row % 2) * 0.22, kerb + 0.1 + row * 0.201, 9.2, 14); }
    for (let i = 0; i < 5; i++) thing('cone', { kind: 'convex', points: HULLS.cone }, 6.7 + i * 1.2, kerb + 0.311, 8.4, 2.5);
    thing('bin', { kind: 'convex', points: HULLS.bin }, 6.8, kerb + 0.501, -7.4, 22);
    this.time = new Rewind<Blow>(world, { seconds: 60, budget: 60e6, parts: [{ save: () => [this.braking ? 1 : 0, this.blows, ...this.gone.map(Number)], load: ([b, n, ...gone]) => { this.braking = b === 1; this.blows = n; gone.forEach((g, i) => { this.gone[i] = g === 1; }); } }] });
    world.on('hit', (e) => this.hit(e.a, e.b, e.impulse, e.point, e.normal));
    // Whoever gets through goes on to the end of the street and stops there.
    const p = new Vector3();
    world.on('before', () => this.cars.forEach((c, i) => { const far = world.position(c.body, p).length(), was = this.gone[i]; if (far > 44 && !was) { this.gone[i] = true; for (const [name, j] of c.joints) if (name.startsWith('wheel') && world.hasJoint(j)) world.setMotor(j, { speed: 0, force: 900 }); } else if (far < 40) this.gone[i] = false; }));
  }

  private car(index: number, x: number, z: number, heading: number, pace: number): void {
    const { world } = this, turn = new Quaternion().setFromAxisAngle(Y, heading), velocity = new Vector3(0, 0, pace).applyQuaternion(turn), at = (a: number, b: number, c: number): Vector3 => new Vector3(a, b, c).applyQuaternion(turn).add(new Vector3(x, 0.01, z));
    const pieces = new Map<PieceName, PhysicsBodyId>(), joints = new Map<PieceName, PhysicsJointId>(), add = (name: PieceName, id: PhysicsBodyId): PhysicsBodyId => { pieces.set(name, id); this.owner.set(id, { car: index, piece: name }); return id; };
    // Its middle lies low, as an engine and an axle do.
    const low = 0.52, body = add('body', world.addBody({
      shape: [{ kind: 'box', size: [1.72, 0.36, 3.5], offset: [0, 0.42 - low, 0.06] }, { kind: 'box', size: [1.3, 0.66, 1.9], offset: [0, 1.05 - low, -0.35] }],
      position: at(0, low, 0), rotation: turn, velocity, mass: 1180, friction: 0.4, hitImpulse: 900, continuous: true,
    }));
    for (const [name, [min, max]] of Object.entries(BOXES) as [keyof typeof BOXES, (typeof BOXES)['nose']][]) {
      const flat = name === 'hood' || name === 'trunk', size: [number, number, number] = [max[0] - min[0] - 0.12, flat ? 0.08 : max[1] - min[1] - 0.14, max[2] - min[2] - 0.12], c = at(0, flat ? 0.82 : (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
      const id = add(name, world.addBody({ shape: { kind: 'box', size }, position: c, rotation: turn, velocity, mass: flat ? 22 : 34, friction: 0.45, hitImpulse: 500 }));
      joints.set(name, world.addJoint({ kind: 'fixed', a: body, b: id, anchor: c }));
    }
    const wheels = [[0.78, 1.46], [-0.78, 1.46], [0.78, -1.32], [-0.78, -1.32]].map(([wx, wz]) => ({ x: wx, z: wz, r: 0.335 }));
    wheels.forEach((w, i) => {
      const c = at(w.x, w.r, w.z), axle = new Vector3(1, 0, 0).applyQuaternion(turn), name = `wheel${i}` as PieceName;
      const id = add(name, world.addBody({ shape: { kind: 'convex', points: wheel(w.r, 0.2) }, position: c, rotation: turn, velocity, spin: axle.clone().multiplyScalar(pace / w.r), mass: 21, friction: 1.0, hitImpulse: 700, angularDamping: 0.05 }));
      joints.set(name, world.addJoint({ kind: 'hinge', a: body, b: id, anchor: c, axis: axle, motor: { speed: pace / w.r, force: DRIVE } }));
    });
    this.cars.push({ body, pieces, joints, wheels });
  }

  /** Foot off: the wheels only roll. */
  private coast(index: number): void {
    const { world } = this;
    if (this.braking && index === 0) return;
    for (const [name, j] of this.cars[index].joints) if (name.startsWith('wheel') && world.hasJoint(j)) world.setMotor(j, { speed: 0, force: 60 });
  }

  private hit(a: PhysicsBodyId, b: PhysicsBodyId, impulse: number, p: Vector3, n: Vector3): void {
    const { world } = this;
    let told = false;
    for (const [id, sign] of [[a, -1], [b, 1]] as const) {
      const own = this.owner.get(id);
      if (!own) continue;
      const car = this.cars[own.car], other = this.owner.get(id === a ? b : a), joint = car.joints.get(own.piece), wheels = own.piece.startsWith('wheel');
      // Nobody keeps their foot down after a blow. (A wheel's own bumps on the road are none.)
      if (impulse > 1500 && (other || !wheels)) this.coast(own.car);
      if (joint !== undefined && impulse > (wheels ? (other ? 2300 : 6000) : 1300) && world.hasJoint(joint)) world.removeJoint(joint);
      const at = this.inside(car.body, p);
      // A blow on the body shakes off what sits near.
      if (other && impulse > 2600) for (const [name, j] of car.joints) {
        if (!world.hasJoint(j) || name.startsWith('wheel')) continue;
        const [min, max] = BOXES[name as keyof typeof BOXES];
        if (Math.abs(at.z - (min[2] + max[2]) / 2) < 1.3) world.removeJoint(j);
      }
      if (impulse < 900 || (wheels && !other) || told) continue;
      told = true;
      const into = n.clone().multiplyScalar(sign).applyQuaternion(world.rotation(car.body, new Quaternion()).invert());
      this.time.mark({ x: p.x, y: p.y, z: p.z, nx: n.x * sign, ny: n.y * sign, nz: n.z * sign, power: Math.min(1, impulse / 4500), car: own.car, at: [at.x, at.y, at.z], into: [into.x, into.y, into.z], seed: this.blows++ });
    }
  }
  private inside(body: PhysicsBodyId, p: Vector3): Vector3 {
    const { world } = this;
    // The model's own zero is on the ground under the middle, 0.52 m below the body's.
    return p.clone().sub(world.position(body, new Vector3())).applyQuaternion(world.rotation(body, new Quaternion()).invert()).add(new Vector3(0, 0.52, 0));
  }

  /** The first car brakes, or doesn't: only while time runs. */
  brake(on: boolean): void {
    if (this.time.held || on === this.braking) return;
    this.braking = on;
    const { world } = this, car = this.cars[0];
    for (let i = 0; i < 4; i++) { const j = car.joints.get(`wheel${i}` as PieceName)!; if (world.hasJoint(j)) world.setMotor(j, on ? { speed: 0, force: 1500 } : { speed: 0, force: 60 }); }
  }
  /** A shove at a place on the ground: all around is thrown up and away. */
  push(at: Vector3, strength = 1): void {
    if (this.time.held) return;
    const { world } = this, p = new Vector3();
    for (const o of world.overlap({ kind: 'sphere', radius: 3.4 }, at)) {
      if (world.bodyKind(o.body) !== 'dynamic') continue;
      const away = world.position(o.body, p).sub(at).setY(0), near = 1 - Math.min(1, away.length() / 3.6);
      away.normalize().multiplyScalar(5 * near).setY(3 + 5 * near);
      world.applyImpulse(o.body, away.multiplyScalar(strength * Math.min(world.mass(o.body), 420)));
    }
    this.time.mark({ x: at.x, y: at.y + 0.1, z: at.z, nx: 0, ny: 1, nz: 0, power: 0.7, car: -1, at: [0, 0, 0], into: [0, 0, 0], seed: this.blows++ });
  }
}
