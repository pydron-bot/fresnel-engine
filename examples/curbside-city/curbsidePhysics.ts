/**
 * Curbside car physics glue (`examples/curbside-city/curbsidePhysics.ts`) — `v5.0.0`: every Curbside car
 * (player, police, woken traffic) is stepped by the engine's 1:1 `stepVehicle` with `VEHICLE_SPECS`, and
 * collides through the engine's 1:1 `collideVehicleStatic` / `collideVehicles`. Also the 4-mode police
 * pursuit controller (`route | chase | ram | pit | box`), scaling force (`UNITS_BY_STARS`) & `BustMeter`.
 */
import type { CollisionWorld } from '../../src/index';
import type { RoadEdge, RoadGraph } from '../../src/kits/urban/index';
import type { VehicleArchetype } from './economy';
import { createDamage, type DamageState } from '../../src/kits/vehicles/index';

import {
  type VehicleControls,
} from '../../src/index';
import {
  collideVehiclesFully,
  collideVehicleStatic,
  createVehicleState,
  stepVehicle,
  tuneSpec,
  type CarContact,
  type HandlingTuning,
  type VehicleState,
  type VehicleSpec,
  type Tyres,
} from '../../src/kits/vehicles/index';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from './vehicles';

/**
 * A Curbside car's sim state: the engine's `VehicleState` (stepped by the 1:1 `stepVehicle`) plus its
 * archetype, top speed (the spec's, for the pursuit AI) and health. Player, police and woken traffic
 * all carry one.
 */
export interface PhysicsCarState extends VehicleState {
  archetype: VehicleArchetype;
  /** `VEHICLE_SPECS[archetype].maxSpeed` (kept in step by `setCarArchetype`). */
  maxSpeed: number;
  /**
   * v6.3.0: the car's 1:1 original damage state (health, fire, wreck, blame, burst tyres: `stepVehicle`'s `tyres`).
   */
  damage: DamageState;
}

export type PursuitInput = VehicleControls;

/** A fresh car of `archetype` at rest (original `createVehicleState` + the archetype's `VEHICLE_BODIES` footprint). */
export function createPhysicsCar(archetype: VehicleArchetype, x = 0, z = 0, heading = Math.PI): PhysicsCarState {
  const s = createVehicleState(x, z, heading) as PhysicsCarState;
  s.archetype = archetype;
  s.body = VEHICLE_BODIES[archetype];
  s.maxSpeed = VEHICLE_SPECS[archetype].maxSpeed;
  s.damage = createDamage(VEHICLE_HEALTH[archetype]);
  return s;
}

/** Restyle a car as `archetype`: its footprint and top speed follow (health is the caller's to set). */
export function setCarArchetype(s: PhysicsCarState, archetype: VehicleArchetype): void {
  s.archetype = archetype;
  s.body = VEHICLE_BODIES[archetype];
  s.maxSpeed = VEHICLE_SPECS[archetype].maxSpeed;
}

/** Stop a car dead and settle it (a respawn, a teleport, a fresh run): no velocity, slide, spin, launch or flight. */
export function resetCarMotion(s: PhysicsCarState): void {
  s.vx = s.vz = s.vy = s.y = 0;
  s.yawRate = s.spin = s.slide = s.burnout = s.launchTime = 0;
  s.airborne = false;
}

/** The sim's own step (the original runs a fixed 60 Hz sim); longer frames are cut into steps this long or less. */
export const SIM_STEP = 1 / 60;

/**
 * Step a Curbside car with the original's unified integrator (`stepVehicle` + `VEHICLE_SPECS`), in
 * sub-steps of at most `SIM_STEP`. Returns the hardest landing speed (m/s, 0 if none). `handling`: the player's
 * handling settings (6.6.2, `handlingSettings.ts`); none, or neutral, is the original's car exactly.
 */
export function stepCurbsideCar(
  s: PhysicsCarState,
  c: VehicleControls,
  dt: number,
  tyres?: Tyres,
  ground?: { readonly grip: number; readonly top: number },
  handling?: Readonly<HandlingTuning>,
  chassis: VehicleSpec = VEHICLE_SPECS[s.archetype],
): number {
  const spec = tuneSpec(chassis, handling);
  const n = Math.min(4, Math.max(1, Math.ceil(dt / SIM_STEP - 1e-6)));
  const h = dt / n;
  let landed = 0;
  for (let i = 0; i < n; i++) landed = Math.max(landed, stepVehicle(s, c, spec, h, tyres, ground));
  return landed;
}

const fromScratch = { x: 0, z: 0 };
/** Walls (original `collideVehicleStatic`, fast moves swept from `(fromX, fromZ)`). Returns the impact speed. */
export function collideCurbsideStatic(s: PhysicsCarState, collision: CollisionWorld, fromX?: number, fromZ?: number, contact?: { x: number; z: number }): number {
  if (fromX === undefined || fromZ === undefined) return collideVehicleStatic(s, collision, contact);
  fromScratch.x = fromX;
  fromScratch.z = fromZ;
  return collideVehicleStatic(s, collision, contact, fromScratch);
}

/**
 * Car on car (original `collideVehicles` with the archetypes' relative masses). `bArchetype`: b's, when b
 * is a plain `VehicleState` (a traffic car's `sim`). Returns the impact speed.
 */
export function collideCurbsideCars(a: PhysicsCarState, b: VehicleState, contact?: CarContact, bArchetype?: VehicleArchetype): number {
  const bArch = bArchetype ?? (b as Partial<PhysicsCarState>).archetype;
  if (!bArch) throw new Error('collideCurbsideCars: b has no archetype');
  // 6.6.1: `collideVehiclesFully`: long bodies parted in one step, not left inside each other for several.
  return collideVehiclesFully(a, b, contact, VEHICLE_SPECS[a.archetype].mass, VEHICLE_SPECS[bArch].mass);
}

/** Extra reach for "touching" between car collision circles (`systems/arrest.ts` `TOUCH_SLOP`), m. */
export const TOUCH_SLOP = 0.35;

/** Are two cars' bodies within `TOUCH_SLOP` of each other (original `arrest.ts` `carsTouching`)? */
export function carsTouching(a: PhysicsCarState, b: PhysicsCarState, slop = TOUCH_SLOP): boolean {
  const ba = a.body ?? VEHICLE_BODIES.sedan;
  const bb = b.body ?? VEHICLE_BODIES.sedan;
  const far = ba.reach + bb.reach + slop;
  if (Math.abs(a.x - b.x) > far || Math.abs(a.z - b.z) > far) return false;
  const reach = ba.radius + bb.radius + slop;
  const afx = Math.sin(a.heading), afz = Math.cos(a.heading);
  const bfx = Math.sin(b.heading), bfz = Math.cos(b.heading);
  for (const oa of ba.offsets) {
    const ax = a.x + afx * oa, az = a.z + afz * oa;
    for (const ob of bb.offsets) {
      const dx = ax - (b.x + bfx * ob), dz = az - (b.z + bfz * ob);
      if (dx * dx + dz * dz < reach * reach) return true;
    }
  }
  return false;
}

/**
 * Directional screen-stick driving helper (exact Original Curbside mobile driving feel):
 * Push the virtual thumbstick in ANY direction on the overhead screen to steer & drive smoothly there!
 */
export function screenStickToCarControls(
  heading: number,
  stickX: number,
  stickY: number,
  forwardSpeed: number,
): { throttle: number; steer: number } {
  const mag = Math.hypot(stickX, stickY);
  if (mag < 0.14) return { throttle: 0, steer: 0 };
  // Screen-right = +X, Screen-up (`stickY > 0`) = world -Z
  const desiredHeading = Math.atan2(stickX, -stickY);
  const diff = wrapAngle(desiredHeading - heading);
  // If pointing almost directly behind us while slow, reverse cleanly instead of spinning in circles
  if (Math.abs(diff) > 2.45 && forwardSpeed < 3.5) {
    const revDiff = wrapAngle(desiredHeading - wrapAngle(heading + Math.PI));
    return {
      throttle: -Math.min(1, mag),
      steer: Math.max(-1, Math.min(1, revDiff * 1.4)),
    };
  }
  const steer = Math.max(-1, Math.min(1, -diff * 1.65));
  const align = Math.max(0.25, Math.cos(diff * 0.75));
  return { throttle: Math.min(1, mag) * align, steer };
}

/** Exact Original Curbside snappy screen-relative on-foot movement (`entities/pedestrian.ts`). */
export function stepCurbsidePedestrian(
  s: { x: number; z: number; vx: number; vz: number; heading: number },
  moveX: number,
  moveY: number,
  sprint: boolean,
  dt: number,
): number {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  let mag = Math.hypot(moveX, moveY);
  let dx = 0, dz = 0;
  if (mag > 0.06) {
    dx = moveX / mag;
    dz = -moveY / mag; // screen-up is world -Z
    mag = Math.min(1, mag);
  } else {
    mag = 0;
  }
  // Full-deflection stick sprints smoothly just like Curbside touch controls
  const speedTarget = mag * (sprint || mag > 0.72 ? 6.4 : 2.8);
  const tx = dx * speedTarget;
  const tz = dz * speedTarget;
  const ex = tx - s.vx, ez = tz - s.vz;
  const err = Math.hypot(ex, ez);
  const maxDelta = 32 * safeDt; // crisp instant starts & stops (`accel = 30+`)
  if (err <= maxDelta) {
    s.vx = tx; s.vz = tz;
  } else {
    s.vx += (ex / err) * maxDelta;
    s.vz += (ez / err) * maxDelta;
  }
  if (mag > 0) {
    const target = Math.atan2(dx, dz);
    const diff = wrapAngle(target - s.heading);
    const maxTurn = 14 * safeDt;
    s.heading = wrapAngle(s.heading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
  }
  s.x += s.vx * safeDt;
  s.z += s.vz * safeDt;
  return Math.hypot(s.vx, s.vz);
}

export type PursuitMode = 'route' | 'chase' | 'ram' | 'pit' | 'box';

export function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/** Exact Curbside 4-Mode Pursuit AI Controller (`route | chase | ram | pit | box`)! */
export interface PursuitQuarry {
  body?: PhysicsCarState['body'];
  x: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  inCar: boolean;
  /** Unobstructed direct line-of-sight from THIS unit (`u.direct && police.seen`). */
  seen: boolean;
  /** Whether dispatch/radio currently knows the target's position (`police.seen || tracked`). */
  known?: boolean;
}

export type CruiserDazeKind = 'none' | 'crawl' | 'stop' | 'wrongTurn';

export interface CruiserDazeState {
  kind: CruiserDazeKind;
  timer: number;
  turnBias: number;
}

const BOX_SLOTS: ReadonlyArray<readonly [across: number, along: number]> = [
  [0, 10],
  [-3.5, 0],
  [3.5, 0],
  [-4, 6],
  [4, 6],
];

export const CRUISE_BY_STARS = [0, 13, 16, 25, 26, 27] as const;

export class CurbsidePursuitAI {
  mode: PursuitMode = 'chase';
  ramCooldown = 0;
  stuckTimer = 0;
  reverseTimer = 0;
  reverseSign = 1;
  reverseAttempts = 0;
  routePts: { x: number; z: number }[] = [];
  routeNodes: number[] = [];
  curEdge: RoadEdge | null = null;
  nextEdge: RoadEdge | null = null;
  routeGoalNode = -1;
  routeRefresh = 0;
  daze: CruiserDazeState = { kind: 'none', timer: 0, turnBias: 0 };
  /**
   * 6.6.1 steadiness (the original steers straight off each step's aim, and its swerve picks a side afresh every
   * step): the wheel it last gave (eased at PURSUIT_STEER_RATE), the side it swerves a blocker on and for how much
   * longer it keeps to it, the swerve's eased offset, and the circling watch (yaw turned, where and when the window began).
   */
  steerOut = 0;
  swerveSide = 0;
  swerveHold = 0;
  swerveShift = 0;
  circTurn = 0;
  circX = 0;
  circZ = 0;
  circT = 0;

  reset(edge: RoadEdge | null = null): void {
    this.mode = 'route';
    this.ramCooldown = 0;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.reverseAttempts = 0;
    this.routePts = [];
    this.routeNodes = [];
    this.curEdge = edge;
    this.nextEdge = null;
    this.routeGoalNode = -1;
    this.routeRefresh = 0;
    this.daze = { kind: 'none', timer: 0, turnBias: 0 };
    this.steerOut = 0;
    this.swerveSide = 0;
    this.swerveHold = 0;
    this.swerveShift = 0;
    this.circTurn = 0;
    this.circT = 0;
  }

  get isHopeless(): boolean {
    return this.reverseAttempts >= 6;
  }

  triggerSmokeDaze(roll: number): void {
    if (this.daze.timer > 1.2) return;
    const kind: CruiserDazeKind = roll < 0.34 ? 'crawl' : roll < 0.67 ? 'stop' : 'wrongTurn';
    this.daze = {
      kind,
      timer: 3.5,
      turnBias: roll < 0.83 ? -0.65 : 0.65,
    };
  }

  /** Find the closest directed `RoadEdge` aligned with or near `(x, z, heading)`. */
  private snapToBestEdge(x: number, z: number, heading: number, graph: RoadGraph): RoadEdge | null {
    if (graph.edges.length === 0) return null;
    const fx = Math.sin(heading), fz = Math.cos(heading);
    let best: RoadEdge | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i];
      const a = graph.nodes[e.from];
      const relX = x - a.x, relZ = z - a.z;
      const along = Math.max(0, Math.min(e.length, relX * e.dx + relZ * e.dz));
      // Measure distance to right-hand lane (`rx = -e.dz, rz = e.dx`, offset 2.6m)
      const lx = a.x + e.dx * along - e.dz * 2.6;
      const lz = a.z + e.dz * along + e.dx * 2.6;
      const d = Math.hypot(x - lx, z - lz);
      const align = fx * e.dx + fz * e.dz; // +1 same direction, -1 oncoming
      const penalty = align < -0.2 ? 18 : (1 - align) * 4.5;
      const score = d + penalty;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  /** Compute right-hand lane lookahead aim point & corner-safe speed along `RoadGraph` lanes! */
  private computeLaneRouteAim(
    car: PhysicsCarState,
    goalX: number,
    goalZ: number,
    baseCruise: number,
    graph: RoadGraph,
  ): { aimX: number; aimZ: number; want: number } {
    if (graph.edges.length === 0) {
      return { aimX: goalX, aimZ: goalZ, want: baseCruise };
    }
    if (!this.curEdge) {
      this.curEdge = this.snapToBestEdge(car.x, car.z, car.heading, graph);
    }
    const edge = this.curEdge;
    if (!edge) {
      return { aimX: goalX, aimZ: goalZ, want: baseCruise };
    }

    const a = graph.nodes[edge.from];
    const relX = car.x - a.x;
    const relZ = car.z - a.z;
    const along = relX * edge.dx + relZ * edge.dz;
    const crossDist = Math.abs(relX * (-edge.dz) + relZ * edge.dx - 2.6);

    // Re-snap if knocked far off our current road edge (> 22m laterally or behind/past)
    if (crossDist > 22 || along < -14 || along > edge.length + 18) {
      const snapped = this.snapToBestEdge(car.x, car.z, car.heading, graph);
      if (snapped && snapped !== this.curEdge) {
        this.curEdge = snapped;
        this.nextEdge = null;
        this.routeRefresh = 0;
      }
    }

    const cur = this.curEdge!;
    const ca = graph.nodes[cur.from];
    const curAlong = Math.max(0, (car.x - ca.x) * cur.dx + (car.z - ca.z) * cur.dz);
    const rem = cur.length - curAlong;

    // Refresh A* node path from `cur.to` to `nearestNode(goalX, goalZ)`
    const goalNode = graph.nearestNode(goalX, goalZ);
    if (goalNode && (this.routeRefresh <= 0 || this.routeGoalNode !== goalNode.id || !this.nextEdge)) {
      this.routeRefresh = 0.6;
      this.routeGoalNode = goalNode.id;
      this.routeNodes = graph.findPath(cur.to, goalNode.id);
      this.routePts = this.routeNodes.map((id) => ({ x: graph.nodes[id].x, z: graph.nodes[id].z }));
      const outs = graph.outgoing.get(cur.to) ?? [];
      if (this.routeNodes.length >= 2) {
        const nextNodeId = this.routeNodes[1];
        this.nextEdge = outs.find((e) => e.to === nextNodeId) ?? null;
      } else {
        // Already arriving at `cur.to` -> pick outgoing edge pointing closest toward `(goalX, goalZ)`
        const nonU = outs.filter((e) => e.to !== cur.from);
        const pool = nonU.length > 0 ? nonU : outs;
        let bestOut: RoadEdge | null = null;
        let bestD = Infinity;
        for (const cand of pool) {
          const lp = graph.lanePosition(cand, Math.min(1, 14 / Math.max(1, cand.length)), 2.6);
          const d = Math.hypot(goalX - lp.x, goalZ - lp.z);
          if (d < bestD) { bestD = d; bestOut = cand; }
        }
        this.nextEdge = bestOut;
      }
    }

    // Advance cleanly onto `nextEdge` once entering the intersection throat (`rem < 5.5m`)
    if (rem < 5.5 && this.nextEdge) {
      this.curEdge = this.nextEdge;
      this.nextEdge = null;
      this.routeRefresh = 0;
    }

    const activeEdge = this.curEdge!;
    const aa = graph.nodes[activeEdge.from];
    const activeAlong = Math.max(0, (car.x - aa.x) * activeEdge.dx + (car.z - aa.z) * activeEdge.dz);
    const lookahead = Math.max(11, Math.min(20, Math.hypot(car.vx, car.vz) * 0.75 + 8));
    const targetAlong = activeAlong + lookahead;

    let aimPos: { x: number; z: number };
    if (targetAlong <= activeEdge.length || !this.nextEdge) {
      const t = Math.max(0, Math.min(1, targetAlong / Math.max(1, activeEdge.length)));
      aimPos = graph.lanePosition(activeEdge, t, 2.6);
    } else {
      const over = targetAlong - activeEdge.length;
      const tNext = Math.max(0, Math.min(1, over / Math.max(1, this.nextEdge.length)));
      aimPos = graph.lanePosition(this.nextEdge, tNext, 2.6);
    }

    // Slow smoothly to `PURSUIT_TURN_SPEED = 12 m/s` before sharp corners (`dot < 0.78`)
    let want = baseCruise;
    if (this.nextEdge && activeEdge.length - activeAlong < 24) {
      const dot = activeEdge.dx * this.nextEdge.dx + activeEdge.dz * this.nextEdge.dz;
      if (dot < 0.78) {
        const turnSpeed = 12 + Math.max(0, dot) * 6;
        want = Math.min(want, turnSpeed);
      }
    }
    return { aimX: aimPos.x, aimZ: aimPos.z, want };
  }

  step(
    car: PhysicsCarState,
    quarry: PursuitQuarry,
    stars: number,
    slotIndex: number,
    dt: number,
    graph: RoadGraph,
    otherCars: readonly { x: number; z: number }[],
  ): PursuitInput {
    this.ramCooldown = Math.max(0, this.ramCooldown - dt);
    this.routeRefresh = Math.max(0, this.routeRefresh - dt);

    // Smoke cloud `Daze` (`1/3` stop with hazards, `1/3` crawl, `1/3` confused wrong turn)
    if (this.daze.timer > 0) {
      this.daze.timer = Math.max(0, this.daze.timer - dt);
      if (this.daze.timer <= 0) this.daze.kind = 'none';
      if (this.daze.kind === 'stop') {
        return { throttle: 0, steer: 0, handbrake: true };
      }
      if (this.daze.kind === 'crawl') {
        const cfx0 = Math.sin(car.heading), cfz0 = Math.cos(car.heading);
        const vF0 = car.vx * cfx0 + car.vz * cfz0;
        return { throttle: vF0 < 4.5 ? 0.32 : -0.4, steer: 0, handbrake: false };
      }
      if (this.daze.kind === 'wrongTurn') {
        return { throttle: 0.45, steer: this.daze.turnBias, handbrake: false };
      }
    }

    const dx = quarry.x - car.x;
    const dz = quarry.z - car.z;
    const dist = Math.hypot(dx, dz);
    const qSpeed = Math.hypot(quarry.vx, quarry.vz);
    const cSpeed = Math.hypot(car.vx, car.vz);
    const qfx = Math.sin(quarry.heading), qfz = Math.cos(quarry.heading);
    const cfx = Math.sin(car.heading), cfz = Math.cos(car.heading);
    const vF = car.vx * cfx + car.vz * cfz;
    const known = quarry.known ?? true;
    const starTop = TOP_BY_STARS[Math.min(5, Math.max(1, stars))] ?? car.maxSpeed;
    const starCruise = CRUISE_BY_STARS[Math.min(5, Math.max(1, stars))] ?? 20;
    // Bikes accelerate faster, but follow the same speed limit as cars below three stars.
    const kindPace = car.archetype === 'swat' ? 0.85 : car.archetype === 'cop_bike' && stars >= 3 ? 1.1 : 1;
    const top = Math.min(car.maxSpeed, starTop * kindPace);

    // 1. Choose exact Curbside Pursuit Mode (`pursuit.ts` `chooseMode`)
    // CRITICAL: If `!quarry.seen` (a building blocks THIS car's `u.direct` LOS, or `dist > 70m`), stay in `route`!
    const sameWay = Math.abs(wrapAngle(car.heading - quarry.heading)) < 0.65;
    const relX = car.x - quarry.x, relZ = car.z - quarry.z;
    const along = relX * qfx + relZ * qfz;
    const acrossSigned = relX * qfz - relZ * qfx;
    const lateral = Math.abs(acrossSigned);
    // Body offsets are collision circle centres relative to the actual vehicle origin.
    // A bus touches a cruiser at 8.4 m centre separation, before the old ram cutoff.
    const body = quarry.body ?? VEHICLE_BODIES.sedan;
    const nose = car.body ?? VEHICLE_BODIES[car.archetype];
    const rear = body.radius - body.offsets[0];
    const contact = rear + nose.radius + nose.offsets[nose.offsets.length - 1];
    const extraTail = Math.max(0, rear - VEHICLE_BODIES.sedan.reach);
    const following = quarry.inCar && sameWay && along < 0 && lateral < body.halfWidth + nose.halfWidth;
    const clearance = -along - contact;
    const alongside = sameWay && along > -5.5 - extraTail && along < 1.5 && lateral > 1.3 && lateral < 5.2;
    const headOn = quarry.inCar && qSpeed > 5 && Math.cos(car.heading - quarry.heading) < -0.3;

    // 6.6.1: hysteresis on the box and ram ranges (the original re-picks every step: a quarry crawling at about 3 m/s,
    // or one about 16 m off, flicked the mode, and with it the aim, from one step to the next).
    const boxing = this.mode === 'box';
    const ramming = this.mode === 'ram' || this.mode === 'pit';
    if (!quarry.seen || dist > 70) {
      this.mode = 'route';
    } else if (dist < (boxing ? 36 : 32) && (!quarry.inCar || (stars >= 3 && qSpeed < (boxing ? 4.5 : 3.0)))) {
      this.mode = 'box';
    } else if (stars >= 3 && this.ramCooldown <= 0 && dist < (ramming ? 19 : 16) && !headOn) {
      this.mode = quarry.inCar && qSpeed > 8 && alongside ? 'pit' : 'ram';
    } else {
      this.mode = 'chase';
    }

    // 2. Compute mode aim point & desired speed (`want`)
    let aimX = quarry.x;
    let aimZ = quarry.z;
    let want = top;

    if (this.mode === 'route') {
      const routeBase = known ? top : starCruise;
      const laneAim = this.computeLaneRouteAim(car, quarry.x, quarry.z, routeBase, graph);
      aimX = laneAim.aimX;
      aimZ = laneAim.aimZ;
      want = laneAim.want;
    } else if (this.mode === 'box') {
      if (!quarry.inCar) {
        const stopX = quarry.x - (dx / Math.max(1, dist)) * 7.0;
        const stopZ = quarry.z - (dz / Math.max(1, dist)) * 7.0;
        aimX = stopX; aimZ = stopZ;
        const gap = Math.hypot(aimX - car.x, aimZ - car.z);
        want = gap < 2.2 ? 0 : Math.min(14, gap * 0.9);
      } else {
        const [sAcross, sAlong] = BOX_SLOTS[slotIndex % BOX_SLOTS.length];
        aimX = quarry.x + qfx * sAlong + qfz * sAcross;
        aimZ = quarry.z + qfz * sAlong - qfx * sAcross;
        const gap = Math.hypot(aimX - car.x, aimZ - car.z);
        want = qSpeed < 1.8
          ? (gap < 2.0 ? 0 : Math.min(13, gap * 0.9))
          : Math.min(top, qSpeed + Math.max(-4, Math.min(10, gap * 0.55)));
      }
    } else if (this.mode === 'pit') {
      // Exact two-stage Curbside PIT (`pursuit.ts` lines 259-271):
      // Stage 1: pull alongside rear quarter (`±2.7m` across, `-2.2m` aft).
      // Stage 2: once in pocket (`|along + 1.5| < 2.2` & `lateral < 3.4`), cut across rear fender (`∓1.2m` across)!
      const side = acrossSigned >= 0 ? 1 : -1;
      const inPocket = Math.abs(along + extraTail + 1.5) < 2.2 && lateral < 3.4;
      const targetAcross = inPocket ? -side * 1.2 : side * 2.7;
      const targetAlong = (inPocket ? -1.4 : -2.2) - extraTail;
      aimX = quarry.x + qfx * targetAlong + qfz * targetAcross + quarry.vx * 0.14;
      aimZ = quarry.z + qfz * targetAlong - qfx * targetAcross + quarry.vz * 0.14;
      want = Math.min(car.maxSpeed, qSpeed + 6.0);
      if (dist < 3.4 + extraTail && inPocket) this.ramCooldown = 2.6;
    } else if (this.mode === 'ram') {
      aimX = quarry.x + quarry.vx * 0.35;
      aimZ = quarry.z + quarry.vz * 0.35;
      want = Math.min(car.maxSpeed * 1.12, quarry.inCar ? Math.max(top, qSpeed + 6.0) : 11);
      if (dist < 4.6 || (following && clearance < 0.45)) this.ramCooldown = 2.6;
    } else {
      // `chase`: velocity-lead intercept (`LEAD_TIME = 0.6s`, `MAX_LEAD = 18m`)
      const leadSec = Math.max(0, Math.min(0.6, dist / Math.max(cSpeed, 8)));
      const lx = Math.max(-18, Math.min(18, quarry.vx * leadSec));
      const lz = Math.max(-18, Math.min(18, quarry.vz * leadSec));
      aimX = quarry.x + lx;
      aimZ = quarry.z + lz;
      if (headOn && dist < 45) {
        aimX += cfz * 4.5;
        aimZ -= cfx * 4.5;
        want = Math.min(qSpeed + 4, 15);
      } else if (stars <= 2) {
        // Follow instead of driving through the rear bumper. Close on slower cars,
        // then match their pace. Stop in deployment range if the driver pulls over.
        const gap = Math.max(stars === 1 ? 8 : 6, contact + (stars === 1 ? 3.28 : 1.28)) + qSpeed * 0.25;
        want = Math.min(top, Math.max(0, qSpeed + (dist - gap) * 0.75));
      } else {
        want = Math.min(top, Math.max(qSpeed + 8, top * 0.92));
      }
    }

    // During cooldown release the bumper, even at high heat. A slow suspect
    // should never be propelled forward continuously by the boxing controller.
    if (following && quarry.seen && (stars <= 2 || this.ramCooldown > 0 || this.mode === 'box')) {
      const speed = Math.max(0, quarry.vx * qfx + quarry.vz * qfz);
      const space = (stars === 1 ? 3.28 : 1.28) + speed * 0.25;
      want = Math.min(want, Math.max(0, speed + (clearance - space) * 0.75));
    }

    // 3. Obstacle swerve (non-box modes): shift aim 3.4 m around blocking vehicles. 6.6.1: round the nearest one
    // ahead (the original's `swerve`; this port took the first in the list), keeping to the side it chose for
    // SWERVE_HOLD s (a car dead ahead flips its side as the gap closes), the shift eased in and out.
    this.swerveHold = Math.max(0, this.swerveHold - dt);
    let swerveWant = 0;
    if (this.mode !== 'box') {
      const reach = Math.max(6, Math.min(16, cSpeed * 0.9));
      let bestFwd = reach;
      let side = 0;
      for (let i = 0; i < otherCars.length; i++) {
        const o = otherCars[i];
        if (Math.abs(o.x - quarry.x) < 2.5 && Math.abs(o.z - quarry.z) < 2.5) continue;
        const odx = o.x - car.x, odz = o.z - car.z;
        const fwd = odx * cfx + odz * cfz;
        if (fwd <= 0.5 || fwd >= bestFwd) continue;
        const lat = odx * cfz - odz * cfx;
        if (Math.abs(lat) <= 2.3) {
          bestFwd = fwd;
          side = lat >= 0 ? -1 : 1;
        }
      }
      if (side !== 0) {
        if (this.swerveHold > 0 && this.swerveSide !== 0) side = this.swerveSide;
        else {
          this.swerveSide = side;
          this.swerveHold = SWERVE_HOLD;
        }
        swerveWant = side * 3.4;
      } else if (this.swerveHold <= 0) this.swerveSide = 0;
    }
    this.swerveShift += Math.max(-SWERVE_EASE * dt, Math.min(SWERVE_EASE * dt, swerveWant - this.swerveShift));
    aimX += cfz * this.swerveShift;
    aimZ -= cfx * this.swerveShift;

    // 6.6.1: going round in circles (more than a full turn in CIRCLE_WINDOW s within CIRCLE_SPAN m): back out and
    // find the road again.
    this.circTurn += Math.abs(car.yawRate) * dt;
    this.circT += dt;
    if (this.circT >= CIRCLE_WINDOW) {
      const circling = this.circTurn > Math.PI * 2 && Math.hypot(car.x - this.circX, car.z - this.circZ) < CIRCLE_SPAN;
      this.circT = 0;
      this.circTurn = 0;
      this.circX = car.x;
      this.circZ = car.z;
      if (circling) {
        this.reverseTimer = 1.1;
        this.reverseSign *= -1;
        this.reverseAttempts++;
        this.curEdge = null;
        this.nextEdge = null;
        this.routeRefresh = 0;
      }
    }

    // 4. Stuck unstick FSM (`STUCK_SECONDS = 0.9`, `REVERSE_SECONDS = 1.1`, `HOPELESS_ATTEMPTS = 6`)
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return { throttle: -0.85, steer: this.easeSteer(0.9 * this.reverseSign, dt), handbrake: false };
    }
    if (want >= 2 && cSpeed <= 1.2) {
      this.stuckTimer += dt;
      if (this.stuckTimer >= 0.9) {
        this.stuckTimer = 0;
        this.reverseTimer = 1.1;
        this.reverseSign *= -1;
        this.reverseAttempts++;
        return { throttle: -0.85, steer: this.easeSteer(0.9 * this.reverseSign, dt), handbrake: false };
      }
    } else {
      this.stuckTimer = 0;
      if (cSpeed > 5.0) this.reverseAttempts = 0;
    }

    const aimGap = Math.hypot(aimX - car.x, aimZ - car.z);
    const diff = wrapAngle(Math.atan2(aimX - car.x, aimZ - car.z) - car.heading);

    // Prevent Turning-Circle Orbit Trap: if aim point is inside turning radius (< 8.5m) & sharply sideways/behind (> 54°),
    // either park cleanly (box mode) or execute a crisp 3-point reverse pivot instead of orbiting in endless circles!
    if (aimGap < 8.5 && Math.abs(diff) > 0.95) {
      if (this.mode === 'box' && aimGap < 4.5) {
        return { throttle: vF > 0.4 ? -0.9 : 0, steer: this.easeSteer(0, dt), handbrake: true };
      }
      if (vF > 1.5) {
        // Brake hard first before pivoting
        return { throttle: -1.0, steer: this.easeSteer(Math.max(-1, Math.min(1, -diff * 2.3)), dt), handbrake: true };
      }
      this.reverseTimer = 0.65;
      this.reverseSign = diff >= 0 ? 1 : -1;
      return { throttle: -0.8, steer: this.easeSteer(0.85 * this.reverseSign, dt), handbrake: false };
    }

    if (Math.abs(diff) > 1.0 && vF > 14) want = Math.min(want, 8);
    // 6.6.1: never aim inside the turning circle. The radius that reaches the aim point from here, and the speed this
    // car turns that tight at (its yaw rate, its grip): faster than that it would orbit the point, so it slows.
    if (Math.abs(diff) > 0.2) {
      const spec = VEHICLE_SPECS[car.archetype];
      const need = aimGap / (2 * Math.sin(Math.min(Math.abs(diff), Math.PI / 2)));
      want = Math.min(want, Math.max(4, Math.min(need * spec.steerRate, Math.sqrt(spec.latAccel * need)) * 0.9));
    }
    let throttle = Math.max(-1, Math.min(1, (want - vF) * 0.45));
    if (vF < 0.6 && want > 0.5) throttle = Math.max(0.25, throttle);
    const steer = this.easeSteer(Math.max(-1, Math.min(1, -diff * 2.3)), dt);
    const handbrake = Math.abs(diff) > 1.4 && vF > 9;
    return { throttle, steer, handbrake };
  }

  /** The wheel moves toward `want` at PURSUIT_STEER_RATE per s at most (6.6.1: no lock-to-lock flicking). */
  private easeSteer(want: number, dt: number): number {
    this.steerOut += Math.max(-PURSUIT_STEER_RATE * dt, Math.min(PURSUIT_STEER_RATE * dt, want - this.steerOut));
    return this.steerOut;
  }
}

/** 6.6.1 pursuit steadiness: wheel rate (full lock to full lock in 0.33 s), swerve side hold, swerve ease, circling watch. */
const PURSUIT_STEER_RATE = 6;
const SWERVE_HOLD = 0.8;
const SWERVE_EASE = 9;
const CIRCLE_WINDOW = 8;
const CIRCLE_SPAN = 12;

/** Exact Curbside `BustMeter` (`src/systems/arrest.ts`). */
export class CurbsideBustMeter {
  progress = 0;

  step(opts: {
    dt: number;
    stars: number;
    inCar: boolean;
    playerSpeed: number;
    stunned: boolean;
    copCarTouching: boolean;
    nearestOfficerDist: number;
    slipperyRank: number;
  }): boolean {
    if (opts.stars <= 0) {
      this.progress = Math.max(0, this.progress - opts.dt * 1.6);
      return false;
    }
    const slowMult = 1 + opts.slipperyRank * 0.15;
    let fillSec = 0;
    if (!opts.inCar) {
      if (opts.nearestOfficerDist <= 1.3 && (opts.stunned || opts.playerSpeed < 2.8)) {
        fillSec = opts.stunned ? 0.5 : 1.0;
      }
    } else if (opts.playerSpeed < 1.0 && (opts.copCarTouching || opts.nearestOfficerDist <= 1.6)) {
      fillSec = 2.0;
    }

    if (fillSec > 0) {
      this.progress = Math.min(1, this.progress + opts.dt / (fillSec * slowMult));
      return this.progress >= 1;
    }
    this.progress = Math.max(0, this.progress - opts.dt * 1.2);
    return false;
  }

  reset(): void {
    this.progress = 0;
  }
}

export const UNITS_BY_STARS = [0, 1, 2, 4, 6, 7] as const;
export const TOP_BY_STARS = [0, 21, 25, 36, 38, 40] as const;
