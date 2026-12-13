/**
 * Lightweight, zero-dependency Entity-Component-System (`GameWorld`) for Fresnel Engine.
 *
 * Components are keyed either by a typed token from {@link defineComponent} (recommended: the
 * payload type flows through `addComponent`/`getComponent`/`each` with no casts) or by a plain
 * string (legacy, untyped). Queries come in an allocating form (`query`) and allocation-free forms
 * (`queryInto`, `each`) for per-frame hot paths.
 */
export type EntityId = number;

/** Typed component key. Create once per component kind with {@link defineComponent}. */
export interface ComponentType<T> {
  readonly name: string;
  /** Phantom field carrying the payload type; never set at runtime. */
  readonly __type?: T;
}

/** Create a typed component key. The name must be unique within a world. */
export function defineComponent<T>(name: string): ComponentType<T> {
  return Object.freeze({ name }) as ComponentType<T>;
}

type Key<T> = ComponentType<T> | string;
const keyName = (k: Key<unknown>): string => (typeof k === 'string' ? k : k.name);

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
  /** One scratch store list per query nesting depth (a callback may run another query): allocation-free once warm. */
  private readonly scratchStack: Map<EntityId, unknown>[][] = [];
  private depth = 0;
  private disposed = false;

  createEntity(): EntityId {
    this.assertLive();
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

  addComponent<T>(id: EntityId, type: Key<T>, data: T): T {
    if (!this.entities.has(id)) throw new Error(`GameWorld: entity ${id} does not exist`);
    const name = keyName(type);
    let store = this.stores.get(name);
    if (!store) {
      store = new Map();
      this.stores.set(name, store);
    }
    store.set(id, data);
    return data;
  }

  getComponent<T>(id: EntityId, type: Key<T>): T | undefined {
    return this.stores.get(keyName(type))?.get(id) as T | undefined;
  }

  hasComponent(id: EntityId, type: Key<unknown>): boolean {
    return this.stores.get(keyName(type))?.has(id) ?? false;
  }

  removeComponent(id: EntityId, type: Key<unknown>): void {
    this.stores.get(keyName(type))?.delete(id);
  }

  /** Number of entities carrying `type`. */
  countWith(type: Key<unknown>): number {
    return this.stores.get(keyName(type))?.size ?? 0;
  }

  /** Entities carrying every requested component type (allocates a new array). */
  query(types: readonly Key<unknown>[]): EntityId[] {
    return this.queryInto(types, []);
  }

  /**
   * Allocation-free query: clears `out`, fills it with matching entity ids and returns it.
   * Reuse one array per call site in hot loops.
   */
  queryInto(types: readonly Key<unknown>[], out: EntityId[]): EntityId[] {
    out.length = 0;
    if (types.length === 0) {
      for (const id of this.entities) out.push(id);
      return out;
    }
    const scratch = this.enter();
    try {
      const smallest = this.collectStores(types, scratch);
      if (!smallest) return out;
      for (const id of smallest.keys()) {
        if (this.matchesAll(id, scratch)) out.push(id);
      }
      return out;
    } finally {
      this.depth--;
    }
  }

  /**
   * Visit every entity carrying `type` (and optionally every type in `also`) with its typed
   * component, without allocating. Safe against `destroyEntity` / `removeComponent` of the
   * visited entity during the callback (Map iteration tolerates deletion of visited keys).
   */
  each<T>(type: ComponentType<T> | string, fn: (id: EntityId, value: T) => void, also: readonly Key<unknown>[] = []): void {
    const store = this.stores.get(keyName(type));
    if (!store || store.size === 0) return;
    if (also.length === 0) {
      for (const [id, value] of store) fn(id, value as T);
      return;
    }
    const scratch = this.enter();
    try {
      if (!this.collectStores(also, scratch)) return;
      for (const [id, value] of store) {
        if (this.matchesAll(id, scratch)) fn(id, value as T);
      }
    } finally {
      this.depth--;
    }
  }

  addSystem(system: GameSystem): this {
    this.assertLive();
    if (this.systems.some((s) => s.name === system.name)) {
      throw new Error(`GameWorld: a system named "${system.name}" is already registered`);
    }
    this.systems.push(system);
    return this;
  }

  /** Remove (and dispose) a system by name. Returns whether one was removed. */
  removeSystem(name: string): boolean {
    const i = this.systems.findIndex((s) => s.name === name);
    if (i < 0) return false;
    const [sys] = this.systems.splice(i, 1);
    sys.dispose?.();
    return true;
  }

  getSystem<S extends GameSystem>(name: string): S | undefined {
    return this.systems.find((s) => s.name === name) as S | undefined;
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

  /** Dispose every system (in reverse registration order) and clear all state. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = this.systems.length - 1; i >= 0; i--) this.systems[i].dispose?.();
    this.systems.length = 0;
    this.stores.clear();
    this.entities.clear();
  }

  /** Resolve stores for `types` into the scratch list; returns the smallest, or null if any is empty. */
  /** Claim the scratch list for the next nesting depth (caller must `this.depth--` when done). */
  private enter(): Map<EntityId, unknown>[] {
    const list = (this.scratchStack[this.depth] ??= []);
    this.depth++;
    return list;
  }

  private collectStores(types: readonly Key<unknown>[], scratch: Map<EntityId, unknown>[]): Map<EntityId, unknown> | null {
    scratch.length = 0;
    let smallest: Map<EntityId, unknown> | null = null;
    for (let i = 0; i < types.length; i++) {
      const s = this.stores.get(keyName(types[i]));
      if (!s || s.size === 0) {
        scratch.length = 0;
        return null;
      }
      scratch.push(s);
      if (!smallest || s.size < smallest.size) smallest = s;
    }
    return smallest;
  }

  private matchesAll(id: EntityId, scratch: Map<EntityId, unknown>[]): boolean {
    for (let i = 0; i < scratch.length; i++) {
      if (!scratch[i]!.has(id)) return false;
    }
    return true;
  }

  private assertLive(): void {
    if (this.disposed) throw new Error('GameWorld: used after dispose()');
  }
}
