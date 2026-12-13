/**
 * Optional WebGPU / TSL Renderer Path & High-Density Swarm Field (`webgpuPipeline.ts`)
 * for Fresnel Engine (`v3.0.0`):
 *  - `createAdaptivePipeline(scene, camera, opts)` probes WebGPU via `probeWebGpuLimits()`, initializes
 *    `three/webgpu` `WebGPURenderer` with safe adapter limits & AgX tone mapping when `preferWebGpu: true`,
 *    and falls back automatically to the full WebGL 2 `RenderPipeline` (GTAO + SSR + EnergyBloom + DoF + FXAA).
 *  - `ComputeSwarmField` drives 256–2,048 instanced ambient boids/fireflies/dust motes/drones in 1 draw call
 *    with cohesive vortex attraction, turbulence, and height clamping.
 */
import * as THREE from 'three';
import { RenderPipeline, type PipelineOptions } from '../pipeline';
import { probeWebGpuLimits, type WebGpuLimitsReport } from './bootstrap';
import {
  QUALITY_PROFILES,
  bindViewportResize,
  computeSafePixelRatio,
  detectDevice,
  type QualityTier,
} from '../../core/quality';

export type RendererBackend = 'webgpu' | 'webgl2';

export interface AdaptivePipelineOptions extends PipelineOptions {
  /** Try WebGPU (`three/webgpu`) first and fall back to WebGL 2 if unavailable (default `false`). */
  preferWebGpu?: boolean;
}

export interface AdaptivePipelineHandle {
  readonly backend: RendererBackend;
  readonly domElement: HTMLCanvasElement;
  readonly limits: WebGpuLimitsReport;
  /** Non-null when running on WebGL 2 (gives full access to GTAO/SSR/DoF/MotionBlur controls). */
  readonly webglPipeline: RenderPipeline | null;
  setQuality(tier: QualityTier): void;
  setExposure(exposure: number): void;
  render(dt: number, sunDir?: THREE.Vector3): void;
  dispose(): void;
}

interface DynamicWebGpuRenderer {
  domElement: HTMLCanvasElement;
  toneMapping: THREE.ToneMapping;
  toneMappingExposure: number;
  shadowMap: { enabled: boolean };
  init(): Promise<void>;
  setPixelRatio(pr: number): void;
  setSize(w: number, h: number, updateStyle?: boolean): void;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
  dispose(): void;
}

/**
 * Create an adaptive Fresnel Engine rendering pipeline supporting both WebGPU (`three/webgpu`)
 * and WebGL 2 (`RenderPipeline`) behind one unified handle.
 */
export async function createAdaptivePipeline(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  opts: AdaptivePipelineOptions = {},
): Promise<AdaptivePipelineHandle> {
  const limits = await probeWebGpuLimits();

  if (opts.preferWebGpu && limits.hasWebGPU && typeof window !== 'undefined') {
    try {
      const mod = (await import('three/webgpu')) as unknown as {
        WebGPURenderer: new (params: Record<string, unknown>) => DynamicWebGpuRenderer;
      };
      const device = detectDevice();
      let tier: QualityTier = opts.tier ?? (device.isPhone ? 'phone' : device.isIPad ? 'medium' : 'high');
      const wgpu = new mod.WebGPURenderer({
        canvas: opts.canvas,
        antialias: tier !== 'low',
        requiredLimits: limits.requiredLimits,
      });
      await wgpu.init();
      wgpu.toneMapping = THREE.AgXToneMapping;
      wgpu.toneMappingExposure = opts.exposure ?? 1.05;
      wgpu.shadowMap.enabled = QUALITY_PROFILES[tier].shadowMapSize > 0;
      if (!opts.canvas && typeof document !== 'undefined') {
        document.body.appendChild(wgpu.domElement);
      }

      let curW = window.innerWidth || 1280;
      let curH = window.innerHeight || 720;
      const resize = (w: number, h: number) => {
        curW = Math.max(1, w);
        curH = Math.max(1, h);
        const p = QUALITY_PROFILES[tier];
        wgpu.setPixelRatio(computeSafePixelRatio(device, p.renderScale));
        wgpu.setSize(curW, curH, false);
        camera.aspect = curW / curH;
        camera.updateProjectionMatrix();
      };
      const unbind = bindViewportResize(wgpu.domElement, resize);
      resize(curW, curH);

      return {
        backend: 'webgpu',
        domElement: wgpu.domElement,
        limits,
        webglPipeline: null,
        setQuality(nextTier: QualityTier) {
          tier = nextTier;
          wgpu.shadowMap.enabled = QUALITY_PROFILES[tier].shadowMapSize > 0;
          resize(curW, curH);
        },
        setExposure(v: number) {
          wgpu.toneMappingExposure = v;
        },
        render() {
          wgpu.render(scene, camera);
        },
        dispose() {
          unbind();
          wgpu.dispose();
        },
      };
    } catch {
      // Fall through cleanly to WebGL 2 RenderPipeline
    }
  }

  const pipeline = new RenderPipeline(scene, camera, opts);
  return {
    backend: 'webgl2',
    domElement: pipeline.renderer.domElement,
    limits,
    webglPipeline: pipeline,
    setQuality: (t) => pipeline.setQuality(t),
    setExposure: (v) => pipeline.setExposure(v),
    render: (dt, sunDir) => pipeline.render(dt, sunDir),
    dispose: () => pipeline.dispose(),
  };
}

// `ComputeSwarmField` moved to `src/vfx/swarmField.ts` (WebGPU/TSL node material); re-exported here.
export { ComputeSwarmField, type SwarmOptions } from '../../vfx/swarmField';
