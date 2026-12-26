import { it, expect } from 'vitest';
import { compile } from '../examples/studio/behavior/compiler';
import { tick } from '../examples/studio/behavior/runtime';
import { gateSource, compatible } from '../examples/studio/behavior/document';

const body = (code: string) => gateSource.slice(0, gateSource.indexOf('  if (')) + code + '\n}';
function run(source: string, keys: string[] = []) {
  return tick(
    { name: 'Gate', revision: '1', ref: 'gate', values: {}, program: compile(source) },
    { distance: 1, dt: 1 / 60, time: 1, state: 0, keys: new Set(keys) },
  );
}
it('checks game declarations with TypeScript and lowers a key gate', () => {
  expect(run(gateSource).lift).toBe(0);
  expect(run(gateSource, ['brass']).lift).toBe(3);
  expect(() => compile(body('game.lift("no");'))).toThrow(/Line 9.*number/);
  expect(() => compile(body('fetch("other");'))).toThrow(/Line 9/);
  expect(() => compile(body('game.turn(fields.typo);'))).toThrow(/Line 9/);
});
it('bounds loops and reports a throw by line', () => {
  expect(() => run(body('while(true) {}'))).toThrow(/Line 9.*loop/);
  expect(() => run(body('throw new Error("Out of keys");'))).toThrow(/Line 9.*Out of keys/);
  expect(run(body('let n = 2; while(n > 0) { n = n - 1; game.state = game.state + 2; }')).state).toBe(4);
});
it('keeps the instance when the public fields still fit', () => {
  const original = compile(gateSource);
  expect(compatible(original, compile(gateSource.replace('height: 3', 'height: 5')))).toBe(true);
  expect(compatible(original, compile(gateSource.replace('height: 3', 'another: true, height: 3')))).toBe(false);
});

import { MemoryProjectBackend, EntityEditor } from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { studioTypes } from '../examples/studio/project/components';
import { keyGate } from '../examples/studio/behavior/sample';
import { prepareGame } from '../examples/studio/publish/game';
async function makeGate() {
  const p = await workspaceStore(new MemoryProjectBackend()).create('Walk');
  const editor = new EntityEditor(p, studioTypes);
  let data!: Awaited<ReturnType<typeof keyGate>>;
  await editor.edit('Gate', async (edit) => {
    data = await keyGate(edit);
  });
  return { p, editor, ...data };
}
it('builds a gate through a prefab and variant and includes source only on request', async () => {
  const { p, editor, gate, instance, scene } = await makeGate();
  const compiled = await prepareGame(p.contents());
  const items = JSON.parse(compiled.json).layout.nodes;
  expect(items.find((n: { id: string }) => n.id === instance).behavior.values.radius).toBe(3.5);
  expect(compiled.json).not.toContain('export function update');
  expect((await prepareGame(p.contents(), undefined, true)).json).toContain('export function update');
  await editor.edit('Variant', async (e) => {
    const variant = await e.create('Wide');
    const id = variant.place(gate);
    variant.set(id, 'behavior.numbers.radius', 4.5);
    e.open(scene).place(variant.id);
  });
  const roots = (await editor.resolve(scene)).entities.filter((e) => e.components.behavior);
  expect(roots.map((e) => e.components.behavior.numbers)).toContainEqual({ radius: 4.5 });
});
it('rejects broken source with object, file and line before publishing', async () => {
  const { p, script } = await makeGate();
  await p.commit('Bad edit', (d) =>
    d.write(script, { format: 'fresnel-behavior-v1', source: body('game.lift("bad");') }),
  );
  await expect(prepareGame(p.contents())).rejects.toThrow(/Key gate.*Gate.*Line 9/);
});

import { combine, differences, type Question } from '../examples/studio/team/fields';
it('merges independent source edits with an insertion and asks about overlapping lines', () => {
  const file = (source: string) => ({ format: 'fresnel-behavior-v1', source });
  const base = file('first\nmiddle\nlast'),
    left = file('first\nleft\nlast'),
    right = file('start\nfirst\nmiddle\nend');
  const q: Question[] = [];
  expect(combine(base, left, right, 'Gate', '/gate', {}, q)).toEqual(file('start\nfirst\nleft\nend'));
  expect(q).toHaveLength(0);
  expect(differences(base, left, 'Gate')[0]).toMatchObject({ path: '/source/2', before: 'middle', after: 'left' });
  const other = file('first\nright\nlast');
  expect(combine(base, left, other, 'Gate', '/gate', { '/gate/source/2': 'theirs' }, q)).toEqual(other);
  expect(q.map((x) => x.path)).toEqual(['/gate/source/2']);
});
