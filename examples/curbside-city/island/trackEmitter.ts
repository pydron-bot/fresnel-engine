/**
 * Read-only track stamper for Curbside (`feat/curbside-tracks`).
 *
 * Reads positions/yaws of the player (driving or on foot), nearby traffic, police vehicles & officers,
 * nearby pedestrians, and boats pulled ashore (`depth < 0.55 m`), and queues stamps into `ReactingGround`.
 * NEVER mutates handling, physics, or simulation state!
 */
import type { GroundStamp, ReactingGround } from '../../../src/webgpu/terrain/reactingGround';

export interface TrackActorPose {
  key: string;
  x: number;
  z: number;
  yaw: number;
  halfWidth?: number;
  wheelBase?: number;
  wheels?: 2 | 4;
  slip?: number;
  width?: number;
  depth?: number;
}

export interface TrackFootPose {
  key: string;
  x: number;
  z: number;
  stepDist?: number;
  width?: number;
  depth?: number;
}

export interface TrackHullPose {
  key: string;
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
  beachedBoats?: readonly TrackHullPose[];
  trafficCars?: readonly TrackActorPose[];
  officers?: readonly TrackFootPose[];
  peds?: readonly TrackFootPose[];
}

export interface CurbsideTrackEmitter {
  step(dt: number, rg: ReactingGround, snap: CurbsideTrackSnapshot): number;
  reset(): void;
}

const MAX_VEHICLE_DIST2 = 30 * 30;
const MAX_FOOT_DIST2 = 26 * 26;
const MIN_SEG = 0.06;
const MAX_SEG = 5.5;

export function createCurbsideTrackEmitter(): CurbsideTrackEmitter {
  const prevWheels = new Map<string, [number, number]>();
  const prevFeet = new Map<string, { x: number; z: number; dist: number; side: number }>();
  const prevHulls = new Map<string, [number, number]>();
  const rolled = new Map<string, number>();

  const stampVehicle = (rg: ReactingGround, focusX: number, focusZ: number, v: TrackActorPose): number => {
    const dxF = v.x - focusX, dzF = v.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_VEHICLE_DIST2) return 0;
    const hw = v.halfWidth ?? 0.86;
    const wb = v.wheelBase ?? 1.32;
    const w = v.width ?? 0.17;
    const dMax = v.depth ?? 1.0;
    const slip = v.slip ?? 0;
    const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
    const offs: [number, number][] = v.wheels === 2
      ? [[0, wb * 0.72], [0, -wb * 0.72]]
      : [[-hw, wb], [hw, wb], [-hw, -wb], [hw, -wb]];
    let phase = rolled.get(v.key) ?? 0;
    let added = 0;
    for (let i = 0; i < offs.length; i++) {
      const [ox, oz] = offs[i];
      const wx = v.x + ox * cy + oz * sy;
      const wz = v.z - ox * sy + oz * cy;
      const k = `${v.key}:${i}`;
      const prev = prevWheels.get(k);
      if (prev) {
        const dist = Math.hypot(wx - prev[0], wz - prev[1]);
        if (dist > MIN_SEG && dist < MAX_SEG) {
          if (i === 0) phase += dist * 0.25;
          const s: GroundStamp = {
            shape: 'tire', ax: prev[0], az: prev[1], bx: wx, bz: wz,
            width: w, depth: dMax, rim: 0.95, expose: 0.85, phase, slip,
          };
          rg.stamp(s);
          added++;
        }
      }
      prevWheels.set(k, [wx, wz]);
    }
    rolled.set(v.key, phase);
    return added;
  };

  const stampFoot = (rg: ReactingGround, focusX: number, focusZ: number, f: TrackFootPose): number => {
    const dxF = f.x - focusX, dzF = f.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_FOOT_DIST2) return 0;
    let st = prevFeet.get(f.key);
    if (!st) {
      prevFeet.set(f.key, { x: f.x, z: f.z, dist: 0, side: 1 });
      return 0;
    }
    const dx = f.x - st.x, dz = f.z - st.z;
    const d = Math.hypot(dx, dz);
    if (d <= 0.02) return 0;
    if (d >= 4.0) {
      st.x = f.x; st.z = f.z; st.dist = 0;
      return 0;
    }
    st.dist += d;
    st.x = f.x; st.z = f.z;
    const stride = f.stepDist ?? 0.56;
    if (st.dist < stride) return 0;
    st.dist = 0;
    st.side = -st.side;
    const nx = -dz / d, nz = dx / d;
    const fx = f.x + nx * 0.14 * st.side;
    const fz = f.z + nz * 0.14 * st.side;
    rg.stamp({
      shape: 'foot', ax: fx, az: fz, bx: fx + (dx / d) * 0.13, bz: fz + (dz / d) * 0.13,
      width: f.width ?? 0.13, depth: f.depth ?? 1.0, rim: 1.0, expose: 0.9, phase: st.side,
    });
    return 1;
  };

  const stampHull = (rg: ReactingGround, focusX: number, focusZ: number, h: TrackHullPose): number => {
    if (h.depth > 0.55) {
      prevHulls.delete(h.key);
      return 0;
    }
    const dxF = h.x - focusX, dzF = h.z - focusZ;
    if (dxF * dxF + dzF * dzF > MAX_VEHICLE_DIST2) return 0;
    const prev = prevHulls.get(h.key);
    prevHulls.set(h.key, [h.x, h.z]);
    if (!prev) return 0;
    const dist = Math.hypot(h.x - prev[0], h.z - prev[1]);
    if (dist <= MIN_SEG || dist >= MAX_SEG) return 0;
    rg.stamp({
      shape: 'hull', ax: prev[0], az: prev[1], bx: h.x, bz: h.z,
      width: Math.max(0.32, h.halfBeam * 0.65), depth: 1.0, rim: 1.1, expose: 0.85, wet: 0.6,
    });
    return 1;
  };

  return {
    reset() {
      prevWheels.clear();
      prevFeet.clear();
      prevHulls.clear();
      rolled.clear();
    },
    step(dt, rg, snap) {
      let count = 0;
      // Priority order: player -> police -> beached boats -> traffic -> officers -> pedestrians.
      if (snap.playerCar) count += stampVehicle(rg, snap.focusX, snap.focusZ, snap.playerCar);
      if (snap.playerFoot) count += stampFoot(rg, snap.focusX, snap.focusZ, snap.playerFoot);
      if (snap.policeCars) for (const p of snap.policeCars) count += stampVehicle(rg, snap.focusX, snap.focusZ, p);
      if (snap.beachedBoats) for (const b of snap.beachedBoats) count += stampHull(rg, snap.focusX, snap.focusZ, b);
      if (snap.trafficCars) for (const t of snap.trafficCars) count += stampVehicle(rg, snap.focusX, snap.focusZ, t);
      if (snap.officers) for (const o of snap.officers) count += stampFoot(rg, snap.focusX, snap.focusZ, o);
      if (snap.peds) for (const p of snap.peds) count += stampFoot(rg, snap.focusX, snap.focusZ, p);

      rg.update(dt, snap.focusX, snap.focusZ, {
        wetness: snap.wetness,
        snowRate: snap.snowRate,
        waveFrontZ: 9999,
        waveActive: false,
      });
      return count;
    },
  };
}
