import { registerPosition } from '../../room-study/fifties';
import { labels, sizes, type House } from './plan';
import { fitRoom, freshRoom, furniture, place, roomPlan, styles, type RoomDesign, type Placement } from './room';
import type { RoomAngle } from './view';

const el = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const select = (id: string) => el<HTMLSelectElement>(id);
const coord = (axis: 'x' | 'z') => el<HTMLInputElement>('p' + axis);
const label = (s: string) => s[0].toUpperCase() + s.slice(1).replace('_', ' ');
const floor = document.querySelector<SVGSVGElement>('#floor')!;
const rect = (a: { x: number; z: number; w: number; d: number }, fill: string, attrs = '') =>
  '<rect x="' +
  (a.x - a.w / 2) +
  '" y="' +
  (-a.z - a.d / 2) +
  '" width="' +
  a.w +
  '" height="' +
  a.d +
  '" fill="' +
  fill +
  '" ' +
  attrs +
  '/>';

export function editRoom(
  original: House,
  preview: (h: House, angle: RoomAngle) => void,
  finish: (h?: House) => void,
  report: (s: string, warn?: boolean) => void,
) {
  let draft = original.room ?? freshRoom(original.kind === 'diner' ? 'diner' : 'motel', original.seed);
  const firstPiece = () =>
    Math.max(
      0,
      roomPlan(draft).items.findIndex((a) => a.kind === 'booth' || a.kind === 'bed'),
    );
  let index = firstPiece();
  const history: { draft: RoomDesign; index: number }[] = [];
  const swap = select('swap'),
    piece = select('piece'),
    size = select('roomSize'),
    style = select('finish'),
    kind = select('roomKind'),
    angle = select('angle');
  size.replaceChildren(...sizes.map((name, i) => new Option(name, String(i))));

  swap.replaceChildren(...furniture.map((k) => new Option(label(k), k)));
  angle.value = 'Inside';
  document.body.classList.add('fitting');
  const house = () => ({ ...original, room: draft, kind: fitRoom(draft, original.kind).shell });
  const show = () => preview(house(), angle.value as RoomAngle);
  const fail = (e: unknown) => report(e instanceof Error ? e.message : 'Check the room layout.', true);

  function display() {
    const p = roomPlan(draft);
    const converted = house().kind !== original.kind;
    el('attach').textContent = converted
      ? 'Fit ' + labels[house().kind].toLowerCase()
      : original.room
        ? 'Save room'
        : 'Attach';
    el('detach').hidden = !original.room;
    el('undoRoom').disabled = !history.length;
    el('area').textContent =
      labels[original.kind] + ' · ' + Number(p.width.toFixed(2)) + ' × ' + p.depth + ' m · Seed ' + p.seed;
    size.value = String(draft.size);
    kind.value = draft.kind;
    style.replaceChildren(
      ...styles.filter((s) => s !== 'Fifties' || draft.kind === 'diner').map((s) => new Option(s, s)),
    );
    style.value = draft.style;
    const till = angle.querySelector('option[value="Till"]');
    if (draft.style === 'Fifties' && registerPosition(p)) {
      if (!till) angle.add(new Option('Till', 'Till'));
    } else if (till) {
      if (angle.value === 'Till') angle.value = 'Inside';
      till.remove();
    }
    piece.replaceChildren(...p.items.map((v, i) => new Option(i + 1 + ' · ' + label(v.kind), String(i))));
    piece.value = String(index);
    const a = p.items[index];
    swap.value = a.kind;
    for (const axis of ['x', 'z'] as const) coord(axis).value = String(Number(a[axis].toFixed(2)));
    floor.setAttribute('viewBox', [-0.5, -p.depth - 0.5, p.width + 1, p.depth + 1.45].join(' '));
    let svg = p.rooms.map((r, i) => rect(r.bounds, i ? '#203945' : '#274757')).join('');
    for (const w of p.walls) svg += rect(w, '#c4d6d7');
    for (const w of p.windows) svg += rect({ ...w, w: w.width, d: 0.16 }, '#48badf');
    for (const door of p.doors) svg += rect({ ...door, w: door.width, d: 0.13 }, '#7ef6ce');
    svg +=
      '<path transform="translate(' +
      p.entry.x +
      ' .14)" d="M-.24 .34L0 0l.24 .34M0 0v.61" stroke="#7ef6ce" stroke-width=".089" fill="none"/>';
    const paint = ['#8fdbca', '#f6a391', '#a5b6ff', '#ff9a94'][styles.indexOf(draft.style)];
    p.items.forEach((a, i) => {
      svg +=
        '<g data-piece="' +
        i +
        '">' +
        rect(a, i === index ? '#ffc06d' : paint, 'rx=".09" stroke="#162d38" stroke-width=".04"') +
        '<text x="' +
        a.x +
        '" y="' +
        (-a.z + 0.09) +
        '" font-size=".26" text-anchor="middle" font-weight="700" fill="#102632">' +
        (i + 1) +
        '</text></g>';
    });
    floor.innerHTML = svg;
  }
  function update(next: RoomDesign, reset = false) {
    roomPlan(next);
    history.push({ draft, index });
    if (history.length > 60) history.shift();
    draft = next;
    if (reset) index = firstPiece();
    display();
    show();
    report(
      house().kind !== original.kind
        ? 'This will replace the ' +
            labels[original.kind].toLowerCase() +
            ' with a ' +
            labels[house().kind].toLowerCase() +
            '.'
        : reset
          ? 'New layout. Undo restores the last one.'
          : 'Draft updated. ' + el('attach').textContent + ' to keep it.',
    );
  }
  function move(to: Placement) {
    try {
      update(place(draft, index, to));
    } catch (e) {
      display();
      fail(e);
    }
  }
  const selected = () => roomPlan(draft).items[index];
  function layout() {
    update(
      {
        ...draft,
        style: kind.value !== 'diner' && draft.style === 'Fifties' ? 'Sea glass' : draft.style,
        kind: kind.value as RoomDesign['kind'],
        size: Number(size.value),
        edits: {},
      },
      true,
    );
  }
  size.onchange = kind.onchange = layout;
  style.onchange = () => update({ ...draft, style: style.value as RoomDesign['style'] });
  el('reroll').onclick = () =>
    update({ ...draft, edits: {}, seed: crypto.getRandomValues(new Uint32Array(1))[0] }, true);
  angle.onchange = show;
  piece.onchange = () => {
    index = Number(piece.value);
    display();
  };
  swap.onchange = () => move({ ...selected(), kind: swap.value as Placement['kind'] });
  for (const axis of ['x', 'z'] as const)
    coord(axis).onchange = () => move({ ...selected(), [axis]: coord(axis).valueAsNumber });
  el('undoRoom').onclick = () => {
    const old = history.pop();
    if (!old) return;
    ({ index, draft } = old);
    display();
    show();
    report('Last room change undone.');
  };
  el('cancelRoom').onclick = () => finish();
  el('attach').onclick = () => finish(house());
  el('detach').onclick = () => {
    const h = { ...original };
    delete h.room;
    finish(h);
  };
  floor.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const target = (e.target as Element).closest('[data-piece]');
    if (!target) return;
    index = Number(target.getAttribute('data-piece'));
    display();
    const start = selected(),
      inverse = floor.getScreenCTM()!.inverse();
    const part = floor.querySelector('[data-piece="' + index + '"]')!;
    const offset = (m: PointerEvent) =>
      new DOMPoint(m.clientX - e.clientX, m.clientY - e.clientY, 0, 0).matrixTransform(inverse);
    floor.setPointerCapture(e.pointerId);
    floor.onpointermove = (m) => {
      if (m.pointerId !== e.pointerId) return;
      const { x, y } = offset(m);
      part.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
    };
    floor.onpointerup = (m) => {
      if (m.pointerId !== e.pointerId || Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 4) return;
      const { x, y } = offset(m);
      move({ ...start, x: start.x + x, z: start.z - y });
    };
    floor.onlostpointercapture = (m) => {
      if (m.pointerId !== e.pointerId) return;
      floor.onpointermove = floor.onpointerup = null;
      display();
    };
  };
  display();
  show();
  report(
    house().kind === original.kind
      ? 'Drag to snap every 10 cm. Size, kind and dice start a new layout.'
      : 'Fitting this room changes the building to a ' + labels[house().kind].toLowerCase() + '.',
  );
}
