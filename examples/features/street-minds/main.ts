import { measuring, meter } from '../compare/measure';
import * as T from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { CharacterBodies } from 'fresnel-engine/characters';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { market } from './market';
import { Street, Walker } from './street';

const load = startLoading('street-minds', [STAGE.renderer, STAGE.assets, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  antialias: true,
  onFatal: load.fail,
});
const renderer = info.renderer,
  canvas = renderer.domElement;
const tier = tierFromUrlOrDevice();
const small = ['phone', 'low'].includes(tier);
document.body.prepend(canvas);
renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.3 : 2));
const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(40, 1, 0.2, 80);
const street = new Street(),
  paint = market(scene, small);
const get = (id: string) => document.getElementById(id)!;
const button = (id: string) => get(id) as HTMLButtonElement;
let thoughts = true,
  selected = -1;
const lab = createLab(
  'street-minds',
  [
    {
      kind: 'toggle',
      id: 'after',
      label: 'Walker decisions and reactions',
      value: true,
      hotkey: 'KeyT',
      onChange: (on) => {
        street.thinking = on;
        selected = -1;
        button('thought').disabled = !on;
        get('thought').setAttribute('aria-pressed', String(on && thoughts));
      },
    },
  ],
  { tier },
);
lab.setBackend(info.backendName);
if (!new URLSearchParams(location.search).has('tab')) lab.panel.classList.add('collapsed');
lab.apply();
button('thought').onclick = () => {
  thoughts = !thoughts;
  get('thought').setAttribute('aria-pressed', String(thoughts));
  selected = -1;
};
get('honk').onclick = () => street.honk();
get('bump').onclick = () => street.bump();
get('crate').onclick = () => street.fall();
get('park').onclick = () => street.park();
get('door').onclick = () => street.door();
get('rain').onclick = () => {
  street.setRain(!street.rain);
  get('rain').setAttribute('aria-pressed', String(street.rain));
};
get('hour').oninput = (e) => {
  street.hour = Number((e.target as HTMLInputElement).value);
  get('clock').textContent = String(street.hour).padStart(2, '0') + ':00';
  street.message =
    street.hour >= 19 || street.hour < 5
      ? 'Evening · late stalls open until 04:00'
      : 'Day · watch the market fill';
};
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (e.target !== get('hour')) keys.add(e.key.toLowerCase());
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
const ray = new T.Raycaster(),
  floor = new T.Plane(new T.Vector3(0, 1, 0), 0),
  spot = new T.Vector3();
canvas.addEventListener('pointerdown', (e) => {
  selected = -1;
  if (thoughts && street.thinking) {
    let near = 23;
    for (const w of street.people) {
      spot.set(w.x, 1.1, w.z).project(camera);
      const d = Math.hypot(
        ((spot.x + 1) * innerWidth) / 2 - e.clientX,
        ((1 - spot.y) * innerHeight) / 2 - e.clientY,
      );
      if (d < near) {
        selected = w.id;
        near = d;
      }
    }
    if (selected >= 0) return;
  }
  ray.setFromCamera(
    new T.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2),
    camera,
  );
  if (ray.ray.intersectPlane(floor, spot)) street.walk(spot.x, spot.z);
});
await load.step('assets');
const types = ['ped_coat', 'ped_stocky', 'ped_slim'];
const crowd = new CharacterBodies(scene, '../../assets/curbside', {
  bodies: types,
  lod: { distance: 20, split: true, near: small ? 5 : 14 },
});
const shirts = [0xc14c43, 0xf2b842, 0x215a61, 0x934053, 0x467caa, 0xc28665, 0xefe1ba];
const folks = [...street.people, street.driver, street.player].map((p, i) => {
  const model = crowd.create(types[i % 3], {
    shirt: p === street.player ? 0x12f3d5 : shirts[i % shirts.length],
    skin: [0xc68655, 0x754329, 0xe9b181, 0x945f3a, 0xf2c199][i % 5],
    hair: [0x1e191b, 0x5a3529, 0x33271f, 0xb89561][i % 4],
    shoes: i % 3 ? 0x2c2927 : 0xe6ded0,
    pants: [0x283853, 0x623832, 0x353739][i % 3],
    look: { hair: i % 5, hat: i % 4 ? 0 : 2, back: 0, pattern: p === street.player ? 0 : i % 4 },
  });
  scene.add(model.root);
  const label = document.createElement('button');
  label.hidden = true;
  label.onclick = () => {
    selected = selected === i ? -1 : i;
  };
  get('notes').append(label);
  return { p, model, label, last: '', index: i };
});
const deadline = performance.now() + 30000;
while (!crowd.batchList.every((b) => b.loaded)) {
  if (performance.now() > deadline) {
    load.fail('A walker could not load. Reload to retry.');
    throw Error('Walker load timed out');
  }
  await new Promise((resolve) => setTimeout(resolve, 30));
}
const pos = new T.Vector3();
const labelOrder = folks.slice(0, 24);
let frames = 0,
  cost = 0,
  focus = 0;
const frustum = new T.Frustum(),
  proj = new T.Matrix4();
function update(dt: number) {
  const p = street.player;
  const x = +(keys.has('d') || keys.has('arrowright')) - +(keys.has('a') || keys.has('arrowleft'));
  const z = +(keys.has('s') || keys.has('arrowdown')) - +(keys.has('w') || keys.has('arrowup'));
  if (x || z) street.walk(p.x + x * 0.25, p.z + z * 0.25);
  const before = performance.now();
  street.tick(dt);
  cost = performance.now() - before;
  const distance = Math.min(24, Math.max(12, 22 / camera.aspect));
  focus += (p.x * 0.82 - focus) * (1 - Math.exp(-dt * 4));
  camera.position.set(focus + distance * 0.18, distance * 0.57, distance * 0.8);
  camera.lookAt(focus, 0.6, 0);
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(
    proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    camera.coordinateSystem,
  );
  paint(street, dt);
  for (const f of folks) {
    const { p, model } = f;
    model.root.visible = p !== street.driver || street.driverVisible;
    model.root.position.set(p.x, Math.abs(p.z) < 1.21 ? -0.07 : 0.025, p.z);
    model.root.rotation.y +=
      Math.atan2(Math.sin(p.yaw - model.root.rotation.y), Math.cos(p.yaw - model.root.rotation.y)) *
      Math.min(1, dt * 10);
    if (p instanceof Walker && f.last !== p.activity) {
      f.last = p.activity;
      if (p.activity === 'ducking') model.perform('Cower');
      if (p.activity === 'gesturing') model.hail(0.9);
      if (p.activity === 'phone out') model.hail(3);
    }
    model.update(dt, !street.thinking && p instanceof Walker ? 0 : p.speed);
  }
  crowd.flushAll(undefined, undefined, camera.position, frustum, dt);
}
function overlay() {
  const car = street.car;
  const park = button('park');
  park.textContent = car.state === 'parked' ? 'Send off' : 'Park car';
  park.disabled = car.state === 'arriving' || car.state === 'leaving';
  button('door').disabled = car.state !== 'parked' || car.vacant;
  get('hint').textContent =
    selected < 0 ? street.message : 'Walker ' + (selected + 1) + ' · ' + street.people[selected].thought;
  const heads = folks
    .filter((f) => f.model.root.visible)
    .map(({ p }) => {
      pos.set(p.x, 1.6, p.z).project(camera);
      return { x: ((pos.x + 1) * innerWidth) / 2, y: ((1 - pos.y) * innerHeight) / 2 };
    });
  const used: { x: number; y: number; w: number }[] = [];
  labelOrder.sort((a, b) => street.people[a.index].age - street.people[b.index].age);
  const bottom = document.querySelector('footer')!.getBoundingClientRect().top - 42;
  for (const { index: i, label, p } of labelOrder) {
    pos.set(p.x, 2.04, p.z).project(camera);
    const x = Math.round(((pos.x + 1) * innerWidth) / 2),
      y = Math.round(((1 - pos.y) * innerHeight) / 2) - 26;
    const w = street.people[i],
      fresh = w.age < 4;
    const text = selected === i ? w.thought : fresh && !small ? w.signal + ' · ' + w.activity : w.activity;
    const width = text.length * 7 + 20;
    const left = Math.max(5, Math.min(x - width / 2, innerWidth - width - 5));
    const visible =
      street.thinking &&
      thoughts &&
      x > 7 &&
      x < innerWidth - 6 &&
      y > 61 &&
      y < bottom &&
      left >= 4 &&
      !heads.some((h) => h.x > left - 9 && h.x < left + width + 9 && h.y > y - 10 && h.y < y + 35) &&
      !used.some((r) => Math.abs(y - r.y) < 31 && left < r.x + r.w && left + width > r.x);
    label.hidden = !visible;
    if (!visible) continue;
    used.push({ x: left, y, w: width });
    label.className = fresh ? 'fresh' : '';
    label.textContent = text;
    label.style.transform = 'translate(' + left + 'px,' + y + 'px)';
  }
  const reacted = street.people.filter((p) => p.age < 4).length;
  lab.setStats(
    !street.thinking ? 'Decisions off' : reacted ? reacted + ' of 24 reacting' : 'Market Street · 24',
  );
}
bindViewportResize(canvas, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});
await load.step('shaders');
renderer.info.autoReset = false;
update(1 / 60);
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
overlay();
await load.done();
let last = measuring ? 0 : performance.now(),
  labelsAt = 0;
function frame(stamp: number) {
  const now = measuring ? stamp : performance.now(),
    dt = Math.min(0.08, (now - last) * 0.001);
  last = now;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (now >= labelsAt) {
    overlay();
    labelsAt = now + 90;
  }
  frames++;
}
if (measuring) meter({ renderer })!(frame);
else renderer.setAnimationLoop(frame);
if (new URLSearchParams(location.search).has('probe')) {
  Object.assign(window, {
    streetProof: {
      street,
      stats: () => ({
        frames,
        cost,
        backend: info.backendName,
        draws: renderer.info.render.drawCalls,
        triangles: renderer.info.render.triangles,
        visible: crowd.batchList.reduce((s, b) => s + b.shown.length, 0),
      }),
    },
  });
}
