import { keyboardAccess } from '../keyboard';
keyboardAccess();
import {
  asMap,
  furnishTown,
  generate,
  fit,
  over,
  length,
  labels,
  types,
  sizes,
  buildings,
  fresh,
  readTown,
  bounds,
  type Town,
  type House,
  type Plan,
} from './plan';
import { encodeMap, readMap } from '../../curbside-city/workshop/roads';
import { editRoom } from './roomEditor';
import { townView } from './view';

const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id);
const select = (id: string) => el<HTMLSelectElement>(id);
const status = (s: string, warn = false) => {
  el('status').textContent = s;
  el('status').classList.toggle('warn', warn);
};
const message = (e: unknown) => status(e instanceof Error ? e.message : String(e), true);
const key = 'studio:town-design:1';
const mapKey = 'studio:curbside:1:';
let town = fresh(),
  saved: string | null = null,
  firstError: unknown;
try {
  saved = localStorage.getItem(key);
  if (saved) town = readTown(saved);
} catch (e) {
  firstError = e;
}
let plan: Plan,
  chosen = 'lot5',
  wide = false;
const history: Town[] = [];
const street = (id: string) =>
  id === 'main'
    ? 'Main Street'
    : id === 'cross-1'
      ? 'Highway'
      : id.startsWith('cross')
        ? 'Cross street ' + (Number(id.slice(5)) + 1)
        : id === 'east'
          ? 'East lane'
          : 'West lane';
const house = () => plan.houses.find((h) => h.id === chosen);
const road = () => plan.roads.find((r) => r.id === chosen);
const view = townView(el('view')).catch((e) => {
  el('building').textContent = '3D unavailable';
  message(e);
  return undefined;
});
const paper = document.querySelector<SVGSVGElement>('#paper')!;
const group = paper.querySelector('g')!;
let zoom = 1,
  cx = 0,
  cz = 0,
  scale = 1,
  horizontal = false;
function rows(id: string, options: readonly string[]) {
  const s = select(id);
  s.replaceChildren(...options.map((v) => new Option(v, v)));
}
rows('kind', types);
rows('size', sizes);
for (const kind of buildings) select('use').add(new Option(labels[kind], kind));
function coords() {
  const w = paper.clientWidth,
    h = paper.clientHeight;
  horizontal = w > h;
  scale =
    zoom *
    Math.min((horizontal ? h : w) / (plan.half * 2 + 22), (horizontal ? w : h) / (plan.bottom - plan.top + 28));
  group.setAttribute(
    'transform',
    'translate(' +
      w / 2 +
      ' ' +
      h / 2 +
      ') scale(' +
      scale +
      ') rotate(' +
      (horizontal ? 90 : 0) +
      ') translate(' +
      -cx +
      ' ' +
      -cz +
      ')',
  );
}
function draw() {
  // Only numeric geometry and fixed palette values go into this drawing.
  let svg =
    '<rect x="-165" y="' +
    plan.top +
    '" width="330" height="' +
    (plan.bottom - plan.top) +
    '" rx="9" fill="#274942" stroke="#54766b" stroke-width="2"/>';
  if (plan.water)
    for (let z = plan.top + 60; z < plan.bottom - 40; z += 64)
      svg += '<path d="M-165 ' + z + 'h-24" stroke="#e3bb87" stroke-width="6"/>';
  for (const r of plan.roads)
    svg +=
      '<path data-road="' +
      r.id +
      '" d="M' +
      r.a.join(' ') +
      'L' +
      r.b.join(' ') +
      '" stroke-linecap="round" stroke="' +
      (r.id === chosen ? '#ffc475' : Object.hasOwn(town.streets, r.id) ? '#6cddcd' : '#acbfb3') +
      '" stroke-width="' +
      r.width +
      '"/>';
  for (const h of plan.houses) {
    const { w, d } = bounds(h);
    svg +=
      '<rect data-lot="' +
      h.id +
      '" x="' +
      (h.x - w / 2) +
      '" y="' +
      (h.z - d / 2) +
      '" width="' +
      w +
      '" height="' +
      d +
      '" rx="1" fill="' +
      (h.id === chosen
        ? '#ffbd69'
        : town.edits[h.id]
          ? '#60ebd1'
          : h.kind === 'shop' || h.kind === 'diner'
            ? '#eca68b'
            : '#f2e8c8') +
      '"/>';
    if (h.id === chosen)
      svg +=
        '<circle cx="' +
        h.x +
        '" cy="' +
        h.z +
        '" r="' +
        (Math.max(w, d) / 2 + 5) +
        '" stroke-width="2" fill="none" stroke="#ffbd69"/>';
  }
  const [x, z] = plan.roads[0].a;
  svg += '<path fill="#102834" d="M' + x + ' ' + (z - 24) + 'l5 12 -5 -3 -5 3z"/>';
  group.innerHTML = svg;
  coords();
}
function centre() {
  const h = house(),
    r = road();
  cx = zoom > 1 ? (h?.x ?? r?.a[0] ?? 0) : 0;
  cz = zoom > 1 ? (h?.z ?? r?.a[1] ?? 0) : (plan.top + plan.bottom) / 2;
}
function controls() {
  const h = house();
  select('address').value = chosen;
  el('house').hidden = el('coords').hidden = !h;
  el('street').hidden = !!h;
  el('restore').disabled = !town.edits[chosen] && !Object.hasOwn(town.streets, chosen);
  el('aerial').textContent = wide ? 'Close up' : 'Above';
  if (h) {
    select('use').value = h.kind;
    select('use').disabled = !!h.room;
    el('room').textContent = h.room ? 'Edit room' : 'Fit room';
    input('sign').hidden = !['shop', 'diner', 'fuel', 'motel'].includes(h.kind);
    input('sign').value = h.sign;
    input('x').value = String(h.x);
    input('z').value = String(h.z);
  } else {
    input('pull').value = String(town.streets[chosen] ?? 0);
    el('metres').textContent = input('pull').value + ' m';
  }
}
function focus() {
  const h = house();
  wide = !h;
  controls();
  draw();
  void view.then((v) => v?.focus(plan, h));
  status(
    h
      ? 'Drag to move. Amber marks the selection, mint marks edits.'
      : 'Drag across the street to move it with its junctions.',
  );
}
function render() {
  const raw = generate(town);
  plan = fit(raw, town);
  if (!house() && !road()) chosen = plan.houses[0]?.id ?? 'main';
  wide = wide || !house();
  select('kind').value = town.kind;
  select('size').value = town.size;
  input('name').value = el('title').textContent = town.name;
  el('seed').textContent = 'Seed ' + town.seed;
  el('undo').disabled = !history.length;
  const badge = el('budget');
  badge.classList.toggle('warn', over(raw));
  badge.textContent = over(raw)
    ? 'Over phone limits · fitted ' +
      plan.houses.length +
      '/' +
      raw.houses.length +
      ' buildings · ' +
      Math.ceil(length(plan)) +
      '/' +
      Math.ceil(length(raw)) +
      ' m'
    : 'Phone · ' + plan.houses.length + '/40 buildings · ' + Math.ceil(length(plan)) + '/2,000 m';
  select('address').replaceChildren(
    ...plan.houses
      .slice()
      .sort((a, b) => Number(a.id.slice(3)) - Number(b.id.slice(3)))
      .map(
        (h) => new Option(Number(h.id.slice(3)) + 1 + ' · ' + labels[h.kind] + (h.room ? ' · Room' : ''), h.id),
      ),
    ...Array.from(new Set(plan.roads.map((r) => r.id)), (k) => new Option(street(k), k)),
  );
  controls();
  draw();
  const current = plan,
    h = wide ? undefined : house();
  void view.then((v) => v?.replace(current, asMap(town, current), h)).catch(message);
}
function persist() {
  try {
    if (firstError || localStorage.getItem(key) !== saved) throw Error();
    const s = JSON.stringify(town);
    localStorage.setItem(key, s);
    saved = s;
    el('saved').textContent = '✓ Saved';
  } catch {
    el('saved').textContent = 'Save a file';
    status('Storage unavailable or changed. Use File → Save design.', true);
  }
}
function change(apply: (t: Town) => void, info = 'Hand edits stay when you roll.') {
  const next = structuredClone(town);
  try {
    apply(next);
    const s = JSON.stringify(next);
    if (s === JSON.stringify(town)) {
      controls();
      return;
    }
    readTown(s);
  } catch (e) {
    message(e);
    render();
    return;
  }
  history.push(town);
  if (history.length > 60) history.shift();
  town = next;
  status(info);
  persist();
  render();
}
function editHouse(modify: (h: House) => void) {
  const selected = house();
  if (!selected) return;
  change((t) => {
    const h = { ...selected };
    modify(h);
    t.edits[h.id] = h;
  });
}
el('room').onclick = () => {
  const lot = house();
  if (!lot) return;
  editRoom(
    lot,
    (h, angle) => {
      const draft = { ...plan, houses: plan.houses.map((o) => (o.id === h.id ? h : o)) };
      void view.then((v) => v?.replace(draft, asMap(town, draft), h, angle)).catch(message);
    },
    (h) => {
      if (h) {
        try {
          readTown(JSON.stringify({ ...town, edits: { ...town.edits, [h.id]: h } }));
        } catch (e) {
          message(e);
          return;
        }
      }
      document.body.classList.remove('fitting');
      wide = false;
      if (h && JSON.stringify(town.edits[h.id]) !== JSON.stringify(h)) {
        change((t) => (t.edits[h.id] = h), h.room ? 'Room attached. Edit room to see inside.' : 'Room removed.');
      } else {
        render();
        status('Back in town.');
      }
    },
    status,
  );
};
el('undo').onclick = () => {
  town = history.pop() ?? town;
  persist();
  render();
  status('Undone.');
};
select('kind').onchange = () => change((t) => (t.kind = select('kind').value as Town['kind']));
select('size').onchange = () => {
  zoom = 1;
  change((t) => (t.size = select('size').value as Town['size']));
  centre();
  coords();
};
el('roll').onclick = () =>
  change(
    (t) => (t.seed = crypto.getRandomValues(new Uint32Array(1))[0]),
    'Rolled new buildings. Hand edits kept.',
  );
select('use').onchange = () => editHouse((h) => (h.kind = select('use').value as House['kind']));
input('sign').onchange = () => editHouse((h) => (h.sign = input('sign').value.trim()));
el('turn').onclick = () => editHouse((h) => (h.turn = (h.turn + 1) % 4));
el('remove').onclick = () => change((t) => (t.edits[chosen] = null), 'Removed. Undo brings it back.');
el('restore').onclick = () =>
  change((t) => {
    delete t.streets[chosen];
    delete t.edits[chosen];
  }, 'Returned to the generated plan.');
for (const axis of ['x', 'z'] as const)
  input(axis).onchange = () => editHouse((h) => (h[axis] = input(axis).valueAsNumber));
input('pull').oninput = () => (el('metres').textContent = input('pull').value + ' m');
input('pull').onchange = () => change((t) => (t.streets[chosen] = input('pull').valueAsNumber));
const address = select('address');
address.onchange = () => {
  chosen = address.value;
  centre();
  focus();
};
for (const [name, step] of [
  ['prev', -1],
  ['next', 1],
] as const)
  el(name).onclick = () => {
    address.selectedIndex = (address.selectedIndex + address.length + step) % address.length;
    address.dispatchEvent(new Event('change'));
  };
el('aerial').onclick = () => {
  if (!house()) {
    chosen = plan.houses[0]?.id ?? 'main';
    focus();
    return;
  }
  wide = !wide;
  controls();
  void view.then((v) => v?.focus(plan, wide ? undefined : house()));
};
for (const [id, amount] of [
  ['plus', 2],
  ['minus', 0.5],
  ['fit', 0],
] as const)
  el(id).onclick = () => {
    zoom = Math.max(1, Math.min(8, zoom * amount));
    centre();
    coords();
  };
const snap = (n: number) => Math.round(n * 2) / 2;
paper.onpointerdown = (e) => {
  if (!e.isPrimary || e.button !== 0) return;
  const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(group.getScreenCTM()!.inverse());
  const dist = (x: number, z: number) => Math.hypot(x - at.x, z - at.y);
  const nearest = plan.houses.slice().sort((a, b) => dist(a.x, a.z) - dist(b.x, b.z))[0];
  const hit =
    plan.houses.find((h) => Math.abs(h.x - at.x) <= bounds(h).w / 2 && Math.abs(h.z - at.y) <= bounds(h).d / 2) ??
    (nearest && dist(nearest.x, nearest.z) < 7 / scale ? nearest : undefined);
  const road = plan.roads.find(
    (r) =>
      Math.abs(at.x - (r.a[0] + r.b[0]) / 2) < (Math.abs(r.a[0] - r.b[0]) + r.width) / 2 + 2 &&
      Math.abs(at.y - (r.a[1] + r.b[1]) / 2) < (Math.abs(r.a[1] - r.b[1]) + r.width) / 2 + 2,
  );
  const id = hit?.id ?? road?.id;
  const start = [cx, cz];
  if (id) {
    chosen = id;
    focus();
  }
  paper.setPointerCapture(e.pointerId);
  const delta = (m: PointerEvent) => [
    (horizontal ? m.clientY - e.clientY : m.clientX - e.clientX) / scale,
    (horizontal ? e.clientX - m.clientX : m.clientY - e.clientY) / scale,
  ];
  paper.onpointermove = (m) => {
    if (m.pointerId !== e.pointerId) return;
    const [x, z] = delta(m);
    if (!id) {
      cx = start[0] - x;
      cz = start[1] - z;
      coords();
      return;
    }
    const axis = road?.axis ?? 0;
    const offset = Math.max(-12, Math.min(12, snap((town.streets[id] ?? 0) + [x, z][axis])));
    group.querySelectorAll(hit ? '[data-lot="' + id + '"]' : '[data-road="' + id + '"]').forEach((o) => {
      const d = offset - (town.streets[id] ?? 0);
      o.setAttribute(
        'transform',
        'translate(' + (hit ? x : axis === 0 ? d : 0) + ' ' + (hit ? z : axis === 1 ? d : 0) + ')',
      );
    });
  };
  paper.onlostpointercapture = (m) => {
    if (m.pointerId === e.pointerId) {
      paper.onpointermove = paper.onpointerup = null;
      draw();
    }
  };
  paper.onpointerup = (m) => {
    if (m.pointerId !== e.pointerId || Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
    const [x, z] = delta(m);
    if (hit)
      editHouse((h) => {
        h.x = snap(hit.x + x);
        h.z = snap(hit.z + z);
      });
    else if (road)
      change(
        (t) =>
          (t.streets[road.id] = Math.max(-12, Math.min(12, snap((t.streets[road.id] ?? 0) + [x, z][road.axis])))),
      );
  };
};
const dialog = document.querySelector('dialog')!;
el('file').onclick = () => dialog.showModal();
el('furnish').onclick = () => {
  dialog.close();
  const { edits, added } = furnishTown(town);
  if (!added.length) return status('No untouched diners, cottages or motels have space for a room.');
  change(
    (next) => (next.edits = edits),
    'Fitted ' + added.length + '. Choose an address marked Room, then Edit room.',
  );
};
input('name').onchange = () => change((t) => (t.name = input('name').value.trim()));
el('save').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(town)], { type: 'application/json' }));
  a.download = town.name + '.town.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  dialog.close();
};
el('load').onclick = () => input('import').click();
input('import').onchange = async () => {
  const f = input('import').files?.[0];
  if (!f) return;
  input('import').value = '';
  dialog.close();
  try {
    if (f.size > 400000) throw Error('Choose a Studio town design under 400 KB.');
    const next = readTown(await f.text());
    change((t) => Object.assign(t, next), 'Design opened.');
    zoom = 1;
    centre();
    coords();
  } catch (e) {
    message(e);
  }
};
el('reset').onclick = () => {
  change((t) => {
    t.edits = {};
    t.streets = {};
  }, 'Hand edits cleared. Undo brings them back.');
  dialog.close();
};
el('open').onclick = () => {
  try {
    const m = asMap(town, plan, (id) => localStorage.getItem(mapKey + id) !== null);
    const text = encodeMap(m);
    readMap(text);
    localStorage.setItem(mapKey + m.id, text);
    location.assign('./curbside.html?map=' + m.id);
  } catch (e) {
    message(e);
  }
};
render();
centre();
coords();
new ResizeObserver(coords).observe(paper);
if (firstError) status('Local design unreadable. Save changes to a separate file.', true);
else {
  status('Drag a street or building on the plan. Drag the view to orbit.');
  persist();
}
document.documentElement.removeAttribute('data-opening');
