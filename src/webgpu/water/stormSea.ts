/**
 * An open sea for boat games (`StormSea`): one sea-state dial from a calm evening to a full storm.
 *
 * - **Waves.** Directional Gerstner waves with real deep-water speeds. `state` (0 calm … 1 storm) blends each wave
 *   between its calm and storm height, so the sea can build up during play without popping or compiling anything.
 *   {@link StormSea.sample} gives a hull the same surface on the CPU: height, normal and crest foam.
 * - **Coast.** `depthAt` (and an optional `shelterAt`, for a harbour behind a breakwater) is baked once into a small
 *   map that both the GPU and `sample()` read. Waves flatten in the shallows, the bottom shows through and surf runs
 *   along the shore.
 * - **Surface.** One draw: a ring grid that follows the camera, dense near it and out to the horizon, with waves too
 *   short for the local grid faded out. Normals are evaluated per pixel. Opaque, so it needs no sorting and no
 *   second render of the scene. Each camera draws only the slices of the grid it can see. It works on both renderers
 *   and every tier.
 * - **Night.** The scene's lights don't reach an unlit surface, so the sea takes up to two spotlights
 *   ({@link StormSea.setSpot}: a searchlight, a lighthouse) and a few lamps ({@link StormSea.setLamps}) whose
 *   reflections stretch across the water.
 * - **Wakes.** Give it a {@link FoamField} and draw into that.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, cos, Discard, dot, exp, float, floor, Fn, fract, frontFacing, If, length, max, min, mix, normalize, positionGeometry, pow, reflect, select, sin,
  smoothstep, sqrt, texture, uniform, uniformArray, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { allAtOnce, type Steps } from '../../core/steps';
import { fxHash } from '../core/shaderfx';
import { tileFbm } from '../core/tex';
import { rainRippleSlope } from './ripples';
import type { FoamField } from './foamField';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** One wave: crest-to-crest length (m), height above the mean at `state` 0 and 1 (m), and its angle off the wind (°). */
export interface SeaWave {
  length: number;
  calm: number;
  storm: number;
  angle: number;
}

export const DEFAULT_SEA_WAVES: readonly SeaWave[] = [
  { length: 78, calm: 0.13, storm: 1.05, angle: 6 },
  { length: 49, calm: 0.1, storm: 0.72, angle: -17 },
  { length: 29, calm: 0.08, storm: 0.42, angle: 24 },
  { length: 17, calm: 0.055, storm: 0.24, angle: -41 },
  { length: 9.7, calm: 0.035, storm: 0.13, angle: 53 },
  { length: 5.3, calm: 0.02, storm: 0.07, angle: -68 },
];

export interface StormSeaOptions {
  /** Mean water level, m (default 0). */
  level?: number;
  /** The direction the wind blows toward, degrees from +x to +z (default 30). */
  windAngle?: number;
  waves?: readonly SeaWave[];
  /** How sharp the crests are, 0 … 1 (default 0.72). */
  steepness?: number;
  /** Water depth, m (negative on land). Default: deep everywhere. */
  depthAt?: (x: number, z: number) => number;
  /** 1 on the open sea … 0 in water no wave reaches. Default 1. */
  shelterAt?: (x: number, z: number) => number;
  /** Optional `0..1` foam collar around fixed pilings/rocks, baked into `coastTexture.b` without lifting seabed depth. */
  collarAt?: (x: number, z: number) => number;
  /** Optional `0..1` deck mask baked into `coastTexture.a` (`1` open water, `0` low causeway/bridge road so waves never flood asphalt). */
  deckMaskAt?: (x: number, z: number) => number;
  /** Side of the square round the origin that the coast map covers, m (default 1400). Outside it is open sea. */
  coastSize?: number;
  /** Coast map cells per side (default 256). */
  coastResolution?: number;
  /**
   * Drop water vertices sitting inland (`depth < -0.2 m`) below surrounding ground/tunnels and render both sides
   * so underwater camera views never clip out or cut through terrain/walls (default `false`).
   */
  clipLand?: boolean;
  /** Multiplier on wave height (default `1`; use e.g. `0.35` for sheltered lakes). */
  waveScale?: number;
  /** Scale on shoreline surf width and intensity (default `1`; gentle beaches use ~`0.45`). */
  surfScale?: number;
  /**
   * Alpha-feather the shallow shoreline edge over an underlying sandy seabed (`transparent: true, depthWrite: false`)
   * with animated swash run-up so calm beaches show sand through clear turquoise water with no sawtooth edge (default `false`).
   */
  softShore?: boolean;
  /** Scale on close-up micro-wave ripple facets and sun glitter readability from low viewpoints (default `1`). */
  facetScale?: number;
  /**
   * Optional pre-baked coast texture buffers (from a sliced loader) matching `coastResolution`, avoiding a second
   * synchronous `n × n` pass + `toHalfFloat` conversion in the constructor.
   */
  prebakedCoast?: { res: number; coast: Float32Array; half: Uint16Array };
}

export interface StormSeaMeshOptions {
  /** Radius, m (default 1600). Keep it inside the camera's far plane. */
  radius?: number;
  /** Points round the grid and rings out from its centre (default 160 × 84). */
  around?: number;
  rings?: number;
  foam?: FoamField | null;
  /** Lamps mirrored in the water at once (default 6, 0 for none). */
  lamps?: number;
  /** A second octave of ripples and foam relief (default true; a phone can do without). */
  detail?: boolean;
  /**
   * What `OpenWaterPro` (`fresnel-engine/experimental`) adds to this sea. Left out, the shader is the one games have
   * always had: `tests/stormSeaShader.test.ts` compares the text.
   */
  pro?: StormSeaProExtension | null;
}

/**
 * Places in `StormSea`'s shader where `OpenWaterPro` puts its own nodes, so that this file imports none of its code.
 * With it the foam, its light and the glitter are drawn in a newer way too.
 */
export interface StormSeaProExtension {
  /** Optional vertex displacement `(ox, oy, oz)` added to `StormSea`'s shared CPU swell. */
  vertexOffset?: (worldXZ: N, cellSize: N, depth: N, damp: N, time: N, state: N) => { x: N; y: N; z: N };
  /** Optional fragment slope/foam/roughness-variance injection (replaces or augments simple normal-sheet ripples). */
  fragmentSurface?: (ctx: {
    world: N; g: N; eyeDist: N; V: N; depth: N; open: N; damp: N; time: N; state: N;
    coastTex: N; coastUv: N; coastInside: N; coastSize: number;
    slope: N; pinch: N; foam: N; roughVar: N; sunDir: N; sunColor: N;
    shoreNormal: N; breaker: N; wetFade: N; windDir: N;
    /** Add it to world xz before you measure along or across the wind: {@link StormSea.windShift}. */
    windShift: N;
  }) => void;
  /** Optional sky/environment reflection override (clouded sky fallback, SSR march, or calm planar mirror). */
  skyReflectOverride?: (ctx: {
    world: N; R: N; V: N; Nn: N; eyeDist: N; horizon: N; zenith: N; sunDir: N; sunColor: N; defaultSky: N;
  }) => N;
  /** Optional refracted water-body override (scene refraction, Beer-Lambert absorption, chromatic caustics, SSS). */
  waterBody?: (ctx: {
    world: N; Nn: N; V: N; L: N; depth: N; ndl: N; ambient: N; sunColor: N;
    horizon: N; zenith: N; deep: N; scatter: N; bottom: N; lift: N; foam: N; churn: N; time: N;
    screenUv?: N; defaultBody: N;
  }) => N;
  /** Optional hull-interior cutout alpha multiplier (`0` strictly inside an open cockpit/hull, `1` outside). */
  hullCutout?: (worldXZ: N) => N;
  /** Set `true` to replace default scrolling normal-sheet ripples with FFT slopes (`phone`/WebGL keep default). */
  replaceRipples?: boolean;
  /**
   * The picture behind the surface, linear rgb, at an offset in screen coordinates. With it the sea is drawn last of
   * all that is solid: it writes depth like the rest, a soft shore runs up the sand itself, and from below the world
   * above shows in Snell's window. The camera's own fog under water is the post chain's, not this material's.
   */
  behind?: ((offset: N) => N) | null;
  /** Set `true` to enable physical 48.6° Snell's window + total internal reflection on underwater backfaces. */
  snellWindow?: boolean;
  /**
   * With `softShore` and no `behind`: the sea is in the depth picture all the same, so that a wave hides the one behind
   * it and the view from below knows where the surface is. Nothing see-through may lie under it then.
   */
  writeDepth?: boolean;
}

export interface SeaSample {
  height: number;
  normal: THREE.Vector3;
  /** 0 … 1: how close the crest here is to breaking. */
  foam: number;
}

/** What {@link StormSea.setLighting} takes: linear colours, already scaled by their intensity. */
export interface SeaLighting {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  horizon: THREE.Color;
  zenith: THREE.Color;
}

export interface SeaSpot {
  position: THREE.Vector3;
  direction: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  /** Full cone angle, degrees. */
  angle: number;
  /** Distance at which the light has fallen to half, m. */
  range: number;
}

export interface SeaLamp {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
}

const G = 9.81;
const TAU = Math.PI * 2;
/** Depth (m) by which a wave has its full height. */
const DEEP = 7;
/** Deepest water the coast map tells apart, m. */
const MAX_DEPTH = 24;
const DETAIL_TILE = 256;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** What shallow or sheltered water leaves of the swell, 0 … 1. */
export const seaDamping = (at: { depth: number; shelter: number }): number => at.shelter * smooth(0, DEEP, at.depth);

let foamTexture: THREE.DataTexture | null = null;
/**
 * Tiling organic foam (no Voronoi honeycomb cells): r domain-warped wispy froth that tears along wakes and crests,
 * g fine micro-bubble breakup, b broad soft patches. Shared by every sea on the page.
 */
export const seaFoamTexture = (): THREE.DataTexture => foamTexture ?? allAtOnce(foamSteps());

const TEXTURES = 'the sea: foam and ripples';
/**
 * What every sea on the page shares, worked out a piece at a time ahead of the first one, for a world made ready while
 * another is played.
 */
export function* seaTextureSteps(): Steps<void> {
  if (!foamTexture) yield* foamSteps();
  if (!rippleTexture) yield* rippleSteps();
}

function* foamSteps(): Steps<THREE.DataTexture> {
  const size = DETAIL_TILE;
  const data = new Uint8Array(size * size * 4);
  const w01 = (v: number): number => ((v % 1) + 1) % 1;
  for (let y = 0; y < size; y++) {
    if (y % 16 === 15) yield TEXTURES;
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const wx = (tileFbm(u, v, 5, 3, 3) - 0.5) * 0.16;
      const wy = (tileFbm(u, v, 5, 3, 19) - 0.5) * 0.16;
      const wu = w01(u + wx), wv = w01(v + wy);
      const wispA = tileFbm(wu, wv, 7, 4, 31);
      const wispB = tileFbm(w01(u - wy * 0.8), w01(v + wx * 0.8), 11, 3, 47);
      // Ridged FBM creates torn filaments and irregular spray holes without geometric polygons.
      const ridge = 1 - Math.abs(wispB * 2 - 1);
      const froth = Math.min(1, Math.max(0, wispA * 0.62 + ridge * 0.52 - 0.08));
      const grain = Math.min(1, Math.max(0, tileFbm(wu, wv, 18, 3, 61) * 0.72 + tileFbm(u, v, 36, 2, 79) * 0.38));
      const soft = Math.min(1, Math.max(0, tileFbm(u, v, 4, 4, 11)));
      const i = (y * size + x) * 4;
      data[i] = 255 * froth;
      data[i + 1] = 255 * grain;
      data[i + 2] = 255 * soft;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.name = 'sea: foam';
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.userData.keepCpuData = true;
  t.needsUpdate = true;
  // (Another sea may have needed it meanwhile.)
  return (foamTexture ??= t);
}

let rippleTexture: THREE.DataTexture | null = null;
/** Isotropic domain-warped FBM ripple normals (no periodic sine stripes that band calm harbour water). */
const rippleNormals = (): THREE.DataTexture => rippleTexture ?? allAtOnce(rippleSteps());
function* rippleSteps(): Steps<THREE.DataTexture> {
  const size = 256;
  const h = new Float32Array(size * size);
  const w01 = (v: number): number => ((v % 1) + 1) % 1;
  for (let y = 0; y < size; y++) {
    if (y % 16 === 15) yield TEXTURES;
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const wx = (tileFbm(u, v, 4, 2, 13) - 0.5) * 0.14;
      const wy = (tileFbm(u, v, 4, 2, 29) - 0.5) * 0.14;
      h[y * size + x] = tileFbm(w01(u + wx), w01(v + wy), 6, 4, 53) * 0.65 + tileFbm(w01(u - wy), w01(v + wx), 14, 3, 71) * 0.35;
    }
  }
  const data = new Uint8Array(size * size * 4);
  const strength = 6.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x];
      const nx = (l - r) * strength, ny = (d - u) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      const i = (y * size + x) * 4;
      data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.name = 'sea: ripples';
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.userData.keepCpuData = true;
  t.needsUpdate = true;
  return (rippleTexture ??= t);
}

interface Wave {
  k: number;
  omega: number;
  /** Its direction away from the wind's, in degrees and as a vector. */
  angle: number;
  lx: number;
  lz: number;
  dx: number;
  dz: number;
  length: number;
  calm: number;
  storm: number;
}

export class StormSea {
  readonly level: number;
  readonly waves: readonly Wave[];
  readonly steepness: number;
  /** Seconds of sea. Advance it with {@link update} and use the same value for hulls and the surface. */
  time = 0;
  /** Extra swell on the two longest waves, m at the crest: a rogue set, eased in and out by the game. */
  swell = 0;

  mesh: THREE.Mesh | null = null;
  material: THREE.MeshBasicNodeMaterial | null = null;

  private _state = 0;
  private _waveScale = 1;
  private _windAngle = 30;
  private _targetState = 0;
  private _targetWaveScale = 1;
  private _targetWindAngle = 30;
  /** How fast the three above are reached, 1/s; 0: they are. */
  private _easeRate = 0;
  private readonly softShore: boolean;
  private readonly facetScale: number;
  private readonly clipLand: boolean;
  private readonly hasDeckMask: boolean;
  private readonly coastSize: number;
  private readonly res: number;
  /** r depth in metres, g shelter: one row of cells per z. */
  private readonly coast: Float32Array;
  private readonly coastTexture: THREE.DataTexture;
  private foamField: FoamField | null = null;
  private foamTexNode: N = null;
  private proExt: StormSeaProExtension | null = null;

  private readonly uTime = uniform(0);
  /** How wide the land's picture is and how wide its surf: uniforms, so that the seas of two towns are one shader. */
  private readonly uCoastSize = uniform(1400);
  private readonly uSurf = uniform(1);
  private readonly uState = uniform(0);
  private readonly uWaveScale = uniform(1);
  private readonly uLevelOffset = uniform(0);
  private readonly uSkyReflect = uniform(1);
  private readonly uSkyCloudOn = uniform(0);
  private skyCloudSample: ((dir: N) => N) | null = null;

  /** Attach an optional 3D sky-cloud panorama sampler (`dir -> vec4(inScatterRgb, transmittance)`) before `createMesh()`. */
  setSkyCloudSample(fn: ((dir: N) => N) | null, on = fn !== null): void {
    this.skyCloudSample = fn;
    this.uSkyCloudOn.value = fn && on ? 1 : 0;
  }

  /** Toggle live cloud-panorama reflection weight on the sea (`0` falls back to analytic sky gradient). */
  setSkyCloudWeight(w: number): void {
    this.uSkyCloudOn.value = this.skyCloudSample ? THREE.MathUtils.clamp(w, 0, 1) : 0;
  }
  private readonly uFoamBright = uniform(1);
  /** 0 all, 1 the foam only, 2 the glitter only. */
  private readonly uDiagLayer = uniform(0);
  private readonly uStormSurge = uniform(0);
  private readonly uLampsOn = uniform(0);
  private readonly uSwell = uniform(0);
  private readonly uFoamSpan = uniform(48);
  private readonly uFoamCentre = uniform(new THREE.Vector2());
  private readonly uFoamOn = uniform(0);
  private readonly uCentre = uniform(new THREE.Vector2());
  private readonly uWindDir = uniform(new THREE.Vector2(1, 0));
  private readonly uWindShift = uniform(new THREE.Vector2(0, 0));
  /** How far the wind has carried the foam, in seconds of wind. */
  private readonly uWindRun = uniform(new THREE.Vector2(0, 0));
  private readonly runShift = new THREE.Vector2();
  private readonly uSunDir = uniform(new THREE.Vector3(0.4, 0.5, 0.3).normalize());
  private readonly uSunColor = uniform(new THREE.Color(1, 0.9, 0.7));
  private readonly uHorizon = uniform(new THREE.Color(0.5, 0.6, 0.7));
  private readonly uZenith = uniform(new THREE.Color(0.1, 0.2, 0.4));
  private readonly uDeep = uniform(new THREE.Color(0x06222b));
  private readonly uScatter = uniform(new THREE.Color(0x2c7c74));
  private readonly uBottom = uniform(new THREE.Color(0x8a7d5c));
  private readonly uRain = uniform(0);
  private readonly uFogColor = uniform(new THREE.Color(0.5, 0.6, 0.7));
  private readonly uFogDensity = uniform(0);
  private readonly uFogCustom = uniform(0);
  private readonly uFogLinear = uniform(0);
  private readonly uFogNear = uniform(0);
  private readonly uFogFar = uniform(0);
  private readonly uFogAway = uniform(new THREE.Color(0.5, 0.6, 0.7));
  private readonly uFogToward = uniform(new THREE.Color(0.5, 0.6, 0.7));
  private readonly uFogSunXZ = uniform(new THREE.Vector2(0, 1));
  private readonly spots = [0, 1].map(() => ({
    pos: uniform(new THREE.Vector3()),
    dir: uniform(new THREE.Vector3(0, -1, 0)),
    /** rgb × intensity, already scaled. */
    color: uniform(new THREE.Color(0, 0, 0)),
    /** x cos of the cone's edge, y cos of its core, z range. */
    shape: uniform(new THREE.Vector3(0.9, 0.95, 100)),
  }));
  private lampPos: THREE.Vector4[] = [];
  private lampColor: THREE.Vector4[] = [];

  constructor(opts: StormSeaOptions = {}) {
    this.level = opts.level ?? 0;
    this.steepness = THREE.MathUtils.clamp(opts.steepness ?? 0.72, 0, 1);
    this._waveScale = Math.max(0, opts.waveScale ?? 1);
    this.uWaveScale.value = this._waveScale;
    this.uSurf.value = Math.max(0, opts.surfScale ?? 1);
    this.softShore = opts.softShore === true;
    this.facetScale = Math.max(0.1, opts.facetScale ?? 1);
    this.clipLand = opts.clipLand === true;
    this.hasDeckMask = typeof opts.deckMaskAt === 'function';
    const wind = opts.windAngle ?? 30;
    this._windAngle = wind;
    this._targetWindAngle = wind;
    this._targetWaveScale = this._waveScale;
    this.uWindDir.value.set(Math.cos(THREE.MathUtils.degToRad(wind)), Math.sin(THREE.MathUtils.degToRad(wind)));
    this.waves = (opts.waves ?? DEFAULT_SEA_WAVES).map((w) => {
      const a = THREE.MathUtils.degToRad(wind + w.angle), off = THREE.MathUtils.degToRad(w.angle);
      const k = TAU / Math.max(0.5, w.length);
      return { k, omega: Math.sqrt(G * k), angle: w.angle, lx: Math.cos(off), lz: Math.sin(off), dx: Math.cos(a), dz: Math.sin(a), length: w.length, calm: w.calm, storm: w.storm };
    });
    this.coastSize = this.uCoastSize.value = opts.coastSize ?? 1400;
    this.res = opts.coastResolution ?? 256;
    const n = this.res;
    let half: Uint16Array;
    if (opts.prebakedCoast && opts.prebakedCoast.res === n && opts.prebakedCoast.coast.length === n * n * 2 && opts.prebakedCoast.half.length === n * n * 4) {
      this.coast = opts.prebakedCoast.coast;
      half = opts.prebakedCoast.half;
    } else {
      this.coast = new Float32Array(n * n * 2);
      half = new Uint16Array(n * n * 4);
      const cell = this.coastSize / n;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const x = (i + 0.5) * cell - this.coastSize / 2;
          const z = (j + 0.5) * cell - this.coastSize / 2;
          const depth = opts.depthAt ? THREE.MathUtils.clamp(opts.depthAt(x, z), -8, MAX_DEPTH) : MAX_DEPTH;
          const shelter = opts.shelterAt ? THREE.MathUtils.clamp(opts.shelterAt(x, z), 0, 1) : 1;
          const collar = opts.collarAt ? THREE.MathUtils.clamp(opts.collarAt(x, z), 0, 1) : 0;
          const deck = opts.deckMaskAt ? THREE.MathUtils.clamp(opts.deckMaskAt(x, z), 0, 1) : 1;
          const o = j * n + i;
          this.coast[o * 2] = depth;
          this.coast[o * 2 + 1] = shelter;
          half[o * 4] = THREE.DataUtils.toHalfFloat(depth);
          half[o * 4 + 1] = THREE.DataUtils.toHalfFloat(shelter);
          half[o * 4 + 2] = THREE.DataUtils.toHalfFloat(collar);
          half[o * 4 + 3] = THREE.DataUtils.toHalfFloat(deck);
        }
      }
    }
    // Half floats filter linearly everywhere; 32-bit ones need an optional feature on both backends.
    this.coastTexture = new THREE.DataTexture(half, n, n, THREE.RGBAFormat, THREE.HalfFloatType);
    this.coastTexture.name = 'sea: coast';
    this.coastTexture.minFilter = this.coastTexture.magFilter = THREE.LinearFilter;
    this.coastTexture.needsUpdate = true;
  }

  /** 0 a calm evening … 1 a full storm. Ease it over seconds. */
  get state(): number {
    return this._state;
  }
  set state(v: number) {
    this._state = THREE.MathUtils.clamp(Number.isFinite(v) ? v : 0, 0, 1);
    this._targetState = this._state;
    this.uState.value = this._state;
  }

  /** Where the wind blows to, degrees from +x to +z. It turns only a sea made with `pro`: other shaders have it built in. */
  get windAngle(): number { return this._windAngle; }

  /**
   * How far the waves have been moved, m, because the wind turned: they turn about the camera, not about the world's
   * origin, or far from it the sea would race past sideways. A wave's phase at `p` is that of its direction at `p` + this.
   */
  get windShift(): THREE.Vector2 { return this.uWindShift.value; }

  /** Multiplies the height of every wave. */
  get waveScale(): number { return this._waveScale; }

  /**
   * Turn towards other weather over `easeSec` seconds: wind in m/s (25 is a full storm, `state` 1), the height of the
   * waves as a multiple of what `waves` says, the direction of the wind in degrees (with `pro` only). The sea turns
   * about the camera last given to `update`: machines that must agree on the waves have to give it the same place.
   */
  setEnvironment(opts: { windSpeed?: number; waveScale?: number; windAngle?: number }, easeSec = 0): void {
    if (opts.windSpeed !== undefined) this._targetState = THREE.MathUtils.clamp(opts.windSpeed / 25, 0, 1);
    if (opts.waveScale !== undefined) this._targetWaveScale = THREE.MathUtils.clamp(opts.waveScale, 0, 5);
    if (opts.windAngle !== undefined && (!this.mesh || this.proExt)) this._targetWindAngle = opts.windAngle;
    this._easeRate = easeSec > 0.01 ? 3 / easeSec : Infinity;
    if (this._easeRate === Infinity) this.easeWeather(0);
  }

  private easeWeather(dt: number): void {
    const k = this._easeRate === Infinity ? 1 : 1 - Math.exp(-dt * this._easeRate);
    const turn = ((((this._targetWindAngle - this._windAngle + 180) % 360) + 360) % 360) - 180;
    this._state += (this._targetState - this._state) * k;
    this._waveScale += (this._targetWaveScale - this._waveScale) * k;
    const near = Math.abs(this._targetState - this._state) + Math.abs(this._targetWaveScale - this._waveScale) < 1e-4 && Math.abs(turn) * (1 - k) < 0.01;
    if (near) {
      this._state = this._targetState;
      this._waveScale = this._targetWaveScale;
      this._easeRate = 0;
    }
    this.uState.value = this._state;
    this.uWaveScale.value = this._waveScale;
    if (turn === 0) return;
    this._windAngle = near ? this._targetWindAngle : this._windAngle + turn * k;
    const wind = THREE.MathUtils.degToRad(this._windAngle), dir = this.uWindDir.value, { x: wasX, y: wasZ } = dir;
    dir.set(Math.cos(wind), Math.sin(wind));
    // What stands at the camera stays there: (camera + shift) turns with the wind.
    const cos = dir.x * wasX + dir.y * wasZ, sin = dir.y * wasX - dir.x * wasZ;
    const at = this.uCentre.value, shift = this.uWindShift.value, x = at.x + shift.x, z = at.y + shift.y;
    shift.set(x * cos - z * sin - at.x, x * sin + z * cos - at.y);
    this.runShift.x += (wasX - dir.x) * this.time;
    this.runShift.y += (wasZ - dir.y) * this.time;
    for (const w of this.waves) {
      const at = THREE.MathUtils.degToRad(this._windAngle + w.angle);
      w.dx = Math.cos(at);
      w.dz = Math.sin(at);
    }
  }

  /** Depth in metres and shelter at a point, as the surface reads them. */
  coastAt(x: number, z: number, out: { depth: number; shelter: number } = { depth: 0, shelter: 1 }): { depth: number; shelter: number } {
    const n = this.res;
    const u = (x / this.coastSize + 0.5) * n - 0.5;
    const v = (z / this.coastSize + 0.5) * n - 0.5;
    if (u < 0 || v < 0 || u > n - 1 || v > n - 1) {
      out.depth = MAX_DEPTH;
      out.shelter = 1;
      return out;
    }
    const i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v));
    const fx = u - i, fz = v - j;
    const at = (c: number): number => {
      const o = (j * n + i) * 2 + c;
      const a = this.coast[o] * (1 - fx) + this.coast[o + 2] * fx;
      const b = this.coast[o + n * 2] * (1 - fx) + this.coast[o + n * 2 + 2] * fx;
      return a * (1 - fz) + b * fz;
    };
    out.depth = at(0);
    out.shelter = at(1);
    return out;
  }

  private readonly cs = { depth: 0, shelter: 1 };
  private readonly disp = { x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, jac: 1 };
  private waveAmps = new Float32Array(0);
  private lastAmpState = -1;
  private lastAmpScale = -1;
  private lastAmpSwell = -1;

  private syncWaveAmps(): void {
    if (this.waveAmps.length !== this.waves.length) this.waveAmps = new Float32Array(this.waves.length);
    if (this.lastAmpState === this._state && this.lastAmpScale === this._waveScale && this.lastAmpSwell === this.swell) return;
    this.lastAmpState = this._state;
    this.lastAmpScale = this._waveScale;
    this.lastAmpSwell = this.swell;
    for (let i = 0; i < this.waves.length; i++) {
      const w = this.waves[i];
      this.waveAmps[i] = (w.calm + (w.storm - w.calm) * this._state + (i < 2 ? this.swell * (i === 0 ? 0.65 : 0.35) : 0)) * this._waveScale;
    }
  }

  private displace(x: number, z: number, t: number, damp: number, needNormals: boolean): void {
    const d = this.disp;
    d.x = d.y = d.z = d.nx = d.nz = 0;
    d.ny = 1;
    d.jac = 1;
    const waves = this.waves;
    const amps = this.waveAmps;
    const sx = x + this.uWindShift.value.x;
    const sz = z + this.uWindShift.value.y;
    const steep = this.steepness;
    for (let i = 0; i < waves.length; i++) {
      const a = amps[i] * damp;
      if (a < 1e-4) continue;
      const w = waves[i];
      const th = w.k * (w.dx * sx + w.dz * sz) - w.omega * t;
      const s = Math.sin(th), c = Math.cos(th);
      const q = steep * a;
      d.x += q * w.dx * c;
      d.z += q * w.dz * c;
      d.y += a * s;
      if (needNormals) {
        const ka = w.k * a;
        d.nx -= w.dx * ka * c;
        d.nz -= w.dz * ka * c;
        d.ny -= steep * ka * s;
        d.jac -= steep * ka * s;
      }
    }
  }

  private damping(x: number, z: number): number {
    return seaDamping(this.coastAt(x, z, this.cs));
  }

  /** The surface at world `(x, z)`: what the mesh shows there, crest pinching included. */
  sample(x: number, z: number, out: SeaSample = { height: 0, normal: new THREE.Vector3(), foam: 0 }, time = this.time): SeaSample {
    const damp = this.damping(x, z);
    if (damp < 1e-4 || this._waveScale < 1e-4) {
      out.height = this.level;
      out.normal.set(0, 1, 0);
      out.foam = 0;
      return out;
    }
    this.syncWaveAmps();
    // Skip the second horizontal Gerstner refinement step in calm/sheltered water (<1 cm drift).
    const iters = damp < 0.25 ? 1 : 2;
    let gx = x, gz = z;
    for (let i = 0; i < iters; i++) {
      this.displace(gx, gz, time, damp, false);
      gx = x - this.disp.x;
      gz = z - this.disp.z;
    }
    this.displace(gx, gz, time, damp, true);
    const d = this.disp;
    out.height = this.level + d.y;
    out.normal.set(d.nx, Math.max(0.05, d.ny), d.nz).normalize();
    out.foam = smooth(0.34, 0.62, 1 - d.jac);
    return out;
  }

  heightAt(x: number, z: number, time = this.time): number {
    const damp = this.damping(x, z);
    if (damp < 1e-4 || this._waveScale < 1e-4) return this.level;
    this.syncWaveAmps();
    const iters = damp < 0.25 ? 1 : 2;
    let gx = x, gz = z;
    for (let i = 0; i < iters; i++) {
      this.displace(gx, gz, time, damp, false);
      gx = x - this.disp.x;
      gz = z - this.disp.z;
    }
    this.displace(gx, gz, time, damp, false);
    return this.level + this.disp.y;
  }

  /** Advance the clock and centre the grid on the camera. Call once a frame, before rendering. */
  update(dt: number, camera: THREE.Vector3): void {
    dt = Math.max(0, dt);
    this.uCentre.value.set(camera.x, camera.z);
    if (this._easeRate > 0 && dt > 0) this.easeWeather(dt);
    this.time += dt;
    this.uTime.value = this.time;
    this.uSwell.value = this.swell;
    this.uWindRun.value.copy(this.uWindDir.value).multiplyScalar(this.time).add(this.runShift);
    if (this.foamField) {
      this.uFoamCentre.value.copy(this.foamField.centre.value);
      this.uFoamSpan.value = this.foamField.span;
    }
    this.mesh?.position.set(camera.x, this.level + this.uLevelOffset.value, camera.z);
  }

  /** Shift rendered sea elevation relative to camera space (for terrain-lifted worlds where ground shifts by `-lift.base`). */
  setLevelOffset(offsetY: number): void {
    this.uLevelOffset.value = offsetY;
    if (this.mesh) this.mesh.position.y = this.level + offsetY;
  }

  get levelOffset(): number { return this.uLevelOffset.value; }

  /** Tune sky reflection share and foam brightness (`1, 1` by default — Storm Rescue unchanged). */
  setSurfaceTone(skyReflect = 1, foamBright = 1): void {
    this.uSkyReflect.value = Math.max(0, skyReflect);
    this.uFoamBright.value = Math.max(0, foamBright);
  }

  /** Show only the foam or only the sun's glitter, to tell one from the other (with `pro` only). */
  setDebugLayer(mode: 'all' | 'foam' | 'glitter'): void {
    this.uDiagLayer.value = mode === 'foam' ? 1 : mode === 'glitter' ? 2 : 0;
  }

  /** Swap the live wake foam field (for tier resizes) without recompiling the sea shader. */
  setFoam(field: FoamField | null): void {
    this.foamField = field;
    this.uFoamOn.value = field ? 1 : 0;
    if (field && this.foamTexNode) {
      this.foamTexNode.value = field.texture;
      this.uFoamSpan.value = field.span;
      this.uFoamCentre.value.copy(field.centre.value);
    }
  }

  setLighting(l: SeaLighting): void {
    this.uSunDir.value.copy(l.sunDir).normalize();
    this.uSunColor.value.copy(l.sunColor);
    this.uHorizon.value.copy(l.horizon);
    this.uZenith.value.copy(l.zenith);
  }

  /** Colours of deep water, of light coming through a crest, and of the bottom in the shallows. */
  setColors(deep: THREE.ColorRepresentation, scatter: THREE.ColorRepresentation, bottom: THREE.ColorRepresentation): void {
    this.uDeep.value.set(deep);
    this.uScatter.value.set(scatter);
    this.uBottom.value.set(bottom);
  }

  /** Rain rings, 0 … 1. */
  setRain(rain: number): void {
    this.uRain.value = THREE.MathUtils.clamp(rain, 0, 1);
  }

  /** What far water fades into: `null` (the default) for the sky's horizon, or a linear colour, and a density if the weather's isn't enough. */
  setFog(color: THREE.ColorRepresentation | THREE.Color | null, density = 0): void {
    if (color === null) {
      this.uFogCustom.value = 0;
      this.uFogDensity.value = 0;
      return;
    }
    this.uFogColor.value.set(color);
    this.uFogCustom.value = 1;
    this.uFogDensity.value = Math.max(0, density);
  }

  /**
   * Use linear fog matching a scene's `THREE.Fog` and directional horizon colour so far water meets a custom sky
   * dome with no seam. Pass `null` to return to exponential haze (the default).
   */
  setFogRange(
    range: {
      near: number;
      far: number;
      away: THREE.ColorRepresentation | THREE.Color;
      toward?: THREE.ColorRepresentation | THREE.Color;
      sunXZ?: THREE.Vector2;
    } | null,
  ): void {
    if (!range || range.far <= range.near) {
      this.uFogLinear.value = 0;
      return;
    }
    this.uFogLinear.value = 1;
    this.uFogNear.value = range.near;
    this.uFogFar.value = range.far;
    this.uFogAway.value.set(range.away);
    this.uFogToward.value.set(range.toward ?? range.away);
    if (range.sunXZ) this.uFogSunXZ.value.copy(range.sunXZ).normalize();
  }

  /** Point spotlight 0 or 1 at the water; `null` puts it out. */
  setSpot(index: 0 | 1, spot: SeaSpot | null): void {
    const u = this.spots[index];
    if (!spot || spot.intensity <= 0) {
      u.color.value.setRGB(0, 0, 0);
      return;
    }
    u.pos.value.copy(spot.position);
    u.dir.value.copy(spot.direction).normalize();
    u.color.value.copy(spot.color).multiplyScalar(spot.intensity);
    const edge = Math.cos(THREE.MathUtils.degToRad(spot.angle / 2));
    u.shape.value.set(edge, edge + (1 - edge) * 0.95, Math.max(1, spot.range));
  }

  /** Extra swash run-up along beaches during storms, metres of depth (default `0`). */
  setStormSurge(surge: number): void {
    this.uStormSurge.value = Math.max(0, surge);
  }

  /** Lamps mirrored in the water. More than the mesh was built for: the first ones win, so sort by distance. */
  setLamps(lamps: readonly SeaLamp[]): void {
    let any = 0;
    for (let i = 0; i < this.lampPos.length; i++) {
      const l = lamps[i];
      if (!l || l.intensity <= 0.005) {
        this.lampColor[i].set(0, 0, 0, 0);
        continue;
      }
      any = 1;
      this.lampPos[i].set(l.position.x, l.position.y, l.position.z, 0);
      this.lampColor[i].set(l.color.r * l.intensity, l.color.g * l.intensity, l.color.b * l.intensity, 0);
    }
    this.uLampsOn.value = any;
  }

  /** Build the surface (once). Add the returned mesh to the scene. */
  createMesh(opts: StormSeaMeshOptions = {}): THREE.Mesh {
    if (this.mesh) return this.mesh;
    const radius = opts.radius ?? 1600;
    const around = Math.max(16, Math.round(opts.around ?? 160));
    const rings = Math.max(8, Math.round(opts.rings ?? 84));
    this.foamField = opts.foam ?? null;
    this.proExt = opts.pro ?? null;
    // Without `pro` the shader has the waves built in and knows of no shift.
    if (!this.proExt) this.uWindShift.value.set(0, 0);
    const geometry = ringGrid(radius, around, rings, this.softShore);
    const lampCount = Math.max(0, Math.min(12, Math.round(opts.lamps ?? 6)));
    this.lampPos = Array.from({ length: lampCount }, () => new THREE.Vector4(0, -1000, 0, 0));
    this.lampColor = Array.from({ length: lampCount }, () => new THREE.Vector4());
    const material = this.buildMaterial(opts.detail ?? true, around, lampCount);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'storm-sea';
    mesh.frustumCulled = false;
    mesh.position.y = this.level;
    // Twice round, so that any run of slices is one range: each camera gets only those it can see.
    const once = Array.from(geometry.index!.array), slice = once.length / around;
    geometry.setIndex([...once, ...once]);
    geometry.setDrawRange(0, once.length);
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      let crest = 0;
      this.waves.forEach((w, i) => (crest += THREE.MathUtils.lerp(w.calm, w.storm, this.uState.value) + (i < 2 ? Math.max(0, this.uSwell.value) : 0)));
      const at = mesh.matrixWorld.elements;
      eye.setFromMatrixPosition(camera.matrixWorld);
      // The grid was centred on the camera as it was a moment ago.
      const view = waterInView(camera, at[13], crest * this.uWaveScale.value + Math.hypot(eye.x - at[12], eye.z - at[14]));
      const n = view ? Math.min(around, Math.ceil((view.reach * 2 * around) / TAU) + 2) : around;
      const from = view && n < around ? Math.floor(((view.at - view.reach) * around) / TAU) - 1 : 0;
      geometry.setDrawRange((((from % around) + around) % around) * slice, n * slice);
    };
    this.mesh = mesh;
    this.material = material;
    return mesh;
  }

  private buildMaterial(detail: boolean, around: number, lampCount: number): THREE.MeshBasicNodeMaterial {
    const { uTime, uState, uWaveScale, uSwell, uCentre, uRain, proExt: pro } = this;
    // Built in as numbers, or live so that the wind can turn.
    const heading = (w: Wave): { x: N; z: N } => (pro
      ? { x: this.uWindDir.x.mul(w.lx).sub(this.uWindDir.y.mul(w.lz)), z: this.uWindDir.x.mul(w.lz).add(this.uWindDir.y.mul(w.lx)) }
      : { x: w.dx, z: w.dz });
    const amp = this.waves.map((w, i) => {
      const a: N = mix(float(w.calm), float(w.storm), uState);
      return (i < 2 ? a.add(uSwell.mul(i === 0 ? 0.65 : 0.35)) : a).mul(uWaveScale);
    });
    const coastTex = texture(this.coastTexture, vec2(0));
    const coastOf = (p: N): N => {
      const at: N = p.div(this.uCoastSize).add(0.5);
      const inside: N = smoothstep(0.5, 0.485, max(at.x.sub(0.5).abs(), at.y.sub(0.5).abs()));
      return { at, inside };
    };

    // ---- Vertex: the grid is centred on the camera and never turned, so world xz = local xz + centre.
    const base: N = positionGeometry.xz.add(uCentre);
    const dist: N = length(positionGeometry.xz);
    const cellSize: N = max(dist.mul(TAU / around), 0.35);
    const vc = coastOf(base);
    const vCoast: N = coastTex.sample(vc.at).level(float(0));
    const vDepth: N = mix(float(MAX_DEPTH), vCoast.r, vc.inside);
    const vDeck: N = this.hasDeckMask ? mix(float(1), vCoast.a, vc.inside) : float(1);
    const vDamp: N = mix(float(1), vCoast.g, vc.inside).mul(smoothstep(0, DEEP, vDepth)).mul(vDeck);
    /** Where to ask for the waves. */
    const waved = (p: N): N => (pro ? p.add(this.uWindShift) : p);
    const offset: N = Fn(() => {
      const o: N = vec3(0).toVar(), from: N = waved(base);
      this.waves.forEach((w, i) => {
        const d = heading(w);
        const fade: N = smoothstep(w.length / 2.6, w.length / 6, cellSize);
        const a: N = amp[i].mul(vDamp).mul(fade);
        const th: N = from.x.mul(d.x).add(from.y.mul(d.z)).mul(w.k).sub(uTime.mul(w.omega));
        const q: N = a.mul(this.steepness).mul(cos(th));
        o.addAssign(vec3(q.mul(d.x), a.mul(sin(th)), q.mul(d.z)));
      });
      if (pro?.vertexOffset) {
        const po = pro.vertexOffset(base, cellSize, vDepth, vDamp, uTime, uState);
        o.addAssign(vec3(po.x, po.y, po.z));
      }
      if (pro && this.softShore) {
        // The film that runs up the beach lies on it, thinner the further it gets.
        o.y.assign(max(o.y, min(vDepth.negate().add(0.03), 0.9)));
      } else if (this.softShore) {
        // Keep shallow wave troughs above the flat y = 0 sand plane so dry ground never pokes Angular triangles through swash.
        o.y.assign(mix(max(o.y, float(0.025)), o.y, smoothstep(0.6, 3.2, vDepth)));
      }
      if (this.hasDeckMask) {
        // Depress sea strictly beneath low flat causeways/bridges (`y ≈ 0.04 m`) so hardware depth clips cleanly at the curb.
        o.y.assign(mix(float(-0.24), o.y, vDeck));
      }
      return o;
    })();
    const vBase: N = varying(base, 'vSeaBase');
    const vOffset: N = varying(offset, 'vSeaOffset');

    const material = new THREE.MeshBasicNodeMaterial();
    material.name = 'storm-sea';
    material.lights = false;
    material.fog = false;
    if (pro?.behind) {
      if (!pro.hullCutout) material.userData.prePassSkipColor = true;
    } else if (this.softShore) {
      material.transparent = true;
      material.depthWrite = pro?.writeDepth === true;
    }
    if (this.clipLand) {
      material.side = THREE.DoubleSide;
      material.forceSinglePass = true;
      const landDrop: N = smoothstep(this.softShore ? -0.65 : -0.2, this.softShore ? -2.0 : -1.2, vDepth).mul(-4.0);
      material.positionNode = positionGeometry.add(offset).add(vec3(0, landDrop, 0));
    } else {
      material.positionNode = positionGeometry.add(offset);
    }

    // ---- Fragment
    const foamTex = texture(seaFoamTexture(), vec2(0));
    const normalTex = texture(rippleNormals(), vec2(0));
    const lampPos: N = lampCount ? uniformArray(this.lampPos, 'vec4') : null;
    const lampColor: N = lampCount ? uniformArray(this.lampColor, 'vec4') : null;
    const field = this.foamField;
    this.foamTexNode = field ? texture(field.texture, vec2(0)) : null;
    if (field) {
      this.uFoamOn.value = 1;
      this.uFoamSpan.value = field.span;
      this.uFoamCentre.value.copy(field.centre.value);
    }
    const windX: N = pro ? this.uWindDir.x : this.waves[0].dx, windZ: N = pro ? this.uWindDir.y : this.waves[0].dz, windBackZ: N = pro ? windZ.negate() : -windZ;
    // How far something has drifted down the wind, or across it, at so much a second. (With `pro` the wind may have turned.)
    const run: N = this.uWindRun;
    const drifted = (rate: number): N => (pro ? run.mul(rate) : vec2(windX, windZ).mul(uTime.mul(rate)));
    const across = (rate: number): N => (pro ? vec2(run.y.negate(), run.x).mul(rate) : vec2(windBackZ, windX).mul(uTime.mul(rate)));

    material.colorNode = Fn(() => {
      const g: N = vBase;
      const world: N = vec3(g.x.add(vOffset.x), vOffset.y.add(this.level).add(this.uLevelOffset), g.y.add(vOffset.z)).toVar();
      const toEye: N = cameraPosition.sub(world);
      const eyeDist: N = length(toEye).toVar();
      const V: N = toEye.div(max(eyeDist, 0.001)).toVar();

      const fc = coastOf(g);
      const coast: N = coastTex.sample(fc.at).level(float(0)).toVar();
      const depth: N = mix(float(MAX_DEPTH), coast.r, fc.inside).toVar();
      const open: N = mix(float(1), coast.g, fc.inside).toVar();
      const pileCollar: N = mix(float(0), coast.b, fc.inside);
      const fDeck: N = this.hasDeckMask ? mix(float(1), coast.a, fc.inside) : float(1);
      const damp: N = open.mul(smoothstep(0, DEEP, depth)).mul(fDeck).toVar();

      // The waves' own normal and how close the crest is to breaking, per pixel. Far away a wave shorter than a
      // couple of pixels would only sparkle, so it hands over to roughness.
      const pixel: N = eyeDist.mul(0.0016).div(max(V.y, 0.05)).toVar();
      const slope: N = vec2(0).toVar();
      const pinch: N = float(0).toVar();
      const from: N = waved(g);
      this.waves.forEach((w, i) => {
        const d = heading(w);
        const ka: N = amp[i].mul(damp).mul(w.k).mul(smoothstep(w.length * 0.5, w.length * 0.12, pixel));
        const th: N = from.x.mul(d.x).add(from.y.mul(d.z)).mul(w.k).sub(uTime.mul(w.omega)).toVar();
        slope.addAssign(vec2(d.x, d.z).mul(ka.mul(cos(th))));
        pinch.addAssign(ka.mul(this.steepness).mul(sin(th)));
      });

      const roughVar: N = pro ? float(0).toVar() : null;
      const proBreaker: N = pro ? float(0).toVar() : null;
      const proFoam: N = pro ? float(0).toVar() : null;
      if (!pro?.replaceRipples) {
        // Ripples: two rotated isotropic sheets drifting at incommensurate scales so calm harbour water never bands.
        const fScale: number = this.facetScale;
        const chop: N = mix(float(0.11 * fScale), float(0.36 * fScale), uState).mul(mix(float(this.softShore ? 0.48 : 0.45), float(1), open)).toVar();
        const drift: N = uTime.mul(0.032);
        const uvA: N = vec2(world.x.mul(0.838).sub(world.z.mul(0.545)), world.x.mul(0.545).add(world.z.mul(0.838))).mul(1 / 6.7);
        const uvB: N = vec2(world.x.mul(-0.438).sub(world.z.mul(0.899)), world.x.mul(0.899).sub(world.z.mul(0.438))).mul(1 / 16.3);
        const r1: N = normalTex.sample(uvA.add(pro ? drifted(-0.032) : vec2(windX, windZ).mul(drift.negate()))).xy.mul(2).sub(1);
        const r2: N = normalTex.sample(uvB.add(pro ? across(0.01824) : vec2(windBackZ, windX).mul(drift.mul(0.57)))).xy.mul(2).sub(1);
        const ripple: N = r1.add(r2.mul(0.85)).toVar();
        if (detail) {
          const uvC: N = vec2(world.x.mul(0.292).add(world.z.mul(0.956)), world.x.mul(-0.956).add(world.z.mul(0.292))).mul(1 / 2.25);
          ripple.addAssign(normalTex.sample(uvC.add(vec2(drift.mul(-2.3), drift.mul(1.7)))).xy.mul(2).sub(1).mul(fScale > 1 ? smoothstep(110, 6, eyeDist).mul(1.15) : smoothstep(65, 8, eyeDist).mul(0.75)));
        }
        const near: N = smoothstep(420, 20, eyeDist).mul(0.8).add(0.2);
        slope.addAssign(ripple.mul(chop).mul(near));
      }
      pro?.fragmentSurface?.({
        world, g, eyeDist, V, depth, open, damp, time: uTime, state: uState,
        coastTex, coastUv: fc.at, coastInside: fc.inside, coastSize: this.coastSize,
        slope, pinch, foam: proFoam, roughVar, sunDir: this.uSunDir, sunColor: this.uSunColor,
        shoreNormal: vec2(0, 1).toVar(), breaker: proBreaker, wetFade: float(0).toVar(), windDir: this.uWindDir, windShift: this.uWindShift,
      });
      If(uRain.greaterThan(0.01), () => {
        slope.addAssign(rainRippleSlope(world.xz, uTime, uRain, eyeDist, 42, detail ? 2 : 1).mul(1.5));
      });

      // ---- Foam: breaking crests, streaks torn off by the wind, surf and wakes, all through the same lace.
      const lace: N = foamTex.sample(world.xz.mul(1 / 11.5).add(drifted(-0.012))).toVar();
      const streakUv: N = ((): N => {
        if (!pro) return vec2(world.x.mul(windX).add(world.z.mul(windZ)).mul(1 / 95), world.z.mul(windX).sub(world.x.mul(windZ)).mul(1 / 12));
        // Warped, so that the streaks never line up like the rungs of a ladder.
        const at: N = waved(world.xz).toVar();
        const down: N = at.x.mul(windX).add(at.y.mul(windZ)).toVar();
        const aside: N = at.y.mul(windX).sub(at.x.mul(windZ)).toVar();
        const warp: N = lace.r.sub(0.5).mul(0.9).add(sin(down.mul(0.037).add(aside.mul(0.041))).mul(0.35));
        return vec2(down.mul(0.96).add(aside.mul(0.28)).mul(1 / 89), aside.mul(0.96).sub(down.mul(0.28)).mul(1 / 13.7).add(warp));
      })();
      const streak: N = foamTex.sample(streakUv.add(vec2(uTime.mul(-0.006), 0))).toVar();
      let amount: N;
      if (pro) {
        const patch: N = smoothstep(0.18, 0.80, foamTex.sample(world.xz.mul(1 / 73).add(vec2(0.19, 0.43))).g).mul(0.75).add(0.25);
        const lo: N = mix(float(0.24), float(this.softShore ? 0.10 : 0.095), uState), hi: N = mix(float(this.softShore ? 0.55 : 0.54), float(this.softShore ? 0.36 : 0.35), uState);
        const crest: N = smoothstep(lo, hi, pinch.add(lace.b.sub(0.5).mul(0.24))).mul(smoothstep(0.09, 0.30, uState)).mul(patch);
        amount = crest.mul(this.softShore ? mix(float(0.76), float(1.18), uState) : mix(float(0.42), float(1.24), uState)).add(proFoam).add(proBreaker).toVar();
        amount.addAssign(smoothstep(0.58, 0.90, streak.b).mul(smoothstep(0.36, 0.92, uState)).mul(open).mul(0.24));
      } else {
        const crestLo: N = this.softShore ? mix(float(0.22), float(0.06), uState) : float(0.2);
        const crestHi: N = this.softShore ? mix(float(0.60), float(0.36), uState) : float(0.62);
        const crest: N = smoothstep(crestLo, crestHi, pinch.add(lace.b.sub(0.5).mul(0.16)));
        amount = crest.mul(this.softShore ? mix(float(1.05), float(1.48), uState) : float(1.05)).toVar();
        amount.addAssign(smoothstep(0.5, 0.86, streak.b).mul(smoothstep(this.softShore ? 0.28 : 0.4, 1, uState)).mul(open).mul(this.softShore ? 0.68 : 0.42));
      }
      // Shoreline swash & rock/stack collar: clinging white foam right at the waterline plus rolling shoreward breakers.
      const surfD: N = this.uSurf;
      const surge: N = this.uStormSurge;
      const effDepth: N = depth.add(surge.mul(open.mul(0.7).add(0.3))).toVar();
      const wavePhase: N = fract(effDepth.mul(0.24).add(uTime.mul(0.26)).add(lace.b.mul(0.62)));
      const breakerLip: N = smoothstep(pro ? 0.62 : 0.58, 0.88, wavePhase).mul(smoothstep(1.0, 0.88, wavePhase)).mul(smoothstep(surfD.mul(4.4).add(2.4), surfD.mul(0.3).add(0.5), effDepth));
      const wash: N = sin(effDepth.mul(2.1).add(uTime.mul(1.05)).add(lace.b.mul(4.5)).add(world.x.add(world.z).mul(0.04))).mul(0.5).add(0.5);
      if (pro) {
        // Little of its own at the shore, where `pro` draws the breakers; the rocks keep a torn collar.
        const collar: N = smoothstep(surfD.mul(1.15).add(0.35), 0.05, effDepth).mul(wash.mul(0.55).add(0.55));
        const surf: N = collar.mul(0.95).add(breakerLip.mul(this.softShore ? mix(float(0.68), float(1.22), uState) : float(0.88))).mul(mix(float(0.72), float(1.28), uState)).mul(open.mul(0.68).add(0.32)).mul(surfD.mul(0.75).add(0.25).mul(0.14));
        amount.addAssign(this.softShore ? min(surf, float(0.65)) : surf);
        amount.addAssign(pileCollar.mul(mix(float(0.78), float(1.32), uState)).mul(wash.mul(0.50).add(0.50)).mul(lace.r.mul(0.75).add(0.35)));
      } else {
        const collar: N = smoothstep(surfD.mul(1.55).add(0.45), 0.05, effDepth).mul(wash.mul(0.55).add(0.75));
        const surf: N = collar.mul(1.12).add(breakerLip.mul(this.softShore ? mix(float(0.72), float(1.55), uState) : float(0.88))).mul(mix(float(0.72), float(1.38), uState)).mul(open.mul(0.68).add(0.32)).mul(surfD.mul(0.75).add(0.25));
        // Keep beach wash below solid opaque white so two-scale froth tears it into thin draining veins on phones and desktop.
        amount.addAssign(this.softShore ? min(surf, float(0.92)) : surf);
        // Piling/rock collar foam read from coast.b so pilings foam cleanly without raising the sandy seabed under deep piers.
        amount.addAssign(pileCollar.mul(mix(float(0.95), float(1.65), uState)).mul(wash.mul(0.4).add(0.75)));
      }
      const swashAlpha: N = float(1).toVar();
      const shoreLipFoam: N = float(0).toVar();
      if (this.softShore) {
        // Organic curved swash edge running smoothly up the beach sand and back; stronger warp hides coarse phone coast texels.
        const raggedEdge: N = lace.b.sub(0.5).mul(0.48).add(lace.r.sub(0.5).mul(0.24)).mul(float(1).sub(smoothstep(0.0, 1.4, depth)));
        const runPhase: N = fract(uTime.div(7.0).add(lace.b.mul(0.45)).add(world.x.mul(0.004)).add(world.z.mul(0.004)));
        const runWave: N = select(runPhase.lessThan(0.24), sin(runPhase.div(0.24).mul(1.5708)), float(1).sub(smoothstep(0.24, 0.96, runPhase)));
        const swashUp: N = runWave.mul(mix(float(0.20), float(0.46), uState)).add(surge.mul(0.48)).mul(open.mul(0.65).add(0.35));
        const waterDist: N = depth.add(swashUp).add(raggedEdge).toVar();
        const aa: N = clamp(eyeDist.mul(0.003).add(0.05), 0.05, 0.42);
        const edgeIn: N = smoothstep(aa.negate(), aa, waterDist);
        const drainBreak: N = smoothstep(pro ? 0.24 : 0.30, pro ? 0.78 : 0.84, lace.r.mul(0.62).add(lace.g.mul(0.38)));
        const lip: N = float(1).sub(smoothstep(0.0, mix(float(pro ? 0.18 : 0.13), float(pro ? 0.34 : 0.26), uState), waterDist.sub(0.03).abs())).mul(drainBreak);
        shoreLipFoam.assign(lip.mul(pro ? 1.22 : 1.02).mul(edgeIn));
        // Crystal-clear sand shows through the first ~0.55 m depth; past 0.55 m the surface is 100% opaque over deep troughs and boat hulls.
        swashAlpha.assign(clamp(max(edgeIn.mul(smoothstep(-0.04, 0.54, waterDist)), shoreLipFoam.mul(0.88)), 0, 1));
      }
      const churn: N = float(0).toVar();
      if (this.foamTexNode) {
        const span: N = max(this.uFoamSpan, 1);
        const inField: N = smoothstep(span.mul(0.5), span.mul(0.42), length(world.xz.sub(this.uFoamCentre))).mul(this.uFoamOn);
        const wake: N = this.foamTexNode.sample(world.xz.div(span)).level(float(0)).toVar();
        amount.addAssign(wake.r.mul(pro ? mix(float(0.8), float(1.5), smoothstep(0.25, 0.7, lace.r)) : 0.85).mul(inField));
        churn.assign(wake.g.mul(inField));
      }
      // Organic froth: thick prop wash stays frothy only right astern; thinning wake tears quickly so water shows through.
      const fineUv: N = world.xz.mul(pro ? 1 / 3.6 : 1 / 4.2).add(across(0.015));
      const tearTap: N = foamTex.sample(fineUv).toVar();
      const midTap: N = foamTex.sample(world.xz.mul(pro ? 1 / 10.5 : 1 / 8.8).add(tearTap.rg.sub(0.5).mul(pro ? 0.24 : 0.18)).add(drifted(-0.02))).toVar();
      let cover: N, foam: N, relief: N = null;
      if (pro) {
        // A third, finer scale close to the eye: bubbles where a wave breaks, thin threads behind it.
        const microTap: N = detail ? foamTex.sample(world.xz.mul(1 / 1.05).add(drifted(-0.022))).toVar() : tearTap;
        const microMix: N = smoothstep(75.0, 14.0, eyeDist).mul(0.36);
        const wisp: N = pow(clamp(midTap.r.mul(0.52).add(tearTap.g.mul(0.32)).add(microTap.r.mul(microMix)).div(float(0.84).add(microMix)), 0, 1), float(1.12)).toVar();
        cover = clamp(amount.mul(mix(float(0.82), float(0.88), smoothstep(0.34, 0.94, uState))), 0, 1.45).toVar();
        const core: N = smoothstep(0.62, 1.3, cover).mul(mix(float(0.5), float(1.0), tearTap.r.mul(0.55).add(microTap.g.mul(0.45)))).mul(mix(float(0.38), float(1.0), wisp));
        // Thick foam is heaped, not flat paint.
        relief = mix(float(0.74), float(1.12), tearTap.r.mul(0.5).add(microTap.r.mul(0.5)));
        const torn: N = smoothstep(0.32, 0.82, wisp).mul(smoothstep(0.16, 0.62, cover)).mul(0.56);
        foam = max(max(core, torn), shoreLipFoam.mul(wisp.mul(0.45).add(0.55))).toVar();
      } else {
        const wisp: N = pow(clamp(midTap.r.mul(0.56).add(tearTap.g.mul(0.44)), 0, 1), 1.48).toVar();
        cover = clamp(amount, 0, 1.35).toVar();
        const core: N = smoothstep(1.02, 1.44, cover).mul(mix(float(0.42), float(0.86), tearTap.g));
        const torn: N = smoothstep(float(0.95).sub(cover.mul(0.95)), float(1.13).sub(cover.mul(0.68)), wisp).mul(smoothstep(0.04, 0.26, cover));
        foam = max(max(core, torn.mul(0.90)), shoreLipFoam).toVar();
      }
      // Too far to see individual wisps: smooth average.
      foam.assign(mix(foam, clamp(cover, 0, 1).mul(pro ? 0.48 : 0.50), smoothstep(140, 440, eyeDist)));
      // Faint expanding rain-impact splash crowns right on the water surface near the boat.
      If(uRain.greaterThan(0.08).and(eyeDist.lessThan(44)), () => {
        const ringFade: N = float(1).sub(smoothstep(16, 42, eyeDist)).mul(uRain);
        const splashRing = (wxz: N, scale: number, seed: number): N => {
          const p: N = wxz.mul(scale);
          const cell: N = floor(p);
          const f: N = fract(p);
          const h1: N = fxHash(cell.add(vec2(seed, seed * 1.9)));
          const h2: N = fxHash(cell.mul(1.7).add(vec2(31.2 + seed, 17.1)));
          const h3: N = fxHash(cell.mul(2.3).add(vec2(7.7, 53.3 + seed)));
          const on: N = smoothstep(float(0.95).sub(uRain.mul(0.75)), float(1.02).sub(uRain.mul(0.75)), h3);
          const d: N = length(f.sub(vec2(0.22, 0.22).add(vec2(h1, h2).mul(0.56))));
          const age: N = fract(uTime.mul(1.45).add(h1.mul(7.1)).add(h2.mul(3.7)));
          const front: N = d.sub(age.mul(0.30));
          return exp(front.mul(front).negate().mul(760)).mul(smoothstep(0, 0.1, age)).mul(float(1).sub(age)).mul(on);
        };
        const r1: N = splashRing(world.xz, 1.45, 3.1);
        const r2: N = detail ? splashRing(world.xz.add(vec2(0.41, 0.29)), 2.25, 19.7).mul(0.75) : float(0);
        const clearWater: N = float(1).sub(clamp(cover.mul(1.6), 0, 1));
        foam.assign(max(foam, r1.add(r2).mul(ringFade).mul(clearWater).mul(0.10)));
      });
      slope.mulAssign(foam.mul(-0.55).add(1));

      const Nn: N = normalize(vec3(slope.x.negate(), 1, slope.y.negate())).toVar();
      const ndv: N = clamp(dot(Nn, V), 0.02, 1).toVar();
      // Far off, only the near faces of the waves show: they mirror less, and higher sky, than flat water would.
      const faces: N = smoothstep(30, 420, eyeDist).mul(mix(float(0.42), float(0.62), uState)).mul(open.mul(0.6).add(0.4)).toVar();
      // (With `pro` a face turned from the eye is no mirror to the brim: from low down the next crest hides most of it.)
      const fresnel: N = pow(float(1).sub(pro ? max(ndv, clamp(V.y.mul(0.85).add(0.04), 0, 0.5)) : ndv), 5).mul(0.96).add(0.022).mul(float(1).sub(faces)).toVar();

      const L: N = this.uSunDir;
      const horizon: N = this.uHorizon, zenith: N = this.uZenith;
      const ambient: N = mix(horizon, zenith, 0.55).toVar();
      const ndl: N = clamp(dot(Nn, L), 0, 1);

      // Sky in the water. Steep waves can point the mirror below the horizon: that light has bounced off more water.
      const R: N = reflect(V.negate(), Nn).toVar();
      // (With `pro`: seen from low down, the faces of a rough sea that show lean towards the eye and mirror sky from
      // higher up, so far water is darker and bluer than the horizon behind it.)
      const up: N = clamp(pro ? R.y.add(faces.mul(0.45)).add(smoothstep(0.32, 0, V.y).mul(uState.mul(0.2).add(0.12))) : R.y.add(faces.mul(0.45)), 0, 1);
      const skyBase: N = mix(horizon, zenith, pow(up, 0.55));
      const skyClouded: N = this.skyCloudSample
        ? (() => {
            const cl: N = this.skyCloudSample(vec3(R.x, max(R.y, float(0.005)), R.z)).toVar();
            const show: N = smoothstep(-0.02, 0.08, R.y).mul(this.uSkyCloudOn);
            return mix(skyBase, skyBase.mul(cl.a).add(cl.rgb), show);
          })()
        : skyBase;
      let sky: N = skyClouded.mul(mix(float(1), float(0.45), smoothstep(0, -0.35, R.y)));
      if (pro?.skyReflectOverride) sky = pro.skyReflectOverride({ world, R, V, Nn, eyeDist, horizon, zenith, sunDir: L, sunColor: this.uSunColor, defaultSky: sky });

      // Water body: dark from above, green where a crest is thin and the light is behind it, sandy in the shallows.
      const lift: N = clamp(vOffset.y.div(amp[0].add(amp[1]).add(0.35)).mul(0.5).add(0.5), 0, 1);
      const through: N = pow(clamp(dot(V, L.negate()).mul(0.5).add(0.5), 0, 1), 3).mul(this.uSunColor.mul(0.5));
      const glow: N = lift.mul(lift).mul(clamp(float(1).sub(Nn.y).mul(3).add(0.25), 0, 1));
      const body: N = this.uDeep.mul(ambient.mul(this.softShore ? 1.15 : 2.4).add(this.uSunColor.mul(ndl).mul(this.softShore ? 1.35 : 0.6)))
        .mul(this.softShore ? mix(float(0.42), float(1.32), ndl) : float(1))
        .add(this.uScatter.mul(ambient.mul(this.softShore ? 0.55 : 0.5).add(through)).mul(glow)).toVar();
      body.addAssign(this.uScatter.mul(ambient.add(this.uSunColor.mul(ndl).mul(0.4))).mul(churn).mul(0.7));
      const absorb: N = this.softShore ? vec3(-0.62, -0.15, -0.18) : vec3(-0.62, -0.32, -0.36);
      const clear: N = exp(max(depth, 0).mul(absorb).div(max(V.y.mul(0.7).add(0.3), 0.3)));
      body.assign(mix(body, this.uBottom.mul(ambient.add(this.uSunColor.mul(ndl).mul(0.5))), clear.mul(this.softShore ? 0.94 : 0.85)));
      if (pro?.waterBody) {
        body.assign(pro.waterBody({
          world, Nn, V, L, depth, ndl, ambient, sunColor: this.uSunColor,
          horizon, zenith, deep: this.uDeep, scatter: this.uScatter, bottom: this.uBottom,
          lift, foam, churn, time: uTime, defaultBody: body,
        }));
      }

      const H: N = normalize(L.add(V));
      const ndh: N = clamp(dot(Nn, H), 0, 1);
      let glint: N;
      if (pro?.replaceRipples) {
        // Dupuy & Bruneton / Toksvig roughness-filtered GGX glitter: tight sparkling golden path vs cool-white foam.
        const a0 = mix(float(0.016), float(0.052), uState);
        const alpha2 = clamp(a0.mul(a0).add(roughVar.mul(0.20)), float(0.0004), float(0.28)).toVar();
        const denom = ndh.mul(ndh).mul(alpha2.sub(1.0)).add(1.0);
        const D = alpha2.div(max(denom.mul(denom).mul(3.14159), float(0.0005)));
        const kVis = float(1.0).div(max(ndv.mul(1.0 - 0.15).add(0.15), float(0.08)));
        const ggx = D.mul(kVis).mul(0.068);
        const microSpark = pow(ndh, float(420)).mul(smoothstep(220, 12, eyeDist)).mul(1.65);
        glint = ggx.div(ggx.mul(0.22).add(1.0)).add(microSpark).mul(clamp(L.y.mul(8), 0, 1));
      } else {
        const sharp: N = mix(float(this.facetScale > 1 ? 150 : 240), float(this.facetScale > 1 ? 46 : 70), uState);
        const glintBase: N = pow(ndh, sharp).mul(sharp.mul(this.facetScale > 1 ? 0.036 : 0.02));
        const sparkle: N = this.facetScale > 1 ? pow(ndh, float(420)).mul(2.1) : float(0);
        const mirror: N = glintBase.add(sparkle);
        // Close-up facets spread a low sun wide: rolled off, so that it stays a path of light and not one white patch.
        glint = (this.facetScale > 1 ? mirror.div(mirror.mul(0.55).add(1)) : mirror).mul(clamp(L.y.mul(8), 0, 1));
      }
      const lit: N = mix(body, sky, clamp(fresnel.mul(this.uSkyReflect), 0, 0.95)).add(pro ? (this.uSunColor as N).mul(vec3(1.08, 1.01, 0.88)).mul(glint) : this.uSunColor.mul(glint)).toVar();
      let foamLight: N;
      if (pro) {
        // Cool in the shade of a trough, warm on a crest in the sun, and dark at night.
        const day: N = clamp(this.uSunColor.r.mul(0.35).add(this.uSunColor.g.mul(0.45)).add(this.uSunColor.b.mul(0.20)), 0.05, 1.0);
        const shade: N = ambient.mul(vec3(0.78, 0.87, 0.95)).mul(day.mul(0.86).add(0.06));
        const solid: N = shade.add(this.uSunColor.mul(ndl.mul(0.92).add(0.06)));
        const veil: N = shade.mul(0.82).add(this.uSunColor.mul(ndl.mul(0.55).add(0.10)));
        foamLight = mix(veil, solid, smoothstep(0.18, 0.62, foam)).mul(this.uFoamBright).mul(relief).toVar();
      } else foamLight = ambient.mul(1.15).add(this.uSunColor.mul(ndl.mul(0.62).add(0.08))).mul(this.uFoamBright).toVar();

      for (const s of this.spots) {
        const toSpot: N = s.pos.sub(world).toVar();
        const d: N = length(toSpot).toVar();
        const l: N = toSpot.div(max(d, 0.01)).toVar();
        const cone: N = smoothstep(s.shape.x, s.shape.y, dot(l.negate(), s.dir));
        const fall: N = d.div(s.shape.z);
        const e: N = cone.mul(cone).div(fall.mul(fall).add(1)).toVar();
        const spec: N = pow(clamp(dot(Nn, normalize(l.add(V))), 0, 1), 90).mul(3);
        // Into the water, a low light only reaches the faces turned to it.
        const face: N = clamp(dot(Nn, l), 0, 1);
        lit.addAssign(s.color.mul(e).mul(spec.add(this.uScatter.mul(0.08).add(0.09).mul(face))));
        foamLight.addAssign(s.color.mul(e).mul(clamp(dot(Nn, l), 0, 1).mul(0.7).add(0.12)));
      }
      If(this.uLampsOn.greaterThan(0.5), () => {
        for (let i = 0; i < lampCount; i++) {
          const p: N = lampPos.element(i), c: N = lampColor.element(i);
          const to: N = p.xyz.sub(world).toVar();
          const d2: N = dot(to, to).toVar();
          const l: N = to.div(sqrt(max(d2, 0.01)));
          // A lamp's reflection smears toward the viewer: the mirror direction counts less in elevation than sideways.
          const off: N = R.sub(l);
          const side: N = off.x.mul(V.z).sub(off.z.mul(V.x));
          // `side` is as small for a lamp behind the viewer as for one ahead, and only the one ahead is mirrored.
          const ahead: N = smoothstep(-0.25, 0.05, l.x.mul(V.x).add(l.z.mul(V.z)).negate());
          const smear: N = exp(side.mul(side).mul(-95).sub(off.y.mul(off.y).mul(7))).mul(ahead);
          lit.addAssign(c.xyz.mul(smear.mul(0.42).mul(fresnel.mul(2).add(0.06))).div(d2.mul(0.0011).add(1)));
        }
      });

      const col: N = mix(lit, foamLight.mul(pro ? 0.95 : 0.92), clamp(foam, 0, 1)).toVar();
      if (pro) If(this.uDiagLayer.greaterThan(0.5), () => {
        const darkSea: N = vec3(0.015, 0.04, 0.08);
        const fOnly: N = mix(darkSea, vec3(0.35, 0.92, 1.0).mul(clamp(foam, 0, 1).mul(1.15)), clamp(foam, 0, 1));
        const gOnly: N = darkSea.add(vec3(1.0, 0.82, 0.30).mul(clamp(glint, 0, 2.5)));
        col.assign(select(this.uDiagLayer.lessThan(1.5), fOnly, gOnly));
      });
      if (this.clipLand) {
        if (pro?.snellWindow && pro.behind) {
          // From below: the world above inside 48.6° of straight up, bent by the waves; outside it the water mirrors itself.
          const upCos: N = clamp(dot(Nn, V.negate()), 0, 1).toVar();
          const open48: N = smoothstep(0.60, 0.72, upCos);
          const above: N = pro.behind(vec2(Nn.x, Nn.z).mul(0.16)).mul(1.15).add(this.uSunColor.mul(pow(clamp(dot(V.negate(), L), 0, 1), 60).mul(2)));
          const mirror: N = mix(this.uDeep, this.uScatter, smoothstep(0.05, 0.6, upCos).mul(0.4)).mul(ambient.mul(1.05).add(this.uSunColor.mul(0.14)));
          const rim: N = exp(upCos.sub(0.64).mul(upCos.sub(0.64)).negate().mul(160)).mul(0.2);
          const under: N = mix(mirror, above, open48).add(this.uScatter.mul(rim).mul(ambient)).add(foamLight.mul(clamp(foam, 0, 1)).mul(0.16));
          col.assign(select(frontFacing, col, under));
        } else if (pro?.snellWindow) {
          // Physical Snell's window (critical angle 48.6°, cos ≈ 0.661) + luminous turquoise TIR ceiling & horizon haze.
          const upCos: N = clamp(dot(Nn, V.negate()), 0, 1);
          const winMask: N = smoothstep(0.52, 0.70, upCos);
          const ringGlow: N = exp(upCos.sub(0.65).mul(upCos.sub(0.65)).negate().mul(85.0)).mul(0.85);
          const skyAbove: N = mix(horizon.mul(1.45), zenith.mul(2.15), clamp(V.y.negate().mul(1.35), 0, 1))
            .add(this.uSunColor.mul(pow(clamp(dot(V.negate(), L), 0, 1), 16).mul(2.8)));
          const tirCol: N = mix(this.uDeep.mul(1.05), this.uScatter.mul(1.15), smoothstep(0.12, 0.62, upCos))
            .mul(ambient.mul(1.35).add(0.22));
          const underPro: N = mix(tirCol, skyAbove, winMask)
            .add(this.uScatter.mul(ringGlow))
            .add(foamLight.mul(clamp(foam, 0, 1).mul(0.28)));
          const underFog: N = float(1).sub(exp(eyeDist.mul(-0.022)));
          // (In the depth picture, `writeDepth`, the post chain's haze lies over it already.)
          col.assign(select(frontFacing, col, pro.writeDepth ? underPro.mul(0.55) : mix(underPro, vec3(0.03, 0.28, 0.38), underFog.mul(0.78))));
        } else {
          // Underwater camera looking up at the surface: tint cleanly into deep scatter with zero black cutouts.
          const underCol: N = mix(this.uDeep, this.uScatter, 0.35).mul(ambient.mul(1.6).add(0.08));
          col.assign(select(frontFacing, col, mix(underCol, col, 0.35)));
        }
      }
      // Blend distant water and low spray into the sky horizon while keeping near waves dark and crisp.
      const autoD: N = float(0.0006).add(uState.mul(0.0014)).add(uRain.mul(0.0012));
      const fogD: N = max(autoD, this.uFogDensity).toVar();
      const fogCol: N = mix(horizon, this.uFogColor, this.uFogCustom).toVar();
      const nearKeep: N = smoothstep(80.0, 260.0, eyeDist);
      const fd: N = max(eyeDist.sub(70.0), float(0)).mul(fogD);
      const expHaze: N = float(1).sub(exp(fd.mul(fd).negate().mul(0.55).sub(fd.mul(0.5)))).mul(nearKeep).toVar();
      const sprayBand: N = smoothstep(0.075, -0.005, V.y).mul(smoothstep(0.25, 1, uState)).mul(uRain.mul(0.45).add(0.55)).mul(smoothstep(180, 560, eyeDist));
      const rimFade: N = smoothstep(820, 1460, eyeDist);
      const expAmount: N = clamp(max(max(expHaze, sprayBand.mul(0.92)), rimFade), 0, 1);
      const toFlat: N = normalize(vec2(world.x.sub(cameraPosition.x), world.z.sub(cameraPosition.z)).add(vec2(1e-5, 0)));
      const sunAlign: N = max(dot(toFlat, this.uFogSunXZ), 0);
      const linCol: N = mix(this.uFogAway, this.uFogToward, sunAlign.mul(sunAlign));
      const linAmount: N = smoothstep(this.uFogNear, this.uFogFar, eyeDist);
      const haze: N = mix(expAmount, linAmount, this.uFogLinear);
      const targetFog: N = mix(fogCol, linCol, this.uFogLinear);
      let outCol: N = mix(col, targetFog, haze);
      if (pro?.hullCutout) If(pro.hullCutout(world.xz).lessThan(0.5), () => { Discard(); });
      if (pro?.behind) {
        // From below there is no haze: that is the post chain's.
        if (this.clipLand) outCol = select(frontFacing, outCol, col);
        if (this.softShore) outCol = mix(pro.behind(vec2(0)), outCol, swashAlpha);
        return vec4(max(outCol, vec3(0)), 1);
      }
      return vec4(max(outCol, vec3(0)), pro?.writeDepth ? select(frontFacing, swashAlpha, float(1)) : swashAlpha);
    })();
    return material;
  }

  dispose(): void {
    this.mesh?.removeFromParent();
    this.mesh?.geometry.dispose();
    this.material?.dispose();
    this.coastTexture.dispose();
    this.mesh = null;
    this.material = null;
  }
}

const corner = new THREE.Vector3(), eye = new THREE.Vector3();
/**
 * Which way from `camera` the water it can see lies, as an angle in the xz plane and how far it reaches to each side of
 * it; null when that is all round, or not known. The water is `level` high, its crests rise and lean by `crest` at most.
 */
function waterInView(camera: THREE.Camera, level: number, crest: number): { at: number; reach: number } | null {
  if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return null;
  eye.setFromMatrixPosition(camera.matrixWorld);
  const above = eye.y - level - crest;
  if (above <= 0) return null;
  let first = 0, last = 0, turned = 0, least = 0, most = 0, near = Infinity;
  for (let i = 0; i <= 4; i++) {
    const k = i % 4;
    corner.set(k === 0 || k === 3 ? -1 : 1, k < 2 ? -1 : 1, 0.5).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld).sub(eye);
    const angle = Math.atan2(corner.z, corner.x);
    if (i === 0) first = angle;
    else turned += Math.atan2(Math.sin(angle - last), Math.cos(angle - last));
    last = angle;
    least = Math.min(least, turned);
    most = Math.max(most, turned);
    if (corner.y < 0) near = Math.min(near, (above * Math.hypot(corner.x, corner.z)) / -corner.y);
  }
  // Going round the picture's edge goes round the camera: it looks straight down, or up.
  if (Math.abs(turned) > Math.PI) return null;
  // The nearest point in view may have leaned in from beside it.
  return near <= crest ? null : { at: first + (least + most) / 2, reach: (most - least) / 2 + Math.asin(crest / near) };
}

/**
 * Rings of quads round the origin: even spacing close in, then growing with distance so cells stay near square.
 * `farFirst` draws the far ones first, for a surface that is blended and writes no depth.
 */
export function ringGrid(radius: number, around: number, rings: number, farFirst = false): THREE.BufferGeometry {
  // Solve for the growth that makes the last ring land on `radius` when each step is proportional to the radius.
  const inner = 1.5;
  const growth = (radius / inner) ** (1 / (rings - 1));
  const count = 1 + around * rings;
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  normal[1] = 1;
  for (let r = 0; r < rings; r++) {
    const d = inner * growth ** r;
    // Every other ring is turned half a cell: no spokes of aligned triangle edges.
    const turn = (r % 2) * 0.5;
    for (let a = 0; a < around; a++) {
      const th = ((a + turn) / around) * TAU;
      const o = (1 + r * around + a) * 3;
      position[o] = Math.cos(th) * d;
      position[o + 2] = Math.sin(th) * d;
      normal[o + 1] = 1;
    }
  }
  // Slice by slice, so that a run of slices can be drawn alone (the mesh's `onBeforeRender`).
  const index: number[] = [];
  for (let a = 0; a < around; a++) {
    const n = (a + 1) % around;
    const quad = (r: number) => {
      const i0 = 1 + r * around, i1 = i0 + around;
      if (r % 2 === 1) index.push(i0 + a, i1 + n, i1 + a, i0 + a, i0 + n, i1 + n);
      else index.push(i0 + a, i0 + n, i1 + a, i0 + n, i1 + n, i1 + a);
    };
    if (farFirst) for (let r = rings - 2; r >= 0; r--) quad(r);
    index.push(0, 1 + n, 1 + a);
    if (!farFirst) for (let r = 0; r < rings - 1; r++) quad(r);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setIndex(count > 65535 ? new THREE.BufferAttribute(new Uint32Array(index), 1) : new THREE.BufferAttribute(new Uint16Array(index), 1));
  g.computeBoundingSphere();
  return g;
}
