/**
 * Fresnel Engine — Option B Volumetric Hero Effect (`src/vfx/sfxVolumetric.ts`):
 *
 * Bounded proxy-volume TSL port of `octopus7/rustlab/sfxlab`'s `flashover` fireball plume
 * (MIT licence, Copyright (c) 2026 octopus7).
 *
 * - Runs on a world-space `BoxGeometry` (`BackSide`), ray-marching ONLY pixels covered by the box.
 * - Occluded against scene geometry via `LateLayer.sceneDepth` (stops the march at the scene depth).
 * - Uses the exact 64³ R8 `Data3DTexture` noise volume generated with `sfxlab`'s xorshift32 seed
 *   (`0x12ce_45d7`) so the volumetric plume matches the Rust/WGSL reference renders.
 * - Written in Three.js TSL so it compiles to both WGSL (WebGPU) and GLSL (WebGL 2).
 * - Intended for High/Ultra hero explosions; Phone/Low/Medium should use baked flipbooks (`sfxFlipbook.ts`).
 */
import * as THREE from 'three/webgpu';
import {
  abs, Break, cameraFar, cameraNear, cameraPosition, clamp, dot, exp, float, floor, Fn, fract,
  If, int, length, Loop, max, min, mix, normalize, perspectiveDepthToViewZ, positionView,
  positionWorld, select, smoothstep, texture3D, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import type { LateLayerExtra } from './effects';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export const SFXLAB_NOISE_SIZE = 64;
export const SFXLAB_NOISE_SEED = 0x12ce45d7;

/**
 * Generate the exact 64×64×64 R8 noise lattice used by `octopus7/rustlab/sfxlab`
 * (`src/render.rs:49-56`, xorshift32 seeded with `0x12ce_45d7`).
 */
export function generateSfxLabNoiseBytes(): Uint8Array {
  const count = SFXLAB_NOISE_SIZE * SFXLAB_NOISE_SIZE * SFXLAB_NOISE_SIZE;
  const bytes = new Uint8Array(count);
  let state = SFXLAB_NOISE_SEED >>> 0;
  for (let i = 0; i < count; i++) {
    state = (state ^ ((state << 13) >>> 0)) >>> 0;
    state = (state ^ (state >>> 17)) >>> 0;
    state = (state ^ ((state << 5) >>> 0)) >>> 0;
    bytes[i] = (state >>> 24) & 0xff;
  }
  return bytes;
}

let sharedNoise3D: THREE.Data3DTexture | null = null;

/** Shared 64³ R8 `Data3DTexture` matching `sfxlab`'s `volumeNoise`. */
export function getSfxLabNoise3DTexture(): THREE.Data3DTexture {
  if (sharedNoise3D) return sharedNoise3D;
  const bytes = generateSfxLabNoiseBytes();
  const tex = new THREE.Data3DTexture(bytes, SFXLAB_NOISE_SIZE, SFXLAB_NOISE_SIZE, SFXLAB_NOISE_SIZE);
  tex.name = 'sfxlab: volumeNoise 64^3';
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.wrapR = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.userData.keepCpuData = true;
  tex.needsUpdate = true;
  sharedNoise3D = tex;
  return tex;
}

export interface SfxVolumetricHeroOptions {
  /** Scene depth node (`LateLayer.sceneDepth`), or `null` to skip scene depth occlusion (e.g. reference parity mode). */
  sceneDepth: N | null;
  /** Ray-march step count (default 32 for High; 48 for Ultra; 96 for reference parity). */
  steps?: number;
  /** World-space metres per SFX Lab unit (default 9.5 -> ~7.4 m tall plume). */
  scale?: number;
  /** HDR emission multiplier (default 1.0). */
  hdrBoost?: number;
  /** Whether to loop continuously (default false: one-shot explosion). */
  loop?: boolean;
  /** Whether to apply jitter to ray-march start (default true). */
  jitter?: boolean;
}

/**
 * Single bounded proxy-volume hero fireball (`flashover` plume) for High/Ultra tiers.
 * Implements `LateLayerExtra` so it can be attached directly to `EffectsSystem`.
 */
export class SfxVolumetricHero implements LateLayerExtra {
  readonly mesh: THREE.Mesh;
  readonly sceneColorNeeded = false;
  readonly uCenter = uniform(new THREE.Vector3(0, 0, 0));
  readonly uScale = uniform(9.5);
  readonly uAge = uniform(0);
  readonly uTime = uniform(0);
  readonly uHdr = uniform(1.0);
  readonly uSteps = uniform(32);
  readonly uOpacity = uniform(1.0);

  private isPlaying = false;
  private isLooping: boolean;
  private elapsed = 0;
  private duration = 1 / 0.637; // matches flashover's fract(0.637 * time)

  constructor(o: SfxVolumetricHeroOptions) {
    this.isLooping = o.loop ?? false;
    this.uScale.value = o.scale ?? 9.5;
    this.uHdr.value = o.hdrBoost ?? 1.0;
    this.uSteps.value = Math.max(8, Math.min(128, Math.round(o.steps ?? 32)));

    // Local box matches flashover's exact bounds: [-0.467..0.467, 0..0.78, -0.467..0.467]
    const geo = new THREE.BoxGeometry(0.934, 0.78, 0.934);
    geo.translate(0, 0.39, 0);

    const mat = this.buildMaterial(o.sceneDepth, o.jitter !== false);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'vfx: sfxlab volumetric hero';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.scale.setScalar(this.uScale.value);
  }

  get active(): boolean {
    return this.isPlaying;
  }

  get drawCalls(): number {
    return this.isPlaying ? 1 : 0;
  }

  /** Trigger a volumetric hero explosion at `(x, y, z)`. */
  trigger(x: number, y: number, z: number, opts?: { scale?: number; loop?: boolean; steps?: number; age?: number; time?: number }): void {
    const scale = opts?.scale ?? this.uScale.value;
    this.uScale.value = scale;
    this.uCenter.value.set(x, y, z);
    this.mesh.position.set(x, y, z);
    this.mesh.scale.setScalar(scale);
    if (opts?.steps !== undefined) this.uSteps.value = Math.max(8, Math.min(128, Math.round(opts.steps)));
    if (opts?.loop !== undefined) this.isLooping = opts.loop;
    this.elapsed = opts?.time ?? 0;
    this.uTime.value = this.elapsed;
    this.uAge.value = opts?.age ?? 0;
    this.uOpacity.value = 1;
    this.isPlaying = true;
    this.mesh.visible = true;
  }

  /** Set exact time & age (useful for deterministic parity comparison vs SFX Lab PNGs). */
  setTime(time: number, age?: number): void {
    this.elapsed = time;
    this.uTime.value = time;
    const rawAge = age ?? ((0.637 * time) % 1 + 1) % 1;
    this.uAge.value = rawAge;
  }

  update(dt: number, _camera: THREE.Camera): void {
    if (!this.isPlaying) return;
    this.elapsed += dt;
    this.uTime.value = this.elapsed;
    const raw = this.elapsed * 0.637;
    if (this.isLooping) {
      this.uAge.value = raw - Math.floor(raw);
      this.uOpacity.value = 1;
    } else if (this.elapsed >= this.duration) {
      this.isPlaying = false;
      this.mesh.visible = false;
      this.uOpacity.value = 0;
    } else {
      this.uAge.value = raw;
      // Smooth fade at the very end of the one-shot
      const rem = (this.duration - this.elapsed) / 0.25;
      this.uOpacity.value = Math.min(1, Math.max(0, rem));
    }
  }

  forPrewarm(): () => void {
    const prevVis = this.mesh.visible;
    const prevOp = this.uOpacity.value;
    this.uOpacity.value = 0;
    this.mesh.visible = true;
    return () => {
      this.mesh.visible = prevVis;
      this.uOpacity.value = prevOp;
    };
  }

  clear(): void {
    this.isPlaying = false;
    this.mesh.visible = false;
    this.uOpacity.value = 0;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }

  private buildMaterial(sceneDepth: N | null, useJitter: boolean): THREE.MeshBasicNodeMaterial {
    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
    });
    mat.name = 'vfx: sfxlab volumetric flashover';
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = mat.blendEquationAlpha = THREE.AddEquation;
    mat.blendSrc = mat.blendSrcAlpha = THREE.OneFactor;
    mat.blendDst = mat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    mat.lights = false;
    mat.fog = false;
    mat.toneMapped = false;

    const volTex = getSfxLabNoise3DTexture();
    const uCenter = this.uCenter;
    const uScale = this.uScale;
    const uAge = this.uAge;
    const uTime = this.uTime;
    const uHdr = this.uHdr;
    const uSteps = this.uSteps;
    const uOpacity = this.uOpacity;

    // Exact port of common.wgsl `noise3(p)` and `fbm3(p)`
    const noise3 = (p: N): N => {
      const f = fract(p);
      const u = floor(p).add(f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)))).add(vec3(0.5));
      return texture3D(volTex, u.div(64.0), 0).r;
    };

    const fbm3 = (p: N): N => {
      const n0 = noise3(p).mul(0.57);
      const n1 = noise3(vec3(p.y, p.z, p.x).mul(2.03).add(vec3(17.7, 9.2, 7.2))).mul(0.29);
      const n2 = noise3(vec3(p.z, p.x, p.y).mul(4.11).add(vec3(29.6, 5.3, 7.6))).mul(0.14);
      return n0.add(n1).add(n2);
    };

    // Exact port of flashover/effect.wgsl `plume(p, age, time) -> vec4f`
    const evalPlume = (p: N, age: N, time: N): N => {
      const r = length(vec2(p.x, p.z));
      const front = float(1.0).sub(exp(age.mul(-6.4)));
      const lift = float(0.047).add(front.mul(0.227)).add(age.mul(0.17));
      const buoy = age.mul(age).mul(0.11);
      const q = vec3(p.x, p.y.sub(lift).sub(buoy), p.z);
      const size = float(0.031).add(front.mul(0.214));
      const dome = length(vec3(q.x, q.y.mul(0.93), q.z)).sub(size);
      const collar = length(vec2(r.sub(front.mul(0.19)), p.y.sub(front.mul(0.11)).sub(age.mul(age).mul(0.29)))).sub(front.mul(0.113));
      const up = abs(p.y.sub(front.mul(0.126)).sub(age.mul(age).mul(0.36))).sub(0.13);
      const trunk = max(r.sub(front.mul(0.097)), up);
      const edge = min(min(collar, trunk), dome);

      const res = vec4(0, 0, 0, 0).toVar();
      If(edge.lessThanEqual(0.129), () => {
        const flow = q.mul(float(8.1).div(float(0.57).add(front.mul(0.43)))).add(vec3(0, time.mul(-1.76), 0));
        const wind = vec3(
          noise3(flow),
          noise3(vec3(flow.y, flow.z, flow.x).add(vec3(5.7))),
          noise3(vec3(flow.z, flow.x, flow.y).add(vec3(7.6))),
        ).sub(0.5);
        const curd = fbm3(flow.mul(1.71).add(wind.mul(1.36))).sub(0.5);
        const fine = noise3(flow.mul(5.27).add(wind.mul(4.7))).sub(0.5);
        const texVal = wind.x.mul(0.149).add(curd.mul(0.132)).add(fine.mul(0.058));
        const d = edge.sub(texVal);
        const fall = float(1.0).sub(smoothstep(0.58, 1.25, age));
        const mask = float(1.0).sub(smoothstep(0.34, 0.461, r)).mul(float(1.0).sub(smoothstep(0.625, 0.775, p.y)));
        const density = float(31.0).mul(smoothstep(-0.019, 0.019, d.negate())).mul(fall).mul(mask);
        const heat = float(0.61).sub(age.mul(0.86)).sub(d.mul(3.45)).add(curd.mul(0.48)).sub(max(q.y, 0.0).mul(0.37));
        const gas = smoothstep(0.092, 0.38, heat);
        const coal = mix(
          vec3(0.044, 0.035, 0.06),
          vec3(0.43, 0.354, 0.34),
          clamp(float(0.35).add(wind.y).add(curd).add(q.y), 0.0, 1.0),
        );
        const orange = mix(
          vec3(1.4, 0.089, 0.002),
          vec3(1.6, 1.01, 0.106),
          smoothstep(0.19, 0.68, heat),
        );
        const hot = mix(orange, vec3(1.9, 1.72, 1.11), smoothstep(0.66, 0.98, heat));
        const rgb = mix(coal, hot, gas).mul(density);
        res.assign(vec4(rgb, density));
      });
      return res;
    };

    // Exact port of common.wgsl `hash21(p)`
    const hash21 = (p: N): N => {
      const v0 = fract(vec3(p.x, p.y, p.x).mul(0.1031));
      const v = v0.add(dot(v0, vec3(v0.y, v0.z, v0.x).add(vec3(33.33))));
      return fract(v.x.add(v.y).mul(v.z));
    };

    mat.colorNode = Fn(() => {
      const ro = cameraPosition.sub(uCenter).div(uScale);
      const toFrag = positionWorld.sub(cameraPosition);
      const fragDist = length(toFrag);
      const rd = toFrag.div(max(fragDist, float(1e-5)));

      // boxRange(ro, rd, lo, hi) — scalar select per axis so both WGSL and GLSL compile cleanly
      const lo = vec3(-0.467, 0.0, -0.467);
      const hi = vec3(0.467, 0.78, 0.467);
      const safeRd = vec3(
        select(abs(rd.x).greaterThan(1e-6), rd.x, float(1e-6)),
        select(abs(rd.y).greaterThan(1e-6), rd.y, float(1e-6)),
        select(abs(rd.z).greaterThan(1e-6), rd.z, float(1e-6)),
      );
      const inv = vec3(1.0).div(safeRd);
      const a = lo.sub(ro).mul(inv);
      const b = hi.sub(ro).mul(inv);
      const nearV = min(a, b);
      const farV = max(a, b);
      const tNear = max(max(nearV.x, nearV.y), max(nearV.z, float(0.0)));
      const tFarBox = min(min(farV.x, farV.y), farV.z);

      // Occlude ray against scene depth buffer when available
      const tFar = tFarBox.toVar();
      if (sceneDepth) {
        const sceneViewZ = perspectiveDepthToViewZ(sceneDepth.r, cameraNear, cameraFar).negate();
        const fragViewZ = max(positionView.z.negate(), float(1e-4));
        const sceneRayDist = fragDist.mul(sceneViewZ.div(fragViewZ));
        tFar.assign(min(tFarBox, sceneRayDist.div(uScale)));
      }

      const outCol = vec4(0, 0, 0, 0).toVar();
      const spanLen = tFar.sub(tNear);

      If(spanLen.greaterThan(0.0005).and(uOpacity.greaterThan(0.001)), () => {
        const stepsF = uSteps;
        const stepSize = spanLen.div(stepsF);
        const light = vec3(0, 0, 0).toVar();
        const visibility = float(1.0).toVar();
        const jitter = useJitter
          ? float(0.31).add(hash21(floor(vec2(rd.x, rd.y).mul(1400.0))).mul(0.38))
          : float(0.5);

        const maxSteps = int(stepsF);
        Loop({ start: int(0), end: maxSteps, type: 'int', condition: '<' }, ({ i }: { i: N }) => {
          If(visibility.lessThan(0.008), () => {
            Break();
          });
          const travel = tNear.add(float(i).add(jitter).mul(stepSize));
          const p = ro.add(rd.mul(travel));
          const cloud = evalPlume(p, uAge, uTime).toVar();
          If(uAge.lessThan(0.25), () => {
            cloud.addAssign(evalPlume(p, uAge.add(1.0), uTime));
          });
          const alphaStep = float(1.0).sub(exp(stepSize.mul(cloud.w).negate()));
          const safeW = max(float(0.0001), cloud.w);
          light.addAssign(visibility.mul(alphaStep).mul(cloud.xyz.div(safeW)));
          visibility.mulAssign(float(1.0).sub(alphaStep));
        });

        const totalAlpha = float(1.0).sub(visibility).mul(uOpacity);
        outCol.assign(vec4(light.mul(uHdr).mul(uOpacity), totalAlpha));
      });

      return outCol;
    })();

    return mat;
  }
}
