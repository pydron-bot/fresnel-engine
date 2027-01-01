import { keyboardAccess } from './keyboard';
keyboardAccess();
import { newWarnings } from './curbsideChecks';
import { clearTestDrive } from '../curbside-city/workshop/saves';
import {
  modelSize,
  placeModel,
  deleteModel,
  type TownModel,
  type ModelTown,
  type ModelPlacement,
} from './townModels';
import { StreetPlan } from './curbsidePlan';
import { testDriveFile } from './curbsideDrive';
import { Activities } from './activities';
import { keepOriginal } from '../../src/core/storage';
import type { Pt } from '../curbside-city/workshop/mapFile';
const activities = new Activities();
let placement: ((m: MapFile, p: Pt) => void) | undefined;
import { plantsKnown, plantsQuestion, withPlants } from './curbsidePlants';
import { isPlaceId, type CurbsideMapId } from '../curbside-city/places/ids';
import { newCurbsideTown, lotKinds, placeLot, setLotKind } from './curbsideMaker';
import { listWorlds, localTowns } from './projects';
let viewer: ReturnType<typeof import('./propPreview').makeViewer> | undefined;
import { CurbsideDocument } from './curbsideDocument';
import { STREET_PROP_KINDS, mapExtent, type MapProp, type MapFile } from '../curbside-city/workshop/mapFile';
import { CUSTOM_MAP_KEY, editRoad, encodeMap, readMap } from '../curbside-city/workshop/roads';
import { DISTRICTS } from '../curbside-city/workshop/mapContent';
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = el<HTMLCanvasElement>('map'),
  ctx = canvas.getContext('2d')!;
const world = el<HTMLSelectElement>('world'),
  search = el<HTMLInputElement>('search'),
  inspector = el('inspector');
listWorlds(world);
world.value = 'sterling';
const status = (message: string) => (el('status').textContent = message);
type Kind = MapProp['kind'];
type Selection = { group: 'props' | 'lots' | 'nodes' | 'townModels'; index: number };
let doc: CurbsideDocument,
  selected: Selection | undefined,
  mode: Kind | 'lot' | 'copyLot' | 'spawn' | 'move' | 'extend' | undefined;
let cx = 0,
  cz = 0,
  zoom = 1,
  unit = 1,
  side = 0,
  high = 0,
  original = '',
  source = '',
  ticket = 0;
const backTo = history.state?.curbside;
const key = () => 'studio:curbside:1:' + source;
const title = (name: string) => name.replaceAll('_', ' ').replace(/^./, (s) => s.toUpperCase());
const color = (name: string) =>
  /(^|_)tree|agave|palm|hedge|shrub|stump|plant/.test(name)
    ? '#8ee9ab'
    : /lamp|light|signal|pole|hydrant/.test(name)
      ? '#ffce76'
      : '#afe3fb';
const position = (p: { x: number; z: number }) => ({
  x: side / 2 + (p.x - cx) * unit,
  y: high / 2 + (p.z - cz) * unit,
});
const plan = new StreetPlan(el('blueprint'), {
  building: () => {
    tab(true);
    inspect();
    action('lot', 'Place a house');
  },
  map: () => doc.map,
  unit: () => unit,
  screen: position,
  draw,
  say: status,
  edit: (fn) => change(fn),
});
function build(id = '') {
  tab(false);
  mode = undefined;
  selected = undefined;
  el('assets').setAttribute('aria-pressed', 'false');
  el('build').setAttribute('aria-pressed', 'true');
  el('library').hidden = true;
  plan.show(id);
}
el('build').onclick = () => build();
function closePlan() {
  plan.close();
  el('build').setAttribute('aria-pressed', 'false');
}
function fit() {
  const b = mapExtent(doc.map);
  cx = (b.minX + b.maxX) / 2;
  cz = (b.minZ + b.maxZ) / 2;
  zoom = 1;
  draw();
}
function draw() {
  if (!doc) return;
  const m = doc.map,
    b = mapExtent(m),
    dpr = Math.min(2, devicePixelRatio);
  side = canvas.clientWidth;
  high = canvas.clientHeight;
  if (!side || !high) return;
  unit = zoom * Math.min(side / Math.max(1, b.maxX - b.minX), high / Math.max(1, b.maxZ - b.minZ)) * 0.8;
  if (canvas.width !== Math.round(side * dpr) || canvas.height !== Math.round(high * dpr)) {
    canvas.width = Math.round(side * dpr);
    canvas.height = Math.round(high * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, side, high);
  ctx.save();
  ctx.translate(side / 2 - cx * unit, high / 2 - cz * unit);
  ctx.scale(unit, unit);
  const palette: Record<string, string> = {
    water: '#142f40',
    sand: '#8d8061',
    woods: '#254e47',
    meadow: '#436452',
    park: '#39654e',
    mountain: '#494e5a',
  };
  for (const s of m.surfaces) {
    ctx.beginPath();
    for (const [x, z] of s.poly) ctx.lineTo(x, z);
    ctx.fillStyle = palette[s.kind] ?? '#344a50';
    ctx.fill();
  }
  const nodes = new Map(m.roads.nodes.map((n) => [n.id, n]));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const edge of m.roads.edges) {
    const a = nodes.get(edge.a)!,
      b = nodes.get(edge.b)!;
    ctx.beginPath();
    ctx.moveTo(a.x, a.z);
    for (const p of edge.via ?? []) ctx.lineTo(...p);
    ctx.lineTo(b.x, b.z);
    ctx.lineWidth = edge.width;
    ctx.strokeStyle = edge.deck ? '#9d8f77' : '#617689';
    ctx.stroke();
    ctx.lineWidth = 0.7 / unit;
    ctx.strokeStyle = '#b9d0de';
    ctx.stroke();
  }
  for (const l of m.lots) {
    ctx.save();
    ctx.translate(l.x, l.z);
    ctx.rotate(-l.rot);
    ctx.fillStyle = l.kind === 'shop' ? '#dc9e78' : '#a1b3ba';
    ctx.fillRect(-l.w / 2, -l.d / 2, l.w, l.d);
    ctx.restore();
  }
  ctx.restore();
  if (unit >= 0.5)
    for (const p of m.props) {
      const { x, y } = position(p);
      if (x < 0 || y < 0 || x > side || y > high) continue;
      const r = Math.max(1, Math.min(5, unit * 0.8 * (p.scale ?? 1)));
      ctx.fillStyle = color(p.kind);
      ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
  for (const n of m.roads.nodes) {
    const { x, y } = position(n);
    ctx.beginPath();
    ctx.arc(x, y, Math.min(5, 5 * unit, 2 + unit), 0, Math.PI * 2);
    ctx.fillStyle = n.control ? '#f19c7e' : '#213543';
    ctx.fill();
  }
  if (!el('activities').hidden) {
    const pts = activities.getPoints(m.content).map(([x, z]) => position({ x, z }));
    ctx.beginPath();
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = '#ffcb55';
    ctx.lineWidth = 2;
    ctx.stroke();
    pts.forEach((p, i) => {
      ctx.fillStyle = i === activities.gate ? '#fff' : '#ffcb55';
      ctx.beginPath();
      ctx.arc(p.x, p.y, i === activities.gate ? 8 : 5, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  for (const model of m.townModels ?? []) {
    const source = m.modelSources!.find((a) => a.id === model.id)!;
    const size = modelSize(source);
    const screen = position(model);
    const w = Math.max(9, size.w * model.scale * unit),
      h = Math.max(9, size.d * model.scale * unit);
    ctx.save();
    ctx.translate(screen.x, screen.y);
    ctx.rotate(-model.heading);
    ctx.fillStyle = '#be92ff';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeStyle = '#321e50';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -h / 2);
    ctx.stroke();
    ctx.restore();
  }
  plan.draw(ctx);
  const spawn = position(m.places.spawn);
  ctx.fillStyle = '#65ffe0';
  ctx.beginPath();
  ctx.arc(spawn.x, spawn.y, 6, 0, Math.PI * 2);
  ctx.fill();
  // Above the dot and outlined: a race starts here, and its markers and route lie round it.
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#0b151e';
  ctx.strokeText('START', spawn.x, spawn.y - 13);
  ctx.fillText('START', spawn.x, spawn.y - 13);
  if (selected) {
    const { x, y } = position(item(selected));
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    ctx.strokeStyle = '#ffdf70';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  if (canvas.matches(':focus-visible')) {
    ctx.save();
    ctx.translate(side / 2, high / 2);
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI*2);
    ctx.moveTo(-12,0); ctx.lineTo(12,0);
    ctx.moveTo(0,-12); ctx.lineTo(0,12);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#152136';
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#a1ffe1';
    ctx.stroke();
    ctx.restore();
  }
}
function item(s: Selection) {
  return (s.group === 'nodes' ? doc.map.roads.nodes : (doc.map[s.group] ?? []))[s.index];
}
function tab(details: boolean) {
  closePlan();
  el('activities').hidden = true;
  mode = undefined;
  el('director').hidden = true;
  el('jobs').setAttribute('aria-pressed', 'false');
  placement = undefined;
  el('library').hidden = details;
  inspector.hidden = !details;
  el('details').setAttribute('aria-pressed', String(details));
  el('assets').setAttribute('aria-pressed', String(!details));
  inspector.parentElement!.scrollTop = 0;
  draw();
}
function button(parent: HTMLElement, text: string, click: () => void) {
  const b = document.createElement('button');
  b.textContent = text;
  b.onclick = click;
  parent.append(b);
  return b;
}
function line(node: HTMLElement, text: string, tag = 'p') {
  const p = document.createElement(tag);
  p.textContent = text;
  node.append(p);
  return p;
}
function field(
  label: string,
  value: number | string,
  apply: (val: string) => void,
  choices?: readonly string[],
  type = 'number',
) {
  const wrap = line(inspector, label, 'label');
  const input = document.createElement(choices ? 'select' : 'input');
  input.setAttribute('aria-label', label);
  if (input instanceof HTMLSelectElement) for (const c of choices!) input.add(new Option(title(c), c));
  else {
    input.type = type;
    input.step = 'any';
    input.maxLength = 24;
  }
  input.value = typeof value === 'number' ? String(+value.toFixed(3)) : value;
  input.onchange = () => {
    if (input.type === 'number' && !input.value) return inspect();
    apply(input.value);
  };
  wrap.append(input);
  return input;
}
function action(next: typeof mode, label: string) {
  placement = undefined;
  mode = next;
  status(label + ' · Tap the map or Escape to cancel');
}
/** A stored draft that can't be opened: kept under a name of its own before an edit replaces it. */
let unread: { key: string; text: string } | undefined;
/** The last save failed: these edits exist only in this page. */
let unsaved = false;
/** The draft as storage last had it, as far as this tab knows. */
let stored: string | null = null;
/**
 * Another tab changed this draft since: take its version, so that neither tab's work goes. Undo leads back to this
 * tab's. True when there was one: whatever was about to change the old version must not.
 */
function catchUp() {
  let text: string | null = null;
  try {
    text = localStorage.getItem(key());
  } catch {}
  if (!doc || text === null || text === stored) return false;
  try {
    const theirs = new CurbsideDocument(text).map;
    doc.edit((m) => {
      for (const k of Object.keys(m)) Reflect.deleteProperty(m, k);
      Object.assign(m, theirs);
    });
  } catch {
    // Nothing this tab can open: kept under a name of its own when this tab saves.
    unread = { key: key(), text };
    stored = text;
    return false;
  }
  stored = text;
  selected = undefined;
  placement = undefined;
  // (A sketch stays: it goes onto the new version with the next Finish.)
  refresh();
  status('Changed in another tab · Its version is shown now');
  return true;
}
window.addEventListener('storage', (e) => {
  if (e.key === key()) catchUp();
});
function persist() {
  try {
    if (unread?.key === key()) keepOriginal(localStorage, unread.key, unread.text);
    unread = undefined;
    localStorage.setItem(key(), doc.export());
    stored = doc.export();
    unsaved = false;
    return 'Draft saved on this device';
  } catch {
    unsaved = true;
    return 'Storage full · Export before leaving';
  }
}
window.addEventListener('beforeunload', (e) => {
  if (!unsaved) return;
  e.preventDefault();
  e.returnValue = true;
});
function showActivities() {
  closePlan();
  mode = undefined;
  selected = undefined;
  placement = undefined;
  el('library').hidden = inspector.hidden = true;
  for (const id of ['assets', 'details']) el(id).setAttribute('aria-pressed', 'false');
  el('jobs').setAttribute('aria-pressed', 'true');
  el('activities').hidden = false;
  el('director').hidden = source === 'import' || source.startsWith('town-');
  activities.render(el('activities'), doc.map.content, {
    edit: change,
    locate: (p) => {
      mode = undefined;
      placement = undefined;
      if (p) {
        [cx, cz] = p;
        zoom = 4;
      }
      draw();
    },
    place: (update, hint) => {
      mode = undefined;
      placement = update;
      status(hint ?? 'Tap a new location · Assets cancels');
    },
  });
  draw();
}
el('jobs').onclick = () => {
  showActivities();
  inspector.parentElement!.scrollTop = 0;
  status('Edit rewards, dialogue and activity locations');
};
function refresh() {
  mode = undefined;
  el<HTMLButtonElement>('undo').disabled = !doc.canUndo;
  el<HTMLButtonElement>('redo').disabled = !doc.canRedo;
  library();
  if (!el('activities').hidden) showActivities();
  inspect();
  draw();
}
function change(update: (m: MapFile) => void, next = selected) {
  if (catchUp()) return false;
  try {
    doc.edit(update);
    selected = next;
    refresh();
    status(persist());
    return true;
  } catch (e) {
    status(String(e));
    if (!el('activities').hidden) showActivities();
    inspect();
    return false;
  }
}
function focus(s: Selection, center = false) {
  mode = undefined;
  selected = s;
  tab(true);
  inspect();
  if (center) {
    const p = item(s);
    cx = p.x;
    cz = p.z;
    zoom = Math.max(zoom, 5);
  }
  draw();
  status('Drag to pan · Tap another object to select');
}
function placeImported(asset: TownModel, copy?: ModelPlacement) {
  action(undefined, 'Place ' + asset.name);
  placement = (m, [x, z]) => {
    const index = doc.map.townModels?.length ?? 0;
    placeModel(m, asset, x, z, copy);
    queueMicrotask(() => {
      if (doc.map.townModels?.[index]?.id === asset.id) focus({ group: 'townModels', index });
    });
  };
}
function library() {
  const m = doc.map,
    grid = el('catalog');
  grid.replaceChildren();
  el('counts').textContent =
    m.props.length + ' props · ' + m.lots.length + ' buildings · ' + m.roads.nodes.length + ' junctions';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.glb,.fworld';
  input.hidden = true;
  input.setAttribute('aria-label', 'GLB or Worlds file');
  input.onchange = async () => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      status('Checking ' + f.name);
      const { readTownModel } = await import('./townImport');
      const asset = await readTownModel(f);
      if (m !== doc.map) return;
      if (asset) placeImported(asset);
      else status('Import canceled');
    } catch (e) {
      status(String(e));
    }
  };
  const filter = search.value.trim().toLowerCase();
  if (!filter) button(grid, 'Import GLB or world', () => input.click()).className = 'accent';
  grid.append(input);
  for (const asset of m.modelSources ?? []) {
    if (!asset.name.toLowerCase().includes(filter)) continue;
    button(grid, asset.name, () =>
      focus({ group: 'townModels', index: m.townModels!.findIndex((v) => v.id === asset.id) }, true),
    );
  }
  const count = new Map<Kind, number>();
  for (const p of m.props) count.set(p.kind, (count.get(p.kind) ?? 0) + 1);
  for (const k of [...STREET_PROP_KINDS].sort(
    (a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b),
  )) {
    if (!title(k).toLowerCase().includes(filter)) continue;
    const b = button(grid, title(k), () => {
      const i = m.props.findIndex((p) => p.kind === k);
      if (i < 0) action(k, 'Place ' + title(k));
      else focus({ group: 'props', index: i }, true);
    });
    const icon = document.createElement('i');
    icon.style.background = color(k);
    b.prepend(icon);
    line(b, String(count.get(k) ?? '+'), 'span');
  }
}
function inspect() {
  inspector.replaceChildren();
  if (!selected) {
    line(inspector, doc.map.name, 'h2');
    line(
      inspector,
      'Tap a building, prop or junction to edit it. Drag the map to pan. Pick an asset to find its placements or add a new one.',
    );
    return;
  }
  const { group, index: i } = selected,
    m = doc.map,
    p = item(selected);
  const file = group === 'townModels' ? m.modelSources!.find((a) => a.id === m.townModels![i].id) : undefined;
  line(inspector, file ? file.name : 'kind' in p ? title(p.kind) : 'Junction ' + p.id, 'h2');
  const row = () => {
    const r = line(inspector, '', 'div');
    r.className = 'row';
    return r;
  };
  const tools = row();
  button(tools, 'Move', () => action('move', 'Move selection'));
  button(tools, 'Center', () => focus({ group, index: i }, true));
  const move = (x: number, z: number) => change((n) => moveItem(n, selected!, x, z));
  field('East · m', p.x, (v) => move(+v, p.z));
  field('South · m', p.z, (v) => move(p.x, +v));
  if (file) {
    const place = m.townModels![i];
    const size = modelSize(file);
    line(
      inspector,
      size.draws +
        ' draws · ' +
        size.triangles.toLocaleString() +
        ' triangles · ' +
        (size.h * place.scale).toFixed(1) +
        ' m high',
    );
    const credit = field(
      'Made by · license',
      file.credit ?? '',
      (v) =>
        change((n: ModelTown) => {
          const source = n.modelSources!.find((a) => a.id === file.id)!;
          if (v.trim()) source.credit = v.trim();
          else delete source.credit;
        }),
      undefined,
      'text',
    ) as HTMLInputElement;
    credit.maxLength = 160;
    credit.placeholder = 'My own work, or a name and CC BY 4.0';
    const preview = line(inspector, 'Loading model…', 'div');
    preview.className = 'preview';
    void import('./propPreview')
      .then(({ makeViewer }) => {
        if (!preview.isConnected) return;
        viewer ??= makeViewer();
        return viewer(preview, file);
      })
      .catch((e) => (preview.textContent = String(e)));
    const update = (fn: (p: ModelPlacement) => void) => change((n: ModelTown) => fn(n.townModels![i]));
    field('Turn · degrees', (place.heading * 180) / Math.PI, (v) =>
      update((p) => (p.heading = (+v * Math.PI) / 180)),
    );
    field('Scale', place.scale, (v) => update((p) => (p.scale = +v)));
    button(inspector, place.solid ? 'Solid · on' : 'Solid · off', () => update((p) => (p.solid = !p.solid)));
    const r = row();
    button(r, 'Copy', () => placeImported(file, place));
    button(r, 'Delete', () => {
      selected = undefined;
      change((n) => deleteModel(n, i));
    });
    return;
  }
  if (group === 'props') {
    const prop = m.props[i],
      kind = prop.kind;
    const preview = line(inspector, 'Loading model…', 'div');
    preview.className = 'preview';
    void import('./propPreview')
      .then(({ makeViewer }) => {
        if (!preview.isConnected) return;
        viewer ??= makeViewer();
        return viewer(preview, kind);
      })
      .catch(() => (preview.textContent = 'Preview unavailable · Test drive to inspect'));
    const uses = m.props.flatMap((v, j) => (v.kind === kind ? [j] : [])),
      idx = uses.indexOf(i);
    const nav = row();
    const step = (d: number) => focus({ group, index: uses[(idx + d + uses.length) % uses.length] }, true);
    button(nav, '‹', () => step(-1));
    line(nav, idx + 1 + ' / ' + uses.length, 'span');
    button(nav, '›', () => step(1));
    field('Model', kind, (v) => change((n) => (n.props[i].kind = v as Kind)), STREET_PROP_KINDS);
    field('Angle °', (prop.heading * 180) / Math.PI, (v) =>
      change((n) => (n.props[i].heading = (+v * Math.PI) / 180)),
    );
    field('Scale', prop.scale ?? 1, (v) =>
      change((n) => {
        if (+v < 0.1 || +v > 5) throw Error('Use 0.1 to 5');
        n.props[i].scale = +v;
      }),
    );
    field('Paint', prop.tint ?? '#ffffff', (v) => change((n) => (n.props[i].tint = v)), undefined, 'color');
    const edit = row();
    button(edit, 'Duplicate', () =>
      change((n) => n.props.push({ ...prop, x: prop.x + 3 }), { group, index: m.props.length }),
    );
    button(edit, 'Remove', () => {
      selected = undefined;
      change((n) => n.props.splice(i, 1));
    });
    button(row(), 'Place another', () => action(kind, 'Place ' + title(kind)));
    if (uses.length > 1) {
      const target = field('Replace with', kind, () => {}, STREET_PROP_KINDS);
      button(row(), 'Replace all ' + uses.length, () => {
        if (
          target.value !== kind &&
          confirm(
            'Replace all ' + uses.length + ' copies of ' + title(kind) + ' with ' + title(target.value) + '?',
          )
        ) {
          if (catchUp()) return;
          try {
            doc.replace(kind, target.value as Kind);
            refresh();
            status(persist());
          } catch (e) {
            status(String(e));
          }
        }
      });
    }
  } else if (group === 'lots') {
    const l = m.lots[i];
    button(tools, 'Copy', () => action('copyLot', 'Place copy'));
    button(tools, 'Remove', () => {
      selected = undefined;
      change((n) => n.lots.splice(i, 1));
    });
    field('Kind', l.kind, (v) => change((n) => setLotKind(n.lots[i], v as typeof l.kind)), lotKinds);
    for (const [label, k] of [
      ['Height', 'h'],
      ['Width', 'w'],
      ['Depth', 'd'],
    ] as const)
      field(label, l[k], (v) => change((n) => (n.lots[i][k] = +v)));
    field('Angle °', (l.rot * 180) / Math.PI, (v) =>
      change((n) => (n.lots[i].rot = ((l.style ? Math.round(+v / 90) * 90 : +v) * Math.PI) / 180)),
    );
    if (l.style)
      field('District', l.style, (v) => change((n) => (n.lots[i].style = v as typeof l.style)), DISTRICTS);
    else {
      const paints = line(inspector, 'Loading finishes…', 'div');
      void import('../curbside-city/island/islandBuildings')
        .then(({ WALLS, ROOFS, SIGNS }) => {
          if (!paints.isConnected) return;
          paints.remove();
          for (const [k, palette] of [
            ['wall', WALLS],
            ['roof', ROOFS],
          ] as const) {
            const input = field(
              title(k),
              l[k] ?? 0,
              (v) => change((n) => (n.lots[i][k] = Number(v))),
              palette.map((_, j) => String(j)),
            ) as HTMLSelectElement;
            Array.from(input.options).forEach((opt, j) => {
              opt.text = String(j + 1) + ' · ' + palette[j];
              opt.style.background = palette[j];
              opt.style.color = '#111';
            });
            input.style.borderLeft = '18px solid ' + palette[l[k] ?? 0];
          }
          const signs = ['', ...SIGNS.map((s) => s.name)];
          if (l.sign && !signs.includes(l.sign)) signs.push(l.sign);
          const input = field(
            'Sign',
            l.sign ?? '',
            (v) =>
              change((n) => {
                if (v) n.lots[i].sign = v;
                else delete n.lots[i].sign;
              }),
            signs,
          ) as HTMLSelectElement;
          input.options[0].text = 'No sign';
        })
        .catch(() => (paints.textContent = 'Finish palette unavailable. Reopen the inspector to retry.'));
    }
  } else {
    const node = m.roads.nodes[i];
    button(row(), 'Control · ' + (node.control ?? 'clear'), () =>
      change((n) => editRoad(n, 'control', n.roads.nodes[i], 0, 0)),
    );
    button(row(), 'Extend road', () => action('extend', 'New road'));
    for (const edge of m.roads.edges.filter((e) => e.a === node.id || e.b === node.id)) {
      button(inspector, edge.id + ' · ' + edge.style, () => build(edge.id));
      field('Speed · m/s', edge.speed ?? '', (v) =>
        change((n) => {
          if (+v < 1 || +v > 60) throw Error('Use 1 to 60 m/s');
          n.roads.edges.find((e) => e.id === edge.id)!.speed = +v;
        }),
      );
    }
  }
}
function moveItem(m: ModelTown, s: Selection, x: number, z: number) {
  if (s.group === 'nodes') editRoad(m, 'move', m.roads.nodes[s.index], x, z);
  else Object.assign(m[s.group]![s.index], { x, z });
}
function tap(px: number, py: number) {
  const x = +(cx + (px - side / 2) / unit).toFixed(2),
    z = +(cz + (py - high / 2) / unit).toFixed(2);
  const m = doc.map,
    tool = mode;
  if (placement) {
    const set = placement;
    placement = undefined;
    return change((n) => set(n, [x, z]));
  }
  if (!tool && !el('activities').hidden) return;
  if (tool === 'lot' || tool === 'copyLot') {
    const copy = tool === 'copyLot' ? doc.map.lots[selected!.index] : undefined;
    if (change((m) => placeLot(m, { x, z }, copy), { group: 'lots', index: doc.map.lots.length })) tab(true);
    return;
  }
  if (tool === 'spawn') return change((n) => Object.assign(n.places.spawn, { x, z }));
  if (tool === 'move') return change((n) => moveItem(n, selected!, x, z));
  if (tool === 'extend')
    return change((n) =>
      editRoad(
        n,
        'extend',
        n.roads.nodes[selected!.index],
        x,
        z,
        n.roads.nodes.find((p) => Math.hypot(p.x - x, p.z - z) * unit < 10),
      ),
    );
  if (tool) {
    change((n) => n.props.push({ x, z, heading: 0, scale: 1, kind: tool }), {
      group: 'props',
      index: m.props.length,
    });
    tab(true);
    return;
  }
  let best: Selection | undefined,
    dist = 17;
  for (const group of ['townModels', 'props', 'nodes', 'lots'] as const) {
    const arr = group === 'nodes' ? m.roads.nodes : (m[group] ?? []);
    arr.forEach((p, index) => {
      const d = Math.hypot(p.x - x, p.z - z) * unit;
      if (d < dist) {
        dist = d;
        best = { group, index };
      } else if (!best && 'w' in p) {
        const c = Math.cos(p.rot),
          s = Math.sin(p.rot),
          dx = x - p.x,
          dz = z - p.z;
        if (Math.abs(dx * c - dz * s) < p.w / 2 && Math.abs(dx * s + dz * c) < p.d / 2) best = { group, index };
      }
    });
  }
  if (best) focus(best);
  else {
    selected = undefined;
    inspect();
    draw();
    status('Select an asset or tap a building or road junction');
  }
}
let drag: { x: number; y: number; id: number; a: number; b: number; moved: boolean } | undefined;
const worldPoint = (e: PointerEvent) => ({
  x: cx + (e.offsetX - side / 2) / unit,
  z: cz + (e.offsetY - high / 2) / unit,
});
canvas.tabIndex = 0;
canvas.setAttribute('aria-description', 'Pan with the arrows, Shift for a fine step. Enter taps the centre. Hold Space while moving to draw a road.');
let drawingByKey = false;
canvas.onfocus = draw;
canvas.onblur = () => {
  if (drawingByKey) plan.cancel();
  drawingByKey = false;
  draw();
};
canvas.onkeydown = e => {
  if (!doc || drag || e.altKey || e.ctrlKey || e.metaKey) return;
  const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
  const dz = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
  const step = e.shiftKey ? .5 : 16/unit;
  if (dx || dz) {
    cx += step * dx;
    cz += step * dz;
    if (drawingByKey && plan.open) plan.move(-1, {x:cx,z:cz});
    draw();
  } else if (e.key === 'Enter' && !e.repeat && !drawingByKey) {
    if (plan.open) {
      plan.down(-1, {x:cx,z:cz});
      plan.move(-1, {x:cx,z:cz}, true);
    } else tap(side/2,high/2);
  } else if (e.key === ' ' && plan.open) {
    if (!e.repeat && !drawingByKey) {
      drawingByKey = true;
      plan.down(-1, {x:cx,z:cz});
    }
  } else if (['+','-','='].includes(e.key)) magnify(e.key === '-' ? 1/1.2 : 1.2);
  else return;
  e.preventDefault();
};
canvas.onkeyup = e => {
  if (e.key !== ' ' || !drawingByKey) return;
  drawingByKey = false;
  if (plan.open) plan.move(-1, {x:cx,z:cz}, true);
};
canvas.onpointerdown = (e) => {
  if (plan.open) {
    canvas.setPointerCapture(e.pointerId);
    plan.down(e.pointerId, worldPoint(e));
    return;
  }
  if (!doc || drag) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, id: e.pointerId, a: cx, b: cz, moved: false };
};
canvas.onpointermove = (e) => {
  if (plan.open) return plan.move(e.pointerId, worldPoint(e));
  if (!drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 5) drag.moved = true;
  if (drag.moved) {
    cx = drag.a - dx / unit;
    cz = drag.b - dy / unit;
    draw();
  }
};
canvas.onpointerup = (e) => {
  if (plan.open) return plan.move(e.pointerId, worldPoint(e), true);
  if (drag?.id !== e.pointerId) return;
  const click = !drag.moved;
  drag = undefined;
  if (click) tap(e.offsetX, e.offsetY);
};
canvas.onpointercancel = () => {
  drag = undefined;
  if (plan.open) plan.cancel();
};
function magnify(f: number) {
  zoom = Math.max(0.5, Math.min(80, zoom * f));
  draw();
}
canvas.onwheel = (e) => {
  e.preventDefault();
  magnify(e.deltaY < 0 ? 1.2 : 1 / 1.2);
};
new ResizeObserver(draw).observe(canvas);
function load(text: string, id: string, saved?: string | null) {
  const next = new CurbsideDocument(saved ?? text);
  el('reset').hidden = id === 'import' || id.startsWith('town-');
  doc = next;
  unsaved = false;
  original = text;
  source = id;
  try {
    stored = localStorage.getItem(key());
  } catch {}
  selected = undefined;
  tab(false);
  search.value = '';
  document.querySelector('main')!.inert = false;
  refresh();
  fit();
  tab(false);
  status(saved ? 'Local draft restored' : 'Choose a prop or tap the map');
}
async function open() {
  const n = ++ticket,
    id = world.value;
  document.querySelector('main')!.inert = true;
  try {
    if (id === 'import' || id.startsWith('town-')) {
      const draft = localStorage.getItem('studio:curbside:1:' + id);
      if (!draft) throw Error('Use Import to open a map first');
      load(draft, id, draft);
      history.replaceState(null, '', '?map=' + id);
      return;
    }
    const res = await fetch('../assets/curbside/maps/' + id + '.json');
    if (!res.ok) throw Error('Map download failed');
    let text = await res.text();
    const planted = withPlants(JSON.parse(text), id as CurbsideMapId);
    if (planted) text = JSON.stringify(planted);
    if (n !== ticket) return;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem('studio:curbside:1:' + id);
    } catch {}
    try {
      load(text, id, saved);
    } catch (e) {
      if (!saved) throw e;
      load(text, id);
      unread = { key: key(), text: saved };
      status(
        'Draft not opened. ' +
          (e as Error).message.replace(/\.?$/, '. ') +
          'It is kept, and this is the original map.',
      );
    }
    history.replaceState(null, '', '?map=' + id);
  } catch (e) {
    if (n === ticket) {
      status(String(e));
      world.value = source;
      document.querySelector('main')!.inert = !doc;
    }
  }
}
world.onchange = () => {
  if (unsaved && !confirm('This draft could not be saved. Leave without exporting it?')) {
    world.value = source;
    return;
  }
  unsaved = false;
  void open();
};
search.oninput = library;
el('assets').onclick = () => {
  mode = undefined;
  tab(false);
  status('Choose a prop to locate it or place a new one');
};
el('details').onclick = () => tab(true);
el('spawn').onclick = () => {
  tab(false);
  action('spawn', 'Set start');
};
el('plus').onclick = () => magnify(1.5);
el('minus').onclick = () => magnify(1 / 1.5);
el('fit').onclick = fit;
window.onkeydown = (e) => {
  if (e.key === 'Escape') {
    if (plan.open) tab(false);
    placement = undefined;
    mode = undefined;
    status('Placement canceled');
  }
};
for (const name of ['undo', 'redo'])
  el(name).onclick = () => {
    if (catchUp()) return;
    if (plan.open) tab(false);
    doc.history(name === 'redo');
    selected = undefined;
    refresh();
    status(persist());
  };
el('reset').onclick = () => {
  if (confirm('Reset this draft to the original map?')) {
    load(original, source);
    status(persist());
  }
};
el('export').onclick = () => {
  if (!doc) return;
  const plants = plantsKnown(doc.map),
    ask = plantsQuestion(doc.map);
  if (ask && !confirm(ask)) return status('Not exported');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([doc.exportForGame()], { type: 'application/json' }));
  a.download = doc.map.id + '.json';
  a.click();
  unsaved = false;
  if (plants && !doc.map.planting)
    status(`Exported. This map has no street plants: the game adds its own ${plants}`);
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
el('open').onclick = () => el('file').click();
el<HTMLInputElement>('file').onchange = async () => {
  const input = el<HTMLInputElement>('file'),
    file = input.files?.[0];
  input.value = '';
  if (!file) return;
  try {
    if (file.size > 2e6) throw Error('Choose a map under 2 MB');
    const text = await file.text();
    const parsed = new CurbsideDocument(text);
    if (!confirm('Open ' + parsed.map.name + ' in the imported map slot? Export your previous import to keep it.'))
      return;
    ticket++;
    load(text, 'import');
    addImport();
    world.value = 'import';
    history.replaceState(null, '', '?map=import');
    status(persist());
  } catch (e) {
    status(String(e));
  }
};
function review(play: boolean) {
  if (!doc) return;
  const list = newWarnings(doc.map, isPlaceId(source) ? (JSON.parse(original) as MapFile) : undefined);
  if (!list.length) return play ? drive() : status('No route or density warnings');
  const panel = el<HTMLDialogElement>('issues'),
    root = el('findings');
  root.replaceChildren();
  for (const w of list.slice(0, 6))
    button(root, w.text + ' ↗', () => {
      panel.close();
      selected = undefined;
      cx = w.point.x;
      cz = w.point.z;
      zoom = 4;
      if (w.activity) {
        Object.assign(activities, w.activity);
        showActivities();
      } else if (w.road) build(w.road);
      else tab(false);
      status(w.text);
      draw();
    });
  if (list.length > 6) line(root, list.length - 6 + ' more · check again after fixes');
  el('anyway').hidden = !play;
  el('anyway').onclick = () => {
    panel.close();
    drive();
  };
  el('keep').onclick = () => panel.close();
  panel.showModal();
}
el('check').onclick = () => review(false);
el('drive').onclick = () => review(true);
function drive() {
  if (!doc || catchUp()) return;
  try {
    const race =
      !el('activities').hidden && activities.group === 'races'
        ? doc.map.content?.races?.[activities.index]
        : undefined;
    const job = !el('activities').hidden && activities.group === 'jobs'
      ? doc.map.content?.jobs?.[activities.index] : undefined;
    sessionStorage.setItem(CUSTOM_MAP_KEY, testDriveFile(doc.export(), race ? activities.index : undefined));
    if (persist().startsWith('Storage full') && !confirm('Draft could not be saved. Continue to test drive?'))
      return;
    const { group, index, gate } = activities;
    history.replaceState(
      {
        curbside: {
          source,
          cx,
          cz,
          zoom,
          selected,
          group,
          index,
          gate,
          panel: plan.open
            ? 'plan'
            : !el('activities').hidden
              ? 'tasks'
              : !inspector.hidden
                ? 'inspector'
                : 'assets',
          plan: plan.location(),
          scroll: inspector.parentElement!.scrollTop,
        },
      },
      '',
    );
    try {
      clearTestDrive(localStorage);
    } catch {
      // Storage full or blocked: the last drive's progress stays.
    }
    location.assign(
      '../curbside-city/index.html?map=custom&play=1&view=chase&testdrive=1&studio=' + source +
        (race ? '&race=' + encodeURIComponent(race.id) : job ? '&job=' + encodeURIComponent(job.id) : ''),
    );
  } catch (e) {
    status('Cannot store test map · ' + e);
  }
}
const sheet = el<HTMLDialogElement>('newSheet');
el('newTown').onclick = () => {
  if (unsaved && !confirm('Leave unsaved changes?')) return;
  sheet.returnValue = '';
  sheet.showModal();
};
sheet.onclose = () => {
  if (sheet.returnValue !== 'create') return;
  try {
    const town = newCurbsideTown(
      el<HTMLInputElement>('townName').value,
      (id) => localStorage.getItem('studio:curbside:1:' + id) !== null,
    );
    const text = encodeMap(town);
    new CurbsideDocument(text);
    localStorage.setItem('studio:curbside:1:' + town.id, text);
    ticket++;
    world.add(new Option(town.name, town.id));
    world.value = town.id;
    load(text, town.id);
    history.replaceState(null, '', '?map=' + town.id);
    status('Town created · tap to build');
  } catch (error) {
    status(String(error));
  }
};
function addImport() {
  if (!world.querySelector('option[value=import]')) world.add(new Option('Imported map', 'import'));
}
try {
  for (const [id, name] of localTowns(localStorage)) world.add(new Option(name, id));
  if (localStorage.getItem('studio:curbside:1:import')) addImport();
} catch {}
const id = new URLSearchParams(location.search).get('map');
if (id && Array.from(world.options).some((o) => o.value === id)) world.value = id;
async function launch() {
  const file = new URLSearchParams(location.search).get('play');
  if (file !== null) {
    try {
      if (!/^[a-z0-9_-][a-z0-9_.-]{0,39}$/i.test(file)) throw Error('Choose a town id.');
      status('Opening town…');
      const res = await fetch('../assets/curbside/maps/' + file + '.json');
      if (!res.ok) throw Error('Cannot find this town.');
      const text = await res.text();
      if (readMap(text).id !== file) throw Error('Town id does not match the file name.');
      sessionStorage.setItem(CUSTOM_MAP_KEY, text);
      location.replace('../curbside-city/index.html?map=custom&play=1&view=chase');
    } catch (err) {
      await open();
      status(String(err));
    }
    return;
  }
  await open();
  if (!doc || !backTo || backTo.source !== source) return;
  // History traversal restores controls by their position after pageshow.
  // The form at that position may now describe a race instead of a district.
  if (document.readyState !== 'complete')
    await new Promise<void>((resolve) => window.addEventListener('pageshow', () => resolve(), { once: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (backTo.source !== source) return;
  world.value = source;
  cx = backTo.cx;
  cz = backTo.cz;
  zoom = backTo.zoom;
  if (backTo.panel === 'tasks') {
    const { group, index, gate } = backTo;
    Object.assign(activities, { group, index, gate });
    showActivities();
  } else if (backTo.panel === 'plan') {
    build(backTo.plan.road);
    if (backTo.plan.area) plan.boundary(backTo.plan.area, backTo.plan.outline);
  } else if (backTo.panel === 'inspector' && backTo.selected && item(backTo.selected)) focus(backTo.selected);
  inspector.parentElement!.scrollTop = backTo.scroll;
  draw();
  status('Back from test drive');
}
void launch().then(() => document.documentElement.removeAttribute('data-opening'));
el('director').onclick = () => location.assign('./director.html?map=' + source);
