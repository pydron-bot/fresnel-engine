/**
 * Batch E1 + E8 + E10:
 *  - E1: Physically based atmosphere (Hillaire 2020 LUTs: 256×64 Transmittance + 192×96 Multi-Scattered Sky-View LUT)
 *        with live **Rayleigh space: LMS / Rec.709** toggle and atmosphere-lit aerial perspective colours.
 *  - E8: Illuminance-based physical **Auto exposure** with EV-in → EV-out retargeting & smooth eye adaptation.
 *  - E10: **Weather state machine** (`Manual / Clear / Overcast / Rain / Storm / Snow / Dynamic cycle`) driving clouds,
 *         wetness, wind, fog, snow cover (`uSnow`), and **optical double rainbow** scattering.
 */
import type { Steps } from '../../core/steps';
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, cos, dot, exp, float, Fn, max, mix, normalize, positionLocal, pow, sin, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { buildNightSky, type NightSkySystem, type NightSkyUpdate } from './nightSky';
import { applyRainbow } from './rainbow';
import { equatorialToWorld } from '../../world/astronomy';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type AtmosphereMode = 'physical (Hillaire)' | 'Preetham' | 'flat';
export type RayleighSpace = 'LMS' | 'Rec.709';
export type WeatherMode = 'Manual' | 'Clear' | 'Overcast' | 'Rain' | 'Storm' | 'Snow' | 'Dynamic cycle';

// Earth atmosphere constants (km), after Hillaire (EGSR 2020)
const R_PLANET = 6360.0;
const R_ATMO = 6460.0;
const H_RAYLEIGH = 8.0;
const H_MIE = 1.2;

// Rayleigh scattering coefficients (km^-1): Rec.709 vs Ghost of Tsushima LMS-balanced sunset primaries
const BETA_R_REC709: [number, number, number] = [0.005802, 0.013558, 0.033100];
const BETA_R_LMS: [number, number, number] = [0.006850, 0.013120, 0.034800];
const BETA_OZONE: [number, number, number] = [0.000650, 0.001881, 0.000085];

function raySphereIntersect(r: number, mu: number, radius: number): number {
  const disc = r * r * (mu * mu - 1.0) + radius * radius;
  return disc <= 0 ? 0 : Math.max(0, -r * mu + Math.sqrt(disc));
}

function ozoneDensity(hKm: number): number {
  return Math.max(0, 1 - Math.abs(hKm - 25.0) / 15.0);
}

const TRANS_W = 128;
const TRANS_H = 32;
const SKY_W = 128;
const SKY_H = 64;

export interface WeatherState {
  cloudCoverage: number;
  cloudType: number;
  rain: number;
  wind: number;
  fogMul: number;
  snow: number;
  rainbow: number;
}

const WEATHER_PRESETS: Record<Exclude<WeatherMode, 'Manual' | 'Dynamic cycle'>, WeatherState> = {
  Clear:    { cloudCoverage: 0.24, cloudType: 0.45, rain: 0.0,  wind: 0.55, fogMul: 0.72, snow: 0.0, rainbow: 0.0 },
  Overcast: { cloudCoverage: 0.78, cloudType: 0.22, rain: 0.18, wind: 0.95, fogMul: 1.35, snow: 0.0, rainbow: 0.0 },
  Rain:     { cloudCoverage: 0.74, cloudType: 0.55, rain: 0.78, wind: 1.35, fogMul: 1.55, snow: 0.0, rainbow: 0.85 },
  Storm:    { cloudCoverage: 0.88, cloudType: 0.92, rain: 1.0,  wind: 1.90, fogMul: 1.95, snow: 0.0, rainbow: 0.25 },
  Snow:     { cloudCoverage: 0.72, cloudType: 0.30, rain: 0.12, wind: 0.85, fogMul: 1.40, snow: 1.0, rainbow: 0.0 },
};

const CYCLE_ORDER: Exclude<WeatherMode, 'Manual' | 'Dynamic cycle'>[] = ['Clear', 'Overcast', 'Rain', 'Storm', 'Clear', 'Snow'];

export interface AtmosphereSystem {
  /** Physically based Hillaire 2020 sky dome mesh (replaces Preetham SkyMesh when active). */
  skyMesh: THREE.Mesh;
  /** Live sky-view LUT texture (also reused for sky reflections & aerial perspective). */
  skyViewTex: THREE.DataTexture;
  /** Shared world snow-accumulation uniform (0..1) applied to terrain, plaza, stonework, rocks & trees. */
  uSnow: N & { value: number };
  /** Optical double rainbow strength (0..1) evaluated in post when sun & rain coincide. */
  uRainbow: N & { value: number };
  /** Sun disc on/off (1/0) in `skyMesh`; GameSky turns it off while baking the IBL from the sky (6.14). */
  sunDisc: N & { value: number };
  /** Atmosphere-derived zenith/horizon sky colours for fog & IBL harmony. */
  horizonColor: THREE.Color;
  zenithColor: THREE.Color;
  /** Smoothed auto-exposure multiplier (EV retargeted). */
  autoExposure: number;
  /** Current blended weather state (for UI/cloud/fog/wind integration). */
  weather: WeatherState;
  /** 6.16: stars, Milky Way and the phased moon (the star mesh is added to the scene with the dome). */
  nightSky: NightSkySystem;
  /** Update LUTs (when sun/rayleigh/haze moves), weather state machine, snow, rainbow & auto exposure. */
  update(opts: {
    dt: number;
    time: number;
    sunDir: THREE.Vector3;
    night: number;
    mode: AtmosphereMode;
    rayleighSpace: RayleighSpace;
    weatherMode: WeatherMode;
    manualRain: number;
    manualWind: number;
    manualCloudCov: number;
    manualCloudType: number;
    manualSnow: number;
    /** 6.14 aerosol (haze) multiplier on Mie scattering: bigger, brighter glow round a low sun (default 1). */
    aerosol?: number;
    underwater: number;
    autoExposureOn: boolean;
    manualExposure: number;
    /**
     * 6.16: the moon, its phase and the sky's rotation (GameSky computes them from `world/astronomy`). Without it a
     * full moon stands opposite the sun (at least 20° up) and the stars turn with the sun, as before 6.16.
     */
    nightSky?: NightSkyUpdate;
  }): void;
  /**
   * What the first {@link update} would work out in one go (the light's way through the air, then the sky as it looks),
   * a few rows at a time (`core/steps.ts`), for a sky made beside a running game. The update that follows with the same
   * sun and weather finds it done; with others it works it out itself.
   */
  prepare(sky: { sunDir: THREE.Vector3; rayleighSpace: RayleighSpace; rain: number; snow: number; aerosol?: number }): Steps<void>;
  dispose(): void;
}

/** A sky to work out beside the game. `transMie`: the haze its table of the air was made for (kept through small changes of `mieScale`). */
interface SkyJob { space: RayleighSpace; mieScale: number; transMie: number; sunX: number; sunY: number; sunZ: number }
interface SkyMade { out: Uint16Array; hr: number; hg: number; hb: number; zr: number; zg: number; zb: number }

/**
 * One worker for every sky of the page. It must not know the skies: a running worker and all that its `onmessage`
 * reaches are never collected, and a sky reaches its whole scene, so a world left without `dispose()` would stay in
 * memory for good. A sky is held by its unanswered job alone.
 */
let skyWorker: Worker | null | undefined;
let skyJobId = 0;
const skyJobs = new Map<number, (made: SkyMade | null) => void>();

/** Hands the job to the worker; false where there is none. `done` gets null if the worker failed. */
function askSkyWorker(job: SkyJob, done: (made: SkyMade | null) => void): boolean {
  const w = getSkyWorker();
  if (!w) return false;
  const id = ++skyJobId;
  skyJobs.set(id, done);
  w.postMessage({ id, ...job });
  return true;
}

function getSkyWorker(): Worker | null {
  if (skyWorker !== undefined) return skyWorker;
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return (skyWorker = null);
  }
  try {
    const url = URL.createObjectURL(new Blob([skyWorkerSource()], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = (e: MessageEvent<SkyMade & { id: number }>) => {
      const done = skyJobs.get(e.data.id);
      skyJobs.delete(e.data.id);
      done?.(e.data);
    };
    w.onerror = () => {
      w.terminate();
      skyWorker = null;
      const left = [...skyJobs.values()];
      skyJobs.clear();
      for (const done of left) done(null);
    };
    return (skyWorker = w);
  } catch {
    return (skyWorker = null);
  }
}

const skyWorkerSource = (): string => `
const R_PLANET = ${R_PLANET};
const R_ATMO = ${R_ATMO};
const H_RAYLEIGH = ${H_RAYLEIGH};
const H_MIE = ${H_MIE};
const TRANS_W = ${TRANS_W};
const TRANS_H = ${TRANS_H};
const SKY_W = ${SKY_W};
const SKY_H = ${SKY_H};
const BETA_R_REC709 = ${JSON.stringify(BETA_R_REC709)};
const BETA_R_LMS = ${JSON.stringify(BETA_R_LMS)};
const BETA_OZONE = ${JSON.stringify(BETA_OZONE)};
const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
function toHalf(val) {
  if (val <= 0) return 0;
  f32[0] = val > 65504 ? 65504 : val;
  const x = u32[0];
  const sign = (x >> 16) & 0x8000;
  let exp = ((x >> 23) & 0xff) - 127 + 15;
  let mant = x & 0x7fffff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = (mant | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7bff;
  return sign | ((exp << 10) + ((mant + 0x1000) >> 13));
}
function raySphere(r, mu, radius) {
  const disc = r * r * (mu * mu - 1) + radius * radius;
  return disc <= 0 ? 0 : Math.max(0, -r * mu + Math.sqrt(disc));
}
function ozone(hKm) { return Math.max(0, 1 - Math.abs(hKm - 25) / 15); }
const transBuf = new Float32Array(TRANS_W * TRANS_H * 3);
let madeOf = '';
const air = new Float64Array(16 * 13);
const tSun = [1, 1, 1];
function sampleTrans(altKm, mu) {
  const u = Math.max(0, Math.min(1, (mu + 0.25) / 1.25)) * (TRANS_W - 1);
  const v = Math.max(0, Math.min(1, altKm / (R_ATMO - R_PLANET))) * (TRANS_H - 1);
  const x0 = Math.min(TRANS_W - 2, Math.floor(u)), fx = u - x0;
  const y0 = Math.min(TRANS_H - 2, Math.floor(v)), fy = v - y0;
  const i00 = (y0 * TRANS_W + x0) * 3, i10 = i00 + 3, i01 = i00 + TRANS_W * 3, i11 = i01 + 3;
  for (let c = 0; c < 3; c++) {
    tSun[c] = (transBuf[i00 + c] * (1 - fx) + transBuf[i10 + c] * fx) * (1 - fy) + (transBuf[i01 + c] * (1 - fx) + transBuf[i11 + c] * fx) * fy;
  }
}
function bakeTrans(space, mieScale) {
  const betaR = space === 'LMS' ? BETA_R_LMS : BETA_R_REC709;
  const betaM = 0.0044 * mieScale;
  const steps = 20;
  for (let j = 0; j < TRANS_H; j++) {
    const r = R_PLANET + (j / (TRANS_H - 1)) * (R_ATMO - R_PLANET);
    for (let i = 0; i < TRANS_W; i++) {
      const mu = -0.25 + (i / (TRANS_W - 1)) * 1.25;
      const ds = raySphere(r, mu, R_ATMO) / steps;
      let odR = 0, odM = 0, odO = 0;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) * ds;
        const alt = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - R_PLANET);
        odR += Math.exp(-alt / H_RAYLEIGH) * ds;
        odM += Math.exp(-alt / H_MIE) * ds;
        odO += ozone(alt) * ds;
      }
      const idx = (j * TRANS_W + i) * 3;
      transBuf[idx] = Math.exp(-(betaR[0] * odR + betaM * 1.11 * odM + BETA_OZONE[0] * odO));
      transBuf[idx + 1] = Math.exp(-(betaR[1] * odR + betaM * 1.11 * odM + BETA_OZONE[1] * odO));
      transBuf[idx + 2] = Math.exp(-(betaR[2] * odR + betaM * 1.11 * odM + BETA_OZONE[2] * odO));
    }
  }
}
self.onmessage = function (e) {
  const m = e.data;
  const air0 = m.space + ' ' + m.transMie;
  if (air0 !== madeOf) { madeOf = air0; bakeTrans(m.space, m.transMie); }
  const betaR = m.space === 'LMS' ? BETA_R_LMS : BETA_R_REC709;
  const betaMs = 0.003996 * m.mieScale, betaMe = 0.004440 * m.mieScale;
  const sunAz = Math.atan2(m.sunZ, m.sunX), sunEl = m.sunY;
  const sunHoriz = Math.sqrt(Math.max(0, 1 - sunEl * sunEl));
  const camR = R_PLANET + 0.25, steps = 16, g = 0.78, g2 = g * g, sunPower = 18;
  const cosAz = Math.cos(sunAz), sinAz = Math.sin(sunAz);
  const msFactor = 0.24 * (0.25 + 0.75 * Math.max(0, sunEl + 0.15));
  const tw = Math.max(0, Math.min(1, (0.1 - sunEl) / 0.2));
  const out = new Uint16Array(SKY_W * SKY_H * 4);
  const hRow = Math.floor(SKY_H * 0.56) * SKY_W, zRow = (SKY_H - 2) * SKY_W;
  let hr = 0, hg = 0, hb = 0, zr = 0, zg = 0, zb = 0;
  for (let j = 0; j < SKY_H; j++) {
    const v = (j + 0.5) / SKY_H;
    const l = v < 0.5 ? -Math.pow(1 - 2 * v, 2) : Math.pow(2 * v - 1, 2);
    const elev = l * (Math.PI * 0.5), cosEl = Math.cos(elev), sinEl = Math.sin(elev);
    const ds = Math.min(raySphere(camR, sinEl, R_ATMO), sinEl < -0.02 ? 26 : 1200) / steps;
    for (let s = 0; s < steps; s++) {
      const t = (s + 0.35) * ds;
      const rk = Math.sqrt(camR * camR + t * t + 2 * camR * t * sinEl);
      const alt = Math.max(0, rk - R_PLANET);
      const dR = Math.exp(-alt / H_RAYLEIGH), dM = Math.exp(-alt / H_MIE), dO = ozone(alt);
      const o = s * 13;
      air[o] = t; air[o + 1] = rk; air[o + 2] = alt; air[o + 3] = betaMs * dM;
      for (let c = 0; c < 3; c++) {
        const sig = betaR[c] * dR, ext = sig + betaMe * dM + BETA_OZONE[c] * dO;
        air[o + 4 + c] = sig; air[o + 7 + c] = Math.max(ext, 1e-6); air[o + 10 + c] = Math.exp(-ext * ds);
      }
    }
    for (let i = 0; i < SKY_W; i++) {
      const az = ((i + 0.5) / SKY_W) * Math.PI * 2 - Math.PI;
      const dx = Math.cos(az) * cosEl, dy = sinEl, dz = Math.sin(az) * cosEl;
      const cosTheta = dx * cosAz * sunHoriz + dy * sunEl + dz * sinAz * sunHoriz;
      const phaseR = (3 / (16 * Math.PI)) * (1 + cosTheta * cosTheta);
      const phaseM = (1 / (4 * Math.PI)) * ((1 - g2) / Math.pow(Math.max(0.02, 1 + g2 - 2 * g * cosTheta), 1.5));
      let lumR = 0, lumG = 0, lumB = 0, trR = 1, trG = 1, trB = 1;
      for (let o = 0; o < steps * 13; o += 13) {
        const t = air[o], rk = air[o + 1], alt = air[o + 2], sigMs = air[o + 3];
        const muS = ((t * dx) * cosAz * sunHoriz + (camR + t * dy) * sunEl + (t * dz) * sinAz * sunHoriz) / rk;
        const earthShadow = muS > -0.14 ? Math.max(0, Math.min(1, (muS + 0.14) / 0.16)) : 0;
        sampleTrans(alt, muS);
        const msW0 = (0.35 + 0.65 * tSun[0]) * (1 - tw) + tSun[0] * (0.2 + 0.8 * earthShadow) * tw;
        const msW1 = (0.35 + 0.65 * tSun[1]) * (1 - tw) + tSun[1] * (0.2 + 0.8 * earthShadow) * tw;
        const msW2 = (0.35 + 0.65 * tSun[2]) * (1 - tw) + tSun[2] * (0.2 + 0.8 * earthShadow) * tw;
        const s0 = (air[o + 4] * phaseR + sigMs * phaseM) * tSun[0] * earthShadow + (air[o + 4] + sigMs) * msFactor * msW0;
        const s1 = (air[o + 5] * phaseR + sigMs * phaseM) * tSun[1] * earthShadow + (air[o + 5] + sigMs) * msFactor * msW1;
        const s2 = (air[o + 6] * phaseR + sigMs * phaseM) * tSun[2] * earthShadow + (air[o + 6] + sigMs) * msFactor * msW2;
        const st0 = air[o + 10], st1 = air[o + 11], st2 = air[o + 12];
        lumR += trR * (s0 - s0 * st0) / air[o + 7];
        lumG += trG * (s1 - s1 * st1) / air[o + 8];
        lumB += trB * (s2 - s2 * st2) / air[o + 9];
        trR *= st0; trG *= st1; trB *= st2;
      }
      const nightBase = Math.max(0, Math.min(1, (-sunEl - 0.04) / 0.18));
      const rOut = Math.min(60, Math.max(0, lumR * sunPower + nightBase * (0.008 + 0.012 * Math.max(0, 1 - Math.abs(sinEl)))));
      const gOut = Math.min(60, Math.max(0, lumG * sunPower + nightBase * (0.014 + 0.018 * Math.max(0, 1 - Math.abs(sinEl)))));
      const bOut = Math.min(60, Math.max(0, lumB * sunPower + nightBase * (0.032 + 0.036 * Math.max(0, 1 - Math.abs(sinEl)))));
      const o = (j * SKY_W + i) * 4;
      out[o] = toHalf(rOut); out[o + 1] = toHalf(gOut); out[o + 2] = toHalf(bOut); out[o + 3] = 0x3c00;
      if ((i & 7) === 0) {
        if (j * SKY_W === hRow) { hr += rOut; hg += gOut; hb += bOut; }
        if (j * SKY_W === zRow) { zr += rOut; zg += gOut; zb += bOut; }
      }
    }
  }
  const nS = SKY_W / 8;
  self.postMessage({ id: m.id, out, hr: hr / nS, hg: hg / nS, hb: hb / nS, zr: zr / nS, zg: zg / nS, zb: zb / nS }, [out.buffer]);
};`;

export function buildAtmosphere(scene: THREE.Scene, noDepthLayer: number, opts?: { skyExtras?: boolean }): AtmosphereSystem {
  // ---- CPU-baked Transmittance LUT (Float32 working buffer for instant Sky-View lookups, ~1 ms on change)
  const transBuf = new Float32Array(TRANS_W * TRANS_H * 3);
  const skyData = new Uint16Array(SKY_W * SKY_H * 4);
  const skyViewTex = new THREE.DataTexture(skyData, SKY_W, SKY_H, THREE.RGBAFormat, THREE.HalfFloatType);
  skyViewTex.userData.keepCpuData = true;
  skyViewTex.wrapS = THREE.RepeatWrapping;
  skyViewTex.wrapT = THREE.ClampToEdgeWrapping;
  skyViewTex.minFilter = skyViewTex.magFilter = THREE.LinearFilter;
  skyViewTex.generateMipmaps = false;
  skyViewTex.name = 'Hillaire sky-view LUT';

  let lastSpace: RayleighSpace | '' = '';
  let lastMieScale = -1;
  let lastSunY = -99;
  let lastSunAz = -99;
  let disposed = false;
  let inFlight = false;
  let pendingJob: SkyJob | null = null;
  /** The haze the table of the air in use is for, and what this sky's own {@link transBuf} was made of. */
  let transMie = 1;
  let transMadeOf = '';

  function askForSky(job: SkyJob): boolean {
    return (inFlight = askSkyWorker(job, (made) => {
      inFlight = false;
      if (disposed) return;
      if (!made) {
        // The worker failed: worked out here in the next update.
        pendingJob = null;
        lastSunY = -99;
        return;
      }
      skyData.set(made.out);
      horizonColor.setRGB(made.hr, made.hg, made.hb);
      zenithColor.setRGB(made.zr, made.zg, made.zb);
      skyViewTex.needsUpdate = true;
      const next = pendingJob;
      pendingJob = null;
      if (next) askForSky(next);
    }));
  }

  const hazeOf = (rain: number, snow: number, aerosol = 1): number => (1.0 + rain * 1.45 + snow * 0.85) * Math.max(0.2, aerosol);

  /** Rows `from` to `to` of what the air lets through. */
  function bakeTransmittance(space: RayleighSpace, mieScale: number, from = 0, to = TRANS_H): void {
    const betaR = space === 'LMS' ? BETA_R_LMS : BETA_R_REC709;
    const betaM = 0.0044 * mieScale;
    const steps = 20;
    transMadeOf = to === TRANS_H ? `${space} ${mieScale}` : '';
    for (let j = from; j < to; j++) {
      const h = (j / (TRANS_H - 1)) * (R_ATMO - R_PLANET);
      const r = R_PLANET + h;
      for (let i = 0; i < TRANS_W; i++) {
        const u = i / (TRANS_W - 1);
        const mu = -0.25 + u * 1.25;
        const dist = raySphereIntersect(r, mu, R_ATMO);
        const ds = dist / steps;
        let odR = 0, odM = 0, odO = 0;
        for (let s = 0; s < steps; s++) {
          const t = (s + 0.5) * ds;
          const rk = Math.sqrt(r * r + t * t + 2 * r * t * mu);
          const alt = Math.max(0, rk - R_PLANET);
          odR += Math.exp(-alt / H_RAYLEIGH) * ds;
          odM += Math.exp(-alt / H_MIE) * ds;
          odO += ozoneDensity(alt) * ds;
        }
        const idx = (j * TRANS_W + i) * 3;
        transBuf[idx]     = Math.exp(-(betaR[0] * odR + betaM * 1.11 * odM + BETA_OZONE[0] * odO));
        transBuf[idx + 1] = Math.exp(-(betaR[1] * odR + betaM * 1.11 * odM + BETA_OZONE[1] * odO));
        transBuf[idx + 2] = Math.exp(-(betaR[2] * odR + betaM * 1.11 * odM + BETA_OZONE[2] * odO));
      }
    }
  }

  function sampleTrans(altKm: number, mu: number, out: [number, number, number]): void {
    const u = Math.max(0, Math.min(1, (mu + 0.25) / 1.25)) * (TRANS_W - 1);
    const v = Math.max(0, Math.min(1, altKm / (R_ATMO - R_PLANET))) * (TRANS_H - 1);
    const x0 = Math.min(TRANS_W - 2, Math.floor(u)), fx = u - x0;
    const y0 = Math.min(TRANS_H - 2, Math.floor(v)), fy = v - y0;
    const i00 = (y0 * TRANS_W + x0) * 3;
    const i10 = i00 + 3;
    const i01 = i00 + TRANS_W * 3;
    const i11 = i01 + 3;
    for (let c = 0; c < 3; c++) {
      const top = transBuf[i00 + c] * (1 - fx) + transBuf[i10 + c] * fx;
      const bot = transBuf[i01 + c] * (1 - fx) + transBuf[i11 + c] * fx;
      out[c] = top * (1 - fy) + bot * fy;
    }
  }

  const horizonColor = new THREE.Color(0.55, 0.48, 0.42);
  const zenithColor = new THREE.Color(0.14, 0.30, 0.65);

  /** What {@link bakeSkyView} keeps of the air at each step of a row: how far, from the planet's middle, height, haze, then scattered, taken and let through (red, green, blue). */
  const AIR = 13, air = new Float64Array(16 * AIR);

  /** Rows `from` to `to` of the sky as it looks; with the last one it is in use. */
  function bakeSkyView(sunDir: THREE.Vector3, space: RayleighSpace, mieScale: number, from = 0, to = SKY_H): void {
    const betaR = space === 'LMS' ? BETA_R_LMS : BETA_R_REC709;
    const betaMs = 0.003996 * mieScale;
    const betaMe = 0.004440 * mieScale;
    const sunAz = Math.atan2(sunDir.z, sunDir.x);
    const sunEl = sunDir.y;
    const sunHoriz = Math.sqrt(Math.max(0, 1 - sunEl * sunEl));
    const camR = R_PLANET + 0.25;
    const steps = 16;
    const tSun: [number, number, number] = [1, 1, 1];
    const g = 0.78;
    const g2 = g * g;
    const sunPower = 18.0;
    const cosAz = Math.cos(sunAz), sinAz = Math.sin(sunAz);
    // Analytic isotropic multi-scattering approximation (Hillaire 2020) keeps dusk shadows & horizon luminous
    const msFactor = 0.24 * (0.25 + 0.75 * Math.max(0, sunEl + 0.15));
    // 6.13.2 twilight: with the sun low the multiple scattering follows the reddened sunlight and the Earth's
    // shadow too (else it fills the sky an even grey-blue and drowns the orange horizon band); unchanged by day.
    const tw = Math.max(0, Math.min(1, (0.1 - sunEl) / 0.2));

    for (let j = from; j < to; j++) {
      // Non-linear elevation parameterization (Hillaire 2020): concentrates resolution near the horizon!
      const v = (j + 0.5) / SKY_H;
      const l = v < 0.5 ? -Math.pow(1 - 2 * v, 2) : Math.pow(2 * v - 1, 2);
      const elev = l * (Math.PI * 0.5);
      const cosEl = Math.cos(elev);
      const sinEl = Math.sin(elev);
      const rayDist = Math.min(raySphereIntersect(camR, sinEl, R_ATMO), sinEl < -0.02 ? 26.0 : 1200.0);

      // The air along a ray depends on its height alone: the same for the whole row.
      const ds = rayDist / steps;
      for (let s = 0; s < steps; s++) {
        const t = (s + 0.35) * ds;
        const rk = Math.sqrt(camR * camR + t * t + 2 * camR * t * sinEl);
        const alt = Math.max(0, rk - R_PLANET);
        const dR = Math.exp(-alt / H_RAYLEIGH), dM = Math.exp(-alt / H_MIE), dO = ozoneDensity(alt);
        const o = s * AIR;
        air[o] = t;
        air[o + 1] = rk;
        air[o + 2] = alt;
        air[o + 3] = betaMs * dM;
        for (let c = 0; c < 3; c++) {
          const sig = betaR[c] * dR, ext = sig + betaMe * dM + BETA_OZONE[c] * dO;
          air[o + 4 + c] = sig;
          air[o + 7 + c] = Math.max(ext, 1e-6);
          air[o + 10 + c] = Math.exp(-ext * ds);
        }
      }

      for (let i = 0; i < SKY_W; i++) {
        const az = ((i + 0.5) / SKY_W) * Math.PI * 2 - Math.PI;
        const dx = Math.cos(az) * cosEl;
        const dy = sinEl;
        const dz = Math.sin(az) * cosEl;

        const cosTheta = dx * cosAz * sunHoriz + dy * sunEl + dz * sinAz * sunHoriz;
        const phaseR = (3 / (16 * Math.PI)) * (1 + cosTheta * cosTheta);
        const phaseM = (1 / (4 * Math.PI)) * ((1 - g2) / Math.pow(Math.max(0.02, 1 + g2 - 2 * g * cosTheta), 1.5));

        let lumR = 0, lumG = 0, lumB = 0;
        let trR = 1, trG = 1, trB = 1;

        for (let o = 0; o < steps * AIR; o += AIR) {
          const t = air[o], rk = air[o + 1], alt = air[o + 2], sigMs = air[o + 3];
          const sigR0 = air[o + 4], sigR1 = air[o + 5], sigR2 = air[o + 6];

          // Local sun zenith cosine along curved Earth
          const localUpX = (t * dx) / rk;
          const localUpY = (camR + t * dy) / rk;
          const localUpZ = (t * dz) / rk;
          const muS = localUpX * cosAz * sunHoriz + localUpY * sunEl + localUpZ * sinAz * sunHoriz;

          // Earth shadow check
          const earthShadow = muS > -0.14 ? Math.max(0, Math.min(1, (muS + 0.14) / 0.16)) : 0;
          sampleTrans(alt, muS, tSun);

          const msW0 = (0.35 + 0.65 * tSun[0]) * (1 - tw) + tSun[0] * (0.2 + 0.8 * earthShadow) * tw;
          const msW1 = (0.35 + 0.65 * tSun[1]) * (1 - tw) + tSun[1] * (0.2 + 0.8 * earthShadow) * tw;
          const msW2 = (0.35 + 0.65 * tSun[2]) * (1 - tw) + tSun[2] * (0.2 + 0.8 * earthShadow) * tw;
          const s0 = (sigR0 * phaseR + sigMs * phaseM) * tSun[0] * earthShadow + (sigR0 + sigMs) * msFactor * msW0;
          const s1 = (sigR1 * phaseR + sigMs * phaseM) * tSun[1] * earthShadow + (sigR1 + sigMs) * msFactor * msW1;
          const s2 = (sigR2 * phaseR + sigMs * phaseM) * tSun[2] * earthShadow + (sigR2 + sigMs) * msFactor * msW2;

          const stepTr0 = air[o + 10], stepTr1 = air[o + 11], stepTr2 = air[o + 12];
          lumR += trR * (s0 - s0 * stepTr0) / air[o + 7];
          lumG += trG * (s1 - s1 * stepTr1) / air[o + 8];
          lumB += trB * (s2 - s2 * stepTr2) / air[o + 9];
          trR *= stepTr0; trG *= stepTr1; trB *= stepTr2;
        }

        // Subtle moonlit indigo nightglow when sun drops below -8°
        const nightBase = Math.max(0, Math.min(1, (-sunEl - 0.04) / 0.18));
        const rOut = lumR * sunPower + nightBase * (0.008 + 0.012 * Math.max(0, 1 - Math.abs(sinEl)));
        const gOut = lumG * sunPower + nightBase * (0.014 + 0.018 * Math.max(0, 1 - Math.abs(sinEl)));
        const bOut = lumB * sunPower + nightBase * (0.032 + 0.036 * Math.max(0, 1 - Math.abs(sinEl)));

        const o = (j * SKY_W + i) * 4;
        skyData[o]     = THREE.DataUtils.toHalfFloat(Math.min(60, Math.max(0, rOut)));
        skyData[o + 1] = THREE.DataUtils.toHalfFloat(Math.min(60, Math.max(0, gOut)));
        skyData[o + 2] = THREE.DataUtils.toHalfFloat(Math.min(60, Math.max(0, bOut)));
        skyData[o + 3] = THREE.DataUtils.toHalfFloat(1);
      }
    }

    if (to < SKY_H) return;

    // Extract representative horizon & zenith colours from the freshly baked LUT for fog & aerial perspective
    const hRow = Math.floor(SKY_H * 0.56) * SKY_W;
    const zRow = (SKY_H - 2) * SKY_W;
    let hr = 0, hg = 0, hb = 0, zr = 0, zg = 0, zb = 0;
    for (let i = 0; i < SKY_W; i += 8) {
      const ho = (hRow + i) * 4, zo = (zRow + i) * 4;
      hr += THREE.DataUtils.fromHalfFloat(skyData[ho]);
      hg += THREE.DataUtils.fromHalfFloat(skyData[ho + 1]);
      hb += THREE.DataUtils.fromHalfFloat(skyData[ho + 2]);
      zr += THREE.DataUtils.fromHalfFloat(skyData[zo]);
      zg += THREE.DataUtils.fromHalfFloat(skyData[zo + 1]);
      zb += THREE.DataUtils.fromHalfFloat(skyData[zo + 2]);
    }
    const nS = SKY_W / 8;
    horizonColor.setRGB(hr / nS, hg / nS, hb / nS);
    zenithColor.setRGB(zr / nS, zg / nS, zb / nS);
    skyViewTex.needsUpdate = true;
  }

  // ---- Hillaire 2020 Sky Dome Mesh (1 texture read per pixel + crisp physical sun disc & moon)
  const uSunDir = uniform(new THREE.Vector3(0.5, 0.25, 0.8));
  const uSunDisc = uniform(1.0);
  const uNight = uniform(0.0);
  const uSnow = uniform(0.0);
  const uRainbow = uniform(0.0);

  const nightSky = buildNightSky(skyViewTex, noDepthLayer);
  scene.add(nightSky.stars, nightSky.planets);
  if (opts?.skyExtras !== false) scene.add(nightSky.comets, nightSky.meteors);
  const fallbackMoon = new THREE.Vector3();
  const fallbackCelestial: number[] = new Array(9);
  const fallbackNight: NightSkyUpdate = {
    sunDir: new THREE.Vector3(), night: 0, time: 0, moonDir: fallbackMoon, phaseAngle: 4, celestial: fallbackCelestial,
  };

  const skyMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  skyMat.lights = false;
  skyMat.name = 'Hillaire physical sky';

  skyMat.colorNode = Fn(() => {
    const dir = normalize(positionLocal).toVar();
    const az = atan(dir.z, dir.x);
    const u = az.add(Math.PI).div(Math.PI * 2);
    const elev = dir.y.clamp(-1.0, 1.0).asin();
    const normEl = elev.div(Math.PI * 0.5);
    const absNorm = abs(normEl);
    const v = mix(
      float(0.5).sub(float(0.5).mul(sqrt(absNorm))),
      float(0.5).add(float(0.5).mul(sqrt(absNorm))),
      normEl.greaterThanEqual(0.0).toFloat(),
    ).clamp(0.005, 0.995);

    // 6.19: × skyDim, the sky darkening in a solar eclipse (1 otherwise).
    const col = texture(skyViewTex, vec2(u, v)).rgb.mul(nightSky.skyDim).toVar();

    // Crisp limb-darkened physical solar disc + soft Mie corona (suppressed when capturing IBL env if uSunDisc == 0)
    const cosSun = dot(dir, uSunDir);
    // 6.19: crisp and limb-darkened as the moon nears it, covered by the moon (`nightSky.sunCore`).
    const sunCore = nightSky.sunCore(dir, uSunDir, smoothstep(0.99978, 0.99993, cosSun));
    const sunHalo = pow(max(cosSun, 0.0), 420.0).mul(1.8).mul(nightSky.skyDim);
    const sunTint = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.95, 0.86), smoothstep(0.0, 0.28, uSunDir.y));
    const aboveHorizon = smoothstep(-0.02, 0.03, dir.y);
    col.addAssign(sunTint.mul(sunCore.mul(48.0).add(sunHalo)).mul(uSunDisc).mul(aboveHorizon));

    // 6.16: the phased moon, its aureole and moonlit sky, and the Milky Way (`nightSky.ts`; stars are their own mesh).
    col.addAssign(nightSky.domeColor(dir));

    // E10: Optical double rainbow around anti-solar point (42° primary bow + 51° reversed secondary bow + Alexander's dark band)
    applyRainbow(col, dir, uSunDir, uRainbow);

    return col;
  })();

  const skyGeo = new THREE.SphereGeometry(4500, 32, 20);
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.layers.set(noDepthLayer);
  skyMesh.frustumCulled = false;
  // Drawn before every opaque mesh. The dome follows the camera at ≤ 4.5 km and writes no depth, so it only stays
  // behind the scene if the scene is drawn after it. Left to three's front-to-back sort, a big mesh whose origin is
  // behind the camera (a 32 km terrain seen from near its edge, facing out) sorted first, and the dome then painted
  // over everything of it past 4.5 km: mountain ranges vanished or came back as the camera turned.
  skyMesh.renderOrder = -1000;
  skyMesh.name = 'Hillaire sky dome';
  scene.add(skyMesh);

  const weather: WeatherState = {
    cloudCoverage: 0.48, cloudType: 0.62, rain: 0.35, wind: 1.0, fogMul: 1.0, snow: 0.0, rainbow: 0.0,
  };
  let smoothedEv = 1.0;

  /** Rows of each in one step: about a millisecond's work, or two. */
  const TRANS_ROWS = 4, SKY_ROWS = 4;

  const sys: AtmosphereSystem = {
    skyMesh,
    sunDisc: uSunDisc,
    skyViewTex,
    uSnow,
    uRainbow,
    horizonColor,
    zenithColor,
    autoExposure: 1.0,
    weather,
    nightSky,
    update(opts) {
      const { dt, time, sunDir, night, mode, rayleighSpace, weatherMode } = opts;

      // ---- E10: Weather state machine
      let target: WeatherState;
      if (weatherMode === 'Manual') {
        const sunGood = sunDir.y > 0.02 && sunDir.y < 0.62 ? 1 : 0;
        target = {
          cloudCoverage: opts.manualCloudCov,
          cloudType: opts.manualCloudType,
          rain: opts.manualRain,
          wind: opts.manualWind,
          fogMul: 1.0,
          snow: opts.manualSnow,
          rainbow: sunGood * Math.min(1, Math.max(0, (opts.manualRain - 0.15) * 1.4)) * (1 - opts.manualSnow),
        };
      } else if (weatherMode === 'Dynamic cycle') {
        const segLen = 22.0; // 22 s per weather phase
        const total = CYCLE_ORDER.length * segLen;
        const pos = ((time % total) + total) % total;
        const idx = Math.floor(pos / segLen);
        const nextIdx = (idx + 1) % CYCLE_ORDER.length;
        const f = (pos - idx * segLen) / segLen;
        const sm = f * f * (3 - 2 * f);
        const a = WEATHER_PRESETS[CYCLE_ORDER[idx]];
        const b = WEATHER_PRESETS[CYCLE_ORDER[nextIdx]];
        const sunGood = sunDir.y > 0.02 && sunDir.y < 0.62 ? 1 : 0;
        const mixRain = a.rain + (b.rain - a.rain) * sm;
        const mixSnow = a.snow + (b.snow - a.snow) * sm;
        target = {
          cloudCoverage: a.cloudCoverage + (b.cloudCoverage - a.cloudCoverage) * sm,
          cloudType: a.cloudType + (b.cloudType - a.cloudType) * sm,
          rain: mixRain,
          wind: a.wind + (b.wind - a.wind) * sm,
          fogMul: a.fogMul + (b.fogMul - a.fogMul) * sm,
          snow: mixSnow,
          rainbow: sunGood * (a.rainbow + (b.rainbow - a.rainbow) * sm) * (1 - mixSnow),
        };
      } else {
        const p = WEATHER_PRESETS[weatherMode];
        const sunGood = sunDir.y > 0.02 && sunDir.y < 0.62 ? 1 : 0;
        target = { ...p, rainbow: p.rainbow * sunGood };
      }

      const blend = weatherMode === 'Manual' ? 1.0 : Math.min(1.0, dt * 1.4);
      weather.cloudCoverage += (target.cloudCoverage - weather.cloudCoverage) * blend;
      weather.cloudType += (target.cloudType - weather.cloudType) * blend;
      weather.rain += (target.rain - weather.rain) * blend;
      weather.wind += (target.wind - weather.wind) * blend;
      weather.fogMul += (target.fogMul - weather.fogMul) * blend;
      weather.snow += (target.snow - weather.snow) * blend;
      weather.rainbow += (target.rainbow - weather.rainbow) * blend;

      uSnow.value = weather.snow;
      uRainbow.value = weather.rainbow * (1 - night) * (1 - opts.underwater);

      // ---- E1: Re-bake Hillaire Transmittance & Sky-View LUTs only when parameters move.
      // First bake runs synchronously so frame 0 is never blank; subsequent updates run in a Worker.
      const mieScale = hazeOf(weather.rain, weather.snow, opts.aerosol);
      const isInitial = lastSpace === '';
      const needTrans = rayleighSpace !== lastSpace || Math.abs(mieScale - lastMieScale) > 0.08;
      const sunAz = Math.atan2(sunDir.z, sunDir.x);
      const needSky = needTrans || Math.abs(sunDir.y - lastSunY) > 0.004 || Math.abs(sunAz - lastSunAz) > 0.015;
      if (needSky) {
        lastSpace = rayleighSpace;
        lastMieScale = mieScale;
        lastSunY = sunDir.y;
        lastSunAz = sunAz;
        if (needTrans) transMie = mieScale;
        const job: SkyJob = { space: rayleighSpace, mieScale, transMie, sunX: sunDir.x, sunY: sunDir.y, sunZ: sunDir.z };
        if (inFlight) pendingJob = job;
        else if (isInitial || !askForSky(job)) {
          if (transMadeOf !== `${rayleighSpace} ${transMie}`) bakeTransmittance(rayleighSpace, transMie);
          bakeSkyView(sunDir, rayleighSpace, mieScale);
        }
      }

      skyMesh.visible = mode === 'physical (Hillaire)';
      uSunDir.value.copy(sunDir);
      uNight.value = night;
      uSunDisc.value = sunDir.y > -0.02 ? 1 : 0;

      // ---- 6.16 night sky
      let ns = opts.nightSky;
      if (!ns) {
        fallbackMoon.set(-sunDir.x, Math.max(-sunDir.y, 0.35), -sunDir.z).normalize();
        equatorialToWorld(40, (Math.atan2(sunDir.z, sunDir.x) * 180) / Math.PI + 180, fallbackCelestial);
        fallbackNight.sunDir.copy(sunDir);
        fallbackNight.night = night;
        fallbackNight.time = time;
        ns = fallbackNight;
      }
      nightSky.update(ns);
      nightSky.tickMeteors(dt);
      nightSky.stars.visible &&= skyMesh.visible;
      nightSky.planets.visible &&= skyMesh.visible;
      nightSky.comets.visible &&= skyMesh.visible;
      nightSky.meteors.visible &&= skyMesh.visible;

      // ---- E8: Physical illuminance Auto Exposure with EV-in → EV-out retargeting & smooth eye adaptation
      if (opts.autoExposureOn) {
        // Estimate scene illuminance (high noon ≈ 1.4, golden dusk ≈ 0.85, overcast ≈ 0.65, night ≈ 0.14)
        const sunElev = Math.max(0, sunDir.y);
        const cloudAtten = 1.0 - weather.cloudCoverage * 0.35;
        const sceneLum = (0.12 + sunElev * 1.35 * cloudAtten) * (1.0 - night * 0.82) + night * 0.16;
        // EV retarget curve: slightly underexpose night (keeps shadows moody), gently pull back harsh noon glare
        const targetExp = Math.max(0.72, Math.min(1.55, (0.96 / Math.pow(Math.max(0.14, sceneLum), 0.34)) * (1.0 - opts.underwater * 0.08)));
        const adaptRate = Math.min(1.0, dt * (targetExp > smoothedEv ? 1.8 : 3.2));
        smoothedEv += (targetExp - smoothedEv) * adaptRate;
        sys.autoExposure = smoothedEv * opts.manualExposure;
      } else {
        smoothedEv = 1.0;
        sys.autoExposure = opts.manualExposure;
      }
    },
    *prepare({ sunDir, rayleighSpace, rain, snow, aerosol }) {
      const haze = hazeOf(rain, snow, aerosol), sun = sunDir.clone();
      for (let j = 0; j < TRANS_H; j += TRANS_ROWS) {
        bakeTransmittance(rayleighSpace, haze, j, Math.min(TRANS_H, j + TRANS_ROWS));
        yield 'the sky: its air';
      }
      for (let j = 0; j < SKY_H; j += SKY_ROWS) {
        bakeSkyView(sun, rayleighSpace, haze, j, Math.min(SKY_H, j + SKY_ROWS));
        yield 'the sky: its colours';
      }
      lastSpace = rayleighSpace;
      lastMieScale = transMie = haze;
      lastSunY = sun.y;
      lastSunAz = Math.atan2(sun.z, sun.x);
    },
    dispose() {
      disposed = true;
      pendingJob = null;
      skyGeo.dispose();
      skyMat.dispose();
      nightSky.stars.removeFromParent();
      nightSky.planets.removeFromParent();
      nightSky.comets.removeFromParent();
      nightSky.meteors.removeFromParent();
      nightSky.dispose();
      skyViewTex.dispose();
    },
  };

  return sys;
}
