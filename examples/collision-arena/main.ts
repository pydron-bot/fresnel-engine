/**
 * Fresnel Engine v0.4.0 Feature Demo:
 * Spatial-Hash CollisionWorld + Live 18-Ray Lidar Sensor + Typed EventBus + SceneManager!
 */
import * as THREE from 'three';
import {
  CollisionWorld,
  EngineLoop,
  EventBus,
  GameCameraRig,
  InputManager,
  RenderPipeline,
  SceneManager,
  SkyAtmosphere,
  TouchControls,
  VehicleActor,
  type GameScene,
} from '../../src/index';

interface ArenaEvents {
  impact: { id: string; tag: string; speed: number };
  sceneChanged: { id: string; colliders: number };
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.15, 500);
const pipeline = new RenderPipeline(scene, camera, { tier: 'high', exposure: 1.05, bloomStrength: 0.35 });
const input = new InputManager();
input.attach(pipeline.renderer.domElement);

const sky = new SkyAtmosphere(scene, pipeline.renderer, { hour: 17.6, shadowMapSize: 2048 });
const bus = new EventBus<ArenaEvents>();
const collision = new CollisionWorld(10);

// Flat asphalt test pad
const floorMat = new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.82, metalness: 0.08 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), floorMat);
floor.rotation.x = -Math.PI * 0.5;
floor.receiveShadow = true;
scene.add(floor);

const grid = new THREE.GridHelper(120, 40, 0x3b82f6, 0x2a3444);
grid.position.y = 0.02;
scene.add(grid);

const arenaGroup = new THREE.Group();
scene.add(arenaGroup);

const boxMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.55, metalness: 0.25 });
const pillarMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45, metalness: 0.3 });
const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.15 });

function clearArena(): void {
  collision.clear();
  while (arenaGroup.children.length > 0) {
    const ch = arenaGroup.children[0] as THREE.Mesh;
    arenaGroup.remove(ch);
    ch.geometry?.dispose();
  }
}

function addWallBox(id: string, x: number, z: number, w: number, d: number, h: number, tag: string, mat: THREE.Material): void {
  collision.addBoxCenter(id, x, z, w, d, tag, h);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, h * 0.5, z);
  m.castShadow = true;
  m.receiveShadow = true;
  arenaGroup.add(m);
}

function addPillar(id: string, x: number, z: number, r: number, h: number, tag: string): void {
  collision.addCircle(id, x, z, r, tag, h);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 20), pillarMat);
  m.position.set(x, h * 0.5, z);
  m.castShadow = true;
  m.receiveShadow = true;
  arenaGroup.add(m);
}

function buildPerimeter(): void {
  addWallBox('wall-n', 0, 42, 86, 2, 3.2, 'boundary', wallMat);
  addWallBox('wall-s', 0, -42, 86, 2, 3.2, 'boundary', wallMat);
  addWallBox('wall-e', 42, 0, 2, 86, 3.2, 'boundary', wallMat);
  addWallBox('wall-w', -42, 0, 2, 86, 3.2, 'boundary', wallMat);
}

const car = new VehicleActor(scene, () => 0, new THREE.Vector3(0, 0, -24), -2);
const camRig = new GameCameraRig(camera, () => 0);
camRig.yaw = Math.PI - 0.22;
camRig.pitch = 0.38;
camRig.distance = 13.5;

// Live 18-ray 270-degree lidar fan visualized in 3D!
const RAY_COUNT = 18;
const RAY_MAX = 24;
const rayPositions = new Float32Array(RAY_COUNT * 2 * 3);
const rayColors = new Float32Array(RAY_COUNT * 2 * 3);
const rayGeo = new THREE.BufferGeometry();
rayGeo.setAttribute('position', new THREE.BufferAttribute(rayPositions, 3));
rayGeo.setAttribute('color', new THREE.BufferAttribute(rayColors, 3));
const rayLines = new THREE.LineSegments(
  rayGeo,
  new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.92 }),
);
scene.add(rayLines);

const hitDots = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.22, 10, 8),
  new THREE.MeshBasicMaterial({ color: 0xff5a5a }),
  RAY_COUNT,
);
hitDots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
scene.add(hitDots);
const dummy = new THREE.Object3D();

// Two SceneManager layouts
const cityBlocksScene: GameScene = {
  id: 'city-blocks',
  onEnter() {
    clearArena();
    buildPerimeter();
    const blocks: [number, number, number, number, number][] = [
      [-16, -6, 10, 10, 6], [16, -6, 10, 10, 8],
      [-16, 16, 12, 8, 9], [16, 16, 12, 8, 7],
      [0, 4, 8, 12, 5],
    ];
    blocks.forEach(([x, z, w, d, h], i) => addWallBox(`block-${i}`, x, z, w, d, h, 'building', boxMat));
    addPillar('pillar-0', -6, -15, 1.3, 4, 'pillar');
    addPillar('pillar-1', 6, -15, 1.3, 4, 'pillar');
    addPillar('pillar-2', 0, 26, 2.2, 5, 'pillar');
    car.position.set(0, 0, -26);
    car.yaw = 0;
    car.speed = 0;
    bus.emit('sceneChanged', { id: 'city-blocks', colliders: collision.size });
  },
};

const slalomScene: GameScene = {
  id: 'slalom-cones',
  onEnter() {
    clearArena();
    buildPerimeter();
    for (let i = 0; i < 7; i++) {
      const z = -22 + i * 7.5;
      const x = (i % 2 === 0 ? -1 : 1) * 5.5;
      addPillar(`cone-${i}`, x, z, 1.4, 3.6, 'slalom');
    }
    addWallBox('chicane-l', -18, 2, 14, 2.5, 3, 'barrier', boxMat);
    addWallBox('chicane-r', 18, 12, 14, 2.5, 3, 'barrier', boxMat);
    car.position.set(0, 0, -32);
    car.yaw = 0;
    car.speed = 0;
    bus.emit('sceneChanged', { id: 'slalom-cones', colliders: collision.size });
  },
};

const scenes = new SceneManager(undefined);
scenes.register(cityBlocksScene).register(slalomScene);

const hudEl = document.getElementById('hud')!;
const menuBtn = document.getElementById('menu-btn')!;
const autoBtn = document.getElementById('auto-btn')!;
const padBtn = document.getElementById('pad-btn')!;
const miniFpsEl = document.getElementById('mini-fps')!;
const statsEl = document.getElementById('stats')!;
const eventsEl = document.getElementById('events')!;
const ctrlEl = document.getElementById('controls')!;

let menuOpen = window.innerWidth >= 760;
function setMenuOpen(open: boolean): void {
  menuOpen = open;
  hudEl.classList.toggle('hidden', !open);
  menuBtn.textContent = open ? '✕ Hide' : '☰ Menu';
  menuBtn.classList.toggle('on', open);
}
menuBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
setMenuOpen(menuOpen);

const touchPad = new TouchControls([
  { id: 'boost', label: 'BOOST', hold: true, accent: true },
  { id: 'brake', label: 'DRIFT', hold: true },
]);
const syncPadBtn = () => {
  padBtn.classList.toggle('on', touchPad.visible);
  padBtn.textContent = touchPad.visible ? '🕹️ Pad On' : '🕹️ Pad';
};
padBtn.addEventListener('click', () => { touchPad.toggle(); syncPadBtn(); });
syncPadBtn();

let autoDemo = new URLSearchParams(window.location.search).get('demo') === 'auto';
let autoTimer = 0;
function setAutoDemo(on: boolean): void {
  autoDemo = on;
  autoBtn.classList.toggle('auto-on', on);
  autoBtn.textContent = on ? '■ Stop Auto' : '▶ Auto Lidar';
  if (on) {
    setMenuOpen(false);
    touchPad.setVisible(false);
    syncPadBtn();
  }
}
autoBtn.addEventListener('click', () => setAutoDemo(!autoDemo));
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'h') setMenuOpen(!menuOpen);
});

let impactCount = 0;
let lastHits = 0;

bus.on('impact', ({ id, tag, speed }) => {
  impactCount++;
  eventsEl.textContent = `Impact #${impactCount}: ${id} (${tag}) @ ${(speed * 3.6).toFixed(0)} km/h`;
});
bus.on('sceneChanged', ({ id, colliders }) => {
  eventsEl.textContent = `SceneManager → "${id}" (${colliders} spatial colliders active)`;
});

function mkBtn(label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onClick;
  ctrlEl.appendChild(b);
  return b;
}

const bBlocks = mkBtn('City Blocks', () => { scenes.switchTo('city-blocks'); syncBtns(); });
const bSlalom = mkBtn('Slalom Pillars', () => { scenes.switchTo('slalom-cones'); syncBtns(); });
function syncBtns(): void {
  bBlocks.classList.toggle('on', scenes.currentId === 'city-blocks');
  bSlalom.classList.toggle('on', scenes.currentId === 'slalom-cones');
}

scenes.switchTo('city-blocks');
syncBtns();

let lastSnap = input.poll();
let hitCooldown = 0;
let hudTimer = 0;
if (autoDemo) setAutoDemo(true);

const loop = new EngineLoop({
  onFixedUpdate(dt) {
    hitCooldown = Math.max(0, hitCooldown - dt);

    // Self-driving 18-ray lidar steering! Picks the clearest open corridor in real time.
    if (autoDemo) {
      autoTimer += dt;
      if (autoTimer > 14) {
        autoTimer = 0;
        scenes.switchTo(scenes.currentId === 'city-blocks' ? 'slalom-cones' : 'city-blocks');
        syncBtns();
      }
      let bestScore = -1;
      let bestFrac = 0;
      let frontDist = RAY_MAX;
      for (let i = 0; i < RAY_COUNT; i++) {
        const frac = i / (RAY_COUNT - 1) - 0.5;
        const ang = car.yaw + frac * Math.PI * 1.1;
        const h = collision.raycast(car.position.x, car.position.z, Math.sin(ang), Math.cos(ang), RAY_MAX);
        const dist = h ? h.dist : RAY_MAX;
        if (Math.abs(frac) < 0.08) frontDist = Math.min(frontDist, dist);
        const score = dist * (1 - Math.abs(frac) * 0.45);
        if (score > bestScore) { bestScore = score; bestFrac = frac; }
      }
      lastSnap.moveX = THREE.MathUtils.clamp(-bestFrac * 2.6, -1, 1);
      lastSnap.moveY = frontDist < 4.5 ? -0.45 : frontDist < 9 ? 0.55 : 0.88;
      lastSnap.boost = frontDist > 17 && Math.abs(bestFrac) < 0.12;
      lastSnap.handbrake = false;
    }

    const prevSpeed = Math.abs(car.speed);
    const hit = car.update(
      dt,
      { throttle: lastSnap.moveY, steer: lastSnap.moveX, handbrake: lastSnap.handbrake, boost: lastSnap.boost },
      sky.sunDir,
      sky.sunColor,
      sky.night,
      [],
      collision,
    );
    if (hit && hitCooldown <= 0 && prevSpeed > 1.0) {
      const probe = collision.resolveCircle(car.position.x, car.position.z, 1.55);
      bus.emit('impact', { id: probe.hitId ?? 'wall', tag: probe.hitTag ?? 'solid', speed: prevSpeed });
      camRig.addShake(0.35);
      hitCooldown = 0.25;
    }
    scenes.fixedUpdate(dt);
  },
  onRender(dt, alpha, emaMs) {
    const polled = input.poll();
    const userMoved = Math.abs(polled.moveX) > 0.08 || Math.abs(polled.moveY) > 0.08 || Math.abs(touchPad.state.moveX) > 0.08 || Math.abs(touchPad.state.moveY) > 0.08;
    if (autoDemo && userMoved) setAutoDemo(false);
    if (!autoDemo) {
      lastSnap.moveX = THREE.MathUtils.clamp(polled.moveX + touchPad.state.moveX, -1, 1);
      lastSnap.moveY = THREE.MathUtils.clamp(polled.moveY + touchPad.state.moveY, -1, 1);
      lastSnap.boost = polled.boost || !!touchPad.state.holds.boost;
      lastSnap.handbrake = polled.handbrake || !!touchPad.state.holds.brake;
    }
    lastSnap.lookX = polled.lookX;
    lastSnap.lookY = polled.lookY;
    lastSnap.zoomDelta = polled.zoomDelta;

    // Update live 18-ray lidar sensor fan
    let rayHits = 0;
    for (let i = 0; i < RAY_COUNT; i++) {
      const frac = i / (RAY_COUNT - 1) - 0.5; // -0.5 .. +0.5
      const ang = car.yaw + frac * Math.PI * 1.35;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      const hit = collision.raycast(car.position.x, car.position.z, dx, dz, RAY_MAX);
      const d = hit ? hit.dist : RAY_MAX;
      const base = i * 6;
      rayPositions[base] = car.position.x;
      rayPositions[base + 1] = 0.85;
      rayPositions[base + 2] = car.position.z;
      rayPositions[base + 3] = car.position.x + dx * d;
      rayPositions[base + 4] = 0.85;
      rayPositions[base + 5] = car.position.z + dz * d;

      const r = hit ? 1.0 : 0.22;
      const g = hit ? 0.38 : 0.92;
      const b = hit ? 0.32 : 0.82;
      rayColors[base] = r; rayColors[base + 1] = g; rayColors[base + 2] = b;
      rayColors[base + 3] = r; rayColors[base + 4] = g; rayColors[base + 5] = b;

      if (hit) {
        rayHits++;
        dummy.position.set(hit.x, 0.85, hit.z);
        dummy.scale.setScalar(1);
      } else {
        dummy.position.set(0, -50, 0);
        dummy.scale.setScalar(0.001);
      }
      dummy.updateMatrix();
      hitDots.setMatrixAt(i, dummy.matrix);
    }
    lastHits = rayHits;
    rayGeo.attributes.position.needsUpdate = true;
    rayGeo.attributes.color.needsUpdate = true;
    hitDots.instanceMatrix.needsUpdate = true;

    camRig.update(dt, { position: car.position, yaw: car.yaw, speed: car.speed }, polled.lookX, polled.lookY, polled.zoomDelta);
    sky.update(camera.position);
    scenes.renderUpdate(dt, alpha);
    pipeline.render(dt);

    hudTimer += dt;
    if (hudTimer > 0.16) {
      hudTimer = 0;
      const st = pipeline.stats;
      const fpsStr = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps`;
      miniFpsEl.textContent = `${fpsStr} · ${lastHits}/${RAY_COUNT} lidar`;
      statsEl.textContent = `${fpsStr} · ${st.draws} draws · ${collision.size} colliders · ${lastHits}/${RAY_COUNT} lidar hits`;
    }
  },
});
loop.start();

Object.assign(window, { arenaDemo: { scenes, collision, bus, car, camRig, sky, touchPad, setMenuOpen, setAutoDemo } });
