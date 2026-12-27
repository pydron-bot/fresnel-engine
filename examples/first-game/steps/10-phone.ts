// Night Round, step 10: made for a phone.
import * as THREE from 'three/webgpu';
import { normalView, uv } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  // #region names
  AudioBus, CollisionWorld, EngineLoop, GameCameraRig, InputManager,
  ParticleSystem, QualityManager, SeededRandom, TerrainSystem, TouchControls,
  // #endregion names
} from 'fresnel-engine';
import { CharacterActor, mergeRigidParts } from 'fresnel-engine/characters';
import { VehicleActor } from 'fresnel-engine/vehicles';
import {
  buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky,
  type FoliagePlant,
} from 'fresnel-engine/webgpu';

// 0 below the first number, 1 above the second, smooth between them.
const { smoothstep } = THREE.MathUtils;

const scene = new THREE.Scene();
const shape = innerWidth / innerHeight;
const camera = new THREE.PerspectiveCamera(58, shape, 0.1, 2000);
// Contact shadows draw stripes when the sun is as low as here.
const settings = { grade: 'vivid', contactShadows: false };
const pipeline = await GamePipeline.create(scene, camera, { settings });
const evening = { hour: 19.3, timeOfDay: 'keyframes' } as const;
const sky = new GameSky(scene, pipeline, evening);
sky.aerosol = 3; // haze: a big glow around the low sun

// The trail is a wavy ring. How many meters is a place from it?
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) =>
  Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high is the ground? Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const waves = 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035)
    + 2 * Math.sin(x * 0.09 + z * 0.06);
  const flat = 0.5 + 0.5 * smoothstep(offTrail(x, z), 3, 30); // by the trail
  const hills = (8 + waves) * flat;
  const peaks = 95 + 35 * Math.sin(x * 0.031 + 1) * Math.sin(z * 0.037)
    + 12 * Math.sin(x * 0.11);
  const west = Math.max(0, -x); // no mountains there, for the sunset
  return hills + peaks * smoothstep(Math.hypot(x, z) - west, 110, 290);
}
const ground = new TerrainSystem(scene, {
  size: 640, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x64662a, meadow: 0x8c7230, rock: 0xb09a6c },
  // Bare earth on the trail.
  rockAt: (x, z) => 1 - smoothstep(offTrail(x, z), 1.5, 4),
});
// Hills this soft throw no shadow worth drawing them twice.
ground.mesh.castShadow = false;

// 900 trees, anywhere but on the trail. The same seed: the same forest.
const random = new SeededRandom(7);
type Kind = FoliagePlant['kind'];
function plant(kind: Kind, x: number, z: number, scale = 1): FoliagePlant {
  // Any numbers that differ, so that no two plants look alike.
  const turn = x % 6, seed = Math.abs(z % 1);
  return { kind, x, y: heightAt(x, z), z, scale, turn, seed };
}
const woods = ['birch', 'maple', 'spruce', 'spruce'] as const;
const trees: FoliagePlant[] = [];
while (trees.length < 900) {
  const x = random.range(-220, 220), z = random.range(-220, 220);
  if (offTrail(x, z) < 9) continue;
  trees.push(plant(woods[random.int(4)], x, z, random.range(0.7, 1.1)));
}

// How much can this machine draw? A phone gets a little more grass here
// than the engine would give it.
const budget = { ...FOLIAGE_BUDGETS[pipeline.tier] };
budget.cover = Math.max(32, budget.cover); // how far it grows, in meters
budget.low = Math.max(0.8, budget.low); // seen as far as this, 1: in full
budget.coverDensity = Math.max(0.8, budget.coverDensity);

// Grass grows only near the camera, a square at a time. `cover` says what
// stands in a square.
const wind = buildWind();
const plants = new FoliageField({
  budget, season: 'autumn', wind, plants: trees,
  kinds: ['grass', 'flowers'], coverPerKind: 5000,
  cover: (left, top, side, density) => {
    // The same seed for a square: the same grass when you come back.
    const random = new SeededRandom(left * 1000 + top);
    return Array.from({ length: 5000 * density }, () => {
      const x = left + random.next() * side, z = top + random.next() * side;
      const kind = random.next() < 0.96 ? 'grass' : 'flowers';
      return plant(kind, x, z, random.range(0.5, 1));
    }).filter(({ x, z }) => offTrail(x, z) > 3);
  },
});
scene.add(plants.group);
// Trees far away are drawn as flat pictures. Take those pictures now.
plants.prepare(pipeline.renderer);

// Nobody walks through a tree.
const walls = new CollisionWorld();
for (const [i, { x, z }] of trees.entries())
  walls.addCircle(`tree ${i}`, x, z, 0.45);
// Nor out of the world: four long walls that nobody sees.
for (const side of [-230, 230]) {
  walls.addBoxCenter(`wall x ${side}`, side, 0, 4, 464);
  walls.addBoxCenter(`wall z ${side}`, 0, side, 464, 4);
}

// The walker, and a lantern to see by.
const start = new THREE.Vector3(20, 0, 71); // on the trail
const walker = new CharacterActor(scene, heightAt, start);
const model = await new GLTFLoader().loadAsync('walker.glb');
mergeRigidParts(model.scene); // one draw for a color, not one for a part
walker.attachSkinnedModel(model.scene, model.animations);
walker.yaw = -1.5; // an angle in radians: 0 is south, -1.5 almost west
const lantern = new THREE.PointLight(0xffb060, 6, 22);
scene.add(lantern);

// Six beacons beside the trail: a stone bowl with a beam of light over it.
const outline = [ // how wide, and how high
  [0.8, -1], [0.5, 0.4], [0.4, 1.5], [0.95, 2], [0.8, 2], [0, 1.7],
];
const points = outline.map(([r, y]) => new THREE.Vector2(r, y));
const bowl = new THREE.LatheGeometry(points, 12);
const stone = new THREE.MeshStandardNodeMaterial({ color: 0x8d8478 });
stone.roughness = 0.9;
const column = new THREE.CylinderGeometry(1.4, 0.5, 60, 16, 1, true);
const needle = new THREE.ConeGeometry(0.12, 60, 8);
for (const beam of [column, needle]) beam.translate(0, 32, 0); // stand on it
const BLUE = 0x6fb0ff, GOLD = 0xffa040;
const beacons = Array.from({ length: 6 }, (_, i) => {
  const angle = 3.2 + (i * Math.PI) / 3, away = trailRadius(angle) + 6;
  const x = away * Math.cos(angle), z = away * Math.sin(angle);
  const beam = new THREE.MeshBasicNodeMaterial({ color: BLUE });
  beam.transparent = true;
  beam.depthWrite = false;
  // It fades out toward the top and the sides.
  beam.opacityNode = uv().y.oneMinus().mul(normalView.z.pow(3));
  const core = new THREE.MeshBasicNodeMaterial();
  core.color = beam.color; // the same color object: they change together
  const mesh = new THREE.Mesh(bowl, stone);
  mesh.add(new THREE.Mesh(column, beam), new THREE.Mesh(needle, core));
  mesh.position.set(x, heightAt(x, z), z);
  scene.add(mesh);
  walls.addCircle(`beacon ${i}`, x, z, 0.9);
  return { place: mesh.position, beam, lit: false };
});

// Fire: sparks that rise and fade, and one lamp for all six beacons. It
// shines at the one we are near.
const fire = new ParticleSystem(scene);
// You can see through sparks, so they must not count as solid things.
pipeline.hideFromPrePass(...fire.meshes);
const glow = new THREE.PointLight(GOLD, 0, 40);
scene.add(glow);
function burn(place: THREE.Vector3): void {
  const { x, y, z } = place;
  fire.emit({
    x: x + Math.random() - 0.5, y: y + 2, z: z + Math.random() - 0.5,
    vx: 0, vy: 2.5, vz: 0, life: 0.9, sizeStart: 1.1, sizeEnd: 0.1,
    colorStart: GOLD, colorEnd: 0xd02800, additive: true,
  });
  if (camera.position.distanceTo(place) > 30) return;
  glow.position.set(x, y + 4, z);
  glow.intensity = 90 + 30 * Math.random(); // it flickers
}

// The words over the game are in index.html.
const element = (id: string) => document.getElementById(id)!;

// The car stands beside the trail.
const car = new VehicleActor(scene, heightAt, new THREE.Vector3(12, 0, 75));
car.yaw = -1.5;
const headlights = new THREE.SpotLight(0xfff0d0, 0, 70, 0.5, 0.6);
headlights.position.set(0, 1, 2);
headlights.target.position.set(0, 0, 20); // the place they shine at
car.group.add(headlights, headlights.target);

// The hut, with a wall around it that stops the car and the walker.
const paint = (color: number) =>
  new THREE.MeshStandardNodeMaterial({ color, roughness: 0.9 });
const hut = new THREE.Mesh(new THREE.BoxGeometry(8, 6, 6), paint(0x7c3b2a));
const roof = new THREE.Mesh(new THREE.ConeGeometry(7, 3, 4), paint(0x3a3430));
roof.rotation.y = Math.PI / 4; // its four sides in line with the walls
roof.position.y = 4.5;
hut.add(roof);
hut.position.set(4, heightAt(4, 82) + 1, 82);
const lamplight = new THREE.MeshBasicNodeMaterial({ color: 0xffb050 });
for (const x of [-2, 2]) {
  const glass = new THREE.BoxGeometry(1.4, 1.6, 0.1);
  const pane = new THREE.Mesh(glass, lamplight);
  pane.position.set(x, 0, -3); // on the side of the trail
  hut.add(pane);
}
scene.add(hut);
walls.addBoxCenter('hut', 4, 82, 8, 6);

let driving = false;
function changeSeat(): void {
  const far = walker.position.distanceTo(car.position);
  if (!driving && far > 6) return; // too far to get in
  driving = !driving;
  walker.group.visible = !driving;
  const side = new THREE.Vector3(2.2, 0, 0); // beside the car
  side.applyQuaternion(car.group.quaternion);
  walker.position.copy(car.position).add(side);
  walker.resetInterpolation();
}

// The keys, the mouse, and a camera that follows.
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
// #region touch
// On a touch screen: a stick and two buttons. Drag anywhere else to look.
const tapCar = () => state === 'playing' && changeSeat();
const touch = new TouchControls([
  { id: 'car', label: 'Car', accent: true, onPress: tapCar },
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
// #endregion touch
// #region quality
// Too slow for this machine? Then draw less.
const quality = new QualityManager({
  initial: pipeline.tier, maxTier: pipeline.tier, notifyInitial: false,
  onChange: (tier) => pipeline.setQuality(tier),
  canChange: () => state !== 'playing', // it takes a moment: not in play
});
// #endregion quality
const rig = new GameCameraRig(camera, heightAt);
rig.yaw = 1.5; // west too: for a camera 0 is north
rig.pitch = 0.16;
// The camera feels the car speed up, turn and hit things.
rig.feel = { surge: 1, speed: 1, lean: 1, shake: 1 };

// The game: light all six before dark.
const EVENING = 90; // seconds: we have a car now
let state: 'title' | 'playing' | 'won' | 'lost' = 'title';
let left = EVENING;
const audio = new AudioBus();
function tune(...notes: number[]): void {
  for (const [i, note] of notes.entries())
    setTimeout(() => audio.playChime(note), i * 140);
}
function begin(): void {
  // Browsers allow sound only after a tap or a key. This is one.
  if (!audio.isEnabled) audio.toggle();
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
// #region help
const goal = 'Six beacons stand on the hills. Light them all before dark.';
const help = touch.visible
  ? 'Left thumb: walk and drive\nRight thumb: look around'
  : 'W A S D: walk and drive · Shift: run · E: the car · Drag: look';
card('Night Round', `${goal}\n${help}`, 'Start');
// #endregion help

// #region prewarm
await pipeline.prewarm(); // get everything ready now, or it stutters later
// #endregion prewarm
let time = 0;
const noBoat = new THREE.Vector4(); // a boat can stir the air. We have none
new EngineLoop({
  // Movement: 60 times a second on every screen.
  onFixedUpdate(dt) {
    time += dt;
    const playing = state === 'playing';
    const { moveX, moveY, boost, jump, handbrake } = keys;
    const walk = { moveX, moveY, sprint: boost, jump, cameraYaw: rig.yaw };
    walker.update(dt, time, playing && !driving ? walk : null, walls);
    const wheel = { throttle: moveY, steer: moveX, handbrake, boost };
    const drive = playing && driving ? wheel : null;
    const { sunDir, sunColor, night } = sky;
    // The empty list is for trees, but ours are in `walls`.
    const hit = car.update(dt, drive, sunDir, sunColor, night, [], walls);
    // A car turns only while it rolls. Against a wall this turns it too.
    if (hit) car.yaw -= moveX * 2 * dt;
    if (hit && Math.abs(car.speed) > 2) {
      rig.addShake(0.5);
      audio.playImpact();
    }
    const { x, y, z } = car.position;
    const bend = Math.abs(moveX) > 0.5;
    if (car.speed > 8 && bend) fire.emitTireSmoke(x, y, z, 0, 0);
    walker.poseClip = state === 'won' ? 'Cheer' : null;

    for (const beacon of beacons) {
      if (beacon.lit) burn(beacon.place);
      const far = beacon.place.distanceTo((driving ? car : walker).position);
      if (playing && !beacon.lit && far < 8) {
        beacon.lit = true;
        beacon.beam.color.set(GOLD);
        tune(1, 3, 5);
      }
    }
    if (!playing) return;
    left -= dt;
    const lit = beacons.filter((beacon) => beacon.lit).length;
    const clock = `Dark in ${Math.ceil(left)} s`;
    element('hud').textContent = `Beacons ${lit} of 6 · ${clock}`;
    if (lit === 6) {
      state = 'won';
      tune(0, 2, 3, 5, 7, 5, 7);
      const spare = `And ${Math.ceil(left)} seconds of light to spare.`;
      card('All six burn', spare, 'Play again');
    } else if (left <= 0) {
      state = 'lost';
      tune(4, 2, 0);
      const text = `${lit} of 6 beacons burn. The trail leads past them all.`;
      card('It is dark', text, 'Play again');
    }
  },
  // Drawing: as often as the screen can. `alpha` is how far we are between
  // two movements.
  // #region read
  onRender(dt, alpha, frameMs) {
    keys = readControls(dt);
    quality.sample(frameMs); // the measured time from picture to picture
    // #endregion read
    // The E key.
    if (keys.interactPressed && state === 'playing') changeSeat();
    audio.update(0.6, car.speed, driving); // the wind, and the engine
    if (state !== 'playing') rig.yaw += dt * 0.06; // look around slowly
    walker.interpolate(alpha);
    car.interpolate(alpha);
    const who = driving ? car : walker;
    // #region upright
    rig.baseFov = innerHeight > innerWidth ? 72 : 58; // wider when upright
    // #endregion upright
    rig.chaseFollowRate = driving ? 3 : 1.4; // how fast it swings around
    rig.holdFollow = keys.moveY < 0; // but not when we come toward it
    rig.update(dt, {
      position: who.renderPosition, yaw: who.renderYaw, speed: who.speed,
      chaseScale: driving ? 0.85 : 0.55, // how far behind
    }, keys.lookX, keys.lookY, keys.zoomDelta);
    lantern.position.copy(who.renderPosition).y += 2;
    headlights.intensity = driving ? 1200 : 0;
    const near = !driving && walker.position.distanceTo(car.position) < 6;
    element('hint').textContent = near && state === 'playing' ? getIn : '';

    // The sun goes down with the clock. After a win, night falls quickly.
    if (state === 'won') sky.hour = Math.min(22, sky.hour + dt * 0.4);
    else sky.hour = 20.1 - 1.1 * (left / EVENING);
    fire.update(dt);
    sky.update(camera.position, dt);
    pipeline.setExposure(0.9 + 0.5 * sky.night); // brighter in the dark
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sun.color });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
}).start();
