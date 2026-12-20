/**
 * Bay coastal traffic & drivable player sports coupe (Fresnel 7.58).
 *
 * Conventions:
 * - Browser Three.js r186 via `three/webgpu`, right-handed Y-up.
 * - Public `yaw = 0` drives toward `-Z`; positive `yaw` turns right toward `+X`.
 *   Internally `arcadeVehicle` uses `heading` where nose is `(sin h, cos h)`,
 *   so `heading = Math.PI - yaw`.
 * - Closed-loop road center rectangle: `x = -30..30`, `z = 0..24`, `y = 0`,
 *   lane width 3 m on each side (inner CW lane at 1.5 m inside, outer CCW lane
 *   at 1.5 m outside).
 * - Land bounds: `x ∈ [-89, 89]`, `z ∈ [-8, 71]`.
 */
import * as T from 'three/webgpu';
import { createCockpit } from './cockpit';
import { WheelDynamics, type WheelSampler } from '../../src/experimental/wheelDynamics';
import { buildBayCoupe, coupeDamage } from './coupe';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CollisionWorld, VEHICLE_SOLIDS } from 'fresnel-engine';
import {
  ARCADE_SEDAN,
  CarBodyMotion,
  applyCarBody,
  collideVehicleStatic,
  collideVehiclesFully,
  createVehicleState,
  forwardSpeed,
  impactDamage,
  makeBody,
  stepVehicle,
  vehicleSpeed,
  wrapVehicleAngle,
  type CarBody,
  type VehicleSpec,
  type VehicleState,
} from 'fresnel-engine/vehicles';

/** Land boundary rectangle (meters). */
export const BAY_LAND_BOUNDS = Object.freeze({
  minX: -89,
  maxX: 89,
  minZ: -8,
  maxZ: 71,
});

/** Closed-loop road centerline rectangle (meters). */
export const BAY_ROAD_RECT = Object.freeze({
  minX: -30,
  maxX: 30,
  minZ: 0,
  maxZ: 24,
  laneWidth: 3,
});

/** Player sports car initial spawn pose (market parking strip). */
export const BAY_PLAYER_START = Object.freeze({
  x: 1,
  z: 4.15,
  yaw: Math.PI / 2,
});

export interface BayTraffic {
  setDynamics(enabled: boolean): void;
  repair(): void;
  readonly dynamics: {
    speed: number;
    damage: number;
    loads: WheelDynamics['loads'];
    grip: WheelDynamics['grip'];
    pitch: number;
    roll: number;
    lift: number;
  } | null;
  /** 1 for full sun, 0 for night. Does not change vehicle physics. */
  setDaylight(day: number): void;
  /** Keep passing vehicles out of the inspection camera without resetting the simulation. */
  isolatePlayer(enabled: boolean): void;
  /** Lazily swap the exterior for the driver's cabin. */
  setCockpit(enabled: boolean): void;
  /** Pose a world-space camera after update, leaving the projection unchanged. */
  cockpitCamera(camera: T.PerspectiveCamera): void;
  update(dt: number, drive: boolean, throttle: number, steer: number, wet: number, world: CollisionWorld): void;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  dispose(): void;
}

type VehicleKind = 'sports' | 'sedan' | 'suv' | 'van' | 'coupe';

interface Waypoint {
  readonly x: number;
  readonly z: number;
}

interface TrafficLane {
  readonly points: readonly Waypoint[];
  readonly totalLength: number;
  readonly cumLen: readonly number[];
}

interface VehicleVisual {
  readonly root: T.Group;
  readonly bodyTilt: T.Group;
  readonly wheels: readonly T.Group[];
  readonly brakeMat: T.MeshStandardNodeMaterial | T.MeshStandardMaterial;
  readonly headMat: T.MeshStandardNodeMaterial | T.MeshStandardMaterial;
  readonly wheelRadius: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  wheelSpin: number;
  braking?: boolean;
}

interface VehicleEntity {
  readonly id: string;
  readonly kind: VehicleKind;
  readonly spec: VehicleSpec;
  readonly sim: VehicleState;
  readonly motion: CarBodyMotion;
  readonly visual: VehicleVisual;
  readonly isPlayer: boolean;
  readonly lane: TrafficLane | null;
  laneS: number;
  /** Lateral shift of the AI path toward the road centerline (m); non-zero while passing a parked player. */
  laneOffset: number;
  passing: boolean;
  targetSpeed: number;
  steerAngle: number;
  prevX: number;
  prevZ: number;
}

const MAX_DT = 0.1;
const MAX_SUBSTEP = 1 / 60;
const HALF_LANE = BAY_ROAD_RECT.laneWidth * 0.5;
const HEADWAY_STOP_DIST = 5.6;
const HEADWAY_SLOW_DIST = 14.0;
const HEADWAY_HALF_WIDTH = 2.25;
/** Pure-pursuit lookahead (m) = LOOKAHEAD_MIN + LOOKAHEAD_PER_SPEED * speed, clamped. */
const LOOKAHEAD_MIN = 3.5;
const LOOKAHEAD_MAX = 8.0;
const LOOKAHEAD_PER_SPEED = 0.55;
const STEER_GAIN = 1.5;
/** Speed (m/s) AI cars slow to in the rounded road corners. */
const CORNER_SPEED = 4.2;
/** Max lateral deviation (m) of an AI car from its own lane path; the hard corridor guard. */
const LANE_CORRIDOR = 0.65;
/** Passing a parked player: lateral shift toward the road centerline, rate, and detection ranges. */
const PASS_OFFSET = 2.3;
const PASS_RATE = 2.0;
const PASS_TRIGGER_DIST = 16;
const PASS_TAIL = 5;
const PASS_BLOCK_SIDE = 2.2;
const PASS_HALF_WIDTH = 1.6;
const PASS_ONCOMING_DIST = 22;
const PARKED_SPEED = 1.5;
const LAND_MARGIN = 0.15;

const SPORTS_BODY: CarBody = makeBody(0.92, -1.36, 1.36, 3, 0.94);
const SEDAN_BODY: CarBody = makeBody(0.9, -1.28, 1.28, 3, 0.9);
const COUPE_BODY: CarBody = makeBody(0.88, -1.22, 1.22, 3, 0.89);
const SUV_BODY: CarBody = makeBody(0.96, -1.38, 1.38, 3, 0.96);
const VAN_BODY: CarBody = makeBody(0.98, -1.52, 1.52, 3, 0.98);

const PLAYER_SPEC: VehicleSpec = {
  ...ARCADE_SEDAN,
  maxSpeed: 36,
  maxReverseSpeed: 10,
  accel: 17.5,
  reverseAccel: 8,
  brakeDecel: 29,
  steerRate: 2.75,
  steerFullSpeed: 5.5,
  steerResponse: 11,
  grip: 9.6,
  latAccel: 22.5,
  mass: 1.05,
};

const TRAFFIC_SPECS: Record<
  Exclude<VehicleKind, 'sports'>,
  { spec: VehicleSpec; body: CarBody; cruise: number }
> = {
  sedan: {
    spec: { ...ARCADE_SEDAN, maxSpeed: 24, accel: 11, steerRate: 2.4, grip: 8.5, latAccel: 18, mass: 1.0 },
    body: SEDAN_BODY,
    cruise: 10.5,
  },
  coupe: {
    spec: { ...ARCADE_SEDAN, maxSpeed: 27, accel: 12.5, steerRate: 2.5, grip: 8.8, latAccel: 19, mass: 0.95 },
    body: COUPE_BODY,
    cruise: 12.0,
  },
  suv: {
    spec: { ...ARCADE_SEDAN, maxSpeed: 22, accel: 10, steerRate: 2.2, grip: 8.0, latAccel: 16.5, mass: 1.3 },
    body: SUV_BODY,
    cruise: 9.5,
  },
  van: {
    spec: { ...ARCADE_SEDAN, maxSpeed: 20, accel: 9, steerRate: 2.0, grip: 7.6, latAccel: 15, mass: 1.45 },
    body: VAN_BODY,
    cruise: 8.8,
  },
};

const TRAFFIC_PALETTE: readonly number[] = [
  0x2b6cb0, // coastal cobalt
  0xf2ede4, // pearl cream
  0x3b8278, // seafoam teal
  0xd97706, // sunlit amber
  0x475569, // slate silver
  0x7c3aed, // dusk violet
  0x1e3a5f, // harbor navy
  0xdc6b5a, // terracotta coral
  0x65a30d, // citrus sage
  0x94a3b8, // mist metallic
];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function yawToHeading(yaw: number): number {
  return wrapVehicleAngle(Math.PI - yaw);
}

function headingToYaw(heading: number): number {
  return wrapVehicleAngle(Math.PI - heading);
}

function buildRoundedRectLane(
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  radius: number,
  clockwise: boolean,
): TrafficLane {
  const r = Math.min(radius, (maxX - minX) * 0.25, (maxZ - minZ) * 0.25);
  const arcSteps = 4;
  const pts: Waypoint[] = [];

  const pushArc = (cx: number, cz: number, start: number, end: number): void => {
    for (let i = 0; i <= arcSteps; i++) {
      const t = i / arcSteps;
      const a = start + (end - start) * t;
      pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
    }
  };

  if (clockwise) {
    // Eastbound along north edge -> South along east -> West along south -> North along west
    pushArc(maxX - r, minZ + r, -Math.PI / 2, 0);
    pushArc(maxX - r, maxZ - r, 0, Math.PI / 2);
    pushArc(minX + r, maxZ - r, Math.PI / 2, Math.PI);
    pushArc(minX + r, minZ + r, Math.PI, Math.PI * 1.5);
  } else {
    // Westbound along north edge -> South along west -> East along south -> North along east
    pushArc(minX + r, minZ + r, -Math.PI / 2, -Math.PI);
    pushArc(minX + r, maxZ - r, Math.PI, Math.PI / 2);
    pushArc(maxX - r, maxZ - r, Math.PI / 2, 0);
    pushArc(maxX - r, minZ + r, 0, -Math.PI / 2);
  }

  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    cumLen.push(total);
  }
  const closeLen = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].z - pts[pts.length - 1].z);
  total += closeLen;
  return { points: pts, totalLength: total, cumLen };
}

interface LanePose {
  x: number;
  z: number;
  heading: number;
}

interface LaneProjection {
  /** Arc length along the lane of the closest point. */
  s: number;
  /** Closest point on the lane polyline. */
  x: number;
  z: number;
  /** Euclidean distance from the query point to that closest point. */
  dist: number;
}

function sampleLane(lane: TrafficLane, s: number, out: LanePose = { x: 0, z: 0, heading: 0 }): LanePose {
  const n = lane.points.length;
  const wrapped = ((s % lane.totalLength) + lane.totalLength) % lane.totalLength;
  let i = 0;
  while (i < n - 1 && lane.cumLen[i + 1] <= wrapped) i++;
  const j = (i + 1) % n;
  const segStart = lane.cumLen[i];
  const segEnd = j === 0 ? lane.totalLength : lane.cumLen[j];
  const segLen = Math.max(1e-5, segEnd - segStart);
  const t = clamp((wrapped - segStart) / segLen, 0, 1);
  const a = lane.points[i];
  const b = lane.points[j];
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.heading = Math.atan2(b.x - a.x, b.z - a.z);
  return out;
}

/** Closest point on the whole lane polyline (segments, not just waypoints), including the closing segment. */
function projectLane(lane: TrafficLane, x: number, z: number, out: LaneProjection): LaneProjection {
  const n = lane.points.length;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const a = lane.points[i];
    const b = lane.points[(i + 1) % n];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const len2 = ex * ex + ez * ez;
    const t = len2 > 1e-9 ? clamp(((x - a.x) * ex + (z - a.z) * ez) / len2, 0, 1) : 0;
    const qx = a.x + ex * t;
    const qz = a.z + ez * t;
    const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    if (d2 < best) {
      best = d2;
      out.x = qx;
      out.z = qz;
      const segStart = lane.cumLen[i];
      const segEnd = i + 1 === n ? lane.totalLength : lane.cumLen[i + 1];
      out.s = segStart + (segEnd - segStart) * t;
    }
  }
  out.dist = Math.sqrt(best);
  return out;
}

/** Unit vector from (x, z) toward the nearest point of the road centerline rectangle. */
function towardCenterline(x: number, z: number, out: { x: number; z: number }): void {
  const { minX, maxX, minZ, maxZ } = BAY_ROAD_RECT;
  let qx = clamp(x, minX, maxX);
  let qz = clamp(z, minZ, maxZ);
  if (qx === x && qz === z) {
    // Inside the rectangle: snap to the nearest edge.
    const dl = x - minX;
    const dr = maxX - x;
    const dn = z - minZ;
    const ds = maxZ - z;
    const m = Math.min(dl, dr, dn, ds);
    if (m === dl) qx = minX;
    else if (m === dr) qx = maxX;
    else if (m === dn) qz = minZ;
    else qz = maxZ;
  }
  const dx = qx - x;
  const dz = qz - z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) {
    out.x = 0;
    out.z = 0;
  } else {
    out.x = dx / len;
    out.z = dz / len;
  }
}

function prepGeometry(src: T.BufferGeometry): T.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!g.attributes.normal) g.computeVertexNormals();
  if (!g.attributes.uv) {
    g.setAttribute('uv', new T.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  for (const key of Object.keys(g.attributes)) {
    if (key !== 'position' && key !== 'normal' && key !== 'uv') {
      g.deleteAttribute(key);
    }
  }
  src.dispose();
  return g;
}

function mergePrepared(parts: T.BufferGeometry[]): T.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge vehicle geometry parts');
  }
  return merged;
}

interface BodyProfileSpec {
  readonly shapePoints: readonly [number, number][];
  readonly extrudeDepth: number;
  readonly bevelSize: number;
  readonly bevelThickness: number;
  readonly wheelX: number;
  readonly frontZ: number;
  readonly rearZ: number;
  readonly wheelRadius: number;
  readonly wheelWidth: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly glassFrontZ: number;
  readonly glassWidth: number;
  readonly sideWinY: number;
  readonly sideWinH: number;
  readonly sideWinLen: number;
  readonly sideWinZ: number;
  readonly headY: number;
  readonly headZ: number;
  readonly tailY: number;
  readonly tailZ: number;
  readonly hasRoofRack: boolean;
}

const PROFILE_SPECS: Record<Exclude<VehicleKind, 'sports'>, BodyProfileSpec> = {
  coupe: {
    shapePoints: [
      [-2.04, 0.28],
      [-2.06, 0.68],
      [-1.88, 0.92],
      [-1.14, 1.0],
      [-0.46, 1.32],
      [0.32, 1.32],
      [0.88, 0.94],
      [1.74, 0.82],
      [2.06, 0.62],
      [2.08, 0.3],
      [1.8, 0.24],
      [-1.8, 0.24],
    ],
    extrudeDepth: 1.5,
    bevelSize: 0.08,
    bevelThickness: 0.12,
    wheelX: 0.84,
    frontZ: 1.24,
    rearZ: -1.24,
    wheelRadius: 0.335,
    wheelWidth: 0.24,
    halfLength: 2.12,
    halfWidth: 0.9,
    glassFrontZ: 0.64,
    glassWidth: 1.4,
    sideWinY: 1.13,
    sideWinH: 0.26,
    sideWinLen: 1.16,
    sideWinZ: -0.1,
    headY: 0.58,
    headZ: 2.14,
    tailY: 0.76,
    tailZ: -2.14,
    hasRoofRack: false,
  },
  sedan: {
    shapePoints: [
      [-2.12, 0.28],
      [-2.14, 0.76],
      [-1.96, 0.96],
      [-1.26, 1.0],
      [-0.78, 1.44],
      [0.42, 1.44],
      [0.96, 0.98],
      [1.82, 0.88],
      [2.12, 0.66],
      [2.14, 0.3],
      [1.86, 0.24],
      [-1.86, 0.24],
    ],
    extrudeDepth: 1.52,
    bevelSize: 0.08,
    bevelThickness: 0.12,
    wheelX: 0.85,
    frontZ: 1.3,
    rearZ: -1.28,
    wheelRadius: 0.34,
    wheelWidth: 0.23,
    halfLength: 2.18,
    halfWidth: 0.91,
    glassFrontZ: 0.74,
    glassWidth: 1.42,
    sideWinY: 1.21,
    sideWinH: 0.3,
    sideWinLen: 1.38,
    sideWinZ: -0.16,
    headY: 0.62,
    headZ: 2.2,
    tailY: 0.78,
    tailZ: -2.2,
    hasRoofRack: false,
  },
  suv: {
    shapePoints: [
      [-2.22, 0.34],
      [-2.26, 1.02],
      [-2.1, 1.66],
      [-1.62, 1.78],
      [0.44, 1.78],
      [0.98, 1.18],
      [1.94, 1.06],
      [2.22, 0.82],
      [2.24, 0.36],
      [1.9, 0.28],
      [-1.9, 0.28],
    ],
    extrudeDepth: 1.62,
    bevelSize: 0.09,
    bevelThickness: 0.13,
    wheelX: 0.9,
    frontZ: 1.38,
    rearZ: -1.36,
    wheelRadius: 0.39,
    wheelWidth: 0.26,
    halfLength: 2.28,
    halfWidth: 0.97,
    glassFrontZ: 0.78,
    glassWidth: 1.5,
    sideWinY: 1.46,
    sideWinH: 0.38,
    sideWinLen: 2.12,
    sideWinZ: -0.48,
    headY: 0.76,
    headZ: 2.3,
    tailY: 0.96,
    tailZ: -2.3,
    hasRoofRack: true,
  },
  van: {
    shapePoints: [
      [-2.4, 0.32],
      [-2.42, 1.88],
      [-2.18, 2.04],
      [0.98, 2.04],
      [1.46, 1.24],
      [2.14, 1.08],
      [2.4, 0.78],
      [2.42, 0.34],
      [2.05, 0.26],
      [-2.05, 0.26],
    ],
    extrudeDepth: 1.68,
    bevelSize: 0.08,
    bevelThickness: 0.12,
    wheelX: 0.92,
    frontZ: 1.54,
    rearZ: -1.5,
    wheelRadius: 0.37,
    wheelWidth: 0.25,
    halfLength: 2.44,
    halfWidth: 0.99,
    glassFrontZ: 1.24,
    glassWidth: 1.56,
    sideWinY: 1.56,
    sideWinH: 0.42,
    sideWinLen: 1.15,
    sideWinZ: 0.62,
    headY: 0.74,
    headZ: 2.46,
    tailY: 0.92,
    tailZ: -2.46,
    hasRoofRack: true,
  },
};

function buildVehicleVisual(
  kind: Exclude<VehicleKind, 'sports'>,
  paintHex: number,
  phone: boolean,
  sharedMaterials: {
    glass: T.MeshPhysicalNodeMaterial;
    trim: T.MeshPhysicalNodeMaterial;
    tire: T.MeshStandardNodeMaterial;
    rim: T.MeshStandardNodeMaterial;
  },
  ownedGeometries: T.BufferGeometry[],
  ownedMaterials: T.Material[],
): VehicleVisual {
  const p = PROFILE_SPECS[kind];
  const root = new T.Group();
  root.name = 'bay-traffic-' + kind;
  root.rotation.order = 'YXZ';
  const bodyTilt = new T.Group();
  bodyTilt.rotation.order = 'YXZ';
  root.add(bodyTilt);

  // 1. Sculpted body shell with flared wheel arches
  const side = new T.Shape();
  side.moveTo(p.shapePoints[0][0], p.shapePoints[0][1]);
  for (let i = 1; i < p.shapePoints.length; i++) {
    side.lineTo(p.shapePoints[i][0], p.shapePoints[i][1]);
  }
  side.closePath();

  const core = new T.ExtrudeGeometry(side, {
    depth: p.extrudeDepth,
    bevelEnabled: true,
    bevelThickness: p.bevelThickness,
    bevelSize: p.bevelSize,
    bevelSegments: phone ? 2 : 3,
  });
  core.translate(0, 0, -p.extrudeDepth * 0.5);
  core.rotateY(-Math.PI * 0.5);

  const bodyParts: T.BufferGeometry[] = [prepGeometry(core)];
  const archSegs = phone ? 8 : 12;
  for (const sx of [-1, 1]) {
    for (const wz of [p.frontZ, p.rearZ]) {
      const arch = new T.CylinderGeometry(
        p.wheelRadius + 0.08,
        p.wheelRadius + 0.1,
        0.24,
        archSegs,
        1,
        false,
        0,
        Math.PI,
      );
      arch.rotateZ(Math.PI * 0.5);
      arch.scale(1, 0.92, 1.12);
      arch.translate(sx * (p.wheelX - 0.06), p.wheelRadius + 0.06, wz);
      bodyParts.push(prepGeometry(arch));
    }
  }
  const bodyGeo = mergePrepared(bodyParts);
  ownedGeometries.push(bodyGeo);

  const bodyMat = new T.MeshPhysicalNodeMaterial({
    color: paintHex,
    metalness: 0.45,
    roughness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    iridescence: 0.12,
    iridescenceIOR: 1.44,
  });
  ownedMaterials.push(bodyMat);
  const bodyMesh = new T.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = !phone;
  bodyMesh.receiveShadow = true;
  bodyTilt.add(bodyMesh);

  // 2. Cabin glass (windshield, rear glass, side windows)
  const glassParts: T.BufferGeometry[] = [];
  // The extruded bevel extends the outline. Offset each pane along its actual
  // roof slope so the windows remain visible even on the tall cargo van.
  function glazing(index: number, rear: boolean) {
    const [az, ay] = p.shapePoints[index],
      [bz, by] = p.shapePoints[index + 1];
    const dz = bz - az,
      dy = by - ay,
      len = Math.hypot(dz, dy);
    const tall = rear && kind === 'van';
    const height = tall ? 0.655 : len * 0.88;
    const tilt = Math.atan2(-dy, dz);
    const offset = p.bevelSize + 0.01;
    const panel = new T.BoxGeometry(p.glassWidth, 0.036, height);
    panel.rotateX(tilt);
    panel.translate(0, tall ? 1.477 : (ay + by) / 2 + (offset * dz) / len, (az + bz) / 2 - (offset * dy) / len);
    glassParts.push(prepGeometry(panel));
  }
  glazing(kind === 'van' ? 3 : kind === 'suv' ? 4 : 5, false);
  glazing(kind === 'van' ? 0 : kind === 'suv' ? 1 : 3, true);
  const flank = p.extrudeDepth * 0.5 + p.bevelThickness;
  for (const sx of [-1, 1]) {
    const sw = new T.BoxGeometry(0.03, p.sideWinH, p.sideWinLen);
    sw.translate(sx * flank, p.sideWinY, p.sideWinZ);
    glassParts.push(prepGeometry(sw));
  }
  const glassGeo = mergePrepared(glassParts);
  ownedGeometries.push(glassGeo);
  bodyTilt.add(new T.Mesh(glassGeo, sharedMaterials.glass));

  // 3. Dark trim, bumpers, grille, skirts, mirrors and roof racks.
  const trimParts: T.BufferGeometry[] = [];
  const front = p.headZ + 0.055,
    rear = p.tailZ - 0.055;
  const addTrim = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    trimParts.push(prepGeometry(new T.BoxGeometry(w, h, d).translate(x, y, z)));
  };
  if (kind === 'van') {
    addTrim(0.041, 1.54, 0.056, 0, 1.108, rear - 0.009);
    addTrim(0.245, 0.041, 0.086, 0, 1.019, rear - 0.028);
  }
  addTrim(0.531, 0.153, 0.078, 0, 0.562, rear);
  addTrim(p.halfWidth * 1.69, 0.153, 0.067, 0, p.tailY, rear + 0.015);
  for (const sign of [-1, 1]) {
    addTrim(0.048, p.sideWinH + 0.012, 0.048, sign * flank, p.sideWinY, p.sideWinZ - 0.12);
    addTrim(0.058, 0.045, 0.173, sign * flank, p.sideWinY - p.sideWinH * 0.5 - 0.084, p.sideWinZ + 0.024);
    addTrim(0.443, 0.169, 0.086, sign * p.halfWidth * 0.67, p.headY, front - 0.026);
    if (kind === 'van') {
      addTrim(0.042, 0.064, 2.17, sign * flank, 0.776, -1.137);
      addTrim(0.057, 0.165, 0.05, sign * flank, 1.02, -0.243);
    }
  }
  const frontBumper = new T.BoxGeometry(p.halfWidth * 1.94, 0.14, 0.36);
  frontBumper.translate(0, 0.3, front - 0.14);
  trimParts.push(prepGeometry(frontBumper));

  const rearBumper = new T.BoxGeometry(p.halfWidth * 1.92, 0.16, 0.34);
  rearBumper.translate(0, 0.28, rear + 0.13);
  trimParts.push(prepGeometry(rearBumper));

  const grille = new T.BoxGeometry(p.halfWidth * 1.18, 0.26, 0.08);
  grille.translate(0, 0.52, front - 0.013);
  trimParts.push(prepGeometry(grille));

  for (const sx of [-1, 1]) {
    const skirt = new T.BoxGeometry(0.09, 0.09, (p.frontZ - p.rearZ) * 0.86);
    skirt.translate(sx * (p.halfWidth - 0.01), 0.25, 0);
    trimParts.push(prepGeometry(skirt));

    const mirror = new T.BoxGeometry(0.236, 0.115, 0.14);
    mirror.translate(sx * (p.halfWidth + 0.07), p.sideWinY - 0.08, p.glassFrontZ - 0.08);
    trimParts.push(prepGeometry(mirror));
  }

  if (p.hasRoofRack) {
    const rackY = kind === 'van' ? 2.13 : 1.87;
    for (const sx of [-1, 1]) {
      const rail = new T.BoxGeometry(0.06, 0.05, 1.9);
      rail.translate(sx * 0.56, rackY, -0.58);
      trimParts.push(prepGeometry(rail));
    }
    for (const rz of [-1.35, -0.58, 0.18]) {
      const bar = new T.BoxGeometry(1.18, 0.04, 0.06);
      bar.translate(0, rackY + 0.03, rz);
      trimParts.push(prepGeometry(bar));
    }
  }

  const trimGeo = mergePrepared(trimParts);
  ownedGeometries.push(trimGeo);
  bodyTilt.add(new T.Mesh(trimGeo, sharedMaterials.trim));

  // 4. Headlights & tail/brake lightbar
  const headMat = new T.MeshStandardNodeMaterial({
    color: 0xf4f9ff,
    emissive: 0xd9f0ff,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  });
  ownedMaterials.push(headMat);
  const headParts: T.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const lamp = new T.BoxGeometry(0.36, 0.09, 0.07);
    lamp.rotateY(sx * -0.044);
    lamp.translate(sx * (p.halfWidth * 0.66), p.headY, front + 0.016);
    headParts.push(prepGeometry(lamp));
  }
  const headGeo = mergePrepared(headParts);
  ownedGeometries.push(headGeo);
  bodyTilt.add(new T.Mesh(headGeo, headMat));

  const brakeMat = new T.MeshStandardNodeMaterial({
    color: 0xdc2626,
    emissive: 0xb91c1c,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  ownedMaterials.push(brakeMat);
  const tailParts: T.BufferGeometry[] = [];
  for (const sign of [-1, 1]) {
    const light = new T.BoxGeometry(0.382, 0.088, 0.036);
    light.translate(sign * p.halfWidth * 0.626, p.tailY, rear - 0.029);
    tailParts.push(prepGeometry(light));
    const vertical = new T.BoxGeometry(0.089, kind === 'van' ? 0.524 : 0.165, 0.054);
    vertical.translate(sign * p.halfWidth * 0.78, p.tailY - (kind === 'van' ? 0.187 : 0.05), rear - 0.028);
    tailParts.push(prepGeometry(vertical));
  }
  const tailGeo = mergePrepared(tailParts);
  ownedGeometries.push(tailGeo);
  bodyTilt.add(new T.Mesh(tailGeo, brakeMat));

  // 5. Four independent spinning & front-steering wheels
  const wheelSegs = phone ? 12 : 18;
  const tireGeo = new T.CylinderGeometry(p.wheelRadius, p.wheelRadius, p.wheelWidth, wheelSegs);
  tireGeo.rotateZ(Math.PI * 0.5);
  // A narrow hub, outer rim and spokes share one wheel draw and spin together.
  const rimParts: T.BufferGeometry[] = [];
  const width = p.wheelWidth + 0.019,
    r = p.wheelRadius;
  rimParts.push(prepGeometry(new T.CylinderGeometry(r * 0.19, r * 0.19, width, 8).rotateZ(Math.PI * 0.5)));
  const edge = new T.RingGeometry(r * 0.576, r * 0.681, wheelSegs).rotateY(Math.PI * 0.5);
  edge.translate(width * 0.5, 0, 0);
  rimParts.push(prepGeometry(edge));
  for (let i = 0; i < 5; i++) {
    const spoke = new T.BoxGeometry(0.014, r * 0.5, r * 0.118).translate(width * 0.5, r * 0.375, 0);
    rimParts.push(prepGeometry(spoke.rotateX((i * Math.PI * 2) / 5)));
  }
  const rimGeo = mergePrepared(rimParts);
  ownedGeometries.push(tireGeo, rimGeo);

  const coords: readonly [number, number][] = [
    [-p.wheelX, p.frontZ],
    [p.wheelX, p.frontZ],
    [-p.wheelX, p.rearZ],
    [p.wheelX, p.rearZ],
  ];
  const wheels: T.Group[] = [];
  for (const [wx, wz] of coords) {
    const pivot = new T.Group();
    pivot.rotation.order = 'YXZ';
    pivot.position.set(wx, p.wheelRadius, wz);
    const tireMesh = new T.Mesh(tireGeo, sharedMaterials.tire);
    tireMesh.castShadow = !phone;
    const rimMesh = new T.Mesh(rimGeo, sharedMaterials.rim);
    rimMesh.rotation.y = wx < 0 ? Math.PI : 0;
    pivot.add(tireMesh, rimMesh);
    bodyTilt.add(pivot);
    wheels.push(pivot);
  }

  return {
    root,
    bodyTilt,
    wheels,
    brakeMat,
    headMat,
    wheelRadius: p.wheelRadius,
    halfLength: p.halfLength,
    halfWidth: p.halfWidth,
    wheelSpin: 0,
  };
}

function clampToLandBounds(sim: VehicleState): void {
  const reach = (sim.body?.radius ?? 0.92) + LAND_MARGIN;
  const minX = BAY_LAND_BOUNDS.minX + reach;
  const maxX = BAY_LAND_BOUNDS.maxX - reach;
  const minZ = BAY_LAND_BOUNDS.minZ + reach;
  const maxZ = BAY_LAND_BOUNDS.maxZ - reach;

  if (sim.x < minX) {
    sim.x = minX;
    if (sim.vx < 0) sim.vx = -sim.vx * 0.2;
  } else if (sim.x > maxX) {
    sim.x = maxX;
    if (sim.vx > 0) sim.vx = -sim.vx * 0.2;
  }
  if (sim.z < minZ) {
    sim.z = minZ;
    if (sim.vz < 0) sim.vz = -sim.vz * 0.2;
  } else if (sim.z > maxZ) {
    sim.z = maxZ;
    if (sim.vz > 0) sim.vz = -sim.vz * 0.2;
  }
}

const confineProj: LaneProjection = { s: 0, x: 0, z: 0, dist: 0 };
const confineNormal = { x: 0, z: 0 };

/**
 * Hard guard for autonomous cars: keeps the car within LANE_CORRIDOR of its (possibly offset) lane path,
 * so collisions or understeer can never carry it onto the sidewalk. Never applied to the player.
 */
function confineToLane(car: VehicleEntity): void {
  const lane = car.lane;
  if (!lane) return;
  const sim = car.sim;
  const proj = projectLane(lane, sim.x, sim.z, confineProj);
  if (proj.dist < 1e-6) return;
  const ux = (sim.x - proj.x) / proj.dist;
  const uz = (sim.z - proj.z) / proj.dist;
  towardCenterline(proj.x, proj.z, confineNormal);
  // m points to the centerline side; lat > 0 means the car sits on that side of its lane.
  const sgn = ux * confineNormal.x + uz * confineNormal.z >= 0 ? 1 : -1;
  const mx = ux * sgn;
  const mz = uz * sgn;
  const lat = proj.dist * sgn;
  const lo = car.laneOffset - LANE_CORRIDOR;
  const hi = car.laneOffset + LANE_CORRIDOR;
  if (lat >= lo && lat <= hi) return;
  const target = lat > hi ? hi : lo;
  sim.x = proj.x + mx * target;
  sim.z = proj.z + mz * target;
  const vm = sim.vx * mx + sim.vz * mz;
  if ((lat > hi && vm > 0) || (lat < lo && vm < 0)) {
    sim.vx -= vm * mx;
    sim.vz -= vm * mz;
  }
}

function computeWetRoadGround(wet: number): { readonly grip: number; readonly top: number } {
  const w = clamp(wet, 0, 1);
  return {
    grip: 1 - 0.38 * w,
    top: 1 - 0.1 * w,
  };
}

function setLamps(visual: VehicleVisual, daylight: number): void {
  visual.headMat.emissiveIntensity = 0.65 + 2.35 * (1 - daylight);
  visual.brakeMat.emissiveIntensity = visual.braking ? 3.4 : 0.42 + 0.72 * (1 - daylight);
}

function syncVisualTransform(entity: VehicleEntity, dt: number, braking: boolean, daylight: number): void {
  const { sim, visual, motion } = entity;
  visual.root.position.set(sim.x, sim.y + (sim.floor ?? 0), sim.z);
  visual.root.rotation.y = sim.heading;

  motion.step(sim, dt);
  // applyCarBody adds suspension lift to the authored baseline.
  visual.bodyTilt.position.y = 0;
  applyCarBody(visual.bodyTilt, motion);

  const vF = forwardSpeed(sim);
  visual.wheelSpin += (vF * dt) / Math.max(0.1, visual.wheelRadius);
  for (let i = 0; i < visual.wheels.length; i++) {
    const w = visual.wheels[i];
    w.rotation.y = i < 2 ? entity.steerAngle : 0;
    w.rotation.x = visual.wheelSpin;
  }
  visual.braking = braking;
  setLamps(visual, daylight);
}

const ribs = [0.8, 2.1];
function stripHeight(x: number) {
  return 0.056 * Math.max(0, 1 - (Math.min(Math.abs(x - ribs[0]), Math.abs(x - ribs[1])) / 0.38) ** 2);
}

/** The road test is local to Bay's original district, and exists only in the opt-in driving mode. */
function handlingCourse(scene: T.Scene) {
  const course = new T.Group();
  course.name = 'bay-handling-course';
  const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  const parts: T.BufferGeometry[] = [];
  for (const x of ribs)
    for (let i = 0; i < 10; i++) {
      const g = new T.PlaneGeometry(0.76, 0.27, 12, 1).rotateX(-Math.PI / 2).translate(x, 0.02, 0.285 + i * 0.27);
      const pos = g.getAttribute('position'),
        tint = new T.Color(i % 2 ? 0xffb347 : 0x25292d);
      const colors = new T.BufferAttribute(new Float32Array(3 * pos.count), 3);
      for (let j = 0; j < pos.count; j++) {
        pos.setY(j, 0.02 + stripHeight(pos.getX(j)));
        colors.setXYZ(j, tint.r, tint.g, tint.b);
      }
      g.setAttribute('color', colors);
      g.computeVertexNormals();
      parts.push(g);
    }
  const marks = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  const film = new T.MeshStandardMaterial({ color: 0x405a71, roughness: 0.08, metalness: 0.5 });
  const puddle = new T.CircleGeometry(1, 48)
    .rotateX(-Math.PI / 2)
    .scale(3.5, 1, 0.7)
    .translate(-8.4, 0.021, 2.1);
  course.add(new T.Mesh(marks, paint), new T.Mesh(puddle, film));
  scene.add(course);
  return {
    course,
    dispose() {
      course.removeFromParent();
      for (const r of [paint, marks, film, puddle]) r.dispose();
    },
  };
}

export function createTraffic(scene: T.Scene, phone: boolean, roadStart = false): BayTraffic {
  const rootGroup = new T.Group();
  rootGroup.name = 'bay-traffic';
  scene.add(rootGroup);

  const ownedGeometries: T.BufferGeometry[] = [];
  const ownedMaterials: T.Material[] = [];

  const sharedMaterials = {
    glass: new T.MeshPhysicalNodeMaterial({
      color: 0x0c1726,
      roughness: 0.06,
      metalness: 0.55,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      iridescence: 0.35,
      iridescenceIOR: 1.38,
    }),
    trim: new T.MeshPhysicalNodeMaterial({
      color: 0x1a1f28,
      roughness: 0.34,
      metalness: 0.32,
      clearcoat: 0.45,
      clearcoatRoughness: 0.15,
    }),
    tire: new T.MeshStandardNodeMaterial({ color: 0x16181d, roughness: 0.9, metalness: 0.02 }),
    rim: new T.MeshStandardNodeMaterial({ color: 0xdbe2ec, roughness: 0.28, metalness: 0.57 }),
  };
  ownedMaterials.push(sharedMaterials.glass, sharedMaterials.trim, sharedMaterials.tire, sharedMaterials.rim);

  // Inner clockwise right-hand lane & outer counter-clockwise right-hand lane
  const innerLane = buildRoundedRectLane(
    BAY_ROAD_RECT.minX + HALF_LANE,
    BAY_ROAD_RECT.maxX - HALF_LANE,
    BAY_ROAD_RECT.minZ + HALF_LANE,
    BAY_ROAD_RECT.maxZ - HALF_LANE,
    2.5,
    true,
  );
  const outerLane = buildRoundedRectLane(
    BAY_ROAD_RECT.minX - HALF_LANE,
    BAY_ROAD_RECT.maxX + HALF_LANE,
    BAY_ROAD_RECT.minZ - HALF_LANE,
    BAY_ROAD_RECT.maxZ + HALF_LANE,
    3.5,
    false,
  );

  // Player sports coupe
  // Begin the dedicated driving tour in the eastbound lane. Switching camera never respawns the car.
  const spawn = roadStart ? { x: -16, z: BAY_ROAD_RECT.minZ + HALF_LANE, yaw: Math.PI / 2 } : BAY_PLAYER_START;
  const playerSim = createVehicleState(spawn.x, spawn.z, yawToHeading(spawn.yaw));
  playerSim.body = SPORTS_BODY;
  const playerVisual = buildBayCoupe(phone, ownedGeometries, ownedMaterials);
  rootGroup.add(playerVisual.root);

  const player: VehicleEntity = {
    id: 'bay-player-sports',
    kind: 'sports',
    spec: PLAYER_SPEC,
    sim: playerSim,
    motion: new CarBodyMotion(),
    visual: playerVisual,
    isPlayer: true,
    lane: null,
    laneS: 0,
    laneOffset: 0,
    passing: false,
    targetSpeed: 0,
    steerAngle: 0,
    prevX: playerSim.x,
    prevZ: playerSim.z,
  };

  const vehicles: VehicleEntity[] = [player];
  const trafficKinds: readonly Exclude<VehicleKind, 'sports'>[] = ['sedan', 'coupe', 'suv', 'van'];
  const perLane = phone ? 3 : 5;
  const lanes: readonly TrafficLane[] = [innerLane, outerLane];

  let paletteIdx = 0;
  for (let l = 0; l < lanes.length; l++) {
    const lane = lanes[l];
    for (let i = 0; i < perLane; i++) {
      // Keep initial traffic clear of the player
      let frac = (i + 0.5 * l) / perLane;
      if (l === 1) frac = (frac + 0.22) % 1;
      let s = frac * lane.totalLength;
      let pose = sampleLane(lane, s);
      if (Math.hypot(pose.x - spawn.x, pose.z - spawn.z) < 10) {
        // In the lane either car may be nearly 10m before the spawn. Clear the entire interval.
        s = (s + (roadStart ? 21 : 14)) % lane.totalLength;
        pose = sampleLane(lane, s);
      }

      const kind = trafficKinds[(i + l * 2) % trafficKinds.length];
      const def = TRAFFIC_SPECS[kind];
      const sim = createVehicleState(pose.x, pose.z, pose.heading);
      sim.body = def.body;
      const paint = TRAFFIC_PALETTE[paletteIdx % TRAFFIC_PALETTE.length];
      paletteIdx++;

      const visual = buildVehicleVisual(kind, paint, phone, sharedMaterials, ownedGeometries, ownedMaterials);
      rootGroup.add(visual.root);

      vehicles.push({
        id: `bay-traffic-${l}-${i}`,
        kind,
        spec: def.spec,
        sim,
        motion: new CarBodyMotion(),
        visual,
        isPlayer: false,
        lane,
        laneS: s,
        laneOffset: 0,
        passing: false,
        targetSpeed: def.cruise,
        steerAngle: 0,
        prevX: sim.x,
        prevZ: sim.z,
      });
    }
  }

  // Reusable scratch arrays for zero-allocation stepping
  const prevPosScratch = { x: 0, z: 0 };
  const laneProj: LaneProjection = { s: 0, x: 0, z: 0, dist: 0 };
  const targetPose: LanePose = { x: 0, z: 0, heading: 0 };
  const aheadNear: LanePose = { x: 0, z: 0, heading: 0 };
  const aheadFar: LanePose = { x: 0, z: 0, heading: 0 };
  const normalScratch = { x: 0, z: 0 };

  // Initial visual placement
  for (let i = 0; i < vehicles.length; i++) {
    syncVisualTransform(vehicles[i], 0, false, 1);
  }

  const damage = coupeDamage(playerVisual.bodyTilt);
  const hitPoint = { x: 0, z: 0 };
  let dynamics: WheelDynamics | undefined;
  let course: ReturnType<typeof handlingCourse> | undefined;
  let accumulator = 0,
    surfaceGrip = 1;
  const sample: WheelSampler = (x, z, _key, out) => {
    const inWater = ((x + 8.4) / 3.5) ** 2 + ((z - 2.1) / 0.7) ** 2 <= 1;
    const asphalt =
      (Math.abs(x) <= 33 && (Math.abs(z) <= 3 || Math.abs(z - 24) <= 3)) ||
      (Math.abs(Math.abs(x) - 30) <= 3 && z >= 3 && z <= 21) ||
      (Math.abs(x - 1) <= 3 && z >= 3 && z <= 5.42);
    out.grip = inWater ? 0.45 : (asphalt ? 1.12 : 0.79) * surfaceGrip;
    out.height = z > 0.15 && z < 2.85 ? stripHeight(x) : 0;
  };
  function dentOnImpact(speed: number) {
    const loss = impactDamage(speed) / 100;
    if (!loss) return;
    const dx = hitPoint.x - playerSim.x,
      dz = hitPoint.z - playerSim.z;
    const sin = Math.sin(playerSim.heading),
      cos = Math.cos(playerSim.heading);
    damage.dent(dx * cos - dz * sin, dx * sin + dz * cos, loss);
  }

  function stepSub(
    dt: number,
    drive: boolean,
    rawThrottle: number,
    rawSteer: number,
    ground: { readonly grip: number; readonly top: number },
    world: CollisionWorld,
  ): void {
    const throttle = clamp(rawThrottle, -1, 1);
    const steer = clamp(rawSteer, -1, 1);

    // 1. Update player car
    player.prevX = player.sim.x;
    player.prevZ = player.sim.z;
    const playerControls = drive
      ? { throttle, steer, handbrake: false, boost: false }
      : { throttle: 0, steer: 0, handbrake: true, boost: false };

    if (dynamics) {
      surfaceGrip = ground.grip;
      dynamics.tick(player.sim, throttle, steer, !drive, sample);
      player.steerAngle = dynamics.steering;
      player.sim.spin = Math.max(0, player.sim.spin - dt);
    } else if (!drive && vehicleSpeed(player.sim) < 0.08) {
      player.sim.vx = 0;
      player.sim.vz = 0;
      player.sim.yawRate = 0;
    } else {
      stepVehicle(player.sim, playerControls, player.spec, dt, undefined, ground);
    }
    const targetPlayerSteer = drive ? -steer * 0.5 : 0;
    if (!dynamics) player.steerAngle += (targetPlayerSteer - player.steerAngle) * Math.min(1, dt * 10);

    // 2. Update autonomous loop traffic with context steering & headway spacing
    for (let i = 1; i < vehicles.length; i++) {
      const car = vehicles[i];
      const lane = car.lane;
      if (!lane) continue;

      car.prevX = car.sim.x;
      car.prevZ = car.sim.z;

      // Closest point on the lane polyline (not the nearest waypoint), so the pursuit target is always ahead.
      const proj = projectLane(lane, car.sim.x, car.sim.z, laneProj);
      car.laneS = proj.s;

      const fx = Math.sin(car.sim.heading);
      const fz = Math.cos(car.sim.heading);
      const lx = Math.cos(car.sim.heading);
      const lz = -Math.sin(car.sim.heading);
      const curFwd = forwardSpeed(car.sim);

      let headwayFactor = 1.0;
      let mustStop = false;
      let parkedPlayerAhead = false;
      let oncomingNear = false;
      const headwayHalfWidth = car.passing ? PASS_HALF_WIDTH : HEADWAY_HALF_WIDTH;

      for (let j = 0; j < vehicles.length; j++) {
        if (i === j) continue;
        const other = vehicles[j];
        const dx = other.sim.x - car.sim.x;
        const dz = other.sim.z - car.sim.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 22 * 22) continue;

        const along = dx * fx + dz * fz;
        const side = dx * lx + dz * lz;
        const otherSpeed = vehicleSpeed(other.sim);
        const otherHeadingDiff = Math.abs(wrapVehicleAngle(other.sim.heading - car.sim.heading));

        if (
          other.isPlayer &&
          otherSpeed < PARKED_SPEED &&
          along > -PASS_TAIL &&
          along < PASS_TRIGGER_DIST &&
          Math.abs(side) < PASS_BLOCK_SIDE
        ) {
          parkedPlayerAhead = true;
        } else if (
          along > -2 &&
          along < PASS_ONCOMING_DIST &&
          Math.abs(side) < 3.6 &&
          otherSpeed > PARKED_SPEED &&
          otherHeadingDiff > Math.PI * 0.6
        ) {
          oncomingNear = true;
        }

        if (along > 0 && along < HEADWAY_SLOW_DIST && Math.abs(side) < headwayHalfWidth) {
          const sameWayOrParked = otherHeadingDiff < Math.PI * 0.45 || otherSpeed < PARKED_SPEED;
          if (sameWayOrParked) {
            if (along <= HEADWAY_STOP_DIST) {
              mustStop = true;
              headwayFactor = 0;
            } else {
              const t = (along - HEADWAY_STOP_DIST) / (HEADWAY_SLOW_DIST - HEADWAY_STOP_DIST);
              headwayFactor = Math.min(headwayFactor, clamp(t, 0, 1));
            }
          }
        }
      }

      // Pass a parked player only when the oncoming lane is clear; otherwise queue behind it.
      if (parkedPlayerAhead) {
        if (!car.passing && !oncomingNear) car.passing = true;
      } else {
        car.passing = false;
      }
      const wantOffset = car.passing ? PASS_OFFSET : 0;
      car.laneOffset += clamp(wantOffset - car.laneOffset, -PASS_RATE * dt, PASS_RATE * dt);

      // Pure pursuit toward a point ahead on the lane (shifted toward the centerline while passing).
      const lookahead = clamp(
        LOOKAHEAD_MIN + LOOKAHEAD_PER_SPEED * Math.max(0, curFwd),
        LOOKAHEAD_MIN,
        LOOKAHEAD_MAX,
      );
      sampleLane(lane, proj.s + lookahead, targetPose);
      let targetX = targetPose.x;
      let targetZ = targetPose.z;
      if (car.laneOffset > 1e-3) {
        towardCenterline(targetX, targetZ, normalScratch);
        targetX += normalScratch.x * car.laneOffset;
        targetZ += normalScratch.z * car.laneOffset;
      }
      const goalRel = wrapVehicleAngle(Math.atan2(targetX - car.sim.x, targetZ - car.sim.z) - car.sim.heading);
      // stepVehicle: positive steer decreases heading, so steer against the heading error.
      let carSteer = clamp(-goalRel * STEER_GAIN, -1, 1);
      let carHandbrake = false;

      // Slow for upcoming rounded corners.
      sampleLane(lane, proj.s + 1, aheadNear);
      sampleLane(lane, proj.s + 12, aheadFar);
      const turn = Math.abs(wrapVehicleAngle(aheadFar.heading - aheadNear.heading));
      const cornerCap = car.targetSpeed + (CORNER_SPEED - car.targetSpeed) * clamp(turn / 0.8, 0, 1);

      let carThrottle: number;
      if (mustStop) {
        carThrottle = curFwd > 0.35 ? -0.9 : 0;
        carHandbrake = true;
        carSteer = 0;
      } else {
        const speedCap = Math.min(cornerCap, car.targetSpeed * headwayFactor);
        carThrottle = clamp((speedCap - curFwd) * 0.6, -0.9, 0.75);
      }

      stepVehicle(
        car.sim,
        { throttle: carThrottle, steer: carSteer, handbrake: carHandbrake, boost: false },
        car.spec,
        dt,
        undefined,
        ground,
      );

      const targetSteer = -carSteer * 0.45;
      car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * 10);
    }

    // 3. Static world collisions & land-bounds clamping
    for (let i = 0; i < vehicles.length; i++) {
      const car = vehicles[i];
      prevPosScratch.x = car.prevX;
      prevPosScratch.z = car.prevZ;
      const staticImpact = collideVehicleStatic(
        car.sim,
        world,
        dynamics && i === 0 ? hitPoint : undefined,
        prevPosScratch,
        VEHICLE_SOLIDS,
      );
      if (staticImpact > 1.5) {
        if (dynamics && i === 0) dentOnImpact(staticImpact);
        car.motion.impact(car.sim, car.prevX, car.prevZ, staticImpact);
      }
      clampToLandBounds(car.sim);
    }

    // 4. Vehicle-to-vehicle full collision resolution (prevents overlapping/stacking)
    for (let i = 0; i < vehicles.length; i++) {
      for (let j = i + 1; j < vehicles.length; j++) {
        const a = vehicles[i];
        const b = vehicles[j];
        const impact = collideVehiclesFully(
          a.sim,
          b.sim,
          dynamics && i === 0 ? hitPoint : undefined,
          a.spec.mass,
          b.spec.mass,
          3,
        );
        if (impact > 1.2) {
          if (dynamics && i === 0) dentOnImpact(impact);
          a.motion.impact(a.sim, b.sim.x, b.sim.z, impact);
          b.motion.impact(b.sim, a.sim.x, a.sim.z, impact);
        }
      }
    }

    // Keep vehicles inside land bounds after pairwise separation
    for (let i = 0; i < vehicles.length; i++) {
      clampToLandBounds(vehicles[i].sim);
    }

    // 5. Autonomous cars never leave their lane corridor (the player is free to leave the road)
    for (let i = 1; i < vehicles.length; i++) {
      confineToLane(vehicles[i]);
    }
  }

  let disposed = false;
  let daylight = 1;
  let cabin: ReturnType<typeof createCockpit> | undefined;
  function syncCabin() {
    if (cabin?.root.visible)
      cabin.update(
        playerVisual.bodyTilt,
        player.steerAngle,
        forwardSpeed(playerSim),
        playerSim.x,
        playerSim.z,
        playerSim.heading,
      );
  }

  return {
    setDynamics(enabled: boolean) {
      if (disposed || !!dynamics === enabled) return;
      accumulator = 0;
      player.motion.reset(playerSim);
      if (enabled) {
        dynamics = new WheelDynamics();
        course ??= handlingCourse(scene);
        course.course.visible = true;
      } else {
        dynamics = undefined;
        if (course) course.course.visible = false;
        damage.repair();
        for (const w of playerVisual.wheels) w.position.y = playerVisual.wheelRadius;
      }
    },
    get dynamics() {
      if (!dynamics) return null;
      const { loads, grip, pitch, roll, lift } = dynamics;
      return {
        speed: forwardSpeed(playerSim),
        damage: damage.damage,
        loads: { ...loads },
        grip: { ...grip },
        pitch,
        roll,
        lift,
      };
    },
    repair() {
      damage.repair();
    },
    setCockpit(enabled: boolean): void {
      if (disposed || enabled === (cabin?.root.visible ?? false)) return;
      if (!cabin) {
        cabin = createCockpit(phone);
        playerVisual.root.add(cabin.root);
      }
      playerVisual.bodyTilt.visible = !enabled;
      for (const wheel of playerVisual.wheels) wheel.visible = !enabled;
      cabin.root.visible = enabled;
      syncCabin();
    },
    cockpitCamera(camera: T.PerspectiveCamera): void {
      if (!disposed && cabin?.root.visible) cabin.pose(camera);
    },
    isolatePlayer(enabled: boolean): void {
      for (let i = 1; i < vehicles.length; i++) vehicles[i].visual.root.visible = !enabled;
    },
    setDaylight(day: number): void {
      if (disposed || !Number.isFinite(day)) return;
      daylight = T.MathUtils.clamp(day, 0, 1);
      for (const { visual } of vehicles) setLamps(visual, daylight);
    },
    get x(): number {
      return player.sim.x;
    },
    get z(): number {
      return player.sim.z;
    },
    get yaw(): number {
      return headingToYaw(player.sim.heading);
    },
    get speed(): number {
      return forwardSpeed(player.sim);
    },
    update(dt: number, drive: boolean, throttle: number, steer: number, wet: number, world: CollisionWorld): void {
      if (disposed || !Number.isFinite(dt) || dt <= 0) return;
      const safeDt = Math.min(dt, MAX_DT);
      const ground = computeWetRoadGround(wet);
      if (dynamics) {
        accumulator += safeDt;
        while (accumulator + 1e-10 >= WheelDynamics.dt) {
          stepSub(WheelDynamics.dt, drive, throttle, steer, ground, world);
          accumulator -= WheelDynamics.dt;
        }
      } else {
        const steps = Math.max(1, Math.ceil(safeDt / MAX_SUBSTEP));
        const subDt = safeDt / steps;
        for (let s = 0; s < steps; s++) stepSub(subDt, drive, throttle, steer, ground, world);
      }
      const playerBraking = drive && throttle < -0.1 && forwardSpeed(player.sim) > 0.5;
      syncVisualTransform(player, safeDt, playerBraking, daylight);
      if (dynamics) {
        const body = playerVisual.bodyTilt;
        body.rotation.x = dynamics.pitch;
        body.rotation.z = dynamics.roll;
        body.position.y = dynamics.lift;
        const { fr, fl, rr, rl } = dynamics.road;
        playerVisual.wheels[0].position.y = playerVisual.wheelRadius + fr;
        playerVisual.wheels[1].position.y = playerVisual.wheelRadius + fl;
        playerVisual.wheels[2].position.y = playerVisual.wheelRadius + rr;
        playerVisual.wheels[3].position.y = playerVisual.wheelRadius + rl;
      }
      syncCabin();
      for (let i = 1; i < vehicles.length; i++) {
        const car = vehicles[i];
        const braking = forwardSpeed(car.sim) < 0.8;
        syncVisualTransform(car, safeDt, braking, daylight);
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      course?.dispose();
      cabin?.dispose();
      rootGroup.removeFromParent();
      for (let i = 0; i < ownedGeometries.length; i++) {
        ownedGeometries[i].dispose();
      }
      for (let i = 0; i < ownedMaterials.length; i++) {
        ownedMaterials[i].dispose();
      }
      ownedGeometries.length = 0;
      ownedMaterials.length = 0;
    },
  };
}
