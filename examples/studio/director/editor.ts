import { keyboardAccess } from '../keyboard';
keyboardAccess();
import { publishPanel, importKey } from './publish';
import { moveDirectorGoal, publishBundle, readBundle } from './release';
import { campaignPanel } from './campaign';
import { cinemaPanel } from './cinema';
import {
  readDirector,
  type DirectorMission,
  type DirectorProject,
  type DirectorGoal,
} from '../../../src/experimental/director';
import { readMap, CUSTOM_MAP_KEY } from '../../curbside-city/workshop/roads';
import { withPlants } from '../curbsidePlants';
import type { CurbsideMapId } from '../../curbside-city/places/ids';
import { listWorlds } from '../projects';
import { button, tag, row, input, pick } from './ui';
import { RouteMap } from './map';
import { storyPanel } from './story';
import { example, fresh, goal } from './sample';
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (s: string) => (el('status').textContent = s);
const world = el<HTMLSelectElement>('world'),
  panel = el('panel'),
  canvas = el<HTMLCanvasElement>('route'),
  params = new URLSearchParams(location.search);
listWorlds(world);
let project: DirectorProject,
  map: RouteMap,
  worldText = '',
  selected = 0,
  index = 0,
  placing = false,
  tab = params.get('tab') || 'Mission';
let dirty = false;
const backend = params.get('backend') === 'webgl' ? '&backend=webgl' : '';
const tabs = ['Mission', 'Story', 'Cinema', 'Sound', 'Campaign', 'Publish'];
if (!tabs.includes(tab)) tab = 'Mission';
const key = () => 'studio:director:1:' + world.value;
const past: string[] = [],
  future: string[] = [];
const mission = () => project.missions[selected];
const redraw = () => map?.draw(mission(), index);
function save() {
  try {
    localStorage.setItem(
      key(),
      world.value === 'import' ? publishBundle(project, worldText) : JSON.stringify(project),
    );
    dirty = false;
    status('Draft saved on this device');
    return true;
  } catch {
    dirty = true;
    status('Storage full · Publish a file before leaving');
    return false;
  }
}
function edit(update: (m: DirectorMission, p: DirectorProject) => void) {
  const prev = JSON.stringify(project);
  try {
    const copy = structuredClone(project);
    update(copy.missions[selected], copy);
    const next = JSON.stringify(copy);
    if (next !== prev) {
      project = readDirector(next);
      past.push(prev);
      while (past.length > 24 || past.reduce((n, s) => n + s.length, 0) > 12000000) past.shift();
      future.length = 0;
      save();
    }
  } catch (e) {
    status(String(e));
  }
  render();
}
function undo(redo: boolean) {
  const from = redo ? future : past;
  if (!from.length) return;
  (redo ? past : future).push(JSON.stringify(project));
  project = readDirector(from.pop()!);
  save();
  render();
}
function goals(m: DirectorMission) {
  const g = m.goals[index];
  const list = tag('div', '', 'list');
  m.goals.forEach((item, i) =>
    list.append(
      button(
        i + 1 + '  ·  ' + item.label,
        () => {
          index = i;
          render();
        },
        i === index ? 'active' : '',
      ),
    ),
  );
  const change = (fn: (g: DirectorGoal) => void) => edit((d) => fn(d.goals[index]));
  const move = (dir: number) =>
    edit((d) => {
      moveDirectorGoal(d, index, index + dir);
      index += dir;
    });
  const start = map.map.places.spawn;
  panel.append(
    row(
      pick(
        'Mission',
        m.id,
        project.missions.map((a) => [a.id, a.title]),
        (v) => {
          selected = project.missions.findIndex((a) => a.id === v);
          index = 0;
          render();
        },
      ),
      button('+ New', () =>
        edit((_, p) => {
          selected = p.missions.length;
          index = 0;
          p.missions.push(fresh('m-' + Date.now(), start.x + 25, start.z));
        }),
      ),
    ),
    input('Title', m.title, (v) => edit((d) => (d.title = v))),
    row(
      input('Reward $', m.reward, (v) => edit((d) => (d.reward = v))),
      input('Seconds · 0 unlimited', m.seconds, (v) => edit((d) => (d.seconds = v))),
    ),
    button(
      'Fail on wreck · ' + (m.failOnWreck ? 'On' : 'Off'),
      () => edit((d) => (d.failOnWreck = !d.failOnWreck)),
      m.failOnWreck ? 'active' : '',
    ),
    tag('h3', 'Route · ' + m.goals.length),
    list,
    row(
      button('+ Objective', () =>
        edit((d) => {
          index = d.goals.length;
          d.goals.push(goal(g.x + 25, g.z));
        }),
      ),
      button('↑', () => move(-1), '', !index),
      button('↓', () => move(1), '', index === m.goals.length - 1),
      button(
        'Remove',
        () =>
          edit((d) => {
            moveDirectorGoal(d, index, null);
          }),
        'danger',
        m.goals.length < 2,
      ),
    ),
    input('Instruction', g.label, (v) => change((t) => (t.label = v))),
    pick(
      'Required at marker',
      g.kind,
      [
        ['reach', 'Arrive'],
        ['drive', 'In a vehicle'],
        ['walk', 'On foot'],
        ['stop', 'Park a vehicle'],
        ['escape', 'No wanted stars'],
      ],
      (v) => change((t) => (t.kind = v as DirectorGoal['kind'])),
    ),
    row(
      input('Radius · m', g.radius, (v) => change((t) => (t.radius = v))),
      input('Hold · s', g.hold, (v) => change((t) => (t.hold = v))),
    ),
    row(
      input('X', g.x, (v) => change((t) => (t.x = v))),
      input('Z', g.z, (v) => change((t) => (t.z = v))),
    ),
    tag(
      'p',
      'S marks your start. Select an objective, then use Move target and tap the map. Staying inside for the full hold time completes it.',
    ),
    button(
      'Delete mission',
      () => {
        if (confirm('Remove this mission?'))
          edit((_, p) => {
            p.missions.splice(selected, 1);
            index = 0;
          });
      },
      'danger',
      project.missions.length === 1,
    ),
  );
}
function render() {
  selected = Math.min(selected, project.missions.length - 1);
  const m = mission();
  index = Math.min(index, m.goals.length - 1);
  placing = false;
  el('place').textContent = 'Move target';
  el<HTMLButtonElement>('undo').disabled = !past.length;
  el<HTMLButtonElement>('redo').disabled = !future.length;
  el('legend').textContent = project.title + '  /  ' + m.title;
  el('tabs').replaceChildren(
    ...tabs.map((name) =>
      button(
        name,
        () => {
          tab = name;
          panel.scrollTop = 0;
          render();
        },
        name === tab ? 'active' : '',
      ),
    ),
  );
  el('tabs').querySelector<HTMLElement>('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  panel.replaceChildren();
  cinemaPanel(panel, m, map.map, tab, edit);
  if (tab === 'Cinema' || tab === 'Sound') return;
  if (tab === 'Publish')
    publishPanel(
      panel,
      project,
      worldText,
      map.map,
      () => launch(selected, false, true),
      (i, section) => {
        selected = i;
        index = 0;
        tab = section;
        render();
      },
      status,
    );
  else if (tab === 'Campaign')
    campaignPanel(
      panel,
      project,
      m,
      world.value,
      edit,
      (i) => {
        selected = i;
        index = 0;
        render();
      },
      (i) => launch(i, true),
    );
  else if (tab === 'Story') storyPanel(panel, m, edit, render);
  else goals(m);
  redraw();
}
canvas.onclick = (e) => {
  const p = map.point(e);
  if (placing) edit((m) => Object.assign(m.goals[index], p));
  else {
    const i = mission().goals.findIndex((g) => Math.hypot(g.x - p.x, g.z - p.z) * map.scale <= 18);
    if (i >= 0) {
      index = i;
      render();
    }
  }
};
el('place').onclick = () => {
  placing = !placing;
  el('place').textContent = placing ? 'Tap map · cancel' : 'Move target';
};
el('zoom').onclick = () => {
  map.zoom = map.zoom === 1 ? 3 : 1;
  el('zoom').textContent = map.zoom === 1 ? 'Zoom in' : 'Fit map';
  redraw();
};
el('undo').onclick = () => undo(false);
el('redo').onclick = () => undo(true);
el('play').onclick = () => launch(selected, false);
function launch(selected: number, campaign: boolean, debug = false) {
  if (dirty && !confirm('This draft is not saved. Play now and leave the current editor?')) return;
  try {
    sessionStorage.setItem(CUSTOM_MAP_KEY, worldText);
    sessionStorage.setItem(
      'director:play',
      JSON.stringify({ project, selected, campaign, debug, world: world.value }),
    );
    location.assign('../curbside-city/index.html?map=custom&play=1&view=chase&studio=1&director=1' + backend);
  } catch (e) {
    status(String(e));
  }
}
async function open() {
  const id = world.value;
  const main = document.querySelector('main')!;
  main.inert = true;
  // Undo stays outside `main`. If this world can't be opened, it must not write the last one's project over its draft.
  index = past.length = future.length = 0;
  el<HTMLButtonElement>('play').disabled = world.disabled = true;
  try {
    let imported;
    if (id === 'import') imported = readBundle(localStorage.getItem(importKey) ?? '');
    if (id === 'dead-air') {
      const r = await fetch('../studio-samples/dead-air.fdirector');
      if (!r.ok) throw Error('Dead Air is unavailable.');
      imported = readBundle(await r.text());
    }
    const draft = imported?.streets ?? localStorage.getItem('studio:curbside:1:' + id);
    if (draft) worldText = draft;
    else {
      const r = await fetch('../assets/curbside/maps/' + id + '.json');
      if (!r.ok) throw Error('Map unavailable');
      const raw = await r.json();
      worldText = JSON.stringify(withPlants(raw, id as CurbsideMapId) ?? raw);
    }
    map = new RouteMap(canvas, readMap(worldText));
    const saved = id === 'import' ? JSON.stringify(imported!.project) : localStorage.getItem(key());
    const { x, z } = map.map.places.spawn;
    project = saved
      ? readDirector(saved)
      : imported
        ? imported.project
        : id === 'testlake'
          ? example()
          : { version: 1, title: 'Untitled', missions: [fresh('first', x + 30, z)] };
    selected = Math.max(
      0,
      project.missions.findIndex((m) => m.id === params.get('mission')),
    );
    dirty = false;
    el('mapLink').hidden = !!imported;
    el<HTMLAnchorElement>('mapLink').href = './curbside.html?map=' + id;
    history.replaceState(null, '', '?map=' + id + (params.get('backend') === 'webgl' ? '&backend=webgl' : ''));
    el('zoom').textContent = 'Zoom in';
    render();
    el<HTMLButtonElement>('play').disabled = main.inert = false;
    status(
      (saved ? 'Draft restored' : project.title) +
        (imported ? ' · Bundled map' : draft ? ' · Edited map' : ' · Original map'),
    );
  } catch (e) {
    status(String(e));
  }
  world.disabled = false;
}
new ResizeObserver(redraw).observe(canvas);
let prior = world.value;
world.onchange = () => {
  if (dirty && !confirm('Leave without saving this draft?')) {
    world.value = prior;
    return;
  }
  prior = world.value;
  void open();
};
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
try {
  if (localStorage.getItem(importKey)) world.add(new Option('Imported', 'import'));
} catch {
  status('Site storage is unavailable.');
}

world.value = params.get('map') || 'testlake';
if (!world.value) world.value = 'testlake';
prior = world.value;
void open().then(() => document.documentElement.removeAttribute('data-opening'));
