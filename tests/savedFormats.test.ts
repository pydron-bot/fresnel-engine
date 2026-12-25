/**
 * Every version of every saved format in docs/roadmap/support.md, from a file in tests/fixtures/formats that the
 * release that introduced it wrote. Each opens, migrates and round-trips here. A newer version is refused or carried,
 * and what this version can't use is kept before anything is written over it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepOriginal, SaveStore, type StorageLike } from '../src/index';
import { decodeScene, encodeScene } from '../src/experimental/scene';
import { exportProject, importProject } from '../src/experimental/project';
import { decodeMaterialPreset, encodeMaterialPreset } from '../src/experimental/materials';
import { readMusic } from '../src/experimental/sceneMusic';
import { readDirector } from '../src/experimental/director';
import { directorProgressKey, readDirectorProgress } from '../src/experimental/directorCampaign';
import {
  MemoryWorldStore,
  WORLD_FORMAT,
  createWorld,
  emptyTile,
  loadTile,
  openWorld,
  saveWorld,
  writeStash,
  type WorldManifest,
} from '../src/experimental/worldTiles';
import { component, ComponentTypes, decodeEntities, encodeEntities, ENTITIES_FORMAT, EntityResolver, field, migration, MemoryProjectBackend, PROJECT_FORMAT, projectUnpacker, readProjectArchive, readProjectManifest, unpackScene, unpackWorld, writeProjectArchive } from '../src/experimental/index';
import { ENGINE_VERSION } from '../src/version';
import { studioStore, workspaceStore } from '../examples/studio/project/kinds';
import { missionKind, readMission } from '../examples/studio/mission/document';
import { Session } from '../examples/studio/mission/session';
import { readExtension } from '../examples/studio/project/extensions';
import { prepareGame } from '../examples/studio/publish/game';
import { ARCHIVE_VERSION, exportWorld, importWorld, inspectArchive } from '../src/experimental/worldArchive';
import { publishBundle, readBundle } from '../examples/studio/director/release';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { curbsideProjects, keptCopies, tetherProjects } from '../examples/studio/projects';
import { encodeMap, readMap } from '../examples/curbside-city/workshop/roads';
import { MAP_VERSION } from '../examples/curbside-city/workshop/mapFile';
import { exportProfile, importProfile } from '../examples/curbside-city/workshop/profile';
import { NightCircuit, nightSaveKey } from '../examples/curbside-city/nightCircuit';
import { SAVE_VERSION, SHARED_KEY, hasCurbsideSave, loadCurbsideSave, progressFor, storeCurbsideSave } from '../examples/curbside-city/story/curbsideSave';
import { Career } from '../examples/tethered/src/client/career';
import { readPilotLogin } from '../examples/tethered/src/client/quick';
import { applyStoredTuning, loadPresets, savePresets } from '../examples/tethered/src/dev/presets';
import { restoreAutosave } from '../examples/tethered/src/editor/autosave';
import { STORAGE_KEY, loadStoredMaps, storeMap } from '../examples/tethered/src/editor/storage';
import { loadCampaign, saveCampaign } from '../examples/tethered/src/sim/campaign';
import { mapToData, parseMap } from '../examples/tethered/src/sim/mapio';
import { resetTuning } from '../examples/tethered/src/sim/tuning';

const file = (name: string) => `tests/fixtures/formats/${name}`;
const text = (name: string) => readFileSync(file(name), 'utf8');
const json = (name: string) => JSON.parse(text(name)) as Record<string, any>;

class Memory implements StorageLike {
  readonly data: Map<string, string>;
  constructor(init: Record<string, string> = {}) {
    this.data = new Map(Object.entries(init));
  }
  getItem = (k: string) => this.data.get(k) ?? null;
  setItem = (k: string, v: string) => void this.data.set(k, v);
  removeItem = (k: string) => void this.data.delete(k);
  get all() {
    return Object.fromEntries(this.data);
  }
}

/** The versions support.md claims to read → the file that proves each. */
const READS: Record<string, Record<number, string[]>> = {
  'Entities and prefabs': { 1: ['entities-v1.json', 'entities-v1-prefab.json'] },
  'Game project': { 1: ['game-project-v1.fresnel.zip'] },
  'Studio mission': { 1: ['studio-mission-v1.fresnel.zip', 'studio-checkpoint-v1.json'] },
  'Studio extension': { 1: ['studio-extension-v1.json'] },
  'Studio project': { 1: ['project-v1.json', 'scene-v1.json'], 2: ['project-v2.json'] },
  'Material preset': { 1: ['material-v1.json'] },
  World: { 1: ['world-v1.store.json.gz', 'world-v1-models.store.json.gz'] },
  'World archive': { 1: ['world-archive-v1.fworld'], 2: ['world-archive-v2.fworld'] },
  'Director campaign': { 1: ['director-v1.fdirector', 'director-progress-v1.json'] },
  'Curbside map': { 1: ['curbside-map-v1.json'] },
  'Curbside progress and shared wallet': { 1: ['curbside-saves-v1-early.json', 'curbside-saves-v1.json'] },
  'Curbside backup file': { 1: ['curbside-profile-v1.json'] },
  'Music score': { 1: ['music-score-v1.json', 'music-mood-v1.json'] },
  'TETHER maps, record, war, tuning and pilots': { 1: ['tether-saves-v1.json'] },
};

describe('support.md', () => {
  const doc = readFileSync('docs/roadmap/support.md', 'utf8');
  const table = doc.slice(doc.indexOf('## Saved files')).split('\n').filter((l) => /^\| (?!Format|---)/.test(l) && !l.startsWith('|---'));
  it('claims the versions there is a fixture for, and no others', () => {
    const claimed = Object.fromEntries(
      table.map((l) => {
        const [name, version] = l.split('|').slice(1).map((c) => c.trim());
        return [name.split(',')[0].replace(/ \(.*/, ''), version];
      }),
    );
    for (const [name, versions] of Object.entries(READS)) {
      expect(claimed[name.split(',')[0]], name).toBe(Object.keys(versions).join(', '));
      for (const files of Object.values(versions)) for (const f of files) expect(existsSync(file(f)), f).toBe(true);
    }
    // SaveStore's version belongs to each game.
    expect(Object.keys(claimed)).toHaveLength(Object.keys(READS).length + 1);
  });
  it('is up to date with the versions the code writes', () => {
    const newest = (name: string) => Math.max(...Object.keys(READS[name]).map(Number));
    expect(PROJECT_FORMAT).toBe('fresnel-manifest-v' + newest('Game project'));
    expect(ENTITIES_FORMAT).toBe('fresnel-entities-v' + newest('Entities and prefabs'));
    expect(newest('World archive')).toBe(ARCHIVE_VERSION);
    expect(newest('Curbside map')).toBe(MAP_VERSION);
    expect(newest('Curbside progress and shared wallet')).toBe(SAVE_VERSION);
    expect(WORLD_FORMAT).toBe('fresnel-world-v' + newest('World'));
    expect(json('project-v2.json').format).toBe(JSON.parse(exportProject(importProject(text('project-v1.json')))).format);
  });
});

describe('Game project', () => {
  const v1 = () => new Blob([readFileSync(file('game-project-v1.fresnel.zip'))]);
  const store = () => studioStore(new MemoryProjectBackend());
  it('opens with one document of every kind, and every reference as it was', async () => {
    const s = store();
    const p = await s.add(await readProjectArchive(v1(), { kinds: s.kinds }));
    expect(p.manifest.name).toBe('Harbour Nights');
    expect(new Set(Object.values(p.manifest.documents).map((d) => d.kind))).toEqual(new Set(s.kinds.documents.keys()));
    expect(new Set(Object.values(p.manifest.assets).map((a) => a.kind))).toEqual(new Set(s.kinds.assets.keys()));
    const references = await p.references();
    expect(references.filter((r) => r.state === 'ok')).toHaveLength(10);
    expect(references.filter((r) => r.state !== 'ok')).toMatchObject([{ kind: 'music', state: 'missing', name: 'Lost tune' }]);
    // And back into what the editors save.
    const of = (kind: string) => p.read<any>(Object.entries(p.manifest.documents).find(([, d]) => d.kind === kind)![0]);
    const scene = await unpackScene(await of('scene'), projectUnpacker(p));
    expect(scene.scene).toMatchObject({ nodes: json('project-v2.json').scene.nodes.map((n: { id: string }) => ({ id: n.id })), music: { name: 'Redline' } });
    const world = await unpackWorld(await of('world'), projectUnpacker(p));
    expect(world).toMatchObject({ name: 'Archive 2', assets: [{ entry: { bytes: 132 } }] });
  });
  it('is written the same way again', async () => {
    const s = store();
    const contents = await readProjectArchive(v1(), { kinds: s.kinds });
    expect(contents.notes).toEqual([]);
    const again = await readProjectArchive((await writeProjectArchive((await s.add(contents)).contents())).blob, { kinds: s.kinds });
    const { engine, ...rest } = contents.manifest;
    expect(again.manifest).toEqual({ ...rest, engine: { ...engine, saved: ENGINE_VERSION } });
    for (const id of Object.keys(rest.documents)) expect(await again.text(id)).toBe(await contents.text(id));
  });
  it('refuses a newer one, and one that needs a newer engine', async () => {
    const { manifest } = await readProjectArchive(v1());
    expect(() => readProjectManifest(JSON.stringify({ ...manifest, format: 'fresnel-manifest-v2' }))).toThrow('newer Fresnel (version 2)');
    expect(() => readProjectManifest(JSON.stringify({ ...manifest, engine: { min: '99.0.0', saved: '99.0.0' } }))).toThrow('needs Fresnel 99.0.0');
  });
});

describe('Entities and prefabs', () => {
  const Paint = component('paint', { fields: { color: field.color('#c03020') } });
  const fields = { handling: field.group({ grip: field.number(1) }), driver: field.entity(), sound: field.ref('audio') }, lights = { head: { color: '#ffffee', power: 5 } };
  const types = new ComponentTypes([Paint, component('car', { fields: { ...fields, speed: field.number(40), lights: field.map(field.group({ color: field.color(), power: field.number(1) }), lights) } })]);
  const load = (known: ComponentTypes) => {
    const docs = { 'd-carcarcarcarcarc': decodeEntities(text('entities-v1-prefab.json'), known), street: decodeEntities(text('entities-v1.json'), known) };
    return new EntityResolver((id) => docs[id as keyof typeof docs], known).resolve('street');
  };
  it('opens, and is written the same', () => {
    const { entities, issues } = load(types), driver = 'e-unitunitunitunit/e-seatseatseatseat';
    expect(issues).toEqual([]);
    expect(entities).toEqual([
      { path: 'e-unitunitunitunit', name: 'Unit 7', parent: null, order: 1, components: { car: { speed: 50, handling: { grip: 2 }, driver, sound: null, lights: { bar: { color: '#2040ff', power: 9 } } }, paint: { color: '#1040a0' } } },
      { path: driver, name: 'Driver', parent: 'e-unitunitunitunit', order: 3, components: { car: { speed: 1, handling: { grip: 1 }, driver: null, sound: null, lights } } },
      { path: 'e-barebarebarebare', name: 'Light bar', parent: driver, order: 1, components: { car: { speed: 40, handling: { grip: 1 }, driver, sound: null, lights } } },
    ]);
    for (const f of ['entities-v1.json', 'entities-v1-prefab.json']) expect(encodeEntities(decodeEntities(text(f), types), types)).toBe(text(f));
  });
  it('opens in a game whose components have moved on', () => {
    const later = new ComponentTypes([Paint, component('car', { version: 2, fields: { ...fields, topSpeed: field.number(10), lights: field.map(field.group({ color: field.color(), watts: field.number(1) })) }, migrate: { 1: [migration.rename('speed', 'topSpeed'), migration.rename('lights.*.power', 'lights.*.watts')] } })]);
    const { entities, issues } = load(later);
    expect(issues.map((i) => i.kind)).toEqual([]);
    expect(entities[0].components.car).toMatchObject({ topSpeed: 50, handling: { grip: 2 }, lights: { bar: { watts: 9 } } });
  });
  it('is refused when it is newer', () => {
    expect(() => decodeEntities(text('entities-v1.json').replace('entities-v1', 'entities-v2'), types)).toThrow('newer Fresnel');
    expect(() => decodeEntities(text('entities-v1.json').replace('"car": 1', '"car": 9'), types)).toThrow('newer Fresnel');
  });
});

describe('Studio project', () => {
  it('migrates v1 to v2 with every object and model byte', () => {
    const old = importProject(text('project-v1.json'));
    expect(old.scene).toEqual(json('project-v1.json').scene);
    expect(old.scene.nodes.map((n) => n.id)).toEqual(['crate', 'mast', 'mast copy']);
    const written = exportProject(old);
    expect(JSON.parse(written).format).toBe('fresnel-project-v2');
    expect(importProject(written)).toEqual(old);
    expect(importProject(text('project-v2.json'))).toEqual(old);
    expect(exportProject(importProject(written))).toBe(written);
  });
  it('keeps a scene without models in the format it came in', () => {
    expect(exportProject(importProject(text('scene-v1.json')))).toBe(text('scene-v1.json'));
    expect(encodeScene(decodeScene(text('scene-v1.json')))).toBe(text('scene-v1.json'));
  });
  it('refuses a newer project and a newer scene', () => {
    const raw = json('project-v2.json');
    expect(() => importProject(JSON.stringify({ ...raw, format: 'fresnel-project-v3' }))).toThrow('newer Fresnel (version 3)');
    expect(() => importProject(JSON.stringify({ ...raw, scene: { ...raw.scene, version: 2 } }))).toThrow('newer Fresnel (version 2)');
    expect(() => importProject(JSON.stringify({ ...raw, format: 'something-else' }))).toThrow('Unsupported project');
  });
});

it('Material preset: v1 round-trips, v2 is refused', () => {
  const preset = decodeMaterialPreset(text('material-v1.json'));
  expect(preset).toMatchObject({ id: 'Harbour brick', surface: { map: { pattern: 'bricks', scale: 4, seed: 7 } } });
  expect(encodeMaterialPreset(preset)).toBe(text('material-v1.json'));
  expect(() => decodeMaterialPreset(JSON.stringify({ ...preset, format: 'fresnel-material-v2' }))).toThrow('newer Fresnel (version 2)');
});

describe('World', () => {
  const stored = (name: string) => {
    const store = new MemoryWorldStore();
    const all = JSON.parse(gunzipSync(readFileSync(file(name))).toString()) as Record<string, string>;
    for (const [k, v] of Object.entries(all)) store.data.set(k, v);
    return store;
  };
  const manifest = (store: MemoryWorldStore) => JSON.parse(store.data.get('manifest')!) as WorldManifest;
  /** The same world as a later release might store it. */
  const newer = (store: MemoryWorldStore, key = 'manifest') => store.data.set(key, JSON.stringify({ ...manifest(store), format: 'fresnel-world-v2', generation: 9, regions: [] }));

  it.each(['world-v1.store.json.gz', 'world-v1-models.store.json.gz'])('opens, edits and saves %s, touching only the edited tile', async (name) => {
    const store = stored(name);
    const before = new Map(store.data);
    const { doc, report } = (await openWorld(store))!;
    expect(report).toEqual({ recovery: 'none', orphans: 0 });
    expect(new Map(store.data)).toEqual(before);
    for (const key of doc.keys) await loadTile(store, doc, key);
    doc.apply({ kind: 'move', id: 'crate', x: 3, y: 0, z: 3 });
    doc.commit();
    expect((await saveWorld(store, doc)).written).toEqual(['0,0']);
    const again = (await openWorld(store))!.doc;
    for (const key of again.keys) await loadTile(store, again, key);
    expect([...again.tiles].map(([k, t]) => [k, t.nodes])).toEqual([...doc.tiles].map(([k, t]) => [k, t.nodes]));
    expect(again.manifest.assets).toEqual(JSON.parse(before.get('manifest')!).assets);
    const other = manifest(store).tiles.find((e) => e.x || e.z)!;
    const at = `tile:${other.x},${other.z}:${other.rev}`;
    expect(store.data.get(at)).toBe(before.get(at));
  });

  it('refuses a newer world, and leaves it and its unfinished save alone', async () => {
    for (const keys of [['manifest'], ['pending'], ['manifest', 'pending']]) {
      const store = stored('world-v1.store.json.gz');
      for (const k of keys) newer(store, k);
      store.data.set('tile:5,5:unknown', 'a tile only the newer one can read');
      const before = new Map(store.data);
      await expect(openWorld(store)).rejects.toThrow('newer Fresnel (version 2)');
      expect(new Map(store.data)).toEqual(before);
    }
  });

  it('keeps an edit open when a newer version took the world over meanwhile', async () => {
    const store = stored('world-v1.store.json.gz');
    const { doc } = (await openWorld(store))!;
    await loadTile(store, doc, '0,0');
    doc.apply({ kind: 'move', id: 'crate', x: 3, y: 0, z: 3 });
    doc.commit();
    newer(store);
    newer(store, 'pending');
    const before = new Map(store.data);
    await expect(saveWorld(store, doc)).rejects.toThrow('newer Fresnel');
    expect(new Map(store.data)).toEqual(before);
    expect(doc.dirtyKeys()).toEqual(['0,0']);
  });

  it('collects nothing while a newer version’s unsaved edits are stashed beside it', async () => {
    const store = stored('world-v1.store.json.gz');
    const { doc } = (await openWorld(store))!;
    await writeStash(store, doc, 'other', 'test');
    const stash = JSON.parse(store.data.get('stash:other')!);
    stash.manifest.format = 'fresnel-world-v2';
    store.data.set('stash:other', JSON.stringify(stash));
    store.data.set('tile:5,5:newer', '{}');
    expect((await openWorld(store))!.report.orphans).toBe(0);
    expect(store.data.has('tile:5,5:newer')).toBe(true);
    store.data.delete('stash:other');
    expect((await openWorld(store))!.report.orphans).toBe(1);
  });

  it('loses the old world only once the one replacing it is saved', async () => {
    const tiles = [emptyTile(0, 0), emptyTile(1, 0)];
    for (let failAfter = 0; failAfter < 4; failAfter++) {
      const store = stored('world-v1.store.json.gz');
      const name = manifest(store).name;
      store.failAfter = failAfter;
      await expect(createWorld(store, 'Replacement', tiles)).rejects.toThrow('Simulated interruption');
      const { doc } = (await openWorld(store))!;
      expect(doc.manifest.name).toBe(name);
      for (const key of doc.keys) await loadTile(store, doc, key);
      expect(doc.loaded('0,0')!.nodes).toHaveLength(2);
    }
    const store = stored('world-v1-models.store.json.gz');
    newer(store);
    await createWorld(store, 'Replacement', tiles);
    expect([...store.data.keys()].filter((k) => !/^(manifest|tile:[01],0:\w+)$/.test(k))).toEqual([]);
    expect((await openWorld(store))!.doc.manifest).toMatchObject({ name: 'Replacement', generation: 1 });
  });
});

describe('World archive', () => {
  const blob = (name: string) => new Blob([readFileSync(file(name))]);
  it.each([1, 2])('v%i imports, exports in the same version and imports again', async (version) => {
    const source = blob(`world-archive-v${version}.fworld`);
    const store = new MemoryWorldStore();
    const report = await importWorld(source, store);
    expect(report).toMatchObject({ tiles: 2, assets: version - 1 });
    const { doc } = (await openWorld(store))!;
    expect(doc.manifest).toMatchObject({ name: 'Archive ' + version, origin: { name: 'Archive ' + version } });
    const out = await exportWorld(store, doc.snapshot(), { compress: false });
    expect(JSON.parse((await out.blob.text()).split('\n')[0]).version).toBe(version);
    const copy = new MemoryWorldStore();
    await importWorld(out.blob, copy);
    const blobs = (s: MemoryWorldStore) => [...s.data].filter(([k]) => /^(tile|asset):/.test(k)).sort();
    expect(blobs(copy)).toEqual(blobs(store));
  });
  it('refuses a newer one before writing anything', async () => {
    const store = new MemoryWorldStore();
    await importWorld(blob('world-archive-v1.fworld'), store);
    const plain = await (await exportWorld(store, (await openWorld(store))!.doc.snapshot(), { compress: false })).blob.text();
    const next = new Blob([plain.replace('"version":1', '"version":' + (ARCHIVE_VERSION + 1))]);
    const empty = new MemoryWorldStore();
    await expect(inspectArchive(next)).rejects.toThrow('newer Fresnel');
    await expect(importWorld(next, empty)).rejects.toThrow('newer Fresnel');
    expect(empty.data.size).toBe(0);
  });
});

describe('Director campaign', () => {
  const source = text('director-v1.fdirector');
  it('v1 opens, publishes the same and keeps its progress', () => {
    const { project, streets } = readBundle(source);
    expect(project.missions[0].sound!.cues[0].voice!.name).toBe('take');
    expect(publishBundle(project, streets)).toBe(source);
    const progress = readDirectorProgress(project, text('director-progress-v1.json'));
    expect(JSON.stringify(progress)).toBe(text('director-progress-v1.json'));
    expect(directorProgressKey(readDirector(JSON.stringify(project)), 'import')).toBe(directorProgressKey(project, 'import'));
  });
  it('a newer campaign, project or map in one is refused', () => {
    const raw = JSON.parse(source);
    expect(() => readBundle(JSON.stringify({ ...raw, version: 2 }))).toThrow('newer Fresnel (version 2)');
    expect(() => readBundle(JSON.stringify({ ...raw, project: { ...raw.project, version: 2 } }))).toThrow('newer Fresnel (version 2)');
    expect(() => readBundle(JSON.stringify({ ...raw, map: { ...raw.map, version: 2 } }))).toThrow('map version 2');
  });
});

describe('Curbside map', () => {
  const source = text('curbside-map-v1.json');
  it('v1 plays, and the editor hands back what it was given', () => {
    const map = readMap(source);
    expect(readMap(encodeMap(map))).toEqual(map);
    const doc = new CurbsideDocument(source);
    expect(doc.export()).toBe(source);
    doc.edit((m) => void (m.name = 'Renamed'));
    expect(JSON.parse(doc.export())).toEqual({ ...JSON.parse(source), pads: [], piers: [], boats: [], slips: [], name: 'Renamed' });
    doc.history(false);
    expect(doc.export()).toBe(source);
  });
  it('v2 is refused with the reason, and Studio home still exports it', () => {
    const next = JSON.stringify({ ...JSON.parse(source), version: 2 });
    expect(() => readMap(next)).toThrow('map version 2');
    const s = new Memory();
    expect(keepOriginal(s, 'studio:curbside:1:city', next)).toBe('studio:curbside:1:city.unreadable');
    expect(curbsideProjects(s)[0]).toMatchObject({ name: 'The City', file: { text: next } });
    expect(curbsideProjects(s)[0].play).toBeUndefined();
  });
});

describe('Curbside progress and wallet', () => {
  it('pays an early save’s separate wallets into the shared one', () => {
    const s = new Memory(json('curbside-saves-v1-early.json'));
    const city = loadCurbsideSave(s, 'city');
    expect(city).toMatchObject({ cash: 1500, packages: [2, 4], missions: ['city'], best: { free: 0 }, opening: true });
    expect(city.unlocks).toEqual(expect.arrayContaining(['scanner', 'armour']));
    expect(loadCurbsideSave(s, 'lowkey')).toMatchObject({ cash: 1500, missions: ['lowkey'] });
    storeCurbsideSave(city, s, 'city');
    expect(loadCurbsideSave(s, 'city')).toEqual(city);
  });

  it('gives back exactly what a full save held', () => {
    const s = new Memory(json('curbside-saves-v1.json'));
    const before = { ...s.all };
    for (const map of ['city', 'testlake']) storeCurbsideSave(loadCurbsideSave(s, map), s, map);
    // Unlocks are a set: their order carries nothing.
    const read = (v: string) => JSON.parse(v, (k, x) => (k === 'unlocks' ? [...x].sort() : x));
    for (const [k, v] of Object.entries(before)) expect(read(s.getItem(k)!), k).toEqual(read(v));
  });

  it('plays a newer save and hands back everything it added', () => {
    const s = new Memory(json('curbside-saves-v1.json'));
    const later = (key: string, change: (d: any) => void) => {
      const d = JSON.parse(s.getItem(key)!);
      d.v = 2;
      change(d);
      s.setItem(key, JSON.stringify(d));
    };
    later('curbside.save', (d) => {
      d.boats = { tug: 1 };
      d.stats.distance = 12.5;
      d.exports.bonus = 3;
      d.taxi.licence = 'gold';
      d.medals.harbour = 'platinum';
    });
    later(SHARED_KEY, (d) => {
      d.unlocks.push('jetpack');
      d.bank = 90;
      d.cred.prestige = 2;
      d.cred.perks.divers = 4;
    });
    const save = loadCurbsideSave(s, 'city');
    expect(save.unlocks).not.toContain('jetpack');
    save.cash += 100;
    save.unlocks.push('spraycard');
    storeCurbsideSave(save, s, 'city');
    const city = JSON.parse(s.getItem('curbside.save')!);
    expect(city).toMatchObject({ v: 2, boats: { tug: 1 }, stats: { distance: 12.5 }, exports: { bonus: 3 }, taxi: { licence: 'gold' }, medals: { harbour: 'platinum', ring: 'silver' } });
    const wallet = JSON.parse(s.getItem(SHARED_KEY)!);
    expect(wallet).toMatchObject({ v: 2, cash: 4803, bank: 90, cred: { prestige: 2, perks: { divers: 4, tough: 1 } } });
    expect(new Set(wallet.unlocks)).toEqual(new Set(['armour', 'scanner', 'spraycard', 'jetpack']));
    // A backup still holds all of it, for the version that can restore it.
    const backup = exportProfile(s);
    expect(JSON.parse(backup).saves[SHARED_KEY]).toEqual(wallet);
    const other = new Memory();
    expect(() => importProfile(other, backup)).toThrow('newer Curbside (version 2)');
    expect(other.data.size).toBe(0);
  });

  it('gives the game’s own store this map’s packages, and everything the player owns', () => {
    const s = new Memory(json('curbside-saves-v1.json'));
    // What the store holds after a drive in the city, on the way to a map with packages of its own.
    const held = {
      cash: 500, totalCred: 0, bestCred: 9000, foundPackages: [0, 1, 7], passedJobs: ['s1-wrongstop'], passedFrenzies: ['fz-drift'],
      exportsDone: ['taxi-any-1'], ownedUpgrades: ['spraycard', 'sideModes'], gangRespect: { saints: 9 },
    };
    const city = loadCurbsideSave(s, 'city');
    expect(progressFor(city, held)).toMatchObject({ cash: 4703, totalCred: 900, bestCred: 9000, foundPackages: city.packages, ownedUpgrades: ['armour', 'spraycard', 'scanner'], gangRespect: city.respect });
    expect(progressFor(city, held).passedJobs).toEqual(expect.arrayContaining([...city.missions, 's1-wrongstop']));
    // A map never visited has none, whatever the last one had.
    expect(progressFor(loadCurbsideSave(s, 'northridge'), held)).toMatchObject({ cash: 4703, foundPackages: [], exportsDone: [] });
  });

  it('doesn’t take the empty wallet of a first visit for progress', () => {
    const s = new Memory();
    loadCurbsideSave(s, 'city');
    expect([...s.data.keys()]).toEqual([SHARED_KEY]);
    expect(hasCurbsideSave(s, 'city')).toBe(false);
    for (const wallet of [{ cash: 5 }, { unlocks: ['armour'] }, { cred: { total: 1, picked: 0, perks: {} } }])
      expect(hasCurbsideSave(new Memory({ [SHARED_KEY]: JSON.stringify({ v: 1, cash: 0, unlocks: [], ...wallet }) }), 'city')).toBe(true);
    storeCurbsideSave(loadCurbsideSave(s, 'lowkey'), s, 'lowkey');
    expect(hasCurbsideSave(s, 'city')).toBe(true);
  });

  it('keeps a damaged wallet, twice over, before starting another', () => {
    const s = new Memory({ ...json('curbside-saves-v1.json'), [SHARED_KEY]: '{"v":1,"ca' });
    expect(loadCurbsideSave(s, 'city').cash).toBe(4703);
    expect(s.getItem(SHARED_KEY + '.corrupt')).toBe('{"v":1,"ca');
    s.setItem(SHARED_KEY, '"gone"');
    loadCurbsideSave(s, 'city');
    expect([s.getItem(SHARED_KEY + '.corrupt'), s.getItem(SHARED_KEY + '.corrupt.2')]).toEqual(['{"v":1,"ca', '"gone"']);
  });

  it.each(['{"v":1,', '[{"v":3}]', '"gone"'])('keeps progress it can’t read (%s) before starting another', (bad) => {
    const s = new Memory({ ...json('curbside-saves-v1.json'), 'curbside.save': bad });
    storeCurbsideSave(loadCurbsideSave(s, 'city'), s, 'city');
    expect(s.getItem('curbside.save.corrupt')).toBe(bad);
    expect(loadCurbsideSave(s, 'city')).toMatchObject({ cash: 4703, packages: [] });
  });

  it('keeps After Hours records from a version with more routes, before the next win replaces them', () => {
    const rows = JSON.parse(json('curbside-saves-v1.json')[nightSaveKey]);
    const known = new Memory({ [nightSaveKey]: JSON.stringify(rows) });
    expect(new NightCircuit(known).records).toEqual([expect.objectContaining({ time: 48.2, stars: 3 })]);
    const source = JSON.stringify([...rows, ...rows, ...rows, ...rows]);
    const s = new Memory({ [nightSaveKey]: source });
    const night = new NightCircuit(s);
    win(night);
    expect(s.getItem(nightSaveKey + '.unreadable')).toBe(source);
    win(new NightCircuit(known));
    expect([...known.data.keys()]).toEqual([nightSaveKey]);
  });
  function win(night: NightCircuit) {
    expect(night.start(0, 1, 'car')).toBe(true);
    let result: unknown;
    for (const [x, z] of night.mission.gates) result = night.step(1, x, z, 60, 1, 'car', true, false);
    expect(result).toBe('won');
  }
});

describe('Curbside backup file', () => {
  it('v1 restores everything it held', () => {
    const s = new Memory();
    importProfile(s, text('curbside-profile-v1.json'));
    expect(loadCurbsideSave(s, 'city')).toMatchObject({ cash: 4703, packages: [1, 3, 8] });
    const saves = json('curbside-profile-v1.json').saves;
    for (const [key, value] of Object.entries(saves)) if (value) expect(JSON.parse(s.getItem(key)!), key).toMatchObject(value);
  });
  it('v2 is refused and changes nothing', () => {
    const s = new Memory(json('curbside-saves-v1.json'));
    const before = { ...s.all };
    expect(() => importProfile(s, JSON.stringify({ ...json('curbside-profile-v1.json'), version: 2 }))).toThrow('newer Curbside (version 2)');
    expect(s.all).toEqual(before);
  });
});

describe('SaveStore', () => {
  const key = 'fresnel-curbside-v5';
  const old = json('curbside-saves-v1.json')[key] as string;
  const defaults = { cash: 0, stamps: [] as string[] };
  it('opens the save an earlier release wrote, with the fields this one doesn’t know', () => {
    const s = new Memory({ [key]: old });
    new SaveStore(key, 5, defaults, s).save({ cash: 9 });
    expect(JSON.parse(s.getItem(key)!)).toEqual({ v: 5, data: { ...JSON.parse(old).data, cash: 9 } });
    expect([...s.data.keys()]).toEqual([key]);
  });
  it('keeps the original when it migrates', () => {
    const s = new Memory({ [key]: old });
    const next = new SaveStore(key, 6, { wallet: 0 }, { storage: s, migrate: (d, from) => (from === 5 ? { wallet: d.cash as number } : null) });
    expect(next.data).toEqual({ wallet: 4703 });
    expect(s.getItem(key + '.v5')).toBe(old);
  });
  it('goes on keeping a copy it could pick up only in part', () => {
    const own = JSON.stringify({ v: 5, data: { cash: { usd: 40 }, stamps: ['pier'] } });
    const s = new Memory({ [key]: JSON.stringify({ v: 6, data: {} }), [key + '.v5']: own });
    expect(new SaveStore(key, 5, defaults, s).data).toEqual({ cash: 0, stamps: ['pier'] });
    expect(s.getItem(key + '.v5')).toBe(own);
  });
  it('sets a newer save aside even when the player starts over', () => {
    const newer = JSON.stringify({ v: 6, data: { wallet: 1 } });
    const s = new Memory({ [key]: newer });
    new SaveStore(key, 5, defaults, s).reset();
    expect(s.all).toEqual({ [key + '.v6']: newer });
  });
  it('keeps a save with a field of the wrong kind before writing it without', () => {
    const odd = JSON.stringify({ v: 5, data: { cash: { usd: 40 }, stamps: ['pier'] } });
    const s = new Memory({ [key]: odd });
    const store = new SaveStore(key, 5, defaults, s);
    expect(store.data).toEqual({ cash: 0, stamps: ['pier'] });
    expect([...s.data.keys()]).toEqual([key]);
    store.save({ cash: 1 });
    store.save({ cash: 2 });
    expect(s.getItem(key + '.corrupt')).toBe(odd);
    expect(s.data.size).toBe(2);
    s.setItem(key, 'nonsense');
    new SaveStore(key, 5, defaults, s).save({ cash: 3 });
    expect([s.getItem(key + '.corrupt'), s.getItem(key + '.corrupt.2')]).toEqual([odd, 'nonsense']);
  });
});

describe('Music score', () => {
  it.each(['music-score-v1.json', 'music-mood-v1.json'])('%s round-trips', (name) => {
    expect(JSON.stringify(readMusic(text(name)))).toBe(text(name));
  });
  it('is refused from a newer version, alone or in a scene', () => {
    const score = { ...json('music-score-v1.json'), version: 2 };
    expect(() => readMusic(JSON.stringify(score))).toThrow('newer Fresnel (version 2)');
    expect(() => decodeScene(JSON.stringify({ ...json('scene-v1.json'), music: score }))).toThrow('newer Fresnel (version 2)');
    expect(JSON.stringify(readMusic(JSON.stringify({ ...score, version: 1 })))).toContain('"version":1');
  });
});

describe('TETHER saves', () => {
  const saves = json('tether-saves-v1.json') as Record<string, string>;
  const flight = 'tethered.flight.1';
  /** A finished match, as far as the record book looks. */
  const match = () => ({ over: true, winner: 0, map: { id: 'terminal', name: 'Terminal' }, players: [{ team: 0, kills: 3, deaths: 1 }] }) as never;
  const browser = (init: Record<string, string>) => {
    const s = new Memory(init);
    vi.stubGlobal('localStorage', s);
    return s;
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    resetTuning();
  });

  it('adds to a stored record without losing any of it', () => {
    const s = new Memory({ [flight]: JSON.stringify({ ...JSON.parse(saves[flight]), callsign: 'from a newer version' }) });
    new Career(s).record(match(), 0);
    expect(JSON.parse(s.getItem(flight)!)).toMatchObject({ sorties: 13, wins: 8, kills: 67, sectors: { terminal: 3, foundry: -3 }, callsign: 'from a newer version' });
    expect([...s.data.keys()]).toEqual([flight]);
  });
  it('reads what 0.32 added to the record: points, looks and orders', () => {
    const raw = saves[flight + ' (0.32)'];
    const career = new Career(new Memory({ [flight]: raw }));
    expect(career.book).toEqual(JSON.parse(raw));
    expect(career.certPoints).toBe(3);
  });
  it('goes on with a stored war, and keeps a newer one before writing over it', () => {
    const key = 'tether.campaign.v1';
    const s = browser({ [key]: saves[key] });
    const war = loadCampaign();
    expect(war).toEqual(JSON.parse(saves[key]));
    saveCampaign(war);
    expect(JSON.parse(s.getItem(key)!)).toEqual(war);
    expect(s.data.size).toBe(1);
    for (const raw of [JSON.stringify({ version: 2, fronts: [] }), '{"version":1,"own']) {
      const t = browser({ [key]: raw });
      expect(loadCampaign().turn).toBe(1);
      expect(t.getItem(key)).toBe(raw);
      saveCampaign(loadCampaign());
      expect(t.getItem(key + '.unreadable')).toBe(raw);
      expect(loadCampaign().turn).toBe(1);
    }
  });
  it('keeps a record it can’t read before the first result is written', () => {
    const newer = JSON.stringify({ version: 2, seasons: [{ xp: 5000 }] });
    const s = new Memory({ [flight]: newer });
    const career = new Career(s);
    expect([...s.data]).toEqual([[flight, newer]]);
    career.record(match(), 0);
    career.record(match(), 0);
    expect(s.getItem(flight + '.unreadable')).toBe(newer);
    expect(JSON.parse(s.getItem(flight)!).sorties).toBe(2);
    expect(s.data.size).toBe(2);
  });

  it('opens stored maps and gives each back as it was', () => {
    const s = browser({ [STORAGE_KEY]: saves[STORAGE_KEY] });
    const { maps, bad } = loadStoredMaps();
    expect(bad).toEqual([]);
    storeMap(maps['custom:relay-yard']);
    expect(JSON.parse(s.getItem(STORAGE_KEY)!)).toEqual(JSON.parse(saves[STORAGE_KEY]));
    expect(mapToData(parseMap(JSON.parse(saves[STORAGE_KEY])['custom:relay-yard']))).toEqual(JSON.parse(saves[STORAGE_KEY])['custom:relay-yard']);
  });
  it('skips a newer map, leaves it stored, and keeps it when its name is reused', () => {
    const [map] = Object.values(JSON.parse(saves[STORAGE_KEY])) as any[];
    const newer = { ...map, version: 2, id: 'custom:next', gravity: 0.4 };
    const s = browser({ [STORAGE_KEY]: JSON.stringify({ 'custom:next': newer }) });
    expect(loadStoredMaps().bad[0]).toContain('newer TETHER (version 2)');
    storeMap(parseMap(map));
    expect(JSON.parse(s.getItem(STORAGE_KEY)!)['custom:next']).toEqual(newer);
    storeMap(parseMap({ ...map, id: 'custom:next' }));
    expect(JSON.parse(s.getItem(STORAGE_KEY + '.custom:next.unreadable')!)).toEqual(newer);
    expect(tetherProjects(s).filter((p) => p.file && !p.edit).map((p) => p.file!.text)).toEqual([JSON.stringify(newer)]);
  });
  it('keeps a map list it can’t read before saving a map', () => {
    const s = browser({ [STORAGE_KEY]: '[1]' });
    storeMap(parseMap(Object.values(JSON.parse(saves[STORAGE_KEY]))[0]));
    expect(keptCopies(s, STORAGE_KEY, 'x')[0].file!.text).toBe('[1]');
  });

  it('restores the designer’s session', () => {
    const s = new Memory({ session: saves['tethered.editor.autosave'] });
    expect(restoreAutosave('session', s)).toMatchObject({ savedId: 'custom:relay-yard', dirty: true, doc: { name: 'Relay Yard' } });
    expect(s.data.size).toBe(1);
  });
  it('keeps every session the designer can’t open', () => {
    const s = new Memory();
    for (const bad of ['{"doc":', '{"doc":3}', '{"doc":3}']) {
      s.setItem('session', bad);
      expect(restoreAutosave('session', s)).toBeNull();
    }
    expect(s.all).toEqual({ session: '{"doc":3}', 'session.unreadable': '{"doc":', 'session.unreadable.2': '{"doc":3}' });
    expect(keptCopies(s, 'session', 'x')).toHaveLength(2);
  });

  it('reads tuning and presets, and keeps presets it can’t read', () => {
    const s = new Memory(saves) as unknown as Storage & Memory;
    expect(applyStoredTuning(s)).toEqual(JSON.parse(saves['tethered.tuning']));
    const presets = loadPresets(s);
    expect(presets).toEqual(JSON.parse(saves['tethered.tuning.presets']));
    savePresets(presets, s);
    expect(s.data.size).toBe(Object.keys(saves).length);
    s.setItem('tethered.tuning.presets', '{"Heavy"');
    savePresets({}, s);
    expect(s.getItem('tethered.tuning.presets.unreadable')).toBe('{"Heavy"');
  });

  it('never loses a pilot’s key to a record it doesn’t recognise', () => {
    const raw = saves['tether.pilot.1.wss://play.example.org'];
    expect(readPilotLogin(raw)).toEqual(JSON.parse(raw));
    const { key, profile } = JSON.parse(raw);
    expect(readPilotLogin(JSON.stringify({ key, profile: { ...profile, callsign: 'New Style 7' }, clan: 'K' }))).toEqual({ key, profile: undefined, clan: 'K' });
    for (const bad of [null, '', '{"key"', '{"key":"short"}', '[]']) expect(readPilotLogin(bad)).toBeNull();
  });
});

describe('Studio mission', () => {
  const open = async () => {
    const s = workspaceStore(new MemoryProjectBackend());
    return s.add(await readProjectArchive(new Blob([readFileSync(file('studio-mission-v1.fresnel.zip'))]), { kinds: s.kinds }));
  };
  it('opens with its scene, scores and recording, and goes on from a checkpoint of then', async () => {
    const p = await open();
    const [id] = Object.entries(p.manifest.documents).find(([, d]) => d.kind === missionKind.kind)!;
    const { mission } = await readMission(p, id);
    expect(mission).toMatchObject({ title: 'Last signal', goals: [{ kind: 'walk' }, { kind: 'walk' }], sound: { cues: [{ voice: { name: 'Ping' } }, {}] } });
    const game = JSON.parse((await prepareGame(p.contents())).json).mission;
    // The game's own version decides whether a checkpoint fits; the player's progress in it has to be readable.
    const run = new Session({ ...game, revision: 'fixture' }, { x: 0, y: 0, z: 5, vy: 0, yaw: 0, pitch: 0 });
    expect(run.restore(text('studio-checkpoint-v1.json'))).toBe(true);
    expect(run.checkpoint()).toBe(JSON.stringify(json('studio-checkpoint-v1.json')));
    expect(run.run.index).toBe(1);
  });
  it('refuses a newer one', async () => {
    const p = await open();
    const [id] = Object.entries(p.manifest.documents).find(([, d]) => d.kind === missionKind.kind)!;
    const data = await p.read<Record<string, unknown>>(id);
    expect(() => missionKind.check({ ...data, version: 2 })).toThrow('newer Fresnel (version 2)');
  });
});

describe('Studio extension', () => {
  it('opens with its settings, and refuses a newer one', () => {
    const { extension, settings } = json('studio-extension-v1.json');
    const e = readExtension(JSON.stringify(extension));
    expect(e.apply(e.read(settings))).toMatchObject({ base: 'web', seconds: 35, subtitle: 'High noon', accent: '#ffc55e' });
    expect(() => readExtension(JSON.stringify({ ...extension, api: 2 }))).toThrow(/API 1/);
    expect(() => e.read({ ...settings, version: 2 })).toThrow('newer Fresnel (version 2)');
  });
});
