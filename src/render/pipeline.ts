/**
 * Unified HDR RenderPipeline (`RenderPipeline`) for @render-lab/engine:
 *  - Wraps Three.js `WebGLRenderer`, `EffectComposer` (HalfFloat HDR), `EnergyBloomPass` (CoD:AW Karis),
 *    and AgX Filmic Tone Mapping + Grade + Vignette in one zero-boilerplate class.
 *  - Handles 5 quality tiers (`phone | low | medium | high | ultra`), safe iOS/HiDPI DPR capping,
 *    and full-viewport resize events automatically.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { EnergyBloomPass } from './webgl/EnergyBloomPass';
import { AGX_GLSL } from './webgl/agxGlsl';
import {
  QUALITY_PROFILES,
  bindViewportResize,
  computeSafePixelRatio,
  detectDevice,
  type QualityTier,
} from '../core/quality';

const AgxGradeShader = {
  name: 'RenderEngineAgxGrade',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1.05 },
    uPunchy: { value: 0.45 },
    uVignette: { value: 0.24 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uPunchy, uVignette, uAspect;
    varying vec2 vUv;
    ${AGX_GLSL}
    void main() {
      vec4 t = texture2D(tDiffuse, vUv);
      vec3 c = rlAgxToneMapping(t.rgb * uExposure, uPunchy);
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      c *= 1.0 - uVignette * smoothstep(0.4, 1.15, length(d));
      gl_FragColor = sRGBTransferOETF(vec4(c, t.a));
    }
  `,
};

export interface PipelineOptions {
  canvas?: HTMLCanvasElement;
  tier?: QualityTier;
  exposure?: number;
  bloomStrength?: number;
  bloomThreshold?: number;
}

export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  readonly device = detectDevice();
  tier: QualityTier;

  private readonly composer: EffectComposer;
  private readonly bloomPass: EnergyBloomPass;
  private readonly gradePass: ShaderPass;
  private readonly unbindResize: () => void;
  private width = 1280;
  private height = 720;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    opts: PipelineOptions = {},
  ) {
    this.tier = opts.tier ?? (this.device.isPhone ? 'phone' : this.device.isIPad ? 'medium' : 'high');

    this.renderer = new THREE.WebGLRenderer({
      canvas: opts.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = opts.exposure ?? 1.05;
    this.renderer.info.autoReset = false;

    if (!opts.canvas && typeof document !== 'undefined') {
      document.body.appendChild(this.renderer.domElement);
    }

    const rt = new THREE.WebGLRenderTarget(1280, 720, {
      type: THREE.HalfFloatType,
      samples: this.tier === 'high' || this.tier === 'ultra' ? 4 : 0,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloomPass = new EnergyBloomPass(1280, 720, {
      strength: opts.bloomStrength ?? 0.34,
      threshold: opts.bloomThreshold ?? 1.05,
      radius: 1.15,
      mipCount: 6,
    });
    this.composer.addPass(this.bloomPass);
    this.gradePass = new ShaderPass(AgxGradeShader);
    this.gradePass.uniforms.uExposure.value = opts.exposure ?? 1.05;
    this.composer.addPass(this.gradePass);

    this.unbindResize = bindViewportResize(this.renderer.domElement, (w, h) => this.resize(w, h));
    this.setQuality(this.tier);
  }

  setQuality(tier: QualityTier): void {
    this.tier = tier;
    const p = QUALITY_PROFILES[tier];
    this.bloomPass.enabled = p.enableBloom;
    this.renderer.shadowMap.enabled = p.shadowMapSize > 0;
    this.resize(this.width, this.height);
  }

  resize(w: number, h: number): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    const p = QUALITY_PROFILES[this.tier];
    const pr = computeSafePixelRatio(this.device, p.renderScale);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(this.width, this.height);
    this.gradePass.uniforms.uAspect.value = this.camera.aspect;
  }

  setExposure(v: number): void {
    this.renderer.toneMappingExposure = v;
    this.gradePass.uniforms.uExposure.value = v;
  }

  render(dt: number): void {
    this.renderer.info.reset();
    if (this.tier === 'low') {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.composer.render(dt);
  }

  get stats(): { draws: number; triangles: number } {
    return {
      draws: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  dispose(): void {
    this.unbindResize();
    this.bloomPass.dispose();
    this.gradePass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
