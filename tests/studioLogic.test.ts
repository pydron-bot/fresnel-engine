import { it, expect } from 'vitest';
import { bellGate, createGate } from '../examples/studio/logic/sample';
import { runGraph, checkGraph, type LogicFile, type GraphActions } from '../examples/studio/logic/graph';
import { MemoryProjectBackend, EntityEditor, projectRef } from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { studioTypes } from '../examples/studio/project/components';
import { prepareGame } from '../examples/studio/publish/game';
function demo(graph = bellGate()) {
  const events: string[] = [];
  const a: GraphActions = {
    move: (h, d) => events.push('move ' + h + ' ' + d),
    sound: (c) => events.push(c),
    travel: (t) => events.push(t.kind),
    pulse: (p) => events.push(p.wire.from + ' ' + p.wire.port),
  };
  const run = runGraph(graph);
  return { events, step: (t: number, d = 5) => run(t, d, a) };
}
it('starts once, follows both branches on fixed simulation time and delivers the cue after the lift', () => {
  const { events, step } = demo();
  for (let i = 0; i <= 240; i++) step(i / 60);
  expect(events).toEqual([
    'start next',
    'delay next',
    'count next',
    'check no',
    'delay next',
    'count next',
    'check no',
    'delay next',
    'count next',
    'check next',
    'move 3 0',
    'open next',
    'bell',
  ]);
});
it('counts a contact once until leaving, with independent timers and counters per instance', () => {
  const a = demo(),
    b = demo();
  expect(a.step(0, 1)).toBe(1);
  expect(a.step(0.1, 1)).toBe(1);
  expect(b.step(0.2, 5)).toBe(0);
  a.step(0.3);
  expect(a.step(0.4, 1)).toBe(2);
  expect(a.step(1, 1)).toBe(3);
  expect(b.step(1, 1)).toBe(1);
});
it.each([
  (f: LogicFile) => f.blocks.push(f.blocks[0]),
  (f: LogicFile) => f.wires.push(f.wires[0]),
  (f: LogicFile) => (f.wires[1].to = 'absent'),
  (f: LogicFile) => (f.wires[3].to = 'count'),
  (f: LogicFile) => Object.assign(f.blocks[1], { seconds: NaN }),
  (f: LogicFile) => Object.assign(f.blocks[1], { kind: 'level', target: 'https://example.com' }),
  (f: LogicFile) => Object.assign(f.blocks[1], { kind: 'unknown' }),
  (f: LogicFile) => (f.wires[0].port = 'no'),
])('rejects a damaged graph before play %#', (mutate) => {
  const g = bellGate();
  mutate(g);
  expect(() => checkGraph(g)).toThrow();
});
async function build() {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Logic');
  const editor = new EntityEditor(p, studioTypes);
  let info!: Awaited<ReturnType<typeof createGate>>;
  await editor.edit('New gate', async (edit) => {
    info = await createGate(edit);
  });
  return { p, editor, ...info };
}
it('round trips through a component and the same binding in a published game', async () => {
  const { p, graph, gate } = await build();
  expect(await p.read(graph)).toEqual(bellGate());
  const game = await prepareGame(p.contents());
  expect(game.hasBehaviors).toBe(true);
  const data = JSON.parse(game.json).layout.nodes.find((n: { id: string }) => n.id === gate);
  expect(data.behavior.program.graph).toEqual(bellGate());
  expect(data.barrier).toEqual([3.8, 2.4, 0.18]);
  expect(data.behavior.source).toBeUndefined();
});
import { journey } from '../examples/studio/logic/session';
it('ships linked levels once, including a return trip, and only clears keys on change level', async () => {
  const { p, editor, graph, scene } = await build();
  let dest = '';
  const to = (id: string): LogicFile => ({
    format: 'fresnel-logic-v1',
    blocks: [
      { id: 'enter', x: 0, y: 0, kind: 'start' },
      { id: 'other', x: 200, y: 0, kind: 'scene', target: projectRef('entities', id) },
    ],
    wires: [{ from: 'enter', to: 'other', port: 'next' }],
  });
  await editor.edit('Create a second level', async (edit) => {
    const d = edit.draft;
    const back = await d.add('logic', 'Back', to(scene));
    const beach = await edit.create('Beach', 'Scenes');
    beach.add('Beacon', {
      components: { transform: {}, block: {}, behavior: { graph: projectRef('logic', back) } },
    });
    dest = beach.id;
    await d.write(graph, to(dest));
  });
  const game = JSON.parse((await prepareGame(p.contents())).json);
  expect(Object.keys(game.stages)).toEqual([projectRef('entities', dest)]);
  const trip = journey(game, game.layout);
  trip.keys.add('brass');
  expect(trip.next({ kind: 'scene', target: projectRef('entities', dest) }).name).toBe('Beach');
  expect(trip.keys.has('brass')).toBe(true);
  expect(trip.next({ kind: 'level', target: game.first }).layout).toBe(game.layout);
  expect(trip.keys.size).toBe(0);
  trip.close();
});
import { graphHistory } from '../examples/studio/logic/history';
it('undo restores all cut wires together and an invalid edit preserves redo', () => {
  const h = graphHistory(bellGate());
  h.remove('delay');
  expect(h.file.wires).toHaveLength(4);
  h.undo();
  expect(h.file).toEqual(bellGate());
  expect(() => h.wire({ from: 'check', to: 'count', port: 'no' })).toThrow(/timer/);
  expect(h.canRedo).toBe(true);
  h.redo();
  expect(h.file.blocks).toHaveLength(6);
  h.undo();
  h.move('open', 30, 40);
  expect(h.canRedo).toBe(false);
  h.undo();
  expect(h.file).toEqual(bellGate());
});
