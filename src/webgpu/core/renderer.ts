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
import { watchPageHidden } from '../../core/lightingHealth';
import { hasRecentRecovery, recoveryStores, type RecoveryStores } from '../../core/rendererRecovery';
import { installAttributeUploadSkip } from './attributeUploads';
import { installDfgGuard, watchDfgTable } from './dfgGuard';
import { installFlatSwizzles } from './flatSwizzles';
import { installUniformUploadMerge } from './uniformUploads';
import { installQuietFrames } from './quietFrames';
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
  /**
   * Called once when the GPU device (WebGPU) or the context (WebGL 2) is lost, after `onFatal`: not for a renderer
   * let go with {@link releaseGpuRenderer}. Everything drawn after this fails; a game stops and recovers (reloads).
   */
  onLost?: (message: string) => void;
  /** 6.17.1: merge uniform buffers' nearby dirty ranges into one upload (default true; `uniformUploads.ts`). */
  mergeUniformUploads?: boolean;
  /** Send a vertex or instance buffer only when its `version` changed (default true; `attributeUploads.ts`). */
  skipUnchangedAttributes?: boolean;
  /** Apply the remaining three r188 leak workarounds (`installGpuLeakWorkarounds`). Default true. */
  leakWorkarounds?: boolean;
  /** Override whether this start follows a GPU loss recovery (defaults to checking `RendererRecovery`'s record). */
  afterLoss?: boolean;
  /** Game-specific `RendererRecovery` storage key to check alongside `LAST_RECOVERY_KEY`. */
  recoveryKey?: string;
  /** Storage override for `RendererRecovery` checks (used by tests). */
  recoveryStores?: RecoveryStores;
  /** Wait between `requestAdapter()` retries after a GPU loss, ms. Default {@link ADAPTER_RETRY_MS} (500). */
  adapterRetryMs?: number;
  /** Maximum total wait for `requestAdapter()` retries after a GPU loss, ms. Default {@link ADAPTER_MAX_WAIT_MS} (5000). */
  adapterMaxWaitMs?: number;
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

/** Delay between `requestAdapter()` retries when starting right after a GPU loss, ms. */
export const ADAPTER_RETRY_MS = 500;
/** Total time budget for `requestAdapter()` retries after a GPU loss before falling back to WebGL 2, ms. */
export const ADAPTER_MAX_WAIT_MS = 5000;

export type GpuPowerPreference = 'high-performance' | 'low-power';
type AdapterLike = { limits?: Record<string, number> };
type GpuLike = { requestAdapter(o?: object): Promise<AdapterLike | null> };

function limitsFromAdapter(adapter: AdapterLike | null, cap = 32): Record<string, number> {
  const requiredLimits: Record<string, number> = {};
  const lim = adapter?.limits;
  if (lim) {
    if ((lim.maxSampledTexturesPerShaderStage ?? 16) > 16) {
      requiredLimits.maxSampledTexturesPerShaderStage = Math.min(cap, lim.maxSampledTexturesPerShaderStage);
    }
    if ((lim.maxSamplersPerShaderStage ?? 16) > 16) {
      requiredLimits.maxSamplersPerShaderStage = Math.min(cap, lim.maxSamplersPerShaderStage);
    }
  }
  return requiredLimits;
}

async function requestAdapterSafe(gpu: GpuLike, powerPreference: GpuPowerPreference): Promise<AdapterLike | null> {
  try {
    return await gpu.requestAdapter({ powerPreference });
  } catch {
    return null;
  }
}

/**
 * Ask for a WebGPU adapter. On an ordinary first start, return immediately on `null` (zero wait). Only when
 * `afterLoss` is true (a start after `RendererRecovery` recorded a loss), retry every `retryMs` up to `maxWaitMs`.
 */
async function acquireGpuAdapter(
  gpu: GpuLike,
  powerPreference: GpuPowerPreference,
  afterLoss: boolean,
  retryMs = ADAPTER_RETRY_MS,
  maxWaitMs = ADAPTER_MAX_WAIT_MS,
): Promise<{ adapter: AdapterLike | null; refused: number }> {
  let adapter = await requestAdapterSafe(gpu, powerPreference);
  if (adapter) return { adapter, refused: 0 };
  let refused = 1;
  if (!afterLoss) return { adapter: null, refused };
  let waited = 0;
  while (waited < maxWaitMs) {
    const step = Math.min(retryMs, maxWaitMs - waited);
    await new Promise<void>((r) => setTimeout(r, step));
    waited += step;
    adapter = await requestAdapterSafe(gpu, powerPreference);
    if (adapter) return { adapter, refused };
    refused++;
  }
  return { adapter: null, refused };
}

/** Probe the adapter and build the `requiredLimits` Render Lab requests (up to `cap`, default 32). */
export async function negotiateGpuLimits(cap = 32, powerPreference: GpuPowerPreference = 'high-performance'): Promise<Record<string, number>> {
  const gpu = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: GpuLike }).gpu : undefined;
  if (!gpu) return {};
  return limitsFromAdapter(await requestAdapterSafe(gpu, powerPreference), cap);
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

/** Renderers let go on purpose ({@link releaseGpuRenderer}): their device's loss is expected, not reported. */
const released = new WeakSet<object>();

/**
 * Let go of a renderer's GPU now, before the page navigates (a map switch reloads the page): three's caches, the
 * WebGPU device destroyed (`WebGPUBackend.dispose` destroys a device it requested), or the WebGL 2 context lost on
 * purpose. A browser frees a page's GPU memory when it gets round to it, which can be after the next page has
 * allocated its own (iOS Safari: two maps' worth at once, then a lost device). Idempotent; its loss isn't reported.
 */
export async function releaseGpuRenderer(renderer: THREE.WebGPURenderer): Promise<void> {
  if (released.has(renderer)) return;
  released.add(renderer);
  const backend = renderer.backend as unknown as { device?: { destroy?: () => void } | null; gl?: WebGL2RenderingContext | null };
  const device = backend.device ?? null;
  const gl = backend.gl ?? null;
  try {
    await renderer.dispose();
  } catch {
    // A renderer whose device is already gone can throw on the way down: the destroy below still runs.
  }
  try {
    device?.destroy?.();
  } catch {
    /* already destroyed */
  }
  try {
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    /* already lost */
  }
}

export const NO_FLOAT_RT_MESSAGE =
  'This browser’s WebGL 2 graphics cannot draw to floating-point textures, so this page cannot render here.';

/**
 * Returns false only when a live WebGL 2 backend lacks both `EXT_color_buffer_float` and
 * `EXT_color_buffer_half_float` (without either, HDR/post `HalfFloatType` render targets draw black).
 */
export function hasWebGL2FloatRenderTarget(
  renderer: Pick<THREE.WebGPURenderer, 'backend'>,
): boolean {
  if (isWebGpuBackend(renderer as THREE.WebGPURenderer)) return true;
  const gl = (renderer.backend as unknown as { gl?: { getExtension?: (name: string) => unknown } })?.gl;
  if (!gl || typeof gl.getExtension !== 'function') return true;
  return !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
}

/**
 * Create and initialise a `WebGPURenderer`: negotiated limits, WebGL 2 fallback on init failure, device/context
 * loss reporting. Throws (after calling `onFatal`) only when neither backend starts.
 */
export async function createGpuRenderer(opts: GpuRendererOptions = {}): Promise<GpuRendererInfo> {
  if (opts.leakWorkarounds !== false) installGpuLeakWorkarounds();
  installFlatSwizzles();
  installDfgGuard();
  watchPageHidden();
  const forceWebGL = !!opts.forceWebGL;
  const powerPreference = opts.powerPreference ?? 'high-performance';
  const onFatal = opts.onFatal ?? ((m: string) => console.error(m));
  const gpu = typeof navigator !== 'undefined' ? (navigator as Navigator & { gpu?: GpuLike }).gpu : undefined;
  const hasGpu = !!gpu;
  const afterLoss = opts.afterLoss ?? hasRecentRecovery(opts.recoveryStores ?? recoveryStores(), opts.recoveryKey);
  const customAdapter = !!(opts.rendererParams && 'adapter' in opts.rendererParams && opts.rendererParams.adapter);
  let refused = 0;
  let requiredLimits: Record<string, number> = {};
  let adapterMissing = false;
  if (!forceWebGL && gpu) {
    const probe = await acquireGpuAdapter(
      gpu,
      powerPreference,
      afterLoss,
      opts.adapterRetryMs ?? ADAPTER_RETRY_MS,
      opts.adapterMaxWaitMs ?? ADAPTER_MAX_WAIT_MS,
    );
    refused = probe.refused;
    requiredLimits = limitsFromAdapter(probe.adapter, opts.maxStageBindings ?? 32);
    adapterMissing = !probe.adapter && !customAdapter;
  }
  const base = { antialias: opts.antialias ?? false, powerPreference, ...(opts.rendererParams ?? {}) };

  let fellBack = false;
  let initError = '';
  let renderer: THREE.WebGPURenderer;
  if (!forceWebGL && adapterMissing) {
    fellBack = true;
    renderer = new THREE.WebGPURenderer({ ...base, forceWebGL: true } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
    try {
      await renderer.init();
    } catch (e2) {
      onFatal(`Could not start WebGPU or WebGL 2 renderer:\n${(e2 as Error).message ?? e2}`);
      throw e2;
    }
  } else {
    renderer = new THREE.WebGPURenderer({ ...base, forceWebGL, requiredLimits } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
    try {
      await renderer.init();
    } catch (e) {
      if (!forceWebGL) {
        console.warn('WebGPU init failed; retrying automatically with WebGL 2 backend:', e);
        initError = String((e as Error)?.message ?? e).slice(0, 200);
        try { renderer.dispose(); } catch { /* ignore */ }
        fellBack = true;
        renderer = new THREE.WebGPURenderer({ ...base, forceWebGL: true } as ConstructorParameters<typeof THREE.WebGPURenderer>[0]);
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
  }
  const isWebGPU = isWebGpuBackend(renderer);
  if (!isWebGPU && !hasWebGL2FloatRenderTarget(renderer)) {
    onFatal(NO_FLOAT_RT_MESSAGE);
    throw new Error(NO_FLOAT_RT_MESSAGE);
  }
  // 6.17.1: uniform buffers' nearby dirty ranges uploaded in one call, not one per gap (`uniformUploads.ts`).
  if (opts.mergeUniformUploads !== false) installUniformUploadMerge(renderer.backend);
  // Vertex and instance buffers: only those that changed (`attributeUploads.ts`).
  if (opts.skipUnchangedAttributes !== false) installAttributeUploadSkip(renderer.backend);
  // Its statistics hold every scene that made something on the GPU (`gpuLeaks.ts`).
  if (opts.leakWorkarounds !== false) installGpuLeakWorkarounds(renderer);
  // What three makes anew for every object drawn (`quietFrames.ts`).
  installQuietFrames(renderer);
  // The table every standard material is lit through: read back once sent (`dfgGuard.ts`).
  watchDfgTable(renderer, () => released.has(renderer));
  // WebGL 2: one GPU timer query at a time (three's render and compute pools each start their own; v6.6.2).
  if (!isWebGPU) guardTimerQueries(renderer.backend);
  // Note: `vertexArrays.ts` is no longer needed on three r188 (WebGLBackend.releaseBuffer deletes VAOs via `vaoKeys`).
  // Surface GPU device loss or WebGL context loss immediately instead of leaving a silent black screen (not for a
  // renderer released on purpose: `releaseGpuRenderer`).
  let lostOnce = false;
  const lost = (m: string) => {
    if (lostOnce || released.has(renderer)) return;
    lostOnce = true;
    onFatal(m);
    opts.onLost?.(m);
  };
  if (isWebGPU) {
    const dev = (renderer.backend as unknown as { device?: { lost?: Promise<{ reason?: string; message?: string }> } }).device;
    dev?.lost?.then((info) => {
      // 'destroyed' is `device.destroy()`: by the page itself (a release), or by a page that broke it (a test).
      if (info.reason !== 'destroyed' || !released.has(renderer)) lost(`WebGPU device lost (${info.reason}): ${info.message || 'GPU memory/driver reset'}`);
    });
  }
  renderer.domElement.addEventListener('webglcontextlost', (ev) => {
    ev.preventDefault();
    lost('WebGL 2 context lost (browser reclaimed GPU memory).');
  });
  const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;
  const backendWhy = isWebGPU
    ? refused > 0
      ? `Rendering with WebGPU after a stop (adapter refused ${times(refused)} before starting). Add ?backend=webgl to the address to compare three's WebGL 2 fallback.`
      : 'Rendering with WebGPU. Add ?backend=webgl to the address to compare three\'s WebGL 2 fallback.'
    : forceWebGL ? 'WebGL 2 forced by ?backend=webgl (WebGPURenderer\'s fallback backend). Remove it to use WebGPU where the browser has it.'
      : hasGpu && afterLoss && adapterMissing
        ? `WebGPU asked for after a stop, refused ${times(refused)}, WebGL 2 used.`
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
