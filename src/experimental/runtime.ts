import type { CircleContact } from '../physics/collision';
import { GameWorld } from '../core/ecs';
import { EngineLoop } from '../core/loop';
import { VisualRules, type VisualAction } from './visual';
import { collisionScene, worldMatrices } from './hierarchy';
import { groundAt, span } from './landscape';
import type { SceneDocument } from './scene';
/** Independent, fixed-step play session. Static collision footprints block walking. */
export class SceneRuntime {
  readonly world = new GameWorld();
  readonly keys = new Set<string>();
  readonly radius = 0.28;
  readonly player = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: 0 };
  readonly collision;
  readonly rules?: VisualRules;
  private jumped = false;
  private readonly loop: EngineLoop;
  private jumpHeld = false;
  private running = true;
  ticks = 0;
  paused = false;
  private readonly contacts?: CircleContact[];
  constructor(
    readonly doc: SceneDocument,
    private readonly options: {
      captureContacts?: boolean;
      onRule?: (id: string, action: VisualAction) => void;
      /** Optional analog stick in camera space. Keyboard input still works alongside it. */
      stick?: { forward: number; right: number };
      /** Override the single heightfield when walking across tiles or a raised road. */
      ground?: (x: number, z: number) => number;
      walkable?: (x: number, z: number) => boolean;
    } = {},
  ) {
    if (options.captureContacts) this.contacts = [];
    this.collision = collisionScene(doc).world;
    const [x, z] = doc.spawn ?? [0, 5];
    const start = this.collision.resolveCircle(x, z, this.radius);
    Object.assign(this.player, {
      x: start.x,
      z: start.z,
      y: options.ground?.(start.x, start.z) ?? groundAt(doc.terrain, start.x, start.z),
    });
    this.world.addComponent(this.world.createEntity(), 'player', this.player);
    for (const node of doc.nodes) this.world.addComponent(this.world.createEntity(), 'sceneNode', node);
    this.world.addSystem({ name: 'walk', fixedUpdate: (dt) => this.walk(dt) });
    if (doc.nodes.some((n) => n.rule)) {
      const matrices = worldMatrices(doc);
      const rules = (this.rules = new VisualRules(
        doc.nodes.flatMap((n) => {
          if (!n.rule) return [];
          const pos = matrices.get(n.id)!.elements;
          return [{ id: n.id, rule: n.rule, x: pos[12], z: pos[14] }];
        }),
      ));
      const apply = (id: string, action: VisualAction) => {
        if (action.do === 'open') this.collision.remove(id);
        options.onRule?.(id, action);
      };
      this.world.addSystem({
        name: 'visual rules',
        fixedUpdate: () => rules.step(this.ticks + 1, this.player, this.jumped, apply),
      });
    }
    this.loop = new EngineLoop({
      onFixedUpdate: () => this.step(),
      onRender: (dt, alpha) => this.world.renderUpdate(dt, alpha),
    });
  }
  /** A detached copy of the most recent fixed tick, ordered by solver pass. */
  contactSnapshot() {
    return this.contacts?.map((c) => ({ ...c })) ?? [];
  }
  advance(now: number) {
    if (this.running) {
      this.loop.timeScale = this.paused ? 0 : 1;
      this.loop.step(now);
    }
  }
  step() {
    if (!this.running) return;
    this.world.fixedUpdate(1 / 60);
    this.ticks++;
  }
  private walk(dt: number) {
    const p = this.player,
      k = (key: string) => Number(this.keys.has(key));
    p.yaw += (k('ArrowLeft') - k('ArrowRight')) * dt * 1.8;
    const f = k('KeyW') - k('KeyS') + (this.options.stick?.forward ?? 0),
      s = k('KeyD') - k('KeyA') + (this.options.stick?.right ?? 0);
    const speed = ((k('ShiftLeft') ? 7 : 4) * dt) / Math.max(1, Math.hypot(f, s));
    const sin = Math.sin(p.yaw),
      cos = Math.cos(p.yaw);
    const clamp = (v: number) =>
      this.options.walkable ? v : Math.max(-span / 2 + this.radius, Math.min(span / 2 - this.radius, v));
    const next = this.collision.resolveCircle(
      clamp(p.x + (cos * s - sin * f) * speed),
      clamp(p.z - (cos * f + sin * s) * speed),
      this.radius,
      undefined,
      undefined,
      this.contacts,
    );
    if (!this.options.walkable || this.options.walkable(next.x, next.z)) {
      p.x = clamp(next.x);
      p.z = clamp(next.z);
    }
    const floor = this.options.ground?.(p.x, p.z) ?? groundAt(this.doc.terrain, p.x, p.z);
    this.jumped = !!k('Space') && !this.jumpHeld && p.y <= floor + 0.001;
    if (this.jumped) p.vy = 5;
    this.jumpHeld = !!k('Space');
    p.vy -= 9.81 * dt;
    p.y += p.vy * dt;
    if (p.y <= floor) {
      p.y = floor;
      p.vy = 0;
    }
  }
  dispose() {
    if (this.running) {
      this.running = false;
      this.keys.clear();
      if (this.contacts) this.contacts.length = 0;
      this.world.dispose();
    }
  }
}
