/**
 * Night Drive — Milestone 1 (`feat/night-drive`, Jobs 125–128):
 *   - Real 10-mile I-44 corridor (`route.bin.gz`: Exit 247 Union -> Exit 239 St. Clair, both `wb` & `eb`).
 *   - Worker-backed fixed-slot streaming (`WorldStream` / `RibbonStream`, `<= 2 ms` commit budget).
 *   - Double-precision floating origin, shared `cd/m2` night lighting, rain, shadow boxes & glare.
 *   - 4 drivable hero vehicles (`?veh=sedan|pickup|semi|motorcycle`) + 18 traffic classes on I-44.
 *   - Showroom (`?showroom=1&veh=...&sview=...`) and full 18-vehicle lineup (`?fleet=1`).
 */
import { SedanLamps } from './light/sedanLamps';
import * as THREE from 'three/webgpu';
import { hasWebGL2FloatRenderTarget, NO_FLOAT_RT_MESSAGE } from '../../src/webgpu/core/renderer';
import { showRendererLost } from '../../src/core/rendererRecovery';
import { loadDone, loadStep } from './loadingBar';
import { clamp, dot, float, Fn, max, positionLocal, pow, normalize, uniform, vec3 } from 'three/tsl';
import { CONTRACT_VERSION, type DrivableModelId, type NightDriveTelemetry, type QualityTier, type RoadPlace, type Vec3d } from './contract';
import { loadI44Route } from './route/routeData';
import manifest from './route/data/route.json';
import binUrl from './route/data/route.bin.gz?url';
import rawExits from './route/data/exits.json';
import { makeNightLitMaterial, makeRoadNightMaterial, MOON_TINT, nightState, TOWN_TINT } from './light/nightShader';
import { TrafficLights } from './light/trafficLights';
import { ExitLiveRig } from './light/exitLiveRig';
import { adaptation, DARK_SKY, exposureFor, uExposure } from './light/units';
import { WorldStream } from './world/worldStream';
import { RoadsideInstancer } from './world/roadsideInstancer';
import { INTEGRATED_EXITS, lotToWorld, PlaceHost } from './world/placeHost';
import { ForestEdgeDeerHost } from './world/deerHost';
import { EXIT_TOWN_ID, EXIT_TOWN_NUMBER, ExitTownHost, type TownMemoryStats } from './world/exitTownHost';
import { HighwaySigns } from './signs/highwaySigns';
import { createHeroSedan, type HeroSedan, type SedanPaintId } from './vehicles/heroSedan';
import { createHeroMotorcycle, createHeroPickup, createHeroSemi } from './vehicles/drivableFleet';
import { buildTrafficArchetype, VEHICLE_FLEET_SPECS } from './vehicles/trafficFleet';
import { makeNightHighwayEnvironmentAsync, makeStudioEnvironmentAsync } from './vehicles/headstart/envAndTex';
import { roadAds, signPainter } from './ads/index';
import { NightDriving } from './driving/index';
import { NightSound } from './sound/index';
import { NightTraffic } from './traffic/index';
import { adaptExposure, updateRackFocus } from '../../src/experimental/filmCamera/rigs';

const params = new URLSearchParams(location.search);
const wantWebGL = params.get('backend') === 'webgl' || params.get('backend') === 'webgl2';
const tierParam = (params.get('tier') ?? (Math.min(innerWidth, innerHeight) <= 520 ? 'phone' : 'high')) as QualityTier;
const phone = tierParam === 'phone' || tierParam === 'low';
const FINGERS = matchMedia('(pointer: coarse)').matches;
if (FINGERS) document.body.classList.add('touch');
const wowOld = params.get('wow') === 'old';
const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
let filmFocusDist = 24;
let filmGain = 1.0;
let filmRoll = 0;
let filmBaseFov = 62;
let viewMode: 'eye' | 'chase' = params.get('view') === 'chase' ? 'chase' : 'eye';
let autoDrive = params.get('auto') !== '0';
let highBeam = params.get('beam') === 'high';
let fullMoon = params.get('moon') !== '0';
let rainOn = params.get('rain') === '1' || Number(params.get('rain') ?? 0) > 0.2;
const cruiseSpeed = Number(params.get('speed') ?? 31.29); // 70 mph default
const vehParam = params.get('veh') as DrivableModelId | null;
const paintParam = params.get('paint') as SedanPaintId | null;
const paintId: SedanPaintId = paintParam === 'silver' || paintParam === 'pearl' ? paintParam : 'midnight';
let currentVeh: DrivableModelId =
  vehParam === 'pickup' || vehParam === 'semi' || vehParam === 'motorcycle' ? vehParam : 'sedan';

const sedanLamps = new SedanLamps();
function buildDrivable(id: DrivableModelId, isPhone: boolean, showroom: boolean): HeroSedan {
  if (id === 'pickup') return createHeroPickup({ showroom });
  if (id === 'semi') return createHeroSemi({ showroom });
  if (id === 'motorcycle') return createHeroMotorcycle({ showroom });
  return createHeroSedan({
    phone: isPhone, showroom, paint: paintId,
    paintLights: showroom ? undefined : [...scene.children.filter((o): o is THREE.Light => o instanceof THREE.Light), ...sedanLamps.pair],
  });
}

const renderer = new THREE.WebGPURenderer({
  antialias: !phone,
  forceWebGL: wantWebGL,
  powerPreference: 'high-performance',
});
const scaleParam = params.has('scale') ? Math.max(0.5, Math.min(2, Number(params.get('scale')))) : NaN;
renderer.setPixelRatio(Number.isFinite(scaleParam) ? scaleParam : Math.min(devicePixelRatio || 1, phone ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.0; // Pre-exposed in linear cd/m2 shaders via uExposure!
document.body.appendChild(renderer.domElement);
await loadStep('graphics');
await renderer.init();
if (!hasWebGL2FloatRenderTarget(renderer)) {
  showRendererLost(document, {
    title: 'Graphics not supported',
    text: NO_FLOAT_RT_MESSAGE,
    why: 'Missing EXT_color_buffer_float / EXT_color_buffer_half_float',
    actions: [],
  });
  throw new Error(NO_FLOAT_RT_MESSAGE);
}

// Guard against lost WebGPU device (including reason "destroyed") / WebGL 2 context loss.
let graphicsGone = false;
/** Ends the sound with the picture: nothing turns the engine down any more once the frames have stopped. */
let hush = (): void => {};
{
  let leaving = false;
  addEventListener('pagehide', () => (leaving = true));
  addEventListener('pageshow', () => (leaving = false));
  const stopForLoss = (why: string) => {
    if (leaving || graphicsGone) return;
    graphicsGone = true;
    hush();
    showRendererLost(document, {
      title: 'The graphics stopped',
      text: 'The browser took the graphics back from this page. Load it again to continue driving.',
      why,
      actions: [{ label: 'Load again', run: () => location.reload() }],
    });
  };
  const prevLost = renderer.onDeviceLost;
  renderer.onDeviceLost = (info) => {
    prevLost.call(renderer, info);
    stopForLoss(`${info.api} device lost: ${info.message || info.reason || 'no reason given'}`);
  };
  const gpuDev = (renderer.backend as unknown as { device?: { lost?: Promise<{ message?: string; reason?: string }> } })?.device;
  void gpuDev?.lost?.then((info) => stopForLoss(`WebGPU device lost (${info.reason ?? 'unknown'}): ${info.message ?? ''}`));
}

// Auto lower-res scale on High for P1000-class GPUs (28.9 ms at full 1080p accepted; RTX 5070 stays 100%).
let resNote = '';
if (!phone && !Number.isFinite(scaleParam)) {
  const info = (renderer.backend as { device?: { adapterInfo?: { description?: string; architecture?: string } } } | undefined)?.device?.adapterInfo;
  const gpuTag = `${info?.description ?? ''} ${info?.architecture ?? ''}`.toLowerCase();
  if (gpuTag.includes('p1000') || gpuTag.includes('pascal') || gpuTag.includes('swiftshader')) {
    renderer.setPixelRatio(0.8);
    resNote = ' · 80% scale (P1000)';
  }
}

const isWebGPU = !!(renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend;
document.getElementById('backend')!.textContent = `${isWebGPU ? 'WebGPU' : 'WebGL 2'} · ${tierParam}${resNote}`;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02030a);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.15, phone ? 2200 : 4200);

const isShowroom = params.get('showroom') === '1';
const isFleet = params.get('fleet') === '1';

// 18-Vehicle Unbadged Fleet Lineup Studio (`?fleet=1`)
if (isFleet) {
  scene.background = new THREE.Color(0x0d1320);
  const floorMat = new THREE.MeshStandardNodeMaterial({ color: 0x161d2b, roughness: 0.42, metalness: 0.22 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(140, 120), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.add(new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.8));
  const key = new THREE.DirectionalLight(0xfff5e0, 2.5); key.position.set(22, 34, 24); scene.add(key);
  const rim = new THREE.DirectionalLight(0x93c5fd, 1.4); rim.position.set(-22, 18, -24); scene.add(rim);
  const vMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.22 });
  const cols = 6;
  const colSpacing = 8.4;
  const rowSpacing = 22.0;
  const labels: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];
  for (let i = 0; i < VEHICLE_FLEET_SPECS.length; i++) {
    const spec = VEHICLE_FLEET_SPECS[i];
    const row = Math.floor(i / cols);
    const col = i % cols;
    const x = (col - (cols - 1) * 0.5) * colSpacing;
    const z = (1 - row) * rowSpacing;
    const mesh = new THREE.Mesh(buildTrafficArchetype(spec), vMat);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = Math.PI * 0.14;
    scene.add(mesh);
    const el = document.createElement('div');
    el.className = 'fleet-lbl';
    el.textContent = spec.label;
    document.body.appendChild(el);
    labels.push({ el, pos: new THREE.Vector3(x, spec.height + 0.65, z) });
  }
  camera.fov = 40;
  camera.position.set(0, 38, 72);
  camera.lookAt(0, 1.0, 2);
  camera.updateProjectionMatrix();
  document.getElementById('menu')!.hidden = true;
  document.getElementById('menuBtn')!.style.display = 'none';
  document.getElementById('speedbox')!.style.display = 'none';
  // Log exact Exit 242/240/247 sign positions for reproducible sign checks
  document.getElementById('loading')!.remove();
  await renderer.compileAsync(scene, camera);
  let fCount = 0;
  const tmpV = new THREE.Vector3();
  const drawFleet = () => {
    renderer.render(scene, camera);
    for (const l of labels) {
      tmpV.copy(l.pos).project(camera);
      l.el.style.left = `${(tmpV.x * 0.5 + 0.5) * innerWidth}px`;
      l.el.style.top = `${(-tmpV.y * 0.5 + 0.5) * innerHeight - 16}px`;
    }
    fCount++;
    (window as unknown as { __nightDriveFrames: number; __fleetCount: number }).__nightDriveFrames = fCount;
    (window as unknown as { __fleetCount: number }).__fleetCount = VEHICLE_FLEET_SPECS.length;
    requestAnimationFrame(drawFleet);
  };
  requestAnimationFrame(drawFleet);
  await new Promise(() => {});
}

// Single Hero Vehicle Studio (`?showroom=1&veh=sedan|pickup|semi|motorcycle&paint=midnight|silver|pearl&sview=...`)
if (isShowroom) {
  // Soft neutral gray automotive studio with PMREM softbox reflections so every curve, gap & glass edge reads clearly!
  scene.environment = await makeStudioEnvironmentAsync(renderer);
  scene.background = new THREE.Color(0x98a0aa);
  scene.fog = new THREE.Fog(0x98a0aa, currentVeh === 'semi' ? 36 : 18, currentVeh === 'semi' ? 76 : 42);
  const floorMat = new THREE.MeshStandardNodeMaterial({ color: 0x767d86, roughness: 0.72, metalness: 0.04 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(currentVeh === 'semi' ? 30 : 28, 64), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  scene.add(new THREE.HemisphereLight(0xf1f5f9, 0x525861, 1.35));
  const key = new THREE.DirectionalLight(0xfffaf0, 2.2); key.position.set(5, 7, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xdce8f8, 1.25); fill.position.set(-6, 4.5, 4); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xe2edff, 1.15); rim.position.set(-4, 5, -6); scene.add(rim);
  const view = params.get('sview') ?? 'front34';
  if (view.startsWith('interior') || view === 'hands') {
    const cabinFill = new THREE.PointLight(0xf1f5f9, 1.35, 3.8);
    cabinFill.position.set(currentVeh === 'semi' ? 0.35 : 0.25, currentVeh === 'semi' ? 2.45 : currentVeh === 'pickup' ? 1.55 : 1.25, currentVeh === 'semi' ? 1.35 : currentVeh === 'pickup' ? 0.45 : -0.1);
    scene.add(cabinFill);
  }
  const hero = buildDrivable(currentVeh, phone, true);
  scene.add(hero.root);
  hero.setTelemetry(70, 2150, 0.04, true, false, '246.8', false, false);
  type CamShot = [[number, number, number], [number, number, number], number];
  const presets: Record<DrivableModelId, Record<string, CamShot>> = {
    sedan: {
      front34: [[3.15, 1.32, 3.85], [0, 0.68, 0.15], 38],
      rear34: [[-3.15, 1.30, -3.85], [0, 0.70, -0.20], 38],
      side: [[5.65, 0.96, 0.0], [0, 0.68, 0.0], 32],
      headlamp: [[1.32, 0.76, 2.86], [0.58, 0.62, 2.08], 34],
      hands: [[0.36, 0.97, -0.14], [0.36, 0.78, 0.33], 52],
      interior_driver: [[0.36, 1.115, -0.30], [0.22, 0.87, 0.56], 62],
      interior_dash: [[0.0, 1.08, -0.46], [0.16, 0.88, 0.48], 58],
      interior_wide: [[-0.55, 1.14, -0.82], [0.18, 0.84, 0.42], 66],
    },
    pickup: {
      front34: [[4.6, 1.95, 5.5], [0, 1.0, 0.1], 40],
      rear34: [[-4.8, 2.15, -5.6], [0, 1.05, -0.4], 40],
      side: [[7.4, 1.35, 0], [0, 1.02, 0], 34],
      interior_driver: [[0.46, 1.63, 0.24], [0.22, 1.28, 1.15], 64],
      interior_dash: [[0.0, 1.56, -0.08], [0.20, 1.30, 0.95], 62],
    },
    semi: {
      front34: [[11.0, 4.4, 12.2], [0, 2.0, -5.0], 42],
      rear34: [[-10.5, 3.8, -26.0], [0, 2.2, -10.5], 42],
      side: [[26.5, 2.8, -7.0], [0, 2.0, -7.0], 40],
      interior_driver: [[0.58, 2.44, 0.96], [0.32, 2.06, 1.95], 72],
      interior_dash: [[0.0, 2.38, 0.65], [0.26, 2.06, 1.85], 64],
    },
    motorcycle: {
      front34: [[2.15, 1.28, 2.35], [0, 0.88, 0.0], 40],
      rear34: [[-2.15, 1.30, -2.35], [0, 0.88, 0.0], 40],
      side: [[3.25, 0.92, 0], [0, 0.82, 0], 34],
      interior_driver: [[0.0, 1.44, 0.28], [0.0, 1.05, 1.15], 68],
    },
  };
  const [cp, tg, fov] = presets[currentVeh][view] ?? presets[currentVeh].front34;
  camera.fov = fov; camera.updateProjectionMatrix();
  camera.position.set(...cp); camera.lookAt(...tg);
  document.getElementById('menu')!.hidden = true;
  document.getElementById('menuBtn')!.style.display = 'none';
  document.getElementById('speedbox')!.style.display = 'none';
  document.getElementById('loading')!.remove();
  await renderer.compileAsync(scene, camera);
  let srFrames = 0;
  const drawSr = () => {
    renderer.render(scene, camera);
    srFrames++;
    (window as unknown as { __nightDriveFrames: number; __heroTris: number }).__nightDriveFrames = srFrames;
    (window as unknown as { __heroTris: number }).__heroTris = hero.triangleCount;
    requestAnimationFrame(drawSr);
  };
  requestAnimationFrame(drawSr);
  await new Promise(() => {});
}

// ----- LIVE I-44 DRIVE -----
await loadStep('route');
const { route, service } = await loadI44Route({ binUrl, manifest, rawExits } as never);
await loadStep('world');
scene.environment = await makeNightHighwayEnvironmentAsync(renderer);
// Restrained moonlight hemisphere + gentle tail-lamp rear glow (1/3 of M1) + soft road bounce on the nose.
scene.add(new THREE.HemisphereLight(0x6e88b0, 0x1a1e26, 0.14));
const moonKey = new THREE.DirectionalLight(0xaec4e0, 0.16);
moonKey.position.set(12, 18, -10);
scene.add(moonKey);
const rearGlow = new THREE.PointLight(0xff2818, 0.22, 2.6, 2.0);
const frontBounce = new THREE.PointLight(0xf6f0e4, 0.72, 7.2, 1.8);
scene.add(rearGlow, frontBounce);

const skyMat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
skyMat.colorNode = Fn(() => {
  const dir = normalize(positionLocal);
  const up = clamp(dir.y, 0.0, 1.0);
  const horizon = pow(float(1.0).sub(up), 4.5);
  const moonGlow = pow(max(dot(dir, nightState.moonDir), 0.0), 48.0).mul(0.06).mul(float(1.0).sub(nightState.wetness.mul(0.85)));
  const col = vec3(DARK_SKY * 4.5, DARK_SKY * 7.2, DARK_SKY * 15.0)
    .add(vec3(0.018, 0.028, 0.056).mul(horizon))
    .add(vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(0.08).mul(horizon.add(0.25)).add(moonGlow)))
    .add(vec3(TOWN_TINT.x, TOWN_TINT.y, TOWN_TINT.z).mul(horizon.mul(nightState.townGlow.x.mul(3.2))));
  return col.mul(uExposure);
})();
const skyDome = new THREE.Mesh(new THREE.SphereGeometry(phone ? 1800 : 3500, 24, 14), skyMat);
scene.add(skyDome);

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
const starPoints = new THREE.Points(starGeo, starMat);
scene.add(starPoints);

const adPainter = signPainter(phone);
const adBoards = roadAds(service, adPainter);
scene.add(adBoards.group);

const placeHost = new PlaceHost(service, adPainter, tierParam);
scene.add(placeHost.group);

const exitTown = new ExitTownHost(service, phone);
scene.add(exitTown.group);

const allClearPads = [...placeHost.pads, exitTown.clearPad];
const roadMat = makeRoadNightMaterial();
const worldStream = new WorldStream(route, roadMat, phone, allClearPads);
scene.add(worldStream.group);

const realExitNums = new Set([...INTEGRATED_EXITS.map((id) => id.split('-')[0]), EXIT_TOWN_NUMBER]);
const clearZones = adBoards.boards
  .map((b) => ({ s: b.placement.place.s, offset: b.placement.place.offset, radius: 34 }));
const roadside = new RoadsideInstancer(route, service, phone, clearZones, allClearPads, realExitNums);
scene.add(roadside.group);

const forestDeer = new ForestEdgeDeerHost(service, clearZones, allClearPads);
scene.add(forestDeer.group);
(window as unknown as { __nightDriveDeerSites?: unknown }).__nightDriveDeerSites = forestDeer.sites;

await loadStep('signs');
const highwaySigns = await HighwaySigns.create(service);
scene.add(highwaySigns.group);

const trafficLights = new TrafficLights(service, phone);
scene.add(trafficLights.group);

// Job 160: High/Ultra localized Exit 84 & Exit 185 lighting (many-shadows + live-light), strictly off on Phone!
const exitLiveRig = phone ? null : new ExitLiveRig(service);
if (exitLiveRig) scene.add(exitLiveRig.group);
// `traffic/` (Job 25): who else is on the road. `trafficLights` draws them.
const traffic = new NightTraffic(service, {
  seed: Number(params.get('seed') ?? 44),
  most: phone ? 90 : 150,
  exits: INTEGRATED_EXITS,
});
traffic.drawWith(trafficLights);
scene.add(traffic.lamps.group);
(window as unknown as { __nightTraffic: NightTraffic }).__nightTraffic = traffic;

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

let car = buildDrivable(currentVeh, phone, false);
scene.add(car.root);

const startId = params.get('start') ?? '247';
const exitParam = params.get('exit');
const startInTown = params.get('town') === '1';
const townStopParam = (params.get('townstop') ?? 'ramp') as 'ramp' | 'main' | 'end' | 'back';
const startInLot = !startInTown && params.get('lot') === '1' && !!exitParam;
const startAtPump = params.get('pump') === '1';
const startPreset = service.starts.find((st) => st.id === startId) ?? service.starts[0];
const sOverride = params.has('s') ? Number(params.get('s')) : NaN;
let player: RoadPlace = Number.isFinite(sOverride)
  ? { way: 'wb', s: Math.max(service.range[0], Math.min(service.range[1], sOverride)), offset: 1.83, lane: 1 }
  : startInTown
    ? { way: 'wb', s: exitTown.station + 40, offset: 1.83, lane: 1 }
    : startInLot && exitParam && service.getExit(exitParam)
      ? { way: 'wb', s: service.getExit(exitParam)!.s + 360, offset: 1.83, lane: 1 }
      : { ...startPreset.place };
let speed = startInLot || startInTown ? 0 : autoDrive ? cruiseSpeed : 0;
let laneOffset = player.offset;
let steer = 0;
const keys = new Set<string>();
// `driving/` (Job 26): engine, gears, tires, keyboard, gamepad, wheel and touch.
const driving = new NightDriving(service, {
  model: currentVeh,
  place: player,
  speed,
  auto: autoDrive,
  autoSpeed: cruiseSpeed,
  touch: params.get('touch') === '1' || (phone && matchMedia('(pointer: coarse)').matches),
  wheelAxes: params.get('wheel')?.split(',').map(Number),
});
(window as unknown as { __nightDriving: NightDriving }).__nightDriving = driving;
driving.drives(car.root, car.wheels, currentVeh);
// `sound/` (Job 27): tires, wind, engine, the others going by, rain, and the radio. Starts with the first key or touch.
const sound = new NightSound(service, {
  phone,
  touch: params.get('touch') === '1' || (phone && matchMedia('(pointer: coarse)').matches),
  on: params.get('sound') === '0' ? false : undefined,
});
document.getElementById('menuSound')!.append(document.getElementById('soundbox')!);
hush = () => sound.dispose();
if (graphicsGone) hush();
driving.onEvent = (e) => sound.onEvent(e);
(window as unknown as { __nightSound: NightSound }).__nightSound = sound;
const travelLane = (way: 'wb' | 'eb'): number => (way === 'wb' ? 1.83 : -1.83);

// Job 134 + Job 183: seamless highway <-> off-ramp/lot & Exit 195 Town state + working fuel tank.
let driveMode: 'highway' | 'lot' | 'town' = 'highway';
let activeExitId: string | null = null;
let lotWorld: Vec3d = [0, 0, 0];
let lotYaw = 0;
let fuelLitres = startAtPump ? 40.0 : 52.0;
const fuelCapLitres = 65.0;
let fillingHeld = false;

const vehicleHalfLen = (id: DrivableModelId): number => (id === 'semi' ? 8.0 : id === 'pickup' ? 2.8 : id === 'motorcycle' ? 1.1 : 2.35);

const enterTown = (stop: 'ramp' | 'main' | 'end' | 'back' = 'ramp'): boolean => {
  exitTown.ensureLoaded(player.s);
  const pose = exitTown.getStopPose(stop);
  driveMode = 'town';
  activeExitId = EXIT_TOWN_ID;
  autoDrive = false;
  speed = stop === 'ramp' ? Math.min(11, Math.max(6, speed * 0.45)) : 0;
  steer = 0;
  lotWorld = pose.world;
  lotYaw = pose.yaw;
  driving.enterLot(lotWorld, lotYaw, speed);
  syncButtons();
  return true;
};

const enterLot = async (exitId: string, atPump = false): Promise<boolean> => {
  if (exitId === EXIT_TOWN_ID) return enterTown('ramp');
  const place = await placeHost.ensureLoaded(exitId);
  if (!place) return false;
  driveMode = 'lot';
  activeExitId = exitId;
  autoDrive = false;
  speed = atPump ? 0 : Math.min(11, Math.max(5.5, speed * 0.45));
  steer = 0;
  // Spawn either right beside a pump (`atPump`), on Glimmerjack's grand central drive framing the whole front & sign,
  // or entering the X = 0 gap looking straight down the aisle into the lot.
  let localStart: [number, number, number] = exitId === '84-wb' ? [0, 0, -28] : [0, 0, -5];
  if (atPump && place.lot.pumps.length > 0) {
    const pm = place.lot.pumps[0];
    localStart = [pm[0] + 2.3, 0, pm[1]];
  }
  lotWorld = lotToWorld(place.origin, place.lot.yaw, localStart);
  // Local -Z points straight down the pump aisles into the lot -> align car cleanly along the lane.
  lotYaw = Math.atan2(-Math.sin(place.lot.yaw), -Math.cos(place.lot.yaw));
  driving.enterLot(lotWorld, lotYaw, speed);
  syncButtons();
  return true;
};

const returnToHighway = (): void => {
  if (driveMode === 'town') {
    player = { way: 'wb', s: Math.min(service.range[1] - 10, exitTown.station + 480), offset: 1.83, lane: 1 };
    laneOffset = 1.83;
  } else {
    const ex = activeExitId ? service.getExit(activeExitId) : null;
    if (ex) {
      player = { way: 'wb', s: Math.min(service.range[1] - 10, ex.s + 780), offset: 1.83, lane: 1 };
      laneOffset = 1.83;
    }
  }
  driveMode = 'highway';
  activeExitId = null;
  speed = Math.max(speed, 16);
  steer = 0;
  driving.put(player, speed);
  syncButtons();
};

const startSel = document.getElementById('startSel') as HTMLSelectElement;
startSel.value = startPreset.id;
startSel.onchange = () => {
  const p = service.starts.find((st) => st.id === startSel.value) ?? service.starts[0];
  driveMode = 'highway';
  activeExitId = null;
  player = { ...p.place };
  laneOffset = p.place.offset;
  driving.put(player, speed);
  worldStream.stream.reset();
  syncButtons();
};
const vehSel = document.getElementById('vehSel') as HTMLSelectElement;
vehSel.value = currentVeh;
vehSel.onchange = () => {
  const next = vehSel.value as DrivableModelId;
  if (next === currentVeh) return;
  scene.remove(car.root);
  car.dispose();
  currentVeh = next;
  car = buildDrivable(currentVeh, phone, false);
  scene.add(car.root);
  driving.drives(car.root, car.wheels, currentVeh);
};

const camBtn = document.getElementById('camBtn')!;
const beamBtn = document.getElementById('beamBtn')!;
const moonBtn = document.getElementById('moonBtn')!;
const rainBtn = document.getElementById('rainBtn')!;
const autoBtn = document.getElementById('autoBtn')!;
const dirBtn = document.getElementById('dirBtn')!;
const fillBtn = document.getElementById('fillBtn')!;
const promptEl = document.getElementById('prompt')!;
const fuelEl = document.getElementById('fuelline')!;
let travelWay: 'wb' | 'eb' = params.get('dir') === 'eb' ? 'eb' : 'wb';
/** The key's name after a button's own, for those who have keys. */
const key = (k: string) => (FINGERS ? '' : ` (${k})`);
const syncButtons = () => {
  camBtn.textContent = `View: ${viewMode === 'eye' ? 'Eye' : 'Chase'}${key('V')}`;
  beamBtn.textContent = `Beam: ${highBeam ? 'High' : 'Low'}${key('H')}`;
  moonBtn.textContent = `Moon: ${fullMoon ? 'Full' : 'Dim'}${key('N')}`;
  rainBtn.textContent = `Rain: ${rainOn ? 'On' : 'Off'}${key('R')}`;
  autoBtn.textContent = `Auto: ${autoDrive ? 'On' : 'Off'}${key('T')}`;
  dirBtn.textContent = `Dir: ${travelWay === 'wb' ? 'WB' : 'EB'}${key('X')}`;
  fillBtn.style.display = driveMode === 'lot' ? 'inline-block' : 'none';
  nightState.highBeam.value = highBeam ? 1 : 0;
  nightState.wetness.value = rainOn ? 0.92 : 0.0;
  nightState.moonLx.value = fullMoon ? (rainOn ? 0.72 : 1.95) : (rainOn ? 0.08 : 0.22);
  nightState.skyLx.value = fullMoon ? 0.22 : 0.045;
  rainMesh.visible = rainOn;
  starPoints.visible = !rainOn;
};
const toggleDir = () => {
  travelWay = travelWay === 'wb' ? 'eb' : 'wb';
  laneOffset = travelLane(travelWay);
  player = { way: travelWay, s: player.s, offset: laneOffset, lane: 1 };
  driving.put(player, speed);
  syncButtons();
};
camBtn.onclick = () => { viewMode = viewMode === 'eye' ? 'chase' : 'eye'; syncButtons(); };
beamBtn.onclick = () => { highBeam = !highBeam; syncButtons(); };
moonBtn.onclick = () => { fullMoon = !fullMoon; syncButtons(); };
rainBtn.onclick = () => { rainOn = !rainOn; syncButtons(); };
autoBtn.onclick = () => { autoDrive = !autoDrive; driving.setAuto(autoDrive); syncButtons(); };
dirBtn.onclick = toggleDir;
fillBtn.onpointerdown = () => { fillingHeld = true; };
fillBtn.onpointerup = fillBtn.onpointerleave = () => { fillingHeld = false; };
syncButtons();

/** The menu folds away behind its button: folded from the start where the screen is small or driven with fingers. */
const menu = document.getElementById('menu')!;
const menuBtn = document.getElementById('menuBtn')!;
const showMenu = (open: boolean) => {
  menu.hidden = !open;
  menuBtn.setAttribute('aria-expanded', String(open));
  menuBtn.textContent = open ? '✕ Close' : '☰ Menu';
};
menuBtn.onclick = () => showMenu(menu.hidden);
showMenu(!FINGERS && !phone);
// A new place or vehicle is to be seen, not the menu over it.
for (const pick of [startSel, vehSel]) pick.addEventListener('change', () => { if (FINGERS || phone) showMenu(false); });

/** Off the highway at the exit that is near, or back onto it: the key E, or a tap on the line that says so. */
const takeExit = () => {
  if (driveMode === 'lot' || driveMode === 'town') {
    returnToHighway();
  } else {
    const nearTown = exitTown.nearbyExit(player.s);
    if (nearTown) { enterTown('ramp'); return; }
    const near = placeHost.nearbyExit(player.s);
    if (near) void enterLot(near.exitId, false);
  }
};
promptEl.onclick = takeExit;
promptEl.style.pointerEvents = FINGERS ? 'auto' : 'none';

addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyV') { viewMode = viewMode === 'eye' ? 'chase' : 'eye'; syncButtons(); }
  if (e.code === 'KeyH') { highBeam = !highBeam; syncButtons(); }
  if (e.code === 'KeyN') { fullMoon = !fullMoon; syncButtons(); }
  if (e.code === 'KeyR') { rainOn = !rainOn; syncButtons(); }
  if (e.code === 'KeyX') { toggleDir(); }
  if (e.code === 'KeyT' && driveMode === 'highway') { autoDrive = !autoDrive; driving.setAuto(autoDrive); syncButtons(); }
  if (e.code === 'KeyE') takeExit();
  if (e.code === 'Escape' && !e.repeat) showMenu(menu.hidden);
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

// Pre-seed initial pieces + any nearby exit lot (`?exit=...&lot=1`, `?town=1`, or Exit 84 Glimmerjack's!).
await loadStep('places');
if (startInTown) {
  enterTown(townStopParam);
} else if (startInLot && exitParam) {
  await enterLot(exitParam, startAtPump);
}
const initialFrame = service.sample(player);
const initOrigin: Vec3d = (driveMode as 'highway' | 'lot' | 'town') !== 'highway' ? lotWorld : initialFrame.position;
for (const pd of placeHost.pads) {
  if (Math.abs(player.s - pd.exitS) <= (pd.exitId === '84-wb' ? 3400 : 2200)) {
    await placeHost.ensureLoaded(pd.exitId);
  }
}
for (let i = 0; i < 6; i++) {
  worldStream.update(player.s, 1, cruiseSpeed, initOrigin, 8.0);
  await new Promise((r) => setTimeout(r, 12));
}
roadside.update(initOrigin, player.s);
forestDeer.update(initOrigin, player.s);
highwaySigns.update(initOrigin, player.s);
adBoards.update(player.s, initOrigin, highBeam);
placeHost.update(player.s, initOrigin);
exitTown.update(player.s, initOrigin, camera);
await adBoards.ready();
await loadStep('shaders');
// Pre-warm and pin dynamically-streamed material variants (`ads/` faces & frames, `exits/` solids, glazing & scatter,
// plus `placeHost` ramp/barricade mats) behind the startup loader so `RenderPipelines` refCount never hits 0 and `pipeD === 0`!
const prewarmGroup = new THREE.Group();
const pwPlane = new THREE.PlaneGeometry(0.01, 0.01); // pos, normal, uv (matches `ads/index.ts` signFace!)
const pwNoUv = new THREE.PlaneGeometry(0.01, 0.01);
pwNoUv.deleteAttribute('uv'); // pos, normal, color [12,12,12] — exact layout of `ads/index.ts` mount()!
pwNoUv.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
const pwColGeo = new THREE.PlaneGeometry(0.01, 0.01); // pos, normal, uv, color (matches `exits/`!)
pwColGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
const pwColU32 = pwColGeo.clone();
pwColU32.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2, 2, 1, 3]), 1));
const pwTexLin = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
pwTexLin.needsUpdate = true;
const pwTexSrgb = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
pwTexSrgb.colorSpace = THREE.SRGBColorSpace;
pwTexSrgb.needsUpdate = true;
const pwSpecs: [THREE.BufferGeometry, THREE.Material][] = [
  [pwPlane, new THREE.MeshBasicMaterial({ map: pwTexSrgb, color: new THREE.Color(1, 1, 1) })],
  [pwNoUv, new THREE.MeshBasicMaterial({ vertexColors: true })],
  [pwColGeo, new THREE.MeshBasicMaterial({ vertexColors: true })],
  [pwColU32, new THREE.MeshBasicMaterial({ vertexColors: true })],
  [pwColGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true })],
  [pwColGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, map: pwTexLin })],
  [pwColU32, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, map: pwTexLin })],
  [pwColGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, transparent: true, opacity: 0.145, depthWrite: false })],
  [pwColU32, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true, transparent: true, opacity: 0.145, depthWrite: false })],
  [pwColGeo, new THREE.MeshBasicMaterial({ map: pwTexLin, vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })],
  [pwColU32, new THREE.MeshBasicMaterial({ map: pwTexLin, vertexColors: true, side: THREE.DoubleSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })],
  [pwPlane, makeNightLitMaterial('pw-ramp', [0.055, 0.055, 0.06], 0.04, 0.0)],
  [pwPlane, makeNightLitMaterial('pw-bar-y', [0.92, 0.68, 0.08], 0.14, 1.8)],
  [pwPlane, makeNightLitMaterial('pw-bar-b', [0.06, 0.06, 0.07], 0.06, 0.0)],
  [pwNoUv, forestDeer.bodyMat],
  [pwNoUv, forestDeer.eyeMat],
];
for (const [g, pm] of pwSpecs) {
  const m = new THREE.Mesh(g, pm);
  m.position.set(0, -5000, 0);
  m.frustumCulled = false;
  prewarmGroup.add(m);
}
scene.add(prewarmGroup);
const townPrewarm = exitTown.buildPrewarmGroup();
prewarmGroup.add(townPrewarm);

const savedVis: [THREE.Object3D, boolean, number | undefined, boolean][] = [];
scene.traverse((obj) => {
  const im = obj as THREE.InstancedMesh;
  savedVis.push([obj, obj.visible, im.isInstancedMesh ? im.count : undefined, obj.frustumCulled]);
  obj.visible = true;
  obj.frustumCulled = false;
  if (im.isInstancedMesh && im.count === 0) im.count = 1;
});
await renderer.compileAsync(scene, camera);
const matCar = new THREE.Matrix4();
const vFwd = new THREE.Vector3();
const vRight = new THREE.Vector3();
const vUp = new THREE.Vector3();
const vEye = new THREE.Vector3();
const vLook = new THREE.Vector3();

await loadStep('view');
// Aim camera at both the starting view AND eye view (plus live mirrors) behind #loading -> 0 compiles on first V switch!
{
  const f0 = service.sample(player);
  vFwd.set(f0.forward[0], f0.forward[1], f0.forward[2]).normalize();
  vRight.set(f0.right[0], f0.right[1], f0.right[2]).normalize();
  vUp.crossVectors(vRight, vFwd).normalize();
  matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  car.root.position.set(0, 0, 0);
  car.root.quaternion.setFromRotationMatrix(matCar);
  // Warm Eye-view cabin & mirrors first regardless of initial ?view=.
  vEye.copy(car.eyeLocal).applyQuaternion(car.root.quaternion);
  vLook.copy(vEye).addScaledVector(vFwd, 40).addScaledVector(vUp, -0.6);
  camera.position.copy(vEye);
  camera.lookAt(vLook);
  skyDome.position.copy(camera.position);
  trafficLights.update(0.016, service, initOrigin, player.s, car.root.quaternion, car.root.position, camera.position);
  if (car.updateMirrors) {
    car.updateMirrors(renderer, scene, car.root.quaternion, car.root.position, vFwd, vUp, vRight, 999);
  }
  renderer.render(scene, camera);
  if (viewMode === 'chase') {
    const back = currentVeh === 'semi' ? -20.5 : currentVeh === 'motorcycle' ? -5.0 : currentVeh === 'pickup' ? -9.2 : -7.8;
    const up = currentVeh === 'semi' ? 5.2 : currentVeh === 'motorcycle' ? 2.1 : currentVeh === 'pickup' ? 3.1 : 2.55;
    vEye.set(0, 0, 0).addScaledVector(vFwd, back).addScaledVector(vUp, up);
    vLook.set(0, 0, 0).addScaledVector(vFwd, 22).addScaledVector(vUp, currentVeh === 'semi' ? 1.8 : 0.9);
    camera.position.copy(vEye);
    camera.lookAt(vLook);
  }
  const camOvr = (window as unknown as { __nightDriveCamOverride?: { eye: [number, number, number]; look: [number, number, number] } | null }).__nightDriveCamOverride;
  if (camOvr) {
    camera.position.set(camOvr.eye[0], camOvr.eye[1], camOvr.eye[2]);
    camera.lookAt(camOvr.look[0], camOvr.look[1], camOvr.look[2]);
  }
  skyDome.position.copy(camera.position);
}
renderer.render(scene, camera);
await new Promise((r) => setTimeout(r, 80));
renderer.render(scene, camera);
// Hide prewarm meshes from draw list AFTER warming (keeping objects alive pins `RenderPipelines` refCount >= 1 — 0 compiles during drive!).
prewarmGroup.visible = false;
for (const [obj, vis, cnt, fc] of savedVis) {
  if (obj === prewarmGroup || obj.parent === prewarmGroup) continue;
  obj.visible = vis;
  obj.frustumCulled = fc;
  if (cnt !== undefined) (obj as THREE.InstancedMesh).count = cnt;
}
// One final pre-release render with real visibility states so `basePipes` strictly measures driving compiles.
renderer.render(scene, camera);
loadDone();
const seedCommitMs = worldStream.stream.stats.maxCommitMs;
worldStream.stream.stats.maxCommitMs = 0;
(window as unknown as { __nightDriveSeedCommitMs?: number }).__nightDriveSeedCommitMs = seedCommitMs;

// Job 135: real 12-town I-44 light-dome catalog + 4 Ozark geology palettes interpolated smoothly by station `s`.
const TOWN_GLOWS: [number, number, number][] = [
  [0, 14_000, 0.015],      // St. Louis metro (restrained cool/warm sky bounce, never flat orange turf!)
  [27_000, 10_000, 0.012], // Kirkwood / I-270
  [52_000, 6_000, 0.008],  // Eureka / Pacific
  [73_000, 5_500, 0.007],  // Union
  [83_000, 5_500, 0.008],  // St. Clair
  [107_000, 5_000, 0.006], // Sullivan
  [135_000, 4_500, 0.006], // Cuba
  [156_000, 4_500, 0.005], // St. James
  [172_000, 7_500, 0.010], // Rolla
  [214_000, 7_000, 0.009], // Waynesville / Ft. Leonard Wood
  [261_000, 6_500, 0.008], // Lebanon
  [308_000, 5_000, 0.006], // Marshfield
  [334_000, 9_500, 0.012], // Springfield / Exit 84 Glimmerjack's
];
function updateCorridorAtmosphere(s: number): void {
  let g = 0.0012;
  for (const [ts, rad, amp] of TOWN_GLOWS) {
    const d = Math.abs(s - ts);
    if (d < rad) {
      const k = 1 - d / rad;
      g = Math.max(g, amp * k * k);
    }
  }
  nightState.townGlow.value.set(g * TOWN_TINT.x, g * TOWN_TINT.y, g * TOWN_TINT.z);
  // Distinct Missouri regional geology & clearly readable full-moon night turf/rock/hills (even without headlights!).
  if (s < 115_000) {
    const t = Math.max(0, Math.min(1, (s - 85_000) / 30_000));
    nightState.rockTint.value.set(0.32 + t * 0.065, 0.29 - t * 0.085, 0.25 - t * 0.105);
    nightState.vergeTint.value.set(0.082 - t * 0.008, 0.132 - t * 0.012, 0.076 - t * 0.006);
    nightState.wallTint.value.set(0.36, 0.35, 0.32);
  } else if (s < 235_000) {
    const t = Math.max(0, Math.min(1, (s - 180_000) / 45_000));
    nightState.rockTint.value.set(0.39 - t * 0.18, 0.195 - t * 0.005, 0.125 + t * 0.095);
    nightState.vergeTint.value.set(0.070 + t * 0.010, 0.118 + t * 0.016, 0.072 + t * 0.010);
    nightState.wallTint.value.set(0.33 - t * 0.03, 0.32 - t * 0.02, 0.32);
  } else {
    const t = Math.max(0, Math.min(1, (s - 255_000) / 35_000));
    nightState.rockTint.value.set(0.24 + t * 0.12, 0.24 + t * 0.11, 0.26 + t * 0.07);
    nightState.vergeTint.value.set(0.076 + t * 0.022, 0.126 + t * 0.032, 0.084 + t * 0.018);
    nightState.wallTint.value.set(0.30 + t * 0.08, 0.30 + t * 0.08, 0.32 + t * 0.06);
  }
}

// Expose exact exit & bridge stations for automated verification.
const wbExits = service
  .exitsInRange(service.range[0], service.range[1])
  .filter((e) => e.way === 'wb')
  .map((e) => ({ id: e.id, number: e.number, s: Math.round(e.s) }));
(window as unknown as { __nightDriveExits?: unknown }).__nightDriveExits = wbExits;
const bridges: number[] = [];
for (let s = service.range[0]; s <= service.range[1]; s += 16) {
  if (service.sample({ way: 'wb', s, offset: 0 }).bridge) bridges.push(Math.round(s));
}
(window as unknown as { __nightDriveBridges?: number[] }).__nightDriveBridges = bridges;

const pipeHooks = (globalThis as unknown as { __ndPipes?: { render: number; compute: number } }).__ndPipes;
// Baseline after compileAsync & two throwaway warm-up frames so `pipeD` strictly counts post-load compiles.
const basePipes = pipeHooks ? pipeHooks.render + pipeHooks.compute : 0;
let lastTime = performance.now();
let frames = 0;
let lastHud = 0;

function step(now: number): void {
  if (graphicsGone) return;
  const rawDt = now - lastTime;
  const dt = Math.min(0.05, Math.max(0.001, rawDt * 0.001));
  lastTime = now;

  let braking = false;
  let origin: Vec3d;
  let nearExit = service.exitsInRange(player.s - 1200, player.s + 2200).find((e) => e.number != null && String(e.number) !== 'null' && String(e.number).length > 0);
  let fillingActive = false;

  if (driveMode === 'town') {
    const gy = exitTown.heightAt(lotWorld[0], lotWorld[2]);
    driving.updateLot(dt, now, nightState.wetness.value, highBeam, gy,
      (at, yaw) => exitTown.canDrive(at, yaw, vehicleHalfLen(currentVeh)));
    speed = driving.state.speed;
    braking = driving.state.lights.brake;
    lotWorld = driving.origin;
    lotYaw = driving.driver.plane.heading;
    const tp = exitTown.worldToTown(lotWorld[0], lotWorld[2]);
    if (tp.tz < 12 && Math.abs(speed) > 1.5) {
      returnToHighway();
    } else {
      promptEl.style.display = 'block';
      promptEl.textContent = FINGERS ? 'Exit 195 · Tap here to return to I-44' : 'Exit 195 St. James · Press E to return to I-44';
    }
    origin = lotWorld;
    vFwd.copy(driving.forward);
    vRight.copy(driving.right);
    const slope = exitTown.surfacePitch(lotWorld[0], lotWorld[2], lotYaw);
    vFwd.y = Math.sin(slope);
    vFwd.normalize();
    vUp.crossVectors(vRight, vFwd).normalize();
    vRight.crossVectors(vFwd, vUp).normalize();
    matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  } else if (driveMode === 'lot' && activeExitId) {
    const place = placeHost.getPlace(activeExitId);
    driving.updateLot(dt, now, nightState.wetness.value, highBeam, place ? place.origin[1] : lotWorld[1],
      (at, yaw) => !place || placeHost.canDriveLot(place, at, yaw, vehicleHalfLen(currentVeh)));
    speed = driving.state.speed;
    braking = driving.state.lights.brake;
    lotWorld = driving.origin;
    lotYaw = driving.driver.plane.heading;

    if (place) {
      const wantFill = keys.has('KeyF') || fillingHeld;
      const atPump = placeHost.isNearPump(place, lotWorld);
      if (wantFill && atPump && Math.abs(speed) < 0.2 && fuelLitres < fuelCapLitres) {
        const nextF = placeHost.tryRefuel(place, lotWorld, speed, fuelLitres, fuelCapLitres, dt);
        fillingActive = nextF > fuelLitres;
        fuelLitres = nextF;
      }
      if (atPump) {
        promptEl.style.display = 'block';
        promptEl.textContent = fillingActive
          ? `Fueling… ${fuelLitres.toFixed(1)} / ${fuelCapLitres} L`
          : Math.abs(speed) < 0.2
            ? (FINGERS ? 'Hold Fill for fuel · tap here to return to I-44' : 'Hold F to fill fuel · E to return to I-44')
            : 'Stop to fill fuel (F)';
      } else {
        promptEl.style.display = 'block';
        promptEl.textContent = FINGERS ? 'Tap here to return to I-44' : 'Press E to return to I-44';
      }
    }
    origin = lotWorld;
    vFwd.copy(driving.forward);
    vRight.copy(driving.right);
    vUp.copy(driving.up);
    matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  } else {
    driving.update(dt, now, nightState.wetness.value, highBeam);
    if (autoDrive !== driving.auto) { autoDrive = driving.auto; syncButtons(); }
    speed = driving.state.speed;
    braking = driving.state.lights.brake;
    player = driving.state.place;
    laneOffset = player.offset;
    fuelLitres = Math.max(0, fuelLitres - (Math.abs(speed) * dt) / 14_500);
    // The far end of the route joins its beginning.
    const atEnd = travelWay === 'wb' ? player.s >= service.range[1] - 1 : player.s <= service.range[0] + 1;
    if (atEnd) {
      player = { ...player, s: travelWay === 'wb' ? service.range[0] + 2 : service.range[1] - 2 };
      driving.put(player, speed);
    }

    const nearTownExit = exitTown.nearbyExit(player.s);
    const nearPlaceExit = placeHost.nearbyExit(player.s);
    const signalRight = driving.state.lights.right;
    const distToEndM = travelWay === 'wb' ? service.range[1] - player.s : player.s - service.range[0];
    if (nearTownExit) {
      promptEl.style.display = 'block';
      promptEl.textContent = `Exit ${nearTownExit.number} · ${nearTownExit.label} — ${FINGERS ? 'tap here' : 'steer right / press E'} to take ramp`;
      if (!autoDrive && (laneOffset > 4.95 || (signalRight && laneOffset > 3.15))) enterTown('ramp');
    } else if (nearPlaceExit) {
      promptEl.style.display = 'block';
      promptEl.textContent = `Exit ${nearPlaceExit.number} · ${nearPlaceExit.label} — ${FINGERS ? 'tap here' : 'steer right / press E'} to take ramp`;
      // Seamless manual pull-off past shoulder OR signaling right into the exit lane!
      if (!autoDrive && (laneOffset > 4.95 || (signalRight && laneOffset > 3.15))) void enterLot(nearPlaceExit.exitId, false);
    } else if (travelWay === 'wb' && distToEndM < 1800) {
      promptEl.style.display = 'block';
      promptEl.textContent = `Springfield, MO · ${(distToEndM / 1609.344).toFixed(1)} mi to I-44 loop`;
    } else {
      promptEl.style.display = 'none';
    }

    origin = driving.origin;
    vFwd.copy(driving.forward);
    vRight.copy(driving.right);
    vUp.copy(driving.up);
    matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  }

  const streamMs = worldStream.update(player.s, travelWay === 'wb' ? 1 : -1, driveMode !== 'highway' ? 0 : speed, origin, 2.0);
  roadside.update(origin, player.s);
  forestDeer.update(origin, player.s);
  highwaySigns.update(origin, player.s);
  adBoards.update(player.s, origin, highBeam);
  placeHost.update(player.s, origin);
  exitTown.update(driveMode === 'town' ? exitTown.station : player.s, origin, camera);

  car.root.position.set(0, 0, 0);
  car.root.quaternion.setFromRotationMatrix(matCar).multiply(driving.body);
  steer = driving.driver.car.steer * (currentVeh === 'motorcycle' ? 1.5 : 4);
  const { left: blinkL, right: blinkR, hazard } = driving.state.lights;
  car.setTelemetry(
    Math.abs(speed) * 2.23694,
    driving.driver.car.rpm,
    steer,
    highBeam,
    braking,
    (292.0 - player.s / 1609.344).toFixed(1),
    blinkL || hazard,
    blinkR || hazard,
  );

  const mph = Math.abs(speed) * 2.23694;
  nightState.lampPos.value.copy(vFwd).multiplyScalar(currentVeh === 'semi' ? 3.5 : currentVeh === 'pickup' ? 2.7 : 2.15).addScaledVector(vUp, currentVeh === 'semi' ? 1.0 : currentVeh === 'pickup' ? 0.92 : 0.68);
  nightState.lampFwd.value.copy(vFwd);
  nightState.lampRight.value.copy(vRight);
  updateCorridorAtmosphere(player.s);

  if (viewMode === 'eye') {
    vEye.copy(car.eyeLocal).applyQuaternion(car.root.quaternion).add(car.root.position);
    vLook.copy(vEye).addScaledVector(vFwd, 40).addScaledVector(vUp, -0.6);
  } else {
    const back = currentVeh === 'semi' ? -20.5 : currentVeh === 'motorcycle' ? -5.0 : currentVeh === 'pickup' ? -9.2 : -7.8;
    const up = currentVeh === 'semi' ? 5.2 : currentVeh === 'motorcycle' ? 2.1 : currentVeh === 'pickup' ? 3.1 : 2.55;
    vEye.set(0, 0, 0).addScaledVector(vFwd, back).addScaledVector(vUp, up);
    // Job 140: inside exit lots, keep outer chase camera from hiding behind pumps or pillars!
    if (driveMode === 'town') {
    const gy = exitTown.heightAt(lotWorld[0], lotWorld[2]);
    driving.updateLot(dt, now, nightState.wetness.value, highBeam, gy,
      (at, yaw) => exitTown.canDrive(at, yaw, vehicleHalfLen(currentVeh)));
    speed = driving.state.speed;
    braking = driving.state.lights.brake;
    lotWorld = driving.origin;
    lotYaw = driving.driver.plane.heading;
    const tp = exitTown.worldToTown(lotWorld[0], lotWorld[2]);
    if (tp.tz < 12 && Math.abs(speed) > 1.5) {
      returnToHighway();
    } else {
      promptEl.style.display = 'block';
      promptEl.textContent = FINGERS ? 'Exit 195 · Tap here to return to I-44' : 'Exit 195 St. James · Press E to return to I-44';
    }
    origin = lotWorld;
    vFwd.copy(driving.forward);
    vRight.copy(driving.right);
    const slope = exitTown.surfacePitch(lotWorld[0], lotWorld[2], lotYaw);
    vFwd.y = Math.sin(slope);
    vFwd.normalize();
    vUp.crossVectors(vRight, vFwd).normalize();
    vRight.crossVectors(vFwd, vUp).normalize();
    matCar.makeBasis(vRight.clone().negate(), vUp, vFwd);
  } else if (driveMode === 'lot' && activeExitId) {
      const place = placeHost.getPlace(activeExitId);
      if (place) {
        const probePos: Vec3d = [lotWorld[0] + vEye.x, lotWorld[1], lotWorld[2] + vEye.z];
        if (!placeHost.canDriveLot(place, probePos, lotYaw, 0.2, 0.65)) {
          // Swing camera sideways/higher right over the clear lane beside the car.
          vEye.set(0, 0, 0).addScaledVector(vFwd, back * 0.62).addScaledVector(vRight, 2.35).addScaledVector(vUp, up * 1.15);
          const probe2: Vec3d = [lotWorld[0] + vEye.x, lotWorld[1], lotWorld[2] + vEye.z];
          if (!placeHost.canDriveLot(place, probe2, lotYaw, 0.2, 0.5)) {
            vEye.set(0, 0, 0).addScaledVector(vFwd, back * 0.58).addScaledVector(vRight, -2.35).addScaledVector(vUp, up * 1.15);
          }
        }
      }
    }
    vLook.set(0, 0, 0).addScaledVector(vFwd, 22).addScaledVector(vUp, currentVeh === 'semi' ? 1.8 : 0.9);
  }
  camera.position.copy(vEye);
  camera.lookAt(vLook);
  const camOvr = (window as unknown as { __nightDriveCamOverride?: { eye: [number, number, number]; look: [number, number, number] } | null }).__nightDriveCamOverride;
  if (camOvr) {
    camera.position.set(camOvr.eye[0], camOvr.eye[1], camOvr.eye[2]);
    camera.lookAt(camOvr.look[0], camOvr.look[1], camOvr.look[2]);
  } else if (!wowOld && !reducedMotion && driveMode === 'highway') {
    // Job 240: physical filmCamera rig — speed FOV breathing, gentle corner bank roll & road micro-sway (0 extra draws).
    const spdNorm = Math.min(1.2, Math.abs(speed) / 36);
    const tSec = now * 0.001;
    const rack = updateRackFocus(filmFocusDist, 26 - spdNorm * 11, dt);
    filmFocusDist = rack.dist;
    const wantFov = filmBaseFov + rack.breathFovDeltaDeg * (viewMode === 'eye' ? 0.85 : 1.15);
    if (Math.abs(camera.fov - wantFov) > 0.02) {
      camera.fov = wantFov;
      camera.updateProjectionMatrix();
    }
    const swayY = (Math.sin(tSec * 2.1) * 0.012 + Math.sin(tSec * 6.3) * 0.004) * spdNorm;
    const swayX = Math.sin(tSec * 1.35) * 0.010 * spdNorm;
    camera.position.addScaledVector(vUp, swayY).addScaledVector(vRight, swayX);
    const targetRoll = Math.max(-0.024, Math.min(0.024, -driving.driver.car.steer * 0.04 * spdNorm));
    filmRoll += (targetRoll - filmRoll) * Math.min(1, dt * 6);
    camera.rotation.z += filmRoll;
  }
  skyDome.position.copy(camera.position);

  traffic.update(dt, driving.driver, nightState.wetness.value, driveMode !== 'highway');
  traffic.draw(origin, player.s, camera);
  sound.update(dt, now, {
    driver: driving.driver, state: driving.state, origin, forward: vFwd, right: vRight,
    traffic: traffic.vehicles, count: traffic.count, behind: viewMode === 'eye' ? 0 : currentVeh === 'semi' ? 20.5 : 8,
    wet: nightState.wetness.value, lot: driveMode !== 'highway', lamp: (blinkL || blinkR || hazard) && now % 720 < 360,
  });
  const nearbyLamps = exitTown.getNearbyLamps(origin, 6);
  trafficLights.update(dt, service, origin, player.s, car.root.quaternion, car.root.position, camera.position, nearbyLamps);
  if (exitLiveRig && driveMode === 'highway') {
    exitLiveRig.update(renderer, scene, camera, service, origin, player.s);
    (window as unknown as { __nightDriveExitFx?: unknown }).__nightDriveExitFx = {
      activeExitId: exitLiveRig.activeExitId,
      shadowTilesCached: exitLiveRig.shadowTilesCached,
    };
  }
  rearGlow.position.set(0, 0, 0).addScaledVector(vFwd, -3.1).addScaledVector(vUp, 0.95);
  frontBounce.position.set(0, 0, 0).addScaledVector(vFwd, 4.1).addScaledVector(vUp, 0.65);
  const rawTargetExp = exposureFor(adaptation(highBeam ? 0.9 : 0.45, nearExit ? 0.8 : 0.0, trafficLights.veil)) * (fullMoon ? 1.48 : 1.0);
  if (!wowOld) {
    // Job 240: asymmetric filmCamera eye/pupil adaptation (fast glare clamp, slower dark open!).
    const sceneLum = Math.max(0.18, Math.min(2.6, 0.52 + trafficLights.veil * 1.8 + (nearExit ? 0.42 : 0) + (highBeam ? 0.25 : 0)));
    filmGain = adaptExposure(filmGain, sceneLum, dt);
    const blended = rawTargetExp * (0.86 + 0.14 * filmGain);
    uExposure.value += (blended - uExposure.value) * Math.min(1, dt * 2.8);
  } else {
    uExposure.value += (rawTargetExp - uExposure.value) * Math.min(1, dt * 2.4);
  }

  if (currentVeh === 'sedan') {
    const lot = driveMode === 'lot' && activeExitId ? placeHost.getPlace(activeExitId) : undefined;
    sedanLamps.update(origin, uExposure.value, nearbyLamps, lot ?? undefined);
  }

  if (viewMode === 'eye' && car.updateMirrors) {
    car.updateMirrors(renderer, scene, car.root.quaternion, car.root.position, vFwd, vUp, vRight, now);
  }

  if (rainOn) {
    const tSec = now * 0.001;
    // Sync wipers to `sound/cabin.ts` stroke cadence: 0.58 s up, 0.58 s down + rest scaled by wetness.
    const wet = Math.max(0.2, nightState.wetness.value);
    const period = 1.16 + 0.9 * (1 - wet);
    const ph = tSec % period;
    const sweep = ph < 0.58 ? ph / 0.58 : ph < 1.16 ? 1 - (ph - 0.58) / 0.58 : 0;
    const eased = sweep * sweep * (3 - 2 * sweep);
    car.setWiperAngle?.(-0.08 - eased * 1.18);
    for (let i = 0; i < rainCount; i++) {
      const rx = rainSeeds[i * 3];
      const ry = ((rainSeeds[i * 3 + 1] - tSec * 15) % 7.5 + 7.5) % 7.5;
      const rz = ((rainSeeds[i * 3 + 2] - tSec * Math.max(8, speed * 0.8)) % 24 + 24) % 24 + 1.8;
      rainTmp.position.set(0, 0, 0).addScaledVector(vRight, rx).addScaledVector(vUp, ry - 0.5).addScaledVector(vFwd, rz);
      rainTmp.quaternion.copy(car.root.quaternion);
      rainTmp.rotation.x += 0.35;
      rainTmp.updateMatrix();
      rainMesh.setMatrixAt(i, rainTmp.matrix);
    }
    rainMesh.instanceMatrix.needsUpdate = true;
  } else {
    car.setWiperAngle?.(-0.08);
  }

  renderer.info.reset();
  renderer.render(scene, camera);
  frames++;

  const info = renderer.info;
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
    exitEl.textContent = driveMode === 'town'
      ? `Exit 195 St. James Town · MP ${mp}`
      : driveMode === 'lot'
        ? `Exit ${activeExitId?.split('-')[0] ?? ''} Lot · MP ${mp}`
        : `I-44 ${travelWay === 'wb' ? 'W' : 'E'} · MP ${mp}${nearExit ? ` · Exit ${nearExit.number}` : ''}`;
    fuelEl.textContent = `FUEL ${fuelLitres.toFixed(1)} / ${fuelCapLitres} L${fillingActive ? ' ▲' : ''}`;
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
    activeVehicles: 1 + traffic.count,
    compiledPipelinesDelta: pipeHooks ? (pipeHooks.render + pipeHooks.compute) - basePipes : 0,
    draws: frameDraws,
    triangles: info.render.triangles,
  };
  (window as unknown as {
    __nightDriveTelemetry: NightDriveTelemetry;
    __nightDriveFrames: number;
    __nightDriveMaxCommitMs: number;
    __nightDriveHeroTris: number;
    __nightDriveMode: string;
    __nightDriveFuel: number;
    __nightDriveActiveExit: string | null;
    __nightDriveEnterLot: (id: string, atPump?: boolean) => Promise<boolean>;
    __nightDriveExitLot: () => void;
    __nightDriveSetFill: (on: boolean) => void;
    __nightDriveJump: (s: number, way?: 'wb' | 'eb') => void;
    __nightDriveResetStats: () => void;
  }).__nightDriveTelemetry = tel;
  (window as unknown as { __nightDriveFrames: number }).__nightDriveFrames = frames;
  (window as unknown as { __nightDriveMaxCommitMs: number }).__nightDriveMaxCommitMs = worldStream.stream.stats.maxCommitMs;
  (window as unknown as { __nightDriveHeroTris: number }).__nightDriveHeroTris = car.triangleCount;
  (window as unknown as { __nightDriveMode: string }).__nightDriveMode = driveMode;
  (window as unknown as { __nightDriveFuel: number }).__nightDriveFuel = fuelLitres;
  (window as unknown as { __nightDriveActiveExit: string | null }).__nightDriveActiveExit = activeExitId;
  (window as unknown as { __nightDriveEnterLot: (id: string, atPump?: boolean) => Promise<boolean> }).__nightDriveEnterLot = enterLot;
  (window as unknown as { __nightDriveEnterTown: (stop?: 'ramp' | 'main' | 'end' | 'back') => boolean }).__nightDriveEnterTown = enterTown;
  (window as unknown as { __nightDriveTownStats: () => TownMemoryStats }).__nightDriveTownStats = () => exitTown.getStats();
  (window as unknown as { __nightDriveExitTownStation: number }).__nightDriveExitTownStation = exitTown.station;
  (window as unknown as { __nightDriveTownPose: () => { tx: number; tz: number; y: number; yaw: number; speed: number } }).__nightDriveTownPose = () => {
    const tp = exitTown.worldToTown(lotWorld[0], lotWorld[2]);
    return { tx: +tp.tx.toFixed(2), tz: +tp.tz.toFixed(2), y: +lotWorld[1].toFixed(2), yaw: +lotYaw.toFixed(4), speed: +speed.toFixed(2) };
  };
  (window as unknown as { __nightDriveExitLot: () => void }).__nightDriveExitLot = returnToHighway;
  (window as unknown as { __nightDriveSetFill: (on: boolean) => void }).__nightDriveSetFill = (on: boolean) => { fillingHeld = on; };
  (window as unknown as { __nightDriveJump: (s: number, way?: 'wb' | 'eb') => void }).__nightDriveJump = (s: number, way: 'wb' | 'eb' = 'wb') => {
    driveMode = 'highway'; activeExitId = null; travelWay = way;
    laneOffset = travelLane(way);
    player = { way, s: Math.max(service.range[0], Math.min(service.range[1], s)), offset: laneOffset, lane: 1 };
    driving.put(player, speed);
    worldStream.stream.reset();
    syncButtons();
  };
  (window as unknown as { __nightDriveResetStats: () => void }).__nightDriveResetStats = () => {
    worldStream.stream.stats.maxCommitMs = 0;
  };
  (window as unknown as { __nightDriveTrafficNear?: () => { model: string; way: string; ds: number; dx: number; dy: number; dz: number; fx: number; fy: number; fz: number; rx: number; rz: number; offset: number; speed: number; count: number; playerS: number }[] }).__nightDriveTrafficNear = () => {
    const out: { model: string; way: string; ds: number; dx: number; dy: number; dz: number; fx: number; fy: number; fz: number; rx: number; rz: number; offset: number; speed: number; count: number; playerS: number }[] = [];
    for (let i = 0; i < traffic.count; i++) {
      const v = traffic.vehicles[i];
      const ds = v.place.s - player.s;
      if (Math.abs(ds) > 280) continue;
      const wp = service.sample(v.place);
      out.push({
        model: v.model, way: v.place.way, ds: +ds.toFixed(1),
        dx: +(wp.position[0] - origin[0]).toFixed(2),
        dy: +(wp.position[1] - origin[1]).toFixed(2),
        dz: +(wp.position[2] - origin[2]).toFixed(2),
        fx: +wp.forward[0].toFixed(4),
        fy: +wp.forward[1].toFixed(4),
        fz: +wp.forward[2].toFixed(4),
        rx: +wp.right[0].toFixed(4),
        rz: +wp.right[2].toFixed(4),
        offset: +v.place.offset.toFixed(2),
        speed: +v.speed.toFixed(1),
        count: traffic.count,
        playerS: Math.round(player.s),
      });
    }
    out.sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
    return out;
  };
  requestAnimationFrame(step);
}
requestAnimationFrame(step);
