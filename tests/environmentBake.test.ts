/** The environment light in steps (`src/webgpu/game/environmentBake.ts`): the same passes as at once, in an order that works. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EnvironmentBake } from '../src/webgpu/game/environmentBake';

interface Draw { target: THREE.RenderTarget | null; face: number; lod: number; scene: boolean; samples: number; looks: string; mips: boolean; step: number }

/** A renderer that notes what is drawn into what. */
function recorder() {
  const draws: Draw[] = [];
  const clears: unknown[] = [];
  let target: THREE.RenderTarget | null = null, face = 0, lod = 0;
  const r = {
    autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true, step: 0,
    coordinateSystem: THREE.WebGPUCoordinateSystem, xr: { enabled: false },
    hasInitialized: () => true,
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => lod,
    setRenderTarget: (t: THREE.RenderTarget | null, f = 0, l = 0) => void ([target, face, lod] = [t, f, l]),
    getClearColor: (c: THREE.Color) => c.set(0),
    clear: () => clears.push(target),
    render: (o: THREE.Object3D, camera: THREE.Camera) => {
      const scene = (o as THREE.Scene).isScene === true;
      // What three's filters take for a pixel: the first level one, the three roughest half a cube of 16 px a side.
      const samples = scene || lod === 0 ? 1 : lod > 2 ? 768 : 256;
      draws.push({ target, face, lod, scene, samples: (target!.width >> lod) ** 2 * samples, looks: camera.matrixWorld.elements.map((x) => x.toFixed(3)).join(), mips: target!.texture.mipmapsAutoUpdate, step: r.step });
    },
  };
  return { r, draws, clears, renderer: r as unknown as THREE.WebGPURenderer };
}

describe('the environment light in steps', () => {
  const whole = recorder();
  new THREE.PMREMGenerator(whole.renderer).fromScene(new THREE.Scene(), 0, 0.1, 5000);
  const some = recorder();
  const bake = new EnvironmentBake(some.renderer);
  const scene = new THREE.Scene();
  bake.start(scene);
  const steps = bake.pending;
  while (bake.pending) {
    bake.step();
    some.r.step++;
  }

  it("draws the faces and levels three's own bake does, each seen the same way, in the same order", () => {
    const list = (d: Draw[]) => d.map((x) => [x.scene, x.lod, x.face, x.looks]);
    expect(list(some.draws)).toEqual(list(whole.draws));
    expect(some.draws).toHaveLength(6 + 6 * 6);
  });

  it('never gives the graphics more in one step than a face of the first filtered level', () => {
    const of = Array.from({ length: steps }, (_, i) => some.draws.filter((d) => d.step === i));
    for (const s of of) {
      expect(s.length).toBeGreaterThan(0);
      expect(s.reduce((sum, d) => sum + d.samples, 0)).toBeLessThanOrEqual(128 * 128 * 256);
      if (s[0].scene) expect(s).toHaveLength(1);
    }
    // three's own, all of it in one: about nine such steps.
    expect(whole.draws.reduce((sum, d) => sum + d.samples, 0)).toBeGreaterThan(8 * 128 * 128 * 256);
  });

  it('makes the smaller levels of the scene once all six faces are there', () => {
    expect(some.draws.filter((d) => d.scene).map((d) => d.mips)).toEqual([false, false, false, false, false, true]);
  });

  it('keeps what is there until it is drawn over: the light in use is this very picture', () => {
    // The scene goes into the generator's own picture.
    expect(some.clears.includes(bake.target)).toBe(false);
    expect(some.draws.some((d) => d.target === bake.target && d.scene)).toBe(false);
  });

  it('puts the renderer back as it was after each step', () => {
    const t = new THREE.RenderTarget(4, 4);
    const { r, renderer } = recorder();
    r.setRenderTarget(t);
    const b = new EnvironmentBake(renderer);
    b.start(scene);
    while (b.pending) {
      b.step();
      expect([r.getRenderTarget(), r.autoClear, r.autoClearColor, r.autoClearDepth]).toEqual([t, true, true, true]);
    }
  });

  it('gives the GPU one step at a time, however many frames go by', async () => {
    const { draws, renderer } = recorder();
    const finish: (() => void)[] = [];
    const b = new EnvironmentBake(renderer, () => new Promise<void>((r) => finish.push(r)));
    b.start(scene);
    const all = b.pending;
    for (let frame = 0; frame < 5; frame++) b.turn();
    expect(b.pending).toBe(all - 1);
    const drawn = draws.length;
    finish.pop()!();
    await new Promise((r) => setTimeout(r, 0));
    b.turn();
    b.turn();
    expect(b.pending).toBe(all - 2);
    expect(draws.length).toBeGreaterThan(drawn);
  });

  it('bakes into the same target every time: another texture would rebuild every lit material', () => {
    const { renderer } = recorder();
    const b = new EnvironmentBake(renderer);
    b.start(scene);
    const first = b.target;
    b.step();
    b.bake(scene);
    expect(b.pending).toBe(0);
    b.start(scene);
    expect(b.target).toBe(first);
  });

  it('has the shaders of a new sky compiled beside the game first, drawing nothing and using up no step', async () => {
    const t = new THREE.RenderTarget(4, 4), { r, renderer } = recorder(), log: string[] = [], nothing = () => {};
    r.setRenderTarget(t);
    let compiled = nothing;
    const inside = r as unknown as Record<string, unknown>, mesh = new THREE.Mesh();
    Object.assign(inside, {
      _currentRenderContext: {}, _objects: { get: () => ({}) }, _nodes: { updateBefore: nothing, updateForRender: nothing, updateAfter: nothing },
      _geometries: { updateForRender: nothing }, _bindings: { updateForRender: nothing },
      _pipelines: { getForRender: (_: unknown, promises: Promise<unknown>[]) => { log.push('compile'); promises.push(new Promise<void>((done) => (compiled = done))); } },
      _renderObjectDirect: () => log.push('draw'),
      render: () => (inside._renderObjectDirect as (o: unknown) => void)(mesh),
    });
    const b = new EnvironmentBake(renderer);
    b.start(scene);
    const all = b.pending;
    let ready = false;
    const ahead = b.ahead().then(() => (ready = true));
    await Promise.resolve();
    expect([log, ready, b.pending, r.getRenderTarget()]).toEqual([['compile'], false, all, t]);
    compiled();
    await ahead;
    b.step();
    expect([log, b.pending]).toEqual([['compile', 'draw'], all - 1]);
  });
});
