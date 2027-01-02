import { describe, expect, it } from 'vitest';
import { details, type History } from '../src/experimental/buildings/history';
import type { Point } from '../src/experimental/buildings/layout';
import type { Paint } from '../src/experimental/buildings/surface';

describe('Job 446 — roof repair material follows roof kind', () => {
  const roofQuad: Point[] = [
    [-4, 3.5, 0],
    [4, 3.5, 0],
    [4, 5.2, -3],
    [-4, 5.2, -3],
  ];

  it('repairs a reed/straw roof with lighter newer reed even in later periods (never iron)', () => {
    const h: History = { built: 1920, viewed: 2020, wealth: 50, upkeep: 40 };
    const emitted: Array<{ paint: Paint; tone: number; color: number }> = [];
    details(h, 7, 0, 500, [roofQuad], (_p, paint, tone, color) => {
      emitted.push({ paint, tone, color });
    }, ['reed']);
    expect(emitted.length).toBeGreaterThan(0);
    for (const patch of emitted) {
      expect(patch.paint).toBe('reed');
      expect(patch.tone).toBeGreaterThan(0.95);
    }
  });

  it('uses iron repairs only on hard (non-reed) roofs in period >= 1', () => {
    const h: History = { built: 1920, viewed: 2020, wealth: 50, upkeep: 40 };
    const emitted: Array<{ paint: Paint; tone: number }> = [];
    details(h, 7, 0, 500, [roofQuad], (_p, paint, tone) => {
      emitted.push({ paint, tone });
    }, ['facade']);
    expect(emitted.length).toBeGreaterThan(0);
    for (const patch of emitted) {
      expect(patch.paint).toBe('iron');
    }
  });

  it('falls back to period check when surfacePaints is omitted', () => {
    const oldStraw: History = { built: 1760, viewed: 1850, wealth: 50, upkeep: 50 };
    const newer: History = { built: 1910, viewed: 2000, wealth: 50, upkeep: 50 };
    const a: Paint[] = [];
    const b: Paint[] = [];
    details(oldStraw, 3, 0, 500, [roofQuad], (_p, paint) => a.push(paint));
    details(newer, 3, 0, 500, [roofQuad], (_p, paint) => b.push(paint));
    expect(a.every((p) => p === 'reed')).toBe(true);
    expect(b.every((p) => p === 'iron')).toBe(true);
  });
});
