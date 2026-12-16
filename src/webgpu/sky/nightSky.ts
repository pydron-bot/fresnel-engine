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
import {
  abs, acos, asin, atan, attribute, cameraProjectionMatrix, clamp, cos, dot, exp, float, Fn, fwidth, log2, max, min,
  mix, modelViewMatrix, modelWorldMatrix, mx_fractal_noise_float, normalize, positionGeometry, pow, screenSize, sin,
  smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { keepSceneVelocity } from '../post/velocity';
import { decodeStarCatalog } from './starCatalog';
import { moonBrightness } from '../../world/astronomy';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Mean semi-diameter of the moon at 384 400 km, radians (0.259°). */
const MOON_SEMI_DIAMETER = Math.asin(1737.4 / 384400);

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
}

export interface NightSkySystem {
  /** The star field (NO_DEPTH layer, drawn after the dome). Follows the camera like the dome. */
  stars: THREE.Mesh;
  /** The moon's lunar albedo map (selenographic equirectangular; R albedo, G relief). */
  moonTexture: THREE.DataTexture;
  /** Moon disc, aureole and moonlit sky, and the Milky Way, for direction `dir` (add to the dome's colour). */
  domeColor(dir: N): N;
  /** Moon brightness 0..1 this frame (Allen's law × above-horizon fade), for the scene's moonlight. */
  readonly moonLight: number;
  update(p: NightSkyUpdate): void;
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
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const h = (i: number, j: number) => hash(i * 57 + j * 131);
  const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, oct: number): number {
  let s = 0, a = 0.5, f = 1;
  for (let o = 0; o < oct; o++) { s += a * vnoise(x * f + o * 13.1, y * f - o * 7.7); a *= 0.5; f *= 2.1; }
  return s;
}
/** Great-circle distance and bearing (deg) from (lat1, lon1) to (lat2, lon2). */
function arc(lat1: number, lon1: number, lat2: number, lon2: number): [number, number] {
  const r = Math.PI / 180;
  const p1 = lat1 * r, p2 = lat2 * r, dl = (lon2 - lon1) * r;
  const c = Math.sin(p1) * Math.sin(p2) + Math.cos(p1) * Math.cos(p2) * Math.cos(dl);
  const d = Math.acos(Math.max(-1, Math.min(1, c))) / r;
  const brg = Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl));
  return [d, brg];
}

/** Bake the lunar albedo / relief map (selenographic equirectangular, row 0 = south pole). ~20 ms. */
export function bakeMoonTexture(width = 512, height = 256): THREE.DataTexture {
  const data = new Uint8Array(width * height * 4);
  // Small craters: random over the sphere, denser in the highlands (the maria are younger, smoother).
  const craters: [number, number, number][] = [];
  for (let i = 0; i < 700; i++) {
    const lat = (Math.asin(hash(i * 3.1) * 2 - 1) * 180) / Math.PI, lon = hash(i * 7.3) * 360 - 180;
    craters.push([lat, lon, 0.4 + Math.pow(hash(i * 11.9), 3) * 4.5]);
  }
  const rays = RAYED.map(([, , , , , n], ci) => Array.from({ length: n }, (_, k) => (k / n) * Math.PI * 2 + (hash(ci * 31 + k) - 0.5) * 0.7));
  for (let j = 0; j < height; j++) {
    const lat = -90 + ((j + 0.5) / height) * 180;
    for (let i = 0; i < width; i++) {
      const lon = -180 + ((i + 0.5) / width) * 360;
      const nx = lon / 9, ny = lat / 9;
      // Mare coverage, edges broken up by noise.
      const edgeN = fbm(nx * 1.7, ny * 1.7, 4) - 0.5;
      let mare = 0;
      for (const [mlat, mlon, mr] of MARIA) {
        const [d] = arc(lat, lon, mlat, mlon);
        if (d > mr * 1.6) continue;
        mare = Math.max(mare, 1 - THREE.MathUtils.smoothstep(d + edgeN * mr * 0.45, mr * 0.7, mr * 1.12));
      }
      // Highland brightness and texture; maria darker, slightly mottled.
      const hi = 0.92 + (fbm(nx * 4, ny * 4, 4) - 0.5) * 0.22;
      const mo = 0.5 + (fbm(nx * 2.5 + 40, ny * 2.5, 3) - 0.5) * 0.14;
      let albedo = hi + (mo - hi) * mare;
      let relief = 0.5 + (fbm(nx * 9, ny * 9, 3) - 0.5) * 0.6 * (1 - mare * 0.7);
      // Craters: darker floors, brighter rims (mostly in the highlands).
      for (const [clat, clon, cr] of craters) {
        if (Math.abs(clat - lat) > cr * 1.3) continue;
        const [d] = arc(lat, lon, clat, clon);
        if (d > cr * 1.3) continue;
        const t = d / cr, w = 1 - mare * 0.75;
        albedo += (t < 0.8 ? -0.05 : 0.07 * (1 - Math.abs(t - 1) / 0.3)) * w;
        relief += (t < 0.85 ? -0.25 : 0.2) * w * (1 - THREE.MathUtils.smoothstep(t, 0.9, 1.3));
      }
      // Ray systems.
      RAYED.forEach(([clat, clon, cr, len, bright], ci) => {
        const [d, brg] = arc(clat, clon, lat, lon);
        if (d > len * 1.2) return;
        if (d < cr * 1.6) { albedo += bright * 1.2 * (1 - d / (cr * 1.6)); return; }
        let s = 0;
        for (const a of rays[ci]) {
          let da = Math.abs(brg - a);
          if (da > Math.PI) da = Math.PI * 2 - da;
          const perp = Math.sin(Math.min(da, Math.PI / 2)) * d;
          s = Math.max(s, Math.exp(-(perp * perp) / (0.25 + d * 0.035)) * (0.45 + 0.55 * hash(ci * 7 + a * 13)));
        }
        albedo += bright * 0.7 * s * Math.exp(-d / (len * 0.45)) * (0.4 + 0.9 * vnoise(d * 1.3, ci * 5 + brg * 3));
        albedo += bright * 0.35 * Math.exp(-(d - cr) / 1.5); // ejecta blanket
      });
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
  const uStarsOn = uniform(0);
  const uTime = uniform(0);
  const uSkyglow = uniform(0); // zenith luminance of artificial skyglow
  const uLimitBase = uniform(6.6); // naked-eye limiting magnitude under a natural (rural) sky
  const uDomeDir = uniform(new THREE.Vector3(0, 0, -1));
  const uDomeOn = uniform(0);
  const uGlowColor = uniform(new THREE.Color(1.0, 0.68, 0.42));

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

  // ---------------------------------------------------------------------------------------------- dome term
  function domeColor(dir: N): N {
    const col = vec3(0).toVar();
    const above = smoothstep(-0.02, 0.015, dir.y);
    const trans = airTransmittance(dir.y);

    // Moon disc.
    const cosM = dot(dir, uMoonDir);
    const p = vec2(dot(dir, uMoonRight), dot(dir, uMoonUp)).div(uMoonSize);
    const rr = p.length();
    const aa = max(fwidth(rr), 0.002);
    const disc = float(1).sub(smoothstep(float(1).sub(aa), float(1).add(aa), rr)).mul(cosM.greaterThan(0).toFloat());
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
    const moonCol = vec3(1.0, 0.96, 0.9).mul(lit).add(vec3(0.62, 0.74, 1.0).mul(shine));
    col.addAssign(moonCol.mul(disc).mul(trans).mul(above));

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
  const idx = new Uint32Array(n * 6);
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
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('starColor', new THREE.BufferAttribute(color, 3));
  geo.setAttribute('starMag', new THREE.BufferAttribute(mag, 1));
  geo.setAttribute('starSeed', new THREE.BufferAttribute(seed, 1));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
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
    const bg = dot(texture(skyViewTex, skyViewUv(dir)).rgb.add(moonSkyGlow(dir).mul(6.0)).add(skyglow(dir)), vec3(0.2126, 0.7152, 0.0722));
    const lg = log2(max(bg.div(0.016), 1.0)).mul(0.30103);
    const mLim = uLimitBase.sub(lg.mul(3.5)).sub(max(lg.sub(1.0), 0.0).mul(4.0));
    const vis = clamp(mLim.sub(m).div(1.2).add(0.15), 0.0, 1.0);
    // Flux, gently compressed (the eye and the display): mag 0 → 1.
    const flux = pow(float(10.0), m.mul(-0.4 * 0.62));
    // Scintillation: stronger and faster toward the horizon.
    const low = float(1).sub(clamp(dir.y, 0.0, 1.0));
    const tw = sin(uTime.mul(mix(9.0, 17.0, sd)).add(sd.mul(61.0))).mul(sin(uTime.mul(mix(5.0, 11.0, sd.mul(7.3).fract())).add(sd.mul(17.0))));
    const twinkle = float(1).add(tw.mul(mix(0.12, 0.6, low.pow(3.0))));
    const above = smoothstep(-0.01, 0.03, dir.y);
    const k = flux.mul(vis).mul(twinkle).mul(psf).mul(above).mul(uStarBright).mul(uStarsOn).mul(2.2);
    return attribute('starColor', 'vec3').mul(airTransmittance(dir.y)).mul(k);
  })();

  const stars = new THREE.Mesh(geo, mat);
  stars.name = 'Star field';
  stars.layers.set(noDepthLayer);
  stars.frustumCulled = false;
  stars.renderOrder = -999;
  stars.matrixAutoUpdate = false;

  const m4 = new THREE.Matrix4();
  const m3 = new THREE.Matrix3();
  const tmp = new THREE.Vector3();
  const pole = new THREE.Vector3();
  let radius = 4400;
  const camPos = new THREE.Vector3();

  const sys: NightSkySystem = {
    stars,
    moonTexture,
    domeColor,
    moonLight: 0,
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
      sys.place(camPos, radius);
    },
    place(cameraPos, r) {
      camPos.copy(cameraPos);
      radius = r;
      stars.matrix.copy(m4).scale(tmp.set(r, r, r)).setPosition(cameraPos);
      stars.matrixWorldNeedsUpdate = true;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      moonTexture.dispose();
    },
  };
  return sys;
}
