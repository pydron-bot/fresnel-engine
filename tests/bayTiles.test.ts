import { describe, expect, test } from 'vitest';
import { TileStream } from '../src/experimental/tileStream';

interface PendingLoad {
  readonly id: string;
  readonly signal: AbortSignal;
  settled: boolean;
  resolve: (value: string) => void;
  reject: (error: Error) => void;
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

function harness(options: { concurrency?: number; capacity?: number } = {}) {
  const pending: PendingLoad[] = [];
  const log: string[] = [];
  const mounted = new Map<string, number>();
  const violations: string[] = [];
  let mountCalls = 0;
  let onMount: (id: string, lod: number) => void = () => undefined;

  const stream = new TileStream<string>({
    ...options,
    load: (id, signal) =>
      new Promise<string>((resolve, reject) => {
        const entry: PendingLoad = {
          id,
          signal,
          settled: false,
          resolve: (value) => {
            entry.settled = true;
            resolve(value);
          },
          reject: (error) => {
            entry.settled = true;
            reject(error);
          },
        };
        pending.push(entry);
      }),
    mount: (id, data, lod) => {
      if (mounted.has(id)) violations.push(`double mount ${id}`);
      mounted.set(id, lod);
      mountCalls++;
      onMount(id, lod);
      log.push(`mount:${id}:${lod}:${data}`);
    },
    unmount: (id) => {
      if (!mounted.delete(id)) violations.push(`unmount of unmounted ${id}`);
      log.push(`unmount:${id}`);
    },
  });

  const loadsOf = (id: string): PendingLoad[] => pending.filter((p) => p.id === id);
  const active = (): PendingLoad[] => pending.filter((p) => !p.settled && !p.signal.aborted);
  return {
    stream,
    pending,
    log,
    mounted,
    violations,
    loadsOf,
    active,
    mountCalls: () => mountCalls,
    resetMountCalls: () => {
      mountCalls = 0;
    },
    setOnMount: (fn: (id: string, lod: number) => void) => {
      onMount = fn;
    },
    /** Resolve the oldest unsettled load of `id`. */
    async resolve(id: string, value = `data:${id}`): Promise<void> {
      const entry = pending.find((p) => p.id === id && !p.settled);
      if (entry === undefined) throw new Error(`no pending load for ${id}`);
      entry.resolve(value);
      await flush();
    },
    async reject(id: string): Promise<void> {
      const entry = pending.find((p) => p.id === id && !p.settled);
      if (entry === undefined) throw new Error(`no pending load for ${id}`);
      entry.reject(new Error(`boom ${id}`));
      await flush();
    },
  };
}

const req = (id: string, lod = 0) => ({ id, lod });

describe('TileStream', () => {
  test('mounts only inside update, in priority order, limited by budget', async () => {
    const h = harness();
    h.stream.update([req('a'), req('b'), req('c')], 2);
    expect(h.pending.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    for (const id of ['c', 'a', 'b']) await h.resolve(id);
    expect(h.stream.count).toBe(0); // loads finishing never mount by themselves

    h.stream.update([req('a'), req('b'), req('c')], 2);
    expect(h.log).toEqual(['mount:a:0:data:a', 'mount:b:0:data:b']);
    h.stream.update([req('a'), req('b'), req('c')], 2);
    expect(h.log[2]).toBe('mount:c:0:data:c');
    expect(h.stream.count).toBe(3);
    expect(h.violations).toEqual([]);
  });

  test('priority wins over load completion order', async () => {
    const h = harness();
    h.stream.update([req('far'), req('near')], 1);
    await h.resolve('near');
    await h.resolve('far');
    h.stream.update([req('near'), req('far')], 1); // priorities flipped as the camera moved
    expect(h.log).toEqual(['mount:near:0:data:near']);
  });

  test('camera travel: an aborted in-flight load never mounts, even if it resolves later', async () => {
    const h = harness();
    h.stream.update([req('a')], 4);
    const first = h.loadsOf('a')[0];
    h.stream.update([req('b')], 4);
    expect(first?.signal.aborted).toBe(true);
    await h.resolve('a'); // resolves despite the abort
    await h.resolve('b');
    h.stream.update([req('b')], 4);
    h.stream.update([req('b')], 4);
    expect(h.log).toEqual(['mount:b:0:data:b']);
    expect(h.mounted.has('a')).toBe(false);
  });

  test('a loaded-but-unmounted tile that becomes unwanted is dropped, not mounted later', async () => {
    const h = harness();
    h.stream.update([req('a')], 0);
    await h.resolve('a');
    h.stream.update([req('b')], 4);
    await h.resolve('b');
    h.stream.update([req('b')], 4);
    expect(h.mounted.has('a')).toBe(false);
    // Coming back must reload instead of resurrecting stale data.
    h.stream.update([req('a'), req('b')], 4);
    expect(h.loadsOf('a')).toHaveLength(2);
    expect(h.violations).toEqual([]);
  });

  test('old aborted load resolving after the tile was re-requested cannot satisfy the new request', async () => {
    const h = harness();
    h.stream.update([req('a')], 4);
    h.stream.update([], 4);
    h.stream.update([req('a')], 4);
    const [oldLoad, newLoad] = h.loadsOf('a');
    expect(oldLoad?.signal.aborted).toBe(true);
    expect(newLoad?.signal.aborted).toBe(false);
    oldLoad?.resolve('old');
    await flush();
    h.stream.update([req('a')], 4);
    expect(h.stream.count).toBe(0);
    newLoad?.resolve('new');
    await flush();
    h.stream.update([req('a')], 4);
    expect(h.log).toEqual(['mount:a:0:new']);
  });

  test('tiles removed from wanted are unmounted immediately', async () => {
    const h = harness();
    h.stream.update([req('a'), req('b')], 4);
    await h.resolve('a');
    await h.resolve('b');
    h.stream.update([req('a'), req('b')], 4);
    h.stream.update([req('b')], 0);
    expect(h.log.slice(-1)).toEqual(['unmount:a']);
    expect(h.stream.count).toBe(1);
  });

  test('concurrency limits in-flight loads and starts them in priority order', async () => {
    const h = harness({ concurrency: 2 });
    h.stream.update([req('a'), req('b'), req('c'), req('d')], 0);
    expect(h.active().map((p) => p.id)).toEqual(['a', 'b']);
    await h.resolve('a');
    h.stream.update([req('a'), req('b'), req('c'), req('d')], 0);
    expect(h.active().map((p) => p.id)).toEqual(['b', 'c']);
    // Reversed priorities: in-flight loads of still-wanted tiles are kept, and the cap still holds.
    h.stream.update([req('d'), req('c'), req('b'), req('a')], 0);
    expect(h.active().map((p) => p.id)).toEqual(['b', 'c']);
    expect(h.loadsOf('d')).toHaveLength(0);
  });

  test('capacity: only the first N wanted tiles load; overload tail is ignored', () => {
    const h = harness({ capacity: 2 });
    const many = Array.from({ length: 50 }, (_, i) => req(`t${i}`));
    h.stream.update(many, 100);
    expect(h.pending.map((p) => p.id)).toEqual(['t0', 't1']);
  });

  test('capacity: higher-priority tile evicts the most distant mounted tile, never exceeding the cap', async () => {
    const h = harness({ capacity: 2 });
    h.stream.update([req('a'), req('b')], 4);
    await h.resolve('a');
    await h.resolve('b');
    h.stream.update([req('a'), req('b')], 4);
    expect(h.stream.count).toBe(2);

    h.stream.update([req('c'), req('a'), req('b')], 4); // b is now beyond the cut but stays until needed
    expect(h.stream.count).toBe(2);
    expect(h.mounted.has('b')).toBe(true);
    await h.resolve('c');
    h.stream.update([req('c'), req('a'), req('b')], 4);
    expect([...h.mounted.keys()].sort()).toEqual(['a', 'c']);
    expect(h.stream.count).toBe(2);
    expect(h.violations).toEqual([]);
  });

  test('capacity: a lower-priority ready tile never evicts a higher-priority mounted one', async () => {
    const h = harness({ capacity: 1 });
    h.stream.update([req('a')], 4);
    await h.resolve('a');
    h.stream.update([req('a')], 4);
    h.stream.update([req('a'), req('b')], 4); // b is beyond the cut: not even loaded
    expect(h.loadsOf('b')).toHaveLength(0);
    expect([...h.mounted.keys()]).toEqual(['a']);
  });

  test('failed loads do not mount, do not block others, and retry with backoff', async () => {
    const h = harness();
    const wanted = [req('a'), req('b')];
    h.stream.update(wanted, 4); // tick 1
    await h.reject('a');
    await h.resolve('b');
    h.stream.update(wanted, 4); // tick 2: a is backing off
    expect(h.loadsOf('a')).toHaveLength(1);
    expect([...h.mounted.keys()]).toEqual(['b']);
    h.stream.update(wanted, 4); // tick 3: retry
    expect(h.loadsOf('a')).toHaveLength(2);
    await h.reject('a'); // second failure: longer backoff
    h.stream.update(wanted, 4); // tick 4
    h.stream.update(wanted, 4); // tick 5
    h.stream.update(wanted, 4); // tick 6
    expect(h.loadsOf('a')).toHaveLength(2);
    h.stream.update(wanted, 4); // tick 7 (3 + 4)
    expect(h.loadsOf('a')).toHaveLength(3);
    await h.resolve('a');
    h.stream.update(wanted, 4);
    expect([...h.mounted.keys()].sort()).toEqual(['a', 'b']);
  });

  test('a synchronously throwing load counts as a failed load', async () => {
    const mounts: string[] = [];
    const stream = new TileStream<string>({
      load: () => {
        throw new Error('sync');
      },
      mount: (id) => mounts.push(id),
      unmount: () => undefined,
    });
    expect(() => stream.update([req('a')], 4)).not.toThrow();
    await flush();
    stream.update([req('a')], 4);
    expect(mounts).toEqual([]);
    expect(stream.count).toBe(0);
  });

  test('a throwing mount is treated as a failed tile and does not corrupt state', async () => {
    let fail = true;
    const mounted = new Set<string>();
    const stream = new TileStream<string>({
      load: async (id) => id,
      mount: (id) => {
        if (fail) throw new Error('mount');
        mounted.add(id);
      },
      unmount: (id) => void mounted.delete(id),
    });
    stream.update([req('a')], 4);
    await flush();
    stream.update([req('a')], 4);
    expect(stream.count).toBe(0);
    fail = false;
    for (let i = 0; i < 4; i++) {
      stream.update([req('a')], 4);
      await flush();
    }
    stream.update([req('a')], 4);
    expect(stream.count).toBe(1);
    expect(mounted.has('a')).toBe(true);
  });

  test('LOD change re-mounts with the cached data (no reload), obeys budget, never double-mounts', async () => {
    const h = harness();
    h.stream.update([req('a', 0)], 4);
    await h.resolve('a');
    h.stream.update([req('a', 0)], 4);

    h.stream.update([req('a', 2)], 0); // no budget: keeps the old LOD
    expect(h.mounted.get('a')).toBe(0);
    h.stream.update([req('a', 2)], 1);
    expect(h.log.slice(-2)).toEqual(['unmount:a', 'mount:a:2:data:a']);
    expect(h.loadsOf('a')).toHaveLength(1);
    expect(h.stream.count).toBe(1);
    h.stream.update([req('a', 2)], 1);
    expect(h.log.slice(-1)).toEqual(['mount:a:2:data:a']);
    expect(h.violations).toEqual([]);
  });

  test('LOD change while still loading mounts at the latest LOD only', async () => {
    const h = harness();
    h.stream.update([req('a', 0)], 4);
    h.stream.update([req('a', 3)], 4);
    expect(h.loadsOf('a')).toHaveLength(1);
    await h.resolve('a');
    h.stream.update([req('a', 3)], 4);
    expect(h.log).toEqual(['mount:a:3:data:a']);
  });

  test('duplicates keep the first entry; invalid lods and bad budgets are ignored safely', async () => {
    const h = harness();
    h.stream.update([req('a', 1), req('a', 5), req('x', Number.NaN), req('y', Infinity)], 4);
    expect(h.pending.map((p) => p.id)).toEqual(['a']);
    await h.resolve('a');
    h.stream.update([req('a', 1), req('a', 5)], Number.NaN);
    h.stream.update([req('a', 1)], -3);
    expect(h.stream.count).toBe(0);
    h.stream.update([req('a', 1), req('a', 5)], 1.9);
    expect(h.log).toEqual(['mount:a:1:data:a']);
  });

  test('dispose aborts loads, unmounts everything, and later activity is inert', async () => {
    const h = harness();
    h.stream.update([req('a'), req('b')], 4);
    await h.resolve('a');
    h.stream.update([req('a'), req('b')], 4);
    h.stream.dispose();
    expect(h.stream.count).toBe(0);
    expect(h.mounted.size).toBe(0);
    expect(h.loadsOf('b')[0]?.signal.aborted).toBe(true);
    await h.resolve('b');
    h.stream.update([req('a'), req('b')], 4);
    expect(h.stream.count).toBe(0);
    expect(h.pending).toHaveLength(2);
    expect(() => h.stream.dispose()).not.toThrow();
    expect(h.violations).toEqual([]);
  });

  test('unmount errors do not leave stale state and are rethrown after the update completes', async () => {
    let throwOnUnmount = true;
    const stream = new TileStream<string>({
      load: async (id) => id,
      mount: () => undefined,
      unmount: () => {
        if (throwOnUnmount) throw new Error('unmount');
      },
    });
    stream.update([req('a')], 4);
    await flush();
    stream.update([req('a')], 4);
    expect(stream.count).toBe(1);
    expect(() => stream.update([], 4)).toThrow('unmount');
    expect(stream.count).toBe(0);
    throwOnUnmount = false;
    expect(() => stream.update([], 4)).not.toThrow();
  });

  test('adversarial fuzz: random orderings, resolutions and failures keep every invariant', async () => {
    let seed = 0x9e3779b9;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pool = Array.from({ length: 14 }, (_, i) => `t${i}`);
    const capacity = 5;
    const concurrency = 3;
    const h = harness({ capacity, concurrency });
    let wantedNow = new Map<string, number>();
    let budgetNow = 0;
    h.setOnMount((id, lod) => {
      // A mount is only legal for a tile the caller wants right now, at the LOD it asked for.
      if (wantedNow.get(id) !== lod) h.violations.push(`stale mount ${id}@${lod}`);
    });

    for (let step = 0; step < 400; step++) {
      const shuffled = [...pool].sort(() => rand() - 0.5);
      const take = Math.floor(rand() * (pool.length + 1));
      const wanted = shuffled.slice(0, take).map((id) => req(id, Math.floor(rand() * 3)));
      if (rand() < 0.15 && wanted.length > 0) wanted.push(req(wanted[0]?.id ?? 'x', 9)); // duplicate
      wantedNow = new Map();
      for (const w of wanted) if (!wantedNow.has(w.id)) wantedNow.set(w.id, w.lod);
      budgetNow = Math.floor(rand() * 4);

      h.resetMountCalls();
      h.stream.update(wanted, budgetNow);

      expect(h.mountCalls()).toBeLessThanOrEqual(budgetNow);
      expect(h.stream.count).toBeLessThanOrEqual(capacity);
      expect(h.stream.count).toBe(h.mounted.size);
      expect(h.active().length).toBeLessThanOrEqual(concurrency);
      for (const id of h.mounted.keys()) expect(wantedNow.has(id)).toBe(true);

      for (const p of h.pending) {
        if (p.settled || rand() < 0.5) continue;
        if (rand() < 0.25) p.reject(new Error('fuzz'));
        else p.resolve(`d${step}`);
      }
      await flush();
    }
    expect(h.violations).toEqual([]);
    h.stream.dispose();
    expect(h.mounted.size).toBe(0);
  });
});
