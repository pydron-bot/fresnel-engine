/**
 * Feature page: clothes that behave like clothes (`fresnel-engine/experimental`). Four people walk round and round in a
 * coat, a skirt and a scarf: what lies on the body bends and creases with it, what hangs is cloth in the wind.
 * URL: `?pace=stand|walk|run`, `?wind=`, `?wet=`, `?mud=`, `?tier=`, `?backend=webgl`, `?still=1`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { FaceMotion, LivelyFace, LivelyFaces, someFace } from '../../../src/kits/characters/index';
import { buildHumanoidRig } from '../../../src/assets/humanoid/rig';
import { buildHumanoidClips } from '../../../src/assets/humanoid/clips';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { BodyModel, ClothesMaterial, HungClothes, measuredDims, MeasuredPerson, MeasuredSkin, measureBody, type BodyBuild, type Garment, type HungPiece, feminineLook } from '../../../src/experimental/people';
import { ClothSim, ClothView, type ClothLook } from '../../../src/experimental/cloth';

const load = startLoading('clothes', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', query = new URLSearchParams(location.search);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.35;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('scene');
const model = new BodyModel(await (await fetch(new URL('../../../src/experimental/people/human.body', import.meta.url))).arrayBuffer());
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.05, 80);
scene.background = new THREE.Color(0xb4b6b2);
scene.fog = new THREE.Fog(0xb4b6b2, 18, 50);
scene.add(new THREE.HemisphereLight(0xe6ebf2, 0x6d655c, 1.4));
const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
sun.position.set(-5, 6, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.5, far: 25 });
sun.shadow.normalBias = 0.02;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x85827a, roughness: 0.95 }));
floor.receiveShadow = true;
scene.add(sun, floor);

const WALK = 1.35, RUN = 3.4, ROUND = 2.3;
let wind = Number(query.get('wind') ?? 3);
const sim = new ClothSim({ capacity: 8, columns: small ? 16 : 28, rows: small ? 8 : 12, full: small ? 2 : 6, passes: 4, ground: () => 0 }), view = new ClothView(sim, { near: 12 }), fabric = new ClothesMaterial({ creases: tier !== 'phone' }), faces = new LivelyFaces(4, 'standard', true);
scene.add(view.mesh, faces.mesh);

interface Look { name: string; build: BodyBuild; skin: number; hair: number; on: Garment[]; hung: (HungPiece & { look: ClothLook })[] }
const COAT = 0x4b4335, NAVY = 0x27304a;
const LOOKS: Look[] = [
  { name: 'coat', build: { feminine: -0.9, height: 1.82 }, skin: 0xc9977c, hair: 0x2b1c14, on: [{ kind: 'bottom', colour: 0x2d3036 }, { kind: 'shoes', colour: 0x1b1a19, hem: 0.13 }, { kind: 'top', colour: COAT, thick: 0.016, sleeve: 1, hem: 0.03, neck: 0.5 }, { kind: 'belt', colour: 0x2a241b }], hung: [{ kind: 'coat', length: 0.62, look: { colours: [COAT] } }, { kind: 'scarf', look: { colours: [0xa8432f, 0xe3d6b8] } }] },
  { name: 'skirt', build: { feminine: 1, height: 1.68 }, skin: 0x8a5a3c, hair: 0x120d0a, on: [{ kind: 'top', colour: 0xd9d2c3, sleeve: 0.4 }, { kind: 'shoes', colour: 0x5a2d22, hem: 0.12 }], hung: [{ kind: 'skirt', length: 0.6, wide: 2.1, look: { colours: [0x7a2f42] } }] },
  { name: 'long', build: { feminine: -0.8, height: 1.74, weight: 0.9 }, skin: 0xe0b090, hair: 0x8a6a40, on: [{ kind: 'bottom', colour: 0x54483a }, { kind: 'shoes', colour: 0x2a211a, hem: 0.1 }, { kind: 'top', colour: NAVY, thick: 0.016, sleeve: 1, hem: 0.03, neck: 0.5 }, { kind: 'belt', colour: 0x151a29 }], hung: [{ kind: 'coat', length: 0.85, wide: 1.4, look: { colours: [NAVY] } }] },
  { name: 'checks', build: { feminine: 1, height: 1.72, weight: -0.8 }, skin: 0xc08a66, hair: 0x5a5550, on: [{ kind: 'top', colour: 0x39463c, sleeve: 1, thick: 0.009, neck: 0.4 }, { kind: 'shoes', colour: 0x1d1c1b, hem: 0.28 }], hung: [{ kind: 'skirt', length: 0.72, wide: 1.45, look: { colours: [0x6a5a3e, 0x3c4636], pattern: 'checks', count: 12 } }, { kind: 'scarf', length: 1.7, look: { colours: [0xc9a13f], pattern: 'plain' } }] },
];

const people = LOOKS.map((l, i) => {
  const person = new MeasuredPerson(model, l.build), of = measureBody(person, 2), dims = measuredDims(person), rig = buildHumanoidRig(dims), clips = buildHumanoidClips(dims, [], { walkSpeed: WALK, runSpeed: RUN }), mixer = new THREE.AnimationMixer(rig.root);
  const play = (name: string): THREE.AnimationAction => { const a = mixer.clipAction(clips.find((c) => c.name === name)!); a.play(); a.time = (i * 0.37) % a.getClip().duration; return a; };
  const face = faces.add(new LivelyFace({ ...feminineLook(l.build.feminine, someFace(i + 5)), skin: l.skin, hair: l.hair, hairStyle: (['parted', 'tied', 'thinning', 'long'] as const)[i % 4] })), skin = new MeasuredSkin(person, of, fabric, { skin: l.skin, clothes: l.on, under: l.hung.some((h) => h.kind === 'skirt') ? 0.24 : 0, face }), group = new THREE.Group();
  group.add(rig.root, skin.mesh);
  scene.add(group);
  return { name: l.name, group, rig, skin, mixer, acts: { stand: play('Idle'), walk: play('Walk'), run: play('Run') }, clothes: null as HungClothes | null, of, look: l, at: (i / LOOKS.length) * Math.PI * 2, motion: new FaceMotion(i + 1) };
});
type Pace = 'stand' | 'walk' | 'run';
const PACES: Record<Pace, string> = { stand: 'Stand', walk: 'Walk', run: 'Run' };
let pace: Pace = (query.get('pace') as Pace) in PACES ? (query.get('pace') as Pace) : 'walk', costSkin = 0, costCloth = 0, speed = pace === 'stand' ? 0 : pace === 'walk' ? WALK : RUN;

const ahead = new THREE.Vector3(0, 0, 1), sideways = new THREE.Quaternion();
function move(dt: number): void {
  const want = pace === 'stand' ? 0 : pace === 'walk' ? WALK : RUN;
  speed += Math.min(2.5 * dt, Math.max(-2.5 * dt, want - speed));
  const run = Math.min(1, Math.max(0, (speed - WALK) / (RUN - WALK))), walk = Math.min(1, speed / WALK) - run;
  for (const p of people) {
    p.at += (speed / ROUND) * dt;
    p.group.position.set(Math.sin(p.at) * ROUND, 0, Math.cos(p.at) * ROUND);
    p.group.rotation.y = p.at + Math.PI / 2;
    p.acts.stand.setEffectiveWeight(1 - walk - run);
    p.acts.walk.setEffectiveWeight(walk).setEffectiveTimeScale(Math.min(1, speed / WALK + 0.05));
    p.acts.run.setEffectiveWeight(run);
    p.mixer.update(dt);
    // The hands swing past the skirt, not through it.
    const out = p.clothes?.armsOut ?? 0;
    p.rig.bones.upperArmL.quaternion.premultiply(sideways.setFromAxisAngle(ahead, out));
    p.rig.bones.upperArmR.quaternion.premultiply(sideways.setFromAxisAngle(ahead, -out));
    p.group.updateMatrixWorld(true);
    p.skin.take(p.rig.bones);
  }
}
move(0);
for (const p of people) {
  p.clothes = new HungClothes(sim, p.skin, p.of);
  for (const { look, ...piece } of p.look.hung) view.dress(p.clothes.hang(piece), look);
}

let yaw = 0.5, pitch = 0.1, far = 10.5, follow = -1;
const centre = new THREE.Vector3(0, 0.9, 0);
const sets = { wind: (v: number): void => { wind = v; }, wet: (v: number): void => { view.wet = fabric.wet = v; }, mud: (v: number): void => { fabric.dirt = v; } };
sets.wet(Number(query.get('wet') ?? 0));
sets.mud(Number(query.get('mud') ?? 0));
const eye = (i: number): void => { follow = i; far = i < 0 ? 10.5 : 4.6; pitch = i < 0 ? 0.1 : 0.05; yaw = i < 0 ? 0.5 : -0.9; };
const lab = createLab('clothes', [
  { kind: 'buttons', label: 'Pace', buttons: (Object.keys(PACES) as Pace[]).map((n, i) => ({ id: n, label: PACES[n], hotkey: `Digit${i + 1}`, onClick: () => { pace = n; } })) },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 14, step: 0.5, value: wind, unit: ' m/s', onInput: sets.wind },
  { kind: 'slider', id: 'wet', label: 'Wet', min: 0, max: 1, step: 0.05, value: view.wet, onInput: sets.wet },
  { kind: 'slider', id: 'mud', label: 'Mud', min: 0, max: 1, step: 0.05, value: fabric.dirt, onInput: sets.mud },
  { kind: 'buttons', label: 'Walk along with', buttons: [{ id: 'all', label: 'All', hotkey: 'KeyA', onClick: () => eye(-1) }, ...['Coat and scarf', 'Wide skirt', 'Long coat', 'Checks and scarf'].map((label, i) => ({ id: `p${i}`, label, hotkey: ['KeyC', 'KeyS', 'KeyL', 'KeyK'][i], onClick: () => eye(i) }))] },
], { tier });
lab.setBackend(info.backendName);

const fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) { const was = Math.hypot(f.x - other.x, f.y - other.y), is = Math.hypot(e.clientX - other.x, e.clientY - other.y); if (was > 1 && is > 1) far = Math.min(25, Math.max(0.8, (far * was) / is)); }
  else { yaw -= (e.clientX - f.x) * 0.006; pitch = Math.min(1.4, Math.max(-0.1, pitch + (e.clientY - f.y) * 0.005)); }
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => { fingers.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(25, Math.max(0.8, far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });

function update(dt: number): void {
  let t = performance.now();
  move(dt);
  for (const p of people) p.clothes!.follow();
  costSkin += (performance.now() - t - costSkin) * 0.05;
  const who = people[follow], turn = yaw + (who ? who.group.rotation.y : 0);
  if (who) centre.set(who.group.position.x, 0.9, who.group.position.z); else centre.set(0, 0.9, 0);
  camera.position.set(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 1.4 / Math.min(1.4, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(0.1, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  t = performance.now();
  sim.setWind(wind * 0.8, wind * 0.6);
  sim.update(dt);
  view.update(dt, camera);
  costCloth += (performance.now() - t - costCloth) * 0.05;
  for (const p of people) { p.motion.look(camera.position); p.motion.update(dt, p.skin.face!, p.skin.face!.matrix); }
  faces.update();
}

await load.step('shaders');
renderer.info.autoReset = false;
for (let i = 0; i < 60; i++) update(1 / 60);
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
lab.apply();
bindViewportResize(canvas, (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); });
let last = performance.now(), frames = 0, fps = 60, told = 0;
const still = query.has('still');
requestAnimationFrame(function each(t: number): void {
  requestAnimationFrame(each);
  if (still) return;
  fps += (1000 / Math.max(1, t - last) - fps) * 0.05;
  const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
  last = t;
  frames++;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (t - told < 200) return;
  told = t;
  lab.setStats(`${fps.toFixed(0)} fps · four people, ${sim.count} cloths in one draw · bodies ${costSkin.toFixed(2)} ms · cloth ${costCloth.toFixed(2)} ms`);
});
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, cloths: sim.count, awake: sim.awake, costSkin, costCloth }),
  people, sim, view, fabric, faces, renderer, camera, eye, set: (p: Pace) => { pace = p; },
  look: (y: number, p: number, d: number, i = follow) => { follow = i; yaw = y; pitch = p; far = d; },
  run: (seconds: number) => { for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60); update(0); renderer.info.reset(); renderer.render(scene, camera); },
};
