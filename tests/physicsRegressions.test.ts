import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ClothSimulation,
  CollisionWorld,
  DebrisSystem,
  EngineLoop,
  FluidSmokeSim,
  InputManager,
  SeededRandom,
  type ResolveResult,
} from '../src/index';
import {
  BoatActor,
  VehicleActor,
} from '../src/kits/vehicles/index';
import {
  CharacterActor,
} from '../src/kits/characters/index';
import {
  resolveHitscan,
  stepProjectile,
  type BallisticProjectile,
  type HitTarget,
} from '../src/kits/combat/index';
import { TEST_ROCKET } from './fixtures/engineFixtures';
import { radialDeadzone } from '../src/core/input';

const SUN_DIR = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
const SUN_COL = new THREE.Color(0xffe0b2);
const DT = 1 / 60;

function driveCar(car: VehicleActor, steps: number, throttle: number, cw?: CollisionWorld): number {
  let hits = 0;
  for (let i = 0; i < steps; i++) {
    if (car.update(DT, { throttle, steer: 0, handbrake: false, boost: false }, SUN_DIR, SUN_COL, 0, [], cw)) hits++;
  }
  return hits;
}

/** World-space height of the actor's local +X edge relative to its origin. */
function plusXEdgeRise(group: THREE.Object3D): number {
  group.updateMatrixWorld(true);
  const edge = group.localToWorld(new THREE.Vector3(1, 0, 0));
  return edge.y - group.position.y;
}

describe('Render interpolation (fixed-step actors)', () => {
  it('EngineLoop spiral clamp keeps the fractional remainder (no alpha snap to 0)', () => {
    const alphas: number[] = [];
    let steps = 0;
    const loop = new EngineLoop({
      fixedStep: 0.02,
      maxSubSteps: 2,
      onFixedUpdate: () => { steps++; },
      onRender: (_dt, alpha) => alphas.push(alpha),
    });
    loop.step(0); // establishes lastMs
    loop.step(75); // 0.075 s: only 2 of 3.75 steps allowed
    expect(steps).toBe(2);
    expect(alphas[1]).toBeCloseTo(0.75, 5);
  });

  it('VehicleActor.interpolate blends previous/current fixed-step poses and drives renderPosition', () => {
    const car = new VehicleActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0), -2);
    driveCar(car, 30, 1);
    const prev = car.position.clone();
    driveCar(car, 1, 1);
    const curr = car.position.clone();
    expect(curr.distanceTo(prev)).toBeGreaterThan(0.05);

    car.interpolate(0);
    expect(car.group.position.distanceTo(prev)).toBeLessThan(1e-4);
    car.interpolate(1);
    expect(car.group.position.distanceTo(curr)).toBeLessThan(1e-4);
    car.interpolate(0.5);
    const mid = prev.clone().lerp(curr, 0.5);
    expect(car.group.position.distanceTo(mid)).toBeLessThan(1e-4);
    expect(car.renderPosition.distanceTo(mid)).toBeLessThan(1e-4);

    // Jittery frame pacing: a 0-step frame between two alphas still advances smoothly
    car.interpolate(0.25);
    const a = car.renderPosition.clone();
    car.interpolate(0.75);
    expect(car.renderPosition.distanceTo(prev)).toBeGreaterThan(a.distanceTo(prev));
  });

  it('VehicleActor.resetInterpolation prevents smearing across a teleport', () => {
    const car = new VehicleActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0), -2);
    driveCar(car, 5, 1);
    car.position.set(100, 0, 100);
    car.resetInterpolation();
    driveCar(car, 1, 0);
    car.interpolate(0);
    expect(car.group.position.distanceTo(new THREE.Vector3(100, 0, 100))).toBeLessThan(0.5);
  });

  it('BoatActor.interpolate blends poses', () => {
    const boat = new BoatActor(new THREE.Scene(), () => 0, () => -5, new THREE.Vector3(0, 0, 0), 0);
    for (let i = 0; i < 20; i++) boat.update(DT, i * DT, 0, 0, { throttle: 1, steer: 0, boost: false });
    const prev = boat.position.clone();
    boat.update(DT, 1, 0, 0, { throttle: 1, steer: 0, boost: false });
    const curr = boat.position.clone();
    boat.interpolate(0.5);
    expect(boat.renderPosition.distanceTo(prev.clone().lerp(curr, 0.5))).toBeLessThan(1e-4);
  });

  it('CharacterActor.interpolate blends procedural joints, skinned root & renderPosition; holds still when not updated', () => {
    const ctrl = { moveX: 0, moveY: 1, cameraYaw: Math.PI, sprint: false, jump: false };
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    for (let i = 0; i < 30; i++) actor.update(DT, i * DT, ctrl);
    const prev = actor.position.clone();
    actor.update(DT, 0.5, ctrl);
    const curr = actor.position.clone();
    actor.interpolate(0.5);
    const mid = prev.clone().lerp(curr, 0.5);
    expect(actor.renderPosition.distanceTo(mid)).toBeLessThan(1e-4);

    const torso = actor.group.children[2];
    actor.interpolate(0);
    const t0 = torso.position.clone();
    actor.interpolate(1);
    const t1 = torso.position.clone();
    actor.interpolate(0.5);
    expect(torso.position.distanceTo(t0.clone().lerp(t1, 0.5))).toBeLessThan(1e-3);
    expect(t1.z).toBeGreaterThan(t0.z);

    // Skinned GLB root follows the interpolated pose too
    const root = new THREE.Group();
    actor.attachSkinnedModel(root, []);
    actor.update(DT, 0.6, ctrl);
    const r0 = actor.position.clone();
    actor.update(DT, 0.6 + DT, ctrl);
    const r1 = actor.position.clone();
    actor.interpolate(0.5);
    expect(root.position.distanceTo(r0.clone().lerp(r1, 0.5))).toBeLessThan(1e-4);

    // Hidden & uncontrolled (early-return path): pose must not oscillate with alpha
    actor.group.visible = false;
    actor.update(DT, 1, null);
    actor.interpolate(0);
    const h0 = actor.renderPosition.clone();
    actor.interpolate(1);
    expect(actor.renderPosition.distanceTo(h0)).toBeLessThan(1e-6);
  });
});

describe('Hitscan respects collider vertical extent', () => {
  const enemy = (x: number, z = 0): HitTarget => ({ id: 2, team: 1, x, y: 0, z, radius: 0.5, height: 1.9, alive: true });

  it('a shot aimed over a 1.2 m prop passes it and hits the target behind', () => {
    const cw = new CollisionWorld(8);
    cw.addBoxCenter('prop', 6, 0, 1, 2, 'prop', 1.2, 0);
    const res = resolveHitscan(0, 1.6, 0, 1, 0, 0, 60, 1, 0, [enemy(12)], cw);
    expect(res.hitKind).toBe('target');
    expect(res.targetId).toBe(2);
    // ...but a low shot is still blocked
    const low = resolveHitscan(0, 0.8, 0, 1, 0, 0, 60, 1, 0, [enemy(12)], cw);
    expect(low.hitKind).toBe('world');
    expect(low.dist).toBeCloseTo(5.5, 3);
  });

  it('continues past a passed-over collider to a farther tall wall', () => {
    const cw = new CollisionWorld(8);
    cw.addBoxCenter('prop', 6, 0, 1, 2, 'prop', 1.2, 0);
    cw.addBoxCenter('wall', 20, 0, 1, 6, 'cover', 5, 0);
    const res = resolveHitscan(0, 1.6, 0, 1, 0, 0, 60, 1, 0, [enemy(30)], cw);
    expect(res.hitKind).toBe('world');
    expect(res.dist).toBeCloseTo(19.5, 3);
  });

  it('a plunging shot from y=16 hits a 30 m tower (explicit baseY and legacy default)', () => {
    for (const baseY of [0, undefined]) {
      const cw = new CollisionWorld(8);
      cw.addBoxCenter('tower', 10, 0, 4, 4, 'building', 30, baseY);
      const res = resolveHitscan(0, 16, 0, 1, -0.1, 0, 80, 1, 0, [enemy(20)], cw);
      expect(res.hitKind).toBe('world');
      expect(res.x).toBeCloseTo(8, 2);
      expect(res.y).toBeGreaterThan(14);
    }
  });

  it('raycast3D hits the top face of a low block when shooting down onto it', () => {
    const cw = new CollisionWorld(8);
    cw.addBoxCenter('crate', 5, 0, 4, 4, 'prop', 1, 0);
    const hit = cw.raycast3D(0, 3, 0, 1, -0.5, 0, 20);
    expect(hit).not.toBeNull();
    expect(hit!.normalY).toBeCloseTo(1, 5);
    expect(hit!.y).toBeCloseTo(1, 5);
  });
});

describe('Projectiles do not tunnel', () => {
  const hydra = TEST_ROCKET;
  const mk = (z: number, vy: number): BallisticProjectile => ({
    ownerId: 1, team: 0, weapon: hydra,
    x: 0, y: 1.5, z,
    vx: hydra.speed, vy, vz: 0,
    life: 3.2, bouncesLeft: 0, exploded: false,
  });

  it('100 rockets all detonate in front of a 0.3 m wall', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('thin', 10, -20, 10.3, 20, 'cover', 4, 0);
    const rng = new SeededRandom(7);
    let passed = 0;
    for (let n = 0; n < 100; n++) {
      // Random start offsets so the wall falls at every phase of a step
      const p = mk(rng.range(-10, 10), rng.range(-0.3, 0.3));
      p.x = rng.range(0, 0.8);
      for (let i = 0; i < 200 && !p.exploded; i++) stepProjectile(p, DT, () => 0, [], cw);
      expect(p.exploded).toBe(true);
      if (p.x >= 10) passed++;
    }
    expect(passed).toBe(0);
  });

  it('detonates at the wall surface (pulled back, not inside) and splash is blocked by the wall', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('thin', 10, -20, 10.3, 20, 'cover', 4, 0);
    const behind: HitTarget = { id: 5, team: 1, x: 12, y: 0, z: 0, radius: 0.6, height: 1.9, alive: true };
    const front: HitTarget = { id: 6, team: 1, x: 8, y: 0, z: 1, radius: 0.6, height: 1.9, alive: true };
    const p = mk(0, 0);
    p.ownerId = 99;
    p.z = 4; // path clear of `front` cylinder
    let splash: ReturnType<typeof stepProjectile> = null;
    for (let i = 0; i < 60 && !p.exploded; i++) splash = stepProjectile(p, DT, () => 0, [behind, front], cw);
    expect(p.exploded).toBe(true);
    expect(p.x).toBeLessThan(10);
    expect(p.x).toBeGreaterThan(9.8);
    behind.z = 4;
    front.z = 4.5;
    const p2 = mk(4, 0);
    p2.x = 9.5;
    splash = null;
    for (let i = 0; i < 10 && !p2.exploded; i++) splash = stepProjectile(p2, DT, () => 0, [behind, front], cw);
    expect(splash).not.toBeNull();
    const ids = splash!.map((h) => h.targetId);
    expect(ids).not.toContain(5);
  });
});

describe('CollisionWorld raycast robustness', () => {
  it('axis-aligned ray starting on a face line of a box behind it does not report a NaN hit', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('behind', -10, 5, -5, 7);
    expect(cw.raycast(0, 5, 1, 0, 30)).toBeNull();
    expect(cw.raycast(0, 7, 1, 0, 30)).toBeNull();
    const cw2 = new CollisionWorld(8);
    cw2.addOrientedBox('behind-obb', -7.5, 6, 5, 2, 0);
    expect(cw2.raycast(0, 5, 1, 0, 30)).toBeNull();
    expect(cw2.raycast3D(0, 1, 5, 1, 0, 0, 30)).toBeNull();
    // ...while a box ahead along the same grazing line is still hit at its near face
    cw.addBox('ahead', 5, 5, 8, 7);
    const hit = cw.raycast(0, 5, 1, 0, 30);
    expect(hit!.hitId).toBe('ahead');
    expect(hit!.dist).toBeCloseTo(5, 6);
  });

  it('rays starting inside report dist 0 with normal -dir for circles and boxes alike', () => {
    const cw = new CollisionWorld(8);
    cw.addCircle('c', 0, 0, 2);
    cw.addBox('b', 10, -2, 14, 2);
    cw.addOrientedBox('o', 20, 0, 4, 4, 0.4);
    for (const [ox, id] of [[0.5, 'c'], [12, 'b'], [20, 'o']] as const) {
      const hit = cw.raycast(ox, 0, 1, 0, 3);
      expect(hit!.hitId).toBe(id);
      expect(hit!.dist).toBe(0);
      expect(hit!.normalX).toBeCloseTo(-1, 6);
    }
  });

  it('reuses out-params and tag filtering keeps its semantics', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('w', 0, 0, 2, 2, 'wall');
    cw.addCircle('t', 5, 0, 1, 'tree');
    const out: ResolveResult = { x: 0, z: 0, hit: false, normalX: 0, normalZ: 0, penetration: 0, hitId: null, hitTag: null };
    expect(cw.resolveCircle(4.5, 0, 0.6, ['tree'], out)).toBe(out);
    expect(out.hitId).toBe('t');
    expect(cw.resolveCircle(1, -0.3, 0.6, ['tree'], out).hit).toBe(false);
    const arr: ReturnType<CollisionWorld['queryRadius']> = [];
    expect(cw.queryRadius(3, 0, 3, undefined, arr)).toBe(arr);
    expect(arr.length).toBe(2);
    expect(cw.queryRadius(3, 0, 3, ['wall'], arr).map((c) => c.id)).toEqual(['w']);
  });
});

describe('Vehicle & boat orientation and wall contact', () => {
  it('car rolls so the uphill (+X) side is raised, for any yaw', () => {
    for (const yaw of [0, Math.PI * 0.5]) {
      // Ground rises toward the car's local +X
      const lx = Math.cos(yaw), lz = -Math.sin(yaw);
      const car = new VehicleActor(new THREE.Scene(), (x, z) => 0.15 * (x * lx + z * lz), new THREE.Vector3(0, 0, 0), -5);
      car.yaw = yaw;
      for (let i = 0; i < 60; i++) car.update(DT, null, SUN_DIR, SUN_COL, 0);
      expect(plusXEdgeRise(car.group)).toBeGreaterThan(0.1);
    }
  });

  it('boat rolls so the higher-wave (+X / port) side is raised', () => {
    const boat = new BoatActor(new THREE.Scene(), (x) => 0.2 * x, () => -5, new THREE.Vector3(0, 0, 0), 0);
    for (let i = 0; i < 60; i++) boat.update(DT, i * DT, 0, 0, null);
    expect(plusXEdgeRise(boat.group)).toBeGreaterThan(0.1);
  });

  it('reversing into a wall registers a hit and bleeds speed', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('wall-behind', -10, -8, 10, -6, 'wall');
    const car = new VehicleActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0), -5);
    const hits = driveCar(car, 180, -1, cw);
    expect(hits).toBeGreaterThan(0);
    expect(Math.abs(car.speed)).toBeLessThan(3);
    expect(car.position.z).toBeGreaterThan(-6);
  });

  it('car collides with trees registered in the CollisionWorld spatial hash', () => {
    const cw = new CollisionWorld(8);
    cw.addCircle('tree', 0, 10, 0.6, 'tree');
    const car = new VehicleActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0), -5);
    const hits = driveCar(car, 120, 1, cw);
    expect(hits).toBeGreaterThan(0);
    expect(car.position.z).toBeLessThan(10);
  });
});

describe('Character ragdoll & grounding', () => {
  type Internals = { joints: THREE.Vector3[]; prevJoints: THREE.Vector3[] };

  it('ragdoll impulse velocity equals strength × weight (half-step integrator) and keeps walking momentum', () => {
    const still = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    still.update(DT, 0, null);
    still.triggerRagdoll(new THREE.Vector3(1, 0, 0), 9);
    const s = still as unknown as Internals;
    const h = DT / 2;
    const chestVx = (s.joints[2].x - s.prevJoints[2].x) / h;
    expect(chestVx).toBeCloseTo(9 * 1.15, 3);

    const walker = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    const ctrl = { moveX: 0, moveY: 1, cameraYaw: Math.PI, sprint: false, jump: false };
    for (let i = 0; i < 60; i++) walker.update(DT, i * DT, ctrl);
    const spd = walker.speed;
    expect(spd).toBeGreaterThan(3.5);
    walker.triggerRagdoll(new THREE.Vector3(0, 1, 0), 0);
    const w = walker as unknown as Internals;
    const pelvisVz = (w.joints[0].z - w.prevJoints[0].z) / h;
    expect(pelvisVz).toBeCloseTo(spd * Math.cos(walker.yaw), 3);
  });

  it('walking off a ledge clears grounded (no mid-air jump), but walking downhill stays grounded', () => {
    const cliff = (_x: number, z: number) => (z < 2 ? 1.5 : 0);
    const actor = new CharacterActor(new THREE.Scene(), cliff, new THREE.Vector3(0, 0, 0));
    const walk = { moveX: 0, moveY: 1, cameraYaw: Math.PI, sprint: false, jump: false };
    let i = 0;
    while (actor.position.z < 2.2 && i < 200) actor.update(DT, i++ * DT, walk);
    actor.update(DT, i++ * DT, walk);
    expect(actor.isGrounded).toBe(false);
    const y0 = actor.position.y;
    actor.update(DT, i++ * DT, { ...walk, jump: true });
    actor.update(DT, i++ * DT, walk);
    expect(actor.position.y).toBeLessThan(y0);

    const slope = (_x: number, z: number) => -0.5 * z;
    const hiker = new CharacterActor(new THREE.Scene(), slope, new THREE.Vector3(0, 0, 0));
    for (let k = 0; k < 90; k++) {
      hiker.update(DT, k * DT, { ...walk, sprint: true });
      expect(hiker.isGrounded).toBe(true);
    }
  });
});

describe('Input manager', () => {
  class FakeTarget extends EventTarget {
    readonly tagName = 'CANVAS';
  }
  const ev = (type: string, props: Record<string, unknown>) => Object.assign(new Event(type), props);
  afterEach(() => vi.unstubAllGlobals());

  function attached(): { input: InputManager; win: EventTarget; target: FakeTarget } {
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    const target = new FakeTarget();
    const input = new InputManager();
    input.attach(target as unknown as HTMLElement);
    return { input, win, target };
  }

  it('tracks physical codes: Shift+1 release is seen, legacy key names & codes both work', () => {
    const { input, win } = attached();
    win.dispatchEvent(ev('keydown', { code: 'Digit1', key: '1', preventDefault() {} }));
    win.dispatchEvent(ev('keydown', { code: 'ShiftLeft', key: 'Shift', preventDefault() {} }));
    expect(input.isDown('1')).toBe(true);
    expect(input.isDown('shift')).toBe(true);
    win.dispatchEvent(ev('keyup', { code: 'Digit1', key: '!' }));
    expect(input.isDown('1')).toBe(false);
    expect(input.isDown('Digit1')).toBe(false);
    // AZERTY: the physical W key reports key 'z' but code 'KeyW' → still "forward"
    win.dispatchEvent(ev('keydown', { code: 'KeyW', key: 'z', preventDefault() {} }));
    expect(input.isDown('w')).toBe(true);
    expect(input.isDown('KeyW')).toBe(true);
    expect(input.poll().moveY).toBe(1);
    win.dispatchEvent(ev('keydown', { code: 'Space', key: ' ', preventDefault() {} }));
    expect(input.isDown(' ')).toBe(true);
    input.dispose();
  });

  it('blur clears held keys AND the one-shot press queue', () => {
    const { input, win } = attached();
    win.dispatchEvent(ev('keydown', { code: 'KeyE', key: 'e', preventDefault() {} }));
    win.dispatchEvent(ev('blur', {}));
    expect(input.isDown('e')).toBe(false);
    expect(input.poll().interactPressed).toBe(false);
    input.dispose();
  });

  it('derives ADS from the buttons bitmask so chorded right-clicks never stick; pointercancel ends drags', () => {
    const { input, win, target } = attached();
    target.dispatchEvent(ev('pointerdown', { button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }));
    // Right button pressed while left is held: browsers send pointermove, not pointerdown
    win.dispatchEvent(ev('pointermove', { buttons: 3, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, movementX: 0, movementY: 0 }));
    expect(input.poll().ads).toBe(true);
    // Right released while left still held: pointermove again
    win.dispatchEvent(ev('pointermove', { buttons: 1, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, movementX: 0, movementY: 0 }));
    expect(input.poll().ads).toBe(false);

    win.dispatchEvent(ev('pointercancel', { pointerId: 1, pointerType: 'mouse' }));
    win.dispatchEvent(ev('pointermove', { buttons: 0, pointerId: 1, pointerType: 'touch', clientX: 300, clientY: 0, movementX: 0, movementY: 0 }));
    expect(input.poll().lookX).toBe(0);
    input.dispose();
  });

  it('gamepad look is scaled by dt and uses a rescaled radial deadzone', () => {
    expect(radialDeadzone(0.09, 0.09, 0.14)).toEqual({ x: 0, y: 0 });
    expect(radialDeadzone(1, 0, 0.14).x).toBeCloseTo(1, 6);
    expect(radialDeadzone(0.5, 0, 0.14).x).toBeCloseTo((0.5 - 0.14) / 0.86, 6);
    const pad = { axes: [0, 0, 1, 0], buttons: [] as { pressed: boolean; value: number }[] };
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const input = new InputManager();
    const slow = input.poll(1 / 120).lookX;
    const fast = input.poll(1 / 30).lookX;
    expect(fast / slow).toBeCloseTo(4, 6);
  });
});

describe('Debris, simulations & determinism', () => {
  type Chunk = { alive: boolean; x: number; y: number; z: number; vx: number; vy: number; vz: number; sx: number; sy: number; age: number; life: number };

  it('debris wall rebound reflects about the contact normal (tangential velocity keeps its sign)', () => {
    const cw = new CollisionWorld(8);
    cw.addBox('wall', 5, -10, 8, 10);
    const debris = new DebrisSystem(new THREE.Scene(), { maxChunks: 16 });
    const c = (debris as unknown as { chunks: Chunk[] }).chunks[0];
    Object.assign(c, { alive: true, x: 4.85, y: 2, z: 0, vx: 6, vy: 0, vz: 3, sx: 0.4, sy: 0.4, age: 0, life: 5 });
    debris.update(DT, cw);
    expect(c.vx).toBeLessThan(0);
    expect(c.vz).toBeGreaterThan(0);
  });

  it('seeded debris bursts are reproducible', () => {
    const run = () => {
      const d = new DebrisSystem(new THREE.Scene(), { maxChunks: 16, rng: new SeededRandom(42) });
      d.spawnExplosion({ x: 0, y: 1, z: 0, count: 8 });
      for (let i = 0; i < 30; i++) d.update(DT);
      return (d as unknown as { chunks: Chunk[] }).chunks.map((c) => [c.x, c.y, c.z]);
    };
    expect(run()).toEqual(run());
  });

  it('smoke dissipation is frame-rate independent', () => {
    const mass = (steps: number, dt: number) => {
      const sim = new FluidSmokeSim({ nx: 8, ny: 8, nz: 8 });
      sim.buoyancy = 0;
      sim.windX = 0;
      sim.windZ = 0;
      sim.inject(4, 4, 4, 1, 0);
      for (let i = 0; i < steps; i++) sim.step(dt);
      return sim.totalMass();
    };
    expect(mass(60, 1 / 60)).toBeCloseTo(mass(30, 1 / 30), 3);
  });

  it('cloth velocity damping is frame-rate independent', () => {
    const drift = (hz: number) => {
      const cloth = new ClothSimulation({ cols: 4, rows: 4, pinLeftEdge: false, pinTopEdge: false });
      cloth.gravity = 0;
      const h = 1 / hz;
      const prev = (cloth as unknown as { prev: Float32Array }).prev;
      const x0 = cloth.pos[0];
      for (let i = 0; i < prev.length; i += 3) prev[i] = cloth.pos[i] - 2 * h; // 2 m/s along +X
      for (let i = 0; i < hz; i++) cloth.step(h, new THREE.Vector3(0, 0, 0), 0);
      return cloth.pos[0] - x0;
    };
    const d60 = drift(60);
    const d30 = drift(30);
    expect(d60).toBeGreaterThan(0.5);
    expect(Math.abs(d60 - d30) / d60).toBeLessThan(0.05);
  });

  it('SeededRandom is deterministic, bounded, and forks without advancing the parent', () => {
    const a = new SeededRandom(1234);
    const b = new SeededRandom(1234);
    const seqA = Array.from({ length: 20 }, () => a.next());
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(seqA);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    const r = new SeededRandom(9);
    for (let i = 0; i < 200; i++) {
      const x = r.range(-2, 3);
      expect(x).toBeGreaterThanOrEqual(-2);
      expect(x).toBeLessThan(3);
      const n = r.int(5);
      expect(Number.isInteger(n) && n >= 0 && n < 5).toBe(true);
    }
    const parent = new SeededRandom(77);
    const state = parent.getState();
    const f1 = parent.fork(1).next();
    expect(parent.getState()).toBe(state);
    expect(parent.fork(1).next()).toBe(f1);
    expect(parent.fork(2).next()).not.toBe(f1);
  });
});
