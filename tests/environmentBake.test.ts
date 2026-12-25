/** The environment light in steps (`src/webgpu/game/environmentBake.ts`): the same passes as at once, in an order that works. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { EnvironmentBake } from '../src/webgpu/game/environmentBake';

interface Draw { target: THREE.RenderTarget | null; at: string; pixels: number; vertices: number; scene: boolean; clearsColor: boolean; step: number }

/** A renderer that notes what is drawn into what. */
function recorder() {
  const draws: Draw[] = [];
  const clears: unknown[] = [];
  let target: THREE.RenderTarget | null = null;
  const r = {
    autoClear: true, autoClearColor: true, autoClearDepth: true, step: 0,
    hasInitialized: () => true,
    getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    setRenderTarget: (t: THREE.RenderTarget | null) => void (target = t),
    getClearColor: (c: THREE.Color) => c.set(0),
    clear: () => clears.push(target),
    render: (o: THREE.Object3D) => {
      const v = target!.viewport;
      const range = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry.drawRange : null;
      const vertices = range ? Math.min(36, range.count) : 0;
      draws.push({ target, at: `${v.x},${v.y},${v.z}x${v.w}${range ? ` ${range.start}+${vertices}` : ''}`, pixels: (v.z * v.w * (range ? vertices : 36)) / 36, vertices, scene: (o as THREE.Scene).isScene === true, clearsColor: r.autoClear && r.autoClearColor, step: r.step });
    },
  };
  return { r, draws, clears, renderer: r as unknown as THREE.WebGPURenderer };
}

/** Where on the target each draw went, whatever share of it: three draws a level's six faces together. */
const area = (draws: Draw[]) => {
  const sum = new Map<string, number>();
  for (const d of draws) {
    const k = d.at.split(' ')[0];
    sum.set(k, (sum.get(k) ?? 0) + d.pixels);
  }
  return sum;
};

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

  it("draws every pixel three's own bake does, and no more", () => {
    // (The box three fills the background with is the one mesh that isn't a filter; the faces cover it.)
    const filters = (d: Draw[]) => area(d.filter((x) => !x.scene && x.vertices > 0 && !/^0,0,768x1024/.test(x.at)));
    expect([...filters(some.draws)].sort()).toEqual([...filters(whole.draws)].sort());
    expect(some.draws.filter((d) => d.scene).map((d) => d.at)).toEqual(whole.draws.filter((d) => d.scene).map((d) => d.at));
  });

  it('never does much in one step', () => {
    expect(steps).toBeGreaterThan(8);
    for (let s = 0; s < steps; s++) {
      const mine = some.draws.filter((d) => d.step === s);
      expect(mine.length, `step ${s}`).toBeGreaterThan(0);
      expect(mine.filter((d) => !d.scene && d.target !== bake.target).reduce((n, d) => n + d.pixels, 0), `step ${s}`).toBeLessThanOrEqual(17_000);
      expect(mine.filter((d) => d.scene).length, `step ${s}`).toBeLessThanOrEqual(1);
    }
  });

  it('copies a level back once all six faces of it are filtered: the copy reads over the edges', () => {
    const vertices = new Map<string, number>();
    for (const d of some.draws.filter((x) => !x.scene)) {
      const level = d.at.split(' ')[0];
      if (d.target === bake.target) expect([d.vertices, vertices.get(level)], level).toEqual([36, 36]);
      else vertices.set(level, (vertices.get(level) ?? 0) + d.vertices);
    }
    expect(vertices.size).toBe(10);
  });

  it('keeps what is there until it is drawn over: the light in use is this very picture', () => {
    expect(some.clears).toEqual([]);
    expect(some.draws.some((d) => d.target === bake.target && d.clearsColor)).toBe(false);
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
});
