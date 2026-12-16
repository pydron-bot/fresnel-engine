/**
 * Astronomy for the sky (6.16): where the sun, the moon and the stars are for a date, a time of day and a place on
 * Earth, and how much of the moon is lit. Pure maths, no three.js, allocation-free on the hot paths.
 *
 * - Sun: Meeus, *Astronomical Algorithms* (2nd ed.) ch. 25, low precision (~0.01°).
 * - Moon: Meeus ch. 47 with the larger periodic terms of tables 47.A / 47.B (~0.02° in longitude, ~0.01° in latitude;
 *   plenty, the moon's disc is 0.5° across) and topocentric parallax (up to ~1° near the horizon).
 * - Sidereal time: Meeus 12.4. Phase: Meeus ch. 48. Moon brightness: Allen's phase law.
 * - Frames: equatorial coordinates are of date for the sun and moon and J2000 for the star catalogue (the 0.36° of
 *   precession between them by 2026 is invisible). World vectors follow the engine's sky convention: +x east,
 *   +y up, −z north (`GameSky.sunAngles`: azimuth clockwise from north).
 */

const DEG = Math.PI / 180;

/** Julian Day of a JS time (ms since 1970 UTC). TT − UT (~70 s) is ignored: the moon moves 0.01° in that time. */
export function julianDay(ms: number): number {
  return ms / 86400000 + 2440587.5;
}

/**
 * ΔT = TT − UT, seconds. The sun and the moon move on Terrestrial Time; the sky turns on Universal Time. 69 s is
 * 0.01° of the moon's motion: it matters for eclipses. 1986–2000: Espenak & Meeus; 2000–2030: a line through the
 * measured values (63.8 s in 2000, 69.2 s in 2024: the Earth's spin sped up again after 2016, so Espenak's 2005–2050
 * polynomial, ~74 s for 2024, runs ahead); later, a slow rise to Espenak's long-term parabola.
 */
export function deltaT(jd: number): number {
  const y = 2000 + (jd - 2451544.5) / 365.25;
  if (y >= 2000 && y < 2030) return 63.8 + 0.23 * (y - 2000);
  if (y >= 2030 && y < 2050) { const t = y - 2030; return 70.7 + 0.3 * t + 0.005 * t * t; }
  if (y >= 1986 && y < 2000) {
    const t = y - 2000;
    return 63.86 + 0.3345 * t - 0.060374 * t * t + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5;
  }
  const u = (y - 1820) / 100;
  if (y >= 2050 && y < 2150) return -20 + 32 * u * u - 0.5628 * (2150 - y) + (78.7 - 93.03) * Math.max(0, 2150 - y) / 100;
  return -20 + 32 * u * u;
}

/** Julian Ephemeris Day (TT) of a Julian Day (UT). */
export function ephemerisDay(jd: number): number {
  return jd + deltaT(jd) / 86400;
}

/** Julian centuries since J2000.0. */
function centuries(jd: number): number {
  return (jd - 2451545.0) / 36525;
}

function wrap360(a: number): number {
  return ((a % 360) + 360) % 360;
}

/** Mean obliquity of the ecliptic, degrees (Meeus 22.2, to T). */
export function obliquity(jd: number): number {
  return 23.439291 - 0.0130042 * centuries(jd);
}

export interface EclipticPosition {
  /** Ecliptic longitude / latitude, degrees (of date). */
  lon: number;
  lat: number;
  /** Distance, km. */
  dist: number;
}

/** The sun's apparent geocentric ecliptic position (Meeus ch. 25, low precision). */
export function sunEcliptic(jd: number, out: EclipticPosition = { lon: 0, lat: 0, dist: 0 }): EclipticPosition {
  const T = centuries(jd);
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * DEG;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M)
    + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const e = 0.016708634 - 0.000042037 * T;
  const v = M + C * DEG;
  const R = (1.000001018 * (1 - e * e)) / (1 + e * Math.cos(v)); // AU
  const omega = (125.04 - 1934.136 * T) * DEG;
  out.lon = wrap360(L0 + C - 0.00569 - 0.00478 * Math.sin(omega));
  out.lat = 0;
  out.dist = R * 149597870.7;
  return out;
}

// Meeus table 47.A: D, M, M', F multipliers, Σl (1e-6 °), Σr (1e-3 km).
const MOON_LR: readonly number[] = [
  0, 0, 1, 0, 6288774, -20905355,
  2, 0, -1, 0, 1274027, -3699111,
  2, 0, 0, 0, 658314, -2955968,
  0, 0, 2, 0, 213618, -569925,
  0, 1, 0, 0, -185116, 48888,
  0, 0, 0, 2, -114332, -3149,
  2, 0, -2, 0, 58793, 246158,
  2, -1, -1, 0, 57066, -152138,
  2, 0, 1, 0, 53322, -170733,
  2, -1, 0, 0, 45758, -204586,
  0, 1, -1, 0, -40923, -129620,
  1, 0, 0, 0, -34720, 108743,
  0, 1, 1, 0, -30383, 104755,
  2, 0, 0, -2, 15327, 10321,
  0, 0, 1, 2, -12528, 0,
  0, 0, 1, -2, 10980, 79661,
  4, 0, -1, 0, 10675, -34782,
  0, 0, 3, 0, 10034, -23210,
  4, 0, -2, 0, 8548, -21636,
  2, 1, -1, 0, -7888, 24208,
  2, 1, 0, 0, -6766, 30824,
  1, 0, -1, 0, -5163, -8379,
  1, 1, 0, 0, 4987, -16675,
  2, -1, 1, 0, 4036, -12831,
  2, 0, 2, 0, 3994, -10445,
  4, 0, 0, 0, 3861, -11650,
  2, 0, -3, 0, 3665, 14403,
  0, 1, -2, 0, -2689, -7003,
  2, 0, -1, 2, -2602, 0,
  2, -1, -2, 0, 2390, 10056,
  1, 0, 1, 0, -2348, 6322,
  2, -2, 0, 0, 2236, -9884,
];

// Meeus table 47.B: D, M, M', F multipliers, Σb (1e-6 °).
const MOON_B: readonly number[] = [
  0, 0, 0, 1, 5128122,
  0, 0, 1, 1, 280602,
  0, 0, 1, -1, 277693,
  2, 0, 0, -1, 173237,
  2, 0, -1, 1, 55413,
  2, 0, -1, -1, 46271,
  2, 0, 0, 1, 32573,
  0, 0, 2, 1, 17198,
  2, 0, 1, -1, 9266,
  0, 0, 2, -1, 8822,
  2, -1, 0, -1, 8216,
  2, 0, -2, -1, 4324,
  2, 0, 1, 1, 4200,
  2, 1, 0, -1, -3359,
  2, -1, -1, 1, 2463,
  2, -1, 0, 1, 2211,
  2, -1, -1, -1, 2065,
  0, 1, -1, -1, -1870,
  4, 0, -1, -1, 1828,
  0, 1, 0, 1, -1794,
  0, 0, 0, 3, -1749,
  0, 1, -1, 1, -1565,
  1, 0, 0, 1, -1491,
  0, 1, 1, 1, -1475,
  0, 1, 1, -1, -1410,
  0, 1, 0, -1, -1344,
  1, 0, 0, -1, -1335,
  0, 0, 3, 1, 1107,
  4, 0, 0, -1, 1021,
  4, 0, -1, 1, 833,
];

/** The moon's geocentric ecliptic position (Meeus ch. 47, main terms). */
export function moonEcliptic(jd: number, out: EclipticPosition = { lon: 0, lat: 0, dist: 0 }): EclipticPosition {
  const T = centuries(jd);
  const Lp = 218.3164477 + 481267.88123421 * T - 0.0015786 * T * T;
  const D = (297.8501921 + 445267.1114034 * T - 0.0018819 * T * T) * DEG;
  const M = (357.5291092 + 35999.0502909 * T - 0.0001536 * T * T) * DEG;
  const Mp = (134.9633964 + 477198.8675055 * T + 0.0087414 * T * T) * DEG;
  const F = (93.272095 + 483202.0175233 * T - 0.0036539 * T * T) * DEG;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const A1 = (119.75 + 131.849 * T) * DEG;
  const A2 = (53.09 + 479264.29 * T) * DEG;
  const A3 = (313.45 + 481266.484 * T) * DEG;
  const LpR = Lp * DEG;

  let sl = 0, sr = 0, sb = 0;
  for (let i = 0; i < MOON_LR.length; i += 6) {
    const m = MOON_LR[i + 1];
    const arg = MOON_LR[i] * D + m * M + MOON_LR[i + 2] * Mp + MOON_LR[i + 3] * F;
    const e = m === 0 ? 1 : m === 1 || m === -1 ? E : E * E;
    sl += MOON_LR[i + 4] * e * Math.sin(arg);
    sr += MOON_LR[i + 5] * e * Math.cos(arg);
  }
  for (let i = 0; i < MOON_B.length; i += 5) {
    const m = MOON_B[i + 1];
    const arg = MOON_B[i] * D + m * M + MOON_B[i + 2] * Mp + MOON_B[i + 3] * F;
    const e = m === 0 ? 1 : m === 1 || m === -1 ? E : E * E;
    sb += MOON_B[i + 4] * e * Math.sin(arg);
  }
  sl += 3958 * Math.sin(A1) + 1962 * Math.sin(LpR - F) + 318 * Math.sin(A2);
  sb += -2235 * Math.sin(LpR) + 382 * Math.sin(A3) + 175 * Math.sin(A1 - F) + 175 * Math.sin(A1 + F)
    + 127 * Math.sin(LpR - Mp) - 115 * Math.sin(LpR + Mp);

  out.lon = wrap360(Lp + sl / 1e6);
  out.lat = sb / 1e6;
  out.dist = 385000.56 + sr / 1000;
  return out;
}

export interface Equatorial {
  /** Right ascension and declination, degrees. */
  ra: number;
  dec: number;
}

/** Ecliptic → equatorial (Meeus 13.3 / 13.4). */
export function eclipticToEquatorial(lon: number, lat: number, jd: number, out: Equatorial = { ra: 0, dec: 0 }): Equatorial {
  const eps = obliquity(jd) * DEG;
  const l = lon * DEG, b = lat * DEG;
  out.ra = wrap360(Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l)) / DEG);
  out.dec = Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l)) / DEG;
  return out;
}

/** Greenwich mean sidereal time, degrees (Meeus 12.4). */
export function greenwichSiderealTime(jd: number): number {
  const T = centuries(jd);
  return wrap360(280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000);
}

/**
 * The rotation from equatorial unit vectors `(cos δ cos α, cos δ sin α, sin δ)` to world directions for an observer at
 * `latitude` (°) with local sidereal time `lst` (°), as a column-major 3×3 (three's `Matrix3.fromArray` order).
 */
export function equatorialToWorld(latitude: number, lst: number, out: number[] = new Array(9)): number[] {
  const phi = latitude * DEG, t = lst * DEG;
  const sp = Math.sin(phi), cp = Math.cos(phi), st = Math.sin(t), ct = Math.cos(t);
  // Hour-angle frame h = Rz(−lst)·e; its axes in the world: x → the equator on the meridian Q = (0, cos φ, sin φ),
  // y → east E = (1, 0, 0), z → the celestial pole P = (0, sin φ, −cos φ). World = B·Rz(−lst), B = [Q E P].
  // Rz(−t) columns: (cos t, −sin t, 0), (sin t, cos t, 0), (0, 0, 1).
  // Column 0 = B·(ct, −st, 0) = ct·Q − st·E; column 1 = st·Q + ct·E; column 2 = P.
  out[0] = -st; out[1] = ct * cp; out[2] = ct * sp;
  out[3] = ct; out[4] = st * cp; out[5] = st * sp;
  out[6] = 0; out[7] = sp; out[8] = -cp;
  return out;
}

/** World direction (+x east, +y up, −z north) of an equatorial position for an observer. */
export function equatorialDirection(
  ra: number, dec: number, latitude: number, lst: number, out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const m = equatorialToWorld(latitude, lst, SCRATCH_M);
  const a = ra * DEG, d = dec * DEG;
  const ex = Math.cos(d) * Math.cos(a), ey = Math.cos(d) * Math.sin(a), ez = Math.sin(d);
  out[0] = m[0] * ex + m[3] * ey + m[6] * ez;
  out[1] = m[1] * ex + m[4] * ey + m[7] * ez;
  out[2] = m[2] * ex + m[5] * ey + m[8] * ez;
  return out;
}
const SCRATCH_M: number[] = new Array(9);

/** Fraction of the full moon's illuminance at phase angle `i` (°, 0 = full): Allen's law, 1 at full, ~0.09 at quarter. */
export function moonBrightness(phaseAngleDeg: number): number {
  const i = Math.min(180, Math.abs(phaseAngleDeg));
  return Math.pow(10, -0.4 * (0.026 * i + 4e-9 * i * i * i * i));
}

export interface SkyEphemeris {
  /** Julian Day of the instant. */
  jd: number;
  /** Local sidereal time, degrees. */
  lst: number;
  /** World unit vectors toward the sun and the (topocentric) moon. */
  sunDir: [number, number, number];
  moonDir: [number, number, number];
  /** Sun → moon elongation along the ecliptic, 0..360° (0 new, 90 first quarter, 180 full, 270 last quarter). */
  elongation: number;
  /** Phase angle (sun–moon–observer), degrees: 0 full, 180 new. */
  phaseAngle: number;
  /** Lit fraction of the disc, 0..1. */
  illumination: number;
  /** The synodic cycle 0..1 (0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter). */
  phase: number;
  /** Moon distance, km (its apparent size scales with 384400 / dist). */
  moonDistance: number;
  /** Column-major 3×3 from J2000 equatorial unit vectors to world (the star field's rotation). */
  celestial: number[];
  /** Geocentric apparent ecliptic longitude / latitude (°) of the sun and the moon (for eclipses), and the sun's distance (km). */
  sunLon: number;
  moonLon: number;
  moonLat: number;
  sunDistance: number;
  /** The real (topocentric) moon's world direction and distance, km, whatever `phaseOverride` says. */
  trueMoonDir: [number, number, number];
  trueMoonDistance: number;
}

export function createSkyEphemeris(): SkyEphemeris {
  return {
    jd: 0, lst: 0, sunDir: [0, 1, 0], moonDir: [0, 1, 0], elongation: 0, phaseAngle: 0, illumination: 0, phase: 0,
    moonDistance: 384400, celestial: new Array(9).fill(0),
    sunLon: 0, moonLon: 0, moonLat: 0, sunDistance: 149597870.7, trueMoonDir: [0, 1, 0], trueMoonDistance: 384400,
  };
}

const SUN_E: EclipticPosition = { lon: 0, lat: 0, dist: 0 };
const MOON_E: EclipticPosition = { lon: 0, lat: 0, dist: 0 };
const EQ: Equatorial = { ra: 0, dec: 0 };
const EARTH_RADIUS_KM = 6378.14;

/**
 * Sun, moon and sky rotation for an instant (`ms`, JS time) at `latitude` / `longitude` (°, east positive).
 * `phaseOverride` (0..1 synodic cycle) moves the moon along the ecliptic to that elongation from the sun.
 */
export function computeSkyEphemeris(
  ms: number, latitude: number, longitude: number, out: SkyEphemeris = createSkyEphemeris(), phaseOverride: number | null = null,
): SkyEphemeris {
  const jd = julianDay(ms);
  const lst = wrap360(greenwichSiderealTime(jd) + longitude);
  out.jd = jd;
  out.lst = lst;
  equatorialToWorld(latitude, lst, out.celestial);

  const jde = ephemerisDay(jd);
  sunEcliptic(jde, SUN_E);
  moonEcliptic(jde, MOON_E);
  // The sun's longitude is apparent (nutation and aberration); give the moon the same nutation in longitude so the
  // two agree to the arcsecond at an eclipse.
  MOON_E.lon = wrap360(MOON_E.lon - 0.00478 * Math.sin((125.04 - 1934.136 * centuries(jde)) * DEG));
  out.sunLon = SUN_E.lon;
  out.sunDistance = SUN_E.dist;
  out.moonLon = MOON_E.lon;
  out.moonLat = MOON_E.lat;
  eclipticToEquatorial(SUN_E.lon, 0, jde, EQ);
  equatorialDirection(EQ.ra, EQ.dec, latitude, lst, out.sunDir);
  eclipticToEquatorial(MOON_E.lon, MOON_E.lat, jde, EQ);
  equatorialDirection(EQ.ra, EQ.dec, latitude, lst, out.trueMoonDir);
  // Topocentric parallax: the moon sits lower by asin(R/Δ · cos alt) (up to ~0.95° at the horizon), and is nearer by
  // up to an Earth radius when high (its disc ~1.7 % bigger: it decides total against annular).
  {
    const d = out.trueMoonDir;
    const alt = Math.asin(Math.max(-1, Math.min(1, d[1])));
    const alt2 = alt - Math.asin((EARTH_RADIUS_KM / MOON_E.dist) * Math.cos(alt));
    const h = Math.hypot(d[0], d[2]) || 1;
    const c = Math.cos(alt2) / h;
    d[0] *= c; d[2] *= c; d[1] = Math.sin(alt2);
    out.trueMoonDistance = Math.sqrt(MOON_E.dist ** 2 + EARTH_RADIUS_KM ** 2 - 2 * MOON_E.dist * EARTH_RADIUS_KM * Math.sin(alt));
  }
  if (phaseOverride !== null) {
    // Move the moon along the ecliptic to that elongation (no latitude: a pinned phase never eclipses by itself).
    const lon = wrap360(SUN_E.lon + wrap360(phaseOverride * 360));
    eclipticToEquatorial(lon, MOON_E.lat, jde, EQ);
    equatorialDirection(EQ.ra, EQ.dec, latitude, lst, out.moonDir);
    const d = out.moonDir;
    const alt = Math.asin(Math.max(-1, Math.min(1, d[1])));
    const alt2 = alt - Math.asin((EARTH_RADIUS_KM / MOON_E.dist) * Math.cos(alt));
    const h = Math.hypot(d[0], d[2]) || 1;
    const c = Math.cos(alt2) / h;
    d[0] *= c; d[2] *= c; d[1] = Math.sin(alt2);
    MOON_E.lon = lon;
  } else {
    out.moonDir[0] = out.trueMoonDir[0]; out.moonDir[1] = out.trueMoonDir[1]; out.moonDir[2] = out.trueMoonDir[2];
  }

  // Phase (Meeus 48.2 / 48.3).
  const elong = wrap360(MOON_E.lon - SUN_E.lon);
  const cosPsi = Math.cos(MOON_E.lat * DEG) * Math.cos(elong * DEG);
  const psi = Math.acos(Math.max(-1, Math.min(1, cosPsi)));
  const i = Math.atan2(SUN_E.dist * Math.sin(psi), MOON_E.dist - SUN_E.dist * Math.cos(psi));
  out.elongation = elong;
  out.phaseAngle = i / DEG;
  out.illumination = (1 + Math.cos(i)) / 2;
  out.phase = elong / 360;
  out.moonDistance = MOON_E.dist;
  return out;
}

/** Name of a phase in the synodic cycle (0..1). */
export function moonPhaseName(phase: number): string {
  const p = ((phase % 1) + 1) % 1;
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return names[Math.floor(p * 8 + 0.5) % 8];
}
