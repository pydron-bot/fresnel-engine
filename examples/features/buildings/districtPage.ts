import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import { villageSteps, type CottageSite } from '../../../src/experimental/buildings/village';
import { design, ranges, footprints, rollDesign, type Design } from '../../../src/experimental/buildings/parcel';

import { limits } from '../../../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { districtSteps, type Lot } from '../../../src/experimental/buildings/district';
import { observeLoss, restoreView } from '../restoreView';
import { garageRide } from './garageRide';
import { handles } from './handles';
import { avenue, sky, waterfront } from './avenue';

const el = <E extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as E;
const query = new URLSearchParams(location.search),
  style = query.get('style')!,
  factory = style === 'factory',
  city = style === 'city',
  residential = style === 'brick' || style === 'apartments',
  mixed = city || style === 'mixed';
const phone = query.has('tier') ? query.get('tier') === 'phone' : matchMedia('(pointer:coarse)').matches;
const skyline = style === 'skyline',
  tower = skyline || style === 'tower' || style === 'stone';
let pavement = query.has('sidewalk');
const family = el<HTMLSelectElement>('family');
family.value = style;
family.onchange = () => {
  query.set('style', family.value);
  location.search = query.toString();
};
const title = family.selectedOptions[0]?.textContent ?? 'Street';
document.querySelector('h1')!.textContent = title;
document.title = title + ' · Fresnel';
document.querySelector('header small')!.textContent = 'FRESNEL   /   STREET';
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(45, innerWidth / innerHeight, 0.07, 2000);
const make = async () => {
  const r = new T.WebGPURenderer({ antialias: true, forceWebGL: query.get('backend') === 'webgl' });
  r.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.3 : 1.8));
  r.setSize(innerWidth, innerHeight);
  await r.init();
  observeLoss(r, () => {});
  return r;
};
let renderer = await make();
document.body.prepend(renderer.domElement);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.maxPolarAngle = tower ? 2.98 : 1.555;
orbit.minDistance = 1;
orbit.maxDistance = 900;
let district: Awaited<ReturnType<typeof create>> | undefined;
let recipe = design({
  kind:
    style === 'garage'
      ? 'garage'
      : style === 'stone'
        ? 'stone'
        : factory
          ? 'factory'
          : residential
            ? style
            : tower
              ? 'tower'
              : style === 'shop'
                ? 'shop'
                : 'keys',
  footprint: style === 'shop' ? 'corner' : 'straight',
});
let hour = query.has('evening') || skyline ? 19 : 13,
  version = 0,
  shown = 0,
  building = false,
  comparison = false;
const locks = new Set<keyof Design>();
function layout() {
  const lots: Lot[] = [],
    cottages: CottageSite[] = [];
  const front = factory ? 27 : 8;
  if (skyline) {
    for (let i = 0; i < 60; i++) {
      const r = rollDesign(recipe, locks, recipe.seed + 789 * i);
      const side = Math.abs((i % 12) - 5.5) / 5.5;
      r.floors = Math.max(20, Math.round(r.floors * (1 - 0.36 * side)));
      lots.push({
        building: buildStreetHouse(r),
        x: ((i % 12) - 5.5) * 56 + (Math.floor(i / 12) % 2) * 14,
        z: -35 - Math.floor(i / 12) * 57,
      });
    }
  } else if (mixed) {
    for (let i = 0; i < 40; i++) {
      const side = i < 20 ? 1 : -1,
        k = i % 20,
        turn = side === 1 ? 0 : Math.PI;
      const seed = (recipe.seed + i * 73) >>> 0;
      if (city) {
        const kind = (['brick', 'shop', 'keys', 'apartments', 'cottage'] as const)[k % 5];
        const x = (k - 10) * 23;
        if (kind === 'cottage') cottages.push({ house: buildCottage({ seed }), x, z: -12 * side, y: 0, turn });
        else {
          const r = rollDesign(design({ kind }), new Set(), seed);
          r.width = Math.min(21, r.width);
          lots.push({ building: buildStreetHouse(r), x, z: -side * (front + r.depth / 2), turn });
        }
        continue;
      }
      let x = (k - 10) * 15;
      if (k % 4 === 3) {
        cottages.push({ house: buildCottage({ seed }), x, z: -side * 12, turn, y: 0 });
        continue;
      }
      const kind = k % 4 === 2 ? 'keys' : 'shop',
        shop = kind === 'shop';
      const r = rollDesign({ ...recipe, kind }, locks, seed);
      if (shop) {
        r.width = 12;
        x += k % 4 === 0 ? 1.5 : -1.5;
        r.footprint = 'straight';
      }
      lots.push({ building: buildStreetHouse(r), x, z: -side * (front + r.depth / 2), turn });
    }
  } else {
    const building = buildStreetHouse(recipe);
    if (comparison)
      for (const force of [0, 1, 2, 3] as const)
        lots.push({
          building,
          x: (force - 1.5) * (recipe.width + (factory ? 42 : 2)),
          z: -front - recipe.depth / 2,
          force,
        });
    else lots.push({ building, x: 0, z: -front - recipe.depth / 2 });
  }
  return { lots, cottages, front };
}
async function create() {
  const { lots, cottages, front } = layout();
  const rest = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const dark = hour >= 18 || hour < 7;
  const blocks = await inSteps(districtSteps(lots, hour), rest);
  const homes = cottages.length ? await inSteps(villageSteps(cottages, dark), rest) : null;
  const road = tower
    ? waterfront(dark, skyline)
    : avenue(
        factory && comparison ? 400 : city ? 504 : mixed ? 336 : 96,
        front,
        dark,
        mixed ? 21 : Math.max(18, recipe.depth + 4),
      );
  const group = new T.Group();
  group.add(blocks.mesh, road);
  if (homes) group.add(homes.group);
  return {
    lots,
    cottages,
    group,
    update() {
      blocks.update(camera);
      homes?.update(camera);
    },
    dispose() {
      group.removeFromParent();
      blocks.dispose();
      homes?.dispose();
      road.geometry.dispose();
      road.material.dispose();
    },
  };
}
function fit() {
  ride?.stop();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  const aspect = camera.aspect,
    z = -(factory ? 27 : 8) - recipe.depth * 0.5;
  if (skyline) {
    orbit.target.set(0, 65, -97);
    camera.position.set(46, 41, Math.max(378, 880 / aspect));
  } else if (tower && pavement) {
    orbit.target.set(0, 0.54 * recipe.floors * recipe.storey, z);
    camera.position.set(-recipe.width * 0.87, 1.65, 9);
  } else if (tower) {
    const H = recipe.storey * recipe.floors;
    orbit.target.set(0, H * 0.31, z);
    camera.position.set(-0.82 * H, 0.38 * H, z + 1.93 * H);
  } else if (factory) {
    const range = comparison ? Math.max(105, ((recipe.width + 42) * 5.25) / aspect) : Math.max(72, 110 / aspect);
    orbit.target.set(0, 7, z);
    camera.position.set(comparison ? 0 : -range * 0.35, range * 0.45, z + range * 0.9);
  } else if (city) {
    orbit.target.set(21, 6, -8);
    camera.position.set(-36, 17, 4);
  } else if (mixed) {
    orbit.target.set(18, 2, 0);
    camera.position.set(-23, 8, 3);
  } else {
    const size = Math.max(1, 1 / aspect),
      distance = comparison
        ? ((recipe.width + 2) * 5.4) / aspect
        : residential
          ? Math.max(recipe.width * 1.47, recipe.storey * recipe.floors * 1.97) * size
          : Math.max(20, recipe.width * 2.2, recipe.floors * recipe.storey * 2.5) * size * 1.08;
    orbit.target.set(0, recipe.storey * recipe.floors * 0.37, z);
    camera.position.set(
      comparison ? 0 : distance * (style === 'shop' ? 0.45 : -0.42),
      distance * (residential ? 0.18 : 0.29) + 2,
      z + distance,
    );
  }
  orbit.update();
}
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  fit();
});
const busy = el('busy'),
  panel = el('panel');
let timer = 0;
async function rebuild() {
  if (building) return;
  building = true;
  try {
    while (shown !== version) {
      const id = version;
      busy.textContent = 'Building ' + title + '…';
      busy.hidden = false;
      const next = await create();
      if (id !== version) {
        next.dispose();
        continue;
      }
      district?.dispose();
      district = next;
      const night = hour >= 18 || hour < 7;
      if (scene.background instanceof T.Texture) scene.background.dispose();
      scene.background =
        tower || city || residential || factory ? sky(night) : new T.Color(night ? 0x51496b : 0xb7def1);
      scene.fog = new T.FogExp2(night ? 0x776080 : 0xcde4e9, tower ? 0.00078 : factory || city ? 0.00165 : 0.003);
      document.body.classList.toggle('night', night);
      scene.add(next.group);
      await renderer.compileAsync(scene, camera);
      shown = id;
    }
    busy.hidden = true;
  } finally {
    building = false;
  }
}
function schedule() {
  version++;
  clearTimeout(timer);
  timer = window.setTimeout(() => void rebuild(), 110);
}
const shape = handles(
  camera,
  () => ({ ...recipe, z: -8 - recipe.depth / 2 }),
  (key, delta, base) => {
    const [a, b, step] = limits(recipe.kind)[key];
    const value = Math.max(a, Math.min(b, base + step * Math.round(delta / (key === 'floors' ? 34 : 12))));
    if (value === recipe[key]) return;
    recipe = design({ ...recipe, [key]: value });
    sync();
    schedule();
  },
);
function draw() {
  if (!district) return;
  orbit.enabled = !ride?.active;
  if (ride?.active) ride.draw();
  else orbit.update();
  shape(!ride?.active && !factory && !skyline && !mixed && !comparison && panel.hidden);
  district.update();
  renderer.info.reset();
  renderer.render(scene, camera);
  const { drawCalls, triangles } = renderer.info.render;
  const msg =
    ((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2') +
    (phone ? ' · Phone · ' : ' · High · ') +
    drawCalls +
    ' draws · ' +
    triangles.toLocaleString() +
    ' triangles';
  if (el('stats').textContent !== msg) el('stats').textContent = msg;
}
function toggle(open: boolean) {
  panel.hidden = !open;
  el('edit').setAttribute('aria-expanded', String(open));
}
el('edit').onclick = () => toggle(panel.hidden);
el('close').onclick = () => toggle(false);
el('home').onclick = fit;
if (city || factory || style === 'garage' || (tower && !skyline)) {
  const far = document.createElement('button');
  far.id = 'far';
  far.textContent = '300 m';
  far.onclick = () => {
    ride?.stop();
    const targetZ = city ? 0 : -(factory ? 27 : 8) - recipe.depth / 2;
    orbit.target.set(0, tower ? recipe.floors * recipe.storey * 0.39 : 11, targetZ);
    camera.position.copy(orbit.target).add(new T.Vector3(-171, 30, Math.sqrt(300 ** 2 - 171 ** 2 - 30 ** 2)));
    orbit.update();
  };
  document.querySelector('nav')!.insertBefore(far, el('home'));
}
el('day').onclick = () => {
  hour = hour >= 18 || hour < 7 ? 13 : 19;
  sync();
  schedule();
};
el('village').textContent = 'Street';
el('village').onclick = () => {
  query.set('style', residential ? 'city' : 'mixed');
  location.search = query.toString();
};
el('house').textContent = factory ? 'Site' : mixed ? 'Key West' : 'House';
el('house').onclick = () => {
  if (mixed) {
    query.set('style', 'keys');
    location.search = query.toString();
  } else {
    comparison = false;
    fit();
    schedule();
  }
};
el('compare').hidden = mixed;
el('village').hidden = mixed;
el('compare').onclick = () => {
  comparison = true;
  fit();
  schedule();
};
if (tower) {
  el('house').textContent = 'Block';
  el('compare').textContent = 'Sidewalk';
  el('village').textContent = 'Skyline';
  const view = (name: string) => {
    if (skyline || name === 'skyline') {
      query.set('style', name === 'skyline' ? 'skyline' : 'tower');
      query.delete('sidewalk');
      if (name === 'sidewalk') query.set('sidewalk', '1');
      location.search = query.toString();
    } else {
      pavement = name === 'sidewalk';
      fit();
    }
  };
  el('house').onclick = () => view('block');
  el('compare').onclick = () => view('sidewalk');
  el('village').onclick = () => view('skyline');
}
const ride = style === 'garage' ? garageRide(scene, camera, () => recipe, fit) : undefined;
if (ride) el('house').textContent = 'Site';
el('reset').onclick = () => {
  recipe = design({ kind: recipe.kind, footprint: style === 'shop' ? 'corner' : 'straight' });
  locks.clear();
  sync();
  fit();
  schedule();
};
el('pattern').parentElement!.remove();
el('stack').parentElement!.remove();
const fields = el('fields'),
  seed = el<HTMLInputElement>('seed');
seed.parentElement!.remove();
const dice = document.createElement('button');
dice.textContent = 'Roll unlocked';
dice.className = 'dice';
dice.onclick = () => {
  recipe = rollDesign(recipe, locks, Math.floor(Math.random() * 4294967296));
  sync();
  fit();
  schedule();
};
panel.insertBefore(dice, fields);
function sync() {
  el('day').textContent = hour >= 18 || hour < 7 ? 'Noon' : 'Evening';
  fields.replaceChildren();
  if (tower) {
    const time = document.createElement('input'),
      label = document.createElement('label');
    label.textContent = 'Hour · ' + hour.toString().padStart(2, '0') + ':00';
    Object.assign(time, { type: 'range', min: 0, max: 23, value: hour });
    time.setAttribute('aria-label', 'Hour');
    time.onchange = () => {
      hour = time.valueAsNumber;
      sync();
      schedule();
    };
    label.append(time);
    fields.append(label);
  }
  const labels: Partial<Record<keyof Design, string>> = {
    seed: 'Seed',
    footprint: 'Footprint',
    width: 'Width',
    depth: 'Depth',
    floors: 'Floors',
    storey: 'Floor height',
    bays: 'Window bays',
    palette: 'Palette',
    wear: 'Wear',
    ...(recipe.kind === 'keys' ? { porch: 'Porch', pitch: 'Roof rise' } : { awning: 'Awning', sign: 'Shop sign' }),
  };
  if (factory)
    Object.assign(labels, {
      storey: 'Hall module',
      bays: 'Roof teeth',
      pitch: 'Tooth rise',
      docks: 'Docks',
      chimneys: 'Chimneys',
      tanks: 'Tanks',
      yard: 'Containers',
      hall: 'Move hall',
      shed: 'Move shed',
      office: 'Move office',
    });
  if (residential) Object.assign(labels, { machines: 'Roof machines' });
  if (tower)
    Object.assign(labels, {
      base: 'Lobby floors',
      glass: 'Glass share',
      setbacks: 'Setbacks',
      machines: 'Roof machines',
    });
  for (const key of Object.keys(labels) as (keyof Design)[]) {
    if (tower && ['wear', 'footprint', 'sign', 'awning', 'palette'].includes(key)) continue;
    if (style === 'garage' && ['wear', 'footprint', 'sign', 'awning', 'palette'].includes(key)) continue;
    if (factory && ['wear', 'footprint', 'sign', 'awning', 'palette', 'floors'].includes(key)) continue;
    if (residential && ['footprint', 'wear', 'sign', 'awning'].includes(key)) continue;
    if ((mixed || skyline) && key !== 'seed') continue;
    const row = document.createElement('div');
    row.className = 'row rule';
    const label = document.createElement('label'),
      value = document.createElement('output'),
      lock = document.createElement('button');
    label.textContent = labels[key]!;
    const input = key === 'footprint' ? document.createElement('select') : document.createElement('input');
    if (input instanceof HTMLSelectElement) for (const v of footprints) input.add(new Option(v, v));
    else if (key === 'sign') input.maxLength = 24;
    else if (key === 'seed') Object.assign(input, { type: 'number', min: 0, max: 4294967295 });
    else {
      const [min, max, step] = limits(recipe.kind)[key as keyof typeof ranges];
      Object.assign(input, { type: 'range', min, max, step });
      value.textContent = String(recipe[key]);
    }
    input.setAttribute('aria-label', labels[key]!);
    input.value = String(recipe[key]);
    input.onchange = () => {
      const v = input instanceof HTMLSelectElement || key === 'sign' ? input.value : Number(input.value);
      try {
        recipe = design({ ...recipe, [key]: v });
      } catch {
        input.value = String(recipe[key]);
        return;
      }
      if (input.type === 'range') value.textContent = String(v);
      if (['width', 'depth', 'floors', 'storey'].includes(key)) fit();
      schedule();
    };
    if (input.type === 'range') input.oninput = input.onchange;
    const mark = () => {
      lock.textContent = locks.has(key) ? 'Held' : 'Lock';
      lock.setAttribute('aria-pressed', String(locks.has(key)));
    };
    lock.setAttribute('aria-label', 'Lock ' + labels[key]);
    lock.onclick = () => {
      if (locks.has(key)) locks.delete(key);
      else locks.add(key);
      mark();
    };
    mark();
    label.append(value, input);
    row.append(label, lock);
    fields.append(row);
  }
}
const recovery = restoreView('district', document.body, async (old) => {
  const r = await make();
  old.domElement.replaceWith(r.domElement);
  orbit.disconnect();
  orbit.connect(r.domElement);
  renderer = r;
  old.dispose();
  await renderer.compileAsync(scene, camera);
  await renderer.setAnimationLoop(draw);
  return renderer;
});
sync();
fit();
version++;
await rebuild();
recovery.watch(renderer);
await renderer.setAnimationLoop(draw);
Object.assign(window, {
  __district: {
    get distance() {
      return ride?.distance;
    },
    get ready() {
      return shown === version && !building;
    },
    get district() {
      return district;
    },
    get recipe() {
      return recipe;
    },
    get renderer() {
      return renderer;
    },
    camera,
    orbit,
    draw,
    fit,
  },
});
