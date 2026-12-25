import { describe, it, expect } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match';
import { World } from '../../examples/tethered/src/sim/world';
import { nightfall } from '../../examples/tethered/src/sim/map';
import { Career, readBook, rank } from '../../examples/tethered/src/client/career';

describe('Relay Control', () => {
  it('counts uncontested time per team, swaps at 30 seconds, obeys the point limit', () => {
    const w = new World(nightfall(), { scoreLimit: 2 });
    const a = w.addPlayer('A', 0, false),
      b = w.addPlayer('B', 1, false);
    const run = (n: number) => {
      for (let i = 0; i < n; i++) w.step([]);
    };
    a.pos = { x: 0, y: 0, z: 1 };
    run(60);
    expect(w.score).toEqual([1, 0]);
    b.pos = { x: 0, y: 0, z: -2 };
    run(1);
    expect(w.events).toContainEqual({ type: 'relay', what: 'contest', team: -1, index: 0 });
    run(1739);
    expect(w.score).toEqual([1, 0]);
    expect(w.relay?.owner).toBe(-2);
    run(1);
    expect(w.relay).toMatchObject({ index: 1, z: -21, owner: -1, remaining: 30 });
    expect(w.events).toContainEqual({ type: 'relay', what: 'rotate', team: -1, index: 1 });
    b.pos = { x: 0, y: 0, z: -21 };
    run(1);
    expect(w.events).toContainEqual({ type: 'relay', what: 'capture', team: 1, index: 1 });
    run(118);
    expect(w.score).toEqual([1, 1]);
    expect(w.over).toBe(false);
    run(1);
    expect(w.winner).toEqual(1);
  });
  it('ends an empty match in a draw', () => {
    const w = new World(nightfall(), { timeLimit: 0.01 });
    w.step([]);
    expect(w.over).toBe(true);
    expect(w.winner).toBe(-1);
  });
});

describe('Flight log', () => {
  it('records finished human matches once, awards a capture and bounds history', () => {
    let data: string | null = null;
    const storage = {
      getItem: () => data,
      setItem: (_: string, v: string) => {
        data = v;
      },
    };
    const c = new Career(storage);
    const play = () => new Match({ map: 'nightfall', humanTeam: 0, difficulty: 'normal', seed: 1 });
    const first = play();
    expect(c.record(first.world, first.human)).toBeUndefined();
    for (let i = 0; i < 7; i++) {
      const { world, human } = i ? play() : first;
      world.players[human].kills = 2;
      world.endMatch(0);
      expect(c.record(world, 1)).toBeUndefined();
      expect(c.record(world, human)?.xp).toBe(i === 2 ? 330 : 180);
    }
    expect(c.record(first.world, first.human)).toBeUndefined();
    const c2 = new Career(storage);
    expect(c2.book).toMatchObject({ wins: 7, sorties: 7, kills: 14, sectors: { nightfall: 3 } });
    expect(c2.book.recent).toHaveLength(6);
    expect(rank(c2.book.xp).name).toBe('Pilot');
    expect(c2.sector('nightfall')).toContain('controlled');
  });
  it('survives storage failures, skips practice and leaves sectors unchanged on draws', () => {
    const c = new Career({
      getItem() {
        return '{';
      },
      setItem() {
        throw Error('denied');
      },
    });
    const w = new World(nightfall());
    w.addPlayer('B', 1, false);
    w.endMatch(-1);
    expect(c.record(w, 0)?.outcome).toBe('Draw');
    expect(c.saved).toBe(false);
    expect(c.sector('nightfall')).toBe('Contested');
    const practice = new Match({ map: 'range', humanTeam: 0, difficulty: 'normal' });
    practice.world.endMatch(0);
    expect(c.record(practice.world, practice.human)).toBeUndefined();
    expect(readBook('{"xp":-1}').xp).toBe(0);
  });
});
