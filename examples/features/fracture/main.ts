import { measuring, meter } from '../compare/measure';
/**
 * Feature page: things that break (`fresnel-engine/experimental`). A crate, a vase, a pane and a stone cat, broken where
 * they are hit or cut along the line you drag, a millisecond or two of work in each frame.
 * URL: `?tool=cut`, `?pieces=`, `?time=0.2`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { breakModel, BrokenPieces, brokenPiecesFor, InFrames, meshArrays, pieceMesh, sliceModel, type BrokenModel, type MeshArrays } from 'fresnel-engine/experimental';
import { allAtOnce, backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { light } from '../physics/look';
import { createLab } from '../shell';
import { floorMaterial, PANE_FRAME, things, type Thing } from './things';

const load = startLoading('fracture', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low';
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 700);
const sun = light(scene, renderer, small ? 1024 : 2048), way = sun.position.clone().sub(sun.target.position);
sun.target.position.set(0, 0, 0);
sun.position.copy(way);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: way.length() - 12, far: way.length() + 12 });
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.008;
sun.shadow.camera.updateProjectionMatrix();
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2), floorMaterial());
floor.receiveShadow = true;
scene.add(floor);

/** One of each: the whole, and the pieces of all that it breaks into. */
interface Item {
  thing: Thing;
  arrays: MeshArrays;
  whole: THREE.Mesh;
  pieces: BrokenPieces;
}
const limits = brokenPiecesFor(tier);
/** Most pieces to ask for; a hollow thing can give some more. */
const MOST = Math.min(56, Math.round(limits.pieces * 1.5)), ROOM = Math.min(64, limits.pieces * 2);
const items = things().map((thing): Item => {
  const whole = new THREE.Mesh(thing.geometry, thing.material());
  whole.position.set(...thing.at);
  whole.rotation.y = thing.turn;
  whole.castShadow = thing.id !== 'pane';
  whole.receiveShadow = true;
  whole.updateMatrixWorld();
  // Round things have many triangles of their own, and all of their pieces have to fit. Every piece may be broken again,
  // so there is room for more than one lot; they stay until all is put back, and with no room left nothing more breaks.
  const arrays = meshArrays(thing.geometry), own = (arrays.index ?? arrays.position).length / (arrays.index ? 3 : 9), triangles = Math.round(small ? 1200 + 2.5 * own : 2500 + 3 * own);
  const objects = Math.min(16, Math.floor(512 / ROOM), Math.floor((small ? 48_000 : 90_000) / triangles));
  const pieces = new BrokenPieces({ objects, pieces: ROOM, triangles, material: thing.material(), insideColor: thing.inside, stay: 1e6, far: 1e6 });
  pieces.mesh.castShadow = whole.castShadow;
  scene.add(whole, pieces.mesh);
  return { thing, arrays, whole, pieces };
});
// The pane stands in a rail.
const rail = new THREE.Mesh(new THREE.BoxGeometry(PANE_FRAME.wide + 0.1, 0.09, 0.12).translate(0, 0.045, 0), new THREE.MeshStandardNodeMaterial({ color: 0x2b3138, roughness: 0.5, metalness: 0.4 }));
rail.position.copy(items[2].whole.position);
rail.rotation.copy(items[2].whole.rotation);
rail.castShadow = rail.receiveShadow = true;
scene.add(rail);

// ---- Breaking: worked out a little in each frame, and let go when it is done.
const work = new InFrames(), busy = new Set<object>();
let count = limits.pieces, time = 1, seed = 1, note = '', longest = 0, spent = 0, took = 0, lot = 0, made = 0;
const v = new THREE.Vector3(), back = new THREE.Matrix4();

interface Target {
  item: Item;
  matrix: THREE.Matrix4;
  mesh: MeshArrays;
  /** What stands for it while it is worked on, so that nothing is broken twice. */
  key: object;
  /** Part of the whole's size. */
  size: number;
  gone: () => void;
  point: THREE.Vector3;
}

/** Is there no place for the pieces of a piece? Taking the oldest away would make most of the thing vanish. */
function full({ item, size }: Target): boolean {
  if (size === 1 || item.pieces.room === Infinity) return false;
  note = innerWidth < 600 ? 'no room left' : 'no room for more pieces: put it back';
  return true;
}

function release(t: Target, making: Promise<BrokenModel>, impact: THREE.Vector3, push: number, velocity?: [number, number, number]): void {
  busy.add(t.key);
  if (busy.size === 1) spent = longest = 0;
  void making.then((model) => {
    busy.delete(t.key);
    if (!model.pieces.length || full(t)) {
      if (!busy.size) lot = 0;
      return;
    }
    t.gone();
    made += model.pieces.length - (t.size === 1 ? 0 : 1);
    t.item.pieces.add(model, t.matrix, { impact: impact.toArray(), push, velocity, density: t.item.thing.density, seed });
    took = spent;
    lot += model.pieces.length;
    if (busy.size) return;
    note = innerWidth < 600 ? `${lot} in ${took.toFixed(0)} ms` : `broke into ${lot} in ${took.toFixed(1)} ms, at most ${longest.toFixed(1)} ms a frame`;
    lot = 0;
  }).catch((e) => {
    busy.delete(t.key);
    console.error(e);
  });
}

function shatter(t: Target, along: THREE.Vector3): void {
  const { item: { thing } } = t, impact = v.copy(t.point).applyMatrix4(back.copy(t.matrix).invert()).toArray(), n = t.size === 1 ? count : Math.max(3, Math.round(count * t.size));
  const speed = along.clone().multiplyScalar(1.4);
  release(t, work.add(breakModel(t.mesh, { pieces: n, triangles: t.item.pieces.limits.triangles, seed: ++seed, impact, radius: thing.radius * Math.cbrt(t.size), ...(t.size === 1 ? thing.options : {}) })), t.point, thing.push, speed.toArray());
}

const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
function aim(x: number, y: number): THREE.Ray {
  camera.updateMatrixWorld();
  ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  return ray.ray;
}
/** What lies under a spot on the screen: a whole thing or a piece. */
function under(x: number, y: number): Target | null {
  const { origin, direction } = aim(x, y);
  let best: Target | null = null, far = Infinity;
  for (const item of items) {
    const hit = item.whole.visible && !busy.has(item.whole) ? ray.intersectObject(item.whole)[0] : undefined;
    if (hit && hit.distance < far) {
      far = hit.distance;
      best = { item, matrix: item.whole.matrixWorld, mesh: item.arrays, key: item.whole, size: 1, gone: () => { item.whole.visible = false; }, point: hit.point };
    }
    const piece = item.pieces.hit(origin, direction, far);
    if (!piece) continue;
    const p = piece.model.pieces[piece.piece];
    if (busy.has(p)) continue;
    far = piece.distance;
    best = { item, matrix: piece.matrix, mesh: pieceMesh(piece.model, piece.piece), key: p, size: Math.min(0.6, p.volume / VOLUME.get(item.thing.id)!), gone: () => item.pieces.remove(piece), point: piece.point };
  }
  return best;
}
const VOLUME = new Map([['crate', 0.73], ['vase', 0.06], ['pane', 0.021], ['cat', 0.16]]);
/** Smaller than this part of the whole it only jumps. */
const TOO_SMALL = 0.02;

function shoot(x: number, y: number): void {
  const t = under(x, y);
  if (!t) return;
  flash.position.copy(t.point);
  flashed = 1;
  if (t.size > TOO_SMALL && !full(t)) shatter(t, aim(x, y).direction);
  t.item.pieces.push(t.point.toArray(), 0.5, 2.5);
}
const flash = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicNodeMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false, toneMapped: false }));
let flashed = 0;
scene.add(flash);

/** Cuts all that the line from a to b on the screen runs across. */
function cut(ax: number, ay: number, bx: number, by: number): void {
  const long = Math.hypot(bx - ax, by - ay);
  if (long < 24) return;
  const from = aim(ax, ay).direction.clone(), to = aim(bx, by).direction.clone(), normal = from.cross(to).normalize(), eye = camera.position, seen = new Set<object>();
  for (let i = 0, n = Math.min(60, Math.ceil(long / 6)); i <= n; i++) {
    const t = under(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
    if (!t || seen.has(t.key) || t.size < TOO_SMALL) continue;
    seen.add(t.key);
    if (full(t)) continue;
    // The plane through the eye and the line, in the thing's own space.
    back.copy(t.matrix).invert();
    const n1 = normal.clone().transformDirection(back), at = eye.clone().applyMatrix4(back);
    release(t, work.add(sliceModel(t.mesh, n1.toArray(), n1.dot(at))), t.point, 0.7);
  }
}

function putBack(): void {
  work.clear();
  busy.clear();
  lot = made = 0;
  note = '';
  for (const { whole, pieces } of items) {
    whole.visible = true;
    pieces.clear();
  }
}
function all(): void {
  for (const item of items) {
    if (!item.whole.visible || busy.has(item.whole)) continue;
    const { geometry } = item.whole, point = geometry.boundingSphere?.center.clone() ?? new THREE.Vector3();
    shatter({ item, matrix: item.whole.matrixWorld, mesh: item.arrays, key: item.whole, size: 1, gone: () => { item.whole.visible = false; }, point: point.applyMatrix4(item.whole.matrixWorld) }, new THREE.Vector3());
  }
}

let tool = 'shoot';
const lab = createLab('fracture', [
  { kind: 'select', id: 'tool', label: 'Tap or drag to', value: 'shoot', options: [{ value: 'shoot', label: 'Shoot (tap)' }, { value: 'cut', label: 'Cut (drag a line)' }], onChange: (t) => { tool = t; pick(); } },
  { kind: 'slider', id: 'pieces', label: 'Pieces', min: 4, max: MOST, step: 1, value: limits.pieces, onInput: (n) => { count = n; } },
  { kind: 'slider', id: 'time', label: 'Time', min: 0.05, max: 1, step: 0.05, value: 1, unit: '×', onInput: (n) => { time = n; } },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'all', label: 'Break everything', hotkey: 'KeyB', onClick: all }, { id: 'back', label: 'Put it all back', hotkey: 'KeyR', onClick: putBack }] },
], { tier });
lab.setBackend(info.backendName);

// ---- The three things a thumb needs, always in reach.
const bar = document.createElement('div');
bar.style.cssText = 'position:fixed;left:50%;bottom:calc(14px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:8px;z-index:5';
const button = (label: string, on: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.className = 'pill';
  b.textContent = label;
  b.style.cssText = 'min-height:44px;min-width:76px;justify-content:center;font-size:15px';
  b.onclick = on;
  bar.append(b);
  return b;
};
const tools = { shoot: button('Shoot', () => lab.set('tool', 'shoot')), cut: button('Cut', () => lab.set('tool', 'cut')) };
button('Put back', putBack);
document.body.append(bar);
function pick(): void {
  for (const [id, b] of Object.entries(tools)) b.classList.toggle('on', id === tool);
}

// ---- Drag turns the view, or draws the cut; two fingers always turn and zoom.
const line = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), stroke = document.createElementNS('http://www.w3.org/2000/svg', 'line');
line.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:4;display:none';
stroke.setAttribute('stroke', '#fff');
stroke.setAttribute('stroke-width', '2.5');
stroke.setAttribute('stroke-linecap', 'round');
line.append(stroke);
document.body.append(line);
let yaw = 0.12, pitch = 0.3, zoom = 1;
const fingers = new Map<number, { x: number; y: number; x0: number; y0: number; far: number }>();
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: e.button === 2 ? Infinity : 0 });
  if (fingers.size > 1) for (const f of fingers.values()) f.far = Infinity;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y, other = [...fingers].find(([id]) => id !== e.pointerId)?.[1], cutting = tool === 'cut' && f.far < Infinity;
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) zoom = Math.min(2, Math.max(0.35, (zoom * was) / now));
  }
  if (!cutting) {
    const slow = other ? 0.5 : 1;
    yaw -= dx * 0.006 * slow;
    pitch = Math.min(1.4, Math.max(0.06, pitch + dy * 0.005 * slow));
  }
  f.far += Math.abs(dx) + Math.abs(dy);
  f.x = e.clientX;
  f.y = e.clientY;
  line.style.display = cutting ? 'block' : 'none';
  for (const [k, n] of [['x1', f.x0], ['y1', f.y0], ['x2', f.x], ['y2', f.y]] as const) stroke.setAttribute(k, String(n));
});
const lift = (e: PointerEvent): void => {
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  line.style.display = 'none';
  if (!f || e.type !== 'pointerup' || f.far === Infinity) return;
  if (tool === 'cut') cut(f.x0, f.y0, e.clientX, e.clientY);
  else if (f.far < 10) shoot(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoom = Math.min(2, Math.max(0.35, zoom * Math.exp(e.deltaY * 0.0011)));
}, { passive: false });

const middle = new THREE.Vector3(0, 0.5, 0);
function view(): void {
  const { left, right, top, bottom } = lab.insets(), w = innerWidth, h = innerHeight, free = Math.max(0.3, (w - left - right) / Math.max(1, h - top - bottom));
  // As far as it takes to see all four, whichever way the screen is held.
  const far = (free > 1.25 ? 5.6 : 7 / Math.max(0.55, free)) * zoom * (h / Math.max(1, h - top - bottom));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far).add(middle);
  camera.lookAt(middle);
  camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
}

let last = measuring ? 0 : performance.now(), fps = 60, frames = 0, told = 0;
function update(dt: number): void {
  if (work.waiting) {
    const t0 = performance.now();
    work.frame(1.5);
    const ms = performance.now() - t0;
    spent += ms;
    longest = Math.max(longest, ms);
  }
  for (const { pieces } of items) pieces.update(dt * time);
  flashed = Math.max(0, flashed - dt * 6);
  flash.visible = flashed > 0;
  flash.scale.setScalar(0.4 + flashed);
  view();
}
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  frames++;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (now - told < 200) return;
  told = now;
  const s = stats();
  lab.setStats(`${fps.toFixed(0)} fps · ${s.pieces} pieces, ${s.awake} awake · ${s.draws} draws${note && ` · ${note}`}`);
}
const stats = () => {
  const s = items.map((i) => i.pieces.stats), sum = (k: 'pieces' | 'awake' | 'objects') => s.reduce((n, x) => n + x[k], 0);
  return { backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, whole: items.filter((i) => i.whole.visible).length, objects: sum('objects'), pieces: sum('pieces'), made, awake: sum('awake'), waiting: work.waiting, took, longest, note };
};

/** A spot on the screen where a thing is, or a large piece of it. */
function spot(id: string): [number, number] | null {
  const item = items.find((i) => i.thing.id === id)!, at = item.whole.getWorldPosition(v).add(new THREE.Vector3(0, item.whole.visible ? 0.4 : 0.15, 0));
  camera.updateMatrixWorld();
  at.project(camera);
  const x = ((at.x + 1) / 2) * innerWidth, y = ((1 - at.y) / 2) * innerHeight;
  for (let far = 0; far < 160; far += 6) for (let a = 0; a < 12; a++) {
    const px = x + Math.cos(a * 0.524) * far, py = y + Math.sin(a * 0.524) * far, t = under(px, py);
    if (t?.item === item && t.size > TOO_SMALL * 2) return [px, py];
  }
  return null;
}

// ---- Everything is seen once before the first frame, so nothing compiles later; and two breaks of each are done unseen,
// so that the first one in play finds the code warm.
await load.step('shaders');
renderer.info.autoReset = false;
for (const item of items) {
  for (const pieces of [6, 10]) item.pieces.add(allAtOnce(breakModel(item.arrays, { pieces, triangles: item.pieces.limits.triangles, ...item.thing.options })), item.whole.matrixWorld);
}
update(0);
flash.visible = true;
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
putBack();
lab.apply();
pick();
bindViewportResize(canvas, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});
if (measuring && new URLSearchParams(location.search).get('break') === '1') {
  all();
  // Finish slicing before the comparison clock starts. A slower machine otherwise shows an intact object.
  while (work.waiting) {
    work.frame(6);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  if (!made) throw Error('No fragments for comparison');
}
last = measuring ? 0 : performance.now();
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = { stats, lab, shoot, cut, all, putBack, spot, look: (y: number, p: number, z = 1) => { yaw = y; pitch = p; zoom = z; } };
