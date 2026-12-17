/**
 * Fresnel Engine — Exo Genesis: Touchdown (Colony Defense RTS Demo)
 *
 * Showcases:
 *  - ProceduralMusicEngine & MusicDirector (all 6 authentic Exo Genesis moods + live stem mute studio)
 *  - PrintedConstruction 3D-print building construction shader (glowing cyan cut-rim + wireframe twin + sparks)
 *  - ShieldDomes Fresnel energy-lattice protective dome with automatic hit-flash response
 *  - DynamicFlashLights 4-slot zero-recompile explosions & plasma impact lighting
 *  - 22 curated Blender GLB models from Exo Genesis (buildings, drones, rovers, tanks, alien waves, bioluminescent flora, wildlife)
 *  - Bioluminescent night flora ramp, Sol day/night cycle, coastal water, Auto Colony AI Commander & First-Person Rover cam
 *  - GamePipeline (WebGPURenderer + TSL post chain, WebGL 2 fallback via `?backend=webgl`) + GameSky (physical sky,
 *    volumetric clouds + cloud shadows, PMREM IBL); every material is a node material (GLB materials become their
 *    node twins so the flash-light and print-cut `shaderfx` features stack on them)
 */
import * as THREE from 'three/webgpu';
import {
  EngineLoop,
  EngineProfiler,
  InputManager,
  WaterSurface,
  ParticleSystem,
  WeatherSystem,
  AssetLibrary,
  ComputeSwarmField,
  DecalSystem,
  DebrisSystem,
  FlowFieldGrid,
  createAlienRegolithPbr,
  MusicDirector,
  MUSIC_LAYERS,
  TouchControls,
  detectDevice,
  type QualityTier,
  type WeatherMode,
} from '../../src/index';
import {
  ShieldDomes,
  type ShieldLook,
} from '../../src/kits/combat/index';
import {
  PrintedConstruction,
  DynamicFlashLights,
} from '../../src/kits/stylized/index';
import { createWorldQuery, GamePipeline, GameSky, tierFromUrlOrDevice, toNodeMaterial } from '../../src/webgpu';
import { EXO_MUSIC_PRESETS } from './musicPresets';

// ---------- Config & URL Parameters ----------
const params = new URLSearchParams(window.location.search);
const ASSET_BASE = new URL('../assets/exogenesis/', window.location.href).href;

type BuildingKind = 'civic' | 'solar' | 'battery' | 'depot' | 'turret' | 'bay' | 'shield';

interface BuildingSpec {
  readonly kind: BuildingKind;
  readonly label: string;
  readonly glb: string;
  readonly cost: number;
  readonly power: number; // + produces, - consumes
  readonly storage?: number;
  readonly maxHp: number;
  readonly radius: number;
  readonly buildTime: number;
  readonly scale: number;
}

const SPECS: Record<BuildingKind, BuildingSpec> = {
  civic: { kind: 'civic', label: 'Command Core', glb: 'exo-civic.glb', cost: 0, power: 16, storage: 60, maxHp: 600, radius: 7.2, buildTime: 1, scale: 1.0 },
  solar: { kind: 'solar', label: 'Solar Array', glb: 'exo-solar.glb', cost: 45, power: 20, maxHp: 140, radius: 4.0, buildTime: 5.0, scale: 0.95 },
  battery: { kind: 'battery', label: 'Battery Bank', glb: 'exo-battery.glb', cost: 50, power: 0, storage: 90, maxHp: 160, radius: 3.4, buildTime: 5.5, scale: 0.95 },
  depot: { kind: 'depot', label: 'Alloy Depot', glb: 'exo-depot.glb', cost: 65, power: -5, maxHp: 180, radius: 4.2, buildTime: 6.5, scale: 0.95 },
  turret: { kind: 'turret', label: 'Auto-Turret', glb: 'exo-turret.glb', cost: 75, power: -7, maxHp: 210, radius: 3.2, buildTime: 5.5, scale: 0.95 },
  bay: { kind: 'bay', label: 'Vehicle Bay', glb: 'exo-bay.glb', cost: 110, power: -9, maxHp: 260, radius: 5.0, buildTime: 8.0, scale: 0.92 },
  shield: { kind: 'shield', label: 'Shield Projector', glb: 'exo-shield.glb', cost: 125, power: -14, maxHp: 220, radius: 3.8, buildTime: 7.5, scale: 0.95 },
};

// ---------- Look (GamePipeline exposure / bloom; bloom rises at night for the bioluminescence) ----------
const EXPOSURE = 1.04;
const BLOOM_DAY = 0.34;
const BLOOM_NIGHT = 0.9;
/** Emissive gain on the flora's bioluminescence ramp (physical sky + AgX need more than the old WebGL look). */
const BIO_EMISSIVE_GAIN = 1.5;
let appliedBloom = BLOOM_DAY;
/** Night light lifts (× GameSky's physical moon key / hemisphere + IBL fill). */
const NIGHT_MOON_LIFT = 3.0;
const NIGHT_FILL_LIFT = 3.0;
/** Print cut-band / interior glow gain (the physical sun is ~2× the old WebGL key light). */
const PRINT_GLOW = 3.0;

// ---------- Alien Valley Terrain ("Touchdown") ----------
const WORLD_HALF = 115;
const WATER_Y = -2.2;

function terrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Smooth landing plateau around colony center
  const flatMask = THREE.MathUtils.smoothstep(r, 18, 48);
  const hills =
    Math.sin(x * 0.045 + 0.6) * Math.cos(z * 0.042 - 0.3) * 4.2 +
    Math.sin(x * 0.11 - z * 0.09) * 1.15 +
    Math.cos(x * 0.022 + z * 0.026) * 3.0;
  // Rim mountains around northern/eastern perimeter
  const rim = THREE.MathUtils.smoothstep(r, 64, 110) * 13.5;
  // Coastal lagoon carving on the south-west shore (strictly inside the 120×120 water plane -> 100% organic shore!)
  const shoreDist = Math.hypot(x + 52, z - 50);
  const cove = (1 - THREE.MathUtils.smoothstep(shoreDist, 10, 36)) * 6.8;
  return hills * flatMask + rim * (1 - THREE.MathUtils.clamp(cove / 4.5, 0, 1)) - cove;
}

function buildAlienTerrain(flashes: DynamicFlashLights): THREE.Mesh {
  const segs = 128;
  const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const cols = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const cSand = new THREE.Color('#9a6240');
  const cOchre = new THREE.Color('#b5754a');
  const cBasalt = new THREE.Color('#473b3a');
  const cShore = new THREE.Color('#3b5f63');
  const cPlateau = new THREE.Color('#895e47');

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);

    const n = Math.sin(x * 0.14) * Math.cos(z * 0.16) * 0.5 + 0.5;
    if (y < WATER_Y + 1.1) {
      c.copy(cShore).lerp(cSand, THREE.MathUtils.clamp((y - (WATER_Y - 1.2)) / 2.3, 0, 1));
    } else if (y > 6.5) {
      c.copy(cOchre).lerp(cBasalt, THREE.MathUtils.clamp((y - 6.5) / 7.5, 0, 1));
    } else {
      c.copy(cPlateau).lerp(cOchre, n * 0.72);
    }
    const r = Math.hypot(x, z);
    if (r < 22) c.lerp(new THREE.Color('#73584b'), (1 - r / 22) * 0.35);
    cols[i * 3] = c.r;
    cols[i * 3 + 1] = c.g;
    cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();

  const regolithPbr = createAlienRegolithPbr(18, 18);
  const mat = new THREE.MeshStandardNodeMaterial({
    vertexColors: true,
    map: regolithPbr.map,
    bumpMap: regolithPbr.bumpMap,
    bumpScale: 0.28,
    roughnessMap: regolithPbr.roughnessMap,
    roughness: 0.90,
    metalness: 0.06,
  });
  flashes.injectMaterial(mat);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.name = 'alien-terrain';
  return mesh;
}

// ---------- Renderer, Scene, Sky, Water, VFX ----------
const device = detectDevice();
const initialTier: QualityTier = params.get('tier') ? tierFromUrlOrDevice() : device.isPhone ? 'phone' : 'high';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.4, 520);
const pipeline = await GamePipeline.create(scene, camera, {
  tier: initialTier,
  exposure: EXPOSURE,
  bloomStrength: BLOOM_DAY,
  // Height-aware post effects (froxel fog ground, AO) see the valley and the south-west lagoon.
  world: createWorldQuery({ heightAt: terrainHeight, waterY: WATER_Y, lake: { x: -52, z: 50, r: 30 } }),
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;z-index:99;color:#fca5a5;white-space:pre-wrap;font-size:11px">${m}</pre>`);
  },
});
const renderer = pipeline.renderer;

const sky = new GameSky(scene, pipeline, { hour: 10.6, shadowMapSize: initialTier === 'phone' ? 1024 : 2048, cloudCoverage: 0.38 });
const water = new WaterSurface(scene, { size: 120, segments: 56, waterLevel: WATER_Y, center: [-52, 50], heightAt: terrainHeight });

const flashes = new DynamicFlashLights();
flashes.gain = 3.2;

const terrainMesh = buildAlienTerrain(flashes);
sky.clouds?.injectCloudShadows(terrainMesh.material as THREE.Material);
scene.add(terrainMesh);

const particles = new ParticleSystem(scene, 750, 900);
const decals = new DecalSystem(scene, 240);
const debris = new DebrisSystem(scene, { maxChunks: 192, heightAt: terrainHeight });
const spores = new ComputeSwarmField(scene, { count: 160, radius: 44, minY: 1.5, maxY: 9.0, speed: 2.2, color: 0x7ef7e4, size: 0.14 });
const profiler = new EngineProfiler({ pipeline, sky, open: params.get('profiler') === '1' });
const weather = new WeatherSystem(scene, 900, 420);
const shields = new ShieldDomes({ color: '#72f0ff', heightAt: terrainHeight });
scene.add(shields.group);
// Transparent FX stay out of the volumetric / depth pre-passes.
pipeline.hideFromPrePass(shields.group, spores.mesh, decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);

// FlowField routing alien waves around coastal water & outer structures toward Command Core
const waveFlow = new FlowFieldGrid({ minX: -96, minZ: -96, maxX: 96, maxZ: 96, cellSize: 4.0 });
waveFlow.addCircleObstacle(-52, 50, 26); // Coastal lagoon
waveFlow.computeField(0, 0);

// Glowing colony power conduit lines linking built structures to Command Core
const conduitGroup = new THREE.Group();
scene.add(conduitGroup);
function addPowerConduit(x: number, y: number, z: number): void {
  const pts: THREE.Vector3[] = [];
  const segs = 10;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const px = x * t;
    const pz = z * t;
    pts.push(new THREE.Vector3(px, terrainHeight(px, pz) + 0.18, pz));
  }
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicNodeMaterial({ color: '#42e8ff', transparent: true, opacity: 0.42 }),
  );
  conduitGroup.add(line);
}

const assets = new AssetLibrary();
const input = new InputManager();
input.attach(renderer.domElement);

// ---------- Alloy Resource Seams ----------
const SEAMS = [
  new THREE.Vector2(22, -16),
  new THREE.Vector2(-24, -18),
  new THREE.Vector2(18, 24),
];
const seamMats: THREE.MeshStandardNodeMaterial[] = [];
for (const s of SEAMS) {
  const y = terrainHeight(s.x, s.y);
  const seamGroup = new THREE.Group();
  seamGroup.position.set(s.x, y + 0.05, s.y);
  const mat = new THREE.MeshStandardNodeMaterial({
    color: '#2dd4bf',
    emissive: '#14b8a6',
    emissiveIntensity: 0.9,
    roughness: 0.35,
    metalness: 0.65,
  });
  seamMats.push(mat);
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * Math.PI * 2 + 0.4;
    const rad = 1.2 + (k % 2) * 0.9;
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.55 + (k % 3) * 0.22, 0), mat);
    crystal.position.set(Math.cos(ang) * rad, 0.35, Math.sin(ang) * rad);
    crystal.scale.set(0.8, 1.8, 0.8);
    crystal.rotation.set(0.2 * Math.cos(ang), ang, 0.25 * Math.sin(ang));
    seamGroup.add(crystal);
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.2, 28),
    new THREE.MeshBasicNodeMaterial({ color: '#5ef2e6', transparent: true, opacity: 0.32, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  seamGroup.add(ring);
  scene.add(seamGroup);
}

// ---------- Entities ----------
interface Building {
  id: string;
  kind: BuildingKind;
  x: number;
  z: number;
  y: number;
  hp: number;
  maxHp: number;
  progress: number; // 0..1
  built: boolean;
  root: THREE.Object3D;
  printed: PrintedConstruction | null;
  head: THREE.Object3D | null;
  ring: THREE.Object3D | null;
  cooldown: number;
  shieldCharge: number;
  shieldUp: boolean;
  spawnTimer: number;
}

interface Drone {
  mesh: THREE.Object3D;
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetId: string | null;
  beam: THREE.Line;
}

interface Defender {
  kind: 'rover' | 'tank';
  mesh: THREE.Object3D;
  turret: THREE.Object3D | null;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  patrolAngle: number;
  patrolRadius: number;
  cooldown: number;
}

interface Enemy {
  kind: 'swarmer' | 'spitter' | 'brute';
  mesh: THREE.Object3D;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  range: number;
  dmg: number;
  cooldown: number;
  bobPhase: number;
}

interface Projectile {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  friendly: boolean;
  dmg: number;
  life: number;
  color: number;
}

interface Wildlife {
  mesh: THREE.Object3D;
  x: number;
  z: number;
  yaw: number;
  homeX: number;
  homeZ: number;
  tx: number;
  tz: number;
  speed: number;
  phase: number;
}

const buildings: Building[] = [];
const drones: Drone[] = [];
const defenders: Defender[] = [];
const enemies: Enemy[] = [];
const projectiles: Projectile[] = [];
const wildlife: Wildlife[] = [];
/** Flora materials whose emissive ramps up at dusk (shared node twins: one per GLB part). */
const bioMaterials = new Set<THREE.MeshStandardMaterial>();
const nests: THREE.Vector2[] = [
  new THREE.Vector2(62, -46),
  new THREE.Vector2(-60, -48),
  new THREE.Vector2(56, 54),
];

// ---------- Game State ----------
let alloy = 220;
let storedEnergy = 120;
let waveNum = 0;
let kills = 0;
let nextWaveTimer = params.get('wave') ? 0.8 : 18.0;
let simTime = 0;
let solHour = params.get('hour') ? Number(params.get('hour')) : 10.6;
let solDay = 1;
let autoSolFlow = params.get('hour') ? false : true;
let autoColony = params.get('auto') === '1';
let roverFpMode = false;
let selectedBuild: BuildingKind | null = null;
let bSeq = 1;
let autoBuildCooldown = 2.0;

// Camera RTS state
const camTarget = new THREE.Vector3(0, 1.5, 0);
let camYaw = 0.62;
let camPitch = 0.64;
let camDist = 48;
let dragging = false;
let dragButton = 0;
let lastPointerX = 0;
let lastPointerY = 0;
let downPointerX = 0;
let downPointerY = 0;

// Placement ghost ring
const ghostRing = new THREE.Mesh(
  new THREE.RingGeometry(2.8, 3.5, 32),
  new THREE.MeshBasicNodeMaterial({ color: '#64f4ff', transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
);
ghostRing.rotation.x = -Math.PI / 2;
ghostRing.visible = false;
scene.add(ghostRing);

const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();

// ---------- Music Director ----------
const music = new MusicDirector(EXO_MUSIC_PRESETS);
let manualMusicLock = false;

// ---------- Helpers ----------
/**
 * GLB (classic) material → shared node twin with the 4-slot flash lights. Clones share their source's twin (one
 * material per GLB part, not per instance): the demo never mutates materials per instance (flora tint/glow is per
 * GLB), and `PrintedConstruction` makes its own copies.
 */
const nodeTwins = new Map<THREE.Material, THREE.Material>();
function nodeTwinOf(src: THREE.Material): THREE.Material {
  let m = nodeTwins.get(src);
  if (!m) {
    m = toNodeMaterial(src);
    if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) flashes.injectMaterial(m);
    nodeTwins.set(src, m);
  }
  return m;
}

function injectFlashesRecursive(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    m.material = Array.isArray(m.material) ? m.material.map(nodeTwinOf) : nodeTwinOf(m.material);
  });
}

function showBanner(text: string, durationMs = 2600): void {
  const el = document.getElementById('banner');
  if (!el) return;
  el.textContent = text;
  el.classList.add('show');
  window.clearTimeout((el as unknown as { _t?: number })._t);
  (el as unknown as { _t?: number })._t = window.setTimeout(() => el.classList.remove('show'), durationMs);
}

function findChildByHint(root: THREE.Object3D, hints: string[]): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (found) return;
    const n = o.name.toLowerCase();
    for (const h of hints) {
      if (n.includes(h)) {
        found = o;
        break;
      }
    }
  });
  return found;
}

function cloneModel(glb: string, scale = 1): THREE.Object3D {
  const key = glb.endsWith('.glb') ? glb.slice(0, -4) : glb;
  const obj = assets.clone(key, { cloneMaterials: false, castShadow: true, receiveShadow: true }) ?? new THREE.Group();
  if (scale !== 1) obj.scale.setScalar(scale);
  injectFlashesRecursive(obj);
  return obj;
}

function placeBuilding(kind: BuildingKind, x: number, z: number, instant = false): Building | null {
  const spec = SPECS[kind];
  if (!instant) {
    if (alloy < spec.cost) {
      showBanner(`Need ${spec.cost} Alloy for ${spec.label}`);
      return null;
    }
    alloy -= spec.cost;
  }

  const y = terrainHeight(x, z) - 0.22;
  const finished = cloneModel(spec.glb, spec.scale);
  finished.position.set(x, y, z);

  const b: Building = {
    id: `b-${bSeq++}`,
    kind,
    x,
    z,
    y,
    hp: instant ? spec.maxHp : spec.maxHp * 0.25,
    maxHp: spec.maxHp,
    progress: instant ? 1 : 0.08,
    built: instant,
    root: finished,
    printed: null,
    head: findChildByHint(finished, ['head', 'turret']),
    ring: findChildByHint(finished, ['ring']),
    cooldown: 0,
    shieldCharge: kind === 'shield' ? 1 : 0,
    shieldUp: kind === 'shield' && instant,
    spawnTimer: 6,
  };

  if (instant) {
    scene.add(finished);
    if (kind !== 'civic') addPowerConduit(x, y, z);
  } else {
    const printCopy = cloneModel(spec.glb, spec.scale);
    const printed = new PrintedConstruction(printCopy, '#5ff4ff', { glow: PRINT_GLOW });
    printed.root.position.set(x, y, z);
    printed.setProgress(b.progress, simTime);
    scene.add(printed.root);
    b.printed = printed;
    flashes.flash(x, y + 1.8, z, '#5ff4ff', 1.4, 9, 0.35);
  }

  buildings.push(b);
  return b;
}

function finishBuilding(b: Building): void {
  if (b.built) return;
  b.built = true;
  b.progress = 1;
  b.hp = b.maxHp;
  if (b.printed) {
    scene.remove(b.printed.root);
    b.printed.dispose();
    b.printed = null;
  }
  scene.add(b.root);
  if (b.kind !== 'civic') addPowerConduit(b.x, b.y, b.z);
  if (b.kind === 'shield') {
    b.shieldCharge = 1;
    b.shieldUp = true;
  }
  flashes.flash(b.x, b.y + 2.5, b.z, '#72f4ff', 2.2, 12, 0.4);
  particles.burst({ x: b.x, y: b.y + 1.6, z: b.z, count: 18, speedMin: 1.5, speedMax: 5.5, colorStart: 0x7af5ff, colorEnd: 0x2288ff, additive: true });
}

function spawnDrone(x: number, z: number): void {
  const mesh = cloneModel('exo-drone.glb', 0.9);
  const y = terrainHeight(x, z) + 5.2;
  mesh.position.set(x, y, z);
  scene.add(mesh);

  const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const beamMat = new THREE.LineBasicNodeMaterial({ color: new THREE.Color('#68f4ff').multiplyScalar(1.8), transparent: true, opacity: 0.78 });
  const beam = new THREE.Line(beamGeo, beamMat);
  beam.visible = false;
  scene.add(beam);

  drones.push({ mesh, x, y, z, yaw: 0, targetId: null, beam });
}

function spawnDefender(kind: 'rover' | 'tank', x: number, z: number): void {
  const glb = kind === 'tank' ? 'exo-tank.glb' : 'exo-rover.glb';
  const mesh = cloneModel(glb, kind === 'tank' ? 1.1 : 1.05);
  mesh.position.set(x, terrainHeight(x, z), z);
  scene.add(mesh);
  defenders.push({
    kind,
    mesh,
    turret: findChildByHint(mesh, ['turret']),
    x,
    z,
    yaw: 0,
    hp: kind === 'tank' ? 280 : 140,
    maxHp: kind === 'tank' ? 280 : 140,
    patrolAngle: Math.random() * Math.PI * 2,
    patrolRadius: kind === 'tank' ? 21 : 28,
    cooldown: 0,
  });
}

const PROJ_GEO = new THREE.SphereGeometry(0.28, 8, 6);
/** One unlit HDR material per projectile colour (×2.2 so plasma bolts bloom). */
const projMats = new Map<number, THREE.MeshBasicNodeMaterial>();
function projectileMaterial(colorHex: number): THREE.MeshBasicNodeMaterial {
  let m = projMats.get(colorHex);
  if (!m) {
    m = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(colorHex).multiplyScalar(2.2) });
    m.name = 'plasma bolt';
    projMats.set(colorHex, m);
  }
  return m;
}
function fireProjectile(
  x: number,
  y: number,
  z: number,
  tx: number,
  ty: number,
  tz: number,
  speed: number,
  friendly: boolean,
  dmg: number,
  colorHex: number,
): void {
  const dx = tx - x;
  const dy = ty - y;
  const dz = tz - z;
  const d = Math.max(0.01, Math.hypot(dx, dy, dz));
  const mesh = new THREE.Mesh(PROJ_GEO, projectileMaterial(colorHex));
  mesh.position.set(x, y, z);
  mesh.scale.setScalar(friendly ? 1.0 : 1.25);
  scene.add(mesh);
  projectiles.push({
    mesh,
    x,
    y,
    z,
    vx: (dx / d) * speed,
    vy: (dy / d) * speed,
    vz: (dz / d) * speed,
    friendly,
    dmg,
    life: 2.2,
    color: colorHex,
  });
}

function spawnWave(): void {
  waveNum++;
  const nest = nests[(waveNum - 1) % nests.length];
  const swarmCount = 3 + Math.min(7, waveNum * 2);
  const spitterCount = Math.min(4, Math.floor((waveNum + 1) / 2));
  const bruteCount = waveNum >= 2 ? Math.min(3, Math.floor(waveNum / 2)) : 0;

  const spawnOne = (kind: Enemy['kind'], idx: number) => {
    const ang = idx * 0.9 + Math.random() * 0.4;
    const rad = 4 + Math.random() * 6;
    const x = nest.x + Math.cos(ang) * rad;
    const z = nest.y + Math.sin(ang) * rad;
    const glb = kind === 'brute' ? 'exo-brute.glb' : kind === 'spitter' ? 'exo-spitter.glb' : 'exo-swarmer.glb';
    const mesh = cloneModel(glb, kind === 'brute' ? 1.2 : 1.0);
    mesh.position.set(x, terrainHeight(x, z), z);
    scene.add(mesh);
    enemies.push({
      kind,
      mesh,
      x,
      z,
      yaw: 0,
      hp: kind === 'brute' ? 240 + waveNum * 25 : kind === 'spitter' ? 95 + waveNum * 10 : 58 + waveNum * 6,
      maxHp: kind === 'brute' ? 240 + waveNum * 25 : kind === 'spitter' ? 95 + waveNum * 10 : 58 + waveNum * 6,
      speed: kind === 'swarmer' ? 7.4 : kind === 'spitter' ? 4.8 : 3.6,
      range: kind === 'spitter' ? 17 : 3.4,
      dmg: kind === 'brute' ? 26 : kind === 'spitter' ? 14 : 9,
      cooldown: 0.4,
      bobPhase: Math.random() * Math.PI * 2,
    });
  };

  for (let i = 0; i < swarmCount; i++) spawnOne('swarmer', i);
  for (let i = 0; i < spitterCount; i++) spawnOne('spitter', i + 10);
  for (let i = 0; i < bruteCount; i++) spawnOne('brute', i + 20);

  music.reportCombat(simTime);
  music.reportCombat(simTime);
  music.reportCombat(simTime);
  showBanner(`⚠ Wave ${waveNum} inbound from Sector ${['NE', 'NW', 'SE'][(waveNum - 1) % 3]}!`);
}

// ---------- Asset Preload & World Population ----------
async function initWorld(): Promise<void> {
  const manifest = [
    'exo-civic', 'exo-solar', 'exo-battery', 'exo-depot',
    'exo-turret', 'exo-bay', 'exo-shield', 'exo-relay', 'exo-habitat',
    'exo-drone', 'exo-rover', 'exo-tank',
    'exo-swarmer', 'exo-spitter', 'exo-brute', 'exo-nest',
    'exo-flora-canopy', 'exo-flora-cap', 'exo-flora-tendril', 'exo-flora-barrel',
    'exo-wild-stilt', 'exo-wild-hopper',
  ];

  await assets.loadManifest(ASSET_BASE, manifest);

  // Outer Alien Nests
  for (const n of nests) {
    const nest = cloneModel('exo-nest.glb', 1.35);
    nest.position.set(n.x, terrainHeight(n.x, n.y) - 0.2, n.y);
    scene.add(nest);
  }

  // Bioluminescent Alien Flora across basin & ridges
  const floraGlbs = ['exo-flora-canopy.glb', 'exo-flora-cap.glb', 'exo-flora-tendril.glb', 'exo-flora-barrel.glb'];
  const bioTint = [0x3ef5d8, 0x70c8ff, 0x9c7cff, 0x4dff9b];
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 86; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = 24 + rand() * 72;
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    const y = terrainHeight(x, z);
    if (y < WATER_Y + 0.5) continue;
    const fi = i % floraGlbs.length;
    const f = cloneModel(floraGlbs[fi], 0.72 + rand() * 0.65);
    f.position.set(x, y - 0.12, z);
    f.rotation.y = rand() * Math.PI * 2;
    f.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const sm = mat as THREE.MeshStandardMaterial;
        if (sm.isMeshStandardMaterial) {
          if (sm.emissive && sm.emissive.getHex() > 0x050505) {
            bioMaterials.add(sm);
          } else if (fi === 1 || fi === 2) {
            sm.emissive.setHex(bioTint[fi]);
            sm.emissiveIntensity = 0.22;
            bioMaterials.add(sm);
          }
        }
      }
    });
    scene.add(f);
  }

  // Peaceful grazing alien wildlife herds
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2 + 0.5;
    const rad = 32 + (i % 3) * 14;
    const hx = Math.cos(ang) * rad;
    const hz = Math.sin(ang) * rad;
    if (terrainHeight(hx, hz) < WATER_Y + 0.8) continue;
    const glb = i % 2 === 0 ? 'exo-wild-stilt.glb' : 'exo-wild-hopper.glb';
    const mesh = cloneModel(glb, 0.9 + (i % 3) * 0.12);
    mesh.position.set(hx, terrainHeight(hx, hz), hz);
    scene.add(mesh);
    wildlife.push({
      mesh,
      x: hx,
      z: hz,
      yaw: ang,
      homeX: hx,
      homeZ: hz,
      tx: hx + 6,
      tz: hz - 4,
      speed: i % 2 === 0 ? 1.8 : 2.6,
      phase: i * 1.1,
    });
  }

  // Initial Colony Touchdown Layout
  placeBuilding('civic', 0, 0, true);
  placeBuilding('solar', -13, -7, true);
  placeBuilding('depot', SEAMS[0].x, SEAMS[0].y, true);
  placeBuilding('turret', 12, -11, true);
  placeBuilding('turret', -12, 11, true);
  placeBuilding('shield', -4, 13, true);
  // Start a Vehicle Bay actively 3D-printing right at launch so the cyan print shader is visible immediately!
  const bayPrinting = placeBuilding('bay', 14, 10, false);
  if (bayPrinting) {
    bayPrinting.progress = 0.42;
    bayPrinting.printed?.setProgress(0.42, 0.1);
  }

  // Initial Drones & Patrol Rover
  spawnDrone(6, 5);
  spawnDrone(-8, -4);
  spawnDefender('rover', 16, 4);
  spawnDefender('tank', -15, -12);

  if (params.get('wave') === '1') {
    spawnWave();
  }
}

// ---------- UI Wiring ----------
const btnMenu = document.getElementById('btn-menu')!;
const drawer = document.getElementById('drawer')!;
const btnMusic = document.getElementById('btn-music')!;
const btnAuto = document.getElementById('btn-auto')!;
const btnWave = document.getElementById('btn-wave')!;
const btnCam = document.getElementById('btn-cam')!;
const btnPad = document.getElementById('btn-pad')!;
const btnSolFlow = document.getElementById('btn-solflow')!;
const musicNowEl = document.getElementById('music-now')!;
const moodBtnsEl = document.getElementById('mood-btns')!;
const layerBtnsEl = document.getElementById('layer-btns')!;

btnMenu.addEventListener('click', () => {
  drawer.classList.toggle('collapsed');
  btnMenu.classList.toggle('active', !drawer.classList.contains('collapsed'));
});

function refreshMusicUi(): void {
  const active = music.activeMood;
  btnMusic.classList.toggle('active', music.enabled);
  btnMusic.textContent = music.enabled ? `♫ ${active?.name ?? 'On'}` : '♫ Music: Off';
  musicNowEl.textContent = music.enabled
    ? `${active?.name ?? 'Playing'} (${manualMusicLock ? 'Locked' : music.activeUse})`
    : 'Muted';
  for (const b of moodBtnsEl.querySelectorAll<HTMLButtonElement>('button')) {
    const id = b.dataset.mood!;
    b.classList.toggle('on', id === 'auto' ? !manualMusicLock : manualMusicLock && music.activeMoodId === id);
  }
}

btnMusic.addEventListener('click', () => {
  music.toggle();
  refreshMusicUi();
});

// Build Mood & Stem buttons in Music Studio
{
  const autoBtn = document.createElement('button');
  autoBtn.className = 'btn on';
  autoBtn.dataset.mood = 'auto';
  autoBtn.textContent = 'Adaptive';
  autoBtn.addEventListener('click', () => {
    manualMusicLock = false;
    music.releaseHold();
    if (!music.enabled) music.enable();
    refreshMusicUi();
  });
  moodBtnsEl.appendChild(autoBtn);

  for (const [id, def] of Object.entries(EXO_MUSIC_PRESETS)) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.dataset.mood = id;
    b.textContent = def.name;
    b.addEventListener('click', () => {
      manualMusicLock = true;
      music.holdMood(id, 1.5);
      if (!music.enabled) music.enable(id);
      refreshMusicUi();
    });
    moodBtnsEl.appendChild(b);
  }

  for (const layer of MUSIC_LAYERS) {
    if (layer === 'calls' || layer === 'crash') continue;
    const b = document.createElement('button');
    b.className = 'btn on';
    b.textContent = layer;
    b.addEventListener('click', () => {
      const on = music.toggleLayer(layer);
      b.classList.toggle('on', on);
      b.classList.toggle('muted', !on);
    });
    layerBtnsEl.appendChild(b);
  }
}

btnAuto.classList.toggle('active', autoColony);
btnAuto.textContent = autoColony ? '■ Stop Auto' : '▶ Auto Colony';
btnAuto.addEventListener('click', () => {
  autoColony = !autoColony;
  btnAuto.classList.toggle('active', autoColony);
  btnAuto.textContent = autoColony ? '■ Stop Auto' : '▶ Auto Colony';
  if (autoColony) showBanner('Auto Colony AI Commander engaged');
});

btnWave.addEventListener('click', () => {
  spawnWave();
  nextWaveTimer = 28;
});

function toggleCamMode(): void {
  roverFpMode = !roverFpMode;
  btnCam.classList.toggle('active', roverFpMode);
  btnCam.textContent = roverFpMode ? '👁 Rover 1P' : '🎥 RTS Cam';
}
btnCam.addEventListener('click', toggleCamMode);

document.querySelectorAll<HTMLButtonElement>('[data-sol]').forEach((b) => {
  b.addEventListener('click', () => {
    solHour = Number(b.dataset.sol);
    autoSolFlow = false;
    btnSolFlow.classList.remove('on');
  });
});
btnSolFlow.classList.toggle('on', autoSolFlow);
btnSolFlow.addEventListener('click', () => {
  autoSolFlow = !autoSolFlow;
  btnSolFlow.classList.toggle('on', autoSolFlow);
});

document.querySelectorAll<HTMLButtonElement>('[data-w]').forEach((b) => {
  b.addEventListener('click', () => {
    weather.setMode(b.dataset.w as WeatherMode);
    document.querySelectorAll('[data-w]').forEach((x) => x.classList.toggle('on', x === b));
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => {
  b.classList.toggle('on', b.dataset.q === initialTier);
  b.addEventListener('click', () => {
    pipeline.setQuality(b.dataset.q as QualityTier);
    document.querySelectorAll('[data-q]').forEach((x) => x.classList.toggle('on', x === b));
  });
});

// Build bar selection
function selectBuild(kind: BuildingKind | null): void {
  selectedBuild = selectedBuild === kind ? null : kind;
  document.querySelectorAll<HTMLButtonElement>('.bcard').forEach((c) => {
    c.classList.toggle('sel', c.dataset.b === selectedBuild);
  });
  ghostRing.visible = selectedBuild !== null;
  if (selectedBuild) showBanner(`Click terrain to 3D-print ${SPECS[selectedBuild].label}`);
}

document.querySelectorAll<HTMLButtonElement>('.bcard').forEach((c) => {
  c.addEventListener('click', () => selectBuild(c.dataset.b as BuildingKind));
});

// Touch Controls (virtual pan stick + quick buttons on mobile)
const touch = new TouchControls(
  [
    { id: 'wave', label: '⚡', accent: true, onPress: () => spawnWave() },
    { id: 'cam', label: '👁', onPress: () => toggleCamMode() },
    { id: 'music', label: '♫', onPress: () => { music.toggle(); refreshMusicUi(); } },
  ],
  { autoShowOnTouch: true, bottomOffsetPx: 88 },
);
btnPad.classList.toggle('active', touch.visible);
btnPad.addEventListener('click', () => {
  touch.setVisible(!touch.visible);
  btnPad.classList.toggle('active', touch.visible);
});

// Pointer & Wheel RTS navigation + click-to-print
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('pointerdown', (e) => {
  dragging = true;
  dragButton = e.button;
  lastPointerX = downPointerX = e.clientX;
  lastPointerY = downPointerY = e.clientY;
});
window.addEventListener('pointermove', (e) => {
  const rect = renderer.domElement.getBoundingClientRect();
  ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
  if (selectedBuild) {
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(terrainMesh);
    if (hits.length > 0) {
      ghostRing.position.set(hits[0].point.x, hits[0].point.y + 0.15, hits[0].point.z);
    }
  }
  if (!dragging) return;
  const dx = e.clientX - lastPointerX;
  const dy = e.clientY - lastPointerY;
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
  if (dragButton === 2 || !selectedBuild) {
    camYaw -= dx * 0.0055;
    camPitch = THREE.MathUtils.clamp(camPitch + dy * 0.0045, 0.25, 1.28);
  }
});
window.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  const moved = Math.hypot(e.clientX - downPointerX, e.clientY - downPointerY);
  if (moved < 6 && e.button === 0 && selectedBuild) {
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(terrainMesh);
    if (hits.length > 0) {
      const p = hits[0].point;
      if (p.y > WATER_Y + 0.4) {
        const placed = placeBuilding(selectedBuild, p.x, p.z, false);
        if (placed) showBanner(`Printing ${SPECS[selectedBuild].label}…`);
      } else {
        showBanner('Cannot print underwater!');
      }
    }
  }
});
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.04, 16, 105);
  },
  { passive: false },
);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Digit1') selectBuild('solar');
  else if (e.code === 'Digit2') selectBuild('battery');
  else if (e.code === 'Digit3') selectBuild('depot');
  else if (e.code === 'Digit4') selectBuild('turret');
  else if (e.code === 'Digit5') selectBuild('bay');
  else if (e.code === 'Digit6') selectBuild('shield');
  else if (e.code === 'Escape') selectBuild(null);
  else if (e.code === 'KeyV') toggleCamMode();
  else if (e.code === 'KeyM') {
    music.toggle();
    refreshMusicUi();
  }
});

// ---------- Auto Colony AI Commander ----------
const AUTO_PLAN: { kind: BuildingKind; x: number; z: number }[] = [
  { kind: 'solar', x: -16, z: 2 },
  { kind: 'battery', x: -9, z: -13 },
  { kind: 'depot', x: SEAMS[1].x, z: SEAMS[1].y },
  { kind: 'turret', x: 18, z: -2 },
  { kind: 'turret', x: 4, z: 19 },
  { kind: 'solar', x: -20, z: -8 },
  { kind: 'depot', x: SEAMS[2].x, z: SEAMS[2].y },
  { kind: 'shield', x: 12, z: -4 },
  { kind: 'turret', x: -18, z: 16 },
];
let autoPlanIdx = 0;

// ---------- Simulation Step ----------
const vAlloyEl = document.getElementById('v-alloy')!;
const vPowerEl = document.getElementById('v-power')!;
const vWaveEl = document.getElementById('v-wave')!;
const vSolEl = document.getElementById('v-sol')!;
const statPerfEl = document.getElementById('stat-perf')!;
let hudTick = 0;

function updateSimulation(dt: number): void {
  simTime += dt;
  const snap = input.poll();

  // Sol day/night cycle (1 full Sol ≈ 120 s when Auto Sol on)
  if (autoSolFlow) {
    solHour += dt * 0.22;
    if (solHour >= 24) {
      solHour -= 24;
      solDay++;
    }
  }
  const daylight = THREE.MathUtils.clamp(Math.sin(((solHour - 5.5) / 13.5) * Math.PI), 0, 1);
  sky.hour = solHour;
  sky.rain = weather.rainIntensity;
  // Exo night is a bright moonlit blue (as the WebGL original), not a physical near-black: lift moon key + fill.
  sky.sunIntensity = 1 + NIGHT_MOON_LIFT * sky.night;
  sky.hemiIntensity = 1 + NIGHT_FILL_LIFT * sky.night;
  sky.envIntensity = 1 + NIGHT_FILL_LIFT * 0.6 * sky.night;
  sky.update(camera.position, dt);
  water.update(simTime, 1.0, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog);

  // Ramp alien flora bioluminescence at dusk/night!
  const bioGlow = 0.22 + (1 - daylight) * 1.45;
  for (const m of bioMaterials) m.emissiveIntensity = bioGlow * BIO_EMISSIVE_GAIN;
  for (const m of seamMats) m.emissiveIntensity = 0.75 + 0.35 * Math.sin(simTime * 2.4) + (1 - daylight) * 0.5;
  // Bloom follows the night so the flora, seams, shields and plasma glow (energy-conserving: no threshold).
  const bloom = THREE.MathUtils.lerp(BLOOM_DAY, BLOOM_NIGHT, 1 - daylight);
  if (pipeline.settings.bloom === 'energy-conserving' && Math.abs(bloom - appliedBloom) > 0.01) {
    pipeline.setBloom(bloom);
    appliedBloom = bloom;
  }

  // Adaptive Exo Genesis procedural music
  music.updateAdaptive(simTime, daylight, false);

  // Camera Pan / Orbit / Rover 1P
  const fwd = snap.moveY + touch.state.moveY;
  const str = snap.moveX + touch.state.moveX;
  if (input.isDown('KeyQ')) camYaw += dt * 1.3;
  if (input.isDown('KeyE')) camYaw -= dt * 1.3;

  if (roverFpMode && defenders.length > 0) {
    const r = defenders[0];
    const ry = terrainHeight(r.x, r.z);
    camera.position.set(r.x + Math.sin(r.yaw) * 0.4, ry + 1.85, r.z + Math.cos(r.yaw) * 0.4);
    camera.lookAt(r.x + Math.sin(r.yaw) * 18, ry + 1.45, r.z + Math.cos(r.yaw) * 18);
  } else {
    const panSpeed = camDist * 0.68 * dt;
    const fx = -Math.sin(camYaw);
    const fz = -Math.cos(camYaw);
    const rx = Math.cos(camYaw);
    const rz = -Math.sin(camYaw);
    camTarget.x = THREE.MathUtils.clamp(camTarget.x + (fx * fwd + rx * str) * panSpeed, -80, 80);
    camTarget.z = THREE.MathUtils.clamp(camTarget.z + (fz * fwd + rz * str) * panSpeed, -80, 80);
    camTarget.y = terrainHeight(camTarget.x, camTarget.z) + 1.2;

    const horiz = camDist * Math.cos(camPitch);
    camera.position.set(
      camTarget.x + Math.sin(camYaw) * horiz,
      camTarget.y + Math.sin(camPitch) * camDist,
      camTarget.z + Math.cos(camYaw) * horiz,
    );
    camera.lookAt(camTarget);
  }

  // Auto Colony AI Commander
  if (autoColony) {
    autoBuildCooldown -= dt;
    if (autoBuildCooldown <= 0 && autoPlanIdx < AUTO_PLAN.length) {
      const next = AUTO_PLAN[autoPlanIdx];
      if (alloy >= SPECS[next.kind].cost) {
        placeBuilding(next.kind, next.x, next.z, false);
        autoPlanIdx++;
        autoBuildCooldown = 4.0;
      }
    }
  }

  // Economy & Power balance
  let netPower = 0;
  let maxStorage = 80;
  for (const b of buildings) {
    if (!b.built) continue;
    const spec = SPECS[b.kind];
    if (b.kind === 'solar') netPower += spec.power * (0.15 + 0.85 * daylight);
    else netPower += spec.power;
    if (spec.storage) maxStorage += spec.storage;
    if (b.kind === 'depot') {
      const onSeam = SEAMS.some((s) => Math.hypot(s.x - b.x, s.y - b.z) < 6.5);
      alloy += dt * (onSeam ? 9.5 : 4.5);
    } else if (b.kind === 'civic') {
      alloy += dt * 3.5;
    }
  }
  storedEnergy = THREE.MathUtils.clamp(storedEnergy + netPower * dt * 0.5, 0, maxStorage);
  const powered = netPower >= 0 || storedEnergy > 1;

  // 3D-Printing progress & Worker Drones
  const unbuilt = buildings.filter((b) => !b.built);
  for (const b of unbuilt) {
    const rate = 1 / SPECS[b.kind].buildTime;
    b.progress = Math.min(1, b.progress + dt * rate);
    b.hp = Math.min(b.maxHp, b.hp + b.maxHp * dt * rate * 0.75);
    b.printed?.setProgress(b.progress, simTime);
    if (b.progress >= 1) finishBuilding(b);
  }

  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    const job = unbuilt[i % Math.max(1, unbuilt.length)] ?? null;
    const tx = job ? job.x + Math.cos(simTime * 1.4 + i * 3) * 4.5 : Math.cos(simTime * 0.45 + i * 3.1) * 14;
    const tz = job ? job.z + Math.sin(simTime * 1.4 + i * 3) * 4.5 : Math.sin(simTime * 0.45 + i * 3.1) * 14;
    const ty = terrainHeight(tx, tz) + (job ? 4.2 : 5.4) + Math.sin(simTime * 3 + i) * 0.35;
    d.x += (tx - d.x) * Math.min(1, dt * 2.6);
    d.y += (ty - d.y) * Math.min(1, dt * 2.6);
    d.z += (tz - d.z) * Math.min(1, dt * 2.6);
    d.yaw = Math.atan2(tx - d.x, tz - d.z);
    d.mesh.position.set(d.x, d.y, d.z);
    d.mesh.rotation.y = d.yaw;

    if (job && Math.hypot(job.x - d.x, job.z - d.z) < 7.5 && job.printed) {
      d.beam.visible = true;
      const cutY = job.y + job.printed.cutHeight;
      const posAttr = d.beam.geometry.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, d.x, d.y - 0.3, d.z);
      posAttr.setXYZ(1, job.x, cutY, job.z);
      posAttr.needsUpdate = true;
    } else {
      d.beam.visible = false;
    }
  }

  // Buildings: Turret tracking, Vehicle Bay fabrication, Shield Domes
  const shieldLooks: ShieldLook[] = [];
  for (const b of buildings) {
    if (!b.built) continue;
    if (b.kind === 'shield') {
      if (b.ring) b.ring.rotation.y += dt * 1.4;
      b.shieldCharge = Math.min(1, b.shieldCharge + dt * (powered ? 0.08 : -0.05));
      b.shieldUp = b.shieldCharge > 0.12 && powered;
      shieldLooks.push({ id: b.id, x: b.x, z: b.z, radius: 14.5, charge: b.shieldCharge, up: b.shieldUp });
    } else if (b.kind === 'bay' && defenders.length < 6) {
      b.spawnTimer -= dt;
      if (b.spawnTimer <= 0) {
        b.spawnTimer = 14;
        spawnDefender(defenders.length % 2 === 0 ? 'tank' : 'rover', b.x + 5.5, b.z + 4.5);
        showBanner('Vehicle Bay fabricated new patrol unit');
      }
    } else if (b.kind === 'turret' && powered) {
      b.cooldown -= dt;
      let nearest: Enemy | null = null;
      let bestD = 32;
      for (const e of enemies) {
        const dist = Math.hypot(e.x - b.x, e.z - b.z);
        if (dist < bestD) {
          bestD = dist;
          nearest = e;
        }
      }
      if (nearest) {
        const ang = Math.atan2(nearest.x - b.x, nearest.z - b.z);
        if (b.head) b.head.rotation.y = ang;
        if (b.cooldown <= 0) {
          b.cooldown = 0.52;
          fireProjectile(b.x, b.y + 2.3, b.z, nearest.x, terrainHeight(nearest.x, nearest.z) + 0.9, nearest.z, 46, true, 24, 0x62f4ff);
          flashes.flash(b.x, b.y + 2.5, b.z, '#62f4ff', 1.2, 8, 0.12);
          music.reportCombat(simTime);
        }
      }
    }
  }
  shields.sync(shieldLooks, simTime, dt);

  // Defenders (Rovers & Tanks patrolling & engaging waves)
  for (const def of defenders) {
    def.cooldown -= dt;
    let target: Enemy | null = null;
    let bestD = 34;
    for (const e of enemies) {
      const dist = Math.hypot(e.x - def.x, e.z - def.z);
      if (dist < bestD) {
        bestD = dist;
        target = e;
      }
    }
    let tx: number;
    let tz: number;
    if (target && bestD > 13) {
      tx = target.x;
      tz = target.z;
    } else {
      def.patrolAngle += dt * (def.kind === 'rover' ? 0.24 : 0.14);
      tx = Math.cos(def.patrolAngle) * def.patrolRadius;
      tz = Math.sin(def.patrolAngle) * def.patrolRadius;
    }
    const dx = tx - def.x;
    const dz = tz - def.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.2) {
      const spd = def.kind === 'rover' ? 6.8 : 4.2;
      def.x += (dx / d) * spd * dt;
      def.z += (dz / d) * spd * dt;
      const desiredYaw = Math.atan2(dx, dz);
      let diff = desiredYaw - def.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      def.yaw += diff * Math.min(1, dt * 4.5);
    }
    const y = terrainHeight(def.x, def.z);
    def.mesh.position.set(def.x, y, def.z);
    def.mesh.rotation.y = def.yaw;
    if (target) {
      const tAng = Math.atan2(target.x - def.x, target.z - def.z);
      if (def.turret) def.turret.rotation.y = tAng - def.yaw;
      if (def.cooldown <= 0 && bestD < 26) {
        def.cooldown = def.kind === 'tank' ? 0.95 : 0.45;
        fireProjectile(
          def.x,
          y + 1.5,
          def.z,
          target.x,
          terrainHeight(target.x, target.z) + 0.9,
          target.z,
          44,
          true,
          def.kind === 'tank' ? 42 : 16,
          def.kind === 'tank' ? 0xffb84d : 0x72f4ff,
        );
        flashes.flash(def.x, y + 1.8, def.z, def.kind === 'tank' ? '#ffb84d' : '#72f4ff', 1.4, 9, 0.14);
        music.reportCombat(simTime);
      }
    }
  }

  // Wave timer & Alien enemies
  nextWaveTimer -= dt;
  if (nextWaveTimer <= 0 && enemies.length < 18) {
    spawnWave();
    nextWaveTimer = 26;
  }

  for (let i = enemies.length - 1; i >= 0; i--) {
    const e = enemies[i];
    if (e.hp <= 0) {
      const ey = terrainHeight(e.x, e.z);
      particles.burst({ x: e.x, y: ey + 0.8, z: e.z, count: 16, speedMin: 1.5, speedMax: 6.0, colorStart: 0xaaff44, colorEnd: 0x337711, additive: true });
      decals.spawn({ kind: 'plasma', x: e.x, y: ey + 0.04, z: e.z, width: e.kind === 'brute' ? 3.2 : 2.1, life: 26, color: 0x9eff55 });
      debris.spawnExplosion({ x: e.x, y: ey + 0.7, z: e.z, count: e.kind === 'brute' ? 16 : 9, color: 0x6f8f45, speedMax: 9 });
      flashes.flash(e.x, ey + 1.2, e.z, '#aaff44', 1.8, 9, 0.22);
      scene.remove(e.mesh);
      enemies.splice(i, 1);
      alloy += e.kind === 'brute' ? 28 : 11;
      kills++;
      continue;
    }

    // Pick nearest building
    let targetB: Building | null = null;
    let bestD = Infinity;
    for (const b of buildings) {
      const d = Math.hypot(b.x - e.x, b.z - e.z);
      if (d < bestD) {
        bestD = d;
        targetB = b;
      }
    }
    if (targetB) {
      const dx = targetB.x - e.x;
      const dz = targetB.z - e.z;
      const d = Math.max(0.01, Math.hypot(dx, dz));
      e.yaw = Math.atan2(dx, dz);
      if (d > e.range + SPECS[targetB.kind].radius * 0.5) {
        const flow = d > 16 ? waveFlow.sample(e.x, e.z) : null;
        const mx = flow && Math.hypot(flow.x, flow.z) > 0.2 ? flow.x : dx / d;
        const mz = flow && Math.hypot(flow.x, flow.z) > 0.2 ? flow.z : dz / d;
        e.yaw = Math.atan2(mx, mz);
        e.x += mx * e.speed * dt;
        e.z += mz * e.speed * dt;
      } else {
        e.cooldown -= dt;
        if (e.cooldown <= 0) {
          e.cooldown = e.kind === 'spitter' ? 1.35 : 0.9;
          if (e.kind === 'spitter') {
            fireProjectile(e.x, terrainHeight(e.x, e.z) + 1.2, e.z, targetB.x, targetB.y + 1.6, targetB.z, 26, false, e.dmg, 0xc4ff3b);
          } else {
            // Check shield absorption first
            const s = buildings.find((sb) => sb.kind === 'shield' && sb.shieldUp && Math.hypot(sb.x - targetB!.x, sb.z - targetB!.z) < 14.5);
            if (s) {
              s.shieldCharge = Math.max(0, s.shieldCharge - 0.09);
            } else {
              targetB.hp = Math.max(10, targetB.hp - e.dmg);
            }
            particles.burst({ x: targetB.x, y: targetB.y + 1.2, z: targetB.z, count: 6, speedMin: 1, speedMax: 3, colorStart: 0xff8844, colorEnd: 0xaa2211, additive: true });
          }
          music.reportCombat(simTime);
        }
      }
    }
    const ey = terrainHeight(e.x, e.z);
    e.bobPhase += dt * (e.speed * 1.4);
    e.mesh.position.set(e.x, ey + Math.abs(Math.sin(e.bobPhase)) * 0.25, e.z);
    e.mesh.rotation.y = e.yaw;
  }

  // Projectiles
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.mesh.position.set(p.x, p.y, p.z);
    flashes.addFrameLight(p.x, p.y, p.z, p.color, 0.75, 5.5, 'electric', i + 1);

    let hit = p.life <= 0 || p.y < terrainHeight(p.x, p.z);
    if (!hit && p.friendly) {
      for (const e of enemies) {
        if (Math.hypot(e.x - p.x, e.z - p.z) < 2.2) {
          e.hp -= p.dmg;
          hit = true;
          particles.burst({ x: p.x, y: p.y, z: p.z, count: 7, speedMin: 1.5, speedMax: 4.5, colorStart: p.color, colorEnd: 0xffffff, additive: true });
          flashes.flash(p.x, p.y, p.z, p.color, 1.5, 7, 0.16);
          break;
        }
      }
    } else if (!hit && !p.friendly) {
      // Check Shield Dome interception!
      for (const s of buildings) {
        if (s.kind === 'shield' && s.shieldUp && Math.hypot(s.x - p.x, s.z - p.z) < 14.5) {
          s.shieldCharge = Math.max(0, s.shieldCharge - 0.12);
          hit = true;
          particles.burst({ x: p.x, y: p.y, z: p.z, count: 10, speedMin: 1.5, speedMax: 4, colorStart: 0x78f4ff, colorEnd: 0x2266ff, additive: true });
          flashes.flash(p.x, p.y, p.z, '#78f4ff', 1.8, 9, 0.22);
          break;
        }
      }
      if (!hit) {
        for (const b of buildings) {
          if (Math.hypot(b.x - p.x, b.z - p.z) < SPECS[b.kind].radius * 0.75) {
            b.hp = Math.max(10, b.hp - p.dmg);
            hit = true;
            break;
          }
        }
      }
    }

    if (hit) {
      scene.remove(p.mesh);
      projectiles.splice(i, 1);
    }
  }

  // Grazing Wildlife
  for (const w of wildlife) {
    const dx = w.tx - w.x;
    const dz = w.tz - w.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.5) {
      const a = Math.random() * Math.PI * 2;
      const r = 4 + Math.random() * 10;
      w.tx = w.homeX + Math.cos(a) * r;
      w.tz = w.homeZ + Math.sin(a) * r;
    } else {
      w.x += (dx / d) * w.speed * dt;
      w.z += (dz / d) * w.speed * dt;
      w.yaw = Math.atan2(dx, dz);
    }
    w.phase += dt * 4;
    w.mesh.position.set(w.x, terrainHeight(w.x, w.z) + Math.abs(Math.sin(w.phase)) * 0.15, w.z);
    w.mesh.rotation.y = w.yaw;
  }

  weather.update(dt, camera.position, 2.5, 1.0);
  particles.update(dt);
  decals.update(dt);
  debris.update(dt);
  spores.update(dt, 0, 0, 0);
  spores.material.opacity = 0.25 + (1 - daylight) * 0.65;
  flashes.update(camera, dt, simTime);

  // HUD refresh (~6 Hz)
  hudTick += dt;
  if (hudTick > 0.16) {
    hudTick = 0;
    vAlloyEl.textContent = String(Math.floor(alloy));
    vPowerEl.textContent = `${netPower >= 0 ? '+' : ''}${Math.round(netPower)}`;
    vPowerEl.className = netPower >= 0 ? 'green' : 'red';
    vWaveEl.textContent = `${waveNum} (${enemies.length} active)`;
    const hh = Math.floor(solHour);
    const mm = Math.floor((solHour - hh) * 60);
    vSolEl.textContent = `Sol ${solDay} · ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    refreshMusicUi();
  }
}

// ---------- Debug hook (`globalThis.__fresnel`): deterministic stills for before/after captures & smoke tests ----------
/** Frozen: the simulation runs with dt = 0 (camera, sky, shaders, shields and flashes keep updating, nothing moves). */
let debugFrozen = false;
let renderedFrames = 0;
interface DebugStillOptions {
  /** Sol hour (stops the automatic day/night flow). */
  hour?: number;
  /** Print progress 0..1 of a building under construction (a Vehicle Bay is started if none is printing). */
  print?: number;
  /** Knock the first shield dome's charge down: impact flash pulse + plasma flash on the dome. */
  shieldHit?: boolean;
  /** RTS camera: orbit target (x, z), yaw, pitch, distance. */
  cam?: { x?: number; z?: number; yaw?: number; pitch?: number; dist?: number };
}
function debugStill(o: DebugStillOptions = {}): { printAt: [number, number] | null } {
  let printAt: [number, number] | null = null;
  debugFrozen = true;
  autoColony = false;
  roverFpMode = false;
  if (o.hour !== undefined) {
    solHour = o.hour;
    autoSolFlow = false;
  }
  if (o.cam) {
    if (o.cam.x !== undefined) camTarget.x = o.cam.x;
    if (o.cam.z !== undefined) camTarget.z = o.cam.z;
    if (o.cam.yaw !== undefined) camYaw = o.cam.yaw;
    if (o.cam.pitch !== undefined) camPitch = o.cam.pitch;
    if (o.cam.dist !== undefined) camDist = o.cam.dist;
  }
  if (o.print !== undefined) {
    let b = buildings.find((x) => !x.built && x.printed);
    if (!b) {
      alloy += SPECS.bay.cost;
      b = placeBuilding('bay', 2, -19, false) ?? undefined;
    }
    if (b?.printed) {
      b.progress = o.print;
      b.printed.setProgress(o.print, simTime);
      printAt = [b.x, b.z];
    }
  }
  if (o.shieldHit) {
    const s = buildings.find((x) => x.kind === 'shield' && x.built);
    if (s) {
      s.shieldCharge = Math.max(0.3, s.shieldCharge - 0.12);
      // Plasma impact on the dome's camera-facing side.
      const hx = s.x + 6.5;
      const hz = s.z + 9.5;
      const hy = terrainHeight(s.x, s.z) + 7.5;
      flashes.flash(hx, hy, hz, '#78f4ff', 1.8, 9, 0.22);
      particles.burst({ x: hx, y: hy, z: hz, count: 10, speedMin: 1.5, speedMax: 4, colorStart: 0x78f4ff, colorEnd: 0x2266ff, additive: true });
    }
  }
  return { printAt };
}
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({
    backend: pipeline.backendName,
    frames: renderedFrames,
    frozen: debugFrozen,
    hour: Math.round(solHour * 100) / 100,
    buildings: buildings.length,
    printing: buildings.filter((b) => !b.built).length,
    enemies: enemies.length,
    shields: shields.activeCount,
    ...pipeline.stats,
  }),
  still: debugStill,
  resume: () => {
    debugFrozen = false;
  },
};

// ---------- Main Loop ----------
const loop = new EngineLoop({
  fixedStep: 1 / 60,
  onFixedUpdate: (dt) => updateSimulation(debugFrozen ? 0 : dt),
  onRender: (dt, _alpha, emaMs) => {
    renderedFrames++;
    pipeline.render(dt, sky.sunDir);
    profiler.recordFrame(emaMs);
    const fps = emaMs > 0.1 ? Math.round(1000 / emaMs) : 60;
    statPerfEl.textContent = `${fps} fps · ${kills} KO`;
  },
});

initWorld().then(() => {
  showBanner('Exo Genesis: Touchdown — Click ♫ Music for procedural score or [1–6] to 3D-print!');
  loop.start();
});

window.addEventListener('beforeunload', () => {
  pipeline.dispose();
  music.dispose();
  touch.dispose();
  input.dispose();
  shields.dispose();
  particles.dispose();
  weather.dispose();
  loop.stop();
});
