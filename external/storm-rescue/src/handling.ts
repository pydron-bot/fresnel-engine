/** How Rescue Seven behaves: the hull, her engines and everything she can hit. No graphics, so a test can sail her. */
import { BuoyantHull, type HullWater } from 'fresnel-engine/vehicles';
import { contactAt, type Contact, type Spot } from './layout';
import { WIND } from './wind';

const RADIUS = 1.45;
/** Contact circles along the keel. */
const PROBES = [3.1, 0, -3.1];

export interface Helm {
  throttle: number;
  steer: number;
  boost: boolean;
}
export interface BoatEvents {
  slam(speed: number, x: number, z: number): void;
  hit(speed: number): void;
}

export class Handling {
  readonly hull = new BuoyantHull();
  /** 0 … 1: full power is a sprint, and it needs a rest after. */
  sprint = 1;
  private sprintSpent = false;
  private hitWait = 0;
  private readonly contact: Contact = { nx: 0, nz: 0, depth: 0 };
  private readonly wind = { x: 0, z: 0 };

  constructor(private readonly water: HullWater) {}

  place(at: Spot, yaw: number): void {
    this.hull.place(at.x, this.water.heightAt(at.x, at.z), at.z, yaw);
    this.hull.health = 1;
    this.sprint = 1;
    this.sprintSpent = false;
  }

  /** `sea` 0 … 1 is how hard it blows; `wreck` whether the trawler is still there to hit. */
  step(dt: number, helm: Helm, sea: number, events: BoatEvents, wreck: boolean): void {
    const { hull } = this;
    if (this.sprint <= 0) this.sprintSpent = true;
    if (this.sprint > 0.3) this.sprintSpent = false;
    const boost = helm.boost && helm.throttle > 0.3 && !this.sprintSpent;
    this.sprint = Math.min(1, Math.max(0, this.sprint + (boost ? -dt / 9 : dt / 16)));
    const blow = 3 + sea * 12;
    this.wind.x = WIND.x * blow;
    this.wind.z = WIND.z * blow;
    hull.update(dt, { throttle: helm.throttle, steer: helm.steer, boost }, this.water, this.wind);
    if (hull.slam) {
      events.slam(hull.slam.speed, hull.slam.x, hull.slam.z);
      if (hull.slam.speed > 6.5) hull.health = Math.max(0, hull.health - (hull.slam.speed - 6.5) * 0.008);
    }
    this.hitWait = Math.max(0, this.hitWait - dt);
    const s = Math.sin(hull.yaw), c = Math.cos(hull.yaw);
    for (const along of PROBES) {
      if (!contactAt(hull.position.x + s * along, hull.position.z + c * along, RADIUS, wreck, this.contact)) continue;
      const speed = hull.push(this.contact.nx, this.contact.nz, this.contact.depth, 0.3);
      // A glancing touch turns her along whatever she touched.
      if (along) hull.yawRate += Math.sign(along) * (this.contact.nx * c - this.contact.nz * s) * Math.min(1.2, 0.2 + speed * 0.12);
      if (speed <= 1.6 || this.hitWait > 0) continue;
      this.hitWait = 0.45;
      events.hit(speed);
      if (speed > 2.6) hull.health = Math.max(0, hull.health - (speed - 2) * 0.034);
    }
  }
}
