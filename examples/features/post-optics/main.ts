import { measuring, meter } from '../compare/measure';
/**
 * Feature page: reflections, god rays and lens. One `GamePipeline` post chain in a roofed hall with a polished
 * floor, lit by a low sun through five slots in its end wall: Hi-Z screen-space reflections, screen-space god rays,
 * shadowed volumetric light, physical bokeh depth of field, the lens pass (vignette, chromatic aberration, grain) and
 * energy-conserving bloom. Lens flares on the sun and on a searchlight that sweeps the hall, in one draw.
 * Strength sliders drive uniforms (no rebuild); the volumetric, DoF and lens switches rebuild the chain once.
 * URL: `?ssr=0`, `?ssrStr=`, `?rays=0`, `?vol=1`, `?haze=`, `?dof=1`, `?focus=`, `?fstop=`, `?lens=0`, `?bloom=`,
 * `?flares=0`, `?flareStr=`, `?beam=`, `?split=1`, `?sunEl=`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { abs, color, float, floor, fract, max, mix, positionWorld } from 'three/tsl';
import { EngineLoop, FLARES, LensFlares, type FlareKind } from '../../../src/index';
import { GamePipeline, GameSky } from '../../../src/webgpu';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('post-optics', [STAGE.renderer, STAGE.scene, STAGE.shaders, STAGE.warm]);
await load.step('renderer');

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, innerWidth / innerHeight, 0.2, 600);
const CAM_BASE = new THREE.Vector3(0, 2.3, 17);
const LOOK_AT = new THREE.Vector3(0, 3.4, -22);
camera.position.copy(CAM_BASE);
camera.lookAt(LOOK_AT);

const pipeline = await GamePipeline.create(scene, camera, {
  ...(measuring ? {renderer:{trackTimestamp:true}} : {}),
  // The page's own switches decide these; froxel fog off so the volumetric light runs as its own pass.
  settings: { froxelFog: false, clouds: 'off', bloom: 'energy-conserving' },
  bloomStrength: 0.6,
  onFatal: (m) => {
    load.fail(m);
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
await load.step('scene');
// Portrait screens: widen the vertical field of view so the hall's width (about 48° across) still fits.
const fitFov = () => {
  const aspect = innerWidth / Math.max(1, innerHeight);
  camera.fov = Math.max(52, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(24)) / aspect)));
  camera.updateProjectionMatrix();
};
addEventListener('resize', fitFov);
fitFov();
const tier = pipeline.tier;
const heavyOk = tier === 'high' || tier === 'ultra';
const sky = new GameSky(scene, pipeline, { hour: 17.6, clouds: false });
sky.sunOverride = { azimuth: 7, elevation: 4.5 };
// Inside a roofed hall the sky's fill would light everything evenly (IBL knows nothing of the roof): turn it down.
sky.envIntensity = 0.3;
sky.hemiIntensity = 0.35;

// ---- materials. `userData.reflectivity` (0..1: a number, `float(…)` or a TSL node) is what the SSR pre-pass reads:
// 0 skips the trace.
const floorMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.1, metalness: 0.0 });
const tile = positionWorld.xz.div(2.4);
const grout = max(abs(fract(tile.x).sub(0.5)), abs(fract(tile.y).sub(0.5))).greaterThan(0.48);
floorMat.colorNode = mix(mix(color(0x1a1e27), color(0x232833), fract(floor(tile.x).add(floor(tile.y)).mul(0.5)).mul(2)), color(0x0c0e12), grout.toFloat());
floorMat.userData.reflectivity = float(0.8);
const stoneMat = new THREE.MeshStandardNodeMaterial({ color: 0xb9ad98, roughness: 0.75 });
const darkStoneMat = new THREE.MeshStandardNodeMaterial({ color: 0x4a4640, roughness: 0.8 });
const chromeMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xe6e9ef, roughness: 0.12, metalness: 1, clearcoat: 0.6 });
chromeMat.userData.reflectivity = float(0.6);
const ceramicMat = new THREE.MeshPhysicalNodeMaterial({ color: 0xc0392b, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 });
const glow = (hex: number, k: number) => new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });

const add = (m: THREE.Mesh, x: number, y: number, z: number, shadow = true): THREE.Mesh => {
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  scene.add(m);
  return m;
};

// ---- polished floor
const ground = new THREE.Mesh(new THREE.PlaneGeometry(220, 220), floorMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// ---- a roofed hall: two rows of pillars with beams, neon strips on the inner faces, closed at the far end by a
// lattice gate that faces the low sun. The only direct sunlight comes in through the gate's gaps.
const HALL_Z0 = 20, GATE_Z = -22, HALL_H = 8.2, HALL_W = 7;
const hallLen = HALL_Z0 - GATE_Z;
for (const side of [-1, 1]) {
  add(new THREE.Mesh(new THREE.BoxGeometry(0.6, HALL_H, hallLen), stoneMat), side * (HALL_W + 0.3), HALL_H / 2, (HALL_Z0 + GATE_Z) / 2);
  add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, hallLen), darkStoneMat), side * 5.2, 7.3, (HALL_Z0 + GATE_Z) / 2);
}
add(new THREE.Mesh(new THREE.BoxGeometry(HALL_W * 2 + 1.2, 0.6, hallLen), darkStoneMat), 0, HALL_H + 0.3, (HALL_Z0 + GATE_Z) / 2);
const pillarGeo = new THREE.CylinderGeometry(0.42, 0.5, 7, 20);
const neonCols = [0xff2fb4, 0x22d3ff, 0xffb020];
for (const side of [-1, 1]) {
  for (let i = 0; i < 6; i++) {
    const z = 10 - i * 6;
    add(new THREE.Mesh(pillarGeo, stoneMat), side * 5.2, 3.5, z);
    if (i % 2 === 0) {
      add(new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.6, 0.08), glow(neonCols[(i / 2 + (side > 0 ? 1 : 0)) % 3], 7)), side * 4.66, 2.6, z, false);
    }
  }
}
// The end wall: solid but for five tall slots, so the shafts are separate beams of lit air.
const SLOTS = [-4.8, -2.4, 0, 2.4, 4.8], SLOT_W = 0.6, SLOT_Y0 = 0.5, SLOT_Y1 = 6.6;
add(new THREE.Mesh(new THREE.BoxGeometry(HALL_W * 2, SLOT_Y0, 0.6), darkStoneMat), 0, SLOT_Y0 / 2, GATE_Z);
add(new THREE.Mesh(new THREE.BoxGeometry(HALL_W * 2, HALL_H - SLOT_Y1, 0.6), darkStoneMat), 0, (HALL_H + SLOT_Y1) / 2, GATE_Z);
const edges = [-HALL_W, ...SLOTS.flatMap((x) => [x - SLOT_W / 2, x + SLOT_W / 2]), HALL_W];
for (let i = 0; i < edges.length; i += 2) {
  const w = edges[i + 1] - edges[i];
  add(new THREE.Mesh(new THREE.BoxGeometry(w, SLOT_Y1 - SLOT_Y0, 0.6), darkStoneMat), (edges[i] + edges[i + 1]) / 2, (SLOT_Y0 + SLOT_Y1) / 2, GATE_Z);
}

// ---- subjects at three depths (DoF), glowing orbs on plinths (bloom, reflected by SSR)
const knot = add(new THREE.Mesh(new THREE.TorusKnotGeometry(0.7, 0.22, 160, 24), chromeMat), -1.5, 1.2, 11);
add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 40, 28), ceramicMat), 1.9, 1.1, 2);
add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), chromeMat), -1.3, 1, -12).rotation.y = 0.6;
const plinthGeo = new THREE.CylinderGeometry(0.35, 0.4, 1.1, 16);
const orbGeo = new THREE.SphereGeometry(0.3, 24, 16);
[[2.6, 7, 0x22d3ff], [-2.8, -3, 0xff2fb4], [2.8, -10, 0xffb020], [-2.6, -17, 0x7cff6b]].forEach(([x, z, c]) => {
  add(new THREE.Mesh(plinthGeo, darkStoneMat), x, 0.55, z);
  add(new THREE.Mesh(orbGeo, glow(c, 9)), x, 1.4, z, false);
});

// ---- a searchlight on the left wall: it turns from side to side and looks at the camera for a moment each time
const LAMP_AT = new THREE.Vector3(-4.3, 3.1, -4);
const lampLens = glow(0xfff2d8, 14);
const lampHead = new THREE.Group();
lampHead.position.copy(LAMP_AT);
const lampBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.5, 20).rotateX(Math.PI / 2), darkStoneMat);
const lampGlass = new THREE.Mesh(new THREE.CircleGeometry(0.19, 24), lampLens);
lampGlass.position.z = 0.26;
lampHead.add(lampBody, lampGlass);
scene.add(lampHead);

// ---- lens flares: the sun and the searchlight, any others you offer, in one draw
const flares = new LensFlares({ tier });
pipeline.setLateLayer(flares);
/** The kinds the sliders change. */
const flareKinds: { sun: FlareKind; lamp: FlareKind } = {
  sun: { ...FLARES.sun },
  lamp: { ...FLARES.spotlight, radius: 0.19, clear: 0.6 },
};
const beam = new THREE.Vector3();
const offerFlares = (dt: number, time: number) => {
  const toEye = Math.atan2(camera.position.x - LAMP_AT.x, camera.position.z - LAMP_AT.z);
  lampHead.rotation.set(0.04, toEye + (state.beam + (state.sweep ? Math.sin(time * 0.6) * 40 : 0)) * THREE.MathUtils.DEG2RAD, 0, 'YXZ');
  lampHead.getWorldDirection(beam);
  flares.begin();
  flares.strength = state.flaresOn ? state.flares : 0;
  flares.offer({ key: 'sun', kind: flareKinds.sun, far: true, x: sky.sunDir.x, y: sky.sunDir.y, z: sky.sunDir.z, level: 1, r: 1, g: 0.86, b: 0.62 });
  flares.offer({ key: 'searchlight', kind: flareKinds.lamp, x: LAMP_AT.x + beam.x * 0.27, y: LAMP_AT.y + beam.y * 0.27, z: LAMP_AT.z + beam.z * 0.27, dx: beam.x, dy: beam.y, dz: beam.z, level: 1, r: 1, g: 0.95, b: 0.84 });
  flares.update(dt, camera);
};

// ---- the split divider (the chain's own before/after wipe: left = raw scene pass, right = full chain)
const divider = document.createElement('div');
divider.className = 'split-divider';
const tagL = document.createElement('div');
tagL.className = 'split-tag left';
tagL.textContent = 'RAW · scene pass only';
const tagR = document.createElement('div');
tagR.className = 'split-tag right';
tagR.textContent = 'POST · full chain';
document.body.append(divider, tagL, tagR);

// ---- state the controls drive
const state = {
  ssrOn: true, ssrStrength: 1,
  raysOn: true, rays: 1,
  haze: 0.8,
  dofOn: false, focus: 8,
  bloomOn: true, bloom: 0.6,
  flaresOn: true, flares: 1, beam: 0, sweep: true,
  split: false, splitX: 0.5,
  pause: false,
};
const showSplit = () => {
  for (const e of [divider, tagL, tagR]) e.hidden = !state.split;
  divider.style.left = `${state.splitX * 100}%`;
};
const applySsr = () => {
  // Compiled in once switched on (it then idles at strength 0: no passes, no rebuild when it comes back).
  if (state.ssrOn) pipeline.set('ssr', true);
  pipeline.setSsr(state.ssrOn ? state.ssrStrength : 0);
};
const applyRays = () => {
  if (state.raysOn) pipeline.set('godrays', true);
  pipeline.godRaysStrength = state.raysOn ? state.rays : 0;
};
const applyBloom = () => pipeline.setBloomStrength(state.bloomOn ? state.bloom : 0);
const applyDof = () => {
  pipeline.set('dof', state.dofOn ? 'cinematic bokeh' : 'off');
  pipeline.setDof(state.dofOn ? 1 : 0, state.focus);
};

type Preset = Record<string, number | boolean | string>;
const PRESETS: Record<string, Preset> = {
  clean: { ssr: true, ssrStr: 1, rays: true, raysStr: 0.8, vol: false, haze: 0.8, dof: false, lens: false, bloomOn: true, bloom: 0.4, flares: false },
  cinematic: { ssr: true, ssrStr: 1, rays: true, raysStr: 0.8, vol: true, haze: 0.6, dof: true, focus: 6, fstop: 1.8, lens: true, bloomOn: true, bloom: 0.7, flares: true },
  off: { ssr: false, rays: false, vol: false, dof: false, lens: false, bloomOn: false, flares: false },
};
const applyPreset = (id: string) => {
  for (const [k, v] of Object.entries(PRESETS[id])) lab.set(k, v);
  lab.setActiveButton(id);
};

const captureFrames=meter(pipeline);
const lab = createLab('post-optics', [
  {
    kind: 'buttons', label: 'Presets',
    buttons: [
      { id: 'clean', label: 'Clean', hotkey: 'Digit1', onClick: () => applyPreset('clean') },
      { id: 'cinematic', label: 'Cinematic', hotkey: 'Digit2', onClick: () => applyPreset('cinematic') },
      { id: 'off', label: 'All off', hotkey: 'Digit3', onClick: () => applyPreset('off') },
    ],
  },
  { kind: 'section', label: 'Screen-space reflections' },
  { kind: 'toggle', id: 'ssr', label: 'Reflections (R)', value: tier !== 'phone' && tier !== 'low', hotkey: 'KeyR', onChange: (v) => { state.ssrOn = v; applySsr(); } },
  { kind: 'slider', id: 'ssrStr', label: 'Reflection strength', min: 0, max: 1, step: 0.05, value: 1, onInput: (v) => { state.ssrStrength = v; applySsr(); } },
  {
    kind: 'select', id: 'ssrQ', label: 'Trace', value: 'refined',
    options: [{ value: 'refined', label: 'Refined (Hi-Z march + history)' }, { value: 'three.js', label: 'three.js SSRNode' }],
    onChange: (v) => pipeline.set('ssrQuality', v),
  },
  { kind: 'section', label: 'Light shafts' },
  { kind: 'toggle', id: 'rays', label: 'Screen-space god rays (G)', value: true, hotkey: 'KeyG', onChange: (v) => { state.raysOn = v; applyRays(); } },
  { kind: 'slider', id: 'raysStr', label: 'God ray strength', min: 0, max: 3, step: 0.05, value: 1, unit: '×', onInput: (v) => { state.rays = v; applyRays(); } },
  { kind: 'slider', id: 'spread', label: 'God ray source spread', min: 6, max: 60, step: 1, value: 28, onInput: (v) => { pipeline.godRaysSpread = v; } },
  { kind: 'toggle', id: 'vol', label: 'Volumetric light (V)', value: heavyOk, hotkey: 'KeyV', onChange: (v) => pipeline.set('volumetric', v) },
  {
    kind: 'select', id: 'volQ', label: 'Volumetric quality', value: 'half res + history',
    options: [{ value: 'half res + history', label: 'Half res + history (16 steps)' }, { value: 'full res, every frame', label: 'Full res, every frame (40 steps)' }],
    onChange: (v) => pipeline.set('volQuality', v),
  },
  { kind: 'slider', id: 'haze', label: 'Haze density', min: 0, max: 4, step: 0.1, value: 0.8, unit: '×', onInput: (v) => { state.haze = v; } },
  { kind: 'section', label: 'Lens' },
  { kind: 'toggle', id: 'dof', label: 'Depth of field (D)', value: false, hotkey: 'KeyD', onChange: (v) => { state.dofOn = v; applyDof(); } },
  { kind: 'slider', id: 'focus', label: 'Focus distance', min: 1.5, max: 60, step: 0.5, value: 8, unit: ' m', onInput: (v) => { state.focus = v; applyDof(); } },
  { kind: 'slider', id: 'fstop', label: 'Aperture', min: 1.4, max: 16, step: 0.2, value: 2.8, unit: ' f', onInput: (v) => pipeline.set('dofFstop', v) },
  {
    kind: 'select', id: 'blades', label: 'Aperture blades', value: '7',
    options: ['5', '6', '7', '8', 'circular'].map((b) => ({ value: b, label: b === 'circular' ? 'Circular' : `${b} blades` })),
    onChange: (v) => pipeline.set('dofBlades', v),
  },
  { kind: 'toggle', id: 'lens', label: 'Vignette, aberration & grain (L)', value: tier !== 'phone' && tier !== 'low', hotkey: 'KeyL', onChange: (v) => pipeline.set('lens', v) },
  { kind: 'toggle', id: 'bloomOn', label: 'Bloom (B)', value: true, hotkey: 'KeyB', onChange: (v) => { state.bloomOn = v; applyBloom(); } },
  { kind: 'slider', id: 'bloom', label: 'Bloom strength', min: 0, max: 2, step: 0.05, value: 0.6, onInput: (v) => { state.bloom = v; applyBloom(); } },
  { kind: 'section', label: 'Lens flares' },
  { kind: 'toggle', id: 'flares', label: 'Flares on the sun and the searchlight (F)', value: true, hotkey: 'KeyF', onChange: (v) => { state.flaresOn = v; } },
  { kind: 'slider', id: 'flareStr', label: 'Flare strength', min: 0, max: 2, step: 0.05, value: 1, unit: '×', onInput: (v) => { state.flares = v; } },
  { kind: 'slider', id: 'flareSize', label: 'Glow size', min: 0.3, max: 2, step: 0.05, value: 1, unit: '×', onInput: (v) => { flareKinds.sun.size = FLARES.sun.size * v; flareKinds.lamp.size = FLARES.spotlight.size * v; } },
  { kind: 'slider', id: 'flareRays', label: 'Rays', min: 0, max: 3, step: 0.1, value: 1, unit: '×', onInput: (v) => { flareKinds.sun.rays = FLARES.sun.rays * v; flareKinds.lamp.rays = FLARES.spotlight.rays * v; } },
  { kind: 'slider', id: 'flareStreak', label: 'Streak', min: 0, max: 3, step: 0.1, value: 1, unit: '×', onInput: (v) => { flareKinds.lamp.streak = FLARES.spotlight.streak * v; } },
  { kind: 'slider', id: 'flareGhosts', label: 'Reflections in the lens', min: 0, max: 5, step: 1, value: 3, onInput: (v) => { flareKinds.sun.ghosts = flareKinds.lamp.ghosts = v; } },
  { kind: 'toggle', id: 'sweep', label: 'The searchlight turns', value: true, onChange: (v) => { state.sweep = v; } },
  { kind: 'slider', id: 'beam', label: 'It points past the camera by', min: -60, max: 60, step: 1, value: 0, unit: '°', onInput: (v) => { state.beam = v; } },
  { kind: 'toggle', id: 'calm', label: 'As with reduced motion', value: matchMedia('(prefers-reduced-motion: reduce)').matches, onChange: (v) => { flares.calm = v; } },
  { kind: 'section', label: 'Sun' },
  { kind: 'slider', id: 'sunEl', label: 'Sun elevation', min: 1, max: 30, step: 0.5, value: 4.5, unit: '°', onInput: (v) => { sky.sunOverride!.elevation = v; } },
  { kind: 'slider', id: 'sunAz', label: 'Sun bearing', min: -40, max: 40, step: 1, value: 7, unit: '°', onInput: (v) => { sky.sunOverride!.azimuth = (v + 360) % 360; } },
  { kind: 'section', label: 'Compare' },
  { kind: 'toggle', id: 'split', label: 'Split: raw scene | full chain (S)', value: false, hotkey: 'KeyS', onChange: (v) => { state.split = v; showSplit(); } },
  { kind: 'slider', id: 'splitX', label: 'Divider position', min: 0, max: 1, step: 0.01, value: 0.5, onInput: (v) => { state.splitX = v; showSplit(); } },
  { kind: 'toggle', id: 'pause', label: 'Pause camera (Space)', value: false, hotkey: 'Space', onChange: (v) => { state.pause = v; } },
], { tier });
lab.setBackend(pipeline.backendName);

// Apply the URL's switches before the prewarm, so the chain it compiles is the one shown (no rebuild after it);
// apply again after it (idempotent) as every page does.
lab.apply();
sky.update(camera.position, 0);
offerFlares(0, 0);
await load.step('shaders');
await pipeline.prewarm({ onProgress: load.prewarmProgress, runtimeEffects: ['ssr'] });
lab.apply();

let frames = 0;
let wasApplying = false;
let simTime = 0;
const frameExtra = { fogMul: 0.8, splitWipe: false, splitX: 0.5 };
const loop = new EngineLoop({
  probe: pipeline.perf,
  onFixedUpdate(dt) {
    if (state.pause) return;
    simTime += dt;
    knot.rotation.y = simTime * 0.5;
    knot.rotation.x = simTime * 0.2;
  },
  onRender(dt, _alpha, emaMs) {
    camera.position.set(CAM_BASE.x + Math.sin(simTime * 0.18) * 1.6, CAM_BASE.y + Math.sin(simTime * 0.11) * 0.25, CAM_BASE.z);
    camera.lookAt(LOOK_AT);
    const applying = pipeline.isApplying;
    const applyChanged = applying !== wasApplying;
    wasApplying = applying;
    sky.update(camera.position, dt);
    offerFlares(dt, simTime);
    frameExtra.fogMul = state.haze;
    frameExtra.splitWipe = state.split;
    frameExtra.splitX = state.splitX;
    pipeline.render(dt, undefined, frameExtra);
    frames++;
    if (frames === 1 || frames % 12 === 0 || applyChanged) {
      const s = pipeline.stats;
      const on = [
        state.ssrOn && 'SSR', state.raysOn && 'rays', pipeline.settings.volumetric && 'vol', state.dofOn && 'DoF',
        pipeline.settings.lens && 'lens', state.bloomOn && 'bloom', state.flaresOn && 'flares',
      ].filter(Boolean).join(' ') || 'post off';
      lab.setStats(`${(1000 / emaMs).toFixed(0)} fps · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${pipeline.isApplying ? 'rebuilding…' : on}`);
    }
  },
});
if(captureFrames)captureFrames(ms=>loop!.step(ms));
else loop.start();
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  state,
  pipeline, sky, lab, flares,
  stats: () => ({ backend: pipeline.backendName, tier: pipeline.tier, frames, applying: pipeline.isApplying, ...pipeline.stats }),
};
