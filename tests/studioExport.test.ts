import { applyTemplate } from '../examples/studio/publish/templates';
import { expect, it } from 'vitest';
import {
  EntityEditor,
  MemoryProjectBackend,
  projectRef,
  writeProjectArchive,
  readProjectArchive,
} from 'fresnel-engine/experimental';
import { workspaceStore } from '../examples/studio/project/kinds';
import { fleetWorkshop, studioTypes } from '../examples/studio/project/components';
import { rallyHud } from '../examples/studio/shell/hudSample';
import { prepareGame } from '../examples/studio/publish/game';
import { buildSite, presets } from '../examples/studio/publish/site';
import { box } from '../src/experimental/scene';
import { emptyTile, tileSize } from '../src/experimental/worldTiles';
import { score, windmill, unzip } from './helpers/projects';

const project = () => workspaceStore(new MemoryProjectBackend()).create('Race </script><script>alert(1)</script>');
const player = { script: 'console.log("play")', icons: { '192.png': 'YQ==', '512.png': 'Yg==' } };
it('follows the start through models, music and HUD once, excluding unused documents and model bytes', async () => {
  const p = await project();
  await p.commit('Add files', async (d) => {
    const model = projectRef('model', await d.addAsset('model', 'mill.glb', windmill(), 'glb'));
    const hud = projectRef('hud', await d.add('hud', 'Dash', rallyHud()));
    const music = projectRef('music', await d.add('music', 'Tune', score('Soundtrack')));
    const entry = await d.add('scene', 'Route', {
      version: 1,
      nodes: [
        { ...box('a'), model },
        { ...box('b'), model },
      ],
      music,
      hud,
    });
    d.set({ entry: projectRef('scene', entry) });
    await d.addAsset('model', 'unused.glb', windmill('Unused'), 'glb');
    await d.add('music', 'Unused', score('Unused'));
  });
  const source = p.contents();
  const { json, used, skipped } = await prepareGame(source);
  expect(json).not.toContain('<');
  expect(used).toHaveLength(4);
  expect(skipped).toBe(2);
  expect(json).not.toContain('Unused');
  expect(JSON.parse(json).music.name).toBe('Soundtrack');
  expect(JSON.parse(json).hud).toEqual(rallyHud());
  expect(Object.keys(JSON.parse(json).models)).toHaveLength(1);
  const archived = await readProjectArchive((await writeProjectArchive(source)).blob);
  const copy = await prepareGame(archived);
  expect(copy.json).toEqual(json);
  for (const preset of presets) {
    const site = await buildSite(p.manifest.name, json, preset, player);
    const bytes = Buffer.from(await site.blob.arrayBuffer());
    expect(
      bytes.equals(
        Buffer.from(await (await buildSite(archived.manifest.name, copy.json, preset, player)).blob.arrayBuffer()),
      ),
    ).toBe(true);
    expect(bytes.toString()).not.toContain('<script>alert');
    if (preset.base !== 'single') expect(Object.keys(unzip(bytes))).toEqual([...site.files.keys()]);
    else expect(bytes.toString()).toContain('<script>' + player.script + '</script>');
  }
});
it('resolves nested prefabs deterministically, including local differences', async () => {
  const p = await project();
  await new EntityEditor(p, studioTypes).edit('Fleet', async (edit) => {
    await fleetWorkshop(edit, 'Street');
  });
  const a = await prepareGame(p.contents());
  expect(a.used).toHaveLength(3);
  expect(a.json).toContain('Beacon');
  expect((await prepareGame(p.contents())).json).toBe(a.json);
});
it('points to a missing link and catches a stale browser snapshot', async () => {
  const p = await project();
  await expect(prepareGame(p.contents())).rejects.toThrow(/Choose a scene/);
  let id = '';
  await p.commit('Scene', async (d) => {
    id = await d.add('scene', 'First', { version: 1, nodes: [] });
    d.set({ entry: projectRef('scene', id) });
  });
  const older = p.contents();
  await p.commit('Change', async (d) => {
    const hud = await d.add('hud', 'Dash', rallyHud());
    await d.write(id, { version: 1, nodes: [], hud: projectRef('hud', hud) });
  });
  await expect(prepareGame(older)).rejects.toThrow(/changed/);
  const now = p.contents();
  for (const [key, d] of Object.entries(now.manifest.documents))
    if (d.kind === 'hud') delete now.manifest.documents[key];
  await expect(prepareGame(now)).rejects.toMatchObject({
    document: id,
    message: expect.stringContaining('missing'),
  });
});

it.each(['drive', 'walk', 'empty'] as const)('publishes the editable %s template', async (key) => {
  const p = await project();
  await applyTemplate(p, key);
  const game = JSON.parse((await prepareGame(p.contents())).json);
  expect(game.layout.nodes.some((n: { name: string }) => n.name === 'Finish')).toBe(true);
  expect(game.layout.nodes.some((n: { drive?: unknown }) => n.drive)).toBe(key === 'drive');
  if (key !== 'empty') {
    expect(game.music.score.length).toBeGreaterThan(0);
    expect(game.hud.widgets.length).toBeGreaterThan(0);
  }
});

it('includes a tiled map, its per-tile score and its distant model once', async () => {
  const p = await project();
  await p.commit('World', async (d) => {
    const music = projectRef('music', await d.add('music', 'Second tile', score('Second tile')));
    const model = projectRef('model', await d.addAsset('model', 'mill.glb', windmill(), 'glb'));
    const hud = projectRef('hud', await d.add('hud', 'Watch', rallyHud()));
    const tiles = [
      emptyTile(0, 0),
      { ...emptyTile(1, 0), music, nodes: [{ ...box('mill'), model, position: [tileSize, 0, 0] }] },
    ];
    const id = await d.add('world', 'Two shores', { version: 1, name: 'Shores', tiles, spawn: [0, 0], hud });
    d.set({ entry: projectRef('world', id) });
  });
  const result = await prepareGame(p.contents());
  const data = JSON.parse(result.json);
  expect(result.used).toHaveLength(4);
  expect(data.layout.tiles[1].music.name).toBe('Second tile');
  expect(Object.keys(data.models)).toEqual([data.layout.tiles[1].nodes[0].model]);
  expect(data.hud).toEqual(rallyHud());
});

import { crossedFinish } from '../examples/studio/publish/finish';
it('counts a fast drive across the gate between frames but misses outside the posts', () => {
  const gate = { position: [0, 1, -12], scale: [8, 1, 1] };
  expect(crossedFinish(gate, { x: 0, z: -9 }, { x: 0, z: -17 })).toBe(true);
  expect(crossedFinish(gate, { x: 5, z: -9 }, { x: 5, z: -17 })).toBe(false);
  expect(crossedFinish(gate, { x: 10, z: -9 }, { x: 0, z: -17 })).toBe(false);
  expect(crossedFinish(gate, { x: -5, z: -16 }, { x: 5, z: -8 })).toBe(true);
  expect(crossedFinish(gate, undefined, { x: 0, z: -16 })).toBe(false);
});
