/**
 * Hardened Three.js r186+ WebGPU Renderer Bootstrap & Guardrail Utilities.
 * Captures every real-hardware WebGPU/TSL trap discovered in Render Lab (v0.5.0 -> v1.8.2):
 *  - Proactive WebGPU adapter limit probing (up to 32 sampled textures / 32 samplers, falling back safely to 16)
 *  - `holdShadows(scene)` wrapper preventing secondary cameras (reflections, probes, pre-pass) from re-rendering live shadow maps
 *  - `guardLensflareForRenderTarget(flare)` fixing Three r186 LensflareMesh sub-resolution TAAU out-of-bounds CopyTextureToTexture
 *  - `disposeGpuDeferred(fn)` deferring GPU texture destruction past in-flight WebGPU Queue.Submit frames
 */
import * as THREE from 'three';

export interface WebGpuLimitsReport {
  hasWebGPU: boolean;
  maxSampledTextures: number;
  maxSamplers: number;
  requiredLimits: Record<string, number>;
}

/** Probe adapter limits upfront so lit shaders never silently hit WebGPU's conservative 16-texture default. */
export async function probeWebGpuLimits(): Promise<WebGpuLimitsReport> {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ limits?: Record<string, number> } | null> } }) : null;
  if (!nav?.gpu) {
    return { hasWebGPU: false, maxSampledTextures: 16, maxSamplers: 16, requiredLimits: {} };
  }
  try {
    const adapter = await nav.gpu.requestAdapter();
    const lim = adapter?.limits;
    const maxSampledTextures = Math.min(32, lim?.maxSampledTexturesPerShaderStage ?? 16);
    const maxSamplers = Math.min(32, lim?.maxSamplersPerShaderStage ?? 16);
    const requiredLimits: Record<string, number> = {};
    if (maxSampledTextures > 16) requiredLimits.maxSampledTexturesPerShaderStage = maxSampledTextures;
    if (maxSamplers > 16) requiredLimits.maxSamplersPerShaderStage = maxSamplers;
    return { hasWebGPU: Boolean(adapter), maxSampledTextures, maxSamplers, requiredLimits };
  } catch {
    return { hasWebGPU: false, maxSampledTextures: 16, maxSamplers: 16, requiredLimits: {} };
  }
}

/**
 * Temporarily disable `castShadow` on all shadow-casting lights in `scene` while rendering a secondary
 * camera (planar reflection mirror, probe cubemap, pre-pass, caustics) so Three's per-(camera, frameId)
 * ShadowNode cache never re-renders all shadow maps redundantly.
 */
export function holdShadows<T>(scene: THREE.Scene, fn: () => T): T {
  const held: THREE.Light[] = [];
  scene.traverse((o) => {
    const l = o as THREE.Light;
    if (l.isLight && l.castShadow) {
      l.castShadow = false;
      held.push(l);
    }
  });
  try {
    return fn();
  } finally {
    for (const l of held) l.castShadow = true;
  }
}

/** Defer GPU resource disposal past the in-flight WebGPU Queue.Submit (avoids "Destroyed texture used in a submit"). */
export function disposeGpuDeferred(disposeFn: () => void, delayMs = 200): void {
  setTimeout(disposeFn, delayMs);
}

/**
 * Guard Three r186 LensflareMesh against copying a 16×16 block outside a sub-resolution RenderTarget
 * (such as TAAU at 0.9× scale) when the sun projects near the viewport border.
 */
export function guardLensflareForRenderTarget(flare: THREE.Object3D): void {
  const ndc = new THREE.Vector3();
  const vp = new THREE.Vector4();
  const orig = flare.onBeforeRender.bind(flare);
  flare.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
    const rt = renderer.getRenderTarget();
    if (rt) {
      renderer.getViewport(vp);
      vp.multiplyScalar(renderer.getPixelRatio()).floor();
      ndc.setFromMatrixPosition(flare.matrixWorld).project(camera);
      const px = vp.x + (ndc.x * 0.5 + 0.5) * vp.z - 8;
      const pyBottom = vp.y + (ndc.y * 0.5 + 0.5) * vp.w - 8;
      const pyTop = vp.y + (0.5 - ndc.y * 0.5) * vp.w - 8;
      if (
        ndc.z < -1 || ndc.z > 1 ||
        px < 2 || px + 18 > rt.width ||
        pyBottom < 2 || pyBottom + 18 > rt.height ||
        pyTop < 2 || pyTop + 18 > rt.height
      ) {
        return;
      }
    }
    orig(renderer, scene, camera, geometry, material, group);
  };
}
