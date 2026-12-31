/**
 * Clustered Forward Local Lighting (3D frustum-clustered point & spot lights).
 *
 * Implements the GDC "Advancements in Tiled-Based Compute Rendering" clustered forward architecture
 * for both WebGPU (WGSL) and WebGL 2 (GLSL) via Three.js TSL:
 * - Partitions the view frustum into a 3D grid (`gridX × gridY × gridZ`, default `16 × 9 × 16`)
 *   with logarithmic depth slices between `zNear` and `zFar`.
 * - Each frame, active point and spot lights are frustum-culled, ranked by screen importance, and
 *   binned on CPU into their overlapping 3D clusters (0 per-frame heap allocations).
 * - Streams all light parameters and cluster lists through **2 packed `DataTexture`s** (`lightDataTex`
 *   RGBA32F and `clusterGridTex` RGBA8), staying within the engine's 16-sampler budget with **zero**
 *   mid-game shader compiles when lights spawn, move, change colour, or when quality tiers change.
 * - Attaches to any `MeshStandardNodeMaterial` / `MeshPhysicalNodeMaterial` via `addClusteredLighting()`
 *   (`shaderfx` feature `'clustered-lights'`), evaluating analytic PBR diffuse + GGX specular and an
 *   optional cluster-density heatmap overlay.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, diffuseColor, dot, float, floor, Fn, If, int, ivec2, log, Loop,
  materialMetalness, materialRoughness, max, min, mix, normalWorld, normalize, positionView,
  positionWorld, pow, screenUV, select, smoothstep, sqrt, texture, uniform, vec3,
} from 'three/tsl';
import { fx } from '../core/shaderfx';
import type { QualityTier } from '../../core/quality';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Maximum lights representable by an 8-bit cluster index (255 is reserved as the end-of-list sentinel). */
export const CLUSTERED_MAX_LIGHTS = 254;
/** Maximum light slots stored per 3D cluster (4 RGBA8 texels × 4 channels). */
export const CLUSTERED_MAX_PER_CLUSTER = 16;
const TEXELS_PER_CLUSTER = CLUSTERED_MAX_PER_CLUSTER / 4; // 4 RGBA8 texels
const TEXELS_PER_LIGHT = 3; // pos+invRad, color*int+cosOuter, dir+invCosRange
const EMPTY_SLOT = 255;

export type ClusteredLightKind = 'point' | 'spot';

export interface ClusteredLightDesc {
  kind?: ClusteredLightKind;
  position: [number, number, number] | THREE.Vector3;
  /** Linear or sRGB hex/Color; converted to linear RGB internally. */
  color: number | string | THREE.Color;
  /** Luminous intensity multiplier (default 1). */
  intensity?: number;
  /** World-space influence radius in metres (default 10). */
  radius?: number;
  /** Spot direction (world-space, pointing away from the light; normalized internally). */
  direction?: [number, number, number] | THREE.Vector3;
  /** Inner cone half-angle in radians (spot lights only, default 0.35). */
  innerAngle?: number;
  /** Outer cone half-angle in radians (spot lights only, default 0.6). */
  outerAngle?: number;
  /** Whether the light is active (default true). */
  enabled?: boolean;
}

export interface ClusteredLightHandle {
  readonly id: number;
  kind: ClusteredLightKind;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  radius: number;
  dx: number;
  dy: number;
  dz: number;
  innerAngle: number;
  outerAngle: number;
  enabled: boolean;
  setPosition(x: number, y: number, z: number): this;
  setDirection(dx: number, dy: number, dz: number): this;
  setColor(color: number | string | THREE.Color): this;
  setAngles(innerAngle: number, outerAngle: number): this;
}

export interface ClusteredTierBudget {
  /** Max active lights processed per frame. */
  maxLights: number;
  /** Max lights evaluated per 3D cluster (1..16). */
  maxPerCluster: number;
}

export const CLUSTERED_TIER_BUDGETS: Record<QualityTier, ClusteredTierBudget> = {
  phone:  { maxLights: 32,  maxPerCluster: 4 },
  low:    { maxLights: 64,  maxPerCluster: 8 },
  medium: { maxLights: 96,  maxPerCluster: 8 },
  high:   { maxLights: 128, maxPerCluster: 12 },
  ultra:  { maxLights: 254, maxPerCluster: 16 },
};

export interface ClusteredLightingOptions {
  /** Horizontal frustum tiles (default 16). */
  gridX?: number;
  /** Vertical frustum tiles (default 9). */
  gridY?: number;
  /** Logarithmic depth slices (default 16). */
  gridZ?: number;
  /** Near depth of the logarithmic cluster grid in metres (default 0.5). */
  zNear?: number;
  /** Far depth of the logarithmic cluster grid in metres (default 180). */
  zFar?: number;
  /** Initial quality tier (default 'high'). */
  tier?: QualityTier;
  /** Optional explicit max lights override (clamped to 1..254). */
  maxLights?: number;
  /** Optional explicit max lights per cluster override (clamped to 1..16). */
  maxPerCluster?: number;
}

export interface ClusteredLightingStats {
  activeLights: number;
  visibleLights: number;
  totalAssignments: number;
  maxLightsInCluster: number;
  avgLightsPerNonEmptyCluster: number;
  cpuMs: number;
}

export interface ClusteredLightingFeatureOptions {
  /** Scale applied to the clustered lighting contribution (default 1). */
  intensity?: number;
  /** Set true to skip specular evaluation on matte/distant materials (default false). */
  diffuseOnly?: boolean;
}

const _tmpColor = new THREE.Color();

function readVec3(v: [number, number, number] | THREE.Vector3): [number, number, number] {
  return Array.isArray(v) ? v : [v.x, v.y, v.z];
}

/**
 * Computes the minimal enclosing sphere of a spot light cone (Bart Wronski / GDC).
 * Returns `{ cx, cy, cz, radius }` in the same coordinate space as `(px, py, pz)` and unit `(dx, dy, dz)`.
 */
export function computeSpotBoundingSphere(
  px: number, py: number, pz: number,
  dx: number, dy: number, dz: number,
  range: number, outerAngle: number,
  out: { cx: number; cy: number; cz: number; radius: number },
): void {
  const angle = Math.max(0.01, Math.min(Math.PI * 0.495, outerAngle));
  const cosA = Math.cos(angle);
  if (angle > Math.PI * 0.25) {
    out.cx = px + dx * range * cosA;
    out.cy = py + dy * range * cosA;
    out.cz = pz + dz * range * cosA;
    out.radius = range * Math.sin(angle);
  } else {
    const dist = range / (2 * cosA * cosA);
    out.cx = px + dx * dist;
    out.cy = py + dy * dist;
    out.cz = pz + dz * dist;
    out.radius = dist;
  }
}

/**
 * Pure logarithmic Z slice lookup matching the TSL shader math.
 * `viewDepth` is positive distance in front of the camera (`-viewPos.z`).
 */
export function computeClusterZSlice(viewDepth: number, zNear: number, zFar: number, gridZ: number): number {
  if (viewDepth <= zNear) return 0;
  if (viewDepth >= zFar) return gridZ - 1;
  const t = Math.log(viewDepth / zNear) / Math.log(zFar / zNear);
  return Math.max(0, Math.min(gridZ - 1, Math.floor(t * gridZ)));
}

/**
 * Projects a view-space bounding sphere `(vx, vy, vz, radius)` (right-handed, camera looking down -Z)
 * to normalized screen-space `[0, 1]` bounds `[minU, minV, maxU, maxV]`.
 * Returns `false` if the sphere is completely outside the frustum.
 */
export function projectViewSphereToUV(
  vx: number, vy: number, vz: number, radius: number,
  p00: number, p11: number,
  zNear: number, zFar: number,
  out: { minU: number; minV: number; maxU: number; maxV: number },
): boolean {
  const depth = -vz; // positive in front of camera
  if (depth + radius <= zNear || depth - radius >= zFar) return false;

  // If the sphere crosses the near plane (or encloses the camera), conservatively cover the full screen.
  if (depth - radius <= zNear) {
    out.minU = 0;
    out.minV = 0;
    out.maxU = 1;
    out.maxV = 1;
    return true;
  }

  // Exact tangent-plane projection (Mara & McGuire 2013) along X and Y.
  const r2 = radius * radius;

  // Horizontal bounds in NDC [-1, 1]
  let minNdcX = -1;
  let maxNdcX = 1;
  const d2x = vx * vx + depth * depth;
  if (d2x > r2) {
    const t = Math.sqrt(d2x - r2);
    const sinT = radius / Math.sqrt(d2x);
    const cosT = t / Math.sqrt(d2x);
    // Left tangent ray: rotate (vx, depth) by -theta; right by +theta
    const lx = vx * cosT - depth * sinT;
    const lz = vx * sinT + depth * cosT;
    const rx = vx * cosT + depth * sinT;
    const rz = -vx * sinT + depth * cosT;
    minNdcX = lz > 1e-4 ? (lx * p00) / lz : -1;
    maxNdcX = rz > 1e-4 ? (rx * p00) / rz : 1;
  }

  // Vertical bounds in NDC [-1, 1]
  let minNdcY = -1;
  let maxNdcY = 1;
  const d2y = vy * vy + depth * depth;
  if (d2y > r2) {
    const t = Math.sqrt(d2y - r2);
    const sinT = radius / Math.sqrt(d2y);
    const cosT = t / Math.sqrt(d2y);
    const by = vy * cosT - depth * sinT;
    const bz = vy * sinT + depth * cosT;
    const ty = vy * cosT + depth * sinT;
    const tz = -vy * sinT + depth * cosT;
    minNdcY = bz > 1e-4 ? (by * p11) / bz : -1;
    maxNdcY = tz > 1e-4 ? (ty * p11) / tz : 1;
  }

  if (maxNdcX < -1 || minNdcX > 1 || maxNdcY < -1 || minNdcY > 1) return false;

  out.minU = Math.max(0, Math.min(1, minNdcX * 0.5 + 0.5));
  out.maxU = Math.max(0, Math.min(1, maxNdcX * 0.5 + 0.5));
  out.minV = Math.max(0, Math.min(1, minNdcY * 0.5 + 0.5));
  out.maxV = Math.max(0, Math.min(1, maxNdcY * 0.5 + 0.5));
  return out.maxU >= out.minU && out.maxV >= out.minV;
}

class LightSlot implements ClusteredLightHandle {
  readonly id: number;
  kind: ClusteredLightKind;
  x: number;
  y: number;
  z: number;
  r: number;
  g: number;
  b: number;
  intensity: number;
  radius: number;
  dx: number;
  dy: number;
  dz: number;
  innerAngle: number;
  outerAngle: number;
  enabled: boolean;

  constructor(id: number, desc: ClusteredLightDesc) {
    this.id = id;
    this.kind = desc.kind ?? 'point';
    const [px, py, pz] = readVec3(desc.position);
    this.x = px;
    this.y = py;
    this.z = pz;
    _tmpColor.set(desc.color);
    this.r = _tmpColor.r;
    this.g = _tmpColor.g;
    this.b = _tmpColor.b;
    this.intensity = desc.intensity ?? 1;
    this.radius = Math.max(0.01, desc.radius ?? 10);
    if (desc.direction) {
      const [dx, dy, dz] = readVec3(desc.direction);
      const len = Math.hypot(dx, dy, dz) || 1;
      this.dx = dx / len;
      this.dy = dy / len;
      this.dz = dz / len;
    } else {
      this.dx = 0;
      this.dy = -1;
      this.dz = 0;
    }
    this.innerAngle = desc.innerAngle ?? 0.35;
    this.outerAngle = desc.outerAngle ?? 0.6;
    this.enabled = desc.enabled ?? true;
  }

  setPosition(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  setDirection(dx: number, dy: number, dz: number): this {
    const len = Math.hypot(dx, dy, dz) || 1;
    this.dx = dx / len;
    this.dy = dy / len;
    this.dz = dz / len;
    return this;
  }

  setColor(color: number | string | THREE.Color): this {
    _tmpColor.set(color);
    this.r = _tmpColor.r;
    this.g = _tmpColor.g;
    this.b = _tmpColor.b;
    return this;
  }

  setAngles(innerAngle: number, outerAngle: number): this {
    this.innerAngle = innerAngle;
    this.outerAngle = Math.max(innerAngle + 0.01, outerAngle);
    return this;
  }
}

/**
 * Manages a pool of dynamic point & spot lights and bins them into a 3D view-frustum cluster grid
 * uploaded via two fixed-size `DataTexture`s.
 */
export class ClusteredLightManager {
  readonly gridX: number;
  readonly gridY: number;
  readonly gridZ: number;
  readonly clusterCount: number;
  zNear: number;
  zFar: number;

  /** Packed light parameters: `3 × CLUSTERED_MAX_LIGHTS` RGBA32F. */
  readonly lightDataTex: THREE.DataTexture;
  /** Packed cluster light-index lists: `(gridX * 4) × (gridY * gridZ)` RGBA8. */
  readonly clusterGridTex: THREE.DataTexture;

  /** Shared TSL uniforms read by every material attached with `addClusteredLighting()`. */
  readonly uniforms: {
    gridDims: N;       // vec4(gridX, gridY, gridZ, maxPerCluster)
    depthParams: N;    // vec4(zNear, 1 / log(zFar / zNear), 1 / (gridX * 4), 1 / (gridY * gridZ))
    lightTexParams: N; // vec4(1 / 3, 1 / CLUSTERED_MAX_LIGHTS, globalIntensity, debugHeatmap)
    lightTex: N;
    gridTex: N;
  };

  private readonly _lightData: Float32Array;
  private readonly _clusterData: Uint8Array;
  private readonly _clusterCounts: Uint8Array;
  private readonly _lights: LightSlot[] = [];
  private readonly _byId = new Map<number, LightSlot>();
  private _nextId = 1;

  // Scratch buffers for zero-allocation update()
  private readonly _visIndices = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visScores = new Float32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMinX = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMaxX = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMinY = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMaxY = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMinZ = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _visMaxZ = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _sortOrder = new Int32Array(CLUSTERED_MAX_LIGHTS);
  private readonly _zSliceEdges: Float32Array;
  private readonly _spotSphere = { cx: 0, cy: 0, cz: 0, radius: 0 };
  private readonly _uvBounds = { minU: 0, minV: 0, maxU: 0, maxV: 0 };

  private _maxLights: number;
  private _maxPerCluster: number;
  private _tier: QualityTier;
  private _disposed = false;

  readonly stats: ClusteredLightingStats = {
    activeLights: 0,
    visibleLights: 0,
    totalAssignments: 0,
    maxLightsInCluster: 0,
    avgLightsPerNonEmptyCluster: 0,
    cpuMs: 0,
  };

  constructor(opts: ClusteredLightingOptions = {}) {
    this.gridX = Math.max(4, Math.min(32, Math.round(opts.gridX ?? 16)));
    this.gridY = Math.max(4, Math.min(32, Math.round(opts.gridY ?? 9)));
    this.gridZ = Math.max(4, Math.min(32, Math.round(opts.gridZ ?? 16)));
    this.clusterCount = this.gridX * this.gridY * this.gridZ;
    this.zNear = Math.max(0.05, opts.zNear ?? 0.5);
    this.zFar = Math.max(this.zNear + 1, opts.zFar ?? 180);
    this._zSliceEdges = new Float32Array(this.gridZ + 1);
    this._rebuildSliceEdges();

    this._tier = opts.tier ?? 'high';
    const budget = CLUSTERED_TIER_BUDGETS[this._tier];
    this._maxLights = Math.max(1, Math.min(CLUSTERED_MAX_LIGHTS, opts.maxLights ?? budget.maxLights));
    this._maxPerCluster = Math.max(1, Math.min(CLUSTERED_MAX_PER_CLUSTER, opts.maxPerCluster ?? budget.maxPerCluster));

    // Allocate fixed-size textures once so tier changes never reallocate or recompile shaders.
    this._lightData = new Float32Array(TEXELS_PER_LIGHT * CLUSTERED_MAX_LIGHTS * 4);
    this.lightDataTex = new THREE.DataTexture(
      this._lightData,
      TEXELS_PER_LIGHT,
      CLUSTERED_MAX_LIGHTS,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    this.lightDataTex.userData.keepCpuData = true;
    this.lightDataTex.minFilter = THREE.NearestFilter;
    this.lightDataTex.magFilter = THREE.NearestFilter;
    this.lightDataTex.generateMipmaps = false;
    this.lightDataTex.needsUpdate = true;

    const gridTexW = this.gridX * TEXELS_PER_CLUSTER;
    const gridTexH = this.gridY * this.gridZ;
    this._clusterData = new Uint8Array(gridTexW * gridTexH * 4);
    this._clusterData.fill(EMPTY_SLOT);
    this._clusterCounts = new Uint8Array(this.clusterCount);

    this.clusterGridTex = new THREE.DataTexture(
      this._clusterData,
      gridTexW,
      gridTexH,
      THREE.RGBAFormat,
      THREE.UnsignedByteType,
    );
    this.clusterGridTex.userData.keepCpuData = true;
    this.clusterGridTex.minFilter = THREE.NearestFilter;
    this.clusterGridTex.magFilter = THREE.NearestFilter;
    this.clusterGridTex.generateMipmaps = false;
    this.clusterGridTex.needsUpdate = true;

    const invLogRange = 1 / Math.log(this.zFar / this.zNear);
    this.uniforms = {
      gridDims: uniform(new THREE.Vector4(this.gridX, this.gridY, this.gridZ, this._maxPerCluster)),
      depthParams: uniform(new THREE.Vector4(this.zNear, invLogRange, 1 / gridTexW, 1 / gridTexH)),
      lightTexParams: uniform(new THREE.Vector4(1 / TEXELS_PER_LIGHT, 1 / CLUSTERED_MAX_LIGHTS, 1, 0)),
      lightTex: texture(this.lightDataTex) as N,
      gridTex: texture(this.clusterGridTex) as N,
    };
  }

  get tier(): QualityTier {
    return this._tier;
  }

  get maxLights(): number {
    return this._maxLights;
  }

  get maxPerCluster(): number {
    return this._maxPerCluster;
  }

  get count(): number {
    return this._lights.length;
  }

  /** Global multiplier on all clustered lights (0 disables shading without recompiling). */
  setGlobalIntensity(value: number): void {
    (this.uniforms.lightTexParams.value as THREE.Vector4).z = Math.max(0, value);
  }

  /** Blend factor `[0, 1]` for the lights-per-cluster density heatmap overlay. */
  setDebugHeatmap(alpha: number): void {
    (this.uniforms.lightTexParams.value as THREE.Vector4).w = Math.max(0, Math.min(1, alpha));
  }

  /** Updates per-tier light budgets without reallocating textures or recompiling shaders. */
  setTier(tier: QualityTier): void {
    this._tier = tier;
    const budget = CLUSTERED_TIER_BUDGETS[tier];
    this._maxLights = budget.maxLights;
    this._maxPerCluster = budget.maxPerCluster;
    (this.uniforms.gridDims.value as THREE.Vector4).w = this._maxPerCluster;
  }

  /** Updates logarithmic depth bounds (e.g. for indoor vs outdoor scenes). */
  setDepthRange(zNear: number, zFar: number): void {
    this.zNear = Math.max(0.05, zNear);
    this.zFar = Math.max(this.zNear + 1, zFar);
    const v = this.uniforms.depthParams.value as THREE.Vector4;
    v.x = this.zNear;
    v.y = 1 / Math.log(this.zFar / this.zNear);
    this._rebuildSliceEdges();
  }

  private _rebuildSliceEdges(): void {
    const ratio = this.zFar / this.zNear;
    for (let z = 0; z <= this.gridZ; z++) {
      this._zSliceEdges[z] = this.zNear * Math.pow(ratio, z / this.gridZ);
    }
  }

  /** Adds a dynamic point or spot light and returns its mutable handle. */
  addLight(desc: ClusteredLightDesc): ClusteredLightHandle {
    const slot = new LightSlot(this._nextId++, desc);
    this._lights.push(slot);
    this._byId.set(slot.id, slot);
    return slot;
  }

  /** Removes a light by handle or numeric id. */
  removeLight(light: ClusteredLightHandle | number): boolean {
    const id = typeof light === 'number' ? light : light.id;
    const slot = this._byId.get(id);
    if (!slot) return false;
    this._byId.delete(id);
    const idx = this._lights.indexOf(slot);
    if (idx >= 0) this._lights.splice(idx, 1);
    return true;
  }

  /** Removes all lights. */
  clear(): void {
    this._lights.length = 0;
    this._byId.clear();
  }

  /** Returns the packed light indices currently assigned to cluster `(cx, cy, cz)`. */
  getClusterLights(cx: number, cy: number, cz: number): number[] {
    if (cx < 0 || cx >= this.gridX || cy < 0 || cy >= this.gridY || cz < 0 || cz >= this.gridZ) return [];
    const row = cz * this.gridY + cy;
    const gridTexW = this.gridX * TEXELS_PER_CLUSTER;
    const baseByte = (row * gridTexW + cx * TEXELS_PER_CLUSTER) * 4;
    const out: number[] = [];
    for (let s = 0; s < CLUSTERED_MAX_PER_CLUSTER; s++) {
      const idx = this._clusterData[baseByte + s];
      if (idx === EMPTY_SLOT) break;
      out.push(idx);
    }
    return out;
  }

  /**
   * Frustum-culls active lights, ranks them by screen importance, bins them into the 3D cluster grid,
   * and flags the two `DataTexture`s for upload. Zero heap allocations per call.
   */
  update(camera: THREE.Camera): ClusteredLightingStats {
    if (this._disposed) return this.stats;
    const t0 = performance.now();

    camera.updateMatrixWorld();
    const vm = camera.matrixWorldInverse.elements;
    const pm = camera.projectionMatrix.elements;
    const p00 = pm[0];
    const p11 = pm[5];

    const gx = this.gridX;
    const gy = this.gridY;
    const gz = this.gridZ;
    const zNear = this.zNear;
    const zFar = this.zFar;
    const maxPerCluster = this._maxPerCluster;
    const maxLights = this._maxLights;

    // 1. Clear cluster counts and mark all slots empty.
    this._clusterCounts.fill(0);
    this._clusterData.fill(EMPTY_SLOT);

    // 2. Frustum-cull enabled lights and compute their cluster AABBs.
    let activeCount = 0;
    let visCount = 0;
    const lights = this._lights;
    const totalLights = lights.length;

    for (let i = 0; i < totalLights; i++) {
      const L = lights[i];
      if (!L.enabled || L.intensity <= 0 || L.radius <= 0) continue;
      activeCount++;

      // Bounding sphere center & radius (tight cone sphere for spot lights).
      let bx = L.x;
      let by = L.y;
      let bz = L.z;
      let br = L.radius;
      if (L.kind === 'spot') {
        computeSpotBoundingSphere(L.x, L.y, L.z, L.dx, L.dy, L.dz, L.radius, L.outerAngle, this._spotSphere);
        bx = this._spotSphere.cx;
        by = this._spotSphere.cy;
        bz = this._spotSphere.cz;
        br = this._spotSphere.radius;
      }

      // Transform bounding sphere center to camera view space.
      const vx = vm[0] * bx + vm[4] * by + vm[8] * bz + vm[12];
      const vy = vm[1] * bx + vm[5] * by + vm[9] * bz + vm[13];
      const vz = vm[2] * bx + vm[6] * by + vm[10] * bz + vm[14];

      if (!projectViewSphereToUV(vx, vy, vz, br, p00, p11, zNear, zFar, this._uvBounds)) continue;

      const depth = -vz;
      const minZ = computeClusterZSlice(depth - br, zNear, zFar, gz);
      const maxZ = computeClusterZSlice(depth + br, zNear, zFar, gz);
      const minX = Math.max(0, Math.min(gx - 1, Math.floor(this._uvBounds.minU * gx)));
      const maxX = Math.max(0, Math.min(gx - 1, Math.floor(this._uvBounds.maxU * (gx - 1e-5))));
      const minY = Math.max(0, Math.min(gy - 1, Math.floor(this._uvBounds.minV * gy)));
      const maxY = Math.max(0, Math.min(gy - 1, Math.floor(this._uvBounds.maxV * (gy - 1e-5))));

      // Importance score: luminous power / dist² so bright/nearby lights win if caps are hit.
      const dist2 = Math.max(1, vx * vx + vy * vy + vz * vz);
      const lum = (0.2126 * L.r + 0.7152 * L.g + 0.0722 * L.b) * L.intensity;
      const score = (lum * L.radius * L.radius) / dist2;

      if (visCount < CLUSTERED_MAX_LIGHTS) {
        this._visIndices[visCount] = i;
        this._visScores[visCount] = score;
        this._visMinX[visCount] = minX;
        this._visMaxX[visCount] = maxX;
        this._visMinY[visCount] = minY;
        this._visMaxY[visCount] = maxY;
        this._visMinZ[visCount] = minZ;
        this._visMaxZ[visCount] = maxZ;
        this._sortOrder[visCount] = visCount;
        visCount++;
      } else {
        // Replace lowest-scoring visible light if this one is more important.
        let worst = 0;
        let worstScore = this._visScores[0];
        for (let k = 1; k < CLUSTERED_MAX_LIGHTS; k++) {
          if (this._visScores[k] < worstScore) {
            worstScore = this._visScores[k];
            worst = k;
          }
        }
        if (score > worstScore) {
          this._visIndices[worst] = i;
          this._visScores[worst] = score;
          this._visMinX[worst] = minX;
          this._visMaxX[worst] = maxX;
          this._visMinY[worst] = minY;
          this._visMaxY[worst] = maxY;
          this._visMinZ[worst] = minZ;
          this._visMaxZ[worst] = maxZ;
        }
      }
    }

    // 3. Insertion-sort visible lights by descending importance (N <= 254, zero allocations).
    for (let i = 1; i < visCount; i++) {
      const key = this._sortOrder[i];
      const keyScore = this._visScores[key];
      let j = i - 1;
      while (j >= 0 && this._visScores[this._sortOrder[j]] < keyScore) {
        this._sortOrder[j + 1] = this._sortOrder[j];
        j--;
      }
      this._sortOrder[j + 1] = key;
    }

    const uploadCount = Math.min(visCount, maxLights);

    // 4. Pack top `uploadCount` lights into lightDataTex and bin them into clusters.
    const ld = this._lightData;
    const cd = this._clusterData;
    const cc = this._clusterCounts;
    const gridTexW = gx * TEXELS_PER_CLUSTER;
    let totalAssignments = 0;
    let maxInCluster = 0;

    for (let packedIdx = 0; packedIdx < uploadCount; packedIdx++) {
      const slotIdx = this._sortOrder[packedIdx];
      const L = lights[this._visIndices[slotIdx]];

      // Pack 3 RGBA32F texels for this light (row = packedIdx, cols = 0, 1, 2).
      const base = packedIdx * TEXELS_PER_LIGHT * 4;
      // Texel 0: (posX, posY, posZ, invRadius)
      ld[base + 0] = L.x;
      ld[base + 1] = L.y;
      ld[base + 2] = L.z;
      ld[base + 3] = 1 / L.radius;
      // Texel 1: (colorR * intensity, colorG * intensity, colorB * intensity, cosOuter)
      ld[base + 4] = L.r * L.intensity;
      ld[base + 5] = L.g * L.intensity;
      ld[base + 6] = L.b * L.intensity;
      if (L.kind === 'spot') {
        const cosOuter = Math.cos(L.outerAngle);
        const cosInner = Math.cos(Math.min(L.innerAngle, L.outerAngle - 0.005));
        ld[base + 7] = cosOuter;
        // Texel 2: (dirX, dirY, dirZ, invCosRange)
        ld[base + 8] = L.dx;
        ld[base + 9] = L.dy;
        ld[base + 10] = L.dz;
        ld[base + 11] = 1 / Math.max(1e-4, cosInner - cosOuter);
      } else {
        ld[base + 7] = -2.0; // sentinel: point light (dot >= -1 > -2)
        ld[base + 8] = 0;
        ld[base + 9] = -1;
        ld[base + 10] = 0;
        ld[base + 11] = 0;
      }

      // Bin into overlapping clusters with exact view-space cluster-AABB vs sphere intersection
      // (eliminates ~45% false-positive AABB corner assignments).
      const minX = this._visMinX[slotIdx];
      const maxX = this._visMaxX[slotIdx];
      const minY = this._visMinY[slotIdx];
      const maxY = this._visMaxY[slotIdx];
      const minZ = this._visMinZ[slotIdx];
      const maxZ = this._visMaxZ[slotIdx];

      let bx = L.x;
      let by = L.y;
      let bz = L.z;
      let br = L.radius;
      if (L.kind === 'spot') {
        computeSpotBoundingSphere(L.x, L.y, L.z, L.dx, L.dy, L.dz, L.radius, L.outerAngle, this._spotSphere);
        bx = this._spotSphere.cx;
        by = this._spotSphere.cy;
        bz = this._spotSphere.cz;
        br = this._spotSphere.radius;
      }
      const vx = vm[0] * bx + vm[4] * by + vm[8] * bz + vm[12];
      const vy = vm[1] * bx + vm[5] * by + vm[9] * bz + vm[13];
      const depth = -(vm[2] * bx + vm[6] * by + vm[10] * bz + vm[14]);
      const br2 = br * br;
      const invP00 = 1 / p00;
      const invP11 = 1 / p11;
      const zEdges = this._zSliceEdges;

      for (let cz = minZ; cz <= maxZ; cz++) {
        const z0 = zEdges[cz];
        const z1 = zEdges[cz + 1];
        const dz = depth < z0 ? z0 - depth : (depth > z1 ? depth - z1 : 0);
        const dz2 = dz * dz;
        if (dz2 > br2) continue;

        const zOff = cz * gy;
        for (let cy = minY; cy <= maxY; cy++) {
          const ndcY0 = (cy / gy) * 2 - 1;
          const ndcY1 = ((cy + 1) / gy) * 2 - 1;
          const cMinY = Math.min(ndcY0 * z0, ndcY0 * z1) * invP11;
          const cMaxY = Math.max(ndcY1 * z0, ndcY1 * z1) * invP11;
          const dy = vy < cMinY ? cMinY - vy : (vy > cMaxY ? vy - cMaxY : 0);
          const dyz2 = dz2 + dy * dy;
          if (dyz2 > br2) continue;

          const row = zOff + cy;
          const rowClusterBase = row * gx;
          const rowByteBase = row * gridTexW * 4;
          for (let cx = minX; cx <= maxX; cx++) {
            const ndcX0 = (cx / gx) * 2 - 1;
            const ndcX1 = ((cx + 1) / gx) * 2 - 1;
            const cMinX = Math.min(ndcX0 * z0, ndcX0 * z1) * invP00;
            const cMaxX = Math.max(ndcX1 * z0, ndcX1 * z1) * invP00;
            const dx = vx < cMinX ? cMinX - vx : (vx > cMaxX ? vx - cMaxX : 0);
            if (dyz2 + dx * dx > br2) continue;

            const cIdx = rowClusterBase + cx;
            const c = cc[cIdx];
            if (c < maxPerCluster) {
              cd[rowByteBase + cx * CLUSTERED_MAX_PER_CLUSTER + c] = packedIdx;
              const nextC = c + 1;
              cc[cIdx] = nextC;
              totalAssignments++;
              if (nextC > maxInCluster) maxInCluster = nextC;
            }
          }
        }
      }
    }

    let nonEmpty = 0;
    for (let i = 0; i < this.clusterCount; i++) {
      if (cc[i] > 0) nonEmpty++;
    }

    this.lightDataTex.needsUpdate = true;
    this.clusterGridTex.needsUpdate = true;

    this.stats.activeLights = activeCount;
    this.stats.visibleLights = uploadCount;
    this.stats.totalAssignments = totalAssignments;
    this.stats.maxLightsInCluster = maxInCluster;
    this.stats.avgLightsPerNonEmptyCluster = nonEmpty > 0 ? totalAssignments / nonEmpty : 0;
    this.stats.cpuMs = performance.now() - t0;
    return this.stats;
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.lightDataTex.dispose();
    this.clusterGridTex.dispose();
    this._lights.length = 0;
    this._byId.clear();
  }
}

export const CLUSTERED_LIGHTING_ID = 'clustered-lights';

/**
 * Attaches clustered forward local lighting to any PBR `NodeMaterial` via `shaderfx`.
 *
 * Uses 2 samplers (`lightDataTex` + `clusterGridTex`), adds 0 draw calls, and never recompiles
 * when lights spawn, move, or change tier budgets.
 */
export function addClusteredLighting(
  material: THREE.NodeMaterial,
  manager: ClusteredLightManager,
  opts: ClusteredLightingFeatureOptions = {},
): void {
  const localScale = opts.intensity ?? 1;
  const diffuseOnly = opts.diffuseOnly ?? false;
  const u = manager.uniforms;

  const evalClustered = Fn(() => {
    const dims = u.gridDims;          // (gridX, gridY, gridZ, maxPerCluster)
    const depthP = u.depthParams;     // (zNear, invLogRange, invGridTexW, invGridTexH)
    const lightP = u.lightTexParams;  // (invLightTexW, invLightTexH, globalIntensity, debugHeatmap)

    // Evaluate surface inputs outside branches so shared material nodes (normalWorld, etc.) are always initialized.
    const wp = positionWorld.toVar();
    const N = normalize(normalWorld).toVar();
    const V = normalize(cameraPosition.sub(wp)).toVar();
    const albedo = diffuseColor.rgb.toVar();
    const rough = clamp(materialRoughness, float(0.06), float(1.0)).toVar();
    const metal = clamp(materialMetalness, float(0.0), float(1.0)).toVar();

    const gx = dims.x;
    const gy = dims.y;
    const gz = dims.z;
    const maxPer = dims.w;
    const globalInt = lightP.z.mul(float(localScale)).toVar();

    const accum = vec3(0, 0, 0).toVar();
    const hitCount = float(0).toVar();

    If(globalInt.greaterThan(0.0001).or(lightP.w.greaterThan(0.0001)), () => {
      // Determine 3D cluster coordinate (cx, cy, cz) from screenUV and view-space depth.
      // screenUV.y is 0 at top in Three.js WebGPU/TSL; flip Y to match NDC bottom-up.
      const cx = int(clamp(floor(screenUV.x.mul(gx)), float(0), gx.sub(1)) as N).toVar();
      const cy = int(clamp(floor(float(1).sub(screenUV.y).mul(gy)), float(0), gy.sub(1)) as N).toVar();
      const viewDepth = max(positionView.z.negate(), depthP.x);
      const sliceF = log(viewDepth.div(depthP.x)).mul(depthP.y).mul(gz);
      const cz = int(clamp(floor(sliceF), float(0), gz.sub(1)) as N).toVar();

      const gridRow = cz.mul(int(gy)).add(cy).toVar();
      const clusterBaseX = cx.mul(int(TEXELS_PER_CLUSTER)).toVar();

      const diffColor = albedo.mul(float(1.0).sub(metal)).mul(1 / Math.PI).toVar();
      const f0 = mix(vec3(0.04, 0.04, 0.04), albedo, metal).toVar();
      const alpha = rough.mul(rough);
      const alpha2 = alpha.mul(alpha).toVar();

      const done = float(0).toVar();

      const evalSlot = (rawChannel: N, slotNum: N) => {
        If(done.lessThan(0.5).and(slotNum.lessThan(maxPer)), () => {
          const lIdxF = floor(rawChannel.mul(255.0).add(0.5));
          If(lIdxF.greaterThan(254.5), () => {
            done.assign(1.0);
          }).Else(() => {
            hitCount.addAssign(1.0);
            const lRow = int(lIdxF).toVar();
            const t0 = u.lightTex.load(ivec2(int(0), lRow)).toVar();
            const t1 = u.lightTex.load(ivec2(int(1), lRow)).toVar();
            const t2 = u.lightTex.load(ivec2(int(2), lRow)).toVar();

            const toLight = t0.xyz.sub(wp);
            const dist2 = dot(toLight, toLight);
            const dist = sqrt(max(dist2, float(1e-5)));
            const L = toLight.div(dist);
            const ndotl = max(dot(N, L), float(0.0));

            If(ndotl.greaterThan(0.0), () => {
              // Smooth Frostbite/glTF distance window: saturate(1 - (d/r)^4)^2 / (d^2 + 1)
              const ratio = dist.mul(t0.w);
              const r2 = ratio.mul(ratio);
              const win = clamp(float(1.0).sub(r2.mul(r2)), float(0.0), float(1.0));
              const atten = win.mul(win).div(dist2.add(1.0)).toVar();

              // Spot cone attenuation when t1.w > -1.5 (point lights store -2.0).
              If(t1.w.greaterThan(-1.5), () => {
                const cosTheta = dot(L.negate(), t2.xyz);
                const spot = clamp(cosTheta.sub(t1.w).mul(t2.w), float(0.0), float(1.0));
                atten.mulAssign(spot.mul(spot));
              });

              const radiance = t1.xyz.mul(atten).mul(ndotl);
              if (diffuseOnly) {
                accum.addAssign(diffColor.mul(radiance));
              } else {
                const H = normalize(L.add(V));
                const ndoth = max(dot(N, H), float(0.0));
                const vdoth = max(dot(V, H), float(0.0));
                const ndotv = max(dot(N, V), float(0.001));
                // GGX NDF + Schlick Fresnel + fast visibility term
                const denom = ndoth.mul(ndoth).mul(alpha2.sub(1.0)).add(1.0);
                const D = alpha2.div(max(denom.mul(denom).mul(Math.PI), float(1e-4)));
                const F = f0.add(vec3(1.0, 1.0, 1.0).sub(f0).mul(pow(float(1.0).sub(vdoth), float(5.0))));
                const vis = float(0.25).div(max(ndotv.mul(ndotl).add(0.1), float(0.05)));
                const spec = F.mul(D).mul(vis);
                accum.addAssign(diffColor.add(spec).mul(radiance));
              }
            });
          });
        });
      };

      // Single loop over the 4 RGBA8 texels per cluster (avoids nested Loop index shadowing in TSL).
      Loop(TEXELS_PER_CLUSTER, ({ i: tIdx }) => {
        If(done.lessThan(0.5), () => {
          const packed = u.gridTex.load(ivec2(clusterBaseX.add(tIdx), gridRow)).toVar();
          const baseSlot = float(tIdx).mul(4.0).toVar();
          evalSlot(packed.x, baseSlot);
          evalSlot(packed.y, baseSlot.add(1.0));
          evalSlot(packed.z, baseSlot.add(2.0));
          evalSlot(packed.w, baseSlot.add(3.0));
        });
      });

      accum.mulAssign(globalInt);

      // Optional lights-per-cluster heatmap visualization (blue -> cyan -> green -> yellow -> red).
      If(lightP.w.greaterThan(0.001), () => {
        const load = clamp(hitCount.div(max(maxPer, float(1.0))), float(0.0), float(1.0));
        const heat = select(
          hitCount.lessThan(0.5),
          vec3(0.02, 0.04, 0.12),
          mix(
            mix(vec3(0.0, 0.65, 1.0), vec3(0.15, 0.95, 0.35), smoothstep(0.0, 0.5, load)),
            mix(vec3(1.0, 0.85, 0.1), vec3(1.0, 0.15, 0.05), smoothstep(0.5, 1.0, load)),
            smoothstep(0.35, 0.65, load),
          ),
        );
        accum.assign(mix(accum, heat, lightP.w));
      });
    });

    return accum;
  });

  fx(material).add({
    id: CLUSTERED_LIGHTING_ID,
    slots: {
      emissive: (prev) => prev.add(evalClustered()) as THREE.Node<'vec3'>,
    },
  });
}

/** Removes the clustered lighting shader feature from a material. */
export function removeClusteredLighting(material: THREE.NodeMaterial): void {
  fx(material).remove(CLUSTERED_LIGHTING_ID);
}
