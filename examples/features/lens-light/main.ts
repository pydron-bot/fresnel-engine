import { measuring, meter } from '../compare/measure';
/**
 * Feature page: light in the lens. One harbour road, four moments: the sun behind a lighthouse, lamps in the mist, cars
 * in the rain at night, a rainbow after the shower. Lens flares, the beam of the lighthouse, halos, wet reflections and
 * bloom, all from lights that are really there.
 * URL: `?moment=sunset|mist|rain|rainbow`, `?stay=1` (do not move on), `?flares=`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { drawCarLights } from '../../../src/vfx/carLights';
import { WeatherSystem } from '../../../src/vfx/weather';
import { addClusteredLighting, agxGradeNode, ClusteredLightManager, createAgxGradeUniforms, EngineLoop, emitLampHalos, FLARES, GLOW, GlowSprites, lampHaloAmount, LensFlares } from '../../../src/index';
import { yieldToPaint } from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { STAGE, startLoading } from '../loading';
import { moments, startAgain } from '../moments';
import { createLab } from '../shell';
import { buildPlace, carGeometry, LAMP_H, lamps, LIGHTHOUSE } from './place';

const load = startLoading('lens-light', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm], { recovers: true });
await load.step('renderer');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, 0.2, 1500);
/** The film: clear colours and a good black, in place of the plain curve. */
const grade = createAgxGradeUniforms({ saturation: 1.04, contrast: 1.12, violetShadows: 0.5, roseHighlights: 0.6, pinkMids: 0.3 });
let loop: EngineLoop | null = null;
const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  settings: { froxelFog: false, clouds: 'off', bloom: 'energy-conserving', lens: false, horizonHaze: true },
  bloomStrength: 0.5,
  toneMapNode: (hdr) => agxGradeNode(hdr, grade),
  onFatal: load.fail,
  onLost: () => lost(),
});
const tier = pipeline.tier, small = tier === 'phone' || tier === 'low', rich = tier === 'high' || tier === 'ultra';
/** A lost GPU: a fresh start with the same address. */
function lost(): void {
  loop?.stop();
  startAgain('lens-light');
}

await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: 18, clouds: false, envSource: 'atmosphere', shadowHalfSpan: 46 });
const place = buildPlace(small);
scene.add(place.group);

/** What makes a moment. Everything between two of them is mixed, so the evening can go from one to the next. */
interface Air {
  /** Where the sun stands, degrees. */
  azimuth: number;
  elevation: number;
  /** 0 day … 1 dark: lamps, windows, headlights. */
  dark: number;
  rain: number;
  wet: number;
  mist: number;
  fog: number;
  exposure: number;
  env: number;
  beam: number;
  /** The rainbow, on the clouds. */
  bow: number;
  /** The bank of mist in the distance: how thick, and its colour (linear). */
  bank: number;
  hue: [number, number, number];
  /** High clouds: how many, their colour towards the sun and away from it (linear). */
  cloud: number;
  glow: [number, number, number];
  grey: [number, number, number];
  /** Eye and what it looks at. */
  eye: [number, number, number];
  look: [number, number, number];
}
type Id = 'sunset' | 'mist' | 'rain' | 'rainbow';
const AIR: Record<Id, Air> = {
  sunset: { azimuth: 341.5, elevation: 3.6, dark: 0.4, rain: 0, wet: 0, mist: 0.02, fog: 0.22, exposure: 0.27, env: 0.55, beam: 0.05, bow: 0, bank: 0, hue: [0.3, 0.2, 0.14], cloud: 0.62, glow: [3.4, 1.35, 0.5], grey: [0.62, 0.42, 0.5], eye: [-5.7, 2.5, 7], look: [-17, 7, -60] },
  mist: { azimuth: 331, elevation: -4.5, dark: 1, rain: 0, wet: 0.35, mist: 0.95, fog: 4.5, exposure: 0.45, env: 0.9, beam: 0.7, bow: 0, bank: 0.92, hue: [0.085, 0.1, 0.135], cloud: 0.6, glow: [0.2, 0.09, 0.07], grey: [0.05, 0.055, 0.085], eye: [-5.9, 2.3, 22], look: [-13, 6.4, -60] },
  rain: { azimuth: 325, elevation: -11, dark: 1, rain: 0.9, wet: 1, mist: 0.5, fog: 1.6, exposure: 0.42, env: 0.7, beam: 0.34, bow: 0, bank: 0.55, hue: [0.045, 0.055, 0.085], cloud: 1, glow: [0.04, 0.036, 0.05], grey: [0.03, 0.036, 0.058], eye: [-2.9, 1.7, 21.5], look: [-1.9, 2.9, -30] },
  rainbow: { azimuth: 11.5, elevation: 12, dark: 0.06, rain: 0.8, wet: 0.9, mist: 0.2, fog: 0.6, exposure: 0.3, env: 0.7, beam: 0, bow: 1.7, bank: 0.2, hue: [0.3, 0.33, 0.37], cloud: 1, glow: [1.2, 0.95, 0.75], grey: [0.3, 0.33, 0.42], eye: [-5.7, 2.3, -76], look: [-15, 16, 20] },
};
const ORDER: Id[] = ['sunset', 'mist', 'rain', 'rainbow'];
const now: Air = structuredClone(AIR.sunset), from: Air = structuredClone(AIR.sunset);
const params = new URLSearchParams(location.search);
let id: Id = ORDER.includes(params.get('moment') as Id) ? (params.get('moment') as Id) : 'sunset';
let since = 0, change = 1, length = 1, stay = params.has('moment');

// ---- Real light on the ground: a spot under every lamp, two per car, the same ones all the time.
const lights = new ClusteredLightManager({ tier });
for (const m of place.lit) addClusteredLighting(m, lights);
pipeline.attachClusteredLights(lights);
const spots = Array.from({ length: lamps.length / 2 }, (_, i) =>
  lights.addLight({ kind: 'spot', position: [lamps[i * 2], LAMP_H, lamps[i * 2 + 1]], direction: [0, -1, 0], color: 0xffb66a, intensity: 0, radius: 13, innerAngle: 0.5, outerAngle: 1.15 }));

// ---- Cars that come out of the haze, pass and are gone
const dims = { halfWidth: 0.95, front: 2.1, rear: 2.1, height: 1.48, lampX: 0.62 };
const cars = [0xb7372c, 0x2f6177, 0xe0d8c8, 0xd59a37].slice(0, small ? 3 : 4).map((hex, i) => {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.15, side: THREE.DoubleSide });
  if (!small) addClusteredLighting(mat, lights);
  const mesh = new THREE.Mesh(carGeometry(hex), mat);
  mesh.castShadow = true;
  scene.add(mesh);
  // Two come towards the camera, the others go away from it.
  const towards = i % 2 === 0;
  const beam = lights.addLight({ kind: 'spot', position: [0, 0.7, 0], direction: [0, -0.1, towards ? 1 : -1], color: 0xffe3b8, intensity: 0, radius: 34, innerAngle: 0.16, outerAngle: 0.46 });
  return { mesh, beam, towards, z: -30 - i * 41, speed: 8.4 + (i % 3) * 0.7, lit: { dims, x: 0, z: 0, sin: 0, cos: towards ? 1 : -1, heading: towards ? 0 : Math.PI, floor: 0, beams: 0, brake: 0, speed: 8, siren: false } };
});

const glows = new GlowSprites(small ? 160 : 420);
scene.add(glows.mesh);
const flares = new LensFlares({ tier });
pipeline.setLateLayer(flares);
const weather = new WeatherSystem(scene, small ? 700 : 2200, 4, { rainStyle: 'fine' });
const fall = { rain: 0, snow: 0, wetness: 0, cover: 0 };

const LEVELS = ['azimuth', 'elevation', 'dark', 'rain', 'wet', 'mist', 'fog', 'exposure', 'env', 'beam', 'bow', 'bank', 'cloud'] as const, TINTS = ['hue', 'glow', 'grey'] as const;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
function blend(k: number): void {
  const to = AIR[id];
  for (const key of LEVELS) now[key] = mix(from[key], to[key], k);
  for (let i = 0; i < 3; i++) {
    now.eye[i] = mix(from.eye[i], to.eye[i], k);
    now.look[i] = mix(from.look[i], to.look[i], k);
    for (const key of TINTS) now[key][i] = mix(from[key][i], to[key][i], k);
  }
}
function start(next: Id, seconds: number): void {
  Object.assign(from, now, { eye: [...now.eye], look: [...now.look], hue: [...now.hue], glow: [...now.glow], grey: [...now.grey] });
  id = next;
  // At once is finished: 0 s into a change of 0 s has no share, and one NaN here would leave the picture black for good.
  change = seconds > 0 ? 0 : 1;
  length = seconds;
  since = 0;
  if (change === 1) blend(1);
  row.mark(next);
}
const show = (next: Id) => {
  stay = true;
  row.hush();
  if (next !== id) void row.behindVeil(() => start(next, 0));
};

const captureFrames=meter(pipeline);
const lab = createLab('lens-light', [
  { kind: 'slider', id: 'flares', label: 'Flares', min: 0, max: 2.5, step: 0.05, value: 1, unit: '×', onInput: (v) => { flares.strength = v; } },
  { kind: 'slider', id: 'halo', label: 'Halos round lamps', min: 0, max: 2, step: 0.05, value: 1, unit: '×', onInput: (v) => { halo = v; } },
  { kind: 'slider', id: 'bloom', label: 'Bloom', min: 0, max: 1.5, step: 0.05, value: 0.5, onInput: (v) => pipeline.setBloomStrength(v) },
  { kind: 'toggle', id: 'calm', label: 'Calm lights (no rays, slow fading)', value: matchMedia('(prefers-reduced-motion: reduce)').matches, onChange: (v) => { flares.calm = v; } },
  { kind: 'toggle', id: 'traffic', label: 'Cars', value: true, onChange: (v) => { traffic = v; } },
], { tier });
lab.setBackend(pipeline.backendName);
// The view is the page: the panel waits until it is asked for.
lab.panel.classList.add('collapsed');
let halo = 1, traffic = true;
const row = moments([{ id: 'sunset', label: 'Low sun' }, { id: 'mist', label: 'Mist' }, { id: 'rain', label: 'Night rain' }, { id: 'rainbow', label: 'Rainbow' }], 'The evening goes on by itself. Drag to look around', (m) => show(m as Id));

// ---- Looking: a slow walk along the quay, and the pointer turns the head
const canvas = pipeline.renderer.domElement, eye = new THREE.Vector3(), look = new THREE.Vector3(), side = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
canvas.style.touchAction = 'none';
let yaw = 0, pitch = 0, wantYaw = 0, wantPitch = 0, held: { x: number; y: number; yaw: number; pitch: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  held = { x: e.clientX, y: e.clientY, yaw: wantYaw, pitch: wantPitch };
  canvas.setPointerCapture(e.pointerId);
  row.hush();
});
canvas.addEventListener('pointermove', (e) => {
  if (!held) return;
  wantYaw = held.yaw + ((e.clientX - held.x) / Math.max(innerWidth, 500)) * 2.4;
  wantPitch = Math.max(-0.35, Math.min(0.5, held.pitch + ((e.clientY - held.y) / innerHeight) * 1.1));
});
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(end, () => { held = null; });

function view(dt: number, t: number): void {
  const aspect = innerWidth / innerHeight, { left, right, top, bottom } = lab.insets(), k = 1 - Math.exp(-dt * 7);
  yaw += (wantYaw - yaw) * k;
  pitch += (wantPitch - pitch) * k;
  // Sideways past lamps and rails, so that they pass in front of the sun and the lights.
  const sway = flares.calm ? 0 : 1;
  eye.set(now.eye[0] + Math.sin(t * 0.21) * 0.95 * sway, now.eye[1] + Math.sin(t * 0.13 + 1) * 0.16 * sway, now.eye[2] - Math.sin(t * 0.1) * 2.4 * sway);
  look.fromArray(now.look).sub(eye).normalize();
  look.applyAxisAngle(UP, yaw);
  look.applyAxisAngle(side.crossVectors(look, UP).normalize(), pitch);
  camera.position.copy(eye);
  camera.lookAt(look.add(eye));
  // The rainbow is a wide arc: give a narrow screen more height, and a wide one its width.
  const wide = id === 'rainbow' ? 74 : 62;
  camera.fov = Math.max(id === 'rainbow' ? 58 : 46, Math.min(id === 'rainbow' ? 86 : 66, (2 * Math.atan(Math.tan((wide * Math.PI) / 360) / aspect) * 180) / Math.PI));
  camera.aspect = aspect;
  camera.setViewOffset(innerWidth, innerHeight, (right - left) / 2, (bottom - Math.min(top, 60)) / 2, innerWidth, innerHeight);
}

const flat = () => 0, always = () => true;
const sunFlare = { key: 'sun', kind: { ...FLARES.sun, size: 0.58, glow: 1.0, rays: 0.6, ghosts: 5, ghost: 0.17 }, far: true, x: 0, y: 0, z: 0, level: 1, r: 1, g: 0.8, b: 0.5 };
const towerFlare = { key: 'tower', kind: { ...FLARES.spotlight, glow: 0.7, rays: 0.24, ghost: 0.04, beam: [4, 26] as const }, x: LIGHTHOUSE.x, y: LIGHTHOUSE.lamp, z: LIGHTHOUSE.z, dx: 0, dy: 0, dz: 1, level: 1, r: 1, g: 0.86, b: 0.6 };
const lampFlares = Array.from({ length: lamps.length / 2 }, (_, i) => ({ key: i, kind: FLARES.lamp, x: lamps[i * 2], y: LAMP_H, z: lamps[i * 2 + 1], level: 0, r: 1, g: 0.72, b: 0.38 }));
const headFlares = cars.flatMap((_, i) => [-1, 1].map((s) => ({ key: `car${i}${s}`, kind: FLARES.headlight, x: 0, y: 0.63, z: 0, dx: 0, dy: 0, dz: 1, level: 0, r: 1, g: 0.92, b: 0.76, s, i })));
const halos = { lampHeight: LAMP_H, reach: 150, maxHalos: small ? 12 : 26, compact: small, air: 0, strength: 0 };

let time = 0;
function shine(dt: number): void {
  const lit = THREE.MathUtils.smoothstep(now.dark, 0.2, 0.75);
  place.uNight.value = lit;
  place.uWet.value = now.wet;
  place.uTime.value = time;
  place.uAir.value = now.beam;
  place.uCloud.value = now.cloud;
  place.uBow.value = now.bow;
  place.uGlow.value.setRGB(now.glow[0], now.glow[1], now.glow[2]);
  place.uGrey.value.setRGB(now.grey[0], now.grey[1], now.grey[2]);
  place.uSun.value.copy(sky.sunDir);
  const turn = time * 0.42;
  place.turn(turn);
  for (const s of spots) s.intensity = lit * 26;
  const { x: ex, y: ey, z: ez } = camera.position;
  glows.begin();
  glows.setTime(time);
  glows.setEye(ex, ey, ez);
  for (let i = 0; i < cars.length; i++) {
    const c = cars[i], d = c.towards ? 1 : -1;
    c.z += c.speed * d * dt;
    if (c.towards && c.z > 74) c.z = -176;
    if (!c.towards && c.z < -176) c.z = 74;
    const x = c.towards ? -1.95 : 1.95, on = traffic ? lit : 0;
    c.mesh.visible = traffic;
    c.mesh.position.set(x, 0.05 + Math.sin(time * 9 + i * 2) * 0.004, c.z);
    c.mesh.rotation.y = c.towards ? 0 : Math.PI;
    c.lit.x = x;
    c.lit.z = c.z;
    c.lit.beams = on;
    c.beam.setPosition(x, 0.75, c.z + d * 2.2);
    c.beam.intensity = on * 60;
    if (traffic && lit > 0.02) drawCarLights(glows, c.lit, time, lit);
  }
  halos.air = Math.max(now.mist, now.rain * 0.7);
  halos.strength = lampHaloAmount(now.dark, now.rain, now.mist) * halo;
  emitLampHalos(glows, lamps, camera.position, flat, always, halos);
  // The pool of light under each lamp, on top of the real light: it is what wet air adds near the ground.
  if (lit > 0.05) for (let i = 0; i < lamps.length; i += 2) glows.addFlat(lamps[i], 0.09, lamps[i + 1], 0, 8, 8, 0.055 * lit, 0.036 * lit, 0.016 * lit, GLOW.disc);
  glows.end();

  flares.air = halos.air;
  flares.begin();
  const d = sky.sunDir;
  sunFlare.x = d.x; sunFlare.y = d.y; sunFlare.z = d.z;
  sunFlare.level = THREE.MathUtils.smoothstep(d.y, -0.03, 0.03) * (1 - now.rain * 0.8);
  if (sunFlare.level > 0) flares.offer(sunFlare);
  towerFlare.level = lit;
  if (lit > 0.02) {
    for (const s of [1, -1]) {
      // The beam cone points along −z at a turn of 0; the lamp dazzles when either beam sweeps over the camera.
      const bx = -Math.sin(turn) * s, bz = -Math.cos(turn) * s;
      if (bx * (ex - LIGHTHOUSE.x) + bz * (ez - LIGHTHOUSE.z) < 0) continue;
      towerFlare.dx = bx; towerFlare.dz = bz;
      flares.offer(towerFlare);
    }
    for (const l of lampFlares) {
      l.level = lit * 0.8;
      flares.offer(l);
    }
    if (traffic)
      for (const h of headFlares) {
        const c = cars[h.i], way = c.towards ? 1 : -1;
        h.x = c.lit.x + h.s * 0.62;
        h.z = c.z + way * 2.1;
        h.dz = way;
        h.level = lit;
        flares.offer(h);
      }
  }
  flares.update(dt, camera);
}

const frameExtra = { fogMul: 1 }, bankColor = new THREE.Color();
sky.horizonHazeColor = bankColor;
let frames = 0;
function draw(dt: number): void {
  time += dt;
  since += dt;
  if (change < 1) {
    change = Math.min(1, change + dt / length);
    blend(change * change * (3 - 2 * change));
  }
  // Left alone, the evening goes on: sun down, mist, rain; then a new day begins behind the veil.
  if (!stay && since > (id === 'sunset' ? 13 : 15)) {
    const next = ORDER[(ORDER.indexOf(id) + 1) % ORDER.length];
    since = 0;
    if (next === 'mist' || next === 'rain') start(next, 7);
    else void row.behindVeil(() => start(next, 0));
  }
  sky.sunOverride!.azimuth = now.azimuth;
  sky.sunOverride!.elevation = now.elevation;
  sky.rain = now.rain;
  sky.mist = now.mist * 0.6;
  grade.setExposure(now.exposure);
  sky.envIntensity = now.env;
  sky.horizonHaze = now.bank;
  bankColor.setRGB(now.hue[0], now.hue[1], now.hue[2]);
  frameExtra.fogMul = now.fog;
  view(dt, time);
  shine(dt);
  fall.rain = now.rain;
  fall.wetness = now.wet;
  weather.drive(fall);
  weather.update(dt, camera.position, 1.6, 0.8, { night: now.dark });
  sky.update(camera.position, dt);
  pipeline.render(dt, undefined, frameExtra);
}

sky.sunOverride = { azimuth: now.azimuth, elevation: now.elevation };
Object.assign(now, structuredClone(AIR.rain));
lab.apply();
// Compile with everything lit and raining, then begin.
view(0, 0);
sky.update(camera.position, 0);
shine(0);
weather.drive({ rain: 1, snow: 0, wetness: 1, cover: 0 });
weather.update(0.016, camera.position, 1, 1, { night: 1 });
await load.step('shaders');
await sky.prepareEnvironment(yieldToPaint);
if (rich) pipeline.set('ssr', true);
// Hidden things too: the stars come out later.
await pipeline.prewarm({ includeHidden: true, sliceMs: 60, onProgress: load.prewarmProgress, runtimeEffects: rich ? ['ssr'] : [] });
if (rich) pipeline.setSsr(1);
lab.apply();
start(id, 0);

loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate() {},
  onRender(dt, _alpha, emaMs) {
    draw(dt);
    if (frames++ % 20 === 0) {
      const s = pipeline.stats;
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${flares.drawn} flare parts`);
    }
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline, sky, grade, lab, flares, glows, place, now, camera, loop, draw, show, start,
  stats: () => ({ backend: pipeline.backendName, tier, moment: id, frames, flares: flares.drawn, glows: glows.drawn, ...pipeline.stats }),
};
