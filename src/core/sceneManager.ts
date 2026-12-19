/**
 * Scene / Game-State Lifecycle Manager (`SceneManager`) for Fresnel Engine.
 *
 * Guarantees:
 *  - Exactly one active scene; `onExit` of the old scene always runs before `onEnter` of the next.
 *  - Transitions are atomic: if `onEnter` throws, no scene is left half-active (the manager ends with
 *    no active scene and rethrows), so the game can show an error / fall back explicitly.
 *  - Re-entrancy safe: calling `switchTo` / `back` from inside `onEnter` / `onExit` / an update hook
 *    queues the request and runs it after the current transition completes.
 *  - Async loading: `transitionTo(id)` awaits the next scene's optional `load()` (asset streaming,
 *    shader warm-up) while the current scene keeps running, then switches synchronously. A newer
 *    transition supersedes an older pending one (the older resolves `null`).
 *  - `dispose()` exits the active scene then calls every registered scene's optional `dispose()`.
 */
export interface GameScene<Ctx = void> {
  readonly id: string;
  /** Optional async preparation run before the switch while the previous scene is still active. */
  load?(ctx: Ctx, signal: AbortSignal): Promise<void>;
  onEnter(ctx: Ctx): void;
  onFixedUpdate?(dt: number, ctx: Ctx): void;
  onRenderUpdate?(dt: number, alpha: number, ctx: Ctx): void;
  onExit?(ctx: Ctx): void;
  /** Release everything the scene owns; called once from `SceneManager.dispose()` / `unregister()`. */
  dispose?(ctx: Ctx): void;
}

type Pending<Ctx> = { kind: 'switch'; id: string; scene: GameScene<Ctx> } | { kind: 'back' };

export class SceneManager<Ctx = void> {
  private readonly scenes = new Map<string, GameScene<Ctx>>();
  private active: GameScene<Ctx> | null = null;
  private readonly history: string[] = [];
  private busy = false;
  private readonly queue: Pending<Ctx>[] = [];
  private loadAbort: AbortController | null = null;
  private loadTarget: GameScene<Ctx> | null = null;
  private disposed = false;

  private readonly ctx: Ctx;
  private readonly maxHistory: number;

  /** @param ctx shared context passed to every scene hook (omit for `SceneManager<void>`) */
  constructor(ctx?: Ctx, maxHistory = 16) {
    this.ctx = ctx as Ctx;
    this.maxHistory = maxHistory;
  }

  register(scene: GameScene<Ctx>): this {
    if (this.disposed) throw new Error('SceneManager: used after dispose()');
    if (this.scenes.has(scene.id)) throw new Error(`SceneManager: scene "${scene.id}" is already registered`);
    this.scenes.set(scene.id, scene);
    return this;
  }

  unregister(id: string): void {
    const scene = this.scenes.get(id);
    if (!scene) return;
    if (this.loadTarget === scene) {
      this.loadAbort?.abort();
      this.loadAbort = null;
      this.loadTarget = null;
    }
    if (this.active === scene) {
      this.active = null;
      scene.onExit?.(this.ctx);
    }
    this.scenes.delete(id);
    for (let i = this.history.length - 1; i >= 0; i--) if (this.history[i] === id) this.history.splice(i, 1);
    scene.dispose?.(this.ctx);
  }

  has(id: string): boolean {
    return this.scenes.has(id);
  }

  /**
   * Switch immediately. Returns the new active scene, or `null` when called re-entrantly (the switch
   * is queued and performed right after the in-progress transition/update).
   */
  switchTo(id: string): GameScene<Ctx> | null {
    const target = this.scenes.get(id);
    if (!target) throw new Error(`SceneManager: unknown scene "${id}"`);
    if (this.busy) {
      this.queue.push({ kind: 'switch', id, scene: target });
      return null;
    }
    this.loadAbort?.abort();
    this.loadAbort = null;
    this.loadTarget = null;
    return this.run(() => this.doSwitch(id, true));
  }

  /**
   * Await the target scene's `load()` (if any) while the current scene keeps running, then switch.
   * Resolves to the new scene, or `null` if superseded, disposed, or unregistered/replaced before entering.
   * Rejects if `load()` fails (the current scene stays active).
   */
  async transitionTo(id: string): Promise<GameScene<Ctx> | null> {
    const next = this.scenes.get(id);
    if (!next) throw new Error(`SceneManager: unknown scene "${id}"`);
    this.loadAbort?.abort();
    const abort = new AbortController();
    this.loadAbort = abort;
    this.loadTarget = next;
    try {
      if (next.load) await next.load(this.ctx, abort.signal);
    } catch (err) {
      if (this.loadAbort === abort) {
        this.loadAbort = null;
        this.loadTarget = null;
      }
      // Cancelled / superseded / disposed / unregistered requests resolve null per contract, even when
      // the loader rejects with AbortError / signal.reason.
      if (abort.signal.aborted || this.disposed || this.scenes.get(id) !== next) return null;
      throw err;
    }
    if (abort.signal.aborted || this.disposed || this.scenes.get(id) !== next) {
      if (this.loadAbort === abort) {
        this.loadAbort = null;
        this.loadTarget = null;
      }
      return null;
    }
    if (this.loadAbort === abort) {
      this.loadAbort = null;
      this.loadTarget = null;
    }
    if (this.busy) {
      this.queue.push({ kind: 'switch', id, scene: next });
      return null;
    }
    return this.run(() => this.doSwitch(id, true));
  }

  /** Return to the previous scene in history. Returns null if there is none (or when queued). */
  back(): GameScene<Ctx> | null {
    if (this.busy) {
      this.queue.push({ kind: 'back' });
      return null;
    }
    return this.run(() => this.doBack());
  }

  get current(): GameScene<Ctx> | null {
    return this.active;
  }

  get currentId(): string | null {
    return this.active?.id ?? null;
  }

  get registeredIds(): string[] {
    return [...this.scenes.keys()];
  }

  get historyIds(): readonly string[] {
    return this.history;
  }

  fixedUpdate(dt: number): void {
    const scene = this.active;
    if (!scene?.onFixedUpdate) return;
    this.run(() => {
      scene.onFixedUpdate!(dt, this.ctx);
      return null;
    });
  }

  renderUpdate(dt: number, alpha: number): void {
    const scene = this.active;
    if (!scene?.onRenderUpdate) return;
    this.run(() => {
      scene.onRenderUpdate!(dt, alpha, this.ctx);
      return null;
    });
  }

  /** Exit the active scene and dispose every registered scene. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadAbort?.abort();
    this.loadAbort = null;
    this.loadTarget = null;
    this.queue.length = 0;
    const active = this.active;
    this.active = null;
    active?.onExit?.(this.ctx);
    for (const scene of this.scenes.values()) scene.dispose?.(this.ctx);
    this.scenes.clear();
    this.history.length = 0;
  }

  /** Run `fn` as a critical section, then drain transitions queued during it. */
  private run(fn: () => GameScene<Ctx> | null): GameScene<Ctx> | null {
    this.busy = true;
    let result: GameScene<Ctx> | null;
    try {
      result = fn();
    } finally {
      this.busy = false;
    }
    while (this.queue.length > 0 && !this.disposed) {
      const req = this.queue.shift()!;
      this.busy = true;
      try {
        result = req.kind === 'switch'
          ? (this.scenes.get(req.id) === req.scene ? this.doSwitch(req.id, true) : result)
          : this.doBack() ?? result;
      } finally {
        this.busy = false;
      }
    }
    return result;
  }

  private doSwitch(id: string, pushHistory: boolean): GameScene<Ctx> {
    const next = this.scenes.get(id)!;
    const prev = this.active;
    if (prev) {
      this.active = null;
      prev.onExit?.(this.ctx);
      if (pushHistory) {
        this.history.push(prev.id);
        if (this.history.length > this.maxHistory) this.history.shift();
      }
    }
    this.enter(next);
    return next;
  }

  private doBack(): GameScene<Ctx> | null {
    let prevId: string | undefined;
    while ((prevId = this.history.pop()) !== undefined && !this.scenes.has(prevId)) {
      // skip scenes unregistered since
    }
    if (prevId === undefined) return null;
    const prev = this.scenes.get(prevId)!;
    const cur = this.active;
    if (cur) {
      this.active = null;
      cur.onExit?.(this.ctx);
    }
    this.enter(prev);
    return prev;
  }

  private enter(scene: GameScene<Ctx>): void {
    try {
      scene.onEnter(this.ctx);
    } catch (e) {
      // Leave no half-entered scene active; give it a chance to clean up what it created.
      this.active = null;
      try {
        scene.onExit?.(this.ctx);
      } catch {
        // the original error is the useful one
      }
      throw e;
    }
    this.active = scene;
  }
}
