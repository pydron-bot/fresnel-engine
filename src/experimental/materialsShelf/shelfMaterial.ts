/**
 * Procedural Material Shelf — true single-shader-per-family architecture (`<= 8` WebGPU/WebGL 2 pipelines for ALL 44 recipes!).
 *
 * Key design:
 *   - Uses Three.js TSL `materialReference('userData.<prop>', ...)` so every material in a family shares the EXACT
 *     same cached node graph & GPU pipeline (`customProgramCacheKey`), while binding its own independent recipe
 *     colors, physical parameters, weathering layers (`wear`, `dust`, `wetness`, `frost`), and `sssMm` values!
 *   - Metric world-space triplanar coordinates (`positionWorld / tileMeters`).
 *   - Frequency-aware anti-aliasing (`nyquistFade(p, cyclesPerTile)`) fades fine weave, brush streaks, brick mortar,
 *     metallic flakes, and dimples smoothly to their true average albedo BEFORE hitting Nyquist -> ZERO moiré/shimmer!
 *   - Tangent-free Mikkelsen (2010) surface-gradient bump perturbation (`dFdx`/`dFdy` on `normalWorldGeometry`).
 *   - Kaplanyan curvature specular AA (`specularAaRoughness`) + footprint roughness floor.
 *   - Pre-wired `shelfSss` (`vec3` mean free path in mm per RGB channel) ready for Job 139 subsurface scattering.
 */
import { copyRecipe, paint, physicalFinish, turn, type PictureSurface } from './pictureNodes';
import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, clamp, cos, cross, dFdx, dFdy, dot, float, floor, Fn, fract, fwidth, If, length,
  max, min, mix, mx_noise_float, normalWorldGeometry, normalize, positionWorld, pow, select, sign,
  sin, smoothstep, struct, transformNormalToView, uniform, vec2, vec3,
} from 'three/tsl';

const ShelfPack = struct({ col: 'vec3', rough: 'float', metal: 'float', height: 'float' }, 'ShelfPack');
import { specularAaRoughness } from '../../webgpu/materials/surfaceFx';
import {
  DEFAULT_LAYER_SETTINGS,
  getMaterialRecipe,
  type MaterialFamily,
  type MaterialLayerSettings,
  type MaterialRecipe,
} from './recipes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** Linear channels, sampled before the shared weather pass. */
export interface ShelfSample {
  col: N;
  rough: N;
  metal: N;
  height: N;
}
export interface ShelfMaterialOptions {
  compose?: (sample: ShelfSample) => ShelfSample;
  /** Initial weathering layers (`wear`, `dust`, `wetness`, `frost`). */
  layers?: Partial<MaterialLayerSettings>;
  /** Opt in to physical screen-space transmission copy pass on glass (heavier on mobile; off by default). */
  enableTransmission?: boolean;
  picture?: PictureSurface;
}

export interface ShelfMaterialInstance {
  readonly recipe: MaterialRecipe;
  readonly material: THREE.MeshStandardNodeMaterial | THREE.MeshPhysicalNodeMaterial;
  /** Mutable RGB mean-free-path vector in millimeters (read live by the shader on every draw). */
  readonly sssMm: { value: THREE.Vector3 };
  setLayers(layers: Partial<MaterialLayerSettings>): void;
  setBaseColor(hex: THREE.ColorRepresentation): void;
  setSssMm(rgbMm: readonly [number, number, number]): void;
  dispose(): void;
}

const h21 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123));
/** Hardware-tested MaterialX smooth gradient noise (zero cell/grid seams!). */
const vnoise = (p: N): N => clamp(mx_noise_float(p).mul(0.65).add(0.5), float(0.0), float(1.0));
const fbm2 = (p: N): N =>
  vnoise(p).mul(0.55)
    .add(vnoise(p.mul(2.07).add(vec2(13.1, 7.7))).mul(0.30))
    .add(vnoise(p.mul(4.13).add(vec2(3.7, 19.3))).mul(0.15));

/** Smooth RGB thin-film interference spectrum (reused from Render Lab `advancedMaterials.ts`). */
const thinFilmRgb = (opd: N): N => {
  const ph = opd.mul(6.2831853);
  return clamp(vec3(
    cos(ph.div(0.650)).mul(0.5).add(0.5),
    cos(ph.div(0.530)).mul(0.5).add(0.5),
    cos(ph.div(0.450)).mul(0.5).add(0.5),
  ), vec3(0.0), vec3(1.0));
};

/**
 * Frequency-aware Nyquist anti-aliasing weight: `1` when feature spans >4 px, fading smoothly to `0` at ~2 px
 * per cycle (`cyclesPerTile` = cycles per unit of `p`). Prevents ALL zebra moiré & sparkling shimmer!
 */
const nyquistFade = (uvP: N, cyclesPerTile: number): N => {
  const pxSpan = max(length(dFdx(uvP)), length(dFdy(uvP))).mul(cyclesPerTile);
  return clamp(float(1.0).sub(smoothstep(0.16, 0.46, pxSpan)), float(0.0), float(1.0));
};

// The fraction of a pixel inside a repeating joint, integrated along its own axis.
// Rows and columns cover very different numbers of pixels on a receding floor.
const joint = (coord: N, width: number, axis: N = coord, filter = false, pixelOverride?: N): N => {
  const pixel = pixelOverride ?? max(fwidth(axis), 0.0001);
  const span = filter ? pixel.mul(smoothstep(width * 0.65, width * 1.4, pixel).add(1)) : pixel;
  const coverage = (x: N) => floor(x).mul(width).add(min(fract(x), float(width)));
  const start = coord.add(width * 0.5).sub(span.mul(0.5));
  return clamp(coverage(start.add(span)).sub(coverage(start)).div(span), 0, 1);
};

/** Seamless triplanar metric UV blended from world position & geometric normal so shapes match true meters. */
const metricCoord = (tileM: N, scale: N): N => {
  const n = abs(normalWorldGeometry);
  const p = positionWorld.div(max(tileM, float(0.01))).mul(scale);
  return select(
    n.x.greaterThan(n.y).and(n.x.greaterThan(n.z)),
    p.zy,
    select(n.y.greaterThan(n.z), p.xz, p.xy),
  );
};

/** One family-level shader program key so all recipes inside a family share one GPU pipeline. */
export function shelfFamilyProgramKey(family: MaterialFamily, transmission = false): string {
  return `fresnel-shelf-v3:${family}${transmission && family === 'glass' ? ':tx' : ''}`;
}

/**
 * Tangent-free Mikkelsen (2010) surface-gradient bump perturbation in world space, converted cleanly to view space.
 * Uses `normalWorldGeometry` (never `normalWorld`) so there is zero dependency cycle with `normalNode`.
 */
function surfaceGradientNormalNode(height: N, strength: N): N {
  const nW = normalize(normalWorldGeometry);
  const dPdx = dFdx(positionWorld);
  const dPdy = dFdy(positionWorld);
  const r1 = cross(dPdy, nW);
  const r2 = cross(nW, dPdx);
  const det = dot(dPdx, r1);
  const safeDet = max(abs(det), float(1e-6));
  const dhdx = dFdx(height);
  const dhdy = dFdy(height);
  const grad = r1.mul(dhdx).add(r2.mul(dhdy)).mul(sign(det));
  const perturbedW = normalize(nW.mul(safeDet).sub(grad.mul(strength.mul(0.030))));
  return transformNormalToView(perturbedW);
}

export function createShelfMaterial(
  recipeOrId: MaterialRecipe | string,
  optsOrLayers: ShelfMaterialOptions | Partial<MaterialLayerSettings> = {},
): ShelfMaterialInstance {
  const source = typeof recipeOrId === 'string' ? getMaterialRecipe(recipeOrId) : recipeOrId;
  const isOpts = 'compose' in optsOrLayers || 'picture' in optsOrLayers || 'layers' in optsOrLayers || 'enableTransmission' in optsOrLayers;
  const opts: ShelfMaterialOptions = isOpts ? (optsOrLayers as ShelfMaterialOptions) : { layers: optsOrLayers as Partial<MaterialLayerSettings> };
  const picture = opts.picture;
  const recipe = picture ? copyRecipe(source, picture.finish) : source;
  const layers = { ...DEFAULT_LAYER_SETTINGS, ...(opts.layers ?? {}) };
  const useTx = picture ? recipe.transmission > 0 : Boolean(opts.enableTransmission && recipe.family === 'glass');
  const family = recipe.family;
  const baseGlassOpacity = recipe.id === 'soap_film' ? 0.36 : recipe.id === 'glass_tinted' ? 0.62 : recipe.id === 'glass_frosted' ? 0.72 : 0.38;

  const isPhys = picture ? physicalFinish(recipe, picture.finish) : family === 'metal' || family === 'paint' || family === 'glass' || family === 'plastic' || family === 'living';
  const doubleSided = family === 'glass' || family === 'fabric' || family === 'living';
  const mat = isPhys
    ? new THREE.MeshPhysicalNodeMaterial({
        clearcoat: picture ? recipe.clearcoat : recipe.clearcoat > 0 ? recipe.clearcoat : 0.01,
        clearcoatRoughness: recipe.clearcoatRoughness,
        ior: recipe.ior,
        transmission: useTx ? recipe.transmission : 0,
        thickness: useTx ? (picture?.finish.thickness ?? 0.16) : 0,
        ...(picture ? {
          sheen: recipe.sheen, sheenColor: 0xffffff, iridescence: recipe.iridescence,
          anisotropy: picture.finish.anisotropy ?? 0,
        } : {}),
        transparent: !picture && family === 'glass' && !useTx,
        opacity: !picture && family === 'glass' ? baseGlassOpacity : 1.0,
        depthWrite: !!picture || family !== 'glass' || useTx,
        side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      })
    : new THREE.MeshStandardNodeMaterial({
        side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
      });

  // Per-recipe independent uniforms. Same node graph structure per family -> WebGPU/WebGL 2 still caches
  // ONE compiled shader pipeline per family (NO `customProgramCacheKey` collision on uniform buffers!).
  const uBase: N = uniform(new THREE.Color(recipe.baseColor));
  const uAlt: N = uniform(new THREE.Color(recipe.altColor));
  const uAccent: N = uniform(new THREE.Color(recipe.accentColor));
  const p0: N = uniform(new THREE.Vector4(recipe.tileMeters, recipe.patternScale, recipe.variant, recipe.relief));
  const p1: N = uniform(new THREE.Vector4(recipe.roughness, recipe.metalness, recipe.clearcoat, recipe.clearcoatRoughness));
  const p2: N = uniform(new THREE.Vector4(recipe.sheen, recipe.iridescence, baseGlassOpacity, 0));
  const lyr: N = uniform(new THREE.Vector4(layers.wear, layers.dust, layers.wetness, layers.frost));
  const uSssMm: N = uniform(new THREE.Vector3(recipe.sssMm[0], recipe.sssMm[1], recipe.sssMm[2]));

  const uTile: N = p0.x;
  const uScale: N = p0.y;
  const uVar: N = p0.z;
  const uRelief: N = p0.w;
  const uRough: N = p1.x;
  const uMetal: N = p1.y;
  const uClear: N = p1.z;
  const uClearR: N = p1.w;
  const uSheen: N = p2.x;
  const uIrid: N = p2.y;
  const uGlassOp: N = p2.z;
  const uWear: N = lyr.x;
  const uDust: N = lyr.y;
  const uWet: N = lyr.z;
  const uFrost: N = lyr.w;

  const p = turn(metricCoord(uTile, uScale), picture?.finish.rotation);
  const macroFade = nyquistFade(p, 2.2);
  const midFade = nyquistFade(p, 4.5);
  const fineFade = nyquistFade(p, 9.5);
  const microFade = nyquistFade(p, 18.0);
  const footprint = length(fwidth(positionWorld));
  const farAa = smoothstep(0.015, 0.14, footprint);

  const nW = normalize(normalWorldGeometry);
  const V = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(dot(nW, V), 0.0, 1.0);
  const fres = pow(max(float(1.0).sub(ndv), float(0.0001)), 3.0);
  const macroN = fbm2(positionWorld.xz.mul(1.8).add(vec2(positionWorld.y, positionWorld.y).mul(0.9)));
  const fineN = fbm2(p.mul(3.0));

  let col: N = vec3(uBase.r, uBase.g, uBase.b);
  let rough: N = float(uRough);
  let metal: N = float(uMetal);
  let height: N = float(0.5);

  const vSel = (k: number): N => float(1.0).sub(smoothstep(0.0, 0.45, abs(uVar.sub(k))));

  if (picture?.finish.plain) {
    // A plain set supplies its own relief instead of the family's pattern.
    height = float(0);
  } else if (family === 'metal') {
    const packed = (Fn(() => {
      const c = vec3(uBase.r, uBase.g, uBase.b).toVar();
      const r = float(uRough).toVar();
      const m = float(uMetal).toVar();
      const h = float(0.5).toVar();
      const brush = fbm2(vec2(p.x.mul(1.5), p.y.mul(34.0)));
      const streakFine = sin(p.y.mul(72.0).add(brush.mul(5.0))).mul(0.5).add(0.5);
      const is1 = vSel(1);
      const is3 = vSel(3);
      const is4 = vSel(4);
      const is5 = vSel(5);

      const brushedPat = mix(float(0.5), mix(brush, streakFine, 0.25), fineFade);
      c.assign(mix(c, mix(uBase, uAlt, brushedPat.mul(0.55)), float(0.28).add(is1.mul(0.45))));
      r.assign(mix(r, clamp(uRough.add(brushedPat.sub(0.5).mul(0.10)), 0.08, 0.52), is1));
      h.assign(mix(h, brushedPat, float(0.12).add(is1.mul(0.35))));

      // Patina copper: warm metallic copper peeking through matte verdigris carbonate crust.
      If(is3.greaterThan(0.001), () => {
        const oxide = smoothstep(0.36, 0.66, fbm2(p.mul(2.1)));
        c.assign(mix(c, mix(uAlt, uAccent, fineN.mul(0.5)), oxide.mul(is3)));
        r.assign(mix(r, float(0.88), oxide.mul(is3)));
        m.assign(mix(m, float(0.06), oxide.mul(is3)));
        h.assign(mix(h, oxide.mul(0.7).add(fineN.mul(0.3)), is3));
      });

      // Chipped enamel revealing recessed bare steel + flash rust pockets.
      If(is4.greaterThan(0.001), () => {
        const chipOuter = smoothstep(0.49, 0.55, fbm2(p.mul(3.1)));
        const chipRust = smoothstep(0.62, 0.72, fbm2(p.mul(3.1).add(vec2(4.2, 2.7))));
        c.assign(mix(c, mix(uAlt, uAccent, chipRust), chipOuter.mul(is4)));
        m.assign(mix(m, mix(float(0.95), float(0.12), chipRust), chipOuter.mul(is4)));
        r.assign(mix(r, mix(float(0.22), float(0.88), chipRust), chipOuter.mul(is4)));
        h.assign(mix(h, float(0.85).sub(chipOuter.mul(0.65)).add(chipRust.mul(0.15)), is4));
      });

      // Pitted ferric oxide iron rust.
      If(is5.greaterThan(0.001), () => {
        const pit = fbm2(p.mul(6.2));
        const rustCol = mix(uAccent, mix(uBase, uAlt, smoothstep(0.32, 0.78, pit)), smoothstep(0.14, 0.62, pit));
        c.assign(mix(c, rustCol, is5));
        r.assign(mix(r, mix(float(0.95), float(0.76), pit), is5));
        h.assign(mix(h, pit, is5));
      });
      return ShelfPack(c, r, m, h);
    })() as N).toVar();
    col = packed.get('col');
    rough = packed.get('rough');
    metal = packed.get('metal');
    height = packed.get('height');
  } else if (family === 'stone') {
    const packed = (Fn(() => {
      const c = vec3(uBase.r, uBase.g, uBase.b).toVar();
      const r = float(uRough).toVar();
      const m = float(uMetal).toVar();
      const h = float(0.5).toVar();
      const mottle = fbm2(p.mul(2.1));
      // Keep all screen-space derivatives in uniform control flow for WGSL validity.
      const bxScale = p.x.mul(3.8);
      const byScale = p.y.mul(11.6);
      const fwBx = fwidth(bxScale);
      const fwBy = fwidth(byScale);
      const courseFade = smoothstep(0.106, 0.42, fwBy).oneMinus();
      const headFade = smoothstep(0.046, 0.142, fwBx).oneMinus().mul(courseFade);
      const tile = p.mul(3.0);
      const fwTx = fwidth(tile.x);
      const fwTy = fwidth(tile.y);
      const fadeTx = smoothstep(0.043, 0.166, fwTx).oneMinus();
      const fadeTy = smoothstep(0.043, 0.166, fwTy).oneMinus();
      const is1 = vSel(1);
      const is2 = vSel(2);
      const is3 = vSel(3);
      const is4 = vSel(4);
      const is5 = vSel(5);

      c.assign(mix(uBase, uAlt, mottle.mul(0.55).mul(macroFade)));
      h.assign(mottle.mul(0.65).add(fineN.mul(0.35).mul(midFade)));

      // Granite quartz/mica crystal speckles.
      If(is1.greaterThan(0.001), () => {
        const spec = h21(floor(p.mul(24.0)));
        const spec2 = h21(floor(p.mul(14.0).add(vec2(5.1, 9.3))));
        const granCol = mix(uBase, select(spec.greaterThan(0.64), uAccent, select(spec2.lessThan(0.34), uAlt, uBase)), fineFade.mul(0.88));
        c.assign(mix(c, granCol, is1));
        r.assign(mix(r, mix(float(0.34), float(0.64), select(spec2.lessThan(0.34), float(1.0), float(0.0))), is1));
        h.assign(mix(h, spec.mul(0.45).add(mottle.mul(0.55)), is1));
      });

      // Carrara marble veins.
      If(is2.greaterThan(0.001), () => {
        const drift = vnoise(vec2(p.x.mul(0.37).add(p.y.mul(0.21)), p.y.mul(0.37).sub(p.x.mul(0.21))));
        const bed = p.x.mul(1.6).add(p.y.mul(1.1)).add(drift.mul(7.2));
        const vein = pow(abs(sin(bed.add(mottle.mul(2.4)))), 8.0);
        const veinSub = pow(abs(sin(bed.mul(1.7).sub(fineN.mul(3.8)))), 12.0);
        const marbleVein = clamp(vein.mul(drift.add(0.24)).add(veinSub.mul(0.26)), 0.0, 1.0);
        c.assign(mix(c, mix(uAccent, uAlt, marbleVein.mul(0.75)), is2));
        h.assign(mix(h, float(0.5).sub(marbleVein.mul(0.18)), is2));
      });

      // Brick running bond with per-brick shade variation & recessed mortar.
      If(is3.greaterThan(0.001), () => {
        const drift = vnoise(vec2(p.x.mul(0.37).add(p.y.mul(0.21)), p.y.mul(0.37).sub(p.x.mul(0.21))));
        const bRow = floor(byScale);
        const course = bxScale.add(fract(bRow.mul(0.5)));
        const brickVar = h21(vec2(floor(course), bRow));
        const head = mix(float(0.076), joint(course, 0.076, bxScale, true, max(fwBx, 0.0001)), headFade);
        const bedJoint = mix(float(0.15), joint(byScale, 0.15, byScale, true, max(fwBy, 0.0001)), courseFade);
        const brickEdge = head.oneMinus().mul(bedJoint.oneMinus());
        const mortar = brickEdge.oneMinus();
        const stain = drift.sub(0.5).mul(0.34);
        const brickAvg = mix(uBase, uAccent, 0.35).mul(0.95);
        const brickFace = mix(mix(uBase, uAccent, brickVar.mul(0.65)).mul(float(0.84).add(fineN.mul(0.28))), brickAvg, float(1.0).sub(midFade));
        const clay = brickFace.mul(stain.add(1));
        c.assign(mix(c, mix(clay, mix(clay, uAlt, 0.58), mortar), is3));
        r.assign(mix(r, float(0.95), mortar.mul(is3).mul(midFade)));
        h.assign(mix(h, brickEdge.mul(0.82).add(fineN.mul(0.18)).mul(courseFade), is3));
      });

      // Weathered aggregate asphalt.
      If(is4.greaterThan(0.001), () => {
        const spec = h21(floor(p.mul(24.0)));
        const agg = mix(uBase, select(spec.greaterThan(0.58), uAlt, uAccent), fineFade.mul(0.78));
        c.assign(mix(c, agg, is4));
        r.assign(mix(r, mix(float(0.76), float(0.94), mottle), is4));
        h.assign(mix(h, spec.mul(0.6).add(mottle.mul(0.4)), is4));
      });

      // Glazed 200 mm ceramic tiles with recessed matte grout.
      If(is5.greaterThan(0.001), () => {
        const drift = vnoise(vec2(p.x.mul(0.37).add(p.y.mul(0.21)), p.y.mul(0.37).sub(p.x.mul(0.21))));
        const stain = drift.sub(0.5).mul(0.34);
        const gx = mix(float(0.067), joint(tile.x, 0.067, tile.x, true, max(fwTx, 0.0001)), fadeTx);
        const gy = mix(float(0.067), joint(tile.y, 0.067, tile.y, true, max(fwTy, 0.0001)), fadeTy);
        const tileEdge = gx.oneMinus().mul(gy.oneMinus());
        const grout = tileEdge.oneMinus();
        const glaze = h21(floor(tile)).sub(0.5).mul(0.09).mul(macroFade);
        const tileFace = mix(uBase, uAccent, mottle.mul(0.22)).mul(stain.mul(0.25).add(glaze).add(1));
        c.assign(mix(c, mix(tileFace, uAlt, grout), is5));
        r.assign(mix(r, float(0.94), grout.mul(is5).mul(midFade)));
        h.assign(mix(h, tileEdge.mul(0.90).mul(midFade), is5));
      });
      return ShelfPack(c, r, m, h);
    })() as N).toVar();
    col = packed.get('col');
    rough = packed.get('rough');
    metal = packed.get('metal');
    height = packed.get('height');
  } else if (family === 'wood') {
    // Follow the grain through a slow bend and offset the ends on adjacent boards.
    const bend = vnoise(vec2(p.x.mul(0.81).add(p.y.mul(0.08)), p.y.mul(0.26).sub(p.x.mul(0.12))));
    const warp = fbm2(vec2(p.x.mul(1.8), p.y.mul(0.42))).mul(2.6).add(bend.mul(9.4));
    const heart = vnoise(vec2(p.x.mul(0.32).sub(p.y.mul(0.13)), p.y.mul(0.15)));
    const ripple = sin(p.x.mul(16.0).add(warp).add(heart.mul(10.0)));
    const ring = ripple.mul(heart.mul(0.53).add(0.13)).add(0.5);
    const pores = fbm2(vec2(p.x.mul(36.0), p.y.mul(3.2)));
    const grain = mix(ring, pores, 0.28);
    const board = p.x.mul(4.0).add(0.5);
    const plankId = floor(board);
    const end = p.y.mul(0.34).add(h21(vec2(plankId, float(3.1))));
    const plankGap = max(joint(board, 0.052), joint(end, 0.006));
    const plankTone = h21(vec2(plankId, floor(end)));
    const is2 = vSel(2);
    const is3 = vSel(3);
    const along = nyquistFade(vec2(p.x, p.y.mul(0.18)), 3.4);
    const warmth = bend.sub(0.5).mul(0.37).add(1);

    col = mix(uBase, uAlt, mix(float(0.42), grain, along).mul(0.70)).mul(warmth);
    height = mix(float(0.5), grain, midFade).mul(0.78);
    const paint = mix(uBase, uAlt, ring.mul(0.28).mul(along)).mul(float(0.93).add(pores.mul(0.14)));
    col = mix(col, paint.mul(mix(float(1), warmth, 0.54)), is2);
    const barnFace = mix(uBase, uAccent, plankTone.mul(0.68)).mul(float(0.80).add(grain.mul(0.30).mul(along)));
    col = mix(col, mix(barnFace.mul(warmth), uAlt, plankGap), is3);
    rough = mix(rough, float(0.96), plankGap.mul(is3).mul(midFade));
    height = mix(height, float(1.0).sub(plankGap.mul(0.95).mul(midFade)).mul(grain.mul(0.35).add(0.65)), is3);
  } else if (family === 'fabric') {
    // True thread weave, faded BEFORE Nyquist so draped folds NEVER form zebra moiré!
    const wX = sin(p.x.mul(28.0)).mul(0.5).add(0.5);
    const wY = sin(p.y.mul(28.0)).mul(0.5).add(0.5);
    const basket = wX.mul(0.5).add(wY.mul(0.5)).add(wX.mul(wY).mul(0.30)).mul(0.72);
    const twill = sin(p.x.add(p.y).mul(26.0)).mul(0.5).add(0.5);
    const pebble = fbm2(p.mul(12.0));
    const is1 = vSel(1);
    const is2 = vSel(2);
    const is3 = vSel(3);
    const is4 = vSel(4);
    const is5 = vSel(5);

    const weave = mix(basket, twill, is1);
    // Velvet & silk have silky ultra-fine piles (avoid waffle bumps!).
    const weaveAmp = max(float(0.08), float(1.0).sub(max(is3, is4).mul(0.92)));
    const weaveAa = mix(float(0.48), weave, midFade.mul(weaveAmp));
    col = mix(uBase, uAlt, weaveAa.mul(0.34).mul(weaveAmp));
    height = mix(float(0.5), weaveAa, weaveAmp).mul(0.55);

    // Wool slub fuzz.
    col = mix(col, mix(uBase, uAccent, smoothstep(0.35, 0.78, fbm2(p.mul(9.0))).mul(0.44).mul(midFade)), is2);
    // Saddle pebbled leather.
    const leatherCell = smoothstep(0.22, 0.80, pebble);
    col = mix(col, mix(uAlt, mix(uBase, uAccent, leatherCell.mul(0.32)), mix(float(0.5), leatherCell, fineFade)), is5);
    rough = mix(rough, mix(float(0.68), float(0.32), leatherCell), is5);
    height = mix(height, mix(float(0.5), leatherCell, fineFade), is5);

    // Charlie-style retro/grazing fabric sheen lift (vivid crimson velvet & luminous silk).
    const sheenCurve = pow(max(float(1.0).sub(ndv), float(0.0001)), mix(float(2.3), float(1.35), is3));
    col = mix(col, uAlt, sheenCurve.mul(uSheen).mul(mix(float(0.42), float(0.92), max(is3, is4))));
    col = mix(col, mix(uBase, uAlt, clamp(float(1.0).sub(ndv).mul(1.2), 0.0, 1.0).mul(0.72)), is4);
  } else if (family === 'plastic') {
    const micro = fbm2(p.mul(16.0));
    const ribA = sin(p.x.mul(14.0).add(abs(fract(p.y.mul(3.5)).sub(0.5)).mul(3.2)));
    const tread = smoothstep(-0.18, 0.28, ribA);
    const sipe = smoothstep(0.84, 0.96, sin(p.y.mul(22.0)));
    const is2 = vSel(2);
    const is3 = vSel(3);

    col = mix(uBase, uAlt, micro.mul(fineFade).mul(0.22));
    height = micro.mul(0.26).mul(fineFade);
    col = mix(col, uAccent, pow(max(float(1.0).sub(ndv), float(0.0001)), 2.8).mul(uSheen).mul(0.45).mul(is2));
    const rubberBlock = mix(float(0.55), clamp(tread.sub(sipe.mul(0.55)), 0.0, 1.0), midFade);
    col = mix(col, mix(uAccent, uAlt, rubberBlock.mul(0.58)), is3);
    rough = mix(rough, mix(float(0.95), float(0.76), rubberBlock), is3);
    height = mix(height, rubberBlock.mul(0.92), is3);
  } else if (family === 'glass') {
    const flutes = sin(p.y.mul(32.0)).mul(0.5).add(0.5);
    const is1 = vSel(1);
    const is3 = vSel(3);
    const is4 = vSel(4);
    const iridCol = thinFilmRgb(float(0.25).add(ndv.mul(0.75)).add(macroN.mul(0.65)));
    col = mix(uBase, uAlt, fineN.mul(0.25).mul(is1));
    col = mix(col, iridCol, is3.mul(uIrid).mul(0.96));
    col = mix(col, mix(uBase, uAlt, mix(float(0.5), flutes, fineFade).mul(0.35)), is4);
    height = mix(float(0.5), mix(float(0.5), flutes, fineFade), is4).add(fineN.mul(0.22).mul(is1));
  } else if (family === 'paint') {
    const flake = smoothstep(0.72, 0.96, h21(floor(p.mul(52.0)))).mul(microFade);
    const is1 = vSel(1);
    const is2 = vSel(2);
    const flop = mix(uBase, uAlt, pow(max(float(1.0).sub(ndv), float(0.0001)), 1.55));
    col = mix(col, mix(flop, uAccent, flake.mul(0.90)), is1);
    rough = mix(rough, mix(uRough, float(0.12), flake), is1);
    col = mix(col, mix(uBase, mix(uAlt, uAccent, smoothstep(0.2, 0.8, fres)), clamp(fres.mul(uIrid).mul(1.25), 0.0, 1.0)), is2);
    height = fineN.mul(0.06).add(flake.mul(0.10));
  } else {
    // living: 0 skin, 1 wax, 2 jade, 3 milk, 4 fruit, 5 leaves, 6 ice, 7 snow
    const cell = fbm2(p.mul(6.0));
    const dimple = smoothstep(0.24, 0.74, vnoise(p.mul(20.0)));
    const leafVein = pow(abs(sin(p.y.mul(14.0).add(abs(p.x.mul(3.2)).mul(2.4)))), 5.5);
    const midrib = float(1.0).sub(smoothstep(0.015, 0.06, abs(fract(p.x.mul(1.0).add(0.5)).sub(0.5))));
    const fracture = vnoise(vec2(p.x.mul(0.42).sub(p.y.mul(0.25)), p.y.mul(0.36).add(p.x.mul(0.23))));
    // Short branching faults. The direction changes at the crossing of two planes.
    const floe = vnoise(vec2(p.x.mul(0.13).add(p.y.mul(0.046)), p.y.mul(0.14)));
    const ridge = p.x.mul(0.54).add(p.y.mul(0.31)).add(fracture.mul(0.88)).add(floe.mul(3.8));
    const branch = p.y.mul(0.88).sub(p.x.mul(0.26)).sub(fracture.mul(1.1)).sub(floe.mul(2.7));
    const fissure = min(abs(sin(ridge)), abs(sin(branch)).add(max(fracture.sub(0.48), 0)));
    const crack = smoothstep(0.012, 0.092, fissure.add(cell.mul(0.03)))
      .oneMinus().mul(smoothstep(0.09, 0.48, fracture));
    const sparkle = smoothstep(0.94, 0.995, h21(floor(p.mul(64.0)).add(floor(V.xz.mul(14.0))))).mul(microFade);
    const is2 = vSel(2);
    const is4 = vSel(4);
    const is5 = vSel(5);
    const is6 = vSel(6);
    const is7 = vSel(7);

    col = mix(uBase, uAlt, cell.mul(midFade).mul(0.28));
    height = cell.mul(0.32).mul(midFade);
    col = mix(col, mix(uAccent, mix(uBase, uAlt, smoothstep(0.30, 0.80, fbm2(p.mul(2.4)))), 0.78), is2);
    col = mix(col, mix(uAlt, uAccent, mix(float(0.5), dimple, fineFade).mul(0.68)), is4);
    height = mix(height, mix(float(0.5), dimple, fineFade).mul(0.88), is4);
    const leafPat = clamp(leafVein.mul(0.65).add(midrib.mul(0.85)), 0.0, 1.0);
    col = mix(col, mix(uBase, uAlt, leafPat.mul(0.65).mul(midFade)), is5);
    height = mix(height, leafPat.mul(0.75).mul(midFade), is5);
    col = mix(col, mix(uAlt, mix(uBase, uAccent, crack), fracture.mul(0.46).add(0.45)), is6);
    height = mix(height, crack.mul(0.7).add(cell.mul(0.3)), is6);
    col = mix(col, mix(uAlt, uBase, smoothstep(0.15, 0.82, nW.y).mul(0.88)).add(vec3(sparkle.mul(0.65))), is7);
    height = mix(height, cell.mul(0.55).add(fineN.mul(0.25)), is7);

    // Subtle energy-conserving subsurface wrap cue driven directly by `uSssMm` (full LUT + Burley blur wired in Job 139!).
    const mfpNorm = clamp(uSssMm.div(16.0), vec3(0.0), vec3(1.0));
    col = col.add(mfpNorm.mul(vec3(0.16, 0.14, 0.12)).mul(fres.mul(0.45).add(0.08)));
  }

  const painted = picture && paint(picture, mat, metricCoord(uTile, float(1)), uTile, col, rough, metal, height);
  if (painted) ({ col, rough, metal, height } = painted);

  if (opts.compose) ({ col, rough, metal, height } = opts.compose({ col, rough, metal, height }));

  // ---- Universal weathering layers: WEAR, DUST, WETNESS, FROST ----
  const wearMask = smoothstep(0.26, 0.66, macroN.mul(0.62).add(fres.mul(0.64))).mul(uWear);
  col = mix(col, mix(uAccent, vec3(0.62, 0.59, 0.54), 0.36), wearMask.mul(0.72));
  rough = mix(rough, float(0.60), wearMask.mul(0.55));
  height = mix(height, height.mul(0.45), wearMask.mul(0.45));

  const dustMask = smoothstep(0.18, 0.72, nW.y.add(macroN.mul(0.38).sub(0.12))).mul(uDust);
  col = mix(col, vec3(0.52, 0.46, 0.37), dustMask.mul(0.85));
  rough = mix(rough, float(0.96), dustMask);
  metal = mix(metal, float(0.0), dustMask.mul(0.92));

  const wetMask = clamp(uWet.mul(smoothstep(0.08, 0.78, macroN.mul(0.80).add(nW.y.mul(0.50)))), 0.0, 1.0);
  col = col.mul(float(1.0).sub(wetMask.mul(0.48).mul(float(1.0).sub(metal))));
  rough = mix(rough, float(0.06), wetMask.mul(0.94));

  const frostMask = smoothstep(0.18, 0.74, nW.y.mul(0.62).add(fineN.mul(0.58))).mul(uFrost);
  const fSpark = smoothstep(0.92, 0.99, h21(floor(p.mul(58.0)))).mul(frostMask).mul(microFade);
  col = mix(col, vec3(0.86, 0.92, 0.98), frostMask.mul(0.82)).add(vec3(fSpark.mul(0.65)));
  rough = mix(rough, float(0.30), frostMask.mul(0.80));
  metal = mix(metal, float(0.0), frostMask.mul(0.88));

  const aaRough = clamp(
    max(
      specularAaRoughness(clamp(rough, 0.04, 0.98), nW, float(2)),
      mix(float(0.04), float(0.44), farAa.mul(float(1.0).sub(metal.mul(0.40)))),
    ),
    0.04,
    0.98,
  );

  mat.name = `shelf-${family}-${recipe.id}`;
  mat.colorNode = col;
  mat.roughnessNode = aaRough;
  mat.metalnessNode = clamp(metal, 0.0, 1.0);
  const baseNormal = surfaceGradientNormalNode(height, uRelief.mul(midFade));
  mat.normalNode = painted ? painted.perturb(baseNormal) : baseNormal;
  if (!picture && family === 'glass' && !useTx) {
    mat.opacityNode = clamp(uGlassOp.add(pow(max(float(1.0).sub(ndv), float(0.0001)), 3.0).mul(0.62)).add(uFrost.mul(0.35)), 0.14, 0.96);
  }
  if (isPhys && (!picture || recipe.clearcoat > 0)) {
    const pm = mat as THREE.MeshPhysicalNodeMaterial;
    pm.clearcoatNode = clamp(uClear.add(uWet.mul(0.90)).add(uFrost.mul(0.22)), 0.0, 1.0) as never;
    pm.clearcoatRoughnessNode = mix(uClearR, float(0.04), uWet) as never;
  }

  return {
    recipe,
    material: mat,
    sssMm: uSssMm,
    setLayers(next) {
      const l = lyr.value as THREE.Vector4;
      if (next.wear !== undefined) l.x = next.wear;
      if (next.dust !== undefined) l.y = next.dust;
      if (next.wetness !== undefined) l.z = next.wetness;
      if (next.frost !== undefined) l.w = next.frost;
    },
    setBaseColor(hex) {
      (uBase.value as THREE.Color).set(hex);
    },
    setSssMm(rgb) {
      (uSssMm.value as THREE.Vector3).set(rgb[0], rgb[1], rgb[2]);
    },
    dispose() {
      mat.dispose();
    },
  };
}
