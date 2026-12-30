import { describe, expect, it } from 'vitest';
import {
  ALL_PAPER_PATTERNS,
  PAPER_MAX_INSTANCES,
  createPaperPattern,
  evaluateFoldPositions,
  evaluateTroubleToBoatMove,
  rotatePointAroundAxis,
} from '../src/experimental/paper';

describe('paper that folds: patterns, creases, and silhouettes', () => {
  it('defines all four everyday paper patterns with fold lines, two sides, and persistent creases', () => {
    expect(ALL_PAPER_PATTERNS).toEqual(['boat', 'crane', 'fan', 'popup_door']);
    for (const id of ALL_PAPER_PATTERNS) {
      const p = createPaperPattern(id);
      expect(p.foldLines.length, id).toBeGreaterThanOrEqual(4);
      expect(p.outerColor.toLowerCase(), id).not.toBe(p.innerColor.toLowerCase());
      expect(p.vertexCount, id).toBeGreaterThan(10);
      expect(p.triCount, id).toBeGreaterThan(10);
      let maxCrease = 0;
      for (let i = 0; i < p.vertexCount; i++) {
        expect(Number.isFinite(p.foldedPositions[i * 3])).toBe(true);
        expect(Number.isFinite(p.creases[i])).toBe(true);
        if (p.creases[i] > maxCrease) maxCrease = p.creases[i];
      }
      expect(maxCrease, id).toBeGreaterThan(0.75);
    }
  });

  it('produces an unmistakable folded paper boat silhouette (keel, gunwales, prow, stern, central sail)', () => {
    const boat = createPaperPattern('boat');
    const out = new Float32Array(boat.vertexCount * 3);
    evaluateFoldPositions(boat, 1.0, out);

    // 5x5 grid: row 2 col 2 is center sail peak; row 2 col 0/4 are bow/stern; row 0/4 col 2 are keel.
    const pt = (r: number, c: number) => {
      const i = (r * 5 + c) * 3;
      return { x: out[i], y: out[i + 1], z: out[i + 2] };
    };
    const sailPeak = pt(2, 2);
    const bow = pt(2, 0);
    const stern = pt(2, 4);
    const gunwaleL = pt(1, 2);
    const gunwaleR = pt(3, 2);
    const keelL = pt(0, 2);

    expect(sailPeak.y).toBeGreaterThan(bow.y + 0.1);
    expect(sailPeak.y).toBeGreaterThan(stern.y + 0.1);
    expect(bow.y).toBeGreaterThan(gunwaleL.y);
    expect(gunwaleL.y).toBeGreaterThan(keelL.y + 0.1);
    expect(Math.abs(gunwaleL.z - gunwaleR.z)).toBeGreaterThan(0.4);
  });

  it('rotates hinge points isometrically with Rodrigues math', () => {
    const out = new Float32Array(3);
    // Rotate (1, 0, 0) by +90 deg around +Y through origin -> (0, 0, -1).
    rotatePointAroundAxis(1, 0, 0, 0, 0, 0, 0, 1, 0, Math.PI * 0.5, out, 0);
    expect(out[0]).toBeCloseTo(0, 5);
    expect(out[1]).toBeCloseTo(0, 5);
    expect(out[2]).toBeCloseTo(-1, 5);
    // Edge length from origin stays strictly 1.0.
    expect(Math.hypot(out[0], out[1], out[2])).toBeCloseTo(1, 5);
  });

  it('folds a crumpled trouble into a boat and floats off in one continuous move without a jump', () => {
    const boat = createPaperPattern('boat');
    const prev = new Float32Array(boat.vertexCount * 3);
    const cur = new Float32Array(boat.vertexCount * 3);
    const steps = 120;
    let maxRootJump = 0;
    let maxVertexJump = 0;
    let prevSample = evaluateTroubleToBoatMove(0);
    evaluateFoldPositions(boat, prevSample.foldProgress, prev, prevSample.crumple);

    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sample = evaluateTroubleToBoatMove(t);
      evaluateFoldPositions(boat, sample.foldProgress, cur, sample.crumple);

      const rootJump = Math.hypot(
        sample.position[0] - prevSample.position[0],
        sample.position[1] - prevSample.position[1],
        sample.position[2] - prevSample.position[2],
      );
      if (rootJump > maxRootJump) maxRootJump = rootJump;

      for (let i = 0; i < boat.vertexCount; i++) {
        const o = i * 3;
        const d = Math.hypot(cur[o] - prev[o], cur[o + 1] - prev[o + 1], cur[o + 2] - prev[o + 2]);
        if (d > maxVertexJump) maxVertexJump = d;
      }

      // Crease memory never disappears once formed.
      expect(sample.creaseMemory).toBeGreaterThanOrEqual(prevSample.creaseMemory - 1e-5);
      // Horizontal drift is monotonic forward once floating.
      expect(sample.position[0]).toBeGreaterThanOrEqual(prevSample.position[0] - 1e-5);

      prev.set(cur);
      prevSample = sample;
    }

    const start = evaluateTroubleToBoatMove(0);
    const end = evaluateTroubleToBoatMove(1);
    expect(start.crumple).toBeCloseTo(1, 5);
    expect(start.foldProgress).toBeCloseTo(0, 5);
    expect(end.crumple).toBeCloseTo(0, 5);
    expect(end.foldProgress).toBeCloseTo(1, 5);
    expect(end.floating).toBeCloseTo(1, 5);
    expect(end.position[0]).toBeGreaterThan(2.0);
    // Strict continuity: no pops or teleports anywhere in the 120-step sweep!
    expect(maxRootJump).toBeLessThan(0.06);
    expect(maxVertexJump).toBeLessThan(0.05);
  });

  it('caps instanced paper budgets cleanly across tiers', () => {
    expect(PAPER_MAX_INSTANCES.phone).toBeLessThanOrEqual(32);
    expect(PAPER_MAX_INSTANCES.high).toBeGreaterThanOrEqual(128);
  });
});
