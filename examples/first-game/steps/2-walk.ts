// Night Round, step 2: somebody to walk round with.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CollisionWorld, EngineLoop, GameCameraRig, InputManager, SeededRandom, TerrainSystem } from 'fresnel-engine';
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

let time = 0;
let keys = input.poll();
const noBoat = new THREE.Vector4();
new EngineLoop({
  // Movement runs 60 times a second on every screen.
  onFixedUpdate(dt) {
    time += dt;
    walker.update(dt, time, { moveX: keys.moveX, moveY: keys.moveY, cameraYaw: rig.yaw, sprint: keys.boost, jump: keys.jump }, walls);
  },
  // Drawing runs as often as the screen can. `alpha` is how far we are between two movements.
  onRender(dt, alpha) {
    keys = input.poll(dt);
    walker.interpolate(alpha);
    rig.holdFollow = keys.moveY < 0; // walking towards the camera: let it be
    rig.update(dt, { position: walker.renderPosition, yaw: walker.renderYaw, speed: walker.speed, chaseScale: 0.55 }, keys.lookX, keys.lookY, keys.zoomDelta);
    lantern.position.copy(walker.renderPosition).add(new THREE.Vector3(0, 1.9, 0));

    sky.update(camera.position, dt);
    wind.update(dt, time, 0.6, camera, noBoat);
    plants.light({ dir: sky.sunDir, color: sky.sunColor });
    plants.update(camera, pipeline.renderer.domElement.height);
    pipeline.render(dt);
  },
}).start();
