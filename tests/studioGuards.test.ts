import { expect, it } from 'vitest';
import { EntityEditor, MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { CollisionWorld } from '../src/physics/collision';
import { SceneRuntime } from '../src/experimental/runtime';
import { box } from '../src/experimental/scene';
import { workspaceStore } from '../examples/studio/project/kinds';
import { studioTypes } from '../examples/studio/project/components';
import { prepareGame } from '../examples/studio/publish/game';
import { compile } from '../examples/studio/behavior/compiler';
import { tick } from '../examples/studio/behavior/runtime';
import { course } from '../examples/studio/shell/course';
import { checkGuards, coverAt, simulation, stops, type Guard } from '../examples/studio/guards/simulation';
import { nightWatch } from '../examples/studio/guards/sample';
import { guardAt, saved, type Item } from '../examples/studio/shell/document';

const guard = (options: Partial<Guard> = {}, id = 'g'): Item => ({
  ...box(id),
  guard: {
    patrol: [],
    sight: 8,
    hearing: 0,
    angle: 100,
    speed: 2,
    memory: 1,
    notice: 'chase',
    lost: 'search',
    catch: 'reset',
    ...options,
  },
});
const point = (x: number, z: number) => ({ x, y: -0.5, z });
it('patrols, spots, pursues and returns after losing the player', () => {
  const sim = simulation([guard({ patrol: [[0, 5]] })], new CollisionWorld());
  const g = sim.guards[0];
  for (let i = 0; i < 24; i++) sim.step(point(12, 12));
  expect(g.state.agent.z).toBeGreaterThan(0);
  expect(g.inspect().decision).toBe('Patrol');
  for (let i = 0; i < 45; i++) sim.step(point(0, 5));
  expect(g.inspect()).toMatchObject({ target: 'Player', decision: 'Chase', seen: true });
  expect(g.inspect().route.length).toBeGreaterThan(0);
  expect(g.inspect().why.join()).toContain('in sight');
  sim.step(point(15, 15));
  expect(g.inspect().decision).toBe('Search');
  expect(g.state.destination.z).toBe(5);
  for (let i = 0; i < 62; i++) sim.step(point(15, 15));
  expect(g.inspect().decision).toBe('Return');
  for (let i = 0; i < 240; i++) sim.step(point(15, 15));
  expect(g.inspect().decision).toBe('Patrol');
});
it('hears steps through cover only at half range and never sees through it', () => {
  const world = new CollisionWorld();
  world.addBox('wall', -3, 1, 3, 1.4, 'solid', 3, -0.5);
  const sim = simulation([guard({ hearing: 6 })], world),
    g = sim.guards[0];
  for (let i = 0; i < 80; i++) sim.step(point(i % 2 ? 0.4 : -0.4, 4));
  expect(g.inspect().decision).toBe('Patrol');
  sim.step(point(0, 2));
  sim.step(point(0.7, 2));
  expect(g.inspect().decision).toBe('Investigate');
  expect(sim.sees('g')).toBe(false);
  for (let i = 0; i < 14; i++) sim.step(point(0.7, 2));
  expect(g.inspect().route.some((p) => Math.abs(p.x) > 3)).toBe(true);
});
it('watches in place, catches once with a grace interval, then signals', () => {
  const sim = simulation([guard({ notice: 'watch', catch: 'signal' })], new CollisionWorld()),
    g = sim.guards[0];
  for (let i = 0; i < 55; i++) sim.step(point(0, 4));
  expect(g.inspect().decision).toBe('Watch');
  expect(g.state.agent.z).toBe(0);
  expect(sim.step(point(0, 0.6))).toBe('signal');
  expect(g.inspect().decision).toBe('Caught');
  expect(sim.step(point(0, 0.6))).toBeUndefined();
  expect(simulation([guard()], new CollisionWorld()).step(point(0, 0.6))).toBe('reset');
});
it('keeps patrols relative and strips transient guard data from plain scenes', () => {
  const g = guard({ patrol: [[0, 3]] });
  g.position[0] = 4;
  expect(stops(g)[1]).toEqual(point(4, 3));
  g.position[2] = 18;
  expect(() => checkGuards([g])).toThrow(/patrol/);
  saved({ version: 1, nodes: [g] });
  expect(g.guard).toBeUndefined();
});
it('saves only a known guard style and can return to the original boxes', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Gate');
  const parts = guardAt([2, -0.5, 0]);
  const doc = { version: 1 as const, nodes: parts };
  parts[0].watchStyle = 'station';
  await p.commit('Watch', async (d) =>
    d.set({ entry: projectRef('scene', await d.add('scene', 'Gate', doc)) }),
  );
  const game = await prepareGame(p.contents());
  expect(game.hasMotion).toBe(true);
  expect(JSON.parse(game.json).layout.nodes[0].guard.uniform).toBe('station');
  delete parts[0].watchStyle;
  expect(saved(doc).nodes[0].guard?.uniform).toBeUndefined();
  Object.assign(parts[0], { watchStyle: 'absent' });
  expect(() => saved(doc)).toThrow(/uniform/);
});

it('exports two patrols, supports undo, and lets a walker slip between their screens', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Night');
  const editor = new EntityEditor(p, studioTypes);
  let ids!: Awaited<ReturnType<typeof nightWatch>>;
  await editor.edit('Watch', async (e) => {
    ids = await nightWatch(e);
  });
  const original = await prepareGame(p.contents());
  const doc = JSON.parse(original.json).layout;
  const play = new SceneRuntime(doc);
  const sim = simulation(doc.nodes, play.collision);
  const run = course(doc)!;
  expect(run.guarded).toBe(true);
  let finished = false;
  expect(sim.guards).toHaveLength(2);
  expect(play.collision.queryRadius(0, 0, 20).length).toBeGreaterThan(0);
  play.keys.add('KeyW');
  for (let i = 0; i < 320; i++) {
    play.step();
    expect(sim.step(play.player)).toBeUndefined();
    if (run.step(play.player) === 'finish') finished = true;
  }
  expect(play.player.z).toBeLessThan(-15);
  expect(finished).toBe(true);
  expect(original.hasMotion).toBe(false);
  await editor.edit('Jacket', (e) => e.open(ids.scene).set(ids.guard, 'guard.uniform', 'harbour'));
  const dressed = await prepareGame(p.contents());
  expect(dressed.hasMotion).toBe(true);
  const actors = JSON.parse(dressed.json).layout.nodes as Item[];
  const person = actors.find((n) => n.guard?.uniform === 'harbour')!;
  expect(person).toBeDefined();
  expect(actors.some((n) => n.parent === person.id && n.name === 'Boot')).toBe(false);
  await p.undo();
  expect((await prepareGame(p.contents())).json).toBe(original.json);
  await editor.edit('Change route', (e) => e.open(ids.scene).set(ids.guard, 'guard.patrol', [[1, 2]]));
  expect((await prepareGame(p.contents())).json).not.toBe(original.json);
  await p.undo();
  expect((await prepareGame(p.contents())).json).toBe(original.json);
});
it('can turn both senses off, including a footstep at exactly the guard position', () => {
  const sim = simulation([guard({ sight: 0, hearing: 0 })], new CollisionWorld());
  sim.step(point(0, 0.7));
  for (let i = 0; i < 180; i++) expect(sim.step(point(0, 0))).toBeUndefined();
  expect(sim.guards[0].inspect()).toMatchObject({ decision: 'Patrol', seen: false });
});
it('can break off pursuit immediately on loss and keep the player hidden from a second guard', () => {
  const second = guard({ sight: 0 }, 'second');
  second.position[0] = 4;
  const sim = simulation([guard({ lost: 'return' }), second], new CollisionWorld());
  for (let i = 0; i < 50; i++) sim.step(point(0, 4));
  expect(sim.sees('g')).toBe(true);
  expect(sim.sees('second')).toBe(false);
  sim.step(point(15, 15));
  expect(sim.guards[0].inspect()).toMatchObject({ decision: 'Return', target: 'Home' });
});
it('only exposes a read-only sight flag to a behavior', () => {
  const source = (body: string) => 'export const fields = {}; export function update(game:Game):void {' + body + '}';
  const program = compile(source('if(game.seesPlayer) game.state = 2;'));
  for (const seen of [true, false, undefined])
    expect(
      tick(
        { ref: 'r', values: {}, revision: 'v', name: 'n', program },
        { time: 0, dt: 1 / 60, keys: new Set(), distance: 0, state: 0, seesPlayer: seen },
      ).state,
    ).toBe(seen ? 2 : 0);
  for (const line of ['game.seesPlayer=false;', 'game.say(game.target);', 'game.say(game.patrol);'])
    expect(() => compile(source(line))).toThrow();
});

it('goes on when a stop lies inside or right beside something solid', () => {
  for (const [name, x] of [['inside', 5], ['beside', 3.9]] as const) {
    const world = new CollisionWorld();
    world.addBox('crate', 4, -1, 6, 1, 'solid', 3, -0.5);
    const sim = simulation([guard({ patrol: [[x, 0], [0, 5]], sight: 0 })], world),
      g = sim.guards[0];
    const targets = new Set<string>();
    let closest = Infinity;
    for (let i = 0; i < 1200; i++) {
      sim.step(point(15, 15));
      targets.add(g.state.target);
      closest = Math.min(closest, Math.hypot(Math.max(0, 4 - g.state.agent.x), Math.max(0, Math.abs(g.state.agent.z) - 1)));
    }
    expect([...targets].sort(), name).toEqual(['Home', 'Stop 1', 'Stop 2']);
    expect(closest, name).toBeLessThan(0.8);
  }
});
it('leaves no wall behind when a guard carries a solid block, and finds the cover under a stop', async () => {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Cover');
  await new EntityEditor(p, studioTypes).edit('Scene', async (e) => {
    const s = await e.create('Scene', 'Scenes');
    const parent = s.add('Guard', { components: { transform: { position: [0, 0, 0] }, guard: { patrol: [[0, 6]] } } });
    const belt = s.add('Belt', { parent, components: { transform: { position: [0, 0, 0.4] } } });
    const block = { size: [1.4, 1.9, 0.1], solid: true };
    s.add('Shield', { parent: belt, components: { transform: { position: [0, 0, 0.2] }, block } });
    s.add('Crate', { components: { transform: { position: [5, 0, 5] }, block: { size: [2, 1, 2], solid: true } } });
    e.draft.set({ entry: projectRef('entities', s.id) });
  });
  const { nodes } = JSON.parse((await prepareGame(p.contents())).json).layout as { nodes: Item[] };
  const solid = nodes.filter((n) => n.collider).map((n) => nodes.find((m) => m.id === n.visualOf)!.name);
  expect(solid).toEqual(['Crate']);
  expect(coverAt(nodes, 5.5, 4.5)?.name).toBe('Crate');
  expect(coverAt(nodes, 3, 5)).toBeUndefined();
  expect(coverAt(nodes, 0, 0.6)).toBeUndefined();
});
