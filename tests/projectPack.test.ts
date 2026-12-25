import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { findProjectRefs, projectRef } from '../src/experimental/projectManifest';
import { projectPacker, projectUnpacker } from '../src/experimental/projectEmbeds';
import { packCampaign, packPrefab, packScene, packWorld, unpackCampaign, unpackPrefab, unpackScene, unpackWorld, voiceToWav, wavToVoice } from '../src/experimental/projectPack';
import { MemoryProjectBackend, ProjectStore } from '../src/experimental/projectStore';
import { box } from '../src/experimental/scene';
import { importProject } from '../src/experimental/project';
import { assetId, encodeAsset } from '../src/experimental/worldAssets';
import { createWorld, emptyTile, loadTile, MemoryWorldStore, openWorld, tileSize } from '../src/experimental/worldTiles';
import { readBundle } from '../examples/studio/director/release';
import { score, windmill } from './helpers/projects';

const project = () => new ProjectStore(new MemoryProjectBackend()).create('Game');
const modelled = async () => {
  const data = windmill();
  const id = await assetId(data);
  return { id, models: new Map([[id, { name: 'windmill.glb', data }]]) };
};

describe('editors’ files in a project', () => {
  it('keep a scene whole, with its model and score as files of their own', async () => {
    const { id, models } = await modelled();
    const work = { scene: { version: 1 as const, nodes: [{ ...box('a'), model: id }, { ...box('b'), model: id }, box('c')], music: score('Ferry') }, models };
    const p = await project();
    let doc = '';
    await p.commit('Add', async (d) => void (doc = await d.add('scene', 'Hill', await packScene(work, projectPacker(d)))));
    expect(Object.values(p.manifest.assets)).toHaveLength(1);
    expect(Object.values(p.manifest.documents).map((d) => d.kind).sort()).toEqual(['music', 'scene']);
    const back = await unpackScene(await p.read(doc), projectUnpacker(p));
    expect(back.scene).toEqual(work.scene);
    expect([...back.models.keys()]).toEqual([id]);
    expect(Buffer.from(back.models.get(id)!.data).equals(Buffer.from(models.get(id)!.data))).toBe(true);
  });
  it('keep a tiled world whole', async () => {
    const { id, models } = await modelled();
    const store = new MemoryWorldStore();
    const tiles = [
      { ...emptyTile(0, 0), nodes: [{ ...box('mill'), model: id }], music: score('Ferry') },
      { ...emptyTile(1, 0), nodes: [{ ...box('far'), position: [tileSize, 0, 0] as [number, number, number] }] },
    ];
    await createWorld(store, 'Valley', tiles, [3, 4], [{ entry: { id, name: 'windmill.glb', bytes: windmill().byteLength }, data: encodeAsset(models.get(id)!.data) }]);
    const before = new Map(store.data);
    const p = await project();
    let doc = '';
    await p.commit('Add', async (d) => void (doc = await d.add('world', 'Valley', await packWorld(store, projectPacker(d)))));
    expect(store.data).toEqual(before);
    const out = await unpackWorld(await p.read(doc), projectUnpacker(p));
    const copy = new MemoryWorldStore();
    await createWorld(copy, out.name, out.tiles, out.spawn, out.assets);
    const opened = (await openWorld(copy))!.doc;
    expect(opened.manifest).toMatchObject({ name: 'Valley', spawn: [3, 4], assets: [{ id, name: 'windmill.glb' }] });
    for (const t of tiles) expect(await loadTile(copy, opened, `${t.x},${t.z}`)).toEqual(t);
  });
  it('keep a campaign whole, its recordings as WAV files and its map by reference', async () => {
    const bundle = readBundle(readFileSync('tests/fixtures/formats/director-v1.fdirector', 'utf8'));
    const campaign = structuredClone(bundle.project);
    const pcm = encodeAsset(Int16Array.from({ length: 1600 }, (_, i) => Math.round(9000 * Math.sin(i / 9))).buffer);
    campaign.missions[0].sound = { ...campaign.missions[0].sound, intro: score('Ferry'), cues: [{ at: 0.5, duration: 1, subtitle: 'Come in.', effect: 'none', level: 1, voice: { name: 'Radio call', pcm } }] };
    const p = await project();
    let doc = '';
    await p.commit('Add', async (d) => {
      const map = projectRef('curbside-map', 'curbside/city');
      doc = await d.add('campaign', 'Nights', await packCampaign(campaign, map, projectPacker(d)));
    });
    expect(findProjectRefs(await p.read(doc)).map((r) => r.at)).toEqual(expect.arrayContaining(['map', 'missions[0].sound.intro']));
    const [wav] = Object.values(p.manifest.assets);
    expect(wav.path).toMatch(/^Assets\/Audio\/Radio call-[0-9a-f]{12}\.wav$/);
    expect(await unpackCampaign(await p.read(doc), projectUnpacker(p))).toEqual(campaign);
    expect(wavToVoice(voiceToWav(pcm))).toBe(pcm);
    // The recording is lost, and the campaign does without it: the line keeps its caption.
    const [id] = Object.keys(p.manifest.assets);
    await p.commit('Lost', (d) => d.remove(id));
    await p.commit('Without', (d) => d.repoint(doc, projectRef('audio', id), undefined));
    expect((await unpackCampaign(await p.read(doc), projectUnpacker(p))).missions[0].sound!.cues).toEqual([{ at: 0.5, duration: 1, subtitle: 'Come in.', effect: 'none', level: 1 }]);
    expect((await p.references()).map((r) => r.state)).not.toContain('missing');
  });
  it('keep a prefab whole', async () => {
    const { id, models } = await modelled();
    const group = { x: 4, z: -2, items: [{ tree: [{ ...box('a'), model: id }], dx: 0, dz: 1, clear: 0.5 }] };
    const p = await project();
    let doc = '';
    await p.commit('Add', async (d) => void (doc = await d.add('prefab', 'Mill', await packPrefab(group, models, projectPacker(d)))));
    expect((await unpackPrefab(await p.read(doc), projectUnpacker(p))).group).toEqual(group);
  });
  it('still take the scene project files of versions 1 and 2', async () => {
    for (const v of [1, 2]) {
      const old = importProject(readFileSync(`tests/fixtures/formats/project-v${v}.json`, 'utf8'));
      const p = await project();
      let doc = '';
      await p.commit('Add', async (d) => void (doc = await d.add('scene', 'Old', await packScene(old, projectPacker(d)))));
      const back = await unpackScene(await p.read(doc), projectUnpacker(p));
      // Early files named models freely. In a project a model goes by its content.
      const plain = (s: typeof old) => s.scene.nodes.map((n) => (n.model ? { ...n, model: s.models.get(n.model)!.data.byteLength } : n));
      expect(plain(back)).toEqual(plain(old));
    }
  });
});

describe('what a file has inside it', () => {
  it('stays the same reference while only the document is edited, also when the original moved on', async () => {
    const p = await project();
    let doc = '',
      music = '';
    await p.commit('Add', async (d) => {
      music = await d.add('music', 'Ferry', score('Ferry'));
      doc = await d.add('scene', 'Hill', { version: 1, nodes: [box('a')], music: projectRef('music', music) });
    });
    const out = projectUnpacker(p);
    const open = await unpackScene(await p.read(doc), out);
    await p.commit('Louder', (d) => d.write(music, { ...score('Ferry'), level: 0.9 }));
    open.scene.nodes.push(box('b'));
    await p.commit('Edited', async (d) => d.write(doc, await packScene(open, projectPacker(d, out.embeds))));
    expect(await p.read(doc)).toMatchObject({ music: projectRef('music', music), nodes: [{ id: 'a' }, { id: 'b' }] });
    expect(await p.read(music)).toMatchObject({ level: 0.9 });
    // Another score in its place is another file.
    open.scene.music = score('Storm');
    await p.commit('Edited', async (d) => d.write(doc, await packScene(open, projectPacker(d, out.embeds))));
    expect(Object.values(p.manifest.documents).map((d) => d.name).sort()).toEqual(['Ferry', 'Hill', 'Storm']);
  });
  it('is never left out in silence', async () => {
    const p = await project();
    let doc = '';
    await p.commit('Add', async (d) => {
      const music = await d.add('music', 'Ferry', score('Ferry'));
      doc = await d.add('scene', 'Hill', { version: 1, nodes: [], music: projectRef('music', music) });
      d.remove(music);
    });
    await expect(p.read(doc).then((s) => unpackScene(s as never, projectUnpacker(p)))).rejects.toThrow('uses a score, “Ferry”, that is missing. Mend that reference first');
  });
});
