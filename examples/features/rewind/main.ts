import { measuring, meter } from '../compare/measure';
/**
 * Feature page: take hold of time (`fresnel-engine/experimental`: `Rewind`). Two cars crash at a crossing. Hold time,
 * go back, turn round the moment, slow it down, take a picture, and play on from any moment: brake this time.
 * URL: `?tier=`, `?backend=webgl`, `?at=1.8` holds that second, `?slow=0` no slow motion at the crash.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { Crash } from './crash';
import { Look, place } from './look';
import { TimeBar } from './timeBar';

const load = startLoading('rewind', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const { renderer } = info, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', query = new URLSearchParams(location.search), sharp = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
renderer.setPixelRatio(sharp);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 600);
place(scene, renderer, small ? 1024 : tier === 'medium' ? 2048 : 4096);
let crash = new Crash(small), look = new Look(crash, small), time = crash.time;
scene.add(look.group);

// ---- Time.
const SLOW = 0.1;
let slowly = query.get('slow') !== '0', wanted = 1, first = 0, cost = 0, note = '', noted = 0;
const say = (text: string, seconds = 4): void => { note = text; noted = performance.now() + seconds * 1000; };
/** In play at this pace, or held and run on or back at it. */
function pace(rate: number): void { if (time.held && rate < 0) time.rate = rate; else { if (time.held) time.go(rate); wanted = rate; time.rate = rate; } bar.changed(); }
function hold(): void { time.hold(); bar.changed(); }
/** Look at a moment; time stays held. */
function show(t: number): void { if (!time.held) time.hold(); time.rate = 0; time.show(t); bar.changed(); }
/** Time goes on from what is shown: what came after hasn't happened. */
function play(): void { if (time.held) { const back = time.last - time.time; time.go(wanted); if (back > 0.05) say('From here on it is new'); } bar.changed(); }
function again(): void { show(time.first); wanted = 1; time.go(1); first = 0; say('Once more from the start. Hold B, or the button, to brake'); bar.changed(); }
const bar = new TimeBar({ show, hold, play, pace, again, brake: (on) => { if (on && time.held) play(); crash.brake(on); }, picture: () => { taking = true; } });

function run(dt: number): void {
  const was = performance.now(), blow = time.marks.find((m) => m.what.car >= 0);
  // The first time it happens, it happens slowly.
  if (!time.held) {
    const since = blow ? time.time - blow.time : -1;
    if (slowly && blow && !first) { first = blow.time; bar.changed(); }
    time.rate = slowly && first && since >= 0 && since < 0.34 ? Math.min(wanted, SLOW) : wanted;
  }
  time.update(dt);
  if (time.held && ((time.rate < 0 && time.time <= time.first + 1e-6) || (time.rate > 0 && time.time >= time.last - 1e-6))) { time.rate = 0; bar.changed(); }
  cost += (performance.now() - was - cost) * 0.05;
}

// ---- The camera: round the crossing by itself, until somebody takes it.
const aim = new THREE.Vector3(1.5, 0.9, 0), goal = new THREE.Vector3(), ray = new THREE.Raycaster(), floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), spot = new THREE.Vector3();
let yaw = 2.35, pitch = 0.27, far = innerWidth < innerHeight ? 17 : 12.5, own = false, lens = 42, roll = 0, taking = false;
if (measuring) { yaw = 3.47; pitch = 0.32; far = 8.5; }
const fingers = new Map<number, { x: number; y: number; moved: number }>();
const dom = renderer.domElement;
dom.addEventListener('pointerdown', (e) => { dom.setPointerCapture(e.pointerId); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 }); });
dom.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y, others = [...fingers].filter(([id]) => id !== e.pointerId);
  if (others.length) { const o = others[0][1], a = Math.hypot(f.x - o.x, f.y - o.y), b = Math.hypot(e.clientX - o.x, e.clientY - o.y); far = Math.min(40, Math.max(1.6, (far * a) / Math.max(1, b))); }
  else { yaw -= dx * 0.006; pitch = Math.min(1.45, Math.max(0.03, pitch + dy * 0.005)); }
  f.moved += Math.abs(dx) + Math.abs(dy);
  if (f.moved > 6) own = true;
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel'] as const) dom.addEventListener(type, (e) => {
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  if (type === 'pointercancel' || !f || f.moved > 6 || fingers.size) return;
  ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), camera);
  if (!ray.ray.intersectPlane(floor, spot) || spot.length() > 30) return;
  // Held: look at that place. In play: a shove.
  if (time.held) { goal.copy(spot).setY(0.8); own = true; aimed = true; } else crash.push(spot);
});
dom.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(40, Math.max(1.6, far * Math.exp(e.deltaY * 0.001))); own = true; }, { passive: false });
let aimed = false;
function watch(dt: number): void {
  const { world, cars } = crash, a = world.position(cars[0].body, new THREE.Vector3()), b = world.position(cars[1].body, new THREE.Vector3());
  // Between the two, near the crossing.
  if (!aimed) { goal.copy(a).add(b).multiplyScalar(0.5).setY(0.9); if (goal.length() > 12) goal.setLength(12); goal.y = 0.9; }
  const ease = 1 - Math.exp(-dt * 3.2);
  // Seeking into the crash starts the shot on the collision, without the pan from the cars’ starting line.
  if (measuring) aim.copy(goal);
  else aim.lerp(goal, ease);
  if (!own) yaw += dt * (time.held ? 0.05 : 0.13);
  camera.position.set(aim.x + Math.sin(yaw) * Math.cos(pitch) * far, aim.y + Math.sin(pitch) * far, aim.z + Math.cos(yaw) * Math.cos(pitch) * far);
  // Not into a house.
  if (Math.abs(camera.position.x) > 11 && Math.abs(camera.position.z) > 11) { const k = Math.max(0.1, 11 / Math.min(Math.abs(camera.position.x), Math.abs(camera.position.z))); camera.position.lerp(aim, 1 - k); camera.position.y = Math.max(camera.position.y, 1.2); }
  camera.lookAt(aim);
  camera.rotateZ(THREE.MathUtils.degToRad(roll));
  if (camera.fov !== lens) { camera.fov = lens; camera.updateProjectionMatrix(); }
}

const lab = createLab('rewind', [
  { kind: 'section', label: 'Time' },
  { kind: 'toggle', id: 'slow', label: 'Slow motion at the crash', value: slowly, onChange: (v) => { slowly = v; } },
  { kind: 'buttons', buttons: [{ id: 'again', label: 'From the start', hotkey: 'KeyR', onClick: again }, { id: 'before', label: 'Half a second before the crash', hotkey: 'KeyC', onClick: () => { const m = time.marks.find((x) => x.what.car >= 0); if (m) show(m.time - 0.5); else say('Nothing has happened yet'); } }] },
  { kind: 'section', label: 'Picture' },
  { kind: 'slider', id: 'lens', label: 'Lens (view)', min: 12, max: 90, step: 1, value: 42, unit: '°', onInput: (v) => { lens = v; } },
  { kind: 'slider', id: 'roll', label: 'Tilt', min: -45, max: 45, step: 1, value: 0, unit: '°', onInput: (v) => { roll = v; } },
  { kind: 'slider', id: 'light', label: 'Exposure', min: 0.3, max: 3, step: 0.05, value: 1.15, onInput: (v) => { renderer.toneMappingExposure = v; } },
  { kind: 'buttons', buttons: [{ id: 'photo', label: 'Take a picture', hotkey: 'KeyP', onClick: () => { taking = true; } }] },
], { tier });
lab.setBackend(info.backendName);
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
  if (e.code === 'Space') { e.preventDefault(); if (time.held) play(); else hold(); }
  else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { e.preventDefault(); show(time.time + (e.code === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 1 / 60)); }
  else if (e.code === 'KeyB' && !e.repeat) { if (time.held) play(); crash.brake(true); }
});
addEventListener('keyup', (e) => { if (e.code === 'KeyB') crash.brake(false); });
addEventListener('blur', () => crash.brake(false));

/** A picture at three times the screen's points, without the page round it. */
async function photograph(): Promise<void> {
  const more = Math.min(3, 3840 / (innerWidth * sharp));
  try {
    renderer.setPixelRatio(sharp * more);
    renderer.setSize(innerWidth, innerHeight, false);
    renderer.render(scene, camera);
    const blob = await new Promise<Blob | null>((done) => { dom.toBlob(done, 'image/png'); });
    if (!blob) throw new Error('no picture');
    const a = document.createElement('a'), url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `crossing-${time.time.toFixed(2)}s.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    say(`Picture saved, ${dom.width} x ${dom.height}`);
  } catch { say('The picture could not be made'); }
  renderer.setPixelRatio(sharp);
  renderer.setSize(innerWidth, innerHeight, false);
}

await load.step('shaders');
look.draw(0, camera);
watch(1);
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
lab.apply();
bindViewportResize(dom, (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); });
{ const at = Number(query.get('at')); if (query.has('at') && Number.isFinite(at)) { while (time.last < Math.min(30, at + 0.05)) crash.world.advance(); show(at); own = true; } }

let last = measuring ? 0 : performance.now(), told = 0, fps = 60, busy = false, frames = 0;
renderer.info.autoReset = false;
function step(dt: number): void { run(dt); watch(dt); look.draw(time.time, camera); }
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  if (busy) return;
  const gap = now - last, dt = Math.min(0.05, Math.max(0.001, gap / 1000));
  last = now;
  fps += (1000 / Math.max(1, gap) - fps) * 0.05;
  step(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  frames++;
  bar.draw(time);
  if (taking) { taking = false; busy = true; void photograph().finally(() => { busy = false; last = measuring ? 0 : performance.now(); }); }
  if (now - told < 200) return;
  told = now;
  lab.setStats(now < noted ? note : `${fps.toFixed(0)} fps · ${time.time.toFixed(2)} s · ${time.held ? (time.rate ? `${time.rate}x` : 'held') : `${time.rate}x`} · ${(time.bytes / 1e6).toFixed(1)} MB for ${(time.last - time.first).toFixed(0)} s · ${cost.toFixed(1)} ms`);
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();
say('Hold time with the space bar or the bar below. Go back, hold B, and it never happens', 8);

(globalThis as { __fresnel?: unknown }).__fresnel = {
  crash, time, look, camera, renderer, scene, show, play, hold, pace, step, bar,
  view: (y: number, p: number, f: number, at?: [number, number, number]) => { yaw = y; pitch = p; far = f; own = true; if (at) { goal.set(...at); aim.set(...at); aimed = true; } },
  stats: () => ({ frames, backend: info.backendName, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, time: time.time, held: time.held, marks: time.marks.length, bytes: time.bytes, keep: time.cost, cost, fps }),
};
