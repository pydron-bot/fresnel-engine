/** The playground's bodies, joints and characters: only the common physics interface, so any solver can run it. */
import { Quaternion, Vector3 } from 'three/webgpu';
import type { PhysicsBodyId, PhysicsBodySpec, PhysicsJointId, PhysicsCharacter, PhysicsShape, PhysicsWorld } from 'fresnel-engine/experimental';

type V3 = [number, number, number];
export type Finish = 'deck' | 'paint' | 'crate' | 'metal' | 'rubber' | 'tile';
/** Who draws what the yard builds. */
export type Paint = (body: PhysicsBodyId, finish: Finish, color: number) => void;

export const COLOR = { deck: 0xb9bfc2, trim: 0x27364d, coral: 0xf2603f, teal: 0x12a594, yellow: 0xf6b73c, wood: 0xc08a52, steel: 0x8e9aa6, cream: 0xf1e7d3, tile: 0x7fc6cf, plum: 0x7a4fb5 } as const;
export const POOL = { x0: 14, x1: 28, z0: -12, z1: 8, level: -0.35, floor: -2.6 } as const;

export const STATIONS = [
  { id: 'stacks', label: 'Stacks', feet: [-10, 0, 1.5], yaw: 0.35 },
  { id: 'joints', label: 'Joints', feet: [-15.6, 0, 11.6], yaw: -0.75 },
  { id: 'walk', label: 'Slopes', feet: [3.5, 0, 12], yaw: -0.3 },
  { id: 'water', label: 'Water', feet: [12.6, 0, 3], yaw: -1.25 },
  { id: 'sensor', label: 'Sensor', feet: [-1, 0, 1.2], yaw: 0.1 },
  { id: 'cast', label: 'Casts', feet: [2.6, 0, -4.6], yaw: -0.5 },
  { id: 'ground', label: 'Ground', feet: [-2.6, 0, 26.4], yaw: 0.35 },
] as const;

/** The pool's surface: what the bodies float on, and what the shader draws (main.ts has the same two waves). */
export const waves = { size: 0.16 };
export function waterHeight(x: number, z: number, t: number): number {
  if (x < POOL.x0 || x > POOL.x1 || z < POOL.z0 || z > POOL.z1) return -Infinity;
  return POOL.level + waves.size * (0.6 * Math.sin(x * 0.7 + t * 1.5) + 0.4 * Math.sin(z * 0.9 - x * 0.3 + t * 1.1));
}

export interface Yard {
  readonly world: PhysicsWorld;
  readonly walker: PhysicsCharacter;
  readonly gate: PhysicsBodyId;
  readonly scanner: V3;
  readonly crane: V3;
  /** Where the wall stands that people walk through and things don't. */
  readonly curtain: V3;
  /** The wrecking ball's last link lets go. False if it already has. */
  release(): boolean;
  throwBall(from: Vector3, velocity: Vector3): PhysicsBodyId;
  /** Push everything loose around a point away from it. */
  blast(at: Vector3): void;
  /** The bodies thrown so far, to put back with a snapshot. */
  thrown: PhysicsBodyId[];
}

const turn = (axis: V3, degrees: number): [number, number, number, number] => new Quaternion().setFromAxisAngle(new Vector3(...axis), (degrees * Math.PI) / 180).toArray() as [number, number, number, number];
const box = (size: V3): PhysicsShape => ({ kind: 'box', size });
/** Twelve-sided drum. */
function drum(radius: number, height: number): PhysicsShape {
  const points: number[] = [];
  for (let i = 0; i < 12; i++) for (const y of [-height / 2, height / 2]) points.push(Math.cos((i * Math.PI) / 6) * radius, y, Math.sin((i * Math.PI) / 6) * radius);
  return { kind: 'convex', points };
}

/** Low hills that end flat at the edge. */
function hills(columns: number, rows: number, size: [number, number]): PhysicsShape {
  const heights = Array.from({ length: columns * rows }, (_, i) => {
    const u = (i % columns) / (columns - 1), v = Math.floor(i / columns) / (rows - 1), rim = Math.min(1, 6 * Math.min(u, 1 - u, v, 1 - v));
    return 0.02 + rim * rim * (3 - 2 * rim) * (0.75 + 0.55 * Math.sin(u * 11) * Math.cos(v * 7) + 0.35 * Math.sin(v * 13 + u * 5));
  });
  return { kind: 'heightfield', columns, rows, heights, size };
}

/** A bowl as triangles: a slope up to its rim outside, a hollow inside. */
function bowl(radius: number, height: number): PhysicsShape {
  const profile: [number, number][] = [[radius + 1.9, 0], [radius + 0.15, height], [radius, height]], around = 40;
  for (let i = 1; i <= 8; i++) profile.push([radius * Math.cos((i * Math.PI) / 16), 0.12 + (height - 0.12) * (1 - Math.sin((i * Math.PI) / 16))]);
  const vertices: number[] = [], indices: number[] = [];
  for (const [r, y] of profile) for (let k = 0; k < around; k++) vertices.push(Math.cos((k * 2 * Math.PI) / around) * r, y, Math.sin((k * 2 * Math.PI) / around) * r);
  for (let i = 0; i + 1 < profile.length; i++)
    for (let k = 0; k < around; k++) {
      const a = i * around + k, b = i * around + ((k + 1) % around), c = a + around, d = b + around;
      indices.push(a, c, b);
      if (i + 2 < profile.length) indices.push(b, c, d);
    }
  return { kind: 'mesh', vertices, indices };
}

export const BALL = 0.28;
/** Layers of the walker and of the dummy's parts; all else is in layer 0. */
const PEOPLE = 1, DUMMY = 2;
const MOST_THROWN = 24;
export const BLAST = 5;

export function buildYard(world: PhysicsWorld, paint: Paint): Yard {
  world.setWater({ heightAt: waterHeight, drag: 1.4 });
  const add = (finish: Finish, color: number, spec: PhysicsBodySpec): PhysicsBodyId => {
    const id = world.addBody(spec);
    paint(id, finish, color);
    return id;
  };
  const fixed = (finish: Finish, color: number, size: V3, position: V3, rotation?: [number, number, number, number]): PhysicsBodyId =>
    add(finish, color, { kind: 'static', shape: box(size), position, ...(rotation && { rotation }), friction: 0.7 });
  /** A straight ramp whose upper edge starts at `foot` and climbs along x (or z) for `length`. */
  const ramp = (color: number, foot: V3, along: 'x' | 'z', length: number, width: number, degrees: number, thick = 0.25): void => {
    const a = (degrees * Math.PI) / 180, s = Math.sign(length), l = Math.abs(length), mid = l / 2, up = Math.sin(a) * mid - (Math.cos(a) * thick) / 2, on = s * (Math.cos(a) * mid + (Math.sin(a) * thick) / 2);
    if (along === 'x') fixed('paint', color, [l, thick, width], [foot[0] + on, foot[1] + up, foot[2]], turn([0, 0, 1], degrees * s));
    else fixed('paint', color, [width, thick, l], [foot[0], foot[1] + up, foot[2] + on], turn([1, 0, 0], -degrees * s));
  };

  // ---- The deck, and a pool beside it.
  fixed('deck', COLOR.deck, [34, 3, 45], [-3, -1.5, 6.5]);
  const { x0, x1, z0, z1, floor } = POOL, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  fixed('tile', COLOR.tile, [x1 - x0, 0.4, z1 - z0], [cx, floor - 0.2, cz]);
  fixed('tile', COLOR.tile, [x1 - x0 + 0.6, 2.95, 0.6], [cx + 0.3, -1.425, z0 - 0.3]);
  fixed('tile', COLOR.tile, [x1 - x0 + 0.6, 2.95, 0.6], [cx + 0.3, -1.425, z1 + 0.3]);
  fixed('tile', COLOR.tile, [0.6, 2.95, z1 - z0], [x1 + 0.3, -1.425, cz]);
  ramp(COLOR.cream, [x0 + 6.4, floor, z1 - 1.25], 'x', -7, 2.5, 22);
  for (const [size, at] of [[[34, 0.3, 0.35], [-3, 0.15, -15.8]], [[34, 0.3, 0.35], [-3, 0.15, 28.8]], [[0.35, 0.3, 44.3], [-19.8, 0.15, 6.5]], [[0.35, 0.3, 20], [13.8, 0.15, 18.6]]] as [V3, V3][]) fixed('paint', COLOR.trim, size, at);

  // ---- Stacks: a pyramid of crates, two towers, and a wrecking ball held back on its chain.
  const crate = (x: number, y: number, z: number, s = 0.8, color: number = COLOR.wood): PhysicsBodyId => add('crate', color, { shape: box([s, s, s]), position: [x, y, z], density: 190, friction: 0.7 });
  for (let y = 0; y < 7; y++) for (let i = 0; i < 7 - y; i++) crate(-10 + (i - (6 - y) / 2) * 0.84, 0.4 + y * 0.8, -7.2);
  for (const [x, z] of [[-16.6, -9.6], [-17.8, -6.4]]) for (let y = 0; y < 6; y++) crate(x, 0.5 + y, z, 1, y % 2 ? COLOR.teal : COLOR.wood);
  const pivot: V3 = [-10, 7.4, -4.4], length = 5.6, back = 1.15;
  for (const x of [-14.2, -5.8]) fixed('metal', COLOR.trim, [0.3, 7.8, 0.3], [x, 3.9, pivot[2]]);
  let link = fixed('metal', COLOR.trim, [8.7, 0.3, 0.3], [-10, 7.55, pivot[2]]);
  const links = 7, along = new Vector3(0, -Math.cos(back), Math.sin(back)), rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along), piece = length / links;
  const on = (d: number): V3 => [pivot[0], pivot[1] + along.y * d, pivot[2] + along.z * d];
  for (let i = 0; i < links; i++) {
    const next = add('metal', COLOR.steel, { shape: { kind: 'capsule', radius: 0.07, height: piece }, position: on((i + 0.5) * piece), rotation, mass: 12, angularDamping: 0.4 });
    world.addJoint({ kind: 'ball', a: link, b: next, anchor: on(i * piece) });
    link = next;
  }
  const wrecker = add('metal', COLOR.trim, { shape: { kind: 'sphere', radius: 0.65 }, position: on(length + 0.5), mass: 700, continuous: true });
  world.addJoint({ kind: 'ball', a: link, b: wrecker, anchor: on(length) });
  const hook = fixed('paint', COLOR.coral, [0.5, on(length + 0.5)[1], 0.5], [pivot[0], on(length + 0.5)[1] / 2, on(length + 1.5)[2]]);
  const held: PhysicsJointId = world.addJoint({ kind: 'fixed', a: hook, b: wrecker, anchor: on(length + 1.1) });

  // ---- Joints: a plank bridge with steps, a sweeper on a motor, a lift on rails, a plate on springs.
  const top = 1.5, z = 8.5;
  for (let i = 0; i < 6; i++) fixed('paint', i % 2 ? COLOR.cream : COLOR.yellow, [0.4, 0.25 * (i + 1), 2], [-17.8 + i * 0.4, 0.125 * (i + 1), z]);
  const west = fixed('paint', COLOR.trim, [1.2, top, 2.2], [-14.9, top / 2, z]), east = fixed('paint', COLOR.trim, [1.2, top, 2.2], [-4.7, top / 2, z]);
  ramp(COLOR.yellow, [-4.1 + top / Math.tan((25 * Math.PI) / 180), 0, z], 'x', -top / Math.sin((25 * Math.PI) / 180), 2, 25);
  const planks = 12, plank = 9 / planks;
  let last = west;
  for (let i = 0; i < planks; i++) {
    const x = -14.3 + (i + 0.5) * plank, p = add('crate', COLOR.wood, { shape: box([plank - 0.05, 0.1, 1.8]), position: [x, top - 0.05, z], mass: 26, angularDamping: 0.6 });
    world.addJoint({ kind: 'hinge', a: last, b: p, anchor: [x - plank / 2, top - 0.05, z], axis: [0, 0, 1] });
    last = p;
  }
  world.addJoint({ kind: 'hinge', a: last, b: east, anchor: [-5.3, top - 0.05, z], axis: [0, 0, 1] });

  const post = fixed('metal', COLOR.trim, [0.4, 0.5, 0.4], [-12, 0.25, 4.2]);
  const sweeper = add('paint', COLOR.coral, { shape: [box([5, 0.22, 0.22]), { ...box([0.22, 0.22, 5]) }, { kind: 'sphere', radius: 0.35 }], position: [-12, 0.62, 4.2], mass: 120 });
  world.addJoint({ kind: 'hinge', a: post, b: sweeper, anchor: [-12, 0.62, 4.2], axis: [0, 1, 0], motor: { speed: 1.1, force: 700 } });
  for (let i = 0; i < 3; i++) add('rubber', COLOR.plum, { shape: { kind: 'sphere', radius: 0.32 }, position: [-10.4 + i * 0.2, 0.32, 2.9 + i * 1.3], density: 90, restitution: 0.6 });

  const mast = fixed('metal', COLOR.trim, [0.4, 4.4, 0.4], [7.4, 2.2, -14.4]);
  const lift = add('paint', COLOR.yellow, { shape: box([2.2, 0.2, 2.2]), position: [7.4, 0.14, -13], mass: 120, canSleep: false });
  const rail = world.addJoint({ kind: 'slider', a: mast, b: lift, anchor: [7.4, 0.14, -13], axis: [0, 1, 0], limits: [0, 2.8] });
  fixed('paint', COLOR.cream, [3.4, 0.25, 3.4], [10.3, 2.86, -13]);
  fixed('metal', COLOR.trim, [0.3, 2.74, 0.3], [11.6, 1.37, -14.3]);
  fixed('metal', COLOR.trim, [0.3, 2.74, 0.3], [11.6, 1.37, -11.7]);
  ramp(COLOR.coral, [10.3, 0, -11.3 + 2.985 / Math.tan((38 * Math.PI) / 180)], 'z', -2.985 / Math.sin((38 * Math.PI) / 180), 1.8, 38);
  // From the time alone, so that it is right after going back to a saved moment too.
  world.on('before', (e) => world.setMotor(rail, { target: Math.min(2.8, Math.max(0, 1.4 - 2.2 * Math.cos(e.time * 0.6))), stiffness: 40000, damping: 9000, force: 6000 }));

  const base = fixed('paint', COLOR.trim, [2.4, 0.16, 2.4], [-1.6, 0.08, -12]);
  const plate = add('paint', COLOR.teal, { shape: box([2, 0.14, 2]), position: [-1.6, 0.95, -12], mass: 45, angularDamping: 1 });
  for (const [x, dz] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]] as const)
    world.addJoint({ kind: 'spring', a: base, b: plate, anchorA: [-1.6 + x, 0.16, -12 + dz], anchorB: [-1.6 + x, 0.88, -12 + dz], length: 0.8, stiffness: 5200, damping: 190, collide: true });
  add('rubber', COLOR.coral, { shape: { kind: 'sphere', radius: 0.45 }, position: [-1.6, 2.4, -12], density: 120, restitution: 0.75 });

  // ---- For walking: three slopes, a sliding platform and a turntable.
  ramp(COLOR.teal, [3.2, 0, 5.4], 'z', -4.4, 1.7, 20);
  ramp(COLOR.yellow, [5.3, 0, 5.4], 'z', -4.4, 1.7, 40);
  ramp(COLOR.coral, [7.4, 0, 5.4], 'z', -4.4, 1.7, 60);
  const shuttle = add('paint', COLOR.plum, { kind: 'kinematic', shape: box([2.4, 0.24, 1.8]), position: [2.6, 0.14, 11], friction: 0.9 });
  add('paint', COLOR.cream, { kind: 'kinematic', shape: [drum(1.7, 0.2), { ...box([3, 0.04, 0.12]), offset: [0, 0.11, 0] }], position: [11, 0.1, 9.6], spin: [0, 0.8, 0], friction: 0.9 });
  world.on('before', (e) => world.moveTo(shuttle, [5.2 - 2.6 * Math.cos(e.time * 0.7), 0.14 + 0.5 * (1 - Math.cos(e.time * 1.4)), 11]));
  add('crate', COLOR.wood, { shape: box([0.6, 0.6, 0.6]), position: [10.2, 0.6, 9.6], density: 250, friction: 0.9 });

  // ---- Water: crates, drums, balls and a raft.
  add('crate', COLOR.wood, { shape: [box([3.4, 0.3, 2.4]), { ...box([0.3, 0.3, 2.4]), offset: [-1.4, 0.3, 0] }], position: [17.6, 0.1, -1], density: 260, friction: 0.9 });
  for (let i = 0; i < 6; i++) crate(17 + (i % 3) * 2.6, 0.6 + i * 0.2, -9.6 + Math.floor(i / 3) * 2.2, 0.9, i % 2 ? COLOR.wood : COLOR.yellow);
  for (let i = 0; i < 5; i++) add('paint', i % 2 ? COLOR.coral : COLOR.teal, { shape: drum(0.36, 0.95), position: [21 + (i % 3) * 1.8, 0.6, 1.4 + Math.floor(i / 3) * 1.8], density: 200, rotation: turn([1, 0, 0], i * 40) });
  for (let i = 0; i < 5; i++) add('rubber', [COLOR.coral, COLOR.yellow, COLOR.plum][i % 3], { shape: { kind: 'sphere', radius: 0.45 }, position: [19 + i * 1.6, 0.8, -4.6 + (i % 2)], density: 60, restitution: 0.5 });

  // ---- Ground that isn't flat: hills as a height field, a bowl as a mesh, and a curtain only people can pass.
  add('paint', COLOR.teal, { kind: 'static', shape: hills(41, 29, [15, 10.5]), position: [-11.6, 0, 21.6], friction: 0.9 });
  for (let i = 0; i < 6; i++) add('rubber', [COLOR.coral, COLOR.yellow, COLOR.plum][i % 3], { shape: { kind: 'sphere', radius: 0.36 }, position: [-16.6 + i * 2, 2.6, 19.4 + (i % 3) * 2], density: 120, restitution: 0.4 });
  crate(-10, 2.6, 21.5, 0.7);
  crate(-7.4, 2.6, 23.6, 0.7, COLOR.yellow);
  const rim = 2.6, bowlAt: V3 = [8, 0, 22.4];
  add('paint', COLOR.cream, { kind: 'static', shape: bowl(rim, 1.5), position: bowlAt, friction: 0.5 });
  for (let i = 0; i < 5; i++) add('rubber', [COLOR.coral, COLOR.teal, COLOR.plum][i % 3], { shape: { kind: 'sphere', radius: 0.22 + i * 0.03 }, position: [bowlAt[0] + 1.8 * Math.cos(i * 1.26), 1.9, bowlAt[2] + 1.8 * Math.sin(i * 1.26)], velocity: [-4 * Math.sin(i * 1.26), 0, 4 * Math.cos(i * 1.26)], density: 200, angularDamping: 0, restitution: 0.3 });
  const curtain: V3 = [-1, 0, 18];
  for (const x of [-1.95, 1.95]) fixed('metal', COLOR.trim, [0.25, 2.8, 0.25], [curtain[0] + x, 1.4, curtain[2]]);
  world.addBody({ kind: 'static', shape: box([3.65, 2.6, 0.1]), position: [curtain[0], 1.3, curtain[2]], mask: 0xffff & ~(1 << PEOPLE) });

  // ---- A gate that knows who is inside it, and a dummy to knock over.
  for (const x of [-2.7, 0.7]) fixed('metal', COLOR.trim, [0.25, 3, 0.25], [x, 1.5, -2.6]);
  fixed('metal', COLOR.trim, [3.65, 0.25, 0.25], [-1, 3.1, -2.6]);
  const gate = world.addBody({ kind: 'static', sensor: true, shape: box([3.1, 3, 0.9]), position: [-1, 1.5, -2.6], tag: 'gate' });
  dummy(world, add, [-4.6, 0, 1.6]);

  const walker = world.addCharacter({ position: [...STATIONS[4].feet], tag: 'walker', layer: PEOPLE, stepHeight: 0.35, maxSlope: 50, push: 500 });
  const yard: Yard = {
    world, walker, gate, scanner: [5.6, 1.25, -7.6], crane: [1.6, 4.4, -8.6], curtain, thrown: [],
    release() {
      if (!world.hasJoint(held)) return false;
      world.removeJoint(held);
      return true;
    },
    blast(at) {
      for (const { body } of world.overlap({ kind: 'sphere', radius: BLAST }, at)) {
        if (world.bodyKind(body) !== 'dynamic') continue;
        const away = world.position(body, new Vector3()).sub(at), near = 1 - Math.min(0.9, away.length() / BLAST);
        away.y += 0.8;
        world.applyImpulse(body, away.setLength(Math.min(world.mass(body), 220) * 11 * near));
      }
    },
    throwBall(from, velocity) {
      if (yard.thrown.length >= MOST_THROWN) {
        const old = yard.thrown.shift()!;
        if (world.hasBody(old)) world.removeBody(old);
      }
      const id = add('rubber', [COLOR.coral, COLOR.yellow, COLOR.teal, COLOR.plum][world.tick % 4], { shape: { kind: 'sphere', radius: BALL }, position: from, velocity, density: 260, restitution: 0.4, continuous: true });
      yard.thrown.push(id);
      return id;
    },
  };
  fixed('metal', COLOR.trim, [0.35, 1.05, 0.35], [yard.scanner[0], 0.52, yard.scanner[2]]);
  fixed('metal', COLOR.trim, [0.25, 4.6, 0.25], [yard.crane[0] - 2.4, 2.3, yard.crane[2]]);
  fixed('metal', COLOR.trim, [0.25, 4.6, 0.25], [yard.crane[0] + 2.4, 2.3, yard.crane[2]]);
  fixed('metal', COLOR.trim, [5.05, 0.25, 0.25], [yard.crane[0], 4.72, yard.crane[2]]);
  for (const [x, s] of [[0.2, 0.6], [1.5, 1], [2.9, 0.75]]) crate(x, s / 2, yard.crane[2], s);
  return yard;
}

/** A crash-test dummy: ten bodies whose joints hold their pose with only so much strength. */
function dummy(world: PhysicsWorld, add: (f: Finish, c: number, s: PhysicsBodySpec) => PhysicsBodyId, at: V3): void {
  // Its parts don't touch each other, only the rest of the world.
  const own = { layer: DUMMY, mask: 0xffff & ~(1 << DUMMY), friction: 0.8, angularDamping: 0.5 }, place = (x: number, y: number): V3 => [at[0] + x, at[1] + y, at[2]];
  const part = (shape: PhysicsShape | PhysicsShape[], x: number, y: number, mass: number, color: number = COLOR.yellow): PhysicsBodyId => add('paint', color, { shape, position: place(x, y), mass, ...own });
  const hold = (a: PhysicsBodyId, b: PhysicsBodyId, x: number, y: number, force: number): number => world.addJoint({ kind: 'ball', a, b, anchor: place(x, y), hold: { stiffness: force * 14, damping: force * 0.7, force } });
  const hips = part(box([0.34, 0.2, 0.22]), 0, 0.98, 12, COLOR.trim), chest = part(box([0.42, 0.48, 0.26]), 0, 1.35, 24), head = part({ kind: 'sphere', radius: 0.14 }, 0, 1.78, 5, COLOR.cream);
  hold(hips, chest, 0, 1.1, 160);
  hold(chest, head, 0, 1.62, 40);
  for (const s of [-1, 1]) {
    const thigh = part({ kind: 'capsule', radius: 0.085, height: 0.46 }, s * 0.11, 0.72, 8);
    const shin = part([{ kind: 'capsule', radius: 0.07, height: 0.46 }, { ...box([0.13, 0.08, 0.3]), offset: [0, -0.22, 0.05] }], s * 0.11, 0.28, 5, COLOR.trim);
    hold(hips, thigh, s * 0.11, 0.92, 160);
    world.addJoint({ kind: 'hinge', a: thigh, b: shin, anchor: place(s * 0.11, 0.5), axis: [1, 0, 0], limits: [0, 2.3], motor: { target: 0, stiffness: 2200, damping: 110, force: 160 } });
    const upper = part({ kind: 'capsule', radius: 0.06, height: 0.36 }, s * 0.29, 1.4, 3), fore = part({ kind: 'capsule', radius: 0.05, height: 0.36 }, s * 0.29, 1.08, 2.5, COLOR.trim);
    hold(chest, upper, s * 0.27, 1.54, 40);
    world.addJoint({ kind: 'hinge', a: upper, b: fore, anchor: place(s * 0.29, 1.24), axis: [1, 0, 0], limits: [-2.4, 0], motor: { target: -0.2, stiffness: 300, damping: 20, force: 25 } });
  }
}
