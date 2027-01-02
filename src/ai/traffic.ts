/**
 * GPU-Instanced AI Traffic, Live Parked Cars, Driver Traits & Road Rage (`src/ai/traffic.ts`):
 *  - Data-driven vehicle archetypes (`TrafficProfile`): weighted spawn mix, parkable set, fixed or pooled
 *    liveries, police units, and emergency responders (a configurable share of an archetype responding
 *    on active calls at `emergencySpeed` with flashing sirens).
 *  - Live interactive kerbside & car-park `parked` vehicles (stealable, smashable, car-alarm-equipped).
 *  - `DriverTrait` personalities with per-trait tunings (cruise/turn speed, following gap, amber
 *    behaviour, reaction delay, honking, lane drift, overtaking, crash panic vs. road-rage odds), siren
 *    pull-over yielding (`40 m`), and crash Panic vs. Road Rage pursuit. Trait names, tunings and shares are
 *    game data supplied through the profile; `DEFAULT_TRAFFIC_PROFILE` is a neutral single-archetype,
 *    single-trait setup.
 *  - Rendering: WebGPU-native node materials (WebGL 2 backend as fallback); GLB archetypes draw in ONE instanced
 *    `CarPartMaterial` draw each (per-instance paint, brake, siren, steering & headlight attributes).
 *  - Hybrid physics: every car carries a persistent `VehicleState` (`sim`) mirrored from its lane motion. A contact,
 *    shove or PIT (`wake`) hands it to the arcade `stepVehicle` integrator (`physics/arcadeVehicle`): it coasts and
 *    slews on what the hit gave it, then a recovery driver steers it back onto its lane and it rejoins lane-following
 *    once settled. Parked, abandoned and wrecked cars stay where they're shoved. Per-archetype specs/bodies/health come
 *    from `opts.physics` (`TrafficPhysicsTables`, game data).
 */
import * as THREE from 'three/webgpu';
import { attribute, materialMetalness, materialRoughness, step, uniform, varying, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NO_CUT, setShadowCut } from '../webgpu/core/shadowCut';
import { declareTwinShape } from '../webgpu/core/twinShape';
import { CarPartMaterial, carPartColor, instancePaint, PART, perPart, perPartEmissive } from '../assets/carShading';
import { hypot2 } from '../core/math2d';
import { RoadGraph, type RoadEdge } from './roadGraph';
import type { DriverPersonality } from './pedestrianAI';
import { steerFlee } from './steering';
import { SpatialHash2D } from './spatialHash';
import { VEHICLE_SOLIDS, type CollisionWorld, type ResolveResult } from '../physics/collision';
import {
  CAR_BODY,
  SEDAN,
  bikeLean,
  createVehicleState,
  FLAT_TOP,
  forwardSpeed,
  stepVehicle,
  type CarBody,
  type VehicleControls,
  type VehicleSpec,
  type VehicleState,
} from '../physics/arcadeVehicle';
import { bodiesMayTouch, collideVehicleStatic, collideVehiclesFully, type CarContact } from '../physics/vehicleContacts';
import {
  applyDamage,
  bodyworkDamage,
  carWear,
  crashDamage,
  createDamage,
  impactDamage,
  KEPT_CLEAN,
  markPlayerHit,
  resetDamage,
  stepDamage,
  wearRoll,
  wearSeed,
  type DamageState,
} from '../physics/vehicleDamage';
import { applyCarWear } from '../assets/carWear';
import { rampBodyPitch } from '../physics/ramps';
import { copyLaneShift, createLaneShift, laneShifting, laneShiftRate, settleLaneShift, stepLaneShift, type LaneShift } from './laneShift';
import { onRoadTurn, planRoadTurn, toNextGear, type RoadTurn, type TurnSpot } from './roadTurn';
import { followLean, drawnLean, stepTipped, LEAN_FOLLOW, TIPPED_LIFT, TIPPED_ROLL } from '../physics/twoWheelers';

/** Vehicle archetype id (free-form, chosen by the game, e.g. `'sedan'`). */
export type TrafficArchetype = string;
/** Driver personality id (free-form, chosen by the game, e.g. `'normal'`). */
export type DriverTrait = string;
export type RageOutcome = 'argue' | 'blows' | 'chase';

export interface DriverTraitTune {
  cruise: number;
  turn: number;
  gap: number;
  amber: number;
  react: readonly [number, number];
  honkPlayer: number;
  honkSlow: number;
  drift: number;
  overtakes: boolean;
  /** Hit hard by player: [panicShare, rageShare] (remainder bail out). */
  hit: readonly [number, number];
  /** Road-rage outcome odds: [chaseShare, blowsShare] (remainder argue). Defaults to `[0, 0]`. */
  rage?: readonly [number, number];
}

/** Per-archetype traffic data. */
export interface TrafficArchetypeDef {
  /** Fixed livery hex (no roll), or a livery pool (one rolled per spawn). Omitted → `streetPaints`. */
  readonly paint?: number | readonly number[];
  /** Police unit: sirens while panicking, never rages or bails out, always drives `defaultTrait`. */
  readonly police?: boolean;
  /** Share of moving spawns of this archetype that respond on an emergency call (sirens, `emergencySpeed`). */
  readonly emergencyShare?: number;
  /** Two-wheeler: leans harder into turns. */
  readonly twoWheeler?: boolean;
  /**
   * Ridden astride (v6.2.0, the original's `leanShare`): leans into its turns the original way, `leanOf(sim)` × this
   * (1 a bike, 0.4 a snowmobile, 0.12 a quad), followed at `LEAN_FOLLOW` / s and capped at `MAX_LEAN`, and can be
   * tipped over (`tipOver`). Overrides `twoWheeler`'s lean.
   */
  readonly leanShare?: number;
}

/** Complete traffic population & driver behaviour data for `TrafficSystem`. */
export interface TrafficProfile {
  readonly archetypes: Readonly<Record<TrafficArchetype, TrafficArchetypeDef>>;
  /** Weighted spawn mix for moving traffic (`[archetype, weight]`, weights summing to ~1). */
  readonly mix: ReadonlyArray<readonly [TrafficArchetype, number]>;
  /** Archetypes picked uniformly for parked cars. */
  readonly parkable: readonly TrafficArchetype[];
  /** Random paint pool for archetypes without their own livery. */
  readonly streetPaints: readonly number[];
  /** Geometry used by `attachVehicleArchetypes` for agents whose archetype has none. */
  readonly fallbackArchetype: TrafficArchetype;
  readonly driverTraits: Readonly<Record<DriverTrait, DriverTraitTune>>;
  /** Weighted driver trait shares (`[trait, share]`). */
  readonly driverTraitShares: ReadonlyArray<readonly [DriverTrait, number]>;
  /** Trait of police / emergency drivers and the fallback for unknown traits. */
  readonly defaultTrait: DriverTrait;
  /** Cruise speed (m/s) of emergency responders. */
  readonly emergencySpeed: number;
}

/** Neutral profile: one generic `car` archetype in varied street paints, every driver `normal`. */
export const DEFAULT_TRAFFIC_PROFILE: TrafficProfile = {
  archetypes: { car: {} },
  mix: [['car', 1]],
  parkable: ['car'],
  streetPaints: [0xc8342b, 0x2f6fc0, 0xd9d6cc, 0xe8b923, 0x3d7a4a, 0x1f2328, 0x8a8f96, 0x7a2f5a, 0xc86a2b],
  fallbackArchetype: 'car',
  driverTraits: {
    normal: { cruise: 1.0, turn: 1.0, gap: 1.0, amber: 7.0, react: [0, 0], honkPlayer: 1.5, honkSlow: 12, drift: 0, overtakes: false, hit: [0.55, 0.25], rage: [0.15, 0.15] },
  },
  driverTraitShares: [['normal', 1]],
  defaultTrait: 'normal',
  emergencySpeed: 17.0,
};

export function rollDriverTrait(r: number, profile: TrafficProfile = DEFAULT_TRAFFIC_PROFILE): DriverTrait {
  let acc = 0;
  for (const [t, share] of profile.driverTraitShares) {
    acc += share;
    if (r < acc) return t;
  }
  return profile.defaultTrait;
}

export function rollRageOutcome(trait: DriverTrait, r: number, profile: TrafficProfile = DEFAULT_TRAFFIC_PROFILE): RageOutcome {
  const [chase, blows] = profile.driverTraits[trait]?.rage ?? [0, 0];
  return r < chase ? 'chase' : r < chase + blows ? 'blows' : 'argue';
}

export function trafficPaintHex(
  archetype: TrafficArchetype,
  rand: () => number,
  profile: TrafficProfile = DEFAULT_TRAFFIC_PROFILE,
): number {
  const paint = profile.archetypes[archetype]?.paint;
  if (typeof paint === 'number') return paint;
  if (paint) return paint[Math.floor(rand() * paint.length)];
  const pool = profile.streetPaints;
  return pool[Math.floor(rand() * pool.length)];
}

export function pickTrafficArchetype(
  mix: ReadonlyArray<readonly [TrafficArchetype, number]>,
  rand: () => number,
): TrafficArchetype {
  let r = rand();
  for (const [arch, w] of mix) {
    r -= w;
    if (r <= 0) return arch;
  }
  return mix[mix.length - 1][0];
}

export interface ParkingSpotDef {
  x: number;
  z: number;
  heading: number;
  /**
   * The map's own vehicle parked here (v6.2.0; Curbside's `parking[].archetype`, e.g. Northridge's snowmobiles): one
   * of this archetype stands here from the start and only here (`home`), in `paint` if given; the other parked cars
   * never take the spot.
   */
  archetype?: TrafficArchetype;
  paint?: number;
}

export interface SirenSource {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export type TrafficIncidentEvent =
  | { kind: 'honk'; agent: TrafficAgent }
  | { kind: 'alarm'; agent: TrafficAgent }
  | { kind: 'rageStart'; agent: TrafficAgent }
  | { kind: 'bailOut'; agent: TrafficAgent; x: number; z: number; yaw: number }
  /**
   * v6.3.0: the car burnt down and blew up this step (1:1 original `stepDamage`: smoke at 60%, fire at 20%, the
   * blast 4.44 s later). It is a charred wreck from now on; the game does the blast (`BLASTS.car`).
   */
  | { kind: 'wrecked'; agent: TrafficAgent; x: number; z: number }
  /** v6.3.0: its driver gets out of a burning car (the original's `ejectDriver` for any AI car on fire). */
  | { kind: 'fireBail'; agent: TrafficAgent; x: number; z: number; yaw: number };

/** Somewhere a car has been sent (`TrafficSystem.dispatch`) or someone it follows (`TrafficSystem.pursue`). */
export interface TrafficCall {
  /** The roads there, the one it stops on last. Empty while pursuing. */
  route: RoadEdge[];
  /** Where on the last road it stops (0..1). */
  stopT: number;
  /** What it was sent to. */
  readonly x: number;
  readonly z: number;
  /** It has pulled up. */
  onScene: boolean;
  /** Seconds since it was sent, and standing still near the end. */
  age: number;
  held: number;
  /** Lane offset to pass what lies in the road at `t` of the last road, m, or null. */
  pass: { t: number; offset: number } | null;
  /** Seconds left of driving down the middle past a queue. */
  squeeze: number;
  follow: TrafficAgent | null;
}

export interface DispatchOptions {
  /** Where it sets off from, m from (`fromX`, `fromZ`): out of the player's sight. Default 60 to 130. */
  fromX: number;
  fromZ: number;
  minR?: number;
  maxR?: number;
  /** Metres before the target it stops (negative: past it, going round it). Default 0, alongside. */
  short?: number;
  /** It runs its siren: faster, through red lights, and others make way. */
  emergency?: boolean;
  /** Farthest the target may be from a road, m. Default 14. */
  maxOff?: number;
}

export interface TrafficAgent {
  id: number;
  archetype: TrafficArchetype;
  paintHex: number;
  edge: RoadEdge;
  nextEdge: RoadEdge | null;
  t: number; // 0..1 along edge
  speed: number;
  maxSpeed: number;
  x: number;
  z: number;
  yaw: number;
  yawRate: number;
  steerAngle: number;
  roll: number;
  pitch: number;
  isPolice: boolean;
  /** True for emergency responders on an active call (`emergencySpeed`, flashing sirens). */
  emergency: boolean;
  /** True when parked unoccupied at the kerb or in a car park (stealable, smashable, car-alarm-equipped!). */
  parked: boolean;
  /** True while a driver is inside the vehicle. */
  occupied: boolean;
  /** Health (`damage.health`). */
  hp: number;
  /** Burnt out and blown up (`damage.wrecked`): a charred wreck. Setting it false also puts any fire out. */
  wrecked: boolean;
  /**
   * v6.3.0: the 1:1 original damage state (`physics/vehicleDamage.ts`): health, fire, wreck, blame, burst tyres
   * (`flat` / `pull`, `stepVehicle`'s `tyres`). `hp`, `maxHp` and `wrecked` read and write it.
   */
  damage: DamageState;
  /** Age and grime, 0 showroom .. 1 a rusting beater (rolled per car: `carWear`). */
  wear: number;
  /** Seconds since it blew up (its flames die down over 6 s, it smoulders to 25 s). */
  wreckAge: number;
  /** A stung driver (a stinger) stamps on the brake and sits this long more, s. */
  stall: number;
  trait: DriverTrait;
  /** Optional GTA V-style driver personality (`src/ai/pedestrianAI.ts`, P11). */
  personality?: DriverPersonality;
  laneOffset: number;
  overtaking: boolean;
  reactTimer: number;
  heldTimer: number;
  honkCooldown: number;
  panicTimer: number;
  rageTimer: number;
  alarmTimer: number;
  hazards: boolean;
  /** On its way somewhere, by road (`dispatch`, `pursue`), or null. It drives in traffic like any other car. */
  call: TrafficCall | null;
  /** Borrowed by a scripted game scene (e.g. a medic call-out or street race) so upkeep will not recycle it. */
  sceneLocked: boolean;
  /** Driving with headlights killed (e.g. the blackout crew van: only brake/reflector glints show). */
  lightsOut?: boolean;
  /** Road closed in front of it while it stands there, m (road works): whoever goes round goes round that too. */
  siteAhead?: number;
  /** Stood on the verge, clear of the lane: whoever drives past need not wait for it. */
  offRoad?: boolean;
  braking: boolean;
  inTurn: boolean;
  turnU: number;
  turnLen: number;
  turnExitT: number;
  p0x: number; p0z: number;
  p1x: number; p1z: number;
  p2x: number; p2z: number;
  /** Max health for this archetype (`healthFor`, default 100). */
  maxHp: number;
  /** Physics state (`stepVehicle`): mirrored from lane motion, authoritative while `loose`. */
  sim: VehicleState;
  /** On physics (woken by a hit) rather than lane-following. */
  loose: boolean;
  /** Seconds since it was woken. */
  looseTime: number;
  /** Recovery driver: seconds left reversing out of a stuck spot, and the lane it's heading back to. */
  recoverReverse: number;
  recoverStuck: number;
  recoverEdge: RoadEdge | null;
  recoverT: number;
  recoverRefresh: number;
  /** A ridden vehicle's lean as it follows its target (uncapped; `roll` is it drawn, capped), rad. */
  lean: number;
  /** A bike knocked over in a crash: lies on its side (`TIPPED_ROLL`, raised `TIPPED_LIFT`), scraping to a stop. */
  tipped: boolean;
  /** The map's own spot this vehicle belongs to (`ParkingSpotDef.archetype`), or null. */
  home: ParkingSpotDef | null;
  /** A map-owned vehicle that was taken (`takeParked`): out of the world from then on. */
  away: boolean;
  /**
   * 6.6.1 recovery driver state: forward (1) or backing out (-1), seconds in that leg, the steer it last gave
   * (eased: no flip-flopping), and the circling watch (yaw turned and where the window began, s into it). A driver
   * that can't get back to its lane gives up (`recoverGaveUp`): it stops with its hazards on until it's recycled.
   */
  recoverGear: number;
  recoverLeg: number;
  recoverSteer: number;
  recoverTurned: number;
  recoverWinX: number;
  recoverWinZ: number;
  recoverWinT: number;
  recoverCircles: number;
  recoverGaveUp: boolean;
}

/**
 * One vehicle. A class, so that V8 keeps its seventy fields in fixed places: as an object literal with accessors in it,
 * every read of `x` or `speed` was a look-up by name in a table, and every write made a boxed number.
 */
class Agent implements TrafficAgent {
  paintHex = 0xffffff;
  nextEdge: RoadEdge | null = null;
  t = 0.5;
  speed = 0.5;
  maxSpeed = 0.5;
  yawRate = 0;
  steerAngle = 0;
  roll = 0;
  pitch = 0;
  isPolice = false;
  emergency = false;
  parked = false;
  occupied = false;
  damage = createDamage(100);
  wreckAge = 0;
  stall = 0;
  trait: DriverTrait = '';
  personality: DriverPersonality | undefined = undefined;
  laneOffset = 2.6;
  overtaking = false;
  reactTimer = 0;
  heldTimer = 0;
  honkCooldown = 0;
  panicTimer = 0;
  rageTimer = 0;
  alarmTimer = 0;
  hazards = false;
  call: TrafficCall | null = null;
  sceneLocked = false;
  siteAhead = 0;
  offRoad = false;
  braking = false;
  inTurn = false;
  turnU = 0;
  turnLen = 1;
  turnExitT = 0.15;
  p0x: number;
  p0z: number;
  p1x: number;
  p1z: number;
  p2x: number;
  p2z: number;
  sim: VehicleState;
  loose = false;
  looseTime = 0;
  recoverReverse = 0;
  recoverStuck = 0;
  recoverEdge: RoadEdge | null = null;
  recoverT = 0;
  recoverRefresh = 0;
  lean = 0;
  tipped = false;
  away = false;
  recoverGear = 1;
  recoverLeg = 0;
  recoverSteer = 0;
  recoverTurned = 0;
  recoverWinX: number;
  recoverWinZ: number;
  recoverWinT = 0;
  recoverCircles = 0;
  recoverGaveUp = false;

  constructor(
    public id: number,
    public archetype: TrafficArchetype,
    public edge: RoadEdge,
    public x: number,
    public z: number,
    public yaw: number,
    public home: ParkingSpotDef | null,
    public wear: number,
  ) {
    this.p0x = this.p1x = this.p2x = this.recoverWinX = x;
    this.p0z = this.p1z = this.p2z = this.recoverWinZ = z;
    this.sim = createVehicleState(x, z, yaw);
  }

  get hp(): number {
    return this.damage.health;
  }

  set hp(v: number) {
    this.damage.health = v;
  }

  get maxHp(): number {
    return this.damage.maxHealth;
  }

  set maxHp(v: number) {
    this.damage.maxHealth = v;
  }

  get wrecked(): boolean {
    return this.damage.wrecked;
  }

  set wrecked(v: boolean) {
    this.damage.wrecked = v;
    if (!v) this.damage.burning = false;
  }
}

/** A car that was already on the road when the player came in from somewhere else ({@link TrafficSystem.arrive}). */
export interface ArrivingCar {
  archetype: TrafficArchetype;
  paint: number;
  x: number;
  z: number;
  /** The way it is going, and how fast, m/s. */
  yaw: number;
  speed: number;
  /** On a call, with its siren on. */
  emergency?: boolean;
}

/** Per-archetype physics for woken traffic (a game's handling tables); defaults to the reference sedan. */
export interface TrafficPhysicsTables {
  /** Return `undefined` for an archetype you have no data for: it falls back to a generic sedan. */
  specFor?: (archetype: TrafficArchetype) => VehicleSpec | undefined;
  bodyFor?: (archetype: TrafficArchetype) => CarBody | undefined;
  healthFor?: (archetype: TrafficArchetype) => number | undefined;
  /**
   * A woken car's step, right after `stepVehicle` (before its walls): the game's ramps (`rideRamps`), landing
   * damage. `landed`: the landing speed `stepVehicle` returned (0 if none). A woken car is drawn at `sim.y`
   * while that is above the ground (pitched by `rampBodyPitch`).
   */
  afterStep?: (agent: TrafficAgent, landed: number) => void;
  /**
   * A woken car's step, just before its walls (v6.6.0: the game's knockable street furniture and snappable poles,
   * original `Knockables.step` / `Poles.step`, which run before the static collision so a snapped pole lets it through).
   */
  beforeWalls?: (agent: TrafficAgent) => void;
  /** A woken car's extra statics after its walls (a game's ramp solids); `from`: where it was before the step. */
  collideExtra?: (agent: TrafficAgent, from: { readonly x: number; readonly z: number }) => void;
  /** The ground under a woken car (`stepVehicle`'s `ground`: loose ground, snow), or undefined for tarmac. */
  groundFor?: (agent: TrafficAgent) => { readonly grip: number; readonly top: number } | undefined;
  /** A woken car hit a wall or another car (`other`) at `impact` m/s (a game throws a bike's rider off: `tipOver`). */
  onCrash?: (agent: TrafficAgent, impact: number, other?: TrafficAgent) => void;
  /** Archetypes rolled clean (fleets; `carWear`'s `keptClean`), default `KEPT_CLEAN`. */
  keptClean?: readonly string[];
}

const NO_CONTROLS: VehicleControls = { throttle: 0, steer: 0, handbrake: false };
/** A driver that gave up: foot on the brake where it stands. */
const GAVE_UP: VehicleControls = { throttle: -1, steer: 0, handbrake: true };
/**
 * 6.6.1: lane-following cars never drive into another vehicle's body (any car, parked or woken, and the game's
 * `externalBodies`: the player's car, the police): a step that would deepen an overlap with a body inflated by
 * BODY_MARGIN is not taken. Held like that BLOCK_GIVE_UP s by something that won't move (a parked or woken car in the
 * road, a wreck, or a car held by it in turn), it gives up: recycled out of view, else woken to back out round it.
 */
const BODY_MARGIN = 0.14;
const BLOCK_GIVE_UP = 4;
/** A car comes onto the road at least this far from a junction, m. */
const SPAWN_JUNCTION_GAP = 13;
/** Turning back harder than this (the cosine between the two roads) isn't a turn anyone takes by choice. */
const HAIRPIN = -0.77;
/** Stood in a junction this long, s, a car is put elsewhere if nobody can see it, else backs out of it. */
const BOX_GIVE_UP = 9;
/** Stood this far from the middle of the road, a car is off it, m. */
export const OFF_ROAD = 4.6;
/** Is `b` stood in the road for good, as far as whoever is behind it can tell? */
function standsInRoad(b: TrafficAgent): boolean {
  return b.speed < 0.3 && !b.parked && (b.wrecked || !b.occupied || b.hazards || b.sceneLocked || b.recoverGaveUp || b.call?.onScene === true);
}

function reachOf(a: TrafficAgent): number {
  return (a.sim.body ?? CAR_BODY).reach;
}

/** A driver waits this long behind something stood in the lane, s, then goes round if nothing comes for this far, m. */
const ROUND_AFTER = 2.2;
const ROUND_CLEAR = 36;
const ROUND_ROOM = 2.5;
/** On a road this wide, m, or less, cars at the kerb stand partly in the lane: how far ahead a driver sees them, the gap he leaves, and the least he keeps off the road's middle. */
const KERB_ROOM_ROAD = 13;
const KERB_SIGHT = 46;
const KERB_GAP = 0.6;
const KERB_LEAST = 1.2;
/** A car following another (`pursue`) stops this far behind it, middle to middle, m. */
const PULL_UP_BEHIND = 8.5;
/** Stood still this long out of view, s (longer than a red light), a car is put elsewhere. */
const HOPELESS_AFTER = 24;
/** A woken car keeps the junction it had for this long, s. */
const LOOSE_KEEPS_CLAIM = 3;
const ROUND_GIVE_UP = 12;
/** Cars this near the player count toward `metresPerCar`, m. */
const NEAR_RANGE = 126;
/** Two roads leaving a junction closer together than this (the cosine of 35°) are side by side. */
const SIDE_BY_SIDE = 0.82;
/** Two roads this far apart have their lanes clear of each other, m. */
const ARM_CLEAR = 7;
/** Out of the player's view beyond this, m: a hopeless car is recycled instead of worked free. */
const UNSEEN_RANGE = 70;
/** Body reach over which other drivers see a vehicle as a point per circle (the original's `LONG_REACH`). */
const LONG_REACH = CAR_BODY.reach + 0.3;
/** A woken car flying higher than this passes over the lane cars (vehicleContacts' CLEARANCE), m. */
const CLEARANCE_Y = 1.1;
/** Spatial buckets for the body checks: cells this size (> twice the longest reach), in a table this big. */
const CELL = 16;
const CELL_TABLE = 1024;
/**
 * The recovery driver (6.6.1): a leg backing out lasts at least REVERSE_MIN s; circling (more than a turn in
 * CIRCLE_WINDOW s for under CIRCLE_SPAN m) backs it out, and a second time or RECOVER_GIVE_UP s without its lane it
 * gives up. Its steering eases toward what it wants at STEER_EASE per s.
 */
const REVERSE_MIN = 1;
/** A lane further off than this is not one to go back to, m. */
const RECOVER_REACH = 30;
const CIRCLE_WINDOW = 8;
const CIRCLE_SPAN = 12;
const RECOVER_GIVE_UP = 30;
const STEER_EASE = 5;
/** A lane car's yaw follows its motion with its forward part at least this fast, m/s (creeping sideways doesn't slew it). */
const YAW_FLOOR_SPEED = 3;
/** Rear-axle steering only from this speed, m/s (standing, a nudge sideways doesn't swing a bus round). */
const PIVOT_MIN_SPEED = 0.5;
/** A siren's pull-over is held this long after it passes, s (no in-and-out weaving as it goes by). */
const SIREN_HOLD = 1.2;

/** Deepest overlap of two bodies' circles at these poses, each grown by `margin`, m (≤ 0: apart). */
export function bodyOverlap(
  ax: number, az: number, ah: number, ab: CarBody,
  bx: number, bz: number, bh: number, bb: CarBody,
  margin = 0,
): number {
  const reach = ab.reach + bb.reach + 2 * margin;
  if (Math.abs(ax - bx) > reach || Math.abs(az - bz) > reach) return -1;
  const afx = Math.sin(ah), afz = Math.cos(ah);
  const bfx = Math.sin(bh), bfz = Math.cos(bh);
  const touch = ab.radius + bb.radius + 2 * margin;
  let worst = -Infinity;
  for (let i = 0; i < ab.offsets.length; i++) {
    const px = ax + afx * ab.offsets[i];
    const pz = az + afz * ab.offsets[i];
    for (let j = 0; j < bb.offsets.length; j++) {
      const dx = px - (bx + bfx * bb.offsets[j]);
      const dz = pz - (bz + bfz * bb.offsets[j]);
      const o = touch - Math.sqrt(dx * dx + dz * dz);
      if (o > worst) worst = o;
    }
  }
  return worst;
}
/** A stung driver's foot on the brake. */
const STALL_BRAKE: VehicleControls = { throttle: -1, steer: 0, handbrake: false };
/** A woken car rejoins its lane once this close to it (m), this square to it (rad) and its tyres have bitten. */
const REJOIN_CROSS = 0.6;
const REJOIN_ANGLE = 0.22;
/** A woken car with a driver crawls back to its lane at this speed, m/s. */
const RECOVER_SPEED = 6;

function wrapAngle(a: number): number {
  let d = a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function prepGeo(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  src.dispose();
  return g;
}

function buildFallbackCarBodyGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lower = new THREE.BoxGeometry(1.88, 0.50, 4.24);
  lower.translate(0, 0.46, 0);
  parts.push(prepGeo(lower));
  const hood = new THREE.BoxGeometry(1.74, 0.20, 1.45);
  hood.rotateX(0.06);
  hood.translate(0, 0.74, 1.24);
  parts.push(prepGeo(hood));
  const trunk = new THREE.BoxGeometry(1.76, 0.22, 1.05);
  trunk.translate(0, 0.76, -1.48);
  parts.push(prepGeo(trunk));
  const roof = new THREE.BoxGeometry(1.48, 0.08, 1.62);
  roof.translate(0, 1.28, -0.18);
  parts.push(prepGeo(roof));
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

function buildFallbackTrimAndWheelsGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cab = new THREE.BoxGeometry(1.54, 0.46, 1.92);
  cab.translate(0, 1.02, -0.18);
  parts.push(prepGeo(cab));
  const grille = new THREE.BoxGeometry(1.24, 0.22, 0.08);
  grille.translate(0, 0.46, 2.13);
  parts.push(prepGeo(grille));
  const diff = new THREE.BoxGeometry(1.52, 0.16, 0.10);
  diff.translate(0, 0.28, -2.12);
  parts.push(prepGeo(diff));
  for (const [wx, wz] of [[-0.90, 1.32], [0.90, 1.32], [-0.90, -1.30], [0.90, -1.30]] as const) {
    const t = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
    t.rotateZ(Math.PI * 0.5);
    t.translate(wx, 0.34, wz);
    parts.push(prepGeo(t));
  }
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return merged;
}

interface ArchetypeBatch {
  archetype: string;
  mesh: THREE.InstancedMesh;
  agentIndices: number[];
  brakingAttr: THREE.InterleavedBufferAttribute;
  sirenAttr: THREE.InterleavedBufferAttribute;
  steerAttr: THREE.InterleavedBufferAttribute;
  wheelRollAttr: THREE.InterleavedBufferAttribute;
  wheelRadius: number;
  wheelAngles: Float32Array;
  headlightAttr: THREE.InterleavedBufferAttribute;
  /** Per instance (wear, damage, seed, charred): the wear shader's input (`applyCarWear`). */
  wearAttr: THREE.InterleavedBufferAttribute;
}

/** Placeholder edge for parked cars on a graph that has no road edges at all. */
const NULL_EDGE: RoadEdge = { id: -1, from: -1, to: -1, length: 1, dx: 0, dz: 1, speedLimit: 0, roadWidth: 0 };

// --- Overtaking (speeders) -------------------------------------------------------------------------
/** Oncoming traffic must be at least this many seconds away (closing speed) before an overtake starts. */
export const OVERTAKE_START_TTC = 6.5;
/** An in-progress overtake is aborted when oncoming traffic gets this close in time-to-meet. */
export const OVERTAKE_ABORT_TTC = 3.4;
const OVERTAKE_START_CLEAR_DIST = 70;
const OVERTAKE_ABORT_CLEAR_DIST = 32;
/** Merge back once the overtaken car is this far behind us along the lane. */
const OVERTAKE_MERGE_AHEAD = 7.5;
const OVERTAKE_MIN_EDGE_LEFT = 45;
/** Overtakes must be finished (or are aborted) this far before the end of the road / next junction. */
const OVERTAKE_END_CLEAR_DIST = 30;
const OPPOSING_LANE_OFFSET = -2.4;

// --- Junction box arbitration -----------------------------------------------------------------------
/** Lead cars within this distance of a junction (>= 3 arms) request its reservation. */
const JUNCTION_CLAIM_DIST = 28;
/** The least a car the player took is respawned from them when no spot is free in the asked range (`takeAgent`). */
const TAKEN_MIN_R = 40;
/** Safety valve: a reservation held this long (stuck holder) is force-released. */
const JUNCTION_MAX_HOLD_SEC = 15;

interface JunctionMove {
  approach: RoadEdge;
  exit: RoadEdge | null;
}

interface JunctionState {
  /** Agents currently allowed inside the junction box, with the movement each was granted. */
  holders: Map<number, JunctionMove>;
  /** Waiting agent ids in arrival order (first come, first served). */
  queue: number[];
}

type TurnKind = 'straight' | 'right' | 'left';

/** Classify the movement `inE -> outE` (right = towards the driving side, `(-dz, dx)`). */
function turnKind(inE: RoadEdge, outE: RoadEdge | null): TurnKind {
  if (!outE) return 'straight';
  if (inE.dx * outE.dx + inE.dz * outE.dz > 0.86) return 'straight';
  const side = outE.dx * -inE.dz + outE.dz * inE.dx;
  return side > 0.5 ? 'right' : 'left'; // U-turns count as left (they cross the opposing lanes)
}

/**
 * Two junction movements may share the box iff they come from the same approach (they follow each
 * other), or from directly opposing approaches with neither turning left (their paths never cross).
 */
function movesCompatible(aIn: RoadEdge, aOut: RoadEdge | null, bIn: RoadEdge, bOut: RoadEdge | null): boolean {
  if (aIn.id === bIn.id) return true;
  const opposing = aIn.dx * bIn.dx + aIn.dz * bIn.dz < -0.86;
  return opposing && turnKind(aIn, aOut) !== 'left' && turnKind(bIn, bOut) !== 'left';
}

// --- Where a road ends ------------------------------------------------------------------------------
/** A road that leads nowhere but to its end (shut, dead, or out to another map), from the last junction on. */
interface RoadEnd {
  /** Its pieces on the way in, the last one first, and metres of road from the end of each to the dead end. */
  readonly edges: RoadEdge[];
  readonly left: number[];
  length: number;
  /** Shut by a barrier: turned round well before it. */
  readonly closed: boolean;
  /** Only this map's end of it. */
  readonly onward: boolean;
  /** Who is turning round there, or next to (agent index, -1 nobody): one at a time. */
  turner: number;
}

/** A car turning round in the road: its way round, laid along the road's bends, and how far along it is. */
interface TurnRound {
  readonly plan: RoadTurn;
  readonly end: RoadEnd;
  /** Metres from the start of it to the dead end. */
  readonly left: number;
  /** Metres it drives in all: the turn, and on along its lane to where that runs straight. */
  length: number;
  at: number;
  /** Seconds before it rolls again (changing gear), and held up. */
  shift: number;
  held: number;
}

/** A driver sees the sign and turns this far before a barrier, m, and never comes nearer the end of any road than END_GAP. */
const SIGN_ROOM = 6;
const END_GAP = 1.5;
/** From this far off it picks its moment to turn, m. */
const TURN_SIGHT = 60;
/** Turning round: forward and back at most this fast, how hard it pulls and brakes, m/s², and the time a change of gear takes, s. */
const TURN_SPEED = 3.4;
const TURN_BACK_SPEED = 2;
const TURN_PULL = 2.2;
const TURN_GEAR = 0.35;
/** Held up by something in its way this long, s, it gives the turn up. */
const TURN_GIVE_UP = 9;
/** Knocked off its lane this near the end of a road, a car goes for the lane back out, m. */
const TOO_NEAR_END = 12;
/** A vehicle reaching further than this from its middle does not go up a dead end by choice, m. */
const TOO_LONG = 3.4;

/**
 * The step in hand for the car being driven: what each part of it (`wantSpeed`, `lookRound`, `overtake`,
 * `giveWay`, `moveOver`, `advance`, `pose`) leaves for the next. One object filled again for every car, so a step
 * makes nothing for the garbage collector.
 */
class DriveStep {
  dt = 0.5;
  simTime = 0.5;
  player: THREE.Vector3 | null = null;
  tune: DriverTraitTune = DEFAULT_TRAFFIC_PROFILE.driverTraits[DEFAULT_TRAFFIC_PROFILE.defaultTrait];
  panicking = false;
  /** The way it points. */
  hdx = 0.5;
  hdz = 0.5;
  /** How fast it may go, everything considered so far, m/s. */
  speed = 0.5;
  /** Metres of its road left. */
  distToEnd = 0.5;
  /** How much further out its nose is than a car's, m. */
  longer = 0.5;
  /** The least it leaves to a car ahead, from where it follows one, and how far it looks, m. */
  stopGap = 0.5;
  followDist = 0.5;
  scan = 0.5;
  /** Metres to where it turns round (its road ends), or Infinity; and whether that is on the piece of road it is on. */
  toTurn = Infinity;
  lastPiece = false;
  /** It is keeping to a lane offset of its own (`offset`), past something (`goingRound`: which agent, or -1). */
  aside = false;
  offset = 0.5;
  goingRound = -1;
  /** The agent it is overtaking, or -1. */
  passing = -1;
  heldByPlayer = false;
  yieldingToSiren = false;
  /** Alongside a car it gave up overtaking. */
  abortHold = false;

  // What it saw of the other cars.
  /** Seconds until, and metres to, the nearest oncoming car. */
  oncomingTtc = Infinity;
  oncomingAlong = Infinity;
  /** The nearest car it is held up behind, and how far ahead that is, m. */
  slowLeader: TrafficAgent | null = null;
  slowLeaderFwd = Infinity;
  /** Something stood in its lane for good. */
  standing: TrafficAgent | null = null;
  /** Cars queued in its own lane up to the junction. */
  sameLaneAhead = 0;
  blockedBySlowCar = false;
  /** Nobody is between it and the junction. */
  leadOnApproach = true;
  vergeTaken = false;
  yieldingToCross = false;

  // Before it moved, for a step that turns out to be blocked, and for the look of it.
  prevOffset = 0.5;
  prevSpeed = 0.5;
  wanderGain = 0.5;
  /** Where it points if nothing limits how fast it turns. */
  desiredYaw = 0.5;
}

/** The original's population upkeep: new traffic placed per call (`TRAFFIC_SPAWNS_PER_CALL`)... */
export const FAR_RESPAWNS_PER_BEAT = 4;
/** ...every this many seconds (its `maintainTimer`). */
export const FAR_RESPAWN_BEAT = 0.25;

export class TrafficSystem {
  readonly agents: TrafficAgent[] = [];
  private readonly scene: THREE.Scene;
  private readonly bodyMesh: THREE.InstancedMesh;
  private readonly cabinMesh: THREE.InstancedMesh;
  private readonly headLightMesh: THREE.InstancedMesh;
  private readonly tailLightMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();

  archetypeBatches: ArchetypeBatch[] = [];
  private readonly uNight = uniform(0);
  private readonly uSirenPhase = uniform(0);
  private castShadowsEnabled = true;
  private seededAroundPlayer = false;
  private recycleCursor = 0;
  /**
   * Cars brought back from far off round the player, as the original's population upkeep: at most
   * {@link FAR_RESPAWNS_PER_BEAT} every {@link FAR_RESPAWN_BEAT} s (a token bucket topped up by the frame's dt).
   * Until 6.14.1 every car out past 140 m came back in the same frame: after a crossing (or any long move) the
   * whole pool landed on the few roads in reach at once (dozens of cars on a bridge round the arrival).
   */
  private farRespawnTokens = FAR_RESPAWNS_PER_BEAT;
  /** Per edge: does it run on (through shape nodes only) into a dead end? (Lazily filled.) */
  private readonly intoDeadEnd = new Map<RoadEdge, boolean>();
  /** Where roads end, by the pieces that only lead there. */
  private readonly ends = new Map<RoadEdge, RoadEnd>();
  /** Each car turning round there; and what the turn takes, by vehicle and road width. */
  private readonly rounds: (TurnRound | null)[];
  private readonly roadPoint = { x: 0.5, z: 0.5, dx: 0.5, dz: 0.5 };
  private readonly turnPlans = new Map<string, RoadTurn>();
  private readonly turnSpot: TurnSpot = { x: 0.5, z: 0.5, turn: 0.5, lock: 0.5, at: 0.5, back: false };
  private readonly turnNext: TurnSpot = { x: 0.5, z: 0.5, turn: 0.5, lock: 0.5, at: 0.5, back: false };
  private parkingCursor = 0;
  private rngState = 20261213;
  /** Archetypes, spawn mix, liveries & driver traits driving this system. */
  readonly profile: TrafficProfile;
  private parkingSpots: ParkingSpotDef[] = [];
  private readonly pendingEvents: TrafficIncidentEvent[] = [];
  private readonly externalRng: (() => number) | null;
  private disposed = false;

  /** Per-agent overtake target id (-1 = none) and aborted-overtake target still alongside (-1 = none). */
  private readonly overtakeTarget: Int32Array;
  private readonly overtakeAbortFrom: Int32Array;
  /** Junction reservation bookkeeping (unsignalised nodes only). */
  private readonly junctions = new Map<number, JunctionState>();
  private readonly heldJunction: Int32Array;
  private readonly heldSince: Float64Array;
  private readonly waitingJunction: Int32Array;
  /** Distinct neighbouring nodes per node (junctions with >= 3 arms need arbitration). */
  private readonly nodeArms: Int32Array;
  private readonly sideTracks: ReadonlySet<RoadEdge>;
  private readonly armsClear = new Map<RoadEdge, number>();
  private readonly metresPerCar: number;
  private readonly guests: { readonly archetypes: readonly TrafficArchetype[]; readonly each: number } | null;
  /** The last this many moving cars are the `always` ones. */
  private readonly services: number;
  private laneAtX = Number.NaN;
  private laneAtZ = Number.NaN;
  private laneNear = 0;
  /** Seconds each agent has been yielding to cross traffic (breaks symmetric yield deadlocks). */
  private readonly crossYieldTimer: Float32Array;
  /**
   * 6.6.2 smooth lane changes (`laneShift.ts`): each agent's planned shift, the offset it last wrote (a write from
   * elsewhere, e.g. a car put back on its lane, re-settles the plan there) and how much of a distracted driver's
   * wander is on (eased in and out, so it never jumps).
   */
  private readonly laneShifts: LaneShift[];
  private readonly laneWritten: Float64Array;
  private readonly wanderGain: Float32Array;
  private readonly shiftUndo: LaneShift = createLaneShift();
  private readonly waitFrame: Int32Array;
  private frame = 0;
  /** Simulation clock used for junction hold time-outs. */
  private clock = 0;
  private readonly specFor: (archetype: TrafficArchetype) => VehicleSpec;
  private readonly bodyFor: (archetype: TrafficArchetype) => CarBody;
  private readonly healthFor: (archetype: TrafficArchetype) => number;
  private readonly afterStep: ((agent: TrafficAgent, landed: number) => void) | null;
  private readonly beforeWalls: ((agent: TrafficAgent) => void) | null;
  private readonly collideExtra: ((agent: TrafficAgent, from: { readonly x: number; readonly z: number }) => void) | null;
  private readonly groundFor: ((agent: TrafficAgent) => { readonly grip: number; readonly top: number } | undefined) | null;
  private readonly onCrash: ((agent: TrafficAgent, impact: number, other?: TrafficAgent) => void) | null;
  /** Does the game do anything of its own in a woken car's step? */
  private readonly hooked: boolean;
  private readonly keptClean: readonly string[];
  /** Cars' looks rolled so far (the original's `wearRolls`: a hashed counter, the same cars each run). */
  private wearRolls = 0;
  /** Sim time of the last `update` (blame for the player's hits). */
  private simTime = 0;
  private readonly fromScratch = { x: 0, z: 0 };
  private readonly contact: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };

  /** Optional callback returning true when pedestrians are crossing at the far end of `edgeId` (so cars yield!). */
  /** Optional driver response to a wreck ahead, before the ordinary hard stop. */
  wreckApproach?: (distance: number, speed: number, caution: number) => number;
  crossingBusyPredicate: ((edgeId: number) => boolean) | null = null;
  /** Optional callback returning false when a traffic signal at `(x, z)` has lost power (4-way stop fallback). */
  signalLivePredicate: ((x: number, z: number) => boolean) | null = null;
  /**
   * Roads shut for now (a parade, a fallen crane): ordinary traffic turns off before them and nothing new appears on
   * them. What is on one already drives on out; cars on a call go through. Where there is no other way, the road is used.
   */
  readonly closedRoads = new Set<RoadEdge>();
  /** External siren vehicles (e.g. active duty police cruisers) that AI traffic pulls over for within `40 m`! */
  sirenSources: SirenSource[] = [];
  /**
   * 6.6.1: the game's other vehicles (the player's car, driven or left; police cars; wrecks), with their `body`.
   * Lane-following cars stop short of them rather than drive into them (contacts are the game's to resolve).
   */
  externalBodies: readonly VehicleState[] = [];
  /** Seconds each agent has been held short of a body (`BODY_MARGIN`), and by which (agent index, -2 external, -1 none). */
  private readonly blockTime: Float32Array;
  /** Seconds stood in a junction (`BOX_GIVE_UP`). */
  private readonly boxTime: Float32Array;
  /** Seconds waited at a dead-signal 4-way stop before taking a turn. */
  private readonly fourWayStop: Float32Array;
  private readonly fourWayNode: Int32Array;
  /** Seconds each driven car has stood still (`HOPELESS_AFTER`). */
  private readonly stillFor: Float32Array;
  /** What each agent is going round (agent index, -1 nothing), and how long it has waited to, or been at it, s. */
  private readonly roundWhat: Int32Array;
  private readonly roundWait: Float32Array;
  private readonly blockerOf: Int32Array;
  /** Where it drives for the cars at the kerb (`besideParked`), and when it looks again, s. */
  private readonly kerbOffset: Float64Array;
  private readonly kerbLook: Float32Array;
  /** Seconds left of each agent's pull-over for a siren (`SIREN_HOLD`). */
  private readonly sirenHold: Float32Array;
  /** Body-check buckets (rebuilt each update): first agent per cell, and the next in its cell. */
  private readonly cellHead = new Int32Array(CELL_TABLE);
  private readonly cellNext: Int32Array;
  /**
   * Where every car is and which way it points, side by side in memory: each driver looks at every other car every
   * step, and nearly all of them are out of its sight on this alone. Infinitely far off for a car nobody drives round
   * (parked at the kerb). Kept in step with the agents during an update (`sight`): each moves only in its own turn.
   */
  private readonly sightX: Float64Array;
  private readonly sightZ: Float64Array;
  private readonly sightYaw: Float64Array;
  private readonly sightSin: Float64Array;
  private readonly sightCos: Float64Array;
  private readonly now = new DriveStep();
  /** The furthest any vehicle's body reaches from its middle, m (this update). */
  private longestReach = 0;
  /** Sirens heard this update (the first `sirenCount`; the rest are kept to fill again). */
  private readonly sirens: SirenSource[] = [];
  private sirenCount = 0;
  private readonly lanePoint = { x: 0.5, z: 0.5 };
  /** What a car on physics is steering back to its lane with, the roads near it, and a wall's push: written afresh for each. */
  private readonly steerBack: VehicleControls = { throttle: 0.5, steer: 0.5, handbrake: false };
  private readonly nearRoads: RoadEdge[] = [];
  private readonly pushed: ResolveResult = { x: 0.5, z: 0.5, hit: false, normalX: 0.5, normalZ: 0.5, penetration: 0.5, hitId: null, hitTag: null };
  private playerX = Number.NaN;
  private playerZ = Number.NaN;
  /** v6.6.2: the GLB batches draw only cars within `drawRadius` of this point (0: all; {@link setDrawRange}). */
  private drawFocusX = 0;
  private drawFocusZ = 0;
  private drawRadius = 0;
  /** Moving cars, then parked ones, the pool was built with (the slots {@link setDensity} chooses from). */
  readonly movingCapacity: number;
  readonly parkedCapacity: number;
  /** 1 for a car {@link setDensity} put away (it comes back when the density rises again). */
  private readonly dormant: Uint8Array;
  /**
   * Cars the player took ({@link takeAgent}) that had nowhere free to go: put away off the world until a spot
   * clears, so the car the player now drives is never left standing at the kerb as well.
   */
  private readonly awaitingSpot = new Set<TrafficAgent>();
  private activeMoving: number;
  private activeParked: number;

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 24,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
    opts: {
      /** Vehicle archetypes, mix & driver traits (defaults to the neutral `DEFAULT_TRAFFIC_PROFILE`). */
      profile?: TrafficProfile;
      parkedCount?: number;
      /**
       * No more moving cars about the player than one to this many metres of lane there (0, the default: as many as
       * there are). For maps with few roads, where a city's worth of cars is one long queue.
       */
      metresPerCar?: number;
      parkingSpots?: readonly ParkingSpotDef[];
      /**
       * v6.6.2: a kerbside spot this system lays out itself (along the long, wide roads) where this returns true is
       * left out: something stands there (a palm, a lamp, a bin; Low Key's palms grew through parked trucks). The
       * map's own `parkingSpots` are taken as they are.
       */
      parkingBlocked?: (x: number, z: number, heading: number) => boolean;
      /**
       * Archetypes that may come in by road with the player ({@link arrive}), and how many of one kind at most: room
       * is kept to draw them, whatever this town's own mix is. Costs nothing drawn until they come.
       */
      guests?: { readonly archetypes: readonly TrafficArchetype[]; readonly each: number };
      /** Archetypes there is always one of on the road (a town's ambulance, its fire engine), for {@link dispatch}. */
      always?: readonly TrafficArchetype[];
      seed?: number;
      /** Injectable RNG (e.g. `() => seeded.next()`); defaults to the internal LCG seeded by `seed`. */
      rng?: () => number;
      physics?: TrafficPhysicsTables;
    } = {},
  ) {
    this.scene = scene;
    this.externalRng = opts.rng ?? null;
    // Per-archetype physics tables are game data; an archetype missing from them falls back to a generic sedan.
    const phys = opts.physics;
    this.specFor = (a) => phys?.specFor?.(a) ?? SEDAN;
    this.bodyFor = (a) => phys?.bodyFor?.(a) ?? CAR_BODY;
    this.healthFor = (a) => phys?.healthFor?.(a) ?? 100;
    this.keptClean = phys?.keptClean ?? KEPT_CLEAN;
    this.afterStep = phys?.afterStep ?? null;
    this.beforeWalls = phys?.beforeWalls ?? null;
    this.collideExtra = phys?.collideExtra ?? null;
    this.groundFor = phys?.groundFor ?? null;
    this.onCrash = phys?.onCrash ?? null;
    this.hooked = Boolean(phys && (phys.afterStep || phys.beforeWalls || phys.collideExtra || phys.groundFor || phys.onCrash));
    if (opts.seed) this.rngState = opts.seed >>> 0;
    this.profile = opts.profile ?? DEFAULT_TRAFFIC_PROFILE;
    const profile = this.profile;

    // The map's own vehicles keep their spots; everyone else parks in the rest.
    const homes = (opts.parkingSpots ?? []).filter((p) => p.archetype !== undefined);
    if (opts.parkingSpots && opts.parkingSpots.length > 0) {
      this.parkingSpots.push(...opts.parkingSpots.filter((p) => p.archetype === undefined));
    }
    this.nodeArms = new Int32Array(graph.nodes.length);
    {
      const arms = graph.nodes.map(() => new Set<number>());
      for (const e of graph.edges) {
        arms[e.from]?.add(e.to);
        arms[e.to]?.add(e.from);
      }
      for (let k = 0; k < arms.length; k++) this.nodeArms[k] = arms[k].size;
    }
    this.sideTracks = this.findSideTracks();
    this.findRoadEnds();
    for (let ei = 0; ei < graph.edges.length; ei++) {
      const e = graph.edges[ei];
      if (e.from > e.to || e.roadWidth < 11 || e.style === 'causeway' || this.wantsRoomToTurn(e)) continue;
      const isCurvedPiece = Boolean(graph.nodes[e.from]?.shape || graph.nodes[e.to]?.shape);
      const fracs = e.length >= 32 ? [0.30, 0.52, 0.72] : (isCurvedPiece && e.length >= 14 ? [0.5] : null);
      if (!fracs) continue;
      for (const frac of fracs) {
        for (const side of [1, -1] as const) {
          const pos = graph.lanePosition(e, frac, side * (e.roadWidth * 0.5 - 1.1));
          const heading = Math.atan2(e.dx, e.dz) + (side < 0 ? Math.PI : 0);
          if (opts.parkingBlocked?.(pos.x, pos.z, heading)) continue;
          this.parkingSpots.push({ x: pos.x, z: pos.z, heading });
        }
      }
    }

    // Moving cars need road edges; parked cars need parking spots or edges to stand on.
    const hasEdges = graph.edges.length > 0;
    const movingCount = hasEdges ? Math.min(count, graph.edges.length) : 0;
    const parkedCount = hasEdges || this.parkingSpots.length > 0 ? (opts.parkedCount ?? 0) : 0;
    const n = movingCount + parkedCount + homes.length;
    this.movingCapacity = this.activeMoving = movingCount;
    this.parkedCapacity = this.activeParked = parkedCount;
    this.dormant = new Uint8Array(n);
    this.sightX = new Float64Array(n).fill(Infinity);
    this.sightZ = new Float64Array(n);
    this.sightYaw = new Float64Array(n);
    this.sightSin = new Float64Array(n);
    this.sightCos = new Float64Array(n).fill(1);

    this.overtakeTarget = new Int32Array(n).fill(-1);
    this.overtakeAbortFrom = new Int32Array(n).fill(-1);
    this.heldJunction = new Int32Array(n).fill(-1);
    this.heldSince = new Float64Array(n);
    this.waitingJunction = new Int32Array(n).fill(-1);
    this.crossYieldTimer = new Float32Array(n);
    this.laneShifts = Array.from({ length: n }, () => createLaneShift(2.6));
    this.laneWritten = new Float64Array(n).fill(NaN);
    this.wanderGain = new Float32Array(n);
    this.waitFrame = new Int32Array(n);
    this.blockTime = new Float32Array(n);
    this.boxTime = new Float32Array(n);
    this.fourWayStop = new Float32Array(n);
    this.fourWayNode = new Int32Array(n).fill(-1);
    this.stillFor = new Float32Array(n);
    this.roundWhat = new Int32Array(n).fill(-1);
    this.roundWait = new Float32Array(n);
    this.blockerOf = new Int32Array(n).fill(-1);
    this.kerbOffset = new Float64Array(n).fill(2.6);
    this.kerbLook = new Float32Array(n);
    this.sirenHold = new Float32Array(n);
    this.cellNext = new Int32Array(n).fill(-1);
    this.rounds = new Array<TurnRound | null>(n).fill(null);
    this.metresPerCar = opts.metresPerCar ?? 0;
    this.guests = opts.guests ?? null;
    this.services = opts.always?.length ?? 0;

    const bodyGeo = buildFallbackCarBodyGeo();
    const bodyMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.62 });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.bodyMesh.name = 'traffic-fallback-body';
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const cabinGeo = buildFallbackTrimAndWheelsGeo();
    const cabinMat = new THREE.MeshStandardNodeMaterial({ color: 0x161c26, roughness: 0.24, metalness: 0.65 });
    this.cabinMesh = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
    this.cabinMesh.castShadow = true;
    this.cabinMesh.frustumCulled = false;
    this.cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const hlGeo = new THREE.BoxGeometry(1.58, 0.14, 0.08);
    hlGeo.translate(0, 0.56, 2.13);
    const hlMat = new THREE.MeshStandardNodeMaterial({ color: 0xf8fbff, emissive: 0xffe4b5, emissiveIntensity: 2.2 });
    this.headLightMesh = new THREE.InstancedMesh(hlGeo, hlMat, n);
    this.headLightMesh.frustumCulled = false;
    this.headLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const tlGeo = new THREE.BoxGeometry(1.62, 0.13, 0.08);
    tlGeo.translate(0, 0.58, -2.13);
    const tlMat = new THREE.MeshStandardNodeMaterial({ color: 0xff2222, emissive: 0xff1e1e, emissiveIntensity: 2.0 });
    this.tailLightMesh = new THREE.InstancedMesh(tlGeo, tlMat, n);
    this.tailLightMesh.frustumCulled = false;
    this.tailLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const isParkedSlot = i >= movingCount;
      const home = i >= movingCount + parkedCount ? homes[i - movingCount - parkedCount] : null;
      const edge = hasEdges
        ? graph.edges[Math.floor((i / Math.max(1, movingCount)) * graph.edges.length) % graph.edges.length]
        : NULL_EDGE;
      const t = 0.2 + ((i * 0.37) % 0.55);
      const archetype: TrafficArchetype = home
        ? home.archetype!
        : isParkedSlot
        ? profile.parkable[Math.floor(this.rand() * profile.parkable.length)]
        : opts.always?.[movingCount - 1 - i] ?? pickTrafficArchetype(profile.mix, () => this.rand());
      const def = profile.archetypes[archetype];
      const isPolice = def?.police === true;
      const emergencyShare = def?.emergencyShare ?? 0;
      const emergency = !isParkedSlot && emergencyShare > 0 && this.rand() < emergencyShare;
      const paintHex = home?.paint ?? trafficPaintHex(archetype, () => this.rand(), profile);
      const trait: DriverTrait = isPolice || emergency ? profile.defaultTrait : rollDriverTrait(this.rand(), profile);
      const tune = this.traitTune(trait);

      let x = 0, z = 0, yaw = 0;
      if (home) {
        x = home.x;
        z = home.z;
        yaw = home.heading;
      } else if (isParkedSlot && this.parkingSpots.length > 0) {
        const sp = this.parkingSpots[(i * 19) % this.parkingSpots.length];
        x = sp.x;
        z = sp.z;
        yaw = sp.heading;
      } else {
        const pos = graph.lanePosition(edge, t, 2.6);
        x = pos.x;
        z = pos.z;
        yaw = Math.atan2(edge.dx, edge.dz);
      }

      const baseMax = emergency ? profile.emergencySpeed : edge.speedLimit * (0.78 + (i % 4) * 0.06) * tune.cruise;

      const ag = new Agent(i, archetype, edge, x, z, yaw, home, carWear(archetype, wearRoll(this.wearRolls++), this.keptClean));
      ag.paintHex = paintHex;
      ag.t = t;
      ag.speed = isParkedSlot ? 0 : baseMax * 0.72;
      ag.maxSpeed = baseMax;
      ag.isPolice = isPolice;
      ag.emergency = emergency;
      ag.parked = isParkedSlot;
      ag.occupied = !isParkedSlot;
      ag.trait = trait;
      this.agents.push(ag);
      ag.sim.body = this.bodyFor(archetype);
      ag.maxHp = ag.hp = this.healthFor(archetype);
      this.mirrorSim(ag);
      this.col.setHex(paintHex);
      this.bodyMesh.setColorAt(i, this.col);
    }
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;

    scene.add(this.bodyMesh, this.cabinMesh, this.headLightMesh, this.tailLightMesh);
    this.syncMeshes(0);
  }

  private rand(): number {
    if (this.externalRng) return this.externalRng();
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /** Tuning of `trait` (unknown traits fall back to the profile's `defaultTrait`). */
  traitTune(trait: DriverTrait): DriverTraitTune {
    const traits = this.profile.driverTraits;
    return traits[trait] ?? traits[this.profile.defaultTrait];
  }

  consumeEvents(): TrafficIncidentEvent[] {
    if (this.pendingEvents.length === 0) return [];
    return this.pendingEvents.splice(0, this.pendingEvents.length);
  }

  updateAgentPaint(a: TrafficAgent, hex: number): void {
    a.paintHex = hex;
    this.col.setHex(hex);
    this.bodyMesh.setColorAt(a.id, this.col);
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;
    // The GLB batches take each car's paint every frame (`syncMeshes`: their slots are packed per frame).
  }

  /**
   * A recycled car is a fresh one (v6.3.0): full health, no fire, whole tyres, nobody's blame, its look rolled
   * again (the original's `restyle` re-rolls a recycled car's wear).
   */
  mend(a: TrafficAgent): void {
    resetDamage(a.damage, this.healthFor(a.archetype));
    a.wreckAge = 0;
    a.stall = 0;
    a.wear = carWear(a.archetype, wearRoll(this.wearRolls++), this.keptClean);
  }

  /**
   * Hurt `a` by `damage` (1:1 original `applyDamage`: at 20% of its health it catches fire for good and burns down
   * to a blast; the `wrecked` event comes when it goes up), the player's doing if `byPlayer` (blame for 10 s). A
   * parked car's alarm goes off; a driver may panic, rage or bail out.
   */
  damageAgent(a: TrafficAgent, damage: number, impactSpeed = 0, byPlayer = true): void {
    if (a.wrecked) return;
    applyDamage(a.damage, damage);
    if (byPlayer && damage > 0) markPlayerHit(a.damage, this.simTime);
    if (a.damage.burning) return;

    if (a.parked || !a.occupied) {
      if (impactSpeed > 2.5 || damage >= 12) {
        if (a.alarmTimer <= 0) this.pendingEvents.push({ kind: 'alarm', agent: a });
        a.alarmTimer = 10.0;
        a.hazards = true;
      }
      return;
    }

    if (!byPlayer || (impactSpeed < 4.5 && damage < 18)) return;
    if (a.rageTimer > 0 || a.panicTimer > 0) return;

    const [panicShare, rageShare] = this.traitTune(a.trait).hit;
    const roll = this.rand();
    if (roll < panicShare) {
      a.panicTimer = 10.0;
      a.reactTimer = 0;
      this.pendingEvents.push({ kind: 'honk', agent: a });
    } else if (roll < panicShare + rageShare && !a.isPolice) {
      a.rageTimer = 12.0;
      a.reactTimer = 0;
      a.inTurn = false;
      this.pendingEvents.push({ kind: 'rageStart', agent: a });
    } else if (!a.isPolice) {
      a.occupied = false;
      a.speed = 0;
      a.hazards = true;
      const sideX = a.x - Math.cos(a.yaw) * 1.85;
      const sideZ = a.z + Math.sin(a.yaw) * 1.85;
      this.pendingEvents.push({ kind: 'bailOut', agent: a, x: sideX, z: sideZ, yaw: a.yaw });
    }
  }

  attachVehicleArchetypes(
    geometries: Map<string, THREE.BufferGeometry>,
    decalsTex: THREE.Texture | null = null,
  ): void {
    if (this.disposed) return;
    for (const b of this.archetypeBatches) {
      b.mesh.removeFromParent();
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
      b.mesh.dispose(); // frees instanceMatrix / instanceColor GL buffers (r186: only on the mesh dispose event)
    }
    this.archetypeBatches = [];

    const buckets = new Map<string, number[]>();
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const key = geometries.has(a.archetype)
        ? a.archetype
        : geometries.has(this.profile.fallbackArchetype)
          ? this.profile.fallbackArchetype
          : [...geometries.keys()][0];
      if (!key) continue;
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(i);
    }
    if (buckets.size === 0) return;
    for (const kind of this.guests?.archetypes ?? []) if (geometries.has(kind) && !buckets.has(kind)) buckets.set(kind, []);

    // Remove hidden fallback boxes from the scene so shader prewarm doesn't compile unused pipelines.
    this.bodyMesh.visible = false;
    this.cabinMesh.visible = false;
    this.headLightMesh.visible = false;
    this.tailLightMesh.visible = false;
    this.bodyMesh.removeFromParent();
    this.cabinMesh.removeFromParent();
    this.headLightMesh.removeFromParent();
    this.tailLightMesh.removeFromParent();

    // One for every model: what differs from car to car comes from its attributes. (One each: a shader build each.)
    const mat = this.createArchetypeMaterial(decalsTex);
    for (const [arch, agentIndices] of buckets) {
      const baseGeo = geometries.get(arch)!;
      const geo = baseGeo.clone();
      const count = agentIndices.length + (this.guests?.archetypes.includes(arch) ? this.guests.each : 0);

      // Per-instance car state interleaved in ONE instanced buffer: (brake, siren, steer, headlight) and the wear
      // shader's (wear, damage, seed, charred), plus wheel cosine/sine/hub height.
      // Keeping all three attributes together stays within WebGPU's 8 vertex buffers.
      const state = new THREE.InstancedInterleavedBuffer(new Float32Array(count * 11), 11, 1).setUsage(THREE.DynamicDrawUsage);
      const brakingAttr = new THREE.InterleavedBufferAttribute(state, 1, 0);
      const sirenAttr = new THREE.InterleavedBufferAttribute(state, 1, 1);
      const steerAttr = new THREE.InterleavedBufferAttribute(state, 1, 2);
      const headlightAttr = new THREE.InterleavedBufferAttribute(state, 1, 3);
      const wearAttr = new THREE.InterleavedBufferAttribute(state, 4, 4);
      for (let k = 0; k < count; k++) headlightAttr.setX(k, 1);
      geo.setAttribute('aCarState', new THREE.InterleavedBufferAttribute(state, 4, 0));
      geo.setAttribute('aWear', wearAttr);
      const wheelRollAttr = new THREE.InterleavedBufferAttribute(state, 3, 8);
      geo.setAttribute('aWheelRoll', wheelRollAttr);
      const wheelRadius = baseGeo.userData.wheelRadius ?? 0;
      const wheelAngles = new Float32Array(count);

      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.castShadow = this.castShadowsEnabled;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < count; k++) {
        this.col.setHex(k < agentIndices.length ? this.agents[agentIndices[k]].paintHex : 0xffffff);
        mesh.setColorAt(k, this.col);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.scene.add(mesh);
      this.archetypeBatches.push({ archetype: arch, mesh, agentIndices, brakingAttr, sirenAttr, steerAttr, headlightAttr, wearAttr, wheelRollAttr, wheelRadius, wheelAngles });
    }
    this.syncMeshes(0);
  }

  /**
   * The node material of the archetype batches: paint from the per-instance colour (+ decal atlas), per-part
   * roughness / metalness, head/tail/brake/siren emission and front-wheel steering from per-instance attributes.
   */
  private createArchetypeMaterial(decalsTex: THREE.Texture | null): CarPartMaterial {
    const mat = new CarPartMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.55 });
    mat.name = `fe-glb-traffic-${decalsTex ? 'dec' : 'plain'}`;
    const carState = attribute('aCarState', 'vec4');
    mat.steerNode = carState.z;
    mat.wheelRollNode = attribute('aWheelRoll', 'vec3');
    mat.colorNode = carPartColor(instancePaint(), decalsTex);
    mat.roughnessNode = perPart({ [PART.paint]: 0.24, [PART.glass]: 0.08, [PART.tyre]: 0.88, [PART.trim]: 0.55 }, materialRoughness);
    mat.metalnessNode = perPart({ [PART.paint]: 0.24, [PART.glass]: 0.85, [PART.tyre]: 0.04 }, materialMetalness);
    const night = this.uNight;
    const phase = this.uSirenPhase;
    const lit = varying(carState, 'vCarState');
    const head = lit.w;
    const brake = lit.x;
    const siren = lit.y;
    mat.emissiveNode = perPartEmissive({
      [PART.headlight]: vec3(1.0, 0.94, 0.78).mul(night.mul(3.4).add(1.2)).mul(head),
      [PART.taillight]: vec3(1.0, 0.08, 0.06).mul(night.mul(1.5).add(0.85).mul(head).add(brake.mul(3.8))),
      [PART.sirenBlue]: vec3(0.15, 0.52, 1.0).mul(step(0.0, phase).mul(siren).mul(6.8).add(0.25)),
      [PART.sirenRed]: vec3(1.0, 0.12, 0.14).mul(step(phase, 0.0).mul(siren).mul(6.8).add(0.25)),
    });
    // v6.3.0, 1:1 original `CAR_WEAR_GLSL`: grime, rust, scratches and dents; a charred shell once it blew up.
    applyCarWear(mat, varying(attribute('aWear', 'vec4'), 'vCarWear'), decalsTex !== null);
    declareTwinShape(mat, mat.name, { nodes: [night, phase], textures: decalsTex ? [decalsTex] : [] });
    mat.userData.prePassSkipColor = true;
    setShadowCut(mat, NO_CUT);
    return mat;
  }

  /**
   * A game's own car visuals (v6.4.0): `pose` adds a body pose (springs, hops) on top of each car's lane / physics
   * pose before its instance matrix is written; `lamps` gives the brake lights and lamps (0..1) instead of the built-in
   * `braking` / occupied flags. With hooks set, the built-in body roll and pitch of four-wheelers are left out
   * (ridden vehicles keep their lean, every car its ramp pitch).
   */
  visualHooks: {
    /** Optional view test for GLB instances after range culling. Has no effect on simulation or wheel phase. */
    visible?(a: TrafficAgent, worldY: number): boolean;
    pose?(a: TrafficAgent, o: THREE.Object3D): void;
    lamps?(a: TrafficAgent): { brake: number; head: number } | null;
  } | null = null;

  /** Rewrite every car's instance (pose, lamps, wear) now: once per render frame when {@link visualHooks} are set. */
  refreshVisuals(): void {
    this.syncMeshes(this.simTime);
  }

  /**
   * v6.6.2: draw only the cars within `radius` m of (`x`, `z`) (a game's view distance; 0 draws them all). The
   * GLB batches pack the cars in range into their first instances each frame, so an archetype with none in range
   * costs no draw and far cars no vertices. The simulation is unchanged.
   */
  setDrawRange(x: number, z: number, radius: number): void {
    this.drawFocusX = x;
    this.drawFocusZ = z;
    this.drawRadius = Math.max(0, radius);
  }

  /** Moving and parked cars in the world now (of {@link movingCapacity} / {@link parkedCapacity}). */
  get density(): { moving: number; parked: number } {
    return { moving: this.activeMoving, parked: this.activeParked };
  }

  /**
   * v6.6.2: how many of the pool's moving and parked cars are in the world (a quality tier's traffic; clamped to
   * the pool). Cars spread evenly over the pool are put away (`away`, off the world, not simulated or drawn) or
   * brought back, respawned out of the way `[70, 260]` m from (`cx`, `cz`) (the player). A car a scene holds
   * (`sceneLocked`) stays. The map's own vehicles (`home`) are not counted and never put away.
   */
  setDensity(moving: number, parked: number, cx = this.playerX, cz = this.playerZ): void {
    const mv = Math.max(0, Math.min(this.movingCapacity, Math.round(moving)));
    const pk = Math.max(0, Math.min(this.parkedCapacity, Math.round(parked)));
    const hasFocus = Number.isFinite(cx) && Number.isFinite(cz);
    const apply = (start: number, total: number, want: number, parkedGroup: boolean) => {
      for (let k = 0; k < total; k++) {
        const i = start + k;
        const a = this.agents[i];
        // Even spread: slot k is on when the running share steps up there.
        const on = Math.floor(((k + 1) * want) / total) > Math.floor((k * want) / total);
        if (!on && !this.dormant[i]) {
          // A taken car still waiting for a spot is simply left put away.
          if (this.awaitingSpot.delete(a)) {
            this.dormant[i] = 1;
            continue;
          }
          if (a.sceneLocked || a.call || a.away) continue;
          this.resetAgentClaims(a);
          if (a.loose) this.settle(a);
          a.away = true;
          a.x = a.z = 1e6;
          a.speed = 0;
          this.mirrorSim(a);
          this.dormant[i] = 1;
        } else if (on && this.dormant[i]) {
          this.dormant[i] = 0;
          a.away = false;
          const x = hasFocus ? cx : 0;
          const z = hasFocus ? cz : 0;
          if (parkedGroup) {
            this.recycleParkedNear(a, x, z, 70, 260);
            if (a.x === 1e6) this.recycleParkedNear(a, x, z, 0, 1e9);
          } else if (!this.recycleAgentNear(a, x, z, 70, 260)) {
            this.recycleAgentNear(a, x, z, 0, 1e9);
          }
          if (a.x === 1e6) {
            // Nowhere to put it: it stays away.
            a.away = true;
            this.dormant[i] = 1;
          }
        }
      }
    };
    apply(0, this.movingCapacity, mv, false);
    apply(this.movingCapacity, this.parkedCapacity, pk, true);
    this.activeMoving = mv;
    this.activeParked = pk;
  }

  /**
   * The indicator a lane-following car shows (1:1 original `laneDriver.indicate`): its next road's turn once it has
   * picked one (within `JUNCTION_CLAIM_DIST` of the junction) and through the turn: −1 left, +1 right, 0 straight.
   */
  signalOf(a: TrafficAgent): number {
    if (a.loose || a.parked || !a.occupied || a.wrecked) return 0;
    if (this.rounds[a.id]) return -1;
    if (!a.nextEdge) {
      // 6.6.2 (departure: the original's drivers only indicate turns): pulling out to overtake, back in, or over for
      // a siren, it indicates the way it's moving across for as long as the shift lasts. The offset is metres to the
      // right of the road's centre line, so a falling offset is a move to the left.
      const sh = this.laneShifts[a.id];
      if (!sh || !laneShifting(sh) || a.inTurn) return 0;
      const rate = laneShiftRate(sh);
      return Math.abs(sh.target - a.laneOffset) > 0.4 && Math.abs(rate) > 1e-3 ? (rate < 0 ? -1 : 1) : 0;
    }
    if (this.graph.nodes[a.edge.to]?.shape) return 0;
    const k = turnKind(a.edge, a.nextEdge);
    return k === 'left' ? -1 : k === 'right' ? 1 : 0;
  }

  setCastShadows(enabled: boolean): void {
    this.castShadowsEnabled = enabled;
    this.bodyMesh.castShadow = enabled;
    this.cabinMesh.castShadow = enabled;
    for (let i = 0; i < this.archetypeBatches.length; i++) {
      this.archetypeBatches[i].mesh.castShadow = enabled;
    }
  }

  /**
   * Send one of the town's `archetype` cars to (x, z) by road. It sets off out of sight, keeps to its lane, passes
   * queues down the middle when its siren is on (`emergency`), and pulls up (`call.onScene`). It is a car in traffic
   * throughout: it can be hit, shoved or stolen. Null when there is none free or no way there. {@link endCall} lets it go.
   */
  dispatch(archetype: TrafficArchetype, x: number, z: number, o: DispatchOptions): TrafficAgent | null {
    const lane = this.graph.nearestLane(x, z, o.maxOff ?? 14);
    if (!lane) return null;
    const { edge, side } = lane;
    const short = o.short ?? 0;
    const stopT = lane.t - short / edge.length;
    // Going past it needs road beyond it to stop on, and before it to move over.
    if (short < 0 && (stopT * edge.length > edge.length - 13 || lane.t * edge.length < 12)) return null;
    const minR = o.minR ?? 60;
    let car: TrafficAgent | null = null;
    let far = -1;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.archetype !== archetype || a.parked || a.home || a.sceneLocked || a.call || a.wrecked || a.damage.burning) continue;
      if (a.away && !this.dormant[i]) continue;
      const d = a.away ? 1e5 : hypot2(a.x - o.fromX, a.z - o.fromZ);
      if (d >= Math.min(minR, 50) && d > far) {
        far = d;
        car = a;
      }
    }
    const minT = Math.min(0.5, 11 / edge.length);
    const stop = THREE.MathUtils.clamp(stopT, minT, Math.max(0.5, 1 - 11 / edge.length));
    const offset = THREE.MathUtils.clamp(side > 0.5 ? side - 2.75 : side + 2.75, -0.6, 3.4);
    const pass = short < 0 ? { t: lane.t, offset } : null;
    if (!car) {
      // The only one is about already: from where it is, if it is on the right side of the road for it.
      for (const a of this.agents) {
        if (a.archetype !== archetype || a.parked || a.home || a.away || a.sceneLocked || a.call || a.wrecked || a.damage.burning || a.loose || a.inTurn || this.heldJunction[a.id] >= 0) continue;
        const route = this.graph.roadsBetween(a.edge, edge);
        if (!route || (a.edge === edge && a.t > stop - 0.1) || route.reduce((m, e) => m + e.length, 0) > 3.5 * (o.maxR ?? 130)) continue;
        a.nextEdge = null;
        a.emergency = o.emergency === true;
        a.call = { route, stopT: stop, x, z, onScene: false, age: 0, held: 0, pass, squeeze: 0, follow: null };
        return a;
      }
      return null;
    }
    const was = car.emergency;
    car.emergency = o.emergency === true;
    const maxR = o.maxR ?? 130;
    const { edges } = this.graph;
    let best: { from: RoadEdge; t: number; route: RoadEdge[] } | null = null;
    let bestLength = 3.5 * maxR;
    // The nearest by road of a handful, taken from all round.
    for (let k = 0, tried = 0; k < edges.length && tried < 14; k++) {
      this.recycleCursor = (this.recycleCursor + 17) % edges.length;
      // A stride of 17 misses roads when there are a multiple of 17 of them: step over by one each time round.
      const from = edges[(this.recycleCursor + Math.floor((k * 17) / edges.length)) % edges.length];
      const t = 0.3;
      const p = this.graph.lanePosition(from, t, 2.6);
      const d = hypot2(p.x - o.fromX, p.z - o.fromZ);
      if (d < minR || d > maxR || (from.style === 'causeway' && this.runsIntoDeadEnd(from))) continue;
      if (from === edge && t > stop - 0.1) continue;
      if (this.agents.some((b) => b !== car && (b.x - p.x) ** 2 + (b.z - p.z) ** 2 < 81)) continue;
      tried++;
      const route = this.graph.roadsBetween(from, edge);
      const length = route ? route.reduce((m, e) => m + e.length, 0) : Infinity;
      if (!route || length >= bestLength) continue;
      bestLength = length;
      best = { from, t, route };
    }
    if (best) {
      this.placeOnLane(car, best.from, best.t);
      car.away = false;
      car.call = { route: best.route, stopT: stop, x, z, onScene: false, age: 0, held: 0, pass, squeeze: 0, follow: null };
      return car;
    }
    car.emergency = was;
    return null;
  }

  /**
   * The player has come in from somewhere else with `cars` round them, on a road that is the same in both places:
   * they take the place of this town's own within `within` m of (x, z), each where it was, in the lane nearest that
   * way, and drive on. One of this town's plays each of them, become that kind of car if none of the kind is free
   * (`guests`). Returns how many made it; the rest had no road, or no room to be drawn.
   */
  arrive(cars: readonly ArrivingCar[], x: number, z: number, within: number): number {
    const free = (a: TrafficAgent, i: number): boolean =>
      i < this.movingCapacity && !a.parked && !a.home && !a.sceneLocked && !a.call && (!a.away || this.dormant[i] === 1);
    const theirs: TrafficAgent[] = [];
    for (let i = 0; i < this.movingCapacity; i++) {
      const a = this.agents[i];
      if (a.away || !free(a, i) || hypot2(a.x - x, a.z - z) >= within) continue;
      this.putAway(a);
      theirs.push(a);
    }
    // (Nor do others of this town's come in at once to make up the numbers.)
    this.farRespawnTokens = 0;
    const taken = new Set<TrafficAgent>();
    let made = 0;
    for (const c of cars) {
      const lane = this.laneAlong(c.x, c.z, c.yaw);
      if (!lane) continue;
      let same: TrafficAgent | null = null, other: TrafficAgent | null = null;
      let sameBy = 0, otherBy = 0;
      for (let i = 0; i < this.movingCapacity; i++) {
        const a = this.agents[i];
        if (taken.has(a) || !(theirs.includes(a) || free(a, i))) continue;
        // One nobody sees go: off the road already, or the furthest away.
        const by = a.away ? Infinity : hypot2(a.x - x, a.z - z);
        if (by <= within) continue;
        if (a.archetype === c.archetype) {
          if (by > sameBy) [same, sameBy] = [a, by];
        } else if (i < this.movingCapacity - this.services && by > otherBy) [other, otherBy] = [a, by];
      }
      const car = same ?? (other && this.become(other, c.archetype) ? other : null);
      if (!car) continue;
      taken.add(car);
      car.emergency = c.emergency === true;
      this.placeOnLane(car, lane.edge, lane.t);
      car.away = false;
      car.speed = Math.min(Math.max(0, c.speed), car.maxSpeed);
      this.updateAgentPaint(car, c.paint);
      made++;
    }
    for (const a of theirs) {
      if (taken.has(a)) continue;
      // This town's own go on elsewhere in it.
      if (this.recycleAgentNear(a, x, z, within, 1e9)) a.away = false;
      else this.dormant[a.id] = 1;
    }
    return made;
  }

  /** Make `a`, off the road or out of sight, another kind of car. False, and nothing changed, with no room to draw one. */
  private become(a: TrafficAgent, archetype: TrafficArchetype): boolean {
    if (this.archetypeBatches.length > 0) {
      const from = this.archetypeBatches.find((b) => b.agentIndices.includes(a.id));
      const to = this.archetypeBatches.find((b) => b.archetype === archetype);
      if (!to || to.agentIndices.length >= to.wheelAngles.length) return false;
      if (from) {
        const k = from.agentIndices.indexOf(a.id);
        from.agentIndices.splice(k, 1);
        from.wheelAngles.copyWithin(k, k + 1);
      }
      to.wheelAngles[to.agentIndices.length] = 0;
      to.agentIndices.push(a.id);
    }
    a.archetype = archetype;
    a.isPolice = this.profile.archetypes[archetype]?.police === true;
    a.sim.body = this.bodyFor(archetype);
    return true;
  }

  /** The road at (x, z) running the way of `yaw`, and where along it (null: none within 6 m). */
  private laneAlong(x: number, z: number, yaw: number): { edge: RoadEdge; t: number } | null {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    let found: { edge: RoadEdge; t: number } | null = null;
    let near = 6;
    for (const e of this.graph.edges) {
      if (e.dx * sin + e.dz * cos < 0.8) continue;
      const a = this.graph.nodes[e.from];
      const along = (x - a.x) * e.dx + (z - a.z) * e.dz;
      const off = Math.abs((z - a.z) * e.dx - (x - a.x) * e.dz) + Math.max(0, -along, along - e.length);
      if (off >= near) continue;
      near = off;
      found = { edge: e, t: THREE.MathUtils.clamp(along / Math.max(1e-6, e.length), 0, 1) };
    }
    return found;
  }

  /**
   * `car` goes on at (x, z) as it was, in the lane there nearest `yaw`: moved along a road that repeats itself. False,
   * and nothing changed, when the road is too far off or something stands there.
   */
  shift(car: TrafficAgent, x: number, z: number, yaw: number, speed: number): boolean {
    const lane = this.laneAlong(x, z, yaw);
    if (!lane || this.agents.some((b) => b !== car && !b.away && (b.x - x) ** 2 + (b.z - z) ** 2 < 25)) return false;
    this.placeOnLane(car, lane.edge, lane.t);
    car.speed = Math.min(Math.max(0, speed), car.maxSpeed);
    return true;
  }

  /** Send a car already on a call on to (x, z) from where it is. False, and nothing changed, when there is no way. */
  redirect(a: TrafficAgent, x: number, z: number, short = 0, maxOff = 18): boolean {
    const lane = this.graph.nearestLane(x, z, maxOff);
    if (!lane || !a.call || a.loose || a.inTurn) return false;
    const { edge } = lane;
    const minT = Math.min(0.5, 11 / edge.length);
    const stopT = THREE.MathUtils.clamp(lane.t - short / edge.length, minT, Math.max(0.5, 1 - 11 / edge.length));
    const next = a.nextEdge;
    let route: RoadEdge[] | null = null;
    if (edge === a.edge) {
      if (stopT > a.t + 2 / edge.length) route = [edge];
    } else if (next && this.heldJunction[a.id] === a.edge.to) {
      // Already let into the junction: on from the road it is turning into.
      const on = this.graph.roadsBetween(next, edge);
      route = on && [a.edge, ...on];
    } else {
      route = this.graph.roadsBetween(a.edge, edge);
      if (route) a.nextEdge = null;
    }
    if (!route) return false;
    a.call = { route, stopT, x, z, onScene: false, age: a.call.age, held: 0, pass: null, squeeze: 0, follow: null };
    return true;
  }

  /** Put `a` on `behind`'s road, `gap` m back, to follow it wherever it goes. */
  pursue(a: TrafficAgent, target: TrafficAgent, gap = 10): void {
    this.resetAgentClaims(a);
    a.edge = target.edge;
    a.t = Math.max(0, target.t - gap / Math.max(1, target.edge.length));
    a.nextEdge = null;
    a.inTurn = false;
    a.laneOffset = target.laneOffset;
    const p = this.graph.lanePosition(a.edge, a.t, a.laneOffset, this.lanePoint);
    a.x = p.x;
    a.z = p.z;
    a.yaw = Math.atan2(a.edge.dx, a.edge.dz);
    a.sceneLocked = false;
    this.settle(a);
    a.call = { route: [], stopT: 1, x: target.x, z: target.z, onScene: false, age: 0, held: 0, pass: null, squeeze: 0, follow: target };
  }

  /**
   * Stand `a` on `edge` at `t`, `offset` m to the driving side of its middle, for a scene (`sceneLocked`): it is there
   * on its lane too, so it drives on from there when the scene lets it go.
   */
  standOnLane(a: TrafficAgent, edge: RoadEdge, t: number, offset = 2.6): void {
    this.placeOnLane(a, edge, t);
    a.offRoad = offset > OFF_ROAD;
    const p = this.graph.lanePosition(edge, t, offset);
    a.x = p.x;
    a.z = p.z;
    a.laneOffset = offset;
    a.speed = 0;
    a.sceneLocked = true;
    this.settle(a);
  }

  /** The job is done: it drives on as ordinary traffic. */
  endCall(a: TrafficAgent): void {
    a.call = null;
    a.emergency = false;
    a.hazards = false;
    a.maxSpeed = a.edge.speedLimit * 0.85;
  }

  /** The next road of a car on a call; null leaves it to the usual choice. */
  private callEdge(a: TrafficAgent, call: TrafficCall): RoadEdge | null {
    const f = call.follow;
    if (f) {
      if (f.edge === a.edge) return f.nextEdge;
      if (f.edge.from === a.edge.to) return f.edge;
      return this.graph.roadsBetween(a.edge, f.edge)?.[1] ?? null;
    }
    let k = call.route.indexOf(a.edge);
    if (k < 0) {
      // Knocked off its way: find another from here.
      const again = this.graph.roadsBetween(a.edge, call.route[call.route.length - 1]);
      if (!again) return null;
      call.route = again;
      k = 0;
    }
    return call.route[k + 1] ?? null;
  }

  /** A car on a call: the speed it may do now, pulling up at the end. */
  private stepCall(a: TrafficAgent, call: TrafficCall, dt: number): number {
    call.age += dt;
    call.squeeze = Math.max(0, call.squeeze - dt);
    const f = call.follow;
    if (f && f.speed < 4) {
      // The one it follows is pulling up: behind it, not past it.
      const gap = f.edge === a.edge ? (f.t - a.t) * a.edge.length : f.edge.from === a.edge.to ? (1 - a.t) * a.edge.length + f.t * f.edge.length : -1;
      if (gap > 0 && gap < 60) {
        call.squeeze = 0;
        return Math.max(f.speed, Math.sqrt(2 * 5 * Math.max(0, gap - PULL_UP_BEHIND)));
      }
    }
    if (f || call.onScene) return call.onScene ? 0 : Infinity;
    // Close enough, and nothing moving: this is as far as it gets (but what goes past it has to get past).
    call.held = !call.pass && a.speed < 0.3 && hypot2(a.x - call.x, a.z - call.z) < 22 ? call.held + dt : 0;
    if (call.held > 2) call.onScene = true;
    const k = call.route.indexOf(a.edge);
    if (k < 0) return Infinity;
    // Metres of road left, over every road to go: it brakes in time however short the last one is.
    let left = -a.t * a.edge.length;
    for (let i = k; i < call.route.length - 1; i++) left += call.route[i].length;
    left += call.stopT * call.route[call.route.length - 1].length;
    if (a.inTurn && a.nextEdge) left -= a.turnU * a.turnLen;
    if (left < 0.6) {
      call.onScene = a.speed < 0.4;
      return 0;
    }
    return Math.sqrt(2 * 4.5 * left);
  }

  /** The lane offset a car on a call wants now, or null for the usual. */
  private callOffset(a: TrafficAgent, call: TrafficCall): number | null {
    const p = call.pass;
    if (p && a.edge === call.route[call.route.length - 1]) {
      const to = (p.t - a.t) * a.edge.length;
      if (to < 30 && to > -5.5) return p.offset;
    }
    return call.squeeze > 0 ? 0.1 : null;
  }

  /** The lane offset of a car going round something stood in its lane (`roundWhat`), or null for the usual. */
  private roundOffset(a: TrafficAgent, dt: number): number | null {
    const i = a.id;
    const w = this.roundWhat[i];
    if (w < 0) return null;
    const b = this.agents[w];
    this.roundWait[i] += dt;
    const along = (b.x - a.x) * a.edge.dx + (b.z - a.z) * a.edge.dz;
    if (b.away || !standsInRoad(b) || this.roundWait[i] > ROUND_GIVE_UP || along > 16 + reachOf(b) || along < -reachOf(a) - reachOf(b) - (b.siteAhead ?? 0) - 0.5) {
      this.roundWhat[i] = -1;
      this.roundWait[i] = 0;
      return null;
    }
    const n = this.graph.nodes[a.edge.from];
    const side = (b.x - n.x) * -a.edge.dz + (b.z - n.z) * a.edge.dx;
    const wide = (b.sim.body ?? CAR_BODY).halfWidth + (a.sim.body ?? CAR_BODY).halfWidth + 0.55;
    return THREE.MathUtils.clamp(side - wide, -2.6, 2.6);
  }

  private pickNextEdge(a: TrafficAgent, simTime: number): RoadEdge | null {
    const called = a.call ? this.callEdge(a, a.call) : null;
    if (called) return called;
    let outs = this.graph.outgoing.get(a.edge.to) ?? [];
    if (this.closedRoads.size > 0) {
      const open = outs.filter((e) => !this.closedRoads.has(e));
      if (open.length > 0) outs = open;
    }
    if (outs.length === 0) return null;
    const nonUturn = outs.filter((e) => e.to !== a.edge.from);
    let choices = nonUturn.length > 0 ? nonUturn : outs;
    // Not up a side track, nor hard back round into a road leaving beside this one, while there is another way; where
    // only a side track goes on, back the way it came.
    const open = nonUturn.filter((e) => !this.sideTracks.has(e));
    const easy = open.filter((e) => a.edge.dx * e.dx + a.edge.dz * e.dz > HAIRPIN);
    if (easy.length > 0) choices = easy;
    else if (open.length > 0) choices = open;
    else if (nonUturn.length > 0 && !this.sideTracks.has(a.edge) && this.sideTracks.has(nonUturn[0])) choices = outs.filter((e) => e.to === a.edge.from);
    // Nor up a road that only leads to a barrier or a dead end, while there are enough up there, or in a long vehicle.
    const worth = choices.filter((e) => this.mayGoUp(a, e));
    if (worth.length > 0) choices = worth;
    if (choices.length === 0) choices = outs;
    return choices[(a.id * 7 + Math.floor(simTime * 0.65)) % choices.length];
  }

  /**
   * How far before the end of `from` the curve into `next` starts, and how far along `next` it ends, m. A curved
   * road's last piece before a junction is only some 15 m long: a third of that would have cars wait inside the paths
   * of those turning past them, so at a junction the curve may take most of it.
   */
  private turnLead(from: RoadEdge, next: RoadEdge): number {
    const share = this.isArbitrated(from.to) ? 0.55 : 0.34;
    return Math.min(9.0, from.length * share, next.length * share);
  }

  /** Is there room for `a` past the junction ahead? One that would have to stop in the box waits at its line. */
  private exitHasRoom(a: TrafficAgent): boolean {
    const next = a.nextEdge;
    if (!next) return true;
    const lead = this.turnLead(a.edge, next);
    const p = this.graph.lanePosition(next, lead / Math.max(1, next.length), 2.6, this.lanePoint);
    const reach = (a.sim.body ?? CAR_BODY).reach;
    // The furthest off anything below can matter, whichever way the road runs.
    const far = reach + this.longestReach + 4;
    const { sightX, sightZ } = this;
    const px = p.x;
    const pz = p.z;
    for (let j = 0; j < sightX.length; j++) {
      const dx = sightX[j] - px;
      if (dx > far || dx < -far) continue;
      const dz = sightZ[j] - pz;
      if (dz > far || dz < -far) continue;
      const b = this.agents[j];
      if (b === a || b.away || b.parked || b.speed > 1.5) continue;
      const along = dx * next.dx + dz * next.dz;
      if (along < -4 || along > reach + (b.sim.body ?? CAR_BODY).reach + 1.5) continue;
      if (Math.abs(-dx * next.dz + dz * next.dx) < 2) return false;
    }
    return true;
  }

  /**
   * Roads wandering traffic keeps off: the lesser of two that leave a junction side by side (a hand-made map's doubled
   * tracks: the lanes of one run through the oncoming lanes of the other for tens of metres, and cars meet head on).
   */
  private findSideTracks(): Set<RoadEdge> {
    const g = this.graph;
    interface Run { edges: RoadEdge[]; from: number; to: number }
    const runs: Run[][] = g.nodes.map(() => []);
    for (let n = 0; n < g.nodes.length; n++) {
      if (g.nodes[n].shape) continue;
      for (const first of g.outgoing.get(n) ?? []) {
        const edges = [first];
        let e = first;
        while (g.nodes[e.to].shape && edges.length < 512) {
          const on = (g.outgoing.get(e.to) ?? []).find((o) => o.to !== e.from);
          if (!on) break;
          e = on;
          edges.push(e);
        }
        runs[n].push({ edges, from: n, to: e.to });
      }
    }
    const closed = new Set<RoadEdge>();
    const open = (r: Run): boolean => !closed.has(r.edges[0]);
    const close = (r: Run): void => {
      for (const e of r.edges) {
        closed.add(e);
        const back = g.reverseOf(e);
        if (back) closed.add(back);
      }
    };
    for (const list of runs) {
      for (let j = 1; j < list.length; j++) {
        for (let i = 0; i < j; i++) {
          const a = list[i].edges[0];
          const b = list[j].edges[0];
          if (!open(list[i]) || !open(list[j]) || a.dx * b.dx + a.dz * b.dz < SIDE_BY_SIDE) continue;
          close(b.roadWidth > a.roadWidth ? list[i] : list[j]);
          // A loop out and back over itself: neither.
          if (list[i].to === list[j].to && (this.nodeArms[list[i].to] <= 2 || this.nodeArms[list[i].from] <= 2)) {
            close(list[i]);
            close(list[j]);
          }
        }
      }
    }
    return closed;
  }

  /** Every road that leads nowhere else than to its end: where that is shut or dead, where only a side track goes on. */
  private findRoadEnds(): void {
    const g = this.graph;
    for (const last of g.edges) {
      if (this.sideTracks.has(last) || !g.reverseOf(last)) continue;
      const on = (g.outgoing.get(last.to) ?? []).filter((e) => e.to !== last.from);
      if (on.some((e) => !this.sideTracks.has(e))) continue;
      const node = g.nodes[last.to];
      const end: RoadEnd = { edges: [], left: [], length: 0, closed: node.closed === true, onward: node.onward === true, turner: -1 };
      for (let e: RoadEdge | undefined = last; e && !this.ends.has(e) && g.reverseOf(e); ) {
        end.edges.push(e);
        end.left.push(end.length);
        end.length += e.length;
        this.ends.set(e, end);
        const piece: RoadEdge = e;
        const arms: RoadEdge[] = g.outgoing.get(piece.from) ?? [];
        if (arms.length !== 2) break;
        const before = arms.find((o) => o.to !== piece.to);
        e = before && (g.reverseOf(before) ?? undefined);
      }
    }
  }

  /** Do cars turn round on `e` (nobody parks there)? */
  private wantsRoomToTurn(e: RoadEdge): boolean {
    const back = this.graph.reverseOf(e);
    for (const up of [e, back]) {
      const end = up && this.ends.get(up);
      if (end && !end.onward && end.left[end.edges.indexOf(up)] < TURN_SIGHT) return true;
    }
    return false;
  }

  /** The middle of the road and the way it runs `left` metres before its end `end`, round its bends as cars take them. */
  private roadBefore(end: RoadEnd, left: number): { x: number; z: number; dx: number; dz: number } {
    const { edges } = end;
    let k = 0;
    while (k + 1 < edges.length && left > end.left[k] + edges[k].length) k++;
    const e = edges[k];
    const out = this.roadPoint;
    const toGo = left - end.left[k];
    const come = e.length - toGo;
    const leadOut = k > 0 ? this.turnLead(e, edges[k - 1]) : 0;
    const leadIn = k + 1 < edges.length ? this.turnLead(edges[k + 1], e) : 0;
    const into = leadIn > 0 && come < leadIn ? edges[k + 1] : e;
    const on = leadOut > 0 && toGo < leadOut ? edges[k - 1] : e;
    const lead = into !== e ? leadIn : leadOut;
    if (into === on) {
      const n = this.graph.nodes[e.to];
      out.x = n.x - e.dx * toGo;
      out.z = n.z - e.dz * toGo;
      out.dx = e.dx;
      out.dz = e.dz;
      return out;
    }
    const n = this.graph.nodes[into.to];
    const u = (lead + (into !== e ? come : -toGo)) / (2 * lead);
    const v = 1 - u;
    out.x = n.x + lead * (on.dx * u * u - into.dx * v * v);
    out.z = n.z + lead * (on.dz * u * u - into.dz * v * v);
    const dx = into.dx * v + on.dx * u, dz = into.dz * v + on.dz * u;
    const l = hypot2(dx, dz);
    out.dx = dx / l;
    out.dz = dz / l;
    return out;
  }

  /** The end of the road `a` is on (or turning onto), if that is as far as it goes. */
  private endAhead(a: TrafficAgent): RoadEnd | null {
    const end = this.ends.get(a.inTurn && a.nextEdge ? a.nextEdge : a.edge);
    if (!end) return null;
    if (a.call) {
      // Sent past it, or on after someone who is.
      const { route, follow } = a.call;
      if (follow ? this.ends.get(follow.edge) !== end : route.length > 0 && !end.edges.includes(route[route.length - 1])) return null;
    }
    return end;
  }

  /** Metres of road between `a`'s middle and the end `end`. */
  private leftToEnd(a: TrafficAgent, end: RoadEnd): number {
    if (a.inTurn && a.nextEdge) {
      const k = end.edges.indexOf(a.nextEdge);
      return end.left[k] + a.nextEdge.length * (1 - a.turnExitT) + (1 - a.turnU) * a.turnLen;
    }
    return end.left[end.edges.indexOf(a.edge)] + (1 - a.t) * a.edge.length;
  }

  /** What turning round takes `a` on a road this wide. */
  private turnPlanOf(a: TrafficAgent, roadWidth: number): RoadTurn {
    const key = `${a.archetype} ${roadWidth}`;
    let plan = this.turnPlans.get(key);
    if (!plan) this.turnPlans.set(key, (plan = planRoadTurn({ ...this.turnBody(a), roadWidth })));
    return plan;
  }

  private turnBody(a: TrafficAgent): { reach: number; halfWidth: number; axle: number } {
    const { reach, halfWidth } = a.sim.body ?? CAR_BODY;
    return { reach, halfWidth, axle: this.pivotOf(a) || reach * 0.55 };
  }

  /** How far before the end of the road `a` starts to turn round, m. */
  private turnRoom(a: TrafficAgent, end: RoadEnd): number {
    return this.turnPlanOf(a, end.edges[0].roadWidth).ahead + END_GAP + (end.closed ? SIGN_ROOM : 0);
  }

  /** Would the driver of `a` turn into `e`? Only the odd one goes up a road that ends, and nobody where he could not turn. */
  private mayGoUp(a: TrafficAgent, e: RoadEdge): boolean {
    const end = this.ends.get(e);
    if (!end) return true;
    if (!end.onward && reachOf(a) > TOO_LONG) return false;
    if (end.length < this.turnRoom(a, end) - this.turnPlanOf(a, end.edges[0].roadWidth).behind + SPAWN_JUNCTION_GAP) return false;
    return this.carsUp(end, false) < (end.onward ? 6 : 1 + Math.floor(end.length / 250));
  }

  /** The cars on their way up to `end`, and with `both` those coming back too. */
  private carsUp(end: RoadEnd, both: boolean): number {
    let cars = 0;
    for (const b of this.agents) {
      if (b.away || b.parked) continue;
      if (this.ends.get(b.edge) === end) cars++;
      else if (both && end.edges.some((e) => e.from === b.edge.to && e.to === b.edge.from)) cars++;
    }
    return cars;
  }

  /** May a car appear at `t` of `edge`? Not on its way up to a road's end close by, nor at the end itself, nor where there are enough. */
  private mayAppear(a: TrafficAgent, edge: RoadEdge, t: number): boolean {
    const back = this.graph.reverseOf(edge);
    const up = this.ends.get(edge);
    const end = up ?? (back ? this.ends.get(back) : undefined);
    if (!end) return true;
    const left = up ? end.left[end.edges.indexOf(edge)] + (1 - t) * edge.length : end.left[end.edges.indexOf(back!)] + t * edge.length;
    if (left < (up ? this.turnRoom(a, end) + TURN_SIGHT : SPAWN_JUNCTION_GAP * 2)) return false;
    if (end.onward) return true;
    return !(up && reachOf(a) > TOO_LONG) && this.carsUp(end, true) < 2 + Math.floor(end.length / 150);
  }

  /** On a road that ends ahead: up to where it turns round, one at a time, the others waiting out of its way. */
  private approachEnd(a: TrafficAgent, now: DriveStep): void {
    now.toTurn = Infinity;
    now.lastPiece = false;
    const end = this.endAhead(a);
    if (!end) return;
    now.lastPiece = end.edges[0] === a.edge;
    const left = this.leftToEnd(a, end);
    const to = (now.toTurn = left - this.turnRoom(a, end));
    if (to > TURN_SIGHT + 40) return;
    const first = end.turner >= 0 ? this.agents[end.turner] : null;
    if (first && (first.away || first.loose || first.parked || first.sceneLocked || (this.rounds[first.id]?.end !== end && this.endAhead(first) !== end))) end.turner = -1;
    // One that came onto the road ahead of whoever was next goes first: they would wait for each other for ever.
    if (first && end.turner !== a.id && end.turner >= 0 && !this.rounds[first.id] && this.leftToEnd(first, end) > left) end.turner = a.id;
    if (end.turner < 0 && to < TURN_SIGHT && !this.agents.some((b) => b !== a && !b.away && !b.loose && !b.parked && this.endAhead(b) === end && this.leftToEnd(b, end) < left)) end.turner = a.id;
    if (end.turner !== a.id) {
      if (end.turner < 0) return;
      const turner = this.agents[end.turner];
      const clear = this.turnRoom(turner, end) - this.turnPlanOf(turner, end.edges[0].roadWidth).behind + reachOf(a) + 3;
      now.speed = Math.min(now.speed, Math.sqrt(2 * 4 * Math.max(0, left - clear)));
      return;
    }
    now.speed = Math.min(now.speed, Math.sqrt(TURN_SPEED * TURN_SPEED + 2 * 3.5 * Math.max(0, to)));
    if (to < 0.3 && !a.call) this.startTurn(a, end, left);
  }

  /** Lay the way round from where `a` is now, clear of what stands about there if it can. */
  private startTurn(a: TrafficAgent, end: RoadEnd, toEnd: number): void {
    let left = toEnd;
    let c = this.roadBefore(end, left);
    for (let k = 0; k < 4; k++) {
      left -= (a.x - c.x) * c.dx + (a.z - c.z) * c.dz;
      c = this.roadBefore(end, left);
    }
    const from = -(a.x - c.x) * c.dz + (a.z - c.z) * c.dx;
    const how = { ...this.turnBody(a), roadWidth: end.edges[0].roadWidth, from, turned: wrapAngle(a.yaw - Math.atan2(c.dx, c.dz)) };
    let round: TurnRound | null = null;
    for (const way of [{}, { noPullOver: true }, { backUp: 9 }, { backUp: 9, noPullOver: true }]) {
      let plan = planRoadTurn({ ...how, ...way });
      const over = plan.ahead - (left - END_GAP);
      if (over > 0) plan = planRoadTurn({ ...how, ...way, backUp: over + 1 });
      const other: TurnRound = { plan, end, left, length: plan.length, at: 0, shift: 0, held: 0 };
      const free = this.wayRoundFree(a, other);
      if (!round || free) round = other;
      if (free) break;
    }
    if (!round) return;
    // On along its lane until that runs straight, so it is on the lane's own line where it goes back to it.
    const out = round.left - round.plan.spots[round.plan.spots.length - 1].z;
    let more = 0;
    while (more < 40 && !this.runsStraight(end, out + more)) more += 0.5;
    round.length += more;
    this.resetAgentClaims(a);
    end.turner = a.id;
    a.inTurn = true;
    a.nextEdge = null;
    this.rounds[a.id] = round;
  }

  /** Is the road `left` metres before `end` clear of its bends? */
  private runsStraight(end: RoadEnd, left: number): boolean {
    const { edges } = end;
    let k = 0;
    while (k + 1 < edges.length && left > end.left[k] + edges[k].length) k++;
    const toGo = left - end.left[k];
    const leadOut = k > 0 ? this.turnLead(edges[k], edges[k - 1]) : 0;
    const leadIn = k + 1 < edges.length ? this.turnLead(edges[k + 1], edges[k]) : 0;
    return toGo > leadOut + 0.1 && (k + 1 === edges.length || edges[k].length - toGo > leadIn + 0.3);
  }

  /** Nothing that stands there (parked, wrecked, left standing, waiting its turn) is in the way of `r`? */
  private wayRoundFree(a: TrafficAgent, r: TurnRound): boolean {
    const body = a.sim.body ?? CAR_BODY;
    const still = this.agents.filter((b) => b !== a && !b.away && (b.parked || b.wrecked || b.loose || this.endAhead(b) === r.end) && Math.abs(b.speed) < 0.5 && hypot2(b.x - a.x, b.z - a.z) < 60);
    if (still.length === 0 && this.externalBodies.length === 0) return true;
    for (let s = 0; s < r.plan.length; s += 0.8) {
      const p = this.turnPose(r, s, this.turnNext);
      for (const b of still) if (bodyOverlap(p.x, p.z, p.turn, body, b.x, b.z, b.yaw, b.sim.body ?? CAR_BODY, BODY_MARGIN) > 0) return false;
      for (const b of this.externalBodies) {
        if (hypot2(b.vx, b.vz) < 0.5 && b.y < CLEARANCE_Y && bodyOverlap(p.x, p.z, p.turn, body, b.x, b.z, b.heading, b.body ?? CAR_BODY, BODY_MARGIN) > 0) return false;
      }
    }
    return true;
  }

  /** The pose at `s` metres of `r`, in the world. */
  private turnPose(r: TurnRound, s: number, out: TurnSpot): TurnSpot {
    const spot = onRoadTurn(r.plan, s, out);
    const { x, z } = spot;
    const c = this.roadBefore(r.end, r.left - z);
    spot.x = c.x - c.dz * x;
    spot.z = c.z + c.dx * x;
    spot.turn = wrapAngle(Math.atan2(c.dx, c.dz) + spot.turn);
    return spot;
  }

  /** One step of turning round in the road; at the end of it the car is in the other lane, on its way back. */
  private turnRound(a: TrafficAgent, r: TurnRound, now: DriveStep): void {
    const { dt, player } = now;
    const here = this.turnPose(r, r.at, this.turnSpot);
    const speed = Math.abs(a.speed);
    const toGear = toNextGear(r.plan, r.at);
    let want = Math.min(here.back ? TURN_BACK_SPEED : TURN_SPEED, Math.sqrt(2 * TURN_PULL * toGear) + 0.25);
    const last = r.at + toGear > r.plan.length - 0.01;
    if (last) want = here.back ? TURN_BACK_SPEED : TURN_SPEED;
    if (r.shift > 0) {
      r.shift -= dt;
      want = 0;
    }
    // Not into anyone: where it will be in a moment, and where this step takes it.
    const ahead = this.turnPose(r, Math.min(r.length, r.at + 0.3 + speed * 0.6), this.turnNext);
    const inWay = this.bodyBlocker(a, ahead.x, ahead.z, ahead.turn);
    let blocked = inWay !== -1;
    if (player && !blocked) {
      const way = here.back ? -1 : 1;
      const px = player.x - a.x, pz = player.z - a.z;
      const along = (px * Math.sin(a.yaw) + pz * Math.cos(a.yaw)) * way;
      const aside = Math.abs(-px * Math.cos(a.yaw) + pz * Math.sin(a.yaw));
      const { reach, halfWidth } = a.sim.body ?? CAR_BODY;
      blocked = along > 0 && along < reach + 2.6 && aside < halfWidth + 0.8;
    }
    let v = blocked ? Math.max(0, speed - 9 * dt) : speed + THREE.MathUtils.clamp(want - speed, -5 * dt, TURN_PULL * dt);
    let s = Math.min(r.length, r.at + v * dt);
    const next = this.turnPose(r, s, this.turnNext);
    if (v > 0 && this.bodyBlocker(a, next.x, next.z, next.turn) !== -1) {
      v = 0;
      s = r.at;
      this.turnPose(r, s, next);
    }
    r.held = blocked && v < 0.1 ? r.held + dt : 0;
    if (r.held > TURN_GIVE_UP) {
      const unseen = player !== null && hypot2(a.x - player.x, a.z - player.z) > UNSEEN_RANGE;
      if (unseen && this.recycleAgentNear(a, player.x, player.z, 54, 126)) return;
      this.wake(a);
      a.recoverGear = -1;
      a.recoverLeg = 0;
      // Whoever waits too close behind for it to back up turns first, from where he stands.
      const next = inWay >= 0 ? this.agents[inWay] : null;
      if (next && !next.call && !next.parked && !next.loose && !next.wrecked && !next.sceneLocked && !this.rounds[inWay] && this.endAhead(next) === r.end) {
        this.startTurn(next, r.end, this.leftToEnd(next, r.end));
      }
      return;
    }
    const was = a.speed;
    const { back } = next;
    r.at = s;
    if (back !== here.back || (toGear < 0.03 && !last)) {
      r.shift = TURN_GEAR;
      v = 0;
      r.at = Math.min(r.plan.length, Math.max(r.at, here.at + toGear + 0.02));
    }
    a.speed = back ? -v : v;
    a.braking = blocked || (want < speed - 0.3 && speed > 0.3);
    a.x = next.x;
    a.z = next.z;
    a.yawRate += (wrapAngle(next.turn - a.yaw) / dt - a.yawRate) * Math.min(1, dt * 10);
    a.yaw = next.turn;
    a.steerAngle += (THREE.MathUtils.clamp(next.lock * 2.4, -0.45, 0.45) - a.steerAngle) * Math.min(1, dt * 6);
    a.roll *= Math.exp(-dt * 6);
    a.lean *= Math.exp(-dt * 6);
    const pitch = this.visualHooks?.pose ? 0 : THREE.MathUtils.clamp(((was - a.speed) / dt) * 0.004, -0.045, 0.045);
    a.pitch += (pitch - a.pitch) * Math.min(1, dt * 8);
    if (r.at < r.length - 1e-6) return;

    // Round: on along the other lane, from exactly where it stands.
    let lane = a.edge;
    let off = Infinity;
    for (const up of r.end.edges) {
      const e = this.graph.reverseOf(up)!;
      const from = this.graph.nodes[e.from];
      const px = a.x - from.x, pz = a.z - from.z;
      const past = px * e.dx + pz * e.dz;
      const aside = Math.max(0, -past, past - e.length) * 4 + Math.abs(-px * e.dz + pz * e.dx - 2.6);
      if (aside < off - 1e-6) {
        off = aside;
        lane = e;
      }
    }
    const n = this.graph.nodes[lane.from];
    this.dropRound(a.id);
    a.edge = lane;
    a.nextEdge = null;
    a.inTurn = false;
    a.t = THREE.MathUtils.clamp(((a.x - n.x) * lane.dx + (a.z - n.z) * lane.dz) / Math.max(1e-6, lane.length), 0, 0.98);
    a.laneOffset = -(a.x - n.x) * lane.dz + (a.z - n.z) * lane.dx;
  }

  /** Is `a` turning round in the road, where it ends? */
  turningRound(a: TrafficAgent): boolean {
    return this.rounds[a.id] !== null;
  }

  /** `a` is not turning round (any more): the next one may. */
  private dropRound(id: number): void {
    const r = this.rounds[id];
    if (!r) return;
    this.rounds[id] = null;
    if (r.end.turner === id) r.end.turner = -1;
  }

  /** How far back from the junction it runs into `edge`'s lanes come clear of the other roads' there, m. */
  private clearOfArms(edge: RoadEdge): number {
    const known = this.armsClear.get(edge);
    if (known !== undefined) return known;
    let back = 0;
    for (const o of this.graph.outgoing.get(edge.to) ?? []) {
      if (o.to === edge.from) continue;
      const dot = -(edge.dx * o.dx + edge.dz * o.dz);
      if (dot > 0.5) back = Math.max(back, ARM_CLEAR / (2 * Math.sin(Math.acos(Math.min(0.999, dot)) / 2)));
    }
    back = Math.min(back, edge.length * 0.85, 18);
    this.armsClear.set(edge, back);
    return back;
  }

  private beginIntersectionTurn(a: TrafficAgent, next: RoadEdge): void {
    const turnLead = this.turnLead(a.edge, next);
    const exitT = turnLead / Math.max(1, next.length);
    const p0x = a.x;
    const p0z = a.z;
    // Round a bend of the same road it goes on keeping off the cars at the kerb.
    let exitOffset = 2.6;
    if (this.nodeArms[next.from] === 2) {
      const at = this.graph.lanePosition(next, exitT, 2.6, this.lanePoint);
      exitOffset = this.kerbRoom(a, next, at.x, at.z);
    }
    this.kerbOffset[a.id] = exitOffset;
    const p2 = this.graph.lanePosition(next, exitT, exitOffset);

    const d1x = a.edge.dx, d1z = a.edge.dz;
    const d2x = next.dx, d2z = next.dz;
    const denom = d1x * d2z - d1z * d2x;
    let p1x = (p0x + p2.x) * 0.5;
    let p1z = (p0z + p2.z) * 0.5;
    if (Math.abs(denom) > 0.15) {
      const rx = p2.x - p0x;
      const rz = p2.z - p0z;
      const s = THREE.MathUtils.clamp((rx * d2z - rz * d2x) / denom, 1.5, turnLead * 1.55);
      p1x = p0x + d1x * s;
      p1z = p0z + d1z * s;
    }

    let arcLen = 0;
    let lx = p0x, lz = p0z;
    for (let k = 1; k <= 6; k++) {
      const u = k / 6;
      const om = 1 - u;
      const qx = om * om * p0x + 2 * om * u * p1x + u * u * p2.x;
      const qz = om * om * p0z + 2 * om * u * p1z + u * u * p2.z;
      arcLen += hypot2(qx - lx, qz - lz);
      lx = qx; lz = qz;
    }

    a.inTurn = true;
    a.overtaking = false;
    a.laneOffset = exitOffset;
    a.turnU = 0;
    a.turnLen = Math.max(2.0, arcLen);
    a.turnExitT = exitT;
    a.p0x = p0x; a.p0z = p0z;
    a.p1x = p1x; a.p1z = p1z;
    a.p2x = p2.x; a.p2z = p2.z;
  }

  // ---------------------------------------------------------------------------------------------
  // Junction box arbitration (every node with >= 3 arms). Unsignalised junctions previously had no
  // right of way at all ('green' for everyone). A car may only enter the box once it holds a
  // reservation; reservations are granted first-come-first-served and only to movements that are
  // compatible with every current holder (same approach, or opposing approaches with no left turn).
  // At signalised junctions cars only queue while their light lets them go, so this simply keeps
  // left turners from cutting through opposing straight traffic.
  // ---------------------------------------------------------------------------------------------

  /** True if `nodeId` is a junction (>= 3 arms) whose box needs right-of-way arbitration. */
  private isArbitrated(nodeId: number): boolean {
    return !!this.graph.nodes[nodeId] && !this.graph.nodes[nodeId].shape && this.nodeArms[nodeId] >= 3;
  }

  private junctionState(nodeId: number): JunctionState {
    let j = this.junctions.get(nodeId);
    if (!j) {
      j = { holders: new Map(), queue: [] };
      this.junctions.set(nodeId, j);
    }
    return j;
  }

  /** Agent ids that currently own the junction box at `nodeId` (diagnostics / tests). */
  junctionHolders(nodeId: number): number[] {
    return [...(this.junctions.get(nodeId)?.holders.keys() ?? [])];
  }

  /** Request (or keep) the reservation of junction `nodeId` for `a` approaching on `a.edge`. */
  private requestJunction(a: TrafficAgent, nodeId: number): boolean {
    const held = this.heldJunction[a.id];
    if (held === nodeId) return true;
    if (held >= 0) return false; // still clearing the previous junction box
    const j = this.junctionState(nodeId);
    if (this.waitingJunction[a.id] !== nodeId) {
      this.leaveQueue(a.id);
      this.waitingJunction[a.id] = nodeId;
      // A siren or a tow truck on a call is let through first.
      if (a.call && (a.emergency || a.call.pass)) j.queue.unshift(a.id);
      else j.queue.push(a.id);
    }
    this.waitFrame[a.id] = this.frame;
    // Prune entries of cars that stopped requesting (recycled, turned away, scene-locked...).
    let w = 0;
    for (let r = 0; r < j.queue.length; r++) {
      const id = j.queue[r];
      if (this.waitingJunction[id] === nodeId && this.frame - this.waitFrame[id] <= 1) j.queue[w++] = id;
      else if (this.waitingJunction[id] === nodeId) this.waitingJunction[id] = -1;
    }
    j.queue.length = w;

    if (j.holders.size > 0) {
      for (const h of j.holders.values()) if (!movesCompatible(a.edge, a.nextEdge, h.approach, h.exit)) return false;
    }
    // First come, first served: everyone queued ahead of us must be compatible with our movement.
    for (let k = 0; k < j.queue.length; k++) {
      const id = j.queue[k];
      if (id === a.id) break;
      const q = this.agents[id];
      if (!movesCompatible(a.edge, a.nextEdge, q.edge, q.nextEdge)) return false;
    }
    j.holders.set(a.id, { approach: a.edge, exit: a.nextEdge });
    this.leaveQueue(a.id);
    this.heldJunction[a.id] = nodeId;
    this.heldSince[a.id] = this.clock;
    return true;
  }

  private leaveQueue(agentId: number): void {
    const node = this.waitingJunction[agentId];
    if (node < 0) return;
    this.waitingJunction[agentId] = -1;
    const j = this.junctions.get(node);
    if (!j) return;
    const k = j.queue.indexOf(agentId);
    if (k >= 0) j.queue.splice(k, 1);
  }

  private releaseHeldJunction(agentId: number): void {
    const node = this.heldJunction[agentId];
    if (node < 0) return;
    this.heldJunction[agentId] = -1;
    const j = this.junctions.get(node);
    if (!j) return;
    j.holders.delete(agentId);
  }

  /** Drop every junction claim and overtake state of `a` (teleports, parking, wrecks, rage...). */
  private resetAgentClaims(a: TrafficAgent): void {
    if (a.id >= this.heldJunction.length) return;
    this.releaseHeldJunction(a.id);
    this.leaveQueue(a.id);
    this.overtakeTarget[a.id] = -1;
    this.overtakeAbortFrom[a.id] = -1;
    this.crossYieldTimer[a.id] = 0;
    this.roundWhat[a.id] = -1;
    this.roundWait[a.id] = 0;
    this.dropRound(a.id);
    a.overtaking = false;
  }

  /** Release a held junction once the car's rear has cleared the box on its exit edge (or a stuck hold times out). */
  private updateJunctionHold(a: TrafficAgent): void {
    const held = this.heldJunction[a.id];
    if (held < 0) return;
    const onApproach = a.edge.to === held;
    const onExit = a.edge.from === held && !a.inTurn;
    const clear = Math.min(a.edge.roadWidth * 0.5 + 4.5, a.edge.length * 0.45);
    if (
      (onExit && a.t * a.edge.length > clear) ||
      (!onApproach && !onExit && !a.inTurn) ||
      this.clock - this.heldSince[a.id] > JUNCTION_MAX_HOLD_SEC
    ) {
      this.releaseHeldJunction(a.id);
    }
  }

  /** Does `edge` run on, through shape nodes only (a curve's samples, a causeway's pieces), into a dead end? */
  private runsIntoDeadEnd(edge: RoadEdge): boolean {
    const known = this.intoDeadEnd.get(edge);
    if (known !== undefined) return known;
    let e = edge;
    let dead = false;
    for (let guard = 0; guard < 256; guard++) {
      const outs = this.graph.outgoing.get(e.to) ?? [];
      const on = outs.filter((o) => o.to !== e.from);
      if (on.length === 0) {
        dead = true;
        break;
      }
      if (on.length > 1 || !this.graph.nodes[e.to]?.shape) break;
      e = on[0];
    }
    this.intoDeadEnd.set(edge, dead);
    return dead;
  }

  /**
   * End of a road with no outgoing edge: U-turn onto the reverse edge if the road is two-way,
   * otherwise despawn & respawn the car elsewhere on the network; if that is impossible it stays
   * stopped at the end of the road (never teleports back along the same edge).
   */
  private handleDeadEnd(a: TrafficAgent): boolean {
    const rev = this.graph.reverseOf(a.edge);
    if (rev) {
      this.resetAgentClaims(a);
      a.edge = rev;
      a.nextEdge = null;
      a.t = 0.04;
      a.laneOffset = 2.6;
      a.yaw = Math.atan2(rev.dx, rev.dz);
      return true;
    }
    if (this.recycleAgentNear(a, a.x, a.z, 25, 1e7)) return true;
    a.speed = 0;
    a.t = Math.min(a.t, 1);
    return false;
  }

  update(dt: number, simTime: number, playerPos?: THREE.Vector3, night = 0, collision?: CollisionWorld): void {
    if (this.disposed) return;
    this.frame++;
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    this.clock += safeDt;
    this.uNight.value = night;
    this.uSirenPhase.value = Math.sin(simTime * 16);
    if (this.headLightMesh.visible) {
      (this.headLightMesh.material as THREE.MeshStandardNodeMaterial).emissiveIntensity = 1.4 + night * 3.2;
      (this.tailLightMesh.material as THREE.MeshStandardNodeMaterial).emissiveIntensity = 1.4 + night * 2.4;
    }

    this.farRespawnTokens = Math.min(FAR_RESPAWNS_PER_BEAT, this.farRespawnTokens + (safeDt * FAR_RESPAWNS_PER_BEAT) / FAR_RESPAWN_BEAT);
    if (playerPos && !this.seededAroundPlayer) {
      this.seededAroundPlayer = true;
      for (let i = 0; i < this.agents.length; i++) {
        const ag = this.agents[i];
        if (ag.away || ag.call || ag.sceneLocked) continue;
        if (ag.parked) this.recycleParkedNear(ag, playerPos.x, playerPos.z, 18, 120);
        else if (this.roomNear(playerPos.x, playerPos.z)) this.recycleAgentNear(ag, playerPos.x, playerPos.z, 20, 118);
      }
    }

    this.playerX = playerPos ? playerPos.x : Number.NaN;
    this.playerZ = playerPos ? playerPos.z : Number.NaN;
    if (playerPos && this.awaitingSpot.size > 0 && this.frame % 30 === 0) this.returnTakenCars(playerPos.x, playerPos.z);
    this.bucketAgents();

    this.seeEveryone();
    this.listenForSirens();
    this.now.dt = safeDt;
    this.now.simTime = simTime;
    this.now.player = playerPos ?? null;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.away) continue;
      const woken = a.loose;
      this.stepAgent(a, i, safeDt, simTime, playerPos, collision);
      // The game's hooks run in a woken car's step, and may move anybody.
      if (woken && this.hooked) this.seeEveryone();
      else this.see(i);
    }

    // Lane-following cars: keep their physics state in step (a hit then starts from how they were really moving).
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.loose) this.mirrorSim(a);
    }
    this.collideWoken();
    this.burn(safeDt);
    this.rollWheels(dt, safeDt);
    this.simTime = simTime;

    // With a game's visual hooks the game refreshes the instances per render frame (`refreshVisuals`).
    if (!this.visualHooks) this.syncMeshes(simTime);
  }

  /** Note where agent `i` is now and which way it points (`sightX` and the rest). */
  private see(i: number): void {
    const a = this.agents[i];
    if (a.parked && !a.offRoad) {
      this.sightX[i] = Infinity;
      return;
    }
    this.sightX[i] = a.x;
    this.sightZ[i] = a.z;
    const yaw = a.yaw;
    if (yaw === this.sightYaw[i] && yaw !== 0) return;
    this.sightYaw[i] = yaw;
    this.sightSin[i] = Math.sin(yaw);
    this.sightCos[i] = Math.cos(yaw);
  }

  private seeEveryone(): void {
    let longest = CAR_BODY.reach;
    for (let i = 0; i < this.agents.length; i++) {
      this.see(i);
      const reach = this.agents[i].sim.body?.reach ?? 0;
      if (reach > longest) longest = reach;
    }
    this.longestReach = longest;
  }

  /** Everything with its siren on: the game's (`sirenSources`), and the traffic's own. */
  private listenForSirens(): void {
    this.sirenCount = 0;
    for (let k = 0; k < this.sirenSources.length; k++) {
      const s = this.sirenSources[k];
      this.addSiren(s.x, s.z, s.vx, s.vz);
    }
    for (let i = 0; i < this.agents.length; i++) {
      const s = this.agents[i];
      if ((s.emergency || (s.isPolice && s.panicTimer > 0)) && !s.parked && !s.wrecked) {
        this.addSiren(s.x, s.z, Math.sin(s.yaw) * s.speed, Math.cos(s.yaw) * s.speed);
      }
    }
  }

  private addSiren(x: number, z: number, vx: number, vz: number): void {
    const s = (this.sirens[this.sirenCount++] ??= { x: 0, z: 0, vx: 0, vz: 0 });
    s.x = x;
    s.z = z;
    s.vx = vx;
    s.vz = vz;
  }

  /** Is a siren coming up behind `a` (pointing along (hdx, hdz)) on its road, or head on and close? */
  private hearsSiren(a: TrafficAgent, hdx: number, hdz: number): boolean {
    for (let si = 0; si < this.sirenCount; si++) {
      const sr = this.sirens[si];
      const sx = a.x - sr.x;
      const sz = a.z - sr.z;
      const d2 = sx * sx + sz * sz;
      if (d2 > 40 * 40 || d2 < 1) continue;
      const srSpd = hypot2(sr.vx, sr.vz);
      if (srSpd < 2) continue;
      // The original's `shouldYield`: one on this road, coming up behind the same way, or head on and close.
      const ahead = -(sx * hdx + sz * hdz);
      if (Math.abs(sx * hdz - sz * hdx) > 7) continue;
      const way = (sr.vx * hdx + sr.vz * hdz) / srSpd;
      if (ahead < 6 ? way > 0.7 : ahead < 30 && way < -0.67) return true;
    }
    return false;
  }

  /** One agent's step: respawning, being shoved, sat parked, raging after the player, or driving. */
  private stepAgent(
    a: TrafficAgent, i: number, safeDt: number, simTime: number, playerPos: THREE.Vector3 | undefined, collision: CollisionWorld | undefined,
  ): void {
    if (a.sceneLocked) {
      this.resetAgentClaims(a);
      if (a.loose) this.settle(a);
      return;
    }

    if (a.honkCooldown > 0) a.honkCooldown = Math.max(0, a.honkCooldown - safeDt);
    if (a.alarmTimer > 0) {
      a.alarmTimer = Math.max(0, a.alarmTimer - safeDt);
      if (a.alarmTimer === 0) a.hazards = false;
    }

    if (playerPos) {
      const pdx = a.x - playerPos.x;
      const pdz = a.z - playerPos.z;
      const d2 = pdx * pdx + pdz * pdz;
      if (a.parked) {
        if (d2 > 148 * 148) this.recycleParkedNear(a, playerPos.x, playerPos.z, 46, 132);
      } else if (this.dormant[i] && !a.call && !a.away) {
        // Out only for a call this tier has no room for: gone again once out of sight.
        if (d2 > 90 * 90) {
          this.putAway(a);
          return;
        }
      } else if (!a.call && d2 > 140 * 140 && this.farRespawnTokens >= 1) {
        if (this.roomNear(playerPos.x, playerPos.z) && this.recycleAgentNear(a, playerPos.x, playerPos.z, 54, 126)) this.farRespawnTokens--;
      }
    }

    // Going nowhere where nobody sees it (the original's `isHopeless`): somewhere else.
    const stood = a.occupied && !a.parked && !a.wrecked && !a.call && Math.abs(a.speed) < 0.6;
    this.stillFor[i] = stood ? this.stillFor[i] + safeDt : 0;
    if (this.stillFor[i] > HOPELESS_AFTER && playerPos && hypot2(a.x - playerPos.x, a.z - playerPos.z) > UNSEEN_RANGE) {
      this.stillFor[i] = 0;
      if (this.recycleAgentNear(a, playerPos.x, playerPos.z, 54, 126)) return;
    }

    if (a.loose) {
      // Knocked out of its lane: the junction isn't kept for it while it finds its way back.
      if (a.looseTime > LOOSE_KEEPS_CLAIM) this.resetAgentClaims(a);
      this.stepLoose(a, safeDt, collision);
      return;
    }

    if (a.parked || a.wrecked || !a.occupied) {
      this.resetAgentClaims(a);
      a.speed *= Math.exp(-safeDt * 6);
      a.braking = a.hazards && Math.sin(simTime * 10) > 0;
      return;
    }

    if (a.rageTimer > 0 && playerPos) {
      this.resetAgentClaims(a);
      a.rageTimer = Math.max(0, a.rageTimer - safeDt);
      const dx = playerPos.x - a.x;
      const dz = playerPos.z - a.z;
      const dist = hypot2(dx, dz);
      if (dist > 80 || a.rageTimer <= 0) {
        a.rageTimer = 0;
        this.snapBackToNearestRoad(a);
      } else {
        const wantYaw = Math.atan2(dx, dz);
        const diff = wrapAngle(wantYaw - a.yaw);
        const turnStep = THREE.MathUtils.clamp(diff, -2.4 * safeDt, 2.4 * safeDt);
        a.yaw = wrapAngle(a.yaw + turnStep);
        a.yawRate = turnStep / safeDt;
        a.steerAngle += (THREE.MathUtils.clamp(diff * 0.6, -0.45, 0.45) - a.steerAngle) * Math.min(1, safeDt * 10);
        const wantSpd = a.maxSpeed * 1.32;
        a.speed += THREE.MathUtils.clamp(wantSpd - a.speed, -10 * safeDt, 8.5 * safeDt);
        let nx = a.x + Math.sin(a.yaw) * a.speed * safeDt;
        let nz = a.z + Math.cos(a.yaw) * a.speed * safeDt;
        // 6.6.1: not through another car (the player's car it's after is the game's contact to resolve).
        if (this.bodyBlocker(a, nx, nz, a.yaw) >= 0) {
          nx = a.x;
          nz = a.z;
          a.speed = 0;
        }
        if (collision) {
          const res = collision.resolveCircle(nx, nz, 1.1, VEHICLE_SOLIDS, this.pushed);
          a.x = res.x;
          a.z = res.z;
          if (res.hit) a.speed *= 0.55;
        } else {
          a.x = nx;
          a.z = nz;
        }
        a.braking = false;
        return;
      }
    }
    this.drive(a, i, this.now);
  }

  /** A driven car's step along its lane. */
  private drive(a: TrafficAgent, i: number, now: DriveStep): void {
    const round = this.rounds[i];
    if (round) {
      if (a.inTurn) {
        this.turnRound(a, round, now);
        return;
      }
      // Something put it elsewhere meanwhile.
      this.dropRound(i);
    }
    this.wantSpeed(a, i, now);
    if (this.rounds[i]) {
      this.turnRound(a, this.rounds[i]!, now);
      return;
    }
    this.lookRound(a, i, now);
    const { dt, player } = now;
    this.crossYieldTimer[i] = now.yieldingToCross && a.speed < 0.5
      ? this.crossYieldTimer[i] + dt
      : Math.max(0, this.crossYieldTimer[i] - dt);

    this.overtake(a, i, now);
    this.giveWay(a, now);

    // A siren behind a queue: down the middle, while the others keep over to their side.
    if (a.call && (a.emergency || a.call.pass) && now.blockedBySlowCar && now.oncomingAlong > 24) a.call.squeeze = 2.5;

    if (now.heldByPlayer || now.blockedBySlowCar) {
      a.heldTimer += dt;
      const threshold = now.heldByPlayer ? now.tune.honkPlayer : now.tune.honkSlow;
      if (a.heldTimer >= threshold && a.honkCooldown <= 0) {
        a.honkCooldown = 4.5 + (a.id % 4);
        a.heldTimer = 0;
        this.pendingEvents.push({ kind: 'honk', agent: a });
      }
    } else {
      a.heldTimer = Math.max(0, a.heldTimer - dt * 2);
    }

    // Two that wait on each other in a junction would wait for ever, and the roads behind them with them.
    if (a.inTurn && a.speed < 0.3 && !now.heldByPlayer && this.isArbitrated(a.edge.to)) this.boxTime[i] += dt;
    else if (!a.inTurn || a.speed > 1) this.boxTime[i] = 0;
    if (this.boxTime[i] > BOX_GIVE_UP) {
      this.boxTime[i] = 0;
      const unseen = player !== null && hypot2(a.x - player.x, a.z - player.z) > UNSEEN_RANGE;
      if (unseen && !a.call && this.recycleAgentNear(a, player.x, player.z, 54, 126)) return;
      this.wake(a);
      a.recoverGear = -1;
      a.recoverLeg = 0;
      return;
    }

    this.moveOver(a, i, now);
    if (!this.roomToMove(a, i, now)) return;
    const longAccel = (a.speed - now.prevSpeed) / dt;
    this.advance(a, i, now);
    this.pose(a, now.desiredYaw, longAccel, dt);
  }

  /** How fast it would go with no other traffic about: its call, the corner, the light, a siren behind, the player ahead. */
  private wantSpeed(a: TrafficAgent, i: number, now: DriveStep): void {
    const { dt: safeDt, simTime, player } = now;
    if (a.panicTimer > 0) a.panicTimer = Math.max(0, a.panicTimer - safeDt);
    const panicking = (now.panicking = a.panicTimer > 0);
    const tune = (now.tune = this.traitTune(a.trait));
    let targetSpeed = panicking ? a.maxSpeed * 1.35 : a.maxSpeed;
    const distToEnd = (now.distToEnd = (1 - a.t) * a.edge.length);
    if (a.call) targetSpeed = Math.min(targetSpeed, this.stepCall(a, a.call, safeDt));
    const beside = a.inTurn ? null : a.call ? this.callOffset(a, a.call) : this.roundOffset(a, safeDt);
    now.aside = beside !== null;
    if (beside !== null) now.offset = beside;
    now.goingRound = this.roundWhat[i];

    now.speed = targetSpeed;
    this.approachEnd(a, now);
    targetSpeed = now.speed;
    if (this.rounds[i]) return;

    if (!a.inTurn && !a.nextEdge && !now.lastPiece && distToEnd < JUNCTION_CLAIM_DIST) {
      a.nextEdge = this.pickNextEdge(a, simTime);
      if (!a.nextEdge) {
        // Dead end ahead (no outgoing edge): roll to a stop at the end of the road.
        targetSpeed = Math.min(targetSpeed, Math.sqrt(2 * 5 * Math.max(0, distToEnd - 2.5)));
      }
    }

    if (a.nextEdge) {
      const dot = a.edge.dx * a.nextEdge.dx + a.edge.dz * a.nextEdge.dz;
      if (dot < 0.86) {
        const cornerSpd = THREE.MathUtils.lerp(5.8 * tune.turn, targetSpeed, THREE.MathUtils.clamp((dot + 0.15) / 1.0, 0, 1));
        if (a.inTurn || distToEnd < 18) {
          targetSpeed = Math.min(targetSpeed, cornerSpd);
        }
      }
    }

    if (!a.inTurn && !panicking && !now.lastPiece && distToEnd < 15.5 && distToEnd > 6.2) {
      if (this.crossingBusyPredicate && this.crossingBusyPredicate(a.edge.id)) {
        targetSpeed = 0;
      } else if (!a.emergency && distToEnd < 13.5) {
        const sigNode = this.graph.nodes[a.edge.to];
        const sigLive = !this.signalLivePredicate || !sigNode || this.signalLivePredicate(sigNode.x, sigNode.z);
        if (sigLive) {
          const sig = this.graph.getSignalState(a.edge.to, a.edge.dx, a.edge.dz, simTime);
          const runsAmber = tune.amber < 5.5;
          if (sig === 'red' || (sig === 'yellow' && !runsAmber && distToEnd > 8.5)) {
            targetSpeed = 0;
            if (a.speed < 0.5 && tune.react[1] > 0) {
              a.reactTimer = tune.react[0] + ((a.id * 17) % 10) * 0.1 * (tune.react[1] - tune.react[0]);
            }
          }
        }
      }
    }

    if (targetSpeed > 1 && a.speed < 0.4 && a.reactTimer > 0 && !panicking && !a.emergency) {
      a.reactTimer = Math.max(0, a.reactTimer - safeDt);
      if (a.reactTimer > 0) targetSpeed = 0;
    }

    const hdx = (now.hdx = Math.sin(a.yaw));
    const hdz = (now.hdz = Math.cos(a.yaw));

    let yieldingToSiren = !a.isPolice && !a.emergency && !panicking && !a.inTurn && this.hearsSiren(a, hdx, hdz);
    // 6.6.1: held a moment after the siren passes, so a pull-over doesn't flick in and out as it goes by.
    if (yieldingToSiren) this.sirenHold[i] = SIREN_HOLD;
    else if (this.sirenHold[i] > 0) {
      this.sirenHold[i] = Math.max(0, this.sirenHold[i] - safeDt);
      yieldingToSiren = !a.isPolice && !a.emergency && !panicking && !a.inTurn;
    }
    if (yieldingToSiren) targetSpeed = Math.min(targetSpeed, 3.0);

    // 6.6.1 (1:1 original `clearDistance`): a long vehicle keeps its distance from its nose, not its middle.
    const longerA = (now.longer = Math.max(0, (a.sim.body ?? CAR_BODY).reach - CAR_BODY.reach));
    let heldByPlayer = false;
    if (player && !panicking) {
      const px = player.x - a.x;
      const pz = player.z - a.z;
      const fwd = px * hdx + pz * hdz - longerA;
      const lat = Math.abs(-px * hdz + pz * hdx);
      const stopGap = 11.0 * Math.max(0.65, tune.gap);
      if (fwd > 0 && fwd < stopGap && lat < 2.6) {
        targetSpeed = 0;
        heldByPlayer = true;
      }
    }

    // Following distance grows with speed so even tailgating traits can still stop behind a stopped car.
    // 6.6.1: never closer than two cars' bodies and a little (a tailgater's 4.2 m put its bumper in the car ahead).
    const stopGap = (now.stopGap = Math.max(6.0 * Math.max(0.7, tune.gap), 2 * CAR_BODY.reach + 0.8));
    now.followDist = Math.max(10.5 * tune.gap, stopGap + 2 + (a.speed * a.speed) / (2 * 8));
    now.scan = tune.overtakes ? OVERTAKE_START_CLEAR_DIST + 20 : 30;
    now.passing = a.overtaking ? this.overtakeTarget[i] : -1;
    now.speed = targetSpeed;
    now.heldByPlayer = heldByPlayer;
    now.yieldingToSiren = yieldingToSiren;
  }

  /**
   * Car-car interaction: what car `a` (agent `i`) makes of every other car within `now.scan` m — following, oncoming
   * (head-on) and cross traffic. Lowers `now.speed` to what they allow, and leaves what it saw in `now`.
   */
  private lookRound(a: TrafficAgent, i: number, now: DriveStep): void {
    const { hdx, hdz, scan, stopGap, followDist, distToEnd, longer: longerA, aside: beside, goingRound, passing: ovTargetId } = now;
    const caution = Math.min(1, now.tune.gap * 0.5);
    // Lane-relative frame of the current edge: overtake clearance is judged against road geometry,
    // NOT against our own (possibly already displaced into the opposing lane) position.
    const ex = a.edge.dx, ez = a.edge.dz;
    const fromNode = this.graph.nodes[a.edge.from];
    const fx0 = fromNode ? fromNode.x : a.x;
    const fz0 = fromNode ? fromNode.z : a.z;
    let targetSpeed = now.speed;
    let blockedBySlowCar = false;
    let leadOnApproach = true;
    let oncomingTtc = Infinity;
    let oncomingAlong = Infinity;
    let slowLeader: TrafficAgent | null = null;
    let slowLeaderFwd = Infinity;
    let vergeTaken = false;
    let standing: TrafficAgent | null = null;
    let yieldingToCross = false;
    let sameLaneAhead = 0;
    const committed = a.inTurn || this.heldJunction[i] >= 0;
    const { sightX, sightZ, sightSin, sightCos } = this;
    const ax = a.x;
    const az = a.z;
    for (let j = 0; j < sightX.length; j++) {
      const dx = sightX[j] - ax;
      if (dx > scan || dx < -scan) continue;
      const dz = sightZ[j] - az;
      if (dz > scan || dz < -scan || j === i) continue;
      const b = this.agents[j];
      if (b.offRoad) {
        // Stood on the verge: driven past, but not pulled over into.
        const f = dx * hdx + dz * hdz;
        if (f > -12 && f < 26 && Math.abs(dx * hdz - dz * hdx) < 7) vergeTaken = true;
        continue;
      }
      // Going round what it was sent to: that isn't a queue (the body check still keeps it off).
      if (b.id === goingRound && beside) continue;
      if (beside && a.call?.pass && b.wrecked && Math.abs(b.x - a.call.x) + Math.abs(b.z - a.call.z) < 3) continue;
      let fwd = dx * hdx + dz * hdz;
      let lat = -dx * hdz + dz * hdx;
      const bhx = sightSin[j];
      const bhz = sightCos[j];
      const dirDot = bhx * hdx + bhz * hdz;
      // 6.6.1 (1:1 original `vehicleObstacles`): a long body (a bus, a fire truck) is seen a point per collision
      // circle, so whoever queues behind or meets one crossing stops at the end of it, not at its middle.
      const bBody = b.sim.body ?? CAR_BODY;
      let wideB = 0;
      let longerB = 0;
      if (bBody.reach > LONG_REACH) {
        wideB = Math.max(0, bBody.halfWidth - 1);
        longerB = bBody.reach - CAR_BODY.reach;
        let bestF = Infinity;
        for (let k = 0; k < bBody.offsets.length; k++) {
          const o = bBody.offsets[k];
          const ox = dx + bhx * o;
          const oz = dz + bhz * o;
          const f = ox * hdx + oz * hdz;
          const l = -ox * hdz + oz * hdx;
          if (f > 0 && f < bestF && Math.abs(l) < 2.15 + wideB) {
            bestF = f;
            fwd = f;
            lat = l;
          }
        }
        if (bestF < Infinity) fwd += CAR_BODY.reach - bBody.radius;
      }
      // Distance to it from our nose's side of things (a long vehicle's nose is further out).
      const fwdF = fwd - longerA;
      if (fwd > 0 && fwdF < 16 && Math.abs(lat) < 2.15 + wideB && standsInRoad(b)) {
        standing = b;
        // Room left to pull out round it.
        targetSpeed = Math.min(targetSpeed, Math.sqrt(2 * 5 * Math.max(0, fwdF - stopGap - ROUND_ROOM - longerA * 0.5)));
      }
      if (this.wreckApproach && b.wrecked && !b.away && fwd > 0 && Math.abs(lat) < 2.15 + wideB) {
        const scale = this.wreckApproach(fwdF, a.speed, caution);
        targetSpeed = Math.min(targetSpeed, a.maxSpeed * scale);
      }

      if (dirDot < -0.3) {
        // Opposite-direction traffic is never a follow or overtake target.
        if (!a.inTurn && bhx * ex + bhz * ez < -0.3) {
          const along = dx * ex + dz * ez;
          const bLane = (sightX[j] - fx0) * -ez + (sightZ[j] - fz0) * ex; // + = our driving side of the centre line
          if (bLane < 1.2 && bLane > -7.5 && along > -6) {
            const closing = Math.max(1, a.speed + Math.max(0, b.speed));
            const ttc = Math.max(0, along) / closing;
            if (ttc < oncomingTtc) oncomingTtc = ttc;
            if (along < oncomingAlong) oncomingAlong = along;
          }
        }
        // Head-on emergency: an oncoming car physically in our path (straight road; turning cars are
        // covered by the junction reservation and would otherwise "see" cars waiting at the stop line).
        if (!a.inTurn && !b.inTurn && fwd > 0 && fwd < 28 && Math.abs(lat) < 2.3) {
          const closing = Math.max(0.5, a.speed + Math.max(0, b.speed));
          targetSpeed = fwd < 10 || fwd / closing < 2.0 ? 0 : Math.min(targetSpeed, Math.max(2, a.speed * 0.5));
        }
        continue;
      }

      if (dirDot < 0.7) {
        // Anything physically ahead in our lane (a turning car, a car slewed at a stop) is an obstacle,
        // whatever its heading: brake for it like a leader.
        if (fwd > 0 && Math.abs(lat) < 2.15 + wideB && fwdF < followDist) {
          if (fwd < distToEnd + 2) leadOnApproach = false;
          const bAlong = Math.max(0, b.speed * dirDot);
          targetSpeed = Math.min(targetSpeed, fwdF < stopGap ? 0 : bAlong + Math.sqrt(2 * 7 * Math.max(0, fwdF - stopGap)));
        }
        // Cross traffic (junction conflicts): predict the closest approach with current velocities.
        // Only cars that have NOT yet committed to a junction box yield; committed cars (turning or
        // holding a reservation) always clear the box, so yields can never form a waiting cycle.
        if (!committed && fwd > -2 && fwd < 20 && Math.abs(lat) < 14) {
          const rvx = bhx * b.speed - hdx * a.speed;
          const rvz = bhz * b.speed - hdz * a.speed;
          const vv = rvx * rvx + rvz * rvz;
          const tStar = vv > 1e-4 ? THREE.MathUtils.clamp(-(dx * rvx + dz * rvz) / vv, 0, 3.0) : 0;
          const cx = dx + rvx * tStar;
          const cz = dz + rvz * tStar;
          const inPath = fwd > 0 && Math.abs(lat) < 2.4;
          if (inPath || cx * cx + cz * cz < 3.2 * 3.2) {
            // Right-hand priority: yield to cars coming from our right (lat > 0) or already in our path;
            // a mutual "each in the other's path" standoff is broken by id so exactly one car proceeds.
            const bFwd = -(dx * bhx + dz * bhz);
            const bLat = -(-dx * bhz + dz * bhx);
            const mutual = inPath && bFwd > 0 && Math.abs(bLat) < 2.4;
            const mustYield = mutual ? a.id > b.id : inPath || (lat > 0 && this.crossYieldTimer[i] < 4.0);
            if (mustYield && fwd > 0) {
              yieldingToCross = true;
              targetSpeed = Math.min(targetSpeed, fwd < 8 ? 0 : (fwd - 7) * 0.9);
            }
          }
        }
        continue;
      }

      // Same-direction traffic. Lane frame first: count cars queued in our own lane up to the junction
      // (overtakes only past a lone car), and while merging back from the opposing lane brake for
      // whatever occupies the lane we are merging into.
      if (!a.inTurn) {
        const along = dx * ex + dz * ez;
        const bLane = (sightX[j] - fx0) * -ez + (sightZ[j] - fz0) * ex;
        if (bLane > 0.8 && bLane < 4.6) {
          if (along > 0 && along < distToEnd) sameLaneAhead++;
          const alongF = along - longerA - longerB;
          // Still beside the queue it is passing: stay out there.
          if (a.call && a.call.squeeze > 0 && along > -8 - longerA && alongF < 14) a.call.squeeze = Math.max(a.call.squeeze, 0.8);
          if (!a.overtaking && !beside && a.laneOffset < 2.0 && along > -3 && alongF < followDist && b.id !== ovTargetId) {
            const bAlong = Math.max(0, b.speed * dirDot);
            targetSpeed = Math.min(targetSpeed, alongF < stopGap ? 0 : bAlong + Math.sqrt(2 * 7 * Math.max(0, alongF - stopGap)));
          }
        }
      }
      if (fwd > 0 && Math.abs(lat) < 2.15 + wideB) {
        if (fwd < distToEnd + 2) leadOnApproach = false;
        if (fwdF < followDist && b.id !== ovTargetId) {
          if (fwdF < slowLeaderFwd) {
            slowLeaderFwd = fwdF;
            slowLeader = b;
          }
          const bAlong = Math.max(0, b.speed * dirDot);
          const kinematic = bAlong + Math.sqrt(2 * 7 * Math.max(0, fwdF - stopGap));
          targetSpeed = Math.min(targetSpeed, fwdF < stopGap ? 0 : Math.min(kinematic, Math.max(b.speed * 0.88, kinematic * 0.6)));
          if (b.speed < a.maxSpeed * 0.55) blockedBySlowCar = true;
        }
      }
    }
    now.speed = targetSpeed;
    now.oncomingTtc = oncomingTtc;
    now.oncomingAlong = oncomingAlong;
    now.slowLeader = slowLeader;
    now.slowLeaderFwd = slowLeaderFwd;
    now.standing = standing;
    now.sameLaneAhead = sameLaneAhead;
    now.blockedBySlowCar = blockedBySlowCar;
    now.leadOnApproach = leadOnApproach;
    now.vergeTaken = vergeTaken;
    now.yieldingToCross = yieldingToCross;
  }

  /** Overtaking (speeders), and going round something stood in the road. */
  private overtake(a: TrafficAgent, i: number, now: DriveStep): void {
    const { distToEnd, slowLeader, slowLeaderFwd, standing, oncomingTtc, oncomingAlong, sameLaneAhead, yieldingToCross, passing: ovTargetId } = now;
    const ex = a.edge.dx, ez = a.edge.dz;
    let abortFrom = this.overtakeAbortFrom[i] >= 0 ? this.agents[this.overtakeAbortFrom[i]] : null;
    if (a.overtaking) {
      const tgt = ovTargetId >= 0 ? this.agents[ovTargetId] : null;
      const tgtAlong = tgt ? (tgt.x - a.x) * ex + (tgt.z - a.z) * ez : -Infinity;
      const tgtValid = !!tgt && !tgt.parked && !tgt.wrecked && tgt.edge === a.edge && !tgt.inTurn;
      if (a.inTurn || !tgt || !tgtValid || tgtAlong < -OVERTAKE_MERGE_AHEAD) {
        // Passed the target (or it left our road): merge back into our lane.
        a.overtaking = false;
        this.overtakeTarget[i] = -1;
      } else if (
        oncomingTtc < OVERTAKE_ABORT_TTC ||
        oncomingAlong < OVERTAKE_ABORT_CLEAR_DIST ||
        distToEnd < OVERTAKE_END_CLEAR_DIST ||
        (tgt.speed < 1 && tgtAlong > 0)
      ) {
        // Oncoming traffic closing in (or road running out): abort and drop back behind the target.
        a.overtaking = false;
        this.overtakeTarget[i] = -1;
        this.overtakeAbortFrom[i] = tgt.id;
        abortFrom = tgt;
      }
    } else if (
      now.tune.overtakes &&
      slowLeader &&
      abortFrom === null &&
      !a.inTurn &&
      !now.panicking &&
      !now.yieldingToSiren &&
      !yieldingToCross &&
      a.t > 0.12 &&
      now.toTurn > TURN_SIGHT * 2 &&
      distToEnd > OVERTAKE_MIN_EDGE_LEFT &&
      sameLaneAhead <= 1 && // the slow car is the last one before the junction: room to merge back
      // Enough road left to complete the pass (at the speed difference) and still merge back clear of the junction.
      distToEnd >
        OVERTAKE_END_CLEAR_DIST +
          (a.maxSpeed * (slowLeaderFwd + OVERTAKE_MERGE_AHEAD + 5)) / Math.max(0.5, a.maxSpeed - slowLeader.speed) &&
      slowLeader.edge === a.edge &&
      !slowLeader.inTurn &&
      slowLeader.speed > 2 && // never "overtake" a car queueing at a stop line
      (1 - slowLeader.t) * slowLeader.edge.length > 40 &&
      slowLeader.speed < a.maxSpeed * 0.82 &&
      oncomingTtc > OVERTAKE_START_TTC &&
      oncomingAlong > OVERTAKE_START_CLEAR_DIST
    ) {
      a.overtaking = true;
      this.overtakeTarget[i] = slowLeader.id;
    }
    // Held behind something that isn't going to move (a breakdown, a wreck, a crew at work): round it when the other
    // side is clear, as the original's drivers do.
    if (now.goingRound < 0) {
      const held = standing !== null && a.speed < 0.6 && !a.inTurn && !a.call && !now.heldByPlayer;
      this.roundWait[i] = held ? this.roundWait[i] + now.dt : 0;
      if (held && this.roundWait[i] > ROUND_AFTER && oncomingAlong > ROUND_CLEAR && !yieldingToCross) {
        const along = (standing.x - a.x) * ex + (standing.z - a.z) * ez;
        // Road enough to get past it and back in before the junction.
        if (distToEnd > along + (standing.sim.body ?? CAR_BODY).reach + (standing.siteAhead ?? 0) + reachOf(a) + 9) {
          this.roundWhat[i] = standing.id;
          this.roundWait[i] = 0;
        }
      }
    }
    now.abortHold = false;
    if (abortFrom) {
      const tAlong = (abortFrom.x - a.x) * ex + (abortFrom.z - a.z) * ez;
      if (a.inTurn || abortFrom.parked || abortFrom.edge !== a.edge || tAlong > 6.5 || tAlong < -OVERTAKE_MERGE_AHEAD) {
        this.overtakeAbortFrom[i] = -1; // clear of the target: merge back normally
      } else {
        // Still alongside the target: straddle the centre line and brake to tuck in behind it.
        now.abortHold = true;
        now.speed = Math.min(now.speed, Math.max(0, abortFrom.speed * 0.6));
      }
    }
  }

  /** Right of way at the junction ahead. */
  private giveWay(a: TrafficAgent, now: DriveStep): void {
    const i = a.id;
    const { distToEnd } = now;
    this.updateJunctionHold(a);
    if (!a.inTurn && !now.lastPiece && distToEnd < JUNCTION_CLAIM_DIST && this.isArbitrated(a.edge.to)) {
      const node = this.graph.nodes[a.edge.to];
      // While its light holds it (same rule as the stop-line logic in `wantSpeed`) a car must neither queue nor
      // keep a reservation: it would block the crossing flow that has green. Past the stop zone it is
      // committed anyway.
      let lightHolds = false;
      let deadSignal = false;
      if (node.hasSignal && !a.emergency && !now.panicking && distToEnd > 6.2) {
        const sigLive = !this.signalLivePredicate || this.signalLivePredicate(node.x, node.z);
        if (sigLive) {
          const sig = this.graph.getSignalState(a.edge.to, a.edge.dx, a.edge.dz, now.simTime);
          lightHolds = sig === 'red' || (sig === 'yellow' && now.tune.amber >= 5.5 && distToEnd > 8.5);
          if (this.fourWayNode[i] === a.edge.to) this.fourWayNode[i] = -1;
        } else {
          deadSignal = true;
        }
      }
      // Dead traffic light -> 4-way stop: come to a brief stop at the line before claiming the box in turn.
      let fourWayHold = false;
      if (deadSignal && this.heldJunction[i] !== a.edge.to) {
        if (this.fourWayNode[i] !== a.edge.to) {
          this.fourWayNode[i] = a.edge.to;
          this.fourWayStop[i] = 0;
        }
        if (this.fourWayStop[i] < 0.65) {
          fourWayHold = true;
          if (a.speed < 0.8 && distToEnd < 12.5) this.fourWayStop[i] += now.dt;
        }
      }
      const lightAllows = !lightHolds && !fourWayHold;
      if (lightHolds) {
        this.leaveQueue(i);
        if (this.heldJunction[i] === a.edge.to) this.releaseHeldJunction(i);
      }
      // Not into a full road (unless on a call): it would stand in everyone's way until that road moves.
      const room = this.heldJunction[i] === a.edge.to || a.call !== null || now.panicking || this.exitHasRoom(a);
      const granted = lightAllows && now.leadOnApproach && room && this.requestJunction(a, a.edge.to);
      if (!granted) {
        // Stop before the turn curve starts (the curve itself is inside the junction box).
        const lead = a.nextEdge ? this.turnLead(a.edge, a.nextEdge) : 0;
        const stopLine = Math.max(4.5, a.edge.roadWidth * 0.5 + 2.2, lead + 1.0, this.clearOfArms(a.edge)) + now.longer;
        const left = distToEnd - stopLine;
        now.speed = Math.min(now.speed, left > 0.4 ? Math.sqrt(2 * 5.5 * left) : 0);
      }
    } else if (this.fourWayNode[i] >= 0 && (a.inTurn || distToEnd >= JUNCTION_CLAIM_DIST)) {
      this.fourWayNode[i] = -1;
      this.fourWayStop[i] = 0;
    }
  }

  /** Where it drives on its piece of road for the cars at the kerb (`kerbRoom`), looked up a few times a second. */
  private besideParked(a: TrafficAgent, i: number, dt: number): number {
    this.kerbLook[i] -= dt;
    if (!a.inTurn && this.kerbLook[i] <= 0) {
      this.kerbLook[i] = 0.2;
      this.kerbOffset[i] = this.kerbRoom(a, a.edge, a.x, a.z);
    }
    return this.kerbOffset[i];
  }

  /**
   * How far off the middle of `edge` `a` drives at (x, z), m: its lane's middle, or a little nearer the road's where
   * cars stand at the kerb and it would not fit between (a wide vehicle on a narrow street).
   */
  private kerbRoom(a: TrafficAgent, edge: RoadEdge, x: number, z: number): number {
    let offset = 2.6;
    if (edge.roadWidth > KERB_ROOM_ROAD) return offset;
    const body = a.sim.body ?? CAR_BODY;
    const { dx: ex, dz: ez } = edge;
    const n = this.graph.nodes[edge.from];
    for (let j = this.movingCapacity; j < this.agents.length; j++) {
      const b = this.agents[j];
      const dx = b.x - x, dz = b.z - z;
      if (!b.parked || b.away || Math.abs(dx) > KERB_SIGHT || Math.abs(dz) > KERB_SIGHT) continue;
      const other = b.sim.body ?? CAR_BODY;
      const along = dx * ex + dz * ez;
      if (along < -body.reach - other.reach - 1) continue;
      const side = (b.x - n.x) * -ez + (b.z - n.z) * ex;
      const across = Math.abs(Math.cos(b.yaw) * ex - Math.sin(b.yaw) * ez);
      // Far off and not along this piece of road: round a bend, where its place across the road can't be told yet.
      if (along > KERB_SIGHT / 2 && across > 0.15) continue;
      const want = side - body.radius - other.radius - (other.reach - other.radius) * across - KERB_GAP;
      // Stood right in the lane, or facing out into it: that takes going round, not keeping over.
      if (want < offset && want > KERB_LEAST) offset = want;
    }
    return offset;
  }

  /** Its place across the road this step (pulling out, over for a siren, a distracted driver's wander), and its speed. */
  private moveOver(a: TrafficAgent, i: number, now: DriveStep): void {
    const { dt } = now;
    const wander = now.tune.drift > 0 ? Math.sin(now.simTime * 1.65 + a.id * 2.3) * now.tune.drift : 0;
    const beside = this.besideParked(a, i, dt);
    const wantOffset = now.aside
      ? now.offset
      : a.overtaking
      ? OPPOSING_LANE_OFFSET
      : now.abortHold
        ? 0.35
        : now.yieldingToSiren && !now.vergeTaken && beside === 2.6
        ? Math.min(a.edge.roadWidth * 0.5 - 1.15, 4.1)
        : beside;
    now.prevOffset = a.laneOffset;
    // 6.6.2: an S-curve over the road the car covers (`laneShift.ts`), nose first, instead of the 3.8 / s chase
    // that slid a car 5 m sideways in under a second. A distracted driver's wander rides on top, eased in and out.
    const shift = this.laneShifts[i];
    const wg0 = this.wanderGain[i];
    now.wanderGain = wg0;
    if (a.laneOffset !== this.laneWritten[i]) {
      settleLaneShift(shift, a.laneOffset - wg0 * wander);
    }
    copyLaneShift(this.shiftUndo, shift);
    const wantWander = !a.overtaking && !now.abortHold && !now.yieldingToSiren ? 1 : 0;
    const wg = wg0 + (wantWander - wg0) * Math.min(1, dt * 0.8);
    this.wanderGain[i] = wg;
    a.laneOffset = stepLaneShift(shift, wantOffset, a.speed, dt) + wg * wander;
    this.laneWritten[i] = a.laneOffset;

    // v6.3.0: on burst tyres (a stinger) it runs on its rims at FLAT_TOP less of its top speed, for good.
    const flat = a.damage.flat ?? 0;
    if (flat > 0) now.speed = Math.min(now.speed, a.maxSpeed * (1 - FLAT_TOP * flat));
    const targetSpeed = now.speed;
    a.braking = targetSpeed < a.speed - 0.6 || (a.hazards && Math.sin(now.simTime * 10) > 0);
    const accel = targetSpeed > a.speed ? (now.panicking || a.emergency ? 8.2 : 5.4) : 13.0;
    now.prevSpeed = a.speed;
    a.speed += THREE.MathUtils.clamp(targetSpeed - a.speed, -accel * dt, accel * dt);
  }

  /**
   * 6.6.1: never into another vehicle's body. Where this step would take it (along the turn or the lane), and
   * whether that's deeper into anything: then it stays put this step (a hard stop; the headway it keeps makes that rare).
   * Returns whether it may go on with the step (false: it was taken off its lane instead).
   */
  private roomToMove(a: TrafficAgent, i: number, now: DriveStep): boolean {
    const { dt, player } = now;
    let blocker = -1;
    if (a.speed > 0.01 || (!a.inTurn && Math.abs(a.laneOffset - now.prevOffset) > 1e-5)) {
      const ds = a.speed * dt;
      let nx: number, nz: number;
      let nh = a.yaw;
      if (a.inTurn) {
        const u = Math.min(1, a.turnU + ds / a.turnLen);
        const om = 1 - u;
        nx = om * om * a.p0x + 2 * om * u * a.p1x + u * u * a.p2x;
        nz = om * om * a.p0z + 2 * om * u * a.p1z + u * u * a.p2z;
        const tx = 2 * om * (a.p1x - a.p0x) + 2 * u * (a.p2x - a.p1x);
        const tz = 2 * om * (a.p1z - a.p0z) + 2 * u * (a.p2z - a.p1z);
        // Its nose follows the curve at the pace `pose` allows.
        if (tx * tx + tz * tz > 1e-4) {
          const turnStep = (1.5 + Math.min(1.85, a.speed * 0.18)) * dt;
          nh = a.yaw + THREE.MathUtils.clamp(wrapAngle(Math.atan2(tx, tz) - a.yaw), -turnStep, turnStep);
        }
      } else {
        const np = this.graph.lanePosition(a.edge, Math.min(1, a.t + ds / Math.max(1, a.edge.length)), a.laneOffset, this.lanePoint);
        nx = np.x;
        nz = np.z;
      }
      // A long vehicle's nose swings about its rear axle (`advance`): where that leaves it pointing.
      const pv = this.pivotOf(a);
      if (pv > 0) nh = a.speed > PIVOT_MIN_SPEED ? Math.atan2(nx - (a.x - Math.sin(a.yaw) * pv), nz - (a.z - Math.cos(a.yaw) * pv)) : a.yaw;
      blocker = this.bodyBlocker(a, nx, nz, nh);
    }
    if (blocker !== -1) {
      a.speed = 0;
      a.laneOffset = now.prevOffset;
      copyLaneShift(this.laneShifts[i], this.shiftUndo);
      this.wanderGain[i] = now.wanderGain;
      this.laneWritten[i] = a.laneOffset;
      a.braking = true;
      this.blockTime[i] += dt;
      this.blockerOf[i] = blocker;
      if (this.blockTime[i] > BLOCK_GIVE_UP) {
        // Held by something that isn't going anywhere (a parked, woken or burnt-out car in the road, or a car held
        // by this one in turn; one of the game's own vehicles for twice as long: the original's drivers push
        // through after a long wait): recycled where nobody sees, else woken to back out and round it.
        const b = blocker >= 0 ? this.agents[blocker] : null;
        if (b ? b.loose || b.parked || b.wrecked || !b.occupied || (this.blockerOf[blocker] === i && !b.sceneLocked) : this.blockTime[i] > BLOCK_GIVE_UP * 2) {
          this.blockTime[i] = 0;
          this.blockerOf[i] = -1;
          const unseen = player !== null && hypot2(a.x - player.x, a.z - player.z) > UNSEEN_RANGE;
          if (!(player && unseen && !a.call && this.recycleAgentNear(a, player.x, player.z, 54, 126))) {
            this.wake(a);
            a.recoverGear = -1;
            a.recoverLeg = 0;
          }
          return false;
        }
      }
    } else {
      this.blockTime[i] = 0;
      this.blockerOf[i] = -1;
    }
    return true;
  }

  /** Along its lane or its turn by what its speed covers; leaves the way it should point in `now.desiredYaw`. */
  private advance(a: TrafficAgent, i: number, now: DriveStep): void {
    const { dt } = now;
    const x0 = a.x, z0 = a.z, yaw0 = a.yaw;
    let desiredYaw = a.yaw;
    let teleported = false;
    if (a.inTurn) {
      a.turnU += (a.speed * dt) / a.turnLen;
      if (a.turnU >= 1) {
        const excessDist = (a.turnU - 1) * a.turnLen;
        if (a.nextEdge) {
          a.edge = a.nextEdge;
          a.t = Math.min(0.85, a.turnExitT + excessDist / Math.max(1, a.edge.length));
        } else {
          a.t = 0.05;
        }
        a.nextEdge = null;
        a.inTurn = false;
        const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset, this.lanePoint);
        a.x = pos.x;
        a.z = pos.z;
        desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
      } else {
        const u = a.turnU;
        const om = 1 - u;
        a.x = om * om * a.p0x + 2 * om * u * a.p1x + u * u * a.p2x;
        a.z = om * om * a.p0z + 2 * om * u * a.p1z + u * u * a.p2z;
        const tx = 2 * om * (a.p1x - a.p0x) + 2 * u * (a.p2x - a.p1x);
        const tz = 2 * om * (a.p1z - a.p0z) + 2 * u * (a.p2z - a.p1z);
        if (tx * tx + tz * tz > 1e-4) {
          desiredYaw = Math.atan2(tx, tz);
        }
      }
    } else {
      a.t += (a.speed * dt) / Math.max(1, a.edge.length);
      const turnLead = a.nextEdge ? this.turnLead(a.edge, a.nextEdge) : 0;
      const remDist = (1 - a.t) * a.edge.length;

      if (a.nextEdge && remDist <= turnLead && this.isArbitrated(a.edge.to) && this.heldJunction[i] !== a.edge.to) {
        // No reservation for this junction box: hold at the box entry instead of starting the turn. 6.6.1: one
        // already past it (put back on its lane there after a knock) holds where it is: pulled back, it would land
        // in whoever is queued behind.
        const entryT = 1 - turnLead / Math.max(1, a.edge.length);
        if (a.t - entryT < 0.3 / Math.max(1, a.edge.length)) a.t = Math.min(a.t, entryT);
        else a.t -= (a.speed * dt) / Math.max(1, a.edge.length);
        a.speed = 0;
        const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset, this.lanePoint);
        a.x = pos.x;
        a.z = pos.z;
        desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
      } else if (a.nextEdge && remDist <= turnLead) {
        this.beginIntersectionTurn(a, a.nextEdge);
      } else {
        const atDeadEnd = !a.nextEdge && (1 - a.t) * a.edge.length < 3.0 && a.speed < 0.3;
        if (a.t >= 1 || atDeadEnd) {
          const nxt = a.nextEdge ?? this.pickNextEdge(a, now.simTime);
          a.nextEdge = null;
          if (nxt) {
            a.edge = nxt;
            a.t = 0.04;
          } else {
            teleported = this.handleDeadEnd(a);
          }
        }
        const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset, this.lanePoint);
        const prevX = a.x, prevZ = a.z;
        a.x = pos.x;
        a.z = pos.z;
        const mvx = a.x - prevX, mvz = a.z - prevZ;
        if (teleported) {
          desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
          a.yaw = desiredYaw;
        } else {
          // Along its motion, as if going at least YAW_FLOOR_SPEED forward (6.6.1): creeping in a queue, a
          // lane-offset change (drift, pull-over) is mostly sideways and would slew the car to and fro.
          // Standing still it's a sideways shuffle, so the slew fades in from a crawl (no switch to flick between).
          const ex = a.edge.dx, ez = a.edge.dz;
          const mvF = Math.max(mvx * ex + mvz * ez, YAW_FLOOR_SPEED * dt);
          const mvL = (-mvx * ez + mvz * ex) * THREE.MathUtils.clamp((a.speed - 0.3) / 1.5, 0, 1);
          desiredYaw = Math.atan2(ex * mvF - ez * mvL, ez * mvF + ex * mvL);
        }
      }
    }

    // 6.6.1 rear-axle steering (`VehicleSpec.pivot`, the long vehicles): its middle keeps to the lane and its rear
    // axle trails it, moving only along the way it points (a bus's tail follows instead of swinging out).
    const pivot = this.pivotOf(a);
    if (pivot > 0 && !teleported && a.speed > PIVOT_MIN_SPEED) {
      const mx = a.x - x0, mz = a.z - z0;
      const rx = a.x - (x0 - Math.sin(yaw0) * pivot);
      const rz = a.z - (z0 - Math.cos(yaw0) * pivot);
      desiredYaw = mx * mx + mz * mz > 1e-10 && rx * rx + rz * rz > 1e-6 ? Math.atan2(rx, rz) : a.yaw;
    } else if (pivot > 0 && !teleported) {
      // Standing (a queue, a lane-offset change at a crawl): a sideways nudge isn't a turn.
      desiredYaw = a.yaw;
    }
    now.desiredYaw = desiredYaw;
  }

  /** Turn toward `desiredYaw` no faster than a car can, and the look of it: steering, lean, roll and pitch. */
  private pose(a: TrafficAgent, desiredYaw: number, longAccel: number, dt: number): void {
    const pivot = this.pivotOf(a);
    const yawDiff = wrapAngle(desiredYaw - a.yaw);
    const maxSteerRate = (pivot > 0 ? 4 : 1.5 + Math.min(1.85, a.speed * 0.18)) * dt;
    const yawStep = THREE.MathUtils.clamp(yawDiff, -maxSteerRate, maxSteerRate);
    a.yaw = wrapAngle(a.yaw + yawStep);
    const instYawRate = yawStep / dt;
    a.yawRate += (instYawRate - a.yawRate) * Math.min(1, dt * 10);

    const targetSteer = THREE.MathUtils.clamp(a.yawRate * 0.48, -0.45, 0.45);
    a.steerAngle += (targetSteer - a.steerAngle) * Math.min(1, dt * 12);

    const leanShare = this.profile.archetypes[a.archetype]?.leanShare;
    if (leanShare !== undefined) {
      // Ridden astride (1:1 original): its lane motion as the sim's (`leanOf`: yaw rate × forward speed).
      a.lean += (bikeLean(a.yawRate * a.speed) * leanShare - a.lean) * Math.min(1, dt * LEAN_FOLLOW);
      a.roll = drawnLean(a.lean);
    } else {
      const isBike = this.profile.archetypes[a.archetype]?.twoWheeler === true;
      const rollScale = isBike ? 0.022 : 0.0085;
      const rollCap = isBike ? 0.28 : 0.075;
      const targetRoll = this.visualHooks?.pose && !isBike ? 0 : THREE.MathUtils.clamp(-a.yawRate * a.speed * rollScale, -rollCap, rollCap);
      a.roll += (targetRoll - a.roll) * Math.min(1, dt * 8);
    }
    const targetPitch = this.visualHooks?.pose ? 0 : THREE.MathUtils.clamp(-longAccel * 0.004, -0.045, 0.045);
    a.pitch += (targetPitch - a.pitch) * Math.min(1, dt * 8);
  }

  /** Woken cars run into the rest (and wake what they hit). */
  private collideWoken(): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (!a.loose) continue;
      for (let j = 0; j < this.agents.length; j++) {
        const b = this.agents[j];
        if (b === a || b.sceneLocked || (b.loose && j < i)) continue;
        if (!bodiesMayTouch(a.sim, b.sim)) continue;
        const bx = b.sim.x, bz = b.sim.z;
        const ma = this.specFor(a.archetype).mass;
        const mb = this.specFor(b.archetype).mass;
        const impact = collideVehiclesFully(a.sim, b.sim, this.contact, ma, mb);
        if (impact > 0 || bx !== b.sim.x || bz !== b.sim.z) {
          this.wake(b);
          this.pullFromSim(a);
        }
        if (impact > 0) {
          // v6.3.0, 1:1 original: the rammer takes less than the car it hits, the heavier car less than the lighter.
          const c = this.contact;
          this.damageAgent(a, crashDamage(impact, c.closingA, c.closingB, ma, mb), impact, false);
          this.damageAgent(b, crashDamage(impact, c.closingB, c.closingA, mb, ma), impact, false);
          if (this.onCrash) {
            this.onCrash(a, impact, b);
            this.onCrash(b, impact, a);
          }
        }
      }
    }
  }

  /**
   * v6.3.0 fire and explosions (1:1 original main loop): a driver gets out of a burning car; it burns down and
   * goes up (the game does the blast on the `wrecked` event); a wreck burns out and smoulders.
   */
  private burn(safeDt: number): void {
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.away) continue;
      if (a.stall > 0) a.stall = Math.max(0, a.stall - safeDt);
      const d = a.damage;
      if (d.wrecked) {
        a.wreckAge += safeDt;
        continue;
      }
      if (d.burning && a.occupied && !a.sceneLocked) {
        a.occupied = false;
        a.rageTimer = 0;
        a.panicTimer = 0;
        const sideX = a.x - Math.cos(a.yaw) * 1.85;
        const sideZ = a.z + Math.sin(a.yaw) * 1.85;
        this.pendingEvents.push({ kind: 'fireBail', agent: a, x: sideX, z: sideZ, yaw: a.yaw });
      }
      if (stepDamage(d, safeDt)) {
        a.wreckAge = 0;
        a.occupied = false;
        a.rageTimer = 0;
        a.panicTimer = 0;
        a.alarmTimer = 0;
        a.hazards = false;
        a.stall = 0;
        this.pendingEvents.push({ kind: 'wrecked', agent: a, x: a.x, z: a.z });
      }
    }
  }

  /**
   * Integrate once per physics tick, including cars temporarily outside
   * the draw radius. Index by the stable agent slot, never its packed GPU
   * slot. Signed longitudinal speed lets reversing cars roll backwards.
   */
  private rollWheels(dt: number, safeDt: number): void {
    for (const batch of this.archetypeBatches) {
      if (!batch.wheelRadius || !(dt > 0)) continue;
      const phasePerSpeed = safeDt / batch.wheelRadius;
      for (let i = 0; i < batch.agentIndices.length; i++) {
        const a = this.agents[batch.agentIndices[i]];
        if (!a.away && !a.tipped && a.speed)
          batch.wheelAngles[i] = (batch.wheelAngles[i] + a.speed * phasePerSpeed) % (2 * Math.PI);
      }
    }
  }

  /** How far behind its middle `a` turns about (its archetype's rear axle, `VehicleSpec.pivot`; 0: about its middle), m. */
  private pivotOf(a: TrafficAgent): number {
    return this.specFor(a.archetype).pivot ?? 0;
  }

  /** The body-check buckets' cell for (x, z). */
  private cellOf(x: number, z: number): number {
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    return ((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0) & (CELL_TABLE - 1);
  }

  /** Bucket every agent by where it is (once an update: cells are wider than two bodies plus a step). */
  private bucketAgents(): void {
    this.cellHead.fill(-1);
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.away) continue;
      const c = this.cellOf(a.x, a.z);
      this.cellNext[i] = this.cellHead[c];
      this.cellHead[c] = i;
    }
  }

  /**
   * Would moving `a`'s middle to (nx, nz) at heading `nh` take it deeper into another vehicle's body (agents, and the
   * game's `externalBodies`)? Returns the blocker's agent index, -2 for an external body, -1 for none.
   */
  private bodyBlocker(a: TrafficAgent, nx: number, nz: number, nh: number): number {
    const ab = a.sim.body ?? CAR_BODY;
    const ext = this.externalBodies;
    for (let k = 0; k < ext.length; k++) {
      const e = ext[k];
      if (e === a.sim || e.y > CLEARANCE_Y) continue;
      const eb = e.body ?? CAR_BODY;
      const d1 = bodyOverlap(nx, nz, nh, ab, e.x, e.z, e.heading, eb, BODY_MARGIN);
      if (d1 > 0 && d1 > bodyOverlap(a.x, a.z, a.yaw, ab, e.x, e.z, e.heading, eb, BODY_MARGIN) + 1e-6) return -2;
    }
    const cx = Math.floor(a.x / CELL);
    const cz = Math.floor(a.z / CELL);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const c = ((Math.imul(cx + ox, 73856093) ^ Math.imul(cz + oz, 19349663)) >>> 0) & (CELL_TABLE - 1);
        for (let j = this.cellHead[c]; j >= 0; j = this.cellNext[j]) {
          const b = this.agents[j];
          if (b === a || b.away) continue;
          // A woken car is where its physics put it; a lane car where it was drawn.
          const bx = b.loose ? b.sim.x : b.x;
          const bz = b.loose ? b.sim.z : b.z;
          const bh = b.loose ? b.sim.heading : b.yaw;
          if (b.loose && b.sim.y > CLEARANCE_Y) continue;
          const bb = b.sim.body ?? CAR_BODY;
          const d1 = bodyOverlap(nx, nz, nh, ab, bx, bz, bh, bb, BODY_MARGIN);
          if (d1 > 0 && d1 > bodyOverlap(a.x, a.z, a.yaw, ab, bx, bz, bh, bb, BODY_MARGIN) + 1e-6) return j;
        }
      }
    }
    return -1;
  }

  /** Would `a` put back on its lane (`recoverEdge` at `recoverT`, square to it) touch any other vehicle's body? */
  private laneSpotTaken(a: TrafficAgent): boolean {
    const e = a.recoverEdge!;
    const p = this.graph.lanePosition(e, a.recoverT, 2.6);
    const h = Math.atan2(e.dx, e.dz);
    const ab = a.sim.body ?? CAR_BODY;
    for (const o of this.externalBodies) {
      if (o !== a.sim && o.y <= CLEARANCE_Y && bodyOverlap(p.x, p.z, h, ab, o.x, o.z, o.heading, o.body ?? CAR_BODY, BODY_MARGIN) > 0) return true;
    }
    for (const b of this.agents) {
      if (b === a || b.away) continue;
      if (bodyOverlap(p.x, p.z, h, ab, b.sim.x, b.sim.z, b.sim.heading, b.sim.body ?? CAR_BODY, BODY_MARGIN) > 0) return true;
    }
    return false;
  }

  /** Copy a lane-following car's motion into its physics state. */
  private mirrorSim(a: TrafficAgent): void {
    const s = a.sim;
    s.x = a.x;
    s.z = a.z;
    s.heading = a.yaw;
    const v = a.parked || a.wrecked || this.rounds[a.id] ? a.speed : Math.max(0, a.speed);
    s.vx = Math.sin(a.yaw) * v;
    s.vz = Math.cos(a.yaw) * v;
    s.yawRate = a.yawRate;
    s.y = 0;
    s.vy = 0;
    s.airborne = false;
  }

  /** Copy a woken car's physics state back into what's drawn and read. */
  private pullFromSim(a: TrafficAgent): void {
    const s = a.sim;
    a.x = s.x;
    a.z = s.z;
    a.yaw = s.heading;
    a.yawRate = s.yawRate;
    a.speed = forwardSpeed(s);
  }

  /** Back on lane-following (or at rest) from physics: clear what the hit left. */
  private settle(a: TrafficAgent): void {
    a.loose = false;
    a.looseTime = 0;
    a.recoverReverse = 0;
    a.recoverStuck = 0;
    a.recoverEdge = null;
    a.recoverGaveUp = false;
    a.recoverCircles = 0;
    const s = a.sim;
    s.spin = s.slide = s.burnout = s.launchTime = 0;
    this.mirrorSim(a);
  }

  /**
   * Hand a car to physics: call after a collision moved or shoved its `sim` (the player's car, police,
   * a blast). Lane-following cars keep their `sim` mirrored, so it starts from how the car was moving.
   */
  wake(a: TrafficAgent): void {
    if (a.sceneLocked) return;
    if (!a.loose) {
      this.dropRound(a.id);
      a.loose = true;
      a.looseTime = 0;
      a.inTurn = false;
      a.nextEdge = null;
      a.overtaking = false;
      a.recoverEdge = null;
      a.recoverRefresh = 0;
      a.recoverStuck = 0;
      a.recoverReverse = 0;
      a.recoverGear = 1;
      a.recoverLeg = 0;
      a.recoverSteer = 0;
      a.recoverTurned = 0;
      a.recoverWinT = 0;
      a.recoverWinX = a.sim.x;
      a.recoverWinZ = a.sim.z;
      a.recoverCircles = 0;
      a.recoverGaveUp = false;
    }
    this.pullFromSim(a);
  }

  /**
   * The player took a parked car. A map-owned one (`home`) leaves the world (the player now has it); any other goes
   * as {@link takeAgent}.
   */
  takeParked(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): void {
    if (!a.home) {
      this.takeAgent(a, cx, cz, minR, maxR);
      return;
    }
    this.putAway(a);
  }

  /**
   * The player took car `a` (carjacked, or stolen from the kerb): the player now drives it, so it must leave where it
   * stands. It is respawned (parked or on a lane, as it was) on a free spot `[minR, maxR]` m from (`cx`, `cz`), or
   * failing that anywhere at least {@link TAKEN_MIN_R} m away; with nowhere free (a small map, a crowded one) it is put
   * away off the world and comes back once a spot clears. It is never left where it stood: that was a second copy of
   * the stolen car.
   */
  takeAgent(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): void {
    this.awaitingSpot.delete(a);
    if (this.respawnTaken(a, cx, cz, minR, maxR)) return;
    this.putAway(a);
    this.awaitingSpot.add(a);
  }

  /** Respawn taken car `a` in `[minR, maxR]` m of (`cx`, `cz`), else anywhere {@link TAKEN_MIN_R} m off. */
  private respawnTaken(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): boolean {
    const place = (lo: number, hi: number) => (a.parked ? this.recycleParkedNear(a, cx, cz, lo, hi) : this.recycleAgentNear(a, cx, cz, lo, hi));
    return place(minR, maxR) || place(Math.min(minR, TAKEN_MIN_R), 1e9);
  }

  /** Off the world: not simulated, drawn or hit. */
  private putAway(a: TrafficAgent): void {
    this.resetAgentClaims(a);
    if (a.loose) this.settle(a);
    a.call = null;
    a.away = true;
    a.x = a.z = 1e6;
    a.speed = 0;
    this.mirrorSim(a);
  }

  /** Bring back taken cars that were put away for want of a spot, out of the player's way. */
  private returnTakenCars(px: number, pz: number): void {
    for (const a of this.awaitingSpot) {
      if (!this.respawnTaken(a, px, pz, 70, 260)) continue;
      a.away = false;
      this.awaitingSpot.delete(a);
    }
  }

  /**
   * A bike's rider thrown off in a hard crash (1:1 original `throwRider`): the bike is left on its side, nobody
   * aboard, scraping to a stop on physics. The game puts the rider on the road. Returns false if it was already down.
   */
  tipOver(a: TrafficAgent): boolean {
    if (a.tipped || a.sceneLocked) return false;
    a.tipped = true;
    a.occupied = false;
    a.lean = 0;
    a.roll = TIPPED_ROLL;
    a.rageTimer = 0;
    a.panicTimer = 0;
    this.wake(a);
    return true;
  }

  /** One step of a woken car: `stepVehicle`, walls, and (with a driver) the drive back to its lane. */
  private stepLoose(a: TrafficAgent, dt: number, collision?: CollisionWorld): void {
    const s = a.sim;
    a.looseTime += dt;
    const driven = a.occupied && !a.parked && !a.wrecked && a.rageTimer <= 0;
    let c = NO_CONTROLS;
    let rejoin = false;
    if (driven && a.stall > 0) {
      // Stung (a stinger): stamp on the brake and sit a moment.
      c = forwardSpeed(s) > 0.5 ? STALL_BRAKE : NO_CONTROLS;
    } else if (driven && a.recoverGaveUp) {
      // Gave up getting back to its lane: it waits, hazards on, and goes once nobody is looking.
      c = GAVE_UP;
      a.hazards = true;
      if (hypot2(s.x - this.playerX, s.z - this.playerZ) > UNSEEN_RANGE && this.recycleAgentNear(a, this.playerX, this.playerZ, 54, 126)) return;
    } else if (driven && s.spin < 0.2) {
      c = this.steerBack;
      rejoin = this.recoveryControls(a, dt, c);
      this.watchCircling(a, dt);
    }
    this.fromScratch.x = s.x;
    this.fromScratch.z = s.z;
    const ground = this.groundFor?.(a);
    // A bike on its side scrapes along (1:1 original: `slideOnSide`, then the integrator with no controls).
    const landed = a.tipped ? stepTipped(s, this.specFor(a.archetype), dt, undefined, ground) : stepVehicle(s, c, this.specFor(a.archetype), dt, a.damage, ground);
    this.afterStep?.(a, landed);
    this.beforeWalls?.(a);
    const wallImpact = collision ? collideVehicleStatic(s, collision, undefined, this.fromScratch) : 0;
    this.collideExtra?.(a, this.fromScratch);
    this.pullFromSim(a);
    if (wallImpact > 0) {
      // v6.3.0, 1:1 original: a wall costs `impactDamage`.
      this.damageAgent(a, impactDamage(wallImpact), wallImpact, false);
      this.onCrash?.(a, wallImpact);
    }
    a.braking = c.throttle < 0 || (a.hazards && Math.sin(a.looseTime * 10) > 0);
    a.steerAngle += (THREE.MathUtils.clamp(-c.steer * 0.45, -0.45, 0.45) - a.steerAngle) * Math.min(1, dt * 12);
    const sp = hypot2(s.vx, s.vz);
    const leanShare = this.profile.archetypes[a.archetype]?.leanShare;
    if (a.tipped) a.roll = TIPPED_ROLL;
    else if (leanShare !== undefined) {
      a.lean = followLean(a.lean, s, leanShare, dt, a.wrecked);
      a.roll = drawnLean(a.lean);
    } else {
      const targetRoll = this.visualHooks?.pose ? 0 : THREE.MathUtils.clamp(-s.yawRate * sp * 0.0085, -0.075, 0.075);
      a.roll += (targetRoll - a.roll) * Math.min(1, dt * 8);
    }
    // Up a ramp the nose lifts; in the air it follows the arc.
    a.pitch += (rampBodyPitch(s) - a.pitch) * Math.min(1, dt * 8);

    if (!driven) {
      // Nobody driving it: it rolls to a stop where it was shoved and stays there.
      if (s.spin === 0 && sp < 0.15 && Math.abs(s.yawRate) < 0.05) {
        a.speed = 0;
        this.settle(a);
      }
      return;
    }
    // Back onto its lane only with all four wheels on the road (not mid-jump or up a ramp), and not into anyone
    // (6.6.1: lane cars don't push each other apart, so it waits on physics until its spot in the lane is clear).
    if (rejoin && a.recoverEdge && !s.airborne && s.y <= 0 && !this.laneSpotTaken(a)) {
      a.edge = a.recoverEdge;
      a.t = a.recoverT;
      a.nextEdge = null;
      a.inTurn = false;
      a.laneOffset = 2.6;
      a.speed = Math.max(0, forwardSpeed(s));
      this.settle(a);
    }
  }

  /**
   * 6.6.1: a woken car going round in circles (more than a full turn in CIRCLE_WINDOW s, under CIRCLE_SPAN m from
   * where it began) backs out and picks its lane afresh; the second time, or after RECOVER_GIVE_UP s without its
   * lane, it gives up (`recoverGaveUp`).
   */
  private watchCircling(a: TrafficAgent, dt: number): void {
    const s = a.sim;
    a.recoverTurned += Math.abs(s.yawRate) * dt;
    a.recoverWinT += dt;
    if (a.recoverWinT >= CIRCLE_WINDOW) {
      if (a.recoverTurned > Math.PI * 2 && hypot2(s.x - a.recoverWinX, s.z - a.recoverWinZ) < CIRCLE_SPAN) {
        a.recoverCircles++;
        a.recoverGear = -1;
        a.recoverLeg = 0;
        a.recoverEdge = null;
        if (a.recoverCircles >= 2) a.recoverGaveUp = true;
      }
      a.recoverWinT = 0;
      a.recoverTurned = 0;
      a.recoverWinX = s.x;
      a.recoverWinZ = s.z;
    }
    if (a.looseTime > RECOVER_GIVE_UP) a.recoverGaveUp = true;
  }

  /** How well lane `e` (at its point nearest the car) suits a woken car to rejoin: distance plus a turn-round penalty. */
  private recoverScore(s: VehicleState, e: RoadEdge): number {
    const na = this.graph.nodes[e.from];
    const along = (s.x - na.x) * e.dx + (s.z - na.z) * e.dz;
    if (along < -8 || along > e.length + 8) return Infinity;
    const end = this.ends.get(e);
    if (end && end.left[end.edges.indexOf(e)] + e.length - along < TOO_NEAR_END) return Infinity;
    const t = THREE.MathUtils.clamp(along / Math.max(1, e.length), 0.04, 0.9);
    const lp = this.graph.lanePosition(e, t, 2.6, this.lanePoint);
    const d = hypot2(lp.x - s.x, lp.z - s.z);
    if (d > RECOVER_REACH) return Infinity;
    const align = Math.sin(s.heading) * e.dx + Math.cos(s.heading) * e.dz;
    return d + (align < -0.2 ? 18 : (1 - align) * 4.5);
  }

  /**
   * The recovery driver: back to the nearest lane running its way, then onto it. 6.6.1: it keeps the lane it chose
   * unless another is clearly better (no flip-flopping between two), eases its wheel, slows for a point it couldn't
   * turn into at its speed (never aiming inside its turning circle), and backs out in legs of at least REVERSE_MIN s.
   */
  private recoveryControls(a: TrafficAgent, dt: number, out: VehicleControls): boolean {
    const s = a.sim;
    const spec = this.specFor(a.archetype);
    a.recoverRefresh -= dt;
    if (!a.recoverEdge || a.recoverRefresh <= 0) {
      a.recoverRefresh = 0.5;
      const keep = a.recoverEdge ? this.recoverScore(s, a.recoverEdge) : Infinity;
      let best: RoadEdge | null = null;
      let bestScore = Infinity;
      const near = this.nearRoads;
      const count = this.graph.edgesNear(s.x, s.z, RECOVER_REACH + 4, near);
      for (let ei = 0; ei < count; ei++) {
        const e = near[ei];
        const sc = this.recoverScore(s, e);
        // Of two as good, the first in the map.
        if (sc < bestScore || (sc === bestScore && best && e.id < best.id)) {
          bestScore = sc;
          best = e;
        }
      }
      // Switch lanes only for a clearly better one (3 m): two near-equal lanes would otherwise swap every refresh.
      if (best && best !== a.recoverEdge && bestScore < keep - 3) a.recoverEdge = best;
      else if (!a.recoverEdge || keep === Infinity) a.recoverEdge = best;
    }
    const e = a.recoverEdge;
    out.handbrake = false;
    if (!e) {
      out.throttle = -0.4;
      out.steer = 0;
      return false;
    }
    const na = this.graph.nodes[e.from];
    const along = (s.x - na.x) * e.dx + (s.z - na.z) * e.dz;
    a.recoverT = THREE.MathUtils.clamp(along / Math.max(1, e.length), 0.04, 0.9);
    const here = this.graph.lanePosition(e, a.recoverT, 2.6, this.lanePoint);
    const cross = hypot2(here.x - s.x, here.z - s.z);
    const laneYaw = Math.atan2(e.dx, e.dz);
    const yawOff = wrapAngle(laneYaw - s.heading);
    const vF = forwardSpeed(s);
    if (cross < REJOIN_CROSS && Math.abs(yawOff) < REJOIN_ANGLE && s.spin === 0 && vF > -0.5) {
      out.throttle = 0;
      out.steer = 0;
      return true;
    }
    // Aim a little way down the lane (closer when it's nearly there, so it lines up square).
    const lead = THREE.MathUtils.clamp(cross * 1.6 + 3, 4, 12);
    const aimT = THREE.MathUtils.clamp((along + lead) / Math.max(1, e.length), 0.04, 1);
    const aim = this.graph.lanePosition(e, aimT, 2.6, this.lanePoint);
    const ax = aim.x - s.x, az = aim.z - s.z;
    const diff = wrapAngle(Math.atan2(ax, az) - s.heading);
    a.recoverLeg += dt;

    // Gear: back out when stuck (wanting to move, not moving) or pointing well away from the aim at a crawl; a leg
    // backing out lasts REVERSE_MIN s at least and ends once the nose has come round (hysteresis: no gear hunting).
    if (a.recoverGear < 0) {
      if (a.recoverLeg > REVERSE_MIN && (Math.abs(diff) < 1.2 || a.recoverLeg > REVERSE_MIN * 2.5)) {
        a.recoverGear = 1;
        a.recoverLeg = 0;
        a.recoverStuck = 0;
      }
    } else {
      if (Math.abs(vF) < 0.8) a.recoverStuck += dt;
      else a.recoverStuck = 0;
      if (a.recoverStuck > 1.6 || (Math.abs(diff) > 2.2 && Math.abs(vF) < 3 && a.recoverLeg > 0.5)) {
        a.recoverGear = -1;
        a.recoverLeg = 0;
        a.recoverStuck = 0;
      }
    }

    let throttle: number;
    let want: number;
    if (a.recoverGear < 0) {
      // Reversing flips which way the wheel turns the car: opposite lock swings the nose round toward the aim.
      want = -3;
      throttle = vF > 0.5 ? -1 : -0.75;
    } else {
      want = Math.abs(diff) > 0.9 ? 3 : RECOVER_SPEED;
      // Never aim inside the turning circle: the radius that reaches the aim point, and the speed that turns that tight.
      const dist = hypot2(ax, az);
      const need = dist / Math.max(0.05, 2 * Math.sin(Math.min(Math.abs(diff), Math.PI / 2)));
      const turnable = Math.min(need * spec.steerRate * 0.8, Math.sqrt(spec.latAccel * need) * 0.8);
      want = Math.max(1.2, Math.min(want, turnable));
      throttle = THREE.MathUtils.clamp((want - vF) * 0.45, -1, 0.7);
    }
    const wantSteer = THREE.MathUtils.clamp(-diff * 2.3, -1, 1) * (a.recoverGear < 0 ? -1 : 1);
    a.recoverSteer += THREE.MathUtils.clamp(wantSteer - a.recoverSteer, -STEER_EASE * dt, STEER_EASE * dt);
    out.throttle = throttle;
    out.steer = a.recoverSteer;
    return false;
  }

  private snapBackToNearestRoad(a: TrafficAgent): void {
    let bestEdge = a.edge;
    let bestT = 0.5;
    let bestD2 = Infinity;
    for (let ei = 0; ei < this.graph.edges.length; ei++) {
      const e = this.graph.edges[ei];
      const na = this.graph.nodes[e.from];
      const rx = a.x - na.x;
      const rz = a.z - na.z;
      const t = THREE.MathUtils.clamp((rx * e.dx + rz * e.dz) / Math.max(1, e.length), 0.1, 0.85);
      const pos = this.graph.lanePosition(e, t, 2.6);
      const d2 = (pos.x - a.x) * (pos.x - a.x) + (pos.z - a.z) * (pos.z - a.z);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestEdge = e;
        bestT = t;
      }
    }
    this.resetAgentClaims(a);
    a.edge = bestEdge;
    a.t = bestT;
    a.nextEdge = null;
    a.inTurn = false;
    a.laneOffset = 2.6;
  }

  /** Respawn parked car `a` on a free parking spot `[minR, maxR]` m from (`cx`, `cz`). Returns false if none was found. */
  recycleParkedNear(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): boolean {
    // The map's own vehicles stay where the map parked them (or wherever they were shoved).
    if (a.home) return false;
    if (this.parkingSpots.length === 0) return false;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(this.parkingSpots.length, 48);
    for (let k = 0; k < tries; k++) {
      this.parkingCursor = (this.parkingCursor + 23) % this.parkingSpots.length;
      const sp = this.parkingSpots[this.parkingCursor];
      const dx = sp.x - cx;
      const dz = sp.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;

      let clear = true;
      for (let j = 0; j < this.agents.length; j++) {
        const b = this.agents[j];
        if (b === a) continue;
        if (Math.abs(b.x - sp.x) < 4.5 && Math.abs(b.z - sp.z) < 4.5) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;

      this.resetAgentClaims(a);
      a.x = sp.x;
      a.z = sp.z;
      a.yaw = sp.heading;
      a.speed = 0;
      a.yawRate = 0;
      a.steerAngle = 0;
      a.roll = 0;
      a.lean = 0;
      a.tipped = false;
      a.pitch = 0;
      a.parked = true;
      a.occupied = false;
      const wasWreck = a.wrecked;
      this.mend(a);
      this.settle(a);
      if (wasWreck) this.updateAgentPaint(a, trafficPaintHex(a.archetype, () => this.rand(), this.profile));
      a.alarmTimer = 0;
      a.hazards = false;
      return true;
    }
    return false;
  }

  /** Is there road enough about (x, z) for one more car (`metresPerCar`)? */
  private roomNear(x: number, z: number): boolean {
    if (this.metresPerCar <= 0) return true;
    const r2 = NEAR_RANGE * NEAR_RANGE;
    if (!(hypot2(x - this.laneAtX, z - this.laneAtZ) < 15)) {
      this.laneAtX = x;
      this.laneAtZ = z;
      this.laneNear = 0;
      for (const e of this.graph.edges) {
        if (this.sideTracks.has(e)) continue;
        const p = this.graph.lanePosition(e, 0.5, 0);
        if ((p.x - x) ** 2 + (p.z - z) ** 2 < r2) this.laneNear += e.length;
      }
    }
    let cars = 0;
    for (const a of this.agents) if (!a.away && !a.parked && (a.x - x) ** 2 + (a.z - z) ** 2 < r2) cars++;
    return cars < this.laneNear / this.metresPerCar;
  }

  /** Respawn moving car `a` on a free lane spot `[minR, maxR]` m from `(cx, cz)`. Returns false if none was found. */
  recycleAgentNear(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): boolean {
    a.call = null;
    const edges = this.graph.edges;
    if (edges.length === 0) return false;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(edges.length, 44);
    for (let k = 0; k < tries; k++) {
      this.recycleCursor = (this.recycleCursor + 17) % edges.length;
      const edge = edges[this.recycleCursor];
      // The original's `laneHooks.spawn`: never onto a causeway heading for its barrier (the far end of a crossing's
      // road): cars spawned there drove out to it, turned and came back, piling up on the bridge.
      if (edge.style === 'causeway' && this.runsIntoDeadEnd(edge)) continue;
      if (this.sideTracks.has(edge) || this.closedRoads.has(edge)) continue;
      const t = 0.18 + (((a.id * 31 + k * 13) % 58) / 100);
      // Kept off the junctions: there it would stand in the way of whoever is turning.
      if ((1 - t) * edge.length < SPAWN_JUNCTION_GAP && this.isArbitrated(edge.to)) continue;
      if (t * edge.length < SPAWN_JUNCTION_GAP && this.isArbitrated(edge.from)) continue;
      const pos = this.graph.lanePosition(edge, t, 2.6);
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;

      let clear = true;
      for (let j = 0; j < this.agents.length; j++) {
        const b = this.agents[j];
        if (b === a) continue;
        const bdx = b.x - pos.x;
        const bdz = b.z - pos.z;
        if (bdx * bdx + bdz * bdz < 9.0 * 9.0) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;
      // (Last: on a road that ends it counts the cars all the way up, which took a phone's whole frame asked of every road.)
      if (!this.mayAppear(a, edge, t)) continue;

      this.placeOnLane(a, edge, t);
      return true;
    }
    return false;
  }

  /** Put `a` on `edge` at `t`, whole and driving. */
  private placeOnLane(a: TrafficAgent, edge: RoadEdge, t: number): void {
    a.offRoad = false;
    a.siteAhead = 0;
    const pos = this.graph.lanePosition(edge, t, 2.6);
    this.resetAgentClaims(a);
    a.edge = edge;
    a.nextEdge = null;
    a.inTurn = false;
    a.t = t;
    a.x = pos.x;
    a.z = pos.z;
    a.yaw = Math.atan2(edge.dx, edge.dz);
    a.yawRate = 0;
    a.steerAngle = 0;
    a.roll = 0;
    a.lean = 0;
    a.tipped = false;
    a.pitch = 0;
    a.laneOffset = 2.6;
    a.overtaking = false;
    a.parked = false;
    a.occupied = true;
    const wasWreck = a.wrecked;
    this.mend(a);
    this.settle(a);
    a.panicTimer = 0;
    a.rageTimer = 0;
    a.alarmTimer = 0;
    a.hazards = false;
    a.reactTimer = 0;
    a.heldTimer = 0;
    a.trait = a.isPolice || a.emergency ? this.profile.defaultTrait : rollDriverTrait(this.rand(), this.profile);
    const tune = this.traitTune(a.trait);
    a.maxSpeed = a.emergency ? this.profile.emergencySpeed : edge.speedLimit * (0.78 + (a.id % 4) * 0.06) * tune.cruise;
    a.speed = a.maxSpeed * 0.72;
    if (wasWreck) this.updateAgentPaint(a, trafficPaintHex(a.archetype, () => this.rand(), this.profile));
  }

  private syncMeshes(simTime: number): void {
    const alarmFlash = Math.sin(simTime * 14) > 0;
    const hooks = this.visualHooks;
    if (this.archetypeBatches.length > 0) {
      const fx = this.drawFocusX;
      const fz = this.drawFocusZ;
      const r2 = this.drawRadius > 0 ? this.drawRadius * this.drawRadius : Infinity;
      for (const batch of this.archetypeBatches) {
        // v6.6.2: only the cars in the world (not `away`: taken, or put away by `setDensity`) and within the draw
        // radius take an instance slot (packed from 0, the batch's `count`): a batch with none in range costs no draw.
        let j = 0;
        for (let i = 0; i < batch.agentIndices.length; i++) {
          const a = this.agents[batch.agentIndices[i]];
          if (a.away) continue;
          if (r2 !== Infinity) {
            const dx = a.x - fx;
            const dz = a.z - fz;
            if (dx * dx + dz * dz > r2) continue;
          }
          const y = (a.loose && a.sim.y > 0 ? a.sim.y : this.heightAt(a.x, a.z)) + (a.tipped ? TIPPED_LIFT : 0);
          if (hooks?.visible && !hooks.visible(a, y)) continue;
          const k = j++;
          this.col.setHex(a.paintHex);
          batch.mesh.setColorAt(k, this.col);
          this.dummy.position.set(a.x, y, a.z);
          this.dummy.rotation.order = 'YXZ';
          this.dummy.rotation.set(a.pitch, a.yaw, a.roll);
          this.dummy.scale.set(1, 1, 1);
          hooks?.pose?.(a, this.dummy);
          this.dummy.updateMatrix();
          batch.mesh.setMatrixAt(k, this.dummy.matrix);
          const lamps = hooks?.lamps?.(a) ?? null;
          batch.brakingAttr.setX(k, lamps ? lamps.brake : a.braking ? 1 : 0);
          batch.steerAttr.setX(k, a.steerAngle);
          const angle = batch.wheelAngles[i];
          batch.wheelRollAttr.setXYZ(k, Math.cos(angle), Math.sin(angle), batch.wheelRadius);
          const sirenOn = !a.wrecked && !a.parked && (a.emergency || (a.isPolice && a.panicTimer > 0));
          batch.sirenAttr.setX(k, sirenOn ? 1 : 0);
          const headOn = a.wrecked || a.lightsOut
            ? 0
            : lamps
              ? lamps.head
              : a.alarmTimer > 0
                ? (alarmFlash ? 1.4 : 0)
                : a.occupied
                  ? 1
                  : 0;
          batch.headlightAttr.setX(k, headOn);
          this.col.setHex(a.paintHex);
          batch.wearAttr.setXYZW(k, a.wear, bodyworkDamage(a.damage), wearSeed(this.col.r, this.col.b, a.wear), a.wrecked ? 1 : 0);
        }
        batch.mesh.count = j;
        batch.mesh.visible = j > 0;
        if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
        batch.mesh.instanceMatrix.needsUpdate = true;
        batch.brakingAttr.needsUpdate = true;
        batch.steerAttr.needsUpdate = true;
        batch.sirenAttr.needsUpdate = true;
        batch.headlightAttr.needsUpdate = true;
      }
      return;
    }

    const flash = Math.sin(simTime * 16) > 0;
    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const y = (a.loose && a.sim.y > 0 ? a.sim.y : this.heightAt(a.x, a.z)) + (a.tipped ? TIPPED_LIFT : 0);

      this.dummy.position.set(a.x, y, a.z);
      this.dummy.rotation.order = 'YXZ';
      this.dummy.rotation.set(a.pitch, a.yaw, a.roll);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();

      this.bodyMesh.setMatrixAt(i, this.dummy.matrix);
      this.cabinMesh.setMatrixAt(i, this.dummy.matrix);
      this.headLightMesh.setMatrixAt(i, this.dummy.matrix);
      this.tailLightMesh.setMatrixAt(i, this.dummy.matrix);

      if ((a.isPolice || a.emergency) && !a.parked && !a.wrecked) {
        this.col.setHex(flash ? 0x3b82f6 : 0xef4444);
        this.headLightMesh.setColorAt(i, this.col);
        this.col.setHex(flash ? 0xef4444 : 0x3b82f6);
        this.tailLightMesh.setColorAt(i, this.col);
      } else if (!a.occupied || a.wrecked) {
        this.col.setHex(a.alarmTimer > 0 && alarmFlash ? 0xffe49a : 0x1e293b);
        this.headLightMesh.setColorAt(i, this.col);
        this.col.setHex(a.braking ? 0xf59e0b : 0x2a1010);
        this.tailLightMesh.setColorAt(i, this.col);
      } else {
        this.col.setHex(0xfff1cc);
        this.headLightMesh.setColorAt(i, this.col);
        this.col.setHex(a.braking ? 0xff2b20 : 0x991111);
        this.tailLightMesh.setColorAt(i, this.col);
      }
    }
    this.bodyMesh.instanceMatrix.needsUpdate = true;
    this.cabinMesh.instanceMatrix.needsUpdate = true;
    this.headLightMesh.instanceMatrix.needsUpdate = true;
    this.tailLightMesh.instanceMatrix.needsUpdate = true;
    if (this.headLightMesh.instanceColor) this.headLightMesh.instanceColor.needsUpdate = true;
    if (this.tailLightMesh.instanceColor) this.tailLightMesh.instanceColor.needsUpdate = true;
  }

  /** Remove & free every mesh, geometry, material and instanced GL buffer. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.awaitingSpot.clear();
    for (const m of [this.bodyMesh, this.cabinMesh, this.headLightMesh, this.tailLightMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    for (const b of this.archetypeBatches) {
      b.mesh.removeFromParent();
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
      b.mesh.dispose();
    }
    this.archetypeBatches = [];
    this.junctions.clear();
    this.pendingEvents.length = 0;
  }

  get isDisposed(): boolean {
    return this.disposed;
  }
}

export interface PedestrianAgent {
  id: number;
  edge: RoadEdge;
  t: number;
  side: 1 | -1;
  speed: number;
  baseSpeed: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  phase: number;
  shirtHex: number;
  pantsHex: number;
  skinHex: number;
  hairHex: number;
  hiddenByLod: boolean;
  pauseTimer?: number;
  panicTimer?: number;
}

const PED_SHIRTS = [0xe11d48, 0x0284c7, 0xf59e0b, 0x10b981, 0x8b5cf6, 0xf97316, 0x334155, 0xec4899, 0x14b8a6, 0x64748b];
const PED_PANTS = [0x1e293b, 0x273549, 0x3f3f46, 0x1f2937, 0x3b2f2f];
const PED_SKINS = [0xf2c9a6, 0xdca57c, 0xba825c, 0x8d583a, 0xe8bc98];
const PED_HAIRS = [0x1a1410, 0x3d281a, 0x6b4423, 0xa87c44, 0x22262e];

export class CrowdSystem {
  readonly pedestrians: PedestrianAgent[] = [];
  private readonly torsoMesh: THREE.InstancedMesh;
  private readonly headMesh: THREE.InstancedMesh;
  private readonly legLMesh: THREE.InstancedMesh;
  private readonly legRMesh: THREE.InstancedMesh;
  private readonly armLMesh: THREE.InstancedMesh;
  private readonly armRMesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly col = new THREE.Color();
  private seededAroundPlayer = false;
  private recycleCursor = 0;
  private stickMeshesVisible = true;
  private disposed = false;
  private readonly sepGrid = new SpatialHash2D<PedestrianAgent>(1.1);
  /** Pedestrian-pedestrian separation (personal space) via a per-frame spatial hash (O(n)). */
  separationEnabled = true;

  setStickMeshesVisible(visible: boolean): void {
    this.stickMeshesVisible = visible;
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.visible = visible;
    }
  }

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 48,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
  ) {
    const n = Math.max(1, count);

    const torsoGeo = new THREE.CylinderGeometry(0.18, 0.145, 0.54, 10);
    torsoGeo.scale(1.15, 1.0, 0.72);
    this.torsoMesh = new THREE.InstancedMesh(torsoGeo, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.72 }), n);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.frustumCulled = false;
    this.torsoMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const headBase = new THREE.SphereGeometry(0.135, 10, 8);
    headBase.scale(0.92, 1.08, 0.96);
    this.headMesh = new THREE.InstancedMesh(headBase, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.58 }), n);
    this.headMesh.frustumCulled = false;
    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const legGeo = new THREE.CapsuleGeometry(0.068, 0.56, 4, 7);
    legGeo.translate(0, -0.34, 0);
    const pantsMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.82 });
    this.legLMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legRMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legLMesh.frustumCulled = false;
    this.legRMesh.frustumCulled = false;
    this.legLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.legRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const armGeo = new THREE.CapsuleGeometry(0.052, 0.44, 4, 6);
    armGeo.translate(0, -0.26, 0);
    const armMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.74 });
    this.armLMesh = new THREE.InstancedMesh(armGeo, armMat, n);
    this.armRMesh = new THREE.InstancedMesh(armGeo, armMat, n);
    this.armLMesh.frustumCulled = false;
    this.armRMesh.frustumCulled = false;
    this.armLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.armRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // A graph without edges has no sidewalks to walk: keep the (empty) meshes but spawn nobody.
    const pedCount = graph.edges.length > 0 ? n : 0;
    for (let i = 0; i < pedCount; i++) {
      const edge = graph.edges[i % graph.edges.length];
      const t = (i * 0.29) % 0.9;
      const side: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const pos = graph.lanePosition(edge, t, side * (edge.roadWidth * 0.5 + 1.55));
      const isJogger = i % 6 === 0;
      const baseSpeed = isJogger ? 2.75 + (i % 3) * 0.2 : 1.22 + (i % 5) * 0.22;
      const shirtHex = PED_SHIRTS[i % PED_SHIRTS.length];
      const pantsHex = PED_PANTS[i % PED_PANTS.length];
      const skinHex = PED_SKINS[i % PED_SKINS.length];
      const hairHex = PED_HAIRS[i % PED_HAIRS.length];

      this.pedestrians.push({
        id: i,
        edge,
        t,
        side,
        speed: baseSpeed,
        baseSpeed,
        x: pos.x,
        z: pos.z,
        vx: edge.dx * baseSpeed,
        vz: edge.dz * baseSpeed,
        yaw: Math.atan2(edge.dx, edge.dz),
        phase: i * 1.1,
        shirtHex,
        pantsHex,
        skinHex,
        hairHex,
        hiddenByLod: false,
      });

      this.col.setHex(shirtHex);
      this.torsoMesh.setColorAt(i, this.col);
      this.armLMesh.setColorAt(i, this.col);
      this.armRMesh.setColorAt(i, this.col);
      this.col.setHex(pantsHex);
      this.legLMesh.setColorAt(i, this.col);
      this.legRMesh.setColorAt(i, this.col);
      this.col.setHex(skinHex);
      this.headMesh.setColorAt(i, this.col);
    }
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.count = pedCount;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      scene.add(m);
    }
    this.syncMeshes();
  }

  update(
    dt: number,
    simTime: number,
    threatPos?: THREE.Vector3,
    threatSpeed = 0,
    collisionWorld?: CollisionWorld,
  ): void {
    if (this.disposed) return;
    const safeDt = Math.min(Math.max(dt, 0.001), 0.05);
    if (this.separationEnabled) this.sepGrid.rebuild(this.pedestrians);
    if (threatPos && !this.seededAroundPlayer) {
      this.seededAroundPlayer = true;
      for (let i = 0; i < this.pedestrians.length; i++) {
        this.recyclePedNear(this.pedestrians[i], threatPos.x, threatPos.z, 10, 86);
      }
    }
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (threatPos) {
        const pdx = p.x - threatPos.x;
        const pdz = p.z - threatPos.z;
        if (pdx * pdx + pdz * pdz > 98 * 98) {
          this.recyclePedNear(p, threatPos.x, threatPos.z, 36, 90);
        }
      }

      const panicking = (p.panicTimer ?? 0) > 0;
      if (panicking) p.panicTimer = Math.max(0, (p.panicTimer ?? 0) - safeDt);

      if (!panicking) {
        if ((p.pauseTimer ?? 0) > 0) {
          p.pauseTimer = (p.pauseTimer ?? 0) - safeDt;
          p.vx *= Math.exp(-safeDt * 8);
          p.vz *= Math.exp(-safeDt * 8);
          p.speed = hypot2(p.vx, p.vz);
          continue;
        } else if (p.baseSpeed < 2.3 && ((i * 97 + Math.floor(simTime * 0.7)) % 420 === 0) && Math.sin(simTime * 3.1 + i) > 0.92) {
          p.pauseTimer = 2.4 + (i % 4) * 0.9;
        }
      }

      const activeBaseSpeed = panicking ? 4.6 : p.baseSpeed;
      p.t += (activeBaseSpeed * safeDt) / Math.max(1, p.edge.length);
      if (p.t >= 0.96) {
        const outs = this.graph.outgoing.get(p.edge.to) ?? [];
        const nonUturn = outs.filter((e) => e.to !== p.edge.from);
        const choices = nonUturn.length > 0 ? nonUturn : outs;
        const pick = choices[(i * 5 + Math.floor(simTime * 0.5)) % Math.max(1, choices.length)];
        if (pick) p.edge = pick;
        p.t = 0.06;
      }

      const lookT = Math.min(0.98, p.t + 3.2 / Math.max(4, p.edge.length));
      const targetPos = this.graph.lanePosition(p.edge, lookT, p.side * (p.edge.roadWidth * 0.5 + 1.55));
      const dx = targetPos.x - p.x;
      const dz = targetPos.z - p.z;
      const dist = hypot2(dx, dz);
      let desiredVx = dist > 0.05 ? (dx / dist) * activeBaseSpeed : p.edge.dx * activeBaseSpeed;
      let desiredVz = dist > 0.05 ? (dz / dist) * activeBaseSpeed : p.edge.dz * activeBaseSpeed;

      if (threatPos && Math.abs(threatSpeed) > 3.5) {
        const flee = steerFlee(p.x, p.z, threatPos.x, threatPos.z, 3.8, 8.0);
        if (flee.x !== 0 || flee.z !== 0) {
          desiredVx = flee.x;
          desiredVz = flee.z;
        }
      }

      if (this.separationEnabled) {
        const sep = this.sepGrid.separation(p, 1.1, 1.8);
        desiredVx += sep.x;
        desiredVz += sep.z;
      }

      const maxAccel = 5.5;
      const dvx = desiredVx - p.vx;
      const dvz = desiredVz - p.vz;
      const dvl = hypot2(dvx, dvz);
      const stepV = Math.min(dvl, maxAccel * safeDt);
      if (dvl > 1e-4) {
        p.vx += (dvx / dvl) * stepV;
        p.vz += (dvz / dvl) * stepV;
      }

      const nextX = p.x + p.vx * safeDt;
      const nextZ = p.z + p.vz * safeDt;
      if (collisionWorld) {
        const res = collisionWorld.resolveCircle(nextX, nextZ, 0.36);
        p.x = res.x;
        p.z = res.z;
        if (res.hit) {
          const vn = p.vx * res.normalX + p.vz * res.normalZ;
          if (vn < 0) {
            p.vx -= res.normalX * vn;
            p.vz -= res.normalZ * vn;
          }
        }
      } else {
        p.x = nextX;
        p.z = nextZ;
      }
      p.speed = hypot2(p.vx, p.vz);

      if (p.speed > 0.15) {
        const desiredYaw = Math.atan2(p.vx, p.vz);
        const diff = wrapAngle(desiredYaw - p.yaw);
        const maxTurn = 3.6 * safeDt;
        p.yaw = wrapAngle(p.yaw + THREE.MathUtils.clamp(diff * Math.min(1, safeDt * 7), -maxTurn, maxTurn));
      }
      p.phase += p.speed * safeDt * 4.8;
    }
    this.syncMeshes();
  }

  triggerPanic(x: number, z: number, radius = 28): void {
    const r2 = radius * radius;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      const dx = p.x - x;
      const dz = p.z - z;
      if (dx * dx + dz * dz <= r2) {
        p.panicTimer = 4.5 + (i % 4) * 0.8;
        p.pauseTimer = 0;
      }
    }
  }

  private recyclePedNear(p: PedestrianAgent, cx: number, cz: number, minR: number, maxR: number): void {
    const edges = this.graph.edges;
    if (edges.length === 0) return;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(edges.length, 40);
    for (let k = 0; k < tries; k++) {
      this.recycleCursor = (this.recycleCursor + 13) % edges.length;
      const edge = edges[this.recycleCursor];
      const t = 0.1 + (((p.id * 29 + k * 19) % 80) / 100);
      const pos = this.graph.lanePosition(edge, t, p.side * (edge.roadWidth * 0.5 + 1.55));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;
      p.edge = edge;
      p.t = t;
      p.x = pos.x;
      p.z = pos.z;
      p.vx = edge.dx * p.baseSpeed;
      p.vz = edge.dz * p.baseSpeed;
      p.yaw = Math.atan2(edge.dx, edge.dz);
      p.pauseTimer = 0;
      return;
    }
  }

  private syncMeshes(): void {
    if (!this.stickMeshesVisible) return;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.hiddenByLod) {
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.torsoMesh.setMatrixAt(i, this.dummy.matrix);
        this.headMesh.setMatrixAt(i, this.dummy.matrix);
        this.legLMesh.setMatrixAt(i, this.dummy.matrix);
        this.legRMesh.setMatrixAt(i, this.dummy.matrix);
        this.armLMesh.setMatrixAt(i, this.dummy.matrix);
        this.armRMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const y = this.heightAt(p.x, p.z);
      const stride = Math.min(1, p.speed / 2.2);
      const swing = Math.sin(p.phase) * 0.58 * stride;
      const bob = Math.abs(Math.sin(p.phase)) * 0.045 * stride;
      const cy = Math.cos(p.yaw);
      const sy = Math.sin(p.yaw);

      this.dummy.scale.set(1, 1, 1);
      this.dummy.rotation.order = 'YXZ';

      this.dummy.position.set(p.x, y + 1.04 + bob, p.z);
      this.dummy.rotation.set(0.06 * stride, p.yaw, Math.sin(p.phase) * 0.04 * stride);
      this.dummy.updateMatrix();
      this.torsoMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x, y + 1.48 + bob, p.z);
      this.dummy.rotation.set(0, p.yaw, 0);
      this.dummy.updateMatrix();
      this.headMesh.setMatrixAt(i, this.dummy.matrix);

      const hx = cy * 0.11;
      const hz = -sy * 0.11;
      this.dummy.position.set(p.x + hx, y + 0.76 + bob, p.z + hx * 0 + hz);
      this.dummy.rotation.set(swing, p.yaw, 0);
      this.dummy.updateMatrix();
      this.legLMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x - hx, y + 0.76 + bob, p.z - hz);
      this.dummy.rotation.set(-swing, p.yaw, 0);
      this.dummy.updateMatrix();
      this.legRMesh.setMatrixAt(i, this.dummy.matrix);

      const sx = cy * 0.24;
      const sz = -sy * 0.24;
      this.dummy.position.set(p.x + sx, y + 1.26 + bob, p.z + sz);
      this.dummy.rotation.set(-swing * 0.85, p.yaw, 0.08);
      this.dummy.updateMatrix();
      this.armLMesh.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(p.x - sx, y + 1.26 + bob, p.z - sz);
      this.dummy.rotation.set(swing * 0.85, p.yaw, -0.08);
      this.dummy.updateMatrix();
      this.armRMesh.setMatrixAt(i, this.dummy.matrix);
    }

    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.instanceMatrix.needsUpdate = true;
    }
  }

  /** Remove & free meshes, geometries, materials and instanced GL buffers. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of [this.torsoMesh, this.headMesh, this.legLMesh, this.legRMesh, this.armLMesh, this.armRMesh]) {
      m.removeFromParent();
      m.geometry.dispose();
      m.dispose();
    }
    (this.torsoMesh.material as THREE.Material).dispose();
    (this.headMesh.material as THREE.Material).dispose();
    (this.legLMesh.material as THREE.Material).dispose();
    (this.armLMesh.material as THREE.Material).dispose();
  }
}
