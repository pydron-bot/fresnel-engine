/** The sky's light made before it is needed (`GameSky.prepareEnvironment`): never more of it at once than one step. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { GameSky } from '../src/webgpu/game/gameSky';

function rig() {
  let sun = new THREE.Vector3(0, 1, 0);
  const log: string[] = [], now = { left: 0, inWorld: false };
  const bake = {
    get pending() { return now.left; },
    start: () => { now.left = 5; log.push('start'); },
    step: () => { now.left--; log.push(now.inWorld ? 'step' : 'step in the wrong world'); },
    ahead: async () => { log.push(now.inWorld ? 'shaders' : 'shaders of the wrong world'); await null; log.push('compiled'); },
    turn: () => log.push('turn'),
    allocate: () => ({}),
  };
  const env = { texture: null as unknown, again: false, begin: () => ((env.texture ??= { sky: 1 }), {}), finish: () => log.push('finish') };
  const sky = Object.assign(Object.create(GameSky.prototype), {
    pipeline: { camera: { position: new THREE.Vector3(1, 2, 3) }, inWorld: (fn: () => unknown) => { now.inWorld = true; try { return fn(); } finally { now.inWorld = false; } } },
    scene: { environment: null }, env, envBake: bake, envSource: 'dome', envSunDir: new THREE.Vector3(0, -1, 0), sunDir: new THREE.Vector3(), envCos: Math.cos(0.05), envEye: new THREE.Vector3(),
    atmosphere: { sunDisc: { value: 1 } }, setEnvironmentSky() {}, time: 7, envHeld: false,
    update(this: { sunDir: THREE.Vector3; envHeld: boolean }) { this.sunDir.copy(sun); log.push(this.envHeld ? 'hour set' : 'baked at once'); },
  }) as unknown as Pick<GameSky, 'prepareEnvironment'> & { scene: { environment: unknown }; envHeld: boolean };
  return { sky, log, env, turn: (to: THREE.Vector3) => (sun = to) };
}

describe("the sky's light, a step at a time", () => {
  it('waits after every step but the last, and is in use when it is whole', async () => {
    const { sky, log, env } = rig();
    await sky.prepareEnvironment(async () => void log.push('wait'));
    expect(log).toEqual(['hour set', 'start', 'shaders', 'compiled', 'wait', 'step', 'wait', 'step', 'wait', 'step', 'wait', 'step', 'wait', 'step', 'finish']);
    expect(sky.scene.environment).toBe(env.texture);
    expect(sky.envHeld).toBe(false);
  });

  it('draws nothing into a world that was let go while its shaders compiled', async () => {
    const { sky, log } = rig();
    // (What waits for a town let go never goes on.)
    void sky.prepareEnvironment(() => new Promise(() => {}));
    await new Promise((r) => setTimeout(r));
    expect(log).toEqual(['hour set', 'start', 'shaders', 'compiled']);
  });

  it('is made again for another hour, and not for the same one', async () => {
    const { sky, log, turn } = rig();
    await sky.prepareEnvironment(async () => {});
    log.length = 0;
    await sky.prepareEnvironment(async () => {});
    expect(log).toEqual(['hour set']);
    // The hour is set first: looked at before that, the light would be the last hour's, and made at once a moment later.
    turn(new THREE.Vector3(1, 0.2, 0).normalize());
    await sky.prepareEnvironment(async () => {});
    expect(log.filter((l) => l === 'step')).toHaveLength(5);
  });
});
