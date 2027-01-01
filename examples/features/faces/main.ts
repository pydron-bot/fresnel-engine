import { measuring, meter } from '../compare/measure';
/**
 * Feature page: faces that move (`fresnel-engine/characters`). One face, large: it blinks, looks at you or at your
 * finger with its eyes first, talks and has a mood. Behind it a crowd of 40, of whom the four nearest have such a face.
 * URL: `?view=crowd`, `?mood=happy`, `?still=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { FACE_MOODS, HAIR_STYLES, someFace, type FaceMood, type HairStyle } from 'fresnel-engine/characters';
import { setFaceSss } from '../../../src/assets/livelyFaces';
import { SpeechMeter, speechLike } from 'fresnel-engine/experimental';
import { FormantVoice } from '../../../src/kits/stylized/index';
import { STAGE, startLoading } from '../loading';
import { light } from '../physics/look';
import { createLab } from '../shell';
import { Crowd, square, Somebody } from './look';

const load = startLoading('faces', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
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

await load.step('assets');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.08, 700);
const crowd = new Crowd(scene, '../../assets/curbside');
await crowd.loaded();

await load.step('scene');
const sun = light(scene, renderer, small ? 1024 : 2048), sunWay = sun.position.clone().sub(sun.target.position), sunFar = sunWay.length();
sun.shadow.bias = -0.0002;
// People are drawn without the picture of the sky, so the sky lights them this way.
scene.add(new THREE.HemisphereLight(0xcfe0f2, 0x9a8a76, 1.9));
scene.environmentIntensity = 0.3;
/** The shadow map lies round what is looked at: finely on one face, wide on a crowd. */
function shadowOver(at: THREE.Vector3, reach: number): void {
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: sunFar - 25, far: sunFar + 25 });
  sun.shadow.normalBias = reach * 0.0022;
  sun.shadow.camera.updateProjectionMatrix();
  sun.target.position.copy(at);
  sun.position.copy(at).add(sunWay);
  sun.target.updateMatrixWorld();
}
const one = new Somebody(crowd.bodies.faces!);
scene.add(square(), one.holder);

type View = 'face' | 'crowd';
type Look = 'you' | 'finger' | 'about';
let view: View = query.get('view') === 'crowd' ? 'crowd' : 'face', gaze: Look = 'you', talking = false, lively = true, time = 0, cost = 0;
let yaw = 0.32, pitch = 0.02, far = 1.05;
const asked = query.get('mood') as FaceMood | null;
if (asked && FACE_MOODS.includes(asked)) one.motion.mood = asked;
const sssParam = (query.get('sss') as 'off' | 'wrap' | 'lut' | null) ?? 'lut';
setFaceSss(sssParam, { strength: 1.0, lightDir: sunWay.clone().normalize() });

// ---- The voice: the engine's own, and what is heard opens the mouth.
let sound: { voice: FormantVoice; meter: SpeechMeter; next: number; ctx: AudioContext } | null = null;
function talk(on: boolean): void {
  talking = on;
  if (!on || sound || typeof AudioContext === 'undefined') return;
  const ctx = new AudioContext(), mouth = ctx.createGain();
  mouth.connect(ctx.destination);
  sound = { ctx, voice: new FormantVoice(ctx, mouth), meter: new SpeechMeter(mouth), next: 0 };
}
function loudness(dt: number): number {
  if (!talking) return 0;
  if (!sound || sound.ctx.state !== 'running') return speechLike(time);
  if ((sound.next -= dt) <= 0) {
    sound.voice.say(0, { pitch: 118, tract: 1, breath: 0.2, grit: 0.12 }, 'talk', 0.4 + 0.5 * Math.random());
    sound.next = Math.random() < 0.18 ? 0.75 : 0.2 + 0.12 * Math.random();
  }
  return sound.meter.read();
}

// A browser that waits for a touch before it lets a page sound, and a phone after a call: go on with the next touch.
for (const kind of ['pointerup', 'keydown']) addEventListener(kind, () => { if (talking && sound && sound.ctx.state !== 'running') void sound.ctx.resume().catch(() => {}); });

const LOOKS = { skins: [0xc08a66, 0xe0ac84, 0x6e452c, 0xeec09c, 0x4f3020, 0xb07a55], hairs: [0x2b1c14, 0x5a3a20, 0x17130f, 0x8c5a2c, 0x120e0c, 0x77706a] };
let cut: HairStyle = 'parted', person = 0;
function dress(): void {
  one.face.setLook({ ...(person ? someFace(person) : { eyes: 0x5b3a20 }), skin: LOOKS.skins[person % 6], hair: LOOKS.hairs[(person * 5) % 6], hairStyle: cut });
}
function wear(style: HairStyle): void {
  cut = style;
  dress();
}
function another(): void {
  person++;
  wear(HAIR_STYLES[1 + ((person * 3) % 8)]);
  lab.set('hair', cut);
}
const setView = (v: View): void => {
  view = v;
  [yaw, pitch, far] = v === 'face' ? [0.32, 0.02, 1.05] : [0.12, 0.07, 3.6];
};
setView(view);
const lab = createLab('faces', [
  { kind: 'buttons', label: 'See', buttons: [{ id: 'one', label: 'One face', hotkey: 'KeyO', onClick: () => setView('face') }, { id: 'crowd', label: 'The crowd', hotkey: 'KeyC', onClick: () => setView('crowd') }] },
  { kind: 'select', id: 'mood', label: 'Mood', value: 'calm', options: FACE_MOODS.map((m) => ({ value: m, label: m[0].toUpperCase() + m.slice(1) })), onChange: (v) => { one.motion.mood = v as FaceMood; } },
  { kind: 'select', id: 'hair', label: 'Hair', value: 'parted', options: HAIR_STYLES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) })), onChange: (v) => wear(v as HairStyle) },
  { kind: 'slider', id: 'strength', label: 'How much', min: 0, max: 1, step: 0.05, value: 1, onInput: (v) => { one.motion.strength = v; } },
  { kind: 'toggle', id: 'talk', label: 'Talk', value: false, hotkey: 'KeyT', onChange: talk },
  { kind: 'select', id: 'gaze', label: 'Looks at', value: gaze, options: [{ value: 'you', label: 'You' }, { value: 'finger', label: 'Your finger or mouse' }, { value: 'about', label: 'Nothing much' }], onChange: (v) => { gaze = v as Look; } },
  { kind: 'buttons', label: 'Do something', buttons: [{ id: 'who', label: 'Somebody else', hotkey: 'KeyN', onClick: another }, { id: 'blink', label: 'Blink', hotkey: 'KeyB', onClick: () => one.motion.blink() }] },
  { kind: 'toggle', id: 'lively', label: 'Faces that move', value: true, hotkey: 'KeyL', onChange: (v) => { lively = v; } },
  { kind: 'select', id: 'sss', label: 'Skin SSS (mm [12, 4, 2.2])', value: sssParam, options: [{ value: 'off', label: 'Off' }, { value: 'wrap', label: 'Wrap' }, { value: 'lut', label: 'Pre-integrated LUT' }], onChange: (v) => setFaceSss(v as 'off' | 'wrap' | 'lut') },
  { kind: 'slider', id: 'sssStr', label: 'SSS strength', min: 0, max: 2, step: 0.05, value: 1.0, onInput: (v) => setFaceSss(String(lab.get('sss')) as 'off' | 'wrap' | 'lut', { strength: v }) },
], { tier });
lab.setBackend(info.backendName);

// ---- Camera: drag to turn, pinch or wheel to come closer.
const pointer = new THREE.Vector2(0.3, 0), finger = new THREE.Vector3(), centre = new THREE.Vector3(), ray = new THREE.Raycaster(), plane = new THREE.Plane(), eye = new THREE.Vector3();
const fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) {
    const was = Math.hypot(f.x - other.x, f.y - other.y), now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
    if (was > 1 && now > 1) far = clampFar((far * was) / now);
  } else if (gaze !== 'finger') {
    yaw -= (e.clientX - f.x) * 0.006;
    pitch = Math.min(1.1, Math.max(-0.35, pitch + (e.clientY - f.y) * 0.004));
  }
  f.x = e.clientX;
  f.y = e.clientY;
});
const lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
const clampFar = (v: number): number => Math.min(view === 'face' ? 6 : 16, Math.max(0.5, v));
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = clampFar(far * Math.exp(e.deltaY * 0.0011)); }, { passive: false });

function update(dt: number): void {
  time += dt;
  if (view === 'face') one.eyes(centre).setY(centre.y - 0.045);
  else centre.set(0, 1.5, 0.4);
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 0.8 / Math.min(1, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(0.15, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  eye.copy(camera.position);
  // The finger is a little way before the face.
  ray.setFromCamera(pointer, camera);
  ray.ray.intersectPlane(plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(finger).negate(), one.eyes(finger).lerp(eye, 0.45)), finger);
  one.motion.look(gaze === 'you' ? eye : gaze === 'finger' ? finger : null);
  one.motion.loudness = loudness(dt);
  const t = performance.now();
  one.update(dt, lively);
  crowd.update(dt, time, eye, one, lively);
  cost += (performance.now() - t - cost) * 0.05;
  shadowOver(view === 'face' ? centre : new THREE.Vector3(0, 0, -5), view === 'face' ? 1.2 : 12);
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
  lab.setStats(`${fps.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${crowd.lively()} of 41 with a face that moves · ${cost.toFixed(2)} ms`);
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, lively: crowd.lively(), shapes: Array.from(one.face.shapes), look: [one.face.lookX, one.face.lookY], mood: one.motion.mood, cost }),
  one, crowd, lab, renderer, scene, camera, setView, wear, another,
  setSss: (m: 'off' | 'wrap' | 'lut', s = 1.0) => setFaceSss(m, { strength: s }),
  renderOnce: (dt = 0.016) => { update(dt); renderer.info.reset(); renderer.render(scene, camera); },
  view: (y: number, p: number, d: number) => { yaw = y; pitch = p; far = d; },
  set: (o: { mood?: FaceMood; gaze?: Look; talk?: boolean; lively?: boolean; pointer?: [number, number] }) => {
    if (o.mood) one.motion.mood = o.mood;
    if (o.gaze) gaze = o.gaze;
    if (o.talk !== undefined) talking = o.talk;
    if (o.lively !== undefined) lively = o.lively;
    if (o.pointer) pointer.set(...o.pointer);
  },
  /** For pictures: so many seconds on, then one frame. */
  run: (seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
  },
};
