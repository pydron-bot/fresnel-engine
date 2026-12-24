import { describe, expect, it } from 'vitest';
import { canonicalJson, sameJson } from '../src/experimental/canonicalJson';
import { box, type SceneDocument } from '../src/experimental/scene';
import {
  fileNameFor,
  findProjectRefs,
  isBroken,
  mapProjectRefs,
  mergeProjects,
  newManifest,
  parseProjectRef,
  pathProblem,
  projectRef,
  readProjectManifest,
  writeProjectManifest,
  type ProjectManifest,
} from '../src/experimental/projectManifest';
import { MemoryProjectBackend, ProjectStore, projectBase, type GameProject } from '../src/experimental/projectStore';
import { score, windmill } from './helpers/projects';

const scene = (...ids: string[]): SceneDocument => ({ version: 1, nodes: ids.map(box) });
const track = score('Night Ferry');
const store = (backend = new MemoryProjectBackend()) => new ProjectStore(backend, { dependencies: { curbside: { version: '1.2.0', name: (kind, id) => (kind === 'curbside-map' && id === 'city' ? 'The City' : undefined) } } });
const ids = (p: GameProject) => Object.fromEntries(Object.entries(p.manifest.documents).map(([id, d]) => [d.name, id]));

describe('canonical JSON', () => {
  it('is the same whatever order the fields were set in, and reads back whole', () => {
    const a = { b: 1, a: [3, 2, { z: null, y: 'é"\n' }], long: Array.from({ length: 40 }, (_, i) => i / 3), nested: { deep: [[1, 2], [3, 4]] } };
    const b = { nested: { deep: [[1, 2], [3, 4]] }, long: [...a.long], a: [3, 2, { y: 'é"\n', z: null }], b: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(JSON.parse(canonicalJson(a))).toEqual(a);
    expect(sameJson(a, b)).toBe(true);
    expect(sameJson(a, { ...b, b: 2 })).toBe(false);
    expect(sameJson({ a: undefined }, {})).toBe(true);
  });
  it('changes one line for one moved object', () => {
    const props = Array.from({ length: 50 }, (_, i) => ({ kind: 'bench', x: i, z: -i, rot: 0 }));
    const before = canonicalJson({ name: 'City', props }).split('\n');
    props[20].x = 777;
    const after = canonicalJson({ name: 'City', props }).split('\n');
    expect(after.filter((l, i) => l !== before[i])).toEqual(['    { "kind": "bench", "rot": 0, "x": 777, "z": -20 },']);
  });
  it('refuses data nested deep enough to break its readers, and leaves an odd key a key', () => {
    let deep: unknown = 1;
    for (let i = 0; i < 5000; i++) deep = [deep, [deep === 1]];
    expect(() => canonicalJson(deep)).toThrow('Nested too deeply');
    expect(canonicalJson(JSON.parse('{"__proto__":{"a":1}}'))).toBe('{ "__proto__": { "a": 1 } }\n');
  });
});

describe('references', () => {
  const id = 'd-abcdefghijkmnpqr';
  it('are found, with where they are, and rewritten in place', () => {
    const data = { music: projectRef('music', id), missions: [{ sound: { intro: 'ref:music:curbside/title' } }], note: 'ref: not one', path: '../ref:music:x' };
    expect(findProjectRefs(data)).toEqual([
      { ref: `ref:music:${id}`, at: 'music' },
      { ref: 'ref:music:curbside/title', at: 'missions[0].sound.intro' },
    ]);
    expect(parseProjectRef('ref:music:curbside/title')).toEqual({ kind: 'music', id: 'curbside/title', dependency: 'curbside', name: 'title' });
    expect(parseProjectRef('ref:music:../../etc')).toBeNull();
    expect(mapProjectRefs(data, (_, at) => (at === 'music' ? undefined : 'x'))).toEqual({ missions: [{ sound: { intro: 'x' } }], note: 'ref: not one', path: '../ref:music:x' });
  });
  it('say which state they are in, and survive renames and moves', async () => {
    const p = await store().create('Game');
    let music = '',
      map = '';
    await p.commit('Start', async (d) => {
      music = await d.add('music', 'Night Ferry', track);
      map = await d.add('scene', 'Harbour', { ...scene('crate'), music: projectRef('music', music) });
      d.set({ entry: projectRef('curbside-map', 'curbside/city') });
    });
    const states = async () => (await p.references()).map((r) => [r.at, r.state, r.name]);
    expect(await states()).toEqual([
      ['entry', 'unavailable', 'The City'],
      ['music', 'ok', 'Night Ferry'],
    ]);
    await p.commit('Needs Curbside', (d) => d.needs('curbside'));
    await p.commit('Rename', (d) => {
      d.rename(music, 'Last Ferry');
      d.move(music, 'Music/Harbour');
    });
    expect(p.manifest.documents[music].path).toBe('Music/Harbour/Last Ferry.music.json');
    expect(p.manifest.dependencies).toEqual({ curbside: '1.2.0' });
    expect(await states()).toEqual([
      ['entry', 'external', 'The City'],
      ['music', 'ok', 'Last Ferry'],
    ]);
    // Taken out: the scene still says what it wants, by its last name.
    await p.commit('Remove', (d) => d.remove(music));
    expect(await states()).toContainEqual(['music', 'missing', 'Last Ferry']);
    expect(p.manifest.missing).toEqual({ [music]: { kind: 'music', name: 'Last Ferry' } });
    // Three ways to mend it: bring it back, point at another, take the reference out.
    await p.commit('Bring back', async (d) => void (await d.bringBack(music)));
    expect((await p.references()).filter(isBroken)).toEqual([]);
    expect(await p.read(music)).toEqual(track);
    await p.commit('Remove again', (d) => d.remove(music));
    let other = '';
    await p.commit('Another', async (d) => {
      other = await d.add('music', 'Dawn', { ...track, name: 'Dawn' });
      await d.repoint(map, projectRef('music', music), projectRef('music', other));
    });
    expect(await states()).toContainEqual(['music', 'ok', 'Dawn']);
    expect(p.manifest.missing).toEqual({});
    await p.commit('None', (d) => d.repoint(map, projectRef('music', other), undefined));
    expect(await p.read(map)).toEqual(scene('crate'));
    // A wrong kind is not the same as none.
    await p.commit('Wrong', (d) => d.write(map, { ...scene('crate'), music: projectRef('music', map) }));
    expect(await states()).toContainEqual(['music', 'wrong-kind', 'Harbour']);
  });
});

describe('names and paths', () => {
  it.each(['../a', '/etc/passwd', 'C:/x', 'a\\b', 'a//b', './a', 'a/..', '.git/config', 'Scenes/.hidden', 'con.json', 'a/NUL', 'x:y', 'a\u0000', 'end.', ' a', 'x'.repeat(300), 'e\u0301'])('refuses %j', (p) =>
    expect(pathProblem(p)).toBeTruthy(),
  );
  it('makes a file name of anything', () => {
    for (const name of ['../../x', 'CON', 'a/b:c*', '...', 'Straße 7', '港', 'v1.2 "final"', ' '.repeat(3)]) expect(pathProblem(`Scenes/${fileNameFor(name)}.scene.json`), name).toBeNull();
    expect(fileNameFor('v1.2: City')).toBe('v1-2 City');
  });
});

describe('manifest', () => {
  const edit = (change: (m: any) => void) => {
    const m = JSON.parse(writeProjectManifest(newManifest('Game')));
    m.documents['d-abcdefghijkmnpqr'] = { kind: 'scene', name: 'A', path: 'Scenes/A.scene.json', hash: '0'.repeat(64) };
    change(m);
    return JSON.stringify(m);
  };
  it('round-trips, sorted', () => {
    const text = canonicalJson(JSON.parse(edit(() => {})));
    expect(writeProjectManifest(readProjectManifest(text))).toBe(text);
    expect(Object.keys(JSON.parse(text))).toEqual(Object.keys(JSON.parse(text)).sort());
  });
  it.each<[string, (m: any) => void, string]>([
    ['a newer format', (m) => (m.format = 'fresnel-manifest-v2'), 'newer Fresnel (version 2)'],
    ['something else', (m) => (m.format = 'x'), 'not a Fresnel project'],
    ['a scene project', (m) => (m.format = 'fresnel-project-v2'), 'a single scene'],
    ['a newer engine', (m) => (m.engine.min = '99.0.0'), 'needs Fresnel 99.0.0'],
    ['a path outside', (m) => (m.documents['d-abcdefghijkmnpqr'].path = '../../x'), 'points outside'],
    ['the cache folder', (m) => (m.documents['d-abcdefghijkmnpqr'].path = '.fresnel/x.json'), 'hidden'],
    ['one file twice', (m) => (m.documents['d-bbcdefghijkmnpqr'] = { ...m.documents['d-abcdefghijkmnpqr'], path: 'scenes/a.scene.json' }), 'same file on some computers'],
    ['a file used as a folder', (m) => (m.documents['d-bbcdefghijkmnpqr'] = { ...m.documents['d-abcdefghijkmnpqr'], path: 'Scenes/A.scene.json/B.json' }), 'inside it'],
    ['the manifest as a document', (m) => (m.documents['d-abcdefghijkmnpqr'].path = 'Project.fresnel'), 'same file'],
    ['an odd ID', (m) => (m.documents['__proto__x'] = m.documents['d-abcdefghijkmnpqr']), 'not a valid ID'],
    ['present and missing', (m) => (m.missing['d-abcdefghijkmnpqr'] = { kind: 'scene', name: 'A' }), 'as missing and as present'],
    ['a field it does not know', (m) => (m.onload = 'x'), '"onload"'],
    ['a huge asset', (m) => (m.assets['a-abcdefghijkmnpqr'] = { kind: 'model', name: 'B', path: 'B.glb', hash: '1'.repeat(64), bytes: 1e12 }), 'larger than'],
  ])('refuses %s', (_, change, message) => expect(() => readProjectManifest(edit(change))).toThrow(message));
  it('refuses an ID that is there twice, which JSON itself would hide', () => {
    const m = edit(() => {});
    const entry = '"d-abcdefghijkmnpqr":';
    expect(() => readProjectManifest(m.replace(entry, `${entry}${JSON.stringify(JSON.parse(m).documents['d-abcdefghijkmnpqr'])},${entry}`))).toThrow('used twice');
  });
});

describe('merging', () => {
  const doc = (name: string, hash: string) => ({ kind: 'scene', name, path: `Scenes/${name}.scene.json`, hash: hash.repeat(64) });
  const [A, B, C] = ['d-aaaaaaaaaaaaaaaa', 'd-bbbbbbbbbbbbbbbb', 'd-cccccccccccccccc'];
  const base = (): ProjectManifest => ({ ...newManifest('Game'), documents: { [A]: doc('A', '0'), [B]: doc('B', '0') } });
  const merge = (mine: (m: ProjectManifest) => void, theirs: (m: ProjectManifest) => void) => {
    const b = base();
    const [m, t] = [structuredClone(b), structuredClone(b)];
    mine(m);
    theirs(t);
    const out = mergeProjects(b, m, t);
    readProjectManifest(JSON.stringify(out.manifest));
    return out;
  };
  it('numbers extensionless files inside their original folder', () => {
    const r = merge((m) => (m.documents[A].path = 'Other/README'), (t) => (t.documents[B].path = 'Other/README'));
    expect(r.manifest.documents[A].path).toBe('Other/README 2');
  });
  it('takes each side’s changes when they are to different things', () => {
    const r = merge(
      (m) => {
        m.documents[A].hash = '1'.repeat(64);
        m.name = 'Mine';
        m.documents[C] = doc('C', '2');
      },
      (t) => {
        t.documents[A] = { ...t.documents[A], name: 'Renamed', path: 'Scenes/Renamed.scene.json' };
        delete t.documents[B];
      },
    );
    expect(r).toMatchObject({ conflicts: [], notes: [] });
    expect(r.manifest).toMatchObject({ name: 'Mine', documents: { [A]: { name: 'Renamed', hash: '1'.repeat(64) }, [C]: { name: 'C' } } });
    expect(r.manifest.documents).not.toHaveProperty(B);
  });
  it('keeps both versions of what both changed', () => {
    const r = merge(
      (m) => (m.documents[A].hash = '1'.repeat(64)),
      (t) => (t.documents[A].hash = '2'.repeat(64)),
    );
    const [{ id, copy }] = r.conflicts;
    expect(id).toBe(A);
    expect(r.manifest.documents[A].hash).toBe('2'.repeat(64));
    expect(r.manifest.documents[copy]).toMatchObject({ hash: '1'.repeat(64), copyOf: A, name: 'A (other version)', path: 'Scenes/A (other version).scene.json' });
  });
  it('keeps what one deleted and the other changed, whichever way round', () => {
    const del = (m: ProjectManifest) => void delete m.documents[A];
    const change = (m: ProjectManifest) => void (m.documents[A].hash = '1'.repeat(64));
    for (const [m, t] of [[del, change], [change, del]] as const) {
      const r = merge(m, t);
      expect(r.manifest.documents[A].hash).toBe('1'.repeat(64));
      expect(r.notes[0]).toContain('It was kept');
    }
  });
  it('gives two new documents of the same name a file each', () => {
    const r = merge(
      (m) => (m.documents[C] = doc('New', '1')),
      (t) => (t.documents['d-dddddddddddddddd'] = doc('New', '2')),
    );
    expect(Object.values(r.manifest.documents).map((d) => d.path)).toEqual(expect.arrayContaining(['Scenes/New.scene.json', 'Scenes/New 2.scene.json']));
  });
  it('is not fooled by the same ID added differently on both sides', () => {
    const r = merge(
      (m) => (m.documents[C] = doc('C', '1')),
      (t) => (t.documents[C] = doc('C', '2')),
    );
    expect(r.conflicts).toHaveLength(1);
  });
});

describe('a kept project', () => {
  it('saves several documents in one step, and undoes and redoes them in one, also after a reload', async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    const first = p.manifest;
    await p.commit('Added two', async (d) => {
      await d.add('scene', 'One', scene('a'));
      await d.add('scene', 'Two', scene('b'));
    });
    const two = ids(p);
    await p.commit('Edited both', async (d) => {
      await d.write(two.One, scene('a', 'a2'));
      await d.write(two.Two, scene('b', 'b2'));
    });
    const again = (await store(backend).open(p.id)).project;
    expect(again.undoLabel).toBe('Edited both');
    expect(await again.undo()).toBe(true);
    expect(await again.read(two.One)).toEqual(scene('a'));
    expect(await again.read(two.Two)).toEqual(scene('b'));
    expect(await again.undo()).toBe(true);
    expect(again.manifest.documents).toEqual(first.documents);
    expect(again.undoLabel).toBeNull();
    expect(await again.undo()).toBe(false);
    await again.redo();
    await again.redo();
    expect(await again.read(two.Two)).toEqual(scene('b', 'b2'));
    expect(again.redoLabel).toBeNull();
    // Nothing undo can still reach is collected, and what it can't is.
    const p2 = (await store(backend).open(p.id)).project;
    await p2.undo();
    await p2.commit('Another way', (d) => d.remove(two.Two));
    expect(p2.redoLabel).toBeNull();
    const texts = (await backend.keys('text:')).length;
    await store(backend).open(p.id);
    expect((await backend.keys('text:')).length).toBeLessThan(texts);
  });
  it('copies a binary asset with a fresh ID and path while sharing the file until replacement', async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    let original = '', copy = '';
    await p.commit('Import', async (d) => { original = await d.addAsset('model', 'Mill', windmill(), 'glb'); });
    await p.commit('Copy', (d) => { copy = d.duplicate(original); });
    expect(copy).not.toBe(original);
    expect(p.manifest.assets[copy].name).toBe('Mill copy');
    expect(p.manifest.assets[copy].path).not.toBe(p.manifest.assets[original].path);
    expect(await backend.keys('asset:')).toHaveLength(1);
    await p.commit('Replace', (d) => d.replaceAsset(copy, windmill('Wind'), 'glb'));
    expect(p.manifest.assets[copy].hash).not.toBe(p.manifest.assets[original].hash);
    await p.undo();
    expect(p.manifest.assets[copy].hash).toBe(p.manifest.assets[original].hash);
  });
  it('saves nothing when a change throws or changes nothing', async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    const before = new Map(backend.data);
    await expect(
      p.commit('Broken', async (d) => {
        await d.add('scene', 'Fine', scene('a'));
        await d.add('scene', 'Not', { version: 1, nodes: [{ id: '' }] });
      }),
    ).rejects.toThrow('“Not” can’t be saved');
    expect((await p.commit('Nothing', () => {})).changed).toBe(false);
    expect(backend.data).toEqual(before);
    expect((await p.commit('Next', (d) => d.set({ name: 'Still works' }))).changed).toBe(true);
  });
  it('can leave out one part of a step that fails, and keep the rest', async () => {
    const p = await store().create('Game');
    let problem: Error | undefined;
    await p.commit('Two of three', async (d) => {
      await d.add('scene', 'One', scene('a'));
      problem = await d.attempt(async () => {
        await d.add('scene', 'Half', scene('b'));
        await d.add('scene', 'Bad', { version: 1 });
      });
      await d.add('scene', 'Three', scene('c'));
    });
    expect(problem?.message).toContain('“Bad” can’t be saved');
    expect(Object.keys(ids(p)).sort()).toEqual(['One', 'Three']);
  });
  it('keeps a document of a kind it has never heard of', async () => {
    const p = await store().create('Game');
    await p.commit('Later', async (d) => void (await d.add('dialogue-tree', 'Harbour talk', { any: ['thing'] })));
    expect(Object.values(p.manifest.documents)[0].path).toBe('Other/Harbour talk.dialogue-tree.json');
    expect(await p.read(Object.keys(p.manifest.documents)[0])).toEqual({ any: ['thing'] });
  });
  it('stores the same model once, and new bytes under the same ID', async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    let mill = '';
    await p.commit('Model', async (d) => {
      mill = await d.addAsset('model', 'windmill.glb', windmill(), 'glb');
      expect(await d.addAsset('model', 'again.glb', windmill(), 'glb')).toBe(mill);
      await d.add('scene', 'Hill', { version: 1, nodes: [{ ...box('mill'), model: projectRef('model', mill) }] });
    });
    expect(await backend.keys('asset:')).toHaveLength(1);
    expect(p.manifest.assets[mill].path).toMatch(/^Assets\/Models\/windmill-[0-9a-f]{12}\.glb$/);
    const before = p.manifest.assets[mill];
    await p.commit('Reimported', (d) => d.replaceAsset(mill, windmill('Sails'), 'glb'));
    expect(p.manifest.assets[mill].hash).not.toBe(before.hash);
    expect((await p.references()).filter(isBroken)).toEqual([]);
    await expect(p.commit('Junk', async (d) => void (await d.addAsset('model', 'junk', new ArrayBuffer(40), 'glb')))).rejects.toThrow('“junk” can’t be used');
  });
  it('goes to the bin first, and comes back whole', async () => {
    const s = store();
    const p = await s.create('Game');
    await s.remove(p.id);
    expect((await s.list())[0].deleted).toBeGreaterThan(0);
    await s.restore(p.id);
    expect((await s.list())[0]).toMatchObject({ name: 'Game', documents: 0 });
    // Another tab still works in it.
    await s.remove(p.id);
    const r = await p.commit('Edited', (d) => d.set({ name: 'Alive' }));
    expect(r.notes[0]).toContain('It is back');
    expect((await s.list())[0]).toMatchObject({ name: 'Alive' });
    await s.purge(p.id);
    expect(await s.backend.keys('')).toEqual([]);
  });
  it('lists one it can’t read without touching it', async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    const head = backend.data.get('head:' + p.id) as { manifest: string };
    head.manifest = head.manifest.replace('manifest-v1', 'manifest-v2');
    const before = structuredClone(backend.data);
    expect((await store(backend).list())[0]).toMatchObject({ name: 'Game', problem: expect.stringContaining('newer Fresnel') });
    await expect(store(backend).open(p.id)).rejects.toThrow('newer Fresnel');
    expect(backend.data).toEqual(before);
  });
});

describe('a save that is cut off', () => {
  /** A page that dies at a step: whatever it was about to write never happens, and it never says so. */
  const dying = (backend: MemoryProjectBackend, at: 'journal' | 'asset' | 'commit', nth = 1) => {
    const s = store(backend);
    s.onStep = (step) => (step === at && --nth === 0 ? new Promise(() => {}) : undefined);
    return s;
  };
  /** The next page: same storage, and the dead one's locks are gone with it. */
  const next = (backend: MemoryProjectBackend) => store(new MemoryProjectBackend(backend.data));
  const setup = async () => {
    const backend = new MemoryProjectBackend();
    const p = await store(backend).create('Game');
    await p.commit('One', async (d) => void (await d.add('scene', 'One', scene('a'))));
    return { backend, id: p.id, doc: Object.keys(p.manifest.documents)[0] };
  };
  const tick = () => new Promise((r) => setTimeout(r, 30));

  it.each(['newer', 'damaged'])('isolates a %s journal and recovers the next project', async (why) => {
    const { backend, id, doc } = await setup();
    const other = await store(backend).create('Other');
    const first = (await dying(backend, 'commit').open(id)).project;
    const second = (await dying(backend, 'commit').open(other.id)).project;
    void first.commit('Two', (d) => d.write(doc, scene('b')));
    void second.commit('Other edit', async (d) => void (await d.add('scene', 'Map', scene('c'))));
    await tick();
    const [key] = await backend.keys('journal:' + id + ':');
    const j = backend.data.get(key) as { manifest: string };
    const m = JSON.parse(j.manifest);
    m.engine.min = '99.0.0';
    j.manifest = why === 'newer' ? JSON.stringify(m) : '{';
    const s = next(backend);
    const results = await s.recoverAll();
    expect(results.find((r) => r.project === id)?.outcome).toBe(why === 'newer' ? 'waiting' : 'dropped');
    expect(results.find((r) => r.project === other.id)?.outcome).toBe('finished');
    expect(backend.data.has(key)).toBe(why === 'newer');
    expect(await (await s.open(id)).project.read(doc)).toEqual(scene('a'));
  });


  it('collects unreachable text and cached facts during a long open session without losing 50 undos', async () => {
    const { backend, id, doc } = await setup();
    const s = store(backend);
    const { project } = await s.open(id);
    for (let i = 0; i < 125; i++) {
      await project.commit('Move', (d) => d.write(doc, scene('point' + i)));
      await project.references();
    }
    expect((await backend.keys('text:')).length).toBeLessThan(120);
    expect(s['facts'].size).toBeLessThan(60);
    for (let i = 0; i < 50; i++) expect(await project.undo()).toBe(true);
    expect(await project.read(doc)).toEqual(scene('point74'));
    expect(await project.undo()).toBe(false);
  });
  it('discards a missing undo record without losing the current document or older steps', async () => {
    const { backend, id, doc } = await setup();
    const { project } = await store(backend).open(id);
    await project.commit('Two', (d) => d.write(doc, scene('b')));
    const head = backend.data.get('head:' + id) as { past: { manifest: string }[] };
    backend.data.delete('text:' + id + ':' + head.past.at(-1)!.manifest);
    const reopened = (await store(backend).open(id)).project;
    expect(await reopened.read(doc)).toEqual(scene('b'));
    expect(reopened.undoLabel).toBe('One');
    expect(await reopened.undo()).toBe(true);
    expect(reopened.manifest.documents).toEqual({});
    expect(await reopened.redo()).toBe(true);
    expect(await reopened.read(doc)).toEqual(scene('b'));
  });
  it('cannot restore a project from the bin with undo in another tab', async () => {
    const { backend, id } = await setup();
    const { project } = await store(backend).open(id);
    await store(backend).remove(id);
    expect(await project.undo()).toBe(false);
    expect((await store(backend).list())[0].deleted).toEqual(expect.any(Number));
    await store(backend).restore(id);
    expect(await project.undo()).toBe(true);
  });
  it('leaves the project as it was before the journal is written', async () => {
    const { backend, id, doc } = await setup();
    const p = (await dying(backend, 'journal').open(id)).project;
    void p.commit('Two', (d) => d.write(doc, scene('a', 'b')));
    await tick();
    const { project, recovered } = await next(backend).open(id);
    expect(recovered).toEqual([]);
    expect(await project.read(doc)).toEqual(scene('a'));
  });
  it('is finished by the next page once everything is there', async () => {
    const { backend, id, doc } = await setup();
    const p = (await dying(backend, 'commit').open(id)).project;
    void p.commit('Two', async (d) => {
      await d.write(doc, scene('a', 'b'));
      await d.addAsset('model', 'windmill.glb', windmill(), 'glb');
    });
    await tick();
    expect(await backend.keys('journal:')).toHaveLength(1);
    const { project, recovered } = await next(backend).open(id);
    expect(recovered).toMatchObject([{ outcome: 'finished', label: 'Two', name: 'Game' }]);
    expect(await project.read(doc)).toEqual(scene('a', 'b'));
    expect(project.undoLabel).toBe('Two');
    expect(await backend.keys('journal:')).toEqual([]);
  });
  it('is dropped whole when a file never arrived, and says so', async () => {
    const { backend, id, doc } = await setup();
    const p = (await dying(backend, 'asset', 2).open(id)).project;
    void p.commit('Two models', async (d) => {
      await d.write(doc, scene('a', 'b'));
      await d.addAsset('model', 'one.glb', windmill('One'), 'glb');
      await d.addAsset('model', 'two.glb', windmill('Two'), 'glb');
    });
    await tick();
    const { project, recovered } = await next(backend).open(id);
    expect(recovered).toMatchObject([{ outcome: 'dropped', label: 'Two models' }]);
    expect(await project.read(doc)).toEqual(scene('a'));
    expect(project.manifest.assets).toEqual({});
    expect(await backend.keys('asset:')).toEqual([]);
  });
  it('is put together with what another tab saved meanwhile', async () => {
    const { backend, id, doc } = await setup();
    const p = (await dying(backend, 'commit').open(id)).project;
    void p.commit('Mine', (d) => d.write(doc, scene('mine')));
    await tick();
    // Without locks between pages the other tab can save past the journal.
    const other = (await dying(new MemoryProjectBackend(new Map([...backend.data].filter(([k]) => !k.startsWith('journal:')))), 'journal', 99).open(id)).project;
    await other.commit('Theirs', (d) => d.write(doc, scene('theirs')));
    for (const [k, v] of (other.store.backend as MemoryProjectBackend).data) backend.data.set(k, v);
    const { project, recovered } = await next(backend).open(id);
    expect(recovered[0]).toMatchObject({ outcome: 'finished', conflicts: [{ id: doc, name: 'One' }] });
    expect(await project.read(doc)).toEqual(scene('theirs'));
    expect(await project.read(recovered[0].conflicts[0].copy)).toEqual(scene('mine'));
  });
  it('of a new project leaves no project, or a whole one', async () => {
    const backend = new MemoryProjectBackend();
    void dying(backend, 'commit').create('Game');
    await tick();
    const s = next(backend);
    expect(await s.list()).toEqual([]);
    expect(await s.recoverAll()).toMatchObject([{ outcome: 'finished', name: 'Game' }]);
    expect(await s.list()).toMatchObject([{ name: 'Game' }]);
  });
  it('never keeps the project from opening', async () => {
    const { backend: other, id } = await setup();
    const copy = (await store(other).open(id)).project.contents();
    // An import that died, and the same file imported again: there is nothing the first could still become.
    const backend = new MemoryProjectBackend();
    void dying(backend, 'commit').add(copy);
    await tick();
    expect(await backend.keys('journal:')).toHaveLength(1);
    const again = next(backend);
    await again.add(copy);
    expect((await again.open(id)).project.manifest).toEqual(copy.manifest);
    expect(await backend.keys('journal:')).toEqual([]);
    // No room to finish: the project opens as it was, and the save waits.
    const p = (await dying(next(backend).backend as MemoryProjectBackend, 'commit').open(id)).project;
    void p.commit('Later', (d) => d.set({ name: 'Later' }));
    await tick();
    const full = new MemoryProjectBackend(backend.data);
    const write = full.write.bind(full);
    full.write = async (b) => (b.expect ? Promise.reject(Error('No room')) : write(b));
    const second = await store(full).open(id);
    expect(second.recovered).toMatchObject([{ outcome: 'waiting', notes: ['No room'] }]);
    expect(second.project.manifest.name).toBe('Game');
    const third = await next(backend).open(id);
    expect(third.recovered).toMatchObject([{ outcome: 'finished' }]);
    expect(third.project.manifest.name).toBe('Later');
  });
  it('that fails on a full disk keeps nothing and says why', async () => {
    const { backend, id, doc } = await setup();
    const p = (await store(backend).open(id)).project;
    const write = backend.write.bind(backend);
    backend.write = async (b) => (b.put?.some(([k]) => k.startsWith('asset:')) ? Promise.reject(Error('No room')) : write(b));
    await expect(
      p.commit('Too big', async (d) => {
        await d.write(doc, scene('b'));
        await d.addAsset('model', 'one.glb', windmill(), 'glb');
      }),
    ).rejects.toThrow('No room');
    expect(await backend.keys('journal:')).toEqual([]);
    expect(await p.read(doc)).toEqual(scene('a'));
  });
});

describe('two tabs', () => {
  const open = async () => {
    const backend = new MemoryProjectBackend();
    const a = await store(backend).create('Game');
    await a.commit('Start', async (d) => {
      await d.add('scene', 'One', scene('a'));
      await d.add('scene', 'Two', scene('b'));
    });
    return { a, b: (await store(backend).open(a.id)).project, doc: ids(a) };
  };
  it('put changes to different documents together', async () => {
    const { a, b, doc } = await open();
    await a.commit('One', (d) => d.write(doc.One, scene('a', 'from a')));
    const r = await b.commit('Two', (d) => d.write(doc.Two, scene('b', 'from b')));
    expect(r).toMatchObject({ merged: true, conflicts: [] });
    expect(await b.read(doc.One)).toEqual(scene('a', 'from a'));
    expect(await a.refresh()).toBe(true);
    expect(await a.read(doc.Two)).toEqual(scene('b', 'from b'));
  });
  it('lose neither version of the same document, and undo takes back only the later save', async () => {
    const { a, b, doc } = await open();
    await a.commit('A', (d) => d.write(doc.One, scene('from a')));
    const { conflicts } = await b.commit('B', (d) => d.write(doc.One, scene('from b')));
    expect(conflicts).toMatchObject([{ id: doc.One, name: 'One' }]);
    expect(await b.read(doc.One)).toEqual(scene('from a'));
    expect(await b.read(conflicts[0].copy)).toEqual(scene('from b'));
    await b.undo();
    expect(await b.read(doc.One)).toEqual(scene('from a'));
    expect(ids(b)).toEqual(doc);
  });
  it('never undo what this tab has not seen', async () => {
    const { a, b, doc } = await open();
    await a.commit('A', (d) => d.write(doc.One, scene('from a')));
    expect(await b.undo()).toBe(false);
    expect(await b.read(doc.One)).toEqual(scene('from a'));
    expect(b.undoLabel).toBe('A');
    expect(await b.undo()).toBe(true);
    expect(await b.read(doc.One)).toEqual(scene('a'));
  });
  it('lose nothing when many saves race', async () => {
    const { a, b } = await open();
    await Promise.all(
      Array.from({ length: 12 }, (_, i) => (i % 2 ? a : b).commit('Add ' + i, async (d) => void (await d.add('scene', 'New', scene('n' + i))))),
    );
    await a.refresh();
    expect(Object.values(a.manifest.documents).filter((d) => d.name === 'New')).toHaveLength(12);
    expect(new Set(Object.values(a.manifest.documents).map((d) => d.path)).size).toBe(14);
  });
  it('and two devices: the newer version of each document wins, and only real conflicts are kept twice', async () => {
    const { a, doc } = await open();
    const phone = await store().add({ ...a.contents(), earlier: await a.earlier() });
    await phone.commit('Phone', (d) => d.write(doc.One, scene('phone')));
    await a.commit('Laptop', (d) => d.write(doc.Two, scene('laptop')));
    const back = { ...phone.contents(), earlier: await phone.earlier() };
    const r = await a.mergeIn(await projectBase(a, back), back, 'From the phone');
    expect(r.conflicts).toEqual([]);
    expect(await a.read(doc.One)).toEqual(scene('phone'));
    expect(await a.read(doc.Two)).toEqual(scene('laptop'));
    // The phone hasn't seen this one, and changed it too.
    await phone.commit('Phone', (d) => d.write(doc.Two, scene('phone two')));
    const again = { ...phone.contents(), earlier: await phone.earlier() };
    const r2 = await a.mergeIn(await projectBase(a, again), again, 'From the phone');
    expect(r2.conflicts).toMatchObject([{ id: doc.Two }]);
    expect(await a.read(doc.Two)).toEqual(scene('laptop'));
    expect(await a.read(r2.conflicts[0].copy)).toEqual(scene('phone two'));
  });
  it('and an older copy of the project: its old names and settings are not news', async () => {
    const { a, doc } = await open();
    const copy = { ...a.contents(), earlier: await a.earlier() };
    // Kept as it was then: `text` reads the project as it is now.
    const texts = new Map(await Promise.all(Object.keys(copy.manifest.documents).map(async (id) => [id, await a.text(id)] as const)));
    const old = { ...copy, text: async (id: string) => texts.get(id)! };
    await a.commit('Rename', (d) => {
      d.rename(doc.One, 'First');
      d.set({ name: 'New name', entry: projectRef('scene', doc.One) });
      d.manifest.builds.phone.quality = 'medium';
    });
    const now = structuredClone(a.manifest);
    const r = await a.mergeIn(await projectBase(a, old), old, 'From an old file');
    expect(r).toMatchObject({ changed: false, notes: [], conflicts: [] });
    expect(a.manifest).toEqual(now);
    // The other way round, the newer names are taken.
    const second = await store().add(old);
    const newer = { ...a.contents(), earlier: await a.earlier() };
    expect((await second.mergeIn(await projectBase(second, newer), newer, 'From a new file')).notes).toEqual([]);
    expect(second.manifest).toEqual(now);
    // Renamed in both places: the name here stays, and the other one is told.
    await a.commit('A', (d) => d.rename(doc.Two, 'Laptop’s'));
    await second.commit('B', (d) => d.rename(doc.Two, 'Phone’s'));
    const both = { ...second.contents(), earlier: await second.earlier() };
    const r2 = await a.mergeIn(await projectBase(a, both), both, 'From the phone');
    expect(a.manifest.documents[doc.Two].name).toBe('Laptop’s');
    expect(r2.notes).toContainEqual(expect.stringContaining('The other name was “Phone’s”'));
  });
  it('and leave out a file that is gone for good, instead of saving a project that lacks it', async () => {
    const { a, b, doc } = await open();
    let extra = '';
    await a.commit('Extra', async (d) => void (extra = await d.add('scene', 'Extra', scene('x'))));
    await b.refresh();
    // The other tab takes that back, does something else, and a third one clears up.
    await a.undo();
    await a.commit('Else', (d) => d.rename(doc.One, 'Uno'));
    await a.store.open(a.id);
    const r = await b.commit('Rename', (d) => d.rename(extra, 'More'));
    expect(r.notes).toContainEqual(expect.stringContaining('“More” had been taken out in another tab'));
    expect(b.manifest.documents[extra]).toBeUndefined();
    for (const id of Object.keys(b.manifest.documents)) await b.read(id);
  });
});
