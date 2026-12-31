import { measuring, meter } from '../compare/measure';
import {historyFields} from './time';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import {
  cottageLimits,
  cottageRecipe,
  sample,
  type CottageRecipe,
} from '../../../src/experimental/buildings/layout';
import { villageSteps, type CottageSite } from '../../../src/experimental/buildings/village';
import { observeLoss, restoreView } from '../restoreView';
import { measured, metricLimits } from '../../../src/experimental/buildings/metric';
import { handles } from './handles';
import { air } from './air';
import { kindOf, phone, places, query as params, setNav, ui as get, viewShift } from './page';
import { lot } from './lane';
import { hill, meadow } from './meadow';

const busy = get('busy'),
  panel = get('panel'),
  tags = get('tags'),
  stats = get('stats');
const seed = get<HTMLInputElement>('seed'),
  stack = get<HTMLInputElement>('stack'),
  pattern = get<HTMLSelectElement>('pattern');
let recipe = cottageRecipe(),
  night = params.has('evening');
if (/^\d+$/.test(params.get('seed') ?? '')) recipe.seed = Math.min(4294967295, Number(params.get('seed')));
type Mode = 'house' | 'compare' | 'village';
const bounds = { ...cottageLimits, ...metricLimits('cottage') };
let mode: Mode = kindOf() === 'village' ? 'village' : params.has('compare') ? 'compare' : 'house';
if (mode !== 'village') recipe = measured(recipe);
document.title = places[kindOf()] + ' · Buildings from rules · Fresnel Engine';
get('place').textContent = places[kindOf()];
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(43, innerWidth / innerHeight, 0.08, 3200);
const rendererFor = async () => {
  const r = new T.WebGPURenderer({ antialias: true, forceWebGL: params.get('backend') === 'webgl' });
  r.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.3 : 1.8));
  r.setSize(innerWidth, innerHeight);
  await r.init();
  r.info.autoReset = false;
  observeLoss(r, () => {});
  return r;
};
let renderer = await rendererFor();
document.body.prepend(renderer.domElement);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.minDistance = 0.45;
orbit.maxDistance = 340;
orbit.maxPolarAngle = 1.565;
orbit.enableDamping = true;
orbit.dampingFactor = 0.09;
const sky = air(phone);
scene.add(sky.dome);
scene.fog = sky.fog;
type Houses = ReturnType<typeof villageSteps> extends Generator<string, infer V, void> ? V : never;
let village: Houses | undefined,
  land: ReturnType<typeof meadow> | undefined,
  sites: CottageSite[] = [];
let frame = 0,
  built = 0,
  request = 0,
  building = false;
function layout() {
  const base = buildCottage(comparisonLab ? comparisonLab.forView(recipe) : recipe);
  if (mode === 'house') return [{ house: base, x: 0, y: 0, z: 0 }];
  if (mode === 'compare')
    return ([0, 1, 2, 3] as const).map((force, i) => ({
      house: base,
      x: (i - 1.5) * (recipe.width + 2.5),
      y: 0,
      z: 0,
      force,
    }));
  return Array.from({ length: 40 }, (_, i) => {
    const { x, z, turn } = lot(i);
    const seed = (recipe.seed + i * 701) >>> 0;
    const house = buildCottage(
      i === 0
        ? recipe
        : {
            ...recipe,
            seed,
            wear: Math.min(1, recipe.wear * 0.45 + sample(seed, 13) * 0.86),
            width: 6 + sample(seed, 2) * 5,
            depth: 5 + sample(seed, 7) * 3.5,
            rise: 1.9 + sample(seed, 8) * 2.1,
            floors: sample(seed, 9) < 0.23 ? 2 : 1,
            bays: 3 + Math.floor(sample(seed, 10) * 3),
          },
    );
    return { house, x, y: hill(x, z), z, turn };
  });
}
function look(distance: number, yaw = -0.48, pitch = 0.31, zoom = 1) {
  const h = recipe.floorHeight * recipe.floors + recipe.rise;
  orbit.target.set(0, mode === 'village' ? 1 : h * 0.35, 0);
  camera.position
    .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
    .multiplyScalar(distance)
    .add(orbit.target);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
  orbit.update();
}
function fit() {
  const aspect = innerWidth / innerHeight;
  const height = recipe.floorHeight * recipe.floors + recipe.rise + 1;
  if (mode === 'compare') look(Math.max(29, (5.7 * (recipe.width + 2.5)) / aspect), 0, 0.105);
  else if (mode === 'village') {
    orbit.target.set(-6, aspect > 1 ? 1 : 6, -77);
    camera.position.set(aspect > 1 ? 24 : 43, aspect > 1 ? 11 : 21, -78);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    orbit.update();
  } else {
    const size = Math.max(2.88 * height, (1.53 * (recipe.width + 0.46 * recipe.depth + 1)) / aspect);
    const distance = Math.min(17.9, Math.max(15, size));
    look(distance, -0.52, 0.305, distance / size);
  }
}
function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  fit();
  shift();
}
window.addEventListener('resize', resize);
const shift = () => viewShift(camera);
const updateButtons = () => {
  const see = (to: Mode) => () => {
    mode = to;
    rebuild(true);
  };
  if (mode === 'village')
    setNav([
      { id: 'village', label: 'New village', run: next },
      { id: 'home', label: '↺', title: 'Reset the view', run: fit },
    ]);
  else
    setNav([
      { id: 'house', label: 'One', run: see('house'), on: mode === 'house' },
      { id: 'compare', label: 'Four distances', run: see('compare'), on: mode === 'compare' },
      { id: 'home', label: '↺', title: 'Reset the view', run: fit },
    ]);
  get('day').textContent = night ? 'Day' : 'Evening';
  document.body.classList.toggle('night', night);
};
let resetCamera = true;
async function grow() {
  if (building) return;
  building = true;
  busy.hidden = false;
  try {
    while (built !== request) {
      const wanted = request;
      busy.textContent = mode === 'village' ? 'Building forty houses…' : 'Building…';
      await new Promise((r) => setTimeout(r, 0));
      const next = layout(),
        dusk = night;
      let slice = performance.now();
      const homes = await inSteps(villageSteps(next, dusk), () => {
        if (performance.now() - slice > 12)
          return new Promise<void>((done) =>
            setTimeout(() => {
              slice = performance.now();
              done();
            }, 0),
          );
      });
      if (wanted !== request) {
        homes.dispose();
        continue;
      }
      const ground = meadow(next, dusk);
      const old = [village, land];
      sites = next;
      village = homes;
      land = ground;
      sky.set(dusk ? 19 : 13, mode === 'village' ? 0.0034 : 0.0012);
      scene.add(village.group, land.group);
      if (resetCamera) fit();
      resetCamera = false;
      tags.hidden = mode !== 'compare';
      tags.replaceChildren(
        ...['Close', 'Middle', 'Far', 'Horizon'].map((name, i) => {
          const el = document.createElement('span');
          el.textContent = name + ' · ' + sites[0].house.levels[i].triangles;
          return el;
        }),
      );
      for (const part of old) part?.group.removeFromParent();
      await village.warm(renderer, scene, camera);
      // Disposed only now, so that the new one shares its shaders and nothing compiles again.
      for (const part of old) part?.dispose();
      built = wanted;
    }
    busy.hidden = true;
  } catch (e) {
    busy.textContent = 'Could not build the cottage. Reset to try again.';
    throw e;
  } finally {
    building = false;
  }
}
let timer = 0;
function rebuild(reset = false) {
  resetCamera ||= reset;
  updateButtons();
  clearTimeout(timer);
  timer = window.setTimeout(() => {
    request++;
    void grow();
  }, 100);
}
const comparisonLab = mode !== 'village' ? (await import('./ageLab')).ageLab(
  (renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend?'WebGPU':'WebGL 2',
  ()=>{timeFields();rebuild()}
) : undefined;
const timeFields=historyFields(get('fields'),()=>comparisonLab?comparisonLab.current(recipe.history):recipe.history,h=>{comparisonLab?.enable();recipe={...recipe,history:h};rebuild()});
const sliders = new Map<keyof typeof cottageLimits, HTMLInputElement>();
for (const [k, name] of Object.entries({
  width: 'Width',
  depth: 'Depth',
  floors: 'Floors',
  floorHeight: 'Floor height',
  rise: 'Roof rise',
  overhang: 'Overhang',
  bays: 'Windows across',
  wear: 'Weathering',
})) {
  const key = k as keyof typeof cottageLimits;
  const [min, max, step] = bounds[key];
  const label = document.createElement('label'),
    out = document.createElement('output'),
    input = document.createElement('input');
  label.textContent = name;
  label.append(out, input);
  get('fields').append(label);
  Object.assign(input, { type: 'range', min, max, step });
  input.setAttribute('aria-label', name);
  input.oninput = () => {
    recipe = cottageRecipe(measured({ ...recipe, [key]: input.valueAsNumber }, held, key));
    sync();
    out.textContent = input.value + (step < 1 && key !== 'wear' ? ' m' : '');
    rebuild();
  };
  input.onchange = refit;
  sliders.set(key, input);
}
function sync() {
  timeFields();
  seed.value = String(recipe.seed);
  pattern.value = recipe.pattern;
  stack.checked = recipe.chimney;
  for (const [k, input] of sliders) {
    input.value = String(recipe[k]);
    input.previousElementSibling!.textContent =
      String(recipe[k]) + (cottageLimits[k][2] < 1 && k !== 'wear' ? ' m' : '');
  }
}
seed.onchange = () => {
  if (seed.value && seed.validity.valid) {
    recipe.seed = seed.valueAsNumber;
    rebuild();
  } else sync();
};
stack.onchange = () => {
  recipe.chimney = stack.checked;
  rebuild();
};
pattern.onchange = () => {
  recipe.pattern = pattern.value as CottageRecipe['pattern'];
  rebuild();
};
const held = new Set<keyof CottageRecipe>();
const dice = document.createElement('button');
dice.textContent = 'Roll what is not locked';
dice.className = 'dice';
panel.insertBefore(dice, get('fields'));
for (const [key, input] of [...sliders.entries(), ['seed', seed], ['pattern', pattern], ['chimney', stack]] as [
  keyof CottageRecipe,
  HTMLElement,
][]) {
  const button = document.createElement('button');
  const row = document.createElement('div');
  row.className = 'row rule';
  const label = input.parentElement!;
  label.before(row);
  row.append(label, button);
  button.textContent = 'Lock';
  button.setAttribute('aria-label', 'Lock ' + key);
  button.onclick = () => {
    if (held.has(key)) held.delete(key);
    else held.add(key);
    button.setAttribute('aria-pressed', String(held.has(key)));
    button.textContent = held.has(key) ? 'Locked' : 'Lock';
  };
}
dice.onclick = () => {
  const roll = Math.floor(Math.random() * 4294967296);
  for (const [i, k] of Object.keys(cottageLimits).entries()) {
    const key = k as keyof typeof cottageLimits;
    if (held.has(key)) continue;
    const [a, b, step] = bounds[key];
    Object.assign(recipe, {
      [key]: Number((a + step * Math.floor(sample(roll, i) * (Math.round((b - a) / step) + 1))).toFixed(2)),
    });
  }
  if (!held.has('chimney')) recipe.chimney = sample(roll, 141) > 0.4;
  if (!held.has('pattern'))
    recipe.pattern = (['plain', 'braces', 'cross'] as const)[Math.floor(sample(roll, 142) * 3)];
  recipe = measured(recipe, held, 'bays');
  sync();
  rebuild(true);
};
function next() {
  if (held.has('seed')) return;
  recipe.seed = (recipe.seed + (mode === 'village' ? 1009 : 1)) >>> 0;
  sync();
  rebuild();
}
get('roll').onclick = next;
get('reset').onclick = () => {
  recipe = mode === 'village' ? cottageRecipe() : measured(cottageRecipe());
  held.clear();
  for (const button of panel.querySelectorAll<HTMLButtonElement>('.rule button[aria-pressed]')) {
    button.textContent = 'Lock';
    button.setAttribute('aria-pressed', 'false');
  }
  sync();
  rebuild(true);
};
get('day').onclick = () => {
  night = !night;
  rebuild();
};
function edit(open: boolean) {
  panel.hidden = !open;
  get('edit').setAttribute('aria-expanded', String(open));
  shift();
}
get('edit').onclick = () => edit(panel.hidden);
get('close').onclick = () => edit(false);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') edit(false);
});
const mark = new T.Vector3();
let lastDraws = -1,
  lastTriangles = -1;
function refit() {
  const dir = camera.position.clone().sub(orbit.target).normalize();
  fit();
  if (mode !== 'house') return;
  camera.position.copy(dir.multiplyScalar(camera.position.distanceTo(orbit.target)).add(orbit.target));
  orbit.update();
}
const shape = handles(
  camera,
  () => recipe,
  null,
  (key, delta, base) => {
    const [a, b, step] = bounds[key];
    const value = Math.max(a, Math.min(b, base[key] + step * Math.round(delta / step)));
    if (value === recipe[key]) return;
    recipe = cottageRecipe(measured({ ...base, [key]: Number(value.toFixed(2)) }, held, key));
    sync();
    rebuild();
  },
  refit,
);
function draw(stamp = 0) {
  if (!village) return;
  orbit.update();
  sky.update(camera, (measuring ? stamp : performance.now()) / 1000);
  shape(mode === 'house' && panel.hidden);
  village.update(camera);
  renderer.info.reset();
  renderer.render(scene, camera);
  frame++;
  const info = renderer.info.render;
  if (info.drawCalls !== lastDraws || info.triangles !== lastTriangles) {
    lastDraws = info.drawCalls;
    lastTriangles = info.triangles;
    stats.textContent =
      ((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2') +
      ' · ' +
      info.drawCalls +
      ' draws · ' +
      info.triangles.toLocaleString() +
      ' triangles';
  }
  if (!tags.hidden)
    sites.forEach((s, i) => {
      const here = mark.set(s.x, s.y, s.z + s.house.recipe.depth / 2).project(camera);
      const tag = tags.children[i] as HTMLElement;
      tag.style.left = (1 + here.x) * 50 + '%';
      tag.style.top = (1 - here.y) * 50 + '%';
    });
}
const recovery = restoreView('cottages', document.body, async (old) => {
  const next = await rendererFor();
  orbit.disconnect();
  old.domElement.replaceWith(next.domElement);
  orbit.connect(next.domElement);
  renderer = next;
  lastDraws = -1;
  try {
    old.dispose();
  } catch {
    /* Context lost. */
  }
  await village?.warm(next, scene, camera);
  await next.setAnimationLoop(draw);
  return next;
});
sync();
updateButtons();
request++;
await grow();
draw();
recovery.watch(renderer);
if (measuring) meter({ renderer })!(draw);
else await renderer.setAnimationLoop(draw);
get('cover').classList.add('gone');
Object.assign(window, {
  __fresnel: {
    stats: () => ({
      frames: frame,
      draws: renderer.info.render.drawCalls,
      triangles: renderer.info.render.triangles,
    }),
  },
  __cottages: {
    get renderer() {
      return renderer;
    },
    get ready() {
      return !building && busy.hidden;
    },
    get sites() {
      return sites;
    },
    get built() {
      return built;
    },
    look,
    draw,
    orbit,
    camera,
    set(input: Partial<CottageRecipe>, evening = false, display: Mode = 'house') {
      recipe = cottageRecipe(input);
      night = evening;
      mode = display;
      sync();
      updateButtons();
      request++;
      resetCamera = true;
      return grow();
    },
  },
});
