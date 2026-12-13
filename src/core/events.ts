/**
 * Zero-dependency strongly-typed Pub/Sub EventBus for Fresnel Engine.
 * Decouples physics collisions, pickups, AI alerts, audio triggers, and HUD notifications.
 */
/** Any object type (including interfaces, which lack an index signature) mapping event names to payloads. */
export type EventMap = object;
export type EventHandler<T> = (payload: T) => void;

export class EventBus<Events extends EventMap = Record<string, unknown>> {
  private readonly listeners = new Map<keyof Events, Set<EventHandler<unknown>>>();

  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler<unknown>);
    return () => this.off(event, handler);
  }

  once<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    const wrapped: EventHandler<Events[K]> = (payload) => {
      this.off(event, wrapped);
      handler(payload);
    };
    return this.on(event, wrapped);
  }

  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler as EventHandler<unknown>);
    if (set.size === 0) this.listeners.delete(event);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    // Snapshot to stay safe if a listener unsubscribes itself during emit
    for (const fn of [...set]) {
      fn(payload);
    }
  }

  listenerCount<K extends keyof Events>(event?: K): number {
    if (event !== undefined) return this.listeners.get(event)?.size ?? 0;
    let total = 0;
    for (const s of this.listeners.values()) total += s.size;
    return total;
  }

  clear(event?: keyof Events): void {
    if (event !== undefined) this.listeners.delete(event);
    else this.listeners.clear();
  }
}
