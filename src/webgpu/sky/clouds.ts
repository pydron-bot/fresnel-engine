/**
 * Volumetric clouds (Nature plan Batch C + v0.16.0 photorealistic multi-scattering & cirrus overhaul:
 * Nubis 2017, Nubis³, Frostbite/UE5 Hillaire 3-octave multi-scattering, RDR2 atmosphere, Ghost of Tsushima):
 *
 *  - **C1 — Procedural 3D & 2D volumes baked once at startup (zero network downloads):**
 *      • `64³` RGBA8 `Data3DTexture` base shape volume: Perlin-Worley (`R`), medium inverted Worley (`G`),
 *        fine inverted Worley (`B`), and Nubis³ Alligator cellular ridge (`A`).
 *      • `32³` RGBA8 `Data3DTexture` fine detail erosion volume (3-octave Worley + Alligator wisps) sampled at
 *        two scales (`760 m` medium billows + `280 m` micro-cauliflower edge sculpting).
 *      • `256²` RGBA8 tileable Horizon weather map (`R` = cumulus coverage, `G` = anvil/upper layer,
 *        `B` = cloud type stratus→cumulus, `A` = storm/density variation).
 *      • `256²` RG8 domain-warped wind-streaked ice-crystal **cirrus** filament texture (`7.5 km` upper deck).
 *  - **C2 — Spherical-shell adaptive ray-marcher (56 steps + 6-tap light cone):**
 *      • Dynamic curved Earth shell (`R = 6371 km`, user-tunable altitude `800–2400 m` & preset-scaled depth),
 *        conservative scene-depth & below-horizon culling, coarse empty-space leaps, blue-noise ray jitter,
 *        and a 6-tap rising-stride sun light cone (5 local + 1 long-range `1.5 km` cloud-to-cloud shadow tap).
 *      • True **3-octave energy-conserving multi-scattering** (`Σ aⁿ · e^(−bⁿ τ) · P(cos θ, cⁿ g)`) with
 *        properly calibrated physical sun irradiance, electric silver-lining forward scatter, Nubis Beer-Powder
 *        dark-edge sculpting, and sky-matched cool slate-blue (noon) / twilight violet-indigo (sunset) undersides.
 *      • High-altitude `7.5 km` feathery **cirrus** ice-crystal layer catching bright white midday light and
 *        rose-gold / magenta sunset alpenglow behind the 3D cumulus deck.
 *  - **C3 — Checkerboard march + temporal reprojection:**
 *      • Resolves at 0.75× screen size into a ping-pong history (opacity-weighted inverse distance and wind reprojection, 3×3 neighbourhood clamp).
 *        6.11 marched 1 pixel of each 2×2 block per frame (0.375× rays); 6.12 marches 1 of each 4×4 block
 *        (0.1875×, Horizon's amortisation) except near or inside the deck (`CloudQuality.block`).
 *  - **C4/C5 — Cloud shadow map & reflection integration:**
 *      • `256²` top-down cloud transmittance shadow map (`±450 m`) projected onto terrain, plaza, and grass,
 *        plus a 10-step `reflectionDome` (with matching 3-octave multi-scattering + cirrus) shown strictly
 *        during water mirror & IBL probe captures.
 *  - **C6/C7 — Fly-through support, Storm lightning, Cloud Presets & Show → cloud cost.**
 *  - **6.12 cost controls (`CloudQuality`):** 4×4 ray amortisation, a sun light map (sun-aligned optical depth in
 *    wind-drifted space, replacing the 6-tap light cone), distance LOD (detail fade + longer far steps) and a sky
 *    mask (covered pixels skip the resolve; no-sky frames skip both passes). On a Quadro P1000 at 1280×720 the
 *    passes drop from ~2.1–3.4 ms to ~0.65–0.85 ms below or above the deck (`examples/cloud-lab`, scripts/cloud-bench.mjs).
 */
import * as THREE from 'three/webgpu';
import type { LateLayer } from '../post/lateLayer';
import { StormCapture } from './stormCapture';
import { bakeOnce } from '../core/bakeOnce';
import {
  abs, acos, asin, Break, cameraPosition, clamp, cos, dot, exp, float, floor, Fn, fract, getViewPosition, If, int, ivec2, length, Loop, max, min, mix,
  normalize, outputStruct, positionLocal, positionWorld, pow, property, screenUV, select, sin, smoothstep, sqrt, texture, texture3DLevel, uniform,
  vec2, vec3, vec4,
} from 'three/tsl';
import { blueNoiseNode } from '../core/bluenoise';
import { fx } from '../core/shaderfx';
import { tileFbm } from '../core/tex';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const CLOUD_R_EARTH = 6371000.0;
const R_EARTH = CLOUD_R_EARTH;
export const CLOUD_BASE = 1350.0;
export const CLOUD_TOP = 4000.0;
/**
 * Scene depth at or above which a pixel counts as open sky for the clouds (the sky dome writes no depth, so sky is the
 * cleared 1.0). Was 0.9995, which with a standard depth buffer is only ≈ 2000 × the near plane: a camera 2 m above
 * the sea (near = 2 m) saw clouds painted over every mountain past 4 km. 1 − 1e-5 reaches ≈ 45–60 km for any near
 * plane from 2 to 40 m with a 60 km far plane, and is still ~160 steps of a 24-bit depth buffer away from 1.
 */
export const CLOUD_SKY_DEPTH = 0.99999;
export const CLOUD_CIRRUS_ALT = 7600.0;
const CIRRUS_ALT = CLOUD_CIRRUS_ALT;
const SHADOW_SPAN = 900.0; // ±450 m around plaza/lake
/** Wind direction (xz) shared by the density field, the light map and the drift (must match everywhere). */
export const CLOUD_WIND_DIR = new THREE.Vector2(0.82, 0.57);
const WIND_DIR = CLOUD_WIND_DIR;
/** Sun light map (6.12): texels per side, span (m, in wind-drifted space), the sun's minimum elevation it assumes. */
const LM_RES = 512;
const LM_SPAN = 32000.0;
const LM_MIN_SUN_Y = 0.12;
/** The light map's sunward window (m) and its weight, calibrated against the 6-tap cone's look (see sunOpticalDepth). */
const LM_WINDOW = 1000.0;
const LM_GAIN = 0.72;
/**
 * Sky irradiance probes (6.25, after RDR2, Bauer SIGGRAPH 2019): a camera-following top-down grid of probes, each the
 * cosine-weighted sky irradiance seen from the ground through the clouds. Texels per side, metres per texel, rays per
 * probe per update, march steps through the low deck.
 */
export const SKY_PROBE_RES = 32;
export const SKY_PROBE_SPACING = 256.0;
const SKY_PROBE_SPAN = SKY_PROBE_RES * SKY_PROBE_SPACING;
const SKY_PROBE_RAYS = 16;
const SKY_PROBE_STEPS = 8;
/** Seconds between probe updates, and how much of the history each update replaces. */
const SKY_PROBE_PERIOD = 0.1;
const SKY_PROBE_BLEND = 0.25;

export interface CloudPresetConfig {
  cloudCoverage: number;
  cloudType: number;
  cloudDensity: number;
  cloudSilver: number;
  cloudCirrus: number;
  cloudAltitude: number;
}

export const CLOUD_PRESETS: Record<string, CloudPresetConfig> = {
  'Fair-weather cumulus':  { cloudCoverage: 0.54, cloudType: 0.76, cloudDensity: 1.15, cloudSilver: 1.35, cloudCirrus: 0.55, cloudAltitude: 1350 },
  'Dramatic sunset':       { cloudCoverage: 0.60, cloudType: 0.74, cloudDensity: 1.25, cloudSilver: 1.75, cloudCirrus: 0.78, cloudAltitude: 1200 },
  'Towering thunderheads': { cloudCoverage: 0.74, cloudType: 0.98, cloudDensity: 1.55, cloudSilver: 1.55, cloudCirrus: 0.55, cloudAltitude: 1100 },
  'Layered stratus':       { cloudCoverage: 0.78, cloudType: 0.16, cloudDensity: 0.95, cloudSilver: 0.95, cloudCirrus: 0.25, cloudAltitude: 1050 },
  'Wispy cirrus':          { cloudCoverage: 0.22, cloudType: 0.38, cloudDensity: 0.75, cloudSilver: 1.25, cloudCirrus: 0.95, cloudAltitude: 1750 },
};

// ---------------------------------------------------------------- CPU procedural 3D/2D volume bakers (deterministic)

function hash3(x: number, y: number, z: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Tileable 3D value noise on integer period `p`. */
function tileValue3(x: number, y: number, z: number, p: number, seed: number): number {
  const gx = x * p, gy = y * p, gz = z * p;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
  const fx = gx - x0, fy = gy - y0, fz = gz - z0;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const wx0 = ((x0 % p) + p) % p, wx1 = (wx0 + 1) % p;
  const wy0 = ((y0 % p) + p) % p, wy1 = (wy0 + 1) % p;
  const wz0 = ((z0 % p) + p) % p, wz1 = (wz0 + 1) % p;
  const c000 = hash3(wx0, wy0, wz0, seed), c100 = hash3(wx1, wy0, wz0, seed);
  const c010 = hash3(wx0, wy1, wz0, seed), c110 = hash3(wx1, wy1, wz0, seed);
  const c001 = hash3(wx0, wy0, wz1, seed), c101 = hash3(wx1, wy0, wz1, seed);
  const c011 = hash3(wx0, wy1, wz1, seed), c111 = hash3(wx1, wy1, wz1, seed);
  const c00 = c000 + (c100 - c000) * ux, c10 = c010 + (c110 - c010) * ux;
  const c01 = c001 + (c101 - c001) * ux, c11 = c011 + (c111 - c011) * ux;
  const c0 = c00 + (c10 - c00) * uy, c1 = c01 + (c11 - c01) * uy;
  return c0 + (c1 - c0) * uz;
}

/** 12 Perlin gradient directions (cube edge midpoints). */
const GRAD3 = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
/**
 * Tileable 3D gradient (true Perlin) noise on integer period `p`, quintic fade, mapped to ~0..1 (6.13; 6.11 used
 * value noise here, which is blockier and grid-aligned).
 */
function wrapCell(v: number, p: number): number {
  const r = v % p;
  return r < 0 ? r + p : r;
}

function gradDot(ix: number, iy: number, iz: number, p: number, seed: number, dx: number, dy: number, dz: number): number {
  const wx = ix < 0 ? ix + p : ix >= p ? ix - p : ix;
  const wy = iy < 0 ? iy + p : iy >= p ? iy - p : iy;
  const wz = iz < 0 ? iz + p : iz >= p ? iz - p : iz;
  const g = GRAD3[Math.floor(hash3(wx, wy, wz, seed) * 12) % 12];
  return g[0] * dx + g[1] * dy + g[2] * dz;
}

function tileGrad3(x: number, y: number, z: number, p: number, seed: number): number {
  const gx = x * p, gy = y * p, gz = z * p;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
  const fx = gx - x0, fy = gy - y0, fz = gz - z0;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const x1 = x0 + 1, y1 = y0 + 1, z1 = z0 + 1;
  const fx1 = fx - 1, fy1 = fy - 1, fz1 = fz - 1;
  const n000 = gradDot(x0, y0, z0, p, seed, fx, fy, fz);
  const n100 = gradDot(x1, y0, z0, p, seed, fx1, fy, fz);
  const n010 = gradDot(x0, y1, z0, p, seed, fx, fy1, fz);
  const n110 = gradDot(x1, y1, z0, p, seed, fx1, fy1, fz);
  const n001 = gradDot(x0, y0, z1, p, seed, fx, fy, fz1);
  const n101 = gradDot(x1, y0, z1, p, seed, fx1, fy, fz1);
  const n011 = gradDot(x0, y1, z1, p, seed, fx, fy1, fz1);
  const n111 = gradDot(x1, y1, z1, p, seed, fx1, fy1, fz1);
  const x00 = n000 + (n100 - n000) * ux;
  const x10 = n010 + (n110 - n010) * ux;
  const x01 = n001 + (n101 - n001) * ux;
  const x11 = n011 + (n111 - n011) * ux;
  const y0v = x00 + (x10 - x00) * uy;
  const y1v = x01 + (x11 - x01) * uy;
  const n = y0v + (y1v - y0v) * uz;
  return n < -0.5 / 0.62 ? 0 : n > 0.5 / 0.62 ? 1 : Math.min(1, Math.max(0, 0.5 + n * 0.62));
}

/** Tileable 3D fBm of true Perlin (gradient) noise (6.13; was value noise). */
function tileFbm3(x: number, y: number, z: number, baseP: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, p = baseP;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tileGrad3(x, y, z, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Pre-baked jittered cell centres for fast tileable 3D Worley & Alligator evaluation. */
function makeCellGrid(p: number, seed: number): Float32Array {
  const pts = new Float32Array(p * p * p * 3);
  let k = 0;
  for (let z = 0; z < p; z++) {
    for (let y = 0; y < p; y++) {
      for (let x = 0; x < p; x++) {
        pts[k++] = x + 0.12 + 0.76 * hash3(x, y, z, seed);
        pts[k++] = y + 0.12 + 0.76 * hash3(x, y, z, seed + 31);
        pts[k++] = z + 0.12 + 0.76 * hash3(x, y, z, seed + 73);
      }
    }
  }
  return pts;
}

/** Scratch outputs for zero-allocation {@link sampleWorley3} during volume bakes. */
let worleyF1 = 0;
let worleyAlli = 0;

/** Tileable 3D Worley F1 and F2-F1 (Alligator billow ridge) on period `p` (writes {@link worleyF1}, {@link worleyAlli}). */
function evalWorley3(x: number, y: number, z: number, p: number, pts: Float32Array, needAlli: boolean): void {
  const gx = x * p, gy = y * p, gz = z * p;
  const ix = Math.floor(gx), iy = Math.floor(gy), iz = Math.floor(gz);
  const p2 = p * p;
  let d1 = 9, d2 = 9;
  for (let dz = -1; dz <= 1; dz++) {
    const rz = iz + dz;
    const cz = rz < 0 ? wrapCell(rz, p) : rz >= p ? rz - p : rz;
    const oz = rz - cz - gz;
    const zBase = cz * p2;
    for (let dy = -1; dy <= 1; dy++) {
      const ry = iy + dy;
      const cy = ry < 0 ? wrapCell(ry, p) : ry >= p ? ry - p : ry;
      const oy = ry - cy - gy;
      const yBase = zBase + cy * p;
      for (let dx = -1; dx <= 1; dx++) {
        const rx = ix + dx;
        const cx = rx < 0 ? wrapCell(rx, p) : rx >= p ? rx - p : rx;
        const base = (yBase + cx) * 3;
        const px = pts[base] + (rx - cx) - gx;
        const py = pts[base + 1] + oy;
        const pz = pts[base + 2] + oz;
        const d = px * px + py * py + pz * pz;
        if (d < d1) { d2 = d1; d1 = d; }
        else if (d < d2) { d2 = d; }
      }
    }
  }
  const f1 = d1 >= 1 ? 1 : Math.sqrt(d1);
  worleyF1 = 1 - f1;
  if (needAlli) {
    const f2 = d2 >= 2.25 ? 1.5 : Math.sqrt(d2);
    const a = (f2 - f1) * 1.55;
    worleyAlli = a < 0 ? 0 : a > 1 ? 1 : a;
  }
}

function clamp01(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v; }
function remapCpu(v: number, lo: number, hi: number, nlo: number, nhi: number): number {
  return nlo + clamp01((v - lo) / (hi - lo)) * (nhi - nlo);
}

/** Bake 64³ RGBA8 base shape volume (Perlin-Worley, med Worley, fine Worley, Nubis³ Alligator). */
function bakeShapeVolume(): THREE.Data3DTexture {
  return bakeOnce('clouds-shape', () => bakeShapeVolumeUncached());
}

function bakeShapeVolumeUncached(): THREE.Data3DTexture {
  const S = 64;
  const data = new Uint8Array(S * S * S * 4);
  const g4 = makeCellGrid(4, 11);
  const g8 = makeCellGrid(8, 29);
  const g12 = makeCellGrid(12, 53);
  const g16 = makeCellGrid(16, 97);

  let idx = 0;
  for (let z = 0; z < S; z++) {
    const fz = (z + 0.5) / S;
    for (let y = 0; y < S; y++) {
      const fy = (y + 0.5) / S;
      for (let x = 0; x < S; x++) {
        const fx = (x + 0.5) / S;
        const perlin = tileFbm3(fx, fy, fz, 4, 3, 7);
        evalWorley3(fx, fy, fz, 4, g4, true);
        const w4 = worleyF1, a4 = worleyAlli;
        evalWorley3(fx, fy, fz, 8, g8, true);
        const w8 = worleyF1, a8 = worleyAlli;
        evalWorley3(fx, fy, fz, 12, g12, true);
        const w12 = worleyF1, a12 = worleyAlli;
        evalWorley3(fx, fy, fz, 16, g16, false);
        const w16 = worleyF1;

        const worleyFbm = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
        // Cohesive Horizon Perlin-Worley: broad connected cloud domes dilated by Worley lobes (never fragmented pebbles!).
        const pw = clamp01(remapCpu(perlin, (1 - worleyFbm) * 0.78, 1, 0, 1) * 0.72 + worleyFbm * 0.34);
        const medW = clamp01(w8 * 0.65 + w12 * 0.35);
        const fineW = clamp01(w12 * 0.55 + w16 * 0.45);
        // Nubis³ Alligator: inverted cellular ridge billow (F2 - F1) layered across 3 octaves for cauliflower erosion.
        const alli = clamp01(a4 * 0.50 + a8 * 0.33 + a12 * 0.17);

        data[idx++] = Math.round(pw * 255);
        data[idx++] = Math.round(medW * 255);
        data[idx++] = Math.round(fineW * 255);
        data[idx++] = Math.round(alli * 255);
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'clouds: 64³ shape volume';
  return tex;
}

/** Bake 32³ RGBA8 fine erosion detail volume (Worley 3-octave in RGB + Nubis³ Alligator in A). */
function bakeDetailVolume(): THREE.Data3DTexture {
  return bakeOnce('clouds-detail', () => bakeDetailVolumeUncached());
}

function bakeDetailVolumeUncached(): THREE.Data3DTexture {
  const S = 32;
  const data = new Uint8Array(S * S * S * 4);
  const g4 = makeCellGrid(4, 131);
  const g8 = makeCellGrid(8, 173);
  const g16 = makeCellGrid(16, 211);

  let idx = 0;
  for (let z = 0; z < S; z++) {
    const fz = (z + 0.5) / S;
    for (let y = 0; y < S; y++) {
      const fy = (y + 0.5) / S;
      for (let x = 0; x < S; x++) {
        const fx = (x + 0.5) / S;
        evalWorley3(fx, fy, fz, 4, g4, true);
        const w4 = worleyF1, a4 = worleyAlli;
        evalWorley3(fx, fy, fz, 8, g8, true);
        const w8 = worleyF1, a8 = worleyAlli;
        evalWorley3(fx, fy, fz, 16, g16, true);
        const w16 = worleyF1, a16 = worleyAlli;
        const alli = clamp01(a4 * 0.48 + a8 * 0.34 + a16 * 0.18);
        data[idx++] = Math.round(w4 * 255);
        data[idx++] = Math.round(w8 * 255);
        data[idx++] = Math.round(w16 * 255);
        data[idx++] = Math.round(alli * 255);
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, S, S, S);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'clouds: 32³ detail volume';
  return tex;
}

/** Bake 256² tileable Horizon weather map: R = cohesive cumulus continents, G = high anvil, B = type, A = density. */
function bakeWeatherMap(): THREE.DataTexture {
  return bakeOnce('clouds-weather', () => bakeWeatherMapUncached());
}

function bakeWeatherMapUncached(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  let idx = 0;
  for (let y = 0; y < S; y++) {
    const fy = y / S;
    for (let x = 0; x < S; x++) {
      const fx = x / S;
      // Low-frequency cohesive cloud continents (period 2 & 3) so cumulus builds into huge dramatic mountain-like banks!
      const n1 = tileFbm(fx, fy, 2, 4, 19);
      const n2 = tileFbm(fx + 0.37, fy + 0.61, 4, 4, 47);
      const nType = tileFbm(fx + 0.19, fy + 0.83, 2, 3, 83);
      const nDens = tileFbm(fx + 0.71, fy + 0.23, 3, 3, 127);
      const covA = clamp01(remapCpu(n1, 0.28, 0.72, 0, 1));
      const covB = clamp01(remapCpu(n2, 0.34, 0.78, 0, 1));
      const type = clamp01(remapCpu(nType, 0.22, 0.78, 0, 1));
      const dens = clamp01(0.65 + 0.35 * nDens);
      data[idx++] = Math.round(covA * 255);
      data[idx++] = Math.round(covB * 255);
      data[idx++] = Math.round(type * 255);
      data[idx++] = Math.round(dens * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'clouds: 256² weather map';
  return tex;
}

// Offset needed at 5% intervals to give the requested *mean weather mask* over the tile before 3D
// shaping. Invert mean(clamp(1.25 * max(R, 0.62 * G) + offset)) by bisection on the baked 8-bit texels.
// Keep the contrast between lanes and banks, and move all calibration work outside the ray march.
const COVERAGE_OFFSETS = [
  -1.25, -0.9675, -0.8448, -0.7511, -0.6712, -0.6000, -0.5343, -0.4731, -0.4147, -0.3581,
  -0.3027, -0.2483, -0.1905, -0.1316, -0.0683, 0.0005, 0.0770, 0.1664, 0.2788, 0.4438, 1,
];
export function coverageOffset(coverage: number): number {
  const f = clamp01(coverage) * (COVERAGE_OFFSETS.length - 1);
  const i = Math.min(Math.floor(f), COVERAGE_OFFSETS.length - 2);
  return THREE.MathUtils.lerp(COVERAGE_OFFSETS[i], COVERAGE_OFFSETS[i + 1], f - i);
}

/** Bake 256² tileable wind-streaked feathery ice-crystal cirrus texture (R = sweeping streaks, G = fine mare's tails). */
function bakeCirrusMap(): THREE.DataTexture {
  return bakeOnce('clouds-cirrus', () => bakeCirrusMapUncached());
}

function bakeCirrusMapUncached(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  let idx = 0;
  for (let y = 0; y < S; y++) {
    const fy = y / S;
    for (let x = 0; x < S; x++) {
      const fx = x / S;
      // Domain-warped high-altitude jet-stream streaks (crisp visible feathered filaments).
      const wx = tileFbm(fx, fy, 2, 3, 241) * 0.26;
      const wy = tileFbm(fx + 0.41, fy + 0.73, 2, 3, 277) * 0.16;
      const sx = fx + wx;
      const sy = fy + wy;
      const ridge1 = 1 - Math.abs(tileFbm(sx * 1.0, sy * 3.0, 2, 4, 313) * 2 - 1);
      const ridge2 = 1 - Math.abs(tileFbm(sx * 2.0 + 0.27, sy * 6.0 + 0.19, 3, 4, 359) * 2 - 1);
      const mask = clamp01(remapCpu(tileFbm(fx + 0.13, fy + 0.59, 2, 3, 401), 0.24, 0.74, 0, 1));
      const broad = clamp01(Math.pow(ridge1, 1.35) * (0.25 + 0.75 * mask));
      const fine = clamp01(Math.pow(ridge2, 1.65) * (0.35 + 0.65 * broad));
      data[idx++] = Math.round(broad * 255);
      data[idx++] = Math.round(fine * 255);
      data[idx++] = Math.round(mask * 255);
      data[idx++] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'clouds: 256² cirrus map';
  return tex;
}

// ---------------------------------------------------------------- shared TSL helpers

export const tslRemap = (v: N, lo: N, hi: N, nlo: N, nhi: N): N =>
  nlo.add(clamp(v.sub(lo).div(max(hi.sub(lo), 1e-4)), 0, 1).mul(nhi.sub(nlo)));

/** Henyey-Greenstein phase function (normalised to 1/(4π)). */
export const hgPhase = (cosTheta: N, g: N): N => {
  const g2 = g.mul(g);
  return float(1).sub(g2).div(pow(max(float(1).add(g2).sub(g.mul(2).mul(cosTheta)), 1e-4), 1.5).mul(12.56637));
};

/**
 * Order a local volume and the resolved weather decks by visible distance. Each
 * layer is premultiplied radiance plus transmission. Only the surface term uses
 * the local projected shadow, which is folded into local.a. The deck itself is
 * attenuated by the local medium alone. Blend the two ray orders near contact
 * so depth jitter in the sparse march cannot abruptly swap opaque silhouettes.
 */
export function compositeCloudLayers(background: N, deck: N, deckInvKm: N, local: N, moments: N): N {
  const opacity = clamp(moments.y, 0, 1).toVar();
  const relativeDistance = moments.x.mul(deckInvKm).div(max(opacity, 0.0001));
  const deckFirst = smoothstep(0.9, 1.1, relativeDistance).toVar();
  const surface = background.mul(deck.a).mul(local.a);
  const throughLocal = float(1).sub(opacity.mul(float(1).sub(deckFirst)));
  const throughDeck = mix(float(1), deck.a, deckFirst);
  return surface.add(deck.rgb.mul(throughLocal)).add(local.rgb.mul(throughDeck));
}

/** Ray intersection distances (tNear, tFar) against a sphere of radius `R` centred at `(0, -R_EARTH, 0)`. */
export const raySphere = (ro: N, rd: N, radius: N): N => {
  const oc = vec3(ro.x, ro.y.add(R_EARTH), ro.z);
  const b = dot(oc, rd);
  const c = dot(oc, oc).sub(radius.mul(radius));
  const disc = b.mul(b).sub(c);
  const ok = disc.greaterThanEqual(0);
  const s = sqrt(max(disc, 0));
  return select(ok, vec2(b.negate().sub(s), b.negate().add(s)), vec2(-1, -1));
};

// Exit above the camera when inside the shell, enter below it when outside. For downward
// rays inside the shell the entry is negative: never sample the exit across the planet.
export function cirrusDistance(ro: N, rd: N): N {
  const hit = raySphere(ro, rd, float(R_EARTH + CIRRUS_ALT)).toVar();
  return select(rd.y.greaterThan(0), hit.y, hit.x);
}

// ---------------------------------------------------------------- shared uniforms & system

export interface CloudUniforms {
  time: N;
  wind: N;
  coverage: N;
  /** Calibrated weather-map offsets for low and middle decks. */
  coverageBias: N;
  /** Projected altitude and effective thickness of the alto shadow tap (metres). */
  midShadow: N;
  type: N;
  density: N;
  silver: N;
  cirrus: N;
  baseAlt: N;
  topAlt: N;
  /** 0 = Horizon (Nubis), 1 = RDR2, 2 = Ghost. */
  phaseMode: N;
  /** 0 = Alligator (Nubis³), 1 = Perlin-Worley. */
  noiseMode: N;
  rain: N;
  night: N;
  sunDir: N;
  sunCol: N;
  skyTop: N;
  skyShadow: N;
  skyHoriz: N;
  cirrusCol: N;
  /** World-space flash burst position/intensity for storm lightning (C7). */
  lightning: N;
  shadowsOn: N;
  shadowCenter: N;
  enabled: N;
  /** 1 = read sunlight from the sun light map (6.12), 0 = the 6-tap light cone. */
  lightMapOn: N;
  /** Light map centre in wind-drifted coordinates (`xz − windDir·drift`), metres. */
  lightMapCenter: N;
  /** 1 = distance LOD (detail fade, longer far steps). */
  lodOn: N;
  /** 6.13 low deck: height-profile thickness (m), macro shape tile (m), detail strength (1 = 6.11), tower amount. */
  lowOn: N;
  lowT: N;
  lowScale: N;
  lowDetail: N;
  towering: N;
  /** 6.13 mid (alto) deck: on, base / top (m), coverage, type, density, profile thickness, shape tile, detail. */
  midOn: N;
  midBase: N;
  midTop: N;
  midCoverage: N;
  midType: N;
  midDensity: N;
  midT: N;
  midScale: N;
  midDetail: N;
  /** 6.13 high layer extras (cirrus is `cirrus`): cirrocumulus ripples, cirrostratus veil (+ 22° halo). */
  cirrocumulus: N;
  cirrostratus: N;
  /** 6.13: 1 = skip empty space with the 2D cloud distance field. */
  sdfOn: N;
  /** 6.13: cloudbow strength (0 = off). */
  cloudbow: N;
}

/**
 * One volumetric deck as the density function sees it (6.13). The low deck (cumulus family, towers) reads the
 * original uniforms; the mid deck (altocumulus / altostratus) its own.
 */
export interface CloudLayer {
  index: 0 | 1;
  base: N;
  top: N;
  coverage: N;
  type: N;
  density: N;
  /** Height-profile thickness (m): the 6.11 deck depth for this type. */
  T: N;
  /** Macro shape tile (m); the detail scales follow it. */
  scale: N;
  /** Detail erosion strength (1 = 6.11). */
  detail: N;
  /** Tower amount (low deck only). */
  towering: N | null;
  /** Weather-map tile (m) and offset (decorrelates the decks). */
  weatherScale: number;
  weatherOffset: [number, number];
}

/** A deck's look (6.13). `depth` overrides the type's thickness; `towerTop` is the towers' top altitude (m). */
export interface CloudLayerLook {
  coverage: number;
  type: number;
  density?: number;
  altitude?: number;
  depth?: number;
  scale?: number;
  detail?: number;
}

/**
 * Cost controls (6.12). Every field switches at run time (no shader rebuild); `CLOUD_QUALITY_CLASSIC` is the 6.11 path.
 *  - `block`: rays per frame. 2 = one pixel of each 2×2 block (6.11), 4 = one of each 4×4 block (Horizon), 'auto' = 4
 *    except near or inside the cloud deck, where fast parallax would smear a 16-frame history.
 *  - `lightMap`: sunlight from a precomputed sun-aligned optical-depth map instead of 6 extra density taps per step.
 *  - `lod`: drop the edge detail with distance (it aliases there anyway) and lengthen far steps.
 *  - `skyMask`: the resolve pass skips covered pixels, and both passes are skipped when no sky is in view.
 */
export interface CloudQuality {
  block: 2 | 4 | 'auto';
  lightMap: boolean;
  lod: boolean;
  skyMask: boolean;
  /** 6.13: skip clear air with a 2D distance field (jump to the nearest cloud column). */
  skip: boolean;
  /**
   * 6.25: sky irradiance probes (see {@link CloudSystem.skyAmbientAt}): ground under thick cloud gets less sky light,
   * clear gaps more. Off: every lookup is 1.
   */
  skyProbes?: boolean;
}
// `skip` is off by default: on the P1000 it saved nothing in typical skies (the nearest cloud column is never far, and
// the lookup costs a fetch per clear-air step); it pays only in very sparse skies (isolated storm cells).
export const CLOUD_QUALITY_DEFAULT: Readonly<CloudQuality> = { block: 'auto', lightMap: true, lod: true, skyMask: true, skip: false, skyProbes: true };
export const CLOUD_QUALITY_CLASSIC: Readonly<CloudQuality> = { block: 2, lightMap: false, lod: false, skyMask: false, skip: false, skyProbes: false };

export interface CloudUpdateOpts {
  volumetric: boolean;
  coverage: number;
  type: number;
  density?: number;
  silver?: number;
  cirrus?: number;
  altitude?: number;
  /** 6.13: the low deck's thickness (m); default 1550 + 1950·type. */
  depth?: number;
  phase: string;
  noise: string;
  shadows: boolean;
  /** 6.13 low deck: macro shape tile (m, default 6400), detail strength (default 1). */
  scale?: number;
  detail?: number;
  /** 6.13 cumulonimbus: 0–1 share of cells that tower, and their top altitude (m, default 10500). */
  towering?: number;
  towerTop?: number;
  /** 6.13 mid (alto) deck; null / coverage 0 = off. */
  mid?: CloudLayerLook | null;
  /** 6.13 high layer extras (0–1). */
  cirrocumulus?: number;
  cirrostratus?: number;
  /** 6.13: cloudbow strength (default 1; 0 = off). */
  cloudbow?: number;
}

/**
 * Cloud genera (6.13): a full sky look per WMO type, for `CloudUpdateOpts` / `GameSky.cloudLook`. Each one sets
 * every deck (the others off), so a type is shown on its own; mix them by hand for real skies.
 */
export interface CloudTypeLook {
  description: string;
  low: CloudLayerLook & { towering?: number; towerTop?: number };
  mid: CloudLayerLook | null;
  cirrus: number;
  cirrocumulus: number;
  cirrostratus: number;
  silver: number;
  rain: number;
}
export const CLOUD_TYPES: Record<string, CloudTypeLook> = {
  Cumulus: { description: 'Low, puffy, flat-based fair-weather clouds with cauliflower tops.',
    low: { coverage: 0.5, type: 0.72, density: 1.15, altitude: 1300 }, mid: null, cirrus: 0.15, cirrocumulus: 0, cirrostratus: 0, silver: 1.35, rain: 0 },
  'Cumulus congestus': { description: 'Towering cumulus growing tall, before a storm.',
    low: { coverage: 0.42, type: 0.9, density: 1.35, altitude: 1200, towering: 0.7, towerTop: 6000 }, mid: null, cirrus: 0.2, cirrocumulus: 0, cirrostratus: 0, silver: 1.5, rain: 0.1 },
  Cumulonimbus: { description: 'Thunderstorm towers to ~11 km with flat anvil tops; dark, rainy bases.',
    low: { coverage: 0.4, type: 0.88, density: 2.4, altitude: 1100, towering: 1, towerTop: 10500, detail: 0.55 }, mid: null, cirrus: 0.35, cirrocumulus: 0, cirrostratus: 0, silver: 1.5, rain: 0.75 },
  Stratocumulus: { description: 'Low lumpy grey-white masses and rolls with gaps.',
    low: { coverage: 0.74, type: 0.28, density: 1.0, altitude: 1100, scale: 4200, detail: 0.85 }, mid: null, cirrus: 0, cirrocumulus: 0, cirrostratus: 0, silver: 1.0, rain: 0 },
  Stratus: { description: 'A flat, uniform grey low sheet: overcast, misty.',
    low: { coverage: 0.98, type: 0.02, density: 0.8, altitude: 700, scale: 9000, detail: 0.25 }, mid: null, cirrus: 0, cirrocumulus: 0, cirrostratus: 0, silver: 0.6, rain: 0.15 },
  Nimbostratus: { description: 'Thick, dark rain-bearing layer that hides the sun.',
    low: { coverage: 1, type: 0.35, density: 1.7, altitude: 800, depth: 3600, scale: 8000, detail: 0.4 },
    mid: { coverage: 0.9, type: 0.3, density: 1.2, altitude: 4200, scale: 7000, detail: 0.3 }, cirrus: 0, cirrocumulus: 0, cirrostratus: 0, silver: 0.5, rain: 0.9 },
  Altocumulus: { description: 'Mid-level white/grey patches of small puffs in rows or sheets.',
    low: { coverage: 0, type: 0.5 }, mid: { coverage: 0.62, type: 0.35, density: 1.1, altitude: 4000, scale: 2200, detail: 1.1 }, cirrus: 0.1, cirrocumulus: 0, cirrostratus: 0, silver: 1.3, rain: 0 },
  Altostratus: { description: 'Grey-blue mid-level sheet; the sun shows as through frosted glass.',
    low: { coverage: 0, type: 0.5 }, mid: { coverage: 1, type: 0.05, density: 0.11, altitude: 4500, scale: 9000, detail: 0.1 }, cirrus: 0, cirrocumulus: 0, cirrostratus: 0.25, silver: 0.9, rain: 0 },
  Cirrus: { description: 'High, thin, wispy ice-crystal strands ("mares\' tails").',
    low: { coverage: 0, type: 0.5 }, mid: null, cirrus: 0.95, cirrocumulus: 0, cirrostratus: 0, silver: 1.25, rain: 0 },
  Cirrocumulus: { description: 'High, small white grains in ripples ("mackerel sky").',
    low: { coverage: 0, type: 0.5 }, mid: null, cirrus: 0.15, cirrocumulus: 0.9, cirrostratus: 0, silver: 1.25, rain: 0 },
  Cirrostratus: { description: 'High, thin milky veil over the sky with a 22° halo round the sun.',
    low: { coverage: 0, type: 0.5 }, mid: null, cirrus: 0.25, cirrocumulus: 0, cirrostratus: 0.9, silver: 1.0, rain: 0 },
  'Fair-weather mix': { description: 'Cumulus under a few altocumulus and cirrus streaks.',
    low: { coverage: 0.46, type: 0.7, density: 1.15, altitude: 1300 }, mid: { coverage: 0.38, type: 0.3, density: 0.9, altitude: 4300, scale: 2400 }, cirrus: 0.5, cirrocumulus: 0.2, cirrostratus: 0, silver: 1.35, rain: 0 },
  'Approaching front': { description: 'Cirrostratus and altostratus thickening ahead of rain, stratocumulus below.',
    low: { coverage: 0.6, type: 0.3, density: 1.1, altitude: 1100, scale: 4500, detail: 0.8 }, mid: { coverage: 0.8, type: 0.2, density: 0.6, altitude: 4200, scale: 6000, detail: 0.35 }, cirrus: 0.4, cirrocumulus: 0, cirrostratus: 0.6, silver: 1.0, rain: 0.2 },
};

export interface CloudSystem {
  /** Optional local cell. Invalidate the pipeline after attaching or detaching. */
  formation?: import('./formation').CloudFormation | import('./stormFront').StormFront;
  uniforms: CloudUniforms;
  shapeTex: THREE.Data3DTexture;
  detailTex: THREE.Data3DTexture;
  weatherTex: THREE.DataTexture;
  cirrusTex: THREE.DataTexture;
  shadowTexture: THREE.Texture;
  /** Sun light map (512×1024 RGBA16F). Top = low-deck optical depths 0–3, bottom = 4–6 plus the
   * terrain shadow from the mid deck. Slice 7 at the low deck's top is identically zero and implicit. */
  lightMapTexture: THREE.Texture;
  /** Cost controls; mutate freely (see {@link CloudQuality}). */
  quality: CloudQuality;
  /** Light-map rebuilds so far (diagnostics). */
  readonly lightMapBuilds: number;
  /** Distance-field rebuilds so far (diagnostics). */
  readonly sdfBuilds: number;
  /** Empty-space skip distance (m along `rd`) from clear-air point `p` for a deck (6.13, TSL). */
  emptySkip(p: N, rd: N, layer: CloudLayer): N;
  /** Force a light-map rebuild on the next `update` (e.g. to time one). */
  invalidateLightMap(): void;
  /** Sun optical depth toward the sun from `p` (`pNow`), map or cone per `quality.lightMap` (TSL). */
  sunOpticalDepth(p: N, layer?: CloudLayer): N;
  /** The decks (6.13): [low, mid]. */
  layers: readonly [CloudLayer, CloudLayer];
  /** Density of either deck at `p` (6.13). */
  sampleLayerDensity(p: N, withDetail: boolean, dist: N | undefined, layer: CloudLayer): N;
  /** Lightweight 10-step volumetric cloud dome shown ONLY during water mirror & IBL probe captures. */
  reflectionDome: THREE.Mesh;
  /**
   * Lightning bolts' part in front of the clouds (`LightningSystem.front`, set by `GameSky`), or null. The post
   * chain's cloud composite draws it and adds it back over the clouds it would otherwise hide it behind.
   */
  boltsFront?: LateLayer | null;
  /** Sample cloud density at world position `p` (explicit LOD 0, WGSL-uniform); `dist` (m from the camera) enables
   * the 6.12 distance LOD of the detail erosion when `quality.lod` is on. */
  sampleDensity(p: N, withDetail: boolean, dist?: N): N;
  /** Evaluate high-altitude 7.5 km feathery ice-crystal cirrus layer along `(ro, rd)`. */
  sampleCirrus(ro: N, rd: N, distance?: N): N;
  /** Update uniforms, storm lightning, and refresh the 256² top-down cloud shadow map when needed. */
  update(
    renderer: THREE.WebGPURenderer,
    camera: THREE.Camera,
    time: number,
    wind: number,
    rain: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    night: number,
    opts: CloudUpdateOpts,
  ): void;
  /**
   * Attach drifting cloud shadows to terrain, plaza, or grass via shaderfx. 6.25: also the sky irradiance probes'
   * local sky-light factor on the material's ambient occlusion (`ao` slot: indirect light only).
   */
  addShadowsTo(material: THREE.NodeMaterial): void;
  /** Sky irradiance probe map (6.25): `SKY_PROBE_RES²` RGBA16F, rgb = sky irradiance at the probe (relative units). */
  readonly skyProbeTexture: THREE.Texture;
  /** Probe map updates so far (diagnostics). */
  readonly skyProbeBuilds: number;
  /** The live probe map's render target (diagnostics: read it back with `renderer.readRenderTargetPixelsAsync`). */
  readonly skyProbeTarget: THREE.RenderTarget;
  /**
   * The sky light at world position `p` relative to the sky light at the camera, per channel (TSL `vec3`; 1 when the
   * probes are off, the clouds are off, or `p` is outside the map). The engine's ambient light (IBL, hemisphere light,
   * fog colour) is the sky seen from the camera; multiply it by this for the sky seen from `p`: under a thick cloud
   * < 1, in a sunlit gap while the camera is in shade > 1. Clamped to 0.3–2.2.
   */
  skyAmbientAt(p: N): N;
  /** Sun transmittance through the clouds at world position `p` (TSL float, 1 = clear; the same map as {@link addShadowsTo}). */
  sunVisibilityAt(p: N): N;
  dispose(): void;
}

const cloudQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
/** 4×4 refresh order (6.12): frame f marches the block pixel `x + 4y` whose Bayer rank is f (spreads the updates). */
const BAYER4 = (() => {
  const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const inv = new Array<number>(16);
  m.forEach((rank, pos) => { inv[rank] = pos; });
  return inv;
})();
let cloudState = undefined as unknown as THREE.RendererUtils.RendererState;

/** The cloud palette's fixed tints, lerped toward every frame in `update` (module constants: no per-frame allocation). */
const CLOUD_TINT = {
  SUN_DAY: new THREE.Color(1.06, 1.03, 0.98),
  SUN_GOLDEN: new THREE.Color(1.45, 0.72, 0.30),
  /** 6.13.1: the sun just below the horizon, through hundreds of km of air: deep red-pink. */
  SUN_AFTERGLOW: new THREE.Color(1.35, 0.34, 0.30),
  SUN_NIGHT: new THREE.Color(0.26, 0.34, 0.56),
  TOP_GOLDEN: new THREE.Color(0.32, 0.30, 0.56),
  TOP_NIGHT: new THREE.Color(0.035, 0.055, 0.12),
  SHADOW_GOLDEN: new THREE.Color(0.22, 0.17, 0.30),
  SHADOW_NIGHT: new THREE.Color(0.018, 0.026, 0.055),
  HORIZ_GOLDEN: new THREE.Color(1.08, 0.58, 0.32),
  HORIZ_NIGHT: new THREE.Color(0.04, 0.06, 0.12),
  CIRRUS_GOLDEN: new THREE.Color(1.38, 0.72, 0.58),
  CIRRUS_NIGHT: new THREE.Color(0.14, 0.19, 0.32),
} as const;

/** Allocate a standalone `CloudUniforms` block (shared by `buildCloudSystem` and snapshot-isolated consumers). */
export function createCloudUniforms(): CloudUniforms {
  return {
    time: uniform(0),
    wind: uniform(1),
    coverage: uniform(0.48),
    coverageBias: uniform(new THREE.Vector2(coverageOffset(0.48), coverageOffset(0))),
    midShadow: uniform(new THREE.Vector2()),
    type: uniform(0.72),
    density: uniform(1.25),
    silver: uniform(1.25),
    cirrus: uniform(0.45),
    baseAlt: uniform(CLOUD_BASE),
    topAlt: uniform(CLOUD_TOP),
    phaseMode: uniform(0),
    noiseMode: uniform(0),
    rain: uniform(0.35),
    night: uniform(0),
    sunDir: uniform(new THREE.Vector3(0.5, 0.3, 0.8)),
    sunCol: uniform(new THREE.Color(1, 0.85, 0.65)),
    skyTop: uniform(new THREE.Color(0.28, 0.50, 0.88)),
    skyShadow: uniform(new THREE.Color(0.26, 0.36, 0.54)),
    skyHoriz: uniform(new THREE.Color(0.85, 0.62, 0.42)),
    cirrusCol: uniform(new THREE.Color(1.0, 0.96, 0.92)),
    lightning: uniform(new THREE.Vector4(0, 2200, 1200, 0)),
    shadowsOn: uniform(1),
    shadowCenter: uniform(new THREE.Vector2(0, 0)),
    enabled: uniform(1),
    lightMapOn: uniform(0),
    lightMapCenter: uniform(new THREE.Vector2(0, 0)),
    lodOn: uniform(0),
    lowOn: uniform(1),
    lowT: uniform(CLOUD_TOP - CLOUD_BASE),
    lowScale: uniform(6400),
    lowDetail: uniform(1),
    towering: uniform(0),
    midOn: uniform(0),
    midBase: uniform(4200),
    midTop: uniform(5200),
    midCoverage: uniform(0),
    midType: uniform(0.3),
    midDensity: uniform(1),
    midT: uniform(1000),
    midScale: uniform(2400),
    midDetail: uniform(1),
    cirrocumulus: uniform(0),
    cirrostratus: uniform(0),
    sdfOn: uniform(0),
    cloudbow: uniform(1),
  };
}

/** Construct the `[LOW, MID]` deck descriptors referencing `u`. */
export function createCloudLayers(u: CloudUniforms): readonly [CloudLayer, CloudLayer] {
  const LOW: CloudLayer = {
    index: 0, base: u.baseAlt, top: u.topAlt, coverage: u.coverage, type: u.type, density: u.density,
    T: u.lowT, scale: u.lowScale, detail: u.lowDetail, towering: u.towering, weatherScale: 14500, weatherOffset: [0, 0],
  };
  const MID: CloudLayer = {
    index: 1, base: u.midBase, top: u.midTop, coverage: u.midCoverage, type: u.midType, density: u.midDensity,
    T: u.midT, scale: u.midScale, detail: u.midDetail, towering: null, weatherScale: 9000, weatherOffset: [0.37, 0.61],
  };
  return [LOW, MID] as const;
}

/**
 * Copy all scalar/vector fields of `src` into `dst` (e.g. freezing a snapshot of `CloudSystem.uniforms` for a
 * strip-renewed sky panorama so concurrent live updates cannot race or tear strips across a command buffer).
 */
export function copyCloudUniforms(dst: CloudUniforms, src: CloudUniforms): void {
  dst.time.value = src.time.value;
  dst.wind.value = src.wind.value;
  dst.coverage.value = src.coverage.value;
  dst.coverageBias.value.copy(src.coverageBias.value);
  dst.midShadow.value.copy(src.midShadow.value);
  dst.type.value = src.type.value;
  dst.density.value = src.density.value;
  dst.silver.value = src.silver.value;
  dst.cirrus.value = src.cirrus.value;
  dst.baseAlt.value = src.baseAlt.value;
  dst.topAlt.value = src.topAlt.value;
  dst.phaseMode.value = src.phaseMode.value;
  dst.noiseMode.value = src.noiseMode.value;
  dst.rain.value = src.rain.value;
  dst.night.value = src.night.value;
  dst.sunDir.value.copy(src.sunDir.value);
  dst.sunCol.value.copy(src.sunCol.value);
  dst.skyTop.value.copy(src.skyTop.value);
  dst.skyShadow.value.copy(src.skyShadow.value);
  dst.skyHoriz.value.copy(src.skyHoriz.value);
  dst.cirrusCol.value.copy(src.cirrusCol.value);
  dst.lightning.value.copy(src.lightning.value);
  dst.shadowsOn.value = src.shadowsOn.value;
  dst.shadowCenter.value.copy(src.shadowCenter.value);
  dst.enabled.value = src.enabled.value;
  dst.lightMapOn.value = src.lightMapOn.value;
  dst.lightMapCenter.value.copy(src.lightMapCenter.value);
  dst.lodOn.value = src.lodOn.value;
  dst.lowOn.value = src.lowOn.value;
  dst.lowT.value = src.lowT.value;
  dst.lowScale.value = src.lowScale.value;
  dst.lowDetail.value = src.lowDetail.value;
  dst.towering.value = src.towering.value;
  dst.midOn.value = src.midOn.value;
  dst.midBase.value = src.midBase.value;
  dst.midTop.value = src.midTop.value;
  dst.midCoverage.value = src.midCoverage.value;
  dst.midType.value = src.midType.value;
  dst.midDensity.value = src.midDensity.value;
  dst.midT.value = src.midT.value;
  dst.midScale.value = src.midScale.value;
  dst.midDetail.value = src.midDetail.value;
  dst.cirrocumulus.value = src.cirrocumulus.value;
  dst.cirrostratus.value = src.cirrostratus.value;
  dst.sdfOn.value = src.sdfOn.value;
  dst.cloudbow.value = src.cloudbow.value;
}

/**
 * Build the shared TSL density & cirrus evaluators over a caller-supplied `CloudUniforms` block and the baked
 * `shapeTex` / `detailTex` / `weatherTex` / `cirrusTex` textures (single source of truth across live volumetric march
 * and snapshot-isolated consumers such as `CachedSkyClouds`).
 */
export function makeCloudFieldSamplers(
  u: CloudUniforms,
  layers: readonly [CloudLayer, CloudLayer],
  shapeTex: THREE.Data3DTexture,
  detailTex: THREE.Data3DTexture,
  weatherTex: THREE.DataTexture,
  cirrusTex: THREE.DataTexture,
): {
  sampleLayerDensity: (p: N, withDetail: boolean, dist: N | undefined, L: CloudLayer) => N;
  sampleDensity: (p: N, withDetail: boolean, dist?: N) => N;
  sampleCirrus: (ro: N, rd: N, distance?: N) => N;
} {
  const weatherNode = texture(weatherTex);
  const cirrusNode = texture(cirrusTex);
  const [LOW] = layers;

  /**
   * Horizon 2017 + Nubis³ density evaluator at world position `p`:
   * Uses flat condensation base (LCL), tall rounded cauliflower towers, and 2-stage Worley/Alligator detail
   * erosion (`760 m` medium billows + `280 m` micro-cauliflower edge sculpting).
   */
  const sampleLayerDensity = (p: N, withDetail: boolean, dist: N | undefined, L: CloudLayer): N => Fn(() => {
    const radial = length(vec3(p.x, p.y.add(R_EARTH), p.z)).sub(R_EARTH);
    const T = max(L.T, float(300.0));
    const hm = radial.sub(L.base).toVar(); // metres above the deck base
    const h = clamp(hm.div(T), 0, 1).toVar();
    const hRaw = clamp(hm.div(T), 0, 4); // past 1 only inside towers

    // Wind-driven drift & altitude shear (tall towers lean gracefully downwind).
    const drift = u.time.mul(u.wind.mul(16.0).add(5.0));
    const windDir = vec2(0.82, 0.57);
    const skew = windDir.mul(min(hRaw, float(1.6)).mul(540.0));
    const wPos = p.xz.add(skew).sub(windDir.mul(drift));
    const wUv = wPos.div(L.weatherScale).add(vec2(0.5 + L.weatherOffset[0], 0.5 + L.weatherOffset[1]));
    const weather = weatherNode.sample(wUv).level(float(0)).toVar();

    // Cohesive cloud banks separated by clear sky lanes + anvil spread near tower tops.
    const covBase = max(weather.r, weather.g.mul(0.62));
    const offset = L.index === 0 ? u.coverageBias.x : u.coverageBias.y;
    const covCtrl = clamp(covBase.mul(1.25).add(offset), 0, 1).toVar();
    const cType = clamp(mix(weather.b, L.type, 0.80), 0, 1).toVar();

    // Crisp flat condensation base (LCL) + rounded dome by cloud type (stratus → cumulonimbus), in metres (6.13).
    const typeTop = mix(float(0.32), float(0.98), cType).mul(T);
    let cellTop: N = typeTop;
    let domeStart: N = float(0.58);
    // The upper dome may broaden existing cells. Only explicitly enabled towers can create a new one.
    let covAdd: N = smoothstep(T.mul(0.64), T.mul(0.90), hm).mul(smoothstep(0.58, 1.0, cType))
      .mul(0.28).mul(smoothstep(0, 0.35, covCtrl));
    let towerBand: N = null;
    if (L.towering) {
      // 6.13 cumulonimbus: where the weather map's upper-layer channel is high, cells tower to the deck top with a
      // flat anvil spreading wider than the tower near the top.
      const tw = L.towering;
      const towerTopM = max(L.top.sub(L.base), T);
      // Isolated cells: with towering = 1 about 8 % of the area towers; the anvil spreads ~2× wider.
      // Towers narrow with height and their walls wander (the cumulus coverage channel perturbs the mask), so they
      // are not cylinders.
      const hn = clamp(hm.div(towerTopM), 0, 1);
      // Cells from a 2.6× coarser read of the weather map (storm cells are 5–10 km across, not cumulus-sized).
      const wCell = float(0).toVar();
      If(tw.greaterThan(0.01), () => {
        wCell.assign(weatherNode.sample(wPos.div(L.weatherScale * 2.6).add(vec2(0.21, 0.43))).level(float(0)).g);
      });
      const towerField = wCell.add(weather.r.sub(0.5).mul(0.1)).add(weather.g.sub(0.5).mul(0.08)).sub(hn.mul(0.05));
      const tm = smoothstep(float(0.86).sub(tw.mul(0.17)), float(0.93).sub(tw.mul(0.17)), towerField).mul(select(tw.greaterThan(0.01), float(1), float(0))).toVar();
      const anvilMask = smoothstep(float(0.70).sub(tw.mul(0.17)), float(0.86).sub(tw.mul(0.17)), wCell.add(weather.g.sub(0.5).mul(0.08))).mul(select(tw.greaterThan(0.01), float(1), float(0)));
      cellTop = mix(typeTop, towerTopM, tm);
      domeStart = mix(float(0.58), float(0.9), tm);
      towerBand = smoothstep(towerTopM.mul(0.80), towerTopM.mul(0.87), hm).mul(float(1).sub(smoothstep(towerTopM.mul(0.94), towerTopM, hm))).mul(anvilMask).toVar();
      covAdd = covAdd.add(tm.mul(0.45)).add(towerBand.mul(0.6));
    }
    const baseFlat = smoothstep(T.mul(0.01), T.mul(0.09), hm);
    const domeTop = float(1.0).sub(smoothstep(cellTop.mul(domeStart), cellTop, hm));
    const hGrad = baseFlat.mul(domeTop).toVar();
    if (towerBand) hGrad.assign(max(hGrad, towerBand));
    const cov = clamp(covCtrl.add(covAdd), 0, 1).toVar();

    const out = float(0).toVar();
    const rough = cov.mul(hGrad);
    If(rough.greaterThan(0.010), () => {
      // Broad cohesive macro 3D shape (~6.4 km tile so cumulus towers form massive mountain-like cloud banks, not pebbles!).
      // 6.19: the shape volume repeats every `scale` metres, and a deck seen from below spans tens of tiles (the
      // same cells marching across the sky, plainest once distance LOD has faded the detail). Warp its lookup by a
      // second, rotated read of the weather map at a scale incommensurate with the tile (3.7 tiles, 37° turned): the
      // pattern no longer repeats, at the cost of one 2D fetch where there is cloud.
      const wx = wPos.x.mul(0.7986).sub(wPos.y.mul(0.6018)), wz = wPos.x.mul(0.6018).add(wPos.y.mul(0.7986));
      const warpS = weatherNode.sample(vec2(wx, wz).div(L.scale.mul(3.7)).add(vec2(0.71, 0.29))).level(float(0));
      const warp = vec2(warpS.r.sub(0.5), warpS.b.sub(0.5)).mul(0.4);
      const baseUvw = vec3(
        p.x.add(skew.x).sub(windDir.x.mul(drift)).div(L.scale).add(warp.x),
        hRaw.mul(0.85),
        p.z.add(skew.y).sub(windDir.y.mul(drift)).div(L.scale).add(warp.y),
      );
      const shape = texture3DLevel(shapeTex, baseUvw, float(0)).toVar();
      // Keep macro shape cohesive (Perlin-Worley dominant); let fine Worley/Alligator carve crisp cauliflower billows!
      const baseFbm = select(
        u.noiseMode.lessThan(0.5),
        shape.r.mul(0.84).add(shape.a.mul(0.16)),
        shape.r.mul(0.78).add(shape.g.mul(0.15)).add(shape.b.mul(0.07)),
      );
      const baseCloud = tslRemap(baseFbm, float(1).sub(cov).mul(0.88), float(1), float(0), float(1)).mul(hGrad).toVar();

      // Physical cloud extinction (~0.045–0.075 m⁻¹): solid opaque cores WITHOUT saturating the 6-tap sun cone to 0!
      const densScale = weather.a.mul(L.density).mul(float(0.046).add(u.rain.mul(0.014)));

      if (withDetail) {
        const k1 = L.detail.mul(0.38), k2 = L.detail.mul(0.24);
        const s1 = L.scale.mul(920.0 / 6400.0), s2 = L.scale.mul(320.0 / 6400.0);
        // 6.12 distance LOD: the edge detail is unresolvable (and aliases) far away. The ~320 m tufts fade out over
        // 4–7 km, the ~920 m billows over 10–18 km; past those the fetches are skipped.
        const w1 = dist ? select(u.lodOn.greaterThan(0.5), float(1).sub(smoothstep(10000.0, 18000.0, dist)), float(1)).toVar() : float(1);
        const w2 = dist ? select(u.lodOn.greaterThan(0.5), float(1).sub(smoothstep(4000.0, 7000.0, dist)), float(1)).toVar() : float(1);
        // Past the fade the erosion is replaced by its average effect (detail ≈ 0.5), so far clouds keep their coverage.
        const farCloud = tslRemap(tslRemap(baseCloud, k1.mul(0.5), float(1), float(0), float(1)), k2.mul(0.5), float(1), float(0), float(1));
        If(baseCloud.greaterThan(0.004).and(w1.lessThan(0.01)), () => {
          out.assign(farCloud.mul(densScale));
        });
        If(baseCloud.greaterThan(0.004).and(w1.greaterThanEqual(0.01)), () => {
          // Stage 1 detail erosion (~920 m bold cauliflower billows).
          const detUvw1 = vec3(
            p.x.sub(windDir.x.mul(drift.mul(1.22))).div(s1),
            p.y.sub(L.base).div(s1).add(u.time.mul(0.007)),
            p.z.sub(windDir.y.mul(drift.mul(1.22))).div(s1),
          );
          const det1 = texture3DLevel(detailTex, detUvw1, float(0)).toVar();
          const detFbm1 = select(
            u.noiseMode.lessThan(0.5),
            det1.a.mul(0.58).add(det1.g.mul(0.26)).add(det1.b.mul(0.16)),
            det1.r.mul(0.60).add(det1.g.mul(0.26)).add(det1.b.mul(0.14)),
          );
          const detMod1 = mix(detFbm1, float(1).sub(detFbm1), clamp(h.mul(3.2), 0, 1));
          const eroded1 = mix(tslRemap(baseCloud, k1.mul(0.5), float(1), float(0), float(1)), tslRemap(baseCloud, detMod1.mul(k1), float(1), float(0), float(1)), w1).toVar();

          // Stage 2 micro-cauliflower edge sculpting (~320 m crisp tufts right along sunlit cloud rims!).
          If(w2.lessThan(0.01), () => {
            eroded1.assign(tslRemap(eroded1, k2.mul(0.5), float(1), float(0), float(1)));
          });
          If(eroded1.greaterThan(0.003).and(eroded1.lessThan(0.58)).and(w2.greaterThan(0.01)), () => {
            const detUvw2 = vec3(
              p.x.sub(windDir.x.mul(drift.mul(1.45))).div(s2),
              p.y.sub(L.base).div(s2),
              p.z.sub(windDir.y.mul(drift.mul(1.45))).div(s2),
            );
            const det2 = texture3DLevel(detailTex, detUvw2, float(0));
            const micro = select(u.noiseMode.lessThan(0.5), det2.a, det2.b);
            const microMod = mix(micro, float(1).sub(micro), clamp(h.mul(2.4), 0, 1));
            eroded1.assign(mix(tslRemap(eroded1, k2.mul(0.5), float(1), float(0), float(1)), tslRemap(eroded1, microMod.mul(k2), float(1), float(0), float(1)), w2));
          });

          out.assign(eroded1.mul(densScale));
        });
      } else {
        out.assign(baseCloud.mul(densScale).mul(0.84));
      }
    });
    return out;
  })();
  /** The low deck's density (the 6.11 entry point). */
  const sampleDensity = (p: N, withDetail: boolean, dist?: N): N => sampleLayerDensity(p, withDetail, dist, LOW);

  /**
   * The high layer at 7.6 km, 2D (no march): returns `vec4(radianceRgb, alpha)`. Cirrus (wind-streaked ice
   * filaments), 6.13 cirrocumulus (small grains in ripples, "mackerel sky") and cirrostratus (a thin milky veil with
   * the 22° ice-crystal halo round the sun: red inner edge, bluish outer).
   */
  const sampleCirrus = (ro: N, rd: N, distance?: N): N => Fn(() => {
    const res = vec4(0, 0, 0, 0).toVar();
    const anyHigh = u.cirrus.add(u.cirrocumulus).add(u.cirrostratus);
    const tCir = distance ?? cirrusDistance(ro, rd).toVar();
    If(anyHigh.greaterThan(0.01).and(tCir.greaterThan(0)).and(abs(rd.y).greaterThan(0.015)), () => {
      const pCir = ro.add(rd.mul(tCir));
      const drift = u.time.mul(u.wind.mul(12.0).add(4.0));
      const cUv1 = pCir.xz.sub(vec2(0.82, 0.57).mul(drift)).div(20000.0).add(0.5);
      const cUv2 = pCir.xz.sub(vec2(0.74, 0.67).mul(drift.mul(1.3))).div(9200.0).add(vec2(0.31, 0.67));
      const s1 = cirrusNode.sample(cUv1).level(float(0)).toVar();
      const s2 = cirrusNode.sample(cUv2).level(float(0));
      const horizFade = smoothstep(0.015, 0.16, abs(rd.y)).toVar();
      const cosT = max(dot(rd, u.sunDir), 0).toVar();
      const sunUp = smoothstep(-0.08, 0.14, u.sunDir.y).mul(float(1).sub(u.night)).toVar();
      const halo = pow(cosT, 5.0).mul(0.65).add(pow(cosT, 22.0).mul(1.15)).mul(u.silver.mul(0.65));
      // 6.13.2: at 7.6 km the sun is gone ~2.8° below the horizon; past that the high layer is only sky-lit.
      const ciDip = Math.sqrt((2 * CIRRUS_ALT) / R_EARTH);
      const ciLit = smoothstep(-ciDip - 0.006, -ciDip + 0.004, asin(clamp(u.sunDir.y, -1, 1)));
      // 6.14: the same per-altitude low-sun light as the volumetric decks (7.6 km sees the sun ~2.8° past sunset).
      const elCi = asin(clamp(u.sunDir.y, -1, 1)).add(ciDip);
      const elCiC = max(elCi, 0.0035);
      const amCi = float(1).div(sin(elCiC).add(pow(elCiC.mul(57.29578).add(6.07995), -1.6364).mul(0.50572)));
      const tCi = exp(vec3(0.06, 0.14, 0.27).mul(Math.exp(-CIRRUS_ALT / 8000)).mul(amCi).negate());
      const lowCi = float(1).sub(smoothstep(0.03, 0.2, elCi)).mul(float(1).sub(u.night.mul(0.5))).mul(ciLit);
      const ciCol = mix(u.cirrusCol, tCi.div(max(tCi.x, 1e-4)).mul(pow(tCi.x, 0.3)).mul(1.35), lowCi);
      const lit: N = ciCol.mul(float(1.45).add(halo.mul(sunUp))).mul(float(1).sub(u.night.mul(0.86))).mul(mix(float(0.22), float(1), ciLit)).toVar();

      // Cirrus.
      const rawWisp = s1.r.mul(0.60).add(s1.g.mul(0.45)).add(s2.g.mul(0.42));
      const wisp = smoothstep(float(0.44).sub(u.cirrus.mul(0.26)), float(0.92).sub(u.cirrus.mul(0.18)), rawWisp);
      const aCi = clamp(wisp.mul(u.cirrus).mul(0.82), 0, 0.80).mul(horizFade).toVar();
      const rgb = lit.mul(aCi).toVar();
      const keep = float(1).sub(aCi).toVar();

      // Cirrocumulus: cellular grains (~120 m) from the detail volume, rippled across the wind, in patches.
      If(u.cirrocumulus.greaterThan(0.01), () => {
        const cc = pCir.xz.sub(vec2(0.82, 0.57).mul(drift)).toVar();
        const warp = s2.r.mul(2.2);
        const ripple = sin(dot(cc, vec2(-0.57, 0.82)).div(260.0).add(warp)).mul(0.5).add(0.5);
        const grains = texture3DLevel(detailTex, vec3(cc.div(1900.0), 0.37), float(0)).g;
        const patchMask = smoothstep(0.25, 0.65, cirrusNode.sample(cc.div(26000.0).add(vec2(0.13, 0.71))).level(float(0)).b);
        const v = grains.mul(mix(float(1), ripple, 0.55)).mul(mix(float(0.55), float(1), patchMask));
        const aCc = smoothstep(float(0.56).sub(u.cirrocumulus.mul(0.24)), float(0.72).sub(u.cirrocumulus.mul(0.16)), v)
          .mul(u.cirrocumulus).mul(0.95).mul(horizFade);
        rgb.addAssign(lit.mul(0.95).mul(aCc).mul(keep));
        keep.mulAssign(float(1).sub(aCc));
      });

      // Cirrostratus: a thin, almost even veil, brighter toward the sun, plus the 22° halo.
      If(u.cirrostratus.greaterThan(0.01), () => {
        const veilVar = s1.b.mul(0.35).add(0.65);
        const aCs = u.cirrostratus.mul(0.42).mul(veilVar).mul(horizFade);
        const forward = float(1.0).add(pow(cosT, 8.0).mul(2.2).mul(sunUp));
        rgb.addAssign(lit.mul(forward).mul(aCs).mul(keep));
        keep.mulAssign(float(1).sub(aCs));
        const thetaDeg = acos(clamp(dot(rd, u.sunDir), -1, 1)).mul(57.29578);
        const ring = exp(thetaDeg.sub(22.0).div(1.15).mul(thetaDeg.sub(22.0).div(1.15)).negate());
        const tint = mix(vec3(1.0, 0.72, 0.5), vec3(0.78, 0.9, 1.12), smoothstep(21.2, 23.6, thetaDeg));
        rgb.addAssign(u.sunCol.mul(tint).mul(ring).mul(u.cirrostratus).mul(0.55).mul(sunUp).mul(horizFade));
      });

      res.assign(vec4(rgb, float(1).sub(keep)));
    });
    return res;
  })();

  return { sampleLayerDensity, sampleDensity, sampleCirrus };
}

/** Build the shared cloud volumes, shadow map, reflection dome, and TSL density sampler. */
export function buildCloudSystem(scene: THREE.Scene): CloudSystem {
  const shapeTex = bakeShapeVolume();
  const detailTex = bakeDetailVolume();
  const weatherTex = bakeWeatherMap();
  const cirrusTex = bakeCirrusMap();

  const u = createCloudUniforms();
  const layers = createCloudLayers(u);
  const [LOW, MID] = layers;
  const quality: CloudQuality = { ...CLOUD_QUALITY_DEFAULT };
  const { sampleLayerDensity, sampleDensity, sampleCirrus } = makeCloudFieldSamplers(u, layers, shapeTex, detailTex, weatherTex, cirrusTex);

  // ---- 6.12: sun light map. Opacity-shadow-map style: for a point at height fraction h, follow the sun ray down to
  // the deck base (`q`, the map plane); every point on one sun ray shares `q`, so the optical depth from any height
  // up to the deck top is one column of 8 height slices. The density field only depends on `xz − windDir·drift`
  // (wind just slides it), so the map is stored in drifted coordinates and stays valid while the clouds drift: it is
  // rebuilt only when the sun, the cloud settings or the camera's drifted position move enough (a few times a minute
  // at most, typically never while the settings stay put).
  const lightMapRT = new THREE.RenderTarget(LM_RES, LM_RES * 2, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  lightMapRT.texture.generateMipmaps = false;
  lightMapRT.texture.name = 'clouds: sun light map';
  const lightMapNode = texture(lightMapRT.texture);
  const windDirN = vec2(WIND_DIR.x, WIND_DIR.y);
  const driftNode = (): N => u.time.mul(u.wind.mul(16.0).add(5.0));
  const sunYN = (): N => max(u.sunDir.y, LM_MIN_SUN_Y);

  // Project through the core of the alto deck, correcting for Earth's curvature so distant
  // samples stay inside the cell. Shared by the detailed terrain shadow and its far field.
  const midTerrainOD = (xz: N, sunY: N): N => {
    const height = u.midShadow.x.sub(dot(xz, xz).div(2.0 * R_EARTH));
    const dm = sampleLayerDensity(vec3(xz.x, height, xz.y), false, undefined, MID);
    return dm.mul(min(u.midShadow.y.div(sunY), float(450.0)));
  };

  const lightMapMat = new THREE.NodeMaterial();
  lightMapMat.name = 'clouds: sun light map build';
  lightMapMat.fragmentNode = Fn(() => {
    const suv = screenUV.toVar();
    const bottom = suv.y.greaterThanEqual(0.5).toVar();
    const vy = fract(suv.y.mul(2.0));
    const c = vec2(suv.x.sub(0.5), vy.sub(0.5)).mul(LM_SPAN).add(u.lightMapCenter);
    const q = c.add(windDirN.mul(driftNode())).toVar();
    const sunY = sunYN().toVar();
    const sunXZ = u.sunDir.xz.div(sunY).toVar();
    const thick = max(u.topAlt.sub(u.baseAlt), float(600.0)).toVar();
    const SUB = 4;
    const segLen = thick.div(7 * SUB).toVar(); // vertical metres per sample
    const ds = segLen.div(sunY).toVar(); // metres along the sun ray per sample
    // Integrate each of the 7 slabs between the 8 slice heights (k/7), then sum from the top down.
    const od: N[] = Array.from({ length: 7 }, () => float(0).toVar());
    If(u.lowOn.greaterThan(0.5), () => {
      for (let s = 6; s >= 0; s--) {
        Loop(SUB, ({ i }: { i: N }) => {
          const dh = float(s * SUB).add(float(i)).add(0.5).mul(segLen);
          const pxz = q.add(sunXZ.mul(dh));
          const a = u.baseAlt.add(dh);
          const p = vec3(pxz.x, a.sub(dot(pxz, pxz).div(2.0 * R_EARTH)), pxz.y);
          od[s].addAssign(sampleDensity(p, false).mul(ds));
        });
        if (s < 6) od[s].addAssign(od[s + 1]);
      }
    });
    const midOD = float(0).toVar();
    If(bottom.and(u.midOn.greaterThan(0.5)), () => {
      const projected = q.add(sunXZ.mul(u.midShadow.x.sub(u.baseAlt))).toVar();
      midOD.assign(midTerrainOD(projected, sunY));
    });
    return select(bottom, vec4(od[4], od[5], od[6], midOD), vec4(od[0], od[1], od[2], od[3]));
  })();
  let lightMapBuilds = 0;

  /** Optical depth from height fraction `h` up to the deck top, read from the map at `uvm` (two taps, 8 slices). */
  const lightMapOd = (uvm: N, h: N): N => {
    const vy = clamp(uvm.y, 1.0 / LM_RES, 1.0 - 1.0 / LM_RES).mul(0.5);
    const a = lightMapNode.sample(vec2(uvm.x, vy)).level(float(0));
    const b = lightMapNode.sample(vec2(uvm.x, vy.add(0.5))).level(float(0));
    const f = clamp(h, 0, 1).mul(7.0);
    const wa = max(float(1).sub(abs(vec4(f).sub(vec4(0, 1, 2, 3)))), vec4(0));
    const wb = max(float(1).sub(abs(vec4(f).sub(vec4(4, 5, 6, 7)))), vec4(0));
    return dot(a, wa).add(dot(b.xyz, wb.xyz));
  };

  // ---- 6.13: 2D cloud distance field for empty-space skipping. Per texel of a 512² map (same span and drifted
  // coordinates as the light map), whether any height of the column holds cloud (non-detail density, which detail
  // only ever erodes), then jump flooding (10 passes) for each texel's nearest occupied texel, per deck (low: RG,
  // mid: BA). A ray in clear air then jumps the horizontal distance to the nearest occupied column.
  const SDF_RES = 512;
  const SDF_FAR = -1.0e4; // "no seed" marker (texel coords)
  const makeSdfRt = (name: string) => {
    const rt = new THREE.RenderTarget(SDF_RES, SDF_RES, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    rt.texture.generateMipmaps = false;
    rt.texture.name = name;
    return rt;
  };
  const sdfRTs = [makeSdfRt('clouds: distance field A'), makeSdfRt('clouds: distance field B')];
  let sdfCur = 0;
  const sdfTexNode = texture(sdfRTs[0].texture);
  const sdfOccMat = new THREE.NodeMaterial();
  sdfOccMat.name = 'clouds: distance field seeds';
  sdfOccMat.fragmentNode = Fn(() => {
    const suv = screenUV.toVar();
    const c = suv.sub(0.5).mul(LM_SPAN).add(u.lightMapCenter);
    const xz = c.add(windDirN.mul(driftNode())).toVar();
    const occupied = (L: CloudLayer, n: number): N => {
      const occ = float(0).toVar();
      const span = max(L.top.sub(L.base), float(100.0)).toVar();
      Loop(n, ({ i }: { i: N }) => {
        const a = L.base.add(span.mul(float(i).add(0.5).div(n)));
        const pp = vec3(xz.x, a.sub(dot(xz, xz).div(2.0 * R_EARTH)), xz.y);
        occ.assign(max(occ, sampleLayerDensity(pp, false, undefined, L)));
      });
      return occ.greaterThan(0.0002);
    };
    const pix = suv.mul(SDF_RES);
    const lowSeed = vec2(SDF_FAR, SDF_FAR).toVar();
    If(u.lowOn.greaterThan(0.5), () => {
      lowSeed.assign(select(occupied(LOW, 16), pix, vec2(SDF_FAR, SDF_FAR)));
    });
    const midSeed = vec2(SDF_FAR, SDF_FAR).toVar();
    If(u.midOn.greaterThan(0.5), () => {
      midSeed.assign(select(occupied(MID, 8), pix, vec2(SDF_FAR, SDF_FAR)));
    });
    return vec4(lowSeed, midSeed);
  })();
  const jfaIn = texture(sdfRTs[0].texture);
  const jfaStep = uniform(1);
  const sdfJfaMat = new THREE.NodeMaterial();
  sdfJfaMat.name = 'clouds: distance field flood';
  sdfJfaMat.fragmentNode = Fn(() => {
    const suv = screenUV.toVar();
    const pix = suv.mul(SDF_RES).toVar();
    const best = jfaIn.sample(suv).toVar();
    const dLow = length(best.xy.sub(pix)).toVar();
    const dMid = length(best.zw.sub(pix)).toVar();
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nuv = suv.add(vec2(dx, dy).mul(jfaStep).div(SDF_RES));
        const ok = nuv.x.greaterThan(0).and(nuv.y.greaterThan(0)).and(nuv.x.lessThan(1)).and(nuv.y.lessThan(1));
        const cand = jfaIn.sample(clamp(nuv, 0.0005, 0.9995));
        const cl = length(cand.xy.sub(pix));
        const cm = length(cand.zw.sub(pix));
        If(ok.and(cl.lessThan(dLow)), () => { best.assign(vec4(cand.xy, best.zw)); dLow.assign(cl); });
        If(ok.and(cm.lessThan(dMid)), () => { best.assign(vec4(best.xy, cand.zw)); dMid.assign(cm); });
      }
    }
    return best;
  })();
  let sdfBuilds = 0;
  const buildSdf = (renderer: THREE.Renderer): void => {
    renderer.autoClear = false;
    cloudQuad.material = sdfOccMat;
    renderer.setRenderTarget(sdfRTs[0]);
    cloudQuad.render(renderer);
    let src = 0;
    cloudQuad.material = sdfJfaMat;
    for (let k = SDF_RES / 2; k >= 1; k >>= 1) {
      jfaIn.value = sdfRTs[src].texture;
      jfaStep.value = k;
      renderer.setRenderTarget(sdfRTs[1 - src]);
      cloudQuad.render(renderer);
      src = 1 - src;
    }
    jfaIn.value = sdfRTs[src].texture; // JFA+1: one more step-1 pass fixes most of JFA's rare misses
    jfaStep.value = 1;
    renderer.setRenderTarget(sdfRTs[1 - src]);
    cloudQuad.render(renderer);
    src = 1 - src;
    sdfCur = src;
    sdfTexNode.value = sdfRTs[sdfCur].texture;
    sdfBuilds++;
  };

  /**
   * 6.13 empty-space skip (m along the ray) from clear-air point `p`: the horizontal distance to the nearest occupied
   * column, less a 2-texel margin, over the ray's horizontal speed. 0 when off or outside the map.
   */
  const emptySkip = (p: N, rd: N, L: CloudLayer): N => Fn(() => {
    const skip = float(0).toVar();
    If(u.sdfOn.greaterThan(0.5), () => {
      const c = p.xz.sub(windDirN.mul(driftNode()));
      const uvm = c.sub(u.lightMapCenter).div(LM_SPAN).add(0.5).toVar();
      const inside = uvm.x.greaterThan(0.002).and(uvm.y.greaterThan(0.002)).and(uvm.x.lessThan(0.998)).and(uvm.y.lessThan(0.998));
      If(inside, () => {
        const seed = sdfTexNode.sample(uvm);
        const sp = L.index === 0 ? seed.xy : seed.zw;
        const dTex = length(sp.sub(uvm.mul(SDF_RES)));
        const dm = max(dTex.sub(2.0), 0).mul(LM_SPAN / SDF_RES);
        skip.assign(min(dm.div(max(length(rd.xz), 0.02)), float(30000.0)));
      });
    });
    return skip;
  })();

  /**
   * Sun optical depth from `pNow` (already × the 0.42 effective-scattering scale): the 6-tap light cone (5 rising
   * local taps + a 1.5 km macro tap), or with the light map a `LM_WINDOW` window of the map's column (no density
   * taps). Outside the map, or with the map off, the cone.
   */
  const sunOpticalDepth = (pNow: N, L: CloudLayer = LOW): N => (L.index === 1 ? sunOpticalDepthMid(pNow) : Fn(() => {
    const sunOD = float(0).toVar();
    const useCone = float(1).toVar();
    If(u.lightMapOn.greaterThan(0.5), () => {
      const radial = length(vec3(pNow.x, pNow.y.add(R_EARTH), pNow.z)).sub(R_EARTH);
      const thick = max(u.topAlt.sub(u.baseAlt), float(600.0));
      const above = radial.sub(u.baseAlt);
      const sunY = sunYN();
      const q = pNow.xz.sub(u.sunDir.xz.div(sunY).mul(above));
      const c = q.sub(windDirN.mul(driftNode()));
      const uvm = c.sub(u.lightMapCenter).div(LM_SPAN).add(0.5).toVar();
      // 8 slices band visibly once a slice is thicker than the 1 km window: tall (tower) decks use the cone.
      const inside = uvm.x.greaterThan(0.004).and(uvm.y.greaterThan(0.004)).and(uvm.x.lessThan(0.996)).and(uvm.y.lessThan(0.996))
        .and(thick.lessThan(4600.0)).and(u.sunDir.y.greaterThan(0.1));
      If(inside, () => {
        const h = above.div(thick);
        const h2 = above.add(sunY.mul(LM_WINDOW)).div(thick);
        sunOD.assign(max(lightMapOd(uvm, h).sub(lightMapOd(uvm, h2)), 0).mul(LM_GAIN * 0.42));
        useCone.assign(0);
      });
    });
    If(useCone.greaterThan(0.5), () => {
      // 6-tap sun light cone calibrated to optical depth [0..6]: 5 rising-stride local taps + 1 macro 1.5 km tap!
      const lStep = float(42.0).toVar();
      Loop(5, ({ i: li }: { i: N }) => {
        const lp = pNow.add(u.sunDir.mul(lStep.mul(float(li).add(0.55))));
        sunOD.addAssign(sampleDensity(lp, false).mul(lStep));
        lStep.mulAssign(1.52);
      });
      sunOD.addAssign(sampleDensity(pNow.add(u.sunDir.mul(1500.0)), false).mul(160.0));
      sunOD.mulAssign(0.42);
    });
    // 6.13: the mid deck shades the low one (altostratus dims the cumulus under it): one tap where the sun ray
    // crosses the cell core, weighted by the effective slant path through the profile.
    If(u.midOn.greaterThan(0.5), () => {
      const sunY = max(u.sunDir.y, 0.1);
      const dAlt = u.midShadow.x.sub(pNow.y);
      If(dAlt.greaterThan(0), () => {
        const tap = pNow.add(u.sunDir.mul(dAlt.div(sunY)));
        const path = min(u.midShadow.y.div(sunY), float(1800.0));
        sunOD.addAssign(sampleLayerDensity(tap, false, undefined, MID).mul(path).mul(0.42));
      });
    });
    return sunOD;
  })());
  /** Mid deck sunlight: a 3-tap cone (the deck is thin), × the same 0.42 scale. */
  const sunOpticalDepthMid = (pNow: N): N => Fn(() => {
    const od = float(0).toVar();
    od.addAssign(sampleLayerDensity(pNow.add(u.sunDir.mul(45.0)), false, undefined, MID).mul(70.0));
    od.addAssign(sampleLayerDensity(pNow.add(u.sunDir.mul(150.0)), false, undefined, MID).mul(140.0));
    od.addAssign(sampleLayerDensity(pNow.add(u.sunDir.mul(420.0)), false, undefined, MID).mul(300.0));
    return od.mul(0.42);
  })();

  // ---- C5: 256² top-down cloud shadow transmittance map (±450 m around plaza/lake)
  const shadowRT = new THREE.RenderTarget(256, 256, {
    type: THREE.UnsignedByteType,
    depthBuffer: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  shadowRT.texture.generateMipmaps = false;
  shadowRT.texture.name = 'clouds: shadow map';
  const shadowTexNode = texture(shadowRT.texture);

  const shadowMat = new THREE.NodeMaterial();
  shadowMat.fragmentNode = Fn(() => {
    const puv = screenUV.toVar();
    const wx = puv.x.sub(0.5).mul(SHADOW_SPAN).add(u.shadowCenter.x);
    const wz = puv.y.sub(0.5).mul(SHADOW_SPAN).add(u.shadowCenter.y);
    const midAlt = mix(u.baseAlt, u.topAlt, 0.34);
    const sunY = max(u.sunDir.y, 0.16);
    const projDist = midAlt.div(sunY);
    const cx = wx.add(u.sunDir.x.mul(projDist));
    const cz = wz.add(u.sunDir.z.mul(projDist));
    const optical = float(0).toVar();
    If(u.lowOn.greaterThan(0.5), () => {
      const d0 = sampleDensity(vec3(cx, mix(u.baseAlt, u.topAlt, 0.22), cz), false);
      const d1 = sampleDensity(vec3(cx.add(u.sunDir.x.mul(260.0)), mix(u.baseAlt, u.topAlt, 0.52), cz.add(u.sunDir.z.mul(260.0))), false);
      optical.assign(d0.add(d1).mul(220.0));
    });
    // A geometric midpoint falls above every Altostratus cell. Project through the core.
    If(u.midOn.greaterThan(0.5), () => {
      const projected = vec2(wx, wz).add(u.sunDir.xz.mul(u.midShadow.x.div(sunY))).toVar();
      optical.addAssign(midTerrainOD(projected, sunY));
    });
    const trans = mix(float(0.36), float(1.0), exp(optical.negate()));
    const sunFade = smoothstep(-0.02, 0.12, u.sunDir.y).mul(float(1).sub(u.night));
    const finalShadow = mix(float(1.0), trans, sunFade);
    return vec4(finalShadow, finalShadow, finalShadow, 1);
  })();

  // ---- 6.25: sky irradiance probes (RDR2, Bauer SIGGRAPH 2019 slides 66–68). Each texel of a camera-following
  // 32² grid (256 m apart, 8.2 km across) is a probe on the ground: it casts 16 cosine-distributed rays up through the
  // clouds (8 steps through the low deck, 3 through the mid deck, no detail erosion, the reflection dome's lighting)
  // and averages what they see, cloud in-scattering plus the sky behind it × the clouds' transmittance: the probe's
  // sky irradiance (relative units; cosine-weighted rays make the mean radiance the irradiance up to π). The rays
  // turn by an irrational angle each update and each update replaces a quarter of the history (reprojected when
  // the grid recentres), so over a second each probe has seen ~60 directions. Consumers use the ratio to the probe
  // under the camera (`skyAmbientAt`): the engine's ambient light is already the sky seen from the camera.
  const makeProbeRt = (name: string) => {
    const rt = new THREE.RenderTarget(SKY_PROBE_RES, SKY_PROBE_RES, {
      // NearestFilter prevents Three.js r186 WGSLNodeBuilder from emitting a hardware sampler slot for this lookup table;
      // manual bilinear `.load()` below preserves identical smooth filtering on both reads and history reprojection.
      type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    rt.texture.generateMipmaps = false;
    rt.texture.wrapS = rt.texture.wrapT = THREE.ClampToEdgeWrapping;
    rt.texture.name = name;
    return rt;
  };
  const probeRTs = [makeProbeRt('clouds: sky probes A'), makeProbeRt('clouds: sky probes B')];
  let probeCur = 0;
  let probeBuilds = 0;
  let probeValid = false;
  let probeLast = -10;
  let probeRotV = 0;
  const probeCenterV = new THREE.Vector2(Number.NaN, Number.NaN);
  const probeTexNode = texture(probeRTs[0].texture);
  const probeHistNode = texture(probeRTs[1].texture);
  const probeCenter = uniform(new THREE.Vector2());
  const probeHistShift = uniform(new THREE.Vector2());
  const probeHistW = uniform(0);
  const probeRot = uniform(0);
  const probeY = uniform(0);
  const probeOn = uniform(0);
  const probeCamUv = uniform(new THREE.Vector2(0.5, 0.5));

  /**
   * Light one cloud sample: the main march's sun optical depth (the light map's whole column when it is live, else the
   * cone; a single sunward tap, as the reflection dome uses, leaves thick bases far too bright seen from below), the
   * reflection dome's three scattering octaves and its height-graded ambient.
   */
  const probeSampleLum = (p: N, L: CloudLayer, p0: N, p1: N, sunUp: N): N => {
    const sunD = sunOpticalDepth(p, L).toVar();
    const ms = exp(sunD.negate().mul(1.2)).mul(p0.mul(0.85))
      .add(exp(sunD.negate().mul(0.36)).mul(p1.mul(0.62)))
      .add(exp(sunD.negate().mul(0.12)).mul(0.34));
    const hFrac = clamp(p.y.sub(L.base).div(max(L.top.sub(L.base), float(300.0))), 0, 1);
    const amb = mix(u.skyShadow, u.skyTop.mul(0.82).add(u.skyHoriz.mul(0.28)), smoothstep(0.0, 0.78, hFrac));
    return u.sunCol.mul(ms).mul(mix(float(0.15), float(1.45), sunUp)).add(amb.mul(0.72));
  };
  /** March one deck along `(ro, rd)` with `n` steps, front to back into `scat` / `trans`. */
  const probeMarch = (ro: N, rd: N, L: CloudLayer, n: number, scat: N, trans: N, p0: N, p1: N, sunUp: N): void => {
    const t0 = max(raySphere(ro, rd, L.base.add(R_EARTH)).y, float(0)).toVar();
    const t1 = raySphere(ro, rd, L.top.add(R_EARTH)).y;
    const stepL = clamp(t1.sub(t0), float(0), float(12000.0)).div(n).toVar();
    Loop(n, ({ i }: { i: N }) => {
      If(trans.greaterThan(0.02), () => {
        const p = ro.add(rd.mul(t0.add(float(i).add(0.5).mul(stepL)))).toVar();
        const d = sampleLayerDensity(p, false, undefined, L).toVar();
        If(d.greaterThan(0.0005), () => {
          const segT = exp(d.mul(stepL).negate());
          scat.addAssign(trans.mul(probeSampleLum(p, L, p0, p1, sunUp)).mul(float(1).sub(segT)));
          trans.mulAssign(segT);
        });
      });
    });
  };
  // Sampler-less bilinear lookup on the 32×32 sky irradiance probe grid keeps terrain/plaza materials inside
  // WebGPU's 16-sampler per-stage fragment limit (saves 1 hardware sampler across every lit cloud-shadow receiver).
  const sampleProbeBilinear = (node: N, uvIn: N): N => {
    const load = (cell: N): N => node.load(
      ivec2(int(clamp(cell.x, 0.0, SKY_PROBE_RES - 1)), int(clamp(cell.y, 0.0, SKY_PROBE_RES - 1))),
    ).rgb;
    const p: N = clamp(uvIn, 0.5 / SKY_PROBE_RES, 1.0 - 0.5 / SKY_PROBE_RES).mul(SKY_PROBE_RES).sub(0.5).toVar();
    const i0: N = floor(p).toVar();
    const f: N = fract(p).toVar();
    const c00 = load(i0);
    const c10 = load(i0.add(vec2(1.0, 0.0)));
    const c01 = load(i0.add(vec2(0.0, 1.0)));
    const c11 = load(i0.add(vec2(1.0, 1.0)));
    return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
  };
  const capture = new StormCapture();
  const probeMat = new THREE.NodeMaterial();
  probeMat.name = 'clouds: sky probes build';
  probeMat.fragmentNode = Fn(() => {
    const suv = screenUV.toVar();
    const xz = suv.sub(0.5).mul(SKY_PROBE_SPAN).add(probeCenter);
    const ro = vec3(xz.x, probeY, xz.y).toVar();
    const sunUp = smoothstep(-0.04, 0.14, u.sunDir.y).mul(float(1).sub(u.night)).toVar();
    const acc = vec3(0).toVar();
    Loop(SKY_PROBE_RAYS, ({ i }: { i: N }) => {
      // Cosine-weighted Fibonacci hemisphere (golden-angle spiral), turned by `probeRot` each update.
      const u1 = float(i).add(0.5).div(SKY_PROBE_RAYS);
      const r = sqrt(u1);
      const phi = float(i).mul(2.39996323).add(probeRot);
      const rd = normalize(vec3(r.mul(cos(phi)), max(sqrt(float(1).sub(u1)), float(0.04)), r.mul(sin(phi)))).toVar();
      const cosT = dot(rd, u.sunDir);
      const p0 = hgPhase(cosT, float(0.76)).mul(12.56637).toVar();
      const p1 = hgPhase(cosT, float(0.38)).mul(12.56637).toVar();
      const scat = vec3(0).toVar();
      const trans = float(1).toVar();
      If(u.lowOn.greaterThan(0.5), () => {
        probeMarch(ro, rd, LOW, SKY_PROBE_STEPS, scat, trans, p0, p1, sunUp);
      });
      If(u.midOn.greaterThan(0.5), () => {
        probeMarch(ro, rd, MID, 3, scat, trans, p0, p1, sunUp);
      });
      const sky = mix(u.skyHoriz, u.skyTop, smoothstep(0.0, 0.55, rd.y));
      const local = capture.ray(ro, rd, u, 4);
      acc.addAssign(local.rgb.add(scat.add(sky.mul(trans)).mul(float(1).sub(local.a))));
    });
    const cur = acc.div(SKY_PROBE_RAYS).toVar();
    const hUv = suv.add(probeHistShift).toVar();
    const hIn = hUv.x.greaterThan(0).and(hUv.y.greaterThan(0)).and(hUv.x.lessThan(1)).and(hUv.y.lessThan(1)).and(probeHistW.greaterThan(0.5));
    const hist = sampleProbeBilinear(probeHistNode, clamp(hUv, 0, 1));
    return vec4(select(hIn, mix(hist, cur, SKY_PROBE_BLEND), cur), 1);
  })();

  const skyAmbientAt = (p: N): N => Fn(() => {
    const out = vec3(1).toVar();
    If(probeOn.greaterThan(0.5), () => {
      const uv = p.xz.sub(probeCenter).div(SKY_PROBE_SPAN).add(0.5).toVar();
      const e = sampleProbeBilinear(probeTexNode, uv);
      const ec = sampleProbeBilinear(probeTexNode, probeCamUv);
      const ratio = clamp(e.div(max(ec, vec3(1e-3))), vec3(0.3), vec3(2.2));
      // Fade to 1 over the outer 12 % of the map (and outside it).
      const edge = smoothstep(0.0, 0.12, min(min(uv.x, float(1).sub(uv.x)), min(uv.y, float(1).sub(uv.y))));
      out.assign(mix(vec3(1), ratio, edge));
    });
    return out;
  })();

  /** Sun transmittance through the clouds at `p` (the 256² map near the camera, the 32 km light map beyond). */
  const sunVisibilityAt = (p: N): N => Fn(() => {
    const out = float(1).toVar();
    If(u.shadowsOn.greaterThan(0.5), () => {
      const suv = vec2(
        p.x.sub(u.shadowCenter.x).div(SHADOW_SPAN).add(0.5),
        p.z.sub(u.shadowCenter.y).div(SHADOW_SPAN).add(0.5),
      ).toVar();
      const inside = suv.x.greaterThanEqual(0).and(suv.y.greaterThanEqual(0)).and(suv.x.lessThanEqual(1)).and(suv.y.lessThanEqual(1));
      const s = select(inside, shadowTexNode.sample(clamp(suv, 0, 1)).level(float(0)).r, float(1));
      const edge = smoothstep(0.0, 0.08, min(min(suv.x, float(1).sub(suv.x)), min(suv.y, float(1).sub(suv.y))));
      // 6.13: past the sharp ±450 m map, shadows to the horizon from the 32 km sun light map: the column's optical
      // depth from the deck base to its top along the sun, through the point (when the map is live).
      const far = float(1).toVar();
      If(u.lightMapOn.greaterThan(0.5).and(edge.lessThan(0.999)), () => {
        const sunY = sunYN();
        const thick = max(u.topAlt.sub(u.baseAlt), float(600.0));
        const q = p.xz.add(u.sunDir.xz.div(sunY).mul(u.baseAlt.sub(p.y)));
        const uvm = q.sub(windDirN.mul(driftNode())).sub(u.lightMapCenter).div(LM_SPAN).add(0.5).toVar();
        const inMap = uvm.x.greaterThan(0.004).and(uvm.y.greaterThan(0.004)).and(uvm.x.lessThan(0.996)).and(uvm.y.lessThan(0.996))
          .and(thick.lessThan(4600.0)).and(u.sunDir.y.greaterThan(0.1));
        If(inMap, () => {
          const vy = clamp(uvm.y, 1.0 / LM_RES, 1.0 - 1.0 / LM_RES).mul(0.5);
          const lowOD = lightMapNode.sample(vec2(uvm.x, vy)).level(float(0)).r;
          const midOD = lightMapNode.sample(vec2(uvm.x, vy.add(0.5))).level(float(0)).a;
          const od = lowOD.mul(0.35).add(midOD);
          const sunFade = smoothstep(-0.02, 0.12, u.sunDir.y).mul(float(1).sub(u.night));
          far.assign(mix(float(1), mix(float(0.36), float(1.0), exp(od.negate())), sunFade));
        });
      });
      out.assign(mix(far, s, edge));
    });
    return out;
  })();

  // ---- C5: Lightweight 10-step reflection dome for water mirror & IBL probe captures (hidden from main camera)
  const reflMat = new THREE.NodeMaterial();
  reflMat.side = THREE.BackSide;
  reflMat.transparent = true;
  reflMat.depthWrite = false;
  reflMat.fog = false;
  reflMat.name = 'clouds: reflection dome';
  reflMat.outputNode = Fn(() => {
    const rd = normalize(positionLocal).toVar();
    const out = vec4(0, 0, 0, 0).toVar();
    If(rd.y.greaterThan(0.015).and(u.enabled.greaterThan(0.5)), () => {
      // 6.25: the clouds over the capturing camera (was over the world origin): the IBL then sees the same sky the
      // sky probes call the camera's (`skyAmbientAt` is relative to it).
      const ro = vec3(cameraPosition.x, 20, cameraPosition.z);
      const t0 = raySphere(ro, rd, u.baseAlt.add(R_EARTH)).y;
      const t1 = raySphere(ro, rd, u.topAlt.add(R_EARTH)).y;
      const dist = min(t1.sub(t0), float(18000.0)).toVar();
      const stepL = dist.div(10.0).toVar();
      const cosT = dot(rd, u.sunDir);
      const p0 = hgPhase(cosT, float(0.76)).mul(12.56637);
      const p1 = hgPhase(cosT, float(0.38)).mul(12.56637);
      const sunUp = smoothstep(-0.04, 0.14, u.sunDir.y).mul(float(1).sub(u.night));
      const trans = float(1).toVar();
      const scat = vec3(0).toVar();
      const thick = max(u.topAlt.sub(u.baseAlt), float(600.0));
      If(u.lowOn.greaterThan(0.5), () => {
        Loop(10, ({ i }: { i: N }) => {
          const t = t0.add(float(i).add(0.5).mul(stepL));
          const p = ro.add(rd.mul(t));
          const d = sampleDensity(p, false).toVar();
          If(d.greaterThan(0.0005), () => {
            const sunD = sampleDensity(p.add(u.sunDir.mul(440.0)), false).mul(460.0);
            const ms = exp(sunD.negate().mul(1.2)).mul(p0.mul(0.85))
              .add(exp(sunD.negate().mul(0.36)).mul(p1.mul(0.62)))
              .add(exp(sunD.negate().mul(0.12)).mul(0.34));
            const hFrac = clamp(p.y.sub(u.baseAlt).div(thick), 0, 1);
            const amb = mix(u.skyShadow, u.skyTop.mul(0.82).add(u.skyHoriz.mul(0.28)), smoothstep(0.0, 0.78, hFrac));
            const lum = u.sunCol.mul(ms).mul(mix(float(0.15), float(1.45), sunUp)).add(amb.mul(0.72));
            const segT = exp(d.mul(stepL).negate());
            scat.addAssign(trans.mul(lum).mul(float(1).sub(segT)));
            trans.mulAssign(segT);
          });
        });
      });
      If(u.midOn.greaterThan(0.5), () => {
        probeMarch(ro, rd, MID, 3, scat, trans, p0, p1, sunUp);
      });
      // Include high-altitude cirrus streaks in lake & probe reflections!
      const cir = sampleCirrus(ro, rd);
      scat.addAssign(cir.rgb.mul(trans));
      trans.mulAssign(float(1).sub(cir.a));

      const horizFade = smoothstep(0.015, 0.14, rd.y);
      const alpha = float(1).sub(trans).mul(horizFade);
      out.assign(vec4(scat.mul(horizFade), alpha));
    });
    const local = capture.ray(capture.camera, rd, u, 9);
    // The existing deck material uses normal alpha blending. Convert the
    // local premultiplied radiance without changing a deck-only capture.
    If(local.a.greaterThan(0.0001), () => {
      const through = out.a.mul(float(1).sub(local.a)).toVar();
      const alpha = local.a.add(through).toVar();
      out.assign(vec4(local.rgb.add(out.rgb.mul(through)).div(alpha), alpha));
    });
    return out;
  })();
  const reflectionDome = new THREE.Mesh(new THREE.SphereGeometry(4200, 24, 12), reflMat);
  reflectionDome.layers.set(1); // NO_DEPTH layer
  reflectionDome.visible = false; // toggled on strictly during mirror & probe captures
  reflectionDome.frustumCulled = false;
  reflectionDome.name = 'clouds: reflection dome';
  scene.add(reflectionDome);

  let lastShadowUpdate = -10;
  let lastShadowCov = -1;
  let lastShadowType = -1;
  let lastShadowAlt = -1;
  const lastShadowSun = new THREE.Vector3(0, -1, 0);
  const skyTopCol = new THREE.Color();
  const skyShadowCol = new THREE.Color();
  const skyHorizCol = new THREE.Color();
  const cirrusCol = new THREE.Color();
  const sunLitCol = new THREE.Color();
  let lightningTimer = 0;
  let lmValid = false;
  let lmLastBuild = -10;
  const lmCenter = new THREE.Vector2();
  const lmKey = new Float64Array(21);
  let lmWasMap = false;
  let lmWasSdf = false;

  return {
    uniforms: u,
    shapeTex,
    detailTex,
    weatherTex,
    cirrusTex,
    shadowTexture: shadowRT.texture,
    lightMapTexture: lightMapRT.texture,
    quality,
    get lightMapBuilds() { return lightMapBuilds; },
    get sdfBuilds() { return sdfBuilds; },
    get skyProbeTexture() { return probeRTs[probeCur].texture; },
    get skyProbeBuilds() { return probeBuilds; },
    get skyProbeTarget() { return probeRTs[probeCur]; },
    skyAmbientAt,
    sunVisibilityAt,
    emptySkip,
    invalidateLightMap() { lmValid = false; },
    sunOpticalDepth,
    layers: [LOW, MID] as const,
    sampleLayerDensity,
    reflectionDome,
    sampleDensity,
    sampleCirrus,
    update(renderer, camera, time, wind, rain, sunDir, sunColor, night, opts) {
      const baseAlt = opts.altitude ?? CLOUD_BASE;
      // Tall thunderheads grow deeper vertically; flat stratus stays sleek.
      const layerDepth = opts.depth ?? 1550 + opts.type * 1950;
      const towering = Math.max(0, Math.min(1, opts.towering ?? 0));
      const towerDepth = towering > 0.01 ? Math.max(layerDepth, (opts.towerTop ?? 10500) - baseAlt) : layerDepth;
      const m = opts.mid;
      const midDepth = m ? m.depth ?? 500 + m.type * 1300 : 0;
      // An editor can hold the clock between frames. The timed refresh cannot catch edits then.
      const pausedEdit = time === u.time.value && (
        opts.coverage !== u.coverage.value || opts.type !== u.type.value || (opts.density ?? 1.25) !== u.density.value ||
        baseAlt !== u.baseAlt.value || layerDepth !== u.lowT.value || towering !== u.towering.value ||
        baseAlt + towerDepth !== u.topAlt.value || (opts.scale ?? 6400) !== u.lowScale.value ||
        !sunDir.equals(u.sunDir.value) || wind !== u.wind.value || rain !== u.rain.value ||
        (!!m && (m.coverage !== u.midCoverage.value || m.type !== u.midType.value || (m.density ?? 1) !== u.midDensity.value ||
          (m.altitude ?? 4200) !== u.midBase.value || midDepth !== u.midT.value || (m.scale ?? 2400) !== u.midScale.value))
      );
      u.lowT.value = layerDepth;
      u.lowScale.value = opts.scale ?? 6400;
      u.lowDetail.value = opts.detail ?? 1;
      u.towering.value = towering;
      const lowOn = opts.volumetric && (opts.coverage > 0.005 || towering > 0.01);
      const midOn = !!m && m.coverage > 0.01 && opts.volumetric;
      u.coverageBias.value.set(coverageOffset(lowOn ? opts.coverage : 0), coverageOffset(midOn ? m.coverage : 0));
      // A layer switch must not wait for the timed update or blend a vanished deck into the probes.
      const switched = lowOn !== !!u.lowOn.value || midOn !== !!u.midOn.value;
      if (switched || pausedEdit) {
        lmValid = false;
        probeValid = false;
      }
      u.lowOn.value = lowOn ? 1 : 0;
      u.midOn.value = midOn ? 1 : 0;
      if (m) {
        u.midBase.value = m.altitude ?? 4200;
        u.midTop.value = u.midBase.value + midDepth;
        u.midT.value = midDepth;
        // Evaluate the same profile as the march at mean weather type 0.5. Its dome starts at 58%
        // of cell height. Integrating the smoothstep ramps gives 79% of that height less the LCL.
        const profile = Math.max(midDepth, 300);
        const floorHeight = 0.05 * profile;
        const ceiling = 0.79 * profile * (0.32 + 0.66 * clamp01(0.1 + 0.8 * m.type));
        u.midShadow.value.set(u.midBase.value + (floorHeight + ceiling) * 0.5, ceiling - floorHeight);
        u.midCoverage.value = m.coverage;
        u.midType.value = m.type;
        u.midDensity.value = m.density ?? 1;
        u.midScale.value = m.scale ?? 2400;
        u.midDetail.value = m.detail ?? 1;
      }
      u.cirrocumulus.value = opts.cirrocumulus ?? 0;
      u.cloudbow.value = opts.cloudbow ?? 1;
      u.cirrostratus.value = opts.cirrostratus ?? 0;
      u.time.value = time;
      u.wind.value = wind;
      u.rain.value = rain;
      u.night.value = night;
      u.sunDir.value.copy(sunDir);
      u.enabled.value = opts.volumetric ? 1 : 0;
      u.coverage.value = opts.coverage;
      u.type.value = opts.type;
      u.density.value = opts.density ?? 1.25;
      u.silver.value = opts.silver ?? 1.25;
      u.cirrus.value = opts.cirrus ?? 0.45;
      u.baseAlt.value = baseAlt;
      u.topAlt.value = baseAlt + towerDepth;
      u.phaseMode.value = opts.phase === 'RDR2' ? 1 : opts.phase === 'Ghost' ? 2 : opts.phase === 'Dual-lobe HG' ? 3 : 0;
      u.noiseMode.value = opts.noise === 'Perlin-Worley' ? 1 : 0;
      const shadowsWereOn = !!u.shadowsOn.value;
      u.shadowsOn.value = (lowOn || midOn) && opts.shadows ? 1 : 0;
      u.lodOn.value = quality.lod ? 1 : 0;

      // 6.12 sun light map: (re)build when anything the density field or the sun ray depends on has moved, or the
      // camera's drifted position has wandered a quarter span from the map centre. Wind and time need no rebuild (the
      // map lives in drifted coordinates); while a slider is dragged it rebuilds at most every 0.1 s.
      const useMap = (lowOn || midOn) && quality.lightMap;
      const useSdf = (lowOn || midOn) && quality.skip;
      if (useMap !== lmWasMap || useSdf !== lmWasSdf) { lmValid = false; lmWasMap = useMap; lmWasSdf = useSdf; }
      if (useMap || useSdf) {
        const drift = time * (wind * 16 + 5);
        const cx = camera.position.x - WIND_DIR.x * drift;
        const cz = camera.position.z - WIND_DIR.y * drift;
        const key = lmKey;
        const sunY = Math.max(sunDir.y, LM_MIN_SUN_Y);
        const moved = Math.hypot(cx - lmCenter.x, cz - lmCenter.y) > LM_SPAN * 0.25;
        const changed = !lmValid || moved ||
          Math.abs(sunDir.x / sunY - key[0]) > 0.01 || Math.abs(sunDir.z / sunY - key[1]) > 0.01 || Math.abs(sunY - key[2]) > 0.002 ||
          Math.abs(opts.coverage - key[3]) > 0.002 || Math.abs(opts.type - key[4]) > 0.002 ||
          Math.abs((opts.density ?? 1.25) - key[5]) > 0.002 || Math.abs(rain - key[6]) > 0.004 ||
          Math.abs(baseAlt - key[7]) > 1 || u.noiseMode.value !== key[8] ||
          Math.abs(layerDepth - key[9]) > 1 || Math.abs(towering - key[10]) > 0.002 || Math.abs(towerDepth - key[11]) > 1 ||
          u.lowScale.value !== key[12] || u.lowDetail.value !== key[13] ||
          u.midOn.value !== key[14] || (midOn && (u.midBase.value !== key[15] || u.midTop.value !== key[16] ||
            Math.abs(u.midCoverage.value - key[17]) > 0.002 || Math.abs(u.midType.value - key[18]) > 0.002 ||
            u.midScale.value !== key[19] || Math.abs(u.midDensity.value - key[20]) > 0.002));
        if (changed && (!lmValid || moved || time - lmLastBuild > 0.1 || time < lmLastBuild)) {
          lmValid = true;
          lmLastBuild = time;
          lmCenter.set(cx, cz);
          u.lightMapCenter.value.set(cx, cz);
          key[0] = sunDir.x / sunY; key[1] = sunDir.z / sunY; key[2] = sunY;
          key[3] = opts.coverage; key[4] = opts.type; key[5] = opts.density ?? 1.25; key[6] = rain;
          key[7] = baseAlt; key[8] = u.noiseMode.value;
          key[9] = layerDepth; key[10] = towering; key[11] = towerDepth; key[12] = u.lowScale.value; key[13] = u.lowDetail.value;
          key[14] = u.midOn.value; key[15] = u.midBase.value; key[16] = u.midTop.value; key[17] = u.midCoverage.value;
          key[18] = u.midType.value; key[19] = u.midScale.value; key[20] = u.midDensity.value;
          cloudState = THREE.RendererUtils.resetRendererState(renderer as unknown as THREE.Renderer, cloudState);
          renderer.autoClear = false;
          if (useMap) {
            cloudQuad.material = lightMapMat;
            renderer.setRenderTarget(lightMapRT);
            cloudQuad.render(renderer);
            lightMapBuilds++;
          }
          if (useSdf) buildSdf(renderer as unknown as THREE.Renderer);
          THREE.RendererUtils.restoreRendererState(renderer, cloudState);
        }
      }
      u.lightMapOn.value = useMap && lmValid ? 1 : 0;
      u.sdfOn.value = useSdf && lmValid ? 1 : 0;

      // Photorealistic atmospheric lighting palette (matched to real alpine cumulus & golden-hour sunset photography):
      // - Midday: blazing creamy-white sunlit tops + crisp cool slate-blue shadowed undersides.
      // - Golden hour / sunset: fiery molten amber-gold rims + deep twilight lavender-indigo undersides + rose-gold cirrus.
      // - Night: subtle silver-blue moonlit edges over deep midnight indigo.
      const el = sunDir.y;
      const golden = Math.max(0, 1 - Math.abs(el - 0.06) / 0.24) * (1 - night);
      const day = Math.max(0, Math.min(1, (el - 0.04) / 0.30)) * (1 - night);

      // Sun direct tint: crisp pure warm-white at midday, molten amber-gold at golden hour
      sunLitCol.copy(sunColor);
      if (day > 0.01) sunLitCol.lerp(CLOUD_TINT.SUN_DAY, day * 0.62);
      if (golden > 0.01) sunLitCol.lerp(CLOUD_TINT.SUN_GOLDEN, golden * 0.72);
      // Afterglow only while some cloud can still see the sun (down to ~-3.5°).
      const canSeeSun = Math.max(0, Math.min(1, (el + 0.065) / 0.03));
      const after = Math.max(0, Math.min(1, (0.05 - el) / 0.07)) * canSeeSun;
      if (after > 0.01) sunLitCol.lerp(CLOUD_TINT.SUN_AFTERGLOW, after);
      // Until ~-3.5° some cloud is still sunlit (afterglow): hold off the moonlight tint there.
      if (night > 0.3) sunLitCol.lerp(CLOUD_TINT.SUN_NIGHT, night * (1 - canSeeSun));
      u.sunCol.value.copy(sunLitCol);

      // Zenith skylight (illuminates top-facing shadowed cloud domes)
      skyTopCol.setRGB(0.28, 0.52, 0.92).lerp(CLOUD_TINT.TOP_GOLDEN, golden * 0.78);
      if (night > 0.3) skyTopCol.lerp(CLOUD_TINT.TOP_NIGHT, night);
      u.skyTop.value.copy(skyTopCol);

      // Underside shadow ambient: cool slate-blue at noon, rich plum/violet-indigo at sunset (never muddy brown!)
      skyShadowCol.setRGB(0.25, 0.35, 0.52).lerp(CLOUD_TINT.SHADOW_GOLDEN, golden * 0.85);
      // Stormy rain clouds deepen underside contrast further
      skyShadowCol.multiplyScalar(1 - rain * 0.24);
      if (night > 0.3) skyShadowCol.lerp(CLOUD_TINT.SHADOW_NIGHT, night);
      u.skyShadow.value.copy(skyShadowCol);

      // Horizon aerial-perspective tint
      skyHorizCol.setRGB(0.56, 0.74, 0.96).lerp(CLOUD_TINT.HORIZ_GOLDEN, golden * 0.88);
      if (night > 0.3) skyHorizCol.lerp(CLOUD_TINT.HORIZ_NIGHT, night);
      u.skyHoriz.value.copy(skyHorizCol);
      // 6.13.2: through twilight the real sky (the atmosphere LUT) darkens far faster than this hand-tuned palette,
      // which left dusk clouds paler than the sky behind them. Dim the sky light from ~+2° down to ~-6°; full night
      // keeps its own (already dark) palette.
      const aboveTw = Math.max(0, Math.min(1, (el + 0.1) / 0.14)); // 1 above ~+2.3°, 0 at ~-5.7°
      const deepNight = Math.max(0, Math.min(1, (-0.12 - el) / 0.06)); // 1 below ~-10°
      const skyDim = 0.22 + 0.78 * Math.max(aboveTw, deepNight);
      u.skyTop.value.multiplyScalar(skyDim);
      u.skyShadow.value.multiplyScalar(skyDim);
      u.skyHoriz.value.multiplyScalar(Math.sqrt(skyDim));

      // High-altitude 7.5 km cirrus tint: pure snowy white at midday, luminous rose-peach/coral alpenglow at sunset!
      cirrusCol.setRGB(1.02, 1.02, 1.05).lerp(CLOUD_TINT.CIRRUS_GOLDEN, golden * 0.88);
      if (night > 0.3) cirrusCol.lerp(CLOUD_TINT.CIRRUS_NIGHT, night);
      u.cirrusCol.value.copy(cirrusCol);

      // C7: Subtle occasional distant storm lightning flashes when rain & cloud cover are both stormy.
      if (opts.volumetric && rain > 0.68 && (opts.coverage > 0.62 || towering > 0.5)) {
        lightningTimer -= 1 / 60;
        if (lightningTimer <= 0) {
          const seed = Math.sin(time * 17.3) * 43758.5453;
          const ang = (seed - Math.floor(seed)) * Math.PI * 2;
          const dist = 2400 + ((Math.sin(time * 31.7) * 0.5 + 0.5) * 3200);
          u.lightning.value.set(Math.cos(ang) * dist, baseAlt + layerDepth * 0.45, Math.sin(ang) * dist, 1.0);
          lightningTimer = 3.2 + (Math.sin(time * 5.3) * 0.5 + 0.5) * 5.5;
        } else {
          u.lightning.value.w *= 0.84;
        }
      } else {
        u.lightning.value.w = 0;
      }

      // Refresh the 256² cloud shadow map at ~15 Hz (or immediately on parameter/sun changes) — zero scene draws.
      const needShadow = opts.volumetric && opts.shadows && (switched || lowOn || midOn) && (
        switched || pausedEdit || !shadowsWereOn || time < lastShadowUpdate || time - lastShadowUpdate > 0.066 ||
        Math.abs(opts.coverage - lastShadowCov) > 0.005 ||
        Math.abs(opts.type - lastShadowType) > 0.005 ||
        Math.abs(baseAlt - lastShadowAlt) > 10 ||
        sunDir.distanceTo(lastShadowSun) > 0.008
      );
      if (needShadow) {
        lastShadowUpdate = time;
        lastShadowCov = opts.coverage;
        lastShadowType = opts.type;
        lastShadowAlt = baseAlt;
        lastShadowSun.copy(sunDir);
        const texel = SHADOW_SPAN / 256;
        u.shadowCenter.value.set(
          Math.round(camera.position.x / texel) * texel,
          Math.round(camera.position.z / texel) * texel,
        );
        cloudState = THREE.RendererUtils.resetRendererState(renderer as unknown as THREE.Renderer, cloudState);
        renderer.autoClear = false;
        cloudQuad.material = shadowMat;
        renderer.setRenderTarget(shadowRT);
        cloudQuad.render(renderer);
        THREE.RendererUtils.restoreRendererState(renderer, cloudState);
      }

      // 6.25 sky irradiance probes: ~10 Hz, grid snapped to whole probes round the camera (history reprojected).
      const local = this.formation;
      if (capture.update(local, camera.position, sunDir)) probeValid = false;
      const probesOn = (lowOn || midOn || !!local) && quality.skyProbes !== false;
      if (!probesOn) probeValid = false;
      const cam = camera.position;
      const cadence = local && 'companions' in local && local.adaptive ? Math.max(SKY_PROBE_PERIOD, local.budget.lightingInterval) : SKY_PROBE_PERIOD;
      if (probesOn && (!probeValid || time - probeLast > cadence || time < probeLast ||
          (!!local && (Math.abs(cam.x - probeCenterV.x) > SKY_PROBE_SPACING || Math.abs(cam.z - probeCenterV.y) > SKY_PROBE_SPACING)))) {
        probeLast = time;
        const cx = Math.round(cam.x / SKY_PROBE_SPACING) * SKY_PROBE_SPACING;
        const cz = Math.round(cam.z / SKY_PROBE_SPACING) * SKY_PROBE_SPACING;
        if (probeValid) probeHistShift.value.set((cx - probeCenterV.x) / SKY_PROBE_SPAN, (cz - probeCenterV.y) / SKY_PROBE_SPAN);
        else probeHistShift.value.set(0, 0);
        probeHistW.value = probeValid ? 1 : 0;
        probeCenterV.set(cx, cz);
        probeCenter.value.set(cx, cz);
        // An irrational turn (in units of the rays' 2π/16 spacing) so successive updates fill in between the rays.
        probeRotV = (probeRotV + 0.6180339887 * (2 * Math.PI / SKY_PROBE_RAYS)) % (2 * Math.PI);
        probeRot.value = probeRotV;
        probeY.value = Math.max(0, Math.min(cam.y - 2, baseAlt * 0.5));
        probeHistNode.value = probeRTs[probeCur].texture;
        cloudState = THREE.RendererUtils.resetRendererState(renderer as unknown as THREE.Renderer, cloudState);
        renderer.autoClear = false;
        cloudQuad.material = probeMat;
        renderer.setRenderTarget(probeRTs[1 - probeCur]);
        cloudQuad.render(renderer);
        THREE.RendererUtils.restoreRendererState(renderer, cloudState);
        probeCur = 1 - probeCur;
        probeTexNode.value = probeRTs[probeCur].texture;
        probeValid = true;
        probeBuilds++;
      }
      probeOn.value = probesOn && probeValid ? 1 : 0;
      if (probeValid) {
        probeCamUv.value.set(
          Math.max(0, Math.min(1, (cam.x - probeCenterV.x) / SKY_PROBE_SPAN + 0.5)),
          Math.max(0, Math.min(1, (cam.z - probeCenterV.y) / SKY_PROBE_SPAN + 0.5)),
        );
      }
    },
    addShadowsTo(material) {
      const cShadow = sunVisibilityAt(positionWorld).toVar('cloudShadow');
      fx(material).add({
        id: 'cloud-shadow',
        slots: {
          color: (prev) => prev.mul(cShadow),
        },
      });
      // 6.25: the sky probes' local sky light on the indirect light only (three's aoNode scales indirect diffuse and
      // specular). A scalar slot, so the luminance of the per-channel ratio.
      const skyAo = dot(skyAmbientAt(positionWorld), vec3(0.2126, 0.7152, 0.0722)).toVar('skyProbeAo');
      fx(material).add({
        id: 'sky-probe-ambient',
        slots: {
          ao: (prev) => prev.mul(skyAo),
        },
      });
    },
    dispose() {
      capture.dispose();
      shapeTex.dispose();
      detailTex.dispose();
      weatherTex.dispose();
      cirrusTex.dispose();
      shadowRT.dispose();
      lightMapRT.dispose();
      lightMapMat.dispose();
      for (const rt of sdfRTs) rt.dispose();
      sdfOccMat.dispose();
      sdfJfaMat.dispose();
      shadowMat.dispose();
      for (const rt of probeRTs) rt.dispose();
      probeMat.dispose();
      reflectionDome.geometry.dispose();
      reflMat.dispose();
    },
  };
}

// ---------------------------------------------------------------- C2 + C3: Quarter-res checkerboard march + temporal reprojection node

export interface CloudPostUniforms {
  projInv: N;
  camWorld: N;
  camPos: N;
}

/**
 * Checkerboard volumetric cloud march resolved into a 0.75× ping-pong target. Each 2×2 or 4×4
 * block contributes one ray per frame. A second attachment stores per-ray inverse distances
 * for wind and parallax correction, with a separate channel for high ice clouds.
 * Outputs `vec4(inScatterRgb, transmittance)` — or a step-cost heat map when `debugCost` is enabled.
 */
export class VolumetricCloudsNode extends THREE.TempNode {
  static get type(): string { return 'VolumetricCloudsNode'; }

  readonly prevViewProj = uniform(new THREE.Matrix4());
  private readonly marchRT: THREE.RenderTarget;
  private readonly histRTs: [THREE.RenderTarget, THREE.RenderTarget];
  private readonly marchMat = new THREE.NodeMaterial();
  private readonly resolveMat = new THREE.NodeMaterial();
  private readonly marchTex: N;
  private readonly parallaxTex: N;
  private readonly histTex: N;
  private readonly outTex: N;
  /** Outside samplers of the resolved clouds (`sampleOutput`), kept on the current history target. */
  private readonly outSamplers: N[] = [];
  private readonly uSubOffset = uniform(new THREE.Vector2(0, 0));
  private readonly uValid = uniform(0);
  private readonly uHalfRes = uniform(new THREE.Vector2(1, 1));
  private readonly uQuarterTexel = uniform(new THREE.Vector2(1, 1));
  private readonly uDebugCost = uniform(0);
  private readonly size = new THREE.Vector2();
  private readonly uBlock = uniform(2);
  private readonly uFresh = uniform(0.24);
  private readonly uSkyMask = uniform(0);
  /** Distance travelled along WIND_DIR between marches (volumetric decks, cirrus), metres. */
  private readonly uDriftDelta = uniform(new THREE.Vector2());
  private readonly lastDrift = new THREE.Vector2();
  private readonly lastPos = new THREE.Vector3();
  private readonly lastSun = new THREE.Vector3();
  private readonly look = new THREE.Quaternion();
  private readonly lastLook = new THREE.Quaternion();
  private readonly lastScale = new THREE.Vector2();
  private readonly changes: [source: N, threshold: number, previous: number][];
  private readonly tmpV = new THREE.Vector3();
  private cur = 0;
  private frameIdx = 0;
  private lastW = 0;
  private lastH = 0;
  private lastQW = 0;
  private lastQH = 0;
  private skipped = false;

  private built = false;

  constructor(
    private readonly clouds: CloudSystem,
    private readonly depthTex: N,
    private readonly pu: CloudPostUniforms,
    debugCost = false,
    private readonly depthZero = false,
  ) {
    super('vec4');
    const makeRt = (name: string, count = 1) => {
      const rt = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, count });
      rt.texture.minFilter = rt.texture.magFilter = THREE.LinearFilter;
      rt.texture.generateMipmaps = false;
      rt.texture.name = name;
      return rt;
    };
    this.marchRT = makeRt('clouds: quarter march', 2);
    const parallax = this.marchRT.textures[1];
    parallax.name = 'clouds: inverse distance';
    parallax.format = THREE.RGFormat;
    parallax.minFilter = parallax.magFilter = THREE.LinearFilter;
    parallax.generateMipmaps = false;
    this.parallaxTex = texture(parallax, screenUV);
    this.histRTs = [makeRt('clouds: history A'), makeRt('clouds: history B')];
    this.marchTex = texture(this.marchRT.texture, screenUV);
    this.histTex = texture(this.histRTs[0].texture, screenUV);
    this.outTex = texture(this.histRTs[0].texture, screenUV);
    this.uDebugCost.value = debugCost ? 1 : 0;
    // Invalidate on abrupt edits while allowing gradual transitions. Keep snapshots per view, since
    // several views may use the same weather at different rates.
    const u = clouds.uniforms;
    this.changes = [
      [u.enabled, 0, 0], [u.midOn, 0, 0], [u.phaseMode, 0, 0], [u.noiseMode, 0, 0], [u.lightMapOn, 0, 0],
      [u.lodOn, 0, 0], [u.sdfOn, 0, 0], [u.time, 0.5, 0], [u.rain, 0.15, 0], [u.night, 0.12, 0],
      [u.coverage, 0.08, 0], [u.type, 0.1, 0], [u.density, 0.2, 0], [u.towering, 0.1, 0],
      [u.baseAlt, 80, 0], [u.topAlt, 160, 0], [u.lowT, 100, 0], [u.lowScale, 100, 0], [u.lowDetail, 0.2, 0],
      [u.midCoverage, 0.08, 0], [u.midType, 0.1, 0], [u.midDensity, 0.2, 0], [u.midBase, 80, 0],
      [u.midTop, 160, 0], [u.midScale, 100, 0], [u.midDetail, 0.2, 0],
      [u.cirrus, 0.1, 0], [u.cirrocumulus, 0.1, 0], [u.cirrostratus, 0.1, 0], [u.silver, 0.2, 0],
    ];
    this.updateBeforeType = depthZero ? THREE.NodeUpdateType.NONE : THREE.NodeUpdateType.FRAME;
    if (depthZero) this.buildMaterials();
  }

  reset(): void {
    this.uValid.value = 0;
    this.frameIdx = 0;
  }

  /** Detect a cut before reusing a checkerboard sample. Small motions are handled per pixel in the resolve. */
  private prepareHistory(block: number, skyMask: boolean): void {
    const u = this.clouds.uniforms;
    const pos = this.pu.camPos.value as THREE.Vector3;
    const proj = (this.pu.projInv.value as THREE.Matrix4).elements;
    this.look.setFromRotationMatrix(this.pu.camWorld.value);
    // Both sampling functions use ABSOLUTE time × speed. Differencing the two offsets handles
    // wind slider edits and frozen clocks as well as a conventional fixed-speed animation.
    const drift = u.time.value * (u.wind.value * 16 + 5);
    const cirrus = u.time.value * (u.wind.value * 12 + 4);
    const delta = this.uDriftDelta.value.set(drift, cirrus).sub(this.lastDrift);
    let cut = this.uValid.value === 0 || block !== this.lastBlock || skyMask !== (this.uSkyMask.value > 0.5)
      || pos.distanceToSquared(this.lastPos) > 128 * 128
      || Math.abs(this.look.dot(this.lastLook)) < Math.cos(Math.PI / 16) // rotation over 22.5° including roll
      || Math.abs(proj[0] - this.lastScale.x) > 0.2 * this.lastScale.x
      || Math.abs(proj[5] - this.lastScale.y) > 0.2 * this.lastScale.y
      || this.lastSun.distanceToSquared(u.sunDir.value) > 0.12 * 0.12
      || Math.abs(delta.x) > 64 || Math.abs(delta.y) > 64;
    for (const entry of this.changes) {
      const value = entry[0].value;
      if (Math.abs(value - entry[2]) > entry[1]) cut = true;
      entry[2] = value;
    }
    if (cut) {
      this.reset();
      delta.set(0, 0);
      this.historyRestarts++;
    }
    this.lastDrift.set(drift, cirrus);
    this.lastPos.copy(pos);
    this.lastScale.set(proj[0], proj[5]);
    this.lastLook.copy(this.look);
    this.lastSun.copy(u.sunDir.value);
  }

  /** Whether any of the view frustum's corner rays points above the horizon (from the post chain's camera uniforms). */
  private skyInView(): boolean {
    const projInv = this.pu.projInv.value as THREE.Matrix4;
    const camWorld = this.pu.camWorld.value as THREE.Matrix4;
    const camPos = this.pu.camPos.value as THREE.Vector3;
    let top = -1;
    for (let i = 0; i < 4; i++) {
      // NDC corners at the far plane, unprojected to view space then to world.
      this.tmpV.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, 1).applyMatrix4(projInv).applyMatrix4(camWorld).sub(camPos);
      top = Math.max(top, this.tmpV.y / Math.max(this.tmpV.length(), 1e-6));
    }
    return top > -0.02;
  }

  /** Frames the passes ran / were skipped (no sky in view) — diagnostics. */
  marchedFrames = 0;
  skippedFrames = 0;
  /** Marched frames seeded from current rays alone, including the first frame. */
  historyRestarts = 0;
  /** The block size (2 or 4) of the last marched frame. */
  lastBlock = 2;

  render(renderer: THREE.Renderer): void {
    if (!this.built) this.buildMaterials();
    renderer.getDrawingBufferSize(this.size);
    // 0.75× resolve with a 0.375× or 0.1875× sparse march.
    const hw = Math.max(2, Math.round(this.size.x * 0.75));
    const hh = Math.max(2, Math.round(this.size.y * 0.75));
    const q = this.clouds.quality;
    const u = this.clouds.uniforms;
    const camY = (this.pu.camPos.value as THREE.Vector3).y;
    // Near or inside the deck (not far above it): there the history would smear under fast parallax.
    const nearDeck = (camY > u.baseAlt.value - 400 && camY < u.topAlt.value + 400) ||
      (u.midOn.value > 0.5 && camY > u.midBase.value - 400 && camY < u.midTop.value + 400);
    // 6.12: one ray per 4×4 block (Horizon) unless 'auto' sees the camera near or inside the deck (fast parallax).
    const block = q.block === 'auto' ? (nearDeck ? 2 : 4) : q.block;

    // 6.12 sky skip: no view ray above the horizon and the camera under the deck = no cloud pixel this frame.
    if (q.skyMask && camY < u.baseAlt.value - 400 && this.uDebugCost.value < 0.5 && !this.skyInView()) {
      if (!this.skipped) {
        // Leave transparent history behind (composited only over sky pixels, so nothing shows) and restart the
        // temporal history when the sky comes back.
        this.skipped = true;
        cloudState = THREE.RendererUtils.resetRendererState(renderer, cloudState);
        for (const rt of this.histRTs) {
          renderer.setRenderTarget(rt);
          renderer.setClearColor(0x000000, 1);
          renderer.clear(true, false, false);
        }
        THREE.RendererUtils.restoreRendererState(renderer, cloudState);
      }
      this.uValid.value = 0;
      this.skippedFrames++;
      return;
    }
    this.skipped = false;
    cloudState = THREE.RendererUtils.resetRendererState(renderer, cloudState);

    const qw = Math.max(1, Math.ceil(hw / block));
    const qh = Math.max(1, Math.ceil(hh / block));
    if (hw !== this.lastW || hh !== this.lastH) {
      this.lastW = hw;
      this.lastH = hh;
      this.histRTs[0].setSize(hw, hh);
      this.histRTs[1].setSize(hw, hh);
      this.uHalfRes.value.set(hw, hh);
      this.uValid.value = 0;
    }
    if (qw !== this.lastQW || qh !== this.lastQH) {
      this.lastQW = qw;
      this.lastQH = qh;
      this.marchRT.setSize(qw, qh);
      this.uQuarterTexel.value.set(1 / qw, 1 / qh);
    }
    this.prepareHistory(block, q.skyMask);
    this.uBlock.value = block;
    this.lastBlock = block;
    this.uSkyMask.value = q.skyMask ? 1 : 0;
    // A refreshed pixel blends toward the new ray by this much: a 4×4 pixel is refreshed 4× less often, so it takes
    // a bigger step to keep the same lag.
    this.uFresh.value = block === 4 ? 0.5 : 0.24;

    if (block === 4) {
      const o = BAYER4[this.frameIdx & 15];
      this.uSubOffset.value.set(o & 3, o >> 2);
    } else {
      const fi = this.frameIdx & 3;
      this.uSubOffset.value.set(fi === 1 || fi === 2 ? 1 : 0, fi === 1 || fi === 3 ? 1 : 0);
    }
    this.frameIdx++;
    this.marchedFrames++;

    renderer.autoClear = false;
    // Pass 1: one ray per checkerboard block.
    cloudQuad.material = this.marchMat;
    renderer.setRenderTarget(this.marchRT);
    cloudQuad.render(renderer);

    // Pass 2: temporal reprojection & checkerboard fill.
    const prev = this.cur, next = 1 - this.cur;
    this.histTex.value = this.histRTs[prev].texture;
    cloudQuad.material = this.resolveMat;
    renderer.setRenderTarget(this.histRTs[next]);
    cloudQuad.render(renderer);
    this.cur = next;
    this.outTex.value = this.histRTs[next].texture;
    for (const t of this.outSamplers) t.value = this.histRTs[next].texture;
    this.uValid.value = 1;

    THREE.RendererUtils.restoreRendererState(renderer, cloudState);
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (!this.depthZero) this.render(frame.renderer as THREE.Renderer);
    return undefined;
  }

  setup(): N {
    if (!this.built) this.buildMaterials();
    return this.outTex;
  }

  /**
   * The resolved clouds at `uv` (rgb in-scattered light, a = transmittance), for other passes such as god rays.
   * Unlike `.sample()` on the node, it follows the history target as it swaps each frame.
   */
  sampleOutput(uv: N): N {
    const t = texture(this.histRTs[this.cur].texture, uv);
    this.outSamplers.push(t);
    return t;
  }

  /** {@link sampleOutput} for a texture node that is there already: it reads the resolved clouds from now on. */
  followOutput(node: N): void {
    node.value = this.histRTs[this.cur].texture;
    this.outSamplers.push(node);
  }

  /** Sum the two wind components of visible parallax, at the same ray phase as the resolve. */
  sampleInverseKm(uv: N): N {
    const rayUv = uv.mul(this.uHalfRes).sub(0.5).sub(this.uSubOffset)
      .div(this.uBlock).add(0.5).mul(this.uQuarterTexel);
    const inv = this.parallaxTex.sample(rayUv).rg.toVar();
    return inv.x.add(inv.y);
  }

  private buildMaterials(): void {
    this.built = true;
    const u = this.clouds.uniforms;

    // ---- Pass 1: sparse checkerboard ray-march (56 adaptive steps + 6-tap light cone + 3-octave MS + cirrus)
    // RG16F, at sparse march resolution only. Store the two wind fields' contributions to
    // inverse distance (km⁻¹). Both are zero for empty sky, which reprojects by rotation alone.
    const parallax = property('vec2');
    const march = Fn(() => {
      // Rotate the sub-pixel offset across the 2×2 (or 4×4, 6.12) block in resolve-res space.
      const qCoord = floor(screenUV.div(this.uQuarterTexel));
      const hCoord = qCoord.mul(this.uBlock).add(this.uSubOffset).add(0.5);
      const suv = clamp(hCoord.div(this.uHalfRes), 0.001, 0.999);

      // Conservative scene-depth check: skip pixels occluded by terrain/trees (unless flying inside the cloud deck).
      const d0 = this.depthTex.sample(suv).r.toVar();
      const vpFar = getViewPosition(suv, float(0.9999), this.pu.projInv);
      const wpFar = this.pu.camWorld.mul(vec4(vpFar, 1)).xyz;
      const rd = normalize(wpFar.sub(this.pu.camPos)).toVar();
      const ro = this.pu.camPos.toVar();

      const isSky = d0.greaterThanEqual(CLOUD_SKY_DEPTH).toVar();
      const maxSceneDist = float(1.0e6).toVar();
      If(isSky.not(), () => {
        const vpObj = getViewPosition(suv, d0, this.pu.projInv);
        maxSceneDist.assign(length(vpObj));
      });

      const stepCost = float(0).toVar();
      const jitter = blueNoiseNode().toVar();
      const [LOW, MID] = this.clouds.layers;

      // 3-octave multi-scattering phase terms (normalized × 4π so irradiance is in intuitive physical units!)
      const cosT = dot(rd, u.sunDir).toVar();
      const hg0 = hgPhase(cosT, float(0.80)).mul(12.56637).toVar();       // sharp forward peak (silver lining)
      const hgSilver = hgPhase(cosT, float(0.91)).mul(12.56637).toVar();  // razor-bright electric rim
      const hg1 = hgPhase(cosT, float(0.42)).mul(12.56637).toVar();       // 2nd-bounce creamy wrap
      const hg2 = hgPhase(cosT, float(0.10)).mul(12.56637).toVar();       // deep isotropic internal bounce
      const hgBack = hgPhase(cosT, float(-0.28)).mul(12.56637).toVar();   // crisp backlit-opposite highlight
      const p0Horizon = max(hg0, hgSilver.mul(0.45).mul(u.silver)).mul(0.55).add(hgBack.mul(0.32)).toVar();
      const p0Rdr2 = mix(hg0, max(hgBack, float(0.55)), float(0.35)).toVar();
      // 6.13 textbook dual-lobe Henyey-Greenstein, energy-normalised: w·HG(0.8) + (1−w)·HG(−0.5), and per
      // scattering octave n the lobes' g scaled by 0.5ⁿ (Wrenninge's multiple-scattering approximation).
      const wF = clamp(u.silver.mul(0.1).add(0.62), 0.5, 0.88).toVar();
      const dual = (g1: number, g2: number): N => mix(hgPhase(cosT, float(g2)), hgPhase(cosT, float(g1)), wF).mul(12.56637);
      const pd0 = dual(0.8, -0.5).toVar();
      const pd1 = dual(0.4, -0.25).toVar();
      const pd2 = dual(0.2, -0.125).toVar();
      const sunUp = smoothstep(-0.05, 0.14, u.sunDir.y).mul(float(1).sub(u.night)).toVar();
      // 6.13 cloudbow: droplet clouds scatter a faint ring ~41° round the antisolar point (red outside, blue inside);
      // single scattering, so it rides on the first octave of sunlit cloud. Seen from above the deck, sun behind.
      const antiDeg = acos(clamp(dot(rd, u.sunDir.negate()), -1, 1)).mul(57.29578).toVar();
      const bowR = exp(antiDeg.sub(41.8).div(0.9).mul(antiDeg.sub(41.8).div(0.9)).negate());
      const bowG = exp(antiDeg.sub(40.9).div(0.9).mul(antiDeg.sub(40.9).div(0.9)).negate());
      const bowB = exp(antiDeg.sub(40.0).div(0.9).mul(antiDeg.sub(40.0).div(0.9)).negate());
      // Cloud droplets are small, so the bow is broad and pale (mostly white with faint colour fringes).
      const bowRgb = vec3(bowR, bowG, bowB);
      const bow = mix(vec3(dot(bowRgb, vec3(0.333))), bowRgb, 0.55).mul(u.cloudbow).mul(sunUp).toVar();

      interface Acc { scat: N; trans: N; distance: N }
      const newAcc = (): Acc => ({
        scat: vec3(0).toVar(), trans: float(1).toVar(), distance: float(0).toVar(),
      });

      /** March one deck between its shells into `acc` (its own transmittance; composited front to back below). */
      const marchLayer = (L: CloudLayer, STEPS: number, acc: Acc): void => {
        const camInside = ro.y.greaterThan(L.base.sub(120.0));
        const canHit = (isSky.or(camInside)).and(rd.y.greaterThan(0.004).or(camInside));
        If(canHit, () => {
          const hitInner = raySphere(ro, rd, L.base.add(R_EARTH)).toVar();
          const hitOuter = raySphere(ro, rd, L.top.add(R_EARTH)).toVar();

          const tStart = float(0).toVar();
          const tEnd = float(0).toVar();
          If(ro.y.lessThan(L.base), () => {
            tStart.assign(max(hitInner.y, 0));
            tEnd.assign(max(hitOuter.y, tStart));
          }).ElseIf(ro.y.greaterThan(L.top), () => {
            tStart.assign(max(hitOuter.x, 0));
            tEnd.assign(select(hitInner.x.greaterThan(0), hitInner.x, hitOuter.y));
          }).Else(() => {
            tStart.assign(float(12.0));
            tEnd.assign(select(hitInner.x.greaterThan(0), hitInner.x, hitOuter.y));
          });
          // A ray from above that misses the outer shell has no segment.
          If(ro.y.greaterThan(L.top).and(hitOuter.x.lessThan(0)), () => { tEnd.assign(tStart); });

          tEnd.assign(min(tEnd, min(tStart.add(26000.0), maxSceneDist)));
          const marchLen = tEnd.sub(tStart).toVar();

          If(marchLen.greaterThan(25.0), () => {
            const scat = acc.scat, trans = acc.trans;
            const weightedDist = float(0).toVar();
            const weightSum = float(0).toVar();
            const baseStep = clamp(marchLen.div(STEPS), float(20.0), float(340.0)).toVar();
            const t = tStart.add(baseStep.mul(jitter)).toVar();
            const profT = max(L.T, float(300.0)).toVar();
            const inCloud = float(0).toVar();
            const emptyRun = float(0).toVar();

            Loop(STEPS, () => {
              If(t.greaterThan(tEnd).or(trans.lessThan(0.015)), () => { Break(); });
              const p = ro.add(rd.mul(t)).toVar();
              // 6.12 distance LOD: steps lengthen past ~7 km (up to 2.2× at 22 km), where the detail is gone anyway.
              const lodMul = select(u.lodOn.greaterThan(0.5), mix(float(1), float(2.2), smoothstep(7000.0, 22000.0, t)), float(1)).toVar();
              const dens = float(0).toVar();
              If(inCloud.greaterThan(0.5), () => {
                dens.assign(this.clouds.sampleLayerDensity(p, true, t, L));
                stepCost.addAssign(1.0);
              }).Else(() => {
                dens.assign(this.clouds.sampleLayerDensity(p, false, undefined, L));
                stepCost.addAssign(0.42);
              });

              If(dens.greaterThan(0.0006), () => {
                const refinedDens = dens.toVar();
                If(inCloud.lessThan(0.5), () => {
                  inCloud.assign(1);
                  t.subAssign(baseStep.mul(0.55));
                  refinedDens.assign(this.clouds.sampleLayerDensity(ro.add(rd.mul(t)), true, t, L));
                  stepCost.addAssign(0.8);
                });
                emptyRun.assign(0);

                If(refinedDens.greaterThan(0.0004), () => {
                  const stepNow = baseStep.mul(select(camInside, float(0.62), float(0.92))).mul(lodMul).toVar();
                  const pNow = ro.add(rd.mul(t));

                  // Sun optical depth: the light cone, or (6.12, low deck) two taps of the sun light map.
                  const sunOD = this.clouds.sunOpticalDepth(pNow, L).toVar();
                  stepCost.addAssign(L.index === 0 ? select(u.lightMapOn.greaterThan(0.5), float(0.15), float(0.55)) : float(0.3));

                  const hFrac = clamp(pNow.y.sub(L.base).div(profT), 0, 1).toVar();

                  // True 3-octave energy-conserving multi-scattering (Hillaire / Wrenninge / Nubis³):
                  const oct0 = exp(sunOD.negate().mul(1.22));
                  const oct1 = exp(sunOD.negate().mul(0.42)).mul(0.56);
                  const oct2 = exp(sunOD.negate().mul(0.16)).mul(0.28);
                  const powder = float(1.0).sub(exp(sunOD.negate().mul(2.2))).mul(0.58).add(0.42);
                  const powderMix = mix(float(1), powder, float(0.55).mul(float(1).sub(hFrac.mul(0.5))));

                  const msSum = float(0).toVar();
                  If(u.phaseMode.lessThan(0.5), () => {
                    // Horizon (Nubis³) 3-octave multi-scatter + powder rim + electric silver lining
                    const silverRim = oct0.mul(hgSilver).mul(0.32).mul(u.silver);
                    msSum.assign(oct0.mul(p0Horizon.mul(powderMix)).add(oct1.mul(hg1)).add(oct2.mul(hg2)).add(silverRim));
                  }).ElseIf(u.phaseMode.lessThan(1.5), () => {
                    msSum.assign(oct0.mul(p0Rdr2).add(oct1.mul(hg1)).add(oct2.mul(hg2)));
                  }).ElseIf(u.phaseMode.lessThan(2.5), () => {
                    const ghostG = mix(float(-0.15), float(0.85), clamp(oct0.mul(trans), 0, 1));
                    const pGhost = max(hgPhase(cosT, ghostG).mul(12.56637), hgBack.mul(1.45));
                    msSum.assign(oct0.mul(pGhost).add(oct1.mul(hg1)).add(oct2.mul(hg2)));
                  }).Else(() => {
                    msSum.assign(oct0.mul(pd0.mul(powderMix)).add(oct1.mul(pd1)).add(oct2.mul(pd2)));
                  });

                  // Calibrated HDR sun irradiance so midday cumulus tops gleam pure creamy white (~2.2 HDR under AgX!)
                  // 6.13.1 afterglow: a cloud at altitude a still sees the sun until it is √(2a/R) below the horizon
                  // (≈1.2° at 1.5 km, 2.3° at 5 km), lit from below through a long, reddening air path; the ground is
                  // already in shade. The cone samples toward the (sub-horizon) sun, so bases facing it light first.
                  const dip = sqrt(max(pNow.y, float(0)).mul(2.0 / R_EARTH));
                  const sunEl = asin(clamp(u.sunDir.y, -1, 1));
                  const litHere = smoothstep(dip.negate().sub(0.006), dip.negate().add(0.004), sunEl);
                  const twi = float(1).sub(smoothstep(0.0, 0.09, u.sunDir.y));
                  // 6.14 low sun, per altitude: the sun's elevation above this sample's own horizon sets both how strong
                  // the direct light is and its colour, from the air mass it crossed (Kasten-Young) and a Rayleigh+haze
                  // optical depth thinning with height: pale gold at 10°, golden at 5°, orange at 2°, red at 0°.
                  const elLocal = sunEl.add(dip).toVar();
                  const elC = max(elLocal, 0.0035);
                  const airmass = float(1).div(sin(elC).add(pow(elC.mul(57.29578).add(6.07995), -1.6364).mul(0.50572)));
                  const tauSun = vec3(0.06, 0.14, 0.27).mul(exp(pNow.y.div(-8000.0)));
                  const tSunL = exp(tauSun.mul(airmass).negate()).toVar();
                  const sunHue = tSunL.div(max(tSunL.x, 1e-4));
                  // It is sunlight's colour only: gone before the moonlight floor below returns, or it tints night clouds pink.
                  const sunGone = smoothstep(0.1, 0.16, u.sunDir.y.negate());
                  const lowW = float(1).sub(smoothstep(0.03, 0.2, elLocal)).mul(float(1).sub(u.night.mul(0.5))).mul(float(1).sub(sunGone));
                  const sunColL = mix(u.sunCol, sunHue.mul(pow(tSunL.x, 0.3)).mul(1.45), lowW).toVar();
                  const sunUpLocal = smoothstep(-0.004, 0.06, elLocal).mul(float(1).sub(smoothstep(0.85, 1.0, u.night)));
                  const sunUpP = max(max(sunUp, sunUpLocal), litHere.mul(twi).mul(0.8));
                  // Just past their own sunset, thin sun-facing edges keep a faint pink rim (forward scattering of the
                  // last grazing light); thick cores are already silhouettes.
                  const rimBand = smoothstep(dip.negate().sub(0.012), dip.negate().sub(0.004), sunEl).mul(float(1).sub(litHere)).mul(twi);
                  const rim = sunColL.mul(hg0.mul(0.12)).mul(exp(sunOD.negate().mul(1.6))).mul(rimBand);
                  // In the Earth's shadow at twilight there is no direct light at all (the 0.22 floor is the moon's,
                  // and comes back as night falls): those clouds go to sky-lit silhouettes.
                  // The night floor (moonlight) returns only in real night, sun below ~-10° (6.13.2; was tied to
                  // `night`, which is ~0.65 already at -5°, so late-twilight clouds came out paler than the sky).
                  const earthShadow = twi.mul(float(1).sub(litHere)).mul(float(1).sub(smoothstep(0.16, 0.22, u.sunDir.y.negate())));
                  const direct = sunColL.mul(vec3(msSum).add(bow.mul(exp(sunOD.negate().mul(0.35))).mul(0.7))).mul(mix(float(0.22), float(2.35), sunUpP))
                    .mul(float(1).sub(earthShadow))
                    .mul(mix(float(1), float(0.55), smoothstep(0.85, 1.0, L.coverage).mul(float(1).sub(hFrac))));

                  // Photorealistic sky-ambient undersides: crisp cool slate-blue at noon, twilight violet-indigo at sunset!
                  // 6.13: deeper floors (0.38 → 0.27, 0.52 → 0.38) for the darker flat bases of real cumulus.
                  const vertAo = mix(float(0.27), float(1.0), smoothstep(0.0, 0.72, hFrac));
                  const selfAo = mix(float(0.38), float(1.0), exp(sunOD.negate().mul(0.26)));
                  // The fixed blue-white top fill is daylight: it fades out with the sun (6.13.2; it lit dusk tops).
                  const dayFill = smoothstep(-0.06, 0.12, u.sunDir.y);
                  const ambCol = mix(u.skyShadow, u.skyTop.mul(0.85).add(vec3(0.32, 0.36, 0.42).mul(dayFill)), smoothstep(0.08, 0.85, hFrac));
                  const groundBounce = u.skyHoriz.mul(0.14).mul(float(1.0).sub(smoothstep(0.0, 0.20, hFrac))).mul(sunUp);
                  // 6.13 overcast: under a closed (or raining) deck the skylight from above is blocked too, so its
                  // underside goes grey; strongest at the base, scaled by coverage and rain.
                  const overcast = clamp(smoothstep(0.72, 1.0, L.coverage).add(u.rain.mul(0.45)), 0, 1);
                  const overcastAo = mix(float(1), mix(float(0.45), float(0.9), smoothstep(0.0, 0.9, hFrac)), overcast);
                  const amb = ambCol.mul(vertAo).mul(selfAo).mul(1.15).mul(overcastAo).add(groundBounce);

                  // Local lightning flash inside dense storm thunderheads (C7)
                  const lDist = length(pNow.sub(u.lightning.xyz));
                  const lFlash = vec3(0.75, 0.85, 1.35).mul(u.lightning.w).mul(exp(lDist.div(1400.0).negate())).mul(4.8);

                  const lum = direct.add(amb).add(lFlash).add(rim);
                  const segExt = refinedDens.mul(stepNow);
                  const segTrans = exp(segExt.negate());
                  const contrib = trans.mul(float(1).sub(segTrans));
                  scat.addAssign(lum.mul(contrib));
                  weightedDist.addAssign(t.mul(contrib));
                  weightSum.addAssign(contrib);
                  trans.mulAssign(segTrans);
                  t.addAssign(stepNow);
                }).Else(() => {
                  t.addAssign(baseStep.mul(lodMul));
                });
              }).Else(() => {
                emptyRun.addAssign(1);
                If(emptyRun.greaterThan(6), () => { inCloud.assign(0); });
                const step = baseStep.mul(select(inCloud.greaterThan(0.5), float(1.0), float(1.70))).mul(lodMul).toVar();
                // 6.13 empty-space skip: jump straight to the nearest occupied column (2D distance field).
                If(inCloud.lessThan(0.5), () => {
                  step.assign(max(step, this.clouds.emptySkip(p, rd, L)));
                });
                t.addAssign(step);
              });
            });

            // Gentle aerial perspective at transmittance-weighted cloud depth so distant clouds blend softly at horizon
            // while overhead & mid-sky clouds stay vivid and crisp!
            acc.distance.assign(weightedDist.div(max(weightSum, 1e-4)));
            const avgDist = acc.distance;
            const aerial = float(1).sub(exp(avgDist.negate().mul(0.000032))).mul(0.76);
            const horizonTint = mix(u.skyHoriz, u.skyTop, clamp(rd.y.mul(2.8), 0, 1));
            const opacity = float(1).sub(trans);
            scat.assign(mix(scat, horizonTint.mul(opacity), clamp(aerial, 0, 0.80)));

            // Smooth near-plane fade when flying directly through cloud wisps (C6).
            const nearFade = select(camInside, smoothstep(14.0, 65.0, avgDist), float(1));
            scat.mulAssign(nearFade);
            trans.assign(mix(float(1), trans, nearFade));
          });
        });
      };

      const low = newAcc();
      const mid = newAcc();
      // An empty deck (coverage 0, no towers: e.g. an alto- or cirro- only sky) is not marched at all.
      If(u.coverage.greaterThan(0.005).or(u.towering.greaterThan(0.01)), () => { marchLayer(LOW, 56, low); });
      If(u.midOn.greaterThan(0.5), () => { marchLayer(MID, 28, mid); });

      // The ice sheet can sit in front of terrain or either deck when descending from high altitude.
      // Use the visible depth of each deck (an anvil can reach above the ice), then attenuate each
      // premultiplied term by the layers closer to the eye. Equal depths are ordered low, mid, ice.
      const cirDist = float(0).toVar();
      const cir = vec4(0).toVar();
      If(u.cirrus.add(u.cirrocumulus).add(u.cirrostratus).greaterThan(0.01), () => {
        const hit = cirrusDistance(ro, rd).toVar();
        If(hit.greaterThan(0).and(hit.lessThan(maxSceneDist)), () => {
          cirDist.assign(hit);
          cir.assign(this.clouds.sampleCirrus(ro, rd, hit));
        });
      });
      const lowFirst = low.distance.lessThanEqual(mid.distance);
      const lowBeforeIce = low.distance.lessThanEqual(cirDist);
      const midBeforeIce = mid.distance.lessThanEqual(cirDist);
      const cirTrans = float(1).sub(cir.a);
      const lowWeight = select(lowFirst, float(1), mid.trans).mul(select(lowBeforeIce, float(1), cirTrans)).toVar();
      const midWeight = select(lowFirst, low.trans, float(1)).mul(select(midBeforeIce, float(1), cirTrans)).toVar();
      const cirWeight = select(lowBeforeIce, low.trans, float(1)).mul(select(midBeforeIce, mid.trans, float(1))).toVar();
      const lowAlpha = float(1).sub(low.trans).mul(lowWeight);
      const midAlpha = float(1).sub(mid.trans).mul(midWeight);
      const cirAlpha = cir.a.mul(cirWeight);
      const scat = low.scat.mul(lowWeight).add(mid.scat.mul(midWeight)).add(cir.rgb.mul(cirWeight)).toVar();
      const trans = low.trans.mul(mid.trans).mul(cirTrans).toVar();

      // The visible layers move at different angular rates. Weight each by the opacity that
      // reaches the eye, suppressing unstable motion from almost transparent samples.
      const lowParallax = lowAlpha.div(max(low.distance, 14));
      const midParallax = midAlpha.div(max(mid.distance, 14));
      const cirParallax = cirAlpha.div(max(cirDist, 14));
      parallax.assign(vec2(lowParallax.add(midParallax), cirParallax).mul(1000).div(max(float(1).sub(trans), 0.02)));
      const finalOut = vec4(scat, trans).toVar();
      If(this.uDebugCost.greaterThan(0.5), () => {
        const costNorm = clamp(stepCost.div(52.0), 0, 1).toVar();
        const heat = vec3(0).toVar();
        If(costNorm.lessThan(0.5), () => {
          heat.assign(mix(vec3(0.05, 0.14, 0.42), vec3(0.14, 0.80, 0.36), costNorm.mul(2)));
        }).Else(() => {
          heat.assign(mix(vec3(0.14, 0.80, 0.36), vec3(0.98, 0.20, 0.08), costNorm.sub(0.5).mul(2)));
        });
        finalOut.assign(vec4(heat, float(0)));
      });
      return finalOut;
    })();
    this.marchMat.fragmentNode = outputStruct(march, parallax);
    this.marchMat.needsUpdate = true;

    // ---- Pass 2: temporal checkerboard resolve (depth- and wind-aware reprojection + 3×3 neighbourhood clamp)
    this.resolveMat.fragmentNode = Fn(() => {
      const puv = screenUV;
      const out = vec4(0, 0, 0, 1).toVar();
      // 6.12 sky mask: a pixel covered by scene geometry never shows a cloud (the composite only draws them over sky
      // pixels unless the camera is in the deck): skip its neighbourhood and history fetches.
      const covered = this.uSkyMask.greaterThan(0.5)
        .and(this.depthTex.sample(puv).r.lessThan(CLOUD_SKY_DEPTH))
        .and(this.pu.camPos.y.lessThan(u.baseAlt.sub(120.0)));
      If(covered.not(), () => {
        const pix = floor(puv.mul(this.uHalfRes));
        const blk = floor(pix.div(this.uBlock));
        const sub = pix.sub(blk.mul(this.uBlock));
        const isFresh = abs(sub.x.sub(this.uSubOffset.x)).add(abs(sub.y.sub(this.uSubOffset.y))).lessThan(0.25);

        const qUv = blk.add(0.5).mul(this.uQuarterTexel);
        const cur = this.marchTex.sample(qUv).toVar();

        // Reconstruct at the sparse grid's actual phase, so a cut or newly revealed region gets
        // a smooth estimate instead of the same colour stamped across a whole 4×4 block.
        const rayUv = pix.sub(this.uSubOffset).div(this.uBlock).add(0.5).mul(this.uQuarterTexel).toVar();
        const inv = this.parallaxTex.sample(rayUv).rg.mul(0.001).toVar(); // m⁻¹
        const invDist = inv.x.add(inv.y).toVar();
        const moved = dot(inv, this.uDriftDelta);
        const vp = getViewPosition(puv, float(0.5), this.pu.projInv);
        const rd = normalize(this.pu.camWorld.mul(vec4(vp, 0)).xyz);
        // Project (camera + ray * distance − wind) divided by distance in homogeneous
        // coordinates. No synthetic sky depth, no near/far dependence or division by zero.
        const wp = this.pu.camPos.mul(invDist).add(rd).sub(vec3(WIND_DIR.x, 0, WIND_DIR.y).mul(moved));
        const pc = this.prevViewProj.mul(vec4(wp, invDist)).toVar();
        const ndc = pc.xy.div(max(pc.w, 1e-4));
        const prevUv = vec2(ndc.x.mul(0.5).add(0.5), float(0.5).sub(ndc.y.mul(0.5))).toVar();
        const inside = this.uValid.greaterThan(0.5).and(pc.w.greaterThan(0))
          .and(prevUv.x.greaterThanEqual(0.002)).and(prevUv.y.greaterThanEqual(0.002))
          .and(prevUv.x.lessThanEqual(0.998)).and(prevUv.y.lessThanEqual(0.998));

        const mn = cur.toVar(), mx = cur.toVar();
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nb = this.marchTex.sample(clamp(qUv.add(vec2(dx, dy).mul(this.uQuarterTexel)), 0.001, 0.999));
            mn.assign(min(mn, nb));
            mx.assign(max(mx, nb));
          }
        }
        const histRaw = this.histTex.sample(clamp(prevUv, 0.001, 0.999));
        const hist = clamp(histRaw, mn, mx).toVar();
        If(this.uDebugCost.lessThan(0.5).and(inside), () => {
          If(isFresh, () => {
            out.assign(mix(hist, cur, this.uFresh));
          }).Else(() => {
            out.assign(hist);
          });
        }).Else(() => {
          out.assign(this.marchTex.sample(rayUv).level(float(0)));
        });
      });
      return out;
    })();
    this.resolveMat.needsUpdate = true;
  }

  dispose(): void {
    this.marchRT.dispose();
    this.histRTs[0].dispose();
    this.histRTs[1].dispose();
    this.marchMat.dispose();
    this.resolveMat.dispose();
    super.dispose();
  }
}
