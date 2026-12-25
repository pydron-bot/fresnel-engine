/**
 * Shared WGSL / GLSL native node helper and pure-math prelude for Curbside's heaviest fragment shaders
 * (`cityGround`, `islandGround`, `resort/material`), matching `ubTsl.ts` and `grassTsl.ts` 1:1.
 *
 * Each `DualNativeNode` selects `wgslFn` on WebGPU and `glslFn` on WebGL 2 at `setup(builder)` time, emitting a
 * single `FunctionNode` with zero nested TSL AST children (same pattern as `DualWorldLightNode` in `worldLight.ts`).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { glslFn, wgslFn } = TSL as any;

export const makeWgslFn = (code: string, includes?: N[]): ((...a: N[]) => N) => wgslFn(code, includes);
export const makeGlslFn = (code: string, includes?: N[]): ((...a: N[]) => N) => glslFn(code, includes);

/**
 * Picks the native WGSL or GLSL `FunctionNode` matching the active backend at build time.
 * `key` must be unique per function variant so Three's node cache never aliases two different shaders.
 */
export class DualNativeNode extends THREE.Node {
  private readonly fnKey: number;
  private readonly wFn: (...a: N[]) => N;
  private readonly gFn: (...a: N[]) => N;
  private readonly args: N[];

  constructor(key: number, nodeType: string, wFn: (...a: N[]) => N, gFn: (...a: N[]) => N, args: N[]) {
    super(nodeType);
    this.fnKey = key;
    this.wFn = wFn;
    this.gFn = gFn;
    this.args = args;
    // Expose every input as an own `*Node` property so Three's `Node._getChildren` hashes and tracks them.
    for (let i = 0; i < args.length; i++) (this as unknown as Record<string, N>)[`arg${i}Node`] = args[i];
  }

  override customCacheKey(): number {
    return this.fnKey;
  }

  override setup(builder: THREE.NodeBuilder): N {
    const b = builder as unknown as { renderer?: { backend?: { isWebGPUBackend?: boolean } }; constructor?: { name?: string } };
    const isWgsl = b.constructor?.name === 'GLSLNodeBuilder'
      ? false
      : Boolean(b.constructor?.name === 'WGSLNodeBuilder' || b.renderer?.backend?.isWebGPUBackend);
    return (isWgsl ? this.wFn : this.gFn)(...this.args);
  }
}

/** Format an sRGB literal converted identically to `ubTsl.ts`'s `srgb(r, g, b)` (`c ** 2.2`). */
export const wSrgb = (r: number, g: number, b: number): string =>
  `vec3<f32>(${(r ** 2.2).toFixed(8)}, ${(g ** 2.2).toFixed(8)}, ${(b ** 2.2).toFixed(8)})`;
export const gSrgb = (r: number, g: number, b: number): string =>
  `vec3(${(r ** 2.2).toFixed(8)}, ${(g ** 2.2).toFixed(8)}, ${(b ** 2.2).toFixed(8)})`;

// ---- WGSL prelude functions (passed via `includes` to `wgslFn`) ----

const wgslHash = makeWgslFn(`
fn feGHash(p: vec2<f32>) -> f32 {
  let q = vec2<u32>(vec2<i32>(p) + vec2<i32>(1048576, 1048576));
  let v = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return f32((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}
`);

const wgslNoise = makeWgslFn(`
fn feGNoise(p: vec2<f32>, tex: texture_2d<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let x0 = i32(i.x) & 255;
  let y0 = i32(i.y) & 255;
  let x1 = (x0 + 1) & 255;
  let y1 = (y0 + 1) & 255;
  let a = textureLoad(tex, vec2<i32>(x0, y0), 0).r;
  let b = textureLoad(tex, vec2<i32>(x1, y0), 0).r;
  let c = textureLoad(tex, vec2<i32>(x0, y1), 0).r;
  let d = textureLoad(tex, vec2<i32>(x1, y1), 0).r;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`);

const wgslFbm = makeWgslFn(`
fn feGFbm(p: vec2<f32>, tex: texture_2d<f32>) -> f32 {
  return feGNoise(p, tex) * 0.6 + feGNoise(p * 2.13 + vec2<f32>(17.0), tex) * 0.28 + feGNoise(p * 4.37 + vec2<f32>(41.0), tex) * 0.12;
}
`, [wgslNoise]);

const wgslBand = makeWgslFn(`
fn feGBand(x: f32, a: f32, b: f32, w: f32) -> f32 {
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
`);

const wgslLine = makeWgslFn(`
fn feGLine(x: f32, r: f32, w: f32) -> f32 {
  return 1.0 - smoothstep(r - w, r + w, abs(x));
}
`);

const wgslMat2 = makeWgslFn(`
fn feGMat2(a: f32, b: f32, c: f32, d: f32, p: vec2<f32>) -> vec2<f32> {
  return vec2<f32>(p.x * a + p.y * c, p.x * b + p.y * d);
}
`);

const wgslFlyer = makeWgslFn(`
fn feGFlyer(xz: vec2<f32>, f: vec4<f32>) -> f32 {
  if (f.w <= 0.5) { return 0.0; }
  let d = xz - f.xy;
  let sh = sin(f.z);
  let ch = cos(f.z);
  let along = d.x * sh + d.y * ch;
  let across = d.x * ch - d.y * sh;
  let ax = abs(across);
  let fuselage = (1.0 - smoothstep(0.9, 1.4, ax)) * (1.0 - smoothstep(11.0, 12.0, abs(along)));
  let wing = (1.0 - smoothstep(12.5, 13.5, ax)) * (1.0 - smoothstep(1.2, 1.8, abs(along - 1.0 + ax * 0.22)));
  let tail = (1.0 - smoothstep(4.0, 4.6, ax)) * (1.0 - smoothstep(0.6, 1.1, abs(along + 10.0 - ax * 0.15)));
  let trail = (1.0 - smoothstep(0.4 - along * 0.012, 0.9 - along * 0.012, ax))
    * select(0.0, 1.0, along <= -12.0)
    * (1.0 - smoothstep(40.0, 260.0, -along))
    * 0.3
    * select(0.0, 1.0, f.w <= 1.5);
  let plane = max(max(fuselage, wing), max(tail, trail));
  let body = length(vec2<f32>(across / 4.6, along / 17.0));
  let blimp = max(1.0 - smoothstep(0.92, 1.05, body), (1.0 - smoothstep(0.9, 1.2, ax)) * (1.0 - smoothstep(2.5, 3.0, abs(along))));
  return select(blimp, plane, f.w < 1.5 || f.w > 2.5);
}
`);

const wgslCloudShade = makeWgslFn(`
fn feGCloudShade(xz: vec2<f32>, night: f32, wetness: f32, sunDir: vec3<f32>, cloudShape: vec4<f32>, cloudPlane: vec4<f32>, flyer: vec4<f32>, tex: texture_2d<f32>) -> f32 {
  let day = 1.0 - night;
  if (day < 0.02) { return 1.0; }
  let ray = sunDir.xz / (max(0.0, sunDir.y) * 0.93 + 0.07);
  let col = feGFbm((xz + ray * cloudPlane.z + cloudPlane.xy) * cloudPlane.w, tex);
  let c = smoothstep(cloudShape.x, cloudShape.x + 0.135, col);
  let shade = 1.0 - 0.30 * c * day * (1.0 - wetness * 0.8);
  let fl = 1.0 - 0.46 * feGFlyer(xz, flyer) * day;
  return shade * fl;
}
`, [wgslFbm, wgslFlyer]);

export const WGSL_PRELUDE_FNS: N[] = [wgslHash, wgslNoise, wgslFbm, wgslBand, wgslLine, wgslMat2, wgslFlyer, wgslCloudShade];

export const wgslIslandGrassFn = makeWgslFn(`
fn feGIslandGrass(w: vec2<f32>, sand: f32, px: f32, night: f32, time: f32, tex: texture_2d<f32>) -> vec3<f32> {
  let patchy = feGFbm(w * 0.045, tex);
  let hue = feGNoise(w * 0.021 + vec2<f32>(3.0), tex);
  let lush = mix(${wSrgb(0.27, 0.53, 0.19)}, ${wSrgb(0.24, 0.5, 0.26)}, hue);
  var grass = mix(lush, ${wSrgb(0.47, 0.6, 0.25)}, smoothstep(0.4, 0.78, patchy));
  let nearSand = 1.0 - smoothstep(2.0, 16.0, -sand);
  let dry = smoothstep(0.62, 0.8, feGFbm(w * 0.11 + vec2<f32>(31.0), tex) + nearSand * 0.25);
  grass = mix(grass, ${wSrgb(0.64, 0.6, 0.36)}, dry * 0.55);
  let tuft = feGNoise(w * 2.1 + vec2<f32>(5.0), tex) * 0.6 + feGNoise(w * 4.7 + vec2<f32>(9.0), tex) * 0.4;
  grass *= tuft * 0.3 + 0.8;
  let weedy = smoothstep(0.58, 0.72, feGFbm(w * 0.18 + vec2<f32>(13.0), tex));
  let clover = smoothstep(0.45, 0.6, feGNoise(w * 6.5 + vec2<f32>(2.0), tex)) * weedy;
  grass = mix(grass, ${wSrgb(0.17, 0.4, 0.2)}, clover * 0.6);
  let bare = smoothstep(0.55, 0.3, tuft + 0.45 - nearSand * 0.5 - dry * 0.2);
  if (bare > 0.001) {
    grass = mix(grass, ${wSrgb(0.7, 0.62, 0.45)} * (feGNoise(w * 9.0, tex) * 0.15 + 0.85), bare * 0.8);
  }
  let coarse = 1.0 - smoothstep(0.1, 0.3, px);
  let fine = 1.0 - smoothstep(0.035, 0.12, px);
  var blades = 0.5;
  var weight = 0.0;
  if (coarse > 0.0) {
    var wt = vec3<f32>(feGNoise(w * 0.16 + vec2<f32>(21.0), tex), feGNoise(w * 0.16 + vec2<f32>(43.0), tex), feGNoise(w * 0.16 + vec2<f32>(65.0), tex));
    wt = wt * wt * wt * wt;
    wt /= wt.x + wt.y + wt.z;
    let d1 = feGMat2(0.82, 0.57, -0.57, 0.82, w);
    let d2 = feGMat2(0.28, 0.96, -0.96, 0.28, w);
    let d3 = feGMat2(-0.6, 0.8, -0.8, -0.6, w);
    let big = dot(wt, vec3<f32>(feGNoise(d1 * vec2<f32>(1.6, 11.0), tex), feGNoise(d2 * vec2<f32>(1.6, 11.0) + vec2<f32>(3.0), tex), feGNoise(d3 * vec2<f32>(1.6, 11.0) + vec2<f32>(5.0), tex)));
    blades = mix(0.5, big, coarse);
    if (fine > 0.0) {
      let small = dot(wt, vec3<f32>(feGNoise(d1 * vec2<f32>(4.0, 30.0), tex), feGNoise(d2 * vec2<f32>(4.0, 30.0) + vec2<f32>(7.0), tex), feGNoise(d3 * vec2<f32>(4.0, 30.0) + vec2<f32>(13.0), tex)));
      blades = mix(blades, small * 0.65 + big * 0.35, fine);
    }
    weight = max(coarse * 0.6, fine);
  }
  let gust = select(0.0, smoothstep(0.55, 0.85, feGNoise(w * 0.07 - time * vec2<f32>(0.55, 0.22), tex)) * (1.0 - night), night < 0.99);
  let tips = mix(grass * 1.25, ${wSrgb(0.7, 0.78, 0.45)}, gust * 0.35 + 0.25);
  grass = mix(grass * 0.72, tips, mix(0.42, smoothstep(0.25, 0.8, blades), weight * (1.0 - bare * 0.7)));
  if (px < 0.3) {
    let cell = floor(w / 0.8);
    let h = feGHash(cell + vec2<f32>(71.0));
    if (h < weedy * 0.12 + 0.012) {
      let at = (cell + vec2<f32>(0.2) + vec2<f32>(feGHash(cell + vec2<f32>(3.0)), feGHash(cell + vec2<f32>(5.0))) * 0.6) * 0.8;
      let r = max(0.035, px * 0.45);
      let spot = 1.0 - smoothstep(r, r + px * 1.5, length(w - at));
      let k = fract(h * 97.0);
      let petal = select(select(${wSrgb(0.75, 0.6, 0.9)}, ${wSrgb(0.95, 0.8, 0.25)}, k < 0.8), ${wSrgb(0.95, 0.93, 0.85)}, k < 0.5);
      grass = mix(grass, petal, spot * (1.0 - smoothstep(0.15, 0.3, px)));
    }
  }
  return grass;
}
`, [wgslHash, wgslNoise, wgslFbm, wgslMat2]);

// ---- GLSL ES 3.00 prelude functions (passed via `includes` to `glslFn`) ----

const glslHash = makeGlslFn(`
float feGHash(vec2 p) {
  uvec2 q = uvec2(ivec2(p) + ivec2(1048576, 1048576));
  uint v = (q.x * 1597334677u) ^ (q.y * 3812015801u);
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return float((word >> 22u) ^ word) * (1.0 / 4294967296.0);
}
`);

const glslNoise = makeGlslFn(`
float feGNoise(vec2 p, sampler2D tex) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  int x0 = int(i.x) & 255;
  int y0 = int(i.y) & 255;
  int x1 = (x0 + 1) & 255;
  int y1 = (y0 + 1) & 255;
  float a = texelFetch(tex, ivec2(x0, y0), 0).r;
  float b = texelFetch(tex, ivec2(x1, y0), 0).r;
  float c = texelFetch(tex, ivec2(x0, y1), 0).r;
  float d = texelFetch(tex, ivec2(x1, y1), 0).r;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
`);

const glslFbm = makeGlslFn(`
float feGFbm(vec2 p, sampler2D tex) {
  return feGNoise(p, tex) * 0.6 + feGNoise(p * 2.13 + vec2(17.0), tex) * 0.28 + feGNoise(p * 4.37 + vec2(41.0), tex) * 0.12;
}
`, [glslNoise]);

const glslBand = makeGlslFn(`
float feGBand(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x);
}
`);

const glslLine = makeGlslFn(`
float feGLine(float x, float r, float w) {
  return 1.0 - smoothstep(r - w, r + w, abs(x));
}
`);

const glslMat2 = makeGlslFn(`
vec2 feGMat2(float a, float b, float c, float d, vec2 p) {
  return vec2(p.x * a + p.y * c, p.x * b + p.y * d);
}
`);

const glslFlyer = makeGlslFn(`
float feGFlyer(vec2 xz, vec4 f) {
  if (f.w <= 0.5) return 0.0;
  vec2 d = xz - f.xy;
  float sh = sin(f.z);
  float ch = cos(f.z);
  float along = d.x * sh + d.y * ch;
  float across = d.x * ch - d.y * sh;
  float ax = abs(across);
  float fuselage = (1.0 - smoothstep(0.9, 1.4, ax)) * (1.0 - smoothstep(11.0, 12.0, abs(along)));
  float wing = (1.0 - smoothstep(12.5, 13.5, ax)) * (1.0 - smoothstep(1.2, 1.8, abs(along - 1.0 + ax * 0.22)));
  float tail = (1.0 - smoothstep(4.0, 4.6, ax)) * (1.0 - smoothstep(0.6, 1.1, abs(along + 10.0 - ax * 0.15)));
  float trail = (1.0 - smoothstep(0.4 - along * 0.012, 0.9 - along * 0.012, ax))
    * (along <= -12.0 ? 1.0 : 0.0)
    * (1.0 - smoothstep(40.0, 260.0, -along))
    * 0.3
    * (f.w <= 1.5 ? 1.0 : 0.0);
  float plane = max(max(fuselage, wing), max(tail, trail));
  float body = length(vec2(across / 4.6, along / 17.0));
  float blimp = max(1.0 - smoothstep(0.92, 1.05, body), (1.0 - smoothstep(0.9, 1.2, ax)) * (1.0 - smoothstep(2.5, 3.0, abs(along))));
  return (f.w < 1.5 || f.w > 2.5) ? plane : blimp;
}
`);

const glslCloudShade = makeGlslFn(`
float feGCloudShade(vec2 xz, float night, float wetness, vec3 sunDir, vec4 cloudShape, vec4 cloudPlane, vec4 flyer, sampler2D tex) {
  float day = 1.0 - night;
  if (day < 0.02) return 1.0;
  vec2 ray = sunDir.xz / (max(0.0, sunDir.y) * 0.93 + 0.07);
  float col = feGFbm((xz + ray * cloudPlane.z + cloudPlane.xy) * cloudPlane.w, tex);
  float c = smoothstep(cloudShape.x, cloudShape.x + 0.135, col);
  float shade = 1.0 - 0.30 * c * day * (1.0 - wetness * 0.8);
  float fl = 1.0 - 0.46 * feGFlyer(xz, flyer) * day;
  return shade * fl;
}
`, [glslFbm, glslFlyer]);

export const GLSL_PRELUDE_FNS: N[] = [glslHash, glslNoise, glslFbm, glslBand, glslLine, glslMat2, glslFlyer, glslCloudShade];

export const glslIslandGrassFn = makeGlslFn(`
vec3 feGIslandGrass(vec2 w, float sand, float px, float night, float time, sampler2D tex) {
  float patchy = feGFbm(w * 0.045, tex);
  float hue = feGNoise(w * 0.021 + vec2(3.0), tex);
  vec3 lush = mix(${gSrgb(0.27, 0.53, 0.19)}, ${gSrgb(0.24, 0.5, 0.26)}, hue);
  vec3 grass = mix(lush, ${gSrgb(0.47, 0.6, 0.25)}, smoothstep(0.4, 0.78, patchy));
  float nearSand = 1.0 - smoothstep(2.0, 16.0, -sand);
  float dry = smoothstep(0.62, 0.8, feGFbm(w * 0.11 + vec2(31.0), tex) + nearSand * 0.25);
  grass = mix(grass, ${gSrgb(0.64, 0.6, 0.36)}, dry * 0.55);
  float tuft = feGNoise(w * 2.1 + vec2(5.0), tex) * 0.6 + feGNoise(w * 4.7 + vec2(9.0), tex) * 0.4;
  grass *= tuft * 0.3 + 0.8;
  float weedy = smoothstep(0.58, 0.72, feGFbm(w * 0.18 + vec2(13.0), tex));
  float clover = smoothstep(0.45, 0.6, feGNoise(w * 6.5 + vec2(2.0), tex)) * weedy;
  grass = mix(grass, ${gSrgb(0.17, 0.4, 0.2)}, clover * 0.6);
  float bare = smoothstep(0.55, 0.3, tuft + 0.45 - nearSand * 0.5 - dry * 0.2);
  if (bare > 0.001) {
    grass = mix(grass, ${gSrgb(0.7, 0.62, 0.45)} * (feGNoise(w * 9.0, tex) * 0.15 + 0.85), bare * 0.8);
  }
  float coarse = 1.0 - smoothstep(0.1, 0.3, px);
  float fine = 1.0 - smoothstep(0.035, 0.12, px);
  float blades = 0.5;
  float weight = 0.0;
  if (coarse > 0.0) {
    vec3 wt = vec3(feGNoise(w * 0.16 + vec2(21.0), tex), feGNoise(w * 0.16 + vec2(43.0), tex), feGNoise(w * 0.16 + vec2(65.0), tex));
    wt = wt * wt * wt * wt;
    wt /= wt.x + wt.y + wt.z;
    vec2 d1 = feGMat2(0.82, 0.57, -0.57, 0.82, w);
    vec2 d2 = feGMat2(0.28, 0.96, -0.96, 0.28, w);
    vec2 d3 = feGMat2(-0.6, 0.8, -0.8, -0.6, w);
    float big = dot(wt, vec3(feGNoise(d1 * vec2(1.6, 11.0), tex), feGNoise(d2 * vec2(1.6, 11.0) + vec2(3.0), tex), feGNoise(d3 * vec2(1.6, 11.0) + vec2(5.0), tex)));
    blades = mix(0.5, big, coarse);
    if (fine > 0.0) {
      float small = dot(wt, vec3(feGNoise(d1 * vec2(4.0, 30.0), tex), feGNoise(d2 * vec2(4.0, 30.0) + vec2(7.0), tex), feGNoise(d3 * vec2(4.0, 30.0) + vec2(13.0), tex)));
      blades = mix(blades, small * 0.65 + big * 0.35, fine);
    }
    weight = max(coarse * 0.6, fine);
  }
  float gust = night < 0.99 ? smoothstep(0.55, 0.85, feGNoise(w * 0.07 - time * vec2(0.55, 0.22), tex)) * (1.0 - night) : 0.0;
  vec3 tips = mix(grass * 1.25, ${gSrgb(0.7, 0.78, 0.45)}, gust * 0.35 + 0.25);
  grass = mix(grass * 0.72, tips, mix(0.42, smoothstep(0.25, 0.8, blades), weight * (1.0 - bare * 0.7)));
  if (px < 0.3) {
    vec2 cell = floor(w / 0.8);
    float h = feGHash(cell + vec2(71.0));
    if (h < weedy * 0.12 + 0.012) {
      vec2 at = (cell + vec2(0.2) + vec2(feGHash(cell + vec2(3.0)), feGHash(cell + vec2(5.0))) * 0.6) * 0.8;
      float r = max(0.035, px * 0.45);
      float spot = 1.0 - smoothstep(r, r + px * 1.5, length(w - at));
      float k = fract(h * 97.0);
      vec3 petal = k < 0.5 ? ${gSrgb(0.95, 0.93, 0.85)} : (k < 0.8 ? ${gSrgb(0.95, 0.8, 0.25)} : ${gSrgb(0.75, 0.6, 0.9)});
      grass = mix(grass, petal, spot * (1.0 - smoothstep(0.15, 0.3, px)));
    }
  }
  return grass;
}
`, [glslHash, glslNoise, glslFbm, glslMat2]);
