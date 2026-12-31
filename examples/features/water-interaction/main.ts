import { measuring, meter } from '../compare/measure';
/**
 * Feature page: water that reacts (`WaterDisturbers` driving `CrestOcean`'s wake). Two spheres orbit through the water,
 * a third bobs and plunges, and a ring of extra bodies shows the per-tier cap (only the nearest are simulated).
 * URL: `?tier=`, `?size=`, `?orbit=`, `?orbiters=0`, `?extra=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { mix, normalWorldGeometry, pow, smoothstep, vec3 } from 'three/tsl';
import {
  backendFromUrl, gpu, tierFromUrlOrDevice, WaterDisturbers, WATER_DISTURBER_CAPS, type WaterBodyInput,
} from '../../../src/index';
import { bindViewportResize } from '../../../src/index';
import { createLab } from '../shell';
import { STAGE, startLoading } from '../loading';

const load = startLoading('water-interaction', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');

const info = await gpu.createGpuRenderer({
  forceWebGL: backendFromUrl() === 'webgl',
  onFatal: load.fail,
});
const renderer = info.renderer;
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const tier = tierFromUrlOrDevice();

const CX = 12;
const CZ = -2;
await load.step('scene');
const scene = new THREE.Scene();
// An open sky: pale at the horizon, where the water ends in the same colour.
const HORIZON = new THREE.Color(0x92c8ec), up = normalWorldGeometry.y;
scene.backgroundNode = mix(vec3(HORIZON.r, HORIZON.g, HORIZON.b), vec3(0.035, 0.17, 0.55), pow(smoothstep(-0.02, 0.38, up), 0.7));
scene.fog = new THREE.Fog(HORIZON, 40, 130);
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.4, 240);
if (measuring) camera.position.set(CX + 1, 16, CZ + 12);
else camera.position.set(CX + 2, 6.4, 19);
camera.lookAt(CX, 0.4, CZ);
scene.add(new THREE.HemisphereLight(0xbfdcff, 0x2b6a78, 1.5));
const sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
sun.position.set(16, 26, 12);
scene.add(sun);

// ---- the ocean surface, with the disturbers' wake as its wake source
const WATER_SPAN = 28;
const disturbers = new WaterDisturbers({ tier, span: WATER_SPAN, waterY: 0 });
const wake = disturbers.asOceanWakeSource();
const ocean = new gpu.CrestOcean({ waterLevel: 0, chopScale: 0.35 }), far = tier === 'phone' || tier === 'low' ? 150 : 260;
const { mesh: waterMesh, uniforms: oceanU, material: waterMaterial } = ocean.createMesh({ size: 150, segments: far, wake, freeRipples: true, sunDir: sun.position, skyColor: 0xa9d6f4, deepColor: 0x05506e, shallowColor: 0x1cb0b0 });
waterMesh.position.set(CX, 0, CZ);
waterMaterial.fog = true;
scene.add(waterMesh);
const seabed = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardNodeMaterial({ color: 0x2c7f8c, roughness: 0.95 }));
seabed.rotation.x = -Math.PI / 2;
seabed.position.set(CX, -3, CZ);
scene.add(seabed);

// ---- bodies: two orbiters, one plunger, and a pool of extras (all built now, so everything compiles before the first frame)
const unit = new THREE.SphereGeometry(1, 16, 12);
const mk = (color: number) => new THREE.Mesh(unit, new THREE.MeshStandardNodeMaterial({ color, roughness: 0.3 }));
const moverA = mk(0x38bdf8);
const moverB = mk(0xf43f5e);
const plunger = mk(0xfbbf24);
const extraMat = new THREE.MeshStandardNodeMaterial({ color: 0xa3e635, roughness: 0.35 });
const MAX_EXTRA = 24;
const extras = Array.from({ length: MAX_EXTRA }, () => new THREE.Mesh(unit, extraMat));
scene.add(moverA, moverB, plunger, ...extras);

let splashCount = 0;
let lastSplash = 'none';
disturbers.onSplash((ev) => { splashCount++; lastSplash = `${ev.kind}:${ev.id}`; });

// ---- state the controls drive
let radius = 0.85;
let orbitSpeed = 1;
let orbiters = true;
let extraCount = 0;
let plungeY = 4.2;
let plungeVy = -6.5;
const drop = (): void => { plungeY = 4.6; plungeVy = -8.5; };

const lab = createLab('water-interaction', [
  { kind: 'buttons', buttons: [{ id: 'drop', label: 'Drop the yellow sphere', hotkey: 'Space', onClick: drop }] },
  { kind: 'section', label: 'Bodies' },
  { kind: 'slider', id: 'size', label: 'Body size (radius)', min: 0.3, max: 1.8, step: 0.05, value: 0.85, unit: ' m', onInput: (v) => { radius = v; } },
  { kind: 'slider', id: 'orbit', label: 'Orbit speed', min: 0, max: 3, step: 0.1, value: 1, unit: '×', onInput: (v) => { orbitSpeed = v; } },
  { kind: 'toggle', id: 'orbiters', label: 'Orbiting spheres', value: true, onChange: (v) => { orbiters = v; } },
  {
    kind: 'slider', id: 'extra', label: `Extra bodies (this tier simulates ${WATER_DISTURBER_CAPS[tier]})`, min: 0, max: MAX_EXTRA, step: 1, value: 0,
    onInput: (v) => { extraCount = v; },
  },
], { tier });
lab.setBackend(info.backendName);

await load.step('shaders');
await renderer.compileAsync(scene, camera);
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
let simulated = 0;
const bodies: WaterBodyInput[] = [];
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fpsEma += (1 / dt - fpsEma) * 0.05;
  last = now;
  elapsed += dt;
  frames++;
  bodies.length = 0;

  moverA.visible = moverB.visible = orbiters;
  if (orbiters) {
    const ax = CX + Math.cos(elapsed * 1.15 * orbitSpeed) * 6.5;
    const az = CZ + Math.sin(elapsed * 1.15 * orbitSpeed) * 6.5;
    const bx = CX + Math.cos(-elapsed * 0.85 * orbitSpeed + 2.1) * 4.2;
    const bz = CZ + Math.sin(-elapsed * 0.85 * orbitSpeed + 2.1) * 4.2;
    moverA.position.set(ax, 0.05, az);
    moverB.position.set(bx, 0.05, bz);
    bodies.push({ id: 'orbA', x: ax, y: 0.05, z: az, radius }, { id: 'orbB', x: bx, y: 0.05, z: bz, radius });
  }
  plungeVy -= 12 * dt;
  plungeY += plungeVy * dt;
  if (plungeY < -0.6) { plungeY = -0.6; plungeVy = 6.2; }
  plunger.position.set(CX, plungeY, CZ);
  bodies.push({ id: 'plunge', x: CX, y: plungeY, z: CZ, radius });
  for (const m of [moverA, moverB, plunger]) m.scale.setScalar(radius);

  for (let i = 0; i < MAX_EXTRA; i++) {
    const m = extras[i];
    m.visible = i < extraCount;
    if (!m.visible) continue;
    const ring = 3 + (i % 4) * 2.3;
    const a = elapsed * (0.35 + (i % 5) * 0.08) * orbitSpeed * (i % 2 ? 1 : -1) + i * 1.7;
    const x = CX + Math.cos(a) * ring;
    const z = CZ + Math.sin(a) * ring;
    m.position.set(x, 0.05, z);
    m.scale.setScalar(Math.max(0.3, radius * 0.6));
    bodies.push({ id: `x${i}`, x, y: 0.05, z, radius: Math.max(0.3, radius * 0.6) });
  }
  simulated = Math.min(bodies.length, WATER_DISTURBER_CAPS[tier]);

  disturbers.step(dt, CX, CZ, bodies);
  oceanU.uTime.value = elapsed;
  oceanU.uWakeOrigin.value.set(wake.originX, wake.originZ);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (frames % 15 === 0) {
    lab.setStats(`${fpsEma.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${simulated}/${bodies.length} bodies simulated (cap ${WATER_DISTURBER_CAPS[tier]}) · ${splashCount} splashes (${lastSplash})`);
  }
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: info.backendName, frames, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, splashes: splashCount,
  }),
  lab, drop,
};
