import { afterEach, expect, it, vi } from 'vitest';
import { EngineLoop } from '../src/core/loop';
import { PhonePacing } from '../examples/curbside-city/phonePacing';

afterEach(() => vi.unstubAllGlobals());
it.each([60, 90, 120])('paces a %i Hz display without slowing simulation', (hz) => {
  let frame: FrameRequestCallback = () => {};
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  let ticks = 0,
    draws = 0;
  const loop = new EngineLoop({
    frameCap: 30,
    onFixedUpdate() {
      ticks++;
    },
    onRender() {
      draws++;
    },
  });
  const t = performance.now();
  loop.start();
  for (let n = 0; n <= hz * 5; n++) frame(t + (n * 1000) / hz);
  expect(draws).toBeGreaterThanOrEqual(149);
  expect(draws).toBeLessThanOrEqual(151);
  expect(ticks).toBeGreaterThanOrEqual(297);
  expect(ticks).toBeLessThanOrEqual(300);
});
it('sheds distant objects first, drops resolution only under continued load and recovers slowly', () => {
  const p = new PhonePacing(new URLSearchParams());
  const sample = (n: number, ms: number) => {
    for (let i = 0; i < n; i++) p.update(true, false, ms);
  };
  sample(1, 800);
  sample(28, 35);
  expect(p.stats.level).toBe(0);
  p.update(true, true, 65);
  sample(20, 35);
  expect(p.stats.level).toBe(0);
  sample(18, 35);
  expect(p.range).toBeLessThan(100);
  expect(p.stats.resolution).toBe(1);
  sample(210, 35);
  expect(p.stats.resolution).toBe(0.76);
  sample(120, 16);
  expect(p.stats.resolution).toBe(0.76);
  sample(1600, 16);
  expect(p.stats.resolution).toBe(1);
  sample(250, 40);
  expect(p.update(false, false, 20)).toBe(1);
  expect(p.stats.active).toBe(false);
});
it('a phone that cannot hold the full picture is not made to try it again every few seconds', () => {
  const p = new PhonePacing(new URLSearchParams());
  // Too slow at full resolution, in time below it.
  const drive = (seconds: number) => {
    let slow = 0;
    for (let t = 0; t < seconds * 1000;) {
      const ms = p.stats.resolution === 1 ? 28 : 16.7;
      p.update(true, false, ms);
      t += ms;
      if (ms > 20) slow += ms / 1000;
    }
    return slow;
  };
  drive(60);
  // (Tried again every ten seconds it was 87 s of the next five minutes, in 29 goes.)
  expect(drive(300)).toBeLessThan(15);
  expect(p.stats.resolution).toBeLessThan(1);
  // Where it is light work again, it comes back and stays.
  for (let i = 0; i < 60 * 120; i++) p.update(true, false, 16.7);
  expect(p.stats).toMatchObject({ resolution: 1, level: 0 });
});
it('keeps deliberate battery pacing stable and honours explicit opt-outs', () => {
  const p = new PhonePacing(new URLSearchParams('pace=battery'));
  for (let i = 0; i < 300; i++) p.update(true, false, 33.34);
  expect(p.frameCap).toBe(30);
  expect(p.stats.level).toBe(0);
  for (const query of ['pace=fixed', 'bench=drive', 'weatherQuality=full']) {
    const p = new PhonePacing(new URLSearchParams(query));
    for (let i = 0; i < 240; i++) p.update(true, false, 42);
    expect(p.stats.level).toBe(0);
  }
});

it('switches battery pacing in play without restarting physics', () => {
  let frame: FrameRequestCallback = () => {};
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb;
    return 1;
  });
  let draws = 0,
    ticks = 0;
  const loop = new EngineLoop({ onRender: () => draws++, onFixedUpdate: () => ticks++ });
  const start = performance.now();
  loop.start();
  for (let i = 1; i <= 180; i++) {
    if (i === 61) loop.setFrameCap(30);
    if (i === 121) loop.setFrameCap(0);
    frame(start + (i * 1000) / 60);
  }
  expect(ticks).toBeGreaterThanOrEqual(178);
  expect(draws).toBeGreaterThanOrEqual(149);
  expect(draws).toBeLessThanOrEqual(151);
  expect(() => loop.setFrameCap(-10)).toThrow();
  expect(new PhonePacing(new URLSearchParams(), true).frameCap).toBe(30);
  expect(new PhonePacing(new URLSearchParams('bench=drive'), true).frameCap).toBe(0);
});
