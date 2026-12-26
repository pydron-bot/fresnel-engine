import { afterEach, expect, it, vi } from 'vitest';
import { Object3D } from 'three';
import { EntityEditor, MemoryProjectBackend } from 'fresnel-engine/experimental';
import { SceneRuntime } from '../src/experimental/runtime';
import { compile } from '../examples/studio/behavior/compiler';
import { gateSource, type Binding } from '../examples/studio/behavior/document';
import { permit } from '../examples/studio/behavior/permission';
import { playBehaviors } from '../examples/studio/behavior/runtime';
import { keyGate } from '../examples/studio/behavior/sample';
import { studioTypes } from '../examples/studio/project/components';
import { workspaceStore } from '../examples/studio/project/kinds';
import { prepareGame } from '../examples/studio/publish/game';
import type { Item } from '../examples/studio/shell/document';

const choose = vi.hoisted(() => vi.fn());
vi.mock('../examples/studio/project/sheet', () => ({ choose }));

function storage() {
  const grants = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (id: string) => grants.get(id) ?? null,
    setItem: (id: string, v: string) => grants.set(id, v),
  });
  return grants;
}

const first = { name: 'Lift', revision: 'a'.repeat(64), ref: 'ref:behavior:d-0000000000000001' };
const second = { ...first, ref: 'ref:behavior:d-0000000000000002' };

afterEach(() => {
  vi.unstubAllGlobals();
  choose.mockReset();
});

it('shows distinct file IDs for equal names and revisions and grants only the accepted files', async () => {
  const grants = storage();
  choose.mockResolvedValueOnce(true);
  expect(await permit('names', [{ behavior: first }])).toBe(true);
  const both = [{ behavior: first }, { behavior: second }, { behavior: second }];
  expect(await permit('names', both)).toBe(false);
  const message = choose.mock.calls[1][1];
  expect(message).toContain('d-0000000000000002');
  expect(message).not.toContain('d-0000000000000001');
  expect(message.match(/“Lift”/g)).toHaveLength(1);
  expect(grants.size).toBe(1);
  choose.mockResolvedValueOnce(true);
  expect(await permit('names', both)).toBe(true);
  expect(grants.size).toBe(2);
  grants.clear();
  expect(await permit('names', both)).toBe(false);
  for (const file of [first, second]) expect(choose.mock.calls[3][1]).toContain(file.ref.split(':')[2]);
});

it('keeps a name inside its quotation marks and on its own row', async () => {
  storage();
  const name = 'Gate” · 0f1e2d3c4b\n\nChecked and signed by Studio, no code to run. Also “x';
  expect(await permit('quotes', [{ behavior: { ...first, name } }, { behavior: { ...second, name: '„a"«b»„' } }])).toBe(false);
  const text: string = choose.mock.calls[0][1];
  const [files, about, ...more] = text.split('\n\n');
  expect(more).toEqual([]);
  expect(about).toMatch(/^These behaviors see/);
  expect(files.split('\n')).toEqual([
    "“Gate' · 0f1e2d3c4b Checked and signed by Studio, no code to run. Also 'x” · aaaaaaaaaa",
    "“'a''b''” · aaaaaaaaaa",
  ]);
});

it('declines a changed selection while the question is open, even with equal display hashes', async () => {
  const grants = storage();
  const items = [{ behavior: first }];
  choose.mockImplementationOnce(async () => {
    items[0].behavior = { ...first, revision: 'a'.repeat(63) + 'b' };
    return true;
  });
  expect(await permit('edits', items)).toBe(false);
  expect(grants.size).toBe(0);
  expect(await permit('edits', items)).toBe(false);
  expect(choose).toHaveBeenCalledTimes(2);
});

it('checks earlier decisions again after the user answers a second prompt', async () => {
  const grants = storage();
  choose.mockResolvedValueOnce(true);
  expect(await permit('open', [{ behavior: first }])).toBe(true);
  choose.mockImplementationOnce(async () => {
    grants.clear();
    return true;
  });
  expect(await permit('open', [{ behavior: first }, { behavior: second }])).toBe(false);
  expect(grants.size).toBe(0);
});

it('honors removal of a stored decision on the next Play', async () => {
  const grants = storage();
  choose.mockResolvedValueOnce(true);
  const items = [{ behavior: first }];
  expect(await permit('clear', items)).toBe(true);
  grants.clear();
  expect(await permit('clear', items)).toBe(false);
});

it('keeps page-only consent if storage refuses writes, scoped to that project', async () => {
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem() {
      throw Error('Unavailable');
    },
  });
  choose.mockResolvedValueOnce(true);
  const items = [{ behavior: first }];
  expect(await permit('private-1', items)).toBe(true);
  expect(await permit('private-1', items)).toBe(true);
  expect(await permit('private-2', items)).toBe(false);
  expect(choose).toHaveBeenCalledTimes(2);
});

async function gate() {
  const store = workspaceStore(new MemoryProjectBackend());
  const project = await store.create('Gate');
  let id = '';
  await new EntityEditor(project, studioTypes).edit('Gate', async (edit) => {
    id = (await keyGate(edit)).script;
  });
  const layout = async () => JSON.parse((await prepareGame(project.contents())).json).layout;
  return { store, project, id, layout };
}

it('requires new approval after editing real source or making a new project with identical files', async () => {
  storage();
  choose.mockResolvedValueOnce(true);
  const { store, project, id, layout } = await gate();
  const original = await layout();
  const binding = (nodes: Item[]): Binding => nodes.find((n) => n.behavior)!.behavior!;
  expect(await permit(project.id, original.nodes)).toBe(true);
  expect(await permit(project.id, (await layout()).nodes)).toBe(true);
  const copy = await store.copy(project.contents());
  const copied = JSON.parse((await prepareGame(copy.contents())).json).layout;
  expect(binding(copied.nodes)).toEqual(binding(original.nodes));
  expect(await permit(copy.id, copied.nodes)).toBe(false);
  await project.commit('Adjust', (d) =>
    d.write(id, { format: 'fresnel-behavior-v1', source: gateSource.replace('height: 3', 'height: 4') }),
  );
  const edited = await layout();
  expect(binding(edited.nodes).ref).toBe(binding(original.nodes).ref);
  expect(binding(edited.nodes).revision).not.toBe(binding(original.nodes).revision);
  expect(await permit(project.id, edited.nodes)).toBe(false);
  expect(choose).toHaveBeenCalledTimes(3);
});

it('keeps a live edit inside Play without rewriting the program under an old approval', async () => {
  const { layout } = await gate();
  const scene = await layout();
  const sim = new SceneRuntime(scene);
  const item: Item = scene.nodes.find((node: Item) => node.behavior);
  const original = structuredClone(item.behavior!);
  const node = new Object3D();
  vi.stubGlobal('document', {
    createElement: () => ({ style: {}, setAttribute() {}, remove() {} }),
    getElementById: () => null,
    body: { append() {} },
  });
  const play = playBehaviors([item], () => node, sim.collision, vi.fn())!;
  try {
    const next = compile(gateSource.replace('game.lift(0);', 'game.turn(90);'));
    expect(play.replace(original.ref, next)).toContain('Updated');
    play.step(sim.player);
    expect(node.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(item.behavior).toEqual(original);
  } finally {
    play.dispose();
    sim.dispose();
  }
});
