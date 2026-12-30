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
