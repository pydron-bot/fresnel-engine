import { it, expect } from 'vitest';
import { revisions } from './helpers/team';
import { snapshot, merge, compare, contents, inspect, type Snapshot } from '../examples/studio/team/review';
import { combine, differences, type Question } from '../examples/studio/team/fields';
import { readMission } from '../examples/studio/mission/document';
import { prepareGame } from '../examples/studio/publish/game';
import { studioTypes } from '../examples/studio/project/components';
import { EntityEditor } from '../src/experimental/components';
import { box } from '../src/experimental/scene';
import { newManifest } from '../src/experimental/projectManifest';
import { hashText } from '../src/experimental/canonicalJson';

it('merges the police variant and the mission with one explicit question, plays and undoes together', async () => {
  const { base, ours, theirs, mission, street } = await revisions();
  const sources = [base, ours, theirs].map((p) => p.contents());
  const [a, b, c] = await Promise.all(sources.map(snapshot));
  const first = await merge(a, b, c);
  expect(first.issues).toEqual([]);
  expect(first.questions).toHaveLength(1);
  const q = first.questions[0];
  expect(q.label).toContain('reward');
  expect([q.ancestor, q.before, q.after]).toEqual([250, 400, 550]);
  const reviewed = await merge(a, b, c, { [q.path]: 'theirs' });
  expect(reviewed.issues).toEqual([]);
  await ours.replace(contents(reviewed.result, sources), 'Merge');
  const fleet = await new EntityEditor(ours, studioTypes).resolve(street);
  expect(fleet.issues).toEqual([]);
  expect(fleet.entities[1].components).toMatchObject({ paint: { color: '#00cbaa' }, equipment: { bar: 'amber' } });
  const route = await readMission(ours, mission);
  expect(route.mission.reward).toBe(550);
  expect(route.mission.goals[0].label).toBe('Check the radio');
  expect(JSON.parse((await prepareGame(ours.contents())).json).mission.mission.story[0].line).toContain(
    'tower needs',
  );
  const point = await ours.restorePoint(ours.restorePoints()[0].hash);
  expect(await snapshot(point)).toEqual(b);
  await ours.undo();
  expect(await snapshot(ours.contents())).toEqual(b);
});
it('reports movement by ID, additions and reordered objects', () => {
  const a = { id: 'a', name: 'Car', position: [0, 0, 0] },
    b = { id: 'b', name: 'Door' };
  const list = differences([a, b], [b, { ...a, position: [0, 0, 2] }, { id: 'c', name: 'Sign' }], 'Street');
  expect(list.map((c) => c.message).join(' ')).toMatch(/Car.*moved 2 m.*Sign.*Order/);
});
it('merges independent axes and insertions while retaining both ordering and deletion', () => {
  const a = { id: 'a', position: [0, 0, 0] },
    b = { id: 'b' },
    c = { id: 'c' };
  const questions: Question[] = [];
  expect(
    combine(
      [a, b, c],
      [b, { id: 'x' }, { ...a, position: [1, 0, 0] }],
      [{ ...a, position: [0, 0, 2] }, { id: 'y' }, b, c],
      'world',
      '',
      {},
      questions,
    ),
  ).toEqual([b, { id: 'x' }, { ...a, position: [1, 0, 2] }, { id: 'y' }]);
  expect(questions).toEqual([]);
});
it('asks about delete/edit, handles nulls and preserves literal keys', () => {
  const q: Question[] = [];
  const list = combine({ obj: { x: 1 } }, {}, { obj: { x: null } }, 'asset', '', { '/obj': 'theirs' }, q);
  expect(list).toEqual({ obj: { x: null } });
  expect(q).toHaveLength(1);
  const extra = JSON.parse('{"__proto__":{"other":1}}');
  expect(JSON.stringify(combine({}, { a: 1 }, extra, 'asset', '', {}, []))).toContain('__proto__');
  expect(Object.hasOwn({}, 'other')).toBe(false);
});
it('never moves numbered replies silently when another author has edited a route', () => {
  const a = { goals: [{ label: 'A' }, { label: 'B' }], story: [{ line: 'Radio', choices: [{ start: 0 }] }] };
  const q: Question[] = [];
  combine(
    a,
    { ...a, goals: a.goals.slice().reverse() },
    { ...a, story: [{ line: 'Tower', choices: [{ start: 1 }] }] },
    'Patrol',
    '',
    {},
    q,
  );
  expect(q[0].label).toContain('destinations');
});
it('detects dangling project references and stale prefab overrides', async () => {
  const { base, stage, police } = await revisions();
  const s = await snapshot(base.contents());
  delete s.manifest.documents[stage];
  const f = JSON.parse(s.texts[police]);
  const e = Object.values(f.entities)[0] as { changes: Record<string, unknown> };
  e.changes['e-abcdefghijkmnpqr'] = { removed: true };
  s.texts[police] = JSON.stringify(f);
  expect(inspect(s).join(' ')).toMatch(/Repair scene/);
  expect(inspect(s).join(' ')).toMatch(/gone entity/);
});
it('compares 5,000 changed objects within one second and merges concurrent edits', async () => {
  const nodes = Array.from({ length: 5000 }, (_, i) => ({ ...box('node' + i), name: 'Tree ' + i }));
  async function revision(x: number, z: number): Promise<Snapshot> {
    const id = 'd-abcdefghijkmnpqr',
      manifest = newManifest('Valley');
    const text = JSON.stringify({ version: 1, nodes: nodes.map((n) => ({ ...n, position: [x, 0, z] })) });
    manifest.documents[id] = {
      name: 'Trees',
      path: 'Scenes/Trees.scene.json',
      hash: await hashText(text),
      kind: 'scene',
    };
    return { manifest, texts: { [id]: text } };
  }
  const [base, ours, theirs] = await Promise.all([revision(0, 0), revision(2, 0), revision(0, 1)]);
  const start = performance.now();
  const changes = compare(base, ours);
  const ms = performance.now() - start;
  expect(changes).toHaveLength(5000);
  expect(ms).toBeLessThan(1000);
  const then = performance.now();
  const result = await merge(base, ours, theirs);
  console.log('5000 trees · compare', Math.round(ms), 'ms · merge', Math.round(performance.now() - then), 'ms');
  expect(result.questions).toEqual([]);
  expect(result.issues).toEqual([]);
  expect(result.changes).toHaveLength(5000);
});

import { packLibrary, updateLibrary, catalogs } from '../examples/studio/team/library';
import { teamStore } from './helpers/team';
it('shares prefab dependencies, components, a HUD and a score, previews updates and rolls them back', async () => {
  const { base, theirs, police, car, mission } = await revisions();
  const consumer = await teamStore().create('New project');
  const roots = [
    police,
    ...Object.keys(base.manifest.documents).filter((id) =>
      ['music', 'hud'].includes(base.manifest.documents[id].kind),
    ),
  ];
  const pack = await packLibrary(await snapshot(base.contents()), roots, '1.0.0');
  expect(pack.manifest.documents[car]).toBeTruthy();
  expect(pack.manifest.documents[mission]).toBeUndefined();
  const result = updateLibrary(await snapshot(consumer.contents()), pack);
  expect(result.issues).toEqual([]);
  await consumer.replace(contents(result.result, [base.contents()]), 'Install');
  const one = await snapshot(consumer.contents());
  const update = await packLibrary(await snapshot(theirs.contents()), roots, '2.0.0');
  const review = updateLibrary(one, update);
  expect(review.questions).toHaveLength(0);
  expect(review.changes.some((c) => c.after === 'amber')).toBe(true);
  expect(await snapshot(consumer.contents())).toEqual(one);
  await consumer.replace(contents(review.result, [consumer.contents(), theirs.contents()]), 'Update');
  expect(catalogs(await snapshot(consumer.contents()))[0].version).toBe('2.0.0');
  await consumer.undo();
  expect(await snapshot(consumer.contents())).toEqual(one);
  expect(() =>
    updateLibrary(one, {
      ...update,
      texts: { ...update.texts, [police]: '{}' },
      manifest: {
        ...update.manifest,
        documents: {
          ...update.manifest.documents,
          [police]: { ...update.manifest.documents[police], hash: '0'.repeat(64) },
        },
      },
    }),
  ).toThrow(/changed/);
});
it('asks before overwriting locally edited library content', async () => {
  const { base, ours, theirs, police } = await revisions();
  const consumer = await teamStore().create('Local');
  const pack = await packLibrary(await snapshot(base.contents()), [police], '1.0.0');
  const installed = updateLibrary(await snapshot(consumer.contents()), pack);
  await consumer.replace(contents(installed.result, []), 'Install');
  await consumer.commit('Adjust', async (d) => d.write(police, await ours.read(police)));
  const local = await snapshot(consumer.contents());
  const upgrade = await packLibrary(await snapshot(theirs.contents()), [police], '1.1.0');
  const review = updateLibrary(local, upgrade);
  expect(review.questions).toHaveLength(1);
  expect(review.result.texts[police]).toBe(local.texts[police]);
  expect(updateLibrary(local, upgrade, { [review.questions[0].path]: 'theirs' }).result.texts[police]).toBe(
    upgrade.texts[police],
  );
});

import { windmill } from './helpers/projects';
it('chooses bytes, their length and the derived filename together in one model decision', async () => {
  const p = await teamStore().create('Models');
  let id = '';
  await p.commit('Add', async (d) => {
    id = await d.addAsset('model', 'Building', windmill(), 'glb');
  });
  const a = await snapshot(p.contents());
  await p.commit('Change', (d) => d.replaceAsset(id, windmill('Brick'), 'glb'));
  const b = await snapshot(p.contents());
  await p.commit('Change', (d) => d.replaceAsset(id, windmill('Glass'), 'glb'));
  const c = await snapshot(p.contents());
  const review = await merge(a, b, c, { ['/assets/' + id + '/hash']: 'theirs' });
  expect(review.questions).toHaveLength(1);
  expect(review.changes).toHaveLength(1);
  expect(review.changes[0].message).toContain('Building was replaced');
  expect(review.result.manifest.assets[id]).toEqual(c.manifest.assets[id]);
});
