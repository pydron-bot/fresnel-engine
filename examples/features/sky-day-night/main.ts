import { measuring, meter } from '../compare/measure';
/**
 * Feature page: sky, day & night. One `GameSky` (physical Hillaire atmosphere, sun/moon key light, IBL, volumetric
 * clouds, the real night sky, meteors, lightning, contrails) driven by a single time-of-day slider, over a plain
 * valley so nothing but the sky is the subject.
 * URL: `?hour=`, `?play=1`, `?speed=`, `?look=`, `?pan=0`, `?clouds=`, `?storm=1`, `?contrails=0`, `?humidity=`,
 * `?stars=0`, `?bortle=`, `?moon=`, `?moonsize=`, `?meteors=`, `?sunpath=`, `?follow=0`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { EngineLoop } from '../../../src/index';
import { GamePipeline, GameSky, freeWorld } from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('sky-day-night', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const scene = new THREE.Scene();
// Eye height on a valley floor; the near plane keeps the post chain's sky test (depth ≥ 0.9995 ≈ 2000 × near) past
// the hills.
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.6, 3000);
camera.position.set(0, 1.7, 0);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  onFatal: (m) => {
    load.fail(m);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
await load.step('scene');
const sky = new GameSky(scene, pipeline, {
  hour: 17.75,
  // Reflections and the ambient fill come from the sky the viewer sees (sunset colours included).
  envSource: 'atmosphere',
  meteorRate: 10,
  contrails: { traffic: 30, humidity: 0.7 },
  lightning: { rate: 0 },
});

// ---- a valley: a meadow, a ring of low hills and a few trees for a horizon line
const groundMat = new THREE.MeshStandardNodeMaterial({ color: 0x55663f, roughness: 0.95 });
sky.clouds?.injectCloudShadows(groundMat);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const hillMat = new THREE.MeshStandardNodeMaterial({ color: 0x3f5134, roughness: 0.95 });
sky.clouds?.injectCloudShadows(hillMat);
const hills = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), hillMat, 18);
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const s3 = new THREE.Vector3();
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < hills.count; i++) {
  const a = (i / hills.count) * Math.PI * 2 + rnd() * 0.3;
  const r = 900 + rnd() * 700;
  v.set(Math.sin(a) * r, -4, -Math.cos(a) * r);
  s3.set(260 + rnd() * 320, 15 + rnd() * 35, 220 + rnd() * 260);
  q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * Math.PI);
  hills.setMatrixAt(i, m4.compose(v, q, s3));
}
hills.receiveShadow = true;
scene.add(hills);

const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x3b2a1e, roughness: 0.9 });
const leafMat = new THREE.MeshStandardNodeMaterial({ color: 0x2c4a26, roughness: 0.85 });
const TREES = 40;
const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.18, 0.26, 2.4, 7).translate(0, 1.2, 0), trunkMat, TREES);
const crowns = new THREE.InstancedMesh(new THREE.ConeGeometry(1.7, 6, 9).translate(0, 5, 0), leafMat, TREES);
for (let i = 0; i < TREES; i++) {
  const a = rnd() * Math.PI * 2;
  const r = 25 + Math.pow(rnd(), 0.7) * 160;
  const k = 0.7 + rnd() * 0.9;
  v.set(Math.sin(a) * r, 0, -Math.cos(a) * r);
  m4.compose(v, q.identity(), s3.set(k, k, k));
  trunks.setMatrixAt(i, m4);
  crowns.setMatrixAt(i, m4);
}
trunks.castShadow = crowns.castShadow = true;
trunks.receiveShadow = crowns.receiveShadow = true;
scene.add(trunks, crowns);

// ---- state the controls drive
const DEG = Math.PI / 180;
let playing = false;
let speed = 12; // game minutes per real second
let pitch = 15 * DEG;
let panning = true;
let followSun = true;
const MOON: Record<string, number | null> = { date: null, new: 0.02, crescent: 0.12, quarter: 0.25, gibbous: 0.38, full: 0.5 };

function setClouds(name: string): void {
  if (name === 'clear') {
    sky.setCloudType('Cumulus');
    sky.cloudCoverage = 0;
    sky.cloudLook = { ...sky.cloudLook, cirrus: 0, mid: null, cirrocumulus: 0, cirrostratus: 0 };
    sky.rain = 0;
  } else {
    sky.setCloudType(name);
  }
  sky.invalidateEnvironment();
}

function strike(): void {
  // Somewhere in front of the camera, 1.5–5.5 km out (past the hills, so they hide its foot).
  sky.lightning.strike(camera.position, { azimuth: yaw / DEG + (Math.random() - 0.5) * 50, distance: 1500 + Math.random() * 4000 });
}

function sendPlane(): void {
  sky.contrails.addAircraft(camera.position, { offset: 3000 + Math.random() * 14000, along: -0.35, heading: yaw / DEG + 60 + Math.random() * 60 });
}

function hhmm(h: number): string {
  const t = ((h % 24) + 24) % 24;
  const m = Math.floor(t * 60 + 0.5);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const PRESETS: [string, number][] = [['dawn', 5.95], ['noon', 12.5], ['sunset', 17.75], ['night', 22.5]];
const time = (hour: number) => () => { lab.set('hour', hour); };

const captureFrames=meter(pipeline);
const lab = createLab('sky-day-night', [
  {
    kind: 'buttons', label: 'Time of day',
    buttons: [
      { id: 'dawn', label: 'Dawn', hotkey: 'Digit1', onClick: time(5.95) },
      { id: 'noon', label: 'Noon', hotkey: 'Digit2', onClick: time(12.5) },
      { id: 'sunset', label: 'Sunset', hotkey: 'Digit3', onClick: time(17.75) },
      { id: 'night', label: 'Night', hotkey: 'Digit4', onClick: time(22.5) },
    ],
  },
  {
    kind: 'slider', id: 'hour', label: 'Hour', min: 0, max: 24, step: 0.05, value: 17.75,
    onInput: (h) => {
      sky.hour = h % 24;
      lab.setActiveButton(PRESETS.find(([, ph]) => Math.abs(ph - h) < 0.01)?.[0] ?? null);
    },
  },
  { kind: 'toggle', id: 'play', label: 'Time-lapse (Space)', value: false, hotkey: 'Space', onChange: (on) => { playing = on; } },
  { kind: 'slider', id: 'speed', label: 'Time-lapse speed', min: 1, max: 60, step: 1, value: 12, unit: ' min/s', onInput: (x) => { speed = x; } },
  { kind: 'section', label: 'Clouds & weather' },
  {
    // Volumetric on Medium and up; Phone draws flat clouds and Low none (the tier pills switch).
    kind: 'select', id: 'clouds', value: 'Fair-weather mix',
    label: pipeline.settings.clouds === 'volumetric' ? 'Clouds' : `Clouds (${pipeline.settings.clouds === 'off' ? 'off' : 'flat'} on this tier)`,
    options: [
      { value: 'clear', label: 'Clear sky' },
      { value: 'Fair-weather mix', label: 'Fair-weather mix' },
      { value: 'Cumulus', label: 'Cumulus' },
      { value: 'Cirrus', label: 'Cirrus' },
      { value: 'Altocumulus', label: 'Altocumulus' },
      { value: 'Stratocumulus', label: 'Stratocumulus' },
      { value: 'Cumulonimbus', label: 'Cumulonimbus (storm)' },
    ],
    onChange: setClouds,
  },
  { kind: 'toggle', id: 'storm', label: 'Lightning storm (8 strikes/min)', value: false, onChange: (on) => { sky.lightning.rate = on ? 8 : 0; } },
  { kind: 'buttons', buttons: [{ id: 'strike', label: '⚡ Strike lightning', hotkey: 'KeyL', onClick: strike }] },
  { kind: 'section', label: 'Contrails' },
  {
    kind: 'toggle', id: 'contrails', label: 'Air traffic (30 aircraft/h)', value: true,
    onChange: (on) => { sky.contrails.traffic = on ? 30 : 0; if (!on) sky.contrails.clear(); },
  },
  { kind: 'slider', id: 'humidity', label: 'Humidity at cruise height', min: 0, max: 1, step: 0.05, value: 0.7, onInput: (x) => { sky.contrails.humidity = x; } },
  { kind: 'buttons', buttons: [{ id: 'plane', label: '✈️ Send a plane over', hotkey: 'KeyP', onClick: sendPlane }] },
  { kind: 'section', label: 'Night sky' },
  { kind: 'toggle', id: 'stars', label: 'Stars & Milky Way', value: true, onChange: (on) => { sky.starBrightness = sky.milkyWay = sky.planetBrightness = on ? 1 : 0; } },
  { kind: 'slider', id: 'bortle', label: 'Light pollution (Bortle)', min: 1, max: 9, step: 0.5, value: 3, onInput: (x) => { sky.lightPollution = x; } },
  {
    kind: 'select', id: 'moon', label: 'Moon phase', value: 'date',
    options: [
      { value: 'date', label: 'Follow the date' },
      { value: 'new', label: 'New moon' },
      { value: 'crescent', label: 'Crescent' },
      { value: 'quarter', label: 'First quarter' },
      { value: 'gibbous', label: 'Waxing gibbous' },
      { value: 'full', label: 'Full moon' },
    ],
    onChange: (k) => { sky.moonPhase = MOON[k] ?? null; },
  },
  { kind: 'slider', id: 'moonsize', label: 'Moon size', min: 1, max: 4, step: 0.1, value: 2, unit: '×', onInput: (x) => { sky.moonScale = x; } },
  { kind: 'slider', id: 'meteors', label: 'Meteors (× real rate)', min: 0, max: 60, step: 1, value: 10, unit: '×', onInput: (x) => { sky.meteorRate = x; } },
  { kind: 'buttons', buttons: [{ id: 'fireball', label: '☄️ Fireball', hotkey: 'KeyF', onClick: () => { sky.spawnMeteor({ mag: -6 }); } }] },
  {
    kind: 'select', id: 'sunpath', label: 'Sun path', value: 'stylized',
    options: [
      { value: 'stylized', label: 'Stylized (up 6:00, down 18:00)' },
      { value: 'astronomical', label: 'Astronomical (the date, 40° N)' },
    ],
    onChange: (p) => { sky.sunPath = p as 'stylized' | 'astronomical'; sky.invalidateEnvironment(); },
  },
  { kind: 'section', label: 'Camera' },
  { kind: 'slider', id: 'look', label: 'Look up', min: 0, max: 80, step: 1, value: 15, unit: '°', onInput: (x) => { pitch = x * DEG; } },
  { kind: 'toggle', id: 'follow', label: 'Face the sun (south at night)', value: true, onChange: (on) => { followSun = on; } },
  { kind: 'toggle', id: 'pan', label: 'Slow pan', value: true, onChange: (on) => { panning = on; } },
], { tier: pipeline.tier });
lab.setBackend(pipeline.backendName);

// ---- camera: toward the sun while it is up or just down (the glow and the silver linings are on that side), south
// at night; a slow sway on top. Angles are azimuths, degrees clockwise from north (−z), as GameSky uses.
let yaw = 180 * DEG;
let centre = 180;
let panT = 0;
const sunAz = { azimuth: 0, elevation: 0 };
function targetAzimuth(): number {
  sky.sunAngles(sunAz);
  return followSun && sunAz.elevation > -7 ? sunAz.azimuth : 180;
}
function updateYaw(dt: number): void {
  const diff = ((targetAzimuth() - centre + 540) % 360) - 180;
  centre += diff * Math.min(1, dt * 0.8);
  if (panning) panT += dt;
  yaw = (centre + Math.sin(panT * 0.05) * 35) * DEG;
}
function aimCamera(): void {
  const cp = Math.cos(pitch);
  camera.lookAt(
    camera.position.x + Math.sin(yaw) * cp,
    camera.position.y + Math.sin(pitch),
    camera.position.z - Math.cos(yaw) * cp,
  );
}

// Seed a few trails so the first view has contrails, and compile everything (bolts, trails, meteors) up front.
for (let i = 0; i < 4; i++) {
  sky.contrails.addAircraft(camera.position, { offset: 4000 + i * 4000, along: -0.6 + i * 0.3, heading: 60 + i * 35 });
}
for (let i = 0; i < 90; i++) sky.contrails.update(1, camera.position);
aimCamera();
sky.update(camera.position, 0);
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, includeHidden: true });
lab.apply();
sky.update(camera.position, 0); // the URL's hour: start already facing its sun
centre = targetAzimuth();

let frames = 0;
let sinceUrl = 0;
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    if (playing) {
      sky.hour = (sky.hour + (dt * speed) / 60) % 24;
      // Keep the slider (and the URL) in step, a couple of times a second.
      sinceUrl += dt;
      if (sinceUrl > 0.5) {
        sinceUrl = 0;
        const h = sky.hour;
        lab.set('hour', Math.round(h * 20) / 20);
        sky.hour = h; // the slider shows 3-minute steps; the clock keeps its own
      }
    }
    updateYaw(dt);
    aimCamera();
    sky.update(camera.position, dt);
    pipeline.render(dt);
    frames++;
    if (frames === 1 || frames % 10 === 0) {
      const st = pipeline.stats;
      lab.setStats(`${hhmm(sky.hour)} · ${sky.moonPhaseName.toLowerCase()} moon · ${(1000 / emaMs).toFixed(0)} fps · ${st.draws} draws`);
    }
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline, sky, lab, freeWorld, loop,
  stats: () => ({
    frames, ...pipeline.stats, hour: sky.hour, night: sky.night, moon: sky.moonPhaseName,
    contrails: sky.contrails.trails.length, lightningFlash: sky.lightningFlash,
  }),
};
