/** Navigation over tiles, agents, senses, cover and behaviour trees, all without a renderer. */
import { describe, expect, it, vi } from 'vitest';
import {
  behaviors, BehaviorTree, buildNavTile, senseClearLine, CoverSearch, findCover, findNavPath, NavAgents, navColliders, navHeightfield, navMargin, NavMesh, NavSearch, Senses, TileStream,
  type NavGeometry, type NavPoint, type NavSettings, type NavSpot, type BehaviorOutcome, type SenseWatcher,
} from '../src/experimental';
import { CollisionWorld } from '../src/physics/collision';

const at = (x: number, z: number, y = 0): NavPoint => ({ x, y, z });
const flat = (half = 40): NavGeometry => navHeightfield(2, 2, [0, 0, 0, 0], [half * 2, half * 2]);
const far = (a: NavPoint, b: NavPoint): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
/** Every tile from −n to n − 1. */
function meshOf(geometry: readonly NavGeometry[], n = 1, settings: NavSettings = {}): NavMesh {
  const mesh = new NavMesh(settings);
  for (let z = -n; z < n; z++) for (let x = -n; x < n; x++) mesh.mount(buildNavTile(settings, x, z, geometry));
  return mesh;
}
const random = (seed: number) => (lo: number, hi: number): number => lo + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (hi - lo);
/** Every leg of a path can really be walked. */
function walkable(mesh: NavMesh, from: NavPoint, points: readonly NavPoint[]): boolean {
  let here: NavSpot | null = mesh.nearest(from.x, from.y, from.z);
  for (const p of points) {
    if (!here || !mesh.clear(here, p)) return false;
    here = mesh.at(p.x, p.y, p.z);
  }
  return true;
}
/** What can be reached from a place, cell by cell: the truth to compare with. */
function flood(mesh: NavMesh, from: NavSpot): Set<string> {
  const seen = new Set<string>(), key = (p: NavSpot['plot'], l: number): string => `${p.tile.x},${p.tile.z},${l}`, list = [{ plot: from.plot, level: from.level }];
  seen.add(key(from.plot, from.level));
  while (list.length) {
    const { plot, level } = list.pop()!;
    for (let way = 0; way < 4; way++) {
      const n = plot.next[level * 4 + way];
      if (n === -1) continue;
      const p = n < 0 ? plot.beside[way]! : plot, l = n < 0 ? -2 - n : n;
      if (p.blocked[l] || seen.has(key(p, l))) continue;
      seen.add(key(p, l));
      list.push({ plot: p, level: l });
    }
  }
  return seen;
}
/** A yard full of houses, pillars and thin walls. */
function yard(seed: number, count = 60): CollisionWorld {
  const world = new CollisionWorld(), r = random(seed);
  for (let i = 0; i < count; i++) {
    const x = r(-30, 30), z = r(-30, 30);
    if (i % 3 === 0) world.addBoxCenter(`house ${i}`, x, z, r(1, 8), r(1, 8), 'solid', 4, 0);
    else if (i % 3 === 1) world.addCircle(`pillar ${i}`, x, z, r(0.3, 2), 'solid', 4, 0);
    else world.addBox(`wall ${i}`, x, z, x + r(0.05, 0.4), z + r(3, 9), 'solid', 3, 0);
  }
  return world;
}
const collidersOf = (w: CollisionWorld) => w.queryRadius(0, 0, 200);

describe('navigation mesh', () => {
  it('leaves room beside walls and drops, and none on steep ground or under low roofs', () => {
    const world = new CollisionWorld();
    world.addBox('wall', 4, -8, 4.3, 8, 'solid', 3, 0);
    world.addBox('low roof', -8, -8, -4, 8, 'solid', 0.3, 1.5);
    const mesh = meshOf([flat(10), navColliders(collidersOf(world))]);
    expect(mesh.at(3, 0, 0)).not.toBeNull();
    expect(mesh.at(3.95, 0, 0)).toBeNull();
    expect(mesh.at(-6, 0, 0)).toBeNull();
    // On top of the wall there would be room, but not wide enough to stand.
    expect(mesh.at(4.15, 3, 0)).toBeNull();
    expect(mesh.at(9.95, 0, 0)).toBeNull();
    for (const [angle, walk] of [[30, true], [44, true], [47, false]] as const) {
      const rise = Math.tan((angle * Math.PI) / 180) * 5, slope = meshOf([navHeightfield(2, 2, [-rise, rise, -rise, rise], [10, 10])]);
      expect(!!slope.at(1, rise / 5, 0), `${angle}°`).toBe(walk);
      if (walk) expect(slope.at(1.03, rise / 5, 0)!.y).toBeCloseTo((rise * 1.03) / 5, 1);
    }
  });

  it('has a floor for every level: a bridge, what is under it, and the stairs between', () => {
    const world = new CollisionWorld();
    world.addBox('bridge', -10, -1.5, 6, 1.5, 'solid', 0.3, 2.7);
    for (let i = 0; i < 12; i++) world.addBox(`step ${i}`, 6 + i * 0.4, -1.5, 6.4 + i * 0.4, 1.5, 'solid', 3 - i * 0.25, 0);
    const mesh = meshOf([flat(16), navColliders(collidersOf(world))]);
    expect(mesh.at(-2, 0, 0)!.y).toBeCloseTo(0, 5);
    expect(mesh.at(-2, 3, 0)!.y).toBeCloseTo(3, 5);
    const up = findNavPath(mesh, at(-2, 0), at(-2, 0, 3))!;
    expect(up.complete).toBe(true);
    expect(up.length).toBeGreaterThan(22);
    expect(up.points.at(-1)!.y).toBeCloseTo(3, 1);
    // Straight on under the bridge.
    const under = findNavPath(mesh, at(-2, -5), at(-2, 5))!;
    expect(under.points.length).toBe(1);
    expect(under.length).toBeCloseTo(10, 5);
  });

  it('finds a way exactly when there is one, and every leg of it can be walked', () => {
    for (const seed of [7, 99]) {
      const mesh = meshOf([flat(), navColliders(collidersOf(yard(seed)))], 2), r = random(seed * 3);
      let there = 0, not = 0;
      for (let i = 0; i < 12; i++) {
        const a = mesh.nearest(r(-30, 30), 0, r(-30, 30), 5)!, all = flood(mesh, a);
        for (let k = 0; k < 25; k++) {
          const b = mesh.nearest(r(-30, 30), 0, r(-30, 30), 5)!, path = findNavPath(mesh, a, b)!, can = all.has(`${b.plot.tile.x},${b.plot.tile.z},${b.level}`);
          expect(path.complete).toBe(can);
          expect(walkable(mesh, a, path.points)).toBe(true);
          expect(path.length).toBeGreaterThanOrEqual(can ? far(a, b) - 1e-6 : 0);
          if (can) there++;
          else not++;
        }
      }
      expect(there).toBeGreaterThan(50);
      expect(not).toBeGreaterThan(5);
    }
  }, 30000);

  it('goes nearly the shortest way', () => {
    // Round two walls the shortest way is known: from corner to corner, a radius away from them.
    const world = new CollisionWorld();
    world.addBox('a', -4, -12, -3.6, 4, 'solid', 3, 0);
    world.addBox('b', 4, -4, 4.4, 12, 'solid', 3, 0);
    const mesh = meshOf([flat(), navColliders(collidersOf(world))]), path = findNavPath(mesh, at(-10, 0), at(10, 0))!;
    const best = far(at(-10, 0), at(-4.3, 4.3)) + 1 + far(at(-3.3, 4.3), at(3.7, -4.3)) + 1 + far(at(4.7, -4.3), at(10, 0));
    expect(path.complete).toBe(true);
    expect(path.length).toBeLessThan(best * 1.03);
    expect(path.length).toBeGreaterThan(best * 0.97);
    expect(path.points.length).toBeLessThanOrEqual(7);
  });

  it('is the same whatever order the tiles come in, and joins up across their borders', () => {
    const geometry = [flat(), navColliders(collidersOf(yard(5)))], tiles = [-1, 0].flatMap((z) => [-1, 0].map((x) => buildNavTile({}, x, z, geometry)));
    const ways = [[0, 1, 2, 3], [3, 1, 0, 2], [2, 3, 1, 0]].map((order) => {
      const mesh = new NavMesh();
      for (const i of order) mesh.mount(tiles[i]);
      return [findNavPath(mesh, at(-14, -14), at(14, 13)), findNavPath(mesh, at(-14, 12), at(13, -14))].map((p) => ({ ...p, over: 0 }));
    });
    expect(ways[1]).toEqual(ways[0]);
    expect(ways[2]).toEqual(ways[0]);
  });

  it('a tile only needs the geometry within its margin, and can be stored', () => {
    const world = yard(11), all = [flat(), navColliders(collidersOf(world))], m = navMargin();
    const some = collidersOf(world).filter((c) => (c.kind === 'circle' ? c.x + c.radius > -m && c.x - c.radius < 16 + m && c.z + c.radius > -m && c.z - c.radius < 16 + m : c.kind === 'box' && c.maxX > -m && c.minX < 16 + m && c.maxZ > -m && c.minZ < 16 + m));
    expect(some.length).toBeLessThan(collidersOf(world).length);
    const tile = buildNavTile({}, 0, 0, all);
    expect(buildNavTile({}, 0, 0, [flat(), navColliders(some)])).toEqual(tile);
    const mesh = new NavMesh();
    mesh.mount(structuredClone(tile));
    expect(mesh.tiles()).toEqual([[0, 0]]);
    expect(() => new NavMesh({ cell: 0.1 }).mount(tile)).toThrow(/cell/);
    expect(() => mesh.mount({ ...tile, first: tile.first.slice(4) })).toThrow(/damaged/);
  });

  it('tiles come and go: ways end where the floor does, and go on when it is back', () => {
    const mesh = meshOf([flat()], 2);
    expect(findNavPath(mesh, at(-20, 0), at(20, 0))!.complete).toBe(true);
    for (const z of [-2, -1, 0, 1]) expect(mesh.unmount(0, z)).toBe(true);
    expect(mesh.unmount(0, 0)).toBe(false);
    const half = findNavPath(mesh, at(-20, 0), at(20, 0))!;
    expect(half.complete).toBe(false);
    expect(half.points.at(-1)!.x).toBeLessThan(0);
    expect(half.points.at(-1)!.x).toBeGreaterThan(-0.3);
    for (const z of [-2, -1, 0, 1]) mesh.mount(buildNavTile({}, 0, z, [flat()]));
    expect(findNavPath(mesh, at(-20, 0), at(20, 0))!.length).toBeCloseTo(40, 5);
  });

  it('streams with TileStream', async () => {
    const mesh = new NavMesh(), stream = new TileStream({
      load: async (id) => buildNavTile({}, ...(id.split(',').map(Number) as [number, number]), [flat()]),
      mount: (_id, tile) => mesh.mount(tile), unmount: (id) => mesh.unmount(...(id.split(',').map(Number) as [number, number])),
    });
    const want = (...ids: string[]) => ids.map((id) => ({ id, lod: 0 }));
    stream.update(want('0,0', '1,0'), 2);
    await new Promise((r) => setTimeout(r, 0));
    stream.update(want('0,0', '1,0'), 2);
    expect(findNavPath(mesh, at(2, 2), at(30, 2))!.complete).toBe(true);
    stream.update(want('1,0'), 2);
    expect(mesh.tiles()).toEqual([[1, 0]]);
    stream.dispose();
    expect(mesh.tiles()).toEqual([]);
  });

  it('things put in the way are walked round, across tile borders too, and leave no trace', () => {
    const mesh = meshOf([flat()], 1), world = new CollisionWorld(), clean = mesh.rectangles();
    const car = world.addOrientedBox('car', 0, 0, 2, 12, 0.4, 'solid', 1.5, 0);
    mesh.block(car);
    const round = findNavPath(mesh, at(-5, 0), at(5, 0))!;
    expect(round.complete).toBe(true);
    expect(round.length).toBeGreaterThan(13);
    expect(mesh.at(0, 0, 0)).toBeNull();
    // The same place again costs nothing.
    const { version } = mesh;
    mesh.block(car);
    mesh.refresh();
    expect(mesh.version).toBe(version);
    mesh.block(world.addOrientedBox('car', 0, 8, 2, 4, 0.4, 'solid', 1.5, 0));
    expect(findNavPath(mesh, at(-5, 0), at(5, 0))!.length).toBeCloseTo(10, 5);
    // It is still there for tiles that come later.
    mesh.mount(buildNavTile({}, 0, 0, [flat()]));
    expect(mesh.at(0.5, 0, 8)).toBeNull();
    expect(mesh.unblock('car')).toBe(true);
    expect(mesh.unblock('car')).toBe(false);
    mesh.refresh();
    expect(mesh.rectangles().map(String).sort()).toEqual(clean.map(String).sort());
    // Over somebody's head it doesn't matter.
    mesh.block(world.addBox('sign', -1, -1, 1, 1, 'solid', 1, 2.5));
    expect(mesh.at(0, 0, 0)).not.toBeNull();
  });

  it('a search can be spread over many turns, with the same result, and survives a change half way', () => {
    const mesh = meshOf([flat(), navColliders(collidersOf(yard(7)))], 2), a = mesh.nearest(-28, 0, -28, 5)!, goal = mesh.nearest(27, 0, 28, 5)!;
    const once = findNavPath(mesh, a, goal)!, slow = new NavSearch(mesh, a, goal);
    let turns = 0;
    while (!slow.run(5)) turns++;
    expect(turns).toBeGreaterThan(3);
    expect(slow.path!.points).toEqual(once.points);
    const changed = new NavSearch(mesh, a, goal);
    changed.run(10);
    mesh.block(new CollisionWorld().addCircle('new', once.points[0].x, once.points[0].z, 1, 'solid', 3, 0));
    mesh.refresh();
    changed.run();
    expect(changed.path!.points).toEqual(findNavPath(mesh, a, goal)!.points);
  });

  it('refuses what makes no sense', () => {
    for (const bad of [{ cell: 0 }, { cell: NaN }, { cells: 7.5 }, { radius: -1 }, { height: 0 }, { slope: 90 }]) expect(() => new NavMesh(bad)).toThrow(RangeError);
    expect(() => buildNavTile({}, 0.5, 0, [])).toThrow(RangeError);
    expect(() => buildNavTile({}, 0, 0, [{ vertices: [0, 0, NaN, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2] }])).toThrow(RangeError);
    expect(() => navHeightfield(2, 2, [0, 0, 0], [1, 1])).toThrow(RangeError);
    const empty = new NavMesh();
    empty.mount(buildNavTile({}, 0, 0, []));
    expect(findNavPath(empty, at(1, 1), at(2, 2))).toBeNull();
    expect(() => empty.nearest(NaN, 0, 0)).toThrow(RangeError);
  });
});

describe('agents', () => {
  const run = (agents: NavAgents, ticks: number, each?: () => void): void => {
    for (let i = 0; i < ticks; i++) {
      agents.update(1 / 60);
      each?.();
    }
  };

  it('walk to their goal at their speed, stop there, and say so', () => {
    const agents = new NavAgents(meshOf([flat()])), a = agents.add({ position: at(-6, 0), speed: 2 });
    a.go(at(6, 0));
    expect(a.status).toBe('searching');
    run(agents, 60);
    expect(a.status).toBe('walking');
    expect(Math.hypot(a.vx, a.vz)).toBeCloseTo(2, 2);
    run(agents, 400);
    expect([a.status, a.why]).toEqual(['arrived', 'there']);
    expect(far(a, at(6, 0))).toBeLessThan(0.11);
    expect(a.vx).toBe(0);
  });

  it('pass each other without touching: head on, crossing, in a crowd', () => {
    const agents = new NavAgents(meshOf([flat()])), n = 16;
    for (let i = 0; i < n; i++) {
      const c = Math.cos((i / n) * Math.PI * 2) * 9, s = Math.sin((i / n) * Math.PI * 2) * 9;
      agents.add({ position: at(c, s) }).go(at(-c, -s));
    }
    let nearest = Infinity;
    run(agents, 1500, () => {
      agents.agents.forEach((a, i) => agents.agents.slice(0, i).forEach((b) => (nearest = Math.min(nearest, far(a, b)))));
    });
    expect(nearest).toBeGreaterThan(0.58);
    expect(agents.agents.filter((a) => a.status === 'arrived').length).toBe(n);
  });

  it('give way to a car that drives through, and to one that parks on their way', () => {
    const mesh = meshOf([flat()], 2), agents = new NavAgents(mesh), a = agents.add({ position: at(-8, 0) }), car = agents.avoid({ x: 0, y: 0, z: -12, radius: 1.2 });
    a.go(at(12, 0));
    let nearest = Infinity;
    run(agents, 400, () => {
      car.z += 3 / 60;
      nearest = Math.min(nearest, far(a, car));
    });
    expect(nearest).toBeGreaterThan(1.4);
    agents.forget(car);
    mesh.block(new CollisionWorld().addBox('parked', 5, -6, 7, 6, 'solid', 1.5, 0));
    run(agents, 40);
    expect(a.route.length).toBeGreaterThan(1);
    run(agents, 1400);
    expect(a.status).toBe('arrived');
  });

  it('are led out of what is put on top of them', () => {
    const mesh = meshOf([flat()]), agents = new NavAgents(mesh), a = agents.add({ position: at(0, 0) });
    mesh.block(new CollisionWorld().addBox('crate', -1, -0.8, 1, 0.8, 'solid', 1.5, 0));
    run(agents, 120);
    expect(mesh.at(a.x, a.y, a.z)).not.toBeNull();
    a.go(at(5, 0));
    run(agents, 400);
    expect(a.status).toBe('arrived');
  });

  it('go as near as they can, wait, and go on when the rest of the world arrives', () => {
    const mesh = meshOf([flat()], 1), agents = new NavAgents(mesh), a = agents.add({ position: at(4, 4), speed: 4 });
    a.go(at(28, 4));
    run(agents, 400);
    expect(a.status).toBe('waiting');
    expect(a.why).toMatch(/near/);
    expect(a.x).toBeGreaterThan(15.7);
    mesh.mount(buildNavTile({}, 1, 0, [flat()]));
    run(agents, 400);
    expect(a.status).toBe('arrived');
    // And without any floor at all they stand still.
    mesh.unmount(1, 0);
    a.go(at(4, 4));
    run(agents, 30);
    expect([a.status, a.why]).toEqual(['waiting', 'there is no floor here']);
    mesh.mount(buildNavTile({}, 1, 0, [flat()]));
    run(agents, 600);
    expect(a.status).toBe('arrived');
  });

  it('keep to their limits per tick, however many ask at once', () => {
    const mesh = meshOf([flat(), navColliders(collidersOf(yard(7)))], 2), agents = new NavAgents(mesh, { search: 40 }), r = random(4), spent: number[] = [];
    for (let i = 0; i < 30; i++) agents.add({ position: mesh.nearest(r(-30, 30), 0, r(-30, 30), 5)! }).go(mesh.nearest(r(-30, 30), 0, r(-30, 30), 5)!);
    const spy = vi.spyOn(NavSearch.prototype, 'run');
    run(agents, 40, () => {
      // The limit that each search was given never adds up to more than the tick's.
      spent.push(Math.max(0, ...spy.mock.calls.map((c) => c[0] ?? 0)));
      spy.mockClear();
    });
    spy.mockRestore();
    expect(Math.max(...spent)).toBeLessThanOrEqual(40);
    expect(agents.agents.some((a) => a.status === 'searching')).toBe(true);
    run(agents, 600);
    expect(agents.agents.some((a) => a.status === 'searching')).toBe(false);
  });

  it('do the same every time and at any frame rate, and go on from a save to the bit', () => {
    const build = (): [NavMesh, NavAgents, { x: number; y: number; z: number; radius: number }] => {
      const mesh = meshOf([flat(), navColliders(collidersOf(yard(3, 30)))], 2), agents = new NavAgents(mesh, { search: 30 }), r = random(8);
      const car = agents.avoid({ x: -20, y: 0, z: 0, radius: 1 });
      for (let i = 0; i < 20; i++) agents.add({ position: mesh.nearest(r(-25, 25), 0, r(-25, 25), 5)! }).go(mesh.nearest(r(-25, 25), 0, r(-25, 25), 5)!);
      return [mesh, agents, car];
    };
    const drive = (agents: NavAgents, car: { x: number }, from: number, to: number, per = 1): void => {
      for (let i = from; i < to; i += per) {
        car.x = -20 + ((i + per) / 60) * 2;
        agents.update(per / 60);
      }
    };
    const all = (a: NavAgents): number[] => a.agents.flatMap((b) => [b.x, b.y, b.z, b.vx, b.vz]);
    const [, one, car1] = build(), [, two, car2] = build(), [, slow, car3] = build();
    drive(one, car1, 0, 600);
    drive(two, car2, 0, 7);
    // In the middle of searches, through JSON, into another world.
    const saved = JSON.parse(JSON.stringify(two.save())), [, three, car4] = build();
    expect(saved.queue.length).toBeGreaterThan(0);
    three.restore(saved);
    drive(two, car2, 7, 600);
    drive(three, car4, 7, 600);
    expect(all(two)).toEqual(all(one));
    expect(all(three)).toEqual(all(one));
    drive(slow, car3, 0, 600, 2);
    all(slow).forEach((v, i) => expect(v).toBeCloseTo(all(one)[i], 6));
  });

  it('two groups pass each other in a corridor hardly wider than two people', () => {
    const world = new CollisionWorld();
    world.addBox('left', -12, -3, 12, -0.7, 'solid', 3, 0);
    world.addBox('right', -12, 0.7, 12, 3, 'solid', 3, 0);
    const agents = new NavAgents(meshOf([flat(16), navColliders(collidersOf(world))]));
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) agents.add({ position: at(s * (9 + i), 0) }).go(at(-s * (11 - i), 0));
    run(agents, 2400);
    expect(agents.agents.map((a) => a.status)).toEqual(Array(6).fill('arrived'));
  });

  it('wait next to somebody who stands on their goal, and take it when he leaves', () => {
    const agents = new NavAgents(meshOf([flat()])), first = agents.add({ position: at(3, 0) }), second = agents.add({ position: at(-3, 0) });
    second.go(at(3, 0));
    run(agents, 500);
    expect([second.status, second.why]).toEqual(['waiting', 'somebody stands there']);
    expect(far(first, second)).toBeGreaterThan(0.59);
    first.go(at(3, 5));
    run(agents, 600);
    expect(second.status).toBe('arrived');
  });

  it('come through a storm: goals, parked cars and whole tiles that change all the time', () => {
    for (const seed of [3, 5, 10]) {
      const r = random(seed * 911), world = new CollisionWorld(), cars = new CollisionWorld();
      for (let i = 0; i < 40; i++) {
        const x = r(-30, 30), z = r(-30, 30);
        if (i % 2) world.addOrientedBox(`house ${i}`, x, z, r(1, 6), r(1, 6), r(0, 3), 'solid', r(1, 4), 0);
        else world.addCircle(`pillar ${i}`, x, z, r(0.3, 1.5), 'solid', 4, 0);
      }
      const geometry = [flat(34), navColliders(collidersOf(world))], mesh = meshOf(geometry, 2), agents = new NavAgents(mesh, { search: 60 });
      const free = (): NavSpot => mesh.nearest(r(-30, 30), 0, r(-30, 30), 6) ?? free(), taken = (p: NavPoint): boolean => agents.agents.some((a) => far(a, p) < 0.8);
      while (agents.agents.length < 40) {
        const p = free();
        if (!taken(p)) agents.add({ position: p, speed: r(1, 2) });
      }
      let nearest = Infinity, gone: [number, number] = [0, 0];
      for (let t = 0; t < 1200; t++) {
        if (t % 20 === 0) agents.agents[Math.floor(r(0, 40))].go(free());
        if (t % 70 === 0) {
          const id = `car ${Math.floor(r(0, 6))}`, p = free();
          if (!mesh.unblock(id) && !agents.agents.some((a) => far(a, p) < 4)) mesh.block(cars.addOrientedBox(id, p.x, p.z, 2, 4.4, r(0, 3), 'solid', 1.5, 0));
        }
        if (t % 200 === 100) mesh.unmount(...(gone = [Math.floor(r(-2, 2)), Math.floor(r(-2, 2))]));
        if (t % 200 === 160) mesh.mount(buildNavTile({}, ...gone, geometry));
        agents.update(1 / 60);
        agents.agents.forEach((a, i) => agents.agents.slice(0, i).forEach((b) => (nearest = Math.min(nearest, far(a, b)))));
      }
      expect(nearest, `seed ${seed}`).toBeGreaterThan(0.5);
      mesh.refresh();
      for (const a of agents.agents) expect(mesh.at(a.x, a.y, a.z), `seed ${seed}`).not.toBeNull();
      for (let i = 0; i < 300; i++) {
        const a = free(), path = findNavPath(mesh, a, free())!;
        expect(walkable(mesh, a, path.points), `seed ${seed}, path ${i}`).toBe(true);
      }
    }
  }, 60000);

  it('never say they are there when a wall is between, and take a goal by the wall as reached beside it', () => {
    const world = new CollisionWorld(), mesh = meshOf([flat()]), agents = new NavAgents(mesh);
    mesh.block(world.addBox('building', 9, 2, 11, 4, 'solid', 3, 0));
    const inside = agents.add({ position: at(1, 3), speed: 4 }), beside = agents.add({ position: at(1, 6), speed: 4 }), close = agents.add({ position: at(1, 0), speed: 4 });
    inside.go(at(10, 3));
    beside.go(at(8.95, 3.5));
    close.go(at(10, 2.5), 1.5);
    run(agents, 500);
    expect(findNavPath(mesh, at(1, 3), at(10, 3))!.complete).toBe(false);
    expect([inside.status, inside.why]).toEqual(['waiting', 'no way leads there; this is as near as it gets']);
    expect(beside.status).toBe('arrived');
    expect(beside.x).toBeLessThan(9);
    // It asked for no more than a metre and a half.
    expect(close.status).toBe('arrived');
  });

  it('a search finds out when the tile of its goal arrives', () => {
    const mesh = new NavMesh();
    for (const x of [0, 1]) mesh.mount(buildNavTile({}, x, 0, [flat(60)]));
    const search = new NavSearch(mesh, mesh.at(1, 0, 3)!, at(36, 3));
    expect(search.run(1)).toBe(false);
    mesh.mount(buildNavTile({}, 2, 0, [flat(60)]));
    search.run();
    expect(search.path!.complete).toBe(true);
    expect(search.path!.points.at(-1)).toMatchObject({ x: 36, z: 3 });
  });

  it('a save right after the floor or an obstacle changed goes on just the same', () => {
    const mesh = new NavMesh(), all = (a: NavAgents) => a.agents.map((b) => [b.x, b.z, b.vx, b.vz, b.why]);
    for (const x of [0, 1]) mesh.mount(buildNavTile({}, x, 0, [flat(60)]));
    const one = new NavAgents(mesh), two = new NavAgents(mesh), car = one.avoid({ x: 7, y: 0, z: 3, radius: 1 }), twin = two.avoid({ x: 0, y: 0, z: 0, radius: 1 });
    one.add({ position: at(1, 3), speed: 4 }).go(at(27, 3));
    run(one, 15);
    mesh.block(new CollisionWorld().addBox('gate', 9, 0, 10, 6, 'solid', 3, 0));
    mesh.refresh();
    car.x = 7.1;
    one.update(1 / 120);
    two.restore(JSON.parse(JSON.stringify(one.save())));
    expect(twin.x).toBe(7.1);
    for (let i = 0; i < 200; i++) {
      car.x = twin.x = 7.1 + i / 30;
      one.update(1 / 120);
      two.update(1 / 120);
      expect(all(two)).toEqual(all(one));
    }
  });

  it('refuse what makes no sense', () => {
    const agents = new NavAgents(meshOf([flat()]));
    expect(() => agents.add({ position: at(NaN, 0) })).toThrow(RangeError);
    expect(() => agents.add({ position: at(0, 0), radius: 2 })).toThrow(/radius/);
    expect(() => agents.add({ position: at(0, 0), speed: 0 })).toThrow(RangeError);
    expect(() => agents.add({ position: at(0, 0) }).go(at(0, Infinity))).toThrow(RangeError);
    expect(() => new NavAgents(meshOf([flat()]), { search: 0 })).toThrow(RangeError);
  });
});

describe('senses', () => {
  const scene = (wall = true) => {
    const world = new CollisionWorld();
    if (wall) world.addBox('wall', 5, -3, 5.3, 3, 'solid', 3, 0);
    const senses = new Senses(senseClearLine(world)), eye = senses.watcher('guard', { notice: 0.2, memory: 5 }), thief = senses.target('thief');
    eye.faceX = 1;
    eye.faceZ = 0;
    const run = (seconds: number): void => {
      for (let i = 0; i < seconds * 30; i++) senses.update(1 / 30);
    };
    return { world, senses, eye, thief, run };
  };

  it('see what is in front and not hidden, after a moment, and remember where it went', () => {
    const { eye, thief, run } = scene();
    Object.assign(thief, at(10, 0));
    run(1);
    expect(eye.recall('thief')).toBeNull();
    Object.assign(thief, at(10, 8));
    run(0.1);
    expect(eye.recall('thief')).toBeNull();
    expect(eye.suspicion('thief')).toBeGreaterThan(0);
    run(0.5);
    expect(eye.recall('thief')).toMatchObject({ seen: true, by: 'sight', sure: 1, x: 10, z: 8 });
    Object.assign(thief, at(10, 0));
    run(1);
    const m = eye.recall('thief')!;
    expect(m).toMatchObject({ seen: false, x: 10, z: 8 });
    expect(m.age).toBeCloseTo(1, 1);
    expect(m.sure).toBeCloseTo(0.8, 1);
    run(5);
    expect(eye.memories()).toEqual([]);
  });

  it('do not see behind them, nor over a low wall those who crouch; near by they notice anyway', () => {
    const { world, eye, thief, run } = scene(false);
    Object.assign(thief, at(-4, 0));
    run(1);
    expect(eye.recall('thief')).toBeNull();
    Object.assign(thief, at(-1, 0));
    run(0.1);
    expect(eye.recall('thief')?.seen).toBe(true);
    eye.forget('thief');
    world.addBox('low', 8, -3, 8.3, 3, 'solid', 1.3, 0);
    Object.assign(thief, at(9, 0));
    thief.height = 1;
    run(2);
    expect(eye.recall('thief')).toBeNull();
    thief.height = 1.8;
    run(2);
    expect(eye.recall('thief')?.seen).toBe(true);
  });

  it('hear noises, half as far through walls, and can be told', () => {
    const { senses, eye, thief, run } = scene();
    Object.assign(thief, at(-30, 0));
    senses.noise('shot', at(10, 0), 12);
    run(0.1);
    expect(eye.recall('shot')).toBeNull();
    senses.noise('shot', at(10, 0), 25);
    senses.noise('step', at(0, 6), 8);
    run(0.1);
    expect(eye.recall('shot')).toMatchObject({ by: 'sound', x: 10 });
    expect(eye.recall('step')).toMatchObject({ by: 'sound', z: 6 });
    eye.tell({ id: 'thief', ...at(3, 9), age: 2 });
    expect(eye.recall('thief')).toMatchObject({ by: 'told', age: 2 });
    eye.tell({ id: 'thief', ...at(0, 0), age: 3 });
    expect(eye.recall('thief')!.z).toBe(9);
  });

  it('never try more lines than allowed, and still everybody gets a turn', () => {
    let rays = 0;
    const senses = new Senses(() => ++rays > 0, { rays: 30 }), watchers: SenseWatcher[] = [];
    for (let i = 0; i < 20; i++) {
      Object.assign(senses.target(`t${i}`), at(i, 10));
      const w = senses.watcher(`w${i}`, { fov: 360 });
      w.x = i;
      watchers.push(w);
    }
    for (let i = 0; i < 200; i++) {
      rays = 0;
      senses.update(1 / 60);
      expect(rays).toBeLessThanOrEqual(30);
    }
    for (const w of watchers) expect(w.memories().length).toBe(20);
  });

  it('hear with more watchers than rays, forget old noise first, and never stop looking', () => {
    const senses = new Senses(() => true, { rays: 4 }), watchers = Array.from({ length: 9 }, (_, i) => senses.watcher(`w${i}`, { fov: 360 })), target = senses.target('thief');
    target.z = 1;
    for (let i = 0; i < 500; i++) {
      senses.noise(`horn ${i}`, at(0, 4), 5);
      target.z = 1 + i / 50;
      senses.update(1 / 60);
    }
    expect(senses.save().noises.length).toBeLessThanOrEqual(200);
    for (const w of watchers) {
      expect(w.memories().some((m) => m.by === 'sound')).toBe(true);
      expect(w.recall('thief')!.z).toBeGreaterThan(10);
    }
  });

  it('take turns in the same order after a save, however they were added again', () => {
    const make = (ids: string[]) => {
      const senses = new Senses(() => true, { rays: 4 }), w = ids.map((id) => senses.watcher(id, { notice: 0, fov: 360 }));
      for (const id of [...ids].reverse()) senses.target(`t ${id}`).z = 5;
      return { senses, known: () => Object.fromEntries(w.map((x) => [x.id, x.memories()])) };
    }, one = make(['a', 'b', 'c']), two = make(['c', 'a', 'b']);
    one.senses.update(0.1);
    two.senses.restore(JSON.parse(JSON.stringify(one.senses.save())));
    for (let i = 0; i < 9; i++) {
      one.senses.update(0.1);
      two.senses.update(0.1);
      expect(two.known()).toEqual(one.known());
    }
  });

  it('go on from a save as if nothing had happened', () => {
    const a = scene(), b = scene(), move = (s: ReturnType<typeof scene>, i: number): void => {
      Object.assign(s.thief, at(10 + i * 0.05, 12 - i * 0.3));
      if (i === 12) s.senses.noise('shot', at(4, 4), 20);
      s.senses.update(1 / 20);
    };
    for (let i = 0; i < 14; i++) move(a, i);
    b.senses.restore(JSON.parse(JSON.stringify(a.senses.save())));
    for (let i = 14; i < 60; i++) {
      move(a, i);
      move(b, i);
      expect(b.eye.memories()).toEqual(a.eye.memories());
    }
    expect(a.eye.memories().length).toBe(2);
    expect(() => new Senses(() => true).restore(a.senses.save())).toThrow(/guard/);
  });
});

describe('cover', () => {
  it('is out of sight, reachable, and the nearest that will do', () => {
    const world = new CollisionWorld();
    world.addBox('house', 2, 4, 6, 7, 'solid', 3, 0);
    world.addBox('far house', -10, 9, -7, 12, 'solid', 3, 0);
    const mesh = meshOf([flat(), navColliders(collidersOf(world))], 2), clear = senseClearLine(world), from = at(0, 0), enemy = at(12, -4);
    const cover = findCover(mesh, clear, from, [enemy])!;
    expect(cover.crouch).toBe(false);
    expect(clear(enemy.x, 1.65, enemy.z, cover.x, 1.75, cover.z)).toBe(false);
    expect(cover.path.complete).toBe(true);
    expect(cover.path.length).toBeLessThan(9);
    // From two sides that one is no good.
    const both = findCover(mesh, clear, from, [enemy, at(-3, 14)]);
    if (both) for (const e of [enemy, at(-3, 14)]) expect(clear(e.x, 1.65, e.z, both.x, 1.75, both.z)).toBe(false);
    expect(findCover(meshOf([flat()], 1), () => true, from, [enemy])).toBeNull();
  });

  it('takes low walls for crouching, spreads its work and says what was wrong with the rest', () => {
    const world = new CollisionWorld();
    world.addBox('low', 3, -4, 3.4, 4, 'solid', 1.4, 0);
    const mesh = meshOf([flat(), navColliders(collidersOf(world))]), clear = senseClearLine(world), search = new CoverSearch(mesh, clear, at(0, 0), [at(14, 0)]);
    let turns = 0;
    while (!search.run(3)) turns++;
    expect(turns).toBeGreaterThan(0);
    expect(search.best).toMatchObject({ crouch: true });
    expect(search.best!.x).toBeLessThan(3);
    expect(search.best!).toEqual(findCover(mesh, clear, at(0, 0), [at(14, 0)]));
    // A car can be cover too.
    const open = meshOf([flat()]), street = new CollisionWorld();
    open.block(street.addBox('van', 3, -3, 5, 3, 'solid', 2.4, 0));
    expect(findCover(open, senseClearLine(street), at(0, 0), [at(14, 0)])).toMatchObject({ crouch: false });
    const exposed = new CoverSearch(mesh, () => true, at(0, 0), [at(14, 0)]);
    exposed.run();
    expect(exposed.best).toBeNull();
    expect(exposed.tried.seen).toBeGreaterThan(0);
  });
});

describe('behaviour trees', () => {
  interface Dog {
    hungry: boolean;
    cat: boolean;
    log: string[];
  }
  const b = behaviors<Dog>();
  const lasting = (name: string, seconds: number, end: BehaviorOutcome = 'success') =>
    b.act(name, {
      start: (d) => (d.log.push(`+${name}`), { left: seconds }),
      run: (_d, dt, m) => ((m.left -= dt) > 1e-9 ? 'running' : end),
      stop: (d, _m, why) => void d.log.push(`-${name} ${why}`),
    });
  const dog = (): Dog => ({ hungry: false, cat: false, log: [] });
  const life = () => b.select('life', b.when('sees a cat', (d) => d.cat, lasting('chase', 1)), b.sequence('dinner', b.check('hungry', (d) => d.hungry), lasting('eat', 0.5), lasting('nap', 0.5)), lasting('lie about', 9));

  it('do the most important thing, and let go of the other one first', () => {
    const d = dog(), tree = new BehaviorTree(life(), d);
    expect(tree.tick(0.1)).toBe('running');
    d.hungry = true;
    tree.tick(0.1);
    d.cat = true;
    tree.tick(0.1);
    d.cat = false;
    tree.tick(0.1);
    expect(d.log).toEqual(['+lie about', '-lie about stopped', '+eat', '-eat stopped', '+chase', '-chase stopped', '+eat']);
    d.hungry = false;
    // A sequence goes on with what it had begun.
    for (let i = 0; i < 4; i++) tree.tick(0.1);
    expect(d.log.slice(-2)).toEqual(['-eat success', '+nap']);
    tree.stop();
    expect(d.log.at(-1)).toBe('-nap stopped');
    expect(tree.running).toBe(false);
    tree.stop();
    expect(d.log.at(-1)).toBe('-nap stopped');
  });

  it('say what they do and why', () => {
    const d = dog(), tree = new BehaviorTree(life(), d);
    expect(tree.inspect().decision).toBeNull();
    tree.tick(0.1);
    expect(tree.inspect()).toMatchObject({ decision: 'lie about', way: ['life', 'lie about'], outcome: 'running', why: ['sees a cat: no', 'not dinner (hungry: no)'] });
    d.hungry = true;
    tree.tick(0.1);
    expect(tree.inspect()).toMatchObject({ decision: 'eat', why: ['sees a cat: no', 'hungry: yes'] });
    d.cat = true;
    tree.tick(0.1);
    expect(tree.inspect()).toMatchObject({ decision: 'chase', way: ['life', 'sees a cat', 'chase'], why: ['sees a cat: yes'] });
    expect(tree.inspect().root.children[1].last).toBeNull();
  });

  it('are saved in the middle of something and go on without starting it again', () => {
    const d = dog(), tree = new BehaviorTree(life(), d);
    d.hungry = true;
    for (let i = 0; i < 3; i++) tree.tick(0.1);
    const saved = JSON.parse(JSON.stringify(tree.save())), e: Dog = { ...dog(), hungry: true }, other = new BehaviorTree(life(), e);
    other.restore(saved);
    expect(other.inspect()).toEqual(tree.inspect());
    for (let i = 0; i < 5; i++) expect(other.tick(0.1)).toBe(tree.tick(0.1));
    expect(e.log).toEqual(d.log.slice(1));
    expect(other.save()).toEqual(tree.save());
    expect(() => new BehaviorTree(b.select('other'), dog()).restore(saved)).toThrow(/another/);
  });

  it('have the other usual parts', () => {
    const d = dog(), count = (node: Parameters<typeof b.not>[0], ticks: number): string => {
      const t = new BehaviorTree(node, d);
      return Array.from({ length: ticks }, () => t.tick(0.1)[0]).join('');
    };
    expect(count(b.wait(0.3), 5)).toBe('rrrsr');
    expect(count(b.not(b.check('no', () => false)), 1)).toBe('s');
    expect(count(b.optional(b.check('no', () => false)), 1)).toBe('s');
    expect(count(b.repeat(3, b.check('yes', () => true)), 4)).toBe('rrsr');
    expect(count(b.within(0.25, lasting('slow', 9)), 5)).toBe('rrrfr');
    expect(count(b.cooldown(0.25, b.check('yes', () => true)), 6)).toBe('sffsff');
    expect(count(b.together('both', lasting('a', 0.2), lasting('b', 0.4)), 5)).toBe('rrrsr');
    d.log.length = 0;
    expect(count(b.together('one fails', lasting('long', 9), lasting('bad', 0.2, 'failure')), 2)).toBe('rf');
    expect(d.log).toEqual(['+long', '+bad', '-bad failure', '-long stopped']);
    expect(() => new BehaviorTree(b.wait(1), d).tick(NaN)).toThrow(RangeError);
    expect(() => b.wait(-1)).toThrow(RangeError);
  });
});

describe('an officer', () => {
  /** A street from tile to tile with a house to vanish behind. */
  const chase = () => {
    const world = new CollisionWorld();
    world.addBox('house', 24, -6, 32, 2, 'solid', 5, 0);
    world.addBox('shed', 6, 3, 8, 5, 'solid', 3, 0);
    const mesh = new NavMesh(), geometry = [flat(60), navColliders(collidersOf(world))];
    const agents = new NavAgents(mesh), senses = new Senses(senseClearLine(world));
    const officer = agents.add({ position: at(1, 1), speed: 4 }), runner = agents.add({ position: at(9, 1), speed: 3.6 });
    const eyes = senses.watcher('officer', { memory: 8 }), seen = senses.target('runner');
    const b = behaviors<{ target: string }>(), last = () => eyes.recall('runner');
    const tree = new BehaviorTree(
      b.select(
        'duty',
        b.when('sees the runner', () => !!last()?.seen, b.act('chase', { run: () => (officer.go(last()!, 1), 'running'), stop: () => officer.stop() })),
        b.when('remembers the runner', () => !!last(), b.sequence('search', b.act('go where he was last seen', { start: () => (officer.go({ x: last()!.x, y: last()!.y, z: last()!.z }, 0.3), {}), run: () => (officer.status === 'arrived' ? 'success' : 'running') }), b.act('look round', { start: () => ({ turn: 0 }), run: (_d, dt, m) => ((m.turn += dt), 'running') }))),
        b.act('patrol', () => 'running'),
      ),
      { target: 'runner' },
    );
    const tiles = new Map([-1, 0].flatMap((z) => [0, 1, 2].map((x): [string, ReturnType<typeof buildNavTile>] => [`${x},${z}`, buildNavTile({}, x, z, geometry)])));
    let time = 0;
    const tick = (): void => {
      // Only the tiles round the officer are there.
      const [cx] = mesh.tileAt(officer.x, officer.z);
      for (const [key, tile] of tiles) {
        const near = Math.abs(tile.x - cx) <= 1;
        if (near && !mesh.has(tile.x, tile.z)) mesh.mount(tile);
        else if (!near && mesh.has(tile.x, tile.z)) mesh.unmount(tile.x, tile.z);
        void key;
      }
      Object.assign(eyes, { x: officer.x, y: officer.y, z: officer.z });
      if (Math.hypot(officer.vx, officer.vz) > 0.1) Object.assign(eyes, { faceX: officer.vx, faceZ: officer.vz });
      else if (!last()) Object.assign(eyes, { faceX: 1, faceZ: 0 });
      Object.assign(seen, { x: runner.x, y: runner.y, z: runner.z });
      senses.update(1 / 60);
      tree.tick(1 / 60);
      agents.update(1 / 60);
      time += 1 / 60;
    };
    /** Target, route and decision, as a debug view would show them. */
    const inspect = () => ({ target: last() && { id: last()!.id, seen: last()!.seen, at: [last()!.x, last()!.z] }, route: officer.route, status: officer.status, ...tree.inspect() });
    return { mesh, agents, senses, officer, runner, tree, tick, inspect, clear: senseClearLine(world), time: () => time };
  };

  it('chases somebody over a tile border, and one can read whom, which way and why; behind a house he loses him', () => {
    const { mesh, officer, runner, tick, inspect, clear } = chase();
    tick();
    runner.go(at(28, 4.5));
    for (let i = 0; i < 90; i++) tick();
    let now = inspect();
    expect(now.decision).toBe('chase');
    expect(now.why).toEqual(['sees the runner: yes']);
    expect(now.target).toMatchObject({ id: 'runner', seen: true });
    expect(now.route.length).toBeGreaterThan(0);
    expect(far(now.route.at(-1)!, runner)).toBeLessThan(1);
    const [from] = mesh.tileAt(officer.x, officer.z);
    for (let i = 0; i < 260; i++) tick();
    expect(from).toBe(0);
    expect(mesh.tileAt(officer.x, officer.z)[0]).toBe(1);
    expect(inspect().decision).toBe('chase');
    // Round the corner of the house, and on behind it.
    runner.speed = 6;
    runner.go(at(33.5, -4));
    let lost = 0;
    for (let i = 0; i < 300 && !lost; i++) {
      tick();
      if (inspect().target && !inspect().target!.seen) lost = i + 1;
    }
    expect(lost).toBeGreaterThan(0);
    expect(clear(officer.x, 1.65, officer.z, runner.x, 1.2, runner.z)).toBe(false);
    now = inspect();
    expect(now.decision).toBe('go where he was last seen');
    expect(now.why).toEqual(['sees the runner: no', 'remembers the runner: yes']);
    const goal = now.route.at(-1)!;
    expect(far(goal, at(now.target!.at[0], now.target!.at[1]))).toBeLessThan(0.5);
  });

  it('gives up when he finds nobody there, and the whole chase is the same every time', () => {
    const story = (): [string[], number[]] => {
      const { officer, runner, tick, inspect } = chase(), told: string[] = [];
      tick();
      runner.speed = 6;
      runner.go(at(33.5, 4));
      for (let i = 0; i < 1500; i++) {
        if (i === 260) runner.go(at(33.5, -8));
        if (i === 380) runner.go(at(22, -4));
        tick();
        const d = inspect().decision!;
        if (told.at(-1) !== d) told.push(d);
      }
      return [told, [officer.x, officer.z, runner.x, runner.z]];
    };
    const [told, end] = story();
    expect(told).toContain('chase');
    expect(told.indexOf('go where he was last seen')).toBeGreaterThan(told.indexOf('chase'));
    expect(told.at(-1)).toBe('patrol');
    expect(story()).toEqual([told, end]);
  });
});
