/**
 * Planets and comets (6.19): where they are on the sky and how bright, for any date. Pure maths, no three.js.
 *
 * - Planets: JPL's Keplerian elements and rates ("Approximate Positions of the Planets", E. M. Standish, table 1,
 *   1800–2050; ~1′ for the inner planets, a few ′ for the outer ones; usable for centuries either side at lower
 *   precision), the Earth–Moon barycentre standing in for the Earth. Light time is ignored (Jupiter's 40 minutes is
 *   0.003°). Magnitudes: Meeus ch. 41 (Saturn with its rings' tilt).
 * - Comets: conic orbits (ellipse, parabola or hyperbola) from perihelion elements, magnitude
 *   `H + 5 log Δ + 2.5 n log r`, and tails pointing away from the sun: a straight ion tail and a curved dust tail that
 *   lags behind the orbit. A few great comets come built in; games add their own (a comet made up for the story is
 *   just another set of elements).
 * - Frame: geocentric J2000 equatorial unit vectors, the star catalogue's frame, so `SkyEphemeris.celestial` turns them
 *   to the world.
 */

const DEG = Math.PI / 180;
const J2000 = 2451545.0;
const OBLIQUITY_J2000 = 23.43928 * DEG;
/** Gaussian gravitational constant, degrees a day (n for a = 1 AU). */
const K_DEG = 0.9856076686;

type V3 = [number, number, number];

// a, e, I, L, ϖ (long. perihelion), Ω, and their rates per Julian century (Standish table 1, J2000 ecliptic).
const ELEMENTS: Record<string, readonly number[]> = {
  mercury: [0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593,
    0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
  venus: [0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255,
    0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418],
  earth: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0,
    0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0],
  mars: [1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891,
    0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
  jupiter: [5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909,
    -0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
  saturn: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448,
    -0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
  uranus: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503,
    -0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
};

export type PlanetName = 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn' | 'uranus';
export const PLANETS: readonly PlanetName[] = ['mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus'];

/** Colour temperature standing in for each planet's colour (B − V), K. Uranus is pale cyan, not a blackbody. */
export const PLANET_COLOR_K: Record<PlanetName, number> = {
  mercury: 5000, venus: 5900, mars: 3500, jupiter: 5400, saturn: 4700, uranus: 9500,
};

function wrap180(a: number): number {
  return ((((a + 180) % 360) + 360) % 360) - 180;
}

/** Solve Kepler's equation M = E − e sin E (radians). */
export function solveKepler(M: number, e: number): number {
  M = wrap180(M / DEG) * DEG;
  let E = e < 0.8 ? M : Math.PI * Math.sign(M || 1);
  for (let i = 0; i < 60; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-12) break;
  }
  return E;
}

/** Orbit-plane position (x toward perihelion) → J2000 ecliptic, given ω, Ω, i in radians. */
function orbitToEcliptic(xp: number, yp: number, w: number, node: number, inc: number, out: V3): V3 {
  const cw = Math.cos(w), sw = Math.sin(w), cn = Math.cos(node), sn = Math.sin(node), ci = Math.cos(inc), si = Math.sin(inc);
  out[0] = (cw * cn - sw * sn * ci) * xp + (-sw * cn - cw * sn * ci) * yp;
  out[1] = (cw * sn + sw * cn * ci) * xp + (-sw * sn + cw * cn * ci) * yp;
  out[2] = sw * si * xp + cw * si * yp;
  return out;
}

/** J2000 ecliptic → J2000 equatorial (in place). */
function eclipticToEquatorialVec(v: V3): V3 {
  const c = Math.cos(OBLIQUITY_J2000), s = Math.sin(OBLIQUITY_J2000);
  const y = v[1], z = v[2];
  v[1] = c * y - s * z;
  v[2] = s * y + c * z;
  return v;
}

/** Heliocentric J2000 ecliptic position of a planet (or 'earth'), AU. `jd` on TT (a minute either way is nothing). */
export function planetHeliocentric(name: PlanetName | 'earth', jd: number, out: V3 = [0, 0, 0]): V3 {
  const el = ELEMENTS[name];
  const T = (jd - J2000) / 36525;
  const a = el[0] + el[6] * T, e = el[1] + el[7] * T, I = (el[2] + el[8] * T) * DEG;
  const L = el[3] + el[9] * T, peri = el[4] + el[10] * T, node = el[5] + el[11] * T;
  const E = solveKepler((L - peri) * DEG, e);
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  return orbitToEcliptic(xp, yp, (peri - node) * DEG, node * DEG, I, out);
}

export interface BodyPosition {
  /** Geocentric J2000 equatorial unit vector. */
  dir: V3;
  /** Distances from the sun and the Earth, AU. */
  r: number;
  delta: number;
  /** Sun–body–Earth phase angle, degrees. */
  phase: number;
  /** Elongation from the sun as seen from Earth, degrees. */
  elongation: number;
  /** Apparent visual magnitude. */
  mag: number;
}

export function createBodyPosition(): BodyPosition {
  return { dir: [0, 0, 1], r: 1, delta: 1, phase: 0, elongation: 0, mag: 99 };
}

const EARTH: V3 = [0, 0, 0];
const P: V3 = [0, 0, 0];
// Saturn's north pole, J2000 equatorial (RA 40.589°, Dec 83.537°).
const SATURN_POLE: V3 = [
  Math.cos(83.537 * DEG) * Math.cos(40.589 * DEG), Math.cos(83.537 * DEG) * Math.sin(40.589 * DEG), Math.sin(83.537 * DEG),
];

function finishGeocentric(helio: V3, earth: V3, out: BodyPosition): void {
  const gx = helio[0] - earth[0], gy = helio[1] - earth[1], gz = helio[2] - earth[2];
  const delta = Math.hypot(gx, gy, gz);
  const r = Math.hypot(helio[0], helio[1], helio[2]);
  const R = Math.hypot(earth[0], earth[1], earth[2]);
  out.r = r;
  out.delta = delta;
  out.phase = Math.acos(Math.max(-1, Math.min(1, (r * r + delta * delta - R * R) / (2 * r * delta)))) / DEG;
  out.elongation = Math.acos(Math.max(-1, Math.min(1, (R * R + delta * delta - r * r) / (2 * R * delta)))) / DEG;
  out.dir[0] = gx / delta; out.dir[1] = gy / delta; out.dir[2] = gz / delta;
  eclipticToEquatorialVec(out.dir);
}

/** A planet's geocentric direction, distances and magnitude at Julian Day `jd`. */
export function planetPosition(name: PlanetName, jd: number, out: BodyPosition = createBodyPosition()): BodyPosition {
  planetHeliocentric('earth', jd, EARTH);
  planetHeliocentric(name, jd, P);
  finishGeocentric(P, EARTH, out);
  const i = out.phase, d = 5 * Math.log10(out.r * out.delta);
  switch (name) {
    case 'mercury': out.mag = -0.42 + d + 0.038 * i - 0.000273 * i * i + 0.000002 * i * i * i; break;
    case 'venus': out.mag = -4.4 + d + 0.0009 * i + 0.000239 * i * i - 0.00000065 * i * i * i; break;
    case 'mars': out.mag = -1.52 + d + 0.016 * i; break;
    case 'jupiter': out.mag = -9.4 + d + 0.005 * i; break;
    case 'saturn': {
      // Ring tilt toward the Earth: open rings add up to ~0.8 mag.
      const v = out.dir;
      const sinB = Math.abs(v[0] * SATURN_POLE[0] + v[1] * SATURN_POLE[1] + v[2] * SATURN_POLE[2]);
      out.mag = -8.88 + d + 0.044 * i - 2.6 * sinB + 1.25 * sinB * sinB;
      break;
    }
    case 'uranus': out.mag = -7.19 + d; break;
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ comets

export interface CometElements {
  name: string;
  /** Perihelion distance, AU; eccentricity (1 parabolic, > 1 hyperbolic). */
  q: number;
  e: number;
  /** Inclination, longitude of the ascending node, argument of perihelion: degrees, J2000 ecliptic. */
  i: number;
  node: number;
  peri: number;
  /** Time of perihelion passage, JS ms (UTC). */
  perihelion: number;
  /** Absolute magnitude H and activity slope n: m = H + 5 log Δ + 2.5 n log r. */
  H: number;
  n: number;
  /** Physical tail length at 1 AU from the sun, AU (default 0.2); it grows nearer the sun. */
  tail?: number;
  /** Dust to ion tail brightness, 0 (all gas, blue) … 1 (all dust, yellow-white). Default 0.6. */
  dust?: number;
  /**
   * Shown only this many days either side of perihelion (default 400). Keeps a periodic comet's elements to the one
   * apparition they describe (planets perturb the next return by months).
   */
  window?: number;
}

/** Is the comet within its apparition window at JS time `ms`? */
export function cometInWindow(c: CometElements, ms: number): boolean {
  return Math.abs(ms - c.perihelion) <= (c.window ?? 400) * 86400000;
}

/**
 * Built-in great comets, elements rounded from the JPL Small-Body Database. Each shows near its own apparition. Halley
 * has two entries: 1986, and 2061 (its 1986 orbit moved to the predicted perihelion of 2061 July 28).
 */
export const GREAT_COMETS: readonly CometElements[] = [
  { name: '1P/Halley (1986)', q: 0.58598, e: 0.96714, i: 162.262, node: 58.42, peri: 111.333, perihelion: Date.UTC(1986, 1, 9, 11), H: 5.5, n: 4, tail: 0.15, dust: 0.5 },
  { name: '1P/Halley (2061)', q: 0.59, e: 0.9670, i: 162.2, node: 59.1, peri: 112.2, perihelion: Date.UTC(2061, 6, 28), H: 5.5, n: 4, tail: 0.15, dust: 0.5 },
  { name: 'C/1995 O1 (Hale–Bopp)', q: 0.91411, e: 0.99511, i: 89.43, node: 282.47, peri: 130.59, perihelion: Date.UTC(1997, 3, 1, 3), H: -0.8, n: 4, tail: 0.35, dust: 0.65 },
  { name: 'C/2020 F3 (NEOWISE)', q: 0.29478, e: 0.99918, i: 128.94, node: 61.01, peri: 37.28, perihelion: Date.UTC(2020, 6, 3, 16), H: 6.0, n: 4, tail: 0.12, dust: 0.75 },
  { name: 'C/2023 A3 (Tsuchinshan–ATLAS)', q: 0.39143, e: 1.00011, i: 139.11, node: 21.56, peri: 308.49, perihelion: Date.UTC(2024, 8, 27, 18), H: 4.8, n: 4, tail: 0.15, dust: 0.8 },
];

export interface CometPosition extends BodyPosition {
  /** Geocentric J2000 directions of the ion tail's and the dust tail's far ends. */
  ionTip: V3;
  dustTip: V3;
  /** Apparent tail length (ion), degrees on the sky. */
  tailDegrees: number;
}

export function createCometPosition(): CometPosition {
  return { ...createBodyPosition(), ionTip: [0, 0, 1], dustTip: [0, 0, 1], tailDegrees: 0 };
}

const C_POS: V3 = [0, 0, 0];
const C_VEL: V3 = [0, 0, 0];
const TIP: V3 = [0, 0, 0];

/** Heliocentric position and velocity direction (ecliptic J2000, AU) of a comet at JS time `ms`. */
export function cometHeliocentric(c: CometElements, ms: number, pos: V3 = [0, 0, 0], vel: V3 = [0, 0, 0]): V3 {
  const t = (ms - c.perihelion) / 86400000;
  const e = c.e, q = c.q;
  let v: number, r: number;
  if (Math.abs(e - 1) < 1e-6) {
    // Barker's equation: s³ + 3s = W.
    const W = (3 * K_DEG * DEG * t) / Math.sqrt(2 * q * q * q);
    const Y = Math.cbrt(W / 2 + Math.sqrt((W * W) / 4 + 1));
    const s = Y - 1 / Y;
    v = 2 * Math.atan(s);
    r = q * (1 + s * s);
  } else if (e < 1) {
    const a = q / (1 - e);
    const M = K_DEG * DEG * t / Math.pow(a, 1.5);
    const E = solveKepler(M, e);
    v = 2 * Math.atan(Math.sqrt((1 + e) / (1 - e)) * Math.tan(E / 2));
    r = a * (1 - e * Math.cos(E));
  } else {
    const a = q / (e - 1);
    const M = K_DEG * DEG * t / Math.pow(a, 1.5);
    let H = Math.asinh(M / e);
    for (let k = 0; k < 60; k++) {
      const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1);
      H -= d;
      if (Math.abs(d) < 1e-12) break;
    }
    v = 2 * Math.atan(Math.sqrt((e + 1) / (e - 1)) * Math.tanh(H / 2));
    r = a * (e * Math.cosh(H) - 1);
  }
  const w = c.peri * DEG, node = c.node * DEG, inc = c.i * DEG;
  orbitToEcliptic(r * Math.cos(v), r * Math.sin(v), w, node, inc, pos);
  // Velocity direction in the orbit plane: (−sin v, e + cos v).
  orbitToEcliptic(-Math.sin(v), e + Math.cos(v), w, node, inc, vel);
  const l = Math.hypot(vel[0], vel[1], vel[2]) || 1;
  vel[0] /= l; vel[1] /= l; vel[2] /= l;
  return pos;
}

function toGeoDir(p: V3, earth: V3, out: V3): V3 {
  const x = p[0] - earth[0], y = p[1] - earth[1], z = p[2] - earth[2];
  const l = Math.hypot(x, y, z) || 1;
  out[0] = x / l; out[1] = y / l; out[2] = z / l;
  return eclipticToEquatorialVec(out);
}

/** A comet's head, tails and magnitude at JS time `ms`. */
export function cometPosition(c: CometElements, ms: number, out: CometPosition = createCometPosition()): CometPosition {
  const jd = ms / 86400000 + 2440587.5;
  planetHeliocentric('earth', jd, EARTH);
  cometHeliocentric(c, ms, C_POS, C_VEL);
  finishGeocentric(C_POS, EARTH, out);
  out.mag = c.H + 5 * Math.log10(out.delta) + 2.5 * c.n * Math.log10(out.r);
  // The tail grows toward the sun (more gas and dust released) and points away from it.
  const L = (c.tail ?? 0.2) * Math.min(3, Math.pow(1 / out.r, 1.5));
  const r = out.r;
  for (let k = 0; k < 3; k++) TIP[k] = C_POS[k] + (C_POS[k] / r) * L;
  toGeoDir(TIP, EARTH, out.ionTip);
  // Dust is pushed out more slowly: it trails the orbit, curved back from the anti-sun line (~25°) and shorter.
  const lag = 0.42;
  for (let k = 0; k < 3; k++) TIP[k] = C_POS[k] + ((C_POS[k] / r) * Math.cos(lag) - C_VEL[k] * Math.sin(lag)) * L * 0.8;
  toGeoDir(TIP, EARTH, out.dustTip);
  const d = out.dir, t = out.ionTip;
  out.tailDegrees = Math.acos(Math.max(-1, Math.min(1, d[0] * t[0] + d[1] * t[1] + d[2] * t[2]))) / DEG;
  return out;
}
