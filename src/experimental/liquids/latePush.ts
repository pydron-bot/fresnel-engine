import type { FloaterBody, LiquidMaterialPreset } from './types';

/** What the liquid did to an object, and where the object was then. The graphics chip answers one or more ticks later. */
export interface LatePush {
  fx: number; fy: number; fz: number;
  /** Mass of the liquid around the object. */
  around: number;
  y: number;
  vx: number; vy: number; vz: number;
}

/** From the solver's push to an acceleration times the object's mass. */
const PUSH = 0.14;
/** How strongly the liquid's push answers the object's own speed, per mass around it: the solver's 0.88 and 0.28, a third for each axis. */
const GRIP = (0.88 * 0.28 * PUSH) / 3;

/** Mass around the object now: it has gone up or down since the answer was asked for. `perVolume` is the liquid's mass per cubic metre. */
export function aroundNow(p: LatePush, y: number, radius: number, perVolume: number): number {
  if (p.around <= 0) return 0;
  const cap = Math.PI * radius * perVolume; // a sphere dipped in by h is in about pi r h^2 of liquid
  const deep = Math.max(0, Math.sqrt(p.around / cap) + p.y - y);
  return cap * deep * deep;
}

/**
 * One tick of an object in the liquid. The push belongs to the speed and depth that the object had when it was asked
 * for. Used as it is, two ticks late, it drives a light object up and down for ever. So the part that the object's own
 * movement has changed since is taken off again; an object at rest gets the push as it came.
 */
export function moveFloater(b: FloaterBody, p: LatePush, mat: LiquidMaterialPreset, tiltX: number, tiltZ: number, perVolume: number, dt: number): void {
  const g = 9.81;
  const sub = Math.min(1, aroundNow(p, b.y, b.radius, perVolume) / 18);
  const grip = (GRIP * p.around) / b.mass;
  const own = 1 / (1 + grip * dt);
  const buoy = sub * (mat.density / b.density) * g;
  b.vx = (b.vx + (Math.sin(tiltX) * g + (p.fx * PUSH) / b.mass + grip * p.vx) * dt) * own;
  b.vy = (b.vy + (-Math.cos(Math.max(Math.abs(tiltX), Math.abs(tiltZ))) * g + buoy + (p.fy * PUSH) / b.mass + grip * p.vy) * dt) * own;
  b.vz = (b.vz + (Math.sin(tiltZ) * g + (p.fz * PUSH) / b.mass + grip * p.vz) * dt) * own;
  const drag = Math.exp(-dt * (0.28 + sub * (2.6 + mat.viscosity * 6)));
  b.vx *= drag; b.vy *= drag; b.vz *= drag;
  b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
  b.vrx += b.vz * dt * 1.6; b.vrz -= b.vx * dt * 1.6;
  b.vrx *= drag; b.vrz *= drag;
  b.rx = Math.max(-0.45, Math.min(0.45, b.rx * 0.96 + b.vrx * dt));
  b.rz = Math.max(-0.45, Math.min(0.45, b.rz * 0.96 + b.vrz * dt));
}
