import { observeLoss, restoreView } from '../../features/restoreView';
import * as T from 'three/webgpu';
import { color, fwidth, mix, positionLocal, smoothstep, uniform } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { grove, treeMaps } from '../../../src/experimental/trees/grove';
import type { GameProject } from 'fresnel-engine/experimental';
import type { Commit } from '../shell/assets';
import { savedTree, treeGlb } from './asset';
import { writeZip } from '../../../src/experimental/zipWriter';
import { choose } from '../project/sheet';
import {
  controls,
  kinds,
  target,
  labels,
  step,
  value,
  label as sliderLabel,
  vary,
  type Control,
} from './controls';
import './editor.css';

const title = (s: string) =>
  s === 'years' ? 'Age in years' : s.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase());

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
let shared: Promise<T.WebGPURenderer> | undefined;
/** Three keeps every renderer that ever lit a glossy surface, through a table that they all read. So every visit
 * to the designer uses the same one. */
function studio() {
  return (shared ??= (async () => {
    const renderer = new T.WebGPURenderer({
      antialias: true,
      forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
    });
    await renderer.init();
    observeLoss(renderer, () => {
      shared = undefined;
    });
    return renderer;
  })().catch((e) => {
    shared = undefined;
    throw e;
  }));
}
/** Grow a new tree or reshape the one with this ID. Resolves to the model that was saved, if one was. */
export async function editTree(p?: GameProject, id?: string, commit?: Commit) {
  const source = p && id ? await p.asset(id) : undefined;
  const stored = source && savedTree(source);
  const original = source ? stored?.recipe : DesignedTree.recipe();
  if (!original) throw Error('No editable tree recipe in this model.');
  let recipe = original;
  const before = JSON.stringify(original);
  const panel = document.createElement('dialog');
  panel.className = 'treeShop';
  panel.setAttribute('aria-label', 'Tree designer');
  panel.innerHTML = `<header><strong><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 2 7 14h4L4 24h24l-7-10h4Z M16 30V12m-5 5 5 5 5-5"/></svg>Trees</strong>
 <button data-undo>Undo</button><button data-redo>Redo</button><button data-exit>Close</button></header>
 <div class="treePane"><div class="detail"><button>Near</button><button>Middle</button><button>Far</button></div></div>
 <div class="settings">
 ${stored && !stored.current ? '<small role="note">This preview uses new growth. Saving shape or detail changes replaces the old tree. Renaming alone keeps it.</small>' : ''}
 <label>Tree name<input data-name maxlength="60" /></label>
 <label>Preset<select aria-label="Preset" data-preset></select></label>
 <div class="twigRow"><label>Seed<input type="number" min="0" max="4294967295" step="1" data-seed></label><button data-dice aria-label="Roll seed">⚄ Roll</button></div>
 <small>The same seed always grows the same tree. Roll for another one of its kind.</small>
 <div class="twigRow"><button data-vary>⚄ Vary shape</button><button data-five>Make five sisters</button></div>
 <small>Five seeds, same shape settings. ${p ? 'Adds five new models to Files.' : 'Downloads a ZIP with five GLBs.'}</small>
 <h3>Shape</h3>
 <div data-sliders></div>
 <h3>Detail</h3><label>Detail tier<select data-tier aria-label="Detail tier"><option value="phone">Phone</option><option value="high">High</option></select></label>
 <small>Phone keeps trees light enough for games on phones. High has more leaves, for strong computers. Set the most triangles a tree may use in each view. The saved model uses the selected tier.</small><div data-budgets></div>
 <h3>Preview only</h3><label>Season<select aria-label="Season" data-season><option>Spring</option><option selected>Summer</option><option>Autumn</option><option>Winter</option></select></label>
 <label>Sun angle<input type="range" min="0" max="360" value="40" data-sun></label>
 <label>Wind<input type="range" min="0" max="3" step=".1" value="1" data-wind></label>
 <small>${p ? 'Save' : 'Get GLB'} uses the near mesh and summer colours.${p ? '' : ' GLB is a 3D model file for other programs, and for Studio.'} Drag the preview to turn. Pinch to zoom.</small>
 </div>
 <footer><div data-stat role="status"></div><button data-save></button></footer>`;
  const get = <E extends HTMLElement = HTMLButtonElement>(key: string) =>
    panel.querySelector<E>('[data-' + key + ']')!;
  const pane = panel.querySelector<HTMLElement>('.treePane')!,
    name = get<HTMLInputElement>('name'),
    preset = get<HTMLSelectElement>('preset'),
    seed = get<HTMLInputElement>('seed'),
    stat = get<HTMLElement>('stat'),
    save = get('save');
  const season = get<HTMLSelectElement>('season'),
    sun = get<HTMLInputElement>('sun'),
    wind = get<HTMLInputElement>('wind');
  name.value = id && p ? p.manifest.assets[id].name : title(recipe.preset);
  const named = name.value;
  for (const [group, list] of kinds()) {
    const part = document.createElement('optgroup');
    part.label = group;
    part.append(...list.map((key) => new Option(title(key), key)));
    preset.append(part);
  }
  save.textContent = p ? 'Save tree' : 'Get GLB';
  let renderer = await studio();
  renderer.domElement.setAttribute('aria-label', 'Drag to orbit the tree');
  pane.prepend(renderer.domElement);
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(39, 1, 0.02, 400),
    orbit = new OrbitControls(camera, renderer.domElement);
  scene.background = new T.Color(0xc9e0e4);
  scene.fog = new T.FogExp2(0xc9e0e4, 0.026);
  const key = new T.DirectionalLight(0xffebc8, 3.5);
  // The shade under the tree is part of the ground. A second layer a little above it would flicker as the view turns.
  const shade = uniform(new T.Vector2(1, 1)),
    ground = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshLambertNodeMaterial()),
    away = positionLocal.xy.div(shade).length(),
    shaded = smoothstep(fwidth(away), 0, away.sub(1)).mul(0.24);
  ground.material.colorNode = mix(color(0x99b294), color(0x245246), shaded);
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground, key, new T.HemisphereLight(0xffffff, 0xeecb9d, 2.6));
  camera.position.set(2, 1, 6);
  orbit.enablePan = false;
  orbit.maxPolarAngle = 1.56;
  const tier = get<HTMLSelectElement>('tier');
  let maps = treeMaps(),
    quality: 'phone' | 'high' = 'phone';
  tier.onchange = () => {
    quality = tier.value === 'high' ? 'high' : 'phone';
    display?.dispose();
    display = undefined;
    maps.dispose();
    maps = treeMaps(quality === 'high');
    sync();
  };
  let tree: DesignedTree | undefined, display: ReturnType<typeof grove> | undefined;
  let level = 0,
    revision = 0,
    shown = 0,
    growing: Promise<void> | undefined,
    ended = false,
    saving = false;
  function metrics() {
    if (!tree) return;
    stat.textContent = tree.triangles[level].toLocaleString() + ' triangles in this tree';
    const small = document.createElement('small');
    small.textContent =
      quality === 'phone' ? 'A whole phone picture should stay under 310,000.' : 'For strong computers.';
    stat.append(small);
  }
  const buttons = Array.from(panel.querySelectorAll('button')).filter(
    (b) => b.parentElement!.className === 'detail',
  );
  function detail(i: number) {
    level = i;
    buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    metrics();
  }
  buttons.forEach((b, i) => (b.onclick = () => detail(i)));
  detail(0);
  function fit() {
    const w = pane.clientWidth,
      h = pane.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (!tree) return camera.updateProjectionMatrix();
    const bounds = tree.lod[0].boundingBox!.clone();
    bounds.min.y = 0; // The foot of the trunk is in the ground.
    const size = bounds.getSize(new T.Vector3()),
      width = Math.hypot(size.x, size.z);
    const extent = Math.max(size.y, width / camera.aspect),
      direction = camera.position.clone().sub(orbit.target).normalize();
    orbit.target.copy(bounds.getCenter(new T.Vector3()));
    orbit.target.y -= (h < 360 ? 0.16 : 0.1) * extent;
    camera.position.copy(orbit.target).addScaledVector(direction, extent * (h < 360 ? 2.38 : 2.05));
    orbit.minDistance = extent * 0.42;
    orbit.maxDistance = extent * 4;
    (scene.fog as T.FogExp2).density = 0.045 / extent;
    shade.value.set(width * 0.31, width * 0.24);
    camera.near = extent * 0.01;
    camera.updateProjectionMatrix();
    orbit.update();
  }
  const observer = new ResizeObserver(fit);
  const past: TreeRecipe[] = [],
    future: TreeRecipe[] = [];
  const sliders = new Map<Control, HTMLInputElement>();
  /** The tree before the slider that is being moved. */
  let start: TreeRecipe | undefined;
  function history() {
    get('undo').disabled = !past.length;
    get('redo').disabled = !future.length;
  }
  function remember(old: TreeRecipe) {
    if (JSON.stringify(old) === JSON.stringify(recipe)) return;
    past.push(old);
    if (past.length > 100) past.shift();
    future.length = 0;
    history();
  }
  /** Grow the newest recipe. While a slider moves every tree that is finished is shown, then the next one begins. */
  function grow() {
    revision++;
    panel.setAttribute('aria-busy', 'true');
    return (growing ??= growAll());
  }
  async function growAll() {
    try {
      while (!ended && shown !== revision) {
        const version = revision,
          tierNow = quality,
          set = maps;
        await frame();
        let slice = performance.now();
        const rest = async () => {
          if (performance.now() - slice > 6) {
            await frame();
            slice = performance.now();
          }
        };
        const next = await inSteps(DesignedTree.steps(recipe, tierNow), rest);
        if (!ended && maps === set) await inSteps(set.steps(next.shape), rest);
        if (ended || maps !== set) {
          next.dispose();
          continue;
        }
        display?.dispose();
        tree?.dispose();
        tree = next;
        display = grove([{ tree, plants: [{ x: 0, y: 0, z: 0, yaw: 0, scale: 1 }] }], maps, false);
        scene.add(display.group);
        fit();
        metrics();
        shown = version;
      }
    } finally {
      growing = undefined;
      panel.removeAttribute('aria-busy');
    }
  }
  function sync() {
    preset.value = recipe.preset;
    seed.value = String(recipe.seed);
    for (const [k, input] of sliders) {
      input.value = String(recipe[k]);
      const out = input.parentElement!.querySelector('output')!;
      out.value = value(k, recipe[k]);
      input.parentElement!.hidden = !sliderLabel(k, recipe.preset) || (target(k) && !k.startsWith(quality));
    }
    history();
    void grow().catch((e) => (stat.textContent = String(e)));
  }
  function change(next: TreeRecipe) {
    settle();
    const old = recipe;
    recipe = next;
    remember(old);
    sync();
  }
  /** The slider has been let go. A slider that is back where it was leaves no step. */
  function settle() {
    if (start) remember(start);
    start = undefined;
  }
  // The browser takes over a finger that scrolls the list. What it did to a slider on the way does not count.
  let scrolled = false;
  for (const k of controls) {
    const label = document.createElement('label'),
      input = document.createElement('input');
    input.type = 'range';
    const text = sliderLabel(k, recipe.preset) ?? labels[k];
    input.setAttribute('aria-label', text);
    const [min, max] = DesignedTree.limits[k];
    input.min = String(min);
    input.max = String(max);
    input.step = String(step(k));
    input.onpointerdown = input.onkeydown = () => {
      scrolled = false;
      start ??= recipe;
    };
    input.onpointercancel = () => {
      if (!start) return;
      recipe = start;
      start = undefined;
      scrolled = true;
      setTimeout(() => (scrolled = false), 300);
      sync();
    };
    input.oninput = () => {
      if (scrolled) {
        input.value = String(recipe[k]);
        return;
      }
      start ??= recipe;
      recipe = { ...recipe, [k]: input.valueAsNumber };
      sync();
    };
    input.onpointerup = input.onblur = input.onchange = settle;
    label.append(text, document.createElement('output'), input);
    get(target(k) ? 'budgets' : 'sliders').append(label);
    sliders.set(k, input);
  }
  get('undo').onclick = () => {
    settle();
    if (past.length) {
      future.push(recipe);
      recipe = past.pop()!;
      sync();
    }
  };
  get('redo').onclick = () => {
    settle();
    if (future.length) {
      past.push(recipe);
      recipe = future.pop()!;
      sync();
    }
  };
  get('vary').onclick = () => change(vary(recipe));
  get('dice').onclick = () => change({ ...recipe, seed: crypto.getRandomValues(new Uint32Array(1))[0] });
  preset.onchange = () => {
    if (name.value === title(recipe.preset)) name.value = title(preset.value);
    change(DesignedTree.recipe({ preset: preset.value as TreeRecipe['preset'] }));
  };
  seed.onchange = () => {
    if (!seed.value || !seed.checkValidity()) {
      seed.value = String(recipe.seed);
      return;
    }
    change({ ...recipe, seed: seed.valueAsNumber });
  };
  let time = performance.now();
  const render = (t: number) => {
    if (ended) return;
    const angle = (sun.valueAsNumber * Math.PI) / 180;
    key.position.set(Math.cos(angle) * 7, 6, Math.sin(angle) * 7);
    display?.update(camera, Math.min(0.06, (t - time) / 1000), wind.valueAsNumber, season.selectedIndex, level);
    time = t;
    renderer.render(scene, camera);
  };
  document.body.append(panel);
  panel.showModal();
  observer.observe(pane);
  sync();
  const recovery = restoreView('tree-editor', panel, async (old) => {
    if (ended) return;
    const next = await studio();
    if (ended) return;
    next.domElement.setAttribute('aria-label', 'Drag to orbit the tree');
    next.setPixelRatio(Math.min(1.5, devicePixelRatio));
    orbit.disconnect();
    old.domElement.replaceWith(next.domElement);
    orbit.connect(next.domElement);
    renderer = next;
    try {
      old.dispose();
    } catch {
      /* Already lost. */
    }
    fit();
    await next.setAnimationLoop(render);
    return next;
  });
  recovery.watch(renderer);
  await renderer.setAnimationLoop(render);
  let saved: string | undefined;
  try {
    await new Promise<void>((done) => {
      let leaving = false,
        asking = false;
      const close = () => {
        leaving = true;
        panel.close();
      };
      async function leave() {
        if (saving || asking) return;
        settle();
        if (JSON.stringify(recipe) === before && name.value === named) return close();
        asking = true;
        const answer = await choose(
          'Leave without saving?',
          '',
          [
            { label: save.textContent!, value: 'save' },
            { label: 'Leave', value: 'leave', danger: true },
          ],
          'Stay',
        );
        asking = false;
        if (answer === 'save') await publish(false);
        if (answer === 'leave') close();
      }
      panel.onclose = () => {
        if (leaving) return done();
        // Browsers close a dialog on the second Escape in a row without asking.
        panel.showModal();
        void leave();
      };
      panel.oncancel = (e) => {
        e.preventDefault();
        void leave();
      };
      get('exit').onclick = () => void leave();
      get('five').onclick = () => void publish(true);
      save.onclick = () => void publish(false);
      async function publish(sisters: boolean) {
        if (saving) return;
        const label = name.value.trim();
        if (!label) {
          name.focus();
          return;
        }
        saving = true;
        const settings = panel.querySelector<HTMLElement>('.settings')!;
        settings.inert = true;
        save.disabled = true;
        get('undo').disabled = get('redo').disabled = true;
        try {
          // A tap while the tree still grows waits for it.
          if (growing) stat.textContent = 'Growing…';
          await growing;
          if (!tree || shown !== revision) await grow();
          if (!tree || ended) return;
          if (sisters) {
            const parts: [string, () => Promise<ArrayBuffer>][] = [];
            const first = crypto.getRandomValues(new Uint32Array(1))[0];
            for (let i = 0; i < 5; i++) {
              stat.textContent = 'Growing ' + (i + 1) + ' of 5…';
              await frame();
              const sister = DesignedTree.build(
                { ...recipe, seed: (first + Math.imul(0x9e3779b9, i)) >>> 0 },
                quality,
              );
              try {
                const bytes = await treeGlb(sister, maps);
                parts.push(['tree-' + (i + 1) + '.glb', async () => bytes]);
              } finally {
                sister.dispose();
              }
            }
            if (commit) {
              await commit('Make five sisters', async (d) => {
                for (const [i, [, load]] of parts.entries()) {
                  const key = await d.addAsset('model', label.slice(0, 55) + ' ' + (i + 1), await load(), 'glb');
                  saved ??= key;
                }
              });
              close();
            } else {
              download(await writeZip(parts, false), label + '.zip');
              metrics();
            }
            return;
          }
          const keep =
            source && stored && !stored.current && JSON.stringify(recipe) === before && quality === 'phone';
          const bytes = keep ? source : await treeGlb(tree, maps);
          if (commit) {
            await commit(keep ? 'Rename tree' : id ? 'Reshape tree' : 'Grow tree', async (d) => {
              if (id) {
                await d.replaceAsset(id, bytes, 'glb', { name: label, kind: 'model' });
                saved = id;
              } else saved = await d.addAsset('model', label, bytes, 'glb');
            });
            close();
          } else {
            download(new Blob([bytes], { type: 'model/gltf-binary' }), label + '.glb');
          }
        } catch (e) {
          stat.textContent = String(e);
        } finally {
          saving = false;
          settings.inert = false;
          save.disabled = false;
          history();
        }
      }
    });
    return saved;
  } finally {
    ended = true;
    recovery.close();
    observer.disconnect();
    await renderer.setAnimationLoop(null);
    orbit.dispose();
    display?.dispose();
    tree?.dispose();
    maps.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
    // Nothing of its size stays while it waits for the next visit.
    renderer.setSize(1, 1, false);
    panel.remove();
  }
}
