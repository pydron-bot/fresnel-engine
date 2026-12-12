/**
 * Curbside City — Full Open-City Synthwave Driving & On-Foot Port built 100% on Fresnel Engine!
 * Lives strictly inside `fresnel-engine/examples/curbside-city/` as the v0.9.0 engine stress-test.
 *
 * Exercises every Fresnel Engine subsystem simultaneously:
 *  - RoadGraph (6x6 avenues, traffic signals, live A* GPS routing)
 *  - CityBuilder (100 lit skyline towers, neon rooftop trims, wet-puddle asphalt, lamps & signal orbs)
 *  - CollisionWorld (100 AABB building colliders with smooth wall-sliding)
 *  - TrafficSystem (32 instanced AI vehicles) + CrowdSystem (64 instanced sidewalk pedestrians)
 *  - Autonomous Police Pursuit AI (`steerPursuit`) responding to Heat stars!
 *  - VehicleActor (metamaterial GT coupe + nitro) + CharacterActor (17-joint 2-bone IK + Verlet ragdoll)
 *  - ParticleSystem (drift smoke, nitro flames, sparks, drop-off bursts) + WeatherSystem (Rain/Storm/Clear)
 *  - MinimapRadar (live streets, A* cyan GPS path, traffic/police blips, objective beacon) + SaveStore + EventBus + AudioBus
 */
import * as THREE from 'three';
import {
  AudioBus,
  CharacterActor,
  CityBuilder,
  CollisionWorld,
  CrowdSystem,
  EngineLoop,
  EventBus,
  GameCameraRig,
  InputManager,
  MinimapRadar,
  ParticleSystem,
  RenderPipeline,
  RoadGraph,
  SaveStore,
  SkyAtmosphere,
  steerPursuit,
  TouchControls,
  TrafficSystem,
  VehicleActor,
  WeatherSystem,
  type QualityTier,
  type RadarBlip,
  type WeatherMode,
} from '../../src/index';

interface CityEvents {
  delivery: { earned: number; totalCred: number; streak: number };
  collision: { kind: string; speed: number };
  heatChanged: { heat: number };
}

const COLS = 6;
const ROWS = 6;
const SPACING = 46;
const ROAD_W = 11.5;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.15, 750);
const pipeline = new RenderPipeline(scene, camera, { tier: 'high', exposure: 1.08, bloomStrength: 0.48 });
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const audio = new AudioBus();
const bus = new EventBus<CityEvents>();
const save = new SaveStore('fresnel-curbside-v1', 1, { bestCred: 0, deliveries: 0 });

const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 21.8, shadowMapSize: 2048, shadowHalfSpan: 64 });
const collision = new CollisionWorld(16);
const graph = RoadGraph.createGrid({ cols: COLS, rows: ROWS, spacing: SPACING, roadWidth: ROAD_W, speedLimit: 14.5 });
const city = new CityBuilder(scene, graph, {
  cols: COLS,
  rows: ROWS,
  spacing: SPACING,
  roadWidth: ROAD_W,
  seed: 707,
  neonAccent: true,
  collisionWorld: collision,
});

const traffic = new TrafficSystem(scene, graph, 32, () => 0);
const crowd = new CrowdSystem(scene, graph, 64, () => 0.22);
const particles = new ParticleSystem(scene, 512, 512);
const weather = new WeatherSystem(scene, 560, 280);
weather.setMode('rain', true);

// Player GT Coupe & 17-Joint IK/Ragdoll Explorer
const startNode = graph.nearestNode(0, -SPACING * 0.5) ?? graph.nodes[0];
const car = new VehicleActor(scene, () => 0, new THREE.Vector3(startNode.x - 2.6, 0, startNode.z - 12), -5);
car.setPaintColor(0x0b6b66, 0.88);
const player = new CharacterActor(scene, () => 0, new THREE.Vector3(startNode.x + 6, 0, startNode.z - 12));
player.group.visible = false;

// Autonomous Police Pursuit Cruiser (activates when Heat >= 1!)
const policeGroup = new THREE.Group();
const polBody = new THREE.Mesh(
  new THREE.BoxGeometry(1.94, 0.66, 4.3),
  new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.25, metalness: 0.72 }),
);
polBody.position.y = 0.52;
polBody.castShadow = true;
const polCabin = new THREE.Mesh(
  new THREE.BoxGeometry(1.62, 0.52, 2.05),
  new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.4 }),
);
polCabin.position.set(0, 1.02, -0.2);
const polBarL = new THREE.Mesh(
  new THREE.BoxGeometry(0.62, 0.14, 0.24),
  new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 6.0 }),
);
polBarL.position.set(-0.34, 1.35, -0.15);
const polBarR = new THREE.Mesh(
  new THREE.BoxGeometry(0.62, 0.14, 0.24),
  new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 6.0 }),
);
polBarR.position.set(0.34, 1.35, -0.15);
policeGroup.add(polBody, polCabin, polBarL, polBarR);
const policePos = new THREE.Vector3(startNode.x - SPACING, 0, startNode.z + SPACING);
let policeYaw = 0;
let policeSpeed = 0;
policeGroup.position.copy(policePos);
scene.add(policeGroup);

// Glowing Delivery / Drop-Off Beacon Column
const beaconGroup = new THREE.Group();
const beaconRing = new THREE.Mesh(
  new THREE.TorusGeometry(3.4, 0.16, 10, 32),
  new THREE.MeshStandardMaterial({ color: 0xff4fd8, emissive: 0xff4fd8, emissiveIntensity: 5.5 }),
);
beaconRing.rotation.x = Math.PI * 0.5;
beaconRing.position.y = 0.22;
const beaconBeam = new THREE.Mesh(
  new THREE.CylinderGeometry(1.1, 2.6, 22, 16, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
);
beaconBeam.position.y = 11;
beaconGroup.add(beaconRing, beaconBeam);
scene.add(beaconGroup);

let objectiveNodeIdx = graph.nodes.length - 2;
let objectivePos = new THREE.Vector3();
function pickNextObjective(): void {
  const cur = car.position;
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    const d = Math.hypot(n.x - cur.x, n.z - cur.z);
    if (d > 65 && d < 175) {
      const score = d + ((i * 37 + deliveries * 53) % 70);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
  }
  objectiveNodeIdx = bestIdx;
  const n = graph.nodes[objectiveNodeIdx];
  objectivePos.set(n.x, 0, n.z);
  beaconGroup.position.set(n.x, 0, n.z);
}

let cred = 0;
let deliveries = 0;
let heat = 0;
let heatDecayTimer = 0;
let nitro = 1.0;
let onFoot = false;
let simTime = 0;
let hitCooldown = 0;

pickNextObjective();

const camRig = new GameCameraRig(camera, () => 0);
camRig.yaw = Math.PI - 0.14;
camRig.pitch = 0.24;
camRig.distance = 10.2;

// MinimapRadar mounted cleanly (compact on narrow mobile viewports so touch pad stays free)
const isCompact = window.innerWidth <= 760;
const radar = new MinimapRadar(graph, { size: isCompact ? 116 : 172, worldRadius: 118, headingUp: true });
document.getElementById('radar-wrap')!.appendChild(radar.canvas);

// Collapsible Menu, Virtual TouchControls & Autonomous GPS Demo Mode
const hudEl = document.getElementById('hud')!;
const menuBtn = document.getElementById('menu-btn')!;
const autoBtn = document.getElementById('auto-btn')!;
const padBtn = document.getElementById('pad-btn')!;
const miniFpsEl = document.getElementById('mini-fps')!;
const statsEl = document.getElementById('stats')!;
const credEl = document.getElementById('cred')!;
const heatEl = document.getElementById('heat')!;
const bestEl = document.getElementById('best')!;
const spdValEl = document.getElementById('spd-val')!;
const nitroFillEl = document.getElementById('nitro-fill')!;
const toastEl = document.getElementById('toast')!;
const ctrlEl = document.getElementById('controls')!;

let menuOpen = !isCompact;
function setMenuOpen(open: boolean): void {
  menuOpen = open;
  hudEl.classList.toggle('hidden', !open);
  menuBtn.textContent = open ? '✕ Hide' : '☰ Menu';
  menuBtn.classList.toggle('on', open);
}
menuBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
setMenuOpen(menuOpen);

const touchPad = new TouchControls([
  { id: 'boost', label: 'NITRO', hold: true, accent: true },
  { id: 'jump', label: 'DRIFT\nJUMP', hold: true },
  { id: 'mode', label: 'CAR /\nFOOT', onPress: () => { lastSnap.interactPressed = true; } },
  { id: 'ragdoll', label: 'RAG\n(F)', onPress: () => { lastSnap.ragdollPressed = true; } },
]);
const syncPadBtn = () => {
  padBtn.classList.toggle('on', touchPad.visible);
  padBtn.textContent = touchPad.visible ? '🕹️ Pad On' : '🕹️ Pad';
};
padBtn.addEventListener('click', () => { touchPad.toggle(); syncPadBtn(); });
syncPadBtn();

let autoDemo = new URLSearchParams(window.location.search).get('demo') === 'auto';
let autoClock = 0;
function setAutoDemo(on: boolean): void {
  autoDemo = on;
  autoBtn.classList.toggle('auto-on', on);
  autoBtn.textContent = on ? '■ Stop Auto' : '▶ Auto Demo';
  if (on) {
    if (onFoot) toggleOnFoot();
    setMenuOpen(false);
    touchPad.setVisible(false);
    syncPadBtn();
    showToast('Autonomous GPS Showcase active — press WASD or Stop Auto to drive!');
  }
}
autoBtn.addEventListener('click', () => setAutoDemo(!autoDemo));
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'h') setMenuOpen(!menuOpen);
});

let toastTimer = 0;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

function syncScoreHud(): void {
  credEl.textContent = `CRED: ${cred}`;
  const stars = Math.min(5, Math.floor(heat));
  heatEl.textContent = `HEAT: ${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`;
  bestEl.textContent = `BEST: ${save.data.bestCred}`;
}
syncScoreHud();

bus.on('delivery', ({ earned, totalCred, streak }) => {
  if (totalCred > save.data.bestCred) save.save({ bestCred: totalCred, deliveries: save.data.deliveries + 1 });
  syncScoreHud();
  showToast(`+${earned} CRED · Drop #${streak} complete! Follow cyan GPS route.`);
});
bus.on('heatChanged', () => syncScoreHud());

function addHeat(amount: number): void {
  const prev = Math.floor(heat);
  heat = Math.min(5, heat + amount);
  heatDecayTimer = 8.0;
  if (Math.floor(heat) !== prev) {
    bus.emit('heatChanged', { heat });
    if (Math.floor(heat) > prev) showToast(`🚨 Heat Level ${Math.floor(heat)} — Police Cruiser in pursuit!`);
  }
}

// HUD Controls
function mkBtn(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onClick;
  ctrlEl.appendChild(b);
  return b;
}

const modeBtn = mkBtn('🚗 Driving (E)', () => toggleOnFoot());
function toggleOnFoot(): void {
  onFoot = !onFoot;
  if (onFoot) {
    player.group.visible = true;
    player.ragdoll = false;
    player.position.set(car.position.x + Math.cos(car.yaw) * 2.5, 0, car.position.z - Math.sin(car.yaw) * 2.5);
    camRig.mode = 'thirdPerson';
    modeBtn.textContent = '🏃 On Foot (E)';
    modeBtn.classList.add('on');
  } else {
    player.group.visible = false;
    player.ragdoll = false;
    camRig.mode = 'chase';
    camRig.yaw = car.yaw + Math.PI - 0.14;
    modeBtn.textContent = '🚗 Driving (E)';
    modeBtn.classList.remove('on');
  }
}

const TIMES = [
  { label: 'Night Neon', hour: 21.8 },
  { label: 'Sunset', hour: 17.4 },
  { label: 'Day', hour: 13.5 },
];
let timeIdx = 0;
const timeBtn = mkBtn('Night Neon', () => {
  timeIdx = (timeIdx + 1) % TIMES.length;
  sky.hour = TIMES[timeIdx].hour;
  timeBtn.textContent = TIMES[timeIdx].label;
});

const WEATHERS: WeatherMode[] = ['rain', 'storm', 'clear'];
let wIdx = 0;
const weatherBtn = mkBtn('Rain', () => {
  wIdx = (wIdx + 1) % WEATHERS.length;
  weather.setMode(WEATHERS[wIdx]);
  weatherBtn.textContent = WEATHERS[wIdx][0].toUpperCase() + WEATHERS[wIdx].slice(1);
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
    tierBtns.forEach((b, i) => b.classList.toggle('on', tiers[i] === t));
  }),
);
tierBtns[tiers.indexOf(pipeline.tier)]?.classList.add('on');

let lastSnap = input.poll();
let routePoints: { x: number; z: number }[] = [];
let routeTimer = 0;
let hudTimer = 0;
if (autoDemo) setAutoDemo(true);

const loop = new EngineLoop({
  onFixedUpdate(dt) {
    simTime += dt;
    hitCooldown = Math.max(0, hitCooldown - dt);

    // Non-interactive Autonomous GPS Showcase: follows A* route + lidar wall avoidance!
    if (autoDemo) {
      autoClock += dt;
      if (onFoot) toggleOnFoot();
      const target = routePoints.length > 1 ? routePoints[1] : objectivePos;
      const dx = target.x - car.position.x;
      const dz = target.z - car.position.z;
      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - car.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;

      // Forward obstacle whisker via CollisionWorld.raycast
      const fwdRay = collision.raycast(car.position.x, car.position.z, Math.sin(car.yaw), Math.cos(car.yaw), 11);
      const leftRay = collision.raycast(car.position.x, car.position.z, Math.sin(car.yaw + 0.55), Math.cos(car.yaw + 0.55), 11);
      const rightRay = collision.raycast(car.position.x, car.position.z, Math.sin(car.yaw - 0.55), Math.cos(car.yaw - 0.55), 11);
      let steerBias = 0;
      if (fwdRay && fwdRay.dist < 8.5) {
        steerBias = (leftRay?.dist ?? 11) > (rightRay?.dist ?? 11) ? -0.9 : 0.9;
      }
      lastSnap.moveX = THREE.MathUtils.clamp(-diff * 1.9 + steerBias, -1, 1);
      lastSnap.moveY = Math.abs(diff) > 1.0 ? 0.5 : 0.88;
      lastSnap.boost = Math.abs(diff) < 0.16 && !fwdRay && nitro > 0.35;
      lastSnap.handbrake = false;
      camRig.yaw += Math.sin(autoClock * 0.35) * dt * 0.22;
    }

    if (lastSnap.interactPressed) {
      lastSnap.interactPressed = false;
      toggleOnFoot();
    }
    if (lastSnap.ragdollPressed) {
      lastSnap.ragdollPressed = false;
      if (!onFoot) toggleOnFoot();
      if (player.ragdoll) player.standUp();
      else {
        player.triggerRagdoll(new THREE.Vector3(-Math.sin(camRig.yaw), 0.4, -Math.cos(camRig.yaw)), 10);
        camRig.addShake(0.45);
        audio.playImpact(0.8);
      }
    }

    const usingNitro = !onFoot && lastSnap.boost && lastSnap.moveY > 0.1 && nitro > 0.04;
    nitro = THREE.MathUtils.clamp(nitro + (usingNitro ? -0.34 : 0.14) * dt, 0, 1);

    const hitWall = car.update(
      dt,
      !onFoot ? { throttle: lastSnap.moveY, steer: lastSnap.moveX, handbrake: lastSnap.handbrake, boost: usingNitro } : null,
      sky.sunDir,
      sky.sunColor,
      sky.night,
      [],
      collision,
    );
    player.update(
      dt,
      simTime,
      onFoot ? { moveX: lastSnap.moveX, moveY: lastSnap.moveY, cameraYaw: camRig.yaw, sprint: lastSnap.boost, jump: lastSnap.jump } : null,
      collision,
    );

    const activePos = onFoot ? player.position : car.position;
    const activeSpd = onFoot ? player.speed : car.speed;

    // Traffic & sidewalk crowd AI
    traffic.update(dt, simTime, activePos, sky.night);
    crowd.update(dt, simTime, activePos, activeSpd);

    // Check player car vs AI traffic bumps -> sparks + heat!
    if (!onFoot) {
      for (const a of traffic.agents) {
        const dx = car.position.x - a.x;
        const dz = car.position.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 3.1 * 3.1 && d2 > 1e-4) {
          const d = Math.sqrt(d2);
          car.position.x += (dx / d) * (3.1 - d) * 0.6;
          car.position.z += (dz / d) * (3.1 - d) * 0.6;
          car.speed *= 0.55;
          a.speed = 0;
          if (hitCooldown <= 0) {
            hitCooldown = 0.45;
            camRig.addShake(0.5);
            audio.playImpact(0.85);
            particles.burst({ x: (car.position.x + a.x) * 0.5, y: 0.7, z: (car.position.z + a.z) * 0.5, count: 18, colorStart: 0xffd26a, colorEnd: 0xff4518, additive: true });
            addHeat(0.65);
            bus.emit('collision', { kind: 'traffic', speed: Math.abs(car.speed) });
          }
        }
      }
    }

    if (hitWall && hitCooldown <= 0 && Math.abs(car.speed) > 4) {
      hitCooldown = 0.3;
      camRig.addShake(0.38);
      audio.playImpact(0.65);
      particles.burst({ x: car.position.x, y: 0.6, z: car.position.z, count: 14, colorStart: 0xffd26a, colorEnd: 0xff6210, additive: true });
    }

    // Tire smoke & cyan-magenta nitro exhaust flames
    const cSpd = Math.abs(car.speed);
    if (!onFoot && (lastSnap.handbrake && cSpd > 3.5)) {
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      const rx = car.position.x - sy * 1.45, rz = car.position.z - cy * 1.45;
      particles.emitTireSmoke(rx + cy * 0.72, 0.05, rz - sy * 0.72, sy * car.speed, cy * car.speed, true);
      particles.emitTireSmoke(rx - cy * 0.72, 0.05, rz + sy * 0.72, sy * car.speed, cy * car.speed, true);
    }
    if (usingNitro) {
      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      particles.emitNitroFlame(car.position.x - sy * 2.15 + cy * 0.42, 0.38, car.position.z - cy * 2.15 - sy * 0.42, -sy, -cy);
      particles.emitNitroFlame(car.position.x - sy * 2.15 - cy * 0.42, 0.38, car.position.z - cy * 2.15 + sy * 0.42, -sy, -cy);
    }

    // Autonomous Police Pursuit Cruiser using Fresnel Engine `steerPursuit`!
    const targetSpd = heat >= 1 ? 15.5 + Math.min(8, heat * 1.4) : 7.5;
    const goalX = heat >= 1 ? activePos.x : -activePos.x * 0.5;
    const goalZ = heat >= 1 ? activePos.z : -activePos.z * 0.5;
    const pv = steerPursuit(
      policePos.x,
      policePos.z,
      goalX,
      goalZ,
      Math.sin(car.yaw) * car.speed,
      Math.cos(car.yaw) * car.speed,
      targetSpd,
    );
    const desiredPolYaw = Math.atan2(pv.x, pv.z);
    let pdiff = desiredPolYaw - policeYaw;
    while (pdiff > Math.PI) pdiff -= Math.PI * 2;
    while (pdiff < -Math.PI) pdiff += Math.PI * 2;
    policeYaw += pdiff * Math.min(1, dt * 4.5);
    policeSpeed += (Math.hypot(pv.x, pv.z) - policeSpeed) * Math.min(1, dt * 3.5);
    policePos.x += Math.sin(policeYaw) * policeSpeed * dt;
    policePos.z += Math.cos(policeYaw) * policeSpeed * dt;
    const polRes = collision.resolveCircle(policePos.x, policePos.z, 1.4);
    if (polRes.hit) {
      policePos.x = polRes.x;
      policePos.z = polRes.z;
    }
    policeGroup.position.copy(policePos);
    policeGroup.rotation.y = policeYaw;
    const flash = Math.sin(simTime * 18) > 0;
    (polBarL.material as THREE.MeshStandardMaterial).emissiveIntensity = heat >= 1 ? (flash ? 9 : 1) : 1.5;
    (polBarR.material as THREE.MeshStandardMaterial).emissiveIntensity = heat >= 1 ? (flash ? 1 : 9) : 1.5;

    // Gentle heat cooldown when staying clean
    if (heat > 0) {
      heatDecayTimer -= dt;
      if (heatDecayTimer <= 0) {
        heat = Math.max(0, heat - dt * 0.25);
        syncScoreHud();
      }
    }

    // Check Delivery Drop-Off Beacon completion!
    if (Math.hypot(activePos.x - objectivePos.x, activePos.z - objectivePos.z) < 5.4) {
      deliveries++;
      const earned = 150 + Math.floor(heat) * 50;
      cred += earned;
      nitro = 1.0;
      audio.playChime(deliveries);
      particles.burst({ x: objectivePos.x, y: 1.5, z: objectivePos.z, count: 36, speedMax: 11, colorStart: 0x38e8ff, colorEnd: 0xff4fd8, additive: true });
      bus.emit('delivery', { earned, totalCred: cred, streak: deliveries });
      pickNextObjective();
      routeTimer = 0;
    }
  },
  onRender(dt, _alpha, emaMs) {
    const polled = input.poll();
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

    const active = onFoot
      ? { position: player.position, yaw: player.yaw, speed: player.speed }
      : { position: car.position, yaw: car.yaw, speed: car.speed };

    camRig.update(dt, active, lastSnap.lookX, lastSnap.lookY, lastSnap.zoomDelta);
    lastSnap.lookX = 0;
    lastSnap.lookY = 0;
    lastSnap.zoomDelta = 0;

    // Animate beacon pulse, weather, city puddles/signals & particles
    beaconRing.scale.setScalar(1 + Math.sin(simTime * 5) * 0.12);
    sky.update(camera.position);
    weather.update(dt, camera.position, 2.2, 0.8);
    city.update(simTime, Math.max(0.25, weather.wetness), sky.night);
    particles.update(dt, 1.2, 0.5);
    audio.update(0.6 + weather.rainIntensity, car.speed, !onFoot);
    pipeline.render(dt);

    // Refresh A* GPS route every 0.35s & draw MinimapRadar
    routeTimer -= dt;
    if (routeTimer <= 0) {
      routeTimer = 0.35;
      routePoints = graph.findRoutePoints(active.position.x, active.position.z, objectivePos.x, objectivePos.z);
    }
    const blips: RadarBlip[] = traffic.agents.map((a) => ({
      x: a.x,
      z: a.z,
      color: a.isPolice ? (Math.sin(simTime * 16) > 0 ? '#3b82f6' : '#ef4444') : '#94a3b8',
      radius: a.isPolice ? 3.2 : 2.1,
    }));
    blips.push({
      x: policePos.x,
      z: policePos.z,
      color: Math.sin(simTime * 18) > 0 ? '#60a5fa' : '#f87171',
      radius: 3.8,
    });
    radar.render({
      playerX: active.position.x,
      playerZ: active.position.z,
      playerYaw: active.yaw,
      route: routePoints,
      blips,
      objective: objectivePos,
      simTime,
    });

    hudTimer += dt;
    if (hudTimer > 0.14) {
      hudTimer = 0;
      const st = pipeline.stats;
      const fpsStr = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps`;
      miniFpsEl.textContent = `${fpsStr} · ${cred} cr`;
      statsEl.textContent = `${fpsStr} · ${emaMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${traffic.agents.length} cars · ${crowd.pedestrians.length} peds`;
      spdValEl.textContent = `${Math.round(Math.abs(active.speed) * 3.6)}`;
      nitroFillEl.style.width = `${Math.round(nitro * 100)}%`;
    }
  },
});
loop.start();

Object.assign(window, {
  curbsideDemo: {
    scene, camera, pipeline, sky, city, graph, collision, traffic, crowd, particles, weather, car, player, radar, touchPad,
    setMenuOpen,
    setAutoDemo,
    setTime: (h: number) => {
      sky.hour = h;
      timeBtn.textContent = h >= 20 || h < 6 ? 'Night Neon' : h >= 16 ? 'Sunset' : 'Day';
    },
    setWeather: (m: WeatherMode) => {
      weather.setMode(m, true);
      weatherBtn.textContent = m[0].toUpperCase() + m.slice(1);
    },
    setHeat: (h: number) => { heat = h; syncScoreHud(); },
    toggleOnFoot,
  },
});
