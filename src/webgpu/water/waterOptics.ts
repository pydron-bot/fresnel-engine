/**
 * Fresnel Engine — Water optics: Beer-Lambert absorption, chromatic caustics, thin-crest subsurface scatter,
 * and depth-clamped refraction (`src/webgpu/water/waterOptics.ts`).
 *
 * Pure TSL math (zero extra render target required for caustics/SSS/Beer-Lambert; optional prepass texture
 * input for true bent screen-space refraction of submerged rocks, seabed, weed, and hulls).
 */
import type * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, dot, exp, float, If, max, mix, pow, sin, smoothstep, texture, vec2, vec3,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type WaterTypeName = 'lagoon' | 'openOcean' | 'murkyCoast' | 'harbour';

export interface WaterTypePreset {
  readonly label: string;
  readonly extinction: readonly [number, number, number];
  readonly deep: number;
  readonly scatter: number;
  readonly bottom: number;
  readonly causticGain: number;
  readonly underFogColor: number;
  readonly underFogDensity: number;
}

/** Live-switchable physical water-type presets (`lagoon`, `openOcean`, `murkyCoast`, `harbour`). */
export const WATER_TYPES: Readonly<Record<WaterTypeName, WaterTypePreset>> = {
  lagoon: {
    label: 'Lagoon',
    extinction: [0.34, 0.085, 0.07],
    deep: 0x064860,
    scatter: 0x1fc3b8,
    bottom: 0xc2b28b,
    causticGain: 1.25,
    underFogColor: 0x0b7382,
    underFogDensity: 0.032,
  },
  openOcean: {
    label: 'Open ocean',
    extinction: [0.46, 0.14, 0.10],
    deep: 0x041e38,
    scatter: 0x146a7d,
    bottom: 0x706c59,
    causticGain: 0.85,
    underFogColor: 0x06364c,
    underFogDensity: 0.044,
  },
  murkyCoast: {
    label: 'Murky coast',
    extinction: [0.78, 0.42, 0.56],
    deep: 0x192a22,
    scatter: 0x3b634b,
    bottom: 0x5c5b43,
    causticGain: 0.35,
    underFogColor: 0x203b2e,
    underFogDensity: 0.095,
  },
  harbour: {
    label: 'Harbour',
    extinction: [0.66, 0.34, 0.38],
    deep: 0x0c262e,
    scatter: 0x245659,
    bottom: 0x585346,
    causticGain: 0.48,
    underFogColor: 0x11363c,
    underFogDensity: 0.072,
  },
};

/** Pure CPU Beer-Lambert RGB transmittance `exp(-σ · pathLen)` (clear turquoise coastal defaults). */
export function beerLambertTransmittance(
  pathLengthM: number,
  extinction: readonly [number, number, number] = [0.46, 0.14, 0.11],
): [number, number, number] {
  const d = Math.max(0, pathLengthM);
  return [
    Math.exp(-extinction[0] * d),
    Math.exp(-extinction[1] * d),
    Math.exp(-extinction[2] * d),
  ];
}

/** Pure CPU analytic caustic brightness `0..2.2` for testing and seabed fallback. */
export function evalCausticBrightness(x: number, z: number, time: number): number {
  const wave = (u: number, v: number, t: number): number => {
    const a = Math.sin(u * 1.45 + t * 0.95 + Math.cos(v * 1.25 - t * 0.72));
    const b = Math.sin(v * 1.65 - t * 0.85 + Math.cos(u * 1.35 + t * 0.65));
    return Math.pow(Math.max(0, 1 - Math.abs(a + b) * 0.52), 5.0);
  };
  return Math.min(2.2, (wave(x * 0.65, z * 0.65, time) + wave(x * 0.98 + 3.1, z * 0.98 - 2.4, -time * 0.8) * 0.85) * 1.25);
}

/** Pure CPU caustic focus sharpness & depth attenuation (peaks around `depth ≈ 1.9 m`, fades shallow & deep). */
export function evalCausticFocus(depthM: number): { sharpness: number; attenuation: number } {
  const d = Math.max(0, depthM);
  const defocus = Math.min(1, Math.abs(d - 1.9) / 3.2);
  const sm = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  return {
    sharpness: 6.8 + (2.0 - 6.8) * defocus,
    attenuation: sm(0.05, 0.85, d) * Math.exp(-Math.max(0, d - 1.0) * 0.24),
  };
}

/**
 * Dual-layer animated chromatic caustic RGB web projected along `sunDir` onto seabed, boulders, or submerged hulls.
 * - Fades shallow (`< 0.5 m`) and deep (`> 5 m`)
 * - Defocuses/blurs smoothly away from wave focal depth (`~1.9 m`)
 * - Varies cell size organically & breaks into sunlit patches (cloud/swell packet modulation)
 * - Drops cleanly to `0` wherever `sunLitMask` is `0` (under quay, boulders, overhangs, or cloud shadow)
 */
export function causticWebNode(
  worldXZ: N,
  depthM: N,
  time: N,
  sunDir: N,
  strength = 1.0,
  sunLitMask?: N,
): N {
  // Project horizontally along refracted sun vector so caustics sweep realistically across slopes.
  const px0 = worldXZ.x.sub(sunDir.x.mul(depthM).mul(0.65)).toVar();
  const pz0 = worldXZ.y.sub(sunDir.z.mul(depthM).mul(0.65)).toVar();
  // Organic large-scale cell-size variation (warps grid spacing so cells never look like uniform wallpaper).
  const wA = sin(px0.mul(0.095).add(pz0.mul(0.072)).add(time.mul(0.14))).mul(1.85);
  const wB = cos(px0.mul(0.068).sub(pz0.mul(0.115)).sub(time.mul(0.11))).mul(1.65);
  const px = px0.add(wA).toVar();
  const pz = pz0.add(wB).toVar();

  // Optical defocus away from ~1.9 m focal depth: sharp veins near 2 m, blurred soft glow shallow & deep.
  const defocus = clamp(abs(depthM.sub(1.9)).div(3.2), 0, 1).toVar();
  const sharpness = mix(float(6.8), float(2.0), defocus).toVar();
  const blurAtten = mix(float(1.0), float(0.42), defocus).toVar();

  const single = (u: N, v: N, t: N): N => {
    const a = sin(u.mul(1.42).add(t.mul(0.92)).add(cos(v.mul(1.18).sub(t.mul(0.68)))));
    const b = sin(v.mul(1.61).sub(t.mul(0.81)).add(cos(u.mul(1.31).add(t.mul(0.61)))));
    const c = clamp(float(1.0).sub(abs(a.add(b)).mul(0.52)), 0, 1);
    return pow(c, sharpness);
  };
  const layer = (ox: number, oz: number): N => {
    const u1 = px.mul(0.48).add(ox);
    const v1 = pz.mul(0.48).add(oz);
    const u2 = px.mul(0.86).add(3.1 + ox * 0.7);
    const v2 = pz.mul(0.86).add(-2.4 + oz * 0.7);
    return single(u1, v1, time).mul(mix(float(1.0), float(0.65), defocus)).add(single(u2, v2, time.mul(-0.78)).mul(mix(float(0.75), float(0.28), defocus)));
  };

  // Slight RGB chromatic dispersion scaled by focus (crisp near focus, softly blended when defocused).
  const disp = mix(float(0.055), float(0.02), defocus).toVar();
  const cr = layer(0.055, 0.028).mul(disp.div(0.055));
  const cg = layer(0.0, 0.0);
  const cb = layer(-0.055, -0.036).mul(disp.div(0.055));

  // Drifting cloud-shadow / wave-group patchiness breaks caustics into natural pools instead of uniform net.
  const cloudDrift = sin(px0.mul(0.055).add(time.mul(0.18))).mul(cos(pz0.mul(0.048).sub(time.mul(0.12)))).mul(0.5).add(0.5);
  const patchMod = mix(float(0.36), float(1.0), smoothstep(0.22, 0.80, cloudDrift));

  const sunUp = smoothstep(0.05, 0.36, sunDir.y);
  const depthFade = smoothstep(0.05, 0.85, depthM).mul(exp(max(depthM.sub(1.0), float(0)).mul(-0.24)));
  const mask = sunLitMask ? clamp(sunLitMask, 0, 1) : float(1);
  return vec3(cr, cg, cb).mul(depthFade).mul(blurAtten).mul(patchMod).mul(sunUp).mul(mask).mul(strength * 1.08);
}

/**
 * Compute Beer-Lambert water body colour with thin-crest subsurface sunlight scatter and optional bent seabed
 * refraction (`refractTex` is optional: when supplied, bends UV by wave normal & clamps to safe underwater depths).
 */
export function shadeWaterOptics(ctx: {
  world: N;
  Nn: N;
  V: N;
  L: N;
  depth: N;
  ndl: N;
  ambient: N;
  sunColor: N;
  deep: N;
  scatter: N;
  bottom: N;
  lift: N;
  churn: N;
  time: N;
  refractTex?: THREE.Texture | null;
  screenUv?: N;
  extinction?: readonly [number, number, number];
  /** Optional live RGB extinction uniform (`vec3`) so water types swap cleanly without recompiling shaders. */
  extinctionNode?: N;
  /** Optional live caustic intensity scalar uniform. */
  causticGainNode?: N;
  /** Optional `0..1` sunlight visibility mask (0 under quays/rocks/clouds, 1 sunlit). */
  sunLitMask?: (worldXZ: N, depth: N, sunDir: N) => N;
}): N {
  const { world, Nn, V, L, depth, ndl, ambient, sunColor, deep, scatter, bottom, lift, churn, time } = ctx;
  const [er, eg, eb] = ctx.extinction ?? [0.46, 0.14, 0.11];
  const extVec = ctx.extinctionNode ? ctx.extinctionNode.negate() : vec3(-er, -eg, -eb);
  const viewPath = max(depth, float(0)).div(max(V.y.mul(0.75).add(0.25), float(0.25))).toVar();
  const transmittance = exp(extVec.mul(viewPath)).toVar();

  // Thin-crest backlit subsurface scattering: emerald/turquoise sunlight shining through steep wave tops.
  const backDot = pow(clamp(dot(V, L.negate()).mul(0.5).add(0.5), 0, 1), float(3.2));
  const thinMask = lift.mul(lift).mul(clamp(float(1.0).sub(Nn.y).mul(3.4).add(0.18), 0, 1));
  const sss = scatter.mul(sunColor.mul(backDot.mul(1.15).add(ndl.mul(0.32))).add(ambient.mul(0.45))).mul(thinMask);

  // Base in-scattering body + aerated wake churn teal glow.
  const body = deep.mul(ambient.mul(1.55).add(sunColor.mul(ndl).mul(0.48))).add(sss)
    .add(scatter.mul(ambient.add(sunColor.mul(ndl).mul(0.4))).mul(churn).mul(0.72)).toVar();

  // Caustics lit seabed colour (gated off at dim night, deep water > 8 m, & strictly occluded under quay/rock shade).
  const sunStrength = smoothstep(float(0.38), float(0.68), sunColor.g).toVar();
  const cGain = ctx.causticGainNode ? ctx.causticGainNode : float(1.0);
  const caustics = vec3(0).toVar();
  If(sunStrength.greaterThan(0.01).and(cGain.greaterThan(0.01)).and(depth.lessThan(8.5)).and(depth.greaterThan(-0.1)), () => {
    const litMask = ctx.sunLitMask ? ctx.sunLitMask(world.xz, depth, L) : float(1);
    caustics.assign(causticWebNode(world.xz, depth, time, L, 1.0, litMask).mul(sunStrength).mul(cGain));
  });
  const refrUv = vec2(world.x, world.z).add(vec2(Nn.x, Nn.z).mul(clamp(depth.mul(0.42), 0, 0.85)));
  const bedLight = ambient.mul(0.85).add(sunColor.mul(max(L.y, float(0.05)).mul(0.85).add(caustics)));
  let bedCol: N = bottom.mul(bedLight);
  if (ctx.refractTex && ctx.screenUv) {
    const rNode = texture(ctx.refractTex, vec2(0));
    const offset = vec2(Nn.x, Nn.z).mul(clamp(depth.mul(0.014), 0, 0.045));
    const rUv = clamp(ctx.screenUv.add(offset), vec2(0.002, 0.002), vec2(0.998, 0.998));
    // Prepass scene already receives shaded caustics; add only a whisper of refracted chromatic shimmer.
    bedCol = rNode.sample(rUv).rgb.add(bottom.mul(sunColor).mul(caustics.mul(0.08)));
  }
  void refrUv;

  return mix(body, bedCol, clamp(transmittance, vec3(0), vec3(1)).mul(smoothstep(-0.08, 0.08, depth)));
}

/** Convenience TSL helper to inject animated chromatic caustics directly onto submerged seabed, rocks, or hulls. */
export function applySubmergedCaustics(
  baseCol: N,
  worldPos: N,
  waterLevel: number,
  time: N,
  sunDir: N,
  sunColor: N,
  strength = 1.0,
  sunLitMask?: N,
): N {
  const depth = float(waterLevel).sub(worldPos.y);
  const web = causticWebNode(worldPos.xz, depth, time, sunDir, strength, sunLitMask);
  return baseCol.add(sunColor.mul(web).mul(baseCol.mul(0.65).add(vec3(0.35))));
}

/**
 * Water-reflected bounce caustics on structures **beside & overhanging** the water:
 * underside of stone quays/piers, lower boat hulls, and sea-facing coastal boulders/cliffs.
 */
export function applySideBounceCaustics(
  baseCol: N,
  worldPos: N,
  worldNormal: N,
  waterLevel: number,
  time: N,
  sunDir: N,
  sunColor: N,
  strength = 0.55,
  reachM = 1.15,
  sunLitMask?: N,
): N {
  const elev = worldPos.y.sub(waterLevel).toVar();
  // Tight waterline band: strongest within ~0.1–0.6 m above waves, gone above `reachM`.
  const hMask = smoothstep(-0.22, 0.08, elev).mul(float(1).sub(smoothstep(reachM * 0.35, reachM, elev))).toVar();
  // Undersides & vertical sea-facing walls catch subtle upward-bounced caustics; gone in shade!
  const faceMask = clamp(float(1.0).sub(max(worldNormal.y, float(0))), 0, 1).toVar();
  const sunFacing = smoothstep(-0.15, 0.35, dot(worldNormal, sunDir).mul(0.6).add(0.4)).toVar();
  const sunUp = smoothstep(0.12, 0.42, sunDir.y);
  const litMask = sunLitMask ? clamp(sunLitMask, 0, 1) : float(1);
  // Fine, lively, faint shimmering ripple web (never broad static marble streaks!).
  const u = worldPos.x.mul(2.15).add(worldPos.z.mul(1.15)).add(elev.mul(1.4));
  const v = worldPos.z.mul(2.05).sub(worldPos.x.mul(1.05)).sub(elev.mul(1.2));
  const w1 = sin(u.mul(1.95).add(time.mul(2.75)).add(cos(v.mul(1.85).sub(time.mul(2.05)))));
  const w2 = sin(v.mul(2.35).sub(time.mul(2.30)).add(cos(u.mul(1.75).add(time.mul(1.85)))));
  const net = pow(clamp(float(1.0).sub(abs(w1.add(w2)).mul(0.58)), 0, 1), float(4.2));
  const shimmer = net.mul(vec3(0.74, 0.96, 1.0)).mul(sunColor).mul(hMask).mul(faceMask).mul(sunFacing).mul(sunUp).mul(litMask).mul(strength * 0.42);
  return baseCol.add(shimmer.mul(baseCol.mul(0.45).add(vec3(0.55))));
}
