/**
 * `WebGPURenderer` bootstrap: WebGPU where the browser has it, else three's WebGL 2 backend of the same renderer.
 *
 * From Render Lab's `main.ts`:
 *  - **Adapter limit negotiation.** Ultra (4 CSM cascades + 6 point-light shadow maps + multi-layer PBR terrain/plaza +
 *    cloud shadows + caustics + world AO) must never hit WebGPU's conservative 16-texture default when the GPU supports
 *    more per stage (typically 32–48 on desktop). Probe `navigator.gpu.requestAdapter()` first and request up to 32
 *    `maxSampledTexturesPerShaderStage` / `maxSamplersPerShaderStage`, clamped to the adapter (NVIDIA Vulkan/D3D12 caps
 *    samplers at 16 even when sampled textures allow 32–48).
 *  - **Automatic WebGL 2 fallback** when WebGPU init fails (no adapter, blocklisted driver…), `forceWebGL` to compare.
 *  - **Device-lost / context-lost reporting** instead of a silent black screen.
 *  - **Stage binding limit** (`min(sampledTextures, samplers)` on WebGPU, `MAX_TEXTURE_IMAGE_UNITS` on WebGL 2) so
 *    callers can cap simultaneous point-light shadows on strict 16-unit GPUs.
 */
import * as THREE from 'three/webgpu';
import { installGpuLeakWorkarounds } from './gpuLeaks';
import { guardTimerQueries } from './timing';

export interface GpuRendererOptions {
  /** Force three's WebGL 2 backend (Render Lab: `?backend=webgl`). */
  forceWebGL?: boolean;
  /** GPU timestamp queries (Render Lab disables them on iOS/iPadOS). Default true. */
  trackTimestamp?: boolean;
  /** Default `'high-performance'`. */
  powerPreference?: GpuPowerPreference;
  /** MSAA on the default framebuffer. Render Lab runs its own AA in post: default false. */
  antialias?: boolean;
  /** Cap for the negotiated per-stage sampler / sampled-texture limits. Default 32. */
  maxStageBindings?: number;
  /** Called with a human-readable message on fatal init failure, device loss or WebGL context loss. */
  onFatal?: (message: string) => void;
  /** Apply the three r186 leak workarounds (`installGpuLeakWorkarounds`). Default true. */
  leakWorkarounds?: boolean;
  /** Extra `WebGPURenderer` parameters. */
  rendererParams?: Record<string, unknown>;
}

export interface GpuRendererInfo {
  renderer: THREE.WebGPURenderer;
  /** True on the WebGPU backend, false on the WebGL 2 fallback. */
  isWebGPU: boolean;
  /** `'WebGPU'` or `'WebGL 2'`. */
  backendName: 'WebGPU' | 'WebGL 2';
  /** One sentence explaining why this backend is in use. */
  backendWhy: string;
  /** `min(maxSampledTexturesPerShaderStage, maxSamplersPerShaderStage)` (WebGPU) or `MAX_TEXTURE_IMAGE_UNITS` (WebGL 2). */
  stageBindingLimit: number;
  /** The limits requested from the adapter (empty when the defaults were enough or on WebGL 2). */
  requiredLimits: Record<string, number>;
  /** True when WebGPU was attempted and failed, so the WebGL 2 backend was used instead. */
  fellBack: boolean;
}

export type GpuPowerPreference = 'high-performance' | 'low-power';
type AdapterLike = { limits?: Record<string, number> };
type GpuLike = { requestAdapter(o?: object): Promise<AdapterLike | null> };

/** Probe the adapter and build the `requiredLimits` Render Lab requests (up to `cap`, default 32). */
export async function negotiateGpuLimits(cap = 32, powerPreference: GpuPowerPreference = 'high-performance'): Promise<Record<string, number>> {
  const requiredLimits: Record<string, number> = {};
  const gpu = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: GpuLike }).gpu : undefined;
  if (!gpu) return requiredLimits;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference });
    const lim = adapter?.limits;
    if (lim) {
      if ((lim.maxSampledTexturesPerShaderStage ?? 16) > 16) {
        requiredLimits.maxSampledTexturesPerShaderStage = Math.min(cap, lim.maxSampledTexturesPerShaderStage);
      }
      if ((lim.maxSamplersPerShaderStage ?? 16) > 16) {
        requiredLimits.maxSamplersPerShaderStage = Math.min(cap, lim.maxSamplersPerShaderStage);
      }
    }
  } catch { /* fall back to default limits */ }
  return requiredLimits;
}

/** True when `renderer` runs on the WebGPU backend (false on the WebGL 2 fallback). */
export function isWebGpuBackend(renderer: THREE.WebGPURenderer): boolean {
  return !!(renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend;
}

/** Per-stage texture/sampler capacity of the active backend. */
export function stageBindingLimitOf(renderer: THREE.WebGPURenderer): number {
  if (isWebGpuBackend(renderer)) {
    const lim = (renderer.backend as unknown as { device?: { limits?: Record<string, number> } }).device?.limits;
    return Math.min(lim?.maxSampledTexturesPerShaderStage ?? 16, lim?.maxSamplersPerShaderStage ?? 16);
  }
  const gl = (renderer.backend as unknown as { gl?: WebGL2RenderingContext }).gl;
  return gl ? Number(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS)) || 16 : 16;
}

/**
 * Create and initialise a `WebGPURenderer`: negotiated limits, WebGL 2 fallback on init failure, device/context
 * loss reporting. Throws (after calling `onFatal`) only when neither backend starts.
 */
export async function createGpuRenderer(opts: GpuRendererOptions = {}): Promise<GpuRendererInfo> {
  if (opts.leakWorkarounds !== false) installGpuLeakWorkarounds();
  const forceWebGL = !!opts.forceWebGL;
  const powerPreference = opts.powerPreference ?? 'high-performance';
  const onFatal = opts.onFatal ?? ((m: string) => console.error(m));
  const requiredLimits = forceWebGL ? {} : await negotiateGpuLimits(opts.maxStageBindings ?? 32, powerPreference);
  const base = { antialias: opts.antialias ?? false, powerPreference, ...(opts.rendererParams ?? {}) };

  let fellBack = false;
  let initError = '';
  let renderer = new THREE.WebGPURenderer({ ...base, forceWebGL, trackTimestamp: opts.trackTimestamp ?? true, requiredLimits } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
  try {
    await renderer.init();
  } catch (e) {
    if (!forceWebGL) {
      console.warn('WebGPU init failed; retrying automatically with WebGL 2 backend:', e);
      initError = String((e as Error)?.message ?? e).slice(0, 200);
      try { renderer.dispose(); } catch { /* ignore */ }
      fellBack = true;
      renderer = new THREE.WebGPURenderer({ ...base, forceWebGL: true, trackTimestamp: false } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
      try {
        await renderer.init();
      } catch (e2) {
        onFatal(`Could not start WebGPU or WebGL 2 renderer:\n${(e2 as Error).message ?? e2}`);
        throw e2;
      }
    } else {
      onFatal(`Could not start WebGL 2 renderer:\n${(e as Error).message ?? e}`);
      throw e;
    }
  }
  const isWebGPU = isWebGpuBackend(renderer);
  // WebGL 2: one GPU timer query at a time (three's render and compute pools each start their own; v6.6.2).
  if (!isWebGPU) guardTimerQueries(renderer.backend);
  // Surface GPU device loss or WebGL context loss immediately instead of leaving a silent black screen.
  if (isWebGPU) {
    const dev = (renderer.backend as unknown as { device?: { lost?: Promise<{ reason?: string; message?: string }> } }).device;
    dev?.lost?.then((info) => {
      if (info.reason !== 'destroyed') onFatal(`WebGPU device lost (${info.reason}): ${info.message || 'GPU memory/driver reset'}`);
    });
  }
  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    onFatal('WebGL 2 context lost (browser reclaimed GPU memory).');
  });
  const hasGpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
  const backendWhy = isWebGPU
    ? 'Rendering with WebGPU. Add ?backend=webgl to the address to compare three\'s WebGL 2 fallback.'
    : forceWebGL ? 'WebGL 2 forced by ?backend=webgl (WebGPURenderer\'s fallback backend). Remove it to use WebGPU where the browser has it.'
      : hasGpu ? `This browser has WebGPU but it did not start${initError ? ` (${initError})` : ' (no usable adapter)'}, so WebGPURenderer fell back to its WebGL 2 backend.`
        : 'This browser has no WebGPU, so WebGPURenderer fell back to its WebGL 2 backend.';
  return {
    renderer,
    isWebGPU,
    backendName: isWebGPU ? 'WebGPU' : 'WebGL 2',
    backendWhy,
    stageBindingLimit: stageBindingLimitOf(renderer),
    requiredLimits,
    fellBack,
  };
}
