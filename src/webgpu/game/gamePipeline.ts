/**
 * `GamePipeline` — the engine's WebGPU-native frame renderer for games.
 *
 * Wraps the full Render Lab post chain (`buildPost`: GTAO / SSGI, Hi-Z SSR, energy-conserving bloom, froxel fog,
 * volumetric clouds, god rays, physical DoF, motion blur, local tonemapping, grade, lens, SMAA / FXAA / TAA / TAAU,
 * FSR 1, software VRS …) behind a small game-facing API:
 *
 *   const pipeline = await GamePipeline.create(scene, camera, { tier: 'high' });
 *   const sky = new GameSky(scene, pipeline, { hour: 17.5 });
 *   loop: sky.update(camera.position); pipeline.render(dt);
 *
 * - Backend: `WebGPURenderer` on WebGPU where available, otherwise three's WebGL 2 backend of the same renderer
 *   (`?backend=webgl` forces it via {@link backendFromUrl}); device/context loss surfaces through `onFatal`.
 * - Quality: engine tiers (`phone|low|medium|high|ultra`) map onto the Render Lab presets, then game-safe overrides
 *   (features that need Render Lab's scene systems — festoon/area lights, probe GI, path-trace reference, campfire
 *   smoke — are off unless you provide those systems through `deps`). Any setting can be changed with `set()`; only
 *   settings in {@link CHAIN_KEYS} rebuild the post graph, everything else is a uniform.
 * - Resolution: pixel ratio = device-safe DPR × `renderScale` (re-evaluated on every resize, so moving between
 *   monitors or zooming picks up the new DPR); the canvas tracks the visual viewport (mobile-safe).
 * - Game-specific post effects: `addPostEffect(id, (input, ctx) => node, order)` appends a TSL stage to the finished,
 *   display-referred image (after tone mapping, grading, AA and lens, right before the canvas); see {@link PostEffect}.
 * - `setView(scene, camera)` renders another scene/camera through the same pipeline (e.g. a cut-scene room).
 * - Everything it creates is released by `dispose()` (idempotent).
 */
import * as THREE from 'three/webgpu';
import { convertToTexture, sRGBTransferEOTF, sRGBTransferOETF, uniform } from 'three/tsl';
import { FirstDraws } from '../core/firstDraws';
import { gpuIdle } from '../core/gpuIdle';
import { dropSpareCanvas, holdCanvas } from '../core/holdCanvas';
import { installShadowCuts } from '../core/shadowCut';
import { keepPipelines } from '../core/keptPipelines';
import { sharePipelines } from '../core/sharedPipelines';
import { shareInstanceBuilds, twinDifferences } from '../core/instanceTwins';
import { registeredPrewarmTextures } from '../core/prewarmTextures';
import { lightingHealth, type LightingHealth } from '../../core/lightingHealth';
import { bindViewportResize, computeSafePixelRatio, detectDevice, type QualityTier } from '../../core/quality';
import { cappedPixelRatio, GpuBudgetGovernor, type GpuBudgetGovernorOptions } from '../../core/gpuGovernor';
import { DEFAULTS, PRESETS, type Settings } from '../core/features';
import { gpuLagOf, type GpuLag } from '../core/gpuLag';
import { createGpuRenderer, releaseGpuRenderer, type GpuRendererInfo, type GpuRendererOptions } from '../core/renderer';
import { GpuTimer } from '../core/timing';
import { createWorldQuery, holdShadows, NO_DEPTH, TRANSMISSIVE, type WorldQuery } from '../core/world';
import { buildPost, buildPostSteps, CHAIN_KEYS, dropRenderObjects, setPostPrewarming, type BatchEPostDeps, type Post, type PostFrame, type PostOutputOptions } from '../post/post';
import {
  configureHdrCanvas,
  HDR_PEAK_DAY_DEFAULT,
  HDR_PEAK_NIGHT_DEFAULT,
  HdrAreaLimiter,
  hdrPeakK,
  probeHdrSupport,
  resolveHdrPeak,
  type HdrPeakRange,
  type HdrPipelineOptions,
  type HdrState,
} from '../post/hdrOutput';
import { PerfProbe } from '../core/perfProbe';
import { attachRecordButton, PerfRecorder } from '../core/perfRecording';
import { InstanceCuller } from '../core/instanceCuller';
import { distantShadingUniforms } from '../core/distantShading';
import { BuildPieces, checkPieces } from '../core/buildPieces';
import { attachShaderBuildMonitor, ShaderWarmupCache } from '../core/shaderCache';
import type { LateLayer } from '../post/lateLayer';
import type { CloudSystem } from '../sky/clouds';
import type { ClusteredLightManager } from '../lighting/clusteredLights';
import { FrameOverrides } from './frameOverrides';
import { bytesOfPicture, FREE_BYTES_AT_ONCE, WorldSlot } from './worldSlot';
import type { FreedWorld } from './worldSwap';
import { installSingleBranchBuilds } from '../core/branchBuilds';
import { installFastNodeBuild } from '../core/fastNodeBuild';
import { installStableShaderCode } from '../core/stableShaders';
import { installLeanWgsl } from '../core/leanWgsl';
import { linkLate, type LateLinks } from '../core/lateLinks';
import { sendFilledRows } from '../core/filledRows';

/** Render Lab preset name for each engine quality tier. */
/** How fast the governor fades the reflections out or in: a quarter of a second for all of them. */
const SSR_SHARE_PER_SEC = 4;
/** Post inputs of `prewarm`'s real frames: the faded runtime effects at full strength. */
const PREWARM_FRAME: Partial<PostFrame> = { ssrStrength: 1, motionBlurStrength: 1 };

/**
 * Tiers on which gameplay-driven runtime effects (`setSsr`, `setMotionBlur`, `setDof`) may switch on. SSR needs a
 * normals pre-pass (a second scene render) and motion blur a velocity buffer: neither belongs on phone/low.
 */
export const RUNTIME_EFFECT_TIERS: Record<'ssr' | 'motionBlur' | 'dof', readonly QualityTier[]> = {
  ssr: ['high', 'ultra'],
  motionBlur: ['high', 'ultra'],
  dof: ['medium', 'high', 'ultra'],
};

/**
 * What a runtime effect request does to the post chain (see `GamePipeline` runtime setters): `'enable'` compiles it
 * in (one rebuild), `'disable'` takes it out (one rebuild), `'none'` leaves the chain alone (strength uniforms only).
 */
export function runtimeEffectStep(o: { want: boolean; enabled: boolean; allowed: boolean; faded: boolean; forced: boolean }): 'enable' | 'disable' | 'none' {
  if (o.want && o.allowed && !o.enabled) return 'enable';
  if (!o.want && o.enabled && !o.faded && !o.forced) return 'disable';
  return 'none';
}

/** What {@link GamePipeline.prewarm} did, and where its time went (ms). */
export interface PrewarmResult {
  ms: number;
  pipelines: number;
  postRebuilds: number;
  /** Building shaders on the main thread. The GPU process compiles meanwhile. */
  buildMs: number;
  /** Waiting for the compiles still running after that. */
  compileWaitMs: number;
  /** Drawing the first frames with everything in them. */
  drawMs: number;
  /** Waiting for the GPU to finish those. */
  gpuWaitMs: number;
  /** Pipelines asked for again and not compiled again. */
  shared: number;
  /** Shader builds saved because another instanced mesh with the same material had one (`instanceTwins.ts`). */
  reusedBuilds: number;
  /** Pipelines that were ready by the time the shaders were built. */
  compiledDuringBuild: number;
}

const performanceNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** Pipelines a paced prewarm has compiling at once, while another world is played. */
const PACED_COMPILES = 2;
/** A lit material's own pictures, each with the node that is used in its place when there is one. */
const PICTURES = [
  ['map', 'colorNode'], ['normalMap', 'normalNode'], ['roughnessMap', 'roughnessNode'], ['metalnessMap', 'metalnessNode'],
  ['emissiveMap', 'emissiveNode'], ['aoMap', 'aoNode'], ['alphaMap', 'opacityNode'],
] as const;

/** The pictures (images and canvases, not data) the materials of what is visible in `scene` sample, each once. */
export function drawnPictures(scene: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>(), seen = new Set<THREE.Material>();
  scene.traverseVisible((o) => {
    const own = (o as THREE.Mesh).material;
    for (const m of Array.isArray(own) ? own : own ? [own] : []) {
      if (seen.has(m)) continue;
      seen.add(m);
      const at = m as unknown as Record<string, unknown>;
      for (const [key, node] of PICTURES) {
        const t = at[key] as THREE.Texture | null | undefined;
        // (Version 0: nothing in it yet.)
        if (!t?.isTexture || at[node] || !t.version || !t.image) continue;
        const kind = t as { isDataTexture?: boolean; isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isVideoTexture?: boolean };
        if (kind.isDataTexture || kind.isRenderTargetTexture || kind.isDepthTexture || kind.isVideoTexture) continue;
        found.add(t);
      }
    }
  });
  return [...found];
}

/** Every uploadable texture drawn by visible materials in `scene`, including textures inside TSL nodes and canvas/data maps. */
export function prewarmTextures(scene: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>(drawnPictures(scene));
  const seenMat = new Set<THREE.Material>();
  const seenObj = new Set<object>();
  const isUploadable = (t: THREE.Texture): boolean => {
    if (!t.version || !t.image) return false;
    const k = t as { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isFramebufferTexture?: boolean; isVideoTexture?: boolean; isStorageTexture?: boolean };
    return !(k.isRenderTargetTexture || k.isDepthTexture || k.isFramebufferTexture || k.isVideoTexture || k.isStorageTexture);
  };
  const scan = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object' || seenObj.has(v)) return;
    seenObj.add(v);
    const o = v as { isTexture?: boolean; isTextureNode?: boolean; isNode?: boolean; isMaterial?: boolean; value?: unknown; referenceNode?: unknown };
    if (o.isTexture) {
      if (isUploadable(v as THREE.Texture)) found.add(v as THREE.Texture);
      return;
    }
    // `TextureNode.value` is a prototype getter over `_value`, so `Object.keys` + skipping `_` missed every TSL texture.
    if (o.isTextureNode) {
      if (o.value) scan(o.value, depth + 1);
      if (o.referenceNode) scan(o.referenceNode, depth + 1);
      return;
    }
    if (depth > 20 || !(o.isNode || o.isMaterial || Array.isArray(v))) return;
    if (o.isNode && o.value && typeof o.value === 'object' && (o.value as { isTexture?: boolean }).isTexture) {
      scan(o.value, depth + 1);
    }
    for (const k of Object.keys(v)) {
      if (k === 'parent' || k === 'children' || k.startsWith('_')) continue;
      scan((v as Record<string, unknown>)[k], depth + 1);
    }
  };
  scene.traverseVisible((o) => {
    const own = (o as THREE.Mesh).material;
    for (const m of Array.isArray(own) ? own : own ? [own] : []) {
      if (seenMat.has(m)) continue;
      seenMat.add(m);
      const at = m as unknown as Record<string, unknown>;
      for (const [key] of PICTURES) {
        const t = at[key] as THREE.Texture | null | undefined;
        if (t?.isTexture && isUploadable(t)) found.add(t);
      }
      for (const t of registeredPrewarmTextures(m)) {
        if (t.isTexture && isUploadable(t)) found.add(t);
      }
      for (const k of Object.keys(at)) {
        const v = at[k];
        if (v && typeof v === 'object' && (v as { isNode?: boolean }).isNode) scan(v, 0);
      }
    }
  });
  return [...found];
}

/**
 * 6.10.1: the main-thread budget of one prewarm record slice, ms. A record frame past it skips the rest of its objects
 * and records again after a yield (`recordFrame`), so no single task builds more than about this much: the page keeps
 * painting (loading bar, the "Applying graphics settings…" notice) and stays responsive during a tier change.
 */
export const RECORD_SLICE_MS = 40;
/**
 * Larger per-slice budget for initial loading-screen prewarm (`prewarm({ sliceMs: LOADING_SLICE_MS })`), where
 * gameplay is not running and only a progress bar updates behind the overlay — avoids the 8–20% startup overhead of
 * 40 ms yields while keeping the loading UI responsive.
 */
export const LOADING_SLICE_MS = 200;

export const TIER_PRESET: Record<QualityTier, string> = {
  phone: 'Phone',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  ultra: 'Ultra',
};

/**
 * Overrides applied on top of every preset for games: features whose inputs only exist in Render Lab's own scene
 * (festoon / area lights, the probe-GI grid, the path-trace reference, campfire and fluid smoke, terrain horizon
 * shadows) are disabled, and the debug view is the final image. Provide `deps` and re-enable them with `set()`.
 */
export const GAME_SETTING_OVERRIDES: Settings = {
  festoonLights: 'off',
  areaLights: false,
  giMode: 'off',
  pathTraceRef: 'off',
  campfireSmoke: false,
  fluidSmoke: false,
  terrainShadows: false,
  computeSwarm: false,
  softwareVrs: false,
  // Reuse the scene pass depth instead of a separate depth pre-pass whenever no effect needs normals (AO/SSR/GI):
  // ~35% fewer draws on Medium. Tiers whose effects need normals (High/Ultra AO) still get the normals pre-pass.
  mobileBandwidth: true,
  // Render Lab app-level features the game path doesn't implement: cascaded shadows (GameSky owns one camera-centred
  // sun shadow map) and dynamic resolution (use QualityManager to adapt tiers). Off so the settings never mislead.
  csm: false,
  dynRes: false,
  sssMode: 'wrap',
  // No preset speaks of it: without this, `clearOverrides('quarterAo')` would leave it on.
  quarterAo: false,
  view: 'final',
  grade: 'off',
};

const TONE: Record<string, THREE.ToneMapping> = {
  none: THREE.NoToneMapping,
  Reinhard: THREE.ReinhardToneMapping,
  ACES: THREE.ACESFilmicToneMapping,
  AgX: THREE.AgXToneMapping,
  Neutral: THREE.NeutralToneMapping,
};

/** `?backend=webgl` forces the WebGL 2 fallback (to compare backends on one machine). */
export function backendFromUrl(search = typeof location !== 'undefined' ? location.search : ''): 'auto' | 'webgl' {
  return new URLSearchParams(search).get('backend') === 'webgl' ? 'webgl' : 'auto';
}

/** Initial tier: `?tier=` / `?preset=` from the URL if present, else phone on phones, else high. */
export function tierFromUrlOrDevice(search = typeof location !== 'undefined' ? location.search : ''): QualityTier {
  const p = new URLSearchParams(search);
  const raw = (p.get('tier') ?? p.get('preset') ?? '').toLowerCase();
  if (Object.hasOwn(TIER_PRESET, raw)) return raw as QualityTier;
  const d = detectDevice();
  return d.isPhone ? 'phone' : d.isIPad ? 'medium' : 'high';
}

/** Something that can feed the pipeline its per-frame lighting inputs (a {@link GameSky}). */
export interface PipelineSkySource {
  readonly sunDir: THREE.Vector3;
  readonly sunColor: THREE.Color;
  readonly night: number;
  readonly skyHorizon: THREE.Color;
  readonly skyZenith: THREE.Color;
  readonly rain?: number;
  readonly effectiveRain?: number;
  readonly wind?: number;
  /** Fog density multiplier for the post fog (1 = clear day). */
  readonly fogMul?: number;
  /** How bright the post fog stays at night, of its colour by day (default 0.04). */
  readonly fogNightFloor?: number;
  /** Mist over the horizon, 0..1, where a stormy sea meets the sky. Needs `settings: { horizonHaze: true }`. */
  readonly horizonHaze?: number;
  /** The mist's colour, linear (default: the post fog's). */
  readonly horizonHazeColor?: THREE.Color | null;
  /** Volumetric cloud system rendered by the post chain (null = none). */
  readonly cloudSystem?: CloudSystem | null;
  /** Objects the scene pre-pass and volumetrics must skip (sky dome, cloud reflection dome …). */
  readonly volHide?: THREE.Object3D[];
}

/** TSL nodes as the post graph uses them (mixed node types; checked by building the graph on both backends). */
type PostNode = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What a {@link PostEffect} gets when the post chain is (re)built. */
export interface PostEffectContext {
  readonly renderer: THREE.WebGPURenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** The live settings the chain was built from. */
  readonly settings: Readonly<Settings>;
  readonly isWebGPU: boolean;
  /** The scene pass's raw linear HDR colour (before every pipeline stage), e.g. for masks or glow sources. */
  readonly sceneColor: PostNode;
  /**
   * A sampleable texture node of `node` (to read it at other UVs): the node itself if it already is a texture, its
   * texture if it is backed by one (SMAA, TRAA …), else a render-to-texture copy owned by the chain.
   */
  toTexture(node: PostNode): PostNode;
  /** Display-referred → linear light: inverts the output colour-space transfer (sRGB), not the tone curve. */
  toLinear(rgb: PostNode): PostNode;
  /** Linear light → display-referred (the output transfer). */
  toDisplay(rgb: PostNode): PostNode;
  /** Register something (node, render target, material) to dispose with the chain. Returns it. */
  own<T extends { dispose(): void }>(x: T): T;
}

/**
 * A game-specific post stage: receives the pipeline's finished, display-referred image (vec4: after tone mapping,
 * output transform, grading, anti-aliasing and lens) and returns the image to show instead. Effects run in ascending
 * `order` (ties: insertion order); the chain is rebuilt when one is added or removed. Effects that want linear light
 * use `ctx.toLinear` / `ctx.toDisplay` (exact with `toneMap: 'none'`).
 */
export type PostEffect = (input: PostNode, ctx: PostEffectContext) => PostNode;

/** An ordered set of {@link PostEffect}s by id (what `GamePipeline.addPostEffect` & co. manage). */
export class PostEffectStack {
  private readonly list: { id: string; effect: PostEffect; order: number; seq: number }[] = [];
  private seq = 0;

  /** Add, or replace in place (keeping its insertion rank), the effect `id`. */
  add(id: string, effect: PostEffect, order = 0): void {
    const i = this.list.findIndex((e) => e.id === id);
    const entry = { id, effect, order, seq: i >= 0 ? this.list[i].seq : this.seq++ };
    if (i >= 0) this.list[i] = entry;
    else this.list.push(entry);
  }

  remove(id: string): boolean {
    const i = this.list.findIndex((e) => e.id === id);
    if (i < 0) return false;
    this.list.splice(i, 1);
    return true;
  }

  has(id: string): boolean {
    return this.list.some((e) => e.id === id);
  }

  get size(): number {
    return this.list.length;
  }

  /** Ids in application order: ascending `order`, ties by first insertion. */
  ids(): string[] {
    return this.sorted().map((e) => e.id);
  }

  /** Run every effect over `input` in order. */
  apply(input: PostNode, ctx: PostEffectContext): PostNode {
    let out = input;
    for (const e of this.sorted()) out = e.effect(out, ctx);
    return out;
  }

  private sorted() {
    return [...this.list].sort((a, b) => a.order - b.order || a.seq - b.seq);
  }
}

export interface GamePipelineOptions {
  /** Quality tier (default: {@link tierFromUrlOrDevice}). */
  tier?: QualityTier;
  /** Optional ceiling on drawing-buffer pixels per CSS pixel, applied after scaling for each tier. */
  maxPixelRatioByTier?: Partial<Record<QualityTier, number>>;
  /** 'auto' = WebGPU with WebGL 2 fallback; 'webgl' forces the WebGL 2 backend. Default {@link backendFromUrl}. */
  backend?: 'auto' | 'webgl';
  /**
   * Make the same material the same WGSL code every time (`core/stableShaders.ts`: buffer names, uniform order,
   * instance matrices as storage), so compiled pipelines carry over between worlds and page loads. Default true;
   * it patches three's WGSL builder for the whole page (`?stableShaders=0` turns it off for a comparison).
   */
  stableShaders?: boolean;
  /** Setting overrides applied after the tier preset and {@link GAME_SETTING_OVERRIDES}. */
  settings?: Settings;
  /** Optional zero-compile GPU budget governor configuration (Item 6). Disabled by default unless `enabled: true` or `?governor=1`. */
  governor?: GpuBudgetGovernorOptions;
  /** Tone-mapping exposure (default 1). */
  exposure?: number;
  /** Bloom intensity (energy-conserving mix = 0.3 × this); 0 disables bloom (default 0.4). */
  bloomStrength?: number;
  /**
   * A custom tone curve and grade for the output pass, replacing the renderer's `toneMapping` (and its exposure) on
   * every tier: called with the linear HDR image (vec4 node) each time the chain is built, it returns display-linear
   * RGB in [0, 1] (vec4); the sRGB transfer follows. Drive it with uniforms so nothing recompiles (e.g. `agxGradeNode`).
   */
  toneMapNode?: (hdr: PostNode) => PostNode;
  /** Triangular-PDF 8-bit dithering against dark-sky banding on every tier (default true). */
  skyDither?: boolean;
  /** Optional HDR headroom transport in alpha (`docs/roadmap/hdr-on-screen.md`). Absent = exact SDR chain. */
  hdr?: HdrPipelineOptions;
  /**
   * Energy bloom with a soft threshold and an additive composite (`EnergyBloomNode` 'threshold' mode): `bloomStrength`
   * is then the composite's gain as is, and {@link GamePipeline.setBloomThreshold} sets the threshold (uniforms).
   */
  bloomThreshold?: boolean;
  /**
   * Lights worked out once for the whole picture, on a tier with the normals pre-pass (`PostOutputOptions.deferredLight`).
   * Asked again whenever the post chain is built: return null where the materials have those lights themselves.
   */
  deferredLightNode?: PostOutputOptions['deferredLight'];
  /**
   * What moves by itself in the scene (vehicles, their riders): with it, motion blur draws only these again for their
   * motion and takes the rest from the camera's, and does no work at all while its strength is 0
   * (`PostOutputOptions.movers`). Everything else that moves is blurred as if it stood still.
   */
  movers?: PostOutputOptions['movers'];
  /** Where a lens half in the water is under it (`PostOutputOptions.waterline`, `WaterOnLens.line`). */
  waterline?: PostOutputOptions['waterline'];
  /** With `waterline`: the colour and thickness of the water round the lens (`WaterOnLens.kind`). */
  waterKind?: PostOutputOptions['waterKind'];
  /** World description for height-aware effects (froxel fog ground, water). Default: a flat, dry world. */
  world?: WorldQuery;
  /** Optional Render Lab scene systems (GI probes, extra lights, VSM pages …) enabling their post features. */
  deps?: BatchEPostDeps | null;
  /** Where to put the canvas (default `document.body`; pass `null` to not attach it). */
  container?: HTMLElement | null;
  /** Set false when a host panel owns canvas layout and calls resize(width, height). */
  autoResize?: boolean;
  /** Called with a human-readable message on fatal GPU errors (device lost, context lost, frame errors). */
  onFatal?: (message: string) => void;
  /**
   * Called once when the GPU is gone or broken: the device (or WebGL 2 context) lost, or the first frame that throws.
   * From then {@link GamePipeline.render} draws nothing (no error per frame) and {@link GamePipeline.failed} says why;
   * a game stops its loop and recovers (e.g. reloads with its state kept).
   */
  onLost?: (message: string) => void;
  /**
   * When true (default in browsers), post-chain rebuilds after initial `prewarm()` compile their new pipelines
   * asynchronously behind a short "Applying graphics settings…" state instead of freezing live frames at ~1 fps.
   */
  asyncApply?: boolean;
  /**
   * Leave frames out while the graphics are this many ms behind, and wait for them between the steps of `prewarm`
   * (`gpuLag.ts`: Safari ends its graphics process at 3000). WebGPU only. Default: 400 on an iPhone or iPad, elsewhere 0
   * (never).
   */
  holdBehindMs?: number;
  /** Called when an async settings-change prewarm starts, progresses, or finishes. */
  onApplyingChange?: (applying: boolean, progress?: { done: number; total: number; phase: 'build' | 'compile' }) => void;
  /** Extra renderer construction options. */
  renderer?: Omit<GpuRendererOptions, 'forceWebGL' | 'onFatal' | 'onLost'>;
}

/** What a {@link GamePipeline.fork} takes besides its world: a session's own look and what it hears of the GPU. */
export type ForkOptions = Pick<GamePipelineOptions, 'settings' | 'exposure' | 'bloomStrength' | 'toneMapNode' | 'skyDither' | 'hdr' | 'bloomThreshold' | 'deferredLightNode' | 'movers' | 'waterline' | 'waterKind' | 'world' | 'deps' | 'onFatal' | 'onLost' | 'onApplyingChange' | 'maxPixelRatioByTier'>;

/** The pictures of a waiting world go to the GPU so many bytes a turn, while another is played. */
const PICTURE_BYTES_AT_ONCE = 256 * 1024;
/** One turn of {@link GamePipeline.retireSlowly}, ms. */
const RETIRE_SLICE_MS = 2;
/** For a renderer that holds one world only. */
const NOTHING_FREED = function* (): Generator<number, FreedWorld> {
  return { renderObjects: 0, geometries: 0, textures: 0, renderTargets: 0 };
};

/** What every pipeline on one renderer shares: which of them is on screen (a lost GPU is its to report). */
interface OnRenderer {
  live: GamePipeline | null;
  /** The GPU went before there was a pipeline to tell. */
  early: string | null;
}

/**
 * What the governor calls, for every world of a renderer. Made here and not where the first pipeline is, since the
 * governor goes on to every {@link GamePipeline.fork}: it would hold that first world for as long as the page is open.
 */
function resizeOf(shared: OnRenderer, told: GpuBudgetGovernorOptions['onChange']): NonNullable<GpuBudgetGovernorOptions['onChange']> {
  return (budget, level, reason) => {
    // The world on screen by then, which may be a fork.
    shared.live?.dueResize();
    told?.(budget, level, reason);
  };
}

export class GamePipeline {
  readonly renderer: THREE.WebGPURenderer;
  readonly info: GpuRendererInfo;
  /** The scene/camera the chain renders (change with {@link setView}). */
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  readonly world: WorldQuery;
  /** Live settings (mutate through {@link set} so the chain rebuilds when needed). */
  readonly settings: Settings;

  private _tier: QualityTier;
  private readonly maxPixelRatioByTier: Partial<Record<QualityTier, number>>;
  /** Settings the game chose explicitly; they survive tier changes. */
  private readonly userOverrides: Settings = {};
  private post: Post | null = null;
  private deps: BatchEPostDeps | null;
  private lateLayer: LateLayer | null = null;
  private sky: PipelineSkySource | null = null;
  private _clusteredLights: ClusteredLightManager | null = null;
  private readonly volHideExtra: THREE.Object3D[] = [];
  private readonly effects = new PostEffectStack();
  private effectOwned: { dispose(): void }[] = [];
  private bloomStrength: number;
  private readonly output: PostOutputOptions;
  private bloomThresholdValue = 0.9;
  private ssrStrength = 1;
  /** The share of it the governor leaves, on its way to `budget.ssrScale`. */
  private ssrShare = 1;
  private motionBlurStrength = 1;
  /** Scale on the god rays (1 = the engine's default); a uniform, never a rebuild. */
  godRaysStrength = 1;
  /** Falloff of the god rays' source round the sun (28 = the engine's default; lower reaches further out). */
  godRaysSpread = 28;
  private dofFocus = 12;
  private time = 0;
  private dirty = true;
  private readonly dirtyReasons: string[] = [];
  /**
   * The governor asked for another resolution. It decides after a frame is drawn, and resizing a canvas wipes it: done
   * there, the player saw an empty frame. So the next frame resizes, just before it draws.
   */
  private resizeDue = false;
  /** @internal The governor chose another scale. */
  dueResize(): void {
    this.resizeDue = true;
  }
  private phoneFraction = 1;

  /** Temporary scale after the phone DPR cap, independent of saved presets and UI dimensions. */
  private readonly hdrLiftUniform = uniform(0);
  private readonly hdrKUniform = uniform(0);
  private readonly hdrExposureUniform = uniform(1);
  private readonly hdrSplitUniform = uniform(0);
  private readonly hdrSplitXUniform = uniform(0.5);
  private readonly hdrLimiter = new HdrAreaLimiter();
  private hdrOpts: HdrPipelineOptions | null = null;
  private hdrPeakRange: HdrPeakRange = { day: HDR_PEAK_DAY_DEFAULT, night: HDR_PEAK_NIGHT_DEFAULT };
  private hdrSupport: { possible: boolean; reason: string } = { possible: false, reason: 'disabled' };
  private hdrStrength = 0;
  private hdrPeakNow = 1;

  /** Shared HDR lift factor (`0` in SDR, `0..1` when HDR is active) for sun disc / headlight / lighthouse cores. */
  get hdrLift() { return this.hdrLiftUniform; }

  /** Current HDR capability and active state (`possible`, `on`, `strength`, `peak`). */
  get hdr(): HdrState {
    return {
      possible: this.hdrSupport.possible,
      on: this.hdrSupport.possible && this.hdrStrength > 0,
      strength: this.hdrStrength,
      peak: this.hdrPeakNow,
      reason: this.hdrSupport.reason,
    };
  }

  setPhoneResolution(fraction: number): void {
    if (!Number.isFinite(fraction) || fraction < 0.5 || fraction > 1) throw new RangeError('Invalid phone resolution fraction');
    if (fraction === this.phoneFraction) return;
    this.phoneFraction = fraction;
    if (this._tier === 'phone' && this.sizeW && this.sizeH) this.resize(this.sizeW, this.sizeH);
  }

  /** Update the phone DPR scale without triggering a resize (used right before handover's single resize). */
  syncPhoneResolution(fraction: number): void {
    if (!Number.isFinite(fraction) || fraction < 0.5 || fraction > 1) throw new RangeError('Invalid phone resolution fraction');
    this.phoneFraction = fraction;
  }

  private sizeW = 0;
  private sizeH = 0;
  private readonly prewarmObjects = new Set<THREE.Object3D>();
  private hasPrewarmed = false;
  private asyncApply: boolean;
  private readonly onApplyingChange?: (applying: boolean, progress?: { done: number; total: number; phase: 'build' | 'compile' }) => void;
  private applying = false;
  private inPrewarm = false;
  private readonly lag: GpuLag | null;
  private readonly holdBehindMs: number;
  /** True only during synchronous internal prewarm/apply render calls; never held across an `await`. */
  private inInternalRender = false;
  /** An internal frame that draws only what play would ({@link rehearse}). */
  private asInPlay = false;
  private applyGen = 0;
  private applyPromise: Promise<void> | null = null;
  private applyOverlayEl: HTMLDivElement | null = null;
  private disposed = false;
  /**
   * Always-on frame instrumentation of this pipeline's renderer: frame intervals, hitches with attribution, pipeline
   * compiles, post rebuilds, uploads (see {@link PerfProbe}). Games may call `perf.mark(label)` for their own events
   * and `perf.beginFrame()` / `endFrame()` around a frame (`EngineLoop({ probe })` does).
   */
  readonly perf: PerfProbe;
  /**
   * 6.17: per-instance frustum culling of the instanced batches a game registers (`instanceCuller.register(mesh)`),
   * run every frame just before the chain renders; the camera draws only the instances in its view, every other
   * render (shadow maps, reflections) the whole batch. `instanceCuller.enabled = false` turns it off.
   */
  readonly instanceCuller: InstanceCuller;
  /**
   * 6.19 (backlog item 6): zero-compile GPU budget governor scaling resolution, idle-capable effects
   * (SSR, motion blur, bloom), LOD bias and distant shading to hold a target frame time using `GpuTimer`.
   * It is the renderer's: every {@link fork} has the same one, so what it has learnt outlives a change of world.
   */
  readonly governor: GpuBudgetGovernor;
  /** The card's time for what {@link render} draws: on with `renderer.trackTimestamp`, or with the governor from the start. */
  readonly gpuTimer: GpuTimer | null;
  /** Persistent shader warmup manifest & WGSL determinism / compile-stall monitor (Item 4). */
  readonly shaderCache: ShaderWarmupCache;
  private readonly detachShaderMonitor: () => void;
  /** This world's own books in the renderer; null where the renderer can only hold one world. */
  private readonly slot: WorldSlot | null;
  private readonly shared: OnRenderer;
  /** Getting ready behind another pipeline's world: nothing it does reaches the screen or that world. */
  private waiting = false;
  private lastRenderTs = 0;
  private unbindResize: () => void = () => {};
  private onFatal: (m: string) => void;
  private onLost: ((m: string) => void) | undefined;
  private readonly overrides = new FrameOverrides<PostFrame>();
  private readonly frame: PostFrame = {
    dt: 0,
    time: 0,
    sunDir: new THREE.Vector3(0.4, 0.6, 0.5).normalize(),
    sunColor: new THREE.Color(0xfff3dc),
    night: 0,
    rain: 0,
    focus: 12,
    // No Render Lab campfire unless the game asks for one (`extra.fireIntensity` / `smokeOn`, at `CAMPFIRE_POS`):
    // the post chain's froxel fog otherwise injects a fire glow + smoke plume at Render Lab's plaza campfire.
    fireIntensity: 0,
    smokeOn: false,
  };

  /** Create the renderer (async: WebGPU adapter/device negotiation) and the pipeline. */
  static async create(scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: GamePipelineOptions = {}): Promise<GamePipeline> {
    for (const cap of Object.values(opts.maxPixelRatioByTier ?? {})) {
      if (!Number.isFinite(cap) || cap <= 0) throw new RangeError('Pixel ratio caps must be positive and finite');
    }
    const onFatal = opts.onFatal ?? ((m: string) => console.error(m));
    const holder: OnRenderer = { live: null, early: null };
    const urlParams = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
    installSingleBranchBuilds();
    installFastNodeBuild();
    if ((opts.stableShaders ?? true) && urlParams?.get('stableShaders') !== '0') installStableShaderCode();
    if (urlParams?.get('leanWgsl') !== '0') installLeanWgsl();
    const urlGovOn = urlParams?.get('governor') === '1' || urlParams?.get('governor') === 'true';
    const wantTimestamps = opts.renderer?.trackTimestamp ?? (urlGovOn || opts.governor?.enabled === true ? true : false);
    opts = { ...opts, renderer: { ...opts.renderer, trackTimestamp: wantTimestamps } };
    const info = await createGpuRenderer({
      // The card's time is read only for who asks (`renderer.trackTimestamp`), or for the GPU budget governor.
      ...opts.renderer,
      forceWebGL: (opts.backend ?? backendFromUrl()) === 'webgl',
      onFatal: (m) => holder.live ? holder.live.onFatal(m) : onFatal(m),
      // Before the pipeline exists (a loss during the first awaits), `fail` is reached through the holder.
      onLost: (m) => holder.live ? holder.live.fail(m, false) : (holder.early ??= m),
    });
    const p = new GamePipeline(info, scene, camera, opts, onFatal, holder);
    holder.live = p;
    if (holder.early) p.fail(holder.early, false);
    return p;
  }

  /**
   * Can a second world be prepared on this renderer while this one plays ({@link fork})?
   */
  get canFork(): boolean {
    return !this.disposed && !this.failedWhy && WorldSlot.supported(this.renderer);
  }

  /**
   * Another world on the same renderer, to be prepared while this one goes on playing: a pipeline of its own (its own
   * scene, settings, sky, effects and post chain, its own render objects), on the same canvas, GPU device, compiled
   * pipelines and tier. It draws nothing until {@link activate}: `render` does nothing, a resize is only noted, and
   * {@link prewarm} works off screen, in the slices its `pace` allows. When it is ready:
   *
   *   next.activate();              // the next frame is the new world's
   *   const freed = old.retire();   // the old world's GPU memory goes; the renderer and what both use stay
   *
   * Or `next.retire()` if the player turned back. Whatever else draws with the renderer for the new world meanwhile
   * (an environment baked while it is built) goes through {@link inWorld}. With this world already retired, the same
   * call starts the next one in its place.
   */
  fork(scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: ForkOptions = {}): GamePipeline {
    return new GamePipeline(this.info, scene, camera, { ...opts, tier: this._tier, container: null, autoResize: false }, opts.onFatal ?? this.onFatal, this.shared, this);
  }

  /**
   * While this world waits: is nothing being played (a picture covers the screen)? Then its pipelines compile all at
   * once, its first draws come many at a time and its sky is lit in one go, as behind a loading screen.
   */
  alone = false;

  /** Is this a world still getting ready ({@link fork}), not the one on screen? */
  get isWaiting(): boolean {
    return this.waiting;
  }

  /** Run `fn` (in one task) with what the renderer draws and uploads counted as this world's. */
  inWorld<T>(fn: () => T): T {
    if (!this.waiting || !this.slot) return fn();
    return this.perf.background(() => this.slot!.run(fn));
  }

  /**
   * As {@link inWorld}, for code that can't be put in a function: until the returned function is called (in the same
   * task), what the renderer draws and uploads is this world's.
   */
  enterWorld(): () => void {
    if (!this.waiting || !this.slot) return () => {};
    const counted = this.perf.enterBackground();
    const leave = this.slot.enter();
    return () => {
      leave();
      counted();
    };
  }

  /** Detach viewport resize handling when handing the canvas to a forked world before retiring this one. */
  deactivate(): void {
    this.unbindResize();
    this.unbindResize = () => {};
    if (this.shared.live === this) this.shared.live = null;
  }

  /** Put a forked world on screen: from the next {@link render}, the canvas is this pipeline's. */
  activate(): void {
    if (!this.waiting || this.disposed) return;
    if (this.shared.live && this.shared.live !== this) {
      this.phoneFraction = this.shared.live.phoneFraction;
      this.shared.live.deactivate();
    }
    this.waiting = false;
    dropSpareCanvas(this.renderer);
    this.slot?.adopt();
    this.shared.live = this;
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('fresneldev')) {
      (globalThis as { __fresnelPipeline?: GamePipeline }).__fresnelPipeline = this;
    }
    // The GPU may have gone while no world was on screen: the last one retired, this one not up yet.
    if (this.shared.early) this.fail(this.shared.early, false);
    this.applyRendererSettings();
    // Its own scale, at the level the last world played at; its first frames are no measure of it.
    this.governor.setBaseRenderScale(Number(this.settings.renderScale ?? 1));
    this.governor.pause();
    if (typeof window !== 'undefined') this.unbindResize = bindViewportResize(this.renderer.domElement, (w, h) => this.resize(w, h));
  }

  /**
   * This world is over: free everything on the GPU that was only its own, and keep the renderer. `roots`: its scene,
   * and anything else it drew. The pipeline can't be used after (but {@link fork}s, for a world in its place).
   */
  retire(roots: readonly THREE.Object3D[] = []): FreedWorld {
    return this.end(roots, (steps) => {
      for (;;) {
        const s = steps.next();
        if (s.done) return s.value;
      }
    });
  }

  /**
   * As {@link retire}, a little at a time, with `rest()` awaited in between (a `FramePacer`'s `next`): for the world
   * the player has just left, while the next one plays. The pipeline can't be used from the call on.
   */
  retireSlowly(roots: readonly THREE.Object3D[], rest: () => Promise<unknown>): Promise<FreedWorld> {
    return this.end(roots, async (steps) => {
      for (;;) {
        const until = performance.now() + RETIRE_SLICE_MS;
        let bytes = 0;
        do {
          const s = steps.next();
          if (s.done) return s.value;
          bytes += s.value;
        } while (performance.now() < until && bytes < FREE_BYTES_AT_ONCE);
        await rest();
      }
    });
  }

  private end<T>(roots: readonly THREE.Object3D[], free: (steps: Generator<number, FreedWorld>) => T): T {
    if (this.disposed) return free(NOTHING_FREED());
    this.disposed = true;
    if (this.waiting) dropSpareCanvas(this.renderer);
    this.applyGen++;
    this.applying = false;
    this.clearHoldAfterNextRender = false;
    this.removeHoldFrame();
    this.applyOverlayEl?.remove();
    this.applyOverlayEl = null;
    this.unbindResize();
    const registered = [...this.prewarmObjects];
    const { slot } = this;
    const freeing = slot?.freeing([this.scene, ...registered, ...roots]) ?? NOTHING_FREED();
    const end = (): void => {
      this.disposeEffects();
      this.post?.dispose();
      this.post = null;
      this.instanceCuller.detach();
      this.prewarmObjects.clear();
      this.sky = null;
      this.deps = null;
      this.lateLayer = null;
    };
    // The world a few things at a time first, then the chain it was drawn through: the other way round, the chain takes
    // every render object with it in one go.
    const steps = (function* (): Generator<number, FreedWorld> {
      const freed = yield* freeing;
      if (slot && !slot.active) slot.run(end);
      else end();
      return freed;
    })();
    if (this.shared.live === this) this.shared.live = null;
    const g = globalThis as { __fresnelPipeline?: GamePipeline };
    if (g.__fresnelPipeline === this) delete g.__fresnelPipeline;
    const freed = free(steps);
    // Nothing of the old world held through a pipeline someone still has (or through its error callbacks).
    this.onFatal = () => {};
    this.onLost = undefined;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera();
    return freed;
  }

  private failedWhy: string | null = null;

  /** Why the GPU stopped (device or context lost, or a frame threw), or null while it's fine. */
  get failed(): string | null {
    return this.failedWhy;
  }

  /** The GPU is gone or broken: draw nothing more, and tell the game once (`onLost`). */
  private fail(message: string, report: boolean): void {
    // Whichever world drew the frame that failed, the game on screen is the one that has to know.
    if (this.waiting && this.shared.live) this.shared.live.fail(message, report);
    if (this.failedWhy) return;
    // How long the graphics had been behind by then: it tells a browser that gave up on them from one short of memory.
    if (this.lag) message = `${message || 'GPU lost'} · the oldest work had waited ${Math.round(this.lag.atTheEnd)} ms`;
    this.failedWhy = message || 'GPU lost';
    if (report) this.onFatal(message);
    try {
      this.onLost?.(message);
    } catch (e) {
      console.error(e);
    }
  }

  /**
   * {@link dispose}, and wait until the GPU memory is let go (the WebGPU device destroyed, the WebGL 2 context lost):
   * call it before navigating away (a map switch), so the next page doesn't start while this one's memory is held.
   */
  release(): Promise<void> {
    this.dispose();
    return this.releasing ?? Promise.resolve();
  }

  private releasing: Promise<void> | null = null;
  private readonly sharedPipelines: () => number;
  private readonly reusedBuilds: () => number;
  private readonly pieces: BuildPieces | null;
  private readonly links: LateLinks;

  private constructor(info: GpuRendererInfo, scene: THREE.Scene, camera: THREE.PerspectiveCamera, opts: GamePipelineOptions, onFatal: (m: string) => void, shared: OnRenderer, from?: GamePipeline) {
    this.info = info;
    this.renderer = info.renderer;
    this.shared = shared;
    const askedHold = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('holdBehind');
    this.holdBehindMs = from ? from.holdBehindMs : askedHold !== null ? Number(askedHold) || 0 : opts.holdBehindMs ?? (detectDevice().isIOS ? 400 : 0);
    this.lag = this.holdBehindMs > 0 ? gpuLagOf(info.renderer) : null;
    if (from) {
      // The renderer's own instruments are on it already: this world only reads them.
      this.sharedPipelines = from.sharedPipelines;
      this.reusedBuilds = from.reusedBuilds;
      this.pieces = from.pieces;
      this.links = from.links;
      this.waiting = true;
      this.slot = WorldSlot.supported(info.renderer) ? WorldSlot.open(info.renderer) : null;
    } else {
      this.sharedPipelines = sharePipelines(info.renderer);
      // `?keepShaders=0`: they go with the last object drawn with them, as three has it.
      if (typeof location === 'undefined' || new URLSearchParams(location.search).get('keepShaders') !== '0') keepPipelines(info.renderer);
      // `?buildPieces=0`: a waiting world's shaders built each in one go; `=check`: in pieces, and compared with that.
      const pieces = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('buildPieces') : null;
      this.pieces = pieces === '0' ? null : new BuildPieces(info.renderer, pieces === 'check' ? checkPieces(info.renderer) : undefined);
      // `?instanceTwins=0`: every instanced mesh built by three; `=check`: also compared with what would be reused.
      const twins = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('instanceTwins') : null;
      this.reusedBuilds = twins === '0' ? () => 0 : shareInstanceBuilds(info.renderer, twins === 'check' ? (ours, built, mesh) => {
        const differences = twinDifferences(ours, built);
        console.log(`[instanceTwins] ${differences.length ? 'DIFFERENT' : 'same'} ${mesh.name || mesh.type}: ${differences.join('; ')}`);
      } : undefined);
      this.links = linkLate(info.renderer);
      installShadowCuts(info.renderer);
      sendFilledRows(info.renderer);
      this.slot = WorldSlot.supported(info.renderer) ? WorldSlot.current(info.renderer) : null;
    }
    this.perf = PerfProbe.attach(info.renderer);
    this.instanceCuller = new InstanceCuller(info.renderer);
    this.gpuTimer = from ? from.gpuTimer : new GpuTimer(info.renderer);
    if (!from && !opts.renderer?.trackTimestamp) this.gpuTimer!.setEnabled(false);
    this._tier = opts.tier ?? tierFromUrlOrDevice();
    this.maxPixelRatioByTier = { ...(from?.maxPixelRatioByTier ?? {}), ...opts.maxPixelRatioByTier };
    this.shaderCache = from ? from.shaderCache : new ShaderWarmupCache({ backend: info.backendName, tier: this._tier });
    this.detachShaderMonitor = from ? from.detachShaderMonitor : attachShaderBuildMonitor(info.renderer, this.shaderCache);
    if (from) this.governor = from.governor;
    else {
      const urlP = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
      if (urlP?.get('record') === '1') {
        const rec = new PerfRecorder({
          probe: this.perf,
          backend: info.backendName,
          tier: this._tier,
          memoryStats: () => {
            const mem = (info.renderer as unknown as { info?: { memory?: { geometries?: number; textures?: number } } }).info?.memory;
            return mem ? { geometries: mem.geometries, textures: mem.textures } : null;
          },
        });
        attachRecordButton(rec);
      }
      const urlGov = urlP?.get('governor') === '1' || urlP?.get('governor') === 'true';
      const urlBudget = Number(urlP?.get('budgetMs') ?? NaN);
      const heard = resizeOf(shared, opts.governor?.onChange);
      this.governor = new GpuBudgetGovernor({
        ...opts.governor,
        enabled: opts.governor?.enabled ?? urlGov,
        targetMs: Number.isFinite(urlBudget) && urlBudget >= 4 ? urlBudget : opts.governor?.targetMs,
        onChange: heard,
      });
    }
    // `?fresneldev`: expose only the live pipeline (a forked background world takes it over in `activate()`).
    if (!from && typeof location !== 'undefined' && new URLSearchParams(location.search).has('fresneldev')) {
      (globalThis as { __fresnelPipeline?: GamePipeline }).__fresnelPipeline = this;
    }
    this.scene = scene;
    this.camera = camera;
    this.onFatal = onFatal;
    this.onLost = opts.onLost;
    this.asyncApply = opts.asyncApply ?? (typeof document !== 'undefined' && typeof setTimeout !== 'undefined');
    this.onApplyingChange = opts.onApplyingChange;
    this.world = opts.world ?? createWorldQuery();
    this.deps = opts.deps ?? null;
    this.bloomStrength = opts.bloomStrength ?? 0.4;
    this.hdrOpts = opts.hdr ?? null;
    if (opts.hdr) {
      this.hdrPeakRange = opts.hdr.peak ?? { day: HDR_PEAK_DAY_DEFAULT, night: HDR_PEAK_NIGHT_DEFAULT };
      this.hdrSupport = probeHdrSupport(this.renderer, { force: opts.hdr.force });
      this.hdrSplitUniform.value = opts.hdr.split ? 1 : 0;
      if (typeof opts.hdr.exposure === 'number') this.hdrExposureUniform.value = opts.hdr.exposure;
    }
    const hdrPost = opts.hdr && (this.hdrSupport.possible || opts.hdr.view || opts.hdr.split)
      ? {
          exposureNoFlash: opts.hdr.exposure && typeof opts.hdr.exposure !== 'number' && typeof opts.hdr.exposure !== 'function'
            ? opts.hdr.exposure
            : this.hdrExposureUniform,
          uK: this.hdrKUniform,
          start: opts.hdr.start,
          top: opts.hdr.top,
          view: opts.hdr.view,
          uSplit: this.hdrSplitUniform,
          uSplitX: this.hdrSplitXUniform,
        }
      : null;
    this.output = { toneMap: opts.toneMapNode ?? null, bloomThreshold: opts.bloomThreshold === true, deferredLight: opts.deferredLightNode ?? null, movers: opts.movers ?? null, waterline: opts.waterline ?? null, waterKind: opts.waterKind ?? null, spareMover: (o) => this.instanceCuller.spare(o), skyDither: opts.skyDither !== false, hdr: hdrPost };
    Object.assign(this.userOverrides, opts.settings ?? {});
    this.settings = { ...DEFAULTS, ...PRESETS[TIER_PRESET[this._tier]], ...GAME_SETTING_OVERRIDES, ...this.userOverrides };
    if (opts.exposure !== undefined) this.settings.exposure = opts.exposure;
    if (this.bloomStrength <= 0) this.settings.bloom = 'off';
    if (!from) this.governor.setBaseRenderScale(Number(this.settings.renderScale ?? 1));

    // The sky dome and water surfaces live on NO_DEPTH, transmissive glass on TRANSMISSIVE: the camera must see them.
    camera.layers.enable(NO_DEPTH);
    camera.layers.enable(TRANSMISSIVE);

    const r = this.renderer;
    if (from) {
      // As big as the canvas is now; nothing of the renderer's own changes until this world is on screen.
      this.phoneFraction = from.phoneFraction;
      this.sizeW = from.sizeW;
      this.sizeH = from.sizeH;
      camera.aspect = Math.max(1, from.sizeW) / Math.max(1, from.sizeH);
      camera.updateProjectionMatrix();
      return;
    }
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.applyRendererSettings();
    const container = opts.container === undefined ? (typeof document !== 'undefined' ? document.body : null) : opts.container;
    if (container) container.appendChild(r.domElement);
    this.unbindResize = opts.autoResize !== false && typeof window !== 'undefined' ? bindViewportResize(r.domElement, (w, h) => this.resize(w, h)) : () => {};
  }

  /** What was found on the GPU of the textures every standard material is lit through (`lightingHealth.ts`). */
  get lighting(): Readonly<LightingHealth> {
    return lightingHealth;
  }

  /** 'WebGPU' or 'WebGL 2'. */
  get backendName(): string {
    return this.info.backendName;
  }

  get isWebGPU(): boolean {
    return this.info.isWebGPU;
  }

  /** Does the browser say when a pipeline made ahead is ready (WebGPU; WebGL 2 with `KHR_parallel_shader_compile`)? */
  get parallelCompile(): boolean {
    return this.info.isWebGPU || !!(this.renderer.backend as unknown as { parallel?: object | null }).parallel;
  }

  get tier(): QualityTier {
    return this._tier;
  }

  /** True while a post-chain settings/tier change is prewarming its new pipelines asynchronously. */
  get isApplying(): boolean {
    return this.applying;
  }

  /** Resolves once any in-flight async settings/tier prewarm finishes (immediately if idle). */
  whenReady(): Promise<void> {
    return this.applyPromise ?? Promise.resolve();
  }

  /**
   * Switch quality tier and prewarm its new pipelines asynchronously (resolves once the new pipelines are ready
   * and GPU-idle so the next frame runs at full speed without a multi-second compile stall).
   */
  async setQualityAsync(tier: QualityTier, keep: Settings = {}): Promise<void> {
    this.captureHoldFrame();
    this.setQuality(tier, keep);
    if (this.dirty && !this.disposed) {
      await this.startAsyncApply();
    } else if (this.applyPromise) {
      await this.applyPromise;
    } else {
      this.clearHoldAfterNextRender = true;
    }
  }

  /**
   * Apply a batch of `set()` / `setQuality()` mutations and prewarm any resulting post-chain rebuild asynchronously.
   */
  async applySettingsAsync(mutate: () => void): Promise<void> {
    this.captureHoldFrame();
    mutate();
    if (this.dirty && !this.disposed) {
      await this.startAsyncApply();
    } else if (this.applyPromise) {
      await this.applyPromise;
    } else {
      this.clearHoldAfterNextRender = true;
    }
  }

  /**
   * Switch quality tier: applies the tier preset and {@link GAME_SETTING_OVERRIDES}, then re-applies your explicit
   * overrides (`create({ settings })`, every `set()` call, and `keep`, which also becomes an override).
   * Use {@link clearOverrides} to let the preset decide a key again.
   */
  setQuality(tier: QualityTier, keep: Settings = {}): void {
    if (tier === this._tier && Object.keys(keep).length === 0) return;
    // Another tier starts from the defaults, as `create` does: a preset that says nothing of motion blur (Medium's)
    // left on what High had latched. The exposure is the game's (`create({ exposure })`): no preset speaks of it.
    if (tier !== this._tier) Object.assign(this.settings, DEFAULTS, { exposure: this.settings.exposure });
    this._tier = tier;
    Object.assign(this.userOverrides, keep);
    Object.assign(this.settings, PRESETS[TIER_PRESET[tier]], GAME_SETTING_OVERRIDES, this.userOverrides);
    if (this.bloomStrength <= 0) this.settings.bloom = 'off';
    if (!this.waiting) {
      this.governor.setBaseRenderScale(Number(this.settings.renderScale ?? 1));
      this.governor.reset();
    }
    this.shaderCache.setTier(this._tier);
    this._clusteredLights?.setTier(this._tier);
    this.applyRendererSettings();
    this.resize();
    this.markDirty(`tier:${tier}`);
  }

  /** Change one setting (see `src/webgpu/core/features.ts` for every key, its options and cost). */
  set(key: string, value: number | boolean | string): void {
    this.userOverrides[key] = value;
    if (this.settings[key] === value) return;
    this.settings[key] = value;
    if (key === 'renderScale' && !this.waiting) this.governor.setBaseRenderScale(Number(value));
    if (key === 'renderScale' || key === 'upscaler' || key === 'aa') this.resize();
    if (key === 'shadows' || key === 'toneMap' || key === 'exposure') this.applyRendererSettings();
    if ((CHAIN_KEYS as readonly string[]).includes(key)) this.markDirty(key);
  }

  /** Forget explicit overrides (all, or the given keys) so the current tier's preset decides them again. */
  clearOverrides(...keys: string[]): void {
    const ks = keys.length ? keys : Object.keys(this.userOverrides);
    for (const k of ks) delete this.userOverrides[k];
    Object.assign(this.settings, PRESETS[TIER_PRESET[this._tier]], GAME_SETTING_OVERRIDES, this.userOverrides);
    if (this.bloomStrength <= 0) this.settings.bloom = 'off';
    if (!this.waiting) {
      this.governor.setBaseRenderScale(Number(this.settings.renderScale ?? 1));
      this.governor.reset();
    }
    this.shaderCache.setTier(this._tier);
    this._clusteredLights?.setTier(this._tier);
    this.applyRendererSettings();
    this.resize();
    this.markDirty('clearOverrides');
  }

  setExposure(v: number): void {
    this.set('exposure', v);
  }

  /**
   * Update HDR output strength (`0` = byte-for-byte SDR, `0.5` = Soft, `1` = Full) without recompiling pipelines.
   * Safe when HDR is unsupported: stays Off cleanly.
   */
  setHdr(strength: number, opts?: { night?: number; reducedMotion?: boolean; areaMean?: number; dt?: number; exposureNoFlash?: number; splitX?: number }): void {
    const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0));
    if (opts?.exposureNoFlash !== undefined) this.hdrExposureUniform.value = opts.exposureNoFlash;
    if (opts?.splitX !== undefined) this.hdrSplitXUniform.value = Math.max(0, Math.min(1, opts.splitX));
    if (!this.hdrOpts || !this.hdrSupport.possible) {
      this.hdrStrength = 0;
      this.hdrPeakNow = 1;
      this.hdrKUniform.value = 0;
      this.hdrLiftUniform.value = 0;
      return;
    }
    const prevOn = this.hdrStrength > 0;
    this.hdrStrength = s;
    const nextOn = s > 0;
    if (prevOn !== nextOn) {
      configureHdrCanvas(this.renderer, nextOn);
    }
    const areaScale = opts?.areaMean !== undefined ? this.hdrLimiter.step(opts.areaMean, opts.dt ?? 0.016) : this.hdrLimiter.scale;
    const peak = resolveHdrPeak(s, opts?.night ?? 0, Boolean(opts?.reducedMotion), this.hdrPeakRange);
    this.hdrPeakNow = peak;
    this.hdrKUniform.value = nextOn ? hdrPeakK(peak) * areaScale : 0;
    this.hdrLiftUniform.value = nextOn ? s * areaScale : 0;
  }

  /** Bloom on/off by strength (energy-conserving bloom has no separate gain; 0 disables it). */
  setBloom(strength: number): void {
    this.bloomStrength = strength;
    this.applyBloomStrength();
    this.set('bloom', strength > 0 ? 'energy-conserving' : 'off');
  }

  /**
   * The bloom's strength only (a uniform: never switches bloom on or off, so the tier decides whether it runs).
   * Use for per-frame ramps; {@link setBloom} also turns bloom on or off by strength.
   */
  setBloomStrength(strength: number): void {
    this.bloomStrength = Math.max(1e-6, strength);
    this.applyBloomStrength();
  }

  /** The bloom's soft threshold (linear radiance), with `bloomThreshold` on; a uniform. */
  setBloomThreshold(threshold: number): void {
    this.bloomThresholdValue = threshold;
    this.applyBloomStrength();
  }

  /** Screen-space reflections on when `strength > 0`. */
  setSsr(strength: number): void {
    this.ssrStrength = Math.max(0, Math.min(1, strength));
    this.latchRuntimeEffect('ssr', this.ssrStrength > 0, true);
  }

  /** Physical bokeh depth of field on when `strength > 0`; `focusDist` in metres. */
  setDof(strength: number, focusDist?: number): void {
    if (focusDist !== undefined) this.dofFocus = focusDist;
    this.latchRuntimeEffect('dof', strength > 0, false, 'cinematic bokeh');
  }

  /**
   * Runtime effect toggles (`setSsr`, `setMotionBlur`, `setDof`) are meant to be called every frame from gameplay
   * (wet roads, car speed, photo mode). Flipping a chain key rebuilds and recompiles the whole post graph — on mobile
   * WebGPU that is a multi-second freeze — so these never toggle the chain back and forth:
   *  - an effect is only enabled on tiers listed in {@link RUNTIME_EFFECT_TIERS} (an explicit `set(key, true)` still
   *    forces it on any tier);
   *  - once enabled it stays compiled ("latched") for the session or until the next tier change; later strength
   *    changes, including 0, only drive a uniform (`ssrStrength` / `motionBlurStrength`) — no rebuild.
   * `faded` effects (SSR, motion blur) fade through a uniform; DoF has no fade, so turning it off does rebuild, but
   * only when the caller actually switches it (photo mode), never from a per-frame value hovering around 0.
   */
  private latchRuntimeEffect(key: 'ssr' | 'motionBlur' | 'dof', want: boolean, faded: boolean, onValue: string | boolean = true): void {
    const forced = this.userOverrides[key] === onValue;
    const step = runtimeEffectStep({
      want,
      enabled: this.settings[key] === onValue,
      allowed: RUNTIME_EFFECT_TIERS[key].includes(this._tier) || forced,
      faded,
      forced,
    });
    if (step === 'none') return;
    this.settings[key] = step === 'enable' ? onValue : key === 'dof' ? 'off' : false;
    this.markDirty(`${key}:${step}`);
  }

  setMotionBlur(strength: number): void {
    // Callers pass camera-speed-scaled amounts (0..~0.6); the post chain's own shutter model does the rest.
    this.motionBlurStrength = Math.max(0, Math.min(1, strength / 0.55));
    this.latchRuntimeEffect('motionBlur', this.motionBlurStrength > 0, true);
  }

  setAntiAliasing(enabled: boolean): void {
    this.set('aa', enabled ? (this._tier === 'ultra' ? 'TAA' : this._tier === 'phone' || this._tier === 'low' ? 'FXAA' : 'SMAA') : 'off');
  }

  /** Let a sky (lighting inputs + clouds) drive the frame. Called by {@link GameSky}'s constructor. */
  attachSky(sky: PipelineSkySource | null): void {
    this.sky = sky;
    this.markDirty('sky');
  }

  /** Objects the depth/normal pre-pass and volumetrics should skip (particles, sprites, UI meshes …). */
  hideFromPrePass(...objs: THREE.Object3D[]): void {
    this.volHideExtra.push(...objs);
    this.markDirty('hideFromPrePass');
  }

  /** Remove objects previously registered via {@link hideFromPrePass} (e.g. on level rebuild). */
  unhideFromPrePass(...objs: THREE.Object3D[]): void {
    if (!objs.length || !this.volHideExtra.length) return;
    const drop = new Set(objs);
    const before = this.volHideExtra.length;
    for (let i = this.volHideExtra.length - 1; i >= 0; i--) {
      if (drop.has(this.volHideExtra[i])) this.volHideExtra.splice(i, 1);
    }
    if (this.volHideExtra.length !== before) this.markDirty('unhideFromPrePass');
  }

  /** Attach a {@link ClusteredLightManager} updated automatically before each frame and resized on tier changes. */
  attachClusteredLights(manager: ClusteredLightManager | null): void {
    this._clusteredLights = manager;
    manager?.setTier(this._tier);
  }

  /** Currently attached clustered light manager, if any. */
  get clusteredLights(): ClusteredLightManager | null {
    return this._clusteredLights;
  }

  /** Attach Render Lab scene systems (GI, extra lights, VSM, fluid …) whose post features you want. */
  setDeps(deps: BatchEPostDeps | null): void {
    this.deps = deps;
    this.markDirty('deps');
  }

  /**
   * Attach (or with null, detach) a late layer: a scene drawn after TAA and motion blur and composited in HDR before
   * bloom (see `post/lateLayer.ts`; `EffectsSystem.layer`). Rebuilds the chain: attach before {@link prewarm}.
   */
  setLateLayer(layer: LateLayer | null): void {
    if (this.lateLayer === layer) return;
    this.lateLayer = layer;
    this.markDirty('lateLayer');
  }

  /** The attached late layer, if any. */
  get late(): LateLayer | null {
    return this.lateLayer;
  }

  /**
   * Add (or replace, by `id`) a game-specific post effect applied to the finished display-referred image, after
   * tone mapping / grading / AA / lens and before output. Lower `order` runs first. Rebuilds the chain next frame.
   */
  addPostEffect(id: string, effect: PostEffect, order = 0): void {
    this.effects.add(id, effect, order);
    this.markDirty(`effect:${id}`);
  }

  /** Remove a post effect; returns whether it existed. */
  removePostEffect(id: string): boolean {
    if (!this.effects.remove(id)) return false;
    this.markDirty(`effect:-${id}`);
    return true;
  }

  hasPostEffect(id: string): boolean {
    return this.effects.has(id);
  }

  /** Post effect ids in the order they are applied. */
  get postEffectIds(): string[] {
    return this.effects.ids();
  }

  /**
   * Render another scene and/or camera through this pipeline from the next frame (the chain is rebuilt; the camera
   * gets the pipeline's layers and the canvas aspect).
   */
  setView(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    if (scene === this.scene && camera === this.camera) return;
    this.scene = scene;
    if (camera !== this.camera) {
      this.camera = camera;
      camera.layers.enable(NO_DEPTH);
      camera.layers.enable(TRANSMISSIVE);
      const el = this.renderer.domElement;
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        camera.aspect = el.clientWidth / el.clientHeight;
        camera.updateProjectionMatrix();
      }
    }
    this.markDirty('view');
  }

  /**
   * Start another world in this renderer (an in-page level or map switch): forget everything the last world attached
   * (its sky, late layer, deps, post effects, pre-pass hides, instance-culled batches and prewarm objects), render `scene` / `camera` from the
   * next frame, and let the next {@link prewarm} warm the new world as a first one. The renderer, its compiled
   * pipelines and the settings stay. Returns the objects the last world registered for the prewarm (not necessarily in
   * its scene), so the caller can free them with that scene; see `holdShaderCaches` to keep the old world's compiled
   * pipelines while it is freed.
   */
  resetWorld(scene: THREE.Scene, camera: THREE.PerspectiveCamera): THREE.Object3D[] {
    const registered = [...this.prewarmObjects];
    this.prewarmObjects.clear();
    this.sky = null;
    this.deps = null;
    this.lateLayer = null;
    this.volHideExtra.length = 0;
    // The batches and roots the last world registered for culling (it stays usable: the next world registers its own).
    this.instanceCuller.dispose();
    for (const id of this.effects.ids()) this.effects.remove(id);
    this.disposeEffects();
    this.post?.dispose();
    this.post = null;
    this.hasPrewarmed = false;
    this.setView(scene, camera);
    this.markDirty('world');
    return registered;
  }

  /** Force the post chain to rebuild on the next frame (e.g. after swapping many materials). */
  invalidate(reason = 'invalidate'): void {
    this.markDirty(reason);
  }

  /**
   * Resize the canvas/drawing buffer (automatic on window/visual-viewport changes). A no-op when neither the size nor
   * the device pixel ratio changed: iOS fires `window` and `visualViewport` resizes for one change and during toolbar
   * animations. Every pass — including temporal TAA (`TRAANode`) and `TaauNode` — resizes its own targets from the
   * drawing buffer and resets history on dimension changes, so a resize never tears down or rebuilds the post chain.
   */
  resize(w = typeof window !== 'undefined' ? window.innerWidth : this.renderer.domElement.width, h = typeof window !== 'undefined' ? window.innerHeight : this.renderer.domElement.height): void {
    // A world still getting ready takes the canvas as it is; it measures it when it goes on screen.
    if (this.disposed || this.waiting) return;
    const vw = Math.max(1, Math.round(w));
    const vh = Math.max(1, Math.round(h));
    // Re-detect DPR every time: window moved to another monitor, browser zoom, orientation change.
    // TAAU renders the scene below native resolution inside the post chain (at `renderScale`) and upsamples to the
    // canvas, so the canvas itself stays native; every other mode scales the canvas.
    const s = this.settings;
    const taau = s.upscaler === 'TAAU (temporal)' && s.aa !== 'MSAA 4×';
    const device = detectDevice();
    const baseScale = Number(s.renderScale ?? 1);
    const effScale = this.governor?.enabled ? this.governor.budget.renderScale : baseScale;
    const scaled = taau ? Math.min(computeSafePixelRatio(device, 1), 1.5) : computeSafePixelRatio(device, effScale);
    const fraction = this._tier === 'phone' && !taau ? this.phoneFraction ?? 1 : 1;
    const pr = cappedPixelRatio(scaled, this.maxPixelRatioByTier[this._tier], baseScale, effScale, taau) * fraction;
    if (vw === this.sizeW && vh === this.sizeH && pr === this.renderer.getPixelRatio()) return;
    this.sizeW = vw;
    this.sizeH = vh;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(vw, vh, false);
    this.camera.aspect = vw / vh;
    this.camera.updateProjectionMatrix();
    this.perf.noteResize(Math.floor(vw * pr), Math.floor(vh * pr));
    // Reset temporal upsampler history immediately so the very next frame renders crisp at the new dimensions.
    const nodes = this.post?.nodes as { taau?: { reset?(): void } | null } | undefined;
    nodes?.taau?.reset?.();
  }

  /**
   * Register objects to compile in {@link prewarm} even while hidden or outside the scene: pooled FX (explosions,
   * muzzle flashes, debris), vehicles and characters that spawn later, alternate weapon models … Objects not in the
   * scene graph are added to it for the prewarm frame and removed again.
   */
  registerPrewarm(...objs: THREE.Object3D[]): void {
    for (const o of objs) this.prewarmObjects.add(o);
  }

  /** Remove objects registered with {@link registerPrewarm}. */
  unregisterPrewarm(...objs: THREE.Object3D[]): void {
    for (const o of objs) this.prewarmObjects.delete(o);
  }

  /**
   * Compile now what play would otherwise compile mid-game (a pipeline created mid-game is a frame-long freeze on
   * mobile WebGPU — often seconds on iOS). Renders the real post chain with:
   *  - every mesh's frustum culling off (objects behind the camera or across the map),
   *  - every object registered with {@link registerPrewarm} (and its descendants) visible and in the scene,
   *  - with `includeHidden`, every hidden object in the scene visible too (the whole pool: police cars, the helicopter,
   *    FX meshes …; objects with `userData.noPrewarm` stay as they are),
   *  - empty instanced meshes drawn with one instance,
   * then restores everything. `runtimeEffects` latches the faded runtime effects (`setSsr` / `setMotionBlur`) this
   * tier allows, so the first wet road or fast drive does not rebuild the post chain (they stay compiled at strength 0;
   * since 6.17.3 they idle there: SSR skips its passes, motion blur's shrinks to a pixel; see {@link RUNTIME_EFFECT_TIERS}). DoF has no fade (it would show), so it
   * is not prewarmable this way: switch it at a menu (photo mode).
   *
   * **Parallel compile (default).** First, "record" frames walk the real chain (every pass: shadow maps, pre-passes,
   * the scene pass's MRT targets, the post quads) building each object's shaders but drawing nothing, and hand the
   * pipelines to the backend's *async* creation (`createRenderPipelineAsync`; WebGL 2: `KHR_parallel_shader_compile`)
   * — the GPU process compiles them in parallel while the main thread stays free. The objects are added over
   * `batches` record frames with a yield between them, so the node builds (the main-thread part) are split into
   * several tasks and a loading bar repaints. `onProgress(done, total, phase)` reports it. Then `frames` normal
   * frames render with every pipeline ready (anything missed compiles there, synchronously, still before warm-up).
   * `parallel: false` is the old path: `frames` synchronous frames, every pipeline compiled on the main thread.
   *
   * Why not just `renderer.compileAsync(scene, camera)`: in three r186 it skips invisible objects (and frustum-culled
   * ones), compiles for the canvas's render context while the game draws into the post chain's targets (other formats
   * / MRT), and never reaches the shadow and pre-passes (they render from node `updateBefore`, which it skips) —
   * different pipelines. Recording the real chain compiles exactly the pipelines play uses. Call it behind a loading
   * screen and keep your own frames from rendering until it resolves (a frame rendered meanwhile skips objects whose
   * pipeline is still compiling). After it, {@link perf}'s `markWarm()` baseline is set, so the diagnostics count
   * compiles from here on.
   */
  async prewarm(opts: {
    /** Frames drawn after the compiles (default 2; 0 with `pace`, for a world that is to {@link rehearse}). */
    frames?: number;
    includeHidden?: boolean;
    runtimeEffects?: readonly ('ssr' | 'motionBlur')[];
    yieldBetweenFrames?: boolean;
    /** Compile through async pipeline creation over several record frames (default true). */
    parallel?: boolean;
    /** Record frames the objects are spread over (default 6). */
    batches?: number;
    /** After the frames, wait for the GPU to finish them (default true). */
    awaitGpu?: boolean;
    /**
     * Progress: `phase` 'build' (shaders built: `done` of `total` record frames; with `pace`, of the objects it knows of
     * so far) then 'compile' (pipelines ready).
     */
    onProgress?: (done: number, total: number, phase: 'build' | 'compile') => void;
    /** Main-thread budget per record slice in ms (default {@link RECORD_SLICE_MS}; use {@link LOADING_SLICE_MS} behind a loading screen). */
    sliceMs?: number;
    /**
     * v6.6.2: the warm-up mark is set again after this many game frames (default 3): the first frames after a
     * loading screen (its fade, the first present, WebGL's deferred uploads: 1–3 s on the tester's WebGL) are
     * loading, not play. 0 marks once, at the end of the prewarm.
     */
    settleFrames?: number;
    /**
     * Between slices, wait for this instead of one task, and work for as many ms as it resolves to (in place of
     * `sliceMs`): how a waiting world ({@link fork}) is warmed between the frames of the one being played. Give it a
     * `FramePacer`'s `next`. It is told what the last slice did (`shaders: car-paint`: the longest one built in it).
     */
    pace?: (done?: string) => Promise<number>;
  } = {}): Promise<PrewarmResult> {
    if (this.disposed) return { ms: 0, pipelines: 0, postRebuilds: 0, buildMs: 0, compileWaitMs: 0, drawMs: 0, gpuWaitMs: 0, shared: 0, reusedBuilds: 0, compiledDuringBuild: 0 };
    // Explicit prewarm supersedes any automatic background apply transition.
    this.applyGen++;
    this.setApplyingUi(false);
    this.applying = false;
    this.inPrewarm = true;
    const t0 = performanceNow();
    const before = this.perf.snapshot();
    try {
      // Latch the runtime effects this tier allows, compiled in at strength 0 until the game sets a strength.
      for (const key of opts.runtimeEffects ?? []) {
        if (!RUNTIME_EFFECT_TIERS[key].includes(this._tier)) continue;
        if (key === 'ssr') this.ssrStrength = 0;
        else this.motionBlurStrength = 0;
        this.latchRuntimeEffect(key, true, true);
      }
      let sliceMs = Math.max(1, opts.sliceMs ?? RECORD_SLICE_MS);
      const yieldNow = opts.pace
        ? async (done?: string) => void (sliceMs = Math.max(1, await opts.pace!(done)))
        : () => new Promise<void>((r) => setTimeout(r, 0));
      let buildMs = 0;
      let compileWaitMs = 0;
      let compiledDuringBuild = 0;
      let recorded = 0;
      const sharedBefore = this.sharedPipelines();
      const reusedBefore = this.reusedBuilds();
      if (opts.parallel !== false) {
        // Paced slices show every object from the first and go on where the last one stopped: one batch.
        const batches = opts.pace ? 1 : Math.max(1, Math.round(opts.batches ?? 6));
        // The world's textures go up while the GPU process has nothing else to do: between pipelines that are being
        // compiled, handing it a canvas or a picture waits for them (over a second of it on a Quadro P1000).
        // Behind a game being played, a few at a time: what an upload costs the GPU can't be read off the clock here.
        if (opts.pace) {
          await yieldNow();
          // Before anything is shown for a prewarm: that makes every twin still missing, all in one piece.
          for (const made of this.instanceCuller.twinSteps()) await yieldNow(made);
        }
        const restore = this.forcePrewarmState(!!opts.includeHidden);
        let maps: THREE.Texture[];
        try { maps = prewarmTextures(this.scene); } finally { restore(); }
        let since = performanceNow(), bytes = 0;
        const paced = !!opts.pace && !this.alone;
        const backend = this.renderer.backend as { has?(k: object): boolean; get?(k: object): { version?: number } } | undefined;
        for (const map of maps) {
          if (this.disposed) break;
          // (One that is there already costs nothing, but is still said to be this world's too: it may outlive the other.)
          const there = !!backend?.has?.(map) && backend.get?.(map)?.version === map.version;
          const nextBytes = there ? 0 : bytesOfPicture(map as { image?: unknown });
          if (paced && bytes > 0 && bytes + nextBytes > PICTURE_BYTES_AT_ONCE) {
            await yieldNow('its pictures, to the GPU');
            since = performanceNow();
            bytes = 0;
          }
          // (In this world: noted as the other's too, they would stay on the GPU when this one is dropped.)
          const tu = performanceNow();
          try { this.inWorld(() => this.renderer.initTexture?.(map)); } catch { /* It goes up when it is first drawn. */ }
          const took = performanceNow() - tu;
          bytes += nextBytes;
          if (performanceNow() - since < sliceMs && (!paced || (bytes < PICTURE_BYTES_AT_ONCE && took < 3))) continue;
          await yieldNow('its pictures, to the GPU');
          if (!opts.pace) await this.graphicsCaughtUp();
          since = performanceNow();
          bytes = 0;
        }
        if (opts.pace) await yieldNow('its pictures, to the GPU');
        else await this.graphicsCaughtUp();
        // Build the waiting world's post chain in small steps between live frames before `recordFrame` walks it.
        if (opts.pace && (this.dirty || !this.post)) await this.rebuildInSteps(yieldNow);
        // Nobody draws during `prewarm` (`inPrewarm` guards `render()`), so with one batch show everything once
        // across all slices and update world matrices once instead of re-traversing the scene on every slice.
        const shown = (opts.pace && this.waiting) || batches === 1 ? this.forcePrewarmState(!!opts.includeHidden) : null;
        const { matrixWorldAutoUpdate } = this.scene;
        const promises: Promise<unknown>[] = [];
        const pending = new Set<Promise<unknown>>();
        let counted = 0;
        let finished = 0;
        try {
          if (shown) {
            this.scene.updateMatrixWorld();
            this.scene.matrixWorldAutoUpdate = false;
          }
          for (let b = 0; b < batches && !this.disposed; b++) {
            // What is ready is passed over: each slice goes on where the last one stopped. Only within a batch, for a pass
            // that is ready with this batch's objects still has the next one's to prepare.
            const settled = new WeakSet<object>();
            // A batch records until a frame gets through within the slice budget, yielding between slices.
            for (let done = false; !done && !this.disposed; ) {
              const tb = performanceNow();
              const restore = shown ? null : this.forcePrewarmState(!!opts.includeHidden, { batch: b, batches });
              setPostPrewarming(true);
              try {
                done = this.recordFrame(promises, sliceMs, settled, opts.pace ? this.pieces : null);
              } finally {
                setPostPrewarming(false);
                restore?.();
              }
              buildMs += performanceNow() - tb;
              for (; counted < promises.length; counted++) {
                const tracked = Promise.resolve(promises[counted]).then(
                  () => { finished++; pending.delete(tracked); },
                  () => { finished++; pending.delete(tracked); },
                );
                pending.add(tracked);
              }
              // Let the page repaint (loading bar) between the main-thread chunks; the GPU process keeps compiling.
              await yieldNow(`shaders: ${this.longestBuild}`);
              recorded += this.recorded.done;
              // (One batch: how far it is comes from its slices, or a loading bar would stand still until the end.)
              if ((opts.pace || batches === 1) && !done) opts.onProgress?.(recorded, recorded + this.recorded.left, 'build');
              // Its frames wait in line behind whatever the GPU process was given: a paced world gives it little at a time.
              // On a cold loading screen (`!opts.pace`), wake immediately on `Promise.race` instead of polling a 4 ms timer clamp.
              while ((opts.pace || this.lag) && !this.alone && pending.size > PACED_COMPILES && !this.disposed) {
                this.links.check(1);
                if (opts.pace) {
                  await yieldNow('shaders: checking on them');
                } else {
                  let timedOut = false;
                  let timer: ReturnType<typeof setTimeout> | undefined;
                  await Promise.race([
                    ...pending,
                    new Promise<void>((r) => {
                      timer = setTimeout(() => {
                        timedOut = true;
                        r();
                      }, 1000);
                    }),
                  ]);
                  clearTimeout(timer);
                  if (timedOut) break;
                }
              }
            }
            opts.onProgress?.(b + 1, batches, 'build');
          }
        } finally {
          if (shown) this.scene.matrixWorldAutoUpdate = matrixWorldAutoUpdate;
          shown?.();
        }
        compiledDuringBuild = finished;
        const tw = performanceNow();
        let ready = 0;
        const total = promises.length;
        opts.onProgress?.(0, total, 'compile');
        const allReady = Promise.all(promises.map((p) => Promise.resolve(p).catch(() => undefined).then(() => {
          ready++;
          // Coalesced by the caller's UI; cheap.
          opts.onProgress?.(ready, total, 'compile');
        })));
        while (!this.links.check(sliceMs)) await yieldNow('shaders: checking on them');
        await allReady;
        compileWaitMs = performanceNow() - tw;
      }
      const td = performanceNow();
      // Where the graphics must not fall behind, the first draws of everything come a share at a time: `batch` of them more.
      const shares = this.lag && !opts.pace ? 4 : 1;
      const frames = Math.max(opts.pace ? 0 : 1, opts.frames ?? 2) + shares - 1;
      for (let i = 0; i < frames && !this.disposed; i++) {
        if (opts.pace) await yieldNow();
        else await this.graphicsCaughtUp();
        if (this.disposed) break;
        // Force, render and restore within one task: the game's own frames may run between prewarm frames.
        const restore = this.forcePrewarmState(!!opts.includeHidden, i < shares - 1 ? { batch: i, batches: shares } : undefined);
        setPostPrewarming(true);
        try {
          this.advanceNodeFrame();
          // The faded runtime effects run at full strength in these (unseen) frames, so whatever the GPU and driver do
          // on a pass's first real workload (SSR's first hits on a wet road …) happens here, not mid-game.
          this.renderInternal(0, undefined, PREWARM_FRAME);
        } finally {
          setPostPrewarming(false);
          restore();
        }
        if (!opts.pace && opts.yieldBetweenFrames !== false && i + 1 < frames) await yieldNow();
      }
      // Wait for the GPU to finish the warm-up frames (and any pipeline the driver compiles lazily on first use), so a
      // loading screen covers that wait too instead of the first game frame.
      const drawMs = performanceNow() - td;
      let gpuWaitMs = 0;
      if (opts.awaitGpu !== false) {
        const tg = performanceNow();
        await gpuIdle(this.renderer);
        gpuWaitMs = performanceNow() - tg;
      }
      this.hasPrewarmed = true;
      if (!this.waiting) {
        this.perf.markWarm();
        this.warmSettleFrames = Math.max(0, Math.round(opts.settleFrames ?? 3));
      }
      const d = this.perf.snapshot();
      const totalMs = performanceNow() - t0;
      this.shaderCache.commit(totalMs);
      return {
        ms: totalMs,
        pipelines: d.pipelines + d.computePipelines - before.pipelines - before.computePipelines,
        postRebuilds: d.postRebuilds - before.postRebuilds,
        buildMs,
        compileWaitMs,
        drawMs,
        gpuWaitMs,
        shared: this.sharedPipelines() - sharedBefore,
        reusedBuilds: this.reusedBuilds() - reusedBefore,
        compiledDuringBuild,
      };
    } finally {
      this.inPrewarm = false;
      if (!this.waiting) dropSpareCanvas(this.renderer);
    }
  }

  /**
   * Background-prewarm a post-chain rebuild triggered after initial warm-up, keeping the last clean canvas frame
   * visible behind a brief "Applying graphics settings…" badge until all new pipelines are compiled and GPU-idle.
   */
  private startAsyncApply(): Promise<void> {
    const gen = ++this.applyGen;
    this.applying = true;
    this.setApplyingUi(true);
    const run = async () => {
      try {
        while (!this.disposed && gen === this.applyGen && this.dirty) {
          this.inPrewarm = true;
          try {
            const yieldNow = () => new Promise<void>((r) => setTimeout(r, 0));
            const batches = 6;
            const promises: Promise<unknown>[] = [];
            for (let b = 0; b < batches && !this.disposed && gen === this.applyGen; b++) {
              const settled = new WeakSet<object>();
              for (let done = false; !done && !this.disposed && gen === this.applyGen; ) {
                const restore = this.forcePrewarmState(false, { batch: b, batches });
                setPostPrewarming(true);
                try {
                  done = this.recordFrame(promises, RECORD_SLICE_MS, settled);
                } finally {
                  setPostPrewarming(false);
                  restore();
                }
                await yieldNow();
              }
              this.onApplyingChange?.(true, { done: b + 1, total: batches, phase: 'build' });
            }
            if (this.disposed || gen !== this.applyGen) break;
            let ready = 0;
            const total = promises.length;
            this.onApplyingChange?.(true, { done: 0, total, phase: 'compile' });
            const allReady = Promise.all(promises.map((p) => Promise.resolve(p).catch(() => undefined).then(() => {
              ready++;
              if (gen === this.applyGen) this.onApplyingChange?.(true, { done: ready, total, phase: 'compile' });
            })));
            while (!this.links.check(RECORD_SLICE_MS)) await yieldNow();
            await allReady;
            if (this.disposed || gen !== this.applyGen) break;
            for (let i = 0; i < 2 && !this.disposed && gen === this.applyGen; i++) {
              const restore = this.forcePrewarmState(false);
              setPostPrewarming(true);
              try {
                this.advanceNodeFrame();
                this.renderInternal(0, undefined, PREWARM_FRAME);
              } finally {
                setPostPrewarming(false);
                restore();
              }
              if (i === 0) await yieldNow();
            }
            if (this.disposed || gen !== this.applyGen) break;
            await gpuIdle(this.renderer);
          } finally {
            this.inPrewarm = false;
          }
        }
      } finally {
        dropSpareCanvas(this.renderer);
        if (gen === this.applyGen) {
          this.applying = false;
          this.applyPromise = null;
          this.setApplyingUi(false);
          this.clearHoldAfterNextRender = true;
        }
      }
    };
    this.applyPromise = run();
    return this.applyPromise;
  }

  private holdCanvas: HTMLCanvasElement | null = null;
  private clearHoldAfterNextRender = false;

  /**
   * Snapshot the last rendered frame (or a calm slate backdrop if WebGPU already released the swapchain image)
   * into a temporary overlay canvas so `resize()` during a tier change never exposes a black viewport.
   */
  private captureHoldFrame(): void {
    if (typeof document === 'undefined' || this.disposed || this.waiting || !this.post || this.holdCanvas) return;
    const src = this.renderer.domElement as HTMLCanvasElement | undefined;
    if (!src || typeof src.getBoundingClientRect !== 'function') return;
    const rect = src.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const hold = document.createElement('canvas');
    hold.dataset.fresnelHold = '1';
    hold.width = w;
    hold.height = h;
    Object.assign(hold.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      pointerEvents: 'none',
      zIndex: '1',
    });
    const ctx = hold.getContext('2d');
    if (ctx) {
      let copied = false;
      try {
        ctx.drawImage(src, 0, 0, w, h);
        const px = ctx.getImageData(Math.floor(w / 2), Math.floor(h / 2), 1, 1).data;
        copied = px[3] >= 10;
      } catch {
        copied = false;
      }
      if (!copied) {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#182434');
        g.addColorStop(1, '#101824');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }
    document.body?.appendChild(hold);
    this.holdCanvas = hold;
  }

  private removeHoldFrame(): void {
    this.holdCanvas?.remove();
    this.holdCanvas = null;
  }

  private setApplyingUi(active: boolean): void {
    this.onApplyingChange?.(active);
    if (typeof document === 'undefined') return;
    if (active) {
      if (!this.applyOverlayEl) {
        const el = document.createElement('div');
        el.dataset.fresnelApplying = '1';
        el.textContent = 'Applying graphics settings…';
        Object.assign(el.style, {
          position: 'fixed',
          top: '16px',
          left: '50%',
          transform: 'translateX(-50%)',
          padding: '8px 16px',
          borderRadius: '999px',
          background: 'rgba(10, 14, 22, 0.86)',
          color: '#e6f0ff',
          font: '600 13px/1.2 system-ui, -apple-system, sans-serif',
          letterSpacing: '0.02em',
          boxShadow: '0 4px 18px rgba(0, 0, 0, 0.4)',
          border: '1px solid rgba(140, 190, 255, 0.3)',
          zIndex: '9999',
          pointerEvents: 'none',
        });
        document.body?.appendChild(el);
        this.applyOverlayEl = el;
      }
      this.applyOverlayEl.style.display = 'block';
    } else if (this.applyOverlayEl) {
      this.applyOverlayEl.style.display = 'none';
    }
  }

  /**
   * Compile pipelines for deferred objects (kept hidden during initial {@link prewarm}) against the live `scenePass`
   * target without issuing GPU draws or pausing live rendering. Safe to call behind the opening picture.
   */
  async warmObjects(objects: readonly THREE.Object3D[]): Promise<void> {
    if (this.disposed || this.inPrewarm || !this.post || objects.length === 0) return;
    const sceneRT = (this.post.scenePass as unknown as { renderTarget?: THREE.RenderTarget }).renderTarget;
    if (!sceneRT) return;
    type Handle = (...a: unknown[]) => void;
    interface R {
      _renderObjectDirect?: Handle;
      _currentRenderContext: unknown;
      _objects?: { get(...a: unknown[]): { drawRange: unknown; group: unknown } };
      _nodes?: { updateBefore(ro: unknown): void; updateForRender(ro: unknown): void; updateAfter(ro: unknown): void };
      _geometries?: { updateForRender(ro: unknown): void };
      _bindings?: { updateForRender(ro: unknown): void };
      _pipelines?: { getForRender(ro: unknown, promises: Promise<unknown>[]): unknown };
    }
    const r = this.renderer as unknown as R;
    if (typeof r._renderObjectDirect !== 'function' || !r._objects || !r._pipelines || !r._nodes || !r._geometries || !r._bindings) return;
    const targets = new Set<THREE.Object3D>();
    const undo: (() => void)[] = [];
    for (const root of objects) {
      for (let p: THREE.Object3D | null = root; p && p !== this.scene; p = p.parent) {
        if (!p.visible) {
          const obj = p;
          obj.visible = true;
          undo.push(() => { obj.visible = false; });
        }
      }
      root.traverse((o) => {
        if (o.userData?.noPrewarm) return;
        targets.add(o);
        const m = o as THREE.Mesh;
        if (!o.visible) {
          o.visible = true;
          undo.push(() => { o.visible = false; });
        }
        if ((m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) && o.frustumCulled) {
          o.frustumCulled = false;
          undo.push(() => { o.frustumCulled = true; });
        }
        const im = o as THREE.InstancedMesh;
        if (im.isInstancedMesh && im.count === 0) {
          im.count = 1;
          undo.push(() => { im.count = 0; });
        }
        const geo = m.geometry;
        if (geo && geo.drawRange.count === 0 && (m.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints)) {
          const start = geo.drawRange.start;
          const avail = (geo.index ? geo.index.count : (geo.attributes.position?.count ?? 0)) - start;
          const step = m.isMesh ? 3 : 1;
          const next = avail >= step ? Math.min(avail - (avail % step), m.isMesh ? 6 : 1) : 0;
          if (next > 0) {
            geo.setDrawRange(start, next);
            undo.push(() => { geo.setDrawRange(start, 0); });
          }
        }
      });
    }
    const promises: Promise<unknown>[] = [];
    const own = Object.prototype.hasOwnProperty.call(r, '_renderObjectDirect');
    const previous = r._renderObjectDirect;
    const prevTarget = this.renderer.getRenderTarget();
    const prevAutoClear = this.renderer.autoClear;
    const undoShadows = holdShadows(this.scene);
    r._renderObjectDirect = function (this: R, object, material, scene, camera, lightsNode, group, clippingContext, passId) {
      if (!targets.has(object as THREE.Object3D)) return;
      const ro = this._objects!.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clippingContext, passId);
      ro.drawRange = (object as THREE.Mesh).geometry.drawRange;
      ro.group = group;
      this._nodes!.updateBefore(ro);
      this._geometries!.updateForRender(ro);
      this._nodes!.updateForRender(ro);
      this._bindings!.updateForRender(ro);
      this._pipelines!.getForRender(ro, promises);
      this._nodes!.updateAfter(ro);
    };
    setPostPrewarming(true);
    try {
      this.advanceNodeFrame();
      this.renderer.autoClear = false;
      this.renderer.setRenderTarget(sceneRT);
      this.renderer.render(this.scene, this.camera);
    } finally {
      setPostPrewarming(false);
      this.renderer.autoClear = prevAutoClear;
      this.renderer.setRenderTarget(prevTarget);
      undoShadows();
      if (own) r._renderObjectDirect = previous;
      else delete r._renderObjectDirect;
      for (let i = undo.length - 1; i >= 0; i--) undo[i]();
    }
    if (promises.length === 0) return;
    const settled = Promise.allSettled(promises);
    while (!this.links.check(RECORD_SLICE_MS)) await new Promise<void>((res) => setTimeout(res, 0));
    await settled;
  }

  /**
   * Draw what a waiting world ({@link fork}) will show first, unseen, after its {@link prewarm}: a triangle with each
   * pipeline its camera sees, a few at a time (`FirstDraws`), then `frames` whole frames as in play. The GPU finishes
   * each before the next is drawn, so the world on screen never waits long for its own. Resolves at once on a pipeline
   * that is on screen already. `onProgress`: how much of it is done, 0..1, by what it knows of so far.
   */
  async rehearse(opts: { pace: () => Promise<number>; frames?: number; onProgress?: (done: number) => void }): Promise<void> {
    const { pace, onProgress, frames = 2 } = opts;
    this.first = new FirstDraws(this.renderer);
    // (Each whole frame counts for as much as all the first draws.)
    const draw = () => this.renderInternal(0, undefined, PREWARM_FRAME, true);
    if (!(await this.drawFirst(pace, draw, (done) => onProgress?.(done / (1 + frames))))) return;
    this.post?.warmedUp();
    for (let i = 1; i <= frames; i++) {
      if (!(await this.unseen(pace, () => this.renderInternal(0, undefined, undefined, true)))) return;
      onProgress?.((1 + i) / (1 + frames));
    }
  }

  /**
   * After {@link rehearse}, for as long as the world still waits: a triangle with each pipeline that nothing in view
   * used, hidden objects' too with `includeHidden`. The world may go on screen at any time meanwhile.
   */
  async rehearseRest(opts: { pace: () => Promise<number>; includeHidden?: boolean }): Promise<void> {
    this.first?.nextRound();
    await this.drawFirst(opts.pace, () => {
      const restore = this.forcePrewarmState(!!opts.includeHidden);
      try {
        this.renderInternal(0, undefined, PREWARM_FRAME);
      } finally {
        restore();
      }
    });
  }

  /** Which pipelines have drawn, while this world waits. */
  private first: FirstDraws | null = null;

  /** `frame` again and again until every pipeline in it has drawn. False: the world was dropped, or is on screen. */
  private async drawFirst(pace: () => Promise<number>, frame: () => void, onProgress?: (done: number) => void): Promise<boolean> {
    for (let done = false; !done; ) {
      const went = await this.unseen(pace, (first) => {
        setPostPrewarming(true);
        try {
          done = first.frame(frame, this.alone);
        } finally {
          setPostPrewarming(false);
        }
      });
      if (!went) return false;
      onProgress?.(this.first!.progress);
    }
    return true;
  }

  /** Draw with `frame` in a turn of the pace, and wait for the GPU. False: the world was dropped, or is on screen. */
  private async unseen(pace: () => Promise<number>, frame: (first: FirstDraws) => void): Promise<boolean> {
    await pace();
    const { first } = this;
    if (this.disposed || !this.waiting || !first) return false;
    this.advanceNodeFrame();
    const t0 = performanceNow();
    frame(first);
    const cpuMs = performanceNow() - t0;
    const t = performanceNow();
    await gpuIdle(this.renderer);
    // Include synchronous CPU draw/compile time (WebGL first draws can block inside draw calls even when gpuIdle is quick).
    first.took(Math.max(cpuMs, performanceNow() - t));
    return true;
  }

  /**
   * The chain's scene pass renders once per node frame, and three only advances the node frame in its own rAF tick: a
   * prewarm frame in the same tick as the game's frame would draw nothing (and compile nothing).
   */
  private advanceNodeFrame(): void {
    (this.renderer as unknown as { _nodes?: { nodeFrame?: { update?(): void } } })._nodes?.nodeFrame?.update?.();
  }

  /** Objects the last {@link recordFrame} made ready, and those it came past and had no time for. */
  private recorded = { done: 0, left: 0 };

  /** What took the last {@link recordFrame} the longest, by the name of its material. */
  private longestBuild = 'none';

  /**
   * One frame of the real chain in which every object is prepared exactly as for drawing (nodes built, bindings and
   * geometry set up, `updateBefore` run — so shadow maps and passes nested in it are walked too) but not drawn, its
   * pipeline created through the backend's async path (promises pushed to `promises`). Uses the renderer's
   * per-object draw hook (three r186 `_renderObjectDirect`, the seam `compileAsync` swaps; this does its synchronous
   * preparation with an async pipeline). Falls back to a normal frame on a renderer without it. With `pieces`, a shader
   * whose time is up goes on where it stopped in the next frame.
   */
  private recordFrame(promises: Promise<unknown>[], budgetMs = Infinity, settled: WeakSet<object> | null = null, pieces: BuildPieces | null = null): boolean {
    type Handle = (...a: unknown[]) => void;
    interface R {
      _renderObjectDirect?: Handle;
      _currentRenderContext: unknown;
      _objects: { get(...a: unknown[]): { drawRange: unknown; group: unknown } };
      _nodes: { updateBefore(ro: unknown): void; updateForRender(ro: unknown): void; updateAfter(ro: unknown): void };
      _geometries: { updateForRender(ro: unknown): void };
      _bindings: { updateForRender(ro: unknown): void };
      _pipelines: { getForRender(ro: unknown, promises: Promise<unknown>[] | null): unknown };
    }
    const r = this.renderer as unknown as R;
    if (typeof r._renderObjectDirect !== 'function' || !r._objects || !r._pipelines || !r._nodes) {
      // Not the renderer this was written against: fall back to a normal (synchronous) frame.
      this.advanceNodeFrame();
      this.renderInternal(0);
      return true;
    }
    // 6.10.1: a time budget per record frame. Past it, the rest of the frame's objects are skipped (nothing is drawn
    // anyway) and the caller records again after a yield: objects already prepared are cache hits, so each frame
    // builds the next ones. At least one object is prepared per frame, so it always makes progress. Unbounded, one
    // record frame built the whole post chain, the shadow passes and a share of the materials in a single 7–8.6 s task
    // on a Quadro P1000 (tier change trace, docs/tier-freeze-trace).
    const start = performanceNow();
    const deadline = start + budgetMs;
    // Objects finished, not objects begun: a pass is an object too, and is begun before anything in it. Counting that one
    // let the time run out on the way through what is ready already, and then nothing new was prepared, in any frame.
    let completed = 0;
    let skipped = false;
    this.longestBuild = 'none';
    const recorded = (this.recorded = { done: 0, left: 0 });
    // Every ms goes to the object it was spent on: one whose shadows are drawn on the way to it isn't timed with them,
    // and they aren't timed with what it did before. `none`: getting past what is ready.
    const none = { name: 'going over what is ready', ms: 0 };
    let current = none, longest = 0, since = start;
    const spend = (): void => {
      const now = performanceNow();
      current.ms += now - since;
      since = now;
      if (current.ms <= longest) return;
      longest = current.ms;
      this.longestBuild = current.name;
    };
    const more = (): boolean => performanceNow() < deadline;
    const remaining = (): number => deadline - performanceNow();
    const record: Handle = function (this: R, object, material, scene, camera, lightsNode, group, clippingContext, passId) {
      if (skipped || (completed > 0 && performanceNow() > deadline)) {
        skipped = true;
        recorded.left++;
        return;
      }
      const ro = this._objects.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clippingContext, passId);
      if (settled?.has(ro)) return;
      spend();
      const outer = current;
      current = { name: (material as THREE.Material).name || (object as THREE.Object3D).name || (material as THREE.Material).type, ms: 0 };
      try {
        ro.drawRange = (object as THREE.Mesh).geometry.drawRange;
        ro.group = group;
        if (pieces && !pieces.build(ro, more, remaining)) {
          skipped = true;
          recorded.left++;
          return;
        }
        const { name } = current;
        if (pieces) {
          spend();
          current = { name: `${name}: what is drawn on the way to it`, ms: 0 };
        }
        this._nodes.updateBefore(ro);
        if (skipped) return;
        if (pieces && completed > 0 && performanceNow() > deadline) {
          skipped = true;
          recorded.left++;
          return;
        }
        // What it reads goes up to the GPU here.
        spend();
        current = { name: `${name}: its pictures and buffers`, ms: 0 };
        this._geometries.updateForRender(ro);
        this._nodes.updateForRender(ro);
        this._bindings.updateForRender(ro);
        spend();
        current = { name: `${name}: its pipeline`, ms: 0 };
        this._pipelines.getForRender(ro, promises);
        this._nodes.updateAfter(ro);
        // Ready, and so is everything drawn on the way to it (a pass draws its scene from here, a lit object its shadows).
        if (!skipped) {
          settled?.add(ro);
          recorded.done++;
        }
        completed++;
      } finally {
        spend();
        current = outer;
      }
    };
    // Every `render()` sets `_handleObjectFunction = this._renderObjectDirect` (r186 `_renderScene`): shadow the
    // prototype method on the instance for this frame, so nested renders (passes, shadow maps) record too.
    const own = Object.prototype.hasOwnProperty.call(r, '_renderObjectDirect');
    const previous = r._renderObjectDirect;
    r._renderObjectDirect = record;
    const showAgain = holdCanvas(this.renderer);
    try {
      this.advanceNodeFrame();
      this.renderInternal(0);
    } finally {
      showAgain();
      if (own) r._renderObjectDirect = previous;
      else delete r._renderObjectDirect;
    }
    spend();
    return !skipped;
  }

  /**
   * Apply the prewarm overrides; returns the function that undoes them. With `slice`, only the first `batch + 1` of
   * `batches` shares of the renderable objects are shown (the rest hidden for this frame): record frames add the
   * scene's objects a share at a time. Lights are never hidden (a different light set is a different shader).
   */
  private forcePrewarmState(includeHidden: boolean, slice?: { batch: number; batches: number }): () => void {
    const undo: (() => void)[] = [this.instanceCuller.prewarm()];
    const scene = this.scene;
    const inScene = (o: THREE.Object3D) => {
      for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === scene) return true;
      return false;
    };
    for (const o of this.prewarmObjects) {
      if (inScene(o)) continue;
      const parent = o.parent;
      scene.add(o);
      undo.push(() => {
        if (parent) parent.add(o);
        else o.removeFromParent();
      });
    }
    const forced = new Set<THREE.Object3D>();
    for (const o of this.prewarmObjects) {
      o.traverse((c) => forced.add(c));
      for (let p = o.parent; p && p !== scene; p = p.parent) forced.add(p);
    }
    const visit = (o: THREE.Object3D) => {
      if (o.userData?.noPrewarm) return;
      // A hidden mesh whose model never came (a cast with no weapons, say) has nothing to compile.
      const g = (o as THREE.Mesh).geometry;
      if (!o.visible && g && !g.hasAttribute('position')) return;
      if (!o.visible && (includeHidden || forced.has(o))) {
        o.visible = true;
        undo.push(() => { o.visible = false; });
      }
      if (!o.visible) return;
      const m = o as THREE.Mesh;
      if ((m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) && o.frustumCulled) {
        o.frustumCulled = false;
        undo.push(() => { o.frustumCulled = true; });
      }
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh && im.count === 0) {
        im.count = 1;
        undo.push(() => { im.count = 0; });
      }
      // A hidden mesh revealed for prewarm with drawRange.count === 0 (e.g. Lightning) emits a WebGPU
      // zero-index-count draw warning. Temporarily draw a minimal primitive so the shader still compiles.
      const geo = m.geometry;
      if (geo && geo.drawRange.count === 0 && (m.isMesh || (o as THREE.Line).isLine || (o as THREE.Points).isPoints)) {
        const start = geo.drawRange.start;
        const avail = (geo.index ? geo.index.count : (geo.attributes.position?.count ?? 0)) - start;
        const step = m.isMesh ? 3 : 1;
        const next = avail >= step ? Math.min(avail - (avail % step), m.isMesh ? 6 : 1) : 0;
        if (next > 0) {
          geo.setDrawRange(start, next);
          undo.push(() => { geo.setDrawRange(start, 0); });
        } else {
          o.visible = false;
          undo.push(() => { o.visible = true; });
        }
      }
      for (const c of o.children) visit(c);
    };
    visit(scene);
    if (slice && slice.batches > 1 && slice.batch + 1 < slice.batches) {
      const renderables: THREE.Object3D[] = [];
      scene.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) renderables.push(o);
      });
      const show = Math.ceil((renderables.length * (slice.batch + 1)) / slice.batches);
      for (let i = show; i < renderables.length; i++) {
        const o = renderables[i];
        if (!o.visible) continue;
        o.visible = false;
        undo.push(() => { o.visible = true; });
      }
    }
    return () => { for (let i = undo.length - 1; i >= 0; i--) undo[i](); };
  }

  /** Synchronous internal render entry used only by `prewarm` / `startAsyncApply` / `recordFrame` / `rehearse`. */
  private renderInternal(dt: number, sunDir?: THREE.Vector3, extra?: Partial<PostFrame>, asInPlay = false): void {
    this.inInternalRender = true;
    this.asInPlay = asInPlay;
    // A waiting world's frame is never seen: the picture on the canvas stays the other world's.
    const showAgain = this.waiting ? holdCanvas(this.renderer) : null;
    try {
      this.inWorld(() => this.render(dt, sunDir, extra));
    } finally {
      showAgain?.();
      this.inInternalRender = this.asInPlay = false;
    }
  }

  /**
   * Render one frame. `sunDir` overrides the attached sky's sun (legacy signature); `extra` overrides any post input
   * (underwater amount, focus distance, weather …).
   */
  render(dt: number, sunDir?: THREE.Vector3, extra?: Partial<PostFrame>): void {
    // Lost or broken: nothing more to draw (one report, not one per frame).
    if (this.disposed || this.failedWhy || (this.waiting && !this.inInternalRender)) return;
    // While an async settings-change prewarm (or explicit prewarm) is running, hold the last clean frame on screen
    // instead of synchronously stalling the main thread on uncompiled pipelines.
    if ((this.applying || this.inPrewarm) && !this.inInternalRender) return;
    if (this.lag && !this.inInternalRender && this.lag.tooMuch(this.holdBehindMs)) return;
    if (this.dirty && this.post && this.hasPrewarmed && this.asyncApply && !this.inPrewarm && !this.inInternalRender) {
      void this.startAsyncApply();
      return;
    }
    // (A waiting world's frames are not frames of the game on screen.)
    if (!this.waiting) this.perf.renderBegin();
    const info = this.renderer.info.render;
    const d0 = info.drawCalls;
    const t0 = info.triangles;
    try {
      this.renderFrame(dt, sunDir, extra);
    } finally {
      // Snapshot this frame's counts now: three's own rAF tick resets `renderer.info` (`autoReset`), and whether it
      // runs before or after the game's tick is up to the browser — read later (the next frame's start, a HUD
      // refresh), `info` was often already 0 (6.5.0: "0 draws · 0.0k tris" in the benchmark and diagnostics).
      // Nothing resets it inside this synchronous call, so the delta is exactly this frame's (all passes).
      const d1 = info.drawCalls;
      const t1 = info.triangles;
      this.lastDraws = d1 >= d0 ? d1 - d0 : d1;
      this.lastTriangles = t1 >= t0 ? t1 - t0 : t1;
      if (!this.waiting) this.perf.renderEnd();
      if (!this.inInternalRender) this.lag?.frame();
      // The first game frames after a prewarm are still loading (see `prewarm`'s `settleFrames`): warm after them.
      if (this.warmSettleFrames > 0 && --this.warmSettleFrames === 0) this.perf.markWarm();
      if (this.clearHoldAfterNextRender) {
        this.clearHoldAfterNextRender = false;
        this.removeHoldFrame();
      }
    }
  }

  /** Wait until the graphics are done with what they were sent, where that is watched ({@link GamePipelineOptions.holdBehindMs}). */
  async graphicsCaughtUp(): Promise<void> {
    await this.lag?.caughtUp();
  }

  /** The longest the graphics were behind since this was last asked, ms; null where that isn't watched. */
  takeGraphicsWait(): number | null {
    return this.lag && Math.round(this.lag.takeMost());
  }

  private lastDraws = 0;
  /** Game frames left before the warm-up mark is set again (`prewarm`'s `settleFrames`). */
  private warmSettleFrames = 0;
  private lastTriangles = 0;

  private renderFrame(dt: number, sunDir?: THREE.Vector3, extra?: Partial<PostFrame>): void {
    if (this.resizeDue && !this.inInternalRender) {
      this.resizeDue = false;
      this.resize(this.sizeW || undefined, this.sizeH || undefined);
    }
    if (this.dirty || !this.post) {
      const t0 = performanceNow();
      const reasons = this.post ? this.dirtyReasons.slice() : ['initial'];
      this.rebuild();
      // A waiting world's initial post build runs behind the live one; don't attribute it as a live hitch.
      if (!this.waiting) this.perf.noteRebuild(reasons, performanceNow() - t0);
    }
    this.time += dt;
    const f = this.frame;
    const sky = this.sky;
    f.dt = dt;
    f.time = this.time;
    if (sky) {
      f.sunDir.copy(sky.sunDir);
      f.sunColor.copy(sky.sunColor);
      f.night = sky.night;
      f.horizonColor = sky.skyHorizon;
      f.zenithColor = sky.skyZenith;
      f.rain = sky.effectiveRain ?? sky.rain ?? 0;
      f.wind = sky.wind ?? 1;
      f.fogMul = sky.fogMul ?? 1;
      f.fogNightFloor = sky.fogNightFloor;
      f.horizonHaze = sky.horizonHaze;
      f.horizonHazeColor = sky.horizonHazeColor;
    }
    if (sunDir) f.sunDir.copy(sunDir);
    f.focus = this.dofFocus;
    const govOn = !!this.governor?.enabled && !this.inInternalRender;
    // The governor's steps take the reflections away, and give them back, within a quarter of a second: not in one frame.
    // (That is over before it times the new step.)
    if (!this.inInternalRender) {
      const share = govOn ? this.governor.budget.ssrScale : 1, by = Math.max(0, dt) * SSR_SHARE_PER_SEC;
      this.ssrShare += Math.max(-by, Math.min(by, share - this.ssrShare));
    }
    f.ssrStrength = govOn ? this.ssrStrength * this.ssrShare : this.ssrStrength;
    // (Without TAAU the canvas itself gets smaller, `resize`.)
    f.renderScale = govOn ? this.governor.budget.renderScale : undefined;
    f.motionBlurStrength = govOn ? this.motionBlurStrength * this.governor.budget.motionBlurScale : this.motionBlurStrength;
    f.godRaysStrength = this.godRaysStrength;
    f.godRaysSpread = this.godRaysSpread;
    f.nightLook = String(this.settings.nightLook ?? 'Purkinje');
    // `extra` holds for this frame only: written onto the persistent frame and put back after (until 6.7.0 it was
    // `Object.assign`ed and stuck — an `underwater` or `fireIntensity` passed once stayed on every later frame).
    this.overrides.apply(f, extra);
    // The prewarm and settings-apply frames draw every batch whole (their twins compile from `forcePrewarmState`).
    if (!this.inInternalRender || this.asInPlay) {
      this.instanceCuller.lodBias = govOn ? this.governor.budget.lodBias : 1;
      distantShadingUniforms.uDistantShadingBias.value = govOn ? this.governor.budget.distantShadingBias : 0;
      this.instanceCuller.begin(this.camera);
    }
    this._clusteredLights?.update(this.camera);
    if (!this.inInternalRender) this.gpuTimer?.begin('main');
    try {
      this.post!.update(f);
      this.post!.render();
    } catch (e) {
      this.fail(`Render frame error (${this.backendName}): ${(e as Error).stack ?? (e as Error).message ?? e}`, true);
      // Thrown as ever (a loop's tick stops on it); from now on `render` draws nothing, so it's the only one.
      throw e;
    } finally {
      this.instanceCuller.end();
      this.overrides.restore(f);
      if (!this.inInternalRender) {
        this.gpuTimer?.end();
        const now = performanceNow();
        const frameMs = this.lastRenderTs > 0 ? now - this.lastRenderTs : dt * 1000;
        this.lastRenderTs = now;
        this.gpuTimer?.poll();
        const gpuMs = this.gpuTimer?.enabled && this.gpuTimer.total > 0 ? this.gpuTimer.total : null;
        if (this.governor?.enabled) this.governor.sample({ gpuMs, frameMs });
        const local = sky?.cloudSystem?.formation;
        if (local && 'companions' in local && local.adaptive) local.budget.sample(frameMs, gpuMs);
      }
    }
  }

  /** Draw calls and triangles of the last {@link render} (all passes), whenever it is read. */
  get stats(): { draws: number; triangles: number } {
    return { draws: this.lastDraws, triangles: this.lastTriangles };
  }

  /** The current post graph's named nodes (for inspection / advanced tweaking). */
  get postNodes(): Record<string, unknown> {
    return this.post?.nodes ?? {};
  }

  dispose(): void {
    // A world still waiting goes alone: the renderer is another's.
    if (this.waiting) return void this.retire();
    if (this.disposed) return;
    this.disposed = true;
    this.applyGen++;
    this.applying = false;
    this.clearHoldAfterNextRender = false;
    this.removeHoldFrame();
    this.applyOverlayEl?.remove();
    this.applyOverlayEl = null;
    this.unbindResize();
    this.detachShaderMonitor();
    this.disposeEffects();
    this.post?.dispose();
    this.post = null;
    this.renderer.domElement.remove();
    this.perf.detach();
    this.instanceCuller.dispose();
    this.releasing = releaseGpuRenderer(this.renderer);
  }

  /** Mark the post chain for a rebuild on the next frame, remembering why (reported by {@link perf}). */
  private markDirty(reason: string): void {
    this.dirty = true;
    if (this.dirtyReasons.length < 8 && !this.dirtyReasons.includes(reason)) this.dirtyReasons.push(reason);
  }

  private rebuild(): void {
    this.dirtyReasons.length = 0;
    this.disposeEffects();
    this.post?.dispose();
    const hide = [...(this.sky?.volHide ?? []), ...this.volHideExtra];
    this.post = buildPost(this.world, this.renderer, this.scene, this.camera, this.settings, hide, null, this.sky?.cloudSystem ?? null, this.deps, this.output, this.lateLayer);
    this.applyEffects(this.post);
    this.applyBloomStrength();
    this.dirty = false;
  }

  /** Step-by-step post-chain rebuild for a paced waiting world (`prewarm({ pace })`). */
  private async rebuildInSteps(yieldNow: (done?: string) => Promise<void>): Promise<void> {
    this.dirtyReasons.length = 0;
    this.disposeEffects();
    this.post?.dispose();
    this.post = null;
    const hide = [...(this.sky?.volHide ?? []), ...this.volHideExtra];
    const gen = this.inWorld(() => buildPostSteps(this.world, this.renderer, this.scene, this.camera, this.settings, hide, null, this.sky?.cloudSystem ?? null, this.deps, this.output, this.lateLayer));
    let step = this.inWorld(() => gen.next());
    while (!step.done) {
      if (this.disposed) {
        gen.return(undefined as never);
        return;
      }
      await yieldNow(step.value);
      if (this.disposed) {
        gen.return(undefined as never);
        return;
      }
      step = this.inWorld(() => gen.next());
    }
    this.post = step.value;
    await yieldNow('post: effects');
    if (this.disposed) {
      this.post.dispose();
      this.post = null;
      return;
    }
    this.inWorld(() => {
      this.applyEffects(this.post!);
      this.applyBloomStrength();
    });
    this.dirty = false;
  }

  /** Energy-conserving bloom mix = 0.3 × `bloomStrength` (0.4 → 0.12; Render Lab's own default is 0.06). */
  private applyBloomStrength(): void {
    const eb = (this.post?.nodes as { energyBloom?: { strength: { value: number }; threshold: { value: number } } | null } | undefined)?.energyBloom;
    if (!eb) return;
    if (this.output.bloomThreshold) {
      eb.strength.value = Math.max(0, this.bloomStrength);
      eb.threshold.value = this.bloomThresholdValue;
    } else eb.strength.value = 0.3 * Math.max(0, this.bloomStrength);
  }

  private applyEffects(post: Post): void {
    if (this.effects.size === 0) return;
    const owned = this.effectOwned;
    const own = <T extends { dispose(): void }>(x: T): T => { owned.push(x); return x; };
    const srgb = this.renderer.outputColorSpace === THREE.SRGBColorSpace;
    const ctx: PostEffectContext = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      settings: this.settings,
      isWebGPU: this.isWebGPU,
      sceneColor: post.scenePass.getTextureNode('output'),
      toTexture: (node) => {
        if (node?.isTextureNode) return node;
        if (typeof node?.getTextureNode === 'function') return node.getTextureNode();
        return own(convertToTexture(node) as unknown as { dispose(): void }) as PostNode;
      },
      toLinear: (rgb) => (srgb ? sRGBTransferEOTF(rgb) : rgb),
      toDisplay: (rgb) => (srgb ? sRGBTransferOETF(rgb) : rgb),
      own,
    };
    post.pipeline.outputNode = this.effects.apply(post.pipeline.outputNode, ctx);
    post.pipeline.needsUpdate = true;
  }

  private disposeEffects(): void {
    const owned = this.effectOwned;
    if (owned.length === 0) return;
    this.effectOwned = [];
    dropRenderObjects(this.renderer, owned);
    for (const o of owned) o.dispose();
  }

  private applyRendererSettings(): void {
    // The renderer's settings are the world's on screen; a waiting one applies its own when it gets there.
    if (this.waiting) return;
    const r = this.renderer;
    const s = this.settings;
    r.toneMapping = TONE[String(s.toneMap)] ?? THREE.AgXToneMapping;
    r.toneMappingExposure = Number(s.exposure ?? 1);
    const shadows = String(s.shadows);
    r.shadowMap.enabled = shadows !== 'off' && shadows !== 'virtual (paged)';
    const type = shadows === 'hard' ? THREE.BasicShadowMap : shadows === 'VSM' ? THREE.VSMShadowMap : THREE.PCFShadowMap;
    if (r.shadowMap.type !== type) {
      r.shadowMap.type = type;
      // Node renderers cache shadow sampling per render object: drop them so the new filter compiles in.
      const all = (r as unknown as { _objects?: { _renderObjects?: Set<{ dispose(): void }> } })._objects?._renderObjects;
      if (all) for (const ro of [...all]) ro.dispose();
    }
  }
}
