/**
 * 6.17.1 uniform upload merging (src/webgpu/core/uniformUploads.ts): nearby dirty ranges of a uniform buffer become
 * one upload, on whichever backend `updateBinding` belongs to. Measured on a real GPU in Render Lab (CHANGELOG 6.17.1).
 */
import { describe, expect, it } from 'vitest';
import { GAP_BYTES, installUniformUploadMerge, mergeRanges } from '../src/webgpu/core/uniformUploads';

const R = (...p: [number, number][]) => p.map(([start, count]) => ({ start, count }));

describe('mergeRanges', () => {
  it('merges ranges within the gap, keeps far ones apart', () => {
    const r = R([0, 4], [8, 4], [16, 16], [600, 4], [612, 2]);
    expect(mergeRanges(r, 256)).toBe(2);
    expect(r).toEqual(R([0, 32], [600, 14]));
  });
  it('merges exactly adjacent ranges, leaves a single range or an empty list alone', () => {
    const r = R([0, 4], [4, 4]);
    mergeRanges(r, 0);
    expect(r).toEqual(R([0, 8]));
    expect(mergeRanges(R([5, 1]), 10)).toBe(1);
    expect(mergeRanges([], 10)).toBe(0);
  });
  it('leaves unsorted or overlapping lists as three gave them', () => {
    const r = R([16, 4], [0, 4]);
    expect(mergeRanges(r, 256)).toBe(2);
    expect(r).toEqual(R([16, 4], [0, 4]));
    const o = R([0, 8], [4, 8]);
    expect(mergeRanges(o, 256)).toBe(2);
  });
});

describe('installUniformUploadMerge', () => {
  it('wraps a backend\'s updateBinding once, merging by the gap in bytes of the buffer\'s element size', () => {
    const seen: { start: number; count: number }[][] = [];
    const backend = { updateBinding(b: { updateRanges: { start: number; count: number }[] }) { seen.push(b.updateRanges.map((x) => ({ ...x }))); } };
    installUniformUploadMerge(backend);
    installUniformUploadMerge(backend); // no double wrap
    const near = GAP_BYTES / 4; // Float32 elements
    backend.updateBinding({ buffer: new Float32Array(4096), updateRanges: R([0, 4], [4 + near, 4], [4 + near + 4 + near + 1, 4]) } as never);
    expect(seen[0]).toEqual(R([0, 8 + near], [9 + 2 * near, 4]));
    backend.updateBinding({ buffer: new Float32Array(16), updateRanges: [] } as never);
    expect(seen[1]).toEqual([]);
  });
});
