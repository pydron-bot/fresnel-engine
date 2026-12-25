/** Attempts to lose somebody's work in a merge or with a library. */
import { expect, it } from 'vitest';
import { teamStore, revisions } from './helpers/team';
import { windmill } from './helpers/projects';
import { merge, snapshot, contents, inspect, type Snapshot } from '../examples/studio/team/review';
import { combine, type Question } from '../examples/studio/team/fields';
import { catalogs, packLibrary, updateLibrary } from '../examples/studio/team/library';
import { workspaceStore } from '../examples/studio/project/kinds';
import { studioTypes } from '../examples/studio/project/components';
import {
  box,
  flatPatch,
  tileSize,
  EntityEditor,
  joinedHistory,
  MemoryProjectBackend,
  projectRef,
  readProjectArchive,
  writeProjectArchive,
  type GameProject,
  type SceneDocument,
} from 'fresnel-engine/experimental';

const scene = (...names: string[]): SceneDocument => ({ version: 1, nodes: names.map((name) => ({ ...box(name.toLowerCase()), name })) });
const copy = (p: GameProject) => teamStore().add(p.contents());
const full = async (p: GameProject) => snapshot({ ...p.contents(), earlier: await p.earlier() });
async function town() {
  const base = await teamStore().create('Town');
  const ids = { yard: '', dock: '', mill: '' };
  await base.commit('Build', async (d) => {
    ids.mill = await d.addAsset('model', 'Mill', windmill(), 'glb');
    ids.yard = await d.add('scene', 'Yard', scene('Shed', 'Fence', 'Gate'));
    ids.dock = await d.add('scene', 'Dock', { version: 1, nodes: [{ ...box('crane'), model: projectRef('model', ids.mill) }] });
    d.set({ entry: projectRef('scene', ids.yard) });
  });
  return { base, ours: await copy(base), theirs: await copy(base), ...ids };
}
const all = (...p: GameProject[]) => Promise.all(p.map(full));
/** A clean result can be written, read again strictly, applied and taken back. */
async function lands(review: Awaited<ReturnType<typeof merge>>, ours: GameProject, sources: GameProject[]) {
  expect(review.issues).toEqual([]);
  const before = await snapshot(ours.contents());
  const from = contents(review.result, sources.map((p) => p.contents()));
  const earlier = await joinedHistory(review.result.manifest, sources.map((p) => p.contents()));
  const { blob } = await writeProjectArchive({ ...from, earlier });
  const read = await readProjectArchive(blob, { kinds: ours.store.kinds });
  expect((await snapshot(read)).texts).toEqual({ ...review.result.texts });
  await ours.replace(from, 'Merge projects');
  expect((await snapshot(ours.contents())).texts).toEqual({ ...review.result.texts });
  await ours.undo();
  expect(await snapshot(ours.contents())).toEqual(before);
  return read;
}

it('refuses a starting point from another project, and says when it is too new or the wrong file', async () => {
  const { base, ours, theirs, yard, dock } = await town();
  const other = (await town()).base;
  const [b, o, t, x] = await all(base, ours, theirs, other);
  await expect(merge(x, o, t)).rejects.toThrow(/starting point has no file in common with this project/);
  await expect(merge(b, o, x)).rejects.toThrow(/no file in common/);
  // Somebody picks the other editor's later export as the common version. It has a new scene that ours never had.
  await theirs.commit('More', async (d) => {
    await d.add('scene', 'Lighthouse', scene('Lamp'));
    await d.write(yard, scene('Shed', 'Fence', 'Gate', 'Well'));
  });
  const later = await full(theirs);
  await theirs.commit('Dock', (d) => d.write(dock, scene('Crane', 'Rope')));
  await ours.commit('Dock', (d) => d.rename(dock, 'Harbour'));
  const review = await merge(later, await full(ours), await full(theirs));
  expect(review.notes.join()).toMatch(/starting point is newer than this project: Yard/);
  expect(review.left.map((c) => c.message).join()).toMatch(/Lighthouse.*Well/);
  // The incoming file itself as the starting point would bring nothing, without a word.
  const same = await merge(later, await full(ours), later);
  expect(same.changes).toEqual([]);
  expect(same.notes.join()).toMatch(/brings nothing/);
  // With the right one nothing is left out and there is nothing to say.
  const right = await merge(b, await full(ours), await full(theirs));
  expect([right.notes, right.left, right.questions]).toEqual([[], [], []]);
  expect(Object.values(right.result.manifest.documents).map((d) => d.name).sort()).toEqual(['Harbour', 'Lighthouse', 'Yard']);
});

it('asks about a prefab that one deleted while the other changed it or put it to use', async () => {
  const { base, theirs, police } = await revisions();
  const o = await copy(base);
  await o.commit('Tidy', (d) => d.remove(police));
  const [b, l, r] = await all(base, o, theirs);
  const first = await merge(b, l, r);
  const q = first.questions.find((x) => x.path === '/documents/' + police)!;
  expect(q.message).toMatch(/Police variant was deleted in this project and changed in the incoming one/);
  const kept = await merge(b, l, r, { [q.path]: 'theirs' });
  expect(kept.issues).toEqual([]);
  expect(kept.result.texts[police]).toBe(r.texts[police]);
  // Both had it in the street, so the one who deleted it had already broken that. It is said, and does not stand in the way.
  const gone = await merge(b, l, r, { [q.path]: 'ours' });
  expect(gone.issues).toEqual([]);
  expect(gone.notes.join()).toMatch(/Already broken before this: Street/);
});

it('keeps a file that one deleted and the other started to use, or says what would break', async () => {
  for (const swapped of [false, true]) {
    const { base, ours, theirs, dock, mill } = await town();
    const [tidy, uses] = swapped ? [theirs, ours] : [ours, theirs];
    await tidy.commit('Tidy', (d) => {
      d.remove(dock);
      d.remove(mill);
    });
    let added = '';
    await uses.commit('Farm', async (d) => {
      added = await d.add('scene', 'Farm', { version: 1, nodes: [{ ...box('m'), model: projectRef('model', mill) }] });
    });
    const inputs = await all(base, ours, theirs);
    const first = await merge(...(inputs as [Snapshot, Snapshot, Snapshot]));
    expect(first.questions.map((q) => q.message)).toEqual([
      'Farm uses Mill, which ' + (swapped ? 'the incoming project' : 'this project') + ' deleted. Keep it or leave it out?',
    ]);
    const path = first.questions[0].path;
    const [b, l, r] = inputs;
    const kept = await merge(b, l, r, { [path]: swapped ? 'ours' : 'theirs' });
    expect(kept.result.manifest.assets[mill].name).toBe('Mill');
    expect(kept.result.manifest.documents[dock]).toBeUndefined();
    const read = await lands(kept, ours, [base, ours, theirs]);
    expect((await read.asset(mill)).byteLength).toBe(kept.result.manifest.assets[mill].bytes);
    const without = await merge(b, l, r, { [path]: swapped ? 'theirs' : 'ours' });
    expect(without.issues.join()).toMatch(/Farm · Repair nodes\[0\]\.model \(Mill\)/);
    expect(without.result.manifest.documents[added]).toBeTruthy();
  }
});

it('says which file is still needed when an answer left it out', async () => {
  const { base, ours, theirs, dock } = await town();
  await ours.commit('Tidy', (d) => d.remove(dock));
  await theirs.commit('Start', async (d) => {
    await d.write(dock, scene('Crane', 'Rope'));
    d.set({ entry: projectRef('scene', dock) });
  });
  const three = await all(base, ours, theirs),
    path = '/documents/' + dock;
  expect((await merge(three[0], three[1], three[2])).questions.map((q) => q.path)).toEqual([path]);
  expect((await merge(three[0], three[1], three[2], { [path]: 'ours' })).issues).toEqual(['Project · Choose an existing start. One of your answers left out Dock.']);
  await lands(await merge(three[0], three[1], three[2], { [path]: 'theirs' }), ours, [ours, theirs]);
});

it('takes a rename as one decision and keeps two new files of the same name apart', async () => {
  const { base, ours, theirs, yard } = await town();
  for (const [p, name, prop] of [[ours, 'Farm', 'Barn'], [theirs, 'Works', 'Crane']] as const)
    await p.commit('Name', async (d) => {
      d.rename(yard, name);
      await d.add('scene', 'Station', scene(prop));
    });
  const [b, l, r] = await all(base, ours, theirs);
  const first = await merge(b, l, r);
  expect(first.questions.map((q) => q.label)).toEqual(['Farm · name']);
  const review = await merge(b, l, r, { [first.questions[0].path]: 'theirs' });
  expect(review.result.manifest.documents[yard]).toMatchObject({ name: 'Works', path: 'Scenes/Works.scene.json' });
  const stations = Object.values(review.result.manifest.documents).filter((d) => d.name === 'Station');
  expect(stations.map((d) => d.path).sort()).toEqual(['Scenes/Station 2.scene.json', 'Scenes/Station.scene.json']);
  await lands(review, ours, [base, ours, theirs]);
});

it('never gives one unnamed row the other’s changes after a reorder', () => {
  const rows = [{ t: 0, x: 1, y: 0 }, { t: 1, x: 2, y: 0 }, { t: 2, x: 3, y: 0 }];
  const edited = rows.map((r, i) => (i ? r : { ...r, y: 9 }));
  const ask = (ours: unknown, theirs: unknown, base: unknown = rows) => {
    const q: Question[] = [];
    const out = combine({ keys: base }, { keys: ours }, { keys: theirs }, 'Shot', '', {}, q) as { keys: unknown[] };
    return { q: q.length, keys: out.keys };
  };
  const turned = [rows[1], rows[0], rows[2]];
  expect(ask(turned, edited)).toEqual({ q: 1, keys: turned });
  // One taken out and one added keeps the length, and every later row has moved up.
  const shifted = [rows[0], rows[2], { t: 3, x: 4, y: 0 }];
  expect(ask(shifted, [rows[0], rows[1], { ...rows[2], y: 5 }])).toEqual({ q: 1, keys: shifted });
  expect(ask(['b', 'a', 'c'], ['a', 'b', 'd'], ['a', 'b', 'c'])).toMatchObject({ q: 1 });
  // Independent rows still go together without a question, and so do the parts of a vector.
  expect(ask(edited, [rows[0], rows[1], { ...rows[2], x: 7 }])).toEqual({ q: 0, keys: [edited[0], rows[1], { t: 2, x: 7, y: 0 }] });
  expect(ask([1, 0, 1], [0, 0, 5], [0, 0, 1])).toEqual({ q: 0, keys: [1, 0, 5] });
});

it('merges a world tile by tile, and does not double an object that moved to another tile', async () => {
  const base = await teamStore().create('Island');
  const tile = (x: number, ...names: string[]) => ({ x, z: 0, terrain: flatPatch(), nodes: scene(...names).nodes.map((n) => ({ ...n, position: [x * tileSize, 0, 0] })) });
  let world = '';
  const data = (...tiles: ReturnType<typeof tile>[]) => ({ version: 1, name: 'Island', spawn: [0, 0], tiles });
  await base.commit('World', async (d) => {
    world = await d.add('world', 'Island', data(tile(0, 'Hut', 'Tree'), tile(1, 'Pier')));
  });
  const [ours, theirs] = [await copy(base), await copy(base)];
  await ours.commit('West', (d) => d.write(world, data(tile(-1, 'Cave'), tile(0, 'Hut', 'Tree', 'Well'), tile(1, 'Pier'))));
  await theirs.commit('East', (d) => d.write(world, data(tile(0, 'Hut', 'Tree'), tile(1, 'Pier', 'Boat'), tile(2, 'Reef'))));
  const review = await merge(...((await all(base, ours, theirs)) as [Snapshot, Snapshot, Snapshot]));
  expect(review.questions).toEqual([]);
  const tiles = (JSON.parse(review.result.texts[world]) as ReturnType<typeof data>).tiles;
  expect(Object.fromEntries(tiles.map((t) => [t.x, t.nodes.map((n) => n.name)]))).toEqual({ '-1': ['Cave'], 0: ['Hut', 'Tree', 'Well'], 1: ['Pier', 'Boat'], 2: ['Reef'] });
  await lands(review, ours, [base, ours, theirs]);

  // Two hills that overlap: one question, and the slopes only one of them reaches are both there.
  const dig = async (from: number, to: number, height: number) => {
    const p = await copy(base);
    const d = data(tile(0, 'Hut', 'Tree'), tile(1, 'Pier'));
    for (let i = from; i < to; i++) d.tiles[0].terrain.heights[i] = height;
    await p.commit('Dig', (draft) => draft.write(world, d));
    return p;
  };
  const hills = (await all(base, await dig(300, 400, 2), await dig(350, 450, 3))) as [Snapshot, Snapshot, Snapshot];
  const hill = await merge(...hills);
  expect(hill.questions.map((q) => q.message)).toEqual(['Both changed 50 of the same values in Island · Tile 0, 0 · heights. Whose should stay there?']);
  const { heights } = (JSON.parse((await merge(...hills, { [hill.questions[0].path]: 'theirs' })).result.texts[world]) as ReturnType<typeof data>).tiles[0].terrain;
  expect([heights[299], heights[300], heights[349], heights[350], heights[449], heights[450]]).toEqual([-0.5, 2, 2, 3, 3, -0.5]);

  // Ours carries the tree over the border while theirs paints it where it was.
  const [a, b] = [await copy(base), await copy(base)];
  await a.commit('Carry', (d) => d.write(world, data(tile(0, 'Hut'), tile(1, 'Pier', 'Tree'))));
  const painted = data(tile(0, 'Hut', 'Tree'), tile(1, 'Pier'));
  painted.tiles[0].nodes[1] = { ...painted.tiles[0].nodes[1], surface: { ...painted.tiles[0].nodes[1].surface, color: '#ff8800' } };
  await b.commit('Paint', (d) => d.write(world, painted));
  const inputs = (await all(base, a, b)) as [Snapshot, Snapshot, Snapshot];
  const first = await merge(...inputs);
  expect(first.questions).toHaveLength(1);
  const both = await merge(...inputs, { [first.questions[0].path]: 'theirs' });
  const whole = both.questions.find((q) => q.path === '/documents/' + world)!;
  expect(whole.message).toMatch(/do not fit together.*tree is there twice/i);
  for (const side of ['ours', 'theirs'] as const) {
    const done = await merge(...inputs, { [first.questions[0].path]: 'theirs', [whole.path]: side });
    expect([done.issues, done.questions.filter((q) => !q.choice)]).toEqual([[], []]);
    expect(done.result.texts[world]).toBe(inputs[side === 'ours' ? 1 : 2].texts[world]);
  }
});

it('asks for the whole prefab when one took out the part the other built on', async () => {
  const base = await teamStore().create('Garage');
  let id = '',
    arm = '';
  await new EntityEditor(base, studioTypes).edit('Crane', async (edit) => {
    const doc = await edit.create('Crane');
    const root = doc.add('Tower', { components: { transform: {} } });
    arm = doc.add('Arm', { parent: root, components: { transform: {} } });
    id = doc.id;
  });
  const [ours, theirs] = [await copy(base), await copy(base)];
  await new EntityEditor(ours, studioTypes).edit('Shorter', (e) => void e.open(id).remove(arm));
  await new EntityEditor(theirs, studioTypes).edit('Hook', (e) => void e.open(id).add('Hook', { parent: arm, components: { transform: {} } }));
  const inputs = (await all(base, ours, theirs)) as [Snapshot, Snapshot, Snapshot];
  const first = await merge(...inputs);
  expect(first.questions.map((q) => q.message).join()).toBe('The two versions of Crane do not fit together: “Hook” belongs to an entity that isn’t there. Which should stay whole?');
  const done = await merge(...inputs, { [first.questions[0].path]: 'theirs' });
  expect(done.issues).toEqual([]);
  expect(done.result.texts[id]).toBe(inputs[2].texts[id]);
});

it('asks about a prefab that no longer works where the other person put it to use', async () => {
  const base = await teamStore().create('Crane');
  let crane = '';
  await new EntityEditor(base, studioTypes).edit('Crane', async (edit) => {
    const doc = await edit.create('Crane');
    doc.add('Tower', { components: { transform: {} } });
    crane = doc.id;
  });
  const [ours, theirs] = [await copy(base), await copy(base)];
  await new EntityEditor(ours, studioTypes).edit('Yard', async (edit) => void (await edit.create('Yard', 'Scenes')).place(crane));
  // Fine by itself while nothing places it: a second object beside the first.
  await new EntityEditor(theirs, studioTypes).edit('Hook', (edit) => void edit.open(crane).add('Hook', { components: { transform: {} } }));
  const [b, o, t] = await all(base, ours, theirs);
  const path = '/documents/' + crane;
  const { questions } = await merge(b, o, t);
  expect(questions.map((q) => [q.path, q.message])).toEqual([[path, expect.stringMatching(/^Yard does not work with the merged Crane: no single root/)]]);
  const kept = await merge(b, o, t, { [path]: 'ours' });
  expect([kept.issues, kept.changes]).toEqual([[], []]);
  expect((await merge(b, o, t, { [path]: 'theirs' })).issues).toEqual([expect.stringMatching(/^Yard · no single root/)]);
});

it('says what was broken before and merges all the same, into a file that opens again', async () => {
  const { base, dock, mill, yard } = await town();
  await base.commit('Lose a model', (d) => d.remove(mill));
  const [ours, theirs] = [await copy(base), await copy(base)];
  await ours.commit('Name', (d) => d.rename(yard, 'Farm'));
  await theirs.commit('Dock', async (d) => {
    const data = (await d.read(dock)) as SceneDocument;
    await d.write(dock, { ...data, nodes: [box('new'), ...data.nodes] });
  });
  const review = await merge(...((await all(base, ours, theirs)) as [Snapshot, Snapshot, Snapshot]));
  expect(review.notes).toEqual(['Already broken before this: Dock · Repair nodes[1].model (Mill).']);
  expect(review.result.manifest.missing).toEqual({ [mill]: { kind: 'model', name: 'Mill' } });
  await lands(review, ours, [base, ours, theirs]);
  // Theirs has found the model again.
  await theirs.commit('Found', async (d) => d.replaceAsset(mill, windmill(), 'glb', { kind: 'model', name: 'Mill' }));
  const found = await merge(...((await all(base, ours, theirs)) as [Snapshot, Snapshot, Snapshot]));
  expect([found.issues, found.notes, found.result.manifest.missing]).toEqual([[], [], {}]);
});

it('lets the other device see that a merged file is newer than its own', async () => {
  const { base, ours, theirs, yard, dock } = await town();
  await ours.commit('Yard', (d) => d.write(yard, scene('Shed')));
  await theirs.commit('Dock', (d) => d.write(dock, scene('Rope')));
  const review = await merge(...((await all(base, ours, theirs)) as [Snapshot, Snapshot, Snapshot]));
  const read = await lands(review, ours, [base, ours, theirs]);
  const { projectBase } = await import('fresnel-engine/experimental');
  const merged = await theirs.mergeIn(await projectBase(theirs, read), read, 'Back');
  expect([merged.conflicts, merged.notes]).toEqual([[], []]);
  expect((await snapshot(theirs.contents())).texts).toEqual({ ...review.result.texts });
});

it('chooses between two versions of a library as a whole and still merges a file edited here', async () => {
  const { base: source, police, car } = await revisions();
  const consumer = await teamStore().create('Game');
  const pack = async (version: string) => packLibrary(await snapshot(source.contents()), [police], version);
  const install = async (p: GameProject, version: string) => {
    const review = updateLibrary(await snapshot(p.contents()), await pack(version));
    expect([review.issues, review.questions]).toEqual([[], []]);
    await p.replace(contents(review.result, [p.contents(), source.contents()]), 'Apply library');
  };
  const paint = (color: string) =>
    new EntityEditor(source, studioTypes).edit('Paint', (e) => {
      const doc = e.open(car);
      doc.set(e.rootOf(car), 'paint.color', color);
    });
  await install(consumer, '1.0.0');
  const [ours, theirs] = [await copy(consumer), await copy(consumer)];
  await paint('#112233');
  await install(ours, '2.0.0');
  await paint('#445566');
  await install(theirs, '3.0.0');
  const inputs = (await all(consumer, ours, theirs)) as [Snapshot, Snapshot, Snapshot];
  const first = await merge(...inputs);
  expect(first.questions.map((q) => [q.message, q.ancestor, q.before, q.after])).toEqual([
    ['Which version of the library Radio patrol should stay?', '1.0.0', '2.0.0', '3.0.0'],
  ]);
  const done = await merge(...inputs, { [first.questions[0].path]: 'theirs' });
  expect(done.result.texts[car]).toBe(inputs[2].texts[car]);
  const [library] = catalogs(done.result);
  expect(library.version).toBe('3.0.0');
  for (const [id, hash] of Object.entries(library.members)) expect(done.result.manifest.documents[id].hash).toBe(hash);
  await lands(done, ours, [consumer, ours, theirs]);
});

it('asks before a library takes away a file in use, and can update again afterwards', async () => {
  const { base: source, police, car } = await revisions();
  const hud = Object.entries(source.manifest.documents).find(([, d]) => d.kind === 'hud')![0];
  const at = async (roots: string[], version: string) => packLibrary(await snapshot(source.contents()), roots, version);
  const game = await teamStore().create('Game');
  const step = async (pack: Snapshot, answers = {}) => {
    const review = updateLibrary(await snapshot(game.contents()), pack, answers);
    if (review.questions.some((q) => !q.choice) || review.issues.length) return review;
    await game.replace(contents(review.result, [game.contents(), source.contents()]), 'Apply library');
    return review;
  };
  await step(await at([police, hud], '1.0.0'));
  let street = '';
  await new EntityEditor(game, studioTypes).edit('Street', async (e) => {
    const doc = await e.create('Main street');
    doc.place(police);
    street = doc.id;
  });
  const smaller = await at([car, hud], '2.0.0');
  const first = await step(smaller);
  expect(first.questions.map((q) => q.message)).toEqual(['Main street uses Police variant, which the library no longer has. Keep it or leave it out?']);
  expect((await step(smaller, { ['/library/' + police]: 'theirs' })).issues.join()).toMatch(/Main street · Repair/);
  await step(smaller, { ['/library/' + police]: 'ours' });
  expect(catalogs(await snapshot(game.contents()))[0].members).not.toHaveProperty(police);
  expect((await new EntityEditor(game, studioTypes).resolve(street)).issues).toEqual([]);
  // The next version has it again, unchanged. It goes back to the library without a question.
  const back = await step(await at([police, hud], '3.0.0'));
  expect(back.questions).toEqual([]);
  expect(catalogs(await snapshot(game.contents()))[0].members).toHaveProperty(police);
  const old = updateLibrary(await snapshot(game.contents()), smaller);
  expect(old.notes[0]).toBe('This is an older version than the one here: 2.0.0 instead of 3.0.0.');
});

it('survives a library update and its undo while another tab edits the same project', async () => {
  const { base: source, police, car } = await revisions();
  const backend = new MemoryProjectBackend();
  const one = await workspaceStore(backend).create('Game');
  const two = (await workspaceStore(backend).open(one.id)).project;
  const pack = await packLibrary(await snapshot(source.contents()), [police], '1.0.0');
  const review = updateLibrary(await snapshot(one.contents()), pack);
  await one.replace(contents(review.result, [source.contents()]), 'Apply library');
  // The second tab still shows the project from before and saves its own work.
  const saved = await two.commit('Notes', (d) => d.add('scene', 'Notes', scene('Sign')).then(() => {}));
  expect([saved.merged, saved.conflicts]).toEqual([true, []]);
  expect(two.manifest.documents[police]).toBeTruthy();
  // The first tab has not seen that yet, so its undo must not take the other's work back.
  expect(await one.undo()).toBe(false);
  expect(Object.values(one.manifest.documents).some((d) => d.name === 'Notes')).toBe(true);
  expect(await one.undo()).toBe(true);
  expect(await two.undo()).toBe(false);
  expect(two.undoLabel).toBe('Apply library');
  expect(inspect(await snapshot(two.contents()))).toEqual([]);
  expect(two.manifest.documents[car]).toBeTruthy();
});

it('loses and invents nothing in 60 random pairs of edits, whichever side is ours', async () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  type Node = { id: string; name: string; position: number[]; color: string };
  const node = (id: string): Node => ({ id, name: id, position: [0, 0, 0], color: '#000' });
  let made = 0;
  for (let round = 0; round < 60; round++) {
    const base = Array.from({ length: 6 }, (_, i) => node('n' + i));
    const edit = (mark: string) => {
      const rows = structuredClone(base);
      const log = { set: new Map<string, unknown>(), added: [] as string[], removed: [] as string[] };
      for (let k = 0; k < 4; k++) {
        const at = random(rows.length || 1),
          row = rows[at];
        const what = random(5);
        if (what === 0 || !row) {
          const id = mark + ++made;
          rows.splice(random(rows.length + 1), 0, node(id));
          log.added.push(id);
        } else if (log.added.includes(row.id)) continue;
        else if (what === 1) {
          rows.splice(at, 1);
          log.removed.push(row.id);
        } else if (what === 2) log.set.set(row.id + '/color', (row.color = mark + round + k));
        else if (what === 3) {
          const axis = random(3);
          log.set.set(row.id + '/position/' + axis, (row.position[axis] = mark.charCodeAt(0) * 1000 + round * 10 + k));
        } else rows.splice(random(rows.length), 0, ...rows.splice(at, 1));
      }
      return { rows, log };
    };
    const [a, b] = [edit('a'), edit('b')];
    for (const [ours, theirs] of [[a, b], [b, a]]) {
      const questions: Question[] = [];
      const out = combine(base, ours.rows, theirs.rows, 'S', '', {}, questions) as Node[];
      const ids = out.map((n) => n.id),
        asked = (path: string) => questions.some((q) => path === q.path || path.startsWith(q.path + '/'));
      expect(new Set(ids).size).toBe(ids.length);
      const known = new Set([...base.map((n) => n.id), ...a.log.added, ...b.log.added]);
      expect(ids.every((id) => known.has(id))).toBe(true);
      for (const { log } of [ours, theirs]) {
        for (const id of log.added) expect(ids).toContain(id);
        for (const id of log.removed) expect(!ids.includes(id) || asked('/' + id)).toBe(true);
        for (const [path, value] of log.set) {
          const [id, field, axis] = path.split('/');
          if (log.removed.includes(id) || asked('/' + path)) continue;
          const now = out.find((n) => n.id === id) as Record<string, unknown> | undefined;
          expect(axis ? (now?.[field] as number[])[+axis] : now?.[field]).toBe(value);
        }
      }
      // What nobody touched is as it was.
      for (const n of base)
        if (!a.log.removed.includes(n.id) && !b.log.removed.includes(n.id)) expect(ids).toContain(n.id);
    }
  }
});
