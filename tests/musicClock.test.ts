import { expect, it } from 'vitest';
import { MusicClock, inKey } from '../src/experimental/musicClock';

it('keeps bar boundaries and fractional positions on one reusable sample', () => {
  const clock = new MusicClock(108);
  expect(clock.seek(800 * 60 / 108 - 1e-11)).toBe(clock);
  expect(clock.step).toBe(3200);
  expect(clock.phase).toBe(0);
  clock.seek(0.25 * 60 / 108);
  expect(clock.step).toBe(1);
  expect(clock.phase).toBeCloseTo(0.25);
  expect(clock.nearest).toBeCloseTo(60 / 108 / 4);
  expect(clock.seek(-1).pulse).toBe(1);
});

it('samples a repeating lane across the loop with no missed-frame replay', () => {
  const c = new MusicClock(120);
  const lane = [0, 0, 0, 0.8];
  expect(c.seek(21.375).envelope(lane)).toBe(0.8);
  expect(c.seek(0.5).envelope(lane)).toBeCloseTo(0.8 * Math.exp(-1.3));
  expect(c.seek(0.5625).envelope(lane)).toBeCloseTo(0.8 * Math.exp(-1.95));
  expect(c.envelope([])).toBe(0);
  expect(c.envelope([0, 0])).toBe(0);
});

it('never steals reaction time and leaves late strikes immediate', () => {
  const c = new MusicClock(120).seek(0.11);
  expect(c.align(0.4, 0.1, 0.45)).toBe(0.45);
  expect(c.align(0.9, 0.1, 0.8)).toBeCloseTo(0.89);
  expect(c.align(0.72, 0.1)).toBe(0.72);
  expect(c.next(10, 0.5)).toBeCloseTo(10.03);
  expect(c.accentDelay(0.5)).toBeCloseTo(0.03);
  expect(c.accentDelay(0.25)).toBe(0);
  expect(c.next(10, 0)).toBeUndefined();
  expect(c.seek(0.126).accentDelay()).toBe(0);
  expect(c.next(10, 1)).toBeUndefined();
});

it('finds pitches across octaves and rejects invalid clocks', () => {
  const scale = [0, 2, 5, 7, 10];
  expect(inKey(61, 2, scale)).toBe(60);
  expect(inKey(59, 2, scale)).toBe(60);
  expect(inKey(61, -10, scale)).toBe(60);
  expect(() => inKey(60, 2, [])).toThrow();
  expect(() => new MusicClock(0)).toThrow();
  expect(() => new MusicClock(108, 0)).toThrow();
  expect(() => new MusicClock(108).seek(NaN)).toThrow();
});
