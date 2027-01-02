import { describe, expect, it } from 'vitest';
import { inTurns } from '../src/webgpu/core/inTurns';

/** Runs that end when they are told to. */
function runs() {
  const open = new Map<number, { ok(): void; no(e: Error): void }>();
  const begun: number[] = [];
  const run = (n: number) => new Promise<void>((ok, no) => { begun.push(n); open.set(n, { ok, no }); });
  return { open, begun, run };
}
const tick = () => new Promise((r) => setTimeout(r));

describe('inTurns', () => {
  it('has only so many under way, and does every one', async () => {
    const { open, begun, run } = runs();
    let done = false;
    const all = inTurns([0, 1, 2, 3, 4], { atOnce: 2 }, run).then(() => { done = true; });
    expect(begun).toEqual([0, 1]);
    open.get(1)!.ok(); await tick();
    expect(begun).toEqual([0, 1, 2]);
    for (const n of [0, 2]) open.get(n)!.ok();
    await tick();
    expect(begun).toEqual([0, 1, 2, 3, 4]);
    expect(done).toBe(false);
    for (const n of [3, 4]) open.get(n)!.ok();
    await all;
    expect(done).toBe(true);
  });

  it('does all at once where it may, and nothing for nothing', async () => {
    const { open, begun, run } = runs();
    const all = inTurns([0, 1, 2], {}, run);
    expect(begun).toEqual([0, 1, 2]);
    for (const { ok } of open.values()) ok();
    await all;
    await inTurns([], { atOnce: 2 }, run);
  });

  it('fails with the first that does, and begins no new one', async () => {
    const { open, begun, run } = runs();
    const all = inTurns([0, 1, 2, 3], { atOnce: 2 }, run);
    open.get(0)!.no(new Error('no such program'));
    await expect(all).rejects.toThrow('no such program');
    open.get(1)!.ok(); await tick();
    expect(begun).toEqual([0, 1]);
  });

  it('begins no new one as soon as they are no longer wanted', async () => {
    const { open, begun, run } = runs();
    let wanted = true;
    const all = inTurns([0, 1, 2, 3], { atOnce: 2, wanted: () => wanted }, run);
    wanted = false;
    open.get(0)!.ok();
    await expect(all).rejects.toThrow('No longer wanted');
    open.get(1)!.ok(); await tick();
    expect(begun).toEqual([0, 1]);
  });
});
