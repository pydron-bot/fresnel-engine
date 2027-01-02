/**
 * `PerfProbe` — always-on, near-zero-cost frame instrumentation for a `WebGPURenderer` (WebGPU or its WebGL 2
 * backend). It answers the question a frame-time average never does: *what happened in the frame that froze?*
 *
 * Per frame (no allocation unless something notable happens):
 *  - the frame interval (frame start → next frame start) and the main-thread time of the instrumented frame;
 *  - render / compute **pipeline creations** and shader-stage creations (wrapping `renderer.backend`'s
 *    `createRenderPipeline` / `createComputePipeline` / `createProgram`: on WebGPU these create `GPURenderPipeline`s
 *    and shader modules, on WebGL 2 they link programs and compile shaders), sync and async (`compileAsync`) paths,
 *    with the material / object names involved;
 *  - **node-material builds** (TSL → WGSL/GLSL code generation on the main thread, `renderer._nodes.getForRender`);
 *  - texture creations / uploads and geometry buffer creations;
 *  - post-chain rebuilds (reported by `GamePipeline`), canvas resizes, and game **marks** (`probe.mark('explosion')`);
 *  - long main-thread tasks where the browser has `PerformanceObserver('longtask')` (Chromium; not WebKit), and
 *    everywhere how long a timer beside the game went unanswered (a page that is held up, not a GPU that is waited for);
 *  - pipelines compiled beside the game: how long each took from being asked for until it was ready.
 *
 * A frame interval over {@link PerfProbe.hitchThresholdMs} (default 50 ms) is a **hitch**: the probe stores a
 * {@link HitchRecord} with everything recorded since the previous frame start, so a 2-second freeze reads as
 * "2140 ms [pipeline compile] 14 render pipelines (CarPaint@police_cruiser, …)" rather than as a slightly worse p95.
 *
 * `GamePipeline` attaches one automatically (`pipeline.perf`) and calls it around `render()`; games that also call
 * `beginFrame()` / `endFrame()` (`EngineLoop` does when given `probe`) get the whole frame's JS time, not just the
 * render submission. Counters since start and since {@link markWarm} ("after warm-up") are what
 * `DebugDiagnostics` and `GameBenchmark` report.
 */
import * as THREE from 'three/webgpu';
import {
  addHitch,
  emptyHitchCounts,
  FrameRing,
  HITCH_THRESHOLDS_MS,
  isPausedInterval,
  type HitchCounts,
  type HitchRecord,
} from '../../core/frameStats';

/** Cumulative counters (since the probe was attached). Diff two snapshots with {@link diffPerfCounters}. */
export interface PerfCounters {
  frames: number;
  pipelines: number;
  computePipelines: number;
  /** Of `pipelines + computePipelines`: created through the async (`compileAsync` / prewarm) path. */
  asyncPipelines: number;
  programs: number;
  nodeBuilds: number;
  /** Main-thread ms in pipeline / program creation and node builds. */
  compileMs: number;
  postRebuilds: number;
  rebuildMs: number;
  textures: number;
  buffers: number;
  uploadMs: number;
  resizes: number;
  marks: number;
  longTasks: number;
  longTaskMs: number;
  hitches: HitchCounts;
}

export function emptyPerfCounters(): PerfCounters {
  return {
    frames: 0, pipelines: 0, computePipelines: 0, asyncPipelines: 0, programs: 0, nodeBuilds: 0, compileMs: 0,
    postRebuilds: 0, rebuildMs: 0, textures: 0, buffers: 0, uploadMs: 0, resizes: 0, marks: 0, longTasks: 0,
    longTaskMs: 0, hitches: emptyHitchCounts(),
  };
}

export function copyPerfCounters(c: PerfCounters): PerfCounters {
  return { ...c, hitches: { ...c.hitches } };
}

/** `b - a`, field by field. */
export function diffPerfCounters(b: PerfCounters, a: PerfCounters): PerfCounters {
  const out = emptyPerfCounters();
  for (const k of Object.keys(out) as (keyof PerfCounters)[]) {
    if (k === 'hitches') continue;
    (out[k] as number) = (b[k] as number) - (a[k] as number);
  }
  out.hitches = {
    over50: b.hitches.over50 - a.hitches.over50,
    over250: b.hitches.over250 - a.hitches.over250,
    over1000: b.hitches.over1000 - a.hitches.over1000,
  };
  return out;
}

/** What happened since the frame began. */
function emptyWindow() {
  return {
    pipelines: 0, computePipelines: 0, programs: 0, nodeBuilds: 0, compileMs: 0, postRebuilds: 0, rebuildMs: 0,
    textures: 0, buffers: 0, uploadBytes: 0, uploadMs: 0, resizes: 0,
    rebuildReasons: [] as string[], marks: [] as string[], labels: [] as string[],
  };
}

/** One pipeline / shader / node build event (kept in {@link PerfProbe.compileLog}). */
export interface CompileEvent {
  seq: number;
  atMs: number;
  frame: number;
  kind: 'render' | 'compute' | 'program' | 'node';
  label: string;
  ms: number;
  async: boolean;
}

export interface PerfProbeOptions {
  /** Frame interval (ms) above which a frame is a hitch (default 50). */
  hitchThresholdMs?: number;
  /** Frame intervals kept for rolling stats (default 600). */
  ringSize?: number;
  /** Hitch records kept (default 128; the benchmark subscribes with `onHitch` to keep all). */
  maxHitches?: number;
  /** Frames after which the probe considers warm-up over if the game never calls `markWarm()` (default 120). */
  autoWarmFrames?: number;
}

type AnyFn = (...args: any[]) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Hookable = Record<string, unknown>;

const MAX_LABELS = 6;
const MAX_MARKS = 6;
const COMPILE_LOG = 256;
/** The page is asked this often whether it answers, ms; and it has been held if it hasn't for this long. */
const TICK_MS = 20;
const HELD_MS = 50;
/** Slowest compiles and last canvas sizes kept for the report. */
const SLOW_COMPILES = 5;
const SIZES = 8;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

const registry = new WeakMap<object, PerfProbe>();

interface TexSizeOptions {
  width?: number;
  height?: number;
  depth?: number;
  levels?: number;
}
interface TexSizeEntry {
  w: number;
  h: number;
  d: number;
  levels: number;
  fmt: number;
  type: number;
  bytes: number;
}
interface TexImage {
  width?: number;
  height?: number;
  depth?: number;
  videoWidth?: number;
  videoHeight?: number;
  displayWidth?: number;
  displayHeight?: number;
  offsetWidth?: number;
  offsetHeight?: number;
  data?: { byteLength?: number } | null;
  image?: TexImage;
  mipmaps?: TexMip[];
}
type TexMip = { byteLength?: number; data?: { byteLength?: number } | null };
interface TexLike {
  format?: number;
  type?: number;
  generateMipmaps?: boolean;
  isCompressedTexture?: boolean;
  isCompressedCubeTexture?: boolean;
  isCubeTexture?: boolean;
  isData3DTexture?: boolean;
  is3DTexture?: boolean;
  isHTMLTexture?: boolean;
  isRenderTargetTexture?: boolean;
  mipmaps?: TexMip[];
  image?: TexImage | TexImage[] | null;
}
const texSizeCache = new WeakMap<object, TexSizeEntry>();

/** The picture that gives a texture its size: a cube's first face, and what a face made of a texture holds. */
function firstImage(t: TexLike): TexImage | null {
  const image = Array.isArray(t.image) ? t.image[0] : t.image;
  return image?.image ?? image ?? null;
}

/** The levels three makes of a texture when nobody says. A compressed cube keeps its own on its faces. */
function levelsOf(t: TexLike, w: number, h: number): number {
  const mips = (t.isCompressedCubeTexture && Array.isArray(t.image) ? t.image[0]?.mipmaps : t.mipmaps)?.length ?? 0;
  // (The mipmaps of a plain cube leave out its largest level.)
  if (mips > 0) return t.isCubeTexture && !t.isCompressedTexture && !t.isRenderTargetTexture ? mips + 1 : mips;
  return t.generateMipmaps && !t.isCompressedTexture ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1;
}

/** Bytes of a compressed texture, by its blocks. A format three doesn't know counts as the data it holds. */
function compressedBytes(t: TexLike, w: number, h: number, d: number, levels: number, fmt: number, type: number): number {
  let bytes = 0;
  try {
    for (let i = 0; i < levels; i++) {
      bytes += THREE.TextureUtils.getByteLength(
        Math.max(1, w >> i), Math.max(1, h >> i), fmt as THREE.CompressedPixelFormat, type as THREE.TextureDataType,
      ) * d;
    }
    return bytes;
  } catch {
    bytes = 0;
    const faces = Array.isArray(t.image) ? t.image : [t];
    for (const face of faces) for (const m of face.mipmaps ?? []) bytes += m.byteLength ?? m.data?.byteLength ?? 0;
    return bytes;
  }
}

/**
 * Estimated GPU memory of a texture in bytes, with its mipmaps, faces and layers, counted as three's renderer counts it.
 * The size comes from the texture's image; `options` (three's own upload options) replaces what it names. A texture
 * whose image isn't there yet is 0. Nothing is uploaded or changed. The last answer is kept per texture.
 */
export function estimateTextureBytes(tex: unknown, options?: TexSizeOptions): number {
  const t = tex as TexLike | null;
  if (!t || typeof t !== 'object') return 0;
  let w = options?.width;
  let h = options?.height;
  let d = options?.depth;
  if (w === undefined || h === undefined || d === undefined) {
    const image = firstImage(t);
    w ??= (t.isHTMLTexture ? image?.offsetWidth : image?.videoWidth ?? image?.displayWidth ?? image?.width) ?? 0;
    h ??= (t.isHTMLTexture ? image?.offsetHeight : image?.videoHeight ?? image?.displayHeight ?? image?.height) ?? 0;
    d ??= t.isCubeTexture ? 6 : image?.depth || 1;
  }
  // (Not `<= 0`: a size that is no number is no size either.)
  if (!(w > 0 && h > 0 && d > 0)) return firstImage(t)?.data?.byteLength ?? 0;
  const levels = Math.max(1, options?.levels ?? levelsOf(t, w, h));
  const fmt = t.format ?? THREE.RGBAFormat;
  const type = t.type ?? THREE.UnsignedByteType;
  const cached = texSizeCache.get(t);
  if (
    cached &&
    cached.w === w &&
    cached.h === h &&
    cached.d === d &&
    cached.levels === levels &&
    cached.fmt === fmt &&
    cached.type === type
  ) {
    return cached.bytes;
  }
  let bytes = 0;
  if (t.isCompressedTexture) {
    bytes = compressedBytes(t, w, h, d, levels, fmt, type);
  } else {
    let bytesPerChannel = 1;
    if (type === THREE.ShortType || type === THREE.UnsignedShortType || type === THREE.HalfFloatType) bytesPerChannel = 2;
    else if (type === THREE.IntType || type === THREE.UnsignedIntType || type === THREE.FloatType) bytesPerChannel = 4;
    let channels = 4;
    if (fmt === THREE.AlphaFormat || fmt === THREE.RedFormat || fmt === THREE.RedIntegerFormat || fmt === THREE.DepthFormat || fmt === THREE.DepthStencilFormat) channels = 1;
    else if (fmt === THREE.RGFormat || fmt === THREE.RGIntegerFormat) channels = 2;
    else if (fmt === THREE.RGBFormat || fmt === THREE.RGBIntegerFormat) channels = 3;
    let bpp = bytesPerChannel * channels;
    if (type === THREE.UnsignedShort4444Type || type === THREE.UnsignedShort5551Type) bpp = 2;
    else if (type === THREE.UnsignedInt248Type || type === THREE.UnsignedInt5999Type || type === THREE.UnsignedInt101111Type) bpp = 4;
    const is3D = t.isData3DTexture === true || t.is3DTexture === true;
    for (let i = 0; i < levels; i++) {
      const lw = Math.max(1, w >> i);
      const lh = Math.max(1, h >> i);
      const ld = is3D ? Math.max(1, d >> i) : d;
      bytes += lw * lh * ld * bpp;
    }
  }
  texSizeCache.set(t, { w, h, d, levels, fmt, type, bytes });
  return bytes;
}

/** Bytes of a texture (cached estimate) or a buffer. */
function bytesOf(_renderer: THREE.WebGPURenderer, of: unknown, kind: 'textures' | 'buffers', options?: TexSizeOptions): number {
  if (kind === 'buffers') return (of as { array?: { byteLength?: number }; data?: { array?: { byteLength?: number } } } | null)?.array?.byteLength ?? 0;
  return estimateTextureBytes(of, options);
}

type LabelObj = { name?: string; type?: string; parent?: LabelObj | null };

/**
 * Label of a render object: `material name (or type)@object name`, where an unnamed object is named after its nearest
 * named ancestor (`~ancestor`); pipelines drawn with a non-perspective camera (shadow maps, fullscreen passes) get the
 * camera type appended.
 */
function renderObjectLabel(ro: { material?: { name?: string; type?: string } | null; object?: LabelObj | null; camera?: { type?: string } | null } | undefined): string {
  const m = ro?.material;
  let o = ro?.object ?? null;
  let obj = o?.name || '';
  for (let i = 0; !obj && o && i < 6; i++) {
    o = o.parent ?? null;
    if (o?.name) obj = `~${o.name}`;
  }
  const cam = ro?.camera?.type;
  return `${m?.name || m?.type || '?'}@${obj || ro?.object?.type || '?'}${cam && cam !== 'PerspectiveCamera' ? ` [${cam}]` : ''}`;
}

export class PerfProbe {
  /** The probe attached to `renderer`, if any. */
  static of(renderer: object | null | undefined): PerfProbe | null {
    return renderer ? registry.get(renderer) ?? null : null;
  }

  /** Attach (idempotent: returns the existing probe) to an initialised `WebGPURenderer`. */
  static attach(renderer: THREE.WebGPURenderer, opts: PerfProbeOptions = {}): PerfProbe {
    return registry.get(renderer) ?? new PerfProbe(renderer, opts);
  }

  hitchThresholdMs: number;
  /** Cumulative counters since attach. */
  readonly totals: PerfCounters = emptyPerfCounters();
  /** Recent frame intervals (ms). */
  readonly intervals: FrameRing;
  /** Main-thread ms of the same recent frames. */
  readonly jsTimes: FrameRing;
  /** The most recent hitches (oldest first, capped). */
  readonly hitches: HitchRecord[] = [];
  /** The most recent compile events (pipelines, shaders, node builds), capped. */
  readonly compileLog: CompileEvent[] = [];
  /** Counters at {@link markWarm} (null until warm). */
  warmCounters: PerfCounters | null = null;
  warmAtMs = 0;
  /** Whether `PerformanceObserver('longtask')` is available. */
  readonly longTasksSupported: boolean;
  /** Last frame interval / JS time (ms). */
  lastIntervalMs = 0;
  lastJsMs = 0;
  /** Whether the last interval was a pause (tab hidden …; see `isPausedInterval`), and pauses so far. */
  lastPaused = false;
  pauses = 0;
  pausedMs = 0;

  private readonly renderer: THREE.WebGPURenderer;
  private readonly maxHitches: number;
  private readonly autoWarmFrames: number;
  private readonly restore: (() => void)[] = [];
  private readonly frameListeners: ((intervalMs: number, nowMs: number, paused: boolean) => void)[] = [];
  private readonly hitchListeners: ((h: HitchRecord) => void)[] = [];
  private compileSeq = 0;
  private frameStart = 0;
  private jsEnd = 0;
  private frameOpen = false;
  private explicitFrames = false;
  private hiddenInWindow = false;
  private depth = 0;
  private nodeBuildsCounter = 0;
  private detached = false;
  /** The two frames before the current one (pipelined GPU work stalls a frame or two later). */
  private prev1 = { pipelines: 0, postRebuilds: 0, rebuildReasons: [] as string[], labels: [] as string[] };
  private prev2 = { pipelines: 0, postRebuilds: 0, rebuildReasons: [] as string[], labels: [] as string[] };
  /** Evidence collected since the current frame started. */
  private readonly gameWin = emptyWindow();
  private readonly backgroundWin = emptyWindow();
  /** The counters in use: the game's, or {@link background}'s. */
  private tot: PerfCounters = this.totals;
  private win = this.gameWin;

  private constructor(renderer: THREE.WebGPURenderer, opts: PerfProbeOptions) {
    this.renderer = renderer;
    this.hitchThresholdMs = opts.hitchThresholdMs ?? HITCH_THRESHOLDS_MS[0];
    this.intervals = new FrameRing(opts.ringSize ?? 600);
    this.jsTimes = new FrameRing(opts.ringSize ?? 600);
    this.maxHitches = opts.maxHitches ?? 128;
    this.autoWarmFrames = opts.autoWarmFrames ?? 120;
    registry.set(renderer, this);
    this.hookBackend();
    this.hookTextureMemory();
    this.longTasksSupported = this.observeLongTasks();
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const timer = setInterval(() => this.tick(), TICK_MS);
      this.restore.push(() => clearInterval(timer));
    }
    if (typeof document !== 'undefined') {
      const onVis = () => { if (document.visibilityState === 'hidden') this.hiddenInWindow = true; };
      document.addEventListener('visibilitychange', onVis);
      this.restore.push(() => document.removeEventListener('visibilitychange', onVis));
    }
  }

  /** 6.17.3: the GPU textures alive now and their bytes (three's `info.memory` accounting), for {@link textureMemory}. */
  private readonly liveTextures = new Map<THREE.Texture, number>();

  private hookTextureMemory(): void {
    type InfoT = {
      createTexture?(t: THREE.Texture, options?: unknown): void;
      destroyTexture?(t: THREE.Texture): void;
      memoryMap?: WeakMap<object, number | { size?: number }>;
    };
    const info = this.renderer.info as unknown as InfoT;
    if (!info || typeof info.createTexture !== 'function' || typeof info.destroyTexture !== 'function') return;
    const create = info.createTexture, destroy = info.destroyTexture;
    info.createTexture = (t, options) => {
      create.call(info, t, options);
      const entry = info.memoryMap?.get(t);
      this.liveTextures.set(t, typeof entry === 'number' ? entry : entry?.size ?? 0);
    };
    info.destroyTexture = (t) => { destroy.call(info, t); this.liveTextures.delete(t); };
    this.restore.push(() => { info.createTexture = create; info.destroyTexture = destroy; this.liveTextures.clear(); });
  }

  /**
   * GPU texture memory now: the total, render targets vs loaded images, and the largest textures (name, size,
   * bytes). Sizes are three's estimate (mip chains and formats included). For finding what to stream, compress or
   * shrink (OPTIMIZATION_BACKLOG item 7).
   */
  textureMemory(top = 30): { count: number; bytes: number; renderTargetBytes: number; imageBytes: number; largest: { name: string; size: string; bytes: number; renderTarget: boolean; format: string }[] } {
    let bytes = 0, rt = 0;
    const rows: { name: string; size: string; bytes: number; renderTarget: boolean; format: string }[] = [];
    for (const [t, b] of this.liveTextures) {
      bytes += b;
      const isRt = !!(t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture;
      if (isRt) rt += b;
      const img = (t.image ?? {}) as { width?: number; height?: number; depth?: number; src?: string; currentSrc?: string };
      const src = img.currentSrc || img.src || '';
      rows.push({
        name: t.name || (src ? src.split('/').pop()!.split('?')[0] : '') || (isRt ? 'render target' : t.constructor.name),
        size: `${img.width ?? '?'}×${img.height ?? '?'}${img.depth && img.depth > 1 ? `×${img.depth}` : ''}${t.mipmaps?.length ? ` mips ${t.mipmaps.length}` : t.generateMipmaps ? ' +mips' : ''}`,
        bytes: b, renderTarget: isRt, format: `${t.format}/${t.type}${(t as unknown as { isCompressedTexture?: boolean }).isCompressedTexture ? ' compressed' : ''}`,
      });
    }
    rows.sort((a, b) => b.bytes - a.bytes);
    return { count: this.liveTextures.size, bytes, renderTargetBytes: rt, imageBytes: bytes - rt, largest: rows.slice(0, top) };
  }

  /** Counters since warm-up ({@link markWarm}, or the automatic one), or since start before that. */
  sinceWarm(): PerfCounters {
    return diffPerfCounters(this.totals, this.warmCounters ?? emptyPerfCounters());
  }

  /** Whether warm-up is over (explicit {@link markWarm} or `autoWarmFrames` frames). */
  get warm(): boolean {
    return this.warmCounters !== null;
  }

  /** Copy of the cumulative counters (for deltas over a window). */
  snapshot(): PerfCounters {
    return copyPerfCounters(this.totals);
  }

  /**
   * Declare warm-up over (loading, prewarm and the first frames done): everything counted from here on is "after
   * warm-up" — pipelines compiled now are stutters a player sees. Call again to re-baseline (e.g. after a tier change).
   *
   * The frame interval open at the mark (from the last warm-up frame to the next game frame: the GPU drain, the
   * loading screen going away) belongs to loading, not play: it is dropped, so it never counts as a hitch "after
   * warm-up" (v6.6.2: WebGL's 2.6 s load-time freeze did).
   */
  markWarm(): void {
    this.warmCounters = this.snapshot();
    this.warmAtMs = now();
    this.frameStart = 0;
  }

  /** What {@link background} work has done so far (pipelines compiled for a world not on screen yet …). */
  readonly backgroundTotals: PerfCounters = emptyPerfCounters();

  /**
   * Run `fn` (in one task) as work for something that isn't on screen yet, such as the next world prepared behind the
   * one being played (`GamePipeline.fork`): what it compiles and uploads is counted in {@link backgroundTotals}, not in
   * the running game's counters, so "pipelines compiled in play" goes on meaning ones a player waited for.
   */
  background<T>(fn: () => T): T {
    const end = this.enterBackground();
    try {
      return fn();
    } finally {
      end();
    }
  }

  /** {@link background} for code that can't be put in a function: until the returned function is called, in the same task. */
  enterBackground(): () => void {
    // (Often, and for a moment each time: nothing is copied, the counters in use change places.)
    if (this.tot === this.backgroundTotals) return () => {};
    this.tot = this.backgroundTotals;
    this.win = this.backgroundWin;
    return () => {
      this.tot = this.totals;
      this.win = this.gameWin;
    };
  }

  private behindMs = 0;
  private behindMost = 0;
  private behind = '';
  /**
   * `ms` of the main thread went, between two frames of the running game, to something that isn't on screen yet (the
   * next world, a piece at a time), the longest piece of it to `what`: a long frame then says so (`built behind`)
   * instead of looking like a wait for the GPU.
   */
  noteBehind(ms: number, what: string): void {
    this.behindMs += ms;
    if (ms <= this.behindMost) return;
    this.behindMost = ms;
    this.behind = what;
  }

  /** The slowest compiles beside the game so far, the longest first: from asked for until ready, ms. */
  readonly slowCompiles: { label: string; ms: number; atMs: number }[] = [];
  /** The last sizes of the canvas, and when it got them. */
  readonly sizes: { size: string; atMs: number }[] = [];
  /** Asked for and not ready yet, by their promise. */
  private readonly compiling = new Map<object, { label: string; since: number }>();
  /** Ready in this interval, or not yet. */
  private readonly compiled = { count: 0, ms: 0, label: '' };

  private async watchCompile(promise: Promise<unknown>, label: string): Promise<void> {
    const since = now();
    this.compiling.set(promise, { label, since });
    try {
      await promise;
    } catch {
      // Told to who asked.
    }
    this.compiling.delete(promise);
    const ms = now() - since;
    this.countCompile(label, ms);
    const slow = this.slowCompiles;
    if (slow.length >= SLOW_COMPILES && ms <= slow[slow.length - 1].ms) return;
    slow.push({ label, ms, atMs: since });
    slow.sort((a, b) => b.ms - a.ms);
    if (slow.length > SLOW_COMPILES) slow.length = SLOW_COMPILES;
  }

  private countCompile(label: string, ms: number): void {
    const c = this.compiled;
    c.count++;
    if (ms <= c.ms) return;
    c.ms = ms;
    c.label = label;
  }

  private answeredAt = 0;
  private heldMs = 0;
  /** The timer beside the game got its turn. */
  private tick(t = now()): void {
    this.answered(t);
    this.answeredAt = t;
  }
  /** The main thread is free at `t`: what it did since it last was, but for a frame's own js, held the page. */
  private answered(t: number): void {
    if (!this.answeredAt) return;
    const since = Math.max(this.answeredAt, this.jsEnd, this.frameStart);
    this.heldMs = Math.max(this.heldMs, t - since);
  }

  /** Record a game event (spawn, asset load, map switch …) so hitches in this frame name it. */
  mark(label: string): void {
    this.tot.marks++;
    if (this.win.marks.length < MAX_MARKS) this.win.marks.push(label);
  }

  /** Called by `GamePipeline` when it rebuilds the post chain. */
  noteRebuild(reasons: readonly string[], ms: number): void {
    this.tot.postRebuilds++;
    this.tot.rebuildMs += ms;
    this.win.postRebuilds++;
    this.win.rebuildMs += ms;
    for (const r of reasons) if (this.win.rebuildReasons.length < MAX_LABELS && !this.win.rebuildReasons.includes(r)) this.win.rebuildReasons.push(r);
  }

  /** Called by `GamePipeline` on canvas resize. */
  noteResize(width = 0, height = 0): void {
    if (width) this.sizes.push({ size: `${width}×${height}`, atMs: now() });
    if (this.sizes.length > SIZES) this.sizes.shift();
    this.tot.resizes++;
    this.win.resizes++;
  }

  /**
   * Listen to every frame boundary (`intervalMs` of the frame that just ended; `paused`: the page was paused during
   * it — tab hidden …). Returns an unsubscribe function.
   */
  onFrame(fn: (intervalMs: number, nowMs: number, paused: boolean) => void): () => void {
    this.frameListeners.push(fn);
    return () => { const i = this.frameListeners.indexOf(fn); if (i >= 0) this.frameListeners.splice(i, 1); };
  }

  /** Listen to every hitch. Returns an unsubscribe function. */
  onHitch(fn: (h: HitchRecord) => void): () => void {
    this.hitchListeners.push(fn);
    return () => { const i = this.hitchListeners.indexOf(fn); if (i >= 0) this.hitchListeners.splice(i, 1); };
  }

  /** Start of a game frame (call first thing in the rAF callback). Optional: `GamePipeline.render` falls back to it. */
  beginFrame(t = now()): void {
    this.explicitFrames = true;
    this.boundary(t);
    this.frameOpen = true;
  }

  /** End of a game frame's main-thread work (optional; else the end of `render()`). */
  endFrame(t = now()): void {
    this.jsEnd = t;
    this.frameOpen = false;
  }

  /** `GamePipeline.render` start. */
  renderBegin(t = now()): void {
    if (!this.frameOpen) {
      this.boundary(t);
      this.frameOpen = true;
    }
  }

  /** `GamePipeline.render` end. */
  renderEnd(t = now()): void {
    this.jsEnd = t;
    if (!this.explicitFrames) this.frameOpen = false;
  }

  /** Remove every hook and the registry entry. */
  detach(): void {
    if (this.detached) return;
    this.detached = true;
    for (const fn of this.restore.splice(0)) fn();
    registry.delete(this.renderer);
  }

  private boundary(t: number): void {
    this.answered(t);
    if (this.frameStart > 0) {
      const interval = t - this.frameStart;
      const js = Math.max(0, Math.min(interval, (this.jsEnd > this.frameStart ? this.jsEnd : t) - this.frameStart));
      this.lastIntervalMs = interval;
      this.lastJsMs = js;
      this.totals.frames++;
      const hidden = this.hiddenInWindow || (typeof document !== 'undefined' && document.visibilityState === 'hidden');
      const w0 = this.win;
      const work = w0.pipelines + w0.computePipelines + w0.nodeBuilds + w0.postRebuilds + w0.programs
        + this.prev1.pipelines + this.prev2.pipelines + this.prev1.postRebuilds + this.prev2.postRebuilds;
      // A paused interval (tab hidden …) is no frame the player waited for: not in the rings, not a hitch; listeners
      // are told (`paused`), so fps / histograms can leave it out too and report it on its own.
      const paused = isPausedInterval({ intervalMs: interval, jsMs: js, hidden, work });
      this.lastPaused = paused;
      if (paused) {
        this.pauses++;
        this.pausedMs += interval;
      } else {
        this.intervals.push(interval);
        this.jsTimes.push(js);
        if (interval > this.hitchThresholdMs) {
          addHitch(this.totals.hitches, interval, [this.hitchThresholdMs, HITCH_THRESHOLDS_MS[1], HITCH_THRESHOLDS_MS[2]]);
          this.recordHitch(t, interval, js);
        }
      }
      if (!this.warmCounters && this.totals.frames >= this.autoWarmFrames) this.markWarm();
      for (let i = 0; i < this.frameListeners.length; i++) this.frameListeners[i](interval, t, paused);
    }
    this.frameStart = t;
    this.hiddenInWindow = false;
    this.behindMs = this.behindMost = this.heldMs = 0;
    this.compiled.count = this.compiled.ms = 0;
    const b = this.backgroundWin;
    b.pipelines = b.computePipelines = b.textures = b.buffers = b.uploadBytes = 0;
    const w = this.gameWin;
    // Rotate the window's compile evidence into the history (reusing the two history objects: no allocation).
    const old = this.prev2;
    this.prev2 = this.prev1;
    this.prev1 = old;
    old.pipelines = w.pipelines + w.computePipelines;
    old.postRebuilds = w.postRebuilds;
    old.rebuildReasons.length = 0;
    for (const r of w.rebuildReasons) old.rebuildReasons.push(r);
    old.labels.length = 0;
    for (const l of w.labels) old.labels.push(l);
    w.pipelines = w.computePipelines = w.programs = w.nodeBuilds = w.compileMs = w.postRebuilds = w.rebuildMs = 0;
    w.textures = w.buffers = w.uploadBytes = w.uploadMs = w.resizes = 0;
    if (w.rebuildReasons.length) w.rebuildReasons.length = 0;
    if (w.marks.length) w.marks.length = 0;
    if (w.labels.length) w.labels.length = 0;
  }

  private recordHitch(t: number, interval: number, js: number): void {
    const w = this.gameWin;
    const b = this.backgroundWin;
    const given = b.pipelines + b.computePipelines + b.textures + b.buffers;
    for (const { label, since } of this.compiling.values()) this.countCompile(label, t - since);
    const { count, ms, label } = this.compiled;
    const h: HitchRecord = {
      atMs: t,
      frame: this.totals.frames,
      intervalMs: interval,
      jsMs: js,
      waitMs: Math.max(0, interval - js - this.behindMs),
      ...(this.heldMs >= HELD_MS && this.heldMs > this.behindMs + TICK_MS ? { heldMs: this.heldMs } : {}),
      ...(this.behindMs >= 1 ? { behindMs: this.behindMs, behind: this.behind } : {}),
      ...(given ? { behindGpu: { pipelines: b.pipelines + b.computePipelines, textures: b.textures, buffers: b.buffers, bytes: b.uploadBytes } } : {}),
      ...(count ? { compiling: { count, ms, label } } : {}),
      pipelines: w.pipelines,
      computePipelines: w.computePipelines,
      programs: w.programs,
      nodeBuilds: w.nodeBuilds,
      compileMs: w.compileMs,
      postRebuilds: w.postRebuilds,
      rebuildReasons: w.rebuildReasons.slice(),
      rebuildMs: w.rebuildMs,
      textures: w.textures,
      buffers: w.buffers,
      uploadBytes: w.uploadBytes,
      uploadMs: w.uploadMs,
      resizes: w.resizes,
      marks: w.marks.slice(),
      labels: w.labels.slice(),
      longTaskMs: this.longTasksSupported ? 0 : -1,
      earlier: {
        pipelines: this.prev1.pipelines + this.prev2.pipelines,
        postRebuilds: this.prev1.postRebuilds + this.prev2.postRebuilds,
        rebuildReasons: [...new Set([...this.prev1.rebuildReasons, ...this.prev2.rebuildReasons])],
        labels: [...new Set([...this.prev1.labels, ...this.prev2.labels])].slice(0, MAX_LABELS),
      },
    };
    this.hitches.push(h);
    if (this.hitches.length > this.maxHitches) this.hitches.shift();
    for (const fn of this.hitchListeners) fn(h);
  }

  private logCompile(kind: CompileEvent['kind'], label: string, ms: number, async: boolean): void {
    this.compileLog.push({ seq: ++this.compileSeq, atMs: now(), frame: this.totals.frames, kind, label, ms, async });
    if (this.compileLog.length > COMPILE_LOG) this.compileLog.shift();
    if (kind !== 'program' && this.win.labels.length < MAX_LABELS && !this.win.labels.includes(label)) this.win.labels.push(label);
  }

  /** Sequence number of the latest compile event (read events after it with {@link compileEventsSince}). */
  get compileSequence(): number {
    return this.compileSeq;
  }

  compileEventsSince(seq: number): CompileEvent[] {
    return this.compileLog.filter((e) => e.seq > seq);
  }

  /** Wrap `obj[name]` (an own or prototype method) with `wrap(original)`; restored by {@link detach}. */
  private hook(obj: Hookable | null | undefined, name: string, wrap: (orig: AnyFn) => AnyFn): void {
    if (!obj || typeof obj[name] !== 'function') return;
    const had = Object.prototype.hasOwnProperty.call(obj, name);
    const prev = obj[name] as AnyFn;
    obj[name] = wrap(prev);
    this.restore.push(() => {
      if (had) obj[name] = prev;
      else delete obj[name];
    });
  }

  private hookBackend(): void {
    const backend = (this.renderer as unknown as { backend?: Hookable }).backend;
    const nodes = (this.renderer as unknown as { _nodes?: Hookable })._nodes;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const probe = this;

    this.hook(backend, 'createRenderPipeline', (orig) => function (this: unknown, renderObject: unknown, promises: unknown[] | null) {
      const t0 = now();
      const asked = promises?.length ?? 0;
      const r = orig.call(this, renderObject, promises);
      const ms = now() - t0;
      const isAsync = Array.isArray(promises);
      const label = renderObjectLabel(renderObject as Parameters<typeof renderObjectLabel>[0]);
      if (isAsync && probe.tot === probe.backgroundTotals) for (const p of promises!.slice(asked)) void probe.watchCompile(p as Promise<unknown>, label);
      probe.tot.pipelines++;
      probe.tot.compileMs += ms;
      if (isAsync) probe.tot.asyncPipelines++;
      probe.win.pipelines++;
      probe.win.compileMs += ms;
      probe.logCompile('render', label, ms, isAsync);
      return r;
    });
    this.hook(backend, 'createComputePipeline', (orig) => function (this: unknown, pipeline: { computeProgram?: { name?: string } }, bindings: unknown, promises: unknown[] | null = null) {
      const t0 = now();
      const r = orig.call(this, pipeline, bindings, promises);
      const ms = now() - t0;
      const isAsync = Array.isArray(promises);
      probe.tot.computePipelines++;
      probe.tot.compileMs += ms;
      if (isAsync) probe.tot.asyncPipelines++;
      probe.win.computePipelines++;
      probe.win.compileMs += ms;
      probe.logCompile('compute', `compute:${pipeline?.computeProgram?.name || '?'}`, ms, isAsync);
      return r;
    });
    this.hook(backend, 'createProgram', (orig) => function (this: unknown, program: { stage?: string; name?: string }) {
      const t0 = now();
      const r = orig.call(this, program);
      const ms = now() - t0;
      probe.tot.programs++;
      probe.tot.compileMs += ms;
      probe.win.programs++;
      probe.win.compileMs += ms;
      probe.logCompile('program', `${program?.stage ?? '?'}:${program?.name || '?'}`, ms, false);
      return r;
    });
    // Node builds: `createNodeBuilder` runs only on a node-cache miss; time the enclosing `getForRender` call.
    this.hook(backend, 'createNodeBuilder', (orig) => function (this: unknown, ...args: unknown[]) {
      probe.nodeBuildsCounter++;
      return orig.apply(this, args);
    });
    const timeNodeBuild = (orig: AnyFn, label: (a: unknown) => string) => function (this: unknown, a: unknown, useAsync?: boolean) {
      if (useAsync || probe.depth > 0) return orig.call(this, a, useAsync);
      const before = probe.nodeBuildsCounter;
      const t0 = now();
      probe.depth++;
      try {
        return orig.call(this, a, useAsync);
      } finally {
        probe.depth--;
        const built = probe.nodeBuildsCounter - before;
        if (built > 0) {
          const ms = now() - t0;
          probe.tot.nodeBuilds += built;
          probe.tot.compileMs += ms;
          probe.win.nodeBuilds += built;
          probe.win.compileMs += ms;
          probe.logCompile('node', label(a), ms, false);
        }
      }
    };
    this.hook(nodes, 'getForRender', (orig) => timeNodeBuild(orig, (ro) => renderObjectLabel(ro as Parameters<typeof renderObjectLabel>[0])));
    this.hook(nodes, 'getForCompute', (orig) => timeNodeBuild(orig, (n) => `compute:${(n as { name?: string })?.name || '?'}`));

    // (A picture is made and then filled: its bytes count once.)
    const upload = (kind: 'textures' | 'buffers', filled = true) => (orig: AnyFn) => function (this: unknown, ...args: unknown[]) {
      const t0 = now();
      const r = orig.apply(this, args);
      const ms = now() - t0;
      probe.tot[kind]++;
      probe.tot.uploadMs += ms;
      probe.win[kind]++;
      if (filled || (args[0] as { isRenderTargetTexture?: boolean } | null)?.isRenderTargetTexture) {
        probe.win.uploadBytes += bytesOf(probe.renderer, args[0], kind, args[1] as TexSizeOptions | undefined);
      }
      probe.win.uploadMs += ms;
      return r;
    };
    this.hook(backend, 'createTexture', upload('textures', false));
    this.hook(backend, 'updateTexture', upload('textures'));
    for (const m of ['createAttribute', 'createIndexAttribute', 'createStorageAttribute', 'createIndirectStorageAttribute']) this.hook(backend, m, upload('buffers'));
  }

  private observeLongTasks(): boolean {
    if (typeof PerformanceObserver === 'undefined') return false;
    const types = (PerformanceObserver as unknown as { supportedEntryTypes?: readonly string[] }).supportedEntryTypes;
    if (!types?.includes('longtask')) return false;
    try {
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          this.totals.longTasks++;
          this.totals.longTaskMs += e.duration;
          // Entries arrive after the fact: credit the overlap to the recent hitches whose frame they fall in.
          const s = e.startTime;
          const end = s + e.duration;
          for (let i = this.hitches.length - 1, k = 0; i >= 0 && k < 6; i--, k++) {
            const h = this.hitches[i];
            const hs = h.atMs - h.intervalMs;
            const ov = Math.min(end, h.atMs) - Math.max(s, hs);
            if (ov > 0) h.longTaskMs = Math.max(0, h.longTaskMs) + ov;
          }
        }
      });
      obs.observe({ type: 'longtask', buffered: false } as PerformanceObserverInit);
      this.restore.push(() => obs.disconnect());
      return true;
    } catch {
      return false;
    }
  }
}
