import { GameWorld } from '../core/ecs';
import { CollisionWorld } from '../physics/collision';
import { collisionScene } from './hierarchy';
import { CellStream } from './streaming';
import {
  tileKey,
  tileSize,
  worldGround,
  tileAt,
  type TileKey,
  type WorldManifest,
  type StudioTile,
} from './worldTiles';

export interface WorldRuntimeOptions {
  /** Tiles loaded around the player: 1 gives a 3 × 3 window, kept until two tiles away. */
  radius?: number;
  /** Starts, mounts and releases per tick. */
  budget?: number;
  concurrency?: number;
  /** Called on the tick a tile becomes resident or leaves. Renderers add or drop meshes here. */
  onMount?: (tile: StudioTile) => void;
  onUnmount?: (tile: StudioTile) => void;
  onError?: (key: TileKey, error: unknown) => void;
}

/**
 * Fixed-step walk through a tiled world. Only nearby tiles are resident: their terrain answers
 * height queries and their colliders join one CollisionWorld. Distant tiles are released.
 * The player never steps onto a tile that is absent from the world or not yet loaded.
 */
export class WorldRuntime {
  readonly world = new GameWorld();
  readonly keys = new Set<string>();
  readonly radius = 0.28;
  readonly player = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: 0 };
  readonly collision = new CollisionWorld();
  readonly resident = new Map<TileKey, StudioTile>();
  readonly stats = { mounted: 0, released: 0, peak: 0, waitingTicks: 0 };
  ticks = 0;
  paused = false;
  private readonly stream: CellStream<StudioTile>;
  private readonly colliders = new Map<TileKey, string[]>();
  private readonly exists: Set<TileKey>;
  private jumpHeld = false;
  private running = true;
  private placed = false;
  constructor(
    manifest: { spawn: WorldManifest['spawn']; tiles: Pick<StudioTile, 'x' | 'z'>[] },
    load: (key: TileKey, signal: AbortSignal) => Promise<StudioTile>,
    private readonly options: WorldRuntimeOptions = {},
  ) {
    this.exists = new Set(manifest.tiles.map((t) => tileKey(t.x, t.z)));
    const [x, z] = manifest.spawn;
    Object.assign(this.player, { x, z });
    this.stream = new CellStream<StudioTile>(
      {
        has: (key) => this.exists.has(key),
        load,
        mount: (key, tile) => this.mount(key, tile),
        release: () => undefined,
        onError: (key, e) => (options.onError ? options.onError(key, e) : console.error('World tile failed', key, e)),
      },
      {
        size: tileSize,
        radius: options.radius ?? 1,
        budget: options.budget ?? 2,
        concurrency: options.concurrency ?? 4,
        retryTicks: 30,
      },
    );
    this.world.addComponent(this.world.createEntity(), 'player', this.player);
    this.world.addSystem({
      name: 'tile streaming',
      fixedUpdate: () => this.tickStream(),
    });
    this.world.addSystem({ name: 'walk', fixedUpdate: (dt) => this.walk(dt) });
    this.tickStream();
  }
  /** CellStream cells start at a multiple of the size; world tiles are centered on one. */
  private tickStream() {
    this.stream.tick(this.player.x + tileSize / 2, this.player.z + tileSize / 2);
  }
  private mount(key: TileKey, tile: StudioTile) {
    const ids: string[] = [];
    const { bounds } = collisionScene({ version: 1, nodes: tile.nodes });
    for (const [id, b] of bounds) {
      this.collision.addBox(id, b.min.x, b.min.z, b.max.x, b.max.z, 'solid', b.max.y - b.min.y, b.min.y);
      ids.push(id);
    }
    this.colliders.set(key, ids);
    this.resident.set(key, tile);
    this.stats.mounted++;
    this.stats.peak = Math.max(this.stats.peak, this.resident.size);
    this.options.onMount?.(tile);
    return () => {
      for (const id of this.colliders.get(key) ?? []) this.collision.remove(id);
      this.colliders.delete(key);
      this.resident.delete(key);
      this.stats.released++;
      this.options.onUnmount?.(tile);
    };
  }
  get streamStats() {
    return this.stream.stats;
  }
  ground(x: number, z: number) {
    return worldGround((k) => this.resident.get(k), x, z);
  }
  /** True once the tile under the player is resident and the player stands on it. */
  get ready() {
    return this.placed;
  }
  /** Step until the spawn tile arrives. Loads are asynchronous, so yield between ticks. */
  async whenReady(maxTicks = 600) {
    for (let i = 0; i < maxTicks && !this.placed; i++) {
      await new Promise((r) => setTimeout(r, 0));
      this.step();
    }
    if (!this.placed) throw Error('Spawn tile did not load');
  }
  step() {
    if (!this.running) return;
    this.world.fixedUpdate(1 / 60);
    this.ticks++;
  }
  private walkable(x: number, z: number) {
    return this.resident.has(tileKey(...tileAt(x, z)));
  }
  private walk(dt: number) {
    const p = this.player;
    if (!this.placed) {
      const y = this.ground(p.x, p.z);
      this.stats.waitingTicks++;
      if (y === undefined) return;
      const start = this.collision.resolveCircle(p.x, p.z, this.radius);
      Object.assign(p, {
        x: start.x,
        z: start.z,
        y: this.ground(start.x, start.z) ?? y,
      });
      this.placed = true;
      return;
    }
    const k = (key: string) => Number(this.keys.has(key));
    p.yaw += (k('ArrowLeft') - k('ArrowRight')) * dt * 1.8;
    const f = k('KeyW') - k('KeyS'),
      s = k('KeyD') - k('KeyA');
    const speed = ((k('ShiftLeft') ? 7 : 4) * dt) / Math.max(1, Math.hypot(f, s));
    const sin = Math.sin(p.yaw),
      cos = Math.cos(p.yaw);
    const next = this.collision.resolveCircle(
      p.x + (cos * s - sin * f) * speed,
      p.z - (cos * f + sin * s) * speed,
      this.radius,
    );
    // Absent or still-loading tiles act as walls; slide along whichever axis remains open.
    if (this.walkable(next.x, next.z)) {
      p.x = next.x;
      p.z = next.z;
    } else if (this.walkable(next.x, p.z)) p.x = next.x;
    else if (this.walkable(p.x, next.z)) p.z = next.z;
    const floor = this.ground(p.x, p.z) ?? p.y;
    const jumped = !!k('Space') && !this.jumpHeld && p.y <= floor + 0.001;
    if (jumped) p.vy = 5;
    this.jumpHeld = !!k('Space');
    p.vy -= 9.81 * dt;
    p.y += p.vy * dt;
    if (p.y <= floor) {
      p.y = floor;
      p.vy = 0;
    }
  }
  /** Move the player directly (tests, teleports). Streaming follows on the next tick. */
  teleport(x: number, z: number) {
    Object.assign(this.player, { x, z, vy: 0 });
    this.placed = this.walkable(x, z);
    if (this.placed) this.player.y = this.ground(x, z)!;
  }
  dispose() {
    if (!this.running) return;
    this.running = false;
    this.keys.clear();
    this.stream.dispose();
    this.world.dispose();
  }
}
