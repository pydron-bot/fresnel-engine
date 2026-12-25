/**
 * Native WGSL / GLSL implementation of the flat-map ground shader (`islandGround.ts` for City, Port, Low Key, Lake),
 * collapsing ~85,173 `getDataFromNode` calls (`200 ms`, `55.7 KB` WGSL) to a single `FunctionNode` returning
 * `mat4(vec4(out, 1), vec4(glow, isSea), vec4(lights, 0), 0)`.
 */
import * as TSL from 'three/tsl';
import { LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, POWER_CELL, UB_LAMP_H, worldLight } from '../../../src/kits/urban/index';
const POWER_FLICKER = 9;
import { WAVE_PERIOD } from './waterline';
import { islandEnv, islandFlyer, islandWake, seaHorizon } from './ubTsl';
import {
  DualNativeNode, GLSL_PRELUDE_FNS, WGSL_PRELUDE_FNS, glslIslandGrassFn, wgslIslandGrassFn,
  gSrgb, makeGlslFn, makeWgslFn, wSrgb, type N,
} from './nativeNode';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cameraPosition, float } = TSL as any;

const WAVE_SPACING = 13.0;
const INV_POWER_CELL = 1 / POWER_CELL;
const INV_LAMP_CELL = 1 / LAMP_FIELD_CELL;
const LAMP_TEXELS = LAMP_FIELD_SLOTS / 2;

const wgslIGBilinearClamp = makeWgslFn(`
fn feIGBilinearClamp(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
  let dims = vec2<i32>(textureDimensions(tex, 0));
  let p = uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let i = floor(p);
  let f = fract(p);
  let maxC = max(dims - vec2<i32>(1), vec2<i32>(0));
  let p00 = clamp(vec2<i32>(i), vec2<i32>(0), maxC);
  let p10 = clamp(vec2<i32>(i) + vec2<i32>(1, 0), vec2<i32>(0), maxC);
  let p01 = clamp(vec2<i32>(i) + vec2<i32>(0, 1), vec2<i32>(0), maxC);
  let p11 = clamp(vec2<i32>(i) + vec2<i32>(1, 1), vec2<i32>(0), maxC);
  let a = textureLoad(tex, p00, 0);
  let b = textureLoad(tex, p10, 0);
  let c = textureLoad(tex, p01, 0);
  let d = textureLoad(tex, p11, 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`);

const wgslIGBilinearRepeat = makeWgslFn(`
fn feIGBilinearRepeat(tex: texture_2d<f32>, uv: vec2<f32>) -> vec4<f32> {
  let dims = vec2<i32>(textureDimensions(tex, 0));
  let p = uv * vec2<f32>(dims) - vec2<f32>(0.5);
  let i = vec2<i32>(floor(p));
  let f = fract(p);
  let x0 = ((i.x % dims.x) + dims.x) % dims.x;
  let y0 = ((i.y % dims.y) + dims.y) % dims.y;
  let x1 = (x0 + 1) % dims.x;
  let y1 = (y0 + 1) % dims.y;
  let a = textureLoad(tex, vec2<i32>(x0, y0), 0);
  let b = textureLoad(tex, vec2<i32>(x1, y0), 0);
  let c = textureLoad(tex, vec2<i32>(x0, y1), 0);
  let d = textureLoad(tex, vec2<i32>(x1, y1), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`);

const wgslIGPowerAt = makeWgslFn(`
fn feIGPowerAt(xz: vec2<f32>, pc: vec4<f32>, gridOn: f32, pGrid: texture_2d<f32>, pInfo: vec4<f32>, pCell: f32, time: f32) -> f32 {
  var on = 1.0;
  if (pc.z > 0.0) {
    let cell = floor(xz * ${INV_POWER_CELL});
    let h = fract(cell.x * 0.754877 + cell.y * 0.56984);
    let to = (cell + vec2<f32>(0.5)) * ${POWER_CELL}.0 - pc.xy;
    let left = sqrt(dot(to, to)) + h * 30.0 - pc.z;
    let stutter = step(0.45, fract(sin(floor(time * 11.0) + h * 50.0) * 43.7));
    on = select(select(1.0, stutter, left < ${POWER_FLICKER}.0), 0.0, left <= 0.0);
  }
  if (gridOn > 0.0) {
    let gCell = floor((xz - pInfo.xy) / pCell);
    if (gCell.x >= 0.0 && gCell.y >= 0.0 && gCell.x < pInfo.z && gCell.y < pInfo.w) {
      let g = textureLoad(pGrid, vec2<i32>(gCell), 0).r;
      let gh = fract(gCell.x * 0.754877 + gCell.y * 0.56984);
      let gstutter = step(1.0 - g, fract(sin(floor(time * 13.0) + gh * 67.0) * 43.7));
      on *= select(select(gstutter, 0.0, g < 0.01), 1.0, g > 0.99);
    }
  }
  return on;
}
`);

const wgslIGLampGlint = makeWgslFn(`
fn feIGLampGlint(wp: vec2<f32>, lamp: vec2<f32>, cam: vec3<f32>) -> f32 {
  let t = cam.y / (cam.y + ${UB_LAMP_H});
  let at = cam.xz + (lamp - cam.xz) * t;
  let toward = cam.xz - at;
  let len = length(toward);
  let u = select(vec2<f32>(0.0, 1.0), toward / max(len, 0.01), len > 0.01);
  let d = wp - at;
  let along = dot(d, u);
  let across = d.x * u.y - d.y * u.x;
  let a = select(along / 1.3, along / 3.6, along > 0.0);
  return exp(-(a * a) - (across * across) / 0.16);
}
`);

const wgslIGLampGlints = makeWgslFn(`
fn feIGLampGlints(
  wp: vec2<f32>, cam: vec3<f32>, lGrid: texture_2d<f32>, lInfo: vec4<f32>,
  pc: vec4<f32>, gridOn: f32, pGrid: texture_2d<f32>, pInfo: vec4<f32>, pCell: f32, time: f32
) -> f32 {
  var sum = 0.0;
  let c = floor((wp - lInfo.xy) * ${INV_LAMP_CELL});
  if (c.x >= 0.0 && c.y >= 0.0 && c.x < lInfo.z && c.y < lInfo.w) {
    let ci = vec2<i32>(c);
    for (var i = 0; i < ${LAMP_TEXELS}; i = i + 1) {
      let h = textureLoad(lGrid, vec2<i32>(ci.x * ${LAMP_TEXELS} + i, ci.y), 0);
      if (h.x > 9.0e4) { break; }
      sum += feIGLampGlint(wp, h.xy, cam) * feIGPowerAt(h.xy, pc, gridOn, pGrid, pInfo, pCell, time);
      if (h.z < 9.0e4) {
        sum += feIGLampGlint(wp, h.zw, cam) * feIGPowerAt(h.zw, pc, gridOn, pGrid, pInfo, pCell, time);
      }
    }
  }
  return sum;
}
`, [wgslIGLampGlint, wgslIGPowerAt]);

const wgslIGLandOnly = makeWgslFn(`
fn feIGLandOnly(
  w: vec2<f32>, sand: f32, wpx: f32, lenDw: f32, isUrban: f32, isQuay: f32, aoVal: f32,
  fOrigin: vec2<f32>, fCell: f32, fDims: vec2<f32>, urbanTex: texture_2d<f32>,
  night: f32, time: f32, wetness: f32, noiseTex: texture_2d<f32>
) -> vec3<f32> {
  if (isUrban > 0.5) {
    let cell = floor((w - fOrigin) / fCell);
    let cc = vec2<i32>(clamp(cell, vec2<f32>(0.0), fDims - vec2<f32>(1.0)));
    if (textureLoad(urbanTex, cc, 0).r > 0.5) {
      let fr = fract(w / 4.0);
      let slab = feGLine(fr.x - 0.5, 0.496, wpx / 4.0) * feGLine(fr.y - 0.5, 0.496, wpx / 4.0);
      let paved = ${wSrgb(0.46, 0.45, 0.43)} * (feGFbm(w * 0.3, noiseTex) * 0.2 + 0.85) * (1.0 - (1.0 - slab) * 0.3);
      return paved * mix(0.5, 1.0, aoVal) * (1.0 - wetness * 0.25);
    }
    return feGIslandGrass(w, sand, lenDw, night, time, noiseTex);
  }
  if (isQuay > 0.5) {
    let wear = feGNoise(w * 0.21, noiseTex);
    let verge = smoothstep(124.0, 143.0, abs(w.y) + wear * 9.0);
    let grit = (feGNoise(w * 7.2, noiseTex) - 0.5) * (1.0 - smoothstep(0.07, 0.25, wpx));
    let ballast = mix(${wSrgb(0.38, 0.39, 0.4)}, ${wSrgb(0.52, 0.5, 0.45)}, wear) * (grit * 0.32 + 1.0);
    return mix(ballast, feGIslandGrass(w, sand, lenDw, night, time, noiseTex), verge);
  }
  return feGIslandGrass(w, sand, lenDw, night, time, noiseTex);
}
`, [...WGSL_PRELUDE_FNS, wgslIslandGrassFn]);

const wgslIGGlint = makeWgslFn(`
fn feIGGlint(wp: vec3<f32>, n: vec3<f32>, sharp: f32, camPos: vec3<f32>, sunDir: vec3<f32>, night: f32) -> f32 {
  let v = normalize(camPos - wp);
  let s = max(dot(reflect(-sunDir, n), v), 0.0);
  return pow(s, sharp) * (1.0 - night);
}
`);

const wgslIGMist = makeWgslFn(`
fn feIGMist(xz: vec2<f32>, time: f32, mist: f32, tex: texture_2d<f32>) -> f32 {
  let q = xz * 0.03 + time * vec2<f32>(0.021, 0.008);
  let n = smoothstep(0.35, 0.7, feGFbm(q, tex));
  return min(mist * 0.74 * (n * 0.85 + 0.15), 1.0);
}
`, WGSL_PRELUDE_FNS);

const wgslIGFoamLace = makeWgslFn(`
fn feIGFoamLace(w: vec2<f32>, night: f32, time: f32, tex: texture_2d<f32>) -> f32 {
  let a = feGNoise(w * 1.85 + vec2<f32>(time * 0.31, time * -0.17), tex);
  let b = feGNoise(w * 4.1 - vec2<f32>(time * 0.23, time * 0.29) + vec2<f32>(11.0), tex);
  return smoothstep(0.28, 0.76, a * mix(0.65, 0.88, night) + b * mix(0.35, 0.12, night));
}
`, WGSL_PRELUDE_FNS);

const wgslFnImpl = makeWgslFn(`
fn feIslandGround(
  w: vec2<f32>, fdIn: vec2<f32>, inField: f32, wpx: f32, lenDw: f32, coastPx: f32,
  flags: vec4<f32>,
  fOrigin: vec2<f32>, fCell: f32, fDims: vec2<f32>, aoVal: f32,
  camPos: vec3<f32>, time: f32, night: f32, mist: f32, skyTint: vec3<f32>, lampColor: vec3<f32>,
  sunDir: vec3<f32>, wetness: f32, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>,
  horizonLight: vec3<f32>, horizonClear: f32,
  wakeOn: f32, wakeCenter: vec2<f32>, wakeSpan: f32, wakeTexel: f32,
  foamOn: f32, foamCenter: vec2<f32>, foamSpan: f32,
  pc: vec4<f32>, pGridOn: f32, pInfo: vec4<f32>, pCell: f32, lInfo: vec4<f32>,
  noiseTex: texture_2d<f32>, urbanTex: texture_2d<f32>, wakeTex: texture_2d<f32>, foamTex: texture_2d<f32>,
  pGrid: texture_2d<f32>, lGrid: texture_2d<f32>
) -> mat4x4<f32> {
  let spot = vec3<f32>(w.x, 0.0, w.y);
  var glow = vec3<f32>(0.0);
  var lights = vec3<f32>(0.0);
  let fd = select(vec2<f32>(-200.0, -200.0), fdIn, inField > 0.5);
  let sand = select(-100.0, fd.y + (feGNoise(w * 0.12, noiseTex) - 0.5) * 6.0, fd.y > -20.0);
  var outC = vec3<f32>(0.0);
  var water = 0.0;
  let isInland = fd.x > 12.0 && fd.y < -12.0;
  var coast = 0.0;
  var px = 0.02;
  var beachK = 0.0;
  var wave = 0.0;
  var reach = 0.5;
  var edge = 0.0;
  var seaK = 0.0;
  if (!isInland) {
    let ragged = (feGFbm(w * 0.09, noiseTex) - 0.5) * 3.0 + (feGNoise(w * 0.6, noiseTex) - 0.5) * 0.8;
    coast = fd.x + ragged;
    px = coastPx;
    beachK = 1.0 - smoothstep(3.0, 20.0, coast - sand);
    wave = fract(time / ${WAVE_PERIOD}.0 + feGNoise(w * 0.017, noiseTex) * 0.9 + feGNoise(w * 0.07, noiseTex) * 0.08);
    let run = select(1.0 - smoothstep(0.2, 0.95, wave), sin(wave / 0.2 * 1.5708), wave < 0.2);
    reach = mix(0.5, 4.0, beachK);
    edge = reach * run - 0.6 + (feGNoise(w * 0.9 + vec2<f32>(0.0, time * 0.15), noiseTex) - 0.5) * 0.7 * beachK;
    seaK = smoothstep(-px, px, edge - coast);
    water = seaK;
  }
  var landC = vec3<f32>(0.0);
  if (isInland || seaK < 1.0) {
    landC = feIGLandOnly(w, sand, wpx, lenDw, flags.x, flags.y, aoVal, fOrigin, fCell, fDims, urbanTex, night, time, wetness, noiseTex);
  }
  if (isInland) {
    outC = landC;
  } else {
    let day = 1.0 - night;
    var c = landC;
    let wetSand = ${wSrgb(0.76, 0.66, 0.47)} * mix(vec3<f32>(1.0), vec3<f32>(0.23, 0.26, 0.32), night);
    var sheen = 0.0;
    if (seaK < 1.0) {
      let ripple = sin(dot(w, vec2<f32>(0.83, 0.55)) * 4.0 + feGNoise(w * 0.35, noiseTex) * 6.0) * 0.5 + 0.5;
      let dry = ${wSrgb(0.93, 0.84, 0.6)} * (0.93 + feGNoise(w * 1.7 + vec2<f32>(0.0, feGNoise(w * 0.4, noiseTex) * 3.0), noiseTex) * 0.07 + ripple * 0.03) * mix(vec3<f32>(1.0), vec3<f32>(0.3, 0.32, 0.38), night);
      let rim = 1.0 - smoothstep(1.5, 4.5, coast);
      let beach = max(smoothstep(-px, px, sand), rim);
      c = mix(c, dry, beach);
      let tideLine = reach + 0.4;
      let wet = 1.0 - smoothstep(tideLine - 1.2, tideLine + 0.4, coast);
      let fresh = select(0.0, exp(max(coast - edge, 0.0) * -0.8) * (1.0 - smoothstep(0.55, 1.0, wave)), wave > 0.2);
      c = mix(c, wetSand, clamp(wet * 0.75 + fresh * 0.4, 0.0, 1.0) * beach);
      c *= 1.0 - fresh * 0.18 * beach;
      let wrack = feGBand(coast, tideLine - 0.1, tideLine + 0.4, 0.3) * smoothstep(0.72, 0.85, feGNoise(w * 2.3, noiseTex)) * beachK;
      c = mix(c, ${wSrgb(0.55, 0.47, 0.32)}, wrack * 0.3);
      sheen = (wet * 0.3 + fresh) * beach;
    }
    var sea = vec3<f32>(0.0);
    if (seaK > 0.0) {
      let off = -coast;
      let d = max(off, 0.0) * 0.18 + smoothstep(30.0, 65.0, off) * 14.0;
      let c1 = feGNoise(w * 1.3 + vec2<f32>(time * 0.27, time * 0.11), noiseTex);
      var caustic = 0.0;
      if (flags.z > 0.5 && d < 6.0 && sunDir.y > 0.25) {
        let c2 = feGNoise(w * 2.1 + vec2<f32>(time * -0.2, time * 0.24) + vec2<f32>(5.3), noiseTex);
        caustic = pow(1.0 - abs(c1 - c2), 14.0) * smoothstep(0.1, 0.6, d) * (1.0 - smoothstep(1.5, 6.0, d)) * smoothstep(0.25, 0.6, sunDir.y) * (feGNoise(w * 0.04, noiseTex) * 0.8 + 0.6);
      }
      var bottom = ${wSrgb(0.86, 0.78, 0.58)} * (sin(dot(w, vec2<f32>(0.4, 0.92)) * 2.2 + c1 * 4.0) * 0.1 + 0.9);
      let grassBed = select(0.0, smoothstep(0.55, 0.7, feGFbm(w * 0.05 + vec2<f32>(3.0), noiseTex)) * smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(12.0, 16.0, d)), d > 1.2 && d < 16.0);
      bottom = mix(bottom, ${wSrgb(0.2, 0.3, 0.16)}, grassBed * 0.8);
      bottom *= caustic * 0.35 + 1.0;
      let through = exp(-d * vec3<f32>(1.1, 0.3, 0.22));
      let deepWater = mix(${wSrgb(0.1, 0.6, 0.66)}, ${wSrgb(0.03, 0.22, 0.45)}, smoothstep(30.0, 70.0, off));
      sea = bottom * through + deepWater * (1.0 - through);
      sea = mix(sea, mix(wetSand, ${wSrgb(0.45, 0.78, 0.7)}, 0.3), (1.0 - smoothstep(0.0, 1.5, off)) * beachK * 0.6);
      let waves = feGNoise(w * 0.3 + vec2<f32>(time * 0.22, time * 0.08), noiseTex) * 0.6 + feGNoise(w * 0.9 - vec2<f32>(time * 0.35, time * -0.12), noiseTex) * 0.4;
      sea *= waves * 0.12 + 0.93;
      sea *= mix(vec3<f32>(1.0), mix(vec3<f32>(0.14, 0.14, 0.18), vec3<f32>(0.05, 0.06, 0.095), smoothstep(2.0, 26.0, off)), night);
      var wake = vec2<f32>(0.0);
      var wakeFoam = 0.0;
      if (wakeOn > 0.0) {
        let q = (w - wakeCenter) / wakeSpan + vec2<f32>(0.5);
        let edgeW = smoothstep(0.04, 0.2, min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)));
        if (edgeW > 0.0) {
          let c0 = feIGBilinearClamp(wakeTex, q);
          let hx = feIGBilinearClamp(wakeTex, q + vec2<f32>(wakeTexel, 0.0)).r - feIGBilinearClamp(wakeTex, q - vec2<f32>(wakeTexel, 0.0)).r;
          let hz = feIGBilinearClamp(wakeTex, q + vec2<f32>(0.0, wakeTexel)).r - feIGBilinearClamp(wakeTex, q - vec2<f32>(0.0, wakeTexel)).r;
          let chopA = feGNoise(w * 1.15 + vec2<f32>(time * 0.55, time * -0.4), noiseTex);
          let chopB = feGNoise(w * 3.4 - vec2<f32>(time * 0.7, time * -0.5), noiseTex);
          let chop = (chopA * 0.6 + chopB * 0.4) * 0.85 + 0.22;
          let rawSlope = vec2<f32>(hx, hz) * edgeW;
          let hClamped = clamp(c0.r, -0.32, 0.32);
          wake = rawSlope * 0.5 * chop;
          sea *= hClamped * 0.14 * edgeW * chop + 1.0;
          let crest = smoothstep(0.08, 0.28, length(rawSlope) + max(hClamped, 0.0) * 0.5) * edgeW;
          wakeFoam = crest * smoothstep(0.42, 0.84, chopA * 0.55 + chopB * 0.45) * 0.52;
        }
      }
      var spume = wakeFoam;
      var wakeRibbon = wakeFoam * 0.55;
      let airTint = mix(${wSrgb(0.48, 0.72, 0.74)}, ${wSrgb(0.24, 0.3, 0.39)}, night);
      if (foamOn > 0.0) {
        let farF = abs(w - foamCenter);
        let inside = 1.0 - smoothstep(0.36, 0.48, max(farF.x, farF.y) / foamSpan);
        let left = feIGBilinearRepeat(foamTex, w / foamSpan);
        let cover = left.r * inside;
        if (cover > 0.01) {
          let drift = vec2<f32>(time * 0.13, time * -0.09);
          let large = feGNoise(w * 1.85 + drift, noiseTex);
          let small = feGNoise(w * 4.9 - drift, noiseTex);
          let bubbles = feGNoise(w * 13.1 + drift.yx, noiseTex);
          let web = large * 0.4 + small * 0.35 + bubbles * 0.25;
          let fromV = 0.84 - min(cover, 1.0) * 0.5;
          let froth = smoothstep(fromV, fromV + 0.26, web) * (bubbles * 0.55 + 0.45);
          let strings = (1.0 - smoothstep(0.01, 0.14, abs(large - small))) * smoothstep(0.28, 0.64, bubbles) * smoothstep(0.02, 0.45, cover) * 0.48;
          let thick = smoothstep(0.04, 0.65, cover);
          spume = max(spume, max(froth * smoothstep(0.0, 0.18, cover) * 0.88, strings) * mix(0.62, 1.0, thick));
          let softSheet = smoothstep(0.03, 0.52, cover) * (large * 0.32 + 0.68) * inside;
          wakeRibbon = max(wakeRibbon, softSheet);
          let aerated = clamp(left.g * inside * 0.62 + softSheet * 0.48, 0.0, 0.78);
          sea = mix(sea, sea * mix(0.65, 0.52, night) + airTint * mix(0.42, 0.68, night), aerated);
        }
      }
      let lace = feIGFoamLace(w, night, time, noiseTex);
      let offW = off + (feGNoise(w * 0.045, noiseTex) - 0.5) * 4.0 + (feGNoise(w * 0.13 + vec2<f32>(3.1), noiseTex) - 0.5) * 1.1;
      let u = fract(offW / ${WAVE_SPACING} + wave);
      let breakK = smoothstep(-26.0, -8.0, coast) * (1.0 - smoothstep(-1.0, 0.5, coast)) * mix(0.25, 1.0, beachK);
      let face = smoothstep(0.88, 0.99, u) * (1.0 - smoothstep(0.99, 1.0, u)) * mix(0.42, 1.0, lace);
      let trail = 1.0 - smoothstep(0.0, 0.22, u);
      let breakers = (face * 0.85 + trail * 0.62 * lace) * breakK * smoothstep(0.25, 0.62, feGNoise(w * 0.11 + vec2<f32>(time * 0.05, 0.0), noiseTex)) * mix(1.0, 0.45, night);
      let lip = (1.0 - smoothstep(0.0, beachK * 0.75 + 0.55, edge - coast)) * mix(0.28, 0.88, lace) * mix(1.0, 0.72, night);
      let leftW = select(0.0, (1.0 - smoothstep(0.0, 2.8, edge - coast)) * lace * (1.0 - smoothstep(0.36, 0.88, wave)) * beachK * mix(0.78, 0.5, night), wave > 0.2);
      let surf = (1.0 - smoothstep(0.0, 2.2, off)) * lace * (1.0 - beachK) * mix(0.52, 0.36, night);
      let shoreFoam = clamp(max(max(breakers, lip), max(leftW, surf)), 0.0, 1.0);
      let foam = clamp(max(shoreFoam, spume), 0.0, 1.0);
      let shoreTint = mix(${wSrgb(0.93, 0.97, 0.96)}, ${wSrgb(0.16, 0.2, 0.26)}, night);
      sea = mix(sea, shoreTint, shoreFoam * mix(0.82, 0.52, night));
      let wakeTint = mix(${wSrgb(0.93, 0.97, 0.96)}, ${wSrgb(0.32, 0.39, 0.48)}, night);
      sea = mix(sea, wakeTint, wakeRibbon * night * 0.72);
      sea = mix(sea, mix(${wSrgb(0.94, 0.98, 0.97)}, ${wSrgb(0.38, 0.46, 0.56)}, night), spume * mix(0.84, 0.68, night));
      let n = normalize(vec3<f32>((waves - 0.5) * 0.3 - wake.x * 2.0, 1.0, (feGNoise(w * 0.5 + vec2<f32>(time * 0.3), noiseTex) - 0.5) * 0.3 - wake.y * 2.0));
      let v = normalize(camPos - spot);
      let fres = pow(1.0 - max(dot(n, v), 0.0), 5.0) * 0.5 + 0.03;
      let calm = 1.0 - foam;
      glow += seaK * calm * skyTint * (waves * 0.03 + 0.03 + fres) * (1.0 - night * 0.85);
      if (night > 0.02) {
        let flatD = length(w - camPos.xz);
        let fine = 1.0 - smoothstep(25.0, 90.0, flatD);
        let longN = feGNoise(w * vec2<f32>(0.55, 0.62) - vec2<f32>(time * 0.3, time * -0.35), noiseTex);
        var rip = longN;
        var fleck = smoothstep(0.46, 0.82, longN);
        if (fine > 0.0) {
          let a = feGNoise(w * vec2<f32>(1.9, 2.2) + vec2<f32>(time * 0.55, time * -0.32), noiseTex);
          let b = feGNoise(w * 2.8 - vec2<f32>(time * 0.4, time * 0.5), noiseTex);
          let threads = (1.0 - smoothstep(0.05, 0.28, abs(a - longN))) * smoothstep(0.34, 0.8, b);
          rip = mix(longN, (a + longN) * 0.5, fine);
          fleck = mix(fleck, threads, fine * 0.7);
        }
        let back = reflect(-v, normalize(n + vec3<f32>((rip - 0.5) * 0.24, 0.0, (waves - 0.5) * 0.24)));
        let side = back.x * horizonLight.z - back.z * horizonLight.x;
        let rise = back.y - horizonLight.y;
        let ahead = step(0.0, back.x * horizonLight.x + back.z * horizonLight.z);
        let path = exp(side * side * -40.0 - rise * rise * 7.0) * ahead * step(0.02, horizonLight.y);
        var sum = vec3<f32>(0.5, 0.64, 0.95) * path * (fleck * 0.42 + 0.06);
        if (off < 20.0 && flatD < 80.0) {
          let q = w + vec2<f32>((rip - 0.5) * 1.3, (waves - 0.5) * 1.3);
          sum += lampColor * min(feIGLampGlints(q, camPos, lGrid, lInfo, pc, pGridOn, pGrid, pInfo, pCell, time), 0.55) * (fleck * 0.45 + 0.28);
        }
        if (horizonClear > 0.02) {
          let to = (w - camPos.xz) / max(flatD, 0.1);
          let angle = atan2(to.x, to.y);
          let column = feGNoise(vec2<f32>(angle * 46.0 + rip * 0.5, 3.7), noiseTex) * 0.6 + feGNoise(vec2<f32>(angle * 131.0 + rip, 9.1), noiseTex) * 0.4;
          let reachIn = smoothstep(45.0, 220.0, flatD);
          let tint = mix(vec3<f32>(1.0, 0.56, 0.24), vec3<f32>(0.6, 0.62, 1.0), smoothstep(0.5, 0.6, feGNoise(vec2<f32>(angle * 23.0, 21.5), noiseTex)));
          sum += tint * smoothstep(0.42, 0.9, column) * reachIn * (fleck * 0.28 + 0.14) * horizonClear * 0.26;
        }
        lights = sum * night * calm * seaK;
      }
      if (night < 0.98) {
        let rip = (vec2<f32>(feGNoise(w * 3.1 + vec2<f32>(time * 0.9, 0.0), noiseTex), feGNoise(w * 3.7 - vec2<f32>(0.0, time * 0.8) + vec2<f32>(7.0), noiseTex)) - vec2<f32>(0.5));
        let ns = normalize(n + vec3<f32>(rip.x, 0.0, rip.y) * 0.35);
        glow += seaK * calm * vec3<f32>(1.0, 0.95, 0.85) * feIGGlint(spot, ns, 600.0, camPos, sunDir, night) * 2.5;
      }
    }
    glow += (1.0 - seaK) * sheen * (skyTint * 0.05 * day + vec3<f32>(1.0, 0.95, 0.85) * feIGGlint(spot, vec3<f32>(0.0, 1.0, 0.0), 60.0, camPos, sunDir, night) * 0.5);
    outC = mix(c, sea, seaK);
  }
  if (flags.y > 0.5) {
    outC *= mix(vec3<f32>(1.0), vec3<f32>(0.57, 0.65, 0.74), water);
    if (mist > 0.01) {
      let drift = feIGMist(w, time, mist, noiseTex) * (1.0 - smoothstep(10.0, 42.0, fd.x));
      let mistC = mix(vec3<f32>(0.6, 0.62, 0.66), skyTint, 0.22);
      outC = mix(outC, mistC, drift * 0.55);
    }
  }
  outC *= mix(feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, noiseTex), 1.0, water * 0.5);
  return mat4x4<f32>(vec4<f32>(outC, 1.0), vec4<f32>(glow, water), vec4<f32>(lights, 0.0), vec4<f32>(0.0));
}
`, [...WGSL_PRELUDE_FNS, wgslIslandGrassFn, wgslIGBilinearClamp, wgslIGBilinearRepeat, wgslIGPowerAt, wgslIGLampGlint, wgslIGLampGlints, wgslIGLandOnly, wgslIGGlint, wgslIGMist, wgslIGFoamLace]);

const glslIGBilinearClamp = makeGlslFn(`
vec4 feIGBilinearClamp(sampler2D tex, vec2 uv) {
  ivec2 dims = textureSize(tex, 0);
  vec2 p = uv * vec2(dims) - vec2(0.5);
  vec2 i = floor(p);
  vec2 f = fract(p);
  ivec2 maxC = max(dims - ivec2(1), ivec2(0));
  ivec2 p00 = clamp(ivec2(i), ivec2(0), maxC);
  ivec2 p10 = clamp(ivec2(i) + ivec2(1, 0), ivec2(0), maxC);
  ivec2 p01 = clamp(ivec2(i) + ivec2(0, 1), ivec2(0), maxC);
  ivec2 p11 = clamp(ivec2(i) + ivec2(1, 1), ivec2(0), maxC);
  vec4 a = texelFetch(tex, p00, 0);
  vec4 b = texelFetch(tex, p10, 0);
  vec4 c = texelFetch(tex, p01, 0);
  vec4 d = texelFetch(tex, p11, 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`);

const glslIGBilinearRepeat = makeGlslFn(`
vec4 feIGBilinearRepeat(sampler2D tex, vec2 uv) {
  ivec2 dims = textureSize(tex, 0);
  vec2 p = uv * vec2(dims) - vec2(0.5);
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  int x0 = ((i.x % dims.x) + dims.x) % dims.x;
  int y0 = ((i.y % dims.y) + dims.y) % dims.y;
  int x1 = (x0 + 1) % dims.x;
  int y1 = (y0 + 1) % dims.y;
  vec4 a = texelFetch(tex, ivec2(x0, y0), 0);
  vec4 b = texelFetch(tex, ivec2(x1, y0), 0);
  vec4 c = texelFetch(tex, ivec2(x0, y1), 0);
  vec4 d = texelFetch(tex, ivec2(x1, y1), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`);

const glslIGPowerAt = makeGlslFn(`
float feIGPowerAt(vec2 xz, vec4 pc, float gridOn, sampler2D pGrid, vec4 pInfo, float pCell, float time) {
  float on = 1.0;
  if (pc.z > 0.0) {
    vec2 cell = floor(xz * ${INV_POWER_CELL});
    float h = fract(cell.x * 0.754877 + cell.y * 0.56984);
    vec2 to = (cell + vec2(0.5)) * ${POWER_CELL}.0 - pc.xy;
    float left = sqrt(dot(to, to)) + h * 30.0 - pc.z;
    float stutter = step(0.45, fract(sin(floor(time * 11.0) + h * 50.0) * 43.7));
    on = left <= 0.0 ? 0.0 : (left < ${POWER_FLICKER}.0 ? stutter : 1.0);
  }
  if (gridOn > 0.0) {
    vec2 gCell = floor((xz - pInfo.xy) / pCell);
    if (gCell.x >= 0.0 && gCell.y >= 0.0 && gCell.x < pInfo.z && gCell.y < pInfo.w) {
      float g = texelFetch(pGrid, ivec2(gCell), 0).r;
      float gh = fract(gCell.x * 0.754877 + gCell.y * 0.56984);
      float gstutter = step(1.0 - g, fract(sin(floor(time * 13.0) + gh * 67.0) * 43.7));
      on *= g > 0.99 ? 1.0 : (g < 0.01 ? 0.0 : gstutter);
    }
  }
  return on;
}
`);

const glslIGLampGlint = makeGlslFn(`
float feIGLampGlint(vec2 wp, vec2 lamp, vec3 cam) {
  float t = cam.y / (cam.y + ${UB_LAMP_H});
  vec2 at = cam.xz + (lamp - cam.xz) * t;
  vec2 toward = cam.xz - at;
  float len = length(toward);
  vec2 u = len > 0.01 ? toward / max(len, 0.01) : vec2(0.0, 1.0);
  vec2 d = wp - at;
  float along = dot(d, u);
  float across = d.x * u.y - d.y * u.x;
  float a = along > 0.0 ? along / 3.6 : along / 1.3;
  return exp(-(a * a) - (across * across) / 0.16);
}
`);

const glslIGLampGlints = makeGlslFn(`
float feIGLampGlints(
  vec2 wp, vec3 cam, sampler2D lGrid, vec4 lInfo,
  vec4 pc, float gridOn, sampler2D pGrid, vec4 pInfo, float pCell, float time
) {
  float sum = 0.0;
  vec2 c = floor((wp - lInfo.xy) * ${INV_LAMP_CELL});
  if (c.x >= 0.0 && c.y >= 0.0 && c.x < lInfo.z && c.y < lInfo.w) {
    ivec2 ci = ivec2(c);
    for (int i = 0; i < ${LAMP_TEXELS}; i++) {
      vec4 h = texelFetch(lGrid, ivec2(ci.x * ${LAMP_TEXELS} + i, ci.y), 0);
      if (h.x > 9.0e4) break;
      sum += feIGLampGlint(wp, h.xy, cam) * feIGPowerAt(h.xy, pc, gridOn, pGrid, pInfo, pCell, time);
      if (h.z < 9.0e4) {
        sum += feIGLampGlint(wp, h.zw, cam) * feIGPowerAt(h.zw, pc, gridOn, pGrid, pInfo, pCell, time);
      }
    }
  }
  return sum;
}
`, [glslIGLampGlint, glslIGPowerAt]);

const glslIGLandOnly = makeGlslFn(`
vec3 feIGLandOnly(
  vec2 w, float sand, float wpx, float lenDw, float isUrban, float isQuay, float aoVal,
  vec2 fOrigin, float fCell, vec2 fDims, sampler2D urbanTex,
  float night, float time, float wetness, sampler2D noiseTex
) {
  if (isUrban > 0.5) {
    vec2 cell = floor((w - fOrigin) / fCell);
    ivec2 cc = ivec2(clamp(cell, vec2(0.0), fDims - vec2(1.0)));
    if (texelFetch(urbanTex, cc, 0).r > 0.5) {
      vec2 fr = fract(w / 4.0);
      float slab = feGLine(fr.x - 0.5, 0.496, wpx / 4.0) * feGLine(fr.y - 0.5, 0.496, wpx / 4.0);
      vec3 paved = ${gSrgb(0.46, 0.45, 0.43)} * (feGFbm(w * 0.3, noiseTex) * 0.2 + 0.85) * (1.0 - (1.0 - slab) * 0.3);
      return paved * mix(0.5, 1.0, aoVal) * (1.0 - wetness * 0.25);
    }
    return feGIslandGrass(w, sand, lenDw, night, time, noiseTex);
  }
  if (isQuay > 0.5) {
    float wear = feGNoise(w * 0.21, noiseTex);
    float verge = smoothstep(124.0, 143.0, abs(w.y) + wear * 9.0);
    float grit = (feGNoise(w * 7.2, noiseTex) - 0.5) * (1.0 - smoothstep(0.07, 0.25, wpx));
    vec3 ballast = mix(${gSrgb(0.38, 0.39, 0.4)}, ${gSrgb(0.52, 0.5, 0.45)}, wear) * (grit * 0.32 + 1.0);
    return mix(ballast, feGIslandGrass(w, sand, lenDw, night, time, noiseTex), verge);
  }
  return feGIslandGrass(w, sand, lenDw, night, time, noiseTex);
}
`, [...GLSL_PRELUDE_FNS, glslIslandGrassFn]);

const glslIGGlint = makeGlslFn(`
float feIGGlint(vec3 wp, vec3 n, float sharp, vec3 camPos, vec3 sunDir, float night) {
  vec3 v = normalize(camPos - wp);
  float s = max(dot(reflect(-sunDir, n), v), 0.0);
  return pow(s, sharp) * (1.0 - night);
}
`);

const glslIGMist = makeGlslFn(`
float feIGMist(vec2 xz, float time, float mist, sampler2D tex) {
  vec2 q = xz * 0.03 + time * vec2(0.021, 0.008);
  float n = smoothstep(0.35, 0.7, feGFbm(q, tex));
  return min(mist * 0.74 * (n * 0.85 + 0.15), 1.0);
}
`, GLSL_PRELUDE_FNS);

const glslIGFoamLace = makeGlslFn(`
float feIGFoamLace(vec2 w, float night, float time, sampler2D tex) {
  float a = feGNoise(w * 1.85 + vec2(time * 0.31, time * -0.17), tex);
  float b = feGNoise(w * 4.1 - vec2(time * 0.23, time * 0.29) + vec2(11.0), tex);
  return smoothstep(0.28, 0.76, a * mix(0.65, 0.88, night) + b * mix(0.35, 0.12, night));
}
`, GLSL_PRELUDE_FNS);

const glslFnImpl = makeGlslFn(`
mat4 feIslandGround(
  vec2 w, vec2 fdIn, float inField, float wpx, float lenDw, float coastPx,
  vec4 flags,
  vec2 fOrigin, float fCell, vec2 fDims, float aoVal,
  vec3 camPos, float time, float night, float mist, vec3 skyTint, vec3 lampColor,
  vec3 sunDir, float wetness, vec4 cloudShape, vec4 cloudPlane, vec4 flyer,
  vec3 horizonLight, float horizonClear,
  float wakeOn, vec2 wakeCenter, float wakeSpan, float wakeTexel,
  float foamOn, vec2 foamCenter, float foamSpan,
  vec4 pc, float pGridOn, vec4 pInfo, float pCell, vec4 lInfo,
  sampler2D noiseTex, sampler2D urbanTex, sampler2D wakeTex, sampler2D foamTex,
  sampler2D pGrid, sampler2D lGrid
) {
  vec3 spot = vec3(w.x, 0.0, w.y);
  vec3 glow = vec3(0.0);
  vec3 lights = vec3(0.0);
  vec2 fd = inField > 0.5 ? fdIn : vec2(-200.0, -200.0);
  float sand = fd.y > -20.0 ? fd.y + (feGNoise(w * 0.12, noiseTex) - 0.5) * 6.0 : -100.0;
  vec3 outC = vec3(0.0);
  float water = 0.0;
  bool isInland = fd.x > 12.0 && fd.y < -12.0;
  float coast = 0.0;
  float px = 0.02;
  float beachK = 0.0;
  float wave = 0.0;
  float reach = 0.5;
  float edge = 0.0;
  float seaK = 0.0;
  if (!isInland) {
    float ragged = (feGFbm(w * 0.09, noiseTex) - 0.5) * 3.0 + (feGNoise(w * 0.6, noiseTex) - 0.5) * 0.8;
    coast = fd.x + ragged;
    px = coastPx;
    beachK = 1.0 - smoothstep(3.0, 20.0, coast - sand);
    wave = fract(time / ${WAVE_PERIOD}.0 + feGNoise(w * 0.017, noiseTex) * 0.9 + feGNoise(w * 0.07, noiseTex) * 0.08);
    float run = wave < 0.2 ? sin(wave / 0.2 * 1.5708) : (1.0 - smoothstep(0.2, 0.95, wave));
    reach = mix(0.5, 4.0, beachK);
    edge = reach * run - 0.6 + (feGNoise(w * 0.9 + vec2(0.0, time * 0.15), noiseTex) - 0.5) * 0.7 * beachK;
    seaK = smoothstep(-px, px, edge - coast);
    water = seaK;
  }
  vec3 landC = vec3(0.0);
  if (isInland || seaK < 1.0) {
    landC = feIGLandOnly(w, sand, wpx, lenDw, flags.x, flags.y, aoVal, fOrigin, fCell, fDims, urbanTex, night, time, wetness, noiseTex);
  }
  if (isInland) {
    outC = landC;
  } else {
    float day = 1.0 - night;
    vec3 c = landC;
    vec3 wetSand = ${gSrgb(0.76, 0.66, 0.47)} * mix(vec3(1.0), vec3(0.23, 0.26, 0.32), night);
    float sheen = 0.0;
    if (seaK < 1.0) {
      float ripple = sin(dot(w, vec2(0.83, 0.55)) * 4.0 + feGNoise(w * 0.35, noiseTex) * 6.0) * 0.5 + 0.5;
      vec3 dry = ${gSrgb(0.93, 0.84, 0.6)} * (0.93 + feGNoise(w * 1.7 + vec2(0.0, feGNoise(w * 0.4, noiseTex) * 3.0), noiseTex) * 0.07 + ripple * 0.03) * mix(vec3(1.0), vec3(0.3, 0.32, 0.38), night);
      float rim = 1.0 - smoothstep(1.5, 4.5, coast);
      float beach = max(smoothstep(-px, px, sand), rim);
      c = mix(c, dry, beach);
      float tideLine = reach + 0.4;
      float wet = 1.0 - smoothstep(tideLine - 1.2, tideLine + 0.4, coast);
      float fresh = wave > 0.2 ? exp(max(coast - edge, 0.0) * -0.8) * (1.0 - smoothstep(0.55, 1.0, wave)) : 0.0;
      c = mix(c, wetSand, clamp(wet * 0.75 + fresh * 0.4, 0.0, 1.0) * beach);
      c *= 1.0 - fresh * 0.18 * beach;
      float wrack = feGBand(coast, tideLine - 0.1, tideLine + 0.4, 0.3) * smoothstep(0.72, 0.85, feGNoise(w * 2.3, noiseTex)) * beachK;
      c = mix(c, ${gSrgb(0.55, 0.47, 0.32)}, wrack * 0.3);
      sheen = (wet * 0.3 + fresh) * beach;
    }
    vec3 sea = vec3(0.0);
    if (seaK > 0.0) {
      float off = -coast;
      float d = max(off, 0.0) * 0.18 + smoothstep(30.0, 65.0, off) * 14.0;
      float c1 = feGNoise(w * 1.3 + vec2(time * 0.27, time * 0.11), noiseTex);
      float caustic = 0.0;
      if (flags.z > 0.5 && d < 6.0 && sunDir.y > 0.25) {
        float c2 = feGNoise(w * 2.1 + vec2(time * -0.2, time * 0.24) + vec2(5.3), noiseTex);
        caustic = pow(1.0 - abs(c1 - c2), 14.0) * smoothstep(0.1, 0.6, d) * (1.0 - smoothstep(1.5, 6.0, d)) * smoothstep(0.25, 0.6, sunDir.y) * (feGNoise(w * 0.04, noiseTex) * 0.8 + 0.6);
      }
      vec3 bottom = ${gSrgb(0.86, 0.78, 0.58)} * (sin(dot(w, vec2(0.4, 0.92)) * 2.2 + c1 * 4.0) * 0.1 + 0.9);
      float grassBed = (d > 1.2 && d < 16.0) ? smoothstep(0.55, 0.7, feGFbm(w * 0.05 + vec2(3.0), noiseTex)) * smoothstep(1.2, 3.0, d) * (1.0 - smoothstep(12.0, 16.0, d)) : 0.0;
      bottom = mix(bottom, ${gSrgb(0.2, 0.3, 0.16)}, grassBed * 0.8);
      bottom *= caustic * 0.35 + 1.0;
      vec3 through = exp(-d * vec3(1.1, 0.3, 0.22));
      vec3 deepWater = mix(${gSrgb(0.1, 0.6, 0.66)}, ${gSrgb(0.03, 0.22, 0.45)}, smoothstep(30.0, 70.0, off));
      sea = bottom * through + deepWater * (1.0 - through);
      sea = mix(sea, mix(wetSand, ${gSrgb(0.45, 0.78, 0.7)}, 0.3), (1.0 - smoothstep(0.0, 1.5, off)) * beachK * 0.6);
      float waves = feGNoise(w * 0.3 + vec2(time * 0.22, time * 0.08), noiseTex) * 0.6 + feGNoise(w * 0.9 - vec2(time * 0.35, time * -0.12), noiseTex) * 0.4;
      sea *= waves * 0.12 + 0.93;
      sea *= mix(vec3(1.0), mix(vec3(0.14, 0.14, 0.18), vec3(0.05, 0.06, 0.095), smoothstep(2.0, 26.0, off)), night);
      vec2 wake = vec2(0.0);
      float wakeFoam = 0.0;
      if (wakeOn > 0.0) {
        vec2 q = (w - wakeCenter) / wakeSpan + vec2(0.5);
        float edgeW = smoothstep(0.04, 0.2, min(min(q.x, q.y), min(1.0 - q.x, 1.0 - q.y)));
        if (edgeW > 0.0) {
          vec4 c0 = feIGBilinearClamp(wakeTex, q);
          float hx = feIGBilinearClamp(wakeTex, q + vec2(wakeTexel, 0.0)).r - feIGBilinearClamp(wakeTex, q - vec2(wakeTexel, 0.0)).r;
          float hz = feIGBilinearClamp(wakeTex, q + vec2(0.0, wakeTexel)).r - feIGBilinearClamp(wakeTex, q - vec2(0.0, wakeTexel)).r;
          float chopA = feGNoise(w * 1.15 + vec2(time * 0.55, time * -0.4), noiseTex);
          float chopB = feGNoise(w * 3.4 - vec2(time * 0.7, time * -0.5), noiseTex);
          float chop = (chopA * 0.6 + chopB * 0.4) * 0.85 + 0.22;
          vec2 rawSlope = vec2(hx, hz) * edgeW;
          float hClamped = clamp(c0.r, -0.32, 0.32);
          wake = rawSlope * 0.5 * chop;
          sea *= hClamped * 0.14 * edgeW * chop + 1.0;
          float crest = smoothstep(0.08, 0.28, length(rawSlope) + max(hClamped, 0.0) * 0.5) * edgeW;
          wakeFoam = crest * smoothstep(0.42, 0.84, chopA * 0.55 + chopB * 0.45) * 0.52;
        }
      }
      float spume = wakeFoam;
      float wakeRibbon = wakeFoam * 0.55;
      vec3 airTint = mix(${gSrgb(0.48, 0.72, 0.74)}, ${gSrgb(0.24, 0.3, 0.39)}, night);
      if (foamOn > 0.0) {
        vec2 farF = abs(w - foamCenter);
        float inside = 1.0 - smoothstep(0.36, 0.48, max(farF.x, farF.y) / foamSpan);
        vec4 left = feIGBilinearRepeat(foamTex, w / foamSpan);
        float cover = left.r * inside;
        if (cover > 0.01) {
          vec2 drift = vec2(time * 0.13, time * -0.09);
          float large = feGNoise(w * 1.85 + drift, noiseTex);
          float small = feGNoise(w * 4.9 - drift, noiseTex);
          float bubbles = feGNoise(w * 13.1 + drift.yx, noiseTex);
          float web = large * 0.4 + small * 0.35 + bubbles * 0.25;
          float fromV = 0.84 - min(cover, 1.0) * 0.5;
          float froth = smoothstep(fromV, fromV + 0.26, web) * (bubbles * 0.55 + 0.45);
          float strings = (1.0 - smoothstep(0.01, 0.14, abs(large - small))) * smoothstep(0.28, 0.64, bubbles) * smoothstep(0.02, 0.45, cover) * 0.48;
          float thick = smoothstep(0.04, 0.65, cover);
          spume = max(spume, max(froth * smoothstep(0.0, 0.18, cover) * 0.88, strings) * mix(0.62, 1.0, thick));
          float softSheet = smoothstep(0.03, 0.52, cover) * (large * 0.32 + 0.68) * inside;
          wakeRibbon = max(wakeRibbon, softSheet);
          float aerated = clamp(left.g * inside * 0.62 + softSheet * 0.48, 0.0, 0.78);
          sea = mix(sea, sea * mix(0.65, 0.52, night) + airTint * mix(0.42, 0.68, night), aerated);
        }
      }
      float lace = feIGFoamLace(w, night, time, noiseTex);
      float offW = off + (feGNoise(w * 0.045, noiseTex) - 0.5) * 4.0 + (feGNoise(w * 0.13 + vec2(3.1), noiseTex) - 0.5) * 1.1;
      float u = fract(offW / ${WAVE_SPACING} + wave);
      float breakK = smoothstep(-26.0, -8.0, coast) * (1.0 - smoothstep(-1.0, 0.5, coast)) * mix(0.25, 1.0, beachK);
      float face = smoothstep(0.88, 0.99, u) * (1.0 - smoothstep(0.99, 1.0, u)) * mix(0.42, 1.0, lace);
      float trail = 1.0 - smoothstep(0.0, 0.22, u);
      float breakers = (face * 0.85 + trail * 0.62 * lace) * breakK * smoothstep(0.25, 0.62, feGNoise(w * 0.11 + vec2(time * 0.05, 0.0), noiseTex)) * mix(1.0, 0.45, night);
      float lip = (1.0 - smoothstep(0.0, beachK * 0.75 + 0.55, edge - coast)) * mix(0.28, 0.88, lace) * mix(1.0, 0.72, night);
      float leftW = wave > 0.2 ? (1.0 - smoothstep(0.0, 2.8, edge - coast)) * lace * (1.0 - smoothstep(0.36, 0.88, wave)) * beachK * mix(0.78, 0.5, night) : 0.0;
      float surf = (1.0 - smoothstep(0.0, 2.2, off)) * lace * (1.0 - beachK) * mix(0.52, 0.36, night);
      float shoreFoam = clamp(max(max(breakers, lip), max(leftW, surf)), 0.0, 1.0);
      float foam = clamp(max(shoreFoam, spume), 0.0, 1.0);
      vec3 shoreTint = mix(${gSrgb(0.93, 0.97, 0.96)}, ${gSrgb(0.16, 0.2, 0.26)}, night);
      sea = mix(sea, shoreTint, shoreFoam * mix(0.82, 0.52, night));
      vec3 wakeTint = mix(${gSrgb(0.93, 0.97, 0.96)}, ${gSrgb(0.32, 0.39, 0.48)}, night);
      sea = mix(sea, wakeTint, wakeRibbon * night * 0.72);
      sea = mix(sea, mix(${gSrgb(0.94, 0.98, 0.97)}, ${gSrgb(0.38, 0.46, 0.56)}, night), spume * mix(0.84, 0.68, night));
      vec3 n = normalize(vec3((waves - 0.5) * 0.3 - wake.x * 2.0, 1.0, (feGNoise(w * 0.5 + vec2(time * 0.3), noiseTex) - 0.5) * 0.3 - wake.y * 2.0));
      vec3 v = normalize(camPos - spot);
      float fres = pow(1.0 - max(dot(n, v), 0.0), 5.0) * 0.5 + 0.03;
      float calm = 1.0 - foam;
      glow += seaK * calm * skyTint * (waves * 0.03 + 0.03 + fres) * (1.0 - night * 0.85);
      if (night > 0.02) {
        float flatD = length(w - camPos.xz);
        float fine = 1.0 - smoothstep(25.0, 90.0, flatD);
        float longN = feGNoise(w * vec2(0.55, 0.62) - vec2(time * 0.3, time * -0.35), noiseTex);
        float rip = longN;
        float fleck = smoothstep(0.46, 0.82, longN);
        if (fine > 0.0) {
          float a = feGNoise(w * vec2(1.9, 2.2) + vec2(time * 0.55, time * -0.32), noiseTex);
          float b = feGNoise(w * 2.8 - vec2(time * 0.4, time * 0.5), noiseTex);
          float threads = (1.0 - smoothstep(0.05, 0.28, abs(a - longN))) * smoothstep(0.34, 0.8, b);
          rip = mix(longN, (a + longN) * 0.5, fine);
          fleck = mix(fleck, threads, fine * 0.7);
        }
        vec3 back = reflect(-v, normalize(n + vec3((rip - 0.5) * 0.24, 0.0, (waves - 0.5) * 0.24)));
        float side = back.x * horizonLight.z - back.z * horizonLight.x;
        float rise = back.y - horizonLight.y;
        float ahead = step(0.0, back.x * horizonLight.x + back.z * horizonLight.z);
        float path = exp(side * side * -40.0 - rise * rise * 7.0) * ahead * step(0.02, horizonLight.y);
        vec3 sum = vec3(0.5, 0.64, 0.95) * path * (fleck * 0.42 + 0.06);
        if (off < 20.0 && flatD < 80.0) {
          vec2 q = w + vec2((rip - 0.5) * 1.3, (waves - 0.5) * 1.3);
          sum += lampColor * min(feIGLampGlints(q, camPos, lGrid, lInfo, pc, pGridOn, pGrid, pInfo, pCell, time), 0.55) * (fleck * 0.45 + 0.28);
        }
        if (horizonClear > 0.02) {
          vec2 to = (w - camPos.xz) / max(flatD, 0.1);
          float angle = atan(to.x, to.y);
          float column = feGNoise(vec2(angle * 46.0 + rip * 0.5, 3.7), noiseTex) * 0.6 + feGNoise(vec2(angle * 131.0 + rip, 9.1), noiseTex) * 0.4;
          float reachIn = smoothstep(45.0, 220.0, flatD);
          vec3 tint = mix(vec3(1.0, 0.56, 0.24), vec3(0.6, 0.62, 1.0), smoothstep(0.5, 0.6, feGNoise(vec2(angle * 23.0, 21.5), noiseTex)));
          sum += tint * smoothstep(0.42, 0.9, column) * reachIn * (fleck * 0.28 + 0.14) * horizonClear * 0.26;
        }
        lights = sum * night * calm * seaK;
      }
      if (night < 0.98) {
        vec2 rip = vec2(feGNoise(w * 3.1 + vec2(time * 0.9, 0.0), noiseTex), feGNoise(w * 3.7 - vec2(0.0, time * 0.8) + vec2(7.0), noiseTex)) - vec2(0.5);
        vec3 ns = normalize(n + vec3(rip.x, 0.0, rip.y) * 0.35);
        glow += seaK * calm * vec3(1.0, 0.95, 0.85) * feIGGlint(spot, ns, 600.0, camPos, sunDir, night) * 2.5;
      }
    }
    glow += (1.0 - seaK) * sheen * (skyTint * 0.05 * day + vec3(1.0, 0.95, 0.85) * feIGGlint(spot, vec3(0.0, 1.0, 0.0), 60.0, camPos, sunDir, night) * 0.5);
    outC = mix(c, sea, seaK);
  }
  if (flags.y > 0.5) {
    outC *= mix(vec3(1.0), vec3(0.57, 0.65, 0.74), water);
    if (mist > 0.01) {
      float drift = feIGMist(w, time, mist, noiseTex) * (1.0 - smoothstep(10.0, 42.0, fd.x));
      vec3 mistC = mix(vec3(0.6, 0.62, 0.66), skyTint, 0.22);
      outC = mix(outC, mistC, drift * 0.55);
    }
  }
  outC *= mix(feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, noiseTex), 1.0, water * 0.5);
  return mat4(vec4(outC, 1.0), vec4(glow, water), vec4(lights, 0.0), vec4(0.0));
}
`, [...GLSL_PRELUDE_FNS, glslIslandGrassFn, glslIGBilinearClamp, glslIGBilinearRepeat, glslIGPowerAt, glslIGLampGlint, glslIGLampGlints, glslIGLandOnly, glslIGGlint, glslIGMist, glslIGFoamLace]);

export function islandGroundNative(
  w: N, fdIn: N, inField: N, wpx: N, lenDw: N, coastPx: N,
  flags: N, fOrigin: N, fCell: N, fDims: N, aoVal: N, urbanTex: N,
): N {
  return new DualNativeNode(2201, 'mat4', wgslFnImpl, glslFnImpl, [
    w, fdIn, inField, wpx, lenDw, coastPx,
    flags, fOrigin, fCell, fDims, aoVal,
    cameraPosition, worldLight.time, worldLight.night, worldLight.mist, worldLight.skyTint, worldLight.lampColor,
    islandEnv.sunDir, islandEnv.wetness, islandEnv.cloudShape, islandEnv.cloudPlane, islandFlyer,
    seaHorizon.light, seaHorizon.clear,
    islandWake.on, islandWake.center, islandWake.span, islandWake.texel,
    islandWake.foamOn, islandWake.foamCenter, islandWake.foamSpan,
    worldLight.powerCut, worldLight.powerGridOn, worldLight.powerGridInfo, worldLight.powerGridCell, worldLight.lampGridInfo,
    worldLight.noise, urbanTex ?? worldLight.noise, islandWake.tex, islandWake.foam,
    worldLight.powerGrid, worldLight.lampGrid,
  ].map((x) => (typeof x === 'number' ? float(x) : x)));
}
