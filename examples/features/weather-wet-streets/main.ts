/**
 * Feature page: weather, wet streets, and Job 279 road extras (`hotRoadShimmerNode`, `patchyWetnessNode`,
 * `headlightScatterNode` on `WeatherSystem` rain + drifting dust specks).
 * URL: `?mode=rain|snow|day|drying`, `?hour=`, `?wet=`, `?shimmer=0|1`, `?patchyDry=0|1`, `?litRain=0|1`,
 * `?auto=0`, `?beacon=`, `?cut=0`, `?lights=0`, `?fireworks=0`, `?sprinkler=0`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { float, fract, floor, dot, sin, mix, positionWorld, cameraPosition, smoothstep, uniform, vec2, vec3, abs } from 'three/tsl';
import {
  backendFromUrl, gpu, WeatherCycle, WeatherSystem, ParticleSystem, SNOW_SHARE, rainSun, rainFill, createPuddleUniforms, puddleOverlayNode,
  createSeeThroughUniforms, seeThroughAlphaNode, fireworksLevel, FIREWORKS_COLOURS, searchlightHeading, sprinklerOn, sprinklerAngle,
  bindViewportResize,
} from '../../../src/index';
import { computeRoadHeat, createRoadShimmerUniforms, hotRoadShimmerNode, type HeadlightScatterCone } from '../../../src/webgpu/materials/roadExtras';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('weather-wet-streets', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

await load.step('scene');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1020);
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.5, 320);
camera.position.set(0, 3.6, 26);
camera.lookAt(0, 1.4, -36);
const hemi = new THREE.HemisphereLight(0x6b8cff, 0x1a1e2e, 0.8);
const sun = new THREE.DirectionalLight(0xfff1dc, 1.4);
sun.position.set(18, 28, 14);
scene.add(hemi, sun);

// 1. A long asphalt road with lane markings, tire tracks, curb gutters, patchy drying, puddles, and hot-road shimmer.
const puddleU = createPuddleUniforms();
const shimmerU = createRoadShimmerUniforms();
const uPatchyOn = uniform(1);
const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.08 });
const viewDir = cameraPosition.sub(positionWorld);
const rx = positionWorld.x;
const laneW = float(6.0);
const rutPos = fract(abs(rx).div(laneW)).mul(laneW);
const tireMask = float(1).sub(smoothstep(0.26, 0.68, abs(abs(rutPos.sub(laneW.mul(0.5))).sub(0.85))));
const gutterMask = mix(float(0.35), float(1.0), smoothstep(4.2, 6.2, abs(rx)));
const shadeBand = smoothstep(3.0, 5.2, abs(rx)).mul(0.65);
const roadBase = mix(
  vec3(0.08, 0.085, 0.1),
  vec3(0.55, 0.56, 0.52),
  smoothstep(0.08, 0.03, abs(rx)).mul(0.85),
);
// Self-contained smooth value-noise helper (prevents harsh cell seams on WebGPU).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothHash = (p: any) => fract(sin(dot(floor(p), vec2(12.9898, 78.233))).mul(43758.5453));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothNoise = (p: any) => {
  const i = floor(p);
  const f = fract(p);
  const s = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0)));
  return mix(
    mix(smoothHash(i), smoothHash(i.add(vec2(1, 0))), s.x),
    mix(smoothHash(i.add(vec2(0, 1))), smoothHash(i.add(vec2(1, 1))), s.x),
    s.y,
  );
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const smoothFbm = (p: any) => smoothNoise(p).mul(0.58).add(smoothNoise(p.mul(2.03).add(11.3)).mul(0.28)).add(smoothNoise(p.mul(4.11).add(29.7)).mul(0.14));

const puddleOut = puddleOverlayNode(
  positionWorld.xz,
  viewDir,
  roadBase,
  gutterMask,
  puddleU,
  { hash: smoothHash, fbm: smoothFbm },
  null,
  { tire: tireMask, shade: shadeBand, enabled: uPatchyOn },
);
const shimmerOut = hotRoadShimmerNode(positionWorld, cameraPosition, shimmerU);
roadMat.colorNode = mix(puddleOut.color, shimmerOut.color, shimmerOut.amount.mul(0.75));
roadMat.emissiveNode = puddleOut.emissive.add(shimmerOut.color.mul(shimmerOut.amount.mul(0.42)));
roadMat.roughnessNode = mix(float(0.86), float(0.1), puddleOut.localWet.mul(0.65).add(puddleOut.puddle.mul(0.35)));
const road = new THREE.Mesh(new THREE.PlaneGeometry(18, 260), roadMat);
road.rotation.x = -Math.PI / 2;
road.position.z = -90;
scene.add(road);
// Subtle shoulders beside the asphalt so the road frame reads instantly.
const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x3b4436, roughness: 0.96 });
for (const side of [-1, 1]) {
  const s = new THREE.Mesh(new THREE.PlaneGeometry(40, 260), shoulderMat);
  s.rotation.x = -Math.PI / 2;
  s.position.set(side * 29, -0.04, -90);
  scene.add(s);
}

// 1b. Parked car with two warm headlight cones beaming through live rain + drifting dust specks.
const weatherSys = new WeatherSystem(scene, 720, 240, { rainStyle: 'fine', headlightCones: 2 });
const dustSys = new ParticleSystem(scene, 140, 16, { headlightCones: 2 });
const carMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.3, metalness: 0.55 });
const carGroup = new THREE.Group();
carGroup.position.set(-2.6, 0, 12);
const carBody = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, 4.4), carMat);
carBody.position.y = 0.62;
const carCabin = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 2.2), carMat);
carCabin.position.set(0, 1.24, 0.3);
carGroup.add(carBody, carCabin);
scene.add(carGroup);
const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3cf });
const demoCones: HeadlightScatterCone[] = [
  { x: -3.3, y: 0.78, z: 9.75, dx: -0.04, dy: -0.03, dz: -1, range: 44, cosOuter: Math.cos(0.42), r: 1.0, g: 0.92, b: 0.74, strength: 1.25 },
  { x: -1.9, y: 0.78, z: 9.75, dx: 0.04, dy: -0.03, dz: -1, range: 44, cosOuter: Math.cos(0.42), r: 1.0, g: 0.92, b: 0.74, strength: 1.25 },
];
const hlConeGeo = new THREE.ConeGeometry(3.8, 22, 16, 1, true);
hlConeGeo.rotateX(-Math.PI / 2);
hlConeGeo.translate(0, 0, 11);
const hlConeMat = new THREE.MeshBasicMaterial({
  color: 0xffe8b0, transparent: true, opacity: 0.02, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});
const hlCones: THREE.Mesh[] = [];
for (const c of demoCones) {
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), lampMat);
  bulb.position.set(c.x, c.y, c.z);
  scene.add(bulb);
  const cone = new THREE.Mesh(hlConeGeo, hlConeMat);
  cone.position.set(c.x, c.y, c.z);
  cone.lookAt(c.x + c.dx * 22, c.y + c.dy * 22, c.z + c.dz * 22);
  scene.add(cone);
  hlCones.push(cone);
}

// 2. A building with the see-through cutout (4×4 Bayer dither above 0.9 m) and a player beacon behind it.
const seeU = createSeeThroughUniforms();
const bldgMat = new THREE.MeshStandardNodeMaterial({ color: 0x5b6f9a, roughness: 0.65, metalness: 0.1, alphaTest: 0.5 });
bldgMat.opacityNode = seeThroughAlphaNode(seeU);
const bldg = new THREE.Mesh(new THREE.BoxGeometry(7, 8, 3.8), bldgMat);
bldg.position.set(8.5, 4, 2);
scene.add(bldg);
const playerBeacon = new THREE.Mesh(
  new THREE.CylinderGeometry(0.6, 0.6, 2.0, 16),
  new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.4 }),
);
playerBeacon.position.set(8.5, 1.0, -4.5);
scene.add(playerBeacon);

// 3. Rooftop searchlights
const beamGeo = new THREE.ConeGeometry(2.6, 22, 16, 1, true);
beamGeo.translate(0, 11, 0);
beamGeo.rotateX(Math.PI / 2);
const beamMat = new THREE.MeshBasicMaterial({
  color: 0xfef08a, transparent: true, opacity: 0.025, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});
const searchlightSpecs = [
  { x: -12, y: 8, z: -22, heading: 0.3, phase: 0.4 },
  { x: 12, y: 8, z: -22, heading: -0.4, phase: 2.3 },
];
const beams = searchlightSpecs.map((s) => {
  const m = new THREE.Mesh(beamGeo, beamMat);
  m.position.set(s.x, s.y, s.z);
  m.rotation.x = -0.55;
  scene.add(m);
  return m;
});

// 4. Midnight fireworks burst
const fwMat = new THREE.MeshBasicMaterial({ color: 0xff408c, transparent: true, opacity: 0 });
const fwMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1), fwMat);
fwMesh.position.set(-7, 13, -36);
scene.add(fwMesh);

// 5. A park sprinkler
const spFan = new THREE.Mesh(
  new THREE.PlaneGeometry(0.4, 4.5),
  new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
);
spFan.position.set(10, 0.35, -14);
spFan.rotation.x = -Math.PI / 2;
scene.add(spFan);

// ---- state the controls drive
const weather = new WeatherCycle();
let mode: 'rain' | 'snow' | 'day' | 'drying' = 'rain';
let hour = 23.75;
let shimmerOn = true;
let patchyDryOn = true;
let litRainOn = true;
let autoDry = false;
let manualWet = 0.92;
let cutEnabled = true;
let autoWalk = true;
let manualX = 0;
let showLights = true;
let showFireworks = true;
let showSprinkler = true;
let applying = true;

const MODE_HOUR = { rain: 23.75, snow: 21.5, day: 13.5, drying: 14.0 } as const;
function setMode(m: 'rain' | 'snow' | 'day' | 'drying'): void {
  mode = m;
  if (m === 'rain') {
    weather.snowShare = 0;
    weather.set(true, 180, false);
    weather.rain = 0.85;
    weather.wetness = 0.92;
    manualWet = 0.92;
    autoDry = false;
    scene.background = new THREE.Color(0x0b1020);
  } else if (m === 'snow') {
    weather.snowShare = SNOW_SHARE;
    weather.set(true, 180, true);
    weather.snow = 0.85;
    weather.cover = 0.85;
    weather.wetness = 0.35;
    manualWet = 0.35;
    autoDry = false;
    scene.background = new THREE.Color(0x162033);
  } else if (m === 'drying') {
    weather.snowShare = 0;
    weather.set(false, 180, false);
    weather.rain = 0;
    weather.snow = 0;
    weather.cover = 0;
    weather.wetness = 0.56;
    manualWet = 0.56;
    autoDry = true;
    scene.background = new THREE.Color(0x78a8d8);
  } else {
    weather.snowShare = 0;
    weather.set(false, 180, false);
    weather.rain = 0;
    weather.wetness = 0.0;
    manualWet = 0.0;
    weather.snow = 0;
    weather.cover = 0;
    autoDry = false;
    scene.background = new THREE.Color(0x7ab8e8);
  }
  if (!applying) {
    lab.set('hour', MODE_HOUR[m]);
    lab.set('wet', manualWet);
  }
}

const lab = createLab('weather-wet-streets', [
  {
    kind: 'select', id: 'mode', label: 'Weather', value: 'rain',
    options: [
      { value: 'rain', label: 'Rainy night (lit rain)' },
      { value: 'drying', label: 'Drying street (patches)' },
      { value: 'day', label: 'Hot dry day (shimmer)' },
      { value: 'snow', label: 'Snow (Northridge)' },
    ],
    onChange: (v) => setMode(v as 'rain' | 'snow' | 'day' | 'drying'),
  },
  { kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.25, value: 23.75, unit: ' h', onInput: (v) => { hour = v; } },
  { kind: 'section', label: 'Road & rain extras' },
  { kind: 'toggle', id: 'shimmer', label: 'Hot road shimmer (dry midday)', value: true, onChange: (v) => { shimmerOn = v; } },
  { kind: 'toggle', id: 'patchyDry', label: 'Patchy drying (tires → road → shade → gutter → puddle)', value: true, onChange: (v) => { patchyDryOn = v; } },
  { kind: 'slider', id: 'wet', label: 'Street wetness', min: 0, max: 1, step: 0.01, value: 0.92, onInput: (v) => { manualWet = v; weather.wetness = v; autoDry = false; } },
  { kind: 'toggle', id: 'autoDry', label: 'Cycle drying / wetting', value: false, onChange: (v) => { autoDry = v; } },
  { kind: 'toggle', id: 'litRain', label: 'Headlight-lit rain & dust (2 cones)', value: true, onChange: (v) => { litRainOn = v; } },
  { kind: 'section', label: 'See-through cutout' },
  { kind: 'toggle', id: 'cut', label: 'Cut a hole when the player is hidden', value: true, onChange: (v) => { cutEnabled = v; } },
  { kind: 'toggle', id: 'auto', label: 'Walk the player automatically', value: true, onChange: (v) => { autoWalk = v; } },
  { kind: 'slider', id: 'beacon', label: 'Player position', min: -6, max: 6, step: 0.1, value: 0, onInput: (v) => { manualX = v; } },
  { kind: 'section', label: 'World effects (follow the clock)' },
  { kind: 'toggle', id: 'lights', label: 'Searchlights (night)', value: true, onChange: (v) => { showLights = v; } },
  { kind: 'toggle', id: 'fireworks', label: 'Fireworks (around midnight)', value: true, onChange: (v) => { showFireworks = v; } },
  { kind: 'toggle', id: 'sprinkler', label: 'Park sprinkler', value: true, onChange: (v) => { showSprinkler = v; } },
]);
lab.setBackend(info.backendName);
setMode('rain');

// Every mesh is visible here, so every material compiles before the first frame; the toggles only hide them afterwards.
await load.step('shaders');
await renderer.compileAsync(scene, camera);
lab.apply();
applying = false;

bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let last = performance.now();
let elapsed = 0;
let dustTimer = 0;
let frames = 0;
let fpsEma = 60;
const tmpPos = new THREE.Vector3(0, 1.5, 4);
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;

  weather.step(dt);
  if (autoDry) {
    manualWet = 0.5 + 0.5 * Math.cos(elapsed * 0.42);
    weather.wetness = manualWet;
  } else if (mode === 'drying' || mode === 'day') {
    weather.wetness = manualWet;
  }
  const sunAngle = ((hour - 6) / 12) * Math.PI;
  const sunY = Math.max(-0.5, Math.sin(sunAngle));
  const night = hour >= 20 || hour < 5 ? 1 : 0;
  sun.intensity = (night ? 0.25 : 1.6) * rainSun(weather.rain);
  hemi.intensity = (night ? 0.95 : 1.0) * rainFill(weather.rain);
  puddleU.uWetness.value = weather.wetness;
  puddleU.uRain.value = weather.rain;
  puddleU.uTime.value = elapsed;
  puddleU.uNight.value = night;
  puddleU.uSkyTint.value.set(night ? 0.14 : 0.45, night ? 0.18 : 0.62, night ? 0.32 : 0.85);
  puddleU.uLampColor.value.set(1.0, 0.62, 0.25);
  uPatchyOn.value = patchyDryOn ? 1 : 0;

  const heat = computeRoadHeat({ sunY, rain: weather.rain, snow: weather.snow, wetness: weather.wetness, enabled: shimmerOn });
  shimmerU.update(elapsed, heat, night ? 0.1 : 0.72, night ? 0.12 : 0.8, night ? 0.2 : 0.92);

  // Drive live WeatherSystem rain streaks + drifting dust specks lit by the two parked car headlight cones.
  const conesVisible = litRainOn && night > 0.2;
  for (const m of hlCones) m.visible = conesVisible;
  weatherSys.drive({ rain: weather.rain, snow: weather.snow, wetness: weather.wetness, cover: weather.cover });
  weatherSys.setHeadlightCones(conesVisible ? demoCones : [], { gain: night * Math.max(0.35, weather.rain), fog: 0.12 });
  weatherSys.update(dt, tmpPos, 1.4, 0.4, { night });

  dustTimer += dt * 18;
  while (dustTimer > 1) {
    dustTimer--;
    dustSys.emit({
      x: -2.6 + (Math.random() - 0.5) * 6.5,
      y: 0.35 + Math.random() * 1.8,
      z: 7 - Math.random() * 20,
      vx: 0.4 + (Math.random() - 0.5) * 0.4,
      vy: 0.05 + Math.random() * 0.15,
      vz: (Math.random() - 0.5) * 0.3,
      gravity: 0,
      drag: 0.4,
      life: 2.2,
      sizeStart: 0.22,
      sizeEnd: 0.55,
      colorStart: 0xc8c0b4,
      colorEnd: 0x807c76,
      alpha: 0.26,
    });
  }
  dustSys.setHeadlightCones(litRainOn && night > 0.2 ? demoCones : [], { gain: night * 0.95, fog: 0.12 });
  dustSys.update(dt, 0.3, 0.1);

  playerBeacon.position.x = 8.5 + (autoWalk ? Math.sin(elapsed * 0.8) * 3.0 : manualX);
  seeU.update(cutEnabled, playerBeacon.position, camera.position, false, 0);

  for (let i = 0; i < beams.length; i++) {
    beams[i].rotation.y = searchlightHeading(searchlightSpecs[i], elapsed);
    beams[i].visible = night > 0.5 && showLights;
  }
  const fwLvl = fireworksLevel(hour);
  const fwCycle = (elapsed * 0.9) % 1;
  fwMat.opacity = showFireworks ? fwLvl * (1 - fwCycle) * 0.85 : 0;
  fwMesh.scale.setScalar(0.5 + fwCycle * 2.8);
  const col = FIREWORKS_COLOURS[Math.floor(elapsed * 0.9) % FIREWORKS_COLOURS.length];
  fwMat.color.setRGB(col[0], col[1], col[2]);
  spFan.visible = showSprinkler && sprinklerOn(0, elapsed);
  spFan.rotation.z = sprinklerAngle(0, 0, elapsed);

  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 1) {
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · heat ${heat.toFixed(2)} · wet ${weather.wetness.toFixed(2)} · rain ${weather.rain.toFixed(2)} · cut ${seeU.uSeeThrough.value.w.toFixed(1)} m`);
  }
}
requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, mode, hour, heat: shimmerU.uHeat.value, wet: weather.wetness, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  lab,
};
