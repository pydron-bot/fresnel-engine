/**
 * Fresnel Engine — Open Water Pro (`src/experimental/openWaterPro.ts`).
 *
 * Opt-in ocean upgrade built directly on top of **`StormSea`** (`src/webgpu/water/stormSea.ts`) — zero fourth sea
 * class, zero download cost for games that do not import `fresnel-engine/experimental`.
 *
 * Tier policy:
 *  - **`phone` or WebGL 2:** keeps classic `StormSea` 6-wave Gerstner + scrolling normal-sheet ripples,
 *    plus optional `ShoreSprayEmitter`, `UnderwaterLensRig`, and `KelvinWakeField` (`<= 165` draws, `<= 310k` tris).
 *  - **`high` WebGPU:** adds 2×128² Stockham FFT cascades (`47 m`, `13.7 m`), Snell shore refraction & multi-line
 *    breakers, Langmuir wind streaks, Beer-Lambert optics, chromatic caustics, thin-crest SSS, Toksvig/Dupuy-Bruneton
 *    GGX glints, height-raising Kelvin V-wake, hull cockpit cutout, and `256` GPU wave-riding floaters.
 *  - **`ultra` WebGPU:** adds 3 cascades (`256² @ 53 m`, `128² @ 14.9 m`, `128² @ 4.3 m`) and `512` GPU floaters.
 */
import * as THREE from 'three/webgpu';
import { screenUV, uniform } from 'three/tsl';
import {
  DEFAULT_SEA_WAVES,
  StormSea,
  seaFoamTexture,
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
import { applyShorePhysics, applyWetShoreAlbedo, CurlingShoreBreakers, type CurlingWaveArc } from '../webgpu/water/shorePhysics';
import { applyBreakerFoam, applyWetRockAlbedo, ShoreSprayEmitter, type SprayBarrier } from '../webgpu/water/breakerFoam';
import { applySideBounceCaustics, applySubmergedCaustics, shadeWaterOptics, WATER_TYPES, type WaterTypeName } from '../webgpu/water/waterOptics';
import { UnderwaterLensRig } from '../webgpu/water/underwaterLens';
import { createHullCutoutController, KelvinWakeField, type KelvinBoatInput } from '../webgpu/water/kelvinWake';
import { GpuFloaters } from '../webgpu/water/gpuFloaters';

export {
  applyWetShoreAlbedo,
  applyWetRockAlbedo,
  applySubmergedCaustics,
  applySideBounceCaustics,
  WATER_TYPES,
  CurlingShoreBreakers,
  ShoreSprayEmitter,
  UnderwaterLensRig,
  KelvinWakeField,
  GpuFloaters,
  FftWaveCascades,
};
export type { KelvinBoatInput, SprayBarrier, FftCascadeConfig, CurlingWaveArc, WaterTypeName };

export type OpenWaterTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

export interface OpenWaterProOptions extends StormSeaOptions {
  tier?: OpenWaterTier;
  /** Explicitly disable pro extensions to render baseline `StormSea` for exact same-camera comparisons. */
  baselineOnly?: boolean;
  /** Mesh options forwarded to `StormSea.createMesh`. */
  mesh?: Omit<StormSeaMeshOptions, 'pro'>;
  /** Explicit FFT cascade preset override (WebGPU only). */
  cascades?: readonly FftCascadeConfig[];
  /** Coastal boulder/quay barriers that generate rhythmic wave-hit spray bursts. */
  barriers?: SprayBarrier[];
  /** Optional near-camera 3D curling breaker wave arcs along the shallow beach. */
  curlingArcs?: CurlingWaveArc[];
  /** Optional live water-type preset (`lagoon`, `openOcean`, `murkyCoast`, `harbour`). */
  waterType?: WaterTypeName;
  /** Optional sky/environment reflection override (clouds sky fallback, SSR march, or 1/3 calm planar mirror). */
  skyReflectOverride?: StormSeaProExtension['skyReflectOverride'];
  /** Enable height-displacing Kelvin V-wake (default `true`). */
  kelvinWake?: boolean;
  /** Enable tapered hull cockpit cutout so open boats stay dry (default `false`). */
  hullCutout?: boolean;
  /** Number of GPU wave-riding floaters (`0` disables; defaults: `0` phone, `256` high, `512` ultra). */
  floaterCount?: number;
  /** Placement predicate for floaters (return `false` inside land/quays/boats). */
  allowFloaterAt?: (x: number, z: number) => boolean;
  /** Optional placement center `[x, z]` for floaters. */
  floaterCenter?: readonly [number, number];
  /** Optional seabed prepass texture for true bent screen-space refraction. */
  refractTex?: THREE.Texture | null;
  /** Optional live scene color texture captured only while lens drops are active (enables true bent drops). */
  lensBgTex?: THREE.Texture | null;
  /** Optional sunlight visibility mask (`0` under quay/rocks/cloud, `1` open sunlit seabed) for caustics. */
  sunLitMask?: (worldXZ: any, depth: any, sunDir: any) => any;
  /** Beer-Lambert RGB extinction coefficients `[r, g, b]` (default clear coastal turquoise). */
  extinction?: readonly [number, number, number];
  /** Enable underwater Snell's window + god-ray shafts + marine snow + split waterline + lens drops (default `true`). */
  underwater?: boolean;
}

/** Detect whether a Three r186 renderer is using the WebGPU backend (safe in Node tests too). */
function isWebGPURenderer(renderer: THREE.WebGPURenderer | null | undefined): boolean {
  if (!renderer) return false;
  const backend = (renderer as unknown as { backend?: { isWebGPUBackend?: boolean } }).backend;
  return backend?.isWebGPUBackend === true;
}

export class OpenWaterPro {
  readonly group = new THREE.Group();
  readonly sea: StormSea;
  readonly mesh: THREE.Mesh;
  readonly fft: FftWaveCascades | null = null;
  readonly wake: KelvinWakeField | null = null;
  readonly spray: ShoreSprayEmitter | null = null;
  readonly curling: CurlingShoreBreakers | null = null;
  readonly underwater: UnderwaterLensRig | null = null;
  readonly floaters: GpuFloaters | null = null;
  readonly isProActive: boolean;
  readonly isWebGPU: boolean;
  readonly tier: OpenWaterTier;
  readonly memoryBytes: number;
  waterType: WaterTypeName = 'lagoon';

  private readonly uExtinction = uniform(new THREE.Vector3(0.44, 0.13, 0.10));
  private readonly uCausticScale = uniform(1.0);
  private readonly hullCutoutCtrl: ReturnType<typeof createHullCutoutController> | null = null;
  private refractTex: THREE.Texture | null;
  private disposed = false;

  constructor(renderer: THREE.WebGPURenderer | null, opts: OpenWaterProOptions = {}) {
    this.tier = opts.tier ?? 'high';
    this.isWebGPU = isWebGPURenderer(renderer);
    const baseline = opts.baselineOnly === true;
    const usePro = !baseline && this.tier !== 'phone' && this.tier !== 'low';
    const useFft = usePro && this.isWebGPU;
    this.isProActive = usePro;
    this.refractTex = opts.refractTex ?? null;

    this.group.name = baseline ? 'openWater: baseline StormSea' : `openWater: pro (${this.tier})`;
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
      this.wake = new KelvinWakeField(120, 128);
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

    let proExt: StormSeaProExtension | null = null;
    if (!baseline) {
      proExt = {
        replaceRipples: Boolean(fftNodes),
        snellWindow: usePro || opts.underwater !== false,
        vertexOffset: (worldXZ, cellSize, _depth, damp) => {
          let ox: any = 0;
          let oy: any = 0;
          let oz: any = 0;
          if (fftNodes) {
            const d = fftNodes.sampleDisp(worldXZ, cellSize, damp);
            ox = d.offset.x;
            oy = d.offset.y;
            oz = d.offset.z;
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
            applyShorePhysics({
              coastTex: ctx.coastTex,
              coastUv: ctx.coastUv,
              coastInside: ctx.coastInside,
              coastSize: ctx.coastSize,
              world: ctx.world,
              depth: ctx.depth,
              open: ctx.open,
              time: ctx.time,
              state: ctx.state,
              slope: ctx.slope,
              pinch: ctx.pinch,
              breakerOut: ctx.breaker,
              shoreNormalOut: ctx.shoreNormal,
              wetFadeOut: ctx.wetFade,
            });
            applyBreakerFoam({
              foamTex,
              worldXZ: ctx.world.xz,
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
            ctx.slope.x.addAssign(w.sx.negate());
            ctx.slope.y.addAssign(w.sz.negate());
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
                refractTex: this.refractTex,
                screenUv: screenUV,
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
    this.group.add(this.mesh);

    if (!baseline && opts.barriers && opts.barriers.length > 0) {
      this.spray = new ShoreSprayEmitter(opts.barriers, this.tier === 'phone' ? 96 : 220);
      this.spray.setWaveSampler((x, z, t) => this.sea.heightAt(x, z, t));
      this.group.add(this.spray.mesh);
    }

    if (usePro && opts.curlingArcs && opts.curlingArcs.length > 0) {
      this.curling = new CurlingShoreBreakers(opts.curlingArcs);
      this.group.add(this.curling.mesh);
    }

    if (!baseline && opts.underwater !== false) {
      this.underwater = new UnderwaterLensRig({
        speckCount: this.tier === 'phone' ? 80 : this.tier === 'ultra' ? 320 : 220,
        shaftCount: this.tier === 'phone' ? 4 : 6,
        waterLevel: opts.level ?? 0,
        lensBgTex: opts.lensBgTex ?? null,
      });
      this.group.add(this.underwater.group);
    }

    const fCount = opts.floaterCount ?? (baseline ? 0 : this.tier === 'ultra' ? 512 : this.tier === 'high' ? 256 : 0);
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
      });
      this.group.add(this.floaters.group);
    }

    this.memoryBytes =
      (this.fft?.memoryBytes ?? 0) +
      (this.wake ? this.wake.res * this.wake.res * 8 : 0);
  }

  /** Attach camera-locked waterline split meniscus & surfacing lens drops. */
  attachCamera(camera: THREE.PerspectiveCamera): void {
    this.underwater?.attachToCamera(camera);
  }

  /** Switch water-type preset (`lagoon`, `openOcean`, `murkyCoast`, `harbour`) live without recompiling shaders. */
  setWaterType(name: WaterTypeName): void {
    const p = WATER_TYPES[name];
    this.waterType = name;
    this.uExtinction.value.set(p.extinction[0], p.extinction[1], p.extinction[2]);
    this.uCausticScale.value = p.causticGain;
    this.sea.setColors(p.deep, p.scatter, p.bottom);
  }

  /** Eased live wind speed (m/s), wave height (m trough-to-crest up to 10 m), and swell direction (degrees). */
  setEnvironment(opts: { windSpeed?: number; waveHeight?: number; swellDirection?: number }, easeSec = 0): void {
    this.sea.setEnvironment(opts, easeSec);
  }

  /** Update optional bent seabed prepass texture at runtime. */
  setRefractTexture(tex: THREE.Texture | null): void {
    this.refractTex = tex;
  }

  /** Advance waves, FFT compute cascades, Kelvin wake, spray, floaters, and underwater lens rig. */
  update(
    renderer: THREE.WebGPURenderer | null,
    dt: number,
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    boat?: KelvinBoatInput | null,
    sunColor?: THREE.Color | null,
  ): void {
    if (this.disposed) return;
    this.sea.update(dt, camera.position);
    if (this.fft && renderer && this.isWebGPU) {
      this.fft.update(renderer, this.sea.time, this.sea.state);
    }
    if (this.wake && boat) {
      this.wake.update(boat, this.sea.time);
    }
    if (this.hullCutoutCtrl && boat) {
      this.hullCutoutCtrl.update(boat);
    }
    if (this.spray) {
      const sunTint = Math.min(1.0, Math.max(0.28, sunDir.y * 1.4 + 0.3));
      this.spray.update(dt, this.sea.time, this.sea.state, camera, sunTint);
    }
    if (this.curling) {
      const p = WATER_TYPES[this.waterType];
      const sunCol = sunColor ? sunColor.clone() : new THREE.Color(1, 0.96, 0.88).multiplyScalar(Math.max(0.05, Math.min(1.0, sunDir.y * 2.2)));
      this.curling.update(this.sea.time, this.sea.state, sunDir, sunCol, new THREE.Color(p.deep), new THREE.Color(p.scatter));
    }
    if (this.floaters) {
      this.floaters.update(this.sea.time, this.sea.state);
    }
    if (this.underwater) {
      this.underwater.update(
        dt,
        this.sea.time,
        camera,
        (x, z) => this.sea.heightAt(x, z),
        sunDir,
        this.sea.state,
      );
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sea.dispose();
    this.fft?.dispose();
    this.wake?.dispose();
    this.spray?.dispose();
    this.curling?.dispose();
    this.underwater?.dispose();
    this.floaters?.dispose();
    this.group.removeFromParent();
  }
}
