import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import {
  ComponentTypes,
  EntityEditor,
  MemoryProjectBackend,
  ProjectStore,
  ProjectKinds,
  entitiesKind,
  readProjectArchive,
  writeProjectArchive,
  projectRef,
} from 'fresnel-engine/experimental';
import { builtins } from '../examples/studio/project/components';
import { installedExtensions, installExtension, loadExtensions, readExtension, removeExtension, sortExtensions } from '../examples/studio/project/extensions';
import { prepareGame, extensionPreset } from '../examples/studio/publish/game';

const pack = readFileSync('external/pit-kit/pit-kit.studio.json', 'utf8');
const item = readExtension(pack);
const types = new ComponentTypes([...builtins, item.type]);
const store = (installed: boolean) =>
  new ProjectStore(new MemoryProjectBackend(), {
    kinds: new ProjectKinds().with(
      entitiesKind(installed ? types : builtins),
      ...(installed ? [item.document] : []),
    ),
  });
it('isolates invalid packages, rejects incompatible versions and limits preset bindings', () => {
  const bad = [
    '{',
    pack.replace('"api": 1', '"api": 2'),
    pack.replace('"engine": 9', '"engine": 8'),
    pack.replace('1.0.0', 'old'),
    pack.replace('"goal":', '"constructor":'),
    pack.replace('"seconds": "goal"', '"seconds": "paint"'),
    pack.replace('300', '9999'),
    pack.replace('web', 'javascript'),
  ];
  for (const text of bad) expect(() => readExtension(text)).toThrow();
  const { usable, unusable } = sortExtensions([...bad, pack]);
  expect(usable.map((p) => p.id)).toEqual(['pit-kit']);
  expect(unusable).toHaveLength(bad.length);
  expect(unusable[0]).toMatchObject({ name: 'Unreadable extension', why: 'This is not an extension file.' });
  expect(unusable[2]).toMatchObject({ name: 'Pit Kit', why: 'This Studio supports API 1 for engine 9.' });
  expect(() => loadExtensions([pack, pack])).toThrow(/Already/);
  expect(() => readExtension(' '.repeat(32769))).toThrow(/32 KB/);
  expect(() => item.apply({ goal: 0 })).toThrow(/at least/);
  expect(item.apply({ goal: 3 })).toMatchObject({ seconds: 3, accent: '#ffc55e' });
});
it('keeps settings and components in a project that travels without the extension, including through edits', async () => {
  const project = await store(true).create('Challenge');
  let settings = '',
    street = '';
  await new EntityEditor(project, types).edit('Trial', async (edit) => {
    settings = await edit.draft.add(item.document.kind, 'Trial', { version: 1, values: { goal: 45 } });
    const doc = await edit.create('Street', 'Scenes');
    street = doc.id;
    doc.add('Car', { components: { vehicle: {}, [item.type.name]: { goal: 12 } } });
    edit.draft.set({ entry: projectRef('entities', street) });
  });
  const archive = await writeProjectArchive(project.contents());
  const offline = store(false);
  const p = await offline.add(await readProjectArchive(archive.blob, { kinds: offline.kinds }));
  await new EntityEditor(p, builtins).edit('Tree', async (edit) => {
    edit.open(street).add('Tree', { components: { block: {} } });
  });
  expect(await p.read(settings)).toEqual({ version: 1, values: { goal: 45 } });
  expect(await p.text(street)).toContain('"goal": 12');
  await expect(prepareGame(p.contents(), builtins)).rejects.toThrow(/extension/);
  const next = store(true);
  const after = await next.add(
    await readProjectArchive((await writeProjectArchive(p.contents())).blob, { kinds: next.kinds }),
  );
  const game = await prepareGame(after.contents(), types);
  expect((await extensionPreset(after.contents(), game, item)).seconds).toBe(12);
  expect(game.skipped).toBe(1);
});
it('includes a settings document only for the preset that uses it and never changes the source', async () => {
  const p = await store(true).create('Timer');
  await p.commit('Race', async (d) => {
    const entry = await d.add('scene', 'Race', { version: 1, nodes: [] });
    await d.add(item.document.kind, 'Event', { version: 1, values: { banner: 'Moonlight', goal: 40 } });
    d.set({ entry: projectRef('scene', entry) });
  });
  const game = await prepareGame(p.contents());
  expect(game.skipped).toBe(1);
  expect(await extensionPreset(p.contents(), game, item)).toMatchObject({ seconds: 40, subtitle: 'Moonlight' });
  expect(game.skipped).toBe(0);
  expect(game.used).toHaveLength(2);
  expect(p.undoLabel).toBe('Race');
});

afterEach(() => vi.unstubAllGlobals());
it('keeps a package it cannot use until somebody removes it, and what another tab installed meanwhile', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
  const newer = pack.replace('"engine": 9', '"engine": 10');
  data.set('studio:extensions:1', JSON.stringify([newer]));
  expect(installedExtensions().usable).toEqual([]);
  const other = readExtension(pack.replace('"id": "pit-kit"', '"id": "night-kit"'));
  installExtension(other); // another tab
  installExtension(item);
  expect(installedExtensions().usable.map((e) => e.id)).toEqual(['night-kit', 'pit-kit']);
  expect(installedExtensions().unusable.map((e) => e.text)).toEqual([newer]);
  expect(() => installExtension(item)).toThrow(/Already/);
  removeExtension(newer);
  removeExtension(other.text);
  expect(installedExtensions()).toMatchObject({ usable: [{ id: 'pit-kit' }], unusable: [] });
  data.set('studio:extensions:1', '{"not":"a list"}');
  expect(installedExtensions().usable).toEqual([]);
});
it('takes labels and texts as they are, never as markup or as code', () => {
  const nasty = '<img src=x onerror=alert(1)>';
  const text = pack.replaceAll('Sunset challenge', nasty).replace('"Pit Kit"', JSON.stringify(nasty));
  const e = readExtension(text);
  expect(e.title).toBe(nasty);
  expect(e.apply({}).subtitle).toBe(nasty); // Escaped where the page is written: studioExport.test.ts.
  for (const accent of ['red;}</style><script>', 'url(//example.com)']) expect(() => e.apply({ paint: accent })).toThrow();
  expect(() => readExtension(pack.replace('"fields": {', '"fields": { "__proto__x": {},'))).toThrow(/field names/);
});
