/**
 * Playable Open-World Alpine Sandbox built in ~150 lines entirely on `@render-lab/engine`!
 * Demonstrates: fixed-timestep EngineLoop, GameWorld ECS, InputManager (KB/Mouse/Gamepad),
 * RenderPipeline (AgX + CoD:AW EnergyBloom + 5 quality tiers), SkyAtmosphere + PMREM IBL,
 * Hex-tiled Specular-AA Terrain, 6-wave Gerstner Lake, Unified Wind + Instanced Alpine Forest/Grass,
 * Drivable Metamaterial & Retroreflective GT Coupe, and 2-Bone IK + Interactive Ragdoll Explorer.
 */
import * as THREE from 'three';
import {
  AudioBus,
  CharacterActor,
  EngineLoop,
  FoliageSystem,
  GameCameraRig,
  GameWorld,
  InputManager,
  RenderPipeline,
  SkyAtmosphere,
  TerrainSystem,
  VehicleActor,
  WaterSurface,
  WindField,
  type QualityTier,
} from '../../src/index';

const WATER_Y = 0.0;

/** Analytical alpine lake valley with rolling coastal hills, beach & outer mountain rim. */
function alpineHeight(x: number, z: number): number {
  const lakeDist = Math.hypot(x - 36, z - 28);
  const lakeDip = -4.2 * Math.max(0, 1 - THREE.MathUtils.smoothstep(lakeDist, 14, 46));
  const roadFlat = Math.max(0, 1 - THREE.MathUtils.smoothstep(Math.hypot(x, z), 8, 22));
  const hills =
    Math.sin(x * 0.032) * Math.cos(z * 0.028) * 4.5 +
    Math.sin(x * 0.075 + z * 0.055) * 1.6;
  const rim = THREE.MathUtils.smoothstep(Math.hypot(x, z), 90, 195) * 34.0;
  return 1.85 + (hills * (1 - roadFlat * 0.85)) + lakeDip + rim;
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 900);
const pipeline = new RenderPipeline(scene, camera, { tier: 'high', exposure: 1.06 });
const world = new GameWorld();
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const audio = new AudioBus();

const wind = new WindField();
const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 17.35, shadowMapSize: 2048 });
const terrain = new TerrainSystem(scene, { size: 420, segments: 192, waterLevel: WATER_Y, heightAt: alpineHeight });
const water = new WaterSurface(scene, { size: 170, segments: 112, waterLevel: WATER_Y, center: [36, 28] });
const foliage = new FoliageSystem(scene, wind, {
  heightAt: alpineHeight,
  waterLevel: WATER_Y,
  treeCount: 280,
  grassCount: 3800,
  spreadRadius: 145,
  exclude: (x, z) => Math.hypot(x, z) < 12 || Math.hypot(x - 36, z - 28) < 42,
});

const car = new VehicleActor(scene, alpineHeight, new THREE.Vector3(0, 0, 0), WATER_Y);
const player = new CharacterActor(scene, alpineHeight, new THREE.Vector3(3.6, 0, 1.5));
const camRig = new GameCameraRig(camera, alpineHeight);

// Register entities in the ECS world
const carEntity = world.createEntity();
world.addComponent(carEntity, 'vehicle', car);
const playerEntity = world.createEntity();
world.addComponent(playerEntity, 'character', player);

let driving = true;
player.group.visible = false;
let simTime = 0;
let lastSnap = input.poll();

const TIME_STOPS = [
  { label: 'Day', hour: 13.5 },
  { label: 'Sunset', hour: 17.45 },
  { label: 'Night', hour: 23.0 },
];
let timeIdx = 1;

// Register ECS game simulation system
world.addSystem({
  name: 'sandbox-gameplay',
  fixedUpdate(dt) {
    simTime += dt;
    wind.update(dt);

    if (lastSnap.interactPressed) {
      if (driving) {
        driving = false;
        player.group.visible = true;
        player.ragdoll = false;
        const exitX = car.position.x + Math.cos(car.yaw) * 2.4;
        const exitZ = car.position.z - Math.sin(car.yaw) * 2.4;
        player.position.set(exitX, alpineHeight(exitX, exitZ), exitZ);
        player.yaw = car.yaw;
        camRig.mode = 'thirdPerson';
      } else if (player.position.distanceTo(car.position) < 6.0) {
        driving = true;
        player.ragdoll = false;
        player.group.visible = false;
        camRig.mode = 'chase';
      }
    }

    if (lastSnap.ragdollPressed) {
      if (driving) {
        // Eject into ragdoll!
        driving = false;
        player.group.visible = true;
        player.position.set(car.position.x, car.position.y + 1.4, car.position.z);
        player.yaw = car.yaw;
        camRig.mode = 'thirdPerson';
        player.triggerRagdoll(new THREE.Vector3(Math.sin(car.yaw), 0.65, Math.cos(car.yaw)), Math.max(8, Math.abs(car.speed) * 0.9));
        camRig.addShake(0.6);
        audio.playImpact(1.0);
      } else if (player.ragdoll) {
        player.standUp();
      } else {
        const fwd = new THREE.Vector3(-Math.sin(camRig.yaw), 0.35, -Math.cos(camRig.yaw));
        player.triggerRagdoll(fwd, 9.5);
        camRig.addShake(0.45);
        audio.playImpact(0.8);
      }
    }

    if (lastSnap.gustPressed) {
      const origin = driving ? car.position : player.position;
      wind.triggerGust(origin.x, origin.z, 2.8);
      audio.playImpact(0.5);
    }

    const hit = car.update(
      dt,
      driving ? { throttle: lastSnap.moveY, steer: lastSnap.moveX, handbrake: lastSnap.handbrake, boost: lastSnap.boost } : null,
      sky.sunDir,
      sky.sunColor,
      sky.night,
      foliage.treeColliders,
    );
    if (hit) {
      camRig.addShake(0.4);
      audio.playImpact(0.7);
    }

    player.update(
      dt,
      simTime,
      driving ? null : { moveX: lastSnap.moveX, moveY: lastSnap.moveY, cameraYaw: camRig.yaw, sprint: lastSnap.boost, jump: lastSnap.jump },
    );

    // Clear edge triggers after fixed step consumes them
    lastSnap.interactPressed = false;
    lastSnap.ragdollPressed = false;
    lastSnap.gustPressed = false;
  },
  renderUpdate(dt) {
    const active = driving
      ? { position: car.position, yaw: car.yaw, speed: car.speed }
      : { position: player.position, yaw: player.yaw, speed: player.speed };
    camRig.update(dt, active, lastSnap.lookX, lastSnap.lookY, lastSnap.zoomDelta);
    lastSnap.lookX = 0;
    lastSnap.lookY = 0;
    lastSnap.zoomDelta = 0;

    sky.update(camera.position);
    water.update(simTime, wind.strength, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog);
    audio.update(wind.strength, car.speed, driving);
    pipeline.render(dt);
  },
});

// Compact HUD buttons (Time-of-day, Quality tiers, Mode & Audio)
const statsEl = document.getElementById('stats')!;
const ctrlEl = document.getElementById('controls')!;
const mkBtn = (label: string, onClick: () => void) => {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onClick;
  ctrlEl.appendChild(b);
  return b;
};
const timeBtn = mkBtn('Time: Sunset', () => {
  timeIdx = (timeIdx + 1) % TIME_STOPS.length;
  sky.hour = TIME_STOPS[timeIdx].hour;
  timeBtn.textContent = `Time: ${TIME_STOPS[timeIdx].label}`;
});
const audioBtn = mkBtn('🔇 Audio', () => {
  const on = audio.toggle();
  audioBtn.textContent = on ? '🔊 Audio' : '🔇 Audio';
  audioBtn.classList.toggle('on', on);
});
const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
const tierBtns = tiers.map((t) =>
  mkBtn(t[0].toUpperCase() + t.slice(1), () => {
    pipeline.setQuality(t);
    sky.setShadowMapSize(t === 'low' ? 0 : t === 'high' || t === 'ultra' ? 2048 : 1024);
    tierBtns.forEach((x, idx) => x.classList.toggle('on', tiers[idx] === t));
  }),
);
tierBtns[tiers.indexOf(pipeline.tier)]?.classList.add('on');

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 't') timeBtn.click();
});

let hudTimer = 0;
const loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: (dt) => world.fixedUpdate(dt),
  onRender: (dt, alpha, emaMs) => {
    lastSnap = input.poll();
    world.renderUpdate(dt, alpha);
    hudTimer += dt;
    if (hudTimer > 0.2) {
      hudTimer = 0;
      const st = pipeline.stats;
      const mode = driving ? `Driving ${(Math.abs(car.speed) * 3.6).toFixed(0)} km/h` : player.ragdoll ? 'Ragdoll' : 'On Foot (IK)';
      statsEl.textContent = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps · ${emaMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${mode}`;
    }
  },
});
loop.start();

// Expose cleanly for console inspection / visual QA
Object.assign(window, { engineDemo: { scene, camera, pipeline, world, sky, terrain, water, wind, foliage, car, player, camRig, setTime: (h: number) => { sky.hour = h; } } });
