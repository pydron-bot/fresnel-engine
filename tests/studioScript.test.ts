import { readFileSync } from 'node:fs';
import { Object3D } from 'three';
import { SceneRuntime } from '../src/experimental/runtime';
import { onDeck, playBehaviors, tick } from '../examples/studio/behavior/runtime';
import { liftRide, liftSource } from '../examples/studio/behavior/lift';
import { prepareGame } from '../examples/studio/publish/game';
import { studioTypes } from '../examples/studio/project/components';
import type { Item } from '../examples/studio/shell/document';
import { EntityEditor } from 'fresnel-engine/experimental';
import { expect, it, vi } from 'vitest';
import {
  MemoryProjectBackend,
  readProjectArchive,
  readProjectFolder,
  writeProjectArchive,
  writeProjectFolder,
} from 'fresnel-engine/experimental';
import { fakeFolder, unzip } from './helpers/projects';
import { addFile } from '../examples/studio/project/files';
import { workspaceStore } from '../examples/studio/project/kinds';
import { gateSource } from '../examples/studio/behavior/document';
import { compile } from '../examples/studio/behavior/compiler';

const project = () => workspaceStore(new MemoryProjectBackend()).create('Lift');
it('round-trips one raw TypeScript file through a ZIP and a folder and sees an external edit', async () => {
  const p = await project();
  const source = '// Étage\r\n' + gateSource;
  await addFile(p, new File([source], 'Lift.ts'));
  const [id] = Object.keys(p.manifest.documents);
  const path = p.manifest.documents[id].path;
  expect(path).toBe('Scripts/Lift.ts');
  const { blob } = await writeProjectArchive(p.contents());
  expect(unzip(Buffer.from(await blob.arrayBuffer()))[path]).toBe(source);
  const copy = await readProjectArchive(blob);
  expect(await copy.text(id)).toEqual(await p.text(id));
  const folder = fakeFolder('Game');
  await writeProjectFolder(folder.handle, copy);
  expect(folder.at('')()[path]).toBe(source);
  folder.write(path, gateSource);
  const changed = await readProjectFolder(folder.handle);
  expect(JSON.parse(await changed.text(id)).source).toBe(gateSource);
  expect(changed.manifest.documents[id].hash).not.toBe(copy.manifest.documents[id].hash);
});

it('preserves old JSON documents and does not treat their names as scripts', async () => {
  const p = await project();
  await addFile(p, new File([gateSource], 'Gate.ts'));
  const projectFiles = p.contents();
  const [id] = Object.keys(p.manifest.documents);
  const path = 'Behaviors/Key gate.behavior.json';
  projectFiles.manifest.documents[id].path = path;
  const { blob } = await writeProjectArchive(projectFiles);
  expect(unzip(Buffer.from(await blob.arrayBuffer()))[path]).toBe(await p.text(id));
  expect(await (await readProjectArchive(blob)).text(id)).toBe(await p.text(id));
});

it('stores untrusted drafts without executing them and refuses malformed UTF-8', async () => {
  const p = await project();
  await expect(addFile(p, new File([new Uint8Array([0xff])], 'Bad.ts'))).rejects.toThrow(/UTF-8/);
  expect(Object.keys(p.manifest.documents)).toHaveLength(0);
  const source = 'throw new Error("Do not run this");';
  await addFile(p, new File([source], 'Draft.ts'));
  const [id] = Object.keys(p.manifest.documents);
  expect(JSON.parse(await p.text(id)).source).toBe(source);
  expect(() => compile(source)).toThrow(/Line/);
});

it('tests the rotated deck and foot height, including a falling player and a jumper', () => {
  const deck = new Object3D();
  deck.position.set(1, 3, -2);
  deck.rotation.y = (3 * Math.PI) / 4;
  const on = (x: number, z: number, y = 3.2, vy = 0) => onDeck({ x: x + 1, y, z: z - 2, vy }, deck, [4, 0.2, 1]);
  expect(on(1, 1)).toBe(true);
  expect(on(1, -1)).toBe(false);
  expect(on(0, 0, 0)).toBe(false);
  expect(on(0, 0, 3.22)).toBe(false);
  expect(on(0, 0, 3.16, -4)).toBe(true);
  expect(on(0, 0, 3.2, 2)).toBe(false);
});

it('exports a lift with adjustable speed and height and preserves the script through undo', async () => {
  const p = await project();
  const editor = new EntityEditor(p, studioTypes);
  let ride!: Awaited<ReturnType<typeof liftRide>>;
  await editor.edit('Lift', async (edit) => {
    ride = await liftRide(edit);
  });
  const getDeck = async () => {
    const result = await prepareGame(p.contents());
    expect(result.json).not.toContain('export function update');
    const nodes: Item[] = JSON.parse(result.json).layout.nodes;
    return nodes.find((n) => n.id === ride.deck)!;
  };
  await editor.edit('Adjust lift', (edit) => {
    const scene = edit.open(ride.scene);
    scene.addEntry(ride.deck, 'behavior.numbers', 'speed', 2);
    scene.addEntry(ride.deck, 'behavior.numbers', 'height', 4);
  });
  const item = await getDeck();
  expect(item.platform).toEqual([3.8, 0.18, 4]);
  const binding = item.behavior!;
  expect(binding.values).toEqual({ speed: 2, height: 4 });
  const frame = { standing: true, dt: 1 / 60, time: 0, state: 0, keys: new Set<string>(), distance: 0 };
  for (let i = 0; i < 60; i++) frame.state = tick(binding, frame).state;
  expect(frame.state).toBeCloseTo(2);
  for (let i = 0; i < 65; i++) frame.state = tick(binding, frame).state;
  expect(frame.state).toEqual(4);
  frame.standing = false;
  expect(tick(binding, frame).lift).toBeLessThan(4);
  expect(() => tick({ ...binding, values: { speed: 0 } }, frame)).toThrow(/Line 4.*speed/);
  await p.undo();
  expect((await getDeck()).behavior!.values).toEqual({});
  expect((await p.read<{ source: string }>(ride.script)).source).toBe(liftSource);
});

it('carries the simulated player, releases them over the edge and returns to ground', async () => {
  const p = await project();
  const editor = new EntityEditor(p, studioTypes);
  await editor.edit('Lift', async (edit) => {
    await liftRide(edit);
  });
  const { layout } = JSON.parse((await prepareGame(p.contents())).json);
  const sim = new SceneRuntime(layout);
  const deck = new Object3D();
  const item: Item = layout.nodes.find((n: Item) => n.behavior);
  deck.position.fromArray(item.position);
  const initial = deck.position.y;
  const log = vi.fn();
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    getElementById: () => null,
    body: { append() {} },
  });
  try {
    const runtime = playBehaviors([item], () => deck, sim.collision, log)!;
    const walk = (steps: number) => {
      for (let i = 0; i < steps; i++) {
        sim.step();
        runtime.step(sim.player, sim.player);
      }
    };
    walk(60);
    expect(deck.position.y).toBe(initial);
    sim.keys.add('KeyW');
    walk(75);
    sim.keys.clear();
    walk(125);
    expect(deck.position.y).toBeCloseTo(initial + 3);
    expect(sim.player.y).toBeCloseTo(deck.position.y + 0.18);
    sim.keys.add('KeyD');
    walk(60);
    sim.keys.clear();
    walk(145);
    expect(sim.player.y).toBeCloseTo(-0.5);
    expect(deck.position.y).toBeCloseTo(initial);
    expect(log).not.toHaveBeenCalled();
    runtime.dispose();
  } finally {
    sim.dispose();
    vi.unstubAllGlobals();
  }
});

it('checks the lift and gate examples in the guide with the same compiler as Play', () => {
  const guide = readFileSync('docs/roadmap/studio-behaviors.md', 'utf8');
  const examples = Array.from(guide.matchAll(/```ts\n([\s\S]*?)```/g), (match) => match[1]);
  expect(examples.length).toBeGreaterThanOrEqual(2);
  for (const source of examples) expect(compile(source).code.length).toBeGreaterThan(0);
});
