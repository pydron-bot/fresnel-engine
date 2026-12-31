/**
 * Persistent Shader Warmup Cache & Compile Stall Profiler (Item 4 of docs/archive/engine/OPTIMIZATION_BACKLOG.md):
 *
 * Browsers (Dawn/WebGPU, ANGLE/WebGL) maintain their own internal disk pipeline cache keyed by the
 * generated WGSL/GLSL source string and pipeline state — WebGPU intentionally does not expose binary
 * `VkPipelineCache` blobs to JS. For the browser's persistent disk cache to hit across visits:
 *   1. Generated WGSL/GLSL for every material must be byte-identical across visits.
 *   2. Slow single-material JS `NodeBuilder.build()` stalls (> 250 ms) must be identified and split.
 *
 * `ShaderWarmupCache` persists a compact per-(version, backend, tier) manifest in `StorageLike`
 * (`localStorage` by default), hashes generated shader sources (FNV-1a), verifies cross-visit WGSL
 * determinism, and records per-material JS node-build timings so regressions surface immediately.
 */
import type * as THREE from 'three/webgpu';
import { ENGINE_VERSION } from '../../version';
import type { StorageLike } from '../../core/storage';

export interface MaterialBuildTiming {
  name: string;
  buildMs: number;
  count: number;
  shaderHash: string;
}

export interface ShaderWarmupManifest {
  version: string;
  backend: string;
  tier: string;
  visits: number;
  coldPrewarmMs: number | null;
  lastPrewarmMs: number | null;
  /** Map of material/program key -> FNV-1a hash of generated vertex+fragment source. */
  shaderHashes: Record<string, string>;
  /** Top slowest single-material node builds from the last visit. */
  slowest: Array<{ name: string; buildMs: number }>;
}

export interface DeterminismAuditResult {
  checked: number;
  matched: number;
  mismatched: string[];
  /** Ratio in [0, 1] of previously seen materials whose generated shader source was byte-identical. */
  hitRate: number;
}

export interface ShaderWarmupCacheOptions {
  /** Storage backend (defaults to `globalThis.localStorage` when available, else in-memory). */
  storage?: StorageLike | null;
  /** Storage key prefix (default `'fresnel.shaderCache.v1'`). */
  storageKeyPrefix?: string;
  /** Engine version key (default `ENGINE_VERSION`). */
  version?: string;
  /** Renderer backend name (`'WebGPU' | 'WebGL 2'`). */
  backend?: string;
  /** Quality tier (`'phone' | 'low' | 'medium' | 'high' | 'ultra'`). */
  tier?: string;
}

/** Fast deterministic dual-32-bit FNV-1a hex hash (16 hex chars) for shader source strings. */
export function hashShaderSource(source: string): string {
  return hashShaderPair(source);
}

const FS_SEP = '\n//---FS---\n';

/** Stream-hash vertex+fragment sources identically to `hashShaderSource(vs + '\n//---FS---\n' + fs)` without allocating the combined string. */
function hashShaderPair(vertexShader?: string, fragmentShader?: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let idx = 0;
  const feed = (s: string): void => {
    for (let i = 0; i < s.length; i++, idx++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= c + (idx & 0xff);
      h2 = Math.imul(h2, 0x01000193);
    }
  };
  if (vertexShader !== undefined) feed(vertexShader);
  if (fragmentShader !== undefined) {
    feed(FS_SEP);
    feed(fragmentShader);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch { /* private mode / sandbox */ }
  return null;
}

export class ShaderWarmupCache {
  private readonly storage: StorageLike | null;
  private readonly keyPrefix: string;
  private readonly version: string;
  private readonly backend: string;
  private tier: string;
  private readonly timings = new Map<string, MaterialBuildTiming>();
  private previousManifest: ShaderWarmupManifest | null = null;
  private lastPrewarmMs: number | null = null;

  constructor(opts: ShaderWarmupCacheOptions = {}) {
    this.storage = opts.storage === undefined ? defaultStorage() : opts.storage;
    this.keyPrefix = opts.storageKeyPrefix ?? 'fresnel.shaderCache.v1';
    this.version = opts.version ?? ENGINE_VERSION;
    this.backend = opts.backend ?? 'WebGPU';
    this.tier = opts.tier ?? 'high';
    this.previousManifest = this.load();
  }

  get storageKey(): string {
    return `${this.keyPrefix}:${this.version}:${this.backend}:${this.tier}`;
  }

  /** Switch tier key (e.g. after `GamePipeline.setQuality`) and load that tier's stored manifest. */
  setTier(tier: string): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.previousManifest = this.load();
  }

  /** Record one material's JS node-build duration and optional generated vertex+fragment shader source. */
  recordBuild(name: string, buildMs: number, vertexShader?: string, fragmentShader?: string): void {
    const key = name || 'unnamed';
    const hash = vertexShader !== undefined || fragmentShader !== undefined
      ? hashShaderPair(vertexShader ?? '', fragmentShader ?? '')
      : '';
    const prev = this.timings.get(key);
    if (prev) {
      prev.count++;
      if (buildMs > prev.buildMs) prev.buildMs = buildMs;
      if (hash && !prev.shaderHash) prev.shaderHash = hash;
    } else {
      this.timings.set(key, { name: key, buildMs, count: 1, shaderHash: hash });
    }
  }

  /** Compare this visit's recorded shader hashes against the previous visit's persisted manifest. */
  auditDeterminism(): DeterminismAuditResult {
    const prev = this.previousManifest?.shaderHashes ?? {};
    let checked = 0;
    let matched = 0;
    const mismatched: string[] = [];
    for (const [name, entry] of this.timings) {
      if (!entry.shaderHash) continue;
      const oldHash = prev[name];
      if (!oldHash) continue;
      checked++;
      if (oldHash === entry.shaderHash) matched++;
      else mismatched.push(name);
    }
    return {
      checked,
      matched,
      mismatched,
      hitRate: checked > 0 ? matched / checked : 1,
    };
  }

  /** Top slowest single-material node builds recorded in this session, descending by `buildMs`. */
  slowest(limit = 10): MaterialBuildTiming[] {
    return [...this.timings.values()]
      .sort((a, b) => b.buildMs - a.buildMs)
      .slice(0, Math.max(0, limit));
  }

  /** Every material whose single JS node build exceeded `thresholdMs` (default 250 ms). */
  stallsOver(thresholdMs = 250): MaterialBuildTiming[] {
    return [...this.timings.values()]
      .filter((t) => t.buildMs >= thresholdMs)
      .sort((a, b) => b.buildMs - a.buildMs);
  }

  /** Persist the current session's warmup manifest and return it. */
  commit(prewarmMs?: number): ShaderWarmupManifest {
    if (typeof prewarmMs === 'number' && Number.isFinite(prewarmMs)) {
      this.lastPrewarmMs = Math.round(prewarmMs);
    }
    const prev = this.previousManifest;
    const hashes: Record<string, string> = { ...(prev?.shaderHashes ?? {}) };
    for (const [name, entry] of this.timings) {
      if (entry.shaderHash) hashes[name] = entry.shaderHash;
    }
    const manifest: ShaderWarmupManifest = {
      version: this.version,
      backend: this.backend,
      tier: this.tier,
      visits: (prev?.visits ?? 0) + 1,
      coldPrewarmMs: prev?.coldPrewarmMs ?? this.lastPrewarmMs,
      lastPrewarmMs: this.lastPrewarmMs,
      shaderHashes: hashes,
      slowest: this.slowest(12).map((s) => ({ name: s.name, buildMs: +s.buildMs.toFixed(1) })),
    };
    this.previousManifest = manifest;
    try {
      this.storage?.setItem(this.storageKey, JSON.stringify(manifest));
    } catch { /* quota or disabled storage */ }
    return manifest;
  }

  /** Read the persisted manifest for the current `(version, backend, tier)`, or null on cold visit. */
  load(): ShaderWarmupManifest | null {
    try {
      const raw = this.storage?.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<ShaderWarmupManifest>;
      if (parsed.version !== this.version || parsed.backend !== this.backend || parsed.tier !== this.tier) {
        return null;
      }
      return {
        version: parsed.version,
        backend: parsed.backend,
        tier: parsed.tier,
        visits: Number(parsed.visits ?? 0),
        coldPrewarmMs: typeof parsed.coldPrewarmMs === 'number' ? parsed.coldPrewarmMs : null,
        lastPrewarmMs: typeof parsed.lastPrewarmMs === 'number' ? parsed.lastPrewarmMs : null,
        shaderHashes: parsed.shaderHashes && typeof parsed.shaderHashes === 'object' ? parsed.shaderHashes : {},
        slowest: Array.isArray(parsed.slowest) ? parsed.slowest : [],
      };
    } catch {
      return null;
    }
  }

  /** Clear the persisted manifest for the current key and reset in-memory timings. */
  clear(): void {
    this.timings.clear();
    this.previousManifest = null;
    try { this.storage?.removeItem(this.storageKey); } catch { /* */ }
  }

  /** Summary snapshot for diagnostics / `?fresneldev`. */
  stats(): {
    visits: number;
    coldPrewarmMs: number | null;
    lastPrewarmMs: number | null;
    materialsTracked: number;
    stallsOver250ms: number;
    determinism: DeterminismAuditResult;
    slowest: Array<{ name: string; buildMs: number }>;
  } {
    return {
      visits: this.previousManifest?.visits ?? 0,
      coldPrewarmMs: this.previousManifest?.coldPrewarmMs ?? null,
      lastPrewarmMs: this.lastPrewarmMs,
      materialsTracked: this.timings.size,
      stallsOver250ms: this.stallsOver(250).length,
      determinism: this.auditDeterminism(),
      slowest: this.slowest(8).map((s) => ({ name: s.name, buildMs: +s.buildMs.toFixed(1) })),
    };
  }
}

/**
 * Instrument three r186's `renderer._nodes.getForRender` to record per-material JS node-build duration
 * and generated WGSL/GLSL hashes into `cache`. Returns an uninstall callback. Safe no-op if internal
 * renderer hooks are absent.
 */
export function attachShaderBuildMonitor(
  renderer: THREE.WebGPURenderer,
  cache: ShaderWarmupCache,
): () => void {
  const r = renderer as unknown as {
    _nodes?: {
      getForRender?: (ro: { material?: THREE.Material; object?: THREE.Object3D }) => {
        vertexShader?: string;
        fragmentShader?: string;
      };
    };
  };
  const nodes = r._nodes;
  if (!nodes || typeof nodes.getForRender !== 'function') return () => {};
  const rawOrig = nodes.getForRender;
  const orig = rawOrig.bind(nodes);
  const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const hashed = new WeakSet<object>();
  nodes.getForRender = (ro) => {
    const t0 = perfNow();
    const state = orig(ro);
    const ms = perfNow() - t0;
    const mat = ro?.material;
    const name = mat?.name || ro?.object?.name || mat?.type || 'unnamed';
    // Hashing the source is the slow part, and most objects share a build that has been through here.
    if (state && hashed.has(state)) cache.recordBuild(name, ms);
    else {
      if (state) hashed.add(state);
      cache.recordBuild(name, ms, state?.vertexShader, state?.fragmentShader);
    }
    return state;
  };
  return () => {
    nodes.getForRender = rawOrig;
  };
}
