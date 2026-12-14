import { afterEach, describe, expect, it } from 'vitest';
import { LoadProgress, trackFetchProgress, yieldToPaint, type LoadProgressState } from '../src/index';

describe('LoadProgress', () => {
  it('folds weighted stages into one fraction and labels the current stage', () => {
    const p = new LoadProgress([
      { id: 'a', label: 'Downloading', weight: 1 },
      { id: 'b', label: 'Compiling', weight: 3 },
    ]);
    const seen: LoadProgressState[] = [];
    p.onChange((s) => seen.push(s));
    expect(seen[0].fraction).toBe(0);
    p.set('a', 0.5, '1.0 / 2.0 MB');
    expect(p.state.fraction).toBeCloseTo(0.125);
    expect(p.state.text).toBe('Downloading 1.0 / 2.0 MB');
    p.begin('b');
    expect(p.state.fraction).toBeCloseTo(0.25); // beginning b completes a
    p.set('b', 0.5, '10 / 20');
    expect(p.state.stage).toBe('b');
    expect(p.state.fraction).toBeCloseTo(0.625);
    // A background stage reporting late does not take the label back, and progress never goes backwards.
    p.set('a', 0.9);
    expect(p.state.stage).toBe('b');
    p.set('b', 0.2);
    expect(p.state.fraction).toBeCloseTo(0.625);
    p.finish();
    expect(p.state).toMatchObject({ fraction: 1, done: true, stage: null });
    p.reset();
    expect(p.state.fraction).toBe(0);
  });

  it('yieldToPaint resolves outside a page', async () => {
    await expect(yieldToPaint()).resolves.toBeUndefined();
  });
});

describe('trackFetchProgress', () => {
  const orig = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = orig;
  });

  it('counts streamed bytes of matching responses and restores fetch', async () => {
    const body = new Uint8Array(3000);
    globalThis.fetch = (async () => new Response(body, { headers: { 'Content-Length': '3000' } })) as typeof fetch;
    const stub = globalThis.fetch;
    const p = new LoadProgress([{ id: 'assets', label: 'Downloading' }]);
    const untrack = trackFetchProgress(p, 'assets', (u) => u.endsWith('.glb'));
    const buf = await (await fetch('https://x.test/a.glb')).arrayBuffer();
    expect(buf.byteLength).toBe(3000);
    expect(p.state.fraction).toBe(1);
    expect(p.state.text).toContain('MB');
    // Non-matching URLs pass through untouched.
    await (await fetch('https://x.test/map.json')).arrayBuffer();
    untrack();
    expect(globalThis.fetch).toBe(stub);
  });
});
