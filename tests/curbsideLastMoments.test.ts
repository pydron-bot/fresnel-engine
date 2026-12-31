import { describe, expect, it } from 'vitest';
import { ENDS, ENDS_KEY, LastMoments, NOW_KEY, endInWords } from '../examples/curbside-city/lastMoments';

function shelf() {
  const mem = new Map<string, string>();
  return { mem, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
}
const LOST = 'WebGPU device lost (destroyed): GPU memory/driver reset';

describe('what the game was doing when it was cut short', () => {
  it('is found by the next page, when this one ended without a word', () => {
    const s = shelf(); let t = 1_000_000;
    const page = new LastMoments(s, () => t);
    expect(page.told).toBe('never');
    page.doing('playing', 'city');
    page.doing('playing', 'sterling');
    t += 125_000;
    page.doing('crossing, asset: props begun', 'palmera');
    const next = new LastMoments(s, () => t + 9000);
    expect(next.told).toContain('page closed by the device, 2.1 min after opening, city > sterling > palmera: crossing, asset: props begun');
    expect(s.mem.has(NOW_KEY)).toBe(false);
  });

  it('says nothing of a page that was left, and tells one put away from one in use', () => {
    const s = shelf();
    const left = new LastMoments(s);
    left.doing('playing', 'city');
    left.left();
    left.doing('playing', 'city');
    expect(new LastMoments(s).told).toBe('never');
    const away = new LastMoments(s);
    away.doing('playing', 'city');
    away.away(true);
    expect(new LastMoments(s).told).toContain('closed in the background');
  });

  it('comes back from the browser\'s memory', () => {
    const s = shelf(), page = new LastMoments(s);
    page.doing('playing', 'city');
    page.left();
    page.back();
    expect(new LastMoments(s).told).toContain('city: playing');
  });

  it('keeps the browser\'s own words when the graphics go, once, also over the reload that follows', () => {
    const s = shelf(), page = new LastMoments(s);
    page.doing('playing', 'sterling');
    page.lost(LOST);
    page.lost('again');
    page.doing('playing', 'sterling');
    page.left();
    const told = new LastMoments(s).told;
    expect(told).toContain(`the browser's graphics process ended [${LOST}]`);
    expect(told.split(' · ')).toHaveLength(1);
    expect(endInWords({ at: 0, opened: 0, towns: ['city'], doing: 'playing', lost: 'WebGPU device lost (unknown): x' })).toContain('graphics lost');
  });

  it(`keeps the last ${ENDS}, and does without a store that refuses`, () => {
    const s = shelf();
    for (let i = 0; i < ENDS + 3; i++) new LastMoments(s).doing(`step ${i}`, 'city');
    const page = new LastMoments(s);
    expect(page.told.split(' · ')).toHaveLength(ENDS);
    expect(page.told).toMatch(new RegExp(`^\\S+ page closed.*step ${ENDS + 2} `));
    s.mem.set(ENDS_KEY, '{'); s.mem.set(NOW_KEY, 'no');
    expect(new LastMoments(s).told).toBe('never');
    const refuse = { getItem: () => null, setItem: () => { throw new Error('full'); }, removeItem: () => { throw new Error('no'); } };
    expect(() => { const p = new LastMoments(refuse); p.doing('playing', 'city'); p.lost('x'); p.left(); }).not.toThrow();
    expect(new LastMoments(null).told).toBe('never');
  });
});
