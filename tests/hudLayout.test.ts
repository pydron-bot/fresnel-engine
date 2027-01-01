import { strip } from '../examples/studio/desk/document';
import { addPass } from '../examples/studio/mission/pass';
import { createGate } from '../examples/studio/logic/sample';
import { keyGate } from '../examples/studio/behavior/sample';
import { park } from '../examples/studio/motion/sample';
import { packLibrary, updateLibrary } from '../examples/studio/team/library';
import { inspect, snapshot, contents } from '../examples/studio/team/review';
import { packMission, readMission, sampleMission } from '../examples/studio/mission/document';
import { fleetWorkshop, studioTypes } from '../examples/studio/project/components';
import { EntityEditor } from '../src/experimental/components';
import { studioEditors } from '../examples/studio/project/editors';
import { StudioSync } from '../examples/studio/project/sync';
import { projectRef } from '../src/experimental/projectManifest';
import { packWorld, unpackWorld, type WorldProjectDocument } from '../src/experimental/projectPack';
import { createWorld, emptyTile, MemoryWorldStore } from '../src/experimental/worldTiles';
import { MemoryProjectBackend, ProjectStore } from '../src/experimental/projectStore';
import { ProjectKinds, hudKind } from '../src/experimental/projectKinds';
import { readFileSync } from 'node:fs';
import { studioStore, workspaceStore } from '../examples/studio/project/kinds';
import { readProjectArchive, writeProjectArchive } from '../src/experimental/projectArchive';
import { ENGINE_VERSION } from '../src/version';
import { it, expect } from 'vitest';
import { hudLayout, hudText, validateHud, type HudDocument, type HudWidget } from '../src/ui/hudLayout';
const control: HudWidget = {
  id: 'a',
  page: 'hud',
  type: 'button',
  box: { horizontal: 'right', vertical: 'bottom', width: 100, height: 44, x: -10, y: -5 },
  color: '#aaaaaa',
  text: { en: 'Run', de: 'Laufen' },
  action: 'emit',
  animation: 'slide',
};
const doc: HudDocument = { version: 1, widgets: [control] };
it('keeps the assigned HUD when the Worlds editor saves a changed tile', async () => {
  const store = workspaceStore(new MemoryProjectBackend()), p = await store.create('Game');
  let id = '', hud = '';
  await p.commit('World', async (draft) => {
    hud = projectRef('hud', await draft.add('hud', 'Race', doc));
    id = await draft.add('world', 'Hill', { version: 1, name: 'Hill', spawn: [0, 0], tiles: [emptyTile(0, 0)], hud });
  });
  const world = new MemoryWorldStore();
  let stamp = '';
  const slot = 'world/hill';
  const sync = new StudioSync(store, [{
    ...studioEditors.find((e) => e.kinds.includes('world'))!,
    list: async () => stamp ? [{ slot, name: 'Hill', stamp, kind: 'world', detail: '' }] : [],
    place: async (_, { data }, from) => {
      const w = await unpackWorld(data as WorldProjectDocument, from);
      await createWorld(world, w.name, w.tiles, w.spawn, w.assets);
      stamp = 'open';
      return slot;
    },
    pack: async (_, { to }) => ({ ...await packWorld(world, to), spawn: [1, 2] }),
  }]);
  await sync.open(p, id);
  stamp = 'edited';
  expect((await sync.pull(p)).updated).toHaveLength(1);
  expect(await p.read(id)).toMatchObject({ spawn: [1, 2], hud });
});

it('warns when a touch menu has no way back, including an empty menu', () => {
  const open: HudWidget = { ...control, action: 'open' };
  const d: HudDocument = { version: 1, widgets: [open] };
  validateHud(d);
  const size = { width: 393, height: 700 };
  expect(hudLayout(d, 'hud', size).issues).toMatchObject([{ ids: ['a'], message: expect.stringMatching(/back/i) }]);
  d.widgets.push({ ...control, page: 'menu', id: 'b' });
  expect(hudLayout(d, 'menu', size).issues[0].message).toMatch(/back/i);
  d.widgets[1].action = 'back';
  expect(hudLayout(d, 'menu', size).issues).toEqual([]);
});

it('keeps anchors inside asymmetric safe areas, including on rotation', () => {
  expect(hudLayout(doc, 'hud', { width: 393, height: 700, safe: { top: 40, bottom: 30 } }).items[0]).toMatchObject({
    left: 283,
    top: 621,
  });
  expect(
    hudLayout(doc, 'hud', { width: 700, height: 393, safe: { left: 44, right: 45, bottom: 12 } }).items[0],
  ).toMatchObject({ left: 545, top: 332 });
});
it('uses only the matching layout override', () => {
  const d: HudDocument = {
    version: 1,
    widgets: [{ ...control, overrides: { tablet: { ...control.box, width: 144 } } }],
  };
  expect(hudLayout(d, 'hud', { width: 800, height: 600 }).items[0].width).toBe(144);
  expect(hudLayout(d, 'hud', { width: 800, height: 599 }).items[0].width).toBe(100);
});
it('flags unsafe, undersized and overlapping controls, ignoring text, touching edges and other pages', () => {
  const d: HudDocument = {
    version: 1,
    widgets: [
      control,
      { ...control, id: 'b', box: { ...control.box, x: -110 } },
      { ...control, id: 'c', type: 'text' },
      { ...control, id: 'd', page: 'menu' },
    ],
  };
  const frame = { width: 400, height: 700 };
  expect(hudLayout(d, 'hud', frame).issues).toEqual([]);
  d.widgets[1].box = { ...control.box, width: 40, x: 4 };
  expect(hudLayout(d, 'hud', frame).issues).toEqual([
    { ids: ['b'], message: expect.stringContaining('safe') },
    { ids: ['b'], message: expect.stringContaining('44') },
    { ids: ['b', 'a'], message: expect.stringContaining('Overlapping') },
  ]);
});
it('localizes literal values, falling back by region then first language, and measures the widest label', () => {
  const w = { ...control, binding: 'name', text: { en: 'Run {value}', de: 'W {value}' } };
  const state = { name: '$&' };
  expect(hudText(w, 'de-AT', state).label).toBe('W $&');
  expect(hudText(w, 'it', {}).label).toBe('Run —');
  expect(hudText(w, 'en', state, (s) => (s.startsWith('W') ? 20 : 10)).lang).toBe('de');
});
it('rejects invalid dimensions, duplicates, empty accessible names and future formats', () => {
  validateHud(doc);
  for (const patch of [
    { box: { ...control.box, width: 0 } },
    { id: '' },
    { action: 'toggle' },
    { text: { en: '{value}' } },
    { overrides: { phone: control.box } },
    { max: NaN },
  ]) {
    expect(() => validateHud({ ...doc, widgets: [{ ...control, ...patch }] })).toThrow();
  }
  expect(() => validateHud({ ...doc, widgets: [control, control] })).toThrow();
  expect(() => validateHud({ ...doc, version: 2 })).toThrow();
});

it('persists in the project UI folder, validates edits and restores across reload and undo', async () => {
  const store = new ProjectStore(new MemoryProjectBackend(), { kinds: new ProjectKinds().with(hudKind) });
  const p = await store.create('Game');
  let id = '';
  await p.commit('Interface', async (draft) => {
    id = await draft.add('hud', 'Race', doc);
  });
  expect(p.manifest.documents[id].path).toBe('UI/Race.hud.json');
  await expect(
    p.commit('Broken', (draft) => draft.write(id, { version: 1, widgets: [control, control] })),
  ).rejects.toThrow();
  await p.commit('Clear', (draft) => draft.write(id, { version: 1, widgets: [] }));
  const { project } = await store.open(p.id);
  expect(await project.undo()).toBe(true);
  expect(await project.read(id)).toEqual(doc);
});

it('keeps the original game project whole, then transports a HUD alongside all its documents', async () => {
  const store = workspaceStore(new MemoryProjectBackend());
  const original = new Blob([readFileSync('tests/fixtures/formats/game-project-v1.fresnel.zip')]);
  const before = await readProjectArchive(original, { kinds: store.kinds });
  const p = await store.add(before);
  // A save records the current engine version. Compare both writers on the same release.
  const base = studioStore(new MemoryProjectBackend());
  const classic = await base.add(await readProjectArchive(original, { kinds: base.kinds }));
  const roundtrip = (await writeProjectArchive(p.contents())).blob;
  const classicBytes = Buffer.from(await (await writeProjectArchive(classic.contents())).blob.arrayBuffer());
  expect(Buffer.from(await roundtrip.arrayBuffer()).equals(classicBytes)).toBe(true);
  const current = await readProjectArchive(roundtrip, { kinds: store.kinds });
  expect(current.manifest).toEqual({
    ...before.manifest,
    engine: { ...before.manifest.engine, saved: ENGINE_VERSION },
  });
  for (const id of Object.keys(before.manifest.documents)) expect(await current.text(id)).toBe(await before.text(id));
  let id = '';
  await p.commit('Interface', async (draft) => {
    id = await draft.add('hud', 'Race', doc);
  });
  const fleet = new EntityEditor(p, studioTypes);
  let street = '';
  await fleet.edit('Add vehicles', async (edit) => {
    street = (await fleetWorkshop(edit, 'Fleet workshop')).street;
  });
  const scene = Object.keys(p.manifest.documents).find((key) => p.manifest.documents[key].kind === 'scene')!;
  const mission = sampleMission(scene, await p.read(scene));
  let route = '';
  await p.commit('Add a mission', async (draft) => {
    route = await draft.add('studio-mission', 'Relay', await packMission(draft, mission));
  });
  const library = await store.create('Shared interfaces');
  let shared = '';
  await library.commit('Dashboard', async (draft) => { shared = await draft.add('hud', 'Road', doc); });
  const pack = await packLibrary(await snapshot(library.contents()), [shared], '1.0.0');
  const review = updateLibrary(await snapshot(p.contents()), pack);
  // This old fixture deliberately lost a score. The review must find it before and after installation, and say it was so.
  expect(inspect(pack)).toEqual([]);
  expect(inspect(await snapshot(p.contents()))).toEqual(['Dead Air · Repair missions[0].sound.pressure (Lost tune).']);
  expect(review.issues).toEqual([]);
  expect(review.notes).toEqual(['Already broken before this: Dead Air · Repair missions[0].sound.pressure (Lost tune).']);
  await p.replace(contents(review.result, [p.contents(), library.contents()]), 'Install library');
  let gate!: Awaited<ReturnType<typeof keyGate>>;
  await fleet.edit('Add a gate behavior', async (edit) => {
    gate = await keyGate(edit);
  });
  let logic!: Awaited<ReturnType<typeof createGate>>;
  await fleet.edit('Add a gate with a logic graph', async (edit) => {
    logic = await createGate(edit);
  });
  let walk!: Awaited<ReturnType<typeof park>>;
  await fleet.edit('Add a walking character', async (edit) => {
    walk = await park(edit, new Uint8Array(readFileSync('examples/public/studio-samples/park-bench.glb')).buffer);
  });
  const story = await addPass(p);
  const song = Object.keys(p.manifest.documents).find((key) => p.manifest.documents[key].kind === 'music')!;
  const mix = { version: 1, tracks: [strip(projectRef('music', song))] };
  let mixId = '';
  await p.commit('Add a mix', async (draft) => {
    mixId = await draft.add('studio-mix', 'Radio', mix);
  });
  const town = Object.keys(p.manifest.documents).find((key) => p.manifest.documents[key].kind === 'curbside-map')!;
  let game = '';
  await p.commit('Connect the starting town', async (draft) => {
    game = await draft.add('studio-game', 'Road trip', {
      version: 1, family: 'curbside', title: 'Road trip', first: projectRef('curbside-map', town),
      roads: [], props: [], weapons: {},
    });
  });
  const { blob } = await writeProjectArchive(p.contents());
  const other = workspaceStore(new MemoryProjectBackend());
  const saved = await other.add(await readProjectArchive(blob, { kinds: other.kinds }));
  expect(new Set(Object.values(saved.manifest.documents).map((d) => d.kind))).toEqual(
    new Set(other.kinds.documents.keys()),
  );
  expect(await saved.read(id)).toEqual(doc);
  expect(await saved.read(shared)).toEqual(doc);
  expect(await saved.read(mixId)).toEqual(mix);
  expect(await saved.read(story)).toEqual(await p.read(story));
  expect(await saved.read(game)).toEqual(await p.read(game));
  expect(saved.manifest.entry).toBe(projectRef('studio-story', story));
  expect(await saved.read(logic.graph)).toEqual(await p.read(logic.graph));
  expect(await new EntityEditor(saved, studioTypes).resolve(logic.scene)).toEqual(await fleet.resolve(logic.scene));
  expect(await saved.read(gate.script)).toEqual(await p.read(gate.script));
  expect(await new EntityEditor(saved, studioTypes).resolve(gate.scene)).toEqual(await fleet.resolve(gate.scene));
  expect(await saved.read(walk.graph)).toEqual(await p.read(walk.graph));
  expect(await saved.read(walk.setup)).toEqual(await p.read(walk.setup));
  expect(await new EntityEditor(saved, studioTypes).resolve(walk.scene)).toEqual(await fleet.resolve(walk.scene));
  expect(await readMission(saved, route)).toEqual(mission);
  const restored = await new EntityEditor(saved, studioTypes).resolve(street);
  expect(restored.issues).toEqual([]);
  expect(restored.entities[1].components.equipment.bar).toBe('patrol');
  expect(restored).toEqual(await fleet.resolve(street));
  expect(await saved.references()).toEqual(await p.references());
});
