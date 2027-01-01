/**
 * The world's analytic night lighting on TSL — 1:1 port of Original Curbside's shared world shading
 * (`render/shaderLib.ts`: `worldUniforms`, `ubStreetLight` / `ubLampTerm`, `ubSirenWash`, `ubBlastFlash`, `ubNoise` /
 * `ubFbm` / `ubMist` / `ubMistColour`; `world/cityMesh.ts`' living windows).
 *
 * - `worldLight`: one set of uniforms shared by reference across every material (`night`, `late`, `mist`, `time`,
 *   lamp colour, sky tint, the light bars and blasts near the view, the lamp table), so the time of day updates them
 *   once per frame with no recompiles. Nothing here swaps a material or a texture mid-game.
 * - `addWorldLight(material)`: a `shaderfx` feature adding the street lamps' light (the map's `LampField` read from
 *   the `uLampGrid` float texture, 8 heads per 12 m cell), and optionally the police light bars' red / blue wash
 *   (`sirens`, 4 slots, ~20 m) and explosions' orange flash (`blasts`, 2 slots, ~30 m) to the material's emission:
 *   `emissive += albedo × (lamps + sirens + blasts)`. No lights, no draws.
 * - `addLivingWindows(material)`: per-window staggered night lights (each lit window has its own bedtime, `late`
 *   puts them out 20:00–04:00, some flicker like a TV).
 * - `addMorningMist(material, weight)`: the dawn mist (05:00–08:15) lying low in the streets.
 * - CPU side: `useLampField` (the table's texture), `setLampsOut` (knocked-down lamps, `uOutLamps`), `SirenSlots`
 *   (the nearest light bars), `BlastFlashes` (the flashes' slots and fade), `setPowerCut` (a district going dark block
 *   by block: lamps, windows, neon and traffic lights).
 */
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, float, floor, Fn, fract, getViewPosition, glslFn, If, inverseSqrt, length, Loop, Break, max, min, mix, normalWorld, normalWorldGeometry, positionWorld,
  screenUV, select, smoothstep, step, texture, uniform, uniformArray, uv, vec2, vec3, vec4, diffuseColor, sin, wgslFn,
} from 'three/tsl';
import { fx, fxHash, registry } from '../webgpu/core/shaderfx';
import type { HeadlightShadow } from './headlightShadow';
import { standingPosition } from './worldLift';
import { LAMP_FAR, LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, LAMP_HEIGHT, LAMP_REACH2, type LampField } from './lampField';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Light bars that wash the walls at once (original `vehicleBatch.ts` SIREN_SLOTS). */
export const SIREN_SLOTS = 4;
/** Analytic headlights that light walls, road, cars and people at once (`high`/`ultra`: 6, `medium`/`low`: 4, `phone`: 3). */
export const HEADLIGHT_SLOTS = 6;
/** Headlight beam reach (m): low beam cuts off smoothly around 46 m; high beam stretches to 64 m. */
export const HEADLIGHT_REACH_LOW = 46;
export const HEADLIGHT_REACH_HIGH = 64;
/** Half-spacing between a car's left and right lamps (m): two distinct near cones that merge with distance. */
export const HEADLIGHT_HALF_W = 0.68;
/** Blasts whose flash lights the walls at once (original `effects.ts` BLAST_SLOTS). */
export const BLAST_SLOTS = 2;
/** Lamp heads whose posts a car knocked down that the shaders put out at once (original `shaderLib.ts` OUT_LAMP_SLOTS). */
export const OUT_LAMP_SLOTS = 8;
/** The shared value-noise texture's side (original `shaderLib.ts` NOISE_SIZE). */
export const NOISE_SIZE = 256;

/** 256×256 tileable noise texture (one bilinear fetch replaces 4 PCG hashes): the original's bytes exactly. */
export function makeWorldNoiseTexture(): THREE.DataTexture {
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let state = (Math.imul(x + 1048576, 1597334677) ^ Math.imul(y + 1048576, 3812015801)) >>> 0;
      state = (Math.imul(state, 747796405) + 2891336453) >>> 0;
      const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
      data[y * NOISE_SIZE + x] = (((word >>> 22) ^ word) >>> 24) & 255;
    }
  }
  const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData.keepCpuData = true;
  return tex;
}

/** An empty 1×1 lamp table (every slot far away) until a map's field is in. */
function emptyLampGrid(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Float32Array(4).fill(LAMP_FAR), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData.keepCpuData = true;
  return tex;
}

/** Pre-allocated 16×16 power grid mask (`RGBAFormat, UnsignedByteType`, 1 KB) so `setPowerGrid` never swaps GPU texture objects. */
const DEFAULT_POWER_COLS = 16;
const DEFAULT_POWER_ROWS = 16;
function emptyPowerGrid(): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint8Array(DEFAULT_POWER_COLS * DEFAULT_POWER_ROWS * 4).fill(255),
    DEFAULT_POWER_COLS,
    DEFAULT_POWER_ROWS,
    THREE.RGBAFormat,
    THREE.UnsignedByteType,
  );
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.userData.keepCpuData = true;
  return tex;
}

const sirenValues = Array.from({ length: SIREN_SLOTS }, () => new THREE.Vector4());
const blastValues = Array.from({ length: BLAST_SLOTS }, () => new THREE.Vector4());
const outLampValues = Array.from({ length: OUT_LAMP_SLOTS / 2 }, () => new THREE.Vector4(LAMP_FAR, LAMP_FAR, LAMP_FAR, LAMP_FAR));
const headlightPosValues = Array.from({ length: HEADLIGHT_SLOTS }, () => new THREE.Vector4());
const headlightDirValues = Array.from({ length: HEADLIGHT_SLOTS }, () => new THREE.Vector4(0, -0.05, 1, 0));
const headlightExtValues = Array.from({ length: HEADLIGHT_SLOTS }, () => new THREE.Vector4(1, 0, 3, 0));
let powerGridCpu: Uint8Array | null = null;
let powerGridCols = 1;
let powerGridRows = 1;
let powerGridMinX = 0;
let powerGridMinZ = 0;
let powerGridCell = 46;

/**
 * The shared world uniforms (original `worldUniforms`). Set `.value`; `sirens` / `blasts` through `SirenSlots` /
 * `BlastFlashes` (or `sirenValues` / `blastValues`), the lamp table through `useLampField`.
 */
export const worldLight = {
  /** Seconds since start (the light bars' strobe, the mist's drift, TV flicker). */
  time: uniform(0),
  /** 0 by day, 1 at night. */
  night: uniform(0),
  /** How far into the night it is: 0 until 20:00, rising to 1 by 04:00, back to 0 at dawn (windows go out). */
  late: uniform(0),
  /** Morning mist, 0..1 (`morningMist`). */
  mist: uniform(0),
  /** Street lamp colour (linear). */
  lampColor: uniform(new THREE.Color('#ffb866')),
  /** Sky colour (linear), for the mist's tint. */
  skyTint: uniform(new THREE.Color('#bcd2ff')),
  /** Up to four police light bars near the view (x, z, strength 0..1, unused), washing walls and road. */
  sirens: uniformArray(sirenValues, 'vec4'),
  sirenValues,
  /** The last two explosions' flashes (x, z, strength fading from 1, unused), lighting walls and road. */
  blasts: uniformArray(blastValues, 'vec4'),
  blastValues,
  /** Lamp heads whose posts a car knocked down (x, z, x, z; `setLampsOut`): their light is out (`uOutLamps`). */
  outLamps: uniformArray(outLampValues, 'vec4'),
  outLampValues,
  /** How many of `outLamps`' heads are in use (0: every lamp lit, and the check is skipped): `uOutCount`. */
  outCount: uniform(0, 'int'),
  /** A power cut (`setPowerCut`): its middle (x, z) and how far it has spread, m; 0, and the lights are on. */
  powerCut: uniform(new THREE.Vector4(0, 0, 0, 0)),
  /** City-wide block-by-block power grid mask (0..1 per cell; 0.01..0.99 flickers). Skipped when `powerGridOn == 0`. */
  powerGridOn: uniform(0),
  powerGrid: texture(emptyPowerGrid()) as N,
  powerGridInfo: uniform(new THREE.Vector4(0, 0, 1, 1)),
  powerGridCell: uniform(46),
  /** Overall city light-pollution glow on the sky, horizon haze, and air (1 ordinary night, ~0.08 full blackout). */
  cityGlow: uniform(1),
  /** Analytic headlights (`HeadlightSlots`): pos(x,y,z,strength), dir(fx,fy,fz,mode 0=low/1=high), ext(rx,rz,mask 0..3,colorMix). */
  headlightPos: uniformArray(headlightPosValues, 'vec4'),
  headlightPosValues,
  headlightDir: uniformArray(headlightDirValues, 'vec4'),
  headlightDirValues,
  headlightExt: uniformArray(headlightExtValues, 'vec4'),
  headlightExtValues,
  /** How many headlight slots this tier evaluates (phone 3, low/medium 4, high/ultra 6). */
  headlightCount: uniform(HEADLIGHT_SLOTS, 'int'),
  /** 1 if any headlight slot has non-zero strength, 0 to skip the loop completely. */
  headlightActive: uniform(0),
  /** Global headlight boost (stronger in blackout: 1.0 normal, ~1.45 in pitch dark). */
  headlightGain: uniform(1),
  /** The map's lamp table (`LampField`): per cell, LAMP_FIELD_SLOTS heads as RGBA (x, z, x, z) texels. */
  lampGrid: texture(emptyLampGrid()) as N,
  /** The table's origin (x, z) and size in cells (cols, rows). */
  lampGridInfo: uniform(new THREE.Vector4(0, 0, 1, 1)),
  /** Shared tileable value-noise texture read by `worldNoise`. */
  noise: texture(makeWorldNoiseTexture()) as N,
};

/** Light the world from the map's lamp table (the shaders' texture). Call before the first frame. */
export function useLampField(field: LampField): THREE.DataTexture {
  const tex = new THREE.DataTexture(field.slots, field.cols * (LAMP_FIELD_SLOTS / 2), field.rows, THREE.RGBAFormat, THREE.FloatType);
  tex.userData.keepCpuData = true;
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const old = worldLight.lampGrid.value as THREE.DataTexture;
  worldLight.lampGrid.value = tex;
  worldLight.lampGridInfo.value.set(field.minX, field.minZ, field.cols, field.rows);
  if (old !== tex) old.dispose();
  return tex;
}

/**
 * Put out the lamps with these heads (x, z pairs, the first `n` of them, at most OUT_LAMP_SLOTS): their posts were
 * knocked down (original `setLampsOut`). A uniform, so nothing compiles.
 */
export function setLampsOut(heads: ArrayLike<number>, n: number): void {
  const count = Math.min(n, OUT_LAMP_SLOTS);
  for (let i = 0; i < OUT_LAMP_SLOTS; i++) {
    const v = outLampValues[i >> 1];
    const x = i < count ? heads[i * 2] : LAMP_FAR;
    const z = i < count ? heads[i * 2 + 1] : LAMP_FAR;
    if (i & 1) {
      v.z = x;
      v.w = z;
    } else {
      v.x = x;
      v.y = z;
    }
  }
  worldLight.outCount.value = count;
}

/** A power cut puts out squares of the town this wide, one after another, m. */
export const POWER_CELL = 46;
/** The last of the way to a square, m, over which its lights stutter. */
const POWER_FLICKER = 9;

/** The power is out as far as `radius` m round (x, z): grow it and the town goes dark block by block. 0: all lit. */
export function setPowerCut(x: number, z: number, radius: number): void {
  (worldLight.powerCut.value as THREE.Vector4).set(x, z, Math.max(0, radius), 0);
}

/** Is there power at (x, z)? What the shaders ask, for traffic signals, searchlights, and shop fronts. */
export function hasPower(x: number, z: number): boolean {
  const c = worldLight.powerCut.value as THREE.Vector4;
  if (c.z > 0) {
    const i = Math.floor(x / POWER_CELL), k = Math.floor(z / POWER_CELL);
    const h = i * 0.754877 + k * 0.56984;
    if (Math.hypot((i + 0.5) * POWER_CELL - c.x, (k + 0.5) * POWER_CELL - c.y) + (h - Math.floor(h)) * 30 <= c.z) return false;
  }
  if (powerGridCpu && worldLight.powerGridOn.value > 0) {
    const col = Math.floor((x - powerGridMinX) / powerGridCell);
    const row = Math.floor((z - powerGridMinZ) / powerGridCell);
    if (col >= 0 && row >= 0 && col < powerGridCols && row < powerGridRows) {
      return powerGridCpu[row * powerGridCols + col] >= 128;
    }
  }
  return true;
}

/**
 * Install or update the district power grid mask (`data`: `cols × rows` bytes, 0 = dark, 1..254 = flickering, 255 = on).
 * Reuses the existing GPU texture whenever dimensions match (zero pipeline recompiles or allocations in play).
 */
export function setPowerGrid(minX: number, minZ: number, cell: number, cols: number, rows: number, data: Uint8Array): void {
  powerGridMinX = minX;
  powerGridMinZ = minZ;
  powerGridCell = cell;
  powerGridCols = cols;
  powerGridRows = rows;
  powerGridCpu = data;
  worldLight.powerGridInfo.value.set(minX, minZ, cols, rows);
  worldLight.powerGridCell.value = cell;
  let tex = worldLight.powerGrid.value as THREE.DataTexture;
  const img = tex?.image as { width: number; height: number; data: Uint8Array } | undefined;
  if (tex && img && img.width === cols && img.height === rows && img.data.length === cols * rows * 4) {
    // Write straight into the pre-allocated RGBA buffer so cached WebGPU/WebGL2 bind groups always see updates immediately.
    const dst = img.data;
    for (let i = 0, n = cols * rows; i < n; i++) {
      const b = data[i];
      const o = i * 4;
      dst[o] = b;
      dst[o + 1] = b;
      dst[o + 2] = b;
      dst[o + 3] = 255;
    }
    tex.needsUpdate = true;
  } else {
    const rgba = new Uint8Array(cols * rows * 4);
    for (let i = 0, n = cols * rows; i < n; i++) {
      const b = data[i];
      const o = i * 4;
      rgba[o] = b;
      rgba[o + 1] = b;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    }
    const next = new THREE.DataTexture(rgba, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    next.userData.keepCpuData = true;
    next.minFilter = next.magFilter = THREE.NearestFilter;
    next.generateMipmaps = false;
    next.needsUpdate = true;
    worldLight.powerGrid.value = next;
    if (tex && tex !== next) tex.dispose();
  }
  worldLight.powerGridOn.value = 1;
}

/** Restore all blocks to full power and turn off the power-grid lookup. */
export function clearPowerGrid(): void {
  worldLight.powerGridOn.value = 0;
  if (powerGridCpu) powerGridCpu.fill(255);
  const tex = worldLight.powerGrid.value as THREE.DataTexture | undefined;
  const img = tex?.image as { data: Uint8Array } | undefined;
  if (tex && img?.data) {
    img.data.fill(255);
    tex.needsUpdate = true;
  }
  powerGridCpu = null;
}

/** Overall city glow on the sky, horizon haze, and ambient air (1 normal, ~0.08 full blackout). */
export function setCityGlow(glow: number): void {
  worldLight.cityGlow.value = Math.max(0, Math.min(1, glow));
}

// ---- Shared TSL / native WGSL+GLSL (original UB_COMMON / UB_STREET_LIGHT) ----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const wgsl = wgslFn as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const glsl = glslFn as any;

const FN_KEY: Record<string, number> = {
  powerAt: 1001,
  streetLight: 1002,
  sirenWash: 1003,
  blastFlash: 1004,
};

/**
 * A texture as an argument of a GLSL function. three answers every parameter whose type starts with "sampler" with
 * WebGPU's name for a sampler of its own (`…_sampler`), which GLSL has not: a `sampler2D` must get the uniform itself.
 */
class GlslTextureArgument extends THREE.Node {
  constructor(private readonly textureNode: N) {
    super('vec4');
  }
  override generate(builder: THREE.NodeBuilder): string {
    return this.textureNode.build(builder, 'property');
  }
}

/**
 * Picks the native WGSL or GLSL `FunctionNode` matching the active backend at build time. Emits a single
 * `FunctionNode` with zero nested TSL `StackNode`/`VarNode` expansion (saves ~16,000 `getDataFromNode` calls on
 * every lit material in Curbside).
 */
class DualWorldLightNode extends THREE.Node {
  private readonly fnKey: number;
  private readonly wFn: (...a: N[]) => N;
  private readonly gFn: (...a: N[]) => N;
  private readonly args: N[];
  constructor(name: keyof typeof FN_KEY, nodeType: string, wFn: (...a: N[]) => N, gFn: (...a: N[]) => N, args: N[]) {
    super(nodeType);
    this.fnKey = FN_KEY[name];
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
    if (isWgsl) return this.wFn(...this.args);
    return this.gFn(...this.args.map((arg) => (arg.isTextureNode ? new GlslTextureArgument(arg) : arg)));
  }
}

const INV_POWER_CELL = 1 / POWER_CELL;
const UB_LAMP_H = LAMP_HEIGHT - 0.25;
const INV_LAMP_CELL = 1 / LAMP_FIELD_CELL;
const LAMP_TEXELS = LAMP_FIELD_SLOTS / 2;

const wgslPowerAt = wgsl(`fn fePowerAt(xz:vec2<f32>,c:vec4<f32>,gO:f32,gT:texture_2d<f32>,gI:vec4<f32>,gC:f32,t:f32)->f32{var o=1.0;if(c.z>0.0){let k=floor(xz*${INV_POWER_CELL});let h=fract(k.x*0.754877+k.y*0.56984);let d=(k+vec2<f32>(0.5))*${POWER_CELL}.0-c.xy;let l=sqrt(dot(d,d))+h*30.0-c.z;let s=step(0.45,fract(sin(floor(t*11.0)+h*50.0)*43.7));o=select(select(1.0,s,l<${POWER_FLICKER}.0),0.0,l<=0.0);}if(gO>0.0){let k=floor((xz-gI.xy)/gC);if(k.x>=0.0&&k.y>=0.0&&k.x<gI.z&&k.y<gI.w){let g=textureLoad(gT,vec2<i32>(k),0).r;let h=fract(k.x*0.754877+k.y*0.56984);let s=step(1.0-g,fract(sin(floor(t*13.0)+h*67.0)*43.7));o*=select(select(s,0.0,g<0.01),1.0,g>0.99);}}return o;}`);

const glslPowerAt = glsl(`
float fePowerAt(vec2 xz, vec4 c, float gridOn, sampler2D grid, vec4 gridInfo, float gridCell, float time) {
  float on = 1.0;
  if (c.z > 0.0) {
    vec2 cell = floor(xz * ${INV_POWER_CELL});
    float h = fract(cell.x * 0.754877 + cell.y * 0.56984);
    vec2 to = (cell + vec2(0.5)) * ${POWER_CELL}.0 - c.xy;
    float left = sqrt(dot(to, to)) + h * 30.0 - c.z;
    float stutter = step(0.45, fract(sin(floor(time * 11.0) + h * 50.0) * 43.7));
    on = left <= 0.0 ? 0.0 : (left < ${POWER_FLICKER}.0 ? stutter : 1.0);
  }
  if (gridOn > 0.0) {
    vec2 gCell = floor((xz - gridInfo.xy) / gridCell);
    if (gCell.x >= 0.0 && gCell.y >= 0.0 && gCell.x < gridInfo.z && gCell.y < gridInfo.w) {
      float g = texelFetch(grid, ivec2(gCell), 0).r;
      float gh = fract(gCell.x * 0.754877 + gCell.y * 0.56984);
      float gstutter = step(1.0 - g, fract(sin(floor(time * 13.0) + gh * 67.0) * 43.7));
      on *= g > 0.99 ? 1.0 : (g < 0.01 ? 0.0 : gstutter);
    }
  }
  return on;
}
`);

/** 1 where there is power, 0 in a power cut, stuttering as it reaches a square (`hasPower`). */
export function powerAt(xz: N): N {
  return new DualWorldLightNode('powerAt', 'float', wgslPowerAt, glslPowerAt, [
    vec2(xz),
    worldLight.powerCut,
    worldLight.powerGridOn,
    worldLight.powerGrid,
    worldLight.powerGridInfo,
    worldLight.powerGridCell,
    worldLight.time,
  ]);
}

const powerCutMats = new WeakSet<THREE.Material>();
/** A material's own glow goes out with the power where it stands (lamp bulbs, neon). */
export function addPowerCut(material: THREE.NodeMaterial): void {
  powerCutMats.add(material);
  const existing = worldLightMasks.get(material);
  if (existing) {
    existing.z = 1;
    const set = fx(material);
    if (set.has('power-cut')) set.remove('power-cut');
    return;
  }
  const set = fx(material);
  if (!set.has('power-cut')) {
    set.add({ id: 'power-cut', shape: 'power-cut', slots: { emissive: (prev) => (prev as N).mul(powerAt(positionWorld.xz)) } });
  }
}

/** Smoothstepped tileable UV for `worldNoise` (laid-out function so every `ubNoise` call adds 3 nodes instead of 16). */
const worldNoiseUvFn = Fn(([p]: [N]) => {
  const i = floor(p);
  const f = fract(p).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return i.add(u).add(0.5).mul(1 / NOISE_SIZE);
}).setLayout({ name: 'feWorldNoiseUv', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] });

/** Smooth value noise, 0..1 (tileable 256×256 bilinear fetch with cubic smoothstep): `ubNoise`. */
export function worldNoise(p: N): N {
  return worldLight.noise.sample(worldNoiseUvFn(vec2(p))).level(0).r;
}

const wgslWorldNoise = wgsl(`fn feNoiseAt(p:vec2<f32>,n:texture_2d<f32>)->f32{let i=floor(p);let f=fract(p);let u=f*f*(3.0-2.0*f);let x0=i32(i.x)&255;let y0=i32(i.y)&255;let x1=(x0+1)&255;let y1=(y0+1)&255;let a=textureLoad(n,vec2<i32>(x0,y0),0).r;let b=textureLoad(n,vec2<i32>(x1,y0),0).r;let c=textureLoad(n,vec2<i32>(x0,y1),0).r;let d=textureLoad(n,vec2<i32>(x1,y1),0).r;return mix(mix(a,b,u.x),mix(c,d,u.x),u.y);}`);
const wgslWorldFbm = wgsl(`fn feWorldFbm(p:vec2<f32>,n:texture_2d<f32>)->f32{return feNoiseAt(p,n)*0.6+feNoiseAt(p*2.13+vec2<f32>(17.0),n)*0.28+feNoiseAt(p*4.37+vec2<f32>(41.0),n)*0.12;}`, [wgslWorldNoise]);

const glslWorldFbm = glsl(`
float feNoiseAt(vec2 p, sampler2D n) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  int x0 = int(i.x) & 255;
  int y0 = int(i.y) & 255;
  int x1 = (x0 + 1) & 255;
  int y1 = (y0 + 1) & 255;
  float a = texelFetch(n, ivec2(x0, y0), 0).r;
  float b = texelFetch(n, ivec2(x1, y0), 0).r;
  float c = texelFetch(n, ivec2(x0, y1), 0).r;
  float d = texelFetch(n, ivec2(x1, y1), 0).r;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float feWorldFbm(vec2 p, sampler2D n) {
  return feNoiseAt(p, n) * 0.6
    + feNoiseAt(p * 2.13 + vec2(17.0), n) * 0.28
    + feNoiseAt(p * 4.37 + vec2(41.0), n) * 0.12;
}
`);

/** `ubFbm`: three octaves of `worldNoise`. */
export function worldFbm(p: N): N {
  return new DualWorldLightNode('worldFbm', 'float', wgslWorldFbm, glslWorldFbm, [vec2(p), worldLight.noise]);
}

/**
 * Morning mist at a point y m up, where the district weight is `dw` (1 in the old town and the residential streets):
 * drifting patches of low haze, thickest on the ground and gone by 5 m. 0 outside the dawn hours (`ubMist`).
 */
export function worldMist(xz: N, y: N, dw: N): N {
  return Fn(() => {
    const out = float(0).toVar();
    If(worldLight.mist.greaterThanEqual(0.01), () => {
      const q = xz.mul(0.03).add(worldLight.time.mul(vec2(0.021, 0.008)));
      const n = smoothstep(0.35, 0.7, worldFbm(q));
      out.assign(min(worldLight.mist.mul(dw).mul(n.mul(0.85).add(0.15)), 1).mul(float(1).sub(smoothstep(0, 5, y))));
    });
    return out;
  })();
}

/** The mist's colour: pale, warmed by the dawn sky (`ubMistColour`). */
export function worldMistColour(): N {
  return mix(vec3(0.6, 0.62, 0.66), worldLight.skyTint, 0.22);
}

const wgslLampTerm = wgsl(`fn feLampTerm(wp:vec3<f32>,n:vec3<f32>,l:vec2<f32>)->f32{let L=vec3<f32>(l.x,${UB_LAMP_H},l.y)-wp;let d2=dot(L,L);let r=max(1.0-d2/${LAMP_REACH2}.0,0.0);return max(dot(n,L)*inverseSqrt(max(d2,1e-6)),0.0)*r*r*(34.0/(d2+7.0));}`);

const glslLampTerm = glsl(`
float feLampTerm(vec3 wp, vec3 n, vec2 lamp) {
  vec3 L = vec3(lamp.x, ${UB_LAMP_H}, lamp.y) - wp;
  float d2 = dot(L, L);
  float reach = max(1.0 - d2 / ${LAMP_REACH2}.0, 0.0);
  float ndl = max(dot(n, L) * inversesqrt(max(d2, 1e-6)), 0.0);
  return ndl * reach * reach * (34.0 / (d2 + 7.0));
}
`);

const wgslStreetLight = wgsl(`fn feStreetLight(wp:vec3<f32>,n:vec3<f32>,nt:f32,lc:vec3<f32>,lg:texture_2d<f32>,li:vec4<f32>,oc:i32,o0:vec4<f32>,o1:vec4<f32>,o2:vec4<f32>,o3:vec4<f32>,pC:vec4<f32>,gO:f32,pG:texture_2d<f32>,pI:vec4<f32>,pL:f32,t:f32)->vec3<f32>{var s=0.0;let a=(pC.z>0.0)||(gO>0.0);if(nt>=0.01){let c=floor((wp.xz-li.xy)*${INV_LAMP_CELL});if(c.x>=0.0&&c.y>=0.0&&c.x<li.z&&c.y<li.w){let ci=vec2<i32>(c);for(var i=0;i<${LAMP_TEXELS};i++){let h=textureLoad(lg,vec2<i32>(ci.x*${LAMP_TEXELS}+i,ci.y),0);if(h.x>9e4){break;}var k0=0.0;var k1=0.0;if(oc>0){for(var oi=0;oi<${OUT_LAMP_SLOTS / 2};oi++){if(oi*2>=oc){break;}var o=o0;if(oi==1){o=o1;}else if(oi==2){o=o2;}else if(oi==3){o=o3;}let a0=h.xy-o.xy;let b0=h.xy-o.zw;if(dot(a0,a0)<0.25||dot(b0,b0)<0.25){k0=1.0;}let a1=h.zw-o.xy;let b1=h.zw-o.zw;if(dot(a1,a1)<0.25||dot(b1,b1)<0.25){k1=1.0;}}}var p0=1.0;if(a){p0=fePowerAt(h.xy,pC,gO,pG,pI,pL,t);}s+=feLampTerm(wp,n,h.xy)*(1.0-k0)*p0;if(h.z<9e4){var p1=1.0;if(a){p1=fePowerAt(h.zw,pC,gO,pG,pI,pL,t);}s+=feLampTerm(wp,n,h.zw)*(1.0-k1)*p1;}}}}return lc*(s*nt);}`, [wgslPowerAt, wgslLampTerm]);

const glslStreetLight = glsl(`
vec3 feStreetLight(
  vec3 wp, vec3 n, float night, vec3 lampColor,
  sampler2D lampGrid, vec4 lampInfo,
  int outCount, vec4 out0, vec4 out1, vec4 out2, vec4 out3,
  vec4 pCut, float gridOn, sampler2D pGrid, vec4 pInfo, float pCell, float time
) {
  float sum = 0.0;
  bool anyOutage = (pCut.z > 0.0) || (gridOn > 0.0);
  if (night >= 0.01) {
    vec2 c = floor((wp.xz - lampInfo.xy) * ${INV_LAMP_CELL});
    if (c.x >= 0.0 && c.y >= 0.0 && c.x < lampInfo.z && c.y < lampInfo.w) {
      ivec2 ci = ivec2(c);
      for (int i = 0; i < ${LAMP_TEXELS}; i++) {
        vec4 h = texelFetch(lampGrid, ivec2(ci.x * ${LAMP_TEXELS} + i, ci.y), 0);
        if (h.x > 9.0e4) { break; }
        float k0 = 0.0;
        float k1 = 0.0;
        if (outCount > 0) {
          for (int oi = 0; oi < ${OUT_LAMP_SLOTS / 2}; oi++) {
            if (oi * 2 >= outCount) { break; }
            vec4 o = oi == 0 ? out0 : (oi == 1 ? out1 : (oi == 2 ? out2 : out3));
            vec2 a0 = h.xy - o.xy;
            vec2 b0 = h.xy - o.zw;
            if (dot(a0, a0) < 0.25 || dot(b0, b0) < 0.25) { k0 = 1.0; }
            vec2 a1 = h.zw - o.xy;
            vec2 b1 = h.zw - o.zw;
            if (dot(a1, a1) < 0.25 || dot(b1, b1) < 0.25) { k1 = 1.0; }
          }
        }
        float p0 = anyOutage ? fePowerAt(h.xy, pCut, gridOn, pGrid, pInfo, pCell, time) : 1.0;
        sum += feLampTerm(wp, n, h.xy) * (1.0 - k0) * p0;
        if (h.z < 9.0e4) {
          float p1 = anyOutage ? fePowerAt(h.zw, pCut, gridOn, pGrid, pInfo, pCell, time) : 1.0;
          sum += feLampTerm(wp, n, h.zw) * (1.0 - k1) * p1;
        }
      }
    }
  }
  return lampColor * (sum * night);
}
`, [glslPowerAt, glslLampTerm]);

/** Irradiance from nearby street lamps at world position wp with unit normal n (0 by day): `ubStreetLight`. */
export function streetLight(wpIn: N, nIn: N): N {
  return new DualWorldLightNode('streetLight', 'vec3', wgslStreetLight, glslStreetLight, [
    vec3(wpIn),
    vec3(nIn),
    worldLight.night,
    worldLight.lampColor,
    worldLight.lampGrid,
    worldLight.lampGridInfo,
    worldLight.outCount,
    worldLight.outLamps.element(0),
    worldLight.outLamps.element(1),
    worldLight.outLamps.element(2),
    worldLight.outLamps.element(3),
    worldLight.powerCut,
    worldLight.powerGridOn,
    worldLight.powerGrid,
    worldLight.powerGridInfo,
    worldLight.powerGridCell,
    worldLight.time,
  ]);
}

const wgslSirenWash = wgsl(`fn feSirenWash(wp:vec3<f32>,n:vec3<f32>,s0:vec4<f32>,s1:vec4<f32>,s2:vec4<f32>,s3:vec4<f32>,t:f32,nt:f32,m:f32)->vec3<f32>{if(m<=0.5||s0.z<=0.0){return vec3<f32>(0.0);}var sum=0.0;for(var i=0;i<${SIREN_SLOTS};i++){var s=s0;if(i==1){s=s1;}else if(i==2){s=s2;}else if(i==3){s=s3;}if(s.z>0.0){let L=vec3<f32>(s.x,1.8,s.y)-wp;let d2=dot(L,L);let r=max(1.0-d2/420.0,0.0);sum+=max(dot(n,L)*inverseSqrt(d2+1e-4),0.0)*r*r*s.z*(14.0/(d2+10.0));}}let p=fract(t*2.5);let h=fract(p*2.0);return select(vec3<f32>(1.0,0.07,0.05),vec3<f32>(0.12,0.28,1.0),p<0.5)*sum*(smoothstep(0.0,0.06,h)*(1.0-smoothstep(0.55,0.85,h)))*(nt*0.7+0.3);}`);

const glslSirenWash = glsl(`
vec3 feSirenWash(vec3 wp, vec3 n, vec4 s0, vec4 s1, vec4 s2, vec4 s3, float time, float night, float mask) {
  if (mask <= 0.5 || s0.z <= 0.0) { return vec3(0.0); }
  float sum = 0.0;
  for (int i = 0; i < ${SIREN_SLOTS}; i++) {
    vec4 s = i == 0 ? s0 : (i == 1 ? s1 : (i == 2 ? s2 : s3));
    if (s.z > 0.0) {
      vec3 L = vec3(s.x, 1.8, s.y) - wp;
      float d2 = dot(L, L);
      float ndl = max(dot(n, L) * inversesqrt(d2 + 1e-4), 0.0);
      float reach = max(1.0 - d2 / 420.0, 0.0);
      sum += ndl * reach * reach * s.z * (14.0 / (d2 + 10.0));
    }
  }
  float phase = fract(time * 2.5);
  float halfP = fract(phase * 2.0);
  float strobe = smoothstep(0.0, 0.06, halfP) * (1.0 - smoothstep(0.55, 0.85, halfP));
  vec3 col = phase < 0.5 ? vec3(0.12, 0.28, 1.0) : vec3(1.0, 0.07, 0.05);
  return col * sum * strobe * (night * 0.7 + 0.3);
}
`);

/**
 * Police light bars washing what's round them red and blue (`ubSirenWash`), on the cars' own strobe (blue the first
 * half of each 0.4 s, red the second), fading out over about 20 m; brighter at night.
 */
export function sirenWash(wpIn: N, nIn: N, mask: N = float(1)): N {
  return new DualWorldLightNode('sirenWash', 'vec3', wgslSirenWash, glslSirenWash, [
    vec3(wpIn),
    vec3(nIn),
    worldLight.sirens.element(0),
    worldLight.sirens.element(1),
    worldLight.sirens.element(2),
    worldLight.sirens.element(3),
    worldLight.time,
    worldLight.night,
    float(mask),
  ]);
}

const wgslBlastFlash = wgsl(`fn feBlastFlash(wp:vec3<f32>,n:vec3<f32>,b0:vec4<f32>,b1:vec4<f32>,m:f32)->vec3<f32>{var sum=0.0;if(m>0.5&&(b0.z>0.0||b1.z>0.0)){for(var i=0;i<${BLAST_SLOTS};i++){let b=select(b1,b0,i==0);if(b.z>0.0){let L=vec3<f32>(b.x,2.2,b.y)-wp;let d2=dot(L,L);sum+=max(dot(n,L)*inverseSqrt(d2+1e-4),0.0)*max(1.0-d2/900.0,0.0)*b.z*(40.0/(d2+12.0));}}}return vec3<f32>(1.0,0.62,0.3)*sum;}`);

const glslBlastFlash = glsl(`
vec3 feBlastFlash(vec3 wp, vec3 n, vec4 b0, vec4 b1, float mask) {
  float sum = 0.0;
  if (mask > 0.5 && (b0.z > 0.0 || b1.z > 0.0)) {
    for (int i = 0; i < ${BLAST_SLOTS}; i++) {
      vec4 b = i == 0 ? b0 : b1;
      if (b.z > 0.0) {
        vec3 L = vec3(b.x, 2.2, b.y) - wp;
        float d2 = dot(L, L);
        float ndl = max(dot(n, L) * inversesqrt(d2 + 1e-4), 0.0);
        float reach = max(1.0 - d2 / 900.0, 0.0);
        sum += ndl * reach * b.z * (40.0 / (d2 + 12.0));
      }
    }
  }
  return vec3(1.0, 0.62, 0.3) * sum;
}
`);

/** An explosion's flash on what's round it (`ubBlastFlash`): hot orange-white, out to about 30 m. */
export function blastFlash(wpIn: N, nIn: N, mask: N = float(1)): N {
  return new DualWorldLightNode('blastFlash', 'vec3', wgslBlastFlash, glslBlastFlash, [
    vec3(wpIn),
    vec3(nIn),
    worldLight.blasts.element(0),
    worldLight.blasts.element(1),
    float(mask),
  ]);
}

/**
 * Pure CPU mirror of `feHeadlightTerm` for unit tests and diagnostics: evaluates the irradiance of one car's dual
 * headlights at world point `(wx, wy, wz)` with unit normal `(nx, ny, nz)`.
 * `mask`: bit 0 = left lamp (`-halfW`), bit 1 = right lamp (`+halfW`). `mode`: `0` = low beam, `1` = high beam.
 */
export function evalHeadlightBeam(
  wx: number, wy: number, wz: number,
  nx: number, ny: number, nz: number,
  px: number, py: number, pz: number,
  fx: number, fy: number, fz: number,
  rx: number, rz: number,
  strength: number,
  mode = 0,
  mask = 3,
): number {
  if (strength <= 0 || mask <= 0) return 0;
  const high = mode > 0.5;
  const reach = high ? HEADLIGHT_REACH_HIGH : HEADLIGHT_REACH_LOW;
  const reach2 = reach * reach;
  // Low beam keeps a crisp horizontal cut-off just above lamp horizon (lighting the full 46 m road without drowning upper floors);
  // high beam opens higher and wider out to 64 m.
  const aimY = high ? 0.06 : 0.0;
  const cutHi = high ? 0.34 : 0.055;
  const cutLo = high ? 0.08 : -0.015;
  const cosOuter = high ? 0.50 : 0.58;
  const cosInner = high ? 0.86 : 0.88;
  const gain = high ? 30 : 18;
  // Derive lamp up perpendicular to fwd & right so upside-down/pitched cars still cut off in car frame!
  const ux = fy * rz;
  const uy = fz * rx - fx * rz;
  const uz = -fy * rx;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  const upx = ux / uLen, upy = uy / uLen, upz = uz / uLen;

  let total = 0;
  for (let side = 0; side < 2; side++) {
    if ((mask & (side === 0 ? 1 : 2)) === 0) continue;
    const s = side === 0 ? -HEADLIGHT_HALF_W : HEADLIGHT_HALF_W;
    const lx = px + rx * s;
    const lz = pz + rz * s;
    const dx = wx - lx;
    const dy = wy - py;
    const dz = wz - lz;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= reach2 || d2 < 0.04) continue;
    const invD = 1 / Math.sqrt(d2);
    const vx = dx * invD, vy = dy * invD, vz = dz * invD;
    const fwdDot = vx * fx + vy * fy + vz * fz;
    if (fwdDot <= cosOuter * 0.7) continue;
    const reachFade = Math.max(0, 1 - d2 / reach2);
    const cone = Math.max(0, Math.min(1, (fwdDot - cosOuter) / (cosInner - cosOuter)));
    const coneS = cone * cone * (3 - 2 * cone);
    // Lateral offset in car frame widens gently with distance, keeping crisp horizontal cut-off.
    const upProj = (vx * upx + vy * upy + vz * upz) - aimY;
    const cutT = Math.max(0, Math.min(1, (cutHi - upProj) / (cutHi - cutLo)));
    const cut = cutT * cutT * (3 - 2 * cutT);
    const ndl = Math.max(0, -(nx * vx + ny * vy + nz * vz)) * 0.85 + 0.15;
    const hotspot = 0.65 + 0.7 * Math.pow(Math.max(0, fwdDot), 6);
    total += (reachFade * reachFade * coneS * cut * ndl * hotspot * gain) / (d2 + 8);
  }
  return total * strength;
}

/** One car's dual headlights at wp with unit normal n (compact native WGSL/GLSL matching `evalHeadlightBeam`). */
const wgslHeadlightTerm = wgsl(`fn feHeadlightTerm(wp:vec3<f32>,n:vec3<f32>,p:vec4<f32>,d:vec4<f32>,ext:vec4<f32>)->f32{let hi=step(0.5,d.w);let r2=mix(${HEADLIGHT_REACH_LOW * HEADLIGHT_REACH_LOW}.0,${HEADLIGHT_REACH_HIGH * HEADLIGHT_REACH_HIGH}.0,hi);let aim=mix(0.0,0.06,hi);let cH=mix(0.055,0.34,hi);let cL=mix(-0.015,0.08,hi);let cO=mix(0.58,0.5,hi);let cI=mix(0.88,0.86,hi);let g=mix(18.0,30.0,hi);let f=d.xyz;let r=vec3<f32>(ext.x,0.0,ext.y);let uR=vec3<f32>(f.y*r.z,f.z*r.x-f.x*r.z,-f.y*r.x);let uV=uR*inverseSqrt(max(dot(uR,uR),1e-5));let m=ext.z;let m0=step(0.5,m-floor(m*0.5)*2.0);let m1=step(1.5,m);var sum=0.0;for(var s=0;s<2;s++){let on=select(m1,m0,s==0);if(on>0.5){let sg=select(${HEADLIGHT_HALF_W},-${HEADLIGHT_HALF_W},s==0);let D=wp-(p.xyz+r*sg);let d2=dot(D,D);if(d2<r2&&d2>0.04){let v=D*inverseSqrt(d2);let fd=dot(v,f);if(fd>cO*0.7){let rc=1.0-d2/r2;let fp=max(fd,0.0);let f2=fp*fp;sum+=rc*rc*smoothstep(cO,cI,fd)*smoothstep(cH,cL,dot(v,uV)-aim)*(max(dot(n,-v),0.0)*0.85+0.15)*(0.65+f2*f2*f2*0.7)*g/(d2+8.0);}}}}return sum*p.w;}`);
const glslHeadlightTerm = glsl(`float feHeadlightTerm(vec3 wp,vec3 n,vec4 p,vec4 d,vec4 ext){float hi=step(0.5,d.w);float r2=mix(${HEADLIGHT_REACH_LOW * HEADLIGHT_REACH_LOW}.0,${HEADLIGHT_REACH_HIGH * HEADLIGHT_REACH_HIGH}.0,hi);float aim=mix(0.0,0.06,hi);float cH=mix(0.055,0.34,hi);float cL=mix(-0.015,0.08,hi);float cO=mix(0.58,0.5,hi);float cI=mix(0.88,0.86,hi);float g=mix(18.0,30.0,hi);vec3 f=d.xyz;vec3 r=vec3(ext.x,0.0,ext.y);vec3 uR=vec3(f.y*r.z,f.z*r.x-f.x*r.z,-f.y*r.x);vec3 uV=uR*inversesqrt(max(dot(uR,uR),1e-5));float m=ext.z;float m0=step(0.5,m-floor(m*0.5)*2.0);float m1=step(1.5,m);float sum=0.0;for(int s=0;s<2;s++){float on=s==0?m0:m1;if(on>0.5){float sg=s==0?-${HEADLIGHT_HALF_W}:${HEADLIGHT_HALF_W};vec3 D=wp-(p.xyz+r*sg);float d2=dot(D,D);if(d2<r2&&d2>0.04){vec3 v=D*inversesqrt(d2);float fd=dot(v,f);if(fd>cO*0.7){float rc=1.0-d2/r2;float fp=max(fd,0.0);float f2=fp*fp;sum+=rc*rc*smoothstep(cO,cI,fd)*smoothstep(cH,cL,dot(v,uV)-aim)*(max(dot(n,-v),0.0)*0.85+0.15)*(0.65+f2*f2*f2*0.7)*g/(d2+8.0);}}}}return sum*p.w;}`);
const headlightLampFn = (wp: N, n: N, p: N, d: N, ext: N): N => new DualWorldLightNode('headlightTerm', 'float', wgslHeadlightTerm, glslHeadlightTerm, [vec3(wp), vec3(n), p, d, ext]);

/**
 * Where the headlights (`HeadlightSlots`) are worked out: `off`, nowhere (a game without them pays nothing); `surface`,
 * in every material the world lights; `deferred`, once for the whole picture, in `GamePipelineOptions.deferredLightNode`
 * ({@link deferredHeadlightsNode}), which needs a tier with the normals pre-pass.
 */
export type HeadlightMode = 'off' | 'surface' | 'deferred';
let headlights: HeadlightMode = 'off';

export function headlightMode(): HeadlightMode {
  return headlights;
}

/**
 * Set the mode before the materials are made. Changed later (another quality), every material the world lights gets
 * new code: compile them again behind a card, as for the quality change itself.
 */
export function setHeadlightMode(mode: HeadlightMode): void {
  if (mode === headlights) return;
  const rebuild = (mode === 'surface') !== (headlights === 'surface');
  headlights = mode;
  if (rebuild) for (const set of registry) if (set.has(WORLD_LIGHT_FEATURE)) set.refresh();
}

/** `open`: how much of slot 0's light gets there past what stands in its way (null: all of it). */
function headlightWashCore(wpIn: N, nIn: N, open: N | null = null): N {
  return Fn(() => {
    const wp = vec3(wpIn).toVar();
    const n = vec3(nIn).toVar();
    const col = vec3(0).toVar();
    If(worldLight.night.greaterThanEqual(0.01).and(worldLight.headlightCount.greaterThan(0)).and(worldLight.headlightActive.greaterThan(0)), () => {
      Loop(HEADLIGHT_SLOTS, ({ i }: { i: N }) => {
        If(i.greaterThanEqual(worldLight.headlightCount), () => {
          Break();
        });
        const p = (worldLight.headlightPos.element(i) as N).toVar();
        If(p.w.greaterThan(0.005), () => {
          const d = (worldLight.headlightDir.element(i) as N).toVar();
          const e = (worldLight.headlightExt.element(i) as N).toVar();
          const lamp = headlightLampFn(wp, n, p, d, e);
          const w = open ? lamp.mul(select(i.equal(0), open, float(1))) : lamp;
          const tint = mix(vec3(1.0, 0.91, 0.74), vec3(0.84, 0.93, 1.0), clamp(e.w, float(0), float(1)));
          col.addAssign(tint.mul(w));
        });
      });
    });
    return col.mul(worldLight.night).mul(worldLight.headlightGain);
  })();
}

/**
 * The headlights' light at wp with unit normal n, for a material's own `emissive += albedo × light` (`addWorldLight`
 * has it). Nothing, not even code, unless the mode is `surface`.
 */
export function headlightWash(wpIn: N, nIn: N): N {
  return headlights === 'surface' ? headlightWashCore(wpIn, nIn) : vec3(0);
}

function headlightWetStreakCore(wpIn: N, camPosIn: N): N {
  return Fn(() => {
    const wp = vec3(wpIn).toVar();
    const toEye = camPosIn.sub(wp).toVar();
    const eyeLen = max(length(toEye), float(0.01));
    const V = toEye.div(eyeLen).toVar();
    const col = vec3(0).toVar();
    If(worldLight.night.greaterThanEqual(0.01).and(worldLight.headlightCount.greaterThan(0)).and(worldLight.headlightActive.greaterThan(0)), () => {
      Loop(HEADLIGHT_SLOTS, ({ i }: { i: N }) => {
        If(i.greaterThanEqual(worldLight.headlightCount), () => {
          Break();
        });
        const p = (worldLight.headlightPos.element(i) as N).toVar();
        If(p.w.greaterThan(0.005), () => {
          const d = (worldLight.headlightDir.element(i) as N).toVar();
          const e = (worldLight.headlightExt.element(i) as N).toVar();
          const D = wp.sub(p.xyz).toVar();
          const d2 = dot(D, D).toVar();
          If(d2.lessThan(float(HEADLIGHT_REACH_HIGH * HEADLIGHT_REACH_HIGH)).and(d2.greaterThan(0.5)), () => {
            const L = D.negate().mul(inverseSqrt(d2)).toVar();
            const fwdDot = dot(L.negate(), d.xyz);
            const H = L.add(V);
            const hy = max(H.y.mul(inverseSqrt(max(dot(H, H), float(1e-4)))), float(0)).toVar();
            const hy2 = hy.mul(hy).toVar();
            const hy4 = hy2.mul(hy2).toVar();
            const hy8 = hy4.mul(hy4).toVar();
            const spec = hy8.mul(hy8).mul(hy8).mul(hy2);
            const stretch = smoothstep(float(0.65), float(0.95), fwdDot);
            const fade = max(float(1).sub(d2.div(float(HEADLIGHT_REACH_LOW * HEADLIGHT_REACH_LOW))), float(0));
            const tint = mix(vec3(1.0, 0.92, 0.78), vec3(0.86, 0.94, 1.0), clamp(e.w, float(0), float(1)));
            col.addAssign(tint.mul(spec.mul(stretch).mul(fade).mul(p.w).mul(float(0.24))));
          });
        });
      });
    });
    return col.mul(worldLight.night).mul(worldLight.headlightGain);
  })();
}

/** The headlights' streaks toward the eye on a wet road (`headlightWash`'s shine). */
export function headlightWetStreak(wpIn: N, camPosIn: N): N {
  return headlights === 'surface' ? headlightWetStreakCore(wpIn, camPosIn) : vec3(0);
}

/** What {@link deferredHeadlightsNode} takes besides the picture's depth and normals. */
export interface DeferredHeadlightOptions {
  /** How wet the ground is, 0 to 1: it shines toward the eye. Default dry. */
  wetness?: N;
  /** Shadows of what stands in slot 0's beams (the player's). */
  shadow?: HeadlightShadow | null;
}

/**
 * Every headlight in the picture at once (`HeadlightMode` `deferred`), for `GamePipelineOptions.deferredLightNode`:
 * `rgb` the light on what is there, `a` the wet ground's shine.
 */
export function deferredHeadlightsNode(depthTex: N, normalTex: N, uProjInv: N, uCamWorld: N, uCamPos: N, opts: DeferredHeadlightOptions = {}): N {
  return Fn(() => {
    const out = vec4(0, 0, 0, 0).toVar();
    const uv0 = screenUV.toVar();
    const d0 = depthTex.sample(uv0).r.toVar();
    const wp = uCamWorld.mul(vec4(getViewPosition(uv0, min(d0, float(0.9999)), uProjInv), 1.0)).xyz.toVar();
    // (Outside the branches: a shadow map may only be read where every pixel of the pass reads it.)
    const open = opts.shadow ? opts.shadow.at(wp).toVar() : null;
    If(d0.lessThan(0.9995).and(worldLight.night.greaterThanEqual(0.01)).and(worldLight.headlightActive.greaterThan(0)), () => {
      const nView = normalTex.sample(uv0).level(float(0)).rgb.toVar();
      const nLen2 = dot(nView, nView).toVar();
      If(nLen2.greaterThan(0.01), () => {
        const nW = uCamWorld.mul(vec4(nView.mul(inverseSqrt(nLen2)), 0.0)).xyz.toVar();
        const n = nW.mul(inverseSqrt(max(dot(nW, nW), float(1e-5)))).toVar();
        const beam = headlightWashCore(wp, n, open).toVar();
        const shine = smoothstep(float(0.75), float(0.96), n.y).mul(clamp(float(opts.wetness ?? 0), float(0), float(1)).mul(0.75).add(0.08)).toVar();
        const streak = float(0).toVar();
        If(shine.greaterThan(0.01), () => {
          streak.assign(dot(headlightWetStreakCore(wp, uCamPos).mul(shine), vec3(0.333)));
        });
        out.assign(vec4(beam, streak));
      });
    });
    return out;
  })();
}

export interface WorldLightOptions {
  /** The police light bars' wash (walls and road only in the original: default false). */
  sirens?: boolean;
  /** Explosions' flashes (walls and road only in the original: default false). */
  blasts?: boolean;
  /** Node: how much of the headlights' light the surface gives back, 0 to 1. Water keeps most of it. Default all. */
  headlightTake?: N;
}

/** The feature id `addWorldLight` adds (once per material). */
export const WORLD_LIGHT_FEATURE = 'world-light';

const worldLightMasks = new WeakMap<THREE.Material, THREE.Vector3>();
let sharedWorldLightMask: N = null;
function worldLightMaskUniform(): N {
  if (!sharedWorldLightMask) {
    const fallbackMask = new THREE.Vector3(0, 0, 0);
    sharedWorldLightMask = (uniform(new THREE.Vector3(0, 0, 0)) as N)
      .onReference(({ material }: { material: THREE.Material }) => material)
      .onObjectUpdate(({ material }: { material: THREE.Material }) => worldLightMasks.get(material) ?? fallbackMask);
  }
  return sharedWorldLightMask;
}

/**
 * Light `material` by the street lamps and car headlights (and optionally the light bars and blasts) at night:
 * `emissive += albedo × light`, as the original's `totalEmissiveRadiance += diffuseColor.rgb * ubStreetLight(...)`.
 * Add before the material first compiles. Idempotent.
 */
export function addWorldLight(material: THREE.NodeMaterial, opts: WorldLightOptions = {}): void {
  const set = fx(material);
  if (set.has(WORLD_LIGHT_FEATURE)) return;
  // Fold any prior standalone `power-cut` feature into `worldLightMask.z` so power-cut and plain materials share one pipeline.
  const hasPowerCut = powerCutMats.has(material) || set.has('power-cut');
  if (set.has('power-cut')) set.remove('power-cut');
  // Marked so a `material.clone()` (which keeps the composed nodes, and copies `userData`) isn't lit twice.
  material.userData.worldLight = true;
  worldLightMasks.set(material, new THREE.Vector3(opts.sirens ? 1 : 0, opts.blasts ? 1 : 0, hasPowerCut ? 1 : 0));
  set.add({
    id: WORLD_LIGHT_FEATURE,
    shape: () => (opts.headlightTake ? null : `${headlights === 'surface' ? 'headlights' : ''}`),
    slots: {
      emissive: (prev) => {
        const wp = standingPosition;
        const n = normalWorld;
        const mask = worldLightMaskUniform();
        const own = Fn(() => {
          const base = (prev as N).toVar();
          If(mask.z.greaterThan(0.5), () => {
            base.mulAssign(powerAt(positionWorld.xz));
          });
          return base;
        })();
        let light: N = streetLight(wp, n);
        if (headlights === 'surface') light = light.add(opts.headlightTake ? headlightWash(wp, n).mul(opts.headlightTake) : headlightWash(wp, n));
        light = light.add(sirenWash(wp, n, mask.x)).add(blastFlash(wp, n, mask.y));
        // The light first: it builds the shared normal, which must not come after `own`'s branch.
        return (diffuseColor as N).rgb.mul(light).add(own);
      },
    },
  });
}

/**
 * Living windows on a facade material whose `emissiveMap` holds a window per `cellsPerTile`² cell of its UV tile:
 * each window is lit by `night` on its own threshold and goes out on its own bedtime as `late` grows (original
 * `cityMesh.ts`: `lit = step(h, 0.1 + 0.32·uNight) · step(uLate·0.85, fract(h·57))`); 13 % are someone watching TV
 * (a cold flicker). The glow follows `night` (none by day). The per-window hash takes the face's plane and normal so
 * neighbouring buildings differ.
 */
export function addLivingWindows(material: THREE.NodeMaterial, cellsPerTile = 16): void {
  fx(material).add({
    id: 'living-windows',
    slots: {
      emissive: (prev) => {
        const cell = floor(uv().mul(cellsPerTile));
        const ng = normalWorldGeometry;
        // Quantize wall plane with a wide 4 m bucket + offset away from integer/half-integer lot coordinates
        // so interpolated `positionWorld` never chatters across a `floor()` boundary and stipples windows at night!
        const plane = floor(dot(positionWorld.xz, ng.xz).mul(0.25).add(0.37));
        const face = plane.mul(0.618).add(floor(ng.x.add(0.5)).mul(3.1)).add(floor(ng.z.add(0.5)).mul(7.7));
        const h = fxHash(vec2(cell.x.add(face.mul(17.0)), cell.y.add(face.mul(5.3)))).toVar();
        const lit = step(h, worldLight.night.mul(0.32).add(0.1)).mul(step(worldLight.late.mul(0.85), fract(h.mul(57))));
        const kind = fract(h.mul(91));
        const t = worldLight.time;
        const tv = sin(t.mul(9).add(h.mul(40))).mul(sin(t.mul(3.7).add(h.mul(11)))).mul(0.35).add(0.45)
          .add(step(0.92, fract(t.mul(0.7).add(h.mul(5)))).mul(0.2));
        const p = prev as N;
        const lum = dot(p, vec3(0.2126, 0.7152, 0.0722));
        const glow = select(kind.lessThan(0.13), vec3(0.45, 0.62, 1.0).mul(lum).mul(tv).mul(1.6), p);
        return glow.mul(lit).mul(worldLight.night).mul(powerAt(positionWorld.xz));
      },
    },
  });
}

const mistWeights = new WeakMap<THREE.Material, number>();
let sharedMistWeight: N = null;
function mistWeightUniform(): N {
  if (!sharedMistWeight) {
    sharedMistWeight = (uniform(1) as N)
      .onReference(({ material }: { material: THREE.Material }) => material)
      .onObjectUpdate(({ material }: { material: THREE.Material }) => mistWeights.get(material) ?? 1);
  }
  return sharedMistWeight;
}

/**
 * The dawn mist on a material (original `cityMesh.ts` buildings: albedo toward the mist colour by 0.42 × mist, plus
 * a faint glow), `weight` the district weight (1 in the old town and the residential streets, 0.2 elsewhere).
 */
export function addMorningMist(material: THREE.NodeMaterial, weight: number): void {
  mistWeights.set(material, weight);
  // Evaluate `worldMist` once per fragment (shared node) with a per-material uniform so districts share one build.
  const m = worldMist(positionWorld.xz, standingPosition.y, mistWeightUniform()).toVar();
  fx(material).add({
    id: 'morning-mist',
    shape: 'uniform',
    slots: {
      color: (prev) => vec4(mix((prev as N).rgb, worldMistColour(), m.mul(0.42)), (prev as N).a),
      emissive: (prev) => (prev as N).add(worldMistColour().mul(m).mul(0.06)),
    },
  });
}

// ---- CPU side ----

/**
 * The light bars nearest the view's middle, for the wash on walls and road (original `CarBatch.flush`): `begin`
 * with the view, `offer` every car with its light bar going, `end` to clear the slots left empty.
 */
export class SirenSlots {
  private readonly d2 = new Float64Array(SIREN_SLOTS);
  private vx = 0;
  private vz = 0;
  private reach2 = 0;

  begin(view: { minX: number; minZ: number; maxX: number; maxZ: number }): void {
    this.vx = (view.minX + view.maxX) / 2;
    this.vz = (view.minZ + view.maxZ) / 2;
    this.reach2 = ((view.maxX - view.minX) / 2 + 20) ** 2 + ((view.maxZ - view.minZ) / 2 + 20) ** 2;
    this.d2.fill(Infinity);
  }

  /** A car at (x, z) with its light bar going, washing at `strength` (the LOOK panel's `sirenWash`, 1). */
  offer(x: number, z: number, strength = 1): void {
    const d2 = (x - this.vx) ** 2 + (z - this.vz) ** 2;
    if (d2 >= this.reach2) return;
    // Keep the nearest SIREN_SLOTS: replace the farthest held.
    let worst = 0;
    for (let k = 1; k < SIREN_SLOTS; k++) if (this.d2[k] > this.d2[worst]) worst = k;
    if (d2 < this.d2[worst]) {
      this.d2[worst] = d2;
      sirenValues[worst].set(x, z, strength, 0);
    }
  }

  end(): void {
    for (let k = 0; k < SIREN_SLOTS; k++) if (this.d2[k] === Infinity) sirenValues[k].z = 0;
  }
}

/**
 * The explosions' flashes on the walls and road (original `Effects.explode` / `update`): a blast takes the dimmest
 * slot at `1 / max(1, recent booms)` (a chain settles on deep orange instead of summing to white); they fade in a
 * fifth of a second.
 */
export class BlastFlashes {
  private readonly x = new Float64Array(BLAST_SLOTS);
  private readonly z = new Float64Array(BLAST_SLOTS);
  private readonly k = new Float64Array(BLAST_SLOTS);
  /** Blasts in the last moments (decays 4 / s). */
  recentBooms = 0;

  flash(x: number, z: number): void {
    this.recentBooms += 1;
    const glow = 1 / Math.max(1, this.recentBooms);
    let slot = 0;
    for (let s = 1; s < BLAST_SLOTS; s++) if (this.k[s] < this.k[slot]) slot = s;
    this.x[slot] = x;
    this.z[slot] = z;
    this.k[slot] = Math.max(this.k[slot], glow);
  }

  step(dt: number): void {
    this.recentBooms = Math.max(0, this.recentBooms - dt * 4);
    for (let s = 0; s < BLAST_SLOTS; s++) {
      this.k[s] *= Math.exp(-dt / 0.2);
      if (this.k[s] < 0.01) this.k[s] = 0;
      blastValues[s].set(this.x[s], this.z[s], this.k[s], 0);
    }
  }

  strength(slot: number): number {
    return this.k[slot];
  }
}

export interface HeadlightOffer {
  key: object;
  x: number;
  y: number;
  z: number;
  /** Unit 3D forward vector (a flipped car shines where it points). */
  fx: number;
  fy: number;
  fz: number;
  /** Horizontal right vector xz for left/right lamp placement. */
  rx: number;
  rz: number;
  /** Target strength (0..1, before night & global gain). */
  strength: number;
  /** `0` low beam, `1` high beam. */
  mode?: number;
  /** Bitmask: bit 0 left lamp, bit 1 right lamp (`0..3`). Default `3`. */
  mask?: number;
  /** `0` warm halogen, `1` cool xenon/LED. Default `0`. */
  colorMix?: number;
  /** Priority car (always slot 0 — the player). */
  priority?: boolean;
}

interface HeadlightSlotState {
  key: object | null;
  weight: number;
  x: number; y: number; z: number;
  fx: number; fy: number; fz: number;
  rx: number; rz: number;
  strength: number;
  mode: number;
  mask: number;
  colorMix: number;
}

/** How fast a slot fades out of one car's hands and into the next one's, per second. */
const HANDOFF_RATE = 4.5;
/** Cars farther than this from the focus get no slot, m. */
const HEADLIGHT_FROM = 75;
/** A car that has a slot counts as this much nearer (of the squared distance), so two alike don't swap to and fro. */
const HOLDS = 0.6;

function takeOffer(st: HeadlightSlotState, o: HeadlightOffer): void {
  st.key = o.key;
  st.x = o.x; st.y = o.y; st.z = o.z;
  st.fx = o.fx; st.fy = o.fy; st.fz = o.fz;
  st.rx = o.rx; st.rz = o.rz;
  st.strength = o.strength;
  st.mode = o.mode ?? 0;
  st.mask = o.mask ?? 3;
  st.colorMix = o.colorMix ?? 0;
}

/**
 * Which cars' headlights light the world: the priority car's (slot 0, the player's) and the nearest others'. A slot
 * that changes hands fades out and in. Each frame: `begin`, `offer` every car with its lamps on, `end`. An offer is
 * read, not kept, so one object does for all of them. Nothing is allocated once it runs.
 */
export class HeadlightSlots {
  readonly slots: HeadlightSlotState[] = Array.from({ length: HEADLIGHT_SLOTS }, () => ({
    key: null, weight: 0, x: 0, y: 0, z: 0, fx: 0, fy: -0.05, fz: 1, rx: 1, rz: 0, strength: 0, mode: 0, mask: 3, colorMix: 0,
  }));
  /** This frame's offers: the first `offered` of a pool. */
  private readonly offers: Required<HeadlightOffer>[] = [];
  private offered = 0;
  /** Per offer: the slot it gets, or -1. */
  private readonly given: number[] = [];
  /** Per slot: its offer this frame, or -1. */
  private readonly want: number[] = new Array<number>(HEADLIGHT_SLOTS).fill(-1);
  private maxSlots = HEADLIGHT_SLOTS;
  private fx = 0; private fz = 0;

  /** How many cars at most (0 to {@link HEADLIGHT_SLOTS}): fewer on a phone. */
  setCap(cap: number): void {
    this.maxSlots = Math.max(0, Math.min(HEADLIGHT_SLOTS, cap | 0));
    worldLight.headlightCount.value = this.maxSlots;
  }

  begin(focusX: number, focusZ: number): void {
    this.fx = focusX;
    this.fz = focusZ;
    this.offered = 0;
  }

  offer(o: HeadlightOffer): void {
    const mask = o.mask ?? 3;
    if (o.strength <= 0.005 || mask === 0) return;
    const priority = o.priority === true;
    if (!priority && (o.x - this.fx) ** 2 + (o.z - this.fz) ** 2 >= HEADLIGHT_FROM * HEADLIGHT_FROM) return;
    const to = (this.offers[this.offered++] ??= {} as Required<HeadlightOffer>);
    to.key = o.key;
    to.x = o.x; to.y = o.y; to.z = o.z;
    to.fx = o.fx; to.fy = o.fy; to.fz = o.fz;
    to.rx = o.rx; to.rz = o.rz;
    to.strength = o.strength;
    to.mode = o.mode ?? 0;
    to.mask = mask;
    to.colorMix = o.colorMix ?? 0;
    to.priority = priority;
  }

  /** Hand the slots out and write them to the shaders. Returns how many shine. */
  end(dt: number): number {
    const { offers, given, want, slots, offered: n, maxSlots: cap } = this;
    const step = Math.min(1, Math.max(0, dt) * HANDOFF_RATE);
    want.fill(-1);
    for (let i = 0; i < n; i++) given[i] = -1;
    let free = cap;
    for (let i = 0; i < n && free === cap; i++) {
      if (!offers[i].priority || cap === 0) continue;
      want[0] = i;
      given[i] = 0;
      free--;
    }
    // The nearest of the rest, where they are already if they have a slot.
    for (; free > 0; free--) {
      let best = -1, near = Infinity, at = -1;
      for (let i = 0; i < n; i++) {
        if (given[i] >= 0) continue;
        const o = offers[i];
        let held = -1;
        for (let k = 0; k < cap; k++) if (slots[k].key === o.key && want[k] < 0) { held = k; break; }
        const d = ((o.x - this.fx) ** 2 + (o.z - this.fz) ** 2) * (held < 0 ? 1 : HOLDS);
        if (d < near) { near = d; best = i; at = held; }
      }
      if (best < 0) break;
      given[best] = at < 0 ? HEADLIGHT_SLOTS : at;
      if (at >= 0) want[at] = best;
    }
    // The newcomers take what is left over.
    for (let i = 0, s = 0; i < n; i++) {
      if (given[i] !== HEADLIGHT_SLOTS) continue;
      while (s < cap && want[s] >= 0) s++;
      want[s] = i;
      given[i] = s;
    }

    let active = 0;
    for (let s = 0; s < HEADLIGHT_SLOTS; s++) {
      const st = slots[s];
      const o = want[s] < 0 ? null : offers[want[s]];
      if (o && st.key === o.key) {
        takeOffer(st, o);
        st.weight = Math.min(1, st.weight + step);
      } else {
        // Out of the last one's hands first.
        st.weight = st.key === null ? 0 : Math.max(0, st.weight - step);
        if (st.weight === 0) {
          if (o) {
            takeOffer(st, o);
            st.weight = step;
          } else {
            st.key = null;
            st.strength = 0;
          }
        }
      }
      const eff = st.strength * st.weight;
      headlightPosValues[s].set(st.x, st.y, st.z, eff);
      headlightDirValues[s].set(st.fx, st.fy, st.fz, st.mode);
      headlightExtValues[s].set(st.rx, st.rz, st.mask, st.colorMix);
      if (eff > 0.005) active++;
    }
    worldLight.headlightActive.value = active > 0 ? 1 : 0;
    return active;
  }

  /** Every slot out at once. */
  clear(): void {
    for (let s = 0; s < HEADLIGHT_SLOTS; s++) {
      this.slots[s].key = null;
      this.slots[s].weight = 0;
      this.slots[s].strength = 0;
      headlightPosValues[s].set(0, 0, 0, 0);
    }
    worldLight.headlightActive.value = 0;
  }
}

/** Lit surface materials (`addWorldLightTo` takes these; unlit, sprite and point materials are left alone). */
function isLitNodeMaterial(m: THREE.Material): m is THREE.NodeMaterial {
  const t = m as THREE.Material & Record<string, boolean | undefined>;
  return !!t.isNodeMaterial && !!(t.isMeshStandardNodeMaterial || t.isMeshPhysicalNodeMaterial || t.isMeshLambertNodeMaterial || t.isMeshPhongNodeMaterial);
}

/**
 * `addWorldLight` on every lit node material under `root` that hasn't got it (a material's `userData.noWorldLight`
 * opts it out). Run before the materials first compile (or behind a loading screen): adding a feature rebuilds a
 * material's shader. Returns how many materials it added the light to.
 */
export function addWorldLightTo(root: THREE.Object3D, opts: WorldLightOptions = {}): number {
  let n = 0;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat || !(o as THREE.Mesh).isMesh) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (!isLitNodeMaterial(m) || m.userData.noWorldLight || m.userData.worldLight || fx(m).has(WORLD_LIGHT_FEATURE)) continue;
      addWorldLight(m, opts);
      n++;
    }
  });
  return n;
}

/** Sliced companion to {@link addWorldLightTo}, yielding between chunks of `budgetMs` for background map loads. */
export function* addWorldLightSteps(
  root: THREE.Object3D,
  opts: WorldLightOptions = {},
  budgetMs = 4,
): Generator<string, number> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  let n = 0;
  const stack: THREE.Object3D[] = [root];
  while (stack.length > 0) {
    const o = stack.pop()!;
    const children = o.children;
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (mat && (o as THREE.Mesh).isMesh) {
      for (const m of Array.isArray(mat) ? mat : [mat]) {
        if (!isLitNodeMaterial(m) || m.userData.noWorldLight || m.userData.worldLight || fx(m).has(WORLD_LIGHT_FEATURE)) continue;
        addWorldLight(m, opts);
        n++;
      }
    }
    if (stack.length > 0 && now() - since >= budgetMs) {
      yield 'world light on scene';
      since = now();
    }
  }
  return n;
}
