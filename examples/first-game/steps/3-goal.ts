// Night Round, step 3: six beacons, a clock, and a way to win or lose.
import * as THREE from 'three/webgpu';
import { uv } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CollisionWorld, EngineLoop, GameCameraRig, InputManager, ParticleSystem, SeededRandom, TerrainSystem } from 'fresnel-engine';
import { CharacterActor, mergeRigidParts } from 'fresnel-engine/characters';
import { buildWind, FOLIAGE_BUDGETS, FoliageField, GamePipeline, GameSky, type FoliagePlant } from 'fresnel-engine/webgpu';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 2000);
const pipeline = await GamePipeline.create(scene, camera); // draws the scene: WebGPU, or WebGL 2 where there is none
const sky = new GameSky(scene, pipeline, { hour: 17.4, cloudCoverage: 0.45 });

// The trail is a wavy ring round the hills. `offTrail` is how many metres a place is from it.
const trailRadius = (angle: number) => 85 + 16 * Math.sin(3 * angle);
const offTrail = (x: number, z: number) => Math.abs(Math.hypot(x, z) - trailRadius(Math.atan2(z, x)));

// How high the ground is. Everything that stands on it asks this function.
function heightAt(x: number, z: number): number {
  const hills = 8 + 6 * Math.sin(x * 0.04) * Math.cos(z * 0.035) + 2 * Math.sin(x * 0.09 + z * 0.06);
  const west = 0.56 * z - 0.82 * x; // metres towards the setting sun: the land lies open there
  const mountains = 80 * THREE.MathUtils.smoothstep(Math.hypot(x, z) - Math.max(0, west), 90, 280);
  return hills * (0.5 + 0.5 * THREE.MathUtils.smoothstep(offTrail(x, z), 3, 30)) + mountains;
}
new TerrainSystem(scene, {
  size: 600, segments: 200, heightAt, waterLevel: -10, snowLine: null,
  palette: { grass: 0x7a7a34, meadow: 0xa08a3c, rock: 0xb08a60 },
  rockAt: (x, z) => 1 - THREE.MathUtils.smoothstep(offTrail(x, z), 1.5, 4), // the trail is bare earth
});

// Trees everywhere but on the trail, and grass that grows round the camera.
const random = new SeededRandom(7);
const plant = (kind: FoliagePlant['kind'], x: number, z: number, scale: number): FoliagePlant =>
  ({ kind, x, y: heightAt(x, z), z, scale, turn: random.range(0, 6), seed: random.next() });
const trees: FoliagePlant[] = [];
while (trees.length < 700) {
  const x = random.range(-220, 220), z = random.range(-220, 220);
  if (offTrail(x, z) > 9) trees.push(plant((['birch', 'maple', 'spruce', 'spruce'] as const)[random.int(4)], x, z, random.range(0.7, 1.1)));
}
const wind = buildWind();
const plants = new FoliageField({
  budget: FOLIAGE_BUDGETS[pipeline.tier], season: 'autumn', wind, plants: trees, kinds: ['grass', 'tallGrass'], coverPerKind: 2600,
  cover: (left, top, side, density) => Array.from({ length: 2600 * density }, () => {
    const x = left + random.next() * side, z = top + random.next() * side;
    return plant(random.next() < 0.8 ? 'grass' : 'tallGrass', x, z, offTrail(x, z) < 3 ? 0 : random.range(0.7, 1.3));
  }),
});
scene.add(plants.group);
plants.prepare(pipeline.renderer); // far trees are pictures: take them now

// Nobody walks through a tree.
const walls = new CollisionWorld();
trees.forEach((tree, i) => walls.addCircle(`tree ${i}`, tree.x, tree.z, 0.45));

// The walker, a lantern to see by, the keys and the camera behind.
const start = new THREE.Vector3(trailRadius(2.6) * Math.cos(2.6), 0, trailRadius(2.6) * Math.sin(2.6));
const walker = new CharacterActor(scene, heightAt, start);
const model = await new GLTFLoader().loadAsync('walker.glb');
mergeRigidParts(model.scene); // one draw for each colour, not one for each part
walker.attachSkinnedModel(model.scene, model.animations);
const lantern = new THREE.PointLight(0xffb060, 6, 22);
scene.add(lantern);

const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const rig = new GameCameraRig(camera, heightAt);
rig.yaw = 2.2;
rig.pitch = 0.16;
rig.chaseFollowRate = 1.4; // how fast the camera swings round behind

// Six beacons beside the trail: a stone bowl, a beam of light over it, and room for a fire.
const bowl = new THREE.LatheGeometry([[0.8, -1], [0.5, 0.4], [0.4, 1.5], [0.95, 2], [0.8, 2], [0, 1.7]].map(([r, y]) => new THREE.Vector2(r, y)), 12);
const stone = new THREE.MeshStandardNodeMaterial({ color: 0x8d8478, roughness: 0.9 });
const beam = new THREE.CylinderGeometry(1.4, 0.5, 60, 16, 1, true).translate(0, 32, 0);
const beacons = Array.from({ length: 6 }, (_, i) => {
  const angle = 3.2 + i * (Math.PI / 3), radius = trailRadius(angle) + 6;
  const post = new THREE.Mesh(bowl, stone);
  post.position.set(radius * Math.cos(angle), heightAt(radius * Math.cos(angle), radius * Math.sin(angle)), radius * Math.sin(angle));
  post.castShadow = true;
  const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  glow.opacityNode = uv().y.oneMinus().pow(2).mul(0.4); // strong at the foot, gone at the top
  post.add(new THREE.Mesh(beam, glow));
  scene.add(post);
  return { place: post.position, glow, lit: false };
});
const fire = new ParticleSystem(scene);
pipeline.hideFromPrePass(...fire.meshes);

// The game: light all six before dark.
const EVENING = 150; // seconds
const element = (id: string) => document.getElementById(id)!;
let state: 'playing' | 'won' | 'lost' = 'playing';
let left = EVENING;
function begin(): void {
  state = 'playing';
  left = EVENING;
  for (const beacon of beacons) { beacon.lit = false; beacon.glow.color.set(0x5f9dff); }
  walker.position.copy(start);
  walker.resetInterpolation();
  rig.yaw = 2.2;
  rig.snap();
  element('card').hidden = true;
}
function end(result: 'won' | 'lost', title: string, text: string): void {
  state = result;
  element('title').textContent = title;
  element('text').textContent = text;
  element('go').textContent = 'Play again';
  element('card').hidden = false;
}
element('go').onclick = begin;
begin();

let time = 0;
let keys = input.poll();
const noBoat = new THREE.Vector4();
new EngineLoop({
  // Movement runs 60 times a second on every screen.
  onFixedUpdate(dt) {
    time += dt;
    const playing = state === 'playing';
    walker.update(dt, time, playing ? { moveX: keys.moveX, moveY: keys.moveY, cameraYaw: rig.yaw, sprint: keys.boost, jump: keys.jump } : null, walls);
    walker.poseClip = state === 'won' ? 'Cheer' : null;

    for (const beacon of beacons) {
      const { place, glow } = beacon;
      if (beacon.lit) fire.emit({ x: place.x + Math.random() - 0.5, y: place.y + 2, z: place.z + Math.random() - 0.5, vx: 0, vy: 2.5, vz: 0, life: 0.9, sizeStart: 1.1, sizeEnd: 0.1, colorStart: 0xffa030, colorEnd: 0xd02800, additive: true });
      else if (playing && place.distanceTo(walker.position) < 5) { beacon.lit = true; glow.color.set(0xffa040); }
    }
    const lit = beacons.filter((beacon) => beacon.lit).length;
    if (!playing) return;
    left -= dt;
    element('hud').textContent = `Beacons ${lit} of 6 · Dark in ${Math.ceil(left)} s`;
    if (lit === 6) end('won', 'All six burn', `The round is done, with ${Math.ceil(left)} seconds of light to spare.`);
    else if (left <= 0) end('lost', 'It is dark', `${lit} of 6 beacons burn. Try again: the evening is long enough if you run.`);
  },
  // Drawing runs as often as the screen can. `alpha` is how far we are between two movements.
  onRender(dt, alpha) {
    keys = input.poll(dt);
    walker.interpolate(alpha);
    rig.holdFollow = keys.moveY < 0; // walking towards the camera: let it be
    rig.update(dt, { position: walker.renderPosition, yaw: walker.renderYaw, speed: walker.speed, chaseScale: 0.55 }, keys.lookX, keys.lookY, keys.zoomDelta);
    lantern.position.copy(walker.renderPosition).add(new THREE.Vector3(0, 1.9, 0));

    // The sun goes down with the clock. Once the round is won, night comes with all its stars.
    sky.hour = state === 'won' ? Math.min(21, sky.hour + dt * 0.4) : 18.5 - 1.1 * (left / EVENING);
    fire.update(dt);
    sky.update(camera.position, dt);
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sunColor });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
}).start();
