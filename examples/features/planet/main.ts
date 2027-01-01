import { measuring, meter } from '../compare/measure';
/**
 * Feature page: from the street to space (`fresnel-engine/experimental`). One planet, one camera, no cut: from a beach up
 * through the clouds until the whole ball hangs in the dark, and down again anywhere.
 * URL: `?place=city`, `?hour=17`, `?climb=0.5` (0 standing, 1 far out), `?auto=0`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { planetFor, planetHeight, planetHour as hourFor, PlanetJourney, planetLatitude as latitude, planetLocalHour as localHour, planetLongitude as longitude, planetSteps, planetSun as sunAt, type PlanetPlace } from 'fresnel-engine/experimental';
import { backendFromUrl, bindViewportResize, gpu, inSteps, tierFromUrlOrDevice } from '../../../src/index';
import { STAGE, startLoading } from '../loading';
import { observeLoss, restoreView } from '../restoreView';
import { createLab } from '../shell';
import { PLACES, type Stop } from './places';
import { makeControls } from './controls';

const load = startLoading('planet', [STAGE.renderer, STAGE.scene, STAGE.shaders], { recovers: true }), query = new URLSearchParams(location.search);
await load.step('renderer');
const tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low';
async function rendererFor(): Promise<{ renderer: THREE.WebGPURenderer; name: string; webgpu: boolean }> {
  const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: false, onFatal: load.fail }), r = info.renderer;
  r.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
  r.domElement.style.cssText = 'position:fixed;inset:0;touch-action:none;display:block';
  observeLoss(r, () => {});
  return { renderer: r, name: info.backendName, webgpu: info.isWebGPU };
}
const first = await rendererFor();
let renderer = first.renderer;
document.body.prepend(renderer.domElement);
await load.step('scene');
const planet = await inSteps(planetSteps(planetFor(tier), !first.webgpu));
const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.05, 1000), journey = new PlanetJourney();
const sun = new THREE.Vector3(), size = new THREE.Vector2();

// ---- What the time is: the hour at longitude nought. On the way to a place the hour by the sun under the camera (`hourGoal`)
// goes to the one that place is best at, by way of noon and never of midnight, or half the flight would be in the dark.
let hour = 12, hourGoal: number | null = null, hourHere = 12, tilt = 8;
let stop: Stop = PLACES.find((p) => p.id === query.get('place')) ?? PLACES[0];
/** A number from the address, or nothing where there is none or it is no number. */
const asked = (name: string): number | undefined => {
  const v = query.get(name)?.trim();
  return v && Number.isFinite(Number(v)) ? Number(v) : undefined;
};
/** A place as this screen shows it best. */
const framed = (at: Stop): Stop => (at.upright !== undefined && innerWidth < innerHeight ? { ...at, heading: at.upright } : at);
function stand(at: Stop, climb?: number): void {
  stop = at;
  journey.stand(framed(at), climb);
  hour = hourFor(asked('hour') ?? at.hour, at.lon);
  hourGoal = null;
}
function visit(at: Stop, seconds = 10): void {
  stop = at;
  journey.goTo(framed(at), seconds);
  hourHere = localHour(hour, longitude(journey.place));
  hourGoal = at.hour;
}
const climb0 = asked('climb');
stand(stop, climb0 === undefined ? undefined : Math.min(1, Math.max(0, climb0)));

// ---- The tour that plays until somebody takes over: up, a look at the whole ball, down at the next place.
let auto = query.get('auto') !== '0' && !query.has('still'), waited = 0, rising = 0;
/** Where it comes down, one after the other: from the beach by day into a town as its lights come on. */
const TOUR = ['beach', 'city', 'valley', 'isles', 'desert', 'ice'];
/** Seconds from the ground to the far end. */
const RISE = 15;
function touched(): void {
  auto = false;
  rising = 0;
  hourGoal = null;
}
function takeOff(): void {
  journey.stop();
  rising = 1;
}
function land(): void {
  rising = 0;
  journey.goTo({ lat: latitude(journey.place), lon: longitude(journey.place), heading: headingNow() }, 8);
}
/** The way one looks, degrees from north. */
const headingNow = (): number => {
  const { place: p, along: a } = journey, l = Math.hypot(p.x, p.z) || 1e-9;
  return (Math.atan2((p.z * a.x - p.x * a.z) / l, a.y * l - ((p.x * a.x + p.z * a.z) * p.y) / l) * 180) / Math.PI;
};

const lab = createLab('planet', [
  { kind: 'buttons', label: 'The way', buttons: [
    { id: 'up', label: 'Take off', hotkey: 'KeyT', onClick: () => { touched(); takeOff(); } },
    { id: 'down', label: 'Land', hotkey: 'KeyL', onClick: () => { touched(); land(); } },
    { id: 'tour', label: 'Play the tour', hotkey: 'KeyP', onClick: () => { auto = true; waited = 0; } },
  ] },
  { kind: 'buttons', label: 'Stand on it', buttons: PLACES.map((p, i) => ({ id: p.id, label: p.name, hotkey: 'Digit' + (i + 1), onClick: () => { touched(); visit(p); } })) },
  { kind: 'slider', id: 'clouds', label: 'Clouds', min: 0, max: 1.3, step: 0.05, value: 1, onInput: (v) => { planet.clouds.amount.value = v; } },
  { kind: 'slider', id: 'season', label: 'Sun over latitude', min: -23, max: 23, step: 1, value: 8, unit: '°', onInput: (v) => { tilt = v; } },
], { tier });
lab.panel.classList.add('collapsed');
lab.setBackend(first.name);

const ui = makeControls({
  places: PLACES,
  up: () => { touched(); takeOff(); },
  down: () => { touched(); land(); },
  visit: (p) => { touched(); visit(p); },
  hour: (local) => { touched(); hour = hourFor(local, longitude(journey.place)); },
});

const view = { w: 0, h: 0 };
const fit = (w: number, h: number): void => {
  view.w = w;
  view.h = h;
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = w + 'px';
  renderer.domElement.style.height = h + 'px';
  camera.aspect = w / h;
  renderer.getDrawingBufferSize(size);
  planet.setSize(size.x, size.y);
};
let unbind = bindViewportResize(renderer.domElement, fit);

// ---- Hands: one finger turns, or drags the ball from higher up; two climb; a tap goes there.
const fingers = new Map<number, { x: number; y: number; far: number; at: number }>(), spin = { x: 0, y: 0 };
const ray = new THREE.Vector3(), hit = new THREE.Vector3(), CLIMB = Math.log(20_000_000 / 1.7);
function drag(dx: number, dy: number): void {
  const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / view.h, k = Math.min(1, Math.max(0, (journey.climb - 0.36) / 0.16));
  // Low down one looks round; from a few kilometres up the ground follows the finger.
  journey.turn(-dx * pixel * (1 - k));
  journey.tilt = Math.min(75, Math.max(-50, journey.tilt + ((dy * pixel * 180) / Math.PI) * (1 - k)));
  const r = journey.reach(pixel) * k;
  journey.move(dy * r, -dx * r);
}
function pinch(ratio: number): void {
  journey.stop();
  rising = 0;
  journey.climb = Math.min(1, Math.max(0, journey.climb - Math.log(ratio) / CLIMB));
}
/** Where on the ball a spot of the screen lies, if on it. */
function under(x: number, y: number): boolean {
  camera.updateMatrixWorld();
  ray.set((x / view.w) * 2 - 1, 1 - (y / view.h) * 2, 0.5).applyMatrix4(camera.projectionMatrixInverse).transformDirection(camera.matrixWorld);
  const R = planet.radius, c = R + journey.altitude, b = ray.dot(journey.place) * c, d = b * b - (c * c - R * R);
  if (d < 0 || b > 0) return false;
  hit.copy(ray).multiplyScalar(-b - Math.sqrt(d)).addScaledVector(journey.place, c).normalize();
  return true;
}
function tap(x: number, y: number): void {
  if (journey.height < 60 || !under(x, y)) return;
  journey.goTo({ lat: latitude(hit), lon: longitude(hit), heading: headingNow() }, journey.climb > 0.6 ? 9 : 6);
}
function hands(canvas: HTMLCanvasElement): void {
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    touched();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, far: 0, at: performance.now() });
    spin.x = spin.y = 0;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    let other: typeof f | null = null;
    fingers.forEach((o) => { if (o !== f) other = o; });
    f.far += Math.abs(dx) + Math.abs(dy);
    if (other) {
      const o = other as typeof f, was = Math.hypot(f.x - o.x, f.y - o.y), now = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      o.far = f.far = 1e3;
      if (was > 8 && now > 8) pinch((now / was) ** 2.4);
    } else if (f.far > 6) {
      if (journey.diving) journey.stop();
      drag(dx, dy);
      spin.x = spin.x * 0.6 + dx * 0.4;
      spin.y = spin.y * 0.6 + dy * 0.4;
    }
    f.x = e.clientX;
    f.y = e.clientY;
    f.at = f.far > 6 ? performance.now() : f.at;
  });
  const lift = (e: PointerEvent): void => {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    if (!f || e.type !== 'pointerup') return;
    if (f.far < 8 && performance.now() - f.at < 500) tap(e.clientX, e.clientY);
    else if (performance.now() - f.at > 60 || fingers.size) spin.x = spin.y = 0;
  };
  canvas.addEventListener('pointerup', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    touched();
    journey.stop();
    wheel += Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode ? 30 : 1))) * 0.00022;
  }, { passive: false });
}
let wheel = 0;
hands(renderer.domElement);
const keys = new Set<string>(), WALK: Record<string, [number, number]> = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1] };
addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || !(e.code in WALK || e.code === 'KeyQ' || e.code === 'KeyE')) return;
  keys.add(e.code);
  touched();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

// ---- Every frame.
const smooth = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const frameOf = { place: journey.place, altitude: 2, ground: 0, sun, dt: 0 };
let still = false;
function step(dt: number): void {
  if (auto && !journey.diving) {
    waited += dt;
    if (journey.climb < 0.4 && rising === 0 && waited > (planet.frames < 600 ? 1.2 : 5)) {
      waited = 0;
      rising = 1;
    } else if (journey.climb > 0.99 && rising === 0 && waited > 5) {
      waited = 0;
      visit(PLACES.find((p) => p.id === TOUR[(TOUR.indexOf(stop.id) + 1) % TOUR.length])!, 12);
    }
  }
  if (rising > 0) {
    // Slow off the ground and slow at the far end; in between every second multiplies the height by the same.
    const c = journey.climb;
    // The tour lets the sun climb a little meanwhile, or half of the ball would lie in the dark.
    if (auto) hour += dt * 0.24 * smooth((c - 0.5) / 0.15) * smooth((1 - c) / 0.12);
    journey.climb = Math.min(1, c + (dt / RISE) * Math.min(1.3, 0.05 + c * 9, 0.03 + (1 - c) * 9));
    if (journey.climb >= 0.9995) {
      journey.climb = 1;
      rising = 0;
      waited = 0;
    }
  }
  if (Math.abs(wheel) > 1e-5) {
    const by = wheel * (1 - Math.exp(-dt * 9));
    wheel -= by;
    journey.climb = Math.min(1, Math.max(0, journey.climb + by));
  }
  if (keys.size) {
    let a = 0, b = 0;
    keys.forEach((k) => { const w = WALK[k]; if (w) { a += w[0]; b += w[1]; } });
    const by = (Math.min(4e6, Math.max(3, journey.height * 0.8)) * dt) / planet.radius;
    journey.move(a * by, b * by);
    if (keys.has('KeyE')) wheel += dt * 0.12;
    if (keys.has('KeyQ')) wheel -= dt * 0.12;
  }
  if (!fingers.size && (Math.abs(spin.x) > 0.02 || Math.abs(spin.y) > 0.02)) {
    drag(spin.x, spin.y);
    const k = Math.exp(-dt * 3.2);
    spin.x *= k;
    spin.y *= k;
  }
  if (auto && journey.climb > 0.9 && !journey.diving) journey.move(0, dt * 0.012);
  journey.update(dt);
  if (hourGoal !== null) {
    const off = hourGoal - hourHere;
    hourHere += off * (1 - Math.exp(-dt * 0.55));
    hour = hourFor(hourHere, longitude(journey.place));
    if (Math.abs(off) < 0.002) hourGoal = null;
  }
}
async function warm(): Promise<void> {
  look(0);
  await planet.warm(renderer, camera, frameOf);
}
function draw(dt: number, all = false): void {
  look(dt);
  planet.update(camera, frameOf, all);
  planet.render(renderer, camera, all);
}
let aside = 0, measured = -1e9;
function look(dt: number): void {
  journey.aim(camera);
  // A longer lens far out, wide enough for all of the ball whichever way the screen is held.
  const tall = 2 * Math.atan(Math.tan((20 * Math.PI) / 360) / Math.min(1, camera.aspect)), low = 54 + 10 * smooth((0.8 - camera.aspect) / 0.4) - 11 * smooth((camera.aspect - 1.7) / 0.4);
  camera.fov = low + ((tall * 180) / Math.PI - low) * smooth((journey.climb - 0.72) / 0.28);
  if (performance.now() - measured > 300) {
    // Where the panels are is asked for now and then only: it makes the browser lay the page out.
    measured = performance.now();
    const { left, right } = lab.insets();
    aside = right - left;
  }
  const away = smooth((journey.climb - 0.6) / 0.3);
  if (Math.abs(aside) > 8 && view.w > 720) camera.setViewOffset(view.w, view.h, (aside / 2) * away, 0, view.w, view.h);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  sunAt(hour, tilt, sun);
  frameOf.altitude = journey.altitude;
  frameOf.ground = journey.ground;
  frameOf.dt = dt;
}
let last = measuring ? 0 : performance.now(), fps = 60, told = 0;
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  fps += (1000 / Math.max(1, now - last) - fps) * 0.05;
  last = now;
  if (still) return;
  step(dt);
  renderer.info.reset();
  draw(dt);
  ui.show(journey, localHour(hour, longitude(journey.place)), auto);
  if (now - told < 250) return;
  told = now;
  lab.setStats(`${fps.toFixed(0)} fps · ${renderer.info.render.drawCalls} draws · ${Math.round(renderer.info.render.triangles / 1000)}k triangles`);
}

await load.step('shaders');
renderer.info.autoReset = false;
await warm();
lab.apply();
draw(0, true);
const recovery = restoreView('planet', document.body, async (old) => {
  const next = await rendererFor();
  unbind();
  old.domElement.replaceWith(next.renderer.domElement);
  renderer = next.renderer;
  renderer.info.autoReset = false;
  hands(renderer.domElement);
  unbind = bindViewportResize(renderer.domElement, fit);
  try {
    old.dispose();
  } catch {
    // Its device is gone already.
  }
  planet.forget();
  await warm();
  // All the pictures of the ground at once, or the sea would be a dark plain for a second.
  draw(0, true);
  await renderer.setAnimationLoop(loop);
  return renderer;
});
recovery.watch(renderer);
if (measuring) meter({ renderer })!(loop);
else await renderer.setAnimationLoop(loop);
await load.done();
waited = 0;

const stats = () => ({ frames: planet.frames, backend: first.name, ...planet.stats, draws: renderer.info.render.drawCalls, all: renderer.info.render.triangles, climb: journey.climb, height: journey.height, altitude: journey.altitude, ground: journey.ground, exposure: planet.view.exposure.value, hour, auto });
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats, journey, planet, visit: (id: string) => visit(PLACES.find((p) => p.id === id)!), takeOff, land,
  lose: () => {
    const { device, gl } = renderer.backend as { device?: { destroy(): void }; gl?: WebGL2RenderingContext };
    if (device) device.destroy();
    else gl?.getExtension('WEBGL_lose_context')?.loseContext();
  },
  get renderer() { return renderer; },
  hold: (on: boolean) => { still = on; },
  heightAt: planetHeight,
  /** One step of a journey, for series of pictures. */
  go: (dt: number, all = false) => {
    still = true;
    step(dt);
    renderer.info.reset();
    draw(dt, all);
    ui.show(journey, localHour(hour, longitude(journey.place)), auto);
    return stats();
  },
  pose: (p: PlanetPlace & { id?: string; height?: number; climb?: number; hour?: number; tilt?: number }) => {
    still = true;
    auto = false;
    const known = PLACES.find((q) => q.id === p.id), at = { ...(known && framed(known)), ...p } as Stop;
    journey.stand(at, p.climb ?? (p.height === undefined ? undefined : journey.climbTo(p.height)));
    if (at.hour !== undefined) hour = hourFor(at.hour, at.lon);
    journey.tilt = p.tilt ?? 0;
    draw(0, true);
    renderer.info.reset();
    draw(1, true);
    ui.show(journey, localHour(hour, longitude(journey.place)), auto);
    return stats();
  },
};
