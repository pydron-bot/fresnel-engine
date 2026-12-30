/**
 * `traffic/`: who else is on Interstate 44 tonight. The engine's `HighwayTraffic` on the real road, the player among
 * them, what happens when they touch, and everybody as a `VehicleState` for lamps and sound.
 */
import * as THREE from 'three/webgpu';
import { HighwayRole, HighwayTraffic, type HighwayRoad } from '../../../src/ai/highway';
import type { MainWayId, RouteService, Vec3d, VehicleState } from '../contract';
import { BODY, DRIVABLE, type RoadDriver } from '../driving/index';
import { FLEET_BY_ID, getTrafficLampSpec, VEHICLE_FLEET_SPECS, type TrafficBlueprint } from '../vehicles/trafficFleet';
import { TRAFFIC_KINDS, TRAFFIC_MASS, TRAFFIC_MODELS } from './kinds';
import { SignalLamps } from './lamps';
import { roadTable } from './road';

export { roadTable, TRAFFIC_KINDS, TRAFFIC_MODELS };

/** One vehicle as `light/trafficLights.ts` keeps it. */
export interface LitCar {
  way: 'wb' | 'eb';
  s: number;
  offset: number;
  speed: number;
  specIdx: number;
  spec: TrafficBlueprint;
  /** The camera is inside it: its lamps are left out too. */
  hidden?: boolean;
}

export interface NightTrafficOptions {
  readonly seed?: number;
  readonly most?: number;
  /** Exits with ramps that are really there. */
  readonly exits?: readonly string[];
}

const WAYS: readonly MainWayId[] = ['wb', 'eb'];
const LAMPS_TO = 900;

export class NightTraffic {
  readonly sim: HighwayTraffic;
  readonly roads: readonly HighwayRoad[];
  readonly lamps: SignalLamps;
  /** Everybody there is, for sound and lamps. Only the first {@link count} are on the road. */
  readonly vehicles: VehicleState[] = [];
  count = 0;
  /** Longest update so far, ms (filling an empty road aside). */
  worstMs = 0;
  private lastX = -1e9;
  private lastRoad = -1;
  private time = 0;
  private readonly specOf: number[];

  constructor(private readonly route: RouteService, opts: NightTrafficOptions = {}) {
    const seed = opts.seed ?? 44;
    const most = opts.most ?? 150;
    this.roads = WAYS.map((w) => roadTable(route, w, { seed, exits: opts.exits }));
    this.sim = new HighwayTraffic({
      roads: this.roads,
      kinds: TRAFFIC_KINDS,
      seed,
      most,
    });
    this.lamps = new SignalLamps(most);
    this.specOf = TRAFFIC_MODELS.map((id) => VEHICLE_FLEET_SPECS.findIndex((s) => s.id === id));
    for (let i = 0; i < most; i++) {
      this.vehicles.push({
        id: i + 1, model: 'sedan', place: { way: 'wb', s: 0, offset: 0 }, speed: 0, steer: 0, trailerAngle: 0, lean: 0, horn: 0,
        lights: { low: true, high: false, brake: false, left: false, right: false, hazard: false },
      });
    }
  }

  /** Hands our vehicles to the lamps and bodies of `light/`: its own stand-ins go. */
  drawWith(lights: { readonly vehicleCount: number }): void {
    this.lit = (lights as unknown as { cars: LitCar[] }).cars;
    this.lit.length = 0;
    const spec = VEHICLE_FLEET_SPECS[0];
    for (let i = 0; i < this.sim.most; i++) this.lit.push({ way: 'wb', s: 0, offset: 0, speed: 0, specIdx: 0, spec });
  }
  private lit: LitCar[] = [];

  private place(driver: RoadDriver, parked: boolean): void {
    const p = this.sim.player;
    const b = BODY[driver.model];
    p.road = driver.way === 'wb' ? 0 : 1;
    p.length = b.nose + b.tail;
    p.width = b.half * 2;
    p.x = (driver.way === 'wb' ? driver.s : this.route.length - driver.s) + (b.nose - b.tail) / 2;
    // Off at the pumps: nobody on the road minds.
    p.y = parked ? 200 : driver.pose.offset;
    p.speed = parked ? 0 : Math.max(0, driver.car.forward);
    p.signal = parked ? 0 : driver.signal;
  }

  update(dt: number, driver: RoadDriver, wet: number, parked: boolean): void {
    const from = performance.now();
    this.time += dt;
    const { sim } = this;
    driver.lanes = this.roads[driver.way === 'wb' ? 0 : 1];
    this.place(driver, parked);
    const p = sim.player;
    sim.wet = wet;
    const fresh = p.road !== this.lastRoad || Math.abs(p.x - this.lastX) > 150;
    if (fresh) sim.fill();
    this.lastRoad = p.road;
    this.lastX = p.x;
    sim.update(dt);
    if (!parked) this.contact(driver);
    const lead = parked ? -1 : sim.playerLead();
    driver.ahead = lead < 0 ? null : { gap: sim.gapTo(lead), speed: sim.v[lead] };
    this.write();
    const ms = performance.now() - from;
    if (!fresh && ms > this.worstMs) this.worstMs = ms;
  }

  /** Nobody drives through anybody: the player is stopped by what it hits, and the other pulls over. */
  private contact(driver: RoadDriver): void {
    const { sim } = this;
    for (let tries = 0; tries < 8; tries++) {
      const i = sim.touching();
      if (i < 0) return;
      const k = TRAFFIC_KINDS[sim.kind[i]];
      const p = sim.player;
      if (driver.phase === 'shoulder' && driver.car.forward < 0.5) {
        // Put back where somebody stands already: a little farther back, then.
        driver.s -= driver.dir * (k.length + 6);
        this.place(driver, false);
        continue;
      }
      const dx = sim.drawnX(i) - p.x;
      const dy = sim.y[i] - p.y;
      const inX = (k.length + p.length) / 2 - Math.abs(dx);
      const inY = (k.width + p.width) / 2 - Math.abs(dy);
      const mine = DRIVABLE[driver.model].mass + (DRIVABLE[driver.model].trailer?.mass ?? 0);
      const share = TRAFFIC_MASS[sim.kind[i]] / (mine + TRAFFIC_MASS[sim.kind[i]]);
      const { car, pose } = driver;
      if (inX / 2.2 < inY) {
        const closing = (car.forward - sim.v[i]) * Math.sign(dx || 1);
        driver.s -= driver.dir * Math.sign(dx || 1) * (inX + 0.05);
        if (closing > 0) {
          const change = 1.12 * closing * Math.sign(dx || 1);
          driver.strike(-change * share, 0, closing > 3 ? (dy > 0 ? -0.3 : 0.3) : 0);
          sim.hit(i, change * (1 - share));
        }
      } else {
        const side = Math.sign(dy || 1);
        pose.offset -= side * (inY + 0.03);
        const into = (car.forward * Math.sin(pose.angle) + car.sideways * Math.cos(pose.angle)) * side;
        if (into > 0) {
          pose.angle *= 0.4;
          driver.strike(-Math.min(3, into * 0.8), -side * into * 1.2 * share);
          if (into > 0.6) sim.hit(i, -0.5);
        }
      }
      this.place(driver, false);
    }
  }

  private write(): void {
    const { sim } = this;
    let n = 0;
    for (let i = 0; i < sim.most; i++) {
      const role = sim.role[i];
      if (role === HighwayRole.Free) continue;
      const v = this.vehicles[n++];
      const way = WAYS[sim.road[i]];
      const x = sim.drawnX(i);
      const place = v.place as { way: MainWayId; s: number; offset: number; lane?: number };
      place.way = way;
      place.s = way === 'wb' ? x : this.route.length - x;
      place.offset = way === 'wb' ? sim.y[i] : -sim.y[i];
      (v as { id: number }).id = i + 1 + 1000 * (sim.generation[i] % 1000);
      (v as { model: string }).model = TRAFFIC_MODELS[sim.kind[i]];
      v.speed = sim.v[i];
      v.horn = sim.horn[i] > 0 ? 1 : 0;
      const l = v.lights;
      const stands = role === HighwayRole.Broken || role === HighwayRole.Hurt;
      l.low = role !== HighwayRole.Patrol;
      l.high = sim.high[i] === 1;
      l.brake = sim.brake[i] === 1 && role === HighwayRole.Driving;
      l.left = sim.signal[i] < 0;
      l.right = sim.signal[i] > 0;
      l.hazard = stands;
      v.throttle = Math.max(0, Math.min(1, 0.35 + sim.a[i]));
    }
    this.count = n;
  }

  /** Everybody within sight, for `light/` to draw, and their lamps on top. `playerS` is the station it draws round. */
  draw(origin: Vec3d, playerS: number, camera: THREE.Camera): void {
    const { lamps, lit, vehicles } = this;
    lamps.begin(camera.quaternion);
    const blink = this.time % 0.72 < 0.4;
    for (let n = 0; n < lit.length; n++) {
      const c = lit[n];
      const v = vehicles[n];
      const d = v.place.s - playerS;
      if (n >= this.count || d < -1780 || d > 2180) {
        // Out of its sight: parked just beyond what it draws.
        c.s = playerS + 2300;
        continue;
      }
      const kind = TRAFFIC_MODELS.indexOf(v.model);
      c.way = v.place.way as MainWayId;
      c.s = v.place.s;
      c.offset = v.place.offset;
      c.specIdx = this.specOf[kind];
      c.spec = VEHICLE_FLEET_SPECS[c.specIdx];
      const l = v.lights;
      if (c.hidden || Math.abs(d) > LAMPS_TO || !(l.brake || l.high || ((l.left || l.right || l.hazard) && blink))) continue;
      const f = this.route.sample(v.place);
      const x = f.position[0] - origin[0];
      const y = f.position[1] - origin[1];
      const z = f.position[2] - origin[2];
      const b = FLEET_BY_ID.get(v.model)!;
      const spec = getTrafficLampSpec(b);
      const far = Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z);
      const size = Math.min(2.8, 0.42 + far * 0.0034);
      const one = b.width < 1;
      const toWorld = (lx: number, ly: number, lz: number): [number, number, number] => [
        // Generator frame: +X left (-right), +Y up, +Z forward
        x - f.right[0] * lx + f.forward[0] * lz,
        y + ly - f.right[1] * lx + f.forward[1] * lz,
        z - f.right[2] * lx + f.forward[2] * lz,
      ];
      // A lamp shines one way: only those that face the camera.
      const behind = f.forward[0] * (camera.position.x - x) + f.forward[2] * (camera.position.z - z) < 0;
      const refY = behind ? (spec.tailLamps[0]?.[1] ?? b.tailY) : (spec.headLamps[0]?.[1] ?? b.headY);
      const refZ = behind ? (spec.tailLamps[0]?.[2] ?? -b.length * 0.5) : (spec.headLamps[0]?.[2] ?? b.length * 0.5);
      if (l.brake && behind) {
        for (const [lx, ly, lz] of spec.tailLamps) {
          const [wx, wy, wz] = toWorld(lx, ly, lz - 0.08);
          lamps.add('red', wx, wy, wz, size * 1.15);
        }
        if (!one && b.length < 7) {
          const [wx, wy, wz] = toWorld(0, b.height * 0.90, refZ + 0.12);
          lamps.add('red', wx, wy, wz, size * 0.7);
        }
      }
      if (l.high && !behind) {
        for (const [lx, ly, lz] of spec.headLamps) {
          const [wx, wy, wz] = toWorld(lx, ly, lz + 0.08);
          lamps.add('white', wx, wy, wz, size * 1.5);
        }
      }
      if (blink) {
        if (l.left || l.hazard) {
          const [wx, wy, wz] = toWorld(one ? 0.25 : b.width * 0.46, refY, refZ);
          lamps.add('amber', wx, wy, wz, size * 0.95);
        }
        if (l.right || l.hazard) {
          const [wx, wy, wz] = toWorld(one ? -0.25 : -b.width * 0.46, refY, refZ);
          lamps.add('amber', wx, wy, wz, size * 0.95);
        }
      }
    }
    lamps.end();
  }

  dispose(): void {
    this.lamps.dispose();
  }
}
