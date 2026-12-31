import { measuring, meter } from '../compare/measure';
import * as T from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GamePipeline, tierFromUrlOrDevice } from '../../../src/webgpu/game/gamePipeline';
import { roadConditions } from '../../../src/experimental/roadConditions';
import { ScopeCapture } from '../../../src/experimental/capture';
import { encodeScene } from '../../../src/experimental/scene';
import { Range, pieces } from './range';
import { makeScout } from './scout';

const el = (id: string) => document.getElementById(id)!;
const status = (s: unknown) => (el('message').textContent = String(s));
const input = (id: string) => el(id) as HTMLInputElement;
async function launch() {
  if (location.hostname === 'hive1.tail078432.ts.net' && location.port === '4312') {
    const workbench = document.createElement('a');
    workbench.href = 'http://hive1.tail078432.ts.net:4311/';
    workbench.textContent = 'DMS evaluation Workbench ↗';
    document.querySelector('.more')!.append(workbench);
  }
  const range = new Range();
  const view = el('view');
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(44, 1, 0.05, 100);
  camera.position.set(5, 5.9, 9.7);
  const pipeline = await GamePipeline.create(scene, camera, {
    ...(measuring ? { renderer: { trackTimestamp: true } } : {}),
    container: null,
    autoResize: false,
    tier: new URLSearchParams(location.search).has('tier') ? tierFromUrlOrDevice() : 'phone',
    onFatal: status,
  });
  el('backend').textContent = pipeline.backendName + ' / ' + pipeline.tier;
  const canvas = pipeline.renderer.domElement;
  view.append(canvas);
  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 1, 0);
  orbit.enablePan = false;
  orbit.minDistance = 6;
  orbit.maxDistance = 21;
  orbit.maxPolarAngle = Math.PI * 0.48;
  orbit.update();
  const resize = new ResizeObserver(() => {
    camera.fov = view.clientWidth < view.clientHeight * 1.1 ? 59 : 44;
    camera.updateProjectionMatrix();
    pipeline.resize(view.clientWidth, view.clientHeight);
  });
  if (measuring) pipeline.resize(innerWidth, innerHeight);
  else resize.observe(view);
  scene.background = new T.Color(0x1e3447);
  scene.fog = new T.FogExp2(0x1e3447, 0.035);
  const sun = new T.DirectionalLight(0xffefd8, 3);
  sun.position.set(-4, 7, 4);
  const fill = new T.HemisphereLight(0xecfaff, 0x637597, 1.6);
  scene.add(sun, fill);
  const cube = new T.BoxGeometry();
  const surface = (color: number) => new T.MeshStandardMaterial({ color, roughness: 0.68 });
  function block(material: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) {
    const mesh = new T.Mesh(cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    scene.add(mesh);
    return mesh;
  }
  const floor = surface(0x354a5e),
    rail = surface(0x607890),
    trim = surface(0x17273b);
  block(floor, 0, -0.2, 0, 9.6, 0.4, 10.2);
  block(trim, 0, -0.48, 0, 9.25, 0.19, 9.9);
  const grid = new T.GridHelper(10, 20, 0x8494a3, 0x506275);
  grid.position.y = 0.005;
  grid.scale.x = 0.95;
  scene.add(grid);
  const amber = new T.MeshBasicMaterial({ color: 0xff983c });
  const mint = new T.MeshBasicMaterial({ color: 0x48ffce });
  for (const sign of [-1, 1]) {
    block(rail, sign * 4, 1.42, 0, 0.46, 2.84, 0.76);
    block(amber, sign * 4, 2.54, 0, 0.48, 0.11, 0.78);
    block(trim, sign * 4.64, 0.04, 0, 0.26, 0.08, 10);
    for (let i = -4; i <= 4; i++) block(mint, sign * 4.64, 0.085, i, 0.07, 0.025, 0.45);
    for (let i = -9; i <= 9; i++) block(rail, sign * 0.93, 0.02, i * 0.48, 0.045, 0.02, 0.31);
  }
  const concrete = [surface(0x859cb4), surface(0x7891a9)];
  const wall = pieces.map((p, i) =>
    block(p.id === 'support' ? surface(0xff7432) : concrete[i % 2], ...p.center, ...p.size),
  );
  const path = Array.from({ length: 15 }, (_, i) => block(amber, 0, 0.026, 2.8 - i * 0.4, 0.1, 0.03, 0.23));
  const fragments = new T.InstancedMesh(cube, concrete[0], range.debris.capacity);
  fragments.count = 0;
  fragments.frustumCulled = false;
  scene.add(fragments);
  const scout = makeScout(scene);
  const marker = new T.Object3D();
  let open = false;
  function sync() {
    const drop = input('loss').checked;
    const result = range.sync(drop);
    input('loss').checked = false;
    el('client').textContent = result.count + ' / ' + range.document().nodes.length + ' blocks';
    el('packet').textContent = (drop ? 'Dropped ' : '') + result.kind + ' · ' + result.bytes + ' B';
  }
  function studioLink() {
    const link = el('editRange') as HTMLAnchorElement;
    const url = new URL('../../studio/index.html', location.href);
    url.searchParams.set('sample', 'wall');
    url.searchParams.set('state', open ? 'open' : 'intact');
    url.searchParams.set('rain', input('rain').value);
    for (const key of ['tier', 'backend']) {
      const value = new URLSearchParams(location.search).get(key);
      if (value) url.searchParams.set(key, value);
    }
    link.href = url.href;
  }
  function refresh() {
    const { ray, route } = range.inspect();
    open = route.blockedReason === 'none';
    studioLink();
    input('hit').disabled = open;
    el('ray').textContent = ray.hit ? ray.hit.id + ' · ' + ray.hit.distance.toFixed(2) + ' m' : 'Clear · 6 m';
    el('route').textContent = open ? 'Open · ' + route.waypoints?.length + ' points' : 'Blocked';
    wall.forEach((m, i) => (m.visible = !!range.world.get(pieces[i].id)));
    path.forEach((m, i) => {
      m.visible = open || i < 7;
      m.material = open ? mint : amber;
    });
    status(open ? 'Route open · both upper blocks lost support' : 'Route blocked · impact target in orange');
    el('feet').textContent = String(scout.step(0, open));
    sync();
  }
  el('hit').onclick = () => {
    range.hit();
    refresh();
  };
  el('reset').onclick = () => {
    range.reset();
    refresh();
  };
  el('sync').onclick = sync;
  el('save').onclick = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([encodeScene(range.document())], { type: 'application/json' }));
    link.download = 'fresnel-range.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  input('rain').oninput = () => {
    studioLink();
    const rain = input('rain').valueAsNumber / 100;
    const weather = roadConditions({ tick: 0, seed: 0, rain, wetness: rain }, 0.6);
    sun.intensity = 3 * weather.sun;
    fill.intensity = 1.6 * weather.fill;
    floor.roughness = 0.68 - 0.6 * rain;
    (scene.fog as T.FogExp2).density = 0.035 + 0.048 * rain;
    el('grip').textContent = Math.round(100 * weather.ground.grip) + '% grip';
  };
  refresh();
  for (const id of ['save', 'sync', 'reset']) input(id).disabled = false;
  const times = new ScopeCapture('submit', 120);
  let last = measuring ? 0 : performance.now(),
    acc = 0,
    frame = 0;
  const draw = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    let feet = 0;
    while (acc >= 1 / 60) {
      acc -= 1 / 60;
      range.debris.step(1 / 60);
      feet = scout.step(1 / 60, open);
    }
    if (feet) el('feet').textContent = String(feet);
    const shards = range.debris.active();
    fragments.count = shards.length;
    shards.forEach((s, i) => {
      marker.position.fromArray(s.position);
      marker.scale.fromArray(s.size);
      marker.rotation.set(s.age * 3, i, s.age * 5);
      marker.updateMatrix();
      fragments.setMatrixAt(i, marker.matrix);
    });
    if (shards.length) fragments.instanceMatrix.needsUpdate = true;
    const begin = performance.now();
    pipeline.render(dt);
    if (frame >= 30) times.record(performance.now() - begin);
    if (frame++ % 10 === 0) {
      el('bits').textContent = shards.length + ' / ' + range.debris.capacity;
      el('perf').textContent =
        pipeline.stats.draws +
        ' draws · ' +
        (frame <= 30 ? 'Warming up' : times.report().p95.toFixed(1) + ' ms CPU p95');
    }
  };
  if (measuring) {
    range.hit();
    refresh();
    meter(pipeline)!(draw);
  } else pipeline.renderer.setAnimationLoop(() => draw(performance.now()));
  window.addEventListener('pagehide', (event) => {
    if (event.persisted) return;
    pipeline.renderer.setAnimationLoop(null);
    resize.disconnect();
    orbit.dispose();
    scout.dispose();
    fragments.dispose();
    const materials = new Set<T.Material>(),
      geometries = new Set<T.BufferGeometry>();
    scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Line) {
        geometries.add(o.geometry);
        for (const m of [o.material].flat()) materials.add(m);
      }
    });
    for (const item of [...materials, ...geometries]) item.dispose();
    pipeline.dispose();
  });
}
launch().catch((e) => {
  status(e);
  console.error(e);
});
