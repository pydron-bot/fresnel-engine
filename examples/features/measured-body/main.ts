/**
 * Feature page: a body measured from a real shape (`fresnel-engine/experimental`), with a face that moves and hair. The
 * same motion on today's body and on it, or ten builds from one file, each with its own bones, weights and strength,
 * pushed alike.
 * URL: `?scene=stand|shove|steps|up|kneel|overhead|bend|ten|face|people|heads`, `?same=1` (one hair, one shirt), `?tier=`, `?backend=webgl`, `?still=1`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, DmsSupervisor, FaceMotion, HAIR_STYLES, LivelyFace, LivelyFaces, someFace, type ArticulatedEnvironment, type BoxCollider3D } from '../../../src/kits/characters/index';
import { buildHumanoid, mergeRigidParts } from '../../../src/assets/humanoid';
import { buildHumanoidRig } from '../../../src/assets/humanoid/rig';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { BodyModel, bodyMeasures, feminineLook, MEASURED_BODY_TUNE, MeasuredPerson, MeasuredSkin, measureBody, type BodyBuild, type MeasuredBody } from '../../../src/experimental/people';
import { TEN, TWELVE } from './builds';

const load = startLoading('measured-body', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
scene.background = new THREE.Color(0xaab4bd);
scene.fog = new THREE.Fog(0xaab4bd, 18, 50);
scene.add(new THREE.HemisphereLight(0xdfe9f4, 0x6d655c, 1.5));
const sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
sun.position.set(-4, 7, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 0.5, far: 25 });
sun.shadow.normalBias = 0.02;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8b8e8c, roughness: 0.95 }));
floor.receiveShadow = true;
const grid = new THREE.GridHelper(40, 40, 0x70757a, 0x7c8186);
grid.position.y = 0.002;
scene.add(sun, floor, grid);

// ---- Steps to fall down, for each its own flight.
const STEPS = 7, RISE = 0.17, TREAD = 0.29, TOP = STEPS * RISE;
const flight = (x: number): BoxCollider3D[] => [
  { cx: x, cy: TOP / 2, cz: -1.2, hx: 0.75, hy: TOP / 2, hz: 1.2 },
  ...Array.from({ length: STEPS - 1 }, (_, i) => { const h = (STEPS - 1 - i) * RISE; return { cx: x, cy: h / 2, cz: (i + 0.5) * TREAD, hx: 0.75, hy: h / 2, hz: TREAD / 2 }; }),
];
const stairs = new THREE.Group(), stone = new THREE.MeshStandardNodeMaterial({ color: 0xa59f94, roughness: 0.9 });
scene.add(stairs);

/** One body with its own DMS, and what is seen of it. */
interface Actor { rig: ArticulatedHumanoid; dms: DmsSupervisor; env: ArticulatedEnvironment; show(alpha: number): void; group: THREE.Object3D; name: string }
const SPREAD = 1.7;

// ---- Today's person: the engine's own parts on its 18 bones.
const today = buildHumanoid('measured_today', { hair: 'default', palette: { skin: [201, 151, 124], hair: [44, 34, 28], shirt: [58, 111, 150], pants: [59, 64, 72], shoes: [34, 36, 42], badge: [58, 111, 150], accent: [58, 111, 150], lens: [24, 30, 42] } });
const slots = new Map<string, THREE.MeshStandardNodeMaterial>();
const PALETTE: Record<string, number> = { skin: 0xc9977c, hair: 0x2c221c, shirt: 0x3a6f96, pants: 0x3b4048, shoes: 0x22242a };
function todays(): { root: THREE.Object3D; rig: ReturnType<typeof buildHumanoidRig> } {
  const rig = buildHumanoidRig(today.dims), root = new THREE.Group();
  for (const part of today.parts) {
    if (part.lod !== 0 || part.variant !== undefined) continue;
    let mat = slots.get(part.slot);
    if (!mat) slots.set(part.slot, (mat = new THREE.MeshStandardNodeMaterial({ name: part.slot, color: PALETTE[part.slot] ?? 0x3a6f96, roughness: 0.75 })));
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    rig.bones[part.bone].add(mesh);
  }
  // As the games have it: one skinned mesh for each material, bending at the joints.
  for (const m of mergeRigidParts(rig.root)) m.frustumCulled = false;
  root.add(rig.root);
  return { root, rig };
}
const fabric = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72 });
// ---- One draw for all the faces.
const faces = new LivelyFaces(12, 'standard', true), motions: FaceMotion[] = [];
scene.add(faces.mesh);
const TONES = [0xc9977c, 0xc08a66, 0x8a5a3c, 0xe0b090, 0x6a4430], HAIRS = [0x2b1c14, 0x4a3020, 0x120d0a, 0x8a6a40, 0x5a5550], SHIRTS = [0x3a6f96, 0x7c4a3a, 0x4c6b4a, 0x6b5a80, 0xa08a4a];

/** Its measures are kept: the ten are made once. */
const made = new Map<string, { person: MeasuredPerson; of: MeasuredBody }>();
const bodyOf = (name: string, build: BodyBuild): { person: MeasuredPerson; of: MeasuredBody } => {
  let got = made.get(name);
  if (!got) { const person = new MeasuredPerson(model, build); made.set(name, (got = { person, of: measureBody(person, 2) })); }
  return got;
};
const newRig = (name: string, build: BodyBuild): ArticulatedHumanoid => { const { person, of } = bodyOf(name, build); return new ArticulatedHumanoid(undefined, undefined, bodyMeasures(person, of)); };

let actors: Actor[] = [], skins: MeasuredSkin[] = [];
type Name = 'stand' | 'shove' | 'steps' | 'up' | 'kneel' | 'overhead' | 'bend' | 'ten' | 'face' | 'people' | 'heads';
const NAMES: Record<Name, string> = { stand: 'Stand', shove: 'Shove', steps: 'Fall down steps', up: 'Get up', kneel: 'Kneel', overhead: 'Arms overhead', bend: 'Everything bent', ten: 'Ten builds', face: 'Their faces', people: 'Women and men', heads: 'Women and men, faces' };
let same = query.has('same'), playing: Name = 'stand', clock = 0, script: ((f: number) => void) | null = null, frame = 0, cost = 0;
/** Held poses: turns by part, in the frame of the part before it. About X a hanging limb goes back, below 0 to the front. */
type Turns = Partial<Record<keyof typeof B, [number, number, number]>>;
const HELD: Partial<Record<Name, Turns>> = {
  kneel: { THIGH_L: [-1.45, 0, 0.08], SHIN_L: [1.45, 0, 0], FOOT_L: [0, 0, 0], THIGH_R: [0.05, 0, 0], SHIN_R: [1.62, 0, 0], FOOT_R: [0.75, 0, 0], TOE_R: [-0.8, 0, 0], SPINE: [0.12, 0, 0], CHEST: [0.12, 0, 0], HEAD: [0.15, 0, 0], UPPER_ARM_L: [-0.7, 0, 0.1], LOWER_ARM_L: [-0.9, 0, 0], UPPER_ARM_R: [0.1, 0, -0.12], LOWER_ARM_R: [-0.35, 0, 0] },
  overhead: { CLAVICLE_L: [0, 0, 0.3], CLAVICLE_R: [0, 0, -0.3], UPPER_ARM_L: [0, 0, 2.45], UPPER_ARM_R: [-2.6, 0, -0.15], LOWER_ARM_L: [-0.3, 0, 0], LOWER_ARM_R: [-0.3, 0, 0], CHEST: [-0.1, 0, 0], HEAD: [-0.25, 0, 0] },
  bend: { UPPER_ARM_L: [-1.2, 0, 0.35], LOWER_ARM_L: [-2.3, 0, 0], UPPER_ARM_R: [-0.3, 0, -1.35], LOWER_ARM_R: [-1.55, 0, 0], HAND_R: [0.5, 0, 0], THIGH_L: [-1.9, 0, 0.15], SHIN_L: [2.2, 0, 0], FOOT_L: [0.4, 0, 0], SPINE: [0.25, 0.2, 0], CHEST: [0.25, 0.2, 0], HEAD: [0, -0.4, 0] },
};
const PARENT: number[] = [];
{ const r = new ArticulatedHumanoid(); r.bodies.forEach((b) => { PARENT[b.index] = b.parent; }); }

function hold(rig: ArticulatedHumanoid, turns: Turns, x: number): void {
  rig.resetStanding(x, 0, 0, 0);
  const world: THREE.Quaternion[] = [], own = (i: number): THREE.Quaternion => {
    if (world[i]) return world[i];
    const t = turns[(Object.keys(B) as (keyof typeof B)[]).find((k) => B[k] === i)!] ?? [0, 0, 0], q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...t, 'ZYX'));
    return (world[i] = PARENT[i] < 0 ? q : own(PARENT[i]).clone().multiply(q));
  };
  const v = new THREE.Vector3(), placed = new Set<number>([B.PELVIS]);
  rig.bodies[B.PELVIS].quat.copy(own(B.PELVIS));
  while (placed.size < rig.bodies.length) for (const j of rig.joints) {
    if (placed.has(j.child) || !placed.has(j.parent)) continue;
    const a = rig.bodies[j.parent], b = rig.bodies[j.child];
    b.quat.copy(own(j.child));
    b.pos.copy(j.localAnchorB).applyQuaternion(b.quat).negate().add(v.copy(j.localAnchorA).applyQuaternion(a.quat)).add(a.pos);
    placed.add(j.child);
  }
  let low = Infinity;
  for (const b of rig.bodies) for (const p of b.probes) low = Math.min(low, v.set(p[0], p[1], p[2]).applyQuaternion(b.quat).add(b.pos).y - p[3]);
  for (const b of rig.bodies) b.pos.y -= low;
}

function play(name: Name): void {
  playing = name;
  clock = frame = 0;
  script = null;
  for (const a of actors) scene.remove(a.group);
  for (const s of skins) { faces.remove(s.face!); s.dispose(); }
  motions.length = 0;
  actors = [];
  skins = [];
  stairs.clear();
  const twelve = name === 'people' || name === 'heads', ten = twelve || name === 'ten' || name === 'face', list: { name: string; build: BodyBuild; kind: 'today' | 'measured' }[] = ten
    ? (twelve ? TWELVE : TEN).map((t) => ({ ...t, kind: 'measured' as const }))
    : [{ name: 'today', build: {}, kind: 'today' }, { name: 'average', build: {}, kind: 'measured' }];
  let lead: Actor | null = null;
  list.forEach((l, i) => {
    const row = name === 'heads' ? +(i > 5) : 0, x = name === 'heads' ? ((i % 6) - 2.5) * 0.46 : (i - (list.length - 1) / 2) * (name === 'face' ? 0.75 : twelve ? 0.95 : ten ? 1.15 : SPREAD), boxes = name === 'steps' ? flight(0) : [], env: ArticulatedEnvironment = { heightAt: () => 0, boxes };
    // The two bodies share one motion, worked out once, so that only the skin differs.
    const own = ten || !lead, rig = own ? newRig(ten ? l.name : 'average', l.build) : lead!.rig, dms = own ? new DmsSupervisor(rig) : lead!.dms;
    if (own) dms.tunables.load(MEASURED_BODY_TUNE);
    if (own) { rig.resetStanding(0, name === 'steps' ? TOP : 0, name === 'steps' ? -0.25 : 0, 0); dms.reset(0); if (HELD[name]) hold(rig, HELD[name]!, 0); }
    let group: THREE.Object3D, show: (alpha: number) => void;
    if (l.kind === 'today') {
      const t = todays();
      group = t.root;
      show = (alpha) => rig.poseHumanoidRig(t.rig.bones, alpha);
    } else {
      const { person, of } = bodyOf(ten ? l.name : 'average', l.build), plain = same && twelve, tone = TONES[(plain ? 0 : i) % TONES.length], face = faces.add(new LivelyFace({ ...someFace(i + 3), ...feminineLook(l.build.feminine, someFace(i + 3)), skin: tone, hair: HAIRS[(plain ? 0 : i) % HAIRS.length], hairStyle: plain ? 'parted' : twelve ? (l.build.feminine! > 0 ? (['long', 'tied', 'curly', 'long', 'locs', 'tied'] as const)[i % 6] : (['parted', 'buzz', 'curly', 'thinning', 'shaved', 'parted'] as const)[i % 6]) : HAIR_STYLES[(i * 3 + 1) % HAIR_STYLES.length] })), skin = new MeasuredSkin(person, of, fabric, { skin: tone, clothes: [{ kind: 'bottom', colour: 0x3b4048 }, { kind: 'top', colour: SHIRTS[(plain ? 0 : i) % SHIRTS.length], sleeve: plain ? 0.4 : [0.4, 1, 0.35][i % 3] }, { kind: 'shoes', colour: 0x22242a }], face });
      skins.push(skin);
      motions.push(new FaceMotion(i + 1));
      group = new THREE.Group();
      group.add(skin.mesh);
      show = (alpha) => skin.follow(rig, alpha);
    }
    group.position.x = x;
    // Heads side by side at one height.
    if (name === 'heads') { group.position.y = 1.62 - bodyOf(l.name, l.build).person.height * 0.94 + (row ? -0.52 : 0); group.position.z = row ? 0 : -0.7; }
    scene.add(group);
    if (name === 'steps') for (const b of flight(x)) { const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.hx * 2, b.hy * 2, b.hz * 2), stone); mesh.position.set(b.cx, b.cy, b.cz); mesh.castShadow = mesh.receiveShadow = true; stairs.add(mesh); }
    const a: Actor = { rig, dms, env, group, show, name: l.name };
    actors.push(a);
    lead ??= a;
  });
  const every = [...new Set(actors.map((a) => a.rig))], push = (dir: [number, number, number], speed: number, from: number, frames: number) => (f: number): void => { if (f >= from && f < from + frames) for (const r of every) r.applyImpulseAtBody(B.CHEST, new THREE.Vector3(...dir).normalize().multiplyScalar((speed * r.totalMass) / frames)); };
  if (name === 'shove') script = push([0.5, 0, -1], 0.75, 30, 8);
  if (name === 'steps') script = push([0.12, 0, 1], 2.3, 30, 8);
  if (name === 'up') script = push([0.3, 0, -1], 2.6, 20, 8);
  // The same shove in newton-seconds for all ten: the light ones feel it more.
  if (name === 'ten') script = (f) => { if (f >= 30 && f < 38) for (const r of every) r.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 130 / 8)); };
  eye(name);
  show(1);
}

let yaw = 0, pitch = 0, far = 6;
const centre = new THREE.Vector3();
function eye(name: Name): void {
  const [y, p, d, ...c] = ({ stand: [0.25, 0.06, 7.2, 0, 0.92, 0], shove: [0.5, 0.1, 8, 0, 0.9, -0.3], steps: [1.0, 0.16, 10.5, 0, 0.9, 1.2], up: [0.6, 0.18, 8.6, 0, 0.6, -0.7], kneel: [0.7, 0.08, 7, 0, 0.6, 0], overhead: [0.2, 0.04, 8.2, 0, 1.1, 0], bend: [0.6, 0.05, 7.4, 0, 0.9, 0], ten: [0.12, 0.1, 15.5, 0, 0.9, 0], face: [0.35, 0.02, 3.2, 0.4, 1.58, 0], people: [0.12, 0.08, 15.5, 0, 0.9, 0], heads: [0, 0, 3.2, 0, 1.36, -0.35] } as Record<Name, number[]>)[name];
  yaw = y; pitch = p; far = d;
  // Faces near by want a finer shadow.
  const wide = name === 'heads' ? 2 : name === 'face' ? 4 : 7;
  Object.assign(sun.shadow.camera, { left: -wide, right: wide, top: wide * 0.8, bottom: -wide * 0.8 });
  sun.shadow.camera.updateProjectionMatrix();
  centre.set(c[0], c[1], c[2]);
}
const lab = createLab('measured-body', [
  { kind: 'buttons', label: 'The same motion, two bodies', buttons: (Object.keys(NAMES) as Name[]).map((n, i) => ({ id: n, label: NAMES[n], hotkey: `Digit${(i + 1) % 10}`, onClick: () => play(n) })) },
  { kind: 'toggle', id: 'same', label: 'Women and men: one hair, one shirt', value: same, onChange: (v: boolean) => { same = v; play(playing); } },
], { tier });
lab.setBackend(info.backendName);

const fingers = new Map<number, { x: number; y: number }>();
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (other) { const was = Math.hypot(f.x - other.x, f.y - other.y), is = Math.hypot(e.clientX - other.x, e.clientY - other.y); if (was > 1 && is > 1) far = Math.min(30, Math.max(0.6, (far * was) / is)); }
  else { yaw -= (e.clientX - f.x) * 0.006; pitch = Math.min(1.4, Math.max(-0.1, pitch + (e.clientY - f.y) * 0.005)); }
  f.x = e.clientX;
  f.y = e.clientY;
});
for (const end of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(end, (e) => { fingers.delete(e.pointerId); });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = Math.min(30, Math.max(0.6, far * Math.exp(e.deltaY * 0.0011))); }, { passive: false });

const show = (alpha: number): void => { for (const a of actors) a.show(alpha); };
function update(dt: number): void {
  clock += dt;
  if (!HELD[playing]) while (clock >= 1 / 60) {
    clock -= 1 / 60;
    script?.(frame++);
    for (const rig of new Set(actors.map((a) => a.rig))) { const a = actors.find((o) => o.rig === rig)!; a.dms.step(1 / 60, a.env); }
  }
  const t = performance.now();
  show(HELD[playing] ? 1 : Math.min(1, clock * 60));
  cost += (performance.now() - t - cost) * 0.05;
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 1.4 / Math.min(1.4, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(0.1, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
  skins.forEach((s, i) => { motions[i].look(camera.position); motions[i].update(dt, s.face!, s.face!.matrix); });
  faces.update();
}

await load.step('shaders');
const asked = query.get('scene') as Name | null;
play(asked && asked in NAMES ? asked : 'stand');
renderer.info.autoReset = false;
update(1 / 60);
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
  lab.setStats(`${fps.toFixed(0)} fps · ${playing === 'ten' || playing === 'face' ? 'ten builds, the same shove' : 'left: today · right: measured'} · skin ${cost.toFixed(2)} ms`);
});
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, scene: playing, bodies: actors.length, cost }),
  play, actors: () => actors, skins: () => skins, faces, lab, renderer, camera,
  look: (y: number, p: number, d: number, at: [number, number, number]) => { yaw = y; pitch = p; far = d; centre.set(...at); },
  run: (seconds: number) => { for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60); update(0); renderer.info.reset(); renderer.render(scene, camera); },
};
