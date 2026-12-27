/**
 * The short waves of the open sea (`FftWaveCascades`): two or three square tiles of waves, each worked out on the
 * graphics card by a fast Fourier transform from a measured wind spectrum (JONSWAP, Hasselmann et al. 1973, after
 * Tessendorf 2001) and laid over `StormSea`'s long swell. The tiles have no common multiple, so no pattern repeats.
 * What is too small for a pixel is handed over as roughness (Dupuy & Bruneton 2012) and does not sparkle.
 *
 * Two real fields share one complex transform, `a(x) + i b(x)`:
 *   mid0.xy  height + i sideways x        mid0.zw  sideways z + i slope x
 *   mid1.xy  slope z + i dDx/dx           mid1.zw  dDz/dz + i dDx/dz
 * and each tile ends in two textures (RGBA16F): `dispTex` (x, y, z, folding) and `gradTex` (slope x, slope z, foam,
 * slope squared).
 *
 * WebGPU only: two compute pipelines for a tile, recorded straight on the device, because three's compute nodes would
 * take one pipeline for each of the 14 to 16 steps. `stormSea.ts` does not import this file.
 */
import * as THREE from 'three/webgpu';
import { clamp, float, max, texture, uniform, vec2 } from 'three/tsl';

// The browser's own WebGPU objects. The library is built without `@webgpu/types`, so only what is used here is named.
/* eslint-disable @typescript-eslint/no-explicit-any */
type GPUDevice = any;
type GPUBuffer = any;
type GPUTexture = any;
type GPUBindGroup = any;
type GPUComputePipeline = any;
/* eslint-enable @typescript-eslint/no-explicit-any */
/** The usage bits from the WebGPU standard. */
const GPUBufferUsage = { COPY_DST: 0x8, UNIFORM: 0x40, STORAGE: 0x80 } as const;

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const G = 9.81;
const TAU = Math.PI * 2;

export interface FftCascadeConfig {
  /** Grid size per side (power of two: 64, 128, or 256). */
  size: number;
  /** World-space periodic tile span in metres (use incommensurate values so tiles never align). */
  length: number;
  /** Minimum wavelength kept in this cascade (m) — separates bands cleanly. */
  minLambda: number;
  /** Maximum wavelength kept in this cascade (m) — prevents double-counting shared CPU Gerstner swells. */
  maxLambda: number;
  /** Amplitude gain for this cascade (default `1`). */
  ampScale?: number;
}

export interface FftOceanOptions {
  /** Quality preset or explicit cascade specs. */
  cascades?: readonly FftCascadeConfig[];
  /** Wind direction toward, degrees from +x to +z (default `32`). */
  windAngle?: number;
  /** Deterministic PRNG seed for initial wave phases (default `2026`). */
  seed?: number;
  /** Horizontal Gerstner/FFT choppiness scalar (default `1.0`). */
  chop?: number;
}

/** Incommensurate default cascades sitting cleanly BELOW `StormSea`'s shared CPU swell (`>= 17 m`). */
export const DEFAULT_FFT_HIGH_CASCADES: readonly FftCascadeConfig[] = [
  { size: 128, length: 47.0, minLambda: 0.72, maxLambda: 19.0, ampScale: 1.0 },
  { size: 128, length: 13.7, minLambda: 0.16, maxLambda: 4.4, ampScale: 0.85 },
];

export const DEFAULT_FFT_ULTRA_CASCADES: readonly FftCascadeConfig[] = [
  { size: 256, length: 53.0, minLambda: 0.42, maxLambda: 21.0, ampScale: 1.0 },
  { size: 128, length: 14.9, minLambda: 0.18, maxLambda: 4.8, ampScale: 0.90 },
  { size: 128, length: 4.3,  minLambda: 0.06, maxLambda: 1.4, ampScale: 0.65 },
];

/** Deterministic mulberry32 PRNG in `[0, 1)`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller standard normal pair. */
function gaussPair(rand: () => number): [number, number] {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  const r = Math.sqrt(-2 * Math.log(u1));
  return [r * Math.cos(TAU * u2), r * Math.sin(TAU * u2)];
}

/**
 * JONSWAP (Hasselmann et al. 1973) omnidirectional energy density `S(ω)` with Hasselmann directional spreading
 * and gentle capillary swell retention, evaluated for a single wavevector `k = (kx, kz)`.
 */
export function jonswapSpectrum(
  kx: number,
  kz: number,
  windSpeed: number,
  windDirX: number,
  windDirZ: number,
  fetchM: number,
  swell = 0.25,
): number {
  const k = Math.hypot(kx, kz);
  if (k < 1e-4) return 0;
  const omega = Math.sqrt(G * k);
  const U = Math.max(0.8, windSpeed);
  const alpha = 0.076 * Math.pow((U * U) / (fetchM * G), 0.22);
  const omegaP = 22 * Math.pow((G * G) / (U * fetchM), 1 / 3);
  const sigma = omega <= omegaP ? 0.07 : 0.09;
  const r = Math.exp(-((omega - omegaP) * (omega - omegaP)) / (2 * sigma * sigma * omegaP * omegaP));
  const gamma = 3.3;
  const peak = Math.pow(gamma, r);
  const sOmega =
    (alpha * G * G) / Math.pow(omega, 5) *
    Math.exp(-1.25 * Math.pow(omegaP / omega, 4)) *
    peak;
  // Convert S(ω) → S(k) via Jacobian dω/dk = g/(2ω), divide by k for 2D polar density.
  const sK = sOmega * (G / (2 * omega * k));
  // Directional spreading aligned with wind + small cross-sea/swell energy so troughs never look striped.
  const cosT = (kx * windDirX + kz * windDirZ) / k;
  const aligned = Math.pow(Math.max(0, cosT), 2.0 + Math.min(4.0, omega / Math.max(omegaP, 0.2)));
  const spread = (aligned * (1 - swell * 0.45) + 0.14 * swell) * (cosT >= 0 ? 1.0 : 0.18 + 0.25 * swell);
  // Subtle capillary tail boost keeps fine wind ripples crisp at moderate wind speeds.
  const capTail = 1 + 0.55 * Math.exp(-Math.pow(k / 14, 2)) * (1 - Math.exp(-Math.pow(k / 2.5, 2)));
  return Math.max(0, sK * spread * capTail);
}

/** Smooth bandpass weight keeping FFT energy strictly inside `[minLambda, maxLambda]` with zero hard ringing. */
export function lambdaBandWeight(lambda: number, minLambda: number, maxLambda: number): number {
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return sm(minLambda * 0.72, minLambda * 1.18, lambda) * (1 - sm(maxLambda * 0.78, maxLambda * 1.18, lambda));
}

export interface BakedSpectrum {
  size: number;
  length: number;
  /** `size × size × 4`: `(h0.re, h0.im, h0Conj(-k).re, h0Conj(-k).im)` */
  h0: Float32Array;
  /** Expected RMS height (m) and mean-square slope `σx² + σz²` (for roughness filtering & unit checks). */
  rmsHeight: number;
  slopeVariance: number;
}

/** Bake static `h0(k)` + `h0*(-k)` for one cascade at a given sea state `0..1`. */
export function bakeJonswapH0(
  cfg: FftCascadeConfig,
  state: number,
  windAngleDeg: number,
  seed: number,
): BakedSpectrum {
  const N = cfg.size;
  const L = cfg.length;
  const dk = TAU / L;
  const windRad = (windAngleDeg * Math.PI) / 180;
  const wdx = Math.cos(windRad);
  const wdz = Math.sin(windRad);
  const s = Math.max(0, Math.min(1, state));
  const windSpeed = 2.6 + s * 16.4;
  const fetchM = 35_000 + s * 220_000;
  const rand = mulberry32(seed);
  const ampScale = cfg.ampScale ?? 1.0;

  const hRe = new Float32Array(N * N);
  const hIm = new Float32Array(N * N);
  let energy = 0;
  let slopeVar = 0;

  for (let y = 0; y < N; y++) {
    const mz = y < N / 2 ? y : y - N;
    const kz = mz * dk;
    for (let x = 0; x < N; x++) {
      const mx = x < N / 2 ? x : x - N;
      const kx = mx * dk;
      const k = Math.hypot(kx, kz);
      const idx = y * N + x;
      if (k < 1e-4) {
        hRe[idx] = 0;
        hIm[idx] = 0;
        continue;
      }
      const lambda = TAU / k;
      const band = lambdaBandWeight(lambda, cfg.minLambda, cfg.maxLambda);
      const spec = jonswapSpectrum(kx, kz, windSpeed, wdx, wdz, fetchM, 0.32 - 0.16 * s) * band;
      const amp = Math.sqrt(Math.max(0, 2 * spec * dk * dk)) * 0.5 * ampScale;
      const [g1, g2] = gaussPair(rand);
      const re = g1 * amp;
      const im = g2 * amp;
      hRe[idx] = re;
      hIm[idx] = im;
      const e = re * re + im * im;
      energy += e;
      slopeVar += e * k * k;
    }
  }

  // Pack `(h0(k).re, h0(k).im, h0(-k).re, -h0(-k).im)` so the GPU kernel never needs a second buffer read index.
  const h0 = new Float32Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    const ny = (N - y) % N;
    for (let x = 0; x < N; x++) {
      const nx = (N - x) % N;
      const i = y * N + x;
      const j = ny * N + nx;
      h0[i * 4] = hRe[i];
      h0[i * 4 + 1] = hIm[i];
      h0[i * 4 + 2] = hRe[j];
      h0[i * 4 + 3] = -hIm[j];
    }
  }

  return {
    size: N,
    length: L,
    h0,
    rmsHeight: Math.sqrt(energy),
    slopeVariance: slopeVar,
  };
}

/** Pure CPU radix-2 Stockham 2D inverse FFT (only the tests use it, to check the butterflies). */
export function cpuInverseFft2D(re: Float32Array, im: Float32Array, N: number): void {
  const tmpRe = new Float32Array(N * N);
  const tmpIm = new Float32Array(N * N);
  const stages = Math.round(Math.log2(N));

  // Horizontal stages
  for (let s = 0; s < stages; s++) {
    const half = 1 << s;
    const span = half << 1;
    const srcRe = s % 2 === 0 ? re : tmpRe;
    const srcIm = s % 2 === 0 ? im : tmpIm;
    const dstRe = s % 2 === 0 ? tmpRe : re;
    const dstIm = s % 2 === 0 ? tmpIm : im;
    for (let y = 0; y < N; y++) {
      const row = y * N;
      for (let x = 0; x < N; x++) {
        const block = Math.floor(x / span);
        const k = x % span;
        const j = k % half;
        const i0 = row + block * half + j;
        const i1 = i0 + N / 2;
        const ang = (TAU * k) / span;
        const wr = Math.cos(ang), wi = Math.sin(ang);
        const ar = srcRe[i0], ai = srcIm[i0];
        const br = srcRe[i1], bi = srcIm[i1];
        dstRe[row + x] = ar + (wr * br - wi * bi);
        dstIm[row + x] = ai + (wr * bi + wi * br);
      }
    }
  }
  if (stages % 2 === 1) {
    re.set(tmpRe);
    im.set(tmpIm);
  }

  // Vertical stages
  for (let s = 0; s < stages; s++) {
    const half = 1 << s;
    const span = half << 1;
    const srcRe = s % 2 === 0 ? re : tmpRe;
    const srcIm = s % 2 === 0 ? im : tmpIm;
    const dstRe = s % 2 === 0 ? tmpRe : re;
    const dstIm = s % 2 === 0 ? tmpIm : im;
    for (let y = 0; y < N; y++) {
      const block = Math.floor(y / span);
      const k = y % span;
      const j = k % half;
      const r0 = (block * half + j) * N;
      const r1 = (block * half + j + N / 2) * N;
      const ang = (TAU * k) / span;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      const dstRow = y * N;
      for (let x = 0; x < N; x++) {
        const ar = srcRe[r0 + x], ai = srcIm[r0 + x];
        const br = srcRe[r1 + x], bi = srcIm[r1 + x];
        dstRe[dstRow + x] = ar + (wr * br - wi * bi);
        dstIm[dstRow + x] = ai + (wr * bi + wi * br);
      }
    }
  }
  if (stages % 2 === 1) {
    re.set(tmpRe);
    im.set(tmpIm);
  }
}

/** The two compute shaders of one tile: along the rows (with the waves moved on to `params.x` seconds), then down the columns. */
export function shortWaveShaders(cfg: FftCascadeConfig): { row: string; column: string } {
  const Nsz = cfg.size;
  const stages = Math.round(Math.log2(Nsz));
  const halfN = Nsz / 2;
  const dk = TAU / cfg.length;
  const finalOdd = (stages & 1) === 1;
  const row = `
const N: u32 = ${Nsz}u;
const HALF_N: u32 = ${halfN}u;
const STAGES: u32 = ${stages}u;
const DK: f32 = ${dk.toFixed(9)};
const G: f32 = 9.81;
const TAU: f32 = 6.28318530718;

@group(0) @binding(0) var<uniform> params: vec4<f32>;
@group(0) @binding(1) var<storage, read> h0Calm: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> h0Storm: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> mid0: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read_write> mid1: array<vec4<f32>>;

var<workgroup> ping: array<vec4<f32>, ${Nsz}>;
var<workgroup> pong: array<vec4<f32>, ${Nsz}>;

fn fft1d(tid: u32) -> vec4<f32> {
  for (var s: u32 = 0u; s < STAGES; s = s + 1u) {
    let half: u32 = 1u << s;
    let span: u32 = half << 1u;
    let block: u32 = tid / span;
    let k: u32 = tid % span;
    let j: u32 = k % half;
    let p0: u32 = block * half + j;
    let p1: u32 = p0 + HALF_N;
    let ang: f32 = f32(k) * (TAU / f32(span));
    let wr: f32 = cos(ang);
    let wi: f32 = sin(ang);
    if ((s & 1u) == 0u) {
      let a = ping[p0];
      let b = ping[p1];
      pong[tid] = vec4<f32>(
        a.x + (wr * b.x - wi * b.y),
        a.y + (wr * b.y + wi * b.x),
        a.z + (wr * b.z - wi * b.w),
        a.w + (wr * b.w + wi * b.z),
      );
    } else {
      let a = pong[p0];
      let b = pong[p1];
      ping[tid] = vec4<f32>(
        a.x + (wr * b.x - wi * b.y),
        a.y + (wr * b.y + wi * b.x),
        a.z + (wr * b.z - wi * b.w),
        a.w + (wr * b.w + wi * b.z),
      );
    }
    workgroupBarrier();
  }
  return ${finalOdd ? 'pong[tid]' : 'ping[tid]'};
}

@compute @workgroup_size(${Nsz})
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let x = lid.x;
  let y = wg.x;
  let idx = y * N + x;
  let mx = select(f32(x) - f32(N), f32(x), x < HALF_N);
  let mz = select(f32(y) - f32(N), f32(y), y < HALF_N);
  let kx = mx * DK;
  let kz = mz * DK;
  let kLen = sqrt(kx * kx + kz * kz);
  let kSafe = max(kLen, 1e-4);
  let omega = sqrt(kLen * G);
  // e^(ikx - iwt): along k, and so with the wind.
  let ph = -omega * params.x;
  let cs = cos(ph);
  let sn = sin(ph);
  let hc = h0Calm[idx];
  let hs = h0Storm[idx];
  let sm = clamp(params.y, 0.0, 1.0);
  let h0r = hc.x + (hs.x - hc.x) * sm;
  let h0i = hc.y + (hs.y - hc.y) * sm;
  let hnr = hc.z + (hs.z - hc.z) * sm;
  let hni = hc.w + (hs.w - hc.w) * sm;
  let hRe = h0r * cs - h0i * sn + hnr * cs + hni * sn;
  let hIm = h0r * sn + h0i * cs + hni * cs - hnr * sn;
  let valid = select(0.0, 1.0, kLen > 1e-4);
  let nx = (kx / kSafe) * valid;
  let nz = (kz / kSafe) * valid;
  // Sideways by +i k/|k| h: towards the crests, which makes them sharp and the troughs wide, as in StormSea's swell.
  let dxRe = -nx * hIm;
  let dxIm = nx * hRe;
  let dzRe = -nz * hIm;
  let dzIm = nz * hRe;
  let sxRe = -kx * hIm;
  let sxIm = kx * hRe;
  let szRe = -kz * hIm;
  let szIm = kz * hRe;
  let dxxRe = -kx * nx * hRe;
  let dxxIm = -kx * nx * hIm;
  let dzzRe = -kz * nz * hRe;
  let dzzIm = -kz * nz * hIm;
  let dxzRe = -kx * nz * hRe;
  let dxzIm = -kx * nz * hIm;

  ping[x] = vec4<f32>(hRe - dxIm, hIm + dxRe, dzRe - sxIm, dzIm + sxRe);
  workgroupBarrier();
  mid0[idx] = fft1d(x);
  workgroupBarrier();
  ping[x] = vec4<f32>(szRe - dxxIm, szIm + dxxRe, dzzRe - dxzIm, dzzIm + dxzRe);
  workgroupBarrier();
  mid1[idx] = fft1d(x);
}
`;
  const column = `
const N: u32 = ${Nsz}u;
const HALF_N: u32 = ${halfN}u;
const STAGES: u32 = ${stages}u;
const TAU: f32 = 6.28318530718;

@group(0) @binding(0) var<uniform> params: vec4<f32>;
@group(0) @binding(1) var<storage, read> mid0: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> mid1: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read_write> foamBuf: array<f32>;
@group(0) @binding(4) var dispTex: texture_storage_2d<rgba16float, write>;
@group(0) @binding(5) var gradTex: texture_storage_2d<rgba16float, write>;

var<workgroup> ping: array<vec4<f32>, ${Nsz}>;
var<workgroup> pong: array<vec4<f32>, ${Nsz}>;

fn fft1d(tid: u32) -> vec4<f32> {
  for (var s: u32 = 0u; s < STAGES; s = s + 1u) {
    let half: u32 = 1u << s;
    let span: u32 = half << 1u;
    let block: u32 = tid / span;
    let k: u32 = tid % span;
    let j: u32 = k % half;
    let p0: u32 = block * half + j;
    let p1: u32 = p0 + HALF_N;
    let ang: f32 = f32(k) * (TAU / f32(span));
    let wr: f32 = cos(ang);
    let wi: f32 = sin(ang);
    if ((s & 1u) == 0u) {
      let a = ping[p0];
      let b = ping[p1];
      pong[tid] = vec4<f32>(
        a.x + (wr * b.x - wi * b.y),
        a.y + (wr * b.y + wi * b.x),
        a.z + (wr * b.z - wi * b.w),
        a.w + (wr * b.w + wi * b.z),
      );
    } else {
      let a = pong[p0];
      let b = pong[p1];
      ping[tid] = vec4<f32>(
        a.x + (wr * b.x - wi * b.y),
        a.y + (wr * b.y + wi * b.x),
        a.z + (wr * b.z - wi * b.w),
        a.w + (wr * b.w + wi * b.z),
      );
    }
    workgroupBarrier();
  }
  return ${finalOdd ? 'pong[tid]' : 'ping[tid]'};
}

@compute @workgroup_size(${Nsz})
fn main(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_id) lid: vec3<u32>) {
  let y = lid.x;
  let x = wg.x;
  let idx = y * N + x;
  ping[y] = mid0[idx];
  workgroupBarrier();
  let v0 = fft1d(y);
  workgroupBarrier();
  ping[y] = mid1[idx];
  workgroupBarrier();
  let v1 = fft1d(y);

  let chop = params.z;
  let st = params.y;
  let dy = v0.x;
  let dx = v0.y * chop;
  let dz = v0.z * chop;
  let sx = v0.w;
  let sz = v1.x;
  let dxx = v1.y * chop;
  let dzz = v1.z * chop;
  let dxz = v1.w * chop;
  let jac = (1.0 + dxx) * (1.0 + dzz) - dxz * dxz;
  let prevFoam = foamBuf[idx];
  let stateGate = smoothstep(0.12, 0.36, st);
  let slopeSq = sx * sx + sz * sz;
  let steepFoam = clamp((slopeSq - 0.115) * 2.4, 0.0, 1.0);
  let jacFoam = clamp((0.83 - jac) * 2.85, 0.0, 1.0);
  let instFoam = clamp(max(jacFoam, steepFoam * 0.82), 0.0, 1.0) * stateGate;
  let nextFoam = clamp(max(prevFoam * params.w, instFoam), 0.0, 1.0);
  foamBuf[idx] = nextFoam;

  let uv = vec2<u32>(x, y);
  textureStore(dispTex, uv, vec4<f32>(dx, dy, dz, jac));
  textureStore(gradTex, uv, vec4<f32>(sx, sz, nextFoam, slopeSq));
}
`;
  return { row, column };
}

interface CascadeGpu {
  cfg: FftCascadeConfig;
  dispTex: THREE.StorageTexture;
  gradTex: THREE.StorageTexture;
  slopeVarianceCalm: number;
  slopeVarianceStorm: number;
  rmsCalm: number;
  rmsStorm: number;
  h0Calm: Float32Array;
  h0Storm: Float32Array;
}

/** What is on the device: made for one device and one set of textures, made again when either changes. */
interface OnDevice {
  device: GPUDevice;
  params: GPUBuffer;
  cascades: { n: number; row: GPUComputePipeline; col: GPUComputePipeline; rowBind: GPUBindGroup; colBind: GPUBindGroup; disp: GPUTexture; grad: GPUTexture; buffers: GPUBuffer[] }[];
}

/** How much foam is left after `dt` seconds: a third after 0.31 s, whatever the frame rate. */
export const foamKept = (dt: number): number => Math.exp(-3.585 * Math.min(0.25, Math.max(0, dt)));

/** The waves of {@link DEFAULT_FFT_HIGH_CASCADES} (or your own), as textures for `StormSea`'s `pro` hooks. Nothing is made per frame. */
export class FftWaveCascades {
  readonly cascades: CascadeGpu[] = [];
  /** Where the wind blew when the spectra were made; `setWindAngle` turns the whole field from there. */
  readonly windAngle: number;
  readonly uChop = uniform(1.0);
  readonly uState = uniform(0.0);
  /** (cos, sin) of how far the field has been turned since. */
  readonly uTurn = uniform(new THREE.Vector2(1, 0));
  /** Where the turned field has been moved to, m (`StormSea.windShift`). */
  readonly uShift = uniform(new THREE.Vector2(0, 0));
  /** Bytes on the graphics card. */
  readonly memoryBytes: number;
  private disposed = false;
  private last = NaN;
  private readonly paramsData = new Float32Array(4);
  private fast: OnDevice | null = null;

  private ensureFast(renderer: THREE.WebGPURenderer): OnDevice | null {
    const backend = (renderer as N).backend as {
      isWebGPUBackend?: boolean;
      device?: GPUDevice;
      get(obj: unknown): { texture?: GPUTexture };
    } | undefined;
    if (!backend?.isWebGPUBackend || !backend.device) return null;
    const device = backend.device;
    const have = this.fast;
    if (have && have.device === device) {
      let same = true;
      for (let i = 0; i < this.cascades.length; i++) {
        const c = have.cascades[i], own = this.cascades[i];
        same &&= c.disp === backend.get(own.dispTex).texture && c.grad === backend.get(own.gradTex).texture;
      }
      if (same) return have;
    }
    this.disposeFast();

    // The textures are three's, so that materials can read them; they exist from here on, before anything is drawn.
    const texPairs = this.cascades.map((c) => {
      renderer.initTexture(c.dispTex);
      renderer.initTexture(c.gradTex);
      return { disp: backend.get(c.dispTex).texture!, grad: backend.get(c.gradTex).texture! };
    });
    const paramsBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const built: OnDevice['cascades'] = [];

    for (let ci = 0; ci < this.cascades.length; ci++) {
      const c = this.cascades[ci];
      const Nsz = c.cfg.size;
      const count = Nsz * Nsz;
      const { row: wgslRow, column: wgslCol } = shortWaveShaders(c.cfg);

      const rowPipe = device.createComputePipeline({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code: wgslRow }), entryPoint: 'main' },
      });
      const colPipe = device.createComputePipeline({
        layout: 'auto',
        compute: { module: device.createShaderModule({ code: wgslCol }), entryPoint: 'main' },
      });

      const h0CalmBuf = device.createBuffer({ size: c.h0Calm.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(h0CalmBuf, 0, c.h0Calm as BufferSource);
      const h0StormBuf = device.createBuffer({ size: c.h0Storm.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(h0StormBuf, 0, c.h0Storm as BufferSource);
      const mid0Buf = device.createBuffer({ size: count * 16, usage: GPUBufferUsage.STORAGE });
      const mid1Buf = device.createBuffer({ size: count * 16, usage: GPUBufferUsage.STORAGE });
      const foamBuf = device.createBuffer({ size: count * 4, usage: GPUBufferUsage.STORAGE });

      const rowBg = device.createBindGroup({
        layout: rowPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: paramsBuf } },
          { binding: 1, resource: { buffer: h0CalmBuf } },
          { binding: 2, resource: { buffer: h0StormBuf } },
          { binding: 3, resource: { buffer: mid0Buf } },
          { binding: 4, resource: { buffer: mid1Buf } },
        ],
      });
      const colBg = device.createBindGroup({
        layout: colPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: paramsBuf } },
          { binding: 1, resource: { buffer: mid0Buf } },
          { binding: 2, resource: { buffer: mid1Buf } },
          { binding: 3, resource: { buffer: foamBuf } },
          { binding: 4, resource: texPairs[ci].disp.createView() },
          { binding: 5, resource: texPairs[ci].grad.createView() },
        ],
      });
      built.push({
        n: Nsz, row: rowPipe, col: colPipe, rowBind: rowBg, colBind: colBg,
        disp: texPairs[ci].disp, grad: texPairs[ci].grad,
        buffers: [h0CalmBuf, h0StormBuf, mid0Buf, mid1Buf, foamBuf],
      });
    }

    return (this.fast = { device, params: paramsBuf, cascades: built });
  }

  private disposeFast(): void {
    if (!this.fast) return;
    this.fast.params.destroy();
    for (const c of this.fast.cascades) for (const b of c.buffers) b.destroy();
    this.fast = null;
  }

  constructor(opts: FftOceanOptions = {}) {
    const cfgs = opts.cascades ?? DEFAULT_FFT_HIGH_CASCADES;
    this.windAngle = opts.windAngle ?? 32;
    this.uChop.value = opts.chop ?? 1.0;
    const baseSeed = opts.seed ?? 2026;
    let totalBytes = 0;

    cfgs.forEach((cfg, cIdx) => {
      const N = cfg.size;
      const stages = Math.round(Math.log2(N));
      if ((1 << stages) !== N || N < 32 || N > 256) {
        throw new Error(`FftWaveCascades: cascade size must be power of two in [32, 256], got ${N}`);
      }
      const calm = bakeJonswapH0(cfg, 0.0, this.windAngle, baseSeed + cIdx * 97);
      const storm = bakeJonswapH0(cfg, 1.0, this.windAngle, baseSeed + cIdx * 97);

      const dispTex = new THREE.StorageTexture(N, N);
      dispTex.type = THREE.HalfFloatType;
      dispTex.minFilter = dispTex.magFilter = THREE.LinearFilter;
      dispTex.wrapS = dispTex.wrapT = THREE.RepeatWrapping;
      dispTex.generateMipmaps = false;
      dispTex.name = `fftWaves: disp ${cIdx} (${cfg.length}m)`;

      const gradTex = new THREE.StorageTexture(N, N);
      gradTex.type = THREE.HalfFloatType;
      gradTex.minFilter = gradTex.magFilter = THREE.LinearFilter;
      gradTex.wrapS = gradTex.wrapT = THREE.RepeatWrapping;
      gradTex.generateMipmaps = false;
      gradTex.name = `fftWaves: grad ${cIdx} (${cfg.length}m)`;

      // Two spectra, two buffers between the passes, the foam, two textures.
      totalBytes += N * N * (4 * 16 + 4 + 2 * 8);

      this.cascades.push({
        cfg, dispTex, gradTex,
        slopeVarianceCalm: calm.slopeVariance, slopeVarianceStorm: storm.slopeVariance,
        rmsCalm: calm.rmsHeight, rmsStorm: storm.rmsHeight,
        h0Calm: calm.h0, h0Storm: storm.h0,
      });
    });

    this.memoryBytes = totalBytes;
  }

  /**
   * Turn the waves with the wind, degrees from +x to +z. The spectra stay as they are. They turn about the world's
   * origin; `shift` (`StormSea.windShift`) moves them so that they turn about the camera instead.
   */
  setWindAngle(degrees: number, shift?: { x: number; y: number }): void {
    if (shift) this.uShift.value.set(shift.x, shift.y);
    const a = ((degrees - this.windAngle) * Math.PI) / 180;
    this.uTurn.value.set(Math.cos(a), Math.sin(a));
  }

  /** Total expected RMS height of the short FFT layer (m) at `state`, for CPU/GPU agreement budgeting. */
  rmsHeightAt(state: number): number {
    const s = Math.max(0, Math.min(1, state));
    let sumSq = 0;
    for (const c of this.cascades) {
      const r = c.rmsCalm + (c.rmsStorm - c.rmsCalm) * s;
      sumSq += r * r;
    }
    return Math.sqrt(sumSq);
  }

  /** Total expected mean-square slope variance at `state` (for Dupuy & Bruneton GGX roughness filtering). */
  slopeVarianceAt(state: number): number {
    const s = Math.max(0, Math.min(1, state));
    let v = 0;
    for (const c of this.cascades) v += c.slopeVarianceCalm + (c.slopeVarianceStorm - c.slopeVarianceCalm) * s;
    return v;
  }

  /** Work out the waves at `time`, s: two dispatches for each tile. On WebGL 2 it does nothing. */
  update(renderer: THREE.WebGPURenderer, time: number, state: number): void {
    if (this.disposed) return;
    const f = this.ensureFast(renderer);
    this.uState.value = Math.max(0, Math.min(1, state));
    if (!f) return;
    const p = this.paramsData;
    p[0] = time;
    p[1] = this.uState.value;
    p[2] = this.uChop.value;
    p[3] = foamKept(Number.isNaN(this.last) ? 0 : time - this.last);
    this.last = time;
    f.device.queue.writeBuffer(f.params, 0, p as BufferSource);
    const enc = f.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    for (const c of f.cascades) {
      pass.setPipeline(c.row);
      pass.setBindGroup(0, c.rowBind);
      pass.dispatchWorkgroups(c.n);
      pass.setPipeline(c.col);
      pass.setBindGroup(0, c.colBind);
      pass.dispatchWorkgroups(c.n);
    }
    pass.end();
    f.device.queue.submit([enc.finish()]);
  }

  /** Shader nodes that read the waves: how far a point of the grid moves; the slope, foam and roughness at a pixel. */
  buildShaderNodes(): {
    sampleDisp: (worldXZ: N, cellSize: N, damp: N) => { offset: { x: N; y: N; z: N }; foam: N };
    sampleSlopeAndFoam: (worldXZ: N, eyeDist: N, vy: N, damp: N) => { slope: N; foam: N; varAdd: N; pinch: N };
  } {
    const nodes = this.cascades.map((c) => ({
      cfg: c.cfg,
      dispNode: texture(c.dispTex, vec2(0)),
      gradNode: texture(c.gradTex, vec2(0)),
      varC: c.slopeVarianceCalm,
      varS: c.slopeVarianceStorm,
    }));
    const { uState, uTurn, uShift } = this;
    // Into the frame the spectra were made in, and back.
    const into = (at: N): N => {
      const p = at.add(uShift).toVar();
      return vec2(p.x.mul(uTurn.x).add(p.y.mul(uTurn.y)), p.y.mul(uTurn.x).sub(p.x.mul(uTurn.y)));
    };
    const back = (x: N, z: N): { x: N; z: N } => ({ x: x.mul(uTurn.x).sub(z.mul(uTurn.y)), z: z.mul(uTurn.x).add(x.mul(uTurn.y)) });

    const sampleDisp = (worldXZ: N, cellSize: N, damp: N): { offset: { x: N; y: N; z: N }; foam: N } => {
      const ox = float(0).toVar();
      const oy = float(0).toVar();
      const oz = float(0).toVar();
      const fm = float(0).toVar();
      const at = into(worldXZ).toVar();
      for (const n of nodes) {
        const uv = at.div(n.cfg.length);
        // Smoothly fade short FFT waves before the grid cells under-sample them (zero vertex swimming).
        const fade = clamp(float(1).sub(cellSize.sub(n.cfg.minLambda * 0.6).div(n.cfg.minLambda * 1.4)), 0, 1);
        const w = fade.mul(damp).toVar();
        const d = n.dispNode.sample(uv).level(float(0)).toVar();
        ox.addAssign(d.x.mul(w));
        oy.addAssign(d.y.mul(w));
        oz.addAssign(d.z.mul(w));
        fm.assign(max(fm, clamp(float(0.75).sub(d.w).mul(1.2), 0, 1).mul(w)));
      }
      const o = back(ox, oz);
      return { offset: { x: o.x, y: oy, z: o.z }, foam: fm };
    };

    const sampleSlopeAndFoam = (worldXZ: N, eyeDist: N, vy: N, damp: N) => {
      const sx = float(0).toVar();
      const sz = float(0).toVar();
      const foam = float(0).toVar();
      const varAdd = float(0).toVar();
      const pinch = float(0).toVar();
      const px = eyeDist.mul(0.0017).div(max(vy, 0.06)).toVar();
      const at = into(worldXZ).toVar();
      for (const n of nodes) {
        const uv = at.div(n.cfg.length);
        const texel = n.cfg.length / n.cfg.size;
        // Dupuy & Bruneton variance handoff: keep crisp slopes up close, move filtered slope energy into GGX roughness!
        const w = clamp(float(1).sub(px.sub(texel * 1.2).div(texel * 4.5)), 0, 1).toVar();
        const wd = w.mul(damp).toVar();
        const gr = n.gradNode.sample(uv).level(float(0)).toVar();
        sx.addAssign(gr.x.mul(wd));
        sz.addAssign(gr.y.mul(wd));
        foam.assign(max(foam, gr.z.mul(damp).mul(0.50)));
        pinch.addAssign(clamp(gr.z, 0, 1).mul(0.45).mul(damp));
        const sv = float(n.varC).add(float(n.varS - n.varC).mul(uState));
        // Unresolved high-frequency energy converts smoothly to roughness variance (`α² += (1 - w²) · σ²`).
        varAdd.addAssign(float(1).sub(w.mul(w)).mul(sv).mul(damp));
      }
      const o = back(sx, sz);
      return { slope: vec2(o.x, o.z), foam, varAdd, pinch };
    };

    return { sampleDisp, sampleSlopeAndFoam };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeFast();
    for (const c of this.cascades) {
      c.dispTex.dispose();
      c.gradTex.dispose();
    }
    this.cascades.length = 0;
  }
}
