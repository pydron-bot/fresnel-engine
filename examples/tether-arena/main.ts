/**
 * Tethered: Tailings Basin — Full 5v5 Tactical Arena FPS Port on Fresnel Engine (`v1.3.0`)!
 * Lives strictly inside `fresnel-engine/examples/tether-arena/` (never touches /home/dmw/dev/tethered).
 *
 * Complete Tethered gameplay powered by Fresnel Engine:
 *  - Tailings Basin sculpted terrain (Union vs Company base plateaus, sunken tailings cut, twin bridges & cover)
 *  - All 8 Weapons: 1 Pulse Carbine, 2 Scatter Cannon, 3 Hydra Launcher, 4 Coil Pistol,
 *    5 Arc Blade, 6 Flechette SMG, 7 Rail Rifle, 8 Arc Mortar
 *  - All 4 Roles (`F` Ability): Assault (Bulwark Shield), Engineer (Auto-Sentry), Infiltrator (Optical Cloak), Support (Nanite Pulse)
 *  - 3 Domination Capture Nodes (A West Works, B Central Basin, C East Foundry) + 150-ticket drain + Resupply Crates
 *  - 5v5 Smart Tactical Bot Squads (cover-aware LOS, range weapon switching, strafing, abilities, killfeed)
 *  - Virtual TouchControls, Collapsible Menu, Live Tactical Minimap & Hands-Free `▶ Auto Match` Spectate/Bot Mode!
 *
 * Rendering: `GamePipeline` (WebGPURenderer + the TSL post chain; three's WebGL 2 backend as the fallback, forced with
 * `?backend=webgl`) + `GameSky` (physical atmosphere, sun shadows, IBL, volumetric clouds + cloud shadows on the
 * terrain). The first-person viewmodel is ordinary scene geometry parented to the camera (`FirstPersonViewModelRig`
 * keeps it inside the player's collision radius, so it can't clip into walls with the 4 cm near plane) — no second
 * pass. Floodlights are real spot lights + TSL light shafts that fade in at dusk/night (`?hour=`, menu ☀ button).
 * URL: `?seed=` (deterministic match), `?hour=`, `?view=third`, `?demo=auto`, `?tier=`, `?backend=webgl`.
 */
import * as THREE from 'three/webgpu';
import { ArenaGenerators, ArenaHoverBike } from './tetherExtras';
import {
  ENGINE_VERSION,
  AssetLibrary,
  AudioBus,
  CollisionWorld,
  createCorrugatedSteelPbr,
  createIndustrialConcretePbr,
  createTailingsGravelPbr,
  DebugDiagnostics,
  DecalSystem,
  DebrisSystem,
  EngineLoop,
  EngineProfiler,
  FirstPersonViewModelRig,
  FlowFieldGrid,
  GameCameraRig,
  InputManager,
  lerpAngle,
  ParticleSystem,
  SeededRandom,
  TerrainSystem,
  TouchControls,
  WaterSurface,
  WeatherSystem,
  type QualityTier,
  type ViewModelSlot,
  type WeatherMode,
} from '../../src/index';
import {
  resolveHitscan,
  stepProjectile,
  type BallisticProjectile,
  type HitTarget,
  type RoleSpec,
} from '../../src/kits/combat/index';
import {
  DynamicFlashLights,
} from '../../src/kits/stylized/index';
import { createWorldQuery, GamePipeline, GameSky } from '../../src/webgpu';
import { ARSENAL, ROLES } from './arsenal';
import { FloodlightRig } from './floodlights';

const UNION = 0; // Cyan / Steel
const COMPANY = 1; // Crimson / Amber
const UNION_NAMES = ['Kestrel', 'Warden', 'Vesper', 'Taro', 'Sable'];
const COMP_NAMES = ['Vane', 'Rook', 'Marrow', 'Korr', 'Ash'];

// ---- 1. Tailings Basin Analytical Heightfield
function basinHeight(x: number, z: number): number {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  // Twin elevated base plateaus at x = ±68
  const basePlateau = 4.6 * THREE.MathUtils.smoothstep(ax, 44, 64);
  // Outer canyon rim walls
  const rimX = 11.0 * THREE.MathUtils.smoothstep(ax, 78, 95);
  const rimZ = 10.5 * THREE.MathUtils.smoothstep(az, 46, 62);
  // Central tailings river cut along x ≈ 0, gently curving in z
  const cutCenter = Math.sin(z * 0.055) * 6.0;
  const riverDip = -2.4 * Math.exp(-(((x - cutCenter) / 8.5) ** 2)) * (1 - THREE.MathUtils.smoothstep(az, 38, 52));
  const micro = Math.sin(x * 0.08) * Math.cos(z * 0.09) * 0.45;
  return 1.35 + basePlateau + riverDip + rimX + rimZ + micro;
}

// Bridges over the central tailings river at z = ±18
function surfaceHeight(x: number, z: number): number {
  let h = basinHeight(x, z);
  if (Math.abs(x) <= 13 && (Math.abs(z - 18) <= 3.6 || Math.abs(z + 18) <= 3.6)) {
    h = Math.max(h, 1.85);
  }
  return h;
}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.04, 650);
scene.add(camera); // Required so camera-attached FirstPersonViewModelRig renders with scene lighting
const camRig = new GameCameraRig(camera, surfaceHeight);
camRig.mode = 'firstPerson';
camRig.baseFov = 68;
camRig.adsFov = 46;
camRig.eyeHeight = 1.60;
const vmRig = new FirstPersonViewModelRig(camera, 0.38);

const urlParams = new URLSearchParams(window.location.search);
const EXPOSURE = 1.06;
const pipeline = await GamePipeline.create(scene, camera, {
  exposure: EXPOSURE,
  bloomStrength: 0.42,
  // Height-aware post effects (froxel fog ground, AO) see the basin; the tailings strip is the only water.
  world: createWorldQuery({ heightAt: basinHeight, waterY: -0.15 }),
  onFatal: (m) => {
    document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;z-index:99;color:#fca5a5;white-space:pre-wrap;font-size:11px">${m}</pre>`);
  },
});
const input = new InputManager();
input.attach(pipeline.renderer.domElement);
const audio = new AudioBus();

const assets = new AssetLibrary();
const TETHER_ASSETS = [
  'frame_union',
  'frame_company',
  'vm_pulse_carbine',
  'vm_scatter_cannon',
  'vm_hydra_launcher',
  'vm_coil_pistol',
  'vm_arc_blade',
  'vm_flechette_smg',
  'vm_rail_rifle',
  'vm_arc_mortar',
  'pickup_ammo',
  'pickup_health',
  'pickup_armour',
  'pickup_shield',
  'pickup_rail',
  'pickup_mortar',
  'pickup_hydra',
  'prop_tether_pod_union',
  'prop_tether_pod_company',
  'prop_banner_union',
  'prop_sign_company',
  'prop_floodlight',
  'prop_jump_pad',
  'prop_ore_cart',
  'prop_pipe_run',
  'prop_barrel',
  'prop_barrel_rusty',
] as const;

const VM_SPECS: {
  file: string;
  tip?: string;
  isMelee?: boolean;
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: number;
  hip?: [number, number, number];
  ads?: [number, number, number];
}[] = [
  { file: 'vm_pulse_carbine' },
  { file: 'vm_scatter_cannon' },
  { file: 'vm_hydra_launcher' },
  { file: 'vm_coil_pistol', pos: [-0.02, -0.03, -0.16], rot: [0.04, 0.16, 0], scale: 0.85 },
  { file: 'vm_arc_blade', tip: 'tip', isMelee: true, pos: [0, -0.02, -0.08], rot: [0.12, 0.28, -0.35] },
  { file: 'vm_flechette_smg' },
  { file: 'vm_rail_rifle' },
  { file: 'vm_arc_mortar' },
];

const DAY_HOUR = 15.8;
const sky = new GameSky(scene, pipeline, {
  hour: Number(urlParams.get('hour') ?? DAY_HOUR),
  shadowMapSize: pipeline.tier === 'high' || pipeline.tier === 'ultra' ? 2048 : 1024,
  shadowHalfSpan: 76,
  cloudCoverage: 0.24,
});
const terrain = new TerrainSystem(scene, { size: 220, segments: 144, waterLevel: 0.0, heightAt: basinHeight });
const tailingsPbr = createTailingsGravelPbr(24, 24);
{
  // TerrainSystem's node material takes classic maps (its 'terrain-surface' feature layers on top of them).
  const tMat = terrain.material;
  tMat.map = tailingsPbr.map;
  tMat.bumpMap = tailingsPbr.bumpMap;
  tMat.bumpScale = 0.24;
  tMat.roughnessMap = tailingsPbr.roughnessMap;
  tMat.needsUpdate = true;
  sky.clouds?.injectCloudShadows(tMat);
}
const water = new WaterSurface(scene, {
  size: 42, segments: 48, waterLevel: -0.15, center: [0, 0], heightAt: basinHeight,
  // A planar mirror redraws the whole arena for a narrow strip of tailings water (~+25 % draws): ultra only; the
  // other tiers reflect the analytic sky, like the original.
  reflections: pipeline.tier === 'ultra',
});
const particles = new ParticleSystem(scene, 512, 640);
const decals = new DecalSystem(scene, 320);
// Deterministic simulation RNG (weapon spread, bot jitter, spawns, debris): same `?seed=` → same match.
const simSeed = Number(new URLSearchParams(window.location.search).get('seed') ?? '') || 0x7e7e5eed;
const simRng = new SeededRandom(simSeed);
const debris = new DebrisSystem(scene, { maxChunks: 192, heightAt: surfaceHeight, rng: simRng.fork(1) });
const profiler = new EngineProfiler({ pipeline, sky, open: new URLSearchParams(window.location.search).get('profiler') === '1' });
const weather = new WeatherSystem(scene, 420, 260);
const collision = new CollisionWorld(12);
// Transparent FX stay out of the depth/normal pre-pass and the volumetrics.
pipeline.hideFromPrePass(decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
// The camera-attached viewmodel must not show up in the tailings mirror either.
water.hideInReflection(vmRig.anchor, decals.mesh, weather.rainMesh, weather.snowMesh, ...particles.meshes);
const floodlights = new FloodlightRig();
scene.add(floodlights.group);

// ---- 2. Tailings Basin Industrial Cover, Bunkers, Bridges & Capture Nodes (Full PBR Industrial Materials!)
const concPbr = createIndustrialConcretePbr(2, 1);
const steelPbr = createCorrugatedSteelPbr('#445364', 2, 1);
const rustPbr = createCorrugatedSteelPbr('#874b32', 2, 1);
// Node materials (TSL) so the 4-slot dynamic flash lights (muzzle blasts, explosions, rockets) light the basin.
const flashes = new DynamicFlashLights();
const concMat = new THREE.MeshStandardNodeMaterial({
  map: concPbr.map, bumpMap: concPbr.bumpMap, bumpScale: 0.14, roughnessMap: concPbr.roughnessMap, roughness: 0.88, metalness: 0.1,
});
const darkSteelMat = new THREE.MeshStandardNodeMaterial({
  map: steelPbr.map, bumpMap: steelPbr.bumpMap, bumpScale: 0.16, roughnessMap: steelPbr.roughnessMap, roughness: 0.65, metalness: 0.45,
});
const rustSteelMat = new THREE.MeshStandardNodeMaterial({
  map: rustPbr.map, bumpMap: rustPbr.bumpMap, bumpScale: 0.16, roughnessMap: rustPbr.roughnessMap, roughness: 0.72, metalness: 0.35,
});
for (const m of [concMat, darkSteelMat, rustSteelMat, terrain.material]) flashes.injectMaterial(m);
const unionTrimMat = new THREE.MeshStandardMaterial({ color: 0x38e8ff, emissive: 0x1ec8f0, emissiveIntensity: 2.2 });
const compTrimMat = new THREE.MeshStandardMaterial({ color: 0xff5c6c, emissive: 0xe63946, emissiveIntensity: 2.2 });

function addCover(id: string, x: number, z: number, w: number, h: number, d: number, mat: THREE.Material = concMat): void {
  const y = basinHeight(x, z);
  // Solid spans the visible mesh: bottom sunk 0.3 m into the terrain, top at y + h - 0.3
  collision.addBoxCenter(id, x, z, w, d, 'cover', h, y - 0.3);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h * 0.5 - 0.3, z);
  m.castShadow = true;
  m.receiveShadow = true;
  scene.add(m);
}

// Arena perimeter boundary colliders
collision.addBox('bound-w', -88, -60, -84, 60, 'boundary', 20);
collision.addBox('bound-e', 84, -60, 88, 60, 'boundary', 20);
collision.addBox('bound-n', -88, 52, 88, 56, 'boundary', 20);
collision.addBox('bound-s', -88, -56, 88, -52, 'boundary', 20);

// Twin Concrete Bridges spanning the central tailings cut
for (const bz of [-18, 18]) {
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(26, 0.55, 7.2), concMat);
  bridge.position.set(0, 1.58, bz);
  bridge.castShadow = true;
  bridge.receiveShadow = true;
  scene.add(bridge);
}

// Symmetric Tailings Basin Industrial Structures & Tactical Cover
const COVER_PAIRS: [number, number, number, number, number][] = [
  [54, 0, 5.5, 4.4, 14.0],     // Base front bunkers
  [44, 22, 7.0, 3.8, 4.5],     // Flank works
  [44, -22, 7.0, 3.8, 4.5],
  [26, 8, 4.0, 3.4, 8.5],      // Mid-lane shield walls
  [26, -8, 4.0, 3.4, 8.5],
  [18, 28, 6.5, 4.2, 4.5],     // Outer slag sheds
  [18, -28, 6.5, 4.2, 4.5],
];
COVER_PAIRS.forEach(([x, z, w, h, d], i) => {
  const mat = i % 3 === 0 ? concMat : i % 3 === 1 ? darkSteelMat : rustSteelMat;
  addCover(`cov-e-${i}`, x, z, w, h, d, mat);
  addCover(`cov-w-${i}`, -x, z, w, h, d, mat);
});
// Central separator pillar at (0, 0)
addCover('center-tower', 0, 0, 5.5, 5.4, 5.5, concMat);

// FlowFieldGrid per capture node baked from CollisionWorld (re-baked once GLB world props register exact OBB colliders!)
const nodeFlows: FlowFieldGrid[] = [
  { x: -34, z: -18 },
  { x: 0, z: 18 },
  { x: 34, z: -18 },
].map(() => new FlowFieldGrid({ minX: -84, minZ: -54, maxX: 84, maxZ: 54, cellSize: 3.0 }));

function rebakeNodeFlows(): void {
  const pts = [
    { x: -34, z: -18 },
    { x: 0, z: 18 },
    { x: 34, z: -18 },
  ];
  nodeFlows.forEach((ff, idx) => {
    ff.bakeFromCollision(collision, 0.95);
    ff.computeField(pts[idx].x, pts[idx].z);
  });
}
rebakeNodeFlows();

// Base team beacon stripes
const uBanner = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.0, 14.2), unionTrimMat);
uBanner.position.set(-51.1, basinHeight(-54, 0) + 2.2, 0);
const cBanner = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4.0, 14.2), compTrimMat);
cBanner.position.set(51.1, basinHeight(54, 0) + 2.2, 0);
scene.add(uBanner, cBanner);

// ---- 3. 3 Domination Capture Nodes (A West Works, B Central Basin, C East Foundry)
interface CaptureNode {
  label: string;
  name: string;
  x: number;
  z: number;
  y: number;
  owner: -1 | 0 | 1;
  progress: number; // -1 (Company) .. 0 (Neutral) .. +1 (Union)
  ringMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial;
}
const NODE_SPECS: [string, string, number, number][] = [
  ['A', 'West Works', -34, -18],
  ['B', 'Central Basin', 0, 18],
  ['C', 'East Foundry', 34, -18],
];
const captureNodes: CaptureNode[] = NODE_SPECS.map(([label, name, x, z]) => {
  const y = surfaceHeight(x, z);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, emissive: 0x94a3b8, emissiveIntensity: 3.0 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.16, 10, 32), ringMat);
  ring.rotation.x = Math.PI * 0.5;
  ring.position.set(x, y + 0.2, z);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 2.2, 16, 12, 1, true), beamMat);
  beam.position.set(x, y + 8, z);
  scene.add(ring, beam);
  return { label, name, x, z, y, owner: -1, progress: 0, ringMat, beamMat };
});

// TETHER-inspired Assault Shield Generators & Rideable Hover-Bike Runner
const generators = new ArenaGenerators(scene, surfaceHeight, (team, msg) => {
  if (generators.isOffline(team)) {
    tickets[team] = Math.max(0, tickets[team] - 12);
    checkVictory();
  }
  pushKillfeed(msg);
  showToast(msg);
});
const hoverBike = new ArenaHoverBike(scene, surfaceHeight, 0, -14);

// ---- 4. Resupply / Med / Heavy Weapon Pickups & Functional Jump Pads
interface ResupplyCrate {
  x: number;
  z: number;
  assetName: string;
  mesh: THREE.Object3D;
  respawn: number;
}
const crateGeo = new THREE.OctahedronGeometry(0.62, 0);
const crateMat = new THREE.MeshStandardMaterial({ color: 0x3ef0a0, emissive: 0x22e88a, emissiveIntensity: 3.5 });
const CRATE_SPECS: [number, number, string][] = [
  [-20, 0, 'pickup_health'],
  [20, 0, 'pickup_armour'],
  [0, -18, 'pickup_rail'],
  [-38, 22, 'pickup_ammo'],
  [38, 22, 'pickup_hydra'],
  [0, 32, 'pickup_shield'],
];
const crates: ResupplyCrate[] = CRATE_SPECS.map(([x, z, assetName]) => {
  const holder = new THREE.Group();
  holder.position.set(x, surfaceHeight(x, z) + 0.95, z);
  const fallback = new THREE.Mesh(crateGeo, crateMat);
  holder.add(fallback);
  scene.add(holder);
  return { x, z, assetName, mesh: holder, respawn: 0 };
});

interface JumpPad { x: number; z: number; y: number; }
const jumpPads: JumpPad[] = [
  [-15, 0], [15, 0], [-36, 12], [36, 12],
].map(([x, z]) => ({ x, z, y: surfaceHeight(x, z) }));

// ---- 5. 5v5 Combat Frames (Articulated Tethered Blender Exo-Frames with Team Rim & Procedural Gait)
interface FrameJoints {
  body: THREE.Object3D;
  chest?: THREE.Object3D;
  hipL: THREE.Object3D;
  hipR: THREE.Object3D;
  kneeL?: THREE.Object3D;
  kneeR?: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  elbowL?: THREE.Object3D;
  elbowR?: THREE.Object3D;
  head: THREE.Object3D;
  muzzle?: THREE.Object3D;
}

interface Combatant {
  id: number;
  name: string;
  team: 0 | 1;
  isHuman: boolean;
  role: RoleSpec;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number;
  /** Pose at the start of the latest fixed step (render interpolation). */
  prevX: number; prevY: number; prevZ: number; prevYaw: number;
  pitch: number;
  hp: number;
  shield: number;
  maxShield: number;
  alive: boolean;
  respawnTimer: number;
  weaponSlot: number;
  ammo: number[];
  fireCd: number;
  abilityCd: number;
  cloakTimer: number;
  hitFlash: number;
  recoilKick: number;
  kills: number;
  deaths: number;
  // Bot AI memory
  aiStrafeDir: number;
  aiStrafeTimer: number;
  aiGoalNode: number;
  // 3D visuals (starts with lightweight stand-in, swaps to Blender GLB frame on load)
  group: THREE.Group;
  visualRoot: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  visorMat: THREE.MeshStandardMaterial;
  frameMats: THREE.MeshStandardMaterial[];
  joints: FrameJoints | null;
  gunMesh: THREE.Mesh;
  shieldAura: THREE.Mesh;
  phase: number;
  moveSpeed: number;
}

const combatants: Combatant[] = [];

function createCombatant(id: number, name: string, team: 0 | 1, isHuman: boolean, role: RoleSpec): Combatant {
  const group = new THREE.Group();
  const visualRoot = new THREE.Group();
  group.add(visualRoot);

  const teamCol = team === UNION ? 0x2d5fb5 : 0xd8d6cf;
  const trimCol = team === UNION ? 0x38e8ff : 0xff5c6c;

  const bodyMat = new THREE.MeshStandardMaterial({ color: teamCol, roughness: 0.45, metalness: 0.45, transparent: true, opacity: 1 });
  const visorMat = new THREE.MeshStandardMaterial({ color: trimCol, emissive: trimCol, emissiveIntensity: 3.2, transparent: true, opacity: 1 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 0.78, 5, 10), bodyMat);
  torso.position.y = 0.98;
  torso.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), bodyMat);
  head.position.y = 1.66;
  head.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.14), visorMat);
  visor.position.set(0, 1.68, 0.19);
  const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.88), darkSteelMat);
  gunMesh.position.set(0.36, 1.18, 0.42);
  visualRoot.add(torso, head, visor, gunMesh);

  const shieldAura = new THREE.Mesh(
    new THREE.SphereGeometry(1.12, 14, 10),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.24, wireframe: true }),
  );
  shieldAura.position.y = 1.05;
  shieldAura.visible = false;
  group.add(shieldAura);
  scene.add(group);

  const c: Combatant = {
    id, name, team, isHuman, role,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
    yaw: team === UNION ? Math.PI * 0.5 : -Math.PI * 0.5,
    prevX: 0, prevY: 0, prevZ: 0, prevYaw: 0,
    pitch: 0,
    hp: 100,
    shield: role.basePlating,
    maxShield: role.basePlating,
    alive: true,
    respawnTimer: 0,
    weaponSlot: role.primarySlot,
    ammo: ARSENAL.map((w) => w.spawnAmmo),
    fireCd: 0,
    abilityCd: 0,
    cloakTimer: 0,
    hitFlash: 0,
    recoilKick: 0,
    kills: 0,
    deaths: 0,
    aiStrafeDir: id % 2 === 0 ? 1 : -1,
    aiStrafeTimer: 1.5,
    aiGoalNode: id % 3,
    group,
    visualRoot,
    bodyMat,
    visorMat,
    frameMats: [bodyMat, visorMat],
    joints: null,
    gunMesh,
    shieldAura,
    phase: id * 1.3,
    moveSpeed: 0,
  };
  spawnCombatant(c);
  return c;
}

function spawnCombatant(c: Combatant): void {
  const sx = c.team === UNION ? -66 + (simRng.next() - 0.5) * 8 : 66 + (simRng.next() - 0.5) * 8;
  const sz = (c.id % 5 - 2) * 8 + (simRng.next() - 0.5) * 3;
  c.x = sx;
  c.z = sz;
  c.y = surfaceHeight(sx, sz);
  c.vx = 0; c.vy = 0; c.vz = 0;
  c.yaw = c.team === UNION ? Math.PI * 0.5 : -Math.PI * 0.5;
  c.pitch = 0;
  c.hp = 100;
  c.maxShield = c.role.basePlating;
  c.shield = c.role.basePlating;
  c.alive = true;
  c.cloakTimer = 0;
  c.ammo = ARSENAL.map((w) => w.spawnAmmo);
  c.group.visible = true;
  c.group.position.set(c.x, c.y, c.z);
  // Respawn is a teleport: don't interpolate from the death position
  c.prevX = c.x; c.prevY = c.y; c.prevZ = c.z; c.prevYaw = c.yaw;
}

// Spawn 5v5 squads (Slot 0 = Human / Player on Union!)
for (let i = 0; i < 5; i++) {
  combatants.push(createCombatant(i, UNION_NAMES[i], UNION, i === 0, ROLES[i % ROLES.length]));
}
for (let i = 0; i < 5; i++) {
  combatants.push(createCombatant(5 + i, COMP_NAMES[i], COMPANY, false, ROLES[i % ROLES.length]));
}
const human = combatants[0];

// ---- 5b. Load & Mount Real Tethered Blender GLB Assets (Frames, 8 Viewmodels, Pickups & Basin Props)
function upgradeCombatantToGlb(c: Combatant): void {
  const artName = c.team === UNION ? 'frame_union' : 'frame_company';
  const model = assets.clone(artName, { cloneMaterials: ['plate', 'trim'] });
  if (!model) return;
  const body = model.getObjectByName('body');
  const hipL = model.getObjectByName('hipL');
  const hipR = model.getObjectByName('hipR');
  const armL = model.getObjectByName('armL');
  const armR = model.getObjectByName('armR');
  const head = model.getObjectByName('head');
  if (!body || !hipL || !hipR || !armL || !armR || !head) return;

  // Tethered GLB frames face -Z; our combatant yaw uses +Z forward, so rotate 180 deg!
  model.rotation.y = Math.PI;
  // Shadows from main chassis shell only (keeps shadow draw calls super low!)
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (m.material as THREE.Material).name;
    m.castShadow = matName === 'plate' || matName === 'dark' || matName === 'metal';
    m.receiveShadow = true;
  });

  const mats = [
    ...AssetLibrary.findMaterials(model, 'plate'),
    ...AssetLibrary.findMaterials(model, 'trim'),
  ];
  for (const m of mats) {
    m.transparent = true;
    m.opacity = 1;
  }
  AssetLibrary.applySilhouetteRim(
    mats,
    c.team === UNION ? 0x62c8ff : 0xff6b7a,
    `tether-team-${c.team}`,
    0.45,
  );

  c.visualRoot.clear();
  c.visualRoot.add(model);
  c.frameMats = mats;
  c.joints = {
    body,
    chest: model.getObjectByName('chest') ?? undefined,
    hipL,
    hipR,
    kneeL: model.getObjectByName('kneeL') ?? undefined,
    kneeR: model.getObjectByName('kneeR') ?? undefined,
    armL,
    armR,
    elbowL: model.getObjectByName('elbowL') ?? undefined,
    elbowR: model.getObjectByName('elbowR') ?? undefined,
    head,
    muzzle: model.getObjectByName('muzzleR') ?? undefined,
  };
}

function mountTetheredViewModels(): void {
  const slots: ViewModelSlot[] = [];
  for (const spec of VM_SPECS) {
    const model = assets.clone(spec.file, { cloneMaterials: true, castShadow: false, receiveShadow: false });
    const group = new THREE.Group();
    let muzzle: THREE.Object3D | undefined;
    if (model) {
      muzzle = model.getObjectByName(spec.tip ?? 'muzzle') ?? undefined;
      // Keep viewmodel emissive accents below bloom blow-out
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat && mat.emissiveIntensity && mat.emissiveIntensity > 1.2) {
          mat.emissiveIntensity *= 0.65;
        }
      });
      group.add(model);
      if (spec.pos) group.position.set(...spec.pos);
      if (spec.rot) group.rotation.set(...spec.rot);
      if (spec.scale) group.scale.setScalar(spec.scale);
    } else {
      // Lightweight stand-in if GLB unavailable
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.55), darkSteelMat);
      bar.position.set(0, 0, -0.15);
      group.add(bar);
    }
    slots.push({
      group,
      muzzle,
      isMelee: spec.isMelee,
      hipOffset: spec.hip,
      adsOffset: spec.ads,
    });
  }
  vmRig.setSlots(slots);
  vmRig.setActiveSlot(human.weaponSlot, false);
}

let propColliderSeq = 0;
function placeTetherProp(
  name: string,
  x: number,
  z: number,
  rotY = 0,
  scale = 1,
  yOffset = 0,
  castShadow = true,
  colliderKind: 'obb' | 'circle' | 'none' = 'obb',
): THREE.Object3D | null {
  const m = assets.clone(name, { castShadow, receiveShadow: true });
  if (!m) return null;
  if (castShadow) {
    // Only cast shadows from bulky structural parts (cuts shadow-map draw calls in half!)
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const matName = (mesh.material as THREE.Material).name;
      if (/glow|light|trim|decal|banner|sign_face|glass|bolt/i.test(matName)) {
        mesh.castShadow = false;
      }
    });
  }
  // Measure unrotated scaled bounds so exact OBB / circle collider matches real GLB geometry!
  m.position.set(0, 0, 0);
  m.rotation.set(0, 0, 0);
  m.scale.setScalar(scale);
  m.updateMatrixWorld(true);
  if (colliderKind !== 'none') {
    const box = new THREE.Box3().setFromObject(m);
    const sz = new THREE.Vector3();
    const ctr = new THREE.Vector3();
    box.getSize(sz);
    box.getCenter(ctr);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const cx = x + ctr.x * cos + ctr.z * sin;
    const cz = z - ctr.x * sin + ctr.z * cos;
    const id = `tprop-${name}-${propColliderSeq++}`;
    // Real vertical extent so shots can pass over low props (and splash is shielded only by real cover)
    const baseY = surfaceHeight(x, z) + yOffset + box.min.y;
    if (colliderKind === 'circle') {
      const r = Math.max(0.35, Math.min(sz.x, sz.z) * 0.48);
      collision.addCircle(id, cx, cz, r, 'prop', Math.max(1.2, sz.y), baseY);
    } else {
      collision.addOrientedBox(id, cx, cz, Math.max(0.6, sz.x * 0.94), Math.max(0.6, sz.z * 0.94), rotY, 'prop', Math.max(1.2, sz.y), baseY);
    }
  }
  m.position.set(x, surfaceHeight(x, z) + yOffset, z);
  m.rotation.y = rotY;
  scene.add(m);
  return m;
}

function mountTetheredWorldProps(): void {
  // Upgrade resupply pickups to real Blender GLB pickup models
  for (const cr of crates) {
    const model = assets.clone(cr.assetName, { castShadow: false, receiveShadow: false });
    if (model) {
      cr.mesh.clear();
      model.scale.setScalar(1.35);
      cr.mesh.add(model);
    }
  }

  // Union (West) & Company (East) Tether Pods + Faction Signage (with exact OBB colliders!)
  placeTetherProp('prop_tether_pod_union', -62, -22, Math.PI * 0.5, 1.15, 0, true, 'obb');
  placeTetherProp('prop_tether_pod_union', -62, 22, Math.PI * 0.5, 1.15, 0, true, 'obb');
  placeTetherProp('prop_tether_pod_company', 62, -22, -Math.PI * 0.5, 1.15, 0, true, 'obb');
  placeTetherProp('prop_tether_pod_company', 62, 22, -Math.PI * 0.5, 1.15, 0, true, 'obb');

  placeTetherProp('prop_banner_union', -50, -10, Math.PI * 0.5, 1.25, 0, true, 'obb');
  placeTetherProp('prop_banner_union', -50, 10, Math.PI * 0.5, 1.25, 0, true, 'obb');
  placeTetherProp('prop_sign_company', 50, -10, -Math.PI * 0.5, 1.25, 0, true, 'obb');
  placeTetherProp('prop_sign_company', 50, 10, -Math.PI * 0.5, 1.25, 0, true, 'obb');

  // Industrial Floodlights illuminating bridges & basin center (solid pole colliders!)
  for (const [fx, fz, fyaw] of [
    [-14, 22, -Math.PI * 0.25], [14, 22, Math.PI * 0.25],
    [-14, -22, -Math.PI * 0.75], [14, -22, Math.PI * 0.75],
  ] as const) {
    const lamp = placeTetherProp('prop_floodlight', fx, fz, fyaw, 1.1, 0, false, 'circle');
    // The GLB's lamp panel sits ~4.7 m up on its local -Z face: a spot light + light shaft from there, aimed ~15 m
    // out over the bridge into the basin.
    const fwdX = -Math.sin(fyaw);
    const fwdZ = -Math.cos(fyaw);
    const head = new THREE.Vector3(fx + fwdX * 0.29, surfaceHeight(fx, fz) + 4.68 * 1.1, fz + fwdZ * 0.29);
    const tx = fx + fwdX * 15;
    const tz = fz + fwdZ * 15;
    floodlights.add(head, new THREE.Vector3(tx, surfaceHeight(tx, tz), tz), lamp);
  }

  // Functional Jump Pads (walk-on triggers -> no blocking collider)
  for (const jp of jumpPads) {
    placeTetherProp('prop_jump_pad', jp.x, jp.z, 0, 1.2, 0.04, false, 'none');
  }

  // Ore Carts, Pipe Runs & Industrial Barrel Clusters (exact OBB & circle colliders!)
  placeTetherProp('prop_ore_cart', -28, 16, 0.4, 1.1, 0, true, 'obb');
  placeTetherProp('prop_ore_cart', 28, -16, -2.7, 1.1, 0, true, 'obb');
  placeTetherProp('prop_pipe_run', -36, 0, Math.PI * 0.5, 1.15, 0, false, 'obb');
  placeTetherProp('prop_pipe_run', 36, 0, Math.PI * 0.5, 1.15, 0, false, 'obb');

  const barrelSpots: [number, number, boolean][] = [
    [-46, 17, false], [-45, 18.2, true], [46, 17, false], [45, 18.2, true],
    [-22, -13, true], [-21, -12, false], [22, -13, true], [21, -12, false],
    [-8, 6, false], [8, -6, true],
  ];
  for (const [bx, bz, rusty] of barrelSpots) {
    placeTetherProp(rusty ? 'prop_barrel_rusty' : 'prop_barrel', bx, bz, (bx * 0.7) % 6.28, 1.05, 0, false, 'circle');
  }

  // Re-bake bot navigation flow fields with all 26 world prop colliders included!
  rebakeNodeFlows();
}

const assetBaseUrl = new URL('../assets/tethered/', window.location.href).href;
let glbLoadedCount = 0;
const assetsReady = assets.loadManifest(assetBaseUrl, TETHER_ASSETS, '2.0.0').then((loaded) => {
  glbLoadedCount = loaded.length;
  for (const c of combatants) upgradeCombatantToGlb(c);
  mountTetheredViewModels();
  mountTetheredWorldProps();
});

// ---- 6. Deployed Engineer Auto-Sentries, Active Projectiles & Tracer Beams
interface SentryTurret {
  ownerId: number;
  team: 0 | 1;
  x: number; y: number; z: number;
  yaw: number;
  hp: number;
  life: number;
  fireCd: number;
  group: THREE.Group;
}
const sentries: SentryTurret[] = [];

interface ActiveProj {
  sim: BallisticProjectile;
  mesh: THREE.Mesh;
}
const activeProjs: ActiveProj[] = [];
const projGeo = new THREE.SphereGeometry(0.22, 8, 6);
/** One shared unlit material per projectile colour (no per-rocket material build). */
const projMats = new Map<number, THREE.MeshBasicMaterial>();
function projMaterial(colorHex: number): THREE.MeshBasicMaterial {
  let m = projMats.get(colorHex);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: colorHex });
    projMats.set(colorHex, m);
  }
  return m;
}

interface TracerBeam {
  line: THREE.Line;
  life: number;
  maxLife: number;
}
/**
 * Live tracer beams, drawn from a fixed pool of pre-built lines (each with its own material for the fade): spawning a
 * shot only rewrites two vertices, so WebGPU never builds a render object / bind group per bullet. When the pool is
 * exhausted the oldest beam is recycled. Purely visual: the simulation never reads tracers.
 */
const tracers: TracerBeam[] = [];
const TRACER_POOL = 96;
const tracerFree: THREE.Line[] = [];
for (let i = 0; i < TRACER_POOL; i++) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false }));
  line.frustumCulled = false;
  line.visible = false;
  line.name = 'tracer';
  scene.add(line);
  tracerFree.push(line);
}

function spawnTracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, colorHex: number, dur = 0.14): void {
  let line = tracerFree.pop();
  if (!line) {
    const oldest = tracers.shift()!;
    line = oldest.line;
  }
  const attr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  attr.setXYZ(0, x0, y0, z0);
  attr.setXYZ(1, x1, y1, z1);
  attr.needsUpdate = true;
  const mat = line.material as THREE.LineBasicMaterial;
  mat.color.setHex(colorHex);
  mat.opacity = 0.95;
  line.visible = true;
  tracers.push({ line, life: dur, maxLife: dur });
}

// ---- 7. Tactical Minimap Canvas
const isCompact = window.innerWidth <= 760;
const radarSize = isCompact ? 116 : 164;
const radarCanvas = document.createElement('canvas');
radarCanvas.width = radarSize;
radarCanvas.height = radarSize;
radarCanvas.style.cssText = `width:${radarSize}px;height:${radarSize}px;border-radius:14px;border:1px solid rgba(56,232,255,0.35);background:rgba(9,14,24,0.86);box-shadow:0 8px 24px rgba(0,0,0,0.45);display:block;`;
document.getElementById('radar-wrap')!.appendChild(radarCanvas);
const radarCtx = radarCanvas.getContext('2d')!;

// ---- 8. HUD, Collapsible Menu, 8-Weapon Strip, Virtual TouchControls & Auto Match Mode
const hudEl = document.getElementById('hud')!;
const menuBtn = document.getElementById('menu-btn')!;
const viewBtn = document.getElementById('view-btn')!;
const autoBtn = document.getElementById('auto-btn')!;
const padBtn = document.getElementById('pad-btn')!;
const debugBtn = document.getElementById('debug-btn')!;
const debugDiag = new DebugDiagnostics({
  appName: 'Tethered: Tailings Basin',
  version: ENGINE_VERSION,
  pipeline,
  open: new URLSearchParams(window.location.search).get('debug') === '1',
  getState: () => ({
    view: viewMode,
    autoMatch,
    tier: pipeline.tier,
    pos: `${human.x.toFixed(1)},${human.y.toFixed(1)},${human.z.toFixed(1)}`,
    hp: Math.round(human.hp),
    weapon: ARSENAL[human.weaponSlot].short,
    colliders: collision.size,
    glbs: glbLoadedCount,
  }),
  onErrorCountChange: (errs) => {
    debugBtn.style.background = errs > 0 ? '#dc2626' : '';
    debugBtn.textContent = errs > 0 ? `⚠️ Debug (${errs})` : '🐞 Debug';
  },
});
debugBtn.addEventListener('click', () => {
  const open = debugDiag.toggle();
  debugBtn.classList.toggle('on', open);
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'F3' || e.key === '`') {
    e.preventDefault();
    const open = debugDiag.toggle();
    debugBtn.classList.toggle('on', open);
  }
});
const miniFpsEl = document.getElementById('mini-fps')!;
const statsEl = document.getElementById('stats')!;
const scUnionEl = document.getElementById('sc-union')!;
const scCompEl = document.getElementById('sc-comp')!;
const nodeBadgeEls = [0, 1, 2].map((i) => document.getElementById(`nb-${i}`)!);
const roleRowEl = document.getElementById('role-row')!;
const ctrlEl = document.getElementById('controls')!;
const killfeedEl = document.getElementById('killfeed')!;
const crosshairEl = document.getElementById('crosshair')!;
const hpBarEl = document.getElementById('hp-bar')!;
const shBarEl = document.getElementById('sh-bar')!;
const wpnActiveEl = document.getElementById('wpn-active')!;
const abilityLblEl = document.getElementById('ability-lbl')!;
const wpnBarEl = document.getElementById('wpn-bar')!;
const toastEl = document.getElementById('toast')!;
const victoryScreen = document.getElementById('victory-screen')!;
const vicTitleEl = document.getElementById('vic-title')!;
const vicSubEl = document.getElementById('vic-sub')!;

let toastTimer = 0;
function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2500);
}

function pushKillfeed(text: string): void {
  const el = document.createElement('div');
  el.className = 'kf-item';
  el.textContent = text;
  killfeedEl.prepend(el);
  while (killfeedEl.children.length > 4) killfeedEl.lastChild?.remove();
  window.setTimeout(() => el.remove(), 4500);
}

let menuOpen = !isCompact;
function setMenuOpen(open: boolean): void {
  menuOpen = open;
  hudEl.classList.toggle('hidden', !open);
  menuBtn.textContent = open ? '✕ Hide' : '☰ Menu';
  menuBtn.classList.toggle('on', open);
}
menuBtn.addEventListener('click', () => setMenuOpen(!menuOpen));
setMenuOpen(menuOpen);

const touchPad = new TouchControls([
  { id: 'fire', label: 'FIRE', hold: true, accent: true },
  { id: 'ability', label: 'SKILL\n(F)', onPress: () => { triggerRoleAbility(human); } },
  { id: 'wpn', label: 'NEXT\nWPN', onPress: () => { selectWeapon((human.weaponSlot + 1) % ARSENAL.length); } },
  { id: 'jump', label: 'JUMP', hold: true },
]);
const syncPadBtn = () => {
  padBtn.classList.toggle('on', touchPad.visible);
  padBtn.textContent = touchPad.visible ? '🕹️ Pad On' : '🕹️ Pad';
};
padBtn.addEventListener('click', () => { touchPad.toggle(); syncPadBtn(); });
syncPadBtn();

type ViewMode = 'first' | 'third';
let viewMode: ViewMode = new URLSearchParams(window.location.search).get('view') === 'third' ? 'third' : 'first';
function setViewMode(mode: ViewMode): void {
  viewMode = mode;
  camRig.mode = mode === 'first' ? 'firstPerson' : 'thirdPerson';
  viewBtn.textContent = mode === 'first' ? '👁️ 1st Person (V)' : '🎥 3rd Person (V)';
  viewBtn.classList.toggle('on', mode === 'first');
  if (mode === 'third') input.exitPointerLock();
  showToast(mode === 'first' ? '👁️ First-Person FPS Mode — Click canvas to lock mouse, Right-Click/Q for ADS' : '🎥 Third-Person Tactical Cam');
}
viewBtn.addEventListener('click', () => setViewMode(viewMode === 'first' ? 'third' : 'first'));
viewBtn.textContent = viewMode === 'first' ? '👁️ 1st Person (V)' : '🎥 3rd Person (V)';
viewBtn.classList.toggle('on', viewMode === 'first');
camRig.mode = viewMode === 'first' ? 'firstPerson' : 'thirdPerson';

let autoMatch = new URLSearchParams(window.location.search).get('demo') === 'auto';
let spectateIdx = 0;
let spectateSwitchT = 0;
function setAutoMatch(on: boolean): void {
  autoMatch = on;
  human.isHuman = !on;
  autoBtn.classList.toggle('auto-on', on);
  autoBtn.textContent = on ? '■ Take Control' : '▶ Auto Match';
  if (on) {
    setMenuOpen(false);
    touchPad.setVisible(false);
    syncPadBtn();
    showToast('5v5 Bot Match Spectate active — press WASD or Take Control to join!');
  } else {
    spectateIdx = 0;
  }
}
autoBtn.addEventListener('click', () => setAutoMatch(!autoMatch));

// 8-Weapon Bottom Strip
const wpnSlotEls = ARSENAL.map((w, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'wpn-slot';
  b.textContent = `${i + 1} ${w.short}`;
  b.onclick = () => selectWeapon(i);
  wpnBarEl.appendChild(b);
  return b;
});

function selectWeapon(slot: number): void {
  human.weaponSlot = ((slot % ARSENAL.length) + ARSENAL.length) % ARSENAL.length;
  wpnSlotEls.forEach((el, idx) => el.classList.toggle('active', idx === human.weaponSlot));
  vmRig.setActiveSlot(human.weaponSlot);
}
selectWeapon(0);

// Menu Role Buttons + Weather/Quality/Difficulty Controls
function mkBtn(parent: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = onClick;
  parent.appendChild(b);
  return b;
}

const roleBtns = ROLES.map((r) =>
  mkBtn(roleRowEl, r.name, () => {
    human.role = r;
    human.maxShield = r.basePlating;
    human.shield = r.basePlating;
    selectWeapon(r.primarySlot);
    roleBtns.forEach((b, idx) => b.classList.toggle('on', ROLES[idx].id === r.id));
    showToast(`Role: ${r.name} · [F] ${r.abilityName}`);
  }),
);
roleBtns[0].classList.add('on');

let botSkill = 0.72; // 0.45 Easy, 0.72 Normal, 0.94 Hard
const DIFFS: [string, number][] = [['Bots: Easy', 0.45], ['Bots: Normal', 0.72], ['Bots: Hard', 0.94]];
let diffIdx = 1;
const diffBtn = mkBtn(ctrlEl, 'Bots: Normal', () => {
  diffIdx = (diffIdx + 1) % DIFFS.length;
  botSkill = DIFFS[diffIdx][1];
  diffBtn.textContent = DIFFS[diffIdx][0];
});

const WEATHERS: WeatherMode[] = ['clear', 'rain', 'storm'];
let wIdx = 0;
const weatherBtn = mkBtn(ctrlEl, 'Clear', () => {
  wIdx = (wIdx + 1) % WEATHERS.length;
  weather.setMode(WEATHERS[wIdx]);
  weatherBtn.textContent = WEATHERS[wIdx][0].toUpperCase() + WEATHERS[wIdx].slice(1);
});

const audioBtn = mkBtn(ctrlEl, '🔇 Audio', () => {
  const on = audio.toggle();
  audioBtn.textContent = on ? '🔊 Audio' : '🔇 Audio';
  audioBtn.classList.toggle('on', on);
});

// Time of day (render-only: gameplay is identical) — floodlights take over at dusk and night.
const TIMES: [string, number][] = [['☀ Day', DAY_HOUR], ['🌇 Dusk', 17.85], ['🌙 Night', 21.6]];
let timeIdx = Math.max(0, TIMES.findIndex(([, h]) => Math.abs(h - sky.hour) < 0.01));
function setHour(h: number): void {
  sky.hour = h;
  const i = TIMES.findIndex(([, th]) => Math.abs(th - h) < 0.01);
  timeBtn.textContent = i >= 0 ? TIMES[i][0] : `🕒 ${h.toFixed(1)}h`;
}
const timeBtn = mkBtn(ctrlEl, TIMES[timeIdx][0], () => {
  timeIdx = (timeIdx + 1) % TIMES.length;
  setHour(TIMES[timeIdx][1]);
});
setHour(sky.hour);

const tiers: QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
const tierBtns = tiers.map((t) =>
  mkBtn(ctrlEl, t[0].toUpperCase() + t.slice(1), () => {
    if (t === pipeline.tier) return;
    sky.setShadowMapSize(t === 'low' ? 0 : t === 'high' || t === 'ultra' ? 2048 : 1024);
    pipeline.setQuality(t);
    // The new shadow map / light set must not be bound by the previous chain's cached passes.
    pipeline.invalidate();
    tierBtns.forEach((b, idx) => b.classList.toggle('on', tiers[idx] === t));
  }),
);
tierBtns[tiers.indexOf(pipeline.tier)]?.classList.add('on');

// ---- 9. Combat Mechanics (Damage, All 8 Weapons, All 4 Role Abilities, Match Tickets)
let tickets = [150, 150];
let matchOver = false;
let simTime = 0;
let hitFlashT = 0;
let mouseFiring = false;

pipeline.renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button === 0 && !autoMatch) {
    mouseFiring = true;
    // Offer smooth Pointer Lock when clicking canvas in First-Person mode on desktop
    if (viewMode === 'first' && !isCompact && !input.isPointerLocked) {
      input.requestPointerLock();
    }
  }
});
window.addEventListener('pointerup', () => { mouseFiring = false; });
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '8') selectWeapon(Number(k) - 1);
  if (k === 'f' && !autoMatch) triggerRoleAbility(human);
  if (k === 'e' && !autoMatch && human.alive) {
    if (hoverBike.mounted) {
      hoverBike.mounted = false;
      showToast('Dismounted Hover-Bike');
    } else if (hoverBike.near(human.x, human.z)) {
      hoverBike.mounted = true;
      showToast('Hover-Bike ONLINE — [E] Dismount');
    }
  }
  if (k === 'h') setMenuOpen(!menuOpen);
  if (k === 'v') setViewMode(viewMode === 'first' ? 'third' : 'first');
});
document.getElementById('rematch-btn')!.addEventListener('click', () => resetMatch());

function resetMatch(): void {
  tickets = [150, 150];
  matchOver = false;
  victoryScreen.classList.remove('show');
  for (const n of captureNodes) { n.owner = -1; n.progress = 0; }
  for (const s of sentries) s.group.removeFromParent();
  sentries.length = 0;
  generators.reset();
  hoverBike.reset();
  for (const c of combatants) { c.kills = 0; c.deaths = 0; spawnCombatant(c); }
}

function getTargets(): HitTarget[] {
  return combatants.map((c) => ({
    id: c.id, team: c.team, x: c.x, y: c.y, z: c.z, radius: 0.68, height: 1.9, alive: c.alive,
  }));
}

function damageCombatant(victim: Combatant, attackerId: number, dmg: number, weaponShort: string): void {
  if (!victim.alive || matchOver) return;
  let rem = dmg;
  if (victim.shield > 0) {
    const soaked = Math.min(victim.shield, rem);
    victim.shield -= soaked;
    rem -= soaked;
  }
  victim.hp -= rem;
  victim.hitFlash = 0.14;
  if (attackerId === human.id) hitFlashT = 0.16;
  if (victim.id === human.id) camRig.addShake(0.32);

  particles.burst({ x: victim.x, y: victim.y + 1.2, z: victim.z, count: 6, speedMax: 5, colorStart: 0x38e8ff, colorEnd: 0xff5c6c, additive: true });

  if (victim.hp <= 0) {
    victim.alive = false;
    victim.respawnTimer = 4.5;
    victim.deaths++;
    victim.group.visible = false;
    tickets[victim.team] = Math.max(0, tickets[victim.team] - 3);
    const killer = combatants.find((c) => c.id === attackerId);
    if (killer) {
      killer.kills++;
      pushKillfeed(`${killer.name} [${weaponShort}] ▸ ${victim.name}`);
      if (killer.id === human.id) audio.playChime(killer.kills);
    }
    particles.burst({ x: victim.x, y: victim.y + 1.0, z: victim.z, count: 22, speedMax: 9, colorStart: 0xffd166, colorEnd: 0xff4518, additive: true });
    checkVictory();
  }
}

function triggerRoleAbility(c: Combatant): void {
  if (!c.alive || c.abilityCd > 0) return;
  c.abilityCd = c.role.cooldown;
  if (c.role.id === 'assault') {
    c.shield = Math.min(130, c.shield + 65);
    c.shieldAura.visible = true;
    particles.burst({ x: c.x, y: c.y + 1.1, z: c.z, count: 18, speedMax: 6, colorStart: 0xf97316, colorEnd: 0xffd166, additive: true });
    if (c.id === human.id) showToast('🛡️ BULWARK: +65 Overshield!');
  } else if (c.role.id === 'engineer') {
    // Limit 1 active sentry per engineer
    const oldIdx = sentries.findIndex((s) => s.ownerId === c.id);
    if (oldIdx >= 0) { sentries[oldIdx].group.removeFromParent(); sentries.splice(oldIdx, 1); }
    const sg = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.58, 0.75, 8), darkSteelMat);
    base.position.y = 0.38;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 0.85), c.team === UNION ? unionTrimMat : compTrimMat);
    head.position.set(0, 0.92, 0.15);
    sg.add(base, head);
    const sx = c.x + Math.sin(c.yaw) * 2.0;
    const sz = c.z + Math.cos(c.yaw) * 2.0;
    const sy = surfaceHeight(sx, sz);
    sg.position.set(sx, sy, sz);
    scene.add(sg);
    sentries.push({ ownerId: c.id, team: c.team, x: sx, y: sy, z: sz, yaw: c.yaw, hp: 90, life: 24, fireCd: 0.4, group: sg });
    if (c.id === human.id) showToast('⚙️ AUTO-SENTRY DEPLOYED!');
  } else if (c.role.id === 'infiltrator') {
    c.cloakTimer = 6.5;
    if (c.id === human.id) showToast('👻 OPTICAL CLOAK ENGAGED!');
  } else {
    // Support Nanite Pulse: heals all nearby teammates!
    for (const mate of combatants) {
      if (mate.alive && mate.team === c.team && Math.hypot(mate.x - c.x, mate.z - c.z) < 15) {
        mate.hp = Math.min(100, mate.hp + 40);
        mate.shield = Math.min(mate.maxShield, mate.shield + 35);
      }
    }
    particles.burst({ x: c.x, y: c.y + 1.0, z: c.z, count: 28, speedMax: 10, colorStart: 0x34d399, colorEnd: 0x38e8ff, additive: true });
    if (c.id === human.id) showToast('💚 NANITE PULSE: Squad healed & plated!');
  }
}

function fireWeapon(c: Combatant, aimDx: number, aimDy: number, aimDz: number): void {
  if (!c.alive || c.fireCd > 0) return;
  const w = ARSENAL[c.weaponSlot];
  if (w.kind !== 'melee' && w.id !== 'pistol' && c.ammo[w.slot] <= 0) {
    c.weaponSlot = 3; // fallback to Coil Pistol
    return;
  }
  c.fireCd = w.refire;
  c.cloakTimer = 0; // firing breaks optical cloak
  c.recoilKick = Math.min(1.0, c.recoilKick + (w.id === 'rail' || w.id === 'scatter' ? 0.95 : 0.45));
  if (w.kind !== 'melee' && w.id !== 'pistol') c.ammo[w.slot]--;

  const isHumanFp = c.id === human.id && !autoMatch && viewMode === 'first';
  let ox = c.x + Math.sin(c.yaw) * 0.65;
  let oy = c.y + 1.38;
  let oz = c.z + Math.cos(c.yaw) * 0.65;
  if (isHumanFp) {
    const mPos = new THREE.Vector3();
    if (vmRig.getMuzzleWorldPos(mPos)) {
      ox = mPos.x; oy = mPos.y; oz = mPos.z;
    } else {
      ox = camera.position.x; oy = camera.position.y - 0.1; oz = camera.position.z;
    }
    if (w.kind === 'melee') {
      vmRig.triggerSlash();
    } else {
      vmRig.triggerRecoil(w.id === 'rail' || w.id === 'scatter' || w.id === 'hydra' ? 1.15 : 0.65, w.color);
      camRig.addShake(w.id === 'rail' || w.id === 'scatter' ? 0.24 : 0.10);
    }
  } else if (c.joints?.muzzle) {
    const mPos = new THREE.Vector3();
    c.joints.muzzle.getWorldPosition(mPos);
    ox = mPos.x; oy = mPos.y; oz = mPos.z;
  }
  const targets = getTargets();
  // Render-only: light the surroundings with the shot (never reads or advances the simulation RNG).
  if (w.kind === 'melee') flashes.flash(ox + aimDx * 1.2, oy, oz + aimDz * 1.2, w.color, 1.4, 4.5, 0.14, 'electric');
  else flashes.flash(ox, oy, oz, w.color, w.id === 'rail' || w.id === 'scatter' ? 2.2 : 1.1, w.id === 'rail' ? 7 : 4.5, 0.07);

  if (w.kind === 'melee') {
    // Arc Blade energy sweep
    particles.burst({ x: ox + aimDx * 1.4, y: oy, z: oz + aimDz * 1.4, count: 12, speedMax: 6, colorStart: w.color, colorEnd: 0xffffff, additive: true });
    for (const e of combatants) {
      if (!e.alive || e.team === c.team) continue;
      if (Math.hypot(e.x - c.x, e.z - c.z) < w.range) damageCombatant(e, c.id, w.damage, w.short);
    }
    if (c.id === human.id) audio.playImpact(0.45);
    return;
  }

  if (w.kind === 'rocket' || w.kind === 'mortar') {
    const len = Math.max(1e-5, Math.hypot(aimDx, aimDy, aimDz));
    const ux = aimDx / len;
    const uy = (aimDy / len) + (w.kind === 'mortar' ? 0.34 : 0);
    const uz = aimDz / len;
    const mesh = new THREE.Mesh(projGeo, projMaterial(w.color));
    mesh.position.set(ox, oy, oz);
    scene.add(mesh);
    activeProjs.push({
      sim: {
        ownerId: c.id, team: c.team, weapon: w,
        x: ox, y: oy, z: oz,
        vx: ux * w.speed, vy: uy * w.speed, vz: uz * w.speed,
        life: w.kind === 'mortar' ? 2.4 : 3.2,
        bouncesLeft: w.bounces,
        exploded: false,
      },
      mesh,
    });
    if (c.id === human.id) audio.playImpact(0.55);
    return;
  }

  // Hitscan (Pulse Carbine, Scatter Cannon, Coil Pistol, Flechette SMG, Rail Rifle)
  for (let p = 0; p < w.pellets; p++) {
    const sx = aimDx + (simRng.next() - 0.5) * w.spread * 2;
    const sy = aimDy + (simRng.next() - 0.5) * w.spread * 1.4;
    const sz = aimDz + (simRng.next() - 0.5) * w.spread * 2;
    const res = resolveHitscan(ox, oy, oz, sx, sy, sz, w.range, c.id, c.team, targets, collision);
    generators.damageAlongRay(c.team, ox, oy, oz, res.x, res.y, res.z, w.damage);
    spawnTracer(ox, oy, oz, res.x, res.y, res.z, w.color, w.id === 'rail' ? 0.42 : 0.11);
    if (res.hitKind === 'target' && res.targetId !== null) {
      const vic = combatants.find((t) => t.id === res.targetId);
      if (vic) damageCombatant(vic, c.id, w.damage, w.short);
    } else if (res.hitKind === 'world') {
      particles.emit({ x: res.x, y: res.y, z: res.z, vy: 2, life: 0.22, sizeStart: 0.18, colorStart: w.color, colorEnd: 0xffffff, additive: true });
    }
  }
  if (c.id === human.id) audio.playImpact(w.id === 'rail' ? 0.85 : 0.25);
}

function checkVictory(): void {
  if (matchOver) return;
  if (tickets[UNION] <= 0 || tickets[COMPANY] <= 0) {
    matchOver = true;
    const unionWon = tickets[COMPANY] <= 0;
    vicTitleEl.textContent = unionWon ? 'UNION VICTORY' : 'COMPANY VICTORY';
    vicTitleEl.style.color = unionWon ? '#38e8ff' : '#ff5c6c';
    vicSubEl.textContent = `Final Tickets — Union ${tickets[UNION]} : ${tickets[COMPANY]} Company · Your K/D: ${human.kills}/${human.deaths}`;
    victoryScreen.classList.add('show');
    if (autoMatch) window.setTimeout(() => { if (autoMatch) resetMatch(); }, 4500);
  }
}

// ---- 10. Smart 5v5 Tactical Bot AI
function stepBot(b: Combatant, dt: number): void {
  if (!b.alive) return;
  b.aiStrafeTimer -= dt;
  if (b.aiStrafeTimer <= 0) {
    b.aiStrafeDir = -b.aiStrafeDir;
    b.aiStrafeTimer = 1.1 + simRng.next() * 1.6;
  }

  // Find closest visible enemy (skipping cloaked Infiltrators beyond 6m)
  let target: Combatant | null = null;
  let bestD = Infinity;
  for (const e of combatants) {
    if (!e.alive || e.team === b.team) continue;
    const d = Math.hypot(e.x - b.x, e.z - b.z);
    if (e.cloakTimer > 0 && d > 6.5) continue;
    if (d < bestD && d < 88) {
      const los = collision.raycast(b.x, b.z, e.x - b.x, e.z - b.z, d - 0.8);
      if (!los) { bestD = d; target = e; }
    }
  }

  // Pick objective node to capture/defend
  const unowned = captureNodes.filter((n) => n.owner !== b.team);
  const goalNode = unowned.length > 0 ? unowned[b.id % unowned.length] : captureNodes[b.aiGoalNode % captureNodes.length];

  let moveX = 0;
  let moveZ = 0;
  if (target) {
    const dx = target.x - b.x;
    const dz = target.z - b.z;
    const d = Math.max(0.1, bestD);
    const desiredYaw = Math.atan2(dx, dz);
    let diff = desiredYaw - b.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    b.yaw += diff * Math.min(1, dt * (6 + botSkill * 6));

    // Range-optimal weapon choice across all 8 weapons!
    if (d < 4.5) b.weaponSlot = 4; // Arc Blade
    else if (d < 17) b.weaponSlot = b.role.id === 'assault' ? 1 : 5; // Scatter / SMG
    else if (d > 48 && b.ammo[6] > 0) b.weaponSlot = 6; // Rail Rifle
    else if (d > 24 && b.ammo[2] > 0 && b.id % 2 === 0) b.weaponSlot = 2; // Hydra
    else if (d > 22 && b.ammo[7] > 0 && b.id % 3 === 0) b.weaponSlot = 7; // Arc Mortar
    else b.weaponSlot = 0; // Pulse Carbine

    // Tactical strafe + hold ideal engagement range
    const rx = -dz / d;
    const rz = dx / d;
    const push = d > 26 ? 0.6 : d < 9 ? -0.5 : 0;
    moveX = (dx / d) * push + rx * b.aiStrafeDir * 0.85;
    moveZ = (dz / d) * push + rz * b.aiStrafeDir * 0.85;

    // Trigger Role Abilities tactically!
    if (b.abilityCd <= 0) {
      if (b.role.id === 'assault' && b.shield < 20) triggerRoleAbility(b);
      else if (b.role.id === 'engineer' && d < 35) triggerRoleAbility(b);
      else if (b.role.id === 'infiltrator' && b.hp < 55) triggerRoleAbility(b);
      else if (b.role.id === 'support' && b.hp < 75) triggerRoleAbility(b);
    }

    // Fire with skill-scaled accuracy
    if (Math.abs(diff) < 0.28) {
      const aimErr = (1 - botSkill) * 0.14;
      const adx = dx / d + (simRng.next() - 0.5) * aimErr;
      const ady = ((target.y + 1.1) - (b.y + 1.38)) / d + (simRng.next() - 0.5) * aimErr * 0.5;
      const adz = dz / d + (simRng.next() - 0.5) * aimErr;
      fireWeapon(b, adx, ady, adz);
    }
  } else {
    // Advance toward capture objective via baked FlowFieldGrid (routes cleanly around bunkers!)
    const nodeIdx = captureNodes.indexOf(goalNode);
    const fDir = nodeFlows[Math.max(0, nodeIdx)]?.sample(b.x, b.z);
    if (fDir && Math.hypot(fDir.x, fDir.z) > 0.2) {
      moveX = fDir.x;
      moveZ = fDir.z;
    } else {
      const gx = goalNode.x - b.x;
      const gz = goalNode.z - b.z;
      const gd = Math.max(0.1, Math.hypot(gx, gz));
      const ux = gx / gd;
      const uz = gz / gd;
      const blocked = collision.raycast(b.x, b.z, ux, uz, 4.5);
      moveX = blocked ? -uz * b.aiStrafeDir : ux;
      moveZ = blocked ? ux * b.aiStrafeDir : uz;
    }
    const desiredYaw = Math.atan2(moveX, moveZ);
    let diff = desiredYaw - b.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    b.yaw += diff * Math.min(1, dt * 7);
  }

  const spd = 7.4 * b.role.speedMult;
  const ml = Math.hypot(moveX, moveZ);
  if (ml > 0.05) {
    b.x += (moveX / ml) * spd * dt;
    b.z += (moveZ / ml) * spd * dt;
    b.phase += spd * dt * 1.48;
  }
}

// ---- 11. Main Simulation & Render Loop
let camYaw = -Math.PI * 0.5; // Face EAST (+X) down into Tailings Basin!
let camPitch = -0.04;
let lastLookX = 0;
let lastLookY = 0;
let adsActive = false;
let ticketDrainAccum = 0;
let hudTimer = 0;
if (autoMatch) setAutoMatch(true);

const renderPosScratch = new THREE.Vector3();
let frames = 0;
const loop = new EngineLoop({
  onFixedUpdate(dt) {
    // Capture start-of-step poses for render interpolation (also while the match is over, so they hold still)
    for (const c of combatants) {
      c.prevX = c.x; c.prevY = c.y; c.prevZ = c.z; c.prevYaw = c.yaw;
    }
    simTime += dt;
    hitFlashT = Math.max(0, hitFlashT - dt);
    // Debris is simulation: fixed dt, deterministic, every step
    debris.update(dt, collision);
    if (matchOver) return;

    const snap = input.poll(dt);
    lastLookX = snap.lookX;
    lastLookY = snap.lookY;
    adsActive = !autoMatch && viewMode === 'first' && snap.ads;

    const userMoved = Math.abs(snap.moveX) > 0.08 || Math.abs(snap.moveY) > 0.08 || Math.abs(touchPad.state.moveX) > 0.08 || Math.abs(touchPad.state.moveY) > 0.08;
    if (autoMatch && userMoved) setAutoMatch(false);

    // Human controls (when not in Auto Match) — capture pre-move coordinates for anti-tunneling swept collision!
    const humanPrevX = human.x;
    const humanPrevZ = human.z;
    if (!autoMatch && human.alive) {
      const lookSens = adsActive ? 0.62 : 1.05;
      camYaw += snap.lookX * lookSens;
      const pitchMin = viewMode === 'first' ? -1.25 : -0.35;
      const pitchMax = viewMode === 'first' ? 1.25 : 0.72;
      camPitch = THREE.MathUtils.clamp(camPitch + snap.lookY * lookSens * 0.9, pitchMin, pitchMax);

      const mx = THREE.MathUtils.clamp(snap.moveX + touchPad.state.moveX, -1, 1);
      const my = THREE.MathUtils.clamp(snap.moveY + touchPad.state.moveY, -1, 1);
      // Forward is (-sin(camYaw), -cos(camYaw)) from camera toward look point
      const fwdX = -Math.sin(camYaw);
      const fwdZ = -Math.cos(camYaw);
      const rightX = Math.cos(camYaw);
      const rightZ = -Math.sin(camYaw);
      const wx = fwdX * my + rightX * mx;
      const wz = fwdZ * my + rightZ * mx;
      const wl = Math.hypot(wx, wz);
      const spd = (snap.boost && !adsActive ? 10.6 : adsActive ? 5.2 : 8.0) * human.role.speedMult;
      if (wl > 0.05 && !hoverBike.mounted) {
        human.x += (wx / Math.max(1, wl)) * spd * dt;
        human.z += (wz / Math.max(1, wl)) * spd * dt;
        human.phase += spd * dt * 1.48;
        human.moveSpeed = spd;
      } else if (hoverBike.mounted) {
        human.x = hoverBike.x;
        human.y = hoverBike.y + 0.35;
        human.z = hoverBike.z;
        human.vy = 0;
        human.moveSpeed = Math.abs(hoverBike.speed);
      } else {
        human.moveSpeed *= Math.max(0, 1 - dt * 10);
      }
      human.yaw = Math.atan2(fwdX, fwdZ);
      human.pitch = camPitch;
      if ((snap.jump || touchPad.state.holds.jump) && human.y <= surfaceHeight(human.x, human.z) + 0.08) {
        human.vy = 7.4;
      }

      // Fire along exact camera center ray in 1st Person (or soft aim-assist in 3rd Person)
      if (mouseFiring || touchPad.state.holds.fire || snap.handbrake) {
        const cp = Math.cos(camPitch);
        let ax = fwdX * cp;
        let ay = viewMode === 'first' ? Math.sin(camPitch) : -Math.sin(camPitch) * 0.6;
        let az = fwdZ * cp;
        let bestDot = viewMode === 'first' ? 0.992 : 0.94;
        for (const e of combatants) {
          if (!e.alive || e.team === human.team || e.cloakTimer > 0) continue;
          const dx = e.x - human.x;
          const dy = (e.y + 1.15) - (human.y + 1.52);
          const dz = e.z - human.z;
          const d = Math.hypot(dx, dy, dz);
          if (d < 140) {
            const dot = (dx * ax + dy * ay + dz * az) / Math.max(0.1, d);
            if (dot > bestDot) { bestDot = dot; ax = dx / d; ay = dy / d; az = dz / d; }
          }
        }
        fireWeapon(human, ax, ay, az);
      }
    }

    // Step all combatants (AI bots, physics, cover collision, jump pads, shield regen, GLB gait animation)
    for (const c of combatants) {
      c.fireCd = Math.max(0, c.fireCd - dt);
      c.abilityCd = Math.max(0, c.abilityCd - dt);
      c.cloakTimer = Math.max(0, c.cloakTimer - dt);
      c.hitFlash = Math.max(0, c.hitFlash - dt);
      c.recoilKick = Math.max(0, c.recoilKick - dt * 5.2);

      if (!c.alive) {
        if (c.id === human.id && hoverBike.mounted) hoverBike.mounted = false;
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) spawnCombatant(c);
        continue;
      }

      const prevX = c.id === human.id && !autoMatch ? humanPrevX : c.x;
      const prevZ = c.id === human.id && !autoMatch ? humanPrevZ : c.z;
      if (!c.isHuman) stepBot(c, dt);
      if (!c.isHuman) {
        c.moveSpeed = Math.hypot(c.x - prevX, c.z - prevZ) / Math.max(1e-4, dt);
      }

      // Functional Tethered Jump Pads!
      for (const jp of jumpPads) {
        if (Math.hypot(c.x - jp.x, c.z - jp.z) < 1.9 && c.y <= jp.y + 0.5 && c.vy < 4) {
          c.vy = 14.5;
          particles.burst({ x: jp.x, y: jp.y + 0.4, z: jp.z, count: 14, speedMax: 7, colorStart: 0x38e8ff, colorEnd: 0xffffff, additive: true });
          if (c.id === human.id) audio.playChime(5);
        }
      }

      // Swept anti-tunneling collision against all bunkers, walls, Tether pods, ore carts, pipes, floodlights & barrels!
      const res = collision.resolveSweptCircle(prevX, prevZ, c.x, c.z, 0.64);
      if (res.hit) { c.x = res.x; c.z = res.z; }

      // Solid collision against deployed Engineer Auto-Sentries
      for (const st of sentries) {
        const sdx = c.x - st.x;
        const sdz = c.z - st.z;
        const sd2 = sdx * sdx + sdz * sdz;
        const minS = 1.18;
        if (sd2 < minS * minS && sd2 > 1e-6) {
          const sd = Math.sqrt(sd2);
          c.x = st.x + (sdx / sd) * minS;
          c.z = st.z + (sdz / sd) * minS;
        }
      }

      // Solid separation between combatants so players & bots never walk through each other!
      for (const other of combatants) {
        if (other.id === c.id || !other.alive) continue;
        const cdx = c.x - other.x;
        const cdz = c.z - other.z;
        const cd2 = cdx * cdx + cdz * cdz;
        const minC = 1.12;
        if (cd2 < minC * minC && cd2 > 1e-6) {
          const cd = Math.sqrt(cd2);
          const push = (minC - cd) * 0.5;
          c.x += (cdx / cd) * push;
          c.z += (cdz / cd) * push;
        }
      }
      // Re-clamp against static walls so combatant push never squeezes anyone into a wall!
      const postRes = collision.resolveCircle(c.x, c.z, 0.62);
      if (postRes.hit) { c.x = postRes.x; c.z = postRes.z; }

      // Gravity & terrain/bridge grounding (computed at final resolved XZ!)
      c.vy -= 18.5 * dt;
      c.y += c.vy * dt;
      const gY = surfaceHeight(c.x, c.z);
      const onGround = c.y <= gY + 0.04;
      if (c.y <= gY) { c.y = gY; c.vy = 0; }

      // Passive shield recharge when healthy
      if (c.shield < c.maxShield) c.shield = Math.min(c.maxShield, c.shield + 4.5 * dt);
      c.shieldAura.visible = c.shield > c.maxShield + 5;

      // Optical cloak translucency & hit flash across real GLB materials
      const cloaked = c.cloakTimer > 0;
      const targetOpacity = cloaked ? 0.18 : 1.0;
      for (const fm of c.frameMats) {
        fm.opacity = targetOpacity;
        if (c.hitFlash > 0) {
          fm.emissive.setHex(0xffffff);
          fm.emissiveIntensity = 1.6;
        } else if (fm !== c.visorMat) {
          fm.emissive.setHex(0x000000);
          fm.emissiveIntensity = 0;
        }
      }

      // Hide human's own 3P exo-frame when in First-Person mode so inside of helmet never occludes camera
      c.group.visible = c.alive && !(c.id === human.id && !autoMatch && viewMode === 'first');
      c.group.position.set(c.x, c.y, c.z);
      c.group.rotation.y = c.yaw;

      // Procedural Articulated GLB Exo-Frame Animation (matches Tethered frameanim.ts local -Z forward rig!)
      if (c.joints) {
        const moveDx = c.x - prevX;
        const moveDz = c.z - prevZ;
        const moveDist = Math.hypot(moveDx, moveDz);
        const fwdDot = moveDist > 1e-4 ? (moveDx * Math.sin(c.yaw) + moveDz * Math.cos(c.yaw)) / moveDist : 1;
        const strideSign = fwdDot < -0.25 ? -1 : 1;
        const stride = Math.min(1, c.moveSpeed / 8.0);
        const ph = c.phase;
        const swingAmp = (0.36 + 0.38 * stride) * stride;
        const kneeAmp = (0.55 + 0.50 * stride) * stride;

        let hipL: number;
        let kneeL: number;
        let hipR: number;
        let kneeR: number;
        if (onGround) {
          const phL = strideSign > 0 ? ph : -ph;
          const phR = phL + Math.PI;
          hipL = Math.sin(phL) * swingAmp;
          kneeL = -0.08 - kneeAmp * Math.max(0, Math.cos(phL + 0.4)) - 0.16 * stride * Math.max(0, Math.cos(phL - 2.1));
          hipR = Math.sin(phR) * swingAmp;
          kneeR = -0.08 - kneeAmp * Math.max(0, Math.cos(phR + 0.4)) - 0.16 * stride * Math.max(0, Math.cos(phR - 2.1));
        } else {
          // Airborne tuck (matches Tethered jump pose: front thigh up +X, knees bent back -X)
          hipL = 0.55;
          kneeL = -1.05;
          hipR = -0.22;
          kneeR = -0.6;
        }

        // Pelvis drops slightly to keep stance foot planted without floating
        const reach = (h: number, k: number) => 0.47 * Math.cos(h) + 0.47 * Math.cos(h + k);
        const drop = onGround ? Math.max(0, 0.94 - Math.max(reach(hipL, kneeL), reach(hipR, kneeR))) : 0;
        c.joints.body.position.y = -drop;
        c.joints.body.rotation.y = -Math.sin(ph) * 0.05 * stride * strideSign;
        c.joints.body.rotation.z = -Math.sin(ph) * 0.03 * stride;

        c.joints.hipL.rotation.x = hipL;
        c.joints.hipR.rotation.x = hipR;
        if (c.joints.kneeL) c.joints.kneeL.rotation.x = kneeL;
        if (c.joints.kneeR) c.joints.kneeR.rotation.x = kneeR;

        const chestPitch = onGround ? -0.14 * stride * strideSign : 0.05;
        const counterYaw = Math.sin(ph) * 0.10 * stride * strideSign;
        if (c.joints.chest) {
          c.joints.chest.rotation.x = chestPitch;
          c.joints.chest.rotation.y = counterYaw;
        }

        // Right arm cannon aims FORWARD (+X rotates hanging arm toward local -Z front!)
        const bob = Math.sin(ph * 2) * 0.03 * stride;
        c.joints.armR.rotation.order = 'YXZ';
        c.joints.armR.rotation.set(1.48 + c.pitch * 0.7 - chestPitch + bob + c.recoilKick * 0.22, -counterYaw * 0.8, 0);
        if (c.joints.elbowR) c.joints.elbowR.rotation.x = 0.08 + c.recoilKick * 0.25;

        // Left claw arm braces forward while aiming / pumps slightly while sprinting
        c.joints.armL.rotation.order = 'YXZ';
        c.joints.armL.rotation.set(1.22 + c.pitch * 0.6 - chestPitch - Math.sin(ph) * 0.16 * stride, -counterYaw * 0.5, 0.42);
        if (c.joints.elbowL) c.joints.elbowL.rotation.x = 0.35;

        c.joints.head.rotation.x = c.pitch * 0.55 - chestPitch * 0.6;
        c.joints.head.rotation.y = -counterYaw * 0.6;
      } else {
        c.group.position.y = c.y + Math.abs(Math.sin(c.phase)) * 0.05;
      }
    }

    // Step Engineer Auto-Sentries
    for (let i = sentries.length - 1; i >= 0; i--) {
      const s = sentries[i];
      s.life -= dt;
      s.fireCd = Math.max(0, s.fireCd - dt);
      if (s.life <= 0) { s.group.removeFromParent(); sentries.splice(i, 1); continue; }
      let closest: Combatant | null = null;
      let cd = 32;
      for (const e of combatants) {
        if (!e.alive || e.team === s.team || e.cloakTimer > 0) continue;
        const d = Math.hypot(e.x - s.x, e.z - s.z);
        if (d < cd && !collision.raycast(s.x, s.z, e.x - s.x, e.z - s.z, d - 0.6)) { cd = d; closest = e; }
      }
      if (closest) {
        s.yaw = Math.atan2(closest.x - s.x, closest.z - s.z);
        s.group.rotation.y = s.yaw;
        if (s.fireCd <= 0) {
          s.fireCd = generators.isOffline(s.team) ? 0.58 : 0.26;
          spawnTracer(s.x, s.y + 0.95, s.z, closest.x, closest.y + 1.1, closest.z, s.team === UNION ? 0x38e8ff : 0xff5c6c, 0.12);
          damageCombatant(closest, s.ownerId, 11, 'SENTRY');
        }
      }
    }

    // Step Rockets (Hydra) & Bouncing Arc Mortars
    const targets = getTargets();
    for (let i = activeProjs.length - 1; i >= 0; i--) {
      const ap = activeProjs[i];
      const splash = stepProjectile(ap.sim, dt, surfaceHeight, targets, collision);
      ap.mesh.position.set(ap.sim.x, ap.sim.y, ap.sim.z);
      particles.emit({
        x: ap.sim.x, y: ap.sim.y, z: ap.sim.z,
        vy: 0.4, life: 0.22, sizeStart: 0.18, sizeEnd: 0.04,
        colorStart: ap.sim.weapon.color, colorEnd: 0x64748b, additive: false,
      });
      if (splash) {
        flashes.flash(ap.sim.x, ap.sim.y + 0.6, ap.sim.z, 0xff8a3a, 3.2, 12, 0.38, 'fire');
        decals.spawn({ kind: 'scorch', x: ap.sim.x, y: surfaceHeight(ap.sim.x, ap.sim.z) + 0.03, z: ap.sim.z, width: 3.2, life: 24 });
        debris.spawnExplosion({ x: ap.sim.x, y: ap.sim.y + 0.35, z: ap.sim.z, count: 14, color: 0x626c76, speedMax: 11 });
        particles.burst({
          x: ap.sim.x, y: ap.sim.y + 0.3, z: ap.sim.z,
          count: 26, speedMax: 11, colorStart: ap.sim.weapon.color, colorEnd: 0xff3818, additive: true,
        });
        for (const h of splash) {
          const vic = combatants.find((c) => c.id === h.targetId);
          if (vic) damageCombatant(vic, ap.sim.ownerId, h.damage, ap.sim.weapon.short);
        }
        generators.damageRadius(ap.sim.team as 0 | 1, ap.sim.x, ap.sim.y, ap.sim.z, ap.sim.weapon.splashRadius, ap.sim.weapon.damage);
        ap.mesh.removeFromParent();
        activeProjs.splice(i, 1);
      }
    }

    // Resupply Crates (restores all 8 weapon ammo + HP + Shield!)
    for (const cr of crates) {
      if (cr.respawn > 0) {
        cr.respawn -= dt;
        cr.mesh.visible = cr.respawn <= 0;
        continue;
      }
      cr.mesh.rotation.y += dt * 2.2;
      for (const c of combatants) {
        if (!c.alive) continue;
        if (Math.hypot(c.x - cr.x, c.z - cr.z) < 2.2) {
          cr.respawn = 16;
          cr.mesh.visible = false;
          c.hp = Math.min(100, c.hp + 45);
          c.shield = Math.max(c.shield, c.maxShield);
          c.ammo = ARSENAL.map((w) => w.maxAmmo);
          if (c.id === human.id) { audio.playChime(3); showToast('📦 RESUPPLIED: Full Ammo (All 8 Weapons) + Meds!'); }
          break;
        }
      }
    }

    // Domination Capture Nodes (A, B, C) & Ticket Bleed
    let unionNodes = 0;
    let compNodes = 0;
    for (let i = 0; i < captureNodes.length; i++) {
      const n = captureNodes[i];
      let uIn = 0;
      let cIn = 0;
      for (const c of combatants) {
        if (!c.alive) continue;
        if (Math.hypot(c.x - n.x, c.z - n.z) < 5.5) {
          if (c.team === UNION) uIn++;
          else cIn++;
        }
      }
      const delta = (uIn - cIn) * 0.22 * dt;
      if (delta !== 0) {
        n.progress = THREE.MathUtils.clamp(n.progress + delta, -1, 1);
        const prev = n.owner;
        if (n.progress >= 0.99) n.owner = UNION;
        else if (n.progress <= -0.99) n.owner = COMPANY;
        if (n.owner !== prev && n.owner !== -1) {
          showToast(`${n.owner === UNION ? 'UNION' : 'COMPANY'} captured Node ${n.label} (${n.name})!`);
        }
      }
      const col = n.owner === UNION ? 0x38e8ff : n.owner === COMPANY ? 0xff5c6c : 0x94a3b8;
      n.ringMat.color.setHex(col);
      n.ringMat.emissive.setHex(col);
      n.beamMat.color.setHex(col);
      nodeBadgeEls[i].className = `node-badge${n.owner === UNION ? ' u' : n.owner === COMPANY ? ' c' : ''}`;
      if (n.owner === UNION) unionNodes++;
      else if (n.owner === COMPANY) compNodes++;
    }
    ticketDrainAccum += dt;
    if (ticketDrainAccum >= 1.2) {
      ticketDrainAccum = 0;
      if (unionNodes > compNodes) tickets[COMPANY] = Math.max(0, tickets[COMPANY] - (unionNodes - compNodes));
      else if (compNodes > unionNodes) tickets[UNION] = Math.max(0, tickets[UNION] - (compNodes - unionNodes));
      checkVictory();
    }
    hoverBike.update(dt, simTime, snap.moveX, snap.moveY, camYaw);
    generators.update(dt, simTime, camera.position.x, camera.position.z);
  },
  onRender(dt, alpha, emaMs) {
    // Render-interpolate every combatant between its last two fixed-step poses
    for (const c of combatants) {
      if (!c.group.visible) continue;
      c.group.position.set(
        c.prevX + (c.x - c.prevX) * alpha,
        c.prevY + (c.y - c.prevY) * alpha + (c.joints ? 0 : Math.abs(Math.sin(c.phase)) * 0.05),
        c.prevZ + (c.z - c.prevZ) * alpha,
      );
      c.group.rotation.y = lerpAngle(c.prevYaw, c.yaw, alpha);
    }
    const humanRenderPos = renderPosScratch.set(
      human.prevX + (human.x - human.prevX) * alpha,
      human.prevY + (human.y - human.prevY) * alpha,
      human.prevZ + (human.z - human.prevZ) * alpha,
    );

    // Fade tracer beams
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.line.visible = false;
        tracerFree.push(tr.line);
        tracers.splice(i, 1);
      } else {
        (tr.line.material as THREE.LineBasicMaterial).opacity = tr.life / tr.maxLife;
      }
    }

    // Camera follow: First-Person FPS (with 8 GLB viewmodels), 3rd-Person tactical, or Auto Match Spectate!
    const inFirstPerson = !autoMatch && viewMode === 'first' && human.alive;
    if (autoMatch) {
      vmRig.update({ dt, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: false });
      spectateSwitchT -= dt;
      if (spectateSwitchT <= 0 || !combatants[spectateIdx]?.alive) {
        spectateSwitchT = 7.5;
        const aliveList = combatants.filter((c) => c.alive);
        if (aliveList.length > 0) spectateIdx = aliveList[Math.floor(simTime * 0.7) % aliveList.length].id;
      }
      const focus = combatants[spectateIdx] ?? human;
      const fx = focus.prevX + (focus.x - focus.prevX) * alpha;
      const fy = focus.prevY + (focus.y - focus.prevY) * alpha;
      const fz = focus.prevZ + (focus.z - focus.prevZ) * alpha;
      const orbYaw = focus.yaw + Math.PI + Math.sin(simTime * 0.35) * 0.45;
      const desired = new THREE.Vector3(
        fx + Math.sin(orbYaw) * 9.5,
        fy + 4.8,
        fz + Math.cos(orbYaw) * 9.5,
      );
      camera.position.lerp(desired, Math.min(1, dt * 5));
      camera.lookAt(fx, fy + 1.4, fz);
    } else if (inFirstPerson) {
      camRig.mode = 'firstPerson';
      camRig.yaw = camYaw;
      camRig.pitch = camPitch;
      camRig.update(
        dt,
        {
          position: humanRenderPos,
          yaw: camYaw,
          speed: human.moveSpeed,
          eyeHeight: 1.60,
          ads: adsActive ? 1 : 0,
        },
        0,
        0,
        0,
      );
      const onGround = human.y <= surfaceHeight(human.x, human.z) + 0.08;
      vmRig.update({
        dt,
        moveSpeed: human.moveSpeed,
        onGround,
        ads: adsActive,
        lookDeltaX: lastLookX,
        lookDeltaY: lastLookY,
        visible: true,
      });
    } else {
      vmRig.update({ dt, moveSpeed: 0, onGround: true, ads: false, lookDeltaX: 0, lookDeltaY: 0, visible: false });
      if (Math.abs(camera.fov - 64) > 0.1) {
        camera.fov += (64 - camera.fov) * Math.min(1, dt * 8);
        camera.updateProjectionMatrix();
      }
      const dist = 6.2;
      const horiz = Math.cos(camPitch) * dist;
      const vert = Math.sin(camPitch) * dist;
      const hp = humanRenderPos;
      const cx = hp.x + Math.sin(camYaw) * horiz + Math.cos(camYaw) * 0.85;
      const cz = hp.z + Math.cos(camYaw) * horiz - Math.sin(camYaw) * 0.85;
      const cy = Math.max(surfaceHeight(cx, cz) + 0.7, hp.y + 2.1 + vert);
      camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 14));
      camera.lookAt(hp.x - Math.sin(camYaw) * 14, hp.y + 1.4 - Math.sin(camPitch) * 6, hp.z - Math.cos(camYaw) * 14);
    }

    for (let i = 0; i < activeProjs.length; i++) {
      const pm = activeProjs[i].mesh.position;
      flashes.addFrameLight(pm.x, pm.y, pm.z, activeProjs[i].sim.weapon.color, 1.1, 5, 'fire', i + 1);
    }
    flashes.update(camera, dt, simTime);
    sky.rain = weather.rainIntensity;
    sky.cloudCoverage = THREE.MathUtils.lerp(0.24, 0.85, weather.rainIntensity);
    sky.update(camera.position, dt);
    floodlights.update(sky.sunDir.y);
    // Fixed daytime exposure (the original look); lifted at dusk/night so the floodlit basin stays playable.
    pipeline.renderer.toneMappingExposure = Number(pipeline.settings.exposure ?? EXPOSURE) * (1 + 0.8 * floodlights.level + 1.6 * sky.night) * (1 - 0.2 * weather.rainIntensity);
    water.update(simTime, 0.8, sky.sunDir, sky.sunColor, sky.skyZenith, sky.skyHorizon, sky.fog, weather.rainIntensity);
    particles.update(dt, 1.0, 0.3);
    decals.update(dt);
    weather.update(dt, camera.position, 2.0, 0.6);
    terrain.setWetness(weather.wetness);
    pipeline.render(dt);
    frames++;
    profiler.recordFrame(emaMs);
    debugDiag.recordFrame(dt, emaMs);

    // Draw Tactical Radar
    radarCtx.clearRect(0, 0, radarSize, radarSize);
    const mapX = (wx: number) => ((wx + 88) / 176) * radarSize;
    const mapZ = (wz: number) => ((wz + 58) / 116) * radarSize;
    // Tailings river strip
    radarCtx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    radarCtx.fillRect(radarSize * 0.45, 0, radarSize * 0.1, radarSize);
    // Capture nodes
    for (const n of captureNodes) {
      radarCtx.strokeStyle = n.owner === UNION ? '#38e8ff' : n.owner === COMPANY ? '#ff5c6c' : '#94a3b8';
      radarCtx.lineWidth = 2;
      radarCtx.beginPath();
      radarCtx.arc(mapX(n.x), mapZ(n.z), 6, 0, Math.PI * 2);
      radarCtx.stroke();
    }
    // Squad combatants
    for (const c of combatants) {
      if (!c.alive || (c.team === COMPANY && c.cloakTimer > 0)) continue;
      radarCtx.fillStyle = c.id === human.id ? '#ffffff' : c.team === UNION ? '#38e8ff' : '#ff5c6c';
      radarCtx.beginPath();
      radarCtx.arc(mapX(c.x), mapZ(c.z), c.id === human.id ? 4 : 2.8, 0, Math.PI * 2);
      radarCtx.fill();
    }

    crosshairEl.classList.toggle('hit', hitFlashT > 0);
    crosshairEl.classList.toggle('ads', adsActive);
    hudTimer += dt;
    if (hudTimer > 0.14) {
      hudTimer = 0;
      const st = pipeline.stats;
      const fps = `${(1000 / Math.max(1, emaMs)).toFixed(0)} fps`;
      miniFpsEl.textContent = `${fps} · ${human.kills}K/${human.deaths}D`;
      statsEl.textContent = `${fps} · ${emaMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(0)}k tris · ${glbLoadedCount} GLBs`;
      scUnionEl.textContent = `${tickets[UNION]}`;
      scCompEl.textContent = `${tickets[COMPANY]}`;
      const viewActor = autoMatch ? (combatants[spectateIdx] ?? human) : human;
      hpBarEl.style.width = `${Math.max(0, viewActor.hp)}%`;
      shBarEl.style.width = `${Math.min(100, (viewActor.shield / Math.max(1, viewActor.maxShield)) * 100)}%`;
      const w = ARSENAL[viewActor.weaponSlot];
      const ammoStr = w.kind === 'melee' || w.id === 'pistol' ? '∞' : `${viewActor.ammo[w.slot]}`;
      wpnActiveEl.textContent = `${w.short} ${ammoStr}`;
      abilityLblEl.textContent = viewActor.abilityCd > 0 ? `[F] ${viewActor.abilityCd.toFixed(0)}s` : `[F] ${viewActor.role.abilityName}`;
    }
  },
});
loop.start();

/** Automation / debug hooks (smoke test, screenshots). Render-side only: never touches the simulation RNG. */
(globalThis as { __fresnel?: unknown }).__fresnel = {
  stats: () => ({ backend: pipeline.backendName, frames, tier: pipeline.tier, glbs: glbLoadedCount, ...pipeline.stats }),
  /** Aim the player's camera (yaw/pitch in radians; yaw -π/2 faces east into the basin). */
  setLook: (yaw: number, pitch = 0) => { camYaw = yaw; camPitch = pitch; },
  setHour,
  pipeline,
  sky,
  floodlights,
};

Object.assign(window, {
  tetherDemo: {
    scene, camera, camRig, vmRig, assets, assetsReady, pipeline, sky, terrain, water, collision, combatants, captureNodes, sentries, touchPad, debugDiag,
    selectWeapon,
    setViewMode,
    triggerRoleAbility: () => triggerRoleAbility(human),
    setMenuOpen,
    setAutoMatch,
    resetMatch,
    get glbLoadedCount() { return glbLoadedCount; },
  },
});
