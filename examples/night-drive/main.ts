/**
 * Night Drive — Job 125 runnable skeleton (`feat/night-drive`).
 *   - Real 10-mile I-44 corridor (`route.bin.gz`: Exit 247 Union -> Exit 239 St. Clair, both `wb` & `eb`).
 *   - Worker-backed fixed-slot streaming (`WorldStream` / `RibbonStream`, `<= 2 ms` commit budget).
 *   - Double-precision floating origin so coordinates at 72–88 km have sub-millimeter precision.
 *   - Shared `light/units.ts` + `light/beams.ts` pre-exposed `cd/m2` night lighting.
 *   - WebGPU default + WebGL 2 (`?backend=webgl`), `?tier=phone|low|medium|high|ultra`, `?view=eye|chase`,
 *     `?start=247|242|240|239`, `?speed=31.3` (default 70 mph; `44.7` = 100 mph), `?auto=1|0`.
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, Fn, max, positionLocal, pow, normalize, uniform, vec3 } from 'three/tsl';
import { CONTRACT_VERSION, type NightDriveTelemetry, type QualityTier, type RoadPlace } from './contract';
import { loadI44Route } from './route/routeData';
import manifest from './route/data/route.json';
import binUrl from './route/data/route.bin.gz?url';
import rawExits from './route/data/exits.json';
import { makeRoadNightMaterial, MOON_TINT, nightState, TOWN_TINT } from './light/nightShader';
import { TrafficLights } from './light/trafficLights';
import { adaptation, DARK_SKY, exposureFor, uExposure } from './light/units';
import { WorldStream } from './world/worldStream';
import { RoadsideInstancer } from './world/roadsideInstancer';
import { HighwaySigns } from './signs/highwaySigns';
import { createHeroSedan } from './vehicles/heroSedan';

const params = new URLSearchParams(location.search);
const wantWebGL = params.get('backend') === 'webgl' || params.get('backend') === 'webgl2';
const tierParam = (params.get('tier') ?? (innerWidth <= 520 ? 'phone' : 'high')) as QualityTier;
const phone = tierParam === 'phone' || tierParam === 'low';
let viewMode: 'eye' | 'chase' = params.get('view') === 'chase' ? 'chase' : 'eye';
let autoDrive = params.get('auto') !== '0';
let highBeam = params.get('beam') === 'high';
let rainOn = params.get('rain') === '1' || Number(params.get('rain') ?? 0) > 0.2;
const cruiseSpeed = Number(params.get('speed') ?? 31.29); // 70 mph default

const { route, service } = await loadI44Route({ binUrl, manifest, rawExits } as never);

const renderer = new THREE.WebGPURenderer({
  antialias: !phone,
  forceWebGL: wantWebGL,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.0; // Pre-exposed in linear cd/m2 shaders via uExposure!
document.body.appendChild(renderer.domElement);
await renderer.init();

const isWebGPU = !!(renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend;
document.getElementById('backend')!.textContent = `${isWebGPU ? 'WebGPU' : 'WebGL 2'} · ${tierParam}`;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02030a);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.15, phone ? 2200 : 4200);

// Night sky dome with subtle moonlight horizon & warm town sky-glow ahead.
const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
skyMat.colorNode = Fn(() => {
  const dir = normalize(positionLocal);
  const up = clamp(dir.y, 0.0, 1.0);
  const horizon = pow(float(1.0).sub(up), 4.5);
  const moonGlow = pow(max(dot(dir, nightState.moonDir), 0.0), 48.0).mul(0.06);
  const col = vec3(DARK_SKY * 1.6, DARK_SKY * 2.2, DARK_SKY * 4.5)
    .add(vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(horizon.mul(0.012).add(moonGlow)))
    .add(vec3(TOWN_TINT.x, TOWN_TINT.y, TOWN_TINT.z).mul(horizon.mul(nightState.townGlow.x.mul(1.8))));
  return col.mul(uExposure);
})();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(phone ? 1800 : 3500, 24, 14), skyMat);
scene.add(skyDome);

// Subtle stars (tiny crisp dots in upper dome)
const starCount = phone ? 300 : 800;
const starPos = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i++) {
  const a = (Math.sin(i * 12.9898) * 43758.5453) % 1;
  const b = (Math.sin(i * 78.233) * 24634.6345) % 1;
  const az = Math.abs(a) * Math.PI * 2;
  const el = 0.06 + Math.abs(b) * (Math.PI * 0.44);
  const r = phone ? 1600 : 3100;
  starPos[i * 3] = Math.cos(az) * Math.cos(el) * r;
  starPos[i * 3 + 1] = Math.sin(el) * r;
  starPos[i * 3 + 2] = Math.sin(az) * Math.cos(el) * r;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
const starMat = new THREE.PointsNodeMaterial({ size: 2.0, sizeAttenuation: false });
starMat.colorNode = vec3(0.45, 0.50, 0.65) as never;
scene.add(new THREE.Points(starGeo, starMat));

const roadMat = makeRoadNightMaterial();
const worldStream = new WorldStream(route, roadMat, phone);
scene.add(worldStream.group);

const roadside = new RoadsideInstancer(route, service, phone);
scene.add(roadside.group);

const highwaySigns = await HighwaySigns.create(service);
scene.add(highwaySigns.group);

const trafficLights = new TrafficLights(service, phone);
scene.add(trafficLights.group);

// Subtle falling rain streaks around the vehicle when rain is active (`R` key or `?rain=1`).
const rainCount = phone ? 120 : 280;
const rainSeeds = new Float32Array(rainCount * 3);
for (let i = 0; i < rainCount; i++) {
  rainSeeds[i * 3] = (Math.random() - 0.5) * 18;
  rainSeeds[i * 3 + 1] = Math.random() * 7.5;
  rainSeeds[i * 3 + 2] = 2 + Math.random() * 24;
}
const rainGeo = new THREE.BoxGeometry(0.006, 0.42, 0.006);
const rainMat = new THREE.MeshBasicNodeMaterial({ transparent: true, opacity: 0.16, depthWrite: false });
rainMat.colorNode = uniform(new THREE.Color(0.55, 0.62, 0.78)).mul(uExposure).mul(2.8) as never;
const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
rainMesh.frustumCulled = false;
rainMesh.visible = rainOn;
scene.add(rainMesh);
const rainTmp = new THREE.Object3D();

const isShowroom = params.get('showroom') === '1';
const car = createHeroSedan({ phone, showroom: isShowroom });
scene.add(car.root);
console.info(`[night-drive] HeroSedan triangles: ${car.triangleCount}`);

// Drive state along wb (exits 247 -> 239)
const startId = params.get('start') ?? '247';
const startPreset = service.starts.find((st) => st.id === startId) ?? service.starts[0];
const sOverride = params.has('s') ? Number(params.get('s')) : NaN;
let player: RoadPlace = Number.isFinite(sOverride)
  ? { way: 'wb', s: Math.max(service.range[0], Math.min(service.range[1], sOverride)), offset: 1.83, lane: 1 }
  : { ...startPreset.place };
let speed = autoDrive ? cruiseSpeed : 0;
let laneOffset = player.offset;
let steer = 0;
const keys = new Set<string>();

// Wire UI
const startSel = document.getElementById('startSel') as HTMLSelectElement;
startSel.value = startPreset.id;
startSel.onchange = () => {
  const p = service.starts.find((st) => st.id === startSel.value) ?? service.starts[0];
  player = { ...p.place };
  laneOffset = p.place.offset;
  worldStream.stream.reset();
};
const camBtn = document.getElementById('camBtn')!;
const beamBtn = document.getElementById('beamBtn')!;
const rainBtn = document.getElementById('rainBtn')!;
const autoBtn = document.getElementById('autoBtn')!;
const syncButtons = () => {
  camBtn.textContent = `View: ${viewMode === 'eye' ? 'Eye' : 'Chase'} (V)`;
  beamBtn.textContent = `Beam: ${highBeam ? 'High' : 'Low'} (H)`;
  rainBtn.textContent = `Rain: ${rainOn ? 'On' : 'Off'} (R)`;
  autoBtn.textContent = `Auto: ${autoDrive ? 'On' : 'Off'} (A)`;
  nightState.highBeam.value = highBeam ? 1 : 0;
  nightState.wetness.value = rainOn ? 0.92 : 0.0;
  rainMesh.visible = rainOn;
};
camBtn.onclick = () => { viewMode = viewMode === 'eye' ? 'chase' : 'eye'; syncButtons(); };
beamBtn.onclick = () => { highBeam = !highBeam; syncButtons(); };
rainBtn.onclick = () => { rainOn = !rainOn; syncButtons(); };
autoBtn.onclick = () => { autoDrive = !autoDrive; syncButtons(); };
syncButtons();

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyV') { viewMode = viewMode === 'eye' ? 'chase' : 'eye'; syncButtons(); }
  if (e.code === 'KeyH') { highBeam = !highBeam; syncButtons(); }
  if (e.code === 'KeyR') { rainOn = !rainOn; syncButtons(); }
  if (e.code === 'KeyA' && !keys.has('ShiftLeft')) { autoDrive = !autoDrive; syncButtons(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const statsEl = document.getElementById('stats')!;
const mphEl = document.getElementById('mph')!;
const exitEl = document.getElementById('exitline')!;

if (isShowroom) {
  // Crisp dark studio lighting for inspecting exterior clearcoat, alloys, stitched leather, cluster & infotainment!
  worldStream.group.visible = false;
  roadside.group.visible = false;
  highwaySigns.group.visible = false;
  trafficLights.group.visible = false;
  rainMesh.visible = false;
  skyDome.visible = false;
  scene.background = new THREE.Color(0x0c111a);
  const floorMat = new THREE.MeshStandardNodeMaterial({ color: 0x151b26, roughness: 0.35, metalness: 0.25 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 48), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 1.4));
  const key = new THREE.DirectionalLight(0xfff4e0, 2.8);
  key.position.set(5, 6, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x93c5fd, 1.6);
  rim.position.set(-5, 4, -5); scene.add(rim);
  const cabinFill = new THREE.PointLight(0xe0f2fe, 1.2, 4.5);
  cabinFill.position.set(0.2, 1.25, 0.1); scene.add(cabinFill);
  car.root.position.set(0, 0, 0);
  car.setTelemetry(70, 2150, 0.12, true, false, '246.8', false, false);
  const view = params.get('sview') ?? 'front34';
  const shots: Record<string, [[number, number, number], [number, number, number], number]> = {
    front34: [[3.4, 1.45, 4.1], [0, 0.72, 0.2], 42],
    rear34: [[-3.3, 1.42, -4.0], [0, 0.76, -0.3], 42],
    side: [[5.4, 1.05, 0], [0, 0.72, 0], 34],
    interior_driver: [[0.36, 1.15, -0.22], [0.22, 0.90, 0.56], 62],
    interior_dash: [[0.0, 1.10, -0.45], [0.16, 0.88, 0.46], 58],
    interior_wide: [[-0.55, 1.16, -0.82], [0.18, 0.84, 0.42], 66],
  };
  const [cp, tg, fov] = shots[view] ?? shots.front34;
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(...cp); camera.lookAt(...tg);
  document.getElementById('hud')!.style.display = 'none';
  document.getElementById('speedbox')!.style.display = 'none';
  document.getElementById('loading')!.remove();
  await renderer.compileAsync(scene, camera);
  let srFrames = 0;
  const drawSr = () => {
    renderer.render(scene, camera);
    srFrames++;
    (window as unknown as { __nightDriveFrames: number; __heroTris: number }).__nightDriveFrames = srFrames;
    (window as unknown as { __heroTris: number }).__heroTris = car.triangleCount;
    requestAnimationFrame(drawSr);
  };
  requestAnimationFrame(drawSr);
  // Skip road loop in showroom mode.
  await new Promise(() => {});
}

// Pre-seed initial pieces around spawn and force every mesh/pool visible during compileAsync so 0 pipelines compile while driving!
const initialFrame = service.sample(player);
for (let i = 0; i < 6; i++) {
  worldStream.update(player.s, 1, cruiseSpeed, initialFrame.position, 8.0);
  await new Promise((r) => setTimeout(r, 12));
}
roadside.update(initialFrame.position, player.s);
highwaySigns.update(initialFrame.position, player.s);
const savedVis: [THREE.Object3D, boolean, number | undefined][] = [];
scene.traverse((obj) => {
  const im = obj as THREE.InstancedMesh;
  savedVis.push([obj, obj.visible, im.isInstancedMesh ? im.count : undefined]);
  obj.visible = true;
  if (im.isInstancedMesh && im.count === 0) im.count = 1;
});
await renderer.compileAsync(scene, camera);
// Warm two throwaway render frames (wait for async pipelines!) to lock every pipeline before driving starts.
renderer.render(scene, camera);
await new Promise((r) => setTimeout(r, 80));
renderer.render(scene, camera);
for (const [obj, vis, cnt] of savedVis) {
  obj.visible = vis;
  if (cnt !== undefined) (obj as THREE.InstancedMesh).count = cnt;
}
document.getElementById('loading')!.remove();

// Track any pipeline compiled strictly after loading screen completes (target: 0!).
const pipeHooks = (globalThis as unknown as { __ndPipes?: { render: number; compute: number } }).__ndPipes;
const basePipes = pipeHooks ? pipeHooks.render + pipeHooks.compute : 0;
const startTime = performance.now();
let lastTime = startTime;
let frames = 0;
let lastHud = 0;
let lastClusterSpeed = -1;
let lastClusterBeam = highBeam;
const matCar = new THREE.Matrix4();
const vFwd = new THREE.Vector3();
const vRight = new THREE.Vector3();
const vUp = new THREE.Vector3();
const vEye = new THREE.Vector3();
const vLook = new THREE.Vector3();

function step(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
  lastTime = now;

  // Controls
  let braking = false;
  if (autoDrive) {
    speed += (cruiseSpeed - speed) * Math.min(1, dt * 1.5);
    steer *= 0.85;
  } else {
    if (keys.has('KeyW') || keys.has('ArrowUp')) speed = Math.min(48, speed + 8.5 * dt);
    if (keys.has('KeyS') || keys.has('ArrowDown')) { speed = Math.max(0, speed - 14.0 * dt); braking = true; }
    if (keys.has('ArrowLeft')) steer = Math.max(-1, steer - 3.5 * dt);
    else if (keys.has('ArrowRight')) steer = Math.min(1, steer + 3.5 * dt);
    else steer *= 0.88;
    laneOffset = Math.max(-3.8, Math.min(5.2, laneOffset + steer * 3.2 * dt));
  }
  let nextS = player.s + speed * dt;
  if (nextS > service.range[1]) nextS = service.range[0];
  player = { way: 'wb', s: nextS, offset: laneOffset, lane: laneOffset < 0 ? 0 : 1 };

  const f = service.sample(player);
  // Floating origin snapped to vehicle's exact double-precision position each frame (zero float32 jitter!).
  const origin = f.position;
  const streamMs = worldStream.update(player.s, 1, speed, origin, 2.0);
  roadside.update(origin, player.s);
  highwaySigns.update(origin, player.s);

  // Orient vehicle mesh at local (0, 0, 0) along road frame (car +Z = forward, +X = right, +Y = up).
  vFwd.set(f.forward[0], f.forward[1], f.forward[2]).normalize();
  vRight.set(f.right[0], f.right[1], f.right[2]).normalize();
  vUp.crossVectors(vRight, vFwd).normalize();
  // Right-handed basis: +X = left, +Y = up, +Z = forward (check: (-vRight) x vUp = vFwd).
  matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  car.root.position.set(0, 0.0, 0);
  car.root.quaternion.setFromRotationMatrix(matCar);
  car.setTelemetry(
    speed * 2.23694,
    900 + speed * 58,
    steer,
    highBeam,
    braking,
    (292.0 - player.s / 1609.344).toFixed(1),
    steer < -0.15,
    steer > 0.15,
  );
  for (const w of car.wheels) w.rotation.x += (speed / 0.335) * dt;

  const mph = speed * 2.23694;
  void lastClusterSpeed; void lastClusterBeam;

  // Update headlamps, traffic light river, shadow boxes, passing cabin lamps, eye adaptation & rain!
  nightState.lampPos.value.copy(vFwd).multiplyScalar(2.15).addScaledVector(vUp, 0.68);
  nightState.lampFwd.value.copy(vFwd);
  nightState.lampRight.value.copy(vRight);
  const nearExit = service.exitsInRange(player.s - 1200, player.s + 2200)[0];
  const townBoost = nearExit && (nearExit.hasGas || nearExit.hasLodging) ? 0.016 : 0.0025;
  nightState.townGlow.value.set(townBoost * TOWN_TINT.x, townBoost * TOWN_TINT.y, townBoost * TOWN_TINT.z);

  // Camera placement
  if (viewMode === 'eye') {
    vEye.copy(car.eyeLocal).applyQuaternion(car.root.quaternion).add(car.root.position);
    vLook.copy(vEye).addScaledVector(vFwd, 40).addScaledVector(vUp, -0.6);
  } else {
    vEye.set(0, 0, 0).addScaledVector(vFwd, -7.8).addScaledVector(vUp, 2.55);
    vLook.set(0, 0, 0).addScaledVector(vFwd, 22).addScaledVector(vUp, 0.9);
  }
  camera.position.copy(vEye);
  camera.lookAt(vLook);
  skyDome.position.copy(camera.position);

  trafficLights.update(dt, service, origin, player.s, car.root.quaternion, car.root.position, camera.position);
  const targetExp = exposureFor(adaptation(highBeam ? 0.9 : 0.45, nearExit ? 0.8 : 0.0, trafficLights.veil));
  uExposure.value += (targetExp - uExposure.value) * Math.min(1, dt * 2.4);

  if (rainOn) {
    const tSec = now * 0.001;
    for (let i = 0; i < rainCount; i++) {
      const rx = rainSeeds[i * 3];
      const ry = ((rainSeeds[i * 3 + 1] - tSec * 15) % 7.5 + 7.5) % 7.5;
      const rz = ((rainSeeds[i * 3 + 2] - tSec * Math.max(8, speed * 0.8)) % 24 + 24) % 24 + 1.8;
      rainTmp.position.set(0, 0, 0)
        .addScaledVector(vRight, rx)
        .addScaledVector(vUp, ry - 0.5)
        .addScaledVector(vFwd, rz);
      rainTmp.quaternion.copy(car.root.quaternion);
      rainTmp.rotation.x += 0.35;
      rainTmp.updateMatrix();
      rainMesh.setMatrixAt(i, rainTmp.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;
  }

  renderer.info.reset();
  renderer.render(scene, camera);
  frames++;

  const info = renderer.info;
  // Count true per-frame visible draw objects (r182 WebGPU info.render.calls accumulates across renders).
  let frameDraws = 0;
  scene.traverse((o) => {
    const m = o as THREE.Mesh & THREE.InstancedMesh;
    if (!m.visible) return;
    if (m.isInstancedMesh) { if (m.count > 0) frameDraws++; }
    else if ((m as THREE.Mesh).isMesh || (o as THREE.Points).isPoints) frameDraws++;
  });
  if (now - lastHud > 200) {
    lastHud = now;
    const mp = (292.0 - player.s / 1609.344).toFixed(1);
    mphEl.textContent = `${Math.round(mph)} mph`;
    exitEl.textContent = `I-44 W · MP ${mp}${nearExit ? ` · Exit ${nearExit.number}` : ''}`;
    statsEl.textContent = `res ${worldStream.stream.stats.resident} · fly ${worldStream.stream.stats.inFlight} · stream ${streamMs.toFixed(2)} ms (max ${worldStream.stream.stats.maxCommitMs.toFixed(2)}) · ${frameDraws} draws · ${info.render.triangles.toLocaleString()} tris`;
  }

  const tel: NightDriveTelemetry = {
    contractVersion: CONTRACT_VERSION,
    backend: isWebGPU ? 'webgpu' : 'webgl2',
    tier: tierParam,
    player,
    speedMps: speed,
    streamMainThreadMs: streamMs,
    streamResidentPieces: worldStream.stream.stats.resident,
    streamInFlight: worldStream.stream.stats.inFlight,
    activeVehicles: 1 + (phone ? 64 : 110),
    compiledPipelinesDelta: pipeHooks ? (pipeHooks.render + pipeHooks.compute) - basePipes : 0,
    draws: frameDraws,
    triangles: info.render.triangles,
  };
  (window as unknown as { __nightDriveTelemetry: NightDriveTelemetry; __nightDriveFrames: number }).__nightDriveTelemetry = tel;
  (window as unknown as { __nightDriveFrames: number }).__nightDriveFrames = frames;
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
