import { SceneRuntime } from '../../src/experimental/runtime';
import { roadGround, type RoadStation, type RoadPoint } from '../../src/experimental/worldRoads';
import { townWater } from '../../src/experimental/town';
import type { TownTraffic } from '../../src/experimental/townTraffic';
import type { RoadGraph } from '../../src/ai/roadGraph';
import {
  createVehicleState,
  driverDoorPosition,
  forwardSpeed,
  makeBody,
  SEDAN,
  speed,
  stepVehicle,
  type VehicleState,
} from '../../src/physics/arcadeVehicle';
import type { RoadProject } from './roadProject';

const body = makeBody(0.96, -1.04, 1.04, 3);
const tuning = { ...SEDAN, maxSpeed: 15, maxReverseSpeed: 5 };
type Traffic = TownTraffic<RoadGraph>;
type Circle = RoadPoint & { r: number; slot: number };
export type Parked = RoadStation & { paint: number };
const distance = (p: RoadPoint, q: RoadPoint) => Math.hypot(p.x - q.x, p.z - q.z);

// Resolve the nearest deck at the player's elevation. A bridge must not pull a
// walker up from the lower street at a grade-separated crossing.
export function townFloor(project: RoadProject, x: number, z: number, y: number) {
  if (Math.max(Math.abs(x), Math.abs(z)) >= 59.95) return NaN;
  let height = NaN,
    nearest = Infinity;
  for (const road of project.layout.roads) {
    const half = road.style.width / 2,
      edge = half + road.style.sidewalk;
    // The nearest piece of this road decides. Past the end of a straight piece its end point still counts: in a bend
    // the outside of the deck lies beyond both. Only the two real ends of the road are cut off square.
    let near = Infinity,
      deck = NaN,
      gap = 0;
    for (let i = 1; i < road.line.length; i++) {
      const a = road.line[i - 1],
        b = road.line[i];
      if (Math.abs(x - a.x) > edge + 2 || Math.abs(z - a.z) > edge + 2) continue;
      const u = b.x - a.x,
        v = b.z - a.z;
      const along = ((x - a.x) * u + (z - a.z) * v) / (u * u + v * v);
      const t = Math.max(0, Math.min(1, along));
      const off = Math.hypot(x - a.x - u * t, z - a.z - v * t);
      if (off > edge || off >= near) continue;
      const level = a.y + (b.y - a.y) * t + (off > half ? 0.18 : 0.055);
      const delta = Math.abs(level - y);
      if (!(delta < 1)) continue;
      near = off;
      gap = delta;
      deck = (i === 1 && along < 0) || (i === road.line.length - 1 && along > 1) ? NaN : level;
    }
    if (Number.isFinite(deck) && gap < nearest) {
      height = deck;
      nearest = gap;
    }
  }
  if (Number.isFinite(height)) return height;
  const floor = roadGround(project.plan.tiles, x, z);
  return floor <= (townWater(project.town) ?? -Infinity) ? NaN : floor;
}

export class TownPlay {
  readonly stick = { forward: 0, right: 0 };
  readonly controls = { throttle: 0, steer: 0, handbrake: false };
  readonly walk: SceneRuntime;
  private readonly claimed = new Map<number, RoadStation>();
  private readonly obstacles: Circle[] = [];
  private readonly hazards: Circle[] = [];
  private carry = 0;
  private brakeHold = 0;
  active = false;
  heading = 0;
  stride = 0;
  driving?: VehicleState;
  slot = -1;
  constructor(
    private project: RoadProject,
    private traffic: Traffic,
    private parked: Parked[] = [],
  ) {
    this.walk = new SceneRuntime(
      { version: 1, nodes: [] },
      {
        stick: this.stick,
        ground: (x, z) => townFloor(this.project, x, z, this.walk?.player.y ?? 0),
        walkable: (x, z) => this.clear(x, z, this.walk.player.y, this.walk.radius),
      },
    );
    for (const h of project.plan.houses)
      this.walk.collision.addOrientedBox(h.id, h.x, h.z, h.width + 0.2, h.depth + 0.2, h.turn);
    project.plan.props.forEach((p, i) =>
      this.walk.collision.addCircle('post' + i, p.x, p.z, p.kind === 'tree' ? 0.23 : 0.15),
    );
    parked.forEach((p, i) => this.claimed.set(traffic.cars.length + i, { ...p }));
  }
  get count() {
    return this.traffic.cars.length + this.parked.length;
  }
  car(i: number) {
    return this.claimed.get(i) ?? this.traffic.pose(this.traffic.cars[i], false);
  }
  get player(): RoadPoint {
    return this.slot < 0 ? this.walk.player : this.car(this.slot);
  }
  private circles(i: number, into: Circle[]) {
    const p = this.car(i);
    for (const d of body.offsets)
      into.push({ x: p.x + d * p.dx, y: p.y, z: p.z + d * p.dz, r: body.radius, slot: i });
  }
  private obstaclesNow() {
    this.obstacles.length = 0;
    for (let i = 0; i < this.count; i++) if (i !== this.slot) this.circles(i, this.obstacles);
    for (const m of this.traffic.people) this.obstacles.push({ ...this.traffic.pose(m, true), r: 0.29, slot: -2 });
  }
  private hazardsNow() {
    this.hazards.length = 0;
    if (this.active && this.slot < 0) this.hazards.push({ ...this.walk.player, r: 0.35, slot: -1 });
    for (const i of this.claimed.keys()) this.circles(i, this.hazards);
  }
  private room = (p: RoadStation, foot: boolean) => {
    let free = Infinity;
    for (const o of this.hazards) {
      if (Math.abs(p.y - o.y) > 1.8) continue;
      const x = o.x - p.x,
        z = o.z - p.z,
        along = x * p.dx + z * p.dz;
      if (o.slot === -1 && !foot && along >= 0 && along < 2.5 && Math.abs(x * p.dz - z * p.dx) < 2.05) return 0;
      if (along < 0 || Math.abs(x * p.dz - z * p.dx) > o.r + (foot ? 0.45 : 1.08)) continue;
      free = Math.min(free, along - o.r - (foot ? 0.55 : 2.5));
    }
    return free;
  };
  private clear(x: number, z: number, y: number, r: number) {
    const floor = townFloor(this.project, x, z, y);
    return (
      Math.abs(floor - y) < 0.85 &&
      !this.obstacles.some((o) => Math.abs(o.y - y) < 1.8 && (x - o.x) ** 2 + (z - o.z) ** 2 < (r + o.r) ** 2)
    );
  }
  private stand(x: number, z: number, y: number, yaw: number) {
    const r = this.walk.radius;
    if (!this.clear(x, z, y, r) || this.walk.collision.resolveCircle(x, z, r).hit) return false;
    this.heading = yaw;
    Object.assign(this.walk.player, { x, z, y: townFloor(this.project, x, z, y), vy: 0, yaw: yaw - Math.PI });
    return true;
  }
  start() {
    if (this.active) return true;
    this.obstaclesNow();
    let placed = false;
    // Offer an immediately usable car even when a town has only parked cars.
    for (let i = 0; i < this.count && !placed; i++) {
      const p = this.car(i),
        yaw = Math.atan2(p.dx, p.dz);
      for (const d of [-1.75, 1.75]) {
        if (this.stand(p.x + d * p.dz + 0.7 * p.dx, p.z - d * p.dx + 0.7 * p.dz, p.y, yaw)) {
          placed = true;
          break;
        }
      }
    }
    for (let radius = 0; radius <= 58 && !placed; radius += 2) {
      for (let x = -radius; x <= radius && !placed; x += 2)
        for (let z = -radius; z <= radius; z += 2) {
          if (Math.max(Math.abs(x), Math.abs(z)) !== radius) continue;
          if (this.stand(x, z, roadGround(this.project.plan.tiles, x, z), Math.PI)) {
            placed = true;
            break;
          }
        }
    }
    if (!placed) return false;
    this.active = true;
    this.hazardsNow();
    this.traffic.yieldDistance = this.room;
    return true;
  }
  get nearby() {
    let index = -1,
      best = 3.4;
    for (let i = 0; i < this.count; i++) {
      const q = this.car(i),
        d = distance(this.walk.player, q);
      if (d < best && Math.abs(q.y - this.walk.player.y) < 1.2) {
        index = i;
        best = d;
      }
    }
    return index;
  }
  interact() {
    if (!this.active) return false;
    if (!this.driving) {
      const i = this.nearby;
      if (i < 0) return false;
      const p = this.car(i);
      this.claimed.set(i, { ...p });
      if (i < this.traffic.cars.length) this.traffic.detached.add(this.traffic.cars[i]);
      this.slot = i;
      this.heading = Math.atan2(p.dx, p.dz);
      this.driving = createVehicleState(p.x, p.z, this.heading);
      this.driving.floor = p.y;
      this.driving.body = body;
    } else {
      const car = this.driving;
      if (speed(car) > 1) return false;
      this.obstaclesNow();
      const safe = [1.65, -1.65, 2.2, -2.2].some((d) => {
        const q = driverDoorPosition(car, d);
        return this.stand(q.x, q.z, car.floor!, car.heading);
      });
      if (!safe) return false;
      this.driving = undefined;
      this.slot = -1;
    }
    this.resetInput();
    this.hazardsNow();
    return true;
  }
  resetInput() {
    this.stick.forward = this.stick.right = this.controls.throttle = this.controls.steer = 0;
    this.controls.handbrake = false;
    this.brakeHold = 0;
  }
  private drive(v: VehicleState) {
    const x = v.x,
      z = v.z,
      heading = v.heading;
    // Give the driver time to release the brake after coming to rest, even
    // when several fixed steps run between consecutive pointer events.
    if (this.controls.throttle >= 0) this.brakeHold = 0;
    else if (forwardSpeed(v) > 0.5) this.brakeHold = 30;
    else if (this.brakeHold > 0) {
      this.brakeHold--;
      v.vx = v.vz = v.yawRate = 0;
      return;
    }
    stepVehicle(v, this.controls, tuning, 1 / 60);
    const dx = Math.sin(v.heading),
      dz = Math.cos(v.heading);
    const y = townFloor(this.project, v.x, v.z, v.floor!);
    if (
      !(Math.abs(y - v.floor!) < 0.85) ||
      body.offsets.some((d) => {
        const cx = v.x + dx * d,
          cz = v.z + dz * d;
        return !this.clear(cx, cz, y, body.radius) || this.walk.collision.resolveCircle(cx, cz, body.radius).hit;
      })
    ) {
      Object.assign(v, { x, z, heading, vx: 0, vz: 0, yawRate: 0 });
      return;
    }
    v.floor = y;
    this.heading = v.heading;
    Object.assign(this.car(this.slot), { x: v.x, z: v.z, y, dx, dz });
  }
  advance(dt: number) {
    if (!this.active) {
      this.traffic.advance(dt);
      return;
    }
    this.carry += Math.min(0.25, dt);
    while (this.carry >= 1 / 60) {
      this.carry -= 1 / 60;
      this.obstaclesNow();
      if (this.driving) this.drive(this.driving);
      else {
        const p = this.walk.player,
          x = p.x,
          z = p.z;
        p.yaw = this.heading - Math.PI;
        this.walk.step();

        const d = Math.hypot(p.x - x, p.z - z);
        this.stride = d > 0 ? this.stride + d * 2.8 : 0;
      }
      this.hazardsNow();
      this.traffic.advance(1 / 60);
    }
  }
  stop() {
    this.active = false;
    this.stride = this.carry = 0;
    this.slot = -1;
    this.driving = undefined;
    this.claimed.clear();
    this.traffic.detached.clear();
    this.parked.forEach((p, i) => this.claimed.set(this.traffic.cars.length + i, { ...p }));
    this.traffic.yieldDistance = undefined;
    this.resetInput();
  }
  dispose() {
    this.walk.dispose();
    this.traffic.yieldDistance = undefined;
  }
}
