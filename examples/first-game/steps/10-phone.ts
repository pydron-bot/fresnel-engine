// Night Round, step 10: made for a phone.
import * as THREE from 'three/webgpu';
import { normalView, uv } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AudioBus, CollisionWorld, EngineLoop, GameCameraRig, InputManager, ParticleSystem,
  QualityManager, SeededRandom, TerrainSystem, TouchControls,
} from 'fresnel-engine';
import { CharacterActor, mergeRigidParts } from 'fresnel-engine/characters';
import { VehicleActor } from 'fresnel-engine/vehicles';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky, type FoliagePlant,
} from 'fresnel-engine/webgpu';

const { smoothstep } = THREE.MathUtils; // 0 below the first number, 1 above the second, smooth between
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 2000);
const settings = { grade: 'vivid', contactShadows: false }; // (these draw stripes when the sun is low)
const pipeline = await GamePipeline.create(scene, camera, { settings });
const sky = new GameSky(scene, pipeline, { hour: 19.3, timeOfDay: 'keyframes' });
sky.aerosol = 3; // haze: a big glow round the low sun

// The trail is a wavy ring round the hills. How many metres is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035) + 2 * Math.sin(x * 0.09 + z * 0.06);
  const hills = (8 + waves) * (0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30)); // flatter by the trail
  const west = Math.max(0, -x); // no mountains there: that is where the sun sets
  const peaks = 95 + 35 * Math.sin(x * 0.031 + 1) * Math.sin(z * 0.037) + 12 * Math.sin(x * 0.11);
  return hills + peaks * smoothstep(Math.hypot(x, z) - west, 110, 290);
}
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4), // bare earth on the trail
});
ground.mesh.castShadow = false; // hills this soft throw no shadow worth drawing them twice

// 900 trees, anywhere but on the trail. The same seed gives the same wood every time.
const random = new SeededRandom(7);
function plant(kind: FoliagePlant['kind'], x: number, z: number, scale: number): FoliagePlant {
  // `turn` and `seed`: any numbers that differ, so that no two plants look alike.
  return { kind, x, y: heightAt(x, z), z, scale, turn: x % 6, seed: Math.abs(z % 1) };
}
const woods = ['birch', 'maple', 'spruce', 'spruce'] as const;
const trees: FoliagePlant[] = [];
while (trees.length < 900) {
  const x = random.range(-220, 220), z = random.range(-220, 220);
  if (offTrail(x, z) > 9) trees.push(plant(woods[random.int(4)], x, z, random.range(0.7, 1.1)));
}

// How much can this machine draw? A phone may have a little more grass than the engine gives it.
const budget = { ...FOLIAGE_BUDGETS[pipeline.tier] };
budget.cover = Math.max(32, budget.cover); // grown as far as this, in metres
budget.low = Math.max(0.8, budget.low); // seen as far as this, 1 is the whole way
budget.coverDensity = Math.max(0.8, budget.coverDensity);

// Grass grows only near the camera, a square at a time: `cover` says what stands in a square.
const wind = buildWind();
const plants = new FoliageField({
  budget, season: 'autumn', wind, plants: trees,
  kinds: ['grass', 'flowers'], coverPerKind: 5000,
  cover: (left, top, side, density) => {
    const random = new SeededRandom(left * 1000 + top); // the same grass when we come back
    return Array.from({ length: 5000 * density }, () => {
      const x = left + random.next() * side, z = top + random.next() * side;
      return plant(random.next() < 0.96 ? 'grass' : 'flowers', x, z, random.range(0.5, 1));
    }).filter(({ x, z }) => offTrail(x, z) > 3);
  },
});
scene.add(plants.group);
plants.prepare(pipeline.renderer); // trees far away are pictures: take them now

// Nobody walks through a tree.
const walls = new CollisionWorld();
trees.forEach((tree, i) => walls.addCircle(`tree ${i}`, tree.x, tree.z, 0.45));
for (const side of [-230, 230]) { // nor out of the world: four long walls that nobody sees
  walls.addBoxCenter(`wall x ${side}`, side, 0, 4, 464);
  walls.addBoxCenter(`wall z ${side}`, 0, side, 464, 4);
}

// The walker, and a lantern to see by.
const start = new THREE.Vector3(20, 0, 71); // on the trail, with the sunset ahead
const walker = new CharacterActor(scene, heightAt, start);
const model = await new GLTFLoader().loadAsync('walker.glb');
mergeRigidParts(model.scene); // drawn a colour at a time, not a part at a time
walker.attachSkinnedModel(model.scene, model.animations);
walker.yaw = -1.5; // an angle in radians: 0 is south, -1.5 nearly west
const lantern = new THREE.PointLight(0xffb060, 6, 22);
scene.add(lantern);

// Six beacons beside the trail. Each is a stone bowl on a foot, with a beam of light over it.
const outline = [ // how wide, and how high
  [0.8, -1], [0.5, 0.4], [0.4, 1.5], [0.95, 2], [0.8, 2], [0, 1.7],
];
const bowl = new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), 12);
const stone = new THREE.MeshStandardNodeMaterial({ color: 0x8d8478, roughness: 0.9 });
const column = new THREE.CylinderGeometry(1.4, 0.5, 60, 16, 1, true).translate(0, 32, 0);
const needle = new THREE.ConeGeometry(0.12, 60, 8).translate(0, 32, 0);
const BLUE = 0x6fb0ff, GOLD = 0xffa040;
const beacons = Array.from({ length: 6 }, (_, i) => {
  const angle = 3.2 + (i * Math.PI) / 3, away = trailRadius(angle) + 6;
  const x = away * Math.cos(angle), z = away * Math.sin(angle);
  const beam = new THREE.MeshBasicNodeMaterial({ color: BLUE, transparent: true, depthWrite: false });
  beam.opacityNode = uv().y.oneMinus().mul(normalView.z.pow(3)); // gone at the top and at the sides
  const core = new THREE.MeshBasicNodeMaterial();
  core.color = beam.color; // one colour for both: they change together
  const mesh = new THREE.Mesh(bowl, stone);
  mesh.add(new THREE.Mesh(column, beam), new THREE.Mesh(needle, core));
  mesh.position.set(x, heightAt(x, z), z);
  scene.add(mesh);
  walls.addCircle(`beacon ${i}`, x, z, 0.9);
  return { place: mesh.position, beam, lit: false };
});

// Fire: small lights that rise and fade, and one lamp for all. It shines at the beacon we are near.
const fire = new ParticleSystem(scene);
pipeline.hideFromPrePass(...fire.meshes); // what you can see through has no place in the depth picture
const glow = new THREE.PointLight(GOLD, 0, 40);
scene.add(glow);
function burn(place: THREE.Vector3): void {
  const { x, y, z } = place;
  fire.emit({
    x: x + Math.random() - 0.5, y: y + 2, z: z + Math.random() - 0.5, vx: 0, vy: 2.5, vz: 0,
    life: 0.9, sizeStart: 1.1, sizeEnd: 0.1, colorStart: GOLD, colorEnd: 0xd02800, additive: true,
  });
  if (camera.position.distanceTo(place) > 30) return;
  glow.position.set(x, y + 4, z);
  glow.intensity = 90 + 30 * Math.random(); // it flickers
}

const element = (id: string) => document.getElementById(id)!; // the words over the game: see index.html

// The car stands beside the trail.
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(12, 0, 75));
car.yaw = -1.5;
const headlights = new THREE.SpotLight(0xfff0d0, 0, 70, 0.5, 0.6);
headlights.position.set(0, 1, 2);
headlights.target.position.set(0, 0, 20); // they shine from the car to a place ahead of it
car.group.add(headlights, headlights.target);

// The hut, with a wall round it that the car and the walker feel.
const paint = (color: number) => new THREE.MeshStandardNodeMaterial({ color, roughness: 0.9 });
const hut = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 6), paint(0x7c3b2a));
const roof = new THREE.Mesh(new THREE.ConeGeometry(7, 3, 4).rotateY(Math.PI / 4), paint(0x3a3430));
roof.position.y = 4.5;
hut.add(roof);
hut.position.set(4, heightAt(4, 82) + 1, 82);
for (const x of [-2, 2]) {
  const lamplight = new THREE.MeshBasicNodeMaterial({ color: 0xffb050 });
  const pane = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.1), lamplight);
  pane.position.set(x, 0, -3); // on the side of the trail
  hut.add(pane);
}
scene.add(hut);
walls.addBoxCenter('hut', 4, 82, 8, 6);

let driving = false;
function changeSeat(): void {
  if (!driving && walker.position.distanceTo(car.position) > 6) return; // too far to get in
  driving = !driving;
  walker.group.visible = !driving;
  const side = new THREE.Vector3(2.2, 0, 0).applyQuaternion(car.group.quaternion);
  walker.position.copy(car.position).add(side);
  walker.resetInterpolation();
}

// The keys, the mouse, and a camera that follows.
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
// On a touch screen: a stick and two buttons. Dragging anywhere else looks round.
const touch = new TouchControls([
  { id: 'car', label: 'Car', accent: true, onPress: () => state === 'playing' && changeSeat() },
  { id: 'run', label: 'Run', hold: true },
]);
function readControls(dt: number) {
  const pressed = input.poll(dt), { moveX, moveY, holds } = touch.state;
  pressed.moveX += moveX;
  pressed.moveY += moveY;
  pressed.boost ||= holds.run;
  return pressed;
}
let keys = readControls(0);
const getIn = touch.visible ? 'Tap Car to get in' : 'E: get in the car';
// Too slow for this machine? Then draw less.
const quality = new QualityManager({
  initial: pipeline.tier, maxTier: pipeline.tier, notifyInitial: false,
  onChange: (tier) => pipeline.setQuality(tier),
  canChange: () => state !== 'playing', // it takes a moment: do it behind a card
});
const rig = new GameCameraRig(camera, heightAt);
rig.yaw = 1.5; // west, like the walker's -1.5: a camera looks the other way along its angle
rig.pitch = 0.16;
rig.feel = { surge: 1, speed: 1, lean: 1, shake: 1 }; // it feels the car speed up, turn and hit things

// The game: light all six before dark.
const EVENING = 90; // seconds: we have a car now
let state: 'title' | 'playing' | 'won' | 'lost' = 'title';
let left = EVENING;
const audio = new AudioBus();
const tune = (...notes: number[]) =>
  notes.forEach((note, i) => setTimeout(() => audio.playChime(note), i * 140));
function begin(): void {
  if (!audio.isEnabled) audio.toggle(); // browsers allow sound only after a tap or a key: this is one
  tune(0, 2);
  state = 'playing';
  left = EVENING;
  glow.intensity = 0;
  for (const beacon of beacons) {
    beacon.lit = false;
    beacon.beam.color.set(BLUE);
  }
  if (driving) changeSeat();
  walker.position.copy(start);
  car.position.set(12, 0, 75);
  car.yaw = -1.5;
  car.speed = 0;
  car.resetInterpolation();
  walker.resetInterpolation(); // jump there, don't glide
  rig.yaw = 1.5;
  rig.snap();
  element('card').hidden = true;
}
function card(title: string, text: string, button: string): void {
  element('title').textContent = title;
  element('text').textContent = text;
  element('go').textContent = button;
  element('card').hidden = false;
}
element('go').onclick = begin;
const help = touch.visible
  ? 'Left thumb: walk and drive\nRight thumb: look round'
  : 'W A S D: walk and drive · Shift: run · E: the car · Drag: look round';
card('Night Round', `Six beacons stand on the hills. Light them all before dark.\n${help}`, 'Start');

await pipeline.prewarm(); // get everything ready now, or it stutters later
let time = 0;
const noBoat = new THREE.Vector4(); // the wind can also come from a boat. We have none
new EngineLoop({
  // Movement: 60 times a second on every screen.
  onFixedUpdate(dt) {
    time += dt;
    const playing = state === 'playing';
    const { moveX, moveY, boost, jump } = keys;
    const walk = { moveX, moveY, sprint: boost, jump, cameraYaw: rig.yaw };
    walker.update(dt, time, playing && !driving ? walk : null, walls);
    const drive = { throttle: moveY, steer: moveX, handbrake: keys.handbrake, boost };
    const { sunDir, sunColor, night } = sky;
    // The empty list is for trees, but ours are in `walls`.
    const hit = car.update(dt, playing && driving ? drive : null, sunDir, sunColor, night, [], walls);
    if (hit) car.yaw -= moveX * 2 * dt; // against a wall the wheel still turns it, or it would stick there
    if (hit && Math.abs(car.speed) > 2) {
      rig.addShake(0.5);
      audio.playImpact();
    }
    const { x, y, z } = car.position;
    if (car.speed > 8 && Math.abs(moveX) > 0.5) fire.emitTireSmoke(x, y, z, 0, 0); // in a bend
    walker.poseClip = state === 'won' ? 'Cheer' : null;

    for (const beacon of beacons) {
      if (beacon.lit) burn(beacon.place);
      if (playing && !beacon.lit && beacon.place.distanceTo((driving ? car : walker).position) < 8) {
        beacon.lit = true;
        beacon.beam.color.set(GOLD);
        tune(1, 3, 5);
      }
    }
    if (!playing) return;
    left -= dt;
    const lit = beacons.filter((beacon) => beacon.lit).length;
    element('hud').textContent = `Beacons ${lit} of 6 · Dark in ${Math.ceil(left)} s`;
    if (lit === 6) {
      state = 'won';
      tune(0, 2, 3, 5, 7, 5, 7);
      card('All six burn', `And ${Math.ceil(left)} seconds of light to spare.`, 'Play again');
    } else if (left <= 0) {
      state = 'lost';
      tune(4, 2, 0);
      card('It is dark', `${lit} of 6 beacons burn. The trail leads past them all.`, 'Play again');
    }
  },
  // Drawing: as often as the screen can. `alpha` is how far we are between two movements.
  onRender(dt, alpha) {
    keys = readControls(dt);
    quality.sample(dt * 1000);
    if (keys.interactPressed && state === 'playing') changeSeat(); // the E key
    audio.update(0.6, car.speed, driving); // the wind, and the engine by its speed
    if (state !== 'playing') rig.yaw += dt * 0.06; // behind a card, look round slowly
    walker.interpolate(alpha);
    car.interpolate(alpha);
    const who = driving ? car : walker;
    rig.baseFov = innerHeight > innerWidth ? 72 : 58; // held upright, a phone needs a wider view
    rig.chaseFollowRate = driving ? 3 : 1.4; // how fast the camera swings round behind
    rig.holdFollow = keys.moveY < 0; // but not when we come towards it
    rig.update(dt, {
      position: who.renderPosition, yaw: who.renderYaw, speed: who.speed,
      chaseScale: driving ? 0.85 : 0.55,
    }, keys.lookX, keys.lookY, keys.zoomDelta);
    lantern.position.copy(who.renderPosition).y += 2;
    headlights.intensity = driving ? 1200 : 0;
    const near = !driving && walker.position.distanceTo(car.position) < 6;
    element('hint').textContent = near && state === 'playing' ? getIn : '';

    // The sun goes down with the clock. When we have won, night comes with all its stars.
    sky.hour = state === 'won' ? Math.min(22, sky.hour + dt * 0.4) : 20.1 - 1.1 * (left / EVENING);
    fire.update(dt);
    sky.update(camera.position, dt);
    pipeline.setExposure(0.9 + 0.5 * sky.night); // in the dark our eyes open wide
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sun.color });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
}).start();
