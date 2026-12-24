import { describe, expect, it } from 'vitest';
import { EventDirector, type EventRun, type EventSpec } from '../src/index';

interface Ctx { night: boolean }
const DT = 0.1;

/** An event that lasts `seconds` and notes how it ended. */
function thing(id: string, seconds: number, o: Partial<EventSpec<Ctx>> & { ends?: string[] } = {}): EventSpec<Ctx> {
  return {
    id, weight: () => 1, ...o,
    start: () => { let left = seconds; return { intensity: 0.7, step: (dt) => (left -= dt) > 0, end: (_c, why) => { o.ends?.push(`${id} ${why}`); } } satisfies EventRun<Ctx>; },
  };
}

function hour(d: EventDirector<Ctx>, seconds = 3600, ctx: Ctx = { night: false }): string[] {
  const log: string[] = [];
  const stop = d.listen((n) => { if (n.kind === 'started') log.push(`${Math.round(d.clock)} ${n.id}`); });
  for (let t = 0; t < seconds; t += DT) d.step(DT, ctx);
  stop();
  return log;
}

describe('EventDirector', () => {
  const many = () => ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => thing(id, 20, { group: i < 3 ? 'one' : 'two', cooldown: 400 }));

  it('spaces events by the track’s gap, never two at once, and keeps each off for its cooldown', () => {
    const d = new EventDirector<Ctx>({ seed: 5, tracks: [{ name: 'main', gap: [60, 120] }] }).register(...many());
    let most = 0;
    const at: [number, string][] = [];
    d.listen((n) => { if (n.kind === 'started') at.push([d.clock, n.id]); });
    for (let t = 0; t < 7200; t += DT) { d.step(DT, { night: false }); most = Math.max(most, d.live.length); }
    expect(most).toBe(1);
    expect(at.length).toBeGreaterThan(40);
    for (let i = 1; i < at.length; i++) expect(at[i][0] - at[i - 1][0]).toBeGreaterThan(59);
    for (const [t, id] of at) for (const [u, other] of at) if (id === other && u > t) expect(u - t).toBeGreaterThanOrEqual(400);
    // Everything gets its turn.
    expect(new Set(at.map(([, id]) => id)).size).toBe(6);
  });

  it('is the same evening under the same seed, and another under another', () => {
    const go = (seed: number) => hour(new EventDirector<Ctx>({ seed }).register(...many()));
    expect(go(3)).toEqual(go(3));
    expect(go(3)).not.toEqual(go(4));
  });

  it('goes on as if it had never stopped after save and restore', () => {
    const d = new EventDirector<Ctx>({ seed: 9 }).register(...many());
    hour(d, 1000);
    d.cut({ night: false });
    const saved = structuredClone(d.save());
    const e = new EventDirector<Ctx>({ seed: 1 }).register(...many());
    e.restore(saved);
    expect(e.weightOf('a', { night: false })).toBe(d.weightOf('a', { night: false }));
    expect(e.save()).toEqual(saved);
    expect([e.rand(), e.rand()]).toEqual([d.rand(), d.rand()]);
  });

  it('asks the weights: nothing that doesn’t suit the moment', () => {
    const d = new EventDirector<Ctx>({ seed: 2 }).register(thing('day', 5, { weight: (c) => (c.night ? 0 : 1), cooldown: 10 }), thing('dark', 5, { weight: (c) => (c.night ? 1 : 0), cooldown: 10 }));
    expect(new Set(hour(d, 3000, { night: true }).map((l) => l.split(' ')[1]))).toEqual(new Set(['dark']));
  });

  it('leaves a busy player alone, except on a track that always comes, and starts nothing while held', () => {
    const d = new EventDirector<Ctx>({ seed: 2, tracks: [{ name: 'big', gap: [5, 10] }, { name: 'small', gap: [5, 10], always: true }] })
      .register(thing('big', 1, { cooldown: 5 }), thing('small', 1, { track: 'small', cooldown: 5 }));
    const seen = new Set<string>();
    d.listen((n) => seen.add(n.id));
    for (let t = 0; t < 200; t += DT) { d.excite(1); d.step(DT, { night: false }); }
    expect(seen).toEqual(new Set(['small']));
    // It wears off.
    hour(d, 200);
    expect(seen.has('big')).toBe(true);
    d.held = true;
    const clock = d.clock;
    expect(hour(d, 300)).toEqual([]);
    expect(d.clock).toBe(clock);
  });

  it('ends each exactly once, says why, and tells whoever listens', () => {
    const ends: string[] = [];
    const heard: string[] = [];
    const d = new EventDirector<Ctx>({ seed: 2 }).register(thing('a', 3, { ends }), thing('b', 1e9, { ends }), thing('c', 1e9, { ends }));
    d.listen((n) => heard.push(`${n.kind} ${n.id} ${n.why ?? ''}`.trim()));
    const c = { night: false };
    expect(d.force('a', c)).toBe(true);
    expect(d.intensity).toBe(0.7);
    for (let i = 0; i < 40; i++) d.step(DT, c);
    d.held = true;
    d.force('b', c);
    d.force('c', c);
    d.cut(c);
    d.cut(c);
    expect(ends).toEqual(['a over', 'b replaced', 'c cut']);
    expect(heard).toEqual(['started a', 'ended a over', 'started b', 'ended b replaced', 'started c', 'ended c cut']);
    expect(d.intensity).toBe(0);
    expect(d.force('nothing', c)).toBe(false);
  });

  it('tries another when one finds nowhere to be, without counting it as seen', () => {
    const d = new EventDirector<Ctx>({ seed: 2, first: 0, tracks: [{ name: 'main', gap: [5, 9] }] }).register({ id: 'nowhere', weight: () => 9, start: () => null }, thing('b', 1, { cooldown: 1 }));
    expect(hour(d, 100).every((l) => l.endsWith(' b'))).toBe(true);
    expect(d.save().seen.nowhere).toBeUndefined();
    expect(() => d.register(thing('b', 1))).toThrow(/already/);
    expect(() => d.register(thing('z', 1, { track: 'no' }))).toThrow(/track/);
  });
});
