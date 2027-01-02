/**
 * The open sea in full (`OpenWaterPro`): `StormSea`'s long swell, the same for boats on the processor and for the
 * picture, with everything the newer water modules add to it. Games that don't import `fresnel-engine/experimental`
 * don't download it.
 *
 * - high and ultra on WebGPU: short waves from a wind spectrum (two or three tiles, `FftWaveCascades`).
 * - high and ultra, both backends: water that takes red light first and shows the bed bent by the waves, the
 *   world above seen from below.
 * - every tier: the colour of clear or cloudy water with a net of sunlight on its bed, waves that turn towards a beach
 *   and break there, a wake that raises the water, spray, floating things if asked for.
 * - phone and low: `StormSea`'s own ripples, and a bed of one colour.
 */
import * as THREE from 'three/webgpu';
import { cameraPosition, clamp, float, length, mix, screenUV, smoothstep, texture, vec2, uniform, viewportTexture } from 'three/tsl';
import { holdShadows } from '../webgpu/core/world';
import {
  DEFAULT_SEA_WAVES,
  StormSea,
  seaFoamTexture,
  type SeaLighting,
  type SeaWave,
  type StormSeaMeshOptions,
  type StormSeaOptions,
  type StormSeaProExtension,
} from '../webgpu/water/stormSea';
import {
  DEFAULT_FFT_HIGH_CASCADES,
  DEFAULT_FFT_ULTRA_CASCADES,
  FftWaveCascades,
  type FftCascadeConfig,
} from '../webgpu/water/fftWaves';
import { applyShorePhysics, applyWetShoreAlbedo } from '../webgpu/water/shorePhysics';
import { applyShoreRollers, shoreRollerAt, shoreRollerNode } from '../webgpu/water/shoreRollers';
import { applyBreakerFoam, applyWetRockAlbedo, ShoreSprayEmitter, type SprayBarrier } from '../webgpu/water/breakerFoam';
import { applySideBounceCaustics, applySubmergedCaustics, causticWebNode, shadeWaterOptics, WATER_TYPES, type WaterTypeName } from '../webgpu/water/waterOptics';
import { WaterOnLens, WaterSpecks } from '../webgpu/water/underwaterLens';
import { createHullCutoutController, KelvinWakeField, type KelvinBoatInput } from '../webgpu/water/kelvinWake';
import { GpuFloaters } from '../webgpu/water/gpuFloaters';

export {
  DEFAULT_FFT_HIGH_CASCADES,
  DEFAULT_FFT_ULTRA_CASCADES,
  applyShorePhysics,
  applyBreakerFoam,
  shadeWaterOptics,
  applyWetShoreAlbedo,
  shoreRollerAt,
  applyWetRockAlbedo,
  applySubmergedCaustics,
  causticWebNode,
  applySideBounceCaustics,
  WATER_TYPES,
  ShoreSprayEmitter,
  WaterOnLens,
  WaterSpecks,
  KelvinWakeField,
  GpuFloaters,
  FftWaveCascades,
};
export type { KelvinBoatInput, SprayBarrier, FftCascadeConfig, WaterTypeName };

export type OpenWaterTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export interface OpenWaterProOptions extends StormSeaOptions {
  tier?: OpenWaterTier;
  /** Plain `StormSea`, to compare with. */
  baselineOnly?: boolean;
  /** Mesh options forwarded to `StormSea.createMesh`. */
  mesh?: Omit<StormSeaMeshOptions, 'pro'>;
  /** The tiles of short waves (WebGPU only; default by tier). */
  cascades?: readonly FftCascadeConfig[];
  /** Rocks and walls that waves break against: spray flies up where one rises. */
  barriers?: SprayBarrier[];
  /** What kind of water (default: the colours given to `StormSea`). */
  waterType?: WaterTypeName;
  /** What the water mirrors instead of the plain gradient from horizon to zenith. */
  skyReflectOverride?: StormSeaProExtension['skyReflectOverride'];
  /** A wake for the boat given to `update` (default true). */
  kelvinWake?: boolean;
  /** No water inside that boat's hull (default false; for an open boat). */
  hullCutout?: boolean;
  /** How many crates, buoys and rings float about, moved in the shader (default 0). */
  floaterCount?: number;
  /** False where none may float. */
  allowFloaterAt?: (x: number, z: number) => boolean;
  /** The middle of where they float. */
  floaterCenter?: readonly [number, number];
  /**
   * Show what lies in the water, bent by the waves (default: high and ultra). The sea is then drawn after all that is
   * solid and takes one copy of the picture a frame.
   */
  refraction?: boolean;
  /** Where the sun reaches the bed, 0 … 1: no net of light under a jetty. */
  sunLitMask?: (worldXZ: any, depth: any, sunDir: any) => any;
  /** How much red, green and blue each metre of water takes, 1/m. */
  extinction?: readonly [number, number, number];
  /** The camera goes under: the surface is drawn from below too (default true). For the lens, see `WaterOnLens`. */
  underwater?: boolean;
  /**
   * Mirror boats, rocks, quay and hills in calm water with a third-size planar reflection camera (default `false`).
   * Fades out smoothly as waves rise, skips rendering when rough (`state >= 0.42`) or when no water is in view, and
   * clips submerged geometry below the waterline so seabed sand cannot leak into the reflection.
   * Leaving this omitted or `false` keeps the `StormSea` shader identical to baseline.
   */
  mirror?: boolean;
}

/** Sea state at or above which the calm planar mirror stops rendering (faded smoothly to zero before reaching it). */
export const CALM_MIRROR_MAX_STATE = 0.42;
/** Calm sea state at or below which the planar mirror runs at full weight (`1`). */
export const CALM_MIRROR_FULL_STATE = 0.08;
const MIRROR_CLIP_OFFSET_M = 0.005;
const MIRROR_MIN_W = 240;
const MIRROR_MIN_H = 135;

/**
 * Smooth fade weight (`0..1`) for the calm planar mirror as sea state rises.
 * Equals `1` at or below {@link CALM_MIRROR_FULL_STATE}, eases via cubic Hermite with zero slope at both ends,
 * and hits exact `0` at or above {@link CALM_MIRROR_MAX_STATE}.
 */
export function calmMirrorWeight(state: number): number {
  if (!Number.isFinite(state) || state >= CALM_MIRROR_MAX_STATE) return 0;
  if (state <= CALM_MIRROR_FULL_STATE) return 1;
  const t = (state - CALM_MIRROR_FULL_STATE) / (CALM_MIRROR_MAX_STATE - CALM_MIRROR_FULL_STATE);
  return 1 - t * t * (3 - 2 * t);
}

const _mEye = new THREE.Vector3();
const _mView = new THREE.Vector3();
const _mLook = new THREE.Vector3();
const _mTarget = new THREE.Vector3();
const _mUp = new THREE.Vector3();
const _mRay = new THREE.Vector3();
const _mRot = new THREE.Matrix4();
const _mPlane = new THREE.Plane();
const _mClip = new THREE.Vector4();
const _mQ = new THREE.Vector4();
const _mNormal = new THREE.Vector3(0, 1, 0);
const _mPlanePt = new THREE.Vector3();
const _mClear = new THREE.Color();
const _mSize = new THREE.Vector2();
const VIEW_PROBES = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
  [0, 0],
] as const;

/**
 * Conservative frustum/horizon check: returns `false` when the camera is at/below the water plane or when none of
 * its frustum rays (corners or centre) can reach `y <= waterY + maxWaveCrest` within `camera.far`.
 */
export function isWaterInView(camera: THREE.PerspectiveCamera, waterY: number, maxWaveCrest = 0): boolean {
  _mEye.setFromMatrixPosition(camera.matrixWorld);
  if (_mEye.y <= waterY + 0.02) return false;
  const topY = waterY + Math.max(0, maxWaveCrest);
  if (_mEye.y <= topY) return true;
  const above = _mEye.y - topY;
  const far = camera.far > 0 ? camera.far : Infinity;
  for (let i = 0; i < VIEW_PROBES.length; i++) {
    const [nx, ny] = VIEW_PROBES[i];
    _mRay.set(nx, ny, 0.5).applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld).sub(_mEye);
    const len = _mRay.length();
    if (len < 1e-6) continue;
    if (_mRay.y < -1e-6) {
      const hitDist = (above * len) / -_mRay.y;
      if (hitDist <= far) return true;
    }
  }
  return false;
}

/**
 * Position `mirrorCam` as the planar reflection of `camera` across `y = waterY` and apply a Lengyel oblique near-plane
 * clip at `y = waterY + clipOffset` so submerged geometry (`y < waterY`) is excluded by the hardware clipper without
 * altering `renderer.clippingPlanes` or recompiling scene shaders.
 *
 * Uses the same horizontal-flip convention as Three.js `ReflectorNode` (`screenUV.flipX()`), keeping positive scale
 * so triangle winding order and front-face culling remain intact.
 */
export function updateMirrorCamera(
  camera: THREE.PerspectiveCamera,
  mirrorCam: THREE.PerspectiveCamera,
  waterY: number,
  clipOffset = MIRROR_CLIP_OFFSET_M,
  coordSystem: THREE.CoordinateSystem = camera.coordinateSystem,
): THREE.PerspectiveCamera {
  _mPlanePt.set(0, waterY, 0);
  _mEye.setFromMatrixPosition(camera.matrixWorld);
  _mView.subVectors(_mPlanePt, _mEye).reflect(_mNormal).negate().add(_mPlanePt);

  _mRot.extractRotation(camera.matrixWorld);
  _mLook.set(0, 0, -1).applyMatrix4(_mRot).add(_mEye);
  _mTarget.subVectors(_mPlanePt, _mLook).reflect(_mNormal).negate().add(_mPlanePt);
  _mUp.set(0, 1, 0).applyMatrix4(_mRot).reflect(_mNormal);

  mirrorCam.coordinateSystem = coordSystem;
  mirrorCam.fov = camera.fov;
  mirrorCam.aspect = camera.aspect;
  mirrorCam.near = camera.near;
  mirrorCam.far = camera.far;
  mirrorCam.position.copy(_mView);
  mirrorCam.up.copy(_mUp);
  mirrorCam.scale.set(1, 1, 1);
  mirrorCam.lookAt(_mTarget);
  // Layer 0 only: skips NO_DEPTH (sky/clouds/overlays) and TRANSMISSIVE (glass) so sky pixels stay alpha = 0.
  mirrorCam.layers.set(0);
  mirrorCam.updateMatrixWorld(true);
  mirrorCam.matrixWorldInverse.copy(mirrorCam.matrixWorld).invert();

  const pm = mirrorCam.projectionMatrix;
  pm.copy(camera.projectionMatrix);
  // Match ReflectorNode's horizontal flip when a view offset is present.
  pm.elements[8] *= -1;
  pm.elements[12] *= -1;

  _mPlanePt.set(0, waterY + clipOffset, 0);
  _mPlane.setFromNormalAndCoplanarPoint(_mNormal, _mPlanePt);
  _mPlane.applyMatrix4(mirrorCam.matrixWorldInverse);
  _mClip.set(_mPlane.normal.x, _mPlane.normal.y, _mPlane.normal.z, _mPlane.constant);

  _mQ.x = (Math.sign(_mClip.x) + pm.elements[8]) / pm.elements[0];
  _mQ.y = (Math.sign(_mClip.y) + pm.elements[9]) / pm.elements[5];
  _mQ.z = -1;
  _mQ.w = (1.0 + pm.elements[10]) / pm.elements[14];

  const denom = _mClip.dot(_mQ);
  if (Math.abs(denom) > 1e-6) {
    _mClip.multiplyScalar(1.0 / denom);
    pm.elements[2] = _mClip.x;
    pm.elements[6] = _mClip.y;
    pm.elements[10] = coordSystem === THREE.WebGPUCoordinateSystem ? _mClip.z : _mClip.z + 1.0;
    pm.elements[14] = _mClip.w;
  }
  mirrorCam.projectionMatrixInverse.copy(pm).invert();
  return mirrorCam;
}

function isWebGPURenderer(renderer: THREE.WebGPURenderer | null | undefined): boolean {
  if (!renderer) return false;
  const backend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
  return backend?.isWebGPUBackend === true;
}

/**
 * The pictures behind the surface. Three makes one for each target the water is drawn into, in this map of its
 * `ViewportTextureNode`, and never frees one: here each goes with its target, and all of them with the water.
 */
class PicturesByTarget extends WeakMap<object, THREE.Texture> {
  readonly all = new Set<THREE.Texture>();
  override set(target: object, picture: THREE.Texture): this {
    this.all.add(picture);
    // r188's ViewportTextureNode attaches `_onReferenceDispose` natively; avoid double-disposing on target dispose.
    return super.set(target, picture);
  }
  override delete(target: object): boolean {
    const picture = this.get(target);
    if (picture) this.all.delete(picture);
    return super.delete(target);
  }
  dispose(): void {
    for (const p of this.all) p.dispose();
    this.all.clear();
  }
}

export class OpenWaterPro {
  readonly group = new THREE.Group();
  readonly sea: StormSea;
  readonly mesh: THREE.Mesh;
  readonly fft: FftWaveCascades | null = null;
  readonly wake: KelvinWakeField | null = null;
  readonly spray: ShoreSprayEmitter | null = null;
  readonly floaters: GpuFloaters | null = null;
  readonly isProActive: boolean;
  readonly isWebGPU: boolean;
  readonly tier: OpenWaterTier;
  readonly mirrorEnabled: boolean;
  readonly mirrorTarget: THREE.RenderTarget | null = null;
  readonly mirrorCamera: THREE.PerspectiveCamera | null = null;
  readonly memoryBytes: number;
  waterType: WaterTypeName = 'lagoon';

  private readonly uExtinction = uniform(new THREE.Vector3(0.44, 0.13, 0.10));
  private readonly uCausticScale = uniform(1.0);
  private readonly uMirrorWeight = uniform(0);
  private mirrorOn = false;
  private mirrorLastDraws = 0;
  private readonly hullCutoutCtrl: ReturnType<typeof createHullCutoutController> | null = null;
  private readonly pictures: PicturesByTarget | null = null;
  private disposed = false;

  constructor(renderer: THREE.WebGPURenderer | null, opts: OpenWaterProOptions = {}) {
    this.tier = opts.tier ?? 'high';
    this.isWebGPU = isWebGPURenderer(renderer);
    const baseline = opts.baselineOnly === true;
    const usePro = !baseline, large = this.tier !== 'phone' && this.tier !== 'low';
    const useFft = usePro && large && this.isWebGPU;
    this.isProActive = usePro;
    this.mirrorEnabled = usePro && opts.mirror === true;
    this.mirrorOn = this.mirrorEnabled;
    if (this.mirrorEnabled) {
      this.mirrorTarget = new THREE.RenderTarget(427, 240, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        type: THREE.HalfFloatType,
        depthBuffer: true,
      });
      this.mirrorTarget.texture.name = 'openWater: calm mirror';
      this.mirrorTarget.texture.generateMipmaps = false;
      this.mirrorTarget.texture.wrapS = this.mirrorTarget.texture.wrapT = THREE.ClampToEdgeWrapping;
      this.mirrorCamera = new THREE.PerspectiveCamera();
      this.mirrorCamera.layers.set(0);
    }

    this.group.name = baseline ? 'openWater: plain' : `openWater (${this.tier})`;
    const waves: readonly SeaWave[] = opts.waves ?? DEFAULT_SEA_WAVES;
    const windAngle = opts.windAngle ?? 30;
    const windRad = (windAngle * Math.PI) / 180;
    const windDirX = Math.cos(windRad);
    const windDirZ = Math.sin(windRad);

    this.sea = new StormSea({
      ...opts,
      waves,
      windAngle,
      clipLand: opts.clipLand ?? (opts.underwater !== false && !baseline),
    });

    if (useFft) {
      const cascades =
        opts.cascades ?? (this.tier === 'ultra' ? DEFAULT_FFT_ULTRA_CASCADES : DEFAULT_FFT_HIGH_CASCADES);
      this.fft = new FftWaveCascades({ cascades, windAngle, seed: 2026, chop: 1.0 });
    }

    if (!baseline && opts.kelvinWake !== false) {
      this.wake = large ? new KelvinWakeField(120, 128) : new KelvinWakeField(108, 96);
    }

    if (!baseline && opts.hullCutout) {
      this.hullCutoutCtrl = createHullCutoutController();
    }

    const fftNodes = this.fft?.buildShaderNodes() ?? null;
    const wakeField = this.wake;
    const cutoutCtrl = this.hullCutoutCtrl;
    const foamTex = seaFoamTexture();
    const extinction = opts.extinction ?? [0.44, 0.13, 0.10];
    this.uExtinction.value.set(extinction[0], extinction[1], extinction[2]);
    if (opts.waterType) this.setWaterType(opts.waterType);

    let behind: ((offset: any) => any) | null = null;
    if (usePro && (opts.refraction ?? large)) {
      // Of the picture's own kind: half floats, linear. (Three makes it as large as the target it is copied from.)
      const picture = new THREE.FramebufferTexture(1, 1);
      picture.name = 'openWater: behind the surface';
      picture.type = THREE.HalfFloatType;
      picture.minFilter = picture.magFilter = THREE.LinearFilter;
      const node: any = (viewportTexture as any)(screenUV, null, picture);
      this.pictures = node._cacheTextures = new PicturesByTarget();
      behind = (offset) => node.sample(screenUV.add(offset).clamp(0.001, 0.999)).rgb;
    }

    const userSkyReflect = opts.skyReflectOverride;
    const mirrorTexNode = this.mirrorTarget ? texture(this.mirrorTarget.texture, vec2(0)) : null;
    const skyReflectOverride: StormSeaProExtension['skyReflectOverride'] = mirrorTexNode
      ? (ctx) => {
          const baseSky = userSkyReflect ? userSkyReflect(ctx) : ctx.defaultSky;
          const mUv = clamp(
            screenUV.flipX().add(vec2(ctx.Nn.x, ctx.Nn.z).mul(0.028)),
            vec2(0.002, 0.002),
            vec2(0.998, 0.998),
          );
          const mCol = mirrorTexNode.sample(mUv).level(float(0));
          const distFade = float(1).sub(smoothstep(320, 620, ctx.eyeDist));
          return mix(baseSky, mCol.rgb, this.uMirrorWeight.mul(distFade).mul(clamp(mCol.a, 0, 1)));
        }
      : userSkyReflect;

    let proExt: StormSeaProExtension | null = null;
    if (!baseline) {
      proExt = {
        behind,
        writeDepth: true,
        replaceRipples: Boolean(fftNodes),
        snellWindow: usePro || opts.underwater !== false,
        vertexOffset: (worldXZ, cellSize, depth, damp, time, state) => {
          let ox: any = 0;
          let oy: any = 0;
          let oz: any = 0;
          if (fftNodes) {
            // None right at the eye: there the surface has to lie where `heightAt` says, for the waterline on the lens.
            const d = fftNodes.sampleDisp(worldXZ, cellSize, damp.mul(smoothstep(1, 5, length(worldXZ.sub(cameraPosition.xz)))));
            ox = d.offset.x;
            oy = d.offset.y;
            oz = d.offset.z;
          }
          if (usePro) {
            // Rollers up the beach, until the grid is too coarse for them.
            const h = shoreRollerNode(worldXZ, depth, time, state).height.mul(smoothstep(9, 3, cellSize));
            oy = typeof oy === 'number' ? h : oy.add(h);
          }
          if (wakeField) {
            const w = wakeField.sampleNode(worldXZ);
            oy = typeof oy === 'number' ? w.height : oy.add(w.height);
          }
          return { x: ox, y: oy, z: oz };
        },
        fragmentSurface: (ctx) => {
          if (fftNodes) {
            const f = fftNodes.sampleSlopeAndFoam(ctx.world.xz, ctx.eyeDist, ctx.V.y, ctx.damp);
            ctx.slope.addAssign(f.slope);
            ctx.foam.addAssign(f.foam);
            ctx.roughVar.addAssign(f.varAdd);
            ctx.pinch.addAssign(f.pinch);
          }
          if (usePro) {
            applyShoreRollers(ctx);
            applyBreakerFoam({
              foamTex,
              worldXZ: ctx.world.xz.add(ctx.windShift),
              time: ctx.time,
              state: ctx.state,
              open: ctx.open,
              windDirX,
              windDirZ,
              windDirNode: ctx.windDir,
              foamOut: ctx.foam,
            });
          }
          if (wakeField) {
            const w = wakeField.sampleNode(ctx.world.xz);
            // (Its map is coarse: a slope as steep as its cells make it would be one flat mirror.)
            const s = vec2(w.sx, w.sz).toVar();
            ctx.slope.addAssign(s.div(length(s).mul(1.7).add(1)));
            ctx.foam.addAssign(w.foam);
          }
        },
        hullCutout: cutoutCtrl ? (worldXZ) => cutoutCtrl.cutoutNode(worldXZ) : undefined,
        skyReflectOverride,
        waterBody: usePro
          ? (ctx) =>
              shadeWaterOptics({
                world: ctx.world,
                Nn: ctx.Nn,
                V: ctx.V,
                L: ctx.L,
                depth: ctx.depth,
                ndl: ctx.ndl,
                ambient: ctx.ambient,
                sunColor: ctx.sunColor,
                deep: ctx.deep,
                scatter: ctx.scatter,
                bottom: ctx.bottom,
                lift: ctx.lift,
                churn: ctx.churn,
                time: ctx.time,
                behind,
                eyeDist: length(cameraPosition.sub(ctx.world)),
                extinction,
                extinctionNode: this.uExtinction,
                causticGainNode: this.uCausticScale,
                sunLitMask: opts.sunLitMask,
              })
          : undefined,
      };
    }

    const defaultAround = this.tier === 'phone' ? 96 : this.tier === 'ultra' ? 192 : 160;
    const defaultRings = this.tier === 'phone' ? 56 : this.tier === 'ultra' ? 96 : 84;
    this.mesh = this.sea.createMesh({
      radius: opts.mesh?.radius ?? 1600,
      around: opts.mesh?.around ?? defaultAround,
      rings: opts.mesh?.rings ?? defaultRings,
      foam: opts.mesh?.foam ?? null,
      lamps: opts.mesh?.lamps ?? (this.tier === 'phone' ? 2 : 6),
      detail: opts.mesh?.detail ?? this.tier !== 'phone',
      pro: proExt,
    });
    // What it shows from behind the surface has to be there first: after everything solid, before what is see-through.
    if (behind) this.mesh.renderOrder = 10;
    this.group.add(this.mesh);

    if (!baseline && opts.barriers) {
      this.spray = new ShoreSprayEmitter(opts.barriers, this.tier === 'phone' ? 96 : 220);
      this.spray.setWaveSampler((x, z) => this.heightAt(x, z), this.sea.level);
      this.group.add(this.spray.mesh);
    }

    const fCount = opts.floaterCount ?? 0;
    if (fCount > 0) {
      this.floaters = new GpuFloaters({
        count: fCount,
        level: opts.level ?? 0,
        windAngle,
        waves,
        steepness: opts.steepness ?? 0.72,
        waveScale: opts.waveScale ?? 1,
        center: opts.floaterCenter,
        allowAt: opts.allowFloaterAt,
        fft: this.fft,
        coastAt: (x, z) => this.sea.coastAt(x, z),
        rollers: usePro,
        wake: this.wake,
      });
      this.group.add(this.floaters.group);
    }

    this.memoryBytes =
      (this.fft?.memoryBytes ?? 0) +
      (this.wake ? this.wake.res * this.wake.res * 8 : 0) +
      (this.mirrorTarget ? this.mirrorTarget.width * this.mirrorTarget.height * 8 : 0);
  }

  /** Draw calls issued by the most recent {@link renderMirror} pass (`0` when skipped or off). */
  get mirrorDraws(): number {
    return this.mirrorLastDraws;
  }

  /** Current smooth calm-mirror blend weight (`0..1`). */
  get mirrorWeight(): number {
    return this.uMirrorWeight.value;
  }

  /** Toggle the calm planar mirror at runtime without compiling any shader (no-op unless constructed with `mirror: true`). */
  setMirror(enabled: boolean): void {
    this.mirrorOn = this.mirrorEnabled && enabled;
    if (!this.mirrorOn) {
      this.uMirrorWeight.value = 0;
      this.mirrorLastDraws = 0;
    }
  }

  /**
   * Render the third-size calm planar reflection pass into {@link mirrorTarget}.
   * Skips rendering (`0` draws, returns `false`) when disabled, rough (`state >= 0.42`), underwater, or when no water
   * lies in view. Holds all live shadow maps and excludes `this.group` plus any `opts.hide` objects.
   */
  renderMirror(
    renderer: THREE.WebGPURenderer | null,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts?: { hide?: readonly THREE.Object3D[]; force?: boolean },
  ): boolean {
    if (!this.mirrorEnabled || this.disposed || !this.mirrorTarget || !this.mirrorCamera || !this.mirrorOn || !renderer) {
      this.uMirrorWeight.value = 0;
      this.mirrorLastDraws = 0;
      return false;
    }
    const weight = calmMirrorWeight(this.sea.state);
    const force = opts?.force === true;
    if (weight <= 0 && !force) {
      this.uMirrorWeight.value = 0;
      this.mirrorLastDraws = 0;
      return false;
    }
    let maxCrest = 0;
    const swell = Math.max(0, this.sea.swell);
    for (let i = 0; i < this.sea.waves.length; i++) {
      const w = this.sea.waves[i];
      maxCrest += (w.calm + (w.storm - w.calm) * this.sea.state + (i < 2 ? swell * (i === 0 ? 0.65 : 0.35) : 0)) * this.sea.waveScale;
    }
    _mEye.setFromMatrixPosition(camera.matrixWorld);
    if (!force && (_mEye.y <= this.heightAt(_mEye.x, _mEye.z) - 0.02 || !isWaterInView(camera, this.sea.level, maxCrest))) {
      this.uMirrorWeight.value = 0;
      this.mirrorLastDraws = 0;
      return false;
    }

    if (typeof renderer.getDrawingBufferSize === 'function') {
      renderer.getDrawingBufferSize(_mSize);
      if (_mSize.x > 0 && _mSize.y > 0) {
        const w = Math.max(MIRROR_MIN_W, Math.round(_mSize.x / 3));
        const h = Math.max(MIRROR_MIN_H, Math.round(_mSize.y / 3));
        if (w !== this.mirrorTarget.width || h !== this.mirrorTarget.height) this.mirrorTarget.setSize(w, h);
      }
    }

    const coordSystem = (renderer as unknown as { coordinateSystem?: THREE.CoordinateSystem }).coordinateSystem ?? camera.coordinateSystem;
    updateMirrorCamera(camera, this.mirrorCamera, this.sea.level, MIRROR_CLIP_OFFSET_M, coordSystem);

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(_mClear);
    const prevWaterVisible = this.group.visible;
    const hideList = opts?.hide;
    const prevHide = hideList ? hideList.map((o) => o.visible) : null;
    const undoShadows = holdShadows(scene);
    const info = renderer.info?.render;
    const drawsBefore = info ? info.drawCalls : 0;
    try {
      this.group.visible = false;
      if (hideList) for (let i = 0; i < hideList.length; i++) hideList[i].visible = false;
      renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.mirrorTarget);
      renderer.render(scene, this.mirrorCamera);
    } finally {
      const drawsAfter = info ? info.drawCalls : drawsBefore;
      this.mirrorLastDraws = drawsAfter >= drawsBefore ? drawsAfter - drawsBefore : drawsAfter;
      this.group.visible = prevWaterVisible;
      if (hideList && prevHide) for (let i = 0; i < hideList.length; i++) hideList[i].visible = prevHide[i];
      renderer.setClearColor(_mClear, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
      renderer.setRenderTarget(prevTarget);
      undoShadows();
    }
    this.uMirrorWeight.value = weight;
    return true;
  }

  /** Change the kind of water. Nothing is compiled. */
  setWaterType(name: WaterTypeName): void {
    const p = WATER_TYPES[name];
    this.waterType = name;
    this.uExtinction.value.set(p.extinction[0], p.extinction[1], p.extinction[2]);
    this.uCausticScale.value = p.causticGain;
    this.sea.setColors(p.deep, p.scatter, p.bottom);
  }

  /**
   * Wind (m/s; it sets the state of the sea), the height of the waves (1 as made) and where the wind blows to (degrees
   * from +x to +z), reached in `easeSec` seconds. Boats and the picture change together.
   */
  setEnvironment(opts: { windSpeed?: number; waveScale?: number; windAngle?: number }, easeSec = 0): void {
    this.sea.setEnvironment(opts, easeSec);
  }

  /** The light on the water, spray and all: `StormSea.setLighting`. */
  setLighting(light: SeaLighting): void {
    this.sea.setLighting(light);
    this.spray?.setLight(light.sunColor, light.horizon);
  }

  private readonly coast = { depth: 0, shelter: 1 };
  private readonly roller = { height: 0, foam: 0 };
  /** The surface with the boat's wake and the rollers on it, m. (The short waves, 10 to 15 cm, are only in the picture.) */
  heightAt(x: number, z: number): number {
    const { sea } = this;
    let h = sea.heightAt(x, z) + (this.wake?.sampleHeight(x, z) ?? 0);
    if (this.isProActive) h += shoreRollerAt(x, z, sea.coastAt(x, z, this.coast).depth, sea.time, sea.state, this.roller).height;
    return h;
  }

  /** One frame: the waves, the wake of `boat` (without one it dies down), spray and what floats. Makes nothing. */
  update(renderer: THREE.WebGPURenderer | null, dt: number, camera: THREE.PerspectiveCamera, boat?: KelvinBoatInput | null): void {
    if (this.disposed) return;
    const { sea } = this;
    sea.update(dt, camera.position);
    if (this.fft && renderer) {
      this.fft.setWindAngle(sea.windAngle, sea.windShift);
      this.fft.update(renderer, sea.time, sea.state);
    }
    if (boat) this.wake?.update(boat, sea.time);
    else this.wake?.rest(dt);
    this.hullCutoutCtrl?.update(boat ?? null);
    this.spray?.update(dt, sea.time, sea.state);
    this.floaters?.ride(sea);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mirrorOn = false;
    this.uMirrorWeight.value = 0;
    this.mirrorLastDraws = 0;
    this.mirrorTarget?.dispose();
    this.sea.dispose();
    this.fft?.dispose();
    this.wake?.dispose();
    this.spray?.dispose();
    this.pictures?.dispose();
    this.floaters?.dispose();
    this.group.removeFromParent();
  }
}
