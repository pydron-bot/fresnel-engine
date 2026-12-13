/**
 * Authentic 1:1 Curbside GPU-Instanced AI Traffic, Live Parked Cars, Driver Traits & Road Rage
 * (`src/ai/traffic.ts` — Phase 3 `v4.7.0`):
 *  - All 15 City (`CITY_TRAFFIC_MIX`) & 18 Northridge (`COUNTRY_TRAFFIC_MIX`) vehicle archetypes with
 *    exact Curbside liveries (`taxi, ambulance, firetruck, bus, garbage_truck, tow_truck, limo, ice_cream_van,
 *    logging_truck, rv, scooter, atv, wagon`, etc.) and `50%` of ambulances & firetrucks responding on
 *    active emergency calls (`17 m/s`, flashing sirens!).
 *  - Live interactive kerbside & car-park `parked` GLB vehicles (stealable, smashable, car-alarm-equipped!).
 *  - 5 `DriverTrait` personalities (`normal 55%, speeder 12%, cautious 12%, hothead 10%, distracted 11%`):
 *    speeder oncoming-lane overtaking, cautious green-light delay, hothead tailgating/horns, distracted
 *    lane drift + windshield phone glow, siren pull-over yielding (`40 m`), and crash Panic vs. Road Rage pursuit!
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoadGraph, type RoadEdge } from './roadGraph';
import { steerFlee } from './steering';
import { SpatialHash2D } from './spatialHash';
import type { CollisionWorld } from '../physics/collision';

export type TrafficArchetype =
  | 'sedan'
  | 'compact'
  | 'sports'
  | 'muscle'
  | 'pickup'
  | 'van'
  | 'taxi'
  | 'police'
  | 'police_suv'
  | 'swat'
  | 'cop_bike'
  | 'scooter'
  | 'atv'
  | 'bus'
  | 'limo'
  | 'garbage_truck'
  | 'tow_truck'
  | 'ice_cream_van'
  | 'ambulance'
  | 'firetruck'
  | 'wagon'
  | 'logging_truck'
  | 'rv'
  | 'snowplough';

export type DriverTrait = 'normal' | 'speeder' | 'cautious' | 'hothead' | 'distracted';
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
}

export const DRIVER_TRAIT_SHARES: ReadonlyArray<readonly [DriverTrait, number]> = [
  ['normal', 0.55],
  ['speeder', 0.12],
  ['cautious', 0.12],
  ['hothead', 0.10],
  ['distracted', 0.11],
];

export const DRIVER_TRAITS: Readonly<Record<DriverTrait, DriverTraitTune>> = {
  normal: { cruise: 1.0, turn: 1.0, gap: 1.0, amber: 7.0, react: [0, 0], honkPlayer: 1.5, honkSlow: 12, drift: 0, overtakes: false, hit: [0.55, 0.25] },
  speeder: { cruise: 1.25, turn: 1.15, gap: 0.6, amber: 4.5, react: [0, 0], honkPlayer: 1.0, honkSlow: 4, drift: 0, overtakes: true, hit: [0.45, 0.40] },
  cautious: { cruise: 0.70, turn: 0.75, gap: 1.5, amber: 10.0, react: [1.5, 2.5], honkPlayer: 4.0, honkSlow: 999, drift: 0, overtakes: false, hit: [0.55, 0.05] },
  hothead: { cruise: 1.10, turn: 1.05, gap: 0.55, amber: 6.0, react: [0, 0], honkPlayer: 0.5, honkSlow: 2, drift: 0, overtakes: false, hit: [0.20, 0.70] },
  distracted: { cruise: 0.95, turn: 0.90, gap: 1.0, amber: 7.0, react: [1.0, 3.0], honkPlayer: 2.5, honkSlow: 999, drift: 0.45, overtakes: false, hit: [0.50, 0.10] },
};

export function rollDriverTrait(r: number): DriverTrait {
  let acc = 0;
  for (const [t, share] of DRIVER_TRAIT_SHARES) {
    acc += share;
    if (r < acc) return t;
  }
  return 'normal';
}

export function rollRageOutcome(trait: DriverTrait, r: number): RageOutcome {
  const table: Record<DriverTrait, readonly [number, number]> = {
    hothead: [0.35, 0.30],
    speeder: [0.40, 0.15],
    normal: [0.15, 0.15],
    cautious: [0.0, 0.05],
    distracted: [0.10, 0.10],
  };
  const [chase, blows] = table[trait];
  return r < chase ? 'chase' : r < chase + blows ? 'blows' : 'argue';
}

/** Exact Original Curbside 15-vehicle City traffic mix (`game/population.ts`). */
export const CITY_TRAFFIC_MIX: ReadonlyArray<readonly [TrafficArchetype, number]> = [
  ['sedan', 0.23],
  ['compact', 0.18],
  ['taxi', 0.12],
  ['pickup', 0.10],
  ['van', 0.10],
  ['sports', 0.07],
  ['muscle', 0.04],
  ['scooter', 0.025],
  ['bus', 0.025],
  ['limo', 0.02],
  ['garbage_truck', 0.015],
  ['tow_truck', 0.015],
  ['ice_cream_van', 0.015],
  ['ambulance', 0.015],
  ['firetruck', 0.01],
  ['police', 0.02],
];

/** Exact Original Curbside 18-vehicle Northridge mountain-valley traffic mix (`game/population.ts`). */
export const COUNTRY_TRAFFIC_MIX: ReadonlyArray<readonly [TrafficArchetype, number]> = [
  ['pickup', 0.30],
  ['sedan', 0.14],
  ['van', 0.12],
  ['compact', 0.08],
  ['wagon', 0.06],
  ['muscle', 0.06],
  ['logging_truck', 0.04],
  ['tow_truck', 0.035],
  ['rv', 0.025],
  ['sports', 0.025],
  ['taxi', 0.015],
  ['garbage_truck', 0.015],
  ['bus', 0.015],
  ['scooter', 0.01],
  ['atv', 0.01],
  ['ice_cream_van', 0.01],
  ['ambulance', 0.015],
  ['firetruck', 0.015],
  ['police_suv', 0.01],
];

const FIXED_LIVERY_HEX: Partial<Record<TrafficArchetype, number>> = {
  taxi: 0xf2c12e,
  ambulance: 0xf4f4f0,
  firetruck: 0xc3191c,
  bus: 0xe8a21e,
  garbage_truck: 0x3f7a3a,
  tow_truck: 0xe8b923,
  snowplough: 0xe8782a,
  police: 0xf2f2f2,
  police_suv: 0xf2f2f2,
  cop_bike: 0xf2f2f2,
  swat: 0x1b1f27,
};

const MULTI_LIVERY_HEX: Partial<Record<TrafficArchetype, readonly number[]>> = {
  limo: [0x121316, 0xf2f2ee, 0x1c1c24],
  ice_cream_van: [0xf7c6d9, 0xbfe8d8, 0xf5ead0, 0xc9dcf5],
  logging_truck: [0xc8342b, 0x2f6fc0, 0x3d7a4a, 0xe8b923, 0x1f2328],
  rv: [0xefe8d6, 0xe6dcc4],
};

const STREET_PAINTS = [0xc8342b, 0x2f6fc0, 0xd9d6cc, 0xe8b923, 0x3d7a4a, 0x1f2328, 0x8a8f96, 0x7a2f5a, 0xc86a2b];

export function trafficPaintHex(archetype: TrafficArchetype, rand: () => number): number {
  const fixed = FIXED_LIVERY_HEX[archetype];
  if (fixed !== undefined) return fixed;
  const multi = MULTI_LIVERY_HEX[archetype];
  if (multi) return multi[Math.floor(rand() * multi.length)];
  return STREET_PAINTS[Math.floor(rand() * STREET_PAINTS.length)];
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
  | { kind: 'wrecked'; agent: TrafficAgent; x: number; z: number };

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
  /** True for `50%` of ambulances & firetrucks responding on an active 911 call (`17 m/s`, flashing sirens!). */
  emergency: boolean;
  /** True when parked unoccupied at the kerb or in a car park (stealable, smashable, car-alarm-equipped!). */
  parked: boolean;
  /** True while a driver is inside the vehicle. */
  occupied: boolean;
  hp: number;
  wrecked: boolean;
  trait: DriverTrait;
  laneOffset: number;
  overtaking: boolean;
  reactTimer: number;
  heldTimer: number;
  honkCooldown: number;
  panicTimer: number;
  rageTimer: number;
  alarmTimer: number;
  hazards: boolean;
  /** Borrowed by a Phase 5 CityLife scene (ambulance medic, fire crew, tow truck, street race, etc.). */
  sceneLocked: boolean;
  braking: boolean;
  inTurn: boolean;
  turnU: number;
  turnLen: number;
  turnExitT: number;
  p0x: number; p0z: number;
  p1x: number; p1z: number;
  p2x: number; p2z: number;
}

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
  brakingAttr: THREE.InstancedBufferAttribute;
  sirenAttr: THREE.InstancedBufferAttribute;
  steerAttr: THREE.InstancedBufferAttribute;
  headlightAttr: THREE.InstancedBufferAttribute;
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
function movesCompatible(a: JunctionMove, b: JunctionMove): boolean {
  if (a.approach.id === b.approach.id) return true;
  const opposing = a.approach.dx * b.approach.dx + a.approach.dz * b.approach.dz < -0.86;
  return opposing && turnKind(a.approach, a.exit) !== 'left' && turnKind(b.approach, b.exit) !== 'left';
}

const PARKABLE_ARCHETYPES: readonly TrafficArchetype[] = [
  'sedan', 'compact', 'pickup', 'van', 'sports', 'muscle', 'wagon', 'taxi', 'scooter', 'rv',
];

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
  private readonly uNight = { value: 0 };
  private readonly uSirenPhase = { value: 0 };
  private castShadowsEnabled = true;
  private seededAroundPlayer = false;
  private recycleCursor = 0;
  private parkingCursor = 0;
  private rngState = 20261213;
  private mix: ReadonlyArray<readonly [TrafficArchetype, number]> = CITY_TRAFFIC_MIX;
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
  /** Seconds each agent has been yielding to cross traffic (breaks symmetric yield deadlocks). */
  private readonly crossYieldTimer: Float32Array;
  private readonly waitFrame: Int32Array;
  private frame = 0;
  /** Simulation clock used for junction hold time-outs. */
  private clock = 0;
  /** Optional callback returning true when pedestrians are crossing at the far end of `edgeId` (so cars yield!). */
  crossingBusyPredicate: ((edgeId: number) => boolean) | null = null;
  /** External siren vehicles (e.g. active duty police cruisers) that AI traffic pulls over for within `40 m`! */
  sirenSources: SirenSource[] = [];

  constructor(
    scene: THREE.Scene,
    private readonly graph: RoadGraph,
    count = 24,
    private readonly heightAt: (x: number, z: number) => number = () => 0,
    opts: {
      countryMix?: boolean;
      parkedCount?: number;
      parkingSpots?: readonly ParkingSpotDef[];
      seed?: number;
      /** Injectable RNG (e.g. `() => seeded.next()`); defaults to the internal LCG seeded by `seed`. */
      rng?: () => number;
    } = {},
  ) {
    this.scene = scene;
    this.externalRng = opts.rng ?? null;
    if (opts.seed) this.rngState = opts.seed >>> 0;
    if (opts.countryMix) this.mix = COUNTRY_TRAFFIC_MIX;

    if (opts.parkingSpots && opts.parkingSpots.length > 0) {
      this.parkingSpots.push(...opts.parkingSpots);
    }
    for (let ei = 0; ei < graph.edges.length; ei++) {
      const e = graph.edges[ei];
      if (e.from > e.to || e.length < 32 || e.roadWidth < 11) continue;
      for (const frac of [0.30, 0.52, 0.72]) {
        for (const side of [1, -1] as const) {
          const pos = graph.lanePosition(e, frac, side * (e.roadWidth * 0.5 - 1.1));
          const heading = Math.atan2(e.dx, e.dz) + (side < 0 ? Math.PI : 0);
          this.parkingSpots.push({ x: pos.x, z: pos.z, heading });
        }
      }
    }

    // Moving cars need road edges; parked cars need parking spots or edges to stand on.
    const hasEdges = graph.edges.length > 0;
    const movingCount = hasEdges ? Math.min(count, graph.edges.length) : 0;
    const parkedCount = hasEdges || this.parkingSpots.length > 0 ? (opts.parkedCount ?? 0) : 0;
    const n = movingCount + parkedCount;

    this.overtakeTarget = new Int32Array(n).fill(-1);
    this.overtakeAbortFrom = new Int32Array(n).fill(-1);
    this.heldJunction = new Int32Array(n).fill(-1);
    this.heldSince = new Float64Array(n);
    this.waitingJunction = new Int32Array(n).fill(-1);
    this.crossYieldTimer = new Float32Array(n);
    this.waitFrame = new Int32Array(n);
    this.nodeArms = new Int32Array(graph.nodes.length);
    {
      const arms = graph.nodes.map(() => new Set<number>());
      for (const e of graph.edges) {
        arms[e.from]?.add(e.to);
        arms[e.to]?.add(e.from);
      }
      for (let k = 0; k < arms.length; k++) this.nodeArms[k] = arms[k].size;
    }

    const bodyGeo = buildFallbackCarBodyGeo();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.62 });
    this.bodyMesh = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.bodyMesh.frustumCulled = false;
    this.bodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const cabinGeo = buildFallbackTrimAndWheelsGeo();
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x161c26, roughness: 0.24, metalness: 0.65 });
    this.cabinMesh = new THREE.InstancedMesh(cabinGeo, cabinMat, n);
    this.cabinMesh.castShadow = true;
    this.cabinMesh.frustumCulled = false;
    this.cabinMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const hlGeo = new THREE.BoxGeometry(1.58, 0.14, 0.08);
    hlGeo.translate(0, 0.56, 2.13);
    const hlMat = new THREE.MeshStandardMaterial({ color: 0xf8fbff, emissive: 0xffe4b5, emissiveIntensity: 2.2 });
    this.headLightMesh = new THREE.InstancedMesh(hlGeo, hlMat, n);
    this.headLightMesh.frustumCulled = false;
    this.headLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const tlGeo = new THREE.BoxGeometry(1.62, 0.13, 0.08);
    tlGeo.translate(0, 0.58, -2.13);
    const tlMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff1e1e, emissiveIntensity: 2.0 });
    this.tailLightMesh = new THREE.InstancedMesh(tlGeo, tlMat, n);
    this.tailLightMesh.frustumCulled = false;
    this.tailLightMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < n; i++) {
      const isParkedSlot = i >= movingCount;
      const edge = hasEdges
        ? graph.edges[Math.floor((i / Math.max(1, movingCount)) * graph.edges.length) % graph.edges.length]
        : NULL_EDGE;
      const t = 0.2 + ((i * 0.37) % 0.55);
      const archetype: TrafficArchetype = isParkedSlot
        ? PARKABLE_ARCHETYPES[Math.floor(this.rand() * PARKABLE_ARCHETYPES.length)]
        : pickTrafficArchetype(this.mix, () => this.rand());
      const isPolice = archetype === 'police' || archetype === 'police_suv' || archetype === 'cop_bike' || archetype === 'swat';
      const emergency = !isParkedSlot && (archetype === 'ambulance' || archetype === 'firetruck') && this.rand() < 0.5;
      const paintHex = trafficPaintHex(archetype, () => this.rand());
      const trait: DriverTrait = isPolice || emergency ? 'normal' : rollDriverTrait(this.rand());
      const tune = DRIVER_TRAITS[trait];

      let x = 0, z = 0, yaw = 0;
      if (isParkedSlot && this.parkingSpots.length > 0) {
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

      const baseMax = emergency ? 17.0 : edge.speedLimit * (0.78 + (i % 4) * 0.06) * tune.cruise;

      this.agents.push({
        id: i,
        archetype,
        paintHex,
        edge,
        nextEdge: null,
        t,
        speed: isParkedSlot ? 0 : baseMax * 0.72,
        maxSpeed: baseMax,
        x,
        z,
        yaw,
        yawRate: 0,
        steerAngle: 0,
        roll: 0,
        pitch: 0,
        isPolice,
        emergency,
        parked: isParkedSlot,
        occupied: !isParkedSlot,
        hp: 100,
        wrecked: false,
        trait,
        laneOffset: 2.6,
        overtaking: false,
        reactTimer: 0,
        heldTimer: 0,
        honkCooldown: 0,
        panicTimer: 0,
        rageTimer: 0,
        alarmTimer: 0,
        hazards: false,
        sceneLocked: false,
        braking: false,
        inTurn: false,
        turnU: 0,
        turnLen: 1,
        turnExitT: 0.15,
        p0x: x, p0z: z,
        p1x: x, p1z: z,
        p2x: x, p2z: z,
      });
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

  consumeEvents(): TrafficIncidentEvent[] {
    if (this.pendingEvents.length === 0) return [];
    return this.pendingEvents.splice(0, this.pendingEvents.length);
  }

  updateAgentPaint(a: TrafficAgent, hex: number): void {
    a.paintHex = hex;
    this.col.setHex(hex);
    this.bodyMesh.setColorAt(a.id, this.col);
    if (this.bodyMesh.instanceColor) this.bodyMesh.instanceColor.needsUpdate = true;
    for (const batch of this.archetypeBatches) {
      const k = batch.agentIndices.indexOf(a.id);
      if (k >= 0) {
        batch.mesh.setColorAt(k, this.col);
        if (batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true;
        break;
      }
    }
  }

  damageAgent(a: TrafficAgent, damage: number, impactSpeed = 0, byPlayer = true): void {
    if (a.wrecked) return;
    a.hp = Math.max(0, a.hp - damage);
    if (a.hp <= 0) {
      a.wrecked = true;
      a.occupied = false;
      a.speed = 0;
      a.rageTimer = 0;
      a.panicTimer = 0;
      a.alarmTimer = 0;
      a.hazards = false;
      this.updateAgentPaint(a, 0x1e2024);
      this.pendingEvents.push({ kind: 'wrecked', agent: a, x: a.x, z: a.z });
      return;
    }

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

    const [panicShare, rageShare] = DRIVER_TRAITS[a.trait].hit;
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
        : geometries.has('sedan')
          ? 'sedan'
          : [...geometries.keys()][0];
      if (!key) continue;
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      list.push(i);
    }
    if (buckets.size === 0) return;

    this.bodyMesh.visible = false;
    this.cabinMesh.visible = false;
    this.headLightMesh.visible = false;
    this.tailLightMesh.visible = false;

    for (const [arch, agentIndices] of buckets) {
      const baseGeo = geometries.get(arch)!;
      const geo = baseGeo.clone();
      const count = agentIndices.length;

      const brakingAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
      const sirenAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
      const steerAttr = new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage);
      const headlightAttr = new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aBrake', brakingAttr);
      geo.setAttribute('aSiren', sirenAttr);
      geo.setAttribute('aSteer', steerAttr);
      geo.setAttribute('aHeadlight', headlightAttr);

      const mat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.34,
        metalness: 0.55,
      });
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uNight = this.uNight;
        sh.uniforms.uSirenPhase = this.uSirenPhase;
        sh.uniforms.uDecals = { value: decalsTex };
        sh.uniforms.uHasDecals = { value: decalsTex ? 1.0 : 0.0 };
        sh.vertexShader = sh.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
attribute vec3 aPartColor;
attribute float aPartKind;
attribute vec3 aWheelPivot;
attribute vec2 aDecalUv;
attribute float aBrake;
attribute float aSiren;
attribute float aSteer;
attribute float aHeadlight;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;
varying float vBrake;
varying float vSiren;
varying float vHeadlight;`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
vPartColor = aPartColor;
vPartKind = aPartKind;
vDecalUv = aDecalUv;
vBrake = aBrake;
vSiren = aSiren;
vHeadlight = aHeadlight;
if (aWheelPivot.z > 0.5) {
  float cs = cos(aSteer);
  float sn = sin(aSteer);
  vec2 d = transformed.xz - aWheelPivot.xy;
  transformed.x = aWheelPivot.x + d.x * cs + d.y * sn;
  transformed.z = aWheelPivot.y - d.x * sn + d.y * cs;
}`,
          );
        sh.fragmentShader = sh.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uNight;
uniform float uSirenPhase;
uniform sampler2D uDecals;
uniform float uHasDecals;
varying vec3 vPartColor;
varying float vPartKind;
varying vec2 vDecalUv;
varying float vBrake;
varying float vSiren;
varying float vHeadlight;`,
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
int pk = int(vPartKind + 0.5);
if (pk == 0) {
  diffuseColor.rgb = vColor.rgb;
  if (uHasDecals > 0.5 && vDecalUv.x >= 0.0) {
    vec4 dc = texture2D(uDecals, vDecalUv);
    diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb, dc.a * 0.92);
  }
} else {
  diffuseColor.rgb = vPartColor;
}`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
int pkR = int(vPartKind + 0.5);
if (pkR == 0) roughnessFactor = 0.24;
else if (pkR == 1) roughnessFactor = 0.08;
else if (pkR == 4) roughnessFactor = 0.88;
else if (pkR == 5) roughnessFactor = 0.55;`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            `#include <metalnessmap_fragment>
int pkM = int(vPartKind + 0.5);
if (pkM == 0) metalnessFactor = 0.24;
else if (pkM == 1) metalnessFactor = 0.85;
else if (pkM == 4) metalnessFactor = 0.04;`,
          )
          .replace(
            '#include <emissivemap_fragment>',
            `#include <emissivemap_fragment>
int pkE = int(vPartKind + 0.5);
if (pkE == 2) {
  totalEmissiveRadiance += vec3(1.0, 0.94, 0.78) * (1.2 + uNight * 3.4) * vHeadlight;
} else if (pkE == 3) {
  totalEmissiveRadiance += vec3(1.0, 0.08, 0.06) * ((0.85 + uNight * 1.5) * vHeadlight + vBrake * 3.8);
} else if (pkE == 6) {
  float pulse = step(0.0, uSirenPhase) * vSiren;
  totalEmissiveRadiance += vec3(0.15, 0.52, 1.0) * (0.25 + pulse * 6.8);
} else if (pkE == 7) {
  float pulse = step(uSirenPhase, 0.0) * vSiren;
  totalEmissiveRadiance += vec3(1.0, 0.12, 0.14) * (0.25 + pulse * 6.8);
}`,
          );
      };
      mat.customProgramCacheKey = () => `fe-glb-traffic-v470-${decalsTex ? 'dec' : 'plain'}`;

      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.castShadow = this.castShadowsEnabled;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < count; k++) {
        const ag = this.agents[agentIndices[k]];
        this.col.setHex(ag.paintHex);
        mesh.setColorAt(k, this.col);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.scene.add(mesh);
      this.archetypeBatches.push({ archetype: arch, mesh, agentIndices, brakingAttr, sirenAttr, steerAttr, headlightAttr });
    }
    this.syncMeshes(0);
  }

  setCastShadows(enabled: boolean): void {
    this.castShadowsEnabled = enabled;
    this.bodyMesh.castShadow = enabled;
    this.cabinMesh.castShadow = enabled;
    for (let i = 0; i < this.archetypeBatches.length; i++) {
      this.archetypeBatches[i].mesh.castShadow = enabled;
    }
  }

  private pickNextEdge(a: TrafficAgent, simTime: number): RoadEdge | null {
    const outs = this.graph.outgoing.get(a.edge.to) ?? [];
    if (outs.length === 0) return null;
    const nonUturn = outs.filter((e) => e.to !== a.edge.from);
    const choices = nonUturn.length > 0 ? nonUturn : outs;
    return choices[(a.id * 7 + Math.floor(simTime * 0.65)) % choices.length];
  }

  private beginIntersectionTurn(a: TrafficAgent, next: RoadEdge): void {
    const turnLead = Math.min(9.0, a.edge.length * 0.34, next.length * 0.34);
    const exitT = Math.min(0.45, turnLead / Math.max(1, next.length));
    const p0x = a.x;
    const p0z = a.z;
    const p2 = this.graph.lanePosition(next, exitT, 2.6);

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
      arcLen += Math.hypot(qx - lx, qz - lz);
      lx = qx; lz = qz;
    }

    a.inTurn = true;
    a.overtaking = false;
    a.laneOffset = 2.6;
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
    return !!this.graph.nodes[nodeId] && this.nodeArms[nodeId] >= 3;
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
      j.queue.push(a.id);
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

    const move: JunctionMove = { approach: a.edge, exit: a.nextEdge };
    for (const h of j.holders.values()) {
      if (!movesCompatible(move, h)) return false;
    }
    // First come, first served: everyone queued ahead of us must be compatible with our movement.
    for (const id of j.queue) {
      if (id === a.id) break;
      const q = this.agents[id];
      if (!movesCompatible(move, { approach: q.edge, exit: q.nextEdge })) return false;
    }
    j.holders.set(a.id, move);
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
      (this.headLightMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + night * 3.2;
      (this.tailLightMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.4 + night * 2.4;
    }

    if (playerPos && !this.seededAroundPlayer) {
      this.seededAroundPlayer = true;
      for (let i = 0; i < this.agents.length; i++) {
        const ag = this.agents[i];
        if (ag.parked) this.recycleParkedNear(ag, playerPos.x, playerPos.z, 18, 120);
        else this.recycleAgentNear(ag, playerPos.x, playerPos.z, 20, 118);
      }
    }

    const activeSirens: SirenSource[] = [...this.sirenSources];
    for (let i = 0; i < this.agents.length; i++) {
      const s = this.agents[i];
      if ((s.emergency || (s.isPolice && s.panicTimer > 0)) && !s.parked && !s.wrecked) {
        activeSirens.push({ x: s.x, z: s.z, vx: Math.sin(s.yaw) * s.speed, vz: Math.cos(s.yaw) * s.speed });
      }
    }

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      if (a.sceneLocked) {
        this.resetAgentClaims(a);
        continue;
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
        } else if (d2 > 140 * 140) {
          this.recycleAgentNear(a, playerPos.x, playerPos.z, 54, 126);
        }
      }

      if (a.parked || a.wrecked || !a.occupied) {
        this.resetAgentClaims(a);
        a.speed *= Math.exp(-safeDt * 6);
        a.braking = a.hazards && Math.sin(simTime * 10) > 0;
        continue;
      }

      if (a.rageTimer > 0 && playerPos) {
        this.resetAgentClaims(a);
        a.rageTimer = Math.max(0, a.rageTimer - safeDt);
        const dx = playerPos.x - a.x;
        const dz = playerPos.z - a.z;
        const dist = Math.hypot(dx, dz);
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
          const nx = a.x + Math.sin(a.yaw) * a.speed * safeDt;
          const nz = a.z + Math.cos(a.yaw) * a.speed * safeDt;
          if (collision) {
            const res = collision.resolveCircle(nx, nz, 1.1);
            a.x = res.x;
            a.z = res.z;
            if (res.hit) a.speed *= 0.55;
          } else {
            a.x = nx;
            a.z = nz;
          }
          a.braking = false;
          continue;
        }
      }

      if (a.panicTimer > 0) a.panicTimer = Math.max(0, a.panicTimer - safeDt);
      const panicking = a.panicTimer > 0;
      const tune = DRIVER_TRAITS[a.trait];
      let targetSpeed = panicking ? a.maxSpeed * 1.35 : a.maxSpeed;
      const distToEnd = (1 - a.t) * a.edge.length;

      if (!a.inTurn && !a.nextEdge && distToEnd < JUNCTION_CLAIM_DIST) {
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

      if (!a.inTurn && !panicking && distToEnd < 15.5 && distToEnd > 6.2) {
        if (this.crossingBusyPredicate && this.crossingBusyPredicate(a.edge.id)) {
          targetSpeed = 0;
        } else if (!a.emergency && distToEnd < 13.5) {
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

      if (targetSpeed > 1 && a.speed < 0.4 && a.reactTimer > 0 && !panicking && !a.emergency) {
        a.reactTimer = Math.max(0, a.reactTimer - safeDt);
        if (a.reactTimer > 0) targetSpeed = 0;
      }

      const hdx = Math.sin(a.yaw);
      const hdz = Math.cos(a.yaw);

      let yieldingToSiren = false;
      if (!a.isPolice && !a.emergency && !panicking && !a.inTurn) {
        for (let si = 0; si < activeSirens.length; si++) {
          const sr = activeSirens[si];
          const sx = a.x - sr.x;
          const sz = a.z - sr.z;
          const d2 = sx * sx + sz * sz;
          if (d2 > 40 * 40 || d2 < 1) continue;
          const srSpd = Math.hypot(sr.vx, sr.vz);
          if (srSpd < 2) continue;
          const along = (sx * sr.vx + sz * sr.vz) / srSpd;
          if (along > -6 && along < 38) {
            yieldingToSiren = true;
            targetSpeed = Math.min(targetSpeed, 3.0);
            break;
          }
        }
      }

      let heldByPlayer = false;
      if (playerPos && !panicking) {
        const px = playerPos.x - a.x;
        const pz = playerPos.z - a.z;
        const fwd = px * hdx + pz * hdz;
        const lat = Math.abs(-px * hdz + pz * hdx);
        const stopGap = 11.0 * Math.max(0.65, tune.gap);
        if (fwd > 0 && fwd < stopGap && lat < 2.6) {
          targetSpeed = 0;
          heldByPlayer = true;
        }
      }

      // ---- Car-car interaction: following, oncoming (head-on) and cross traffic ----------------------
      // Lane-relative frame of the current edge: overtake clearance is judged against road geometry,
      // NOT against our own (possibly already displaced into the opposing lane) position.
      const ex = a.edge.dx, ez = a.edge.dz;
      const fromNode = this.graph.nodes[a.edge.from];
      const fx0 = fromNode ? fromNode.x : a.x;
      const fz0 = fromNode ? fromNode.z : a.z;
      // Following distance grows with speed so even tailgating traits can still stop behind a stopped car.
      const stopGap = 6.0 * Math.max(0.7, tune.gap);
      const followDist = Math.max(10.5 * tune.gap, stopGap + 2 + (a.speed * a.speed) / (2 * 8));
      const scan = tune.overtakes ? OVERTAKE_START_CLEAR_DIST + 20 : 30;
      const ovTargetId = a.overtaking ? this.overtakeTarget[i] : -1;
      let blockedBySlowCar = false;
      let leadOnApproach = true;
      let oncomingTtc = Infinity;
      let oncomingAlong = Infinity;
      let slowLeader: TrafficAgent | null = null;
      let slowLeaderFwd = Infinity;
      let yieldingToCross = false;
      let sameLaneAhead = 0;
      const committed = a.inTurn || this.heldJunction[i] >= 0;
      for (let j = 0; j < this.agents.length; j++) {
        if (i === j) continue;
        const b = this.agents[j];
        if (b.parked) continue;
        const dx = b.x - a.x;
        if (dx > scan || dx < -scan) continue;
        const dz = b.z - a.z;
        if (dz > scan || dz < -scan) continue;
        const fwd = dx * hdx + dz * hdz;
        const lat = -dx * hdz + dz * hdx;
        const bhx = Math.sin(b.yaw);
        const bhz = Math.cos(b.yaw);
        const dirDot = bhx * hdx + bhz * hdz;

        if (dirDot < -0.3) {
          // Opposite-direction traffic is never a follow or overtake target.
          if (!a.inTurn && bhx * ex + bhz * ez < -0.3) {
            const along = dx * ex + dz * ez;
            const bLane = (b.x - fx0) * -ez + (b.z - fz0) * ex; // + = our driving side of the centre line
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
          if (fwd > 0 && Math.abs(lat) < 2.15 && fwd < followDist) {
            if (fwd < distToEnd + 2) leadOnApproach = false;
            const bAlong = Math.max(0, b.speed * dirDot);
            targetSpeed = Math.min(targetSpeed, fwd < stopGap ? 0 : bAlong + Math.sqrt(2 * 7 * Math.max(0, fwd - stopGap)));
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
          const bLane = (b.x - fx0) * -ez + (b.z - fz0) * ex;
          if (bLane > 0.8 && bLane < 4.6) {
            if (along > 0 && along < distToEnd) sameLaneAhead++;
            if (!a.overtaking && a.laneOffset < 2.0 && along > -3 && along < followDist && b.id !== ovTargetId) {
              const bAlong = Math.max(0, b.speed * dirDot);
              targetSpeed = Math.min(targetSpeed, along < stopGap ? 0 : bAlong + Math.sqrt(2 * 7 * Math.max(0, along - stopGap)));
            }
          }
        }
        if (fwd > 0 && Math.abs(lat) < 2.15) {
          if (fwd < distToEnd + 2) leadOnApproach = false;
          if (fwd < followDist && b.id !== ovTargetId) {
            if (fwd < slowLeaderFwd) {
              slowLeaderFwd = fwd;
              slowLeader = b;
            }
            const bAlong = Math.max(0, b.speed * dirDot);
            const kinematic = bAlong + Math.sqrt(2 * 7 * Math.max(0, fwd - stopGap));
            targetSpeed = Math.min(targetSpeed, fwd < stopGap ? 0 : Math.min(kinematic, Math.max(b.speed * 0.88, kinematic * 0.6)));
            if (b.speed < a.maxSpeed * 0.55) blockedBySlowCar = true;
          }
        }
      }
      this.crossYieldTimer[i] = yieldingToCross && a.speed < 0.5
        ? this.crossYieldTimer[i] + safeDt
        : Math.max(0, this.crossYieldTimer[i] - safeDt);

      // ---- Overtaking state machine (speeders) ---------------------------------------------------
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
        tune.overtakes &&
        slowLeader &&
        abortFrom === null &&
        !a.inTurn &&
        !panicking &&
        !yieldingToSiren &&
        !yieldingToCross &&
        a.t > 0.12 &&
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
      let abortHold = false;
      if (abortFrom) {
        const tAlong = (abortFrom.x - a.x) * ex + (abortFrom.z - a.z) * ez;
        if (a.inTurn || abortFrom.parked || abortFrom.edge !== a.edge || tAlong > 6.5 || tAlong < -OVERTAKE_MERGE_AHEAD) {
          this.overtakeAbortFrom[i] = -1; // clear of the target: merge back normally
        } else {
          // Still alongside the target: straddle the centre line and brake to tuck in behind it.
          abortHold = true;
          targetSpeed = Math.min(targetSpeed, Math.max(0, abortFrom.speed * 0.6));
        }
      }

      // ---- Unsignalised junction right-of-way ------------------------------------------------------
      this.updateJunctionHold(a);
      if (!a.inTurn && distToEnd < JUNCTION_CLAIM_DIST && this.isArbitrated(a.edge.to)) {
        const node = this.graph.nodes[a.edge.to];
        // While its light holds it (same rule as the stop-line logic above) a car must neither queue nor
        // keep a reservation: it would block the crossing flow that has green. Past the stop zone it is
        // committed anyway.
        let lightHolds = false;
        if (node.hasSignal && !a.emergency && !panicking && distToEnd > 6.2) {
          const sig = this.graph.getSignalState(a.edge.to, a.edge.dx, a.edge.dz, simTime);
          lightHolds = sig === 'red' || (sig === 'yellow' && tune.amber >= 5.5 && distToEnd > 8.5);
        }
        const lightAllows = !lightHolds;
        if (lightHolds) {
          this.leaveQueue(i);
          if (this.heldJunction[i] === a.edge.to) this.releaseHeldJunction(i);
        }
        const granted = lightAllows && leadOnApproach && this.requestJunction(a, a.edge.to);
        if (!granted) {
          // Stop before the turn curve starts (the curve itself is inside the junction box).
          const lead = a.nextEdge ? Math.min(9.0, a.edge.length * 0.34, a.nextEdge.length * 0.34) : 0;
          const stopLine = Math.max(4.5, a.edge.roadWidth * 0.5 + 2.2, lead + 1.0);
          const room = distToEnd - stopLine;
          targetSpeed = Math.min(targetSpeed, room > 0.4 ? Math.sqrt(2 * 5.5 * room) : 0);
        }
      }

      if (heldByPlayer || blockedBySlowCar) {
        a.heldTimer += safeDt;
        const threshold = heldByPlayer ? tune.honkPlayer : tune.honkSlow;
        if (a.heldTimer >= threshold && a.honkCooldown <= 0) {
          a.honkCooldown = 4.5 + (a.id % 4);
          a.heldTimer = 0;
          this.pendingEvents.push({ kind: 'honk', agent: a });
        }
      } else {
        a.heldTimer = Math.max(0, a.heldTimer - safeDt * 2);
      }

      const wander = tune.drift > 0 ? Math.sin(simTime * 1.65 + a.id * 2.3) * tune.drift : 0;
      const wantOffset = a.overtaking
        ? OPPOSING_LANE_OFFSET
        : abortHold
          ? 0.35
          : yieldingToSiren
          ? Math.min(a.edge.roadWidth * 0.5 - 1.15, 4.1)
          : 2.6 + wander;
      a.laneOffset += (wantOffset - a.laneOffset) * Math.min(1, safeDt * 3.8);

      a.braking = targetSpeed < a.speed - 0.6 || (a.hazards && Math.sin(simTime * 10) > 0);
      const accel = targetSpeed > a.speed ? (panicking || a.emergency ? 8.2 : 5.4) : 13.0;
      const prevSpeed = a.speed;
      a.speed += THREE.MathUtils.clamp(targetSpeed - a.speed, -accel * safeDt, accel * safeDt);
      const longAccel = (a.speed - prevSpeed) / safeDt;

      let desiredYaw = a.yaw;
      let teleported = false;
      if (a.inTurn) {
        a.turnU += (a.speed * safeDt) / a.turnLen;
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
          const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset);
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
        a.t += (a.speed * safeDt) / Math.max(1, a.edge.length);
        const turnLead = a.nextEdge
          ? Math.min(9.0, a.edge.length * 0.34, a.nextEdge.length * 0.34)
          : 0;
        const remDist = (1 - a.t) * a.edge.length;

        if (a.nextEdge && remDist <= turnLead && this.isArbitrated(a.edge.to) && this.heldJunction[i] !== a.edge.to) {
          // No reservation for this junction box: hold at the box entry instead of starting the turn.
          a.t = Math.min(a.t, 1 - turnLead / Math.max(1, a.edge.length));
          a.speed = 0;
          const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset);
          a.x = pos.x;
          a.z = pos.z;
          desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
        } else if (a.nextEdge && remDist <= turnLead) {
          this.beginIntersectionTurn(a, a.nextEdge);
        } else {
          const atDeadEnd = !a.nextEdge && (1 - a.t) * a.edge.length < 3.0 && a.speed < 0.3;
          if (a.t >= 1 || atDeadEnd) {
            const nxt = a.nextEdge ?? this.pickNextEdge(a, simTime);
            a.nextEdge = null;
            if (nxt) {
              a.edge = nxt;
              a.t = 0.04;
            } else {
              teleported = this.handleDeadEnd(a);
            }
          }
          const pos = this.graph.lanePosition(a.edge, a.t, a.laneOffset);
          const prevX = a.x, prevZ = a.z;
          a.x = pos.x;
          a.z = pos.z;
          const mvx = a.x - prevX, mvz = a.z - prevZ;
          if (teleported) {
            desiredYaw = Math.atan2(a.edge.dx, a.edge.dz);
            a.yaw = desiredYaw;
          } else {
            // At (near) standstill a lane-offset change (drift, pull-over) is pure sideways motion: keep the
            // car aligned with the road instead of slewing it towards the kerb.
            desiredYaw = mvx * mvx + mvz * mvz > 1e-5 && a.speed > 0.8 ? Math.atan2(mvx, mvz) : Math.atan2(a.edge.dx, a.edge.dz);
          }
        }
      }

      const yawDiff = wrapAngle(desiredYaw - a.yaw);
      const maxSteerRate = (1.5 + Math.min(1.85, a.speed * 0.18)) * safeDt;
      const yawStep = THREE.MathUtils.clamp(yawDiff, -maxSteerRate, maxSteerRate);
      a.yaw = wrapAngle(a.yaw + yawStep);
      const instYawRate = yawStep / safeDt;
      a.yawRate += (instYawRate - a.yawRate) * Math.min(1, safeDt * 10);

      const targetSteer = THREE.MathUtils.clamp(a.yawRate * 0.48, -0.45, 0.45);
      a.steerAngle += (targetSteer - a.steerAngle) * Math.min(1, safeDt * 12);

      const isBike = a.archetype === 'scooter' || a.archetype === 'cop_bike';
      const rollScale = isBike ? 0.022 : 0.0085;
      const rollCap = isBike ? 0.28 : 0.075;
      const targetRoll = THREE.MathUtils.clamp(-a.yawRate * a.speed * rollScale, -rollCap, rollCap);
      a.roll += (targetRoll - a.roll) * Math.min(1, safeDt * 8);
      const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.004, -0.045, 0.045);
      a.pitch += (targetPitch - a.pitch) * Math.min(1, safeDt * 8);
    }

    this.syncMeshes(simTime);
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

  recycleParkedNear(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): void {
    if (this.parkingSpots.length === 0) return;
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
      a.pitch = 0;
      a.parked = true;
      a.occupied = false;
      a.hp = 100;
      if (a.wrecked) {
        a.wrecked = false;
        this.updateAgentPaint(a, trafficPaintHex(a.archetype, () => this.rand()));
      }
      a.alarmTimer = 0;
      a.hazards = false;
      return;
    }
  }

  /** Respawn moving car `a` on a free lane spot `[minR, maxR]` m from `(cx, cz)`. Returns false if none was found. */
  recycleAgentNear(a: TrafficAgent, cx: number, cz: number, minR: number, maxR: number): boolean {
    const edges = this.graph.edges;
    if (edges.length === 0) return false;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;
    const tries = Math.min(edges.length, 44);
    for (let k = 0; k < tries; k++) {
      this.recycleCursor = (this.recycleCursor + 17) % edges.length;
      const edge = edges[this.recycleCursor];
      const t = 0.18 + (((a.id * 31 + k * 13) % 58) / 100);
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
      a.pitch = 0;
      a.laneOffset = 2.6;
      a.overtaking = false;
      a.parked = false;
      a.occupied = true;
      a.hp = 100;
      a.panicTimer = 0;
      a.rageTimer = 0;
      a.alarmTimer = 0;
      a.hazards = false;
      a.reactTimer = 0;
      a.heldTimer = 0;
      a.trait = a.isPolice || a.emergency ? 'normal' : rollDriverTrait(this.rand());
      const tune = DRIVER_TRAITS[a.trait];
      a.maxSpeed = a.emergency ? 17.0 : edge.speedLimit * (0.78 + (a.id % 4) * 0.06) * tune.cruise;
      a.speed = a.maxSpeed * 0.72;
      if (a.wrecked) {
        a.wrecked = false;
        this.updateAgentPaint(a, trafficPaintHex(a.archetype, () => this.rand()));
      }
      return true;
    }
    return false;
  }

  private syncMeshes(simTime: number): void {
    const alarmFlash = Math.sin(simTime * 14) > 0;
    if (this.archetypeBatches.length > 0) {
      for (const batch of this.archetypeBatches) {
        for (let k = 0; k < batch.agentIndices.length; k++) {
          const a = this.agents[batch.agentIndices[k]];
          const y = this.heightAt(a.x, a.z);
          this.dummy.position.set(a.x, y, a.z);
          this.dummy.rotation.order = 'YXZ';
          this.dummy.rotation.set(a.pitch, a.yaw, a.roll);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          batch.mesh.setMatrixAt(k, this.dummy.matrix);
          batch.brakingAttr.setX(k, a.braking ? 1 : 0);
          batch.steerAttr.setX(k, a.steerAngle);
          const sirenOn = !a.wrecked && !a.parked && (a.emergency || (a.isPolice && a.panicTimer > 0));
          batch.sirenAttr.setX(k, sirenOn ? 1 : 0);
          const headOn = a.wrecked
            ? 0
            : a.alarmTimer > 0
              ? (alarmFlash ? 1.4 : 0)
              : a.occupied
                ? 1
                : 0;
          batch.headlightAttr.setX(k, headOn);
        }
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
      const y = this.heightAt(a.x, a.z);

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
    this.torsoMesh = new THREE.InstancedMesh(torsoGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }), n);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.frustumCulled = false;
    this.torsoMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const headBase = new THREE.SphereGeometry(0.135, 10, 8);
    headBase.scale(0.92, 1.08, 0.96);
    this.headMesh = new THREE.InstancedMesh(headBase, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58 }), n);
    this.headMesh.frustumCulled = false;
    this.headMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const legGeo = new THREE.CapsuleGeometry(0.068, 0.56, 4, 7);
    legGeo.translate(0, -0.34, 0);
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });
    this.legLMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legRMesh = new THREE.InstancedMesh(legGeo, pantsMat, n);
    this.legLMesh.frustumCulled = false;
    this.legRMesh.frustumCulled = false;
    this.legLMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.legRMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    const armGeo = new THREE.CapsuleGeometry(0.052, 0.44, 4, 6);
    armGeo.translate(0, -0.26, 0);
    const armMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74 });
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
          p.speed = Math.hypot(p.vx, p.vz);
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
      const dist = Math.hypot(dx, dz);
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
      const dvl = Math.hypot(dvx, dvz);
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
      p.speed = Math.hypot(p.vx, p.vz);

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
