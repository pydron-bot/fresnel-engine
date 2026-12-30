import type { SidewalkCrowdSim, SidewalkPed, TrafficAgent, TrafficSystem } from '../../src/kits/urban/index';
import type { MissionEngine, StartAction } from './missions';

/** Reserve offscreen actors for named objectives. Keep their normal damage and
 * rendering paths, and return the slots as soon as the step no longer needs them. */
export class MissionCast {
  private readonly slots = new Map<
    TrafficAgent | SidewalkPed,
    { tag: string; release: (taken?: boolean) => void }
  >();
  private step?: object;
  private retry = 0;

  constructor(
    private readonly traffic: TrafficSystem,
    private readonly crowd: SidewalkCrowdSim,
  ) {}
  tag(actor: TrafficAgent | SidewalkPed | null) {
    return actor ? this.slots.get(actor)?.tag : undefined;
  }

  actor(tag: string) {
    for (const [actor, slot] of this.slots) if (slot.tag === tag) return actor;
  }

  /** A stolen vehicle is recycled by the normal carjacking path. Only return its slot here. */
  handoff(car: TrafficAgent) {
    const slot = this.slots.get(car);
    if (!slot) return;
    this.slots.delete(car);
    car.sceneLocked = false;
    slot.release(true);
  }

  clear() {
    for (const [actor, slot] of this.slots) {
      actor.sceneLocked = false;
      slot.release();
    }
    this.slots.clear();
    this.step = undefined;
  }

  sync(
    jobs: MissionEngine,
    x: number,
    z: number,
    dt: number,
    cast?: (StartAction & { tag: string; x: number; z: number })[],
  ) {
    const step = cast ? (jobs.activeJob ?? undefined) : jobs.activeJob?.steps[jobs.stepIdx];
    if (!step && !this.step) return;
    if (step === this.step && (this.retry -= dt) > 0) return;
    this.retry = 0.25;
    const targets = cast ?? jobs.remainingActors();
    for (const [actor, slot] of this.slots) {
      const done = this.step !== step || !targets.some((t) => t.tag === slot.tag);
      const lost = 'wrecked' in actor ? actor.wrecked : actor.ko;
      if (!done && !lost) continue;
      this.slots.delete(actor);
      actor.sceneLocked = false;
      slot.release();
    }
    this.step = step;
    for (const t of targets) {
      if ([...this.slots.values()].some((s) => s.tag === t.tag)) continue;
      if (t.do === 'spawnCar') {
        let best: TrafficAgent | undefined;
        let score = -Infinity;
        for (const a of this.traffic.agents) {
          if (
            a.away ||
            a.home ||
            a.sceneLocked ||
            a.wrecked ||
            a.damage.burning ||
            a.isPolice ||
            a.loose ||
            a.tipped
          )
            continue;
          const d = Math.hypot(x - a.x, z - a.z);
          if (d < (cast ? 6 : 32)) continue;
          const rank = (a.archetype === t.archetype ? 10000 : 0) + d;
          if (rank > score) {
            best = a;
            score = rank;
          }
        }
        if (!best) continue;
        const a = best,
          paint = a.paintHex;
        a.sceneLocked = true;
        this.traffic.mend(a);
        a.x = a.sim.x = t.x;
        a.z = a.sim.z = t.z;
        a.yaw = a.sim.heading = t.heading ?? 0;
        a.speed = a.sim.vx = a.sim.vz = a.sim.yawRate = 0;
        a.hazards = true;
        if (t.paint && /^#[0-9a-f]{6}$/i.test(t.paint))
          this.traffic.updateAgentPaint(a, parseInt(t.paint.slice(1), 16));
        this.slots.set(a, {
          tag: t.tag,
          release: (taken) => {
            a.hazards = false;
            this.traffic.updateAgentPaint(a, paint);
            if (!taken && !a.wrecked) this.traffic.takeAgent(a, x, z, 70, 260);
          },
        });
      } else {
        const p = this.crowd.pedestrians.find(
          (p) =>
            !p.sceneLocked &&
            !p.dormant &&
            !p.gangId &&
            !p.suspect &&
            p.mode === 'walk' &&
            Math.hypot(p.x - x, p.z - z) > (cast ? 5 : 32),
        );
        if (!p) continue;
        const { shirtHex, temper, provoked } = p;
        if (cast) {
          if (t.shirt) p.shirtHex = parseInt(t.shirt.slice(1), 16);
          p.temper = t.armed ? 'armed' : t.hostile ? 'fighter' : 'calm';
          p.provoked = !!t.hostile;
        }
        p.sceneLocked = true;
        p.ko = false;
        p.suspect = true;
        p.x = t.x;
        p.z = t.z;
        p.vx = p.vz = p.burning = p.stagger = p.cower = 0;
        p.hp = 100;
        this.slots.set(p, {
          tag: t.tag,
          release: () => {
            if (cast) Object.assign(p, { shirtHex, temper, provoked });
            p.suspect = false;
            if (!p.ko) this.crowd.recycleFarFrom(p, x, z);
          },
        });
      }
    }
  }
}
