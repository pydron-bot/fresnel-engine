import { SIZE, heightAt, createValley } from './terrain';
/**
 * Fresnel Engine — Cloud Lab: fly anywhere (ground, under the deck, through it, above it) and tune the volumetric
 * clouds live: look (presets, coverage, type, density, silver lining, cirrus, altitude, wind, time of day, rain) and
 * the 6.12 cost controls (4×4 ray amortisation, sun light map, distance LOD, sky mask), with a GPU timer that runs the
 * cloud passes back to back and compares the 6.11 path with the 6.12 one at the current view.
 *
 * Controls: click the view for mouse look (Esc releases), WASD / arrows move, Space / E up, Q / C down, Shift ×5,
 * wheel = speed. Touch: drag on the left half to move, right half to look, ▲▼ to climb / descend.
 * Photo matches: `?photo=highway` holds the shot, `?scene=highway` starts Observe there.
 * URL switches: `?backend=webgl`, `?tier=…`, `?hour=7.5`, `?at=ground|below|inside|above`, `?quality=classic`,
 * `?tour=1` (scripted flight up through the deck), `?panel=0`, 6.25: `?probes=0` (sky irradiance probes off),
 * `?farfog=0` (far fog off).
 */
import * as THREE from 'three/webgpu';
import { ENGINE_VERSION, GREAT_COMETS, suspendWhenHidden, WeatherSound, WeatherSystem } from '../../src/index';
import { createHighway, lastLight } from './highway';
import { createObserver } from './observe';
import {
  CLOUD_TYPES, CLOUD_QUALITY_CLASSIC, CloudSheet, GpuTimer, CLOUD_QUALITY_DEFAULT, GamePipeline, GameSky, StormFront, type CloudShape, type FormationQuality,
  type CloudQuality, type CloudSystem, type FarFogNode, type VolumetricCloudsNode,
} from '../../src/webgpu';
import type { CachedSkyClouds, CachedSkyOptions } from '../../src/webgpu/sky/cachedSkyClouds';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 60000);

const pipeline = await GamePipeline.create(scene, camera, {
  // Live GPU pass times for the stats readout (`?gputime=0` turns the timestamp queries off).
  renderer: { trackTimestamp: params.get('gputime') !== '0' },
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
// The IBL (so the sea's and glossy reflections) is baked from the real sky and clouds (6.14 envSource).
const sky = new GameSky(scene, pipeline, {
  hour: Number(params.get('hour') ?? 15.5), envSource: params.get('env') === 'analytic' ? 'analytic' : 'atmosphere',
  // 6.16 night sky: `?date=2026-08-12`, `?lat=-33`, `?sunpath=astro`, `?moonphase=0.5`, `?moonscale=2`.
  ...(params.get('date') ? { date: params.get('date')! } : {}),
  latitude: Number(params.get('lat') ?? 40),
  sunPath: params.get('sunpath') === 'astro' ? 'astronomical' : 'stylized',
  moonScale: Number(params.get('moonscale') ?? 1),
  lightPollution: Number(params.get('bortle') ?? 3),
  // 6.19: `?meteors=30` (× the real rates; the lab defaults to 20 so a dark night shows some), `?eclipse=solar|lunar`
  // with `&progress=0` (−1 … 1) to hold a made-up eclipse.
  meteorRate: Number(params.get('meteors') ?? 20),
  // 6.19: `?contrails=30` (aircraft an hour) and `?humidity=0.8` (0 short-lived … 1 persistent, spreading).
  contrails: { traffic: Number(params.get('contrails') ?? 12), humidity: Number(params.get('humidity') ?? 0.55) },
  ...(params.get('seed') ? { meteorSeed: Number(params.get('seed')) } : {}),
});
if (params.has('moonphase')) sky.moonPhase = Number(params.get('moonphase'));
if (params.get('eclipse') === 'solar' || params.get('eclipse') === 'lunar') {
  sky.eclipseOverride = { kind: params.get('eclipse') as 'solar' | 'lunar', progress: Number(params.get('progress') ?? 0) };
}
const cs = sky.cloudSystem as CloudSystem;
type CloudRenderMode = 'painted' | 'painted-rich' | 'cached3d' | 'volumetric';
const canLoadCached3d = pipeline.isWebGPU && !['phone', 'low'].includes(pipeline.tier);
const reqCloudMode = (params.get('clouds') ?? '') as CloudRenderMode | '';
let cloudMode: CloudRenderMode =
  reqCloudMode === 'painted' || reqCloudMode === 'painted-rich' || reqCloudMode === 'volumetric' || reqCloudMode === 'cached3d'
    ? (reqCloudMode === 'cached3d' && !canLoadCached3d ? 'painted' : reqCloudMode)
    : (canLoadCached3d ? 'volumetric' : 'painted');
const savedVolQuality: CloudQuality = { ...CLOUD_QUALITY_DEFAULT };
let sheetBasic: CloudSheet | null = null;
let sheetRich: CloudSheet | null = null;
let cachedSky: CachedSkyClouds | null = null;
let cachedSkyPromise: Promise<CachedSkyClouds | null> | null = null;
let cachedSkyLoadErr = '';
const cachedSkyOpts: CachedSkyOptions = {
  ...(params.has('skyW') ? { width: Number(params.get('skyW')) } : {}),
  ...(params.has('skyH') ? { height: Number(params.get('skyH')) } : {}),
  ...(params.has('strips') ? { strips: Number(params.get('strips')) } : {}),
  ...(params.has('lowSteps') ? { lowSteps: Number(params.get('lowSteps')) } : {}),
  ...(params.has('midSteps') ? { midSteps: Number(params.get('midSteps')) } : {}),
  ...(params.has('lightTaps') ? { lightTaps: Number(params.get('lightTaps')) } : {}),
  ...(params.has('balance') ? { balanceStrips: params.get('balance') !== '0' } : {}),
};
const sheetSunColor = new THREE.Color(1, 1, 1);
const sheetLightDir = new THREE.Vector3(0, 1, 0);
const sheetMoonCol = new THREE.Color(0.32, 0.42, 0.65);

function ensurePaintedSheet(kind: 'painted' | 'painted-rich'): CloudSheet {
  if (kind === 'painted') {
    if (!sheetBasic) {
      sheetBasic = new CloudSheet({ radius: 45000, coverage: state.coverage, shading: 'default' });
      scene.add(sheetBasic.mesh);
    }
    return sheetBasic;
  }
  if (!sheetRich) {
    sheetRich = new CloudSheet({ radius: 45000, coverage: state.coverage, shading: 'rich' });
    scene.add(sheetRich.mesh);
  }
  return sheetRich;
}

async function ensureCachedSky(): Promise<CachedSkyClouds | null> {
  if (!canLoadCached3d) return null;
  if (cachedSky) return cachedSky;
  if (!cachedSkyPromise) {
    cachedSkyPromise = import('../../src/webgpu/sky/cachedSkyClouds')
      .then((mod) => {
        const inst = new mod.CachedSkyClouds(cs, cachedSkyOpts);
        scene.add(inst.mesh);
        cachedSky = inst;
        inst.mesh.visible = cloudMode === 'cached3d';
        return inst;
      })
      .catch((err) => {
        cachedSkyLoadErr = String(err);
        cachedSkyPromise = null;
        return null;
      });
  }
  return cachedSkyPromise;
}

async function setCloudMode(mode: CloudRenderMode): Promise<void> {
  const next: CloudRenderMode = mode === 'cached3d' && !canLoadCached3d ? 'painted' : mode;
  cloudMode = next;
  if (sheetBasic) sheetBasic.mesh.visible = false;
  if (sheetRich) sheetRich.mesh.visible = false;
  if (cachedSky) cachedSky.mesh.visible = false;
  if (next === 'volumetric') {
    sky.externalClouds = false;
    Object.assign(cs.quality, savedVolQuality);
    if (pipeline.settings.clouds !== 'volumetric') pipeline.set('clouds', 'volumetric');
  } else {
    sky.externalClouds = next === 'cached3d';
    if (pipeline.settings.clouds !== 'off') pipeline.set('clouds', 'off');
    if (next === 'painted' || next === 'painted-rich') {
      cs.quality.lightMap = false;
      cs.quality.skip = false;
      cs.quality.skyProbes = false;
      ensurePaintedSheet(next).mesh.visible = true;
    } else if (next === 'cached3d') {
      // Keep shadowRT, lightMap (far mountain shadows past ±450 m), and skyProbes live; skip SDF (unused by cachedSky).
      cs.quality.lightMap = true;
      cs.quality.skip = false;
      cs.quality.skyProbes = true;
      const inst = await ensureCachedSky();
      if (inst && cloudMode === 'cached3d') {
        inst.mesh.visible = true;
        inst.invalidate();
      }
    }
  }
  refreshAll();
}

if (cloudMode === 'volumetric') {
  if (pipeline.settings.clouds !== 'volumetric') pipeline.set('clouds', 'volumetric');
} else {
  if (pipeline.settings.clouds !== 'off') pipeline.set('clouds', 'off');
}
if (params.get('quality') === 'classic') {
  Object.assign(cs.quality, CLOUD_QUALITY_CLASSIC);
  Object.assign(savedVolQuality, CLOUD_QUALITY_CLASSIC);
}
if (params.get('probes') === '0') {
  cs.quality.skyProbes = false;
  savedVolQuality.skyProbes = false;
}
if (params.get('farfog') === '0') pipeline.set('farFog', false);

// ---------------------------------------------------------------- terrain: a valley ringed by mountains (32 km)

/** The terrain, lake and towers: hidden for open-sea scenes (the valley's ridges ring every horizon, ≥ 3.7° from any sea spot). */
const land = createValley(sky);
scene.add(land);
/** Ground height (m) at x, z, or -Infinity with the land hidden. */
function groundAt(x: number, z: number): number {
  return land.visible ? heightAt(x, z) : -Infinity;
}

// ---------------------------------------------------------------- optional sea (floods the valley: the peaks become islands)
const SEA_LEVEL = 120;
// Rough enough to blur the IBL's cube texels: a flat mirror at grazing angles showed the reflected clouds as blocks.
const seaMat = new THREE.MeshPhysicalNodeMaterial({ color: 0x0b2230, roughness: 0.14, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 });
const sea = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000), seaMat);
sea.rotation.x = -Math.PI / 2;
sea.position.y = SEA_LEVEL;
sea.receiveShadow = true;
sea.visible = params.get('sea') === '1';
scene.add(sea);
/**
 * How much of the sun clears the ridges as seen from the camera (0 behind them, 1 clear). The shadow map reaches only
 * a few km, so a low sun behind the peaks 9 km out still lit the sea: a bright glitter streak under a hidden sun.
 */
const ridgeRay = new THREE.Vector3();
function sunOverRidges(): number {
  ridgeRay.copy(sky.sun.position).sub(sky.sun.target.position).normalize();
  const sunEl = Math.asin(THREE.MathUtils.clamp(ridgeRay.y, -1, 1));
  if (sunEl > 0.3) return 1; // above the highest ridge from anywhere in the valley (~14°)
  const h = Math.hypot(ridgeRay.x, ridgeRay.z);
  if (h < 1e-4) return 1;
  const dx = ridgeRay.x / h, dz = ridgeRay.z / h, x0 = camera.position.x, z0 = camera.position.z, y0 = camera.position.y;
  let ridge = -Math.PI / 2;
  for (let d = 40; d < 24000; d *= 1.09) ridge = Math.max(ridge, Math.atan2(floorAt(x0 + dx * d, z0 + dz * d) - y0, d));
  return THREE.MathUtils.smoothstep(sunEl - ridge, -0.004, 0.006);
}
/** Ground height for the camera: the terrain, or the sea surface when it is up. */
function floorAt(x: number, z: number): number {
  return Math.max(groundAt(x, z), sea.visible ? SEA_LEVEL : land.visible ? -Infinity : 0);
}
{

  // A few landmarks for scale near the start.
  const towerMat = new THREE.MeshStandardNodeMaterial({ color: 0xd9d4c7, roughness: 0.7 });
  for (let i = 0; i < 5; i++) {
    const x = -300 + i * 160, z = -250 - (i % 2) * 140;
    const h = 40 + i * 18;
    const m = new THREE.Mesh(new THREE.BoxGeometry(24, h, 24), towerMat);
    m.position.set(x, heightAt(x, z) + h / 2 - 2, z);
    m.castShadow = m.receiveShadow = true;
    land.add(m);
  }
}

// ---------------------------------------------------------------- flight

const look = { yaw: Math.PI * 0.85, pitch: 0.28 };
let speed = 60;
let syncSpeed = (): void => {};
// Stats: `?stats=1|0`; otherwise shown on desktop, hidden on phones (they cover too much of a small screen).
const smallTouch = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 700;
const highwayLink = params.get('photo') === 'highway';
let statsOn = params.has('stats') ? params.get('stats') !== '0' : !smallTouch && !highwayLink;
const keys = new Set<string>();
const SPOTS: Record<string, { alt: number; pitch: number }> = {
  driver: { alt: -3, pitch: 0.14 },
  ground: { alt: 0, pitch: 0.28 },
  below: { alt: 900, pitch: 0.18 },
  inside: { alt: -1, pitch: 0.02 },
  above: { alt: -2, pitch: -0.12 },
  down: { alt: 700, pitch: -1.05 },
};
function goTo(name: string): void {
  const s = SPOTS[name] ?? SPOTS.ground;
  const base = cs.uniforms.baseAlt.value as number, top = cs.uniforms.topAlt.value as number;
  const x = camera.position.x, z = camera.position.z;
  const lowT = cs.uniforms.lowT.value as number;
  const floor = floorAt(x, z);
  const ground = floor + 30;
  // Never under the hills: out over the ridges (up to ~2300 m) a fixed 900 m, or a low deck's base or top, is
  // inside the mountain, and the floor clamp in fly() then pins the camera 2 m above a steep slope.
  const alt = s.alt === -3 ? floor + 2.2 : Math.max(ground, s.alt === 0 ? ground : s.alt === -1 ? base + lowT * 0.4 : s.alt === -2 ? top + 900 : s.alt);
  camera.position.set(x, alt, z);
  look.pitch = s.pitch;
  speed = name === 'ground' || name === 'driver' ? 40 : 250;
  syncSpeed();
}
camera.position.set(0, heightAt(0, 0) + 30, 0);
if (params.get('at')) goTo(params.get('at')!);

addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  keys.add(e.code);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
const canvas = pipeline.renderer.domElement;
let sunDragging = false;
canvas.addEventListener('pointerdown', (e) => {
  if (!dragSun) return;
  sunDragging = true;
  sunToPointer(e.clientX, e.clientY);
});
addEventListener('pointermove', (e) => { if (dragSun && sunDragging) sunToPointer(e.clientX, e.clientY); });
addEventListener('pointerup', () => { sunDragging = false; });
canvas.addEventListener('click', () => {
  if (!dragSun && !document.body.classList.contains('touch')) canvas.requestPointerLock?.();
});
addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  look.yaw -= e.movementX * 0.0022;
  look.pitch = THREE.MathUtils.clamp(look.pitch - e.movementY * 0.0022, -1.5, 1.5);
});
addEventListener('wheel', (e) => {
  if ((e.target as HTMLElement)?.closest?.('#panel')) return;
  speed = THREE.MathUtils.clamp(speed * (e.deltaY < 0 ? 1.2 : 1 / 1.2), 5, 3000);
  syncSpeed();
}, { passive: true });

// Touch: left half moves, right half looks, ▲▼ climb / descend.
const touchMove = { x: 0, y: 0 };
let touchVert = 0;
{
  const pad = document.getElementById('touch')!;
  const active = new Map<number, { x: number; y: number; side: 'move' | 'look' }>();
  addEventListener('touchstart', () => document.body.classList.add('touch'), { once: true, passive: true });
  pad.addEventListener('pointerdown', (e) => {
    if (dragSun) { sunDragging = true; sunToPointer(e.clientX, e.clientY); return; }
    active.set(e.pointerId, { x: e.clientX, y: e.clientY, side: e.clientX < innerWidth / 2 ? 'move' : 'look' });
    pad.setPointerCapture(e.pointerId);
  });
  pad.addEventListener('pointermove', (e) => {
    const a = active.get(e.pointerId);
    if (!a) return;
    if (a.side === 'look') {
      look.yaw -= (e.clientX - a.x) * 0.005;
      look.pitch = THREE.MathUtils.clamp(look.pitch - (e.clientY - a.y) * 0.005, -1.5, 1.5);
      a.x = e.clientX;
      a.y = e.clientY;
    } else {
      touchMove.x = THREE.MathUtils.clamp((e.clientX - a.x) / 60, -1, 1);
      touchMove.y = THREE.MathUtils.clamp((a.y - e.clientY) / 60, -1, 1);
    }
  });
  const end = (e: PointerEvent) => {
    if (active.get(e.pointerId)?.side === 'move') touchMove.x = touchMove.y = 0;
    active.delete(e.pointerId);
  };
  pad.addEventListener('pointerup', end);
  pad.addEventListener('pointercancel', end);
  const hold = (id: string, v: number) => {
    const b = document.getElementById(id)!;
    b.addEventListener('pointerdown', (e) => { e.stopPropagation(); touchVert = v; });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { touchVert = 0; });
  };
  hold('tUp', 1);
  hold('tDown', -1);
}

const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
let tour = params.get('tour') === '1';
let tourT = 0;
function fly(dt: number): void {
  if (tour) {
    // Scripted: cruise over the valley, climb through the deck, level off above it, then sink back down. Loops.
    tourT += dt;
    const base = cs.uniforms.baseAlt.value as number, top = cs.uniforms.topAlt.value as number;
    const cycle = 90, k = (tourT % cycle) / cycle;
    const climb = THREE.MathUtils.smoothstep(k, 0.1, 0.45) - THREE.MathUtils.smoothstep(k, 0.7, 0.95);
    const alt = THREE.MathUtils.lerp(floorAt(camera.position.x, camera.position.z) + 120, top + 700, climb);
    look.yaw += dt * 0.05;
    look.pitch = THREE.MathUtils.lerp(look.pitch, alt > camera.position.y + 5 ? 0.22 : alt < camera.position.y - 5 ? -0.2 : 0.05, dt);
    fwd.set(-Math.sin(look.yaw), 0, -Math.cos(look.yaw));
    camera.position.addScaledVector(fwd, 220 * dt);
    camera.position.y = THREE.MathUtils.lerp(camera.position.y, alt, Math.min(1, dt * 0.6));
    void base;
  } else {
    fwd.set(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
    right.set(Math.cos(look.yaw), 0, -Math.sin(look.yaw));
    move.set(0, 0, 0);
    const k = (c: string) => (keys.has(c) ? 1 : 0);
    const f = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown') + touchMove.y;
    const s = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft') + touchMove.x;
    const v = k('Space') + k('KeyE') - k('KeyQ') - k('KeyC') + touchVert;
    move.addScaledVector(fwd, f).addScaledVector(right, s);
    move.y += v;
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 5 : 1;
    camera.position.addScaledVector(move, speed * boost * dt);
  }
  // Stay inside the terrain's square and above the ground.
  const lim = SIZE * 0.48;
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -lim, lim);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -lim, lim);
  camera.position.y = Math.min(Math.max(camera.position.y, floorAt(camera.position.x, camera.position.z) + 2), 14000);
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  // The post chain treats depth ≥ 0.9995 as sky (≈ 2000 × near with a standard depth buffer): scale the near plane
  // with height above the ground so the 30 km view's mountains stay "scene", not sky.
  const agl = camera.position.y - floorAt(camera.position.x, camera.position.z);
  const near = THREE.MathUtils.clamp(agl * 0.25, 2, 40);
  if (Math.abs(near - camera.near) > 0.05 * camera.near) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- options panel

let selectedPhoto = '';
const highwayName = 'Highway, last light';
const state = {
  preset: '', depth: undefined as number | undefined, midDepth: undefined as number | undefined, coverage: 0.5, type: 0.7, density: 1.15, silver: 1.35, altitude: 1300, scale: 6400, detail: 1,
  towering: 0, towerTop: 10500,
  midOn: false, midCoverage: 0.4, midType: 0.3, midDensity: 1, midAltitude: 4300, midScale: 2400, midDetail: 1,
  cirrus: 0.5, cirrocumulus: 0, cirrostratus: 0,
  wind: 1, hour: sky.hour, rain: 0, snow: 0, haze: 0.5, timeScale: Number(params.get('clockScale') ?? 0),
  turnSpeed: params.get('turn') === '1' ? 0.45 : 0,
  sunFollow: true, sunAz: 0, sunEl: 30,
  phase: 'Horizon (Nubis)', noise: 'Alligator (Nubis³)',
};
/** Load a cloud genus into the panel state. */
function loadType(name: string): void {
  const t = CLOUD_TYPES[name];
  if (!t) return;
  const l = t.low, m = t.mid;
  Object.assign(state, {
    preset: name, depth: l.depth, midDepth: m?.depth, coverage: l.coverage, type: l.type, density: l.density ?? 1.15, altitude: l.altitude ?? 1300,
    scale: l.scale ?? 6400, detail: l.detail ?? 1, towering: l.towering ?? 0, towerTop: l.towerTop ?? 10500,
    midOn: !!m, cirrus: t.cirrus, cirrocumulus: t.cirrocumulus, cirrostratus: t.cirrostratus, silver: t.silver, rain: t.rain,
  });
  if (m) {
    Object.assign(state, {
      midCoverage: m.coverage, midType: m.type, midDensity: m.density ?? 1, midAltitude: m.altitude ?? 4300,
      midScale: m.scale ?? 2400, midDetail: m.detail ?? 1,
    });
  }
}
loadType(params.get('type') ?? 'Fair-weather mix');
if (params.get('clear') === '1') Object.assign(state, { preset: '', coverage: 0, towering: 0, rain: 0, midOn: false, cirrus: 0, cirrocumulus: 0, cirrostratus: 0 });
// The local bank uses the same seed and clock as the generator. Keep the distant
// deck above it so both remain visible throughout a flight across the valley.
const storm = (params.get('storm') === '1' || params.get('tornado') === '1') && params.get('clear') !== '1' ? valleyStorm() : null;
function valleyStorm(): StormFront {
  const read = (key: string, fallback: number, max: number) => {
    const raw = params.get(key);
    return raw && Number.isFinite(+raw) ? THREE.MathUtils.clamp(+raw, 0, max) : fallback;
  };
  const shape = params.get('shape') ?? '', quality = params.get('quality') ?? '';
  const front = new StormFront({
    seed: read('seed', 18, 4294967295),
    shape: ['anvil','cumulus','lenticular','supercell'].includes(shape) ? shape as CloudShape : 'anvil',
    quality: ['phone','balanced','fine'].includes(quality) ? quality as FormationQuality :
      ['phone','low'].includes(pipeline.tier) ? 'phone' : 'balanced',
  });
  sky.setStormFront(front);
  front.tornado.enabled = params.get('event') === 'tornado' || params.get('tornado') === '1';
  front.tornado.persistent = true;
  front.snowFraction = params.get('event') === 'snow' || params.get('snow') === '1' ? 1 : 0;
  front.adaptive = params.get('adaptive') !== '0';
  front.time = read('time', 0, 100000);
  front.autoAdvance = params.get('pause') !== '1';
  front.humidity = read('humidity', .8, 1);
  front.wind = read('wind', 1, 3);
  front.precipitation = read('rain', 1, 1);
  front.lightning = params.get('lightning') === '1' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  front.advance(0);
  const light = params.get('light');
  const [sunAz, sunEl] = light === 'day' ? [115,43] : light === 'rim' ? [-15,16] : light === 'dusk' ? [37,1] : [47,8];
  if (!params.has('type')) Object.assign(state, {preset:'', altitude:6400, depth:1400, coverage:.12,
    midOn:false, towering:0, cirrus:.12, cirrocumulus:0, cirrostratus:0, rain:0});
  Object.assign(state,{sunFollow:false,sunAz,sunEl,wind:front.wind,haze:.2});
  pipeline.set('toneMap','ACES');
  pipeline.setExposure(.74);
  return front;
}
function stormView(under: boolean): void {
  if (!storm) return;
  tour = false;
  const wet = storm.cells.reduce((a,b) => a.rain > b.rain ? a : b);
  const x = under ? storm.center.x + storm.controls.size.value * wet.rainX : 0;
  const z = under ? storm.center.z + storm.controls.size.value * wet.rainZ : 7700;
  camera.position.set(x, Math.max(floorAt(x,z)+(under ? 5 : 300), under ? 0 : 1100), z);
  look.yaw = 0;
  look.pitch = under ? .93 : .26;
  speed = 260;
  syncSpeed();
}
function funnelView(): void {
  if (!storm) return;
  tour = false;
  storm.tornado.enabled = true;
  storm.advance(0);
  const {x,z,radius} = storm.tornado;
  const eyeZ=z+Math.max(600,radius*13);
  camera.position.set(x,Math.max(180,floorAt(x,eyeZ)+35),eyeZ);
  look.yaw = 0;
  look.pitch = .34;
  speed = 200;
  syncSpeed();
}
if (storm) {
  if (params.get('at')==='funnel') funnelView();
  else if (!params.has('at') || params.get('at') === 'rain') stormView(params.get('at') === 'rain');
  else look.yaw = 0;
  const back = document.querySelector<HTMLAnchorElement>('#bar a[href*="formations"]')!;
  back.href = './formations.html' + location.search;
  back.onclick = () => {
    const q = new URLSearchParams(location.search);
    q.set('storm','1');
    q.set('event',storm.tornado.enabled?'tornado':storm.snowFraction?'snow':'rain');
    q.delete('tornado');
    q.delete('snow');
    q.set('time',storm.time.toFixed(2));
    q.set('wind',String(storm.wind));
    q.set('lightning',storm.lightning?'1':'0');
    q.set('pause',storm.autoAdvance?'0':'1');
    back.search = q.toString();
  };
}
function applyLook(): void {
  if (storm) storm.wind = state.wind;
  sky.cloudCoverage = state.coverage;
  sky.cloudLook = {
    cloudbow: selectedPhoto === highwayName ? 0 : 1,
    type: state.type, depth: state.depth, density: state.density, silver: state.silver, cirrus: state.cirrus, altitude: state.altitude,
    phase: state.phase, noise: state.noise, scale: state.scale, detail: state.detail,
    towering: state.towering, towerTop: state.towerTop,
    mid: state.midOn ? {
      coverage: state.midCoverage, depth: state.midDepth, type: state.midType, density: state.midDensity, altitude: state.midAltitude,
      scale: state.midScale, detail: state.midDetail,
    } : null,
    cirrocumulus: state.cirrocumulus, cirrostratus: state.cirrostratus,
  };
  sky.wind = state.wind;
  sky.rain = state.rain;
  sky.snow = state.snow;
  sky.hour = state.hour;
  sky.sunOverride = state.sunFollow ? null : { azimuth: state.sunAz, elevation: state.sunEl };
  // Re-bake the reflections when the look changes (throttled: a slider drag fires many inputs).
  if (!envPending) {
    envPending = true;
    setTimeout(() => { envPending = false; sky.invalidateEnvironment(); }, 250);
  }
}
var envPending = false; // eslint-disable-line no-var
applyLook();
function applyMood(mood: string): void {
  if (mood === 'noon') {
    loadType('Fair-weather mix');
    Object.assign(state, { hour: 12.5, rain: 0, snow: 0, wind: 1, haze: 0.45, sunFollow: true });
    look.yaw = Math.PI * 0.85;
    goTo('driver');
  } else if (mood === 'sunset') {
    loadType('Fair-weather mix');
    Object.assign(state, { coverage: 0.56, midCoverage: 0.44, cirrus: 0.72, rain: 0, snow: 0, wind: 1, haze: 0.55, sunFollow: false, sunAz: 255, sunEl: 4.5 });
    goTo('driver');
    look.yaw = -THREE.MathUtils.degToRad(242);
  } else if (mood === 'night') {
    loadType('Fair-weather mix');
    sky.moonPhase = 0.5;
    Object.assign(state, { hour: 23.2, rain: 0, snow: 0, wind: 1, haze: 0.35, sunFollow: true });
    applyLook();
    goTo('driver');
    lookAtMoon();
    look.pitch = THREE.MathUtils.clamp(Math.asin(sky.moonDir.y) - 0.14, 0.12, 0.65);
  } else if (mood === 'storm') {
    loadType('Cumulonimbus');
    Object.assign(state, { hour: 15.0, coverage: 0.84, type: 0.86, density: 1.9, towering: 1, rain: 0.9, snow: 0, wind: 2.0, haze: 0.7, sunFollow: true });
    look.yaw = Math.PI * 0.85;
    goTo('driver');
  }
  applyLook();
  cachedSky?.invalidate();
}
if (params.get('mood')) applyMood(params.get('mood')!);

const panel = document.getElementById('panel')!;
if (params.get('panel') === '0' || innerWidth < 640 || (highwayLink && !params.has('panel'))) panel.classList.add('hidden');
document.getElementById('togglePanel')!.onclick = () => panel.classList.toggle('hidden');
const refreshers: (() => void)[] = [];
function h3(t: string): void { panel.insertAdjacentHTML('beforeend', `<h3>${t}</h3>`); }
function slider(label: string, key: keyof typeof state, min: number, max: number, step: number, fmt = (v: number) => v.toFixed(2), before?: () => void): void {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
  const input = row.querySelector('input')!, out = row.querySelector('output')!;
  const sync = () => { input.value = String(state[key]); out.textContent = fmt(state[key] as number); };
  input.oninput = () => { before?.(); (state[key] as number) = Number(input.value); out.textContent = fmt(Number(input.value)); applyLook(); refreshAll(); };
  refreshers.push(sync);
  sync();
  panel.appendChild(row);
}
function select(label: string, options: string[], get: () => string, set: (v: string) => void): void {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<label>${label}</label><select>${options.map((o) => `<option>${o}</option>`).join('')}</select>`;
  const sel = row.querySelector('select')!;
  sel.setAttribute('aria-label', label);
  sel.onchange = () => { set(sel.value); refreshAll(); };
  refreshers.push(() => { sel.value = get(); });
  panel.appendChild(row);
}
function check(label: string, hint: string, get: () => boolean, set: (v: boolean) => void): void {
  const row = document.createElement('label');
  row.className = 'check';
  row.innerHTML = `<input type="checkbox"><span>${label} <small>${hint}</small></span>`;
  const box = row.querySelector('input')!;
  box.onchange = () => { set(box.checked); refreshAll(); };
  refreshers.push(() => { box.checked = get(); });
  panel.appendChild(row);
}
function buttons(items: [string, () => void, (() => boolean)?][]): HTMLButtonElement[] {
  const div = document.createElement('div');
  div.className = 'btns';
  const out: HTMLButtonElement[] = [];
  for (const [label, fn, on] of items) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = () => { fn(); refreshAll(); };
    if (on) refreshers.push(() => b.classList.toggle('on', on()));
    div.appendChild(b);
    out.push(b);
  }
  panel.appendChild(div);
  return out;
}
function refreshAll(): void { for (const r of refreshers) r(); }

let dragSun = false;
/** Pin the sun where it is now (or release it back to the time of day). */
function pinSun(pin: boolean): void {
  if (pin && state.sunFollow) {
    const a = sky.sunAngles();
    state.sunAz = a.azimuth;
    state.sunEl = a.elevation;
  }
  state.sunFollow = !pin;
  state.timeScale = pin ? 0 : state.timeScale;
  applyLook();
}
function setSun(az: number, el: number): void {
  state.sunFollow = false;
  state.timeScale = 0;
  state.sunAz = az;
  state.sunEl = el;
  applyLook();
}
function lookAtSun(): void {
  sky.update(camera.position, 0);
  const d = sky.sunDir;
  tour = false;
  look.yaw = Math.atan2(-d.x, -d.z);
  look.pitch = THREE.MathUtils.clamp(Math.asin(d.y) * 0.6, -0.3, 1.2);
}
/** Put the sun in the view direction under client point (x, y). */
const sunRay = new THREE.Vector3();
function sunToPointer(x: number, y: number): void {
  sunRay.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1, 0.5).unproject(camera).sub(camera.position).normalize();
  setSun((THREE.MathUtils.radToDeg(Math.atan2(sunRay.x, -sunRay.z)) + 360) % 360, THREE.MathUtils.radToDeg(Math.asin(Math.max(-0.33, sunRay.y))));
  refreshAll();
}

// ---------------------------------------------------------------- photo match: Derek's sunset references as scenes
let highway: THREE.Group | undefined;
interface PhotoScene {
  type: string; look?: Partial<typeof state>; sunAz: number; sunEl: number; sea: boolean;
  /** Camera: metres above the floor at (x, z), heading relative to the sun (deg, 0 = facing it), pitch (rad). */
  x: number; z: number; agl: number; turn: number; pitch: number; fov?: number; haze?: number;
  /** Camera exposure (photos expose for the bright sky; default 0.55). */
  exposure?: number;
  /** Aerosol (haze) × Mie: the glow round a low sun (default 1). */
  aerosol?: number;
  /** Show the terrain (default true); false for an open-sea horizon. */
  land?: boolean;
  /** God-ray strength (× the engine's; default 1). */
  rays?: number;
  /** God-ray source falloff round the sun (engine default 28; lower lets cloud gaps further out cast shafts). */
  spread?: number;
  /** Colour grade (default 'vivid'): 'warm' stands in for smoke, which the sky model doesn't redden. */
  grade?: string;
}
const PHOTO_SCENES: Record<string, PhotoScene> = {
  [highwayName]: {
    type: 'Stratocumulus', land: false, sea: false,
    look: {
      coverage: 0.72, type: 0.38, altitude: 1220, depth: 1650, scale: 4500, density: 2, detail: 1.05,
      midOn: true, midCoverage: 0.69, midDensity: 1.35, midScale: 5500, midAltitude: 3100, midType: 0.5, midDetail: 1.2,
      wind: 0.5, snow: 0, cirrus: 0, phase: 'Horizon (Nubis)', noise: 'Alligator (Nubis³)',
    },
    sunAz: 90, sunEl: 9.5, turn: 207, x: 5300, z: -300, agl: 2, pitch: 0.397, fov: 60,
    haze: 0.24, exposure: 0.4, rays: 0, grade: 'off',
  },
  'Desert altocumulus on fire': { type: 'Altocumulus', look: { midCoverage: 0.78, midScale: 1700, midDetail: 1.2, midAltitude: 3800, cirrus: 0.2 },
    sunAz: 260, sunEl: -0.8, sea: false, x: -5200, z: 2400, agl: 30, turn: 0, pitch: 0.42, fov: 70 },
  'Beach, sun on the horizon': { type: 'Fair-weather mix', look: { coverage: 0.42, midCoverage: 0.3, cirrus: 0.4, silver: 1.8 },
    sunAz: 250, sunEl: 1.2, sea: true, x: 0, z: 0, agl: 3, turn: 0, pitch: 0.18, fov: 75 },
  'Pink overcast over the sea': { type: 'Approaching front', look: { coverage: 0.7, midCoverage: 0.85 },
    sunAz: 250, sunEl: -1.4, sea: true, x: 0, z: 0, agl: 25, turn: -35, pitch: 0.08, fov: 60 },
  'Pink mackerel sky, beach': { type: 'Cirrocumulus', look: { cirrocumulus: 0.95, cirrus: 0.5, midOn: true, midCoverage: 0.35, midScale: 1500, midAltitude: 4500, midDensity: 0.6 },
    sunAz: 250, sunEl: 0.4, sea: true, x: 0, z: 0, agl: 2, turn: 0, pitch: 0.2, fov: 70 },
  'Cove, cirrus streaks at sunset': { type: 'Cirrus', look: { cirrus: 1, coverage: 0.12 },
    sunAz: 250, sunEl: -0.3, sea: true, x: 0, z: 0, agl: 60, turn: 10, pitch: 0.12, fov: 70 },
  'Backlit cloud, silver lining': { type: 'Cumulus congestus', look: { coverage: 0.38, silver: 2.5, cirrus: 0.6 },
    sunAz: 250, sunEl: 2.5, sea: false, x: 0, z: 0, agl: 250, turn: 0, pitch: 0.06, fov: 45, haze: 1.3, aerosol: 4 },
  // 6.23: the next set (rays through the clouds where the photo has them). The land ones stand on a 1760 m peak
  // (8000, 2400) whose horizon toward the sun (250°) is open; the valley's ridges stand 8.7°+ that way.
  'Purple undersides at dusk': { type: 'Altocumulus', look: { coverage: 0, cirrus: 0, midCoverage: 0.92, midScale: 1500, midDetail: 1.4, midAltitude: 4300, midDensity: 1.3 },
    sunAz: 250, sunEl: -2.2, sea: false, x: 8000, z: 2400, agl: 3, turn: 0, pitch: 0.55, fov: 80, aerosol: 1.5, exposure: 1.1 },
  'Clear sunset over the open sea': { type: 'Cumulus', look: { coverage: 0, midOn: false, cirrus: 0, cirrocumulus: 0, cirrostratus: 0 },
    sunAz: 250, sunEl: 0.5, sea: true, land: false, x: 0, z: 0, agl: 4, turn: 0, pitch: 0.1, fov: 30, haze: 1.4, aerosol: 3.5, exposure: 0.5 },
  'Popcorn clouds, sun going down': { type: 'Cumulus', look: { coverage: 0.46, scale: 2600, altitude: 3000, cirrus: 0.1, silver: 1.6 },
    sunAz: 250, sunEl: 1.2, sea: false, x: 8000, z: 2400, agl: 3, turn: 0, pitch: 0.45, fov: 85, aerosol: 1.6, rays: 2, spread: 10 },
  'Lake, rays over the mountain': { type: 'Altocumulus', look: { coverage: 0, midCoverage: 0.6, midDensity: 1.6, midAltitude: 4200, cirrus: 0.3, silver: 1.8 },
    sunAz: 35, sunEl: 3.4, sea: true, x: 0, z: 1000, agl: 2, turn: 0, pitch: 0.1, fov: 55, aerosol: 2, haze: 1.1, exposure: 0.45, rays: 9, spread: 3 },
  'Rays through dark clouds over the sea': { type: 'Stratocumulus', look: { coverage: 0.55, scale: 3000, altitude: 1200, density: 1.4, cirrus: 0.2 },
    sunAz: 250, sunEl: 4, sea: true, land: false, x: 0, z: 0, agl: 4, turn: 0, pitch: 0.12, fov: 60, aerosol: 1.8, rays: 4, spread: 4 },
  'Golden overcast, shafts of light': { type: 'Stratocumulus', look: { coverage: 0.74, density: 2.2, scale: 3600, altitude: 3000, midOn: true, midCoverage: 0.55, midDensity: 1.6, midAltitude: 5200 },
    sunAz: 250, sunEl: 4, sea: false, x: 8000, z: 2400, agl: 4, turn: 8, pitch: 0.16, fov: 60, haze: 1.6, aerosol: 4, exposure: 0.5, rays: 9, spread: 3 },
  'Smoky sun through thin cloud': { type: 'Altocumulus', look: { coverage: 0, cirrus: 0.3, midCoverage: 0.42, midDensity: 0.45, midScale: 2200, midAltitude: 4600 },
    sunAz: 250, sunEl: 14, sea: false, x: 8000, z: 2400, agl: 3, turn: 0, pitch: 0.2, fov: 40, haze: 1.4, aerosol: 4, exposure: 0.3, rays: 1.5, grade: 'warm' },
  'Desert, streaks of fire': { type: 'Altocumulus', look: { midCoverage: 0.62, midScale: 2600, midDetail: 0.7, cirrus: 0.9 },
    sunAz: 260, sunEl: -1.2, sea: false, x: -5200, z: 2400, agl: 5, turn: 20, pitch: 0.5, fov: 70 },
};
let savedMask = true;
function leaveHighway(): void {
  if (!highway?.visible) return;
  highway.visible = false;
  pipeline.removePostEffect('last-light');
  cs.quality.skyMask = savedMask;
}
function photoScene(name: string): void {
  const p = PHOTO_SCENES[name];
  if (!p) return;
  leaveHighway();
  selectedPhoto = name;
  tour = false;
  loadType(p.type);
  Object.assign(state, p.look ?? {});
  state.sunFollow = false;
  state.timeScale = 0;
  state.sunAz = p.sunAz;
  state.sunEl = p.sunEl;
  state.haze = p.haze ?? 0.5;
  applyLook();
  const grade = p.grade ?? 'vivid';
  if (pipeline.settings.grade !== grade) pipeline.set('grade', grade);
  pipeline.setExposure(p.exposure ?? 0.55);
  sky.aerosol = p.aerosol ?? 1;
  // ACES keeps saturated sunset reds (AgX, the default, rolls bright reds off toward yellow-white).
  if (pipeline.settings.toneMap !== 'ACES') pipeline.set('toneMap', 'ACES');
  sea.visible = p.sea;
  land.visible = p.land ?? true;
  pipeline.godRaysStrength = p.rays ?? 1;
  pipeline.godRaysSpread = p.spread ?? 28;
  camera.fov = p.fov ?? 62;
  camera.updateProjectionMatrix();
  camera.position.set(p.x, floorAt(p.x, p.z) + p.agl, p.z);
  look.yaw = -THREE.MathUtils.degToRad(p.sunAz + p.turn);
  look.pitch = p.pitch;
  if (name === highwayName) {
    pipeline.addPostEffect('last-light', lastLight);
    if (!highway) {
      highway = createHighway();
      scene.add(highway);
    }
    // Resolve sky behind the thin signs and railings too. Half-resolution
    // samples otherwise mix uncovered horizon light into their silhouettes.
    savedMask = cs.quality.skyMask;
    cs.quality.skyMask = false;
    highway.visible = true;
    highway.position.set(p.x, 0, p.z);
    highway.rotation.y = look.yaw - 0.077;
  }
  refreshAll();
}

let frameNo = 0;
if (params.get('look') === 'moon') lookAtMoon();
else if (params.get('look')) {
  const [yaw, pitch] = params.get('look')!.split(',').map(Number);
  look.yaw = THREE.MathUtils.degToRad(-yaw); look.pitch = THREE.MathUtils.degToRad(pitch);
}
if (params.get('fov')) { camera.fov = Number(params.get('fov')); camera.updateProjectionMatrix(); }

if (storm) {
  h3('Local storm');
  buttons([
    [storm.snowFraction ? 'Under snow' : 'Under rain', () => stormView(true)],
    ['Funnel view', funnelView],
    ['Valley view', () => stormView(false)],
    ['Hold storm', () => { storm.autoAdvance = !storm.autoAdvance; }, () => !storm.autoAdvance],
  ]);
  check('Tornado', 'rotating funnel, dust and local wind', () => storm.tornado.enabled, v => { storm.tornado.enabled = v; });
  check('Lightning', 'illuminate the inside of the local cells', () => storm.lightning, v => { storm.lightning = v; });
}
h3('Photo match');
select('Scene', ['(none)', ...Object.keys(PHOTO_SCENES)], () => selectedPhoto || '(none)', (v) => {
  if (v !== '(none)') {
    photoScene(v);
    if (smallTouch) panel.classList.add('hidden');
  } else {
    resetPhoto();
    loadType('Fair-weather mix');
    Object.assign(state, { sunFollow: true, wind: 1, haze: 0.5 });
    applyLook();
    camera.position.set(0, 0, 0);
    goTo('ground');
  }
});

h3('Cloud mode (Job 54)');
select(
  'Renderer',
  canLoadCached3d ? ['painted', 'painted-rich', 'cached3d', 'volumetric'] : ['painted', 'painted-rich', 'volumetric'],
  () => cloudMode,
  (v) => { void setCloudMode(v as CloudRenderMode); },
);
buttons([
  ['Noon', () => applyMood('noon')],
  ['Sunset', () => applyMood('sunset')],
  ['Night moon', () => applyMood('night')],
  ['Storm', () => applyMood('storm')],
  ['Turn', () => { state.turnSpeed = state.turnSpeed ? 0 : 0.45; }, () => state.turnSpeed !== 0],
]);
if (!canLoadCached3d) {
  panel.insertAdjacentHTML('beforeend', '<p class="hint">WebGL 2 / phone keeps painted clouds; 3D sky picture code is not loaded.</p>');
} else {
  panel.insertAdjacentHTML('beforeend', '<p class="hint"><b>painted</b>: today\'s phone sheet · <b>painted-rich</b>: 3-tap shading + HG/powder + cirrus · <b>cached3d</b>: strip-renewed 3D sky panorama (63% rows in lowest 25°) · <b>volumetric</b>: live ray-march.</p>');
}

h3('Fly');
buttons([
  ['🚗 Driver', () => { tour = false; goTo('driver'); }],
  ['🌳 Ground', () => { tour = false; goTo('ground'); }],
  ['☁ Below deck', () => { tour = false; goTo('below'); }],
  ['🌫 Inside', () => { tour = false; goTo('inside'); }],
  ['✈ Above', () => { tour = false; goTo('above'); }],
  ['⬇ Look down', () => { tour = false; goTo('down'); }],
  ['▶ Auto tour', () => { tour = !tour; tourT = 0; }, () => tour],
]);
{
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<label>Speed</label><input type="range" min="0" max="1" step="0.001"><output></output>';
  const input = row.querySelector('input')!, out = row.querySelector('output')!;
  const toS = (v: number) => 5 * Math.pow(600, v);
  input.oninput = () => { speed = toS(Number(input.value)); out.textContent = `${speed.toFixed(0)}`; };
  syncSpeed = () => { input.value = String(Math.log(speed / 5) / Math.log(600)); out.textContent = `${speed.toFixed(0)}`; };
  panel.appendChild(row);
  syncSpeed();
}
panel.insertAdjacentHTML('beforeend', '<p class="hint">Click the view for mouse look · WASD / arrows · Space/E up · Q/C down · Shift ×5 · wheel = speed (m/s). Touch: left half moves, right half looks.</p>');

h3('Cloud type');
select('Type', [...Object.keys(CLOUD_TYPES), '(custom)'], () => state.preset || '(custom)', (v) => { loadType(v); applyLook(); });
panel.insertAdjacentHTML('beforeend', '<p class="hint" id="typeDesc"></p>');
const typeDesc = document.getElementById('typeDesc')!;
refreshers.push(() => { typeDesc.textContent = CLOUD_TYPES[state.preset]?.description ?? 'Your own mix.'; });
const custom = () => { state.preset = ''; };
const km = (v: number) => `${(v / 1000).toFixed(1)}km`;
h3('Low deck (cumulus / strato / Cb)');
slider('Coverage', 'coverage', 0, 1, 0.01, undefined, custom);
slider('Type', 'type', 0, 1, 0.01, undefined, custom);
slider('Density', 'density', 0.3, 2, 0.05, undefined, custom);
slider('Base altitude', 'altitude', 500, 2400, 10, (v) => `${v.toFixed(0)}m`, custom);
slider('Shape size', 'scale', 2000, 10000, 100, km, custom);
slider('Detail', 'detail', 0, 1.5, 0.05, undefined, custom);
slider('Towers (Cb)', 'towering', 0, 1, 0.01, undefined, custom);
slider('Tower top', 'towerTop', 4000, 13000, 100, km, custom);
h3('Mid deck (alto)');
check('Mid deck on', 'altocumulus / altostratus', () => state.midOn, (v) => { state.midOn = v; custom(); applyLook(); });
slider('Coverage', 'midCoverage', 0, 1, 0.01, undefined, custom);
slider('Type', 'midType', 0, 1, 0.01, undefined, custom);
slider('Density', 'midDensity', 0.2, 2, 0.05, undefined, custom);
slider('Base altitude', 'midAltitude', 2500, 6500, 50, (v) => `${v.toFixed(0)}m`, custom);
slider('Shape size', 'midScale', 1000, 8000, 100, km, custom);
slider('Detail', 'midDetail', 0, 1.5, 0.05, undefined, custom);
h3('High (7.6 km)');
slider('Cirrus', 'cirrus', 0, 1, 0.01, undefined, custom);
slider('Cirrocumulus', 'cirrocumulus', 0, 1, 0.01, undefined, custom);
slider('Cirrostratus', 'cirrostratus', 0, 1, 0.01, undefined, custom);
h3('Look');
slider('Silver lining', 'silver', 0, 2.5, 0.05);
slider('Wind', 'wind', 0, 4, 0.05);
slider('Rain', 'rain', 0, 1, 0.01);
slider('Snow', 'snow', 0, 1, 0.01);
{
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<label>Exposure</label><input type="range" min="0.15" max="2.5" step="0.01"><output></output>';
  const input = row.querySelector('input')!, out = row.querySelector('output')!;
  const sync = () => { const v = Number(pipeline.settings.exposure ?? 1); input.value = String(v); out.textContent = v.toFixed(2); };
  input.oninput = () => { pipeline.setExposure(Number(input.value)); out.textContent = Number(input.value).toFixed(2); };
  refreshers.push(sync);
  panel.appendChild(row);
}
select('Tone map', ['AgX', 'ACES', 'Neutral', 'Reinhard'], () => String(pipeline.settings.toneMap ?? 'AgX'), (v) => pipeline.set('toneMap', v));
select('Colour grade', ['off', 'warm', 'cool', 'cinematic', 'bleach', 'vivid'], () => String(pipeline.settings.grade ?? 'off'), (v) => pipeline.set('grade', v));
select('Lighting', ['Horizon (Nubis)', 'Dual-lobe HG', 'RDR2', 'Ghost'], () => state.phase, (v) => { state.phase = v; applyLook(); });
select('Noise', ['Alligator (Nubis³)', 'Perlin-Worley'], () => state.noise, (v) => { state.noise = v; applyLook(); });

h3('Sun');
check('Follow time of day', 'off = place it yourself', () => state.sunFollow, (v) => { pinSun(!v); });
slider('Time of day', 'hour', 0, 24, 0.05, (v) => `${Math.floor(v)}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`, () => { state.sunFollow = true; });
slider('Time speed', 'timeScale', 0, 600, 1, (v) => (v ? `${v.toFixed(0)}×` : 'off'), () => { state.sunFollow = true; });
slider('Azimuth', 'sunAz', 0, 360, 0.5, (v) => `${v.toFixed(0)}°`, () => pinSun(true));
slider('Elevation', 'sunEl', -20, 90, 0.25, (v) => `${v.toFixed(1)}°`, () => pinSun(true));
buttons([
  ['☀ Drag the sun', () => { dragSun = !dragSun; if (dragSun && document.pointerLockElement) document.exitPointerLock(); }, () => dragSun],
  ['👀 Look at sun', () => lookAtSun()],
]);
buttons([
  ['Sunrise', () => setSun(95, 2)],
  ['Golden hour', () => setSun(250, 6)],
  ['Noon', () => setSun(180, 62)],
  ['Backlit', () => { setSun(((THREE.MathUtils.radToDeg(-look.yaw) % 360) + 360) % 360, 14); lookAtSun(); }],
  ['Twilight', () => setSun(270, -4)],
]);
panel.insertAdjacentHTML('beforeend', '<p class="hint">Drag the sun: click or drag anywhere on the view to put the sun there. Azimuth is clockwise from north (90° = east).</p>');

h3('Night sky');
{
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<label>Date</label><input type="date" style="flex:1"><output></output>';
  const input = row.querySelector('input')!;
  const sync = () => { input.value = new Date(sky.day).toISOString().slice(0, 10); };
  input.onchange = () => { if (input.value) { sky.setDate(input.value); refreshAll(); } };
  refreshers.push(sync);
  panel.appendChild(row);
}
{
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<label>Latitude</label><input type="range" min="-80" max="80" step="0.5"><output></output>';
  const input = row.querySelector('input')!, out = row.querySelector('output')!;
  const sync = () => { input.value = String(sky.latitude); out.textContent = `${Math.abs(sky.latitude).toFixed(1)}°${sky.latitude >= 0 ? 'N' : 'S'}`; };
  input.oninput = () => { sky.latitude = Number(input.value); sync(); };
  refreshers.push(sync);
  panel.appendChild(row);
}
select('Sun path', ['stylized', 'astronomical'], () => sky.sunPath, (v) => { sky.sunPath = v as 'stylized' | 'astronomical'; sky.invalidateEnvironment(); });
const PHASES: Record<string, number | null> = {
  'Follow the date': null, 'New moon': 0, 'Waxing crescent': 0.12, 'First quarter': 0.25, 'Waxing gibbous': 0.38,
  'Full moon': 0.5, 'Waning gibbous': 0.62, 'Last quarter': 0.75, 'Waning crescent': 0.88,
};
select('Moon phase', Object.keys(PHASES), () => Object.keys(PHASES).find((k) => PHASES[k] === sky.moonPhase) ?? 'Follow the date', (v) => { sky.moonPhase = PHASES[v]; });
{
  const mk = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt = (v: number) => v.toFixed(2)) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
    const input = row.querySelector('input')!, out = row.querySelector('output')!;
    const sync = () => { input.value = String(get()); out.textContent = fmt(get()); };
    input.oninput = () => { set(Number(input.value)); sync(); };
    refreshers.push(sync);
    panel.appendChild(row);
  };
  mk('Moon size', 1, 4, 0.05, () => sky.moonScale, (v) => { sky.moonScale = v; }, (v) => `${v.toFixed(2)}×`);
  mk('Stars', 0, 3, 0.05, () => sky.starBrightness, (v) => { sky.starBrightness = v; });
  mk('Milky Way', 0, 3, 0.05, () => sky.milkyWay, (v) => { sky.milkyWay = v; });
  mk('Light pollution', 1, 9, 0.1, () => sky.lightPollution, (v) => { sky.lightPollution = v; }, (v) => `Bortle ${v.toFixed(1)}`);
  mk('City glow from', -1, 360, 1, () => sky.lightDomeAzimuth ?? -1, (v) => { sky.lightDomeAzimuth = v < 0 ? null : v; }, (v) => (v < 0 ? 'all round' : `${v.toFixed(0)}°`));
  mk('Moonless floor', 0, 1, 0.01, () => sky.nightLightFloor, (v) => { sky.nightLightFloor = v; });
  // 6.19
  mk('Planets', 0, 3, 0.05, () => sky.planetBrightness, (v) => { sky.planetBrightness = v; });
  mk('Meteors', 0, 200, 1, () => sky.meteorRate, (v) => { sky.meteorRate = v; }, (v) => (v === 0 ? 'off' : `${v.toFixed(0)}× real`));
}
check('Comets', 'great comets near perihelion', () => sky.comets.length > 0, (v) => { sky.comets = v ? GREAT_COMETS : []; });
buttons([
  ['☄️ Meteor', () => { sky.spawnMeteor(); }],
  ['🔥 Fireball', () => { sky.spawnMeteor({ mag: -6 }); }],
]);

/** Jump the sky (astronomical sun path) to an instant and look where the event is. */
function jumpTo(ms: number, at: 'sun' | 'moon'): void {
  sky.sunPath = 'astronomical';
  sky.setInstant(ms);
  Object.assign(state, { hour: sky.hour, timeScale: 0, sunFollow: true });
  sky.eclipseOverride = null;
  eclipsePlay = null;
  applyLook();
  sky.invalidateEnvironment();
  if (at === 'sun') lookAtSun(); else lookAtMoon();
}
const SHOWER_PEAKS: Record<string, string> = {
  Quadrantids: '01-04', Lyrids: '04-22', 'Eta Aquariids': '05-06', Perseids: '08-13', Orionids: '10-21',
  Leonids: '11-17', Geminids: '12-14',
};
select('Meteor shower', ['(date)', ...Object.keys(SHOWER_PEAKS)], () => '(date)', (v) => {
  if (!SHOWER_PEAKS[v]) return;
  const y = new Date(sky.day).getUTCFullYear();
  // 02:00 local: the radiants are up and the observer faces the apex.
  sky.setDate(`${y}-${SHOWER_PEAKS[v]}T00:00:00Z`, 2);
  Object.assign(state, { hour: 2, timeScale: 0, sunFollow: true });
  applyLook();
  tour = false;
  look.pitch = 0.9;
});

h3('Contrails (6.19)');
{
  const row = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, fmt: (v: number) => string) => {
    const el = document.createElement('div');
    el.className = 'row';
    el.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}"><output></output>`;
    const input = el.querySelector('input')!, out = el.querySelector('output')!;
    const sync = () => { input.value = String(get()); out.textContent = fmt(get()); };
    input.oninput = () => { set(Number(input.value)); sync(); };
    refreshers.push(sync);
    panel.appendChild(el);
  };
  row('Air traffic', 0, 120, 1, () => sky.contrails.traffic, (v) => { sky.contrails.traffic = v; }, (v) => (v === 0 ? 'none' : `${v.toFixed(0)} / h`));
  row('Humidity', 0, 1, 0.01, () => sky.contrails.humidity, (v) => { sky.contrails.humidity = v; },
    (v) => (v < 0.25 ? `${v.toFixed(2)} short` : v < 0.6 ? `${v.toFixed(2)} lingering` : `${v.toFixed(2)} persistent`));
}
buttons([
  ['✈️ Fly over', () => { sky.contrails.addAircraft(camera.position, { offset: 4000 + Math.random() * 12000, along: -0.25, heading: THREE.MathUtils.radToDeg(-look.yaw) + 60 }); }],
  ['⏩ Age 10 min', () => { for (let i = 0; i < 600; i++) sky.contrails.update(1, camera.position); }],
  ['Clear', () => sky.contrails.clear()],
]);
panel.insertAdjacentHTML('beforeend', '<p class="hint">Trails form a few hundred metres behind the engines, spread and drift with the wind; humidity decides whether they vanish in seconds or spread into cirrus.</p>');

h3('Weather (6.19)');
check('Auto lightning', 'strikes when it storms (rain > 0.6 under towers or overcast)', () => sky.lightning.auto, (v) => { sky.lightning.auto = v; if (!v) sky.lightning.rate = 0; });
buttons([
  ['⚡ Strike', () => { sky.lightning.strike(camera.position, { azimuth: -THREE.MathUtils.radToDeg(look.yaw) + (Math.random() - 0.5) * 40, distance: 1500 + Math.random() * 6000 }); }],
  ['⛈ Thunderstorm', () => { loadType('Cumulonimbus'); Object.assign(state, { rain: 0.95, wind: 2.4 }); applyLook(); refreshAll(); }],
  ['🔊 Sound', () => toggleSound()],
]);
panel.insertAdjacentHTML('beforeend', '<p class="hint">Rain and snow fall round the camera below the cloud base. Thunder arrives distance ÷ 343 m/s after the flash (count the seconds, divide by 3: kilometres).</p>');

h3('Eclipses (6.19)');
let eclipsePlay: { kind: 'solar' | 'lunar'; t: number; secs: number } | null = null;
buttons([
  ['🌑 Next solar eclipse here', () => {
    const e = sky.findNextEclipse({ kind: 'solar' });
    if (e) jumpTo(e.maxMs, 'sun'); else eclipseInfo.textContent = 'No solar eclipse here in the next 30 years.';
  }],
  ['🌕 Next lunar eclipse', () => {
    const e = sky.findNextEclipse({ kind: 'lunar', visibleOnly: true });
    if (e) jumpTo(e.maxMs, 'moon'); else eclipseInfo.textContent = 'No lunar eclipse in the next 30 years.';
  }],
]);
buttons([
  ['▶ Play a total solar eclipse', () => { eclipsePlay = { kind: 'solar', t: 0, secs: 50 }; Object.assign(state, { sunFollow: false, sunAz: 180, sunEl: 35 }); applyLook(); lookAtSun(); }],
  ['▶ Play a total lunar eclipse', () => {
    eclipsePlay = { kind: 'lunar', t: 0, secs: 50 };
    Object.assign(state, { hour: 0, timeScale: 0, sunFollow: true });
    sky.moonPhase = null;
    applyLook();
    lookAtMoon();
  }],
  ['■ Stop', () => { eclipsePlay = null; sky.eclipseOverride = null; }],
]);
panel.insertAdjacentHTML('beforeend', '<p class="hint" id="eclipseInfo"></p>');
const eclipseInfo = document.getElementById('eclipseInfo')!;
panel.insertAdjacentHTML('beforeend', '<p class="hint" id="moonInfo"></p>');
const moonInfo = document.getElementById('moonInfo')!;
function lookAtMoon(): void {
  sky.update(camera.position, 0);
  const d = sky.moonDir;
  tour = false;
  look.yaw = Math.atan2(-d.x, -d.z);
  look.pitch = THREE.MathUtils.clamp(Math.asin(d.y), -0.3, 1.45);
}
buttons([
  ['🌙 Look at moon', () => lookAtMoon()],
  ['✨ Look up', () => { tour = false; look.pitch = 1.2; }],
  ['Midnight', () => { state.sunFollow = true; state.timeScale = 0; state.hour = 0; applyLook(); }],
  ['Dusk', () => { state.sunFollow = true; state.timeScale = 0; state.hour = 18.9; applyLook(); }],
]);

h3('Air');
check('Sea', 'flood the valley', () => sea.visible, (v) => { sea.visible = v; });
check('Land', 'terrain (off: open sea to the horizon)', () => land.visible, (v) => { land.visible = v; });
slider('Haze', 'haze', 0, 1.5, 0.05);
{
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<label>Aerosol</label><input type="range" min="0.2" max="6" step="0.05"><output></output>';
  const input = row.querySelector('input')!, out = row.querySelector('output')!;
  input.oninput = () => { sky.aerosol = Number(input.value); out.textContent = sky.aerosol.toFixed(2); };
  refreshers.push(() => { input.value = String(sky.aerosol); out.textContent = sky.aerosol.toFixed(2); });
  panel.appendChild(row);
}
check('Cloud shadows', 'on the ground', () => !!pipeline.settings.cloudShadows, (v) => pipeline.set('cloudShadows', v));

h3('Sky light & far fog (6.25)');
check('Sky probes', 'ground under cloud gets less sky light', () => cs.quality.skyProbes !== false, (v) => { cs.quality.skyProbes = v; });
check('Froxel fog', 'the first 180 m', () => !!pipeline.settings.froxelFog, (v) => pipeline.set('froxelFog', v));
check('Far fog', 'past 180 m: haze, cloud shadows in it', () => pipeline.settings.farFog !== false, (v) => pipeline.set('farFog', v));
panel.insertAdjacentHTML('beforeend', '<p class="hint">Sky probes: a 32×32 grid (256 m apart) of the sky light at the ground through the clouds; '
  + 'the terrain\'s ambient follows it. Far fog needs Froxel fog (it continues the same medium past it). Haze scales both.</p>');

h3('Cost controls (6.12)');
buttons([
  ['Optimised (6.13)', () => Object.assign(cs.quality, CLOUD_QUALITY_DEFAULT), () => same(cs.quality, CLOUD_QUALITY_DEFAULT)],
  ['6.11 classic', () => Object.assign(cs.quality, CLOUD_QUALITY_CLASSIC), () => same(cs.quality, CLOUD_QUALITY_CLASSIC)],
]);
select('Rays / frame', ['auto', '1 per 2×2', '1 per 4×4'], () => (cs.quality.block === 'auto' ? 'auto' : cs.quality.block === 2 ? '1 per 2×2' : '1 per 4×4'),
  (v) => { cs.quality.block = v === 'auto' ? 'auto' : v === '1 per 2×2' ? 2 : 4; });
check('Sun light map', 'vs 6 taps per step', () => cs.quality.lightMap, (v) => { cs.quality.lightMap = v; });
check('Distance LOD', 'detail fade, longer far steps', () => cs.quality.lod, (v) => { cs.quality.lod = v; });
check('Sky mask', 'skip covered pixels / no-sky frames', () => cs.quality.skyMask, (v) => { cs.quality.skyMask = v; });
check('Distance-field skip', 'jump clear air (6.13)', () => cs.quality.skip, (v) => { cs.quality.skip = v; });
check('Show stats', 'frame / GPU / cloud times (also 📊)', () => statsOn, (v) => setStats(v));
check('Show step cost', 'heat map', () => pipeline.settings.view === 'cloud cost', (v) => pipeline.set('view', v ? 'cloud cost' : 'final'));
const [benchBtn] = buttons([['⏱ Measure cloud GPU time', () => { void runBench(); }]]);
panel.insertAdjacentHTML('beforeend', '<div id="bench">Times the cloud passes alone (40 runs, GPU-synced) for 6.11 vs 6.12 at the current view.</div>');
const benchEl = document.getElementById('bench')!;
refreshAll();
void setCloudMode(cloudMode);

function same(a: CloudQuality, b: Readonly<CloudQuality>): boolean {
  return a.block === b.block && a.lightMap === b.lightMap && a.lod === b.lod && a.skyMask === b.skyMask && a.skip === b.skip;
}

// ---------------------------------------------------------------- GPU timing of the cloud passes

const renderer = pipeline.renderer;
const px = new Uint8Array(4);
async function gpuSync(): Promise<void> {
  const backend = renderer.backend as unknown as { device?: { queue: { onSubmittedWorkDone(): Promise<void> } }; gl?: WebGL2RenderingContext };
  if (backend.device) await backend.device.queue.onSubmittedWorkDone();
  else if (backend.gl) backend.gl.readPixels(0, 0, 1, 1, backend.gl.RGBA, backend.gl.UNSIGNED_BYTE, px);
}
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
/** Mean GPU ms of one run of the cloud passes (march + resolve) with the current settings. */
async function timeClouds(runs = 40): Promise<number> {
  const node = pipeline.postNodes.clouds as VolumetricCloudsNode | null;
  if (!node) return NaN;
  for (let i = 0; i < 6; i++) node.render(renderer as unknown as THREE.Renderer);
  await gpuSync();
  const t0 = performance.now();
  for (let i = 0; i < runs; i++) node.render(renderer as unknown as THREE.Renderer);
  await gpuSync();
  return (performance.now() - t0) / runs;
}
/** GPU ms of one sun light-map rebuild. */
async function timeLightMap(runs = 12): Promise<number> {
  const saved = cs.quality.lightMap;
  cs.quality.lightMap = true;
  const tick = () => sky.update(camera.position, 0);
  tick();
  await gpuSync();
  let t0 = performance.now();
  for (let i = 0; i < runs; i++) tick();
  await gpuSync();
  const base = (performance.now() - t0) / runs;
  t0 = performance.now();
  for (let i = 0; i < runs; i++) { cs.invalidateLightMap(); tick(); }
  await gpuSync();
  const withBuild = (performance.now() - t0) / runs;
  cs.quality.lightMap = saved;
  return Math.max(0, withBuild - base);
}
const BENCH_ROWS: [string, Partial<CloudQuality>][] = [
  ['6.11 classic', CLOUD_QUALITY_CLASSIC],
  ['+ 4×4 rays', { ...CLOUD_QUALITY_CLASSIC, block: 4 }],
  ['+ sun light map', { ...CLOUD_QUALITY_CLASSIC, lightMap: true }],
  ['+ distance LOD', { ...CLOUD_QUALITY_CLASSIC, lod: true }],
  ['+ sky mask', { ...CLOUD_QUALITY_CLASSIC, skyMask: true }],
  ['+ distance skip', { ...CLOUD_QUALITY_CLASSIC, skip: true }],
  ['optimised + skip', { ...CLOUD_QUALITY_DEFAULT, skip: true }],
  ['optimised (6.13)', CLOUD_QUALITY_DEFAULT],
];
let benching = false;
async function runBench(): Promise<{ name: string; ms: number }[]> {
  if (benching) return [];
  benching = true;
  benchBtn.disabled = true;
  const saved = { ...cs.quality };
  const wasTour = tour;
  tour = false;
  const rows: { name: string; ms: number }[] = [];
  try {
    benchEl.textContent = 'measuring…';
    // Two rounds over every row (so GPU clock ramps hit them all alike), best of 3 × 40 runs each: other work on the
    // GPU only ever adds time, so the minimum is the passes' own cost.
    for (const [name] of BENCH_ROWS) rows.push({ name, ms: Infinity });
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < BENCH_ROWS.length; i++) {
        Object.assign(cs.quality, BENCH_ROWS[i][1]);
        for (let f = 0; f < 4; f++) await nextFrame(); // light map + history settle under the new settings
        for (let r = 0; r < 3; r++) rows[i].ms = Math.min(rows[i].ms, await timeClouds());
        benchEl.textContent = rows.map((r) => `${r.name.padEnd(16)} ${Number.isFinite(r.ms) ? r.ms.toFixed(2).padStart(6) : '     …'} ms`).join('\n');
      }
    }
    const lm = await timeLightMap();
    const base = rows[0].ms, best = rows[rows.length - 1].ms;
    benchEl.textContent = rows.map((r) => `${r.name.padEnd(16)} ${r.ms.toFixed(2).padStart(6)} ms`).join('\n') +
      `\nspeed-up        ${(base / Math.max(best, 1e-3)).toFixed(1).padStart(6)} ×` +
      `\nlight-map build ${lm.toFixed(2).padStart(6)} ms (rare)` +
      `\n${renderer.domElement.width}×${renderer.domElement.height} · ${pipeline.backendName}` +
      (pipeline.isWebGPU ? '' : '\n(WebGL 2: the readback does not wait for the passes; times are not reliable)');
    rows.push({ name: 'light-map build', ms: lm });
  } finally {
    Object.assign(cs.quality, saved);
    tour = wasTour;
    benching = false;
    benchBtn.disabled = false;
  }
  return rows;
}

// ---------------------------------------------------------------- loop

document.getElementById('backend')!.textContent = pipeline.backendName;
document.getElementById('backend')!.title = pipeline.info.backendWhy;
// Touch screens have no hover: a tap shows why this backend was chosen.
document.getElementById('backend')!.onclick = () => {
  const el = document.getElementById('why')!;
  el.textContent = pipeline.info.backendWhy;
  el.style.display = el.style.display === 'block' ? 'none' : 'block';
};
const statsEl = document.getElementById('stats')!;
const hudEl = document.getElementById('hud')!;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  pipeline.resize();
});

// ---------------------------------------------------------------- live stats
// GPU time per frame (timestamp queries), split into sections: the cloud passes (march + resolve), the cloud maps
// (ground shadow / sun light map / distance field, rebuilt inside sky.update) and the rest.
const gpu = new GpuTimer(renderer);
/** The whole frame: what the pipeline draws (the clouds among it), and the maps and the cached sky made before it. */
const frameGpuMs = () => (pipeline.gpuTimer?.total ?? 0) + (gpu.ms.get('cloud maps') ?? 0) + (gpu.ms.get('cached sky') ?? 0);
let wrappedNode: VolumetricCloudsNode | null = null;
function wrapCloudNode(): void {
  const node = pipeline.postNodes.clouds as VolumetricCloudsNode | null;
  if (!node || node === wrappedNode) return;
  wrappedNode = node;
  const orig = node.render.bind(node);
  node.render = (r: THREE.Renderer) => {
    if (gpu.section) return orig(r); // the bench calls it outside a frame
    gpu.begin('clouds');
    try { orig(r); } finally { gpu.end(); }
  };
}
let wrappedFar: FarFogNode | null = null;
function wrapFarFogNode(): void {
  const node = pipeline.postNodes.farFog as FarFogNode | null;
  if (!node || node === wrappedFar) return;
  wrappedFar = node;
  const orig = node.render.bind(node);
  node.render = (r: THREE.Renderer) => {
    if (gpu.section) return orig(r);
    gpu.begin('far fog');
    try { orig(r); } finally { gpu.end(); }
  };
}
const frameTimes: number[] = [];
const statsBox = document.getElementById('statsBox')!;
statsBox.style.display = statsOn ? '' : 'none';
const statsBtn = document.getElementById('statsBtn')!;
// Keep the highway visible on small screens. Stats brings both readouts back.
refreshers.push(() => document.body.classList.toggle('photo-view', selectedPhoto === highwayName && !statsOn));
function setStats(v: boolean): void {
  statsOn = v;
  statsBox.style.display = v ? '' : 'none';
  statsBtn.classList.toggle('on', v);
  if (v) updateStats();
  refreshAll();
}
statsBtn.classList.toggle('on', statsOn);
statsBtn.onclick = () => setStats(!statsOn);
function fmtMs(v: number | undefined): string { return v === undefined || !isFinite(v) ? '  —  ' : v.toFixed(2).padStart(5); }
function updateStats(): void {
  const recent = frameTimes.slice(-60);
  const avg = recent.reduce((a, b) => a + b, 0) / Math.max(1, recent.length);
  const worst = Math.max(...recent, 0);
  const node = pipeline.postNodes.clouds as VolumetricCloudsNode | null;
  const r = renderer.domElement;
  const block = node?.lastBlock ?? 2;
  const rays = node ? Math.ceil(Math.round(r.width * 0.75) / block) * Math.ceil(Math.round(r.height * 0.75) / block) : 0;
  const u = cs.uniforms;
  const decks = [(u.coverage.value as number) > 0.005 || (u.towering.value as number) > 0.01 ? 'low' : '', (u.midOn.value as number) > 0.5 ? 'mid' : '',
    (u.cirrus.value as number) + (u.cirrocumulus.value as number) + (u.cirrostratus.value as number) > 0.01 ? 'high' : ''].filter(Boolean).join('+') || 'none';
  const st = pipeline.stats;
  const lines = [
    `frame   ${fmtMs(avg)} ms avg · ${fmtMs(worst)} worst · ${(1000 / Math.max(avg, 0.01)).toFixed(0)} fps`,
  ];
  if (gpu.supported) {
    const c = gpu.ms.get(cloudMode === 'cached3d' ? 'cached sky' : 'clouds'), m = gpu.ms.get('cloud maps'), ff = pipeline.postNodes.farFog ? gpu.ms.get('far fog') : 0;
    lines.push(`GPU     ${fmtMs(frameGpuMs())} ms per frame`);
    lines.push(`  clouds      ${fmtMs(c)} ms (${cloudMode})`);
    if (pipeline.postNodes.farFog) lines.push(`  far fog     ${fmtMs(ff)} ms (half res, 16 steps)`);
    lines.push(`  rest        ${fmtMs(Math.max(0, frameGpuMs() - (c ?? 0) - (ff ?? 0)))} ms (scene, sky, post)`);
    lines.push(`  cloud maps  ${fmtMs(m)} ms per update (shadow / light / SDF / sky probes, not every frame)`);
  } else {
    lines.push('GPU     timestamps unavailable here (use ⏱ Measure)');
  }
  if (cloudMode === 'cached3d' && cachedSky) {
    const disp = cachedSky.getDisplayedState();
    lines.push(`skyPic  ${cachedSky.width}×${cachedSky.height} · ${cachedSky.stripCount} strips · ${(cachedSky.memoryBytes / (1024 * 1024)).toFixed(2)} MiB · compile ${cachedSky.compileMs.toFixed(0)} ms`);
    lines.push(`cycle   ${cachedSky.lastCycleSeconds.toFixed(2)} s · pics ${cachedSky.completedPictures} · shadow lag ${disp.shadowDriftErrorMeters.toFixed(1)} m`);
  } else {
    lines.push(`rays    ${rays.toLocaleString()} / frame (1 per ${block}×${block}) · decks ${decks}`);
  }
  lines.push(`maps    light ${cs.lightMapBuilds} · SDF ${cs.sdfBuilds} rebuilds · sky probes ${cs.skyProbeBuilds} updates · skipped ${node?.skippedFrames ?? 0} frames`);
  if (!pipeline.isWebGPU) lines.push(`backend WebGL 2 — tap the WebGL 2 badge for why`);
  lines.push(`scene   ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${r.width}×${r.height} · ${pipeline.backendName} ${pipeline.tier}`);
  statsBox.textContent = lines.join('\n');
}

// ---------------------------------------------------------------- 6.19: weather effects, sound, observe mode

const weatherFx = new WeatherSystem(scene, 1400, 1000);
sky.lightning.groundAt = floorAt;
let audioCtx: AudioContext | null = null;
let weatherSound: WeatherSound | null = null;
const soundBtn = document.createElement('button');
soundBtn.className = 'pill';
soundBtn.textContent = '🔇';
soundBtn.title = 'Rain, wind and thunder';
soundBtn.onclick = () => toggleSound();
/** Sound on / off (the first time inside this click: browsers only start audio in a gesture). */
function toggleSound(): void {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    suspendWhenHidden(audioCtx, () => !!weatherSound);
    weatherSound = new WeatherSound(audioCtx, audioCtx.destination, 0.9);
  } else if (weatherSound) {
    void audioCtx.suspend();
    weatherSound = null;
  } else {
    void audioCtx.resume();
    weatherSound = new WeatherSound(audioCtx, audioCtx.destination, 0.9);
  }
  soundBtn.textContent = weatherSound ? '🔊' : '🔇';
}
sky.lightning.onStrike = (s) => { weatherSound?.thunder(s.distance); };

const lookDefaults = {
  exposure: Number(pipeline.settings.exposure ?? 1), toneMap: String(pipeline.settings.toneMap ?? 'AgX'),
  grade: String(pipeline.settings.grade ?? 'off'),
};
function resetPhoto(): void {
  selectedPhoto = '';
  leaveHighway();
  pipeline.setExposure(lookDefaults.exposure);
  if (pipeline.settings.toneMap !== lookDefaults.toneMap) pipeline.set('toneMap', lookDefaults.toneMap);
  if (pipeline.settings.grade !== lookDefaults.grade) pipeline.set('grade', lookDefaults.grade);
  sky.aerosol = 1;
  sea.visible = false;
  land.visible = true;
  pipeline.godRaysStrength = 1;
  pipeline.godRaysSpread = 28;
  camera.fov = 62;
  camera.updateProjectionMatrix();
}
const panelEl = document.getElementById('panel')!;
let panelWasHidden = false;
const observer = createObserver({
  sky, camera, look, state: state as never, applyLook, loadType, photoScene, photoNames: Object.keys(PHOTO_SCENES),
  goTo: (spot) => goTo(spot), setTour: (on) => { tour = on; tourT = 0; }, lookAtSun, lookAtMoon, refreshAll,
  resetLook: resetPhoto,
  setChrome: (visible) => {
    if (!visible) panelWasHidden = panelEl.classList.contains('hidden');
    panelEl.classList.toggle('hidden', !visible || panelWasHidden);
    hudEl.style.display = visible ? '' : 'none';
    statsBox.style.visibility = visible ? '' : 'hidden';
    nextBtn.style.display = visible ? 'none' : '';
    observeBtn.textContent = visible ? '🎬 Observe' : '■ Stop';
  },
}, { secs: Number(params.get('secs') ?? 32), ...(params.get('seed') ? { seed: Number(params.get('seed')) } : {}) });
const observeBtn = document.createElement('button');
observeBtn.className = 'pill';
observeBtn.textContent = '🎬 Observe';
observeBtn.title = 'A showcase: every cloud type, the photo matches and the special skies, in random order';
observeBtn.onclick = () => { if (observer.active) observer.stop(); else observer.start(); };
const nextBtn = document.createElement('button');
nextBtn.className = 'pill';
nextBtn.textContent = '⏭';
nextBtn.title = 'Next scene';
nextBtn.style.display = 'none';
nextBtn.onclick = () => observer.next();
document.getElementById('bar')!.append(observeBtn, nextBtn, soundBtn);
addEventListener('keydown', (e) => {
  if (!observer.active) return;
  if (e.code === 'Escape') observer.stop();
  else if (e.code === 'KeyN' || e.code === 'ArrowRight') observer.next();
});
if (highwayLink) photoScene(highwayName);
else if (params.get('scene')) observer.play(params.get('scene')!);
else if (params.get('observe') === '1') observer.start();

let pauseLoop = false;
let frames = 0;
// Sample one clock only. The first rAF timestamp can predate shader initialization.
let last: number | undefined;
let ema = 16.7;
document.addEventListener('visibilitychange', () => { last = undefined; });
function frame(now: number): void {
  if (pauseLoop) {
    last = undefined;
    requestAnimationFrame(frame);
    return;
  }
  if (last === undefined || now <= last) {
    last = now;
    requestAnimationFrame(frame);
    return;
  }
  const frameMs = now - last;
  last = now;
  const dt = Math.min(0.1, frameMs / 1000);
  ema += (frameMs - ema) * 0.05;
  if (frameNo++ % 15 === 0) {
    moonInfo.textContent = `${sky.dateTime.toISOString().slice(0, 16).replace('T', ' ')} UTC · ${sky.moonPhaseName}, ${(sky.moonIllumination * 100).toFixed(0)}% lit · moon ${(Math.asin(sky.moonDir.y) * 57.3).toFixed(0)}° up`;
    // 6.19: planets above the horizon, comets, showers, eclipse.
    const up: string[] = [];
    const cel = sky.ephemeris.celestial;
    for (const [name, p] of sky.planetPositions) {
      const y = cel[1] * p.dir[0] + cel[4] * p.dir[1] + cel[7] * p.dir[2];
      if (y > 0 && p.mag < 6) up.push(`${name[0].toUpperCase()}${name.slice(1)} ${p.mag.toFixed(1)}`);
    }
    const showers = sky.activeMeteorShowers.slice(0, 2).map((a) => `${a.shower.name} (ZHR ${a.zhr.toFixed(0)})`);
    const perHour = [...sky.meteorRates.values()].reduce((a, b) => a + b, 0);
    const comets = sky.visibleComets.map((c) => `${c.comet.name} ${c.position.mag.toFixed(1)}`);
    const ec = sky.eclipse;
    const ecl = ec.kind === 'solar'
      ? `Solar eclipse: ${ec.solar.type}, ${(ec.solar.obscuration * 100).toFixed(1)}% of the sun covered`
      : ec.kind === 'lunar' ? `Lunar eclipse: ${ec.lunar.type}, umbral magnitude ${ec.lunar.umbralMagnitude.toFixed(2)}` : '';
    eclipseInfo.textContent = [
      up.length ? `Planets up: ${up.join(', ')}` : 'No planets up',
      comets.length ? `Comets: ${comets.join(', ')}` : '',
      `Meteors: ${perHour.toFixed(0)}/h${showers.length ? ` · ${showers.join(', ')}` : ''}`,
      ecl,
    ].filter(Boolean).join(' · ');
  }
  if (eclipsePlay) {
    eclipsePlay.t += dt;
    const progress = -1.1 + (2.2 * eclipsePlay.t) / eclipsePlay.secs;
    sky.eclipseOverride = progress > 1.1 ? null : { kind: eclipsePlay.kind, progress };
    if (progress > 1.1) eclipsePlay = null;
  }
  observer.update(dt);
  if (state.timeScale > 0) {
    state.hour = (state.hour + (dt * state.timeScale) / 3600) % 24;
    sky.hour = state.hour;
    state.sunFollow = true;
    sky.sunOverride = null;
  }
  if (state.turnSpeed !== 0) {
    look.yaw += dt * state.turnSpeed;
  }
  fly(dt);
  frameTimes.push(frameMs);
  if (frameTimes.length > 240) frameTimes.splice(0, 120);
  wrapCloudNode();
  wrapFarFogNode();
  gpu.begin('cloud maps');
  const previousFlash = storm?.flash ?? 0;
  sky.update(camera.position, dt);
  gpu.end();
  if (cloudMode === 'painted' || cloudMode === 'painted-rich') {
    const sheet = cloudMode === 'painted' ? sheetBasic : sheetRich;
    if (sheet) {
      const moonMode = sky.night > 0.55;
      sheetLightDir.copy(moonMode ? sky.moonDir : sky.sunDir);
      if (moonMode) sheetSunColor.copy(sheetMoonCol).multiplyScalar(Math.max(0.25, sky.moonIllumination));
      else sheetSunColor.copy(sky.sun.color).multiplyScalar(Math.min(1.6, Math.max(0.35, sky.sun.intensity * 0.35)));
      sheet.coverage = state.coverage;
      sheet.setLighting({
        sunDir: sheetLightDir,
        sunColor: sheetSunColor,
        horizon: sky.skyHorizon,
        zenith: sky.skyZenith,
      });
      sheet.setWeather({
        rain: state.rain,
        night: sky.night,
        moonDir: sky.moonDir,
        cirrus: Math.min(1, state.cirrus + state.cirrostratus * 0.6),
      });
      const flash = Math.max(cs.uniforms.lightning.value.w as number, storm?.flash ?? 0);
      sheet.update(dt, camera.position, 0.82 * state.wind * 18, 0.57 * state.wind * 18, flash);
    }
  } else if (cloudMode === 'cached3d' && cachedSky) {
    gpu.begin('cached sky');
    cachedSky.update(pipeline.renderer as unknown as THREE.Renderer, camera.position);
    gpu.end();
  }
  if (storm && weatherSound && storm.flash > 0 && previousFlash === 0) {
    const cell = storm.cells.find(c => c.flash > 0)!;
    const size = storm.controls.size.value;
    weatherSound.thunder(Math.hypot(camera.position.x - storm.center.x - cell.x * size,
      camera.position.y - storm.center.y - cell.y * size, camera.position.z - storm.center.z - cell.z * size));
  }
  sky.sun.intensity *= sunOverRidges();
  // 6.19: rain and snow fall round the camera while it is below the cloud base; the weather's sound follows.
  {
    const base = cs.uniforms.baseAlt.value as number;
    const under = 1 - THREE.MathUtils.smoothstep(camera.position.y, base - 150, base + 50);
    const sample=sky.localWeather;
    const rainNow = 1 - (1 - state.rain * under) * (1 - (sample?.rain ?? 0));
    const snowNow = Math.max(state.snow * under, sample?.snow ?? 0);
    weatherFx.drive({ rain: rainNow, snow: snowNow, wetness: Math.max(rainNow,sample?.wetness ?? 0), cover: Math.max(snowNow,sample?.cover ?? 0) });
    weatherFx.update(dt, camera.position, sample?.windX ?? 0.82 * state.wind * 3, sample?.windZ ?? 0.57 * state.wind * 3, { night: sky.night });
    if (weatherSound) {
      weatherSound.rain = rainNow;
      weatherSound.wind = sample ? Math.min(3,Math.hypot(sample.windX,sample.windZ)/5) : state.wind * (0.4 + 0.6 * under);
      weatherSound.update(dt);
    }
  }
  // Haze: the sky sets fog for a ground-level game; scale it for a world you can see 30 km across. The analytic height
  // fog (no froxels) needs it cut hard; the froxel + far fog medium (6.25: ground mist + a 1.2 km haze layer) is
  // already scaled for distance, so there the slider is a plain ×2 at its 0.5 default.
  sky.fog.density *= state.haze * 0.08;
  sky.fogMul *= pipeline.settings.froxelFog ? state.haze * 2 : state.haze * 0.08;
  pipeline.render(dt);
  gpu.poll();
  if (statsOn && frames % 15 === 0) updateStats();
  frames++;
  if (frames % 15 === 0) {
    const s = pipeline.stats;
    statsEl.textContent = `v${ENGINE_VERSION} · ${(1000 / ema).toFixed(0)} fps · ${s.draws} draws`;
    const node = pipeline.postNodes.clouds as VolumetricCloudsNode | null;
    const base = cs.uniforms.baseAlt.value as number, top = cs.uniforms.topAlt.value as number;
    const y = camera.position.y;
    const where = y < base ? 'below the deck' : y <= top ? 'inside the deck' : 'above the deck';
    const sa = sky.sunAngles();
    if (state.sunFollow) { state.sunAz = sa.azimuth; state.sunEl = sa.elevation; if (frames % 30 === 0) refreshAll(); }
    hudEl.textContent = (storm ? `${storm.snowFraction?'Snow':'Rain'} ${Math.round((storm.snowFraction? sky.localWeather?.snow ?? 0 : sky.effectiveRain) * 100)}% · wind ${Math.round(Math.hypot(sky.localWeather?.windX ?? 0,sky.localWeather?.windZ ?? 0))} m/s · ${Math.floor(storm.time % 90)} s · ` : '') + `alt ${y.toFixed(0)} m · ${where} · ${speed.toFixed(0)} m/s · sun ${sa.azimuth.toFixed(0)}° / ${sa.elevation.toFixed(1)}°` +
      (node ? ` · rays 1/${node.lastBlock === 4 ? 16 : 4}${node.skippedFrames ? ` · skipped ${node.skippedFrames}` : ''}` : '');
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, ...pipeline.stats }),
  pipeline,
  sky,
  clouds: cs,
  storm,
  camera,
  look,
  state,
  applyLook,
  loadType: (n: string) => { loadType(n); applyLook(); refreshAll(); },
  goTo,
  photoScene,
  sea,
  runBench,
  timeClouds,
  setQuality: (q: Partial<CloudQuality>) => Object.assign(cs.quality, q),
  observer,
  getCloudMode: () => cloudMode,
  setCloudMode,
  applyMood,
  getCachedSky: () => cachedSky,
  getCachedSkyError: () => cachedSkyLoadErr,
  getGpuTimes: () => ({
    supported: gpu.supported,
    totalMs: frameGpuMs(),
    sections: Object.fromEntries(gpu.ms.entries()),
  }),
  clearGpuTimes: () => { gpu.ms.clear(); gpu.total = 0; if (pipeline.gpuTimer) pipeline.gpuTimer.total = 0; },
  measureCachedSky: async (rounds = 3) => {
    const inst = cachedSky;
    if (!inst) return null;
    pauseLoop = true;
    try {
      await gpuSync();
      // Compile / warm up all strips once with rAF paused so nothing else touches the queue.
      const tComp0 = performance.now();
      inst.buildFullNow(renderer as unknown as THREE.Renderer, camera.position);
      await gpuSync();
      const fullWarmMs = performance.now() - tComp0;

      // Also time 1 full panorama synchronously to cross-check scissor selectivity (must be ~S× a single strip!).
      const tFull0 = performance.now();
      inst.buildFullNow(renderer as unknown as THREE.Renderer, camera.position);
      await gpuSync();
      const fullSyncMs = performance.now() - tFull0;

      const stripTimesMs: number[] = new Array(inst.stripCount).fill(Infinity);
      const useTs = gpu.supported;
      const stripTimer = useTs ? new THREE.GPUTimer(renderer) : null;
      for (let r = 0; r < rounds; r++) {
        for (let s = 0; s < inst.stripCount; s++) {
          let ms: number;
          if (stripTimer) {
            const BATCH = 4;
            stripTimer.begin();
            for (let b = 0; b < BATCH; b++) inst.renderStripOnly(renderer as unknown as THREE.Renderer, s);
            const res = await stripTimer.end();
            ms = res && typeof res.delta === 'number' && isFinite(res.delta) && res.delta > 0 ? res.delta / BATCH : NaN;
          } else {
            await gpuSync();
            const t0 = performance.now();
            inst.renderStripOnly(renderer as unknown as THREE.Renderer, s);
            await gpuSync();
            ms = performance.now() - t0;
          }
          if (Number.isFinite(ms) && ms < stripTimesMs[s]) stripTimesMs[s] = ms;
        }
      }
      const valid = stripTimesMs.map((v) => (Number.isFinite(v) ? v : 0));
      const sorted = [...valid].sort((a, b) => a - b);
      const medianMs = sorted[Math.floor(sorted.length / 2)];
      let worstStripIndex = 0;
      let worstStripMs = -1;
      let totalMs = 0;
      for (let i = 0; i < valid.length; i++) {
        totalMs += valid[i];
        if (valid[i] > worstStripMs) { worstStripMs = valid[i]; worstStripIndex = i; }
      }
      return {
        method: useTs ? 'timestamp-query' : 'queue-sync',
        width: inst.width,
        height: inst.height,
        stripCount: inst.stripCount,
        balanceStrips: inst.balanceStrips,
        warpK: inst.warpK,
        lowSteps: inst.lowSteps,
        midSteps: inst.midSteps,
        lightTaps: inst.lightTaps,
        memoryBytes: inst.memoryBytes,
        compileMs: inst.compileMs,
        fullWarmMs,
        fullSyncMs,
        medianMs,
        meanStripMs: totalMs / valid.length,
        worstStripMs,
        worstStripIndex,
        worstStripRange: inst.stripRanges[worstStripIndex],
        fullPictureMs: totalMs,
        cycleSecondsAt60fps: inst.stripCount / 60,
        stripTimesMs: valid,
        displayedState: inst.getDisplayedState(),
      };
    } finally {
      pauseLoop = false;
    }
  },
  /** Point the view along a world direction (6.19: for screenshots of sky objects). */
  lookDir: (x: number, y: number, z: number) => {
    tour = false;
    const l = Math.hypot(x, y, z) || 1;
    look.yaw = Math.atan2(-x, -z);
    look.pitch = THREE.MathUtils.clamp(Math.asin(y / l), -0.3, 1.45);
  },
  /** World direction of a J2000 equatorial unit vector on the current sky. */
  skyDir: (v: ArrayLike<number>) => {
    const c = sky.ephemeris.celestial;
    return [0, 1, 2].map((r) => c[r] * v[0] + c[3 + r] * v[1] + c[6 + r] * v[2]);
  },
};
