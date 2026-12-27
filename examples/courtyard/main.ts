/** Walls, a door that a plate opens, and a searchlight to hide from. The rules are in rules.ts; this file draws them. */
import * as THREE from 'three/webgpu';
import { EngineLoop, InputManager, QualityManager, type Collider } from 'fresnel-engine';
import { GamePipeline, GameSky } from 'fresnel-engine/webgpu';
import { BEAM, LAMP, moveDoor, notice, reach, shinesOn, walk, walls, zones } from './rules';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 500);
const pipeline = await GamePipeline.create(scene, camera, { container: document.getElementById('view') });
const sky = new GameSky(scene, pipeline, { hour: 17.4 });
const quality = new QualityManager({ initial: pipeline.tier, notifyInitial: false, onChange: (tier) => pipeline.setQuality(tier) });
const paint = (color: number, roughness = 0.85) => new THREE.MeshStandardNodeMaterial({ color, roughness });

/** Every collider as a block, a drum or a turned block of its size. */
const colors: Record<string, number> = { wall: 0xc9b79c, crate: 0x9a6b3f, door: 0x3d7f74 };
function build(it: Collider): THREE.Mesh {
  const shape = it.kind === 'circle' ? new THREE.CylinderGeometry(it.radius, it.radius, it.height, 28)
    : it.kind === 'obb' ? new THREE.BoxGeometry(it.halfW * 2, it.height, it.halfD * 2)
      : new THREE.BoxGeometry(it.maxX - it.minX, it.height, it.maxZ - it.minZ);
  const mesh = new THREE.Mesh(shape, paint(colors[it.tag]));
  if (it.kind === 'circle') mesh.position.set(it.x, 0, it.z);
  else if (it.kind === 'obb') {
    mesh.position.set(it.cx, 0, it.cz);
    mesh.rotation.y = Math.atan2(it.sin, it.cos);
  } else mesh.position.set((it.minX + it.maxX) / 2, 0, (it.minZ + it.maxZ) / 2);
  mesh.position.y = (it.baseY ?? 0) + it.height / 2;
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}
moveDoor(0, false);
const meshes = new Map<string, THREE.Mesh>();
for (const id of ['north', 'south', 'west', 'east', 'middle left', 'middle right', 'pillar', 'crate', 'door']) meshes.set(id, build(walls.get(id)!));
// We look from the south: that wall is there, but drawn low.
meshes.get('south')!.scale.y = meshes.get('middle left')!.scale.y = meshes.get('middle right')!.scale.y = 0.35;
for (const id of ['south', 'middle left', 'middle right']) meshes.get(id)!.position.y *= 0.35;
const door = meshes.get('door')!;
door.scale.y = 0.35;
door.position.y *= 0.35;

const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2), paint(0x77806f, 0.95));
floor.receiveShadow = true;
scene.add(floor);
const marks = new Map<string, THREE.MeshBasicNodeMaterial>();
for (const [id, color] of [['plate', 0x35c2a5], ['goal', 0xffc04d]] as const) {
  const zone = zones.get(id)!;
  if (zone.kind !== 'circle') continue;
  const material = new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.CircleGeometry(zone.radius, 40).rotateX(-Math.PI / 2), material);
  ring.position.set(zone.x, 0.03, zone.z);
  scene.add(ring);
  marks.set(id, material);
}

const start = { x: -5, z: 4 };
const you = { ...start }, before = { ...start };
const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.9, 6, 20).translate(0, 0.83, 0), paint(0xd9693b, 0.5));
body.castShadow = true;
scene.add(body);
const target = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.3, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ color: 0xffffff }));
target.position.y = 0.04;
target.visible = false;
scene.add(target);

// The light on the floor: a fan, each edge as long as the ray that way.
const EDGES = 24;
const fan = new THREE.BufferGeometry();
const corners = new THREE.BufferAttribute(new Float32Array((EDGES + 2) * 3), 3).setUsage(THREE.DynamicDrawUsage);
fan.setAttribute('position', corners);
fan.setIndex(Array.from({ length: EDGES }, (_, i) => [0, i + 2, i + 1]).flat());
const glow = new THREE.MeshBasicNodeMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
const beam = new THREE.Mesh(fan, glow);
beam.position.set(LAMP.x, 0.05, LAMP.z);
beam.frustumCulled = false;
scene.add(beam);
const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, LAMP.height, 12), paint(0x39434a));
post.position.set(LAMP.x, LAMP.height / 2, LAMP.z);
const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 12), new THREE.MeshBasicNodeMaterial({ color: 0xfff2c4 }));
bulb.position.set(LAMP.x, LAMP.height, LAMP.z);
post.castShadow = true;
scene.add(post, bulb);

const say = document.getElementById('say')!;
const input = new InputManager();
let keys = input.poll();
let goal: { x: number; z: number } | null = null;
const canvas = pipeline.renderer.domElement;
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0)), at = new THREE.Vector3();
input.attach(canvas);
canvas.addEventListener('pointerdown', (event) => {
  const box = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera);
  if (!ray.ray.intersectPlane(ground, at)) return;
  goal = { x: at.x, z: at.z };
  target.position.set(at.x, 0.04, at.z);
});

let time = 0, angle = 0, steps = 0, frames = 0;
let onPlate = false, arrived = false, seen = 0, stay = 0; // the last two in seconds
const SPEED = 3.2;
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    time += dt;
    steps++;
    before.x = you.x;
    before.z = you.z;
    let dx = keys.moveX, dz = -keys.moveY;
    if (dx || dz) goal = null;
    else if (goal) {
      dx = goal.x - you.x;
      dz = goal.z - you.z;
      if (Math.hypot(dx, dz) < 0.08) goal = null;
    }
    const far = Math.hypot(dx, dz);
    const pace = far && (goal || keys.moveX || keys.moveY) ? Math.min(SPEED * dt, goal ? far : Infinity) / far : 0;
    if (walk(you, dx * pace, dz * pace) && goal && Math.hypot(you.x - before.x, you.z - before.z) < 0.004) goal = null;
    notice(you, (id) => (id === 'plate' ? (onPlate = true) : (arrived = true)), (id) => (id === 'plate' ? (onPlate = false) : (arrived = false)));
    if (onPlate) stay = 4;
    stay -= dt;
    door.position.x = 3.5 + moveDoor(dt, stay > 0) * 2.9;
    angle = Math.PI * 0.86 + Math.sin(time * 0.55) * 0.62;
    seen = shinesOn(you, angle) ? 1 : Math.max(0, seen - dt);
  },
  onRender(dt, alpha, frameMs) {
    keys = input.poll(dt);
    body.position.set(before.x + (you.x - before.x) * alpha, 0, before.z + (you.z - before.z) * alpha);
    target.visible = goal !== null;
    for (let i = 0; i <= EDGES; i++) {
      const way = angle + (i / EDGES - 0.5) * 2 * BEAM.half, dx = Math.cos(way), dz = Math.sin(way), far = reach(dx, dz);
      corners.setXYZ(i + 1, dx * far, 0, dz * far);
    }
    corners.needsUpdate = true;
    glow.color.set(seen ? 0xff5a3c : 0xfff0b0);
    marks.get('plate')!.opacity = onPlate ? 1 : 0.6;
    say.className = seen ? 'seen' : '';
    const text = seen ? 'The light has found you.' : arrived ? 'You made it across.'
      : stay > 0 ? 'The door is open for four seconds after you leave the plate.' : 'Tap where you want to walk, or use W A S D. The green plate opens the door.';
    if (say.textContent !== text) say.textContent = text;
    sky.update(camera.position, dt);
    pipeline.render(dt);
    quality.sample(frameMs);
    frames++;
  },
});
function look(): void {
  const wide = innerWidth / innerHeight;
  const far = Math.max(22, 24 / wide);
  camera.position.set(0, far * 0.78, far * 0.66);
  camera.lookAt(0, 0, wide < 1 ? 1.5 : 1.2);
}
look();
addEventListener('resize', look);
loop.start();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, steps, tier: pipeline.tier, you: { ...you }, onPlate, seen: seen > 0, ...pipeline.stats }),
};
