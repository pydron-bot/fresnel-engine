/** Entities at work: their components in a `GameWorld`, what those do, and the events they send each other. */
import { GameWorld, type EntityId } from '../../core/ecs';
import { sameJson } from '../canonicalJson';
import { ComponentError, type Json } from './fields';
import type { ResolvedEntities, ResolvedEntity } from './resolve';
import type { ComponentData, ComponentType, ComponentTypes } from './types';

/** An entity while it plays. */
export interface LiveEntity<Events extends object = Record<string, never>> {
  readonly path: string;
  readonly name: string;
  readonly id: EntityId;
  readonly parent: LiveEntity<Events> | null;
  readonly scene: EntityScene<Events>;
  /** Its own copy of a component, or undefined. Change it as the game likes: the document stays as it is. */
  get<C extends ComponentType<any>>(type: C): ComponentData<C> | undefined;
  /** Hear an event until this entity is gone. */
  on<K extends keyof Events>(event: K, listener: (data: Events[K]) => void): void;
}
/** What a component does. One object serves every entity that has it: keep what belongs to one in its data. */
export interface ComponentBehavior<D, Events extends object = Record<string, never>> {
  /** Everything is there. Parents start before their children. */
  start?(self: LiveEntity<Events>, data: D): void;
  update?(self: LiveEntity<Events>, data: D, dt: number): void;
  /** Its data was edited while it plays. Without this it is stopped and started again. */
  change?(self: LiveEntity<Events>, data: D, before: D): void;
  /** Children stop before their parents. */
  stop?(self: LiveEntity<Events>, data: D): void;
}
type AnyBehavior<E extends object> = ComponentBehavior<any, E>;
interface Live<E extends object> extends LiveEntity<E> {
  from: ResolvedEntity;
  parent: Live<E> | null;
  name: string;
  listening: (() => void)[];
  started: Set<string>;
}

/** Plays what an `EntityResolver` gives, and follows it when it is edited. */
export class EntityScene<Events extends object = Record<string, never>> {
  private readonly behaviors = new Map<string, AnyBehavior<Events>>();
  private live = new Map<string, Live<Events>>();
  private readonly byId = new Map<EntityId, Live<Events>>();
  private readonly listeners = new Map<keyof Events, Set<(data: never) => void>>();
  private readonly leaving = new Set<string>();
  private busy = false;
  constructor(
    readonly types: ComponentTypes,
    readonly world = new GameWorld(),
  ) {}

  /** Say what a component does. Before anything is loaded. */
  behave<C extends ComponentType<any>>(type: C, behavior: ComponentBehavior<ComponentData<C>, Events>): this {
    if (this.live.size) throw new ComponentError('Say what components do before the entities are loaded.');
    if (this.types.get(type.name) !== (type as unknown)) throw new ComponentError(`${type.name} is not one of this game’s components.`);
    this.behaviors.set(type.name, behavior);
    return this;
  }
  find(path: string): LiveEntity<Events> | undefined {
    return this.live.get(path);
  }
  of(id: EntityId): LiveEntity<Events> | undefined {
    return this.byId.get(id);
  }
  /** Parents before children, in order. */
  get entities(): Iterable<LiveEntity<Events>> {
    return this.live.values();
  }

  on<K extends keyof Events>(event: K, listener: (data: Events[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    // Its own function, so that the same listener twice is two.
    const mine = (data: Events[K]) => listener(data);
    set.add(mine as (data: never) => void);
    return () => void set.delete(mine as (data: never) => void);
  }
  /** Heard at once, in the order they began to listen. */
  emit<K extends keyof Events>(event: K, data: Events[K]) {
    const set = this.listeners.get(event);
    // One that is gone by the time it would be its turn hears nothing more.
    for (const f of [...(set ?? [])]) if (set!.has(f)) (f as (data: Events[K]) => void)(data);
  }

  /** Put these entities in place of what is there. What stayed the same goes on undisturbed. */
  load({ entities }: ResolvedEntities) {
    if (this.busy) throw new ComponentError('Entities can’t be loaded from within an update.');
    const next = new Map(entities.map((e) => [e.path, e]));
    const moved = (l: Live<Events>, e: ResolvedEntity) => (l.parent?.path ?? null) !== e.parent;
    for (const l of [...this.live.values()].reverse()) if (!next.has(l.path)) this.end(l);
    const live = new Map<string, Live<Events>>(), start: [Live<Events>, string][] = [], changed: [Live<Events>, string, unknown, unknown][] = [];
    for (const e of entities) {
      let l = this.live.get(e.path);
      const parent = e.parent === null ? null : live.get(e.parent)!, fresh = !l;
      if (!l) l = this.make(e, parent);
      else {
        if (moved(l, e)) l.parent = parent;
        l.name = e.name;
      }
      live.set(e.path, l);
      for (const name of new Set([...Object.keys(l.from.components), ...Object.keys(e.components)])) {
        const was = fresh ? undefined : l.from.components[name], now = e.components[name] as Record<string, Json> | undefined;
        if (was && now && sameJson(was, now)) continue;
        const data = now && structuredClone(now), old = this.world.getComponent(l.id, name);
        if (was && now && this.behaviors.get(name)?.change && l.started.has(name)) changed.push([l, name, data, old]);
        else {
          if (was) this.stop(l, name);
          if (now) start.push([l, name]);
        }
        if (data) this.world.addComponent(l.id, name, data);
        else this.world.removeComponent(l.id, name);
      }
      l.from = e;
    }
    this.live = live;
    for (const [l, name, data, old] of changed) this.behaviors.get(name)!.change!(l, data, old);
    for (const [l, name] of start) this.start(l, name);
    this.sweep();
  }
  private make(from: ResolvedEntity, parent: Live<Events> | null): Live<Events> {
    const scene = this, { world } = this, id = world.createEntity(), listening: (() => void)[] = [];
    const l: Live<Events> = {
      path: from.path, name: from.name, id, parent, scene, from, listening, started: new Set(),
      get: (type) => world.getComponent(id, type.name) as never,
      on: (event, listener) => void listening.push(scene.on(event, listener)),
    };
    this.byId.set(id, l);
    return l;
  }
  private start(l: Live<Events>, name: string) {
    if (!this.byId.has(l.id) || !this.world.hasComponent(l.id, name)) return;
    l.started.add(name);
    this.behaviors.get(name)?.start?.(l, this.world.getComponent(l.id, name));
  }
  private stop(l: Live<Events>, name: string) {
    if (l.started.delete(name)) this.behaviors.get(name)?.stop?.(l, this.world.getComponent(l.id, name));
  }
  private end(l: Live<Events>) {
    for (const name of [...l.started].reverse()) this.stop(l, name);
    for (const off of l.listening.splice(0)) off();
    this.byId.delete(l.id);
    this.live.delete(l.path);
    this.world.destroyEntity(l.id);
  }

  /** One step. An entity removed on the way still finishes it, and is gone afterwards. */
  update(dt: number) {
    if (this.busy) throw new ComponentError('An update can’t be started from within an update.');
    this.busy = true;
    try {
      for (const l of this.live.values()) for (const name of l.started) this.behaviors.get(name)?.update?.(l, this.world.getComponent(l.id, name), dt);
    } finally {
      this.busy = false;
    }
    this.sweep();
  }
  /** Take an entity out of the running game, with everything below it. */
  remove(path: string) {
    if (!this.live.has(path)) return;
    this.leaving.add(path);
    if (!this.busy) this.sweep();
  }
  private sweep() {
    // Stopping one may take out others.
    while (this.leaving.size) {
      const gone = new Set(this.leaving);
      this.leaving.clear();
      const all: Live<Events>[] = [];
      for (const l of this.live.values()) {
        if (l.parent && gone.has(l.parent.path)) gone.add(l.path);
        if (gone.has(l.path)) all.push(l);
      }
      this.busy = true;
      try {
        for (const l of all.reverse()) this.end(l);
      } finally {
        this.busy = false;
      }
    }
  }
  dispose() {
    for (const l of [...this.live.values()].reverse()) this.end(l);
    this.listeners.clear();
  }
}
