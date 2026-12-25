import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isBroken, MemoryProjectBackend, projectRef, type GameProject } from '../src/experimental/index';
import { studioEditors, type EditorWork } from '../examples/studio/project/editors';
import { studioStore } from '../examples/studio/project/kinds';
import { StudioSync } from '../examples/studio/project/sync';
import { mapToData } from '../examples/tethered/src/sim/mapio.ts';
import { makeMap } from '../examples/tethered/src/sim/map.ts';
import { docFromMap } from '../examples/tethered/src/editor/doc.ts';
import { score } from './helpers/projects';
import { box } from '../src/experimental/scene';

const CITY = 'studio:curbside:1:city',
  IMPORT = 'studio:curbside:1:import',
  CAMPAIGN = 'studio:director:1:city',
  MUSIC = 'fresnel:studio:music:1';
const shipped = (id: string) => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
const curbside = (name = 'My City') => ({ ...shipped('testlake'), id: 'mine', name });
const campaign = (title = 'Nights') => ({
  version: 1,
  title,
  missions: [{ id: 'one', title: 'One', reward: 100, seconds: 0, failOnWreck: false, goals: [{ label: 'There', kind: 'reach', x: 0, z: 0, radius: 10, hold: 0 }] }],
});

// The editors that keep their work in local storage. The browser check covers the two databases.
const local = studioEditors.filter((e) => ['curbside-map', 'tether-map', 'tether-session', 'music', 'campaign'].includes(e.kinds[0]));
let kept: Map<string, string>, sync: StudioSync, project: GameProject;
const put = (key: string, value: unknown) => kept.set(key, JSON.stringify(value));
const docs = () => Object.fromEntries(Object.entries(project.manifest.documents).map(([id, d]) => [d.name, id]));
beforeEach(async () => {
  kept = new Map();
  const storage = {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
  vi.stubGlobal('localStorage', new Proxy(storage, { ownKeys: () => [...kept.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }));
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync('examples/public/' + url.replace(/^\.\.\//, ''))));
  sync = new StudioSync(studioStore(new MemoryProjectBackend()), local);
  project = await sync.store.create('Game');
});
afterEach(() => vi.unstubAllGlobals());

describe('work from the editors in a project', () => {
  it('asks before replacing the project scene with an empty editor draft', async () => {
    const slot = 'scene/main';
    let empty = false;
    const scene = studioEditors.find((e) => e.kinds.includes('scene'))!;
    const localScene = new StudioSync(sync.store, [{
      ...scene,
      list: async () => [{ slot, kind: 'scene', name: 'Harbour', stamp: String(empty), detail: '' }],
      pack: async () => ({ version: 1, nodes: empty ? [] : [box('pier')] }),
    }]);
    await localScene.add(project, [slot]);
    const id = docs().Harbour;
    expect(id).toBeTruthy();
    empty = true;
    const { conflicts } = await localScene.pull(project);
    expect(conflicts).toMatchObject([{ doc: id }]);
    expect(await project.read(id)).toMatchObject({ nodes: [{ id: 'pier' }] });
    await localScene.settle(project, conflicts[0], 'editor');
    expect(await project.read(id)).toMatchObject({ nodes: [] });
  });

  it('asks before replacing an Untitled campaign with unrelated missions of the same title', async () => {
    put(CAMPAIGN, campaign('Untitled'));
    await sync.add(project, [CAMPAIGN]);
    const id = docs().Untitled;
    put(CAMPAIGN, { ...campaign('Untitled'), missions: [{ ...campaign().missions[0], id: 'two' }] });
    expect((await sync.pull(project)).conflicts).toMatchObject([{ doc: id }]);
    expect(await project.read(id)).toMatchObject({ missions: [{ id: 'one' }] });
  });

  it('is added whole, with its references, and stays where it was', async () => {
    put(CITY, curbside());
    put(CAMPAIGN, { ...campaign(), missions: [{ ...campaign().missions[0], sound: { cues: [], intro: score('Ferry') } }] });
    put('tethered.maps', { 'custom:yard': { ...mapToData(makeMap('terminal')), id: 'custom:yard', name: 'Yard' } });
    put('tethered.editor.autosave', { doc: { ...docFromMap(makeMap('terminal')), spawns: [], id: 'custom:half', name: 'Half built' }, savedId: null, dirty: true });
    put(MUSIC, score('Night Ferry'));
    kept.set('studio:curbside:1:lowkey', '{broken');
    const before = new Map(kept);
    const { loose } = await sync.pull(project);
    expect(loose.map((w) => w.name).sort()).toEqual(['Half built', 'Edited Low Key Island', 'My City', 'Night Ferry', 'Nights', 'Yard'].sort());
    const { added, problems } = await sync.add(project, loose.map((w) => w.slot));
    expect(added).toHaveLength(5);
    expect(problems).toEqual([expect.stringContaining('was not added: Its draft can’t be read')]);
    expect(kept).toEqual(before);
    const names = docs();
    expect(Object.keys(names).sort()).toEqual(['Ferry', 'Half built', 'My City', 'Night Ferry', 'Nights', 'Yard']);
    expect(await project.read(names.Nights)).toMatchObject({ map: projectRef('curbside-map', names['My City']), missions: [{ sound: { intro: projectRef('music', names.Ferry) } }] });
    expect(project.manifest).toMatchObject({ entry: projectRef('curbside-map', names['My City']), dependencies: { curbside: expect.any(String), tether: expect.any(String) } });
    expect((await project.references()).filter(isBroken)).toEqual([]);
    // One step, and nothing left over but what can't be read.
    expect((await sync.pull(project)).loose.map((w) => w.problem)).toEqual(['Its draft can’t be read.']);
    await project.undo();
    expect(project.manifest.documents).toEqual({});
  });
  it('brings the map a campaign was made on, and says when that is the game’s own', async () => {
    put(CAMPAIGN, campaign());
    await sync.add(project, [CAMPAIGN]);
    const id = docs().Nights;
    expect(await project.read(id)).toMatchObject({ map: 'ref:curbside-map:curbside/city' });
    expect((await project.references())[0].state).toBe('external');
    // The city is edited later. Once that is in the project too, the campaign follows it.
    put(CITY, curbside());
    await sync.add(project, [CITY]);
    expect(await project.read(id)).toMatchObject({ map: projectRef('curbside-map', docs()['My City']) });
    // Only Director changes it after that, so there is nothing to choose.
    put(CAMPAIGN, { ...campaign(), missions: [{ ...campaign().missions[0], reward: 250 }] });
    expect(await sync.pull(project)).toMatchObject({ updated: [{ name: 'Nights' }], conflicts: [] });
    expect(await project.read(id)).toMatchObject({ map: projectRef('curbside-map', docs()['My City']), missions: [{ reward: 250 }] });
    const other = await sync.store.create('Other');
    kept.delete(CITY);
    put('studio:curbside:1:northridge', curbside('Ridge'));
    put('studio:director:1:northridge', campaign('Climb'));
    await sync.add(other, ['studio:director:1:northridge']);
    expect(Object.values(other.manifest.documents).map((d) => d.name).sort()).toEqual(['Climb', 'Ridge']);
  });
  it('is not added twice', async () => {
    put(MUSIC, score('Night Ferry'));
    await sync.add(project, [MUSIC]);
    await sync.store.backend.write({ delete: ['link:' + MUSIC] }); // As after an import on another browser.
    await sync.add(project, [MUSIC]);
    expect(Object.keys(docs())).toEqual(['Night Ferry']);
  });
});

describe('which side wins', () => {
  const start = async () => {
    put(IMPORT, curbside());
    await sync.add(project, [IMPORT]);
    return docs()['My City'];
  };
  const spawn = async (id: string) => (await project.read<{ places: { spawn: { x: number } } }>(id)).places.spawn.x;
  const moved = (x: number) => {
    const map = curbside();
    map.places = { ...map.places, spawn: { ...map.places.spawn, x } };
    return map;
  };
  const inEditor = () => JSON.parse(kept.get(IMPORT)!).places.spawn.x as number;

  it('the editor, when only it changed, as a step that can be undone', async () => {
    const id = await start();
    const x = await spawn(id);
    put(IMPORT, moved(7));
    expect(await sync.pull(project)).toMatchObject({ updated: [{ doc: id, editor: 'Curbside' }], conflicts: [], loose: [] });
    expect(await spawn(id)).toBe(7);
    expect((await sync.pull(project)).updated).toEqual([]);
    // Undone in the project: the editor follows when the map is opened there.
    await project.undo();
    expect(await spawn(id)).toBe(x);
    expect((await sync.pull(project)).updated).toEqual([]);
    expect(inEditor()).toBe(7);
    expect(await sync.open(project, id)).toEqual({ url: './curbside.html?map=import' });
    expect(inEditor()).toBe(x);
  });
  it('the project, when only it changed, the next time it is opened', async () => {
    const id = await start();
    const before = kept.get(IMPORT);
    await project.commit('Merged', (d) => d.write(id, moved(9)));
    expect(await sync.pull(project)).toMatchObject({ updated: [], conflicts: [] });
    expect(kept.get(IMPORT)).toBe(before);
    await sync.open(project, id);
    expect(inEditor()).toBe(9);
    expect((await sync.pull(project)).updated).toEqual([]);
  });
  it.each([
    ['editor', 7, 7, ['My City']],
    ['project', 9, 9, ['My City']],
    ['both', 9, 9, ['My City', 'My City (Curbside editor)']],
  ] as const)('nobody, when both changed, until somebody chooses (%s)', async (choice, x, opened, names) => {
    const id = await start();
    put(IMPORT, moved(7));
    await project.commit('Merged', (d) => d.write(id, moved(9)));
    const { conflicts } = await sync.pull(project);
    expect(conflicts).toMatchObject([{ slot: IMPORT, doc: id, name: 'My City' }]);
    expect(await sync.open(project, id)).toMatchObject({ conflict: { doc: id } });
    expect([await spawn(id), inEditor()]).toEqual([9, 7]);
    await sync.settle(project, conflicts[0], choice);
    expect(await spawn(id)).toBe(x);
    expect(Object.keys(docs()).sort()).toEqual([...names]);
    if (choice === 'both') expect(await spawn(docs()['My City (Curbside editor)'])).toBe(7);
    // The version not chosen can still be had back.
    if (choice === 'project') {
      await project.undo();
      expect(await spawn(id)).toBe(7);
      await project.redo();
    }
    expect((await sync.pull(project)).conflicts).toEqual([]);
    await sync.open(project, id);
    expect(inEditor()).toBe(opened);
  });
  it('neither, when something else was started in the editor', async () => {
    const id = await start();
    put(IMPORT, { ...curbside('Other'), id: 'another' });
    const { loose, updated } = await sync.pull(project);
    expect(updated).toEqual([]);
    expect(loose).toMatchObject([{ name: 'Other' }]);
    // And it isn't replaced without asking.
    expect(await sync.open(project, id)).toMatchObject({ held: { name: 'Other', slot: IMPORT } });
    await sync.add(project, [IMPORT]);
    expect(await sync.open(project, id)).toEqual({ url: './curbside.html?map=import' });
    expect(JSON.parse(kept.get(IMPORT)!).id).toBe('mine');
    expect(JSON.stringify(await project.read(docs().Other))).toContain('"id":"another"');
  });
  it('asks before it replaces what was taken out of the project, and does as it is told', async () => {
    put(MUSIC, score('Ferry'));
    await sync.add(project, [MUSIC]);
    let id = '';
    await project.commit('Add', async (d) => {
      d.remove(docs().Ferry);
      id = await d.add('music', 'Dawn', score('Dawn'));
    });
    const r = await sync.open(project, id);
    expect(r).toMatchObject({ held: { name: 'Ferry' } });
    expect(JSON.parse(kept.get(MUSIC)!).name).toBe('Ferry');
    // Saved again while the question was open: that is not what was let go.
    put(MUSIC, { ...score('Ferry'), level: 0.2 });
    const { held } = r as { held: EditorWork };
    const again = await sync.open(project, id, held);
    expect(again).toMatchObject({ held: { name: 'Ferry' } });
    expect(await sync.open(project, id, (again as { held: EditorWork }).held)).toEqual({ url: './music.html' });
    expect(JSON.parse(kept.get(MUSIC)!).name).toBe('Dawn');
  });
  it('takes another world in the same place for what it is', () => {
    const worlds = studioEditors.find((e) => e.kinds.includes('world'))!;
    const ids = (...names: string[]) => worlds.identity({ tiles: [{ nodes: names.map((n) => ({ id: n })) }] }).parts;
    expect(ids('a', 'b')).toEqual(['a', 'b']);
    expect(worlds.identity({ tiles: [] }).key).toBeUndefined();
  });
  it('takes another project’s newer work home before using its place', async () => {
    put(MUSIC, score('Ferry'));
    await sync.add(project, [MUSIC]);
    const other = await sync.store.create('Other');
    let id = '';
    await other.commit('Add', async (d) => void (id = await d.add('music', 'Dawn', score('Dawn'))));
    put(MUSIC, { ...score('Ferry'), level: 0.3 });
    expect((await sync.pull(other)).elsewhere).toMatchObject([{ name: 'Ferry', project: 'Game' }]);
    expect(await sync.open(other, id)).toEqual({ url: './music.html' });
    expect(JSON.parse(kept.get(MUSIC)!).name).toBe('Dawn');
    await project.refresh();
    expect(await project.read(docs().Ferry)).toMatchObject({ level: 0.3 });
  });
  it('keeps a draft no editor can read, under a name of its own', async () => {
    kept.set(MUSIC, '{damaged');
    let id = '';
    await project.commit('Add', async (d) => void (id = await d.add('music', 'Dawn', score('Dawn'))));
    await sync.open(project, id);
    expect(kept.get(MUSIC + '.unreadable')).toBe('{damaged');
  });
});

describe('opening', () => {
  it('shows a campaign on its own map, whichever that is', async () => {
    let [map, id] = ['', ''];
    await project.commit('Add', async (d) => {
      map = await d.add('curbside-map', 'Mine', curbside('Mine'));
      id = await d.add('campaign', 'Nights', { ...campaign(), map: projectRef('curbside-map', map) });
    });
    expect(await sync.open(project, id)).toEqual({ url: './director.html?map=import' });
    const bundle = () => JSON.parse(kept.get('studio:director:1:import')!);
    expect(bundle()).toMatchObject({ project: { title: 'Nights' }, map: { name: 'Mine' } });
    // Edited in Director: the campaign changes, and the map is still the project's.
    put('studio:director:1:import', { ...bundle(), project: { ...bundle().project, title: 'Nightly' } });
    expect((await sync.pull(project)).updated).toHaveLength(1);
    expect(await project.read(id)).toMatchObject({ title: 'Nightly', map: projectRef('curbside-map', map) });
    expect(Object.keys(docs())).toHaveLength(2);
    // The map is edited in the project. Director gets the new one.
    await project.commit('Map', (d) => d.write(map, curbside('Mine too')));
    await sync.open(project, id);
    expect(bundle().map.name).toBe('Mine too');
    // On a world as it ships.
    await project.commit('City', async (d) => {
      d.needs('curbside');
      await d.repoint(id, projectRef('curbside-map', map), projectRef('curbside-map', 'curbside/city'));
    });
    await sync.open(project, id);
    expect(bundle().map.id).toBe(shipped('city').id);
  });
  it('gives an arena its own place, and keeps the ones there', async () => {
    const arena = { ...mapToData(makeMap('terminal')), id: 'custom:yard', name: 'Yard' };
    put('tethered.maps', { 'custom:yard': { ...arena, name: 'Mine already' } });
    let id = '';
    await project.commit('Add', async (d) => void (id = await d.add('tether-map', 'Yard', arena)));
    expect(await sync.open(project, id)).toEqual({ url: '../tethered/editor.html?map=custom%3Ayard-2' });
    const maps = JSON.parse(kept.get('tethered.maps')!);
    expect([maps['custom:yard'].name, maps['custom:yard-2'].name]).toEqual(['Mine already', 'Yard']);
    expect((await sync.pull(project)).updated).toEqual([]);
    expect(await sync.open(project, id)).toEqual({ url: '../tethered/editor.html?map=custom%3Ayard-2' });
  });
});
