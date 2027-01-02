import { measuring, meter } from '../compare/measure';
/**
 * Feature page: night streets. `LampStreakOverlay` (the glints street lamps leave on a wet road) and
 * `SteamVentRenderer` (steam from manholes), both single instanced draws that draw nothing by day.
 * URL: `?night=`, `?wet=`, `?reach=`, `?wind=`, `?streaks=0`, `?steam=0`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import {
  backendFromUrl,
  gpu,
} from '../../../src/index';
import {
  LampStreakOverlay,
  SteamVentRenderer,
  LAMP_HEIGHT,
  LAMP_COLOR_HEX,
  type LampHead,
  type SteamVent,
} from '../../../src/kits/urban/index';
import { bindViewportResize } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('night-streets', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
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
const NIGHT_SKY = new THREE.Color(0x070a14);
const DAY_SKY = new THREE.Color(0x6ba7e0);
scene.background = NIGHT_SKY.clone();
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.4, 240);
camera.position.set(-10, 3.0, 21);
camera.lookAt(-10, 0.8, -6);
scene.add(new THREE.HemisphereLight(0x6b84bd, 0x1a2030, 1.0));
const sun = new THREE.DirectionalLight(0xffe4c4, 1.1);
sun.position.set(16, 26, 12);
scene.add(sun);

// ---- a wet road strip with six street lamps
const road = new THREE.Mesh(new THREE.PlaneGeometry(24, 52), new THREE.MeshStandardNodeMaterial({ color: 0x4a546c, roughness: 0.48, metalness: 0.08 }));
road.rotation.x = -Math.PI / 2;
road.position.set(-10, 0, -4);
scene.add(road);
const lampHeads: LampHead[] = [];
const poleMat = new THREE.MeshStandardNodeMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.5 });
const bulbMat = new THREE.MeshBasicNodeMaterial({ color: LAMP_COLOR_HEX });
const poleGeo = new THREE.CylinderGeometry(0.09, 0.12, LAMP_HEIGHT, 8);
const bulbGeo = new THREE.SphereGeometry(0.24, 10, 8);
for (let i = 0; i < 6; i++) {
  const z = 12 - i * 8;
  const x = i % 2 === 0 ? -15.5 : -4.5;
  lampHeads.push({ x, z });
  const pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.set(x, LAMP_HEIGHT * 0.5, z);
  const bulb = new THREE.Mesh(bulbGeo, bulbMat);
  bulb.position.set(x, LAMP_HEIGHT, z);
  scene.add(pole, bulb);
}
const lampStreaks = new LampStreakOverlay(lampHeads, 64);
scene.add(lampStreaks.mesh);

// ---- manhole steam
const vents: SteamVent[] = [
  { x: -12.5, z: 6, district: 'arts' },
  { x: -7.5, z: -2, district: 'downtown' },
  { x: -12.0, z: -10, district: 'arts' },
  { x: -8.0, z: -18, district: 'oldtown' },
];
const steam = new SteamVentRenderer(vents, 96);
scene.add(steam.mesh);

// ---- state the controls drive
let night = 1;
let wetness = 0.85;
let reach = 120;
let windScale = 1;
let showStreaks = true, showSteam = true;

const lab = createLab('night-streets', [
  {
    kind: 'buttons', label: 'Presets',
    buttons: [
      { id: 'wet', label: 'Wet night', onClick: () => { lab.set('night', 1); lab.set('wet', 0.85); lab.setActiveButton('wet'); } },
      { id: 'dry', label: 'Dry night', onClick: () => { lab.set('night', 1); lab.set('wet', 0); lab.setActiveButton('dry'); } },
      { id: 'day', label: 'Day', onClick: () => { lab.set('night', 0); lab.set('wet', 0); lab.setActiveButton('day'); } },
    ],
  },
  {
    kind: 'slider', id: 'night', label: 'Night', min: 0, max: 1, step: 0.01, value: 1,
    onInput: (v) => {
      night = v;
      scene.background = new THREE.Color().lerpColors(DAY_SKY, NIGHT_SKY, v);
      sun.intensity = 2.2 + (1.1 - 2.2) * v;
    },
  },
  { kind: 'slider', id: 'wet', label: 'Wetness', min: 0, max: 1, step: 0.01, value: 0.85, onInput: (v) => { wetness = v; } },
  { kind: 'section', label: 'Streaks' },
  { kind: 'toggle', id: 'streaks', label: 'Lamp streaks on the road', value: true, onChange: (v) => { showStreaks = v; } },
  { kind: 'slider', id: 'reach', label: 'Streak reach', min: 40, max: 160, step: 5, value: 120, unit: ' m', onInput: (v) => { reach = v; } },
  { kind: 'section', label: 'Steam' },
  { kind: 'toggle', id: 'steam', label: 'Manhole steam', value: true, onChange: (v) => { showSteam = v; } },
  { kind: 'slider', id: 'wind', label: 'Wind', min: 0, max: 4, step: 0.1, value: 1, unit: '×', onInput: (v) => { windScale = v; } },
]);
lab.setBackend(info.backendName);
lab.setActiveButton('wet');

// The overlays hide themselves by day; compile them in their drawn state, then restore.
await load.step('shaders');
const restoreStreaks = lampStreaks.forPrewarm();
const restoreSteam = steam.forPrewarm();
await renderer.compileAsync(scene, camera);
restoreStreaks();
restoreSteam();
lab.apply();

// Canvas sized by CSS; the drawing buffer follows window, visualViewport and orientation changes (iOS Safari can
// report the final size only through those, and showed a blank page until the first tap resized it).
bindViewportResize(renderer.domElement, (w, h) => {
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
});

let frames = 0;
let elapsed = 0;
let last = measuring ? 0 : performance.now();
let fpsEma = 60;
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;
  camera.position.x = -10 + Math.sin(elapsed * 0.25) * 2.2;
  camera.lookAt(-10, 0.8, -6);
  if (showStreaks) lampStreaks.update(camera, night, wetness, reach);
  else { lampStreaks.mesh.visible = false; lampStreaks.mesh.count = 0; }
  if (showSteam) steam.update(dt, camera.position.x, camera.position.z, night, { windX: 0.9 * windScale, windZ: 0.3 * windScale });
  else { steam.mesh.visible = false; steam.mesh.count = 0; }
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 0) {
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${lampStreaks.mesh.count} streaks`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, streaks: lampStreaks.mesh.count }),
  lab,
};
