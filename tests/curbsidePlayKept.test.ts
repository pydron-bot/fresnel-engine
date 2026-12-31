/**
 * The phone closes the page for its memory (a user's iPhone, on its second crossing between towns): what play was is
 * taken up again, once, and only when the page didn't go the ordinary way.
 */
import { describe, expect, it, vi } from 'vitest';
import { HANDOFF_VERSION, type Handoff, type HandoffStores } from '../examples/curbside-city/crossing';
import { playToTakeUp } from '../examples/curbside-city/crossingRuntime';
import { PLAYING_KEY, TAKEN_UP_KEY, endsPages, forgetPlay, keepPlayWhileOpen, playLeftBehind, writePlay } from '../examples/curbside-city/playKept';

const store = () => {
  const mem = new Map<string, string>();
  return { mem, getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
};
const at = (to: string, from = to): Handoff => ({
  v: HANDOFF_VERSION, at: 0, from, to, toName: to, fromName: from, lateral: 0, turn: 0, footSpeed: 0, health: 72, armour: 5, stars: 2, nitro: 0.5, hour: 21, night: 0.8, weather: 'rain',
  car: { archetype: 'sports', paint: 0x2563eb, health: 70, maxHealth: 100, burning: false, speed: 12 },
  ...(from === to ? { resume: { x: 289, z: -207, heading: 1 } } : {}),
}) as Handoff;
const two = (): HandoffStores & { local: ReturnType<typeof store>; session: ReturnType<typeof store> } => ({ local: store(), session: store() });

describe('a page the phone ended', () => {
  it('goes on where they were: the spot, the car, the stars', () => {
    const s = two();
    writePlay(at('sterling'), s);
    const h = playToTakeUp('sterling', s, () => true)!;
    expect([h.to, h.resume, h.stars, h.car?.archetype, h.health]).toEqual(['sterling', { x: 289, z: -207, heading: 1 }, 2, 'sports', 72]);
    expect(s.local.mem.has(PLAYING_KEY)).toBe(false);
    expect(playToTakeUp('sterling', s, () => true)).toBeNull();
  });

  it('ended while the next town was still coming: they come out on its road', () => {
    const s = two();
    writePlay(at('palmera', 'sterling'), s);
    const h = playToTakeUp('palmera', s, () => true)!;
    expect([h.from, h.to, h.resume]).toEqual(['sterling', 'palmera', undefined]);
  });

  it('once: ended again soon after, the title, and later it counts again', () => {
    const s = two(), t = 1_000_000;
    writePlay(at('city'), s, t);
    expect(playLeftBehind(s, 'city', t)).not.toBeNull();
    writePlay(at('city'), s, t + 20_000);
    expect(playLeftBehind(s, 'city', t + 25_000)).toBeNull();
    writePlay(at('city'), s, t + 400_000);
    expect(playLeftBehind(s, 'city', t + 402_000)).not.toBeNull();
  });

  it('left the ordinary way, at the title, another town, or long ago: nothing is taken up', () => {
    const s = two();
    writePlay(at('city'), s);
    forgetPlay(s);
    expect(playLeftBehind(s, 'city')).toBeNull();
    writePlay(at('city'), s);
    writePlay(null, s);
    expect(playLeftBehind(s, 'city')).toBeNull();
    writePlay(at('city'), s);
    expect(playLeftBehind(s, 'sterling')).toBeNull();
    writePlay(at('city'), s, Date.now() - 3_600_000);
    expect(playToTakeUp('city', s, () => true)).toBeNull();
    expect(s.local.mem.has(TAKEN_UP_KEY) && s.session.mem.has(PLAYING_KEY)).toBe(false);
  });

  it('works where a store is blocked, and only phones and tablets need it', () => {
    const blocked = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } };
    const s = { local: blocked, session: store() } as unknown as HandoffStores;
    writePlay(at('city'), s);
    expect(playLeftBehind(s, 'city')).not.toBeNull();
    expect([endsPages({ isPhone: true, isIPad: false }), endsPages({ isPhone: false, isIPad: true }), endsPages({ isPhone: false, isIPad: false })]).toEqual([true, true, false]);
  });
});

describe('ended in the first moment of a crossing', () => {
  it('the other town opens with everything they were bringing, though the tab and its session are gone', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const { graphFromMap } = await import('../examples/curbside-city/island/islandMap');
    const { crossingRoads, pointIn } = await import('../examples/curbside-city/crossing');
    const { Crossing } = await import('../examples/curbside-city/crossingRuntime');
    const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8'));
    const roads = crossingRoads({ id: 'city', roads: map.roads }, graphFromMap(map)), road = roads.find((r) => r.to === 'lowkey')!, out = pointIn(road, -2, 1), s = two();
    const mist = { set: () => {}, setNight: () => {}, card: () => {}, open: () => {} };
    const c = new Crossing({
      world: 'city', roads, mist, stores: s, name: (w: string) => w, player: (o: object) => Object.assign(o, { driving: true, x: out.x, z: out.z, heading: out.heading + Math.PI, speed: 20 }),
      carry: () => ({ car: at('city').car, health: 61, armour: 0, stars: 0, nitro: 0, hour: 3, weather: 'clear' }), night: () => 0, playing: () => true, busy: () => false, place: () => {}, takeCar: () => {}, restore: () => {}, leave: () => {}, notice: () => {},
    } as never);
    expect(c.left).toBe(false);
    c.update(1 / 60);
    expect(c.left).toBe(true);
    s.session.mem.clear();
    const h = playToTakeUp('lowkey', s, () => true)!;
    expect([h.from, h.to, h.health, h.resume]).toEqual(['city', 'lowkey', 61, undefined]);
  });
});

describe('a page on its way out', () => {
  it('writes nothing any more, whatever it is told after it was left; back from the browser\'s memory it does', () => {
    vi.useFakeTimers();
    const on: Record<string, (e?: unknown) => void> = {}, s = two(), doc = { visibilityState: 'visible', addEventListener: (k: string, f: () => void) => void (on[k] = f) };
    keepPlayWhileOpen({ stores: s, snapshot: () => at('city'), quiet: () => false }, { addEventListener: (k: string, f: () => void) => void (on[k] = f) } as never, doc as never);
    const kept = () => s.local.mem.has(PLAYING_KEY);
    expect(kept()).toBe(true);
    on.pagehide();
    on.visibilitychange();
    vi.advanceTimersByTime(10_000);
    expect(kept()).toBe(false);
    on.pageshow({ persisted: true });
    expect(kept()).toBe(true);
    doc.visibilityState = 'hidden';
    on.visibilitychange();
    vi.advanceTimersByTime(10_000);
    expect(kept()).toBe(false);
    vi.useRealTimers();
  });
});
