/**
 * Night light: the proof page. `?view=rural|oncoming|high|dark|town|wet|behind|far|lambert`, `?moon=` (lx), `?cars=`,
 * `?backend=webgl`, `?time=` (s), `?rods=0`, `?glare=0`, `?exposure=` (stops). One still, or `?play=1` to drive.
 */
import * as THREE from 'three/webgpu';
import { float, pass, texture, uniform } from 'three/tsl';
import { buildCabin, CABIN_LAMPS, cabinLamps } from './cabin';
import { eye, eyeNode } from './eye';
import { LAMP, Lamps } from './lamps';
import { LightStrip } from './lightStrip';
import { AMBER, HALOGEN, LED, night, RED, SHADOW_BOXES, SODIUM } from './nightLight';
import { LANE, OTHER, roadX, roadY } from './road';
import { buildLand, buildSigns, buildSky, buildTown, buildTrees, random, towns } from './scenery';
import { adaptation, exposureFor, townGlow, uExposure } from './units';
import { MODELS, PAINTS, Traffic } from './vehicles';

const q = new URLSearchParams(location.search), view = q.get('view') ?? 'rural';
const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
const VIEWS: Record<string, { moon?: number; high?: number; town?: boolean; wet?: number; behind?: boolean; near?: number; lambert?: number; time?: number }> = {
  rural: {}, oncoming: { near: 38 }, high: { high: 1, near: 420 }, dark: { moon: 0, near: 200 }, town: { town: true, near: 55 }, wet: { wet: 1, near: 60 }, behind: { behind: true, near: 62 }, far: { near: 520 }, lambert: { lambert: 1 },
};
const set = VIEWS[view] ?? {}, moon = num('moon', set.moon ?? 0.1), behind = !!set.behind;

const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: q.get('backend') === 'webgl' });
await renderer.init();
renderer.info.autoReset = false;
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NoToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(num('fov', behind ? 50 : 54), innerWidth / innerHeight, 0.08, 9000);
camera.layers.enable(1); camera.layers.enable(2);
night.moon.value = moon; night.high.value = set.high ?? 0; night.wet.value = set.wet ?? 0; night.lambert.value = set.lambert ?? 0;
night.sky.value = 0.0012 + moon * 0.06 + (set.town ? 0.05 : 0);
// Springfield (480,000 people) 180 km ahead, Rolla (20,000) 14 km ahead, St. Louis (2,800,000) 145 km behind.
towns[0].value.set(0.15, -0.99, townGlow(20000, 14) + townGlow(480000, 180), 0.42);
towns[1].value.set(-0.1, 0.995, townGlow(2800000, 145), 0.6);
towns[2].value.set(0.6, -0.8, set.town ? 40 : 0.12, 1.2);
eye.rods.value = num('rods', 1);

const strip = new LightStrip(), lamps = new Lamps(1200, night.wet), traffic = new Traffic(strip);
lamps.strength.value = num('glare', 1);
const place = buildTown(strip, !!set.town);
scene.add(buildSky(), buildLand(strip), buildTrees(strip), buildSigns(strip), place.group, lamps.cores, lamps.glare, lamps.streaks, ...traffic.meshes);
lamps.streaks.visible = night.wet.value > 0.02;

// ---- One look back for all three mirrors: 70 degrees wide, 960 x 192, without trees and glare.
const rear = new THREE.RenderTarget(960, 192, { type: THREE.HalfFloatType });
rear.texture.minFilter = rear.texture.magFilter = THREE.LinearFilter;
const rearCamera = new THREE.PerspectiveCamera(16, 5, 0.5, 6000), rearView = uniform(new THREE.Matrix4());
const cabin = buildCabin(rear.texture, rearView);
if (!behind) scene.add(cabin);

// ---- Traffic. The first ones are placed for the picture, the rest by the hour: 40 % trucks, as on I-44 at night.
interface Car { s: number; lane: number; way: number; model: number; speed: number; paint: number; led: boolean; high: boolean; brake: number }
const r = random(11), cars: Car[] = [], near = set.near ?? 88, total = num('cars', 30);
const add = (s: number, lane: number, way: number, model: number, more: Partial<Car> = {}) => cars.push({ s, lane, way, model, speed: 29 + r() * 4, paint: PAINTS[Math.floor(r() * PAINTS.length)], led: r() < 0.55, high: false, brake: 0, ...more });
add(46, 1, 1, 0, { paint: 0x8d9298 }); add(83, 0, 1, 3); add(150, 1, 1, 2); add(238, 1, 1, 3); add(330, 0, 1, 1); add(-24, 0, 1, 1); add(-58, 1, 1, 3);
add(near, 0, -1, 1, { led: true }); add(near + 34, 1, -1, 3); add(near + 95, 0, -1, 0, { high: view === 'oncoming', led: true }); add(near + 170, 1, -1, 2);
for (let i = cars.length, s = 420; i < total; i++, s += 40 + r() * 210) add(s, r() < 0.7 ? 1 : 0, i % 2 ? 1 : -1, r() < 0.4 ? 3 : Math.floor(r() * 3));

const OWN_T = LANE / 2, turn = (s: number) => Math.atan2(roadX(s + 1) - roadX(s - 1), 2), eyeAt = new THREE.Vector3(), m4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), upward = new THREE.Vector3(0, 1, 0);
let clock = num('time', set.time ?? 0);
function frame(dt: number): void {
  clock += dt;
  strip.begin(); lamps.begin(); traffic.begin();
  // Our own car stays at s = 0; the road's things are still here (the build moves the world under it).
  const boxes: { x: number; y: number; z: number; hx: number; hy: number; hz: number; far: number }[] = [];
  const lit: { x: number; y: number; z: number; cd: number; tint: THREE.Vector3 }[] = [];
  let veil = 0;
  camera.position.set(roadX(0) + OWN_T - 0.37, 1.2, 0);
  camera.rotation.set(-0.045, -0.055, 0);
  if (behind) { camera.position.set(roadX(-9) + OWN_T + 0.2, 2.9, 9.4); camera.rotation.set(-0.13, 0, 0); }
  camera.updateMatrixWorld();
  eyeAt.copy(camera.position);
  const all: Car[] = behind ? [{ s: -0.35, lane: 1, way: 1, model: 0, speed: 31, paint: 0x1b3357, led: true, high: !!night.high.value, brake: 0 }, ...cars] : cars;
  all.forEach((c, i) => {
    const own = behind && i === 0, s = own ? c.s : c.s + (c.speed * c.way - 31) * clock, m = MODELS[c.model];
    const t = c.way > 0 ? (c.lane ? 1 : -1) * LANE / 2 : OTHER - (c.lane ? 1 : -1) * LANE / 2;
    const x = roadX(s) + t, y = roadY(s), z = -s, yaw = -turn(s) + (c.way > 0 ? 0 : Math.PI), fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    if (Math.abs(s) < 900) traffic.put(c.model, m4.compose(new THREE.Vector3(x, y, z), quat.setFromAxisAngle(upward, yaw), new THREE.Vector3(1, 1, 1)), c.paint);
    const half = m.long / 2, warm = c.led ? LED : HALOGEN;
    if (!own && s > -5 && s < 260) boxes.push({ x, y: y + m.tall / 2, z, hx: m.wide / 2, hy: m.tall / 2 - 0.1, hz: half - 0.1, far: Math.abs(s) });
    const wx = (side: number, along: number) => x + rx * side + fx * along, wz = (side: number, along: number) => z + rz * side + fz * along;
    const headS = s + half * c.way;
    if (!own) strip.head(headS, t, c.way, c.high ? 1 : 0, m.head[0]);
    const red = c.brake ? 90 : 8;
    strip.tail(s - half * c.way, t, c.way, red * 2);
    for (const side of [-1, 1]) {
      // (Low beams point a little down: 0.4 degrees.)
      if (!own) lamps.add(c.high ? LAMP.headHigh : LAMP.head, wx(side * m.head[1], half + 0.02), y + m.head[0], wz(side * m.head[1], half + 0.02), fx, 0, fz, warm, 1, m.head[2], 1);
      lamps.add(LAMP.back, wx(side * m.tail[1], -half - 0.03), y + m.tail[0], wz(side * m.tail[1], -half - 0.03), -fx, 0, -fz, RED, red, m.tail[2], 1);
    }
    for (const [mx, my, mz, colour] of m.marks) lamps.add(LAMP.around, wx(mx, -mz), y + my, wz(mx, -mz), 0, 0, 0, colour === 'amber' ? AMBER : RED, 1.1, 0.035, 0.6);
    if (c.way < 0 && s > 0 && s < 400) { const d2 = (x - eyeAt.x) ** 2 + s * s, cd = c.high ? 9000 : 1300; lit.push({ x: x - roadX(0) - OWN_T, y: y + m.head[0], z: -(s - half), cd, tint: warm }); veil += (cd / d2) * 10 / Math.max(4, Math.atan2(Math.abs(x - eyeAt.x), s) * 57.3) ** 2; }
    else if (c.way > 0 && s < 0 && s > -160 && !own) lit.push({ x: x - roadX(0) - OWN_T, y: y + m.head[0], z: -(s + half), cd: 520, tint: warm });
  });
  let street = 0;
  for (const l of place.lamps) {
    const x = roadX(l.s) + l.t, y = roadY(l.s) + l.h;
    strip.street(l.s, l.t, l.cd, l.h);
    lamps.add(LAMP.around, x, y - 0.1, -l.s, 0, 0, 0, SODIUM, l.cd * 0.35, 0.16, 0.8);
    const d2 = (x - eyeAt.x) ** 2 + l.s * l.s + (l.h - 1) ** 2;
    street += (l.cd * l.h) / d2 ** 1.5;
    if (l.s > -60 && l.s < 90) lit.push({ x: x - roadX(0) - OWN_T, y, z: -l.s, cd: l.cd, tint: SODIUM });
  }
  strip.head(0, 0, 1, 0, -99); // (Nothing: keeps one quad there when the road is empty.)
  // The nearest cars throw the shadows of our own lamps.
  boxes.sort((a, b) => a.far - b.far);
  for (let i = 0; i < SHADOW_BOXES; i++) { const b = boxes[i]; night.boxes.array[i * 2].set(b?.x ?? 0, b?.y ?? -99, b?.z ?? 0, 0); night.boxes.array[i * 2 + 1].set(b?.hx ?? 0.1, b?.hy ?? 0.1, b?.hz ?? 0.1, 0); }
  // The strongest four outside light the cabin.
  const share = (l: (typeof lit)[number]) => l.cd / (l.x ** 2 + (l.y - 1) ** 2 + l.z ** 2);
  lit.sort((a, b) => share(b) - share(a));
  for (let i = 0; i < CABIN_LAMPS; i++) { const l = lit[i]; cabinLamps.at.array[i].set(l?.x ?? 0, l?.y ?? 9, l?.z ?? -9, l?.cd ?? 0); cabinLamps.tint.array[i].set(l?.tint.x ?? 0, l?.tint.y ?? 0, l?.tint.z ?? 0, 0); }
  night.lamp.value.set(roadX(2.4) + OWN_T, 0.66, -2.4);
  night.yaw.value = turn(8);
  cabin.position.set(roadX(0) + OWN_T, 0, 0); cabin.updateMatrixWorld();
  uExposure.value = exposureFor(adaptation(0.55 + 0.35 * night.high.value, street, veil)) * 2 ** num('exposure', 0);
  lamps.end(); traffic.end();
  strip.render(renderer);
  if (!behind) {
    rearCamera.position.copy(camera.position); rearCamera.rotation.set(-0.02, Math.PI, 0); rearCamera.updateMatrixWorld();
    rearView.value.copy(rearCamera.projectionMatrix).multiply(rearCamera.matrixWorldInverse);
    renderer.setRenderTarget(rear); renderer.render(scene, rearCamera); renderer.setRenderTarget(null);
  }
}

const picture = pass(scene, camera, { samples: 4 }), post = new THREE.RenderPipeline(renderer);
post.outputColorTransform = false;
post.outputNode = eyeNode(picture);
void float; void texture;

const log = document.getElementById('log')!;
async function still(): Promise<void> {
  for (let i = 0; i < 2; i++) { renderer.info.reset(); frame(0); post.render(); }
  await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
  Object.assign(window, { nightDone: { view, exposure: uExposure.value, lamps: lamps.n, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, backend: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL 2' } });
}
if (q.has('play')) { let last = performance.now(); renderer.setAnimationLoop((now) => { frame(Math.min(0.1, (now - last) / 1000)); last = now; post.render(); log.textContent = `${lamps.n} lamps, exposure ${uExposure.value.toFixed(3)}`; }); }
else await still();
