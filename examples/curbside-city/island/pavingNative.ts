/**
 * Native WGSL / GLSL implementations of the pure-math helpers in `islandPaving.ts`.
 *
 * Each function is mathematically identical to its TSL counterpart in `islandPaving.ts`,
 * but emits a single `FunctionNode` with zero TSL AST children so Three.js `NodeBuilder.build()`
 * skips ~500 recursive AST node traversals during tier changes on `curbside-paving-streets`.
 */
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { wgslFn, glslFn } = TSL as any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface PavingNativeFns {
  asphaltDetail: (cIn: N, absA: N, absB: N, b: N, laneB: N, px: N, fineFade: N, segId: N, mid: N) => N;
  cityStreetCoords: (v: N, aMarks: N, aStops: N) => N;
  cityStreetLines: (u: N, v: N, b: N, hw: N, lanes: N, oneWay: N, aa: N, av: N, px: N, edgeIn: N, hasCrossing: N, stopAA: N, lineFrom: N, incoming: N) => N;
  arrow: (u: N, v: N, kind: N, px: N) => N;
  styledCrossing: (district: N, k: N, zebra: N, inBox: N, white: N, wear: N) => N;
}

// ---- WGSL (WebGPU) ----

const wgslHelpers = wgslFn(`
fn islNatHash(p: vec2<f32>) -> f32 {
  let q = vec2<u32>(vec2<i32>(p) + vec2<i32>(1048576, 1048576));
  let v = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return f32((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}
`);

const wgslLine = wgslFn(`
fn islNatLine(x: f32, r: f32, w: f32) -> f32 {
  return 1.0 - smoothstep(r - w, r + w, abs(x));
}
`);

const wgslBand = wgslFn(`
fn islNatBand(x: f32, a: f32, b: f32, w: f32) -> f32 {
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
`);

const wgslAsphaltDetail = wgslFn(`
fn islNatAsphaltDetail(cIn: vec3<f32>, absA: f32, absB: f32, b: f32, laneB: f32, px: f32, fineFade: f32, segId: f32, mid: f32) -> vec3<f32> {
  var c = cIn;
  let h = islNatHash(vec2<f32>(segId, 3.0));
  let lane = sign(islNatHash(vec2<f32>(segId, 5.0)) - 0.5) * laneB;
  let pa = absA - (h * 12.0 + 14.0);
  let pd = abs(vec2<f32>(pa, b - lane)) - vec2<f32>(h * 2.0 + 1.8, 1.4);
  let edge = max(pd.x, pd.y);
  let has = step(h, 0.7);
  let repair = (1.0 - smoothstep(-px, px, edge)) * has;
  let seam = (1.0 - smoothstep(0.0, px + 0.03, abs(edge))) * has;
  c = mix(c, c * select(1.09, 0.88, h > 0.35), repair);
  c *= 1.0 - seam * 0.16;
  let wheel = islNatLine(abs(absB - laneB) - 0.82, 0.32, 0.25);
  c *= 1.0 - wheel * 0.07;
  let mh = vec2<f32>(absA - (islNatHash(vec2<f32>(segId, 11.0)) * 10.0 + 18.0), b + select(-laneB, laneB, h > 0.5));
  let md = length(mh);
  let cover = 1.0 - smoothstep(0.36 - px, px + 0.36, md);
  let rim = islNatLine(md - 0.36, 0.04, px);
  let grooves = islNatLine(fract(md * 9.0) - 0.5, 0.18, 0.2) * fineFade;
  let mhCol = vec3<f32>(0.0561284904, 0.0561284904, 0.0608206861);
  c = mix(c, mhCol * (1.0 - grooves * 0.2), cover);
  c *= 1.0 - rim * 0.35;
  let th = islNatHash(vec2<f32>(segId, 23.0));
  let across = laneB * 2.0 - 0.4;
  if (th < 0.4) {
    let ta = absA - (th * 40.0 + 13.5);
    let trench = islNatBand(ta, -0.45, 0.45, px) * step(absB, across);
    let trCol = vec3<f32>(0.0289911936, 0.0322758704, 0.0357548222);
    c = mix(c, trCol * (mid * 0.1 + 0.95), trench);
    c *= 1.0 - islNatLine(abs(ta) - 0.45, 0.025, px) * step(absB, across) * 0.2;
  }
  return c;
}
`, [wgslHelpers, wgslLine, wgslBand]);

const wgslCityStreetCoords = wgslFn(`
fn islNatCityStreetCoords(v: f32, aMarks: vec4<f32>, aStops: vec4<f32>) -> vec4<f32> {
  let aaA = select(1e4, v - aMarks.x + 8.0, aMarks.x >= 0.0);
  let aaB = select(1e4, aMarks.y - v + 8.0, aMarks.y >= 0.0);
  let nearA = aaA <= aaB;
  let aa = min(aaA, aaB);
  let a = select(-aa, aa, nearA);
  let hasCrossing = step(0.0, select(aStops.w, aStops.z, nearA));
  let stopV = select(aStops.y, aStops.x, nearA);
  let stopAA = select(-1.0, select(aMarks.y - stopV + 8.0, stopV - aMarks.x + 8.0, nearA), stopV > 0.0);
  let lineFrom = max(select(8.4, 12.4, hasCrossing > 0.5), stopAA + 0.5);
  return vec4<f32>(a, aa, stopAA, lineFrom);
}
`);

const wgslCityStreetLines = wgslFn(`
fn islNatCityStreetLines(u: f32, v: f32, b: f32, hw: f32, lanes: f32, oneWay: f32, aa: f32, av: f32, px: f32, edgeIn: f32, hasCrossing: f32, stopAA: f32, lineFrom: f32, incoming: f32) -> vec4<f32> {
  let laneW = (hw / lanes) * (oneWay + 1.0);
  var centre = 0.0;
  var dashes = 0.0;
  if (oneWay > 0.5) {
    let k = (fract((u + hw) / laneW + 0.5) - 0.5) * laneW;
    let acrossL = (u + hw) / laneW;
    dashes = islNatLine(k, 0.07, px) * step(0.5, acrossL) * step(acrossL, lanes - 0.5);
  } else {
    centre = (islNatLine(b - 0.13, 0.065, px) + islNatLine(b + 0.13, 0.065, px)) * step(lineFrom, aa);
    dashes = select(0.0, islNatLine(abs(b) - laneW, 0.07, px) * step(abs(b), hw - laneW * 0.5), lanes > 1.5);
  }
  dashes *= step(0.55, fract(v / 7.0)) * step(lineFrom, aa);
  let stopBand = select(islNatBand(abs(b), 0.35, edgeIn, px), islNatBand(b, -edgeIn, edgeIn, px), oneWay > 0.5);
  let stopBar = select(0.0, islNatLine(aa - stopAA, 0.2, av) * stopBand * incoming, stopAA > 0.0);
  let inBox = hasCrossing * islNatBand(aa, 8.8, 11.3, av) * islNatBand(abs(b), 0.0, edgeIn, px);
  let zebra = inBox * islNatLine(fract((b + edgeIn) / 1.2) - 0.27, 0.27, px / 1.2);
  return vec4<f32>(centre, dashes, stopBar, zebra);
}
`, [wgslLine, wgslBand]);

const wgslArrow = wgslFn(`
fn islNatArrow(u: f32, v: f32, kind: f32, px: f32) -> f32 {
  let straight = (kind == 0.0) || (kind >= 3.0);
  let s = select(1.0, -1.0, (kind == 1.0) || (kind == 3.0));
  let shaftTop = select(1.95, 3.0, straight);
  var cover = islNatBand(u, -0.15, 0.15, px) * islNatBand(v, 0.0, shaftTop, px);
  if (straight) {
    cover = max(cover, islNatBand(v, 3.0, 4.5, px) * islNatBand(abs(u) - (4.5 - v) * 0.45, -9.0, 0.0, px));
  }
  if (kind != 0.0) {
    let su = u * s;
    cover = max(cover, islNatBand(su, -0.15, 0.75, px) * islNatBand(v, 1.65, 1.95, px));
    cover = max(cover, islNatBand(su, 0.75, 1.75, px) * islNatBand(abs(v - 1.8) - (1.75 - su) * 0.62, -9.0, 0.0, px));
  }
  return cover;
}
`, [wgslBand]);

const wgslStyledCrossing = wgslFn(`
fn islNatStyledCrossing(district: f32, k: f32, zebra: f32, inBox: f32, white: vec3<f32>, wear: f32) -> vec4<f32> {
  let fade = min(wear * 0.62, 1.0);
  let m6 = k - 6.0 * floor(k / 6.0);
  let m2 = k - 2.0 * floor(k / 2.0);
  var rainbow = vec3<f32>(0.32499968, 0.09929761, 0.79307991);
  if (m6 < 0.5) { rainbow = vec3<f32>(0.89328296, 0.03575482, 0.17257921); }
  else if (m6 < 1.5) { rainbow = vec3<f32>(1.0, 0.26845238, 0.01540325); }
  else if (m6 < 2.5) { rainbow = vec3<f32>(1.0, 0.69943884, 0.02899119); }
  else if (m6 < 3.5) { rainbow = vec3<f32>(0.07074029, 0.61202875, 0.13320851); }
  else if (m6 < 4.5) { rainbow = vec3<f32>(0.02899119, 0.45622111, 0.89328296); }
  var col = select(vec3<f32>(0.26845238, 0.53104923, 0.89328296), white, m2 < 0.5);
  if (abs(district - 2.0) < 0.5) { col = rainbow; }
  else if (abs(district - 3.0) < 0.5) { col = select(white, vec3<f32>(0.89328296, 0.53104923, 0.00630957), m2 < 0.5); }
  else if (abs(district - 1.0) < 0.5) { col = mix(vec3<f32>(0.32499968, 0.03575482, 0.01775267), vec3<f32>(0.79307991, 0.68153083, 0.45622111), zebra); }
  else if (abs(district) < 0.5) { col = select(vec3<f32>(0.02899119, 0.69943884, 0.89328296), white, m2 < 0.5); }
  let cover = select(zebra, inBox, abs(district - 1.0) < 0.5);
  return vec4<f32>(mix(col, white, 0.3), cover * fade);
}
`);

// ---- GLSL (WebGL 2) ----

const glslHelpers = glslFn(`
float islNatHash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + ivec2(1048576, 1048576));
  uint v = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}
`);

const glslLine = glslFn(`
float islNatLine(float x, float r, float w) {
  return 1.0 - smoothstep(r - w, r + w, abs(x));
}
`);

const glslBand = glslFn(`
float islNatBand(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
`);

const glslAsphaltDetail = glslFn(`
vec3 islNatAsphaltDetail(vec3 cIn, float absA, float absB, float b, float laneB, float px, float fineFade, float segId, float mid) {
  vec3 c = cIn;
  float h = islNatHash(vec2(segId, 3.0));
  float lane = sign(islNatHash(vec2(segId, 5.0)) - 0.5) * laneB;
  float pa = absA - (h * 12.0 + 14.0);
  vec2 pd = abs(vec2(pa, b - lane)) - vec2(h * 2.0 + 1.8, 1.4);
  float edge = max(pd.x, pd.y);
  float has = step(h, 0.7);
  float repair = (1.0 - smoothstep(-px, px, edge)) * has;
  float seam = (1.0 - smoothstep(0.0, px + 0.03, abs(edge))) * has;
  c = mix(c, c * (h > 0.35 ? 0.88 : 1.09), repair);
  c *= 1.0 - seam * 0.16;
  float wheel = islNatLine(abs(absB - laneB) - 0.82, 0.32, 0.25);
  c *= 1.0 - wheel * 0.07;
  vec2 mh = vec2(absA - (islNatHash(vec2(segId, 11.0)) * 10.0 + 18.0), b + (h > 0.5 ? laneB : -laneB));
  float md = length(mh);
  float cover = 1.0 - smoothstep(0.36 - px, px + 0.36, md);
  float rim = islNatLine(md - 0.36, 0.04, px);
  float grooves = islNatLine(fract(md * 9.0) - 0.5, 0.18, 0.2) * fineFade;
  vec3 mhCol = vec3(0.0561284904, 0.0561284904, 0.0608206861);
  c = mix(c, mhCol * (1.0 - grooves * 0.2), cover);
  c *= 1.0 - rim * 0.35;
  float th = islNatHash(vec2(segId, 23.0));
  float across = laneB * 2.0 - 0.4;
  if (th < 0.4) {
    float ta = absA - (th * 40.0 + 13.5);
    float trench = islNatBand(ta, -0.45, 0.45, px) * step(absB, across);
    vec3 trCol = vec3(0.0289911936, 0.0322758704, 0.0357548222);
    c = mix(c, trCol * (mid * 0.1 + 0.95), trench);
    c *= 1.0 - islNatLine(abs(ta) - 0.45, 0.025, px) * step(absB, across) * 0.2;
  }
  return c;
}
`, [glslHelpers, glslLine, glslBand]);

const glslCityStreetCoords = glslFn(`
vec4 islNatCityStreetCoords(float v, vec4 aMarks, vec4 aStops) {
  float aaA = aMarks.x >= 0.0 ? (v - aMarks.x + 8.0) : 1e4;
  float aaB = aMarks.y >= 0.0 ? (aMarks.y - v + 8.0) : 1e4;
  bool nearA = aaA <= aaB;
  float aa = min(aaA, aaB);
  float a = nearA ? aa : -aa;
  float hasCrossing = step(0.0, nearA ? aStops.z : aStops.w);
  float stopV = nearA ? aStops.x : aStops.y;
  float stopAA = stopV > 0.0 ? (nearA ? (stopV - aMarks.x + 8.0) : (aMarks.y - stopV + 8.0)) : -1.0;
  float lineFrom = max(hasCrossing > 0.5 ? 12.4 : 8.4, stopAA + 0.5);
  return vec4(a, aa, stopAA, lineFrom);
}
`);

const glslCityStreetLines = glslFn(`
vec4 islNatCityStreetLines(float u, float v, float b, float hw, float lanes, float oneWay, float aa, float av, float px, float edgeIn, float hasCrossing, float stopAA, float lineFrom, float incoming) {
  float laneW = (hw / lanes) * (oneWay + 1.0);
  float centre = 0.0;
  float dashes = 0.0;
  if (oneWay > 0.5) {
    float k = (fract((u + hw) / laneW + 0.5) - 0.5) * laneW;
    float acrossL = (u + hw) / laneW;
    dashes = islNatLine(k, 0.07, px) * step(0.5, acrossL) * step(acrossL, lanes - 0.5);
  } else {
    centre = (islNatLine(b - 0.13, 0.065, px) + islNatLine(b + 0.13, 0.065, px)) * step(lineFrom, aa);
    dashes = lanes > 1.5 ? (islNatLine(abs(b) - laneW, 0.07, px) * step(abs(b), hw - laneW * 0.5)) : 0.0;
  }
  dashes *= step(0.55, fract(v / 7.0)) * step(lineFrom, aa);
  float stopBand = oneWay > 0.5 ? islNatBand(b, -edgeIn, edgeIn, px) : islNatBand(abs(b), 0.35, edgeIn, px);
  float stopBar = stopAA > 0.0 ? (islNatLine(aa - stopAA, 0.2, av) * stopBand * incoming) : 0.0;
  float inBox = hasCrossing * islNatBand(aa, 8.8, 11.3, av) * islNatBand(abs(b), 0.0, edgeIn, px);
  float zebra = inBox * islNatLine(fract((b + edgeIn) / 1.2) - 0.27, 0.27, px / 1.2);
  return vec4(centre, dashes, stopBar, zebra);
}
`, [glslLine, glslBand]);

const glslArrow = glslFn(`
float islNatArrow(float u, float v, float kind, float px) {
  bool straight = (kind == 0.0) || (kind >= 3.0);
  float s = ((kind == 1.0) || (kind == 3.0)) ? -1.0 : 1.0;
  float shaftTop = straight ? 3.0 : 1.95;
  float cover = islNatBand(u, -0.15, 0.15, px) * islNatBand(v, 0.0, shaftTop, px);
  if (straight) {
    cover = max(cover, islNatBand(v, 3.0, 4.5, px) * islNatBand(abs(u) - (4.5 - v) * 0.45, -9.0, 0.0, px));
  }
  if (kind != 0.0) {
    float su = u * s;
    cover = max(cover, islNatBand(su, -0.15, 0.75, px) * islNatBand(v, 1.65, 1.95, px));
    cover = max(cover, islNatBand(su, 0.75, 1.75, px) * islNatBand(abs(v - 1.8) - (1.75 - su) * 0.62, -9.0, 0.0, px));
  }
  return cover;
}
`, [glslBand]);

const glslStyledCrossing = glslFn(`
vec4 islNatStyledCrossing(float district, float k, float zebra, float inBox, vec3 white, float wear) {
  float fade = min(wear * 0.62, 1.0);
  float m6 = mod(k, 6.0);
  float m2 = mod(k, 2.0);
  vec3 rainbow = vec3(0.32499968, 0.09929761, 0.79307991);
  if (m6 < 0.5) { rainbow = vec3(0.89328296, 0.03575482, 0.17257921); }
  else if (m6 < 1.5) { rainbow = vec3(1.0, 0.26845238, 0.01540325); }
  else if (m6 < 2.5) { rainbow = vec3(1.0, 0.69943884, 0.02899119); }
  else if (m6 < 3.5) { rainbow = vec3(0.07074029, 0.61202875, 0.13320851); }
  else if (m6 < 4.5) { rainbow = vec3(0.02899119, 0.45622111, 0.89328296); }
  vec3 col = m2 < 0.5 ? white : vec3(0.26845238, 0.53104923, 0.89328296);
  if (abs(district - 2.0) < 0.5) { col = rainbow; }
  else if (abs(district - 3.0) < 0.5) { col = m2 < 0.5 ? vec3(0.89328296, 0.53104923, 0.00630957) : white; }
  else if (abs(district - 1.0) < 0.5) { col = mix(vec3(0.32499968, 0.03575482, 0.01775267), vec3(0.79307991, 0.68153083, 0.45622111), zebra); }
  else if (abs(district) < 0.5) { col = m2 < 0.5 ? white : vec3(0.02899119, 0.69943884, 0.89328296); }
  float cover = abs(district - 1.0) < 0.5 ? inBox : zebra;
  return vec4(mix(col, white, 0.3), cover * fade);
}
`);

const WEBGPU_FNS: PavingNativeFns = {
  asphaltDetail: (cIn, absA, absB, b, laneB, px, fineFade, segId, mid) =>
    wgslAsphaltDetail(cIn, absA, absB, b, laneB, px, fineFade, segId, mid),
  cityStreetCoords: (v, aMarks, aStops) => wgslCityStreetCoords(v, aMarks, aStops),
  cityStreetLines: (u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming) =>
    wgslCityStreetLines(u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming),
  arrow: (u, v, kind, px) => wgslArrow(u, v, kind, px),
  styledCrossing: (district, k, zebra, inBox, white, wear) => wgslStyledCrossing(district, k, zebra, inBox, white, wear),
};

const WEBGL_FNS: PavingNativeFns = {
  asphaltDetail: (cIn, absA, absB, b, laneB, px, fineFade, segId, mid) =>
    glslAsphaltDetail(cIn, absA, absB, b, laneB, px, fineFade, segId, mid),
  cityStreetCoords: (v, aMarks, aStops) => glslCityStreetCoords(v, aMarks, aStops),
  cityStreetLines: (u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming) =>
    glslCityStreetLines(u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming),
  arrow: (u, v, kind, px) => glslArrow(u, v, kind, px),
  styledCrossing: (district, k, zebra, inBox, white, wear) => glslStyledCrossing(district, k, zebra, inBox, white, wear),
};

export function pavingNativeFns(backend?: 'webgpu' | 'webgl'): PavingNativeFns | null {
  if (backend === 'webgpu') return WEBGPU_FNS;
  if (backend === 'webgl') return WEBGL_FNS;
  return null;
}
