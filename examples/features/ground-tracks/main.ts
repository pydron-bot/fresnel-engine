import { measuring, meter } from '../compare/measure';
/**
 * Feature page: ground that remembers. A small car and a walker leave tire tracks and boot prints in snow, sand, mud and
 * grass. They drive by themselves; press and hold anywhere and the car comes to your finger.
 * URL: `?ground=snow|sand|mud|grass`, `?weather=0`, `?view=above`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { buildReactingGround } from 'fresnel-engine/experimental';
import { agxGradeNode, createAgxGradeUniforms, EngineLoop } from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { WeatherSystem } from '../../../src/vfx/weather';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';
import { moments, startAgain } from '../moments';
import { buildGround, centreOf, kindAt, KINDS, landHeight, LANE, type Kind } from './ground';
import { buildAround, buildCar, buildSpray, buildWalker, WHEEL } from './things';

const load = startLoading('ground-tracks', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm], { recovers: true });
await load.step('renderer');
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.15, 900);
/** The film: clear colours and a good black, in place of the plain curve. */
const grade = createAgxGradeUniforms({ saturation: 1.04, contrast: 1.12, violetShadows: 0.5, roseHighlights: 0.6, pinkMids: 0.3 });
let loop: EngineLoop | null = null;
const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  // The ruts are shaded from the map. Occlusion and contact shadows from the screen only add level lines on flat sand.
  settings: { froxelFog: false, clouds: 'off', bloom: 'energy-conserving', lens: false, ao: false, contactShadows: false },
  bloomStrength: 0.35,
  toneMapNode: (hdr) => agxGradeNode(hdr, grade),
  onFatal: load.fail,
  onLost: () => lost(),
});
const tier = pipeline.tier, small = tier === 'phone' || tier === 'low', renderer = pipeline.renderer, canvas = renderer.domElement;
canvas.style.touchAction = 'none';
/** A lost GPU: a fresh start with the same address. */
function lost(): void {
  loop?.stop();
  startAgain('ground-tracks');
}

await load.step('scene');
const sky = new GameSky(scene, pipeline, { hour: 9, clouds: false });

/** How each ground is lit: where the sun stands (always low, so that tracks throw shadows), and the air. */
const LOOKS: Record<Kind, { azimuth: number; elevation: number; haze: number; sun: number; env: number; exposure: number; weather: string }> = {
  snow: { azimuth: 205, elevation: 16, haze: 0.22, sun: 1.9, env: 0.38, exposure: 0.34, weather: 'Snow falls and fills the tracks' },
  sand: { azimuth: 232, elevation: 16, haze: 0.22, sun: 2.2, env: 0.4, exposure: 0.35, weather: 'Waves wash the beach' },
  mud: { azimuth: 160, elevation: 17, haze: 0.7, sun: 2, env: 0.5, exposure: 0.42, weather: 'Rain' },
  grass: { azimuth: 238, elevation: 17, haze: 0.3, sun: 2.2, env: 0.38, exposure: 0.34, weather: 'A light shower' },
};
const asked = new URLSearchParams(location.search).get('ground') as Kind | null;
let kind: Kind = asked && KINDS.includes(asked) ? asked : 'snow', weatherOn = true, above = false, walkerOn = true;

const tracks = buildReactingGround(renderer, scene, {
  phone: small, attachOverlay: false, windowSize: 60, resolution: tier === 'high' || tier === 'ultra' ? 2048 : 1024, laneWidth: LANE, maxStamps: 256, kindAt: (x) => kindAt(x),
});
// Tracks here live as long as a visit lasts, except where the page's weather takes them.
tracks.setKindParams('grass', { depthFadeSec: 40, rimFadeSec: 26, exposeFadeSec: 48 });
const ground = buildGround(tracks, small);
scene.add(ground.mesh, ground.grass);
const car = buildCar(scene, small), walker = buildWalker(scene, small), spray = buildSpray(scene, small ? 120 : 320), around = buildAround(scene, small);
const weather = new WeatherSystem(scene, small ? 500 : 1500, small ? 420 : 1300, { rainStyle: 'fine' });

// ---- Where to go. By itself the car draws a flower round the walker; a held pointer calls it over.
const aim = new THREE.Vector3(), ray = new THREE.Raycaster(), spot = new THREE.Vector2(), hold = { on: false, x: 0, y: 0, until: 0 };
const keys = new Set<string>();
let clock = 0, leaf = 0, path = 0;
const centre = () => centreOf[kind];
/** A point of the flower: petals that come close to the middle and swing out again. */
function flower(t: number, out: THREE.Vector3): void {
  const r = 12.4 + 5.6 * Math.cos(t * 2.4), wide = kind === 'sand' ? 1.12 : 1;
  out.set(centre() + Math.sin(t) * r * wide, 0, Math.cos(t) * r * (kind === 'sand' ? 0.8 : 1) - (kind === 'sand' ? 2.5 : 0));
}
function steer(dt: number): void {
  const s = car.state;
  let turn = 0, want = 7.2;
  const drivenBy = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
  const pedal = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  if (drivenBy || pedal) {
    hold.until = clock + 3;
    turn = drivenBy;
    want = pedal < 0 ? -3 : 9;
  } else {
    if (hold.on) {
      ray.setFromCamera(spot.set((hold.x / innerWidth) * 2 - 1, 1 - (hold.y / innerHeight) * 2), camera);
      const { origin, direction } = ray.ray;
      const t = direction.y < -0.02 ? (origin.y - s.y) / -direction.y : 60;
      aim.copy(origin).addScaledVector(direction, Math.min(60, t));
      hold.until = clock + 1.2;
    } else if (clock > hold.until) {
      flower(path, aim);
      // The point waits when the car is far from it, and runs ahead when it is close.
      const away = Math.hypot(aim.x - s.x, aim.z - s.z);
      path += dt * Math.max(0, Math.min(1.5, (7.5 - away) * 0.3 + 0.42));
      flower(path, aim);
    }
    const dx = aim.x - s.x, dz = aim.z - s.z, away = Math.hypot(dx, dz);
    let off = Math.atan2(dx, dz) - s.yaw;
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
    turn = Math.max(-1, Math.min(1, off * 1.9));
    want = hold.on || clock < hold.until ? Math.min(10, away * 1.3) : 7.2;
    if (Math.abs(off) > 1.3) want = Math.min(want, 5);
    if ((hold.on || clock < hold.until) && away < 1.6) want = 0;
  }
  // Nobody leaves the clearing.
  const out = Math.hypot(s.x - centre(), s.z);
  if (out > 27) {
    let home = Math.atan2(centre() - s.x, -s.z) - s.yaw;
    home -= Math.round(home / (Math.PI * 2)) * Math.PI * 2;
    turn = Math.max(-1, Math.min(1, home * 2));
    want = Math.min(want, 5);
  }
  car.drive(dt, turn, want, kind, tracks);
}
function stroll(dt: number): void {
  const w = walker.state;
  // A small round of its own inside the flower, with a stop now and then to look at the car.
  leaf += dt;
  const r = 4.2 + 1.5 * Math.sin(leaf * 0.21), t = leaf * 0.2, tx = centre() + Math.sin(t) * r, tz = Math.cos(t) * r - (kind === 'sand' ? 2 : 0);
  const dx = tx - w.x, dz = tz - w.z, away = Math.hypot(dx, dz);
  let want = Math.min(1.35, away * 0.9), yaw = Math.atan2(dx, dz);
  const cx = w.x - car.state.x, cz = w.z - car.state.z, near = Math.hypot(cx, cz);
  if (near < 3.4) {
    yaw = Math.atan2(cx, cz);
    want = 1.9;
  } else if (Math.sin(leaf * 0.36) > 0.9) want = 0;
  walker.walk(dt, yaw, want, tracks);
}

// ---- What the wheels throw up
const DUST: Record<Kind, [number, number, number, number]> = { snow: [0.86, 0.9, 0.97, 0.42], sand: [0.78, 0.6, 0.42, 0.24], mud: [0.12, 0.08, 0.05, 0.75], grass: [0.3, 0.26, 0.12, 0.4] };
let owed = 0;
const hub = new THREE.Vector3();
function throwUp(dt: number): void {
  const s = car.state, hard = Math.min(1, Math.abs(s.speed) / 8) * (0.35 + s.slip * 1.4);
  owed += dt * hard * (small ? 34 : 95);
  const [r, g, b, a] = DUST[kind];
  while (owed > 1) {
    owed--;
    const i = 2 + (Math.random() < 0.5 ? 0 : 1);
    car.wheelAt(i, hub);
    const back = -(1.2 + Math.random() * 2.4), side = (Math.random() - 0.5) * 1.6 + (i & 1 ? 0.6 : -0.6) * (0.4 + s.slip);
    const fine = kind === 'snow' || kind === 'sand', big = fine ? 0.16 + Math.random() * 0.2 : 0.018 + Math.random() * 0.04;
    spray.throwUp(
      hub.x - Math.sin(s.yaw) * 0.35, landHeight(kind, hub.x, hub.z) + 0.1, hub.z - Math.cos(s.yaw) * 0.35,
      Math.sin(s.yaw) * back + Math.cos(s.yaw) * side + s.vx * 0.3, 0.9 + Math.random() * (fine ? 1.5 : 2.8), Math.cos(s.yaw) * back - Math.sin(s.yaw) * side + s.vz * 0.3,
      fine ? 0.7 + Math.random() * 0.9 : 0.6 + Math.random() * 0.4, big, fine ? big * (kind === 'sand' ? 4.4 : 3.4) : big, r, g, b, a * (0.5 + Math.random() * 0.5));
  }
}

// ---- The camera goes along with the car, and never turns quickly
const look = new THREE.Vector3(), eye = new THREE.Vector3();
let bearing = 0.6, zoom = 1, settled = false;
function view(dt: number): void {
  const s = car.state, tall = innerWidth / innerHeight < 0.8, { top, bottom, left, right } = lab.insets(), k = settled ? 1 - Math.exp(-dt * 1.5) : 1;
  // From the sunny side's far edge: towards the light every rut has a bright and a dark wall.
  // On the beach it stays on the land side, with the sea beyond.
  if (kind === 'sand') bearing = 2.55 + 0.42 * Math.sin(clock * 0.045);
  else bearing += dt * 0.035;
  const mid = above ? 0 : 0.55, tx = centre() + (s.x - centre()) * mid, tz = s.z * mid;
  if (above) {
    eye.set(centre() + 0.01, 47 * zoom * (tall ? 1.5 : 1), kind === 'sand' ? 15 : 13);
    look.lerp(hub.set(centre(), 0, 0), k);
  } else {
    const away = (tall ? 19.5 : 13.5) * zoom;
    eye.set(tx + Math.sin(bearing) * away, 0, tz + Math.cos(bearing) * away);
    if (kind === 'sand') eye.z = Math.min(eye.z, 13);
    eye.y = Math.max(landHeight(kind, eye.x, eye.z) + 1.7, s.y * 0.5 + (tall ? 8 : 4.9) * zoom);
    look.lerp(hub.set(tx * 0.45 + s.x * 0.55, s.y + 0.6, tz * 0.45 + s.z * 0.55), k);
  }
  camera.position.lerp(eye, settled ? 1 - Math.exp(-dt * 1.2) : 1);
  camera.position.y = Math.max(camera.position.y, landHeight(kind, camera.position.x, camera.position.z) + 1.3);
  settled = true;
  camera.up.set(0, 1, above ? -0.001 : 0);
  camera.lookAt(look);
  const w = innerWidth, h = innerHeight;
  camera.setViewOffset(w, h, (right - left) / 2, (bottom - Math.min(top, 60)) / 2, w, h);
}

const env = { wetness: 0.2, snowRate: 0, waveFrontZ: 14, waveActive: true };
/** One step of everything that leaves a mark. */
function move(dt: number): void {
  clock += dt;
  steer(dt);
  if (walkerOn) stroll(dt);
  env.snowRate = kind === 'snow' && weatherOn ? 0.09 : 0;
  // The sea comes up the beach every eleven seconds: quickly up, slowly back.
  const t = (clock / 11) % 1, tide = t < 0.32 ? Math.sin((t / 0.32) * Math.PI * 0.5) : Math.cos(((t - 0.32) / 0.68) * Math.PI * 0.5) ** 1.4;
  env.waveFrontZ = weatherOn ? 15.5 - 6.6 * tide : 17;
  env.wetness = kind === 'mud' ? 0.9 : 0.15;
}

function go(next: Kind): void {
  kind = next;
  for (const k of KINDS) around[k].visible = k === kind;
  ground.setKind(kind);
  tracks.clear();
  spray.clear();
  const L = LOOKS[kind];
  sky.sunOverride = { azimuth: L.azimuth, elevation: L.elevation };
  sky.sunIntensity = L.sun;
  sky.envIntensity = L.env;
  sky.hemiIntensity = 0.32;
  grade.setExposure(L.exposure);
  settled = false;
  bearing = ((310 - L.azimuth) * Math.PI) / 180;
  path = 0.4;
  flower(path, aim);
  car.place(aim.x, aim.z, 1.7);
  walker.place(centre() + 1, kind === 'sand' ? 1 : 3, 0.8);
  // Somebody has been here for a minute already: the ground has something to tell from the first picture on.
  // Compare follows the same drive before shutter release on all five levels.
  const rounds = small && !measuring ? 42 : 56;
  for (let i = 0; i < rounds; i++) {
    for (let j = 0; j < 20; j++) move(0.05);
    ground.uFront.value = env.waveFrontZ;
    tracks.update(0.02, centre(), 0, env);
  }
  weather.setMode(!weatherOn ? 'clear' : kind === 'snow' ? 'snow' : kind === 'mud' || kind === 'grass' ? 'rain' : 'clear', true);
  weather.setDensity(kind === 'grass' ? 0.25 : 0.7);
  row?.mark(kind);
}

const captureFrames=meter(pipeline);
const lab = createLab('ground-tracks', [
  { kind: 'toggle', id: 'weather', label: 'Weather and waves', value: true, onChange: (v) => { weatherOn = v; weather.setMode(!v ? 'clear' : kind === 'snow' ? 'snow' : kind === 'sand' ? 'clear' : 'rain'); } },
  { kind: 'toggle', id: 'above', label: 'Seen from above', value: false, hotkey: 'KeyV', onChange: (v) => { above = v; } },
  { kind: 'toggle', id: 'walker', label: 'The walker', value: true, onChange: (v) => { walkerOn = v; } },
  { kind: 'slider', id: 'zoom', label: 'Distance', min: 0.55, max: 1.6, step: 0.05, value: 1, unit: '×', onInput: (v) => { zoom = v; } },
  { kind: 'buttons', buttons: [{ id: 'smooth', label: 'Smooth the ground', onClick: () => tracks.clear() }] },
], { tier });
lab.setBackend(pipeline.backendName);
// The ground is the page: the panel waits until it is asked for.
lab.panel.classList.add('collapsed');
const choose = (next: Kind) => {
  if (next === kind) return;
  const q = new URLSearchParams(location.search);
  if (next === 'snow') q.delete('ground');
  else q.set('ground', next);
  history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
  row?.hush();
  void row?.behindVeil(() => go(next));
};
let row: ReturnType<typeof moments> | null = moments(
  [{ id: 'snow', label: 'Snow' }, { id: 'sand', label: 'Beach' }, { id: 'mud', label: 'Mud' }, { id: 'grass', label: 'Meadow' }],
  'Press and hold: the car comes to you', (id) => choose(id as Kind));

const press = (e: PointerEvent) => {
  hold.on = true;
  hold.x = e.clientX;
  hold.y = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  row?.hush();
};
canvas.addEventListener('pointerdown', press);
canvas.addEventListener('pointermove', (e) => {
  if (!hold.on) return;
  hold.x = e.clientX;
  hold.y = e.clientY;
});
for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(end, () => { hold.on = false; });
canvas.addEventListener('wheel', (e) => lab.set('zoom', Math.max(0.55, Math.min(1.6, zoom * Math.exp(e.deltaY * 0.0008)))), { passive: true });
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  keys.add(e.code);
  if (e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

lab.apply();
const frameExtra = { fogMul: 1 };
let frames = 0, stamps = 0;
function draw(dt: number): void {
  tracks.update(dt, centre(), 0, env);
  stamps = tracks.stats.stampsThisFrame;
  const sink = kind === 'grass' ? 0.02 : kind === 'sand' ? 0.05 : 0.08;
  car.pose(kind, sink);
  walker.pose(kind, clock, car.state.x, car.state.z, sink * 0.8);
  throwUp(dt);
  spray.update(dt, kind === 'mud' || kind === 'grass' ? 9 : 0.9, kind === 'mud' || kind === 'grass' ? 0.3 : 1.9);
  view(dt);
  ground.follow(car.state.x, car.state.z, look.x, look.z);
  ground.uTime.value = clock;
  ground.uFront.value = env.waveFrontZ;
  ground.uSun.value.copy(sky.sunDir);
  weather.update(dt, camera.position, 1.2, 0.5, { night: 0 });
  sky.update(camera.position, dt);
  frameExtra.fogMul = LOOKS[kind].haze;
  pipeline.render(dt, undefined, frameExtra);
}

// Everything that any of the four grounds draws is compiled before the first picture.
go(kind);
for (const k of KINDS) around[k].visible = true;
ground.grass.visible = true;
car.pose(kind, 0);
walker.pose(kind, 0, 0, 0, 0);
view(0);
sky.update(camera.position, 0);
await load.step('shaders');
await tracks.prepare(renderer);
await pipeline.prewarm({ onProgress: load.prewarmProgress });
lab.apply();
go(kind);

loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) { move(dt); },
  onRender(dt, _alpha, emaMs) {
    draw(dt);
    if (frames++ % 20 === 0) {
      const s = pipeline.stats;
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris`);
    }
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  pipeline, sky, lab, tracks, car: car.state, walker: walker.state, ground, camera, loop, grade, go, choose, wheel: WHEEL,
  /** Some seconds in one go, then one picture: for scripts on slow machines. */
  ahead(seconds: number) { for (let t = 0; t < seconds; t += 1 / 30) { move(1 / 30); draw(1 / 30); } },

  stats: () => ({ backend: pipeline.backendName, tier, kind, frames, stamps, ...pipeline.stats, map: tracks.stats }),
};
