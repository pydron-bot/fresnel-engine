/**
 * A steady hand on the wheel: takes the boat to wherever the story wants her. `?pilot=1` watches it play, and the
 * automated session uses it to finish the game.
 */
import { FlowFieldGrid } from 'fresnel-engine';
import type { Helm } from './handling';
import { BUOYS, heightAt, MOORED, STACKS, TRAWLER, type Spot } from './layout';
import { HOLD_SPEED, type Hold } from './story';

const CELL = 10;
const HALF = 690;

export class Pilot {
  private readonly grid: FlowFieldGrid;
  private goal: Spot = { x: 1e9, z: 0 };
  private stuck = 0;
  private backing = 0;

  constructor() {
    this.grid = new FlowFieldGrid({ minX: -HALF, minZ: -HALF, maxX: HALF, maxZ: HALF, cellSize: CELL });
    for (let x = -HALF + CELL / 2; x < HALF; x += CELL) {
      for (let z = -HALF + CELL / 2; z < HALF; z += CELL) if (heightAt(x, z) > -2.4) this.grid.addCircleObstacle(x, z, 13);
    }
    for (const s of STACKS) this.grid.addCircleObstacle(s.x, s.z, s.r + 9);
    for (const s of [...BUOYS, ...MOORED]) this.grid.addCircleObstacle(s.x, s.z, 6);
    this.grid.addCircleObstacle(TRAWLER.x, TRAWLER.z, 16);
  }

  steer(dt: number, boat: Spot & { yaw: number; speed: number }, target: Hold | null, clear: boolean): Helm {
    if (!target) return { throttle: 0, steer: 0, boost: false };
    const d = Math.hypot(target.x - boat.x, target.z - boat.z);
    if (Math.hypot(target.x - this.goal.x, target.z - this.goal.z) > 6) {
      this.goal = { x: target.x, z: target.z };
      const open = this.openWater(target);
      this.grid.computeField(open.x, open.z);
    }
    // Stand off from the wreck while the big ones go through, bow into them.
    if (clear && d < 70) return this.toward(boat, boat.x + 60, boat.z - 60 * 0.2, d < 45 ? 0.8 : 0.15);
    if (d < target.radius * 0.7) {
      const throttle = Math.abs(boat.speed) < HOLD_SPEED * 0.4 ? 0 : boat.speed > 0 ? -1 : 0.6;
      return { throttle, steer: 0, boost: false };
    }
    let x = target.x, z = target.z;
    if (d > 48) {
      const f = this.grid.sample(boat.x, boat.z);
      if (f.x || f.z) {
        x = boat.x + f.x * 40;
        z = boat.z + f.z * 40;
      }
    }
    // Slow down in time: she carries her way.
    const want = Math.min(15, 1.6 + Math.max(0, d - target.radius * 0.6) * 0.21);
    const helm = this.toward(boat, x, z, boat.speed > want ? (boat.speed > want + 2 ? -0.8 : 0) : 1);
    this.stuck = helm.throttle > 0.4 && Math.abs(boat.speed) < 0.7 ? this.stuck + dt : 0;
    if (this.stuck > 3) {
      this.stuck = 0;
      this.backing = 2.6;
    }
    if (this.backing > 0) {
      this.backing -= dt;
      return { throttle: -1, steer: 0.7, boost: false };
    }
    return { ...helm, boost: d > 140 && helm.throttle > 0.9 && Math.abs(helm.steer) < 0.3 };
  }

  /** The nearest water with room round it: landings are close under the rocks, and the last stretch is by eye. */
  private openWater(near: Spot): Spot {
    for (let r = 0; r < 90; r += CELL / 2) {
      for (let a = 0; a < Math.PI * 2; a += 0.3) {
        const x = near.x + Math.cos(a) * r, z = near.z + Math.sin(a) * r;
        if (!this.grid.isBlocked(x, z)) return { x, z };
      }
    }
    return near;
  }

  private toward(boat: Spot & { yaw: number }, x: number, z: number, throttle: number): Helm {
    const want = Math.atan2(x - boat.x, z - boat.z);
    const off = Math.atan2(Math.sin(want - boat.yaw), Math.cos(want - boat.yaw));
    // Yaw grows to port, steer is positive to starboard.
    return { throttle: Math.abs(off) > 1.5 ? Math.min(throttle, 0.55) : throttle, steer: Math.max(-1, Math.min(1, -off * 1.9)), boost: false };
  }
}
