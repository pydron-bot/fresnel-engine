/**
 * General subsurface scattering attachment (`attachSubsurface`) for ANY Three.js NodeMaterial
 * (`MeshStandardNodeMaterial`, `MeshPhysicalNodeMaterial`, or `MeshLambertNodeMaterial`) — static, moving,
 * instanced, or skinned.
 *
 * Modes (live uniform — ZERO shader recompiles when switching!):
 *   - `'off'`    (0): exact baseline (zero added scattering).
 *   - `'wrap'`   (1): cheap 2-line wrap diffuse tinted by `mfpMm`.
 *   - `'lut'`    (2): Phone & High default — pre-integrated Burley curvature LUT terminator + backlit thin-slab
 *                     transmission driven by precomputed per-vertex `aThickness`.
 *   - `'burley'` (3): Ultra — `'lut'` surface scattering + backlit transmission paired with `createBurleySssPostEffect`.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, dot, float, fwidth, length, max, mix, normalWorldGeometry, normalize,
  positionWorld, pow, select, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { getPreIntegratedSssLut } from './lut';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type SssModeName = 'off' | 'wrap' | 'lut' | 'burley';

export function sssModeIndex(mode: SssModeName): number {
  switch (mode) {
    case 'off': return 0;
    case 'wrap': return 1;
    case 'lut': return 2;
    case 'burley': return 3;
  }
}

export interface SubsurfaceOptions {
  /** Mean free path in millimeters per RGB channel (e.g. skin `[12, 4, 2.2]`, wax `[16, 10.5, 4.5]`, jade `[3, 11, 6.2]`). */
  mfpMm: readonly [number, number, number];
  /** Initial scattering mode. Default `'lut'` (Phone & High recommended). */
  mode?: SssModeName;
  /** Overall intensity multiplier (`0..2`). Default `1.0`. */
  strength?: number;
  /** Set true if the attached `BufferGeometry` carries a baked `aThickness` float attribute (`bakeVertexThickness`). */
  hasThicknessAttr?: boolean;
  /** Optional light direction override (unit vector toward light). Updated live via handle. */
  lightDir?: THREE.Vector3;
  /** Optional light color override. Updated live via handle. */
  lightColor?: THREE.ColorRepresentation;
  /** Optional reference max MFP in mm for normalizing `mfpMm` tint weights (default `16.0`). */
  maxMfpMm?: number;
}

export interface SubsurfaceHandle {
  readonly uMode: { value: number };
  readonly uMfpMm: { value: THREE.Vector3 };
  readonly uStrength: { value: number };
  readonly uLightDir: { value: THREE.Vector3 };
  readonly uLightColor: { value: THREE.Color };
  readonly uDebugThickness: { value: number };
  setMode(mode: SssModeName): void;
  setMfpMm(rgbMm: readonly [number, number, number]): void;
  setLight(dir: THREE.Vector3, color?: THREE.ColorRepresentation): void;
  setDebugThickness(on: boolean): void;
}

/**
 * Attach general millimeter-parameterized subsurface scattering to any NodeMaterial.
 * Preserves any existing `material.emissiveNode` and coexists cleanly with shadows, TAA, bloom, and skinning.
 */
export function attachSubsurface(
  material: THREE.MeshStandardNodeMaterial | THREE.MeshPhysicalNodeMaterial | THREE.MeshLambertNodeMaterial,
  opts: SubsurfaceOptions,
): SubsurfaceHandle {
  const lutTex = getPreIntegratedSssLut();
  const uMode: N = uniform(sssModeIndex(opts.mode ?? 'lut'));
  const uMfpMm: N = uniform(new THREE.Vector3(opts.mfpMm[0], opts.mfpMm[1], opts.mfpMm[2]));
  const uStrength: N = uniform(opts.strength ?? 1.0);
  const uLightDir: N = uniform((opts.lightDir ?? new THREE.Vector3(0.4, 0.55, -0.7)).clone().normalize());
  const uLightColor: N = uniform(new THREE.Color(opts.lightColor ?? 0xfff1dc));
  const uDebugThickness: N = uniform(0);
  const invMaxMfp = 1.0 / Math.max(opts.maxMfpMm ?? 16.0, 0.5);

  // Curvature describes the geometry. Differentiating a relief normal would take undefined second derivatives.
  const Nn = normalize(normalWorldGeometry);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const ndl = dot(Nn, L);
  const ndv = clamp(dot(Nn, V), 0.0, 1.0);

  // Per-channel transmission weight derived directly from millimeter mean free path.
  const mfpW = clamp(uMfpMm.mul(invMaxMfp), vec3(0.0), vec3(1.5));
  const avgMfp = mfpW.x.add(mfpW.y).add(mfpW.z).mul(1 / 3);

  // Baked per-vertex local thickness (`0` = paper thin, `1` = thick core); falls back cleanly to `0.55`.
  const thick: N = opts.hasThicknessAttr ? clamp(attribute('aThickness', 'float'), 0.04, 1.0) : float(0.55);
  const thinness = float(1.0).sub(thick);

  // Screen-space surface curvature estimate (works automatically on moving, animated & skinned bodies!).
  const curv = clamp(
    length(fwidth(Nn)).div(max(length(fwidth(positionWorld)), float(0.002))).mul(0.095),
    0.08,
    0.96,
  );

  // Mode 1: cheap 2-line wrap diffuse tinted by RGB mm MFP.
  const wrapBand = clamp(clamp(ndl.add(0.46).div(1.46), 0.0, 1.0).sub(max(ndl, 0.0)), 0.0, 1.0);
  const wrapSss = mfpW.mul(wrapBand).mul(0.72);

  // Mode 2 & 3: pre-integrated Burley curvature LUT terminator + backlit thin-slab transmission!
  const lutUv = vec2(clamp(ndl.mul(0.5).add(0.5), 0.01, 0.99), curv);
  const lutSample = texture(lutTex, lutUv).rgb.div(2.4);
  // Tint LUT wrap cleanly by actual material RGB MFP so jade glows emerald, skin glows crimson, milk glows cream!
  const lutSss = lutSample.mul(mfpW).mul(1.65);

  // Physical backlit thin-slab transmission (ears, nose, fingers, leaves glow when lit from behind).
  const backDot = pow(max(dot(V, L.negate()), float(0.0001)), 2.6);
  const fresnelGraze = pow(max(float(1.0).sub(ndv), float(0.0001)), 2.2);
  const wrapBack = smoothstep(-0.35, 0.85, ndl.negate());
  const thicknessAtten = pow(max(thinness, float(0.04)), 1.35);
  const transAmount = thicknessAtten.mul(backDot.mul(1.35).add(fresnelGraze.mul(0.28).mul(wrapBack))).add(avgMfp.mul(0.06).mul(fresnelGraze));
  const transSss = mfpW.mul(transAmount).mul(0.95);

  const sssTerm = select(
    uMode.lessThan(0.5),
    vec3(0.0),
    select(
      uMode.lessThan(1.5),
      wrapSss,
      lutSss.add(transSss),
    ),
  );

  // Clamp softly so HDR SSS never explodes bloom or smears TAA.
  const added = clamp(uLightColor.mul(sssTerm).mul(uStrength), vec3(0.0), vec3(1.8));
  const debugCol = mix(vec3(0.08, 0.86, 0.96), vec3(0.88, 0.14, 0.16), thick);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mAny = material as any;
  const prevEmissive: N = mAny.emissiveNode ? mAny.emissiveNode : vec3(0.0);
  mAny.emissiveNode = select(uDebugThickness.greaterThan(0.5), debugCol, prevEmissive.add(added));

  return {
    uMode,
    uMfpMm,
    uStrength,
    uLightDir,
    uLightColor,
    uDebugThickness,
    setMode(mode) {
      uMode.value = sssModeIndex(mode);
    },
    setMfpMm(rgbMm) {
      uMfpMm.value.set(rgbMm[0], rgbMm[1], rgbMm[2]);
    },
    setLight(dir, color) {
      uLightDir.value.copy(dir).normalize();
      if (color !== undefined) uLightColor.value.set(color);
    },
    setDebugThickness(on) {
      uDebugThickness.value = on ? 1 : 0;
    },
  };
}
