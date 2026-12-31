import { measuring, meter } from '../compare/measure';
/**
 * Feature page: a road between two towns, without a loading screen (`fresnel-engine/experimental`: `RoadLine`,
 * `RibbonView`, `RoadPlaces`; `HighwayTraffic`). Port Sterling and Test Lake, Curbside's two smallest maps, five
 * kilometers apart. W and S go faster and slower, A and D steer within the road, T turns round.
 * URL: `?s=2500` meters from the first crossing, `?speed=40` m/s, `?still=1`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { backendFromUrl, bindViewportResize, gpu, tierFromUrlOrDevice } from '../../../src/index';
import { RoadPlaces, roadSpot } from 'fresnel-engine/experimental';
import { followAccel, HighwayTraffic } from '../../../src/ai/highway';
import { buildTrafficArchetype, FLEET_BY_ID } from '../../night-drive/vehicles/trafficFleet';
import { STAGE, startLoading } from '../loading';
import { createLab } from '../shell';
import { Cars, PIECE, road, sky, Trees } from './look';
import { carriageway, FROM, LANE, limit, line, MEDIAN, SHARES, TO, TOWNS, TRAFFIC, type Town } from './route';
import { Towns } from './towns';

const load = startLoading('world-roads', [STAGE.renderer, STAGE.scene, STAGE.shaders]);
await load.step('renderer');
const info = await gpu.createGpuRenderer({ forceWebGL: backendFromUrl() === 'webgl', antialias: true, onFatal: load.fail });
const { renderer } = info, tier = tierFromUrlOrDevice(), small = tier === 'phone' || tier === 'low', query = new URLSearchParams(location.search);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, small ? 1.5 : 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.2;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
renderer.domElement.style.touchAction = 'none';

await load.step('scene');
/** Nothing further away can be seen, m. */
const SIGHT = small ? 650 : 900;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.3, SIGHT * 2), air = sky(scene, SIGHT, small ? 1024 : 2048);
const number = (key: string, otherwise: number, least: number, most: number): number => { const v = Number(query.get(key) ?? otherwise); return Number.isFinite(v) ? Math.min(most, Math.max(least, v)) : otherwise; };

// ---- The road, its trees and who drives on it. All of it counts in meters along the road.
const levels = 3, trees = new Trees(Math.ceil((2 * (SIGHT + 60)) / PIECE) + 8 * levels, small ? 10 : 22), ribbon = road(SIGHT, (piece, level) => trees.changed(piece, level));
const sim = new HighwayTraffic({ roads: [carriageway(1), carriageway(-1)], kinds: SHARES, seed: 9, most: small ? 40 : 80, ahead: SIGHT + 200, behind: SIGHT + 100 }), cars = new Cars(sim, SIGHT);
const own = new THREE.Mesh(buildTrafficArchetype({ ...FLEET_BY_ID.get('coupe')!, paintHex: 0xb3261e }, 'near'), new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 }));
own.castShadow = true;
own.matrixAutoUpdate = false;
scene.add(ribbon.group, trees.group, cars.group, own);

// ---- The towns.
const player = { s: number('s', 40, 5, line.length - 5), way: 1 as 1 | -1, side: LANE + 0.4, speed: 0, wish: 0, turn: 0, turning: 0 }, spot = roadSpot();
let loading = true, late = 0, begun = 0;
const towns = new Towns(renderer, scene, camera, (town, seconds) => { places.done(town.id, loading ? undefined : seconds); log(`${town.name} is ready after ${seconds.toFixed(1)} s, ${Math.round(places.places.find((p) => p.place.id === town.id)!.far)} m before it`); });
const events: string[] = [];
const log = (what: string): void => { events.push(`${Math.round(player.s)} m: ${what}`); };
const first: Promise<void>[] = [];
const places = new RoadPlaces(TOWNS, { sight: SIGHT, takes: 14 }, (p) => { begun++; log(`${(p as Town).name} is begun`); const t = towns.build(p as Town, loading); if (loading) first.push(t); else t.catch((e) => { throw e; }); }, (p) => { log(`${(p as Town).name} is let go`); towns.drop(p as Town); });

const eye = new THREE.Vector3(), look = new THREE.Vector3(), at = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
let snap = true;
/** Everything that was put down in the old numbers. */
function recount(): void {
  const { zero, shift } = places;
  eye.add(shift as THREE.Vector3);
  look.add(shift as THREE.Vector3);
  ribbon.count(zero);
  trees.count(zero);
  air.level.value = -0.7 - zero.y;
  log(`the scene counts from ${Math.round(zero.x)}, ${Math.round(zero.y)}, ${Math.round(zero.z)}`);
}

const keys = new Set<string>();
let cruise = true, pace = number('speed', 0, 0, 60);
function drive(dt: number): void {
  const p = player, lane = (s: number): number => LANE + 0.35 + (s > FROM + 110 && s < TO - 110 ? 2.75 : 0);
  if (p.turning > 0) {
    // Round in a tight half circle, as in a film that cuts.
    p.turning = 0;
    p.way = p.way > 0 ? -1 : 1;
    p.speed = 0;
    snap = true;
  }
  const most = pace || limit(p.s), gas = keys.has('KeyW') || keys.has('ArrowUp'), brake = keys.has('KeyS') || keys.has('ArrowDown');
  let a = gas ? 4 : brake ? -8 : cruise ? Math.max(-2, Math.min(3, (most - p.speed) * 0.8)) : -0.3;
  const lead = sim.playerLead();
  if (lead >= 0 && !gas) a = Math.min(a, followAccel(p.speed, 3, 3, 1.1, 3, sim.gapTo(lead), sim.v[lead]));
  // The end of the road, or a town that isn't there yet: it stops for them.
  const left = p.way > 0 ? line.length - 20 - p.s : p.s - 20;
  a = Math.min(a, followAccel(Math.max(0.1, p.speed), 3, 3, 0.8, 2, Math.max(0.1, left), 0));
  if (places.late) { late += dt; a = Math.min(a, -4); }
  p.speed = Math.max(0, Math.min(65, p.speed + a * dt));
  const steer = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0), to = steer ? p.side + steer * 4 : lane(p.s), move = Math.max(-1, Math.min(1, (to - p.side) * 0.8)) * Math.min(3, p.speed * 0.2);
  p.turn += (Math.atan2(move, Math.max(4, p.speed)) - p.turn) * Math.min(1, dt * 6);
  p.side = Math.max(-7.6, Math.min(7.6, p.side + move * dt));
  p.s += p.speed * p.way * dt;
}

const probe = { frames: 0, longest: 0, over20: 0, over33: 0, ribbon: 0, busiest: 0 };
let time = 0, stood = 0;
function update(dt: number): void {
  time += dt;
  drive(dt);
  const { s, way, side, speed } = player, { x, y, z } = line.at(s, 0, spot);
  if (places.update(x, y, z, speed)) recount();
  const { zero } = places;
  towns.count(zero);
  for (const p of places.places) { const b = towns.there.get(p.place.id as Town['id']); if (b) b.group.visible = p.seen || b.unseen.length > 0; }
  probe.ribbon = Math.max(probe.ribbon, ribbon.update(s - FROM, way, speed, small ? 1 : 1.5));
  Object.assign(sim.player, { road: way > 0 ? 0 : 1, x: way > 0 ? s - TRAFFIC[0] : TRAFFIC[1] - s, y: side - MEDIAN / 2 - LANE, speed, length: 4.56, width: 1.86 });
  sim.update(dt);
  cars.update(s, zero);
  towns.update(time);
  Cars.place(s, side * way, way, player.turn, zero, own.matrix);
  at.setFromMatrixPosition(own.matrix);
  // Behind it and a little above, looking down the road.
  const back = line.at(s - way * 8.5, side * way * 0.92, spot), bx = back.x - zero.x, by = back.y - zero.y + 2.9, bz = back.z - zero.z, front = line.at(s + way * 14, side * way * 0.8, spot), follow = snap ? 1 : Math.min(1, dt * 9);
  eye.lerp(new THREE.Vector3(bx, by, bz), follow);
  look.lerp(new THREE.Vector3(front.x - zero.x, front.y - zero.y + 1.1, front.z - zero.z), follow);
  snap = false;
  if (!view) { camera.position.copy(eye); camera.up.copy(up); camera.lookAt(look); }
  else { camera.position.copy(at).add(view.from); camera.lookAt(at.x + view.to.x, at.y + view.to.y, at.z + view.to.z); }
  air.follow(at, camera.position);
}
let view: { from: THREE.Vector3; to: THREE.Vector3 } | null = null;

const go = (s: number, way: 1 | -1 = 1): void => { Object.assign(player, { s, way, side: LANE + 0.4, speed: 0 }); snap = true; };
const lab = createLab('world-roads', [
  { kind: 'slider', id: 'pace', label: 'Speed (0: as posted)', min: 0, max: 60, step: 1, value: pace, unit: ' m/s', onInput: (v) => { pace = v; } },
  { kind: 'buttons', label: 'Drive', buttons: [{ id: 'turn', label: 'Turn round', hotkey: 'KeyT', onClick: () => { player.turning = 1; } }, { id: 'cruise', label: 'By itself, or not', hotkey: 'KeyC', onClick: () => { cruise = !cruise; } }] },
], { tier });
lab.setBackend(info.backendName);
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

player.speed = 0;
{ const { x, y, z } = line.at(player.s, 0, spot); places.update(x, y, z, 0); recount(); }
await Promise.all(first);
loading = false;
ribbon.fill(player.s - FROM);
update(1 / 60);
sim.fill();
await load.step('shaders');
update(1 / 60);
{
  const saved: [THREE.Object3D, boolean, number | null, THREE.Matrix4 | null][] = [];
  const hiddenMat = new THREE.Matrix4().makeScale(0, 0, 0);
  scene.traverse((o) => {
    const isHiddenInst = o instanceof THREE.InstancedMesh && (!o.visible || o.count === 0);
    const isHiddenMesh = o instanceof THREE.Mesh && !o.visible;
    if (isHiddenInst || isHiddenMesh) {
      const prevM = o instanceof THREE.InstancedMesh && o.count === 0 ? new THREE.Matrix4() : null;
      if (prevM && o instanceof THREE.InstancedMesh) {
        o.getMatrixAt(0, prevM);
        o.setMatrixAt(0, hiddenMat);
        o.instanceMatrix.needsUpdate = true;
      }
      saved.push([o, o.visible, o instanceof THREE.InstancedMesh ? o.count : null, prevM]);
      o.visible = true;
      if (o instanceof THREE.InstancedMesh && o.count === 0) o.count = 1;
    }
  });
  try {
    await renderer.compileAsync(scene, camera);
    // Run one render with zero-scaled warmed instances so the directional shadow map compiles ShadowMaterial too.
    renderer.render(scene, camera);
  } finally {
    for (const [o, vis, count, prevM] of saved) {
      o.visible = vis;
      if (count !== null && o instanceof THREE.InstancedMesh) o.count = count;
      if (prevM && o instanceof THREE.InstancedMesh) {
        o.setMatrixAt(0, prevM);
        o.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
renderer.render(scene, camera);
lab.apply();
bindViewportResize(renderer.domElement, (w, h) => { camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); });

let last = measuring ? 0 : performance.now(), told = 0, fps = 60;
const still = query.has('still');
renderer.info.autoReset = false;
function frame(now: number): void {
  if (!measuring) requestAnimationFrame(frame);
  if (still) return;
  const gap = now - last, dt = Math.min(0.05, Math.max(0.001, gap / 1000)), from = performance.now();
  last = now;
  fps += (1000 / Math.max(1, gap) - fps) * 0.05;
  update(dt);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (++probe.frames > 60) {
    if (gap > probe.longest) probe.longest = gap;
    if (gap > 20) probe.over20++;
    if (gap > 33.4) probe.over33++;
    probe.busiest = Math.max(probe.busiest, performance.now() - from);
  }
  if (player.speed < 0.2 && places.late) stood += dt;
  if (now - told < 250) return;
  told = now;
  const next = player.way > 0 ? TOWNS[1] : TOWNS[0], seen = places.places.find((p) => p.seen);
  lab.setStats(`${fps.toFixed(0)} fps · ${(player.speed * 3.6).toFixed(0)} km/h · ${seen && seen.far === 0 ? (seen.place as Town).name : `${next.name} ${(Math.abs(line.along(next.x, next.z, next === TOWNS[0] ? 0 : line.length) - player.s) / 1000).toFixed(1)} km`}`);
}
if (measuring) meter({ renderer })!(frame);
else requestAnimationFrame(frame);
await load.done();

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: info.backendName, draws: renderer.info.render.drawCalls, triangles: renderer.info.render.triangles, s: player.s, speed: player.speed, cars: sim.count, zero: { ...places.zero }, shifts: places.shifts, takes: places.takes, state: places.places.map((p) => p.state), begun, late, stood, ...probe, memory: { ...renderer.info.memory } }),
  events, towns, places, ribbon, sim, player, line, scene, camera, renderer, go,
  pace: (v: number) => { pace = v; },
  view: (v: { from: [number, number, number]; to: [number, number, number] } | null) => { view = v && { from: new THREE.Vector3(...v.from), to: new THREE.Vector3(...v.to) }; },
  run: (seconds: number) => { for (let i = 0; i < seconds * 60; i++) update(1 / 60); renderer.info.reset(); renderer.render(scene, camera); },
};
