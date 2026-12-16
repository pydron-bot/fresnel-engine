/**
 * Eclipses (6.19): how much of the sun the moon covers for an observer, how deep the moon is in the Earth's shadow,
 * and when the next one comes. Pure maths on top of `astronomy.ts`, no three.js.
 *
 * - Solar: topocentric. Sun and moon semi-diameters from their distances (the moon's from where the observer stands:
 *   up to 1.7 % bigger overhead, which decides total against annular), their separation, then the eclipse magnitude
 *   (fraction of the sun's diameter covered) and obscuration (fraction of its area, two-circle overlap).
 * - Lunar: geocentric. The shadow's centre is the antisolar point; umbra and penumbra radii from the moon's and the
 *   sun's parallaxes and the sun's semi-diameter, enlarged 2 % for the atmosphere (Danjon's rule, as in Meeus ch. 54).
 * - Accuracy: the moon is good to ~0.01°, so contact times come out within a minute or two and the magnitude within
 *   ~0.02. Near the edge of a path of totality, "total" against "deep partial" is within the error.
 */
import {
  computeSkyEphemeris, createSkyEphemeris, eclipticToEquatorial, ephemerisDay, equatorialDirection, type SkyEphemeris,
} from './astronomy';

const DEG = Math.PI / 180;
const EARTH_RADIUS_KM = 6378.14;
const SUN_RADIUS_KM = 695700;
const MOON_RADIUS_KM = 1737.4;
const AU_KM = 149597870.7;

export type SolarEclipseType = 'none' | 'partial' | 'annular' | 'total';
export type LunarEclipseType = 'none' | 'penumbral' | 'partial' | 'total';

export interface SolarEclipseState {
  type: SolarEclipseType;
  /** Fraction of the sun's diameter covered (≥ 1 in totality); 0 when the discs don't touch. */
  magnitude: number;
  /** Fraction of the sun's disc area covered, 0..1. */
  obscuration: number;
  /** Centre separation, sun and moon semi-diameters, degrees (topocentric). */
  separation: number;
  sunRadius: number;
  moonRadius: number;
}

export interface LunarEclipseState {
  type: LunarEclipseType;
  /** Fraction of the moon's diameter inside the umbra (≥ 1 total); negative when outside. */
  umbralMagnitude: number;
  /** Fraction of the moon's diameter inside the penumbra. */
  penumbralMagnitude: number;
  /** Moon centre → shadow axis, and the umbra / penumbra / moon radii, degrees (geocentric). */
  separation: number;
  umbraRadius: number;
  penumbraRadius: number;
  moonRadius: number;
  /**
   * World unit vector at the moon, in its tangent plane, pointing toward the shadow's centre; with `separation` it
   * places the shadow on the drawn disc.
   */
  shadowToward: [number, number, number];
}

export function createSolarEclipseState(): SolarEclipseState {
  return { type: 'none', magnitude: 0, obscuration: 0, separation: 180, sunRadius: 0.2666, moonRadius: 0.259 };
}

export function createLunarEclipseState(): LunarEclipseState {
  return {
    type: 'none', umbralMagnitude: -1, penumbralMagnitude: -1, separation: 180, umbraRadius: 0.7, penumbraRadius: 1.25,
    moonRadius: 0.259, shadowToward: [0, 1, 0],
  };
}

/** Area of the intersection of two circles (radii r1, r2, centres d apart) over the area of circle 1. */
export function discOverlap(r1: number, r2: number, d: number): number {
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) return r2 >= r1 ? 1 : (r2 * r2) / (r1 * r1);
  const a = r1 * r1 * Math.acos((d * d + r1 * r1 - r2 * r2) / (2 * d * r1));
  const b = r2 * r2 * Math.acos((d * d + r2 * r2 - r1 * r1) / (2 * d * r2));
  const c = 0.5 * Math.sqrt((-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2));
  return (a + b - c) / (Math.PI * r1 * r1);
}

function angle(a: ArrayLike<number>, b: ArrayLike<number>): number {
  const d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // atan2 of |a×b| and a·b keeps precision at the arcsecond separations of an eclipse.
  const cx = a[1] * b[2] - a[2] * b[1], cy = a[2] * b[0] - a[0] * b[2], cz = a[0] * b[1] - a[1] * b[0];
  return Math.atan2(Math.hypot(cx, cy, cz), d) / DEG;
}

/** The solar eclipse as seen by the observer of `eph` (topocentric, from the real moon). */
export function solarEclipse(eph: SkyEphemeris, out: SolarEclipseState = createSolarEclipseState()): SolarEclipseState {
  const rs = Math.asin(SUN_RADIUS_KM / eph.sunDistance) / DEG;
  const rm = Math.asin(MOON_RADIUS_KM / eph.trueMoonDistance) / DEG;
  const sep = angle(eph.sunDir, eph.trueMoonDir);
  out.sunRadius = rs;
  out.moonRadius = rm;
  out.separation = sep;
  if (sep >= rs + rm) {
    out.type = 'none'; out.magnitude = 0; out.obscuration = 0;
    return out;
  }
  out.magnitude = (rs + rm - sep) / (2 * rs);
  out.obscuration = discOverlap(rs, rm, sep);
  out.type = sep <= rm - rs ? 'total' : sep <= rs - rm ? 'annular' : 'partial';
  return out;
}

const G_SHADOW: [number, number, number] = [0, 0, 0];
const G_MOON: [number, number, number] = [0, 0, 0];
const EQ = { ra: 0, dec: 0 };

/** The lunar eclipse (geocentric), with the shadow's direction on the sky of the observer at `latitude`. */
export function lunarEclipse(
  eph: SkyEphemeris, latitude: number, out: LunarEclipseState = createLunarEclipseState(),
): LunarEclipseState {
  const pm = Math.asin(EARTH_RADIUS_KM / eph.moonDistance) / DEG;
  const ps = (8.794 / 3600) * (AU_KM / eph.sunDistance);
  const s = Math.asin(SUN_RADIUS_KM / eph.sunDistance) / DEG;
  const rm = Math.asin(MOON_RADIUS_KM / eph.moonDistance) / DEG;
  const umbra = 1.02 * (0.99834 * pm - s + ps);
  const penumbra = 1.02 * (0.99834 * pm + s + ps);
  // The moon's latitude and its longitude from the antisolar point give the separation from the shadow's axis.
  const dl = (eph.moonLon - eph.sunLon - 180) * DEG;
  const b = eph.moonLat * DEG;
  const sep = Math.acos(Math.max(-1, Math.min(1, Math.cos(b) * Math.cos(dl)))) / DEG;
  out.separation = sep;
  out.umbraRadius = umbra;
  out.penumbraRadius = penumbra;
  out.moonRadius = rm;
  out.umbralMagnitude = (umbra + rm - sep) / (2 * rm);
  out.penumbralMagnitude = (penumbra + rm - sep) / (2 * rm);
  out.type = out.umbralMagnitude >= 1 ? 'total' : out.umbralMagnitude > 0 ? 'partial' : out.penumbralMagnitude > 0 ? 'penumbral' : 'none';
  // Where the shadow lies on the disc: both directions geocentric, the difference in the moon's tangent plane.
  if (out.type !== 'none' || sep < 3) {
    const jde = ephemerisDay(eph.jd);
    eclipticToEquatorial(eph.sunLon + 180, 0, jde, EQ);
    equatorialDirection(EQ.ra, EQ.dec, latitude, eph.lst, G_SHADOW);
    eclipticToEquatorial(eph.moonLon, eph.moonLat, jde, EQ);
    equatorialDirection(EQ.ra, EQ.dec, latitude, eph.lst, G_MOON);
    const k = G_SHADOW[0] * G_MOON[0] + G_SHADOW[1] * G_MOON[1] + G_SHADOW[2] * G_MOON[2];
    let x = G_SHADOW[0] - k * G_MOON[0], y = G_SHADOW[1] - k * G_MOON[1], z = G_SHADOW[2] - k * G_MOON[2];
    const l = Math.hypot(x, y, z);
    if (l > 1e-12) { x /= l; y /= l; z /= l; } else { x = 0; y = 1; z = 0; }
    out.shadowToward[0] = x; out.shadowToward[1] = y; out.shadowToward[2] = z;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ prediction

export interface EclipseEvent {
  kind: 'solar' | 'lunar';
  type: Exclude<SolarEclipseType, 'none'> | Exclude<LunarEclipseType, 'none'>;
  /** Time of greatest eclipse (JS ms, UTC): for solar, as seen from the observer; for lunar, geocentric. */
  maxMs: number;
  /** Solar: magnitude for the observer. Lunar: umbral magnitude (penumbral magnitude for a penumbral eclipse). */
  magnitude: number;
  /** Solar: obscuration for the observer. Lunar: 0. */
  obscuration: number;
  /** Is the sun (solar) or the moon (lunar) above the observer's horizon at greatest eclipse? */
  visible: boolean;
}

export interface FindEclipseOptions {
  /** Which kind to look for (default both). */
  kind?: 'solar' | 'lunar';
  /** Lunar: only eclipses with the moon up at greatest eclipse. Solar ones are always local and above the horizon. */
  visibleOnly?: boolean;
  /** Skip penumbral lunar eclipses (hard to see). Default false. */
  skipPenumbral?: boolean;
  /** Give up after this many years (default 30). */
  maxYears?: number;
}

const SYNODIC_DAYS = 29.530588853;
const DAY = 86400000;

/** Elongation of the moon from the sun, −180..180°, geocentric. */
function elongationAt(ms: number, eph: SkyEphemeris): number {
  computeSkyEphemeris(ms, 0, 0, eph);
  return ((eph.moonLon - eph.sunLon + 540) % 360) - 180;
}

/** The next instant after `fromMs` where the elongation is `target` (0 new moon, 180 full), to ~10 s. */
function nextSyzygy(fromMs: number, target: 0 | 180, eph: SkyEphemeris): number {
  const off = (ms: number) => {
    const e = elongationAt(ms, eph) - target;
    return ((e + 540) % 360) - 180; // −180..180, rising through 0 at the syzygy
  };
  let a = fromMs, fa = off(a);
  for (let i = 0; i < 70; i++) {
    const b = a + DAY * 0.5, fb = off(b);
    if (fa < 0 && fb >= 0 && fb - fa < 90) return refine(a, b, off);
    a = b; fa = fb;
  }
  return fromMs + SYNODIC_DAYS * DAY;
}

function refine(a: number, b: number, f: (ms: number) => number): number {
  for (let k = 0; k < 40 && b - a > 5000; k++) {
    const m = (a + b) / 2;
    if (f(m) < 0) a = m; else b = m;
  }
  return (a + b) / 2;
}

/** Golden-section minimum of `f` on [a, b]. */
function minimize(a: number, b: number, f: (x: number) => number, tol = 10000): number {
  const g = 0.6180339887;
  let c = b - g * (b - a), d = a + g * (b - a), fc = f(c), fd = f(d);
  while (b - a > tol) {
    if (fc < fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c); }
    else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d); }
  }
  return (a + b) / 2;
}

/**
 * The next eclipse after `fromMs` (JS ms) for an observer at `latitude` / `longitude` (°): solar eclipses where the
 * observer sees the sun partly covered, lunar eclipses anywhere the moon is up (or anywhere, without `visibleOnly`).
 * `null` if none within `maxYears`. ~1–5 ms a lunation searched.
 */
export function findNextEclipse(
  fromMs: number, latitude: number, longitude: number, opts: FindEclipseOptions = {},
): EclipseEvent | null {
  const eph = createSkyEphemeris();
  const sol = createSolarEclipseState();
  const lun = createLunarEclipseState();
  const end = fromMs + (opts.maxYears ?? 30) * 365.25 * DAY;
  const wantSolar = opts.kind !== 'lunar', wantLunar = opts.kind !== 'solar';
  let tNew = wantSolar ? nextSyzygy(fromMs, 0, eph) : Infinity;
  let tFull = wantLunar ? nextSyzygy(fromMs, 180, eph) : Infinity;
  while (Math.min(tNew, tFull) < end) {
    if (tNew <= tFull) {
      const t = tNew;
      tNew = nextSyzygy(t + 20 * DAY, 0, eph);
      computeSkyEphemeris(t, latitude, longitude, eph);
      if (Math.abs(eph.moonLat) > 1.6) continue; // no shadow touches the Earth
      // Local circumstances: the closest approach of the discs while the sun is up, within ±5 h of new moon.
      let best = Infinity, bestT = t;
      for (let dtm = -300; dtm <= 300; dtm += 4) {
        const ms = t + dtm * 60000;
        computeSkyEphemeris(ms, latitude, longitude, eph);
        if (eph.sunDir[1] < -0.005) continue;
        solarEclipse(eph, sol);
        if (sol.separation < best) { best = sol.separation; bestT = ms; }
      }
      if (best === Infinity) continue;
      const tm = minimize(bestT - 240000, bestT + 240000, (ms) => {
        computeSkyEphemeris(ms, latitude, longitude, eph);
        return solarEclipse(eph, sol).separation;
      }, 1000);
      computeSkyEphemeris(tm, latitude, longitude, eph);
      solarEclipse(eph, sol);
      if (sol.type === 'none' || eph.sunDir[1] < -0.005) continue;
      return { kind: 'solar', type: sol.type, maxMs: tm, magnitude: sol.magnitude, obscuration: sol.obscuration, visible: true };
    } else {
      const t = tFull;
      tFull = nextSyzygy(t + 20 * DAY, 180, eph);
      computeSkyEphemeris(t, latitude, longitude, eph);
      if (Math.abs(eph.moonLat) > 1.7) continue;
      const tm = minimize(t - 4 * 3600000, t + 4 * 3600000, (ms) => {
        computeSkyEphemeris(ms, latitude, longitude, eph);
        return lunarEclipse(eph, latitude, lun).separation;
      });
      computeSkyEphemeris(tm, latitude, longitude, eph);
      lunarEclipse(eph, latitude, lun);
      if (lun.type === 'none' || (opts.skipPenumbral && lun.type === 'penumbral')) continue;
      const visible = eph.trueMoonDir[1] > 0;
      if (opts.visibleOnly && !visible) continue;
      return {
        kind: 'lunar', type: lun.type, maxMs: tm, obscuration: 0, visible,
        magnitude: lun.type === 'penumbral' ? lun.penumbralMagnitude : lun.umbralMagnitude,
      };
    }
  }
  return null;
}
