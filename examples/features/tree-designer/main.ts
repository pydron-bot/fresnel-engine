import { measuring, meter } from '../compare/measure';
import { observeLoss, restoreView } from '../restoreView';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree } from '../../../src/experimental/trees/grow';
import { grove, treeMaps, type Plant } from '../../../src/experimental/trees/grove';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const loading = startLoading('tree-designer', [
  STAGE.renderer,
  { ...STAGE.assets, label: 'Growing the orchard' },
  STAGE.scene,
  STAGE.shaders,
]);
await loading.step('renderer');
const params = new URLSearchParams(location.search);
const phone = params.has('tier') ? params.get('tier') === 'phone' : matchMedia('(pointer: coarse)').matches;
async function start() {
  const renderer = new T.WebGPURenderer({ antialias: !phone, forceWebGL: params.get('backend') === 'webgl' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1 : 1.6));
  renderer.setSize(innerWidth, innerHeight);
  await renderer.init();
  observeLoss(renderer, () => {});
  return renderer;
}
let renderer = await start();
document.body.appendChild(renderer.domElement);
let backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(51, innerWidth / innerHeight, 0.1, 380);
const controls = new OrbitControls(camera, renderer.domElement);
const dense = params.get('forest') === '2000';
controls.maxPolarAngle = dense ? 1.57 : 1.54;
camera.position.set(dense ? 0 : 1, dense ? 2 : 7, dense ? 91 : 26);
controls.target.set(0, dense ? 1.9 : 4, -8);
controls.update();
scene.background = new T.Color('#cbe2e9');
scene.fog = new T.FogExp2(0xcbe2e9, 0.008);
const sun = new T.DirectionalLight(0xffe4b6, 3.5);
sun.position.set(-9, 10, 4);
scene.add(sun, new T.HemisphereLight(0xf4faff, 0xd8c799, 2.6));
const span = dense ? 1320 : 330;
controls.maxDistance = dense ? 320 : 220;
const ground = new T.Mesh(new T.PlaneGeometry(span, span), new T.MeshLambertMaterial({ color: 0x92a36c }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
await loading.step('assets');
const maps = treeMaps(!phone);
const all = !dense && params.get('forest') !== '200';
const kinds = all
  ? DesignedTree.kinds
  : (['oak_medium', 'pine_large', 'aspen_medium', 'bush_1', 'ash_medium'] as const);
const total = dense ? 2000 : all ? 6 * kinds.length : 200;
const defaultAge = all ? 75 : 60;
let age = Math.round(Math.min(100, Math.max(1, Number(params.get('years') ?? defaultAge) || defaultAge)));
function position(i: number, j: number) {
  const n = j * kinds.length + i;
  const yaw = n * 2.4,
    scale = 0.82 + 0.28 * Math.sin(n) ** 2;
  if (all) {
    // An open path inside the first ring lets a visitor see each kind from the ground.
    const angle = (2 * Math.PI * (i + j * 0.43)) / kinds.length;
    const r = 41 + j * 8 + Math.sin(n * 7) * 1.5;
    return { x: r * Math.sin(angle), y: 0, z: -r * Math.cos(angle), yaw, scale: j ? scale : 1 };
  }
  const k = (n * 67) % total,
    across = dense ? 50 : 14;
  const x = ((k % across) - (across - 1) / 2) * (dense ? 4.5 : 7) + Math.sin(n * 7) * 1.6;
  const z = (dense ? 68 : 1) - Math.floor(k / across) * (dense ? 4.5 : 7) + Math.cos(n * 3) * 1.5;
  // A short glade opens the first view without thinning the forest.
  const gap = dense ? Math.max(0, Math.min(1, (z - 12) / 35)) * 4.5 : 0;
  return {
    x: x + Math.sign(x) * gap,
    y: 0,
    z,
    yaw,
    scale,
  };
}
type Stand = { tree: DesignedTree; plants: Plant[] }[];
async function grow(years: number) {
  const groups: Stand = [];
  let slice = performance.now();
  const rest = () => {
    const budget = document.getElementById('lab-loader') ? 24 : 16;
    if (performance.now() - slice > budget)
      return new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          slice = performance.now();
          resolve();
        }),
      );
  };
  for (const [i, preset] of kinds.entries()) {
    const tree = await inSteps(
      DesignedTree.steps({ preset, years, seed: 913 + i }, phone ? 'phone' : 'high'),
      rest,
    );
    await inSteps(maps.steps(tree.shape), rest);
    groups.push({ tree, plants: Array.from({ length: total / kinds.length }, (_, j) => position(i, j)) });
  }
  return groups;
}
let groups = await grow(age);
await loading.step('scene');
let forest = grove(groups, maps);
scene.add(forest.group);
const shade = dense
  ? null
  : new T.InstancedMesh(
      new T.CircleGeometry(1, 12),
      new T.MeshBasicMaterial({ color: 0x273b24, transparent: true, opacity: 0.24, depthWrite: false }),
      total,
    );
function shadows() {
  if (shade) {
    let index = 0;
    for (const { tree, plants } of groups)
      for (const p of plants) {
        const r = tree.shape.height * p.scale * 0.29;
        shade.setMatrixAt(
          index++,
          new T.Matrix4()
            .makeRotationX(-Math.PI / 2)
            .scale(new T.Vector3(r * 1.2, r, 1))
            .setPosition(p.x + r * 0.36, 0.025, p.z),
        );
      }
    shade.instanceMatrix.needsUpdate = true;
    shade.boundingSphere = null;
  } else {
    // The contact patches are static. Bake them into the existing ground draw.
    const surface = document.createElement('canvas');
    surface.width = surface.height = 1024;
    const ctx = surface.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.translate(512, 512);
    ctx.scale(1024 / 330, 1024 / 330);
    for (const { tree, plants } of groups)
      for (const p of plants) {
        const r = tree.shape.height * p.scale * 0.36;
        ctx.save();
        ctx.translate(p.x + r * 0.42, p.z);
        ctx.scale(1.3, 1);
        const radial = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        radial.addColorStop(0, '#30433288');
        radial.addColorStop(0.6, '#29443150');
        radial.addColorStop(1, '#34463800');
        ctx.fillStyle = radial;
        ctx.fillRect(-r, -r, 2 * r, 2 * r);
        ctx.restore();
      }
    ground.material.map?.dispose();
    ground.material.map = new T.CanvasTexture(surface);
    ground.material.map.colorSpace = T.SRGBColorSpace;
    // Clamp the white border outside the planting. Keep the shade map at its original density.
    ground.material.map.repeat.setScalar(span / 330);
    ground.material.map.offset.setScalar((1 - span / 330) / 2);
  }
}
shadows();
if (shade) {
  // Soft ground contact, shared by every instance in the same draw.
  const surface = document.createElement('canvas');
  surface.width = surface.height = 128;
  const ctx = surface.getContext('2d')!;
  const edge = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  edge.addColorStop(0, '#ffffffff');
  edge.addColorStop(0.44, '#ffffffa0');
  edge.addColorStop(1, '#ffffff00');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 128, 128);
  shade.material.map = new T.CanvasTexture(surface);
  shade.material.opacity = 0.55;
  scene.add(shade);
}
let changing = false,
  timer = 0,
  pending = age;
function changeAge(years: number) {
  pending = Math.round(years);
  clearTimeout(timer);
  if (!changing && pending !== age) timer = window.setTimeout(replant, 240);
}
let baking = false;
async function replant() {
  changing = true;
  try {
    while (age !== pending) {
      const years = pending;
      const next = await grow(years);
      if (years !== pending) {
        for (const { tree } of next) tree.dispose();
        continue;
      }
      baking = true;
      forest.dispose();
      for (const { tree } of groups) tree.dispose();
      groups = next;
      forest = grove(groups, maps);
      scene.add(forest.group);
      shadows();
      if (all) visit(String(lab.get('visit')));
      age = years;
      await forest.warm(renderer, scene, camera);
      baking = false;
    }
  } finally {
    baking = false;
    changing = false;
  }
}
function visit(kind: string) {
  const row = groups.find((g) => g.tree.shape.recipe.preset === kind)!;
  const p = row.plants[0],
    height = row.tree.shape.height;
  controls.target.set(p.x, height * 0.46, p.z);
  const distance = Math.max(0.48, height * (phone ? 2.75 : 1.79));
  const k = 1 - distance / Math.hypot(p.x, p.z);
  camera.position.set(p.x * k, Math.min(1.7, height * 0.5), p.z * k);
  controls.update();
}
let season = 1,
  strength = 1,
  level = -1;
const choices = (labels: string[]) => labels.map((label, i) => ({ label, value: String(i) }));
const lab = createLab(
  'tree-designer',
  [
    {
      kind: 'section',
      label: dense ? 'Forest · 2,000 trees' : all ? 'Orchard · 30 kinds' : 'Orchard · 200 trees',
    },
    {
      kind: 'select',
      id: 'forest',
      label: 'Planting',
      value: 'all',
      reload: true,
      options: [
        { value: 'all', label: 'All kinds' },
        { value: '200', label: '200 trees' },
        { value: '2000', label: '2,000 trees' },
      ],
    },
    ...(all
      ? [
          {
            kind: 'select' as const,
            id: 'visit',
            label: 'Visit',
            value: 'cherry_blossom',
            onChange: visit,
            options: kinds.map((value) => ({
              value,
              label: value.replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase()),
            })),
          },
        ]
      : []),
    {
      kind: 'slider',
      id: 'years',
      label: 'Age',
      value: defaultAge,
      min: 1,
      max: 100,
      step: 1,
      unit: ' yr',
      onInput: changeAge,
    },
    {
      kind: 'select',
      id: 'season',
      label: 'Season',
      value: '1',
      options: choices(['Spring', 'Summer', 'Autumn', 'Winter']),
      onChange: (v) => (season = Number(v)),
    },
    {
      kind: 'slider',
      id: 'wind',
      label: 'Wind',
      value: 1,
      min: 0,
      max: 3,
      step: 0.1,
      onInput: (v) => (strength = v),
    },
    {
      kind: 'select',
      id: 'level',
      label: 'Detail',
      value: '-1',
      options: [
        { label: 'Distance', value: '-1' },
        ...(dense ? [] : choices(['Near', 'Middle', 'Distant', 'Picture'])),
      ],
      onChange: (v) => (level = Number(v)),
    },
    {
      kind: 'buttons',
      buttons: [
        {
          id: 'design',
          label: 'Open Trees in Studio',
          onClick: () => (location.href = '../../studio/trees.html'),
        },
      ],
    },
  ],
  { tier: phone ? 'phone' : 'high' },
);
lab.setBackend(backend);
// Keep the selected crown above the bottom sheet or beside the desktop drawer.
function center() {
  if (!all) return;
  const { top, bottom, left, right } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
}
new MutationObserver(center).observe(lab.panel, { attributes: true, attributeFilter: ['class'] });
lab.panel.addEventListener('transitionend', center);
center();
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  center();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
await loading.step('shaders');
await forest.warm(renderer, scene, camera);
let state = { draws: 0, triangles: 0, counts: [0, 0, 0, 0] };
function draw(dt: number) {
  if (baking) return;
  controls.update();
  const stats = forest.update(camera, dt, strength, season, level);
  renderer.info.reset();
  renderer.render(scene, camera);
  state = {
    draws: renderer.info.render.drawCalls,
    triangles: renderer.info.render.triangles,
    counts: stats.counts,
  };
  lab.setStats(
    changing
      ? 'Growing · year ' + pending
      : state.draws + ' draws · ' + state.triangles.toLocaleString() + ' triangles · ' + state.counts.join(' / '),
  );
}
lab.apply();
draw(0);
await loading.done();
let last = measuring ? 0 : performance.now(),
  frames = 0;
const animate = (t: number) => {
  frames++;
  draw(Math.min(0.06, (t - last) / 1000));
  last = t;
};
const recovery = restoreView('orchard', document.body, async () => {
  // A previous attempt may have swapped canvases before warming the forest failed.
  const next = await start(),
    old = renderer;
  controls.disconnect();
  old.domElement.replaceWith(next.domElement);
  controls.connect(next.domElement);
  renderer = next;
  backend = (next.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  lab.setBackend(backend);
  resize();
  try {
    old.dispose();
  } catch {
    /* The context has already gone. */
  }
  await forest.warm(next, scene, camera, true);
  await next.setAnimationLoop(animate);
  return next;
});
recovery.watch(renderer);
if (measuring) meter({ renderer })!(animate);
else await renderer.setAnimationLoop(animate);
Object.assign(window, {
  __fresnel: { stats: () => ({ frames, ...state }) },
  __orchard: {
    get backend() {
      return backend;
    },
    get renderer() {
      return renderer;
    },
    camera,
    scene,
    get forest() {
      return forest;
    },
    get baking() {
      return baking;
    },
    get age() {
      return age;
    },
    get kinds() {
      return groups.map((g) => g.tree.shape.recipe.preset);
    },
    ground,
    draw,
    stats: () => state,
    detail: (v: number) => lab.set('level', String(v)),
  },
});
