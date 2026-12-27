import * as THREE from 'three/webgpu';
import { hourFor, inSteps0, localHour, PlanetJourney, planetFor, planetSteps, sunAt } from './engine';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';

const load = startLoading('planet', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: false, onFatal: load.fail });
const renderer = info.renderer, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low';
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
document.body.appendChild(renderer.domElement);
await load.step('scene');
const planet = await inSteps0(planetSteps(planetFor(tier), !info.isWebGPU));
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 1000), journey = new PlanetJourney();
const sun = new THREE.Vector3(), size = new THREE.Vector2();
let hour = 12, exposure = 1;
journey.stand({ lat: 12.5631, lon: 167.1265, heading: -100 });
hour = hourFor(17.4, 167.1265);
const lab = createLab('planet', [], { tier });
lab.setBackend(info.backendName);
bindViewportResize(renderer.domElement, (w, h) => {
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  planet.setSize(...renderer.getDrawingBufferSize(size).toArray() as [number, number]);
});
function frame(dt: number, all = false): void {
  journey.update(dt);
  journey.aim(camera);
  const want = 2 * Math.atan(Math.tan((23 * Math.PI) / 360) / Math.min(1, camera.aspect)) * 180 / Math.PI, k = Math.min(1, Math.max(0, (journey.climb - 0.72) / 0.28)), s = k * k * (3 - 2 * k);
  camera.fov = 54 + (want - 54) * s;
  camera.updateProjectionMatrix();
  sunAt(hour, 10, sun);
  const up = journey.place.dot(sun), a = new Float64Array(3), b = new Float64Array(3);
  planet.tables.sun(0, up, a);
  planet.tables.sky(up, b);
  const light = 0.2 * ((a[1] * Math.max(up, 0.03)) / Math.PI + b[1]);
  exposure = Math.min(60, 0.2 / Math.max(1e-4, light) ** 0.9);
  planet.update(camera, { place: journey.place, altitude: journey.altitude, ground: journey.ground, sun, exposure, dt });
  planet.render(renderer, camera, all);
}
await load.step('shaders');
frame(0, true);
await load.done();
const stats = () => ({ backend: info.backendName, squares: planet.picker.count, triangles: planet.surface.triangles, waiting: planet.pictures.waiting, drawn: planet.pictures.drawn, altitude: journey.altitude, ground: journey.ground, exposure });
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats, journey, planet, frame,
  pose: (p: { lat: number; lon: number; heading: number; height?: number; climb?: number; hour?: number; tilt?: number }) => {
    journey.stand(p, p.climb ?? journey.climbTo(p.height ?? 0));
    if (p.hour !== undefined) hour = hourFor(p.hour, p.lon);
    journey.tilt = p.tilt ?? 0;
    frame(0, true);
    frame(1, true);
    return { ...stats(), local: localHour(hour, p.lon) };
  },
};
