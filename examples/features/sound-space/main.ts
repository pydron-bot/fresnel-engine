import { measuring, meter } from '../compare/measure';
/**
 * Feature page: sounds in a place (`SoundSpace`, `WideSound`, played by `SoundKit`). Walk round a small square: a bar
 * with one door, a fire behind a house, a siren that drives by, a coast along one side and an alley that echoes. A line
 * runs from you to each sound: bright where it is clear, dim where a wall is in the way, gone where nothing is heard.
 * URL: `?at=bar` (a place's id), `?space=0`, `?walls=0`, `?headphones=1`, `?echo=`, `?hall=1`, `?voices=`, `?heli=0`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { mx_noise_float, positionWorld, time, vec3 } from 'three/tsl';
import { backendFromUrl, bindViewportResize, CollisionWorld, gpu, parseSoundPack, SoundKit, suspendWhenHidden, tierFromUrlOrDevice, TouchControls, WideSound, type PlayOptions, type SoundSpec } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { Explorer, light, signs } from '../physics/look';
import { createLab } from '../shell';

const load = startLoading('sound-space', [STAGE.renderer, { ...STAGE.assets, label: 'Downloading the sounds' }, STAGE.scene, STAGE.shaders]);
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

// ---- The sounds: recordings that Curbside has.
await load.step('assets');
const SPECS: Record<string, SoundSpec> = {
  bar_music: { gain: 1.2, near: 5, far: 60 }, fire: { gain: 1.5, near: 4, far: 45 }, siren_police: { gain: 0.8, near: 9, far: 160 }, heli: { gain: 0.9, near: 14, far: 150 },
  sea: { gain: 1.4 }, step: { gain: 0.35, vary: 0.1 }, horn: { gain: 0.9, near: 9, far: 120 },
};
const packs: Promise<ArrayBuffer>[] = ['sfx', 'ambient'].map(async (name) => {
  const r = await fetch(`../../assets/curbside/${name}.pack`);
  if (!r.ok) throw new Error(`${name}.pack: ${r.status}`);
  return r.arrayBuffer();
});
const stopCounting = load.trackDownloads('assets'), sounds = new Map((await Promise.all(packs)).flatMap((p) => [...parseSoundPack(p)]));
stopCounting();

// ---- The square: what you walk into is also what muffles.
await load.step('scene');
const COAST = -30, ROAD = 31, WALL = 3.4;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 700), solid = new CollisionWorld(16);
light(scene, renderer, small ? 1024 : 2048);
const matt = (color: number, roughness = 0.85): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness });
const cube = new THREE.BoxGeometry(1, 1, 1);
function box(x: number, z: number, w: number, d: number, h: number, material: THREE.Material, y = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(cube, material);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
function wall(x: number, z: number, w: number, d: number, material: THREE.Material, h = WALL): void {
  solid.addBoxCenter(`w${x},${z}`, x, z, w, d, 'solid', h, 0);
  box(x, z, w, d, h, material);
}
const plaster = matt(0xd9c7a8), brick = matt(0xa5563c), teal = matt(0x2b7a78), dark = matt(0x27313a, 0.6);
const paving = matt(0x9aa08f);
paving.colorNode = vec3(0.36, 0.38, 0.33).mul(mx_noise_float(positionWorld.mul(1.3)).mul(0.07).add(mx_noise_float(positionWorld.mul(7)).mul(0.05)).add(1));
const sand = matt(0xd8bd8a), asphalt = matt(0x34383d), paint = matt(0xf2ead2);
for (const [x, z, w, d, m, y] of [[14, 0, 80, 140, paving, 0], [COAST + 1, 0, 6, 140, sand, -0.02], [ROAD, 0, 9, 140, asphalt, 0.01]] as const) box(x, z, w, d, 0.4, m, y - 0.4).castShadow = false;
const sea = matt(0x1f6f8b, 0.18);
sea.colorNode = vec3(0.05, 0.27, 0.36).mul(mx_noise_float(vec3(positionWorld.x.mul(0.35).add(time.mul(0.5)), positionWorld.z.mul(0.12), time.mul(0.3))).mul(0.35).add(1));
box(COAST - 82, 0, 160, 200, 0.2, sea, -0.45).castShadow = false;
for (let z = -66; z < 70; z += 6) box(ROAD, z, 0.18, 2.6, 0.02, paint, 0.01).castShadow = false;
// The bar: four walls and a door to the south.
const BAR = [-10, -11] as const;
wall(BAR[0], BAR[1] - 5, 11, 0.5, teal);
wall(BAR[0] - 5.25, BAR[1], 0.5, 10, teal);
wall(BAR[0] + 5.25, BAR[1], 0.5, 10, teal);
wall(BAR[0] - 3.4, BAR[1] + 5, 4.2, 0.5, teal);
wall(BAR[0] + 3.4, BAR[1] + 5, 4.2, 0.5, teal);
wall(BAR[0], BAR[1] - 3.2, 5, 0.9, dark, 1.1);
// Two houses, one with a fire behind it, and an alley.
wall(-9, 11, 10, 6, plaster, 4.4);
wall(16, -6, 7, 9, brick, 5);
wall(9.5, 17, 1, 22, brick, 5);
wall(15.5, 17, 1, 22, plaster, 5);

const FIRE = [-9, 18] as const, glowing = new THREE.MeshBasicNodeMaterial({ color: 0xff8a2a, toneMapped: false });
for (const a of [0, 1.05, 2.1]) box(FIRE[0], FIRE[1], 1.5, 0.2, 0.2, matt(0x4a3020)).rotation.y = a;
const flame = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.3, 12), glowing), speaker = box(BAR[0], BAR[1] - 3.2, 0.9, 0.5, 0.7, matt(0xef6a4c), 1.1);
flame.position.set(FIRE[0], 0.8, FIRE[1]);
scene.add(flame);
const police = new THREE.Group(), heli = new THREE.Group(), rotor = new THREE.Mesh(cube, dark);
const part = (to: THREE.Group, m: THREE.Material, w: number, h: number, d: number, y: number, z = 0, x = 0): THREE.Mesh => {
  const mesh = new THREE.Mesh(cube, m);
  mesh.scale.set(w, h, d);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  to.add(mesh);
  return mesh;
};
part(police, matt(0xe9edf0, 0.35), 1.9, 0.6, 4.5, 0.65);
part(police, dark, 1.6, 0.55, 2.2, 1.2, -0.2);
const lamps = [part(police, new THREE.MeshBasicNodeMaterial({ color: 0xff2a2a, toneMapped: false }), 0.6, 0.16, 0.3, 1.56, -0.2, -0.4), part(police, new THREE.MeshBasicNodeMaterial({ color: 0x3a6cff, toneMapped: false }), 0.6, 0.16, 0.3, 1.56, -0.2, 0.4)];
part(heli, matt(0xf0b030, 0.4), 1.6, 1.5, 3.4, 0);
part(heli, matt(0xf0b030, 0.4), 0.35, 0.35, 4, 0.2, -3.4);
rotor.scale.set(9, 0.06, 0.3);
rotor.position.y = 1.1;
heli.add(rotor);
const explorer = new Explorer();
scene.add(police, heli, explorer.root, signs([
  { text: 'Bar', at: [BAR[0] - 1.4, BAR[1] + 5.6], size: 1.2 }, { text: 'Fire', at: [FIRE[0] - 1.7, FIRE[1] + 1.6], size: 1.1 }, { text: 'Alley', at: [10.6, 29], size: 1.1 }, { text: 'Coast', at: [COAST + 5, 2], size: 1.2 }, { text: 'Siren', at: [21, 6], size: 1.2 },
]));

// ---- The kit. Headphones and the kind of echo are settled when it is made; the rest changes while it plays.
let kit!: SoundKit, headphones = false, hall = false, walls = true, spaceOn = true, voices = 12, echo = 0.3, withHeli = true;
const see = { blocked: (ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean => walls && solid.blocks(ax, ay, az, bx, by, bz) };
function tune(): void {
  const old = kit as SoundKit | undefined;
  kit = new SoundKit(SPECS, undefined, { voices, loops: voices, walls: see, binaural: headphones, echo: hall ? { hall: 1.6 } : 'delays' });
  kit.plain = !spaceOn;
  kit.add(sounds);
  old?.step(null, null, 0);
  if (audio) void prepare();
}
let audio: AudioContext | null = null, out: GainNode | null = null;
async function prepare(): Promise<void> {
  kit.step(audio, out, 0);
  await kit.prepare(Object.keys(SPECS));
}
/** Browsers let sound start on a touch or a key. */
function begin(): void {
  if (audio) return;
  audio = new AudioContext();
  out = audio.createGain();
  out.gain.value = 0.7;
  out.connect(audio.destination);
  suspendWhenHidden(audio);
  void audio.resume().catch(() => {});
  void prepare();
}
for (const type of ['pointerup', 'keydown', 'touchend'] as const) addEventListener(type, begin, { capture: true, once: true });

// ---- You, the camera and what moves.
const PLACES = [
  { id: 'square', label: 'The square', at: [3, 4], yaw: 0.6 }, { id: 'bar', label: 'Into the bar', at: [-10, -12], yaw: 0 }, { id: 'wall', label: 'Behind its wall', at: [-10, -20], yaw: Math.PI },
  { id: 'fire', label: 'The fire', at: [-9, 21], yaw: 0 }, { id: 'alley', label: 'The alley', at: [12.5, 18], yaw: 0 }, { id: 'road', label: 'The road', at: [23, 0], yaw: -Math.PI / 2 }, { id: 'coast', label: 'The coast', at: [-26, 2], yaw: 0 },
] as const;
const me = { x: 3, z: 4, vx: 0, vz: 0 }, met = { x: 0, z: 0 };
let yaw = 0.6, pitch = 0.52, far = 12, lift = 0, showLines = true, stride = 0;
const feet = new THREE.Vector3(), aim = new THREE.Vector3(3, 1.4, 4), eye = new THREE.Vector3();
function go(id: string): void {
  const p = PLACES.find((q) => q.id === id) ?? PLACES[0];
  [me.x, me.z] = p.at;
  yaw = p.yaw;
  aim.set(me.x, 1.4, me.z);
}

/** Everything with a place, and the line to it. */
const heard = [
  { id: 'bar', name: 'bar_music', x: BAR[0], y: 1.5, z: BAR[1] - 3.2, color: 0xef6a4c }, { id: 'fire', name: 'fire', x: FIRE[0], y: 0.6, z: FIRE[1], color: 0xff9a3a },
  { id: 'siren', name: 'siren_police', x: ROAD, y: 1.4, z: 0, vx: 0, vz: 0, color: 0x5c8cff }, { id: 'heli', name: 'heli', x: 0, y: 15, z: 0, vx: 0, vz: 0, color: 0xf6c944 },
].map((s) => {
  const line = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5), new THREE.MeshBasicNodeMaterial({ color: s.color, transparent: true, depthWrite: false, toneMapped: false }));
  line.frustumCulled = false;
  scene.add(line);
  return { ...s, line, play: { x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz } as PlayOptions, seen: 1, level: 0 };
});
const [, , siren, copter] = heard, coast = new WideSound([4, 10, 20, 36], [0.16, 0.1, 0.06, 0.03]), wet = (x: number): number => (x < COAST - 2 ? 1 : 0), to = new THREE.Vector3(), from = new THREE.Vector3();

const lab = createLab('sound-space', [
  { kind: 'toggle', id: 'space', label: '3D sound', value: true, hotkey: 'KeyT', onChange: (v) => { spaceOn = v; kit.plain = !v; } },
  { kind: 'toggle', id: 'walls', label: 'Walls muffle', value: true, hotkey: 'KeyM', onChange: (v) => { walls = v; } },
  { kind: 'toggle', id: 'lines', label: 'Lines to the sounds', value: true, hotkey: 'KeyL', onChange: (v) => { showLines = v; } },
  { kind: 'slider', id: 'echo', label: 'Echo', min: 0, max: 1, step: 0.05, value: 0.3, onInput: (v) => { echo = v; } },
  { kind: 'slider', id: 'voices', label: 'Voices at once', min: 1, max: 12, step: 1, value: 12, onInput: (v) => { voices = v; kit.options.voices = kit.options.loops = v; } },
  { kind: 'buttons', label: 'Go to', buttons: PLACES.map((p, i) => ({ id: p.id, label: p.label, hotkey: `Digit${i + 1}`, onClick: () => go(p.id) })) },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'horn', label: 'Horn on the road', hotkey: 'KeyH', onClick: () => void kit.play('horn', siren.play) }] },
  { kind: 'section', label: 'Dearer: for computers' },
  { kind: 'toggle', id: 'headphones', label: 'Round the head, for headphones (HRTF)', value: false, onChange: (v) => { if (v !== headphones) { headphones = v; tune(); } } },
  { kind: 'toggle', id: 'hall', label: 'A long hall in place of the small echo', value: false, onChange: (v) => { if (v !== hall) { hall = v; tune(); } } },
  { kind: 'toggle', id: 'heli', label: 'Helicopter', value: true, onChange: (v) => { withHeli = v; } },
], { tier });
lab.setBackend(info.backendName);
tune();

// ---- Input: keys, a stick on touch screens, drag to look, two fingers or the wheel to come closer.
const keys = new Set<string>();
addEventListener('keydown', (e) => {
  if (!(e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const touch = new TouchControls([{ id: 'horn', label: 'Horn', onPress: () => void kit.play('horn', siren.play) }]);
const fingers = new Map<number, { x: number; y: number }>(), canvas = renderer.domElement;
canvas.addEventListener('pointerdown', (e) => {
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = Math.min(26, Math.max(5, (far * was) / now));
  } else {
    yaw -= (e.clientX - f.x) * 0.0058;
    pitch = Math.min(1.35, Math.max(0.2, pitch + (e.clientY - f.y) * 0.0046));
  }
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => fingers.delete(e.pointerId));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  far = Math.min(26, Math.max(5, far * Math.exp(e.deltaY * 0.0011)));
}, { passive: false });

function walk(dt: number): void {
  const on = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
  let x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + touch.state.moveX, z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') - touch.state.moveY;
  const l = Math.max(1, Math.hypot(x, z)), pace = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 7 : 4, s = Math.sin(yaw), c = Math.cos(yaw), k = 1 - Math.exp(-12 * dt);
  x /= l;
  z /= l;
  me.vx += ((x * c + z * s) * pace - me.vx) * k;
  me.vz += ((z * c - x * s) * pace - me.vz) * k;
  solid.resolveCircle(Math.min(50, Math.max(COAST - 1, me.x + me.vx * dt)), Math.min(64, Math.max(-64, me.z + me.vz * dt)), 0.35, undefined, met as ReturnType<CollisionWorld['resolveCircle']>);
  me.x = met.x;
  me.z = met.z;
  const speed = Math.hypot(me.vx, me.vz);
  stride += speed * dt;
  if (speed < 0.5 || stride < 1.4) return;
  stride = 0;
  kit.play('step');
}

let clock = 0, enclosed = 0, script = 0;
function listen(dt: number): void {
  const t0 = performance.now(), { ear } = kit, space = kit.space;
  ear.x = me.x;
  ear.y = 1.6;
  ear.z = me.z;
  ear.vx = me.vx;
  ear.vz = me.vz;
  // To the right on the screen is to the right in the ear, also when the walker faces you.
  ear.dirX = -Math.sin(yaw);
  ear.dirZ = -Math.cos(yaw);
  ear.ease = 0.12;
  ear.behind = 1;
  kit.step(audio, out, dt);
  coast.look(ear, wet, see);
  kit.wide('sea', 'sea', coast);
  for (const s of heard) if (s !== copter || withHeli) kit.loop(s.id, s.name, s.play);
  enclosed = space?.enclosed ?? 0;
  space?.room(echo * (0.25 + 0.75 * enclosed));
  script += (performance.now() - t0 - script) * 0.03;
}

function move(dt: number): void {
  clock += dt;
  // Up the road and, after a while out of earshot, up it again.
  const t = (clock * 21) % 420;
  Object.assign(siren.play, { x: ROAD - 2, z: 130 - t, vx: 0, vz: -21 });
  police.position.set(siren.play.x!, 0, siren.play.z!);
  police.visible = Math.abs(siren.play.z!) < 68;
  police.rotation.y = Math.PI;
  lamps[0].visible = clock % 0.5 < 0.25;
  lamps[1].visible = !lamps[0].visible;
  const a = clock * 0.35;
  Object.assign(copter.play, { x: 4 + 24 * Math.sin(a), y: 15, z: 24 * Math.cos(a), vx: 24 * 0.35 * Math.cos(a), vz: -24 * 0.35 * Math.sin(a) });
  heli.position.set(copter.play.x!, 15, copter.play.z!);
  heli.rotation.y = a + Math.PI / 2;
  heli.visible = withHeli;
  rotor.rotation.y = clock * 21;
  flame.scale.set(1 + 0.12 * Math.sin(clock * 17), 1 + 0.2 * Math.sin(clock * 11) * Math.sin(clock * 5.3), 1);
  speaker.scale.y = 0.7 + 0.05 * Math.abs(Math.sin(clock * 6));
}

function lines(dt: number): void {
  from.set(me.x, 1.25, me.z);
  for (const s of heard) {
    const { near = 8, far: end = 90 } = SPECS[s.name], p = s.play;
    to.set(p.x!, p.y!, p.z!);
    const d = to.distanceTo(from), clear = !walls || !solid.blocks(me.x, 1.6, me.z, p.x!, p.y!, p.z!) ? 1 : 0;
    s.seen += (clear - s.seen) * (1 - Math.exp(-7 * dt));
    s.level = d <= near ? 1 : Math.max(0, (near / d) * (1 - ((d - near) / (end - near)) ** 2));
    s.line.visible = showLines && d < end && d > 1 && (s !== copter || withHeli);
    if (!s.line.visible) continue;
    const thick = 0.015 + 0.06 * Math.sqrt(s.level);
    s.line.position.copy(from);
    s.line.lookAt(to);
    s.line.scale.set(thick, thick, d);
    s.line.material.opacity = 0.14 + 0.72 * s.seen;
  }
}

function view(dt: number): void {
  // A wall in the way: look from higher up.
  const high = solid.blocks(aim.x, aim.y, aim.z, aim.x + Math.sin(yaw) * Math.cos(pitch) * far, aim.y + Math.sin(pitch) * far, aim.z + Math.cos(yaw) * Math.cos(pitch) * far);
  lift += ((high ? 1 : 0) - lift) * (1 - Math.exp(-3 * dt));
  const p = pitch + (Math.max(pitch, 1.12) - pitch) * lift;
  aim.lerp(to.set(me.x, 1.4, me.z), 1 - Math.exp(-9 * dt));
  eye.set(Math.sin(yaw) * Math.cos(p), Math.sin(p), Math.cos(yaw) * Math.cos(p));
  camera.position.copy(aim).addScaledVector(eye, far);
  camera.lookAt(aim);
  // Keep the walker in the part of the screen that no panel covers.
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
}

let frames = 0, last = measuring ? 0 : performance.now(), told = 0;
function update(dt: number): void {
  move(dt);
  walk(dt);
  listen(dt);
  lines(dt);
  explorer.update(feet.set(me.x, 0, me.z), me.vx, me.vz, true, dt);
  view(dt);
}
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
  last = now;
  frames++;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (now - told < 250) return;
  told = now;
  lab.setStats(!audio ? 'Tap or press a key to hear it' : `${kit.space?.count ?? 0} of ${voices} voices · ${script.toFixed(2)} ms · ${heard.filter((s) => s.seen < 0.5).length} behind walls`);
}

await load.step('shaders');
renderer.info.autoReset = false;
lab.apply();
go(new URLSearchParams(location.search).get('at') ?? 'square');
update(1 / 60);
await renderer.compileAsync(scene, camera);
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, sound: audio?.state ?? 'none', playing: kit.space?.count ?? 0, enclosed, behindWalls: heard.filter((s) => s.seen < 0.5).map((s) => s.id), at: [me.x, me.z] }),
  lab, go,
};
