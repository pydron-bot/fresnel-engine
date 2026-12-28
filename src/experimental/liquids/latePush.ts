import type { FloaterBody, LiquidMaterialPreset, LiquidTierBudget } from './types';
import { PUSH_ONE } from './wgslSolver';

/**
 * What the liquid did to an object in one tick, and how the object moved then. The graphics chip answers one or more
 * ticks later. Liquid is counted in full cells, not in particles: a tier with ten times the particles has ten times
 * lighter ones, and an object must not feel ten times the push.
 */
export interface LatePush {
  /** Full cells times the speed (m/s) that they gave the object. */
  fx: number; fy: number; fz: number;
  /**
   * The full cells behind that push: how much less it is for each m/s that the object moves by itself. A slanted
   * surface turns a move to the side into a push upwards (`gxy`), so this is a whole symmetric matrix.
   */
  gx: number; gy: number; gz: number; gxy: number; gxz: number; gyz: number;
  /** How much of the shell around the object is wet, 0 to 1. */
  wet: number;
  y: number;
  vx: number; vy: number; vz: number;
}

export const NO_PUSH: LatePush = { fx: 0, fy: 0, fz: 0, gx: 0, gy: 0, gz: 0, gxy: 0, gxz: 0, gyz: 0, wet: 0, y: 0, vx: 0, vy: 0, vz: 0 };

/** One object's sums from the solver (`PUSH_INTS`), with the object as it was then. */
export function liquidPush(sums: ArrayLike<number>, then: { y: number; vx: number; vy: number; vz: number }): LatePush {
  const at = (i: number) => sums[i] / PUSH_ONE;
  return {
    fx: at(0), fy: at(1), fz: at(2), gx: at(4), gy: at(5), gz: at(6), gxy: at(8), gxz: at(9), gyz: at(10),
    wet: sums[7] > 0 ? sums[3] / sums[7] : 0,
    y: then.y, vx: then.vx, vy: then.vy, vz: then.vz,
  };
}

/** Particles in a cell full of liquid at rest, which fills about a third of the tank. */
export const particlesPerCell = ({ nx, ny, nz, gpuParticles }: LiquidTierBudget): number => (3 * gpuParticles) / (nx * ny * nz);

/**
 * The share of a ball under water now: it has gone up or down since the answer was asked for. The wet share of its
 * surface is its depth over its height. At most twice as deep as then: a jet of sand or a splash wets a falling object
 * too, and there is no more liquid farther down.
 */
export function sunkNow(p: LatePush, y: number, radius: number): number {
  if (p.wet <= 0) return 0;
  const deep = Math.max(0, Math.min(1, 2 * p.wet, p.wet + (p.y - y) / (2 * radius)));
  return deep * deep * (3 - 2 * deep);
}

/**
 * One tick of an object in the liquid; `cell` is the volume of a grid cell (m³). It floats as deep as its density says
 * and takes from the liquid the momentum that the liquid gave it. The push belongs to the speed that the object had
 * when it was asked for. Used as it is, some ticks late, it drives a light object up and down for ever. So the part
 * that answers the object's own speed is taken off and put back for the speed it has now: however late, the new speed
 * lies between the object's and the liquid's.
 */
export function moveFloater(b: FloaterBody, p: LatePush, mat: LiquidMaterialPreset, tiltX: number, tiltZ: number, cell: number, dt: number): void {
  const g = 9.81;
  const heavier = mat.density / b.density;
  const share = (heavier * cell) / ((4 / 3) * Math.PI * b.radius ** 3); // one full cell's mass over the object's
  const sub = sunkNow(p, b.y, b.radius);
  const { vx, vy, vz } = p;
  const x = b.vx + Math.sin(tiltX) * g * dt + share * (p.fx + p.gx * vx + p.gxy * vy + p.gxz * vz);
  const y = b.vy + (sub * heavier - Math.cos(Math.max(Math.abs(tiltX), Math.abs(tiltZ)))) * g * dt + share * (p.fy + p.gxy * vx + p.gy * vy + p.gyz * vz);
  const z = b.vz + Math.sin(tiltZ) * g * dt + share * (p.fz + p.gxz * vx + p.gyz * vy + p.gz * vz);
  // Solve (1 + share * grip) * speed = (x, y, z), a symmetric matrix that always has an answer.
  const A = 1 + share * p.gx, B = 1 + share * p.gy, C = 1 + share * p.gz, d = share * p.gxy, e = share * p.gxz, f = share * p.gyz;
  const i = B * C - f * f, j = e * f - d * C, k = d * f - e * B, whole = A * i + d * j + e * k;
  b.vx = (i * x + j * y + k * z) / whole;
  b.vy = (j * x + (A * C - e * e) * y + (d * e - A * f) * z) / whole;
  b.vz = (k * x + (d * e - A * f) * y + (A * B - d * d) * z) / whole;
  const drag = Math.exp(-dt * (0.28 + sub * (2.6 + mat.viscosity * 6)));
  b.vx *= drag; b.vy *= drag; b.vz *= drag;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  b.vrx += b.vz * dt * 1.6; b.vrz -= b.vx * dt * 1.6;
  b.vrx *= drag; b.vrz *= drag;
  b.rx = Math.max(-0.45, Math.min(0.45, b.rx * 0.96 + b.vrx * dt));
  b.rz = Math.max(-0.45, Math.min(0.45, b.rz * 0.96 + b.vrz * dt));
}
