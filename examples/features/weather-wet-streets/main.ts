import { measuring, meter } from '../compare/measure';
/**
 * Feature page: weather and wet streets. `WeatherCycle` (rain, wetness, snow, cover), `puddleOverlayNode` (ripples and
 * reflections on the road), `seeThroughAlphaNode` (a dithered cutout through the building that hides the player), and
 * the clock-driven world effects (searchlights, fireworks, a park sprinkler).
 * URL: `?mode=rain|snow|day`, `?hour=`, `?auto=0`, `?beacon=`, `?cut=0`, `?lights=0`, `?fireworks=0`, `?sprinkler=0`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { float, positionWorld, cameraPosition, vec3 } from 'three/tsl';
import {
  backendFromUrl, gpu, WeatherCycle, SNOW_SHARE, rainSun, rainFill, createPuddleUniforms, puddleOverlayNode,
  createSeeThroughUniforms, seeThroughAlphaNode, fireworksLevel, FIREWORKS_COLOURS, searchlightHeading, sprinklerOn, sprinklerAngle,
} from '../../../src/index';
import { bindViewportResize } from '../../../src/index';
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
const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.5, 250);
camera.position.set(0, 14, 24);
camera.lookAt(0, 2, 0);
const hemi = new THREE.HemisphereLight(0x6b8cff, 0x1a1e2e, 0.8);
const sun = new THREE.DirectionalLight(0xfff1dc, 1.4);
sun.position.set(18, 28, 14);
scene.add(hemi, sun);

// 1. A wet road: the puddle overlay (ripples, sky and lamp reflections) is a node on the road material.
const puddleU = createPuddleUniforms();
const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.08 });
const viewDir = cameraPosition.sub(positionWorld);
const puddleOut = puddleOverlayNode(positionWorld.xz, viewDir, vec3(0.11, 0.12, 0.14), float(0.95), puddleU);
roadMat.colorNode = puddleOut.color;
roadMat.emissiveNode = puddleOut.emissive;
const road = new THREE.Mesh(new THREE.PlaneGeometry(46, 46), roadMat);
road.rotation.x = -Math.PI / 2;
scene.add(road);

// 2. A building with the see-through cutout (4×4 Bayer dither above 0.9 m) and a player beacon behind it.
const seeU = createSeeThroughUniforms();
const bldgMat = new THREE.MeshStandardNodeMaterial({ color: 0x5b6f9a, roughness: 0.65, metalness: 0.1, alphaTest: 0.5 });
bldgMat.opacityNode = seeThroughAlphaNode(seeU);
const bldg = new THREE.Mesh(new THREE.BoxGeometry(9, 10, 4.5), bldgMat);
bldg.position.set(0, 5, 7);
scene.add(bldg);
const playerBeacon = new THREE.Mesh(
  new THREE.CylinderGeometry(0.65, 0.65, 2.2, 16),
  new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x06b6d4, emissiveIntensity: 1.4 }),
);
playerBeacon.position.set(0, 1.1, 0);
scene.add(playerBeacon);

// 3. Rooftop searchlights
const beamGeo = new THREE.ConeGeometry(2.6, 22, 16, 1, true);
beamGeo.translate(0, 11, 0);
beamGeo.rotateX(Math.PI / 2);
const beamMat = new THREE.MeshBasicMaterial({
  color: 0xfef08a, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
});
const searchlightSpecs = [
  { x: -12, y: 8, z: -8, heading: 0.3, phase: 0.4 },
  { x: 12, y: 8, z: -8, heading: -0.4, phase: 2.3 },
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
fwMesh.position.set(-7, 13, -12);
scene.add(fwMesh);

// 5. A park sprinkler
const spFan = new THREE.Mesh(
  new THREE.PlaneGeometry(0.4, 4.5),
  new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
);
spFan.position.set(10, 0.35, 2);
spFan.rotation.x = -Math.PI / 2;
scene.add(spFan);

// ---- state the controls drive
const weather = new WeatherCycle();
let mode: 'rain' | 'snow' | 'day' = 'rain';
let hour = 23.75;
let cutEnabled = true;
let autoWalk = true;
let manualX = 0;
let showLights = true;
let showFireworks = true;
let showSprinkler = true;
let applying = true;

const MODE_HOUR = { rain: 23.75, snow: 21.5, day: 13.5 } as const;
function setMode(m: 'rain' | 'snow' | 'day'): void {
  mode = m;
  if (m === 'rain') {
    weather.snowShare = 0;
    weather.set(true, 180, false);
    weather.rain = 0.85;
    weather.wetness = 0.92;
    scene.background = new THREE.Color(0x0b1020);
  } else if (m === 'snow') {
    weather.snowShare = SNOW_SHARE;
    weather.set(true, 180, true);
    weather.snow = 0.85;
    weather.cover = 0.85;
    weather.wetness = 0.35;
    scene.background = new THREE.Color(0x162033);
  } else {
    weather.snowShare = 0;
    weather.set(false, 180, false);
    weather.rain = 0;
    weather.wetness = 0.1;
    weather.snow = 0;
    weather.cover = 0;
    scene.background = new THREE.Color(0x7ab8e8);
  }
  if (!applying) lab.set('hour', MODE_HOUR[m]);
}

const lab = createLab('weather-wet-streets', [
  {
    kind: 'select', id: 'mode', label: 'Weather', value: 'rain',
    options: [{ value: 'rain', label: 'Rainy night' }, { value: 'snow', label: 'Snow (Northridge)' }, { value: 'day', label: 'Sunny day' }],
    onChange: (v) => setMode(v as 'rain' | 'snow' | 'day'),
  },
  { kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.25, value: 23.75, unit: ' h', onInput: (v) => { hour = v; } },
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

// Canvas sized by CSS; the drawing buffer follows window, visualViewport and orientation changes (iOS Safari can
// report the final size only through those, and showed a blank page until the first tap resized it).
bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let last = measuring ? 0 : performance.now();
let elapsed = 0;
let frames = 0;
let fpsEma = 60;
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  // The first rAF timestamp can be earlier than `last`: keep the step positive.
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;

  weather.step(dt);
  const night = hour >= 20 || hour < 5 ? 1 : 0;
  sun.intensity = (night ? 0.25 : 1.6) * rainSun(weather.rain);
  hemi.intensity = (night ? 0.95 : 1.0) * rainFill(weather.rain);
  puddleU.uWetness.value = weather.wetness;
  puddleU.uRain.value = weather.rain;
  puddleU.uTime.value = elapsed;
  puddleU.uNight.value = night;
  puddleU.uSkyTint.value.set(night ? 0.14 : 0.45, night ? 0.18 : 0.62, night ? 0.32 : 0.85);
  puddleU.uLampColor.value.set(1.0, 0.62, 0.25);

  playerBeacon.position.x = autoWalk ? Math.sin(elapsed * 0.8) * 3.5 : manualX;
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
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · rain ${weather.rain.toFixed(2)} · wet ${weather.wetness.toFixed(2)} · snow ${weather.cover.toFixed(2)} · cut ${seeU.uSeeThrough.value.w.toFixed(1)} m`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, mode, hour, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles }),
  lab,
};
