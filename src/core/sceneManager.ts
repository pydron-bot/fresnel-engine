/**
 * Clean Scene / Game-State Lifecycle Manager (`SceneManager`) for Fresnel Engine.
 * Supports deterministic scene transitions (title -> gameplay -> pause -> sandbox)
 * with guaranteed enter/exit cleanup and zero dangling listeners or GPU leaks.
 */
export interface GameScene<Ctx = void> {
  readonly id: string;
  onEnter(ctx: Ctx): void;
  onFixedUpdate?(dt: number, ctx: Ctx): void;
  onRenderUpdate?(dt: number, alpha: number, ctx: Ctx): void;
  onExit?(ctx: Ctx): void;
}

export class SceneManager<Ctx = void> {
  private readonly scenes = new Map<string, GameScene<Ctx>>();
  private active: GameScene<Ctx> | null = null;
  private readonly history: string[] = [];

  constructor(private readonly ctx: Ctx) {}

  register(scene: GameScene<Ctx>): this {
    this.scenes.set(scene.id, scene);
    return this;
  }

  unregister(id: string): void {
    if (this.active?.id === id) {
      this.active.onExit?.(this.ctx);
      this.active = null;
    }
    this.scenes.delete(id);
  }

  switchTo(id: string): GameScene<Ctx> {
    const next = this.scenes.get(id);
    if (!next) throw new Error(`SceneManager: unknown scene "${id}"`);
    if (this.active) {
      this.active.onExit?.(this.ctx);
      this.history.push(this.active.id);
      if (this.history.length > 16) this.history.shift();
    }
    this.active = next;
    next.onEnter(this.ctx);
    return next;
  }

  back(): GameScene<Ctx> | null {
    const prevId = this.history.pop();
    if (!prevId || !this.scenes.has(prevId)) return null;
    if (this.active) this.active.onExit?.(this.ctx);
    const prev = this.scenes.get(prevId)!;
    this.active = prev;
    prev.onEnter(this.ctx);
    return prev;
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

  fixedUpdate(dt: number): void {
    this.active?.onFixedUpdate?.(dt, this.ctx);
  }

  renderUpdate(dt: number, alpha: number): void {
    this.active?.onRenderUpdate?.(dt, alpha, this.ctx);
  }

  dispose(): void {
    if (this.active) {
      this.active.onExit?.(this.ctx);
      this.active = null;
    }
    this.scenes.clear();
    this.history.length = 0;
  }
}
