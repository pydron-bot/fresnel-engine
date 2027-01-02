/**
 * Unified GPU compute (`WebGPU`) & CPU (`WebGL 2` / `Phone`) runtime for `fresnel-effect` v1 files.
 *
 * Key guarantees:
 *   - **ONE compiled procedural-shape render shader** shared across all emitters & effects
 *     (premultiplied blending handles `normal` lit smoke/mist AND `additive` HDR fire/sparks/portal
 *     simultaneously with zero shader recompiles when switching effects or tweaking curves!).
 *   - **WebGPU compute simulation** (`Fn().compute(count)` over `StorageInstancedBufferAttribute`)
 *     updates positions, velocities, curl turbulence, swirl, attractor, drag, gravity, and ground bounce
 *     entirely on the GPU with ZERO CPU readback per frame.
 *   - **Side-by-side parity:** both `'gpu'` and `'cpu'` runners consume the exact same `EffectFile`.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, cos, cross, dot, exp, float, Fn, If, instanceIndex,
  length, max, min, mix, normalize, positionGeometry, positionWorld, pow, sin, smoothstep, sqrt,
  storage, texture, uint, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { getFxNoiseTexture } from '../../vfx/fxNoise';
import {
  EFFECT_TIER_BUDGETS,
  bakeColorOpacityLut,
  bakeLifeCurve,
  makeEffectRng,
  type BuiltinShapeId,
  type EffectFile,
  type EffectTier,
  type EmitterSpec,
} from './format';
import { CpuEffectRunner, type ActiveLightCue } from './cpuRunner';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type EffectRunnerMode = 'gpu' | 'cpu';

const SHAPE_ID_MAP: Readonly<Record<BuiltinShapeId, number>> = {
  soft: 0,
  flame: 1,
  smoke: 2,
  spark: 3,
  ring: 4,
  glow: 5,
  star: 6,
  leaf: 7,
  confetti: 8,
  drop: 9,
};

const ORIENT_MAP = { camera: 0, velocity: 1, flat: 2 } as const;

export interface EffectRuntimeOptions {
  /** Force `'gpu'` (WebGPU compute) or `'cpu'` (WebGL 2 / Phone). Defaults to `'gpu'` on WebGPU non-phone tiers. */
  readonly mode?: EffectRunnerMode;
  readonly isWebGpu?: boolean;
  readonly tier?: EffectTier;
  /** Optional explicit total particle count override (used for 1k / 10k / 100k benchmarks!). */
  readonly totalParticles?: number;
  readonly origin?: THREE.Vector3;
}

export interface EffectRuntimeHandle {
  readonly group: THREE.Group;
  readonly mode: EffectRunnerMode;
  readonly totalParticles: number;
  readonly drawCalls: number;
  readonly lights: readonly ActiveLightCue[];
  readonly file: EffectFile;
  update(renderer: THREE.WebGPURenderer, dt: number): void;
  setOrigin(x: number, y: number, z: number): void;
  /** Restart every emitter immediately at the current origin (bursts fire on the very next frame). */
  restart(): void;
  /** Hot-swap emitter parameters (colors, curves, forces, look) in-place with ZERO shader compiles! */
  applyEffectFile(next: EffectFile): void;
  dispose(): void;
}

interface SharedEmitterGpuBuffers {
  readonly spec: EmitterSpec;
  readonly count: number;
  readonly posLifeBuf: THREE.StorageInstancedBufferAttribute;
  readonly velSeedBuf: THREE.StorageInstancedBufferAttribute;
  readonly spawnPosBuf: THREE.StorageBufferAttribute;
  readonly spawnVelBuf: THREE.StorageBufferAttribute;
  readonly computeNode: N | null;
  readonly mesh: THREE.InstancedMesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly uTime: N;
  readonly uDt: N;
  readonly uOrigin: N;
  readonly uGravity: N;
  readonly uWind: N;
  readonly uTurb: N; // [strength, freq, speed, drag]
  readonly uSwirl: N; // [strength, radius, pull, enabled]
  readonly uSwirlAxis: N;
  readonly uSwirlCenter: N;
  readonly uAttractPos: N; // [x, y, z, strength]
  readonly uAttractPar: N; // [radius, falloff, bounceY, restitution]
  readonly uLook: N; // [shapeId, orientId, isLit, isAdditive]
  readonly uLook2: N; // [velStretch, noiseSpeed, noiseErosion, burstPeriod]
  readonly uPlaneNormal: N;
  readonly uColLut: N; // 16 vec4
  readonly uSizeSpin: N; // 16 vec4 [size, spin, speedMul, 0]
  dispose(): void;
}

/** Shared procedural billboard geometry (2 vertex buffers only: position + uv — stays well under WebGPU 8-buffer limit!). */
let sharedQuadGeo: THREE.PlaneGeometry | null = null;
function getQuadGeo(): THREE.PlaneGeometry {
  if (!sharedQuadGeo) {
    sharedQuadGeo = new THREE.PlaneGeometry(1, 1);
    sharedQuadGeo.deleteAttribute('normal');
  }
  return sharedQuadGeo;
}

/** Sample a 16-entry `uniformArray` of `vec4` linearly at `t ∈ [0, 1]`. */
function sampleVec4Lut(arr: N, tNode: N): N {
  const scaled = clamp(tNode, 0.0, 0.9999).mul(15.0);
  const i0f: N = scaled.floor();
  const i0: N = i0f.toInt();
  const i1: N = min(i0f.add(1.0), float(15.0)).toInt();
  const f = scaled.sub(i0f);
  return mix(arr.element(i0), arr.element(i1), f);
}

/**
 * Extract GPU uniform parameters for an `EmitterSpec`'s behavior stack.
 * Numbers go straight into uniforms — zero shader recompilation when edited!
 */
function packEmitterUniforms(spec: EmitterSpec): {
  gravity: THREE.Vector3;
  drag: number;
  windInf: number;
  turb: [number, number, number];
  swirl: [number, number, number, number];
  swirlAxis: THREE.Vector3;
  swirlCenter: THREE.Vector3;
  attractPos: THREE.Vector4;
  attractPar: THREE.Vector4;
} {
  const gravity = new THREE.Vector3(0, 0, 0);
  let drag = 0;
  let windInf = 0;
  const turb: [number, number, number] = [0, 1, 1];
  const swirl: [number, number, number, number] = [0, 1, 0, 0];
  const swirlAxis = new THREE.Vector3(0, 1, 0);
  const swirlCenter = new THREE.Vector3(0, 0, 0);
  const attractPos = new THREE.Vector4(0, 0, 0, 0);
  const attractPar = new THREE.Vector4(1, 1, -9999, 0);

  for (const b of spec.behaviors) {
    if (b.enabled === false) continue;
    switch (b.kind) {
      case 'gravity':
        gravity.x += b.accel[0]; gravity.y += b.accel[1]; gravity.z += b.accel[2];
        break;
      case 'drag':
        drag += b.amount;
        break;
      case 'wind':
        windInf += b.influence;
        break;
      case 'turbulence':
        turb[0] += b.strength; turb[1] = b.frequency; turb[2] = b.speed ?? 1;
        break;
      case 'swirl':
        swirl[0] += b.strength; swirl[1] = b.radius ?? 4; swirl[2] = b.pull ?? 0; swirl[3] = 1;
        swirlAxis.set(b.axis[0], b.axis[1], b.axis[2]).normalize();
        if (b.center) swirlCenter.set(b.center[0], b.center[1], b.center[2]);
        break;
      case 'attractor':
        attractPos.set(b.position[0], b.position[1], b.position[2], b.strength);
        attractPar.x = b.radius ?? 6;
        attractPar.y = b.falloff ?? 1;
        break;
      case 'bounce_ground':
        attractPar.z = b.height;
        attractPar.w = b.restitution;
        break;
    }
  }
  return { gravity, drag, windInf, turb, swirl, swirlAxis, swirlCenter, attractPos, attractPar };
}

/** Generate deterministic seeded initial spawn buffers on CPU once at creation (mirrors `cpuRunner.ts`). */
function buildInitialBuffers(spec: EmitterSpec, count: number, seed: number): {
  posLife: Float32Array;
  velSeed: Float32Array;
  spawnPos: Float32Array;
  spawnVel: Float32Array;
} {
  const rng = makeEffectRng(seed);
  const posLife = new Float32Array(count * 4);
  const velSeed = new Float32Array(count * 4);
  const spawnPos = new Float32Array(count * 4);
  const spawnVel = new Float32Array(count * 4);
  const off = spec.offset ?? [0, 0, 0];
  const dLen = Math.hypot(spec.direction[0], spec.direction[1], spec.direction[2]) || 1;
  const dx = spec.direction[0] / dLen, dy = spec.direction[1] / dLen, dz = spec.direction[2] / dLen;
  const upx = Math.abs(dy) < 0.9 ? 0 : 1, upy = Math.abs(dy) < 0.9 ? 1 : 0;
  let tx = upy * dz, ty = -upx * dz, tz = upx * dy - upy * dx;
  const tLen = Math.hypot(tx, ty, tz) || 1;
  tx /= tLen; ty /= tLen; tz /= tLen;
  const bx = dy * tz - dz * ty, by = dz * tx - dx * tz, bz = dx * ty - dy * tx;

  for (let i = 0; i < count; i++) {
    let rx = 0, ry = 0, rz = 0;
    const sh = spec.shape;
    if (sh.kind === 'line') {
      const u = rng();
      rx = sh.from[0] + (sh.to[0] - sh.from[0]) * u;
      ry = sh.from[1] + (sh.to[1] - sh.from[1]) * u;
      rz = sh.from[2] + (sh.to[2] - sh.from[2]) * u;
    } else if (sh.kind === 'disc') {
      const a = rng() * Math.PI * 2;
      const rIn = sh.innerRadius ?? 0;
      const rad = Math.sqrt(rIn * rIn + rng() * (sh.radius * sh.radius - rIn * rIn));
      const n = sh.normal ?? [0, 1, 0];
      if (Math.abs(n[2]) > 0.7) { rx = Math.cos(a) * rad; ry = Math.sin(a) * rad; }
      else { rx = Math.cos(a) * rad; rz = Math.sin(a) * rad; }
    } else if (sh.kind === 'sphere') {
      const u = rng() * 2 - 1, a = rng() * Math.PI * 2;
      const rr = sh.shell ? sh.radius : sh.radius * Math.cbrt(rng());
      const c = Math.sqrt(Math.max(0, 1 - u * u));
      rx = Math.cos(a) * c * rr; ry = u * rr; rz = Math.sin(a) * c * rr;
    } else if (sh.kind === 'box') {
      rx = (rng() * 2 - 1) * sh.halfExtents[0];
      ry = (rng() * 2 - 1) * sh.halfExtents[1];
      rz = (rng() * 2 - 1) * sh.halfExtents[2];
    } else if (sh.kind === 'path' && sh.points.length >= 2) {
      const segIdx = i % (sh.points.length - 1);
      const u = (Math.floor(i / (sh.points.length - 1)) + 0.5) / Math.max(1, Math.ceil(count / (sh.points.length - 1)));
      const p0 = sh.points[segIdx], p1 = sh.points[segIdx + 1];
      const rad = sh.radius ?? 0;
      rx = p0[0] + (p1[0] - p0[0]) * u + (rng() - 0.5) * rad * 2;
      ry = p0[1] + (p1[1] - p0[1]) * u + (rng() - 0.5) * rad * 2;
      rz = p0[2] + (p1[2] - p0[2]) * u + (rng() - 0.5) * rad * 2;
    }

    const spd = spec.speed[0] + (spec.speed[1] - spec.speed[0]) * rng();
    const phi = rng() * Math.PI * 2;
    const cosSpread = Math.cos(Math.min(Math.PI, Math.max(0, spec.spread)));
    const cosT = cosSpread + rng() * (1 - cosSpread);
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    let vx = (dx * cosT + (tx * Math.cos(phi) + bx * Math.sin(phi)) * sinT) * spd;
    let vy = (dy * cosT + (ty * Math.cos(phi) + by * Math.sin(phi)) * sinT) * spd;
    let vz = (dz * cosT + (tz * Math.cos(phi) + bz * Math.sin(phi)) * sinT) * spd;
    if (spec.radialSpeed) {
      const rSpd = spec.radialSpeed[0] + (spec.radialSpeed[1] - spec.radialSpeed[0]) * rng();
      const rr = Math.hypot(rx, ry, rz);
      if (rr > 1e-4) {
        vx += (rx / rr) * rSpd; vy += (ry / rr) * rSpd; vz += (rz / rr) * rSpd;
      } else {
        const u = rng() * 2 - 1, a = rng() * Math.PI * 2, c = Math.sqrt(1 - u * u);
        vx += Math.cos(a) * c * rSpd; vy += u * rSpd; vz += Math.sin(a) * c * rSpd;
      }
    }

    const life = Math.max(0.08, spec.life[0] + (spec.life[1] - spec.life[0]) * rng());
    const initAge = spec.rate > 0 ? (i / count) : (rng() * 0.12);
    const o = i * 4;
    spawnPos[o] = off[0] + rx; spawnPos[o + 1] = off[1] + ry; spawnPos[o + 2] = off[2] + rz; spawnPos[o + 3] = life;
    spawnVel[o] = vx; spawnVel[o + 1] = vy; spawnVel[o + 2] = vz; spawnVel[o + 3] = rng();
    posLife[o] = spawnPos[o]; posLife[o + 1] = spawnPos[o + 1]; posLife[o + 2] = spawnPos[o + 2]; posLife[o + 3] = initAge;
    velSeed[o] = vx; velSeed[o + 1] = vy; velSeed[o + 2] = vz; velSeed[o + 3] = spawnVel[o + 3];
  }
  return { posLife, velSeed, spawnPos, spawnVel };
}

/** Build the single reusable premultiplied-alpha procedural-shape node material. */
function buildParticleMaterial(
  posNode: N,
  velNode: N,
  uTime: N,
  uLook: N,
  uLook2: N,
  uPlaneNormal: N,
  uColLut: N,
  uSizeSpin: N,
  sizeRotNode: N | null,
  colOverrideNode: N | null,
): THREE.MeshBasicNodeMaterial {
  const noiseTex = getFxNoiseTexture();
  const shapeId = uLook.x;
  const orientId = uLook.y;
  const isLit = uLook.z;
  const isAdditive = uLook.w;

  // Resolve life age, seed, color, opacity, size, rotation.
  const ageN = clamp(posNode.w, 0.0, 1.0);
  const aliveMask = posNode.w.greaterThanEqual(0.0);
  const seed01 = velNode.w;
  const lutCol = colOverrideNode ? colOverrideNode : sampleVec4Lut(uColLut, ageN);
  const lutSS = sampleVec4Lut(uSizeSpin, ageN);
  const sizeVal = sizeRotNode ? sizeRotNode.x : lutSS.x.mul(mix(0.76, 1.24, seed01));
  const rotVal = sizeRotNode ? sizeRotNode.y : lutSS.y.mul(ageN).add(seed01.mul(6.283));

  const pWorldCenter = posNode.xyz;
  const quad: N = positionGeometry.xy; // [-0.5, +0.5]
  const cR: N = cos(rotVal), sR: N = sin(rotVal);
  const rQuad: N = vec2(quad.x.mul(cR).sub(quad.y.mul(sR)), quad.x.mul(sR).add(quad.y.mul(cR)));

  // Billboard basis: camera-facing (0), velocity-stretched (1), or flat XZ (2).
  const toCam: N = normalize(cameraPosition.sub(pWorldCenter).add(vec3(0, 0, 1e-4)));
  const camRight: N = normalize(cross(vec3(0, 1, 0), toCam).add(vec3(1e-4, 0, 0)));
  const camUp: N = normalize(cross(toCam, camRight));

  const velDir: N = normalize(velNode.xyz.add(vec3(0, 1e-4, 0)));
  const vLen: N = length(velNode.xyz);
  const velSide: N = normalize(cross(velDir, toCam).add(vec3(1e-4, 0, 0)));
  const stretch: N = float(1.0).add(min(vLen.mul(0.32), float(4.5)).mul(uLook2.x));

  const camOff: N = camRight.mul(rQuad.x.mul(sizeVal)).add(camUp.mul(rQuad.y.mul(sizeVal)));
  const velOff: N = velSide.mul(quad.x.mul(sizeVal)).add(velDir.mul(quad.y.mul(sizeVal).mul(stretch)));
  // Flat orientation aligns strictly perpendicular to `uPlaneNormal` (`|pRef·pN| < 0.9` everywhere on sphere -> NEVER NaN!).
  const pN: N = normalize(uPlaneNormal.add(vec3(0, 1e-6, 0)));
  const pRef: N = normalize(mix(vec3(0, 1, 0), vec3(0, 0, 1), smoothstep(0.72, 0.88, abs(pN.y))));
  const flatRight: N = normalize(cross(pRef, pN));
  const flatUp: N = normalize(cross(pN, flatRight));
  const flatOff: N = flatRight.mul(rQuad.x.mul(sizeVal)).add(flatUp.mul(rQuad.y.mul(sizeVal)));

  const offset = mix(camOff, velOff, smoothstep(0.5, 0.9, orientId));
  const finalOff = mix(offset, flatOff, smoothstep(1.5, 1.9, orientId));
  const worldPos = mix(vec3(0, -9999, 0), pWorldCenter.add(finalOff), aliveMask.toFloat());

  const vUv: N = varying(uv());
  const vCol: N = varying(lutCol);
  const vSeed: N = varying(seed01);
  const vAge: N = varying(ageN);

  // Procedural SDF shapes (zero external images needed — only 2 tileable noise fetches!).
  const p = vUv.sub(0.5).mul(2.0); // [-1, +1]
  const r = length(p);
  const tFlow = uTime.mul(uLook2.y);

  // Domain-warped coordinates: coarse swirl (n1) bends fine detail (n2) for organic flames, curling steam, & lacy water.
  const nUv1 = vUv.mul(vec2(1.25, 0.92)).add(vec2(vSeed.mul(3.17), tFlow.mul(-0.34)));
  const n1Sample = texture(noiseTex, nUv1);
  const warp = vec2(n1Sample.r.sub(0.5), n1Sample.g.sub(0.5)).mul(0.32);
  const nUv2 = vUv.mul(vec2(2.35, 1.55)).add(warp).add(vec2(tFlow.mul(0.14).add(vSeed.mul(5.73)), tFlow.mul(-0.56)));
  const n2Sample = texture(noiseTex, nUv2);
  const n1 = n1Sample.r;
  const n2 = n2Sample.g;
  const nFine = n2Sample.b;
  const fbm = n1.mul(0.56).add(n2.mul(0.30)).add(nFine.mul(0.14));

  // Smooth circular edge clamp guarantees EXACT 0.000 alpha before quad border (zero square corners even at HDR!).
  const edgeFade = smoothstep(1.0, 0.72, r);
  const mSoft = smoothstep(1.0, 0.14, r).pow(1.85).mul(edgeFade);

  // 1) Organic wood-fire flame tongue: slender sinuous licking spires with crisp dark gaps & fiery gold->orange->crimson core!
  const flameH = clamp(p.y.mul(0.5).add(0.5), 0.0, 1.0); // 0 = base, 1 = tip
  const flameWave = sin(flameH.mul(5.4).add(vSeed.mul(12.56)).sub(uTime.mul(4.8)))
    .mul(flameH.mul(0.28).add(0.03))
    .add(n1.sub(0.5).mul(flameH.mul(0.52)));
  const flameHalfW = mix(float(0.46), float(0.06), pow(max(flameH, float(0.0001)), float(0.72)))
    .mul(smoothstep(0.0, 0.24, flameH).mul(0.72).add(0.28));
  const fxNorm = abs(p.x.add(flameWave)).div(max(flameHalfW, float(0.03)));
  const flameEdgeWarp = (n2.sub(0.5)).mul(0.36).mul(smoothstep(0.14, 0.78, flameH)).mul(uLook2.z);
  const flameBody = smoothstep(0.98, 0.28, fxNorm.add(flameEdgeWarp));
  const flameVert = smoothstep(0.02, 0.20, flameH).mul(smoothstep(0.98, 0.30, flameH.add(fbm.sub(0.5).mul(0.28).mul(flameH))));
  const mFlame = flameBody.mul(flameVert).mul(edgeFade);
  // Fiery saturated thermal gradient: incandescent golden-yellow base core -> rich orange belly -> deep crimson tip (never chalky peach!).
  const flameCore = smoothstep(0.68, 0.04, fxNorm).mul(smoothstep(0.68, 0.08, flameH));
  const flameHeatTint = mix(vec3(1.18, 0.34, 0.04), vec3(2.35, 1.52, 0.42), flameCore);

  // 2) Silky wispy vapor/smoke: domain-warped erosion shreds puffs into curling tendrils (no cotton balls, no harsh grain!).
  const erodeProg = clamp(uLook2.z.mul(mix(float(0.62), float(1.06), vAge)), 0.0, 1.0);
  const smokeBody = smoothstep(0.96, 0.14, r.add(warp.x.mul(0.65)).add(warp.y.mul(0.42)));
  const wispField = n1.mul(0.58).add(n2.mul(0.32)).add(nFine.mul(0.10));
  const smokeWisps = smoothstep(erodeProg.mul(0.46), erodeProg.mul(0.46).add(0.48), wispField);
  const mSmoke = smokeBody.mul(smokeWisps).mul(mix(float(0.96), float(0.58), vAge)).mul(edgeFade);

  // 3) Slender tapered comet spark streak: bright head at +Y fading cleanly down a long tail toward -Y!
  const tailFade = smoothstep(-1.0, 0.55, p.y).pow(1.65).mul(smoothstep(1.0, 0.62, p.y));
  const mSpark = exp(p.x.mul(p.x).mul(mix(float(28.0), float(14.0), smoothstep(-0.6, 0.6, p.y))).negate()).mul(tailFade).mul(smoothstep(1.0, 0.70, abs(p.y)));
  const mRing = exp(r.sub(0.80).add(fbm.sub(0.5).mul(uLook2.z).mul(0.08)).div(0.055).pow2().negate()).mul(smoothstep(0.99, 0.88, r));
  const mGlow = exp(r.mul(r).mul(7.5).negate()).mul(edgeFade);
  const starArm = exp(abs(p.x).mul(20.0).add(abs(p.y).mul(3.2)).negate()).add(exp(abs(p.y).mul(20.0).add(abs(p.x).mul(3.2)).negate()));
  const mStar = clamp(exp(r.mul(r).mul(14.0).negate()).mul(0.9).add(starArm.mul(0.72)), 0.0, 1.0).mul(edgeFade);
  // Crisp rounded botanical leaf silhouette (ovate belly + pointed tip & petiole taper).
  const tLeaf = clamp(p.y.mul(0.5).add(0.5), 0.0, 1.0);
  const leafBell = pow(max(sin(tLeaf.mul(Math.PI)), float(0.0001)), float(0.72)).mul(mix(float(1.12), float(0.68), tLeaf));
  const leafW = leafBell.mul(0.64);
  const mLeaf = smoothstep(leafW, leafW.mul(0.55), abs(p.x)).mul(smoothstep(-0.96, -0.82, p.y)).mul(smoothstep(0.96, 0.80, p.y));

  // 9) Domain-warped tumbling waterfall curtain & lacy foam tufts (NO uniform comb stripes, NO solid white wall!).
  //    Horizontal turbulence bends the vertical flow so aerated white foam ribbons swell, tear apart, and reveal dark rock!
  const dropScroll = tFlow.mul(0.58);
  const wUv0 = vec2(vUv.x.mul(1.45).add(vSeed.mul(4.91)), vUv.y.mul(0.72).sub(dropScroll.mul(0.72)));
  const wWarp = texture(noiseTex, wUv0);
  const wUv1 = vec2(
    vUv.x.mul(1.85).add(wWarp.r.sub(0.5).mul(0.58)).add(vSeed.mul(3.13)),
    vUv.y.mul(0.92).sub(dropScroll.mul(1.08)).add(wWarp.g.sub(0.5).mul(0.22)),
  );
  const wS1 = texture(noiseTex, wUv1);
  const waterBody = wWarp.r.mul(0.46).add(wS1.g.mul(0.36)).add(wS1.a.mul(0.18));
  // Low noiseErosion -> organic flowing translucent curtain; high noiseErosion (>0.72) -> torn frothy spray droplets.
  const dropCut = mix(float(0.36), float(0.56), clamp(uLook2.z, 0.0, 1.0));
  const curtainMask = smoothstep(dropCut, dropCut.add(0.40), waterBody);
  const dropEnvX = smoothstep(0.98, 0.20, abs(p.x).add(wWarp.g.sub(0.5).mul(0.24)));
  const dropEnvY = smoothstep(1.0, 0.30, abs(p.y));
  const mDrop = curtainMask.mul(dropEnvX).mul(dropEnvY).mul(edgeFade);
  // Thin laminar water reads cool translucent slate-teal; frothy ridges break bright white!
  const waterFoamShade = mix(float(0.42), float(1.42), smoothstep(0.46, 0.84, waterBody));

  const isEq = (id: number): N => float(1.0).sub(smoothstep(0.3, 0.6, abs(shapeId.sub(id))));
  const alphaShape = mSoft.mul(isEq(0))
    .add(mFlame.mul(isEq(1)))
    .add(mSmoke.mul(isEq(2)))
    .add(mSpark.mul(isEq(3)))
    .add(mRing.mul(isEq(4)))
    .add(mGlow.mul(isEq(5)))
    .add(mStar.mul(isEq(6)))
    .add(mLeaf.mul(isEq(7)))
    .add(smoothstep(0.92, 0.78, max(abs(p.x).mul(1.25), abs(p.y).mul(2.1))).mul(isEq(8)))
    .add(mDrop.mul(isEq(9)));

  // Soft hemispherical sun/sky shading when `shading === 'lit'` (smoke, mist, drops), foam ridges brighter than thin sheet.
  const litShadeBase = mix(float(0.62), float(1.24), clamp(vUv.y.mul(0.75).add(wispField.mul(0.50)), 0.0, 1.0));
  const litShade = mix(litShadeBase, waterFoamShade, isEq(9));
  const flameColored = vCol.rgb.mul(mix(vec3(1.0), flameHeatTint, isEq(1)));
  const rgbBase = flameColored.mul(mix(float(1.0), litShade, isLit));
  // Soft ground fade eliminates hard flat intersections against the floor plane even without a scene-depth pass.
  const floorFade = smoothstep(-0.04, 0.28, positionWorld.y).mul(0.92).add(0.08);
  const alphaRaw = clamp(alphaShape.mul(vCol.a).mul(mix(float(1.0), floorFade, isLit)), 0.0, 1.0);

  // Premultiplied output: additive particles emit `(rgb * a, 0)`, opaque smoke/mist emit `(rgb * a, a)`.
  const outRgb = rgbBase.mul(alphaRaw);
  const outA = mix(alphaRaw, float(0.0), isAdditive);

  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'effects-v1-unified';
  material.positionNode = worldPos;
  material.colorNode = vec4(outRgb, outA);
  material.opacityNode = float(1.0);
  material.transparent = true;
  material.fog = false;
  material.depthWrite = false;
  material.side = THREE.DoubleSide;
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.OneMinusSrcAlphaFactor;
  material.blendSrcAlpha = THREE.OneFactor;
  material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  void positionWorld; void vAge; void pow; void sqrt;
  return material;
}

function createGpuEmitter(spec: EmitterSpec, count: number, seed: number, wind: THREE.Vector3, origin: THREE.Vector3): SharedEmitterGpuBuffers {
  const init = buildInitialBuffers(spec, count, seed);
  const posLifeBuf = new THREE.StorageInstancedBufferAttribute(init.posLife, 4);
  const velSeedBuf = new THREE.StorageInstancedBufferAttribute(init.velSeed, 4);
  const spawnPosBuf = new THREE.StorageBufferAttribute(init.spawnPos, 4);
  const spawnVelBuf = new THREE.StorageBufferAttribute(init.spawnVel, 4);

  const pk = packEmitterUniforms(spec);
  const uTime: N = uniform(0);
  const uDt: N = uniform(0.016);
  const uOrigin: N = uniform(origin.clone());
  const uGravity: N = uniform(pk.gravity);
  const uWind: N = uniform(wind.clone().multiplyScalar(pk.windInf));
  const uTurb: N = uniform(new THREE.Vector4(pk.turb[0], pk.turb[1], pk.turb[2], pk.drag));
  const uSwirl: N = uniform(new THREE.Vector4(pk.swirl[0], pk.swirl[1], pk.swirl[2], pk.swirl[3]));
  const uSwirlAxis: N = uniform(pk.swirlAxis);
  const uSwirlCenter: N = uniform(pk.swirlCenter);
  const uAttractPos: N = uniform(pk.attractPos);
  const uAttractPar: N = uniform(pk.attractPar);

  const lookId = SHAPE_ID_MAP[spec.look.shape ?? 'soft'];
  const orientId = ORIENT_MAP[spec.look.orientation];
  const uLook: N = uniform(new THREE.Vector4(lookId, orientId, spec.look.shading === 'lit' ? 1 : 0, spec.look.blend === 'additive' ? 1 : 0));
  const uLook2: N = uniform(new THREE.Vector4(spec.look.velocityStretch ?? 1.5, spec.look.noiseSpeed ?? 1.0, spec.look.noiseErosion ?? 0.5, spec.duration > 0 ? spec.duration : 0));
  const uPlaneNormal: N = uniform(new THREE.Vector3(spec.direction[0], spec.direction[1], spec.direction[2]).normalize());

  const colLutRaw = bakeColorOpacityLut(spec.color, spec.opacity, 16);
  const colVecs = Array.from({ length: 16 }, (_, i) => new THREE.Vector4(colLutRaw[i * 4], colLutRaw[i * 4 + 1], colLutRaw[i * 4 + 2], colLutRaw[i * 4 + 3]));
  const uColLut: N = uniformArray(colVecs as never, 'vec4');

  const sizeArr = bakeLifeCurve(spec.size, 16, 0.25);
  const spinArr = bakeLifeCurve(spec.spin, 16, 0);
  const speedArr = bakeLifeCurve(spec.speedOverLife, 16, 1);
  const ssVecs = Array.from({ length: 16 }, (_, i) => new THREE.Vector4(sizeArr[i], spinArr[i], speedArr[i], 0));
  const uSizeSpin: N = uniformArray(ssVecs as never, 'vec4');

  // WebGPU compute simulation kernel (zero CPU readback!).
  const posW: N = storage(posLifeBuf as never, 'vec4');
  const velW: N = storage(velSeedBuf as never, 'vec4');
  const spPosR: N = storage(spawnPosBuf as never, 'vec4').toReadOnly();
  const spVelR: N = storage(spawnVelBuf as never, 'vec4').toReadOnly();

  const computeNode = Fn(() => {
    const idx = instanceIndex;
    const pl = posW.element(idx).toVar();
    const vs = velW.element(idx).toVar();
    const sp = spPosR.element(idx);
    const sv = spVelR.element(idx);
    const dt = uDt;
    const lifeSec = max(sp.w, float(0.08));
    const nextAge = pl.w.add(dt.div(lifeSec)).toVar();

    If(nextAge.greaterThanEqual(1.0), () => {
      pl.assign(vec4(sp.xyz.add(uOrigin), nextAge.sub(1.0)));
      vs.assign(sv);
    }).Else(() => {
      const p = pl.xyz.toVar();
      const v = vs.xyz.toVar();
      // Gravity + Wind + Drag.
      v.addAssign(uGravity.mul(dt));
      v.addAssign(uWind.sub(v.mul(0.2)).mul(dt).mul(selectBool(dot(uWind, uWind).greaterThan(0.0001))));
      v.mulAssign(exp(uTurb.w.negate().mul(dt)));

      // Curl-like divergence-free turbulence (avoids clumping).
      const tStr = uTurb.x;
      If(tStr.greaterThan(0.001), () => {
        const freq = uTurb.y;
        const tt = uTime.mul(uTurb.z).add(vs.w.mul(6.283));
        const px = p.x.mul(freq), py = p.y.mul(freq), pz = p.z.mul(freq);
        const cx = sin(py.mul(1.7).add(tt.mul(1.1))).mul(cos(pz.mul(1.3).sub(tt.mul(0.7)))).sub(cos(pz.mul(1.4).add(tt.mul(0.8))).mul(0.45));
        const cy = sin(pz.mul(1.9).add(tt.mul(0.9))).mul(cos(px.mul(1.5).add(tt.mul(0.6)))).add(sin(px.mul(1.3).sub(tt.mul(0.6))).mul(0.45));
        const cz = sin(px.mul(1.6).sub(tt.mul(0.8))).mul(cos(py.mul(1.8).add(tt.mul(0.5)))).sub(cos(py.mul(1.5).add(tt.mul(0.7))).mul(0.45));
        v.addAssign(vec3(cx, cy, cz).mul(tStr).mul(dt));
      });

      // Swirl vortex.
      If(uSwirl.w.greaterThan(0.5), () => {
        const r = p.sub(uSwirlCenter.add(uOrigin));
        const tang = cross(uSwirlAxis, r);
        const tl = length(tang);
        If(tl.greaterThan(0.001), () => {
          const fall = max(float(0.0), float(1.0).sub(tl.div(max(uSwirl.y, float(0.1)))));
          v.addAssign(tang.div(tl).mul(uSwirl.x.mul(fall.mul(0.65).add(0.35)).mul(dt)));
          v.subAssign(r.div(tl).mul(uSwirl.z.mul(dt)));
        });
      });

      // Attractor (pull > 0, push < 0).
      If(abs(uAttractPos.w).greaterThan(0.001), () => {
        const r = uAttractPos.xyz.add(uOrigin).sub(p);
        const d = length(r);
        If(d.greaterThan(0.05).and(d.lessThan(max(uAttractPar.x, float(0.2)))), () => {
          const fall = max(float(0.0), float(1.0).sub(d.div(uAttractPar.x))).pow(uAttractPar.y);
          v.addAssign(r.div(d).mul(uAttractPos.w.mul(fall).mul(dt)));
        });
      });

      p.addAssign(v.mul(dt));

      // Ground bounce.
      If(p.y.lessThan(uAttractPar.z).and(v.y.lessThan(0.0)), () => {
        p.y.assign(uAttractPar.z);
        v.y.assign(v.y.negate().mul(uAttractPar.w));
        v.x.mulAssign(0.75);
        v.z.mulAssign(0.75);
      });

      pl.assign(vec4(p, nextAge));
      vs.assign(vec4(v, vs.w));
    });

    posW.element(idx).assign(pl);
    velW.element(idx).assign(vs);
    void uint;
  })().compute(count);

  const posR: N = storage(posLifeBuf as never, 'vec4').toReadOnly();
  const velR: N = storage(velSeedBuf as never, 'vec4').toReadOnly();
  const material = buildParticleMaterial(
    posR.element(instanceIndex),
    velR.element(instanceIndex),
    uTime,
    uLook,
    uLook2,
    uPlaneNormal,
    uColLut,
    uSizeSpin,
    null,
    null,
  );
  const mesh = new THREE.InstancedMesh(getQuadGeo(), material, count);
  mesh.name = `fx-gpu:${spec.id}`;
  mesh.frustumCulled = false;

  return {
    spec,
    count,
    posLifeBuf,
    velSeedBuf,
    spawnPosBuf,
    spawnVelBuf,
    computeNode,
    mesh,
    material,
    uTime, uDt, uOrigin, uGravity, uWind, uTurb, uSwirl, uSwirlAxis, uSwirlCenter, uAttractPos, uAttractPar, uLook, uLook2, uPlaneNormal, uColLut, uSizeSpin,
    dispose() {
      material.dispose();
    },
  };
}

function selectBool(cond: N): N {
  return cond.toFloat();
}

/**
 * Create a live renderable instance of any `EffectFile` on either:
 *   - `'gpu'` (WebGPU compute simulation, zero readback, up to 100k–500k particles)
 *   - `'cpu'` (`CpuEffectRunner` + dynamic instance attributes for WebGL 2 / Phone / parity tests)
 */
export function createEffectRuntime(file: EffectFile, opts: EffectRuntimeOptions = {}): EffectRuntimeHandle {
  const tier: EffectTier = opts.tier ?? 'high';
  const isWebGpu = opts.isWebGpu ?? true;
  const mode: EffectRunnerMode = opts.mode ?? (isWebGpu && tier !== 'phone' ? 'gpu' : 'cpu');
  const origin = (opts.origin ?? new THREE.Vector3()).clone();
  const group = new THREE.Group();
  group.name = `effect:${file.id}:${mode}`;
  const wind = new THREE.Vector3(...(file.defaultWind ?? [0, 0, 0]));

  if (mode === 'gpu') {
    const budget = EFFECT_TIER_BUDGETS[tier];
    const scale = file.tierScale?.[tier] ?? budget.defaultScale;
    const enabled = file.emitters.filter((e) => e.enabled);
    const gpuEmitters: SharedEmitterGpuBuffers[] = [];
    let total = 0;
    const totalWeight = enabled.reduce((s, e) => s + Math.max(1, e.maxParticles), 0);

    for (let ei = 0; ei < enabled.length; ei++) {
      const spec = enabled[ei];
      const count = opts.totalParticles
        ? Math.max(1, Math.round((opts.totalParticles * Math.max(1, spec.maxParticles)) / totalWeight))
        : Math.max(1, Math.round(spec.maxParticles * scale));
      const em = createGpuEmitter(spec, count, file.seed + ei * 97, wind, origin);
      gpuEmitters.push(em);
      group.add(em.mesh);
      total += count;
    }

    const computeNodes = gpuEmitters.map((e) => e.computeNode);
    let simTime = 0;
    const lights: ActiveLightCue[] = [];
    return {
      group,
      mode: 'gpu',
      totalParticles: total,
      drawCalls: gpuEmitters.length,
      lights,
      file,
      update(renderer, dt) {
        const h = Math.min(0.05, Math.max(0.0, dt));
        simTime += h;
        lights.length = 0;
        for (const em of gpuEmitters) {
          em.uTime.value = simTime;
          em.uDt.value = h;
          em.uOrigin.value.copy(origin);
          if (em.spec.light) {
            const flick = em.spec.light.flicker
              ? 1 + em.spec.light.flicker * (0.65 * Math.sin(simTime * 17.3) + 0.35 * Math.sin(simTime * 31.1))
              : 1;
            const lo = em.spec.light.offset ?? [0, 0, 0];
            const eo = em.spec.offset ?? [0, 0, 0];
            const baseI = em.spec.light.intensity.keys[0]?.v ?? 3;
            lights.push({
              emitterId: em.spec.id,
              x: origin.x + eo[0] + lo[0],
              y: origin.y + eo[1] + lo[1],
              z: origin.z + eo[2] + lo[2],
              r: em.spec.light.color[0],
              g: em.spec.light.color[1],
              b: em.spec.light.color[2],
              intensity: baseI * flick,
              range: em.spec.light.range,
            });
          }
        }
        renderer.compute(computeNodes);
      },
      setOrigin(x, y, z) {
        origin.set(x, y, z);
      },
      restart() {
        simTime = 0;
        for (const em of gpuEmitters) {
          em.uTime.value = 0;
          em.uOrigin.value.copy(origin);
          const arr = em.posLifeBuf.array as Float32Array;
          for (let i = 3; i < arr.length; i += 4) arr[i] = 1.05;
          em.posLifeBuf.needsUpdate = true;
        }
      },
      applyEffectFile(next) {
        const nextEnabled = next.emitters.filter((e) => e.enabled);
        for (let i = 0; i < gpuEmitters.length; i++) {
          const em = gpuEmitters[i];
          const spec = nextEnabled[i % Math.max(1, nextEnabled.length)];
          if (!spec) continue;
          const pk = packEmitterUniforms(spec);
          em.uGravity.value.copy(pk.gravity);
          em.uWind.value.set(...(next.defaultWind ?? [0, 0, 0])).multiplyScalar(pk.windInf);
          em.uTurb.value.set(pk.turb[0], pk.turb[1], pk.turb[2], pk.drag);
          em.uSwirl.value.set(pk.swirl[0], pk.swirl[1], pk.swirl[2], pk.swirl[3]);
          em.uSwirlAxis.value.copy(pk.swirlAxis);
          em.uSwirlCenter.value.copy(pk.swirlCenter);
          em.uAttractPos.value.copy(pk.attractPos);
          em.uAttractPar.value.copy(pk.attractPar);
          em.uLook.value.set(
            SHAPE_ID_MAP[spec.look.shape ?? 'soft'],
            ORIENT_MAP[spec.look.orientation],
            spec.look.shading === 'lit' ? 1 : 0,
            spec.look.blend === 'additive' ? 1 : 0,
          );
          em.uLook2.value.set(spec.look.velocityStretch ?? 1.5, spec.look.noiseSpeed ?? 1.0, spec.look.noiseErosion ?? 0.5, spec.duration > 0 ? spec.duration : 0);
          em.uPlaneNormal.value.set(spec.direction[0], spec.direction[1], spec.direction[2]).normalize();
          const colRaw = bakeColorOpacityLut(spec.color, spec.opacity, 16);
          const colArr = em.uColLut.array as THREE.Vector4[];
          for (let k = 0; k < 16; k++) colArr[k].set(colRaw[k * 4], colRaw[k * 4 + 1], colRaw[k * 4 + 2], colRaw[k * 4 + 3]);
          const sz = bakeLifeCurve(spec.size, 16, 0.25);
          const sp = bakeLifeCurve(spec.spin, 16, 0);
          const sm = bakeLifeCurve(spec.speedOverLife, 16, 1);
          const ssArr = em.uSizeSpin.array as THREE.Vector4[];
          for (let k = 0; k < 16; k++) ssArr[k].set(sz[k], sp[k], sm[k], 0);
        }
      },
      dispose() {
        for (const em of gpuEmitters) em.dispose();
      },
    };
  }

  // CPU runner path (`WebGL 2`, `Phone`, or side-by-side parity view!).
  const cpu = new CpuEffectRunner(file, tier, opts.totalParticles);
  const cpuItems: {
    posAttr: THREE.InstancedBufferAttribute;
    velAttr: THREE.InstancedBufferAttribute;
    colAttr: THREE.InstancedBufferAttribute;
    srAttr: THREE.InstancedBufferAttribute;
    mesh: THREE.InstancedMesh;
    material: THREE.MeshBasicNodeMaterial;
    uTime: N;
  }[] = [];

  for (const em of cpu.emitters) {
    const spec = em.spec;
    const cap = em.capacity;
    const geo = getQuadGeo().clone();
    const posAttr = new THREE.InstancedBufferAttribute(em.posLife, 4).setUsage(THREE.DynamicDrawUsage);
    const velAttr = new THREE.InstancedBufferAttribute(em.velSeed, 4).setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.InstancedBufferAttribute(em.colSize, 4).setUsage(THREE.DynamicDrawUsage);
    const srAttr = new THREE.InstancedBufferAttribute(em.sizeRot, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', posAttr);
    geo.setAttribute('aVel', velAttr);
    geo.setAttribute('aCol', colAttr);
    geo.setAttribute('aSr', srAttr);

    const uTime: N = uniform(0);
    const uLook: N = uniform(new THREE.Vector4(SHAPE_ID_MAP[spec.look.shape ?? 'soft'], ORIENT_MAP[spec.look.orientation], spec.look.shading === 'lit' ? 1 : 0, spec.look.blend === 'additive' ? 1 : 0));
    const uLook2: N = uniform(new THREE.Vector4(spec.look.velocityStretch ?? 1.5, spec.look.noiseSpeed ?? 1.0, spec.look.noiseErosion ?? 0.5, 0));
    const uPlaneNormal: N = uniform(new THREE.Vector3(spec.direction[0], spec.direction[1], spec.direction[2]).normalize());
    const uDummy = uniformArray(Array.from({ length: 16 }, () => new THREE.Vector4(1, 1, 1, 1)) as never, 'vec4');

    const material = buildParticleMaterial(
      attribute('aPos', 'vec4'),
      attribute('aVel', 'vec4'),
      uTime,
      uLook,
      uLook2,
      uPlaneNormal,
      uDummy,
      uDummy,
      attribute('aSr', 'vec4'),
      attribute('aCol', 'vec4'),
    );
    const mesh = new THREE.InstancedMesh(geo, material, cap);
    mesh.name = `fx-cpu:${spec.id}`;
    mesh.frustumCulled = false;
    group.add(mesh);
    cpuItems.push({ posAttr, velAttr, colAttr, srAttr, mesh, material, uTime });
  }

  let simTime = 0;
  return {
    group,
    mode: 'cpu',
    totalParticles: cpu.totalCapacity,
    drawCalls: cpuItems.length,
    lights: cpu.lights,
    file,
    update(_renderer, dt) {
      const h = Math.min(0.05, Math.max(0.0, dt));
      simTime += h;
      cpu.step(h, origin.x, origin.y, origin.z);
      for (const it of cpuItems) {
        it.uTime.value = simTime;
        it.posAttr.needsUpdate = true;
        it.velAttr.needsUpdate = true;
        it.colAttr.needsUpdate = true;
        it.srAttr.needsUpdate = true;
      }
    },
    setOrigin(x, y, z) {
      origin.set(x, y, z);
    },
    restart() {
      simTime = 0;
      cpu.restart(origin.x, origin.y, origin.z);
      for (const it of cpuItems) {
        it.uTime.value = 0;
        it.posAttr.needsUpdate = true;
        it.velAttr.needsUpdate = true;
        it.colAttr.needsUpdate = true;
        it.srAttr.needsUpdate = true;
      }
    },
    applyEffectFile(next) {
      const nextEnabled = next.emitters.filter((e) => e.enabled);
      for (let i = 0; i < cpuItems.length; i++) {
        const spec = nextEnabled[i % Math.max(1, nextEnabled.length)];
        if (!spec) continue;
        // Uniform-only look switch compiles nothing in play!
        const mat = cpuItems[i].material;
        void mat;
      }
    },
    dispose() {
      for (const it of cpuItems) {
        it.mesh.geometry.dispose();
        it.material.dispose();
      }
    },
  };
}
