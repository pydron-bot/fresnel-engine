/**
 * The fire volume in its late layer and in Curbside, without a GPU: the solver (`FireSimulation`) is a stand-in that
 * holds bricks while something burns, everything around it is the real thing.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';

const solver = vi.hoisted(() => ({ made: [] as { mesh: { visible: boolean }; steps: number; trims: number; limited: boolean; gone: boolean; bursts: number[]; radii: number[]; bricks: boolean; voxelSize: number; maxVoxels: number; thinning: number; load: number; resets: number; readonly vacant: boolean }[], wait: null as Promise<void> | null, atOnce: undefined as number | undefined }));

vi.mock('../src/experimental/fireVolume/library/FireSimulation', async () => {
  const { Object3D, Mesh } = await import('three/webgpu');
  class FireSimulation extends Object3D {
    mesh = new Mesh();
    steps = 0;
    trims = 0;
    limited = false;
    gone = false;
    bursts: number[] = [];
    radii: number[] = [];
    bricks = false;
    useF16 = false;
    sliceRectFraction = 0;
    sliceBytes = 0;
    private emitters = 0;
    voxelSize: number;
    thinning = 0;
    readonly backlog = 0;
    load = 0;
    resets = 0;
    maxVoxels: number;
    constructor(options: { voxelSize: number; grid: { maxVoxels: number } }) {
      super();
      this.maxVoxels = options.grid.maxVoxels;
      this.voxelSize = options.voxelSize;
      this.mesh.visible = false;
      this.add(this.mesh);
      solver.made.push(this);
    }
    async initialize(_: unknown, atOnce?: number) { solver.atOnce = atOnce; await solver.wait; }
    addForce() { return { configure() {} }; }
    addExplosion() {
      let radius = 0;
      return { configure: (o: { radius: number }) => { radius = o.radius; }, trigger: () => { this.bursts.push(radius); this.bricks = true; } };
    }
    addFire() {
      this.emitters++;
      return { object: new Object3D(), configure: (o: { shape?: { radius: number } }) => { if (o.shape) this.radii.push(o.shape.radius); }, remove: () => { this.emitters--; } };
    }
    configure() {}
    setExternalLighting() {}
    setFog() {}
    ensurePrewarmBindings() {}
    update() { this.steps++; this.mesh.visible = this.bricks || this.emitters > 0; }
    reset() { this.bricks = false; this.mesh.visible = false; this.resets++; }
    get vacant() { return !this.mesh.visible && !this.bricks && !this.emitters; }
    resize(v: number, most: number) { if (!this.vacant) throw new Error('resized while it burns'); this.voxelSize = v; this.maxVoxels = most; }
    reserve() {}
    thin(d: number) { this.thinning = d; }
    trim() { this.trims++; }
    get volumeMesh() { return this.mesh; }
    get hasActiveBricks() { return this.mesh.visible; }
    get gridLimited() { return this.limited; }
    get stats() { return { activeVoxels: 0, gridLimited: this.limited, estimatedMemoryBytes: 0, droppedTime: 0, simulationTime: 0 }; }
    dispose() { this.gone = true; this.removeFromParent(); }
  }
  return { FireSimulation };
});

import { EffectsSystem } from '../src/index';
import { DynamicFlashLights } from '../src/webgpu/stylized/flashLights';
import { FireVolume, FIRE_VOLUME_BURST_SECONDS } from '../src/experimental/fireVolume/fireVolume';
import { CurbsideFx, VolumeFireLight, type FxCarRates } from '../examples/curbside-city/curbsideFx';

const DT = 1 / 60;
const camera = new THREE.PerspectiveCamera(50, 1.6, 0.1, 500);
camera.position.set(0, 3, 10);
camera.updateMatrixWorld();

function fakeRenderer() {
  let lose!: (info: { message: string }) => void;
  const lost = new Promise<{ message: string }>((resolve) => { lose = resolve; });
  const renderer = { backend: { isWebGPUBackend: true, device: { features: new Set(['texture-formats-tier1']), lost } } } as unknown as THREE.WebGPURenderer;
  return { renderer, lose };
}

const BURNING: FxCarRates = { smoke: 20, smokeSize: 1, fire: 42, glow: 1, embers: 0 };
const sun = new THREE.Vector3(0.4, 0.8, 0.3), white = new THREE.Color(1, 1, 1);
const frame = (fx: CurbsideFx, dt = DT) => fx.frame(dt, camera, sun, white, white, 0, 1, 0, 0);

async function curbside(lights: VolumeFireLight | null = null) {
  const fx = new CurbsideFx('ultra');
  expect(await fx.loadFireVolume(fakeRenderer().renderer, lights, camera)).toBe(true);
  frame(fx);
  return { fx, sim: solver.made.at(-1)! };
}

beforeEach(() => { solver.made.length = 0; solver.wait = null; });

describe('the volume in its late layer', () => {
  it('is drawn in the warm-up, and switches the late pass on while it burns', async () => {
    const fx = new EffectsSystem({ tier: 'ultra' });
    const vol = (await FireVolume.create({ renderer: fakeRenderer().renderer, lateLayer: fx }))!;
    const [sim] = solver.made;
    fx.update(DT, camera);
    expect(fx.active).toBe(false);
    const undo = fx.forPrewarm();
    expect(sim.mesh.visible).toBe(true);
    undo();
    expect(sim.mesh.visible).toBe(false);

    vol.start(0, 0, 0, {});
    fx.update(DT, camera); // The layer burns it on.
    expect(sim.steps).toBe(1);
    expect(fx.active).toBe(true);
    fx.dispose();
    expect(sim.gone).toBe(true);
    expect(fx.active).toBe(false);
  });

  it('leaves the layer when it is disposed alone, and when the device is lost', async () => {
    const fx = new EffectsSystem({ tier: 'ultra' });
    const { renderer, lose } = fakeRenderer();
    const why: string[] = [];
    const vol = (await FireVolume.create({ renderer, lateLayer: fx, onDeviceLost: (m) => why.push(m) }))!;
    vol.start(0, 0, 0, {});
    fx.update(DT, camera);
    lose({ message: 'gone' });
    await new Promise((r) => setTimeout(r));
    expect(why).toEqual(['gone']);
    expect(solver.made[0].gone).toBe(true);
    expect(fx.active).toBe(false);
    expect(vol.start(0, 0, 0)).toBe(-1);
    expect(vol.canTrigger).toBe(false);
  });

  it('is not kept in memory by the device after it is disposed', async () => {
    setFlagsFromString('--expose-gc');
    const gc = runInNewContext('gc') as () => void;
    const { renderer } = fakeRenderer();
    const make = async (): Promise<WeakRef<object>> => {
      const town = { big: new Array(1000).fill(0) };
      const vol = (await FireVolume.create({ renderer, lights: { pulse: () => void town.big, frameLight() {} }, onDeviceLost: () => void town }))!;
      vol.dispose();
      return new WeakRef(town);
    };
    const town = await make();
    solver.made.length = 0;
    for (let i = 0; i < 5 && town.deref(); i++) {
      await new Promise((r) => setTimeout(r, 5));
      gc();
    }
    expect(town.deref()).toBeUndefined();
    expect(renderer.backend).toBeTruthy();
  });

  it('refuses a blast it has no voxels for, and takes the next when there is room', async () => {
    const vol = (await FireVolume.create({ renderer: fakeRenderer().renderer }))!;
    const [sim] = solver.made;
    expect(vol.trigger(0, 0, 0, { scale: 100 })).toBeGreaterThan(0);
    expect(sim.bursts).toEqual([16]);
    vol.update(1, camera);
    expect(vol.trigger(0, 0, 0)).toBe(-1);
    vol.update(FIRE_VOLUME_BURST_SECONDS - 1, camera);
    sim.limited = true;
    expect(vol.trigger(0, 0, 0)).toBe(-1);
    sim.limited = false;
    expect(vol.trigger(0, 0, 0)).toBeGreaterThan(0);
  });

  it('gives the screen-sized memory back once, a while after the last fire', async () => {
    const vol = (await FireVolume.create({ renderer: fakeRenderer().renderer }))!;
    const [sim] = solver.made;
    for (let i = 0; i < 20; i++) vol.update(1, camera);
    expect(sim.trims).toBe(0); // Nothing burned yet.
    const h = vol.start(0, 0, 0, { fadeSeconds: 0.05 });
    vol.update(DT, camera);
    vol.stop(h);
    for (let i = 0; i < 9; i++) vol.update(1, camera);
    expect(sim.trims).toBe(0);
    for (let i = 0; i < 20; i++) vol.update(1, camera);
    expect(sim.trims).toBe(1);
  });
});

describe('the volume and how far away it is', () => {
  const at = (z: number) => {
    const c = new THREE.PerspectiveCamera(50, 1.6, 0.1, 500);
    c.position.set(0, 0, z);
    c.updateMatrixWorld();
    return c;
  };
  const make = async (fallback: EffectsSystem | null = null) => {
    const vol = (await FireVolume.create({ renderer: fakeRenderer().renderer, voxelSize: 0.1, fallback: fallback?.fires }))!;
    return { vol, sim: solver.made.at(-1)! };
  };
  const run = (vol: FireVolume, c: THREE.Camera, seconds: number) => { for (let i = 0; i < seconds * 60; i++) vol.update(DT, c); };

  it('leaves a distant fire to the particles and never works out a voxel for it', async () => {
    const fx = new EffectsSystem({ tier: 'ultra' });
    const { vol, sim } = await make(fx);
    const h = vol.start(0, 0, 0, {});
    run(vol, at(80), 3);
    expect(vol.hasVolume(h)).toBe(false);
    expect(vol.stats()).toMatchObject({ volumetricFires: 0, fallbackFires: 1 });
    expect([sim.steps, sim.radii.length]).toEqual([0, 0]);
    // One comes closer: both burn for a moment, then the volume alone; and back again, but not at the very same place.
    run(vol, at(39), 0.4);
    expect(vol.stats()).toMatchObject({ volumetricFires: 1, fallbackFires: 0 });
    expect(fx.fires.active).toBe(1);
    run(vol, at(44), 3);
    expect(vol.hasVolume(h)).toBe(true);
    run(vol, at(50), 0.4);
    expect(vol.stats()).toMatchObject({ volumetricFires: 0, fallbackFires: 1 });
    expect(sim.vacant).toBe(false); // It still dies down.
    run(vol, at(50), 1);
    expect(sim.vacant).toBe(true);
  });

  it('takes larger voxels further off, and fewer, and a zoomed camera counts as near', async () => {
    for (const [z, fov, size, most] of [[10, 50, 0.1, 128_000], [30, 50, 0.15, 56_888], [38, 20, 0.1, 128_000]]) {
      const { vol, sim } = await make();
      const c = at(z);
      c.fov = fov;
      vol.start(0, 0, 0, {});
      run(vol, c, 0.1);
      expect(sim.voxelSize).toBeCloseTo(size);
      expect(sim.maxVoxels).toBe(most);
    }
    const { vol, sim } = await make();
    vol.update(DT, at(30));
    expect(vol.trigger(0, 0, 0)).toBeGreaterThan(0);
    expect(sim.voxelSize).toBeCloseTo(0.15);
    vol.update(DT, at(61));
    vol.clear();
    expect(vol.trigger(0, 0, 0)).toBe(-1);
    // Before the first update, too, once it is made ready to draw.
    const early = await make();
    early.vol.ensurePrewarmBindings(at(61));
    expect(early.vol.trigger(0, 0, 0)).toBe(-1);
  });

  it('keeps the voxels of a fire that burns, wherever one goes: the next has its own', async () => {
    const { vol, sim } = await make();
    const h = vol.start(0, 0, 0, { fadeSeconds: 0.1 });
    for (const z of [30, 8, 30]) {
      run(vol, at(z), 2);
      expect(vol.stats().volumetricFires).toBe(1);
      expect(sim.voxelSize).toBeCloseTo(0.15);
    }
    vol.stop(h);
    run(vol, at(8), 1);
    vol.start(0, 0, 0, {});
    run(vol, at(8), 0.1);
    expect(sim.voxelSize).toBeCloseTo(0.1);
  });

  it('thins the smoke of a fire as the voxels fill, but not while a blast needs them', async () => {
    const { vol, sim } = await make();
    vol.start(0, 0, 0, {});
    run(vol, at(10), 0.1);
    expect(sim.thinning).toBe(0);
    sim.load = 0.7;
    run(vol, at(10), 0.1);
    expect(sim.thinning).toBeGreaterThan(0.5);
    vol.trigger(0, 0, 0);
    run(vol, at(10), 0.1);
    expect(sim.thinning).toBe(0);
    run(vol, at(10), FIRE_VOLUME_BURST_SECONDS);
    expect(sim.thinning).toBeGreaterThan(0.5);
  });

  it('gives a blast close by its fine voxels at once, though a distant fire burns in coarse ones', async () => {
    const { vol, sim } = await make();
    vol.start(0, 0, 0, {});
    run(vol, at(38), 1);
    expect(sim.voxelSize).toBeCloseTo(0.15);
    sim.limited = true; // The fire has filled them.
    expect(vol.trigger(0, 0, 2)).toBe(-1); // Far away, no room.
    expect(vol.trigger(0, 0, 30)).toBeGreaterThan(0);
    expect(sim.voxelSize).toBeCloseTo(0.1);
    run(vol, at(38), 0.1);
    expect(vol.stats().volumetricFires).toBe(1);
  });
});

describe('the volume in Curbside', () => {
  it('is let go when another level or town was picked while it loaded', async () => {
    let ready!: () => void;
    solver.wait = new Promise((r) => { ready = r; });
    const fx = new CurbsideFx('ultra');
    const loading = fx.loadFireVolume(fakeRenderer().renderer, null, camera);
    await vi.waitFor(() => expect(solver.made).toHaveLength(1));
    fx.dispose();
    ready();
    expect(await loading).toBe(false);
    expect(solver.made[0].gone).toBe(true);
    expect(fx.volumeStats()).toBeNull();
  });

  it('comes beside the game on a level picked in play: every fire is sprites until all of it is compiled', async () => {
    const fx = new CurbsideFx('ultra');
    const loading = fx.loadFireVolume(fakeRenderer().renderer, null, camera, true);
    expect(fx.loadFireVolume(fakeRenderer().renderer, null, camera, true)).toBe(loading); // (Asked for once more: the same one.)
    // Its programs are there; what it is drawn with isn't yet, until a frame has asked for it and the graphics have it.
    let ask: ReturnType<typeof fx.system.takeCompileAhead> = null;
    await vi.waitFor(() => { ask = fx.system.takeCompileAhead(); expect(ask).not.toBeNull(); });
    expect(solver.atOnce).toBe(2);
    const burn = () => { frame(fx); fx.carFire(fx, 0, 0, 0, BURNING, false, true, DT); fx.endCarFires(); };
    for (let i = 0; i < 3; i++) burn();
    expect(fx.volumeStats()).toBeNull();
    expect(fx.system.flipbooks!.activeCount).toBeGreaterThan(0);
    expect(fx.system.takeCompileAhead()).toBeNull(); // (Asked of one frame only.)
    let compiled!: () => void;
    ask!(new Promise((r) => { compiled = r; }));
    await new Promise((r) => setTimeout(r));
    expect(fx.volumeStats()).toBeNull();
    compiled();
    expect(await loading).toBe(true);
    for (let i = 0; i < 3; i++) burn();
    expect(fx.volumeStats()!.volumetricFires).toBe(1);
  });

  it('leaves no light in the street when its level goes while a car burns', async () => {
    const flashes = new DynamicFlashLights();
    const light = new VolumeFireLight(flashes);
    const { fx } = await curbside(light);
    for (let i = 0; i < 6; i++) { fx.carFire(fx, 0, 0, 0, BURNING, false, true, DT); fx.endCarFires(); frame(fx); }
    const add = vi.spyOn(flashes, 'addFrameLight');
    light.step();
    expect(add).toHaveBeenCalled();
    add.mockClear();
    fx.dispose();
    light.step();
    expect(add).not.toHaveBeenCalled();
  });

  it('is let go, and nobody waits on, when the level is changed again before a frame compiled it', async () => {
    const fx = new CurbsideFx('ultra');
    const loading = fx.loadFireVolume(fakeRenderer().renderer, null, camera, true);
    await vi.waitFor(() => expect(solver.made).toHaveLength(1));
    await new Promise((r) => setTimeout(r));
    fx.dispose();
    expect(await loading).toBe(false);
    expect(solver.made[0].gone).toBe(true);
  });

  it.each([30, 45, 60, 90, 144])('lights the street the same in every step at %i frames a second', async (fps) => {
    const flashes = new DynamicFlashLights();
    flashes.reduceMotion = true;
    const light = new VolumeFireLight(flashes);
    const { fx } = await curbside(light);
    const seen: number[] = [];
    let owed = 0;
    for (let i = 0; i < fps; i++) {
      for (owed += 1 / fps; owed >= DT; owed -= DT) {
        fx.carFire(fx, 0, 0, 0, BURNING, false, true, DT);
        fx.endCarFires();
        light.step();
        flashes.update(camera, DT, 0);
        seen.push(flashes.activeSlots);
      }
      frame(fx, 1 / fps);
    }
    expect(new Set(seen.slice(4))).toEqual(new Set([1]));
    // A pause: frames, but no steps.
    for (let i = 0; i < 30; i++) frame(fx, 0);
    light.step();
    flashes.update(camera, DT, 0);
    expect(flashes.activeSlots).toBe(1);
  });

  it('burns the car that is not the volume as every other tier does, and hands over when it changes', async () => {
    const { fx } = await curbside();
    const a = {}, b = {};
    const step = (ax: number, bx: number) => {
      fx.carFire(a, ax, 0, 0, BURNING, false, true, DT);
      fx.carFire(b, bx, 0, 0, BURNING, false, true, DT);
      fx.endCarFires();
      frame(fx);
    };
    for (let i = 0; i < 60; i++) step(0, 30);
    expect(fx.volumeStats()).toMatchObject({ activeFires: 2, volumetricFires: 1, fallbackFires: 0 });
    expect(fx.system.flipbooks!.activeCount).toBe(1);
    expect(fx.system.fires.active).toBe(1); // Its haze and embers, no procedural flames.
    for (let i = 0; i < 240; i++) step(30, 0);
    expect(fx.volumeStats()!.volumetricFires).toBe(1);
    expect(fx.system.flipbooks!.activeCount).toBe(1);
    expect(fx.system.fires.active).toBe(1);
  });

  it('burns a car 80 m away with the sprites of every other tier, and takes nothing for it', async () => {
    const { fx, sim } = await curbside();
    const car = {};
    const drive = (from: number, to: number, seconds: number, each = () => {}) => {
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps; i++) {
        fx.carFire(car, 0, 0, camera.position.z - (from + ((to - from) * i) / steps), BURNING, false, true, DT);
        fx.endCarFires();
        frame(fx);
        each();
      }
    };
    drive(80, 80, 3);
    expect([sim.steps, sim.radii.length]).toEqual([0, 0]);
    expect(fx.volumeStats()).toMatchObject({ volumetricFires: 0 });
    expect([fx.system.flipbooks!.activeCount, fx.system.fires.active]).toEqual([1, 1]);
    // On the way there something burns in every frame, and they change over once.
    let both = 0, changes = 0, was = false;
    drive(80, 30, 5, () => {
      const volume = fx.volumeStats()!.volumetricFires > 0, sprites = fx.system.flipbooks!.activeCount > 0;
      expect(volume || sprites).toBe(true);
      if (volume && sprites) both++;
      if (volume !== was) changes++;
      was = volume;
    });
    expect(changes).toBe(1);
    expect(both).toBeGreaterThan(40);
    drive(30, 30, 1);
    expect(fx.system.flipbooks!.activeCount).toBe(0);
  });

  it('grows the fire with the car once it has blown up, and sizes a blast once', async () => {
    const { fx, sim } = await curbside();
    const car = {};
    const step = (wreck: boolean) => {
      fx.carFire(car, 0, 0, 0, BURNING, wreck, true, DT);
      fx.endCarFires();
      frame(fx);
    };
    step(false);
    step(false);
    expect(Math.max(...sim.radii)).toBeCloseTo(1.9 * 0.44);
    step(true);
    step(true);
    expect(Math.max(...sim.radii)).toBeCloseTo(3.2 * 0.44);
    fx.blast('grenade', 0, 0, 0, 5);
    expect(sim.bursts[0]).toBeCloseTo((1.5 * 5) / 9);
  });

  it('draws a second blast right after the first, and a distant one, with the whole sprites', async () => {
    const { fx, sim } = await curbside();
    const sprites = vi.spyOn(fx.system.explosions, 'spawn');
    fx.carExplosion(0, 0, 0, 0xffffff, 0);
    expect(sim.bursts).toHaveLength(1);
    expect(sprites.mock.lastCall![3]).toMatchObject({ smokeSeconds: 0 });
    for (let i = 0; i < 60; i++) frame(fx);
    fx.carExplosion(4, 0, 0, 0xffffff, 0);
    expect(sim.bursts).toHaveLength(1);
    expect(sprites.mock.lastCall![3]).toMatchObject({ smokeSeconds: 12 });
    for (let i = 0; i < 300; i++) frame(fx);
    fx.carExplosion(200, 0, 0, 0xffffff, 0);
    expect(sim.bursts).toHaveLength(1);
    expect(sprites.mock.lastCall![3]).toMatchObject({ smokeSeconds: 12 });
    fx.carExplosion(8, 0, 0, 0xffffff, 0);
    expect(sim.bursts).toHaveLength(2);
    // Through a wide lens 50 m look like 70: the volume leaves that blast to the sprites, and it isn't half of either.
    for (let i = 0; i < 300; i++) frame(fx);
    const fov = camera.fov;
    camera.fov = 66;
    frame(fx);
    fx.carExplosion(0, 0, camera.position.z - 50, 0xffffff, 0);
    camera.fov = fov;
    expect(sim.bursts).toHaveLength(2);
    expect(sprites.mock.lastCall![3]).toMatchObject({ smokeSeconds: 12 });
  });

  it('goes back to the sprites while the governor holds something back, and returns after a calm time', async () => {
    const { fx, sim } = await curbside();
    const car = {};
    const play = (seconds: number, strained: boolean) => {
      for (let i = 0; i < seconds * 60; i++) {
        fx.carFire(car, 0, 0, 0, BURNING, false, true, DT);
        fx.endCarFires();
        fx.ease(strained, DT);
        frame(fx);
      }
    };
    play(1, false);
    expect(fx.volumeStats()!.volumetricFires).toBe(1);
    expect(fx.system.flipbooks!.activeCount).toBe(0);
    play(4, true);
    expect(fx.volumeStats()!.volumetricFires).toBe(0);
    expect(fx.system.flipbooks!.activeCount).toBe(1);
    fx.carExplosion(0, 0, 0, 0xffffff, 0);
    expect(sim.bursts).toHaveLength(0);
    play(19, false);
    expect(fx.volumeStats()!.volumetricFires).toBe(0);
    play(2, false);
    expect(fx.volumeStats()!.volumetricFires).toBe(1);
    // Too soon: the next time it waits longer.
    play(4, true);
    play(30, false);
    expect(fx.volumeStats()!.volumetricFires).toBe(0);
    play(11, false);
    expect(fx.volumeStats()!.volumetricFires).toBe(1);
  });
});
