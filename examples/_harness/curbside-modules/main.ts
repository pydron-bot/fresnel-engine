/**
 * Dev harness: Curbside's engine modules on the WebGPU pipeline (`GamePipeline` + `GameSky`), WebGL 2 fallback with
 * `?backend=webgl`. Renders a block of a Curbside map with `MapCityBuilder` (+ GLB props), crowds of `CharacterBatch`
 * characters in varied outfits / clips / held weapons, `TrafficSystem` GLB cars, a hero `VehicleGlbLibrary` car and,
 * on water maps, the `CrestOcean` sea. Deterministic: the simulation advances a fixed 1/30 s per rendered frame.
 *
 * URL: `?map=city|lowkey|northridge` `&shot=tilt|street|crowd|top` `&hour=15` `&rain=0..1` `&tier=` `&backend=webgl`
 * `&clean=1` (hide the overlay) `&frames=N` (stop simulating after N frames, keep rendering); debug: `&no=city,chars,
 * traffic,sprites,transparent` (skip systems), `&rim=0` (no character rim light), `&height=26` (tilt camera height).
 */
import * as THREE from 'three/webgpu';
import { GamePipeline, GameSky } from '../../../src/webgpu/game';
import { CrestOcean } from '../../../src/webgpu/water/ocean';
import { MapCityBuilder, type CityMapFile } from '../../../src/world/cityMap';
import { CharacterBodies, type CharacterModel } from '../../../src/assets/characterBatch';
import { TrafficSystem } from '../../../src/ai/traffic';
import { VehicleGlbLibrary } from '../../../src/assets/vehicleGlb';
import { ENGINE_VERSION } from '../../../src/version';
import { CURBSIDE_MAP_STYLE } from '../../curbside-city/mapStyle';
import { CURBSIDE_CHARACTER_BODIES, randomCrowdOutfit, type CurbsideBody } from '../../curbside-city/characterProfile';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC } from '../../curbside-city/trafficProfile';

const params = new URLSearchParams(location.search);
const mapId = params.get('map') ?? 'city';
const shot = params.get('shot') ?? 'tilt';
const hour = Number(params.get('hour') ?? 15.2);
const rain = Number(params.get('rain') ?? 0);
const stopAfter = Number(params.get('frames') ?? Infinity);
if (params.get('clean') === '1') document.body.classList.add('clean');
/** Debug: `?no=city,chars,traffic,ocean` skips systems. */
const skip = new Set((params.get('no') ?? '').split(','));

const WATER: Record<string, { level: number; chop: number; deep: number; shallow: number } | undefined> = {
  lowkey: { level: -0.35, chop: 0.95, deep: 0x053a54, shallow: 0x16a3a8 },
  northridge: { level: -1.4, chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e },
  testlake: { level: -0.25, chop: 0.45, deep: 0x0b2938, shallow: 0x265d6e },
};
const FOCUS: Record<string, [number, number]> = { city: [9.5, 9.5], lowkey: [-360, -110], northridge: [-48, 64] };

const assetBase = new URL('../../assets/curbside/', location.href).href;
const map = (await (await fetch(`${assetBase}maps/${mapId}.json?v=${ENGINE_VERSION}`)).json()) as CityMapFile;
const look = (params.get('look') ?? '').split(',').map(Number);
const [fx, fz] = look.length === 2 && look.every(Number.isFinite) ? look : (FOCUS[mapId] ?? [map.places.spawn.x, map.places.spawn.z]);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.15, 950);
scene.add(camera);
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: 1.08,
  onFatal: (m) => document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#fca5a5;white-space:pre-wrap;z-index:20">${m}</pre>`),
});
const sky = new GameSky(scene, pipeline, { hour, shadowHalfSpan: 72 });
sky.rain = rain;

// ---- City
const city = new MapCityBuilder(scene, map, undefined, CURBSIDE_MAP_STYLE);
city.group.visible = !skip.has('city');
city.group.traverse((o) => {
  const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
  if (skip.has('sprites') && (o as THREE.Sprite).isSprite) o.visible = false;
  if (skip.has('transparent') && mat && !Array.isArray(mat) && mat.transparent) o.visible = false;
});
void city.props?.upgradeFromGlb(`${assetBase}props.glb?v=${ENGINE_VERSION}`);

// ---- Ocean (water maps)
const water = WATER[mapId];
const ocean = water ? new CrestOcean({ waterLevel: water.level, chopScale: water.chop }) : null;
const oceanSurf = ocean?.createMesh({ size: 1600, segments: 72, deepColor: water!.deep, shallowColor: water!.shallow }) ?? null;
if (oceanSurf) {
  oceanSurf.mesh.position.set(0, water!.level, 0);
  scene.add(oceanSurf.mesh);
}
const boats: THREE.Mesh[] = [];
if (ocean) {
  const boatGeo = new THREE.BoxGeometry(2.4, 0.9, 6.2);
  const boatMat = new THREE.MeshStandardNodeMaterial({ color: 0xf8fafc, roughness: 0.35 });
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(boatGeo, boatMat);
    b.castShadow = true;
    scene.add(b);
    boats.push(b);
  }
}

// ---- Characters: a lineup of varied outfits / clips / weapons + a scattered crowd
const bodies = new CharacterBodies(scene, assetBase, { ...CURBSIDE_CHARACTER_BODIES, castShadows: true, cacheBust: ENGINE_VERSION });
let seed = 2024;
const rand = (): number => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
};
bodies.batchList.forEach((b) => (b.rng = rand));
if (skip.has('chars')) for (const b of bodies.batchList) b.mesh.removeFromParent();
const LINEUP: CurbsideBody[] = ['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat', 'cop', 'player', 'ped_slim', 'ped_stocky', 'ped_coat', 'player_f', 'cop'];
interface Actor { m: CharacterModel; speed: number; down: boolean; act: number }
const actors: Actor[] = [];
LINEUP.forEach((body, i) => {
  const outfit = body === 'cop' ? { look: { hair: 0, hat: 0, back: 0, pattern: 0 } } : randomCrowdOutfit(body, rand, i % 3 === 0);
  if (body !== 'cop' && outfit.look) outfit.look.pattern = [0, 1, 2, 3, 4, 5][i % 6];
  const m = bodies.create(body, outfit);
  m.root.position.set(fx - 7.7 + i * 1.4, 0, fz + 4.2);
  m.root.rotation.y = Math.PI;
  scene.add(m.root);
  const a: Actor = { m, speed: 0, down: false, act: i };
  if (i === 1) a.speed = 1.5;
  if (i === 2) a.speed = 5;
  if (i === 3) m.hold('pistol');
  if (i === 4) m.hold('smg');
  if (i === 5) m.hold('shotgun');
  if (i === 6) a.down = true;
  if (i === 7) m.hold('rocket');
  if (i === 9) m.arrested = true;
  if (i === 10) m.cowering = true;
  actors.push(a);
});
for (let i = 0; i < 24; i++) {
  const body = (['player', 'player_f', 'ped_slim', 'ped_stocky', 'ped_coat'] as const)[i % 5];
  const m = bodies.create(body, randomCrowdOutfit(body, rand, i % 4 === 0));
  const ang = i * 2.399;
  const r = 9 + (i % 6) * 3.2;
  m.root.position.set(fx + Math.cos(ang) * r, 0, fz + 10 + Math.sin(ang) * r);
  m.root.rotation.y = ang;
  scene.add(m.root);
  actors.push({ m, speed: i % 3 === 0 ? 0 : 1.3 + (i % 4) * 0.3, down: false, act: -1 });
}

// ---- Traffic + hero car
const traffic = new TrafficSystem(scene, city.graph, 28, () => 0, {
  profile: mapId === 'northridge' ? CURBSIDE_COUNTRY_TRAFFIC : CURBSIDE_CITY_TRAFFIC,
  parkedCount: 10,
  seed: map.seed || 1337,
  rng: rand,
});
let hero: THREE.Object3D | null = null;
if (!skip.has('traffic')) void VehicleGlbLibrary.load(`${assetBase}vehicles.glb?v=${ENGINE_VERSION}`, `${assetBase}vehicle_decals.png?v=${ENGINE_VERSION}`).then((lib) => {
  traffic.attachVehicleArchetypes(lib.instancedGeometries, lib.decals);
  const names = lib.archetypeNames;
  const inst = lib.createInstance(names.includes('sports') ? 'sports' : names[0], 0x5fd0c9);
  if (inst) {
    hero = inst.root;
    inst.root.position.set(fx + 3.5, 0, fz - 2);
    inst.root.rotation.y = 0.35;
    inst.root.traverse((o) => { o.castShadow = true; });
    if (inst.frontWheels[0]) inst.frontWheels[0].rotation.y = 0.35;
    scene.add(inst.root);
  }
  const police = lib.createInstance('police', 0xf2f2f2);
  if (police) {
    police.root.position.set(fx - 4.5, 0, fz - 6);
    police.root.rotation.y = -0.5;
    for (const m of police.sirenBlueMats) m.emissiveIntensity = 6;
    scene.add(police.root);
  }
});

// ---- Camera presets
function placeCamera(): void {
  camera.up.set(0, 1, 0);
  if (shot === 'street') {
    camera.fov = 60;
    camera.position.set(fx + 1.5, 2.4, fz - 10);
    camera.lookAt(fx - 1, 1.2, fz + 22);
  } else if (shot === 'crowd') {
    camera.fov = 50;
    camera.position.set(fx, 1.9, fz - 4.5);
    camera.lookAt(fx, 1.0, fz + 4.2);
  } else if (shot === 'top') {
    camera.fov = 45;
    camera.position.set(fx, 30, fz + 0.01);
    camera.up.set(0, 0, -1);
    camera.lookAt(fx, 0, fz);
  } else {
    // Curbside's `view=tilt` inspection camera (driving height 26, pitch 0.78, fov 44).
    const h = Number(params.get('height') ?? 26);
    const dist = (h * Math.tan((45 * Math.PI) / 360)) / Math.tan((44 * Math.PI) / 360);
    camera.fov = 44;
    camera.position.set(fx, dist * Math.cos(0.78), fz + dist * Math.sin(0.78));
    camera.up.set(0, 0, -1);
    camera.lookAt(fx, 0, fz);
  }
  camera.updateProjectionMatrix();
}
placeCamera();

document.getElementById('backend')!.textContent = `${pipeline.backendName} · ${pipeline.tier}`;
const statsEl = document.getElementById('stats')!;
const focus = new THREE.Vector3(fx, 0, fz);
const DT = 1 / 30;
let simTime = 0;
let frames = 0;

function step(): void {
  simTime += DT;
  const night = sky.night;
  city.update(simTime, 0.2 + rain * 0.6, night);
  city.updatePerformance(fx, fz, 160, true, false);
  traffic.update(DT, simTime, focus, night);
  for (const a of actors) {
    if (a.act === 3 || a.act === 4) { if (Math.floor(simTime * 2) % 3 === 0) a.m.shoot(); }
    if (a.act === 8 && Math.floor(simTime) % 4 === 0) a.m.cheer();
    if (a.act === 11 && Math.floor(simTime) % 5 === 0) a.m.hail();
    if (a.act === 0 && Math.floor(simTime * 3) % 7 === 0) a.m.flash();
    if (a.speed > 0 && a.act < 0) {
      const yaw = a.m.root.rotation.y;
      a.m.root.position.x += Math.sin(yaw) * a.speed * DT;
      a.m.root.position.z += Math.cos(yaw) * a.speed * DT;
    }
    a.m.update(DT, a.speed, a.down, a.down ? Infinity : Infinity, true);
  }
  if (ocean && oceanSurf) {
    oceanSurf.uniforms.uTime.value = simTime;
    oceanSurf.uniforms.uSunDir.value.copy(sky.sunDir);
    boats.forEach((b, i) => {
      const a = simTime * 0.05 + i * 1.1;
      const bx = fx - 60 + Math.cos(a) * (40 + i * 25);
      const bz = fz - 90 + Math.sin(a) * (30 + i * 20);
      b.position.set(bx, ocean.sample(bx, bz, simTime).height + 0.25, bz);
      b.rotation.y = -a;
    });
  }
}

const tick = (): void => {
  if (frames < stopAfter) step();
  if (params.get('rim') === '0') bodies.setLighting(sky.night, 0x000000, 0x000000);
  else bodies.setLighting(sky.night);
  bodies.flushAll();
  sky.update(camera.position, DT);
  pipeline.render(DT);
  frames++;
  if (frames % 10 === 0) {
    const s = pipeline.stats;
    statsEl.textContent = `v${ENGINE_VERSION} · ${s.draws} draws · ${(s.triangles / 1000).toFixed(0)}k tris · ${bodies.batchList.reduce((n, b) => n + b.shown.length, 0)} chars`;
  }
  requestAnimationFrame(tick);
};
// A few simulation steps before the first frame so traffic and clips have settled.
for (let i = 0; i < 20; i++) step();
requestAnimationFrame(tick);

(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, ...pipeline.stats, hero: !!hero }),
};
