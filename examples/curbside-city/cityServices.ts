/**
 * The town's services (v0.99.21): ambulances, fire engines, tow trucks and patrol cars answering what happens in the
 * street, by road (`TrafficSystem.dispatch`), with a crew that gets out and does the job. After the original's
 * `scenes/medics.ts`, `fireCrews.ts`, `tows.ts`, `patrol.ts` and `chases.ts` (its arrests).
 *
 * Each has a slot of its own, and one job leads to the next: a wreck burns until it is put out, then a tow truck takes
 * it; a car left standing in the road is towed as well; a mugging, a crash or shots bring a patrol car.
 */
import type { ParticleSystem } from '../../src/index';
import type { RoadGraph, SidewalkCrowdSim, SidewalkPed, TrafficAgent, TrafficSystem } from '../../src/kits/urban/index';
import type { Outfit as CharacterOutfit } from '../../src/kits/characters/index';
import type { ActiveCityScene, CityLifeStepDeps } from './livingCity';
import { ROOM_TO_PASS, pointAhead } from './laneTrack';
import { COP_OUTFIT_HEX } from './police';

/** A call-out that hasn't arrived by now is given up, s. A tow truck has no siren: it waits at the lights. */
const ENROUTE_SECONDS = 45;
const TOW_ENROUTE_SECONDS = 75;
/** How far past a car a tow truck pulls up, m (middle to middle); its hook, behind its middle; the towed car's middle behind that. */
const TOW_AHEAD = 7;
const HOOK_BACK = 3.2;
const TOW_BAR = 2.5;
/** What happens further off than this is nobody's business, m. */
const HEARD_WITHIN = 95;
/** A wreck burns this long after it went up unless somebody comes (`carDamage.ts`); past SMOKED it no longer smokes. */
const STILL_BURNING = 4;
const SMOKED = 26;
/** A car stood empty in the road this long is in the way, s. */
const ABANDONED_AFTER = 9;
const SCAN_EVERY = 1.6;
const HOSE_FROM = 5.5;
const HOSE_SECONDS = 6;
const REVIVE_SECONDS = 3.6;
/** A police call goes stale, s. */
const CALL_STALE = 30;

type Look = NonNullable<CharacterOutfit['look']>;
const LOOK: Look = { hair: 0, hat: 0, back: 0, pattern: 0 };
const MEDIC: CharacterOutfit = { shirt: 0xeef2f4, pants: 0x1f3a6b, shoes: 0x111827, hair: 0x261c15, skin: 0xe0ac84, accent: 0xef4444, look: { ...LOOK, back: 1 } };
const FIREFIGHTER: CharacterOutfit = { shirt: 0xc9a227, pants: 0x2a2a2c, shoes: 0x111111, hair: 0xb3161b, skin: 0xc98f66, accent: 0xf4f45a, look: { ...LOOK, hat: 1 } };
export const OFFICER: CharacterOutfit = { shirt: COP_OUTFIT_HEX.shirt, pants: COP_OUTFIT_HEX.pants, shoes: COP_OUTFIT_HEX.shoes, hair: COP_OUTFIT_HEX.hair, skin: 0xd9a074 };

/** A shop's security guard. */
export const GUARD: CharacterOutfit = { shirt: 0x15161a, pants: 0x15161a, shoes: 0x0b0b0d, hair: 0x15100d, skin: 0xa8714a };

/** Someone on foot in a scene heads for (x, z); returns how far off they still are, m. */
export function walkTo(p: SidewalkPed, x: number, z: number, speed: number, deps: CityLifeStepDeps, near = 0.4): number {
  const dx = x - p.x;
  const dz = z - p.z;
  const d = Math.hypot(dx, dz);
  if (d <= near) {
    p.vx = p.vz = p.speed = 0;
    return d;
  }
  const v = Math.min(speed, d / Math.max(deps.dt, 1e-3));
  const wasX = p.x;
  const wasZ = p.z;
  p.x += (dx / d) * v * deps.dt;
  p.z += (dz / d) * v * deps.dt;
  const clear = deps.collide?.(p.x, p.z);
  if (clear) {
    p.x = clear.x;
    p.z = clear.z;
  }
  p.vx = (p.x - wasX) / Math.max(deps.dt, 1e-3);
  p.vz = (p.z - wasZ) / Math.max(deps.dt, 1e-3);
  p.speed = Math.hypot(p.vx, p.vz);
  p.yaw = Math.atan2(dx, dz);
  return d;
}

const face = (p: SidewalkPed, at: { x: number; z: number }): void => {
  p.vx = p.vz = p.speed = 0;
  p.yaw = Math.atan2(at.x - p.x, at.z - p.z);
};

/** Beside `car`, `out` m from its middle on the side nearer `to`. */
function doorOf(car: TrafficAgent, to: { x: number; z: number }, out = 1.8, back = 0): { x: number; z: number } {
  const right = -Math.cos(car.yaw) * (to.x - car.x) + Math.sin(car.yaw) * (to.z - car.z) >= 0 ? 1 : -1;
  return {
    x: car.x - Math.cos(car.yaw) * out * right - Math.sin(car.yaw) * back,
    z: car.z + Math.sin(car.yaw) * out * right - Math.cos(car.yaw) * back,
  };
}

export class CityServices {
  private scanIn = 1.5;
  /** Seconds each car has stood empty in the road. */
  private readonly emptyFor = new Map<number, number>();
  /** Wrecks that have been put out: the tow truck's now. */
  private readonly doused = new Set<number>();
  private call: { x: number; z: number; age: number } | null = null;

  constructor(
    private readonly scenes: ActiveCityScene[],
    private readonly borrowPed: (crowd: SidewalkCrowdSim, x: number, z: number) => SidewalkPed | null,
    private readonly rand: () => number,
  ) {}

  /** Someone rang the police about (x, z): shots, a fight. The latest call stands. */
  report(x: number, z: number): void {
    this.call = { x, z, age: 0 };
  }

  has(kind: ActiveCityScene['kind']): boolean {
    return this.scenes.some((s) => s.kind === kind);
  }

  /** Look for work for whoever is free. */
  scan(deps: CityLifeStepDeps): void {
    if (this.call && (this.call.age += deps.dt) > CALL_STALE) this.call = null;
    this.scanIn -= deps.dt;
    if (this.scanIn > 0) return;
    this.scanIn = SCAN_EVERY;
    const { traffic, playerX, playerZ } = deps;
    for (const a of traffic.agents) {
      if (!a.wrecked) this.doused.delete(a.id);
      const empty = !a.occupied && !a.parked && !a.wrecked && !a.away && !a.sceneLocked && !a.damage.burning && Math.abs(a.speed) < 0.4;
      if (empty) this.emptyFor.set(a.id, (this.emptyFor.get(a.id) ?? 0) + SCAN_EVERY);
      else this.emptyFor.delete(a.id);
    }
    const near = (o: { x: number; z: number }) => Math.hypot(o.x - playerX, o.z - playerZ) < HEARD_WITHIN;
    if (!this.has('medics')) this.sendMedics(deps, near);
    if (!this.has('fire_call')) this.sendFire(deps, near);
    if (!this.has('tow')) this.sendTow(deps, near);
    if (!this.has('patrol') && !this.has('chase') && !(deps.wanted ?? 0)) this.sendPatrol(deps, near);
  }

  private push(kind: ActiveCityScene['kind'], title: string, at: { x: number; z: number }, car: TrafficAgent, timer: number, more: Partial<ActiveCityScene>, simTime: number): void {
    this.scenes.push({
      id: `${kind}-${Math.floor(simTime * 10)}`, kind, title, x: at.x, z: at.z, timer, phase: 'enroute', reward: 0,
      carIds: [car.id], pedIds: [], stage: 0, clock: 0, ...more,
    });
  }

  /** Can someone walk from the road by (x, z) to it? Asked before anybody is sent. */
  private reachable(graph: RoadGraph, x: number, z: number, deps: CityLifeStepDeps, maxOff: number): boolean {
    const lane = graph.nearestLane(x, z, maxOff);
    if (!lane) return false;
    const stop = graph.lanePosition(lane.edge, lane.t);
    return deps.clearWalk?.(stop.x, stop.z, x, z) ?? true;
  }

  private sendMedics(deps: CityLifeStepDeps, near: (o: { x: number; z: number }) => boolean): void {
    const patient = deps.crowd.pedestrians.find((p) => p.mode === 'down' && p.injured && !p.sceneLocked && !p.gangId && near(p) && this.reachable(deps.graph, p.x, p.z, deps, 20));
    if (!patient) return;
    const amb = deps.traffic.dispatch('ambulance', patient.x, patient.z, { fromX: deps.playerX, fromZ: deps.playerZ, emergency: true, maxOff: 20 });
    if (amb) this.push('medics', 'AMBULANCE CALLOUT', patient, amb, ENROUTE_SECONDS, { targetPatientId: patient.id }, deps.simTime);
  }

  private sendFire(deps: CityLifeStepDeps, near: (o: { x: number; z: number }) => boolean): void {
    const wreck = deps.traffic.agents.find((a) => a.wrecked && !a.away && !a.sceneLocked && a.wreckAge < 20 && !this.doused.has(a.id) && near(a));
    if (!wreck) return;
    const truck = deps.traffic.dispatch('firetruck', wreck.x, wreck.z, { fromX: deps.playerX, fromZ: deps.playerZ, short: 10, maxOff: 14, emergency: true });
    if (!truck) return;
    wreck.sceneLocked = true;
    this.push('fire_call', 'FIRE CREW', wreck, truck, ENROUTE_SECONDS, { targetWreckId: wreck.id }, deps.simTime);
  }

  private sendTow(deps: CityLifeStepDeps, near: (o: { x: number; z: number }) => boolean): void {
    const wanted = (a: TrafficAgent) => !a.away && !a.sceneLocked && !a.home && near(a) &&
      (a.wrecked ? this.doused.has(a.id) || a.wreckAge > 12 : (this.emptyFor.get(a.id) ?? 0) > ABANDONED_AFTER);
    for (const car of deps.traffic.agents) {
      if (!wanted(car)) continue;
      // In past it. One off the road, or on a bend, is no bother to get past: straight to the place in front of it.
      const lane = deps.graph.nearestLane(car.x, car.z, 9);
      const past = lane && (lane.edge.length < ROOM_TO_PASS || Math.abs(lane.side) > 4.4) ? pointAhead(deps.graph, lane.edge, lane.t, TOW_AHEAD) ?? pointAhead(deps.graph, lane.edge, lane.t, 0) : null;
      const from = { fromX: deps.playerX, fromZ: deps.playerZ, maxOff: 5 };
      const truck = past ? deps.traffic.dispatch('tow_truck', past.x, past.z, from) : deps.traffic.dispatch('tow_truck', car.x, car.z, { ...from, short: -TOW_AHEAD });
      if (!truck) continue;
      truck.hazards = true;
      car.sceneLocked = true;
      this.push('tow', 'TOW TRUCK RECOVERY', car, truck, TOW_ENROUTE_SECONDS, { targetWreckId: car.id }, deps.simTime);
      return;
    }
  }

  private sendPatrol(deps: CityLifeStepDeps, near: (o: { x: number; z: number }) => boolean): void {
    const about = this.scenes.find((s) => (s.kind === 'mugging' || s.kind === 'shoplifter' || s.kind === 'breakdown' || s.row?.stage === 'words' || s.row?.stage === 'blows') && !s.attended && near(s));
    const at = about ?? (this.call && near(this.call) ? this.call : null);
    if (!at) return;
    const car = deps.traffic.dispatch('police', at.x, at.z, { fromX: deps.playerX, fromZ: deps.playerZ, short: 8, maxOff: 18, minR: 45, emergency: true });
    if (about) about.attended = true;
    else this.call = null;
    if (car) this.push('patrol', 'POLICE ATTENDING', at, car, ENROUTE_SECONDS, { aboutId: about?.id }, deps.simTime);
  }

  /** Someone of the crew out of `car`, on the side of `to`; null when nobody is free. */
  getOut(sc: ActiveCityScene, car: TrafficAgent, to: { x: number; z: number }, outfit: CharacterOutfit | null, deps: CityLifeStepDeps, back = 0): SidewalkPed | null {
    const p = this.borrowPed(deps.crowd, deps.playerX, deps.playerZ);
    if (!p) return null;
    const door = doorOf(car, to, (car.sim.body?.halfWidth ?? 1) + 0.7, back);
    p.x = door.x;
    p.z = door.z;
    p.vx = p.vz = 0;
    sc.pedIds.push(p.id);
    if (outfit) deps.pedModels[p.id]?.setOutfit(outfit);
    return p;
  }

  /** `p` is aboard: off the street, back somewhere out of sight as whoever they were. */
  aboard(sc: ActiveCityScene, p: SidewalkPed, deps: CityLifeStepDeps): void {
    sc.pedIds = sc.pedIds.filter((id) => id !== p.id);
    deps.crowd.recycleFarFrom(p, deps.playerX + 95, deps.playerZ + 95, deps.restorePedLook);
  }

  /** Everyone of the scene walks to `car` and gets in; true once they all have. */
  private allAboard(sc: ActiveCityScene, car: TrafficAgent, deps: CityLifeStepDeps, speed = 2.4): boolean {
    for (const id of [...sc.pedIds]) {
      const p = deps.crowd.pedestrians[id];
      if (!p || p.mode === 'down') continue;
      p.cower = 0;
      const door = doorOf(car, p, (car.sim.body?.halfWidth ?? 1) + 0.6);
      if (walkTo(p, door.x, door.z, speed, deps, 0.5) <= 0.5) this.aboard(sc, p, deps);
    }
    return sc.pedIds.every((id) => deps.crowd.pedestrians[id]?.mode === 'down');
  }

  /** Step one of the services' scenes. A scene that is over has its timer at 0. */
  step(sc: ActiveCityScene, deps: CityLifeStepDeps): void {
    const car = deps.traffic.agents[sc.carIds[0]];
    // Taken, wrecked or sent off its call: nobody is coming.
    if (!car || car.wrecked || (sc.phase !== 'depart' && !car.call)) {
      sc.timer = 0;
      return;
    }
    if (sc.kind === 'medics') this.stepMedics(sc, car, deps);
    else if (sc.kind === 'fire_call') this.stepFire(sc, car, deps);
    else if (sc.kind === 'tow') this.stepTow(sc, car, deps);
    else this.stepPatrol(sc, car, deps);
  }

  /** The job is done: away with its lights on (`siren`) or off. */
  private leave(sc: ActiveCityScene, car: TrafficAgent, deps: CityLifeStepDeps, siren: boolean): void {
    deps.traffic.endCall(car);
    car.emergency = siren;
    if (siren) car.maxSpeed = Math.max(car.maxSpeed, 15);
    sc.phase = 'depart';
    sc.stage = 9;
    sc.timer = siren ? 25 : 1;
  }

  private stepMedics(sc: ActiveCityScene, amb: TrafficAgent, deps: CityLifeStepDeps): void {
    if (sc.stage === 9) return;
    const patient = deps.crowd.pedestrians[sc.targetPatientId ?? -1];
    if (!patient) {
      sc.timer = 0;
      return;
    }
    // They lie where they are until the crew is with them.
    if (patient.mode === 'down') patient.timer = Math.max(patient.timer, 3);
    else if (sc.phase !== 'depart') {
      sc.timer = 0;
      return;
    }
    if (sc.phase === 'enroute') {
      if (!amb.call!.onScene) return;
      if (!this.getOut(sc, amb, patient, MEDIC, deps)) {
        sc.timer = 0;
        return;
      }
      this.getOut(sc, amb, patient, { ...MEDIC, skin: 0x8a5a3c, hair: 0x15100d }, deps, 1.6);
      sc.phase = 'onsite';
      sc.timer = 26;
      return;
    }
    const crew = sc.pedIds.filter((id) => id !== patient.id).map((id) => deps.crowd.pedestrians[id]);
    if (sc.phase === 'onsite') {
      let there = 0;
      crew.forEach((m, k) => {
        const side = amb.yaw + (k === 0 ? 0 : Math.PI);
        if (walkTo(m, patient.x + Math.sin(side) * 0.9, patient.z + Math.cos(side) * 0.9, 3.2, deps) > 0.5) return;
        face(m, patient);
        m.cower = 0.6;
        there++;
      });
      if (there > 0) sc.clock = (sc.clock ?? 0) + deps.dt;
      if ((sc.clock ?? 0) < REVIVE_SECONDS) return;
      // On their feet, and walked to the ambulance between the two of them.
      patient.injured = patient.ko = false;
      patient.hp = 100;
      patient.mode = 'walk';
      patient.timer = 0;
      patient.sceneLocked = true;
      sc.pedIds.push(patient.id);
      sc.phase = 'depart';
      sc.timer = 20;
      return;
    }
    const door = doorOf(amb, patient, 1.7);
    if (sc.pedIds.includes(patient.id)) {
      const left = walkTo(patient, door.x, door.z, 1.1, deps, 0.5);
      crew.forEach((m, k) => {
        m.cower = 0;
        const s = k === 0 ? 0.65 : -0.65;
        walkTo(m, patient.x + Math.cos(patient.yaw) * s, patient.z - Math.sin(patient.yaw) * s, 2.4, deps, 0.15);
        m.yaw = patient.yaw;
      });
      if (left <= 0.5) this.aboard(sc, patient, deps);
    } else if (this.allAboard(sc, amb, deps)) this.leave(sc, amb, deps, true);
  }

  private stepFire(sc: ActiveCityScene, truck: TrafficAgent, deps: CityLifeStepDeps): void {
    if (sc.stage === 9) return;
    const wreck = deps.traffic.agents[sc.targetWreckId ?? -1];
    if (!wreck?.wrecked) {
      if (sc.phase !== 'depart') sc.phase = 'depart';
    } else if (sc.phase !== 'depart' && (sc.clock ?? 0) === 0) wreck.wreckAge = Math.min(wreck.wreckAge, STILL_BURNING);
    if (sc.phase === 'enroute') {
      if (!truck.call!.onScene) return;
      if (!this.getOut(sc, truck, wreck, FIREFIGHTER, deps)) {
        sc.timer = 0;
        return;
      }
      this.getOut(sc, truck, wreck, { ...FIREFIGHTER, skin: 0x7a4a30 }, deps, 1.8);
      sc.phase = 'onsite';
      sc.timer = 24;
      return;
    }
    if (sc.phase === 'onsite') {
      const back = Math.atan2(truck.x - wreck.x, truck.z - wreck.z);
      sc.pedIds.forEach((id, k) => {
        const p = deps.crowd.pedestrians[id];
        if (p.mode === 'down') return;
        const at = back + (k === 0 ? 0.32 : -0.32);
        if (walkTo(p, wreck.x + Math.sin(at) * HOSE_FROM, wreck.z + Math.cos(at) * HOSE_FROM, 3, deps) > 0.5) return;
        face(p, wreck);
        sc.clock = (sc.clock ?? 0) + deps.dt / 2;
        this.hose(p, wreck, deps);
      });
      const done = Math.min(1, (sc.clock ?? 0) / HOSE_SECONDS);
      // Flames, then smoke, then only a burnt-out car.
      if (done > 0) wreck.wreckAge = Math.max(wreck.wreckAge, STILL_BURNING + (SMOKED - STILL_BURNING) * done);
      if (done < 1) return;
      this.doused.add(wreck.id);
      wreck.sceneLocked = false;
      // No longer this crew's: the tow truck may have it before they have packed up.
      sc.targetWreckId = undefined;
      sc.phase = 'depart';
      sc.timer = 14;
      return;
    }
    if (this.allAboard(sc, truck, deps)) this.leave(sc, truck, deps, false);
  }

  private hose(p: SidewalkPed, at: { x: number; z: number }, deps: CityLifeStepDeps): void {
    const particles: ParticleSystem = deps.particles;
    const ux = Math.sin(p.yaw);
    const uz = Math.cos(p.yaw);
    const v = Math.hypot(at.x - p.x, at.z - p.z) * 1.9;
    particles.emit({
      x: p.x + ux * 0.6, y: deps.surfaceY(p.x, p.z) + 1.15, z: p.z + uz * 0.6,
      vx: ux * v + (this.rand() - 0.5) * 1.1, vy: 1.8 + (this.rand() - 0.5) * 0.6, vz: uz * v + (this.rand() - 0.5) * 1.1,
      sizeStart: 0.2, sizeEnd: 0.8, life: 0.55, colorStart: 0xe0f2fe, colorEnd: 0x9cc7dd, additive: true,
    });
  }

  private stepTow(sc: ActiveCityScene, truck: TrafficAgent, deps: CityLifeStepDeps): void {
    const { traffic, playerX, playerZ, dt } = deps;
    const car = traffic.agents[sc.targetWreckId ?? -1];
    if (!car || car.away || (!car.wrecked && car.occupied)) {
      sc.timer = 0;
      return;
    }
    if (sc.phase === 'enroute') {
      if (!truck.call!.onScene) return;
      sc.phase = 'onsite';
      sc.timer = 4;
    } else if (sc.phase === 'onsite') {
      // Winched round behind the truck, tail first or nose first, whichever is nearer.
      this.trail(truck, car, 1 - Math.exp(-dt * 2.2), dt);
      if (sc.timer >= 1) return;
      traffic.endCall(truck);
      truck.hazards = true;
      truck.maxSpeed = 8.5;
      sc.phase = 'depart';
      sc.timer = 45;
    } else {
      if (truck.loose || truck.parked) {
        sc.timer = 0;
        return;
      }
      this.trail(truck, car, 1, dt);
      sc.x = truck.x;
      sc.z = truck.z;
      // Gone once it is well away, and what it tows with it.
      const off = Math.hypot(truck.x - playerX, truck.z - playerZ);
      if (off <= HEARD_WITHIN && sc.timer >= 1) return;
      car.sceneLocked = false;
      car.offRoad = false;
      if (off > 60) {
        car.wrecked = false;
        traffic.recycleAgentNear(car, playerX, playerZ, 78, 136);
      }
      sc.timer = 0;
    }
  }

  /** Swing `car` toward its place on `truck`'s hook by share `k` (1: it is on it), trailing the way it is pulled. */
  private trail(truck: TrafficAgent, car: TrafficAgent, k: number, dt: number): void {
    const hx = truck.x - Math.sin(truck.yaw) * HOOK_BACK;
    const hz = truck.z - Math.cos(truck.yaw) * HOOK_BACK;
    const dx = hx - car.x, dz = hz - car.z;
    const pull = Math.hypot(dx, dz) > 0.3 ? Math.atan2(dx, dz) : truck.yaw;
    car.x += (hx - Math.sin(pull) * TOW_BAR - car.x) * k;
    car.z += (hz - Math.cos(pull) * TOW_BAR - car.z) * k;
    // Whichever end is nearer goes on the hook.
    let turn = Math.atan2(Math.sin(pull - car.yaw), Math.cos(pull - car.yaw));
    if (Math.abs(turn) > Math.PI / 2) turn -= Math.sign(turn) * Math.PI;
    car.yaw += turn * Math.min(1, dt * 5);
    car.speed = truck.speed;
    car.offRoad = false;
  }

  private stepPatrol(sc: ActiveCityScene, car: TrafficAgent, deps: CityLifeStepDeps): void {
    if (sc.stage === 9) return;
    const about = sc.aboutId ? this.scenes.find((s) => s.id === sc.aboutId) : undefined;
    // What they were called to waits for them.
    if (about) about.timer = Math.max(about.timer, 2);
    if (sc.phase === 'enroute') {
      if (about) {
        // A mugger runs: the car goes after them.
        sc.clock = (sc.clock ?? 0) + deps.dt;
        if (sc.clock > 2 && Math.hypot(about.x - car.call!.x, about.z - car.call!.z) > 9 && deps.traffic.redirect(car, about.x, about.z, 4)) sc.clock = 0;
        sc.x = about.x;
        sc.z = about.z;
      }
      // Near enough to go on foot, and stopped (behind the queue it made).
      if (!car.call!.onScene) return;
      if (!this.getOut(sc, car, sc, OFFICER, deps)) {
        sc.timer = 0;
        return;
      }
      sc.phase = 'onsite';
      sc.timer = 40;
      sc.clock = 0;
      return;
    }
    const officer = deps.crowd.pedestrians[sc.pedIds[0]];
    if (sc.phase === 'depart' || !officer || officer.mode === 'down') {
      if (!officer || officer.mode === 'down' || this.allAboard(sc, car, deps)) this.leave(sc, car, deps, false);
      return;
    }
    // Somebody to arrest: the mugger they came for, run down on foot.
    if (sc.stage === 0 && (about?.kind === 'mugging' || about?.kind === 'shoplifter')) {
      const mugger = deps.crowd.pedestrians[about.pedIds[0]];
      sc.x = mugger.x;
      sc.z = mugger.z;
      if (walkTo(officer, mugger.x, mugger.z, 5.6, deps, 1.1) > 1.2 || mugger.mode === 'down') return;
      about.pedIds = about.pedIds.slice(1);
      about.timer = 0;
      const victim = deps.crowd.pedestrians[about.pedIds[0]];
      if (victim) deps.pedModels[victim.id]?.hail(0.6);
      sc.pedIds.push(mugger.id);
      mugger.suspect = false;
      sc.stage = 1;
      sc.clock = 0;
      sc.timer = 60;
      // The driver brings the car up to them.
      if (Math.hypot(car.x - mugger.x, car.z - mugger.z) > 14) deps.traffic.redirect(car, mugger.x, mugger.z);
    } else if (sc.stage === 1) {
      if (this.arrest(sc, officer, deps.crowd.pedestrians[sc.pedIds[1]], car, deps)) this.leave(sc, car, deps, false);
    } else {
      // A crash or shots: over to it, a word or a look round, and back.
      sc.clock = (sc.clock ?? 0) + (walkTo(officer, sc.x, sc.z, 2.2, deps, 1.9) <= 2 || (sc.clock ?? 0) > 0 ? deps.dt : 0);
      if ((sc.clock ?? 0) > 0) {
        officer.speed = 0;
        if (about) face(officer, about);
        else officer.yaw += Math.sin(deps.simTime * 0.9) * deps.dt * 1.1;
      }
      if ((sc.clock ?? 0) > 8 || sc.timer < 15) {
        if (about && !about.row) about.timer = 0;
        sc.phase = 'depart';
        sc.timer = 14;
      }
    }
  }

  /** `officer` takes `suspect` in: hands up, cuffed, walked to `car` and driven off. True once both are aboard. */
  arrest(sc: ActiveCityScene, officer: SidewalkPed, suspect: SidewalkPed | undefined, car: TrafficAgent, deps: CityLifeStepDeps): boolean {
    if (!suspect || !sc.pedIds.includes(suspect.id)) return this.allAboard(sc, car, deps);
    if (officer.mode === 'down') return true;
    if (suspect.mode !== 'down') suspect.mode = 'walk';
    if ((sc.clock ?? 0) < 2) {
      suspect.vx = suspect.vz = suspect.speed = 0;
      suspect.cower = 0.5;
      if (walkTo(officer, suspect.x, suspect.z, 3, deps, 1) <= 1.05) {
        face(officer, suspect);
        sc.clock = (sc.clock ?? 0) + deps.dt;
      }
      return false;
    }
    if (suspect.mode === 'down') return true;
    if (car.call && !car.call.follow && !car.call.onScene && Math.hypot(car.x - suspect.x, car.z - suspect.z) > 9) {
      // Waiting for the car.
      suspect.cower = 0.5;
      return false;
    }
    suspect.cower = 0;
    const door = doorOf(car, suspect, (car.sim.body?.halfWidth ?? 1) + 0.6, 0.6);
    const left = walkTo(suspect, door.x, door.z, 1.6, deps, 0.5);
    walkTo(officer, suspect.x - Math.sin(suspect.yaw) * 0.8, suspect.z - Math.cos(suspect.yaw) * 0.8, 2.4, deps, 0.15);
    officer.yaw = suspect.yaw;
    if (left <= 0.5) this.aboard(sc, suspect, deps);
    return false;
  }

  /** An officer out of `car`, and the driver of `stopped` out with their hands up. */
  pullOver(sc: ActiveCityScene, car: TrafficAgent, stopped: TrafficAgent, deps: CityLifeStepDeps): boolean {
    const officer = this.getOut(sc, car, stopped, OFFICER, deps);
    if (!officer) return false;
    const driver = this.getOut(sc, stopped, officer, null, deps);
    if (driver) deps.restorePedLook(driver);
    sc.clock = 0;
    return driver !== null;
  }
}
