/**
 * A rope that pulls (`src/experimental/ropes/tow.ts`): between two bodies of a `PhysicsWorld`, slack until it is
 * stretched, then as a stiff spring that cannot push. It gives a little and swallows its own bounce, whatever hangs on
 * it, and it can break. The rope to see is one of a `RopeSim` tied to the same two places.
 */
import { Quaternion, Vector3 } from 'three';
import type { PhysicsBodyId, PhysicsWorld } from '../../physics/world/types';
import type { RopeAnchor } from './sim';

export interface TowSpec {
  a: PhysicsBodyId;
  /** Where on it, in its own frame, m. */
  atA: readonly [number, number, number];
  b: PhysicsBodyId;
  atB: readonly [number, number, number];
  /** m. */
  length: number;
  /** How stiff: how often a load on it would bounce in a second (default 2.5). */
  stiffness?: number;
  /** It breaks above this pull, N (default never). */
  strength?: number;
  onBreak?: () => void;
}

const ZETA = 0.9;

export class TowRope {
  /** The pull now, N; 0 while it is slack. */
  pull = 0;
  broken = false;
  length: number;
  private readonly offs: (() => void)[] = [];
  private readonly pa = new Vector3();
  private readonly pb = new Vector3();
  private readonly va = new Vector3();
  private readonly vb = new Vector3();
  private readonly way = new Vector3();
  private readonly j = new Vector3();
  private readonly q = new Quaternion();
  private readonly seen: { position: Vector3; quaternion: Quaternion }[] = [0, 1].map(() => ({ position: new Vector3(), quaternion: new Quaternion() }));

  constructor(private readonly world: PhysicsWorld, private readonly spec: TowSpec) {
    this.length = spec.length;
    this.offs.push(world.on('before', () => this.step()));
    this.follow();
  }

  /** The two ends for `RopeSim.add`, as the bodies are drawn; `follow` moves them on. */
  get from(): RopeAnchor { return { on: this.seen[0], at: this.spec.atA }; }
  get to(): RopeAnchor { return { on: this.seen[1], at: this.spec.atB }; }

  /** Once a frame, after `world.step` and before `RopeSim.update`. */
  follow(): void {
    [this.spec.a, this.spec.b].forEach((body, i) => { if (this.world.hasBody(body)) this.world.pose(body, this.seen[i].position, this.seen[i].quaternion); });
  }

  private spot(body: PhysicsBodyId, at: readonly [number, number, number], out: Vector3, speed: Vector3): void {
    this.world.rotation(body, this.q);
    this.world.position(body, speed);
    out.set(at[0], at[1], at[2]).applyQuaternion(this.q).add(speed);
    this.world.velocityAt(body, out, speed);
  }

  private step(): void {
    const { world, spec } = this;
    this.pull = 0;
    if (this.broken || !world.hasBody(spec.a) || !world.hasBody(spec.b)) return;
    this.spot(spec.a, spec.atA, this.pa, this.va);
    this.spot(spec.b, spec.atB, this.pb, this.vb);
    const d = this.way.subVectors(this.pb, this.pa).length(), over = d - this.length;
    if (over <= 0 || d < 1e-6) return;
    const light = (body: PhysicsBodyId): number => (world.bodyKind(body) === 'dynamic' ? 1 / world.mass(body) : 0), free = light(spec.a) + light(spec.b);
    if (free === 0) return;
    this.way.divideScalar(d);
    // A damped spring worked out for the end of the step, so that no weight makes it swing up.
    // First as if both were pulled at their middle: that much would be the most.
    const h = world.fixedStep, w = 2 * Math.PI * (spec.stiffness ?? 2.5), a1 = 2 * ZETA + h * w, a2 = h * w * a1, apart = this.vb.sub(this.va).dot(this.way), change = ((apart + (w / a1) * over) * a2) / (1 + a2), most = change / free;
    if (most <= 0) return;
    // (An impulse wakes a body that sleeps: only a pull worth the name does.)
    if (change < 1e-4) { this.pull = most / h; return; }
    this.haul(most);
    // Tied off its middle a body turns as well and gives way more easily. How much more is seen from what the pull did.
    world.velocityAt(spec.a, this.pa, this.va);
    world.velocityAt(spec.b, this.pb, this.vb);
    const push = (most * change) / Math.max(change, apart - this.vb.sub(this.va).dot(this.way));
    this.pull = push / h;
    if (this.pull > (spec.strength ?? Infinity)) {
      this.haul(-most);
      this.broken = true;
      this.pull = 0;
      spec.onBreak?.();
      return;
    }
    this.haul(push - most);
  }

  /** Pull both ends towards each other, N·s. */
  private haul(push: number): void {
    const { world, spec, way } = this;
    if (push === 0) return;
    // (A body that nothing moves ignores it.)
    world.applyImpulse(spec.a, this.j.copy(way).multiplyScalar(push), this.pa);
    world.applyImpulse(spec.b, this.j.negate(), this.pb);
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.pull = 0;
  }
}
