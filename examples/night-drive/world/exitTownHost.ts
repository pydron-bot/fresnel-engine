/**
 * Job 183 — Exit 195 Town (`feat/exit-town`) streamed seamlessly into Night Drive.
 *
 * Mounts Studio's Exit 195 town (`townBlocks(survey(exitLand(service)), 17)`, 49 buildings)
 * onto the exact surveyed I-44 westbound Exit 195 coordinates (`195-wb`, St. James, MO 68/8)
 * with zero edits to `exits/`, `ads/`, `examples/town-study/`, or `examples/curbside-city/`.
 *
 * - Streamed incrementally via `districtSteps(lots, 21, ...)` (night-lit windows + deep blue
 *   glaze + 3D parallax `interiorRoom` depth within 28 m, bounded CPU slice per frame).
 * - Zero in-drive shader compiles: every `Material` instance and `textureNode` is created once
 *   on construction, pre-warmed behind `#loading` (`0` bytes atlas VRAM), and reused directly
 *   by the streamed town meshes (`compiledPipelinesDelta === 0` in Chase, Eye & return).
 * - Night palette matched to I-44's `nightShader.ts`, unobstructed backlit Motel & Diner signs,
 *   dark steel street lamps (nearest 6 feed `trafficLights` dynamic pools + cabin light),
 *   warm porch sconces, soft amber lamp pools, parked fleet vehicles (1 merged draw), dark night
 *   trees, and Type III closed-road barricades past the last house & side streets.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, cross, dFdx, dFdy, dot, exp, float, Fn, length, max, mix,
  normalWorld, positionWorld, select, smoothstep, texture, uniform, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SeededRandom } from '../../../src/core/random';
import { createDistrictMaterial, districtSteps } from '../../../src/experimental/buildings/district';
import { buildStreetHouse } from '../../../src/experimental/buildings/street';
import { townBlocks } from '../../../src/experimental/townBlocks';
import type { Junction } from '../../../src/experimental/townPlan';
import { exitLand } from '../../town-study/land';
import { survey } from '../../town-study/survey';
import type { RouteService, Vec3d } from '../contract';
import { ditherNight, evalLights, MOON_TINT, nightState, SODIUM_TINT } from '../light/nightShader';
import { AIR, HALF_MAX, uExposure } from '../light/units';
import { buildTrafficArchetype, VEHICLE_FLEET_SPECS } from '../vehicles/trafficFleet';
import type { FlattenPad } from './placeHost';

export const EXIT_TOWN_ID = '195-wb';
export const EXIT_TOWN_NUMBER = '195';
export const EXIT_TOWN_SEED = 17;
export const EXIT_TOWN_LOAD_DIST = 2800;
export const EXIT_TOWN_DROP_DIST = 3600;
const TOWN_DATUM = 328;

// Ground footprint matching `examples/town-study/landscape.ts` (metres in town frame).
const GND_WIDTH = 560;
const GND_DEPTH = 640;
const GND_LEFT = -280;
const GND_NEAR = -72;

export interface TownMemoryStats {
  loaded: boolean;
  loading: boolean;
  loadStartS: number | null;
  loadStartDistM: number | null;
  loadStepsDone: number;
  loadStepsTotal: number;
  loadElapsedMs: number;
  heapBeforeBytes: number | null;
  heapAfterBytes: number | null;
  heapDeltaBytes: number | null;
  buildingAtlasBytes: number;
  groundCanvasBytes: number;
  signCanvasBytes: number;
  geometryBytes: number;
  buildingsCount: number;
  streetsCount: number;
  parkedCarsCount: number;
  lampsCount: number;
  porchLightsCount: number;
  barricadesCount: number;
  townTris: number;
  townDraws: number;
}

export interface ExtraLamp {
  x: number;
  y: number;
  z: number;
  cd: number;
  r: number;
  g: number;
  b: number;
}

type RoadLine = { path: Junction[]; width: number; style: 'ramp' | 'highway' | 'main' | 'lane' };
type BoxCollider = { cx: number; cz: number; hx: number; hz: number; cos: number; sin: number };
type TownLampRec = { tx: number; ty: number; tz: number; wx: number; wy: number; wz: number; cd: number };
type BarricadeRec = { tx: number; ty: number; tz: number; yaw: number };

function make1x1Tex(srgb: boolean, mipmap = false): THREE.DataTexture {
  const px = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  if (srgb) px.colorSpace = THREE.SRGBColorSpace;
  if (mipmap) {
    px.generateMipmaps = true;
    px.minFilter = THREE.LinearMipmapLinearFilter;
  }
  px.needsUpdate = true;
  return px;
}

function paintBacklitSign(
  line1: string,
  line2: string,
  badge: string,
  bgTop: string,
  bgBot: string,
  border: string,
  glow1: string,
  glow2: string,
): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const g = cv.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, bgTop);
  grad.addColorStop(1, bgBot);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = border;
  g.lineWidth = 22;
  g.strokeRect(18, 18, 988, 476);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.lineWidth = 5;
  g.strokeRect(42, 42, 940, 428);

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,0.85)';
  g.shadowBlur = 0;
  g.shadowOffsetX = 3;
  g.shadowOffsetY = 3;
  g.fillStyle = glow2;
  g.font = '800 54px system-ui, -apple-system, sans-serif';
  g.fillText(badge, 512, 108, 900);
  g.fillStyle = glow1;
  g.font = '900 112px system-ui, -apple-system, sans-serif';
  g.fillText(line1, 512, 258, 920);
  g.fillStyle = glow2;
  g.font = '800 76px system-ui, -apple-system, sans-serif';
  g.fillText(line2, 512, 392, 900);
  g.shadowOffsetX = 0;
  g.shadowOffsetY = 0;

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeGlowDecalTex(): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 64;
  cv.height = 64;
  const g = cv.getContext('2d')!;
  const rad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  rad.addColorStop(0.0, 'rgba(255,198,112,0.52)');
  rad.addColorStop(0.35, 'rgba(255,154,58,0.22)');
  rad.addColorStop(0.7, 'rgba(220,108,32,0.05)');
  rad.addColorStop(1.0, 'rgba(200,90,22,0.0)');
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Physical night wall shader: opaque walls receive only moonlight, street lamps, and headlights
 * (dark cool shadow between lamps, warm sodium glow directly underneath), while glowing windows,
 * storefronts, and backlit shop fascia signs stay warmly emissive.
 */
function makeTownWallShade() {
  return (surface: THREE.Node<'vec3'>, emissive: THREE.Node<'float'>) => {
    const p = positionWorld.toVar();
    const rawN = cross(dFdx(p), dFdy(p));
    const nLen = max(length(rawN), 1e-5);
    const geomN = rawN.div(nLen);
    const toCam = cameraPosition.sub(p);
    const n = select(dot(geomN, toCam).greaterThan(0), geomN, geomN.negate()).toVar();
    // Darken painted albedo so night lamps & headlights drive wall value truthfully (dark between lamps, warm underneath).
    const lit = evalLights(p, n, surface.mul(0.62), vec3(0.0015), null, false, true);
    const glow = surface.mul(emissive.mul(0.88));
    const combined = lit.add(glow);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.65));
    return ditherNight(clamp(mix(combined, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
  };
}

function makeTownSolidLitMat(name: string, rgb: [number, number, number], backScale = 0.008) {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
  mat.name = name;
  mat.colorNode = Fn(() => {
    const p = positionWorld.toVar();
    const n = normalWorld.normalize().toVar();
    const sum = evalLights(p, n, vec3(rgb[0], rgb[1], rgb[2]), vec3(backScale), null, false, true);
    const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
    const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
    return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
  })();
  return mat;
}

export class ExitTownHost {
  readonly group = new THREE.Group();
  readonly station: number;
  readonly clearPad: FlattenPad;
  private readonly pos0: Vec3d;
  private readonly cosT: number;
  private readonly sinT: number;
  private readonly rotY: number;
  private readonly site: ReturnType<typeof survey>;
  private readonly plan: ReturnType<typeof townBlocks>;
  private readonly land: ReturnType<typeof exitLand>;
  private readonly atlasSide: 1536 | 2048;
  private readonly groundStep: number;
  private readonly groundSide: number;
  private readonly wallShade = makeTownWallShade();
  private readonly extraLampsOut: ExtraLamp[] = [];

  // Shared, pre-warmed material & texture-node pool (guaranteed `compiledPipelinesDelta === 0`!)
  private readonly dummyTex = make1x1Tex(true, true);
  private readonly groundTexNode = texture(make1x1Tex(true, false));
  private readonly motelSignTexNode = texture(make1x1Tex(true, false));
  private readonly dinerSignTexNode = texture(make1x1Tex(true, false));
  private readonly decalTexNode = texture(make1x1Tex(true, false));
  private readonly sharedGroundMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedMotelSignMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedDinerSignMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedPoleMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedLensMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedPorchMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedDecalMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedParkedMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedTrunkMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedLeafMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedBarYMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedBarBMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedBarFlashMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedStripeMat: THREE.MeshBasicNodeMaterial;
  private readonly sharedDistrictPwMat: THREE.MeshBasicNodeMaterial;
  private decalTex: THREE.CanvasTexture | null = null;
  private groundTex: THREE.CanvasTexture | null = null;
  private motelTex: THREE.CanvasTexture | null = null;
  private dinerTex: THREE.CanvasTexture | null = null;

  // Persistent pre-allocated mesh pool (`visible = false` until streamed in; `0` compiles on entry, Eye view & reload!).
  private readonly tinyPlane = new THREE.PlaneGeometry(0.01, 0.01);
  private readonly tinyTriCol: THREE.BufferGeometry;
  private readonly unitBox = new THREE.BoxGeometry(1, 1, 1);
  private readonly porchGeo = new THREE.SphereGeometry(0.14, 6, 4);
  private readonly trunkGeo = new THREE.CylinderGeometry(0.14, 0.28, 5, 5);
  private readonly leafGeo = new THREE.IcosahedronGeometry(1, 0);
  private readonly barLampGeo = new THREE.SphereGeometry(0.11, 6, 4);
  private readonly groundMesh: THREE.Mesh;
  private readonly motelSignMesh: THREE.Mesh;
  private readonly dinerSignMesh: THREE.Mesh;
  private readonly parkedMesh: THREE.Mesh;
  private readonly polesIM: THREE.InstancedMesh;
  private readonly lensIM: THREE.InstancedMesh;
  private readonly porchIM: THREE.InstancedMesh;
  private readonly decalIM: THREE.InstancedMesh;
  private readonly trunksIM: THREE.InstancedMesh;
  private readonly leavesIM: THREE.InstancedMesh;
  private readonly barYIM: THREE.InstancedMesh;
  private readonly barBIM: THREE.InstancedMesh;
  private readonly barFlashIM: THREE.InstancedMesh;
  private readonly stripesMesh: THREE.Mesh;
  private readonly poolGroup = new THREE.Group();
  private readonly localCam = new THREE.PerspectiveCamera();

  private activeGroup: THREE.Group | null = null;
  private block: { mesh: THREE.Mesh; sheet: THREE.Texture; update: (c: THREE.Camera, only?: 0 | 1 | 2 | 3) => number; dispose: () => void } | null = null;
  private disposables: { dispose(): void }[] = [];
  private heights: Float32Array | null = null;
  private gridNx = 0;
  private gridNz = 0;
  private lamps: TownLampRec[] = [];
  private colliders: BoxCollider[] = [];
  private barricades: BarricadeRec[] = [];
  private mainEndZ = 442;
  private loaded = false;
  private disposed = false;

  // Incremental streaming state
  private buildGen: Generator<string, ReturnType<typeof districtSteps> extends Generator<string, infer R, unknown> ? R : never, unknown> | null = null;
  private pendingGroup: THREE.Group | null = null;
  private pendingDisposables: { dispose(): void }[] = [];
  private loadStartS: number | null = null;
  private loadStartDistM: number | null = null;
  private loadStartClock = 0;
  private loadElapsedMs = 0;
  private loadStepsDone = 0;
  private loadStepsTotal = 0;
  private heapBeforeBytes: number | null = null;
  private heapAfterBytes: number | null = null;
  private geometryBytes = 0;
  private parkedCarsCount = 0;
  private porchLightsCount = 0;
  private townTris = 0;
  private townDraws = 0;
  private prewarmed = false;

  constructor(private readonly service: RouteService, private readonly phone: boolean) {
    this.group.name = 'night-drive-exit-town-195';
    this.land = exitLand(service);
    this.site = survey(this.land);
    this.plan = townBlocks(this.site, EXIT_TOWN_SEED);
    this.station = this.land.station;
    const { position, right } = this.land.road(0);
    const len = Math.hypot(right[2], right[0]) || 1;
    this.cosT = -right[2] / len;
    this.sinT = -right[0] / len;
    this.rotY = Math.atan2(this.sinT, this.cosT);
    this.pos0 = [position[0], position[1], position[2]];
    this.atlasSide = phone ? 1536 : 2048;
    this.groundStep = phone ? 5 : 4;
    this.groundSide = phone ? 1024 : 2048;
    this.mainEndZ = this.plan.spine[this.plan.spine.length - 1].b.z;

    // Build shared materials once so prewarm & live meshes share exact `RenderPipeline` objects!
    this.sharedGroundMat = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
    this.sharedGroundMat.name = 'nd-exit-town-ground';
    this.sharedGroundMat.colorNode = Fn(() => {
      const p = positionWorld.toVar();
      const n = normalWorld.normalize().toVar();
      const albedo = this.groundTexNode.rgb.toVar();
      const back = albedo.mul(0.055).add(vec3(0.004, 0.005, 0.007));
      const sum = evalLights(p, n, albedo, back, null, true);
      const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
      const horizonCol = vec3(0.042, 0.064, 0.108)
        .add(vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(nightState.moonLx.mul(0.055)))
        .add(nightState.townGlow.mul(1.1));
      const fogged = mix(sum, horizonCol, clamp(fogT.mul(mix(float(0.45), float(0.88), nightState.wetness)), 0.0, 0.88));
      return ditherNight(clamp(fogged.mul(uExposure), 0.0, HALF_MAX));
    })();

    const mkSignMat = (node: ReturnType<typeof texture>, name: string, gain: number) => {
      const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      mat.name = name;
      const fogT = float(1.0).sub(exp(length(positionWorld).mul(-AIR).mul(mix(float(1.15), float(2.4), nightState.wetness))));
      mat.colorNode = (node as unknown as THREE.Node<'vec4'>).rgb.mul(gain).mul(float(1.0).sub(fogT.mul(0.65))).mul(clamp(uExposure.mul(2.1), 0.42, 1.15)) as never;
      return mat;
    };
    this.sharedMotelSignMat = mkSignMat(this.motelSignTexNode, 'nd-exit-town-motel-sign', 0.84);
    this.sharedDinerSignMat = mkSignMat(this.dinerSignTexNode, 'nd-exit-town-diner-sign', 0.88);

    this.sharedPoleMat = makeTownSolidLitMat('nd-town-pole', [0.055, 0.06, 0.068], 0.006);
    this.sharedLensMat = new THREE.MeshBasicNodeMaterial();
    this.sharedLensMat.name = 'nd-town-lamp-lens';
    this.sharedLensMat.colorNode = uniform(new THREE.Color(SODIUM_TINT.x * 78, SODIUM_TINT.y * 46, SODIUM_TINT.z * 16)).mul(uExposure) as never;

    this.sharedPorchMat = new THREE.MeshBasicNodeMaterial();
    this.sharedPorchMat.name = 'nd-town-porch-light';
    this.sharedPorchMat.colorNode = uniform(new THREE.Color(52, 26, 7)).mul(uExposure) as never;

    this.sharedDecalMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    this.sharedDecalMat.name = 'nd-town-lamp-decal';
    this.sharedDecalMat.colorNode = this.decalTexNode.rgb.mul(clamp(uExposure.mul(1.2), 0.16, 0.48)) as never;
    this.sharedDecalMat.opacityNode = this.decalTexNode.a.mul(0.32) as never;

    const vCol = attribute('color', 'vec3');
    this.sharedParkedMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true });
    this.sharedParkedMat.name = 'nd-exit-town-parked-cars';
    const nW = normalWorld.normalize();
    const moonDiff = max(dot(nW, nightState.moonDir), 0.18);
    const skyHem = max(nW.y, 0.0).mul(0.52).add(0.28);
    const headHit = max(dot(positionWorld.negate().normalize(), nightState.lampFwd), 0.0);
    const skyAmb = vec3(0.18, 0.22, 0.28).add(nightState.townGlow.mul(1.8));
    const adaptedCol = vCol.mul(0.88).add(vec3(0.048, 0.056, 0.068));
    const lit = skyAmb
      .add(vec3(0.38, 0.40, 0.48).mul(skyHem))
      .add(vec3(0.45, 0.44, 0.48).mul(moonDiff))
      .add(vec3(1.35, 1.24, 1.04).mul(headHit.mul(0.68)));
    this.sharedParkedMat.colorNode = adaptedCol.mul(lit).mul(clamp(uExposure.mul(2.8), 0.62, 1.48)) as never;

    this.sharedTrunkMat = makeTownSolidLitMat('nd-exit-town-tree', [0.05, 0.036, 0.025], 0.006);
    this.sharedLeafMat = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
    this.sharedLeafMat.name = 'nd-exit-town-leaves';
    this.sharedLeafMat.colorNode = Fn(() => {
      const p = positionWorld.toVar();
      const n = normalWorld.normalize().toVar();
      const albedo = vec3(0.036, 0.068, 0.040).mul(max(n.y.mul(0.4).add(0.65), 0.35));
      const back = vec3(0.008, 0.015, 0.009);
      const sum = evalLights(p, n, albedo, back, null, false, true);
      const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
      const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
      return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
    })();

    this.sharedBarYMat = makeTownSolidLitMat('nd-town-bar-y', [0.85, 0.62, 0.08], 0.12);
    this.sharedBarBMat = makeTownSolidLitMat('nd-town-bar-b', [0.05, 0.05, 0.06], 0.04);
    this.sharedBarFlashMat = new THREE.MeshBasicNodeMaterial();
    this.sharedBarFlashMat.name = 'nd-town-bar-flash';
    this.sharedBarFlashMat.colorNode = uniform(new THREE.Color(SODIUM_TINT.x * 84, SODIUM_TINT.y * 52, SODIUM_TINT.z * 10)).mul(uExposure) as never;

    // Retroreflective 12 cm Main St stripes (vertex-colored yellow center + white edges, lit by headlights & lamps).
    const sCol = attribute('color', 'vec3');
    this.sharedStripeMat = new THREE.MeshBasicNodeMaterial({ vertexColors: true, side: THREE.FrontSide });
    this.sharedStripeMat.name = 'nd-exit-town-stripes';
    this.sharedStripeMat.colorNode = Fn(() => {
      const p = positionWorld.toVar();
      const n = vec3(0, 1, 0);
      const sum = evalLights(p, n, sCol, vec3(0.015), sCol.mul(2.4), true, true);
      const fogT = float(1.0).sub(exp(length(p).mul(-AIR).mul(mix(float(1.35), float(2.8), nightState.wetness))));
      const horizonCol = vec3(MOON_TINT.x, MOON_TINT.y, MOON_TINT.z).mul(0.0024).add(nightState.townGlow.mul(0.6));
      return ditherNight(clamp(mix(sum, horizonCol, clamp(fogT, 0.0, 0.86)).mul(uExposure), 0.0, HALF_MAX));
    })();

    // Exact match to `districtSteps(lots, 21, { atlasSide, prioritizeFronts: true, wallShade: this.wallShade })`.
    this.sharedDistrictPwMat = createDistrictMaterial(this.dummyTex, this.atlasSide, this.atlasSide, true, undefined, undefined, this.wallShade);

    // Clearing-only pad (`noFlatten: true` so roadWorker keeps the real sloped hillside!).
    this.clearPad = {
      exitId: EXIT_TOWN_ID,
      ox: this.pos0[0],
      oy: TOWN_DATUM,
      oz: this.pos0[2],
      yaw: this.rotY,
      cx: 0,
      cz: -295,
      hx: 280,
      hz: 266,
      fade: 16,
      exitS: this.station,
      noFlatten: true,
    };

    this.buildCollidersAndBarricades();

    // Fixed-capacity persistent meshes inside `poolGroup` (`visible = false` when unloaded).
    // Pre-warming these exact `InstancedMesh` / `Mesh` instances guarantees identical `NodeBuffer`
    // array sizes and `getGeometryCacheKey()` between boot and live town -> `compiledPipelinesDelta === 0`!
    this.poolGroup.name = 'exit-town-195-pool';
    this.poolGroup.rotation.y = this.rotY;
    this.poolGroup.visible = false;

    this.tinyTriCol = new THREE.BufferGeometry();
    this.tinyTriCol.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3));
    this.tinyTriCol.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    this.tinyTriCol.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));

    const maxTrees = this.phone ? 250 : 520;
    const jCount = this.phone ? 2 : 3;
    const maxBarricades = Math.max(12, this.barricades.length + 4);
    this.groundMesh = new THREE.Mesh(this.tinyPlane, this.sharedGroundMat);
    this.groundMesh.name = 'exit-town-ground';
    this.motelSignMesh = new THREE.Mesh(this.tinyPlane, this.sharedMotelSignMat);
    this.motelSignMesh.name = 'exit-town-motel-sign';
    this.dinerSignMesh = new THREE.Mesh(this.tinyPlane, this.sharedDinerSignMat);
    this.dinerSignMesh.name = 'exit-town-diner-sign';
    this.parkedMesh = new THREE.Mesh(this.tinyTriCol, this.sharedParkedMat);
    this.parkedMesh.name = 'exit-town-parked-cars';

    this.polesIM = new THREE.InstancedMesh(this.unitBox, this.sharedPoleMat, 160);
    this.lensIM = new THREE.InstancedMesh(this.unitBox, this.sharedLensMat, 48);
    this.porchIM = new THREE.InstancedMesh(this.porchGeo, this.sharedPorchMat, 96);
    this.decalIM = new THREE.InstancedMesh(this.tinyPlane, this.sharedDecalMat, 128);
    this.trunksIM = new THREE.InstancedMesh(this.trunkGeo, this.sharedTrunkMat, maxTrees);
    this.leavesIM = new THREE.InstancedMesh(this.leafGeo, this.sharedLeafMat, maxTrees * jCount);
    this.barYIM = new THREE.InstancedMesh(this.unitBox, this.sharedBarYMat, maxBarricades * 6);
    this.barBIM = new THREE.InstancedMesh(this.unitBox, this.sharedBarBMat, maxBarricades * 9);
    this.barFlashIM = new THREE.InstancedMesh(this.barLampGeo, this.sharedBarFlashMat, maxBarricades * 3);
    this.stripesMesh = new THREE.Mesh(this.tinyTriCol, this.sharedStripeMat);
    this.stripesMesh.name = 'exit-town-road-stripes';
    for (const im of [this.polesIM, this.lensIM, this.porchIM, this.decalIM, this.trunksIM, this.leavesIM, this.barYIM, this.barBIM, this.barFlashIM]) {
      im.count = 0;
      im.frustumCulled = false;
    }
    this.poolGroup.add(
      this.groundMesh, this.stripesMesh, this.motelSignMesh, this.dinerSignMesh, this.parkedMesh,
      this.polesIM, this.lensIM, this.porchIM, this.decalIM,
      this.trunksIM, this.leavesIM, this.barYIM, this.barBIM, this.barFlashIM,
    );
    this.group.add(this.poolGroup);
  }

  private buildCollidersAndBarricades(): void {
    this.colliders = [];
    for (const lot of this.plan.lots) {
      const r = lot.recipe;
      const cs = Math.cos(lot.turn);
      const sn = Math.sin(lot.turn);
      const pad = r.kind === 'fuel' ? 0.3 : 1.1;
      this.colliders.push({
        cx: lot.x,
        cz: lot.z,
        hx: r.width * 0.5 + pad,
        hz: r.depth * 0.5 + pad,
        cos: cs,
        sin: sn,
      });
    }
    this.barricades = [];
    const last = this.plan.spine[this.plan.spine.length - 1].b;
    this.barricades.push({ tx: last.x, ty: last.y, tz: last.z + 2.5, yaw: 0 });
    const endpoints = new Map<string, { p: Junction; count: number; dirX: number; dirZ: number }>();
    const keyOf = (p: Junction) => `${Math.round(p.x * 2)}:${Math.round(p.z * 2)}`;
    for (const s of this.plan.streets) {
      if (s.main) continue;
      const dx = s.b.x - s.a.x;
      const dz = s.b.z - s.a.z;
      const l = Math.hypot(dx, dz) || 1;
      const kA = keyOf(s.a);
      const kB = keyOf(s.b);
      endpoints.set(kA, { p: s.a, count: (endpoints.get(kA)?.count ?? 0) + 1, dirX: -dx / l, dirZ: -dz / l });
      endpoints.set(kB, { p: s.b, count: (endpoints.get(kB)?.count ?? 0) + 1, dirX: dx / l, dirZ: dz / l });
    }
    for (const ep of endpoints.values()) {
      if (Math.abs(ep.p.x) < 12) continue;
      if (ep.count === 1) {
        this.barricades.push({
          tx: ep.p.x + ep.dirX * 1.5,
          ty: ep.p.y,
          tz: ep.p.z + ep.dirZ * 1.5,
          yaw: Math.atan2(ep.dirX, -ep.dirZ),
        });
      }
    }
    const outerCross = this.plan.streets.filter((s) => !s.main && Math.abs(s.b.x) > 90);
    for (const s of outerCross) {
      const kB = keyOf(s.b);
      if (endpoints.get(kB)?.count === 2 && Math.abs(s.b.z - last.z) < 25) {
        const sign = Math.sign(s.b.x);
        this.barricades.push({ tx: s.b.x + sign * 2.0, ty: s.b.y, tz: s.b.z, yaw: Math.PI * 0.5 });
      }
    }
  }

  /** Pre-warm `districtSteps` shader (`0` bytes atlas VRAM). Town pool meshes live in `this.poolGroup` and warm via `scene.traverse`. */
  buildPrewarmGroup(): THREE.Group {
    const g = new THREE.Group();
    g.name = 'pw-exit-town';
    if (this.prewarmed) return g;
    this.prewarmed = true;

    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, -5000, 0, 0.01, -5000, 0, 0, -5000.01, 0], 3));
    dGeo.setAttribute('pane', new THREE.Float32BufferAttribute([0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1], 4));
    dGeo.setAttribute('masonry', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    dGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    dGeo.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
    dGeo.setAttribute('transition', new THREE.Float32BufferAttribute([1, 1, 1], 1));
    dGeo.setIndex(new THREE.BufferAttribute(new Uint32Array([0, 1, 2]), 1));
    const dMesh = new THREE.Mesh(dGeo, this.sharedDistrictPwMat);
    dMesh.frustumCulled = false;
    g.add(dMesh);
    return g;
  }

  /** Double-precision town frame `(tx, ty, tz)` -> Night Drive world `(wx, wy, wz)`. */
  townToWorld(tx: number, ty: number, tz: number): Vec3d {
    const e = this.cosT * tx - this.sinT * tz;
    const n = this.sinT * tx + this.cosT * tz;
    return [this.pos0[0] + e, ty, this.pos0[2] - n];
  }

  worldToTown(wx: number, wz: number): { tx: number; tz: number } {
    const e = wx - this.pos0[0];
    const n = this.pos0[2] - wz;
    return {
      tx: this.cosT * e + this.sinT * n,
      tz: this.cosT * n - this.sinT * e,
    };
  }

  /** Town direction `(dx, dz)` -> `NightDriving.updateLot` world yaw (`forward = [sin(yaw), 0, cos(yaw)]`). */
  townDirToWorldYaw(dtx: number, dtz: number): number {
    const dwx = this.cosT * dtx - this.sinT * dtz;
    const dwz = -(this.sinT * dtx + this.cosT * dtz);
    return Math.atan2(dwx, dwz);
  }

  /** Bilinear ground height at double-precision `(wx, wz)`, exact match to rendered mesh. */
  heightAt(wx: number, wz: number): number {
    const { tx, tz } = this.worldToTown(wx, wz);
    return this.heightAtTown(tx, tz);
  }

  heightAtTown(tx: number, tz: number): number {
    if (!this.heights || this.gridNx === 0) {
      try {
        return this.site.height(tx, tz);
      } catch {
        return TOWN_DATUM;
      }
    }
    const u = (tx - GND_LEFT) / this.groundStep;
    const v = (tz - GND_NEAR) / this.groundStep;
    const i = Math.max(0, Math.min(this.gridNx - 2, Math.floor(u)));
    const j = Math.max(0, Math.min(this.gridNz - 2, Math.floor(v)));
    const fu = Math.max(0, Math.min(1, u - i));
    const fv = Math.max(0, Math.min(1, v - j));
    const row = (jj: number) =>
      this.heights![jj * this.gridNx + i] * (1 - fu) + this.heights![jj * this.gridNx + i + 1] * fu;
    const a = row(j);
    return a + (row(j + 1) - a) * fv + TOWN_DATUM;
  }

  /** Smooth grade pitch (`radians`, positive = nose uphill) along world heading `yaw`. */
  surfacePitch(wx: number, wz: number, yaw: number): number {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const h0 = this.heightAt(wx - fx * 2.5, wz - fz * 2.5);
    const h1 = this.heightAt(wx + fx * 2.5, wz + fz * 2.5);
    return Math.atan2(h1 - h0, 5.0);
  }

  /** True if player may stand at `(world, yaw)` inside Exit 195 Town (keeps car out of buildings & barricades). */
  canDrive(world: Vec3d, yaw: number, halfLen: number, radius = 0.95): boolean {
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const probes: [number, number][] = [
      [world[0] + fx * halfLen * 0.65, world[2] + fz * halfLen * 0.65],
      [world[0] - fx * halfLen * 0.65, world[2] - fz * halfLen * 0.65],
    ];
    for (const [wx, wz] of probes) {
      const { tx, tz } = this.worldToTown(wx, wz);
      if (tx < -155 || tx > 155 || tz < 6 || tz > this.mainEndZ + 1.1) return false;
      for (const b of this.colliders) {
        const dx = tx - b.cx;
        const dz = tz - b.cz;
        const lx = dx * b.cos + dz * b.sin;
        const lz = -dx * b.sin + dz * b.cos;
        if (Math.abs(lx) < b.hx + radius && Math.abs(lz) < b.hz + radius) return false;
      }
      for (const br of this.barricades) {
        if (Math.hypot(tx - br.tx, tz - br.tz) < 2.2 + radius) return false;
      }
    }
    return true;
  }

  nearbyExit(playerS: number): { exitId: string; number: string; label: string } | null {
    if (playerS >= this.station - 280 && playerS <= this.station + 540) {
      return { exitId: EXIT_TOWN_ID, number: EXIT_TOWN_NUMBER, label: 'St. James Town' };
    }
    return null;
  }

  /** Named presets for driving directly onto Exit 195 ramp, Main St, last house, or returning down Main St. */
  getStopPose(stop: 'ramp' | 'main' | 'end' | 'back'): { world: Vec3d; yaw: number } {
    const [, s1, , s3] = this.plan.spine;
    const z =
      stop === 'ramp' ? 38
        : stop === 'main' ? s1.a.z + 18
          : stop === 'end' ? this.mainEndZ - 26
            : s3.a.z - 22;
    const x = stop === 'back' ? -1.8 : 1.8;
    const y = this.heightAtTown(x, z);
    const dirZ = stop === 'back' ? -1 : 1;
    return {
      world: this.townToWorld(x, y, z),
      yaw: this.townDirToWorldYaw(0, dirZ),
    };
  }

  private beginStream(playerS: number): void {
    if (this.loaded || this.buildGen || this.disposed) return;
    const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    this.heapBeforeBytes = mem ? mem.usedJSHeapSize : null;
    this.loadStartS = Math.round(playerS);
    this.loadStartDistM = Math.round(this.station - playerS);
    this.loadStartClock = performance.now();
    this.loadElapsedMs = 0;
    this.loadStepsDone = 0;
    this.loadStepsTotal = this.plan.lots.length;
    this.geometryBytes = 0;

    const grp = new THREE.Group();
    grp.name = 'exit-town-195-content';
    grp.rotation.y = this.rotY;
    const disp: { dispose(): void }[] = [];

    this.buildGround(disp);
    this.buildLampsPorchesAndSigns(disp);
    this.buildParkedCars(disp);
    this.buildTrees(disp);
    this.buildBarricades(disp);

    this.pendingGroup = grp;
    this.pendingDisposables = disp;

    const lots = this.plan.lots.map(({ x, y, z, turn, recipe }) => {
      const building = buildStreetHouse(recipe);
      // Exit 195 shops are freestanding (12 m wide on 16 m lots), so paint windows/storefronts on
      // their side elevations too instead of blank windowless rowhouse party walls!
      if (recipe.kind === 'shop') {
        for (const f of building.facades) f.party = false;
      }
      const nearMain = Math.abs(x) < 32;
      const isCommercial = ['shop', 'motel', 'diner', 'fuel', 'brick'].includes(recipe.kind);
      const priority = nearMain ? (isCommercial ? 3 : 2) : 1;
      return { x, y: y - TOWN_DATUM + 0.02, z: -z, turn, building, priority };
    });
    // `hour = 21`: genuine night lighting with sharp prioritized Main St shop fronts & lamp-driven walls.
    this.buildGen = districtSteps(lots, 21, {
      atlasSide: this.atlasSide,
      prioritizeFronts: true,
      anisotropy: this.phone ? 4 : 8,
      wallShade: this.wallShade,
    });
  }

  private buildGround(disp: { dispose(): void }[]): void {
    const roads: RoadLine[] = [];
    for (const way of ['wb', 'eb'] as const) {
      const path = Array.from({ length: 161 }, (_, i) =>
        this.site.local(this.service.sample({ way, s: this.station - 480 + i * 6, offset: 0 }).position),
      );
      roads.push({ path, width: 10, style: 'highway' });
    }
    const tips: Junction[] = [];
    for (const way of this.service.getExit(EXIT_TOWN_ID)!.ramps) {
      const { length: rLen } = this.service.getRamp(way)!;
      const path = Array.from({ length: 73 }, (_, i) =>
        this.site.local(this.service.sample({ way, s: (rLen * i) / 72, offset: 0 }).position),
      );
      roads.push({ path, width: 6, style: 'ramp' });
      tips.push(path[path.length - 1]);
    }
    roads.push({ path: tips, width: 7, style: 'ramp' });
    for (const s of this.plan.streets) {
      roads.push({ path: [s.a, s.b], width: s.width, style: s.main ? 'main' : 'lane' });
    }

    const step = this.groundStep;
    const nx = GND_WIDTH / step + 1;
    const nz = GND_DEPTH / step + 1;
    this.gridNx = nx;
    this.gridNz = nz;
    const h = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) {
      const tz = GND_NEAR + j * step;
      for (let i = 0; i < nx; i++) {
        const tx = GND_LEFT + i * step;
        h[j * nx + i] = this.site.height(tx, tz) - TOWN_DATUM;
      }
    }
    const grade = (
      x: number,
      z: number,
      dx: number,
      dz: number,
      apron: number,
      heightFn: (px: number, pz: number) => number,
    ) => {
      const j0 = Math.max(0, Math.floor((z - dz - apron - GND_NEAR) / step));
      const j1 = Math.min(nz - 1, Math.ceil((z + dz + apron - GND_NEAR) / step));
      const i0 = Math.max(0, Math.floor((x - dx - apron - GND_LEFT) / step));
      const i1 = Math.min(nx - 1, Math.ceil((x + dx + apron - GND_LEFT) / step));
      for (let j = j0; j <= j1; j++) {
        const v = GND_NEAR + j * step;
        for (let i = i0; i <= i1; i++) {
          const u = GND_LEFT + i * step;
          const b = THREE.MathUtils.clamp(1 - Math.max(Math.abs(u - x) - dx, Math.abs(v - z) - dz) / apron, 0, 1);
          if (b <= 0) continue;
          const idx = j * nx + i;
          h[idx] = THREE.MathUtils.lerp(h[idx], heightFn(u, v) - TOWN_DATUM, b);
        }
      }
    };
    for (const { path, width } of roads) {
      if (path.length < 2) continue;
      for (let k = 1; k < path.length; k++) {
        const a = path[k - 1];
        const b = path[k];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const denom = dx * dx + dz * dz || 1;
        grade(
          (a.x + b.x) * 0.5,
          (a.z + b.z) * 0.5,
          (Math.abs(dx) + width) * 0.5,
          (Math.abs(dz) + width) * 0.5,
          4,
          (px, pz) => THREE.MathUtils.lerp(a.y, b.y, THREE.MathUtils.clamp(((px - a.x) * dx + (pz - a.z) * dz) / denom, 0, 1)),
        );
      }
    }
    for (const lot of this.plan.lots) {
      grade(lot.x, lot.z, lot.halfX, lot.halfZ, 3, () => lot.y);
    }
    this.heights = h;

    const grid = new THREE.PlaneGeometry(GND_WIDTH, GND_DEPTH, GND_WIDTH / step, GND_DEPTH / step)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, -GND_NEAR - GND_DEPTH / 2);
    const pos = grid.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const tx = pos.getX(i);
      const tz = -pos.getZ(i);
      const gi = Math.max(0, Math.min(nx - 1, Math.round((tx - GND_LEFT) / step)));
      const gj = Math.max(0, Math.min(nz - 1, Math.round((tz - GND_NEAR) / step)));
      let y = h[gj * nx + gi];
      if (tz < 12) y -= 0.72 * THREE.MathUtils.clamp((12 - tz) / 6, 0, 1);
      else if (tz < 16) y += 0.08 * THREE.MathUtils.clamp((tz - 12) / 4, 0, 1);
      else y += 0.08;
      pos.setY(i, y);
    }
    grid.computeVertexNormals();
    this.addGeoBytes(grid);

    // Night-calibrated ground canvas matching I-44's cool moonlit grass & dark asphalt!
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.groundSide;
    const c = canvas.getContext('2d')!;
    c.scale(canvas.width / GND_WIDTH, -canvas.height / GND_DEPTH);
    c.translate(-GND_LEFT, -GND_NEAR - GND_DEPTH);
    const rect = (x: number, z: number, w: number, hh: number, color: string) => {
      c.fillStyle = color;
      c.fillRect(x - w / 2, z - hh / 2, w, hh);
    };
    const rng = new SeededRandom(this.plan.seed);
    rect(0, GND_NEAR + GND_DEPTH * 0.5, GND_WIDTH, GND_DEPTH, '#2a3723');
    for (let i = 0; i < 12000; i++) {
      rect(
        rng.range(GND_LEFT, -GND_LEFT),
        rng.range(GND_NEAR, GND_NEAR + GND_DEPTH),
        rng.range(2, 18),
        rng.range(1, 9),
        rng.next() < 0.5 ? '#3b3c2520' : '#16241928',
      );
    }
    for (const { x, z, halfX, halfZ, recipe, turn, access } of this.plan.lots) {
      const commercial = ['motel', 'fuel', 'diner'].includes(recipe.kind);
      c.save();
      c.translate(x, z);
      c.rotate(turn);
      const side = x !== access.x;
      const w = side ? halfZ : halfX;
      const d = side ? halfX : halfZ;
      const reach = Math.hypot(x - access.x, z - access.z);
      rect(0, 0, w * 2, d * 2, rng.next() < 0.5 ? '#283622' : '#2e3d26');
      if (commercial) {
        rect(0, (d - reach) / 2, w * 2 - 2, d + reach, '#2c2e34');
        if (recipe.kind !== 'fuel') {
          for (let i = -4; i <= 4; i++) rect(i * 2.9, -recipe.depth / 2 - 5, 0.12, 4.8, '#c8c0a6');
        }
      } else {
        rect(0, -reach / 2, recipe.kind === 'shop' ? w * 2 : 2.4, reach, '#4e4b45');
        if (recipe.kind === 'keys' || recipe.kind === 'cabin') {
          rect(w - 1.8, -reach / 2, 3.0, reach + 5, '#4b4842');
        }
      }
      rect(0, 0, recipe.width + 1, recipe.depth + 1, '#1a1815aa');
      c.restore();
    }
    const stroke = (road: RoadLine, size: number, color: string, dash: number[] = []) => {
      c.beginPath();
      for (const p of road.path) c.lineTo(p.x, p.z);
      c.strokeStyle = color;
      c.lineCap = 'round';
      c.lineWidth = size;
      c.setLineDash(dash);
      c.stroke();
    };
    for (const r of roads) stroke(r, r.width + (r.style === 'main' ? 4 : 1.6), '#524f48');
    for (const r of roads) stroke(r, r.width, r.style === 'highway' ? '#202227' : '#25272d');
    for (const r of roads) {
      if (r.style === 'highway') stroke(r, 0.13, '#cbc8bc', [4, 8]);
    }
    for (const { b } of this.plan.spine) {
      rect(b.x, b.z, 8, 7, '#25272d');
      for (let j = -3; j <= 3; j++) rect(j, b.z - 5, 0.42, 2.0, '#c8c6ba');
    }
    for (const { a, b } of this.plan.spine) {
      for (const side of [-1, 1]) {
        for (let z = a.z + 5; z < b.z - 5; z += 2.5) rect(5 * side, z, 2.0, 0.16, '#3d3a34');
        for (const x of [1.25, 2.7]) rect(x * side, (a.z + b.z) / 2, 0.68, b.z - a.z - 9, '#0f101442');
      }
    }

    // Crisp real-width (11–12 cm) 3D road stripes along Main St (zero ground-canvas smear!).
    const sPos: number[] = [];
    const sNrm: number[] = [];
    const sCol: number[] = [];
    const sIdx: number[] = [];
    const addStripe = (x: number, z0: number, z1: number, width: number, rgb: [number, number, number]) => {
      const steps = Math.max(1, Math.ceil((z1 - z0) / 4));
      for (let k = 0; k < steps; k++) {
        const za = z0 + ((z1 - z0) * k) / steps;
        const zb = z0 + ((z1 - z0) * (k + 1)) / steps;
        const ya = this.heightAtTown(x, za) - TOWN_DATUM + 0.115;
        const yb = this.heightAtTown(x, zb) - TOWN_DATUM + 0.115;
        const hw = width * 0.5;
        const base = sPos.length / 3;
        sPos.push(x - hw, ya, -za, x + hw, ya, -za, x + hw, yb, -zb, x - hw, yb, -zb);
        for (let v = 0; v < 4; v++) {
          sNrm.push(0, 1, 0);
          sCol.push(rgb[0], rgb[1], rgb[2]);
        }
        sIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    };
    const yellow: [number, number, number] = [0.76, 0.50, 0.08];
    const whiteEdge: [number, number, number] = [0.68, 0.66, 0.60];
    for (const [si, { a, b }] of this.plan.spine.entries()) {
      const z0 = Math.max(16, a.z + 4.0);
      const z1 = b.z - 4.0;
      if (z1 <= z0) continue;
      // 12 cm white edge lines
      addStripe(-3.75, z0, z1, 0.12, whiteEdge);
      addStripe(3.75, z0, z1, 0.12, whiteEdge);
      if (si === 1 || si === 2) {
        // Double solid 11 cm yellow center stripes through downtown blocks (12 cm gap)
        addStripe(-0.115, z0, z1, 0.11, yellow);
        addStripe(0.115, z0, z1, 0.11, yellow);
      } else {
        // Dashed 12 cm yellow center stripe (3 m dash / 5 m gap) on ramp & outer residential blocks
        for (let z = z0; z < z1 - 0.5; z += 8.0) {
          addStripe(0, z, Math.min(z1, z + 3.0), 0.12, yellow);
        }
      }
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
    sGeo.setAttribute('normal', new THREE.Float32BufferAttribute(sNrm, 3));
    sGeo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
    sGeo.setIndex(sIdx);
    this.stripesMesh.geometry = sGeo;
    this.stripesMesh.visible = true;
    this.addGeoBytes(sGeo);
    disp.push(sGeo);

    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.phone ? 4 : 8;
    this.groundTex = map;
    this.groundTexNode.value = map;
    this.groundMesh.geometry = grid;
    this.groundMesh.visible = true;
    disp.push(grid, map);
  }

  private buildLampsPorchesAndSigns(disp: { dispose(): void }[]): void {
    const poleBoxes: THREE.Matrix4[] = [];
    const lensMats: THREE.Matrix4[] = [];
    const porchMats: THREE.Matrix4[] = [];
    const decalMats: THREE.Matrix4[] = [];
    this.lamps = [];

    const mk = (base: THREE.Matrix4, u: number, h: number, v: number, sx: number, sy: number, sz: number) =>
      base.clone().multiply(new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(u, h, v));

    for (const [i, { a, b }] of this.plan.spine.entries()) {
      const ts = i === 0 ? [0.12, 0.88] : [0.12, 0.54, 0.88];
      for (const side of [-1, 1]) {
        for (const t of ts) {
          const tx = 4.52 * side;
          const tz = a.z + (b.z - a.z) * t;
          const ty = a.y + (b.y - a.y) * t;
          const ly = ty - TOWN_DATUM;
          const turn = (-side * Math.PI) / 2;
          const base = new THREE.Matrix4().makeRotationY(turn).setPosition(tx, ly, -tz);
          poleBoxes.push(
            mk(base, 0, 2.7, 0, 0.12, 5.8, 0.12),
            mk(base, 0, 0.35, 0, 0.25, 0.85, 0.25),
            mk(base, 0, 5.48, 0.68, 0.14, 0.12, 1.56),
            mk(base, 0, 5.44, 1.50, 0.48, 0.16, 0.86),
          );
          lensMats.push(mk(base, 0, 5.31, 1.50, 0.44, 0.10, 0.78));
          const lt = new THREE.Vector3(0, 5.3, 1.5).applyMatrix4(base);
          const worldLamp = this.townToWorld(lt.x, ty + 5.3, -lt.z);
          this.lamps.push({ tx: lt.x, ty: ty + 5.3, tz: -lt.z, wx: worldLamp[0], wy: worldLamp[1], wz: worldLamp[2], cd: 1800 });
          decalMats.push(
            new THREE.Matrix4()
              .makeRotationX(-Math.PI / 2)
              .scale(new THREE.Vector3(10, 10, 1))
              .setPosition(lt.x, ly + 0.14, lt.z),
          );
        }
      }
    }

    for (const l of this.plan.lots) {
      const ly = l.y - TOWN_DATUM;
      const base = new THREE.Matrix4().makeRotationY(l.turn).setPosition(l.x, ly, -l.z);
      const r = l.recipe;
      if (r.kind === 'fuel') {
        const pt = new THREE.Vector3(0, 0, 2.5).applyMatrix4(base);
        decalMats.push(
          new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(18, 16, 1)).setPosition(pt.x, ly + 0.15, pt.z),
        );
        porchMats.push(mk(base, -4, 4.1, 2.0, 1.2, 0.18, 0.4), mk(base, 4, 4.1, 2.0, 1.2, 0.18, 0.4));
        continue;
      }
      // Small warm amber doorway sconce (`SphereGeometry(0.14)` scaled cleanly) mounted flush on front facade.
      const frontZ = r.depth * 0.5 + 0.08;
      const porchY = r.kind === 'motel' || r.kind === 'diner' || r.kind === 'shop' ? 2.65 : 2.30;
      porchMats.push(mk(base, 1.0, porchY, frontZ, 1.0, 1.2, 1.0));
      if (r.kind === 'motel' || r.kind === 'diner' || r.kind === 'church') {
        porchMats.push(mk(base, -1.0, porchY, frontZ, 1.0, 1.2, 1.0));
      }
      const glowPt = new THREE.Vector3(0, 0, frontZ + 1.0).applyMatrix4(base);
      const poolR = r.kind === 'motel' || r.kind === 'diner' ? 11 : r.kind === 'shop' ? 7 : 5.0;
      decalMats.push(
        new THREE.Matrix4()
          .makeRotationX(-Math.PI / 2)
          .scale(new THREE.Vector3(poolR, poolR, 1))
          .setPosition(glowPt.x, ly + 0.14, glowPt.z),
      );
    }

    // Unobstructed backlit Motel & Diner signs seated clearly inside their own forecourts!
    const motel = this.plan.lots.find((l) => l.recipe.kind === 'motel');
    if (motel) {
      const signTex = paintBacklitSign('PINEWOOD MOTEL', 'VACANCY · HBO', 'EXIT 195 · ST. JAMES', '#10243a', '#091522', '#d2ae66', '#ffe49c', '#ff7056');
      this.motelTex = signTex;
      this.motelSignTexNode.value = signTex;
      const sGeo = new THREE.PlaneGeometry(4.8, 2.35);
      // Positioned right between the two parked motel cars and Main St lamp poles, completely unobstructed!
      const sx = motel.x + 11.4;
      const sz = motel.z + 1.5;
      const sy = this.heightAtTown(sx, sz) - TOWN_DATUM;
      this.motelSignMesh.geometry = sGeo;
      this.motelSignMesh.position.set(sx, sy + 4.7, -sz);
      this.motelSignMesh.rotation.y = Math.PI * 0.08;
      this.motelSignMesh.visible = true;
      const pBase = new THREE.Matrix4().makeRotationY(Math.PI * 0.08).setPosition(sx, sy, -sz);
      poleBoxes.push(mk(pBase, -1.7, 1.85, 0, 0.20, 3.8, 0.20), mk(pBase, 1.7, 1.85, 0, 0.20, 3.8, 0.20));
      decalMats.push(new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(10, 10, 1)).setPosition(sx, sy + 0.14, -sz));
      this.addGeoBytes(sGeo);
      disp.push(signTex, sGeo);
    }
    const diner = this.plan.lots.find((l) => l.recipe.kind === 'diner');
    if (diner) {
      const signTex = paintBacklitSign('STARLIGHT DINER', 'OPEN 24 HOURS', 'HOME COOKING · PIE', '#380e16', '#1e070c', '#e8ca82', '#ffd884', '#ff7656');
      this.dinerTex = signTex;
      this.dinerSignTexNode.value = signTex;
      const sGeo = new THREE.PlaneGeometry(4.8, 2.35);
      const sx = diner.x - 8.6;
      const sz = diner.z - 5.2;
      const sy = this.heightAtTown(sx, sz) - TOWN_DATUM;
      this.dinerSignMesh.geometry = sGeo;
      this.dinerSignMesh.position.set(sx, sy + 4.9, -sz);
      this.dinerSignMesh.rotation.y = -Math.PI * 0.14;
      this.dinerSignMesh.visible = true;
      const pBase = new THREE.Matrix4().makeRotationY(-Math.PI * 0.14).setPosition(sx, sy, -sz);
      poleBoxes.push(mk(pBase, -1.7, 1.9, 0, 0.19, 4.0, 0.19), mk(pBase, 1.7, 1.9, 0, 0.19, 4.0, 0.19));
      decalMats.push(new THREE.Matrix4().makeRotationX(-Math.PI / 2).scale(new THREE.Vector3(10, 10, 1)).setPosition(sx, sy + 0.14, -sz));
      this.addGeoBytes(sGeo);
      disp.push(signTex, sGeo);
    }

    const pN = Math.min(poleBoxes.length, this.polesIM.instanceMatrix.count);
    for (let i = 0; i < pN; i++) this.polesIM.setMatrixAt(i, poleBoxes[i]);
    this.polesIM.count = pN; this.polesIM.instanceMatrix.needsUpdate = true;

    const lN = Math.min(lensMats.length, this.lensIM.instanceMatrix.count);
    for (let i = 0; i < lN; i++) this.lensIM.setMatrixAt(i, lensMats[i]);
    this.lensIM.count = lN; this.lensIM.instanceMatrix.needsUpdate = true;

    const prN = Math.min(porchMats.length, this.porchIM.instanceMatrix.count);
    for (let i = 0; i < prN; i++) this.porchIM.setMatrixAt(i, porchMats[i]);
    this.porchIM.count = prN; this.porchIM.instanceMatrix.needsUpdate = true;
    this.porchLightsCount = prN;

    const decalTex = makeGlowDecalTex();
    this.decalTex = decalTex;
    this.decalTexNode.value = decalTex;
    // Scale unit `tinyPlane` (0.01 x 0.01) up by 100 so world decal radius stays exact while keeping identical geometry!
    const dScale = new THREE.Matrix4().makeScale(100, 100, 1);
    const dcN = Math.min(decalMats.length, this.decalIM.instanceMatrix.count);
    for (let i = 0; i < dcN; i++) this.decalIM.setMatrixAt(i, decalMats[i].clone().multiply(dScale));
    this.decalIM.count = dcN; this.decalIM.instanceMatrix.needsUpdate = true;
    disp.push(decalTex);
  }

  private buildParkedCars(disp: { dispose(): void }[]): void {
    const spots: { tx: number; tz: number; yaw: number; specIdx: number }[] = [];
    const motel = this.plan.lots.find((l) => l.recipe.kind === 'motel');
    if (motel) {
      spots.push(
        { tx: motel.x + 8.5, tz: motel.z - 8.5, yaw: motel.turn, specIdx: 0 },
        { tx: motel.x + 8.5, tz: motel.z - 2.5, yaw: motel.turn, specIdx: 1 },
      );
    }
    const diner = this.plan.lots.find((l) => l.recipe.kind === 'diner');
    if (diner) {
      spots.push(
        { tx: diner.x - 8.0, tz: diner.z - 3.5, yaw: diner.turn, specIdx: 6 },
        { tx: diner.x - 8.0, tz: diner.z + 2.5, yaw: diner.turn, specIdx: 4 },
      );
    }
    const homes = this.plan.lots.filter((l) => l.recipe.kind === 'keys' || l.recipe.kind === 'cabin');
    if (homes[0]) {
      const h = homes[0];
      spots.push({ tx: h.x + Math.sin(h.turn) * 6.5, tz: h.z - Math.cos(h.turn) * 6.5, yaw: h.turn + Math.PI, specIdx: 7 });
    }
    if (!this.phone && homes[2]) {
      const h = homes[2];
      spots.push({ tx: h.x + Math.sin(h.turn) * 6.2, tz: h.z - Math.cos(h.turn) * 6.2, yaw: h.turn + Math.PI, specIdx: 8 });
    }
    const fuel = this.plan.lots.find((l) => l.recipe.kind === 'fuel');
    if (!this.phone && fuel) {
      spots.push({ tx: fuel.x - 7.5, tz: fuel.z - 6.0, yaw: fuel.turn, specIdx: 1 });
    }
    const shops = this.plan.lots.filter((l) => l.recipe.kind === 'shop');
    if (!this.phone && shops[1]) {
      const sh = shops[1];
      spots.push({ tx: sh.x + Math.sin(sh.turn) * 7.8, tz: sh.z - Math.cos(sh.turn) * 7.8, yaw: sh.turn + Math.PI * 0.5, specIdx: 0 });
    }

    const cache = new Map<number, THREE.BufferGeometry>();
    const parts: THREE.BufferGeometry[] = [];
    for (const sp of spots) {
      let base = cache.get(sp.specIdx);
      if (!base) {
        base = buildTrafficArchetype(VEHICLE_FLEET_SPECS[sp.specIdx], 'traffic');
        cache.set(sp.specIdx, base);
      }
      const g = base.clone();
      g.rotateY(sp.yaw);
      const y = this.heightAtTown(sp.tx, sp.tz) - TOWN_DATUM + 0.09;
      g.translate(sp.tx, y, -sp.tz);
      parts.push(g);
    }
    for (const bg of cache.values()) bg.dispose();
    if (parts.length === 0) return;

    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return;

    this.parkedMesh.geometry = merged;
    this.parkedMesh.visible = true;
    this.parkedCarsCount = spots.length;
    this.addGeoBytes(merged);
    disp.push(merged);
  }

  private buildTrees(disp: { dispose(): void }[]): void {
    const rng = new SeededRandom(this.plan.seed + 940);
    const sites: { x: number; y: number; z: number; size: number }[] = [];
    const plant = (x: number, z: number, size: number) => {
      if (z < 24) return;
      if (this.plan.lots.some((l) => Math.abs(l.x - x) < l.halfX + 1.5 && Math.abs(l.z - z) < l.halfZ + 1.5)) return;
      if (
        this.plan.streets.some(
          (s) =>
            x >= Math.min(s.a.x, s.b.x) - 9 &&
            x <= Math.max(s.a.x, s.b.x) + 9 &&
            z >= Math.min(s.a.z, s.b.z) - 9 &&
            z <= Math.max(s.a.z, s.b.z) + 9,
        )
      ) return;
      sites.push({ x, y: this.heightAtTown(x, z) - TOWN_DATUM, z: -z, size });
    };
    const yardCount = this.phone ? 95 : 160;
    const clumpCount = this.phone ? 26 : 48;
    const perClump = this.phone ? 10 : 14;
    for (let i = 0; i < yardCount; i++) plant(rng.range(-144, 144), rng.range(64, 472), rng.range(0.68, 1.24));
    for (let i = 0; i < clumpCount; i++) {
      const cx = rng.range(-245, 245);
      const cz = rng.range(84, 535);
      if (Math.abs(cx) < 145 && cz < 468) continue;
      for (let j = 0; j < perClump; j++) {
        plant(cx + rng.range(-22, 22), cz + rng.range(-18, 18), rng.range(0.85, 1.75));
      }
    }
    const maxTrees = this.trunksIM.instanceMatrix.count;
    const count = Math.min(sites.length, maxTrees);
    const jCount = this.phone ? 2 : 3;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const { x, y, z, size } = sites[i];
      dummy.position.set(x, y + 1.7 * size, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(size);
      dummy.updateMatrix();
      this.trunksIM.setMatrixAt(i, dummy.matrix);
      for (let j = 0; j < jCount; j++) {
        dummy.position.set(x + size * (j - (jCount - 1) * 0.5) * 1.3, y + size * (j === 1 ? 6.2 : 4.6), z + rng.range(-0.9, 0.9));
        dummy.rotation.set(0, rng.range(0, 6), rng.range(-0.4, 0.4));
        dummy.scale.set(2.15, rng.range(2.2, 3.2), 2.15).multiplyScalar(size);
        dummy.updateMatrix();
        this.leavesIM.setMatrixAt(i * jCount + j, dummy.matrix);
      }
    }
    this.trunksIM.count = count;
    this.leavesIM.count = count * jCount;
    this.trunksIM.instanceMatrix.needsUpdate = true;
    this.leavesIM.instanceMatrix.needsUpdate = true;
  }

  private buildBarricades(_disp: { dispose(): void }[]): void {
    const ys: THREE.Matrix4[] = [];
    const bs: THREE.Matrix4[] = [];
    const fs: THREE.Matrix4[] = [];
    const addAt = (base: THREE.Matrix4, u: number, h: number, v: number, sx: number, sy: number, sz: number) =>
      base.clone().multiply(new THREE.Matrix4().makeScale(sx, sy, sz).setPosition(u, h, v));

    for (const br of this.barricades) {
      const y = this.heightAtTown(br.tx, br.tz) - TOWN_DATUM + 0.08;
      const base = new THREE.Matrix4().makeRotationY(br.yaw).setPosition(br.tx, y, -br.tz);
      for (const ox of [-2.4, 0, 2.4]) {
        ys.push(addAt(base, ox, 0.46, 0, 2.2, 0.22, 0.14), addAt(base, ox, 1.12, 0, 2.2, 0.22, 0.14));
        bs.push(
          addAt(base, ox, 0.79, 0, 2.2, 0.22, 0.14),
          addAt(base, ox - 0.95, 0.68, 0, 0.12, 1.36, 0.12),
          addAt(base, ox + 0.95, 0.68, 0, 0.12, 1.36, 0.12),
        );
        fs.push(new THREE.Matrix4().makeTranslation(0, 1.40, 0).premultiply(base).multiply(new THREE.Matrix4().makeTranslation(ox, 0, 0)));
      }
    }
    const yN = Math.min(ys.length, this.barYIM.instanceMatrix.count);
    const bN = Math.min(bs.length, this.barBIM.instanceMatrix.count);
    const fN = Math.min(fs.length, this.barFlashIM.instanceMatrix.count);
    for (let i = 0; i < yN; i++) this.barYIM.setMatrixAt(i, ys[i]);
    for (let i = 0; i < bN; i++) this.barBIM.setMatrixAt(i, bs[i]);
    for (let i = 0; i < fN; i++) this.barFlashIM.setMatrixAt(i, fs[i]);
    this.barYIM.count = yN;
    this.barBIM.count = bN;
    this.barFlashIM.count = fN;
    this.barYIM.instanceMatrix.needsUpdate = this.barBIM.instanceMatrix.needsUpdate = this.barFlashIM.instanceMatrix.needsUpdate = true;
  }

  private addGeoBytes(g: THREE.BufferGeometry): void {
    let bytes = 0;
    for (const a of Object.values(g.attributes)) bytes += a.array.byteLength;
    if (g.index) bytes += g.index.array.byteLength;
    this.geometryBytes += bytes;
  }

  private finishStream(): void {
    const grp = this.pendingGroup;
    if (!grp || !this.block) return;
    grp.add(this.block.mesh);
    this.addGeoBytes(this.block.mesh.geometry);
    this.activeGroup = grp;
    this.disposables = this.pendingDisposables;
    this.pendingGroup = null;
    this.pendingDisposables = [];
    this.buildGen = null;
    this.group.add(grp);
    this.poolGroup.visible = true;
    this.loaded = true;
    this.loadElapsedMs = performance.now() - this.loadStartClock;
    const mem = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    this.heapAfterBytes = mem ? mem.usedJSHeapSize : null;
  }

  ensureLoaded(playerS: number): void {
    if (this.loaded || this.disposed) return;
    if (!this.buildGen) this.beginStream(playerS);
    while (this.buildGen) {
      const res = this.buildGen.next();
      if (res.done) {
        this.block = res.value;
        this.finishStream();
        break;
      }
      this.loadStepsDone++;
    }
  }

  update(playerS: number, origin: Vec3d, camera: THREE.Camera): void {
    if (this.disposed) return;
    const d = Math.abs(playerS - this.station);
    if (d <= EXIT_TOWN_LOAD_DIST && !this.loaded && !this.buildGen) {
      this.beginStream(playerS);
    } else if (d > EXIT_TOWN_DROP_DIST && (this.loaded || this.buildGen)) {
      this.unload();
    }
    if (this.buildGen) {
      const t0 = performance.now();
      while (this.buildGen && performance.now() - t0 < 4.5) {
        const res = this.buildGen.next();
        if (res.done) {
          this.block = res.value;
          this.finishStream();
          break;
        }
        this.loadStepsDone++;
      }
    }
    if (this.activeGroup && this.block) {
      const px = this.pos0[0] - origin[0];
      const py = TOWN_DATUM - origin[1];
      const pz = this.pos0[2] - origin[2];
      this.activeGroup.position.set(px, py, pz);
      this.poolGroup.position.set(px, py, pz);
      // Transform floating-origin camera into `activeGroup`-local space so lot LOD matches real distance!
      const dx = camera.position.x - px;
      const dy = camera.position.y - py;
      const dz = camera.position.z - pz;
      this.localCam.position.set(
        dx * this.cosT - dz * this.sinT,
        dy,
        dx * this.sinT + dz * this.cosT,
      );
      this.block.update(this.localCam);
      let tris = 0;
      let draws = 0;
      for (const root of [this.activeGroup, this.poolGroup]) {
        root.traverse((o) => {
          const m = o as THREE.Mesh & THREE.InstancedMesh;
          if (!m.visible) return;
          if (m.isInstancedMesh) {
            if (m.count > 0) {
              draws++;
              const tc = (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
              tris += tc * m.count;
            }
          } else if (m.isMesh) {
            draws++;
            if (m === this.block!.mesh) {
              tris += m.geometry.drawRange.count / 3;
            } else {
              tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3;
            }
          }
        });
      }
      this.townTris = Math.round(tris);
      this.townDraws = draws;
    }
  }

  getNearbyLamps(origin: Vec3d, maxCount = 6): readonly ExtraLamp[] {
    this.extraLampsOut.length = 0;
    if (!this.loaded) return this.extraLampsOut;
    const ox = origin[0];
    const oy = origin[1];
    const oz = origin[2];
    const cands: { d2: number; l: TownLampRec }[] = [];
    for (const l of this.lamps) {
      const dx = l.wx - ox;
      const dy = l.wy - oy;
      const dz = l.wz - oz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < 140 * 140) cands.push({ d2, l });
    }
    cands.sort((a, b) => a.d2 - b.d2);
    const n = Math.min(maxCount, cands.length);
    for (let i = 0; i < n; i++) {
      const l = cands[i].l;
      this.extraLampsOut.push({
        x: l.wx - ox,
        y: l.wy - oy,
        z: l.wz - oz,
        cd: l.cd,
        r: SODIUM_TINT.x,
        g: SODIUM_TINT.y,
        b: SODIUM_TINT.z,
      });
    }
    return this.extraLampsOut;
  }

  getStats(): TownMemoryStats {
    return {
      loaded: this.loaded,
      loading: this.buildGen !== null,
      loadStartS: this.loadStartS,
      loadStartDistM: this.loadStartDistM,
      loadStepsDone: this.loadStepsDone,
      loadStepsTotal: this.loadStepsTotal,
      loadElapsedMs: +this.loadElapsedMs.toFixed(1),
      heapBeforeBytes: this.heapBeforeBytes,
      heapAfterBytes: this.heapAfterBytes,
      heapDeltaBytes:
        this.heapBeforeBytes !== null && this.heapAfterBytes !== null
          ? this.heapAfterBytes - this.heapBeforeBytes
          : null,
      buildingAtlasBytes: this.atlasSide * this.atlasSide * 4,
      groundCanvasBytes: this.groundSide * this.groundSide * 4,
      signCanvasBytes: 2 * 1024 * 512 * 4,
      geometryBytes: this.geometryBytes,
      buildingsCount: this.plan.lots.length,
      streetsCount: this.plan.streets.length,
      parkedCarsCount: this.parkedCarsCount,
      lampsCount: this.lamps.length,
      porchLightsCount: this.porchLightsCount,
      barricadesCount: this.barricades.length,
      townTris: this.townTris,
      townDraws: this.townDraws,
    };
  }

  private unload(): void {
    this.buildGen = null;
    if (this.pendingGroup) {
      for (const d of this.pendingDisposables) d.dispose();
      this.pendingGroup = null;
      this.pendingDisposables = [];
    }
    if (this.activeGroup) {
      this.group.remove(this.activeGroup);
      this.activeGroup = null;
    }
    if (this.block) {
      this.block.dispose();
      this.block = null;
    }
    this.poolGroup.visible = false;
    this.groundMesh.geometry = this.tinyPlane;
    this.motelSignMesh.geometry = this.tinyPlane;
    this.dinerSignMesh.geometry = this.tinyPlane;
    this.parkedMesh.geometry = this.tinyTriCol;
    this.stripesMesh.geometry = this.tinyTriCol;
    for (const im of [this.polesIM, this.lensIM, this.porchIM, this.decalIM, this.trunksIM, this.leavesIM, this.barYIM, this.barBIM, this.barFlashIM]) {
      im.count = 0;
    }
    this.groundTexNode.value = this.dummyTex;
    this.motelSignTexNode.value = this.dummyTex;
    this.dinerSignTexNode.value = this.dummyTex;
    this.decalTexNode.value = this.dummyTex;
    this.groundTex = this.motelTex = this.dinerTex = this.decalTex = null;
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.heights = null;
    this.loaded = false;
    this.townTris = 0;
    this.townDraws = 0;
  }

  dispose(): void {
    this.disposed = true;
    this.unload();
  }
}
