import { describe, expect, it } from 'vitest';
import {
  BANNER_SECONDS,
  ROLL_RATE,
  clock,
  formatActivityTimer,
  rollCashStep,
} from '../examples/curbside-city/ui/progressHud';

describe('Phase 5: ProgressHud 1:1 logic (against original src/ui/progressHud.ts)', () => {
  it('matches original constants (ROLL_RATE = 5, BANNER_SECONDS = 2.2)', () => {
    expect(ROLL_RATE).toBe(5);
    expect(BANNER_SECONDS).toBe(2.2);
  });

  it('clock() formats seconds as m:ss identically to original', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(-5)).toBe('0:00');
    expect(clock(9.9)).toBe('0:09');
    expect(clock(60)).toBe('1:00');
    expect(clock(75)).toBe('1:15');
    expect(clock(125.7)).toBe('2:05');
  });

  it('formatActivityTimer() uses whole seconds above 10s and tenths below 10s, with parity keys', () => {
    expect(formatActivityTimer(null)).toEqual({ key: -1, text: '' });

    // Above tenthsBelow (10s): ceil(s), even key
    const t65 = formatActivityTimer(64.2);
    expect(t65.text).toBe('1:05');
    expect(t65.key % 2).toBe(0);

    const t10 = formatActivityTimer(10.0);
    expect(t10.text).toBe('0:10');
    expect(t10.key % 2).toBe(0);

    // Below tenthsBelow (10s): floor tenths, odd key
    const t99 = formatActivityTimer(9.94);
    expect(t99.text).toBe('9.9');
    expect(t99.key % 2).toBe(1);

    const t03 = formatActivityTimer(0.37);
    expect(t03.text).toBe('0.3');
    expect(t03.key % 2).toBe(1);

    // Custom tenthsBelow >= 60 uses clock() + tenths
    const t65t = formatActivityTimer(65.4, 120);
    expect(t65t.text).toBe('1:05.4');
    expect(t65t.key % 2).toBe(1);
  });

  it('rollCashStep() matches exponential ROLL_RATE=5 curve with $1/frame floor and $0.5 snap', () => {
    // Large delta: pure exponential step
    const dt = 1 / 60;
    const expected = 1000 * (1 - Math.exp(-5 * dt));
    expect(rollCashStep(0, 1000, dt)).toBeCloseTo(expected, 9);

    // Tiny remaining delta: minimum $1/frame crawl floor (not stalling)
    expect(rollCashStep(995, 1000, dt)).toBe(996);

    // Within 0.5 of target: snaps cleanly to exact target
    expect(rollCashStep(999.7, 1000, dt)).toBe(1000);

    // Downward roll (spending cash)
    expect(rollCashStep(500, 495, dt)).toBe(499);
    expect(rollCashStep(500, 500, dt)).toBe(500);
  });
});
