import { SceneRuntime } from '../src/experimental/runtime';
import { applyTemplate } from '../examples/studio/publish/templates';
import { readFileSync } from 'node:fs';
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
import { buildSite, presets, shortName } from '../examples/studio/publish/site';
import { reached } from '../examples/studio/publish/gate';
import { padKeys } from '../examples/studio/publish/gamepad';
import { icon } from '../scripts/studio-player.mjs';
import { manifestProblems } from '../src/vite/manifest';
import { box } from '../src/experimental/scene';
import { emptyTile, tileSize } from '../src/experimental/worldTiles';
import { score, windmill, unzip } from './helpers/projects';

const project = () => workspaceStore(new MemoryProjectBackend()).create('Race </script><script>alert(1)</script>');
const player = {
  script: 'console.log("play")',
  icons: Object.fromEntries([180, 192, 512].map((n) => [n + '.png', icon(n)])),
};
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
    const site = await buildSite(p.manifest, json, preset, player);
    const bytes = Buffer.from(await site.blob.arrayBuffer());
    expect(
      bytes.equals(
        Buffer.from(await (await buildSite(archived.manifest, copy.json, preset, player)).blob.arrayBuffer()),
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

it('opens both rails and all nine pickets before the walker reaches the trail gate', async () => {
  const p = await project();
  await applyTemplate(p, 'walk');
  const { layout } = JSON.parse((await prepareGame(p.contents())).json);
  const opened = new Set<string>();
  const sim = new SceneRuntime(layout, {
    onRule: (id, action) => {
      if (action.do === 'open') opened.add(id);
    },
  });
  sim.keys.add('KeyW');
  for (let i = 0; i < 60; i++) sim.step();
  expect(opened.size).toBe(0);
  for (let i = 0; i < 75; i++) sim.step();
  expect(sim.player.z).toBeGreaterThan(-1);
  expect(opened.size).toBe(11);
  for (let i = 0; i < 190; i++) sim.step();
  expect(sim.player.z).toBeLessThan(-12);
  sim.dispose();
});

it('gives every object on Open ground a distinct name', async () => {
  const p = await project();
  await applyTemplate(p, 'empty');
  const { layout } = JSON.parse((await prepareGame(p.contents())).json);
  const names = layout.nodes.map((n: { name: string }) => n.name);
  expect(new Set(names).size).toEqual(names.length);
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

const text = (bytes?: ArrayBuffer) => new TextDecoder().decode(bytes);
const pwa = presets.find((p) => p.id === 'pwa')!;
it('installs as a whole app, with the engine\u2019s own worker, and is told apart from every other game', async () => {
  const one = await project(),
    two = await project();
  const build = (p: typeof one, json = '{}') => buildSite(p.manifest, json, pwa, player);
  const { files } = await build(one);
  const manifest = JSON.parse(text(files.get('game.webmanifest')));
  expect(manifestProblems(manifest, (path) => (files.has(path) ? new Uint8Array(files.get(path)!) : null))).toEqual([]);
  expect(manifest.name).toBe(one.manifest.name);
  expect(manifest.id).not.toBe(JSON.parse(text((await build(two)).files.get('game.webmanifest'))).id);
  const page = text(files.get('index.html'));
  for (const tag of ['rel="manifest"', 'rel="apple-touch-icon" href="./180.png"', 'name="apple-mobile-web-app-capable"', 'viewport-fit=cover']) expect(page).toContain(tag);
  const worker = text(files.get('sw.js'));
  const listed = JSON.parse(/const files = (\[.*?\])\.map/.exec(worker)![1]);
  expect(listed.sort()).toEqual([...files.keys()].filter((f) => f !== 'sw.js').sort());
  expect(worker).toContain('fresnel-launches:');
  expect(text((await build(one)).files.get('sw.js'))).toBe(worker);
  expect(text((await build(one, '{"name":"changed"}')).files.get('sw.js'))).not.toBe(worker);
});
it('writes any name and text into the page without letting it out of its place', async () => {
  const nasty = '</title></script><script>alert(1)</script><!--<script> "Über\u2028 \'Käse\'" &amp; \u{1f980}';
  const p = await project();
  await p.commit('Scene', async (d) => {
    const hud = rallyHud();
    hud.widgets[0].text = { en: nasty.slice(0, 60) };
    const id = await d.add('scene', nasty.slice(0, 90).replace('\u2028', ''), {
      version: 1,
      nodes: [{ ...box('a'), name: '</script><script>alert(2)</script>' }],
      hud: projectRef('hud', await d.add('hud', 'Dash', hud)),
    });
    d.set({ entry: projectRef('scene', id) });
  });
  const { json } = await prepareGame(p.contents());
  for (const preset of presets) {
    const site = await buildSite({ id: 'p-1', name: nasty }, json, { ...preset, subtitle: nasty }, { ...player, script: 'a="</script><!--"' });
    const page = text(site.files.get('index.html'));
    expect(page.match(/<script/g)).toHaveLength(2);
    expect(page.match(/<\/script/g)).toHaveLength(2);
    expect(page).not.toContain('<!--');
    const data = JSON.parse(/id="data">(.*?)<\/script>/s.exec(page)![1]);
    expect(data.layout.nodes[0].name).toBe('</script><script>alert(2)</script>');
    if (preset.id === 'pwa') expect(JSON.parse(text(site.files.get('game.webmanifest'))).name).toBe(nasty);
  }
  await expect(buildSite({ id: 'p-1', name: 'A' }, json, { ...pwa, accent: 'red}</style>' }, player)).rejects.toThrow('Choose a six-digit accent color.');
});
it('shortens a name to what fits under an icon, at a word where it can', () => {
  expect(shortName('Sunrise')).toBe('Sunrise');
  expect(shortName('Night shift at the relay')).toBe('Night shift');
  expect(shortName('Nachtschichtrelais')).toBe('Nachtschicht');
  expect(shortName('🦀'.repeat(9))).toBe('🦀'.repeat(6));
});
it('names a missing model and the file that needs it, and stops before a game no browser could open', async () => {
  const p = await project();
  let model = '';
  await p.commit('Scene', async (d) => {
    model = await d.addAsset('model', 'mill.glb', windmill(), 'glb');
    const id = await d.add('scene', 'Yard', { version: 1, nodes: [{ ...box('a'), model: projectRef('model', model) }] });
    d.set({ entry: projectRef('scene', id) });
  });
  const lost = p.contents();
  delete lost.manifest.assets[model];
  await expect(prepareGame(lost)).rejects.toMatchObject({ message: expect.stringContaining('Yard'), missing: projectRef('model', model) });
  const huge = p.contents();
  huge.manifest.assets[model].bytes = 201 << 20;
  huge.asset = () => Promise.reject(Error('read it all the same'));
  await expect(prepareGame(huge)).rejects.toThrow(/200 MB/);
  // Studio offers to open what the error names. A model has no editor of its own, so it is the scene that holds it.
  await expect(prepareGame(huge)).rejects.toMatchObject({ document: huge.manifest.entry!.split(':')[2] });
});
it('sees a gate reached between two pictures, from either side, turned, and not beside it', () => {
  const gate = { position: [10, 3, -12], scale: [8, 1, 1], rotation: [0, 0, 0, 1] };
  const at = (x: number, z: number) => ({ x, z });
  expect(reached(gate, at(10, 0), at(10, -5))).toBe(false);
  expect(reached(gate, at(10, -5), at(10, -11))).toBe(true);
  expect(reached(gate, at(8, -5), at(12, -30))).toBe(true);
  expect(reached(gate, at(8, -30), at(12, -5))).toBe(true);
  expect(reached(gate, at(20, -5), at(20, -30))).toBe(false);
  expect(reached(gate, at(20, -12), at(20, -12))).toBe(false);
  // A corner cut diagonally: outside the posts where it passes the line, or between them.
  expect(reached(gate, at(20, -9), at(10, -17))).toBe(false);
  expect(reached(gate, at(5, -16), at(15, -8))).toBe(true);
  const turned = { ...gate, rotation: [0, Math.SQRT1_2, 0, Math.SQRT1_2] };
  expect(reached(turned, at(0, -12), at(30, -13))).toBe(true);
  expect(reached(turned, at(10, 0), at(10, -5))).toBe(false);
  expect(reached(turned, at(0, 0), at(30, 0))).toBe(false);
});
it('drives and walks with a gamepad', () => {
  const pad = (axes: number[], ...down: number[]) => ({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })) });
  expect(padKeys(pad([0.1, -0.2]), true)).toEqual([]);
  expect(padKeys(pad([-0.8, -0.9], 7), true)).toEqual(['KeyA', 'KeyW']);
  expect(padKeys(pad([0, 0], 6, 15), true)).toEqual(['KeyD', 'KeyS']);
  expect(padKeys(pad([0.8, -0.9]), false)).toEqual(['ArrowRight', 'KeyW']);
});
it('publishes a project that an earlier release saved, once it has a start', async () => {
  const s = workspaceStore(new MemoryProjectBackend());
  const p = await s.add(await readProjectArchive(new Blob([readFileSync('tests/fixtures/formats/game-project-v1.fresnel.zip')]), { kinds: s.kinds }));
  const of = (kind: string) => Object.entries(p.manifest.documents).find(([, d]) => d.kind === kind)![0];
  for (const [kind, files] of [['scene', 3], ['world', 2]] as const) {
    await p.commit('Start', (d) => d.set({ entry: projectRef(kind, of(kind)) }));
    const game = await prepareGame(p.contents());
    expect(game.used).toHaveLength(files);
    expect(Object.keys(JSON.parse(game.json).models)).toHaveLength(1);
  }
  await p.commit('Start', (d) => d.set({ entry: projectRef('curbside-map', of('curbside-map')) }));
  await expect(prepareGame(p.contents())).rejects.toThrow(/Choose a scene/);
});
it('counts a fast drive across the gate between frames but misses outside the posts', () => {
  const gate = { rotation: [0,0,0,1], position: [0, 1, -12], scale: [8, 1, 1] };
  expect(reached(gate, { x: 0, z: -9 }, { x: 0, z: -17 })).toBe(true);
  expect(reached(gate, { x: 5, z: -9 }, { x: 5, z: -17 })).toBe(false);
  expect(reached(gate, { x: 10, z: -9 }, { x: 0, z: -17 })).toBe(false);
  expect(reached(gate, { x: -5, z: -16 }, { x: 5, z: -8 })).toBe(true);
  expect(reached(gate, { x: 0, z: -16 }, { x: 0, z: -16 })).toBe(false);
});
