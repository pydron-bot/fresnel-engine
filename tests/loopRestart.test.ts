import { afterEach, expect, it, vi } from 'vitest';
import { EngineLoop } from '../src/core/loop';

afterEach(() => vi.unstubAllGlobals());

it('keeps one frame chain when a frame stops and restarts the loop', () => {
  let queue = new Map<number, (t: number) => void>();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => (queue.set(++id, f), id));
  vi.stubGlobal('cancelAnimationFrame', (i: number) => queue.delete(i));
  let frames = 0;
  const loop: EngineLoop = new EngineLoop({
    onFixedUpdate() {},
    onRender() {
      if (++frames === 1) {
        loop.stop();
        loop.start();
      }
    },
  });
  loop.start();
  for (let i = 1; i <= 5; i++) {
    const due = queue;
    queue = new Map();
    for (const f of due.values()) f(performance.now() + i * 16);
    expect(queue.size).toBe(1);
  }
  expect(frames).toBe(5);
  loop.stop();
  expect(queue.size).toBe(0);
});
