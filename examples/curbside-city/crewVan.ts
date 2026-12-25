/**
 * The van with its lights off in "Lights Out" (`lightsOut.ts`): one of the town's, driving from place to place by
 * road in a hurry, until it has been hit hard enough or somebody else is at its wheel.
 */
import type { TrafficAgent, TrafficSystem } from '../../src/ai/traffic';

/** Its colour, near black. */
const PAINT = 0x1b1e26;
/** What else will do when no van is free. */
const KINDS = ['van', 'pickup', 'suv', 'sedan'] as const;
/** m/s: a car catches it, but not at once. */
const TOP = 17;
/** The share of its health that has to go before it stops. */
const TAKES = 0.45;
/** Near enough to a stop on its round to make for the next one, m. */
const NEAR = 30;

export interface Spot {
  x: number;
  z: number;
}

export class CrewVan {
  /** Null: none out, or it has been let go. */
  car: TrafficAgent | null = null;
  private round: readonly Spot[] = [];
  private to = 0;
  private stopped = false;
  /** Where it was last seen. */
  readonly at: Spot = { x: 0, z: 0 };

  constructor(private readonly traffic: Pick<TrafficSystem, 'dispatch' | 'redirect' | 'endCall' | 'updateAgentPaint'>) {}

  /** One sets off out of sight of the player, 90 to 190 m from them. False when the town has none to give. */
  start(round: readonly Spot[], player: Spot): boolean {
    this.release();
    for (const kind of KINDS) {
      for (let i = 0; i < round.length; i++) {
        const a = this.traffic.dispatch(kind, round[i].x, round[i].z, { fromX: player.x, fromZ: player.z, minR: 90, maxR: 190, maxOff: 40 });
        if (!a) continue;
        this.car = a;
        this.round = round;
        this.to = i;
        this.stopped = false;
        this.at.x = a.x;
        this.at.z = a.z;
        a.lightsOut = true;
        a.maxSpeed = TOP;
        this.traffic.updateAgentPaint(a, PAINT);
        a.wear = Math.min(a.wear, 0.12);
        return true;
      }
    }
    return false;
  }

  /** How much it can still take, 100 to 0; 0 once it has stopped, or the player has it. */
  get health(): number {
    const a = this.car;
    if (!a || this.stopped || a.wrecked || a.away) return 0;
    return Math.max(0, Math.min(100, ((a.hp / a.maxHp - (1 - TAKES)) / TAKES) * 100));
  }

  /** Drive on. True once it is beaten: it stands where it is, hazards on. */
  step(): boolean {
    const a = this.car;
    if (!a || this.stopped) return true;
    // Taken by somebody: its agent is another car of the town's by now, and somewhere else.
    if (a.away || !a.call) {
      this.took(a);
      return true;
    }
    this.at.x = a.x;
    this.at.z = a.z;
    if (this.health <= 0) {
      this.stopped = true;
      a.speed = 0;
      a.lightsOut = false;
      if (!a.wrecked) {
        a.sceneLocked = true;
        a.hazards = true;
      }
      return true;
    }
    // Through the junctions and round what is in its way.
    a.panicTimer = Math.max(a.panicTimer, 1);
    const at = this.round[this.to];
    if (Math.hypot(a.x - at.x, a.z - at.z) < NEAR || a.call?.onScene) {
      const next = (this.to + 1) % this.round.length;
      // (Not in the middle of a turn: then next time.)
      if (this.traffic.redirect(a, this.round[next].x, this.round[next].z, 0, 40)) this.to = next;
    }
    return false;
  }

  /** Somebody else is at the wheel of car `a` now: if it is the van, that is the end of it. Call it before the town has its agent back. */
  took(a: TrafficAgent): void {
    if (a !== this.car) return;
    this.car = null;
    a.lightsOut = false;
    a.sceneLocked = false;
  }

  /** Back to being one of the town's. */
  release(): void {
    const a = this.car;
    this.car = null;
    if (!a) return;
    a.lightsOut = false;
    a.sceneLocked = false;
    a.panicTimer = 0;
    this.traffic.endCall(a);
  }
}
