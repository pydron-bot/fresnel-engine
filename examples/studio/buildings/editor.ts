import { orbitKeys } from '../viewKeys';
import {uses,useRecipe,useKeys} from '../../../src/experimental/buildings/uses';
import {design} from '../../../src/experimental/buildings/parcel';
import {dates,changeHistory,clocks,type History} from '../../../src/experimental/buildings/history';
import { measured } from '../../../src/experimental/buildings/metric';
import { axisKey, orient, measurements, dragHandle, projectAxis, storey } from '../../buildingHandles';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { GameProject } from 'fresnel-engine/experimental';
import type { Commit } from '../shell/assets';
import { choose } from '../project/sheet';
import { studio } from '../designerRenderer';
import { buildingGlb, model, preset, readBuilding, styles, type Plan, type Recipe } from './asset';
import { controls, roll } from './controls';
import { plot } from './plot';
import '../trees/editor.css';
import './editor.css';

const dice = () => crypto.getRandomValues(new Uint32Array(1))[0];
const labels: Record<string, string> = {
  storey: 'Floor height',
  floorHeight: 'Floor height',
  pitch: 'Roof rise',
  rise: 'Roof rise',
  machines: 'Roof units',
  glass: 'Glass share',
  base: 'Lobby floors',
  hall: 'Hall offset',
  office: 'Office offset',
  shed: 'Shed offset',
  yard: 'Containers',
  bays: 'Windows across',
  palette: 'Paint scheme',
};
const title = (key: string) => labels[key] ?? key[0].toUpperCase() + key.slice(1);
const value = (r: Recipe, k: string): number => Reflect.get(r, k);

export async function editBuilding(p: GameProject, id: string | undefined, commit: Commit) {
  const initial: Plan = id ? readBuilding(await p.asset(id)) : { recipe: preset('keys'), finish: '#ffffff' };
  let plan = initial,
    saved: string | undefined,
    saving = false;
  const renderer = await studio();
  const dialog = document.createElement('dialog');
  dialog.className = 'treeShop buildShop';
  dialog.setAttribute('aria-label', 'Building designer');
  dialog.innerHTML = `<header><strong>Buildings</strong><button data-undo>Undo</button><button data-redo>Redo</button><button data-exit>Close</button></header>
 <div class="styles" role="group" aria-label="Building styles"></div>
 <div class="treePane"><div class="handles"></div></div>
 <div class="settings">
 <label>Building name<input data-name maxlength="60"></label>
 <label>View<select aria-label="View" data-view><option value="fit">Whole building</option><option value="eye">Street · eye height</option><option value="car">From a car</option><option value="roof">Above the roof</option></select></label>
 <div class="twigRow"><button data-roll>⚄ Vary design</button><button data-dice>Roll seed</button></div>
 <small>Drag a handle to shape the building. Lock settings to keep them when varying the design.</small>
 <div class="params"></div></div>
 <footer><div role="status"></div><button data-save>Save building</button></footer>`;
  const find = <E extends HTMLElement = HTMLButtonElement>(selector: string) => dialog.querySelector<E>(selector)!;
  const pane = find<HTMLElement>('.treePane'),
    params = find<HTMLElement>('.params'),
    name = find<HTMLInputElement>('[data-name]'),
    status = find<HTMLElement>('[role=status]'),
    save = find('[data-save]');
  const displayName=(r:Recipe)=>r.kind!=='cottage'&&r.use?uses[r.use][0]:styles[r.kind];
  const originalName = (name.value = id ? p.manifest.assets[id].name : displayName(plan.recipe));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.05, 3000),
    orbit = new OrbitControls(camera, renderer.domElement);
  const releaseKeys = orbitKeys(renderer.domElement, orbit);
  renderer.domElement.setAttribute('aria-label', 'Drag to orbit the building');
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  pane.prepend(renderer.domElement);
  const site = plot(scene);
  orbit.enablePan = false;
  orbit.maxPolarAngle = 1.58;
  const undo: Plan[] = [],
    redo: Plan[] = [],
    locks = new Set<string>();
  let built: ReturnType<typeof model> | undefined,
    frame = 0,
    fit = true,
    dirty = true;
  const view = find<HTMLSelectElement>('[data-view]');
  view.onchange = () => {
    fit = true;
    draw();
  };
  let direction: T.Vector3 | undefined;
  const projections = new Map<string, ReturnType<typeof projectAxis>>();
  const readout = document.createElement('output');
  readout.hidden = true;
  readout.className = 'dimensions';
  pane.append(readout);
  function refit() {
    if (view.value === 'fit') direction = camera.position.clone().sub(orbit.target).normalize();
    fit = true;
    draw();
  }
  const grips = new Map<string, HTMLButtonElement>();
  function render() {
    frame = 0;
    if (dirty) {
      try {
        const replacement = model(plan);
        built?.dispose();
        built = replacement;
        scene.add(built.mesh);
        site.under(built.mesh.geometry.boundingBox!);
        status.textContent = (built.mesh.geometry.index!.count / 3).toLocaleString() + ' triangles';
        save.disabled = false;
      } catch (e) {
        status.textContent = String(e);
        save.disabled = true;
      }
      dirty = false;
    }
    if (!built) return;
    const bounds = built.mesh.geometry.boundingBox!,
      center = bounds.getCenter(new T.Vector3()),
      size = bounds.getSize(new T.Vector3());
    if (fit) {
      fit = false;
      orbit.target.copy(center);
      const distance = Math.max(size.y, Math.hypot(size.x, size.z) / camera.aspect) * 2.3 + size.z * 0.6;
      camera.position
        .copy(center)
        .addScaledVector(direction ?? new T.Vector3(0.48, 0.34, 1).normalize(), distance);
      direction = undefined;
      orbit.minDistance = distance * 0.19;
      orbit.maxDistance = distance * 3;
      const r = plan.recipe;
      const street = view.value === 'eye',
        car = view.value === 'car';
      camera.fov = view.value === 'fit' ? 36 : 51;
      if (street || car) {
        const front = r.depth / 2 + (r.kind === 'factory' ? r.hall : 0);
        const back = street ? 10 : Math.max(11, r.width * 0.65);
        const aim = Math.min(size.y * 0.47, street ? 4.35 : r.kind === 'factory' ? 5 : 8);
        orbit.target.set(0, aim, front - (car ? 2 : 0));
        camera.position.set(street ? -5 : Math.min(12, r.width * 0.54), street ? 1.65 : 1.18, front + back);
        orbit.minDistance = 2;
      } else if (view.value === 'roof') {
        const span = Math.max(r.width, r.depth) / Math.min(1, camera.aspect);
        orbit.target.set(0, bounds.max.y - Math.min(size.y * 0.27, 8), 0);
        camera.position.set(span * 0.62, bounds.max.y + span * 0.62, span * 0.71);
        orbit.minDistance = 2;
      }
      camera.updateProjectionMatrix();
      find<HTMLElement>('.handles').hidden = view.value !== 'fit';
      orbit.update();
    }
    renderer.render(scene, camera);
    const w = pane.clientWidth,
      h = pane.clientHeight;
    const occupied: number[][] = [];
    for (const [key, b] of grips) {
      const point = new T.Vector3(
        key === 'width' ? bounds.max.x : key === 'depth' ? bounds.min.x : center.x,
        key === 'width' || key === 'depth' ? size.y * 0.16 : key === 'floors' ? size.y * 0.56 : bounds.max.y,
        key === 'depth' ? bounds.min.z : key === 'width' || key === 'floors' ? bounds.max.z : center.z,
      );
      if (axisKey(key)) {
        const projection = projectAxis(camera, point, key, w, h);
        projections.set(key, projection);
        orient(b, projection);
      }
      point.project(camera);
      const clamp = (v: number, n: number) => Math.max(24, Math.min(n - 24, v));
      const left = ((point.x + 1) * w) / 2,
        top = ((1 - point.y) * h) / 2;
      const side = key === 'depth' || key === 'floors' ? -1 : 1;
      // Offset narrow towers' handles to either side. Pick the nearest
      // free position even if orbiting projects two corners together.
      const edge = side < 0 ? Math.min(left, w / 2 - 54) : Math.max(left, w / 2 + 54);
      let x = clamp(edge, w),
        y = clamp(top, h);
      const taken = (u: number, v: number) =>
        occupied.some(([a, b]) => Math.abs(a - u) < 46 && Math.abs(b - v) < 46);
      if (taken(x, y)) {
        let best = Infinity;
        for (let i = 24; i <= w - 24; i += 12)
          for (let j = 24; j <= h - 24; j += 12) {
            const score = (i - edge) ** 2 + (j - top) ** 2;
            if (score < best && !taken(i, j)) {
              x = i;
              y = j;
              best = score;
            }
          }
      }
      occupied.push([x, y]);
      b.style.left = x + 'px';
      b.style.top = y + 'px';
    }
    dialog.removeAttribute('aria-busy');
  }
  function draw() {
    frame ||= requestAnimationFrame(render);
  }
  orbit.addEventListener('change', draw);
  const observer = new ResizeObserver(() => {
    const w = pane.clientWidth,
      h = pane.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fit = true;
    draw();
  });
  function sync() {
    find('[data-undo]').disabled = !undo.length;
    find('[data-redo]').disabled = !redo.length;
    find('[data-dice]').disabled = locks.has('seed');
    for (const b of dialog.querySelectorAll<HTMLButtonElement>('[data-kind]'))
      b.setAttribute('aria-pressed', String((plan.recipe.kind==='cottage'?plan.recipe.kind:plan.recipe.use??plan.recipe.kind) === b.dataset.kind));
    for (const input of params.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]')) {
      const k = input.dataset.key!;
      const time=Object.hasOwn(dates,k);
      input.value = k === 'finish' ? plan.finish : time ? String((plan.recipe.history??clocks)[k as keyof History]) : String(Reflect.get(plan.recipe, k));
      const output = input.parentElement?.querySelector('output');
      if (output) output.textContent = time&&!plan.recipe.history?'Original':input.value;
    }
  }
  function update(next: Plan) {
    if (displayName(plan.recipe)!==displayName(next.recipe)) {
      if (name.value === displayName(plan.recipe)) name.value = displayName(next.recipe);
      plan = next;
      fit = true;
      settings();
    } else plan = next;
    if (view.value !== 'fit') fit = true;
    dirty = true;
    dialog.setAttribute('aria-busy', 'true');
    sync();
    draw();
  }
  function record(prev: Plan) {
    if (JSON.stringify(prev) === JSON.stringify(plan)) return;
    undo.push(prev);
    redo.length = 0;
    sync();
  }
  function edited(before: Plan, key: string, v: unknown) {
    if(Object.hasOwn(dates,key))return {...before,recipe:{...before.recipe,history:changeHistory(before.recipe.history,key as keyof History,Number(v))}};
    return { ...before, recipe: measured({ ...measured(before.recipe), [key]: v }, locks, key) };
  }
  function change(next: Plan) {
    const prev = plan;
    update(next);
    record(prev);
    if (prev.recipe.kind === next.recipe.kind) refit();
  }
  function travel(from: Plan[], to: Plan[]) {
    if (!from.length) return;
    to.push(plan);
    update(from.pop()!);
    refit();
  }
  find('[data-undo]').onclick = () => travel(undo, redo);
  find('[data-redo]').onclick = () => travel(redo, undo);
  dialog.addEventListener('keydown', (e) => {
    // A name being typed has its own undo.
    if (saving || !(e.ctrlKey || e.metaKey) || (e.target instanceof HTMLInputElement && !e.target.dataset.key))
      return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    e.stopPropagation();
    if (key === 'y' || e.shiftKey) travel(redo, undo);
    else travel(undo, redo);
  });
  find('[data-roll]').onclick = () => change(roll(plan, locks, dice()));
  find('[data-dice]').onclick = () => change(edited(plan, 'seed', dice()));
  for (const kind of Object.keys(styles) as Recipe['kind'][]) {
    const b = document.createElement('button');
    b.textContent = styles[kind];
    b.dataset.kind = kind;
    b.onclick = () => {
      if (displayName(plan.recipe)!==styles[kind]) change({ ...plan, recipe: preset(kind) });
    };
    find('.styles').append(b);
  }
  for(const use of useKeys){
    const b=document.createElement('button');
    b.textContent=uses[use][0];
    b.dataset.kind=use;
    b.onclick=()=>{if(displayName(plan.recipe)!==uses[use][0])change({...plan,recipe:measured(design(useRecipe(use)))})};
    find('.styles').append(b);
  }
  function grip(key: string, glyph: string, [lo, hi, step]: readonly number[]) {
    const b = document.createElement('button');
    b.textContent = glyph;
    b.dataset.hold = '';
    b.setAttribute('aria-label', 'Drag ' + title(key).toLowerCase());
    b.title = title(key);
    const move = (before: Plan, delta: number) => {
      const v = Number(Math.min(hi, Math.max(lo, value(before.recipe, key) + step * delta)).toFixed(3));
      update(edited(before, key, v));
      readout.textContent = measurements(plan.recipe);
    };
    b.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      const before = plan;
      const axis = projections.get(key);
      readout.hidden = !axis;
      readout.textContent = measurements(before.recipe);
      dragHandle(
        b,
        e,
        (p) => {
          const dx = p.clientX - e.clientX,
            dy = p.clientY - e.clientY;
          const increment = key === 'floors' ? storey(before.recipe) : step;
          move(
            before,
            Math.round(
              axis ? axis.metres(dx, dy) / increment : -dy / Math.max(3, Math.min(24, (180 * step) / (hi - lo))),
            ),
          );
        },
        (p) => {
          if (p.type === 'pointercancel') update(before);
          else record(before);
          readout.hidden = true;
          if (axis) refit();
        },
      );
    };
    b.onkeydown = (e) => {
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const before = plan;
        move(before, ['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1);
        record(before);
        if (axisKey(key)) refit();
      }
    };
    grips.set(key, b);
    find('.handles').append(b);
  }
  function settings() {
    params.replaceChildren();
    find('.handles').replaceChildren();
    grips.clear();
    projections.clear();
    labels.bays =
      plan.recipe.kind === 'garage'
        ? 'Columns across'
        : plan.recipe.kind === 'factory'
          ? 'Roof teeth'
          : 'Windows across';
    function field(key: string, options?: string[], bounds?: readonly number[]) {
      const row = document.createElement('div'),
        label = document.createElement('label'),
        lock = document.createElement('button');
      row.className = 'twigRow';
      label.textContent = title(key);
      const control = options ? document.createElement('select') : document.createElement('input');
      if (control instanceof HTMLSelectElement) {
        for (const item of options!) control.add(new Option(item, item));
      } else if (bounds) {
        const [lo, hi, step] = bounds;
        control.type = 'range';
        control.min = String(lo);
        control.max = String(hi);
        control.step = String(step);
        label.append(document.createElement('output'));
      } else if (key === 'seed') {
        control.type = 'number';
        control.min = '0';
        control.max = '4294967295';
        control.required = true;
      } else if (key === 'finish') control.type = 'color';
      else {
        control.maxLength = 24;
        control.required = true;
      }
      control.dataset.key = key;
      control.setAttribute('aria-label', title(key));
      let start: Plan | undefined;
      const apply = () => {
        if (!control.checkValidity() || !control.value.trim()) {
          sync();
          return;
        }
        start ??= plan;
        const v =
          key === 'chimney'
            ? control.value === 'true'
            : bounds || key === 'seed'
              ? Number(control.value)
              : control.value.trim();
        update(
          key === 'finish'
            ? { ...plan, recipe: measured(plan.recipe), finish: control.value }
            : edited(start, key, v),
        );
      };
      if (bounds) control.oninput = apply;
      control.onchange = () => {
        apply();
        if (start) record(start);
        if (bounds) refit();
        start = undefined;
      };
      control.onpointercancel = () => {
        if (start) update(start);
        start = undefined;
      };
      label.append(control);
      row.append(label);
      if (key !== 'finish'&&!Object.hasOwn(dates,key)) {
        const locked = () => {
          lock.textContent = locks.has(key) ? 'Held' : 'Lock';
          lock.setAttribute('aria-pressed', String(locks.has(key)));
        };
        lock.setAttribute('aria-label', 'Lock ' + title(key).toLowerCase());
        lock.onclick = () => {
          if (!locks.delete(key)) locks.add(key);
          locked();
          sync();
        };
        locked();
        row.append(lock);
      }
      params.append(row);
    }
    const r = plan.recipe;
    Object.assign(labels,dates);
    for (const k of Object.keys(dates))field(k,undefined,k==='built'||k==='viewed'?[1500,2100,1]:[0,100,1]);
    field('seed');
    field('finish');
    for (const { key, bounds } of controls(r)) {
      field(key, undefined, bounds);
      const glyph: Record<string, string> = {
        pitch: '⌃',
        rise: '⌃',
        machines: '⌃',
      };
      if (axisKey(key) || glyph[key]) grip(key, glyph[key] ?? '', bounds);
    }
    if (r.kind === 'keys' || r.kind === 'shop') field('footprint', ['straight', 'L', 'corner', 'U']);
    if (r.kind === 'motel' || r.kind === 'fuel' || r.kind === 'diner' || r.kind === 'hotel' || r.kind === 'shop')
      field('sign');
    if (r.kind === 'cottage') {
      field('pattern', ['plain', 'braces', 'cross']);
      field('chimney', ['true', 'false']);
    }
  }
  try {
    dialog.setAttribute('aria-busy', 'true');
    document.body.append(dialog);
    dialog.showModal();
    settings();
    sync();
    observer.observe(pane);
    find('[data-kind="' + plan.recipe.kind + '"]').scrollIntoView({ inline: 'nearest' });
    await new Promise<void>((resolve) => {
      const close = async () => {
        if (saving) return;
        if (name.value !== originalName || JSON.stringify(initial) !== JSON.stringify(plan)) {
          const discard = await choose('Leave without saving?', 'This design has changes.', [
            { label: 'Discard changes', value: true },
            { label: 'Stay', value: false },
          ]);
          if (!discard) return;
        }
        resolve();
      };
      dialog.oncancel = (e) => {
        e.preventDefault();
        void close();
      };
      find('[data-exit]').onclick = close;
      save.onclick = async () => {
        const label = name.value.trim();
        if (!label) {
          name.focus();
          status.textContent = 'Give this building a name.';
          return;
        }
        if (saving) return;
        saving = true;
        dialog.inert = true;
        try {
          const data = await buildingGlb(plan);
          await commit(id ? 'Edit building' : 'Design building', async (d) => {
            if (id) {
              await d.replaceAsset(id, data, 'glb', { name: label, kind: 'model' });
              saved = id;
            } else saved = await d.addAsset('model', label, data, 'glb');
          });
          resolve();
        } catch (e) {
          status.textContent = String(e);
          dialog.inert = false;
          saving = false;
        }
      };
    });
    return saved;
  } finally {
    cancelAnimationFrame(frame);
    observer.disconnect();
    releaseKeys();
    orbit.dispose();
    built?.dispose();
    site.dispose();
    renderer.setSize(1, 1, false);
    dialog.remove();
  }
}
