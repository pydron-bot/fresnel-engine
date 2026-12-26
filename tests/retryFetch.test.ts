import { afterEach, describe, expect, it } from 'vitest';
import { retryFetch, type RetryFetchOptions } from '../src/core/retryFetch';
import { LoadProgress, trackFetchProgress } from '../src/core/loadProgress';

const real = globalThis.fetch;
let undo = (): void => {};
afterEach(() => { undo(); globalThis.fetch = real; });

const FILE = Uint8Array.from({ length: 1000 }, (_, i) => i % 251);
/** The file in parts of 100 bytes; breaks off after `stop` bytes. */
const body = (stop = Infinity, file = FILE): ReadableStream<Uint8Array> => {
  let at = 0;
  return new ReadableStream({ pull(c) {
    if (at >= stop) return c.error(new TypeError('network error'));
    if (at >= file.length) return c.close();
    c.enqueue(file.slice(at, at += 100));
  } });
};
/** A server that gives these answers one after the other; returns the count of requests. */
const serve = (answers: (() => Response)[], options: RetryFetchOptions = {}): { n: number } => {
  const seen = { n: 0 };
  globalThis.fetch = (async () => answers[Math.min(seen.n++, answers.length - 1)]()) as typeof fetch;
  undo = retryFetch({ filter: () => true, delays: [1, 1, 1], ...options });
  return seen;
};
const ok = (stop?: number, tag = '"a"', file?: Uint8Array<ArrayBuffer>) => () => new Response(body(stop, file), { headers: { ETag: tag, 'Content-Length': '1000' } });
const status = (n: number) => () => new Response('', { status: n });
const lost = () => { throw new TypeError('Failed to fetch'); };
const bytes = async (r: Response): Promise<number[]> => [...new Uint8Array(await r.arrayBuffer())];

describe('retryFetch', () => {
  it('gets the file after a busy server and a lost connection', async () => {
    const seen = serve([status(503), lost, ok()]);
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(seen.n).toBe(3);
  });

  it('goes on where a download broke off, more than once, and the bytes are whole', async () => {
    const seen = serve([ok(300), ok(200), ok(700), ok()]);
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(seen.n).toBe(4);
  });

  it('does not join two different files', async () => {
    serve([ok(300), ok(undefined, '"b"')]);
    await expect(fetch('a.glb').then(bytes)).rejects.toThrow('network error');
    undo();
    serve([ok(300), ok(undefined, '"a"', FILE.slice(0, 200))]);
    await expect(fetch('a.glb').then(bytes)).rejects.toThrow('shorter');
  });

  it('gives up with the last answer, and leaves a missing file missing', async () => {
    const busy = serve([status(503)]);
    expect((await fetch('a.glb')).status).toBe(503);
    expect(busy.n).toBe(4);
    undo();
    const gone = serve([status(404)]);
    expect((await fetch('a.glb')).status).toBe(404);
    expect(gone.n).toBe(1);
    undo();
    const off = serve([lost]);
    await expect(fetch('a.glb')).rejects.toThrow('Failed to fetch');
    expect(off.n).toBe(4);
  });

  it('sends nothing twice that changes something, and nothing outside the filter', async () => {
    const post = serve([status(503)]);
    await fetch('score', { method: 'POST' });
    await fetch(new Request('https://a.example/score', { method: 'PUT' }));
    expect(post.n).toBe(2);
    undo();
    const other = serve([status(503)], { filter: (u) => u.endsWith('.glb') });
    await fetch('https://b.example/x');
    expect(other.n).toBe(1);
  });

  it('stops at once when it is cancelled while it waits', async () => {
    const seen = serve([status(503)], { delays: [60_000] }), stop = new AbortController();
    const asked = fetch('a.glb', { signal: stop.signal });
    setTimeout(() => stop.abort(), 5);
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen.n).toBe(1);
  });

  /** An answer that never comes, but for being stopped. */
  const silence = (_: unknown, init?: RequestInit) => new Promise<Response>((_r, no) => init!.signal!.addEventListener('abort', () => no(init!.signal!.reason)));

  it('asks again when a server neither answers nor fails', async () => {
    const seen = { n: 0 };
    globalThis.fetch = ((u: unknown, init?: RequestInit) => (seen.n++ < 2 ? silence(u, init) : Promise.resolve(ok()()))) as typeof fetch;
    undo = retryFetch({ filter: () => true, delays: [1, 1, 1], stall: 20 });
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(seen.n).toBe(3);
  });

  it('gives up after its last silent try, and at once when it is cancelled in one', async () => {
    let n = 0;
    globalThis.fetch = ((u: unknown, init?: RequestInit) => (n++, silence(u, init))) as typeof fetch;
    undo = retryFetch({ filter: () => true, delays: [1], stall: 20 });
    await expect(fetch('a.glb')).rejects.toThrow('sent nothing');
    expect(n).toBe(2);
    const stop = new AbortController(), asked = fetch('a.glb', { signal: stop.signal });
    stop.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    expect(n).toBe(3);
  });

  it('goes on where a body fell silent, and leaves a slow one alone', async () => {
    const quiet = (after: number) => () => {
      let at = 0;
      return new Response(new ReadableStream({ pull(c) {
        if (at >= after) return new Promise(() => {});
        c.enqueue(FILE.slice(at, at += 100));
      } }), { headers: { ETag: '"a"' } });
    };
    const seen = serve([quiet(300), ok()], { stall: 40 });
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(seen.n).toBe(2);
    undo();
    // Each part well within the limit, all of them together far beyond it.
    let at = 0;
    const slow = serve([() => new Response(new ReadableStream({ async pull(c) {
      await new Promise((r) => setTimeout(r, 25));
      if (at >= FILE.length) return c.close();
      c.enqueue(FILE.slice(at, at += 100));
    } }))], { stall: 200 });
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(slow.n).toBe(1);
  });

  it('keeps the loading bar right through a break', async () => {
    serve([ok(300), ok()]);
    const load = new LoadProgress([{ id: 'files', label: 'Files' }]), untrack = trackFetchProgress(load, 'files');
    expect(await bytes(await fetch('a.glb'))).toEqual([...FILE]);
    expect(load.state.fraction).toBe(1);
    untrack();
  });

  it('puts the old fetch back', () => {
    globalThis.fetch = real;
    retryFetch()();
    expect(globalThis.fetch).toBe(real);
  });
});
