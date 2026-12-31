import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { keepPipelines } from '../src/webgpu/core/keptPipelines';

/** three's own bookkeeping (`renderers/common/Pipelines.js`), on a backend that only counts. */
async function bookkeeping(most?: number) {
  const renderer = new THREE.WebGPURenderer({ canvas: { addEventListener() {}, removeEventListener() {}, style: {} } as never });
  const Pipelines = (await import('../node_modules/three/src/renderers/common/Pipelines.js' as string)).default;
  const made: string[] = [];
  const data = new WeakMap<object, object>();
  const backend = {
    get: (o: object) => data.get(o) ?? (data.set(o, {}), data.get(o)),
    createProgram() {}, destroyPipeline() {}, destroyProgram() {}, needsRenderUpdate: () => false,
    getRenderCacheKey: (ro: { state: string }) => ro.state,
    createRenderPipeline: (ro: { name: string }) => made.push(ro.name),
  };
  const programs = new Set<object>();
  const info = { createProgram: (p: object) => programs.add(p), destroyProgram: (p: object) => programs.delete(p) };
  const pipes = new Pipelines(backend, {}, info);
  (renderer as unknown as { _pipelines: unknown })._pipelines = pipes;
  const aside = keepPipelines(renderer, most);
  const object = (code: string, state = '') => ({ name: code + state, state, material: { name: '' }, getNodeBuilderState: () => ({ vertexShader: `v ${code}`, fragmentShader: `f ${code}` }) });
  return { pipes, made, programs, aside, object };
}

describe('keepPipelines', () => {
  it('finds the pipeline of a world that is gone when the same shader is written again', async () => {
    const { pipes, made, aside, object } = await bookkeeping();
    const first = object('a');
    pipes.getForRender(first);
    pipes.delete(first);
    expect(aside()).toBe(1);
    pipes.getForRender(object('a'));
    expect(made).toEqual(['a']);
    expect(aside()).toBe(0);
    pipes.getForRender(object('a', ' blended'));
    expect(made).toEqual(['a', 'a blended']);
  });

  it('lets the ones left longest go past the limit, and their programs once nothing else has them', async () => {
    const { pipes, made, programs, aside, object } = await bookkeeping(2);
    const used = object('a', ' in use');
    pipes.getForRender(used);
    for (const code of ['a', 'b', 'c', 'd']) {
      const ro = object(code);
      pipes.getForRender(ro);
      pipes.delete(ro);
    }
    expect(aside()).toBe(2);
    // `a`'s programs are still drawn with, `b`'s went with it.
    expect(programs.size).toBe(6);
    made.length = 0;
    for (const code of ['c', 'd', 'b']) pipes.getForRender(object(code));
    expect(made).toEqual(['b']);
  });

  it('does not count what is drawn with again as put aside', async () => {
    const { pipes, made, object } = await bookkeeping(1);
    const [a, b] = [object('a'), object('b')];
    pipes.getForRender(a);
    pipes.delete(a);
    pipes.getForRender(object('a'));
    pipes.getForRender(b);
    pipes.delete(b);
    made.length = 0;
    pipes.getForRender(object('a'));
    pipes.getForRender(object('b'));
    expect(made).toEqual([]);
  });
});
