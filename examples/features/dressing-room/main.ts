import { measuring, meter } from '../compare/measure';
/**
 * Feature page: a dressing room (`fresnel-engine/characters`: `Wardrobe` and `Hands`). Pick a person, put a hat,
 * glasses and a backpack on them, and have them take a thing, walk, put it down, hand it to somebody else, or fall.
 * URL: `?who=crane`, `?thing=crate`, `?hat=cap`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { Wardrobe, type HandEvent, type HoldFit } from 'fresnel-engine/characters';
import { STAGE, startLoading } from '../loading';
import { moments } from '../moments';
import { createLab } from '../shell';
import { Person, type Steps } from './person';
import { light, Room, TABLE, type ThingName, type WornName } from './room';

const load = startLoading('dressing-room', [STAGE.renderer, STAGE.assets, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low';
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.style.touchAction = 'none';

await load.step('assets');
const ASSETS = '../../assets', scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.08, 60);
const room = new Room();
const PEOPLE = { dock: ['Dock worker', 'visitors/dock-worker'], crane: ['Crane operator', 'visitors/crane-operator'], he: ['Curbside, he', 'curbside/player'], she: ['Curbside, she', 'curbside/player_f'] } as const;
type Who = keyof typeof PEOPLE;
const people = {} as Record<Who, Person>;
await Promise.all([room.load(ASSETS), ...(Object.keys(PEOPLE) as Who[]).map(async (who) => {
  const gltf = await new GLTFLoader().loadAsync(`${ASSETS}/${PEOPLE[who][1]}.glb`);
  people[who] = new Person(PEOPLE[who][0], gltf.scene, gltf.animations, room.group, heard);
})]);

await load.step('scene');
light(scene, renderer, small ? 1024 : 2048);
room.build();
scene.add(room.group);

// ---- Who does what
const HOME = { x: -0.35, z: -1.05 }, OTHER = { x: 1.1, z: -1.15 };
let who: Who = 'dock', actor: Person = people.dock, other: Person = people.crane;
let thing: ThingName = 'mug', steps: Steps | null = null, said = '';
/** Hand to handle, mm: as it changes hands, and the most while it is held. */
const gaps: { what: string; thing: string; mm: number }[] = [];
let most = 0;
const a = new THREE.Vector3(), b = new THREE.Vector3();

function heard(p: Person, e: HandEvent): void {
  if (e.what === 'dropped') room.falls(e.thing, e.speed!);
  if (e.what === 'gave') [actor, other] = [other, actor];
  const name = [...room.things.values()].find((t) => t.object === e.thing)?.name ?? '';
  if (e.what === 'took' || e.what === 'received' || e.what === 'put') gaps.push({ what: e.what, thing: name, mm: e.off! });
  if (e.what !== 'gave') said = `${p.name}: ${{ took: 'taken', received: 'handed over', put: 'put down', dropped: 'dropped', missed: 'not reached' }[e.what]}`;
}

/** What is held hangs on its hand; how far from it, in mm? */
function gap(p: Person): number {
  let far = 0;
  for (const side of ['L', 'R'] as const) {
    const held = p.hands.held(side), grip = p.model.getObjectByName('grip' + side)!;
    if (!held) continue;
    const ends = (held.userData.fit as HoldFit).both;
    grip.getWorldPosition(a);
    far = Math.max(far, ends ? Math.min(...[ends.L, ends.R].map((e) => held.localToWorld(b.fromArray(e as unknown as number[])).distanceTo(a))) : held.getWorldPosition(b).distanceTo(a));
  }
  return far * 1000;
}

const idle = function* (p: Person): Steps { while (p.hands.busy) yield; };
/** To where `at` can be reached from, from the free side of the table. */
function* stand(p: Person, at: THREE.Object3D | THREE.Vector3): Steps {
  const to = at instanceof THREE.Vector3 ? at : at.getWorldPosition(new THREE.Vector3()), beside = to.z > -0.35;
  const from = p.model.position;
  if (beside && Math.hypot(from.x - to.x, from.z - to.z) > 1) yield* p.go(to.x, Math.min(to.z - 1, -0.85));
  const { x, z, yaw } = p.hands.standFor(at);
  yield* p.go(x, Math.min(z, to.y > 0.5 && Math.abs(to.x - TABLE.x) < TABLE.wide / 2 ? TABLE.z - TABLE.deep / 2 - 0.16 : z), yaw);
}
function* take(): Steps {
  const { object } = room.things.get(thing)!;
  if (actor.hands.held('R') ?? actor.hands.held('L')) yield* put();
  yield* stand(actor, object);
  if (actor.hands.take(object)) yield* idle(actor);
  else said = 'Out of reach';
}
function* put(): Steps {
  const held = actor.hands.held('R') ?? actor.hands.held('L');
  if (!held) return;
  const { home } = [...room.things.values()].find((t) => t.object === held)!;
  yield* stand(actor, home);
  if (actor.hands.put({ on: room.group, at: home, yaw: 0 })) yield* idle(actor);
  else said = 'Out of reach';
}
function* walk(): Steps {
  const from = actor.model.position, left = from.x < 0.2;
  for (const [x, z] of left ? [[-1.5, -1.1], [-1.1, -1.85], [0.35, -1.9], [0.2, -1.05]] : [[0.2, -1.05], [0.35, -1.9], [-1.1, -1.85], [-1.2, -1.1]]) yield* actor.go(x, z);
  yield* actor.turn(0);
}
function* give(): Steps {
  if (!(actor.hands.held('R') ?? actor.hands.held('L'))) yield* take();
  const held = actor.hands.held('R') ?? actor.hands.held('L');
  if (!held) return;
  const from = actor.model.position, to = other.model.position, way = Math.atan2(to.x - from.x, to.z - from.z), far = (held.userData.fit as HoldFit).both ? 1.12 : 0.9;
  yield* actor.go(to.x - Math.sin(way) * far, to.z - Math.cos(way) * far, way);
  yield* other.turn(way + Math.PI);
  const [one, two] = [actor, other];
  if (one.hands.give(two.hands)) { yield* idle(one); yield* idle(two); } else said = 'Out of reach';
  // (Now the other one has it.) Each turns to the front again.
  yield* actor.wait(0.3);
  yield* other.turn(0.35);
  yield* actor.turn(-0.35);
}
const fall = function* (): Steps { yield* actor.fall(); };
function* all(): Steps {
  for (const name of ['hat', 'glasses', 'pack'] as const) { lab.set(name, name === 'hat' ? 'hat' : true); yield* actor.wait(0.6); }
  yield* take();
  yield* walk();
  yield* put();
  yield* actor.wait(0.3);
  yield* take();
  yield* give();
  yield* actor.wait(0.5);
  yield* fall();
}
const MOVES = { all, take, walk, put, give, fall };
type MoveName = keyof typeof MOVES;
/** One thing after the other; a fall comes in between. */
function start(name: MoveName): void {
  if (steps && name !== 'fall') return;
  if (name === 'fall' && !actor.stands) return;
  said = '';
  steps = MOVES[name]();
  row.mark(name);
  row.hush();
}

// ---- What they wear
const wearing: Record<'hat' | 'glasses' | 'pack', WornName | null> = { hat: null, glasses: null, pack: null };
function wear(place: 'hat' | 'glasses' | 'pack', name: WornName | null, on: Person): void {
  const before = wearing[place];
  if (before) {
    Wardrobe.of(room.worn.get(before)!.object)?.takeOff(room.worn.get(before)!.object);
    room.hangUp(before);
  }
  wearing[place] = name;
  if (name) on.wardrobe.wear(room.worn.get(name)!.object);
}
/** Somebody else comes in, and gets dressed. */
function choose(next: Who): void {
  const clothes = { ...wearing }, partner: Who = next === 'dock' ? 'crane' : next === 'crane' ? 'dock' : next === 'he' ? 'she' : 'he';
  for (const place of ['hat', 'glasses', 'pack'] as const) wear(place, null, actor);
  for (const p of Object.values(people)) if (p.model.parent) p.leave();
  steps = null;
  for (const t of room.things.values()) { room.group.add(t.object); t.object.position.copy(t.home); t.object.rotation.set(0, 0, 0); }
  room.settle();
  who = next;
  actor = people[next];
  other = people[partner];
  actor.come(HOME.x, HOME.z, 0.1);
  other.come(OTHER.x, OTHER.z, -0.35);
  for (const place of ['hat', 'glasses', 'pack'] as const) if (clothes[place]) wear(place, clothes[place], actor);
  row?.mark('');
}

const row = moments([{ id: 'take', label: 'Take' }, { id: 'walk', label: 'Walk' }, { id: 'put', label: 'Put down' }, { id: 'give', label: 'Hand over' }, { id: 'fall', label: 'Fall' }, { id: 'all', label: 'Show all' }], 'Have them take the mug. Drag to look around', (id) => start(id as MoveName));
const lab = createLab('dressing-room', [
  { kind: 'select', id: 'who', label: 'Who', value: 'dock', options: (Object.keys(PEOPLE) as Who[]).map((w) => ({ value: w, label: PEOPLE[w][0] })), onChange: (v) => { if (v !== who || !actor.model.parent) choose(v as Who); } },
  { kind: 'section', label: 'Wears' },
  { kind: 'select', id: 'hat', label: 'On the head', value: 'none', options: [{ value: 'none', label: 'Nothing' }, { value: 'hat', label: 'Hard hat' }, { value: 'cap', label: 'Knit cap' }], onChange: (v) => wear('hat', v === 'none' ? null : (v as WornName), actor) },
  { kind: 'toggle', id: 'glasses', label: 'Glasses', value: false, hotkey: 'KeyG', onChange: (v) => wear('glasses', v ? 'glasses' : null, actor) },
  { kind: 'toggle', id: 'pack', label: 'Backpack', value: false, hotkey: 'KeyB', onChange: (v) => wear('pack', v ? 'pack' : null, actor) },
  { kind: 'section', label: 'Holds' },
  { kind: 'select', id: 'thing', label: 'Which thing', value: 'mug', options: [{ value: 'mug', label: 'Mug' }, { value: 'lantern', label: 'Lantern' }, { value: 'box', label: 'Tool box' }, { value: 'crate', label: 'Crate, in both hands' }], onChange: (v) => { thing = v as ThingName; } },
  { kind: 'buttons', label: 'Do', buttons: [
    { id: 'take', label: 'Take', hotkey: 'KeyT', onClick: () => start('take') }, { id: 'walk', label: 'Walk', hotkey: 'KeyW', onClick: () => start('walk') },
    { id: 'put', label: 'Put down', hotkey: 'KeyP', onClick: () => start('put') }, { id: 'give', label: 'Hand over', hotkey: 'KeyH', onClick: () => start('give') },
    { id: 'fall', label: 'Fall', hotkey: 'KeyF', onClick: () => start('fall') }, { id: 'all', label: 'Show all', hotkey: 'KeyA', onClick: () => start('all') }] },
], { tier });
lab.setBackend(info.backendName);

// ---- Camera: drag to turn, pinch or wheel to come closer.
let yaw = 0.24, pitch = 0.13, far = 5.1;
const centre = new THREE.Vector3(0.1, 0.95, -0.8), fingers = new Map<number, { x: number; y: number }>();
const clampFar = (v: number): number => Math.min(7, Math.max(0.5, v));
let follow = 0;
canvas.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  const second = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
  if (second) {
    const was = Math.hypot(f.x - second.x, f.y - second.y), now = Math.hypot(e.clientX - second.x, e.clientY - second.y);
    if (was > 1 && now > 1) far = clampFar((far * was) / now);
  } else {
    yaw = THREE.MathUtils.clamp(yaw - (e.clientX - f.x) * 0.006, -1.35, 1.35);
    pitch = THREE.MathUtils.clamp(pitch + (e.clientY - f.y) * 0.004, -0.08, 1.2);
  }
  f.x = e.clientX;
  f.y = e.clientY;
});
const lift = (e: PointerEvent): void => { fingers.delete(e.pointerId); };
canvas.addEventListener('pointerup', lift);
canvas.addEventListener('pointercancel', lift);
canvas.addEventListener('wheel', (e) => { e.preventDefault(); far = clampFar(far * Math.exp(e.deltaY * 0.0011)); }, { passive: false });

function look(dt: number): void {
  // Close up, go along with whoever has the thing.
  const near = THREE.MathUtils.smoothstep(4.2 - far, 0, 1.6);
  follow += (near - follow) * Math.min(1, dt * 4);
  actor.model.getObjectByName('chest')!.getWorldPosition(a).y -= 0.05;
  b.set(0.1, 0.95, -0.8).lerp(a, follow);
  centre.lerp(b, Math.min(1, dt * 5));
  camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(far * Math.max(1, 1.25 / Math.max(0.55, innerWidth / innerHeight))).add(centre);
  camera.position.y = Math.max(0.15, camera.position.y);
  camera.lookAt(centre);
  const { left, right, top, bottom } = lab.insets();
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - top) / 2, innerWidth, innerHeight);
  camera.updateMatrixWorld();
}

let cost = 0;
function update(dt: number): void {
  if (steps?.next().done) { steps = null; row.mark(''); }
  const t = performance.now();
  actor.update(dt);
  other.update(dt);
  actor.hands.update(dt);
  other.hands.update(dt);
  cost += (performance.now() - t - cost) * 0.05;
  room.update(dt);
  room.group.updateMatrixWorld(true);
  most = Math.max(most, Math.max(gap(actor), gap(other)));
  look(dt);
}

let frames = 0, fps = 60, last = measuring ? 0 : performance.now(), told = 0;
let still = false;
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
  const g = gaps.at(-1);
  lab.setStats(`${fps.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · people ${cost.toFixed(2)} ms${g ? ` · hand to handle ${g.mm.toFixed(1)} mm` : ''}${said ? ` · ${said}` : ''}`);
}

await load.step('shaders');
renderer.info.autoReset = false;
// Everybody and everything once, so that nobody has to be prepared as they come in.
for (const p of Object.values(people)) p.come(0, -1, 0);
await renderer.compileAsync(scene, camera);
renderer.render(scene, camera);
choose('dock');
lab.apply();
update(1 / 60);
renderer.render(scene, camera);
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
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, actor: actor.name, other: other.name, held: [...room.things.values()].filter((t) => Wardrobe.of(t.object)).map((t) => t.name), busy: !!steps, said, gaps, most, cost }),
  lab, renderer, scene, camera, people, room, start, choose,
  view: (y: number, p: number, d: number) => { yaw = y; pitch = p; far = d; },
  /** For pictures: the page's own clock stands still from here on; so many seconds pass, then one frame. */
  run: (seconds: number) => {
    still = true;
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) update(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
  },
  /** On until they are done with what they do. */
  finish: (limit = 60) => {
    still = true;
    let t = 0;
    for (; steps && t < limit; t += 1 / 60) update(1 / 60);
    renderer.info.reset();
    renderer.render(scene, camera);
    return t;
  },
};
