import { expect, it } from 'vitest';
import { EntityEditor, MemoryProjectBackend } from 'fresnel-engine/experimental';
import { extractPrefab, fleetWorkshop, studioTypes } from '../examples/studio/project/components';
import { workspaceStore } from '../examples/studio/project/kinds';
import { issueLines } from '../examples/studio/shell/entityIssues';
import { Quaternion, Vector3 } from 'three';
import { entityLayout, setSurfacePose } from '../examples/studio/shell/entityLayout';
import { nodes, spec } from '../examples/studio/shell/document';
import { encodeScene } from '../src/experimental/scene';

async function fleet() {
  const store = workspaceStore(new MemoryProjectBackend());
  const project = await store.create('Fleet');
  const editor = new EntityEditor(project, studioTypes);
  let ids!: Awaited<ReturnType<typeof fleetWorkshop>>;
  await editor.edit('Street', async (edit) => {
    ids = await fleetWorkshop(edit, 'Street');
  });
  const scene = async () => nodes(entityLayout(await editor.resolve(ids.street)));
  return { ...ids, editor, project, scene };
}

it('plays shared handling and body changes while preserving each patrol detail', async () => {
  const { editor, scene, street, base, car, unit } = await fleet();
  const initial = await scene();
  const root = (await editor.resolve(base)).entities[0].path;
  await editor.edit('Tune vehicle', (edit) => {
    const doc = edit.open(base);
    doc.set(root, 'vehicle.grip', 1.23);
    doc.set(root, 'vehicle.wing', true);
    doc.set(root, 'paint.color', '#ffcc11');
  });
  const layout = entityLayout(await editor.resolve(street));
  expect(() => encodeScene(layout)).not.toThrow();
  const all = nodes(layout);
  for (const [id, color, beacons] of [
    [car, '#ffcc11', 0],
    [unit, '#1656b6', 2],
  ] as const) {
    const parts = all.filter((n) => n.visualOf === id);
    expect(parts.find((n) => n.name === 'Wing')?.surface.color).toBe(color);
    expect(parts.filter((n) => n.name === 'Beacon')).toHaveLength(beacons);
    const drive = all.find((n) => n.id === id)!.drive!;
    expect(drive.grip).toBe(1.23);
    expect(spec(drive).latAccel).toBeGreaterThan(spec(initial.find((n) => n.id === id)!.drive!).latAccel);
  }
  expect((await editor.read(street)).entities).toHaveProperty(unit);
  expect(Object.keys((await editor.read(street)).entities)).toHaveLength(2);
});

it('hands a change up one level and undoes both files together', async () => {
  const { editor, project, street, police, unit, patrol, scene } = await fleet();
  const bar = async () =>
    (await editor.resolve(police)).entities.find((e) => e.path === patrol)!.components.equipment.bar;
  await editor.edit('Change bar', (e) => e.open(street).set(unit, 'equipment.bar', 'amber'));
  const before = await editor.read(street);
  await editor.edit('Promote', (e) => e.open(street).apply(unit, 'equipment.bar'));
  expect(await bar()).toBe('amber');
  expect(await editor.read(street)).not.toEqual(before);
  await project.undo();
  expect(await bar()).toBe('patrol');
  expect(await editor.read(street)).toEqual(before);
  await project.redo();
  expect(await bar()).toBe('amber');
  expect((await scene()).find((n) => n.name === 'Beacon')?.surface.color).toBe('#ffad10');
});

it('refuses out-of-range edits without changing the scene or history', async () => {
  const { editor, project, street, car } = await fleet();
  const prior = project.commitId;
  await expect(editor.edit('Tune', (e) => e.open(street).set(car, 'vehicle.grip', 1.4))).rejects.toThrow();
  expect(project.commitId).toBe(prior);
});

it('says what has no effect in words, once for each thing and with the names people gave', async () => {
  const { editor, project, street, base, police, car, unit } = await fleet();
  const lines = async (id = street) => (await issueLines(project, editor, await editor.resolve(id), id)).map((l) => l.text);
  expect(await lines()).toEqual([]);
  const root = (await editor.resolve(base)).entities[0].path;
  await editor.edit('Paint', (e) => e.open(street).set(car, 'paint.color', '#123456'));
  await editor.edit('No paint', (e) => e.open(base).removeComponent(root, 'paint'));
  expect((await lines()).sort()).toEqual([
    '“Patrol car” changes Paint, which its prefab no longer has. The change is kept. (in Police variant)',
    '“Road car” changes Paint, which its prefab no longer has. The change is kept.',
  ]);
  await project.undo();
  await project.commit('Remove', (d) => d.remove(police));
  expect(await lines()).toEqual(['The prefab “Police variant” is missing, so an instance of it is empty here.']);
  await editor.edit('Name', (e) => e.open(street).rename(unit, 'Unit 7'));
  expect(await lines()).toEqual(['The prefab “Police variant” is missing, so “Unit 7” is empty here.']);
});

it('leaves a place in the scene to the scene when a part becomes a prefab or a variant', async () => {
  const { editor, project, street, unit } = await fleet();
  const state = async (id: string, path: string) => (await editor.resolve(id)).entities.find((e) => e.path === path)!.components.transform;
  let van = '', shared = '', variant = '';
  await editor.edit('Van', (e) => void (van = e.open(street).add('Van', { components: { vehicle: {}, transform: { position: [6, 0, 2], yaw: 90 } } })));
  await editor.edit('Prefab', async (e) => void (shared = (await extractPrefab(e.open(street), van, 'Van')).id));
  await editor.edit('Variant', async (e) => void (variant = (await extractPrefab(e.open(street), unit, 'Unit')).id));
  expect(await state(street, van)).toEqual({ position: [6, 0, 2], yaw: 90 });
  expect(await state(shared, van)).toEqual({ position: [0, 0, 0], yaw: 0 });
  expect(await state(street, unit)).toEqual({ position: [1.55, 0, 0], yaw: 0 });
  expect(await state(variant, unit)).toEqual({ position: [0, 0, 0], yaw: 0 });
  expect((await editor.read(variant)).entities[unit]).toMatchObject({ changes: {} });
  // Something without a place of its own still becomes a prefab.
  let idea = '';
  await editor.edit('Idea', (e) => void (idea = e.open(street).add('Idea')));
  await editor.edit('Prefab', async (e) => void (await extractPrefab(e.open(street), idea, 'Idea')));
  expect((await editor.resolve(street)).issues).toEqual([]);
  expect(project.undoLabel).toBe('Prefab');
});

it('snaps two linked instances in one edit, keeps inherited headings and restores both with undo', async () => {
  const { editor, project, street, car, unit, base, scene } = await fleet();
  await editor.edit('Change one paint', e => e.open(street).set(unit, 'paint.color', '#eecc44'));
  const before = await editor.read(street);
  const source = await editor.read(base);
  const rotation = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.25);
  await editor.edit('Place on surface', edit => {
    const doc = edit.open(street);
    for (const [i, id] of [car, unit].entries()) {
      setSurfacePose(doc, {
        id, position: new Vector3(4 * i, 3, 1), rotation,
        point: new Vector3(), normal: new Vector3(0, 1, 0), join: 'face',
      }, null);
      expect(doc.field(id, 'transform.yaw').from).not.toBe('here');
    }
  });
  const items = await scene();
  for (const [i, id] of [car, unit].entries()) {
    const n = items.find(n => n.id === id)!;
    expect(n.position).toEqual([4 * i, 3, 1]);
    expect(new Quaternion(...n.rotation).angleTo(rotation)).toBeLessThan(1e-6);
  }
  expect((await editor.resolve(street)).entities.find(e => e.path === unit)!.components.paint.color).toBe('#eecc44');
  expect(await editor.read(base)).toEqual(source);
  await project.undo();
  expect(await editor.read(street)).toEqual(before);
});
