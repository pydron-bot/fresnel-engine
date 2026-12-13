/**
 * Reusable Multi-Wave Gerstner Water Surface (`WaterSurface`):
 *  - 6 directional Gerstner waves from one shared table ({@link GERSTNER_WAVES}), evaluated by ONE generic routine
 *    ({@link evalGerstner}) instantiated with number maths on the CPU (`waveHeightAt`, boat buoyancy) and with TSL
 *    nodes on the GPU (vertex displacement + analytic normal) — so the two can never drift apart.
 *  - WebGPU/TSL node material (WebGL 2 fallback through the same renderer): planar mirror reflections of the scene
 *    and sky (`reflector`, reduced resolution, shadow maps held during the mirror pass), Schlick Fresnel, capillary
 *    micro-ripples + Lagarde rain ripples, sun-backlit subsurface tint, GGX-like sun sparkle, crest whitecaps, and —
 *    when the terrain `heightAt` is given — a baked lake-depth map for Beer-Lambert-style shallows, soft shoreline
 *    alpha and lapping shore foam. Distance fog comes from the `GamePipeline` post chain.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, clamp, cos, dot, exp, float, Fn, fract, max, mix, modelWorldMatrix, normalize, positionLocal,
  positionWorld, pow, reflector, reflect, screenUV, sin, smoothstep, texture, uniform, varyingProperty, vec2, vec3, vec4,
  length,
} from 'three/tsl';
import { fxNoise } from '../webgpu/core/shaderfx';
import { holdShadows, NO_DEPTH } from '../webgpu/core/world';
import { rainRippleSlope } from '../webgpu/water/ripples';

/** One directional wave: unit direction (dx, dz), amplitude (m), spatial frequency (rad/m), phase speed (rad/s). */
export interface GerstnerWave {
  readonly dx: number;
  readonly dz: number;
  readonly amp: number;
  readonly freq: number;
  readonly speed: number;
}

/** The 6-wave lake spectrum shared by the GPU displacement and the CPU `waveHeightAt` (single source of truth). */
export const GERSTNER_WAVES: readonly GerstnerWave[] = Object.freeze([
  { dx: 0.88, dz: 0.47, amp: 0.11, freq: 0.24, speed: 1.45 },
  { dx: -0.52, dz: 0.85, amp: 0.08, freq: 0.36, speed: 1.75 },
  { dx: 0.34, dz: -0.94, amp: 0.055, freq: 0.58, speed: 2.1 },
  { dx: -0.91, dz: -0.41, amp: 0.038, freq: 0.86, speed: 2.55 },
  { dx: 0.71, dz: 0.70, amp: 0.022, freq: 1.35, speed: 3.1 },
  { dx: -0.25, dz: 0.97, amp: 0.015, freq: 1.95, speed: 3.6 },
]);

/** Wind → wave amplitude multiplier (`0.45 + 0.65 · clamp(wind, 0, 2)`), shared by CPU and GPU. */
export function gerstnerWaveScale(wind: number): number {
  return 0.45 + 0.65 * Math.min(2, Math.max(0, wind));
}

/** The arithmetic {@link evalGerstner} needs; implemented for `number` (CPU) and for TSL nodes (GPU). */
export interface WaveMath<T> {
  num(v: number): T;
  add(a: T, b: T): T;
  mul(a: T, b: T): T;
  sin(a: T): T;
  cos(a: T): T;
  /** max(a, 0) */
  relu(a: T): T;
}

/** Wave sum at a point: height offset `y`, analytic slope `(gx, gz) = ∇y`, and crest energy (Σ max(0, sin)·a). */
export interface GerstnerSample<T> {
  y: T;
  gx: T;
  gz: T;
  crest: T;
}

/**
 * Evaluate the wave table at world `(x, z)` and `time` with amplitude multiplier `wScale` (see
 * {@link gerstnerWaveScale}). Generic over the arithmetic so the CPU and the GPU run literally the same formula.
 */
export function evalGerstner<T>(m: WaveMath<T>, x: T, z: T, time: T, wScale: T, waves: readonly GerstnerWave[] = GERSTNER_WAVES): GerstnerSample<T> {
  let y = m.num(0);
  let gx = m.num(0);
  let gz = m.num(0);
  let crest = m.num(0);
  for (const w of waves) {
    const phase = m.add(m.mul(m.add(m.mul(x, m.num(w.dx)), m.mul(z, m.num(w.dz))), m.num(w.freq)), m.mul(time, m.num(w.speed)));
    const a = m.mul(m.num(w.amp), wScale);
    const s = m.sin(phase);
    const c = m.cos(phase);
    y = m.add(y, m.mul(a, s));
    const slope = m.mul(m.mul(a, m.num(w.freq)), c);
    gx = m.add(gx, m.mul(m.num(w.dx), slope));
    gz = m.add(gz, m.mul(m.num(w.dz), slope));
    crest = m.add(crest, m.mul(m.relu(s), a));
  }
  return { y, gx, gz, crest };
}

/** Plain-number arithmetic for {@link evalGerstner}. */
export const NUMBER_WAVE_MATH: WaveMath<number> = {
  num: (v) => v,
  add: (a, b) => a + b,
  mul: (a, b) => a * b,
  sin: Math.sin,
  cos: Math.cos,
  relu: (a) => Math.max(0, a),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** TSL-node arithmetic for {@link evalGerstner}. */
export const NODE_WAVE_MATH: WaveMath<N> = {
  num: (v) => float(v),
  add: (a, b) => a.add(b),
  mul: (a, b) => a.mul(b),
  sin: (a) => sin(a),
  cos: (a) => cos(a),
  relu: (a) => max(a, 0),
};

export interface WaterOptions {
  size?: number;
  segments?: number;
  waterLevel?: number;
  center?: [number, number];
  /**
   * Terrain height function: bakes a lake-depth map over the water quad for depth-tinted shallows, a soft shoreline
   * (no hard terrain intersection line) and lapping shore foam. Omit for open water.
   */
  heightAt?: (x: number, z: number) => number;
  /** Planar mirror reflections of the scene (default true; `false` reflects only the analytic sky colours). */
  reflections?: boolean;
  /** Mirror render-target scale relative to the drawing buffer (default 0.5). */
  reflectionScale?: number;
}

const DEPTH_RES = 128;
/** Depth (m) encoded as 1.0 in the 8-bit depth map. */
const DEPTH_RANGE = 6;

function bakeDepth(heightAt: (x: number, z: number) => number, cx: number, cz: number, size: number, waterY: number): THREE.DataTexture {
  const data = new Uint8Array(DEPTH_RES * DEPTH_RES * 4);
  for (let j = 0; j < DEPTH_RES; j++) {
    for (let i = 0; i < DEPTH_RES; i++) {
      const x = cx + ((i + 0.5) / DEPTH_RES - 0.5) * size;
      const z = cz + ((j + 0.5) / DEPTH_RES - 0.5) * size;
      const d = Math.max(0, Math.min(1, (waterY - heightAt(x, z)) / DEPTH_RANGE));
      const k = (j * DEPTH_RES + i) * 4;
      data[k] = Math.round(d * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, DEPTH_RES, DEPTH_RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.name = 'water: lake depth';
  tex.needsUpdate = true;
  return tex;
}

export class WaterSurface {
  readonly mesh: THREE.Mesh;
  /** Node material (needs `WebGPURenderer`; three's WebGL 2 backend of it is the fallback). */
  readonly material: THREE.NodeMaterial;
  readonly waterLevel: number;
  /** GPU uniforms (time, wave scale, lighting); `uWaveScale` is always `gerstnerWaveScale(wind)` of the last update. */
  readonly uniforms = {
    uTime: uniform(0),
    uWaveScale: uniform(gerstnerWaveScale(0.85)),
    uRain: uniform(0),
    uSunDir: uniform(new THREE.Vector3(0.4, 0.4, 0.8)),
    uSunCol: uniform(new THREE.Color(0xffe0b0)),
    uSkyZenith: uniform(new THREE.Color(0x2856b0)),
    uSkyHorizon: uniform(new THREE.Color(0xd2e4f8)),
  };
  private readonly depthTex: THREE.DataTexture | null;
  private readonly hiddenInMirror: THREE.Object3D[] = [];
  private readonly mirrorTarget: THREE.Object3D | null;

  constructor(scene: THREE.Scene, opts: WaterOptions = {}) {
    const size = opts.size ?? 220;
    const segs = opts.segments ?? 128;
    this.waterLevel = opts.waterLevel ?? 0;
    const [cx, cz] = opts.center ?? [0, 0];

    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const u: Record<keyof WaterSurface['uniforms'], N> = this.uniforms;
    this.depthTex = opts.heightAt ? bakeDepth(opts.heightAt, cx, cz, size, this.waterLevel) : null;
    const depthNode = this.depthTex ? texture(this.depthTex) : null;
    const uCenter = uniform(new THREE.Vector2(cx, cz));

    const material = new THREE.NodeMaterial();
    material.name = 'gerstner water';
    material.transparent = true;
    material.depthWrite = true;
    material.fog = false;
    material.lights = false;
    this.material = material;

    const vGrad = varyingProperty('vec2', 'vGerstnerGrad');
    const vCrest = varyingProperty('float', 'vGerstnerCrest');

    // Vertex: displace by the shared Gerstner table (world XZ, the mesh is only translated).
    material.positionNode = Fn(() => {
      const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
      const w = evalGerstner(NODE_WAVE_MATH, wp.x, wp.z, u.uTime, u.uWaveScale);
      vGrad.assign(vec2(w.gx, w.gz));
      vCrest.assign(w.crest);
      return positionLocal.add(vec3(0, w.y, 0));
    })();

    const mirror = opts.reflections === false ? null : reflector({ resolutionScale: opts.reflectionScale ?? 0.5 });

    material.outputNode = Fn(() => {
      const toEye = cameraPosition.sub(positionWorld);
      const viewDist = length(toEye).toVar();
      const V = toEye.div(max(viewDist, 1e-4)).toVar();
      const L = normalize(u.uSunDir).toVar();
      const wxz = positionWorld.xz.toVar();

      // Lake depth (m) from the baked map, or "deep" for open water.
      const depth = (depthNode
        ? depthNode.sample(wxz.sub(uCenter).div(size).add(0.5)).r.mul(DEPTH_RANGE)
        : float(DEPTH_RANGE)).toVar();
      const shoreFade = smoothstep(0.0, 0.12, depth).toVar();

      // High-frequency capillary micro-ripples + rain impact rings on top of the analytic wave normal.
      const capUv = wxz.mul(2.4);
      const t = u.uTime;
      const micro = vec2(
        sin(capUv.x.add(t.mul(2.3))).mul(cos(capUv.y.mul(1.1).sub(t.mul(1.7)))),
        cos(capUv.x.mul(1.2).sub(t.mul(1.9))).mul(sin(capUv.y.add(t.mul(2.1)))),
      ).mul(0.045).mul(float(1).sub(smoothstep(30.0, 90.0, viewDist)));
      const rain = rainRippleSlope(wxz, t, u.uRain, viewDist, 36.0);
      const Nn = normalize(vec3(vGrad.x.negate().add(micro.x).add(rain.x), 1.0, vGrad.y.negate().add(micro.y).add(rain.y))).toVar();
      const ndv = clamp(dot(Nn, V), 0.0, 1.0).toVar();
      const fres = float(0.03).add(float(0.97).mul(pow(max(float(1).sub(ndv), 0.0001), 4.5))).toVar();

      // Reflection: the planar mirror (scene + sky dome) with wave distortion, or the analytic sky gradient.
      const R = reflect(V.negate(), Nn);
      const skyRefl = mix(u.uSkyHorizon, u.uSkyZenith, pow(clamp(R.y, 0.0001, 1.0), 0.55));
      let refl: N = skyRefl;
      if (mirror) {
        const distort = Nn.xz.mul(float(0.03).add(float(0.25).div(viewDist.add(3.0))));
        mirror.uvNode = clamp(screenUV.flipX().add(distort), 0.002, 0.998);
        refl = mirror.rgb;
      }

      // Water body: deep navy-teal, shallower golden-teal over the depth map, scaled by the ambient sky level.
      const skyLevel = clamp(dot(u.uSkyHorizon, vec3(0.2126, 0.7152, 0.0722)).mul(1.6), 0.04, 1.0);
      const deepCol = vec3(0.025, 0.095, 0.13);
      const shallowCol = vec3(0.07, 0.24, 0.24);
      const body = mix(shallowCol, deepCol, float(1).sub(exp(depth.mul(-0.55)))).mul(skyLevel);
      const sunUp = smoothstep(-0.05, 0.25, L.y).toVar();
      const sss = pow(max(dot(V, L.negate().add(Nn.mul(0.35))), 0.0001), 4.0).mul(sunUp).mul(0.35);
      const under = body.add(vec3(0.05, 0.24, 0.27).mul(sss).mul(u.uSunCol));
      const reflW = fres.mul(smoothstep(0.02, 0.3, depth)).toVar();
      const col = mix(under, refl, reflW).toVar();

      // Crisp sun sparkle.
      const H = normalize(V.add(L));
      const ndh = max(dot(Nn, H), 0.0001);
      col.addAssign(u.uSunCol.mul(pow(ndh, 180.0).mul(3.8).add(pow(ndh, 40.0).mul(0.12))).mul(sunUp).mul(shoreFade));

      // Crest whitecaps + lapping shoreline foam (noise-broken, rolling towards the shore).
      const crestFoam = smoothstep(0.14, 0.26, vCrest).mul(0.55);
      const n = fxNoise(wxz.mul(1.7).add(vec2(t.mul(0.15), t.mul(0.09))));
      const lap = fract(depth.mul(2.2).add(t.mul(0.22)));
      const shoreBand = float(1).sub(smoothstep(0.0, 0.45, depth)).mul(shoreFade);
      const shoreFoam = shoreBand.mul(smoothstep(0.35, 0.75, n.add(smoothstep(0.55, 0.95, lap).mul(0.45)))).mul(0.8);
      const foam = clamp(max(crestFoam, shoreFoam), 0, 1);
      const foamCol = vec3(0.92, 0.95, 0.98).mul(clamp(dot(u.uSunCol, vec3(0.3, 0.5, 0.2)).mul(sunUp).add(skyLevel.mul(0.6)), 0.04, 1.2));
      col.assign(mix(col, foamCol, foam));

      // Shallows let the lakebed through; deep water and grazing angles are near-opaque.
      const bedVis = exp(depth.mul(-0.9)).mul(float(1).sub(reflW)).mul(float(1).sub(foam));
      const alpha = clamp(mix(float(0.86), float(0.98), fres).mul(float(1).sub(bedVis.mul(0.85))), 0, 1).mul(shoreFade);
      return vec4(col, alpha);
    })();

    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.name = 'gerstner water';
    this.mesh.position.set(cx, this.waterLevel, cz);
    this.mesh.receiveShadow = true;
    // Post convention: water lives on NO_DEPTH (skipped by the depth/normal pre-pass; the camera sees it).
    this.mesh.layers.set(NO_DEPTH);
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);

    this.mirrorTarget = mirror ? mirror.target : null;
    if (mirror) {
      // The reflector mirrors about its target's local +Z: face it up, a hair above the mean water level.
      mirror.target.rotation.x = -Math.PI / 2;
      mirror.target.position.y = 0.04;
      this.mesh.add(mirror.target);
      // Hold shadow maps and hide mirror-excluded objects around the mesh draw (the mirror pass runs inside it).
      const shown: boolean[] = [];
      let restore: (() => void) | null = null;
      this.mesh.onBeforeRender = () => {
        this.hiddenInMirror.forEach((o, i) => { shown[i] = o.visible; o.visible = false; });
        restore = holdShadows(scene);
      };
      this.mesh.onAfterRender = () => {
        restore?.();
        restore = null;
        this.hiddenInMirror.forEach((o, i) => { o.visible = shown[i]; });
      };
    }
  }

  /** Objects the planar mirror should not draw (grass, particles, precipitation …): cheaper and no smearing. */
  hideInReflection(...objs: THREE.Object3D[]): void {
    this.hiddenInMirror.push(...objs);
  }

  /** Evaluate exact wave height at world (x, z) on CPU for buoyancy / wakes (same formula as the GPU). */
  waveHeightAt(x: number, z: number, time: number, wind = 0.85): number {
    return this.waterLevel + evalGerstner(NUMBER_WAVE_MATH, x, z, time, gerstnerWaveScale(wind)).y;
  }

  /**
   * Per-frame update. `fog` is accepted for API compatibility (distance fog is now applied by the post chain);
   * `rain` (0..1) drives the rain ripples.
   */
  update(
    time: number,
    wind: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    skyZenith: THREE.Color,
    skyHorizon: THREE.Color,
    _fog?: THREE.FogExp2,
    rain = 0,
  ): void {
    const u = this.uniforms;
    u.uTime.value = time;
    u.uWaveScale.value = gerstnerWaveScale(wind);
    u.uRain.value = rain;
    u.uSunDir.value.copy(sunDir);
    u.uSunCol.value.copy(sunCol);
    u.uSkyZenith.value.copy(skyZenith);
    u.uSkyHorizon.value.copy(skyHorizon);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mirrorTarget?.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.depthTex?.dispose();
  }
}
