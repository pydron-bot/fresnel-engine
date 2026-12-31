/**
 * The place got ready behind the running one, as the page keeps it (`travel/placeAhead.ts`): one at a time, put aside
 * and gone on with, freed a little at a time once it is let go, and what the session report hears of it.
 */
import { describe, expect, it, vi } from 'vitest';
import { KEPT_FOR, PlaceAhead, type PlaceToBe } from '../examples/curbside-city/travel/placeAhead';

function page() {
  let now = 0;
  const log = { made: [] as string[], needs: [] as string[], notes: [] as string[], freed: 0, left: 0, steps: 0, settled: 0, atOnce: 0 };
  /** The pacer's turns: nobody gets one before `turn`. */
  const waiting: (() => void)[] = [];
  let room = true;
  const make = (map: string): PlaceToBe & { finish(state: 'ready' | 'failed'): void } => {
    let done!: () => void;
    const p = {
      map, state: 'preparing' as PlaceToBe['state'], pacer: { holding: false },
      get ready() { return this.state === 'ready'; },
      done: new Promise<void>((r) => (done = r)),
      hurry(need: string) { this.pacer.holding = false; log.needs.push(need); },
      rest() { this.pacer.holding = true; },
      finish(state: 'ready' | 'failed') { this.state = state; done(); },
      // Freed in three pieces, or at once.
      drop: (pace?: () => Promise<unknown>) => {
        p.state = 'dropped';
        const freed = { renderObjects: 1, textures: 1 } as never;
        if (!pace) return (log.atOnce++, freed);
        return (async () => { for (let i = 0; i < 3; i++) { await pace(); log.steps++; } return freed; })() as never;
      },
    };
    log.made.push(map);
    return p as never;
  };
  const ahead = new PlaceAhead({
    room: () => room, make, left: () => void log.left++, note: (t) => void log.notes.push(t), freed: () => void log.freed++,
    pacer: () => ({ next: () => new Promise<void>((r) => waiting.push(r)), settle: () => void log.settled++, hurry: vi.fn() }),
  }, () => now);
  const turn = async () => {
    waiting.shift()?.();
    for (let i = 0; i < 8; i++) await null;
  };
  return { ahead, log, turn, wait: (ms: number) => (now += ms), shut: () => (room = false) };
}

describe('the place ahead', () => {
  it('is not begun while the town they have come from is still in memory, and the road stays open', async () => {
    const { ahead, log } = page();
    let gone!: () => void;
    const pacer = { hurry: vi.fn() };
    ahead.behind(new Promise<void>((r) => (gone = r)), pacer);
    ahead.prepare('palmera', 'soon');
    expect(log.made).toEqual([]);
    expect(ahead.state('palmera')).toBe('preparing');
    // Picked on the map: somebody waits for it.
    const cleared = ahead.cleared();
    expect(pacer.hurry).toHaveBeenCalled();
    gone();
    await cleared;
    ahead.prepare('palmera', 'soon');
    expect(log.made).toEqual(['palmera']);
  });

  it('a town that could not be freed whole does not shut every road', async () => {
    const { ahead, log } = page();
    ahead.behind(Promise.reject(new Error('no')), { hurry: vi.fn() });
    await ahead.cleared();
    ahead.prepare('palmera', 'soon');
    expect(log.made).toEqual(['palmera']);
  });

  it('let go, it is freed a piece at a time, and the next one is not begun before the last piece', async () => {
    const { ahead, log, turn } = page();
    ahead.prepare('palmera', 'street');
    ahead.prepare('city', 'soon');
    expect(ahead.place).toBeNull();
    expect([log.steps, log.freed, log.atOnce]).toEqual([0, 0, 0]);
    for (let i = 0; i < 3; i++) {
      ahead.prepare('city', 'soon');
      expect(log.made).toEqual(['palmera']);
      // The road stays open meanwhile: no bank of mist for a second.
      expect(ahead.state('city')).toBe('preparing');
      expect(log.steps).toBe(i);
      await turn();
    }
    expect([log.steps, log.freed, log.settled]).toEqual([3, 1, 1]);
    ahead.prepare('city', 'soon');
    expect(log.made).toEqual(['palmera', 'city']);
    expect(log.needs).toEqual(['street', 'soon']);
  });

  it('for a change of map from the menu it goes at once', () => {
    const { ahead, log } = page();
    ahead.prepare('palmera', 'street');
    ahead.letGo(true);
    expect([log.atOnce, log.freed, log.left]).toEqual([1, 1, 1]);
    expect(ahead.can('city')).toBe(true);
  });

  it('is closed where there is no room, or where it failed, and tells what became of it', async () => {
    const { ahead, log, shut } = page();
    ahead.prepare('palmera', 'ahead');
    (ahead.place as never as { finish(s: string): void }).finish('failed');
    await null;
    await null;
    expect(ahead.place).toBeNull();
    expect(ahead.state('palmera')).toBe('closed');
    expect(ahead.state('city')).toBe('preparing');
    ahead.prepare('palmera', 'ahead');
    expect(log.made).toEqual(['palmera']);
    ahead.prepare('city', 'ahead');
    (ahead.place as never as { finish(s: string): void }).finish('ready');
    await null;
    await null;
    expect(ahead.state('city')).toBe('ready');
    expect(log.notes).toEqual(['palmera: getting ready', 'palmera: failed', 'city: getting ready', 'city: ready']);
    shut();
    expect(ahead.state('sterling')).toBe('closed');
  });

  it('someone who turns off and back all evening doesn’t fill the session report', () => {
    const { ahead, log, wait } = page();
    ahead.prepare('city', 'street');
    for (let i = 0; i < 100; i++) {
      wait(1000);
      ahead.rest();
      ahead.rest();
      ahead.prepare('city', 'street');
    }
    // Told every half minute, each with the word that it went on.
    expect(log.notes.slice(0, 5)).toEqual(['city: getting ready', 'city: put aside', 'city: goes on', 'city: put aside', 'city: goes on']);
    expect(log.notes.length).toBeLessThan(10);
    expect(ahead.place?.pacer.holding).toBe(false);
  });

  it('far from every road out it is put aside, and let go only once that has lasted', () => {
    const { ahead, log, wait } = page();
    ahead.prepare('lowkey', 'street');
    // Round the lake and back, twice.
    for (let i = 0; i < 2; i++) {
      for (let t = 0; t < KEPT_FOR - 2000; t += 1000) (wait(1000), ahead.away());
      expect([ahead.place?.map, ahead.place?.pacer.holding]).toEqual(['lowkey', true]);
      if (i) ahead.prepare('lowkey', 'street');
      else ahead.rest();
    }
    expect(log.made).toEqual(['lowkey']);
    for (let t = 0; t <= KEPT_FOR; t += 1000) (ahead.away(), wait(1000));
    expect([ahead.place, log.notes.at(-1)]).toEqual([null, 'lowkey: let go']);
    ahead.away();
  });
});
