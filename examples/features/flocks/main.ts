import { measuring, meter } from '../compare/measure';
/**
 * Feature page: flocks (`fresnel-engine/experimental`). Starlings over a reed lake at dusk with a falcon after them, and a
 * shoal of sardines with a shark. Drag to call them or to frighten them.
 * URL: `?scene=sea`, `?count=`, `?drag=flee`, `?tier=`, `?backend=webgl`; for pictures `?still=1` (time only runs when asked).
 */
import * as THREE from 'three/webgpu';
import { Flock, flockCount, flocksOnChip } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, gpu, showRendererLost, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { Hunt } from './hunt';
import { buildLake, noiseTexture } from './lake';
import { buildReef } from './reef';

const params = new URLSearchParams(location.search), still = params.get('still') === '1', calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let lost = false;
const load = startLoading('flocks', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm], { recovers: true });
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, trackTimestamp: params.get('timers') === '1', onFatal: load.fail, onLost: gone });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', canvas = renderer.domElement;
/** The graphics are gone (a phone takes them from a page in the background): say so instead of standing still. */
function gone(why: string): void {
  lost = true;
  showRendererLost(document, { title: 'The graphics stopped', text: 'The browser took them back, often to save memory.', why, actions: [{ label: 'Start again', run: () => location.reload() }] });
}
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
document.body.appendChild(canvas);
canvas.style.touchAction = 'none';

await load.step('scene');
const chip = flocksOnChip(renderer), most = flockCount('ultra', chip), count = Math.min(most * 2, Math.max(500, Number(params.get('count')) || flockCount(tier, chip)));
/** Fewer birds make a smaller cloud, and one comes nearer to it. */
const size = Math.cbrt(count / 60_000), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 3000), noise = noiseTexture();
const FAR = 162 * size + 14, HIGH = 32 * size + 7, lake = buildLake(noise, small, Math.min(count, 60_000));
const birds = new Flock({
  renderer, count, seed: 3, home: { x: 0, y: HIGH, z: -FAR, r: 34 * size ** 0.65 }, ground: () => 0, perches: lake.perches,
});
birds.setColours(0x040408, 0x2c1a20);
lake.scene.add(birds.mesh, birds.mirror(0));
// (A larger flock is further off, and nobody would see what it flees from.)
lake.falcon.scale.setScalar(Math.max(4.4, FAR * 0.045));
const THICK = 0.034, reef = buildReef(noise, THICK), fishCount = Math.round(count * 0.6), ball = Math.cbrt(fishCount / 36_000);
const fish = new Flock({
  renderer, kind: 'sardines', count: fishCount, seed: 5, home: { x: 0, y: -10, z: -12.5 * ball - 3, r: 3.4 * ball }, roof: -1, water: { colour: reef.colour, light: reef.light, thick: THICK },
});
reef.scene.add(fish.mesh);
const falcon = new Hunt(birds, lake.falcon, 62 * size + 8, 5, 26 * Math.max(0.55, size)), shark = new Hunt(fish, reef.shark, 7 * ball + 2, 6.5, 4, 0.4);

let place: 'lake' | 'sea' = params.get('scene') === 'sea' ? 'sea' : 'lake', drag = 'follow', next = 5, time = 0;
const lab = createLab('flocks', [
  { kind: 'select', id: 'scene', label: 'Where', value: 'lake', options: [{ value: 'lake', label: 'Starlings over the lake' }, { value: 'sea', label: 'Sardines under water' }], onChange: (v) => { place = v as typeof place; next = 5; tell(); } },
  { kind: 'select', id: 'drag', label: 'Drag, and they', value: 'follow', options: [{ value: 'follow', label: 'Follow' }, { value: 'flee', label: 'Flee' }], onChange: (v) => { drag = v; tell(); } },
  { kind: 'toggle', id: 'hunts', label: 'The hunter comes by itself', value: !calm, onChange: (v) => { hunts = v; } },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'hunt', label: 'Send the hunter', hotkey: 'KeyF', onClick: hunt }, { id: 'bang', label: 'A bang', hotkey: 'KeyB', onClick: () => here().scare(here().where) }, { id: 'roost', label: 'To roost, and up', hotkey: 'KeyR', onClick: roost }] },
], { tier });
let hunts = !calm;
lab.setBackend(info.backendName);
function here(): Flock { return place === 'lake' ? birds : fish; }
function hunt(): void { (place === 'lake' ? falcon : shark).start(); next = 16; }
const seats = lake.perches.slice();
let seated = 1, gathering = 0;
function roost(): void {
  if (place !== 'lake') return;
  if (birds.settling) { birds.flyUp(); gathering = time + 6; } else {
    seated = narrow();
    for (let i = 0; i < seats.length; i += 3) seats[i] = lake.perches[i] * seated;
    birds.settle(seats);
  }
  next = 40;
  tell();
}

const bar = document.createElement('div');
bar.className = 'flock-bar';
const style = document.createElement('style');
// In a row below; on a phone held sideways in a column over the reeds at the right, clear of the flock in the water.
style.textContent = `.flock-bar{position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:clamp(5px,1.6vw,8px);z-index:5}
.flock-bar .pill{min-height:44px;justify-content:center;font-size:clamp(13px,3.6vw,15px);padding:0 clamp(9px,2.8vw,16px);white-space:nowrap}
.flock-bar,body>canvas{user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
@media (max-width:460px) and (min-height:501px){
  .flock-bar{width:min(340px,95vw);display:grid;grid-template-columns:1fr 1fr}
  .flock-bar .pill{min-width:0;padding:0 4px;white-space:normal}
  .flock-bar .pill[hidden] + .pill{grid-column:1 / -1}
}
@media (max-height:500px){.flock-bar{left:auto;right:calc(12px + env(safe-area-inset-right));bottom:calc(10px + env(safe-area-inset-bottom));transform:none;flex-direction:column}}`;
document.head.append(style);
const button = (on: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.className = 'pill';
  b.onclick = on;
  bar.append(b);
  return b;
};
const huntButton = button(hunt), dragButton = button(() => lab.set('drag', drag === 'follow' ? 'flee' : 'follow')), roostButton = button(roost), placeButton = button(() => lab.set('scene', place === 'lake' ? 'sea' : 'lake'));
document.body.append(bar);
function tell(): void {
  huntButton.textContent = place === 'lake' ? 'Falcon' : 'Shark';
  dragButton.textContent = drag === 'follow' ? 'Drag: follow' : 'Drag: flee';
  roostButton.textContent = birds.settling ? 'Fly up' : 'Roost';
  roostButton.hidden = place !== 'lake';
  placeButton.textContent = place === 'lake' ? 'Under water' : 'The lake';
}

// ---- One finger calls or frightens them where it points, at their distance; two, or the right button, look round.
const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), touch = new THREE.Vector3(), fingers = new Map<number, { x: number; y: number }>();
let yaw = 0, tilt = 0, touched = false, look = false, insets = lab.insets(), turn = 0, nod = 0;
function point(x: number, y: number): void {
  ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  const { home } = here().world, far = Math.hypot(home.x - camera.position.x, home.y - camera.position.y, home.z - camera.position.z);
  touch.copy(ray.ray.direction).multiplyScalar(far).add(camera.position);
  if (place === 'lake') touch.y = Math.max(8, touch.y);
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  look = e.button === 2 || fingers.size > 1;
  touched = !look;
  if (touched) point(e.clientX, e.clientY);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  if (look) {
    yaw = Math.min(0.9, Math.max(-0.9, yaw + ((e.clientX - f.x) * 0.002) / fingers.size));
    tilt = Math.min(0.5, Math.max(-0.35, tilt + ((e.clientY - f.y) * 0.002) / fingers.size));
  } else point(e.clientX, e.clientY);
  f.x = e.clientX;
  f.y = e.clientY;
});
const lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); if (!fingers.size) { touched = look = false; } };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);

const free = (): number => Math.max(0.3, (innerWidth - insets.left - insets.right) / innerHeight), narrow = (): number => Math.min(1, Math.max(0.45, free() / 1.6));
function view(dt: number): void {
  const { left, right, top, bottom } = insets, w = innerWidth, h = innerHeight, aspect = free(), flock = here(), { home } = flock.world, sway = calm ? 0 : time, c = camera.position;
  // (Sitting they are in reeds on both sides, and just up from there in no one place.)
  const where = flock.settling || (place === 'lake' && time < gathering) ? home : flock.where;
  // The eye goes after the thick of the flock, most of the way and without haste; on a narrow screen less, or the reeds stand in the middle.
  // Not while a finger calls them: what it points at would slip away from under it.
  const k = touched ? 0 : 1 - Math.exp(-dt * 0.9), yawTo = Math.atan2(-(where.x - c.x), -(where.z - c.z)), high = Math.atan2(where.y - c.y, Math.hypot(where.x - c.x, where.z - c.z)) - Math.atan2(home.y - c.y, Math.hypot(home.x - c.x, home.z - c.z));
  turn += (Math.min(0.5, Math.max(-0.5, yawTo * Math.min(0.75, 0.5 + aspect * 0.3))) - turn) * k;
  nod += (Math.min(0.15, Math.max(-0.1, high * 0.5)) - nod) * k;
  // Held upright one sees higher, not only less wide.
  camera.fov = Math.min(74, Math.max(48, (2 * Math.atan(Math.tan(0.36) / aspect) * 180) / Math.PI));
  camera.position.set(Math.sin(sway * 0.05) * 0.5, place === 'lake' ? 1.9 + Math.sin(sway * 0.07) * 0.1 : -10.8, 0);
  camera.rotation.set((place === 'lake' ? 0.08 : 0.1) + nod + tilt, yaw + turn + Math.sin(sway * 0.05) * 0.012, 0, 'YXZ');
  camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 4, w, h);
  camera.updateMatrixWorld();
  lake.narrow(narrow());
  // On a screen of another shape the reeds stand elsewhere: up from them.
  if (birds.settling && Math.abs(narrow() - seated) > 0.05) roost();
}
function update(dt: number): void {
  time += dt;
  const flock = here(), hunting = place === 'lake' ? falcon : shark;
  if (hunts && !still && (next -= dt) <= 0) hunt();
  hunting.update(dt);
  flock.call(touched && drag === 'follow' ? touch : null, flock.rules.home * 2.6);
  flock.threat(0, touched && drag === 'flee' ? touch : null, flock.rules.near * (place === 'lake' ? 13 * Math.max(0.6, size) : 9));
  flock.update(dt);
  if (place === 'lake') lake.update(time); else reef.update(time);
  view(dt);
}

let last = measuring ? 0 : performance.now(), fps = 60, told = 0, frames = 0, ms = 0;
function draw(): void {
  renderer.info.reset();
  renderer.render(place === 'lake' ? lake.scene : reef.scene, camera);
  frames++;
}
function frame(now: number): void {
  if (still || lost) return;
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000)), t0 = performance.now();
  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  update(dt);
  draw();
  ms += (performance.now() - t0 - ms) * 0.05;
  if (now - told < 250) return;
  told = now;
  insets = lab.insets();
  lab.setStats(`${fps.toFixed(0)} fps · ${here().count.toLocaleString('en')} ${place === 'lake' ? 'birds' : 'fish'} on the ${here().onChip ? 'graphics chip' : 'page'} · ${stats().draws} draws`);
}
const stats = () => ({ backend: info.backendName, chip, frames, count: here().count, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, ms, place, hunting: falcon.on || shark.on });

// ---- Both places are drawn once before the first frame, and the flocks have found each other.
await load.step('shaders');
renderer.info.autoReset = false;
lake.falcon.visible = reef.shark.visible = true;
for (const p of ['lake', 'sea'] as const) {
  place = p;
  update(1 / 30);
  await renderer.compileAsync(p === 'lake' ? lake.scene : reef.scene, camera);
  draw();
}
lake.falcon.visible = reef.shark.visible = false;
await load.step('warm');
const rest = (from: number, to: number) => (done: number): Promise<void> => { load.set('warm', from + (to - from) * done); return new Promise((r) => setTimeout(r)); };
// (Tens of thousands take longer to gather into one cloud. On the page each second costs, and few are quick to find each other.)
await birds.warm(Number(params.get('warm')) || (!chip ? 9 : count > 30_000 ? 26 : 16), rest(0, 0.8));
await fish.warm(chip ? 6 : 5, rest(0.8, 1));
time = 0;
place = 'lake';
lab.apply();
tell();
bindViewportResize(canvas, (w, h) => {
  insets = lab.insets();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  if (still) draw();
});
renderer.setSize(innerWidth, innerHeight, false);
view(10);
last = measuring ? 0 : performance.now();
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats, lab, hunt, roost, birds, fish, renderer, camera,
  /** For pictures: so many seconds on, in frames of 1/60 s, and one drawn. */
  run: (seconds: number) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) update(1 / 60); draw(); },
};
