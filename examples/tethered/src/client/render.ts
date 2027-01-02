// three.js view of a World. Reads sim state and per-tick events; never changes the sim.

import * as THREE from 'three/webgpu';
import { attribute, cos, positionLocal, sin, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameMap, MapBox } from '../sim/map.ts';
import { boxDist, OBJECTIVES } from '../sim/assault.ts';
import { lerp } from '../sim/math.ts';
import { ADS, PISTOL, T, THROW, W, WEAPONS } from '../sim/weapons.ts';
import { ROLE_TUNING, usesDuplex } from '../sim/roles.ts';
import { CROUCH_HEIGHT, HEIGHT } from '../sim/physics.ts';
import type { GameEvent, Player, World } from '../sim/world.ts';
import { dressMap } from '../kit/dress.ts';
import { art, artReady, loadArt, mapKit, materialsNamed, type ArtName } from './assets.ts';
import { traversalWeight, animateFrame, animFire, animHit, animReset, newAnim, ViewSway } from './frameanim.ts';
import { buildFrame, buildPickup, buildThrowable, buildViewGauntlets, buildViewWeapons, PICKUP_GLOW, TEAM_COLORS, tintViewGauntlets, type FrameModel, type ViewGauntlets, type ViewWeapon } from './models.ts';
import { concrete, container, grating, hazard, softDot, steelPanels } from './textures.ts';
import { heightAt, terrainMax, type Terrain } from '../sim/terrain.ts';
import { GamePipeline, GameSky } from '../../../../src/webgpu';
import { yieldToPaint } from '../../../../src/core/loadProgress';
import { agxGradeNode, createAgxGradeUniforms, type AgxGradeTuning, type AgxGradeUniforms } from '../../../../src/webgpu/grade/agxGrade.ts';
import { addClusteredLighting, ClusteredLightManager, type ClusteredLightHandle } from '../../../../src/webgpu/lighting/clusteredLights.ts';
import { DecalSystem } from '../../../../src/vfx/decals.ts';
import { createShieldMaterial } from '../../../../src/vfx/shieldDome.ts';
import { WeatherSystem } from '../../../../src/vfx/weather.ts';
import { applyBayWeatherAfterSky, type BayWeatherState } from '../../../../src/experimental/bayWeather.ts';
import { HDR, Shockwaves, Sparks } from './fx.ts';
import { BreakShapes, breaksOn } from './breakShapes.ts';
import { RoleFx } from './rolefx.ts';
import { HOVER, VehicleFx } from './vehiclefx.ts';
import { TetherDmsRagdollPool } from './dmsRagdoll.ts';
import { muzzleOf, tuningOf } from '../sim/vehicles.ts';
import { gantries, freighter, patrol, servicePlates } from './gantry';
import { CombatFeel, stoneImpact } from './combatFeel.ts';
import type { TetherFeel } from './gameFeel.ts';
import { OrbitalBackdrop, type SceneMood } from './orbit.ts';
import { Skyline } from './sky.ts';
import { ShutterField, riftLanes } from './shutters.ts';
import { RelayBeacon } from './relayBeacon.ts';
import { FloodlightShafts } from './floodlights.ts';
import { createSlagMaterial, createTerrainMaterial, getArmorPbrMaps } from './materials.ts';
import type { TetherArenaMaterials, TetherEndFilmCamera, TetherNextEffects } from './nextEngine.ts';

type NextEngineModule = typeof import('./nextEngine.ts');

function isTetherNextQuery(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('next') === '1';
}

export interface ViewSpec {
  /** 'first': through a frame's eyes. 'chase': behind a frame. 'orbit': slow fly-around (menus). 'free': dev free camera at `pos`. */
  mode: 'first' | 'chase' | 'orbit' | 'free';
  id: number;
  yaw: number;
  pitch: number;
  pos?: { x: number; y: number; z: number };
}

interface Particle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  r: number;
  g: number;
  b: number;
  life: number;
  max: number;
  s0: number;
  s1: number;
  gravity: number;
  drag: number;
  alpha: number;
  additive: boolean;
}

const MAX_PARTICLES = 600;

interface Beam {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
}

interface Casing {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  life: number;
  floor: number;
  color: number;
}

interface Debris {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  life: number;
  floor: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

const MOOD_GRADE: Record<SceneMood, Partial<AgxGradeTuning>> = {
  twilight: { exposure: 0.96, contrast: 1.12, saturation: 1.02, darkSaturation: 0.92, violetShadows: 0.55, roseHighlights: 0.14, pinkMids: 0.02 },
  dust: { exposure: 0.98, contrast: 1.10, saturation: 0.98, darkSaturation: 0.90, violetShadows: 0.15, roseHighlights: 0.22, pinkMids: 0.03 },
  storm: { exposure: 1.14, contrast: 1.10, saturation: 1.00, darkSaturation: 0.90, violetShadows: 0.50, roseHighlights: 0.06, pinkMids: 0.02 },
};

const NIGHT_GRADE: Partial<AgxGradeTuning> = {
  exposure: 1.02, contrast: 1.14, saturation: 1.06, darkSaturation: 0.90, violetShadows: 0.60, roseHighlights: 0.08, pinkMids: 0.01,
};

const NIGHT_STORM_GRADE: Partial<AgxGradeTuning> = {
  exposure: 1.16, contrast: 1.07, saturation: 1.04, darkSaturation: 0.90, violetShadows: 0.48, roseHighlights: 0.06, pinkMids: 0.01,
};

const MOOD_ENV: Record<SceneMood, { fog: number; fogMul: number; hemiSky: number; hemiGround: number; hemiInt: number; sun: number; sunInt: number; shaft: number; shaftLevel: number }> = {
  twilight: { fog: 0x3b536b, fogMul: 0.34, hemiSky: 0x7aa8d9, hemiGround: 0x3e3c45, hemiInt: 1.02, sun: 0xffd0a6, sunInt: 1.18, shaft: 0xffd79c, shaftLevel: 0.65 },
  dust: { fog: 0x70543e, fogMul: 0.58, hemiSky: 0xc29e7e, hemiGround: 0x3d3026, hemiInt: 1.04, sun: 0xffbe88, sunInt: 1.24, shaft: 0xffc88f, shaftLevel: 0.72 },
  storm: { fog: 0x2f4358, fogMul: 0.68, hemiSky: 0x7096bd, hemiGround: 0x2c3642, hemiInt: 1.15, sun: 0xaac8e8, sunInt: 0.88, shaft: 0xc8e4ff, shaftLevel: 0.92 },
};

const NIGHT_ENV: Record<SceneMood, { fog: number; fogMul: number; hemiSky: number; hemiGround: number; hemiInt: number; sun: number; sunInt: number; shaft: number; shaftLevel: number }> = {
  twilight: { fog: 0x0e1926, fogMul: 0.48, hemiSky: 0x456b96, hemiGround: 0x161c26, hemiInt: 0.44, sun: 0x8eb8e8, sunInt: 0.40, shaft: 0xffcf8f, shaftLevel: 0.92 },
  dust: { fog: 0x1c1714, fogMul: 0.62, hemiSky: 0x5c4f46, hemiGround: 0x171412, hemiInt: 0.46, sun: 0xb0967f, sunInt: 0.42, shaft: 0xffc07a, shaftLevel: 0.95 },
  storm: { fog: 0x1b2b3d, fogMul: 0.65, hemiSky: 0x6288ad, hemiGround: 0x2c384a, hemiInt: 0.86, sun: 0xa4c8eb, sunInt: 0.62, shaft: 0xc2e0ff, shaftLevel: 1.05 },
};

function parseSceneMood(): SceneMood {
  if (typeof location === 'undefined') return 'twilight';
  const raw = new URLSearchParams(location.search).get('mood');
  return raw === 'dust' || raw === 'storm' ? raw : 'twilight';
}

const MAX_VEHICLE_LIGHTS = 8;
const FLASH_POOL_SIZE = 16;

const tmpV = new THREE.Vector3();
const tmpP1 = new THREE.Vector3();
const tmpP2 = new THREE.Vector3();
const tmpUp = new THREE.Vector3(0, 1, 0);
const tmpZero = new THREE.Vector3();

/** Smoothstep on the sim's linear ADS blend. */
const easeAds = (t: number): number => t * t * (3 - 2 * t);

/** Current view magnification from aiming down sights (1 = hip). */
function adsZoom(p: Player): number {
  const z = (ADS as Record<string, unknown>)[WEAPONS[p.weapon].id] as { zoom?: number } | undefined;
  return lerp(1, z?.zoom ?? 1, easeAds(p.ads));
}

/** Phones/tablets: go a bit easier on the GPU. */
const TOUCH = typeof matchMedia !== 'undefined' && !matchMedia('(pointer: fine)').matches;

import { QUALITIES, type Quality } from './qualities.ts';
export type { Quality };
void QUALITIES;

/** Wait at most this long for the art before preparing the arena with its stand-ins, ms. */
const ART_WAIT = 6000;
/** How long the first menu waits for the models, to build the shaders once instead of twice (ms). */
const ART_FIRST = 1500;

export class Renderer {
  readonly pipeline: GamePipeline;
  readonly sky: GameSky;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Compatibility shim returning Fresnel's WebGPURenderer (runs WebGPU with automatic WebGL 2 fallback). */
  get gl(): GamePipeline['renderer'] {
    return this.pipeline.renderer;
  }
  private world: World;
  private frames: FrameModel[] = [];
  /** Map meshes, dressing and pickups: rebuilt once when the GLB art arrives. */
  private levelObjs: THREE.Object3D[] = [];
  /** Persistent root registered once with `pipeline.hideFromPrePass` so map switches never rebuild shaders. */
  private readonly prePassHidden = new THREE.Group();
  /** Clustered lighting shared across map architecture, terrain, lamps, relay, vehicles & flashes. */
  readonly clustered: ClusteredLightManager;
  private readonly gradeUniforms: AgxGradeUniforms;
  private readonly mood: SceneMood;
  private readonly uTime = uniform(0);
  private readonly slagMat: THREE.MeshStandardNodeMaterial;
  private slagPits: { x0: number; x1: number; y: number; z0: number; z1: number }[] = [];
  private mapLights: ClusteredLightHandle[] = [];
  private slagLights: ClusteredLightHandle[] = [];
  private relayLight: ClusteredLightHandle | null = null;
  private vehicleLights = new Map<number, { head: ClusteredLightHandle; brake: ClusteredLightHandle }>();
  private floodlights: FloodlightShafts;
  /** Attack/defend props that change with the match state (built with the level). */
  private objs: {
    gates: { mesh: THREE.InstancedMesh; base: THREE.Matrix4[] } | null;
    cores: { stage: number; mesh: THREE.Mesh; light: ClusteredLightHandle | null; c: THREE.Vector3 }[];
    screens: { stage: number; mesh: THREE.Mesh }[];
    ring: THREE.Mesh | null;
    /** Base systems (Assault.systems order): a status light per tube / turret, the turret's gun head. */
    systems: { light: THREE.MeshStandardMaterial; head: THREE.Group | null; c: THREE.Vector3 }[];
  } = { gates: null, cores: [], screens: [], ring: null, systems: [] };
  /** Team whose colours dress each end of an attack/defend map (rebuilt when sides swap). */
  private dressedFor = -1;
  /** Jump-pad glow materials (pulsed). */
  private padGlows: THREE.MeshStandardMaterial[] = [];
  private pickupRings: { mesh: THREE.InstancedMesh; glow: THREE.InstancedBufferAttribute; avail: boolean[]; hex: number[] } | null = null;
  private pickupMerged: { onAttr: THREE.BufferAttribute; ranges: Map<number, [number, number]> }[] = [];
  private readonly pickupTmpCol = new THREE.Color();
  private projMeshes = new Map<number, THREE.Object3D>();
  /** Finished projectiles by kind, and mines, for the next one: the renderer keeps every object it has drawn. */
  private freeProjectiles = new Map<string, THREE.Object3D[]>();
  private freeMines: { root: THREE.Object3D; light: THREE.MeshStandardMaterial | null; laser: THREE.Mesh | null }[] = [];
  /** Planted Tripmines (laser = the wire's beam, or null in proximity mode). */
  private mineMeshes = new Map<number, { root: THREE.Object3D; light: THREE.MeshStandardMaterial | null; laser: THREE.Mesh | null }>();
  /** Phase 4: destructible squad spawn beacons, falling drop-pod shells, and Engineer repair beams. */
  private beaconMeshes = new Map<number, THREE.Group>();
  private spareBeacons: THREE.Group[] = [];
  private dropPodMeshes = new Map<number, THREE.Group>();
  private repairBeams = new Map<number, THREE.Mesh>();
  private liveBeacons = new Set<number>();
  private livePods = new Set<number>();
  private liveRepairs = new Set<number>();
  private shellGeo = new THREE.ConeGeometry(0.11, 0.52, 10);
  private shellMat = new THREE.MeshStandardMaterial({ color: 0xffc66e, emissive: 0xff6e18, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.3 });
  private repairBeamMat = new THREE.MeshBasicMaterial({ color: 0x3ef2b0, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
  // Shared beacon & orbital drop-pod geometries/materials (eliminates per-spawn geometry leak across matches).
  private beaconBaseGeo = new THREE.CylinderGeometry(0.18, 0.44, 0.34, 6);
  private beaconSpireGeo = new THREE.CylinderGeometry(0.05, 0.09, 1.35, 8);
  private beaconRingGeo = new THREE.TorusGeometry(0.75, 0.03, 6, 20);
  private beaconBaseMat = new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.7, roughness: 0.4 });
  private podShellGeo = new THREE.CylinderGeometry(0.65, 1.05, 2.5, 8);
  private podNoseGeo = new THREE.ConeGeometry(1.05, 0.75, 8);
  private podShellMat = new THREE.MeshStandardMaterial({ color: 0x30363e, metalness: 0.72, roughness: 0.36 });
  private podNoseMat = new THREE.MeshStandardMaterial({ color: 0x1a1410, emissive: 0xff7020, emissiveIntensity: 3.4 });
  private prewarmFX = new THREE.Group();
  private prewarmSpriteMats: THREE.SpriteMaterial[] = [];
  private prewarmBeaconMats: THREE.Material[] = [];
  private prewarmGeos: THREE.BufferGeometry[] = [];
  private frameTeam: number[] = [];
  /** Haze clouds: a clump of soft sprites each. */
  private cloudMeshes = new Map<number, { group: THREE.Group; puffs: THREE.Sprite[] }>();
  /** First person: the grenade in hand while cooking (rebuilt when the kind changes). */
  private vmNade: { kind: number; root: THREE.Object3D; light: THREE.MeshStandardMaterial | null } | null = null;
  private vmNades = new Map<number, { kind: number; root: THREE.Object3D; light: THREE.MeshStandardMaterial | null }>();
  private particles: Particle[] = [];
  private freeParticles: Particle[] = [];
  private normalParticles!: THREE.InstancedMesh;
  private normalParticleRgba!: THREE.InstancedBufferAttribute;
  private addParticles!: THREE.InstancedMesh;
  private addParticleRgba!: THREE.InstancedBufferAttribute;
  private readonly partMat4 = new THREE.Matrix4();
  private readonly partScale = new THREE.Vector3();
  private readonly partColor = new THREE.Color();
  private beams: Beam[] = [];
  private debris: Debris[] = [];
  private debrisMesh: THREE.InstancedMesh;
  private readonly debrisCap: number;
  private readonly debrisDummy = new THREE.Object3D();
  private readonly debrisColor = new THREE.Color();
  private flashLights: { light: ClusteredLightHandle; life: number; max: number; peak: number }[] = [];
  private prevShield: number[] = [];
  private dot = softDot();
  // Shared geometries & materials for dynamic FX (zero per-shot/per-kill GPU leaks).
  private unitBox = new THREE.BoxGeometry(1, 1, 1);
  private pickupRingGeo = new THREE.CylinderGeometry(0.65, 0.7, 0.08, 20);
  private rocketGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.45, 8);
  private rocketMat = new THREE.MeshStandardMaterial({ color: 0x8a8d90, metalness: 0.7, roughness: 0.4 });
  private rocketGlowMat = new THREE.SpriteMaterial({ map: this.dot, color: 0xffb050, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  private empGeo = new THREE.SphereGeometry(0.1, 10, 8);
  private empMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x6fb8ff, emissiveIntensity: 2 });
  private empGlowMat = new THREE.SpriteMaterial({ map: this.dot, color: 0x6fb8ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  private mortarGeo = new THREE.IcosahedronGeometry(0.1, 0);
  private stickyGeo = new THREE.IcosahedronGeometry(0.12, 0);
  private mortarMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x3aa0ff, emissiveIntensity: 2 });
  private stickyMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x3aa0ff, emissiveIntensity: 1.2 });
  private mortarGlowMat = new THREE.SpriteMaterial({ map: this.dot, color: 0x3aa0ff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  private liveProj = new Set<number>();
  private liveMines = new Set<number>();
  private liveClouds = new Set<number>();
  private viewWeapons: ViewWeapon[];
  private vmRoot = new THREE.Group();
  private gauntlets: ViewGauntlets;
  private muzzleFlash: THREE.Group;
  private muzzleCore: THREE.Sprite;
  private muzzleStarMat: THREE.MeshBasicMaterial;
  private muzzleT = 0;
  private casingMesh: THREE.InstancedMesh;
  private casings: Casing[] = [];
  private casingCap: number;
  private readonly casingDummy = new THREE.Object3D();
  private readonly casingColor = new THREE.Color();
  private hitPunchT = 0;
  private hitPunchAmt = 0;
  private readonly combat = new CombatFeel();
  /** Opt-in local presentation-only Game Feel helper (`?feel=1` or per-trick flags; strictly OFF by default). */
  feel: TetherFeel | null = null;
  private combatView = -1;
  combatMotion = 1;
  private swingT = 9;
  private swingAlt = false;
  private swingSide = 1;
  private bobPhase = 0;
  private shake = 0;
  private landDip = 0;
  private slideLean = 0;
  private eyeH = HEIGHT - 0.2;
  private time = 0;
  private orbitA = 0;
  private chaseYaw = 0;
  private chasePitch = 0;
  private chaseInit = false;
  private chaseId = -1;
  private lastWeapon = -1;
  private readonly sway = new ViewSway();
  private spineBlink = 0;
  /** Killcam: zoom towards the killer while the link is severed (0..1). */
  private killZoom = 0;
  /** Motion blur strength 0 (off) … 1 (menu setting; needs Medium or High graphics). */
  private blur = 0;
  private bayWeather: BayWeatherState | null = null;
  private stormRain: WeatherSystem | null = null;
  readonly nextEnabled: boolean;
  private nextMaterials: TetherArenaMaterials | null = null;
  private nextEffects: TetherNextEffects | null = null;
  private nextFilmCam: TetherEndFilmCamera | null = null;
  private nextBaseExposure = 1.0;
  private currentQuality: Quality = 'high';
  private disposed = false;
  private decals: DecalSystem;
  private sparks: Sparks;
  private waves: Shockwaves;
  private roleFx: RoleFx;
  private vehicleFx: VehicleFx;
  private breakShapes: BreakShapes | null = null;
  private ragdolls: TetherDmsRagdollPool;
  /** The chase camera's distance behind a vehicle (eased in when a wall is close). */
  private rideCamD = 6;
  private tug?: ReturnType<typeof freighter>;
  private orbit: OrbitalBackdrop | null = null;
  private skyline: Skyline | null = null;
  private beacon?: RelayBeacon;
  private shutters?: ShutterField;
  private size = { w: 1280, h: 720 };
  fov = 75;
  /** Look-speed scale for the current ADS zoom (1 at the hip; main.ts hands it to the input). */
  aimScale = 1;

  /** Create a Fresnel WebGPU/TSL Renderer (automatic WebGL 2 fallback) bound to `canvas`. */
  static async create(
    canvas: HTMLCanvasElement,
    world: World,
    onLost?: (why: string) => void,
    opts?: { embedded?: boolean; motionBlur?: number },
  ): Promise<Renderer> {
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 900);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    const bay = new URLSearchParams(location.search).get('bay') === '1';
    const mood = parseSceneMood();
    const isNight = !!world.map.look?.night;
    const gradeUniforms = createAgxGradeUniforms(isNight ? (mood === 'storm' ? NIGHT_STORM_GRADE : NIGHT_GRADE) : MOOD_GRADE[mood]);
    const pipeline = await GamePipeline.create(scene, camera, {
      renderer: { rendererParams: { canvas, antialias: false }, recoveryKey: 'tether.gpuRecovered' },
      container: null,
      autoResize: !opts?.embedded,
      asyncApply: true,
      bloomStrength: 0.28,
      toneMapNode: (hdr) => { const g = agxGradeNode(hdr, gradeUniforms); return vec4(g.rgb.max(0).pow(2.2), g.a); },
      // A hand-lit refinery skyline and camera-relative orbit replace terrestrial aerial perspective.
      settings: bay ? { lens: false } : {
        lens: false, fog: false, froxelFog: false, farFog: false, volumetric: false, godrays: false, flare: false,
        localTonemap: 'off', autoExposure: false, exposure: 1.04,
      },
      maxPixelRatioByTier: { phone: 1.15, low: 1.25, medium: 1.5, high: 1.75, ultra: 2 },
      exposure: 1.05,
      onLost,
      onFatal: (m) => {
        // The game says what happened itself, and starts the renderer again.
        if (onLost) return console.error(m);
        document.body.insertAdjacentHTML(
          'beforeend',
          `<pre style="position:fixed;inset:auto 10px 10px 10px;z-index:999;color:#fca5a5;background:#0f172ae6;padding:8px 12px;border-radius:6px;white-space:pre-wrap;font-size:11px">${m}</pre>`,
        );
      },
    });
    const isPhone = pipeline.tier === 'phone';
    const env = (isNight ? NIGHT_ENV : MOOD_ENV)[mood];
    const sky = new GameSky(scene, pipeline, {
      hour: bay ? 16.85 : mood === 'storm' ? 18.4 : 17.2,
      clouds: bay && !isPhone,
      autoExposure: bay,
      cloudCoverage: mood === 'storm' ? 0.78 : 0.36,
      shadowMapSize: isPhone ? 0 : pipeline.tier === 'high' || pipeline.tier === 'ultra' ? 2048 : 1024,
    });
    sky.sunIntensity = bay ? 1.15 : env.sunInt;
    sky.hemiIntensity = bay ? 1.25 : env.hemiInt;
    sky.envIntensity = bay ? 1.1 : isNight ? (mood === 'storm' ? 0.48 : 0.28) : mood === 'storm' ? 0.68 : 0.72;
    sky.atmosphere.skyMesh.visible = bay;
    // Load GLB art & match viewport size before prewarming so GamePipeline compiles the final
    // materials & exact swapchain dimensions once (prevents the post-boot "Applying graphics settings…" stall).
    // Only as long as a quick connection needs: on a slow one the menu is up first, and prepare() takes the models in later.
    if (!artReady()) await Promise.race([loadArt(), new Promise((r) => setTimeout(r, ART_FIRST))]);
    const nextMod = isTetherNextQuery() ? await import('./nextEngine.ts') : null;
    const renderer = new Renderer(pipeline, sky, scene, camera, world, gradeUniforms, mood, nextMod);
    const vw = canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const vh = canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
    renderer.resize(Math.max(1, vw), Math.max(1, vh));
    // Apply initial motionBlur before prewarm so high/ultra compile velocity MRT + motion blur once at boot (never mid-match).
    if (opts?.motionBlur) renderer.setMotionBlur(opts.motionBlur);
    // Register viewmodels, both team bot frames, projectiles, sprites, cloak, and Phase 4 props so play never stalls compiling.
    const prewarmList: THREE.Object3D[] = [
      renderer.casingMesh,
      renderer.debrisMesh,
      renderer.decals.mesh,
      renderer.floodlights.group,
      renderer.floodlights.fixtureGroup,
      renderer.gauntlets.group,
      renderer.muzzleFlash,
      renderer.normalParticles,
      renderer.addParticles,
      renderer.prewarmFX,
      ...(renderer.nextEffects ? renderer.nextEffects.prewarmObjects : []),
      ...renderer.viewWeapons.map((v) => v.group),
    ];
    for (const team of [0, 1]) {
      const idx = renderer.world.players.findIndex((p) => p.team === team);
      if (idx >= 0 && renderer.frames[idx]) prewarmList.push(renderer.frames[idx].root);
    }
    renderer.pipeline.registerPrewarm(...prewarmList);
    if (!renderer.pipeline.failed) {
      try {
        await renderer.sky.prepareEnvironment(yieldToPaint);
        await renderer.pipeline.prewarm({ sliceMs: 60 });
        renderer.nextEffects?.warmCompute(renderer.pipeline.renderer);
      } catch (err) {
        console.warn('[tether] prewarm skipped:', err);
      }
    }
    return renderer;
  }

  private constructor(
    pipeline: GamePipeline,
    sky: GameSky,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    world: World,
    gradeUniforms: AgxGradeUniforms,
    mood: SceneMood,
    nextMod: NextEngineModule | null = null,
  ) {
    this.pipeline = pipeline;
    this.sky = sky;
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.gradeUniforms = gradeUniforms;
    this.mood = mood;
    this.nextEnabled = nextMod !== null;
    this.currentQuality = pipeline.tier === 'phone' || pipeline.tier === 'low' ? 'low' : pipeline.tier === 'medium' ? 'medium' : 'high';
    if (nextMod) {
      this.nextMaterials = new nextMod.TetherArenaMaterials(mood, !!world.map.look?.night);
      this.nextEffects = new nextMod.TetherNextEffects(scene, pipeline.info.isWebGPU, pipeline.tier);
      this.nextFilmCam = new nextMod.TetherEndFilmCamera();
    }
    this.clustered = new ClusteredLightManager({ zNear: 0.1, zFar: 220, tier: pipeline.tier });
    this.pipeline.attachClusteredLights(this.clustered);
    this.slagMat = createSlagMaterial(this.uTime);
    const env = MOOD_ENV[mood];
    this.floodlights = new FloodlightShafts(env.shaft, 13, mood === 'storm' ? 0.13 : 0.085);
    this.floodlights.uLevel.value = env.shaftLevel;
    this.scene.add(this.floodlights.group, this.floodlights.fixtureGroup);
    this.prePassHidden.name = 'tether-prepass-hidden';
    this.scene.add(this.prePassHidden);
    this.pipeline.hideFromPrePass(this.prePassHidden);
    if (!sky.atmosphere.skyMesh.visible && mood === 'storm') {
      this.stormRain = new WeatherSystem(this.scene, pipeline.tier === 'phone' ? 120 : 320, 0);
      this.stormRain.drive({ rain: 0.72, snow: 0, wetness: 0.85, cover: 0 });
      this.stormRain.setDensity(0.72);
    }

    this.fitFog();
    this.buildLights();
    this.buildLevel();
    for (const p of world.players) this.addFrame(p);

    this.viewWeapons = [];
    this.buildViewmodels();
    // Single-pass Fresnel WebGPU viewmodel: parent directly to camera (stays inside near plane 0.04 & player radius).
    this.vmRoot.scale.setScalar(0.28);
    this.camera.add(this.vmRoot);
    this.gauntlets = buildViewGauntlets(world.players[0]?.team ?? 0);
    this.vmRoot.add(this.gauntlets.group);
    this.muzzleFlash = new THREE.Group();
    this.muzzleCore = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.dot, color: new THREE.Color(0xffd27a).multiplyScalar(HDR), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    );
    this.muzzleCore.scale.setScalar(0.14);
    this.muzzleFlash.add(this.muzzleCore);
    // 3D geometric crossed flash fins for crisp angular gunplay silhouette.
    this.muzzleStarMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(0xffd27a).multiplyScalar(HDR),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const finGeo = new THREE.PlaneGeometry(0.11, 0.34);
    finGeo.rotateX(Math.PI / 2);
    for (let k = 0; k < 2; k++) {
      const fin = new THREE.Mesh(finGeo, this.muzzleStarMat);
      fin.rotation.z = (k * Math.PI) / 2;
      fin.position.z = -0.14;
      this.muzzleFlash.add(fin);
    }
    this.muzzleFlash.visible = false;
    this.vmRoot.add(this.muzzleFlash);
    // Pooled instanced brass / energy-cell casing emitter (1 draw call total).
    this.casingCap = TOUCH ? 32 : 64;
    this.casingMesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.011, 0.011, 0.048, 6),
      new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.8, roughness: 0.28 }),
      this.casingCap,
    );
    this.casingMesh.count = 0;
    this.casingMesh.frustumCulled = false;
    this.casingMesh.castShadow = this.casingMesh.receiveShadow = false;
    this.scene.add(this.casingMesh);

    this.debrisCap = TOUCH ? 72 : 144;
    const debrisMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48, metalness: 0.55 });
    const armorMaps = getArmorPbrMaps();
    if (armorMaps) {
      debrisMat.bumpMap = armorMaps.bumpMap;
      debrisMat.bumpScale = 0.015;
      debrisMat.roughnessMap = armorMaps.roughnessMap;
    }
    this.debrisMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), debrisMat, this.debrisCap);
    this.debrisMesh.count = 0;
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = false;
    this.debrisMesh.receiveShadow = true;
    this.scene.add(this.debrisMesh);

    this.decals = new DecalSystem(this.scene, TOUCH ? 160 : 384);
    this.sparks = new Sparks(this.scene, TOUCH ? 200 : 500);
    this.waves = new Shockwaves(this.scene);
    this.breakShapes = breaksOn() ? new BreakShapes(this.scene, pipeline.tier === 'phone') : null;
    this.roleFx = new RoleFx(this.scene);
    this.vehicleFx = new VehicleFx(this.scene);
    const ragSlots = pipeline.tier === 'ultra' ? 8 : pipeline.tier === 'high' ? 6 : pipeline.tier === 'medium' ? 4 : 3;
    this.ragdolls = new TetherDmsRagdollPool(
      this.scene,
      (x, y, z) => this.world.col.groundBelow({ x, y, z }, 60) ?? this.world.map.killY - 5,
      ragSlots,
      (p, r) => this.pushOutSphere(p, r),
    );
    this.initParticleBatches();
    this.buildPrewarmFX();
    this.resetFlashLights();
    // The GLB art streams in after the first frames: swap it in when it lands.
    if (!artReady()) void loadArt().then(() => this.refreshArt());
  }

  /** Resolves with the preparation under way, if any. */
  private preparing: Promise<void> | null = null;
  /** Something changed that brings its own shaders: a first build, another map, another quality, the art arriving. */
  private unprepared = true;

  /** Nothing is drawn meanwhile: the shaders are being built, for the first picture or for new settings. */
  get busy(): boolean {
    return this.preparing !== null || this.pipeline.isApplying;
  }

  /** A call to {@link prepare} has work to do. */
  get needsPrepare(): boolean {
    return this.unprepared && !this.preparing && !this.disposed && !this.pipeline.failed;
  }

  /**
   * Build every shader the match draws with, off the frame: built by the first frame instead, a phone shows nothing
   * for seconds after Deploy, and iOS can drop a page that holds its main thread that long.
   */
  prepare(): Promise<void> {
    if (!this.needsPrepare) return this.preparing ?? Promise.resolve();
    this.unprepared = false;
    return (this.preparing = (async () => {
      try {
        // Its models replace the stand-ins, with other materials: prepare once, with them in. A slow connection doesn't
        // hold the match: it starts with the stand-ins, and is prepared again when the art arrives.
        await Promise.race([loadArt(), new Promise((r) => setTimeout(r, ART_WAIT))]);
        this.unprepared = false;
        if (this.disposed || this.pipeline.failed) return;
        await this.pipeline.prewarm({ includeHidden: true, frames: 1 });
      } catch (e) {
        // The frames build what is missing as they come.
        console.warn('Preparing the view failed', e);
      } finally {
        this.preparing = null;
      }
    })());
  }

  private resetFlashLights(): void {
    for (const { light } of this.flashLights) this.clustered.removeLight(light);
    this.flashLights.length = 0;
    // All flash lights live in ClusteredLightManager (0 shader recompiles, tier-capped automatically).
    for (let i = 0; i < FLASH_POOL_SIZE; i++) {
      const light = this.clustered.addLight({
        kind: 'point',
        position: [0, -100, 0],
        color: 0xffa040,
        intensity: 0,
        radius: 20,
        enabled: false,
      });
      this.flashLights.push({ light, life: 0, max: 1, peak: 0 });
    }
  }

  private clearMapLights(): void {
    for (const l of this.mapLights) this.clustered.removeLight(l);
    this.mapLights.length = 0;
    this.clearSlagLights();
    if (this.relayLight) {
      this.clustered.removeLight(this.relayLight);
      this.relayLight = null;
    }
    this.clearVehicleLights();
    this.floodlights.clear();
  }

  private clearSlagLights(): void {
    for (const l of this.slagLights) this.clustered.removeLight(l);
    this.slagLights.length = 0;
  }

  private clearVehicleLights(): void {
    for (const vl of this.vehicleLights.values()) {
      this.clustered.removeLight(vl.head);
      this.clustered.removeLight(vl.brake);
    }
    this.vehicleLights.clear();
  }

  private pushOutSphere(p: { x: number; y: number; z: number }, r: number): void {
    const boxes = this.world.col.near({ min: { x: p.x - r, y: p.y - r, z: p.z - r }, max: { x: p.x + r, y: p.y + r, z: p.z + r } });
    for (const b of boxes) {
      if (b.kind === 'floor' || b.kind === 'slag') continue;
      const cx = Math.max(b.min.x, Math.min(b.max.x, p.x));
      const cy = Math.max(b.min.y, Math.min(b.max.y, p.y));
      const cz = Math.max(b.min.z, Math.min(b.max.z, p.z));
      const dx = p.x - cx;
      const dy = p.y - cy;
      const dz = p.z - cz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = r - d;
        p.x += (dx / d) * push;
        p.y += (dy / d) * push;
        p.z += (dz / d) * push;
      } else {
        const toMinX = Math.abs(p.x - b.min.x);
        const toMaxX = Math.abs(b.max.x - p.x);
        const toMinZ = Math.abs(p.z - b.min.z);
        const toMaxZ = Math.abs(b.max.z - p.z);
        const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
        if (m === toMinX) p.x = b.min.x - r;
        else if (m === toMaxX) p.x = b.max.x + r;
        else if (m === toMinZ) p.z = b.min.z - r;
        else p.z = b.max.z + r;
      }
    }
  }

  private releaseFrames(): void {
    this.roleFx?.resetCloak(this.frames);
    for (const frame of this.frames) {
      if (!frame) continue;
      frame.root.removeFromParent();
      // Plate, trim, spineLight & shield materials are per-frame clones; SkinnedMesh/blade/shield geometries & GLB maps are shared.
      for (const material of frame.mats) material.dispose();
      (frame.spineLight.material as THREE.Material).dispose();
      (frame.shield.material as THREE.Material).dispose();
    }
    this.frames = [];
    this.frameTeam = [];
  }

  /** Reuse existing FrameModels by team across rematches so plate/trim/shield/shadow pipelines stay resident. */
  private reuseFramesForWorld(players: readonly Player[]): void {
    this.roleFx.resetCloak(this.frames);
    const pool: FrameModel[][] = [[], []];
    for (let i = 0; i < this.frames.length; i++) {
      const f = this.frames[i];
      if (!f) continue;
      const t = this.frameTeam[i] === 1 ? 1 : 0;
      f.root.removeFromParent();
      f.root.visible = false;
      f.blade.visible = false;
      f.shield.visible = false;
      f.flash = 0;
      f.anim = newAnim();
      pool[t].push(f);
    }
    this.frames = [];
    this.frameTeam = [];
    for (const p of players) {
      const t = p.team === 1 ? 1 : 0;
      const reused = pool[t].pop();
      if (reused) {
        this.scene.add(reused.root);
        this.frames[p.id] = reused;
        this.frameTeam[p.id] = t;
      } else {
        this.addFrame(p);
      }
    }
    for (const leftover of [...pool[0], ...pool[1]]) {
      for (const material of leftover.mats) material.dispose();
      (leftover.spineLight.material as THREE.Material).dispose();
      (leftover.shield.material as THREE.Material).dispose();
    }
  }

  private disposeBeaconGroup(g: THREE.Group): void {
    this.scene.remove(g);
    const spire = g.getObjectByName('spire') as THREE.Mesh | undefined;
    if (spire) (spire.material as THREE.Material).dispose();
    const ring = g.getObjectByName('ring') as THREE.Mesh | undefined;
    if (ring) (ring.material as THREE.Material).dispose();
  }

  private clearPhase4FX(): void {
    for (const g of this.beaconMeshes.values()) this.disposeBeaconGroup(g);
    this.beaconMeshes.clear();
    for (const g of this.spareBeacons) this.disposeBeaconGroup(g);
    this.spareBeacons.length = 0;
    for (const g of this.dropPodMeshes.values()) this.scene.remove(g);
    this.dropPodMeshes.clear();
    for (const m of this.repairBeams.values()) this.scene.remove(m);
    this.repairBeams.clear();
  }

  private disposeSharedFX(): void {
    this.clearPhase4FX();
    this.shellGeo.dispose();
    this.shellMat.dispose();
    this.repairBeamMat.dispose();
    this.beaconBaseGeo.dispose();
    this.beaconSpireGeo.dispose();
    this.beaconRingGeo.dispose();
    this.beaconBaseMat.dispose();
    this.podShellGeo.dispose();
    this.podNoseGeo.dispose();
    this.podShellMat.dispose();
    this.podNoseMat.dispose();
    for (const m of this.prewarmSpriteMats) m.dispose();
    this.prewarmSpriteMats.length = 0;
    for (const m of this.prewarmBeaconMats) m.dispose();
    this.prewarmBeaconMats.length = 0;
    for (const g of this.prewarmGeos) g.dispose();
    this.prewarmGeos.length = 0;
    this.prewarmFX.removeFromParent();
    this.breakShapes?.dispose();
    this.breakShapes = null;
    for (const m of [this.normalParticles, this.addParticles]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.removeFromParent();
    }
  }

  private initParticleBatches(): void {
    const make = (additive: boolean) => {
      const geo = new THREE.PlaneGeometry(1, 1);
      const rgba = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 4), 4);
      geo.setAttribute('aColorAlpha', rgba);
      const mat = new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        fog: !additive,
      });
      const inst = attribute('aColorAlpha', 'vec4');
      const dotTex = texture(this.dot, uv());
      mat.colorNode = dotTex.rgb.mul(inst.rgb);
      mat.opacityNode = dotTex.a.mul(inst.a);
      const mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
      mesh.name = additive ? 'tether-particles-add' : 'tether-particles-normal';
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      return { mesh, rgba };
    };
    const norm = make(false);
    this.normalParticles = norm.mesh;
    this.normalParticleRgba = norm.rgba;
    const add = make(true);
    this.addParticles = add.mesh;
    this.addParticleRgba = add.rgba;
  }

  private buildPrewarmFX(): void {
    this.prewarmFX.name = 'tether-prewarm-fx';
    this.prewarmFX.visible = false;
    // Sprite variants (normal smoke & additive spark/glow)
    for (const additive of [false, true]) {
      const mat = new THREE.SpriteMaterial({
        map: this.dot,
        color: 0xffffff,
        transparent: true,
        depthWrite: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      this.prewarmSpriteMats.push(mat);
      const sp = new THREE.Sprite(mat);
      sp.position.set(0, -50, 0);
      sp.frustumCulled = false;
      this.prewarmFX.add(sp);
    }
    // Beacon, drop pod, repair beam, shells/projectiles, shield dome, sentry, vehicle & cloak materials
    const bSpireMat = new THREE.MeshStandardMaterial({ color: 0x111820, emissive: 0x60d8ff, emissiveIntensity: 1.8 });
    const bRingMat = new THREE.MeshBasicMaterial({ color: 0x60d8ff, transparent: true, opacity: 0.55 });
    const shieldMat = createShieldMaterial(0x9b68ff).material;
    this.prewarmBeaconMats.push(bSpireMat, bRingMat, shieldMat);
    for (const [geo, mat] of [
      [this.beaconBaseGeo, this.beaconBaseMat],
      [this.beaconSpireGeo, bSpireMat],
      [this.beaconRingGeo, bRingMat],
      [this.podShellGeo, this.podShellMat],
      [this.podNoseGeo, this.podNoseMat],
      [this.unitBox, this.repairBeamMat],
      [this.shellGeo, this.shellMat],
      [this.rocketGeo, this.rocketMat],
      [this.empGeo, this.empMat],
      [this.mortarGeo, this.mortarMat],
      [this.stickyGeo, this.stickyMat],
      [this.unitBox, shieldMat],
      ...this.roleFx.getCloakMaterials().map((cm) => [this.unitBox, cm] as const),
      ...this.roleFx.getPrewarmMaterials().map((rm) => [this.unitBox, rm] as const),
    ] as const) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(0, -50, 0);
      m.scale.setScalar(0.01);
      m.frustumCulled = false;
      this.prewarmFX.add(m);
    }
    for (const pm of this.vehicleFx.getPrewarmMeshes(this.unitBox)) this.prewarmFX.add(pm);
    if (this.breakShapes) this.prewarmFX.add(this.breakShapes.createPrewarmMesh());
    // Prewarm cloak shaders using actual frame SkinnedMesh layouts (vertexColors + castShadow variants)
    // so both Union and Company teams hit the compiled pipeline cache with zero mid-match cloak hitch.
    const seenKeys = new Set<string>();
    let addedRealSkinned = false;
    for (const f of this.frames) {
      if (!f) continue;
      f.root.traverse((o) => {
        const sm = o as THREE.SkinnedMesh;
        if (!sm.isSkinnedMesh) return;
        const key = `${sm.geometry.hasAttribute('color') ? 1 : 0}:${sm.castShadow ? 1 : 0}:${sm.skeleton.bones.length}`;
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        addedRealSkinned = true;
        for (const cm of this.roleFx.getCloakMaterials()) {
          const clone = new THREE.SkinnedMesh(sm.geometry, cm);
          clone.position.set(0, -50, 0);
          clone.scale.setScalar(0.01);
          clone.castShadow = sm.castShadow;
          clone.frustumCulled = false;
          clone.bind(sm.skeleton, sm.bindMatrix);
          this.prewarmFX.add(clone);
        }
      });
    }
    if (!addedRealSkinned) {
      const skGeo = this.unitBox.clone();
      const vc = skGeo.getAttribute('position').count;
      const si = new Uint16Array(vc * 4);
      const sw = new Float32Array(vc * 4);
      for (let i = 0; i < vc; i++) sw[i * 4] = 1;
      skGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      skGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      const skBone = new THREE.Bone();
      const skSkeleton = new THREE.Skeleton([skBone]);
      this.prewarmFX.add(skBone);
      this.prewarmGeos.push(skGeo);
      for (const cm of this.roleFx.getCloakMaterials()) {
        const sm = new THREE.SkinnedMesh(skGeo, cm);
        sm.position.set(0, -50, 0);
        sm.scale.setScalar(0.01);
        sm.frustumCulled = false;
        sm.bind(skSkeleton, new THREE.Matrix4());
        this.prewarmFX.add(sm);
      }
    }
    this.scene.add(this.prewarmFX);
  }

  /** Rebuild everything that has GLB art (the level, frames, viewmodels). */
  private refreshArt(): void {
    if (this.disposed || this.pipeline.failed) return; // a renderer that was thrown away (map designer preview)
    this.unprepared = true;
    this.buildLevel();
    this.releaseFrames();
    // Spares made before the art arrived are stand-ins.
    this.freeProjectiles.clear();
    this.freeMines.length = 0;
    this.vmNades.clear();
    for (const p of this.world.players) this.addFrame(p);
    this.buildViewmodels();
  }

  private releaseSights(): void {
    for (const vw of this.viewWeapons) {
      vw.sight?.geometry.dispose();
      vw.sight?.material.dispose();
    }
  }

  private buildViewmodels(): void {
    this.releaseSights();
    for (const vw of this.viewWeapons) this.vmRoot.remove(vw.group);
    this.viewWeapons = buildViewWeapons();
    for (const vw of this.viewWeapons) {
      vw.group.visible = false;
      this.vmRoot.add(vw.group);
    }
    this.lastWeapon = -1;
  }

  private addLevel(o: THREE.Object3D): void {
    if (!o.parent) this.scene.add(o);
    this.levelObjs.push(o);
  }

  /** Hide world-space emissives/pools from the pre-pass without dirtying the pipeline on map switches. */
  private hideFromPrePass(...objs: THREE.Object3D[]): void {
    for (const o of objs) this.prePassHidden.add(o);
  }

  private buildLevel(): void {
    const retired = new Set<THREE.Material>();
    for (const o of this.levelObjs) {
      o.removeFromParent();
      // Free what this renderer made; GLB geometry and textures are shared, so leave those.
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m instanceof THREE.InstancedMesh) m.dispose();
        if (!m.isMesh || m.userData.art) return;
        if (!m.userData.sharedGeo) m.geometry.dispose();
        if (m.userData.sharedMaterial) return;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          if (retired.has(mat)) continue;
          retired.add(mat);
          if (!m.userData.sharedTexture) (mat as THREE.MeshStandardMaterial).map?.dispose();
          mat.dispose();
        }
      });
    }
    this.levelObjs = [];
    this.pickupRings = null;
    this.pickupMerged = [];
    this.padGlows = [];
    this.shutters = this.world.shutters.length ? new ShutterField(this.world) : undefined;
    if (this.shutters) this.addLevel(this.shutters.group);
    if (this.world.map.look?.lanes) {
      const lanes = riftLanes(this.world);
      if (lanes.count) this.addLevel(lanes);
    }
    this.buildMap();
    this.buildDressing();
    this.buildPickups();
    this.buildObjectives();
    this.dressedFor = this.world.assault?.attackers ?? -1;
  }

  /**
   * Attack/defend: shield gates (translucent, in the defenders' colour), the
   * generator's glowing core, the console's screen and its hack zone ring.
   * State-driven: updateObjectives() shows / colours them every frame.
   */
  private buildObjectives(): void {
    for (const k of this.objs.cores) {
      if (k.light) this.clustered.removeLight(k.light);
    }
    this.objs = { gates: null, cores: [], screens: [], ring: null, systems: [] };
    const a = this.world.assault;
    if (!a) return;
    if (a.gates.length) {
      const gateGeo = new THREE.BoxGeometry(1, 1, 1);
      const gateMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const gateMesh = new THREE.InstancedMesh(gateGeo, gateMat, a.gates.length);
      gateMesh.name = 'assault_gates';
      gateMesh.frustumCulled = false;
      const base: THREE.Matrix4[] = [];
      const o = new THREE.Object3D();
      for (const g of a.gates) {
        o.position.set((g.min.x + g.max.x) / 2, (g.min.y + g.max.y) / 2, (g.min.z + g.max.z) / 2);
        o.scale.set(g.max.x - g.min.x + 0.02, g.max.y - g.min.y, g.max.z - g.min.z + 0.02);
        o.updateMatrix();
        base.push(o.matrix.clone());
      }
      base.forEach((mtx, i) => gateMesh.setMatrixAt(i, mtx));
      gateMesh.instanceMatrix.needsUpdate = true;
      this.objs.gates = { mesh: gateMesh, base };
      this.addLevel(gateMesh);
    }
    a.def.stages.forEach((st, stage) => {
      const b = st.objective.box;
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2);
      if (st.objective.kind === 'generator') {
        const r = Math.min(b.max.x - b.min.x, b.max.z - b.min.z) * 0.32;
        const core = new THREE.Mesh(
          new THREE.CylinderGeometry(r, r, 1.6, 20),
          new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0x3fe0ff, emissiveIntensity: 1.8, metalness: 0.3, roughness: 0.4 }),
        );
        core.position.set(c.x, c.y + 0.8, c.z);
        const light = this.clustered.addLight({
          kind: 'point',
          position: [c.x, c.y + 1.1, c.z],
          color: 0x3fe0ff,
          intensity: 20,
          radius: 15,
        });
        this.addLevel(core);
        this.objs.cores.push({ stage, mesh: core, light, c: new THREE.Vector3(c.x, c.y + 0.8, c.z) });
      } else {
        const screen = new THREE.Mesh(
          new THREE.BoxGeometry(b.max.x - b.min.x + 0.04, 0.7, (b.max.z - b.min.z) * 0.8),
          new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0xffb347, emissiveIntensity: 1.5 }),
        );
        screen.position.set(c.x, c.y + 0.35, c.z);
        this.addLevel(screen);
        this.objs.screens.push({ stage, mesh: screen });
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(OBJECTIVES.hackRadius - 0.12, OBJECTIVES.hackRadius, 48),
          new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(st.objective.pos.x, st.objective.pos.y + 0.04, st.objective.pos.z);
        this.objs.ring = ring;
        this.addLevel(ring);
      }
    });
    // Base systems: spawn tubes get a glowing band and cap, turrets a gun head that tracks its target, relays coils and a crown.
    // Merge static pieces per material so deepcut's 9 systems stay lean on phones.
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.5, roughness: 0.55 });
    const barrel = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.7, roughness: 0.35 });
    const mergeStatic = (meshes: THREE.Mesh[]): THREE.BufferGeometry => {
      const parts: THREE.BufferGeometry[] = [];
      for (const m of meshes) {
        m.updateMatrix();
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
        g.applyMatrix4(m.matrix);
        parts.push(g);
        m.geometry.dispose();
      }
      const merged = mergeParts(parts);
      for (const p of parts) p.dispose();
      return merged;
    };
    const relayDarkParts: THREE.Mesh[] = [];
    for (const sys of a.systems) {
      const b = sys.box;
      const w = b.max.x - b.min.x;
      const d = b.max.z - b.min.z;
      const c = new THREE.Vector3((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      const light = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x3fe0ff, emissiveIntensity: 1.5 });
      if (sys.kind === 'tube') {
        const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.22, d + 0.06), light);
        band.position.set(c.x, b.min.y + 1.2, c.z);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(w, d) * 0.3, Math.min(w, d) * 0.36, 0.25, 16), light);
        cap.position.set(c.x, b.max.y + 0.12, c.z);
        const tubeLight = new THREE.Mesh(mergeStatic([band, cap]), light);
        this.hideFromPrePass(tubeLight);
        this.addLevel(tubeLight);
        this.objs.systems.push({ light, head: null, c });
      } else if (sys.kind === 'relay') {
        // A power relay: glowing coil strips down its faces, an insulator stack and a lit crown on top.
        const lightParts: THREE.Mesh[] = [];
        for (const [dx, dz, sw, sd] of [
          [0, d / 2 + 0.03, 0.18, 0.06],
          [0, -d / 2 - 0.03, 0.18, 0.06],
          [w / 2 + 0.03, 0, 0.06, 0.18],
          [-w / 2 - 0.03, 0, 0.06, 0.18],
        ]) {
          for (const off of [-0.5, 0.5]) {
            const strip = new THREE.Mesh(new THREE.BoxGeometry(sw, (b.max.y - b.min.y) * 0.7, sd), light);
            strip.position.set(c.x + dx + (dz !== 0 ? off * w * 0.5 : 0), b.min.y + (b.max.y - b.min.y) * 0.45, c.z + dz + (dx !== 0 ? off * d * 0.5 : 0));
            lightParts.push(strip);
          }
        }
        for (let k = 0; k < 3; k++) {
          const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32 - k * 0.05, 0.36 - k * 0.05, 0.16, 14), dark);
          disc.position.set(c.x, b.max.y + 0.1 + k * 0.24, c.z);
          relayDarkParts.push(disc);
        }
        const crown = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.06, 8, 20), light);
        crown.rotation.x = Math.PI / 2;
        crown.position.set(c.x, b.max.y + 0.82, c.z);
        lightParts.push(crown);
        const relayGlow = new THREE.Mesh(mergeStatic(lightParts), light);
        this.hideFromPrePass(relayGlow);
        this.addLevel(relayGlow);
        this.objs.systems.push({ light, head: null, c: new THREE.Vector3(c.x, b.max.y + 0.8, c.z) });
      } else {
        const head = new THREE.Group();
        head.position.set(sys.head.x, sys.head.y, sys.head.z);
        head.rotation.order = 'YXZ';
        const plate = new THREE.MeshStandardMaterial({ color: TEAM_COLORS[a.defenders].plate, metalness: 0.45, roughness: 0.5 });
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.8), plate);
        head.add(body);
        const yoke = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 10), dark);
        yoke.position.y = -0.3;
        head.add(yoke);
        const brs: THREE.Mesh[] = [];
        for (const x of [-0.18, 0.18]) {
          const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.9, 8), barrel);
          br.rotation.x = Math.PI / 2;
          br.position.set(x, -0.03, -0.75);
          brs.push(br);
        }
        head.add(new THREE.Mesh(mergeStatic(brs), barrel));
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.08, 0.02), light);
        eye.position.set(0, 0.08, -0.41);
        const back = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.02), light);
        back.position.set(0, 0.08, 0.41);
        head.add(new THREE.Mesh(mergeStatic([eye, back]), light));
        head.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = true;
        });
        this.addLevel(head);
        this.objs.systems.push({ light, head, c });
      }
    }
    if (relayDarkParts.length) {
      const discs = new THREE.Mesh(mergeStatic(relayDarkParts), dark);
      discs.castShadow = true;
      this.addLevel(discs);
    } else if (!a.systems.some((s) => s.kind === 'turret')) {
      dark.dispose();
    }
    if (!a.systems.some((s) => s.kind === 'turret')) barrel.dispose();
  }

  /** Per frame: gates up or down, the generator's health, the console's hack state. */
  private updateObjectives(): void {
    const a = this.world.assault;
    if (!a) return;
    if (this.dressedFor !== a.attackers) this.buildLevel();
    const def = TEAM_COLORS[a.defenders].light;
    const att = TEAM_COLORS[a.attackers].light;
    if (this.objs.gates) {
      const { mesh, base } = this.objs.gates;
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(def);
      mat.opacity = 0.18 + Math.sin(this.time * 3) * 0.05;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      let any = false;
      a.gates.forEach((g, i) => {
        mesh.setMatrixAt(i, g.closed ? base[i] : zero);
        if (g.closed) any = true;
      });
      mesh.visible = any;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const k of this.objs.cores) {
      const mat = k.mesh.material as THREE.MeshStandardMaterial;
      // The generator powering the base now: the objective, or a fallen one being rebuilt (dark until power's back).
      const power = k.stage === a.powerStage && a.phase !== 'intermission';
      const live = power && (k.stage === a.stage || a.powerOn);
      const dead = k.stage < a.stage && !live;
      const hp = live ? a.genHealth / Math.max(1, a.genMax) : dead ? 0 : 1;
      const hit = live && this.world.time - a.genHitT < 0.15;
      mat.emissive.setHex(hit ? 0xffffff : hp < 0.35 ? 0xff5030 : 0x3fe0ff);
      mat.emissiveIntensity = dead ? 0 : (0.6 + hp * 1.8) * (hp < 0.35 ? 0.7 + Math.sin(this.time * 12) * 0.3 : 1);
      if (k.light) {
        k.light.enabled = !dead;
        k.light.intensity = dead ? 0 : 8 + hp * 18;
        k.light.setColor(hit ? 0xffffff : hp < 0.35 ? 0xff5030 : 0x3fe0ff);
      }
      k.mesh.rotation.y += 0.02 * hp;
      // A dead generator smoulders.
      if (dead && Math.random() < 0.15) this.smoke(k.c, 1, 0.6, 2.2, 0x2a2a2a);
    }
    for (const sc of this.objs.screens) {
      const mat = sc.mesh.material as THREE.MeshStandardMaterial;
      const live = sc.stage === a.stage && a.phase !== 'intermission';
      const done = sc.stage < a.stage;
      mat.emissive.setHex(done ? att : live && a.hackers > 0 ? (a.contesters > 0 ? 0xffffff : att) : 0xffb347);
      mat.emissiveIntensity = done ? 1.2 : live && a.hackers > 0 ? 1.2 + Math.sin(this.time * 10) * 0.6 : 1.3;
    }
    // Base systems: lit in the defenders' colour while working; dim without power or out of their stage; dark and smoking when shot out.
    a.systems.forEach((sys, i) => {
      const v = this.objs.systems[i];
      if (!v) return;
      const active = a.systemActive(sys);
      const hit = this.world.time - sys.hitT < 0.15;
      v.light.emissive.setHex(hit ? 0xffffff : sys.down ? 0x401008 : def);
      v.light.emissiveIntensity = sys.down ? 0.3 : active ? (sys.kind === 'turret' && sys.target >= 0 ? 2.6 + Math.sin(this.time * 20) * 1.2 : 1.6 + Math.sin(this.time * 3 + i) * 0.4) : 0.12;
      if (v.head) {
        // A dead turret slumps; an idle one rests facing out.
        v.head.rotation.set(sys.down ? -0.5 : sys.pitch, sys.yaw, sys.down ? 0.3 : 0);
      }
      if (sys.down && Math.random() < 0.08) this.smoke(v.head ? v.head.position : v.c, 1, 0.5, 1.8, 0x2a2a2a);
    });
    const ring = this.objs.ring;
    if (ring) {
      const live = a.objective.kind === 'console' && a.phase === 'play' && a.stage < a.def.stages.length;
      ring.visible = live;
      const mat = ring.material as THREE.MeshBasicMaterial;
      const contested = a.hackers > 0 && a.contesters > 0;
      mat.color.setHex(contested ? (Math.sin(this.time * 14) > 0 ? 0xffffff : att) : a.hackers > 0 ? att : a.contesters > 0 ? def : 0xd9d4c8);
      mat.opacity = 0.35 + a.hack * 0.5;
    }
  }

  /** A GLB prop (null if not loaded), flagged so buildLevel doesn't dispose its shared data. */
  private prop(name: ArtName, ownMaterials = false): THREE.Object3D | null {
    const m = art(name, ownMaterials);
    m?.traverse((c) => (c.userData.art = true));
    return m;
  }

  /** Height of the first surface below (x, y, z), or null. */
  private groundBelow(x: number, y: number, z: number): number | null {
    const hit = this.world.col.ray({ x, y, z }, { x: 0, y: -1, z: 0 }, 60);
    return hit ? y - hit.t : null;
  }

  /** Open, flat ground of at least `w` × `d` with `h` of headroom at (x, z), searched from y downward. */
  private clearSpot(x: number, y: number, z: number, w: number, d: number, h: number): number | null {
    const g = this.groundBelow(x, y, z);
    if (g === null) return null;
    for (const [dx, dz] of [
      [-w / 2, -d / 2],
      [w / 2, -d / 2],
      [-w / 2, d / 2],
      [w / 2, d / 2],
    ]) {
      const gg = this.groundBelow(x + dx, y, z + dz);
      if (gg === null || Math.abs(gg - g) > 0.05) return null;
    }
    const up = this.world.col.ray({ x, y: g + 0.05, z }, { x: 0, y: 1, z: 0 }, h);
    return up ? null : g;
  }

  /**
   * Non-colliding set dressing from the GLB art: jump pads, a tether pod on
   * every spawn, base banners / company signs and floodlights along the back
   * walls, ore carts for the hauler blocks. Placed only where it can't
   * mislead (open flat ground, or exactly over a collision box).
   */
  private buildDressing(): void {
    const map = this.world.map;
    // Props that never move are merged into one mesh per material at the end (draw calls).
    const still = new THREE.Group();
    const padGlowParts: THREE.BufferGeometry[] = [];
    let padGlowMat: THREE.MeshStandardMaterial | null = null;
    const padBeamMats: THREE.Matrix4[] = [];
    const fallbackPadMats: THREE.Matrix4[] = [];
    const tmpPadObj = new THREE.Object3D();
    for (const pd of map.pads) {
      const cx = (pd.zone.min.x + pd.zone.max.x) / 2;
      const cz = (pd.zone.min.z + pd.zone.max.z) / 2;
      const y = pd.zone.min.y + 0.1;
      const model = this.prop('prop_jump_pad', false);
      if (model) {
        model.position.set(cx, y, cz);
        model.updateMatrixWorld(true);
        const padStatic: THREE.Object3D[] = [];
        model.traverse((c) => {
          const m = c as THREE.Mesh;
          if (!m.isMesh || Array.isArray(m.material)) return;
          m.castShadow = false;
          if (m.material.name === 'glow') {
            if (!padGlowMat) padGlowMat = (m.material as THREE.MeshStandardMaterial).clone();
            const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
            for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
            if (!g.getAttribute('normal')) g.computeVertexNormals();
            if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
            g.applyMatrix4(m.matrixWorld);
            padGlowParts.push(g);
          } else {
            const clone = new THREE.Mesh(m.geometry, m.material);
            clone.applyMatrix4(m.matrixWorld);
            clone.castShadow = false;
            clone.userData.art = true;
            padStatic.push(clone);
          }
        });
        for (const s of padStatic) still.add(s);
      } else {
        tmpPadObj.position.set(cx, y - 0.04, cz);
        tmpPadObj.rotation.set(0, 0, 0);
        tmpPadObj.scale.set(1, 1, 1);
        tmpPadObj.updateMatrix();
        fallbackPadMats.push(tmpPadObj.matrix.clone());
      }
      tmpPadObj.position.set(cx, y + 1.25, cz);
      tmpPadObj.rotation.set(0, 0, 0);
      tmpPadObj.scale.set(1, 1, 1);
      tmpPadObj.updateMatrix();
      padBeamMats.push(tmpPadObj.matrix.clone());
    }
    if (padGlowParts.length && padGlowMat) {
      const mergedGlow = new THREE.Mesh(mergeParts(padGlowParts), padGlowMat);
      for (const g of padGlowParts) g.dispose();
      mergedGlow.castShadow = false;
      mergedGlow.receiveShadow = false;
      mergedGlow.userData.sharedTexture = true;
      this.padGlows.push(padGlowMat);
      this.addLevel(mergedGlow);
    }
    if (fallbackPadMats.length) {
      const rings = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(1.1, 1.2, 0.12, 24),
        new THREE.MeshStandardMaterial({ color: 0x222428, emissive: 0x3fe0ff, emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.4 }),
        fallbackPadMats.length,
      );
      fallbackPadMats.forEach((mtx, i) => rings.setMatrixAt(i, mtx));
      rings.receiveShadow = true;
      rings.instanceMatrix.needsUpdate = true;
      rings.computeBoundingSphere();
      this.addLevel(rings);
    }
    if (padBeamMats.length) {
      const beams = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.9, 0.9, 2.5, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: 0x3fe0ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
        padBeamMats.length,
      );
      padBeamMats.forEach((mtx, i) => beams.setMatrixAt(i, mtx));
      beams.instanceMatrix.needsUpdate = true;
      beams.computeBoundingSphere();
      this.addLevel(beams);
    }

    // Tether pods: frames re-tether inside them.
    map.spawns.forEach((list, team) => {
      for (const sp of list) {
        const pod = this.prop(this.endTeam(team) === 0 ? 'prop_tether_pod_union' : 'prop_tether_pod_company');
        if (!pod) return;
        pod.position.set(sp.pos.x, sp.pos.y, sp.pos.z);
        pod.rotation.y = sp.yaw;
        still.add(pod);
      }
    });

    // Back walls: faction banners / signs either side of the big wall sign, floodlights further out.
    const mb = mapBounds(map);
    const top = mb.top - 0.3;
    for (const end of map.terrain ? [] : [0, 1]) {
      const team = this.endTeam(end);
      const inward = end === 0 ? 1 : -1;
      const wallX = end === 0 ? mb.minX : mb.maxX;
      const yaw = -inward * (Math.PI / 2); // model -z faces into the base
      const place = (name: ArtName, depth: number, width: number, height: number, zs: number[], max: number) => {
        let n = 0;
        for (const z of zs) {
          if (n >= max) break;
          const x = wallX + inward * (depth / 2 + 0.15);
          const g = this.clearSpot(x, top, z, depth, width, height);
          if (g === null) continue;
          const m = this.prop(name);
          if (!m) return;
          m.position.set(x, g, z);
          m.rotation.y = yaw;
          still.add(m);
          n++;
        }
      };
      const side = (from: number, to: number) => {
        const out: number[] = [];
        for (let d = from; d <= to; d += 1) out.push(d, -d);
        return out;
      };
      place(team === 0 ? 'prop_banner_union' : 'prop_sign_company', 0.4, 3.8, 3.6, side(9.5, 20), 2);
      place('prop_floodlight', 0.8, 1.4, 5.2, side(14, 30), 2);
      place('prop_pipe_run', 0.55, 4.0, 1.1, side(12, 28), 2);
      place('prop_barrel', 0.65, 0.7, 0.95, side(10, 26), 2);
      place('prop_barrel_rusty', 0.65, 0.7, 0.95, side(11.5, 27.5), 2);
    }

    // Ore haulers: rail cars fitted exactly over their collision boxes.
    for (const b of map.boxes) {
      if (b.kind !== 'hauler') continue;
      const alongX = b.max.x - b.min.x >= b.max.z - b.min.z;
      const len = alongX ? b.max.x - b.min.x : b.max.z - b.min.z;
      const n = Math.max(1, Math.round(len / 4.6));
      for (let i = 0; i < n; i++) {
        const m = this.prop('prop_ore_cart');
        if (!m) break;
        const a = (len * i) / n;
        const c = (len * (i + 1)) / n;
        const min = alongX ? { x: b.min.x + a, y: b.min.y, z: b.min.z } : { x: b.min.x, y: b.min.y, z: b.min.z + a };
        const max = alongX ? { x: b.min.x + c, y: b.max.y, z: b.max.z } : { x: b.max.x, y: b.max.y, z: b.min.z + c };
        still.add(fitInto(m, min, max, alongX ? Math.PI / 2 : 0));
      }
    }
    for (const m of mergeByMaterial(still)) this.addLevel(m);
  }

  /** Point at a new World (new match) without rebuilding the static scene. */
  setWorld(world: World): void {
    this.resetCombat();
    this.clearPhase4FX();
    for (const m of this.projMeshes.values()) this.freeProjectile(m);
    this.projMeshes.clear();
    this.debris.length = 0;
    this.debrisMesh.count = 0;
    this.casings.length = 0;
    this.casingMesh.count = 0;
    this.prevShield.length = 0;
    this.hitPunchT = 0;
    this.hitPunchAmt = 0;
    this.decals.clear();
    this.roleFx.clear();
    this.vehicleFx.clear();
    this.breakShapes?.clear();
    this.nextEffects?.clear();
    this.nextFilmCam?.clear(this.nextBaseExposure, (v) => {
      this.gradeUniforms.setExposure(v);
    });
    this.clearVehicleLights();
    this.ragdolls.clear();
    const mapChanged = world.map.id !== this.world.map.id || world.map.boxes.length !== this.world.map.boxes.length;
    this.world = world;
    if (mapChanged) {
      // Another map: its own lights, fog depth and level (no post-chain rebuild needed).
      this.clearMapLights();
      this.buildLights();
      this.fitFog();
      this.buildLevel();
      this.unprepared = true;
      this.pipeline.invalidate();
    } else if (world.assault && this.dressedFor !== world.assault.attackers) this.buildLevel();
    this.reuseFramesForWorld(world.players);
  }

  /**
   * Which team dresses each end of the map: Local 9 at -x, Cassius Ore at +x; on
   * an attack/defend map the attackers at -x and the defenders (who own the base) at +x.
   */
  private endTeam(end: number): number {
    const a = this.world.assault;
    return a ? (end === 0 ? a.attackers : a.defenders) : end;
  }

  /** True when Fresnel fell back to the WebGL 2 backend on a software rasteriser (SwiftShader, llvmpipe). */
  get software(): boolean {
    if (this.pipeline.info.isWebGPU) return false;
    const gl = (this.pipeline.renderer.backend as unknown as { gl?: WebGL2RenderingContext }).gl;
    if (!gl) return false;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    return /swiftshader|llvmpipe|software/i.test(name);
  }

  /** Immediately hide match-end film presentation (called on menu, rematch, disconnect). */
  clearFilmPresentation(): void {
    this.nextFilmCam?.clear(this.nextBaseExposure, (v) => {
      this.gradeUniforms.setExposure(v);
    });
  }

  /** Read-only summary of Job 363 `?next=1` systems for diagnostics & proofs. */
  get nextStatus() {
    if (!this.nextEnabled) return null;
    return {
      enabled: true,
      materials: this.nextMaterials ? { cached: this.nextMaterials.cachedCount, mood: this.nextMaterials.activeMood } : null,
      effects: this.nextEffects
        ? {
            mode: this.nextEffects.mode,
            hitTriggers: this.nextEffects.hitTriggers,
            shieldTriggers: this.nextEffects.shieldTriggers,
          }
        : null,
      filmCam: this.nextFilmCam
        ? {
            active: this.nextFilmCam.isActive,
            rig: this.nextFilmCam.lastRig,
            exposureGain: this.nextFilmCam.lastExposureGain,
          }
        : null,
    };
  }

  /** Graphics quality routed through Fresnel's `GamePipeline` (`low` → `phone`, `medium`, `high`). */
  setQuality(q: Quality): void {
    // Keep phones on the lightweight `phone` tier (even if stale localStorage saved 'medium'/'high')
    // unless the user explicitly passed `?tier=` in the URL.
    const explicitTier = typeof location !== 'undefined' && new URLSearchParams(location.search).has('tier');
    if (TOUCH && !explicitTier && this.pipeline.tier === 'phone') return;
    if (this.currentQuality === q) return;
    this.currentQuality = q;
    const tier = q === 'low' ? 'phone' : q;
    this.sky.setShadowMapSize(tier === 'phone' ? 0 : tier === 'high' ? 2048 : 1024);
    this.pipeline.setQuality(tier);
    this.clearMapLights();
    this.resetFlashLights();
    this.buildLights();
    this.fitFog();
    this.refreshArt();
    this.pipeline.invalidate();
  }

  /** Apply an opt-in Bay weather & time handoff onto Tethered's existing `GameSky`. */
  setBayWeather(state: BayWeatherState | null): void {
    this.bayWeather = state;
    if (!state) return;
    this.sky.hour = state.hour;
    this.sky.rain = state.rain;
    this.sky.cloudCoverage = Math.min(1, 0.36 + state.rain * 0.54);
    this.sky.sunIntensity = 1.15 * state.sun;
    this.sky.hemiIntensity = 1.25 * state.fill;
    this.syncStormPrecipitation(state);
  }

  /** Lazily attach camera-following precipitation for the opt-in `?bay=1&front=1` storm front. */
  enableStormPrecipitation(): void {
    if (this.stormRain) return;
    const isPhone = this.pipeline.tier === 'phone';
    this.stormRain = new WeatherSystem(this.scene, isPhone ? 120 : 320, 0);
    if (this.bayWeather) this.syncStormPrecipitation(this.bayWeather);
  }

  /** Active rain streak instance count when opt-in storm precipitation is visible (0 otherwise). */
  get precipitationCount(): number {
    return this.stormRain && this.stormRain.rainMesh.visible ? this.stormRain.rainMesh.count : 0;
  }

  private syncStormPrecipitation(state: BayWeatherState): void {
    const ws = this.stormRain;
    if (!ws) return;
    ws.mode = state.mode;
    ws.drive({ rain: state.rain, snow: 0, wetness: state.wetness, cover: 0 });
    ws.setDensity(Math.max(0.15, Math.min(1, state.rain)));
  }

  /** Motion blur strength, 0 (off) … 1 (active on high/ultra tiers per GamePipeline.RUNTIME_EFFECT_TIERS). */
  setMotionBlur(s: number): void {
    this.blur = Math.max(0, Math.min(1, s));
    if (this.pipeline.tier === 'high' || this.pipeline.tier === 'ultra') this.pipeline.setMotionBlur(this.blur * 0.12);
  }

  resize(w: number, h: number): void {
    this.size = { w, h };
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.pipeline.resize(w, h);
  }

  /** Release GPU resources immediately (used by map-designer preview rebuilds). */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseSights();
    this.releaseFrames();
    this.orbit?.dispose();
    this.skyline?.dispose();
    this.beacon?.dispose();
    this.stormRain?.dispose();
    this.stormRain = null;
    this.nextEffects?.dispose();
    this.nextEffects = null;
    this.nextMaterials?.dispose();
    this.nextMaterials = null;
    this.nextFilmCam?.dispose();
    this.nextFilmCam = null;
    this.decals.dispose();
    this.floodlights.dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.casingMesh.geometry.dispose();
    (this.casingMesh.material as THREE.Material).dispose();
    this.slagMat.dispose();
    this.ragdolls.dispose();
    this.roleFx.dispose();
    this.vehicleFx.dispose();
    this.disposeSharedFX();
    this.clustered.dispose();
    this.pipeline.dispose();
  }

  async release(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseSights();
    this.releaseFrames();
    this.orbit?.dispose();
    this.skyline?.dispose();
    this.beacon?.dispose();
    this.stormRain?.dispose();
    this.stormRain = null;
    this.nextEffects?.dispose();
    this.nextEffects = null;
    this.nextMaterials?.dispose();
    this.nextMaterials = null;
    this.nextFilmCam?.dispose();
    this.nextFilmCam = null;
    this.letGoOfTextures();
    this.decals.dispose();
    this.floodlights.dispose();
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.casingMesh.geometry.dispose();
    (this.casingMesh.material as THREE.Material).dispose();
    this.slagMat.dispose();
    this.ragdolls.dispose();
    this.roleFx.dispose();
    this.vehicleFx.dispose();
    this.disposeSharedFX();
    this.clustered.dispose();
    await this.pipeline.release();
  }

  /**
   * The art's textures outlive a renderer, and each keeps a listener that holds every renderer it was drawn with.
   * Disposing them drops this one's copies and listeners. The next renderer uploads them again from their pictures.
   */
  private letGoOfTextures(): void {
    this.dot.dispose();
    this.scene.traverse((o) => {
      const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const m of Array.isArray(material) ? material : material ? [material] : []) {
        for (const value of Object.values(m)) {
          if (value instanceof THREE.Texture && !value.isRenderTargetTexture) value.dispose();
        }
      }
    });
  }

  // ------------------------------------------------------------- static scene

  private isNightMap(): boolean {
    return !!this.world.map.look?.night;
  }

  private activeEnv() {
    return (this.isNightMap() ? NIGHT_ENV : MOOD_ENV)[this.mood];
  }

  /** Size and place the refinery skyline ring around the map (GameSky owns fog, sky, clouds & IBL). */
  private fitFog(): void {
    const mb = mapBounds(this.world.map);
    const diag = Math.hypot(mb.maxX - mb.minX, mb.maxZ - mb.minZ);
    const night = this.isNightMap();
    // Broad grazing terrain (e.g. Tailings Basin) needs a slightly higher normalBias to eliminate shadow-acne stripes.
    this.sky.sun.shadow.normalBias = this.world.map.terrain ? 0.095 : 0.045;
    this.sky.sun.shadow.bias = this.world.map.terrain ? -0.00065 : -0.00045;
    this.gradeUniforms.apply(night ? (this.mood === 'storm' ? NIGHT_STORM_GRADE : NIGHT_GRADE) : MOOD_GRADE[this.mood]);
    this.nextBaseExposure = this.gradeUniforms.u0.value.x;
    this.nextMaterials?.setEnvironment(this.mood, night);
    if (this.skyline) {
      this.skyline.group.removeFromParent();
      this.skyline.dispose();
    }
    if (this.orbit) this.orbit.group.removeFromParent();
    this.orbit?.dispose();
    this.orbit = null;
    if (!this.sky.atmosphere.skyMesh.visible) {
      const env = this.activeEnv();
      this.sky.envIntensity = night ? (this.mood === 'storm' ? 0.48 : 0.28) : this.mood === 'storm' ? 0.68 : 0.72;
      this.orbit = new OrbitalBackdrop(this.currentQuality === 'high', this.mood, night);
      this.prePassHidden.add(this.orbit.group);
      this.scene.fog = new THREE.FogExp2(env.fog, env.fogMul / Math.max(95, diag));
    }
    this.skyline = new Skyline(this.dot, diag / 2 + 45, this.currentQuality === 'low');
    this.prePassHidden.add(this.skyline.group);
  }

  private buildLights(): void {
    // Key light (sun/moon), shadows, hemisphere fill & IBL are owned by Fresnel's GameSky.
    // All local lights (bases, lamps, slag, generator cores, relay beacon, vehicles, flashes)
    // live inside ClusteredLightManager: zero shader recompiles, scaled by CLUSTERED_TIER_BUDGETS.
    const mb = mapBounds(this.world.map);
    const night = this.isNightMap();
    for (const end of [0, 1]) {
      const x = end === 0 ? mb.minX + 5 : mb.maxX - 5;
      this.mapLights.push(
        this.clustered.addLight({
          kind: 'point',
          position: [x, 7, 0],
          color: TEAM_COLORS[this.endTeam(end)].light,
          intensity: night ? 42 : 26,
          radius: night ? 32 : 26,
        }),
      );
    }
    // Map work lamps: warm sodium clustered point lights + anchored industrial fixtures + soft volumetric shafts.
    const showShafts = this.pipeline.tier !== 'phone';
    const env = this.activeEnv();
    this.floodlights.uColor.value.setHex(env.shaft);
    this.floodlights.uLevel.value = env.shaftLevel;
    const fixtures: { head: THREE.Vector3; target: THREE.Vector3; mastToY: number | null }[] = [];
    for (const lamp of this.world.map.lamps) {
      const h = Math.max(3, Math.min(12, lamp.y));
      const floorY = this.groundBelow(lamp.x, lamp.y, lamp.z) ?? 0;
      const drop = Math.max(2.5, lamp.y - floorY);
      this.mapLights.push(
        this.clustered.addLight({
          kind: 'point',
          position: [lamp.x, Math.max(floorY + 1.5, lamp.y - 0.3), lamp.z],
          color: this.mood === 'storm' ? 0xcce0ff : 0xffbe7a,
          intensity: h * h * (night ? 0.68 : 0.42),
          radius: Math.max(15, drop * (night ? 2.9 : 2.4)),
        }),
      );
      if (showShafts && drop <= 16) {
        const tx = lamp.x + Math.max(-2.6, Math.min(2.6, -lamp.x * 0.1));
        const tz = lamp.z + Math.max(-2.6, Math.min(2.6, -lamp.z * 0.1));
        const head = new THREE.Vector3(lamp.x, lamp.y, lamp.z);
        const target = new THREE.Vector3(tx, floorY, tz);
        const shaft = this.floodlights.add(head, target);
        shaft.scale.y = head.distanceTo(target) / 13;
        // Anchor open-air lamps with a slim mast down to the floor so zero fixtures float in mid-air.
        fixtures.push({ head, target, mastToY: floorY });
      }
    }
    this.floodlights.setFixtures(fixtures);
  }

  private buildMap(): void {
    this.tug = undefined;
    // Its own set pieces, at fixed places.
    if (this.world.map.id === 'nightfall') {
      this.addLevel(gantries(this.world.map,this.currentQuality === 'high'));
      this.addLevel(servicePlates(this.world.map));
      this.tug = freighter();
      this.addLevel(this.tug);
    }
    const carts = artReady() && art('prop_ore_cart') !== null;
    // With the map kit loaded, every box is skinned by dressMap (baked surfaces +
    // edge trims, docs/ASSETS.md) and the grey-box procedural textures are skipped entirely.
    const kit = mapKit();
    if (kit) {
      const dressed = dressMap(this.world.map, kit, {
        detailed: this.currentQuality === 'high',
        mergeCast: this.pipeline.tier === 'phone',
        clustered: this.clustered,
        skip: (b) => (b.kind === 'hauler' && carts) || isTerrainEdge(this.world.map, b),
        teamOf: (t) => this.endTeam(t),
        overrideMaterial: this.nextMaterials
          ? (k, surf) => this.nextMaterials!.overrideForKit(k, surf, this.clustered, this.pipeline.tier === 'phone')
          : undefined,
      });
      dressed.traverse((c) => {
        // Trim geometry and every kit texture are shared: don't let buildLevel dispose them.
        if ((c as THREE.InstancedMesh).isInstancedMesh) c.userData.art = true;
        else c.userData.sharedTexture = true;
      });
      this.addLevel(dressed);
    } else {
      const stdNode = (opts: THREE.MeshStandardNodeMaterialParameters) => {
        const m = new THREE.MeshStandardNodeMaterial(opts);
        addClusteredLighting(m, this.clustered);
        return m;
      };
      const concTex = concrete();
      const phone = this.pipeline.tier === 'phone';
      const nm = this.nextMaterials;
      const conc = nm ? nm.fallbackMaterial('conc', 'concrete', null, this.clustered, phone) : stdNode({ map: concTex, roughness: 0.92, metalness: 0.05 });
      const wallMat = nm ? nm.fallbackMaterial('wall', 'brushed_aluminum', 0x4a4e54, this.clustered, phone) : stdNode({ map: steelPanels('#4a4e54', 3), roughness: 0.7, metalness: 0.55 });
      const towerMat = nm ? nm.fallbackMaterial('tower', 'painted_chipped', 0x5a5650, this.clustered, phone) : stdNode({ map: steelPanels('#5a5650', 4), roughness: 0.7, metalness: 0.5 });
      const teamSteel = [
        nm ? nm.fallbackMaterial('team0', 'painted_chipped', 0x2c4670, this.clustered, phone) : stdNode({ map: steelPanels('#2c4670', 5), roughness: 0.65, metalness: 0.5 }),
        nm ? nm.fallbackMaterial('team1', 'painted_chipped', 0x9c9a94, this.clustered, phone) : stdNode({ map: steelPanels('#9c9a94', 6), roughness: 0.65, metalness: 0.45 }),
      ];
      const haz = stdNode({ map: hazard(), roughness: 0.7, metalness: 0.2 });
      const grate = nm ? nm.fallbackMaterial('grate', 'rust', 0x62666b, this.clustered, phone) : stdNode({ map: grating(), roughness: 0.6, metalness: 0.7 });
      const crates = ['#9c4a24', '#2f6b6b', '#a8861e', '#5b6b2a'].map(
        (c, i) => nm ? nm.fallbackMaterial(`crate${i}`, 'painted_chipped', parseInt(c.slice(1), 16), this.clustered, phone) : stdNode({ map: container(c, 9 + i), roughness: 0.75, metalness: 0.35 }),
      );
      const pillarMat = nm ? nm.fallbackMaterial('pillar', 'brushed_aluminum', 0x3a3d42, this.clustered, phone) : stdNode({ map: steelPanels('#3a3d42', 8), roughness: 0.6, metalness: 0.7 });
      const haulerMat = nm ? nm.fallbackMaterial('hauler', 'rust', 0x7a4e26, this.clustered, phone) : stdNode({ map: steelPanels('#7a4e26', 12), roughness: 0.8, metalness: 0.4 });
      const oreMat = stdNode({ map: concTex, color: 0x5a4c40, roughness: 1, metalness: 0 });
      const tankMat = nm ? nm.fallbackMaterial('tank', 'brushed_aluminum', 0x6c7074, this.clustered, phone) : stdNode({ map: steelPanels('#6c7074', 13), roughness: 0.55, metalness: 0.65 });
      const rockMat = stdNode({ map: concTex, color: 0x7a6656, roughness: 1, metalness: 0 });
      let crateI = 0;
      // Static boxes are merged into one mesh per material (a few draw calls instead of hundreds).
      const buckets = new Map<string, { mat: THREE.Material; cast: boolean; parts: THREE.BufferGeometry[] }>();

      for (const b of this.world.map.boxes) {
        if (b.kind === 'hauler' && carts) continue; // drawn as ore carts (buildDressing)
        if (b.kind === 'slag') continue; // drawn as a glowing pool below
        if (isTerrainEdge(this.world.map, b)) continue; // the terrain skirt is the visible boundary
        let mats: THREE.Material | THREE.Material[];
        const side = (top: THREE.Material, sides: THREE.Material, bottom = sides) => [sides, sides, top, bottom, sides, sides];
        const team = b.team >= 0 ? teamSteel[b.team] : towerMat;
        switch (b.kind) {
          case 'floor':
            mats = conc;
            break;
          case 'wall':
            mats = wallMat;
            break;
          case 'deck':
            mats = side(grate, team);
            break;
          case 'step':
            mats = side(grate, team);
            break;
          case 'tower':
            mats = side(conc, towerMat);
            break;
          case 'catwalk':
            mats = side(grate, haz, team);
            break;
          case 'crate':
            mats = crates[crateI++ % crates.length];
            break;
          case 'pillar':
            mats = pillarMat;
            break;
          case 'cover':
            mats = side(haz, conc);
            break;
          case 'hauler':
            mats = side(oreMat, haulerMat);
            break;
          case 'tank':
            mats = side(towerMat, tankMat);
            break;
          case 'roof':
            mats = side(towerMat, wallMat);
            break;
          case 'door':
            mats = haz;
            break;
          case 'rock':
            mats = rockMat;
            break;
          case 'generator':
          case 'console':
          case 'tube':
          case 'turret':
          case 'relay':
            // Drawn as live objective props (buildObjectives); the collision box stays plain underneath.
            mats = side(haz, pillarMat);
            break;
        }
        const cast = b.kind !== 'floor' && b.kind !== 'wall';
        const raw = boxGeometry(b);
        const geo = raw.toNonIndexed();
        raw.dispose();
        for (const g of geo.groups) {
          const mat = Array.isArray(mats) ? mats[g.materialIndex ?? 0] : mats;
          const k = `${mat.uuid}:${cast}`;
          let bucket = buckets.get(k);
          if (!bucket) buckets.set(k, (bucket = { mat, cast, parts: [] }));
          bucket.parts.push(sliceGeometry(geo, g.start, g.count));
        }
        geo.dispose();
      }
      for (const bk of buckets.values()) {
        const mesh = new THREE.Mesh(mergeParts(bk.parts), bk.mat);
        for (const p of bk.parts) p.dispose();
        mesh.castShadow = bk.cast;
        mesh.receiveShadow = true;
        mesh.userData.sharedTexture = true;
        this.addLevel(mesh);
      }
      // Dispose any unused grey-box materials created above that didn't enter a bucket.
      const usedMats = new Set([...buckets.values()].map((b) => b.mat));
      for (const m of [conc, wallMat, towerMat, ...teamSteel, haz, grate, ...crates, pillarMat, haulerMat, oreMat, tankMat, rockMat]) {
        if (!usedMats.has(m)) m.dispose();
      }
    }

    if (this.world.map.terrain) {
      const tm = terrainMesh(this.world.map.terrain, this.clustered);
      tm.userData.sharedTexture = true;
      this.addLevel(tm);
    }

    // Decor (no collision): light strips along the walls, merged by colour.
    const stripBuckets = new Map<number, THREE.BufferGeometry[]>();
    const strip = (color: number, x0: number, y: number, z0: number, x1: number, z1: number, t = 0.25) => {
      const raw = new THREE.BoxGeometry(Math.max(t, Math.abs(x1 - x0)), t, Math.max(t, Math.abs(z1 - z0)));
      raw.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
      const g = raw.toNonIndexed();
      raw.dispose();
      let list = stripBuckets.get(color);
      if (!list) stripBuckets.set(color, (list = []));
      list.push(g);
    };
    // Slag pits: animated fBm magma fissures + clustered molten glow + rising ember sprites.
    this.clearSlagLights();
    this.slagPits = [];
    for (const b of this.world.map.boxes) {
      if (b.kind !== 'slag') continue;
      const w = b.max.x - b.min.x;
      const d = b.max.z - b.min.z;
      const pool = new THREE.Mesh(
        new THREE.BoxGeometry(w, b.max.y - b.min.y, d),
        this.slagMat,
      );
      pool.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2);
      this.hideFromPrePass(pool);
      pool.userData.slag = true;
      pool.userData.sharedMaterial = true;
      this.addLevel(pool);
      this.slagPits.push({ x0: b.min.x, x1: b.max.x, y: b.max.y, z0: b.min.z, z1: b.max.z });
      this.slagLights.push(
        this.clustered.addLight({
          kind: 'point',
          position: [pool.position.x, b.max.y + 2.5, pool.position.z],
          color: 0xff6218,
          intensity: 58,
          radius: Math.max(18, Math.max(w, d) * 1.4),
        }),
      );
    }
    const mb = mapBounds(this.world.map);
    if (!this.world.map.terrain) {
      // Arena walls get light strips; open terrain has no walls to put them on.
      const sx = (mb.maxX - mb.minX) * 0.28;
      strip(0xff9a40, -sx, 7, mb.minZ + 0.1, sx, mb.minZ + 0.1);
      strip(0xff9a40, -sx, 7, mb.maxZ - 0.1, sx, mb.maxZ - 0.1);
      const sz = (mb.maxZ - mb.minZ) * 0.41;
      strip(TEAM_COLORS[this.endTeam(0)].light, mb.minX + 0.1, mb.top - 1, -sz, mb.minX + 0.1, sz);
      strip(TEAM_COLORS[this.endTeam(1)].light, mb.maxX - 0.1, mb.top - 1, -sz, mb.maxX - 0.1, sz);
    }
    // Keep the two base lights synchronized when assault sides swap.
    for (let end = 0; end < 2 && end < this.mapLights.length; end++) {
      this.mapLights[end].setColor(TEAM_COLORS[this.endTeam(end)].light);
    }
    for (const b of this.world.map.boxes) {
      // Team-lit front edge on base decks, hazard-yellow edges on towers.
      if (b.kind === 'deck' && b.team >= 0) {
        const x = Math.abs(b.min.x) < Math.abs(b.max.x) ? b.min.x : b.max.x;
        strip(TEAM_COLORS[b.team].light, x, b.max.y + 0.05, b.min.z, x, b.max.z, 0.12);
      } else if (b.kind === 'tower' && b.min.y === 0) {
        strip(0xd9a400, b.min.x, b.max.y + 0.05, b.min.z, b.min.x, b.max.z, 0.12);
        strip(0xd9a400, b.max.x, b.max.y + 0.05, b.min.z, b.max.x, b.max.z, 0.12);
      }
    }
    for (const [color, parts] of stripBuckets) {
      const mesh = new THREE.Mesh(mergeParts(parts), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 2.2 }));
      for (const p of parts) p.dispose();
      this.addLevel(mesh);
    }

    const sign = (end: number) =>
      this.endTeam(end) === 0 ? this.addSign(0, 'LOCAL 9', 'WE KEEP IT RUNNING', end) : this.addSign(1, 'CASSIUS ORE', 'SAFETY · OUTPUT · COMPLIANCE', end);
    // Team signs at each end (not on the Firing Range: nobody's base).
    if (!this.world.map.practice && !this.world.map.terrain) {
      sign(0);
      sign(1);
    }
  }

  private addSign(team: number, title: string, sub: string, end = team): void {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const tc = TEAM_COLORS[team];
    ctx.fillStyle = team === 0 ? '#1d3561' : '#e9e7e1';
    ctx.fillRect(0, 0, 1024, 256);
    ctx.fillStyle = team === 0 ? '#ffb347' : '#b3242b';
    ctx.fillRect(0, 0, 1024, 18);
    ctx.fillRect(0, 238, 1024, 18);
    ctx.font = team === 0 ? 'bold 130px Impact, "Arial Black", sans-serif' : 'bold 120px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = team === 0 ? '#f2efe6' : '#1d1d1f';
    ctx.fillText(title, 512, 118);
    ctx.font = 'bold 34px Arial, sans-serif';
    ctx.fillStyle = team === 0 ? '#ffb347' : '#b3242b';
    ctx.fillText(sub, 512, 205);
    if (team === 0) {
      // Hand-painted look: scuffs.
      for (let i = 0; i < 200; i++) {
        ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.15})`;
        ctx.fillRect(Math.random() * 1024, Math.random() * 256, Math.random() * 30, Math.random() * 4);
      }
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 3.5),
      new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.35, roughness: 0.8 }),
    );
    const mb = mapBounds(this.world.map);
    const x = end === 0 ? mb.minX + 0.05 : mb.maxX - 0.05;
    m.position.set(x, mb.top - 3.8, 0);
    m.rotation.y = end === 0 ? Math.PI / 2 : -Math.PI / 2;
    this.addLevel(m);
    void tc;
  }

  private buildPickups(): void {
    const list = this.world.pickups;
    if (!list.length) return;
    // One InstancedMesh for every pickup ring on the map (emissive glow updated only when availability flips).
    const ringGeo = this.pickupRingGeo.clone();
    const glowArr = new Float32Array(list.length * 3);
    const glowAttr = new THREE.InstancedBufferAttribute(glowArr, 3);
    ringGeo.setAttribute('aRingGlow', glowAttr);
    const ringMat = new THREE.MeshStandardNodeMaterial({ color: 0x1c1d20, metalness: 0.6, roughness: 0.4 });
    ringMat.emissiveNode = attribute('aRingGlow', 'vec3');
    const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, list.length);
    ringMesh.name = 'pickup_rings';
    ringMesh.receiveShadow = true;
    ringMesh.frustumCulled = false;
    const avail: boolean[] = [];
    const hex: number[] = [];
    const tmpM = new THREE.Matrix4();
    const col = this.pickupTmpCol;
    list.forEach((pk, i) => {
      const base = pk.def.pos.y;
      tmpM.makeTranslation(pk.def.pos.x, base + 0.04, pk.def.pos.z);
      ringMesh.setMatrixAt(i, tmpM);
      const h = PICKUP_GLOW[pk.def.kind];
      hex.push(h);
      avail.push(pk.available);
      col.setHex(h).multiplyScalar(pk.available ? 0.65 : 0.1);
      glowArr[i * 3] = col.r;
      glowArr[i * 3 + 1] = col.g;
      glowArr[i * 3 + 2] = col.b;
    });
    ringMesh.instanceMatrix.needsUpdate = true;
    glowAttr.needsUpdate = true;
    this.addLevel(ringMesh);
    this.pickupRings = { mesh: ringMesh, glow: glowAttr, avail, hex };

    // Merge all pickup items by canonical PBR state (~3–5 draws total across 40+ pickups):
    // per-part base colour and emissive radiance live in vertex attributes (`color`, `aPickupEmissive`).
    interface TemplatePart {
      geo: THREE.BufferGeometry;
      mat: THREE.Material;
      local: THREE.Matrix4;
    }
    const matKeyOf = (mat: THREE.Material): string => {
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial) {
        const sharedTex = /^(dark|steel|hazard)$/.test(sm.name);
        const mapSig = sm.map ? (sharedTex ? `${sm.name}:${(sm.map.image as { width?: number } | undefined)?.width ?? 0}x${(sm.map.image as { height?: number } | undefined)?.height ?? 0}` : sm.map.uuid) : '';
        return `std|${mapSig}|${sm.transparent ? 1 : 0}|${sm.side}`;
      }
      const bm = mat as THREE.MeshBasicMaterial;
      if (bm.isMeshBasicMaterial) {
        const mapSig = bm.map ? bm.map.uuid : '';
        return `bas|${mapSig}|${bm.transparent ? 1 : 0}|${bm.wireframe ? 1 : 0}|${bm.side}`;
      }
      return mat.uuid;
    };
    const templates = new Map<string, TemplatePart[]>();
    const buckets = new Map<
      string,
      { mat: THREE.Material; geos: THREE.BufferGeometry[]; ranges: Map<number, [number, number]>; verts: number }
    >();
    const toNodePickupMat = (mat: THREE.Material): THREE.Material => {
      const meta = attribute('aPickupMeta', 'vec4');
      const on = attribute('aPickupOn', 'float');
      const ang = this.uTime.mul(1.4).add(meta.w);
      const cs = cos(ang);
      const sn = sin(ang);
      const lp = positionLocal;
      const rx = lp.x.mul(cs).add(lp.z.mul(sn));
      const rz = lp.z.mul(cs).sub(lp.x.mul(sn));
      const bob = sin(this.uTime.mul(2.0).add(meta.w)).mul(0.08);
      const animPos = vec3(rx, lp.y, rz).mul(on).add(vec3(meta.x, meta.y.add(bob), meta.z));
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial) {
        const pbr = attribute('aPickupPbr', 'vec2');
        const nm = new THREE.MeshStandardNodeMaterial({
          color: 0xffffff,
          roughness: 1,
          metalness: 1,
          emissive: 0xffffff,
          emissiveIntensity: 1,
          map: sm.map,
          vertexColors: true,
          transparent: sm.transparent,
          opacity: sm.opacity,
          side: sm.side,
        });
        nm.name = sm.name || 'pickup_std';
        nm.positionNode = animPos;
        nm.roughnessNode = pbr.x;
        nm.metalnessNode = pbr.y;
        nm.emissiveNode = attribute('aPickupEmissive', 'vec3');
        return nm;
      }
      const bm = mat as THREE.MeshBasicMaterial;
      const nm = new THREE.MeshBasicNodeMaterial({
        color: 0xffffff,
        map: bm.map,
        vertexColors: true,
        transparent: bm.transparent,
        opacity: bm.opacity,
        wireframe: bm.wireframe,
        side: bm.side,
      });
      nm.name = bm.name || 'pickup_bas';
      nm.positionNode = animPos;
      return nm;
    };
    list.forEach((pk, pkIdx) => {
      const kind = pk.def.kind;
      let tpl = templates.get(kind);
      if (!tpl) {
        const g = buildPickup(kind);
        g.updateMatrixWorld(true);
        tpl = [];
        g.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || Array.isArray(m.material)) return;
          tpl!.push({ geo: m.geometry, mat: m.material, local: m.matrixWorld.clone() });
        });
        templates.set(kind, tpl);
      }
      const ox = pk.def.pos.x;
      const oy = pk.def.pos.y + 0.7;
      const oz = pk.def.pos.z;
      const onVal = pk.available ? 1 : 0;
      for (const part of tpl) {
        const key = matKeyOf(part.mat);
        let bk = buckets.get(key);
        if (!bk) buckets.set(key, (bk = { mat: part.mat, geos: [], ranges: new Map(), verts: 0 }));
        const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
        const sm = part.mat as THREE.MeshStandardMaterial;
        const bm = part.mat as THREE.MeshBasicMaterial;
        const srcHasColor = !!sm.vertexColors;
        for (const attrName of Object.keys(g.attributes)) {
          if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv' && !(srcHasColor && attrName === 'color')) g.deleteAttribute(attrName);
        }
        if (!g.getAttribute('normal')) g.computeVertexNormals();
        const vc = g.getAttribute('position').count;
        if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(vc * 2), 2));
        const baseCol = sm.isMeshStandardMaterial ? sm.color : bm.isMeshBasicMaterial ? bm.color : null;
        const br = baseCol ? baseCol.r : 1;
        const bg = baseCol ? baseCol.g : 1;
        const bb = baseCol ? baseCol.b : 1;
        const existingCol = srcHasColor ? g.getAttribute('color') : null;
        const colArr = new Float32Array(vc * 3);
        if (existingCol) {
          for (let k = 0; k < vc; k++) {
            colArr[k * 3] = existingCol.getX(k) * br;
            colArr[k * 3 + 1] = existingCol.getY(k) * bg;
            colArr[k * 3 + 2] = existingCol.getZ(k) * bb;
          }
        } else {
          for (let k = 0; k < vc; k++) {
            colArr[k * 3] = br;
            colArr[k * 3 + 1] = bg;
            colArr[k * 3 + 2] = bb;
          }
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        g.applyMatrix4(part.local);
        const metaArr = new Float32Array(vc * 4);
        const onArr = new Float32Array(vc);
        for (let k = 0; k < vc; k++) {
          metaArr[k * 4] = ox;
          metaArr[k * 4 + 1] = oy;
          metaArr[k * 4 + 2] = oz;
          metaArr[k * 4 + 3] = pkIdx;
          onArr[k] = onVal;
        }
        g.setAttribute('aPickupMeta', new THREE.Float32BufferAttribute(metaArr, 4));
        g.setAttribute('aPickupOn', new THREE.Float32BufferAttribute(onArr, 1));
        if (sm.isMeshStandardMaterial) {
          const er = sm.emissive.r * sm.emissiveIntensity;
          const eg = sm.emissive.g * sm.emissiveIntensity;
          const eb = sm.emissive.b * sm.emissiveIntensity;
          const emArr = new Float32Array(vc * 3);
          for (let k = 0; k < vc; k++) {
            emArr[k * 3] = er;
            emArr[k * 3 + 1] = eg;
            emArr[k * 3 + 2] = eb;
          }
          g.setAttribute('aPickupEmissive', new THREE.Float32BufferAttribute(emArr, 3));
          const pbrArr = new Float32Array(vc * 2);
          for (let k = 0; k < vc; k++) {
            pbrArr[k * 2] = sm.roughness;
            pbrArr[k * 2 + 1] = sm.metalness;
          }
          g.setAttribute('aPickupPbr', new THREE.Float32BufferAttribute(pbrArr, 2));
        }
        const prev = bk.ranges.get(pkIdx);
        bk.ranges.set(pkIdx, prev ? [prev[0], bk.verts + vc] : [bk.verts, bk.verts + vc]);
        bk.verts += vc;
        bk.geos.push(g);
      }
    });
    for (const bk of buckets.values()) {
      const merged = mergeGeometries(bk.geos, false);
      for (const g of bk.geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, toNodePickupMat(bk.mat));
      mesh.name = 'pickup_items';
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      mesh.userData.sharedTexture = true;
      this.addLevel(mesh);
      this.pickupMerged.push({ onAttr: merged.getAttribute('aPickupOn') as THREE.BufferAttribute, ranges: bk.ranges });
    }
  }

  private addFrame(p: Player): void {
    const f = buildFrame(p.team, this.currentQuality === 'high', this.pipeline.tier === 'phone');
    this.scene.add(f.root);
    this.frames[p.id] = f;
    this.frameTeam[p.id] = p.team === 1 ? 1 : 0;
  }

  // ------------------------------------------------------------------ effects

  private particle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    color: number,
    life: number,
    s0: number,
    s1: number,
    opts: { gravity?: number; drag?: number; alpha?: number; additive?: boolean } = {},
  ): void {
    let p = this.freeParticles.pop();
    if (!p) {
      if (this.particles.length >= MAX_PARTICLES) return;
      p = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), r: 1, g: 1, b: 1, life: 0, max: 1, s0: 1, s1: 1, gravity: 0, drag: 0, alpha: 1, additive: true };
    }
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.life = p.max = life;
    p.s0 = s0;
    p.s1 = s1;
    p.gravity = opts.gravity ?? 0;
    p.drag = opts.drag ?? 0;
    p.alpha = opts.alpha ?? 1;
    this.partColor.setHex(color);
    p.additive = opts.additive !== false;
    // Additive sparks and flashes go over the bloom threshold; smoke stays matte.
    if (p.additive) this.partColor.multiplyScalar(HDR);
    p.r = this.partColor.r;
    p.g = this.partColor.g;
    p.b = this.partColor.b;
    this.particles.push(p);
  }

  private burst(pos: THREE.Vector3, n: number, color: number, speed: number, life: number, size: number, gravity = 0, additive = true): void {
    for (let i = 0; i < n; i++) {
      tmpP1.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(speed * (0.3 + Math.random() * 0.7));
      this.particle(pos, tmpP1, color, life * (0.6 + Math.random() * 0.6), size, size * 0.3, { gravity, drag: 1.5, additive });
    }
  }

  private smoke(pos: THREE.Vector3, n: number, size: number, life: number, color = 0x3a3836): void {
    for (let i = 0; i < n; i++) {
      tmpP1.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).multiplyScalar(2);
      this.particle(pos, tmpP1, color, life * (0.7 + Math.random() * 0.6), size * 0.6, size * 1.8, { drag: 1, alpha: 0.5, additive: false });
    }
  }

  /** A blast's lasting marks: scorch/plasma decal on the floor below, a shockwave ring along it, shrapnel sparks. */
  private blastMarks(pos: THREE.Vector3, radius: number, color: number, shrapnel: boolean, plasma = false): void {
    const g = this.groundBelow(pos.x, pos.y + 0.2, pos.z);
    if (g !== null && pos.y - g < radius * 0.7) {
      const sz = Math.min(4.8, radius * 1.05);
      this.decals.spawn({
        kind: plasma ? 'plasma' : 'scorch',
        x: pos.x,
        y: g,
        z: pos.z,
        nx: 0,
        ny: 1,
        nz: 0,
        angle: Math.random() * Math.PI * 2,
        width: sz,
        length: sz,
        life: 24,
        color: plasma ? color : 0xffffff,
      });
      this.waves.emit(tmpP1.set(pos.x, g + 0.08, pos.z), radius * 1.1, color);
    }
    // A white-hot core that pops and fades before the fireball sprites take over.
    this.particle(pos, tmpZero, plasma ? 0xdff8ff : 0xffe0b0, 0.12, radius * 0.35, radius * 0.72, { alpha: 0.92 });
    if (shrapnel) this.sparks.emit(pos, tmpP2.set(0, 0.4, 0), 26, 22, 0xffc070, 1.6, 0.55, 0.025);
  }

  private beam(from: THREE.Vector3, to: THREE.Vector3, color: number, width: number, life: number): void {
    let b = this.beams.find((x) => x.life <= 0);
    if (!b) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(this.unitBox, mat);
      this.scene.add(mesh);
      b = { mesh, mat, life: 0, max: 1 };
      this.beams.push(b);
    }
    const len = from.distanceTo(to);
    b.mesh.position.copy(from).add(to).multiplyScalar(0.5);
    b.mesh.lookAt(to);
    b.mesh.scale.set(width, width, len);
    b.mat.color.setHex(color).multiplyScalar(HDR);
    b.mat.opacity = 1;
    b.mesh.visible = true;
    b.life = b.max = life;
  }

  private flash(pos: THREE.Vector3, color: number, peak: number, life: number): void {
    const f = this.flashLights.reduce((a, b) => (a.life < b.life ? a : b));
    f.light.setPosition(pos.x, pos.y, pos.z);
    f.light.setColor(color);
    f.light.enabled = true;
    f.light.radius = Math.max(10, Math.min(30, 10 + peak * 0.14));
    f.peak = peak * 1.4;
    f.life = f.max = life;
  }

  private spawnDebris(p: Player): void {
    const teamColor = TEAM_COLORS[p.team]?.plate ?? TEAM_COLORS[0].plate;
    const darkColor = 0x2c2e31;
    for (let i = 0; i < 9; i++) {
      if (this.debris.length >= this.debrisCap) this.debris.shift();
      const s = 0.15 + Math.random() * 0.25;
      this.debris.push({
        pos: new THREE.Vector3(p.pos.x + (Math.random() - 0.5) * 0.6, p.pos.y + 0.4 + Math.random() * 1.3, p.pos.z + (Math.random() - 0.5) * 0.6),
        vel: new THREE.Vector3((Math.random() - 0.5) * 7 + p.vel.x * 0.4, 3 + Math.random() * 5, (Math.random() - 0.5) * 7 + p.vel.z * 0.4),
        rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        spin: new THREE.Vector3(Math.random() * 10, Math.random() * 10, Math.random() * 10),
        life: 4 + Math.random() * 2,
        floor: p.pos.y,
        sx: s,
        sy: s * 0.8,
        sz: s * 1.2,
        color: i % 2 === 0 ? teamColor : darkColor,
      });
    }
  }

  private ejectCasing(weapon: number, duplex: boolean): void {
    if (weapon !== W.Carbine && weapon !== W.Scatter && weapon !== W.Pistol && weapon !== W.Smg) return;
    if (this.casings.length >= this.casingCap) this.casings.shift();
    const vw = this.viewWeapons[weapon];
    vw.muzzle.getWorldPosition(tmpV);
    const camRight = tmpP1.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const camUp = tmpP2.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const pos = tmpV.clone().addScaledVector(camRight, 0.05).addScaledVector(camUp, -0.02);
    const vel = camRight
      .clone()
      .multiplyScalar(1.8 + Math.random() * 1.1)
      .addScaledVector(camUp, 1.3 + Math.random() * 0.9);
    const color = weapon === W.Scatter ? 0xc83a2c : weapon === W.Carbine ? (duplex ? 0xffb347 : 0x5cd6ff) : 0xdcb464;
    const floor = this.groundBelow(pos.x, pos.y + 0.1, pos.z) ?? pos.y - 1.4;
    this.casings.push({
      pos,
      vel,
      rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: new THREE.Vector3(10 + Math.random() * 14, 6 + Math.random() * 10, 8 + Math.random() * 12),
      life: 1.4 + Math.random() * 0.4,
      floor,
      color,
    });
  }

  private triggerHitPunch(amt: number): void {
    if (this.combatMotion <= 0) return;
    this.hitPunchAmt = Math.max(this.hitPunchAmt, amt * this.combatMotion);
    this.hitPunchT = 0.095;
    this.feel?.impact(Math.min(1, amt));
  }

  private poseGauntlets(me: Player): void {
    tintViewGauntlets(this.gauntlets, me.team);
    const cooking = me.cookT >= 0;
    const { left, right } = this.gauntlets;
    if (me.weapon === W.Blade) {
      right.position.set(0.05, -0.14, 0.16);
      right.rotation.set(-0.2, 0.35, -0.35);
      left.visible = cooking;
    } else if (me.weapon === W.Pistol) {
      right.position.set(0.0, -0.16, 0.14);
      right.rotation.set(0.08, 0.05, -0.05);
      left.position.set(-0.1, -0.19, 0.11);
      left.rotation.set(0.18, -0.45, 0.35);
      left.visible = true;
    } else {
      const pump = me.weapon === W.Scatter ? Math.max(0, this.combat.z) * 0.8 : 0;
      right.position.set(0.015, -0.145, 0.13);
      right.rotation.set(0.04, 0.04, -0.06);
      left.position.set(-0.088, -0.155, -0.17 + pump);
      left.rotation.set(0.14, -0.44, 0.36);
      left.visible = true;
    }
    if (cooking) {
      left.visible = true;
      left.position.set(-0.34, -0.12, -0.12);
      left.rotation.set(0.35, -0.2, 0.25);
    }
  }

  private gunTip(p: Player): THREE.Vector3 {
    // The GLB frame's arm-cannon muzzle, as posed in the last rendered frame.
    const f = this.frames[p.id];
    if (f?.muzzle && f.root.visible) return f.muzzle.getWorldPosition(new THREE.Vector3());
    const sy = Math.sin(p.yaw);
    const cy = Math.cos(p.yaw);
    const eyeY = p.pos.y + p.height - 0.35;
    return new THREE.Vector3(p.pos.x - sy * 0.9 + cy * 0.45, eyeY - 0.1 + Math.sin(p.pitch) * 0.9, p.pos.z - cy * 0.9 - sy * 0.45);
  }

  private resetCombat(viewId = -1): void {
    this.combat.reset();
    this.sway.reset();
    this.combatView = viewId;
    this.muzzleT = this.shake = 0;
    this.swingT = 9;
  }

  /** React to one tick's events. `viewId` = whose eyes we're looking through (-1 none). */
  consume(events: GameEvent[], viewId: number): void {
    if (viewId !== this.combatView) this.resetCombat(viewId);
    const w = this.world;
    for (const e of events) {
      switch (e.type) {
        case 'fire': {
          const p = w.players[e.p];
          const pf = this.frames[e.p];
          if (pf) animFire(pf.anim, e.weapon, e.alt);
          if (e.weapon === W.Blade) {
            if (e.p === viewId) {
              this.swingT = 0;
              this.swingAlt = e.alt;
              this.swingSide = -this.swingSide;
            }
            break;
          }
          if (e.p === viewId) {
            this.muzzleT = 0.055;
            const duplex = e.weapon === W.Carbine && !!w.settings.roles && usesDuplex(p);
            this.combat.fire(e.weapon, e.alt, duplex);
            this.ejectCasing(e.weapon, duplex);
            // Subtle barrel smoke wisp after firing.
            const vw = this.viewWeapons[e.weapon];
            if (vw && e.weapon !== W.Rail) {
              vw.muzzle.getWorldPosition(tmpV);
              this.particle(tmpV, tmpP1.set(0, 0.45, 0), 0x8b9098, 0.28, 0.06, 0.22, { alpha: 0.28, additive: false, drag: 1.5 });
            }
          } else {
            const tip = this.gunTip(p);
            this.particle(tip, new THREE.Vector3(), 0xffc870, 0.06, 0.5, 0.2);
          }
          const fc = e.weapon === W.Pistol ? 0x7fdcff : e.weapon === W.Rail ? 0xb070ff : e.weapon === W.Smg ? 0xb8ff70 : e.weapon === W.Mortar ? 0x6fb8ff : 0xffb060;
          if ((e.weapon !== W.Carbine && e.weapon !== W.Smg) || e.alt) this.flash(e.p === viewId ? this.camera.position : this.gunTip(p), fc, e.weapon === W.Pistol ? 4 : e.weapon === W.Rail ? 10 : 6, 0.08);
          break;
        }
        case 'tracer': {
          const p = w.players[e.p];
          let from: THREE.Vector3;
          if (e.p === viewId) {
            const vw = this.viewWeapons[p.weapon];
            vw.muzzle.getWorldPosition(tmpV);
            // Viewmodel is parented directly to the main camera under Fresnel's single-pass WebGPU pipeline.
            from = tmpV.clone();
          } else {
            from = this.gunTip(p);
          }
          const to = new THREE.Vector3(e.to.x, e.to.y, e.to.z);
          // A ricochet dart's second leg starts at the wall it bounced off, not the gun.
          if (e.weapon === W.Smg && e.alt && Math.hypot(e.from.x - p.pos.x, e.from.z - p.pos.z) > 1.5) from = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
          if (e.weapon === W.Carbine && w.settings.roles && usesDuplex(p)) this.beam(from, to, 0xffbc3a, 0.028, 0.09);
          else if (e.weapon === W.Carbine) this.beam(from, to, p.team === 0 ? 0x4fc8ff : 0xff5a3a, 0.035, 0.07);
          else if (e.weapon === W.Smg) this.beam(from, to, e.alt ? 0xe8ff60 : 0xa8ff50, 0.018, e.alt ? 0.1 : 0.05);
          else if (e.weapon === W.Rail) this.railTrail(from, to, e.alt);
          else if (e.weapon === W.Pistol) this.beam(from, to, 0x9fe8ff, e.alt ? 0.025 : 0.03, e.alt ? 0.06 : 0.12);
          else if (e.alt) this.beam(from, to, 0xfff0b0, 0.09, 0.25);
          else this.beam(from, to, 0xffa040, 0.02, 0.06);
          break;
        }
        case 'vehicleShot': {
          // The Bastion's autocannon: a heavy tracer, a muzzle flash, a puff where it lands.
          const v = w.vehicleById(e.id);
          const from = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
          const to = new THREE.Vector3(e.to.x, e.to.y, e.to.z);
          this.beam(from, to, v?.team === 1 ? 0xffb070 : 0xa0e0ff, 0.05, 0.08);
          this.particle(from, new THREE.Vector3(), 0xffe0a0, 0.25, 0.6, 0.06);
          this.particle(to, new THREE.Vector3(0, 1.5, 0), 0xffc070, 0.25, 0.3, 0.15);
          this.flash(from, 0xffc070, 10, 0.06);
          this.vehicleFx.recoil(e.id);
          break;
        }
        case 'sentryShot': {
          const s = w.sentries.find((x) => x.id === e.id);
          const from = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
          this.beam(from, new THREE.Vector3(e.to.x, e.to.y, e.to.z), s?.team === 1 ? 0xff7a50 : 0x70c8ff, 0.02, 0.05);
          this.particle(from, new THREE.Vector3(), 0xffd090, 0.08, 0.4, 0.05);
          this.roleFx.recoil(e.id);
          break;
        }
        case 'turretShot': {
          const from = new THREE.Vector3(e.from.x, e.from.y, e.from.z);
          const a = w.assault;
          this.beam(from, new THREE.Vector3(e.to.x, e.to.y, e.to.z), a && a.defenders === 1 ? 0xff7a50 : 0x70c8ff, 0.03, 0.06);
          this.particle(from, new THREE.Vector3(), 0xffd090, 0.14, 0.4, 0.05);
          break;
        }
        case 'sentryDown': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.8, e.pos.z);
          this.burst(pos, 24, 0xffc070, 8, 0.5, 0.12, 12);
          this.smoke(pos, 6, 1.2, 1.6);
          this.flash(pos, 0xffa050, 20, 0.25);
          break;
        }
        case 'beacon': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.8, e.pos.z);
          this.burst(pos, e.what === 'down' ? 18 : 10, e.what === 'down' ? 0xff9050 : 0x5ee4ff, 6, 0.45, 0.1, 8);
          if (e.what === 'down') this.smoke(pos, 5, 1.0, 1.3);
          break;
        }
        case 'dropPod': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.25, e.pos.z);
          if (e.phase === 'land') {
            this.waves.emit(pos, 6.2, 0xffe0a8, 0.55);
            this.burst(pos, 28, 0xffb860, 11, 0.55, 0.15, 10);
            this.smoke(pos, 14, 1.8, 2.1, 0x9b8e7e);
            this.flash(pos, 0xffaa50, 75, 0.45);
            const dd = this.camera.position.distanceTo(pos);
            this.shake = Math.max(this.shake, 0.65 * Math.max(0, 1 - dd / 18));
          }
          break;
        }
        case 'repair': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
          this.burst(pos, 4, 0x3ef2b0, 2.6, 0.22, 0.08, 1);
          break;
        }
        case 'vehicleCall': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.6, e.pos.z);
          this.waves.emit(pos, 4.5, 0x60d8ff, 0.48);
          this.burst(pos, 16, 0x80e6ff, 6, 0.45, 0.12, 2);
          break;
        }
        case 'ability': {
          const p = w.players[e.p];
          const c = new THREE.Vector3(p.pos.x, p.pos.y + 1, p.pos.z);
          const team = TEAM_COLORS[p.team]?.light ?? 0xffffff;
          if (e.kind === 'pulse') {
            // Nanite pulse: a green ring along the ground out to its reach, motes rising off everyone in it.
            this.waves.emit(new THREE.Vector3(p.pos.x, p.pos.y + 0.08, p.pos.z), ROLE_TUNING.pulse.radius, 0x60ff9a, 0.6);
            this.burst(c, 30, 0x70ffa8, 3, 0.8, 0.08, -2);
            this.flash(c, 0x60ff9a, 10, 0.3);
          } else if (e.kind === 'bulwark') {
            this.burst(c, 26, team, 4, 0.4, 0.08);
            this.flash(c, team, 12, 0.25);
          } else if (e.kind === 'cloak') {
            this.burst(c, 18, 0xbfd8ff, 2, 0.5, 0.06);
          } else if (e.kind === 'sentry') {
            this.waves.emit(new THREE.Vector3(p.pos.x, p.pos.y + 0.08, p.pos.z), 1.6, team, 0.4);
          }
          break;
        }
        case 'objHit': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
          this.burst(pos, 3, 0x7fe8ff, 6, 0.3, 0.1, 10);
          break;
        }
        case 'assault': {
          // The generator blows. `stage` is the stage that fell (events fire before it advances).
          // A base system shot out: a smaller blast.
          const sv = e.what === 'sysDown' ? this.objs.systems[e.sys] : undefined;
          if (sv) {
            const pos = sv.head ? sv.head.position.clone() : sv.c.clone();
            this.burst(pos, 36, 0xffc070, 10, 0.6, 0.14, 12);
            this.smoke(pos, 10, 1.6, 2.2);
            this.flash(pos, 0xffa050, 30, 0.3);
          }
          const k = e.what === 'objectiveDown' ? this.objs.cores.find((c) => c.stage === e.stage) : undefined;
          if (k) {
            this.burst(k.c, 60, 0x7fe8ff, 16, 0.8, 0.2, 8);
            this.burst(k.c, 30, 0xffd080, 10, 0.6, 0.18, 12);
            this.smoke(k.c, 20, 2.4, 3);
            this.flash(k.c, 0x7fe8ff, 80, 0.6);
            const d = this.camera.position.distanceTo(k.c);
            this.shake = Math.max(this.shake, 0.8 * Math.max(0, 1 - d / 40));
          }
          break;
        }
        case 'breach': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
          this.burst(pos, 28, 0xffb537, 13, 0.55, 0.16, 9);
          this.smoke(pos, 10, 1.5, 2.5, 0x605e64);
          this.flash(pos, 0xff8222, 44, 0.32);
          const d = this.camera.position.distanceTo(pos);
          this.shake = Math.max(this.shake, 0.26 * Math.max(0, 1 - d / 19));
          if (d < 16) this.triggerHitPunch(0.65);
          break;
        }
        case 'impact': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
          const n = new THREE.Vector3(e.normal.x, e.normal.y, e.normal.z);
          const rail = e.weapon === W.Rail;
          const small = e.weapon === W.Scatter || e.weapon === W.Smg;
          if (stoneImpact(w.col, e)) {
            // Diffuse chips and dust for concrete and spoil, instead of molten metal.
            this.sparks.emit(pos, n, rail ? 6 : small ? 1 : 3, 4, 0xe3c79e, 0.5, 0.24);
            const sz = rail ? 0.16 : small ? 0.065 : 0.095;
            this.decals.spawn({ kind: 'bullet', x: pos.x, y: pos.y, z: pos.z, nx: n.x, ny: n.y, nz: n.z, angle: Math.random() * Math.PI * 2, width: sz, length: sz, life: 16 });
            if (!small || Math.random() < 0.3) this.smoke(pos.clone().addScaledVector(n, 0.07), 1, 0.46, 0.48, 0xa78c70);
            break;
          }
          // Streaking sparks thrown off the surface, a hot pit that cools to soot, a puff of grit.
          this.sparks.emit(pos, n, rail ? 14 : small ? 3 : 6, rail ? 9 : 7, rail ? 0xc890ff : 0xffb060, 0.9, rail ? 0.5 : 0.3);
          this.particle(pos.clone().addScaledVector(n, 0.05), new THREE.Vector3(), rail ? 0xd0a0ff : 0xffd090, rail ? 0.35 : 0.09, rail ? 0.55 : 0.28, 0.08);
          // Bullet marks are world-space and would otherwise float after a breach.
          if (!this.world.shutters.some(g => boxDist(e.pos, g) < 0.01)) {
            const sz = rail ? 0.16 : e.weapon === W.Pistol ? 0.10 : small ? 0.065 : 0.085;
            this.decals.spawn({ kind: rail ? 'plasma' : 'bullet', x: pos.x, y: pos.y, z: pos.z, nx: n.x, ny: n.y, nz: n.z, angle: Math.random() * Math.PI * 2, width: sz, length: sz, life: rail ? 20 : 16, color: rail ? 0xc888ff : 0xffffff });
          }
          if (Math.random() < (small ? 0.25 : 0.5)) this.smoke(pos.clone().addScaledVector(n, 0.1), 1, 0.35, 0.7, 0x5a5550);
          break;
        }
        case 'explode': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z);
          if (e.kind === 'haze') {
            // The cloud itself is drawn from world.clouds; this is the canister popping.
            this.smoke(pos, 8, 1.4, 1.2, 0x8a9098);
            this.burst(pos, 6, 0xd0d8e0, 3, 0.3, 0.1);
            break;
          }
          if (e.kind === 'overload') {
            this.particle(pos, new THREE.Vector3(), 0xffffff, 0.25, 1, 9, { alpha: 1 });
            this.burst(pos, 40, 0xe8f4ff, 14, 0.35, 0.12, 6);
            this.flash(pos, 0xffffff, 120, 0.4);
            break;
          }
          if (e.kind === 'arcCombo') {
            this.particle(pos, new THREE.Vector3(), 0xdff8ff, 0.35, 1.4, e.radius * 1.4, { alpha: 0.95 });
            this.burst(pos, 42, 0x62f0ff, 18, 0.55, 0.16, 4);
            this.burst(pos, 26, 0xc288ff, 14, 0.6, 0.18, 6);
            this.waves.emit(pos, e.radius * 1.25, 0x62f0ff, 0.55);
            this.waves.emit(pos.clone().add(new THREE.Vector3(0, 0.15, 0)), e.radius * 0.9, 0xc288ff, 0.42);
            this.flash(pos, 0x6ce8ff, 140, 0.45);
            this.triggerHitPunch(1.0);
          } else if (e.kind === 'mortar' || e.kind === 'sticky') {
            this.particle(pos, new THREE.Vector3(), 0x8fd0ff, 0.3, 0.6, e.radius * 1.8, { alpha: 0.85 });
            this.burst(pos, 26, 0x9fd8ff, 12, 0.45, 0.14, 6);
            this.burst(pos, 10, 0xffc070, 8, 0.5, 0.18, 10);
            this.smoke(pos, 6, 1.3, 1.3);
            this.flash(pos, 0x6fb8ff, 35, 0.3);
          } else if (e.kind === 'shard' || e.kind === 'mine') {
            for (let i = 0; i < 24; i++) {
              const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 - 0.2, Math.random() - 0.5).normalize().multiplyScalar(10 + Math.random() * 12);
              this.particle(pos, v, e.kind === 'mine' ? 0xff6050 : 0xffd0a0, 0.3 + Math.random() * 0.2, 0.12, 0.04, { gravity: 10, drag: 1 });
            }
            this.burst(pos, 14, 0xffb060, 10, 0.4, 0.15, 10);
            this.smoke(pos, 9, 1.5, 1.6);
            this.flash(pos, 0xff9040, 40, 0.3);
          } else if (e.kind === 'wreck' || e.kind === 'bigwreck') {
            // A vehicle going up: fireball, burning debris, a pall of smoke.
            for (let i = 0; i < 22; i++) {
              const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9 + 0.1, Math.random() - 0.5).normalize().multiplyScalar(6 + Math.random() * 10);
              this.particle(pos, v, i % 2 ? 0xff8a30 : 0x3a3430, 0.7 + Math.random() * 0.6, 0.35, 0.1, { gravity: 14, drag: 0.6, additive: i % 2 === 1 });
            }
            this.particle(pos, new THREE.Vector3(), 0xffb050, 0.4, 1.2, e.radius * 2, { alpha: 0.9 });
            this.burst(pos, 30, 0xffd080, 16, 0.6, 0.2, 10);
            this.smoke(pos, 18, 2.4, 3, 0x2a2826);
            this.flash(pos, 0xff8030, 80, 0.5);
          } else if (e.kind === 'rocket' || e.kind === 'shell') {
            const scaleShell = e.kind === 'shell' ? 1.45 : 1;
            for (let i = 0; i < (e.kind === 'shell' ? 20 : 14); i++) {
              const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar((4 + Math.random() * 5) * scaleShell);
              this.particle(pos, v, i % 3 === 0 ? 0xffe0a0 : 0xff7a20, 0.38 + Math.random() * 0.25, 1.45 * scaleShell, 0.4, { drag: 3 });
            }
            this.burst(pos, e.kind === 'shell' ? 26 : 18, 0xffd080, 14 * scaleShell, 0.55, 0.16, 14);
            this.smoke(pos, e.kind === 'shell' ? 14 : 10, 1.6 * scaleShell, 1.8 * scaleShell);
            this.flash(pos, 0xff9040, e.kind === 'shell' ? 68 : 40, e.kind === 'shell' ? 0.45 : 0.35);
            if (e.kind === 'shell') this.waves.emit(pos, e.radius * 0.9, 0xffa850, 0.42);
          } else {
            this.particle(pos, new THREE.Vector3(), 0x6fb8ff, 0.35, 0.5, e.radius * 2.2, { alpha: 0.8 });
            this.burst(pos, 24, 0x9fd8ff, 10, 0.4, 0.12, 4);
            this.flash(pos, 0x6fb8ff, 30, 0.3);
          }
          if (e.kind !== 'emp') {
            const isPlasma = e.kind === 'mortar' || e.kind === 'sticky' || e.kind === 'arcCombo';
            this.blastMarks(pos, e.radius, e.kind === 'arcCombo' ? 0x62f0ff : isPlasma ? 0x8fd0ff : 0xffa050, e.kind === 'shard' || e.kind === 'mine' || e.kind === 'rocket' || e.kind === 'shell', isPlasma);
          }
          const d = this.camera.position.distanceTo(pos);
          const big = e.kind === 'rocket' || e.kind === 'shell' || e.kind === 'wreck' || e.kind === 'bigwreck' || e.kind === 'shard' || e.kind === 'mine' || e.kind === 'sticky' || e.kind === 'mortar' || e.kind === 'arcCombo';
          this.shake = Math.max(this.shake, (big ? 0.5 : 0.25) * Math.max(0, 1 - d / 14));
          break;
        }
        case 'hit': {
          const v = w.players[e.victim];
          const f = this.frames[e.victim];
          if (f) {
            f.flash = 1;
            const source = w.players[e.attacker];
            animHit(f.anim, e.damage, e.head, source ? { x: source.pos.x - v.pos.x, z: source.pos.z - v.pos.z, yaw: v.yaw } : undefined);
          }
          if (e.victim !== viewId) {
            const c = w.center(v);
            const hitPos = new THREE.Vector3(c.x, c.y + (e.head ? 0.7 : 0), c.z);
            this.burst(hitPos, e.head ? 8 : 3, e.head ? 0xffffff : 0xffb050, 4, 0.25, 0.1, 10);
            this.nextEffects?.triggerHit(hitPos, e.head ? 0.56 : 0.44);
            if (e.broke) {
              // Armor-break / shield-pop shard burst.
              this.burst(hitPos, e.broke === 'shield' ? 16 : 12, e.broke === 'shield' ? 0x66e8ff : 0xffb648, 8.5, 0.38, 0.12, 9);
              if (this.breakShapes) this.breakShapes.trigger(hitPos, e.broke);
              else if (e.broke === 'shield') this.nextEffects?.triggerShield(hitPos, 0.50);
            }
          } else {
            const source = w.players[e.attacker];
            this.combat.hit(e.damage, e.head, v.yaw, source ? source.pos.x - v.pos.x : 0, source ? source.pos.z - v.pos.z : 0);
          }
          break;
        }
        case 'kill': {
          const v = w.players[e.victim];
          this.spawnDebris(v);
          const killerPos = e.killer >= 0 ? w.players[e.killer]?.pos ?? null : null;
          this.ragdolls.spawn(v, killerPos, e.weapon);
          const c = new THREE.Vector3(v.pos.x, v.pos.y + 1, v.pos.z);
          this.burst(c, 30, 0xffc060, 9, 0.6, 0.14, 12);
          this.burst(c, 10, TEAM_COLORS[v.team].light, 5, 0.5, 0.25, 0);
          this.smoke(c, 6, 1.2, 1.4, 0x2a2a2a);
          if (e.killer === viewId && (e.weapon === 'spine' || (e.weapon === 'rail' && e.head) || e.weapon === 'arcCombo')) {
            this.triggerHitPunch(e.weapon === 'spine' ? 1.1 : 0.85);
          }
          this.flash(c, 0xffa050, 20, 0.25);
          break;
        }
        case 'pickup': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.8, e.pos.z);
          this.burst(pos, 14, PICKUP_GLOW[e.kind], 3, 0.4, 0.18, -2);
          break;
        }
        case 'respawnPickup': {
          const pos = new THREE.Vector3(e.pos.x, e.pos.y + 0.6, e.pos.z);
          this.burst(pos, 10, PICKUP_GLOW[e.kind], 2, 0.5, 0.2, -3);
          break;
        }
        case 'spawn': {
          if (e.p === viewId) this.resetCombat(viewId);
          const p = w.players[e.p];
          const sf = this.frames[e.p];
          if (sf) animReset(sf.anim);
          for (let i = 0; i < 16; i++) {
            const pos = new THREE.Vector3(p.pos.x + (Math.random() - 0.5) * 0.8, p.pos.y + Math.random() * 2, p.pos.z + (Math.random() - 0.5) * 0.8);
            this.particle(pos, new THREE.Vector3(0, 2, 0), TEAM_COLORS[p.team].light, 0.5 + Math.random() * 0.4, 0.25, 0.05);
          }
          break;
        }
        case 'pad': {
          const p = w.players[e.p];
          for (let i = 0; i < 12; i++) {
            const pos = new THREE.Vector3(p.pos.x + (Math.random() - 0.5), p.pos.y + 0.1, p.pos.z + (Math.random() - 0.5));
            this.particle(pos, new THREE.Vector3(0, 8 + Math.random() * 4, 0), 0x3fe0ff, 0.35, 0.3, 0.05, { drag: 2 });
          }
          break;
        }
        case 'dodge':
        case 'land': {
          const p = w.players[e.p];
          this.smoke(new THREE.Vector3(p.pos.x, p.pos.y + 0.1, p.pos.z), 3, 0.4, 0.5, 0x6a6660);
          if (e.type === 'land' && e.p === viewId) this.landDip = Math.min(0.25, e.speed / 60);
          break;
        }
        case 'bounce': {
          this.burst(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), 4, 0x9fd8ff, 3, 0.2, 0.08);
          break;
        }
        case 'stick': {
          this.burst(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), 8, 0x6fb8ff, 3, 0.25, 0.1);
          break;
        }
        case 'plant': {
          this.burst(new THREE.Vector3(e.pos.x, e.pos.y, e.pos.z), 6, 0xff5040, 2, 0.3, 0.08);
          break;
        }
        default:
          break;
      }
    }
  }

  // ------------------------------------------------------------------- render

  private projV = new THREE.Vector3();
  /** World point → CSS px on the canvas, or null if behind the camera (HUD markers). */
  project(p: { x: number; y: number; z: number }): { x: number; y: number } | null {
    const v = this.projV.set(p.x, p.y, p.z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    // Use cached viewport size instead of reading clientWidth/clientHeight (avoids forced layout reflows).
    const w = this.size.w || innerWidth;
    const h = this.size.h || innerHeight;
    // Clamp to the edges so an off-screen objective still points the way.
    const x = Math.min(Math.max((v.x * 0.5 + 0.5) * w, 40), w - 40);
    const y = Math.min(Math.max((-v.y * 0.5 + 0.5) * h, 60), h - 60);
    return { x, y };
  }

  render(alpha: number, view: ViewSpec, dt: number): void {
    this.time += dt;
    this.uTime.value = this.time;
    const w = this.world;
    this.shutters?.update(w);
    if (w.relay) {
      if (!this.beacon) {
        this.beacon = new RelayBeacon();
        this.scene.add(this.beacon.group);
      }
      this.beacon.group.visible = true;
      this.beacon.update(w.relay, this.time);
      const r = w.relay;
      if (!this.relayLight) {
        this.relayLight = this.clustered.addLight({ kind: 'point', position: [r.x, r.y + 3.2, r.z], color: 0x68ffcf, intensity: 46, radius: 22 });
      }
      const contested = r.owner === -2;
      this.relayLight.enabled = true;
      this.relayLight.setPosition(r.x, r.y + 3.2, r.z);
      this.relayLight.setColor(r.owner === 0 ? 0x38cfff : r.owner === 1 ? 0xff4937 : contested ? 0xffb11e : 0x68ffcf);
      this.relayLight.intensity = contested ? 58 + Math.sin(this.time * 12) * 20 : 42 + Math.sin(this.time * 3) * 8;
    } else {
      if (this.beacon) this.beacon.group.visible = false;
      if (this.relayLight) this.relayLight.enabled = false;
    }
    const me = view.mode === 'first' ? w.players[view.id] : null;

    if (me?.alive && me.vehicle < 0) {
      if (this.combatView !== me.id) this.resetCombat(me.id);
      const viewDt = this.feel?.flags.hitPause ? this.feel.takeViewDt(dt) : dt;
      this.combat.update(me, viewDt, this.combatMotion);
    } else this.combat.reset();
    const sliding = !!me && me.alive && me.vehicle < 0 && me.slideT > 0;
    this.slideLean += ((sliding ? 1 : 0) - this.slideLean) * (1 - Math.exp(-dt * 15));

    // Frames.
    const filmActive = !!(this.nextFilmCam && w.over);
    for (const p of w.players) {
      const f = this.frames[p.id];
      if (!f) continue;
      // Riding: you see your own frame from the chase camera.
      const ride = p.vehicle >= 0 ? w.vehicleById(p.vehicle) : null;
      // (Inside an armoured hull: not seen at all. During end-of-match film camera, show your own figure too.)
      const show = p.alive && !(me && p.id === me.id && p.vehicle < 0 && !filmActive) && !(ride && tuningOf(ride).enclosed);
      f.root.visible = show;
      if (!show) continue;
      if (ride) {
        // Sat on the bike: follows its smoothed pose, faces its nose, crouched over the bars.
        const q = this.vehicleFx.pose(ride, alpha);
        f.root.position.set(q.x, q.y + HOVER + 0.28, q.z);
        f.root.rotation.y = q.yaw;
      } else {
        f.root.position.set(lerp(p.prevPos.x, p.pos.x, alpha), lerp(p.prevPos.y, p.pos.y, alpha), lerp(p.prevPos.z, p.pos.z, alpha));
        f.root.rotation.y = p.yaw;
      }
      animateFrame(
        f,
        {
          vel: ride ? { x: 0, y: 0, z: 0 } : p.vel,
          yaw: ride ? ride.yaw : p.yaw,
          pitch: ride ? 0 : p.pitch,
          ads: ride ? 0 : p.ads,
          onGround: ride ? true : p.onGround,
          crouch: ride ? 1 : (HEIGHT - p.height) / (HEIGHT - CROUCH_HEIGHT),
          sliding: p.slideT > 0,
          traversal: p.traversal,
          lunging: p.lungeT > 0,
        },
        dt,
      );
      f.blade.visible = p.weapon === W.Blade;
      f.shield.visible = p.shield > 0;
      const prevSh = this.prevShield[p.id] ?? p.shield;
      const shHitBefore = f.shieldU ? f.shieldU.hit.value : 0;
      if (f.shieldU) {
        f.shieldU.time.value = this.time;
        f.shieldU.charge.value = Math.max(0.05, Math.min(1, p.shield / 100));
        if (p.shield < prevSh - 0.5) f.shieldU.hit.value = 0.55;
        else f.shieldU.hit.value = Math.max(0, f.shieldU.hit.value - dt * 3.0);
      } else if (f.shield.visible) {
        (f.shield.material as THREE.MeshBasicMaterial).opacity = 0.1 + 0.08 * Math.sin(this.time * 6) + p.shield / 900;
      }
      if (this.nextEffects && p.shield < prevSh - 0.5 && shHitBefore < 0.1 && !(this.breakShapes && p.shield <= 0)) {
        this.nextEffects.triggerShield(tmpP1.set(f.root.position.x, f.root.position.y + 1.0, f.root.position.z), 0.36);
      }
      this.prevShield[p.id] = p.shield;
      f.flash = Math.max(0, f.flash - dt * 6);
      for (const m of f.mats) {
        if (f.flash > 0) {
          m.emissive.setRGB(f.flash, f.flash * 0.9, f.flash * 0.8);
          m.emissiveIntensity = 1;
        } else {
          // Restore the team accent after the hit or thermal override ends.
          m.emissive.setHex(TEAM_COLORS[p.team].light);
          m.emissiveIntensity = m.name === 'trim' ? 0.14 : 0.045;
        }
      }
      (f.spineLight.material as THREE.MeshStandardMaterial).emissiveIntensity = 1 + Math.sin(this.time * 5 + p.id) * 0.8;
      if (me && me.alive && me.weapon === W.Rail && me.ads > 0.5 && p.team !== me.team) {
        for (const m of f.mats) {
          m.emissive.setRGB(1, 0.45, 0.12);
          m.emissiveIntensity = 1.6;
        }
      }
    }
    this.spineBlink += dt;

    // Sentries and cloaked frames (roles).
    // Rail optics' thermal shows cloaked enemies too.
    this.roleFx.update(w, this.frames, me ? me.team : -1, this.time, !!me && me.alive && me.weapon === W.Rail && me.ads > 0.5);
    this.vehicleFx.update(w, alpha, this.time, (x, y, z, vx, vz) =>
      this.particle(tmpP1.set(x, y, z), tmpP2.set(vx + (Math.random() - 0.5), 0.6 + Math.random(), vz + (Math.random() - 0.5)), 0x9a8064, 0.9, 0.5, 1.6, { alpha: 0.35, additive: false, drag: 1.5 }),
    );
    // Vehicle clustered headlights (spot) & brake lights (point).
    const seenVeh = new Set<number>();
    let vCount = 0;
    for (const v of w.vehicles) {
      if (vCount >= MAX_VEHICLE_LIGHTS) break;
      vCount++;
      seenVeh.add(v.id);
      let vl = this.vehicleLights.get(v.id);
      if (!vl) {
        vl = {
          head: this.clustered.addLight({ kind: 'spot', position: [v.pos.x, v.pos.y + 1, v.pos.z], direction: [0, -0.18, -1], color: 0xfff0d4, intensity: 0, radius: 24, innerAngle: 0.24, outerAngle: 0.52 }),
          brake: this.clustered.addLight({ kind: 'point', position: [v.pos.x, v.pos.y + 0.7, v.pos.z], color: 0xff2820, intensity: 0, radius: 7.5 }),
        };
        this.vehicleLights.set(v.id, vl);
      }
      const q = this.vehicleFx.pose(v, alpha);
      const fx = -Math.sin(q.yaw);
      const fz = -Math.cos(q.yaw);
      const active = v.driver >= 0;
      const braking = active && v.throttle < -0.05;
      vl.head.enabled = active;
      vl.head.intensity = active ? (v.kind === 'apc' || v.kind === 'tank' || v.kind === 'kestrel' ? 52 : 36) : 0;
      vl.head.setPosition(q.x + fx * 1.6, q.y + (v.kind === 'apc' || v.kind === 'tank' ? 1.55 : v.kind === 'kestrel' ? 0.9 : 0.72), q.z + fz * 1.6);
      vl.head.setDirection(fx, -0.18, fz);
      vl.brake.enabled = active;
      vl.brake.intensity = braking ? 12 : active ? 3 : 0;
      vl.brake.setPosition(q.x - fx * 1.9, q.y + (v.kind === 'apc' || v.kind === 'tank' ? 1.15 : v.kind === 'kestrel' ? 1.38 : 0.62), q.z - fz * 1.9);
    }
    for (const [id, vl] of this.vehicleLights) {
      if (seenVeh.has(id)) continue;
      this.clustered.removeLight(vl.head);
      this.clustered.removeLight(vl.brake);
      this.vehicleLights.delete(id);
    }

    // Projectiles.
    const live = this.liveProj;
    live.clear();
    for (const pr of w.projectiles) {
      live.add(pr.id);
      let m = this.projMeshes.get(pr.id);
      if (!m) {
        m = this.freeProjectiles.get(pr.kind)?.pop() ?? this.projectileMesh(pr.kind);
        m.userData.kind = pr.kind;
        this.scene.add(m);
        this.projMeshes.set(pr.id, m);
      }
      m.position.set(lerp(pr.prev.x, pr.pos.x, alpha), lerp(pr.prev.y, pr.pos.y, alpha), lerp(pr.prev.z, pr.pos.z, alpha));
      if (pr.kind === 'shard' || pr.kind === 'overload' || pr.kind === 'haze') {
        // Tumbling grenade, its light blinking faster as the fuse runs down.
        const sp = Math.hypot(pr.vel.x, pr.vel.y, pr.vel.z);
        m.rotation.x += dt * sp * 1.5;
        m.rotation.z += dt * sp * 0.7;
        const light = m.userData.light as THREE.MeshStandardMaterial | null;
        if (light) light.emissiveIntensity = Math.sin(this.time * (8 + 30 * Math.min(1, pr.age / Math.max(0.1, pr.fuse)))) > 0 ? 3 : 0.2;
        if (pr.kind === 'haze' && Math.random() < 0.3) this.particle(m.position, tmpP1.set(0, 0.5, 0), 0x9aa0a8, 0.6, 0.1, 0.5, { alpha: 0.4, additive: false });
      } else if (pr.kind === 'mortar' || pr.kind === 'sticky') {
        m.scale.setScalar(1 + Math.sin(this.time * (pr.kind === 'sticky' ? 12 : 30)) * 0.2);
        if (pr.stuckTo === undefined && Math.random() < 0.6) this.particle(m.position, tmpZero, 0x6fb8ff, 0.25, 0.25, 0.05);
      } else if (pr.kind === 'rocket' || pr.kind === 'shell') {
        tmpV.set(pr.vel.x, pr.vel.y, pr.vel.z).normalize().add(m.position);
        m.lookAt(tmpV);
        if (Math.random() < 0.9) this.particle(m.position, tmpP1.set((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4), pr.kind === 'shell' ? 0xc0b09a : 0x8a8680, 0.7, pr.kind === 'shell' ? 0.32 : 0.2, pr.kind === 'shell' ? 0.95 : 0.7, { alpha: 0.45, additive: false, drag: 1 });
        this.particle(m.position, tmpZero, pr.kind === 'shell' ? 0xffd068 : 0xffa040, 0.06, pr.kind === 'shell' ? 0.65 : 0.45, 0.22);
      } else {
        m.scale.setScalar(1 + Math.sin(this.time * 30) * 0.2);
      }
    }
    for (const [id, m] of this.projMeshes) {
      if (!live.has(id)) {
        this.freeProjectile(m);
        this.projMeshes.delete(id);
      }
    }
    this.updateMines();
    this.updatePhase4FX(alpha);
    // Thermal optics: a zoomed Rail Rifle sees frames through Haze.
    const thermal = !!me && me.alive && me.weapon === W.Rail && me.ads > 0.5;
    this.updateClouds(thermal);

    // Pickups (GPU-animated merged meshes + shared ring emissive attribute; zero per-frame uploads in steady state).
    const rings = this.pickupRings;
    if (rings) {
      let glowDirty = false;
      const col = this.pickupTmpCol;
      for (let i = 0; i < w.pickups.length; i++) {
        const pk = w.pickups[i];
        if (pk.available !== rings.avail[i]) {
          rings.avail[i] = pk.available;
          col.setHex(rings.hex[i]).multiplyScalar(pk.available ? 0.65 : 0.1);
          rings.glow.setXYZ(i, col.r, col.g, col.b);
          glowDirty = true;
          const v = pk.available ? 1 : 0;
          for (const pm of this.pickupMerged) {
            const r = pm.ranges.get(i);
            if (!r) continue;
            const arr = pm.onAttr.array as Float32Array;
            for (let k = r[0]; k < r[1]; k++) arr[k] = v;
            pm.onAttr.needsUpdate = true;
          }
        }
      }
      if (glowDirty) rings.glow.needsUpdate = true;
    }

    for (const g of this.padGlows) g.emissiveIntensity = 1.6 + Math.sin(this.time * 4) * 0.6;
    this.updateObjectives();
    this.stepEffects(dt);

    // Camera.
    const cam = this.camera;
    const filmShot = this.nextFilmCam
      ? this.nextFilmCam.apply(cam, w, dt, this.nextBaseExposure, (v) => {
          this.gradeUniforms.setExposure(v);
        })
      : null;
    const myRide = !filmShot && me && me.alive && me.vehicle >= 0 ? w.vehicleById(me.vehicle) : null;
    if (filmShot) {
      // Match-end film camera takes over smoothly when `?next=1` and `world.over`.
    } else if (me && myRide) {
      // Riding: a chase camera behind and above, aimed where you look (that's where it steers).
      // On a Bastion's gun: just over the turret, looking down the gun line (the crosshair is the aim).
      const q = this.vehicleFx.pose(myRide, alpha);
      const gunner = me.seat === 1 && !!tuningOf(myRide).gun;
      const heavy = myRide.kind === 'apc' || myRide.kind === 'tank';
      const air = myRide.kind === 'kestrel';
      let target = { x: q.x, y: q.y + (heavy ? 3.4 : air ? 2.8 : 2.3), z: q.z };
      if (gunner) {
        const mz = muzzleOf(myRide);
        target = { x: mz.x + (q.x - myRide.pos.x), y: mz.y + (q.y - myRide.pos.y) + 0.75, z: mz.z + (q.z - myRide.pos.z) };
      }
      const pitch = Math.max(gunner ? -0.45 : air ? -0.7 : -0.6, Math.min(gunner ? 0.7 : 0.5, view.pitch));
      const fx = -Math.sin(view.yaw) * Math.cos(pitch);
      const fy = Math.sin(pitch);
      const fz = -Math.cos(view.yaw) * Math.cos(pitch);
      const back = { x: -fx, y: -fy + (gunner ? 0.12 : 0.42), z: -fz };
      const bl = Math.hypot(back.x, back.y, back.z);
      const bd = { x: back.x / bl, y: back.y / bl, z: back.z / bl };
      const far = gunner ? 3.2 : air ? 11.5 : heavy ? 10.5 : 6.5;
      const hit = w.col.ray(target, bd, far);
      const want = hit ? Math.max(1.2, hit.t - 0.4) : far;
      this.rideCamD += (want - this.rideCamD) * Math.min(1, dt * (want < this.rideCamD ? 20 : 3));
      cam.position.set(target.x + bd.x * this.rideCamD, target.y + bd.y * this.rideCamD, target.z + bd.z * this.rideCamD);
      cam.rotation.set(pitch - (gunner ? 0.03 : 0.16), view.yaw, 0);
      this.eyeH = me.height - 0.2;
    } else if (me) {
      const x = lerp(me.prevPos.x, me.pos.x, alpha);
      const y = lerp(me.prevPos.y, me.pos.y, alpha);
      const z = lerp(me.prevPos.z, me.pos.z, alpha);
      if (me.alive) {
        const plant = traversalWeight(me.traversal);
        const target = me.height - 0.2 - plant * 0.24;
        this.eyeH += (target - this.eyeH) * Math.min(1, dt * 14);
        this.landDip = Math.max(0, this.landDip - dt * 1.2);
        cam.position.set(x, y + this.eyeH - this.landDip, z);
        cam.rotation.set(view.pitch, view.yaw, this.combat.cameraRoll);
        cam.rotation.z += this.slideLean * 0.037 - plant * (me.traversal?.kind === 'vault' ? 0.048 : 0.023);
      } else {
        // Link severed: the dead frame's last feed, drifting, looking at the killer.
        cam.position.y += dt * 0.15;
        const k = me.lastAttacker >= 0 ? w.players[me.lastAttacker] : null;
        if (k && k.alive && k.id !== me.id) {
          tmpV.set(k.pos.x, k.pos.y + 1.2, k.pos.z);
          const dir = tmpV.sub(cam.position).normalize();
          const yaw = Math.atan2(-dir.x, -dir.z);
          const pitch = Math.asin(dir.y);
          cam.rotation.y += wrapA(yaw - cam.rotation.y) * Math.min(1, dt * 3);
          cam.rotation.x += (pitch - cam.rotation.x) * Math.min(1, dt * 3);
          this.killZoom = Math.min(1, this.killZoom + dt * 1.2);
        }
        cam.rotation.z = Math.min(0.35, cam.rotation.z + dt * 0.3);
      }
    } else if (view.mode === 'chase') {
      const p = w.players[view.id];
      if (this.chaseId !== view.id || !p.alive) {
        this.chaseInit = false;
        this.chaseYaw = p.yaw;
      }
      this.chaseId = p.alive ? view.id : -1;
      if (p.alive) {
        const x = lerp(p.prevPos.x, p.pos.x, alpha);
        const y = lerp(p.prevPos.y, p.pos.y, alpha) + p.height - 0.1;
        const z = lerp(p.prevPos.z, p.pos.z, alpha);
        // Smooth the chase angle so the camera doesn't snap with every bot flick.
        this.chaseYaw += wrapA(p.yaw - this.chaseYaw) * Math.min(1, dt * 5);
        this.chasePitch += (p.pitch * 0.5 - 0.18 - this.chasePitch) * Math.min(1, dt * 5);
        const fx = -Math.sin(this.chaseYaw) * Math.cos(this.chasePitch);
        const fy = Math.sin(this.chasePitch);
        const fz = -Math.cos(this.chaseYaw) * Math.cos(this.chasePitch);
        // Over a shoulder, 4.5 m back and a little up, but never through a wall:
        // try a few angles and take the first with a clear view.
        const rx = Math.cos(this.chaseYaw);
        const rz = -Math.sin(this.chaseYaw);
        const options = [
          { b: 4.5, r: 1.1, u: 0.7 },
          { b: 4.5, r: -1.1, u: 0.7 },
          { b: 3, r: 0.6, u: 2.6 },
          { b: 1.5, r: 0, u: 4 },
        ];
        let best = { x, y: y + 3, z, d: 0 };
        for (const o of options) {
          const want = { x: -fx * o.b + rx * o.r, y: -fy * o.b + o.u, z: -fz * o.b + rz * o.r };
          const wl = Math.hypot(want.x, want.y, want.z);
          const bd = { x: want.x / wl, y: want.y / wl, z: want.z / wl };
          const hit = w.col.ray({ x, y, z }, bd, wl);
          const d = hit ? Math.max(0.3, hit.t - 0.3) : wl;
          if (d > best.d) best = { x: x + bd.x * d, y: y + bd.y * d, z: z + bd.z * d, d };
          if (d >= 2.8) break;
        }
        // Ease the camera between spots so switching angles isn't a jump cut.
        const k = this.chaseInit ? Math.min(1, dt * 8) : 1;
        this.chaseInit = true;
        cam.position.set(
          cam.position.x + (best.x - cam.position.x) * k,
          cam.position.y + (best.y - cam.position.y) * k,
          cam.position.z + (best.z - cam.position.z) * k,
        );
        const f = this.frames[p.id];
        if (f) f.root.visible = cam.position.distanceTo(tmpV.set(x, y - 0.6, z)) > 1.3;
        cam.lookAt(x + fx * 8 + rx * 0.8, y + fy * 8 + 0.3, z + fz * 8 + rz * 0.8);
      } else {
        cam.position.y += dt * 0.3;
      }
    } else if (view.mode === 'free' && view.pos) {
      cam.position.set(view.pos.x, view.pos.y, view.pos.z);
      cam.rotation.set(view.pitch, view.yaw, 0);
    } else {
      this.orbitA += dt * 0.06;
      const mb = mapBounds(w.map);
      const rx = mb.maxX * 1.05;
      cam.position.set(Math.sin(this.orbitA) * rx, 16 + (rx - 38) * 0.25 + Math.sin(this.orbitA * 0.7) * 3, Math.cos(this.orbitA) * mb.maxZ * 1.18);
      cam.lookAt(0, 2, 0);
    }
    if (this.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * this.shake * this.combatMotion * 0.3;
      cam.position.y += (Math.random() - 0.5) * this.shake * this.combatMotion * 0.3;
      cam.rotation.z += (Math.random() - 0.5) * this.shake * this.combatMotion * 0.05;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    if (!me || me.alive) this.killZoom = 0;
    if (this.hitPunchT > 0) this.hitPunchT = Math.max(0, this.hitPunchT - dt);
    const punchFov = this.hitPunchT > 0 ? Math.sin((this.hitPunchT / 0.095) * Math.PI) * 3.8 * this.hitPunchAmt : 0;
    // Aim down sights: narrow the view by the weapon's zoom (on the tangent, so the
    // centre magnifies by exactly `zoom`), and slow the look speed to match.
    const zoom = me && me.alive ? adsZoom(me) : 1;
    this.aimScale = 1 / zoom;
    const baseFov = filmShot ? filmShot.fovDeg : this.fov * (1 - 0.4 * this.killZoom * this.killZoom) + punchFov;
    const fov = filmShot || zoom === 1 ? baseFov : (2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) / zoom) * 180) / Math.PI;
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    if (this.tug) patrol(this.tug, this.time);
    this.orbit?.update(cam, this.time);
    this.skyline?.update(dt, this.time, cam.quaternion);
    // Rail Rifle optics: through the scope, no gun in the way; also hide gun during end-of-match film camera.
    const gun = !filmShot && !!me && me.alive && me.vehicle < 0 && !(me.weapon === W.Rail && me.ads > 0.6);
    this.vmRoot.visible = gun;
    if (gun) this.updateViewmodel(me!, dt);
    else this.sway.reset();
    if (this.disposed || this.pipeline.failed) return;
    this.sky.update(cam.position, dt);
    if (this.orbit) {
      const env = this.activeEnv();
      this.sky.hemi.color.setHex(env.hemiSky);
      this.sky.hemi.groundColor.setHex(env.hemiGround);
      this.sky.hemi.intensity = env.hemiInt;
      this.sky.sun.color.setHex(env.sun);
      this.sky.sun.intensity = env.sunInt;
    }
    if (this.bayWeather) applyBayWeatherAfterSky(this.sky, this.bayWeather);
    if (this.stormRain) {
      const rainAmt = this.bayWeather ? this.bayWeather.rain : 0.72;
      const wind = 1.4 + rainAmt * 2.4;
      this.stormRain.update(dt, cam.position, wind, wind * 0.35);
    }
    this.pipeline.render(dt);
  }

  private updateViewmodel(me: Player, dt: number): void {
    if (me.weapon !== this.lastWeapon) {
      this.viewWeapons.forEach((v, i) => (v.group.visible = i === me.weapon));
      this.lastWeapon = me.weapon;
    }
    const vw = this.viewWeapons[me.weapon];
    const sp = Math.hypot(me.vel.x, me.vel.z);
    if (me.onGround) this.bobPhase += dt * sp * 1.1;
    // Aiming pulls the gun in to the centre line and steadies the bob.
    const ads = easeAds(me.ads);
    this.sway.update(me.yaw, me.pitch, ads, dt);
    const bob = (me.onGround ? Math.min(1, sp / 9) : 0) * (1 - 0.85 * ads);
    const action = this.combat;
    const scramble = me.scrambleT > 0 ? (Math.random() - 0.5) * 0.02 : 0;
    // Blade: a quick slash across (alternating sides), or a straight thrust for the lunge.
    this.swingT += dt;
    let sx = this.sway.x * 0.018;
    let sy = -this.sway.y * 0.013;
    let sz = 0;
    let rx = 0;
    let rz = -this.sway.x * 0.067;
    if (me.weapon === W.Blade && this.swingT < 0.3) {
      const u = this.swingT / 0.3;
      const arc = Math.sin(u * Math.PI);
      if (this.swingAlt) {
        sz = -0.22 * arc;
        sy = 0.04 * arc;
        rx = -0.25 * arc;
      } else {
        sx = -0.22 * this.swingSide * (u - 0.5) * 2;
        sy = 0.05 * arc;
        rz = 0.9 * this.swingSide * (u - 0.5);
        rx = -0.3 * arc;
      }
    }
    this.vmRoot.position.set(
      lerp(0.17, 0.0, ads) + Math.sin(this.bobPhase) * 0.012 * bob + scramble + sx + action.x,
      lerp(-0.129, -0.105, ads) + Math.abs(Math.cos(this.bobPhase)) * 0.012 * bob - (me.onGround ? 0 : 0.02) + this.landDip * 0.2 + sy + action.y,
      lerp(-0.36, -0.3, ads) + action.z + sz,
    );
    this.vmRoot.rotation.set(action.pitch + rx, action.yaw, action.roll + rz);
    const plant = traversalWeight(me.traversal);
    this.vmRoot.position.y -= plant * 0.072 + this.slideLean * 0.012;
    this.vmRoot.rotation.z += plant * 0.37 - this.slideLean * 0.21;
    if (vw.glow && me.weapon === W.Pistol) {
      vw.glow.forEach((r, i) => ((r.material as THREE.MeshStandardMaterial).emissiveIntensity = me.reloadT > 0 ? 0.15 : i < Math.ceil((me.ammo[W.Pistol] / PISTOL.mag) * 4) ? 1.4 : 0.15));
    } else if (vw.glow) {
      vw.glow[0].scale.y = 1 + (me.lungeT > 0 ? 0.6 : 0) + Math.sin(this.time * 40) * 0.08;
    } else if (vw.glowMat) {
      // GLB art: one glow material. Pistol: dims with the magazine, dark while reloading. Blade: hums, flares on a lunge.
      const base = vw.glowBase ?? 1;
      vw.glowMat.emissiveIntensity =
        me.weapon === W.Pistol
          ? me.reloadT > 0
            ? base * 0.1
            : base * (0.25 + 0.75 * (me.ammo[W.Pistol] / PISTOL.mag))
          : Math.min(3, base * ((me.lungeT > 0 ? 1.8 : 1) + Math.sin(this.time * 40) * 0.1));
    }
    if (vw.loadLights) vw.loadLights.forEach((l, i) => ((l.material as THREE.MeshStandardMaterial).emissiveIntensity = i < me.load ? 3 : 0.1));
    // Rail Rifle: the charge lights fill up; full charge pulses. Mortar: sticky light on while one is out. SMG: ricochet brightens the glow.
    if (vw.chargeMats) vw.chargeMats.forEach((m, i) => (m.emissiveIntensity = me.railCharge * 4 > i + 0.5 ? (me.railCharge >= 1 ? 2.2 + Math.sin(this.time * 20) * 0.8 : 2.5) : 0.1));
    if (vw.stickyMat) vw.stickyMat.emissiveIntensity = this.world.projectiles.some((pr) => pr.kind === 'sticky' && pr.owner === me.id) ? 2.5 + Math.sin(this.time * 12) : 0.1;
    if (vw.glowMat && me.weapon === W.Smg) vw.glowMat.emissiveIntensity = (vw.glowBase ?? 1) * (me.ricochetT > 0 ? 2 : 1);
    if (vw.glowMat && me.weapon === W.Rail) vw.glowMat.emissiveIntensity = Math.min(3, (vw.glowBase ?? 1) * (1 + me.railCharge * 1.5));
    this.updateVmNade(me);
    this.poseGauntlets(me);
    this.muzzleT -= dt;
    this.muzzleFlash.visible = this.muzzleT > 0;
    if (this.muzzleFlash.visible) {
      // The flash is also a child of vmRoot. Its placement must be local to that scaled group.
      vw.muzzle.getWorldPosition(this.muzzleFlash.position);
      this.vmRoot.worldToLocal(this.muzzleFlash.position);
      const fc = this.world.settings.roles && usesDuplex(me) ? 0xffab27 : me.weapon === W.Rail ? 0xc088ff : me.weapon === W.Smg ? 0xc2ff60 : 0xffd27a;
      this.muzzleCore.material.color.set(fc).multiplyScalar(HDR);
      this.muzzleStarMat.color.set(fc).multiplyScalar(HDR);
      const roll = Math.random() * Math.PI;
      this.muzzleCore.material.rotation = roll;
      this.muzzleFlash.rotation.z = roll;
      const sc = me.weapon === W.Carbine ? 1.0 : me.weapon === W.Pistol || me.weapon === W.Smg ? 0.9 : 1.45;
      this.muzzleCore.scale.setScalar(sc * 0.16);
      this.muzzleFlash.scale.setScalar(sc);
    }
  }

  /** Rail trail: a bright core that lingers and a violet spiral of motes (gives the shooter away). */
  private railTrail(from: THREE.Vector3, to: THREE.Vector3, full: boolean): void {
    this.beam(from, to, 0xd8b0ff, full ? 0.07 : 0.05, full ? 1.4 : 1);
    const len = from.distanceTo(to);
    const dir = to.clone().sub(from).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    const up = dir.clone().cross(side);
    const n = Math.min(90, Math.floor(len * 1.5));
    for (let i = 0; i < n; i++) {
      const t = (i / n) * len;
      const a = t * 2.2;
      const pos = from.clone().addScaledVector(dir, t).addScaledVector(side, Math.cos(a) * 0.12).addScaledVector(up, Math.sin(a) * 0.12);
      this.particle(pos, new THREE.Vector3(0, 0.15, 0), 0xa060ff, 1.2 + Math.random() * 0.6, 0.12, 0.3, { alpha: 0.6, drag: 0.5 });
    }
    this.flash(to, 0xb070ff, 12, 0.15);
  }

  private freeProjectile(m: THREE.Object3D): void {
    this.scene.remove(m);
    const kind = m.userData.kind as string;
    const spare = this.freeProjectiles.get(kind);
    if (spare) spare.push(m);
    else this.freeProjectiles.set(kind, [m]);
  }

  private projectileMesh(kind: string): THREE.Object3D {
    if (kind === 'rocket') return this.rocketMesh();
    if (kind === 'shell') {
      const g = new THREE.Group();
      const s = new THREE.Mesh(this.shellGeo, this.shellMat);
      s.rotation.x = Math.PI / 2;
      g.add(s);
      const glow = new THREE.Sprite(this.rocketGlowMat);
      glow.scale.setScalar(0.95);
      g.add(glow);
      return g;
    }
    if (kind === 'emp') return this.empMesh();
    if (kind === 'shard' || kind === 'overload' || kind === 'haze') {
      const t = buildThrowable(kind === 'shard' ? T.Shard : kind === 'overload' ? T.Overload : T.Haze);
      t.root.scale.setScalar(1.4);
      const g = new THREE.Group();
      g.add(t.root);
      g.userData.light = t.light;
      return g;
    }
    // Arc Mortar charges: an electric-blue ball (stickies a little bigger, with a dark core).
    const g = new THREE.Group();
    const sticky = kind === 'sticky';
    g.add(new THREE.Mesh(sticky ? this.stickyGeo : this.mortarGeo, sticky ? this.stickyMat : this.mortarMat));
    const glow = new THREE.Sprite(this.mortarGlowMat);
    glow.scale.setScalar(sticky ? 0.5 : 0.7);
    g.add(glow);
    return g;
  }

  /** Phase 4 live world props: squad spawn beacons, falling orbital drop pods, and Engineer repair beams. */
  private updatePhase4FX(alpha: number): void {
    const w = this.world;
    // Beacons.
    this.liveBeacons.clear();
    for (const b of w.beacons) {
      if (b.dead) continue;
      this.liveBeacons.add(b.id);
      let g = this.beaconMeshes.get(b.id);
      const spare = g ? -1 : this.spareBeacons.findIndex((s) => s.userData.team === b.team);
      if (spare >= 0) {
        g = this.spareBeacons.splice(spare, 1)[0];
        g.visible = true;
        g.position.set(b.pos.x, b.pos.y, b.pos.z);
        this.beaconMeshes.set(b.id, g);
      }
      if (!g) {
        g = new THREE.Group();
        g.userData.team = b.team;
        const col = TEAM_COLORS[b.team]?.light ?? 0x60d8ff;
        const base = new THREE.Mesh(this.beaconBaseGeo, this.beaconBaseMat);
        base.position.y = 0.17;
        g.add(base);
        const spire = new THREE.Mesh(
          this.beaconSpireGeo,
          new THREE.MeshStandardMaterial({ color: 0x111820, emissive: col, emissiveIntensity: 1.8 }),
        );
        spire.position.y = 0.9;
        spire.name = 'spire';
        g.add(spire);
        const ring = new THREE.Mesh(
          this.beaconRingGeo,
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55 }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.08;
        ring.name = 'ring';
        g.add(ring);
        g.position.set(b.pos.x, b.pos.y, b.pos.z);
        this.scene.add(g);
        this.beaconMeshes.set(b.id, g);
      }
      const spire = g.getObjectByName('spire') as THREE.Mesh | undefined;
      if (spire) (spire.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6 + Math.sin(this.time * 6 + b.id) * 0.9;
      const ring = g.getObjectByName('ring') as THREE.Mesh | undefined;
      if (ring) {
        const s = 0.85 + 0.35 * ((this.time * 1.4 + b.id) % 1);
        ring.scale.setScalar(s);
        (ring.material as THREE.MeshBasicMaterial).opacity = 0.65 * (1 - ((this.time * 1.4 + b.id) % 1));
      }
    }
    for (const [id, g] of this.beaconMeshes) {
      if (this.liveBeacons.has(id)) continue;
      // Put by, not thrown away: a renderer keeps something for every mesh it ever drew with a shared material.
      g.visible = false;
      this.spareBeacons.push(g);
      this.beaconMeshes.delete(id);
    }

    // Orbital drop pods.
    this.livePods.clear();
    for (const p of w.players) {
      if (!p.alive || p.dropPodT <= 0) continue;
      this.livePods.add(p.id);
      let g = this.dropPodMeshes.get(p.id);
      if (!g) {
        g = new THREE.Group();
        const shell = new THREE.Mesh(this.podShellGeo, this.podShellMat);
        shell.position.y = 1.25;
        g.add(shell);
        const nose = new THREE.Mesh(this.podNoseGeo, this.podNoseMat);
        nose.rotation.x = Math.PI;
        nose.position.y = -0.35;
        g.add(nose);
        this.scene.add(g);
        this.dropPodMeshes.set(p.id, g);
      }
      g.visible = true;
      g.position.set(lerp(p.prevPos.x, p.pos.x, alpha), lerp(p.prevPos.y, p.pos.y, alpha), lerp(p.prevPos.z, p.pos.z, alpha));
      this.particle(tmpP1.set(g.position.x, g.position.y + 0.2, g.position.z), tmpP2.set((Math.random() - 0.5) * 1.2, 4, (Math.random() - 0.5) * 1.2), 0xff9a38, 0.28, 0.75, 0.12);
    }
    for (const [id, g] of this.dropPodMeshes) {
      if (!this.livePods.has(id)) g.visible = false; // one a player, kept for the next drop
    }

    // Engineer nanite repair beams.
    this.liveRepairs.clear();
    for (const p of w.players) {
      if (!p.alive || !p.repairing) continue;
      this.liveRepairs.add(p.id);
      let m = this.repairBeams.get(p.id);
      if (!m) {
        m = new THREE.Mesh(this.unitBox, this.repairBeamMat);
        this.scene.add(m);
        this.repairBeams.set(p.id, m);
      }
      m.visible = true;
      const eye = w.eye(p);
      tmpP1.set(eye.x, eye.y - 0.22, eye.z);
      tmpP2.set(p.repairing.x, p.repairing.y, p.repairing.z);
      m.position.copy(tmpP1).add(tmpP2).multiplyScalar(0.5);
      m.lookAt(tmpP2);
      const pulse = 0.045 + Math.sin(this.time * 28 + p.id) * 0.015;
      m.scale.set(pulse, pulse, Math.max(0.05, tmpP1.distanceTo(tmpP2)));
    }
    for (const [id, m] of this.repairBeams) {
      if (!this.liveRepairs.has(id)) m.visible = false;
    }
  }

  /** Planted Tripmines: the GLB (local +Y along the surface normal), blinking light, and the wire's laser. */
  private updateMines(): void {
    const live = this.liveMines;
    live.clear();
    for (const m of this.world.mines) {
      live.add(m.id);
      let v = this.mineMeshes.get(m.id);
      if (!v) {
        const t = this.freeMines.pop() ?? { ...buildThrowable(T.Mine), laser: null };
        t.root.position.set(m.pos.x, m.pos.y, m.pos.z);
        t.root.quaternion.setFromUnitVectors(tmpUp, tmpP1.set(m.normal.x, m.normal.y, m.normal.z));
        t.root.scale.setScalar(1.3);
        this.scene.add(t.root);
        let laser = t.laser;
        if (laser) laser.visible = m.wire;
        if (m.wire) {
          tmpP1.set(m.pos.x, m.pos.y, m.pos.z);
          tmpP2.set(m.end.x, m.end.y, m.end.z);
          laser ??= new THREE.Mesh(
            this.unitBox,
            new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
          );
          (laser.material as THREE.MeshBasicMaterial).color.setHex(TEAM_COLORS[m.team].light);
          laser.position.copy(tmpP1).add(tmpP2).multiplyScalar(0.5);
          laser.lookAt(tmpP2);
          laser.scale.set(0.012, 0.012, Math.max(0.01, tmpP1.distanceTo(tmpP2)));
          this.scene.add(laser);
        }
        v = { root: t.root, light: t.light, laser };
        this.mineMeshes.set(m.id, v);
      }
      const armed = this.world.time >= m.armAt;
      if (v.light) v.light.emissiveIntensity = armed ? (Math.sin(this.time * 6 + m.id) > 0.6 ? 3 : 0.3) : Math.sin(this.time * 25) > 0 ? 2 : 0.2;
      if (v.laser) (v.laser.material as THREE.MeshBasicMaterial).opacity = armed ? 0.55 + Math.sin(this.time * 9 + m.id) * 0.15 : 0.12;
    }
    for (const [id, v] of this.mineMeshes) {
      if (live.has(id)) continue;
      this.scene.remove(v.root);
      if (v.laser) this.scene.remove(v.laser);
      this.freeMines.push(v);
      this.mineMeshes.delete(id);
    }
  }

  /** Haze clouds: soft grey puffs that swell in, churn, and thin out at the end. Thermal optics see through them. */
  private updateClouds(thermal: boolean): void {
    const w = this.world;
    const live = this.liveClouds;
    live.clear();
    for (const c of w.clouds) {
      live.add(c.id);
      let v = this.cloudMeshes.get(c.id);
      if (!v) {
        const group = new THREE.Group();
        group.position.set(c.pos.x, c.pos.y, c.pos.z);
        const puffs: THREE.Sprite[] = [];
        const n = TOUCH ? 10 : 18;
        for (let i = 0; i < n; i++) {
          const mat = new THREE.SpriteMaterial({ map: this.dot, color: c.chaff ? 0x9aa4b8 : 0xa0a4a8, transparent: true, depthWrite: false, opacity: 0 });
          const s = new THREE.Sprite(mat);
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * c.radius * 0.7;
          s.position.set(Math.cos(a) * r, 0.4 + Math.random() * c.radius * 0.8, Math.sin(a) * r);
          s.userData.base = s.position.clone();
          s.userData.size = c.radius * (0.9 + Math.random() * 0.6);
          group.add(s);
          puffs.push(s);
        }
        this.scene.add(group);
        v = { group, puffs };
        this.cloudMeshes.set(c.id, v);
      }
      const age = w.time - c.born;
      const left = c.until - w.time;
      const k = Math.min(1, age / 0.6) * Math.min(1, left / 1.5);
      v.puffs.forEach((s, i) => {
        const b = s.userData.base as THREE.Vector3;
        s.position.set(b.x + Math.sin(this.time * 0.4 + i) * 0.4, b.y + Math.sin(this.time * 0.3 + i * 2) * 0.2, b.z + Math.cos(this.time * 0.35 + i) * 0.4);
        s.scale.setScalar((s.userData.size as number) * (0.5 + 0.5 * Math.min(1, age / 0.8)));
        (s.material as THREE.SpriteMaterial).opacity = k * (thermal ? 0.08 : 0.82);
      });
      if (c.chaff && Math.random() < 0.5) {
        const p = new THREE.Vector3(c.pos.x + (Math.random() - 0.5) * c.radius * 1.4, c.pos.y + Math.random() * c.radius, c.pos.z + (Math.random() - 0.5) * c.radius * 1.4);
        this.particle(p, new THREE.Vector3(0, -0.3, 0), 0xd8e8ff, 0.3, 0.06, 0.02);
      }
    }
    for (const [id, v] of this.cloudMeshes) {
      if (live.has(id)) continue;
      this.scene.remove(v.group);
      for (const s of v.puffs) s.material.dispose();
      this.cloudMeshes.delete(id);
    }
  }

  /** The grenade in your left hand while you cook it. */
  private updateVmNade(me: Player): void {
    const cooking = me.cookT >= 0 && me.nade >= 0;
    if (cooking && (!this.vmNade || this.vmNade.kind !== me.nade)) {
      if (this.vmNade) this.vmRoot.remove(this.vmNade.root);
      let held = this.vmNades.get(me.nade);
      if (!held) {
        held = { kind: me.nade, ...buildThrowable(me.nade) };
        held.root.scale.setScalar(me.nade === T.Mine ? 0.9 : 1.1);
        this.vmNades.set(me.nade, held);
      }
      this.vmNade = held;
      this.vmRoot.add(held.root);
    }
    if (!this.vmNade) return;
    this.vmNade.root.visible = cooking;
    if (!cooking) return;
    // Low on the left, rising into view as you wind up (vmRoot sits right of centre).
    this.vmNade.root.position.set(-0.6, -0.16 + Math.min(1, me.cookT * 6) * 0.08, -0.08);
    const fuse = me.nade === T.Shard ? THROW.shard.fuse : me.nade === T.Overload ? THROW.overload.fuse : 0;
    const urgency = fuse > 0 ? Math.min(1, me.cookT / fuse) : 0;
    if (this.vmNade.light) this.vmNade.light.emissiveIntensity = Math.sin(this.time * (8 + urgency * 40)) > 0 ? 3 : 0.2;
  }

  private rocketMesh(): THREE.Object3D {
    const g = new THREE.Group();
    const body = new THREE.Mesh(this.rocketGeo, this.rocketMat);
    body.rotation.x = Math.PI / 2;
    g.add(body);
    const glow = new THREE.Sprite(this.rocketGlowMat);
    glow.scale.setScalar(0.6);
    glow.position.z = 0.3;
    g.add(glow);
    return g;
  }

  private empMesh(): THREE.Object3D {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(this.empGeo, this.empMat));
    const glow = new THREE.Sprite(this.empGlowMat);
    glow.scale.setScalar(0.7);
    g.add(glow);
    return g;
  }

  private stepEffects(dt: number): void {
    this.decals.update(dt);
    this.sparks.update(dt);
    this.waves.update(dt);
    this.breakShapes?.update(dt, this.camera.position, this.fov, this.size.h);
    this.nextEffects?.update(this.pipeline.renderer, dt);
    // Rising molten ember sparks over slag pits (Smelter Nine).
    if (this.slagPits.length > 0 && this.pipeline.tier !== 'phone') {
      const spawnChance = Math.min(0.95, dt * 18);
      for (const pit of this.slagPits) {
        if (Math.random() < spawnChance) {
          tmpP1.set(lerp(pit.x0, pit.x1, Math.random()), pit.y + 0.12, lerp(pit.z0, pit.z1, Math.random()));
          tmpP2.set((Math.random() - 0.5) * 0.6, 1.4 + Math.random() * 2.1, (Math.random() - 0.5) * 0.6);
          this.particle(tmpP1, tmpP2, Math.random() < 0.4 ? 0xffe090 : 0xff7020, 0.9 + Math.random() * 1.1, 0.12, 0.03, { drag: 0.35, alpha: 0.85 });
        }
      }
    }
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.casings.splice(i, 1);
        continue;
      }
      c.vel.y -= 16 * dt;
      c.pos.addScaledVector(c.vel, dt);
      if (c.pos.y < c.floor + 0.015) {
        c.pos.y = c.floor + 0.015;
        c.vel.y = Math.abs(c.vel.y) * 0.42;
        c.vel.x *= 0.65;
        c.vel.z *= 0.65;
        c.spin.multiplyScalar(0.55);
      }
      c.rot.x += c.spin.x * dt;
      c.rot.y += c.spin.y * dt;
      c.rot.z += c.spin.z * dt;
      this.casingDummy.position.copy(c.pos);
      this.casingDummy.rotation.copy(c.rot);
      this.casingDummy.scale.setScalar(Math.min(1, c.life * 3));
      this.casingDummy.updateMatrix();
      this.casingMesh.setMatrixAt(i, this.casingDummy.matrix);
      this.casingMesh.setColorAt(i, this.casingColor.setHex(c.color));
    }
    this.casingMesh.count = this.casings.length;
    if (this.casings.length > 0) {
      this.casingMesh.instanceMatrix.needsUpdate = true;
      if (this.casingMesh.instanceColor) this.casingMesh.instanceColor.needsUpdate = true;
    }
    const q = this.camera.quaternion;
    const normArr = this.normalParticleRgba.array as Float32Array;
    const addArr = this.addParticleRgba.array as Float32Array;
    let normN = 0;
    let addN = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
        this.freeParticles.push(p);
        continue;
      }
      const t = 1 - p.life / p.max;
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      const sz = lerp(p.s0, p.s1, t);
      const op = p.alpha * (1 - t);
      this.partScale.set(sz, sz, 1);
      this.partMat4.compose(p.pos, q, this.partScale);
      if (p.additive) {
        if (addN < MAX_PARTICLES) {
          this.addParticles.setMatrixAt(addN, this.partMat4);
          const k = addN * 4;
          addArr[k] = p.r;
          addArr[k + 1] = p.g;
          addArr[k + 2] = p.b;
          addArr[k + 3] = op;
          addN++;
        }
      } else if (normN < MAX_PARTICLES) {
        this.normalParticles.setMatrixAt(normN, this.partMat4);
        const k = normN * 4;
        normArr[k] = p.r;
        normArr[k + 1] = p.g;
        normArr[k + 2] = p.b;
        normArr[k + 3] = op;
        normN++;
      }
    }
    this.normalParticles.count = normN;
    if (normN > 0) {
      this.normalParticles.instanceMatrix.needsUpdate = true;
      this.normalParticleRgba.needsUpdate = true;
    }
    this.addParticles.count = addN;
    if (addN > 0) {
      this.addParticles.instanceMatrix.needsUpdate = true;
      this.addParticleRgba.needsUpdate = true;
    }
    for (const b of this.beams) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.mat.opacity = Math.max(0, b.life / b.max);
      if (b.life <= 0) b.mesh.visible = false;
    }
    for (const f of this.flashLights) {
      f.life = Math.max(0, f.life - dt);
      const frac = f.max > 0 ? f.life / f.max : 0;
      f.light.intensity = f.peak * frac;
      f.light.enabled = f.life > 0;
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.y -= 20 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < d.floor + 0.08) {
        d.pos.y = d.floor + 0.08;
        d.vel.y = Math.abs(d.vel.y) * 0.3;
        d.vel.x *= 0.6;
        d.vel.z *= 0.6;
        d.spin.multiplyScalar(0.6);
      }
      d.rot.x += d.spin.x * dt;
      d.rot.y += d.spin.y * dt;
      d.rot.z += d.spin.z * dt;
      const s = d.life < 1 ? Math.max(0.01, d.life) : 1;
      this.debrisDummy.position.copy(d.pos);
      this.debrisDummy.rotation.copy(d.rot);
      this.debrisDummy.scale.set(d.sx * s, d.sy * s, d.sz * s);
      this.debrisDummy.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.debrisDummy.matrix);
      this.debrisMesh.setColorAt(i, this.debrisColor.setHex(d.color));
    }
    this.debrisMesh.count = this.debris.length;
    if (this.debris.length > 0) {
      this.debrisMesh.instanceMatrix.needsUpdate = true;
      if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;
    }
    this.ragdolls.update(dt);
  }
}

function wrapA(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Bake a group of static models into one mesh per material (and shadow
 * setting), in world space. Geometry is copied, so the result owns it.
 */
function mergeByMaterial(group: THREE.Object3D): THREE.Mesh[] {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[] }>();
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('uv')) return;
    g.applyMatrix4(m.matrixWorld);
    const mat = m.material;
    const sm = mat as THREE.MeshStandardMaterial;
    const sharedTex = /^(dark|steel|hazard)$/.test(sm.name);
    const mapSig = sm.map ? (sharedTex ? `${sm.name}:${(sm.map.image as { width?: number } | undefined)?.width ?? 0}x${(sm.map.image as { height?: number } | undefined)?.height ?? 0}` : sm.map.uuid) : '';
    const key = sm.isMeshStandardMaterial
      ? `${sm.color.getHexString()}|${sm.roughness.toFixed(2)}|${sm.metalness.toFixed(2)}|${sm.emissive.getHexString()}|${sm.emissiveIntensity.toFixed(2)}|${mapSig}|${sm.normalMap?.uuid ?? ''}|${sm.roughnessMap?.uuid ?? ''}|${sm.transparent ? 1 : 0}|${m.castShadow ? 1 : 0}`
      : `${mat.uuid}:${m.castShadow}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat: m.material, cast: m.castShadow, geos: [] }));
    b.geos.push(g);
  });
  const out: THREE.Mesh[] = [];
  for (const b of buckets.values()) {
    const geo = mergeGeometries(b.geos);
    for (const g of b.geos) g.dispose();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = true;
    mesh.userData.sharedMaterial = true; // the GLB's: dispose the merged geometry only
    out.push(mesh);
  }
  return out;
}

/**
 * Wrap a model (turned by `yaw`, a multiple of 90°) in a group scaled and moved
 * so its bounding box fills min..max exactly: dressing that matches a collision box.
 */
function fitInto(model: THREE.Object3D, min: { x: number; y: number; z: number }, max: { x: number; y: number; z: number }, yaw: number): THREE.Group {
  const holder = new THREE.Group();
  model.rotation.y = yaw;
  holder.add(model);
  holder.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(model);
  const size = bb.getSize(new THREE.Vector3());
  holder.scale.set((max.x - min.x) / size.x, (max.y - min.y) / size.y, (max.z - min.z) / size.z);
  holder.position.set(min.x - bb.min.x * holder.scale.x, min.y - bb.min.y * holder.scale.y, min.z - bb.min.z * holder.scale.z);
  return holder;
}

/** Box geometry with UVs in world metres, so textures tile evenly across boxes. */
/** Floor extent and wall top of a map (cached per map). */
type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number; top: number; bottom: number };
const boundsCache = new WeakMap<GameMap, Bounds>();
function mapBounds(map: GameMap): Bounds {
  let r = boundsCache.get(map);
  if (!r) {
    r = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, top: 0, bottom: 0 };
    const t = map.terrain;
    if (t) {
      // Open ground: the grid is the floor; structures sit on it, so the top is the highest of either.
      r.minX = t.x0;
      r.maxX = t.x0 + (t.nx - 1) * t.cell;
      r.minZ = t.z0;
      r.maxZ = t.z0 + (t.nz - 1) * t.cell;
      r.top = terrainMax(t) + 6;
      r.bottom = Math.min(...t.h);
      for (const b of map.boxes) if (b.kind !== 'wall' || !isTerrainEdge(map, b)) r.top = Math.max(r.top, b.max.y);
      boundsCache.set(map, r);
      return r;
    }
    for (const b of map.boxes) {
      if (b.kind === 'floor') {
        r.minX = Math.min(r.minX, b.min.x);
        r.maxX = Math.max(r.maxX, b.max.x);
        r.minZ = Math.min(r.minZ, b.min.z);
        r.maxZ = Math.max(r.maxZ, b.max.z);
      } else if (b.kind === 'wall') r.top = Math.max(r.top, b.max.y);
    }
    boundsCache.set(map, r);
  }
  return r;
}

/** A boundary wall of a terrain map (at or beyond the grid's edge): collision only, never drawn. */
function isTerrainEdge(map: GameMap, b: MapBox): boolean {
  const t = map.terrain;
  if (!t || b.kind !== 'wall') return false;
  const x1 = t.x0 + (t.nx - 1) * t.cell;
  const z1 = t.z0 + (t.nz - 1) * t.cell;
  return b.max.x <= t.x0 + 0.01 || b.min.x >= x1 - 0.01 || b.max.z <= t.z0 + 0.01 || b.min.z >= z1 - 0.01;
}

/**
 * The ground mesh: one vertex per sample, plus a skirt of rising slopes past the
 * edge so the valley walls hide the (invisible) boundary. Vertex colours tint a
 * grit texture: ochre tailings on the flats, dark wet silt down low, bare rock
 * grey on the steep bits, a paler dust on the crests.
 */
function terrainMesh(t: Terrain, clustered?: ClusteredLightManager): THREE.Mesh {
  const SK = 12; // skirt cells each side
  const nx = t.nx + SK * 2;
  const nz = t.nz + SK * 2;
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  const x1 = t.x0 + (t.nx - 1) * t.cell;
  const z1 = t.z0 + (t.nz - 1) * t.cell;
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const x = t.x0 + (ix - SK) * t.cell;
      const z = t.z0 + (iz - SK) * t.cell;
      let y = heightAt(t, x, z);
      // Past the edge, climb with smooth multi-octave ridges (no per-cell white-noise vertical stripes).
      const out = Math.hypot(Math.max(0, t.x0 - x, x - x1), Math.max(0, t.z0 - z, z - z1));
      if (out > 0) {
        const ridge = Math.sin(x * 0.038 + z * 0.021) * 0.5 + Math.cos(z * 0.046 - x * 0.017) * 0.3 + Math.sin(x * 0.095 - z * 0.082) * 0.2;
        y += out ** 1.32 * 0.42 + (ridge * 0.5 + 0.5) * Math.min(out, 14) * 0.32;
      }
      const i = iz * nx + ix;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      uv[i * 2] = x / 8;
      uv[i * 2 + 1] = z / 8;
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const idx: number[] = [];
  for (let iz = 0; iz < nz - 1; iz++)
    for (let ix = 0; ix < nx - 1; ix++) {
      const a = iz * nx + ix;
      idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
    }
  g.setIndex(idx);
  g.computeVertexNormals();
  const lo = Math.min(...t.h);
  const hi = terrainMax(t);
  const tMat = createTerrainMaterial(lo, hi, clustered);
  const m = new THREE.Mesh(g, tMat);
  m.receiveShadow = true;
  m.castShadow = false;
  return m;
}

/** Vertices start..start+count of a non-indexed geometry (position, normal, uv). */
function sliceGeometry(g: THREE.BufferGeometry, start: number, count: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    out.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(start * a.itemSize, (start + count) * a.itemSize), a.itemSize));
  }
  return out;
}

/** Concatenate non-indexed geometries with position, normal and uv. */
function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [
    ['position', 3],
    ['normal', 3],
    ['uv', 2],
  ] as const) {
    let n = 0;
    for (const p of parts) n += p.getAttribute(name).array.length;
    const arr = new Float32Array(n);
    let o = 0;
    for (const p of parts) {
      const a = p.getAttribute(name).array as Float32Array;
      arr.set(a, o);
      o += a.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  out.computeBoundingSphere();
  return out;
}

function boxGeometry(b: MapBox): THREE.BoxGeometry {
  const sx = b.max.x - b.min.x;
  const sy = b.max.y - b.min.y;
  const sz = b.max.z - b.min.z;
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const cx = (b.min.x + b.max.x) / 2;
  const cy = (b.min.y + b.max.y) / 2;
  const cz = (b.min.z + b.max.z) / 2;
  g.translate(cx, cy, cz);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (nx > 0.5) uv.setXY(i, z, y);
    else if (ny > 0.5) uv.setXY(i, x, z);
    else uv.setXY(i, x, y);
  }
  uv.needsUpdate = true;
  return g;
}
