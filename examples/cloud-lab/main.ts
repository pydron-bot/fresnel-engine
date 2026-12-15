/**
 * Fresnel Engine — Cloud Lab: fly anywhere (ground, under the deck, through it, above it) and tune the volumetric
 * clouds live: look (presets, coverage, type, density, silver lining, cirrus, altitude, wind, time of day, rain) and
 * the 6.12 cost controls (4×4 ray amortisation, sun light map, distance LOD, sky mask), with a GPU timer that runs the
 * cloud passes back to back and compares the 6.11 path with the 6.12 one at the current view.
 *
 * Controls: click the view for mouse look (Esc releases), WASD / arrows move, Space / E up, Q / C down, Shift ×5,
 * wheel = speed. Touch: drag on the left half to move, right half to look, ▲▼ to climb / descend.
 * URL switches: `?backend=webgl`, `?tier=…`, `?hour=7.5`, `?at=ground|below|inside|above`, `?quality=classic`,
 * `?tour=1` (scripted flight up through the deck), `?panel=0`.
 */
import * as THREE from 'three/webgpu';
import { ENGINE_VERSION } from '../../src/index';
import {
  CLOUD_PRESETS, CLOUD_QUALITY_CLASSIC, CLOUD_QUALITY_DEFAULT, GamePipeline, GameSky,
  type CloudQuality, type CloudSystem, type VolumetricCloudsNode,
} from '../../src/webgpu';

const params = new URLSearchParams(location.search);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 60000);

const pipeline = await GamePipeline.create(scene, camera, {
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap">${m}</pre>`);
  },
});
const sky = new GameSky(scene, pipeline, { hour: Number(params.get('hour') ?? 15.5) });
const cs = sky.cloudSystem as CloudSystem;
if (pipeline.settings.clouds !== 'volumetric') pipeline.set('clouds', 'volumetric');
if (params.get('quality') === 'classic') Object.assign(cs.quality, CLOUD_QUALITY_CLASSIC);

// ---------------------------------------------------------------- terrain: a valley ringed by mountains (32 km)

const SIZE = 32000;
const SEG = 320;
function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** Terrain height (m) at world x, z: ridged mountains, rising away from a green valley at the origin. */
function heightAt(x: number, z: number): number {
  let ridge = 0, amp = 1, f = 1 / 5200, norm = 0;
  for (let o = 0; o < 6; o++) {
    const n = 1 - Math.abs(vnoise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1);
    ridge += n * n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  ridge /= norm;
  const r = Math.hypot(x, z);
  const rise = THREE.MathUtils.smoothstep(r, 1800, 9000);
  const rolling = (vnoise(x / 1400, z / 1400) - 0.5) * 60;
  return 40 + rolling + rise * ridge * 2300;
}
{
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const grass = new THREE.Color(0x4f6b3a), dry = new THREE.Color(0x7d7550), rock = new THREE.Color(0x6b665f), snow = new THREE.Color(0xe8edf2);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), slope = 1 - nrm.getY(i);
    c.copy(grass).lerp(dry, THREE.MathUtils.smoothstep(y, 250, 700));
    c.lerp(rock, Math.max(THREE.MathUtils.smoothstep(slope, 0.18, 0.4), THREE.MathUtils.smoothstep(y, 900, 1300)));
    c.lerp(snow, THREE.MathUtils.smoothstep(y, 1500, 1800) * (1 - THREE.MathUtils.smoothstep(slope, 0.35, 0.6)));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95 });
  sky.clouds?.injectCloudShadows(mat);
  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  scene.add(terrain);

  const lakeMat = new THREE.MeshPhysicalNodeMaterial({ color: 0x1d3a4a, roughness: 0.06, metalness: 0.0, clearcoat: 1 });
  const lake = new THREE.Mesh(new THREE.CircleGeometry(1500, 96), lakeMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(900, 34, -1400);
  lake.receiveShadow = true;
  scene.add(lake);

  // A few landmarks for scale near the start.
  const towerMat = new THREE.MeshStandardNodeMaterial({ color: 0xd9d4c7, roughness: 0.7 });
  for (let i = 0; i < 5; i++) {
    const x = -300 + i * 160, z = -250 - (i % 2) * 140;
    const h = 40 + i * 18;
    const m = new THREE.Mesh(new THREE.BoxGeometry(24, h, 24), towerMat);
    m.position.set(x, heightAt(x, z) + h / 2 - 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }
}

// ---------------------------------------------------------------- flight

const look = { yaw: Math.PI * 0.85, pitch: 0.28 };
let speed = 60;
let syncSpeed = (): void => {};
const keys = new Set<string>();
const SPOTS: Record<string, { alt: number; pitch: number }> = {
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
  const alt = s.alt === 0 ? heightAt(x, z) + 30 : s.alt === -1 ? base + (top - base) * 0.35 : s.alt === -2 ? top + 900 : s.alt;
  camera.position.set(x, alt, z);
  look.pitch = s.pitch;
  speed = name === 'ground' ? 60 : 250;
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
    const alt = THREE.MathUtils.lerp(heightAt(camera.position.x, camera.position.z) + 120, top + 700, climb);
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
  camera.position.y = Math.min(Math.max(camera.position.y, heightAt(camera.position.x, camera.position.z) + 3), 14000);
  camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
  // The post chain treats depth ≥ 0.9995 as sky (≈ 2000 × near with a standard depth buffer): scale the near plane
  // with height above the ground so the 30 km view's mountains stay "scene", not sky.
  const agl = camera.position.y - heightAt(camera.position.x, camera.position.z);
  const near = THREE.MathUtils.clamp(agl * 0.25, 2, 40);
  if (Math.abs(near - camera.near) > 0.05 * camera.near) {
    camera.near = near;
    camera.updateProjectionMatrix();
  }
}

// ---------------------------------------------------------------- options panel

const look0 = CLOUD_PRESETS['Fair-weather cumulus'];
const state = {
  preset: 'Fair-weather cumulus',
  coverage: look0.cloudCoverage, type: look0.cloudType, density: look0.cloudDensity, silver: look0.cloudSilver,
  cirrus: look0.cloudCirrus, altitude: look0.cloudAltitude, wind: 1, hour: sky.hour, rain: 0, haze: 0.5, timeScale: 0,
  sunFollow: true, sunAz: 0, sunEl: 30,
  phase: 'Horizon (Nubis)', noise: 'Alligator (Nubis³)',
};
function applyLook(): void {
  sky.cloudCoverage = state.coverage;
  sky.cloudLook = {
    type: state.type, density: state.density, silver: state.silver, cirrus: state.cirrus, altitude: state.altitude,
    phase: state.phase, noise: state.noise,
  };
  sky.wind = state.wind;
  sky.rain = state.rain;
  sky.hour = state.hour;
  sky.sunOverride = state.sunFollow ? null : { azimuth: state.sunAz, elevation: state.sunEl };
}
applyLook();

const panel = document.getElementById('panel')!;
if (params.get('panel') === '0' || innerWidth < 640) panel.classList.add('hidden');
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

h3('Fly');
buttons([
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

h3('Clouds');
select('Preset', Object.keys(CLOUD_PRESETS), () => state.preset, (v) => {
  const p = CLOUD_PRESETS[v];
  Object.assign(state, {
    preset: v, coverage: p.cloudCoverage, type: p.cloudType, density: p.cloudDensity, silver: p.cloudSilver,
    cirrus: p.cloudCirrus, altitude: p.cloudAltitude,
  });
  applyLook();
});
slider('Coverage', 'coverage', 0, 1, 0.01);
slider('Type', 'type', 0, 1, 0.01);
slider('Density', 'density', 0.4, 2, 0.05);
slider('Silver lining', 'silver', 0, 2.5, 0.05);
slider('Cirrus', 'cirrus', 0, 1, 0.01);
slider('Base altitude', 'altitude', 800, 2400, 10, (v) => `${v.toFixed(0)}m`);
slider('Wind', 'wind', 0, 4, 0.05);
slider('Rain', 'rain', 0, 1, 0.01);
select('Lighting', ['Horizon (Nubis)', 'RDR2', 'Ghost'], () => state.phase, (v) => { state.phase = v; applyLook(); });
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

h3('Air');
slider('Haze', 'haze', 0, 1.5, 0.05);
check('Cloud shadows', 'on the ground', () => !!pipeline.settings.cloudShadows, (v) => pipeline.set('cloudShadows', v));

h3('Cost controls (6.12)');
buttons([
  ['6.12 optimised', () => Object.assign(cs.quality, CLOUD_QUALITY_DEFAULT), () => same(cs.quality, CLOUD_QUALITY_DEFAULT)],
  ['6.11 classic', () => Object.assign(cs.quality, CLOUD_QUALITY_CLASSIC), () => same(cs.quality, CLOUD_QUALITY_CLASSIC)],
]);
select('Rays / frame', ['auto', '1 per 2×2', '1 per 4×4'], () => (cs.quality.block === 'auto' ? 'auto' : cs.quality.block === 2 ? '1 per 2×2' : '1 per 4×4'),
  (v) => { cs.quality.block = v === 'auto' ? 'auto' : v === '1 per 2×2' ? 2 : 4; });
check('Sun light map', 'vs 6 taps per step', () => cs.quality.lightMap, (v) => { cs.quality.lightMap = v; });
check('Distance LOD', 'detail fade, longer far steps', () => cs.quality.lod, (v) => { cs.quality.lod = v; });
check('Sky mask', 'skip covered pixels / no-sky frames', () => cs.quality.skyMask, (v) => { cs.quality.skyMask = v; });
check('Show step cost', 'heat map', () => pipeline.settings.view === 'cloud cost', (v) => pipeline.set('view', v ? 'cloud cost' : 'final'));
const [benchBtn] = buttons([['⏱ Measure cloud GPU time', () => { void runBench(); }]]);
panel.insertAdjacentHTML('beforeend', '<div id="bench">Times the cloud passes alone (40 runs, GPU-synced) for 6.11 vs 6.12 at the current view.</div>');
const benchEl = document.getElementById('bench')!;
refreshAll();

function same(a: CloudQuality, b: Readonly<CloudQuality>): boolean {
  return a.block === b.block && a.lightMap === b.lightMap && a.lod === b.lod && a.skyMask === b.skyMask;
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
  ['6.12 optimised', CLOUD_QUALITY_DEFAULT],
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
const statsEl = document.getElementById('stats')!;
const hudEl = document.getElementById('hud')!;
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  pipeline.resize();
});

let frames = 0;
let last = performance.now();
let ema = 16.7;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  ema += ((dt * 1000) - ema) * 0.05;
  if (state.timeScale > 0) {
    state.hour = (state.hour + (dt * state.timeScale) / 3600) % 24;
    sky.hour = state.hour;
    state.sunFollow = true;
    sky.sunOverride = null;
  }
  fly(dt);
  sky.update(camera.position, dt);
  // Haze: the sky sets fog for a ground-level game; scale it for a world you can see 30 km across.
  sky.fog.density *= state.haze * 0.08;
  sky.fogMul *= state.haze * 0.08;
  pipeline.render(dt);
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
    hudEl.textContent = `alt ${y.toFixed(0)} m · ${where} · ${speed.toFixed(0)} m/s · sun ${sa.azimuth.toFixed(0)}° / ${sa.elevation.toFixed(1)}°` +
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
  camera,
  look,
  state,
  applyLook,
  goTo,
  runBench,
  timeClouds,
  setQuality: (q: Partial<CloudQuality>) => Object.assign(cs.quality, q),
};
