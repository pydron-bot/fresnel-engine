/** Curbside's people on the engine's character animation (`examples/curbside-city/people/`). */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CollisionWorld } from '../src/index';
import { CharacterActor } from '../src/kits/characters/index';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/index';
import type { CityMapFile } from '../src/kits/urban/index';
import { ARREST_HAUL_SECONDS, BUSTED_SECONDS, CurbsideLife, curbsideLifeSpawns } from '../examples/curbside-city/lifeRespawn';
import { PlayerKnockdown } from '../examples/curbside-city/knockdown';
import { holdInCustody } from '../examples/curbside-city/people/custody';
import { PlayerBody, playerLibrary, type PlayerNow } from '../examples/curbside-city/people/playerBody';
import { buildIslandLook, type IslandLook } from '../examples/curbside-city/island/islandLook';

type Id = 'city' | 'northridge' | 'sterling';
const load = (id: Id): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, id === 'city' ? '../examples/curbside-city/maps/city.json' : `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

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
      w.led = a.ragdoll ? this.bones : null;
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

describe('the player as they are seen', () => {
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
});
