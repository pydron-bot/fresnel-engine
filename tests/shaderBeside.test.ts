import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { ShaderBeside, type BesideAnswer, type BesideDevice, type BesideWorker, type PlainPipeline } from '../src/webgpu/core/shaderBeside';
import { sharedPipelinesOf, type PipelineDevice } from '../src/webgpu/core/sharedPipelines';
import { bookOf, type NotedPipeline } from '../src/webgpu/core/shaderBook';
import { RoadShaders } from '../examples/curbside-city/roadShaders';

/** A page and a worker that share what they compiled (`shares`) or not, on a clock of their own. */
function phone(shares: boolean, answer: (p: PlainPipeline) => BesideAnswer = () => 900) {
  let clock = 0, gone = 0;
  const had = new Set<string>(), order: string[] = [], told: (BesideDevice | PlainPipeline)[] = [];
  const spawn = (): BesideWorker => {
    const w: BesideWorker = {
      onmessage: null, onerror: null,
      postMessage(m) {
        told.push(m);
        if ('features' in m) return;
        order.push(`worker ${m.vertex}`);
        setTimeout(() => {
          const a = answer(m);
          if (typeof a === 'number' && shares) had.add(m.vertex);
          w.onmessage?.({ data: a } as MessageEvent<BesideAnswer>);
        });
      },
      terminate: () => void gone++,
    };
    return w;
  };
  const limits = Object.create({ get maxBindGroups() { return 4; } }) as object; // getters of the prototype, as a browser's
  const device = {
    features: new Set(['float32-filterable']), limits,
    createShaderModule: (d: { code: string }) => ({ code: d.code }),
    createBindGroupLayout: (d: { entries: Iterable<object> }) => ({ entries: [...d.entries] }),
    createPipelineLayout: (d: { bindGroupLayouts: Iterable<object> }) => ({ groups: [...d.bindGroupLayouts] }),
    createRenderPipeline: () => ({}),
    createRenderPipelineAsync: async (d: { vertex: { module: object } }) => {
      const { code } = d.vertex.module as { code: string };
      order.push(`page ${code}`);
      clock += had.has(code) ? 19 : 860;
      return { code };
    },
  } as unknown as PipelineDevice;
  return { device, renderer: { backend: { device } } as unknown as THREE.WebGPURenderer, spawn, now: () => clock, order, told, get gone() { return gone; } };
}
const entry = { binding: 0, visibility: 2, buffer: {} };
const ask = (device: PipelineDevice, vertex: string) => device.createRenderPipelineAsync({
  label: 'a material', layout: device.createPipelineLayout({ bindGroupLayouts: [device.createBindGroupLayout({ entries: [entry] })] }),
  vertex: { module: device.createShaderModule({ code: vertex }), entryPoint: 'main' }, fragment: { module: device.createShaderModule({ code: 'lit' }), targets: [{ format: 'rgba16float' }] },
});

describe('shaders made beside the page', () => {
  it('has the worker make each first, as plain data, on a device like the page’s', async () => {
    const p = phone(true), beside = new ShaderBeside(p.spawn, 1, p.now);
    sharedPipelinesOf(p.renderer)!.useBeside(beside);
    for (const s of ['a', 'b', 'c']) await ask(p.device, s);
    expect(p.order).toEqual(['worker a', 'page a', 'worker b', 'page b', 'worker c', 'page c']);
    expect(p.told[0]).toEqual({ features: ['float32-filterable'], limits: { maxBindGroups: 4 } });
    expect(structuredClone(p.told[1])).toMatchObject({ vertex: 'a', fragment: 'lit', groups: [[entry]] });
    expect(JSON.parse((p.told[1] as PlainPipeline).state)).toMatchObject({ vertex: { entryPoint: 'main' }, fragment: { targets: [{ format: 'rgba16float' }] } });
    expect(beside.proven).toBe(true);
    expect(beside.told).toEqual({ made: 3, longestHereMs: 19, off: '' });
  });

  it('gives it up where the page needs as long again', async () => {
    const p = phone(false), beside = new ShaderBeside(p.spawn, 1, p.now);
    sharedPipelinesOf(p.renderer)!.useBeside(beside);
    for (const s of ['a', 'b', 'c', 'd']) await ask(p.device, s);
    expect(beside.proven).toBe(false);
    expect(beside.told.off).not.toBe('');
    expect(p.gone).toBe(1);
    expect(p.order.slice(-1)).toEqual(['page d']); // as without it
    expect(p.order).not.toContain('worker d');
  });

  it('goes on without a worker that has no graphics, and past one shader it refuses', async () => {
    const none = phone(true, () => '!no WebGPU in a worker'), off = new ShaderBeside(none.spawn, 2, none.now);
    sharedPipelinesOf(none.renderer)!.useBeside(off);
    await Promise.all(['a', 'b', 'c', 'd'].map((s) => ask(none.device, s)));
    expect(none.order.filter((o) => o.startsWith('page'))).toHaveLength(4);
    expect(off.told.off).toBe('no WebGPU in a worker');
    const one = phone(true, (p) => (p.vertex === 'bad' ? 'a format' : 900)), on = new ShaderBeside(one.spawn, 1, one.now);
    sharedPipelinesOf(one.renderer)!.useBeside(on);
    await Promise.all(['bad', 'a', 'b', 'c'].map((s) => ask(one.device, s)));
    expect(one.order.filter((o) => o.startsWith('page')).sort()).toEqual(['page a', 'page b', 'page bad', 'page c']);
    expect(on.proven).toBe(true);
  });

  it('asks for what it was asked for, though three empties and refills its one descriptor meanwhile', async () => {
    const p = phone(true), beside = new ShaderBeside(p.spawn, 1, p.now), got: unknown[] = [], make = p.device.createRenderPipelineAsync;
    p.device.createRenderPipelineAsync = async function (d) {
      got.push({ label: d.label, groups: (d.layout as { groups: object[] }).groups.length, code: (d.vertex.module as { code: string }).code, targets: d.fragment!.targets });
      return make.call(this, d);
    };
    sharedPipelinesOf(p.renderer)!.useBeside(beside);
    const layout = p.device.createPipelineLayout({ bindGroupLayouts: [p.device.createBindGroupLayout({ entries: [entry] })] });
    const d = { vertex: {}, fragment: {} } as unknown as Parameters<typeof ask>[0] & Record<string, any>;
    const waits = ['a', 'b'].map((code) => {
      Object.assign(d, { label: code, layout });
      Object.assign(d.vertex, { module: p.device.createShaderModule({ code }), entryPoint: 'main' });
      Object.assign(d.fragment, { module: p.device.createShaderModule({ code: 'lit' }), targets: [{ format: code }] });
      const w = p.device.createRenderPipelineAsync(d as never);
      Object.assign(d, { label: '', layout: null });
      Object.assign(d.vertex, { module: null });
      Object.assign(d.fragment, { module: null, targets: null });
      return w;
    });
    await Promise.all(waits);
    expect(got).toEqual(['a', 'b'].map((code) => ({ label: code, groups: 1, code, targets: [{ format: code }] })));
  });

  it('has what two ask for made once', async () => {
    const p = phone(true), beside = new ShaderBeside(p.spawn, 1, p.now);
    sharedPipelinesOf(p.renderer)!.useBeside(beside);
    const [a, b] = await Promise.all([ask(p.device, 'a'), ask(p.device, 'a')]);
    expect(a).toBe(b);
    expect(p.order).toEqual(['worker a', 'page a']);
  });
});

describe('Curbside’s road shaders beside the page', () => {
  const page = (vertex: string): NotedPipeline => ({ vertex, fragment: 'lit', groups: [[entry]], state: { vertex: { module: 0, entryPoint: 'main' }, fragment: { module: 0, targets: [{ format: 'rgba16float' }] } } });
  const book = bookOf({ city: ['c1', 'c2', 'c3', 'c4'].map(page), sterling: ['s1', 's2', 's3'].map(page), lowkey: [page('l1')] });

  async function drive(shares: boolean) {
    const p = phone(shares);
    const road = new RoadShaders({ fetch: async () => book, now: p.now, later: (fn) => void setTimeout(fn) });
    road.open('phone');
    await road.begin(p.renderer, 'city', { beside: new ShaderBeside(p.spawn, 1, p.now), together: 1, waitGpu: async () => { if (p.order.includes('page c4')) road.loaded(); } });
    for (const s of ['c1', 'c2', 'c3', 'c4']) await ask(p.device, s);
    // They drive, and never let go of the wheel.
    road.idle(() => 'city', () => false);
    await new Promise((r) => setTimeout(r, 120));
    return p.order.filter((o) => o.startsWith('page ') && !o.startsWith('page c')).sort();
  }
  it('makes the next towns’ while they drive, where the page has gained by it', async () => {
    expect(await drive(true)).toEqual(['page l1', 'page s1', 'page s2', 'page s3']);
  });
  it('waits for a calm moment, where it has not', async () => {
    expect(await drive(false)).toEqual([]);
  });
});
