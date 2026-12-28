/**
 * A street race of the map's own list: which one, its next gate and its time. While one runs it has the marker, and
 * a job that was open waits (`MissionEngine.held`); `whereTo` says where the marker belongs once it is over.
 * Rules only.
 */
import type { MapContentRace } from '../../src/world/cityMap';
import type { MissionEngine, SideJobsEngine } from './missions';

export interface Spot { x: number; z: number }

const spot = ([x, z]: readonly [number, number]): Spot => ({ x, z });

export class StreetRace {
  /** Which race of the list, or -1 while there is none. */
  index = -1;
  /** The gate to drive for. The first one is the start. */
  gate = 0;
  private startedAt = 0;
  /** Where the marker was when it began. */
  private before: Spot = { x: 0, z: 0 };

  constructor(readonly list: readonly MapContentRace[], private readonly jobs: MissionEngine) {}

  get active(): boolean {
    return this.index >= 0;
  }
  get race(): MapContentRace | null {
    return this.list[this.index] ?? null;
  }
  get next(): Spot | null {
    const r = this.race;
    return r && spot(r.points[this.gate % r.points.length]);
  }
  seconds(now: number): number {
    return now - this.startedAt;
  }

  /** On the line of race `index` (counted round the list), with the marker at `marker` until now. */
  start(index: number, now: number, marker: Spot): { from: Spot; to: Spot } | null {
    const n = this.list.length;
    if (!n) return null;
    // From one race straight into another: the marker's own place is still the one before the first.
    if (!this.active) this.before = { x: marker.x, z: marker.z };
    this.index = ((index % n) + n) % n;
    this.gate = 1;
    this.startedAt = now;
    this.jobs.held = true;
    return { from: spot(this.race!.points[0]), to: this.next! };
  }
  /** Through the gate: true when it was the last. */
  pass(): boolean {
    return ++this.gate >= (this.race?.points.length ?? 0);
  }
  /** Over, however it ended. The job goes on from where it was. Returns where the marker was before. */
  end(): Spot {
    this.index = -1;
    this.gate = 0;
    this.jobs.held = false;
    return this.before;
  }
  /** Where the marker belongs now; `before`: where it was. Null: nothing asks for it, so the next delivery may have it. */
  whereTo(side: SideJobsEngine, before: Spot): Spot | null {
    if (this.active) return this.next;
    const job = this.jobs.getSnapshot();
    // (A step without a place, "lose the police", leaves the marker where it was.)
    if (job) return job.targetPos ?? before;
    return side.taxiActive ? side.taxiDropPos : side.serviceRole !== 'none' ? side.serviceTarget : null;
  }
}
