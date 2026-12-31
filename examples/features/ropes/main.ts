import { measuring, meter } from '../compare/measure';
/**
 * Feature page: ropes and cables (`fresnel-engine/experimental`). A quay in the evening: mooring lines on a boat that
 * rocks, power lines, lamps on strings, a hook on a davit, and a tow rope that pulls. All ropes are one draw.
 * URL: `?dusk=0`, `?wind=12`, `?still=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { RopeView } from 'fresnel-engine/experimental';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { Air, boat, crate, quay, tractor } from './look';
import { Harbour } from './scene';

const load = startLoading('ropes', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
const harbour = new Harbour(), view = new RopeView(harbour.ropes), ship = boat(), puller = tractor(), load1 = crate();
const hookEnd = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.022, 10, 20, 4.6), new THREE.MeshStandardNodeMaterial({ color: 0x9aa0a4, roughness: 0.3, metalness: 0.8 }));
hookEnd.castShadow = true;
scene.add(quay(), ship, puller, load1, hookEnd, view.object);
const WIND = 3, DUSK = 1, asked = (key: string, otherwise: number, most: number): number => { const v = Number(query.get(key) ?? otherwise); return Number.isFinite(v) ? Math.min(most, Math.max(0, v)) : otherwise; };
harbour.wind = asked('wind', WIND, 16);
const setDusk = (v: number): void => {
  air.set(v);
  view.glow.value = 2.6 * v ** 2;
};
setDusk(asked('dusk', DUSK, 1));
harbour.ropes.setWind(harbour.wind * 0.8, harbour.wind * -0.6);
harbour.ropes.settle(6);

type Spot = 'quay' | 'lines' | 'tow' | 'lamps';
const SPOTS: Record<Spot, { at: [number, number, number]; yaw: number; pitch: number; far: number }> = {
  quay: { at: [-1.5, 2.4, -3], yaw: 0.42, pitch: 0.16, far: 19 }, lines: { at: [1.7, 1.2, 0.6], yaw: 0.75, pitch: 0.24, far: 6 }, tow: { at: [-8, 1.7, -7.4], yaw: 0.35, pitch: 0.2, far: 8.5 }, lamps: { at: [0, 4, -4.2], yaw: 0.5, pitch: -0.06, far: 6 },
};
/** On a phone held upright: the whole boat with the crate behind it, and the tow rope with both that it ties. */
const TALL: Partial<typeof SPOTS> = { quay: { at: [-5.5, 5.6, -4], yaw: 0.3, pitch: 0.13, far: 23 }, tow: { at: [-11, 1.7, -7.4], yaw: 0.9, pitch: 0.5, far: 11 } };
let spot: Spot = 'quay', yaw = 0, pitch = 0, far = 10, cost = 0, time = 0;
const centre = new THREE.Vector3(), goal = new THREE.Vector3();
const go = (s: Spot): void => {
  const view = (innerWidth < innerHeight * 0.7 && TALL[s]) || SPOTS[s];
  spot = s;
  ({ yaw, pitch, far } = view);
  centre.set(...view.at);
};
go('quay');
const lab = createLab('ropes', [
  { kind: 'buttons', label: 'See', buttons: [{ id: 'quay', label: 'The quay', hotkey: 'Digit1', onClick: () => go('quay') }, { id: 'lines', label: 'Mooring lines', hotkey: 'Digit2', onClick: () => go('lines') }, { id: 'towing', label: 'Tow rope', hotkey: 'Digit3', onClick: () => go('tow') }, { id: 'lamps', label: 'Lamps', hotkey: 'Digit4', onClick: () => go('lamps') }] },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 16, step: 0.5, value: WIND, unit: ' m/s', onInput: (v) => { harbour.wind = v; } },
  { kind: 'slider', id: 'dusk', label: 'Evening', min: 0, max: 1, step: 0.05, value: DUSK, onInput: setDusk },
  { kind: 'buttons', label: 'Do something', buttons: [
    { id: 'drive', label: 'Tow, or stop', hotkey: 'KeyT', onClick: () => harbour.drive() }, { id: 'back', label: 'Tow again from the start', hotkey: 'KeyR', onClick: () => harbour.reset() },
    { id: 'cast', label: 'Stern line off, or on', hotkey: 'KeyC', onClick: () => harbour.castOff() }, { id: 'swing', label: 'Swing the hook', hotkey: 'KeyH', onClick: () => harbour.ropes.knock(harbour.hook, 0.85, 2.6, 0, 1.6) },
  ] },
], { tier });
lab.setBackend(info.backendName);

const fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = near((far * was) / now);
  } else {
    yaw -= (e.clientX - f.x) * 0.005;
    pitch = Math.min(1.3, Math.max(-0.2, pitch + (e.clientY - f.y) * 0.004));
  }
  f.x = e.clientX;
  f.y = e.clientY;
});
const near = (v: number): number => Math.min(45, Math.max(1.2, v)), lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = near(far * Math.exp(e.deltaY * 0.0011)); }, { passive: false });

const end = { x: 0, y: 0, z: 0 }, size = new THREE.Vector2();
function update(dt: number): void {
  time += dt;
  air.time.value = time;
  air.breeze.value = Math.min(1, harbour.wind / 12);
  harbour.update(dt);
  ship.position.copy(harbour.boat.position);
  ship.quaternion.copy(harbour.boat.quaternion);
  harbour.physics.pose(harbour.tractor, puller.position, puller.quaternion);
  harbour.physics.pose(harbour.crate, load1.position, load1.quaternion);
  harbour.ropes.at(harbour.hook, 1, end);
  hookEnd.position.set(end.x, end.y - 0.07, end.z);
  if (spot === 'tow') centre.lerp(goal.copy(puller.position).lerp(load1.position, 0.5).setY(1.7), 1 - Math.exp(-4 * dt));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 0.85 / Math.min(1, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(camera.position.z < 0.3 ? 1.5 : 0.3, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  const t = performance.now();
  view.update(dt, camera, renderer.getDrawingBufferSize(size).y);
  cost += (performance.now() - t - cost) * 0.05;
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
  lab.setStats(`${fps.toFixed(0)} fps · ${harbour.ropes.count} ropes in one draw, ${harbour.ropes.awake} awake${harbour.tow.pull > 1 ? ` · pulls with ${Math.round(harbour.tow.pull / 10) * 10} N` : ''}`);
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, ropes: harbour.ropes.count, awake: harbour.ropes.awake, pull: harbour.tow.pull, crate: load1.position.x, tractor: puller.position.x, lamps: view.lamps.count, cost }),
  harbour, ropeView: view, lab, renderer, scene, camera, go, setDusk,
  view: (y: number, p: number, d: number, at?: [number, number, number]) => { yaw = y; pitch = p; far = d; if (at) { spot = 'quay'; centre.set(...at); } },
  /** For pictures: so many seconds on, then one frame. */
  run: (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
  },
};
