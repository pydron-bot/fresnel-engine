/** Without `KHR_parallel_shader_compile`: every program asked for first, looked at after, and nobody waits forever. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushLateLinks, linkLate } from '../src/webgpu/core/lateLinks';

/** three's WebGL 2 backend, as far as a program goes: linked, then asked for its result. */
class Backend {
  log: string[] = [];
  constructor(readonly parallel: object | null = null) {}
  createRenderPipeline(name: string, _promises: Promise<unknown>[] | null): void {
    this.log.push(`link ${name}`);
    this._completeCompile(name);
  }
  _completeCompile(name: string): void {
    this.log.push(`ask ${name}`);
    if (name === 'broken') throw new Error('no such program');
  }
}
const late = (backend: Backend) => linkLate({ backend } as never);

describe('linkLate', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('asks for the results once everything is asked for', async () => {
    const backend = new Backend();
    const links = late(backend);
    const promises: Promise<unknown>[] = [];
    for (const name of ['a', 'b']) backend.createRenderPipeline(name, promises);
    expect(backend.log).toEqual(['link a', 'link b']);
    while (!links.check(1));
    expect(backend.log).toEqual(['link a', 'link b', 'ask a', 'ask b']);
    await Promise.all(promises);
    expect(promises).toHaveLength(2);
  });

  it('finishes one a frame needs at once', () => {
    const backend = new Backend();
    late(backend);
    backend.createRenderPipeline('a', null);
    expect(backend.log).toEqual(['link a', 'ask a']);
  });

  it('finishes by itself when nobody asks', async () => {
    const backend = new Backend();
    late(backend);
    const promises: Promise<unknown>[] = [];
    backend.createRenderPipeline('a', promises);
    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all(promises);
    expect(backend.log).toEqual(['link a', 'ask a']);
  });

  it('does not wait for a program that fails, or for those after it', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const backend = new Backend();
    const links = late(backend);
    const promises: Promise<unknown>[] = [];
    for (const name of ['broken', 'b']) backend.createRenderPipeline(name, promises);
    while (!links.check(1));
    await Promise.all(promises);
    expect(said).toHaveBeenCalledOnce();
    expect(backend.log.at(-1)).toBe('ask b');
  });

  it('leaves three alone where the extension is there', () => {
    const backend = new Backend({});
    expect(late(backend).check(0)).toBe(true);
    backend.createRenderPipeline('a', []);
    expect(backend.log).toEqual(['link a', 'ask a']);
  });

  it('flushLateLinks drains queued standalone compiles without waiting UNASKED_MS', async () => {
    const backend = new Backend();
    const renderer = { backend } as never;
    linkLate(renderer);
    const promises: Promise<unknown>[] = [];
    for (const name of ['clear', 'stamp', 'decay']) backend.createRenderPipeline(name, promises);
    expect(backend.log).toEqual(['link clear', 'link stamp', 'link decay']);
    const flushed = flushLateLinks(renderer, 16);
    await vi.advanceTimersByTimeAsync(1);
    await flushed;
    await Promise.all(promises);
    expect(backend.log).toEqual(['link clear', 'link stamp', 'link decay', 'ask clear', 'ask stamp', 'ask decay']);
  });
});
