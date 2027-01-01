import { describe, expect, it, vi } from 'vitest';
import { Object3D, Mesh, BoxGeometry } from 'three/webgpu';
import { CollisionWorld } from '../src/physics/collision';
import { box } from '../src/experimental/scene';
import { playBehaviors } from '../examples/studio/behavior/runtime';
import { afterEach } from 'vitest';
import { simulation } from '../examples/studio/guards/simulation';
import { saved, duplicate, guardAt, paste, type Item } from '../examples/studio/shell/document';
import { course } from '../examples/studio/shell/course';
import { dressKit } from '../examples/studio/shell/treasure';

const scene = (...nodes: Item[]) => saved({version: 1 as const, nodes});
const gate = (): Item => ({ ...box('gate'), opensAt: 2, scale: [3, 2, .25], position: [0, 1, -6] });
const goal = (): Item => ({ ...box('goal'), name: 'Home', winText: 'Welcome home!', position: [0, 0, -9] });

function start(items: Item[]) {
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }), getElementById: () => null, body: { append() {} },
  });
  const objects = new Map(items.map(n => {
    const o = new Object3D();
    o.position.fromArray(n.position);
    if (n.model) {
      const statue = new Mesh(new BoxGeometry(6, 1, 1));
      statue.position.x = 10;
      o.add(statue);
    }
    return [n.id, o];
  }));
  const world = new CollisionWorld();
  const run = playBehaviors(items, id => objects.get(id), world, vi.fn())!;
  return { world, run, objects };
}
afterEach(() => vi.unstubAllGlobals());

describe('Pickups, gates and goals', () => {
  const coin: Item = { ...box('coin'), prize: 'gold' };
  it('limits both gate and finish to the prizes still in the scene', () => {
    const doc = scene(gate(), goal(), coin);
    const { run, world } = start(doc.nodes);
    expect(course(doc)!.goal.required).toBe(1);
    expect(doc.nodes[0].opensAt).toBe(2);
    expect(world.get('gate')).toBeDefined();
    for (let i = 0; i < 60; i++) run.step({ x: 0, z: 0 });
    expect(world.get('gate')).toBeUndefined();
    run.dispose();
  });
  it('starts with the gate clear when there is nothing to collect', () => {
    const doc = scene(gate(), goal());
    const { world, objects, run } = start(doc.nodes);
    expect(world.get('gate')).toBeUndefined();
    expect(objects.get('gate')!.position.y).toBeCloseTo(3.6);
    expect(course(doc)!.goal.required).toBe(0);
    run.dispose();
  });
  it('collects at either edge of an offset statue and never at its empty origin', () => {
    for (const x of [6, 14]) {
      const { run } = start(scene({ ...box('a'), prize: 'model', model: 'statue' }).nodes);
      run.step({ x: 0, z: 0 });
      expect(run.collected).toBe(0);
      run.step({ x, z: 0 });
      expect(run.collected).toBe(1);
      run.dispose();
    }
  });
  it('routes a guard around a closed gate and through it when clear', () => {
    const [guard] = guardAt([0, -.5, -4]);
    guard.patrolPath = [[0, -5]];
    const doc = scene({ ...gate(), scale: [18, 2, .25] }, guard, coin);
    const { world, run } = start(doc.nodes);
    const watch = simulation(doc.nodes, world);
    const agent = watch.guards[0].state.agent;
    const player = { x: 12, y: -.5, z: 12 };
    for (let i = 0; i < 110; i++) watch.step(player);
    expect(agent.z).toBeGreaterThan(-6);
    for (let i = 0; i < 60; i++) run.step({ x: 0, z: 0 });
    let min = agent.z;
    for (let i = 0; i < 300; i++) {
      watch.step(player);
      min = Math.min(min, agent.z);
    }
    expect(min).toBeLessThan(-7);
    run.dispose();
  });
  it('copies just the other objects when a selection includes the goal', () => {
    const doc = scene(coin, goal());
    expect(duplicate(doc, new Set(['goal']))).toEqual([]);
    expect(duplicate(doc, new Set(['coin', 'goal']))).toHaveLength(1);
    expect(paste(doc, [goal(), coin])).toHaveLength(1);
    expect(saved(doc).nodes.filter(n => n.winText)).toHaveLength(1);
  });
  it('opens the gate once, removes its collision and starts again from zero', () => {
    const a: Item = { ...box('a'), prize: 'apple' };
    const b: Item = { ...box('b'), prize: 'model', model: 'blue', position: [0, 0, -3] };
    const items = scene(gate(), a, b, goal()).nodes;
    const outputs: HTMLElement[] = [];
    vi.stubGlobal('document', {
      createElement: () => ({ style: { cssText: '' }, setAttribute() {}, remove: vi.fn() }),
      getElementById: () => null,
      body: { append: (e: HTMLElement) => outputs.push(e) },
    });
    try {
      for (let lap = 0; lap < 2; lap++) {
        const objects = new Map(items.map(n => {
          const o = new Object3D();
          o.position.fromArray(n.position);
          return [n.id, o];
        }));
        const world = new CollisionWorld(), sound = vi.fn();
        const run = playBehaviors(items, id => objects.get(id), world, vi.fn(), { keys: new Set(), travel: vi.fn(), sound })!;
        expect(run.collected).toBe(0);
        for (let i = 0; i < 70; i++) run.step({ x: 0, z: 0 });
        expect(run.collected).toBe(1);
        expect(objects.get('a')!.visible).toBe(false);
        expect(objects.get('b')!.visible).toBe(true);
        expect(world.get('gate')).toBeDefined();
        for (let i = 0; i < 70; i++) run.step({ x: 0, z: -3 });
        expect(world.get('gate')).toBeUndefined();
        expect(objects.get('gate')!.position.y).toBeCloseTo(3.6);
        expect(run.collected).toBe(2);
        expect(outputs.at(-2)?.textContent).toBe('Found 2 / 2');
        expect(sound.mock.calls.flat()).toEqual(['click', 'click', 'bass']);
        run.dispose();
        expect(outputs.at(-2)?.remove).toHaveBeenCalled();
      }
    } finally { vi.unstubAllGlobals(); }
  });
  it('prevents walking around a gate to win and uses the authored message even after renaming', () => {
    const walk = course(scene({ ...box('old'), name: 'Finish' }, gate(), goal(),
      { ...box('1'), prize: 'gold' }, { ...box('2'), prize: 'key' }))!;
    expect(walk.goal.winText).toBe('Welcome home!');
    expect(walk.step({ x: 0, z: -9, collected: 1 })).toBeUndefined();
    walk.restart();
    expect(walk.step({ x: 0, z: -9, collected: 2 })).toBe('finish');
    expect(course(scene(goal()))!.step({ x: 0, z: -9 })).toBe('finish');
  });
  it('checks imported data before making any moving colliders', () => {
    for (const opensAt of [0, -1, .5, NaN, 1000]) expect(() => scene({ ...gate(), opensAt })).toThrow();
    for (const winText of ['', '   ', 'x'.repeat(65)]) expect(() => scene({ ...goal(), winText })).toThrow();
    expect(() => scene({ ...gate(), scale: [1e6, 1, 1] })).toThrow();
    expect(() => scene({ ...goal(), prize: 'gold' })).toThrow();
    expect(() => scene({ ...box('a'), prize: 'model' })).toThrow();
    expect(() => scene(goal(), { ...goal(), id: 'other' })).toThrow();
    const forged: Item = { ...gate(), barrier: [1000, 1, 1] };
    scene(forged);
    expect(forged.barrier).toEqual([3, 2, .25]);
  });
  it('shares one mesh geometry per drawing and restores the original boxes on exit', () => {
    const items: Item[] = [gate(), goal(), ...(['apple', 'key', 'gold', 'gold'] as const)
      .map((prize, i) => ({ ...box(String(i)), prize }))];
    const objects = new Map(items.map(n => [n.id, new Mesh()]));
    const before = objects.get('2')!.geometry;
    const clear = dressKit(items, id => objects.get(id));
    const built = [...objects.values()].map(o => o.geometry);
    expect(new Set(built).size).toBe(5);
    for (const shape of built) {
      expect(shape.attributes.position.count).toBe(shape.attributes.color.count);
      expect(shape.attributes.position.count).toBeLessThan(5000);
    }
    clear();
    expect(objects.get('2')!.geometry).toBe(before);
  });
});
