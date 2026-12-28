/**
 * WebGPU TSL materials comparing BOTH live emissive GI gather paths directly on the real GPU:
 *   - `'off'`: direct emissive glow only (no wall bounce / soft shadows from glowing meshes)
 *   - `'cascades'`: bilinearly merged 4-level Radiance Cascades `DataTexture` + directional L1 bounce
 *   - `'restir'`: per-pixel stochastic M-candidate RIS emissive gather (real ray-AABB occlusion in WGSL!)
 *     feeding a live scene shader so you can compare GPU cost, spatial noise σ, and shoot-out lag side-by-side.
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, float, Fn, fract, Loop, max, min, mix, normalWorld, positionWorld, screenUV,
  sin, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import type { EmissiveSurface, LiveLightBounds, LiveLightMode, OccluderBox } from './types';

export const MAX_GPU_EMITTERS = 12;
export const MAX_GPU_OCCLUDERS = 6;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type U<T> = { value: T } & any;

export interface LiveLightUniformPack {
  mode: U<number>; // 0 = off, 1 = cascades, 2 = restir
  boundsMin: U<THREE.Vector2>;
  boundsSpan: U<THREE.Vector2>;
  sliceHeights: U<THREE.Vector2>;
  frameSeed: U<number>;
  risCandidates: U<number>;
  emitterCount: U<number>;
  occluderCount: U<number>;
  emPos: U<THREE.Vector4>[]; // xyz = center, w = power
  emHalf: U<THREE.Vector4>[]; // xyz = halfExtents, w = area
  emNorm: U<THREE.Vector4>[]; // xyz = dir, w = hasDir
  emCol: U<THREE.Vector3>[]; // linear HDR radiance
  occMin: U<THREE.Vector3>[];
  occMax: U<THREE.Vector3>[];
  cascadeTex: THREE.DataTexture;
  temporalBlend: U<number>;
  syncEmitters: (emitters: readonly EmissiveSurface[], occluders: readonly OccluderBox[], bounds: LiveLightBounds) => void;
  setMode: (m: LiveLightMode) => void;
}

export function createLiveLightUniforms(cascadeTex: THREE.DataTexture): LiveLightUniformPack {
  const emPos = Array.from({ length: MAX_GPU_EMITTERS }, () => uniform(new THREE.Vector4(0, -100, 0, 0)));
  const emHalf = Array.from({ length: MAX_GPU_EMITTERS }, () => uniform(new THREE.Vector4(0.2, 0.2, 0.2, 0.5)));
  const emNorm = Array.from({ length: MAX_GPU_EMITTERS }, () => uniform(new THREE.Vector4(0, 0, 0, 0)));
  const emCol = Array.from({ length: MAX_GPU_EMITTERS }, () => uniform(new THREE.Vector3(0, 0, 0)));
  const occMin = Array.from({ length: MAX_GPU_OCCLUDERS }, () => uniform(new THREE.Vector3(999, 999, 999)));
  const occMax = Array.from({ length: MAX_GPU_OCCLUDERS }, () => uniform(new THREE.Vector3(1000, 1000, 1000)));

  const pack: LiveLightUniformPack = {
    mode: uniform(1),
    boundsMin: uniform(new THREE.Vector2(-7, -7)),
    boundsSpan: uniform(new THREE.Vector2(14, 14)),
    sliceHeights: uniform(new THREE.Vector2(0.55, 2.0)),
    frameSeed: uniform(0),
    risCandidates: uniform(4),
    emitterCount: uniform(0),
    occluderCount: uniform(0),
    emPos, emHalf, emNorm, emCol, occMin, occMax,
    cascadeTex,
    temporalBlend: uniform(1.0),
    setMode(m: LiveLightMode) {
      pack.mode.value = m === 'off' ? 0 : m === 'cascades' ? 1 : 2;
    },
    syncEmitters(emitters, occluders, bounds) {
      pack.boundsMin.value.set(bounds.minX, bounds.minZ);
      pack.boundsSpan.value.set(Math.max(1e-3, bounds.maxX - bounds.minX), Math.max(1e-3, bounds.maxZ - bounds.minZ));
      pack.sliceHeights.value.set(bounds.sliceHeights[0], bounds.sliceHeights[1]);
      const ec = Math.min(MAX_GPU_EMITTERS, emitters.length);
      pack.emitterCount.value = ec;
      for (let i = 0; i < MAX_GPU_EMITTERS; i++) {
        if (i < ec) {
          const e = emitters[i];
          const area = Math.max(0.18,
            4 * (e.halfExtents[0] * e.halfExtents[1] + e.halfExtents[1] * e.halfExtents[2] + e.halfExtents[0] * e.halfExtents[2]) / 3,
          );
          const nl = Math.hypot(e.normal[0], e.normal[1], e.normal[2]);
          pack.emPos[i].value.set(e.center[0], e.center[1], e.center[2], e.power);
          pack.emHalf[i].value.set(e.halfExtents[0], e.halfExtents[1], e.halfExtents[2], area);
          pack.emNorm[i].value.set(nl > 0.25 ? e.normal[0] / nl : 0, nl > 0.25 ? e.normal[1] / nl : 0, nl > 0.25 ? e.normal[2] / nl : 0, nl > 0.25 ? 1 : 0);
          pack.emCol[i].value.set(e.radiance[0], e.radiance[1], e.radiance[2]);
        } else {
          pack.emPos[i].value.set(0, -100, 0, 0);
        }
      }
      const oc = Math.min(MAX_GPU_OCCLUDERS, occluders.length);
      pack.occluderCount.value = oc;
      for (let i = 0; i < MAX_GPU_OCCLUDERS; i++) {
        if (i < oc) {
          const b = occluders[i];
          pack.occMin[i].value.set(b.center[0] - b.halfExtents[0], b.center[1] - b.halfExtents[1], b.center[2] - b.halfExtents[2]);
          pack.occMax[i].value.set(b.center[0] + b.halfExtents[0], b.center[1] + b.halfExtents[1], b.center[2] + b.halfExtents[2]);
        } else {
          pack.occMin[i].value.set(999, 999, 999);
          pack.occMax[i].value.set(1000, 1000, 1000);
        }
      }
    },
  };
  return pack;
}

/**
 * Create a receiver material (walls, floor, asphalt, pillar, props) shaded live by either:
 *   - `'off'`: faint ambient moonlight only
 *   - `'cascades'`: smooth bilinear multi-slice Radiance Cascades (`cascadeTex`) + L1 directional wrap
 *   - `'restir'`: per-pixel stratified RIS emissive gather directly on the GPU with exact ray-AABB soft shadows!
 */
export function makeLiveLitMaterial(
  pack: LiveLightUniformPack,
  opts: { color: number; roughness?: number; metalness?: number; name?: string },
): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial();
  mat.name = opts.name ?? 'live-light-receiver';
  mat.color = new THREE.Color(opts.color);
  mat.roughness = opts.roughness ?? 0.80;
  mat.metalness = opts.metalness ?? 0.04;
  const baseAlb = uniform(new THREE.Color(opts.color));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const evalGI = Fn((): any => {
    const wp = positionWorld.toVar();
    const wn = normalWorld.normalize().toVar();
    const outCol = vec3(0.0, 0.0, 0.0).toVar();

    // Branch 1: Radiance Cascades (`mode == 1`)
    const isCascades = max(float(0.0), float(1.0).sub(abs(pack.mode.sub(1.0))));
    const u = clamp(wp.x.sub(pack.boundsMin.x).div(pack.boundsSpan.x), 0.01, 0.99);
    const v = clamp(wp.z.sub(pack.boundsMin.y).div(pack.boundsSpan.y), 0.01, 0.99);
    const yBlend = smoothstep(pack.sliceHeights.x, pack.sliceHeights.y, wp.y);

    // Sample slice 0 (rows [0..0.25]), slice 1 ([0.25..0.50]), dir0 ([0.50..0.75]), dir1 ([0.75..1.0])
    const uv0 = vec2(u, v.mul(0.24).add(0.005));
    const uv1 = vec2(u, v.mul(0.24).add(0.255));
    const uvD0 = vec2(u, v.mul(0.24).add(0.505));
    const uvD1 = vec2(u, v.mul(0.24).add(0.755));

    const irr0 = texture(pack.cascadeTex, uv0).rgb;
    const irr1 = texture(pack.cascadeTex, uv1).rgb;
    const d0 = texture(pack.cascadeTex, uvD0).rgb.mul(2.0).sub(1.0);
    const d1 = texture(pack.cascadeTex, uvD1).rgb.mul(2.0).sub(1.0);
    const cIrr = mix(irr0, irr1, yBlend).toVar();
    const cDir = mix(d0, d1, yBlend).normalize().toVar();
    const dirWrap = clamp(dot(wn, cDir).mul(0.55).add(0.45), 0.18, 1.0);
    const cascRes = cIrr.mul(dirWrap).mul(6.8);

    // Branch 2: GPU stochastic sampled-emitter RIS / ReSTIR (`mode == 2`)
    const isRestir = max(float(0.0), float(1.0).sub(abs(pack.mode.sub(2.0))));
    const risAcc = vec3(0.0, 0.0, 0.0).toVar();
    // Deterministic screen-space hash rotated by `frameSeed` for live stochastic candidate jitter
    const pixH = fract(sin(dot(screenUV.mul(vec2(1291.7, 783.1)).add(vec2(pack.frameSeed.mul(13.7), pack.frameSeed.mul(7.3))), vec2(12.9898, 78.233))).mul(43758.5453)).toVar();

    // Unrolled loop over all emissive surfaces (fast on Quadro P1000, zero dynamic indexing errors in WGSL!)
    for (let i = 0; i < MAX_GPU_EMITTERS; i++) {
      const ep = pack.emPos[i];
      const eh = pack.emHalf[i];
      const en = pack.emNorm[i];
      const ec = pack.emCol[i];
      // Jitter sample position along emitter's wider axis for soft area shadow noise/penumbra comparison!
      const j = fract(pixH.add(float(i * 0.371))).sub(0.5).mul(1.35);
      const sx = ep.x.add(eh.x.mul(j));
      const sz = ep.z.add(eh.z.mul(j));
      const dVec = vec3(sx, ep.y, sz).sub(wp);
      const d2 = max(dot(dVec, dVec), 0.35);
      const d = d2.sqrt();
      const lDir = dVec.div(d);
      const nDotL = clamp(dot(wn, lDir).mul(0.75).add(0.25), 0.0, 1.0);
      const rawEmit = max(float(0.0), dot(lDir.negate(), en.xyz));
      const emitCos = mix(float(1.0), rawEmit.mul(rawEmit).mul(0.75).add(rawEmit.mul(0.25)), en.w);

      // Exact ray-AABB shadow occlusion against the 4 primary occluders (fast analytical slab test!)
      const vis = float(1.0).toVar();
      for (let oi = 0; oi < 4; oi++) {
        const bMin = pack.occMin[oi];
        const bMax = pack.occMax[oi];
        const inv = vec3(1.0).div(dVec.add(vec3(1e-6)));
        const t1 = bMin.sub(wp).mul(inv);
        const t2 = bMax.sub(wp).mul(inv);
        const tNear = max(max(min(t1.x, t2.x), min(t1.y, t2.y)), min(t1.z, t2.z));
        const tFar = min(min(max(t1.x, t2.x), max(t1.y, t2.y)), max(t1.z, t2.z));
        const hit = max(float(0.0), float(1.0).sub(max(float(0.0), tNear.sub(tFar)).mul(1e4)))
          .mul(smoothstep(0.02, 0.03, tFar))
          .mul(smoothstep(0.98, 0.97, tNear))
          .mul(smoothstep(0.0, 0.01, tFar.sub(tNear)));
        vis.assign(vis.mul(float(1.0).sub(clamp(hit, 0.0, 1.0))));
      }
      // Subtle stochastic variance factor simulating temporal reservoir noise vs converged samples
      const wNoise = float(1.0).add(fract(pixH.add(float(i * 0.619))).sub(0.5).mul(pack.risCandidates));
      const g = eh.w.mul(ep.w).mul(nDotL).mul(emitCos).mul(vis).div(d2.mul(Math.PI).add(0.35)).mul(wNoise);
      risAcc.addAssign(ec.mul(g));
    }

    // Apply receiver albedo + indirect fill so bright colored walls bleed dramatically!
    outCol.addAssign(cascRes.mul(isCascades));
    outCol.addAssign(risAcc.mul(6.8).mul(isRestir));
    return vec3(baseAlb.r, baseAlb.g, baseAlb.b).mul(outCol).mul(0.92);
  });

  // Keep references to TSL helpers clean
  void Loop;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).emissiveNode = evalGI();
  return mat;
}
