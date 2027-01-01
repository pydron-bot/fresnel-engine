import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { MemoryProjectBackend, projectRef } from 'fresnel-engine/experimental';
import { box } from '../src/experimental/scene';
import { SceneRuntime } from '../src/experimental/runtime';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import { guardAt, saved, type Item } from '../examples/studio/shell/document';
import { simulation, stops } from '../examples/studio/guards/simulation';
import { checkSpots, mix, phrase, type Spot } from '../examples/studio/shell/placeSound';

const bell: Spot = { voice: 'bell', radius: 10, volume: 0.7 };
describe('Open ground', () => {
  it('derives pickups from saved collectibles and rejects ambiguous or malformed choices', async () => {
    const gold: Item = { ...box('gold1'), prize: 'gold', pickup: { key: 'override', radius: Infinity } };
    const stray: Item = { ...box('plain'), pickup: { key: 'override', radius: Infinity } };
    const scene = (nodes: Item[]) => ({ version: 1 as const, nodes });
    saved(scene([gold, stray]));
    expect(gold.pickup).toEqual({ key: 'gold1', radius: 1.25 });
    expect(stray.pickup).toBeUndefined();
    expect(() => saved(scene([{ ...gold, prize: 'unknown' as 'gold' }]))).toThrow(/collectible/);
    expect(() => saved(scene([{ ...gold, soundPoint: bell }]))).toThrow();
    expect(() => saved(scene([gold, { ...box('child'), parent: gold.id }]))).toThrow(/collectible/);
    const p = await workspaceStore(new MemoryProjectBackend()).create('Prize');
    await p.commit('Start', async d => {
      delete gold.pickup;
      const id = await d.add('scene', 'Ground', scene([gold]));
      d.set({ entry: projectRef('scene', id) });
    });
    const game = JSON.parse((await prepareGame(p.contents())).json);
    expect(game.layout.nodes[0].pickup).toEqual({ key: 'gold1', radius: 1.25 });
  });
  it('keeps markers separate from models and hierarchies', () => {
    const n = { ...box('spot'), soundPoint: bell };
    expect(() => checkSpots([n], true)).toThrow();
    expect(() => checkSpots([{ ...n, model: 'house' }])).toThrow();
    expect(() => checkSpots([n, { ...box('child'), parent: n.id }])).toThrow();
  });
  it('publishes a guard and a sound without leaving the scene or saving live guard state', async () => {
    const p = await workspaceStore(new MemoryProjectBackend()).create('Watch');
    const [g, ...uniform] = guardAt([-3, -0.5, 4]);
    g.patrolPath = [
      [2, 0],
      [2, -2],
      [0, -2],
    ];
    const point: Item = { ...box('sound'), position: [3, 1, 4], soundPoint: bell };
    let id = '';
    await p.commit('Start', async (d) => {
      id = await d.add('scene', 'Ground', { version: 1, nodes: [g, ...uniform, point], spawn: [0, 14] });
      d.set({ entry: projectRef('scene', id) });
    });
    const doc = JSON.parse((await prepareGame(p.contents())).json).layout;
    expect(doc.nodes.find((n: Item) => n.id === 'sound').soundPoint).toEqual(bell);
    expect(doc.nodes.filter((n: Item) => n.visualOf === g.id)).toHaveLength(uniform.length);
    expect(stops(doc.nodes[0]).map((p) => [p.x, p.z])).toEqual([
      [-3, 4],
      [-1, 4],
      [-1, 2],
      [-3, 2],
    ]);
    const live = new SceneRuntime(doc);
    const watch = simulation(doc.nodes, live.collision);
    const agent = watch.guards[0];
    const start = agent.state.item.position.slice();
    for (let i = 0; i < 90; i++) watch.step(live.player);
    expect(agent.state.item.position).toEqual(start);
    expect(Math.hypot(agent.state.agent.x - start[0], agent.state.agent.z - start[2])).toBeGreaterThan(1);
    const savedFile = await p.read<{ nodes: Item[] }>(id);
    expect(savedFile.nodes[0].guard).toBeUndefined();
    expect(savedFile.nodes[0].patrolPath).toEqual(g.patrolPath);
  });
  it('does not accept arbitrary guard data or unbounded source parameters', () => {
    const [guard] = guardAt([0, -0.5, 0]);
    const check = (n: Item) => saved({ version: 1, nodes: [n] });
    expect(() => check({ ...guard, patrolPath: [[Infinity, 1]] })).toThrow();
    expect(() => check({ ...guard, patrolPath: Array(17).fill([0, 0]) })).toThrow();
    expect(() => check({ ...box('b'), soundPoint: { ...bell, radius: -1 } })).toThrow();
    expect(() => check({ ...box('b'), soundPoint: { ...bell, volume: NaN } })).toThrow();
    expect(() =>
      saved({ version: 1, nodes: Array.from({ length: 17 }, (_, i) => ({ ...box('a' + i), soundPoint: bell })) }),
    ).toThrow();
  });
  it('fades as the listener walks away and swaps sides as they turn', () => {
    const camera = new PerspectiveCamera();
    expect(mix(bell, [0, 0, 0], camera)).toEqual({ gain: 0.7, pan: 0 });
    expect(mix(bell, [5, 0, 0], camera)).toEqual({ gain: 0.175, pan: 1 });
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    expect(mix(bell, [5, 0, 0], camera).pan).toBeCloseTo(-1);
    expect(mix(bell, [0, 1, 10], camera).gain).toBe(0);
  });
  it.each(['chime', 'bell', 'birds'] as const)('makes an audible %s with quiet loop ends', (voice) => {
    const samples = phrase(voice, 22050);
    expect(samples.every((s) => Number.isFinite(s) && Math.abs(s) < 1)).toBe(true);
    expect(samples.some((s) => Math.abs(s) > 0.1)).toBe(true);
    expect(samples[0]).toBe(0);
    expect(samples.at(-1)).toBe(0);
  });
});
