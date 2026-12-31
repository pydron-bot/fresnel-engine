import { measuring, meter } from '../compare/measure';
/**
 * Feature page: a place that lives by ear (`LivingSound`, `fresnel-engine/experimental`). A pond with a night and a morning, 24
 * hours in two minutes: birds that wake one after the other, crickets that keep the beat of the warmth, frogs that answer,
 * wind in each tree as it reaches it, rain by what it falls on. Run, and they fall silent. A ring shows who calls.
 * URL: `?hour=`, `?rain=`, `?wind=`, `?warmth=`, `?go=0` (time stands), `?before=1`, `?headphones=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { mx_noise_float, positionWorld, time, vec3 } from 'three/tsl';
import { backendFromUrl, bindViewportResize, gpu, SoundSpace, suspendWhenHidden, tierFromUrlOrDevice, TouchControls, WeatherSound } from '../../../src/index';
import { chance } from '../../../src/audio/living/calls';
import { chirpsAMinute, creatureAwake, CREATURE_KINDS, LivingSound, type CreatureKind } from '../../../src/audio/living';
import { STAGE, startLoading } from '../loading';
import { Explorer } from '../physics/look';
import { createLab } from '../shell';

const load = startLoading('living-sound', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', query = new URLSearchParams(location.search);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

// ---- The place: a pond with reeds, pines to the west, broad-leaved trees to the east, a meadow, a shed with a tin roof.
await load.step('scene');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400), r = chance(11), POND = 11;
const matt = (color: number, roughness = 0.9): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness });
const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow = true): THREE.Mesh => { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = shadow; mesh.receiveShadow = true; scene.add(mesh); return mesh; };
const ground = matt(0x58683a), water = matt(0x23424a, 0.12);
ground.colorNode = vec3(0.1, 0.135, 0.045).mul(mx_noise_float(positionWorld.mul(0.35)).mul(0.25).add(mx_noise_float(positionWorld.mul(3)).mul(0.18)).add(1));
water.colorNode = vec3(0.02, 0.055, 0.065).mul(mx_noise_float(vec3(positionWorld.x.mul(0.8), time.mul(0.4), positionWorld.z.mul(0.8))).mul(0.4).add(1));
add(new THREE.CircleGeometry(160, 48).rotateX(-Math.PI / 2), ground, 0, 0, 0, false);
add(new THREE.CircleGeometry(POND, 48).rotateX(-Math.PI / 2), water, 0, 0.03, 0, false);
const many = (g: THREE.BufferGeometry, m: THREE.Material, spots: readonly { x: number; y: number; z: number; s: number; h?: number }[]): THREE.InstancedMesh => { const mesh = new THREE.InstancedMesh(g, m, spots.length), at = new THREE.Matrix4(); spots.forEach((p, i) => mesh.setMatrixAt(i, at.makeRotationY(i * 2.4).scale(new THREE.Vector3(p.s, p.h ?? p.s, p.s)).setPosition(p.x, p.y, p.z))); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; scene.add(mesh); return mesh; };
const about = (x: number, z: number, wide: number, n: number): { x: number; z: number; s: number }[] => Array.from({ length: n }, () => { const a = r() * 6.283, d = Math.sqrt(r()) * wide; return { x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: 0.8 + r() * 0.5 }; });
const PINES = [[-26, -6], [-30, 12]] as const, OAKS = [[27, -10], [24, 14]] as const, SHED = [14, 24] as const;
const pines = PINES.flatMap(([x, z]) => about(x, z, 8, 9)), oaks = OAKS.flatMap(([x, z]) => about(x, z, 7, 5)), bark = matt(0x4b3a2b);
many(new THREE.CylinderGeometry(0.16, 0.26, 3, 7), bark, [...pines, ...oaks].map((p) => ({ ...p, y: 1.5 })));
for (const [y, wide] of [[3.2, 2.1], [5, 1.6], [6.7, 1.05]] as const) many(new THREE.ConeGeometry(wide, 2.7, 9), matt(0x24402f), pines.map((p) => ({ ...p, y: y * p.s })));
many(new THREE.IcosahedronGeometry(2.3, 2), matt(0x55702f), oaks.flatMap((p) => [{ ...p, y: 4.4 }, { x: p.x + 1.3, z: p.z + 0.6, s: p.s * 0.75, y: 5.2 }]));
many(new THREE.ConeGeometry(0.035, 1.7, 4), matt(0x7b8a45), Array.from({ length: 420 }, () => { const a = 0.4 + r() * 2.6, d = POND - 1.6 + r() * 2.4; return { x: Math.cos(a) * d, y: 0.8, z: Math.sin(a) * d, s: 1, h: 0.7 + r() * 0.6 }; }));
many(new THREE.ConeGeometry(0.03, 0.6, 3), matt(0x9a9550), about(4, -26, 11, small ? 700 : 1800).map((p) => ({ ...p, y: 0.28 })));
add(new THREE.BoxGeometry(5, 2.4, 4), matt(0x74583d), SHED[0], 1.2, SHED[1]);
const roof = add(new THREE.BoxGeometry(5.8, 0.12, 4.8), matt(0x8e9aa0, 0.35), SHED[0], 2.6, SHED[1]);
roof.rotation.z = 0.09;
const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 600 }, () => { const a = r() * 6.283, h = Math.asin(r() * 0.95 + 0.04); return [Math.cos(a) * Math.cos(h) * 300, Math.sin(h) * 300, Math.sin(a) * Math.cos(h) * 300]; }).flat(), 3)), new THREE.PointsNodeMaterial({ color: 0xffffff, transparent: true, fog: false }));
stars.frustumCulled = false;
const lights = many(new THREE.BoxGeometry(1.4, 1, 0.3), new THREE.MeshBasicNodeMaterial({ color: 0xffc678, fog: false }), Array.from({ length: 34 }, (_, i) => ({ x: -70 + i * 4.2 + r() * 3, y: 2 + r() * 5, z: -150, s: 0.6 })));
lights.castShadow = false;
scene.add(stars);
const sky = new THREE.HemisphereLight(0xffffff, 0x4a4a38, 1), sun = new THREE.DirectionalLight(0xffffff, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -42, right: 42, top: 42, bottom: -42, near: 1, far: 160 });
sun.shadow.normalBias = 0.08;
const air = new THREE.Color();
scene.background = air;
scene.fog = new THREE.Fog(0, 45, 190);
scene.fog.color = air;
scene.add(sky, sun, sun.target);
const DAY: readonly (readonly [hour: number, sky: number, sun: number, light: number])[] = [[0, 0x0a1220, 0x6f86b8, 0.12], [4.4, 0x141d30, 0x7c8fc0, 0.14], [5.6, 0x6b6280, 0xd99a80, 0.45], [6.5, 0xd9a68a, 0xffb27a, 0.9], [8.5, 0x9cc0dc, 0xffe9cc, 1.1], [16, 0x9cc0dc, 0xfff0d8, 1.1], [19.3, 0xe0a878, 0xffa060, 0.9], [20.4, 0x5a5478, 0xc08080, 0.4], [21.6, 0x121a2c, 0x7c8fc0, 0.14], [24, 0x0a1220, 0x6f86b8, 0.12]];
const tone = new THREE.Color();
function light(hour: number, rain: number): void {
  let i = 0;
  while (DAY[i + 1][0] < hour) i++;
  const a = DAY[i], b = DAY[i + 1], t = (hour - a[0]) / (b[0] - a[0]), much = a[3] + (b[3] - a[3]) * t, high = Math.max(0.12, Math.sin(((hour - 5.6) / 14.8) * Math.PI));
  air.setHex(a[1]).lerp(tone.setHex(b[1]), t);
  sky.color.copy(air).lerp(tone.setHex(0xffffff), 0.35);
  if (rain) { const grey = (air.r + air.g + air.b) / 3; air.lerp(tone.setRGB(grey * 0.8, grey * 0.84, grey * 0.88), Math.min(1, rain * 1.4) * 0.8); }
  sky.intensity = 0.35 + much * 1.4;
  sun.color.setHex(a[2]).lerp(tone.setHex(b[2]), t);
  sun.intensity = much * 3 * (1 - 0.75 * Math.min(1, rain * 1.5));
  const w = ((hour - 13) / 14.8) * Math.PI;
  sun.position.set(-Math.sin(w) * 60, high * 60 + 8, 26);
  (stars.material as THREE.PointsNodeMaterial).opacity = Math.max(0, 1 - much * 2.6) * (1 - Math.min(1, rain * 2));
  stars.visible = (stars.material as THREE.PointsNodeMaterial).opacity > 0.01;
  lights.visible = much < 0.6;
}
// Rain that is seen.
const drops = many(new THREE.BoxGeometry(0.012, 0.5, 0.012), new THREE.MeshBasicNodeMaterial({ color: 0xb8c8d4, transparent: true, opacity: 0.45 }), Array.from({ length: small ? 500 : 1400 }, () => ({ x: 0, y: 0, z: 0, s: 1 }))), fallen = Array.from({ length: drops.count }, () => [r() * 36 - 18, r() * 12, r() * 36 - 18]), one = new THREE.Matrix4();
drops.castShadow = false;

// ---- Who lives here.
const HOMES: Record<CreatureKind, readonly (readonly [number, number, number])[]> = {
  blackbird: [[24, 7, -12], [-28, 8, 12], [14, 3, 24]], robin: [[27, 3, 13], [-23, 3, -9]], wren: [[9, 0.6, 12], [-24, 1, 4]], tit: [[25, 6, 16], [-28, 7, -4], [29, 6, -8]], warbler: [[30, 9, -13], [22, 8, 11]], dove: [[-31, 9, 14], [28, 8, -6]],
  sparrow: [[13, 2.8, 23], [16, 2.8, 25], [14.5, 2.8, 22], [11, 1, 20]], owl: [[-32, 7, -10], [33, 7, 18]],
  cricket: [...about(4, -26, 10, 9).map((p) => [p.x, 0.2, p.z] as const), [-13, 0.2, -14], [17, 0.2, 5], [-15, 0.2, 9]],
  treeFrog: [0.5, 0.9, 1.3, 1.8, 2.3, 2.8].map((a) => [Math.cos(a) * (POND - 0.7), 0.4, Math.sin(a) * (POND - 0.7)] as const), pondFrog: [0.2, 1.1, 2, 4.4].map((a) => [Math.cos(a) * (POND - 2.4), 0.1, Math.sin(a) * (POND - 2.4)] as const),
};
const NAMES: Record<CreatureKind, string> = { blackbird: 'blackbird', robin: 'robin', wren: 'wren', tit: 'tit', warbler: 'warbler', dove: 'dove', sparrow: 'sparrows', owl: 'owl', cricket: 'crickets', treeFrog: 'tree frogs', pondFrog: 'pond frogs' };
const COLOURS: Record<CreatureKind, number> = { blackbird: 0xffd060, robin: 0xff8a50, wren: 0xffb080, tit: 0x90d8ff, warbler: 0xd8ff90, dove: 0xd0c0ff, sparrow: 0xf0d0a0, owl: 0xa0a8ff, cricket: 0x90ffb0, treeFrog: 0x60ff80, pondFrog: 0xa8e050 };
let audio: AudioContext | null = null, out: GainNode | null = null, space: SoundSpace | null = null, living: LivingSound | null = null, old: WeatherSound | null = null, ready = false;
let before = query.has('before'), headphones = query.has('headphones'), umbrella = false, going = query.get('go') !== '0';
const now = { hour: Number(query.get('hour') ?? 4.2), rain: Number(query.get('rain') ?? 0), wind: Number(query.get('wind') ?? 2.5), warmth: Number(query.get('warmth') ?? 17) };
const rings = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 28), new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, side: THREE.DoubleSide, fog: false })); m.visible = false; m.renderOrder = 5; scene.add(m); return { m, t: 1, long: 1 }; });
let nextRing = 0, showRings = true;

function stage(ctx: BaseAudioContext, to: AudioNode): { space: SoundSpace; living: LivingSound } {
  const s = new SoundSpace(ctx, to, { voices: small ? 16 : 26, loops: 14, binaural: headphones }), l = new LivingSound(s, { voices: small ? 6 : 12, seed: 7 });
  for (const kind of CREATURE_KINDS) for (const [x, y, z] of HOMES[kind]) l.place.add(kind, x, y, z);
  for (const [x, z] of PINES) l.addFoliage('pine', x, z, 9);
  for (const [x, z] of OAKS) l.addFoliage('broadleaf', x, z, 8);
  l.addFoliage('grass', 4, -26, 9);
  l.addFoliage('reeds', 0, POND, 5);
  l.addRoof('ground');
  l.addRoof('water', 0, 0, 7);
  l.addRoof('leaves', OAKS[1][0], OAKS[1][1], 7);
  l.addRoof('tin', SHED[0], SHED[1], 3);
  l.addTown(0, -900);
  l.onCall = (id, seconds) => {
    if (!showRings) return;
    const c = l.place.creatures[id], ring = rings[(nextRing = (nextRing + 1) % rings.length)];
    ring.m.position.set(c.x, c.y + 0.4, c.z);
    (ring.m.material as THREE.MeshBasicNodeMaterial).color.setHex(COLOURS[c.kind]);
    ring.t = 0;
    ring.long = Math.max(0.35, seconds);
  };
  return { space: s, living: l };
}
function begin(): void {
  if (audio) return;
  audio = new AudioContext();
  out = audio.createGain();
  out.gain.value = 0.9;
  out.connect(audio.destination);
  suspendWhenHidden(audio);
  void audio.resume().catch(() => {});
  old = new WeatherSound(audio, out);
  set();
}
/** Headphones are settled when the space is made. */
function set(): void {
  if (!audio || !out) return;
  living?.dispose();
  ready = false;
  const made = stage(audio, out);
  ({ space, living } = made);
  void made.living.prepare().then(() => { ready = made.living === living; });
}
for (const type of ['pointerup', 'keydown', 'touchend'] as const) addEventListener(type, begin, { capture: true, once: true });

// ---- You.
const me = { x: 1, z: 15.5, vx: 0, vz: 0, scripted: 0 }, feet = new THREE.Vector3(), aim = new THREE.Vector3(1, 1.4, 15.5), eye = new THREE.Vector3();
let yaw = 0.35, pitch = 0.24, far = 13;
const explorer = new Explorer(), shade = add(new THREE.ConeGeometry(0.75, 0.3, 10, 1, true), new THREE.MeshStandardNodeMaterial({ color: 0xa8322c, side: THREE.DoubleSide }), 0, 2.2, 0);
scene.add(explorer.root);
const PLACES = [['The pond', 1, 15.5, 0.35], ['The meadow', 3, -22, 0.2], ['Under the pines', -25, -4, 1.4], ['Under the oaks', 25, 12, -1.3], ['By the shed', 11, 21, -0.7]] as const;
const go = (i: number): void => { const [, x, z, w] = PLACES[i]; me.x = x; me.z = z; me.vx = me.vz = 0; yaw = w; aim.set(x, 1.4, z); };
const lab = createLab('living-sound', [
  { kind: 'toggle', id: 'after', label: 'The living place (off: rain and wind as before)', value: !before, hotkey: 'KeyT', onChange: (v) => { before = !v; } },
  { kind: 'toggle', id: 'going', label: '24 hours in two minutes', value: going, hotkey: 'KeyP', onChange: (v) => { going = v; } },
  { kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.1, value: now.hour, onInput: (v) => { now.hour = v % 24; } },
  { kind: 'slider', id: 'warmth', label: 'Warmth', min: 4, max: 32, step: 1, value: now.warmth, unit: ' °C', onInput: (v) => { now.warmth = v; } },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 16, step: 0.5, value: now.wind, unit: ' m/s', onInput: (v) => { now.wind = v; } },
  { kind: 'slider', id: 'rain', label: 'Rain', min: 0, max: 1, step: 0.05, value: now.rain, onInput: (v) => { now.rain = v; } },
  { kind: 'buttons', label: 'Go to', buttons: PLACES.map(([label], i) => ({ id: `go${i}`, label, hotkey: `Digit${i + 1}`, onClick: () => go(i) })) },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'run', label: 'Run round the pond', hotkey: 'KeyR', onClick: () => { me.scripted = 7; } }, { id: 'umbrella', label: 'Umbrella', hotkey: 'KeyU', onClick: () => { umbrella = !umbrella; } }] },
  { kind: 'toggle', id: 'rings', label: 'A ring at who calls', value: true, onChange: (v) => { showRings = v; } },
  { kind: 'toggle', id: 'headphones', label: 'For headphones (round the head)', value: headphones, onChange: (v) => { if (v !== headphones) { headphones = v; set(); } } },
], { tier });
lab.setBackend(info.backendName);

const keys = new Set<string>();
addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName))) keys.add(e.code); });
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const touch = new TouchControls([{ id: 'run', label: 'Run', onPress: () => { me.scripted = 7; } }]), fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) { const was = Math.hypot(f.x - other.x, f.y - other.y), is = Math.hypot(e.clientX - other.x, e.clientY - other.y); if (was > 1 && is > 1) far = Math.min(40, Math.max(4, (far * was) / is)); }
  else { yaw -= (e.clientX - f.x) * 0.0058; pitch = Math.min(1.35, Math.max(0.05, pitch + (e.clientY - f.y) * 0.0046)); }
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, (e) => { fingers.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(40, Math.max(4, far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });

function walk(dt: number): void {
  const on = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);
  let x = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + touch.state.moveX, z = on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') - touch.state.moveY;
  const l = Math.max(1, Math.hypot(x, z)), s = Math.sin(yaw), c = Math.cos(yaw);
  let pace = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6 : 1.7, wx = (x * c + z * s) / l, wz = (z * c - x * s) / l;
  if (x || z) me.scripted = 0;
  else if (me.scripted > 0) {
    // Round the water at a run.
    me.scripted -= dt;
    const d = Math.hypot(me.x, me.z) || 1, pull = (POND + 2 - d) * 0.6;
    wx = me.z / d + (me.x / d) * pull; wz = -me.x / d + (me.z / d) * pull;
    x = Math.hypot(wx, wz); wx /= x; wz /= x;
    pace = 6;
  }
  const k = 1 - Math.exp(-9 * dt);
  me.vx += (wx * pace - me.vx) * k;
  me.vz += (wz * pace - me.vz) * k;
  me.x += me.vx * dt;
  me.z += me.vz * dt;
  const d = Math.hypot(me.x, me.z), most = Math.min(48, Math.max(POND + 0.4, d));
  me.x *= most / (d || 1);
  me.z *= most / (d || 1);
}

let script = 0;
function listen(dt: number): void {
  if (!audio || !space || !living || !old) return;
  const t0 = performance.now(), { ear } = space;
  Object.assign(ear, { x: me.x, y: 1.6, z: me.z, vx: me.vx, vz: me.vz, dirX: -Math.sin(yaw), dirZ: -Math.cos(yaw), ease: 0.12, behind: 0.6 });
  Object.assign(living.state, now);
  living.volume = before || !ready ? 0 : 1;
  living.windTo.x = 0.9;
  living.windTo.z = -0.4;
  living.step(dt);
  space.frame(dt);
  old.rain = before ? now.rain : 0;
  old.wind = before ? now.wind / 6 : 0;
  old.update(dt);
  if (umbrella !== held) { held = umbrella; living.umbrella(umbrella); }
  script += (performance.now() - t0 - script) * 0.03;
}
let held = false;

function update(dt: number): void {
  if (going) now.hour = (now.hour + (dt * 24) / 120) % 24;
  walk(dt);
  listen(dt);
  light(now.hour, now.rain);
  explorer.update(feet.set(me.x, 0, me.z), me.vx, me.vz, true, dt);
  shade.visible = umbrella;
  shade.position.set(me.x, 2.15, me.z);
  aim.lerp(eye.set(me.x, 1.4, me.z), 1 - Math.exp(-8 * dt));
  camera.position.copy(aim).addScaledVector(eye.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), far);
  camera.lookAt(aim);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  for (const q of rings) {
    q.t += dt / q.long;
    q.m.visible = q.t < 1;
    if (!q.m.visible) continue;
    q.m.quaternion.copy(camera.quaternion);
    q.m.scale.setScalar((0.25 + 0.75 * q.t) * (0.35 + q.m.position.distanceTo(camera.position) * 0.028));
    (q.m.material as THREE.MeshBasicNodeMaterial).opacity = (1 - q.t) * 0.9;
  }
  drops.visible = now.rain > 0.02;
  if (!drops.visible) return;
  drops.count = Math.ceil(fallen.length * Math.min(1, now.rain * 1.3));
  for (let i = 0; i < drops.count; i++) {
    const f = fallen[i];
    f[1] -= 9 * dt;
    if (f[1] < 0) f[1] += 12;
    drops.setMatrixAt(i, one.makeTranslation(aim.x + f[0], f[1], aim.z + f[2]));
  }
  drops.instanceMatrix.needsUpdate = true;
}
const clockAt = (h: number): string => `${Math.floor(h)}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
const waking = (): string => { const s = { ...now, sunrise: 6, sunset: 20 }, up = CREATURE_KINDS.filter((k) => creatureAwake(k, s) > 0.12); return up.length ? up.map((k) => (k === 'cricket' ? `crickets at ${chirpsAMinute(now.warmth).toFixed(0)} a minute` : NAMES[k])).join(', ') : 'nobody'; };

await load.step('shaders');
renderer.info.autoReset = false;
lab.apply();
const asked = query.get('at');
if (asked) go(Number(asked));
update(1 / 60);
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
  lab.setStats(!audio ? `${clockAt(now.hour)} · tap or press a key to hear it` : `${clockAt(now.hour)} · awake: ${waking()} · ${living?.playing ?? 0} voices · ${script.toFixed(2)} ms`);
}
if (measuring) meter({ renderer })!(each);
else requestAnimationFrame(each);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, sound: audio?.state ?? 'none', ready, playing: living?.playing ?? 0, script, hour: now.hour }),
  now, go, stage, begin, SoundSpace, LivingSound, set: (o: { going?: boolean; before?: boolean }) => { going = o.going ?? going; before = o.before ?? before; },
};
