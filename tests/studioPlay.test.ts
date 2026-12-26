/** What a newcomer meets first: the starters played to their end, and a script draft that outlives its page. */
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryProjectBackend, parseProjectRef } from 'fresnel-engine/experimental';
import { SceneRuntime } from '../src/experimental/runtime';
import { drafts } from '../examples/studio/behavior/draft';
import { workspaceStore } from '../examples/studio/project/kinds';
import { applyTemplate, type Template } from '../examples/studio/publish/templates';
import { course } from '../examples/studio/shell/course';
import { DriveTest, nodes, type Layout } from '../examples/studio/shell/document';

async function starter(key: Template) {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Starter');
  await applyTemplate(p, key);
  return p.read<Layout>(parseProjectRef(p.manifest.entry)!.id);
}
const straight = { throttle: 1, steer: 0, handbrake: false };

it('ends the walk and the drive at the gold gate, going straight ahead', async () => {
  const walk = (await starter('walk')) as Extract<Layout, { nodes: unknown }>;
  const run = course(walk)!;
  expect(run.car).toBe(false);
  const sim = new SceneRuntime(walk);
  sim.keys.add('KeyW');
  let seen: string | undefined;
  for (let i = 0; i < 60 * 40 && !seen; i++) {
    sim.step();
    seen = run.step(sim.player);
  }
  sim.dispose();
  expect(seen).toBe('finish');

  const drive = await starter('drive');
  const lap = course(drive)!;
  expect(lap.car).toBe(true);
  const car = new DriveTest(nodes(drive).find((n) => n.drive)!, Math.PI);
  seen = undefined;
  for (let i = 0; i < 60 * 40 && !seen; i++) {
    car.step(straight);
    seen = lap.step(car.state);
  }
  expect(seen).toBe('finish');
});
it('brings back who leaves the ground beside the gate, and lets them try again', async () => {
  for (const key of ['walk', 'drive'] as const) {
    const run = course(await starter(key))!;
    expect(run.step({ x: 0, z: 4 })).toBeUndefined();
    expect(run.step({ x: 19, z: 4 })).toBeUndefined();
    expect(run.step({ x: 30, z: 4 })).toBe('away');
    // The way back does not count as a way through the gate.
    expect(run.step({ x: 0, z: 4 })).toBeUndefined();
    expect(run.step({ x: 0, z: -12 })).toBe('finish');
  }
});
it('does not take Reset for a way through the gate', async () => {
  const run = course(await starter('drive'))!;
  expect(run.step({ x: 8, z: -18 })).toBeUndefined();
  run.restart();
  expect(run.step({ x: 0, z: 4 })).toBeUndefined();
});
it('sets no course where nothing leads to a gate, and none ends before its own gate', async () => {
  expect(course(await starter('empty'))).toBeUndefined();
  expect(course({ version: 1, nodes: [] })).toBeUndefined();
  const far = await starter('drive');
  nodes(far).find((n) => n.name === 'Finish')!.position[2] = -60;
  expect(course(far)!.step({ x: 0, z: -55 })).toBeUndefined();
});

afterEach(() => vi.unstubAllGlobals());
it('finds a draft again after the file has changed, and knows that it has', () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => kept.set(k, v),
    removeItem: (k: string) => kept.delete(k),
  });
  drafts('p-1', 'd-1').write({ base: 'one', text: 'my evening' });
  expect(drafts('p-1', 'd-1').read()).toEqual({ base: 'one', text: 'my evening' });
  expect(drafts('p-1', 'd-2').read()).toBeUndefined();
  expect(drafts('p-2', 'd-1').read()).toBeUndefined();
  expect(kept.size).toBe(1);
  kept.set([...kept.keys()][0], '{"base":1}');
  expect(drafts('p-1', 'd-1').read()).toBeUndefined();
  drafts('p-1', 'd-1').clear();
  expect(kept.size).toBe(0);
});
it('keeps a draft for the page when the browser stores nothing', () => {
  const no = () => {
    throw Error('Unavailable');
  };
  vi.stubGlobal('sessionStorage', { getItem: no, setItem: no, removeItem: no });
  const d = drafts('p-1', 'd-1');
  d.write({ base: '', text: 'x' });
  expect(drafts('p-1', 'd-1').read()).toEqual({ base: '', text: 'x' });
  d.clear();
  expect(d.read()).toBeUndefined();
});
