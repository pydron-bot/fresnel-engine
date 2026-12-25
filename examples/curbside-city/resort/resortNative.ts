/**
 * Native WGSL / GLSL implementation of Palmera's `resortMaterial` (`resort/material.ts`), collapsing
 * ~55,800 `getDataFromNode` calls (`95 ms` on `walls`, `70 ms` on `plain`) to a single `FunctionNode` returning
 * `mat4(vec4(color, smooth), vec4(glow, 0), 0, 0)`.
 */
import * as TSL from 'three/tsl';
import { worldLight } from '../../../src/kits/urban/index';
import { islandEnv, islandFlyer } from '../island/ubTsl';
import { DualNativeNode, GLSL_PRELUDE_FNS, WGSL_PRELUDE_FNS, makeGlslFn, makeWgslFn, type N } from '../island/nativeNode';
import { ACCENTS, FINISH, WINDOWS } from './mesher';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cameraPosition } = TSL as any;

const DEEP = 4.2;
const HIGH = 3.4;

const wgslResortIs = makeWgslFn(`
fn feResortIs(kind: f32, want: f32) -> f32 {
  return step(abs(kind - want), 8.9);
}
`);
const glslResortIs = makeGlslFn(`
float feResortIs(float kind, float want) {
  return step(abs(kind - want), 8.9);
}
`);

function buildWgsl(walls: boolean, phone: boolean, chase: boolean) {
  const wallFlag = walls ? '1.0' : '0.0';
  const phoneFlag = phone ? '1.0' : '0.0';
  const chaseFlag = chase ? '1.0' : '0.0';
  return makeWgslFn(`
fn feResortShade(
  p: vec3<f32>, nrmIn: vec3<f32>, posGeo: vec3<f32>, paint: vec4<f32>, face: vec4<f32>, px: f32,
  camPos: vec3<f32>, time: f32, night: f32, lateU: f32, skyTint: vec3<f32>, on: f32,
  wetness: f32, sunDir: vec3<f32>, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>,
  tex: texture_2d<f32>
) -> mat4x4<f32> {
  let w = p.xz;
  let nrm = normalize(nrmIn);
  let kind = floor(paint.a * 255.0 + 0.5);
  var c = pow(max(paint.rgb, vec3<f32>(0.0)), vec3<f32>(2.2));
  var glow = vec3<f32>(0.0);
  var smoothV = 0.12;
  let eye = camPos - p;
  let far = length(eye);
  let v = eye / max(far, 1e-6);
  let graze = pow(1.0 - max(dot(nrm, v), 0.0), 4.0);
  let sky = skyTint * (graze * 0.8 + 0.12) * (1.0 - night * 0.9);
  let run = p.x * nrm.z - p.z * nrm.x;

  let isWall = feResortIs(kind, ${FINISH.wall}.0);
  let isPlaster = feResortIs(kind, ${FINISH.plaster}.0);
  if (isWall + isPlaster > 0.5) {
    let near = smoothstep(60.0, 12.0, far);
    c *= feGNoise(vec2<f32>(run * 0.35, p.y * 0.13), tex) * 0.12 + 0.93 + (feGNoise(vec2<f32>(run * 9.0, p.y * 9.0), tex) - 0.5) * 0.07 * near;
  }

  if (${wallFlag} > 0.5 && isWall > 0.5) {
    let code = floor(face.z + 0.5);
    let seed = code - 256.0 * floor(code / 256.0);
    let cMod = code - 2048.0 * floor(code / 2048.0);
    let style = floor(cMod / 256.0);
    let cell = floor(face.xy);
    let f = fract(face.xy);
    let bay = face.w;
    let sRib = step(abs(style - ${WINDOWS.ribbon}.0), 0.4);
    let sPair = step(abs(style - ${WINDOWS.pair}.0), 0.4);
    let sFr = step(abs(style - ${WINDOWS.french}.0), 0.4);
    let sCur = step(abs(style - ${WINDOWS.curtain}.0), 0.4);
    let sShop = step(abs(style - ${WINDOWS.shop}.0), 0.4);
    let sPort = step(abs(style - ${WINDOWS.port}.0), 0.4);
    let sSlit = step(abs(style - ${WINDOWS.slit}.0), 0.4);
    let mid = vec2<f32>(0.5, sRib * 0.54 + sPair * 0.535 + sFr * 0.42 + sCur * 0.49 + sShop * 0.41 + sPort * 0.55 + sSlit * 0.5);
    let halfS = vec2<f32>(
      sRib * 0.485 + sPair * 0.31 + sFr * 0.35 + sCur * 0.48 + sShop * 0.46 + sSlit * 0.16 + sPort * (0.62 / bay),
      sRib * 0.26 + sPair * 0.285 + sFr * 0.38 + sCur * 0.45 + sShop * 0.33 + sSlit * 0.36 + sPort * ${(0.62 / HIGH).toFixed(8)},
    );
    let q = (f - mid) * vec2<f32>(bay, ${HIGH});
    let size = halfS * vec2<f32>(bay, ${HIGH});
    let roundD = length(q) - 0.62;
    let squareD = max(abs(q.x) - size.x, abs(q.y) - size.y);
    let outD = mix(squareD, roundD, sPort);
    let has = clamp(step(0.001, size.x) * (step(face.y, 0.0) + (1.0 - sShop)), 0.0, 1.0);
    let inside = smoothstep(px, -px, outD) * has;
    let frame = smoothstep(0.16 + px, 0.16 - px, outD) * has;
    c = mix(c, vec3<f32>(0.86, 0.82, 0.75), frame * 0.85);
    c *= 1.0 - smoothstep(0.5, 0.0, outD) * step(q.y, -size.y) * has * 0.1;
    if (inside > 0.002) {
      let own = feGHash(cell + vec2<f32>(seed * 17.0, seed * 3.0));
      let other = fract(own * 57.3);
      let share = mix(0.5, 0.93, max(sShop, sCur * 0.35));
      let late = step(lateU * mix(0.75, 0.25, sShop), other);
      let _litBase = step(own, share) * night;
      let warm = mix(vec3<f32>(1.0, 0.62, 0.3), mix(vec3<f32>(1.0, 0.78, 0.52), vec3<f32>(0.62, 0.8, 1.0), step(0.86, other)), step(0.45, other));
      var room = vec3<f32>(0.0);
      var dim = 1.0;
      let wallpaper = mix(vec3<f32>(0.5, 0.42, 0.36), pow(max(paint.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)), 0.35) * (other * 0.5 + 0.6);
      if (${phoneFlag} > 0.5) {
        dim = smoothstep(-0.9, 1.1, q.y) * 0.75 + 0.3;
        let piece = feGHash(vec2<f32>(floor(q.x * 1.3 + own * 9.0), own * 61.0));
        room = wallpaper * (step(q.y, piece * 0.7 - size.y) * -0.6 + 1.0);
        let drawn = mix(0.16, 0.7, step(0.74, fract(own * 91.0))) * (1.0 - sShop);
        room = mix(room, vec3<f32>(0.62, 0.5, 0.42), smoothstep(-px, px, -(q.x * sign(own - 0.3) + size.x) + size.x * 2.0 * drawn));
      } else {
        let tangent = vec3<f32>(nrm.z, 0.0, -nrm.x);
        let into = vec3<f32>(-dot(v, tangent), -v.y, max(dot(v, nrm), 0.06));
        let at = vec2<f32>(f.x * bay, f.y * ${HIGH});
        let sx = select(into.x, 1e-3, abs(into.x) < 1e-3);
        let sy = select(into.y, 1e-3, abs(into.y) < 1e-3);
        let toSide = abs((step(0.0, into.x) * bay - at.x) / sx);
        let toFlat = abs((step(0.0, into.y) * ${HIGH} - at.y) / sy);
        let toBack = ${DEEP} / into.z;
        let reach = min(toSide, min(toFlat, toBack));
        let hit = vec3<f32>(at.x + into.x * reach, at.y + into.y * reach, into.z * reach);
        let back = step(toBack, reach + 1e-4);
        let flat = step(toFlat, reach + 1e-4) * (1.0 - back);
        let ceiling = flat * step(0.0, into.y);
        room = mix(wallpaper * 0.8, wallpaper, back);
        room = mix(room, mix(vec3<f32>(0.32, 0.2, 0.12), vec3<f32>(0.8, 0.77, 0.7), ceiling), flat);
        let pic = step(abs(hit.x - bay * 0.5), 0.5) * step(abs(hit.y - 1.9), 0.36) * back;
        room = mix(room, vec3<f32>(fract(own * 7.0), fract(own * 13.0), fract(own * 29.0)) * 0.7 + 0.1, pic * step(0.3, own));
        let shelf = step(0.35, fract(hit.y * 1.6)) * (feGHash(vec2<f32>(floor(hit.x * 3.4) + seed, floor(hit.y * 1.6))) * 0.9 + 0.2);
        room = mix(room, vec3<f32>(0.75, 0.6, 0.5) * shelf, back * sShop);
        let lamp = vec3<f32>(bay * 0.5, ${HIGH - 0.35}, ${DEEP * 0.45}) - hit;
        dim = clamp(2.4 / (dot(lamp, lamp) + 1.4), 0.18, 1.6);
        let drawn = mix(0.12, 0.72, step(0.72, fract(own * 91.0))) * (1.0 - sShop);
        let folds = sin(q.x * 34.0) * 0.14 + 0.86;
        let curtain = smoothstep(-px, px, abs(q.x) - size.x * (1.0 - drawn));
        room = mix(room, vec3<f32>(0.78, 0.7, 0.62) * folds, curtain);
        dim = mix(dim, 0.8, curtain);
      }
      let day = 1.0 - night;
      let reflected = skyTint * (smoothstep(-0.4, 0.9, -v.y + feGNoise(vec2<f32>(run * 0.24, p.y * 0.2) + vec2<f32>(own), tex) * 0.5) * 0.42 + 0.1) * day;
      let mullion = clamp(max(smoothstep(0.035 + px, 0.035 - px, abs(q.x)) * (sPair + sFr), smoothstep(0.03 + px, 0.03 - px, abs(q.y - size.y * 0.35)) * (sShop + sCur * 0.7)), 0.0, 1.0);
      c = mix(c, mix(room * 0.16 * (day * 0.8 + 0.2), vec3<f32>(0.8, 0.77, 0.7), mullion), inside);
      let lit = _litBase * late;
      let shine = room * warm * dim * lit * on * mix(fract(own * 23.0) * 1.15 + 0.45, 2.0, sShop) + reflected * (graze * 1.4 + 0.45);
      glow += shine * inside * (1.0 - mullion);
      smoothV = mix(smoothV, 0.86, inside);
    }
  }

  if (${wallFlag} > 0.5 && isWall * night > 0.05) {
    let hue = floor(face.z + 0.5) / 2048.0 / ${ACCENTS}.0;
    let tint = pow(vec3<f32>(
      clamp(abs(fract(hue) * 6.0 - 3.0) - 1.0, 0.0, 1.0),
      clamp(abs(fract(hue + ${2 / 3}) * 6.0 - 3.0) - 1.0, 0.0, 1.0),
      clamp(abs(fract(hue + ${1 / 3}) * 6.0 - 3.0) - 1.0, 0.0, 1.0),
    ) * 0.86 + 0.14, vec3<f32>(2.2));
    let spill = pow(clamp(1.0 - face.y / 2.6, 0.0, 1.0), 2.0) * select(1.0, smoothstep(-1.1, 0.0, face.y), face.y < 0.0);
    glow += tint * (pow(max(paint.rgb, vec3<f32>(0.0)), vec3<f32>(2.2)) + 0.12) * spill * night * on * 0.62;
  }

  if (feResortIs(kind, ${FINISH.neon}.0) > 0.5) {
    let hum = select(sin(time * 1.3 + w.x * 0.05 + w.y * 0.07) * 0.07 + 0.95, pow(sin(time * 3.2 - length(posGeo) * 0.55 + atan2(posGeo.y, posGeo.x) * 2.0) * 0.5 + 0.5, 1.6) * 1.1 + 0.25, ${chaseFlag} > 0.5);
    glow += c * (night * 2.2 + 0.1) * hum * on;
    c = mix(c, vec3<f32>(0.8), 0.35) * 0.6;
  } else if (feResortIs(kind, ${FINISH.lamp}.0) > 0.5) {
    glow += c * (night * 2.2 + 0.1) * on;
  } else if (feResortIs(kind, ${FINISH.glass}.0) > 0.5) {
    glow += sky * 0.55 + vec3<f32>(1.0, 0.72, 0.44) * (night * 0.24) * on;
    c = mix(c * 0.25, vec3<f32>(0.05, 0.14, 0.18), 0.72);
    smoothV = 0.95;
  } else if (feResortIs(kind, ${FINISH.pool}.0) > 0.5) {
    let a = feGNoise(w * 1.5 + vec2<f32>(time * 0.4, time * 0.23), tex);
    let b = feGNoise(w * 2.1 - vec2<f32>(time * 0.31, time * -0.27) + vec2<f32>(4.0), tex);
    let web = pow(1.0 - abs(a - b), 9.0);
    c *= web * 0.5 + 0.75;
    glow += sky * 1.4 + c * (web + 0.5) * (night * 1.5) * on;
    smoothV = 0.9;
  } else if (feResortIs(kind, ${FINISH.chrome}.0) > 0.5) {
    let line = feGNoise(vec2<f32>(nrm.y * 5.0 + v.y * 3.0, run * 0.2), tex);
    glow += skyTint * c * (line * 0.5 + 0.16) * (1.0 - night * 0.85);
    c *= line * 0.5 + 0.5;
    smoothV = 0.75;
  } else if (feResortIs(kind, ${FINISH.metal}.0) + feResortIs(kind, ${FINISH.gloss}.0) > 0.5) {
    smoothV = 0.55;
    glow += sky * feResortIs(kind, ${FINISH.gloss}.0) * 0.5;
  } else if (feResortIs(kind, ${FINISH.tile}.0) > 0.5) {
    let course = fract(p.y * 3.1);
    let barrel = abs(sin((run + (p.x + p.z) * 0.35) * 9.0));
    let near = smoothstep(90.0, 25.0, far);
    c *= mix(0.85, (barrel * 0.45 + 0.6) * (smoothstep(0.0, 0.25, course) * 0.4 + 0.65), near) * (feGHash(vec2<f32>(floor(run * 2.9), floor(p.y * 3.1))) * 0.25 + 0.88);
  } else if (feResortIs(kind, ${FINISH.plank}.0) > 0.5) {
    let along = mix(w.x + w.y, run, step(abs(nrm.y), 0.5));
    let board = floor(along * 4.6);
    let near = smoothstep(80.0, 15.0, far);
    c *= mix(0.9, (feGHash(vec2<f32>(board, 3.0)) * 0.3 + 0.8) * (1.0 - smoothstep(0.42, 0.5, abs(fract(along * 4.6) - 0.5)) * 0.5), near) * (feGNoise(vec2<f32>(along * 3.0, p.y + (w.x - w.y) * 0.8), tex) * 0.2 + 0.88);
  } else if (feResortIs(kind, ${FINISH.stone}.0) + feResortIs(kind, ${FINISH.terrazzo}.0) > 0.5) {
    let isStone = feResortIs(kind, ${FINISH.stone}.0);
    let isTerr = feResortIs(kind, ${FINISH.terrazzo}.0);
    let near = smoothstep(26.0, 5.0, far);
    let chip = feGHash(floor(w * 24.0 + vec2<f32>(p.y * 13.0)));
    c *= feGNoise(w * 0.5 + vec2<f32>(p.y * 0.7), tex) * 0.16 + 0.92;
    c = mix(c, mix(vec3<f32>(0.85, 0.78, 0.7), vec3<f32>(0.36, 0.33, 0.34), step(0.5, fract(chip * 9.0))), step(0.86, chip) * isTerr * near * 0.5);
    smoothV = isTerr * 0.3 + 0.1;
    let course = max(step(0.93, fract(p.y * 1.7)), step(0.96, fract(run * 0.6 + floor(p.y * 1.7) * 0.5))) * step(abs(nrm.y), 0.4) * isStone;
    c *= 1.0 - course * 0.3 * smoothstep(120.0, 20.0, far);
  } else if (feResortIs(kind, ${FINISH.canvas}.0) > 0.5) {
    glow += c * (max(dot(-nrm, sunDir), 0.0) * 0.35 + 0.03) * (1.0 - night);
  } else if (feResortIs(kind, ${FINISH.leaf}.0) > 0.5) {
    c *= feGNoise(w * 6.0 + vec2<f32>(p.y * 5.0), tex) * 0.9 + 0.5;
  }

  let soaks = clamp(isPlaster + feResortIs(kind, ${FINISH.stone}.0) + feResortIs(kind, ${FINISH.terrazzo}.0) + feResortIs(kind, ${FINISH.plank}.0) + feResortIs(kind, ${FINISH.tile}.0) + isWall * 0.6, 0.0, 1.0);
  let wet = wetness * soaks * (smoothstep(-0.2, 0.7, nrm.y) * 0.75 + 0.25);
  c *= 1.0 - wet * 0.34;
  smoothV = max(smoothV, wet * 0.72);
  glow += sky * wet * smoothstep(0.6, 0.95, nrm.y) * 0.35;
  c *= feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
  return mat4x4<f32>(vec4<f32>(c, smoothV), vec4<f32>(glow, 0.0), vec4<f32>(0.0), vec4<f32>(0.0));
}
`, [...WGSL_PRELUDE_FNS, wgslResortIs]);
}

function buildGlsl(walls: boolean, phone: boolean, chase: boolean) {
  const wallFlag = walls ? '1.0' : '0.0';
  const phoneFlag = phone ? '1.0' : '0.0';
  const chaseFlag = chase ? '1.0' : '0.0';
  return makeGlslFn(`
mat4 feResortShade(
  vec3 p, vec3 nrmIn, vec3 posGeo, vec4 paint, vec4 face, float px,
  vec3 camPos, float time, float night, float lateU, vec3 skyTint, float on,
  float wetness, vec3 sunDir, vec4 cloudShape, vec4 cloudPlane, vec4 flyer,
  sampler2D tex
) {
  vec2 w = p.xz;
  vec3 nrm = normalize(nrmIn);
  float kind = floor(paint.a * 255.0 + 0.5);
  vec3 c = pow(max(paint.rgb, vec3(0.0)), vec3(2.2));
  vec3 glow = vec3(0.0);
  float smoothV = 0.12;
  vec3 eye = camPos - p;
  float far = length(eye);
  vec3 v = eye / max(far, 1e-6);
  float graze = pow(1.0 - max(dot(nrm, v), 0.0), 4.0);
  vec3 sky = skyTint * (graze * 0.8 + 0.12) * (1.0 - night * 0.9);
  float run = p.x * nrm.z - p.z * nrm.x;

  float isWall = feResortIs(kind, ${FINISH.wall}.0);
  float isPlaster = feResortIs(kind, ${FINISH.plaster}.0);
  if (isWall + isPlaster > 0.5) {
    float near = smoothstep(60.0, 12.0, far);
    c *= feGNoise(vec2(run * 0.35, p.y * 0.13), tex) * 0.12 + 0.93 + (feGNoise(vec2(run * 9.0, p.y * 9.0), tex) - 0.5) * 0.07 * near;
  }

  if (${wallFlag} > 0.5 && isWall > 0.5) {
    float code = floor(face.z + 0.5);
    float seed = mod(code, 256.0);
    float style = floor(mod(code, 2048.0) / 256.0);
    vec2 cell = floor(face.xy);
    vec2 f = fract(face.xy);
    float bay = face.w;
    float sRib = step(abs(style - ${WINDOWS.ribbon}.0), 0.4);
    float sPair = step(abs(style - ${WINDOWS.pair}.0), 0.4);
    float sFr = step(abs(style - ${WINDOWS.french}.0), 0.4);
    float sCur = step(abs(style - ${WINDOWS.curtain}.0), 0.4);
    float sShop = step(abs(style - ${WINDOWS.shop}.0), 0.4);
    float sPort = step(abs(style - ${WINDOWS.port}.0), 0.4);
    float sSlit = step(abs(style - ${WINDOWS.slit}.0), 0.4);
    vec2 mid = vec2(0.5, sRib * 0.54 + sPair * 0.535 + sFr * 0.42 + sCur * 0.49 + sShop * 0.41 + sPort * 0.55 + sSlit * 0.5);
    vec2 halfS = vec2(
      sRib * 0.485 + sPair * 0.31 + sFr * 0.35 + sCur * 0.48 + sShop * 0.46 + sSlit * 0.16 + sPort * (0.62 / bay),
      sRib * 0.26 + sPair * 0.285 + sFr * 0.38 + sCur * 0.45 + sShop * 0.33 + sSlit * 0.36 + sPort * ${(0.62 / HIGH).toFixed(8)}
    );
    vec2 q = (f - mid) * vec2(bay, ${HIGH});
    vec2 size = halfS * vec2(bay, ${HIGH});
    float roundD = length(q) - 0.62;
    float squareD = max(abs(q.x) - size.x, abs(q.y) - size.y);
    float outD = mix(squareD, roundD, sPort);
    float has = clamp(step(0.001, size.x) * (step(face.y, 0.0) + (1.0 - sShop)), 0.0, 1.0);
    float inside = smoothstep(px, -px, outD) * has;
    float frame = smoothstep(0.16 + px, 0.16 - px, outD) * has;
    c = mix(c, vec3(0.86, 0.82, 0.75), frame * 0.85);
    c *= 1.0 - smoothstep(0.5, 0.0, outD) * step(q.y, -size.y) * has * 0.1;
    if (inside > 0.002) {
      float own = feGHash(cell + vec2(seed * 17.0, seed * 3.0));
      float other = fract(own * 57.3);
      float share = mix(0.5, 0.93, max(sShop, sCur * 0.35));
      float late = step(lateU * mix(0.75, 0.25, sShop), other);
      float litBase = step(own, share) * late * night;
      vec3 warm = mix(vec3(1.0, 0.62, 0.3), mix(vec3(1.0, 0.78, 0.52), vec3(0.62, 0.8, 1.0), step(0.86, other)), step(0.45, other));
      vec3 room = vec3(0.0);
      float dim = 1.0;
      vec3 wallpaper = mix(vec3(0.5, 0.42, 0.36), pow(max(paint.rgb, vec3(0.0)), vec3(2.2)), 0.35) * (other * 0.5 + 0.6);
      if (${phoneFlag} > 0.5) {
        dim = smoothstep(-0.9, 1.1, q.y) * 0.75 + 0.3;
        float piece = feGHash(vec2(floor(q.x * 1.3 + own * 9.0), own * 61.0));
        room = wallpaper * (step(q.y, piece * 0.7 - size.y) * -0.6 + 1.0);
        float drawn = mix(0.16, 0.7, step(0.74, fract(own * 91.0))) * (1.0 - sShop);
        room = mix(room, vec3(0.62, 0.5, 0.42), smoothstep(-px, px, -(q.x * sign(own - 0.3) + size.x) + size.x * 2.0 * drawn));
      } else {
        vec3 tangent = vec3(nrm.z, 0.0, -nrm.x);
        vec3 into = vec3(-dot(v, tangent), -v.y, max(dot(v, nrm), 0.06));
        vec2 at = vec2(f.x * bay, f.y * ${HIGH});
        float sx = abs(into.x) < 1e-3 ? 1e-3 : into.x;
        float sy = abs(into.y) < 1e-3 ? 1e-3 : into.y;
        float toSide = abs((step(0.0, into.x) * bay - at.x) / sx);
        float toFlat = abs((step(0.0, into.y) * ${HIGH} - at.y) / sy);
        float toBack = ${DEEP} / into.z;
        float reach = min(toSide, min(toFlat, toBack));
        vec3 hit = vec3(at.x + into.x * reach, at.y + into.y * reach, into.z * reach);
        float back = step(toBack, reach + 1e-4);
        float flat = step(toFlat, reach + 1e-4) * (1.0 - back);
        float ceiling = flat * step(0.0, into.y);
        room = mix(wallpaper * 0.8, wallpaper, back);
        room = mix(room, mix(vec3(0.32, 0.2, 0.12), vec3(0.8, 0.77, 0.7), ceiling), flat);
        float pic = step(abs(hit.x - bay * 0.5), 0.5) * step(abs(hit.y - 1.9), 0.36) * back;
        room = mix(room, vec3(fract(own * 7.0), fract(own * 13.0), fract(own * 29.0)) * 0.7 + 0.1, pic * step(0.3, own));
        float shelf = step(0.35, fract(hit.y * 1.6)) * (feGHash(vec2(floor(hit.x * 3.4) + seed, floor(hit.y * 1.6))) * 0.9 + 0.2);
        room = mix(room, vec3(0.75, 0.6, 0.5) * shelf, back * sShop);
        vec3 lamp = vec3(bay * 0.5, ${HIGH - 0.35}, ${DEEP * 0.45}) - hit;
        dim = clamp(2.4 / (dot(lamp, lamp) + 1.4), 0.18, 1.6);
        float drawn = mix(0.12, 0.72, step(0.72, fract(own * 91.0))) * (1.0 - sShop);
        float folds = sin(q.x * 34.0) * 0.14 + 0.86;
        float curtain = smoothstep(-px, px, abs(q.x) - size.x * (1.0 - drawn));
        room = mix(room, vec3(0.78, 0.7, 0.62) * folds, curtain);
        dim = mix(dim, 0.8, curtain);
      }
      float day = 1.0 - night;
      vec3 reflected = skyTint * (smoothstep(-0.4, 0.9, -v.y + feGNoise(vec2(run * 0.24, p.y * 0.2) + vec2(own), tex) * 0.5) * 0.42 + 0.1) * day;
      float mullion = clamp(max(smoothstep(0.035 + px, 0.035 - px, abs(q.x)) * (sPair + sFr), smoothstep(0.03 + px, 0.03 - px, abs(q.y - size.y * 0.35)) * (sShop + sCur * 0.7)), 0.0, 1.0);
      c = mix(c, mix(room * 0.16 * (day * 0.8 + 0.2), vec3(0.8, 0.77, 0.7), mullion), inside);
      vec3 shine = room * warm * dim * litBase * on * mix(fract(own * 23.0) * 1.15 + 0.45, 2.0, sShop) + reflected * (graze * 1.4 + 0.45);
      glow += shine * inside * (1.0 - mullion);
      smoothV = mix(smoothV, 0.86, inside);
    }
  }

  if (${wallFlag} > 0.5 && isWall * night > 0.05) {
    float hue = floor(face.z + 0.5) / 2048.0 / ${ACCENTS}.0;
    vec3 tint = pow(vec3(
      clamp(abs(fract(hue) * 6.0 - 3.0) - 1.0, 0.0, 1.0),
      clamp(abs(fract(hue + ${2 / 3}) * 6.0 - 3.0) - 1.0, 0.0, 1.0),
      clamp(abs(fract(hue + ${1 / 3}) * 6.0 - 3.0) - 1.0, 0.0, 1.0)
    ) * 0.86 + 0.14, vec3(2.2));
    float spill = pow(clamp(1.0 - face.y / 2.6, 0.0, 1.0), 2.0) * (face.y < 0.0 ? smoothstep(-1.1, 0.0, face.y) : 1.0);
    glow += tint * (pow(max(paint.rgb, vec3(0.0)), vec3(2.2)) + 0.12) * spill * night * on * 0.62;
  }

  if (feResortIs(kind, ${FINISH.neon}.0) > 0.5) {
    float hum = ${chaseFlag} > 0.5 ? pow(sin(time * 3.2 - length(posGeo) * 0.55 + atan(posGeo.y, posGeo.x) * 2.0) * 0.5 + 0.5, 1.6) * 1.1 + 0.25 : sin(time * 1.3 + w.x * 0.05 + w.y * 0.07) * 0.07 + 0.95;
    glow += c * (night * 2.2 + 0.1) * hum * on;
    c = mix(c, vec3(0.8), 0.35) * 0.6;
  } else if (feResortIs(kind, ${FINISH.lamp}.0) > 0.5) {
    glow += c * (night * 2.2 + 0.1) * on;
  } else if (feResortIs(kind, ${FINISH.glass}.0) > 0.5) {
    glow += sky * 0.55 + vec3(1.0, 0.72, 0.44) * (night * 0.24) * on;
    c = mix(c * 0.25, vec3(0.05, 0.14, 0.18), 0.72);
    smoothV = 0.95;
  } else if (feResortIs(kind, ${FINISH.pool}.0) > 0.5) {
    float a = feGNoise(w * 1.5 + vec2(time * 0.4, time * 0.23), tex);
    float b = feGNoise(w * 2.1 - vec2(time * 0.31, time * -0.27) + vec2(4.0), tex);
    float web = pow(1.0 - abs(a - b), 9.0);
    c *= web * 0.5 + 0.75;
    glow += sky * 1.4 + c * (web + 0.5) * (night * 1.5) * on;
    smoothV = 0.9;
  } else if (feResortIs(kind, ${FINISH.chrome}.0) > 0.5) {
    float line = feGNoise(vec2(nrm.y * 5.0 + v.y * 3.0, run * 0.2), tex);
    glow += skyTint * c * (line * 0.5 + 0.16) * (1.0 - night * 0.85);
    c *= line * 0.5 + 0.5;
    smoothV = 0.75;
  } else if (feResortIs(kind, ${FINISH.metal}.0) + feResortIs(kind, ${FINISH.gloss}.0) > 0.5) {
    smoothV = 0.55;
    glow += sky * feResortIs(kind, ${FINISH.gloss}.0) * 0.5;
  } else if (feResortIs(kind, ${FINISH.tile}.0) > 0.5) {
    float course = fract(p.y * 3.1);
    float barrel = abs(sin((run + (p.x + p.z) * 0.35) * 9.0));
    float near = smoothstep(90.0, 25.0, far);
    c *= mix(0.85, (barrel * 0.45 + 0.6) * (smoothstep(0.0, 0.25, course) * 0.4 + 0.65), near) * (feGHash(vec2(floor(run * 2.9), floor(p.y * 3.1))) * 0.25 + 0.88);
  } else if (feResortIs(kind, ${FINISH.plank}.0) > 0.5) {
    float along = mix(w.x + w.y, run, step(abs(nrm.y), 0.5));
    float board = floor(along * 4.6);
    float near = smoothstep(80.0, 15.0, far);
    c *= mix(0.9, (feGHash(vec2(board, 3.0)) * 0.3 + 0.8) * (1.0 - smoothstep(0.42, 0.5, abs(fract(along * 4.6) - 0.5)) * 0.5), near) * (feGNoise(vec2(along * 3.0, p.y + (w.x - w.y) * 0.8), tex) * 0.2 + 0.88);
  } else if (feResortIs(kind, ${FINISH.stone}.0) + feResortIs(kind, ${FINISH.terrazzo}.0) > 0.5) {
    float isStone = feResortIs(kind, ${FINISH.stone}.0);
    float isTerr = feResortIs(kind, ${FINISH.terrazzo}.0);
    float near = smoothstep(26.0, 5.0, far);
    float chip = feGHash(floor(w * 24.0 + vec2(p.y * 13.0)));
    c *= feGNoise(w * 0.5 + vec2(p.y * 0.7), tex) * 0.16 + 0.92;
    c = mix(c, mix(vec3(0.85, 0.78, 0.7), vec3(0.36, 0.33, 0.34), step(0.5, fract(chip * 9.0))), step(0.86, chip) * isTerr * near * 0.5);
    smoothV = isTerr * 0.3 + 0.1;
    float course = max(step(0.93, fract(p.y * 1.7)), step(0.96, fract(run * 0.6 + floor(p.y * 1.7) * 0.5))) * step(abs(nrm.y), 0.4) * isStone;
    c *= 1.0 - course * 0.3 * smoothstep(120.0, 20.0, far);
  } else if (feResortIs(kind, ${FINISH.canvas}.0) > 0.5) {
    glow += c * (max(dot(-nrm, sunDir), 0.0) * 0.35 + 0.03) * (1.0 - night);
  } else if (feResortIs(kind, ${FINISH.leaf}.0) > 0.5) {
    c *= feGNoise(w * 6.0 + vec2(p.y * 5.0), tex) * 0.9 + 0.5;
  }

  float soaks = clamp(isPlaster + feResortIs(kind, ${FINISH.stone}.0) + feResortIs(kind, ${FINISH.terrazzo}.0) + feResortIs(kind, ${FINISH.plank}.0) + feResortIs(kind, ${FINISH.tile}.0) + isWall * 0.6, 0.0, 1.0);
  float wet = wetness * soaks * (smoothstep(-0.2, 0.7, nrm.y) * 0.75 + 0.25);
  c *= 1.0 - wet * 0.34;
  smoothV = max(smoothV, wet * 0.72);
  glow += sky * wet * smoothstep(0.6, 0.95, nrm.y) * 0.35;
  c *= feGCloudShade(w, night, wetness, sunDir, cloudShape, cloudPlane, flyer, tex);
  return mat4(vec4(c, smoothV), vec4(glow, 0.0), vec4(0.0), vec4(0.0));
}
`, [...GLSL_PRELUDE_FNS, glslResortIs]);
}

const VARIANTS = new Map<number, { w: (...a: N[]) => N; g: (...a: N[]) => N }>();
function getVariant(walls: boolean, phone: boolean, chase: boolean) {
  const key = 2100 + (walls ? 4 : 0) + (phone ? 2 : 0) + (chase ? 1 : 0);
  let v = VARIANTS.get(key);
  if (!v) {
    v = { w: buildWgsl(walls, phone, chase), g: buildGlsl(walls, phone, chase) };
    VARIANTS.set(key, v);
  }
  return { key, ...v };
}

export function resortShadeNative(
  walls: boolean, phone: boolean, chase: boolean,
  p: N, nrm: N, posGeo: N, paint: N, face: N, px: N, on: N,
): N {
  const { key, w, g } = getVariant(walls, phone, chase);
  return new DualNativeNode(key, 'mat4', w, g, [
    p, nrm, posGeo, paint, face ?? paint, px,
    cameraPosition, worldLight.time, worldLight.night, worldLight.late, worldLight.skyTint, on,
    islandEnv.wetness, islandEnv.sunDir, islandEnv.cloudShape, islandEnv.cloudPlane, islandFlyer,
    worldLight.noise,
  ]);
}
