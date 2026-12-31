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
import { cameraPosition, length, screenUV, smoothstep, vec2, uniform, viewportTexture } from 'three/tsl';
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
  readonly memoryBytes: number;
  waterType: WaterTypeName = 'lagoon';

  private readonly uExtinction = uniform(new THREE.Vector3(0.44, 0.13, 0.10));
  private readonly uCausticScale = uniform(1.0);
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
        skyReflectOverride: opts.skyReflectOverride,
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
      (this.wake ? this.wake.res * this.wake.res * 8 : 0);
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
    this.sea.dispose();
    this.fft?.dispose();
    this.wake?.dispose();
    this.spray?.dispose();
    this.pictures?.dispose();
    this.floaters?.dispose();
    this.group.removeFromParent();
  }
}
