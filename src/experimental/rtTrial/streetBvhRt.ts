/**
 * Fresnel Engine — Experimental Half-Res Dual-BVH Reflection Ray Tracer (`src/experimental/rtTrial/streetBvhRt.ts`).
 *
 * Job 97 (Step 1: Render Lab trial only, WebGPU Ultra only).
 * Reuses `src/webgpu/compute/bvhRt.ts` (`buildTriangleBvh`, `addBvhGeometry`) for two stackless preorder SAH BVHs:
 *   1. `staticBvh`  — buildings, neon signs, gantry arch, streetlamps, curbs (built once).
 *   2. `dynamicBvh` — coarse moving cars (renewed every frame into pre-allocated GPU buffers).
 *
 * One use only: fills reflections of off-screen / occluded objects where screen-space reflections (SSR) miss,
 * on wet streets and clearcoat car paint, at `<= 1 ray / pixel` at half resolution (`ceil(W/2) × ceil(H/2)`).
 * Deterministic specular rays (continuous world-space ripple normal on puddles, smooth car paint normal) give
 * zero Monte Carlo sparkle and zero temporal smearing while the camera moves.
 */
import * as THREE from 'three/webgpu';
import { buildTriangleBvh, type RawTri, type SceneBvhData } from '../../webgpu/compute/bvhRt';
import {
  GPUBufferUsage,
  GPUMapMode,
  GPUTextureUsage,
  type GPUBindGroup,
  type GPUBuffer,
  type GPUComputePipeline,
  type GPUDevice,
  type GPUSampler,
  type GPUTexture,
} from '../fireVolume/engine/gpuTypes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type GPUQuerySet = any;

export type RtTrialMode = 'painted' | 'ssr' | 'ssr+rt' | 'split';

export interface RtPassTimings {
  ssrMs: number;
  rtMs: number;
  totalRtPassMs: number;
  hasGpuTimestamps: boolean;
  staticBuildMs: number;
  dynamicRenewMs: number;
  staticTris: number;
  staticNodes: number;
  dynamicTris: number;
  dynamicNodes: number;
  raysPerFrame: number;
  halfWidth: number;
  halfHeight: number;
  memoryBytes: number;
  /** Fraction (0..1) of reflective pixels using RT fallback (estimated analytically via miss counter optional). */
}

interface BvhGpuBuffers {
  nodes: GPUBuffer; // 2 vec4/node: [min, max]
  tris: GPUBuffer;  // 4 vec4/tri:  [v0, e1, e2, col]
  nodesCpu: Float32Array;
  trisCpu: Float32Array;
  maxNodes: number;
  maxTris: number;
  bytes: number;
}

const WGSL_COMMON = /* wgsl */ `
struct Params {
  viewProj: mat4x4f,
  invViewProj: mat4x4f,
  camPos: vec4f,      // xyz = camera world pos, w = time (s)
  dims: vec4f,        // x = halfW, y = halfH, z = fullW, w = fullH
  flags: vec4f,       // x = staticNodes, y = dynamicNodes, z = rainWetness, w = mode (0=painted,1=ssr,2=ssr+rt)
  fogCol: vec4f,      // xyz = horizon/night sky, w = zenith factor
  sunDir: vec4f,      // xyz = light dir, w = ssrMaxSteps
};

fn traceStackless(
  ro: vec3f,
  rd: vec3f,
  tMaxInit: f32,
  nodeCount: u32,
  nodesBuf: ptr<storage, array<vec4f>, read>,
  trisBuf: ptr<storage, array<vec4f>, read>,
) -> vec4f {
  // Returns (hitR, hitG, hitB, hitT) — hitT < 0 means miss.
  if (nodeCount == 0u) {
    return vec4f(0.0, 0.0, 0.0, -1.0);
  }
  let invDx = 1.0 / select(1e-8, rd.x, abs(rd.x) > 1e-8);
  let invDy = 1.0 / select(1e-8, rd.y, abs(rd.y) > 1e-8);
  let invDz = 1.0 / select(1e-8, rd.z, abs(rd.z) > 1e-8);
  let invD = vec3f(invDx, invDy, invDz);

  var bestT = tMaxInit;
  var bestTri = -1;
  var i = 0u;
  var guard = 0u;
  loop {
    if (i >= nodeCount || guard > 512u) { break; }
    guard = guard + 1u;
    let ni = i * 2u;
    let nMin = (*nodesBuf)[ni];
    let nMax = (*nodesBuf)[ni + 1u];
    let t1 = (nMin.xyz - ro) * invD;
    let t2 = (nMax.xyz - ro) * invD;
    let lo = min(t1, t2);
    let hi = max(t1, t2);
    let tn = max(max(lo.x, lo.y), lo.z);
    let tf = min(min(hi.x, hi.y), hi.z);
    let start = i32(round(nMin.w));
    let hitBox = tf >= max(tn, 0.0) && tn < bestT;
    if (!hitBox) {
      i = select(u32(round(nMax.w)), i + 1u, start >= 0);
      continue;
    }
    if (start >= 0) {
      let cnt = u32(round(nMax.w));
      for (var k = 0u; k < cnt; k = k + 1u) {
        let idx = u32(start) + k;
        let ti = idx * 4u;
        let v0 = (*trisBuf)[ti].xyz;
        let e1 = (*trisBuf)[ti + 1u].xyz;
        let e2 = (*trisBuf)[ti + 2u].xyz;
        let pvec = cross(rd, e2);
        let det = dot(e1, pvec);
        if (abs(det) < 1e-7) { continue; }
        let invDet = 1.0 / det;
        let tvec = ro - v0;
        let u = dot(tvec, pvec) * invDet;
        if (u < 0.0 || u > 1.0) { continue; }
        let qvec = cross(tvec, e1);
        let v = dot(rd, qvec) * invDet;
        if (v < 0.0 || u + v > 1.0) { continue; }
        let t = dot(e2, qvec) * invDet;
        if (t > 0.02 && t < bestT) {
          bestT = t;
          bestTri = i32(idx);
        }
      }
    }
    i = i + 1u;
  }
  if (bestTri < 0) {
    return vec4f(0.0, 0.0, 0.0, -1.0);
  }
  let bi = u32(bestTri) * 4u;
  let e1 = (*trisBuf)[bi + 1u];
  let e2 = (*trisBuf)[bi + 2u];
  let col = (*trisBuf)[bi + 3u].xyz;
  let nrm = normalize(cross(e1.xyz, e2.xyz));
  let emit = e2.w;
  // Two-sided lighting against night street sky + cool fill + warm streetlamps (matches Lab scene palette).
  let nFace = select(-nrm, nrm, dot(nrm, -rd) > 0.0);
  let skyFill = 0.28 + 0.34 * (nFace.y * 0.5 + 0.5);
  let sideGlow = 0.16 * abs(nFace.x) + 0.10 * abs(nFace.z);
  let distFade = exp(-bestT * 0.011);
  let lit = col * (skyFill + sideGlow) + col * emit;
  return vec4f(lit * distFade, bestT);
}

fn skyColor(rd: vec3f) -> vec3f {
  let up = clamp(rd.y, 0.0, 1.0);
  let horiz = vec3f(0.11, 0.12, 0.24);
  let zen = vec3f(0.02, 0.03, 0.09);
  // Subtle warm-magenta city horizon glow matching night street mood
  let band = pow(max(1.0 - up, 0.0001), 5.0);
  return mix(zen, horiz, pow(max(1.0 - up, 0.0001), 1.8)) + vec3f(0.14, 0.05, 0.16) * band;
}

fn rippleNormal(baseN: vec3f, wp: vec3f, t: f32, wetness: f32) -> vec3f {
  if (baseN.y < 0.85 || wetness < 0.05) { return baseN; }
  // Smooth continuous rain ripples (deterministic — zero Monte Carlo sparkle in motion).
  let p = wp.xz;
  let w1 = sin(p.x * 3.7 + p.y * 1.9 + t * 2.1);
  let w2 = sin(p.x * -2.3 + p.y * 4.1 - t * 1.7);
  let rCell = fract(p * 0.42) - 0.5;
  let rDist = length(rCell);
  let ring = sin(rDist * 38.0 - t * 6.0) * exp(-rDist * 7.0) * 0.018 * wetness;
  let gx = (w1 * 0.008 + rCell.x * ring) * wetness;
  let gz = (w2 * 0.008 + rCell.y * ring) * wetness;
  return normalize(vec3f(baseN.x + gx, baseN.y, baseN.z + gz));
}
`;

// Pass 1: Screen-space reflection march against the actual rendered scene color + world-position/depth G-buffer.
const WGSL_SSR = WGSL_COMMON + /* wgsl */ `
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var gPos: texture_2d<f32>;     // rgb = world pos, a = linear distance (>0 = valid reflective)
@group(0) @binding(2) var gNorm: texture_2d<f32>;    // rgb = world normal, a = roughness (0..1)
@group(0) @binding(3) var sceneCol: texture_2d<f32>; // full-res scene color
@group(0) @binding(4) var sceneDepth: texture_2d<f32>; // half-res linear depth of all opaque geometry (0 = sky/far)
@group(0) @binding(5) var linSamp: sampler;
@group(0) @binding(6) var outSsr: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let w = u32(params.dims.x);
  let h = u32(params.dims.y);
  if (gid.x >= w || gid.y >= h) { return; }

  let pos = textureLoad(gPos, vec2i(gid.xy), 0);
  if (pos.w <= 0.0 || params.flags.w < 0.5) {
    textureStore(outSsr, vec2i(gid.xy), vec4f(0.0));
    return;
  }
  let nrmR = textureLoad(gNorm, vec2i(gid.xy), 0);
  let rough = clamp(nrmR.w, 0.0, 1.0);
  let baseN = normalize(nrmR.xyz);
  let wp = pos.xyz;
  let N = rippleNormal(baseN, wp, params.camPos.w, params.flags.z);
  let V = normalize(wp - params.camPos.xyz);
  let R = normalize(reflect(V, N));

  let steps = u32(max(8.0, params.sunDir.w));
  var stepLen = 0.55;
  var t = 0.25;
  var hit = vec4f(0.0);
  var found = 0.0;
  for (var s = 0u; s < 48u; s = s + 1u) {
    if (s >= steps) { break; }
    let p = wp + R * t;
    let clip = params.viewProj * vec4f(p, 1.0);
    if (clip.w <= 0.05) { break; }
    let ndc = clip.xyz / clip.w;
    let uv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.01 || uv.y > 0.99) { break; }
    let sx = i32(clamp(uv.x * params.dims.x, 0.0, params.dims.x - 1.0));
    let sy = i32(clamp(uv.y * params.dims.y, 0.0, params.dims.y - 1.0));
    let sceneD = textureLoad(sceneDepth, vec2i(sx, sy), 0).r;
    let rayD = length(p - params.camPos.xyz);
    if (sceneD > 0.1 && rayD > sceneD && (rayD - sceneD) < (1.2 + stepLen * 1.4)) {
      // Edge fade so off-screen exit never cuts hard
      let edgeX = min(uv.x, 1.0 - uv.x);
      let edgeY = min(uv.y, 1.0 - uv.y);
      let edgeFade = smoothstep(0.01, 0.11, min(edgeX, edgeY));
      // Smoothly attenuate by roughness (glossy puddles & paint sharp, rougher asphalt softer)
      let glossy = 1.0 - smoothstep(0.18, 0.72, rough);
      let col = textureSampleLevel(sceneCol, linSamp, uv, 0.0).rgb;
      hit = vec4f(col, edgeFade * glossy);
      found = edgeFade * glossy;
      break;
    }
    t = t + stepLen;
    stepLen = stepLen * 1.07;
  }
  textureStore(outSsr, vec2i(gid.xy), vec4f(hit.rgb, found));
}
`;

// Pass 2: Dual-BVH RT fallback — traces AT MOST 1 ray per half-res pixel ONLY where SSR missed or faded!
const WGSL_RT = WGSL_COMMON + /* wgsl */ `
@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var gPos: texture_2d<f32>;
@group(0) @binding(2) var gNorm: texture_2d<f32>;
@group(0) @binding(3) var ssrTex: texture_2d<f32>;
@group(0) @binding(4) var<storage, read> sNodes: array<vec4f>;
@group(0) @binding(5) var<storage, read> sTris: array<vec4f>;
@group(0) @binding(6) var<storage, read> dNodes: array<vec4f>;
@group(0) @binding(7) var<storage, read> dTris: array<vec4f>;
@group(0) @binding(8) var outRefl: texture_storage_2d<rgba16float, write>;
@group(0) @binding(9) var outShadow: texture_storage_2d<rgba16float, write>;

// 4-tap stratified cone shadow toward sunDir for a crisp-near / soft-far ray-traced penumbra.
fn traceSoftShadow(wp: vec3f, N: vec3f, sunDir: vec3f) -> f32 {
  let L = normalize(sunDir);
  let ndl = dot(N, L);
  if (ndl <= 0.02) { return 0.0; }
  let up = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(L.y) > 0.9);
  let T = normalize(cross(up, L));
  let B = cross(L, T);
  let ro = wp + N * 0.06 + L * 0.04;
  let spread = 0.055; // ~3.1° soft cone half-angle
  let offsets = array<vec2f, 4>(
    vec2f(-0.37, -0.78),
    vec2f( 0.72, -0.29),
    vec2f(-0.68,  0.41),
    vec2f( 0.31,  0.82),
  );
  var lit = 0.0;
  for (var i = 0u; i < 4u; i = i + 1u) {
    let o = offsets[i] * spread;
    let rd = normalize(L + T * o.x + B * o.y);
    let sHit = traceStackless(ro, rd, 60.0, u32(params.flags.x), &sNodes, &sTris);
    if (sHit.w < 0.0) {
      let dHit = traceStackless(ro, rd, 60.0, u32(params.flags.y), &dNodes, &dTris);
      if (dHit.w < 0.0) {
        lit = lit + 1.0;
      }
    }
  }
  return lit * 0.25;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let w = u32(params.dims.x);
  let h = u32(params.dims.y);
  if (gid.x >= w || gid.y >= h) { return; }

  let pos = textureLoad(gPos, vec2i(gid.xy), 0);
  if (pos.w <= 0.0 || params.flags.w < 0.5) {
    textureStore(outRefl, vec2i(gid.xy), vec4f(0.0));
    textureStore(outShadow, vec2i(gid.xy), vec4f(1.0, 0.0, 0.0, 1.0));
    return;
  }
  let nrmR = textureLoad(gNorm, vec2i(gid.xy), 0);
  let rough = clamp(nrmR.w, 0.0, 1.0);
  let baseN = normalize(nrmR.xyz);
  let wp = pos.xyz;
  let ssr = textureLoad(ssrTex, vec2i(gid.xy), 0);
  if (params.flags.w < 1.5) {
    textureStore(outRefl, vec2i(gid.xy), ssr);
    textureStore(outShadow, vec2i(gid.xy), vec4f(1.0, 0.0, 0.0, 1.0));
    return;
  }
  let vis = traceSoftShadow(wp, baseN, params.sunDir.xyz);
  textureStore(outShadow, vec2i(gid.xy), vec4f(vis, vis, vis, 1.0));

  if (ssr.a >= 0.96) {
    textureStore(outRefl, vec2i(gid.xy), ssr);
    return;
  }

  let N = rippleNormal(baseN, wp, params.camPos.w, params.flags.z);
  let V = normalize(wp - params.camPos.xyz);
  let R = normalize(reflect(V, N));
  let ro = wp + N * 0.04;

  let sHit = traceStackless(ro, R, 110.0, u32(params.flags.x), &sNodes, &sTris);
  let dMax = select(110.0, sHit.w, sHit.w > 0.0);
  let dHit = traceStackless(ro, R, dMax, u32(params.flags.y), &dNodes, &dTris);

  var rtCol = skyColor(R);
  if (dHit.w > 0.0) {
    rtCol = dHit.rgb;
  } else if (sHit.w > 0.0) {
    rtCol = sHit.rgb;
  }
  let glossy = 1.0 - smoothstep(0.18, 0.72, rough);
  let outRgb = mix(ssr.rgb, rtCol, 1.0 - ssr.a);
  let outAlpha = max(ssr.a, glossy);
  textureStore(outRefl, vec2i(gid.xy), vec4f(outRgb, outAlpha));
}
`;

/**
 * Dual-BVH half-resolution reflection pipeline for Render Lab (`WebGPU`, `Ultra` only).
 * Reuses `buildTriangleBvh` directly and keeps all GPU buffers pre-allocated across frames.
 */
export class StreetBvhRt {
  private readonly device: GPUDevice;
  private readonly paramBuf: GPUBuffer;
  private readonly paramData = new Float32Array(52);
  private readonly ssrPipe: GPUComputePipeline;
  private readonly rtPipe: GPUComputePipeline;
  private readonly linSamp: GPUSampler;
  private readonly staticGpu: BvhGpuBuffers;
  private readonly dynamicGpu: BvhGpuBuffers;
  private readonly staticBvh: SceneBvhData;
  private lastDynamicBvh: SceneBvhData;
  private ssrTex: GPUTexture;
  private reflTex: GPUTexture;
  private shadowTex: GPUTexture;
  private reflWrapper: THREE.ExternalTexture;
  private shadowWrapper: THREE.ExternalTexture;
  private ssrBg: GPUBindGroup | null = null;
  private rtBg: GPUBindGroup | null = null;
  private cachedTexTuple: [GPUTexture, GPUTexture, GPUTexture, GPUTexture] | null = null;
  private halfW = 1;
  private halfH = 1;
  private querySet: GPUQuerySet | null = null;
  private queryResolve: GPUBuffer | null = null;
  private queryRead: GPUBuffer | null = null;
  private queryPending = false;
  private ssrMs = 0;
  private rtMs = 0;
  private disposed = false;

  private constructor(
    device: GPUDevice,
    staticBvh: SceneBvhData,
    maxDynNodes: number,
    maxDynTris: number,
    ssrPipe: GPUComputePipeline,
    rtPipe: GPUComputePipeline,
    halfW: number,
    halfH: number,
  ) {
    this.device = device;
    this.staticBvh = staticBvh;
    this.lastDynamicBvh = {
      nodeCount: 0, triCount: 0,
      nodeMin: new Float32Array(4), nodeMax: new Float32Array(4),
      triV0: new Float32Array(4), triE1: new Float32Array(4), triE2: new Float32Array(4), triCol: new Float32Array(4),
      buildMs: 0,
    };
    this.ssrPipe = ssrPipe;
    this.rtPipe = rtPipe;
    this.halfW = halfW;
    this.halfH = halfH;

    this.paramBuf = device.createBuffer({
      label: 'rtTrial-params',
      size: this.paramData.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.linSamp = device.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

    this.staticGpu = this.allocBvh(Math.max(1, staticBvh.nodeCount), Math.max(1, staticBvh.triCount), 'rtTrial-static');
    this.uploadBvh(this.staticGpu, staticBvh);
    this.dynamicGpu = this.allocBvh(maxDynNodes, maxDynTris, 'rtTrial-dynamic');

    this.ssrTex = this.makeHalfTex('rtTrial-ssr');
    this.reflTex = this.makeHalfTex('rtTrial-refl');
    this.shadowTex = this.makeHalfTex('rtTrial-shadow');
    this.reflWrapper = this.wrapExternal(this.reflTex);
    this.shadowWrapper = this.wrapExternal(this.shadowTex);

    if (device.features.has('timestamp-query')) {
      this.querySet = device.createQuerySet({ type: 'timestamp', count: 4 });
      this.queryResolve = device.createBuffer({ size: 32, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      this.queryRead = device.createBuffer({ size: 32, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    }
  }

  static async create(
    renderer: THREE.WebGPURenderer,
    staticTris: RawTri[],
    halfW: number,
    halfH: number,
    maxDynamicTris = 2048,
  ): Promise<StreetBvhRt | null> {
    const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: GPUDevice } | undefined;
    if (!backend?.isWebGPUBackend || !backend.device) return null;
    const device = backend.device;
    const staticBvh = buildTriangleBvh(staticTris);

    const ssrMod = device.createShaderModule({ label: 'rtTrial-ssr', code: WGSL_SSR });
    const rtMod = device.createShaderModule({ label: 'rtTrial-rt', code: WGSL_RT });
    const [ssrPipe, rtPipe] = await Promise.all([
      device.createComputePipelineAsync({ label: 'rtTrial-ssr', layout: 'auto', compute: { module: ssrMod, entryPoint: 'main' } }),
      device.createComputePipelineAsync({ label: 'rtTrial-rt', layout: 'auto', compute: { module: rtMod, entryPoint: 'main' } }),
    ]);
    return new StreetBvhRt(device, staticBvh, Math.max(256, maxDynamicTris * 2), Math.max(256, maxDynamicTris), ssrPipe, rtPipe, halfW, halfH);
  }

  private allocBvh(maxNodes: number, maxTris: number, label: string): BvhGpuBuffers {
    const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
    const nF = Math.max(1, maxNodes) * 8;
    const tF = Math.max(1, maxTris) * 16;
    return {
      nodes: this.device.createBuffer({ label: `${label}-nodes`, size: nF * 4, usage }),
      tris: this.device.createBuffer({ label: `${label}-tris`, size: tF * 4, usage }),
      nodesCpu: new Float32Array(nF),
      trisCpu: new Float32Array(tF),
      maxNodes,
      maxTris,
      bytes: (nF + tF) * 4,
    };
  }

  private uploadBvh(dst: BvhGpuBuffers, src: SceneBvhData): void {
    const n = Math.min(dst.maxNodes, src.nodeCount);
    const t = Math.min(dst.maxTris, src.triCount);
    if (n > 0) {
      const nc = dst.nodesCpu;
      for (let i = 0; i < n; i++) {
        const s = i * 4, d = i * 8;
        nc[d] = src.nodeMin[s]; nc[d + 1] = src.nodeMin[s + 1]; nc[d + 2] = src.nodeMin[s + 2]; nc[d + 3] = src.nodeMin[s + 3];
        nc[d + 4] = src.nodeMax[s]; nc[d + 5] = src.nodeMax[s + 1]; nc[d + 6] = src.nodeMax[s + 2]; nc[d + 7] = src.nodeMax[s + 3];
      }
      this.device.queue.writeBuffer(dst.nodes, 0, nc.buffer, 0, n * 32);
    }
    if (t > 0) {
      const tc = dst.trisCpu;
      for (let i = 0; i < t; i++) {
        const s = i * 4, d = i * 16;
        tc[d] = src.triV0[s]; tc[d + 1] = src.triV0[s + 1]; tc[d + 2] = src.triV0[s + 2]; tc[d + 3] = src.triV0[s + 3];
        tc[d + 4] = src.triE1[s]; tc[d + 5] = src.triE1[s + 1]; tc[d + 6] = src.triE1[s + 2]; tc[d + 7] = src.triE1[s + 3];
        tc[d + 8] = src.triE2[s]; tc[d + 9] = src.triE2[s + 1]; tc[d + 10] = src.triE2[s + 2]; tc[d + 11] = src.triE2[s + 3];
        tc[d + 12] = src.triCol[s]; tc[d + 13] = src.triCol[s + 1]; tc[d + 14] = src.triCol[s + 2]; tc[d + 15] = src.triCol[s + 3];
      }
      this.device.queue.writeBuffer(dst.tris, 0, tc.buffer, 0, t * 64);
    }
  }

  private makeHalfTex(label: string): GPUTexture {
    return this.device.createTexture({
      label,
      size: [this.halfW, this.halfH],
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
  }

  private wrapExternal(tex: GPUTexture): THREE.ExternalTexture {
    const w = new THREE.ExternalTexture(tex);
    Object.assign(w, {
      image: { width: this.halfW, height: this.halfH },
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    w.needsUpdate = true;
    return w;
  }

  get reflectionTexture(): THREE.ExternalTexture {
    return this.reflWrapper;
  }

  get shadowTexture(): THREE.ExternalTexture {
    return this.shadowWrapper;
  }

  resize(halfW: number, halfH: number): void {
    const nw = Math.max(1, halfW), nh = Math.max(1, halfH);
    if (nw === this.halfW && nh === this.halfH) return;
    this.halfW = nw;
    this.halfH = nh;
    this.ssrTex.destroy();
    this.reflTex.destroy();
    this.shadowTex.destroy();
    this.reflWrapper.dispose();
    this.shadowWrapper.dispose();
    this.ssrTex = this.makeHalfTex('rtTrial-ssr');
    this.reflTex = this.makeHalfTex('rtTrial-refl');
    this.shadowTex = this.makeHalfTex('rtTrial-shadow');
    this.reflWrapper = this.wrapExternal(this.reflTex);
    this.shadowWrapper = this.wrapExternal(this.shadowTex);
    this.ssrBg = null;
    this.rtBg = null;
    this.cachedTexTuple = null;
  }

  /** Rebuild the small dynamic BVH of moving cars and upload to pre-allocated GPU buffers. */
  updateDynamic(tris: RawTri[]): void {
    if (this.disposed) return;
    const bvh = tris.length > 0 ? buildTriangleBvh(tris) : {
      nodeCount: 0, triCount: 0,
      nodeMin: new Float32Array(0), nodeMax: new Float32Array(0),
      triV0: new Float32Array(0), triE1: new Float32Array(0), triE2: new Float32Array(0), triCol: new Float32Array(0),
      buildMs: 0,
    };
    this.lastDynamicBvh = bvh;
    if (bvh.nodeCount > 0 && bvh.triCount > 0) {
      this.uploadBvh(this.dynamicGpu, bvh);
    }
  }

  /** Dispatch SSR + RT fallback compute passes reading GPU textures extracted from Three.js render targets. */
  dispatch(
    renderer: THREE.WebGPURenderer,
    gPosTex: THREE.Texture,
    gNormTex: THREE.Texture,
    sceneColTex: THREE.Texture,
    sceneDepthTex: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    mode: RtTrialMode,
    timeSec: number,
    fullW: number,
    fullH: number,
    wetness = 0.9,
  ): void {
    if (this.disposed || mode === 'painted') return;
    const be = renderer.backend as unknown as { get(tex: THREE.Texture): { texture?: GPUTexture } };
    const tPos = be.get(gPosTex)?.texture;
    const tNorm = be.get(gNormTex)?.texture;
    const tCol = be.get(sceneColTex)?.texture;
    const tDepth = be.get(sceneDepthTex)?.texture;
    if (!tPos || !tNorm || !tCol || !tDepth) return;

    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const invVp = vp.clone().invert();
    const p = this.paramData;
    p.set(vp.elements, 0);
    p.set(invVp.elements, 16);
    p.set([camera.position.x, camera.position.y, camera.position.z, timeSec], 32);
    p.set([this.halfW, this.halfH, fullW, fullH], 36);
    p.set([this.staticBvh.nodeCount, this.lastDynamicBvh.nodeCount, wetness, mode === 'ssr' ? 1 : 2], 40);
    p.set([0.11, 0.12, 0.24, 1.0], 44);
    const sLen = Math.hypot(18, 22, 12);
    p.set([18 / sLen, 22 / sLen, 12 / sLen, 32.0], 48); // matched to directional sun shadow map + ssrMaxSteps = 32
    this.device.queue.writeBuffer(this.paramBuf, 0, p);

    const sameTex = this.cachedTexTuple &&
      this.cachedTexTuple[0] === tPos &&
      this.cachedTexTuple[1] === tNorm &&
      this.cachedTexTuple[2] === tCol &&
      this.cachedTexTuple[3] === tDepth;
    if (!sameTex || !this.ssrBg || !this.rtBg) {
      this.cachedTexTuple = [tPos, tNorm, tCol, tDepth];
      this.ssrBg = this.device.createBindGroup({
        layout: this.ssrPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.paramBuf } },
          { binding: 1, resource: tPos.createView() },
          { binding: 2, resource: tNorm.createView() },
          { binding: 3, resource: tCol.createView() },
          { binding: 4, resource: tDepth.createView() },
          { binding: 5, resource: this.linSamp },
          { binding: 6, resource: this.ssrTex.createView() },
        ],
      });
      this.rtBg = this.device.createBindGroup({
        layout: this.rtPipe.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.paramBuf } },
          { binding: 1, resource: tPos.createView() },
          { binding: 2, resource: tNorm.createView() },
          { binding: 3, resource: this.ssrTex.createView() },
          { binding: 4, resource: { buffer: this.staticGpu.nodes } },
          { binding: 5, resource: { buffer: this.staticGpu.tris } },
          { binding: 6, resource: { buffer: this.dynamicGpu.nodes } },
          { binding: 7, resource: { buffer: this.dynamicGpu.tris } },
          { binding: 8, resource: this.reflTex.createView() },
          { binding: 9, resource: this.shadowTex.createView() },
        ],
      });
    }

    const enc = this.device.createCommandEncoder({ label: 'rtTrial-dispatch' });
    const useTs = !!this.querySet && !this.queryPending;

    const pSsr = enc.beginComputePass({
      label: 'rtTrial-ssr',
      ...(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {}),
    });
    pSsr.setPipeline(this.ssrPipe);
    pSsr.setBindGroup(0, this.ssrBg);
    pSsr.dispatchWorkgroups(Math.ceil(this.halfW / 8), Math.ceil(this.halfH / 8));
    pSsr.end();

    const pRt = enc.beginComputePass({
      label: 'rtTrial-rt',
      ...(useTs ? { timestampWrites: { querySet: this.querySet!, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } } : {}),
    });
    pRt.setPipeline(this.rtPipe);
    pRt.setBindGroup(0, this.rtBg);
    pRt.dispatchWorkgroups(Math.ceil(this.halfW / 8), Math.ceil(this.halfH / 8));
    pRt.end();

    if (useTs) {
      enc.resolveQuerySet(this.querySet!, 0, 4, this.queryResolve!, 0);
      enc.copyBufferToBuffer(this.queryResolve!, 0, this.queryRead!, 0, 32);
      this.queryPending = true;
    }
    this.device.queue.submit([enc.finish()]);

    if (useTs) {
      this.queryRead!.mapAsync(GPUMapMode.READ).then(() => {
        if (this.disposed) return;
        const ts = new BigUint64Array(this.queryRead!.getMappedRange());
        const dSsr = Number(ts[1] - ts[0]) / 1e6;
        const dRt = Number(ts[3] - ts[2]) / 1e6;
        if (dSsr >= 0 && dSsr < 200) this.ssrMs = dSsr;
        if (dRt >= 0 && dRt < 200) this.rtMs = dRt;
        this.queryRead!.unmap();
        this.queryPending = false;
      }).catch(() => { this.queryPending = false; });
    }
  }

  stats(): RtPassTimings {
    const texBytes = this.halfW * this.halfH * 8 * 3; // ssrTex + reflTex + shadowTex rgba16float
    return {
      ssrMs: +this.ssrMs.toFixed(3),
      rtMs: +this.rtMs.toFixed(3),
      totalRtPassMs: +(this.ssrMs + this.rtMs).toFixed(3),
      hasGpuTimestamps: !!this.querySet,
      staticBuildMs: +this.staticBvh.buildMs.toFixed(2),
      dynamicRenewMs: +this.lastDynamicBvh.buildMs.toFixed(2),
      staticTris: this.staticBvh.triCount,
      staticNodes: this.staticBvh.nodeCount,
      dynamicTris: this.lastDynamicBvh.triCount,
      dynamicNodes: this.lastDynamicBvh.nodeCount,
      raysPerFrame: this.halfW * this.halfH,
      halfWidth: this.halfW,
      halfHeight: this.halfH,
      memoryBytes: this.staticGpu.bytes + this.dynamicGpu.bytes + texBytes + this.paramData.byteLength,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of [this.staticGpu, this.dynamicGpu]) {
      g.nodes.destroy();
      g.tris.destroy();
    }
    this.ssrTex.destroy();
    this.reflTex.destroy();
    this.shadowTex.destroy();
    this.reflWrapper.dispose();
    this.shadowWrapper.dispose();
    this.ssrBg = null;
    this.rtBg = null;
    this.cachedTexTuple = null;
    this.paramBuf.destroy();
    this.querySet?.destroy();
    this.queryResolve?.destroy();
    this.queryRead?.destroy();
  }
}
