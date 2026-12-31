import { describe, expect, it } from 'vitest';
import { DONE_KEY, KEPT, NOW_KEY, cutShort, finish, note, runs, size, told, type Run } from '../examples/memory-test/runs';

const store = () => {
  const mem = new Map<string, string>();
  return { mem, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
};
const run = (held: number, more: Partial<Run> = {}): Run => ({ kind: 'both', held, asked: 32, at: 1, ...more });

describe('what a memory test leaves behind', () => {
  it('a page closed without a word: the next visit says how far it got, once', () => {
    const s = store();
    note(s, run(640));
    note(s, run(672, { api: 'WebGPU' }));
    expect(told(cutShort(s)!)).toBe('The browser closed the page after 672 MB');
    expect(cutShort(s)).toBeNull();
    expect(runs(s)).toHaveLength(1);
    expect(runs(s)[0].api).toBe('WebGPU');
  });

  it('closed while nobody saw it is no result', () => {
    const s = store();
    note(s, run(300, { away: true }));
    expect(cutShort(s)!.end).toBe('background');
  });

  it('stopped or left: nothing to take up', () => {
    const s = store();
    note(s, run(300));
    finish(s, run(300), 'left');
    expect(s.mem.has(NOW_KEY)).toBe(false);
    expect(cutShort(s)).toBeNull();
    expect(told(runs(s)[0])).toBe('You left at 300 MB');
  });

  it('keeps the newest runs, and survives what it cannot read', () => {
    const s = store();
    for (let i = 1; i <= KEPT + 3; i++) finish(s, run(i), 'closed');
    expect(runs(s)).toHaveLength(KEPT);
    expect(runs(s)[0].held).toBe(KEPT + 3);
    s.setItem(DONE_KEY, '{oops');
    s.setItem(NOW_KEY, '5');
    expect(runs(s)).toEqual([]);
    expect(cutShort(s)).toBeNull();
  });

  it('writes sizes as people do', () => {
    expect([size(0), size(992), size(1536)]).toEqual(['0 MB', '992 MB', '1.50 GB']);
  });
});
