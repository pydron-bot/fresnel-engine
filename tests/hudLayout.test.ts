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
  const { MemoryProjectBackend, ProjectStore } = await import('../src/experimental/projectStore');
  const store = new ProjectStore(new MemoryProjectBackend());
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
