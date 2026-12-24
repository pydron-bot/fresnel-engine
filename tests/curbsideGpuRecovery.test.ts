/**
 * 6.14.1: when the GPU goes (a user's iPhone, after crossing City → Low Key → City: `createCommandEncoder` thrown
 * every frame), the game stops and reloads once into the same map with play picked up where it was; a second loss
 * soon after gives up with one card instead of looping. And before a crossing navigates, the GPU is let go.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { HANDOFF_KEY, crossingRoads, pointIn, readHandoff, storeHandoff, type CrossingRoad, type HandoffStores } from '../examples/curbside-city/crossing';
import { Crossing, waitingHandoff, type CrossingDeps, type CrossingPlayer } from '../examples/curbside-city/crossingRuntime';
import type { CrossingMist } from '../examples/curbside-city/crossingMist';
import { RECOVERY_KEY, RETRY_WINDOW, recoverFromGpuLoss, releaseThenGo, resetRecoveryForTests, type RecoveryDeps } from '../examples/curbside-city/gpuRecovery';

const load = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
const roadsOf = (id: string): CrossingRoad[] => {
  const map = load(id);
  return crossingRoads({ id, roads: map.roads as unknown as { nodes: Array<{ link?: string }> } }, graphFromMap(map));
};

function memStores() {
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
  const stores: HandoffStores = { session: store, local: null };
  return { mem, stores };
}

function crossingFor(world: string, stores: HandoffStores, me: CrossingPlayer) {
  const log = { placed: [] as number[][], cards: [] as Array<string | null>, took: [] as unknown[], restored: [] as number[] };
  const mist = { set: () => {}, setNight: () => {}, card: (s: string | null, n = '') => void log.cards.push(s === null ? null : `${s}|${n}`) } as unknown as CrossingMist;
  const deps: CrossingDeps = {
    world, roads: roadsOf(world), mist, stores,
    name: (w) => ({ city: 'THE CITY', lowkey: 'LOW KEY' })[w] ?? w,
    player: (out) => Object.assign(out, me),
    carry: () => ({ car: { archetype: 'sports', paint: 0x2563eb, health: 70, maxHealth: 100, burning: false, speed: me.speed }, health: 80, armour: 20, stars: 3, nitro: 0.4, hour: 22.5, weather: 'rain' }),
    night: () => 0.9,
    playing: () => true,
    busy: () => false,
    place: (x, z, h, s) => void log.placed.push([x, z, h, s]),
    takeCar: (c) => void log.took.push(c),
    restore: (_h, stars) => void log.restored.push(stars),
    leave: () => {},
    notice: () => {},
  };
  return { c: new Crossing(deps), log };
}

afterEach(() => resetRecoveryForTests());

describe('a lost GPU: reload once into the same map, play kept (6.14.1)', () => {
  it('the snapshot comes back on the same map where it was (BACK IN, the stars kept), and only there', () => {
    const { mem, stores } = memStores();
    // On the City's bridge, just arrived from Low Key and mid-bust.
    const spot = pointIn(roadsOf('city')[0], 60, 1);
    const me = { driving: true, x: spot.x, z: spot.z, heading: spot.heading, speed: 8 };
    const here = crossingFor('city', stores, me);
    const h = here.c.snapshot()!;
    expect(h.from).toBe('city');
    expect(h.to).toBe('city');
    expect(storeHandoff(h, stores)).toBe(true);
    // Read back on another map: not for it.
    expect(readHandoff(mem.get(HANDOFF_KEY)!, 'lowkey', Date.now(), { archetype: () => true })).toBeNull();
    const back = waitingHandoff('city', stores, (a) => a === 'sports')!;
    expect(back.resume).toEqual({ x: spot.x, z: spot.z, heading: spot.heading });
    const there = crossingFor('city', stores, { driving: true, x: 0, z: 0, heading: 0, speed: 0 });
    expect(there.c.arrive(back)).toBe(true);
    expect(there.log.placed).toEqual([[spot.x, spot.z, spot.heading, 8]]);
    expect(there.log.restored).toEqual([3]);
    expect(there.log.cards[0]).toBe('BACK IN|THE CITY');
    expect((there.log.took[0] as { archetype: string }).archetype).toBe('sports');
    // The mist lifts as on an arrival.
    for (let i = 0; i < 90; i++) there.c.update(1 / 30);
    expect(there.c.busy).toBe(false);
  });

  it('a resume spot is only read for the map it was taken on', () => {
    const text = JSON.stringify({ v: 1, at: 1000, from: 'lowkey', to: 'city', resume: { x: 5, z: 6, heading: 1 } });
    expect(readHandoff(text, 'city', 1000, { archetype: () => true })!.resume).toBeUndefined();
    const bad = JSON.stringify({ v: 1, at: 1000, from: 'city', to: 'city', resume: { x: 1e9, z: 6 } });
    expect(readHandoff(bad, 'city', 1000, { archetype: () => true })!.resume).toBeUndefined();
  });

  it('a boot that takes over a minute still picks play up; a hand-off left from before the page loaded does not', () => {
    const { stores } = memStores();
    const spot = pointIn(roadsOf('city')[0], 60, 1);
    const h = crossingFor('city', stores, { driving: true, x: spot.x, z: spot.z, heading: 0, speed: 0 }).c.snapshot()!;
    const began = performance.timeOrigin;
    vi.useFakeTimers({ toFake: ['Date'], now: began + 95_000 });
    try {
      storeHandoff({ ...h, at: Math.round(began) - 1500 }, stores);
      expect(waitingHandoff('city', stores, () => true)?.resume).toBeDefined();
      storeHandoff({ ...h, at: Math.round(began) - 61_000 }, stores);
      expect(waitingHandoff('city', stores, () => true)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  function deps(stores: HandoffStores, now: number) {
    const calls: string[] = [];
    let released!: () => void;
    const d: RecoveryDeps = {
      loop: { stop: () => void calls.push('stop') },
      pipeline: { release: () => (calls.push('release'), new Promise<void>((r) => (released = r))) },
      snapshot: () => ({ v: 1, at: 0, from: 'city', to: 'city', toName: 'THE CITY', fromName: 'THE CITY', lateral: 0, turn: 0, car: null, footSpeed: 0, health: 50, armour: 0, stars: 2, nitro: 0, hour: 22, night: 1, weather: 'clear', resume: { x: 1, z: 2, heading: 0 } }),
      stores,
      save: () => void calls.push('save'),
      cover: () => void calls.push('cover'),
      reload: () => void calls.push('reload'),
      giveUp: () => void calls.push('give up'),
      now,
    };
    return { d, calls, release: () => released() };
  }

  it('stops, saves, keeps play, covers the screen, lets the GPU go, then reloads; once per page', async () => {
    const { mem, stores } = memStores();
    const now = Date.now();
    const r = deps(stores, now);
    expect(recoverFromGpuLoss('Render frame error (WebGPU): createCommandEncoder', r.d)).toBe('reloading');
    expect(r.calls).toEqual(['stop', 'save', 'cover']);
    // Every later frame or loss on this page: nothing more.
    expect(recoverFromGpuLoss('again', r.d)).toBe('already');
    await new Promise((res) => setTimeout(res, 5));
    expect(r.calls).toEqual(['stop', 'save', 'cover', 'release']);
    r.release();
    await new Promise((res) => setTimeout(res, 5));
    expect(r.calls.at(-1)).toBe('reload');
    expect(JSON.parse(mem.get(HANDOFF_KEY)!).resume).toEqual({ x: 1, z: 2, heading: 0 });
    expect(Number(mem.get(RECOVERY_KEY))).toBe(now);
  });

  it('lost again soon after a recovery: one card, no reload loop; long after: recovers again', () => {
    const { mem, stores } = memStores();
    const now = Date.now();
    mem.set(RECOVERY_KEY, String(now - 20_000));
    const r = deps(stores, now);
    expect(recoverFromGpuLoss('WebGPU device lost (unknown)', r.d)).toBe('gave-up');
    expect(r.calls).toEqual(['stop', 'give up']);
    resetRecoveryForTests();
    mem.set(RECOVERY_KEY, String(now - RETRY_WINDOW - 1));
    const r2 = deps(stores, now);
    expect(recoverFromGpuLoss('WebGPU device lost (unknown)', r2.d)).toBe('reloading');
  });

  it('before navigating: the loop stopped, the GPU let go (or given up on after 1.5 s), then away', async () => {
    vi.useFakeTimers();
    try {
      const calls: string[] = [];
      const p = releaseThenGo({ stop: () => void calls.push('stop') }, { release: () => (calls.push('release'), new Promise<void>(() => {})) }, () => void calls.push('go'));
      expect(calls).toEqual(['stop']);
      await vi.advanceTimersByTimeAsync(1);
      expect(calls).toEqual(['stop', 'release']);
      await vi.advanceTimersByTimeAsync(1500);
      await p;
      expect(calls).toEqual(['stop', 'release', 'go']);
    } finally {
      vi.useRealTimers();
    }
  });
});
