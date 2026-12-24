import { afterEach, describe, expect, it } from 'vitest';
import { CitizenMemory, CitizenRoster, F_HURT, F_TIPPED, TownNews } from '../examples/curbside-city/citizensAndGangs';
import { defaultSave, migrateCurbsideSave } from '../examples/curbside-city/story/curbsideSave';
import { isOpen, type Shop } from '../examples/curbside-city/events/everyday';
import { shopsOf } from '../examples/curbside-city/events/index';
import { hasPower, POWER_CELL, setPowerCut } from '../src/kits/urban';
import { load, town, type Town } from './helpers/curbsideTown';

afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

const shopsNear = (t: Town, n = 3): Shop[] =>
  Array.from({ length: n }, (_, i) => ({ name: `Shop ${i}`, x: t.eye.x + 6 + i * 6, z: t.eye.z + 7, yaw: Math.PI, opens: 9, closes: 18, late: false }));
/** A town, and shops round its player. */
const street = (seed = 1): Town => {
  const shops: Shop[] = [];
  const t = town('city', seed, { shops });
  shops.push(...shopsNear(t));
  t.now.held = true;
  return t;
};
const things = (t: Town, kind: string) => t.events.props.things.filter((x) => x.kind === kind);

describe('the everyday', () => {
  it('shops put their boards out when they open and take them in when they shut', () => {
    const t = street();
    t.deps.hour = 8;
    t.run(2);
    expect(t.events.everyday.counts.boards).toBe(0);
    t.deps.hour = 10;
    t.run(2);
    expect(things(t, 'board')).toHaveLength(3);
    t.deps.hour = 18.5;
    t.run(2);
    expect(things(t, 'board')).toHaveLength(0);
  });

  it('a board that is driven over goes flat, once, and is not stood up again', () => {
    const t = street();
    t.run(1);
    const board = things(t, 'board')[0];
    t.move(board.x - 12, board.z);
    t.run(2, (w) => w.towards({ x: board.x + 20, z: board.z }, 10));
    expect(board.pitch).toBeCloseTo(Math.PI / 2);
    const x = board.x;
    t.run(3);
    expect(board.x).toBe(x);
  });

  it('rain brings out umbrellas and sends the others to a doorway; the dry sends them on', () => {
    const t = street(3);
    t.deps.playerInCar = false;
    // Everybody about is in this street.
    t.crowd.pedestrians.slice(0, 20).forEach((p, i) => { p.x = t.eye.x + (i % 10) * 1.5; p.z = t.eye.z + 3; });
    // Long enough for whoever saw to the boards to be done with them.
    t.run(9);
    t.crowd.pedestrians.slice(0, 20).forEach((p, i) => { p.x = t.eye.x + (i % 10) * 1.5; p.z = t.eye.z + 3; });
    expect(things(t, 'umbrella')).toHaveLength(0);
    t.now.raining = 0.5;
    t.run(1);
    expect(things(t, 'umbrella').length).toBeGreaterThan(2);
    const waiting = t.crowd.pedestrians.filter((p) => p.sceneLocked);
    expect(waiting.length).toBeGreaterThan(0);
    for (const p of waiting) expect(t.events.everyday.hasUmbrella(p)).toBe(false);
    t.now.raining = 0;
    t.run(1);
    expect(things(t, 'umbrella')).toHaveLength(0);
    expect(t.crowd.pedestrians.filter((p) => p.sceneLocked)).toHaveLength(0);
  });

  it('a gunshot puts the pigeons up, and whoever saw it from far enough off films it and remembers who fired', () => {
    const t = street(2);
    t.deps.playerInCar = false;
    t.run(20, undefined, () => t.events.everyday.counts.pigeons > 0);
    const n = t.events.everyday.counts.pigeons;
    expect(n).toBeGreaterThan(5);
    const flock = things(t, 'pigeon')[0];
    t.move(flock.x + 20, flock.z);
    t.crowd.pedestrians.filter((p) => p.id % 3 === 0).slice(0, 4).forEach((p, i) => { p.x = t.eye.x + 30 + i; p.z = t.eye.z; });
    t.run(0.6);
    t.events.noise('shot', t.eye.x, t.eye.z, true);
    t.run(0.5);
    expect(things(t, 'pigeonUp')).toHaveLength(n);
    expect(things(t, 'pigeon')).toHaveLength(0);
    expect(t.events.startled(flock.x, flock.z)).toBeGreaterThan(0.2);
    expect(t.state.remembered).toBeGreaterThan(0);
    expect(things(t, 'box').length, 'nobody filming').toBeGreaterThan(0);
    t.run(20);
    expect(things(t, 'pigeonUp')).toHaveLength(0);
    expect(t.events.startled(flock.x, flock.z)).toBe(0);
  });

  it('on a weekday morning people carry their cases to work, on a Saturday nobody does', () => {
    const t = street(4);
    t.deps.hour = 8.5;
    t.now.weekday = 1;
    t.run(1);
    expect(things(t, 'bag').length).toBeGreaterThan(0);
    t.now.weekday = 5;
    t.run(0.2);
    expect(things(t, 'bag')).toHaveLength(0);
  });
});

describe('where people are', () => {
  const { map } = load('city');
  const roster = new CitizenRoster(7, map.lots, map.places, () => 'Downtown');
  const share = (hour: number, sort: string): number => roster.people.filter((c) => roster.whereabouts(c, hour).sort === sort).length / roster.people.length;
  const on = (weekday: number, hour: number, sort: string): number => {
    roster.day = (weekday + 6) % 7;
    expect(roster.weekday).toBe(weekday);
    return share(hour, sort);
  };

  it('yards are at work on a Tuesday and shut on a Sunday', () => {
    expect(on(1, 11, 'yard')).toBeGreaterThan(0.05);
    expect(on(6, 11, 'yard')).toBe(0);
  });

  it('people go out in the evening, and are home at night', () => {
    expect(on(5, 21, 'late')).toBeGreaterThan(on(5, 5, 'late'));
  });

  it('every shop door that is used opens on a street', () => {
    const lots = (map as { lots: { x: number; z: number }[] }).lots, { graph } = load('city');
    const shops = shopsOf(roster.places, lots, (x, z) => { const n = graph.nearestLane(x, z, 40); return n && graph.lanePosition(n.edge, n.t, 0); });
    expect(shops.length).toBeGreaterThan(5);
    for (const s of shops) {
      expect(graph.nearestLane(s.x, s.z, 18), s.name).not.toBeNull();
      expect(isOpen(s, s.opens % 24)).toBe(true);
      expect(isOpen(s, (s.opens + 23.5) % 24)).toBe(false);
    }
  });

  it('the town talks about an event in the words of what happened', () => {
    const news = new TownNews(() => 'THE DOCKS');
    news.report(['A crane dropped a box by {area}.'], 0, 0);
    expect(news.items.at(-1)).toMatchObject({ kind: 'event', area: 'the Docks', lines: ['A crane dropped a box by {area}.'] });
  });
});

describe('without power', () => {
  it('a district goes dark and comes back, and the one next to it never does', () => {
    setPowerCut(0, 0, 40);
    expect(hasPower(0, 0)).toBe(false);
    expect(hasPower(40 + POWER_CELL * 2, 0)).toBe(true);
    setPowerCut(0, 0, 0);
    expect(hasPower(0, 0)).toBe(true);

  });
});

describe('a road that is shut', () => {
  it('has no traffic turning into it, and opens again', () => {
    const t = town('city', 5);
    // One street near by, both ways, with another way round it at either end.
    const ends = (e: (typeof t.graph.edges)[number]): number => Math.min((t.graph.outgoing.get(e.from) ?? []).length, (t.graph.outgoing.get(e.to) ?? []).length);
    const near = (e: (typeof t.graph.edges)[number]): number => Math.hypot(t.graph.nodes[e.from].x - t.eye.x, t.graph.nodes[e.from].z - t.eye.z);
    const street = t.graph.edges.filter((e) => ends(e) >= 3 && near(e) > 40).sort((a, b) => near(a) - near(b))[0];
    const shut = t.graph.edges.filter((e) => (e.from === street.from && e.to === street.to) || (e.from === street.to && e.to === street.from));
    for (const e of shut) t.traffic.closedRoads.add(e);
    let into = 0;
    const count = (): boolean => { into += t.traffic.agents.filter((a) => !a.away && !a.loose && a.edge && shut.includes(a.edge)).length; return false; };
    t.now.held = true;
    // Whoever is in it drives out of it, and nobody comes after them.
    t.run(20);
    t.run(60, undefined, count);
    expect(into).toBe(0);
    t.traffic.closedRoads.clear();
    t.run(120, undefined, () => count() || into > 0);
    expect(into).toBeGreaterThan(0);
  });
});

describe('people remember', () => {
  const { map } = load('city');
  const roster = (seed = 7) => new CitizenRoster(seed, map.lots, map.places, () => 'Downtown');

  it('what you did to them, and the day, outlast the page and a trip to another map', () => {
    const memory = new CitizenMemory(roster());
    memory.roster.day = 4;
    memory.note(12, -60, F_HURT, 20);
    memory.note(30, 40, F_TIPPED, 9);
    memory.roster.dischargeAt[12] = 4 * 24 + 32;
    // Through the save, as another page load reads it.
    const kept = migrateCurbsideSave(JSON.parse(JSON.stringify({ ...defaultSave(), town: memory.save(20) }))).town!;
    const later = new CitizenMemory(roster());
    later.restore(kept);
    expect(later.roster.day).toBe(4);
    expect(later.attitudeOf(12, 20)).toBeCloseTo(-60);
    expect(later.hasFlag(12, F_HURT)).toBe(true);
    expect(later.hasFlag(30, F_TIPPED)).toBe(true);
    expect(later.roster.dischargeAt[12]).toBe(128);
    // It wears off as it would have.
    later.roster.day = 6;
    expect(later.attitudeOf(12, 20)).toBeCloseTo(memory.attitudeOf(12, 20) + 20);
  });

  it('a save of somebody else’s town, or of nobody who cares, changes nobody', () => {
    const memory = new CitizenMemory(roster());
    expect(memory.save(9).people).toEqual({});
    memory.note(3, -50, F_HURT, 9);
    const other = new CitizenMemory(roster(8));
    other.restore(memory.save(9));
    other.restore(undefined);
    expect(other.attitudeOf(3, 9)).toBe(0);
  });
});
