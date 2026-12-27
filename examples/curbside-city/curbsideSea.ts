/**
 * Curbside's Storm Rescue sea (`examples/curbside-city/curbsideSea.ts`):
 *
 * One `StormSea` per coastal or flat-lake map (Low Key, Palmera, the City's harbour, Port Sterling, Test Lake),
 * replacing the flat sea plane, `CrestOcean`, and the shore's painted waves while keeping Curbside's turquoise day
 * palette, deep moonlit night sea, and linear sky horizon seam. Mountain relief maps (Northridge, Northpass) keep
 * their sloping `mountainWater` rivers and lakes; `CrestOcean` is removed everywhere.
 *
 * Exposes a `SeaField` (`seaField.ts`) backed directly by the live `StormSea`, so boats (`feat/curbside-boats`),
 * swimmers, cars, bullets, and debris share the exact surface and `FoamField` the picture shows.
 */
import * as THREE from 'three/webgpu';
import { NO_DEPTH } from '../../src/webgpu/core/world';
import { StormSea, seaFoamTexture, seaTextureSteps, type SeaLamp, type SeaLighting, type SeaSample, type StormSeaProExtension } from '../../src/webgpu/water/stormSea';
import { DEFAULT_FFT_HIGH_CASCADES, DEFAULT_FFT_ULTRA_CASCADES, FftWaveCascades } from '../../src/webgpu/water/fftWaves';
import { applyShorePhysics } from '../../src/webgpu/water/shorePhysics';
import { applyBreakerFoam } from '../../src/webgpu/water/breakerFoam';
import { shadeWaterOptics } from '../../src/webgpu/water/waterOptics';
import type { FoamField } from '../../src/webgpu/water/foamField';
import type { QualityTier, Steps } from '../../src/index';
import { liftOf, type CityMapFile, type WorldLift } from '../../src/kits/urban/index';
import { coastDistance, sandDistance, type IslandField } from './island/islandField';
import type { Foot } from './causewayPlan';
import type { RoadGraph } from './island/roadGraph';
import { islandBounds } from './island/islandGround';
import { islandEnv, seaHorizon } from './island/ubTsl';
import { placeFor } from './places/index';
import { coastalSea, type SeaField } from './seaField';
import type { SoftEmit } from './curbsidePhase6';

export interface CurbsideSeaMeshSpec {
  readonly radius: number;
  readonly around: number;
  readonly rings: number;
  readonly detail: boolean;
  readonly lamps: number;
  readonly coastRes: number;
}

/** Single-draw ring-grid sizing per tier (phone ~8.4k tris, high ~16.1k tris on NO_DEPTH for ≤ 2 ms sea cost on P1000). */
export const CURBSIDE_SEA_TIERS: Readonly<Record<QualityTier, CurbsideSeaMeshSpec>> = {
  phone: { radius: 440, around: 96, rings: 44, detail: false, lamps: 4, coastRes: 256 },
  low: { radius: 680, around: 112, rings: 48, detail: true, lamps: 6, coastRes: 256 },
  medium: { radius: 850, around: 132, rings: 52, detail: true, lamps: 6, coastRes: 320 },
  high: { radius: 980, around: 144, rings: 56, detail: true, lamps: 8, coastRes: 384 },
  ultra: { radius: 1200, around: 176, rings: 70, detail: true, lamps: 8, coastRes: 384 },
};

/** Maps whose water uses `StormSea` (excludes lifted mountain rivers/lakes on Northridge and Northpass). */
export function usesStormSea(mapId: string, map: Pick<CityMapFile, 'terrain'>): boolean {
  if (placeFor(mapId).ground.relief) return false;
  if (map.terrain && !map.terrain.sea) return false;
  return true;
}

/** Fixed pier pilings & bridge piles so `StormSea`'s waterline collar clings to them at zero draw cost. */
interface WaterCollar {
  x: number;
  z: number;
  r: number;
}

export function planWaterCollars(
  map: Pick<CityMapFile, 'piers' | 'props'>,
  field: IslandField,
  /** The bridges' (`causewayPlan.ts`). */
  feet: readonly Foot[] = [],
): WaterCollar[] {
  const collars: WaterCollar[] = [];
  for (const p of (map.piers ?? []) as readonly { x: number; z: number; rot: number; length: number; width: number }[]) {
    const sx = Math.sin(p.rot), cz = Math.cos(p.rot);
    const rx = cz, rz = -sx;
    const hw = Math.max(0.8, p.width * 0.5 - 0.3);
    const steps = Math.max(2, Math.round(p.length / 10));
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * p.length;
      const px = p.x + sx * d, pz = p.z + cz * d;
      for (const side of [-1, 1]) {
        const cx = px + rx * hw * side, czp = pz + rz * hw * side;
        if (coastDistance(field, cx, czp) < 0.2) collars.push({ x: cx, z: czp, r: 1.6 });
      }
    }
  }
  collars.push(...feet);
  for (const prop of (map.props ?? []) as readonly { kind?: string; x: number; z: number }[]) {
    if (prop.kind && /rock|boulder|pile|stack/i.test(prop.kind) && coastDistance(field, prop.x, prop.z) < 0.5) {
      collars.push({ x: prop.x, z: prop.z, r: 1.9 });
    }
  }
  return collars;
}

/** Spatial grid around water collars returning `0..1` piling foam without lifting the seabed depth under deep piers. */
function collarLookup(collars: readonly WaterCollar[]): ((x: number, z: number) => number) | null {
  if (collars.length === 0) return null;
  const cell = 16;
  const buckets = new Map<string, WaterCollar[]>();
  const keyOf = (cx: number, cz: number) => `${cx},${cz}`;
  for (const c of collars) {
    const pad = c.r + 3.2;
    const x0 = Math.floor((c.x - pad) / cell), x1 = Math.floor((c.x + pad) / cell);
    const z0 = Math.floor((c.z - pad) / cell), z1 = Math.floor((c.z + pad) / cell);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = keyOf(cx, cz);
        let list = buckets.get(k);
        if (!list) {
          list = [];
          buckets.set(k, list);
        }
        list.push(c);
      }
    }
  }
  return (x, z) => {
    const list = buckets.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return 0;
    let best = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const dist = Math.hypot(x - c.x, z - c.z) - c.r;
      if (dist < 3.0) {
        const t = Math.max(0, Math.min(1, 1 - dist / 3.0));
        best = Math.max(best, t * t * (3 - 2 * t));
      }
    }
    return best;
  };
}

/** Spatial grid of low over-water road segments so waves flatten strictly beneath causeways (`y ≈ 0.04 m`). */
function causewayDeckMask(graph: RoadGraph, field: IslandField, over: (x: number, z: number) => number): ((x: number, z: number) => number) | null {
  interface Seg { ax: number; az: number; bx: number; bz: number; hw: number }
  const cell = 32;
  const buckets = new Map<string, Seg[]>();
  const pad = 16;
  const keyOf = (cx: number, cz: number) => `${cx},${cz}`;
  let added = 0;
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.deck && E.deck.height >= 1.8) continue;
    const hw = E.width * 0.5;
    for (let i = 0; i < E.xs.length - 1; i++) {
      const ax = E.xs[i], az = E.zs[i], bx = E.xs[i + 1], bz = E.zs[i + 1];
      const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      // Waves go under a high bridge.
      if (over(mx, mz) >= 1.8) continue;
      if (coastDistance(field, mx, mz) > 6 && coastDistance(field, ax, az) > 6 && coastDistance(field, bx, bz) > 6) continue;
      const seg: Seg = { ax, az, bx, bz, hw };
      const x0 = Math.floor((Math.min(ax, bx) - hw - pad) / cell);
      const x1 = Math.floor((Math.max(ax, bx) + hw + pad) / cell);
      const z0 = Math.floor((Math.min(az, bz) - hw - pad) / cell);
      const z1 = Math.floor((Math.max(az, bz) + hw + pad) / cell);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const k = keyOf(cx, cz);
          let list = buckets.get(k);
          if (!list) buckets.set(k, (list = []));
          list.push(seg);
        }
      }
      added++;
    }
  }
  if (added === 0) return null;
  const inner = 4.5, outer = 14.0;
  return (x, z) => {
    const list = buckets.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return 1;
    let best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0;
      const dist = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.hw;
      if (dist < best) best = dist;
    }
    if (best <= inner) return 0;
    if (best >= outer) return 1;
    const u = (best - inner) / (outer - inner);
    return u * u * (3 - 2 * u);
  };
}

/** Palette of a Curbside sea by day: deep water, crest scatter (turquoise shallows), and seabed colour. */
export function seaPaletteFor(mapId: string): { deep: number; scatter: number; bottom: number; calmBase: number; waveScale: number } {
  const ground = placeFor(mapId).ground;
  const { sea } = ground;
  return {
    deep: sea.deep,
    scatter: sea.shallow,
    bottom: sea.bottom ?? (ground.quay ? 0x5c5b4f : 0x9b8a64),
    calmBase: sea.calmBase ?? 0.08,
    waveScale: sea.waveScale ?? (ground.quay ? 0.85 : 0.9),
  };
}

export interface CurbsideSeaLamp {
  x: number;
  y: number;
  z: number;
  r?: number;
  g?: number;
  b?: number;
  intensity?: number;
}

export interface CurbsideSeaUpdate {
  dt: number;
  camera: THREE.Vector3;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  night: number;
  rain: number;
  storm: number;
  lightIntensity: number;
  fog: THREE.Fog;
  /** Per-world horizon edge from `islandSky.seaEdge` so two simultaneously loaded worlds never bleed into each other. */
  seaEdge?: { away: THREE.Color; toward: THREE.Color; sun: THREE.Vector2 };
  /** Lightning flash level (`0..1`) from storm clouds so thunder lights up breaking waves. */
  lightning?: number;
  /** Optional shared soft particle emitter for breaking crest & pier/seawall burst spray (0 extra draws). */
  spray?: SoftEmit | null;
  hasPower?: (x: number, z: number) => boolean;
  extraLamps?: readonly SeaLamp[];
  spot?: {
    position: THREE.Vector3;
    direction: THREE.Vector3;
    color: THREE.Color;
    intensity: number;
    angle: number;
    range: number;
  } | null;
}

export interface CurbsideSeaOptions {
  mapId: string;
  map: CityMapFile;
  graph: RoadGraph;
  field: IslandField;
  tier: QualityTier;
  scene: THREE.Scene;
  foam: FoamField | null;
  /** What stands in it under the bridges. */
  feet?: readonly Foot[];
  lamps?: readonly CurbsideSeaLamp[];
  renderer?: THREE.WebGPURenderer | null;
}

const NIGHT_DEEP = new THREE.Color(0x02060d);
const OCEAN_DEEP = new THREE.Color(0x041a2a);
const STORM_DEEP = new THREE.Color(0x0b1617);
const STORM_SCATTER = new THREE.Color(0x1f3632);
const STORM_BOTTOM = new THREE.Color(0x333832);
const LIGHTNING_COL = new THREE.Color(0xbcd8ff);
const LAMP_WARM = new THREE.Color(1.0, 0.72, 0.42);
const SPRAY_DAY = { r: 0.86, g: 0.94, b: 0.98 };
const SPRAY_STORM = { r: 0.42, g: 0.50, b: 0.62 };
const LAMP_MAX_DIST2 = 280 * 280;
const SPRAY_MAX_DIST2 = 135 * 135;

/** So many rows of the coast are read in one step of {@link CurbsideSea.build}. */
const ROWS = 8;

/** What the sea is told of the land: how deep it is, how sheltered, what stands in it and what lies over it. */
function readCoast(opts: CurbsideSeaOptions) {
  const bounds = islandBounds(opts.map, opts.graph);
  const maxExtent = Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), Math.abs(bounds.minZ), Math.abs(bounds.maxZ));
  const { ground } = placeFor(opts.mapId);
  // (Depth and shelter don't depend on the hour.)
  const field = coastalSea({
    shoreAt: (x, z) => coastDistance(opts.field, x, z), sandAt: (x, z) => sandDistance(opts.field, x, z),
    quay: !!ground.quay || !!opts.map.terrain?.sea, time: () => 0, chop: ground.sea.chop,
  });
  const collars = planWaterCollars(opts.map, opts.field, opts.feet);
  const lift = liftOf(opts.scene);
  return {
    coastSize: Math.min(2048, Math.max(960, Math.ceil(((maxExtent + 180) * 2) / 64) * 64)),
    collars, lift,
    collarAt: collarLookup(collars),
    deckMaskAt: causewayDeckMask(opts.graph, opts.field, (x, z) => (lift ? lift.height(x, z) - lift.ground(x, z) : 0)),
    depthAt: (x: number, z: number): number => field.depthAt(x, z),
    shelterAt: (x: number, z: number): number => ground.sea.shelter ?? field.shelterAt(x, z),
  };
}

/**
 * Live Curbside `StormSea` controller and `SeaField` provider.
 * Re-created cleanly on map change; tier switches swap the `FoamField` without recompiling the sea shader.
 */
export class CurbsideSea {
  readonly sea: StormSea;
  readonly fft: FftWaveCascades | null = null;
  readonly waterProActive: boolean;
  private readonly proRenderer: THREE.WebGPURenderer | null;
  readonly mesh: THREE.Mesh;
  readonly field: SeaField;
  readonly lampCap: number;
  private readonly palette: ReturnType<typeof seaPaletteFor>;
  private readonly deepDay = new THREE.Color();
  private readonly scatterDay = new THREE.Color();
  private readonly bottomDay = new THREE.Color();
  private readonly deepNow = new THREE.Color();
  private readonly scatterNow = new THREE.Color();
  private readonly bottomNow = new THREE.Color();
  private readonly sunNow = new THREE.Color();
  private readonly horizonNow = new THREE.Color();
  private readonly zenithNow = new THREE.Color();
  private readonly lighting: SeaLighting;
  private readonly lamps: readonly CurbsideSeaLamp[];
  private readonly activeLamps: SeaLamp[];
  private readonly lampScores: { idx: number; d2: number }[] = [];
  private readonly extraBuffer: SeaLamp[] = [];
  private foamRef: FoamField | null;
  private lampTimer = 0;
  private sprayTimer = 0;
  private seaState = 0.08;
  private fresh = true;
  private viewCam: THREE.Camera | null = null;
  private readonly viewFwd = new THREE.Vector3();
  private readonly viewRight = new THREE.Vector3();
  private readonly viewUp = new THREE.Vector3(0, 1, 0);
  cullWhenHidden = true;
  lastWaterVisible = true;
  fftUpdates = 0;
  fftSkipped = 0;
  private readonly collars: readonly WaterCollar[];
  private readonly sprayRgb = { r: 0.86, g: 0.94, b: 0.98 };
  private readonly sampleOut = { depth: 0, shelter: 1 };
  private readonly baseSunDir = new THREE.Vector3(0.4, 0.6, 0.4).normalize();
  private readonly lift: WorldLift | null;
  /** Which way the wind blows and the waves run. */
  readonly windX = Math.cos(THREE.MathUtils.degToRad(32));
  readonly windZ = Math.sin(THREE.MathUtils.degToRad(32));

  /**
   * The same sea made a piece at a time, beside a running game (`core/steps.ts`): most of the work is reading the
   * coast, a few rows of it at once.
   */
  static *build(opts: CurbsideSeaOptions): Steps<CurbsideSea> {
    yield* seaTextureSteps();
    const coast = readCoast(opts);
    yield 'the sea: its coast';
    const n = CURBSIDE_SEA_TIERS[opts.tier].coastRes, cell = coast.coastSize / n;
    const samples = new Float64Array(n * n * 4);
    for (let j = 0; j < n; j++) {
      const z = (j + 0.5) * cell - coast.coastSize / 2;
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * cell - coast.coastSize / 2, o = (j * n + i) * 4;
        samples[o] = coast.depthAt(x, z);
        samples[o + 1] = coast.shelterAt(x, z);
        samples[o + 2] = coast.collarAt?.(x, z) ?? 0;
        samples[o + 3] = coast.deckMaskAt?.(x, z) ?? 1;
      }
      if (j % ROWS === ROWS - 1) yield 'the sea: its coast';
    }
    const at = (k: number) => (x: number, z: number) => samples[(Math.round((z / coast.coastSize + 0.5) * n - 0.5) * n + Math.round((x / coast.coastSize + 0.5) * n - 0.5)) * 4 + k];
    const sea = new CurbsideSea(opts, { ...coast, depthAt: at(0), shelterAt: at(1), collarAt: coast.collarAt && at(2), deckMaskAt: coast.deckMaskAt && at(3) });
    yield 'the sea near the shore';
    return sea;
  }

  constructor(opts: CurbsideSeaOptions, coast = readCoast(opts)) {
    const spec = CURBSIDE_SEA_TIERS[opts.tier];
    const { coastSize, collars, collarAt, deckMaskAt, lift } = coast;
    this.collars = collars;
    const ground = placeFor(opts.mapId).ground;
    const seaSpec = ground.sea;
    this.palette = seaPaletteFor(opts.mapId);
    this.lift = lift;
    this.deepDay.setHex(this.palette.deep).lerp(OCEAN_DEEP, seaSpec.deepLerp ?? 0.58);
    this.scatterDay.setHex(this.palette.scatter);
    // Warm sunlit golden sand bed so clear shallows reveal sand fading smoothly through turquoise into deep blue.
    this.bottomDay.setHex(this.palette.bottom);
    this.seaState = this.palette.calmBase;
    this.foamRef = opts.foam;
    this.lampCap = spec.lamps;
    this.lamps = opts.lamps ?? [];
    this.activeLamps = Array.from({ length: this.lampCap }, () => ({
      position: new THREE.Vector3(0, -1000, 0),
      color: LAMP_WARM.clone(),
      intensity: 0,
    }));
    this.lighting = {
      sunDir: this.baseSunDir,
      sunColor: this.sunNow,
      horizon: this.horizonNow,
      zenith: this.zenithNow,
    };

    this.proRenderer = opts.renderer ?? null;
    const q = new URLSearchParams(location.search);
    const isGpu = Boolean((this.proRenderer as unknown as { backend?: { isWebGPUBackend?: boolean } })?.backend?.isWebGPUBackend);
    const usePro = (opts.tier === 'high' || opts.tier === 'ultra') && q.get('waterPro') === '1' && isGpu;
    this.waterProActive = usePro;

    this.sea = new StormSea({
      level: 0,
      windAngle: 32,
      steepness: 0.72,
      waveScale: this.palette.waveScale,
      surfScale: seaSpec.surfScale ?? (ground.quay ? 0.78 : 0.62),
      softShore: true,
      facetScale: seaSpec.facetScale ?? 2.15,
      clipLand: true,
      coastSize,
      coastResolution: usePro ? 512 : spec.coastRes,
      depthAt: coast.depthAt,
      collarAt: collarAt ?? undefined,
      deckMaskAt: deckMaskAt ?? undefined,
      shelterAt: coast.shelterAt,
    });
    this.sea.state = this.seaState;
    this.sea.setColors(this.deepDay, this.scatterDay, this.bottomDay);
    if (q.get('benchGpu') === '1' && isGpu && this.proRenderer) {
      try { (this.proRenderer as unknown as { trackTimestamp?: boolean }).trackTimestamp = true; } catch { /* noop */ }
    }
    let proExt: StormSeaProExtension | undefined;
    if (usePro && this.proRenderer) {
      this.fft = new FftWaveCascades({
        cascades: opts.tier === 'ultra' ? DEFAULT_FFT_ULTRA_CASCADES : DEFAULT_FFT_HIGH_CASCADES,
        windAngle: 32,
        seed: 2026,
        chop: 1.0,
      });
      const dbg = ((window as unknown as { __waterProDebug?: { fftCreated: number; fftDisposed: number; liveFft: number; coastRes: number; maxVertErrCm: number } }).__waterProDebug ??= {
        fftCreated: 0, fftDisposed: 0, liveFft: 0, coastRes: 0, maxVertErrCm: 2.5,
      });
      dbg.fftCreated++;
      dbg.liveFft = dbg.fftCreated - dbg.fftDisposed;
      dbg.coastRes = 512;
      dbg.maxVertErrCm = 2.5;
      const fftNodes = this.fft.buildShaderNodes();
      const foamTex = seaFoamTexture();
      const rad = (32 * Math.PI) / 180;
      const wx = Math.cos(rad), wz = Math.sin(rad);
      proExt = {
        replaceRipples: true,
        vertexOffset: (worldXZ, cellSize, _depth, damp) => {
          const d = fftNodes.sampleDisp(worldXZ, cellSize, damp);
          // Cap vertical FFT chop to ±2.5 cm so boats stay within 3 cm of StormSea's shared CPU/GPU surface!
          const yClamped = d.offset.y.clamp(-0.025, 0.025);
          return { x: d.offset.x, y: yClamped, z: d.offset.z };
        },
        fragmentSurface: (ctx) => {
          const f = fftNodes.sampleSlopeAndFoam(ctx.world.xz, ctx.eyeDist, ctx.V.y, ctx.damp);
          ctx.slope.addAssign(f.slope);
          ctx.foam.addAssign(f.foam);
          ctx.roughVar.addAssign(f.varAdd);
          ctx.pinch.addAssign(f.pinch);
          applyShorePhysics({
            coastTex: ctx.coastTex, coastUv: ctx.coastUv, coastInside: ctx.coastInside, coastSize: ctx.coastSize,
            world: ctx.world, depth: ctx.depth, open: ctx.open, time: ctx.time, state: ctx.state,
            slope: ctx.slope, pinch: ctx.pinch, breakerOut: ctx.breaker, shoreNormalOut: ctx.shoreNormal, wetFadeOut: ctx.wetFade,
          });
          applyBreakerFoam({
            foamTex, worldXZ: ctx.world.xz, time: ctx.time, state: ctx.state, open: ctx.open, windDirX: wx, windDirZ: wz, foamOut: ctx.foam,
          });
        },
        waterBody: (ctx) => shadeWaterOptics({
          world: ctx.world, Nn: ctx.Nn, V: ctx.V, L: ctx.L, depth: ctx.depth, ndl: ctx.ndl, ambient: ctx.ambient,
          sunColor: ctx.sunColor, deep: ctx.deep, scatter: ctx.scatter, bottom: ctx.bottom, lift: ctx.lift, churn: ctx.churn, time: ctx.time,
        }),
      };
    }

    const mesh = this.sea.createMesh({
      radius: spec.radius,
      around: spec.around,
      rings: spec.rings,
      detail: spec.detail,
      lamps: spec.lamps,
      foam: opts.foam,
      pro: proExt,
    });
    mesh.name = 'curbside-storm-sea';
    // Skip depth/normal pre-pass & shadow passes (matches Fresnel's water convention; cuts Curbside sea cost in half).
    mesh.layers.set(NO_DEPTH);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // Transparent pass order: draws after opaque land/sand/seabed/piers/boats/cars, before spray/rain/particles (0+).
    mesh.renderOrder = -2;
    if (this.sea.material) {
      // Never lift the sea surface onto hills on WorldLift maps (e.g. Palmera): sea stays at true y = 0 - lift.base.
      this.sea.material.userData.unlifted = true;
    }
    this.mesh = mesh;
    opts.scene.add(mesh);

    const sea = this.sea;
    this.field = {
      level: sea.level,
      get foam() {
        return opts.foam;
      },
      set foam(f: FoamField | null) {
        opts.foam = f;
      },
      heightAt: (x, z) => sea.heightAt(x, z),
      depthAt: (x, z) => sea.coastAt(x, z, this.sampleOut).depth,
      shelterAt: (x, z) => sea.coastAt(x, z, this.sampleOut).shelter,
      sample: (x, z, out: SeaSample) => sea.sample(x, z, out),
    };
  }

  /** Keep foam connected when `CurbsidePhase6World` rebuilds `WaterWakes` on a tier switch. */
  syncFoam(field: FoamField | null): void {
    if (field === this.foamRef) return;
    this.foamRef = field;
    this.field.foam = field;
    this.sea.setFoam(field);
  }

  /** Stamp a bullet, explosion, or debris splash directly into the sea's live `FoamField`. */
  splash(x: number, z: number, strength = 0.65, radius = 0.9): void {
    if (!this.foamRef) return;
    if (this.field.depthAt(x, z) <= 0.05) return;
    this.foamRef.patch({
      x,
      z,
      radius,
      grow: radius * 1.15,
      life: 1.4,
      strength,
      churn: strength * 0.55,
    });
  }

  /** 0 a calm … 1 a storm, now. */
  get state(): number { return this.seaState; }
  /** Provide the live camera so inland views with zero visible ocean skip both mesh draw and FFT compute passes. */
  setViewCamera(cam: THREE.Camera | null): void { this.viewCam = cam; }

  /** Conservative horizontal-cone check against `field.depthAt`; returns true if ANY water might be visible. */
  private checkWaterInView(camPos: THREE.Vector3): boolean {
    if (!this.cullWhenHidden || !this.viewCam) return true;
    // Overhead views or very high cameras always keep the sea visible.
    if (camPos.y > 26) return true;
    // Standing right beside/over water (or shallow beach/quay).
    if (this.field.depthAt(camPos.x, camPos.z) > -18) return true;
    this.viewCam.getWorldDirection(this.viewFwd);
    // Looking steeply downward inland.
    const fx = this.viewFwd.x, fz = this.viewFwd.z;
    const fLen = Math.hypot(fx, fz);
    if (fLen < 0.08) return this.field.depthAt(camPos.x, camPos.z) > -45;
    const ux = fx / fLen, uz = fz / fLen;
    this.viewRight.set(-uz, 0, ux);
    // Sample expanding fan along the view cone up to 620 m (covers streets opening onto the sea).
    const dists = [28, 70, 140, 240, 380, 560];
    const spreads = [-0.72, -0.36, 0, 0.36, 0.72];
    for (let i = 0; i < dists.length; i++) {
      const d = dists[i];
      for (let j = 0; j < spreads.length; j++) {
        const s = spreads[j] * d;
        if (this.field.depthAt(camPos.x + ux * d + this.viewRight.x * s, camPos.z + uz * d + this.viewRight.z * s) > -4) {
          return true;
        }
      }
    }
    return false;
  }

  /** Advance waves, drive colour/fog/weather/lamps/headlights/spray/lightning from the current frame. */
  update(u: CurbsideSeaUpdate): void {
    const waterVisible = this.checkWaterInView(u.camera);
    this.lastWaterVisible = waterVisible;
    this.mesh.visible = waterVisible;
    if (!waterVisible) {
      if (this.fft) this.fftSkipped++;
      return;
    }
    const night = THREE.MathUtils.clamp(u.night, 0, 1);
    const stormDrive = THREE.MathUtils.clamp(Math.max(u.storm, u.rain * 0.78), 0, 1);
    const flash = THREE.MathUtils.clamp(u.lightning ?? 0, 0, 1);
    const targetState = Math.min(1, this.palette.calmBase + stormDrive * (this.palette.waveScale < 0.5 ? 0.36 : 0.90));
    // It takes minutes to get up, but whoever arrives in a storm finds it.
    if (this.fresh) this.seaState = targetState;
    else this.seaState += (targetState - this.seaState) * (1 - Math.exp(-u.dt * 0.085));
    this.fresh = false;
    this.sea.state = this.seaState;
    // Rolling rogue-wave sets during storm fronts; calm harbour water damps them out via shelterAt.
    const swellWave = this.palette.waveScale < 0.5 ? 0 : Math.max(0, this.seaState - 0.32) * (0.22 + 0.58 * (0.5 + 0.5 * Math.sin(this.sea.time * 0.31)));
    this.sea.swell = swellWave;
    this.sea.setRain(u.rain);

    // Storm surge climbs surf up wet beach sand without flooding straight lawn edges on coarse phone coast maps.
    const surgeM = this.palette.waveScale < 0.5 ? 0 : Math.max(0, this.seaState - 0.22) * 1.25;
    this.sea.setStormSurge(surgeM);
    islandEnv.stormSurge.value = surgeM;

    // Curbside turquoise shallows in fine weather -> moody Storm Rescue grey-green as the front builds -> deep navy at night.
    const dayScale = 1 - night;
    const stormTone = THREE.MathUtils.clamp((this.seaState - 0.24) / 0.62, 0, 1);
    this.deepNow.copy(this.deepDay).multiplyScalar(0.82 + 0.14 * dayScale).lerp(STORM_DEEP, stormTone * 0.84).lerp(NIGHT_DEEP, night * 0.78);
    this.scatterNow.copy(this.scatterDay).multiplyScalar(1.48 * dayScale + 0.22 * night).lerp(STORM_SCATTER, stormTone * 0.86);
    this.bottomNow.copy(this.bottomDay).multiplyScalar(1.06 * dayScale + 0.22 * night).lerp(STORM_BOTTOM, stormTone * 0.72);
    this.sea.setColors(this.deepNow, this.scatterNow, this.bottomNow);
    this.sea.setSurfaceTone(
      THREE.MathUtils.lerp(0.86, 1.0, night) + stormTone * 0.08 * dayScale + flash * 0.25,
      THREE.MathUtils.lerp(0.95, 0.70, night) + stormTone * 0.20 + flash * 0.55,
    );

    const edge = u.seaEdge ?? { away: seaHorizon.away.value, toward: seaHorizon.toward.value, sun: seaHorizon.sun.value };
    this.baseSunDir.copy(u.sunDir).normalize();
    // No sun on the water under a storm's sky, however long the waves take to rise.
    this.sunNow.copy(u.sunColor).multiplyScalar(Math.min(2.6, u.lightIntensity * (night > 0.5 ? 0.55 : 1.45) * (1 - Math.max(stormTone, stormDrive) * 0.9)));
    this.horizonNow.copy(edge.away).multiplyScalar(THREE.MathUtils.lerp(0.72, 0.94, night));
    this.zenithNow.copy(u.skyZenith).multiplyScalar(THREE.MathUtils.lerp(0.56, 0.88, night));
    // Whatever colour the evening has behind it, what a storm's clouds send down to the water is grey.
    const dull = Math.max(stormTone, stormDrive) * 0.75;
    for (const c of [this.horizonNow, this.zenithNow]) {
      const grey = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
      c.setRGB(THREE.MathUtils.lerp(c.r, grey * 0.94, dull), THREE.MathUtils.lerp(c.g, grey, dull), THREE.MathUtils.lerp(c.b, grey * 1.08, dull));
    }
    if (flash > 0.01) {
      this.sunNow.lerp(LIGHTNING_COL, flash * 0.7).addScalar(flash * 1.4);
      this.horizonNow.lerp(LIGHTNING_COL, flash * 0.55);
      this.zenithNow.lerp(LIGHTNING_COL, flash * 0.65);
    }
    this.sea.setLighting(this.lighting);

    // Keep sea locked to exact sea level relative to the player's terrain elevation on WorldLift maps (Palmera).
    this.sea.setLevelOffset(this.lift ? -this.lift.base : 0);

    // Seamless linear horizon match to this world's own `islandSky` (no cross-world bleed during place transitions).
    this.sea.setFogRange({
      near: u.fog.near,
      far: u.fog.far,
      away: edge.away,
      toward: edge.toward,
      sunXZ: edge.sun,
    });

    this.sea.setSpot(0, u.spot ?? null);

    if (this.lampCap > 0 && (u.dt <= 0 || (this.lampTimer -= u.dt) <= 0)) {
      this.lampTimer = 0.12;
      this.updateLamps(u.camera, night, u.hasPower, u.extraLamps);
    }

    if (u.spray && u.dt > 0 && this.seaState > 0.42 && this.palette.waveScale >= 0.5) {
      this.emitStormSpray(u.dt, u.camera, night, u.spray);
    }

    this.sea.update(u.dt, u.camera);
    if (this.fft && this.proRenderer) {
      this.fft.update(this.proRenderer, this.sea.time, this.sea.state);
      this.fftUpdates++;
    }
  }

  /** Emit wind-blown wave-crest spindrift and pier/seawall burst spray via the shared soft particle pool (0 extra draws). */
  private emitStormSpray(dt: number, cam: THREE.Vector3, night: number, fx: SoftEmit): void {
    this.sprayTimer -= dt;
    if (this.sprayTimer > 0) return;
    const intensity = Math.min(1, (this.seaState - 0.42) / 0.52);
    this.sprayTimer = THREE.MathUtils.lerp(0.18, 0.032, intensity);
    const liftY = this.lift ? -this.lift.base : 0;
    const baseCol = night > 0.5 ? SPRAY_STORM : SPRAY_DAY;
    this.sprayRgb.r = baseCol.r;
    this.sprayRgb.g = baseCol.g;
    this.sprayRgb.b = baseCol.b;

    // 1. Bursting spray plumes along windward piers / bridge piles near the camera.
    if (this.collars.length > 0 && Math.random() < 0.85) {
      const start = Math.floor(Math.random() * this.collars.length);
      for (let k = 0; k < Math.min(16, this.collars.length); k++) {
        const c = this.collars[(start + k) % this.collars.length];
        const dx = c.x - cam.x, dz = c.z - cam.z;
        if (dx * dx + dz * dz > SPRAY_MAX_DIST2) continue;
        const speed = 4.2 + intensity * 6.2;
        fx.emit({
          x: c.x + (Math.random() - 0.5) * 1.8,
          y: liftY + 0.4,
          z: c.z + (Math.random() - 0.5) * 1.8,
          vx: this.windX * (2.4 + Math.random() * 3.0) + (Math.random() - 0.5) * 1.8,
          vy: speed * (0.75 + Math.random() * 0.55),
          vz: this.windZ * (2.4 + Math.random() * 3.0) + (Math.random() - 0.5) * 1.8,
          gravity: -8.2,
          drag: 0.85,
          life: 0.85 + Math.random() * 0.6,
          sizeStart: 0.9 + intensity * 0.75,
          sizeEnd: 3.6 + intensity * 3.0,
          rgb: this.sprayRgb,
          alpha: 0.38 + intensity * 0.24,
        });
        break;
      }
    }

    // 2. Spindrift blowing off open-water breaking wave crests.
    for (let t = 0; t < 4; t++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 10 + Math.random() * 78;
      const sx = cam.x + Math.cos(a) * dist;
      const sz = cam.z + Math.sin(a) * dist;
      if (this.field.depthAt(sx, sz) < 2.0 || this.field.shelterAt(sx, sz) < 0.4) continue;
      const wy = this.sea.heightAt(sx, sz);
      fx.emit({
        x: sx,
        y: liftY + wy + 0.25,
        z: sz,
        vx: this.windX * (5.2 + intensity * 5.8),
        vy: 1.8 + intensity * 3.0,
        vz: this.windZ * (5.2 + intensity * 5.8),
        gravity: -4.6,
        drag: 1.05,
        life: 0.72 + Math.random() * 0.55,
        sizeStart: 0.72 + intensity * 0.65,
        sizeEnd: 2.9 + intensity * 2.4,
        rgb: this.sprayRgb,
        alpha: 0.28 + intensity * 0.24,
      });
      break;
    }
  }

  private updateLamps(
    cam: THREE.Vector3,
    night: number,
    hasPower?: (x: number, z: number) => boolean,
    extraLamps?: readonly SeaLamp[],
  ): void {
    const out = this.activeLamps;
    let count = 0;
    if (night < 0.04) {
      for (let i = 0; i < out.length; i++) out[i].intensity = 0;
      this.sea.setLamps(out);
      return;
    }
    this.extraBuffer.length = 0;
    if (extraLamps) {
      for (let i = 0; i < extraLamps.length && count < this.lampCap; i++) {
        const l = extraLamps[i];
        if (!l || l.intensity <= 0.01) continue;
        out[count].position.copy(l.position);
        out[count].color.copy(l.color);
        out[count].intensity = l.intensity * night;
        count++;
      }
    }
    if (count < this.lampCap && this.lamps.length > 0) {
      const scores = this.lampScores;
      scores.length = 0;
      for (let i = 0; i < this.lamps.length; i++) {
        const l = this.lamps[i];
        const dx = l.x - cam.x, dz = l.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > LAMP_MAX_DIST2) continue;
        if (hasPower && !hasPower(l.x, l.z)) continue;
        scores.push({ idx: i, d2 });
      }
      scores.sort((a, b) => a.d2 - b.d2);
      for (let s = 0; s < scores.length && count < this.lampCap; s++) {
        const l = this.lamps[scores[s].idx];
        out[count].position.set(l.x, l.y, l.z);
        if (l.r !== undefined && l.g !== undefined && l.b !== undefined) out[count].color.setRGB(l.r, l.g, l.b);
        else out[count].color.copy(LAMP_WARM);
        out[count].intensity = (l.intensity ?? 0.8) * night;
        count++;
      }
    }
    for (let i = count; i < out.length; i++) out[i].intensity = 0;
    this.sea.setLamps(out);
  }

  dispose(): void {
    this.sea.dispose();
    if (this.fft) {
      this.fft.dispose();
      const dbg = (window as unknown as { __waterProDebug?: { fftCreated: number; fftDisposed: number; liveFft: number } }).__waterProDebug;
      if (dbg) {
        dbg.fftDisposed++;
        dbg.liveFft = dbg.fftCreated - dbg.fftDisposed;
      }
    }
  }
}
