/**
 * GamePipeline's game post-effect hook (`addPostEffect` / `removePostEffect`): ordering, replacement and composition
 * of the effect stack, in Node (the chain itself needs a GPU and is covered by the browser smoke tests).
 */
import { describe, expect, it } from 'vitest';
import { float, vec4 } from 'three/tsl';
import { PostEffectStack, type PostEffectContext } from '../src/webgpu/game/gamePipeline';
import * as gpu from '../src/webgpu';

describe('GamePipeline post-effect stack', () => {
  const ctx = {} as PostEffectContext;
  it('orders by `order` then insertion, replaces by id, removes', () => {
    const s = new PostEffectStack();
    const tag = (t: number) => (input: ReturnType<typeof float>) => input.add(t);
    s.add('a', tag(1), 5);
    s.add('b', tag(2));
    s.add('c', tag(3));
    s.add('d', tag(4), -1);
    expect(s.ids()).toEqual(['d', 'b', 'c', 'a']);
    s.add('b', tag(20));
    expect(s.ids()).toEqual(['d', 'b', 'c', 'a']);
    expect(s.remove('c')).toBe(true);
    expect(s.remove('c')).toBe(false);
    expect(s.has('a') && !s.has('c')).toBe(true);
    expect(s.size).toBe(3);
  });

  it('is exported from the webgpu entry', () => {
    expect(gpu.PostEffectStack).toBe(PostEffectStack);
    expect(typeof gpu.GamePipeline.prototype.addPostEffect).toBe('function');
    expect(typeof gpu.GamePipeline.prototype.removePostEffect).toBe('function');
    expect(typeof gpu.GamePipeline.prototype.setView).toBe('function');
  });

  it('composes the effects over the input node', () => {
    const s = new PostEffectStack();
    const calls: string[] = [];
    s.add('grade', (input) => { calls.push('grade'); return vec4(input.rgb.mul(0.5), 1); }, 1);
    s.add('vhs', (input) => { calls.push('vhs'); return input; }, 0);
    const input = vec4(1, 1, 1, 1);
    const out = s.apply(input, ctx);
    expect(calls).toEqual(['vhs', 'grade']);
    expect(out).not.toBe(input);
    expect(new PostEffectStack().apply(input, ctx)).toBe(input);
  });
});

describe('GamePipeline.stats', () => {
  // 6.5.0 read `renderer.info` when asked; three resets it in its own rAF tick, so a read after that tick (the
  // benchmark samples at the next frame's start) gave 0 draws / 0 triangles on the report's high-tier GPU run.
  it("keeps the last render's draws and triangles across three's per-tick info reset", () => {
    const info = { render: { drawCalls: 40, triangles: 9000 } };
    const fake = {
      disposed: false,
      perf: { renderBegin() {}, renderEnd() {} },
      renderer: { info },
      renderFrame() {
        info.render.drawCalls += 310; // shadow maps, pre-pass, scene pass, post quads …
        info.render.triangles += 1_200_000;
      },
    };
    gpu.GamePipeline.prototype.render.call(fake as never, 1 / 60);
    // three's rAF tick resets the counters before anyone reads them.
    info.render.drawCalls = 0;
    info.render.triangles = 0;
    const stats = Object.getOwnPropertyDescriptor(gpu.GamePipeline.prototype, 'stats')!.get!.call(fake);
    expect(stats).toEqual({ draws: 310, triangles: 1_200_000 });
  });
});

describe('GamePipeline: a lost or broken GPU (6.14.1)', () => {
  // A user's iPhone (iOS Safari WebGPU) after a crossing: `createCommandEncoder` threw on a lost device, every frame.
  it('reports the first frame that throws once (onFatal, onLost), then draws nothing more: no error per frame', () => {
    const fatal: string[] = [];
    const lost: string[] = [];
    let frames = 0;
    const fake = {
      disposed: false,
      failedWhy: null as string | null,
      backendName: 'WebGPU',
      perf: { renderBegin() {}, renderEnd() {} },
      instanceCuller: { begin() {}, end() {} },
      renderer: { info: { render: { drawCalls: 0, triangles: 0 } } },
      onFatal: (m: string) => fatal.push(m),
      onLost: (m: string) => lost.push(m),
      fail: (gpu.GamePipeline.prototype as unknown as { fail: unknown }).fail,
      overrides: { apply() {}, restore() {} },
      // The real frame (its catch is the one that reports), round a post chain on a dead device.
      renderFrame: (gpu.GamePipeline.prototype as unknown as { renderFrame: unknown }).renderFrame,
      resizeRebuildAt: 0,
      dirty: false,
      time: 0,
      frame: {},
      sky: null,
      settings: {},
      post: {
        update() {},
        render() {
          frames++;
          throw new TypeError('createCommandEncoder');
        },
      },
    };
    const render = () => gpu.GamePipeline.prototype.render.call(fake as never, 1 / 60);
    expect(render).toThrow('createCommandEncoder');
    for (let i = 0; i < 10; i++) expect(render).not.toThrow();
    expect(frames).toBe(1);
    expect(fatal.length).toBe(1);
    expect(lost.length).toBe(1);
    expect(fake.failedWhy).toMatch(/^Render frame error \(WebGPU\)/);
  });
});

describe('per-tier drawing-buffer limits', () => {
  it('applies the resolution the governor asks for before drawing, never after', () => {
    const done: string[] = [];
    const fake: any = Object.assign(Object.create(gpu.GamePipeline.prototype), {
      resizeDue: true, settings: {}, sizeW: 840, sizeH: 390, dirty: false, frame: {}, overrides: { apply() {}, restore() {} },
      instanceCuller: { begin() {}, end() {} }, inInternalRender: true,
      resize: (w: number, h: number) => done.push(`resize ${w}×${h}`),
      post: { update() {}, render: () => done.push('draw') },
      governor: { enabled: true, budget: { ssrScale: 1, motionBlurScale: 1, lodBias: 1, distantShadingBias: 0 }, sample() { fake.resizeDue = true; done.push('decide'); } },
    });
    const frame = () => fake.renderFrame(1 / 60);
    frame();
    expect(done).toEqual(['draw']);
    fake.inInternalRender = false;
    frame();
    frame();
    expect(done.slice(1)).toEqual(['resize 840×390', 'draw', 'decide', 'resize 840×390', 'draw', 'decide']);
  });

  it('times what it draws, and the governor hears the card (nothing started the timer from 9.0.0-rc.114 to rc.129)', async () => {
    const done: string[] = [], heard: (number | null)[] = [];
    const backend = {
      isWebGPUBackend: true,
      beginTimer: () => { done.push('begin'); return {}; },
      endTimer: async () => { done.push('end'); return { start: 0, end: 9, delta: 9 }; },
    };
    const fake: any = Object.assign(Object.create(gpu.GamePipeline.prototype), {
      settings: {}, dirty: false, frame: {}, overrides: { apply() {}, restore() {} }, instanceCuller: { begin() {}, end() {} },
      inInternalRender: false, gpuTimer: new gpu.GpuTimer({ backend, _initialized: true } as never),
      post: { update() {}, render: () => done.push('draw') },
      governor: { enabled: true, budget: { ssrScale: 1, motionBlurScale: 1, lodBias: 1, distantShadingBias: 0 }, sample: (s: { gpuMs: number | null }) => heard.push(s.gpuMs) },
    });
    fake.renderFrame(1 / 60);
    await Promise.resolve();
    await Promise.resolve();
    fake.renderFrame(1 / 60);
    expect(done).toEqual(['begin', 'draw', 'end', 'begin', 'draw', 'end']);
    expect(heard).toEqual([null, 9]);
    // A warm-up is nobody's frame, and who didn't ask has no queries.
    fake.inInternalRender = true;
    fake.renderFrame(1 / 60);
    fake.inInternalRender = false;
    fake.gpuTimer.setEnabled(false);
    fake.renderFrame(1 / 60);
    expect(done.slice(6)).toEqual(['draw', 'draw']);
    expect(heard.at(-1)).toBeNull();
  });

  it('fades the reflections with the governor, and tells it nothing during a warm-up', () => {
    const budget = { ssrScale: 1, motionBlurScale: 1, lodBias: 1, distantShadingBias: 0 };
    const fake: any = Object.assign(Object.create(gpu.GamePipeline.prototype), {
      settings: {}, dirty: false, frame: {}, overrides: { apply() {}, restore() {} }, instanceCuller: { begin() {}, end() {} },
      inInternalRender: false, ssrStrength: 0.8, ssrShare: 1, post: { update() {}, render() {} }, governor: { enabled: true, budget, sample() {} },
    });
    const fed = (n: number) => Array.from({ length: n }, () => { fake.renderFrame(1 / 60); return fake.frame.ssrStrength as number; });
    expect(fed(3)).toEqual([0.8, 0.8, 0.8]);
    budget.ssrScale = 0;
    const down = fed(16);
    for (let i = 1; i < 15; i++) expect(down[i]).toBeLessThan(down[i - 1]);
    expect(down[0]).toBeGreaterThan(0.7);
    // All the way to 0: at anything above it the reflections would still be traced.
    expect(down[15]).toBe(0);
    fake.inInternalRender = true;
    expect(fed(1)).toEqual([0.8]);
    fake.inInternalRender = false;
    budget.ssrScale = 1;
    expect(fed(1)[0]).toBeLessThan(0.1);
    expect(fed(15)[14]).toBe(0.8);
  });

  it('rejects invalid caps before allocating a renderer', async () => {
    for (const phone of [NaN, Infinity, 0, -1]) {
      await expect(
        gpu.GamePipeline.create({} as never, {} as never, { maxPixelRatioByTier: { phone } }),
      ).rejects.toThrow('Pixel ratio caps');
    }
  });

  it('preserves lower native scales and restores the uncapped ratio after a tier switch', () => {
    let ratio = 1;
    const fake = Object.assign(Object.create(gpu.GamePipeline.prototype), {
      _tier: 'phone',
      settings: { renderScale: 1 },
      maxPixelRatioByTier: { phone: 0.8 },
      renderer: {
        getPixelRatio: () => ratio,
        setPixelRatio: (value: number) => { ratio = value; },
        setSize() {},
      },
      camera: { updateProjectionMatrix() {} },
      perf: { noteResize() {} },
    });
    fake.resize(840, 390);
    expect(ratio).toBe(0.8);
    fake.setPhoneResolution(0.76);
    expect(ratio).toBeCloseTo(0.8 * 0.76);
    expect(fake.settings.renderScale).toBe(1);
    fake.resize(390, 840);
    expect(ratio).toBeCloseTo(0.8 * 0.76);
    expect(() => fake.setPhoneResolution(NaN)).toThrow(RangeError);
    fake.settings.upscaler = 'TAAU (temporal)';
    fake.resize(390, 840);
    expect(ratio).toBe(0.8);
    fake.settings.upscaler = undefined;
    fake.setPhoneResolution(1);
    fake.settings.renderScale = 0.6;
    fake.resize(390, 840);
    expect(ratio).toBe(0.6);
    fake._tier = 'high';
    fake.settings.renderScale = 1;
    fake.resize(390, 840);
    expect(ratio).toBe(1);
  });
});
