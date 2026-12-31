import { measuring, meter } from '../compare/measure';
/**
 * Feature page: fur you can brush (`fresnel-engine/experimental`). A red fox in the evening light, every hair a strand on
 * strong machines: drag a finger over it, wet it, let it shake itself dry, change its coat.
 * URL: `?coat=lamb`, `?wind=0.6`, `?wet=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { pass, renderOutput, screenUV, smoothstep, length as len, vec2, vec4 } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { FUR_SHADOW_LAYER, FurCoat, type FurLookName } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, computeSafePixelRatio, detectDevice, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { observeLoss, restoreView } from '../restoreView';
import { createLab } from '../shell';
import { Acting, makeBones, SHAKE } from './acting';
import { IRIS, makeFace } from './face';
import { buildFox, onFox } from './fox';
import { makePlace, SUN } from './place';

const load = startLoading('fur', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const params = new URLSearchParams(location.search), tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', rich = tier === 'high' || tier === 'ultra';
const makeRenderer = async () => {
  const info = await gpu.createGpuRenderer({ trackTimestamp: measuring, forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: (m) => { if (!running) load.fail(m); } });
  const r = info.renderer;
  r.setPixelRatio(Math.min(computeSafePixelRatio(detectDevice()), small ? 1.6 : 2));
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.info.autoReset = false;
  r.domElement.style.touchAction = 'none';
  observeLoss(r, () => {});
  return info;
};
let running = false;
let info = await makeRenderer();
let renderer = info.renderer;
document.body.appendChild(renderer.domElement);

await load.step('scene', '· growing fur');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 0.1, 120), place = makePlace(scene, small);
place.sun.shadow.camera.layers.enable(FUR_SHADOW_LAYER);

const model = buildFox(small ? 2.15 : tier === 'medium' ? 1.3 : 1), geometry = new THREE.BufferGeometry();
geometry.setIndex(new THREE.BufferAttribute(model.position.length / 3 < 65_536 ? new Uint16Array(model.index) : model.index, 1));
for (const [name, array, size] of [['position', model.position, 3], ['normal', model.normal, 3], ['skinIndex', model.skinIndex, 4], ['skinWeight', model.skinWeight, 4], ['furComb', model.comb, 4], ['furTone', model.tone, 4]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
const { bones, skeleton, root } = makeBones(), fox = new THREE.SkinnedMesh(geometry);
fox.add(root);
fox.updateMatrixWorld(true);
fox.bind(skeleton);
fox.castShadow = fox.receiveShadow = true;
fox.frustumCulled = false;
scene.add(fox);
const previous = new Set(fox.children);
const coat = new FurCoat(fox, { coat: 'fox', tier, near: 2.6 });

const face = makeFace((x, y, z, above) => new THREE.Vector3(...onFox(x, y, z, above)), small), head = bones.find((b) => b.name === 'head')!;
face.root.position.copy(head.getWorldPosition(new THREE.Vector3())).negate();
head.add(face.root);

// ---- The view: it turns round the fox when the drag starts beside it.
const START = { yaw: 0.52, pitch: 0.075, zoom: 1 };
let { yaw, pitch, zoom } = START;
const middle = new THREE.Vector3(0.05, 0.3, 0);
const acting = new Acting(bones, () => Math.max(-0.9, Math.min(0.9, Math.atan2(Math.sin(yaw), Math.cos(yaw)))));
// Closer than this the layers a phone draws show as layers.
const NEAREST = small ? 0.5 : 0.32;
let covered = { left: 0, right: 0, top: 0, bottom: 0 };
function view(): void {
  const { left, right, top, bottom } = covered, w = innerWidth, h = innerHeight, free = Math.max(0.3, (w - left - right) / Math.max(1, h - top - bottom)), tan = Math.tan((camera.fov * Math.PI) / 360);
  // All of it, whichever way the screen is held, with some air.
  const far = Math.max(0.365 / tan, 0.268 / (tan * free)) * zoom * (h / Math.max(1, h - top - bottom));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far).add(middle);
  camera.position.y = Math.max(0.05, camera.position.y);
  camera.lookAt(middle);
  camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
}

// ---- Weather and water.
const wind = new THREE.Vector3();
let soaked = false, breeze = 0.3, wetTo = 0, drying = -1, showWet = 0, clock = 0, frames = 0, touched = false;
function setCoat(name: string): void {
  coat.grow(name as FurLookName, running ? 1.5 : 0);
  winterTo = name === 'winter' ? 1 : 0;
  irisTo.set(IRISES[name] ?? IRIS);
  if (!running) face.iris.copy(irisTo);
  if (!running) place.winter.value = winterTo;
  for (const [id, b] of Object.entries(coats)) b.classList.toggle('on', id === name);
}
let winterTo = 0;
// A white fox has ice in its eyes, a blue one leaves.
const irisTo = new THREE.Color(), IRISES: Record<string, number> = { winter: 0x8fd0ee, velvet: 0xb8d86a };
function shake(): void {
  if (acting.shakes >= 0) return;
  acting.shake();
  coat.flingDrops();
  drying = 0;
  showWet = coat.wet;
}
function soak(): void {
  if (acting.shakes >= 0) return;
  lab.set('wet', 1);
}

let coatOn=true;
const lab = createLab('fur', [
  {kind:'toggle',id:'coatOn',label:'Fur over the skin',value:true,onChange:v=>{coatOn=v;for(const part of fox.children)if(!previous.has(part))part.visible=v}},
  { kind: 'select', id: 'coat', label: 'Coat', value: 'fox', options: [{ value: 'fox', label: 'Red fox' }, { value: 'silky', label: 'Long and silky' }, { value: 'lamb', label: 'Curly lamb' }, { value: 'velvet', label: 'Short velvet' }, { value: 'winter', label: 'Winter coat, frosted' }], onChange: setCoat },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 1, step: 0.05, value: 0.3, onInput: (v) => { breeze = v; } },
  { kind: 'slider', id: 'wet', label: 'Water', min: 0, max: 1, step: 0.05, value: 0, onInput: (v) => { wetTo = v; drying = -1; if (!running) coat.wet = v; } },
  { kind: 'slider', id: 'stay', label: 'A stroke stays', min: 0.5, max: 12, step: 0.5, value: 3, unit: ' s', onInput: (v) => { coat.field.hold = v; } },
  { kind: 'buttons', label: 'Do something', buttons: [
    { id: 'soak', label: 'Pour water', hotkey: 'KeyW', onClick: soak }, { id: 'shake', label: 'Shake', hotkey: 'KeyS', onClick: shake },
    { id: 'smooth', label: 'Smooth it down', hotkey: 'KeyR', onClick: () => coat.field.clear() }, { id: 'turn', label: 'View from the front', hotkey: 'KeyV', onClick: () => { ({ yaw, pitch, zoom } = START); } },
  ] },
], { tier });
lab.setBackend(info.backendName);

// ---- What a thumb needs, always in reach.
const bar = document.createElement('div');
bar.style.cssText = 'position:fixed;left:50%;bottom:calc(12px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;flex-wrap:nowrap;gap:5px;z-index:5;max-width:calc(100vw - 12px);overflow-x:auto;scrollbar-width:none';
const button = (label: string, on: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.className = 'pill';
  b.textContent = label;
  b.style.cssText = 'min-height:44px;min-width:44px;justify-content:center;font-size:' + (innerWidth < 380 ? '12px;padding:0 5px;min-width:40px' : innerWidth < 500 ? '13px;padding:0 9px' : '14px') + ';flex:none';
  b.onclick = on;
  bar.append(b);
  return b;
};
const coats: Record<string, HTMLButtonElement> = Object.fromEntries(([['fox', 'Fox'], ['silky', 'Silky'], ['lamb', 'Lamb'], ['velvet', 'Velvet'], ['winter', 'Winter']] as const).map(([id, label]) => [id, button(label, () => lab.set('coat', id))]));
const water = button('Water', () => (coat.wet > 0.3 ? shake() : soak()));
document.body.append(bar);
lab.addOverlay(bar);
const hint = document.createElement('div');
hint.textContent = 'Stroke the fox';
hint.style.cssText = 'position:fixed;left:50%;bottom:calc(70px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:4;color:#fff;font:600 15px system-ui,sans-serif;text-shadow:0 1px 6px #000c;pointer-events:none;transition:opacity .6s';
document.body.append(hint);
// Measured when something changes, not in every frame.
const measure = (): void => {
  covered = lab.insets();
  // Beside an open panel, not half under it.
  const from = covered.left > innerWidth * 0.5 ? 0 : covered.left, free = innerWidth - from;
  for (const e of [bar, hint]) e.style.left = `${from + free / 2}px`;
  bar.style.maxWidth = `${free - 12}px`;
};
new ResizeObserver(measure).observe(lab.panel);
new MutationObserver(measure).observe(lab.panel, { attributes: true });
addEventListener('resize', measure);

// ---- Fingers.
const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), moved = new THREE.Vector3(), local = new THREE.Vector3();
/** `was`: where it touched the coat last, in the world. */
interface Finger { x: number; y: number; brush: boolean; fresh: boolean; was: THREE.Vector3 }
const fingers = new Map<number, Finger>(), spot = new THREE.Vector3(), FACE = new THREE.Vector3(0, 0.48, 0.12);
function under(x: number, y: number) {
  camera.updateMatrixWorld();
  ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  return coat.hit(ray.ray);
}
const finger = { radius: 0.038, pressure: 0.6 };
/** One step of a stroke, from where the hand was to a spot on the screen. */
function strokeTo(f: Finger, x: number, y: number, pressure = 0.62, felt = true): boolean {
  const hit = under(x, y);
  if (!hit) { f.fresh = true; return false; }
  if (!f.fresh) {
    moved.copy(hit.point).sub(f.was);
    finger.pressure = pressure;
    const steps = Math.min(8, Math.max(1, Math.ceil(moved.length() / 0.014)));
    if (moved.lengthSq() > 1e-7) {
      for (let i = 1; i <= steps; i++) coat.brush(local.copy(f.was).addScaledVector(moved, i / steps), moved, finger);
      if (felt) acting.stroked(fox.worldToLocal(local.copy(hit.point)));
    }
  }
  f.was.copy(hit.point);
  f.fresh = false;
  return true;
}
const down = (e: PointerEvent): void => {
  touched = passing.fresh = true;
  hint.style.opacity = '0';
  const f = { x: e.clientX, y: e.clientY, brush: e.button !== 2 && fingers.size === 0 && !!under(e.clientX, e.clientY), fresh: true, was: new THREE.Vector3() };
  fingers.set(e.pointerId, f);
  if (fingers.size > 1) for (const g of fingers.values()) g.brush = false;
  if (f.brush) strokeTo(f, e.clientX, e.clientY);
  (e.target as HTMLElement).setPointerCapture(e.pointerId);
};
const passing: Finger = { x: 0, y: 0, brush: true, fresh: true, was: new THREE.Vector3() };
const move = (e: PointerEvent): void => {
  const f = fingers.get(e.pointerId);
  if (!f?.brush) {
    // It follows what moves with its eyes.
    spot.copy(FACE).project(camera);
    acting.watch(((e.clientX / innerWidth) * 2 - 1 - spot.x) * (innerWidth / innerHeight) * 1.2, (1 - (e.clientY / innerHeight) * 2 - spot.y) * 1.2);
  }
  if (!f) {
    // A mouse that only passes over it ruffles the tips.
    if (e.pointerType === 'mouse') strokeTo(passing, e.clientX, e.clientY, 0.3, false);
    return;
  }
  const dx = e.clientX - f.x, dy = e.clientY - f.y;
  if (f.brush) strokeTo(f, e.clientX, e.clientY);
  else {
    let other: Finger | undefined;
    for (const g of fingers.values()) if (g !== f) other = g;
    if (other) {
      const before = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 1 && now > 1) zoom = Math.min(2.2, Math.max(NEAREST, (zoom * before) / now));
    }
    const slow = other ? 0.5 : 1;
    yaw -= dx * 0.006 * slow;
    pitch = Math.min(1.2, Math.max(-0.02, pitch + dy * 0.004 * slow));
  }
  f.x = e.clientX;
  f.y = e.clientY;
};
const lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); };
const wheel = (e: WheelEvent): void => { e.preventDefault(); zoom = Math.min(2.2, Math.max(NEAREST, zoom * Math.exp(e.deltaY * 0.0011))); };
function listen(canvas: HTMLCanvasElement): void {
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', wheel, { passive: false });
}
listen(renderer.domElement);

// Until somebody touches it, a hand strokes it now and then, over the flank, the chest and the head; a ring shows where.
const STROKES: readonly (readonly (readonly [number, number, number])[])[] = [
  [[0.0, 0.34, 0.12], [0.07, 0.28, 0.09], [0.14, 0.17, -0.03]], [[0.01, 0.55, 0.13], [0.03, 0.56, 0.05], [0.07, 0.47, -0.02]], [[0.09, 0.33, 0.02], [0.03, 0.24, 0.1], [-0.05, 0.2, 0.12]], [[0.16, 0.1, 0.12], [0.21, 0.11, 0.05], [0.24, 0.1, -0.02]],
];
const ghost: Finger = { x: 0, y: 0, brush: true, fresh: true, was: new THREE.Vector3() };
const hand = document.createElement('div');
hand.style.cssText = 'position:fixed;left:-26px;top:-26px;width:52px;height:52px;border-radius:50%;border:2px solid #ffffffc0;background:radial-gradient(circle,#ffffff40,#ffffff10 70%);box-shadow:0 0 14px #fff6;box-sizing:border-box;pointer-events:none;z-index:3;opacity:0;transition:opacity .35s;will-change:transform,opacity';
document.body.append(hand);
let handShown = false;
function show(before: number, now: number): void {
  let shown = false;
  if (!touched && lab.get('wet') === 0) for (let i = 0; i < 4; i++) {
    const from = 1 + i * 4.2, at = (now % 24) - from, long = 1.7;
    if (at < 0 || at > long) continue;
    shown = at < long - 0.2;
    if (before === now) continue;
    const t = (at / long) * at / long * (3 - (2 * at) / long), path = STROKES[i], k = Math.min(1, Math.floor(t * 2)), s = t * 2 - k, a = path[k], b = path[k + 1];
    spot.set(a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s).project(camera);
    if (at < 0.05) ghost.fresh = true;
    const x = ((spot.x + 1) / 2) * innerWidth, y = ((1 - spot.y) / 2) * innerHeight;
    hand.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    strokeTo(ghost, x, y, 0.85);
  }
  if (shown !== handShown) { handShown = shown; hand.style.opacity = shown ? '1' : '0'; }
}

function update(dt: number): void {
  const before = clock;
  clock += dt;
  // A breeze that comes and goes, across and a little towards the viewer.
  const swell = 0.62 + 0.38 * Math.sin(clock * 0.37) + 0.22 * Math.sin(clock * 0.91 + 1);
  wind.set(1, 0.06, 0.32).normalize().multiplyScalar(breeze * 1.15 * swell);
  coat.wind.copy(wind);
  face.iris.lerp(irisTo, 1 - Math.exp(-dt * 2.2));
  place.winter.value += (winterTo - place.winter.value) * (1 - Math.exp(-dt * 2.2));
  if (drying >= 0) {
    drying += dt;
    const t = drying / (SHAKE * 0.95);
    coat.wet = showWet * Math.max(0, 1 - t * t * 0.9);
    if (t >= 1) {
      drying = -1;
      wetTo = 0;
      lab.set('wet', 0);
    }
  } else coat.wet += (wetTo - coat.wet) * (1 - Math.exp(-dt * (wetTo > coat.wet ? 2.4 : 0.9)));
  if (soaked !== coat.wet > 0.3) water.textContent = (soaked = !soaked) ? 'Shake' : 'Water';
  acting.update(dt);
  face.lids(acting.lids.left, acting.lids.right);
  face.look(acting.gaze);
  place.update(dt, wind);
  view();
  // An eye gets used to the light: with the sun at its back it sees everything brighter, so less of it is let in.
  const lit = Math.min(1, Math.max(0, (local.copy(camera.position).sub(middle).normalize().dot(SUN) + 0.25) / 1.05));
  renderer.toneMappingExposure = 1.05 - 0.4 * lit * lit * (3 - 2 * lit);
  scene.updateMatrixWorld();
  show(before, clock);
  if(coatOn) coat.update(dt, camera, renderer);
}

// ---- The picture. Strong machines add a glow round what is bright.
let picture: { render(): void } = { render: () => renderer.render(scene, camera) }, draws = 0, triangles = 0;
function develop(): void {
  if (!rich || params.has('plain')) return;
  const pipeline = new THREE.RenderPipeline(renderer), seen = pass(scene, camera, { samples: 4 }), color = seen.getTextureNode();
  const glow = bloom(color, 0.26, 0.5, 1), edge = smoothstep(0.95, 0.35, len(screenUV.sub(0.5).mul(vec2(1.05, 0.95)))).mul(0.3).add(0.7);
  pipeline.outputNode = vec4(renderOutput(vec4(color.rgb.add(glow.rgb).mul(edge), 1)));
  pipeline.outputColorTransform = false;
  picture = pipeline;
}

/** Points of the skin where a stroke can still be seen. */
const lying = (): number => {
  let n = 0;
  for (let i = 0; i < coat.field.points; i++) { const [x, y, z] = coat.brushed(i); if (x * x + y * y + z * z > 0.0004) n++; }
  return n;
};
const stats = () => ({ lying: lying(), backend: info.backendName, tier, frames, draws, triangles, strands: coat.roots.count, coat: lab.get('coat'), wet: coat.wet, joy: acting.joy, shakes: acting.shakes, sent: coat.field.sent, triangle: coat.triangles });
let last = performance.now(), fps = 60, told = 0, held = false;
function frame(now: number): void {
  if (held) { last = now; return; }
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  step(dt);
  if (now - told < 250) return;
  told = now;
  lab.setStats(`${fps.toFixed(0)} fps · ${draws} draws · ${(triangles / 1000).toFixed(0)}k triangles`);
}
function step(dt: number): void {
  frames++;
  update(dt);
  renderer.info.reset();
  picture.render();
  draws = renderer.info.render.drawCalls;
  triangles = renderer.info.render.triangles;
}

/** Everything is drawn once before it is seen, the water and the layers too. */
async function warm(): Promise<void> {
  const wet = coat.wet;
  coat.wet = 1;
  update(0);
  await renderer.compileAsync(scene, camera);
  picture.render();
  coat.wet = wet;
}
let unbind = (): void => {};
const fit = (): void => {
  unbind();
  unbind = bindViewportResize(renderer.domElement, (w, h) => {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  });
};

// The graphics device went away: a new renderer, the same fox.
const recovery = restoreView('fur', document.body, async (old) => {
  info = await makeRenderer();
  renderer = info.renderer;
  old.domElement.replaceWith(renderer.domElement);
  listen(renderer.domElement);
  fingers.clear();
  try { old.dispose(); } catch { /* It is gone already. */ }
  fit();
  develop();
  await warm();
  last = performance.now();
  await renderer.setAnimationLoop(frame);
  return renderer;
});

await load.step('shaders');
develop();
fit();
const captureFrames = meter({renderer});
lab.apply();
measure();
await warm();
running = true;
coat.wet = wetTo;
last = performance.now();
recovery.watch(renderer);
if (captureFrames) captureFrames(() => step(1/60));
else await renderer.setAnimationLoop(frame);
await load.done();
setTimeout(() => { hint.style.opacity = '0'; }, 9000);

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats, lab, coat, acting, shake, soak, scene, get renderer() { return renderer; },
  look: (y: number, p: number, z = 1) => { yaw = y; pitch = p; zoom = z; },
  /** Where on the screen a spot of the fox is. */
  spot: (x: number, y: number, z: number) => { spot.set(x, y, z).project(camera); return [((spot.x + 1) / 2) * innerWidth, ((1 - spot.y) / 2) * innerHeight]; },
  /** For pictures: turn round another spot. */
  view: (at: [number, number, number], y: number, p: number, z = 1) => { middle.set(...at); yaw = y; pitch = p; zoom = z; },
  /** For checks: stop the clock, and step it by hand. */
  hold: (on: boolean) => { held = on; }, step,
  /** Lets time pass without drawing. */
  skip: (seconds: number) => { for (let t = 0; t < seconds; t += 0.04) update(0.04); }, touch: () => { touched = true; }, seen: () => (touched = false),
};
