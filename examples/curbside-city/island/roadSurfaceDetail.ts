/**
 * Shared procedural asphalt detail, retroreflective lane markings, night cat's-eye reflectors,
 * and terrain shoulder blending for every Curbside road map (`islandPaving.ts`).
 *
 * Designed for low ALU cost on phone GPUs and fast shader compilation on both WebGL2 and WebGPU:
 * - Zero new textures, zero new draw calls, zero vertex/geometry changes.
 * - Pure arithmetic helpers with laid-out TSL fallbacks and native WGSL/GLSL fast paths
 *   (matching `pavingNative.ts`) so `NodeBuilder.build()` stays lean.
 * - Distance/pixel-footprint fading prevents shimmering and saves shimmer on distant roads.
 */
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  abs, clamp, dot, float, floor, Fn, fract, glslFn, max, min, mix,
  pow, select, smoothstep, step, vec2, vec3, vec4, wgslFn,
} = TSL as any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface RoadSurfaceNativeFns {
  /**
   * Organically cracked and patched asphalt.
   * Returns `vec4(rgb, tarGloss)` where `tarGloss` (0..1) marks sealed tar cracks / fresh patches
   * that catch subtle damp/night specular sheen.
   */
  asphaltDetail: (cIn: N, w: N, nMacro: N, nMid: N, px: N, wearAmt: N) => N;
  /**
   * Retroreflective night glow for lane markings (white edge/dash/zebra or yellow centre).
   * Returns additive RGB emissive glow (0 by day).
   */
  laneReflect: (whiteMask: N, yellowMask: N, night: N, wetness: N, viewDotN: N, sparkle: N) => N;
  /**
   * Small regularly spaced raised pavement reflectors ("cat's eyes").
   * Returns `vec4(rgb, capMask)` where `rgb` is night retroreflective glow and `capMask`
   * is the subtle daytime physical stud mask.
   * `mode`: 0 = two-way undivided (amber centre), 1 = median/one-way (white/amber lane edge).
   */
  reflectors: (u: N, v: N, hw: N, med: N, lanes: N, spacing: N, mode: N, night: N, camDist: N, viewDotN: N, px: N) => N;
  /**
   * Subtle gravel/dust shoulder transition right next to outer edge or kerb.
   * Returns `vec3` adjusted road colour.
   */
  shoulderDust: (cIn: N, kerb: N, nMacro: N, nMid: N, strength: N) => N;
}

// ---- Laid-out TSL fallbacks (zero backend assumption, small AST) ----

const tslHash2 = Fn(([p]: [N]) => {
  const q = fract(p.mul(vec2(127.1379, 311.7413)));
  const d = q.add(dot(q, q.add(34.5)));
  return fract(d.x.mul(d.y));
}).setLayout({
  name: 'feRoadHash',
  type: 'float',
  inputs: [{ name: 'p', type: 'vec2' }],
});

const tslAsphaltDetail = Fn(([cIn, w, nMacro, nMid, px, wearAmt]: [N, N, N, N, N, N]) => {
  const c = vec3(cIn).toVar();
  const detailFade = float(1).sub(smoothstep(0.032, 0.12, px));
  const tarGloss = float(0).toVar();

  // Organic repaired asphalt patches in ~9.5 m irregular cells with edge wobble.
  const cellSize = float(9.5);
  const cell = floor(w.div(cellSize));
  const ch = tslHash2(cell);
  const ch2 = tslHash2(cell.add(vec2(17.3, 41.7)));
  const hasPatch = step(ch, 0.13).mul(wearAmt);
  const local = fract(w.div(cellSize)).sub(0.5);
  const offset = vec2(ch2.sub(0.5), fract(ch.mul(13.7)).sub(0.5)).mul(0.28);
  const halfSz = vec2(mix(0.09, 0.22, ch2), mix(0.10, 0.25, fract(ch2.mul(7.1))));
  const wobble = nMid.sub(0.5).mul(0.09);
  const pd = abs(local.sub(offset)).sub(halfSz).add(wobble);
  const edge = max(pd.x, pd.y);
  const patchMask = float(1).sub(smoothstep(float(-0.02), float(0.02), edge)).mul(hasPatch);
  const patchRim = float(1).sub(smoothstep(float(0.0), float(0.028).add(px.mul(0.08)), abs(edge))).mul(hasPatch);
  // Fresh dark blacktop (ch > 0.065) or aged pale cold-patch.
  const patchTone = select(ch.greaterThan(0.065), float(0.76), float(1.13));
  c.assign(mix(c, c.mul(patchTone), patchMask));
  // Dark bitumen seal around repair perimeter.
  c.assign(mix(c, vec3(0.026, 0.027, 0.03), patchRim.mul(0.40)));
  tarGloss.assign(max(tarGloss, patchRim.mul(0.75).add(patchMask.mul(select(ch.greaterThan(0.065), float(0.22), float(0))))));

  // Domain-warped organic tar-sealed cracks (branching snake + weathered crazing).
  const warp = nMid.mul(1.85).add(nMacro.mul(1.35));
  const crackField = abs(fract(warp).sub(0.5));
  const crackZone = smoothstep(0.52, 0.78, nMacro).mul(wearAmt).mul(detailFade);
  const crackW = px.mul(0.55).add(0.022);
  const crackLine = float(1).sub(smoothstep(float(0.0), crackW, crackField)).mul(crackZone);
  const crackHalo = float(1).sub(smoothstep(crackW, crackW.mul(2.8), crackField)).mul(crackZone);
  c.mulAssign(float(1).sub(crackHalo.mul(0.14)));
  c.assign(mix(c, vec3(0.022, 0.023, 0.026), crackLine.mul(0.84)));
  tarGloss.assign(max(tarGloss, crackLine.mul(0.85)));

  // Secondary alligator/crazing cracks inside heavily aged pockets.
  const crazeZone = smoothstep(0.74, 0.9, nMacro).mul(wearAmt).mul(detailFade);
  const crazeField = abs(fract(nMid.mul(4.1).add(w.x.mul(0.19)).add(w.y.mul(0.13))).sub(0.5));
  const craze = float(1).sub(smoothstep(float(0.0), px.mul(0.9).add(0.06), crazeField)).mul(crazeZone);
  c.mulAssign(float(1).sub(craze.mul(0.32)));

  return vec4(c, clamp(tarGloss, 0, 1));
}).setLayout({
  name: 'feRoadAsphaltDetail',
  type: 'vec4',
  inputs: [
    { name: 'cIn', type: 'vec3' },
    { name: 'w', type: 'vec2' },
    { name: 'nMacro', type: 'float' },
    { name: 'nMid', type: 'float' },
    { name: 'px', type: 'float' },
    { name: 'wearAmt', type: 'float' },
  ],
});

const tslLaneReflect = Fn(([whiteMask, yellowMask, night, wetness, viewDotN, sparkle]: [N, N, N, N, N, N]) => {
  // Grazing-angle retroreflection mimics glass beads embedded in thermoplastic paint.
  const graz = pow(clamp(float(1).sub(viewDotN), 0, 1), 2.2);
  const bead = mix(float(0.78), float(1.22), sparkle);
  const strength = night.mul(mix(float(0.14), float(0.42), graz)).mul(float(1).add(wetness.mul(0.32))).mul(bead);
  const wCol = vec3(0.82, 0.87, 0.95).mul(whiteMask);
  const yCol = vec3(1.0, 0.72, 0.2).mul(yellowMask);
  return wCol.add(yCol).mul(strength);
}).setLayout({
  name: 'feRoadLaneReflect',
  type: 'vec3',
  inputs: [
    { name: 'whiteMask', type: 'float' },
    { name: 'yellowMask', type: 'float' },
    { name: 'night', type: 'float' },
    { name: 'wetness', type: 'float' },
    { name: 'viewDotN', type: 'float' },
    { name: 'sparkle', type: 'float' },
  ],
});

const tslReflectors = Fn(([u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px]: [N, N, N, N, N, N, N, N, N, N, N]) => {
  const au = abs(u);
  const localV = abs(fract(v.div(spacing).add(0.5)).sub(0.5)).mul(spacing);
  const alongHit = float(1).sub(smoothstep(float(0.06), float(0.11).add(px.mul(0.45)), localV));

  // Small raised stud cap along centreline (two-way) or median edge, plus lane/edge studs on wider roads.
  const centreDist = select(mode.greaterThan(0.5), abs(au.sub(med.mul(0.5).add(0.24))), au);
  const centreHit = float(1).sub(smoothstep(float(0.055), float(0.105).add(px.mul(0.45)), centreDist));

  // Optional edge/lane divider studs on wider roads (2+ lanes or highways).
  const hasEdgeStuds = step(1.5, lanes).mul(step(5.5, hw));
  const laneDivDist = abs(au.sub(hw.sub(0.55)));
  const edgeHit = float(1).sub(smoothstep(float(0.05), float(0.095).add(px.mul(0.45)), laneDivDist)).mul(hasEdgeStuds);

  const capMask = clamp(max(centreHit, edgeHit).mul(alongHit), 0, 1);

  // Night retroreflection: crisp small glowing dots, fading cleanly with distance to avoid horizon aliasing.
  const distFade = float(1).sub(smoothstep(float(28.0), float(105.0), camDist));
  const nearBoost = float(1).sub(smoothstep(float(4.0), float(55.0), camDist));
  const graz = pow(clamp(float(1).sub(viewDotN), 0, 1), 1.6);
  const haloV = float(1).sub(smoothstep(float(0.05), float(0.24).add(px.mul(0.75)), localV));
  const haloC = float(1).sub(smoothstep(float(0.05), float(0.22).add(px.mul(0.75)), centreDist));
  const haloE = float(1).sub(smoothstep(float(0.045), float(0.2).add(px.mul(0.75)), laneDivDist)).mul(hasEdgeStuds);
  const amber = vec3(1.0, 0.68, 0.16).mul(haloC);
  const white = vec3(0.88, 0.94, 1.0).mul(haloE);
  const glow = amber.add(white).mul(haloV).mul(night).mul(distFade).mul(mix(float(0.45), float(1.15), graz).add(nearBoost.mul(0.35)));
  return vec4(glow, capMask);
}).setLayout({
  name: 'feRoadReflectors',
  type: 'vec4',
  inputs: [
    { name: 'u', type: 'float' },
    { name: 'v', type: 'float' },
    { name: 'hw', type: 'float' },
    { name: 'med', type: 'float' },
    { name: 'lanes', type: 'float' },
    { name: 'spacing', type: 'float' },
    { name: 'mode', type: 'float' },
    { name: 'night', type: 'float' },
    { name: 'camDist', type: 'float' },
    { name: 'viewDotN', type: 'float' },
    { name: 'px', type: 'float' },
  ],
});

const tslShoulderDust = Fn(([cIn, kerb, nMacro, nMid, strength]: [N, N, N, N, N]) => {
  const band = float(1).sub(smoothstep(float(0.0), mix(float(0.28), float(0.68), nMacro), kerb));
  const grit = mix(float(0.82), float(1.18), nMid);
  // Warm sandy-grey road shoulder dust (linear).
  const dustCol = vec3(0.145, 0.132, 0.112).mul(grit);
  return mix(cIn, dustCol, band.mul(strength).mul(0.42));
}).setLayout({
  name: 'feRoadShoulderDust',
  type: 'vec3',
  inputs: [
    { name: 'cIn', type: 'vec3' },
    { name: 'kerb', type: 'float' },
    { name: 'nMacro', type: 'float' },
    { name: 'nMid', type: 'float' },
    { name: 'strength', type: 'float' },
  ],
});

// ---- Native WGSL (WebGPU) ----

const wgslHash = wgslFn(`
fn feNatRoadHash(p: vec2<f32>) -> f32 {
  let q = fract(p * vec2<f32>(127.1379, 311.7413));
  let d = q + dot(q, q + 34.5);
  return fract(d.x * d.y);
}
`);

const wgslAsphaltDetail = wgslFn(`
fn feNatRoadAsphaltDetail(cIn: vec3<f32>, w: vec2<f32>, nMacro: f32, nMid: f32, px: f32, wearAmt: f32) -> vec4<f32> {
  var c = cIn;
  let detailFade = 1.0 - smoothstep(0.032, 0.12, px);
  var tarGloss = 0.0;

  let cellSize = 9.5;
  let cell = floor(w / cellSize);
  let ch = feNatRoadHash(cell);
  let ch2 = feNatRoadHash(cell + vec2<f32>(17.3, 41.7));
  let hasPatch = step(ch, 0.13) * wearAmt;
  let local = fract(w / cellSize) - 0.5;
  let offset = vec2<f32>(ch2 - 0.5, fract(ch * 13.7) - 0.5) * 0.28;
  let halfSz = vec2<f32>(mix(0.09, 0.22, ch2), mix(0.10, 0.25, fract(ch2 * 7.1)));
  let wobble = (nMid - 0.5) * 0.09;
  let pd = abs(local - offset) - halfSz + wobble;
  let edge = max(pd.x, pd.y);
  let patchMask = (1.0 - smoothstep(-0.02, 0.02, edge)) * hasPatch;
  let patchRim = (1.0 - smoothstep(0.0, 0.028 + px * 0.08, abs(edge))) * hasPatch;
  let patchTone = select(1.13, 0.76, ch > 0.065);
  c = mix(c, c * patchTone, patchMask);
  c = mix(c, vec3<f32>(0.026, 0.027, 0.03), patchRim * 0.40);
  tarGloss = max(tarGloss, patchRim * 0.75 + patchMask * select(0.0, 0.22, ch > 0.065));

  let warp = nMid * 1.85 + nMacro * 1.35;
  let crackField = abs(fract(warp) - 0.5);
  let crackZone = smoothstep(0.52, 0.78, nMacro) * wearAmt * detailFade;
  let crackW = px * 0.55 + 0.022;
  let crackLine = (1.0 - smoothstep(0.0, crackW, crackField)) * crackZone;
  let crackHalo = (1.0 - smoothstep(crackW, crackW * 2.8, crackField)) * crackZone;
  c *= 1.0 - crackHalo * 0.14;
  c = mix(c, vec3<f32>(0.022, 0.023, 0.026), crackLine * 0.84);
  tarGloss = max(tarGloss, crackLine * 0.85);

  let crazeZone = smoothstep(0.74, 0.9, nMacro) * wearAmt * detailFade;
  let crazeField = abs(fract(nMid * 4.1 + w.x * 0.19 + w.y * 0.13) - 0.5);
  let craze = (1.0 - smoothstep(0.0, px * 0.9 + 0.06, crazeField)) * crazeZone;
  c *= 1.0 - craze * 0.32;

  return vec4<f32>(c, clamp(tarGloss, 0.0, 1.0));
}
`, [wgslHash]);

const wgslLaneReflect = wgslFn(`
fn feNatRoadLaneReflect(whiteMask: f32, yellowMask: f32, night: f32, wetness: f32, viewDotN: f32, sparkle: f32) -> vec3<f32> {
  let graz = pow(clamp(1.0 - viewDotN, 0.0, 1.0), 2.2);
  let bead = mix(0.78, 1.22, sparkle);
  let strength = night * mix(0.14, 0.42, graz) * (1.0 + wetness * 0.32) * bead;
  return (vec3<f32>(0.82, 0.87, 0.95) * whiteMask + vec3<f32>(1.0, 0.72, 0.2) * yellowMask) * strength;
}
`);

const wgslReflectors = wgslFn(`
fn feNatRoadReflectors(u: f32, v: f32, hw: f32, med: f32, lanes: f32, spacing: f32, mode: f32, night: f32, camDist: f32, viewDotN: f32, px: f32) -> vec4<f32> {
  let au = abs(u);
  let localV = abs(fract(v / spacing + 0.5) - 0.5) * spacing;
  let alongHit = 1.0 - smoothstep(0.06, 0.11 + px * 0.45, localV);

  let centreDist = select(au, abs(au - (med * 0.5 + 0.24)), mode > 0.5);
  let centreHit = 1.0 - smoothstep(0.055, 0.105 + px * 0.45, centreDist);

  let hasEdgeStuds = step(1.5, lanes) * step(5.5, hw);
  let laneDivDist = abs(au - (hw - 0.55));
  let edgeHit = (1.0 - smoothstep(0.05, 0.095 + px * 0.45, laneDivDist)) * hasEdgeStuds;

  let capMask = clamp(max(centreHit, edgeHit) * alongHit, 0.0, 1.0);

  let distFade = 1.0 - smoothstep(28.0, 105.0, camDist);
  let nearBoost = 1.0 - smoothstep(4.0, 55.0, camDist);
  let graz = pow(clamp(1.0 - viewDotN, 0.0, 1.0), 1.6);
  let haloV = 1.0 - smoothstep(0.05, 0.24 + px * 0.75, localV);
  let haloC = 1.0 - smoothstep(0.05, 0.22 + px * 0.75, centreDist);
  let haloE = (1.0 - smoothstep(0.045, 0.2 + px * 0.75, laneDivDist)) * hasEdgeStuds;
  let amber = vec3<f32>(1.0, 0.68, 0.16) * haloC;
  let white = vec3<f32>(0.88, 0.94, 1.0) * haloE;
  let glow = (amber + white) * haloV * night * distFade * (mix(0.45, 1.15, graz) + nearBoost * 0.35);
  return vec4<f32>(glow, capMask);
}
`);

const wgslShoulderDust = wgslFn(`
fn feNatRoadShoulderDust(cIn: vec3<f32>, kerb: f32, nMacro: f32, nMid: f32, strength: f32) -> vec3<f32> {
  let band = 1.0 - smoothstep(0.0, mix(0.28, 0.68, nMacro), kerb);
  let grit = mix(0.82, 1.18, nMid);
  let dustCol = vec3<f32>(0.145, 0.132, 0.112) * grit;
  return mix(cIn, dustCol, band * strength * 0.42);
}
`);

// ---- Native GLSL (WebGL 2) ----

const glslHash = glslFn(`
float feNatRoadHash(vec2 p) {
  vec2 q = fract(p * vec2(127.1379, 311.7413));
  vec2 d = q + dot(q, q + 34.5);
  return fract(d.x * d.y);
}
`);

const glslAsphaltDetail = glslFn(`
vec4 feNatRoadAsphaltDetail(vec3 cIn, vec2 w, float nMacro, float nMid, float px, float wearAmt) {
  vec3 c = cIn;
  float detailFade = 1.0 - smoothstep(0.032, 0.12, px);
  float tarGloss = 0.0;

  float cellSize = 9.5;
  vec2 cell = floor(w / cellSize);
  float ch = feNatRoadHash(cell);
  float ch2 = feNatRoadHash(cell + vec2(17.3, 41.7));
  float hasPatch = step(ch, 0.13) * wearAmt;
  vec2 local = fract(w / cellSize) - 0.5;
  vec2 offset = vec2(ch2 - 0.5, fract(ch * 13.7) - 0.5) * 0.28;
  vec2 halfSz = vec2(mix(0.09, 0.22, ch2), mix(0.10, 0.25, fract(ch2 * 7.1)));
  float wobble = (nMid - 0.5) * 0.09;
  vec2 pd = abs(local - offset) - halfSz + wobble;
  float edge = max(pd.x, pd.y);
  float patchMask = (1.0 - smoothstep(-0.02, 0.02, edge)) * hasPatch;
  float patchRim = (1.0 - smoothstep(0.0, 0.028 + px * 0.08, abs(edge))) * hasPatch;
  float patchTone = ch > 0.065 ? 0.76 : 1.13;
  c = mix(c, c * patchTone, patchMask);
  c = mix(c, vec3(0.026, 0.027, 0.03), patchRim * 0.40);
  tarGloss = max(tarGloss, patchRim * 0.75 + patchMask * (ch > 0.065 ? 0.22 : 0.0));

  float warp = nMid * 1.85 + nMacro * 1.35;
  float crackField = abs(fract(warp) - 0.5);
  float crackZone = smoothstep(0.52, 0.78, nMacro) * wearAmt * detailFade;
  float crackW = px * 0.55 + 0.022;
  float crackLine = (1.0 - smoothstep(0.0, crackW, crackField)) * crackZone;
  float crackHalo = (1.0 - smoothstep(crackW, crackW * 2.8, crackField)) * crackZone;
  c *= 1.0 - crackHalo * 0.14;
  c = mix(c, vec3(0.022, 0.023, 0.026), crackLine * 0.84);
  tarGloss = max(tarGloss, crackLine * 0.85);

  float crazeZone = smoothstep(0.74, 0.9, nMacro) * wearAmt * detailFade;
  float crazeField = abs(fract(nMid * 4.1 + w.x * 0.19 + w.y * 0.13) - 0.5);
  float craze = (1.0 - smoothstep(0.0, px * 0.9 + 0.06, crazeField)) * crazeZone;
  c *= 1.0 - craze * 0.32;

  return vec4(c, clamp(tarGloss, 0.0, 1.0));
}
`, [glslHash]);

const glslLaneReflect = glslFn(`
vec3 feNatRoadLaneReflect(float whiteMask, float yellowMask, float night, float wetness, float viewDotN, float sparkle) {
  float graz = pow(clamp(1.0 - viewDotN, 0.0, 1.0), 2.2);
  float bead = mix(0.78, 1.22, sparkle);
  float strength = night * mix(0.14, 0.42, graz) * (1.0 + wetness * 0.32) * bead;
  return (vec3(0.82, 0.87, 0.95) * whiteMask + vec3(1.0, 0.72, 0.2) * yellowMask) * strength;
}
`);

const glslReflectors = glslFn(`
vec4 feNatRoadReflectors(float u, float v, float hw, float med, float lanes, float spacing, float mode, float night, float camDist, float viewDotN, float px) {
  float au = abs(u);
  float localV = abs(fract(v / spacing + 0.5) - 0.5) * spacing;
  float alongHit = 1.0 - smoothstep(0.06, 0.11 + px * 0.45, localV);

  float centreDist = mode > 0.5 ? abs(au - (med * 0.5 + 0.24)) : au;
  float centreHit = 1.0 - smoothstep(0.055, 0.105 + px * 0.45, centreDist);

  float hasEdgeStuds = step(1.5, lanes) * step(5.5, hw);
  float laneDivDist = abs(au - (hw - 0.55));
  float edgeHit = (1.0 - smoothstep(0.05, 0.095 + px * 0.45, laneDivDist)) * hasEdgeStuds;

  float capMask = clamp(max(centreHit, edgeHit) * alongHit, 0.0, 1.0);

  float distFade = 1.0 - smoothstep(28.0, 105.0, camDist);
  float nearBoost = 1.0 - smoothstep(4.0, 55.0, camDist);
  float graz = pow(clamp(1.0 - viewDotN, 0.0, 1.0), 1.6);
  float haloV = 1.0 - smoothstep(0.05, 0.24 + px * 0.75, localV);
  float haloC = 1.0 - smoothstep(0.05, 0.22 + px * 0.75, centreDist);
  float haloE = (1.0 - smoothstep(0.045, 0.2 + px * 0.75, laneDivDist)) * hasEdgeStuds;
  vec3 amber = vec3(1.0, 0.68, 0.16) * haloC;
  vec3 white = vec3(0.88, 0.94, 1.0) * haloE;
  vec3 glow = (amber + white) * haloV * night * distFade * (mix(0.45, 1.15, graz) + nearBoost * 0.35);
  return vec4(glow, capMask);
}
`);

const glslShoulderDust = glslFn(`
vec3 feNatRoadShoulderDust(vec3 cIn, float kerb, float nMacro, float nMid, float strength) {
  float band = 1.0 - smoothstep(0.0, mix(0.28, 0.68, nMacro), kerb);
  float grit = mix(0.82, 1.18, nMid);
  vec3 dustCol = vec3(0.145, 0.132, 0.112) * grit;
  return mix(cIn, dustCol, band * strength * 0.42);
}
`);

const TSL_FNS: RoadSurfaceNativeFns = {
  asphaltDetail: (cIn, w, nMacro, nMid, px, wearAmt) =>
    tslAsphaltDetail(vec3(cIn), vec2(w), float(nMacro), float(nMid), float(px), float(wearAmt)),
  laneReflect: (whiteMask, yellowMask, night, wetness, viewDotN, sparkle) =>
    tslLaneReflect(float(whiteMask), float(yellowMask), float(night), float(wetness), float(viewDotN), float(sparkle)),
  reflectors: (u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px) =>
    tslReflectors(float(u), float(v), float(hw), float(med), float(lanes), float(spacing), float(mode), float(night), float(camDist), float(viewDotN), float(px)),
  shoulderDust: (cIn, kerb, nMacro, nMid, strength) =>
    tslShoulderDust(vec3(cIn), float(kerb), float(nMacro), float(nMid), float(strength)),
};

const WEBGPU_FNS: RoadSurfaceNativeFns = {
  asphaltDetail: (cIn, w, nMacro, nMid, px, wearAmt) =>
    wgslAsphaltDetail(cIn, w, nMacro, nMid, px, wearAmt),
  laneReflect: (whiteMask, yellowMask, night, wetness, viewDotN, sparkle) =>
    wgslLaneReflect(whiteMask, yellowMask, night, wetness, viewDotN, sparkle),
  reflectors: (u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px) =>
    wgslReflectors(u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px),
  shoulderDust: (cIn, kerb, nMacro, nMid, strength) =>
    wgslShoulderDust(cIn, kerb, nMacro, nMid, strength),
};

const WEBGL_FNS: RoadSurfaceNativeFns = {
  asphaltDetail: (cIn, w, nMacro, nMid, px, wearAmt) =>
    glslAsphaltDetail(cIn, w, nMacro, nMid, px, wearAmt),
  laneReflect: (whiteMask, yellowMask, night, wetness, viewDotN, sparkle) =>
    glslLaneReflect(whiteMask, yellowMask, night, wetness, viewDotN, sparkle),
  reflectors: (u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px) =>
    glslReflectors(u, v, hw, med, lanes, spacing, mode, night, camDist, viewDotN, px),
  shoulderDust: (cIn, kerb, nMacro, nMid, strength) =>
    glslShoulderDust(cIn, kerb, nMacro, nMid, strength),
};

/** Select native WGSL/GLSL road surface helpers for the active backend, or laid-out TSL fallbacks. */
export function roadSurfaceDetailFns(backend?: 'webgpu' | 'webgl'): RoadSurfaceNativeFns {
  if (backend === 'webgpu') return WEBGPU_FNS;
  if (backend === 'webgl') return WEBGL_FNS;
  return TSL_FNS;
}
