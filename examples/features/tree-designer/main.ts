import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inSteps } from '../../../src/core/steps';
import { DesignedTree } from '../../../src/experimental/trees/grow';
import { grove, treeMaps } from '../../../src/experimental/trees/grove';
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
const renderer = new T.WebGPURenderer({ antialias: !phone, forceWebGL: params.get('backend') === 'webgl' });
renderer.setPixelRatio(Math.min(devicePixelRatio, phone ? 1 : 1.6));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
await renderer.init();
const backend = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(51, innerWidth / innerHeight, 0.1, 380);
const controls = new OrbitControls(camera, renderer.domElement);
controls.maxPolarAngle = 1.54;
camera.position.set(1, 7, 26);
controls.target.set(0, 4, -8);
controls.update();
scene.background = new T.Color('#cbe2e9');
scene.fog = new T.FogExp2(0xcbe2e9, 0.008);
const sun = new T.DirectionalLight(0xffe4b6, 3.5);
sun.position.set(-9, 10, 4);
scene.add(sun, new T.HemisphereLight(0xf4faff, 0xd8c799, 2.6));
const ground = new T.Mesh(new T.PlaneGeometry(330, 330), new T.MeshLambertMaterial({ color: 0x92a36c }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
await loading.step('assets');
const maps = treeMaps(!phone);
const groups = [];
const dense = params.get('forest') === '2000';
const total = dense ? 2000 : 200;
let slice = performance.now();
for (const [i, preset] of (
  ['oak_medium', 'pine_large', 'aspen_medium', 'bush_1', 'ash_medium'] as const
).entries()) {
  const tree = await inSteps(DesignedTree.steps({ preset, seed: 913 + i }, phone ? 'phone' : 'high'), () => {
    if (performance.now() - slice > 8)
      return new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          slice = performance.now();
          resolve();
        }),
      );
  });
  const plants = Array.from({ length: total / 5 }, (_, j) => {
    const n = j * 5 + i,
      k = (n * 67) % total,
      across = dense ? 50 : 14;
    return {
      x: ((k % across) - (across - 1) / 2) * (dense ? 4.5 : 7) + Math.sin(n * 7) * 1.6,
      y: 0,
      z: (dense ? 68 : 1) - Math.floor(k / across) * (dense ? 4.5 : 7) + Math.cos(n * 3) * 1.5,
      yaw: n * 2.4,
      scale: 0.82 + 0.28 * Math.sin(n) ** 2,
    };
  });
  groups.push({ tree, plants });
}
await loading.step('scene');
const forest = grove(groups, maps);
scene.add(forest.group);
const shade = new T.InstancedMesh(
  new T.CircleGeometry(1, 12),
  new T.MeshBasicMaterial({ color: 0x273b24, transparent: true, opacity: 0.24, depthWrite: false }),
  total,
);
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
if (dense) {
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
  ground.material.map = new T.CanvasTexture(surface);
  ground.material.map.colorSpace = T.SRGBColorSpace;
  shade.geometry.dispose();
  shade.material.dispose();
  shade.dispose();
} else scene.add(shade);
let season = 1,
  strength = 1,
  level = -1;
const choices = (labels: string[]) => labels.map((label, i) => ({ label, value: String(i) }));
const lab = createLab(
  'tree-designer',
  [
    { kind: 'section', label: dense ? 'Forest · 2,000 trees' : 'Orchard · 200 trees' },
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
      options: [{ label: 'Distance', value: '-1' }, ...choices(['Near', 'Middle', 'Distant', 'Picture'])],
      onChange: (v) => (level = Number(v)),
    },
    {
      kind: 'buttons',
      buttons: [
        { id: 'design', label: 'Open Trees in Studio', onClick: () => (location.href = '../../studio/trees.html') },
      ],
    },
  ],
  { tier: phone ? 'phone' : 'high' },
);
lab.setBackend(backend);
function resize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
await loading.step('shaders');
await forest.warm(renderer, scene, camera);
let state = { draws: 0, triangles: 0, counts: [0, 0, 0, 0] };
function draw(dt: number) {
  controls.update();
  const stats = forest.update(camera, dt, strength, season, level);
  renderer.render(scene, camera);
  state = { draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, counts: stats.counts };
  lab.setStats(
    state.draws + ' draws · ' + state.triangles.toLocaleString() + ' triangles · ' + state.counts.join(' / '),
  );
}
lab.apply();
draw(0);
await loading.done();
let last = performance.now();
renderer.setAnimationLoop((t) => {
  draw(Math.min(0.06, (t - last) / 1000));
  last = t;
});
Object.assign(window, {
  __orchard: {
    backend,
    renderer,
    camera,
    scene,
    forest,
    ground,
    draw,
    stats: () => state,
    detail: (v: number) => lab.set('level', String(v)),
  },
});
