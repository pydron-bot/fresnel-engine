/**
 * Unified TSL world-space weathering shader layered on `src/experimental/materialsShelf/recipes.ts`.
 *
 * Drives ALL SIX aging rules in ONE clean node graph with ZERO extra textures:
 *   1. Rain streaks dripping vertically below sills, cornices & eaves
 *   2. Damp-shade moss creeping upward on shaded/north faces & wet piers
 *   3. Ferric oxide rust bleeding vertically below bolts, rivets & car wheel wells/rockers
 *   4. UV sun-fade bleaching paint/brick/wood on the sunny side (`dot(N, sunDir)`)
 *   5. Soot plume darkening above chimneys, exhausts, fires & bridge soffits
 *   6. Settled mineral dust on upward ledges **washed cleanly off by rain**!
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, float, Fn, max, mix, mx_noise_float, normalWorld, positionWorld,
  pow, smoothstep, texture, uniform, uv, vec2, vec3, vertexColor,
} from 'three/tsl';
import { getMaterialRecipe } from '../materialsShelf/recipes';
import { defaultSusceptibilityForRecipe } from './rules';
import type { SurfaceSusceptibility, WeatheringProfile } from './types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface WeatheringUniformPack {
  readonly uRainStreaks: N & { value: number };
  readonly uMoss: N & { value: number };
  readonly uRust: N & { value: number };
  readonly uSunFade: N & { value: number };
  readonly uSoot: N & { value: number };
  readonly uDust: N & { value: number };
  readonly uRainWash: N & { value: number };
  readonly uSunDir: N & { value: THREE.Vector3 };
  readonly uAgeNorm: N & { value: number };
  applyProfile(p: WeatheringProfile): void;
}

export function createWeatheringUniforms(): WeatheringUniformPack {
  const uRainStreaks = uniform(0);
  const uMoss = uniform(0);
  const uRust = uniform(0);
  const uSunFade = uniform(0);
  const uSoot = uniform(0);
  const uDust = uniform(0);
  const uRainWash = uniform(0.7);
  const uSunDir = uniform(new THREE.Vector3(0.68, 0.56, 0.47).normalize());
  const uAgeNorm = uniform(0);

  return {
    uRainStreaks,
    uMoss,
    uRust,
    uSunFade,
    uSoot,
    uDust,
    uRainWash,
    uSunDir,
    uAgeNorm,
    applyProfile(p) {
      uRainStreaks.value = p.rainStreaks;
      uMoss.value = p.moss;
      uRust.value = p.rust;
      uSunFade.value = p.sunFade;
      uSoot.value = p.soot;
      uDust.value = p.dust;
      uRainWash.value = p.rainWash;
      uSunDir.value.set(p.sunDir[0], p.sunDir[1], p.sunDir[2]).normalize();
      uAgeNorm.value = p.ageNorm;
    },
  };
}

const n2 = (p: N): N => clamp(mx_noise_float(p).mul(0.68).add(0.5), float(0.0), float(1.0));

export interface WeatheredMatOptions {
  /** Base recipe ID from `src/experimental/materialsShelf/recipes.ts`. */
  recipeId: string;
  /** Optional hex color override (keeps recipe roughness/metalness/susceptibility). */
  color?: number;
  /** Optional custom albedo map (e.g., procedural brick courses, asphalt, window facade). */
  map?: THREE.Texture;
  /** Read vertex colors (for Job 151 curved spline vehicles & multi-part assets). */
  useVertexColors?: boolean;
  /** Override material susceptibility profile. */
  susceptibility?: Partial<SurfaceSusceptibility>;
  /** Reference base elevation (m) for ground splash, lower-rocker rust & creekside moss. */
  groundY?: number;
  /** Localized Y height (m) of window sill / drip line (rain streaks anchor beneath this height!). */
  dripLineY?: number;
  /** Localized bolt / rivet / seam Y band (m) where rust tears bleed downward. */
  rustBandY?: number;
  /** World-space XZ+Y soot emitter anchor (chimney top, under-bridge deck, tailpipe). */
  sootOrigin?: [number, number, number];
  /** Soot plume horizontal radius (m). */
  sootRadius?: number;
  /** Use lighter 1-octave math for mobile (`phone` tier). */
  phone?: boolean;
  side?: THREE.Side;
  roughnessOverride?: number;
  metalnessOverride?: number;
}

export function makeWeatheredMaterial(
  pack: WeatheringUniformPack,
  opts: WeatheredMatOptions,
): THREE.MeshStandardNodeMaterial {
  const recipe = getMaterialRecipe(opts.recipeId) ?? getMaterialRecipe('concrete')!;
  const def = defaultSusceptibilityForRecipe(recipe.id);
  const sus = { ...def, ...(opts.susceptibility ?? {}) };

  const mat = new THREE.MeshStandardNodeMaterial();
  const baseHex = opts.color ?? recipe.baseColor;
  mat.color = new THREE.Color(baseHex);
  mat.roughness = opts.roughnessOverride ?? recipe.roughness;
  mat.metalness = opts.metalnessOverride ?? recipe.metalness;
  if (opts.side !== undefined) mat.side = opts.side;
  if (opts.map) mat.map = opts.map;
  if (opts.useVertexColors) mat.vertexColors = true;

  const uBaseCol = uniform(new THREE.Color(baseHex));
  const uBaseRough = float(opts.roughnessOverride ?? recipe.roughness);
  const uBaseMetal = float(opts.metalnessOverride ?? recipe.metalness);
  const uGroundY = float(opts.groundY ?? 0.0);
  const uDripY = float(opts.dripLineY ?? 999.0);
  const uHasDrip = float(opts.dripLineY !== undefined ? 1.0 : 0.0);
  const uRustY = float(opts.rustBandY ?? 0.65);
  const uSootOrg = vec3(...(opts.sootOrigin ?? [0, -999, 0]));
  const uHasSoot = float(opts.sootOrigin ? 1.0 : 0.0);
  const uSootRad = float(opts.sootRadius ?? 2.2);

  const gStreak = float(sus.streakGain);
  const gMoss = float(sus.mossGain);
  const gRust = float(sus.rustGain);
  const gFade = float(sus.fadeGain);
  const gSoot = float(sus.sootGain);
  const gDust = float(sus.dustGain);

  const isPhone = !!opts.phone;

  // Compute weathered albedo, roughness & metalness in world space!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).colorNode = Fn(() => {
    const wp = positionWorld.toVar();
    const wn = normalWorld.normalize().toVar();
    const h = wp.y.sub(uGroundY);

    let baseNode: N = vec3(uBaseCol.r, uBaseCol.g, uBaseCol.b);
    if (opts.useVertexColors) baseNode = baseNode.mul(vertexColor().rgb);
    if (opts.map) baseNode = baseNode.mul(texture(opts.map, uv()).rgb);
    const col = baseNode.toVar();

    // Shared cheap noise octaves (world-space meters -> zero stretching across objects!)
    const streakUv = vec2(wp.x.add(wp.z).mul(2.15), wp.y.mul(0.28));
    const nStreak = isPhone
      ? n2(streakUv)
      : n2(streakUv).mul(0.65).add(n2(streakUv.mul(2.4).add(vec2(7.3, 1.9))).mul(0.35));
    const nPatch = isPhone
      ? n2(wp.xz.mul(0.85).add(wp.y.mul(0.42)))
      : n2(wp.xz.mul(0.85).add(wp.y.mul(0.42))).mul(0.60).add(n2(wp.xy.mul(2.35).add(wp.z.mul(1.7))).mul(0.40));
    const nFine = n2(wp.xz.mul(5.2).add(wp.y.mul(3.9)));

    const nDotSun = max(float(0.0), dot(wn, pack.uSunDir));
    const shadeMask = clamp(float(1.0).sub(nDotSun.mul(0.95)), float(0.0), float(1.0));
    const vertMask = clamp(float(1.0).sub(abs(wn.y).mul(0.88)), float(0.0), float(1.0));
    const upMask = clamp(wn.y.mul(0.88).add(0.12), float(0.0), float(1.0));
    const lowDamp = float(1.0).sub(smoothstep(float(0.1), float(3.2), h));

    // 1. UV sun-fade on sunny side (chalky desaturated bleach)
    const luma = dot(col, vec3(0.299, 0.587, 0.114));
    const fadedTarget = mix(vec3(luma, luma, luma), vec3(0.92, 0.87, 0.79), float(0.48));
    const fadeAmt = clamp(pack.uSunFade.mul(gFade).mul(pow(nDotSun, float(0.7))).mul(nPatch.mul(0.35).add(0.65)).mul(0.92), float(0.0), float(0.84));
    col.assign(mix(col, fadedTarget, fadeAmt));

    // 2. Rain streaks dripping beneath sills, eaves & cornices (gravity-stretched!)
    const underDrip = mix(
      float(1.0),
      smoothstep(uDripY.add(0.15), uDripY.sub(0.15), wp.y).mul(smoothstep(uDripY.sub(3.8), uDripY.sub(0.4), wp.y)).add(0.28),
      uHasDrip,
    );
    const streakMask = clamp(
      pack.uRainStreaks.mul(gStreak).mul(vertMask).mul(underDrip).mul(smoothstep(float(0.36), float(0.76), nStreak)).mul(0.82),
      float(0.0),
      float(0.85),
    );
    col.assign(mix(col, vec3(0.11, 0.10, 0.085), streakMask));

    // 3. Damp-shade moss creeping upward on shady/north faces & creekside piers
    const mossBase = shadeMask.mul(max(lowDamp, upMask.mul(0.82))).mul(smoothstep(float(0.34), float(0.74), nPatch.mul(0.75).add(nFine.mul(0.25))));
    const mossAmt = clamp(pack.uMoss.mul(gMoss).mul(mossBase).mul(1.45), float(0.0), float(0.92));
    const mossCol = mix(vec3(0.11, 0.19, 0.07), vec3(0.22, 0.30, 0.10), nFine);
    col.assign(mix(col, mossCol, mossAmt));

    // 4. Ferric-oxide rust bleeding vertically downward from bolts, girders & car rockers
    const bandDist = abs(wp.y.sub(uRustY));
    const nearBand = float(1.0).sub(smoothstep(float(0.08), float(0.95), bandDist));
    const dripDown = smoothstep(float(0.32), float(0.74), nStreak).mul(lowDamp.mul(0.65).add(nearBand.mul(0.95)));
    const rustMask = clamp(
      pack.uRust.mul(gRust).mul(max(nearBand.mul(smoothstep(float(0.28), float(0.70), nPatch)), dripDown.mul(0.9))).mul(1.18),
      float(0.0),
      float(0.92),
    );
    const rustCol = mix(vec3(0.30, 0.10, 0.03), vec3(0.72, 0.27, 0.08), nFine);
    col.assign(mix(col, rustCol, rustMask));

    // 5. Soot darkening over chimney, exhaust, fire vents & bridge undersides
    const sDistXZ = wp.xz.sub(uSootOrg.xz).length();
    const sHeight = wp.y.sub(uSootOrg.y);
    const plume = float(1.0).sub(smoothstep(float(0.25), uSootRad, sDistXZ))
      .mul(smoothstep(float(-0.6), float(0.25), sHeight))
      .mul(float(1.0).sub(smoothstep(float(1.2), float(4.8), sHeight)))
      .mul(uHasSoot);
    const roofSoot = smoothstep(float(-0.2), float(-0.8), wn.y).mul(0.38);
    const sootAmt = clamp(pack.uSoot.mul(gSoot).mul(max(plume, roofSoot)).mul(nPatch.mul(0.45).add(0.55)).mul(1.15), float(0.0), float(0.92));
    col.assign(mix(col, vec3(0.055, 0.048, 0.045), sootAmt));

    // 6. Settled mineral dust on upward ledges (washed clean along rain-streak channels!)
    const rainClean = float(1.0).sub(pack.uRainWash.mul(smoothstep(float(0.45), float(0.78), nStreak)).mul(0.75));
    const dustAmt = clamp(pack.uDust.mul(gDust).mul(upMask).mul(rainClean).mul(nPatch.mul(0.4).add(0.6)).mul(0.76), float(0.0), float(0.78));
    col.assign(mix(col, vec3(0.56, 0.49, 0.39), dustAmt));

    return col;
  })();

  // Roughness grows chalky/matte under fade, rust, moss, soot & dust!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).roughnessNode = Fn(() => {
    const wn = normalWorld.normalize();
    const nDotSun = max(float(0.0), dot(wn, pack.uSunDir));
    const upMask = clamp(wn.y.mul(0.88).add(0.12), float(0.0), float(1.0));
    const rAdd = pack.uSunFade.mul(gFade).mul(nDotSun).mul(0.42)
      .add(pack.uRust.mul(gRust).mul(0.46))
      .add(pack.uMoss.mul(gMoss).mul(float(1.0).sub(nDotSun)).mul(0.45))
      .add(pack.uDust.mul(gDust).mul(upMask).mul(0.38))
      .add(pack.uSoot.mul(gSoot).mul(0.28));
    return clamp(uBaseRough.add(rAdd), float(0.08), float(0.98));
  })();

  // Rust kills metalness cleanly (`1.0` brushed steel -> `0.08` oxidized ferric crust)!
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (mat as any).metalnessNode = Fn(() => {
    const rustKill = clamp(pack.uRust.mul(gRust).mul(1.05), float(0.0), float(0.92));
    return clamp(uBaseMetal.mul(float(1.0).sub(rustKill)), float(0.0), float(1.0));
  })();

  return mat;
}
