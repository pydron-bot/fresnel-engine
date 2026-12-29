/**
 * The boats in the game (`CurbsideBoats`): the harbour's fleet with its pictures, its traffic, and the player at a
 * helm. To the rest of the game somebody at the helm is on foot, only that the boat says where they are, so health,
 * police and saves need to know nothing of it.
 */
import * as THREE from 'three/webgpu';
import { attribute, uniform } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { SeaLamp } from '../../src/webgpu/water/stormSea';
import { BOAT_SPECS, BoatFleet, SINK_SECONDS, type Boat, type BoatEvents, type BoatKind, type BoatSave, type HelmInput } from './boats';
import { BoatCrew, type CrewBody } from './boatCrew';
import { boatModel, rescueSeven } from './boatModels';
import { LoopNames } from './citySounds';
import { Harbour, Helmsman, type HarbourInput } from './harbour';
import { BuoyRace, ManOverboard, planSeaGames, type SeaGameNews, type Spot } from './seaGames';
import { SHARK_WATERS } from './wildlifeProfile';
import type { SoftEmit } from './curbsidePhase6';

export const BOAT_NAMES: Readonly<Record<BoatKind, string>> = { rescue: 'rescue boat', speedboat: 'speedboat', jetski: 'jet ski', fishing: 'fishing boat', police: 'police launch', sail: 'sailing boat' };
const ENGINES = new LoopNames('boat-');
/** How high each engine sings. */
const PITCH: Readonly<Record<BoatKind, number>> = { rescue: 1.15, speedboat: 1.55, jetski: 2.1, fishing: 0.7, police: 1.4, sail: 0 };
/** The shark comes no nearer to a boat than this, m. */
const KEEPS_OFF = 24;
/** From how far one can step or climb aboard, m from the hull's side. */
const REACH = 2.6;
/** How hard a blow has to be to throw whoever steers over the side, m/s: a cabin holds them. */
const HOLDS: Readonly<Record<BoatKind, number>> = { rescue: Infinity, speedboat: 10, jetski: 6, fishing: Infinity, police: Infinity, sail: 5 };
const KINDS: readonly BoatKind[] = ['rescue', 'speedboat', 'jetski', 'fishing', 'police', 'sail'];
/** Who sails: an angler who stops to fish, a sail, somebody in a hurry, the coastguard on patrol. */
const TRAFFIC: readonly { kind: BoatKind; pace: number; linger: number }[] = [{ kind: 'fishing', pace: 0.8, linger: 40 }, { kind: 'sail', pace: 0.9, linger: 0 }, { kind: 'speedboat', pace: 0.5, linger: 0 }, { kind: 'rescue', pace: 0.6, linger: 0 }];
const NOBODY: readonly Spot[] = [];
/** Within this she is drawn in full, m, and her model is fetched when she is this near for the first time. */
const SEVEN_NEAR = 70, SEVEN_ASKED = 150;
/** Below this share of its health a boat smokes. */
const HURT = 0.35;
/** Room for this many of a kind. */
const MOST = 8;

/** `wants`: it is after them now, not on its way home. `left`: seconds it still has to find them, before it has once. `last`: seconds it goes on straight at them, once it could. */
interface Caller { crew: Helmsman; look: number; held: number; wants: boolean; left: number; last: number }
interface Afloat { x: number; z: number; speed: number }
/** How far one is seen from the launch, over open water, m. */
const IN_SIGHT = 120;
/** So long after it was sent the launch knows where to find them, s: it comes from out of sight. */
const SENT = 30;
/** From this near whoever comes calls to somebody no boat gets to, m. */
const SHUT_IN = 50;
/** Water this deep is out at sea, m. */
const OFFSHORE = 8;

export interface CurbsideBoatsOptions {
  scene: THREE.Scene;
  /** The harbour, or what to make it of. */
  harbour: HarbourInput | Harbour;
  /** From the save; anything that makes no sense is left out. */
  saved?: unknown;
  /** Boats that sail by themselves. */
  traffic: number;
  /** Beyond this nobody sees one, m. */
  range: number;
  shadows: boolean;
  /** Fetches Storm Rescue's own boat (`rescue_seven.glb`), once a rescue boat is near. */
  seven?: () => Promise<THREE.Object3D | null>;
  /** What the player has done at sea before. */
  record: { bestRace: () => number | undefined; rescued: () => boolean };
  news?: (game: 'race' | 'rescue', n: SeaGameNews) => void;
  events?: BoatEvents;
  /** Who is at the helms and in the water: bodies of the game's crowd, and how high the `Ride` clip has the hips. */
  crowd?: { make(kind: BoatKind | null): CrewBody; hip: number; splash?(x: number, z: number): void };
  /** A blow throws the player off at this speed, m/s. */
  thrown?: (b: Boat, vx: number, vy: number, vz: number) => void;
}

export class CurbsideBoats {
  readonly harbour: Harbour;
  readonly fleet: BoatFleet;
  aboard: Boat | null = null;
  /** Lamps at the masts of the boats nearest to the view, for the sea to mirror. */
  readonly lamps: SeaLamp[] = Array.from({ length: 3 }, () => ({ position: new THREE.Vector3(0, -999, 0), color: new THREE.Color(1, 0.78, 0.48), intensity: 0 }));
  /** Moves with the boat the player steers; they sit on it at `seatAt`. */
  readonly seat = new THREE.Group();
  readonly seatAt = new THREE.Vector3();
  readonly race: BuoyRace | null = null;
  readonly rescue: ManOverboard | null = null;
  /** A boat that comes for the player, the police launch or the coastguard, and how long it has lain alongside. */
  private chase: Caller | null = null;
  private guard: Caller | null = null;
  private adrift = 0;
  /** The people on the boats and in the water. */
  readonly crew: BoatCrew | null = null;
  /** The wind over the water, m/s. */
  readonly wind = { x: 0, z: 0 };
  private readonly pace = new THREE.Vector3();
  private readonly marks: THREE.InstancedMesh;
  private readonly crews: Helmsman[] = [];
  private readonly meshes = new Map<BoatKind, THREE.InstancedMesh>();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private readonly night = uniform(0);
  /** Rescue Seven, for the rescue boats near by; the simpler one until she is loaded, and farther away. */
  private readonly seven: THREE.InstancedMesh;
  private sevenLoaded = false;
  private sevenAsked = false;
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly v = new THREE.Vector3();
  /** A boat, and room for how far the view turns in a frame. */
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 15);
  private readonly size = new THREE.Vector3();
  private readonly still = new THREE.Quaternion();
  private readonly tint = new THREE.Color();
  private sprayTimer = 0;
  private readonly sprayRgb = { r: 0.90, g: 0.95, b: 0.98 };

  constructor(private readonly o: CurbsideBoatsOptions) {
    this.harbour = o.harbour instanceof Harbour ? o.harbour : new Harbour(o.harbour);
    this.fleet = new BoatFleet(this.harbour.world(this.wind), {
      ...o.events,
      hit: (b, speed, other) => {
        o.events?.hit?.(b, speed, other);
        this.jolt(b, speed);
      },
    });
    const { sea } = this.harbour.input;
    if (o.crowd) this.crew = new BoatCrew({ scene: o.scene, ...o.crowd, water: (x, z) => sea.heightAt(x, z), depth: (x, z) => sea.depthAt(x, z), sunk: (x, z) => this.raised(x, z), range: o.range });
    this.resume(o.saved);
    this.material.name = 'curbside-boats';
    // On a map in relief they lie on the bare ground, which out here is the water, and not on what a pier's deck lifts.
    this.material.userData.onGround = true;
    const finish = attribute<'vec2'>('finish', 'vec2');
    this.material.roughnessNode = finish.x;
    this.material.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(finish.y).mul(this.night.mul(1.6).add(0.25));
    const instanced = (geometry: THREE.BufferGeometry, name: string): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, this.material, MOST);
      mesh.name = `curbside-boats-${name}`;
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = o.shadows;
      mesh.receiveShadow = true;
      mesh.userData.moves = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      o.scene.add(mesh);
      return mesh;
    };
    for (const kind of KINDS) this.meshes.set(kind, instanced(boatModel(kind).geometry, kind));
    this.seven = instanced(boatModel('rescue').geometry.clone(), 'seven');
    const plan = planSeaGames(this.harbour);
    if (plan) {
      this.race = new BuoyRace(plan.gates, o.record.bestRace);
      this.rescue = new ManOverboard(plan.start, plan.people, plan.home, o.record.rescued);
    }
    // Buoys to sail to, and people in the water: the same ring and float, in other colours.
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5 });
    paint.userData.onGround = true;
    this.marks = new THREE.InstancedMesh(markGeometry(), paint, 10);
    this.marks.name = 'curbside-boats-marks';
    this.marks.frustumCulled = false;
    this.marks.count = 0;
    this.marks.setColorAt(0, new THREE.Color(1, 1, 1));
    o.scene.add(this.marks);
    this.seat.name = 'curbside-boat-seat';
    this.seat.userData.moves = true;
    o.scene.add(this.seat);
  }

  /** How far over the water whoever is at (x, z) would be drawn, m (`HarbourInput.raised`). */
  private raised(x: number, z: number): number { return this.harbour.input.raised?.(x, z) ?? 0; }

  /**
   * Everybody where the save left them, or at the map's piers without one, and the traffic anew. For the start, and
   * for a place that was built ahead and is entered now: its save may have been written since. A boat that sank has a
   * successor at its berth by then, and of those taken from others and left somewhere only the nearest are still there.
   */
  resume(saved: unknown): void {
    this.aboard = this.chase = this.guard = null;
    this.adrift = 0;
    this.crew?.clear();
    this.crews.length = 0;
    this.fleet.boats.length = 0;
    this.fleet.load(saved);
    const { boats } = this.fleet, { moorings } = this.harbour, away = (b: Boat): number => Math.min(...moorings.map((m) => Math.hypot(b.hull.position.x - m.x, b.hull.position.z - m.z)));
    const lost = new Map<BoatKind, number>();
    for (const kind of KINDS) {
      const own = moorings.filter((m) => m.kind === kind).length, have = boats.filter((b) => b.kind === kind).sort((a, b) => away(a) - away(b));
      for (const b of have.splice(own + 1)) boats.splice(boats.indexOf(b), 1);
      lost.set(kind, own - have.length);
    }
    for (const m of moorings) {
      const n = lost.get(m.kind)!, { length } = BOAT_SPECS[m.kind].hull;
      if (n <= 0 || boats.some((b) => Math.hypot(b.hull.position.x - m.x, b.hull.position.z - m.z) < (b.spec.hull.length + length) / 2 + 1)) continue;
      lost.set(m.kind, n - 1);
      this.fleet.add(m.kind, m.x, m.z, m.yaw, { paint: m.paint, tied: true });
    }
    this.harbour.lanes(this.o.traffic).forEach((way, i) => {
      // Each starts elsewhere on its way, and looks along it.
      const at = Math.min(way.length - 1, i), from = way[at], to = way[at + 1] ?? way[at - 1], { kind, pace, linger } = TRAFFIC[i % TRAFFIC.length];
      this.crews.push(new Helmsman(this.fleet.add(kind, from.x, from.z, Math.atan2(to.x - from.x, to.z - from.z)), way, pace, true, linger, at));
    });
  }

  private async fetchSeven(): Promise<void> {
    this.sevenAsked = true;
    const root = await this.o.seven?.();
    if (!root || !this.seven.parent) return;
    this.seven.geometry.dispose();
    this.seven.geometry = rescueSeven(root);
    this.sevenLoaded = true;
  }

  /** What is to be heard of the boats near the ear: an engine each, and the water at the player's own bow. */
  sound(ear: { x: number; z: number }, loop: (id: string, name: string, at: Readonly<THREE.Vector3>, v: Readonly<THREE.Vector3>, gain: number, rate: number) => void): void {
    for (const b of this.fleet.boats) {
      const { position: p, power, propWet, velocity: v } = b.hull, mine = b === this.aboard;
      if (!b.alive || b.ropes || !PITCH[b.kind] || !(mine || Math.abs(power) > 0.05) || Math.hypot(p.x - ear.x, p.z - ear.z) >= 90) continue;
      const work = Math.abs(power), pace = Math.min(1, Math.hypot(v.x, v.z) / b.spec.hull.topSpeed);
      // Out of the water the propeller has nothing to hold on to, and races.
      loop(ENGINES.of(b.id), 'truck_idle', p, v, 0.35 + 0.5 * work, PITCH[b.kind] * (0.8 + 0.45 * work + 0.35 * pace + (propWet ? 0 : 0.5)));
      if (mine && pace > 0.08) loop('boat-bow', 'hose', p, v, 0.55 * pace * b.hull.wet, 0.55 + 0.4 * pace);
    }
  }

  /**
   * How far out a swimmer at (x, z), `shore` m from land, is to the shark: a boat beside them keeps it off, so that
   * whoever jumps can climb back; and it takes its time over them however far out they are.
   */
  sharkSees(x: number, z: number, shore: number): number {
    const beside = this.fleet.boats.some((b) => b.alive && Math.hypot(b.hull.position.x - x, b.hull.position.z - z) < b.radius + KEEPS_OFF);
    return beside ? 0 : Math.min(shore, SHARK_WATERS + 12);
  }

  /** The boat somebody at (x, z) can step or climb into, or null. */
  near(x: number, z: number): Boat | null {
    let best: Boat | null = null, least = REACH;
    for (const b of this.fleet.boats) {
      if (!b.alive || b.burning >= 0) continue;
      for (const i of [0, 1, 2]) {
        const s = b.reach(i), d = Math.hypot(b.hull.position.x + Math.sin(b.hull.yaw) * s - x, b.hull.position.z + Math.cos(b.hull.yaw) * s - z) - b.radius;
        if (d < least) {
          least = d;
          best = b;
        }
      }
    }
    return best;
  }

  /** Take the helm. Returns whether somebody had to be thrown off for it. */
  board(b: Boat): boolean {
    this.aboard = b;
    b.manned = true;
    b.ropes = null;
    const i = this.crews.findIndex((c) => c.boat === b);
    if (i >= 0) {
      this.crews.splice(i, 1);
      // Over the side with them.
      const { x, z } = this.clearWay(b, b.hull.yaw + Math.PI / 2, 2.6);
      this.crew?.throw(b, x, 2.4, z);
    }
    this.seatAt.copy(boatModel(b.kind).helm);
    return i >= 0;
  }

  /** A blow: whoever steers an open boat goes over the bow if it was hard enough. */
  private jolt(b: Boat, speed: number): void {
    if (speed < HOLDS[b.kind] || !b.alive) return;
    const i = this.crews.findIndex((c) => c.boat === b), mine = b === this.aboard;
    if (i < 0 && !mine) return;
    const v = Math.min(9, speed * 0.6), { yaw } = b.hull, way = this.pace.x * Math.sin(yaw) + this.pace.z * Math.cos(yaw) < 0 && mine ? -1 : 1, { x, z } = this.clearWay(b, yaw + (way < 0 ? Math.PI : 0), v);
    if (mine) this.o.thrown?.(b, x, 3, z);
    else {
      this.crews.splice(i, 1);
      if (this.chase?.crew.boat === b) this.chase = null;
      b.manned = false;
      b.input = { throttle: 0, steer: 0 };
      this.crew?.throw(b, x, 3, z);
    }
  }

  /** `v` m/s about that way, but so that whoever flies comes down where no hull is. */
  private clearWay(b: Boat, a: number, v: number): Spot {
    const p = b.hull.position;
    for (const [turn, k] of [[0, 1], [0.6, 1], [-0.6, 1], [1.2, 0.9], [-1.2, 0.9], [1.57, 0.6], [-1.57, 0.6], [2.4, 0.9], [-2.4, 0.9], [Math.PI, 1]] as const) {
      const x = Math.sin(a + turn) * v * k, z = Math.cos(a + turn) * v * k;
      // About as long as they are in the air, and a little drift on either side.
      if ([0.8, 1.1, 1.4].every((t) => !this.inHull(p.x + x * t, p.z + z * t))) return { x, z };
    }
    return { x: Math.sin(a) * v, z: Math.cos(a) * v };
  }
  /** Whether a swimmer at (x, z) would be inside a boat. */
  inHull(x: number, z: number): boolean {
    return this.fleet.boats.some((b) => {
      const { position: p, yaw } = b.hull, dx = x - p.x, dz = z - p.z;
      return Math.abs(dx * Math.sin(yaw) + dz * Math.cos(yaw)) < b.spec.hull.length / 2 + 0.3 && Math.abs(dx * Math.cos(yaw) - dz * Math.sin(yaw)) < b.radius + 0.3;
    });
  }

  /** Leave the helm: onto something dry beside the boat if there is, else into the water. `dry` says what is dry. */
  leave(dry: (x: number, z: number) => boolean): { x: number; z: number; dry: boolean; yaw: number } | null {
    const b = this.aboard;
    if (!b) return null;
    this.aboard = null;
    b.manned = false;
    b.input = { throttle: 0, steer: 0 };
    const { position: p, yaw } = b.hull, spots: { x: number; z: number; yaw: number }[] = [];
    // Beside the gate first.
    const { gate } = boatModel(b.kind), { length } = b.spec.hull;
    for (const out of [0.7, 1, 1.4, 1.8]) for (const along of [0, 0.25, -0.25, 0.5, -0.5]) for (const side of [1, -1]) {
      const l = THREE.MathUtils.clamp(gate + length * along, -length / 2, length / 2), w = (b.radius + out) * side;
      spots.push({ x: p.x + Math.sin(yaw) * l + Math.cos(yaw) * w, z: p.z + Math.cos(yaw) * l - Math.sin(yaw) * w, yaw: yaw + (side * Math.PI) / 2 });
    }
    // With room for their feet on every side.
    const firm = (s: { x: number; z: number }): boolean => dry(s.x, s.z) && !this.inHull(s.x, s.z) && [1, -1].every((k) => dry(s.x + Math.cos(yaw) * 0.3 * k, s.z - Math.sin(yaw) * 0.3 * k));
    const land = spots.find(firm), at = land ?? spots.find((s) => this.harbour.input.sea.depthAt(s.x, s.z) > 0 && !this.inHull(s.x, s.z)) ?? spots[0];
    // Left beside a pier and nearly at rest, it is made fast.
    if (land && Math.hypot(b.hull.velocity.x, b.hull.velocity.z) < 2) this.fleet.tie(b);
    return { ...at, dry: !!land };
  }

  /** Where to sail next, with a colour for the radar: the two starts, or what the running game wants. */
  goals(): { at: Spot; color: string; person: boolean }[] {
    const { race, rescue } = this, out: { at: Spot; color: string; person: boolean }[] = [];
    if (race && !rescue?.running) out.push(...race.goals.map((at) => ({ at, color: '#fbbf24', person: false })));
    if (rescue && !race?.running) out.push(...rescue.goals.map((at) => ({ at, color: '#ff8a3d', person: rescue.running && rescue.waiting.length > 0 })));
    return out;
  }

  /**
   * The police by sea, once a step: a launch comes for the player while `wanted`, that is wanted and afloat, and turns
   * away when they aren't any more. True when it has them: it lay alongside while they hardly moved. `who`: where the
   * player is, ashore too; null when they have been taken away.
   */
  pursue(dt: number, who: Afloat | null, wanted: boolean): boolean {
    const [c, has] = this.call(dt, this.chase, 'police', who, wanted, 2.5);
    this.chase = c;
    return has;
  }
  /** Whether the police launch has somebody there in sight, or is still on its way to where they were reported. */
  sees(x: number, z: number): boolean {
    const c = this.chase, p = c?.crew.boat.hull.position;
    return !!c?.wants && (c.left > 0 || Math.hypot(p!.x - x, p!.z - z) < IN_SIGHT);
  }
  /**
   * The coastguard, once a step: it comes for the player when they have swum far from the shore for a while (`swims`),
   * and leaves again when they don't. True when it lies alongside and they let it take them, not swimming on. `who` as
   * in `pursue`.
   */
  lookOut(dt: number, who: Afloat | null, swims: boolean): boolean {
    const far = !!who && swims && this.harbour.input.sea.depthAt(who.x, who.z) > OFFSHORE;
    this.adrift = far ? this.adrift + dt : 0;
    const [c, has] = this.call(dt, this.guard, 'rescue', who, this.adrift > 12, 0.6);
    this.guard = c;
    return has;
  }
  /** Where the coastguard sets somebody down: beside the mooring nearest to them that has dry ground, by `dry`. */
  ashore(from: Spot, dry: (x: number, z: number) => boolean): Spot | null {
    for (const m of [...this.harbour.moorings].sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z))) {
      for (let r = 2; r < 40; r += 1) for (let a = 0; a < 16; a++) {
        const x = m.x + Math.sin((a / 8) * Math.PI) * r, z = m.z + Math.cos((a / 8) * Math.PI) * r;
        if (dry(x, z) && !this.inHull(x, z)) return { x, z };
      }
    }
    return null;
  }
  private call(dt: number, c: Caller | null, kind: BoatKind, who: Afloat | null, needed: boolean, still: number): [Caller | null, boolean] {
    const { harbour, fleet } = this;
    if (!c) {
      if (!who || !needed) return [null, false];
      // Past where one would see it appear, or as far off as that can be here.
      const from = this.launchSpot(who, Math.min(this.o.range + 10, 320));
      if (!from) return [null, false];
      c = { crew: new Helmsman(fleet.add(kind, from.x, from.z, Math.atan2(who.x - from.x, who.z - from.z)), [], 1, false), look: 0, held: 0, wants: true, left: SENT, last: 0 };
      this.crews.push(c.crew);
    }
    const b = c.crew.boat, p = b.hull.position;
    if (!b.alive || b === this.aboard) return [null, false];
    c.wants = needed;
    if (!who || !needed) {
      // Home, and out of the world once nobody sees it.
      c.held = 0;
      c.crew.most = Infinity;
      c.crew.halts = false;
      if (!who || Math.hypot(who.x - p.x, who.z - p.z) > this.o.range) {
        this.remove(b);
        return [null, false];
      }
      if ((c.look -= dt) <= 0) {
        c.look = 20;
        const away = this.launchSpot(who, this.o.range + 60);
        if (away) c.crew.follow(harbour.route(p.x, p.z, away.x, away.z));
      }
      return [c, false];
    }
    const d = Math.hypot(who.x - p.x, who.z - p.z);
    c.left = d < IN_SIGHT ? 0 : c.left - dt;
    c.last -= dt;
    if ((c.look -= dt) <= 0) {
      const at = { x: who.x, z: who.z };
      if (d < 60 && harbour.straight(p.x, p.z, at.x, at.z)) c.last = 10;
      // The last lengths may be shallow, or along a pier: turning back there it would go to and fro for ever.
      const near = c.last > 9.9 || (c.last > 0 && d < 30);
      c.look = near ? 0.4 : 1.6;
      if (near) {
        c.crew.halts = false;
        c.crew.follow([at]);
      } else {
        // Round what lies between; from where it is by now, so not back to where the way begins.
        const way = harbour.route(p.x, p.z, at.x, at.z), end = way[way.length - 1];
        // Where nothing gets in to them, between yachts, it lies before the only way out.
        c.crew.halts = !!end && Math.hypot(end.x - at.x, end.z - at.z) < SHUT_IN && !harbour.straight(end.x, end.z, at.x, at.z);
        if (!c.crew.halts) way.push(at);
        while (way.length > 1 && harbour.straight(p.x, p.z, way[1].x, way[1].z)) way.shift();
        c.crew.follow(way);
      }
    }
    // Full ahead from afar, then off the throttle in time to come alongside and lie there.
    const { length } = b.spec.hull;
    c.crew.after = this.aboard;
    c.crew.most = who.speed + Math.max(0, d - length / 2 - 2.5) * 0.3;
    c.held = (d < length / 2 + 6 || (c.crew.halts && c.crew.done && d < SHUT_IN)) && who.speed < still ? c.held + dt : Math.max(0, c.held - dt);
    if (c.held < 2.2) return [c, false];
    c.held = 0;
    return [c, true];
  }
  /** Boats nobody is in, for the map. */
  get free(): readonly Boat[] { return this.fleet.boats.filter((b) => b.alive && b !== this.aboard && !this.crews.some((c) => c.boat === b)); }

  /** Open water some `from` m from `who`, that a boat gets to them from. */
  private launchSpot(who: Spot, from: number): Spot | null {
    const { harbour } = this, home = harbour.openNear(who.x, who.z);
    if (home < 0) return null;
    let best: Spot | null = null, near = Infinity;
    for (let i = 0; i < harbour.water.length; i++) {
      if (harbour.water[i] !== harbour.water[home]) continue;
      const m = harbour.middle(i), away = Math.hypot(m.x - who.x, m.z - who.z), d = Math.abs(away - from);
      if (away > 80 && d < near) {
        near = d;
        best = m;
      }
    }
    return best;
  }
  private remove(b: Boat): void {
    const i = this.fleet.boats.indexOf(b), k = this.crews.findIndex((c) => c.boat === b);
    if (i >= 0) this.fleet.boats.splice(i, 1);
    if (k >= 0) this.crews.splice(k, 1);
    if (this.chase?.crew.boat === b) this.chase = null;
    if (this.guard?.crew.boat === b) this.guard = null;
  }

  /** One of the game's fixed steps. `helm`: what the player does, when aboard. */
  step(dt: number, helm?: HelmInput): void {
    if (this.aboard && helm) this.aboard.input = helm;
    for (const c of this.crews) c.update(dt, this.fleet);
    const h = this.aboard?.hull, sailor = h ? { x: h.position.x, z: h.position.z, speed: Math.hypot(h.velocity.x, h.velocity.z) } : null;
    // One at a time.
    for (const [name, game, other] of [['race', this.race, this.rescue], ['rescue', this.rescue, this.race]] as const) {
      if (!game || other?.running) continue;
      const n = game.step(dt, sailor);
      if (n.started || n.gate || n.picked || n.end) this.o.news?.(name, n);
    }
    if (this.aboard) this.pace.copy(this.aboard.hull.velocity);
    this.fleet.update(dt);
    for (let i = this.crews.length - 1; i >= 0; i--) if (!this.crews[i].boat.alive) this.crews.splice(i, 1);
  }

  /**
   * One drawn frame, seen from `eye`; `night` 0 … 1. Optional shared `spray` emits bow plumes at speed (0 extra draws).
   * What `view` doesn't hold is left out where nothing casts a shadow into it: a draw for each kind of boat.
   */
  draw(dt: number, eye: THREE.Vector3Like, night: number, spray?: SoftEmit | null, view?: THREE.Frustum): void {
    const { fleet, o } = this, foam = this.harbour.input.sea.foam;
    const emitSpray = !!spray && dt > 0 && (this.sprayTimer -= dt) <= 0;
    if (emitSpray) this.sprayTimer = 0.045;
    if (emitSpray) {
      const k = 1 - night * 0.58;
      this.sprayRgb.r = 0.88 * k;
      this.sprayRgb.g = 0.95 * k;
      this.sprayRgb.b = 0.99 * k;
    }
    this.night.value = night;
    this.seven.count = 0;
    for (const mesh of this.meshes.values()) mesh.count = 0;
    const lit: { d: number; b: Boat }[] = [];
    for (const b of fleet.boats) {
      const { hull } = b;
      hull.interpolate(fleet.alpha);
      const p = hull.renderPosition, d = Math.hypot(p.x - eye.x, p.z - eye.z);
      if (b === this.aboard) {
        this.seat.position.copy(p);
        hull.toWorld(this.v.copy(boatModel(b.kind).helm), this.v);
        this.seat.position.y -= this.raised(this.v.x, this.v.z);
        this.seat.quaternion.copy(hull.renderQuaternion);
        this.seat.updateMatrixWorld(true);
      }
      if (d > o.range) continue;
      if (b.kind === 'rescue' && d < SEVEN_ASKED && !this.sevenAsked) void this.fetchSeven();
      const mesh = b.kind === 'rescue' && this.sevenLoaded && d < SEVEN_NEAR ? this.seven : this.meshes.get(b.kind)!;
      if (mesh.count < MOST && this.inView(p, view)) mesh.setMatrixAt(mesh.count++, this.m.compose(p, hull.renderQuaternion, this.one));
      if (b.alive) lit.push({ d, b });
      if (emitSpray && b.alive && d < 160 && b.health < b.spec.health * HURT) this.smoke(b, spray!, night);
      const wetSpeed = hull.speed * Math.min(1, hull.wet * 1.4);
      if (dt > 0 && b.sinking < SINK_SECONDS * 0.5) {
        foam?.wake({ x: p.x, z: p.z, yaw: hull.renderYaw, speed: wetSpeed, length: b.spec.hull.length, beam: b.spec.hull.beam, thrust: hull.propWet ? Math.abs(hull.power) : 0 }, dt);
        if (emitSpray && wetSpeed > 3.2 && d < 120) {
          const sx = Math.sin(hull.renderYaw), cz = Math.cos(hull.renderYaw);
          const rx = cz, rz = -sx;
          const bow = b.spec.hull.length * 0.36;
          const halfB = b.spec.hull.beam * 0.42;
          const power = Math.min(1, (wetSpeed - 3.2) / 14);
          for (const side of [-1, 1]) {
            spray!.emit({
              x: p.x + sx * bow + rx * halfB * side,
              y: p.y + 0.25,
              z: p.z + cz * bow + rz * halfB * side,
              vx: rx * side * (1.8 + power * 2.6) - sx * wetSpeed * 0.12,
              vy: 1.5 + power * 2.8 + Math.random() * 0.7,
              vz: rz * side * (1.8 + power * 2.6) - cz * wetSpeed * 0.12,
              gravity: -8.2,
              drag: 0.9,
              life: 0.42 + Math.random() * 0.24,
              sizeStart: 0.38 + power * 0.32,
              sizeEnd: 1.35 + power * 1.25,
              rgb: this.sprayRgb,
              alpha: 0.36 + power * 0.28,
            });
          }
        }
      }
    }
    this.crew?.waiting(this.rescue?.running ? this.rescue.waiting : NOBODY);
    this.crew?.draw(dt, eye, this.crews.map((c) => c.boat).filter((b) => b.alive));
    for (const mesh of [...this.meshes.values(), this.seven]) {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    }
    this.marks.count = 0;
    for (const g of this.goals()) {
      if (this.marks.count >= 10 || Math.hypot(g.at.x - eye.x, g.at.z - eye.z) > o.range) continue;
      const sea = this.harbour.input.sea, k = g.person ? 0.32 : 1;
      this.v.set(g.at.x, sea.heightAt(g.at.x, g.at.z), g.at.z);
      if (!this.inView(this.v, view)) continue;
      this.marks.setColorAt(this.marks.count, this.tint.set(g.person ? 0xff7a2e : g.color));
      this.marks.setMatrixAt(this.marks.count++, this.m.compose(this.v, this.still, this.size.setScalar(k)));
    }
    this.marks.visible = this.marks.count > 0;
    this.marks.instanceMatrix.needsUpdate = true;
    if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
    lit.sort((a, b) => a.d - b.d);
    this.lamps.forEach((l, i) => {
      const b = lit[i]?.b;
      l.intensity = b ? 0.32 : 0;
      if (b) b.hull.toWorld(this.v.copy(boatModel(b.kind).lamp), l.position);
    });
  }

  /** Every boat's lamp within `reach` of the eye, and which way she points if she has a searchlight: for their glare. */
  eachLamp(eye: { x: number; z: number }, reach: number, tell: (boat: Boat, at: THREE.Vector3, ahead: number | null) => void): void {
    for (const b of this.fleet.boats) {
      const p = b.hull.renderPosition;
      if (!b.alive || Math.hypot(p.x - eye.x, p.z - eye.z) > reach) continue;
      b.hull.toWorld(this.v.copy(boatModel(b.kind).lamp), this.v);
      tell(b, this.v, b.kind === 'rescue' || b.kind === 'police' ? b.hull.renderYaw : null);
    }
  }

  /** A boat in trouble smokes, and one that burns shows it: thicker, darker, and flames under it. */
  private smoke(b: Boat, spray: SoftEmit, night: number): void {
    const fire = b.burning >= 0, grey = (fire ? 0.1 : 0.42) * (1 - night * 0.55), { length } = b.spec.hull;
    if (!fire && Math.random() < 0.55) return;
    b.hull.toWorld(this.v.set((Math.random() - 0.5) * b.radius, 0.9, -length * (0.2 + Math.random() * 0.2)), this.v);
    const { x, y, z } = this.v, vx = this.wind.x * 0.35, vz = this.wind.z * 0.35;
    spray.emit({ x, y: y + 0.3, z, vx, vy: 2 + Math.random(), vz, gravity: 0.5, drag: 0.5, life: fire ? 2.2 : 1.4, sizeStart: 0.6, sizeEnd: fire ? 4.2 : 2.4, rgb: { r: grey, g: grey, b: grey * 1.04 }, alpha: fire ? 0.6 : 0.3 });
    if (fire) spray.emit({ x, y, z, vx, vy: 2.6 + Math.random() * 1.6, vz, gravity: 1, drag: 0.8, life: 0.4 + Math.random() * 0.25, sizeStart: 0.9, sizeEnd: 0.35, rgb: { r: 1, g: 0.42 + Math.random() * 0.25, b: 0.1 }, alpha: 0.85 });
  }

  private inView(at: THREE.Vector3, view?: THREE.Frustum): boolean {
    this.ball.center.copy(at);
    return this.o.shadows || !view || view.intersectsSphere(this.ball);
  }

  /** All boat/beacon/marker meshes for deferred or eager prewarm. */
  get prewarmMeshes(): THREE.Object3D[] {
    return [...this.meshes.values(), this.seven, this.marks];
  }

  /** Shows one of each once, so that nothing compiles later. Put `draw` after it. */
  showAll(): void {
    for (const mesh of [...this.meshes.values(), this.seven, this.marks]) {
      mesh.count = 1;
      mesh.visible = true;
    }
  }

  /** For the save: all but the traffic, which starts anew. */
  save(): BoatSave[] {
    const sailing = new Set(this.crews.map((c) => c.boat.id));
    return this.fleet.save().filter((s) => !sailing.has(s.id));
  }

  dispose(): void {
    this.crew?.clear();
    for (const mesh of this.meshes.values()) {
      mesh.removeFromParent();
      mesh.dispose();
    }
    this.seven.removeFromParent();
    this.seven.geometry.dispose();
    this.seven.dispose();
    this.marks.removeFromParent();
    this.marks.geometry.dispose();
    (this.marks.material as THREE.Material).dispose();
    this.marks.dispose();
    this.seat.removeFromParent();
    this.material.dispose();
  }
}

/** A float with a mast and a flag, about 3 m high; whoever swims is a small one. */
function markGeometry(): THREE.BufferGeometry {
  const parts = [new THREE.CylinderGeometry(0.9, 1.1, 0.7, 14).translate(0, 0.15, 0), new THREE.ConeGeometry(0.7, 1.7, 14).translate(0, 1.3, 0), new THREE.SphereGeometry(0.42, 14, 10).translate(0, 2.5, 0)];
  const g = mergeGeometries(parts.map((p, k) => {
    const n = p.getAttribute('position').count;
    p.deleteAttribute('uv');
    p.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(k === 1 ? 0.95 : 0.75), 3));
    return p;
  }))!;
  for (const p of parts) p.dispose();
  return g;
}
