/**
 * 6.9.0: Curbside's effects on the engine's `EffectsSystem` + SFX Lab flipbooks (`examples/curbside-city/curbsideFx.ts`)
 * and its pedestrians and player on the active ragdoll (`examples/curbside-city/pedRagdolls.ts`):
 *  - every game event draws its effect (a car going up, a blast, a burning car, a wreck, a smoking car, a muzzle
 *    flash, a molotov pool, a smoke grenade), on the effects layer and not on the old particle pools;
 *  - the active-ragdoll cap per tier (phone 2 … ultra 8, the player first; past it the simple ragdoll, then the clip);
 *  - the player's knockdown timing (6.6.1: the stun, the 2 s default, the 4 s watchdog) is unchanged with the active
 *    ragdoll on, and the 6.7.2 arrest still kneels after the door haul's ragdoll.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CollisionWorld,
  type QualityTier,
} from '../src/index';
import {
  createDamage,
} from '../src/kits/vehicles/index';
import {
  CharacterActor,
  RAGDOLL_ACTIVE_LIMIT,
} from '../src/kits/characters/index';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import { CurbsideCarDamage, type DamageCar } from '../examples/curbside-city/carDamage';
import { CURBSIDE_FLIPBOOK_KINDS, CurbsideFx, RecordingFx } from '../examples/curbside-city/curbsideFx';
import { PedRagdolls, PLAYER_RAGDOLL_PRIORITY, SIMPLE_RAGDOLL_EXTRA, type RagdollPed } from '../examples/curbside-city/pedRagdolls';
import { CurbsideWeapons, WEAPON_SPECS } from '../examples/curbside-city/weapons';
import { KNOCK_DEFAULT, KNOCK_WATCHDOG, PlayerKnockdown } from '../examples/curbside-city/knockdown';

const DT = 1 / 60;

/** The old shared pools, counting what is drawn on them. */
function countingParticles() {
  const calls = { burst: 0, emit: 0, at: [] as { x: number; z: number }[] };
  return { calls, particles: { burst: (o: { x: number; z: number }) => { calls.burst++; calls.at.push(o); }, emit: () => { calls.emit++; } } };
}
function damageDeps(fx: RecordingFx | null) {
  const { calls, particles } = countingParticles();
  const lights = { flash: 0, frame: 0 };
  const deps = {
    particles: particles as never,
    flashes: { flash: () => { lights.flash++; }, addFrameLight: () => { lights.frame++; } } as never,
    decals: { spawn: () => {} } as never,
    debris: { spawnExplosion: () => {} } as never,
    carDebris: { burst: () => 0 } as never,
    rand: () => 0.5,
    fxScale: 1,
    fx,
  };
  return { deps, calls, lights };
}
function car(over: Partial<DamageCar> = {}): DamageCar {
  return {
    kind: 'traffic',
    sim: { x: 10, z: 20, y: 0, vx: 0, vz: 0, heading: 0 } as never,
    damage: createDamage(100),
    archetype: 'sedan' as never,
    paintHex: 0x3366cc,
    wreckAge: 0,
    floor: 0,
    index: 3,
    occupied: false,
    ...over,
  };
}

describe('6.9.0 effects: every game event draws on the effects layer', () => {
  it('a car blowing up: one explosion (fireball, shockwave, sparks), its flash on the walls, nothing on the old pools', () => {
    const fx = new RecordingFx();
    const { deps, calls, lights } = damageDeps(fx);
    new CurbsideCarDamage(deps).explosion(10, 20, 0, 0x3366cc);
    expect(fx.count('carExplosion')).toBe(1);
    expect(lights.flash).toBe(1);
    expect(calls.burst + calls.emit).toBe(0);
  });

  it('without the layer (the comparison pages), the 6.8.0 particles', () => {
    const { deps, calls } = damageDeps(null);
    new CurbsideCarDamage(deps).explosion(10, 20, 0, 0x3366cc);
    expect(calls.burst).toBeGreaterThan(0);
  });

  it('a smoking car, a burning car and a wreck: their fire each step, at the hood or (a wreck) the middle', () => {
    const fx = new RecordingFx();
    const { deps, lights } = damageDeps(fx);
    const dmg = new CurbsideCarDamage(deps);
    const smoking = car();
    smoking.damage.health = 50;
    const burning = car({ index: 4 });
    burning.damage.health = 10;
    burning.damage.burning = true;
    const wreck = car({ index: 5, wreckAge: 1, sim: { x: 30, z: 40, y: 0, vx: 0, vz: 0, heading: 0 } as never });
    wreck.damage.health = 0;
    wreck.damage.burning = false;
    wreck.damage.wrecked = true;
    dmg.stepFx(DT, [smoking, burning, wreck], 0, 0);
    const fires = fx.events.filter((e) => e.kind === 'carFire');
    expect(fires).toHaveLength(3);
    const [s, b, w] = fires;
    expect(s.fire).toBe(0);
    expect(b.burning).toBe(true);
    expect(b.fire).toBeGreaterThan(0);
    expect(b.z).toBeCloseTo(20 + 1.4); // the hood (heading 0 → +z)
    expect(w.wreck).toBe(true);
    expect(w.x).toBe(30);
    expect(w.z).toBe(40);
    // The fire lights on the walls are still the game's own.
    expect(lights.frame).toBe(2);
  });

  it('a grenade and a rocket: a blast each, with no particle bursts, debris chunks or ring meshes', () => {
    const fx = new RecordingFx();
    const w = weaponsWith(fx);
    const scene = (w.ctx as { scene: THREE.Scene }).scene;
    const meshesBefore = scene.children.length;
    (w.weapons as unknown as { explode(c: THREE.Vector3, k: string, hex: number): void }).explode(new THREE.Vector3(5, 0.14, 5), 'grenade', 0xff6b22);
    (w.weapons as unknown as { explode(c: THREE.Vector3, k: string, hex: number): void }).explode(new THREE.Vector3(9, 1, 9), 'rocket', 0xff7b1a);
    expect(fx.events.filter((e) => e.kind === 'blast').map((e) => e.detail)).toEqual(['grenade', 'rocket']);
    expect(w.calls.burst + w.calls.emit).toBe(0);
    expect(w.chunks.n).toBe(0);
    expect(scene.children.length).toBe(meshesBefore);
  });

  it('a gunshot and an enemy shot: a muzzle flash each (pistol, shotgun, enemy)', () => {
    const fx = new RecordingFx();
    const w = weaponsWith(fx);
    const shoot = (id: string) =>
      (w.weapons as unknown as { doGunShot(s: unknown, o: THREE.Vector3, d: THREE.Vector3, drv: boolean): void }).doGunShot(
        WEAPON_SPECS.find((s) => s.id === id), new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 0, 1), false);
    shoot('pistol');
    shoot('shotgun');
    w.weapons.fireEnemyTracer(0, 1.5, 10, 0, 1.2, 0);
    expect(fx.events.filter((e) => e.kind === 'muzzle').map((e) => e.detail)).toEqual(['pistol', 'shotgun', 'enemy']);
    // No muzzle bursts on the old pools (a stray pellet's impact sparks may still be).
    expect(w.calls.at.filter((o) => Math.hypot(o.x, o.z - 0.45) < 0.01 || Math.hypot(o.x, o.z - 10) < 0.01)).toEqual([]);
  });

  it('the effects layer: a car explosion is one flipbook and the procedural plume; a burning car one flame that follows it', () => {
    const fx = new CurbsideFx('phone');
    const fb = fx.system.flipbooks!;
    // Curbside's four flipbooks; the smoke is the procedural, sky-lit one.
    expect(CURBSIDE_FLIPBOOK_KINDS).toEqual(['explosion', 'burning', 'sparks', 'muzzle']);
    expect(fb.cellSize).toBe(128);
    expect(new CurbsideFx('high').system.flipbooks!.cellSize).toBe(256);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 5, 30);
    cam.updateMatrixWorld();
    fx.carExplosion(0, 0, 0, 0xff0000, 1);
    fx.frame(DT, cam, new THREE.Vector3(0, 1, 0), new THREE.Color(1, 1, 1), new THREE.Color(0.4, 0.5, 0.7), 0, 1, 0, 0);
    expect(fb.activeCount).toBe(1);
    expect(fb.activeDrawCalls).toBe(1);
    expect(fx.system.particles.drawnCount).toBeGreaterThan(0);
    expect(fx.system.smoke.activeColumns).toBe(1);
    fx.clear();
    const key = {};
    const rates = { smoke: 15, smokeSize: 0.9, fire: 42, glow: 1, embers: 6 };
    fx.carFire(key, 0, 0, 0, rates, false, true, DT);
    fx.endCarFires();
    fx.frame(DT, cam, new THREE.Vector3(0, 1, 0), new THREE.Color(1, 1, 1), new THREE.Color(0.4, 0.5, 0.7), 0, 1, 0, 0);
    expect(fb.activeCount).toBe(1);
    expect(fx.system.fires.active).toBe(1);
    // A step without it: it goes out.
    fx.endCarFires();
    for (let i = 0; i < 40; i++) fx.frame(DT, cam, new THREE.Vector3(0, 1, 0), new THREE.Color(1, 1, 1), new THREE.Color(0.4, 0.5, 0.7), 0, 1, 0, 0);
    expect(fb.activeCount).toBe(0);
  });

  it('the muzzle flash is over in under 0.1 s', () => {
    const fx = new CurbsideFx('high');
    const cam = new THREE.PerspectiveCamera();
    cam.updateMatrixWorld();
    fx.muzzle('pistol', 0, 1.4, -2, 0, 0, -1);
    fx.frame(DT, cam, new THREE.Vector3(0, 1, 0), new THREE.Color(), new THREE.Color(), 0, 0, 0, 0);
    expect(fx.system.flipbooks!.activeCount).toBe(1);
    for (let i = 0; i < 5; i++) fx.frame(DT, cam, new THREE.Vector3(0, 1, 0), new THREE.Color(), new THREE.Color(), 0, 0, 0, 0);
    expect(fx.system.flipbooks!.activeCount).toBe(0);
  });
});

function weaponsWith(fx: RecordingFx) {
  const { calls, particles } = countingParticles();
  const chunks = { n: 0 };
  const scene = new THREE.Scene();
  const ctx = {
    scene,
    collision: new CollisionWorld(24),
    particles,
    decals: { spawn: () => {} },
    debris: { spawnExplosion: () => { chunks.n++; } },
    flashes: { flash: () => {}, addFrameLight: () => {} },
    fx,
    audio: { playWeaponSfx: () => {} },
    traffic: [],
    peds: [],
    police: [],
    officers: [],
    heliPos: new THREE.Vector3(0, -100, 0),
    heliActive: false,
    onAddHeat: () => {},
    onAddCred: () => {},
    onCameraShake: () => {},
    onToast: () => {},
  };
  return { weapons: new CurbsideWeapons(ctx as never), calls, chunks, ctx };
}

/** A stand-in for a crowd body: its rig (the engine humanoid), followed or not. */
function fakeModel() {
  return {
    bodyKind: 'ped',
    following: null as THREE.Object3D | null,
    cloneRig: () => buildHumanoidRig(humanoidDims()).root,
    followRig(r: THREE.Object3D | null) { this.following = r; },
  };
}
function ped(i: number): RagdollPed {
  return { x: i * 3, z: 0, yaw: 0, speed: 0, vx: 3, vz: 0, mode: 'down', timer: 2.5 };
}

describe('6.9.0 ragdolls: the active cap per tier, the player first', () => {
  const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
  it.each(tiers)('%s: RAGDOLL_ACTIVE_LIMIT active, then the simple ragdoll, then the clip', (tier) => {
    const limit = RAGDOLL_ACTIVE_LIMIT[tier];
    expect(limit).toBe({ phone: 2, low: 3, medium: 4, high: 6, ultra: 8 }[tier]);
    const rd = new PedRagdolls(tier, () => 0);
    expect(rd.capacity).toBe(limit + SIMPLE_RAGDOLL_EXTRA[tier]);
    const peds = Array.from({ length: rd.capacity + 3 }, (_, i) => ped(i));
    const models = peds.map(() => fakeModel());
    const took = peds.map((p, i) => rd.knock(p, models[i] as never, p.x - 1, p.z, 3, 'car'));
    // Every ragdoll in use; the rest fall with the clip (no rig followed).
    expect(took.filter(Boolean)).toHaveLength(rd.capacity);
    expect(models.slice(rd.capacity).every((m) => m.following === null)).toBe(true);
    expect(rd.simulating).toEqual({ total: rd.capacity, active: limit });
    // The player claims one: they are always active, a pedestrian drops to the simple ragdoll.
    const player = new CharacterActor(new THREE.Scene(), () => 0);
    expect(rd.budget.acquire(player, player.activeRagdoll, PLAYER_RAGDOLL_PRIORITY)).toBe(true);
    expect(player.activeRagdoll.config.mode).toBe('active');
    expect(rd.simulating.active).toBe(limit - 1);
    rd.budget.release(player);
    expect(rd.simulating.active).toBe(limit);
  });

  it('a ragdolled pedestrian is handed back to the clips before the crowd sim stands them up, where the body lies', () => {
    const rd = new PedRagdolls('high', () => 0);
    const p = ped(0);
    const m = fakeModel();
    expect(rd.knock(p, m as never, -1, 0, 4, 'blast')).toBe(true);
    expect(m.following).not.toBeNull();
    let t = 0;
    while (p.timer > 0) {
      rd.step(DT, t, undefined);
      p.timer -= DT;
      t += DT;
      if (m.following === null) break;
    }
    expect(m.following).toBeNull();
    expect(p.timer).toBeGreaterThan(0.8);
    // Thrown away from the blast (at x = -1).
    expect(p.x).toBeGreaterThan(0.3);
    expect(rd.inUse).toBe(0);
  });

  it.each(['blast', 'car', 'shot', 'melee'] as const)('whoever goes down (%s) is seen there at once, not where that ragdoll lay last', (cause) => {
    for (const tier of ['phone', 'high'] as const) {
      const rd = new PedRagdolls(tier, () => 0), far = { ...ped(0), x: 60, z: -40 };
      expect(rd.knock(far, fakeModel() as never, 59, -40, 4, cause)).toBe(true);
      for (let i = 0; i < 30; i++) rd.step(DT, i * DT, undefined);
      rd.clear();
      const p = ped(1), m = fakeModel(), hips = new THREE.Vector3();
      expect(rd.knock(p, m as never, p.x - 1, p.z, 4, cause)).toBe(true);
      m.following!.updateWorldMatrix(true, true);
      m.following!.getObjectByName('hips')!.getWorldPosition(hips);
      expect(Math.hypot(hips.x - p.x, hips.z - p.z)).toBeLessThan(0.3);
      expect(hips.y).toBeGreaterThan(0.6);
    }
  });

  it('a shot whips the shoulder it hits (the controller records the hit, the ragdoll stays finite)', () => {
    const rd = new PedRagdolls('phone', () => 0);
    const p = ped(0);
    expect(rd.knock(p, fakeModel() as never, 0, -10, 0, 'shot', 1.45)).toBe(true);
    for (let i = 0; i < 60; i++) rd.step(DT, i * DT, undefined);
    expect(rd.modeOf(p)).toMatch(/active|resting/);
  });
});

describe('6.9.0 knockdowns: 6.6.1 timing unchanged on the active ragdoll', () => {
  function downFor(stun: number | null, knockAgainAt: number[] = []): number {
    const player = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    attachHumanoid(player);
    player.update(DT, 0, null);
    const kd = new PlayerKnockdown();
    player.triggerRagdoll(new THREE.Vector3(1, 0.45, 0), 6);
    if (stun !== null) kd.knock(stun);
    let t = 0;
    for (let i = 0; i < 60 * 10; i++) {
      t += DT;
      for (const at of knockAgainAt) if (Math.abs(t - at) < DT / 2) kd.knock(2);
      player.update(DT, t, null);
      if (kd.step(DT, player.ragdoll)) {
        player.standUp();
        return t;
      }
    }
    return Infinity;
  }
  it('a blast (2 s), the own car (2.5 s), a bike throw (1.6 s): up on time', () => {
    expect(downFor(2)).toBeCloseTo(2, 1);
    expect(downFor(2.5)).toBeCloseTo(2.5, 1);
    expect(downFor(1.6)).toBeCloseTo(1.6, 1);
  });
  it('a car hit (no stun given): up after the default', () => {
    expect(downFor(null)).toBeCloseTo(KNOCK_DEFAULT, 1);
  });
  it('the watchdog: never down longer than 4 s after the last knock', () => {
    expect(downFor(30)).toBeCloseTo(KNOCK_WATCHDOG, 1);
  });
});

function attachHumanoid(actor: CharacterActor) {
  const rig = buildHumanoidRig(humanoidDims());
  actor.attachSkinnedModel(rig.root, []);
  return rig;
}

describe('6.9.0: the 6.7.2 arrest still kneels', () => {
  it('after the door haul (a ragdoll, then up), the Arrested pose clip kneels: knees down, hands on the head', async () => {
    const buf = readFileSync(resolve(__dirname, '../examples/public/assets/curbside/player.glb'));
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const player = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    player.attachSkinnedModel(gltf.scene, gltf.animations);
    player.update(DT, 0, null);
    // The haul: thrown down on the active ragdoll, then back up.
    player.triggerRagdoll(new THREE.Vector3(1, 0.45, 0), 6);
    expect(player.activeRagdoll.config.mode).toBe('active');
    for (let i = 0; i < 90; i++) player.update(DT, i * DT, null);
    player.standUp();
    player.poseClip = 'Arrested';
    const idle = { moveX: 0, moveY: 0, cameraYaw: 0, sprint: false, jump: false };
    for (let i = 0; i < 150; i++) player.update(DT, 2 + i * DT, idle);
    gltf.scene.updateMatrixWorld(true);
    const p = (n: string) => new THREE.Vector3().setFromMatrixPosition(gltf.scene.getObjectByName(n)!.matrixWorld);
    expect(p('shinL').y).toBeLessThan(0.2);
    expect(p('handR').distanceTo(p('head'))).toBeLessThan(0.35);
  });
});

describe('6.9.0: a crowd body follows its ragdoll, then eases back into the clips', () => {
  it('CharacterModel.followRig: the bones take the ragdoll rig, the hand-back lies down and blends out', async () => {
    const { CharacterBatch } = await import('../src/kits/characters/index');
    const buf = readFileSync(resolve(__dirname, '../examples/public/assets/curbside/ped_stocky.glb'));
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const batch = new CharacterBatch('', 'ped_stocky');
    batch.useModel(gltf.scene, gltf.animations);
    const m = batch.create({});
    m.root.position.set(5, 0, 5);
    m.update(DT, 0);
    const rig = m.cloneRig()!;
    expect(rig).toBeTruthy();
    // The ragdoll lays it flat on its back, 2 m away.
    rig.position.set(7, 0.2, 5);
    rig.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    rig.getObjectByName('thighL')!.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.7);
    m.followRig(rig);
    expect(m.following).toBe(true);
    m.update(DT, 0, true, 2);
    const mine = (n: string) => (m as unknown as { rig: THREE.Object3D }).rig.getObjectByName(n)!;
    expect(mine('thighL').quaternion.angleTo(rig.getObjectByName('thighL')!.quaternion)).toBeLessThan(1e-6);
    // Instance space: the rig sits where the ragdoll is, relative to the model's root.
    expect((m as unknown as { rig: THREE.Object3D }).rig.position.x).toBeCloseTo(2, 5);
    // Handed back still down: no fresh fall, it lies (then gets up) and the rig eases home.
    m.followRig(null, 0.3);
    for (let i = 0; i < 30; i++) m.update(DT, 0, true, 0.6 - i * DT);
    const r = (m as unknown as { rig: THREE.Object3D }).rig;
    expect(r.position.length()).toBeLessThan(1e-6);
    expect(m.following).toBe(false);
  });
});
