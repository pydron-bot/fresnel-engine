/**
 * Playable Open-World Alpine Rally & Lake Sandbox built on **Fresnel Engine** (`fresnel-engine` v0.3.1).
 *
 * Showcases every engine subsystem working together at locked 60 fps:
 *  - Fixed-timestep EngineLoop + GameWorld ECS + Keyboard/Mouse/Gamepad InputManager + AudioBus
 *  - GamePipeline (WebGPURenderer + TSL post chain, WebGL 2 fallback via `?backend=webgl`, 5 live Quality Tiers)
 *  - GameSky (physical Hillaire atmosphere, Day/Sunset/Night, volumetric clouds + cloud shadows, PMREM IBL)
 *  - TerrainSystem (3-tap Hex-Tiling + Kaplanyan Specular AA + wet shore, rain wetness & snow cover)
 *  - WaterSurface (6-wave Gerstner lake, planar reflections, depth-tinted shallows) + 4-point buoyant BoatActor
 *  - WindField + 3-draw GPU-instanced Alpine Forest & Wind-Swaying Grass + radial `G` gusts
 *  - Drivable Metamaterial & Retroreflective GT Coupe (ramp jumps + paint finishes) + 17-joint IK/Ragdoll Explorer
 *  - 8-Gate Timed Rally Ring Course, Lakeside Wooden Pier & Flickering Stone Campfire!
 */
import * as THREE from 'three/webgpu';
import {
  AudioBus,
  CollisionWorld,
  DecalSystem,
  EngineLoop,
  EngineProfiler,
  FoliageSystem,
  GameCameraRig,
  GameWorld,
  InputManager,
  ParticleSystem,
  PointSpriteCloud,
  TerrainSystem,
  TouchControls,
  WaterSurface,
  WeatherSystem,
  WindField,
  type QualityTier,
  type WeatherMode,
} from '../../src/index';
import {
  AutopilotDriver,
  BoatActor,
  VehicleActor,
} from '../../src/kits/vehicles/index';
import {
  CharacterActor,
  RAGDOLL_JOINTS,
  type RagdollMode,
} from '../../src/kits/characters/index';
import { CAMPFIRE_POS, createWorldQuery, GamePipeline, GameSky } from '../../src/webgpu';

const WATER_Y = 0.0;
const LAKE_CX = 36.0;
const LAKE_CZ = 28.0;
const PIER_Z = 28.0;
const PIER_X0 = 8.2;
const PIER_X1 = 20.5;
const RAMP_X = -14.0;
const RAMP_Z = 14.0;

/** Analytical alpine lake valley terrain height — deep clear lake at (36, 28), dry rolling hills outside. */
function baseTerrainHeight(x: number, z: number): number {
  const lakeDist = Math.hypot(x - LAKE_CX, z - LAKE_CZ);
  const lakeT = THREE.MathUtils.smoothstep(lakeDist, 15, 33);
  const rampApron = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - RAMP_X, z - 8), 8, 22);
  const pierBank = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - 6.0, z - PIER_Z), 5, 16);
  const hills =
    (Math.sin(x * 0.032) * Math.cos(z * 0.028) * 2.5 +
      Math.sin(x * 0.075 + z * 0.055) * 0.9) *
    THREE.MathUtils.smoothstep(lakeDist, 18, 38);
  const rim = THREE.MathUtils.smoothstep(Math.hypot(x, z), 95, 195) * 34.0;
  const landH = 2.1 + hills * (1 - rampApron * 0.85) * (1 - pierBank * 0.7) + rim;
  return THREE.MathUtils.lerp(-3.8, landH, lakeT);
}

/** Combined surface height including the lakeside wooden pier and wooden stunt ramp! */
function surfaceHeight(x: number, z: number): number {
  let h = baseTerrainHeight(x, z);
  // Lakeside pier deck extending from shore (PIER_X0) out over deep water (PIER_X1) at y = 0.78
  if (x >= PIER_X0 - 0.5 && x <= PIER_X1 + 0.3 && Math.abs(z - PIER_Z) <= 1.75) {
    h = Math.max(h, 0.78);
  }
  // Wooden stunt ramp centered at (RAMP_X, RAMP_Z), climbing south->north (+Z) up to +2.25 m!
  if (Math.abs(x - RAMP_X) <= 2.6 && z >= RAMP_Z - 4.5 && z <= RAMP_Z + 4.5) {
    const u = (z - (RAMP_Z - 4.5)) / 9.0; // 0 at south entry -> 1 at north lip
    const rampY = baseTerrainHeight(RAMP_X, RAMP_Z - 4.5) + u * 2.25;
    h = Math.max(h, rampY);
  }
  return h;
}

/** Demo look kept across quality-tier switches. */
const DEMO_LOOK: Record<string, string | boolean> = { grade: 'cinematic' };
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 900);
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: 1.0,
  bloomStrength: 0.36,
  // A touch of filmic contrast / saturation over AgX so the alpine colours read like the WebGL original.
  settings: DEMO_LOOK,
  // Height-aware post effects (froxel fog ground, lake mist, AO lakebed mask) see the valley and the lake.
  world: createWorldQuery({ heightAt: baseTerrainHeight, waterY: WATER_Y, lake: { x: LAKE_CX, z: LAKE_CZ, r: 26 } }),
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;z-index:99;color:#fca5a5;white-space:pre-wrap;font-size:11px">${m}</pre>`);
  },
});
// Screen-space contact shadows band sloped surfaces on three's WebGL 2 backend: keep them to WebGPU.
if (!pipeline.isWebGPU) {
  DEMO_LOOK.contactShadows = false;
  pipeline.set('contactShadows', false);
}
const world = new GameWorld();
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const audio = new AudioBus();

const wind = new WindField();
// Physical EV auto-exposure follows the sky through day / sunset / night (biased a touch brighter for gameplay).
const sky = new GameSky(scene, pipeline, { hour: 17.4, cloudCoverage: 0.3, autoExposure: true });
const EXPOSURE_BIAS = 1.4;
const particles = new ParticleSystem(scene, 420, 420);
const weather = new WeatherSystem(scene, 520, 380);
const decals = new DecalSystem(scene, 320);
const profiler = new EngineProfiler({ pipeline, sky, open: new URLSearchParams(window.location.search).get('profiler') === '1' });
const terrain = new TerrainSystem(scene, { size: 420, segments: 192, waterLevel: WATER_Y, heightAt: baseTerrainHeight });
sky.clouds?.injectCloudShadows(terrain.material);
const water = new WaterSurface(scene, { size: 96, segments: 96, waterLevel: WATER_Y, center: [LAKE_CX, LAKE_CZ], heightAt: baseTerrainHeight });
const GATE_COORDS: [number, number, number][] = [
  [-14, 15.5, 0],     // Right over the stunt ramp lip!
  [-24, 42, -0.5],
  [-8, 66, -1.2],
  [28, 76, -1.6],
  [66, 62, -2.4],
  [78, 24, Math.PI],
  [52, -16, 2.3],
  [12, -18, 1.4],
];

const foliage = new FoliageSystem(scene, wind, {
  heightAt: baseTerrainHeight,
  waterLevel: WATER_Y,
  treeCount: 280,
  grassCount: 4000,
  spreadRadius: 145,
  exclude: (x, z) =>
    Math.hypot(x - RAMP_X, z - 6) < 16 ||
    Math.hypot(x - LAKE_CX, z - LAKE_CZ) < 34 ||
    Math.hypot(x - 6.0, z - PIER_Z) < 10 ||
    GATE_COORDS.some(([gx, gz]) => Math.hypot(x - gx, z - gz) < 9.5),
});

// Register trees + lake perimeter into CollisionWorld so AutopilotDriver cleanly weaves around them!
const alpineCollision = new CollisionWorld(14);
foliage.treeColliders.forEach(([tx, tz, tr], i) => alpineCollision.addCircle(`tree-${i}`, tx, tz, tr + 0.55, 'tree'));
for (let i = 0; i < 20; i++) {
  const a = (i / 20) * Math.PI * 2;
  const lx = LAKE_CX + Math.cos(a) * 24;
  const lz = LAKE_CZ + Math.sin(a) * 24;
  // Leave the pier walkway open (this barrier is now also used by the on-foot player & car)
  if (lx > PIER_X0 - 4.5 && lx < PIER_X1 + 4.5 && Math.abs(lz - PIER_Z) < 1.75 + 4.5) continue;
  alpineCollision.addCircle(`lake-${i}`, lx, lz, 4.5, 'water');
}
const autoPilot = new AutopilotDriver({ rayRange: 17, cruiseThrottle: 0.86, allowBoost: true });

// ---- World Landmarks: Lakeside Pier, Wooden Stunt Ramp, Flickering Stone Campfire & 8 Rally Checkpoint Arches
const woodMat = new THREE.MeshStandardMaterial({ color: 0x6f4a2e, roughness: 0.82, metalness: 0.04 });
const darkWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b311d, roughness: 0.88, metalness: 0.02 });
const lanternMat = new THREE.MeshStandardMaterial({ color: 0xffe8b4, emissive: 0xffb347, emissiveIntensity: 4.0 });

// 1. Lakeside Pier + 2 Warm Lantern Posts extending cleanly from shore out over deep lake water
const pierGroup = new THREE.Group();
const pierLen = PIER_X1 - PIER_X0;
const deck = new THREE.Mesh(new THREE.BoxGeometry(pierLen, 0.18, 3.4), woodMat);
deck.position.set((PIER_X0 + PIER_X1) * 0.5, 0.69, PIER_Z);
deck.castShadow = true;
deck.receiveShadow = true;
pierGroup.add(deck);
for (const px of [PIER_X0 + 0.6, PIER_X0 + 4.4, PIER_X0 + 8.2, PIER_X1 - 0.5]) {
  for (const pz of [PIER_Z - 1.45, PIER_Z + 1.45]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 4.6, 8), darkWoodMat);
    post.position.set(px, -1.2, pz);
    post.castShadow = true;
    pierGroup.add(post);
  }
}
const pierLight = new THREE.PointLight(0xffb454, 18, 22, 1.6);
pierLight.position.set(PIER_X1 - 0.5, 2.5, PIER_Z);
pierGroup.add(pierLight);
for (const pz of [PIER_Z - 1.45, PIER_Z + 1.45]) {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.65, 8), darkWoodMat);
  pole.position.set(PIER_X1 - 0.5, 1.55, pz);
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lanternMat);
  lamp.position.set(PIER_X1 - 0.5, 2.42, pz);
  pierGroup.add(pole, lamp);
}
scene.add(pierGroup);

// 2. Wooden Stunt Ramp
const rampEntryY = baseTerrainHeight(RAMP_X, RAMP_Z - 4.5);
const rampShape = new THREE.Shape();
rampShape.moveTo(-4.5, 0);
rampShape.lineTo(4.5, 0);
rampShape.lineTo(4.5, 2.25);
rampShape.closePath();
const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 5.0, bevelEnabled: false });
rampGeo.translate(0, 0, -2.5);
rampGeo.rotateY(-Math.PI * 0.5);
const rampMesh = new THREE.Mesh(rampGeo, woodMat);
rampMesh.position.set(RAMP_X, rampEntryY - 0.05, RAMP_Z);
rampMesh.castShadow = true;
rampMesh.receiveShadow = true;
scene.add(rampMesh);

// 3. Stone Lakeside Campfire with Flickering Light & Rising Ember Particles (right on the dry shore beside pier)
const fireX = 5.5, fireZ = 24.0;
const fireY = baseTerrainHeight(fireX, fireZ);
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x5c5b58, roughness: 0.9 });
for (let i = 0; i < 9; i++) {
  const a = (i / 9) * Math.PI * 2;
  const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), stoneMat);
  rock.position.set(fireX + Math.cos(a) * 0.62, fireY + 0.14, fireZ + Math.sin(a) * 0.62);
  rock.scale.set(1.1, 0.7, 1.0);
  rock.castShadow = true;
  scene.add(rock);
}
const flameMat = new THREE.MeshStandardMaterial({ color: 0xff8a24, emissive: 0xff6210, emissiveIntensity: 6.5 });
const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 8), flameMat);
flameMesh.position.set(fireX, fireY + 0.42, fireZ);
scene.add(flameMesh);
// The post chain's froxel fog scatters the fire's glow into the air around it (fed per frame below).
CAMPFIRE_POS.set(fireX, fireY, fireZ);
const fireLight = new THREE.PointLight(0xff7d28, 22, 24, 1.7);
fireLight.position.set(fireX, fireY + 1.1, fireZ);
scene.add(fireLight);

// Rising campfire embers (1 instanced draw call of camera-facing glow sprites)
const EMBER_N = 48;
const embers = new PointSpriteCloud(EMBER_N, { color: 0xffb347, size: 0.09, opacity: 0.9, additive: true, glow: true });
const emberPos = embers.positions;
const emberPhase = new Float32Array(EMBER_N);
for (let i = 0; i < EMBER_N; i++) emberPhase[i] = i / EMBER_N;
scene.add(embers.mesh);

// Transparent FX skip the depth/normal pre-pass; grass, FX and precipitation are not drawn into the lake mirror.
pipeline.hideFromPrePass(embers.mesh, decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);

// 4. 8-Gate Timed Rally Checkpoint Course (uses GATE_COORDS declared above)
const activeRingMat = new THREE.MeshStandardMaterial({ color: 0x7fd8ff, emissive: 0x38d8ff, emissiveIntensity: 5.0, roughness: 0.2 });
const idleRingMat = new THREE.MeshStandardMaterial({ color: 0x45586b, emissive: 0x1e4060, emissiveIntensity: 0.7, roughness: 0.4 });
const doneRingMat = new THREE.MeshStandardMaterial({ color: 0x3ef0a0, emissive: 0x26d884, emissiveIntensity: 2.2, roughness: 0.3 });

const gates = GATE_COORDS.map(([gx, gz, gyaw]) => {
  const gy = surfaceHeight(gx, gz);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.16, 10, 28, Math.PI), idleRingMat);
  ring.position.set(gx, gy + 0.1, gz);
  ring.rotation.y = gyaw;
  scene.add(ring);
  return { x: gx, y: gy, z: gz, mesh: ring };
});
let nextGate = 0;
let rallyStart = 0;
let rallyStarted = false;
let bestLapSec: number | null = null;
gates[0].mesh.material = activeRingMat;

// ---- Playable Actors (GT Coupe, 17-Joint IK/Ragdoll Explorer, 4-Point Buoyant Speedboat)
const car = new VehicleActor(scene, surfaceHeight, new THREE.Vector3(RAMP_X, 0, 1.5), WATER_Y);
const player = new CharacterActor(scene, surfaceHeight, new THREE.Vector3(fireX + 1.5, 0, fireZ + 1.2));
const boat = new BoatActor(scene, (x, z, t, w) => water.waveHeightAt(x, z, t, w), baseTerrainHeight, new THREE.Vector3(PIER_X1 + 4.5, 0, PIER_Z + 1.5), WATER_Y);
boat.yaw = Math.PI * 0.42;
boat.resetInterpolation();
const camRig = new GameCameraRig(camera, surfaceHeight);
camRig.yaw = Math.PI - 0.18; // Start cleanly behind the GT Coupe looking straight at the stunt ramp & Gate 1!
camRig.pitch = 0.24;

world.addComponent(world.createEntity(), 'vehicle', car);
world.addComponent(world.createEntity(), 'character', player);
world.addComponent(world.createEntity(), 'boat', boat);

water.hideInReflection(foliage.grassMesh, embers.mesh, decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
let ssrOn = false;
let frames = 0;

type ControlMode = 'car' | 'foot' | 'boat';
let controlMode: ControlMode = 'car';
let firstPerson = false;
player.group.visible = false;
let simTime = 0;
let lastSnap = input.poll();

const viewBtn = document.getElementById('view-btn')!;
function setFirstPerson(on: boolean): void {
  firstPerson = on;
  viewBtn.classList.toggle('on', on);
  viewBtn.textContent = on ? '🎥 3P (V)' : '👁️ 1P (V)';
  if (on) {
    camRig.mode = 'firstPerson';
    camRig.pitch = 0.0;
    const activeYaw = controlMode === 'car' ? car.yaw : controlMode === 'boat' ? boat.yaw : player.yaw;
    camRig.yaw = activeYaw + Math.PI;
    showToast('👁️ First-Person Cam — press V to switch back');
  } else {
    camRig.mode = controlMode === 'foot' ? 'thirdPerson' : 'chase';
    camRig.pitch = 0.24;
  }
}
viewBtn.addEventListener('click', () => setFirstPerson(!firstPerson));
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'v') setFirstPerson(!firstPerson);
});

const toastEl = document.getElementById('toast')!;
let toastTimer = 0;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function setControlMode(next: ControlMode): void {
  if (next === controlMode) return;
  const prev = controlMode;
  controlMode = next;
  if (next === 'car') {
    player.ragdoll = false;
    player.group.visible = false;
    camRig.mode = 'chase';
    camRig.yaw = car.yaw + Math.PI - 0.16;
    showToast('Driving GT Coupe — aim for the glowing cyan Rally Gates!');
  } else if (next === 'boat') {
    player.ragdoll = false;
    player.group.visible = false;
    camRig.mode = 'chase';
    camRig.yaw = boat.yaw + Math.PI + 0.28;
    showToast('Sailing Buoyant Runabout across the 6-wave Gerstner lake!');
  } else {
    player.group.visible = true;
    player.ragdoll = false;
    if (prev === 'boat') {
      player.position.set(PIER_X1 - 2.0, surfaceHeight(PIER_X1 - 2.0, PIER_Z), PIER_Z);
    } else {
      const ex = car.position.x + Math.cos(car.yaw) * 2.6;
      const ez = car.position.z - Math.sin(car.yaw) * 2.6;
      player.position.set(ex, surfaceHeight(ex, ez), ez);
    }
    player.resetInterpolation();
    camRig.mode = 'thirdPerson';
    showToast('On Foot (2-Bone IK) — press F for Verlet Ragdoll or walk to the Pier!');
  }
  syncModeButtons();
}

// Register main ECS simulation system
world.addSystem({
  name: 'alpine-rally-sandbox',
  fixedUpdate(dt) {
    simTime += dt;
    wind.update(dt);

    if (lastSnap.interactPressed) {
      if (controlMode === 'car') {
        setControlMode('foot');
      } else if (controlMode === 'boat') {
        controlMode = 'foot';
        player.group.visible = true;
        player.ragdoll = false;
        player.position.set(PIER_X1 - 2.0, surfaceHeight(PIER_X1 - 2.0, PIER_Z), PIER_Z);
        player.resetInterpolation();
        camRig.mode = 'thirdPerson';
        syncModeButtons();
      } else {
        const dCar = player.position.distanceTo(car.position);
        const dBoat = player.position.distanceTo(boat.position);
        if (dBoat < 9.0 && dBoat <= dCar) setControlMode('boat');
        else if (dCar < 7.0) setControlMode('car');
        else showToast('Walk closer to the GT Coupe or Lakeside Pier Boat to board!');
      }
    }

    if (lastSnap.ragdollPressed) {
      if (controlMode === 'car') {
        controlMode = 'foot';
        player.group.visible = true;
        player.position.set(car.position.x, car.position.y + 1.4, car.position.z);
        player.yaw = car.yaw;
        player.resetInterpolation();
        camRig.mode = 'thirdPerson';
        player.triggerRagdoll(new THREE.Vector3(Math.sin(car.yaw), 0.72, Math.cos(car.yaw)), Math.max(9.0, Math.abs(car.speed) * 0.85));
        camRig.addShake(0.6);
        audio.playImpact(1.0);
        syncModeButtons();
      } else if (controlMode === 'foot') {
        if (player.ragdoll) player.standUp();
        else {
          player.triggerRagdoll(new THREE.Vector3(-Math.sin(camRig.yaw), 0.35, -Math.cos(camRig.yaw)), 9.5);
          camRig.addShake(0.45);
          audio.playImpact(0.8);
        }
      }
    }

    if (lastSnap.gustPressed) {
      const origin = controlMode === 'car' ? car.position : controlMode === 'boat' ? boat.position : player.position;
      wind.triggerGust(origin.x, origin.z, 3.0);
      audio.playImpact(0.5);
      showToast('Radial Wind Gust sweeping through forest & grass!');
    }

    const wasGrounded = car.grounded;
    const hit = car.update(
      dt,
      controlMode === 'car' ? { throttle: lastSnap.moveY, steer: lastSnap.moveX, handbrake: lastSnap.handbrake, boost: lastSnap.boost } : null,
      sky.sunDir,
      sky.sunColor,
      sky.night,
      [],
      alpineCollision, // trees are in the spatial hash (+ lake barrier) — no linear tree scan
    );
    if (hit || (!wasGrounded && car.grounded)) {
      camRig.addShake(hit ? 0.42 : 0.32);
      audio.playImpact(hit ? 0.7 : 0.55);
      particles.burst({ x: car.position.x, y: car.position.y + 0.45, z: car.position.z, count: 16, colorStart: 0xffd26a, colorEnd: 0xff5a1a, additive: true });
    }
    // Tire dust / drift smoke & blue-orange nitro exhaust flames
    const carSpd = Math.abs(car.speed);
    if (car.grounded && (carSpd > 5.5 || (lastSnap.handbrake && carSpd > 2.5))) {
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      const rx = car.position.x - sy * 1.45, rz = car.position.z - cy * 1.45;
      particles.emitTireSmoke(rx + cy * 0.72, car.position.y, rz - sy * 0.72, sy * car.speed, cy * car.speed, lastSnap.handbrake);
      particles.emitTireSmoke(rx - cy * 0.72, car.position.y, rz + sy * 0.72, sy * car.speed, cy * car.speed, lastSnap.handbrake);
      if (lastSnap.handbrake || Math.abs(car.steerAngle) > 0.32) {
        const n = terrain.normalAt(rx, rz);
        decals.spawn({ kind: 'skid', x: rx, y: car.position.y + 0.02, z: rz, nx: n.x, ny: n.y, nz: n.z, angle: car.yaw, width: 1.55, length: 1.2, life: 22 });
      }
    }
    if (controlMode === 'car' && lastSnap.boost && lastSnap.moveY > 0.1) {
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      particles.emitNitroFlame(car.position.x - sy * 2.15 + cy * 0.42, car.position.y + 0.35, car.position.z - cy * 2.15 - sy * 0.42, -sy, -cy);
      particles.emitNitroFlame(car.position.x - sy * 2.15 - cy * 0.42, car.position.y + 0.35, car.position.z - cy * 2.15 + sy * 0.42, -sy, -cy);
    }
    if (Math.abs(boat.speed) > 2.2) {
      const sy = Math.sin(boat.yaw), cy = Math.cos(boat.yaw);
      particles.emitWaterSpray(boat.position.x - sy * 1.9, WATER_Y, boat.position.z - cy * 1.9, -sy * boat.speed, -cy * boat.speed);
    }

    boat.update(
      dt,
      simTime,
      wind.strength,
      sky.night,
      controlMode === 'boat' ? { throttle: lastSnap.moveY, steer: lastSnap.moveX, boost: lastSnap.boost } : null,
    );

    player.update(
      dt,
      simTime,
      controlMode === 'foot' ? { moveX: lastSnap.moveX, moveY: lastSnap.moveY, cameraYaw: camRig.yaw, sprint: lastSnap.boost, jump: lastSnap.jump } : null,
      alpineCollision,
    );

    // Check active Rally Checkpoint ring pass-through!
    const runner = controlMode === 'car' ? car.position : player.position;
    const g = gates[nextGate];
    if (Math.hypot(runner.x - g.x, runner.z - g.z) < 4.5 && Math.abs(runner.y - g.y) < 5.5) {
      if (!rallyStarted) {
        rallyStarted = true;
        rallyStart = simTime;
      }
      audio.playChime(nextGate);
      particles.burst({ x: g.x, y: g.y + 2.2, z: g.z, count: 28, speedMax: 10, colorStart: 0x62f2ff, colorEnd: 0x3ef0a0, additive: true });
      g.mesh.material = doneRingMat;
      nextGate++;
      if (nextGate >= gates.length) {
        const lap = simTime - rallyStart;
        bestLapSec = bestLapSec === null ? lap : Math.min(bestLapSec, lap);
        showToast(`🏁 Rally Lap Complete in ${lap.toFixed(1)}s! (Best: ${bestLapSec.toFixed(1)}s)`);
        nextGate = 0;
        rallyStarted = false;
        for (const gt of gates) gt.mesh.material = idleRingMat;
      } else {
        showToast(`Gate ${nextGate}/${gates.length} cleared! (${(simTime - rallyStart).toFixed(1)}s)`);
      }
      gates[nextGate].mesh.material = activeRingMat;
    }

    lastSnap.interactPressed = false;
    lastSnap.ragdollPressed = false;
    lastSnap.gustPressed = false;
  },
  renderUpdate(dt, alpha) {
    // Render-interpolate every actor between its last two fixed-step poses, and drive the camera from that
    car.interpolate(alpha);
    boat.interpolate(alpha);
    player.interpolate(alpha);
    const active =
      controlMode === 'car'
        ? { position: car.renderPosition, yaw: car.renderYaw, speed: car.speed, eyeHeight: 1.38, cockpitForward: 0.45 }
        : controlMode === 'boat'
          ? { position: boat.renderPosition, yaw: boat.renderYaw, speed: boat.speed, eyeHeight: 1.45, cockpitForward: 0.35 }
          : { position: player.renderPosition, yaw: player.renderYaw, speed: player.speed, eyeHeight: 1.62 };

    if (firstPerson) {
      camRig.mode = 'firstPerson';
      if (controlMode !== 'foot' && Math.abs(lastSnap.lookX) < 1e-4) {
        const fwdYaw = active.yaw + Math.PI;
        let diff = fwdYaw - camRig.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        camRig.yaw += diff * Math.min(1, dt * 7);
      }
      player.group.visible = false;
    } else if (controlMode === 'foot') {
      player.group.visible = true;
      camRig.mode = 'thirdPerson';
    } else {
      camRig.mode = 'chase';
    }

    camRig.update(dt, active, lastSnap.lookX, lastSnap.lookY, lastSnap.zoomDelta);
    lastSnap.lookX = 0;
    lastSnap.lookY = 0;
    lastSnap.zoomDelta = 0;

    // Animate campfire flicker, embers & active rally gate pulse
    const flick = 0.85 + 0.15 * Math.sin(simTime * 17) + 0.1 * Math.sin(simTime * 29);
    fireLight.intensity = (16 + 18 * sky.night) * flick;
    flameMesh.scale.set(0.92 + 0.12 * flick, 0.85 + 0.25 * flick, 0.92 + 0.12 * flick);
    pierLight.intensity = 4 + 22 * sky.night;
    activeRingMat.emissiveIntensity = 4.2 + Math.sin(simTime * 6.0) * 1.6;

    const wv = wind.sampleAt(fireX, fireZ);
    for (let i = 0; i < EMBER_N; i++) {
      const p = (emberPhase[i] + simTime * 0.42) % 1;
      const ang = i * 2.39996 + simTime * 1.4;
      const rad = 0.15 + p * 0.65;
      emberPos[i * 3] = fireX + Math.cos(ang) * rad + wv.x * p * 1.6;
      emberPos[i * 3 + 1] = fireY + 0.35 + p * 3.4;
      emberPos[i * 3 + 2] = fireZ + Math.sin(ang) * rad + wv.y * p * 1.6;
    }
    embers.commit();

    // Weather drives the sky (rain fog, overcast clouds), the ground (wet / snowy) and the lake (rain ripples).
    sky.rain = weather.rainIntensity;
    sky.wind = wind.strength;
    sky.cloudCoverage = THREE.MathUtils.lerp(0.3, 0.86, Math.max(weather.rainIntensity, weather.snowIntensity * 0.8));
    terrain.setWetness(weather.wetness);
    terrain.setSnowCover(weather.snowCover);
    sky.update(camera.position, dt);
    foliage.setLighting(sky.sunDir, sky.sunColor, sky.night);
    particles.update(dt, wind.direction.x * wind.strength, wind.direction.y * wind.strength);
    decals.update(dt);
    weather.update(dt, camera.position, wind.direction.x * wind.strength * 2.2, wind.direction.y * wind.strength * 2.2);
    water.update(simTime, wind.strength + weather.rainIntensity * 0.65, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog, weather.rainIntensity);
    audio.update(wind.strength, controlMode === 'boat' ? boat.speed : car.speed, controlMode !== 'foot');
    // Wet-ground screen-space reflections (with hysteresis: toggling SSR rebuilds the post graph).
    if (!ssrOn && weather.wetness > 0.3) ssrOn = true;
    else if (ssrOn && weather.wetness < 0.12) ssrOn = false;
    pipeline.setSsr(ssrOn ? 1 : 0);
    // Exposure: physical EV from the sky × demo bias, lifted at golden hour (backlit valley) and lowered under rain.
    const golden = (1 - THREE.MathUtils.smoothstep(sky.sunDir.y, 0.05, 0.35)) * (1 - sky.night);
    const bias = EXPOSURE_BIAS * (1 + 0.3 * golden + 0.25 * sky.night) * (1 - 0.3 * weather.rainIntensity);
    pipeline.renderer.toneMappingExposure = (sky.autoExposure ? sky.atmosphere.autoExposure : Number(pipeline.settings.exposure)) * bias;
    // Lighter valley haze than the facade default (it is tuned for Render Lab's 1.4 km vista), esp. in rain.
    const fogMul = (sky.fogMul * 0.6) / (1 + 1.6 * weather.rainIntensity);
    pipeline.render(dt, undefined, { fogMul, fireIntensity: flick * (0.35 + 0.65 * sky.night), snow: weather.snowIntensity });
    frames++;
  },
});

// ---- HUD, Collapsible Menu, Virtual TouchControls & Non-Interactive Auto Demo
const hudEl = document.getElementById('hud')!;
const menuBtn = document.getElementById('menu-btn')!;
const autoBtn = document.getElementById('auto-btn')!;
const padBtn = document.getElementById('pad-btn')!;
const miniFpsEl = document.getElementById('mini-fps')!;
const statsEl = document.getElementById('stats')!;
const rallyEl = document.getElementById('rally')!;
const modeRow = document.getElementById('mode-row')!;
const ctrlEl = document.getElementById('controls')!;

let menuOpen = window.innerWidth >= 760;
function setMenuOpen(open: boolean): void {
  menuOpen = open;
  hudEl.classList.toggle('hidden', !open);
  menuBtn.textContent = open ? '✕ Hide Menu' : '☰ Menu';
  menuBtn.classList.toggle('on', open);
}
menuBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
setMenuOpen(menuOpen);

const touchPad = new TouchControls([
  { id: 'boost', label: 'BOOST', hold: true, accent: true },
  { id: 'jump', label: 'DRIFT\nJUMP', hold: true },
  { id: 'mode', label: 'MODE\n(E)', onPress: () => { lastSnap.interactPressed = true; } },
  { id: 'ragdoll', label: 'RAG\n(F)', onPress: () => { lastSnap.ragdollPressed = true; } },
]);
const syncPadBtn = () => {
  padBtn.classList.toggle('on', touchPad.visible);
  padBtn.textContent = touchPad.visible ? '🕹️ Pad On' : '🕹️ Pad';
};
padBtn.addEventListener('click', () => { touchPad.toggle(); syncPadBtn(); });
syncPadBtn();

let autoDemo = new URLSearchParams(window.location.search).get('demo') === 'auto';
let autoPhaseT = 0;
function setAutoDemo(on: boolean): void {
  autoDemo = on;
  autoBtn.classList.toggle('auto-on', on);
  autoBtn.textContent = on ? '■ Stop Auto' : '▶ Auto Demo';
  if (on) {
    setMenuOpen(false);
    touchPad.setVisible(false);
    syncPadBtn();
    showToast('Auto Demo active — sit back or press WASD to take control!');
  }
}
autoBtn.addEventListener('click', () => setAutoDemo(!autoDemo));
if (autoDemo) setAutoDemo(true);
const mkBtn = (parent: HTMLElement, label: string, onClick: () => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onClick;
  parent.appendChild(b);
  return b;
};

const carBtn = mkBtn(modeRow, '🚗 GT Coupe', () => setControlMode('car'));
const footBtn = mkBtn(modeRow, '🏃 On Foot (IK)', () => setControlMode('foot'));
const boatBtn = mkBtn(modeRow, '🚤 Lake Boat', () => setControlMode('boat'));
mkBtn(modeRow, '💥 Ragdoll (F)', () => { lastSnap.ragdollPressed = true; });
const RAGDOLL_MODES: { label: string; mode: RagdollMode }[] = [
  { label: 'Active', mode: 'active' },
  { label: 'Bracing', mode: 'bracing' },
  { label: 'Animated', mode: 'animated' },
  { label: 'Limp', mode: 'limp' },
];
let ragdollModeIdx = 0;
const ragModeBtn = mkBtn(modeRow, '🦴 Rag: Active', () => {
  ragdollModeIdx = (ragdollModeIdx + 1) % RAGDOLL_MODES.length;
  const next = RAGDOLL_MODES[ragdollModeIdx];
  player.setRagdollMode(next.mode);
  ragModeBtn.textContent = `🦴 Rag: ${next.label}`;
  showToast(`Ragdoll mode: ${next.label}`);
});
mkBtn(modeRow, '⚡ Hit Shoulder', () => {
  if (controlMode !== 'foot') setControlMode('foot');
  player.applyImpulseAtJoint(
    RAGDOLL_JOINTS.L_SH,
    new THREE.Vector3(-Math.sin(camRig.yaw), 0.22, -Math.cos(camRig.yaw)),
    10.5,
  );
  showToast('Localized shoulder impulse — rotational whip & fall bracing');
});
function syncModeButtons(): void {
  carBtn.classList.toggle('on', controlMode === 'car');
  footBtn.classList.toggle('on', controlMode === 'foot');
  boatBtn.classList.toggle('on', controlMode === 'boat');
}
syncModeButtons();

const TIME_STOPS = [
  { label: 'Day', hour: 13.5 },
  { label: 'Sunset', hour: 17.4 },
  { label: 'Night', hour: 22.8 },
];
let timeIdx = 1;
const timeBtn = mkBtn(ctrlEl, 'Sunset', () => {
  timeIdx = (timeIdx + 1) % TIME_STOPS.length;
  sky.hour = TIME_STOPS[timeIdx].hour;
  timeBtn.textContent = TIME_STOPS[timeIdx].label;
});

const WEATHER_STOPS: { label: string; mode: WeatherMode }[] = [
  { label: 'Clear', mode: 'clear' },
  { label: 'Rain', mode: 'rain' },
  { label: 'Storm', mode: 'storm' },
  { label: 'Snow', mode: 'snow' },
];
let weatherIdx = 0;
const weatherBtn = mkBtn(ctrlEl, 'Weather: Clear', () => {
  weatherIdx = (weatherIdx + 1) % WEATHER_STOPS.length;
  weather.setMode(WEATHER_STOPS[weatherIdx].mode);
  weatherBtn.textContent = `Weather: ${WEATHER_STOPS[weatherIdx].label}`;
});

const PAINTS: [string, number, number][] = [
  ['Meta Emerald', 0x0b6b66, 0.84],
  ['Rally Pearl', 0xe2e8f0, 0.25],
  ['Obsidian', 0x161a24, 0.90],
];
let paintIdx = 0;
const paintBtn = mkBtn(ctrlEl, 'Paint: Meta', () => {
  paintIdx = (paintIdx + 1) % PAINTS.length;
  const [name, hex, m] = PAINTS[paintIdx];
  car.setPaintColor(hex, m);
  paintBtn.textContent = `Paint: ${name.split(' ')[0]}`;
});

const audioBtn = mkBtn(ctrlEl, '🔇 Audio', () => {
  const on = audio.toggle();
  audioBtn.textContent = on ? '🔊 Audio' : '🔇 Audio';
  audioBtn.classList.toggle('on', on);
});

const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
const tierBtns = tiers.map((t) =>
  mkBtn(ctrlEl, t[0].toUpperCase() + t.slice(1), () => {
    pipeline.setQuality(t, DEMO_LOOK);
    tierBtns.forEach((x, idx) => x.classList.toggle('on', tiers[idx] === t));
  }),
);
tierBtns[tiers.indexOf(pipeline.tier)]?.classList.add('on');

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 't') timeBtn.click();
  if (k === 'h') setMenuOpen(!menuOpen);
});

let hudTimer = 0;
const loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: (dt) => {
    if (autoDemo) {
      autoPhaseT += dt;
      const cycle = autoPhaseT % 34;
      if (cycle < 18) {
        if (controlMode !== 'car') {
          setControlMode('car');
          autoPilot.reset();
        }
        const g = gates[nextGate];
        const ctrl = autoPilot.update({
          dt,
          x: car.position.x,
          z: car.position.z,
          yaw: car.yaw,
          speed: car.speed,
          targetX: g.x,
          targetZ: g.z,
          collision: alpineCollision,
        });
        lastSnap.moveX = ctrl.steer;
        lastSnap.moveY = ctrl.throttle;
        lastSnap.boost = ctrl.boost;
        lastSnap.handbrake = ctrl.handbrake;
      } else if (cycle < 27) {
        if (controlMode !== 'boat') setControlMode('boat');
        const ang = (cycle - 18) * 0.42;
        const tx = LAKE_CX + Math.cos(ang) * 14;
        const tz = LAKE_CZ + Math.sin(ang) * 14;
        const desiredYaw = Math.atan2(tx - boat.position.x, tz - boat.position.z);
        let diff = desiredYaw - boat.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        lastSnap.moveX = THREE.MathUtils.clamp(-diff * 1.4, -1, 1);
        lastSnap.moveY = 0.75;
        lastSnap.boost = false;
      } else {
        if (controlMode !== 'foot') {
          setControlMode('foot');
          player.position.set(fireX + 1.8, surfaceHeight(fireX + 1.8, fireZ + 2.0), fireZ + 2.0);
          player.resetInterpolation();
        }
        lastSnap.moveX = 0.25;
        lastSnap.moveY = 0.35;
        lastSnap.boost = false;
      }
      sky.hour = 16.5 + ((autoPhaseT * 0.14) % 7.0);
      camRig.yaw += dt * 0.16;
    }
    world.fixedUpdate(dt);
  },
  onRender: (dt, alpha, emaMs) => {
    const polled = input.poll(dt);
    const userMoved = Math.abs(polled.moveX) > 0.08 || Math.abs(polled.moveY) > 0.08 || Math.abs(touchPad.state.moveX) > 0.08 || Math.abs(touchPad.state.moveY) > 0.08;
    if (autoDemo && userMoved) setAutoDemo(false);

    if (!autoDemo) {
      lastSnap.moveX = THREE.MathUtils.clamp(polled.moveX + touchPad.state.moveX, -1, 1);
      lastSnap.moveY = THREE.MathUtils.clamp(polled.moveY + touchPad.state.moveY, -1, 1);
      lastSnap.jump = polled.jump || !!touchPad.state.holds.jump;
      lastSnap.boost = polled.boost || !!touchPad.state.holds.boost;
      lastSnap.handbrake = polled.handbrake || !!touchPad.state.holds.jump;
    }
    lastSnap.lookX += polled.lookX;
    lastSnap.lookY += polled.lookY;
    lastSnap.zoomDelta += polled.zoomDelta;
    if (polled.interactPressed) lastSnap.interactPressed = true;
    if (polled.ragdollPressed) lastSnap.ragdollPressed = true;
    if (polled.gustPressed) lastSnap.gustPressed = true;

    world.renderUpdate(dt, alpha);
    profiler.recordFrame(emaMs);
    hudTimer += dt;
    if (hudTimer > 0.18) {
      hudTimer = 0;
      const st = pipeline.stats;
      const fpsStr = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps`;
      const spdKmh = Math.round(Math.abs(controlMode === 'boat' ? boat.speed : car.speed) * 3.6);
      const ragStr = (() => {
        if (!player.ragdoll) return 'On Foot (IK)';
        const t = player.getRagdollTelemetry();
        return `Ragdoll (${t.mode} · tone ${Math.round(t.muscleTone * 100)}% · brace ${Math.round(t.braceWeight * 100)}%)`;
      })();
      const modeStr = controlMode === 'car' ? `Car ${spdKmh} km/h` : controlMode === 'boat' ? `Boat ${spdKmh} km/h` : ragStr;
      miniFpsEl.textContent = `${fpsStr} · ${modeStr}`;
      statsEl.textContent = `${fpsStr} · ${emaMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${modeStr} · ${pipeline.backendName}`;
      const elapsed = rallyStarted ? ` · ${(simTime - rallyStart).toFixed(1)}s` : '';
      const best = bestLapSec !== null ? ` · Best ${bestLapSec.toFixed(1)}s` : '';
      rallyEl.textContent = `Rally Course: Gate ${nextGate + 1}/${gates.length}${elapsed}${best}`;
    }
  },
});
loop.start();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, ...pipeline.stats }),
};

Object.assign(window, {
  engineDemo: {
    scene, camera, pipeline, world, sky, terrain, water, wind, foliage, particles, weather, decals, car, player, boat, camRig, touchPad,
    setMode: setControlMode,
    setMenuOpen,
    setAutoDemo,
    setWeather: (m: WeatherMode) => {
      weather.setMode(m, true);
      weatherBtn.textContent = `Weather: ${m[0].toUpperCase() + m.slice(1)}`;
    },
    setTime: (h: number) => {
      sky.hour = h;
      timeBtn.textContent = h >= 20 || h < 6 ? 'Night' : h >= 16 ? 'Sunset' : 'Day';
    },
  },
});
