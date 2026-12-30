/**
 * The night sky (6.16): the real stars, the Milky Way and a phased moon, drawn with the Hillaire sky dome.
 *
 * - **Stars**: the Yale Bright Star Catalogue (9096 stars to V ≈ 8, `starCatalog.ts`), each a camera-facing quad a few
 *   pixels across with a Gaussian point-spread, coloured from its temperature (Planckian locus, desaturated as the
 *   dark-adapted eye sees them). A star shows when it beats the sky behind it: its magnitude is compared with a
 *   limiting magnitude taken from the sky-view LUT's luminance in its direction (plus moonlight scattered in the air),
 *   so they come out one by one through twilight, the brightest first, later near the bright horizon, and fewer on a
 *   moonlit night. Atmospheric extinction by air mass (Kasten–Young) dims and reddens them toward the horizon, where
 *   they also twinkle hardest. The mesh rotates with the sky (local sidereal time and latitude).
 * - **Milky Way**: procedural, laid on the true galactic plane — the bright bulge in Sagittarius, the Cygnus star
 *   clouds, the Great Rift's dust, the faint anticentre and the Magellanic Clouds — only where the sky is dark.
 * - **Moon**: a sphere lit from the sun's direction with the real phase angle, so the bright limb always faces the
 *   sun and the terminator tilts as the moon crosses the sky. Lommel–Seeliger reflectance (the moon is not Lambertian:
 *   a full moon is evenly bright to its limb) with an opposition surge, earthshine on the dark side (strongest at a
 *   thin crescent, when the Earth seen from the moon is nearly full), the near side's maria and the rays of Tycho and
 *   Copernicus (baked once, procedurally, at their selenographic positions), oriented with lunar north toward the
 *   celestial pole. By day it is a pale disc on the blue; at night bright, with an aureole and a moonlit sky.
 *
 * Everything is on the NO_DEPTH layer and drawn just after the dome (render order −999), so the scene paints over it
 * and the clouds composite over it like any other sky pixel. Zero downloads.
 */
import * as THREE from 'three/webgpu';
import { bakeOnce } from '../core/bakeOnce';
import {
  abs, acos, asin, atan, attribute, cameraProjectionMatrix, clamp, cos, cross, dot, exp, float, Fn, fwidth, length,
  log2, max, min, mix, modelViewMatrix, modelWorldMatrix, mx_fractal_noise_float, normalize, positionGeometry, pow,
  screenSize, If, select, sin, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { keepSceneVelocity } from '../post/velocity';
import { decodeStarCatalog } from './starCatalog';
import { moonBrightness } from '../../world/astronomy';
import { discOverlap, type LunarEclipseState } from '../../world/eclipses';
import type { Meteor } from '../../world/meteors';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Mean semi-diameter of the moon at 384 400 km, radians (0.259°). */
const MOON_SEMI_DIAMETER = Math.asin(1737.4 / 384400);

/**
 * Radius of the sun's disc as the dome draws it, radians (~0.98°, the middle of its soft edge: games draw the sun
 * ~3.7× its real 0.27°). In an eclipse the moon is drawn to the same scale over it, so the discs keep their real ratio.
 */
export const SUN_DRAWN_RADIUS = Math.acos(0.999855);

/** A planet for the night sky (J2000 equatorial direction, visual magnitude, colour temperature). */
export interface NightSkyPlanet {
  dir: ArrayLike<number>;
  mag: number;
  kelvin: number;
}

/** A comet for the night sky: head and tail tips as J2000 equatorial directions (see `world/solarSystem`). */
export interface NightSkyComet {
  dir: ArrayLike<number>;
  ionTip: ArrayLike<number>;
  dustTip: ArrayLike<number>;
  mag: number;
  /** 0 gas … 1 dust (default 0.6). */
  dust?: number;
}

/** What the dome needs of a solar eclipse (GameSky fills it; the moon's drawn place and size come in `moonDir`, `moonScale`). */
export interface NightSkySolarEclipse {
  /** Fraction of the sun's area covered, 0..1: dims the sky and the sun's halo. */
  obscuration: number;
  /** 0 … 1 as the moon nears the sun: the sun's soft disc becomes a crisp, limb-darkened one the moon can cover. */
  near: number;
  /** 0 … 1 through totality: the corona, prominences and the 360° sunset round the horizon. */
  totality: number;
}

/** What the night sky needs each frame (GameSky fills it from `world/astronomy`). */
export interface NightSkyUpdate {
  /** Sun direction as the dome draws it (world, unit). */
  sunDir: THREE.Vector3;
  /** 0 day … 1 night (GameSky's `night`). */
  night: number;
  /** Seconds, for the twinkle. */
  time: number;
  /** World unit vector toward the moon. */
  moonDir: THREE.Vector3;
  /** Sun–moon–observer angle, degrees (0 full, 180 new). */
  phaseAngle: number;
  /** Moon distance, km (apparent size). Default 384 400. */
  moonDistance?: number;
  /** Column-major 3×3, J2000 equatorial → world (the star field's rotation). */
  celestial: ArrayLike<number>;
  /** Multipliers (default 1): star brightness, Milky Way, moon disc size. */
  starBrightness?: number;
  milkyWay?: number;
  moonScale?: number;
  /**
   * Light pollution on the Bortle scale, 1 (pristine desert: stars to magnitude 7.6, the Milky Way casts shadows) …
   * 9 (inner city: an orange-grey sky, stars to ~3.6, a few dozen visible). Default 3 (rural).
   */
  lightPollution?: number;
  /** Azimuth (° clockwise from north) of a town's light dome on the horizon; `null` / omitted = glow all round. */
  lightDomeAzimuth?: number | null;
  /** 6.19 — planets to draw (empty / omitted: none). */
  planets?: readonly NightSkyPlanet[];
  /** Planet brightness multiplier (0 hides them). Default 1. */
  planetBrightness?: number;
  /** 6.19 — comets to draw (up to {@link MAX_COMETS}). */
  comets?: readonly NightSkyComet[];
  /** 6.19 — a solar eclipse in progress (omit or null: none). */
  solarEclipse?: NightSkySolarEclipse | null;
  /** 6.19 — a lunar eclipse in progress (`world/eclipses`; omit, null or type 'none': none). */
  lunarEclipse?: LunarEclipseState | null;
}

/** Most comets drawn at once. */
export const MAX_COMETS = 4;
/** Meteors in flight at once (the oldest is replaced). */
export const MAX_METEORS = 24;

export interface NightSkySystem {
  /** The star field (NO_DEPTH layer, drawn after the dome). Follows the camera like the dome. */
  stars: THREE.Mesh;
  /** 6.19 — the planets (the stars' material, a handful of quads moved every update). */
  planets: THREE.Mesh;
  /** 6.19 — meteors in flight (a pool of {@link MAX_METEORS} streaks, drawn after the stars). */
  meteors: THREE.Mesh;
  /** 6.19 — comets: coma, ion tail and dust tail strips. */
  comets: THREE.Mesh;
  /** 6.19 — launch a meteor (world directions; its clock starts now). */
  addMeteor(m: Meteor): void;
  /** 6.19 — meteors still in flight or leaving a train. */
  readonly meteorsInFlight: number;
  /** 6.19 — multiplier for the sky behind everything (the sky-view LUT, the sun's halo): < 1 in a solar eclipse. */
  skyDim: N;
  /**
   * 6.19 — the sun's core for direction `dir`: the dome's soft disc `soft`, turned crisp and limb-darkened as the
   * moon nears, and covered by the moon's disc.
   */
  sunCore(dir: N, sunDir: N, soft: N): N;
  /** The moon's lunar albedo map (selenographic equirectangular; R albedo, G relief). */
  moonTexture: THREE.DataTexture;
  /** Moon disc, aureole and moonlit sky, and the Milky Way, for direction `dir` (add to the dome's colour). */
  domeColor(dir: N): N;
  /** Moon brightness 0..1 this frame (Allen's law × above-horizon fade, × a lunar eclipse), for the scene's moonlight. */
  readonly moonLight: number;
  update(p: NightSkyUpdate): void;
  /** 6.19 — advance the meteors' clock by `dt` wall-clock seconds (every frame, even when the sky's clock is paused). */
  tickMeteors(dt: number): void;
  /** Centre the star field on the camera at radius `radius` (the dome's radius). */
  place(cameraPos: THREE.Vector3, radius: number): void;
  dispose(): void;
}

// ------------------------------------------------------------------------------------------------ lunar albedo map

/** Near-side maria (selenographic latitude, longitude, radius, all degrees); several blobs make the big ones. */
const MARIA: readonly [number, number, number][] = [
  // Oceanus Procellarum
  [20, -57, 20], [5, -52, 13], [34, -52, 13], [-4, -42, 9], [12, -66, 12], [28, -66, 10],
  [33, -16, 18], // Imbrium
  [28, 17.5, 10.5], // Serenitatis
  [8.5, 31.4, 12], [14, 23, 6], // Tranquillitatis
  [17, 59, 8.5], // Crisium
  [-7.8, 51.3, 9.5], [-2, 46, 6], // Fecunditatis
  [-15, 35, 5.5], // Nectaris
  [-21, -17, 10], // Nubium
  [-24, -39, 6.5], // Humorum
  [57, -25, 5.5], [56, -5, 5.5], [56, 15, 5], [55, 32, 4.5], [52, -40, 4.5], // Frigoris
  [13, 3.6, 4], // Vaporum
  [2.4, 1, 3], // Sinus Medii
  [-10, -23, 6], // Cognitum
  [7.5, -31, 6], // Insularum
  [44, -32, 4], // Sinus Iridum
  [38, 29, 5], // Lacus Somniorum
  [-1.3, 87, 5], [13, 86, 5], [-38.9, 90, 8], // Smythii, Marginis, Australe
  [-19, -93, 5], // Orientale (on the limb)
];

/** Ray craters: lat, lon, crater radius, ray length (deg), brightness, ray count. */
const RAYED: readonly [number, number, number, number, number, number][] = [
  [-43.3, -11.2, 1.4, 38, 0.55, 14], // Tycho
  [9.6, -20.1, 1.6, 16, 0.35, 12], // Copernicus
  [8.1, -38, 0.8, 10, 0.3, 9], // Kepler
  [23.7, -47.4, 0.7, 5, 0.45, 6], // Aristarchus (the brightest spot on the moon)
  [-2.8, 82, 0.8, 9, 0.25, 8], // Langrenus region
  [21.2, 59.7, 0.7, 7, 0.22, 7], // Proclus
];

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}
/** `hash` at whole numbers, remembered: a bake asks for the same few thousand over and over. */
const LATTICE = 1 << 18;
const LATTICE_HALF = LATTICE >> 1;
let lattice: Float64Array | null = null;
function ensureLattice(): Float64Array {
  return lattice ?? (lattice = new Float64Array(LATTICE).fill(-1));
}
function latticeHash(n: number, lat: Float64Array): number {
  const i = n + LATTICE_HALF;
  if ((i >>> 0) >= LATTICE) return hash(n);
  const v = lat[i];
  return v >= 0 ? v : (lat[i] = hash(n));
}
function vnoise(x: number, y: number, lat: Float64Array): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const base = xi * 57 + yi * 131;
  const a = latticeHash(base, lat), b = latticeHash(base + 57, lat), c = latticeHash(base + 131, lat), d = latticeHash(base + 188, lat);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, oct: number, lat: Float64Array): number {
  let s = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f + o * 13.1, y * f - o * 7.7, lat); a *= 0.5; f *= 2.1; }
  return s;
}
/** `arc`'s distance from every texel of a map to fixed spots, its sines and cosines worked out once. */
function distances(spots: readonly (readonly [number, number, number])[], reach: number, width: number, latOf: (j: number) => number, lonOf: (i: number) => number) {
  const r = Math.PI / 180;
  const s2 = spots.map(([lat]) => Math.sin(lat * r)), c2 = spots.map(([lat]) => Math.cos(lat * r));
  const cosDl = spots.map(([, lon]) => Float64Array.from({ length: width }, (_, i) => Math.cos((lon - lonOf(i)) * r)));
  // Too far to matter, with a margin, before the arc cosine.
  const least = spots.map(([, , size]) => Math.cos(Math.min(180, size * reach) * r) - 1e-9);
  let s1 = 0, c1 = 0;
  return {
    row(j: number): void { s1 = Math.sin(latOf(j) * r); c1 = Math.cos(latOf(j) * r); },
    /** Degrees from column `i` of the row to spot `k`, or Infinity past its size × `reach`. */
    to(k: number, i: number): number {
      const c = s1 * s2[k] + c1 * c2[k] * cosDl[k][i];
      return c < least[k] ? Infinity : Math.acos(Math.max(-1, Math.min(1, c))) / r;
    },
  };
}

/** Bake the lunar albedo / relief map (selenographic equirectangular, row 0 = south pole). Seconds on a slow CPU: baked once a page (`bakeOnce`), each call a texture of its own on those pixels. */
export function bakeMoonTexture(width = 512, height = 256): THREE.DataTexture {
  return bakeOnce(`moon:${width}x${height}`, () => bakeMoonTextureUncached(width, height));
}

function bakeMoonTextureUncached(width = 512, height = 256): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  // Small craters: random over the sphere, denser in the highlands (the maria are younger, smoother).
  const craters: [number, number, number][] = [];
  for (let i = 0; i < 700; i++) {
    const lat = (Math.asin(hash(i * 3.1) * 2 - 1) * 180) / Math.PI, lon = hash(i * 7.3) * 360 - 180;
    craters.push([lat, lon, 0.4 + Math.pow(hash(i * 11.9), 3) * 4.5]);
  }
  const rays = RAYED.map(([, , , , , n], ci) => Array.from({ length: n }, (_, k) => (k / n) * Math.PI * 2 + (hash(ci * 31 + k) - 0.5) * 0.7));
  const latOf = (j: number): number => -90 + ((j + 0.5) / height) * 180;
  const lonOf = (i: number): number => -180 + ((i + 0.5) / width) * 360;
  const toMare = distances(MARIA, 1.6, width, latOf, lonOf);
  // Scatter each crater only across its own lat/lon bounding box (~100x fewer great-circle checks).
  const cAlbedo = new Float32Array(width * height);
  const cRelief = new Float32Array(width * height);
  const deg = Math.PI / 180;
  for (let k = 0; k < craters.length; k++) {
    const [clat, clon, cr] = craters[k];
    const maxD = cr * 1.3;
    const minCos = Math.cos(Math.min(180, maxD) * deg) - 1e-9;
    const s2 = Math.sin(clat * deg), c2 = Math.cos(clat * deg);
    const j0 = Math.max(0, Math.floor(((clat - maxD + 90) / 180) * height));
    const j1 = Math.min(height - 1, Math.ceil(((clat + maxD + 90) / 180) * height));
    const polar = Math.abs(clat) + maxD >= 89.5;
    for (let j = j0; j <= j1; j++) {
      const lat = latOf(j);
      if (Math.abs(lat - clat) > maxD) continue;
      const s1 = Math.sin(lat * deg), c1 = Math.cos(lat * deg);
      const lonSpan = polar ? 180 : Math.min(180, maxD / Math.max(0.05, Math.cos(Math.max(Math.abs(lat), Math.abs(clat)) * deg)) + 1.5);
      const rowOff = j * width;
      const di = Math.ceil((lonSpan / 360) * width);
      const ic = Math.floor(((clon + 180) / 360) * width);
      const span = di * 2 + 1 >= width ? width : di * 2 + 1;
      const iStart = span === width ? 0 : ic - di;
      for (let s = 0; s < span; s++) {
        const i = ((iStart + s) % width + width) % width;
        const c = s1 * s2 + c1 * c2 * Math.cos((clon - lonOf(i)) * deg);
        if (c < minCos) continue;
        const d = Math.acos(Math.max(-1, Math.min(1, c))) / deg;
        if (d > maxD) continue;
        const t = d / cr;
        const idx = rowOff + i;
        cAlbedo[idx] += t < 0.8 ? -0.05 : 0.07 * (1 - Math.abs(t - 1) / 0.3);
        cRelief[idx] += (t < 0.85 ? -0.25 : 0.2) * (1 - THREE.MathUtils.smoothstep(t, 0.9, 1.3));
      }
    }
  }
  const lat = ensureLattice();
  const rayWeights = rays.map((arr, ci) => Float64Array.from(arr, (a) => 0.45 + 0.55 * hash(ci * 7 + a * 13)));
  const rayS2 = RAYED.map(([clat]) => Math.sin(clat * deg));
  const rayC2 = RAYED.map(([clat]) => Math.cos(clat * deg));
  const rayCosDl = RAYED.map(([, clon]) => Float64Array.from({ length: width }, (_, i) => Math.cos((lonOf(i) - clon) * deg)));
  const raySinDl = RAYED.map(([, clon]) => Float64Array.from({ length: width }, (_, i) => Math.sin((lonOf(i) - clon) * deg)));
  const rayMinCos = RAYED.map(([, , , len]) => Math.cos(Math.min(180, len * 1.2) * deg) - 1e-9);
  const makeOctTable = (len: number, scale: number, oct: number, shift: number, mul: number, vals: Float64Array) => {
    const bx = new Int32Array(len * oct), u = new Float64Array(len * oct);
    let f = 1;
    for (let o = 0; o < oct; o++) {
      const off = o * len, sh = o * shift;
      for (let k = 0; k < len; k++) {
        const p = vals[k] * scale * f + sh;
        const pi = Math.floor(p), fp = p - pi;
        bx[off + k] = pi * mul;
        u[off + k] = fp * fp * (3 - 2 * fp);
      }
      f *= 2.1;
    }
    return { bx, u };
  };
  const nxs = new Float64Array(width), nys = new Float64Array(height);
  for (let i = 0; i < width; i++) nxs[i] = lonOf(i) / 9;
  for (let j = 0; j < height; j++) nys[j] = latOf(j) / 9;
  const hx = makeOctTable(width, 4, 4, 13.1, 57, nxs), hy = makeOctTable(height, 4, 4, -7.7, 131, nys);
  const rx = makeOctTable(width, 9, 3, 13.1, 57, nxs), ry = makeOctTable(height, 9, 3, -7.7, 131, nys);
  const mareIdx = new Int32Array(MARIA.length);
  const mareDist = new Float64Array(MARIA.length);
  for (let j = 0; j < height; j++) {
    const latDeg = latOf(j);
    const sLat = Math.sin(latDeg * deg), cLat = Math.cos(latDeg * deg);
    toMare.row(j);
    const rowOff = j * width;
    const ny = nys[j];
    const hy0 = hy.bx[j], hy1 = hy.bx[height + j], hy2 = hy.bx[2 * height + j], hy3 = hy.bx[3 * height + j];
    const hv0 = hy.u[j], hv1 = hy.u[height + j], hv2 = hy.u[2 * height + j], hv3 = hy.u[3 * height + j];
    const ry0 = ry.bx[j], ry1 = ry.bx[height + j], ry2 = ry.bx[2 * height + j];
    const rv0 = ry.u[j], rv1 = ry.u[height + j], rv2 = ry.u[2 * height + j];
    for (let i = 0; i < width; i++) {
      const lon = lonOf(i);
      const nx = nxs[i];
      // Only compute mare edge noise when at least one mare is within 1.6× radius, and mottled albedo when mare > 0.
      let mareHits = 0;
      for (let k = 0; k < MARIA.length; k++) {
        const mr = MARIA[k][2];
        const d = toMare.to(k, i);
        if (d > mr * 1.6) continue;
        mareIdx[mareHits] = k;
        mareDist[mareHits] = d;
        mareHits++;
      }
      let mare = 0;
      if (mareHits > 0) {
        const edgeN = fbm(nx * 1.7, ny * 1.7, 4, lat) - 0.5;
        for (let h = 0; h < mareHits; h++) {
          const mr = MARIA[mareIdx[h]][2];
          mare = Math.max(mare, 1 - THREE.MathUtils.smoothstep(mareDist[h] + edgeN * mr * 0.45, mr * 0.7, mr * 1.12));
        }
      }
      // Highland brightness and texture (using row/column precomputed octave tables); maria darker, slightly mottled.
      let b, a, bb, c, d, u, s = 0;
      b = hx.bx[i] + hy0; u = hx.u[i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.5 * (a + (bb - a) * u + (c - a) * hv0 + (a - bb - c + d) * u * hv0);
      b = hx.bx[width + i] + hy1; u = hx.u[width + i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.25 * (a + (bb - a) * u + (c - a) * hv1 + (a - bb - c + d) * u * hv1);
      b = hx.bx[2 * width + i] + hy2; u = hx.u[2 * width + i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.125 * (a + (bb - a) * u + (c - a) * hv2 + (a - bb - c + d) * u * hv2);
      b = hx.bx[3 * width + i] + hy3; u = hx.u[3 * width + i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.0625 * (a + (bb - a) * u + (c - a) * hv3 + (a - bb - c + d) * u * hv3);
      const hi = 0.92 + (s - 0.5) * 0.22;
      const w = 1 - mare * 0.75;
      let albedo = (mare > 0 ? hi + (0.5 + (fbm(nx * 2.5 + 40, ny * 2.5, 3, lat) - 0.5) * 0.14 - hi) * mare : hi) + cAlbedo[rowOff + i] * w;
      s = 0;
      b = rx.bx[i] + ry0; u = rx.u[i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.5 * (a + (bb - a) * u + (c - a) * rv0 + (a - bb - c + d) * u * rv0);
      b = rx.bx[width + i] + ry1; u = rx.u[width + i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.25 * (a + (bb - a) * u + (c - a) * rv1 + (a - bb - c + d) * u * rv1);
      b = rx.bx[2 * width + i] + ry2; u = rx.u[2 * width + i]; a = latticeHash(b, lat); bb = latticeHash(b + 57, lat); c = latticeHash(b + 131, lat); d = latticeHash(b + 188, lat);
      s += 0.125 * (a + (bb - a) * u + (c - a) * rv2 + (a - bb - c + d) * u * rv2);
      const relief = 0.5 + (s - 0.5) * 0.6 * (1 - mare * 0.7) + cRelief[rowOff + i] * w;
      // Ray systems (precomputed spherical trig + ray weights; exact match with `arc`).
      for (let ci = 0; ci < RAYED.length; ci++) {
        const [clat, , cr, len, bright] = RAYED[ci];
        const maxRay = len * 1.2;
        if (Math.abs(latDeg - clat) > maxRay) continue;
        const c2 = rayC2[ci], s2 = rayS2[ci], cosDl = rayCosDl[ci][i];
        const cc = s2 * sLat + c2 * cLat * cosDl;
        if (cc < rayMinCos[ci]) continue;
        const d = Math.acos(Math.max(-1, Math.min(1, cc))) / deg;
        if (d > maxRay) continue;
        if (d < cr * 1.6) { albedo += bright * 1.2 * (1 - d / (cr * 1.6)); continue; }
        const brg = Math.atan2(raySinDl[ci][i] * cLat, c2 * sLat - s2 * cLat * cosDl);
        let s = 0;
        const rayAngles = rays[ci];
        const weights = rayWeights[ci];
        const invDenom = 1 / (0.25 + d * 0.035);
        for (let ri = 0; ri < rayAngles.length; ri++) {
          let da = Math.abs(brg - rayAngles[ri]);
          if (da > Math.PI) da = Math.PI * 2 - da;
          const perp = Math.sin(da > Math.PI / 2 ? Math.PI / 2 : da) * d;
          s = Math.max(s, Math.exp(-(perp * perp) * invDenom) * weights[ri]);
        }
        albedo += bright * 0.7 * s * Math.exp(-d / (len * 0.45)) * (0.4 + 0.9 * vnoise(d * 1.3, ci * 5 + brg * 3, lat));
        albedo += bright * 0.35 * Math.exp(-(d - cr) / 1.5); // ejecta blanket
      }
      const o = (j * width + i) * 4;
      data[o] = Math.round(Math.max(0, Math.min(1, albedo / 1.5)) * 255);
      data[o + 1] = Math.round(Math.max(0, Math.min(1, relief)) * 255);
      data[o + 2] = Math.round(mare * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.NoColorSpace;
  tex.name = 'Lunar albedo';
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------------------------------------ star colours

/** Linear sRGB of a blackbody at `kelvin`, luminance 1 (Kim et al. Planckian-locus fit, 1667–25000 K). */
export function blackbodyRgb(kelvin: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
  const T = Math.max(1667, Math.min(25000, kelvin));
  const t = 1e3 / T, t2 = t * t, t3 = t2 * t;
  const x = T <= 4000
    ? -0.2661239 * t3 - 0.2343589 * t2 + 0.8776956 * t + 0.17991
    : -3.0258469 * t3 + 2.1070379 * t2 + 0.2226347 * t + 0.24039;
  const x2 = x * x, x3 = x2 * x;
  const y = T <= 2222
    ? -1.1063814 * x3 - 1.3481102 * x2 + 2.18555832 * x - 0.20219683
    : T <= 4000
      ? -0.9549476 * x3 - 1.37418593 * x2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x3 - 5.8733867 * x2 + 3.75112997 * x - 0.37001483;
  const X = x / y, Z = (1 - x - y) / y;
  let r = 3.2404542 * X - 1.5371385 - 0.4985314 * Z;
  let g = -0.969266 * X + 1.8760108 + 0.041556 * Z;
  let b = 0.0556434 * X - 0.2040259 + 1.0572252 * Z;
  r = Math.max(0, r); g = Math.max(0, g); b = Math.max(0, b);
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b || 1;
  out[0] = r / l; out[1] = g / l; out[2] = b / l;
  return out;
}

// ------------------------------------------------------------------------------------------------ the system

/** The sky-view LUT's uv for a world direction (the dome's own mapping). */
export const skyViewUv = Fn(([dir]: [N]) => {
  const u = atan(dir.z, dir.x).add(Math.PI).div(Math.PI * 2);
  const normEl = asin(clamp(dir.y, -1, 1)).div(Math.PI * 0.5);
  const s = sqrt(abs(normEl)).mul(0.5);
  const v = mix(float(0.5).sub(s), float(0.5).add(s), normEl.greaterThanEqual(0).toFloat()).clamp(0.005, 0.995);
  return vec2(u, v);
});

/** Transmittance of the air along `dirY` (sine of altitude): Kasten–Young air mass × V-band-like extinction per channel. */
export const airTransmittance = Fn(([dirY]: [N]) => {
  const y = clamp(dirY, 0.0, 1.0);
  const zDeg = acos(y).mul(180 / Math.PI);
  const X = float(1).div(y.add(pow(max(float(96.07995).sub(zDeg), 0.5), -1.6364).mul(0.50572)));
  return pow(vec3(10.0), vec3(0.09, 0.15, 0.26).mul(X).mul(-0.4));
});

// Equatorial (J2000) → galactic rotation (rows).
const GAL = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.44482963, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];

/** How far (a chord on the unit sphere) the sky may turn before the stars over the horizon are picked again. */
const STAR_PICK_SLACK = 0.05;

/** The indices of the stars (unit vectors in `dir`) whose height along `up` is over `floor`, in their order, into `out`. */
export function starsAbove(dir: ArrayLike<number>, up: { x: number; y: number; z: number }, floor: number, out: Uint16Array): number {
  let n = 0;
  for (let i = 0; i * 3 < dir.length; i++) if (dir[i * 3] * up.x + dir[i * 3 + 1] * up.y + dir[i * 3 + 2] * up.z > floor) out[n++] = i;
  return n;
}

/**
 * The magnitude from which no star shows anywhere over the horizon. It is the shader's own `limitingMag` with the darkest
 * sky there can be: the least the lamps' glow (`skyglow`, a luminance) and the moon's (`moonGlow`) add in any direction,
 * and nothing from the sky itself. A star is black from 0.18 past the limit on; the rest is for rounding.
 */
export function faintestStar(limitBase: number, skyglow: number, dome: boolean, moonGlow: number): number {
  const dark = skyglow * (dome ? 0.45 : 1) + moonGlow * 6 * 0.0052;
  const lg = Math.log10(Math.max(dark / 0.016, 1));
  return limitBase - lg * 3.5 - Math.max(lg - 1, 0) * 4 + 0.23;
}

export function buildNightSky(skyViewTex: THREE.Texture, noDepthLayer: number): NightSkySystem {
  const moonTexture = bakeMoonTexture();
  const uMoonDir = uniform(new THREE.Vector3(0, 0.5, -0.86));
  const uMoonRight = uniform(new THREE.Vector3(1, 0, 0));
  const uMoonUp = uniform(new THREE.Vector3(0, 0.86, 0.5));
  const uMoonLight = uniform(new THREE.Vector3(0, 0, 1));
  const uMoonSize = uniform(MOON_SEMI_DIAMETER);
  const uMoonRadiance = uniform(0);
  const uEarthshine = uniform(0);
  const uMoonGlow = uniform(0);
  const uMilkyWay = uniform(0);
  const uStarBright = uniform(1);
  const uPlanetBright = uniform(1);
  const uStarsOn = uniform(0);
  const uTime = uniform(0);
  const uSkyglow = uniform(0); // zenith luminance of artificial skyglow
  const uLimitBase = uniform(6.6); // naked-eye limiting magnitude under a natural (rural) sky
  const uDomeDir = uniform(new THREE.Vector3(0, 0, -1));
  const uDomeOn = uniform(0);
  const uGlowColor = uniform(new THREE.Color(1.0, 0.68, 0.42));
  // 6.19 eclipses
  const uSkyDim = uniform(1);
  const uSunNear = uniform(0);
  const uSunDirN = uniform(new THREE.Vector3(0, 1, 0));
  const uTotality = uniform(0);
  const uShadowCenter = uniform(new THREE.Vector2(0, 0)); // shadow axis on the moon's disc, moon radii (right, up)
  const uUmbra = uniform(-10); // umbra / penumbra radii, moon radii; inactive: far inside out
  const uPenumbra = uniform(-9);

  /** Artificial skyglow: brightest at the horizon (and toward the town's light dome), lit lamps' sodium / LED orange. */
  const skyglow = Fn(([dir]: [N]) => {
    const h = float(1).sub(clamp(dir.y, 0.0, 1.0));
    const horizon = float(1).add(h.pow(4.0).mul(3.0));
    const flat = normalize(vec3(dir.x, 0.0, dir.z).add(vec3(0, 1e-4, 0)));
    const toward = max(dot(flat, uDomeDir), 0.0).pow(3.0).mul(h.pow(3.0)).mul(6.0).mul(uDomeOn);
    const k = mix(horizon, horizon.mul(0.45).add(toward), uDomeOn);
    return (uGlowColor as N).mul(uSkyglow).mul(k).mul(smoothstep(-0.05, 0.02, dir.y));
  });
  const uWorldToEq = uniform(new THREE.Matrix3());

  /** Moonlight scattered in the air: the aureole round the moon and the moonlit sky (both colour, linear). */
  const moonSkyGlow = Fn(([dir]: [N]) => {
    const c = max(dot(dir, uMoonDir), 0.0);
    const aureole = pow(c, 900.0).mul(0.9).add(pow(c, 60.0).mul(0.035)).add(pow(c, 6.0).mul(0.015));
    const sky = float(0.026).mul(float(0.45).add(float(0.55).mul(float(1).sub(max(dir.y, 0.0)))));
    return vec3(0.42, 0.58, 1.0).mul(aureole.add(sky)).mul(uMoonGlow).mul(smoothstep(-0.03, 0.02, dir.y));
  });

  /** The moon's drawn disc at `dir`: coverage 0..1 (anti-aliased) and the disc coordinates p (moon radii). */
  const moonDisc = (dir: N): { disc: N; p: N } => {
    const cosM = dot(dir, uMoonDir);
    const p = vec2(dot(dir, uMoonRight), dot(dir, uMoonUp)).div(uMoonSize);
    const rr = p.length();
    const aa = max(fwidth(rr), 0.002);
    const disc = float(1).sub(smoothstep(float(1).sub(aa), float(1).add(aa), rr)).mul(cosM.greaterThan(0).toFloat());
    return { disc, p };
  };

  /**
   * Naked-eye limiting magnitude toward `dir`: the sky-view LUT's luminance there (dimmed in an eclipse), moonlight
   * and light pollution, against the full-night zenith (~0.014).
   * Moonlight counts 6× here: a display can't show a full-moon sky 40× brighter than a dark one, as it really is,
   * but the stars should drown as if it were (limiting magnitude ~4.5 under a high full moon).
   */
  const limitingMag = Fn(([dir]: [N]) => {
    const sky = texture(skyViewTex, skyViewUv(dir)).rgb.mul(uSkyDim);
    const bg = dot(sky.add(moonSkyGlow(dir).mul(6.0)).add(skyglow(dir)), vec3(0.2126, 0.7152, 0.0722));
    const lg = log2(max(bg.div(0.016), 1.0)).mul(0.30103);
    return uLimitBase.sub(lg.mul(3.5)).sub(max(lg.sub(1.0), 0.0).mul(4.0));
  });

  /** The sun's core (see the interface). */
  function sunCore(dir: N, sunDir: N, soft: N): N {
    // Angle from the sun's centre in drawn sun radii, from |dir × sun| (precise at these sub-degree angles).
    const r = length(cross(dir, sunDir)).div(Math.sin(SUN_DRAWN_RADIUS)).toVar();
    const aa = max(fwidth(r), 0.01);
    const limb = sqrt(max(float(1).sub(r.mul(r)), 0.0));
    const crisp = float(1).sub(smoothstep(float(1).sub(aa), float(1).add(aa), r)).mul(float(0.4).add(limb.mul(0.6)))
      .mul(dot(dir, sunDir).greaterThan(0).toFloat());
    const core = mix(soft, crisp, uSunNear);
    return core.mul(float(1).sub(moonDisc(dir).disc.mul(uSunNear)));
  }

  // ---------------------------------------------------------------------------------------------- dome term
  function domeColor(dir: N): N {
    const col = vec3(0).toVar();
    const above = smoothstep(-0.02, 0.015, dir.y);
    const trans = airTransmittance(dir.y);

    // Moon disc.
    const { disc, p } = moonDisc(dir);
    const z = sqrt(max(float(1).sub(dot(p, p)), 0.0));
    const lon = atan(p.x, z);
    const lat = asin(clamp(p.y, -1, 1));
    const uv = vec2(lon.div(Math.PI * 2).add(0.5), lat.div(Math.PI).add(0.5));
    const tex = texture(moonTexture, uv);
    const albedo = tex.r.mul(1.5);
    // Normal in the world: the near side faces us.
    const n = uMoonRight.mul(p.x).add(uMoonUp.mul(p.y)).sub(uMoonDir.mul(z));
    // Relief roughens the terminator (crater walls catch the low sun, floors stay dark).
    const mu0raw = dot(n, uMoonLight);
    const mu0 = max(mu0raw.add(tex.g.sub(0.5).mul(0.16).mul(float(1).sub(smoothstep(0.0, 0.35, abs(mu0raw))))), 0.0);
    const mu = max(z, 0.02);
    const ls = mu0.mul(2.0).div(mu0.add(mu)); // Lommel–Seeliger, 1 at the full moon's centre
    const lit = albedo.mul(ls).mul(uMoonRadiance);
    const shine = albedo.mul(uEarthshine);
    // 6.19 lunar eclipse: distance of this point of the disc from the shadow's axis, in moon radii. The penumbra
    // dims toward the umbra (more of the sun hidden by the Earth); inside the umbra only sunlight bent through the
    // Earth's atmosphere arrives: every sunset at once, deep copper, lighter toward the edge, where a turquoise band
    // (light through the ozone layer) can show.
    const ds = p.sub(uShadowCenter).length();
    const pen = clamp(ds.sub(uUmbra).div(max(uPenumbra.sub(uUmbra), 1e-3)), 0.0, 1.0).pow(1.4);
    const inU = float(1).sub(smoothstep(uUmbra.sub(0.03), uUmbra.add(0.03), ds));
    const edge = smoothstep(uUmbra.sub(0.9), uUmbra, ds);
    const copper = vec3(1.0, 0.27, 0.06).mul(mix(0.035, 0.09, edge))
      .add(vec3(0.15, 0.45, 0.55).mul(exp(ds.sub(uUmbra).add(0.06).div(0.07).pow(2).negate())).mul(0.02));
    const shade = mix(vec3(pen), copper, inU);
    const moonCol = vec3(1.0, 0.96, 0.9).mul(lit).mul(shade).add(vec3(0.62, 0.74, 1.0).mul(shine));
    col.addAssign(moonCol.mul(disc).mul(trans).mul(above));

    // 6.19 total solar eclipse: the corona (pearly streamers, brightest at the limb, falling off as r⁻³), the pink
    // prominences at the limb, both hidden behind the moon, and the 360° sunset round the horizon (the sky out there
    // is outside the moon's shadow).
    // Only evaluated in totality (its noise would cost every sky pixel every frame).
    If(uTotality.greaterThan(0.0), () => {
      const rs = length(cross(dir, uSunDirN)).div(Math.sin(SUN_DRAWN_RADIUS)).max(1e-3);
      const sunSide = dot(dir, uSunDirN).greaterThan(0).toFloat();
      const pa = atan(dot(dir, uMoonUp), dot(dir, uMoonRight));
      const streak = mx_fractal_noise_float(vec3(cos(pa).mul(3.0), sin(pa).mul(3.0), rs.mul(0.35)), 3, 2.0, 0.5).mul(0.5).add(0.5);
      const outside = smoothstep(0.98, 1.03, rs);
      const coronaI = pow(rs, -2.4).mul(mix(0.25, 1.9, streak.pow(2.0))).add(pow(rs, -7.0).mul(1.5)).mul(outside);
      const prom = smoothstep(0.6, 0.85, mx_fractal_noise_float(vec3(cos(pa).mul(14.0), sin(pa).mul(14.0), 2.0), 2, 2.0, 0.5).mul(0.5).add(0.5))
        .mul(smoothstep(1.0, 1.01, rs)).mul(float(1).sub(smoothstep(1.02, 1.06, rs)));
      const hidden = float(1).sub(disc);
      col.addAssign(vec3(1.0, 0.97, 0.92).mul(coronaI.mul(1.4)).add(vec3(1.0, 0.25, 0.4).mul(prom.mul(3.0)))
        .mul(hidden).mul(sunSide).mul(uTotality).mul(above));
      const ring = exp(max(dir.y, 0.0).mul(-9.0)).mul(smoothstep(-0.03, 0.01, dir.y));
      col.addAssign(vec3(1.0, 0.55, 0.25).mul(ring.mul(0.06)).mul(uTotality));
    });

    // Aureole and the moonlit sky.
    col.addAssign(moonSkyGlow(dir).mul(mix(vec3(1.0), trans, 0.5)));
    col.addAssign(skyglow(dir));

    // Milky Way on the galactic plane.
    const eq: N = (uWorldToEq as N).mul(dir);
    const gx = dot(eq, vec3(...GAL[0])), gy = dot(eq, vec3(...GAL[1])), gz = dot(eq, vec3(...GAL[2]));
    const l = atan(gy, gx); // galactic longitude, rad (0 = the centre, Sagittarius)
    const b = asin(clamp(gz, -1, 1)).mul(180 / Math.PI);
    const lDeg = l.mul(180 / Math.PI);
    const bulge = exp(lDeg.div(22).pow(2).negate());
    const width = float(5.5).add(bulge.mul(7.0)).add(exp(lDeg.sub(80).div(25).pow(2).negate()).mul(2.0));
    const lum = float(0.3).add(bulge.mul(0.9)).add(exp(lDeg.sub(75).div(18).pow(2).negate()).mul(0.45))
      .add(exp(lDeg.add(45).div(25).pow(2).negate()).mul(0.3)) // Centaurus–Carina
      .sub(exp(abs(lDeg).sub(180).div(50).pow(2).negate()).mul(0.12));
    const g3 = vec3(gx, gy, gz);
    const clumps = mx_fractal_noise_float(g3.mul(9.0), 5, 2.1, 0.55).mul(0.5).add(0.5);
    const band = exp(b.div(width).pow(2).mul(-0.5)).mul(lum).mul(mix(0.45, 1.25, clumps));
    // The Great Rift and smaller dust lanes, just north of the plane from Cygnus to Sagittarius.
    const rift = exp(b.sub(mix(float(1.5), float(3.5), smoothstep(-10, 70, lDeg))).div(2.6).pow(2).negate())
      .mul(smoothstep(-25, -5, lDeg)).mul(float(1).sub(smoothstep(75, 95, lDeg)));
    const dust = mx_fractal_noise_float(g3.mul(22.0).add(7.0), 4, 2.0, 0.5).mul(0.5).add(0.5);
    const dark = float(1).sub(rift.mul(0.75).add(smoothstep(0.55, 0.85, dust).mul(0.45).mul(exp(b.div(8).pow(2).negate()))).clamp(0, 0.92));
    // The Magellanic Clouds.
    const lmc = exp(dot(g3, vec3(0.1669, -0.8902, -0.4241)).sub(1).mul(1200)).mul(0.9)
      .add(exp(dot(g3, vec3(0.3912, -0.6033, -0.6953)).sub(1).mul(3500)).mul(0.5));
    const mwCol = mix(vec3(0.72, 0.8, 1.0), vec3(1.0, 0.88, 0.72), bulge.mul(0.8));
    col.addAssign(mwCol.mul(band.mul(dark).add(lmc)).mul(uMilkyWay).mul(trans).mul(above));
    return col;
  }

  // ---------------------------------------------------------------------------------------------- star field
  const cat = decodeStarCatalog(7.2);
  const n = cat.mag.length;
  const pos = new Float32Array(n * 12), corner = new Float32Array(n * 8), color = new Float32Array(n * 12);
  const mag = new Float32Array(n * 4), seed = new Float32Array(n * 4);
  const rgb: [number, number, number] = [0, 0, 0];
  const CORNERS = [-1, -1, 1, -1, 1, 1, -1, 1];
  for (let i = 0; i < n; i++) {
    blackbodyRgb(cat.temp[i], rgb);
    // The dark-adapted eye sees star colours washed out: keep ~45 % of the saturation.
    const sat = 0.45;
    const r = 1 + (rgb[0] - 1) * sat, g = 1 + (rgb[1] - 1) * sat, bl = 1 + (rgb[2] - 1) * sat;
    const sd = hash(i * 1.37);
    for (let k = 0; k < 4; k++) {
      const v = i * 4 + k;
      pos[v * 3] = cat.dir[i * 3]; pos[v * 3 + 1] = cat.dir[i * 3 + 1]; pos[v * 3 + 2] = cat.dir[i * 3 + 2];
      corner[v * 2] = CORNERS[k * 2]; corner[v * 2 + 1] = CORNERS[k * 2 + 1];
      color[v * 3] = r; color[v * 3 + 1] = g; color[v * 3 + 2] = bl;
      mag[v] = cat.mag[i];
      seed[v] = sd;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('starColor', new THREE.BufferAttribute(color, 3));
  geo.setAttribute('starMag', new THREE.BufferAttribute(mag, 1));
  geo.setAttribute('starSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('starTwinkle', new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 1));
  geo.setAttribute('starKind', new THREE.BufferAttribute(new Float32Array(n * 4), 1)); // 0 star, 1 planet
  // Only the stars that can show are drawn (`pickStars`): on a dark night that is half of the whole sphere's.
  const starIndex = new THREE.BufferAttribute(new Uint32Array(n * 6), 1);
  starIndex.setUsage(THREE.DynamicDrawUsage);
  geo.setIndex(starIndex);
  geo.setDrawRange(0, 0);
  const picked = new Uint16Array(n), pickedUp = new THREE.Vector3(9, 9, 9), upEq = new THREE.Vector3();
  let pickedCount = 0;
  /** Draw the stars over the horizon that the sky doesn't drown, for the rotation and the glow of this update. */
  function pickStars(c: ArrayLike<number>): void {
    upEq.set(c[1], c[4], c[7]); // the zenith among the stars
    if (upEq.distanceTo(pickedUp) > STAR_PICK_SLACK) {
      pickedUp.copy(upEq);
      pickedCount = starsAbove(cat.dir, upEq, -0.01 - STAR_PICK_SLACK, picked);
      const I = starIndex.array as Uint32Array;
      for (let i = 0; i < pickedCount; i++) {
        const v = picked[i] * 4, o = i * 6;
        I[o] = v; I[o + 1] = v + 1; I[o + 2] = v + 2; I[o + 3] = v; I[o + 4] = v + 2; I[o + 5] = v + 3;
      }
      starIndex.needsUpdate = true;
    }
    const g = uGlowColor.value;
    const faintest = faintestStar(uLimitBase.value, uSkyglow.value * (0.2126 * g.r + 0.7152 * g.g + 0.0722 * g.b), uDomeOn.value > 0, uMoonGlow.value);
    // The catalogue, and so the pick, runs from the brightest to the faintest.
    let lo = 0, hi = pickedCount;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cat.mag[picked[mid]] < faintest) lo = mid + 1; else hi = mid; }
    geo.setDrawRange(0, lo * 6);
  }
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);

  const mat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false });
  mat.blending = THREE.AdditiveBlending;
  mat.transparent = false; // drawn with the opaques, right after the dome: the scene paints over it
  mat.lights = false;
  mat.toneMapped = true;
  mat.name = 'Star field';
  keepSceneVelocity(mat);

  // Point-spread sigma in pixels, a little wider for the brightest stars (they also bloom).
  const sigmaOf = (m: N) => float(0.72).add(max(float(2.0).sub(m), 0.0).mul(0.16));
  mat.vertexNode = Fn(() => {
    const m = attribute('starMag', 'float');
    const c = attribute('corner', 'vec2');
    const clip = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionGeometry, 1.0))).toVar();
    const half = sigmaOf(m).mul(3.0);
    const off = c.mul(half).mul(2.0).div(screenSize).mul(clip.w);
    return vec4(clip.xy.add(off), clip.z, clip.w);
  })();
  mat.colorNode = Fn(() => {
    const m = attribute('starMag', 'float');
    const c = attribute('corner', 'vec2');
    const sd = attribute('starSeed', 'float');
    const dir = normalize(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz);
    const sigma = sigmaOf(m);
    const px = c.mul(sigma.mul(3.0));
    const psf = exp(dot(px, px).div(sigma.mul(sigma).mul(-2.0)));
    // How bright the sky is behind the star, against the full-night zenith (~0.014): the limiting magnitude.
    // Moonlight counts 6× here: a display can't show a full-moon sky 40× brighter than a dark one, as it really is,
    // but the stars should drown as if it were (limiting magnitude ~4.5 under a high full moon).
    const mLim = limitingMag(dir);
    const vis = clamp(mLim.sub(m).div(1.2).add(0.15), 0.0, 1.0);
    // Flux, gently compressed (the eye and the display): mag 0 → 1.
    const flux = pow(float(10.0), m.mul(-0.4 * 0.62));
    // Scintillation: stronger and faster toward the horizon.
    const low = float(1).sub(clamp(dir.y, 0.0, 1.0));
    const tw = sin(uTime.mul(mix(9.0, 17.0, sd)).add(sd.mul(61.0))).mul(sin(uTime.mul(mix(5.0, 11.0, sd.mul(7.3).fract())).add(sd.mul(17.0))));
    // Planets (6.19) are discs, not points: they hardly twinkle (`starTwinkle` 0.2).
    const twinkle = float(1).add(tw.mul(mix(0.12, 0.6, low.pow(3.0))).mul(attribute('starTwinkle', 'float')));
    const above = smoothstep(-0.01, 0.03, dir.y);
    const k = flux.mul(vis).mul(twinkle).mul(psf).mul(above).mul(mix(uStarBright, uPlanetBright, attribute('starKind', 'float'))).mul(uStarsOn).mul(2.2);
    return attribute('starColor', 'vec3').mul(airTransmittance(dir.y)).mul(k);
  })();

  const stars = new THREE.Mesh(geo, mat);
  stars.name = 'Star field';
  stars.layers.set(noDepthLayer);
  stars.frustumCulled = false;
  stars.renderOrder = -999;
  stars.matrixAutoUpdate = false;

  // ---------------------------------------------------------------------------------------------- planets (6.19)
  // A few more quads through the stars' own material; position (J2000), magnitude and colour written each update.
  const NP = 8;
  const pGeo = new THREE.BufferGeometry();
  const pPos = new THREE.BufferAttribute(new Float32Array(NP * 12), 3);
  const pMag = new THREE.BufferAttribute(new Float32Array(NP * 4).fill(99), 1);
  const pCol = new THREE.BufferAttribute(new Float32Array(NP * 12).fill(1), 3);
  for (const a of [pPos, pMag, pCol]) a.setUsage(THREE.DynamicDrawUsage);
  const pCorner = new Float32Array(NP * 8), pIdx = new Uint32Array(NP * 6), pSeed = new Float32Array(NP * 4);
  for (let i = 0; i < NP; i++) {
    for (let k = 0; k < 4; k++) {
      pCorner[(i * 4 + k) * 2] = CORNERS[k * 2]; pCorner[(i * 4 + k) * 2 + 1] = CORNERS[k * 2 + 1];
      pSeed[i * 4 + k] = hash(i * 9.1 + 3);
    }
    pIdx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  pGeo.setAttribute('position', pPos);
  pGeo.setAttribute('corner', new THREE.BufferAttribute(pCorner, 2));
  pGeo.setAttribute('starColor', pCol);
  pGeo.setAttribute('starMag', pMag);
  pGeo.setAttribute('starSeed', new THREE.BufferAttribute(pSeed, 1));
  pGeo.setAttribute('starTwinkle', new THREE.BufferAttribute(new Float32Array(NP * 4).fill(0.2), 1));
  pGeo.setAttribute('starKind', new THREE.BufferAttribute(new Float32Array(NP * 4).fill(1), 1));
  pGeo.setIndex(new THREE.BufferAttribute(pIdx, 1));
  pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const planets = new THREE.Mesh(pGeo, mat);
  planets.name = 'Planets';
  planets.layers.set(noDepthLayer);
  planets.frustumCulled = false;
  planets.renderOrder = -998;
  planets.matrixAutoUpdate = false;
  planets.visible = false;
  let planetKey = '';

  // ---------------------------------------------------------------------------------------------- meteors (6.19)
  // A pool of streaks. Each is one quad spanning its whole path (start → end on the sky), built in screen space a few
  // pixels wide; the fragment shader moves the head along it, a fading trail behind, and leaves a train after.
  const MM = MAX_METEORS;
  const mGeo = new THREE.BufferGeometry();
  const mStart = new THREE.BufferAttribute(new Float32Array(MM * 12), 3);
  const mEnd = new THREE.BufferAttribute(new Float32Array(MM * 12), 3);
  const mTime = new THREE.BufferAttribute(new Float32Array(MM * 16).fill(-1e6), 4); // t0, duration, magnitude, train s
  for (const a of [mStart, mEnd, mTime]) a.setUsage(THREE.DynamicDrawUsage);
  const mCorner = new Float32Array(MM * 8), mIdx = new Uint32Array(MM * 6);
  const ALONG = [0, -1, 1, -1, 1, 1, 0, 1];
  for (let i = 0; i < MM; i++) {
    for (let k = 0; k < 8; k++) mCorner[i * 8 + k] = ALONG[k];
    mIdx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  mGeo.setAttribute('position', mStart);
  mGeo.setAttribute('mEnd', mEnd);
  mGeo.setAttribute('mTime', mTime);
  mGeo.setAttribute('corner', new THREE.BufferAttribute(mCorner, 2));
  mGeo.setIndex(new THREE.BufferAttribute(mIdx, 1));
  mGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const uMeteorTime = uniform(0);
  const mMat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false });
  mMat.blending = THREE.AdditiveBlending;
  mMat.transparent = false;
  mMat.lights = false;
  mMat.name = 'Meteors';
  keepSceneVelocity(mMat);
  /** Half-width of a streak in pixels: brighter meteors are wider (and bloom). */
  const meteorHalf = (mag: N) => float(1.1).add(clamp(float(1.0).sub(mag), 0.0, 8.0).mul(0.35));
  mMat.vertexNode = Fn(() => {
    const tm = attribute('mTime', 'vec4');
    const c = attribute('corner', 'vec2');
    const a = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionGeometry, 1.0)));
    const b = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(attribute('mEnd', 'vec3'), 1.0)));
    const clip = mix(a, b, c.x).toVar();
    const na = a.xy.div(a.w).mul(screenSize), nb = b.xy.div(b.w).mul(screenSize);
    const along = normalize(nb.sub(na).add(vec2(1e-4, 0)));
    const across = vec2(along.y.negate(), along.x);
    const half = meteorHalf(tm.z).mul(3.5);
    const off = across.mul(c.y).mul(half).add(along.mul(c.x.mul(2).sub(1)).mul(half));
    const age = uMeteorTime.sub(tm.x);
    const alive = age.greaterThanEqual(0).and(age.lessThan(tm.y.add(tm.w))).and(a.w.greaterThan(0)).and(b.w.greaterThan(0));
    const out = vec4(clip.xy.add(off.mul(2.0).div(screenSize).mul(clip.w)), clip.z, clip.w);
    return select(alive, out, vec4(2, 2, 2, 1)); // dead: outside the frustum
  })();
  mMat.colorNode = Fn(() => {
    const tm = attribute('mTime', 'vec4');
    const c = attribute('corner', 'vec2');
    const u = c.x, v = c.y;
    const age = uMeteorTime.sub(tm.x);
    const p = clamp(age.div(tm.y), 0.0, 1.0);
    const flying = age.lessThan(tm.y).toFloat();
    // Light curve: a quick rise, a broad maximum, gone by the end; fireballs flare once.
    const curve = smoothstep(0.0, 0.18, p).mul(float(1).sub(smoothstep(0.7, 1.0, p)));
    const flare = exp(p.sub(0.62).div(0.06).pow(2).negate()).mul(smoothstep(-1.0, -4.0, tm.z)).mul(1.5);
    const headW = float(0.012).add(float(0.25).div(max(tm.y.mul(60), 6.0)));
    const head = exp(u.sub(p).div(headW).pow(2).negate());
    const behind = p.sub(u);
    const trail = exp(behind.div(0.16).negate()).mul(behind.greaterThan(0).toFloat()).mul(0.45);
    const across = exp(v.mul(v).mul(-9.0));
    // Flux as the stars', but soft-capped: a −6 fireball blooms, it doesn't paint a slab.
    const flux0 = pow(float(10.0), tm.z.mul(-0.4 * 0.62));
    const flux = flux0.div(float(1).add(flux0.div(8.0)));
    const hot = vec3(0.75, 1.0, 0.82).mul(head).add(vec3(1.0, 0.78, 0.5).mul(trail));
    const streak = hot.mul(curve.add(flare)).mul(flying);
    // Persistent train of the brightest: a faint glow along the path, fading over `tm.w` seconds.
    const q = age.sub(tm.y).div(max(tm.w, 1e-3));
    const train = vec3(0.6, 0.9, 0.7).mul(exp(q.mul(-3.0)).mul(0.08)).mul(q.greaterThanEqual(0).toFloat())
      .mul(float(1).sub(smoothstep(0.9, 1.0, q))).mul(u.lessThanEqual(1).toFloat())
      .mul(mx_fractal_noise_float(vec3(u.mul(6.0), q, tm.x), 2, 2.0, 0.5).mul(0.5).add(0.6));
    const dir = normalize(mix(positionGeometry, attribute('mEnd', 'vec3'), clamp(u, 0, 1)));
    const vis = clamp(limitingMag(dir).sub(tm.z).div(1.2).add(0.15), 0.0, 1.0);
    const above = smoothstep(-0.01, 0.03, dir.y);
    return streak.add(train).mul(flux).mul(across).mul(vis).mul(above).mul(airTransmittance(dir.y)).mul(2.2);
  })();
  const meteors = new THREE.Mesh(mGeo, mMat);
  meteors.name = 'Meteors';
  meteors.layers.set(noDepthLayer);
  meteors.frustumCulled = false;
  meteors.renderOrder = -997;
  meteors.matrixAutoUpdate = false;
  meteors.visible = false;
  const meteorEnds = new Float64Array(MM); // clock time each slot is free again
  let meteorClock = 0;
  let meteorBase = 0;

  // ---------------------------------------------------------------------------------------------- comets (6.19)
  // Per comet: an ion tail strip, a dust tail strip (curved, a quadratic Bézier from the head along the anti-sun
  // line toward the dust tip) and a coma quad. Positions on the sky are built on the CPU each update (~100 vertices).
  const SEG = 24;
  const STRIP = (SEG + 1) * 2;
  const PER = STRIP * 2 + 4;
  const NC = MAX_COMETS;
  const cGeo = new THREE.BufferGeometry();
  const cPos = new THREE.BufferAttribute(new Float32Array(NC * PER * 3), 3);
  const cInfo = new THREE.BufferAttribute(new Float32Array(NC * PER * 4), 4); // magnitude, dust fraction, gain, -
  for (const a of [cPos, cInfo]) a.setUsage(THREE.DynamicDrawUsage);
  const cUv = new Float32Array(NC * PER * 3); // s along, v across, part (0 ion, 1 dust, 2 coma)
  const cIdx: number[] = [];
  for (let c = 0; c < NC; c++) {
    const base = c * PER;
    for (let part = 0; part < 2; part++) {
      const o = base + part * STRIP;
      for (let i = 0; i <= SEG; i++) {
        for (let k = 0; k < 2; k++) {
          const vtx = o + i * 2 + k;
          cUv[vtx * 3] = i / SEG; cUv[vtx * 3 + 1] = k * 2 - 1; cUv[vtx * 3 + 2] = part;
        }
        if (i < SEG) { const a = o + i * 2; cIdx.push(a, a + 1, a + 3, a, a + 3, a + 2); }
      }
    }
    const q = base + STRIP * 2;
    for (let k = 0; k < 4; k++) { cUv[(q + k) * 3] = CORNERS[k * 2]; cUv[(q + k) * 3 + 1] = CORNERS[k * 2 + 1]; cUv[(q + k) * 3 + 2] = 2; }
    cIdx.push(q, q + 1, q + 2, q, q + 2, q + 3);
  }
  cGeo.setAttribute('position', cPos);
  cGeo.setAttribute('cInfo', cInfo);
  cGeo.setAttribute('cUv', new THREE.BufferAttribute(cUv, 3));
  cGeo.setIndex(cIdx);
  cGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  const cMat = new THREE.MeshBasicNodeMaterial({ depthWrite: false, depthTest: false, fog: false });
  cMat.blending = THREE.AdditiveBlending;
  cMat.transparent = false;
  cMat.lights = false;
  cMat.name = 'Comets';
  keepSceneVelocity(cMat);
  cMat.colorNode = Fn(() => {
    const info = attribute('cInfo', 'vec4');
    const uvp = attribute('cUv', 'vec3');
    const sAl = uvp.x, v = uvp.y, part = uvp.z;
    const dir = normalize(modelWorldMatrix.mul(vec4(positionGeometry, 0.0)).xyz);
    const flux = pow(float(10.0), info.x.mul(-0.4 * 0.62));
    // Coma: a soft glow with a star-like nucleus, gas-green.
    const r2 = sAl.mul(sAl).add(v.mul(v));
    const coma = vec3(0.78, 1.0, 0.85).mul(exp(r2.mul(-5.0)).mul(0.35).add(exp(r2.mul(-90.0)).mul(1.4)));
    // Ion tail: narrow, straight, blue, streaky; dust tail: broad, yellow-white, smooth, brightest near the head.
    const ionStreak = mx_fractal_noise_float(vec3(v.mul(3.0), sAl.mul(9.0), 1.0), 2, 2.0, 0.5).mul(0.5).add(0.7);
    const ion = vec3(0.45, 0.65, 1.0).mul(exp(v.mul(v).mul(-7.0)).mul(pow(float(1).sub(sAl), 1.6)).mul(ionStreak))
      .mul(float(1).sub(info.y)).mul(0.5);
    const dust = vec3(1.0, 0.93, 0.8).mul(exp(v.mul(v).mul(-2.5)).mul(pow(float(1).sub(sAl), 1.3)))
      .mul(info.y).mul(0.42);
    const tails = select(part.lessThan(0.5), ion, dust).mul(smoothstep(0.0, 0.04, sAl));
    const col = select(part.greaterThan(1.5), coma, tails);
    // A diffuse comet needs a darker sky than a star of the same total magnitude.
    const vis = clamp(limitingMag(dir).sub(info.x).sub(1.0).div(1.5).add(0.15), 0.0, 1.0);
    const above = smoothstep(-0.01, 0.03, dir.y);
    return col.mul(min(flux, 6.0)).mul(vis).mul(above).mul(info.z).mul(airTransmittance(dir.y)).mul(uStarsOn).mul(1.6);
  })();
  const comets = new THREE.Mesh(cGeo, cMat);
  comets.name = 'Comets';
  comets.layers.set(noDepthLayer);
  comets.frustumCulled = false;
  comets.renderOrder = -998;
  comets.matrixAutoUpdate = false;
  comets.visible = false;
  const cv = { h: new THREE.Vector3(), i: new THREE.Vector3(), d: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), t: new THREE.Vector3(), s: new THREE.Vector3() };

  /** Write comet `c`'s strips and coma, world directions (unit sphere). */
  function writeComet(slot: number, head: THREE.Vector3, ionTip: THREE.Vector3, dustTip: THREE.Vector3, mag: number, dustFrac: number): void {
    const base = slot * PER;
    const P = cPos.array as Float32Array, I = cInfo.array as Float32Array;
    // Keep the tail under 70° on the sky (it would leave the sphere's chord maths).
    const clampTip = (tip: THREE.Vector3) => {
      const ang = head.angleTo(tip);
      if (ang > 1.22) tip.copy(head).lerp(tip, 1.22 / ang).normalize();
      return tip;
    };
    clampTip(ionTip); clampTip(dustTip);
    const len = head.angleTo(ionTip);
    for (let part = 0; part < 2; part++) {
      const o = base + part * STRIP;
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        // Centre line: ion straight (slerp-ish), dust a Bézier bending from the anti-sun line to its tip.
        if (part === 0) cv.a.copy(head).lerp(ionTip, t).normalize();
        else {
          cv.b.copy(head).lerp(ionTip, 0.5);
          cv.a.copy(head).multiplyScalar((1 - t) * (1 - t)).addScaledVector(cv.b, 2 * t * (1 - t)).addScaledVector(dustTip, t * t).normalize();
        }
        // Tangent and the across vector.
        const t2 = Math.min(1, t + 0.02), t1 = t2 - 0.02;
        if (part === 0) { cv.t.copy(head).lerp(ionTip, t2).normalize().sub(cv.s.copy(head).lerp(ionTip, t1).normalize()); }
        else {
          const bez = (u: number, out: THREE.Vector3) => out.copy(head).multiplyScalar((1 - u) * (1 - u)).addScaledVector(cv.b, 2 * u * (1 - u)).addScaledVector(dustTip, u * u).normalize();
          bez(t2, cv.t); cv.t.sub(bez(t1, cv.s));
        }
        cv.s.crossVectors(cv.a, cv.t).normalize();
        const w = part === 0 ? 0.0012 + len * 0.035 * t : 0.0025 + len * 0.16 * t;
        for (let k = 0; k < 2; k++) {
          const vtx = o + i * 2 + k;
          cv.t.copy(cv.a).addScaledVector(cv.s, (k * 2 - 1) * w).normalize();
          P[vtx * 3] = cv.t.x; P[vtx * 3 + 1] = cv.t.y; P[vtx * 3 + 2] = cv.t.z;
        }
      }
    }
    // Coma: a square on the sky round the head, 0.15–0.8° across by brightness.
    const q = base + STRIP * 2;
    const rad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(0.15 + 0.1 * (6 - mag), 0.15, 0.8));
    cv.s.set(0, 1, 0).addScaledVector(head, -head.y);
    if (cv.s.lengthSq() < 1e-6) cv.s.set(1, 0, 0);
    cv.s.normalize();
    cv.t.crossVectors(head, cv.s).normalize();
    for (let k = 0; k < 4; k++) {
      cv.a.copy(head).addScaledVector(cv.t, CORNERS[k * 2] * rad).addScaledVector(cv.s, CORNERS[k * 2 + 1] * rad).normalize();
      P[(q + k) * 3] = cv.a.x; P[(q + k) * 3 + 1] = cv.a.y; P[(q + k) * 3 + 2] = cv.a.z;
    }
    for (let vtx = base; vtx < base + PER; vtx++) {
      I[vtx * 4] = mag; I[vtx * 4 + 1] = dustFrac; I[vtx * 4 + 2] = 1; I[vtx * 4 + 3] = 0;
    }
  }

  const m4 = new THREE.Matrix4();
  const m3 = new THREE.Matrix3();
  const tmp = new THREE.Vector3();
  const pole = new THREE.Vector3();
  let radius = 4400;
  const camPos = new THREE.Vector3();

  const sys: NightSkySystem = {
    stars,
    planets,
    meteors,
    comets,
    moonTexture,
    domeColor,
    skyDim: uSkyDim,
    sunCore,
    moonLight: 0,
    meteorsInFlight: 0,
    addMeteor(m) {
      // Rebase the shader's clock when the pool is empty (float32 seconds stay precise).
      if (sys.meteorsInFlight === 0) { meteorBase += meteorClock; meteorClock = 0; meteorEnds.fill(0); }
      let slot = 0;
      for (let i = 1; i < MM; i++) if (meteorEnds[i] < meteorEnds[slot]) slot = i;
      const train = m.mag < -2 && m.speed > 40 ? 1.5 + Math.min(6, -m.mag - 1) : 0;
      meteorEnds[slot] = meteorClock + m.duration + train;
      const S = mStart.array as Float32Array, E = mEnd.array as Float32Array, T = mTime.array as Float32Array;
      for (let k = 0; k < 4; k++) {
        const v = slot * 4 + k;
        S[v * 3] = m.start[0]; S[v * 3 + 1] = m.start[1]; S[v * 3 + 2] = m.start[2];
        E[v * 3] = m.end[0]; E[v * 3 + 1] = m.end[1]; E[v * 3 + 2] = m.end[2];
        T[v * 4] = meteorClock; T[v * 4 + 1] = m.duration; T[v * 4 + 2] = m.mag; T[v * 4 + 3] = train;
      }
      mStart.needsUpdate = true; mEnd.needsUpdate = true; mTime.needsUpdate = true;
      (sys as { meteorsInFlight: number }).meteorsInFlight = meteorEnds.reduce((n, e) => n + (e > meteorClock ? 1 : 0), 0);
      meteors.visible = true;
    },
    update(p) {
      const c = p.celestial;
      m3.set(c[0], c[3], c[6], c[1], c[4], c[7], c[2], c[5], c[8]); // eq → world
      m4.setFromMatrix3(m3);
      uWorldToEq.value.copy(m3).transpose();
      pole.set(c[6], c[7], c[8]);

      // Moon frame: lunar north toward the celestial pole, selenographic east to the right (as seen, north up).
      const md = uMoonDir.value.copy(p.moonDir).normalize();
      const up = uMoonUp.value.copy(pole).addScaledVector(md, -pole.dot(md));
      if (up.lengthSq() < 1e-8) up.set(0, 1, 0).addScaledVector(md, -md.y);
      up.normalize();
      uMoonRight.value.crossVectors(md, up).normalize();
      // Sunlight at the moon: phase angle i from the direction back to us, toward the sun's side of the sky.
      const i = THREE.MathUtils.degToRad(p.phaseAngle);
      tmp.copy(p.sunDir).addScaledVector(md, -p.sunDir.dot(md));
      if (tmp.lengthSq() < 1e-10) tmp.copy(up);
      tmp.normalize();
      uMoonLight.value.copy(md).multiplyScalar(-Math.cos(i)).addScaledVector(tmp, Math.sin(i)).normalize();
      uMoonSize.value = Math.sin(MOON_SEMI_DIAMETER * (384400 / (p.moonDistance ?? 384400)) * (p.moonScale ?? 1));

      const bright = moonBrightness(p.phaseAngle);
      const night = THREE.MathUtils.clamp(p.night, 0, 1);
      // Surface radiance: by day a pale disc on the blue (≈ half the sky's), at night bright (it blooms). Allen's
      // law over Lommel–Seeliger's own fall-off is the opposition surge (a quarter moon is ~1/11 of a full one).
      const lsDisc = (1 + Math.cos(i)) / 2 + 1e-3;
      const surge = Math.min(1.6, (bright / lsDisc) * 0.9 + 0.1);
      uMoonRadiance.value = THREE.MathUtils.lerp(0.8, 7.0, night) * surge;
      // Earthshine: the Earth's phase from the moon is the complement of the moon's.
      uEarthshine.value = 0.022 * ((1 - Math.cos(i)) / 2) * night;
      const up01 = THREE.MathUtils.smoothstep(md.y, -0.02, 0.12);
      uMoonGlow.value = bright * up01 * night;
      (sys as { moonLight: number }).moonLight = bright * up01;
      // Milky Way: only under a properly dark sky, washed out by moonlight.
      const deep = THREE.MathUtils.smoothstep(night, 0.75, 1.0);
      // Light pollution (Bortle): below 3 the natural sky just gets darker (deeper limiting magnitude); above it
      // artificial skyglow brightens the sky, which drowns the faint stars through the same contrast test. The glow
      // is sized so the zenith limiting magnitude falls 0.5 a class: 7.6 (1) … 6.6 (3) … 3.6 (9).
      const bortle = THREE.MathUtils.clamp(p.lightPollution ?? 3, 1, 9);
      uLimitBase.value = 7.6 - 0.5 * Math.min(bortle - 1, 2);
      const above3 = Math.max(0, bortle - 3);
      uSkyglow.value = 0.016 * (Math.pow(10, (0.5 * above3) / 3.5) - 1) * THREE.MathUtils.smoothstep(night, 0.2, 0.8);
      // Bright cities look whiter (LED and mixed lighting); the orange of sodium shows most in the middle classes.
      uGlowColor.value.setRGB(1.0, 0.66 + 0.03 * above3, 0.4 + 0.05 * above3);
      const az = p.lightDomeAzimuth;
      uDomeOn.value = az === null || az === undefined || above3 === 0 ? 0 : 1;
      if (uDomeOn.value) {
        const a = THREE.MathUtils.degToRad(az!);
        uDomeDir.value.set(Math.sin(a), 0, -Math.cos(a));
      }
      // The Milky Way: plain under Bortle 1–3, faint at 4–5, gone by 6–7.
      const mwSky = THREE.MathUtils.clamp(1 - (bortle - 3) / 3.5, 0, 1) * (bortle < 3 ? 1 + (3 - bortle) * 0.25 : 1);
      uMilkyWay.value = 0.03 * deep * mwSky * (1 - 0.8 * Math.min(1, bright * up01 * 1.3)) * (p.milkyWay ?? 1);
      uStarBright.value = p.starBrightness ?? 1;
      uStarsOn.value = night > 0.02 || p.sunDir.y < 0.05 ? 1 : 0;
      stars.visible = uStarsOn.value > 0 && (p.starBrightness ?? 1) > 0;
      uTime.value = p.time;

      // ---- 6.19 eclipses
      const se = p.solarEclipse;
      uSunDirN.value.copy(p.sunDir);
      uSunNear.value = se ? THREE.MathUtils.clamp(se.near, 0, 1) : 0;
      uTotality.value = se ? THREE.MathUtils.clamp(se.totality, 0, 1) : 0;
      // The sky is lit by the uncovered sun; in totality what's left is light from beyond the shadow (~1/1000).
      uSkyDim.value = se ? Math.max(0.004, 1 - se.obscuration) : 1;
      if (se && se.obscuration > 0.9) {
        uStarsOn.value = 1;
        stars.visible = (p.starBrightness ?? 1) > 0;
      }
      const le = p.lunarEclipse;
      let lunarLight = 1;
      if (le && le.type !== 'none') {
        const rm = le.moonRadius;
        const sep = le.separation / rm;
        // The shadow's direction on the disc, in the moon's (right, up) frame, scaled to moon radii.
        const tx = le.shadowToward[0], ty = le.shadowToward[1], tz = le.shadowToward[2];
        const R = uMoonRight.value, U = uMoonUp.value;
        uShadowCenter.value.set((tx * R.x + ty * R.y + tz * R.z) * sep, (tx * U.x + ty * U.y + tz * U.z) * sep);
        uUmbra.value = le.umbraRadius / rm;
        uPenumbra.value = le.penumbraRadius / rm;
        // Moonlight on the scene: the penumbra takes up to half, the umbra nearly all of it.
        const inU = discOverlap(rm, le.umbraRadius, le.separation), inP = discOverlap(rm, le.penumbraRadius, le.separation);
        lunarLight = Math.max(0.004, 1 - 0.5 * (inP - inU) - 0.996 * inU);
      } else {
        uUmbra.value = -10;
        uPenumbra.value = -9;
      }
      if (lunarLight < 1) {
        uMoonGlow.value *= lunarLight;
        (sys as { moonLight: number }).moonLight *= lunarLight;
        uMilkyWay.value *= 1 + (1 - lunarLight) * 1.5 * Math.min(1, bright * up01 * 1.3);
      }

      if (stars.visible) pickStars(c);

      // ---- 6.19 planets: J2000 directions on the stars' rotation, re-uploaded only when something moved.
      const pl = p.planets ?? [];
      uPlanetBright.value = p.planetBrightness ?? 1;
      planets.visible = stars.visible && pl.length > 0 && uPlanetBright.value > 0;
      if (planets.visible) {
        let key = '';
        for (const b of pl) key += `${b.dir[0].toFixed(5)},${b.dir[1].toFixed(5)},${b.mag.toFixed(2)};`;
        if (key !== planetKey) {
          planetKey = key;
          const P = pPos.array as Float32Array, M = pMag.array as Float32Array, C = pCol.array as Float32Array;
          for (let i = 0; i < NP; i++) {
            const b = pl[i];
            if (b) blackbodyRgb(b.kelvin, rgb);
            const sat = 0.6;
            for (let k = 0; k < 4; k++) {
              const v = i * 4 + k;
              P[v * 3] = b ? b.dir[0] : 0; P[v * 3 + 1] = b ? b.dir[1] : 0; P[v * 3 + 2] = b ? b.dir[2] : 1;
              M[v] = b ? b.mag : 99;
              C[v * 3] = 1 + (rgb[0] - 1) * sat; C[v * 3 + 1] = 1 + (rgb[1] - 1) * sat; C[v * 3 + 2] = 1 + (rgb[2] - 1) * sat;
            }
          }
          pPos.needsUpdate = true; pMag.needsUpdate = true; pCol.needsUpdate = true;
        }
      }

      // ---- 6.19 comets: J2000 → world on the CPU, strips rebuilt (cheap: ~100 vertices each).
      const cs = (p.comets ?? []).filter((c) => c.mag < 8).slice(0, NC);
      comets.visible = uStarsOn.value > 0 && cs.length > 0;
      if (comets.visible) {
        const I = cInfo.array as Float32Array;
        for (let i = 0; i < NC; i++) {
          const c = cs[i];
          if (!c) {
            for (let v = i * PER; v < (i + 1) * PER; v++) I[v * 4 + 2] = 0;
            continue;
          }
          cv.h.set(c.dir[0], c.dir[1], c.dir[2]).applyMatrix3(m3).normalize();
          cv.i.set(c.ionTip[0], c.ionTip[1], c.ionTip[2]).applyMatrix3(m3).normalize();
          cv.d.set(c.dustTip[0], c.dustTip[1], c.dustTip[2]).applyMatrix3(m3).normalize();
          writeComet(i, cv.h, cv.i, cv.d, c.mag, c.dust ?? 0.6);
        }
        cPos.needsUpdate = true; cInfo.needsUpdate = true;
      }
      sys.place(camPos, radius);
    },
    /** Advance the meteors' clock (seconds, wall time). */
    tickMeteors(dt: number) {
      meteorClock += dt;
      uMeteorTime.value = meteorClock;
      let alive = 0;
      for (let i = 0; i < MM; i++) if (meteorEnds[i] > meteorClock) alive++;
      (sys as { meteorsInFlight: number }).meteorsInFlight = alive;
      meteors.visible = alive > 0;
    },
    place(cameraPos, r) {
      camPos.copy(cameraPos);
      radius = r;
      stars.matrix.copy(m4).scale(tmp.set(r, r, r)).setPosition(cameraPos);
      stars.matrixWorldNeedsUpdate = true;
      planets.matrix.copy(stars.matrix);
      planets.matrixWorldNeedsUpdate = true;
      // Meteors and comets are already in world directions: no sky rotation.
      meteors.matrix.makeScale(r, r, r).setPosition(cameraPos);
      meteors.matrixWorldNeedsUpdate = true;
      comets.matrix.copy(meteors.matrix);
      comets.matrixWorldNeedsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      pGeo.dispose();
      mGeo.dispose();
      mMat.dispose();
      cGeo.dispose();
      cMat.dispose();
      moonTexture.dispose();
    },
  };
  return sys;
}
