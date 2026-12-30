import type { GameProject } from '../../../src/experimental/projectStore';
import { projectRef, parseProjectRef, type ProjectRef } from '../../../src/experimental/projectManifest';
import { encodeMap } from '../../curbside-city/workshop/roads';
import type { MapFile } from '../../curbside-city/workshop/mapFile';
import { newCurbsideTown } from '../curbsideMaker';
import { addActivity } from '../curbsideTasks';
import { makeMap, MAP_META } from '../../tethered/src/sim/map';
import { mapToData } from '../../tethered/src/sim/mapio';
import { addFile } from '../project/files';
import { ask, button, choose, make, pickFile, sheet, size } from '../project/sheet';
import { campaign, kind, mapsOf, mapKind, knobs, validateGame, type Setting, type Family, type End } from './book';
import { preview, publish } from './publish';

async function newMap(project: GameProject, f: Family) {
  const driving = f === 'curbside';
  const base = driving
    ? ''
    : await choose(
        'Start with an arena',
        'Edit this copy in TETHER.',
        Object.entries(MAP_META).map(([value, m]) => ({ label: m.name, value })),
      );
  if (base === undefined) return;
  const name = await ask(driving ? 'New town' : 'New arena', 'Name', '', 'Add');
  if (!name) return;
  const ids = new Set<string>();
  for (const m of mapsOf(project, f)) ids.add((await project.read<{ id: string }>(m.id)).id);
  const data = driving
    ? JSON.parse(encodeMap(newCurbsideTown(name, (id) => ids.has(id))))
    : { ...mapToData(makeMap(base)), name, id: 'custom:stage-' + crypto.randomUUID().slice(0, 12) };
  await project.commit('Add ' + name, async (draft) => {
    draft.needs(f);
    await draft.add(mapKind(f), name, data);
  });
}

type Maps = ReturnType<typeof mapsOf>;
const selectMap = (maps: Maps, title: string) =>
  choose(
    title,
    '',
    maps.map((m) => ({ label: m.name, value: m })),
  );
async function end(project: GameProject, maps: Maps, title: string): Promise<End | undefined> {
  const m = maps.length === 1 ? maps[0] : await selectMap(maps, title);
  if (!m) return;
  const { roads } = await project.read<MapFile>(m.id);
  const nodes = roads.nodes.filter((n) =>
    roads.edges.some(
      (e) =>
        (!e.access || String(e.access) === 'open') &&
        ((e.a === n.id && e.lanes[0]) || (e.b === n.id && e.lanes[1])),
    ),
  );
  if (!nodes.length) throw Error('Add an open street in ' + m.name + ' first.');
  const node = await choose(
    m.name,
    'Choose the junction where the road arrives and leaves.',
    nodes.map((n) => ({
      label: n.id,
      note: Math.round(n.x) + ' east · ' + Math.round(n.z) + ' south',
      value: n.id,
    })),
  );
  if (node) return { town: m.ref, node };
}

async function position(name: string, x: number, z: number, model = false) {
  return sheet<{ x: number; z: number; heading: number; scale: number; solid: boolean }>(
    name,
    'In metres from the map centre. Negative values go west and north.',
    (box, done) => {
      const form = make('form');
      function field(title: string, v: number) {
        const label = make('label', title),
          input = make('input');
        input.type = 'number';
        input.step = 'any';
        input.value = String(v);
        input.required = true;
        label.append(input);
        form.append(label);
        return input;
      }
      const a = field('East', x),
        b = field('South', z);
      const angle = model ? field('Rotation in degrees', 0) : null,
        scale = model ? field('Scale', 1) : null;
      const solid = make('select');
      solid.append(new Option('Solid', 'yes'), new Option('Pass through', 'no'));
      if (model) {
        const label = make('label', 'Collision');
        label.append(solid);
        form.append(label);
      }
      const submit = make('button', model ? 'Place model' : 'Add job', 'primary');
      form.onsubmit = (e) => {
        e.preventDefault();
        done({
          x: a.valueAsNumber,
          z: b.valueAsNumber,
          heading: ((angle?.valueAsNumber ?? 0) * Math.PI) / 180,
          scale: scale?.valueAsNumber ?? 1,
          solid: solid.value === 'yes',
        });
      };
      form.append(submit);
      box.append(form);
    },
  );
}

async function place(project: GameProject, maps: Maps, s: Setting) {
  const m = await selectMap(maps, 'Place in town');
  if (!m) return;
  const models = Object.entries(project.manifest.assets).filter(([, a]) => a.kind === 'model');
  const source = models.length
    ? await choose('Choose a model', '', [
        ...models.map(([value, a]) => ({ label: a.name, value })),
        { label: 'Import GLB', value: 'new' },
      ])
    : 'new';
  if (!source) return;
  let id: string | undefined = source;
  if (source === 'new') {
    const file = await pickFile('.glb');
    if (!file) return;
    id = (await addFile(project, file)).model;
  }
  if (!id) throw Error('Choose a GLB model.');
  const p = await position(project.manifest.assets[id].name, 0, 16, true);
  if (!p) return;
  s.props.push({ town: m.ref, model: projectRef('model', id), ...p });
  await campaign(project, s).level(maps.indexOf(m));
}
async function job(project: GameProject, maps: Maps) {
  const m = await selectMap(maps, 'Job in town');
  if (!m) return;
  const title = await ask('New job', 'Job title', '', 'Next');
  if (!title) return;
  const town = structuredClone(await project.read<MapFile>(m.id));
  const pos = await position('Reach the marker', 0, 5);
  if (!pos) return;
  const i = addActivity(town, 'jobs', [pos.x, pos.z]);
  town.content!.jobs[i].title = title;
  await project.commit('Add job', (d) => d.write(m.id, JSON.parse(encodeMap(town))));
}

async function weapon(s: Setting) {
  const spec = await choose(
    'Weapon settings',
    'Applies to every arena.',
    knobs.map((k) => ({ label: k.path, note: String(s.weapons[k.path] ?? k.def), value: k })),
  );
  if (!spec) return;
  const n = await ask(
    spec.path,
    'Default ' + spec.def + ' · maximum ' + spec.max,
    String(s.weapons[spec.path] ?? spec.def),
    'Set',
  );
  if (n === undefined) return;
  if (Number(n) === spec.def) delete s.weapons[spec.path];
  else s.weapons[spec.path] = Number(n);
}
async function exportGame(game: ReturnType<typeof campaign>) {
  const dialog = make('dialog', '', 'sheet'),
    status = make('p', 'Gathering levels…');
  dialog.append(make('h2', 'Export game'), status);
  document.body.append(dialog);
  dialog.oncancel = (e) => e.preventDefault();
  dialog.showModal();
  let url = '';
  try {
    const zip = await publish(
      game,
      ({ done, total }) => (status.textContent = 'Packing file ' + done + ' of ' + total),
    );
    status.textContent = 'Unzip the folder and open index.html. Keep all its files together.';
    const a = make('a', 'Download ZIP · ' + size(zip.size), 'button primary');
    a.href = url = URL.createObjectURL(zip);
    a.download = game.menu.family + '-game.zip';
    a.style.cssText = 'display:block;padding:16px;text-align:center';
    dialog.append(
      a,
      button('Done', () => dialog.close(), '', 'quiet'),
    );
    dialog.oncancel = null;
    await new Promise<void>((resolve) => (dialog.onclose = () => resolve()));
  } finally {
    dialog.remove();
    if (url) URL.revokeObjectURL(url);
  }
}

export async function openGame(project: GameProject, checkOut: (id: string) => Promise<string | undefined>) {
  const family = await choose<Family>('Whole game', 'Each game includes all its levels in this project.', [
    { label: 'Curbside', note: 'Towns, roads, jobs and models', value: 'curbside' },
    { label: 'TETHER', note: 'Arenas and weapons', value: 'tether' },
  ]);
  if (!family) return;
  const driving = family === 'curbside',
    unit = driving ? 'town' : 'arena';
  let id: string | undefined;
  for (const [key, d] of Object.entries(project.manifest.documents))
    if (d.kind === kind && (await project.read<Setting>(key)).family === family) {
      id = key;
      break;
    }
  let note = '';
  for (;;) {
    try {
      const maps = mapsOf(project, family);
      if (!maps.length) {
        if (
          !(await choose('First ' + unit, note || 'Add a level or bring one in from the project page.', [
            { label: 'New ' + unit, value: true },
          ]))
        )
          return;
        await newMap(project, family);
        if (!mapsOf(project, family).length) return;
        continue;
      }
      const s: Setting = id
        ? structuredClone(await project.read<Setting>(id))
        : {
            version: 1,
            family,
            title: project.manifest.name.slice(0, 80),
            first: maps[0].ref,
            roads: [],
            props: [],
            weapons: {},
          };
      const before = JSON.stringify(s);
      const name = (ref: ProjectRef) => maps.find((m) => m.ref === ref)?.name ?? 'Missing ' + unit;
      const action = await sheet<string>(
        s.title,
        note || 'Changes save to the project. Use Undo on the project page.',
        (box, done) => {
          const row = make('div', '', 'choices');
          row.style.gridTemplateColumns = '1fr 1fr';
          function add(title: string, key: string, container: HTMLElement = row) {
            const b = button(title, () => done(key), '', key === 'play' ? 'primary' : '');
            b.style.overflowWrap = 'anywhere';
            container.append(b);
          }
          add('Play', 'play');
          add('Export', 'export');
          add('Title', 'title');
          add('New ' + unit, 'new');
          box.append(row);
          const list = make('div', '', 'choices');
          add('Starts in · ' + name(s.first), 'first', list);
          for (const m of maps) add('Edit ' + m.name, 'edit:' + m.id, list);
          if (driving) {
            add('Link towns', 'road');
            add('Add job', 'job');
            add('Place model', 'model');
            s.roads.forEach(([a, b], i) =>
              add(
                'Remove road · ' + name(a.town) + ' / ' + a.node + ' ↔ ' + name(b.town) + ' / ' + b.node,
                'road:' + i,
                list,
              ),
            );
            s.props.forEach((p, i) =>
              add(
                'Remove ' +
                  (project.manifest.assets[parseProjectRef(p.model)!.id]?.name ?? 'model') +
                  ' · ' +
                  name(p.town) +
                  ' (' +
                  p.x +
                  ', ' +
                  p.z +
                  ')',
                'model:' + i,
                list,
              ),
            );
          } else {
            add('Weapons', 'weapons');
            for (const [path, v] of Object.entries(s.weapons))
              add('Reset ' + path + ' · ' + v, 'reset:' + path, list);
          }
          box.append(list);
        },
        'Back to project',
      );
      note = '';
      if (!action) return;
      const [key, arg] = action.split(':');
      if (key === 'new') {
        await newMap(project, family);
        continue;
      }
      if (key === 'edit') {
        const url = await checkOut(arg);
        if (url) {
          location.assign(url);
          return;
        }
        continue;
      }
      if (key === 'title') s.title = (await ask('Game title', 'Title', s.title, 'Save')) ?? s.title;
      if (key === 'first') s.first = (await selectMap(maps, 'Starts in'))?.ref ?? s.first;
      if (key === 'road') {
        if (arg !== undefined) s.roads.splice(Number(arg), 1);
        else {
          if (maps.length < 2) throw Error('Add another town first.');
          const a = await end(project, maps, 'From town');
          if (!a) continue;
          const b = await end(
            project,
            maps.filter((m) => m.ref !== a.town),
            'To town',
          );
          if (!b) continue;
          s.roads.push([a, b]);
        }
      }
      if (key === 'job') await job(project, maps);
      if (key === 'model') {
        if (arg !== undefined) s.props.splice(Number(arg), 1);
        else await place(project, maps, s);
      }
      if (key === 'weapons') await weapon(s);
      if (key === 'reset') delete s.weapons[arg];
      if (key === 'play') await preview(campaign(project, s));
      if (key === 'export') await exportGame(campaign(project, s));
      if (before !== JSON.stringify(s)) {
        validateGame(s);
        let saved = id;
        await project.commit('Update game', async (draft) => {
          if (id) {
            await draft.write(id, s);
            draft.rename(id, s.title);
          } else saved = await draft.add(kind, s.title, s);
          draft.needs(family);
        });
        id = saved;
      }
    } catch (error) {
      note = (error as Error).message;
    }
  }
}
