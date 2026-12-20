/**
 * RC26 · Curbside living-city reactions (pure logic, no engine/DOM deps).
 *
 *  - `crashBystanderReaction`: how a pedestrian responds to a nearby collision, graded by distance,
 *    impact severity, temperament and whether it saw the crash (no more uniform head-turns).
 *  - `trafficYieldFactor`: how much a driver eases off near a crash/danger ahead.
 *  - `pickSearchSpot`: where a cruiser combs when the suspect is lost. Spreads cruisers by slot and
 *    biases toward the suspect's last heading. It never leaves the existing search radius, so it
 *    cannot make a search harsher than the legacy uniform pick.
 */
export type CrashReaction = 'ignore' | 'glance' | 'gawk' | 'flinch' | 'flee';

export interface CrashReactionInput {
  /** Distance from ped to crash (m). */
  readonly dist: number;
  /** Impact speed (m/s); 0 if unknown. */
  readonly impact: number;
  readonly bravery: 'weak' | 'calm' | 'tough' | 'gang' | 'guard' | string;
  /** Angle between ped facing and the crash direction, radians (0 = looking straight at it). */
  readonly facingOffset: number;
  /** Uniform [0,1) roll. */
  readonly roll: number;
}

export function crashBystanderReaction(i: CrashReactionInput): CrashReaction {
  const severity = Math.min(1, Math.max(0, i.impact / 22));
  const reach = 8 + severity * 14; // 8..22 m
  if (i.dist > reach) return 'ignore';
  const closeness = 1 - i.dist / reach; // 0..1
  const sawIt = Math.abs(i.facingOffset) < Math.PI * 0.6;
  const nervous = i.bravery === 'weak' ? 0.35 : i.bravery === 'calm' ? 0.12 : 0;
  const alarm = closeness * (0.4 + severity * 0.6) + nervous;
  if (alarm > 0.7) return 'flee';
  if (alarm > 0.42 && i.roll < 0.4 + nervous) return 'flinch';
  if (!sawIt && alarm < 0.3) return i.roll < 0.5 ? 'glance' : 'ignore';
  const tough = i.bravery === 'tough' || i.bravery === 'gang' || i.bravery === 'guard';
  return tough || i.roll < 0.6 ? 'gawk' : 'glance';
}

/** Seconds a ped should stand watching for a reaction (0 for none). */
export function crashReactionPause(r: CrashReaction, roll: number): number {
  switch (r) {
    case 'glance':
      return 0.5 + roll * 0.5;
    case 'gawk':
      return Math.min(3.8, 1.6 + roll * 2.2);
    case 'flinch':
      return 0.8 + roll * 0.6;
    default:
      return 0;
  }
}

/**
 * Speed multiplier (0..1) for a driver with a hazard `dist` metres ahead: gentle easing for far
 * hazards, strong braking when close. `cautious`-style drivers pass a higher `caution` (0..1).
 */
export function trafficYieldFactor(dist: number, closingSpeed: number, caution = 0.5): number {
  if (dist <= 0) return 0;
  const horizon = 14 + Math.max(0, closingSpeed) * (0.9 + caution * 0.9);
  if (dist >= horizon) return 1;
  const t = dist / horizon;
  return Math.max(0, Math.min(1, t * t * (3 - 2 * t)));
}

export interface SearchSpotInput {
  readonly targetX: number;
  readonly targetZ: number;
  /** Last known heading (rad, 0 = +Z). */
  readonly heading: number;
  /** Search radius for current stars (m). */
  readonly radius: number;
  readonly slotIndex: number;
  readonly slotCount: number;
  /** Uniform [0,1) rolls. */
  readonly r1: number;
  readonly r2: number;
}

/**
 * Cruisers fan out in angular sectors centred on the last known travel direction; the inner
 * sector (slot 0) probes ahead, others sweep out. Radius is capped at `0.85 * radius`.
 */
export function pickSearchSpot(i: SearchSpotInput): { x: number; z: number } {
  const n = Math.max(1, i.slotCount);
  const sector = (Math.PI * 2) / n;
  // heading: 0 = +Z. Our angle uses x=cos, z=sin, so convert.
  const base = Math.PI / 2 - i.heading;
  const slot = ((i.slotIndex % n) + n) % n;
  const ang = base + slot * sector + (i.r1 - 0.5) * sector * 0.9;
  const lead = slot === 0 ? 0.55 : 0.2; // minimum radial fraction
  const rad = (lead + (1 - lead) * Math.sqrt(i.r2)) * i.radius * 0.85;
  return { x: i.targetX + Math.cos(ang) * rad, z: i.targetZ + Math.sin(ang) * rad };
}
