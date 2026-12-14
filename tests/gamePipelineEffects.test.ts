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
