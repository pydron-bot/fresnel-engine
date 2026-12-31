import { measuring, meter } from '../compare/measure';
/**
 * Feature page: animated people (`fresnel-engine/experimental`). Somebody walks to a car, opens the door, gets in and
 * out, waves, walks and runs where you tap, and is pushed off balance: a state machine, blends, IK, motions that end
 * on a spot, and the handover to the DMS body and back.
 * URL: `?bones=1`, `?time=0.3`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import type { AnimCharacterSave } from 'fresnel-engine/experimental';
import { STAGE, startLoading } from '../loading';
import { light } from '../physics/look';
import { createLab } from '../shell';
import { Bones, car, marker, person, yard } from './look';
import { CAR, makeLibrary, RUN, Visit, WALK } from './visit';

const load = startLoading('animation', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 700);
const sun = light(scene, renderer, small ? 1024 : 2048);
// Closer round the scene than on the physics page, so that shadows begin at the shoes.
const SHADOW = 10, TEXEL = (2 * SHADOW) / sun.shadow.mapSize.x, sunWay = sun.position.clone().sub(sun.target.position), sunFar = sunWay.length(), sunTurn = new THREE.Quaternion(), shade = new THREE.Vector3();
sunTurn.setFromRotationMatrix(new THREE.Matrix4().lookAt(sunWay, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: sunFar - 22, far: sunFar + 22 });
sun.shadow.bias = -0.0002;
sun.shadow.normalBias = 0.014;
sun.shadow.camera.updateProjectionMatrix();
/** Halfway between the car and the person, so that both have a shadow; by whole texels, so that its edges don't crawl. */
function moveShadow(x: number, z: number): void {
  shade.set(x / 2, 0, z / 2).applyQuaternion(sunTurn.invert());
  shade.x = Math.round(shade.x / TEXEL) * TEXEL;
  shade.y = Math.round(shade.y / TEXEL) * TEXEL;
  sun.target.position.copy(shade.applyQuaternion(sunTurn.invert()));
  sun.position.copy(sun.target.position).add(sunWay);
  sun.target.updateMatrixWorld();
}
const names = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const who = person(names), vehicle = car(), goal = marker();
const library = makeLibrary(who.asset.dims, who.asset.ground), visit = new Visit(library, who.asset.dims, { x: 4.2, z: -3.4, yaw: -0.7 }), bones = new Bones(library.skeleton.parents);
scene.add(yard(), vehicle.root, vehicle.door, who.holder, goal.mesh, bones.object);

let time = 1, showBones = false, note = '', noted = 0, cost = 0, saved: AnimCharacterSave | null = null;
const say = (text: string): void => {
  note = text;
  noted = performance.now() + 2500;
};
const inOut = (): void => {
  if (visit.step === 'seated') visit.leave();
  else if (visit.step === 'free') visit.enter();
  else say('In a moment');
};
const push = (): void => {
  // Away from the camera, so that the fall can be seen.
  const x = visit.character.x - camera.position.x, z = visit.character.z - camera.position.z, l = Math.hypot(x, z) || 1;
  if (visit.step !== 'free' && visit.step !== 'body' && visit.step !== 'walk') return say(visit.step === 'seated' || visit.step === 'board' ? 'Safe in the car' : 'In a moment');
  visit.push((x / l) * force, (z / l) * force);
};
const wave = (): void => visit.animator.set('wave', !visit.animator.get('wave'));
let force = 28, pace = WALK;
const lab = createLab('animation', [
  { kind: 'buttons', label: 'Do something', buttons: [
    { id: 'car', label: 'Get in, or out', hotkey: 'KeyE', onClick: inOut }, { id: 'push', label: 'Push', hotkey: 'KeyF', onClick: push }, { id: 'wave', label: 'Wave', hotkey: 'KeyQ', onClick: wave },
    { id: 'save', label: 'Save this moment', hotkey: 'KeyK', onClick: () => {
      if (visit.step !== 'free') return say('Only while nothing else is going on');
      saved = visit.character.save();
      say('Moment saved');
    } },
    { id: 'back', label: 'Go back to it', hotkey: 'KeyL', onClick: () => {
      if (!saved) return say('Save a moment first');
      if (visit.step !== 'free') return say('Only while nothing else is going on');
      visit.goBack(saved);
    } },
  ] },
  { kind: 'toggle', id: 'bones', label: 'Bones', value: false, hotkey: 'KeyG', onChange: (v) => { showBones = v; } },
  { kind: 'slider', id: 'time', label: 'Time', min: 0.05, max: 1, step: 0.05, value: 1, unit: '×', onInput: (v) => { time = v; } },
  { kind: 'slider', id: 'pace', label: 'Goes at', min: 0.6, max: RUN, step: 0.1, value: WALK, unit: ' m/s', onInput: (v) => { pace = v; } },
  { kind: 'slider', id: 'force', label: 'Push', min: 5, max: 70, step: 1, value: 28, unit: ' N·s', onInput: (v) => { force = v; } },
], { tier });
lab.setBackend(info.backendName);

// ---- Camera: round the person, drag to turn, pinch or wheel to zoom, tap to send them somewhere.
let yaw = 0.75, pitch = 0.24, far = 6.4;
const look = new THREE.Vector3(2, 1, -1.5), to = new THREE.Vector3(), hips = new THREE.Vector3();
const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3();
const fingers = new Map<number, { x: number; y: number; far: number }>();
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0 });
  if (fingers.size > 1) for (const f of fingers.values()) f.far = Infinity;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y, other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = Math.min(16, Math.max(2.2, (far * was) / now));
  } else {
    yaw -= dx * 0.006;
    pitch = Math.min(1.3, Math.max(0.03, pitch + dy * 0.005));
  }
  f.far += Math.abs(dx) + Math.abs(dy);
  f.x = e.clientX;
  f.y = e.clientY;
});
const lift = (e: PointerEvent): void => {
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  if (f && f.far < 8 && e.type === 'pointerup') tap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  far = Math.min(16, Math.max(2.2, far * Math.exp(e.deltaY * 0.0011)));
}, { passive: false });

/** On the car: get in or out. On the person: a push. Else: go there. */
function tap(x: number, y: number): void {
  camera.updateMatrixWorld();
  ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  const near = ray.ray.distanceToPoint(hips), onCar = ray.intersectObjects([vehicle.root, vehicle.door], true).length > 0;
  if (near < 0.35 && visit.step !== 'seated') return push();
  if (onCar) return inOut();
  if (!ray.ray.intersectPlane(ground, hit)) return;
  if (visit.step === 'seated') return inOut();
  if (visit.step !== 'free') return say('In a moment');
  const l = Math.hypot(hit.x, hit.z);
  if (l > 14) hit.multiplyScalar(14 / l);
  goal.mesh.position.set(hit.x, 0.015, hit.z);
  goal.show.value = 1;
  visit.walkTo(hit.x, hit.z, pace);
}

const world = new Float64Array(library.skeleton.size * 7);
let frames = 0, fps = 60, last = measuring ? 0 : performance.now(), told = 0;
function update(dt: number): void {
  const t = performance.now();
  if (dt > 0) visit.update(dt * time);
  cost += (performance.now() - t - cost) * (frames > 60 ? 0.04 : 1);
  visit.character.write(who.holder, who.bones);
  vehicle.door.position.copy(CAR.hinge);
  vehicle.door.rotation.y = -visit.door;
  visit.character.boneAt('hips', hips);
  moveShadow(hips.x, hips.z);
  goal.show.value = Math.max(0, goal.show.value - dt * 0.5);
  bones.object.visible = showBones;
  if (showBones) bones.update(visit.character.worldPose(world));
  look.lerp(to.set(hips.x, Math.max(0.55, hips.y * 0.95), hips.z), 1 - Math.exp(-5 * dt));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 0.72 / Math.min(1, innerWidth / innerHeight))).add(look);
  camera.lookAt(look);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
}
const SAYS: Record<string, string> = { walk: 'walking to the car', reach: 'hand on the handle', open: 'opening', board: 'getting in', seated: 'in the seat', alight: 'getting out', close: 'closing', free: '', body: 'finding balance' };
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
  if (now > noted) note = '';
  const [body] = visit.animator.inspect(), mix = visit.physics.active ? 'DMS body' : body.motions.slice(0, 2).map((m) => `${m.name} ${Math.round(m.weight * 100)}%`).join(' + ');
  lab.setStats(note || `${fps.toFixed(0)} fps · ${mix}${SAYS[visit.step] ? ` · ${SAYS[visit.step]}` : ''} · ${cost.toFixed(2)} ms`);
}

// ---- Everything is seen once before the first frame, so nothing compiles later.
await load.step('shaders');
renderer.info.autoReset = false;
update(1 / 60);
bones.update(visit.character.worldPose(world));
bones.object.visible = true;
goal.show.value = 1;
await renderer.compileAsync(scene, camera);
goal.show.value = 0;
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, step: visit.step, state: visit.animator.state(), door: visit.door, driven: visit.physics.active, at: [visit.character.x, visit.character.z], hips: hips.toArray(), cost }),
  visit, lab, view: (y: number, p: number, d: number) => { yaw = y; pitch = p; far = d; },
};
