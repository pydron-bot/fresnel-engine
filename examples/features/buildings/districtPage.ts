import {uses,useRecipe,type Use} from '../../../src/experimental/buildings/uses';
import {historyFields} from './time';
/**
 * Streets, towers, a skyline and a whole town by the water, out of one set of rules. Every building is in one mesh with
 * one sheet of paint, whatever it is, so the town costs one draw for its walls.
 */
import * as T from 'three/webgpu';
import { pass, positionLocal, uniform, vec3 } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { buildCottage } from '../../../src/experimental/buildings/cottage';
import { districtSteps, type Lot } from '../../../src/experimental/buildings/district';
import {
  design,
  footprints,
  authorLimits,
  ranges,
  rollDesign,
  type Design,
  type Kind,
} from '../../../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { villageSteps, type CottageSite } from '../../../src/experimental/buildings/village';
import { EnergyBloomNode } from '../../../src/webgpu/post/bloom';
import { observeLoss, restoreView } from '../restoreView';
import { air, isDark } from './air';
import { avenue, waterfront } from './avenue';
import { garageRide } from './garageRide';
import { contactShade, facets, groundMesh, lampLight } from './ground';
import { measured } from '../../../src/experimental/buildings/metric';
import { handles } from './handles';
import { kindOf, phone, places, query, setNav, ui, viewShift } from './page';
import { SEA, QUAY, townGround, townLots } from './town';

const place=kindOf();
const variant = Object.hasOwn(uses,place)?useRecipe(place as Use):undefined;
const style = variant?.kind??place,
  town = style === 'town',
  skyline = style === 'skyline',
  city = style === 'city',
  mixed = city || style === 'mixed',
  factory = style === 'factory',
  residential = style === 'brick' || style === 'apartments',
  tower = skyline || style === 'tower' || style === 'stone',
  many = town || skyline || mixed,
  water = town || tower;
const title = places[place];
document.title = title + ' · Buildings from rules · Fresnel Engine';
ui('place').textContent = title;
let pavement = query.has('sidewalk');

const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(45, innerWidth / innerHeight, 0.2, 3200);
const make = async () => {
  const r = new T.WebGPURenderer({ antialias: true, forceWebGL: query.get('backend') === 'webgl' });
  r.setPixelRatio(Math.min(devicePixelRatio, phone ? 1.3 : 1.8));
  r.setSize(innerWidth, innerHeight);
  r.shadowMap.enabled = true;
  r.shadowMap.type = T.PCFShadowMap;
  await r.init();
  r.info.autoReset = false;
  observeLoss(r, () => {});
  return r;
};
let renderer = await make();
document.body.prepend(renderer.domElement);
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.maxPolarAngle = tower && !skyline ? 2.98 : 1.555;
orbit.minDistance = 1;
orbit.maxDistance = town ? 620 : 900;
orbit.enableDamping = true;
orbit.dampingFactor = 0.09;

const sky = air(phone);
scene.add(sky.dome, sky.sun, sky.sun.target);
scene.fog = sky.fog;
const sea = water ? sky.sea(town ? SEA : -1.05, town ? QUAY + 0.1 : skyline ? 25 : 12) : undefined;
if (sea) scene.add(sea);

// A little glow round what shines at night. Phones do without; the lamps' own light is a separate draw.
interface Glow {
  render(): void;
  dispose(): void;
}
let glow: Glow | undefined;
function makeGlow() {
  if (phone) return;
  const picture = pass(scene, camera, { samples: 4 }),
    bloom = new EnergyBloomNode(picture.getTextureNode(), 5, 'threshold');
  bloom.threshold.value = 0.62;
  bloom.knee.value = 0.3;
  bloom.strength.value = 0;
  bloom.maxLuma.value = 6;
  const chain = new T.RenderPipeline(renderer, bloom as unknown as T.Node);
  const own = {
    bloom,
    picture,
    render: () => chain.render(),
    dispose() {
      chain.dispose();
      picture.dispose();
      bloom.dispose();
    },
  };
  glow = own;
  strength = (dark) => (bloom.strength.value = dark ? 0.34 : 0.05);
}
let strength: (dark: boolean) => void = () => {};
makeGlow();

let recipe = design({
  kind: (['motel', 'fuel', 'diner', 'hotel', 'row', 'church', 'cabin', 'tower', 'stone', 'garage', 'factory', 'brick', 'apartments', 'shop'].includes(style)
    ? style
    : skyline
      ? 'tower'
      : 'keys') as Kind,
  footprint: style === 'shop' && !variant ? 'corner' : 'straight',
  ...variant,
});
if (!many) recipe = measured(recipe);
if (/^\d+$/.test(query.get('seed') ?? '')) recipe.seed = Math.min(4294967295, Number(query.get('seed')));
let hour = query.has('evening') || ((town || skyline) && !query.has('noon')) ? 19 : 13,
  version = 0,
  shown = 0,
  building = false,
  comparison = false;
const locks = new Set<keyof Design>();
const front = factory ? 27 : 8;

function layout() {
  const lots: Lot[] = [],
    cottages: CottageSite[] = [];
  if (town) return townLots(recipe.seed);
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
    const building = buildStreetHouse(comparisonLab ? comparisonLab.forView(recipe) : recipe);
    if (comparison)
      for (const force of [0, 1, 2, 3] as const)
        lots.push({
          building,
          x: (force - 1.5) * (recipe.width + (factory ? 42 : 2)),
          z: -front - recipe.depth / 2,
          force,
        });
    else lots.push({ building, force: 0, x: 0, z: -front - recipe.depth / 2 });
  }
  return { lots, cottages };
}

/** 0 bare ground, 1 built. A new town rises from the middle outwards. */
const grown = uniform(1);
const rest = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
async function create() {
  const { lots, cottages } = layout(),
    dark = isDark(hour);
  const blocks = await inSteps(districtSteps(lots, hour, { shade: sky.shade }), rest);
  if (many) {
    const p = positionLocal,
      k = grown.mul(2).sub(p.xz.sub(vec3(-10, -60, 0).xy).length().div(330)).clamp(0, 1).oneMinus();
    (blocks.mesh.material as T.MeshBasicNodeMaterial).positionNode = vec3(p.x, p.y.mul(k.mul(k).mul(k).oneMinus()), p.z);
  }
  facets(blocks.mesh.material as T.MeshBasicNodeMaterial);
  blocks.mesh.castShadow = blocks.mesh.receiveShadow = true;
  await rest();
  const homes = cottages.length ? await inSteps(villageSteps(cottages, dark), rest) : null;
  for (const m of (homes?.group.children ?? []) as T.Mesh[]) m.castShadow = true;
  const { parts, lamps } = town
    ? townGround(recipe.seed, dark)
    : tower
      ? waterfront(dark, skyline)
      : avenue(
          factory && comparison ? 400 : city ? 504 : mixed ? 336 : Math.max(96, recipe.width + (factory ? 44 : 10)),
          front,
          mixed ? 21 : Math.max(18, recipe.depth + 4),
        );
  await rest();
  const land = groundMesh(parts, dark, sky.shade),
    edge = contactShade(lots, dark),
    light = dark ? lampLight(lamps) : undefined;
  const group = new T.Group();
  group.add(blocks.mesh, land, edge);
  if (homes) group.add(homes.group);
  if (light) group.add(light);
  return {
    lots,
    cottages,
    group,
    blocks,
    update() {
      blocks.update(camera);
      homes?.update(camera);
    },
    /** The houses at a detail nobody sees from here: nothing of them is drawn, even when they are switched on. */
    hidden: () => (homes?.group.children ?? []).filter((m) => !m.visible) as T.Object3D[],
    dispose() {
      group.removeFromParent();
      blocks.dispose();
      homes?.dispose();
      for (const m of [land, edge, light])
        if (m) {
          m.geometry.dispose();
          (m.material as T.Material).dispose();
        }
    },
  };
}
type District = Awaited<ReturnType<typeof create>>;
let district: District | undefined,
  retired: District | undefined;

// ---- The camera: where each place is seen from, and a slow glide past the town at the start.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
interface Stop {
  at: number;
  eye: T.Vector3;
  look: T.Vector3;
}
let path: Stop[] | undefined,
  along = 0;
const stop = (at: number, ex: number, ey: number, ez: number, x: number, y: number, z: number): Stop => ({
  at,
  eye: new T.Vector3(ex, ey, ez),
  look: new T.Vector3(x, y, z),
});
function townView(): Stop {
  const aspect = innerWidth / innerHeight;
  return aspect < 0.8
    ? stop(13, 96, 17, 205, 0, 47, -70)
    : stop(13, 104, 15, aspect > 1.9 ? 214 : 222, -6, 41, -90);
}
function tour() {
  const last = townView(),
    tall = innerWidth < innerHeight;
  path = [
    stop(0, -86, 3.6, tall ? 30 : 24, -44, 5, -16),
    stop(4.2, -34, 4.6, tall ? 37 : 30, 12, 7, -14),
    stop(8, 34, 9, tall ? 92 : 78, 10, 24, -50),
    last,
  ];
  along = 0;
}
const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
function glide(dt: number) {
  if (!path) return;
  along += dt;
  const end = path.at(-1)!;
  // One smooth curve through all the stops, slow at both ends.
  const t = end.at * (0.35 * ease(Math.min(1, along / end.at)) + 0.65 * Math.min(1, along / end.at));
  let i = 0;
  while (i < path.length - 2 && t > path[i + 1].at) i++;
  const a = path[Math.max(0, i - 1)],
    b = path[i],
    c = path[i + 1],
    d = path[Math.min(path.length - 1, i + 2)],
    k = Math.min(1, (t - b.at) / (c.at - b.at));
  const between = (out: T.Vector3, key: 'eye' | 'look') => {
    const k2 = k * k,
      k3 = k2 * k;
    for (const n of ['x', 'y', 'z'] as const)
      out[n] =
        0.5 *
        (2 * b[key][n] +
          (c[key][n] - a[key][n]) * k +
          (2 * a[key][n] - 5 * b[key][n] + 4 * c[key][n] - d[key][n]) * k2 +
          (3 * b[key][n] - a[key][n] - 3 * c[key][n] + d[key][n]) * k3);
  };
  between(camera.position, 'eye');
  between(orbit.target, 'look');
  camera.lookAt(orbit.target);
  if (along >= end.at) {
    path = undefined;
    orbit.update();
  }
}
const halt = () => {
  path = undefined;
  drift = 0;
};
let drift = 0;
for (const event of ['pointerdown', 'wheel'] as const)
  renderer.domElement.addEventListener(event, halt, { passive: true });

function lens() {
  camera.aspect = innerWidth / innerHeight;
  camera.fov = (town || factory) && camera.aspect < 0.8 ? 54 : 45;
  camera.updateProjectionMatrix();
}
function fit() {
  ride?.stop();
  path = undefined;
  drift = 0;
  lens();
  const aspect = camera.aspect,
    z = -front - recipe.depth * 0.5;
  if (town) {
    const { eye, look } = townView();
    camera.position.copy(eye);
    orbit.target.copy(look);
    drift = 1;
  } else if (skyline) {
    orbit.target.set(0, 76, -97);
    camera.position.set(46, 30, Math.max(378, 800 / aspect));
  } else if (tower && pavement) {
    orbit.target.set(0, 0.54 * recipe.floors * recipe.storey, z);
    camera.position.set(-recipe.width * 0.87, 1.65, 9);
  } else if (tower) {
    const H = recipe.storey * recipe.floors;
    orbit.target.set(0, H * 0.42, z);
    camera.position.set(-0.72 * H, 0.26 * H, z + Math.max(1.75, 1.25 / aspect) * H);
  } else if (factory) {
    const range = comparison ? Math.max(105, ((recipe.width + 42) * 5.25) / aspect) : Math.max(66, 52 / aspect, Math.hypot(recipe.width+32,recipe.depth+15)*1.25/Math.min(1,aspect)),
      // On a tall screen from the end of the yard: near enough for its modelled walls, not the flat card for a distance.
      tall = aspect < 0.8;
    orbit.target.set(0, 7, z);
    camera.position.set(comparison ? 0 : -range * (tall ? 0.7 : 0.42), range * (tall ? 0.3 : 0.36), z + range * (tall ? 0.64 : 0.88));
  } else if (style === 'garage') {
    const range = comparison ? (recipe.width * 5.6) / aspect : Math.max(66, 62 / aspect, Math.hypot(recipe.width,recipe.depth)*1.35/Math.min(1,aspect));
    orbit.target.set(0, 5, z);
    camera.position.set(comparison ? 0 : -range * 0.5, range * 0.42, z + range * 0.8);
  } else if (city) {
    orbit.target.set(21, 6, -8);
    camera.position.set(-36, 13, 4);
  } else if (mixed) {
    orbit.target.set(18, 2, 0);
    camera.position.set(-23, 7, 3);
  } else {
    const size = Math.max(1, 1 / aspect),
      distance = comparison
        ? ((recipe.width + 2) * 5.4) / aspect
        : residential
          ? Math.max(Math.hypot(recipe.width, recipe.depth) * 1.85, recipe.storey * recipe.floors * 1.97) * Math.max(1, 0.82 / aspect)
          : Math.max(20, Math.hypot(recipe.width, recipe.depth + (style === 'fuel' ? 13 : 0)) * 1.9, recipe.floors * recipe.storey * 2.5) * Math.max(1, 0.8 / aspect);
    orbit.target.set(0, recipe.storey * recipe.floors * 0.45, z+(style==='fuel'?6:0));
    camera.position.set(
      comparison ? 0 : distance * (style === 'shop' ? 0.45 : -0.42),
      distance * (residential ? 0.1 : 0.16) + 1.6,
      z + distance * (comparison ? 1 : 0.92),
    );
  }
  orbit.update();
}
const shift = () => viewShift(camera, !water);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  fit();
  shift();
});

const busy = ui('busy'),
  panel = ui('panel');
let timer = 0;
async function rebuild() {
  if (building) return;
  building = true;
  try {
    while (shown !== version) {
      const id = version;
      busy.textContent = many ? 'Building ' + (town ? 'the town' : 'the street') + '…' : 'Building…';
      busy.hidden = false;
      const next = await create();
      if (id !== version) {
        next.dispose();
        continue;
      }
      const dark = isDark(hour);
      // The old one goes once the new one has been drawn, so that both share their shaders and nothing compiles again.
      retired?.dispose();
      retired = district;
      retired?.group.removeFromParent();
      district = next;
      warm = true;
      sky.set(hour, town ? 0.0011 : tower ? 0.0009 : factory || city ? 0.0019 : 0.0026);
      const reach = town ? 290 : skyline ? 430 : mixed ? 190 : tower ? recipe.floors * recipe.storey * 1.1 : factory || style === 'garage' ? 78 : Math.max(42, recipe.width);
      sky.aim(town ? 0 : 0, town ? -120 : skyline ? -150 : mixed ? 0 : -front - recipe.depth / 2, reach, many || tower ? 120 : 30);
      strength(dark);
      document.body.classList.toggle('night', dark);
      scene.add(next.group);
      if (first && town && !calm) tour();
      if (many && !calm) {
        grown.value = first ? 0.62 : 0;
        rising = true;
      }
      first = false;
      if (sky.sun.shadow.needsUpdate && !many) next.blocks.update(camera, 1);
      shown = id;
    }
    busy.hidden = true;
  } finally {
    building = false;
  }
}
let first = true,
  /** The next picture is the first of a new place: everything in it goes to the renderer once, seen or not. */
  warm = true,
  rising = false;
function schedule() {
  version++;
  clearTimeout(timer);
  timer = window.setTimeout(() => void rebuild(), 110);
}
function refit() {
  const dir = camera.position.clone().sub(orbit.target).normalize();
  fit();
  if (comparison) return;
  camera.position.copy(dir.multiplyScalar(camera.position.distanceTo(orbit.target)).add(orbit.target));
  orbit.update();
}
const single = !many;
const comparisonLab = single ? (await import('./ageLab')).ageLab(
  (renderer.backend as {isWebGPUBackend?:boolean}).isWebGPUBackend?'WebGPU':'WebGL 2',
  ()=>{sync();schedule()}
) : undefined;
const shape = handles(
  camera,
  () => recipe,
  -front,
  (key, delta, base) => {
    const [a, b, step] = authorLimits(recipe.kind)[key];
    const value = Math.max(a, Math.min(b, base[key] + step * Math.round(delta / step)));
    if (value === recipe[key]) return;
    recipe = design(measured({ ...base, [key]: value }, locks, key));
    sync();
    schedule();
  },
  refit,
  halt,
);
let frames = 0;
let last = performance.now(),
  clock = 0,
  saidDraws = -1,
  saidTriangles = -1;
function draw() {
  if (!district) return;
  const now = performance.now(),
    dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  clock += dt;
  orbit.enabled = !ride?.active;
  if (ride?.active) ride.draw();
  else if (path) glide(dt);
  else {
    if (drift && !calm) camera.position.x += Math.cos(clock * 0.16) * dt * 1.6;
    orbit.update();
  }
  if (town) camera.position.y = Math.max(camera.position.y, SEA + 1.2);
  if (rising) {
    grown.value = Math.min(1, grown.value + dt * 0.42);
    if (!isDark(hour)) sky.sun.shadow.needsUpdate = true;
    if (grown.value === 1) rising = false;
  }
  shape(single && !ride?.active && !comparison && panel.hidden);
  sky.update(camera, clock);
  district.update();
  renderer.info.reset();
  frames++;
  // What this eye doesn't see yet (houses far away or close by, the car) compiles now, not when the camera gets there.
  const hidden = warm ? district.hidden() : undefined;
  if (hidden && ride && saidDraws < 0) hidden.push(ride.body); // only under the cover: it would be seen
  if (hidden) for (const m of hidden) m.visible = true;
  if (glow) glow.render();
  else renderer.render(scene, camera);
  if (hidden) for (const m of hidden) m.visible = false;
  warm = false;
  if (retired) {
    retired.dispose();
    retired = undefined;
  }
  const { drawCalls, triangles } = renderer.info.render;
  if (drawCalls === saidDraws && triangles === saidTriangles) return;
  saidDraws = drawCalls;
  saidTriangles = triangles;
  ui('stats').textContent =
    ((renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2') +
    (phone ? ' · Phone · ' : ' · High · ') +
    drawCalls +
    ' draws · ' +
    triangles.toLocaleString() +
    ' triangles';
}

// ---- What the buttons do
const ride = style === 'garage' ? garageRide(scene, camera, () => recipe, fit) : undefined;
const again = () => {
  recipe = many
    ? { ...recipe, seed: Math.floor(Math.random() * 1e6) }
    : rollDesign(recipe, locks, Math.floor(Math.random() * 4294967296));
  sync();
  if (!many) fit();
  schedule();
};
const compare = (on: boolean) => () => {
  if (comparison === on) return fit();
  comparison = on;
  fit();
  schedule();
  nav();
};
function far() {
  halt();
  ride?.stop();
  const targetZ = city ? 0 : -front - recipe.depth / 2;
  orbit.target.set(0, tower ? recipe.floors * recipe.storey * 0.39 : 11, targetZ);
  camera.position.copy(orbit.target).add(new T.Vector3(-171, 30, Math.sqrt(300 ** 2 - 171 ** 2 - 30 ** 2)));
  orbit.update();
}
function nav() {
  setNav([
    many && { id: 'roll', label: town ? 'New town' : skyline ? 'New skyline' : 'New street', run: again },
    town && { id: 'tour', label: 'Fly past', run: tour },
    !many && !tower && !ride && { id: 'house', label: 'One', run: compare(false), on: !comparison },
    !many && !tower && !ride && { id: 'compare', label: 'Four distances', run: compare(true), on: comparison },
    tower && !skyline && { id: 'house', label: 'Block', run: sidewalk(false), on: !pavement },
    tower && !skyline && { id: 'compare', label: 'Sidewalk', run: sidewalk(true), on: pavement },
    (style === 'brick' || style === 'garage') && {
      id: 'collapse',
      label: 'Collapse',
      run: () => {
        query.set('collapse', '1');
        query.set('seed', String(recipe.seed));
        location.search = query.toString();
      },
    },
    ride && { id: 'house', label: 'Outside', run: ride.leave },
    ride && { id: 'compare', label: 'Drive up', run: ride.up },
    ride && { id: 'village', label: 'Reverse', run: ride.down },
    (city || factory || ride || (tower && !skyline)) && { id: 'far', label: 'From 300 m', run: far },
    { id: 'home', label: '↺', title: 'Reset the view', run: fit },
  ]);
}
const sidewalk = (on: boolean) => () => {
  pavement = on;
  fit();
  nav();
};
function toggle(open: boolean) {
  panel.hidden = !open;
  ui('edit').setAttribute('aria-expanded', String(open));
  shift();
}
ui('edit').onclick = () => toggle(panel.hidden);
ui('close').onclick = () => toggle(false);
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggle(false);
});
ui('day').onclick = () => {
  hour = isDark(hour) ? 13 : 19;
  sync();
  schedule();
};
ui('reset').onclick = () => {
  recipe = design({ kind: recipe.kind, footprint: style === 'shop' && !variant ? 'corner' : 'straight', ...variant });
  if (!many) recipe = measured(recipe);
  locks.clear();
  sync();
  fit();
  schedule();
};
ui('pattern').parentElement!.remove();
ui('stack').parentElement!.remove();
const fields = ui('fields'),
  seed = ui<HTMLInputElement>('seed');
seed.parentElement!.remove();
const dice = document.createElement('button');
dice.textContent = many ? 'Another one' : 'Roll what is not locked';
dice.className = 'dice';
dice.onclick = again;
panel.insertBefore(dice, fields);
const names: Partial<Record<keyof Design, string>> = {
  seed: 'Seed',
  footprint: 'Footprint',
  width: 'Width, m',
  depth: 'Depth, m',
  floors: 'Floors',
  storey: 'Floor height, m',
  bays: 'Windows across',
  palette: 'Paint',
  wear: 'Wear',
  porch: 'Porch, m',
  pitch: 'Roof rise, m',
  awning: 'Awning, m',
  sign: 'Shop sign',
};
function settings() {
  const labels = { ...names },
    drop = (...keys: (keyof Design)[]) => keys.forEach((k) => delete labels[k]);
  if (recipe.kind === 'keys') drop('awning', 'sign');
  else drop('porch', 'pitch');
  if(recipe.kind==='diner') drop('footprint','floors');
  if(recipe.kind==='fuel') drop('footprint','awning','floors');
  if(recipe.kind==='hotel') drop('footprint','awning');
  if(recipe.kind==='row') drop('footprint','awning','sign');
  if(recipe.kind==='church') {drop('footprint','awning','sign','floors'); labels.pitch='Roof rise, m';}
  if(recipe.kind==='cabin') {drop('footprint','awning','sign');labels.pitch='Roof rise, m';labels.porch='Porch, m';}
  if(recipe.kind==='motel') {
    drop('footprint','awning');
    labels.porch = 'Gallery depth, m';
    labels.sign = 'Roof sign';
  }
  if (factory) {
    drop('wear', 'footprint', 'sign', 'awning', 'palette', 'floors');
    Object.assign(labels, {
      bays: 'Roof teeth',
      pitch: 'Height of a tooth, m',
      docks: 'Loading docks',
      chimneys: 'Chimneys',
      tanks: 'Tanks',
      yard: 'Containers',
      hall: 'Move the hall, m',
      shed: 'Move the shed, m',
      office: 'Move the office, m',
    });
  }
  if (residential) {
    drop('footprint', 'wear', 'sign', 'awning');
    labels.machines = 'Machines on the roof';
  }
  if (tower) {
    drop('wear', 'footprint', 'sign', 'awning', 'palette');
    Object.assign(labels, { base: 'Floors of the lobby', glass: 'Share of glass', setbacks: 'Steps back', machines: 'Machines on the roof' });
  }
  if (style === 'garage') {
    drop('wear', 'footprint', 'sign', 'awning', 'palette');
    labels.bays = 'Columns across';
  }
  return many ? { seed: labels.seed } : labels;
}
function sync() {
  ui('day').textContent = isDark(hour) ? 'Day' : 'Evening';
  fields.replaceChildren();
  if(single)historyFields(fields,()=>comparisonLab?comparisonLab.current(recipe.history):recipe.history,h=>{comparisonLab?.enable();recipe={...recipe,history:h};schedule()});
  if (water) {
    const time = document.createElement('input'),
      label = document.createElement('label');
    label.textContent = 'Hour · ' + hour.toString().padStart(2, '0') + ':00';
    Object.assign(time, { type: 'range', min: 0, max: 23, value: hour });
    time.setAttribute('aria-label', 'Hour');
    time.oninput = () => (label.firstChild!.textContent = 'Hour · ' + time.value.padStart(2, '0') + ':00');
    time.onchange = () => {
      hour = time.valueAsNumber;
      sync();
      schedule();
    };
    label.append(time);
    fields.append(label);
  }
  for (const [key, name] of Object.entries(settings()) as [keyof Design, string][]) {
    const row = document.createElement('div');
    row.className = 'row rule';
    const label = document.createElement('label'),
      value = document.createElement('output'),
      lock = document.createElement('button');
    label.textContent = name;
    const input = key === 'footprint' ? document.createElement('select') : document.createElement('input');
    if (input instanceof HTMLSelectElement) for (const v of footprints) input.add(new Option(v, v));
    else if (key === 'sign') input.maxLength = 24;
    else if (key === 'seed') Object.assign(input, { type: 'number', min: 0, max: 4294967295, inputMode: 'numeric' });
    else {
      const [min, max, step] = authorLimits(recipe.kind)[key as keyof typeof ranges];
      Object.assign(input, { type: 'range', min, max, step });
      value.textContent = String(recipe[key]);
    }
    input.setAttribute('aria-label', name);
    input.value = String(recipe[key]);
    input.dataset.key = key;
    input.onchange = (event) => {
      const v = input instanceof HTMLSelectElement || key === 'sign' ? input.value : Number(input.value);
      try {
        const edited = { ...recipe, [key]: v };
        recipe = design(many ? edited : measured(edited, locks, key));
      } catch {
        input.value = String(recipe[key]);
        return;
      }
      for (const field of fields.querySelectorAll<HTMLInputElement>('input[type=range][data-key]')) {
        field.value = String(recipe[field.dataset.key as keyof Design]);
        field.previousElementSibling!.textContent = field.value;
      }
      if (event.type === 'change' && ['width', 'depth', 'floors', 'storey'].includes(key)) refit();
      schedule();
    };
    if (input.type === 'range') input.oninput = input.onchange;
    const mark = () => {
      lock.textContent = locks.has(key) ? 'Locked' : 'Lock';
      lock.setAttribute('aria-pressed', String(locks.has(key)));
    };
    lock.setAttribute('aria-label', 'Lock ' + name);
    lock.onclick = () => {
      if (locks.has(key)) locks.delete(key);
      else locks.add(key);
      mark();
    };
    mark();
    label.append(value, input);
    row.append(label);
    // A seed alone rolls a whole street: there is nothing to keep.
    if (!many) row.append(lock);
    fields.append(row);
  }
}
const recovery = restoreView('district', document.body, async (old) => {
  const r = await make();
  old.domElement.replaceWith(r.domElement);
  orbit.disconnect();
  orbit.connect(r.domElement);
  for (const event of ['pointerdown', 'wheel'] as const) r.domElement.addEventListener(event, halt, { passive: true });
  renderer = r;
  try {
    glow?.dispose();
    old.dispose();
  } catch {
    /* The context is gone. */
  }
  makeGlow();
  strength(isDark(hour));
  sky.sun.shadow.needsUpdate = true;
  await renderer.setAnimationLoop(draw);
  return renderer;
});
nav();
sync();
fit();
version++;
await rebuild();
// Everything is drawn once under the cover, the lamps of the night included, so that nothing compiles later.
draw();
recovery.watch(renderer);
last = performance.now();
if (path) along = 0;
await renderer.setAnimationLoop(draw);
ui('cover').classList.add('gone');
Object.assign(window, {
  __fresnel: {
    stats: () => ({ frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  },
  __district: {
    get distance() {
      return ride?.distance;
    },
    get ready() {
      return shown === version && !building && !rising;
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
    halt,
  },
});
