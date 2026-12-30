import { expect, it, vi } from 'vitest';
import {
  MemoryProjectBackend,
  projectRef,
  writeProjectArchive,
  readProjectArchive,
} from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { campaign, kind, validateGame, type Setting } from '../examples/studio/game/book';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { windmill } from './helpers/projects';
import { encodeMap } from '../examples/curbside-city/workshop/roads';
import { addActivity } from '../examples/studio/curbsideTasks';
const store = () => workspaceStore(new MemoryProjectBackend());
async function pair() {
  const project = await store().create('Riviera');
  let id = '';
  await project.commit('Add towns', async (d) => {
    const town = newCurbsideTown('Harbour', () => false);
    addActivity(town, 'jobs', [-30, 5]);
    const a = projectRef('curbside-map', await d.add('curbside-map', 'Harbour', JSON.parse(encodeMap(town))));
    const b = projectRef(
      'curbside-map',
      await d.add('curbside-map', 'Ridge', JSON.parse(encodeMap(newCurbsideTown('Ridge', () => false)))),
    );
    const model = projectRef('model', await d.addAsset('model', 'Mill', windmill(), 'glb'));
    id = await d.add(kind, 'Trip', {
      version: 1,
      title: 'Trip',
      family: 'curbside',
      first: a,
      roads: [
        [
          { town: a, node: 'east' },
          { town: b, node: 'west' },
        ],
      ],
      props: [{ town: b, model, x: 0, z: 12, scale: 1, heading: 0, solid: true }],
      weapons: {},
    });
  });
  return { project, id, s: await project.read<Setting>(id) };
}
it('loads only the requested town and its own models and jobs through an editable archive', async () => {
  const { project, id } = await pair();
  const { blob } = await writeProjectArchive(project.contents());
  const copy = await store().add(await readProjectArchive(blob, { kinds: project.store.kinds }));
  const book = campaign(copy, await copy.read(id));
  const read = vi.spyOn(copy, 'read'),
    asset = vi.spyOn(copy, 'asset');
  const town = await book.level(book.menu.first);
  expect(read).toHaveBeenCalledTimes(1);
  expect(asset).not.toHaveBeenCalled();
  expect(town.map).toMatchObject({ content: { jobs: [{ title: 'Coastal delivery' }] } });
  const ridge = await book.level(town.exits[0].to);
  expect(ridge.map).toMatchObject({ modelSources: [{ name: 'Mill' }], townModels: [{ z: 12, solid: true }] });
  expect(ridge.exits[0].to).toBe(book.menu.first);
  expect(ridge.exits[0].heading).toBeCloseTo(Math.PI / 2);
});
it('refuses missing, overlapping and obsolete connections', async () => {
  const { project, s } = await pair();
  expect(() => campaign(project, { ...s, first: projectRef('curbside-map', 'missing') })).toThrow();
  expect(() => validateGame({ ...s, roads: [...s.roads, ...s.roads] })).toThrow('exit');
  s.roads[0][0].node = 'gone';
  const book = campaign(project, s);
  await expect(book.level(book.menu.first)).rejects.toThrow('open road');
});
it('checks numbers against the TETHER registry without accepting unrelated settings', () => {
  const s: Setting = {
    version: 1,
    family: 'tether',
    title: 'Cup',
    first: projectRef('tether-map', 'd-0000000000000001'),
    roads: [],
    props: [],
    weapons: { 'carbine.damage': 12, 'weapons.carbine.spawnAmmo': 45 },
  };
  validateGame(s);
  for (const [key, value] of [
    ['carbine.damage', 5000],
    ['move.run', 2],
    ['weapons.carbine.spawnAmmo', 2.5],
  ] as const)
    expect(() => validateGame({ ...s, weapons: { [key]: value } })).toThrow();
});

import { asMap, fresh, furnishTown, generate } from '../examples/studio/towns/plan';
import { campfire } from '../examples/studio/effects/model';
import { strip, wave } from '../examples/studio/desk/document';
import { addFile } from '../examples/studio/project/files';
import { readFileSync } from 'node:fs';

it('retains designed rooms and per-town effects through an editable project round trip', async () => {
  const { project, id, s } = await pair();
  const design = fresh();
  design.edits = furnishTown(design).edits;
  const houses = generate(design).houses.filter((h) => h.room);
  expect(houses.length).toBeGreaterThan(0);
  await project.commit('A furnished town', async (draft) => {
    const ref = projectRef(
      'curbside-map',
      await draft.add('curbside-map', design.name, JSON.parse(encodeMap(asMap(design)))),
    );
    await draft.write(id, {
      ...s,
      first: ref,
      designs: [{ town: ref, design }],
      effects: [{ town: ref, effect: campfire(), x: 1, z: 4 }],
    });
  });
  const archive = await writeProjectArchive(project.contents());
  const copy = await store().add(await readProjectArchive(archive.blob, { kinds: project.store.kinds }));
  const game = campaign(copy, await copy.read(id));
  const level = await game.level(game.menu.first);
  expect(level.rooms).toEqual(houses.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })));
  expect(level.effects).toEqual([{ x: 1, z: 4, effect: campfire() }]);
  const other = await game.level(game.menu.names.indexOf('Ridge'));
  expect(other.effects).toBeUndefined();
  expect(other.rooms).toBeUndefined();
});
it('resolves a song, a local recording and a mix once per distinct source on demand', async () => {
  const { project, id, s } = await pair();
  await addFile(
    project,
    new File([readFileSync('tools/editor/music/songs/day-astral-drift.json')], 'song.json'),
  );
  const doc = Object.keys(project.manifest.documents).find(
    (k) => project.manifest.documents[k].kind === 'music',
  )!;
  const song = projectRef('music', doc);
  expect((await campaign(project, { ...s, soundtrack: song }).score()).sources[0][0]).toBe(song);
  const recording = wave({
    length: 800,
    numberOfChannels: 1,
    sampleRate: 8000,
    getChannelData: () => new Float32Array(800).fill(0.25),
  });
  await project.commit('Project soundtrack', async (draft) => {
    const source = projectRef('audio', await draft.addAsset('audio', 'Rain', recording, 'wav'));
    const mix = projectRef(
      'studio-mix',
      await draft.add('studio-mix', 'Weather', {
        version: 1,
        tracks: [strip(song), strip(source), strip(source)],
      }),
    );
    await draft.write(id, { ...s, soundtrack: mix });
  });
  const game = campaign(project, await project.read(id));
  const asset = vi.spyOn(project, 'asset');
  await game.level(game.menu.first);
  expect(asset).not.toHaveBeenCalled();
  const score = await game.score();
  expect(score.desk.tracks).toHaveLength(3);
  expect(score.sources).toHaveLength(2);
  expect(asset).toHaveBeenCalledTimes(1);
  expect(score.sources[1][1]).toBe(Buffer.from(recording).toString('base64'));
});
it('rejects bad effect data, invalid designs and references of the wrong kind', async () => {
  const { s } = await pair();
  expect(() => validateGame({ ...s, soundtrack: s.first })).toThrow();
  expect(() =>
    validateGame({ ...s, designs: [{ town: s.first, design: { ...fresh(), size: 'No' as never } }] }),
  ).toThrow();
  expect(() =>
    validateGame({ ...s, effects: [{ town: s.first, x: Infinity, z: 0, effect: campfire() }] }),
  ).toThrow();
  expect(() =>
    validateGame({ ...s, effects: [{ town: s.first, x: 1, z: 0, effect: { ...campfire(), emitters: [] } }] }),
  ).toThrow();
});
