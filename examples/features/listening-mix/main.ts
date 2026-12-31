import { measuring, meter } from '../compare/measure';
/**
 * Feature page: a mix that listens and ears that can be hurt (`ListeningMix`, `Ears`, `fresnel-engine/experimental`). A street with a hundred
 * sounds and one errand's worth of things to notice: a phone that rings, a parcel that ticks, a drone, glass on a roof, a
 * car from behind. Switch the mix off to hear the same street as a plain game has it. A ring on the screen shows from where what
 * matters comes.
 * URL: `?before=1`, `?outlet=phone|headphones|speakers`, `?go=0` (stand still), `?ring=0`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { float, floor, fract, mix as blend, mx_noise_float, normalWorld, positionWorld, sin, step, vec3 } from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, SoundSpace, suspendWhenHidden, tierFromUrlOrDevice, TouchControls, type SoundWalls } from '../../../src/index';
import { Ears, ListeningMix, OutletStage, SoundRing, type EarPlace, type HeardSound, type Outlet } from '../../../src/audio/listening';
import { STAGE, startLoading } from '../loading';
import { Explorer } from '../physics/look';
import { createLab } from '../shell';
import { prepareStreet, streetSound, type StreetSound } from './sounds';

const load = startLoading('listening-mix', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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

// ---- The street runs north; houses on both sides with gaps between them.
await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400), LONG = 70, KERB = 6, FRONT = 10.5;
let seed = 5;
const r = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const matt = (color: number, roughness = 0.9): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness });
const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene): THREE.Mesh => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
const road = matt(0x4a4c50), walk = matt(0x9a958c), grain = mx_noise_float(positionWorld.mul(2.2)).mul(0.07).add(1);
road.colorNode = blend(vec3(0.075, 0.078, 0.085), vec3(0.7, 0.66, 0.5), step(positionWorld.x.abs(), 0.09).mul(step(fract(positionWorld.z.div(5)), 0.5))).mul(grain);
walk.colorNode = vec3(0.34, 0.32, 0.29).mul(blend(0.8, 1, step(0.03, fract(positionWorld.z.div(1.6))))).mul(grain);
add(new THREE.BoxGeometry(400, 0.1, 400), matt(0x6f7462), 0, -0.12, 0);
add(new THREE.BoxGeometry(KERB * 2, 0.1, 240), road, 0, -0.05, 0);
for (const s of [-1, 1]) add(new THREE.BoxGeometry(FRONT - KERB + 3, 0.16, 240), walk, s * (KERB + (FRONT - KERB + 3) / 2), 0, 0);
interface House { x: number; z: number; w: number; d: number; h: number }
const houses: House[] = [], COLOURS = [0xb5654a, 0xc9b48c, 0x7f8fa0, 0xa9886a, 0x8c9a7c, 0xb98f8f];
for (const side of [-1, 1]) for (let z = -96; z < 100; z += 17 + (side > 0 ? 1.5 : 0)) houses.push({ x: side * (FRONT + 6), z, w: 12, d: 13.4, h: 7 + Math.floor(r() * 4) * 3 });
houses.forEach((h, i) => {
  const m = matt(COLOURS[(i * 5 + 2) % COLOURS.length]), face = normalWorld.x.abs().greaterThan(0.5).select(positionWorld.z, positionWorld.x), up = positionWorld.y, col = fract(face.div(2.2)), row = fract(up.div(3)), wall = step(normalWorld.y, 0.5);
  const pane = step(0.27, col).mul(step(col, 0.73)).mul(step(0.3, row)).mul(step(row, 0.8)).mul(wall), base = new THREE.Color(COLOURS[(i * 5 + 2) % COLOURS.length]), lit = step(0.72, fract(sin(floor(face.div(2.2)).mul(12.9).add(floor(up.div(3)).mul(78.2))).mul(4375.5)));
  m.colorNode = blend(vec3(base.r, base.g, base.b).mul(grain), vec3(0.05, 0.07, 0.09), pane);
  m.emissiveNode = vec3(1, 0.68, 0.34).mul(pane).mul(lit).mul(0.5);
  m.roughnessNode = blend(float(0.9), float(0.2), pane);
  add(new THREE.BoxGeometry(h.w, h.h, h.d), m, h.x, h.h / 2, h.z);
});
const walls: SoundWalls = { blocked: (ax, ay, az, bx, by, bz) => houses.some((h) => {
  let a = 0, b = 1;
  for (const [p, q, lo, hi] of [[ax, bx, h.x - h.w / 2, h.x + h.w / 2], [ay, by, 0, h.h], [az, bz, h.z - h.d / 2, h.z + h.d / 2]] as const) {
    const d = q - p;
    if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) return false; continue; }
    const u = (lo - p) / d, v = (hi - p) / d;
    a = Math.max(a, Math.min(u, v)); b = Math.min(b, Math.max(u, v));
  }
  return a < b;
}) };
const sky = new THREE.HemisphereLight(0xb9c6dc, 0x5c5246, 1.25), sun = new THREE.DirectionalLight(0xffc48c, 3.1);
sun.position.set(26, 34, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 120 });
sun.shadow.normalBias = 0.07;
scene.add(sky, sun, sun.target);
scene.background = new THREE.Color(0xc4b7ac);
scene.fog = new THREE.Fog(0xc4b7ac, 50, 170);

// ---- A hundred sounds: what makes them, how loud a metre or three off, and how much one should mind.
interface Thing { kind: StreetSound; x: number; y: number; z: number; loud: number; near: number; rate: number; mesh?: THREE.Object3D; vz?: number; about?: string; matters?: number }
const things: Thing[] = [], glow = (c: number): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color: c, emissive: c, emissiveIntensity: 0.9 });
const metal = matt(0x8a9096, 0.4), dark = matt(0x2c3036, 0.6), side = (i: number): number => (i % 2 ? 1 : -1), along = (i: number, n: number): number => -LONG + ((i + 0.5) / n) * LONG * 2 + (r() - 0.5) * 6;
const person = (c: number): THREE.Group => { const g = new THREE.Group(); add(new THREE.CapsuleGeometry(0.2, 0.62, 4, 10), matt(c), 0, 1.05, 0, g); add(new THREE.SphereGeometry(0.135, 14, 10), matt(0xc99a7a), 0, 1.62, 0, g); for (const s of [-1, 1]) add(new THREE.CapsuleGeometry(0.085, 0.6, 3, 8), dark, s * 0.1, 0.42, 0, g); scene.add(g); return g; };
const auto = (c: number): THREE.Group => { const g = new THREE.Group(), glass = matt(0x1c252d, 0.15); add(new THREE.BoxGeometry(1.8, 0.62, 4.3), matt(c, 0.35), 0, 0.62, 0, g); add(new THREE.BoxGeometry(1.55, 0.56, 2.2), glass, 0, 1.15, -0.15, g); for (const x of [-0.85, 0.85]) for (const z of [-1.35, 1.35]) add(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2), dark, x, 0.33, z, g); scene.add(g); return g; };
const SHIRTS = [0x3a6f96, 0x9a4a3a, 0x4c6b4a, 0x6b5a80, 0xa08a4a, 0x444a58];
for (let i = 0; i < 26; i++) things.push({ kind: 'steps', x: side(i) * (7.2 + r() * 2.6), y: 0.1, z: along(i, 26), loud: 56, near: 2, rate: 0.9 + r() * 0.25, vz: side(Math.floor(i / 2)) * (1.1 + r() * 0.5), mesh: person(SHIRTS[i % 6]) });
for (let i = 0; i < 9; i++) { const vz = side(i) * (7 + r() * 4), mesh = auto([0x9c2f2a, 0xd8d8d2, 0x27455f, 0x30343a, 0xc99a3a][i % 5]); if (vz > 0) mesh.rotation.y = 0; things.push({ kind: 'engine', x: side(i) * 2.6, y: 0.6, z: along(i, 9), loud: 71, near: 4, rate: 0.9 + r() * 0.5, vz, mesh }, { kind: 'tyres', x: side(i) * 2.6, y: 0.2, z: along(i, 9), loud: 70, near: 4, rate: 0.9 + r() * 0.2, vz }); things[things.length - 1].z = things[things.length - 2].z; }
for (let i = 0; i < 14; i++) { const x = side(i) * (FRONT - 0.3), y = 3.2 + Math.floor(r() * 2) * 3, z = along(i, 14); things.push({ kind: 'fan', x, y, z, loud: 57, near: 2, rate: 0.8 + r() * 0.5, mesh: add(new THREE.BoxGeometry(0.6, 0.7, 1), metal, x, y, z) }); }
for (let i = 0; i < 9; i++) { const x = side(i) * (FRONT - 0.15), z = along(i, 9), c = [0xff4f6a, 0x4fd0ff, 0xffb040][i % 3]; things.push({ kind: 'neon', x, y: 2.9, z, loud: 47, near: 1.5, rate: 1 + r() * 0.04, mesh: add(new THREE.BoxGeometry(0.1, 0.5, 2.4), glow(c), x, 2.9, z) }); }
for (let i = 0; i < 10; i++) things.push({ kind: 'bird', x: side(i) * (FRONT + r() * 3), y: 8 + r() * 7, z: along(i, 10), loud: 63, near: 3, rate: 0.85 + r() * 0.4 });
for (let i = 0; i < 6; i++) { const x = side(i) * (FRONT - 0.4), z = along(i, 6); things.push({ kind: 'tune', x, y: 2, z, loud: 66, near: 2.5, rate: [1, 1.12, 0.89, 1.26, 0.94, 1.06][i], mesh: add(new THREE.BoxGeometry(0.5, 0.4, 0.8), glow(0x6a5bd0), x, 2, z) }); }
for (let i = 0; i < 6; i++) { const x = side(i + 1) * (FRONT - 0.5), z = along(i, 6) + 4; things.push({ kind: 'chime', x, y: 2.6, z, loud: 58, near: 2, rate: 0.9 + r() * 0.3 }); }
for (let i = 0; i < 4; i++) { const x = side(i) * (KERB + 0.9), z = along(i, 4) + 6; things.push({ kind: 'generator', x, y: 0.5, z, loud: 72, near: 2.5, rate: 0.95 + r() * 0.12, mesh: add(new THREE.BoxGeometry(0.8, 0.9, 1.3), matt(0xc28a2a, 0.5), x, 0.55, z) }); }
for (let i = 0; i < 2; i++) { const z = [-34, 30][i]; things.push({ kind: 'hammer', x: side(i) * 5, y: 0.3, z, loud: 88, near: 3, rate: 1 + i * 0.07, mesh: person(0xe07a1c) }); for (const d of [-1.5, 1.5]) add(new THREE.ConeGeometry(0.2, 0.6, 12), matt(0xe8641c), side(i) * 5, 0.35, z + d); things[things.length - 1].mesh!.position.set(side(i) * 5, 0, z); }
for (let i = 0; i < 3; i++) { const x = side(i + 1) * 8.6, z = [-52, 4, 50][i]; things.push({ kind: 'fountain', x, y: 0.7, z, loud: 66, near: 2.5, rate: 0.95 + r() * 0.1, mesh: add(new THREE.CylinderGeometry(0.9, 1, 0.6, 24), matt(0x8f9aa2, 0.3), x, 0.35, z) }); }
// What one should notice, one after the other.
interface Cue extends Thing { at: number; long: number; name: string }
const booth = add(new THREE.BoxGeometry(0.9, 2.3, 0.9), glow(0x8a1f1c), 0, 1.2, 0), parcel = add(new THREE.BoxGeometry(0.5, 0.35, 0.4), matt(0xb98a55), 0, 0.27, 0), fob = add(new THREE.SphereGeometry(0.09, 12, 8), glow(0x54ff9a), 0, 0.2, 0), drone = new THREE.Group(), racer = auto(0xf0c21a);
add(new THREE.BoxGeometry(0.4, 0.14, 0.4), dark, 0, 0, 0, drone);
for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.CylinderGeometry(0.22, 0.22, 0.02, 16), metal, x * 0.35, 0.08, z * 0.35, drone);
scene.add(drone);
const CUES: Cue[] = [
  { name: 'A phone rings', kind: 'phone', about: 'phone', at: 5, long: 9, x: 7.4, y: 1.4, z: -14, loud: 63, near: 2, rate: 1, matters: 0.85, mesh: booth },
  { name: 'A parcel ticks', kind: 'ticking', about: 'ticking', at: 16, long: 9, x: -8.8, y: 0.3, z: -9, loud: 50, near: 1.5, rate: 1, matters: 0.9, mesh: parcel },
  { name: 'Glass on a roof', kind: 'glass', about: 'glass', at: 27, long: 2, x: 12, y: 10, z: 9, loud: 72, near: 3, rate: 1, matters: 0.8 },
  { name: 'A drone overhead', kind: 'drone', about: 'drone', at: 31, long: 9, x: 0, y: 9, z: -20, loud: 64, near: 3, rate: 1, matters: 0.7, vz: 4.5, mesh: drone },
  { name: 'A car from behind', kind: 'engine', about: 'car', at: 42, long: 5, x: 1.6, y: 0.6, z: 60, loud: 84, near: 4, rate: 2, matters: 1, vz: -24, mesh: racer },
  { name: 'A lost key beeps', kind: 'beeps', about: 'beeps', at: 49, long: 9, x: -6.8, y: 0.2, z: 0, loud: 54, near: 1.5, rate: 1, matters: 0.8, mesh: fob },
];
const ROUND = 60, STARTS = things.map((t) => t.z);
for (const c of CUES) if (c.mesh) c.mesh.visible = false;

// ---- Sound: the space, the ears, the mixer's last stage.
let audio: AudioContext | null = null, sound: Stage | null = null, before = query.has('before'), outlet = (query.get('outlet') as Outlet | null) ?? (small ? 'phone' : 'speakers'), going = query.get('go') !== '0', place: EarPlace = 'open', ringing = true;
interface Stage { space: SoundSpace; mix: ListeningMix; ears: Ears; last: OutletStage; loops: HeardSound[]; cues: (HeardSound | null)[]; begun: number }
function stage(ctx: BaseAudioContext, to: AudioNode): Stage {
  const last = new OutletStage(ctx, to, outlet), ears = new Ears(ctx, last.input), voices = small ? 14 : 26;
  const space = new SoundSpace(ctx, ears.input, { voices: voices + 4, loops: voices + 4, walls, rays: 3, echo: 'none', binaural: outlet === 'headphones' && !small }), mix = new ListeningMix(space, { voices, outlet });
  mix.listens = !before;
  mix.onLoud = (level, at) => { if (!before) ears.hit(level, at); };
  const loops = things.map((t) => mix.add({ buffer: streetSound(ctx, t.kind), x: t.x, y: t.y, z: t.z, loud: t.loud, near: t.near, far: 110, rate: t.rate, loop: true, matters: t.matters, about: t.about }));
  return { space, mix, ears, last, loops, cues: CUES.map(() => null), begun: 0 };
}
/** Headphones are settled when the space is made. */
function make(): void {
  if (!audio) return;
  sound?.mix.dispose();
  const old = sound;
  if (old) setTimeout(() => { old.ears.dispose(); old.last.dispose(); }, 300);
  sound = stage(audio, audio.destination);
  sound.ears.place = place;
}
function begin(): void {
  if (audio) return;
  const c = (audio = new AudioContext());
  suspendWhenHidden(c);
  void c.resume().catch(() => {});
  void prepareStreet(c).then(make);
}
for (const type of ['pointerup', 'keydown', 'touchend'] as const) addEventListener(type, begin, { capture: true, once: true });

// ---- You.
const me = { x: 0.6, z: 34, vx: 0, vz: 0, out: false }, feet = new THREE.Vector3(), aim = new THREE.Vector3(0.6, 1.4, 34), eye = new THREE.Vector3(), explorer = new Explorer(), ring = new SoundRing();
let yaw = 0, pitch = 0.2, far = 9, clock = 0, showRing = query.get('ring') !== '0';
scene.add(explorer.root);
const booms: { m: THREE.Mesh; t: number }[] = [];
function blast(off: number, s: Stage | null = sound): void {
  const a = yaw + 0.7, x = me.x - Math.sin(a) * off, z = me.z - Math.cos(a) * off, m = add(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicNodeMaterial({ color: 0xffb35c, transparent: true, depthWrite: false }), x, 1.2, z);
  m.castShadow = m.receiveShadow = false;
  booms.push({ m, t: 0 });
  if (s) s.mix.add({ buffer: streetSound(s.space.context, 'blast'), x, y: 1, z, loud: 146, near: 3, far: 900, matters: 1, about: 'blast', muffle: 0.3 });
}
const lab = createLab('listening-mix', [
  { kind: 'toggle', id: 'after', label: 'The mix that listens (off: each as loud as its distance says)', value: !before, hotkey: 'KeyT', onChange: (v) => { before = !v; if (sound) sound.mix.listens = v; } },
  { kind: 'select', id: 'outlet', label: 'Made for', value: outlet, options: [{ value: 'phone', label: "A phone's speaker" }, { value: 'headphones', label: 'Headphones' }, { value: 'speakers', label: 'Big speakers' }], onChange: (v) => { outlet = v as Outlet; make(); } },
  { kind: 'buttons', label: 'Loud', buttons: [{ id: 'near', label: 'Blast close by', hotkey: 'KeyB', onClick: () => blast(9) }, { id: 'far', label: 'Blast far off', hotkey: 'KeyN', onClick: () => blast(160) }] },
  { kind: 'select', id: 'place', label: 'Where the ears are', value: place, options: [{ value: 'open', label: 'In the open' }, { value: 'water', label: 'Under water' }, { value: 'helmet', label: 'In a helmet' }, { value: 'car', label: 'In a car' }], onChange: (v) => { place = v as EarPlace; if (sound) sound.ears.place = place; } },
  { kind: 'toggle', id: 'ring', label: 'A ring shows from where it comes', value: showRing, hotkey: 'KeyR', onChange: (v) => { showRing = v; if (!v) ring.draw([]); } },
  { kind: 'toggle', id: 'ringing', label: 'Ears ring after a blast', value: true, onChange: (v) => { ringing = v; } },
  { kind: 'toggle', id: 'going', label: 'Walk by itself', value: going, hotkey: 'KeyP', onChange: (v) => { going = v; } },
], { tier });
lab.setBackend(info.backendName);

const keys = new Set<string>();
addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const touch = new TouchControls([{ id: 'blast', label: 'Blast', onPress: () => blast(9) }]), fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) { const was = Math.hypot(f.x - other.x, f.y - other.y), is = Math.hypot(e.clientX - other.x, e.clientY - other.y); if (was > 1 && is > 1) far = Math.min(40, Math.max(3, (far * was) / is)); }
  else { yaw -= (e.clientX - f.x) * 0.0058; pitch = Math.min(1.35, Math.max(-0.05, pitch + (e.clientY - f.y) * 0.0046)); }
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => { fingers.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(40, Math.max(3, far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });

function walkOn(dt: number): void {
  const on = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
  const x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + touch.state.moveX, z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') - touch.state.moveY, l = Math.max(1, Math.hypot(x, z)), s = Math.sin(yaw), c = Math.cos(yaw), k = 1 - Math.exp(-9 * dt);
  let wx = ((x * c + z * s) / l) * 3, wz = ((z * c - x * s) / l) * 3;
  if (!x && !z && going) { wz = me.out ? 1.15 : -1.15; wx = (-7.8 * (me.out ? 1 : -1) - me.x) * 0.3; if (me.z < -34) me.out = true; if (me.z > 34) me.out = false; }
  me.vx += (wx - me.vx) * k;
  me.vz += (wz - me.vz) * k;
  me.x = Math.min(FRONT - 0.6, Math.max(0.6 - FRONT, me.x + me.vx * dt));
  me.z = Math.min(LONG, Math.max(-LONG, me.z + me.vz * dt));
}

let script = 0;
/** Time goes on for the things and what is heard of them; without a picture it can be asked for by an offline context. */
function hear(s: Stage, dt: number, time: number): void {
  const { ear } = s.space;
  Object.assign(ear, { x: me.x, y: 1.6, z: me.z, vx: me.vx, vz: me.vz, dirX: -Math.sin(yaw), dirZ: -Math.cos(yaw), ease: 0.1, behind: 0.6 });
  s.loops.forEach((h, i) => { if (things[i].vz) h.z = things[i].z; });
  CUES.forEach((c, i) => {
    const t = time % ROUND, on = t >= c.at && t < c.at + c.long, h = s.cues[i];
    if (on && !h) s.cues[i] = s.mix.add({ buffer: streetSound(s.space.context, c.kind), x: c.x, y: c.y, z: c.z, loud: c.loud, near: c.near, far: 140, rate: c.rate, loop: c.kind !== 'glass', matters: c.matters, about: c.about });
    else if (on && h) { h.z = c.z; h.x = c.x; }
    else if (h) { h.stop(); s.cues[i] = null; }
  });
  s.ears.ringing = ringing ? 1 : 0;
  s.mix.step(dt);
  s.ears.step(dt);
  s.space.frame(dt);
}
function move(dt: number, time: number): void {
  for (const t of things) {
    if (t.vz) { t.z += t.vz * dt; if (Math.abs(t.z) > LONG + 8) t.z -= Math.sign(t.z) * (LONG + 8) * 2; }
    if (t.mesh && t.vz) { t.mesh.position.set(t.x, t.kind === 'steps' ? 0.08 + Math.abs(Math.sin(t.z * 4)) * 0.04 : 0, t.z); t.mesh.rotation.y = t.vz > 0 ? Math.PI : 0; }
  }
  for (const c of CUES) {
    const t = (time % ROUND) - c.at, on = t >= 0 && t < c.long;
    if (c.vz) { if (!on) c.z = me.z + (c.kind === 'drone' ? -18 : 55); else c.z += c.vz * dt; }
    if (!c.mesh) continue;
    c.mesh.visible = on;
    c.mesh.position.set(c.x, c.kind === 'phone' ? 1.2 : c.kind === 'engine' ? 0 : c.y, c.z);
  }
}
function update(dt: number): void {
  clock += dt;
  walkOn(dt);
  move(dt, clock);
  if (sound) { const t0 = performance.now(); hear(sound, dt, clock); script += (performance.now() - t0 - script) * 0.03; if (showRing) { const { left, right, top, bottom } = lab.insets(); ring.middle.x = 0.5 + (left - right) / 2 / innerWidth; ring.middle.y = 0.5 + (top - bottom) / 2 / innerHeight; ring.draw(sound.mix.signs()); } }
  explorer.update(feet.set(me.x, 0.08, me.z), me.vx, me.vz, true, dt);
  aim.lerp(eye.set(me.x, 1.5, me.z), 1 - Math.exp(-8 * dt));
  camera.position.copy(aim).addScaledVector(eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), far);
  camera.lookAt(aim);
  sun.target.position.set(0, 0, me.z);
  sun.position.set(26, 34, me.z + 22);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  for (let i = booms.length - 1; i >= 0; i--) {
    const b = booms[i];
    b.t += dt;
    b.m.scale.setScalar(0.4 + 5.5 * (1 - Math.exp(-b.t * 9)));
    (b.m.material as THREE.MeshBasicNodeMaterial).opacity = Math.max(0, 1 - b.t / 0.7);
    if (b.t > 0.7) { b.m.removeFromParent(); b.m.geometry.dispose(); (b.m.material as THREE.Material).dispose(); booms.splice(i, 1); }
  }
}
const noticing = (): string => { const t = clock % ROUND, c = CUES.find((q) => t >= q.at && t < q.at + q.long); return c ? c.name.toLowerCase() : 'nothing to mind'; };

await load.step('shaders');
renderer.info.autoReset = false;
lab.apply();
for (const b of CUES) if (b.mesh) b.mesh.visible = true;
update(1 / 60);
for (const b of CUES) if (b.mesh) b.mesh.visible = true;
await renderer.compileAsync(scene, camera);
bindViewportResize(canvas, (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); });
let frames = 0, last = measuring ? 0 : performance.now(), told = 0;
function each(t: number): void {
  if (!measuring) requestAnimationFrame(each);
  const dt = Math.min(0.1, Math.max(0.001, (t - last) / 1000));
  last = t;
  frames++;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (t - told < 250) return;
  told = t;
  lab.setStats(!audio ? `${things.length + 1} sounds · tap or press a key to hear them` : `${noticing()} · ${sound?.mix.sounds.length ?? 0} sounds, ${sound?.mix.playing ?? 0} heard · window up to ${(sound?.mix.window.top ?? 0).toFixed(0)} dB · ${script.toFixed(2)} ms`);
}
if (measuring) meter({ renderer })!(each);
else requestAnimationFrame(each);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, sound: audio?.state ?? 'none', sounds: sound?.mix.sounds.length ?? 0, playing: sound?.mix.playing ?? 0, signs: sound?.mix.signs().map((s) => s.about) ?? [], hurt: sound?.ears.hurt ?? 0, script }),
  stage, hear, move, reset: () => { things.forEach((t, i) => { t.z = STARTS[i]; }); }, prepareStreet, blast, CUES, me, begin, sound: () => sound, at: (t: number) => { clock = t; }, set: (o: { before?: boolean; outlet?: Outlet }) => { before = o.before ?? before; outlet = o.outlet ?? outlet; },
};
