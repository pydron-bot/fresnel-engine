/**
 * Where the weather is. The original's `WeatherCycle` says when a shower starts, how hard it falls and when it stops;
 * here it comes over the map as a front: an edge that crosses at `SPEED`, gusts first, rain behind it, and a far edge
 * that clears after it. Streets get wet once it has reached them and dry once it has gone. The hardest showers are
 * thunderstorms. Closed form in the distance to the two edges, so any car's road is one lookup, and nothing is drawn
 * but what the sky's own shader paints (`island/sky.ts`).
 *
 * A weather somebody chose (`CurbsideWeather.mode`), and a shower already falling when the game loads, is everywhere.
 */
import type { WeatherCycle } from '../../src/index';
import type { CurbsideWeatherMode } from './curbsidePhase6';

/** How fast a front crosses, m/s, how far off it starts, and how deep its edges are, m. */
export const SPEED = 15;
export const START = 260;
const EDGE = 55;
/** Its cloud reaches this far past the rain, m, and gathers over this long, s. */
const CLOUD = 420;
const GATHER = 8;
/** It is over once its far edge is this far past the player, m: whatever it left has dried. */
const GONE = 1800;
/** The cycle's own rates: soaking and settling (time constants, s), drying and melting (per s). */
const SOAK = 9, SETTLE = 30, DRY = 1 / 70, MELT = 1 / 110;
const SOUND = 343;

export interface LocalWeather {
  rain: number; snow: number; wetness: number; cover: number;
  /** The storm's own wind, m/s, over whatever breeze there is. `windY` and `tornado`: always 0 (`windForce`). */
  windX: number; windY: number; windZ: number; tornado: number;
  /** Cloud overhead, 0 … 1. */
  cloud: number;
}
const calm = (): LocalWeather => ({ rain: 0, snow: 0, wetness: 0, cover: 0, windX: 0, windY: 0, windZ: 0, tornado: 0, cloud: 0 });
const smooth = (v: number, lo: number, hi: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export class PassingStorm {
  /** Where the player is. */
  readonly here = calm();
  /** The bank of cloud seen from there: which way it lies, and how much of it there is. */
  readonly bank = { x: 0, z: 1, much: 0 };
  /** Lightning in the clouds, 0 … 1: one soft pulse a strike, never two within 8 s. */
  flash = 0;
  private readonly spot = calm();
  /** The same weather all over the map. */
  private everywhere = true;
  private active = false;
  private raining: boolean | null = null;
  private snowing = false;
  private strength = 0;
  private heavy = 0;
  private gathered = 0;
  private dirX = 1;
  private dirZ = 0;
  /** Metres along (dirX, dirZ) its edges have come to. */
  private lead = Infinity;
  private tail = -Infinity;
  /** What earlier weather left on the ground. */
  private leftWet = 0;
  private leftCover = 0;
  private time = 0;
  private strikeIn = 6;
  private struckAt = -Infinity;
  private struck = 0;
  private readonly recentStrikes: number[] = [];
  private readonly claps: { at: number; distance: number }[] = [];

  constructor(private readonly rand: () => number = Math.random) {}

  /** On by `dt`, the player at (x, z). Call after the cycle's own step. */
  step(dt: number, cycle: WeatherCycle, mode: CurbsideWeatherMode, x: number, z: number): void {
    this.time += dt;
    const raining = cycle.isRaining || cycle.isSnowing;
    if (mode !== 'auto') {
      this.everywhere = true;
      this.active = false;
      this.strength = 1;
      this.heavy = mode === 'storm' ? 1 : 0;
      this.gathered = 1;
    } else if (raining !== this.raining || (this.everywhere && raining !== this.active)) {
      if (raining) this.begin(cycle, x, z);
      else if (this.active) this.clear(x, z);
    }
    this.raining = raining;
    if (this.active) {
      this.lead += SPEED * dt;
      this.tail += SPEED * dt;
      this.gathered = Math.min(1, this.gathered + dt / GATHER);
      if (x * this.dirX + z * this.dirZ < this.tail - GONE) this.active = false;
    }
    if (this.everywhere) {
      this.leftWet = cycle.wetness;
      this.leftCover = cycle.cover;
    } else {
      this.leftWet = Math.max(0, this.leftWet - dt * DRY);
      this.leftCover = Math.max(0, this.leftCover - dt * MELT);
    }
    this.fall = cycle.rain;
    this.flakes = cycle.snow;
    this.at(x, z, this.here);
    this.look(x, z);
    this.thunder(dt);
  }

  /** The weather on the road at (x, z). The same object each call. */
  road(x: number, z: number): LocalWeather {
    return this.at(x, z, this.spot);
  }

  /** How far off the thunder now arriving was struck, m, or null. */
  clap(): number | null {
    return this.claps.length > 0 && this.claps[0].at <= this.time ? this.claps.shift()!.distance : null;
  }

  private fall = 0;
  private flakes = 0;

  private begin(cycle: WeatherCycle, x: number, z: number): void {
    const s = cycle.save();
    this.strength = s.target;
    this.snowing = cycle.isSnowing;
    this.heavy = this.snowing ? 0 : smooth(this.strength, 0.7, 0.9);
    this.active = true;
    this.tail = -Infinity;
    // Falling already (a save, a crossing, a mode let go): it is here.
    this.everywhere = cycle.rain > 0.05 || cycle.snow > 0.05;
    this.gathered = this.everywhere ? 1 : 0;
    const a = 0.34 + (this.rand() - 0.5) * 1.6;
    this.dirX = Math.cos(a);
    this.dirZ = Math.sin(a);
    this.lead = this.everywhere ? Infinity : x * this.dirX + z * this.dirZ - START;
    this.leftWet = this.here.wetness;
    this.leftCover = this.here.cover;
  }

  /** The shower ends: its far edge comes over, where before it had none. */
  private clear(x: number, z: number): void {
    this.everywhere = false;
    this.tail = Math.min(x * this.dirX + z * this.dirZ - START, this.lead - 4 * EDGE);
  }

  private at(x: number, z: number, out: LocalWeather): LocalWeather {
    out.rain = out.snow = out.windX = out.windZ = out.cloud = 0;
    out.wetness = this.leftWet;
    out.cover = this.leftCover;
    if (!this.everywhere && !this.active) return out;
    let inside = 1, pulse = 0;
    if (this.everywhere) {
      out.rain = this.fall;
      out.snow = this.flakes;
      out.cloud = inside = Math.min(1, Math.max(this.fall, this.flakes));
    } else {
      const s = x * this.dirX + z * this.dirZ;
      const reached = this.lead - s, left = this.tail - s;
      inside = smooth(reached, 0, EDGE) * (1 - smooth(left, -EDGE, 0));
      const water = this.strength * inside;
      if (this.snowing) out.snow = water;
      else out.rain = water;
      const dryFor = Math.max(0, left) / SPEED;
      const fellFor = Math.max(0, reached - EDGE / 2) / SPEED - dryFor;
      if (fellFor > 0) {
        if (this.snowing) {
          const cover = Math.min(1, this.strength * 1.2) * (1 - Math.exp(-fellFor / SETTLE)) - dryFor * MELT;
          out.cover = Math.max(out.cover, cover);
          if (dryFor > 0) out.wetness = Math.max(out.wetness, Math.min(0.6, cover));
        } else out.wetness = Math.max(out.wetness, Math.min(1, this.strength * 1.25) * (1 - Math.exp(-fellFor / SOAK)) - dryFor * DRY);
      }
      out.cloud = this.strength * this.gathered * smooth(reached, -CLOUD, 0) * (1 - smooth(left, 0, CLOUD));
      // The gust front runs just ahead of the rain.
      pulse = Math.exp(-(((reached + 12) / 45) ** 2)) * this.gathered;
    }
    const gust = 0.5 + 0.3 * Math.sin(x * 0.008 + z * 0.003 - this.time * 1.14) + 0.2 * Math.sin(x * 0.019 - z * 0.013 - this.time * 0.61);
    const wind = this.strength * (inside * (1.5 + this.heavy * (3 + 4 * gust)) + pulse * (3 + 7 * this.heavy));
    out.windX = this.dirX * wind;
    out.windZ = this.dirZ * wind;
    return out;
  }

  private look(x: number, z: number): void {
    const b = this.bank;
    b.much = 0;
    if (this.everywhere || !this.active) return;
    const s = x * this.dirX + z * this.dirZ;
    const ahead = s - this.lead, past = this.tail - s;
    // Upwind while it comes, downwind once it has gone.
    const way = past > 0 ? 1 : -1;
    b.x = this.dirX * way;
    b.z = this.dirZ * way;
    b.much = this.strength * this.gathered * (1 - smooth(Math.max(ahead, past, 0), 250, 1100)) * smooth(Math.max(ahead, past), -EDGE, EDGE);
  }

  private thunder(dt: number): void {
    const near = this.heavy * smooth(this.here.cloud, 0.15, 0.6);
    while (this.recentStrikes.length > 0 && this.time - this.recentStrikes[0] >= 1) this.recentStrikes.shift();
    if (near > 0.3 && (this.strikeIn -= dt) <= 0 && this.recentStrikes.length < 3) {
      this.strikeIn = 8 + this.rand() * 18;
      const distance = 350 + this.rand() * 1700;
      this.struckAt = this.time;
      this.recentStrikes.push(this.time);
      this.struck = near * (1 - distance / 3000);
      this.claps.push({ at: this.time + distance / SOUND, distance });
      this.claps.sort((a, b) => a.at - b.at);
    }
    const t = this.time - this.struckAt;
    this.flash = this.struck * smooth(t, 0, 0.12) * (1 - smooth(t, 0.12, 0.8));
  }
}

/** Wet streets on a map whose ground says nothing of its own (`stepVehicle`'s `ground`): `stormGrip`'s. */
export function wetGrip(w: LocalWeather): { grip: number; top: number } | undefined {
  return w.wetness < 0.02 ? undefined : { grip: 1 - w.wetness * 0.22, top: 1 };
}
