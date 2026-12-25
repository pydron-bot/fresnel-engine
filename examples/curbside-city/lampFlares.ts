/**
 * What Curbside's lights do to the camera (`LensFlares`): the sun and faintly the moon, headlights, light bars, the
 * boats' lamps, the police helicopter's searchlight, and street lamps in the rain. One draw in the effects' layer, and
 * nothing at all from the top-down camera. The game's lights are its own: this only looks at them, so a smashed lamp or
 * one without power has no glare.
 */
import * as THREE from 'three/webgpu';
import { float, smoothstep, uniform } from 'three/tsl';
import { FLARES, LensFlares, type EffectsSystem, type FlareKind, type FlareLight, type QualityTier } from '../../src/index';
import { sirenBlue, type CarDims } from '../../src/kits/vehicles/index';
import { cloudColumn, islandEnv } from './island/ubTsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Curbside's own, from the engine's: small and quick, for a car's length in front of you. */
export const CURBSIDE_FLARES = {
  /** Never lower than 24° here (its light is held there), so mostly just over the top of a driver's picture: it glares from there too. */
  sun: { ...FLARES.sun, edge: 0.5 },
  headlight: FLARES.headlight,
  /** A car's red and blue: they flash, so a glow and no more. */
  siren: { ...FLARES.lamp, size: 0.13, glow: 0.16, core: 0.5, rays: 0.04, half: 26, reach: 110, radius: 0.25, clear: 0.9, above: [14, 34] },
  /** A street lamp: rain on the lens. */
  street: { ...FLARES.lamp, size: 0.12, glow: 0.1, core: 0.35, half: 16, reach: 55, radius: 0.22, clear: 0.9 },
  boat: { ...FLARES.lamp, half: 34, reach: 160, clear: 1.1 },
  searchlight: { ...FLARES.spotlight, size: 0.3, half: 70, reach: 260, beam: [4, 26] },
} as const satisfies Record<string, FlareKind>;

/** From here on a car's two lamps are one light, m. */
const ONE_LIGHT: readonly [number, number] = [32, 48];
/** Street lamps looked through this far off, m. */
const STREET_REACH = 55;
/** The moon's share of the sun's glare. */
const MOON = 0.045;

/** How bright the sun shines on the lens: by its height, and what the weather leaves of it. */
export function sunGlare(height: number, night: number, hidden: number): number {
  const day = Math.max(0, 1 - night * 1.15);
  return day * day * (1 - THREE.MathUtils.smoothstep(hidden, 0.05, 0.75)) * THREE.MathUtils.smoothstep(height, -0.02, 0.06);
}

/** A car's lamps, as {@link CurbsideFlares.car} takes them. */
export interface CarLampsLit {
  key: object;
  dims: CarDims;
  x: number;
  /** The road under it, and how far it is off it. */
  y: number;
  z: number;
  sin: number;
  cos: number;
  /** 0 … 1: on, and dark enough to matter. */
  on: number;
  /** Which still work: 1 the left, 2 the right. */
  mask: number;
}

export class CurbsideFlares {
  readonly lens: LensFlares;
  /** `?flares=`: 0 none, 1 as made. */
  strength = 1;
  /** How much higher than the game's flat ground the land at (x, z) is drawn (`WorldLift.at`). */
  land: ((x: number, z: number) => number) | null = null;
  private readonly eye = uniform(new THREE.Vector3());
  private readonly light: FlareLight = { key: null, kind: FLARES.lamp, x: 0, y: 0, z: 0, far: false, dx: 0, dy: 0, dz: 1, level: 0, r: 1, g: 1, b: 1 };
  /** The lamps of each car, as keys: left, right, both as one. */
  private readonly lamps = new WeakMap<object, readonly [object, object, object, object]>();
  private on = false;

  constructor(tier: QualityTier, layer: EffectsSystem) {
    this.lens = new LensFlares({ tier, sceneDepth: layer.sceneDepth, sky: (to) => this.through(to) });
    layer.addExtra(this.lens, this.lens.mesh);
  }

  /** What the sky's own clouds (`island/sky.ts`) let through toward `to`. */
  private through(to: N): N {
    const shape = islandEnv.cloudShape;
    const cloud = smoothstep(shape.x, (shape.x as N).add(0.23), cloudColumn((this.eye as N).xz, to)).mul(smoothstep(0.025, 0.15, to.y));
    return float(1).sub(cloud.mul(0.88));
  }

  /**
   * The frame begins: from here to the picture its lights are offered. `exposure`: the grade's, so that a glare looks
   * the same at every hour. `seen`: 0 from the top-down camera, 1 from a low one, a little more from the driver's seat.
   */
  begin(eye: THREE.Vector3, exposure: number, seen: number, rain: number, calm: boolean): void {
    const { lens } = this;
    lens.begin();
    this.eye.value.copy(eye);
    lens.exposure = exposure;
    lens.strength = this.strength * seen;
    lens.air = Math.min(1, rain);
    lens.calm = calm;
    this.on = lens.strength > 0;
  }

  /** Where the sky's disc is, the sun by day and the moon at night, in the colour of its light (linear). */
  sun(to: readonly [number, number, number], colour: THREE.Color, night: number, hidden: number): void {
    if (!this.on) return;
    const day = sunGlare(to[1], night, hidden), level = day + MOON * night * (1 - Math.min(1, hidden * 1.2));
    this.put('sky', CURBSIDE_FLARES.sun, to[0], to[1], to[2], level, 0.4 + 0.6 * colour.r, 0.4 + 0.6 * colour.g, 0.4 + 0.6 * colour.b, true);
  }

  car(c: CarLampsLit): void {
    if (!this.on || c.on < 0.02 || !(c.mask & 3)) return;
    const { dims: d, sin, cos } = c, at = d.lamps, eye = this.eye.value;
    const along = at ? at.headZ + 0.06 : d.front - 0.08, y = c.y + (at ? at.headY : 0.8);
    const x = c.x + sin * along, z = c.z + cos * along;
    const far = Math.hypot(eye.x - x, eye.y - y - (this.land?.(x, z) ?? 0), eye.z - z);
    if (far > CURBSIDE_FLARES.headlight.reach || (eye.x - x) * sin + (eye.z - z) * cos < 0) return;
    const l = this.light, keys = this.keysOf(c.key);
    l.dx = sin;
    l.dy = -0.02;
    l.dz = cos;
    const both = c.mask === 3, one = both ? THREE.MathUtils.smoothstep(far, ONE_LIGHT[0], ONE_LIGHT[1]) : 0, single = d.lampX < 0.2;
    if (single || one > 0) this.put(keys[2], CURBSIDE_FLARES.headlight, x, y, z, c.on * (single ? 0.8 : one), 1, 0.92, 0.78);
    // (Each of the two is less than both together, or they would swell as they become one.)
    if (!single && one < 1) for (let side = 0; side < 2; side++) {
      if (!(c.mask & (side + 1))) continue;
      const k = (side ? -1 : 1) * d.lampX;
      this.put(keys[side], CURBSIDE_FLARES.headlight, x + cos * k, y, z - sin * k, c.on * 0.72 * (1 - one), 1, 0.92, 0.78);
    }
  }

  /** A light bar, on the side that is lit now. */
  siren(key: object, d: CarDims, x: number, y: number, z: number, sin: number, cos: number, time: number, night: number): void {
    if (!this.on) return;
    const blue = sirenBlue(time), side = (blue ? 0.45 : -0.45) * Math.min(1, d.halfWidth / 0.9);
    const keys = this.keysOf(key);
    this.put(keys[3], CURBSIDE_FLARES.siren, x + cos * side, y + d.height + 0.15, z - sin * side, 0.35 + 0.65 * night, blue ? 0.12 : 1, blue ? 0.35 : 0.08, blue ? 1 : 0.06);
  }

  /** The street lamps near the camera, very faintly, while it rains (`heads`: x, z of each). */
  street(heads: ArrayLike<number>, height: (x: number, z: number) => number, power: (x: number, z: number) => boolean, night: number, rain: number): void {
    const level = 0.5 * night * Math.min(1, rain);
    if (!this.on || level < 0.03) return;
    const eye = this.eye.value;
    for (let i = 0; i < heads.length; i += 2) {
      const x = heads[i], z = heads[i + 1], dx = x - eye.x, dz = z - eye.z;
      if (dx * dx + dz * dz > STREET_REACH * STREET_REACH || !power(x, z)) continue;
      this.put(i, CURBSIDE_FLARES.street, x, height(x, z) + 6.2, z, level, 1, 0.74, 0.42);
    }
  }

  /** A boat's lamp, and for one with a searchlight (`ahead`: the way she points) that as well. */
  boat(key: object, at: THREE.Vector3, night: number, ahead: number | null): void {
    if (!this.on || night < 0.05) return;
    const keys = this.keysOf(key);
    this.put(keys[0], CURBSIDE_FLARES.boat, at.x, at.y, at.z, 0.7 * night, 1, 0.82, 0.56);
    if (ahead === null) return;
    this.light.dx = Math.sin(ahead);
    this.light.dy = -0.05;
    this.light.dz = Math.cos(ahead);
    this.put(keys[1], CURBSIDE_FLARES.searchlight, at.x, at.y - 0.3, at.z, night, 0.92, 0.96, 1);
  }

  /** The police helicopter's searchlight, from its nose to where it points. */
  helicopter(key: object, x: number, y: number, z: number, toX: number, toY: number, toZ: number, night: number): void {
    if (!this.on) return;
    const { land } = this, dx = toX - x, dy = land ? toY + land(toX, toZ) - y - land(x, z) : toY - y, dz = toZ - z, d = Math.hypot(dx, dy, dz) || 1;
    this.light.dx = dx / d;
    this.light.dy = dy / d;
    this.light.dz = dz / d;
    this.put(key, CURBSIDE_FLARES.searchlight, x, y, z, 0.12 + 0.88 * night, 0.9, 0.95, 1);
  }

  private keysOf(key: object): readonly [object, object, object, object] {
    let k = this.lamps.get(key);
    if (!k) this.lamps.set(key, (k = [{}, {}, {}, {}]));
    return k;
  }

  private put(key: unknown, kind: FlareKind, x: number, y: number, z: number, level: number, r: number, g: number, b: number, far = false): void {
    const l = this.light;
    l.key = key;
    l.kind = kind;
    l.x = x;
    l.y = far || !this.land ? y : y + this.land(x, z);
    l.z = z;
    l.far = far;
    l.level = level;
    l.r = r;
    l.g = g;
    l.b = b;
    this.lens.offer(l);
  }
}
