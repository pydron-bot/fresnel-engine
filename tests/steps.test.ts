import { describe, expect, it } from 'vitest';
import { allAtOnce, inSteps, named, type Steps } from '../src/index';

function* counting(to: number, log: number[] = []): Steps<number> {
  let sum = 0;
  for (let i = 1; i <= to; i++) {
    log.push(i);
    sum += i;
    yield `number ${i}`;
  }
  return sum;
}

describe('work in steps', () => {
  it('comes to the same all at once, in steps, and in steps that never rest', async () => {
    expect(allAtOnce(counting(4))).toBe(10);
    expect(await inSteps(counting(4))).toBe(10);
    expect(await inSteps(counting(4), () => Promise.resolve())).toBe(10);
  });

  it('tells the name of each piece as it is done, and goes on only after the rest it was given', async () => {
    const log: number[] = [], done: string[] = [];
    let go = () => {};
    const all = inSteps(counting(3, log), (name) => {
      done.push(name);
      return name === 'number 2' ? new Promise<void>((ok) => (go = ok)) : undefined;
    });
    // Without a rest there is none to wait for: both first numbers are done in the call itself.
    expect(log).toEqual([1, 2]);
    await Promise.resolve();
    expect(log).toEqual([1, 2]);
    go();
    expect(await all).toBe(6);
    expect(done).toEqual(['number 1', 'number 2', 'number 3']);
  });

  it('stops at the rest that is refused', async () => {
    const log: number[] = [];
    await expect(inSteps(counting(9, log), (name) => (name === 'number 3' ? Promise.reject(new Error('given up')) : undefined))).rejects.toThrow('given up');
    expect(log).toEqual([1, 2, 3]);
  });

  it('goes by one name where its own say too little', () => {
    const steps = named('sums', counting(2));
    expect([steps.next().value, steps.next().value, steps.next()]).toEqual(['sums', 'sums', { value: 3, done: true }]);
  });
});
