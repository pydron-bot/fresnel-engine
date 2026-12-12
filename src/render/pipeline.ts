/**
 * Unified HDR RenderPipeline (`RenderPipeline`) for Fresnel Engine (`v2.6.0+`):
 *  - Renders the 3D scene ONCE into a dedicated HalfFloat HDR `sceneTarget` with a hardware `DepthTexture`
 *    (eliminating WebGL 2 depth feedback loops cleanly across every pass!)
 *  - Modular quality-tiered post-processing chain:
 *      1. `GtaoPass` — Half-res Ground-Truth Ambient Occlusion + screen-space micro-contact shadows + bilateral blur
 *      2. `SsrPass` — Screen-space wet/glossy surface reflections (roads, plazas, puddles, water)
 *      3. `EnergyBloomPass` — CoD:AW 13-tap Karis-averaged HDR bloom
 *      4. `CinematicGradePass` — Bokeh Depth of Field + Speed Motion Blur + FXAA edge AA + AgX Filmic + Vignette
 *  - Handles 5 quality tiers (`phone | low | medium | high | ultra`), safe iOS/iPadOS DPR caps,
 *    and full-viewport resize events automatically.
 */
import * as THREE from 'three';
import { EnergyBloomPass } from './webgl/EnergyBloomPass';
import { GtaoPass } from './webgl/GtaoPass';
import { SsrPass } from './webgl/SsrPass';
import { CinematicGradePass } from './webgl/CinematicPass';
import {
  QUALITY_PROFILES,
  bindViewportResize,
  computeSafePixelRatio,
  detectDevice,
  type QualityTier,
} from '../core/quality';

export interface PipelineOptions {
  canvas?: HTMLCanvasElement;
  tier?: QualityTier;
  exposure?: number;
  bloomStrength?: number;
  bloomThreshold?: number;
  /** Enable GTAO + contact shadows on High/Ultra tiers (default `true`). */
  gtao?: boolean;
  /** Initial SSR wet-surface reflection strength (`0..0.75`, default `0`). */
  ssrStrength?: number;
}

export interface PipelineSettingsSnapshot {
  tier: QualityTier;
  exposure: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  gtaoEnabled: boolean;
  gtaoIntensity: number;
  contactShadows: number;
  ssrStrength: number;
  dofStrength: number;
  dofFocus: number;
  dofRange: number;
  motionBlur: number;
  aaEnabled: boolean;
}

export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly device = detectDevice();
  tier: QualityTier;

  private readonly sceneTarget: THREE.WebGLRenderTarget;
  private readonly pingA: THREE.WebGLRenderTarget;
  private readonly pingB: THREE.WebGLRenderTarget;
  private readonly depthTexture: THREE.DepthTexture;

  private readonly gtaoPass: GtaoPass;
  private readonly ssrPass: SsrPass;
  private readonly bloomPass: EnergyBloomPass;
  private readonly gradePass: CinematicGradePass;

  private readonly unbindResize: () => void;
  private width = 1280;
  private height = 720;
  private gtaoUserEnabled: boolean;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    opts: PipelineOptions = {},
  ) {
    this.tier = opts.tier ?? (this.device.isPhone ? 'phone' : this.device.isIPad ? 'medium' : 'high');
    this.gtaoUserEnabled = opts.gtao ?? true;

    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NoToneMapping; // Handled in CinematicGradePass (AgX)
    this.renderer.toneMappingExposure = opts.exposure ?? 1.05;
    this.renderer.info.autoReset = false;

    if (!opts.canvas && typeof document !== 'undefined') {
      document.body.appendChild(this.renderer.domElement);
    }

    // Dedicated scene target with hardware DepthTexture (never written to by post passes -> zero feedback loops!)
    this.depthTexture = new THREE.DepthTexture(1280, 720, THREE.UnsignedIntType);
    this.depthTexture.minFilter = THREE.NearestFilter;
    this.depthTexture.magFilter = THREE.NearestFilter;

    this.sceneTarget = new THREE.WebGLRenderTarget(1280, 720, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      depthTexture: this.depthTexture,
    });
    const postRtOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    this.pingA = new THREE.WebGLRenderTarget(1280, 720, postRtOpts);
    this.pingB = new THREE.WebGLRenderTarget(1280, 720, postRtOpts);

    this.gtaoPass = new GtaoPass(1280, 720, camera, { radius: 1.65, intensity: 1.15, contactShadows: 0.55 });
    this.gtaoPass.depthTexture = this.depthTexture;

    this.ssrPass = new SsrPass(1280, 720, camera);
    this.ssrPass.depthTexture = this.depthTexture;
    this.ssrPass.strength = opts.ssrStrength ?? 0;

    this.bloomPass = new EnergyBloomPass(1280, 720, {
      strength: opts.bloomStrength ?? 0.34,
      threshold: opts.bloomThreshold ?? 1.05,
      radius: 1.15,
      mipCount: 6,
    });

    this.gradePass = new CinematicGradePass(1280, 720, camera);
    this.gradePass.depthTexture = this.depthTexture;
    this.gradePass.exposure = opts.exposure ?? 1.05;

    this.unbindResize = bindViewportResize(this.renderer.domElement, (w, h) => this.resize(w, h));
    this.setQuality(this.tier);
  }

  setQuality(tier: QualityTier): void {
    this.tier = tier;
    const p = QUALITY_PROFILES[tier];
    this.bloomPass.enabled = p.enableBloom;
    // GTAO & Half-Res SSR run ONLY on High/Ultra so Phone/Low/Medium hold locked 60 fps on iPhone & laptops!
    this.gtaoPass.enabled = this.gtaoUserEnabled && (tier === 'high' || tier === 'ultra');
    this.ssrPass.enabled = tier === 'high' || tier === 'ultra';
    this.gradePass.aaEnabled = tier === 'medium' || tier === 'high' || tier === 'ultra';
    this.renderer.shadowMap.enabled = p.shadowMapSize > 0;
    this.resize(this.width, this.height);
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    const p = QUALITY_PROFILES[this.tier];
    const pr = computeSafePixelRatio(this.device, p.renderScale);
    const rw = Math.max(1, Math.round(this.width * pr));
    const rh = Math.max(1, Math.round(this.height * pr));

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.sceneTarget.setSize(rw, rh);
    this.pingA.setSize(rw, rh);
    this.pingB.setSize(rw, rh);
    this.gtaoPass.setSize(rw, rh);
    this.ssrPass.setSize(rw, rh);
    this.bloomPass.setSize(rw, rh);
    this.gradePass.setSize(rw, rh);
  }

  setExposure(v: number): void {
    this.renderer.toneMappingExposure = v;
    this.gradePass.exposure = v;
  }

  setBloom(strength: number, threshold?: number): void {
    this.bloomPass.strength = Math.max(0, strength);
    if (threshold !== undefined) this.bloomPass.threshold = threshold;
  }

  setGtao(enabled: boolean, intensity?: number, contactShadows?: number): void {
    this.gtaoUserEnabled = enabled;
    this.gtaoPass.enabled = enabled && (this.tier === 'medium' || this.tier === 'high' || this.tier === 'ultra');
    if (intensity !== undefined) this.gtaoPass.intensity = Math.max(0, intensity);
    if (contactShadows !== undefined) this.gtaoPass.contactShadows = Math.max(0, contactShadows);
  }

  setSunDirection(worldSunDir: THREE.Vector3): void {
    this.gtaoPass.setSunDirection(worldSunDir);
  }

  /** Set screen-space wet/glossy surface reflection strength (`0` = off, `0.15..0.7` = wet roads/plazas). */
  setSsr(strength: number, maxDistance?: number): void {
    this.ssrPass.strength = Math.max(0, Math.min(0.85, strength));
    if (maxDistance !== undefined) this.ssrPass.maxDistance = Math.max(4, maxDistance);
  }

  /** Configure Bokeh Depth of Field (`strength = 0` disables DoF). */
  setDof(strength: number, focusDist?: number, focusRange?: number): void {
    this.gradePass.dofStrength = Math.max(0, Math.min(1, strength));
    if (focusDist !== undefined) this.gradePass.dofFocus = Math.max(0.5, focusDist);
    if (focusRange !== undefined) this.gradePass.dofRange = Math.max(1, focusRange);
  }

  /** Set radial speed motion blur (`0..1`). */
  setMotionBlur(strength: number): void {
    this.gradePass.motionBlur = Math.max(0, Math.min(1, strength));
  }

  setAntiAliasing(enabled: boolean): void {
    this.gradePass.aaEnabled = enabled;
  }

  getSettings(): PipelineSettingsSnapshot {
    return {
      tier: this.tier,
      exposure: this.gradePass.exposure,
      bloomEnabled: this.bloomPass.enabled,
      bloomStrength: this.bloomPass.strength,
      gtaoEnabled: this.gtaoPass.enabled,
      gtaoIntensity: this.gtaoPass.intensity,
      contactShadows: this.gtaoPass.contactShadows,
      ssrStrength: this.ssrPass.strength,
      dofStrength: this.gradePass.dofStrength,
      dofFocus: this.gradePass.dofFocus,
      dofRange: this.gradePass.dofRange,
      motionBlur: this.gradePass.motionBlur,
      aaEnabled: this.gradePass.aaEnabled,
    };
  }

  render(_dt: number, sunDir?: THREE.Vector3): void {
    this.renderer.info.reset();
    if (sunDir) this.gtaoPass.setSunDirection(sunDir);

    // Direct hardware-AA forward path for Low & Phone (zero FBO copy / HalfFloat bandwidth overhead on mobile!)
    if (this.tier === 'low' || (this.tier === 'phone' && !this.bloomPass.enabled)) {
      this.renderer.toneMapping = THREE.AgXToneMapping;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      this.renderer.toneMapping = THREE.NoToneMapping;
      return;
    }

    // 1. Render 3D scene ONCE into HDR sceneTarget (+ hardware depthTexture)
    this.renderer.setRenderTarget(this.sceneTarget);
    this.renderer.render(this.scene, this.camera);

    let readBuf: THREE.WebGLRenderTarget = this.sceneTarget;
    let writeBuf: THREE.WebGLRenderTarget = this.pingA;
    const swap = () => {
      readBuf = writeBuf;
      writeBuf = readBuf === this.pingA ? this.pingB : this.pingA;
    };

    // 2. GTAO + Contact Shadows (half-res + bilateral blur)
    if (this.gtaoPass.enabled && this.gtaoPass.intensity > 0.001) {
      this.gtaoPass.renderToScreen = false;
      this.gtaoPass.render(this.renderer, writeBuf, readBuf);
      swap();
    }

    // 3. Screen-Space Wet/Glossy Reflections
    if (this.ssrPass.enabled && this.ssrPass.strength > 0.005) {
      this.ssrPass.renderToScreen = false;
      this.ssrPass.render(this.renderer, writeBuf, readBuf);
      swap();
    }

    // 4. CoD:AW Energy-Conserving HDR Bloom
    if (this.bloomPass.enabled && this.bloomPass.strength > 0.001) {
      this.bloomPass.renderToScreen = false;
      this.bloomPass.render(this.renderer, writeBuf, readBuf);
      swap();
    }

    // 5. Final Cinematic Grade (Bokeh DoF + Speed Motion Blur + FXAA + AgX + Vignette -> Screen!)
    this.gradePass.renderToScreen = true;
    this.gradePass.render(this.renderer, writeBuf, readBuf);
  }

  get stats(): { draws: number; triangles: number } {
    return {
      draws: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  dispose(): void {
    this.unbindResize();
    this.gtaoPass.dispose();
    this.ssrPass.dispose();
    this.bloomPass.dispose();
    this.gradePass.dispose();
    this.sceneTarget.dispose();
    this.depthTexture.dispose();
    this.pingA.dispose();
    this.pingB.dispose();
    this.renderer.dispose();
  }
}
