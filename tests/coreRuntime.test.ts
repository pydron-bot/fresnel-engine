import { describe, expect, it, vi } from 'vitest';
import { GameWorld, SaveStore, SceneManager, defineComponent, type GameScene, type StorageLike } from '../src/index';

class MemStore implements StorageLike {
  map = new Map<string, string>();
  failWrites = false;
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { if (this.failWrites) throw new Error('QuotaExceededError'); this.map.set(k, v); }
  removeItem(k: string) { this.map.delete(k); }
}

describe('GameWorld ECS', () => {
  const Pos = defineComponent<{ x: number; y: number }>('pos');
  const Vel = defineComponent<{ vx: number; vy: number }>('vel');

  it('typed components, allocation-free queries and each()', () => {
    const w = new GameWorld();
    const a = w.createEntity();
    const b = w.createEntity();
    w.addComponent(a, Pos, { x: 0, y: 0 });
    w.addComponent(a, Vel, { vx: 1, vy: 2 });
    w.addComponent(b, Pos, { x: 5, y: 5 });
    const out: number[] = [];
    expect(w.queryInto([Pos, Vel], out)).toEqual([a]);
    expect(w.queryInto([Pos], out)).toEqual([a, b]); // same array reused and cleared
    let moved = 0;
    w.each(Pos, (id, p) => { const v = w.getComponent(id, Vel)!; p.x += v.vx; moved++; }, [Vel]);
    expect(moved).toBe(1);
    expect(w.getComponent(a, Pos)!.x).toBe(1);
    expect(w.countWith(Pos)).toBe(2);
    // string keys remain supported and interoperate with tokens of the same name
    expect(w.query(['pos', 'vel'])).toEqual([a]);
  });

  it('nested queries inside each(..., also) do not clobber the outer query', () => {
    const w = new GameWorld();
    const Tag = defineComponent<number>('tag');
    for (let i = 0; i < 6; i++) {
      const e = w.createEntity();
      w.addComponent(e, Pos, { x: i, y: 0 });
      if (i % 2 === 0) w.addComponent(e, Vel, { vx: 1, vy: 0 });
      if (i < 3) w.addComponent(e, Tag, i);
    }
    const visited: number[] = [];
    const inner: number[] = [];
    w.each(Pos, (id) => {
      visited.push(id);
      w.queryInto([Tag], inner); // different component set, runs while the outer each() iterates
    }, [Vel]);
    expect(visited).toEqual(w.query([Pos, Vel]));
    expect(inner.length).toBe(3);
  });

  it('each() tolerates destroying the visited entity', () => {
    const w = new GameWorld();
    for (let i = 0; i < 5; i++) w.addComponent(w.createEntity(), Pos, { x: i, y: 0 });
    const seen: number[] = [];
    w.each(Pos, (id) => { seen.push(id); w.destroyEntity(id); });
    expect(seen.length).toBe(5);
    expect(w.entityCount).toBe(0);
  });

  it('rejects duplicate systems, removes/disposes systems, and is unusable after dispose', () => {
    const w = new GameWorld();
    const disposed: string[] = [];
    w.addSystem({ name: 'a', dispose: () => disposed.push('a') });
    w.addSystem({ name: 'b', dispose: () => disposed.push('b') });
    expect(() => w.addSystem({ name: 'a' })).toThrow(/already registered/);
    expect(w.removeSystem('a')).toBe(true);
    w.addSystem({ name: 'c', dispose: () => disposed.push('c') });
    w.dispose();
    w.dispose();
    expect(disposed).toEqual(['a', 'c', 'b']);
    expect(() => w.createEntity()).toThrow(/after dispose/);
  });
});

describe('SceneManager', () => {
  const mk = (id: string, log: string[], extra: Partial<GameScene> = {}): GameScene => ({
    id,
    onEnter: () => log.push(`enter:${id}`),
    onExit: () => log.push(`exit:${id}`),
    dispose: () => log.push(`dispose:${id}`),
    ...extra,
  });

  it('exits before entering, keeps history, and back() skips unregistered scenes', () => {
    const log: string[] = [];
    const sm = new SceneManager();
    sm.register(mk('a', log)).register(mk('b', log)).register(mk('c', log));
    sm.switchTo('a');
    sm.switchTo('b');
    sm.switchTo('c');
    sm.unregister('b');
    expect(sm.back()?.id).toBe('a');
    expect(log).toEqual(['enter:a', 'exit:a', 'enter:b', 'exit:b', 'enter:c', 'dispose:b', 'exit:c', 'enter:a']);
  });

  it('a throwing onEnter leaves no half-active scene', () => {
    const log: string[] = [];
    const sm = new SceneManager();
    sm.register(mk('ok', log)).register(mk('bad', log, { onEnter: () => { throw new Error('boom'); } }));
    sm.switchTo('ok');
    expect(() => sm.switchTo('bad')).toThrow('boom');
    expect(sm.current).toBeNull();
    expect(log).toEqual(['enter:ok', 'exit:ok', 'exit:bad']);
  });

  it('queues re-entrant switches requested from lifecycle hooks', () => {
    const log: string[] = [];
    const sm = new SceneManager();
    sm.register(mk('menu', log, { onEnter: () => { log.push('enter:menu'); sm.switchTo('game'); } })).register(mk('game', log));
    expect(sm.switchTo('menu')?.id).toBe('game');
    expect(sm.currentId).toBe('game');
    expect(log).toEqual(['enter:menu', 'exit:menu', 'enter:game']);
  });

  it('transitionTo awaits load(), and a newer transition supersedes an older one', async () => {
    const log: string[] = [];
    const sm = new SceneManager();
    let release!: () => void;
    const slow = mk('slow', log, { load: () => new Promise<void>((r) => { release = r; }) });
    sm.register(mk('a', log)).register(slow).register(mk('fast', log, { load: async () => undefined }));
    sm.switchTo('a');
    const p1 = sm.transitionTo('slow');
    const p2 = sm.transitionTo('fast');
    expect(await p2).toBe(sm.current);
    release();
    expect(await p1).toBeNull();
    expect(sm.currentId).toBe('fast');
  });

  it('dispose exits the active scene and disposes all, once', () => {
    const log: string[] = [];
    const sm = new SceneManager();
    sm.register(mk('a', log)).register(mk('b', log));
    sm.switchTo('a');
    sm.dispose();
    sm.dispose();
    expect(log).toEqual(['enter:a', 'exit:a', 'dispose:a', 'dispose:b']);
  });

  it('S1: transitionTo returns null without exiting active scene if target is unregistered or replaced during load', async () => {
    // 1. Unregister target during load
    {
      const log: string[] = [];
      const sm = new SceneManager();
      let resolveB!: () => void;
      let aborted = false;
      const b = mk('b', log, {
        load: (_ctx, signal) => new Promise<void>((r) => {
          signal.addEventListener('abort', () => { aborted = true; });
          resolveB = r;
        }),
      });
      sm.register(mk('a', log)).register(b);
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.unregister('b');
      expect(aborted).toBe(true);
      resolveB();
      expect(await p).toBeNull();
      expect(sm.currentId).toBe('a');
      expect(sm.historyIds).toEqual([]);
      expect(log).toEqual(['enter:a', 'dispose:b']);
    }

    // 2. Unregister and re-register under the same id during load
    {
      const log: string[] = [];
      const sm = new SceneManager();
      let resolveOld!: () => void;
      const oldB = mk('b', log, { load: () => new Promise<void>((r) => { resolveOld = r; }) });
      const newB = mk('b', log, { onEnter: () => log.push('enter:newB') });
      sm.register(mk('a', log)).register(oldB);
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.unregister('b');
      sm.register(newB);
      resolveOld();
      expect(await p).toBeNull();
      expect(sm.currentId).toBe('a');
      expect(log).toEqual(['enter:a', 'dispose:b']);
    }

    // 3. Unrelated unregister does not cancel pending transition; history stays correct
    {
      const log: string[] = [];
      const sm = new SceneManager();
      let resolveB!: () => void;
      sm.register(mk('a', log)).register(mk('b', log, { load: () => new Promise<void>((r) => { resolveB = r; }) })).register(mk('d', log));
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.unregister('d');
      resolveB();
      expect((await p)?.id).toBe('b');
      expect(sm.historyIds).toEqual(['a']);
    }

    // 4. Dispose during load resolves null without entering; genuine load rejection propagates and keeps A active
    {
      const log: string[] = [];
      const sm = new SceneManager();
      let resolveB!: () => void;
      sm.register(mk('a', log)).register(mk('b', log, { load: () => new Promise<void>((r) => { resolveB = r; }) }));
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.dispose();
      resolveB();
      expect(await p).toBeNull();
      expect(log).toEqual(['enter:a', 'exit:a', 'dispose:a', 'dispose:b']);
    }
    {
      const log: string[] = [];
      const sm = new SceneManager();
      sm.register(mk('a', log)).register(mk('b', log, { load: async () => { throw new Error('load-failed'); } }));
      sm.switchTo('a');
      await expect(sm.transitionTo('b')).rejects.toThrow('load-failed');
      expect(sm.currentId).toBe('a');
      expect(sm.historyIds).toEqual([]);
    }
  });

  it('S1: queued switch skips target if unregistered or replaced before queue drain', () => {
    const log: string[] = [];
    const sm = new SceneManager();
    const oldB = mk('b', log, { onEnter: () => log.push('enter:oldB') });
    const newB = mk('b', log, { onEnter: () => log.push('enter:newB') });
    sm.register(mk('a', log, {
      onEnter: () => {
        log.push('enter:a');
        sm.switchTo('b'); // queued while busy entering a
        sm.unregister('b');
        sm.register(newB);
      },
    })).register(oldB);
    expect(sm.switchTo('a')?.id).toBe('a');
    expect(sm.currentId).toBe('a');
    expect(log).toEqual(['enter:a', 'dispose:b']);
  });

  it('Sec 5: abort-aware loaders rejecting with signal.reason resolve null on unregister, replace, dispose, and supersession', async () => {
    const abortLoader = () => (_ctx: void, signal: AbortSignal) => new Promise<void>((_res, rej) => {
      signal.addEventListener('abort', () => rej(signal.reason ?? new DOMException('aborted', 'AbortError')));
    });

    // Unregister
    {
      const log: string[] = [];
      const sm = new SceneManager();
      sm.register(mk('a', log)).register(mk('b', log, { load: abortLoader() }));
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.unregister('b');
      expect(await p).toBeNull();
      expect(sm.currentId).toBe('a');
    }
    // Replace under same id
    {
      const log: string[] = [];
      const sm = new SceneManager();
      sm.register(mk('a', log)).register(mk('b', log, { load: abortLoader() }));
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.unregister('b');
      sm.register(mk('b', log, { onEnter: () => log.push('enter:replacement') }));
      expect(await p).toBeNull();
      expect(sm.currentId).toBe('a');
    }
    // Dispose
    {
      const log: string[] = [];
      const sm = new SceneManager();
      sm.register(mk('a', log)).register(mk('b', log, { load: abortLoader() }));
      sm.switchTo('a');
      const p = sm.transitionTo('b');
      sm.dispose();
      expect(await p).toBeNull();
    }
    // Supersession by C (C must enter cleanly and not be affected by B's AbortError)
    {
      const log: string[] = [];
      const sm = new SceneManager();
      sm.register(mk('a', log)).register(mk('b', log, { load: abortLoader() })).register(mk('c', log));
      sm.switchTo('a');
      const pB = sm.transitionTo('b');
      const pC = sm.transitionTo('c');
      expect((await pC)?.id).toBe('c');
      expect(await pB).toBeNull();
      expect(sm.currentId).toBe('c');
    }
  });
});

describe('SaveStore', () => {
  const defaults = { cash: 500, found: [] as number[], name: 'player', opts: { music: true } };

  it('never shares mutable state with defaults or callers', () => {
    const s = new SaveStore('k', 1, defaults, new MemStore());
    s.data.found.push(1);
    expect(s.data.found).toEqual([]);
    const d = s.save({ found: [3] });
    d.found.push(4);
    expect(s.data.found).toEqual([3]);
    s.reset();
    expect(defaults.found).toEqual([]);
  });

  it('validates field kinds per field instead of trusting corrupted saves', () => {
    const mem = new MemStore();
    mem.setItem('k', JSON.stringify({ v: 1, data: { cash: 'lots', found: [7], name: 42, extra: 'kept' } }));
    const s = new SaveStore('k', 1, defaults, mem);
    expect(s.data).toEqual({ cash: 500, found: [7], name: 'player', opts: { music: true }, extra: 'kept' });
  });

  it('migrates old schema versions when a migrator is given, resets otherwise', () => {
    const mem = new MemStore();
    mem.setItem('k', JSON.stringify({ v: 1, data: { money: 900 } }));
    const migrate = vi.fn((d: Record<string, unknown>, from: number) => (from === 1 ? { cash: d.money as number } : null));
    const s = new SaveStore('k', 2, defaults, { storage: mem, migrate });
    expect(migrate).toHaveBeenCalledWith({ money: 900 }, 1);
    expect(s.data.cash).toBe(900);
    expect(JSON.parse(mem.getItem('k')!).v).toBe(2); // upgraded save written back
    mem.setItem('j', JSON.stringify({ v: 1, data: { cash: 1 } }));
    expect(new SaveStore('j', 2, defaults, mem).data.cash).toBe(500);
  });

  it('reports write failures instead of swallowing them', () => {
    const mem = new MemStore();
    const s = new SaveStore('k', 1, defaults, mem);
    mem.failWrites = true;
    s.save({ cash: 1 });
    expect(s.persisted).toBe(false);
    expect(String(s.lastError)).toMatch(/Quota/);
    mem.failWrites = false;
    s.save({ cash: 2 });
    expect(s.persisted).toBe(true);
  });

  it('recovers from unparseable storage', () => {
    const mem = new MemStore();
    mem.setItem('k', '{not json');
    const s = new SaveStore('k', 1, defaults, mem);
    expect(s.data.cash).toBe(500);
    expect(s.lastError).not.toBeNull();
  });
});
