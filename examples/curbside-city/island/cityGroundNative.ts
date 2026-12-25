/**
 * Native WGSL / GLSL implementations of `cityGround.ts` (`cityLotPark`, `cityLotOther`) to collapse
 * ~30,000 `getDataFromNode` calls (`93 ms` / `58 ms`) per zone material down to one `FunctionNode` each.
 */
import { worldLight } from '../../../src/kits/urban/index';
import { islandEnv, islandFlyer } from './ubTsl';
import { DualNativeNode, GLSL_PRELUDE_FNS, WGSL_PRELUDE_FNS, gSrgb, makeGlslFn, makeWgslFn, wSrgb, type N } from './nativeNode';

const wgslPark = makeWgslFn(`
fn feCityZonePark(
  w: vec2<f32>, lp: vec2<f32>, hl: vec2<f32>, seed: f32, px: f32, lenDw: f32,
  ao: f32, hasGrass: f32, grassMap: vec3<f32>, hasSoil: f32, soilMap: vec3<f32>,
  night: f32, time: f32, wetness: f32, sunDir: vec3<f32>, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>,
  tex: texture_2d<f32>
) -> vec3<f32> {
  let q = abs(lp);
  let edge = max(q.x - hl.x, q.y - hl.y);
  var c: vec3<f32>;
  if (hasGrass > 0.5) {
    c = grassMap * vec3<f32>(0.76, 0.93, 0.81) * (feGNoise(w * 0.16, tex) * 0.4 + 0.82);
  } else {
    var g = mix(${wSrgb(0.25, 0.49, 0.16)}, ${wSrgb(0.22, 0.47, 0.22)}, feGNoise(w * 0.03 + vec2<f32>(7.0), tex));
    g = mix(g, ${wSrgb(0.44, 0.56, 0.22)}, smoothstep(0.55, 0.85, feGFbm(w * 0.05 + vec2<f32>(2.0), tex)) * 0.55);
    let worn = smoothstep(0.68, 0.84, feGFbm(w * 0.09 + vec2<f32>(17.0), tex));
    g = mix(g, ${wSrgb(0.52, 0.47, 0.32)}, worn * 0.45);
    let tuft = feGNoise(w * 2.3 + vec2<f32>(5.0), tex) * 0.6 + feGNoise(w * 5.1 + vec2<f32>(9.0), tex) * 0.4;
    g *= tuft * 0.26 + 0.84;
    let weedy = smoothstep(0.55, 0.72, feGFbm(w * 0.2 + vec2<f32>(13.0), tex));
    let clover = smoothstep(0.45, 0.6, feGNoise(w * 7.0 + vec2<f32>(2.0), tex)) * weedy;
    g = mix(g, ${wSrgb(0.16, 0.4, 0.2)}, clover * 0.55);
    let coarse = 1.0 - smoothstep(0.1, 0.3, lenDw);
    let fine = 1.0 - smoothstep(0.035, 0.12, lenDw);
    var blades = 0.5;
    if (coarse > 0.0) {
      let a = feGMat2(0.82, 0.57, -0.57, 0.82, w);
      let big = feGNoise(a * vec2<f32>(1.6, 11.0) + vec2<f32>(3.0), tex);
      blades = mix(0.5, big, coarse);
      if (fine > 0.0) {
        blades = mix(blades, feGNoise(a * vec2<f32>(4.5, 32.0) + vec2<f32>(7.0), tex) * 0.65 + big * 0.35, fine);
      }
    }
    let gust = select(0.0, smoothstep(0.6, 0.88, feGNoise(w * 0.07 - time * vec2<f32>(0.5, 0.2), tex)) * (1.0 - night), night < 0.99);
    let tips = mix(g * 1.22, ${wSrgb(0.66, 0.78, 0.42)}, gust * 0.3 + 0.18);
    g = mix(g * 0.76, tips, mix(0.42, smoothstep(0.25, 0.8, blades), max(coarse * 0.55, fine) * (1.0 - worn * 0.5)));
    if (lenDw < 0.3) {
      let cell = floor(w / 0.7);
      let h = feGHash(cell + vec2<f32>(41.0));
      if (h < weedy * 0.1 + 0.028) {
        let at = (cell + vec2<f32>(0.2) + vec2<f32>(feGHash(cell + vec2<f32>(3.0)), feGHash(cell + vec2<f32>(5.0))) * 0.6) * 0.7;
        let r = max(0.03, lenDw * 0.45);
        let spot = 1.0 - smoothstep(r, r + lenDw * 1.5, length(w - at));
        let petal = select(${wSrgb(0.96, 0.84, 0.2)}, ${wSrgb(0.96, 0.95, 0.9)}, fract(h * 97.0) < 0.7);
        g = mix(g, petal, spot * (1.0 - smoothstep(0.15, 0.3, lenDw)));
      }
    }
    c = g;
  }
  let ring = feGBand(edge, -3.4, -1.8, px);
  let diag = feGLine(abs(lp.x) - abs(lp.y), 1.1, px) * step(edge, -2.0);
  let bed = length(lp);
  let path = max(ring, diag) * step(5.6, bed);
  let bedEdge = feGBand(bed, 5.0, 5.6, px);
  let gravelMix = max(path, bedEdge);
  if (gravelMix > 0.001) {
    let stone = ${wSrgb(0.64, 0.55, 0.42)} * (feGNoise(w * 3.0, tex) * 0.2 + 0.88);
    let gravel = select(stone, stone * clamp(soilMap.g * 8.0 + 0.75, 0.62, 1.34), hasSoil > 0.5);
    c = mix(c, gravel, gravelMix);
  }
  let bedFill = feGBand(bed, 2.2, 5.0, px);
  if (bedFill > 0.001) {
    let soil = select(${wSrgb(0.29, 0.2, 0.13)} * (feGNoise(w * 6.0, tex) * 0.48 + 0.76), soilMap, hasSoil > 0.5);
    c = mix(c, soil, bedFill);
  }
  if (fract(seed * 7.13) < 0.22) {
    let cp = vec2<f32>(lp.x, lp.y - select(-15.0, 15.0, fract(seed * 3.31) < 0.5));
    let cq = abs(cp);
    let apron = feGLine(cq.x, 13.0, px) * feGLine(cq.y, 8.0, px);
    let court = feGLine(cq.x, 11.4, px) * feGLine(cq.y, 6.6, px);
    var surf = mix(${wSrgb(0.24, 0.34, 0.5)}, ${wSrgb(0.62, 0.38, 0.28)}, court);
    let lw = 0.06;
    let lines = feGLine(abs(cq.x - 11.4), lw, px) * step(cq.y, 6.66)
      + feGLine(abs(cq.y - 6.6), lw, px) * step(cq.x, 11.46)
      + feGLine(cp.x, lw, px) * step(cq.y, 6.6)
      + feGLine(abs(length(cp) - 1.8), lw, px)
      + feGLine(abs(cq.y - 2.45), lw, px) * step(5.6, cq.x) * step(cq.x, 11.4)
      + feGLine(abs(cq.x - 5.6), lw, px) * step(cq.y, 2.45)
      + feGLine(abs(length(vec2<f32>(cq.x - 10.2, cp.y)) - 6.75), lw, px) * step(cq.x, 10.2) * step(cq.y, 6.6);
    surf = mix(surf, ${wSrgb(0.86, 0.86, 0.82)}, min(1.0, lines) * court);
    c = mix(c, surf, apron);
  }
  let shaded = c * mix(0.5, 1.0, ao) * (1.0 - wetness * 0.25);
  return shaded * feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
}
`, WGSL_PRELUDE_FNS);

const glslPark = makeGlslFn(`
vec3 feCityZonePark(
  vec2 w, vec2 lp, vec2 hl, float seed, float px, float lenDw,
  float ao, float hasGrass, vec3 grassMap, float hasSoil, vec3 soilMap,
  float night, float time, float wetness, vec3 sunDir, vec4 cloudShape, vec4 cloudPlane, vec4 flyer,
  sampler2D tex
) {
  vec2 q = abs(lp);
  float edge = max(q.x - hl.x, q.y - hl.y);
  vec3 c;
  if (hasGrass > 0.5) {
    c = grassMap * vec3(0.76, 0.93, 0.81) * (feGNoise(w * 0.16, tex) * 0.4 + 0.82);
  } else {
    vec3 g = mix(${gSrgb(0.25, 0.49, 0.16)}, ${gSrgb(0.22, 0.47, 0.22)}, feGNoise(w * 0.03 + vec2(7.0), tex));
    g = mix(g, ${gSrgb(0.44, 0.56, 0.22)}, smoothstep(0.55, 0.85, feGFbm(w * 0.05 + vec2(2.0), tex)) * 0.55);
    float worn = smoothstep(0.68, 0.84, feGFbm(w * 0.09 + vec2(17.0), tex));
    g = mix(g, ${gSrgb(0.52, 0.47, 0.32)}, worn * 0.45);
    float tuft = feGNoise(w * 2.3 + vec2(5.0), tex) * 0.6 + feGNoise(w * 5.1 + vec2(9.0), tex) * 0.4;
    g *= tuft * 0.26 + 0.84;
    float weedy = smoothstep(0.55, 0.72, feGFbm(w * 0.2 + vec2(13.0), tex));
    float clover = smoothstep(0.45, 0.6, feGNoise(w * 7.0 + vec2(2.0), tex)) * weedy;
    g = mix(g, ${gSrgb(0.16, 0.4, 0.2)}, clover * 0.55);
    float coarse = 1.0 - smoothstep(0.1, 0.3, lenDw);
    float fine = 1.0 - smoothstep(0.035, 0.12, lenDw);
    float blades = 0.5;
    if (coarse > 0.0) {
      vec2 a = feGMat2(0.82, 0.57, -0.57, 0.82, w);
      float big = feGNoise(a * vec2(1.6, 11.0) + vec2(3.0), tex);
      blades = mix(0.5, big, coarse);
      if (fine > 0.0) {
        blades = mix(blades, feGNoise(a * vec2(4.5, 32.0) + vec2(7.0), tex) * 0.65 + big * 0.35, fine);
      }
    }
    float gust = night < 0.99 ? smoothstep(0.6, 0.88, feGNoise(w * 0.07 - time * vec2(0.5, 0.2), tex)) * (1.0 - night) : 0.0;
    vec3 tips = mix(g * 1.22, ${gSrgb(0.66, 0.78, 0.42)}, gust * 0.3 + 0.18);
    g = mix(g * 0.76, tips, mix(0.42, smoothstep(0.25, 0.8, blades), max(coarse * 0.55, fine) * (1.0 - worn * 0.5)));
    if (lenDw < 0.3) {
      vec2 cell = floor(w / 0.7);
      float h = feGHash(cell + vec2(41.0));
      if (h < weedy * 0.1 + 0.028) {
        vec2 at = (cell + vec2(0.2) + vec2(feGHash(cell + vec2(3.0)), feGHash(cell + vec2(5.0))) * 0.6) * 0.7;
        float r = max(0.03, lenDw * 0.45);
        float spot = 1.0 - smoothstep(r, r + lenDw * 1.5, length(w - at));
        vec3 petal = fract(h * 97.0) < 0.7 ? ${gSrgb(0.96, 0.95, 0.9)} : ${gSrgb(0.96, 0.84, 0.2)};
        g = mix(g, petal, spot * (1.0 - smoothstep(0.15, 0.3, lenDw)));
      }
    }
    c = g;
  }
  float ring = feGBand(edge, -3.4, -1.8, px);
  float diag = feGLine(abs(lp.x) - abs(lp.y), 1.1, px) * step(edge, -2.0);
  float bed = length(lp);
  float path = max(ring, diag) * step(5.6, bed);
  float bedEdge = feGBand(bed, 5.0, 5.6, px);
  float gravelMix = max(path, bedEdge);
  if (gravelMix > 0.001) {
    vec3 stone = ${gSrgb(0.64, 0.55, 0.42)} * (feGNoise(w * 3.0, tex) * 0.2 + 0.88);
    vec3 gravel = hasSoil > 0.5 ? stone * clamp(soilMap.g * 8.0 + 0.75, 0.62, 1.34) : stone;
    c = mix(c, gravel, gravelMix);
  }
  float bedFill = feGBand(bed, 2.2, 5.0, px);
  if (bedFill > 0.001) {
    vec3 soil = hasSoil > 0.5 ? soilMap : ${gSrgb(0.29, 0.2, 0.13)} * (feGNoise(w * 6.0, tex) * 0.48 + 0.76);
    c = mix(c, soil, bedFill);
  }
  if (fract(seed * 7.13) < 0.22) {
    vec2 cp = vec2(lp.x, lp.y - (fract(seed * 3.31) < 0.5 ? 15.0 : -15.0));
    vec2 cq = abs(cp);
    float apron = feGLine(cq.x, 13.0, px) * feGLine(cq.y, 8.0, px);
    float court = feGLine(cq.x, 11.4, px) * feGLine(cq.y, 6.6, px);
    vec3 surf = mix(${gSrgb(0.24, 0.34, 0.5)}, ${gSrgb(0.62, 0.38, 0.28)}, court);
    float lw = 0.06;
    float lines = feGLine(abs(cq.x - 11.4), lw, px) * step(cq.y, 6.66)
      + feGLine(abs(cq.y - 6.6), lw, px) * step(cq.x, 11.46)
      + feGLine(cp.x, lw, px) * step(cq.y, 6.6)
      + feGLine(abs(length(cp) - 1.8), lw, px)
      + feGLine(abs(cq.y - 2.45), lw, px) * step(5.6, cq.x) * step(cq.x, 11.4)
      + feGLine(abs(cq.x - 5.6), lw, px) * step(cq.y, 2.45)
      + feGLine(abs(length(vec2(cq.x - 10.2, cp.y)) - 6.75), lw, px) * step(cq.x, 10.2) * step(cq.y, 6.6);
    surf = mix(surf, ${gSrgb(0.86, 0.86, 0.82)}, min(1.0, lines) * court);
    c = mix(c, surf, apron);
  }
  vec3 shaded = c * mix(0.5, 1.0, ao) * (1.0 - wetness * 0.25);
  return shaded * feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
}
`, GLSL_PRELUDE_FNS);

const wgslOther = makeWgslFn(`
fn feCityZoneOther(
  w: vec2<f32>, lp0: vec2<f32>, hl: vec2<f32>, kind: f32, seed: f32, fount: vec3<f32>, px: f32, ao: f32,
  night: f32, time: f32, wetness: f32, sunDir: vec3<f32>, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>,
  tex: texture_2d<f32>
) -> vec3<f32> {
  let q = abs(lp0);
  let edge = max(q.x - hl.x, q.y - hl.y);
  var c = vec3<f32>(0.0);
  var lp = lp0;
  if (kind < 2.5) {
    let cell = floor(lp / 2.0);
    let fr = fract(lp / 2.0);
    let slab = feGLine(fr.x - 0.5, 0.485, px / 2.0) * feGLine(fr.y - 0.5, 0.485, px / 2.0);
    let sum = cell.x + cell.y;
    let m2 = sum - 2.0 * floor(sum * 0.5);
    c = select(${wSrgb(0.6, 0.56, 0.5)}, ${wSrgb(0.72, 0.68, 0.6)}, m2 < 0.5);
    c *= (feGHash(cell) * 0.08 + 0.95) * (1.0 - (1.0 - slab) * 0.25);
    c = mix(c, ${wSrgb(0.42, 0.4, 0.38)}, feGBand(edge, -1.2, 1.0, px));
    if (fount.z > 0.5) {
      lp -= fount.xy;
      let rr = length(lp);
      let spokes = step(0.5, fract(atan2(lp.y, lp.x) * 3.8197)) * 0.4 + 0.6;
      c = mix(c, ${wSrgb(0.5, 0.5, 0.52)}, feGBand(rr, 6.0, 8.0, px) * spokes);
      let water = 1.0 - smoothstep(4.4 - px, px + 4.4, rr);
      let ripple = sin(rr * 5.0 - time * 2.2) * 0.5 + 0.5;
      c = mix(c, ${wSrgb(0.78, 0.76, 0.72)}, feGBand(rr, 4.4, 5.0, px));
      c = mix(c, ${wSrgb(0.12, 0.3, 0.38)} * (ripple * 0.25 + 0.85), water);
    }
  } else if (kind > 3.5) {
    let n1 = feGFbm(w * 0.18, tex);
    let n2 = feGNoise(w * 1.3 + vec2<f32>(seed * 17.0), tex);
    let dirt = mix(${wSrgb(0.36, 0.3, 0.23)}, ${wSrgb(0.47, 0.41, 0.33)}, n1);
    let gravel = ${wSrgb(0.52, 0.5, 0.46)} * (feGHash(floor(w * 4.0)) * 0.25 + 0.85);
    c = mix(dirt, gravel, smoothstep(0.55, 0.75, feGFbm(w * 0.09 + vec2<f32>(3.0), tex)));
    let weeds = smoothstep(0.5, 0.72, feGFbm(w * 0.33 + vec2<f32>(seed * 5.0), tex)) * (n2 * 0.45 + 0.55);
    c = mix(c, ${wSrgb(0.27, 0.34, 0.15)} * (n2 * 0.3 + 0.8), weeds * 0.85);
  } else {
    var base = ${wSrgb(0.32, 0.33, 0.35)} * (feGFbm(w * 0.2, tex) * 0.15 + 0.9);
    let span = hl - vec2<f32>(1.5);
    let inside = step(edge, -1.5);
    let sy = lp.y + span.y;
    let rowCoord = sy - 16.0 * floor(sy / 16.0);
    let inBays = feGBand(rowCoord, 0.0, 5.0, px) + feGBand(rowCoord, 11.0, 16.0, px);
    let sep = feGLine(fract((lp.x + span.x) / 2.6) - 0.5, 0.48, px / 2.6);
    let ends = feGLine(rowCoord - 5.0, 0.06, px) + feGLine(rowCoord - 11.0, 0.06, px);
    let paint = clamp((1.0 - sep) * inBays + ends, 0.0, 1.0) * inside * (feGNoise(w * 3.0, tex) * 0.25 + 0.75);
    let bayU = (fract((lp.x + span.x) / 2.6) - 0.5) * 2.6;
    let bayV = select(rowCoord - 12.3, rowCoord - 3.7, rowCoord < 8.0);
    let bay = vec2<f32>(floor((lp.x + span.x) / 2.6), floor((lp.y + span.y) / 8.0));
    let stain = (1.0 - smoothstep(0.3, 1.0, length(vec2<f32>(bayU / 0.55, bayV / 0.8)) + feGNoise(w * 3.0, tex) * 0.2))
      * step(feGHash(bay + vec2<f32>(seed * 61.0)), 0.55) * inBays * inside;
    base *= 1.0 - stain * 0.2;
    c = mix(base, ${wSrgb(0.86, 0.85, 0.8)}, paint);
  }
  let shaded = c * mix(0.5, 1.0, ao) * (1.0 - wetness * 0.25);
  return shaded * feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
}
`, WGSL_PRELUDE_FNS);

const glslOther = makeGlslFn(`
vec3 feCityZoneOther(
  vec2 w, vec2 lp0, vec2 hl, float kind, float seed, vec3 fount, float px, float ao,
  float night, float time, float wetness, vec3 sunDir, vec4 cloudShape, vec4 cloudPlane, vec4 flyer,
  sampler2D tex
) {
  vec2 q = abs(lp0);
  float edge = max(q.x - hl.x, q.y - hl.y);
  vec3 c = vec3(0.0);
  vec2 lp = lp0;
  if (kind < 2.5) {
    vec2 cell = floor(lp / 2.0);
    vec2 fr = fract(lp / 2.0);
    float slab = feGLine(fr.x - 0.5, 0.485, px / 2.0) * feGLine(fr.y - 0.5, 0.485, px / 2.0);
    c = mod(cell.x + cell.y, 2.0) < 0.5 ? ${gSrgb(0.72, 0.68, 0.6)} : ${gSrgb(0.6, 0.56, 0.5)};
    c *= (feGHash(cell) * 0.08 + 0.95) * (1.0 - (1.0 - slab) * 0.25);
    c = mix(c, ${gSrgb(0.42, 0.4, 0.38)}, feGBand(edge, -1.2, 1.0, px));
    if (fount.z > 0.5) {
      lp -= fount.xy;
      float rr = length(lp);
      float spokes = step(0.5, fract(atan(lp.y, lp.x) * 3.8197)) * 0.4 + 0.6;
      c = mix(c, ${gSrgb(0.5, 0.5, 0.52)}, feGBand(rr, 6.0, 8.0, px) * spokes);
      float water = 1.0 - smoothstep(4.4 - px, px + 4.4, rr);
      float ripple = sin(rr * 5.0 - time * 2.2) * 0.5 + 0.5;
      c = mix(c, ${gSrgb(0.78, 0.76, 0.72)}, feGBand(rr, 4.4, 5.0, px));
      c = mix(c, ${gSrgb(0.12, 0.3, 0.38)} * (ripple * 0.25 + 0.85), water);
    }
  } else if (kind > 3.5) {
    float n1 = feGFbm(w * 0.18, tex);
    float n2 = feGNoise(w * 1.3 + vec2(seed * 17.0), tex);
    vec3 dirt = mix(${gSrgb(0.36, 0.3, 0.23)}, ${gSrgb(0.47, 0.41, 0.33)}, n1);
    vec3 gravel = ${gSrgb(0.52, 0.5, 0.46)} * (feGHash(floor(w * 4.0)) * 0.25 + 0.85);
    c = mix(dirt, gravel, smoothstep(0.55, 0.75, feGFbm(w * 0.09 + vec2(3.0), tex)));
    float weeds = smoothstep(0.5, 0.72, feGFbm(w * 0.33 + vec2(seed * 5.0), tex)) * (n2 * 0.45 + 0.55);
    c = mix(c, ${gSrgb(0.27, 0.34, 0.15)} * (n2 * 0.3 + 0.8), weeds * 0.85);
  } else {
    vec3 base = ${gSrgb(0.32, 0.33, 0.35)} * (feGFbm(w * 0.2, tex) * 0.15 + 0.9);
    vec2 span = hl - vec2(1.5);
    float inside = step(edge, -1.5);
    float rowCoord = mod(lp.y + span.y, 16.0);
    float inBays = feGBand(rowCoord, 0.0, 5.0, px) + feGBand(rowCoord, 11.0, 16.0, px);
    float sep = feGLine(fract((lp.x + span.x) / 2.6) - 0.5, 0.48, px / 2.6);
    float ends = feGLine(rowCoord - 5.0, 0.06, px) + feGLine(rowCoord - 11.0, 0.06, px);
    float paint = clamp((1.0 - sep) * inBays + ends, 0.0, 1.0) * inside * (feGNoise(w * 3.0, tex) * 0.25 + 0.75);
    float bayU = (fract((lp.x + span.x) / 2.6) - 0.5) * 2.6;
    float bayV = rowCoord < 8.0 ? rowCoord - 3.7 : rowCoord - 12.3;
    vec2 bay = vec2(floor((lp.x + span.x) / 2.6), floor((lp.y + span.y) / 8.0));
    float stain = (1.0 - smoothstep(0.3, 1.0, length(vec2(bayU / 0.55, bayV / 0.8)) + feGNoise(w * 3.0, tex) * 0.2))
      * step(feGHash(bay + vec2(seed * 61.0)), 0.55) * inBays * inside;
    base *= 1.0 - stain * 0.2;
    c = mix(base, ${gSrgb(0.86, 0.85, 0.8)}, paint);
  }
  vec3 shaded = c * mix(0.5, 1.0, ao) * (1.0 - wetness * 0.25);
  return shaded * feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
}
`, GLSL_PRELUDE_FNS);

export function cityZoneParkNative(
  w: N, lp: N, hl: N, seed: N, px: N, lenDw: N, ao: N,
  hasGrass: N, grassMap: N, hasSoil: N, soilMap: N,
): N {
  return new DualNativeNode(2001, 'vec3', wgslPark, glslPark, [
    w, lp, hl, seed, px, lenDw, ao, hasGrass, grassMap, hasSoil, soilMap,
    worldLight.night, worldLight.time, islandEnv.wetness, islandEnv.sunDir,
    islandEnv.cloudShape, islandEnv.cloudPlane, islandFlyer, worldLight.noise,
  ]);
}

export function cityZoneOtherNative(
  w: N, lp: N, hl: N, kind: N, seed: N, fount: N, px: N, ao: N,
): N {
  return new DualNativeNode(2002, 'vec3', wgslOther, glslOther, [
    w, lp, hl, kind, seed, fount, px, ao,
    worldLight.night, worldLight.time, islandEnv.wetness, islandEnv.sunDir,
    islandEnv.cloudShape, islandEnv.cloudPlane, islandFlyer, worldLight.noise,
  ]);
}
