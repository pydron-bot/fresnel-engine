import {
  addFixture,
  fixtures,
  removeFixture,
  writeFixture,
  transform,
  type Fixture,
  type Point,
  type Ref,
  type FixtureKind,
} from './fixtures.ts';
import type { EditorState } from '../../tethered/src/editor/state.ts';
import type { VehicleKind } from '../../tethered/src/sim/vehicles.ts';
import type { PlanView } from '../../tethered/src/editor/plan.ts';
import { clamp } from './fixtures.ts';
const colors = { relay: '#6af4d7', vehicle: '#ffc775', gate: '#ef9b87', shutter: '#ef9b87' };
/** Only what the match uses can be changed: a vehicle stands on a point, and every relay is held from 7 m around. */
const can = (f: Ref | undefined, mode: 'move' | 'turn' | 'size') =>
  !f || mode === 'move' || (mode === 'turn' ? f.kind !== 'relay' : f.kind === 'gate' || f.kind === 'shutter');
export function arenaPlan(root: HTMLElement, st: EditorState, plan: PlanView, say: (s: string) => void) {
  root.innerHTML = `<div class="ap-surface"><canvas aria-label="Arena plan"></canvas><div class="ap-scale"><button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button>Fit</button></div></div>
 <aside>
 <h3>Add to plan</h3>
 <div class="ap-tools"><button data-add="vehicle">+ Pad</button><button data-add="shutter">+ Gate</button><button data-add="relay">+ Relay</button></div>
 <label>Vehicle<select aria-label="Vehicle"><option>bike</option><option>hammer</option><option>apc</option><option>tank</option><option>kestrel</option></select></label>
 <h3>Selection</h3><select aria-label="Plan item"></select>
 <div class="ap-tools"><button data-mode="move">Move</button><button data-mode="turn">Turn</button><button data-mode="size">Size</button></div>
 <output></output><div class="ap-tools"><button data-edit="undo">Undo</button><button data-edit="redo">Redo</button><button data-edit="delete">Remove</button></div>
 <p>Pick an item and drag. A pad can turn, a gate can turn by 90° and change its size. A relay is always held from 7 m around. Drag empty space to pan. With the plan focused, arrows adjust the chosen item or pan. Enter places at the crosshair.</p></aside>`;
  const canvas = root.querySelector('canvas')!,
    ctx = canvas.getContext('2d')!;
  const [model, items] = root.querySelectorAll('select');
  const label = root.querySelector('output')!;
  const all = (s: string) => Array.from(root.querySelectorAll<HTMLButtonElement>(s));
  let mode: 'move' | 'turn' | 'size' = 'move',
    placing: FixtureKind | undefined,
    selected: Ref | undefined;
  let center: Point = { x: 0, z: 0 },
    zoom = 1,
    scale = 1,
    w = 1,
    h = 1;
  let drag: undefined | { id: number; start: Point; target?: Fixture; cx: number; cz: number; next?: Fixture };
  function fit() {
    const boxes = st.built.map.boxes;
    const min = (axis: 'x' | 'z') => Math.min(...boxes.map((b) => b.min[axis]), 0);
    const max = (axis: 'x' | 'z') => Math.max(...boxes.map((b) => b.max[axis]), 0);
    center = { x: (min('x') + max('x')) / 2, z: (min('z') + max('z')) / 2 };
    zoom = 1;
    paint();
  }
  const screen = (p: Point) => ({ x: (p.x - center.x) * scale + w / 2, z: (p.z - center.z) * scale + h / 2 });
  const at = (e: PointerEvent) => ({
    x: (e.offsetX - w / 2) / scale + center.x,
    z: (e.offsetY - h / 2) / scale + center.z,
  });
  function active(f: Ref) {
    return f.kind === selected?.kind && f.index === selected?.index;
  }
  function paint() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const map = st.built.map,
      boxes = map.boxes;
    const span = (axis: 'x' | 'z') =>
      Math.max(...boxes.map((b) => b.max[axis]), 4) - Math.min(...boxes.map((b) => b.min[axis]), -4);
    scale = zoom * Math.min(w / span('x'), h / span('z')) * 0.87;
    const rect = (p: Point, b: Point) => {
      const a = screen(p),
        end = screen(b);
      ctx.fillRect(a.x, a.z, end.x - a.x, end.z - a.z);
    };
    for (const b of [...boxes].sort((a, b) => a.max.y - b.max.y)) {
      ctx.fillStyle =
        b.kind === 'floor'
          ? '#153143'
          : b.kind === 'wall'
            ? '#536a78'
            : b.team === 0
              ? '#307497'
              : b.team === 1
                ? '#a55c44'
                : '#405869';
      rect(b.min, b.max);
    }
    const grid = scale * Math.pow(2, Math.round(Math.log2(28 / scale)));
    const zero = screen({ x: 0, z: 0 });
    ctx.fillStyle = '#b6f4ff12';
    for (let x = zero.x % grid; x < w; x += grid) ctx.fillRect(x, 0, 1, h);
    for (let z = zero.z % grid; z < h; z += grid) ctx.fillRect(0, z, w, 1);
    map.spawns.forEach((team, t) => {
      for (const s of team) {
        const a = screen(s.pos);
        ctx.fillStyle = t ? '#ff8c6b' : '#55c6ff';
        ctx.fillRect(a.x - 3, a.z - 3, 6, 6);
      }
    });
    label.textContent = 'Tap an item on the plan';
    const list = fixtures(st.doc);
    for (const item of list) {
      const f = active(item) && drag?.next ? drag.next : item;
      const { x, z } = screen(f),
        r = (f.width * scale) / 2;
      ctx.save();
      ctx.translate(x, z);
      ctx.rotate(-f.yaw);
      ctx.fillStyle = colors[f.kind] + '55';
      ctx.strokeStyle = colors[f.kind];
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (f.kind === 'relay' || f.kind === 'vehicle') ctx.arc(0, 0, r, 0, 2 * Math.PI);
      else ctx.rect(-r, (-f.depth * scale) / 2, r * 2, f.depth * scale);
      ctx.fill();
      ctx.stroke();
      if (f.kind === 'vehicle' || f.kind === 'relay') {
        ctx.beginPath();
        ctx.moveTo(-5, -4);
        ctx.lineTo(0, -Math.max(13, r));
        ctx.lineTo(5, -4);
        ctx.stroke();
      }
      ctx.rotate(f.yaw);
      if (active(f)) {
        ctx.strokeStyle = '#fff';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(18, r + 5), 0, Math.PI * 2);
        ctx.stroke();
        label.textContent =
          f.kind === 'vehicle'
            ? 'Faces ' + Math.round((f.yaw * 180) / Math.PI) + '°'
            : f.kind === 'relay'
              ? 'Held from 7 m around'
              : f.width.toFixed(1) + ' × ' + f.depth.toFixed(1) + ' m';
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(
        (f.kind === 'shutter' || f.kind === 'gate' ? 'Gate' : f.label) + ' ' + (f.index + 1),
        0,
        f.z < 0 ? -r - 9 : Math.max(25, (f.depth * scale) / 2 + 15),
      );
      ctx.restore();
    }
    if (placing && canvas.matches(':focus-visible')) {
      ctx.save();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w / 2 - 10, h / 2);
      ctx.lineTo(w / 2 + 10, h / 2);
      ctx.moveTo(w / 2, h / 2 - 10);
      ctx.lineTo(w / 2, h / 2 + 10);
      ctx.stroke();
      ctx.restore();
    }
  }
  function sync() {
    const list = fixtures(st.doc);
    items.replaceChildren(new Option('Choose an item', ''));
    for (const [i, f] of list.entries()) items.add(new Option(f.label + ' ' + (f.index + 1), String(i)));
    items.selectedIndex = list.findIndex(active) + 1;
    const current = list.find(active);
    if (!current) selected = undefined;
    if (current?.kind === 'vehicle') model.value = current.label;
    for (const b of all('[data-add]')) {
      b.setAttribute('aria-pressed', String(b.dataset.add === placing));
      b.disabled =
        b.dataset.add === 'relay' && (st.doc.mode === 'assault' || (st.doc.authored?.relays?.length ?? 0) >= 3);
    }
    if (!can(selected, mode)) mode = 'move';
    for (const b of all('[data-mode]')) {
      b.disabled = !can(selected, b.dataset.mode as typeof mode);
      b.setAttribute('aria-pressed', String(!placing && b.dataset.mode === mode));
    }
    all('[data-edit=delete]')[0].disabled = !selected;
    paint();
  }
  items.onchange = () => {
    selected = fixtures(st.doc)[items.selectedIndex - 1];
    placing = undefined;
    if (selected) {
      const f = selected as Fixture;
      center = { x: f.x, z: f.z };
    }
    sync();
  };
  model.onchange = () => {
    if (selected?.kind === 'vehicle' && !placing)
      st.change((d) => (d.authored!.vehicles![selected!.index].kind = model.value as VehicleKind));
  };
  // Chromium may omit the synthetic click on the tap immediately following a drag.
  // Mode and placement choices are idempotent. Keep click for keyboard and mouse.
  function choice(b: HTMLButtonElement, choose: () => void) {
    b.onpointerup = (e) => {
      if (
        e.isPrimary &&
        e.pointerType === 'touch' &&
        !b.disabled &&
        document.elementFromPoint(e.clientX, e.clientY) === b
      )
        choose();
    };
    b.onclick = choose;
  }
  for (const b of all('[data-mode]'))
    choice(b, () => {
      placing = undefined;
      mode = b.dataset.mode as typeof mode;
      sync();
      say(mode === 'move' ? 'Drag an item' : 'Drag anywhere around the selected item');
    });
  for (const b of all('[data-add]'))
    choice(b, () => {
      placing = b.dataset.add as FixtureKind;
      selected = undefined;
      sync();
      say('Tap the plan to place it');
    });
  for (const b of all('[data-edit]'))
    b.onclick = () => {
      placing = undefined;
      if (b.dataset.edit === 'undo') st.undo();
      else if (b.dataset.edit === 'redo') st.redo();
      else if (selected) st.change((d) => removeFixture(d, selected!));
      selected = undefined;
      sync();
    };
  const [plus, minus, reset] = all('.ap-scale button');
  plus.onclick = () => {
    zoom = Math.min(32, zoom * 1.5);
    paint();
  };
  minus.onclick = () => {
    zoom = Math.max(0.5, zoom / 1.5);
    paint();
  };
  reset.onclick = fit;
  function place(p: Point, list: Fixture[]) {
    if (placing) {
      const kind = placing === 'shutter' && st.doc.mode === 'assault' ? 'gate' : placing;
      const x = Math.round(p.x),
        z = Math.round(p.z);
      if (Math.max(Math.abs(x), Math.abs(z)) > 395) return say('Place it closer to the center.');
      st.change((d) => addFixture(d, kind, { x, z, y: plan.groundAt(x, z) }, model.value as VehicleKind));
      selected = { kind, index: list.filter((f) => f.kind === kind).length };
      mode = 'move';
      placing = undefined;
      sync();
      say('Drag or use arrows to move');
    }
  }
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-description', 'Arrows change the selection or pan. Enter places at the crosshair.');
  canvas.onfocus = canvas.onblur = () => paint();
  canvas.onkeydown = (e) => {
    if (drag || e.metaKey || e.ctrlKey || e.altKey) return;
    const list = fixtures(st.doc);
    if (e.key === 'Enter' && placing && !e.repeat) {
      e.preventDefault();
      place(center, list);
      return;
    }
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dz = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dz) return;
    e.preventDefault();
    const f = list.find(active);
    const step = e.shiftKey ? 0.5 : 2;
    if (!f || placing) {
      center = { x: center.x + dx * step, z: center.z + dz * step };
      paint();
      return;
    }
    const gate = f.kind === 'gate' || f.kind === 'shutter';
    const angle = (dx || dz) * (gate ? Math.PI / 2 : Math.PI / (e.shiftKey ? 72 : 12));
    const from = { x: f.x, z: f.z - 1 };
    const to =
      mode === 'turn'
        ? { x: f.x + Math.sin(angle), z: f.z - Math.cos(angle) }
        : mode === 'size' && !gate
          ? { x: f.x, z: f.z - Math.max(1, f.width / 2 + (dx || dz) * step) }
          : { x: f.x + dx * step, z: from.z + dz * step };
    if (mode === 'size' && !gate) from.z = f.z - f.width / 2;
    const next = { ...f, ...transform(f, mode, from, to) };
    st.change((d) => writeFixture(d, next, next));
    sync();
  };
  canvas.onpointerdown = (e) => {
    if (drag || e.button !== 0) return;
    const p = at(e),
      list = fixtures(st.doc);
    if (placing) return place(p, list);
    const dist = (f: Fixture) => Math.hypot(f.x - p.x, f.z - p.z);
    const target =
      mode === 'move' || !selected
        ? list
            .sort((a, b) => dist(a) - dist(b))
            .find((f) => dist(f) <= Math.max(22 / scale, Math.max(f.width, f.depth) / 2))
        : list.find(active);
    selected = target;
    drag = { id: e.pointerId, start: p, target, cx: e.clientX, cz: e.clientY };
    canvas.setPointerCapture(e.pointerId);
    sync();
  };
  canvas.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const t = drag.target;
    if (t) drag.next = { ...t, ...transform(t, mode, drag.start, at(e)) };
    else {
      center.x -= (e.clientX - drag.cx) / scale;
      center.z -= (e.clientY - drag.cz) / scale;
      drag.cx = e.clientX;
      drag.cz = e.clientY;
    }
    paint();
  };
  canvas.onpointerup = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    // A quick drag can end before the last coalesced move reaches this canvas.
    const { target, start } = drag;
    const end = at(e);
    const moved = Math.hypot(end.x - start.x, end.z - start.z) * scale >= 2;
    const next = target && moved ? { ...target, ...transform(target, mode, start, end) } : undefined;
    drag = undefined;
    if (next) st.change((d) => writeFixture(d, next, next));
    sync();
  };
  canvas.onpointercancel = () => {
    drag = undefined;
    paint();
  };
  new ResizeObserver(paint).observe(canvas);
  st.on('doc', sync);
  sync();
  fit();
  return fit;
}
