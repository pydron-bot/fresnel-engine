/**
 * Prioritized, frame-sliced shader prewarm queue for non-initial gameplay systems (Job 194).
 *
 * Pure scheduler with zero DOM or town-name checks:
 *  - Marks each registered object subtree `userData.noPrewarm = true` so initial `prewarm()` skips it.
 *  - Runs deferred groups after the first picture is playable — larger slices on the title screen,
 *    small slices while driving (matching `nextPlace.ts`'s `<= 8 ms` frame budget).
 *  - Callers gate hidden features with `isReady(tag)` / `wait(tag)` so nothing compiles synchronously
 *    in the frame that wants it; waits are counted per tag and bump that group to the head of the queue.
 */
import type * as THREE from 'three/webgpu';

export interface DeferredShaderGroup {
  readonly tag: string;
  readonly priority: number;
  readonly objects: THREE.Object3D[];
  readonly before?: () => Promise<void> | void;
  ready: boolean;
  compiling: boolean;
  waits: number;
  buildMs: number;
  pipelines: number;
  slices: number;
  maxSliceMs: number;
}

export interface DeferredShadersDeps {
  prewarmObjects(
    objs: readonly THREE.Object3D[],
    sliceMs: number,
    yieldSlice?: () => Promise<void>,
  ): Promise<{ pipelines: number; buildMs: number; slices?: number; maxSliceMs?: number }>;
  sliceMs(): number;
  yieldSlice?(): Promise<void>;
  yieldTurn(ms?: number): Promise<void>;
  gapMs?(): number;
  isHalted(): boolean;
  onWarn?(tag: string, err: unknown): void;
}

export interface DeferredShadersSnapshot {
  readonly ready: string[];
  readonly pending: string[];
  readonly compiling: string | null;
  readonly waits: Record<string, number>;
  readonly totalWaits: number;
  readonly buildMsByTag: Record<string, number>;
  readonly pipelinesByTag: Record<string, number>;
  readonly maxSliceMsByTag: Record<string, number>;
  readonly totalBuildMs: number;
  readonly totalPipelines: number;
  readonly totalSlices: number;
  readonly maxSliceMs: number;
}

function setNoPrewarm(objs: readonly THREE.Object3D[], on: boolean): void {
  for (const root of objs) {
    root.traverse((o) => {
      if (on) {
        if (!o.userData) o.userData = {};
        o.userData.noPrewarm = true;
      } else if (o.userData && 'noPrewarm' in o.userData) {
        delete o.userData.noPrewarm;
      }
    });
  }
}

export class DeferredShaders {
  private readonly groups = new Map<string, DeferredShaderGroup>();
  private readonly loggedWait = new Set<string>();
  private running = false;
  private stopped = false;
  private activeTag: string | null = null;
  private enabled = true;

  constructor(private readonly d: DeferredShadersDeps) {}

  /** Disable deferral (e.g. on a tier re-warm where everything compiles together behind the loader). */
  setEnabled(on: boolean): void {
    this.enabled = on;
  }

  /** Register objects to skip during initial `prewarm()` and compile in slices after start. */
  register(
    tag: string,
    objs: readonly THREE.Object3D[],
    opts: { priority?: number; before?: () => Promise<void> | void } = {},
  ): void {
    if (!this.enabled) return;
    let g = this.groups.get(tag);
    if (!g) {
      g = {
        tag,
        priority: opts.priority ?? 50,
        objects: [],
        before: opts.before,
        ready: false,
        compiling: false,
        waits: 0,
        buildMs: 0,
        pipelines: 0,
        slices: 0,
        maxSliceMs: 0,
      };
      this.groups.set(tag, g);
    } else if (opts.before && !g.before) {
      (g as { before?: () => Promise<void> | void }).before = opts.before;
    }
    const fresh: THREE.Object3D[] = [];
    for (const o of objs) {
      if (!o || g.objects.includes(o)) continue;
      g.objects.push(o);
      fresh.push(o);
    }
    if (fresh.length > 0 && !g.ready) setNoPrewarm(fresh, true);
  }

  /** True when `tag` has finished compiling (or was never registered / deferral is disabled). */
  isReady(tag: string): boolean {
    if (!this.enabled) return true;
    const g = this.groups.get(tag);
    return !g || g.ready;
  }

  /**
   * Called by a feature when it wants `tag` before it is ready: counts the wait, bumps `tag` to the head
   * of the queue, starts the pump if needed, and returns `false` so the caller waits out of sight.
   */
  wait(tag: string): false {
    const g = this.groups.get(tag);
    if (g && !g.ready) {
      g.waits++;
      if (!this.loggedWait.has(tag)) {
        this.loggedWait.add(tag);
        console.info(`[Curbside] deferred shader wait: ${tag} (compiling out of sight)`);
      }
      if (!this.running && !this.stopped) this.start();
    }
    return false;
  }

  /** Release `noPrewarm` on all pending groups (used before a full synchronous tier-change re-warm). */
  releaseAll(): void {
    for (const g of this.groups.values()) {
      setNoPrewarm(g.objects, false);
      g.ready = true;
      g.compiling = false;
    }
    this.activeTag = null;
  }

  /** Start draining deferred shader groups in priority order (highest wait count first, then lowest priority). */
  start(): void {
    if (this.running || this.stopped || !this.enabled) return;
    this.running = true;
    void this.pump();
  }

  stop(): void {
    this.stopped = true;
    this.running = false;
  }

  private pickNext(): DeferredShaderGroup | null {
    let best: DeferredShaderGroup | null = null;
    for (const g of this.groups.values()) {
      if (g.ready || g.compiling) continue;
      if (
        !best
        || (g.waits > 0 && best.waits === 0)
        || (g.waits > 0 && best.waits > 0 && g.waits > best.waits)
        || ((g.waits > 0) === (best.waits > 0) && g.priority < best.priority)
      ) {
        best = g;
      }
    }
    return best;
  }

  private async pump(): Promise<void> {
    try {
      while (!this.stopped && !this.d.isHalted()) {
        const g = this.pickNext();
        if (!g) break;
        g.compiling = true;
        this.activeTag = g.tag;
        try {
          if (g.before) await g.before();
          if (this.stopped || this.d.isHalted()) break;
          if (g.objects.length > 0) {
            setNoPrewarm(g.objects, false);
            const r = await this.d.prewarmObjects(
              g.objects,
              Math.max(1, this.d.sliceMs()),
              this.d.yieldSlice ? () => this.d.yieldSlice!() : undefined,
            );
            g.pipelines += r.pipelines;
            g.buildMs += r.buildMs;
            g.slices += r.slices ?? 1;
            if ((r.maxSliceMs ?? r.buildMs) > g.maxSliceMs) g.maxSliceMs = r.maxSliceMs ?? r.buildMs;
          }
          g.ready = true;
        } catch (err) {
          g.ready = true;
          setNoPrewarm(g.objects, false);
          this.d.onWarn?.(g.tag, err);
        } finally {
          g.compiling = false;
          this.activeTag = null;
        }
        if (!this.stopped && !this.d.isHalted()) await this.d.yieldTurn(this.d.gapMs ? this.d.gapMs() : 32);
      }
    } finally {
      this.running = false;
      this.activeTag = null;
    }
  }

  snapshot(): DeferredShadersSnapshot {
    const ready: string[] = [];
    const pending: string[] = [];
    const waits: Record<string, number> = {};
    const buildMsByTag: Record<string, number> = {};
    const pipelinesByTag: Record<string, number> = {};
    const maxSliceMsByTag: Record<string, number> = {};
    let totalWaits = 0;
    let totalBuildMs = 0;
    let totalPipelines = 0;
    let totalSlices = 0;
    let maxSliceMs = 0;
    for (const g of this.groups.values()) {
      if (g.ready) ready.push(g.tag);
      else pending.push(g.tag);
      waits[g.tag] = g.waits;
      buildMsByTag[g.tag] = +g.buildMs.toFixed(1);
      pipelinesByTag[g.tag] = g.pipelines;
      maxSliceMsByTag[g.tag] = +g.maxSliceMs.toFixed(1);
      totalWaits += g.waits;
      totalBuildMs += g.buildMs;
      totalPipelines += g.pipelines;
      totalSlices += g.slices;
      if (g.maxSliceMs > maxSliceMs) maxSliceMs = g.maxSliceMs;
    }
    return {
      ready,
      pending,
      compiling: this.activeTag,
      waits,
      totalWaits,
      buildMsByTag,
      pipelinesByTag,
      maxSliceMsByTag,
      totalBuildMs: +totalBuildMs.toFixed(1),
      totalPipelines,
      totalSlices,
      maxSliceMs: +maxSliceMs.toFixed(1),
    };
  }
}
