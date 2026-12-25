/**
 * A car's faked lights (1:1 original Curbside `render/vehicleBatch.ts` `track` / `addLights` / `addUnderglow`,
 * `render/carNeon.ts`, `render/trafficLook.ts` `indicator` / `hazards`, `render/emergencyLook.ts` `alarmLook` and
 * `render/northridgeLook.ts`'s plough beacon), drawn into a {@link GlowSprites} batch:
 *  - motion tracking (render side, so it works the same for every car): forward speed, the brake lights (lit on a
 *    deceleration past 4 m/s² while moving, on at 14/s and off at 3/s) and how long it has stood still — headlights
 *    stay on {@link LIGHTS_LINGER} 20 s after a car last moved (parked cars stay dark);
 *  - at night a 13 m projected headlight cone on the road from the model's lamps and a flare at each lamp, the tail
 *    lights (brighter braking), a light trail streaming off them at speed and their red smeared on the damp road;
 *  - a light bar's flares (blue / red alternating at 2.5 Hz) and its coloured wash on the road;
 *  - neon underglow (a breathing oval pool round the body, faint by day) rolled per car: sports cars always, muscle
 *    30%, limo 20%, scooter 15%, compact 12%, pickup 8%, sedan 5% (a game's odds table), in the title's pink / cyan /
 *    violet / green;
 *  - amber indicators (front and back corners on the side it is turning, on 0.4 s / off 0.35 s), four-corner hazards
 *    (on 0.45 s / off 0.35 s), a car alarm's flashing indicators (2 Hz) and a snowplough's turning amber beacons.
 * Pure arithmetic over a glow batch: unit-tested against the original's numbers.
 *
 * v6.6.1: the lights themselves (flares, tail lights, trails, blinkers, beacons) go in as facing glows
 * (`GlowSprites.addFacing`): flat for a camera looking down as in the original, upright toward a low one; the light
 * on the road stays flat (`addFlat`, faded toward a grazing view). A car seen from its own hood camera
 * (`LitCar.ownView`) shows only its light on the road.
 */
import { BEAM_LAMP, GLOW, type GlowSprites } from './glowSprites';

/** Headlights stay on this long after a car last moved (parked cars stay dark), s. */
export const LIGHTS_LINGER = 20;
/** A headlight cone's reach along the road, m. */
export const BEAM_REACH = 13;

/** A car model's size (the original `CarDims`; from its geometry: {@link carDimsOf}). */
export interface CarDims {
  halfWidth: number;
  /** Nose and tail, along local +Z / −Z. */
  front: number;
  rear: number;
  /** Roof height. */
  height: number;
  /** How far the headlights sit from the centre line (their vertices' mean |x|), m: the beams start there. */
  lampX: number;
  /** Where its lamps really are ({@link carLampsOf}); without it, at the original's height and set-back. */
  lamps?: CarLamps;
}

/** A model's lamp clusters, m: height, how far along from its middle (nose +), and for the tail the distance off the centre line. */
export interface CarLamps {
  headY: number;
  headZ: number;
  tailX: number;
  tailY: number;
  tailZ: number;
}

/**
 * Where a model's head and tail lamps are, from its positions and part kinds: the mean of each cluster's vertices (of
 * the tail's, the top: low reflectors in the bumper don't light).
 * Null when it has no tagged headlights or tail lights.
 */
export function carLampsOf(positions: ArrayLike<number>, kinds: ArrayLike<number>, headlightKind = 2, taillightKind = 3): CarLamps | null {
  const sum = [0, 0, 0, 0, 0];
  let heads = 0;
  let tails = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let i = 0; i * 3 + 2 < positions.length; i++) {
    if (Math.round(kinds[i]) !== taillightKind) continue;
    lowest = Math.min(lowest, positions[i * 3 + 1]);
    highest = Math.max(highest, positions[i * 3 + 1]);
  }
  for (let i = 0; i * 3 + 2 < positions.length; i++) {
    const kind = Math.round(kinds[i]);
    if (kind === headlightKind) {
      heads++;
      sum[0] += positions[i * 3 + 1];
      sum[1] += positions[i * 3 + 2];
    } else if (kind === taillightKind && positions[i * 3 + 1] >= lowest + (highest - lowest) * 0.7) {
      tails++;
      sum[2] += Math.abs(positions[i * 3]);
      sum[3] += positions[i * 3 + 1];
      sum[4] += positions[i * 3 + 2];
    }
  }
  if (heads === 0 || tails === 0) return null;
  return { headY: sum[0] / heads, headZ: sum[1] / heads, tailX: sum[2] / tails, tailY: sum[3] / tails, tailZ: sum[4] / tails };
}

/** A placeholder sedan's size, until a model is in. */
export const DEFAULT_CAR_DIMS: Readonly<CarDims> = { halfWidth: 0.95, front: 2.2, rear: 2.2, height: 1.6, lampX: 0.95 * 0.62 };

/**
 * A model's {@link CarDims} from its positions (model space, y up, nose +Z) and, when tagged, its part kinds
 * (`headlightKind` the headlight id): the bounding box, and the headlight vertices' mean |x| (else 62% of the half-width).
 */
export function carDimsOf(positions: ArrayLike<number>, kinds?: ArrayLike<number> | null, headlightKind = 2): CarDims {
  let minX = Infinity, maxX = -Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const n = Math.floor(positions.length / 3);
  let lampSum = 0;
  let lamps = 0;
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
    if (kinds && Math.round(kinds[i]) === headlightKind) {
      lampSum += Math.abs(x);
      lamps++;
    }
  }
  if (n === 0) return { ...DEFAULT_CAR_DIMS };
  const halfWidth = Math.max(-minX, maxX);
  return { halfWidth, front: maxZ, rear: -minZ, height: maxY, lampX: lamps ? lampSum / lamps : halfWidth * 0.62 };
}

/** Per-car light bookkeeping: motion (to light brake lights) and when it last moved. */
export interface CarLightTrack {
  x: number;
  z: number;
  /** Smoothed forward speed, m/s. */
  speed: number;
  /** Brake lights 0..1. */
  brake: number;
  /** Seconds since it last moved. */
  idle: number;
  tracked: boolean;
}

export function createCarLightTrack(): CarLightTrack {
  return { x: 0, z: 0, speed: 0, brake: 0, idle: LIGHTS_LINGER, tracked: false };
}

/** Follow a car's motion one frame at (x, z) facing (sin, cos) = (sin h, cos h). */
export function trackCarLights(rec: CarLightTrack, x: number, z: number, sin: number, cos: number, dt: number): void {
  if (rec.tracked && dt > 0) {
    const forward = ((x - rec.x) * sin + (z - rec.z) * cos) / dt;
    const accel = (forward - rec.speed) / dt;
    rec.speed += (forward - rec.speed) * Math.min(1, dt * 12);
    const braking = Math.abs(rec.speed) > 0.6 && accel * Math.sign(rec.speed) < -4 ? 1 : 0;
    rec.brake += (braking - rec.brake) * Math.min(1, dt * (braking ? 14 : 3));
    rec.idle = Math.abs(rec.speed) > 0.4 ? 0 : rec.idle + dt;
  } else {
    rec.speed = 0;
    rec.brake = 0;
  }
  rec.x = x;
  rec.z = z;
  rec.tracked = true;
}

/** Forget a car's motion (it was hidden, recycled or teleported). */
export function untrackCarLights(rec: CarLightTrack): void {
  rec.tracked = false;
}

/**
 * Are a car's lamps on? 1 or 0. The original: not burnt out and moved within the last {@link LIGHTS_LINGER} s (its
 * stand-in for "someone is driving it": parked cars stay dark). v6.6.2: also whenever someone is at the wheel
 * (`driven`: a lane car waiting at a junction, in a queue or a jam, the player sitting in their car), so a car stuck
 * in Fresnel's denser traffic (96 + 26 cars on the City to the original's 24) no longer goes dark after 20 s with its
 * driver in it: at dusk and at night most of a jammed street's cars had no beams. On wherever the original's are.
 */
export function lampsOn(rec: CarLightTrack, charred: boolean, driven = false): number {
  return !charred && (driven || rec.idle < LIGHTS_LINGER) ? 1 : 0;
}

/** The LOOK panel's light strengths (1 = the original's). */
export interface CarLightLook {
  /** Beams, flares and tail lights. */
  headlights: number;
  /** Underglow and light trails. */
  underglow: number;
  /**
   * Opt-in asphalt lamp realism (Curbside RC12), sized for the device: dipped beams that start past the bumper with a
   * softer, dimmer near edge, reach and spread that follow speed, a daylight falloff, and tail lights with a capped,
   * daylight-aware brake. `'phone'` shortens and narrows the pool (less overdraw). Absent = the original's numbers
   * exactly (the 1:1 tests). Same quads either way: no extra draws.
   */
  lamps?: 'desktop' | 'phone';
  /** Surface water (0–1). Omit for the legacy night sheen. */
  wetness?: number;
  /** Opt-in shorter, wider twin-lamp rear wet wash (`GLOW.tailWash`) with ripple breakup (keeps default `GLOW.beam` 1:1). */
  twinTail?: boolean;
}

export const DEFAULT_CAR_LIGHT_LOOK: Readonly<CarLightLook> = { headlights: 1, underglow: 1 };

/** Underglow colours (sRGB hex), weighted toward the logo's pink and cyan. */
export const UNDERGLOW_COLOURS: readonly number[] = [0xff2d95, 0x22e4ff, 0xb14bff, 0xff2d95, 0x22e4ff, 0x3dff8b];

/** The underglow for a new car from two uniform rolls in [0, 1) at `odds` (0..1): a colour (sRGB hex), or −1 for none. */
export function pickUnderglow(odds: number, roll: number, colourRoll: number): number {
  if (roll >= odds) return -1;
  return UNDERGLOW_COLOURS[Math.min(UNDERGLOW_COLOURS.length - 1, Math.floor(colourRoll * UNDERGLOW_COLOURS.length))];
}

/** A light trail's length behind a car at this speed (m/s), m: none below 9 m/s, capped at 7 m. */
export function trailLength(speed: number): number {
  const s = Math.abs(speed);
  return s < 9 ? 0 : Math.min(7, 1.5 + (s - 9) * 0.35);
}

/** Dipped-beam reach at a standstill and at speed (20 m/s +), m; the phone's are scaled by {@link PHONE_BEAM_SCALE}. */
export const BEAM_REACH_STILL = 12;
export const BEAM_REACH_FAST = 15.5;
/** A phone's beam pool, as a fraction of the desktop's length and width. */
export const PHONE_BEAM_SCALE = 0.8;
/** Brake lights never push a tail past this (keeps bloom from blowing the lamp out). */
export const TAIL_MAX = 1.8;

const speedBlend = (speed: number): number => {
  const t = Math.min(1, Math.abs(speed) / 20);
  return t * t * (3 - 2 * t);
};

/** Daylight falloff for lamps: `beams` (night × lamps on, 0..1) through a smoothstep, so dusk is faint and day is nil. */
export function beamLevel(beams: number): number {
  const t = Math.min(1, Math.max(0, beams));
  return t * t * (3 - 2 * t);
}

/** A dipped beam's reach along the road at this speed (m/s), m: longer the faster it goes. */
export function beamReach(speed: number, phone = false): number {
  const r = BEAM_REACH_STILL + (BEAM_REACH_FAST - BEAM_REACH_STILL) * speedBlend(speed);
  return phone ? r * PHONE_BEAM_SCALE : r;
}

/** How wide a beam spreads at this speed, as a factor on the model's lamp-set width: broad when slow, tighter at speed. */
export function beamSpread(speed: number, phone = false): number {
  const s = 1.1 - 0.18 * speedBlend(speed);
  return phone ? s * PHONE_BEAM_SCALE + (1 - PHONE_BEAM_SCALE) * 0.5 : s;
}

/**
 * Tail light strength (before the LOOK scale): a dim running light with the headlights, a brake lift that is
 * weaker in daylight (`night` 0..1), capped at {@link TAIL_MAX}.
 */
export function tailLevel(beams: number, brake: number, night: number): number {
  const day = 0.6 + 0.4 * Math.min(1, Math.max(0, night));
  return Math.min(TAIL_MAX, 0.5 * beamLevel(beams) + 1.3 * brake * day);
}

/** A car being lit this frame: where it is and what its lights are doing. */
export interface LitCar {
  dims: CarDims;
  x: number;
  z: number;
  /** sin / cos of the heading (nose along (sin, cos)). */
  sin: number;
  cos: number;
  heading: number;
  /** Height of the ground (or deck) it stands on, m: the pools and flares go up with it. */
  floor: number;
  /** night × lamps on. */
  beams: number;
  /** Brake lights 0..1 and forward speed (from {@link trackCarLights}). */
  brake: number;
  speed: number;
  /** Its light bar is running (and it isn't burnt out). */
  siren: boolean;
  /** v6.6.1: the camera is on this car (its hood / bars view): none of its lamps' own glows, only its light on the road. */
  ownView?: boolean;
}

/** Headlight cones and lamp flares, tail and brake lights, light trails, wet smears, light-bar flares and wash. */
export function drawCarLights(glows: GlowSprites, c: LitCar, time: number, night: number, look: CarLightLook = DEFAULT_CAR_LIGHT_LOOK): void {
  const d = c.dims;
  const { x, z, sin, cos, heading, beams } = c;
  const fy = c.floor;
  const hl = look.headlights;
  const mode = look.lamps;
  const real = mode !== undefined;
  const phone = mode === 'phone';
  // RC12: the daylight falloff curve; the original's is the straight line.
  const lit = real ? beamLevel(beams) : beams;
  if (lit > 0.01) {
    // Beam on the road ahead, and flares at the lamps themselves. The cone's lamps sit at ±BEAM_LAMP of its
    // half-width, so its width puts them on this model's.
    const reach = real ? beamReach(c.speed, phone) : BEAM_REACH;
    const width = real
      ? Math.min(10, Math.max(4.5, (2 * d.lampX) / BEAM_LAMP)) * beamSpread(c.speed, phone)
      : Math.min(10, Math.max(4.5, (2 * d.lampX) / BEAM_LAMP));
    // From its own hood the beam starts right under the eye: softer there (its pool fills the lower screen).
    const own = c.ownView ? (real ? 0.45 : 0.55) : 1;
    // RC12: the pool starts past the bumper (its hot spot on the road, not under the car) and peaks lower, so the
    // near edge fades in rather than showing a bright cut-off under the nose.
    const start = real ? d.front + 0.45 : d.front - 0.3;
    const peak = real ? 0.8 : 1;
    glows.addFlat(x + sin * (start + reach / 2), fy + 0.07, z + cos * (start + reach / 2), heading, width, reach, 0.34 * peak * lit * hl * own, 0.29 * peak * lit * hl * own, 0.2 * peak * lit * hl * own, GLOW.cone);
    const at = d.lamps;
    const along = at ? at.headZ + 0.05 : d.front - 0.1;
    const up = fy + (at ? at.headY : 0.8);
    for (let side = -1; side <= 1 && !c.ownView; side += 2) {
      const lx = x + sin * along + cos * side * d.lampX;
      const lz = z + cos * along - sin * side * d.lampX;
      const f = glows.lampFacing(lx, up, lz, sin, cos) * lit * hl;
      // Up close the lamp itself is what you see: the flare draws in to its glass and pales, or it is a yellow ball.
      const near = glows.nearness(lx, up, lz);
      const size = (at ? 0.85 : 1.1) * (1 - 0.55 * near);
      const k = f * (1 - 0.5 * near);
      if (f > 0.01) glows.addFacing(lx, up, lz, heading, size, size, 0.9 * k, (0.8 + 0.06 * near) * k, (0.6 + 0.2 * near) * k, GLOW.disc, 'both');
    }
  }
  const tail = (real ? tailLevel(beams, c.brake, night) : 0.55 * beams + 1.5 * c.brake) * hl;
  if (tail > 0.02) {
    if (!c.ownView) {
      // From above, the original's strip across the tail; seen from low, a glow at each lamp instead (a strip
      // standing up behind the car read as a red slab over its whole back).
      const tx = x - sin * (d.rear + 0.2);
      const tz = z - cos * (d.rear + 0.2);
      const up = glows.faceAmount(tx, fy + 0.75, tz);
      if (up < 0.999) glows.addFlat(tx, fy + 0.75, tz, heading, d.halfWidth * 2.3, 0.9, tail * (1 - up), 0.06 * tail * (1 - up), 0.04 * tail * (1 - up), GLOW.bar);
      if (up > 0.001) {
        const at = d.lamps;
        const ty = fy + (at ? at.tailY : 0.75);
        const k = tail * up * 1.3 * glows.lampFacing(tx, ty, tz, -sin, -cos);
        const across = at ? at.tailX : d.halfWidth * 0.74;
        for (let side = -1; side <= 1; side += 2) {
          const size = 0.8 * (1 - 0.4 * glows.nearness(tx, ty, tz));
          glows.addFacing(tx + cos * side * across, ty, tz - sin * side * across, heading, size, size, k, 0.07 * k, 0.05 * k, GLOW.disc, 'both');
        }
      }
    }
    // At speed, a light trail streaming off them.
    const trail = beams > 0.05 && !c.ownView ? trailLength(c.speed) : 0;
    if (trail > 0) {
      const k = 0.22 * lit * tail * look.underglow;
      glows.addFacing(x - sin * (d.rear + trail / 2), fy + 0.72, z - cos * (d.rear + trail / 2), heading + Math.PI, d.halfWidth * 1.7, trail, k, 0.02 * k, 0.06 * k, GLOW.beam, 'along');
    }
    // At night, their red smeared on the damp road / water behind (twin broken-up washes when `twinTail` is set).
    const wet = tail * lit * (look.wetness === undefined ? 1 : 0.08 + 0.92 * Math.min(1, Math.max(0, look.wetness)));
    if (wet > 0.02) {
      if (look.twinTail) {
        const len = 1.9 + 0.9 * c.brake;
        glows.addFlat(x - sin * (d.rear + len / 2), fy + 0.06, z - cos * (d.rear + len / 2), heading + Math.PI, d.halfWidth * 2.75, len, 0.2 * wet, 0.014 * wet, 0.03 * wet, GLOW.tailWash);
      } else {
        const len = 2.6 + 1.6 * c.brake;
        glows.addFlat(x - sin * (d.rear + len / 2), fy + 0.06, z - cos * (d.rear + len / 2), heading + Math.PI, d.halfWidth * 1.9, len, 0.22 * wet, 0.015 * wet, 0.04 * wet, GLOW.beam);
      }
    }
  }
  if (c.siren) drawSirenBar(glows, d, x, z, sin, cos, heading, fy, time, night);
}

/** Is the light bar showing blue (else red) at `time`? Alternating at 2.5 Hz. */
export function sirenBlue(time: number): boolean {
  return (time * 2.5) % 1 < 0.5;
}

/** A light bar's flare (a police bike's smaller and closer in) and its red / blue wash on the road round the car. */
export function drawSirenBar(glows: GlowSprites, d: CarDims, x: number, z: number, sin: number, cos: number, heading: number, fy: number, time: number, night: number): void {
  const blue = sirenBlue(time);
  const side = blue ? 1 : -1;
  const top = d.height + 0.15;
  const size = Math.min(1, d.halfWidth / 0.9);
  const bx = x + cos * side * 0.45 * size;
  const bz = z - sin * side * 0.45 * size;
  const r = blue ? 0.15 : 2.2;
  const g = blue ? 0.45 : 0.1;
  const b = blue ? 2.6 : 0.08;
  const flare = 2.2 * (0.5 + 0.5 * size);
  glows.addFacing(bx, fy + top, bz, heading, flare, flare, r, g, b, GLOW.disc, 'both');
  const wash = 0.18 + 0.22 * night;
  const pool = 11 * (0.55 + 0.45 * size);
  glows.addFlat(x, fy + 0.08, z, heading, pool, pool, r * wash, g * wash, b * wash, GLOW.disc);
}

/** Neon under the body: faint by day, bright at night, a slow breath (`hex` sRGB). */
export function drawUnderglow(glows: GlowSprites, hex: number, d: CarDims, x: number, z: number, sin: number, cos: number, heading: number, fy: number, night: number, time: number, look: CarLightLook = DEFAULT_CAR_LIGHT_LOOK): void {
  const mid = (d.front - d.rear) / 2;
  const k = (0.3 + 0.7 * night) * 0.9 * (1 + 0.08 * Math.sin(time * 2.6 + x * 0.1)) * look.underglow;
  const r = (((hex >> 16) & 255) / 255) ** 2.2 * k;
  const g = (((hex >> 8) & 255) / 255) ** 2.2 * k;
  const b = ((hex & 255) / 255) ** 2.2 * k;
  // An oval pool well past the body's outline: the body hides the middle, the rim shows round it.
  glows.addFlat(x + sin * mid, fy + 0.05, z + cos * mid, heading, d.halfWidth * 2 + 3, d.front + d.rear + 3, r, g, b, GLOW.disc);
}

/** Indicators blink on 0.4 s, off 0.35 s. */
export function indicatorLit(time: number): boolean {
  return time % 0.75 < 0.4;
}

/** Hazards blink on 0.45 s, off 0.35 s. */
export function hazardsLit(time: number): boolean {
  return time % 0.8 < 0.45;
}

/** A car alarm's indicators flash at 2 Hz, lit the first half of each flash (`age` s since it went off). */
export function alarmLit(age: number): boolean {
  return (age * 2) % 1 < 0.5;
}

/**
 * An indicator: amber blinkers at the front and back corners on the side the car is turning (`side` +1 right,
 * −1 left). `reach` / `halfWidth`: its collision footprint's (the original's `s.body`).
 */
export function drawIndicator(glows: GlowSprites, x: number, z: number, heading: number, side: number, reach: number, halfWidth: number): void {
  if (side === 0) return;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const r = reach - 0.15;
  // (fz, −fx) is the left of travel: a right turn (+1) blinks on the other side.
  const across = -side * (halfWidth - 0.1);
  for (let k = 0; k < 2; k++) {
    const along = k === 0 ? r : -r;
    const px = x + fx * along + fz * across;
    const pz = z + fz * along - fx * across;
    const size = 0.7 * (1 - 0.5 * glows.nearness(px, 0.9, pz));
    glows.addFacing(px, 0.9, pz, heading, size, size, 1.6, 0.75, 0.1, GLOW.disc, 'both');
  }
}

/** Four amber blinkers at the corners of a car. */
export function drawHazards(glows: GlowSprites, x: number, z: number, heading: number, reach: number, halfWidth: number): void {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const r = reach - 0.15;
  const half = halfWidth - 0.1;
  for (let k = 0; k < 4; k++) {
    const along = k < 2 ? r : -r;
    const across = k % 2 ? half : -half;
    const px = x + fx * along + fz * across;
    const pz = z + fz * along - fx * across;
    const size = 0.9 * (1 - 0.55 * glows.nearness(px, 0.9, pz));
    glows.addFacing(px, 0.9, pz, heading, size, size, 1.6, 0.75, 0.1, GLOW.disc, 'both');
  }
}

/** A sounding car alarm: the four indicators flashing amber, and a blink of wash on the road. */
export function drawAlarm(glows: GlowSprites, x: number, z: number, heading: number, reach: number, halfWidth: number, night: number): void {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const r = reach - 0.15;
  const half = halfWidth * 0.85;
  for (let end = -1; end <= 1; end += 2) {
    for (let side = -1; side <= 1; side += 2) {
      const px = x + fx * end * r + fz * side * half;
      const pz = z + fz * end * r - fx * side * half;
      const size = 1.4 * (1 - 0.6 * glows.nearness(px, 0.85, pz));
      glows.addFacing(px, 0.85, pz, heading, size, size, 2.6, 1.25, 0.12, GLOW.disc, 'both');
    }
  }
  const wash = 0.18 + 0.25 * night;
  glows.addFlat(x, 0.08, z, heading, 7, 9, 1.4 * wash, 0.7 * wash, 0.05 * wash, GLOW.disc);
}

/** The snowplough's light bar (vehicles.glb `snowplough_lightbar`): across, up and forward of the origin, m. */
export const PLOUGH_BAR = { x: 0.55, y: 2.85, z: 2.7 } as const;

/** Two amber lamps turning on a plough's cab (2.6 turns/s, one bright at a time), and their wash on the snow at night. */
export function drawPloughBeacon(glows: GlowSprites, x: number, y: number, z: number, heading: number, time: number, night: number): void {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  const turn = (time * 2.6) % 1;
  for (let side = -1; side <= 1; side += 2) {
    const k = (side < 0) === turn < 0.5 ? 1.8 : 0.25;
    glows.addFacing(x + fx * PLOUGH_BAR.z + fz * side * PLOUGH_BAR.x, y + PLOUGH_BAR.y, z + fz * PLOUGH_BAR.z - fx * side * PLOUGH_BAR.x, heading, 1.4, 1.4, 1.6 * k, 0.75 * k, 0.05 * k, GLOW.disc, 'both');
  }
  const wash = (0.1 + 0.22 * night) * (0.6 + 0.4 * Math.sin(time * 16));
  glows.addFlat(x, 0.08, z, heading, 11, 11, 1.4 * wash, 0.7 * wash, 0.05 * wash, GLOW.disc);
}
