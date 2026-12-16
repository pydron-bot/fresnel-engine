/**
 * Meteors (6.19): the annual showers and the sporadic background, how many you see, and where each one streaks.
 * Pure maths, no three.js; the night sky draws what {@link MeteorSpawner} hands it.
 *
 * - Showers: the IMO's working list of the major annual showers (peak solar longitude, ZHR, radiant, speed,
 *   population index). Activity rises and falls as a Gaussian in solar longitude around the peak, so the date drives
 *   it: the Perseids build through early August, the Geminids peak sharply on 14 December.
 * - Rates: the observed hourly rate HR = ZHR × sin(radiant altitude) / r^(6.5 − LM), with the limiting magnitude LM
 *   from the sky (light pollution, moonlight). A shower whose radiant is below the horizon shows nothing.
 * - Sporadics: ~10 an hour under a dark sky, more before dawn, when the observer faces the Earth's way through space
 *   (the apex).
 * - Each meteor: a magnitude drawn from the shower's population (N(< m) ∝ r^m, so fireballs are rare), a path
 *   pointing away from the radiant, 100 km up (shorter and slower near the radiant), its speed from the shower's.
 * - Real rates are low (a good Perseid night is about one a minute): `rate` multiplies them for games.
 */
import { equatorialDirection } from './astronomy';

export interface MeteorShower {
  code: string;
  name: string;
  /** Solar longitude of the peak, degrees (J2000), and the Gaussian width of the activity, degrees (~days). */
  peak: number;
  width: number;
  /** Zenithal hourly rate at the peak. */
  zhr: number;
  /** Radiant at the peak, degrees (J2000). */
  ra: number;
  dec: number;
  /** Atmospheric entry speed, km/s. */
  speed: number;
  /** Population index r (brightness ratio of one magnitude class to the next). */
  r: number;
}

/** The major annual showers (IMO meteor shower calendar values, rounded). */
export const METEOR_SHOWERS: readonly MeteorShower[] = [
  { code: 'QUA', name: 'Quadrantids', peak: 283.15, width: 0.45, zhr: 110, ra: 230, dec: 49, speed: 41, r: 2.1 },
  { code: 'LYR', name: 'Lyrids', peak: 32.32, width: 0.6, zhr: 18, ra: 271, dec: 34, speed: 49, r: 2.1 },
  { code: 'ETA', name: 'Eta Aquariids', peak: 45.5, width: 3, zhr: 50, ra: 338, dec: -1, speed: 66, r: 2.4 },
  { code: 'SDA', name: 'Southern Delta Aquariids', peak: 127, width: 3.5, zhr: 25, ra: 340, dec: -16, speed: 41, r: 2.5 },
  { code: 'PER', name: 'Perseids', peak: 140.0, width: 2.2, zhr: 100, ra: 48, dec: 58, speed: 59, r: 2.2 },
  { code: 'DRA', name: 'Draconids', peak: 195.4, width: 0.4, zhr: 10, ra: 262, dec: 54, speed: 20, r: 2.6 },
  { code: 'ORI', name: 'Orionids', peak: 208, width: 3, zhr: 20, ra: 95, dec: 16, speed: 66, r: 2.5 },
  { code: 'LEO', name: 'Leonids', peak: 235.27, width: 1, zhr: 15, ra: 152, dec: 22, speed: 71, r: 2.5 },
  { code: 'GEM', name: 'Geminids', peak: 262.2, width: 1.1, zhr: 150, ra: 112, dec: 33, speed: 35, r: 2.6 },
  { code: 'URS', name: 'Ursids', peak: 270.7, width: 0.6, zhr: 10, ra: 217, dec: 76, speed: 33, r: 3.0 },
];

/** A shower's ZHR at solar longitude `sunLon` (degrees). */
export function showerZhr(s: MeteorShower, sunLon: number): number {
  const d = ((sunLon - s.peak + 540) % 360) - 180;
  return s.zhr * Math.exp(-0.5 * (d / s.width) ** 2);
}

/** The showers active at `sunLon` (ZHR ≥ `min`, default 1), strongest first. */
export function activeShowers(sunLon: number, min = 1): { shower: MeteorShower; zhr: number }[] {
  return METEOR_SHOWERS.map((shower) => ({ shower, zhr: showerZhr(shower, sunLon) }))
    .filter((a) => a.zhr >= min)
    .sort((a, b) => b.zhr - a.zhr);
}

/** Observed hourly rate: ZHR × sin(radiant altitude) / r^(6.5 − LM). */
export function observedRate(zhr: number, radiantAltitudeDeg: number, limitingMag: number, r: number): number {
  if (radiantAltitudeDeg <= 0) return 0;
  return zhr * Math.sin((radiantAltitudeDeg * Math.PI) / 180) / Math.pow(r, 6.5 - limitingMag);
}

/** One meteor as the sky draws it. Directions are world unit vectors (+x east, +y up, −z north). */
export interface Meteor {
  start: [number, number, number];
  end: [number, number, number];
  /** Seconds the streak lasts. */
  duration: number;
  /** Peak visual magnitude (−4 and brighter: a fireball). */
  mag: number;
  /** Shower code, or 'SPO' for a sporadic. */
  shower: string;
  /** Entry speed, km/s (fast meteors look bluer-white and leave trains). */
  speed: number;
}

export interface MeteorSkyState {
  /** Solar longitude, degrees (`SkyEphemeris.sunLon`). */
  sunLon: number;
  /** Observer latitude (°) and local sidereal time (°). */
  latitude: number;
  lst: number;
  /** Naked-eye limiting magnitude at the zenith (7.6 pristine … 3.6 inner city; less in moonlight). */
  limitingMag: number;
  /** 0 day … 1 full night: meteors fade out through twilight. */
  darkness: number;
}

/** A small seeded PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEG = Math.PI / 180;
type V3 = [number, number, number];

function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= l; v[1] /= l; v[2] /= l;
  return v;
}

/** Rotate unit vector `v` about unit axis `k` by `a` radians (Rodrigues), into `out`. */
function rotate(v: V3, k: V3, a: number, out: V3): V3 {
  const c = Math.cos(a), s = Math.sin(a), d = (1 - c) * (k[0] * v[0] + k[1] * v[1] + k[2] * v[2]);
  const x = c * v[0] + s * (k[1] * v[2] - k[2] * v[1]) + d * k[0];
  const y = c * v[1] + s * (k[2] * v[0] - k[0] * v[2]) + d * k[1];
  const z = c * v[2] + s * (k[0] * v[1] - k[1] * v[0]) + d * k[2];
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}

/** Any unit vector perpendicular to `v`. */
function perpendicular(v: V3, out: V3): V3 {
  const ax = Math.abs(v[0]) < 0.9 ? 1 : 0;
  out[0] = ax ? 0 : -v[2]; out[1] = ax ? v[2] : 0; out[2] = ax ? -v[1] : v[0];
  return normalize(out);
}

export interface MeteorSpawnerOptions {
  /** Seed for the meteors' timing and paths (default: random). */
  seed?: number;
  /** Multiplier on the real rates (default 1). Games like 10–60: a meteor every few seconds on a shower night. */
  rate?: number;
  /** Sporadic ZHR under a dark sky (default 10). */
  sporadicZhr?: number;
}

/**
 * Turns the sky's state into meteors, at the real rates × `rate`, in real (wall) seconds. Call `update` every frame;
 * it returns the meteors that start this frame (none most frames).
 */
export class MeteorSpawner {
  rate: number;
  sporadicZhr: number;
  private readonly rnd: () => number;
  private readonly radiant: V3 = [0, 0, 0];
  private readonly out: Meteor[] = [];
  /** Per-source rates last frame (per hour), for HUDs: shower code → observed rate × `rate`. */
  readonly rates = new Map<string, number>();

  constructor(opts: MeteorSpawnerOptions = {}) {
    this.rate = opts.rate ?? 1;
    this.sporadicZhr = opts.sporadicZhr ?? 10;
    this.rnd = mulberry32(opts.seed ?? Math.floor(Math.random() * 2 ** 31));
  }

  /** Meteors starting in the next `dt` seconds. The returned array is reused. */
  update(dt: number, sky: MeteorSkyState): readonly Meteor[] {
    this.out.length = 0;
    this.rates.clear();
    if (dt <= 0 || this.rate <= 0 || sky.darkness <= 0.01) return this.out;
    // Twilight hides the faint ones first: take it off the limiting magnitude.
    const lm = sky.limitingMag - (1 - sky.darkness) * 6;
    for (const s of METEOR_SHOWERS) {
      const zhr = showerZhr(s, sky.sunLon);
      if (zhr < 0.2) continue;
      equatorialDirection(s.ra, s.dec, sky.latitude, sky.lst, this.radiant);
      const hr = observedRate(zhr, Math.asin(this.radiant[1]) / DEG, lm, s.r) * this.rate;
      if (hr <= 0) continue;
      this.rates.set(s.code, hr);
      this.emit(hr, dt, lm, s.r, s.speed, s.code, this.radiant);
    }
    // Sporadics come from everywhere but most from the apex (the Earth's way, 90° west of the sun on the ecliptic),
    // which rises around midnight: twice as many before dawn as in the evening.
    const apexLon = sky.sunLon - 90;
    const e = 23.44 * DEG, l = apexLon * DEG;
    const ra = Math.atan2(Math.sin(l) * Math.cos(e), Math.cos(l)) / DEG, dec = Math.asin(Math.sin(e) * Math.sin(l)) / DEG;
    equatorialDirection(ra, dec, sky.latitude, sky.lst, this.radiant);
    const apexAlt = this.radiant[1];
    const spoHr = this.sporadicZhr * (0.65 + 0.35 * apexAlt) / Math.pow(2.6, 6.5 - lm) * this.rate;
    this.rates.set('SPO', spoHr);
    this.emit(spoHr, dt, lm, 2.6, 20 + this.rnd() * 50, 'SPO', null);
    return this.out;
  }

  /** Make one meteor now (a scripted event): from `shower` (code) or sporadic, optionally with a set magnitude. */
  spawn(sky: MeteorSkyState, opts: { shower?: string; mag?: number } = {}): Meteor | null {
    const s = opts.shower ? METEOR_SHOWERS.find((x) => x.code === opts.shower) : undefined;
    let radiant: V3 | null = null;
    if (s) radiant = equatorialDirection(s.ra, s.dec, sky.latitude, sky.lst, this.radiant);
    for (let tries = 0; tries < 20; tries++) {
      const m = this.make(radiant, opts.mag ?? 1 - this.rnd() * 3, s?.speed ?? 20 + this.rnd() * 50, s?.code ?? 'SPO');
      if (m) return m;
    }
    return null;
  }

  private emit(perHour: number, dt: number, lm: number, r: number, speed: number, code: string, radiant: V3 | null): void {
    // Poisson: the chance of one in this frame (frames are far shorter than the gaps).
    let expected = (perHour / 3600) * dt;
    while (expected > 0) {
      if (this.rnd() < Math.min(1, expected)) {
        // Magnitude from the population: P(brighter than m) = r^(m − LM).
        const mag = lm + Math.log(Math.max(1e-9, this.rnd())) / Math.log(r);
        const m = this.make(radiant, mag, speed, code);
        if (m) this.out.push(m);
      }
      expected -= 1;
    }
  }

  private make(radiant: V3 | null, mag: number, speed: number, code: string): Meteor | null {
    const rnd = this.rnd;
    const start: V3 = [0, 0, 0], end: V3 = [0, 0, 0], axis: V3 = [0, 0, 0];
    let along: V3;
    let dRad: number;
    if (radiant) {
      // Distance from the radiant: rarely right next to it (short, slow), mostly 20–80°.
      dRad = (8 + 85 * Math.pow(rnd(), 0.8)) * DEG;
      perpendicular(radiant, axis);
      rotate(axis, radiant, rnd() * Math.PI * 2, axis); // random position angle round the radiant
      rotate(radiant, axis, dRad, start);
      along = axis; // keep rotating about the same axis: straight away from the radiant
    } else {
      // Sporadic: anywhere above 10°, any direction (more of them overhead, where the air is nearer).
      const z = 0.17 + 0.83 * Math.sqrt(rnd()), phi = rnd() * Math.PI * 2, rr = Math.sqrt(1 - z * z);
      start[0] = rr * Math.cos(phi); start[1] = z; start[2] = rr * Math.sin(phi);
      perpendicular(start, axis);
      rotate(axis, start, rnd() * Math.PI * 2, axis);
      along = axis;
      dRad = 90 * DEG;
    }
    if (start[1] < 0.09) return null; // below ~5°: behind the scenery and the haze
    const fore = Math.max(0.15, Math.sin(dRad));
    const lengthDeg = (4 + rnd() * 22) * fore * (mag < -2 ? 1.6 : 1);
    rotate(start, along, lengthDeg * DEG, end);
    if (end[1] < 0.02) {
      // It runs into the horizon: end it there.
      const t = (start[1] - 0.02) / Math.max(1e-6, start[1] - end[1]);
      for (let k = 0; k < 3; k++) end[k] = start[k] + (end[k] - start[k]) * t;
      normalize(end);
    }
    // Angular speed ~ v · sin(distance from the radiant) / 100 km of air; 59 km/s far from the radiant ≈ 30°/s.
    const degPerSec = 0.5 * speed * fore;
    const duration = Math.min(3, Math.max(0.18, lengthDeg / degPerSec)) * (mag < -3 ? 1.3 : 1);
    return { start, end, duration, mag, shower: code, speed };
  }
}

/** Naked-eye limiting magnitude at the zenith for a Bortle class (7.6 … 3.6), less ~2 under a high full moon. */
export function limitingMagnitude(bortle: number, moonGlow = 0): number {
  const b = Math.max(1, Math.min(9, bortle));
  return 7.6 - 0.5 * (b - 1) - 2.2 * Math.max(0, Math.min(1, moonGlow));
}
