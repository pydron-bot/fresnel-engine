/**
 * Open-sea ocean for games (`CrestOcean`): the 4-cascade Crest-style Gerstner field of the engine's former WebGL
 * `CrestWaveField`, ported to TSL.
 *
 * - CPU: `sample(x, z, time)` returns the exact analytic height, normal and crest-foam factor the GPU surface uses
 *   (buoyant boats, sharks, swimmers, splash physics) — unchanged from the WebGL version, so simulations built on it
 *   behave identically.
 * - GPU: `createMesh()` builds a large (default 80 m, games use ~1.6 km) DoubleSide transparent surface whose vertex
 *   stage displaces the plane by the same cascades (horizontal crest pinching + height + slope + Jacobian foam), with
 *   an optional wake heightfield; the fragment stage shades micro-ripples, Schlick fresnel sky reflection, crest
 *   subsurface scatter, GGX-like sun glint, whitecaps and the underside Snell's window. One draw, no samplers unless
 *   a wake texture is attached.
 *
 * Unlike the lake water of `water.ts` (camera-focused clipmap, baked lake depth, planar reflections, caustics) this is
 * meant for unbounded sea around a level, cheap enough for the phone tier.
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, cos, dot, float, frontFacing, length, max, mix, modelWorldMatrix, normalize, positionLocal,
  positionWorld, pow, reflect, select, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface OceanWaveCascade {
  wavelength: number;
  amplitude: number;
  steepness: number;
  speed: number;
  dirX: number;
  dirZ: number;
}

export interface OceanWaveSample {
  height: number;
  normal: THREE.Vector3;
  foam: number;
}

/** The default 4-cascade swell (identical to the former `DEFAULT_CREST_CASCADES`). */
export const DEFAULT_OCEAN_CASCADES: readonly OceanWaveCascade[] = [
  { wavelength: 24.0, amplitude: 0.24, steepness: 0.35, speed: 1.35, dirX: 0.86, dirZ: 0.51 },
  { wavelength: 11.5, amplitude: 0.12, steepness: 0.38, speed: 1.75, dirX: -0.45, dirZ: 0.89 },
  { wavelength: 5.2, amplitude: 0.055, steepness: 0.42, speed: 2.15, dirX: 0.62, dirZ: -0.78 },
  { wavelength: 2.3, amplitude: 0.022, steepness: 0.45, speed: 2.6, dirX: -0.92, dirZ: -0.39 },
];

/** A wake / ripple heightfield (`r` = height) covering `worldSize` metres around `(originX, originZ)`. */
export interface OceanWakeSource {
  readonly texture: THREE.Texture;
  originX: number;
  originZ: number;
  readonly worldSize: number;
}

/** Live inputs of an ocean surface (TSL uniforms: set `.value`). */
export interface OceanUniforms {
  uTime: THREE.UniformNode<'float', number>;
  uChop: THREE.UniformNode<'float', number>;
  uSunDir: THREE.UniformNode<'vec3', THREE.Vector3>;
  uDeepColor: THREE.UniformNode<'color', THREE.Color>;
  uShallowColor: THREE.UniformNode<'color', THREE.Color>;
  uSkyColor: THREE.UniformNode<'color', THREE.Color>;
  uWakeOrigin: THREE.UniformNode<'vec2', THREE.Vector2>;
  uWakeSize: THREE.UniformNode<'float', number>;
}

/** Along x and z (rad/m), rad/s, slope. */
const FREE_RIPPLES = [[1.9, 0.8, 1.7, 0.05], [-1.3, 2.3, -2.1, 0.045], [3.7, -1.9, 2.6, 0.04], [2.4, 4.6, -3.1, 0.035], [-6.3, 3.1, 3.7, 0.03]] as const;

export interface OceanMeshOptions {
  size?: number;
  segments?: number;
  sunDir?: THREE.Vector3;
  deepColor?: THREE.ColorRepresentation;
  shallowColor?: THREE.ColorRepresentation;
  skyColor?: THREE.ColorRepresentation;
  wake?: OceanWakeSource;
  /** Small ripples that run every which way and fade with distance, in place of the two even rows (default false). */
  freeRipples?: boolean;
}

/** 4-cascade Crest-style Gerstner ocean: CPU-queryable field + TSL surface mesh. */
export class CrestOcean {
  readonly cascades: OceanWaveCascade[];
  waterLevel: number;
  chopScale: number;

  constructor(opts: { waterLevel?: number; chopScale?: number; cascades?: OceanWaveCascade[] } = {}) {
    this.waterLevel = opts.waterLevel ?? 0;
    this.chopScale = opts.chopScale ?? 1.0;
    this.cascades = (opts.cascades ?? DEFAULT_OCEAN_CASCADES).map((c) => {
      const len = Math.hypot(c.dirX, c.dirZ) || 1;
      return { ...c, dirX: c.dirX / len, dirZ: c.dirZ / len };
    });
  }

  /** Analytical height, normal, and crest foam factor at world `(x, z, time)`. */
  sample(x: number, z: number, time: number, outNormal?: THREE.Vector3): OceanWaveSample {
    let h = this.waterLevel;
    let dx = 0;
    let dz = 0;
    let jacobian = 1.0;

    for (let i = 0; i < this.cascades.length; i++) {
      const c = this.cascades[i];
      const k = (Math.PI * 2) / Math.max(0.25, c.wavelength);
      const amp = c.amplitude * this.chopScale;
      const phase = k * (c.dirX * x + c.dirZ * z) - c.speed * time;
      const s = Math.sin(phase);
      const co = Math.cos(phase);
      h += amp * s;
      const slope = k * amp * co;
      dx += c.dirX * slope;
      dz += c.dirZ * slope;
      jacobian -= c.steepness * k * amp * s;
    }

    const n = (outNormal ?? new THREE.Vector3()).set(-dx, 1, -dz).normalize();
    const foam = THREE.MathUtils.clamp(1.0 - jacobian, 0, 1);
    return { height: h, normal: n, foam };
  }

  /** Build the GPU-animated ocean surface (DoubleSide so the underside renders from below the waterline). */
  createMesh(opts: OceanMeshOptions = {}): { mesh: THREE.Mesh; uniforms: OceanUniforms; material: THREE.MeshBasicNodeMaterial } {
    const size = opts.size ?? 80;
    const segments = opts.segments ?? 96;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const uniforms: OceanUniforms = {
      uTime: uniform(0),
      uChop: uniform(this.chopScale),
      uSunDir: uniform((opts.sunDir ?? new THREE.Vector3(0.45, 0.72, 0.52)).clone().normalize()),
      uDeepColor: uniform(new THREE.Color(opts.deepColor ?? 0x082a3d)),
      uShallowColor: uniform(new THREE.Color(opts.shallowColor ?? 0x1b6d7a)),
      uSkyColor: uniform(new THREE.Color(opts.skyColor ?? 0x9bc8ee)),
      uWakeOrigin: uniform(new THREE.Vector2(opts.wake?.originX ?? 0, opts.wake?.originZ ?? 0)),
      uWakeSize: uniform(opts.wake?.worldSize ?? 40),
    };
    const { uTime, uChop, uSunDir, uDeepColor, uShallowColor, uSkyColor } = uniforms;

    // ---- Vertex: Gerstner cascades in world xz (the mesh may only be translated).
    const wp0 = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz;
    let dispX: N = float(0);
    let dispY: N = float(0);
    let dispZ: N = float(0);
    let slope: N = vec2(0);
    let jac: N = float(1);
    for (const c of this.cascades) {
      const k = (Math.PI * 2) / Math.max(0.25, c.wavelength);
      const a = uChop.mul(c.amplitude);
      const ph = wp0.x.mul(c.dirX).add(wp0.z.mul(c.dirZ)).mul(k).sub(uTime.mul(c.speed));
      const s = sin(ph);
      const co = cos(ph);
      const ac = a.mul(co);
      dispX = dispX.add(ac.mul(c.dirX * c.steepness));
      dispZ = dispZ.add(ac.mul(c.dirZ * c.steepness));
      dispY = dispY.add(a.mul(s));
      slope = slope.add(vec2(c.dirX, c.dirZ).mul(ac.mul(k)));
      jac = jac.sub(a.mul(s).mul(c.steepness * k));
    }
    const wake = opts.wake;
    if (wake) {
      const wuv = wp0.xz.sub(uniforms.uWakeOrigin).div(max(uniforms.uWakeSize, 1)).add(0.5);
      const inside = wuv.x.greaterThan(0.01).and(wuv.x.lessThan(0.99)).and(wuv.y.greaterThan(0.01)).and(wuv.y.lessThan(0.99));
      const tex = texture(wake.texture);
      const wh = tex.sample(wuv).level(float(0)).r;
      const whx = tex.sample(wuv.add(vec2(0.015, 0))).level(float(0)).r.sub(wh);
      const whz = tex.sample(wuv.add(vec2(0, 0.015))).level(float(0)).r.sub(wh);
      const on = select(inside, float(1), float(0));
      dispY = dispY.add(wh.mul(0.45).mul(on));
      slope = slope.add(vec2(whx, whz).mul(4.5).mul(on));
      jac = jac.sub(abs(wh).mul(0.65).mul(on));
    }
    const vNormal = varying(normalize(vec3(slope.x.negate(), 1, slope.y.negate())));
    const vFoam = varying(clamp(float(1).sub(jac), 0, 1));

    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: true });
    material.lights = false;
    material.fog = false;
    material.name = 'crest-ocean';
    material.positionNode = positionLocal.add(vec3(dispX, dispY, dispZ));

    // ---- Fragment
    const wp = positionWorld;
    const L = normalize(uSunDir);
    const V = normalize(cameraPosition.sub(wp));
    const nIn = normalize(vNormal);
    const nFace = select(frontFacing, nIn, nIn.negate());
    const r1 = sin(wp.x.mul(4.2).add(uTime.mul(2.1))).mul(cos(wp.z.mul(3.8).sub(uTime.mul(1.7))));
    const r2 = cos(wp.x.mul(7.5).sub(uTime.mul(2.9))).mul(sin(wp.z.mul(6.9).add(uTime.mul(2.4))));
    let ripple: N = vec3(r1.mul(0.055), 0, r2.mul(0.055));
    if (opts.freeRipples) {
      ripple = vec3(0);
      for (const [x, z, speed, size] of FREE_RIPPLES) {
        // (One fades out before it is finer than the pixels: about 1 cm of a wave for each metre away.)
        const k = Math.hypot(x, z), far = length(cameraPosition.sub(wp)), slope = cos(wp.x.mul(x).add(wp.z.mul(z)).add(uTime.mul(speed)).add(sin(wp.x.mul(z * 0.21).sub(wp.z.mul(x * 0.21))).mul(1.7)));
        ripple = ripple.add(vec3(x / k, 0, z / k).mul(slope.mul(size)).mul(smoothstep(170 / k, 40 / k, far)));
      }
    }
    const Nn = normalize(nFace.add(ripple));
    const ndv = max(dot(Nn, V), 0.001);
    const fresnel = pow(float(1).sub(ndv), 5).mul(0.98).add(0.02);

    // Underside: Snell's window (critical angle ~48.6°) vs total internal reflection.
    const snell = smoothstep(0.58, 0.72, ndv);
    const insideCol = mix(uDeepColor.mul(0.75), uSkyColor.mul(1.15), snell);
    const sunGlint = pow(max(dot(reflect(L.negate(), Nn.negate()), V), 1e-6), 48).mul(snell);
    const below = vec4(insideCol.add(vec3(1.0, 0.94, 0.82).mul(sunGlint.mul(1.2))), 0.86);

    // Top: crest subsurface scatter, fresnel sky reflection, sun glint, whitecaps.
    const sss = pow(clamp(dot(V, L.negate().add(Nn.mul(0.45))), 0, 1), 3).mul(vFoam.mul(0.65).add(0.35));
    const waterBody = mix(uDeepColor, uShallowColor, clamp(sss.mul(0.85).add(0.25), 0, 1));
    const skyRefl = mix(uSkyColor.mul(0.65), uSkyColor.mul(1.15), clamp(reflect(V.negate(), Nn).y.mul(0.8).add(0.25), 0, 1));
    const H = normalize(L.add(V));
    const spec = pow(max(dot(Nn, H), 1e-6), 220).mul(2.4);
    const lit = mix(waterBody, skyRefl, clamp(fresnel.mul(0.92), 0, 0.95)).add(vec3(1.0, 0.95, 0.86).mul(spec));
    const col = mix(lit, vec3(0.92, 0.96, 0.98), smoothstep(0.32, 0.78, vFoam).mul(0.78));
    const alpha = clamp(fresnel.mul(0.22).add(0.76).add(vFoam.mul(0.18)), 0, 0.97);
    const above = vec4(col, alpha);

    const out = select(frontFacing, above, below);
    material.colorNode = out;

    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'crest-ocean';
    mesh.position.y = this.waterLevel;
    mesh.renderOrder = 3;
    return { mesh, uniforms, material };
  }
}
