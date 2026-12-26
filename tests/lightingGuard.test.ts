/**
 * What every standard material is lit through, when the GPU holds nothing usable in it: three's table for shiny
 * surfaces (`dfgGuard.ts`) and the sky's environment (`checkedEnvironment.ts`). In a browser: `npm run test:lighting`.
 */
import * as THREE from 'three/webgpu';
import { lights } from 'three/tsl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lightingHealth, lightingNotes, onLightingNote } from '../src/core/lightingHealth';
import { SessionRecorder } from '../src/index';
import { CheckedEnvironment } from '../src/webgpu/core/checkedEnvironment';
import { installDfgGuard, watchDfgTable } from '../src/webgpu/core/dfgGuard';
import { judge, type Verdict } from '../src/webgpu/core/textureCheck';
import { review } from '../scripts/session-report.mjs';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const answers = vi.hoisted(() => [] as ((v: string) => void)[]);
vi.mock('../src/webgpu/core/textureCheck', async (original) => ({
  ...(await original<object>()),
  checkTexture: () => new Promise((done) => answers.push(done as never)),
}));
const answer = async (v: Verdict): Promise<void> => {
  answers.shift()!(v);
  await Promise.resolve();
  await Promise.resolve();
};
const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(() => {
  answers.length = 0;
  Object.assign(lightingHealth, { good: 0, refused: 0, unread: 0, table: 'not used', tableResent: 0, hidden: [] });
});

describe('the check of a texture', () => {
  const half = THREE.DataUtils.toHalfFloat;
  const read = (r: number, spot?: [number, number]): Uint16Array => {
    const a = new Uint16Array(32 * 32 * 4);
    for (let i = 0; i < a.length; i += 4) a.set([half(r), half(r / 4), 0, half(1)], i);
    if (spot) a[spot[0]] = spot[1];
    return a;
  };
  it('finds one bad block, and tells nothing there from no answer', () => {
    expect(judge(read(0.5))).toBe('good');
    expect(judge(read(0.5, [2000, 0x7e00]))).toBe('broken');
    expect(judge(read(0.5, [2000, 0x7c00]))).toBe('broken');
    expect(judge(read(NaN))).toBe('broken');
    expect(judge(read(0))).toBe('empty');
    // The check draws a mark into every block: without it, it never ran.
    expect(judge(new Uint16Array(32 * 32 * 4))).toBe('unread');
    expect(judge(null)).toBe('unread');
    // And one that carries another check's mark is what that one left behind.
    expect(judge(read(0.5), undefined, 2)).toBe('unread');
    expect(judge(read(0.5), (r, g) => r + g > 0.7)).toBe('broken');
  });
});

describe("three's table for shiny surfaces", () => {
  it.each(['wgsl', 'glsl'] as const)('is never divided by before it was looked at (%s)', (backend) => {
    expect(installDfgGuard()).toBe(true);
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardNodeMaterial();
    material.lightsNode = lights([new THREE.DirectionalLight()]);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(), material);
    const { fragment } = compileNodeMaterial(mesh, scene, new THREE.PerspectiveCamera(), backend);
    // The table itself is only sampled, judged by its sum and, if that is right, taken; all else reads what came of that.
    const uses = fragment.split('\n').filter((l) => /\bdfg\b/.test(l));
    expect(uses).toHaveLength(3);
    expect(uses.filter((l) => /\bdfg\.[xy]/.test(l))).toHaveLength(1);
    expect(fragment).toMatch(/dfgSafe\.x \+ dfgSafe\.y/);
  });

  it('is sent again until it is on the GPU', async () => {
    vi.useFakeTimers();
    try {
      const table = Object.assign(new THREE.DataTexture(new Uint16Array(4), 1, 1), { name: 'DFG_LUT' });
      const sent = vi.fn();
      const backend = { updateTexture: sent };
      const renderer = { backend, initTexture: (t: THREE.Texture) => backend.updateTexture(t) };
      watchDfgTable(renderer as never);
      backend.updateTexture(new THREE.Texture());
      vi.runAllTimers();
      expect(answers).toHaveLength(0);
      backend.updateTexture(table);
      vi.runAllTimers();
      await answer('empty');
      expect(sent).toHaveBeenCalledTimes(3);
      expect(lightingHealth).toMatchObject({ table: 'lost', tableResent: 1 });
      vi.runAllTimers();
      await answer('unread'); // That says nothing about the table: look again.
      vi.runAllTimers();
      await answer('good');
      vi.runAllTimers();
      expect(answers).toHaveLength(0);
      expect(lightingHealth).toMatchObject({ table: 'good', tableResent: 1, unread: 1 });
      expect(lightingNotes().map((n) => n.detail).join()).toContain('sent again');
    } finally {
      vi.useRealTimers();
    }
  });

  it('is looked at after the next upload, even when the page cleared the timer of the last look', async () => {
    vi.useFakeTimers();
    try {
      const backend = { updateTexture: vi.fn() };
      watchDfgTable({ backend } as never);
      const table = Object.assign(new THREE.Texture(), { name: 'DFG_LUT' });
      backend.updateTexture(table);
      vi.clearAllTimers();
      backend.updateTexture(table);
      vi.runAllTimers();
      expect(answers).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the environment in use', () => {
  const setUp = () => {
    const copied: string[] = [];
    let n = 0;
    const known: Record<string, unknown> = {
      copyTextureToTexture: (a: THREE.Texture, b: THREE.Texture) => copied.push(`${a.name}>${b.name}`),
      clear: vi.fn(),
      getClearColor: (c: THREE.Color) => c,
    };
    // Its state is saved and put back around a wipe: any other call will do.
    const renderer = new Proxy(known, { get: (o, k: string) => (o[k] ??= vi.fn()) });
    const env = new CheckedEnvironment(renderer as never, (into) => {
      if (into) return into;
      const t = new THREE.RenderTarget(1, 1);
      t.texture.name = `target ${++n}`;
      return t;
    });
    return { env, copied, renderer };
  };

  it('has the target of its next bake ready before play, and only once', async () => {
    const { env, renderer } = setUp();
    let made = 0;
    const make = () => (made++, new THREE.RenderTarget(1, 1));
    env.makeSpare(make);
    env.bake();
    // (Still looked at: found broken, that one is wiped, not a spare.)
    env.makeSpare(make);
    expect(made).toBe(0);
    await answer('good');
    const { texture } = env;
    env.makeSpare(make);
    env.makeSpare(make);
    expect([made, vi.mocked(renderer.clear as () => void).mock.calls.length]).toEqual([1, 1]);
    expect(env.begin(make)).toBeTruthy();
    expect(made).toBe(1);
    expect(env.texture).toBe(texture);
    env.dispose();
  });

  it('is replaced only by one that was found good, and stays the same texture', async () => {
    const { env, copied, renderer } = setUp();
    expect(env.bake()).toBe(true);
    const texture = env.texture;
    expect(env.bake()).toBe(false);
    await answer('good');
    expect(env.bake()).toBe(true);
    expect(copied).toEqual([]);
    await answer('broken');
    expect(copied).toEqual([]);
    // A bake doesn't draw on every pixel: the next one there must not find what this one left between.
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(expect.objectContaining({ texture: expect.objectContaining({ name: 'target 2' }) }));
    expect(renderer.clear).toHaveBeenCalledTimes(1);
    expect(env.again).toBe(true);
    expect(env.bake()).toBe(true);
    await answer('good');
    expect(copied).toEqual(['target 2>target 1']);
    expect(env.texture).toBe(texture);
    expect(lightingHealth).toMatchObject({ good: 2, refused: 1 });
    expect(warn.mock.calls.at(-1)![0]).toContain('refused');
  });

  it('is wiped when the first is bad, and one that is bad every time is not baked for ever', async () => {
    const { env, renderer, copied } = setUp();
    env.bake();
    await answer('broken');
    expect(renderer.clear).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 2; i++) {
      expect(env.again).toBe(true);
      env.bake();
      await answer('broken');
    }
    expect(env.again).toBe(false);
    expect(copied).toEqual([]);
  });

  it('is not touched by a bake drawn over some frames, until that one is whole and found good', async () => {
    const { env, copied } = setUp();
    const make = () => {
      const t = new THREE.RenderTarget(1, 1);
      t.texture.name = 'steps';
      return t;
    };
    env.bake();
    const texture = env.texture;
    expect(env.begin(make)).toBe(null); // The first is still looked at.
    await answer('good');
    const into = env.begin(make);
    expect(into!.texture).not.toBe(texture);
    // Begun again before it is whole: the same one, and nobody has looked at half a bake.
    expect(env.begin(make)).toBe(into);
    expect(answers).toHaveLength(0);
    expect(copied).toEqual([]);
    env.finish();
    expect(env.looking).toBe(true);
    await answer('broken');
    expect([copied.length, env.again]).toEqual([0, true]);
    expect(env.begin(make)).toBe(into);
    env.finish();
    await answer('good');
    expect(copied).toEqual(['steps>target 1']);
    expect(env.texture).toBe(texture);
    env.finish(); // Nothing was begun.
    expect(answers).toHaveLength(0);
  });

  it('may be begun in steps from the start: the materials get its texture at once', async () => {
    const { env, copied } = setUp();
    const into = env.begin(() => new THREE.RenderTarget(1, 1));
    expect(env.texture).toBe(into!.texture);
    env.finish();
    await answer('good');
    expect(copied).toEqual([]);
  });

  it('is left alone once its targets were freed', async () => {
    const { env, copied } = setUp();
    env.bake();
    await answer('good');
    env.bake();
    env.texture!.renderTarget!.dispose(); // As `freeWorld` does.
    await answer('good');
    expect(copied).toEqual([]);
    env.dispose();
    expect(env.bake()).toBe(false);
  });

  it('is taken unread where nothing can be read back, and an answer that comes too late counts for nothing', async () => {
    const { env, copied } = setUp();
    env.bake();
    let baked = 0;
    for (let i = 0; i < 1000 && baked < 3; i++) if (env.bake()) baked++;
    expect(baked).toBe(3);
    expect(copied).toEqual(['target 2>target 1']);
    await answer('broken');
    expect(lightingHealth.refused).toBe(0);
  });
});

describe('the report', () => {
  it('says what was found, from before the recorder started too', () => {
    const heard: string[] = [];
    onLightingNote((n) => heard.push(n.detail), true)();
    expect(heard.length).toBeGreaterThan(1);
    const source = { tier: 'phone', stats: { draws: 1, triangles: 1 }, renderer: { info: { memory: { geometries: 1, textures: 1 } } }, perf: { warm: false, onFrame: () => () => {} } };
    lightingHealth.hidden.push(3.2);
    const rec = SessionRecorder.start('Test', '1.0', source, { renderer: '' }, null)!;
    const r = rec.report();
    expect(r.events[0]).toMatchObject({ kind: 'lighting', detail: heard[0] });
    expect(r.lighting).toMatchObject({ table: 'not used', hidden: [3.2] });
    expect(review(r).lines.join('\n')).toContain('lighting: environment 0 good');
    rec.dispose();
  });
});
