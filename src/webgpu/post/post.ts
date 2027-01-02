/**
 * Post-processing on WebGPURenderer: a RenderPipeline fed by one scene pass with multiple render targets (colour,
 * depth, and when an effect needs them view normals, velocity and per-surface reflectivity), rebuilt when a
 * setting that changes the chain flips.
 *
 * The chain, in order: scene → SSR → GTAO → HDR clamp → height fog and volumetric light → god rays → TAA → motion blur → depth of
 * field → bloom → tone mapping and output → grade and lens → SMAA / FXAA (→ the depth view). three's nodes where
 * they exist (GTAO, TRAA, DoF, threshold bloom, SMAA, FXAA, and SSR as the "three.js" quality); our own refined SSR
 * (ssr.ts), fog, god rays, motion blur, grade, lens, depth view, volumetric light (volumetric.ts) and
 * energy-conserving bloom in TSL.
 */
import { warming } from '../core/warming';
import * as THREE from 'three/webgpu';
import {
  abs, clamp, context, convertToTexture, cos, dFdx, dFdy, dot, exp, Fn, float, floor, fract, getViewPosition, If, int, length, log2, Loop, max, min, mix, mrt, normalView, normalize,
  output, pass, perspectiveDepthToViewZ, pow, renderOutput, screenCoordinate, screenUV, select, sin, smoothstep, step, texture, uniform, uv, vec2, vec3, vec4, velocity,
} from 'three/tsl';
import { fxNoise } from '../core/shaderfx';
import { ao } from 'three/examples/jsm/tsl/display/GTAONode.js';
import { ssr } from 'three/examples/jsm/tsl/display/SSRNode.js';
import { traa } from 'three/examples/jsm/tsl/display/TRAANode.js';
import { dof } from 'three/examples/jsm/tsl/display/DepthOfFieldNode.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { smaa } from 'three/examples/jsm/tsl/display/SMAANode.js';
import { InlineSmaaNode } from './smaaInline';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import type { Settings } from '../core/features';
import { EnergyBloomNode } from './bloom';
import { holdShadows, NO_SHADOW_HOLD, NO_DEPTH, TRANSMISSIVE, type WorldQuery } from '../core/world';
import { advanceBlueNoise } from '../core/bluenoise';
import { dfgApprox, RefinedSSRNode, type SSRDebug } from './ssr';
import type { TopDownFallback } from './topdown';
import { clearSkyTexture } from './clearSky';
import { LateLayerPassNode, type LateLayer } from './lateLayer';
import { VolShadow, VolumetricLightNode, volumetricFull, type VolUniforms } from './volumetric';
import { CLOUD_BASE, CLOUD_SKY_DEPTH, compositeCloudLayers, VolumetricCloudsNode, type CloudSystem } from '../sky/clouds';
import { campfireSmokeMarch, FroxelFogNode, type FroxelUniforms, type TerrainShadowMap } from '../sky/froxels';
import { FormationNode } from '../sky/formation';
import { FarFogNode } from '../sky/farFog';
import { TERRAIN_HALF, TERRAIN_SIZE } from '../terrain/terrainLod';
import { RestirDiNode, type ExtraLights } from '../lighting/advancedLights';
import { GI_BOUNCE_GAIN, ScreenSpaceGiNode, SurfaceAlbedoNode, type GiSystem } from '../lighting/gi';
import { buildBatchHDebugNode, SoftwareVrsNode, type PathTracePostInputs, type VrsPostInputs } from './vrs';
import {
  applyColourSpaceAndWb, buildTaaRejectionView, CinematicDofNode, Fsr1Node, kelvinWhiteBalanceGain, LocalTonemapNode, TaauNode,
} from './cameraOptics';
import { dither8Bit } from './dither';
import { hdrExpandNode, hdrExposureViewNode, hdrGainNode, type PostHdrOptions } from './hdrOutput';
import type { Fluid3DSystem } from '../water/fluid3d';
import type { VirtualShadowMap } from '../lighting/virtualShadowMaps';
import type { OcclusionCuller } from '../core/occlusion';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** What the per-frame uniforms are set from. */

import { installPrePassSlim } from './prePassSlim';
import { MoverVelocity, sceneVelocityOutput } from './velocity';
import { liftOf } from '../../world/worldLift';
export { keepSceneVelocity } from './velocity';

export interface PostFrame {
  dt: number;
  time: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  night: number;
  rain: number;
  /** Distance the depth of field focuses at (the orbit target's). */
  focus: number;
  /** 0 above water … 1 fully submerged beneath the lake surface. */
  underwater?: number;
  /** Camera submersion depth beneath the live wave surface, m (0 when above water). */
  underwaterDepth?: number;
  /** Atmosphere-derived horizon & zenith sky colours (E1). */
  horizonColor?: THREE.Color;
  zenithColor?: THREE.Color;
  /** Weather & Batch E live scalars. */
  snow?: number;
  wind?: number;
  fogMul?: number;
  /** How bright the post fog stays at night, of its colour by day (default 0.04). */
  fogNightFloor?: number;
  /** How thick the mist over the horizon is, 0..1. Drawn only with the setting `horizonHaze` on (off by default). */
  horizonHaze?: number;
  /** The mist's colour, linear (default: the post fog's). */
  horizonHazeColor?: THREE.Color | null;
  fireIntensity?: number;
  smokeOn?: boolean;
  smokeMoment?: boolean;
  terrainShadowsOn?: boolean;
  froxelPhase?: string;
  nightLook?: string;
  /** G4 screen-space Burley SSS mean free path & bust centre. */
  sssMfp?: number;
  bustWorldPos?: THREE.Vector3;
  /** Runtime intensity of SSR (0..1; default 1). Fades the compiled effect without rebuilding the chain. */
  ssrStrength?: number;
  /** Runtime intensity of motion blur (0..1; default 1). Fades the compiled effect without rebuilding the chain. */
  motionBlurStrength?: number;
  /** TAAU only: how large the scene is drawn before it is brought up to the canvas (default: the `renderScale` setting). */
  renderScale?: number;
  /** Scale on the god rays (default 1; uniform only, no rebuild). */
  godRaysStrength?: number;
  /** Falloff of the god rays' source round the sun (default 28; lower: cloud gaps further from the sun cast shafts). */
  godRaysSpread?: number;
  /** v1.0.0 Interactive Before/After Split-Screen Wipe (`enabled`, normalized divider `x ∈ [0..1]`). */
  splitWipe?: boolean;
  splitX?: number;
}

export interface Post {
  pipeline: THREE.RenderPipeline;
  /** The scene pass and the effects' nodes (for poking from the console). */
  scenePass: ReturnType<typeof pass>;
  nodes: Record<string, unknown>;
  update(f: PostFrame): void;
  render(): void;
  /** Every pass has drawn in full already: its first live frames need not (`GamePipeline.rehearse`). */
  warmedUp(): void;
  dispose(): void;
}

/**
 * How a game replaces the chain's output stage (`GamePipeline` options `toneMapNode` / `bloomThreshold`).
 * - `toneMap`: a custom tone curve and grade. It gets the linear HDR image (vec4; the renderer's exposure is NOT applied,
 *   the node carries its own) and returns display-linear RGB in [0, 1] (vec4); the output colour-space transfer follows.
 *   It replaces the renderer's `toneMapping` in the output pass on every tier, so materials never tone-map.
 * - `bloomThreshold`: the energy bloom with a soft threshold, a firefly cap and an additive composite (the
 *   `EnergyBloomNode` `threshold` mode) instead of the threshold-free energy-conserving mix.
 */
export interface PostOutputOptions {
  toneMap?: ((hdr: any) => any) | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  bloomThreshold?: boolean;
  /**
   * Lights worked out once for the whole picture, at half size, instead of in every material: given the normals
   * pre-pass's depth and normals and the camera, `vec4(light, shine)`. The light falls on the surface's colour, guessed
   * from the picture; the shine is added as it is. Not on a tier without that pre-pass, nor when it returns null.
   */
  deferredLight?: ((depthTex: any, normalTex: any, uProjInv: any, uCamWorld: any, uCamPos: any) => DeferredLight | null) | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  /**
   * What moves by itself in the scene (vehicles, their riders), asked for on every frame with motion blur in it. Given
   * these, nothing else in the scene writes its motion: motion blur works the camera's out from the depth, and draws
   * only these once more, for theirs. While the blur's strength is 0 neither happens, and it costs nothing. Without it
   * the whole scene writes its motion on every frame. (With TAA or TAAU it always does: they need it.)
   */
  movers?: (() => readonly THREE.Object3D[]) | null;
  /** What of the movers is left out all the same (`InstanceCuller.spare`). */
  spareMover?: (object: THREE.Object3D) => boolean;
  /** Triangular-PDF 8-bit dithering after tone mapping/output to remove banding in dark skies (default true, all tiers). */
  skyDither?: boolean;
  /**
   * Copy `prePass`'s depth into `scenePass`'s own depth texture and disable `scenePass.autoClearDepth` (with
   * `context({ invariant: true })` on both passes) when `prePass` runs, `aa !== 'MSAA 4×'`, and `view === 'final'`.
   * Default `true`; `?depthOnce=0` disables it at runtime for A/B timing and visual checks.
   */
  depthOnce?: boolean;
  /** Optional HDR headroom transport in alpha (`docs/roadmap/hdr-on-screen.md`). Absent = exact SDR graph. */
  hdr?: PostHdrOptions | null;
  /**
   * For a lens that is half in the water: a uniform `vec3` (a, b, c), and the picture is under water where
   * `a·u + b·v + c < 0` (`screenUV`, v runs down). `PostFrame.underwater` still says how much. Left out, the whole
   * picture is, and the shaders are the ones without it (`WaterOnLens.line`).
   */
  waterline?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  /**
   * With `waterline`: what the water itself is like, a uniform `vec4`: rgb times the colour of its haze, w how much
   * thicker it is. 1, 1, 1, 1 is a clear lagoon (`WaterOnLens.kind`).
   */
  waterKind?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** {@link PostOutputOptions.deferredLight}'s light, `vec4(light, shine)`. */
export interface DeferredLight {
  light: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  /**
   * What white looks like in the scene's own light, its brightest channel 1 (a uniform; left out: white). Without it a
   * green tree under a blue night sky shows grey in a white beam.
   */
  white?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** The settings that change which passes are in the chain (anything else is a uniform). */
export const CHAIN_KEYS = ['shadows', 'aa', 'ao', 'quarterAo', 'giMode', 'ssr', 'ssrQuality', 'dof', 'localTonemap', 'upscaler', 'pathTraceRef', 'bloom', 'clouds', 'fog', 'froxelFog', 'farFog', 'volumetric', 'volQuality', 'godrays', 'contactShadows', 'festoonLights', 'areaLights', 'sssMode', 'nightLook', 'motionBlur', 'grade', 'lens', 'horizonHaze', 'mobileBandwidth', 'softwareVrs', 'occlusion', 'view'];

const GRADES: Record<string, { lift: number[]; gamma: number[]; gain: number[]; sat: number; contrast: number }> = {
  off: { lift: [0, 0, 0], gamma: [1, 1, 1], gain: [1, 1, 1], sat: 1, contrast: 1 },
  warm: { lift: [0.02, 0.01, 0.0], gamma: [1.02, 1.0, 0.96], gain: [1.04, 1.0, 0.93], sat: 1.08, contrast: 1.05 },
  cool: { lift: [0.0, 0.01, 0.03], gamma: [0.97, 1.0, 1.04], gain: [0.94, 1.0, 1.06], sat: 0.95, contrast: 1.06 },
  cinematic: { lift: [0.0, 0.02, 0.04], gamma: [1.0, 1.0, 0.98], gain: [1.06, 1.0, 0.9], sat: 1.12, contrast: 1.12 },
  bleach: { lift: [0.02, 0.02, 0.02], gamma: [1, 1, 1], gain: [1, 1, 1], sat: 0.45, contrast: 1.25 },
  // 6.14: a phone-camera look: AgX mutes bright saturated colour (sunsets), this puts it back.
  vivid: { lift: [0.0, 0.0, 0.01], gamma: [1.0, 1.0, 1.0], gain: [1.03, 1.0, 0.98], sat: 1.4, contrast: 1.12 },
};

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** A per-pixel hash in [0, 1). */
const hash = (p: N): N => fract(sin(dot(p, vec2(12.9898, 78.233))).mul(43758.5453));

/**
 * The sky's sun disc is thousands of times brighter than anything else and can overflow half float to inf, and one
 * NaN pixel can spread through any blur after it. Clamp first (inf -> 6e4, so a later rescale can't make inf * 0 =
 * NaN) and reject NaN with plain comparisons, which no compiler may optimise away (as v0.4.1 learned of isnan()).
 * Then cap the brightest channel at `cap`, keeping the hue, so bloom and god rays spread a glow rather than a
 * white-out. Energy-conserving bloom needs the real range (a lamp must be far brighter than a wall to glow at 5%),
 * so it gets a much higher cap.
 */
function finite(c: N, cap: number): N {
  // Materialize RGB before indexing components. Tint rejects nested WGSL swizzles like texel.xyz.x.
  const v = c.rgb.toVar();
  const t = v.r.add(v.g).add(v.b);
  const ok = t.greaterThanEqual(0).and(t.lessThan(1.0e30));
  const rgb: N = (select(ok, clamp(v, 0, 6.0e4), select(t.greaterThan(0), vec3(cap), vec3(0))) as N).toVar();
  const m = max(max(rgb.r, rgb.g), rgb.b);
  // Opaque: the scene pass's alpha is below 1 where transparent surfaces drew, and the page would show through.
  return vec4(select(m.greaterThan(cap), rgb.mul(float(cap).div(m)), rgb) as N, 1);
}

/**
 * Half-resolution 2-pass separable depth+normal-aware bilateral denoiser for GTAO.
 * Replaces three's inline full-resolution 16-tap Poisson DenoiseNode (48 full-res texture fetches/px) with
 * 5 horizontal + 5 vertical taps at W/2×H/2 (~19× fewer fetches, eliminating the iGPU AO cliff).
 */
const postQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
let noLights: THREE.Lighting | null = null;
/** The lighting of a pass that draws no light: one for all, as three keeps a scene's shaders by it. */
function unlit(): THREE.Lighting {
  noLights ??= Object.assign(new THREE.Lighting(), { enabled: false });
  return noLights;
}

let postState = undefined as unknown as THREE.RendererUtils.RendererState;
/**
 * While `GamePipeline.prewarm` renders: passes that skip their draw when idle (god rays with the sun off-screen)
 * draw anyway, so their pipelines compile behind the loading screen, not the first time the sun comes into view
 * (6.5.0: a 1-pipeline compile after warm-up when Curbside's chase camera first looked at the sun).
 * Set by `GamePipeline.prewarm` around its frames.
 */
export function setPostPrewarming(on: boolean): void {
  warming.on = on;
}

/** Names a texture copy's target (`convertToTexture`), so profilers (`scripts/post-pass-probe.mjs`) can say which pass is which. */
function named<T>(node: T, name: string): T {
  const rt = (node as { renderTarget?: THREE.RenderTarget }).renderTarget;
  if (rt) rt.texture.name = name;
  return node;
}

/**
 * 6.21.0: an immediate-mode GPU (NVIDIA, AMD, Intel, by the WebGPU adapter's vendor). There a full-screen copy pass need
 * not clear its target first: its quad writes every pixel, and the clear was ~0.14 ms of a 1280×720 half-float target
 * on a P1000. On a tile-based GPU (Apple, Arm, Qualcomm, Imagination) a clear is free and loading the old contents is
 * not, so passes keep clearing there, and wherever the adapter is unknown (WebGL 2).
 */
export function immediateModeGpu(renderer: THREE.Renderer): boolean {
  const info = (renderer.backend as unknown as { device?: { adapterInfo?: { vendor?: string } } | null }).device?.adapterInfo;
  return /^(nvidia|amd|ati|intel)$/i.test(info?.vendor ?? '');
}

/** A texture copy (`convertToTexture`) whose pass draws without clearing its target first. */
function withoutClear<T>(node: T): T {
  const q = (node as { _quadMesh?: THREE.QuadMesh })._quadMesh;
  if (!q) return node;
  q.render = (renderer: THREE.Renderer) => {
    // three's RTT pass resets the renderer's state (autoClear on) before this and restores it after.
    renderer.autoClear = false;
    THREE.QuadMesh.prototype.render.call(q, renderer);
  };
  return node;
}

/** {@link PostOutputOptions.deferredLight}, drawn at half the picture's size each frame. */
class HalfResLightNode extends THREE.Node {
  static get type(): string { return 'HalfResLightNode'; }
  private readonly rt: THREE.RenderTarget;
  private readonly mat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;
  private built = false;

  constructor(private readonly light: N) {
    super('vec4');
    this.rt = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.name = 'deferred-headlights-half';
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    postState = THREE.RendererUtils.resetRendererState(renderer, postState);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * 0.5));
    const h = Math.max(1, Math.round(this.size.y * 0.5));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      this.rt.setSize(w, h);
    }
    renderer.autoClear = false;
    postQuad.material = this.mat;
    renderer.setRenderTarget(this.rt);
    postQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, postState);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) {
      this.built = true;
      this.mat.contextNode = context((builder as N).getSharedContext());
      this.mat.fragmentNode = this.light;
      this.mat.needsUpdate = true;
    }
    return texture(this.rt.texture, screenUV);
  }

  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
  }
}

class BilateralAoNode extends THREE.Node {
  static get type(): string { return 'BilateralAoNode'; }
  private readonly rtDN: THREE.RenderTarget | null;
  private readonly rtH: THREE.RenderTarget;
  private readonly rtV: THREE.RenderTarget;
  private readonly matDN: THREE.NodeMaterial | null;
  private readonly matH = new THREE.NodeMaterial();
  private readonly matV = new THREE.NodeMaterial();
  private readonly texel = uniform(new THREE.Vector2(1, 1));
  private readonly qSize = uniform(new THREE.Vector2(1, 1));
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;
  private built = false;

  constructor(
    private readonly aoTex: N,
    private readonly depthTex: N,
    private readonly normalTex: N,
    private readonly uProjInv: N,
    private readonly uNear: N,
    private readonly uFar: N,
    private readonly uCamWorld: N,
    private readonly uUnderWater: N,
    private readonly waterY: number,
    private readonly quarter = false,
  ) {
    super('vec4');
    const makeRt = (name: string, nearest = false) => {
      const r = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
      r.texture.minFilter = r.texture.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter;
      r.texture.generateMipmaps = false;
      r.texture.name = name;
      return r;
    };
    if (quarter) {
      this.rtDN = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      this.rtDN.texture.minFilter = this.rtDN.texture.magFilter = THREE.NearestFilter;
      this.rtDN.texture.generateMipmaps = false;
      this.rtDN.texture.name = 'AO quarter depth+normal';
      this.matDN = new THREE.NodeMaterial();
    } else {
      this.rtDN = null;
      this.matDN = null;
    }
    this.rtH = makeRt('AO denoise H', quarter);
    this.rtV = makeRt('AO denoise V', quarter);
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer as THREE.Renderer;
    postState = THREE.RendererUtils.resetRendererState(renderer, postState);
    renderer.getDrawingBufferSize(this.size);
    const scale = this.quarter ? 0.25 : 0.5;
    const w = Math.max(1, Math.round(this.size.x * scale));
    const h = Math.max(1, Math.round(this.size.y * scale));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      if (this.rtDN) this.rtDN.setSize(w, h);
      this.rtH.setSize(w, h);
      this.rtV.setSize(w, h);
    }
    this.texel.value.set(1 / w, 1 / h);
    this.qSize.value.set(w, h);
    renderer.autoClear = false;
    if (this.rtDN && this.matDN) {
      postQuad.material = this.matDN;
      renderer.setRenderTarget(this.rtDN);
      postQuad.render(renderer);
    }
    postQuad.material = this.matH;
    renderer.setRenderTarget(this.rtH);
    postQuad.render(renderer);
    postQuad.material = this.matV;
    renderer.setRenderTarget(this.rtV);
    postQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, postState);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) {
      this.built = true;
      const shared = context((builder as N).getSharedContext());
      if (this.quarter && this.rtDN && this.matDN) {
        const dnTex = texture(this.rtDN.texture);
        // Downsample full-res depth+normal once to 1/4 res, picking the nearest valid sample of a 2×2 tap pattern
        // so thin poles, cars, and people keep their foreground depth and matching normal instead of dropping out.
        this.matDN.contextNode = shared;
        this.matDN.fragmentNode = Fn(() => {
          const p0 = screenUV.toVar();
          const off = this.texel.mul(0.25).toVar();
          const bestD = float(1.0).toVar();
          const bestN = vec3(0.0, 0.0, 0.0).toVar();
          for (const [ox, oy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
            const p = clamp(p0.add(vec2(off.x.mul(ox), off.y.mul(oy))), 0.001, 0.999);
            const d = this.depthTex.sample(p).r;
            const n = this.normalTex.sample(p).level(float(0)).rgb;
            const take = d.lessThan(bestD);
            bestD.assign(select(take, d, bestD));
            bestN.assign(select(take, n, bestN));
          }
          const isSky = bestD.greaterThanEqual(0.9995).or(dot(bestN, bestN).lessThan(0.01));
          const zNeg = perspectiveDepthToViewZ(select(bestD.greaterThanEqual(1.0), float(0.9999), bestD), this.uNear, this.uFar).negate();
          return vec4(select(isSky, vec3(0.0), bestN), select(isSky, float(65000.0), clamp(zNeg, 0.0, 65000.0)));
        })();
        this.matDN.needsUpdate = true;

        const makeQuarterPass = (srcTex: N, dx: number, dy: number) => Fn(() => {
          const p0 = screenUV.toVar();
          const dn0 = dnTex.sample(p0).level(float(0)).toVar();
          const n0 = dn0.rgb;
          const zNeg0 = dn0.a;
          const rawC0 = srcTex.sample(p0).level(float(0)).r;
          const c0 = select(rawC0.equal(rawC0), clamp(rawC0, 0.0, 1.0), float(1.0)).toVar();
          const sum = c0.mul(0.28).toVar();
          const wSum = float(0.28).toVar();
          const stepUv = vec2(this.texel.x.mul(dx), this.texel.y.mul(dy)).toVar();
          const valid = zNeg0.lessThan(60.0).and(dot(n0, n0).greaterThanEqual(0.01));
          If(valid, () => {
            for (const [k, gw] of [[-2, 0.12], [-1, 0.24], [1, 0.24], [2, 0.12]] as const) {
              const p = clamp(p0.add(stepUv.mul(k)), 0.001, 0.999);
              const rawS = srcTex.sample(p).level(float(0)).r;
              const s = select(rawS.equal(rawS), clamp(rawS, 0.0, 1.0), float(1.0));
              const dn = dnTex.sample(p).level(float(0));
              const zNeg = dn.a;
              const n = dn.rgb;
              const dz = abs(zNeg.sub(zNeg0)).div(max(zNeg0.mul(0.06), 0.12));
              const wD = exp(dz.mul(dz).negate());
              const wN = pow(max(dot(n0, n), 0.0), 4.0);
              const w = float(gw).mul(wD).mul(wN).mul(step(zNeg, float(60000.0)));
              sum.addAssign(s.mul(w));
              wSum.addAssign(w);
            }
          });
          const rawOut = clamp(sum.div(max(wSum, 1e-4)), 0.18, 1.0);
          const distFade = smoothstep(30.0, 60.0, zNeg0);
          // Lakebed guard using the quarter-res depth+normal without touching full-res buffers during denoise.
          const vp0 = getViewPosition(p0, float(0.5), this.uProjInv).toVar();
          const scaleZ = zNeg0.div(max(vp0.z.negate(), 1e-4));
          const wp0 = this.uCamWorld.mul(vec4(vp0.mul(scaleZ), 1.0)).xyz;
          const underLakeMask = float(1.0).sub(smoothstep(float(this.waterY).sub(0.08), float(this.waterY).add(0.10), wp0.y))
            .mul(float(1.0).sub(this.uUnderWater));
          const fadedOut = mix(rawOut, float(1.0), max(distFade, underLakeMask));
          const aoOut = select(zNeg0.greaterThanEqual(60000.0).or(dot(n0, n0).lessThan(0.01)), float(1.0), fadedOut);
          return vec4(aoOut, aoOut, aoOut, 1.0);
        });
        this.matH.contextNode = shared;
        this.matH.fragmentNode = makeQuarterPass(this.aoTex, 1, 0)();
        this.matH.needsUpdate = true;
        this.matV.contextNode = shared;
        this.matV.fragmentNode = makeQuarterPass(texture(this.rtH.texture), 0, 1)();
        this.matV.needsUpdate = true;
      } else {
        const makePass = (srcTex: N, dx: number, dy: number) => Fn(() => {
          const p0 = screenUV.toVar();
          const d0 = this.depthTex.sample(p0).r.toVar();
          const rawC0 = srcTex.sample(p0).level(float(0)).r;
          // Guard against NaN from Three's GTAONode unclamped acos(cosHorizons) at grazing/distant depths!
          const c0 = select(rawC0.equal(rawC0), clamp(rawC0, 0.0, 1.0), float(1.0)).toVar();
          const n0 = this.normalTex.sample(p0).level(float(0)).rgb.toVar();
          const vp0 = getViewPosition(p0, select(d0.greaterThanEqual(1), float(0.9999), d0), this.uProjInv).toVar();
          const z0 = vp0.z.toVar();
          const sum = c0.mul(0.28).toVar();
          const wSum = float(0.28).toVar();
          const stepUv = vec2(this.texel.x.mul(dx), this.texel.y.mul(dy)).toVar();
          If(d0.lessThan(0.9995).and(z0.negate().lessThan(60.0)), () => {
            for (const [k, gw] of [[-2, 0.12], [-1, 0.24], [1, 0.24], [2, 0.12]] as const) {
              const p = clamp(p0.add(stepUv.mul(k)), 0.001, 0.999);
              const rawS = srcTex.sample(p).level(float(0)).r;
              const s = select(rawS.equal(rawS), clamp(rawS, 0.0, 1.0), float(1.0));
              const d = this.depthTex.sample(p).r;
              const n = this.normalTex.sample(p).level(float(0)).rgb;
              const z = perspectiveDepthToViewZ(select(d.greaterThanEqual(1), float(0.9999), d), this.uNear, this.uFar);
              const dz = abs(z.sub(z0)).div(max(z0.negate().mul(0.06), 0.12));
              const wD = exp(dz.mul(dz).negate());
              const wN = pow(max(dot(n0, n), 0), 4.0);
              const w = float(gw).mul(wD).mul(wN).mul(step(d, float(0.99999)));
              sum.addAssign(s.mul(w));
              wSum.addAssign(w);
            }
          });
          const rawOut = clamp(sum.div(max(wSum, 1e-4)), 0.18, 1.0);
          // Fade screen-space GTAO smoothly out over 30–60 m (worldAo covers macro terrain occlusion beyond 30 m;
          // at >60 m a 0.6 m GTAO radius is sub-pixel and 24-bit depth quantization causes dark distance bands!).
          const distFade = smoothstep(30.0, 60.0, z0.negate());
          // When camera is above water, don't apply lakebed GTAO on top of NO_DEPTH water surface reflections!
          const wp0 = this.uCamWorld.mul(vec4(vp0, 1.0)).xyz;
          const underLakeMask = float(1.0).sub(smoothstep(float(this.waterY).sub(0.08), float(this.waterY).add(0.10), wp0.y))
            .mul(float(1.0).sub(this.uUnderWater));
          const fadedOut = mix(rawOut, float(1.0), max(distFade, underLakeMask));
          const aoOut = select(d0.greaterThanEqual(0.9995).or(dot(n0, n0).lessThan(0.01)), float(1), fadedOut);
          return vec4(aoOut, aoOut, aoOut, 1);
        });
        this.matH.contextNode = shared;
        this.matH.fragmentNode = makePass(this.aoTex, 1, 0)();
        this.matH.needsUpdate = true;
        this.matV.contextNode = shared;
        this.matV.fragmentNode = makePass(texture(this.rtH.texture), 0, 1)();
        this.matV.needsUpdate = true;
      }
    }
    if (!this.quarter || !this.rtDN) return texture(this.rtV.texture, screenUV);
    const dnTex = texture(this.rtDN.texture);
    const aoV = texture(this.rtV.texture);
    // One depth-guided 4-tap bilateral upsample reading full-res depth once + quarter-res depth+AO (no full-res normal fetches).
    return Fn(() => {
      const p0 = screenUV.toVar();
      const d0 = this.depthTex.sample(p0).r.toVar();
      const z0 = perspectiveDepthToViewZ(select(d0.greaterThanEqual(1.0), float(0.9999), d0), this.uNear, this.uFar).negate().toVar();
      const qCoord = p0.mul(this.qSize).sub(0.5);
      const qBase = floor(qCoord);
      const f = qCoord.sub(qBase);
      const u0 = clamp(qBase.add(0.5).mul(this.texel), 0.001, 0.999).toVar();
      const u1 = clamp(qBase.add(1.5).mul(this.texel), 0.001, 0.999).toVar();
      const sigma = max(z0.mul(0.04), 0.08).toVar();
      const sum = float(0.0).toVar();
      const wSum = float(0.0).toVar();
      const bestDiff = float(1e9).toVar();
      const bestAo = float(1.0).toVar();
      const taps: [N, N][] = [
        [vec2(u0.x, u0.y), float(1.0).sub(f.x).mul(float(1.0).sub(f.y))],
        [vec2(u1.x, u0.y), f.x.mul(float(1.0).sub(f.y))],
        [vec2(u0.x, u1.y), float(1.0).sub(f.x).mul(f.y)],
        [vec2(u1.x, u1.y), f.x.mul(f.y)],
      ];
      for (const [uvT, bW] of taps) {
        const zQ = dnTex.sample(uvT).level(float(0)).a;
        const aQ = aoV.sample(uvT).level(float(0)).r;
        const diff = abs(zQ.sub(z0));
        const dz = diff.div(sigma);
        const w = bW.mul(exp(dz.mul(dz).negate())).mul(step(zQ, float(60000.0)));
        sum.addAssign(aQ.mul(w));
        wSum.addAssign(w);
        const nearer = diff.lessThan(bestDiff);
        bestDiff.assign(select(nearer, diff, bestDiff));
        bestAo.assign(select(nearer, aQ, bestAo));
      }
      const up = select(wSum.greaterThan(1e-4), sum.div(max(wSum, 1e-4)), bestAo);
      const outAo = select(d0.greaterThanEqual(0.9995).or(z0.greaterThanEqual(60.0)), float(1.0), clamp(up, 0.18, 1.0));
      return vec4(outAo, outAo, outAo, 1.0);
    })();
  }

  dispose(): void {
    this.rtDN?.dispose();
    this.rtH.dispose();
    this.rtV.dispose();
    this.matDN?.dispose();
    this.matH.dispose();
    this.matV.dispose();
    super.dispose();
  }
}

/**
 * E9: Half-resolution 8-step screen-space contact shadows toward the sun (isolated RenderTarget pass like GodRaysNode:
 * 4× faster, never re-evaluated by downstream nodes, strictly clamped to [0.58, 1.0], uniform WGSL/GLSL control flow).
 */
class ContactShadowsNode extends THREE.Node {
  static get type(): string { return 'ContactShadowsNode'; }
  private readonly rt: THREE.RenderTarget;
  private readonly mat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;
  private built = false;

  constructor(
    private readonly depthTex: N,
    private readonly uProj: N,
    private readonly uProjInv: N,
    private readonly uViewMat: N,
    private readonly uSunDir: N,
    private readonly uUnderNight: N,
    private readonly uUnderWater: N,
    private readonly depthZero = false,
  ) {
    super('vec4');
    this.rt = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.name = 'contact shadows';
    this.updateBeforeType = depthZero ? THREE.NodeUpdateType.NONE : THREE.NodeUpdateType.FRAME;
    if (depthZero) this.buildMaterial();
  }

  render(renderer: THREE.Renderer): void {
    if (!this.built) this.buildMaterial();
    postState = THREE.RendererUtils.resetRendererState(renderer, postState);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * 0.5));
    const h = Math.max(1, Math.round(this.size.y * 0.5));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      this.rt.setSize(w, h);
    }
    renderer.autoClear = false;
    postQuad.material = this.mat;
    renderer.setRenderTarget(this.rt);
    postQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, postState);
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.depthZero) this.render(frame.renderer as THREE.Renderer);
    return undefined;
  }

  private buildMaterial(shared?: N): void {
    this.built = true;
    if (shared) this.mat.contextNode = shared;
    this.mat.fragmentNode = Fn(() => {
      const d0 = this.depthTex.sample(screenUV).r.toVar();
      const isSky = d0.greaterThanEqual(0.9995);
      const vp0 = getViewPosition(screenUV, select(isSky, float(0.9999), d0), this.uProjInv).toVar();
      const viewDist = length(vp0).toVar();
      const sunV = normalize(this.uViewMat.mul(vec4(this.uSunDir, 0.0)).xyz.add(vec3(0, 1e-4, 0))).toVar();
      const px = screenUV.mul(vec2(640.0, 360.0));
      const jitter = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715)))));
      const occ = float(0.0).toVar();
      const stepSize = float(0.07).toVar();
      Loop(8, ({ i }) => {
        const distS = float(i).add(0.45).add(jitter.mul(0.55)).mul(stepSize);
        const sp = vp0.add(sunV.mul(distS));
        const clip = this.uProj.mul(vec4(sp, 1.0));
        const invW = float(1.0).div(max(abs(clip.w), 1e-3));
        const pUv = vec2(clip.x.mul(invW).mul(0.5).add(0.5), float(0.5).sub(clip.y.mul(invW).mul(0.5)));
        const inSc = clip.w.greaterThan(0.05).and(pUv.x.greaterThan(0.004)).and(pUv.x.lessThan(0.996)).and(pUv.y.greaterThan(0.004)).and(pUv.y.lessThan(0.996));
        const cUv = clamp(pUv, vec2(0.004), vec2(0.996));
        const sd = this.depthTex.sample(cUv).r;
        const sVp = getViewPosition(cUv, select(sd.greaterThanEqual(1), float(0.9999), sd), this.uProjInv);
        const dz = sVp.z.sub(sp.z);
        const hit = inSc.and(sd.lessThan(0.9995)).and(dz.greaterThan(0.02)).and(dz.lessThan(0.26));
        occ.assign(max(occ, select(hit, float(1.0), float(0.0))));
      });
      const nearFade = float(1.0).sub(smoothstep(18.0, 32.0, viewDist))
        .mul(smoothstep(0.02, 0.14, this.uSunDir.y))
        .mul(float(1.0).sub(this.uUnderNight))
        .mul(float(1.0).sub(this.uUnderWater));
      const factor = select(isSky, float(1.0), clamp(float(1.0).sub(occ.mul(0.38).mul(nearFade)), 0.58, 1.0));
      return vec4(factor, factor, factor, 1.0);
    })();
    this.mat.needsUpdate = true;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) this.buildMaterial(context((builder as N).getSharedContext()));
    return texture(this.rt.texture, screenUV);
  }

  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
    super.dispose();
  }
}

/**
 * Half-resolution 24-step screen-space god rays (radial sun-shaft march).
 * Runs at W/2×H/2 (~6.7× fewer depth fetches than 40 full-res steps) and skips GPU execution entirely when
 * the sun is off-screen or below the horizon (`uGodStrength <= 0.001`).
 */
class GodRaysNode extends THREE.Node {
  static get type(): string { return 'GodRaysNode'; }
  private readonly rt: THREE.RenderTarget;
  private readonly mat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  private lastW = 0;
  private lastH = 0;
  private built = false;
  /** One texel of the half-resolution rays target (for the 4-tap smoothing where they're read). */
  private readonly uTexel = uniform(new THREE.Vector2(1, 1));

  constructor(
    private readonly depthTex: N,
    private readonly uSunUv: N,
    private readonly uAspect: N,
    private readonly uGodStrength: { value: number } & N,
    private readonly depthZero = false,
    /** Combined transmittance at a uv. Clouds block the sun too, so shafts break through gaps. */
    private readonly cloudTransmission: ((uv: N) => N) | null = null,
    /** Falloff of the source round the sun (exp(-spread · r²), r in screen heights): lower lets gaps further out shine. */
    private readonly uSpread: N = float(28),
  ) {
    super('vec4');
    this.rt = new THREE.RenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.rt.texture.generateMipmaps = false;
    this.rt.texture.name = 'god rays';
    this.updateBeforeType = depthZero ? THREE.NodeUpdateType.NONE : THREE.NodeUpdateType.FRAME;
    if (depthZero) this.buildMaterial();
  }

  render(renderer: THREE.Renderer): void {
    if (this.uGodStrength.value <= 0.001 && !warming.on) return;
    if (!this.built) this.buildMaterial();
    postState = THREE.RendererUtils.resetRendererState(renderer, postState);
    renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.round(this.size.x * 0.5));
    const h = Math.max(1, Math.round(this.size.y * 0.5));
    if (w !== this.lastW || h !== this.lastH) {
      this.lastW = w;
      this.lastH = h;
      this.rt.setSize(w, h);
      this.uTexel.value.set(1 / w, 1 / h);
    }
    renderer.autoClear = false;
    postQuad.material = this.mat;
    renderer.setRenderTarget(this.rt);
    postQuad.render(renderer);
    THREE.RendererUtils.restoreRendererState(renderer, postState);
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.depthZero) this.render(frame.renderer as THREE.Renderer);
    return undefined;
  }

  private buildMaterial(shared?: N): void {
    this.built = true;
    if (shared) this.mat.contextNode = shared;
    this.mat.fragmentNode = Fn(() => {
      const steps = 24;
      const delta = this.uSunUv.sub(screenUV).div(steps).toVar();
      const p = screenUV.add(delta.mul(hash(screenUV.mul(1000)))).toVar();
      const acc = float(0).toVar(), w = float(1).toVar();
      Loop(steps, () => {
        p.addAssign(delta);
        const off = p.sub(this.uSunUv).mul(vec2(this.uAspect, 1));
        const disc = exp(dot(off, off).mul(this.uSpread.negate()));
        const q = clamp(p, 0, 1);
        const open = step(0.99999, this.depthTex.sample(q).r);
        acc.addAssign((this.cloudTransmission ? open.mul(this.cloudTransmission(q)) : open).mul(disc).mul(w));
        w.mulAssign(0.96);
      });
      const v = clamp(acc.div(steps), 0, 1);
      return vec4(v, v, v, 1);
    })();
    this.mat.needsUpdate = true;
  }

  setup(builder: THREE.NodeBuilder): N {
    if (!this.built) this.buildMaterial(context((builder as N).getSharedContext()));
    // 4 bilinear taps a texel off on the diagonals (a 4×4 box at half resolution): smooths the march's per-pixel jitter,
    // which otherwise shows as grain wherever the rays cross a dark surface.
    const tx = this.uTexel as N;
    const at = (x: number, y: number) => texture(this.rt.texture, screenUV.add(tx.mul(vec2(x, y))));
    return at(-1, -1).add(at(1, -1)).add(at(-1, 1)).add(at(1, 1)).mul(0.25);
  }

  dispose(): void {
    this.rt.dispose();
    // The output can be sampled before the sun ever enters the view. In that case
    // Three registered the texture but never bound the target or its disposal hook.
    this.rt.texture.dispose();
    this.mat.dispose();
    super.dispose();
  }
}

/** A material's SSR inputs as the pre-pass reads them: `userData.reflectivity` / `userData.ssrRoughness` and its roughness. */
type SsrSurfaceMaterial = THREE.Material & {
  roughness?: number; roughnessNode?: N; clearcoat?: number; clearcoatRoughness?: number;
};

/** True for a reflectivity that is a plain value (a number, or a `float(…)` constant): sent as a per-object uniform. */
function constReflectivity(r: unknown): number | null {
  if (typeof r === 'number') return r;
  type Maybe = { isConstNode?: boolean; isVarNode?: boolean; node?: Maybe; value?: unknown } | null | undefined;
  let n = r as Maybe;
  // `float(0.8)` is a VarNode (an "intent" variable) around the ConstNode.
  for (let i = 0; i < 4 && n && n.isVarNode === true; i++) n = n.node;
  return n && n.isConstNode === true && typeof n.value === 'number' ? n.value : null;
}

/**
 * The per-object SSR values of `m` into `out`: x = constant reflectivity (0 when it is a node graph), y = roughness,
 * z = 1 to take the roughness from `roughnessNode` instead. Read on every draw, not when the shader is built.
 */
export function ssrSurfaceValues(m: SsrSurfaceMaterial, out: THREE.Vector3): THREE.Vector3 {
  const ud = m.userData ?? {};
  const refl = constReflectivity(ud.reflectivity) ?? 0;
  if (typeof ud.ssrRoughness === 'number') return out.set(refl, ud.ssrRoughness, 0);
  if (typeof m.clearcoat === 'number' && m.clearcoat > 0.5) return out.set(refl, m.clearcoatRoughness ?? 0.04, 0);
  if (m.roughnessNode) return out.set(refl, 1, 1);
  return out.set(refl, typeof m.roughness === 'number' ? m.roughness : 1, 0);
}

/**
 * The program-key part of `m`'s SSR inputs: '' unless `userData.reflectivity` / `userData.ssrRoughness` is a node
 * graph (or `ssrReplace` is set), which is compiled into the pre-pass shader and so must split the program.
 */
export function ssrProgramCacheKey(m: THREE.Material): string {
  let key = m.userData?.prePassSkipColor === true ? '|psc' : '';
  const r = m.userData?.reflectivity as { isNode?: boolean; getCacheKey?(): number } | undefined;
  if (r && r.isNode === true && constReflectivity(r) === null && typeof r.getCacheKey === 'function') {
    key += `|ssr${r.getCacheKey()}`;
  }
  const rg = m.userData?.ssrRoughness as { isNode?: boolean; getCacheKey?(): number } | undefined;
  if (rg && rg.isNode === true && typeof rg.getCacheKey === 'function') {
    key += `|srr${rg.getCacheKey()}`;
  }
  if (m.userData?.ssrReplace === true) key += '|srp';
  return key;
}

let ssrCacheKeyInstalled = false;
/**
 * three keys a node material's program by its node properties and a coarse summary of its other properties (numbers
 * as on/off; `userData` skipped: NodeMaterial.customProgramCacheKey, RenderObject.getMaterialCacheKey), so materials
 * differing only in `userData.reflectivity` would share one pre-pass program built from the first one's value. Add the
 * reflectivity graph's key to the program key (once, for every node material; a no-op for the rest).
 */
export function installSsrProgramCacheKey(): void {
  if (ssrCacheKeyInstalled) return;
  ssrCacheKeyInstalled = true;
  const proto = THREE.NodeMaterial.prototype as THREE.NodeMaterial & { customProgramCacheKey(): string };
  const base = proto.customProgramCacheKey;
  proto.customProgramCacheKey = function (this: THREE.NodeMaterial): string {
    return base.call(this) + ssrProgramCacheKey(this);
  };
}

/**
 * A material's SSR surface properties (`.r` = reflectivity, `.g` = effective roughness), for the pre-pass MRT.
 *
 * Materials with the same node properties share one pre-pass program (see {@link installSsrProgramCacheKey}), so
 * nothing material-specific may be baked in as a constant: constant reflectivity and the roughness numbers come in a
 * per-object uniform read from the material being drawn; only a reflectivity node graph is compiled in (and keyed).
 */
export class SurfaceSsrNode extends THREE.Node {
  static get type(): string { return 'SurfaceSsrNode'; }
  /**
   * `reflections` false: for the `roughness` view alone. A film with a roughness graph of its own (`ssrRoughness`: rain on
   * a road) is there for the reflections only, so the view then shows the surface under it.
   */
  constructor(readonly reflections = true) {
    super('vec4');
    installSsrProgramCacheKey();
  }
  customCacheKey(): number { return this.reflections ? 1 : 0; }
  setup(builder: THREE.NodeBuilder): N {
    const mat = builder.material as SsrSurfaceMaterial | null;
    const v: N = uniform(new THREE.Vector3(0, 1, 0)).onObjectUpdate(({ material }) => {
      if (material) ssrSurfaceValues(material as SsrSurfaceMaterial, v.value as THREE.Vector3);
    });
    const ud = mat?.userData, film = (ud?.ssrRoughness as { isNode?: boolean } | undefined)?.isNode === true;
    const r = (film && !this.reflections ? undefined : ud?.reflectivity) as N | undefined;
    const refl = r != null && constReflectivity(r) === null ? float(r) : v.x;
    const rough = film && this.reflections
      ? float(ud!.ssrRoughness as N)
      : mat?.roughnessNode ? mix(v.y, float(mat.roughnessNode), v.z) : v.y;
    const replace = float(mat?.userData?.ssrReplace === true ? 1 : 0);
    return vec4(refl, clamp(rough, 0.02, 1), replace, 1);
  }
}

export interface PrePassCullConfig {
  /** Thin/emissive micro-geometry always skipped in pre-pass (reeds, wildflowers, festoon bulbs, fur strands). */
  skip: THREE.Object3D[];
  /** Mid/small exhibits skipped in normals pre-pass once beyond their screen-space AO/SSR/SSGI distance. */
  distCull: { obj: THREE.Object3D; anchor: THREE.Vector3; maxDist: number }[];
  /** Per-chunk grass distance culler (skips far grass chunks backed by terrain in pre-pass). */
  grassCull?: (camPos: THREE.Vector3, maxDist: number) => () => void;
}

/**
 * Optional systems the post chain composes when present (each one alone is fine: e.g. `{ gi }` or `{ vsmPages }`).
 * Until 6.7.0 `terrainShadow` and `extraLights` were required, so attaching only GI meant building both.
 */
export interface BatchEPostDeps {
  terrainShadow?: TerrainShadowMap;
  extraLights?: ExtraLights;
  gi?: GiSystem;
  batchH?: VrsPostInputs;
  computeGpu?: PathTracePostInputs;
  fluid3d?: Fluid3DSystem;
  vsmPages?: VirtualShadowMap;
  prePassCull?: PrePassCullConfig;
  /** 6.16: GPU occlusion culling of registered instanced batches around the depth pre-pass (`occlusion` setting). */
  occlusion?: OcclusionCuller;
}

export function buildPost(
  world: WorldQuery, renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, s: Settings,
  volHide: THREE.Object3D[] = [], topFallback: TopDownFallback | null = null, clouds: CloudSystem | null = null,
  batchE: BatchEPostDeps | null = null,
  outputOpts: PostOutputOptions = {},
  late: LateLayer | null = null,
): Post {
  const gen = buildPostSteps(world, renderer, scene, camera, s, volHide, topFallback, clouds, batchE, outputOpts, late);
  for (;;) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}

/**
 * Step-by-step generator version of {@link buildPost} so a waiting world (`GamePipeline.fork` + `prewarm({ pace })`)
 * can spread post-chain construction across frames without changing the node graph, shaders, or `Math.random()` order.
 * Disposes any partially created GPU nodes if cancelled via `.return()` before finishing.
 */
export function* buildPostSteps(
  world: WorldQuery, renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, s: Settings,
  volHide: THREE.Object3D[] = [], topFallback: TopDownFallback | null = null, clouds: CloudSystem | null = null,
  batchE: BatchEPostDeps | null = null,
  outputOpts: PostOutputOptions = {},
  late: LateLayer | null = null,
): Generator<string, Post> {
  // Show → shader features is an overlay panel, world occlusion / water cascades / clusters / LOD error / terrain VT & LOD /
  // energy loss / material complexity are drawn by the materials themselves, and history length replaces the finished image at the end.
  const view = ['occlusion culling', 'shader features', 'history length', 'world occlusion', 'GI probes', 'probe variance', 'water cascades', 'clusters', 'LOD error', 'terrain VT pages', 'terrain LOD', 'energy loss', 'material complexity'].includes(String(s.view)) ? 'final' : String(s.view);
  // Show → SSR hits / SSR steps: the refined trace's debug output, whatever the SSR settings.
  const ssrDebug: SSRDebug = view === 'SSR hits' ? 'hits' : view === 'SSR steps' ? 'steps' : 'off';
  const cloudCostView = view === 'cloud cost';
  const froxelSliceView = view === 'froxel slices';
  const lightCellView = view === 'lights per cell';
  const restirDebugView = view === 'ReSTIR reservoirs';
  const fluidVelocityView = view === 'fluid velocity';
  const vsmPagesView = view === 'VSM shadow pages';
  const sssSamplesView = view === 'SSS samples';
  const giSourceView = view === 'GI source';
  const giVolumesView = view === 'GI volumes';
  const vrsRateView = view === 'shading rate';
  const tileShaderView = view === 'tile shader';
  const hwSwRasterView = view === 'HW vs SW raster';
  const particleAtlasView = view === 'particle light atlas';
  const cocTilesView = view === 'CoC tiles';
  const baseDetailView = view === 'base / detail layers';
  const upscaleAnalysisView = view === 'upscale analysis';
  const taaRejectionView = view === 'TAA rejection';
  const ptRefView = view === 'path trace reference' || view === 'BVH traversal';
  const albedoView = view === 'albedo';
  const roughView = view === 'roughness';
  const velView = view === 'velocity';
  const final = view === 'final';
  const ptMode = ptRefView ? 'full screen' : String(s.pathTraceRef ?? 'off');
  const dofMode = s.dof === true ? 'cinematic bokeh' : s.dof === false ? 'off' : String(s.dof ?? 'off');
  const localToneMode = String(s.localTonemap ?? 'off');
  const taauOn = s.upscaler === 'TAAU (temporal)' && final && s.aa !== 'MSAA 4×';
  /** A full-screen texture copy of `n`, named for profilers; without the needless clear on immediate-mode GPUs. */
  const noClears = immediateModeGpu(renderer);
  const copyOf = (n: N, name: string, options?: { type: THREE.TextureDataType }): N => {
    const c = named(options ? convertToTexture(n, null, null, options) : convertToTexture(n), name);
    return noClears && c !== n ? withoutClear(c) : c;
  };
  const fsrOn = (s.upscaler === 'FSR 1 (EASU + RCAS)' && final) || upscaleAnalysisView;
  const taaOn = s.aa === 'TAA' && !taauOn;
  const ssrOn = (!!s.ssr && final) || ssrDebug !== 'off';
  const ssrRefined = ssrDebug !== 'off' || s.ssrQuality !== 'three.js';
  const aoOn = (!!s.ao && ssrDebug === 'off' && !cloudCostView && !froxelSliceView && !lightCellView && !restirDebugView && !fluidVelocityView && !vsmPagesView && !sssSamplesView && !giSourceView && !giVolumesView && !vrsRateView && !tileShaderView && !hwSwRasterView && !particleAtlasView && !cocTilesView && !baseDetailView && !upscaleAnalysisView && !taaRejectionView && !albedoView && !roughView && !velView) || view === 'AO only';
  const giOn = !!batchE?.gi && ((s.giMode !== 'off' && final) || giSourceView || giVolumesView);
  const vrsOn = !!batchE?.batchH && ((!!s.softwareVrs && final) || vrsRateView);
  const motionOn = !!s.motionBlur && final;
  const vsmPagesOn = !!batchE?.vsmPages && ((s.shadows === 'virtual (paged)' && final) || vsmPagesView);
  const restirOn = !!batchE?.extraLights && ((s.festoonLights === 'ReSTIR DI' && final) || restirDebugView);
  const extraLightsOn = !!batchE?.extraLights && ((s.festoonLights !== 'off' || !!s.areaLights) && final || lightCellView || restirDebugView);
  const needNormal = aoOn || ssrOn || giOn || view === 'normals' || roughView || extraLightsOn || vsmPagesOn;
  /** Motion from the depth and the movers alone ({@link PostOutputOptions.movers}). */
  const moversOn = motionOn && !!outputOpts.movers && !taaOn && !taauOn && !taaRejectionView && !velView;
  const needVelocity = taaOn || taauOn || (motionOn && !moversOn) || taaRejectionView || velView;
  const volOn = !!s.volumetric && final;
  const volHistory = volOn && s.volQuality !== 'full res, every frame';
  const cloudsOn = !!clouds && ((s.clouds === 'volumetric' && final) || cloudCostView);
  const froxelOn = (!!s.froxelFog && final) || froxelSliceView;
  const contactOn = !!s.contactShadows && final;
  const burleySssOn = (s.sssMode === 'screen-space (Burley)' && final) || sssSamplesView;

  // `hdrClamp` (optional setting) overrides the cap, e.g. for a game whose own post effect blooms from the full range.
  const cap = s.hdrClamp !== undefined ? Number(s.hdrClamp) : s.bloom === 'energy-conserving' ? 60 : 3;
  // Everything this chain creates that holds GPU resources (render targets, materials), disposed with it: a
  // rebuild used to leak ~18 textures (bloom levels, the denoiser, DoF, SMAA, texture copies), until the tab ran
  // out of memory.
  const owned: { dispose(): void }[] = [];
  let finished = false;
  try {
  const own = <T>(n: T): T => { if (typeof (n as { dispose?: unknown })?.dispose === 'function') owned.push(n as unknown as { dispose(): void }); return n; };
  const scenePass = own(pass(scene, camera, { samples: s.aa === 'MSAA 4×' ? 4 : 0 }));
  (scenePass as N).diagName = 'scene pass';
  const taauScale = taauOn ? Math.max(0.5, Math.min(1.0, Number(s.renderScale ?? 0.9))) : 1.0;
  if (taauOn && taauScale < 0.999) scenePass.setResolutionScale(taauScale);
  if (needVelocity) {
    // v6.6.2: the velocity target takes each material's own blending, so a transparent effect that marks itself
    // (`keepSceneVelocity`: smoke, glows, rain) leaves the velocity of what is behind it. Its quad used to overwrite it
    // (MRT attachments default to no blending): motion blur smeared and doubled the car behind the smoke.
    const sceneMrt = mrt({ output, velocity: sceneVelocityOutput() as N });
    sceneMrt.setBlendMode('velocity', new THREE.BlendMode(THREE.MaterialBlending));
    scenePass.setMRT(sceneMrt);
  }
  // Depth, normals and reflectivity for the screen-space effects come from a pre-pass that leaves out the NO_DEPTH
  // layer (sky, water, impostor cards, stars, dust, distant lights, flare), as v0.5.0's depth pre-pass did. In the
  // scene pass the dust motes and stars would write their depth and normals over what is behind them, and GTAO
  // turned every mote into a black block.
  const needDepth = needNormal || final || cloudCostView || froxelSliceView || lightCellView || fluidVelocityView || sssSamplesView || giSourceView || giVolumesView || vrsRateView || tileShaderView || hwSwRasterView || cocTilesView || taaRejectionView || view === 'depth' || view === 'quad utilisation';
  // H2: Mobile / iGPU bandwidth pass — when normals/SSR/GI/MSAA are all off and mobileBandwidth is enabled,
  // drop the redundant depth pre-pass and read `scenePass.getTextureNode('depth')` directly (~35% fewer draws!).
  // 6.16: occlusion culling tests against the pre-pass depth, so it keeps the pre-pass.
  const occ = batchE?.occlusion?.supported ? batchE.occlusion : null;
  const occWanted = !!occ && !!s.occlusion && final;
  const skipPrePass = !!s.mobileBandwidth && !needNormal && s.aa !== 'MSAA 4×' && dofMode !== 'three.js' && view !== 'depth' && !occWanted;
  let prePass: ReturnType<typeof pass> | null = null;
  let runPrePassDepthZero: ((r: THREE.WebGPURenderer) => void) | null = null;
  let frameSeq = 0;
  /**
   * 6.17.3: live (non-prewarm) frames this chain has rendered. Effects that idle at strength 0 (SSR, motion blur)
   * still draw in full during the prewarm and the first {@link WARM_FRAMES} live frames, as they always did, so
   * their materials are built with the chain's and not when the effect first turns on mid-game.
   */
  let liveFrames = 0;
  const WARM_FRAMES = 8;
  const warmingUp = () => warming.on || liveFrames < WARM_FRAMES;
  let prePassDoneSeq = -1;
  if (needDepth && !skipPrePass) {
    prePass = own(pass(scene, camera));
    (prePass as N).diagName = needNormal ? 'normals pre-pass' : 'depth pre-pass';
    if (taauOn && taauScale < 0.999) prePass.setResolutionScale(taauScale);
    // The pre-pass renders through its own copy of the camera (it needs different layers), and three redraws live
    // shadow maps once per frame for each camera: every shadow was drawn twice. It only writes normals/depth, so it
    // holds them all while it draws.
    const draw = prePass.updateBefore.bind(prePass);
    const cull = view !== 'depth' ? batchE?.prePassCull : undefined;
    const savedSkip: boolean[] = cull ? new Array(cull.skip.length) : [];
    const savedDist: boolean[] = cull ? new Array(cull.distCull.length) : [];
    const grassPreDist = dofMode !== 'off' ? 24 : 18;
    // Not the FIRST one, which draws what it needs: a material that reads a shadow map by itself, held there, bound a
    // not-yet-allocated depth texture, which the main pass then (re)allocated while this frame's pre-pass commands
    // still referenced it ("Destroyed texture [ShadowDepthTexture] used in a submit" on the first frame).
    let shadowsPrimed = false;
    const execPrePass = (frame: THREE.NodeFrame) => {
      const restore = shadowsPrimed ? holdShadows(scene) : NO_SHADOW_HOLD;
      shadowsPrimed = true;
      let restoreGrass: (() => void) | null = null;
      if (cull) {
        const cp = camera.position;
        for (let i = 0; i < cull.skip.length; i++) {
          const o = cull.skip[i];
          savedSkip[i] = o.visible;
          o.visible = false;
        }
        for (let i = 0; i < cull.distCull.length; i++) {
          const d = cull.distCull[i];
          savedDist[i] = d.obj.visible;
          if (d.obj.visible && cp.distanceToSquared(d.anchor) > d.maxDist * d.maxDist) d.obj.visible = false;
        }
        if (cull.grassCull) restoreGrass = cull.grassCull(cp, grassPreDist);
      }
      occ?.beginDepthPass(camera);
      try {
        const r = draw(frame);
        occ?.endDepthPass(prePass!.renderTarget.depthTexture);
        return r;
      } finally {
        restoreGrass?.();
        if (cull) {
          for (let i = 0; i < cull.distCull.length; i++) cull.distCull[i].obj.visible = savedDist[i];
          for (let i = 0; i < cull.skip.length; i++) cull.skip[i].visible = savedSkip[i];
        }
        restore();
      }
    };
    runPrePassDepthZero = (r: THREE.WebGPURenderer) => {
      if (prePassDoneSeq === frameSeq) return;
      prePassDoneSeq = frameSeq;
      execPrePass({ renderer: r } as unknown as THREE.NodeFrame);
    };
    prePass.updateBefore = (frame: THREE.NodeFrame) => {
      if (prePassDoneSeq === frameSeq) return undefined;
      prePassDoneSeq = frameSeq;
      return execPrePass(frame);
    };
    // Exclude NO_DEPTH and TRANSMISSIVE (stream water, glass sphere, soap bubble) and render opaque geometry only:
    // drawing transmissive/transparent meshes in the pre-pass triggered full-screen framebuffer copies of normalView
    // into WebGPU's shared framebuffer texture mid-pass (splitting the render pass, zeroing its timestamp, and risking
    // stale/dropped prePass depth & normals when the stream entered the frustum).
    const layers = new THREE.Layers();
    layers.mask = camera.layers.mask & ~(1 << NO_DEPTH) & ~(1 << TRANSMISSIVE);
    prePass.setLayers(layers);
    prePass.transparent = false;
    if (needNormal || ssrOn || roughView) {
      const pre: Record<string, N> = { output: vec4(normalView, 1) };
      // GI tints its bounce by the surface's albedo: one 8-bit RGBA attachment (4 B a pixel) on the opaque pre-pass.
      if (giOn) pre.albedo = new SurfaceAlbedoNode();
      if (ssrOn || roughView) pre.reflectivity = new SurfaceSsrNode(ssrOn);
      const preMrt = mrt(pre);
      (preMrt as unknown as { userData: { slimPrePass: boolean; needAlbedo: boolean } }).userData = { slimPrePass: true, needAlbedo: giOn };
      installPrePassSlim();
      prePass.setMRT(preMrt);
      // Nothing of the light is read from it: without lights its shaders are a fraction of the size, and one per
      // material whatever lamps and shadows there are. (An override material below has no lights of its own.)
      prePass.lighting = unlit();
      if (giOn) prePass.getTexture('albedo').type = THREE.UnsignedByteType;
    } else {
      // When neither GTAO, SSR nor normals view is active, skip normal shading (POM, mud slopes) in the pre-pass.
      const depthOnly = own(new THREE.MeshBasicNodeMaterial({ colorWrite: false }));
      depthOnly.lights = false;
      prePass.overrideMaterial = depthOnly;
    }
  }
  if (occ) {
    occ.active = occWanted && !!prePass;
    occ.debug = String(s.view) === 'occlusion culling';
  }
  // Job 458 (feat/depth-once-2): keep scenePass's own depthTexture live (motion blur, clouds and TRAA read it, and
  // water/NO_DEPTH depth written in scenePass never leaks into AO/SSR). Copy prePass depth into scenePass's depth
  // texture before scenePass draws with autoClearDepth = false so early-Z rejects hidden opaque pixels, and mark both
  // passes invariant so equal depth matches bit-for-bit across GPUs. Skipped for MSAA 4×, debug views, and ?depthOnce=0.
  const urlDepthOff = typeof location !== 'undefined' && new URLSearchParams(location.search).get('depthOnce') === '0';
  const sharedDepth = outputOpts.depthOnce !== false && !urlDepthOff && !!prePass && s.aa !== 'MSAA 4×' && final;
  let syncAndCopyDepth: ((r: THREE.WebGPURenderer) => void) | null = null;
  if (sharedDepth) {
    const invariantCtx = context({ invariant: true });
    prePass!.contextNode = invariantCtx;
    scenePass.contextNode = invariantCtx;
    scenePass.autoClearDepth = false;
    syncAndCopyDepth = (r: THREE.WebGPURenderer) => {
      const srcDepth = prePass!.renderTarget.depthTexture;
      const dstDepth = scenePass.renderTarget.depthTexture;
      if (!srcDepth || !dstDepth) {
        scenePass.autoClearDepth = true;
        return;
      }
      r.getDrawingBufferSize(taauBufSize);
      (scenePass as N)._setupRenderTarget?.(r);
      scenePass.setSize(taauBufSize.x, taauBufSize.y);
      const textures = (r as N)._textures;
      // Update scenePass's render target BEFORE comparing dimensions so dstDepth.image.{width,height} and its GPU
      // texture reflect the new size on frame 1 and after any resize / TAAU resolution-scale change.
      if (textures?.updateRenderTarget) {
        textures.updateRenderTarget(scenePass.renderTarget, 0);
      }
      if (srcDepth.width <= 0 || srcDepth.height <= 0 || srcDepth.width !== dstDepth.width || srcDepth.height !== dstDepth.height) {
        scenePass.autoClearDepth = true;
        return;
      }
      // Prevent Renderer.render()'s first-frame autoClearDepth=false fallback from wiping the copied depth buffer.
      const rtData = textures?.get?.(scenePass.renderTarget);
      if (rtData) rtData.depthInitialized = true;
      scenePass.autoClearDepth = false;
      r.copyTextureToTexture(srcDepth, dstDepth);
    };
  }
  if (view === 'wireframe') scenePass.overrideMaterial = own(new THREE.MeshBasicNodeMaterial({ color: 0x9fe8ff, wireframe: true }));

  yield 'post: passes';
  const depthOf = (): N => (prePass ?? scenePass).getTextureNode('depth');
  // Raw prePass depth & normal textures (no PassNode.updateBefore hook) so depth-0 passes run completely flat before RenderPipeline!
  const flatPreDepth: N = prePass ? texture(prePass.renderTarget.depthTexture!) : null;
  const flatPreNormal: N = prePass && needNormal ? texture(prePass.renderTarget.texture) : null;
  const normal = needNormal ? prePass!.getTextureNode('output') as N : null;
  const albedoTex = giOn ? prePass!.getTextureNode('albedo') as N : null;
  const vel = needVelocity ? scenePass.getTextureNode('velocity') as N : null;
  const sceneColor: N = scenePass.getTextureNode('output');
  let color: N = sceneColor;

  // ---- per-frame uniforms
  const uProj = uniform(new THREE.Matrix4()), uViewMat = uniform(new THREE.Matrix4());
  const uProjInv = uniform(new THREE.Matrix4()), uCamWorld = uniform(new THREE.Matrix4()), uCamPos = uniform(new THREE.Vector3());
  const uSunDir = uniform(new THREE.Vector3()), uFogCol = uniform(new THREE.Color()), uSunCol = uniform(new THREE.Color());
  const uSkyCol = uniform(new THREE.Color(0.35, 0.45, 0.65));
  const uDensity = uniform(0.012), uFalloff = uniform(0.09);
  const uHorizonHaze = uniform(0.0), uHorizonHazeCol = uniform(new THREE.Color(0.12, 0.14, 0.18));
  /**
   * Optical depth of the exponential height fog (density `uDensity·e^(−falloff·y)`) along a ray of length `dist` and
   * direction height `dirY` from the camera: `D·(e^(−f·y0) − e^(−f·y1)) / (f·dirY)`, with y0 / y1 the ray's start /
   * end heights. Written with each exponential evaluated at a real height (exponent clamped) instead of the old
   * `D·e^(−f·y0) · (1 − e^(−f·dirY·dist)) / (f·dirY)`: from high up the first factor underflows to 0 and, looking
   * down, the second overflows to ∞, and 0 · ∞ = NaN painted the ground black (Cloud Lab above ~1 km).
   */
  const heightFogAmount = (dist: N, dirY: N): N => {
    const y0: N = max((uCamPos as N).y, 0);
    const y1 = y0.add(dirY.mul(dist));
    const e0 = exp(min(uFalloff.negate().mul(y0), 80.0));
    const e1 = exp(min(uFalloff.negate().mul(y1), 80.0));
    const k: N = uFalloff.mul(dirY);
    return select(abs(k).greaterThan(1e-4), uDensity.mul(e0.sub(e1)).div(k), uDensity.mul(e0).mul(dist));
  };
  const uSunUv = uniform(new THREE.Vector2()), uGodCol = uniform(new THREE.Color()), uGodStrength = uniform(0), uAspect = uniform(1), uGodSpread = uniform(28);
  const uMotion = uniform(1), uTime = uniform(0), uFocus = uniform(20);
  /** From where something is in this frame's view to where it was on the last frame's screen, had it stood still. */
  const uToLast = uniform(new THREE.Matrix4());
  const uSsrStrength = uniform(1);
  const uNear = uniform(camera.near), uFar = uniform(camera.far);
  const uVolMat = uniform(new THREE.Matrix4()), uVolStrength = uniform(0);
  const uUnderWater = uniform(0), uUnderDepth = uniform(0), uUnderNight = uniform(0);
  /** The same for a pixel: a lens half in the water has it below its waterline only. */
  const waterline: N = outputOpts.waterline ?? null, waterKind: N = (waterline && outputOpts.waterKind) || null;
  const underHere = (): N => (waterline ? uUnderWater.mul(smoothstep(0.004, -0.004, waterline.x.mul(screenUV.x).add(waterline.y.mul(screenUV.y)).add(waterline.z))) : uUnderWater);
  const uRain = uniform(0.35), uSnow = uniform(0), uWind = uniform(1), uFireIntensity = uniform(1);
  const uSmokeOn = uniform(1), uSmokeMoment = uniform(1), uTerrainShOn = uniform(1), uPurkinje = uniform(0);
  const uFroxelLog = uniform(0.78), uFroxelPhase = uniform(1), uFogMul = uniform(1);
  const uSssMfp = uniform(0.65), uBustPos = uniform(new THREE.Vector3(-0.42, 1.72, -6.4));
  const uProbeRefit = uniform(s.probeRefit === false ? 0 : 1);
  // Batch I uniforms (I1 DoF, I2 Local Tonemap, I3 Colour Space + Bradford White Balance, I4 FSR 1 RCAS sharpness)
  const uDofFstop = uniform(Number(s.dofFstop ?? 2.8));
  const uDofBlades = uniform(s.dofBlades === 'circular' ? 0 : Number(s.dofBlades ?? 7));
  const uLocalToneMode = uniform(localToneMode === 'bilateral grid' ? 1 : localToneMode === 'post (log-bilateral)' ? 2 : localToneMode === 'GI-based' ? 3 : 0);
  const uLocalContrast = uniform(Number(s.localContrast ?? 0.45));
  const uToneSpace = uniform(s.toneSpace === 'ACEScg' ? 1 : s.toneSpace === 'Ghost custom' ? 2 : 0);
  const uWbGain = uniform(kelvinWhiteBalanceGain(Number(s.whiteBalance ?? 6500)));
  const uFsrSharp = uniform(Number(s.fsrSharpness ?? 0.55));
  const uSplitOn = uniform(0), uSplitX = uniform(0.5);
  const vu: VolUniforms = { projInv: uProjInv, camWorld: uCamWorld, camPos: uCamPos, sunDir: uSunDir, sunCol: uSunCol, density: uDensity, volMat: uVolMat, strength: uVolStrength };
  const fu: FroxelUniforms = {
    uProjInv, uCamWorld, uCamPos, uSunDir, uSunCol, uFogCol, uTime, uRain, uNight: uUnderNight, uSnow,
    uLogBlend: uFroxelLog, uPhaseMode: uFroxelPhase, uFireIntensity, uVolMat, uVolStrength, uFogMul,
  };

  // ---- screen-space reflections, refined (ssr.ts): Hi-Z closest-depth trace at half res, roughness-driven ray
  // length & smoothness early-out, variable ray count (VRRT), top-down height-map fallback on misses, firefly clamp
  // + L^0.625 luminance compression through TemporalHistory, then modulated here by analytic DFGApprox.
  yield 'post: uniforms';
  let ssrRefinedNode: RefinedSSRNode | null = null;
  if (ssrOn && ssrRefined) {
    const surf = prePass!.getTextureNode('reflectivity') as N;
    // Sample sceneColor directly inside half-res RefinedSSRNode (which already applies NaN guard + firefly clamp),
    // eliminating a full-resolution RTTNode copy every frame.
    ssrRefinedNode = own(new RefinedSSRNode({
      color: sceneColor, depth: depthOf(), normal: normal!, surface: surf, fallback: topFallback,
      camera, projInv: uProjInv, camWorld: uCamWorld, debug: ssrDebug,
      // 6.17.3: a latched SSR at strength 0 (dry roads) traces nothing: ~0.75 ms on High at 1280×720 on a P1000.
      active: ssrDebug !== 'off' ? undefined : () => uSsrStrength.value > 0 || warmingUp(),
    }));
    const sr = ssrRefinedNode as N, c = color;
    color = ssrDebug !== 'off' ? vec4(sr.rgb, 1) : Fn(() => {
      const out = vec4(c).toVar();
      // A uniform's branch (uniform control flow: implicit-LOD sampling is allowed inside it).
      If(uSsrStrength.greaterThan(0), () => {
        const vp = getViewPosition(screenUV, depthOf().r, uProjInv).toVar();
        const V = vp.negate().normalize().toVar(), Nn = normal!.rgb.normalize().toVar();
        const ndotv = max(dot(Nn, V), 0.001).toVar();
        const sf = surf.rgb.toVar();
        const ab = dfgApprox(clamp(sf.g, 0.02, 1), ndotv);
        const w = clamp(sf.r.mul(ab.x).add(ab.y.mul(min(sf.r.mul(4), 1))), 0, 1).toVar();
        const ws = w.mul(uSsrStrength).toVar();
        // Where a wet-street SSR hit exists (`sf.b > 0.5`), attenuate painted street & neon streaks more strongly so nothing shows twice.
        const atten = mix(ws, clamp(ws.mul(1.65), 0, 0.94), sf.b).mul(sr.a);
        out.assign(vec4(out.rgb.mul(float(1).sub(atten)).add(sr.rgb.mul(ws)), out.a));
      });
      return out;
    })();
  }

  // ---- screen-space reflections, three.js: three's SSR, scaled by each surface's reflectivity (its "metalness"
  // input). v0.5.0's SSRPass blended toward the reflection; SSRNode returns the reflection already weighted.
  let ssrNode: ReturnType<typeof ssr> | null = null;
  if (ssrOn && !ssrRefined) {
    const refl = prePass!.getTextureNode('reflectivity') as N;
    // SSR reads the HDR-clamped frame: on stone that reflects a few percent, scattered hits on the neon ring's raw
    // emissive (24) would otherwise sparkle.
    const ssrInput = own(copyOf(finite(color, 3), 'SSR (three.js): source'));
    ssrNode = own(ssr(ssrInput, depthOf(), normal!, { metalnessNode: refl.r, roughnessNode: float(0.08), camera }));
    ssrNode.resolutionScale = 0.5;
    ssrNode.maxDistance.value = 14;
    ssrNode.thickness.value = 0.1;
    // SSRNode returns the reflection already weighted (reflectivity × distance falloff × Fresnel) with the hit's
    // distance in alpha. v0.5.0's SSRPass blended the frame TOWARD the reflection by that weight, so rebuild it here
    // and blend the same way; adding it on top washes the reflection out over bright wet stone.
    const sr = ssrNode as N, c = color;
    color = Fn(() => {
      const vp = getViewPosition(screenUV, depthOf().r, uProjInv).toVar();
      const I = vp.normalize().toVar(), Nn = normal!.rgb.normalize().toVar();
      const R = I.sub(Nn.mul(dot(I, Nn).mul(2)));
      const dPlane = sr.a.mul(abs(dot(I, Nn)));
      const att = clamp(float(1).sub(dPlane.div(14)), 0, 1);
      const w = refl.r.mul(att.mul(att)).mul(dot(I, R).add(1).div(2)).mul(step(1e-4, sr.a));
      return vec4(c.rgb.mul(float(1).sub(clamp(w, 0, 1).mul(uSsrStrength))).add(sr.rgb.mul(uSsrStrength)), c.a);
    })();
  }

  // ---- ambient occlusion: half-res GTAO + half-res separable bilateral denoiser (or opt-in quarter-res packed depth+normal + 4-tap bilateral upsample).
  let aoNode: ReturnType<typeof ao> | null = null;
  let aoTexNode: N = null;
  let aoDenoise: BilateralAoNode | null = null;
  if (aoOn) {
    const quarterAo = !!s.quarterAo;
    aoNode = own(ao(depthOf(), normal!, camera));
    aoNode.resolutionScale = quarterAo ? 0.25 : 0.5;
    aoNode.radius.value = 0.6;
    aoNode.distanceExponent.value = 1;
    aoNode.thickness.value = 1;
    aoNode.scale.value = 1.2;
    aoDenoise = own(new BilateralAoNode(aoNode.getTextureNode(), depthOf(), normal!, uProjInv, uNear, uFar, uCamWorld, uUnderWater, world.waterY, quarterAo));
    const aoBilat = aoDenoise as N;
    const aoValue = aoBilat.r;
    if (view === 'AO only') {
      color = vec4(vec3(aoValue), 1);
    } else if (batchE?.gi) {
      // F5: CoD WWII coloured multi-bounce interreflection AO A / (1 − ρ(1 − A)) + Uncharted 4 cone-intersection specular occlusion
      const c = color;
      const uAoMod = batchE.gi.uniforms.uAoModel;
      const uSpecO = batchE.gi.uniforms.uSpecOcc;
      color = Fn(() => {
        const a = aoValue.toVar();
        const c0 = c.rgb.toVar();
        // Estimate diffuse reflectance ρ from local lit colour (capped so interreflection never amplifies energy)
        const rho = clamp(c0.div(max(max(c0.r, max(c0.g, c0.b)), float(0.85))).mul(0.72), vec3(0.08), vec3(0.72));
        const multiBounce = vec3(a).div(max(vec3(1.0).sub(rho.mul(float(1.0).sub(a))), vec3(0.28)));
        const aoTint = mix(vec3(a), clamp(multiBounce, vec3(0.18), vec3(1.0)), uAoMod);
        // Directional cone-intersection specular occlusion tightens grazing specular inside dark crevices
        const specCone = clamp(pow(a, float(1.45)), 0.15, 1.0);
        const luma = dot(c0, vec3(0.2126, 0.7152, 0.0722));
        const hiSpec = smoothstep(0.65, 2.2, luma).mul(uSpecO);
        const occ = mix(aoTint, vec3(specCone), hiSpec.mul(0.55));
        return vec4(c0.mul(occ), c.a);
      })();
    } else {
      // A quarter-size one is brought up by depth in the picture itself: nothing may read its texture as it is.
      if (!quarterAo) aoTexNode = aoBilat;
      color = vec4(color.rgb.mul(aoValue), color.a);
    }
  }
  if (view === 'normals') color = vec4(normal!.rgb.mul(0.5).add(0.5), 1);
  // B5 debug: Show → quad utilisation visualizes 2×2 pixel quad depth/edge density (blue = efficient large surfaces,
  // orange/red = high sub-pixel edge/depth discontinuities where tiny triangles waste 2×2 GPU shading lanes).
  if (view === 'quad utilisation') {
    color = Fn(() => {
      const d = depthOf().r.toVar();
      const vp = getViewPosition(screenUV, select(d.greaterThanEqual(1), 0.9999, d), uProjInv).toVar();
      const dx = length(dFdx(vp)), dy = length(dFdy(vp));
      const disc = clamp(dx.add(dy).div(max(vp.z.negate().mul(0.018), 0.02)).sub(0.35), 0, 1).toVar();
      const heat = select(
        disc.lessThan(0.5),
        mix(vec3(0.05, 0.14, 0.42), vec3(0.14, 0.78, 0.35), disc.mul(2)),
        mix(vec3(0.14, 0.78, 0.35), vec3(0.98, 0.20, 0.08), disc.sub(0.5).mul(2)),
      );
      return vec4(select(d.greaterThanEqual(1), vec3(0.03, 0.05, 0.08), heat), 1);
    })();
  }

  yield 'post: ao and ssr';
  color = finite(color, cap);

  // ---- E5 (long-range terrain shadows beyond CSM) + E9 (half-res contact shadows) + v1.4.0 Virtual Shadow Maps (paged)
  let contactNode: ContactShadowsNode | null = null;
  if (contactOn) {
    contactNode = own(new ContactShadowsNode(flatPreDepth ?? depthOf(), uProj, uProjInv, uViewMat, uSunDir, uUnderNight, uUnderWater, !!flatPreDepth));
  }
  if ((contactNode || batchE?.terrainShadow || vsmPagesOn) && (final || vsmPagesView)) {
    const c = color;
    const tsTex = batchE?.terrainShadow?.texture ?? null;
    const cSh = contactNode as N;
    const vsm = vsmPagesOn ? batchE!.vsmPages! : null;
    color = Fn(() => {
      const d0 = depthOf().r.toVar();
      const isSky = d0.greaterThanEqual(0.9995);
      const vp0 = getViewPosition(screenUV, select(isSky, float(0.9999), d0), uProjInv).toVar();
      const wp0 = uCamWorld.mul(vec4(vp0, 1.0)).xyz.toVar();
      const camDist = length(wp0.sub(uCamPos)).toVar();
      const shade = float(1.0).toVar();

      if (vsm) {
        const nViewV: N = normalize(normal!.rgb.add(vec3(0, 0, 1e-4)));
        const worldNV = normalize(uCamWorld.mul(vec4(nViewV, 0.0)).xyz);
        const vsmRes: N = vsm.evalShadow({ wp: wp0, worldN: worldNV, sunDir: uSunDir, screenUv: screenUV, debugView: vsmPagesView });
        if (vsmPagesView) {
          const dbgCol: N = mix(c.rgb.mul(0.42), vsmRes.rgb, 0.65);
          return select(isSky, vec4(c.rgb.mul(0.25), 1.0), vec4(dbgCol, 1.0));
        }
        const sunUpV = smoothstep(0.01, 0.08, uSunDir.y).mul(float(1.0).sub(uUnderNight));
        const litFacing = smoothstep(-0.02, 0.06, dot(worldNV, uSunDir));
        const vsmDark = mix(float(0.24), float(1.0), vsmRes.r);
        shade.mulAssign(mix(float(1.0), vsmDark, sunUpV.mul(litFacing)));
      }

      // E5: Long-range terrain horizon shadow map fades in smoothly past 70 m where CSM ends (0 extra scene samplers!)
      if (tsTex && !vsmPagesView) {
        const sunUp = smoothstep(0.02, 0.14, uSunDir.y).mul(float(1.0).sub(uUnderNight));
        const farFade = smoothstep(65.0, 125.0, camDist).mul(uTerrainShOn).mul(sunUp);
        const tUv = wp0.xz.add(TERRAIN_HALF).div(TERRAIN_SIZE);
        const inB = tUv.x.greaterThan(0).and(tUv.x.lessThan(1)).and(tUv.y.greaterThan(0)).and(tUv.y.lessThan(1));
        const tSh = texture(tsTex, clamp(tUv, 0.002, 0.998)).level(float(0)).r;
        shade.mulAssign(mix(float(1.0), select(inB, tSh, float(1.0)), farFade));
      }
      if (cSh && !vsmPagesView) {
        shade.mulAssign(cSh.r);
      }
      return select(isSky, c, vec4(c.rgb.mul(shade), c.a));
    })();
  }

  // ---- E6 (Pavilion & Neon Area Lights) + E7 (Clustered / Stochastic / ReSTIR DI Festoon String Lights)
  let restirNode: RestirDiNode | null = null;
  if (restirOn && batchE) {
    restirNode = own(new RestirDiNode(
      batchE.extraLights!,
      flatPreDepth ?? depthOf(),
      flatPreNormal ?? normal!,
      uProjInv, uCamWorld, uCamPos, uUnderWater,
      restirDebugView,
      !!(flatPreDepth && flatPreNormal),
    ));
  }
  if (extraLightsOn && batchE) {
    const c = color;
    const rNode = restirNode as N;
    color = restirDebugView && rNode ? vec4(rNode.rgb, 1.0) : Fn(() => {
      const d0 = depthOf().r.toVar();
      const isSky = d0.greaterThanEqual(0.9995);
      const vp0 = getViewPosition(screenUV, select(isSky, float(0.9999), d0), uProjInv).toVar();
      const wp0 = uCamWorld.mul(vec4(vp0, 1.0)).xyz.toVar();
      const nView: N = normalize(normal!.rgb.add(vec3(0, 0, 1e-4)));
      const worldN = normalize(uCamWorld.mul(vec4(nView, 0.0)).xyz);
      const viewDir = normalize(uCamPos.sub(wp0));
      // Approximate diffuse reflectance from lit frame so extra lights tint stonework & cobbles naturally
      const approxAlb = clamp(c.rgb.mul(0.85).add(vec3(0.22)), 0.18, 0.92);
      const extraBase = batchE.extraLights!.evalLights({
        wp: wp0, worldN, viewDir, albedo: approxAlb, screenUv: screenUV, time: uTime, cellDebug: lightCellView,
      });
      const extra: N = rNode ? extraBase.add(rNode.rgb.mul(approxAlb)) : extraBase;
      if (lightCellView) return vec4(mix(c.rgb.mul(0.35), extra as N, 0.72) as N, 1.0);
      return select(isSky, c, vec4(c.rgb.add(extra.mul(float(1.0).sub(uUnderWater))), c.a));
    })();
  }

  // ---- Batch F (F1–F8): Indirect Lighting — Half-res Screen-Space GI + 8×3×8 SH Probe Grid + Global SDF fallback + F6 Probe Refit
  let giNode: ScreenSpaceGiNode | null = null;
  if (giOn && batchE?.gi) {
    const giSys = batchE.gi;
    const giDebug = giSourceView ? 'source' : giVolumesView ? 'volumes' : 'off';
    giNode = own(new ScreenSpaceGiNode(
      giSys, sceneColor, depthOf(), normal!,
      uProj, uProjInv, uViewMat, uCamWorld, uCamPos, uSkyCol, uSunDir, uSunCol, uTime, uUnderWater,
      giDebug,
    ));
    const c = color;
    const giOut = giNode as N;
    color = giDebug !== 'off' ? vec4(giOut.rgb, 1.0) : Fn(() => {
      const d0 = depthOf().r.toVar();
      const isSky = d0.greaterThanEqual(0.9995);
      const vp0 = getViewPosition(screenUV, select(isSky, float(0.9999), d0), uProjInv).toVar();
      const wp0 = uCamWorld.mul(vec4(vp0, 1.0)).xyz.toVar();
      const g = giOut.toVar();
      const dry = float(1.0).sub(underHere());
      const c0 = c.rgb.toVar();
      // Diffuse reflection of the indirect light: irradiance × the surface's own albedo (pre-pass MRT). It used to be
      // × the lit colour's hue, so a shaded surface under a blue sky took its bounce blue and red only bled as red
      // as the receiver already was.
      const alb = albedoTex!.rgb;
      // Fade GI gracefully past 85 m where far hills transition to atmospheric aerial perspective
      const distFade = float(1.0).sub(smoothstep(55.0, 95.0, vp0.z.negate()));
      const bounce = g.rgb.mul(alb).mul(GI_BOUNCE_GAIN).mul(giSys.uniforms.uStrength).mul(distFade).mul(dry);
      // F6: Reflection probe irradiance re-fit under the colonnade / pavilion interior volumes (localIrr / plazaProbeIrr)
      const localLuma = dot(g.rgb, vec3(0.2126, 0.7152, 0.0722));
      const irrRatio = clamp(localLuma.div(max(giSys.uniforms.uPlazaIrr, float(0.08))), 0.42, 1.15);
      const intMask = giSys.sdf.interiorTsl(wp0).mul(uProbeRefit).mul(dry);
      const refitMul = mix(float(1.0), irrRatio, intMask.mul(0.52));
      // Combine F5 local hemispherical occlusion (g.a), F6 interior probe re-fit, and F1/F4 multi-bounce indirect radiance
      const lit = c0.mul(mix(float(1.0), g.a, distFade.mul(dry).mul(0.45))).mul(refitMul).add(bounce);
      return select(isSky, c, vec4(lit, c.a));
    })();
  }

  // ---- G4: Screen-space Golubev 21-tap Fibonacci Disk-Sampled Burley Subsurface Scattering (masked to bust footprint)
  // Samples scenePass's existing color buffer directly (0 extra full-res RTTNode passes!).
  if (burleySssOn) {
    const c = color;
    // Precompute 21 Fibonacci disk offsets (radius in [0.12..1.0], golden angle) in JS at build time
    const sssTaps: [number, number, number][] = [];
    const goldenAng = 2.39996323;
    for (let i = 0; i < 21; i++) {
      const r = Math.pow((i + 0.5) / 21, 0.78);
      const a = i * goldenAng;
      sssTaps.push([Math.cos(a) * r, Math.sin(a) * r, r]);
    }
    color = Fn(() => {
      const d0 = depthOf().r.toVar();
      const isSky = d0.greaterThanEqual(0.9995);
      const vp0 = getViewPosition(screenUV, select(isSky, float(0.9999), d0), uProjInv).toVar();
      const wp0 = uCamWorld.mul(vec4(vp0, 1.0)).xyz.toVar();
      const distBust = length(wp0.sub(uBustPos)).toVar();
      const camDist = max(vp0.z.negate(), float(0.4)).toVar();
      // Tight 3D spherical mask around the Character Corner bust (0 cost outside bust pixels!)
      const mask = float(1.0).sub(smoothstep(0.46, 0.58, distBust)).mul(select(isSky, float(0.0), float(1.0))).toVar();
      const c0 = c.rgb.toVar();

      if (sssSamplesView) {
        // Show → SSS samples: cyan→rose = 21-tap active Burley footprint, dim grey = 0-tap skipped background
        const active = mask.greaterThan(0.05);
        const footprint = clamp(uSssMfp.div(camDist).mul(14.0), 0.0, 1.0);
        const heat = mix(vec3(0.08, 0.72, 0.92), vec3(0.98, 0.25, 0.42), footprint);
        return vec4(select(active, heat, c0.mul(0.28)), 1.0);
      }

      const outRgb = c0.toVar();
      If(mask.greaterThan(0.02).and(camDist.lessThan(18.0)), () => {
        // Per-pixel IGN rotation breaks any ring banding
        const px = screenUV.mul(vec2(1280.0, 720.0));
        const rot = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715))))).mul(6.2831853);
        const ca = cos(rot).toVar(), sa = sin(rot).toVar();
        // World-space mean free path (red scatters ~3.5× farther than green/blue in human skin: Golubev / Burley)
        // Tightened physical radius + depth-edge bilateral weighting keeps pores, eyes, nostrils & lips razor sharp!
        const radUv = clamp(uSssMfp.mul(0.011).div(camDist), 0.0008, 0.009).toVar();
        const dVec = vec3(1.0, 0.28, 0.14).mul(max(uSssMfp, 0.15)).toVar();
        const z0 = vp0.z.negate().toVar();

        const acc = c0.mul(0.55).toVar();
        const wAcc = vec3(0.55).toVar();
        for (const [ox, oy, rr] of sssTaps) {
          const rx = float(ox).mul(ca).sub(float(oy).mul(sa));
          const ry = float(ox).mul(sa).add(float(oy).mul(ca));
          const p = clamp(screenUV.add(vec2(rx.div(uAspect), ry).mul(radUv)), vec2(0.002), vec2(0.998));
          const sc = sceneColor.sample(p).level(float(0)).rgb;
          const sd = depthOf().sample(p).r;
          const sz = getViewPosition(p, select(sd.greaterThanEqual(1), float(0.9999), sd), uProjInv).z.negate();
          const zW = exp(abs(sz.sub(z0)).mul(22.0).negate());
          const rScaled = float(rr).mul(2.1);
          // Normalized Burley diffusion profile R(r) ∝ exp(-r/d) + exp(-r/(3d)) per RGB channel
          const burley = exp(rScaled.negate().div(dVec)).add(exp(rScaled.negate().div(dVec.mul(3.0)))).mul(zW);
          acc.addAssign(sc.mul(burley));
          wAcc.addAssign(burley);
        }
        const diffused = acc.div(max(wAcc, vec3(1e-4)));
        outRgb.assign(mix(c0, diffused, mask.mul(0.52)));
      });
      return vec4(outRgb, 1.0);
    })();
  }

  // ---- volumetric clouds (Batch C): quarter-res checkerboard march + half-res temporal reprojection,
  // composited cleanly onto sky pixels (respecting scenePass depth so NO_DEPTH horizon impostors never get
  // overdrawn by clouds, and masked strictly to Snell's window when submerged underwater!).
  let cloudsNode: VolumetricCloudsNode | null = null;
  const formation = final && clouds?.formation
    ? own(new FormationNode(clouds.formation, clouds, flatPreDepth ?? depthOf(), { projInv: uProjInv, camWorld: uCamWorld, camPos: uCamPos }, !!flatPreDepth, cloudsOn))
    : null;
  if (cloudsOn) {
    cloudsNode = own(new VolumetricCloudsNode(clouds!, flatPreDepth ?? depthOf(), { projInv: uProjInv, camWorld: uCamWorld, camPos: uCamPos }, cloudCostView, !!flatPreDepth));
    const sceneDepthTex = s.aa !== 'MSAA 4×' ? scenePass.getTextureNode('depth') as N : null;
    // Lightning: the scene pass drew the whole bolt on the sky, and `c · T` below dims it by the WHOLE ray's cloud,
    // including the deck far behind it. Its part in front of the clouds (below their base) is drawn again into its own
    // texture (sky/lightning.ts `front`; only while a bolt is lit) and added back as `front · (1 − T)`, which makes it
    // `front` in full; the in-cloud part stays dimmed by the cloud.
    const boltPass = final && clouds!.boltsFront ? own(new LateLayerPassNode(clouds!.boltsFront, camera, () => warming.on)) : null;
    if (boltPass) (boltPass as N).diagName = 'lightning in front of clouds';
    const boltTex = boltPass ? boltPass.getTextureNode('output') as N : null;
    const c = color, cl = cloudsNode as N;
    color = cloudCostView ? vec4(cl.rgb, 1) : Fn(() => {
      const d = depthOf().r;
      const dScene = sceneDepthTex ? sceneDepthTex.r : d;
      const isSkyAll = d.greaterThanEqual(CLOUD_SKY_DEPTH).and(dScene.greaterThanEqual(CLOUD_SKY_DEPTH));
      const showCloud = isSkyAll.or(uCamPos.y.greaterThan(clouds!.uniforms.baseAlt.sub(120.0)));
      const cv = cl.toVar();
      // When underwater, volumetric clouds are ONLY visible inside Snell's refraction window (dir.y > 0.60),
      // never drawn over the Total Internal Reflection liquid ceiling!
      const vpSky = getViewPosition(screenUV, float(0.9999), uProjInv);
      const dirSky = normalize(uCamWorld.mul(vec4(vpSky, 1.0)).xyz.sub(uCamPos));
      const snellMask = smoothstep(0.60, 0.80, dirSky.y);
      const uwCloudW = mix(float(1.0), snellMask.mul(0.55), underHere());
      if (formation) {
        const cell = (formation as N).toVar();
        const weight = select(showCloud, uwCloudW, float(0));
        const deck = vec4(cv.rgb.mul(weight), mix(float(1), cv.a, weight)).toVar();
        const layers = compositeCloudLayers(c.rgb, deck, cl.sampleInverseKm(screenUV), cell, formation.sampleMoments(screenUV));
        const sky = mix(layers, c.rgb.mul(deck.a).add(deck.rgb), underHere());
        // The front bolt compensates for the deck only. It still passes through the local weather.
        if (!boltTex) return vec4(sky, c.a);
        const restore = boltTex.rgb.mul(boltPass!.uOn).mul(float(1).sub(deck.a));
        return vec4(sky.add(restore.mul(mix(cell.a, float(1), underHere()))), c.a);
      }
      const overClouds: N = c.rgb.mul(cv.a).add(cv.rgb);
      const withBolt: N = boltTex ? overClouds.add(boltTex.rgb.mul(boltPass!.uOn).mul(float(1).sub(cv.a))) : overClouds;
      const comp = mix(c.rgb, withBolt, uwCloudW);
      return select(showCloud, vec4(comp, c.a), c);
    })();
  }

  yield 'post: lights and shadows';
  if (formation && !cloudsOn) {
    const background = color;
    color = Fn(() => {
      const cell = (formation as N).toVar();
      const over = background.rgb.mul(cell.a).add(cell.rgb);
      return vec4(mix(over, background.rgb, underHere()), background.a);
    })();
  }

  // ---- volumetric light: when Froxel Fog is also active (Ultra), fold VolShadow sun-shaft visibility directly into
  // FroxelFogNode (eliminating 3 redundant half-res VolumetricLightNode passes + double-fogging!). Keep standalone
  // VolumetricLightNode whenever froxelFog is off or Show → history length is being inspected.
  const volShadow = volOn ? own(new VolShadow(renderer)) : null;
  const volUnifiedInFroxels = volOn && froxelOn && s.view !== 'history length';
  const volStandalone = volOn && !volUnifiedInFroxels;
  const volNode = (volStandalone && volHistory) ? own(new VolumetricLightNode(vu, volShadow!.depth, depthOf())) : null;
  if (volStandalone) {
    const c = color, baseFog = !!s.fog && !froxelOn;
    const L: N = volNode ?? volumetricFull(vu, volShadow!.depth, depthOf());
    color = Fn(() => {
      const d = depthOf().r;
      const vp = getViewPosition(screenUV, select(d.greaterThanEqual(1), 0.9999, d), uProjInv);
      const wp = uCamWorld.mul(vec4(vp, 1)).xyz;
      const ray = wp.sub(uCamPos);
      const dist = length(ray).toVar();
      const dir = ray.div(dist).toVar();
      const l = L.toVar();
      // The haze also dims what is behind it (extinction), which is what makes lit beams stand out.
      const shaftScale = froxelOn ? float(0.38) : float(1.0);
      const lit = c.rgb.mul(mix(1, l.a, uVolStrength.mul(shaftScale))).toVar();
      if (!baseFog) return vec4(lit.add(l.rgb.mul(shaftScale)), c.a);
      // Height fog as below, but the sun's share of it now comes from the shafts (with shadows): no flat glow.
      const amount = heightFogAmount(dist, dir.y);
      const f = float(1).sub(exp(amount.negate()));
      return vec4(select(d.greaterThanEqual(1), lit, mix(lit, uFogCol, f)).add(l.rgb), c.a);
    })();
  }

  // ---- 6.25: far fog, the froxels' medium ray-marched past their 180 m (applied first: it lies behind them).
  let farFogNode: FarFogNode | null = null;
  if (froxelOn && final && s.farFog !== false) {
    farFogNode = own(new FarFogNode(fu, flatPreDepth ?? depthOf(), clouds, batchE?.terrainShadow?.texture ?? null, !!flatPreDepth));
    const c = color, ff = farFogNode as N;
    color = Fn(() => {
      const fv = ff.toVar();
      const dry = float(1.0).sub(underHere());
      return vec4(c.rgb.mul(mix(float(1.0), fv.a, dry)).add(fv.rgb.mul(dry)), c.a);
    })();
  }

  // ---- E2: 3D Froxel Volumetric Fog (64×36×32 packed atlas: lake basin mist + sun/lamp/campfire scattering + unified sun shafts)
  let froxelNode: FroxelFogNode | null = null;
  if (froxelOn) {
    froxelNode = own(new FroxelFogNode(
      world, fu, depthOf(), clouds, batchE?.terrainShadow?.texture ?? null, froxelSliceView,
      volUnifiedInFroxels ? volShadow!.depth : null,
    ));
    const c = color, fr = froxelNode as N;
    color = froxelSliceView ? vec4(fr.rgb, 1.0) : Fn(() => {
      const fv = fr.toVar();
      const dry = float(1.0).sub(underHere());
      const trans = mix(float(1.0), clamp(fv.a, 0.0, 1.0), dry);
      const scat = fv.rgb.mul(dry);
      return vec4(c.rgb.mul(trans).add(scat), c.a);
    })();
  }

  // ---- exponential height fog with a glow toward the sun, integrated along each pixel's ray.
  if (s.fog && final && !volOn && !froxelOn) {
    const c = color;
    color = Fn(() => {
      const d = depthOf().r;
      const vp = getViewPosition(screenUV, d, uProjInv);
      const wp = uCamWorld.mul(vec4(vp, 1)).xyz;
      const ray = wp.sub(uCamPos);
      const dist = length(ray).toVar();
      const dir = ray.div(dist).toVar();
      const amount = heightFogAmount(dist, dir.y);
      const f = float(1).sub(exp(amount.negate()));
      const mu: N = max(dot(dir, uSunDir), 0);
      const fc = (uFogCol as N).add((uSunCol as N).mul(pow(mu, 8).mul(0.25).add(pow(mu, 48).mul(0.9))));
      // Suppress dry-air height fog while submerged so the underwater Beer-Lambert medium takes over cleanly.
      const dryF = f.mul(float(1).sub(underHere()));
      return select(d.greaterThanEqual(1), c, vec4(mix(c.rgb, fc, dryF), c.a));
    })();
  }

  // ---- mist over the horizon, for a storm at sea. Only in the shader when a game asks for it: every other game keeps its own.
  if (s.horizonHaze && final) {
    const c = color;
    color = Fn(() => {
      const col = c.toVar();
      If(uHorizonHaze.greaterThan(0.001), () => {
        const d = depthOf().r;
        const isSky = d.greaterThanEqual(CLOUD_SKY_DEPTH);
        const vp = getViewPosition(screenUV, select(isSky, float(0.9999), d), uProjInv);
        const wp = uCamWorld.mul(vec4(vp, 1)).xyz;
        const ray = wp.sub(uCamPos);
        const dist = length(ray);
        const dir = ray.div(max(dist, 1e-4));
        const seaMist = select(isSky, float(0), smoothstep(220.0, 960.0, dist));
        const skyBand = select(isSky, pow(smoothstep(0.42, 0.0, max(dir.y, 0.0)), float(2.05)), smoothstep(0.065, -0.005, dir.y).mul(smoothstep(180.0, 560.0, dist)));
        const veil = max(seaMist.mul(0.96), skyBand.mul(0.92)).mul(uHorizonHaze).mul(float(1).sub(underHere())).clamp(0.0, 1.0);
        col.rgb.assign(mix(col.rgb, uHorizonHazeCol, veil));
      });
      return col;
    })();
  }

  // ---- god rays: half-res 24-step radial march toward the sun on screen; skipped on GPU when sun is off-screen/night.
  let godRaysNode: GodRaysNode | null = null;
  if (s.godrays && final) {
    const c = color;
    const cn = cloudsNode;
    const transmission = cn || formation ? (uv: N) => {
      const deck = cn ? cn.sampleOutput(uv).a : float(1);
      return formation ? deck.mul(formation.sampleOutput(uv).a) : deck;
    } : null;
    godRaysNode = own(new GodRaysNode(flatPreDepth ?? depthOf(), uSunUv, uAspect, uGodStrength, !!flatPreDepth, transmission, uGodSpread));
    const rays = godRaysNode as N;
    color = Fn(() => {
      const add = select(uGodStrength.greaterThan(0.001), uGodCol.mul(rays.r).mul(uGodStrength), vec3(0));
      return vec4(c.rgb.add(add), c.a);
    })();
  }

  // ---- E3 + E4 + v1.3.0: Lakeside campfire volumetric smoke plume (3D Stam Compute Fluid or analytic, Moment vs Beer)
  if (final || fluidVelocityView) {
    const c = color;
    const f3d = batchE?.fluid3d ?? null;
    color = Fn(() => {
      const d = depthOf().r.toVar();
      const isSky = d.greaterThanEqual(0.9995);
      const vp = getViewPosition(screenUV, select(isSky, float(0.9999), d), uProjInv).toVar();
      const wp = uCamWorld.mul(vec4(vp, 1.0)).xyz;
      const ray = wp.sub(uCamPos);
      const rawDist = length(ray).toVar();
      const dir = ray.div(max(rawDist, 1e-4));
      const sceneDist = select(isSky, float(2000.0), rawDist);
      const sm = campfireSmokeMarch({
        camPos: uCamPos, dir, sceneDist, sunDir: uSunDir, sunCol: uSunCol, skyCol: uSkyCol,
        time: uTime, wind: uWind,
        enabled: fluidVelocityView ? float(1.0) : uSmokeOn.mul(float(1.0).sub(underHere())),
        momentShadow: uSmokeMoment, fireIntensity: uFireIntensity, screenUv: screenUV,
        fluidAtlas: f3d?.atlasTex ?? null,
        fluidEnabled: f3d ? (fluidVelocityView ? float(1.0) : f3d.uEnabled) : float(0.0),
        fluidDebug: fluidVelocityView,
      }).toVar();
      const baseRgb = fluidVelocityView ? c.rgb.mul(0.28) : c.rgb;
      return vec4(baseRgb.mul(sm.a).add(sm.rgb), c.a);
    })();
  }

  // ---- underwater view shader: clear sunlit foreground, Beer-Lambert spectral absorption, pelagic sapphire-cyan
  // depth scatter respecting Snell's window, 12-step 3D world-space volumetric sun shafts, and waterline meniscus
  // (0 cost when above water).
  if (final) {
    const c = color;
    color = Fn(() => {
      const out = c.toVar();
      If(underHere().greaterThan(0.001), () => {
        const uw = underHere().toVar();
        const d = depthOf().r.toVar();
        const isSky = d.greaterThanEqual(0.9995);
        const vp = getViewPosition(screenUV, select(isSky, float(0.9999), d), uProjInv).toVar();
        const wp = uCamWorld.mul(vec4(vp, 1)).xyz;
        const ray = wp.sub(uCamPos);
        const rawDist = length(ray).toVar();
        const dir = ray.div(max(rawDist, 1e-4)).toVar();
        // Clamp optical path at the water surface plane (`WATER_Y`) whenever looking upward: crestWater is on NO_DEPTH,
        // so without this clamp, dry hills/colonnade behind the surface would apply 40+ m of fog to a 4 m overhead wave!
        const distToSurf = max(float(world.waterY).sub(uCamPos.y).div(max(dir.y, 0.02)), float(0.4)).toVar();
        const hitSurf = dir.y.greaterThan(0.015).and(distToSurf.lessThan(rawDist));
        const atSurf = isSky.or(hitSurf).toVar();
        // (With a waterline the surface is in the depth itself; what lies beyond everything fades out in the haze.)
        const dist = (waterline ? select(isSky, float(400.0), rawDist) : select(atSurf, min(distToSurf, float(28.0)), rawDist)).toVar();

        // Physically-based Beer-Lambert underwater spectral absorption:
        // red vanishes in ~5 m, green ~18 m, blue-cyan travels farthest — foreground (0–5 m) stays clear and crisp.
        const atten = exp((waterKind ? dist.mul(waterKind.w) : dist).negate().mul(vec3(0.19, 0.055, 0.032))).toVar();
        const sunUp = smoothstep(-0.04, 0.16, uSunDir.y).mul(float(1).sub(uUnderNight)).toVar();
        const depthDim = exp(uUnderDepth.negate().mul(0.14)).toVar();
        // Snell-refracted underwater sun direction (snell sin θ_w = sin θ_a / 1.333 bends sun steeper overhead).
        const sunRefr = normalize(vec3(uSunDir.x.mul(0.75), max(uSunDir.y, 0.28), uSunDir.z.mul(0.75))).toVar();
        const sunAlign = max(dot(dir, sunRefr), 0.0).toVar();

        // Pelagic colour gradient (matching real clear sunlit water: bright aqua-cyan above → cerulean horizon → deep sapphire below).
        const dayBoost = float(0.24).add(sunUp.mul(0.86));
        const topScatter = (waterline ? vec3(0.03, 0.2, 0.26) : vec3(0.020, 0.38, 0.50)).mul(depthDim).mul(dayBoost);
        const midScatter = (waterline ? vec3(0.012, 0.11, 0.165) : vec3(0.008, 0.15, 0.27)).mul(depthDim).mul(dayBoost);
        const botScatter = vec3(0.002, 0.032, 0.088).mul(dayBoost);
        const upGrad = clamp(dir.y.mul(0.5).add(0.5), 0.0, 1.0).toVar();
        const baseFog = mix(mix(botScatter, midScatter, smoothstep(0.0, 0.55, upGrad)), topScatter, smoothstep(0.45, 1.0, upGrad));
        const sunScatter = (uSunCol as N).mul(vec3(0.22, 0.62, 0.72))
          .mul(pow(sunAlign, 4.0).mul(0.45).add(pow(sunAlign, 18.0).mul(0.75)))
          .mul(sunUp).mul(depthDim);
        const waterFog: N = (waterKind ? baseFog.add(sunScatter).mul(waterKind.rgb) : baseFog.add(sunScatter)).toVar();

        // Clear foreground (0–1 m nearly zero fog) ramping smoothly into rich blue depth; Snell's window & near overhead
        // TIR waves stay crisp and high-contrast while distant underwater horizon fades into pelagic blue.
        const upClear = smoothstep(0.28, 0.68, dir.y);
        const effDist: N = waterKind ? max(dist.sub(0.8), 0.0).mul(waterKind.w) : max(dist.sub(0.8), 0.0);
        const surfFog = clamp(float(1.0).sub(exp(effDist.negate().mul(0.036))).mul(mix(float(1.0), float(0.18), upClear)), 0.0, waterline ? 1.0 : 0.88);
        const fogAmount = select(
          atSurf,
          surfFog,
          float(1.0).sub(exp(effDist.negate().mul(0.046))),
        );
        // (Another kind of water takes its own colours out of what is seen through it.)
        const through: N = waterKind ? atten.mul(mix(vec3(1), min(waterKind.rgb, vec3(1)), float(1).sub(exp(dist.mul(waterKind.w).mul(-0.25))))) : atten;
        const absorbed = out.rgb.mul(mix(vec3(1), through, uw));
        const fogged = mix(absorbed, waterFog, fogAmount.mul(uw)).toVar();

        // 16-step 3D world-space volumetric underwater crepuscular sun shafts radiating down from surface waves!
        // Uses Jimenez Interleaved Gradient Noise for silky smooth jitter with zero static speckle.
        If(sunUp.greaterThan(0.01), () => {
          const maxRay = min(dist, float(28.0)).toVar();
          const px = (waterline ? screenCoordinate.xy : screenUV.mul(vec2(1280.0, 720.0))).add(fract(uTime.mul(17.3)).mul(5.588238));
          const noise = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715)))));
          // (The steps are finer than the shafts: without anti-aliasing over time a little noise is enough.)
          const jitter = waterline ? noise.mul(0.4).add(0.3) : noise;
          const steps = waterline ? 24 : 16;
          const stepLen = maxRay.div(steps).toVar();
          const driftA = vec2(uTime.mul(0.14), uTime.mul(-0.09));
          const driftB = vec2(uTime.mul(-0.11), uTime.mul(0.16));
          const beamAcc = float(0.0).toVar();
          Loop(steps, ({ i }) => {
            const t = float(i).add(jitter).mul(stepLen).add(0.35).toVar();
            const pos = uCamPos.add(dir.mul(t)).toVar();
            const sub = float(world.waterY).sub(pos.y).toVar();
            If(sub.greaterThan(0.02), () => {
              // Project sample point upward along refracted sunlight to the rippling water surface plane.
              const surfXZ = pos.xz.add(sunRefr.xz.mul(sub.div(sunRefr.y))).toVar();
              const n1 = fxNoise(surfXZ.mul(0.24).add(driftA));
              const n2 = fxNoise(surfXZ.mul(0.42).add(driftB));
              const causticCol = pow(float(1.0).sub(clamp(abs(n1.sub(n2)).mul(2.5), 0.0, 1.0)), 3.2);
              const att = exp(sub.negate().mul(0.22)).mul(exp(t.negate().mul(0.052)));
              beamAcc.addAssign(causticCol.mul(att).mul(stepLen));
            });
          });
          // Forward-scattering Henyey-Greenstein phase (g = 0.56) so beams flare brilliantly toward the sun.
          const g = float(0.56);
          const g2 = g.mul(g);
          const hg = float(1.0).sub(g2).div(pow(max(float(1.0).add(g2).sub(g.mul(2.0).mul(sunAlign)), 0.08), 1.5)).mul(0.22);
          const shaftTint = mix(vec3(0.22, 0.80, 0.94), vec3(0.88, 0.99, 1.0), pow(sunAlign, 2.5)).mul(uSunCol as N);
          const shafts = shaftTint.mul(beamAcc).mul(float(0.20).add(hg.mul(1.05))).mul(sunUp).mul(depthDim).mul(waterKind ? waterKind.rgb.mul(0.42).div(waterKind.w) : 0.42);
          fogged.addAssign(shafts.mul(uw));
        });

        // Subtle aquatic rim darkening + crisp cyan-white meniscus band right as the lens crosses the water surface.
        const cc = screenUV.sub(0.5);
        const rim = smoothstep(0.28, 0.88, length(cc.mul(vec2(uAspect, 1))));
        fogged.mulAssign(float(1).sub(rim.mul(0.22).mul(uw)));
        const crossing = uw.mul(float(1).sub(uw)).mul(4.0);
        const meniscusWave = sin(screenUV.x.mul(18.0).add(uTime.mul(4.5))).mul(0.022);
        const meniscusLine = exp(pow(screenUV.y.sub(0.5).add(meniscusWave).mul(14.0), 2.0).negate());
        fogged.addAssign(vec3(0.58, 0.92, 1.0).mul(meniscusLine).mul(crossing).mul(0.65));

        out.assign(vec4(fogged, out.a));
      });
      return out;
    })();
  }

  /** 6.17.3: motion blur's texture pass (full size only while the blur is on). */
  yield 'post: clouds and fog';
  let mbSrc: { renderTarget: THREE.RenderTarget } | null = null;
  let lateSrc: { renderTarget: THREE.RenderTarget } | null = null;
  const uLateColorOn = uniform(1);
  /** Bloom reads the late layer's copy of the picture, so it is drawn every frame. */
  let bloomReadsCopy = false;
  /** The late layer's copy of the picture: whole while something reads it, else one pixel. */
  const holdLateCopy = (): void => {
    if (lateSrc && late) {
      const need = bloomReadsCopy || (late.sceneColorNeeded ?? true)
        || (motionOn && uMotion.value > 0)
        || (uSmokeOn.value > 0)
        || (uUnderWater.value > 0.001)
        || (!!s.horizonHaze && uHorizonHaze.value > 0.001)
        || (!!s.godrays && uGodStrength.value > 0.001)
        || warmingUp();
      const rt = lateSrc.renderTarget;
      if (need) rt.viewport.set(0, 0, rt.width, rt.height);
      else rt.viewport.set(0, 0, 1, 1);
      uLateColorOn.value = need ? 1 : 0;
    }
  };
  const movers = moversOn ? own(new MoverVelocity(scene, camera, outputOpts.movers!, () => { installPrePassSlim(); return unlit(); }, outputOpts.spareMover)) : null;
  // ---- temporal anti-aliasing / temporal upsampling (TAAU): Halton jitter + native-resolution velocity history
  let taaNode: ReturnType<typeof traa> | null = null;
  let taauNode: TaauNode | null = null;
  if (taauOn) {
    const taauSrc: N = color?.isTextureNode ? color : typeof color?.getTextureNode === 'function' ? color.getTextureNode() : own(convertToTexture(color));
    taauNode = own(new TaauNode(taauSrc, vel!, uFsrSharp));
    taauNode.setInternalScale(taauScale);
    color = taauNode as N;
  } else if (taaOn) {
    // three's helpers wrap their input in a texture copy that nothing disposes: make it here, owned.
    taaNode = own(traa(own(convertToTexture(color)), scenePass.getTextureNode('depth'), vel!, camera));
    // Tighter velocity rejection (default 128 px kept ~65% stale history on 40 px pans at ultrawide/4K) and stricter
    // depth disocclusion rejection so moving past silhouettes (colonnade, lamp posts) never leaves ghost trails.
    taaNode.maxVelocityLength = 24;
    taaNode.depthThreshold = 0.0002;
    color = taaNode as N;
  }

  // ---- camera motion blur: 10 taps along each pixel's screen motion since last frame, capped.
  if (motionOn) {
    // 6.21.0: idle, its 1×1 viewport no longer clears the whole target first (−0.14 ms on High on a P1000).
    const src = own(copyOf(color, 'motion blur: source')) as N;
    mbSrc = src;
    const upstream = color;
    /** The screen motion at this pixel since the last frame, in NDC (y up). */
    const motionHere = (): N => {
      if (!movers) return vel!.sample(screenUV).xy;
      const at = getViewPosition(screenUV, (scenePass.getTextureNode('depth') as N).sample(screenUV).r, uProjInv).toVar();
      const was = (uToLast as N).mul(vec4(at, 1)).toVar();
      const byCamera = vec2(screenUV.x, float(1).sub(screenUV.y)).mul(2).sub(1).sub(was.xy.div(max(was.w, 0.01)));
      const own = (texture(movers.texture) as N).sample(screenUV).toVar();
      // A mover is what is seen here only if it is as far away as the picture is: nothing stands in front of it.
      return select(abs(own.z.add(at.z)).lessThan(at.z.mul(-0.02).add(0.05)), own.xy, byCamera);
    };
    color = Fn(() => {
      const out = vec4(0).toVar();
      // 6.17.3: a latched motion blur at strength 0 (standing, slow) shrinks its texture pass to a pixel (`mbSrc`) and
      // passes the frame through: ~0.5 ms on High at 1280×720 on a P1000. A uniform's branch: uniform control flow.
      If(uMotion.greaterThan(0), () => {
        // Velocity is in NDC (y up); screen UVs run down, so flip y and halve.
        const v = motionHere().mul(vec2(0.5, -0.5)).mul(uMotion).toVar();
        const len = length(v);
        v.assign(select(len.greaterThan(0.08), v.mul(float(0.08).div(len)), v));
        const sum = vec3(0).toVar();
        for (let i = 0; i < 10; i++) sum.addAssign(src.sample(screenUV.sub(v.mul(i / 9 - 0.5))).rgb);
        out.assign(vec4(sum.div(10), 1));
      }).Else(() => {
        out.assign(vec4(upstream.rgb, 1));
      });
      return out;
    })();
  }

  // ---- late layer (lateLayer.ts): effects drawn after TAA and motion blur, so they write no velocity and never enter
  // the TAA history; composited premultiplied-over in HDR, before DoF, bloom and tone mapping.
  /** 6.21.0: the late layer's composite read at any UV, when both its parts are textures (for bloom: no copy). */
  let lateAt: ((at: N) => N) | null = null;
  if (late && final) {
    late.sceneDepth.value = (depthOf() as N).value;
    if (late.sceneClouds) {
      if (cloudsNode) cloudsNode.followOutput(late.sceneClouds);
      else late.sceneClouds.value = clearSkyTexture();
    }
    // When nothing between scenePass and late changes the image (apart from idle motion blur / smoke / underwater),
    // shrinking `late layer: scene colour` to 1×1 while no effect reads it (`sceneColorNeeded === false`) skips a
    // full-screen HDR copy without rebuilding pipelines. Phone/Low/Medium have `sceneColor === null` (untouched).
    const directColorAt: ((at: N) => N) | null =
      !ssrOn && !giOn && !batchE?.terrainShadow && !vsmPagesOn && !contactNode
      && !restirOn && !extraLightsOn && !burleySssOn && !cloudsOn && !formation && !volStandalone
      && !froxelOn && !s.fog && !taaOn && !taauOn && !fluidVelocityView
      && (!aoOn || !!aoTexNode)
        ? (at: N) => {
            const c = sceneColor.sample(at);
            const lit = aoTexNode ? vec4(c.rgb.mul(aoTexNode.sample(at).r), c.a) : c;
            return finite(lit, cap);
          }
        : null;
    if (late.sceneColor) {
      const src = own(copyOf(color, 'late layer: scene colour')) as N;
      late.sceneColor.value = src.value;
      if (directColorAt) lateSrc = src;
      color = src;
    }
    const latePass = own(new LateLayerPassNode(late, camera, () => warming.on));
    const lt = latePass.getTextureNode('output') as N;
    const on = latePass.uOn;
    const base = color;
    if (lateSrc && directColorAt) {
      const direct = directColorAt;
      color = Fn(() => {
        const c = vec4(0).toVar();
        If(uLateColorOn.greaterThan(0), () => {
          c.assign(base.sample(screenUV));
        }).Else(() => {
          c.assign(direct(screenUV));
        });
        If(on.greaterThan(0), () => {
          const l = lt.sample(screenUV);
          c.assign(vec4(c.rgb.mul(float(1).sub(l.a.mul(on))).add(l.rgb.mul(on)), c.a));
        });
        return c;
      })();
      // Always from the copy, which bloom keeps drawn (`lateNeeded`): its taps fall between pixels, where `direct` would
      // blend first and clamp after. Working out every clamped pixel instead cost more than the copy (P1000: +0.14 ms).
      lateAt = (at: N) => {
        const c = vec4(base.sample(at)).toVar();
        If(on.greaterThan(0), () => {
          const l = lt.sample(at);
          c.assign(vec4(c.rgb.mul(float(1).sub(l.a.mul(on))).add(l.rgb.mul(on)), c.a));
        });
        return c;
      };
    } else {
      color = vec4(base.rgb.mul(float(1).sub(lt.a.mul(on))).add(lt.rgb.mul(on)), base.a);
      if (late.sceneColor) {
        // The layer's texture is read only while it drew this frame (a uniform's branch: uniform control flow).
        lateAt = (at: N) => {
          const c = vec4(base.sample(at)).toVar();
          If(on.greaterThan(0), () => {
            const l = lt.sample(at);
            c.assign(vec4(c.rgb.mul(float(1).sub(l.a.mul(on))).add(l.rgb.mul(on)), c.a));
          });
          return c;
        };
      }
    }
  }
  const lateComposite = color;

  // ---- I1: Depth of Field (`cinematic bokeh` physical f-stop + polygonal aperture vs three's built-in DoF, plus Show → CoC tiles)
  yield 'post: late and temporal';
  let cinDofNode: CinematicDofNode | null = null;
  if ((dofMode === 'cinematic bokeh' && final) || cocTilesView) {
    const dofSrc = own(convertToTexture(color));
    cinDofNode = own(new CinematicDofNode(dofSrc, depthOf(), uProjInv, uFocus, uDofFstop, uDofBlades, uAspect, cocTilesView));
    color = cinDofNode as N;
  } else if (dofMode === 'three.js' && final) {
    color = own(dof(own(convertToTexture(color)), prePass!.getViewZNode() as N, uFocus, float(9), float(1.2))) as N;
  }

  // ---- bloom
  let thresholdBloom: ReturnType<typeof bloom> | null = null;
  let energyBloomNode: EnergyBloomNode | null = null;
  if (s.bloom === 'threshold' && final) {
    // Bake upstream shader work (fog, 40-tap god rays, SSR blend) once so BloomNode's high-pass and the final
    // composite don't evaluate the whole graph twice.
    if (!color?.isTextureNode && typeof color?.getTextureNode !== 'function') color = own(convertToTexture(color));
    // At a quarter of the screen, where v0.5.0's UnrealBloomPass started its mip chain (given half the size, it
    // halves again): the same glow radius in screen pixels.
    thresholdBloom = own(bloom(color, 0.45, 0.35, 1.8).setResolutionScale(0.25));
    color = color.add(thresholdBloom as N);
  } else if (s.bloom === 'energy-conserving' && final) {
    // 6.21.0: straight after the late layer (no DoF between), bloom reads the composite's two textures where it needs
    // them, not a full-resolution copy of it. Local tone mapping wants that copy (its blur base), so keeps it.
    const sampleSource = lateAt && color === lateComposite && localToneMode === 'off' && !baseDetailView ? lateAt : undefined;
    energyBloomNode = own(new EnergyBloomNode(color, 6, outputOpts.bloomThreshold ? 'threshold' : 'energy', sampleSource));
    bloomReadsCopy = !!sampleSource;
    energyBloomNode.skipClears = noClears;
    color = energyBloomNode as unknown as N;
  }

  // ---- The game's own lights (`deferredLight`), after bloom: they don't bloom, and neither pass grows by their code.
  const gameLight = final && flatPreDepth && flatPreNormal ? outputOpts.deferredLight?.(flatPreDepth, flatPreNormal, uProjInv, uCamWorld, uCamPos) ?? null : null;
  if (gameLight) {
    const hl = (own(new HalfResLightNode(gameLight.light)) as N).toVar();
    const lit = vec4(color).toVar();
    // What the picture shows of the surface's colour: its hue, held back where there is little to see it by.
    const most = max(max(lit.r, lit.g), lit.b).toVar();
    const seen: N = gameLight.white ? lit.rgb.div(max(vec3(gameLight.white), 0.08)).toVar() : lit.rgb;
    const hue = mix(vec3(1), seen.div(max(max(seen.r, seen.g), seen.b).add(0.01)), 0.7);
    const albedo = hue.mul(clamp(most.mul(2.4).add(0.14), 0.14, 1.15));
    color = vec4(lit.rgb.add(albedo.mul(hl.rgb)).add(vec3(0.95, 0.92, 0.86).mul(hl.a)), lit.a);
  }

  // ---- H3: Software VRS (Drobot Weber-Fechner contrast & depth-edge rate classifier + edge-aware reconstruction)
  let vrsNode: SoftwareVrsNode | null = null;
  if (vrsOn && batchE?.batchH) {
    const vrsSrc = own(convertToTexture(color));
    vrsNode = own(new SoftwareVrsNode(vrsSrc, depthOf(), batchE.batchH.uniforms.uVrsThreshold, batchE.batchH.uniforms.uVrsRecon, vrsRateView));
    color = vrsNode as N;
  }

  // ---- H4 / H6 debug views: tile shader (16×16 feature classification), HW vs SW raster, and decoupled particle light atlas
  if ((tileShaderView || hwSwRasterView || particleAtlasView) && batchE?.batchH) {
    const hMode = tileShaderView ? 'tile shader' : hwSwRasterView ? 'HW vs SW raster' : 'particle light atlas';
    color = buildBatchHDebugNode({
      mode: hMode,
      sceneColor,
      depthTex: depthOf(),
      uProjInv,
      uCamWorld,
      atlasTex: batchE.batchH.particleAtlasTex,
    });
  }

  // ---- I2: Local Tonemapping (Ghost of Tsushima bilateral grid / log-bilateral / GI-based + Show → base / detail layers)
  // Reuses EnergyBloomNode's existing pre-bloom texture (or any upstream TextureNode) for the 1/8-res bilateral base grid
  // so Ultra & High avoid an extra full-resolution RTTNode copy every frame.
  let localToneNode: LocalTonemapNode | null = null;
  if ((localToneMode !== 'off' && final) || baseDetailView) {
    let blurTex: N = null;
    let ensureBlurReady: ((frame: THREE.NodeFrame) => void) | undefined;
    if (energyBloomNode && !vrsNode && !tileShaderView && !hwSwRasterView && !particleAtlasView) {
      blurTex = energyBloomNode.getSourceTextureNode();
      const eb = energyBloomNode;
      ensureBlurReady = (frame) => { eb.updateBefore(frame); };
    } else if (color?.isTextureNode) {
      blurTex = color;
    } else if (typeof color?.getTextureNode === 'function') {
      blurTex = color.getTextureNode();
    } else {
      blurTex = own(convertToTexture(color));
    }
    localToneNode = own(new LocalTonemapNode(color, blurTex, uLocalToneMode, uLocalContrast, baseDetailView, ensureBlurReady));
    color = localToneNode as N;
  }

  // ---- I3: Working Colour Space (Rec.709 / ACEScg / Ghost custom) + Bradford CAT White Balance before filmic tone mapping
  if (final) {
    const c = color;
    color = vec4(applyColourSpaceAndWb(c.rgb, uToneSpace, uWbGain), c.a);
  }

  // ---- tone mapping and the output colour space, then display-space grading, AA, and lens touches.
  const hdrOpts = outputOpts.hdr && final && !baseDetailView && !cocTilesView && !upscaleAnalysisView && !taaRejectionView ? outputOpts.hdr : null;
  let hdrGain: N = null;
  if (hdrOpts) {
    if (hdrOpts.view) {
      color = hdrExposureViewNode(color.rgb, hdrOpts.exposureNoFlash);
    } else {
      // Compute log HDR gain OUTSIDE renderOutput (three's RenderOutputNode premultiplies RGB by alpha!).
      hdrGain = hdrGainNode(color.rgb, hdrOpts.exposureNoFlash, hdrOpts.start, hdrOpts.top);
      color = vec4(color.rgb, 1.0);
    }
  }
  if (!baseDetailView && !cocTilesView && !upscaleAnalysisView && !taaRejectionView && !hdrOpts?.view) {
    // A game's own tone curve (PostOutputOptions.toneMap) replaces the renderer's; the colour-space transfer stays.
    color = outputOpts.toneMap && final ? renderOutput(outputOpts.toneMap(color), THREE.NoToneMapping) : renderOutput(color);
    if (hdrGain) {
      const rgbOut = color.rgb;
      color = vec4(rgbOut, hdrGain);
    }
  }
  const grade = GRADES[String(s.grade)] ?? GRADES.off;
  // Apply colour grading & scotopic Purkinje shift inline before AA (0 extra RTT copies!).
  if ((s.grade !== 'off' || s.nightLook === 'Purkinje') && final && !hdrOpts?.view) {
    const c0 = color;
    const v3 = (a: number[]) => vec3(a[0], a[1], a[2]);
    color = Fn(() => {
      const c = c0.rgb.toVar();
      c.assign(c.mul(v3(grade.gain)).add(v3(grade.lift).mul(float(1).sub(c))));
      c.assign(pow(max(c, vec3(0)), float(1).div(v3(grade.gamma))));
      const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c.assign(mix(vec3(l), c, grade.sat));
      c.assign(c.sub(0.5).mul(grade.contrast).add(0.5));
      // E8: Scotopic Purkinje night shift (desaturates dark shadows toward cool silver-blue rod vision while keeping warm lights)
      const purkWeight = uPurkinje.mul(smoothstep(0.35, 0.9, uUnderNight)).mul(float(1.0).sub(smoothstep(0.18, 0.65, l)));
      const rodCol = vec3(l.mul(0.72), l.mul(0.88), l.mul(1.22));
      c.assign(mix(c, rodCol, purkWeight.mul(0.75)));
      return vec4(clamp(c, 0, 1) as N, hdrGain ? c0.a : float(1.0));
    })();
  }
  // Smooth dark skies & gradients: TPDF IGN 8-bit dithering after output encoding and before 8-bit AA/swapchain write.
  if (outputOpts.skyDither !== false && final && !baseDetailView && !cocTilesView && !upscaleAnalysisView && !taaRejectionView && !hdrOpts?.view) {
    const d0 = color;
    color = vec4(dither8Bit(d0.rgb), d0.a);
  }
  // Run SMAA / FXAA BEFORE lens chromatic aberration & film grain so edge detection isn't polluted by grain/CA,
  // and so lens can sample SMAA's existing PassTextureNode directly (eliminating 1 full-res RTTNode copy on Medium/High!).
  yield 'post: bloom and grade';
  let smaaTex: N = null;
  if (s.aa === 'SMAA' && final) {
    // 6.21.0: the AA's input is display-referred (tone-mapped, encoded, graded): 8 bits a channel, as the canvas has.
    const smaaSrc = own(copyOf(color, 'SMAA: source', { type: THREE.UnsignedByteType }));
    if (!s.lens && !fsrOn) {
      // 6.21.0: nothing after SMAA reads it at an offset: its blend runs in the output pass (one full-screen pass fewer).
      color = own(new InlineSmaaNode(smaaSrc, !noClears)) as N;
    } else {
      const smaaNode = own(smaa(smaaSrc)) as N;
      smaaTex = smaaNode.getTextureNode();
      color = smaaNode;
    }
  } else if (s.aa === 'FXAA' && final) {
    color = own(fxaa(own(copyOf(color, 'FXAA: source', { type: THREE.UnsignedByteType })))) as N;
  }
  if (s.lens && final) {
    // Reuse SMAA's blend PassTextureNode directly (0 extra RTT copies!) when SMAA is active.
    const src: N = smaaTex ?? (color?.isTextureNode ? color : typeof color?.getTextureNode === 'function' ? color.getTextureNode() : own(convertToTexture(color)));
    color = Fn(() => {
      const cc = screenUV.sub(0.5).toVar();
      // Gentle underwater wave-refraction wobble when submerged (0 overhead when above water).
      const uWobble = vec2(
        sin(screenUV.y.mul(16.0).add(uTime.mul(2.8))),
        sin(screenUV.x.mul(13.0).sub(uTime.mul(2.3))),
      ).mul(0.0035).mul(underHere());
      const baseUv = clamp(screenUV.add(uWobble), 0.002, 0.998);
      // Chromatic aberration: red and blue pulled apart toward the edges (stronger through water). v6.6.2: a third of
      // what it was (0.018: ~3 px of red/blue fringe at a 1280 px screen's sides, 8 px in its corners, which turned
      // every bright window edge and highlight there into a coloured streak); now about 1 px at the sides.
      const off = cc.mul(dot(cc, cc)).mul(float(0.006).add(underHere().mul(0.026)));
      const c = vec3(src.sample(clamp(baseUv.sub(off), 0.002, 0.998)).r, src.sample(baseUv).g, src.sample(clamp(baseUv.add(off), 0.002, 0.998)).b).toVar();
      const v = smoothstep(0.85, 0.25, length(cc.mul(vec2(uAspect, 1))).mul(0.9));
      c.mulAssign(mix(0.55, 1, v));
      const g = hash(screenUV.mul(1000).add(uTime.mul(61)));
      c.addAssign(g.sub(0.5).mul(0.035));
      return vec4(clamp(c, 0, 1) as N, 1);
    })();
  }

  // ---- I4: AMD FidelityFX FSR 1 (EASU directional edge-adaptive upsample + RCAS 5-tap sharpening, plus Show → upscale analysis)
  let fsrNode: Fsr1Node | null = null;
  if (fsrOn) {
    const fsrSrc: N = color?.isTextureNode ? color : typeof color?.getTextureNode === 'function' ? color.getTextureNode() : own(convertToTexture(color));
    // 6.17.2: after FXAA / SMAA, no EASU stage (at 1:1 it only re-smooths their edges): RCAS sharpens their output.
    const aaRan = (s.aa === 'FXAA' || s.aa === 'SMAA') && final;
    fsrNode = own(new Fsr1Node(fsrSrc, uFsrSharp, upscaleAnalysisView, !aaRan, Boolean(hdrGain)));
    color = fsrNode as N;
  }

  // ---- I5: Show → TAA rejection (velocity + depth-disocclusion rejection view)
  if (taaRejectionView && vel) {
    color = buildTaaRejectionView(vel, depthOf(), uProjInv);
  }

  // ---- v1.0.0 RDR2 G-Buffer debug views: albedo, roughness & per-object screen-space velocity
  if (albedoView) {
    color = Fn(() => {
      const c = sceneColor.rgb;
      const mx = max(max(c.r, max(c.g, c.b)), float(0.08));
      const norm = clamp(c.div(mx.add(0.35)).mul(1.15), 0.0, 1.0);
      return vec4(pow(norm, vec3(1.0 / 2.2)), 1.0);
    })();
  } else if (roughView && prePass) {
    const sf = prePass.getTextureNode('reflectivity') as N;
    color = Fn(() => {
      const r = clamp(sf.g, 0.0, 1.0);
      const refl = clamp(sf.r, 0.0, 1.0);
      // Grayscale roughness with subtle cyan tint on glossy/reflective puddles & metals
      return vec4(mix(vec3(r), vec3(0.15, 0.85, 1.0), refl.mul(0.35)), 1.0);
    })();
  } else if (velView && vel) {
    color = Fn(() => {
      const v: N = vel.xy.mul(18.0);
      const mag = clamp(length(v), 0.0, 1.0);
      const rg: N = clamp(v.mul(0.5).add(0.5), 0.0, 1.0);
      return vec4(mix(vec3(0.06, 0.08, 0.12), vec3(rg.x, rg.y, float(0.25).add(mag.mul(0.75))), smoothstep(0.015, 0.18, mag)), 1.0);
    })();
  }

  // ---- v1.0.0 Interactive Before/After Split-Screen Wipe (left = raw scene pass, right = full WebGPU pipeline)
  if (final && ptMode === 'off') {
    const c = color;
    color = Fn(() => {
      const raw = pow(clamp(sceneColor.rgb.div(sceneColor.rgb.add(vec3(1.0))), 0.0, 1.0), vec3(1.0 / 2.2));
      const leftOfSplit = screenUV.x.lessThan(uSplitX).and(uSplitOn.greaterThan(0.5));
      return select(leftOfSplit, vec4(raw, 1.0), c);
    })();
  }

  // ---- v0.20.0: WebGPU Compute Progressive Monte Carlo Path-Tracer Reference overlay (split-screen or full-screen)
  if ((ptMode !== 'off') && batchE?.computeGpu) {
    const ptTex = batchE.computeGpu.ptTexture;
    const isGpuPt = batchE.computeGpu.isWebGPU;
    const c = color;
    color = Fn(() => {
      const rawPt = texture(ptTex, screenUV).level(float(0)).rgb;
      // WebGPU path already outputs sRGB into StorageTexture; WebGL 2 HalfFloat fallback tone-maps here
      const ptCol = isGpuPt ? rawPt : pow(clamp(rawPt.div(rawPt.add(vec3(1.0))), 0.0, 1.0), vec3(1.0 / 2.2));
      if (ptMode === 'full screen') return vec4(ptCol, 1.0);
      // Split-screen comparison: left = real-time PBR rasterizer, right = Compute Monte Carlo path tracer
      const sep = smoothstep(0.0035, 0.0, abs(screenUV.x.sub(0.5)));
      const side = select(screenUV.x.lessThan(0.5), c.rgb, ptCol);
      return vec4(mix(side, vec3(0.25, 0.85, 1.0), sep), 1.0);
    })();
  }

  // ---- Show → depth: log distance, white near.
  if (view === 'depth') {
    const z = prePass!.getViewZNode() as N;
    const v = float(1).sub(clamp(log2(max(z.negate(), uNear)).div(Math.log2(800)), 0, 1));
    color = vec4(vec3(v), 1);
  }

  // ---- Show → history length (needs the half-res + history volumetric light; otherwise the image as it is).
  // (The light itself stays in the graph, at zero weight, or nothing would run its march and history passes.)
  if (s.view === 'history length' && volNode) color = vec4(volNode.historyView().rgb.add((volNode as N).rgb.mul(0)), 1);

  // ---- Optional HDR expansion from SDR rgb + carried alpha gain (`docs/roadmap/hdr-on-screen.md` §4.1).
  if (hdrOpts && !hdrOpts.view && view !== 'depth' && s.view !== 'history length') {
    color = hdrExpandNode(color.rgb, color.a, hdrOpts.uK, hdrOpts.uSplit, hdrOpts.uSplitX);
  }

  yield 'post: pipeline';
  const pipeline = new THREE.RenderPipeline(renderer, color);
  pipeline.outputColorTransform = false;

  const sunNdc = new THREE.Vector3(), fwd = new THREE.Vector3(), fogA = new THREE.Color(), fogB = new THREE.Color();
  const toLast = new THREE.Matrix4();
  let sceneScale: number | undefined;
  const ahead = new THREE.Vector3(), viewProj = new THREE.Matrix4(), lastViewProj = new THREE.Matrix4(), taauBufSize = new THREE.Vector2();
  let first = true;
  finished = true;
  return {
    pipeline,
    scenePass,
    get nodes() { return { prePass, sharedDepth, ssr: ssrNode ?? ssrRefinedNode, ao: aoNode, aoDenoise, gi: giNode, vrs: vrsNode, dof: cinDofNode, localTone: localToneNode, fsr: fsrNode, taa: taaNode, taau: taauNode, movers, motion: uMotion, bloom: thresholdBloom, energyBloom: energyBloomNode, vol: volNode, volShadow, clouds: cloudsNode, formation, froxel: froxelNode, farFog: farFogNode, renderOutput, vec4, vec3, float }; },
    update(f) {
      uProj.value.copy(camera.projectionMatrix);
      uViewMat.value.copy(camera.matrixWorldInverse);
      uProjInv.value.copy(camera.projectionMatrixInverse);
      uCamWorld.value.copy(camera.matrixWorld);
      uCamPos.value.copy(camera.position);
      uSunDir.value.copy(f.sunDir);
      uNear.value = camera.near;
      uFar.value = camera.far;
      uAspect.value = camera.aspect;
      uTime.value = f.time;
      uFocus.value = f.focus;
      const el = f.sunDir.y, day = 1 - f.night;
      if (f.horizonColor) {
        // Tone-compress HDR sky LUT radiance into natural physical fog scattering colour (~0.35-0.62 range)
        const h = f.horizonColor;
        const nightFloor = f.fogNightFloor ?? 0.04;
        uFogCol.value.setRGB(
          (h.r / (1 + h.r)) * 0.62,
          (h.g / (1 + h.g)) * 0.62,
          (h.b / (1 + h.b)) * 0.62,
        ).multiplyScalar(nightFloor + (1 - nightFloor) * day);
      } else {
        fogA.setRGB(0.42, 0.5, 0.62);
        fogB.setRGB(0.55, 0.42, 0.33);
        uFogCol.value.copy(fogA).lerp(fogB, smooth(0.35, 0.03, el)).multiplyScalar(0.025 + 0.9 * day);
      }
      if (s.horizonHaze) {
        const haze = (uHorizonHaze.value = Math.max(0, Math.min(1, f.horizonHaze ?? 0)));
        uHorizonHazeCol.value.copy(f.horizonHazeColor ?? uFogCol.value);
        // The fog on land in front of the mist stays darker than the mist, or islands and trees would stand out pale. It
        // gets there gradually, as the mist does.
        if (f.horizonHazeColor) uFogCol.value.lerp(fogA.copy(f.horizonHazeColor).multiplyScalar(0.56), smooth(0, 0.3, haze));
      }
      if (f.zenithColor) {
        const z = f.zenithColor;
        uSkyCol.value.setRGB(z.r / (1 + z.r), z.g / (1 + z.g), z.b / (1 + z.b));
      }
      uSunCol.value.copy(f.sunColor).multiplyScalar(day * smooth(-0.05, 0.1, el) * 0.8);
      uDensity.value = (0.0015 + 0.003 * f.rain) * (f.fogMul ?? 1.0);
      uRain.value = f.rain;
      uSnow.value = f.snow ?? 0;
      uWind.value = f.wind ?? 1;
      uFireIntensity.value = f.fireIntensity ?? 1;
      uSmokeOn.value = f.smokeOn === false ? 0 : 1;
      uSmokeMoment.value = f.smokeMoment === false ? 0 : 1;
      uTerrainShOn.value = f.terrainShadowsOn === false ? 0 : 1;
      uFroxelPhase.value = f.froxelPhase === 'dual-lobe HG' ? 0 : 1;
      uFogMul.value = f.fogMul ?? 1;
      uPurkinje.value = f.nightLook === 'Purkinje' ? 1 : 0;
      if (f.sssMfp !== undefined) uSssMfp.value = f.sssMfp;
      if (f.bustWorldPos) uBustPos.value.copy(f.bustWorldPos);
      uProbeRefit.value = s.probeRefit === false ? 0 : 1;
      uDofFstop.value = Number(s.dofFstop ?? 2.8);
      uDofBlades.value = s.dofBlades === 'circular' ? 0 : Number(s.dofBlades ?? 7);
      const ltm = String(s.localTonemap ?? 'off');
      uLocalToneMode.value = ltm === 'bilateral grid' ? 1 : ltm === 'post (log-bilateral)' ? 2 : ltm === 'GI-based' ? 3 : 0;
      uLocalContrast.value = Number(s.localContrast ?? 0.45);
      uToneSpace.value = s.toneSpace === 'ACEScg' ? 1 : s.toneSpace === 'Ghost custom' ? 2 : 0;
      kelvinWhiteBalanceGain(Number(s.whiteBalance ?? 6500), uWbGain.value);
      uFsrSharp.value = Number(s.fsrSharpness ?? 0.55);
      uSplitOn.value = f.splitWipe ? 1 : 0;
      if (f.splitX !== undefined) uSplitX.value = f.splitX;
      if (volShadow) {
        // The air's shadow map: centred ~45 m ahead of the camera, where shafts are seen.
        camera.getWorldDirection(ahead);
        ahead.y = 0;
        ahead.normalize().multiplyScalar(45).add(camera.position);
        ahead.y = 0;
        const sunUp = f.sunDir.y > -0.02 && f.night < 0.5;
        if (sunUp) volShadow.render(renderer, scene, ahead, f.sunDir, uVolMat.value, volHide);
        // A prewarm frame may not really draw the map (record frames draw nothing): draw it again on the first live frame.
        if (warming.on) volShadow.invalidate();
        uVolStrength.value = sunUp ? 1 : 0;
      }
      if (froxelNode) froxelNode.render(renderer);
      if (volShadow || ssrRefinedNode || cloudsNode) advanceBlueNoise();
      // Last frame's camera, for reprojecting the history.
      viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      if (volNode) volNode.history.prevViewProj.value.copy(first ? viewProj : lastViewProj);
      if (ssrRefinedNode?.history) ssrRefinedNode.history.prevViewProj.value.copy(first ? viewProj : lastViewProj);
      if (cloudsNode) cloudsNode.prevViewProj.value.copy(first ? viewProj : lastViewProj);
      if (restirNode) restirNode.prevViewProj.value.copy(first ? viewProj : lastViewProj);
      if (movers) {
        // Multiplied here, where numbers are double: far from the middle of a map a shader's own would jitter. What a
        // map in relief is drawn on may have sunk or risen since, all of it alike.
        toLast.copy(camera.matrixWorld);
        toLast.elements[13] += liftOf(scene)?.risen ?? 0;
        uToLast.value.multiplyMatrices(first ? viewProj : lastViewProj, toLast);
      }
      lastViewProj.copy(viewProj);
      first = false;
      const uw = f.underwater ?? 0;
      uUnderWater.value = uw;
      uUnderDepth.value = f.underwaterDepth ?? 0;
      uUnderNight.value = f.night;
      // God rays: the sun's position on screen (UVs run down), faded as it leaves the screen, sets, or submerges.
      sunNdc.copy(camera.position).addScaledVector(f.sunDir, 4000).project(camera);
      const inFront = f.sunDir.dot(camera.getWorldDirection(fwd)) > 0;
      uSunUv.value.set(sunNdc.x * 0.5 + 0.5, 0.5 - sunNdc.y * 0.5);
      const onScreen = smooth(1.6, 1.0, Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y)));
      uGodStrength.value = inFront ? 0.55 * onScreen * smooth(-0.03, 0.06, el) * day * (1 - uw) * Math.max(0, f.godRaysStrength ?? 1) : 0;
      uGodCol.value.copy(f.sunColor).multiplyScalar(0.9);
      uGodSpread.value = f.godRaysSpread ?? 28;
      // Motion blur as long as a 60 fps camera's shutter, whatever the frame rate.
      uMotion.value = Math.min(1.5, 0.75 / 60 / Math.max(f.dt, 1 / 240)) * Math.max(0, f.motionBlurStrength ?? 1);
      if (movers) {
        // The movers' last frame has to be the picture's last frame: the first one drawn after a rest only takes note.
        const want = uMotion.value > 0;
        if (want && !movers.fresh) uMotion.value = 0;
        movers.due = want || warmingUp();
      }
      if (mbSrc) {
        // Off: the pass still runs, into a 1×1 viewport (skipping it outright made three rebuild other passes'
        // materials whenever the blur started or stopped: 45 ms hitches on a P1000).
        const rt = mbSrc.renderTarget;
        if (uMotion.value > 0 || warmingUp()) rt.viewport.set(0, 0, rt.width, rt.height);
        else rt.viewport.set(0, 0, 1, 1);
      }
      holdLateCopy();
      sceneScale = f.renderScale;
      uSsrStrength.value = Math.max(0, Math.min(1, f.ssrStrength ?? 1));
      if (thresholdBloom) {
        // Threshold bloom: by day only the truly hot things bloom (sun glare on wet stone would smear everywhere);
        // at night lamps and neon do.
        thresholdBloom.threshold.value = THREE.MathUtils.lerp(2.4, 0.75, f.night);
        thresholdBloom.strength.value = THREE.MathUtils.lerp(0.45, 0.7, f.night);
      }
    },
    render() {
      // Execute prePass and depth-only screen-space passes sequentially at nesting depth 0 before RenderPipeline
      // so WebGPU command encoders stay flat (critical for Safari / iPadOS WebGPU stability!).
      frameSeq++;
      if (!warming.on) liveFrames++;
      holdLateCopy();
      // When TAAU is active, apply 16-sample Halton(2, 3) sub-pixel projection jitter for scene/prePass, then restore.
      const savedM8 = camera.projectionMatrix.elements[8];
      const savedM9 = camera.projectionMatrix.elements[9];
      if (taauNode) {
        const sc = Math.max(0.5, Math.min(1.0, Number(sceneScale ?? s.renderScale ?? 0.9)));
        taauNode.setInternalScale(sc);
        scenePass.setResolutionScale(sc);
        prePass?.setResolutionScale(sc);
        renderer.getDrawingBufferSize(taauBufSize);
        const [jx, jy] = taauNode.nextJitterNdc(taauBufSize.x, taauBufSize.y);
        camera.projectionMatrix.elements[8] = savedM8 + jx;
        camera.projectionMatrix.elements[9] = savedM9 + jy;
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        uProj.value.copy(camera.projectionMatrix);
        uProjInv.value.copy(camera.projectionMatrixInverse);
      }
      try {
        if (runPrePassDepthZero) {
          runPrePassDepthZero(renderer);
          syncAndCopyDepth?.(renderer);
          contactNode?.render(renderer);
          cloudsNode?.render(renderer);
          formation?.render(renderer);
          farFogNode?.render(renderer);
          godRaysNode?.render(renderer);
          restirNode?.render(renderer);
        }
        movers?.render(renderer, !!runPrePassDepthZero);
        pipeline.render();
      } finally {
        // Prewarm record frames skip draws, leaving marchRT/histRTs zero-initialized (opaque black).
        // Reset cloud history so the first live frame seeds cleanly from the marched rays.
        if (warming.on) cloudsNode?.reset();
        if (taauNode) {
          camera.projectionMatrix.elements[8] = savedM8;
          camera.projectionMatrix.elements[9] = savedM9;
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        }
      }
    },
    warmedUp() {
      liveFrames = WARM_FRAMES;
    },
    dispose() {
      dropRenderObjects(renderer, owned);
      for (const n of owned) {
        n.dispose();
        // Depth textures of a node's own targets: three frees them only for targets it rendered into, and TRAA's
        // history target is only ever copied into.
        for (const v of Object.values(n)) if ((v as N)?.isRenderTarget) (v as N).depthTexture?.dispose();
      }
      pipeline.dispose();
    },
  };
  } finally {
    if (!finished) {
      dropRenderObjects(renderer, owned);
      for (const n of owned) {
        n.dispose();
        for (const v of Object.values(n)) if ((v as N)?.isRenderTarget) (v as N).depthTexture?.dispose();
      }
    }
  }
}

/**
 * three keeps a render object (bindings, pipeline, and the material's compiled node state) for every object drawn
 * into every render target, until the object or its material is disposed; a disposed target doesn't free them. The
 * scene and pre-pass draw every mesh into the chain's own targets, so each rebuild left a full set behind (~30 MB of
 * node graphs). Here the render objects drawn into the old chain's targets are disposed with it. (Not on a target's
 * own 'dispose': three's RenderTarget.setSize fires that, and dynamic resolution would recompile every frame it moves.)
 */
export function dropRenderObjects(renderer: THREE.WebGPURenderer, nodes: object[]): void {
  const rts = new Set<unknown>();
  const visit = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object') return;
    if ((v as N).isRenderTarget) { rts.add(v); return; }
    if (depth === 0 || (v as N).isNode && depth < 2 || (v as N).isTexture) return;
    for (const x of Array.isArray(v) ? v : Object.values(v)) visit(x, depth - 1);
  };
  for (const n of nodes) for (const v of Object.values(n)) visit(v, 2);
  const all = (renderer as N)._objects?._renderObjects as Set<N> | undefined;
  if (!all || rts.size === 0) return;
  for (const ro of [...all]) if (rts.has(ro.context?.renderTarget)) ro.dispose();
}

