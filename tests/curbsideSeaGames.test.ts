import { describe, expect, it } from 'vitest';
import { BuoyRace, ManOverboard, type Sailor, type SeaGameNews } from '../examples/curbside-city/seaGames';

const gates = [{ x: 0, z: 0 }, { x: 0, z: 100 }, { x: 100, z: 100 }, { x: 100, z: 0 }];
const go = (g: { step(dt: number, who: Sailor | null): SeaGameNews }, x: number, z: number, speed = 10, dt = 0.5): SeaGameNews => g.step(dt, { x, z, speed });

describe('games at sea', () => {
  it('a race goes through every buoy in order and back, once, and pays more for a better time', () => {
    let best: number | undefined;
    const r = new BuoyRace(gates, () => best);
    expect(go(r, 50, 50)).toEqual({});
    expect(go(r, 0, 0)).toEqual({ started: true });
    expect(go(r, 100, 100)).toEqual({}); // not its turn
    for (const g of gates.slice(1)) expect(go(r, g.x, g.z).gate).toBeDefined();
    const end = go(r, 0, 0).end!;
    expect(end).toMatchObject({ how: 'won', reward: 600 });
    best = end.seconds * 1000;
    // It doesn't begin again under one's keel, only after having been away.
    expect(go(r, 0, 0)).toEqual({});
    go(r, 60, 0);
    expect(go(r, 0, 0)).toEqual({ started: true });
    for (const g of [...gates.slice(1), gates[0]]) go(r, g.x, g.z, 10, 0.1);
    expect(r.running).toBe(false);
  });

  it('ends by itself when time runs out, when the boat is left, or when the game says so', () => {
    const r = new BuoyRace(gates, () => undefined);
    go(r, 0, 0);
    expect(r.step(241, { x: 50, z: 50, speed: 0 }).end?.how).toBe('late');
    go(r, 60, 60);
    go(r, 0, 0);
    expect(r.step(5, null)).toEqual({});
    expect(go(r, 50, 50)).toEqual({}); // back aboard in time
    expect(r.step(13, null).end?.how).toBe('left');
    expect(r.end('left')).toEqual({});
  });

  it('is over when somebody only sailed past its buoy, so that they can begin the rescue; a slow racer stays in it', () => {
    const r = new BuoyRace(gates, () => undefined);
    go(r, 0, 0);
    let end: SeaGameNews = {}, t = 0;
    for (; t < 60 && !end.end; t += 0.5) end = go(r, 60 + t, -40);
    expect(end.end).toMatchObject({ how: 'left', reward: 0 });
    expect(t).toBeLessThan(30);
    go(r, 60, 60);
    go(r, 0, 0);
    // A sailing boat's pace, round by the outside.
    for (let z = 0; z < 88; z += 0.5) expect(go(r, 0, z, 1, 0.25).end).toBeUndefined();
    expect(go(r, 0, 95).gate).toBe(1);
  });

  it('people are only picked up gently, and all of them have to come ashore', () => {
    let before = false;
    const j = new ManOverboard({ x: 0, z: 0 }, [{ x: 0, z: 80 }, { x: 80, z: 80 }], { x: -40, z: 0 }, () => before);
    go(j, 0, 0);
    expect(go(j, 0, 80, 12)).toEqual({});
    expect(go(j, 0, 80, 2)).toEqual({ picked: 1 });
    expect(go(j, -40, 0, 1)).toEqual({});
    expect(j.goals).toEqual([{ x: 80, z: 80 }]);
    expect(go(j, 80, 80, 2)).toEqual({ picked: 2 });
    expect(j.goals).toEqual([{ x: -40, z: 0 }]);
    expect(go(j, -40, 0, 1).end).toMatchObject({ how: 'won', reward: 1200 });
    before = true;
    go(j, 200, 0);
    go(j, 0, 0);
    expect(j.waiting).toHaveLength(2);
    expect(j.aboard).toBe(0);
  });
});
