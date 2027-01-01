import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { bookOf, NO_FLOAT_FILTER, ShaderAhead, type NotedPipeline } from '../src/webgpu/core/shaderBook';
import { sharedPipelinesOf, type PipelineDevice } from '../src/webgpu/core/sharedPipelines';
import { nearestFirst, QUIET_TITLE_MS, RoadShaders } from '../examples/curbside-city/roadShaders';

/** A GPU that notes what it compiles, and is done with it when told. */
function gpu(refuse = '') {
  const compiled: string[] = [];
  const waiting: (() => void)[] = [];
  const device = {
    createShaderModule: (d: { code: string }) => ({ code: d.code }),
    createBindGroupLayout: (d: { entries: Iterable<object> }) => ({ entries: [...d.entries] }),
    createPipelineLayout: (d: { bindGroupLayouts: Iterable<object> }) => ({ groups: [...d.bindGroupLayouts] }),
    createRenderPipeline: (d: { vertex: { module: object } }) => { compiled.push((d.vertex.module as { code: string }).code); return {}; },
    createRenderPipelineAsync: (d: { vertex: { module: object } }) => new Promise<object>((resolve, reject) => {
      const { code } = d.vertex.module as { code: string };
      compiled.push(code);
      waiting.push(() => (code === refuse ? reject(new Error('no')) : resolve({ code })));
    }),
  } as unknown as PipelineDevice;
  const renderer = { backend: { device } } as unknown as THREE.WebGPURenderer;
  const finish = async () => { for (let n = 0; n < 20; n++) { waiting.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r)); } };
  return { device, renderer, compiled, finish, flush: () => waiting.splice(0).forEach((f) => f()) };
}
const entry = { binding: 0, visibility: 2, buffer: {} };
const noted = (vertex: string, format = 'rgba16float'): NotedPipeline => ({ vertex, fragment: `lit\n${vertex}`, groups: [[entry]], state: { layout: 0, vertex: { module: 0, entryPoint: 'main' }, fragment: { module: 0, targets: [{ format }] } } });
/** As three asks for it: modules and layouts of its own. */
const ask = (device: PipelineDevice, vertex: string, format = 'rgba16float') => device.createRenderPipelineAsync({
  label: 'a material', layout: device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ entries: [entry] })] }),
  vertex: { module: device.createShaderModule({ code: vertex }), entryPoint: 'main' }, fragment: { module: device.createShaderModule({ code: `lit\n${vertex}` }), targets: [{ format }] },
});

describe('the shader book', () => {
  it('writes every line and every pipeline once, the longest shader first', () => {
    const book = bookOf({ a: [noted('x'), noted('long\nx')], b: [noted('x'), noted('x', 'rgba8unorm')] });
    expect(book.lines).toEqual(['x', 'lit', 'long']);
    expect(book.pipelines).toHaveLength(3);
    expect(book.levels).toEqual({ a: [1, 0], b: [0, 2] });
  });

  it('compiles a page once, and gives it to whoever writes the same shader later', async () => {
    const { device, renderer, compiled, finish } = gpu();
    const ahead = ShaderAhead.of(renderer, JSON.parse(JSON.stringify(bookOf({ a: [noted('x')], b: [noted('x'), noted('y')] }))))!;
    const all = ahead.all(['a', 'b']);
    // Asked for while it is still being compiled, and after.
    const early = ask(device, 'x');
    await finish();
    await all;
    expect(await ask(device, 'x')).toBe(await early);
    expect(compiled).toEqual(['x', 'y']);
    expect(ahead).toMatchObject({ made: 2, failed: 0, taken: 1, busy: 0 });
    // Another state is another pipeline.
    void ask(device, 'x', 'rgba8unorm');
    expect(compiled).toEqual(['x', 'y', 'x']);
    expect(ahead.next(['a', 'b'])).toBeNull();
  });

  it('passes over a page the device does not take', async () => {
    const { device, renderer, finish } = gpu('x');
    const ahead = ShaderAhead.of(renderer, bookOf({ a: [noted('x'), noted('y')] }))!;
    const all = ahead.all(['a']);
    await finish();
    await all;
    expect(ahead).toMatchObject({ made: 1, failed: 1 });
    // The material that needs it asks anew.
    const again = ask(device, 'x');
    again.catch(() => {});
    await finish();
    await expect(again).rejects.toThrow('no');
  });

  it('takes the pages written for a GPU like this one', async () => {
    for (const filters of [true, false]) {
      const { device, renderer, compiled, finish } = gpu();
      Object.assign(device, { features: new Set(filters ? ['float32-filterable'] : []) });
      const ahead = ShaderAhead.of(renderer, bookOf({ a: [noted('x')], [`a${NO_FLOAT_FILTER}`]: [noted('y')], b: [noted('z')] }))!;
      void ahead.all(['a', 'b']);
      await finish();
      expect(compiled).toEqual([filters ? 'x' : 'y', 'z']);
    }
  });

  it('can leave out what another level needs as well', async () => {
    const { renderer, compiled, finish } = gpu(), ahead = ShaderAhead.of(renderer, bookOf({ a: [noted('x'), noted('y')], b: [noted('y'), noted('z')] }))!;
    void ahead.next(['b'], 'a');
    expect(ahead.next(['b'], 'a')).toBeNull();
    await finish();
    expect(compiled).toEqual(['z']);
    expect(ahead.left(['b'])).toBe(1);
  });

  it('has nothing to do on WebGL 2', () => {
    expect(ShaderAhead.of({ backend: {} } as THREE.WebGPURenderer, bookOf({}))).toBeNull();
    expect(sharedPipelinesOf({ backend: {} } as THREE.WebGPURenderer)).toBeNull();
  });
});

describe('RoadShaders', () => {
  it('asks for a book only where one has been written', () => {
    const asked: string[] = [];
    for (const tier of ['low', 'medium', 'high', 'ultra', 'phone']) new RoadShaders({ fetch: async (url) => (asked.push(url), null), now: () => 0, later: () => {} }).open(tier);
    expect(asked).toEqual(['shaders/phone.json']);
  });

  it('goes to the towns by how many roads away they are', () => {
    expect(nearestFirst('city')).toEqual(['city', 'sterling', 'lowkey', 'palmera', 'northridge', 'northpass']);
    expect(nearestFirst('testlake')).toEqual(['testlake']);
    expect(nearestFirst('made-in-studio')).toEqual(['made-in-studio']);
  });

  async function started(use: boolean) {
    const g = gpu(), timers: (() => void)[] = [];
    let now = 0;
    const book = bookOf({ city: [noted('c')], sterling: [noted('s')], lowkey: [noted('l')], palmera: [noted('p')] });
    const road = new RoadShaders({ fetch: async () => book, now: () => now, later: (fn) => void timers.push(fn) });
    road.open('phone');
    const begun = road.begin(g.renderer, 'city');
    await new Promise((r) => setTimeout(r));
    if (use) void ask(g.device, 'c');
    const tick = async (ms: number) => { now += ms; timers.splice(0).forEach((f) => f()); await g.finish(); };
    return { ...g, road, begun, tick, timers };
  }

  it('compiles this town and its neighbours while loading, and the rest only while nothing moves or is touched', async () => {
    const { road, begun, compiled, finish, tick } = await started(true);
    await finish();
    await begun;
    // The town's own first: the loading screen waits for them.
    expect(compiled).toEqual(['c', 's', 'l']);
    let still = false;
    road.idle(() => 'city', () => still);
    await tick(5000);
    expect(compiled).toHaveLength(3);
    still = true;
    road.touch();
    await tick(1000);
    expect(compiled).toHaveLength(3);
    await tick(1000);
    expect(compiled).toEqual(['c', 's', 'l', 'p']);
    expect(road.told).toMatchObject({ loading: 3, idle: 1, fits: 1, near: 0, left: 0 });
  });

  it('goes on at the title too, once nobody has touched it for a while', async () => {
    const { road, begun, compiled, finish, tick } = await started(true);
    await finish();
    await begun;
    road.idle(() => 'city', () => true, () => QUIET_TITLE_MS);
    await tick(3500);
    expect(compiled).toHaveLength(3);
    await tick(1500);
    expect(compiled).toEqual(['c', 's', 'l', 'p']);
  });

  it('puts a book away that this town had no use for', async () => {
    const { road, begun, compiled, finish, tick, timers } = await started(false);
    await finish();
    await begun;
    road.idle(() => 'city', () => true);
    await tick(5000);
    expect(compiled).toHaveLength(3);
    expect(timers).toHaveLength(0);
  });

  /** As on a phone: four at once, each taking `each` ms of its clock. */
  function phone(each: number) {
    const g = gpu(), timers: { fn: () => void; at: number }[] = [];
    let now = 0;
    const book = bookOf({ city: ['c1', 'c2', 'c3', 'c4', 'c5'].map((c) => noted(c)), sterling: [noted('s1'), noted('s2')], lowkey: [noted('l1'), noted('l2')] });
    const road = new RoadShaders({ fetch: async () => book, now: () => now, later: (fn, ms) => void timers.push({ fn, at: now + ms }) });
    road.open('phone');
    const begun = road.begin(g.renderer, 'city', { together: 4 });
    /** `n` times `each` ms, at the end of which what was being compiled is done. */
    const pass = async (n: number) => {
      for (; n > 0; n--) {
        for (const end = now + each; now < end; now += 50) {
          for (const t of timers.splice(0)) if (t.at <= now) t.fn(); else timers.push(t);
          await new Promise((r) => setTimeout(r));
        }
        g.flush();
        await new Promise((r) => setTimeout(r));
      }
    };
    return { ...g, road, begun, pass };
  }

  it('compiles only what the town itself needs beside its warm-up', async () => {
    const { road, compiled, pass } = phone(1000);
    road.warm(true);
    await pass(3);
    expect(compiled).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    road.warm(false);
    await pass(1);
    expect(compiled.slice(5)).toEqual(['s1', 's2', 'l1', 'l2']);
  });

  it('has the first road ready before the town is shown, and the other neighbours where they come fast', async () => {
    for (const [each, ready] of [[1000, ['s1', 's2']], [100, ['s1', 's2', 'l1', 'l2']]] as const) {
      const { road, compiled, pass } = phone(each);
      road.warm(true);
      await pass(3);
      road.warm(false);
      let shown = false;
      void road.finish().then(() => (shown = true));
      await pass(1);
      if (each === 100) await pass(2);
      else await pass(1);
      expect(shown, `${each} ms each`).toBe(true);
      expect(compiled.slice(5, 5 + ready.length)).toEqual(ready);
    }
  });

  it('does not wait for the road longer than twelve seconds', async () => {
    const { road, pass } = phone(20_000);
    let shown = false;
    void road.finish().then(() => (shown = true));
    await pass(1);
    expect(shown).toBe(true);
  });

  it('begins nothing while it is held, and goes on afterwards', async () => {
    const { road, compiled, pass } = phone(100);
    await pass(0);
    await new Promise((r) => setTimeout(r));
    const before = compiled.length;
    let held = false;
    void road.hold().then(() => (held = true));
    await new Promise((r) => setTimeout(r));
    expect(held).toBe(false);
    await pass(3);
    expect(held).toBe(true);
    expect(compiled).toHaveLength(before);
    road.release();
    await pass(4);
    expect(compiled).toHaveLength(9);
  });
});
