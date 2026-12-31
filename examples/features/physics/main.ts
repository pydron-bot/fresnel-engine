import { measuring, meter } from '../compare/measure';
/**
 * Feature page: the common physics interface (`PhysicsWorld`). One yard with stacks, joints, slopes and platforms for
 * a walking character, floating things, a sensor gate and casts, run by the built-in solver or by Rapier, which is
 * downloaded only when it is picked.
 * URL: `?solver=rapier`, `?debug=1`, `?speed=`, `?waves=`, `?tier=`, `?backend=webgl`, `?at=water` (a station's id).
 */
import * as THREE from 'three/webgpu';
import {
  createPhysicsDebugView, createPhysicsWorld, createRapierWorld, type PhysicsDebugView, type PhysicsShape, type PhysicsSnapshot, type PhysicsWorld,
} from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice, TouchControls } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { Explorer, glow, light, Painter, signs, water } from './look';
import { BLAST, buildYard, COLOR, STATIONS, waves, type Yard } from './yard';

const load = startLoading('physics', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low';
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.touchAction = 'none';

await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 700);
light(scene, renderer, small ? 1024 : tier === 'medium' ? 2048 : 4096);
const painter = new Painter(), pool = water(), explorer = new Explorer(), gate = glow([3.1, 2.9, 0.9]), curtain = glow([3.65, 2.6, 0.1], new THREE.Color(0.75, 0.12, 0.3));
gate.mesh.position.set(-1, 1.48, -2.6);
scene.add(painter.group, pool.mesh, explorer.root, gate.mesh, curtain.mesh, signs([
  { text: 'Stacks', at: [-19, -3.6], size: 1.3 }, { text: 'Joints', at: [-19, 11.4], size: 1.3 }, { text: 'Slopes', at: [2.4, 6.4], size: 1.1 }, { text: '20°', at: [2.6, 7.6], size: 0.7 },
  { text: '40°', at: [4.75, 7.6], size: 0.7 }, { text: '60°', at: [6.85, 7.6], size: 0.7 }, { text: 'Water', at: [9.4, -0.6], size: 1.1 }, { text: 'Sensor', at: [-2.6, -4.9], size: 1 },
  { text: 'Ray', at: [4.8, -6.7], size: 0.8 }, { text: 'Shape cast', at: [-0.5, -7.4], size: 0.8 }, { text: 'Springs', at: [-3, -10.4], size: 0.8 }, { text: 'Ground', at: [-5.2, 26.9], size: 1.2 }, { text: 'Only people pass', at: [-4.2, 19], size: 0.62 },
]));

// ---- What the casts see: a turning ray and a crate about to be put down.
const bright = (color: number, opacity = 1): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity === 1, toneMapped: false });
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 8).rotateX(Math.PI / 2).translate(0, 0, 0.5), bright(0xff4a2e, 0.9));
const spot = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.16, 28), new THREE.MeshBasicNodeMaterial({ color: 0xff4a2e, side: THREE.DoubleSide, toneMapped: false }));
const turret = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.24, 6, 18).rotateX(Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: COLOR.coral, roughness: 0.4 }));
turret.castShadow = true;
const CARGO: PhysicsShape = { kind: 'box', size: [0.9, 0.6, 0.9] };
const cargo = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.9), bright(0x2fd4c0, 0.42)), carrier = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.6, 0.9), new THREE.MeshStandardNodeMaterial({ color: COLOR.teal, roughness: 0.5 }));
const drop = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1, 6).translate(0, -0.5, 0), bright(0x2fd4c0, 0.8));
carrier.castShadow = true;
// The blast: a bubble as wide as the overlap that finds what to push.
const bubble = new THREE.Mesh(new THREE.SphereGeometry(BLAST, 40, 24), bright(0xffc46b, 0.3));
scene.add(beam, spot, turret, cargo, carrier, drop, bubble);

// ---- The world, on the solver of your choice.
let world!: PhysicsWorld, yard!: Yard, debug!: PhysicsDebugView;
let solver = '', wanted = '', note = '', noted = 0, speed = 1, showDebug = false, passed = 0, inside = 0, cost = 0, flash = 0, boom = 0;
let saved: { state: PhysicsSnapshot; look: ReturnType<Painter['save']>; thrown: number[]; passed: number } | null = null;

/** Show this in place of the figures for a while. */
function say(text: string, seconds = 3): void {
  note = text;
  noted = performance.now() + seconds * 1000;
}

async function start(name: string): Promise<void> {
  wanted = name;
  if (name === 'rapier') say('Downloading Rapier (1.6 MB)…', 600);
  let next: PhysicsWorld;
  try {
    next = name === 'rapier' ? await createRapierWorld(import('@dimforge/rapier3d-deterministic-compat')) : createPhysicsWorld();
  } catch (error) {
    say(`Rapier did not load: ${error instanceof Error ? error.message : String(error)}`, 8);
    wanted = solver;
    lab.set('solver', solver);
    return;
  }
  if (wanted !== name) return next.dispose();
  const feet = yard?.walker.position.clone();
  if (debug) debug.dispose();
  if (world) world.dispose();
  painter.clear();
  world = painter.world = next;
  yard = buildYard(world, painter.body);
  curtain.mesh.position.set(yard.curtain[0], 1.3, yard.curtain[2]);
  if (feet) yard.walker.teleport(feet);
  world.on('enter', (e) => {
    if (e.sensor !== yard.gate) return;
    passed++;
    flash = 1;
  });
  debug = createPhysicsDebugView(world);
  debug.object.visible = false;
  scene.add(debug.object);
  saved = null;
  solver = name;
  note = '';
  cost = 0;
}

// ---- Camera: round the walker, never behind a wall.
let yaw = 0.55, pitch = 0.42, far = 11, seen = 11;
const look = new THREE.Vector3(0, 1.2, 2), eye = new THREE.Vector3(), to = new THREE.Vector3();
function view(dt: number, feet: THREE.Vector3): void {
  look.lerp(to.copy(feet).setY(feet.y + 1.25), 1 - Math.exp(-9 * dt));
  to.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const hit = world.castShape({ kind: 'sphere', radius: 0.25 }, look, null, to, far, { test: (b) => world.bodyKind(b) === 'static' });
  const room = hit ? Math.max(1.6, hit.distance) : far;
  seen += (room - seen) * (1 - Math.exp(-(room < seen ? 18 : 4) * dt));
  camera.position.copy(look).addScaledVector(to, seen);
  camera.lookAt(look);
}
/** Keep the walker in the part of the screen that no panel covers. */
function frameView(): void {
  const { left, right, top, bottom } = lab.insets(), w = innerWidth, h = innerHeight;
  camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
}

function go(id: string): void {
  const s = STATIONS.find((x) => x.id === id);
  if (!s) return;
  yard.walker.teleport([...s.feet]);
  yaw = s.yaw;
  pitch = 0.42;
  look.set(s.feet[0], 1.25, s.feet[2]);
  seen = far;
}

// ---- Throwing: at what the pointer is on.
const ray = new THREE.Raycaster(), pointer = new THREE.Vector2();
function throwAt(x: number, y: number): void {
  camera.updateMatrixWorld();
  ray.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  const { origin, direction } = ray.ray, hit = world.raycast(origin, direction, 80, { exclude: yard.walker.body });
  const from = yard.walker.position.clone(), target = hit ? hit.point.clone() : origin.clone().addScaledVector(direction, 40);
  const flat = target.clone().sub(from).setY(0);
  if (flat.lengthSq() < 0.01) return;
  from.addScaledVector(flat.normalize(), 0.75);
  from.y += 1.5;
  // Aimed a little high, so that it falls onto the spot.
  const speed = 19, t = target.distanceTo(from) / speed;
  yard.throwBall(from, target.sub(from).divideScalar(Math.max(t, 0.05)).add(new THREE.Vector3(0, 4.9 * t, 0)));
}
const throwAhead = (): void => throwAt((lab.insets().left + innerWidth - lab.insets().right) / 2, innerHeight * 0.44);
const save = (): void => {
  saved = { state: world.snapshot(), look: painter.save(), thrown: [...yard.thrown], passed };
  say('Moment saved');
};
const back = (): void => {
  if (!saved) return say('Save a moment first');
  world.restore(saved.state);
  painter.restore(saved.look);
  yard.thrown = [...saved.thrown];
  passed = saved.passed;
  flash = 0;
};
const release = (): void => void yard.release();
const blast = (): void => {
  boom = 1;
  bubble.position.copy(yard.walker.position).setY(yard.walker.position.y + 0.4);
  yard.blast(bubble.position);
};
const jump = (): void => void (yard.walker.grounded && yard.walker.jump(5.2));

const lab = createLab('physics', [
  {
    kind: 'select', id: 'solver', label: 'Solver', value: 'builtin', options: [{ value: 'builtin', label: 'Built-in' }, { value: 'rapier', label: 'Rapier (WebAssembly, downloaded now)' }],
    onChange: (v) => { if (v !== wanted) void start(v); },
  },
  { kind: 'toggle', id: 'debug', label: 'Debug view: shapes, joints, contacts', value: false, hotkey: 'KeyG', onChange: (v) => { showDebug = v; } },
  { kind: 'buttons', label: 'Do something', buttons: [
    { id: 'throw', label: 'Throw a ball', hotkey: 'KeyF', onClick: throwAhead }, { id: 'blast', label: 'Blast', hotkey: 'KeyE', onClick: blast }, { id: 'release', label: 'Let the wrecking ball go', hotkey: 'KeyB', onClick: release },
    { id: 'save', label: 'Save this moment', hotkey: 'KeyK', onClick: save }, { id: 'back', label: 'Go back to it', hotkey: 'KeyL', onClick: back },
    { id: 'rebuild', label: 'Build it again', hotkey: 'KeyR', onClick: () => void start(solver) },
  ] },
  { kind: 'buttons', label: 'Go to', buttons: STATIONS.map((s, i) => ({ id: s.id, label: s.label, hotkey: `Digit${i + 1}`, onClick: () => go(s.id) })) },
  { kind: 'section', label: 'World' },
  { kind: 'slider', id: 'speed', label: 'Time', min: 0.05, max: 1, step: 0.05, value: 1, unit: '×', onInput: (v) => { speed = v; } },
  { kind: 'slider', id: 'waves', label: 'Waves', min: 0, max: 0.4, step: 0.02, value: 0.16, unit: ' m', onInput: (v) => { waves.size = v; } },
], { tier });
lab.setBackend(info.backendName);
await start('builtin');

// ---- Input: keys, a stick and buttons on touch screens, drag to look, tap to throw.
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.code !== 'Space') return;
  keys.add(e.code);
  if (e.code !== 'Space') return;
  e.preventDefault();
  if (!e.repeat) jump();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const touch = new TouchControls([{ id: 'jump', label: 'Jump', accent: true, onPress: jump }, { id: 'throw', label: 'Throw', onPress: throwAhead }, { id: 'blast', label: 'Blast', onPress: blast }]);
const fingers = new Map<number, { x: number; y: number; far: number }>();
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0 });
  // Two fingers zoom. Neither of them throws when it is lifted.
  if (fingers.size > 1) for (const f of fingers.values()) f.far = Infinity;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const dx = e.clientX - f.x, dy = e.clientY - f.y, other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = Math.min(26, Math.max(3.5, (far * was) / now));
  } else {
    yaw -= dx * 0.0058;
    pitch = Math.min(1.35, Math.max(0.05, pitch + dy * 0.0046));
  }
  f.far += Math.abs(dx) + Math.abs(dy);
  f.x = e.clientX;
  f.y = e.clientY;
});
const lift = (e: PointerEvent): void => {
  const f = fingers.get(e.pointerId);
  fingers.delete(e.pointerId);
  if (f && f.far < 8 && e.type === 'pointerup') throwAt(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  far = Math.min(26, Math.max(3.5, far * Math.exp(e.deltaY * 0.0011)));
}, { passive: false });

function walk(): void {
  const on = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
  let x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + touch.state.moveX, z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') - touch.state.moveY;
  const l = Math.hypot(x, z), pace = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.2 : 3.8;
  if (l > 1) {
    x /= l;
    z /= l;
  }
  const s = Math.sin(yaw), c = Math.cos(yaw);
  yard.walker.walk((x * c + z * s) * pace, (z * c - x * s) * pace);
}

const turned = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), AHEAD = new THREE.Vector3(0, 0, 1), aim = new THREE.Vector3(), put = new THREE.Vector3();
function casts(t: number): void {
  const from = turret.position.set(...yard.scanner), a = t * 0.55;
  aim.set(Math.sin(a), -0.045, Math.cos(a)).normalize();
  turret.quaternion.setFromUnitVectors(AHEAD, aim);
  const hit = world.raycast(from, aim, 13);
  beam.position.copy(from);
  beam.quaternion.copy(turret.quaternion);
  beam.scale.z = hit ? hit.distance : 13;
  spot.visible = !!hit;
  if (hit) {
    spot.position.copy(hit.point).addScaledVector(hit.normal, 0.012);
    spot.quaternion.setFromUnitVectors(AHEAD, hit.normal);
  }
  put.set(yard.crane[0] + 1.75 * Math.sin(t * 0.45), yard.crane[1] - 0.1, yard.crane[2]);
  turned.setFromAxisAngle(UP, t * 0.3);
  const land = world.castShape(CARGO, put, turned, [0, -1, 0], 6);
  carrier.position.copy(put);
  carrier.quaternion.copy(turned);
  cargo.quaternion.copy(turned);
  cargo.position.copy(put).setY(put.y - (land ? land.distance : 6));
  drop.position.copy(put);
  drop.scale.y = Math.max(0.01, put.y - cargo.position.y);
}

const feet = new THREE.Vector3();
let frames = 0, fps = 60, last = measuring ? 0 : performance.now(), told = 0;
function update(dt: number): void {
  walk();
  const t0 = performance.now(), n = world.step(dt * speed);
  // The first steps still compile, and say nothing about the rest.
  if (n && world.tick > 30) cost += ((performance.now() - t0) / n - cost) * (cost ? 0.05 : 1);
  if (yard.walker.position.y < -12) go('sensor');
  yard.walker.pose(feet);
  const v = yard.walker.velocity;
  explorer.update(feet, v.x, v.z, yard.walker.grounded, dt * speed);
  painter.update();
  pool.time.value = world.time - (1 - world.alpha) * world.fixedStep;
  pool.size.value = waves.size;
  inside = world.inside(yard.gate).length;
  flash = Math.max(inside ? 0.7 : 0, flash - dt * 1.6);
  gate.lit.value = flash;
  casts(world.time);
  boom = Math.max(0, boom - dt * 2.4);
  bubble.visible = boom > 0;
  bubble.scale.setScalar(Math.max(0.01, 1 - boom * boom));
  bubble.material.opacity = 0.3 * boom;
  debug.object.visible = showDebug;
  if (showDebug) debug.update();
  view(dt, feet);
}
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
  last = now;
  fps += (1 / dt - fps) * 0.05;
  frames++;
  update(dt);
  frameView();
  renderer.info.reset();
  renderer.render(scene, camera);
  if (now - told < 250) return;
  told = now;
  if (now > noted) note = '';
  const s = world.stats();
  lab.setStats(note || `${fps.toFixed(0)} fps · ${solver === 'rapier' ? 'Rapier' : 'Built-in'} ${cost.toFixed(1)} ms a step · ${s.awake}/${s.bodies} awake · ${s.contacts} contacts · gate ${inside ? 'on' : 'off'}, ${passed} passed`);
}

// ---- Everything is seen once before the first frame, so nothing compiles later.
await load.step('shaders');
renderer.info.autoReset = false;
update(1 / 60);
debug.update();
debug.object.visible = spot.visible = bubble.visible = true;
await renderer.compileAsync(scene, camera);
debug.object.visible = false;
lab.apply();
go(new URLSearchParams(location.search).get('at') ?? 'sensor');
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, solver, note, passed, inside, tick: world.tick, ...world.stats() }),
  get world() { return world; },
  lab, go, walker: () => yard.walker.position.toArray(), look: (y: number, p: number, d: number) => { yaw = y; pitch = p; far = seen = d; },
};
