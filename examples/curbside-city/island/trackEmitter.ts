/**
 * Read-only, zero-steady-allocation track stamper for Curbside (`feat/curbside-tracks`).
 *
 * Reads positions/yaws of the player (driving or on foot), nearby traffic, police vehicles & officers,
 * nearby pedestrians, and boats pulled ashore (`depth < 0.55 m`), and queues stamps into `ReactingGround`.
 * NEVER mutates handling, physics, or simulation state!
 *
 * Job 94 mends:
 * - Zero string keys (`${v.key}:${i}`), zero tuple arrays (`[wx, wz]`), zero per-vehicle `offs` arrays,
 *   zero per-stamp objects — numeric slot IDs backed by reusable record pools.
 * - Accumulates slow movement below 13 km/h: stored wheel/hull position only advances when a segment was
 *   actually stamped (`dist >= MIN_SEG`) or jumped past `MAX_SEG`.
 * - Forgets `playerCar` while on foot (and on vehicle swap) and `playerFoot` while driving so swapping
 *   cars or entering/exiting never draws streaks across the street.
 */
import type { GroundStamp, ReactingGround } from '../../../src/webgpu/terrain/reactingGround';

export interface TrackActorPose {
  /** Stable numeric slot ID (unique per actor kind: caller uses disjoint ranges or kind prefix via `slot`). */
  slot: number;
  x: number;
  z: number;
  yaw: number;
  halfWidth?: number;
  wheelBase?: number;
  wheels?: 2 | 4;
  slip?: number;
  width?: number;
  depth?: number;
  /** Optional vehicle instance/archetype tag so swapping vehicles at the player slot resets wheels. */
  tag?: number;
}

export interface TrackFootPose {
  slot: number;
  x: number;
  z: number;
  stepDist?: number;
  width?: number;
  depth?: number;
}

export interface TrackHullPose {
  slot: number;
  x: number;
  z: number;
  yaw: number;
  /** Positive water depth at boat position; keel drags only when grounded/beached (`depth < 0.55`). */
  depth: number;
  halfBeam: number;
}

export interface CurbsideTrackSnapshot {
  focusX: number;
  focusZ: number;
  wetness: number;
  snowRate: number;
  playerCar?: TrackActorPose | null;
  playerFoot?: TrackFootPose | null;
  policeCars?: readonly TrackActorPose[];
  policeCount?: number;
  beachedBoats?: readonly TrackHullPose[];
  boatCount?: number;
  trafficCars?: readonly TrackActorPose[];
  trafficCount?: number;
  officers?: readonly TrackFootPose[];
  officerCount?: number;
  peds?: readonly TrackFootPose[];
  pedCount?: number;
}

export interface CurbsideTrackEmitter {
  step(dt: number, rg: ReactingGround, snap: CurbsideTrackSnapshot): number;
  reset(): void;
  forgetPlayerCar(): void;
  forgetPlayerFoot(): void;
}

const MAX_VEHICLE_DIST2 = 30 * 30;
const MAX_FOOT_DIST2 = 26 * 26;
const MIN_SEG = 0.06;
const MAX_SEG = 5.5;
const MIN_FOOT_STEP = 0.02;
const MAX_FOOT_JUMP = 4.0;

/** Numeric slot ranges so caller pools never collide inside the emitter maps. */
export const TRACK_SLOT_PLAYER_CAR = 0;
export const TRACK_SLOT_PLAYER_FOOT = 0;
export const TRACK_SLOT_POLICE_BASE = 1000;
export const TRACK_SLOT_TRAFFIC_BASE = 2000;
export const TRACK_SLOT_OFFICER_BASE = 1000;
export const TRACK_SLOT_PED_BASE = 2000;
export const TRACK_SLOT_BOAT_BASE = 1;

interface VehicleSlotState {
  wx: Float64Array;
  wz: Float64Array;
  has: Uint8Array;
  phase: number;
  tag: number;
  /** The step it was last seen in: one that was away or in the air starts a new track. */
  seen: number;
}

interface FootSlotState {
  x: number;
  z: number;
  dist: number;
  side: number;
  has: boolean;
}

interface HullSlotState {
  x: number;
  z: number;
  has: boolean;
}

export function createCurbsideTrackEmitter(): CurbsideTrackEmitter {
  const vehicles = new Map<number, VehicleSlotState>();
  const feet = new Map<number, FootSlotState>();
  const hulls = new Map<number, HullSlotState>();
  let stepNo = 0;
  const scratchStamp: GroundStamp = {
    shape: 'tire', ax: 0, az: 0, bx: 0, bz: 0, width: 0.16, depth: 1, rim: 0.95, expose: 0.85, phase: 0, slip: 0, wet: 0,
  };

  const getVehicleState = (slot: number, tag: number): VehicleSlotState => {
    let st = vehicles.get(slot);
    if (!st) {
      st = { wx: new Float64Array(4), wz: new Float64Array(4), has: new Uint8Array(4), phase: 0, tag, seen: stepNo };
      vehicles.set(slot, st);
    } else if (st.tag !== tag) {
      st.has[0] = 0; st.has[1] = 0; st.has[2] = 0; st.has[3] = 0;
      st.phase = 0;
      st.tag = tag;
    }
    return st;
  };

  const forgetVehicle = (slot: number): void => {
    const st = vehicles.get(slot);
    if (st) {
      st.has[0] = 0; st.has[1] = 0; st.has[2] = 0; st.has[3] = 0;
    }
  };

  const forgetFoot = (slot: number): void => {
    const st = feet.get(slot);
    if (st) {
      st.has = false;
      st.dist = 0;
    }
  };

  const stampOneWheel = (
    rg: ReactingGround,
    st: VehicleSlotState,
    idx: number,
    wx: number,
    wz: number,
    w: number,
    dMax: number,
    slip: number,
  ): number => {
    if (!st.has[idx]) {
      st.wx[idx] = wx;
      st.wz[idx] = wz;
      st.has[idx] = 1;
      return 0;
    }
    const px = st.wx[idx], pz = st.wz[idx];
    const dx = wx - px, dz = wz - pz;
    const dist = Math.hypot(dx, dz);
    if (dist < MIN_SEG) {
      // Keep stored anchor until cumulative motion reaches MIN_SEG (fixes missing tracks below 13 km/h!).
      return 0;
    }
    st.wx[idx] = wx;
    st.wz[idx] = wz;
    if (dist >= MAX_SEG) return 0;
    if (idx === 0) st.phase += dist * 0.25;
    scratchStamp.shape = 'tire';
    scratchStamp.ax = px;
    scratchStamp.az = pz;
    scratchStamp.bx = wx;
    scratchStamp.bz = wz;
    scratchStamp.width = w;
    scratchStamp.depth = dMax;
    scratchStamp.rim = 0.95;
    scratchStamp.expose = 0.85;
    scratchStamp.phase = st.phase;
    scratchStamp.slip = slip;
    scratchStamp.wet = 0;
    rg.stamp(scratchStamp);
    return 1;
  };

  const stampVehicle = (rg: ReactingGround, focusX: number, focusZ: number, v: TrackActorPose): number => {
    const dxF = v.x - focusX, dzF = v.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_VEHICLE_DIST2) {
      forgetVehicle(v.slot);
      return 0;
    }
    const hw = v.halfWidth ?? 0.86;
    const wb = v.wheelBase ?? 1.32;
    const w = v.width ?? 0.17;
    const dMax = v.depth ?? 1.0;
    const slip = v.slip ?? 0;
    const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
    const st = getVehicleState(v.slot, v.tag ?? 0);
    if (st.seen !== stepNo - 1) st.has.fill(0);
    st.seen = stepNo;
    if (v.wheels === 2) {
      const wb2 = wb * 0.72;
      return stampOneWheel(rg, st, 0, v.x + wb2 * sy, v.z + wb2 * cy, w, dMax, slip)
        + stampOneWheel(rg, st, 1, v.x - wb2 * sy, v.z - wb2 * cy, w, dMax, slip);
    }
    return stampOneWheel(rg, st, 0, v.x - hw * cy + wb * sy, v.z + hw * sy + wb * cy, w, dMax, slip)
      + stampOneWheel(rg, st, 1, v.x + hw * cy + wb * sy, v.z - hw * sy + wb * cy, w, dMax, slip)
      + stampOneWheel(rg, st, 2, v.x - hw * cy - wb * sy, v.z + hw * sy - wb * cy, w, dMax, slip)
      + stampOneWheel(rg, st, 3, v.x + hw * cy - wb * sy, v.z - hw * sy - wb * cy, w, dMax, slip);
  };

  const stampFoot = (rg: ReactingGround, focusX: number, focusZ: number, f: TrackFootPose): number => {
    const dxF = f.x - focusX, dzF = f.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_FOOT_DIST2) {
      forgetFoot(f.slot);
      return 0;
    }
    let st = feet.get(f.slot);
    if (!st) {
      st = { x: f.x, z: f.z, dist: 0, side: 1, has: true };
      feet.set(f.slot, st);
      return 0;
    }
    if (!st.has) {
      st.x = f.x; st.z = f.z; st.dist = 0; st.has = true;
      return 0;
    }
    const dx = f.x - st.x, dz = f.z - st.z;
    const d = Math.hypot(dx, dz);
    if (d <= MIN_FOOT_STEP) return 0;
    if (d >= MAX_FOOT_JUMP) {
      st.x = f.x; st.z = f.z; st.dist = 0;
      return 0;
    }
    st.dist += d;
    st.x = f.x;
    st.z = f.z;
    const stride = f.stepDist ?? 0.56;
    if (st.dist < stride) return 0;
    st.dist = 0;
    st.side = -st.side;
    const invD = 1 / d;
    const fx = f.x - dz * invD * 0.14 * st.side;
    const fz = f.z + dx * invD * 0.14 * st.side;
    scratchStamp.shape = 'foot';
    scratchStamp.ax = fx;
    scratchStamp.az = fz;
    scratchStamp.bx = fx + dx * invD * 0.13;
    scratchStamp.bz = fz + dz * invD * 0.13;
    scratchStamp.width = f.width ?? 0.13;
    scratchStamp.depth = f.depth ?? 1.0;
    scratchStamp.rim = 1.0;
    scratchStamp.expose = 0.9;
    scratchStamp.phase = st.side;
    scratchStamp.slip = 0;
    scratchStamp.wet = 0;
    rg.stamp(scratchStamp);
    return 1;
  };

  const stampHull = (rg: ReactingGround, focusX: number, focusZ: number, h: TrackHullPose): number => {
    if (h.depth > 0.55) {
      const st = hulls.get(h.slot);
      if (st) st.has = false;
      return 0;
    }
    const dxF = h.x - focusX, dzF = h.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_VEHICLE_DIST2) {
      const st = hulls.get(h.slot);
      if (st) st.has = false;
      return 0;
    }
    let st = hulls.get(h.slot);
    if (!st) {
      st = { x: h.x, z: h.z, has: true };
      hulls.set(h.slot, st);
      return 0;
    }
    if (!st.has) {
      st.x = h.x; st.z = h.z; st.has = true;
      return 0;
    }
    const px = st.x, pz = st.z;
    const dist = Math.hypot(h.x - px, h.z - pz);
    if (dist < MIN_SEG) return 0; // Accumulate slow keel drag instead of dropping it!
    st.x = h.x;
    st.z = h.z;
    if (dist >= MAX_SEG) return 0;
    scratchStamp.shape = 'hull';
    scratchStamp.ax = px;
    scratchStamp.az = pz;
    scratchStamp.bx = h.x;
    scratchStamp.bz = h.z;
    scratchStamp.width = Math.max(0.32, h.halfBeam * 0.65);
    scratchStamp.depth = 1.0;
    scratchStamp.rim = 1.1;
    scratchStamp.expose = 0.85;
    scratchStamp.phase = 0;
    scratchStamp.slip = 0;
    scratchStamp.wet = 0.6;
    rg.stamp(scratchStamp);
    return 1;
  };

  const envScratch = { wetness: 0, snowRate: 0, waveFrontZ: 9999, waveActive: false };

  return {
    reset() {
      vehicles.clear();
      feet.clear();
      hulls.clear();
    },
    forgetPlayerCar() {
      forgetVehicle(TRACK_SLOT_PLAYER_CAR);
    },
    forgetPlayerFoot() {
      forgetFoot(TRACK_SLOT_PLAYER_FOOT);
    },
    step(dt, rg, snap) {
      let count = 0;
      stepNo++;
      if (snap.playerCar) count += stampVehicle(rg, snap.focusX, snap.focusZ, snap.playerCar);
      else forgetVehicle(TRACK_SLOT_PLAYER_CAR);
      if (snap.playerFoot) count += stampFoot(rg, snap.focusX, snap.focusZ, snap.playerFoot);
      else forgetFoot(TRACK_SLOT_PLAYER_FOOT);

      if (snap.policeCars) {
        const n = snap.policeCount ?? snap.policeCars.length;
        for (let i = 0; i < n; i++) count += stampVehicle(rg, snap.focusX, snap.focusZ, snap.policeCars[i]);
      }
      if (snap.beachedBoats) {
        const n = snap.boatCount ?? snap.beachedBoats.length;
        for (let i = 0; i < n; i++) count += stampHull(rg, snap.focusX, snap.focusZ, snap.beachedBoats[i]);
      }
      if (snap.trafficCars) {
        const n = snap.trafficCount ?? snap.trafficCars.length;
        for (let i = 0; i < n; i++) count += stampVehicle(rg, snap.focusX, snap.focusZ, snap.trafficCars[i]);
      }
      if (snap.officers) {
        const n = snap.officerCount ?? snap.officers.length;
        for (let i = 0; i < n; i++) count += stampFoot(rg, snap.focusX, snap.focusZ, snap.officers[i]);
      }
      if (snap.peds) {
        const n = snap.pedCount ?? snap.peds.length;
        for (let i = 0; i < n; i++) count += stampFoot(rg, snap.focusX, snap.focusZ, snap.peds[i]);
      }

      envScratch.wetness = snap.wetness;
      envScratch.snowRate = snap.snowRate;
      envScratch.waveFrontZ = 9999;
      envScratch.waveActive = false;
      rg.update(dt, snap.focusX, snap.focusZ, envScratch);
      return count;
    },
  };
}
