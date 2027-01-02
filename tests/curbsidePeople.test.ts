/** Curbside's people on the engine's character animation (`examples/curbside-city/people/`). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CollisionWorld } from '../src/index';
import { CharacterActor } from '../src/kits/characters/index';
import { CarPartMaterial } from '../src/assets/carShading';
import { buildTaggedArchetypeGeometry } from '../src/assets/vehicleGlb';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/index';
import type { CityMapFile } from '../src/kits/urban/index';
import { ARREST_HAUL_SECONDS, BUSTED_SECONDS, CurbsideLife, curbsideLifeSpawns } from '../examples/curbside-city/lifeRespawn';
import { PlayerKnockdown } from '../examples/curbside-city/knockdown';
import { holdInCustody } from '../examples/curbside-city/people/custody';
import { CarDoor, cutDoor, doorOf } from '../examples/curbside-city/people/carDoor';
import { FILMED, likeFilm } from '../examples/curbside-city/people/doors';
import { LaidGround } from '../examples/curbside-city/people/ground';
import { bodySkeleton } from '../examples/curbside-city/people/skeleton';
import { PlayerBody, playerLibrary, type PlayerNow } from '../examples/curbside-city/people/playerBody';
import { buildIslandLook, type IslandLook } from '../examples/curbside-city/island/islandLook';
import { LeafWatch } from './helpers/carDoorLeaf';

type Id = 'city' | 'northridge' | 'sterling';
const load = (id: Id): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

describe('the ground underfoot', () => {
  beforeAll(() => {
    vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each(['city', 'northridge', 'sterling'] as Id[])('is as high as the streets, pavements and kerbs of %s are drawn', { timeout: 120_000 }, (id) => {
    const map = load(id);
    const look: IslandLook = buildIslandLook(map, { tier: 'phone', districtAt: () => 'downtown' });
    look.group.updateMatrixWorld(true);
    const drawn = look.group.children.flatMap((o) => { const all: THREE.Object3D[] = []; o.traverse((c) => { if (['island-paving', 'city-zones', 'highway-verge', 'kerb-stones'].includes(c.name)) all.push(c); }); return all; }) as THREE.Mesh[];
    expect(drawn.length).toBeGreaterThan(1);
    for (const m of drawn) for (const mat of [m.material].flat()) mat.side = THREE.DoubleSide;
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.99), spawn = map.places.spawn;
    const seen = (x: number, z: number): number => {
      ray.ray.origin.set(x, 1, z);
      return Math.max(0, ...ray.intersectObjects(drawn, false).map((h) => h.point.y));
    };
    let off = 0, laid = 0;
    for (let i = 0; i < 2500; i++) {
      const x = spawn.x + ((i % 50) - 25) * 2.33 + 0.31, z = spawn.z + (Math.floor(i / 50) - 25) * 2.33 + 0.17, y = seen(x, z);
      if (y > 0.05) laid++;
      if (Math.abs(y - look.laid.underfoot(x, z)) > 0.012) off++;
    }
    expect(laid).toBeGreaterThan(500);
    expect(off / laid).toBeLessThan(0.01);
    // On the stones themselves: they are narrower than the squares.
    const kerbs = look.laid['kerbs'] as Float32Array;
    let on = 0, wrong = 0;
    for (let k = 0; k + 6 < kerbs.length; k += 7 * Math.ceil(kerbs.length / 7 / 500)) {
      const l = Math.hypot(kerbs[k + 2], kerbs[k + 3]) / kerbs[k + 6] / 0.1;
      const x = kerbs[k] + kerbs[k + 2] / 2 - kerbs[k + 3] / l, z = kerbs[k + 1] + kerbs[k + 3] / 2 + kerbs[k + 2] / l, y = seen(x, z);
      if (y > 0.1) on++;
      if (Math.abs(y - look.laid.underfoot(x, z)) > 0.012) wrong++;
    }
    expect(on).toBeGreaterThan(20);
    expect(wrong / on).toBeLessThan(0.03);
    look.dispose();
  });
});

describe('the kerbs underfoot', () => {
  it('are laid a little at a time, for the game goes on meanwhile', () => {
    const lines = Array.from({ length: 600 }, (_, i) => ({ side: 1 as const, points: Array.from({ length: 17 }, (_, k) => ({ x: i * 10, z: k * 3 })) }));
    const laid = new LaidGround(), laying = laid.layKerbs(lines);
    let pieces = 1, most = 0, before = 0;
    while (!laying.next().done) {
      pieces++;
      const done = laid['near'].size;
      most = Math.max(most, done - before);
      before = done;
    }
    expect(pieces).toBeGreaterThan(5);
    expect(most).toBeLessThan(laid['near'].size / 4);
  });
});

describe('an arrest', () => {
  const DT = 1 / 60;
  it.each([true, false])('goes on behind the end screen until the time is up (out of a car: %s)', (inCar) => {
    const player = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(3, 0, 4)), collision = new CollisionWorld(), knockdown = new PlayerKnockdown();
    player.attachSkinnedModel(buildHumanoidRig(humanoidDims()).root);
    const life = new CurbsideLife(curbsideLifeSpawns({ spawn: { x: 0, z: 0 }, police: { x: 50, z: 60, heading: 1 } }));
    life.arrest(inCar, { x: 3, z: 4, heading: 0 });
    if (inCar) {
      player.triggerRagdoll(new THREE.Vector3(1, 0.45, 0), 3.2);
      knockdown.knock(ARREST_HAUL_SECONDS);
    }
    const down: number[] = [], kneeling: number[] = [];
    let t = 0;
    for (; life.inCustody; t += DT) {
      expect(t).toBeLessThan(BUSTED_SECONDS + 0.1);
      holdInCustody(DT, { life, player, knockdown, collision, time: t });
      if (player.ragdoll) down.push(t);
      if (life.kneeling) kneeling.push(t);
    }
    expect(t).toBeCloseTo(BUSTED_SECONDS, 1);
    expect(down.length * DT).toBeCloseTo(inCar ? ARREST_HAUL_SECONDS : 0, 1);
    expect(kneeling.length * DT).toBeCloseTo(BUSTED_SECONDS - (inCar ? ARREST_HAUL_SECONDS : 0), 1);
    // Thrown out, not lying in the air where the game stopped.
    if (inCar) expect(Math.hypot(player.position.x - 3, player.position.z - 4)).toBeGreaterThan(0.3);
    expect(player.position.y).toBeCloseTo(0, 2);
  });
});

/** The player as the game has them (`CharacterActor`) and as they are seen, a frame at a time. */
class Seen {
  static readonly dims = humanoidDims();
  static scene: THREE.Object3D;
  /** The shoes' own points near the ground, in the foot's bone. */
  static soles: Record<string, THREE.Vector3[]> = {};
  static library: ReturnType<typeof playerLibrary>;
  readonly actor: CharacterActor;
  readonly body: PlayerBody;
  readonly bones = clone(Seen.scene);
  readonly model = clone(Seen.scene);
  readonly now: PlayerNow = { x: 0, y: 0, z: 0, yaw: 0, on: 'ground', aims: false, hold: null, kneels: false, led: null, lift: 0, seat: null };
  readonly solid = new CollisionWorld();
  /** Other bones that have them, such as those of a climb. */
  climbs: THREE.Object3D | null = null;
  readonly stick = { moveX: 0, moveY: 0, cameraYaw: Math.PI, sprint: false, jump: false, aimYaw: undefined as number | undefined };
  readonly last = new Map<string, THREE.Vector3>();
  private readonly turned = new Map<string, THREE.Quaternion>();
  private readonly turning = new Map<string, THREE.Quaternion>();
  /** How far shoes that are down slid, m, and for how long they were down, s; the most a shoe was in the ground, m; the most a bone's turn changed its speed, rad a frame. */
  slid = 0;
  down = 0;
  under = 0;
  jerk = 0;
  where = '';
  t = 0;
  private left = 0;
  constructor(readonly ground: (x: number, z: number) => number = () => 0, private readonly fps = 60) {
    this.actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3());
    this.actor.attachSkinnedModel(this.bones);
    this.body = new PlayerBody(this.model, Seen.library, ground, ground);
  }
  /** Seconds of play; `see` after every drawn frame. */
  go(seconds: number, see?: () => void): this {
    for (let n = Math.round(seconds * this.fps); n > 0; n--) {
      for (this.left += 60 / this.fps; this.left > 0.99; this.left--) {
        this.actor.update(1 / 60, this.t, this.stick, this.solid);
        this.t += 1 / 60;
      }
      const a = this.actor, w = this.now;
      a.interpolate(1);
      w.x = a.renderPosition.x;
      w.y = a.renderPosition.y;
      w.z = a.renderPosition.z;
      w.yaw = a.renderYaw;
      if (w.on !== 'water') w.on = a.isGrounded ? 'ground' : 'air';
      w.led = a.ragdoll ? this.bones : this.climbs;
      w.lift = a.ragdoll ? this.ground(w.x, w.z) : 0;
      this.body.update(1 / this.fps, w);
      this.watch();
      see?.();
    }
    return this;
  }
  at(bone: string): THREE.Vector3 {
    return this.model.getObjectByName(bone)!.getWorldPosition(new THREE.Vector3());
  }
  private watch(): void {
    this.model.updateMatrixWorld(true);
    for (const f of ['footL', 'footR']) {
      const p = this.at(f), o = this.last.get(f), low = (v: THREE.Vector3): number => v.y - this.ground(v.x, v.z) - Seen.dims.ankle;
      for (const v of Seen.soles[f]) {
        const at = v.clone().applyMatrix4(this.model.getObjectByName(f)!.matrixWorld);
        this.under = Math.max(this.under, this.ground(at.x, at.z) - at.y);
      }
      if (o && low(p) < 0.02 && low(o) < 0.02) {
        this.slid += Math.hypot(p.x - o.x, p.z - o.z);
        this.down += 1 / this.fps;
      }
      this.last.set(f, p);
    }
    this.model.traverse((b) => {
      if (b === this.model || b.name === 'root' || b.name === 'Player' || !b.name || b.name.startsWith('grip')) return;
      const q = b.getWorldQuaternion(new THREE.Quaternion()), o = this.turned.get(b.name);
      if (o) {
        const by = q.clone().multiply(o.clone().invert()), was = this.turning.get(b.name);
        if (was && by.angleTo(was) > this.jerk) {
          this.jerk = by.angleTo(was);
          this.where = `${b.name} at ${this.t.toFixed(2)}`;
        }
        this.turning.set(b.name, by);
      }
      this.turned.set(b.name, q);
    });
  }
  get slide(): number { return this.slid / this.down; }
}
const deg = (r: number): number => (r * 180) / Math.PI;

// The player's own model and motions, as the game loads them.
beforeAll(async () => {
  const file = readFileSync(resolve(__dirname, '../examples/public/assets/curbside/player.glb'));
  const { scene, animations } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  Seen.scene = scene;
  Seen.library = playerLibrary(scene, animations);
  scene.updateMatrixWorld(true);
  for (const f of ['footL', 'footR']) {
    const bone = scene.getObjectByName(f)!, into = bone.matrixWorld.clone().invert(), all = new Map<string, THREE.Vector3>();
    bone.traverse((o) => {
      const at = (o as THREE.Mesh).geometry?.getAttribute('position');
      for (let i = 0; at && i < at.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld);
        if (v.y < 0.02) all.set(v.toArray().map((x) => x.toFixed(2)).join(), v.applyMatrix4(into));
      }
    });
    Seen.soles[f] = [...all.values()];
  }
});

describe('the bones of a model', () => {
  it.each(['player', 'player_f'])('are the same straight from the file of %s as in a rig without its body parts, which leads it in a fall', async (name) => {
    const file = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/${name}.glb`));
    const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
    const rig = clone(scene), parts: THREE.Object3D[] = [];
    rig.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o); });
    for (const o of parts) o.removeFromParent();
    expect(parts.length).toBeGreaterThan(5);
    const skeleton = bodySkeleton(scene);
    expect(skeleton.names.length).toBeGreaterThan(15);
    expect(skeleton.names.filter((_, i) => !skeleton.bind(rig)[i])).toEqual([]);
    expect(bodySkeleton(rig).names).toEqual(skeleton.names);
  });
});

describe('the player as they are seen', () => {
  it('walks and runs where the game has them, without skating', () => {
    // The motions alone slid 0.48, 0.76, 1.8 and 0.33 m/s at these speeds.
    for (const [push, sprint, most] of [[0.35, false, 0.36], [0.55, false, 0.5], [1, false, 0.33], [1, true, 0.33]] as const) {
      const s = new Seen();
      s.stick.moveY = push;
      s.stick.sprint = sprint;
      s.go(1);
      s.slid = s.down = 0;
      s.go(4);
      expect(s.body.character.x).toBe(s.actor.renderPosition.x);
      expect(s.body.character.z).toBe(s.actor.renderPosition.z);
      expect(s.slide, `at ${s.actor.speed.toFixed(1)} m/s`).toBeLessThan(most);
      expect(s.under).toBeLessThan(0.005);
    }
    // Aiming one way and going another: the motions alone slid up to 2.5 m/s.
    for (const way of [0, 0.8, 1.6, 2.4, 3.1]) {
      const s = new Seen();
      s.stick.aimYaw = way;
      s.now.aims = true;
      s.now.hold = 'aim';
      s.stick.moveY = 0.6;
      s.go(4);
      expect(s.slide, `aiming ${way} rad off`).toBeLessThan(0.45);
      expect(deg(s.jerk), s.where).toBeLessThan(25);
    }
    // There and back, and stop and go.
    for (const [on, seconds, most] of [[-1, 0.7, 1.7], [0, 0.6, 0.5]] as const) {
      const s = new Seen();
      for (let i = 0; i < 8; i++) {
        s.stick.moveY = i % 2 ? on : 1;
        s.go(seconds);
      }
      expect(s.slide).toBeLessThan(most);
      expect(deg(s.jerk), s.where).toBeLessThan(25);
    }
  });

  it('never jumps from one thing to the next, and keeps the shoes on the ground', () => {
    for (const fps of [60, 20]) {
      const s = new Seen((_x, z) => (z > 6 ? 0.14 : 0), fps), { stick, now, body, actor } = s;
      const most = fps === 60 ? 25 : 120;
      const does = (what: string, seconds: number, deep = 0.005, fast = most): void => {
        s.jerk = s.under = 0;
        s.go(seconds);
        expect(deg(s.jerk), `${what} at ${fps} a second: ${s.where}`).toBeLessThan(fast);
        if (fps === 60) expect(s.under, what).toBeLessThan(deep);
      };
      does('stand', 0.5);
      stick.moveY = 1; does('run over a kerb', 2.5);
      stick.moveY = 0; does('stop', 0.5);
      stick.moveX = 1; does('to the side', 0.6);
      stick.moveX = -1; does('about', 0.6);
      stick.jump = true; does('jump', 1 / fps); stick.jump = false; does('fly and land', 1.2, 0.03);
      now.hold = 'aim'; does('draw', 0.5);
      stick.aimYaw = 0; does('aim away', 0.6);
      body.act('shoot'); does('shoot', 0.5);
      stick.aimYaw = 3; does('aim about', 0.5);
      stick.aimYaw = undefined; now.hold = null; stick.moveX = 0; does('put away', 0.5);
      // A fist is as fast as its motion.
      body.act('punch'); does('punch', 0.5, 0.005, fps === 60 ? 40 : 120);
      body.push(1, 0, 5); does('pushed', 1);
      actor.triggerRagdoll(new THREE.Vector3(0.6, 0.4, 0.3), 9); does('fall', 2, 0.05);
      actor.standUp(); does('get up', 1.5, 0.05);
      now.kneels = true; does('kneel', 1, 0.35);
      now.kneels = false; does('free again', 1, 0.35);
    }
  });

  it('gets up from the ground without leaving it', () => {
    for (const [x, z, hard] of [[0.6, 0.3, 9], [0, 1, 6], [0, -1, 6], [-1, 0.2, 9]]) {
      const paved = 0.08, s = new Seen(() => paved);
      s.go(0.3);
      s.actor.triggerRagdoll(new THREE.Vector3(x, 0.4, z), hard);
      s.go(2);
      s.actor.standUp();
      let gap = 0;
      s.go(1.2, () => {
        let low = Math.min(s.at('handL').y, s.at('handR').y) - 0.05;
        for (const f of ['footL', 'footR']) for (const v of Seen.soles[f]) low = Math.min(low, v.clone().applyMatrix4(s.model.getObjectByName(f)!.matrixWorld).y);
        gap = Math.max(gap, low - paved);
      });
      expect(gap, `after a fall to ${x}, ${z}`).toBeLessThan(0.04);
    }
  });

  it('is seen to catch themselves when they are pushed, also a little, and stands where they stood', () => {
    for (const [speed, leans, sways] of [[1, 6, 0.04], [3, 11, 0.1], [8, 18, 0.16]]) {
      const s = new Seen();
      s.go(1);
      const feet = [s.at('footL'), s.at('footR')], was = s.at('hips');
      s.body.push(1, 0, speed);
      let lean = 0, sway = 0, steps = 0;
      s.go(1, () => {
        const up = s.at('chest').sub(s.at('hips'));
        lean = Math.max(lean, deg(Math.atan2(up.x, up.y)));
        sway = Math.max(sway, s.at('hips').x - was.x);
        steps = Math.max(steps, s.at('footL').distanceTo(feet[0]), s.at('footR').distanceTo(feet[1]));
      });
      expect(lean, `at ${speed} m/s`).toBeGreaterThan(leans);
      expect(sway, `at ${speed} m/s`).toBeGreaterThan(sways);
      if (speed >= 3) expect(steps, 'a step after').toBeGreaterThan(0.1);
      s.go(0.6);
      expect(s.at('hips').distanceTo(was)).toBeLessThan(0.05);
    }
  });

  it('lowers what nobody uses, and has it up again for a shot', () => {
    const s = new Seen(), up = (): boolean => s.at('handR').y > 1.15;
    s.now.hold = 'aim';
    s.go(1);
    expect(up()).toBe(true);
    s.go(3);
    expect(up()).toBe(false);
    s.body.act('shoot');
    s.go(0.1);
    expect(up()).toBe(true);
    s.go(1);
    expect(up()).toBe(true);
    s.go(4);
    s.now.aims = true;
    s.go(0.2);
    expect(up()).toBe(true);
    s.go(5);
    expect(up()).toBe(true);
  });

  it('comes along from a climb and into a seat, without a jump', () => {
    const s = new Seen(), other = clone(Seen.scene), seat = new THREE.Group();
    const does = (what: string, seconds: number): void => {
      s.jerk = 0;
      let last = s.at('hips'), fast = 0;
      s.go(seconds, () => {
        const hips = s.at('hips');
        fast = Math.max(fast, hips.distanceTo(last) * 60);
        last = hips;
      });
      expect(deg(s.jerk), `${what}: ${s.where}`).toBeLessThan(25);
      expect(fast, what).toBeLessThan(10);
    };
    s.stick.moveY = 1;
    does('run', 1);
    s.stick.moveY = 0;
    // Somebody else's bones, not where the game has them: up on a rail.
    other.position.set(0.3, 0.5, s.actor.renderPosition.z + 0.4);
    other.rotation.y = 1;
    s.climbs = other;
    does('climb', 0.6);
    s.climbs = null;
    s.stick.moveY = 1;
    does('off and away', 0.8);
    s.stick.moveY = 0;
    does('stand', 0.4);
    seat.position.set(s.actor.renderPosition.x + 0.8, 0.1, s.actor.renderPosition.z);
    s.now.seat = { on: seat, x: 0, y: 0.2, z: 0 };
    does('into the saddle', 0.8);
    s.now.seat = null;
    does('and off it', 0.8);
    // From a few steps away, and off again half way there.
    const on = { on: seat, x: 0, y: 0.2, z: 0 };
    seat.position.x = s.actor.renderPosition.x + 3.5;
    s.now.seat = on;
    does('up to it', 0.3);
    expect(s.at('hips').x).toBeLessThan(seat.position.x - 1.2);
    s.now.seat = null;
    does('and not', 0.8);
    s.now.seat = on;
    does('up to it and on', 1.4);
    expect(Math.abs(s.at('hips').x - seat.position.x)).toBeLessThan(0.1);
    // Away on it, and off there.
    s.go(1, () => { seat.position.z += 0.2; });
    s.actor.position.set(seat.position.x + 2.5, 0, seat.position.z);
    s.actor.resetInterpolation();
    s.now.seat = null;
    does('off it elsewhere', 0.8);
    expect(Math.abs(s.at('hips').x - seat.position.x)).toBeGreaterThan(2.4);
    // Off it where a wall pushes them further away.
    s.now.seat = on;
    does('on it again', 1.4);
    s.actor.position.set(seat.position.x + 3.8, 0, seat.position.z + 1);
    s.actor.resetInterpolation();
    s.now.seat = null;
    does('off it by a wall', 1);
    expect(Math.abs(s.at('hips').x - seat.position.x)).toBeGreaterThan(3.7);
  });
});

describe('a car door', () => {
  const cars = new Map<string, THREE.BufferGeometry>();
  beforeAll(async () => {
    for (const name of ['vehicles', 'coachwork']) {
      const file = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/${name}.glb`));
      const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
      for (const root of scene.children) {
        const g = buildTaggedArchetypeGeometry(root);
        if (g) cars.set(`${name} ${root.name}`, g);
      }
    }
  });
  const car = (name: string): { root: THREE.Group; mesh: THREE.Mesh } => {
    const root = new THREE.Group(), mesh = new THREE.Mesh(cars.get(name)!, new THREE.MeshBasicMaterial());
    root.add(mesh);
    return { root, mesh };
  };

  it('is found in the side of every car, and on nothing that is ridden', () => {
    for (const [name, g] of cars) {
      const l = doorOf(g, 1), r = doorOf(g, -1);
      if (/scooter|bike|atv|snowmobile/.test(name)) {
        expect(l, name).toBeNull();
        continue;
      }
      g.computeBoundingBox();
      expect(l, name).not.toBeNull();
      expect(r, name).not.toBeNull();
      expect(l!.front - l!.rear, name).toBeGreaterThan(0.75);
      expect(l!.front, name).toBeLessThan(g.boundingBox!.max.z - 0.2);
      expect(l!.top - l!.bottom, name).toBeGreaterThan(0.7);
      expect(l!.roof, name).toBeLessThan(g.boundingBox!.max.y + 0.1);
      expect(Math.abs(l!.out - r!.out), name).toBeLessThan(0.06);
    }
  });

  it('keeps the lettering and stripes the side of the car has there', () => {
    const g = cars.get('vehicles police')!, place = doorOf(g, 1)!, door = new CarDoor(new THREE.MeshBasicMaterial());
    door.ready(g, place);
    const look = (of: THREE.BufferGeometry, y: number, z: number, uv: THREE.Vector2): boolean => {
      // The outermost paint of that side, looked at from beside it.
      const p = of.getAttribute('position'), d = of.getAttribute('aDecalUv'), kind = of.getAttribute('aPartKind'), n = Number.isFinite(of.drawRange.count) ? of.drawRange.count : p.count;
      let out = 0;
      for (let t = 0; t < n; t += 3) {
        if (d.getX(t) < 0 || kind.getX(t) !== 0) continue;
        const [ay, az, by, bz, cy, cz] = [0, 1, 2].flatMap((i) => [p.getY(t + i), p.getZ(t + i)]), area = (bz - az) * (cy - ay) - (cz - az) * (by - ay);
        if (Math.abs(area) < 1e-9) continue;
        const b = ((z - az) * (cy - ay) - (cz - az) * (y - ay)) / area, c = ((bz - az) * (y - ay) - (z - az) * (by - ay)) / area;
        if (b < 0 || c < 0 || b + c > 1) continue;
        const x = p.getX(t) + (p.getX(t + 1) - p.getX(t)) * b + (p.getX(t + 2) - p.getX(t)) * c;
        if (x <= out) continue;
        out = x;
        uv.set(d.getX(t) + (d.getX(t + 1) - d.getX(t)) * b + (d.getX(t + 2) - d.getX(t)) * c, d.getY(t) + (d.getY(t + 1) - d.getY(t)) * b + (d.getY(t + 2) - d.getY(t)) * c);
      }
      return out > 0;
    };
    const on = new THREE.Vector2(), was = new THREE.Vector2();
    let seen = 0;
    for (let y = place.bottom + 0.1; y < place.belt - 0.1; y += 0.07) for (let z = place.rear + 0.1; z < place.front - 0.1; z += 0.07) {
      if (!look(g, y, z, was)) continue;
      seen++;
      expect(look(door.mesh.geometry, y, z, on)).toBe(true);
      expect(on.distanceTo(was)).toBeLessThan(0.002);
    }
    expect(seen).toBeGreaterThan(40);
  });

  it('swings by the hinge without a number sent again, and its dirt goes by where it is shut', () => {
    const steer = uniform(0), roll = uniform(new THREE.Vector3()), mat = new CarPartMaterial(), c = car('coachwork sedan');
    mat.steerNormalNode = steer;
    mat.wheelRollNode = roll;
    c.mesh.material = mat;
    c.mesh.onBeforeRender = () => { steer.value = 0.3; roll.value.set(0.5, 0.5, 0.34); };
    for (const side of [1, -1] as const) {
      const place = doorOf(c.mesh.geometry, side)!, door = new CarDoor(new THREE.MeshBasicMaterial());
      door.on(c.mesh, place);
      const g = door.mesh.geometry, p = g.getAttribute('position') as THREE.BufferAttribute, hinge = g.getAttribute('aWheelPivot'), was = p.version;
      door.open(0.9);
      door.mesh.onBeforeRender(...([] as unknown as Parameters<THREE.Mesh['onBeforeRender']>));
      expect(p.version).toBe(was);
      expect(g.getAttribute('normal')).toHaveProperty('version', was);
      expect(roll.value.toArray()).toEqual([1, 0, 0]);
      // As the shader has it (`steerWheels`): the rear edge goes out, the hinge and the hole in the car stay.
      let out = 0, still = 0;
      const sn = Math.sin(steer.value), cs = Math.cos(steer.value);
      for (let i = 0; i < g.drawRange.count; i++) {
        const x = p.getX(i), z = p.getZ(i);
        if (hinge.getZ(i) === 0) { still++; continue; }
        expect(hinge.getX(i)).toBeCloseTo(place.out * side, 5);
        expect(hinge.getY(i)).toBeCloseTo(place.front, 5);
        const dx = x - hinge.getX(i), dz = z - hinge.getY(i), rx = hinge.getX(i) + dx * cs + dz * sn;
        out = Math.max(out, rx * side - place.out);
        // It lies on the side of the car while it is shut: there is where its dirt is.
        expect(Math.abs(x * side - place.out)).toBeLessThan(0.45);
      }
      expect(still).toBeGreaterThan(100);
      expect(out).toBeGreaterThan(Math.sin(0.9) * (place.front - place.rear) * 0.95);
      door.off();
      expect(door.angle).toBe(0);
    }
  });

  it('is no bigger than it has to be, and ends at its window and at the wheel arch', () => {
    const door = new CarDoor(new THREE.MeshBasicMaterial());
    let bytes = 0;
    for (const [name, g] of cars) for (const side of [1, -1] as const) {
      const place = doorOf(g, side);
      if (!place) continue;
      const one = cutDoor(g, place), p = one.getAttribute('position'), kind = one.getAttribute('aPartKind'), hinge = one.getAttribute('aWheelPivot'), wheels = g.getAttribute('aWheelPivot');
      expect(p.count, name).toBe(one.drawRange.count);
      expect(p.count, name).toBeLessThan(9000);
      bytes = Math.max(bytes, p.count * (6 + 9) * 4);
      const middle = (place.front + place.rear) / 2;
      let hub = Infinity;
      for (let i = 0; i < wheels.count; i++) if (wheels.getZ(i) > 0.5) hub = wheels.getY(i);
      let wheel = Infinity, pillar = 0;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i), z = p.getZ(i);
        wheel = Math.min(wheel, Math.hypot(y - g.userData.wheelRadius, z - hub));
        // The slanting pillar ahead of the glass is the car's. (A camper has a wall there, with a small window in it.)
        if (!name.endsWith(' rv') && hinge.getZ(i) && y > place.belt + 0.13 && y < place.top - 0.19 && z > middle + 0.13) pillar += kind.getX(i) === 0 ? 1 : 0;
      }
      expect(wheel, `${name}: over the wheel`).toBeGreaterThan(g.userData.wheelRadius + 0.1);
      expect(pillar, `${name}: paint at the window`).toBe(0);
      // One mesh for whichever door comes next grows to the biggest and stays there.
      door.ready(g, place);
      expect(door.mesh.geometry.drawRange.count).toBe(p.count);
    }
    expect(bytes).toBeLessThan(520_000);
  });

  /** Beside a car, and into it: frame by frame until nobody is to be seen, or `until` says so. */
  const goIn = (name: string, x: number, z: number, fps: number, each: (t: number, s: Seen, c: ReturnType<typeof car>) => void, room = (_x: number, _z: number): boolean => true): { s: Seen; c: ReturnType<typeof car>; t: number } => {
    const c = car(name), s = new Seen(() => 0, fps);
    c.root.position.set(-30, 0, 45);
    c.root.rotation.y = -0.7;
    c.root.updateWorldMatrix(true, false);
    s.actor.position.set(x, 0, z).applyMatrix4(c.root.matrixWorld);
    s.actor.resetInterpolation();
    s.go(0.3);
    s.body.getIn(c, room);
    let t = 0;
    while (s.body.entering && t < 3) {
      each(t, s, c);
      s.body.update(1 / fps, s.now);
      t += 1 / fps;
      s.model.updateMatrixWorld(true);
    }
    return { s, c, t };
  };
  /** How far the hand is from the handle while the door is being pulled, by its bones; NaN while it is not, also as it falls shut. */
  const wide = new WeakSet<Seen>();
  const pulls = (s: Seen): number => {
    const { cars } = s.body, a = cars.door.angle;
    if (a > 0.5) wide.add(s);
    return !wide.has(s) && cars.step === 'door' && a > 0 && a < 0.35 ? Math.min(s.at('handL').distanceTo(cars.handle), s.at('handR').distanceTo(cars.handle)) : NaN;
  };

  it('shows the cabin of a low car while it is open: the same buffers, nothing in the doorway, and the car whole again after', () => {
    let low = 0;
    for (const [name, g] of cars) for (const side of [1, -1] as const) {
      const place = doorOf(g, side);
      if (!place) continue;
      const c = car(name), door = new CarDoor(new THREE.MeshBasicMaterial(), null, likeFilm), what = `${name} ${side}`;
      door.on(c.mesh, place);
      expect(c.mesh.geometry, what).toBe(g);
      door.open(1);
      if (!likeFilm(place)) {
        expect(c.mesh.geometry, what).toBe(g);
        continue;
      }
      low++;
      const o = c.mesh.geometry;
      expect(o, what).not.toBe(g);
      // Another layout would be another pipeline, compiled as the door opens.
      expect(Object.keys(o.attributes)).toEqual(Object.keys(g.attributes));
      for (const k of Object.keys(g.attributes)) {
        const a = o.getAttribute(k), b = g.getAttribute(k);
        expect([a.itemSize, a.normalized, a.count], `${what} ${k}`).toEqual([b.itemSize, b.normalized, o.getAttribute('position').count]);
        expect(a instanceof THREE.InterleavedBufferAttribute ? [a.offset, a.data.stride] : null, `${what} ${k}`).toEqual(b instanceof THREE.InterleavedBufferAttribute ? [b.offset, b.data.stride] : null);
        for (let v = 0; v < a.count; v++) if (!Number.isFinite(a.getX(v))) throw new Error(`${what}: ${k} ${v}`);
      }
      expect(new Set(Object.values(o.attributes).map((a) => (a instanceof THREE.InterleavedBufferAttribute ? a.data : a))).size).toBe(new Set(Object.values(g.attributes).map((a) => (a instanceof THREE.InterleavedBufferAttribute ? a.data : a))).size);
      // From the street to the seat: shut before, free now.
      const from = new THREE.Vector3((place.out + 1) * side, (place.bottom + place.belt) / 2 + 0.05, (place.front + place.rear) / 2), ray = new THREE.Raycaster(from, new THREE.Vector3(-side, 0, 0));
      const wall = (of: THREE.BufferGeometry): number => ray.intersectObject(new THREE.Mesh(of, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))[0]?.distance ?? Infinity;
      expect(wall(g), what).toBeLessThan(1.2);
      expect(wall(o), what).toBeGreaterThan(1.2);
      door.open(0);
      expect(c.mesh.geometry, what).toBe(g);
      // Another model meanwhile stays; letting go puts back what is its own.
      door.open(1);
      expect(c.mesh.geometry).toBe(o);
      door.off();
      expect(c.mesh.geometry, what).toBe(g);
      door.dispose();
    }
    expect(low).toBeGreaterThan(10);
  });

  it('is what they get in by: a hand on the handle, into the seat, on time', () => {
    for (const [name, x, z, fps, side] of [
      ['coachwork sedan', 3.2, -1, 60, 1], ['coachwork sedan', -3, 2, 60, -1], ['vehicles van', 1.9, 0.4, 30, 1], ['coachwork firetruck', 2, 0, 60, 1], ['vehicles sports', 0.5, 4.5, 20, 1], ['coachwork compact', 5, 2.5, 120, 1],
    ] as const) {
      const off: number[] = [];
      let fast = 0, last: THREE.Vector3 | null = null;
      const { s, c, t } = goIn(name, x, z, fps, (_t, s) => {
        off.push(pulls(s));
        const hips = s.at('hips');
        if (last) fast = Math.max(fast, hips.distanceTo(last) * fps);
        last = hips;
      });
      expect(s.body.cars.door.place?.side, name).toBe(side);
      // As in the clip, or the quick way into what is higher.
      const film = likeFilm(s.body.cars.door.place!);
      expect(film, name).toBe(!/firetruck|vehicles sports/.test(name));
      expect(t, name).toBeLessThan(film ? 1.6 + FILMED : 1.65);
      expect(off.some(Number.isFinite), `${name}: pulled by nobody`).toBe(true);
      expect(Math.max(...off.filter(Number.isFinite)), `${name}: the hand from the handle`).toBeLessThan(0.03);
      expect(fast, name).toBeLessThan(12);
      // In the car, and the door shuts behind them.
      const seat = c.root.worldToLocal(s.at('hips')), box = c.mesh.geometry.boundingBox!;
      expect(Math.abs(seat.x), name).toBeLessThan(box.max.x);
      expect(s.at('head').y, name).toBeLessThan(box.max.y + 0.05);
      // Who is seen down in the seat is seen until it is shut.
      if (film) expect(s.body.cars.door.angle, name).toBeLessThan(0.13);
      else expect(s.body.cars.door.mesh.visible).toBe(true);
      s.body.cars.swing(0.3);
      expect(s.body.cars.door.mesh.visible).toBe(false);
      expect(s.body.cars.at).toBeNull();
    }
  });

  it('is got in by with a shoe on the street, not in it, and a head under the roof, however low the car', () => {
    let low = 0;
    for (const [name, g] of cars) {
      const place = doorOf(g, 1);
      if (!place || !likeFilm(place)) continue;
      low++;
      let deep = Infinity, high = -Infinity, jump = 0, last: THREE.Vector3[] = [];
      goIn(name, place.out + 1.2, -0.6, 60, (_t, s, c) => {
        if (s.body.cars.step !== 'door') return;
        const feet = [s.at('footL'), s.at('footR')], head = c.root.worldToLocal(s.at('head'));
        deep = Math.min(deep, feet[0].y, feet[1].y);
        feet.forEach((f, i) => { if (last[i]) jump = Math.max(jump, f.distanceTo(last[i])); });
        last = feet;
        // (The bone; the crown is 0.2 m over it.)
        if (head.x < place.out * 0.55) high = Math.max(high, head.y + 0.17 - place.roof);
      });
      expect(deep, `${name}: an ankle over the street`).toBeGreaterThan(0.06);
      expect(high, `${name}: the head over the roof`).toBeLessThan(0.02);
      expect(jump, `${name}: a shoe in a frame`).toBeLessThan(0.18);
    }
    expect(low).toBeGreaterThan(5);
  });

  it('is run up to without a hand that jumps, however they stood', () => {
    for (const name of ['coachwork compact', 'coachwork sports', 'coachwork van']) for (const [x, z] of [[2.5, 0], [2.4, -1], [-2.2, 1], [3.2, 2]]) for (const how of ['stands', 'runs', 'aims', 'goes aside']) {
      const c = car(name), s = new Seen(), hand = (b: string): THREE.Vector3 => s.at(b).sub(s.at('hips'));
      s.actor.position.set(x, 0, z);
      s.actor.resetInterpolation();
      s.stick.moveY = how === 'runs' ? 1 : 0;
      s.stick.moveX = how === 'goes aside' ? 1 : 0;
      s.now.aims = how === 'aims';
      s.now.hold = how === 'aims' ? 'aim' : null;
      s.stick.aimYaw = how === 'aims' ? 2 : undefined;
      s.go(0.5);
      let last = [hand('handL'), hand('handR')], most = 0;
      s.body.getIn(c, () => true);
      while (s.body.entering) {
        s.body.update(1 / 60, s.now);
        s.model.updateMatrixWorld(true);
        const now = [hand('handL'), hand('handR')];
        now.forEach((v, i) => { most = Math.max(most, v.distanceTo(last[i])); });
        last = now;
      }
      expect(most, `${name} from ${x}, ${z}: ${how}`).toBeLessThan(0.22);
    }
  });

  it('moves with a car that rolls or leans', () => {
    for (const move of [(t: number, r: THREE.Group) => { r.position.set(-30 + 3 * t * Math.sin(-0.7), 0, 45 + 3 * t * Math.cos(-0.7)); }, (_t: number, r: THREE.Group) => { r.rotation.z = 0.3; }, (t: number, r: THREE.Group) => { r.rotation.set(0.1, -0.7 + 0.4 * t, 0); }]) {
      const off: number[] = [];
      goIn('coachwork sedan', 2.4, -1, 60, (t, s, c) => {
        off.push(pulls(s));
        move(t, c.root);
      });
      expect(off.some(Number.isFinite)).toBe(true);
      expect(Math.max(...off.filter(Number.isFinite))).toBeLessThan(0.03);
    }
  });

  it('is the other one when there is a wall, and none between two', () => {
    const frame = car('coachwork sedan').root;
    frame.position.set(-30, 0, 45);
    frame.rotation.y = -0.7;
    frame.updateWorldMatrix(true, false);
    const wall = (side: number) => (x: number, z: number): boolean => frame.worldToLocal(new THREE.Vector3(x, 0, z)).x * side < 1.2;
    expect(goIn('coachwork sedan', 0.6, 3, 60, () => {}, wall(1)).s.body.cars.door.place?.side).toBe(-1);
    expect(goIn('coachwork sedan', -0.6, 3, 60, () => {}, wall(-1)).s.body.cars.door.place?.side).toBe(1);
    expect(goIn('coachwork sedan', 0.6, 3, 60, () => {}, () => false).t).toBe(0);
  });

  it('is not run to through a wall', () => {
    let seed = 11, ran = 0, not = 0;
    const rnd = (from: number, to: number): number => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
    for (let n = 0; n < 90; n++) {
      // Three walls round a car, and somebody who stands clear of them.
      const c = car(['coachwork sedan', 'coachwork van', 'coachwork sports'][n % 3]), s = new Seen(), walls = new CollisionWorld(), box = c.mesh.geometry.boundingBox!;
      for (let k = 0; k < 3; k++) {
        const side = rnd(0, 1) < 0.5 ? -1 : 1, along = rnd(0, 1) < 0.5, gap = rnd(0.3, 2);
        if (along) walls.addBoxCenter(`w${k}`, side * (box.max.x + gap + 0.15), rnd(-3, 3), 0.3, rnd(1, 4));
        else walls.addBoxCenter(`w${k}`, rnd(-1.5, 1.5), side * (box.max.z + gap + 0.15), rnd(1, 4), 0.3);
      }
      const free = (x: number, z: number): boolean => { const at = walls.resolveCircle(x, z, 0.26); return Math.hypot(at.x - x, at.z - z) <= 0.08; };
      const x = rnd(-3.5, 3.5), z = rnd(-4.5, 4.5);
      if ((Math.abs(x) < box.max.x + 0.4 && Math.abs(z) < box.max.z + 0.4) || walls.resolveCircle(x, z, 0.5).hit) continue;
      s.actor.position.set(x, 0, z);
      s.actor.resetInterpolation();
      s.go(0.1);
      s.body.getIn(c, free);
      if (s.body.entering) ran++;
      else not++;
      while (s.body.entering) {
        s.body.update(1 / 60, s.now);
        s.model.updateMatrixWorld(true);
        const at = s.at('hips');
        expect(walls.resolveCircle(at.x, at.z, 0.05).hit, `${n}: ${at.x.toFixed(2)}, ${at.z.toFixed(2)}`).toBe(false);
      }
    }
    expect(ran).toBeGreaterThan(20);
    expect(not).toBeGreaterThan(5);
  });

  it('lets go of a car that is gone, and is there for it again', () => {
    const c = car('coachwork sedan'), s = new Seen(), { cars: doors } = s.body;
    s.actor.position.set(2.5, 0, 0);
    s.actor.resetInterpolation();
    s.body.elsewhere();
    s.body.getOut(c, 2.5, 0, () => true);
    s.go(0.45);
    expect(doors.door.angle).toBeGreaterThan(0.5);
    c.mesh.removeFromParent();
    s.body.carGone();
    expect(doors.at).toBeNull();
    expect(doors.door.angle).toBe(0);
    expect(doors.door.mesh.visible).toBe(false);
    expect(doors.door.mesh.parent).toBeNull();
    // The same car once more.
    c.root.add(c.mesh);
    s.body.elsewhere();
    s.body.getOut(c, 2.5, 0, () => true);
    s.go(0.3);
    expect(doors.door.mesh.parent).toBe(c.root);
    expect(doors.door.mesh.visible).toBe(true);
    s.go(FILMED + 1);
    expect(doors.at).toBeNull();
    expect(doors.door.mesh.visible).toBe(false);
    // Gone while they are still on their way out: they come along, and do not jump.
    s.body.elsewhere();
    s.body.getOut(c, 2.5, 0, () => true);
    s.go(0.35);
    expect(doors.step).toBe('out');
    s.body.carGone();
    let last = s.at('hips'), fast = 0;
    s.go(1, () => {
      const hips = s.at('hips');
      fast = Math.max(fast, hips.distanceTo(last) * 60);
      last = hips;
    });
    expect(fast).toBeLessThan(13);
    expect(Math.hypot(s.body.character.x - 2.5, s.body.character.z)).toBeLessThan(0.01);
  });

  it('is left behind when something pushes the car away', () => {
    // As soon as there is a shoe on the street, and while they walk off.
    for (const from of [FILMED * 0.4, FILMED + 0.1]) {
      const c = car('coachwork sedan'), s = new Seen();
      s.actor.position.set(2.5, 0, 0);
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, 2.5, 0, () => true);
      let last: THREE.Vector3 | null = null, fast = 0, t = 0, dragged = 0;
      s.go(FILMED + 1.3, () => {
        t += 1 / 60;
        const pushed = t > from && t < from + 0.3, hips = s.at('hips');
        if (last) fast = Math.max(fast, hips.distanceTo(last) * 60);
        if (last && pushed) dragged = Math.max(dragged, last.x - hips.x);
        last = hips;
        if (pushed) c.root.position.x -= 0.35;
      });
      expect(fast, `from ${from}`).toBeLessThan(13);
      // The car goes by 0.35 m a frame, and they don't go along.
      expect(dragged, `from ${from}`).toBeLessThan(0.1);
      expect(s.body.cars.at).toBeNull();
      expect(Math.hypot(s.body.character.x - 2.5, s.body.character.z)).toBeLessThan(0.01);
    }
  });

  it('is left as smoothly by whoever begins to hurry on the way', () => {
    for (const name of ['coachwork sedan', 'coachwork van']) for (let from = 0.3; from < FILMED + 0.8; from += 0.15) {
      const c = car(name), s = new Seen();
      s.actor.position.set(2.5, 0, 0);
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, 2.5, 0, () => true);
      let last: THREE.Vector3 | null = null, fast = 0, when = 0, t = 0;
      s.go(FILMED + 1.6, () => {
        t += 1 / 60;
        if (t > from) s.stick.moveY = 1;
        const hips = s.at('hips');
        if (last && hips.distanceTo(last) * 60 > fast) {
          fast = hips.distanceTo(last) * 60;
          when = t;
        }
        last = hips;
      });
      expect(fast, `${name}, stick at ${from.toFixed(2)}, at ${when.toFixed(2)}`).toBeLessThan(14);
    }
  });

  it('has them sink down where they are arrested, and back in the seat after a second thought', () => {
    for (const from of [0.1, 0.4, 0.8, 1.3]) for (const again of [false, true]) {
      const c = car('coachwork sedan'), s = new Seen();
      s.actor.position.set(2.5, 0, 0);
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, 2.5, 0, () => true);
      s.go(from);
      let last = s.at('hips'), fast = 0, far = 0, seen = 0;
      if (again) s.body.getIn(c, () => true);
      else s.now.kneels = true;
      for (let i = 0; i < 90 && (!again || s.body.entering); i++) s.go(1 / 60, () => {
        const hips = s.at('hips');
        seen++;
        if (!again || s.body.entering) fast = Math.max(fast, hips.distanceTo(last) * 60);
        far = Math.max(far, hips.x);
        last = hips;
      });
      expect(fast, `${again ? 'in again' : 'arrest'} at ${from}`).toBeLessThan(14);
      // No shoe on the street yet: they never leave the car.
      if (again && from < 0.5) {
        expect(seen).toBeLessThan(40);
        expect(far).toBeLessThan(1);
      }
    }
  });

  it('shuts when nobody is to be seen any more half way out', () => {
    const c = car('coachwork sedan'), s = new Seen(), { cars: doors } = s.body;
    s.body.elsewhere();
    s.body.getOut(c, 2.5, 0, () => true);
    s.go(0.3);
    expect(doors.step).toBe('out');
    expect(doors.door.angle).toBeGreaterThan(0.5);
    doors.stop(s.body);
    for (let i = 0; i < 30; i++) doors.swing(1 / 60);
    expect(doors.step).toBe('none');
    expect(doors.at).toBeNull();
    expect(doors.door.mesh.visible).toBe(false);
  });

  it('is not one that is too far to run to: round any car they go no faster than a sprint', () => {
    let used = 0, not = 0;
    for (const [name, g] of cars) {
      const d = doorOf(g, 1);
      if (!d) continue;
      const frame = car(name).root;
      frame.position.set(-30, 0, 45);
      frame.rotation.y = -0.7;
      frame.updateWorldMatrix(true, false);
      const back = g.boundingBox!.min.z;
      // Something stands at the left door: from beside it, and from behind the car.
      for (const [x, z] of [[d.out + 0.9, (d.front + d.rear) / 2], [d.out + 0.9, back - 1]]) {
        let fast = 0, last: THREE.Vector3 | null = null;
        const { t } = goIn(name, x, z, 60, (_t, s) => {
          const hips = s.at('hips');
          if (last && s.body.cars.step === 'run') fast = Math.max(fast, hips.distanceTo(last) * 60);
          last = hips;
        }, (wx, wz) => { const at = frame.worldToLocal(new THREE.Vector3(wx, 0, wz)); return at.x < 0 || at.x > d.out + 0.7 || Math.abs(at.z - d.rear) > 0.35; });
        if (t > 0) used++;
        else not++;
        expect(fast, `${name} from ${z.toFixed(1)}`).toBeLessThan(13.5);
      }
    }
    expect(used).toBeGreaterThan(20);
    expect(not).toBeGreaterThan(5);
  });

  it('holds nobody up: at the pedals they are in, and out again from any moment', () => {
    for (let at = 0; at < 1.2; at += 0.07) {
      let wants = -1, fastest = 0, was: THREE.Vector3 | null = null;
      const { t } = goIn('coachwork sedan', 3, -1.5, 60, (t, s) => {
        const hips = s.at('hips');
        if (was) fastest = Math.max(fastest, hips.distanceTo(was) * 60);
        was = hips;
        if (t >= at && wants < 0) wants = t;
        if (wants >= 0) s.body.cars.now();
      });
      if (wants >= 0) expect(t - wants, `from ${at.toFixed(2)} s`).toBeLessThan(0.15);
      // Nobody flies there: from the door in one step, and from further away nobody sees it.
      expect(fastest, `from ${at.toFixed(2)} s`).toBeLessThan(18);

      // Out again: the body comes along to where the game has them, and does not jump.
      const c = car('coachwork sedan'), s = new Seen();
      s.actor.position.set(3, 0, -1.5);
      s.actor.resetInterpolation();
      s.go(0.3);
      s.body.getIn(c, () => true);
      for (let k = 0; k < at * 60; k++) s.body.update(1 / 60, s.now);
      if (!s.body.entering) continue;
      s.actor.position.set(2.5, 0, 0);
      s.actor.resetInterpolation();
      s.body.turnBack(2.5, 0);
      let last = s.at('hips'), fast = 0;
      s.go(0.8, () => {
        const hips = s.at('hips');
        fast = Math.max(fast, hips.distanceTo(last) * 60);
        last = hips;
      });
      expect(fast, `out again after ${at.toFixed(2)} s`).toBeLessThan(13);
      expect(Math.hypot(s.body.character.x - 2.5, s.body.character.z), 'where the game has them').toBeLessThan(0.01);
    }
  });

  it.each([[1, 0], [1, 1], [-1, 0], [-1, 1]] as const)('is never in the way of whoever gets out by it, and the street is under their shoes (side %i, stick %i)', (side, push) => {
    // As high as a pavement is drawn; the game's own ground is at 0.
    const paved = 0.08, parts = ['hips', 'chest', 'neck', 'head', 'lowerArmL', 'handL', 'gripL', 'lowerArmR', 'handR', 'gripR', 'shinL', 'footL', 'shinR', 'footR'];
    let used = 0;
    for (const [name, g] of cars) {
      // (Each kind once, as the game has it.)
      if (!doorOf(g, 1) || (name.startsWith('vehicles') && cars.has(name.replace('vehicles', 'coachwork')))) continue;
      const c = car(name), s = new Seen(() => paved), box = g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox!), at = new THREE.Vector3((box.max.x + 1.5) * side, 0, 0), what = `${name} ${side} ${push}`;
      s.actor.position.copy(at);
      s.actor.yaw = 0;
      // Straight ahead along the car, past its door.
      s.stick.cameraYaw = Math.PI;
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, at.x, 0, () => true);
      if (s.body.cars.step !== 'out') continue;
      used++;
      s.stick.moveY = push;
      s.stick.sprint = push > 0;
      const leaf = new LeafWatch();
      let deep = 0, t = 0;
      s.go(push ? 1.3 : FILMED + 1, () => {
        t += 1 / 60;
        for (const b of parts) leaf.see(s.body.cars.door, c.root, b, s.at(b), `at ${t.toFixed(2)} s`);
        // Their soles, once they are out of the car.
        const door = s.body.cars.door.place, out = door && s.body.cars.step === 'out' ? Math.abs(c.root.worldToLocal(s.at('hips')).x) - door.out : 1;
        if (out > 0) deep = Math.max(deep, s.under);
        s.under = 0;
      });
      expect(leaf.near, `${what}: ${leaf.where}`).toBeGreaterThan(0.06);
      expect(deep, what).toBeLessThan(0.02);
    }
    expect(used).toBeGreaterThan(15);
  });

  it('is gone round to a place just ahead of it, not through', () => {
    for (const name of ['coachwork sedan', 'coachwork van', 'coachwork sports']) for (const side of [1, -1] as const) {
      const c = car(name), s = new Seen(), leaf = new LeafWatch(), place = doorOf(c.mesh.geometry, side)!, x = (place.out + 0.5) * side, z = place.front + 0.5;
      s.actor.position.set(x, 0, z);
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, x, z, () => true);
      expect(s.body.cars.step).toBe('out');
      s.go(FILMED + 2.5, () => { for (const b of ['hips', 'chest', 'neck', 'head', 'lowerArmL', 'handL', 'lowerArmR', 'handR', 'shinL', 'footL', 'shinR', 'footR']) leaf.see(s.body.cars.door, c.root, b, s.at(b), `at ${s.t.toFixed(2)} s`); });
      expect(leaf.near, `${name} ${side}: ${leaf.where}`).toBeGreaterThan(0.03);
      expect(Math.hypot(s.body.character.x - x, s.body.character.z - z)).toBeLessThan(0.01);
    }
  });

  it('lets them out onto their feet, wherever the stick takes them', () => {
    for (const side of [1, -1]) for (const push of [0, 1, -1]) for (const fps of [60, 20]) {
      const c = car('coachwork sedan'), s = new Seen(() => 0, fps), at = new THREE.Vector3(2.5 * side, 0, 0);
      c.root.position.set(120, 0, -80);
      c.root.rotation.y = 2.1;
      c.root.updateWorldMatrix(true, false);
      at.applyMatrix4(c.root.matrixWorld);
      // The game lets nobody walk through a car.
      const box = c.mesh.geometry.boundingBox ?? (c.mesh.geometry.computeBoundingBox(), c.mesh.geometry.boundingBox!);
      s.solid.addOrientedBox('car', 120, -80, box.max.x, box.max.z, 2.1);
      s.actor.position.copy(at);
      s.actor.resetInterpolation();
      s.body.elsewhere();
      s.body.getOut(c, at.x, at.z, () => true);
      expect(s.body.cars.step).toBe('out');
      expect(s.body.cars.door.place?.side).toBe(side);
      s.stick.moveY = push;
      s.now.hold = 'aim';
      let last: THREE.Vector3 | null = null, fast = 0, t = 0, met = 0;
      s.go(push ? 1.4 : FILMED + 1.3, () => {
        t += 1 / fps;
        const hips = s.at('hips');
        if (last) fast = Math.max(fast, hips.distanceTo(last) * fps);
        last = hips;
        // Out of the seat they began in.
        if (t < 1.5 / fps) expect(Math.abs(c.root.worldToLocal(hips.clone()).x)).toBeLessThan(0.9);
        expect(s.body.animator.state('arms'), 'a gun nobody uses').toBe('none');
        if (!met && Math.hypot(s.body.character.x - s.actor.renderPosition.x, s.body.character.z - s.actor.renderPosition.z) < 0.01) met = t;
      });
      expect(met, `stick ${push} at ${fps}`).toBeGreaterThan(0);
      // Nobody in a hurry takes the time it takes; at the stick they are off.
      expect(met).toBeLessThan(push ? 0.95 : FILMED + 1);
      expect(fast, `side ${side} stick ${push} at ${fps}`).toBeLessThan(14);
      expect(s.body.cars.at).toBeNull();
    }
  });
});
