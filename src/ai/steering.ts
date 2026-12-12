/**
 * Allocation-light 2D Autonomous Steering Behaviors (`steering.ts`) for Fresnel Engine:
 *  - seek, arrive, flee, pursuit, and neighbor separation
 *  - Powers pursuit police cars, pedestrian crowd avoidance, drones & companion actors
 */
export interface Vec2 {
  x: number;
  z: number;
}

export function steerSeek(px: number, pz: number, tx: number, tz: number, maxSpeed: number): Vec2 {
  const dx = tx - px;
  const dz = tz - pz;
  const d = Math.hypot(dx, dz);
  if (d < 1e-5) return { x: 0, z: 0 };
  return { x: (dx / d) * maxSpeed, z: (dz / d) * maxSpeed };
}

export function steerArrive(
  px: number,
  pz: number,
  tx: number,
  tz: number,
  maxSpeed: number,
  slowRadius = 6.0,
): Vec2 {
  const dx = tx - px;
  const dz = tz - pz;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return { x: 0, z: 0 };
  const spd = d < slowRadius ? maxSpeed * (d / slowRadius) : maxSpeed;
  return { x: (dx / d) * spd, z: (dz / d) * spd };
}

export function steerFlee(
  px: number,
  pz: number,
  threatX: number,
  threatZ: number,
  maxSpeed: number,
  panicRadius = 12.0,
): Vec2 {
  const dx = px - threatX;
  const dz = pz - threatZ;
  const d = Math.hypot(dx, dz);
  if (d >= panicRadius) return { x: 0, z: 0 };
  if (d < 1e-4) return { x: maxSpeed, z: 0 };
  const weight = 1 - d / panicRadius;
  return { x: (dx / d) * maxSpeed * weight, z: (dz / d) * maxSpeed * weight };
}

export function steerPursuit(
  px: number,
  pz: number,
  tx: number,
  tz: number,
  tvx: number,
  tvz: number,
  maxSpeed: number,
): Vec2 {
  const dist = Math.hypot(tx - px, tz - pz);
  const lookAhead = Math.min(1.5, dist / Math.max(2, maxSpeed));
  return steerSeek(px, pz, tx + tvx * lookAhead, tz + tvz * lookAhead, maxSpeed);
}

export function steerSeparation(
  px: number,
  pz: number,
  neighbors: readonly Vec2[],
  radius = 3.0,
  strength = 6.0,
): Vec2 {
  let sx = 0;
  let sz = 0;
  let count = 0;
  for (let i = 0; i < neighbors.length; i++) {
    const dx = px - neighbors[i].x;
    const dz = pz - neighbors[i].z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-4 && d < radius) {
      const f = (1 - d / radius) / d;
      sx += dx * f;
      sz += dz * f;
      count++;
    }
  }
  if (count === 0) return { x: 0, z: 0 };
  return { x: (sx / count) * strength, z: (sz / count) * strength };
}
