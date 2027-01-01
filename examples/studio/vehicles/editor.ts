import type { GameProject } from 'fresnel-engine/experimental';
import {
  clampVehicleMeasures,
  getPreset,
  VEHICLE_PRESETS,
  type VehicleKind,
  type VehicleMeasures,
  type VehicleLod,
} from '../../../src/experimental/vehicles';
import { download, pickFile } from '../project/sheet';
import type { Commit } from '../shell/assets';
import { levels, readVehicle, roll, start, vehicleGlb, view, type Design } from './asset';
import { showroom } from './view';
import './vehicles.css';

type Field = keyof VehicleMeasures;
const labels = {
  length: 'Length',
  height: 'Height',
  width: 'Width',
  wheelbase: 'Axle spacing',
  hoodRatio: 'Hood',
  glassRatio: 'Windows',
  wheelRadius: 'Wheel radius',
  wheelWidth: 'Tire width',
  groundClearance: 'Clearance',
  lampScale: 'Lamps',
};
type Dimension = keyof typeof labels;
const limits = (d: Design) => ({
  ...getPreset(d.kind).ranges,
  hoodRatio: [0.06, 0.44],
  glassRatio: [0.18, 0.5],
  wheelWidth: [0.12, 0.4],
  groundClearance: [0.1, 0.45],
  lampScale: [0.55, 1.65],
});
const starts: [VehicleKind, string, number][] = [
  ['sedan', 'Harbor', 0x538ad0],
  ['coupe', 'Ember', 0xc5482b],
  ['suv', 'Spruce', 0x3d7860],
  ['pickup', 'Dune', 0xe7b563],
  ['coach', 'Express', 0xc8e1e9],
  ['motorcycle', 'Plum', 0xac6388],
];
export async function editVehicle(project: GameProject, id: string | undefined, commit: Commit) {
  let d = id ? readVehicle(await project.asset(id)) : start('sedan');
  const dialog = document.createElement('dialog');
  dialog.className = 'vehicleStudio';
  dialog.setAttribute('aria-label', 'Vehicle designer');
  dialog.innerHTML = `<header><strong>Vehicles</strong><button data-undo>Undo</button><button data-redo>Redo</button><button data-exit>Close</button></header>
 <section class="bay">
 <button data-handle="length" aria-label="Length">↔</button><button data-handle="height" aria-label="Height">↕</button><button data-handle="wheelRadius" aria-label="Wheel radius">R</button>
 <div class="tools"><select aria-label="Detail"></select><button data-center>Reset view</button><button data-hide>Hide dots</button></div>
 <output hidden></output><button data-profile hidden>Side view</button><div class="drivePad" hidden><button value="left" aria-label="Left">◀</button><button value="right" aria-label="Right">▶</button><button value="brake">Brake</button><button value="gas">Gas</button></div>
 </section>
 <aside><div class="starts"></div>
 <label>Name <input type=text maxlength=58></label>
 <div class="pair"><select aria-label="Kind"></select><select aria-label="Style"><option value="realistic">Realistic</option><option value="curbside">Curbside</option></select></div>
 <div class="paints"></div><div class="pair"><button data-roll>Roll dice</button><button data-open>Open GLB</button></div>
 <p>Drag the dots to resize. Check a box to keep that setting when rolling.</p>
 <div class="sliders"></div><label>Road dust <input type=range min=0 max=1 step=.05></label>
 </aside>
 <footer><div role="status">Preparing vehicle…</div><button data-drive>Test drive</button><button data-download>Export GLB</button><button data-save>Save vehicle</button></footer>`;
  const find = <E extends HTMLElement = HTMLButtonElement>(s: string) => dialog.querySelector<E>(s)!;
  const name = find<HTMLInputElement>('[type=text]'),
    status = find('[role=status]'),
    style = find<HTMLSelectElement>('[aria-label=Style]'),
    kind = find<HTMLSelectElement>('[aria-label=Kind]'),
    detail = find<HTMLSelectElement>('[aria-label=Detail]');
  name.value = id ? project.manifest.assets[id].name : getPreset(d.kind).label;
  for (const p of VEHICLE_PRESETS) kind.add(new Option(p.label, p.kind));
  let saved: string | undefined,
    driving = false,
    frame = 0,
    origin: Design | undefined,
    dirty = false;
  const history: Design[] = [],
    future: Design[] = [],
    locks = new Set<Field>();
  const sliders = new Map<Dimension, HTMLInputElement>(),
    colors = new Map<'paintHex' | 'secondaryHex' | 'trimHex', HTMLInputElement>();
  const dust = find<HTMLInputElement>('aside>label [type=range]');
  const before = d,
    oldName = name.value;
  const remember = (prior: Design) => {
    if (JSON.stringify(d) === JSON.stringify(prior)) return;
    history.push(prior);
    if (history.length > 60) history.shift();
    future.length = 0;
  };
  function begin() {
    origin ??= d;
  }
  function end(cancel = false) {
    if (!origin) return;
    if (cancel) d = origin;
    else remember(origin);
    origin = undefined;
    refresh();
  }
  function change(next: Design) {
    const prior = d;
    d = next;
    remember(prior);
    refresh();
  }
  function measure(k: Dimension, value: number) {
    begin();
    d = { ...d, measures: clampVehicleMeasures(d.kind, { ...d.measures, [k]: value }, d.look) };
    refresh();
  }
  let autoName = oldName;
  function refresh() {
    if (!id && name.value === autoName) name.value = autoName = getPreset(d.kind).label;
    dirty = JSON.stringify(d) !== JSON.stringify(before) || name.value !== oldName;
    find('[data-undo]').disabled = !history.length;
    find('[data-redo]').disabled = !future.length;
    kind.value = d.kind;
    style.value = d.look;
    for (const [key, s] of sliders) {
      const [a, b] = limits(d)[key];
      s.min = String(a);
      s.max = String(b);
      s.value = String(d.measures[key]);
      s.nextElementSibling!.textContent = key.endsWith('Ratio')
        ? Math.round(Number(s.value) * 100) + '%'
        : Number(s.value).toFixed(2) + (key === 'lampScale' ? '×' : ' m');
    }
    for (const [key, s] of colors)
      s.value = '#' + (key === 'trimHex' ? d.trimHex : d.measures[key]).toString(16).padStart(6, '0');
    dust.value = String(d.dirt);
    const opts = levels(d.kind);
    if (detail.options.length !== opts.length) {
      detail.replaceChildren(...opts.map((k) => new Option(k[0].toUpperCase() + k.slice(1), k)));
      detail.value = 'near';
    }
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        try {
          const v = view(d, origin ? 'near' : (detail.value as VehicleLod));
          shop?.set(v);
          status.textContent =
            v.combined.triangleCount.toLocaleString() + ' triangles · ' + Math.round(v.metadata.massKg) + ' kg';
          find('[data-save]').disabled = false;
        } catch (e) {
          status.textContent = String(e);
          find('[data-save]').disabled = true;
        }
      });
  }
  for (const [k, label] of Object.entries(labels) as [Dimension, string][]) {
    const row = document.createElement('div');
    row.innerHTML =
      '<input type=checkbox aria-label="Keep ' +
      label +
      '"><label>' +
      label +
      '<input type=range step=.005 aria-label="' +
      label +
      '"><span></span></label>';
    const lock = row.querySelector('input')!;
    lock.onchange = () => (lock.checked ? locks.add(k) : locks.delete(k));
    const s = row.querySelector<HTMLInputElement>('[type=range]')!;
    sliders.set(k, s);
    s.oninput = () => measure(k, Number(s.value));
    s.onchange = () => end();
    find('.sliders').append(row);
  }
  for (const [key, label] of [
    ['paintHex', 'Paint'],
    ['secondaryHex', 'Accent'],
    ['trimHex', 'Trim'],
  ] as const) {
    const wrap = document.createElement('label');
    wrap.textContent = label;
    const c = document.createElement('input');
    c.type = 'color';
    c.oninput = () => {
      begin();
      const n = parseInt(c.value.slice(1), 16);
      d = key === 'trimHex' ? { ...d, trimHex: n } : { ...d, measures: { ...d.measures, [key]: n } };
      refresh();
    };
    c.onchange = () => end();
    colors.set(key, c);
    wrap.append(c);
    find('.paints').append(wrap);
  }
  dust.oninput = () => {
    begin();
    d = { ...d, dirt: Number(dust.value) };
    refresh();
  };
  dust.onchange = () => end();
  for (const [k, title, paintHex] of starts) {
    const b = document.createElement('button');
    b.textContent = title;
    b.title = getPreset(k).label;
    const sample = start(k);
    sample.measures.paintHex = paintHex;
    b.prepend(portrait(sample));
    b.style.setProperty('--paint', '#' + paintHex.toString(16));
    b.onclick = () => {
      const next = start(k, d.look);
      next.measures.paintHex = paintHex;
      change(next);
    };
    find('.starts').append(b);
  }
  kind.onchange = () => change(start(kind.value as VehicleKind, d.look));
  style.onchange = () => change({ ...d, look: style.value as Design['look'] });
  detail.onchange = () => refresh();
  name.oninput = () => (dirty = name.value !== oldName || JSON.stringify(d) !== JSON.stringify(before));
  find('[data-roll]').onclick = () => {
    for (let i = 0; i < 10; i++) {
      const next = roll(d, locks, Math.floor(Math.random() * 1e6));
      if (next !== d) {
        change(next);
        return;
      }
    }
    status.textContent = 'Uncheck a size to roll again.';
  };
  find('[data-undo]').onclick = () => {
    if (history.length) {
      future.push(d);
      d = history.pop()!;
      refresh();
    }
  };
  find('[data-redo]').onclick = () => {
    if (future.length) {
      history.push(d);
      d = future.pop()!;
      refresh();
    }
  };
  find('[data-open]').onclick = async () => {
    try {
      const f = await pickFile('.glb');
      if (f) change(readVehicle(await f.arrayBuffer()));
    } catch {
      status.textContent = 'Choose a vehicle GLB from Studio.';
    }
  };
  find('[data-download]').onclick = () => {
    try {
      download(new Blob([vehicleGlb(d)], { type: 'model/gltf-binary' }), (name.value.trim() || d.kind) + '.glb');
    } catch (e) {
      status.textContent = String(e);
    }
  };
  const drive = find('[data-drive]');
  function setDrive(on: boolean) {
    if (on) {
      cancelAnimationFrame(frame);
      frame = 0;
      shop?.set(view(d, 'near'));
    }
    driving = on;
    dialog.classList.toggle('driving', on);
    drive.textContent = on ? 'End drive' : 'Test drive';
    shop?.drive(on);
    if (on) status.textContent = 'Slalom · Arrows or W A S D';
    else refresh();
  }
  drive.onclick = () => setDrive(!driving);
  const hide = find('[data-hide]');
  hide.onclick = () => (hide.textContent = dialog.classList.toggle('noHandles') ? 'Show dots' : 'Hide dots');
  find('[data-center]').onclick = () => shop?.reset();
  for (const b of dialog.querySelectorAll<HTMLButtonElement>('[data-handle]'))
    b.onclick = () => sliders.get(b.dataset.handle as Dimension)?.focus();
  let shop: Awaited<ReturnType<typeof showroom>> | undefined;
  dialog.inert = true;
  document.body.append(dialog);
  dialog.showModal();
  try {
    shop = await showroom(find('.bay'), (key, delta, done, cancel) => {
      if (done) return end(cancel);
      begin();
      const [lo, hi] = limits(d)[key];
      measure(key, Math.round((origin!.measures[key] + delta * (hi - lo)) * 1000) / 1000);
    });
    dialog.inert = false;
    refresh();
    await new Promise<void>((resolve) => {
      const close = () => {
        if (driving) return setDrive(false);
        if (!dirty || confirm('Discard this vehicle edit?')) resolve();
      };
      dialog.oncancel = (e) => {
        e.preventDefault();
        if (!dialog.inert) close();
      };
      find('[data-exit]').onclick = close;
      find('[data-save]').onclick = async () => {
        const label = name.value.trim();
        if (!label) {
          status.textContent = 'Name the vehicle first.';
          name.focus();
          return;
        }
        dialog.inert = true;
        try {
          const bytes = vehicleGlb(d);
          await commit(id ? 'Edit vehicle' : 'Design vehicle', async (draft) => {
            if (id) {
              await draft.replaceAsset(id, bytes, 'glb', { name: label, kind: 'model' });
              saved = id;
            } else saved = await draft.addAsset('model', label, bytes, 'glb');
          });
          resolve();
        } catch (e) {
          dialog.inert = false;
          status.textContent = String(e);
        }
      };
    });
    return saved;
  } finally {
    cancelAnimationFrame(frame);
    shop?.dispose();
    dialog.close();
    dialog.remove();
  }
}

// Small side elevations from the same far meshes, without creating six renderers.
function portrait(d: Design) {
  const canvas = document.createElement('canvas');
  canvas.width = 222;
  canvas.height = 90;
  const c = canvas.getContext('2d')!;
  const { positions: p, colors, indices } = view(d, 'far').combined;
  const scale = Math.min(204 / d.measures.length, 80 / d.measures.height);
  const faces = Array.from({ length: indices.length / 3 }, (_, i) => i * 3);
  const depth = (i: number) => p[indices[i] * 3] + p[indices[i + 1] * 3] + p[indices[i + 2] * 3];
  for (const i of faces.sort((a, b) => depth(b) - depth(a))) {
    const offset = indices[i] * 3;
    c.beginPath();
    for (let j = 0; j < 3; j++) {
      const k = indices[i + j] * 3;
      c.lineTo(111 + scale * p[k + 2], 85 - scale * p[k + 1]);
    }
    const channel = (n: number) => Math.round(255 * Math.pow(colors[offset + n], 1 / 2.2));
    c.fillStyle = c.strokeStyle = 'rgb(' + [0, 1, 2].map(channel).join(',') + ')';
    c.closePath();
    c.stroke();
    c.fill();
  }
  return canvas;
}
