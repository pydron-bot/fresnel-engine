import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readProjectArchive, writeProjectArchive } from '../src/experimental/projectArchive';
import { folderForProject, readProjectFolder, syncProjectFolder } from '../src/experimental/projectFolder';
import { isBroken, projectRef } from '../src/experimental/projectManifest';
import { MemoryProjectBackend, ProjectStore, type GameProject } from '../src/experimental/projectStore';
import { box } from '../src/experimental/scene';
import { fakeFolder, score, unzip, windmill, zip } from './helpers/projects';

const store = () => new ProjectStore(new MemoryProjectBackend());
async function game(): Promise<GameProject> {
  const p = await store().create('Harbour: “Nights”');
  await p.commit('Start', async (d) => {
    const music = await d.add('music', 'Night Ferry', score('Night Ferry'));
    const mill = await d.addAsset('model', 'windmill.glb', windmill(), 'glb');
    const scene = await d.add('scene', 'Harbour', { version: 1, nodes: [{ ...box('mill'), model: projectRef('model', mill) }], music: projectRef('music', music) });
    d.set({ entry: projectRef('scene', scene) });
  });
  return p;
}
const archive = async (p: GameProject) => (await writeProjectArchive({ ...p.contents(), earlier: await p.earlier() })).blob;
type Files = Record<string, string | Uint8Array>;
/** Export, change the files, pack them again with valid checksums, and try to read that. */
const tampered = async (change: (files: Files) => void) => {
  const files = unzip(Buffer.from(await (await archive(await game())).arrayBuffer()));
  change(files);
  return readProjectArchive(new Blob([zip(files)]));
};
const manifest = (files: Files, change: (m: any) => void) => {
  const m = JSON.parse(String(files['project.fresnel']));
  change(m);
  files['project.fresnel'] = JSON.stringify(m);
};

describe('a project file', () => {
  it('holds the folder layout, and opens elsewhere with every reference whole', async () => {
    const p = await game();
    const { blob, fileName } = await writeProjectArchive(p.contents());
    expect(fileName).toBe('Harbour “Nights”.fresnel.zip');
    const there = await store().add(await readProjectArchive(blob));
    expect(there.manifest).toEqual(p.manifest);
    expect((await there.references()).map((r) => r.state)).toEqual(['ok', 'ok', 'ok']);
    for (const id of Object.keys(p.manifest.documents)) expect(await there.read(id)).toEqual(await p.read(id));
    const [mill] = Object.keys(p.manifest.assets);
    expect(Buffer.from(await there.asset(mill)).equals(Buffer.from(windmill()))).toBe(true);
    // Byte for byte the same wherever it is written.
    expect(Buffer.from(await (await writeProjectArchive(there.contents())).blob.arrayBuffer()).equals(Buffer.from(await blob.arrayBuffer()))).toBe(true);
  });
  it('is an ordinary ZIP that other tools can open and pack', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fresnel-zip-'));
    try {
      writeFileSync(join(dir, 'game.zip'), Buffer.from(await (await archive(await game())).arrayBuffer()));
      execFileSync('python3', ['-I', '-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; z.extractall(sys.argv[2])', join(dir, 'game.zip'), join(dir, 'Game')]);
      expect(readFileSync(join(dir, 'Game/Scenes/Harbour.scene.json'), 'utf8')).toContain('"music": "ref:music:d-');
      // Packed again by hand, inside its folder, with what a Mac adds.
      writeFileSync(join(dir, 'Game/.DS_Store'), 'x');
      execFileSync('python3', ['-I', '-c', 'import shutil,sys; shutil.make_archive(sys.argv[1],"zip",sys.argv[2],"Game")', join(dir, 'again'), dir]);
      const contents = await readProjectArchive(new Blob([readFileSync(join(dir, 'again.zip'))]));
      expect(Object.keys(contents.manifest.documents)).toHaveLength(2);
      expect(contents.notes).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it('carries a reference that is known to be broken, and still says which', async () => {
    const p = await game();
    const music = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'music')!;
    await p.commit('Remove', (d) => d.remove(music));
    const there = await store().add(await readProjectArchive(await archive(p)));
    expect((await there.references()).filter(isBroken)).toMatchObject([{ kind: 'music', state: 'missing', name: 'Night Ferry' }]);
  });
  it('takes documents edited by hand, and says so', async () => {
    const c = await tampered((f) => {
      f['Scenes/Harbour.scene.json'] = String(f['Scenes/Harbour.scene.json']).replaceAll('mill', 'tower').replace(/\n/g, '\n\n');
      f['README.md'] = 'Hello';
    });
    expect(c.notes).toEqual(['Not part of the project, so left alone: README.md.', 'Changed outside Studio: Harbour.']);
    const p = await store().add(c);
    expect(JSON.stringify(await p.read(Object.keys(c.manifest.documents).find((id) => c.manifest.documents[id].kind === 'scene')!))).toContain('"id":"tower"');
  });

  const scenePath = 'Scenes/Harbour.scene.json';
  it.each<[string, (f: Files) => void, string]>([
    ['a path that climbs out', (f) => (f['../../evil.js'] = 'x'), 'points outside'],
    ['an absolute path', (f) => (f['/etc/cron.d/x'] = 'x'), 'points outside'],
    ['a Windows path', (f) => (f['C:\\x'] = 'x'), 'points outside'],
    ['a path that climbs out of a hidden folder', (f) => (f['.fresnel/../../x'] = 'x'), 'points outside'],
    ['a name one computer would confuse', (f) => (f['scenes/harbour.scene.json'] = '{}'), 'in it twice'],
    ['a name Windows can’t have', (f) => (f['Scenes/aux.json'] = '{}'), 'Windows keeps'],
    ['a document that isn’t there', (f) => delete f[scenePath], 'its file “Scenes/Harbour.scene.json” is not there'],
    ['no manifest', (f) => delete f['project.fresnel'], 'There is no project in this file'],
    ['two projects', (f) => ((f['a/project.fresnel'] = f['b/project.fresnel'] = f['project.fresnel']), delete f['project.fresnel']), 'more than one project'],
    ['a reference to nothing', (f) => (f[scenePath] = String(f[scenePath]).replace(/ref:music:d-\w+/, 'ref:music:d-zzzzzzzzzzzzzzzz')), 'refers to a score the project knows nothing of'],
    ['a start that is nothing', (f) => manifest(f, (m) => (m.entry = 'ref:scene:d-zzzzzzzzzzzzzzzz')), 'starts with something it does not have'],
    ['a newer project', (f) => manifest(f, (m) => (m.format = 'fresnel-manifest-v2')), 'newer Fresnel (version 2)'],
    ['a newer document', (f) => (f[scenePath] = '{"version":2,"nodes":[]}'), '“Harbour” (Scenes/Harbour.scene.json) can’t be read: This scene was saved by a newer Fresnel'],
    ['a document that isn’t JSON', (f) => (f[scenePath] = '{"version":1,'), 'not valid JSON'],
    ['a document that isn’t text', (f) => (f[scenePath] = Uint8Array.of(0xff, 0xfe, 0)), 'not text'],
    ['another model under the name', (f) => (f[Object.keys(f).find((p) => p.endsWith('.glb'))!] = new Uint8Array(windmill('Other'))), 'checksum does not match'],
    ['an ID that is there twice', (f) => (f['project.fresnel'] = String(f['project.fresnel']).replace(/("d-\w{16}"): (\{[^}]+\})/, '$1: $2, $1: $2')), 'used twice'],
  ])('is refused with %s', (_, change, message) => expect(tampered(change)).rejects.toThrow(message));

  it('opens again with the longest names there can be', async () => {
    const p = await game();
    await p.commit('Move', (d) => Object.keys(d.manifest.documents).forEach((id) => d.move(id, '港'.repeat(200))));
    expect((await readProjectArchive(await archive(p))).manifest).toEqual(p.manifest);
  });
  it('is refused when it is cut short, changed on the way, or not one at all', async () => {
    const whole = Buffer.from(await (await archive(await game())).arrayBuffer());
    const read = (b: Uint8Array<ArrayBuffer>) => readProjectArchive(new Blob([b]));
    await expect(read(Buffer.from(whole.subarray(0, whole.length - 400)))).rejects.toThrow('damaged or incomplete');
    // One bit, anywhere in the packed model. What it breaks differs: the packing, the size or only the checksum.
    const name = whole.indexOf('Assets/Models/windmill');
    const data = name + whole.readUInt16LE(name - 4);
    const packed = whole.readUInt32LE(name - 12);
    for (let i = 0; i < 24; i++) {
      const flipped = Buffer.from(whole);
      flipped[data + Math.floor((packed * i) / 24)] ^= 0x10;
      await expect(read(flipped)).rejects.toThrow(/damaged|unpacks to more than it says/);
    }
    await expect(read(Buffer.from('hello'))).rejects.toThrow('not a project file');
    await expect(read(Buffer.from('{"format":"fresnel-project-v2","scene":{}}'))).rejects.toThrow('not a project file');
  });
  it('is refused before it can fill the memory', async () => {
    const files = unzip(Buffer.from(await (await archive(await game())).arrayBuffer()));
    const read = (b: Uint8Array<ArrayBuffer>) => readProjectArchive(new Blob([b]));
    // Says it is small, and isn't.
    const lying = deflateRawSync(Buffer.alloc(40 << 20));
    await expect(read(zip(files, { [scenePath]: { raw: lying, method: 8, size: 1000 } }))).rejects.toThrow('unpacks to more than it says');
    // Says it is huge.
    await expect(read(zip(files, { [scenePath]: { raw: lying, method: 8, size: 0x7fffffff } }))).rejects.toThrow(/unpacks to more than 1 GB/);
    await expect(read(zip(files, { [scenePath]: { raw: lying, method: 8, size: 200 << 20 } }))).rejects.toThrow('unpacks to 200 MB');
    // Two files that share their bytes, as in a bomb made of overlaps.
    await expect(read(zip(files, { [scenePath]: { offset: 0 } }))).rejects.toThrow('overlap');
    // A link to somewhere else, a password, an unknown way of packing.
    await expect(read(zip(files, { [scenePath]: { mode: 0o120777 } }))).rejects.toThrow('a link');
    await expect(read(zip(files, { [scenePath]: { flags: 0x801 } }))).rejects.toThrow('password');
    await expect(read(zip(files, { [scenePath]: { method: 99 } }))).rejects.toThrow('ordinary ZIP');
  });
});

describe('a project folder', () => {
  it('is written, taken over when files change in it, and never loses a file that isn’t the project’s', async () => {
    const p = await game();
    const root = fakeFolder('Game', { 'README.md': 'mine', '.git/config': 'x' });
    const folder = await folderForProject(root.handle, p.manifest.name);
    expect(folder.name).toBe('Harbour “Nights”');
    const files = root.at('Harbour “Nights”');
    let { manifest: held } = await syncProjectFolder(p, folder);
    const paths = () => Object.keys(files()).sort();
    expect(paths()).toHaveLength(4);
    expect(root.at('')()['README.md']).toBe('mine');
    const read = await readProjectFolder(folder);
    expect(read.notes).toEqual([]);
    expect(read.manifest).toEqual(p.manifest);

    // Edited, moved and added to with other tools; renamed in Studio.
    const music = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'music')!;
    const scene = Object.keys(p.manifest.documents).find((id) => id !== music)!;
    root.write('Harbour “Nights”/Scenes/Harbour.scene.json', String(files()['Scenes/Harbour.scene.json']).replaceAll('"mill"', '"tower"'));
    root.write('Harbour “Nights”/Music/Old/Night Ferry.music.json', String(files()['Music/Night Ferry.music.json']));
    root.remove('Harbour “Nights”/Music/Night Ferry.music.json');
    root.write('Harbour “Nights”/notes.txt', 'keep me');
    await p.commit('Rename', (d) => d.rename(scene, 'Quay'));
    const r = await syncProjectFolder(p, folder, held);
    held = r.manifest;
    expect(r.conflicts).toEqual([]);
    expect(r.notes).toEqual(['Moved outside Studio: Night Ferry.', 'Not part of the project, so left alone: notes.txt.', 'Changed outside Studio: Harbour.']);
    expect(JSON.stringify(await p.read(scene))).toContain('"tower"');
    expect(p.manifest.documents[music].path).toBe('Music/Old/Night Ferry.music.json');
    expect(paths()).toEqual(expect.arrayContaining(['Scenes/Quay.scene.json', 'Music/Old/Night Ferry.music.json', 'notes.txt', 'project.fresnel']));
    expect(paths()).not.toContain('Scenes/Harbour.scene.json');

    // Both changed the same score: both stay.
    root.write('Harbour “Nights”/Music/Old/Night Ferry.music.json', JSON.stringify({ ...score('Night Ferry'), level: 0.1 }));
    await p.commit('Louder', async (d) => d.write(music, { ...score('Night Ferry'), level: 1 }));
    const both = await syncProjectFolder(p, folder, held);
    expect(both.conflicts).toMatchObject([{ id: music }]);
    expect(await p.read(music)).toMatchObject({ level: 1 });
    expect(await p.read(both.conflicts[0].copy)).toMatchObject({ level: 0.1 });
    expect((await readProjectFolder(folder)).notes).toEqual(['Not part of the project, so left alone: notes.txt.']);
  });
  it('keeps a file whose name only changed its case, also where that is the same file', async () => {
    for (const ignoreCase of [false, true]) {
      const p = await game();
      const root = fakeFolder('Game', {}, ignoreCase);
      const { manifest: held } = await syncProjectFolder(p, root.handle);
      const music = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'music')!;
      await p.commit('Case', (d) => d.rename(music, 'NIGHT ferry'));
      await syncProjectFolder(p, root.handle, held);
      expect(Object.keys(root.at('')()).filter((f) => /ferry/i.test(f))).toEqual(['Music/NIGHT ferry.music.json']);
      expect((await readProjectFolder(root.handle)).notes).toEqual([]);
    }
  });
  it('refuses a folder that holds another project, and one that holds none', async () => {
    const root = fakeFolder('Game');
    await expect(readProjectFolder(root.handle)).rejects.toThrow('There is no project in “Game”');
    await syncProjectFolder(await game(), root.handle);
    const before = { ...root.at('')() };
    await expect(syncProjectFolder(await game(), root.handle)).rejects.toThrow('holds another project, “Harbour');
    expect(root.at('')()).toEqual(before);
  });
  it('is whole again after a write that was cut off', async () => {
    const p = await game();
    const root = fakeFolder('Game');
    const { manifest: held } = await syncProjectFolder(p, root.handle);
    const scene = Object.keys(p.manifest.documents).find((id) => p.manifest.documents[id].kind === 'scene')!;
    await p.commit('More', async (d) => {
      await d.write(scene, { version: 1, nodes: [box('new')] });
      await d.add('music', 'Dawn', score('Dawn'));
    });
    root.failOn = 'project.fresnel';
    await expect(syncProjectFolder(p, root.handle, held)).rejects.toThrow('Unplugged');
    root.failOn = undefined;
    const r = await syncProjectFolder(p, root.handle, held);
    expect(r.conflicts).toEqual([]);
    expect((await readProjectFolder(root.handle)).manifest).toEqual(p.manifest);
  });
});
