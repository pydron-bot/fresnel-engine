/**
 * Lightweight, zero-dependency Entity-Component-System (`GameWorld`) for @render-lab/engine.
 * Keeps game objects decoupled, cache-friendly, and cleanly disposable across scene loads.
 */
export type EntityId = number;

export interface GameSystem {
  readonly name: string;
  fixedUpdate?(dt: number, world: GameWorld): void;
  renderUpdate?(dt: number, alpha: number, world: GameWorld): void;
  dispose?(): void;
}

export class GameWorld {
  private nextId = 1;
  private readonly entities = new Set<EntityId>();
  private readonly stores = new Map<string, Map<EntityId, unknown>>();
  private readonly systems: GameSystem[] = [];

  createEntity(): EntityId {
    const id = this.nextId++;
    this.entities.add(id);
    return id;
  }

  destroyEntity(id: EntityId): void {
    if (!this.entities.delete(id)) return;
    for (const store of this.stores.values()) store.delete(id);
  }

  hasEntity(id: EntityId): boolean {
    return this.entities.has(id);
  }

  get entityCount(): number {
    return this.entities.size;
  }

  addComponent<T>(id: EntityId, type: string, data: T): T {
    if (!this.entities.has(id)) throw new Error(`Entity ${id} does not exist`);
    let store = this.stores.get(type);
    if (!store) {
      store = new Map();
      this.stores.set(type, store);
    }
    store.set(id, data);
    return data;
  }

  getComponent<T>(id: EntityId, type: string): T | undefined {
    return this.stores.get(type)?.get(id) as T | undefined;
  }

  removeComponent(id: EntityId, type: string): void {
    this.stores.get(type)?.delete(id);
  }

  /** Iterate all entities carrying every requested component type. */
  query(types: readonly string[]): EntityId[] {
    if (types.length === 0) return [...this.entities];
    let smallest: Map<EntityId, unknown> | undefined;
    for (const t of types) {
      const s = this.stores.get(t);
      if (!s || s.size === 0) return [];
      if (!smallest || s.size < smallest.size) smallest = s;
    }
    const out: EntityId[] = [];
    for (const id of smallest!.keys()) {
      let ok = true;
      for (const t of types) {
        if (!this.stores.get(t)!.has(id)) { ok = false; break; }
      }
      if (ok) out.push(id);
    }
    return out;
  }

  addSystem(system: GameSystem): this {
    this.systems.push(system);
    return this;
  }

  fixedUpdate(dt: number): void {
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].fixedUpdate?.(dt, this);
    }
  }

  renderUpdate(dt: number, alpha: number): void {
    for (let i = 0; i < this.systems.length; i++) {
      this.systems[i].renderUpdate?.(dt, alpha, this);
    }
  }

  dispose(): void {
    for (const sys of this.systems) sys.dispose?.();
    this.systems.length = 0;
    this.stores.clear();
    this.entities.clear();
  }
}
