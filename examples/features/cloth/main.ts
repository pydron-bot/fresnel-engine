import { measuring, meter } from '../compare/measure';
/**
 * Feature page: cloth (`fresnel-engine/experimental`). The ropes' quay on a windy day: flags, washing, an awning, sails
 * and a tarpaulin on a truck that drives by, all in one draw. Take hold of any of them.
 * URL: `?wind=12`, `?dusk=1`, `?still=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { ClothView, RopeView } from 'fresnel-engine/experimental';
import { STAGE, startLoading } from '../loading';
import { Air, boat, quay } from '../ropes/look';
import { createLab } from '../shell';
import { poles, rigging, truck } from './look';
import { Waving } from './scene';

const load = startLoading('cloth', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', query = new URLSearchParams(location.search);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 900), air = new Air(scene, small ? 1024 : 2048);
const waving = new Waving(!small), { cloths } = waving, view = new ClothView(cloths, { pieces: 2 }), lines = new RopeView(waving.lines), ship = boat(), lorry = truck();
// Cloth is thin and often stands along the light: further out of its own shadow than the quay needs.
air.sun.shadow.normalBias = small ? 0.06 : 0.035;
ship.add(rigging(!small));
scene.add(quay(), poles(!small), ship, lorry, lines.object, view.mesh);
const FLAGS = [[0x1f4e8c, 0xf2efe6], [0xb3262c, 0xf2efe6], [0x20694a, 0xf0c23c]], LINEN: { colours: number[]; pattern?: 'bands' | 'checks'; count?: number }[] = [{ colours: [0xf3f0e8] }, { colours: [0x7fa7c4, 0xf3f0e8], pattern: 'bands', count: 9 }, { colours: [0xd98b7b] }, { colours: [0xb63a35, 0xf3f0e8], pattern: 'checks', count: 9 }, { colours: [0xe7d9a8] }, { colours: [0xf3f0e8, 0x6f8f6a], pattern: 'bands', count: 13 }, { colours: [0x8d9dbb] }, { colours: [0xf3f0e8] }];
waving.flags.forEach((id, i) => view.dress(id, { colours: FLAGS[i], pattern: 'cross' }));
waving.washing.forEach((id, i) => view.dress(id, LINEN[i]));
waving.awnings.forEach((id) => view.dress(id, { colours: [0xb5342c, 0xf0e9da], pattern: 'bars', count: small ? 15 : 11 }));
waving.banners.forEach((id, i) => view.dress(id, { colours: i % 2 ? [0xd8a02c] : [0x2b6f86] }));
const WIND = 7, asked = (key: string, otherwise: number, most: number): number => { const v = Number(query.get(key) ?? otherwise); return Number.isFinite(v) ? Math.min(most, Math.max(0, v)) : otherwise; };
waving.wind = asked('wind', WIND, 20);
air.set(asked('dusk', 0, 1));
cloths.settle(3);

type Spot = 'quay' | 'washing' | 'flag' | 'sail' | 'truck' | 'awning';
interface Eye { at: [number, number, number]; yaw: number; pitch: number; far: number }
const SPOTS: Record<Spot, Eye> = {
  quay: { at: [-2.4, 3.7, -4], yaw: 0.22, pitch: 0.13, far: 26 }, washing: { at: [-3.1, 2.6, -5.4], yaw: 0.45, pitch: 0.08, far: 8 }, flag: { at: [-8.3, 8.2, -3.2], yaw: 0.35, pitch: -0.12, far: 8 },
  sail: { at: [8, 3, 3], yaw: 0.5, pitch: 0.08, far: 11 }, truck: { at: [0, 2.6, -7.4], yaw: 0.6, pitch: 0.24, far: 9 }, awning: { at: [9, 3.3, -11.4], yaw: 0.35, pitch: 0.06, far: 10 },
};
const TALL: Partial<typeof SPOTS> = { quay: { at: [-5.4, 5, -4], yaw: 0.3, pitch: 0.1, far: 21 } };
let spot: Spot = 'quay', yaw = 0, pitch = 0, far = 10, cost = 0, time = 0;
const centre = new THREE.Vector3();
const go = (s: Spot): void => {
  const eye = (innerWidth < innerHeight * 0.7 && TALL[s]) || SPOTS[s];
  spot = s;
  ({ yaw, pitch, far } = eye);
  centre.set(...eye.at);
  if (s === 'truck') waving.pass();
};
go('quay');
const lab = createLab('cloth', [
  { kind: 'buttons', label: 'See', buttons: [{ id: 'quay', label: 'The quay', hotkey: 'Digit1', onClick: () => go('quay') }, { id: 'washing', label: 'Washing', hotkey: 'Digit2', onClick: () => go('washing') }, { id: 'flag', label: 'Flag', hotkey: 'Digit3', onClick: () => go('flag') }, { id: 'sail', label: 'Sail', hotkey: 'Digit4', onClick: () => go('sail') }, { id: 'truck', label: 'Tarpaulin', hotkey: 'Digit5', onClick: () => go('truck') }, { id: 'awning', label: 'Awning', hotkey: 'Digit6', onClick: () => go('awning') }] },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 20, step: 0.5, value: WIND, unit: ' m/s', onInput: (v) => { waving.wind = v; } },
  { kind: 'slider', id: 'dusk', label: 'Evening', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => air.set(v) },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'pass', label: 'Truck comes by', hotkey: 'KeyT', onClick: () => waving.pass() }, { id: 'stop', label: 'Truck stops, or goes', hotkey: 'KeyB', onClick: () => { waving.driving = !waving.driving; } }] },
], { tier });
lab.setBackend(info.backendName);

// ---- A finger on a cloth takes hold of it, beside it turns the view.
const fingers = new Map<number, { x: number; y: number }>(), ray = new THREE.Raycaster(), spotOn = new THREE.Vector2();
let hand: { finger: number; id: number; point: number; far: number } | null = null;
const aim = (x: number, y: number): THREE.Ray => { ray.setFromCamera(spotOn.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera); return ray.ray; };
const draw = (): void => {
  const f = hand && fingers.get(hand.finger);
  if (!hand || !f) return;
  const r = aim(f.x, f.y);
  cloths.hold(hand.id, hand.point, r.origin.x + r.direction.x * hand.far, r.origin.y + r.direction.y * hand.far, r.origin.z + r.direction.z * hand.far);
};
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (hand || fingers.size > 1) return;
  const r = aim(e.clientX, e.clientY), hit = cloths.pick(r.origin, r.direction, 60);
  if (hit) hand = { finger: e.pointerId, id: hit.id, point: hit.point, far: hit.far };
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = near((far * was) / now);
  } else if (hand?.finger !== e.pointerId) {
    yaw -= (e.clientX - f.x) * 0.005;
    pitch = Math.min(1.3, Math.max(-0.4, pitch + (e.clientY - f.y) * 0.004));
  }
  f.x = e.clientX;
  f.y = e.clientY;
});
const near = (v: number): number => Math.min(80, Math.max(1.2, v)), lift = (e: PointerEvent): void => {
  fingers.delete(e.pointerId);
  if (hand?.finger !== e.pointerId) return;
  cloths.letGo(hand.id);
  hand = null;
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = near(far * Math.exp(e.deltaY * 0.0011)); }, { passive: false });

const size = new THREE.Vector2();
function update(dt: number): void {
  time += dt;
  air.time.value = time;
  air.breeze.value = Math.min(1, waving.wind / 12);
  draw();
  const t = performance.now();
  waving.update(dt);
  cost += (performance.now() - t - cost) * 0.05;
  ship.position.copy(waving.boat.position);
  ship.quaternion.copy(waving.boat.quaternion);
  lorry.position.copy(waving.truck.position);
  lorry.quaternion.copy(waving.truck.quaternion);
  if (spot === 'truck') centre.x = Math.max(-24, Math.min(26, lorry.position.x - 0.6));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 0.85 / Math.min(1, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(camera.position.z < 0.3 ? 1.5 : 0.3, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  lines.update(dt, camera, renderer.getDrawingBufferSize(size).y);
  view.update(dt, camera);
}

let frames = 0, fps = 60, last = measuring ? 0 : performance.now(), told = 0;
const still = query.has('still');
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  if (still) return;
  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  frames++;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (now - told < 200) return;
  told = now;
  lab.setStats(`${fps.toFixed(0)} fps · ${cloths.count} cloths in one draw, ${cloths.awake} awake · ${cost.toFixed(2)} ms`);
}

await load.step('shaders');
renderer.info.autoReset = false;
update(1 / 60);
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
lab.apply();
bindViewportResize(canvas, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});
last = measuring ? 0 : performance.now();
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, cloths: cloths.count, awake: cloths.awake, truck: waving.truck.position.x, held: !!hand, cost }),
  waving, clothView: view, lab, renderer, scene, camera, go, setDusk: (v: number) => air.set(v),
  view: (y: number, p: number, d: number, at?: [number, number, number]) => { yaw = y; pitch = p; far = d; if (at) { spot = 'quay'; centre.set(...at); } },
  /** For pictures: so many seconds on, then one frame. */
  run: (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
  },
};
