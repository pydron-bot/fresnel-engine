/**
 * Reacting ground (Job 78 — evolved from Render Lab's `mud.ts` deformation map).
 *
 * A world-snapped, toroidally wrapping deformation window (~60 m across) on the GPU holding:
 *   R = pressed depth (0..1)
 *   G = displaced rim / heaped ridge (0..1)
 *   B = disturbance / soil exposure / scorch (0..1)
 *   A = surface water film / receding wave wetness (0..1)
 *
 * Key design points:
 * - Zero swimming: every world position maps to the same wrapped texel `fract(world.xz / windowSize)` forever.
 *   As the camera moves, only the newly exposed 1–N texel strips are cleared (no full-map copy!).
 * - Zero quantization stall on `RGBA8`: fractional fade per ground kind accumulates on the CPU and triggers an
 *   exact integer `1/255` ping-pong decay pass only when needed — works identically on WebGPU, WebGL 2 & phones.
 * - One instanced draw call stamps ALL tracks for the frame (treaded tires with width/slip, left/right footprints,
 *   crates/bodies, blast craters, and boat keel drags).
 * - Five ground materials (sand, mud, snow, grass, gravel) with distinct sink depth, rim height, look & fade behavior.
 */
import * as THREE from 'three/webgpu';
import {
  abs, cameraViewMatrix, clamp, cos, float, Fn, fract, length, max, min, mix,
  normalize, positionGeometry, positionWorld, pow, select, sin, smoothstep,
  texture, uniform, varying, vec2, vec3, vec4, attribute,
} from 'three/tsl';
import { fx, fxHash, fxNoise } from '../core/shaderfx';
import { compileAhead } from '../core/compileAhead';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export type GroundKind = 'sand' | 'mud' | 'snow' | 'grass' | 'gravel';
export const GROUND_KINDS: readonly GroundKind[] = ['sand', 'mud', 'snow', 'grass', 'gravel'] as const;

export const GROUND_KIND_ID: Record<GroundKind, number> = {
  sand: 0,
  mud: 1,
  snow: 2,
  grass: 3,
  gravel: 4,
};

export interface GroundKindParams {
  /** Maximum pressed rut depth (metres). */
  depthMax: number;
  /** Maximum pushed-up rim ridge height (metres). */
  rimMax: number;
  /** Approximate seconds for a full-depth mark to fade completely (0 = no passive fade). */
  depthFadeSec: number;
  /** Approximate seconds for a heaped rim ridge to settle. */
  rimFadeSec: number;
  /** Approximate seconds for soil exposure / disturbance to fade. */
  exposeFadeSec: number;
  /** Approximate seconds for surface wetness film to dry/drain. */
  wetFadeSec: number;
}

export const DEFAULT_GROUND_PARAMS: Record<GroundKind, GroundKindParams> = {
  // Sand: medium sink, soft broad berms; smoothed mainly by lapping wave wash + slight dry slumping.
  sand:   { depthMax: 0.068, rimMax: 0.032, depthFadeSec: 180, rimFadeSec: 120, exposeFadeSec: 140, wetFadeSec: 12 },
  // Mud: deep crisp ruts, tall ridges; wetness dries relatively fast while ruts persist.
  mud:    { depthMax: 0.115, rimMax: 0.046, depthFadeSec: 110, rimFadeSec: 95,  exposeFadeSec: 90,  wetFadeSec: 20 },
  // Snow: deepest soft sink, puffy rims; passive fade driven live by `snowRate`.
  snow:   { depthMax: 0.145, rimMax: 0.056, depthFadeSec: 240, rimFadeSec: 180, exposeFadeSec: 180, wetFadeSec: 30 },
  // Grass: shallow compression, dark crushed soil revealed; springs back over ~22 s.
  grass:  { depthMax: 0.042, rimMax: 0.016, depthFadeSec: 22,  rimFadeSec: 14,  exposeFadeSec: 26,  wetFadeSec: 15 },
  // Gravel: shallow groove, gritty rims; lasts longest of all five.
  gravel: { depthMax: 0.034, rimMax: 0.024, depthFadeSec: 220, rimFadeSec: 190, exposeFadeSec: 200, wetFadeSec: 14 },
};

/**
 * Analytic stamp shape ids packed in `aMeta.x`:
 *  - `0` tire segment with tread ribs & slip smear
 *  - `1` boot / footprint (heel + sole + arch, left/right offset)
 *  - `2` rounded box / crate / body segment
 *  - `3` blast crater (radial bowl + jagged ejecta rim + scorch)
 *  - `4` boat hull keel drag (wide V-trough + twin berms)
 */
export type StampShape = 'tire' | 'foot' | 'body' | 'blast' | 'hull';
export const STAMP_SHAPE_ID: Record<StampShape, number> = {
  tire: 0,
  foot: 1,
  body: 2,
  blast: 3,
  hull: 4,
};

export interface GroundStamp {
  shape: StampShape;
  /** World segment start (or center for foot/blast). */
  ax: number;
  az: number;
  /** World segment end (or forward point for foot; ignored for blast). */
  bx: number;
  bz: number;
  /** Half-width (tire/hull/body/foot) or crater radius (blast), in metres. */
  width: number;
  /** Depth strength multiplier (0..1.5, clamped to 1 inside RT). Default 1. */
  depth?: number;
  /** Rim strength multiplier (0..1.5). Default 1. */
  rim?: number;
  /** Exposure / soil / scorch strength (0..1). Default 0.7. */
  expose?: number;
  /** Added surface wetness film (0..1). Default 0. */
  wet?: number;
  /** Shape phase: rolling distance (m) for tire tread, `-1`/`+1` side for foot, seed for blast. */
  phase?: number;
  /** Lateral slip factor (0..1) for tire widening/shearing or yaw offset. */
  slip?: number;
}

export interface ReactingGroundOptions {
  /** World-space width/height of the moving window in metres. Default 60. */
  windowSize?: number;
  /** Deformation map resolution per side. Default 1024 on high/ultra WebGPU, 512 on phone/WebGL 2. */
  resolution?: number;
  /** Subdivisions on the moving ground patch. Default 160 on high/ultra, 96 on phone/WebGL 2. */
  gridSegments?: number;
  /** Max stamp instances drawn in one batched pass per frame (includes wrap splits). Default 192. */
  maxStamps?: number;
  /** Base Y elevation of the flat ground surface. Default 0. */
  groundY?: number;
  /** Lane layout X bounds: 5 parallel bands centered on x = 0 (`[-30..30]`, 12 m each by default). */
  laneWidth?: number;
  /** Phone / coarse profile flag. */
  phone?: boolean;
  /** Optional custom world->kind function on CPU (matches built-in 5-lane strip by default). */
  kindAt?: (x: number, z: number) => GroundKind;
  /** Attach the standalone overlay mesh to `scene` (default true). Set false when terrain/road shaders sample the map directly (skips overlay geo, 256² noise & material completely!). */
  attachOverlay?: boolean;
  /** Use the lab's five 12 m world-x lanes for fade & loose-ground softness (default true). Set false for uniform per-town kind (`setUniformKind`). */
  fiveLane?: boolean;
  /** Initial uniform ground kind when `fiveLane` is false (default `'grass'`). */
  uniformKind?: GroundKind;
}

export interface ReactingGroundStats {
  resolution: number;
  windowSize: number;
  texelCm: number;
  gridSegments: number;
  stampsThisFrame: number;
  wrapSplitsThisFrame: number;
  scrollClearsThisFrame: number;
  decayPassRan: boolean;
  originX: number;
  originZ: number;
  activeRtIndex: number;
  /** Estimated VRAM bytes for the two RGBA8 deformation targets. */
  rtBytes: number;
}

export interface ReactingGround {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardNodeMaterial;
  readonly resolution: number;
  readonly windowSize: number;
  readonly activeTexture: THREE.Texture;
  readonly stats: ReactingGroundStats;
  /** Queue a single stamp (tire, foot, body, blast, or hull). */
  stamp(s: GroundStamp): void;
  /** Clear all deformation back to pristine flat ground. */
  clear(): void;
  /**
   * Update camera window origin, clear newly exposed strips, decay by per-ground rates,
   * wash the sand zone with the lapping wave front, and flush all queued stamps in 1 draw.
   */
  update(
    dt: number,
    focusX: number,
    focusZ: number,
    env: { wetness: number; snowRate: number; waveFrontZ: number; waveActive?: boolean },
  ): void;
  /** Read ground kind at `(x, z)` using the same layout as the shaders. */
  kindAt(x: number, z: number): GroundKind;
  /** Override per-kind parameters. */
  setKindParams(kind: GroundKind, patch: Partial<GroundKindParams>): void;
  /** Free GPU resources. Idempotent. */
  dispose(): void;
  /** Resize the ping-pong RGBA8 targets on a quality tier change (disposes old RTs, clears, zero shader recompile). */
  setResolution(nextResolution: number): void;
  /** Sample the single toroidal RGBA8 deformation texture directly inside external ground/road shaders (1 texture binding). */
  sampleDeform(worldXZ: N): { deform: N; fade: N; enabled: N };
  /** Toggle shader readout (`0` = off, `1` = on) with zero shader recompile. */
  setEnabled(on: boolean): void;
  /** Set uniform per-town ground kind (fade rates + stamp loose-ground softness) with zero shader recompile. */
  setUniformKind(kind: GroundKind): void;
  /** Compile the three offscreen passes (`clear`, `stamp`, `decay`) ahead of play via `compileAhead` so zero shaders build during play. */
  prepareSteps(renderer: THREE.WebGPURenderer): (() => void | Promise<void>)[];
  /** Convenience wrapper running all `prepareSteps` sequentially. */
  prepare(renderer: THREE.WebGPURenderer): Promise<void>;
  /** Skip RT clear/decay/stamp passes (used to isolate shader sample cost vs RT pass cost). */
  skipRtPasses: boolean;
}

/** Deterministic 5-lane layout across `x`: Sand | Mud | Snow | Grass | Gravel. */
export function defaultFiveLaneKind(x: number, _z: number, laneWidth = 12): GroundKind {
  const half = laneWidth * 2.5;
  const idx = Math.floor(((x + half) / laneWidth));
  const clamped = Math.max(0, Math.min(4, idx));
  return GROUND_KINDS[clamped];
}

/** Pure helper: compute toroidal UV `[0, 1)` for a world `(x, z)` point. */
export function worldToToroidalUv(wx: number, wz: number, windowSize: number): [number, number] {
  const u = ((wx / windowSize) % 1 + 1) % 1;
  const v = ((wz / windowSize) % 1 + 1) % 1;
  return [u, v];
}

/** Pure helper: compute wrapped texel clear intervals `[startFrac, endFrac]` along one axis when scrolling. */
export function computeScrollClearRanges(prevTexel: number, nextTexel: number, res: number): [number, number][] {
  const delta = nextTexel - prevTexel;
  if (delta === 0) return [];
  if (Math.abs(delta) >= res) return [[0, 1]];
  const start = delta > 0 ? prevTexel + res : nextTexel;
  const end = delta > 0 ? nextTexel + res : prevTexel;
  const sMod = ((start % res) + res) % res;
  const eMod = sMod + (end - start);
  if (eMod <= res) {
    return [[sMod / res, eMod / res]];
  }
  return [
    [sMod / res, 1],
    [0, (eMod - res) / res],
  ];
}

/** Pure helper: compute the 5-lane soft blend weights `vec4(wSand, wMud, wSnow, wGrass)` + `wGravel = 1 - sum` in TSL. */
function buildFiveLaneWeights(wx: N, laneWidth: number): { wSand: N; wMud: N; wSnow: N; wGrass: N; wGravel: N } {
  // Centers: -2W, -W, 0, +W, +2W; organic warp applied by caller (`buildLaneWeightsWarped`).
  const half = laneWidth * 0.5;
  const blend = 0.65;
  const edge = (x0: number) => smoothstep(float(x0 - blend), float(x0 + blend), wx);
  const e01 = edge(-laneWidth * 1.5);
  const e12 = edge(-half);
  const e23 = edge(half);
  const e34 = edge(laneWidth * 1.5);
  const wSand = float(1).sub(e01);
  const wMud = e01.mul(float(1).sub(e12));
  const wSnow = e12.mul(float(1).sub(e23));
  const wGrass = e23.mul(float(1).sub(e34));
  const wGravel = e34;
  return { wSand, wMud, wSnow, wGrass, wGravel };
}

/** Warp lane boundary slightly using cheap sin wave so borders look organic with zero noise cost. */
function buildLaneWeightsWarped(worldXZ: N, laneWidth: number): { wSand: N; wMud: N; wSnow: N; wGrass: N; wGravel: N } {
  const warp = sin(worldXZ.y.mul(0.24)).mul(0.28).add(sin(worldXZ.y.mul(0.57).add(1.3)).mul(0.11));
  return buildFiveLaneWeights(worldXZ.x.add(warp), laneWidth);
}

/** Build the reusable reacting-ground GPU system. */
export function buildReactingGround(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  opts: ReactingGroundOptions = {},
): ReactingGround {
  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  const isWebGPU = !!backend?.isWebGPUBackend;
  const phone = !!opts.phone;
  const windowSize = opts.windowSize ?? 60;
  let resolution = opts.resolution ?? (isWebGPU && !phone ? 1024 : 512);
  const gridSegments = opts.gridSegments ?? (isWebGPU && !phone ? 96 : 64);
  const maxStamps = opts.maxStamps ?? 192;
  const groundY = opts.groundY ?? 0;
  const laneWidth = opts.laneWidth ?? 12;
  const fiveLane = opts.fiveLane !== false;
  const wantOverlay = opts.attachOverlay !== false;
  let uniformKind: GroundKind = opts.uniformKind ?? 'grass';
  let texelWorld = windowSize / resolution;
  const meshStep = windowSize / gridSegments;
  const kindParams: Record<GroundKind, GroundKindParams> = {
    sand: { ...DEFAULT_GROUND_PARAMS.sand },
    mud: { ...DEFAULT_GROUND_PARAMS.mud },
    snow: { ...DEFAULT_GROUND_PARAMS.snow },
    grass: { ...DEFAULT_GROUND_PARAMS.grass },
    gravel: { ...DEFAULT_GROUND_PARAMS.gravel },
  };
  const kindFn = opts.kindAt ?? ((x, z) => defaultFiveLaneKind(x, z, laneWidth));

  // ---- Two RGBA8 ping-pong targets (supported on WebGPU, WebGL 2 & every phone without float-blend extensions)
  const makeRt = () => {
    const rt = new THREE.RenderTarget(resolution, resolution, {
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    });
    rt.texture.wrapS = THREE.RepeatWrapping;
    rt.texture.wrapT = THREE.RepeatWrapping;
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    return rt;
  };
  const rts: [THREE.RenderTarget, THREE.RenderTarget] = [makeRt(), makeRt()];
  let activeIdx = 0;

  // Seamless 256² RGBA noise texture ONLY when the standalone overlay mesh is built (saves 40–70 ms CPU + 256 KB on Curbside!).
  let noiseTex: THREE.DataTexture | null = null;
  if (wantOverlay) {
    const nSize = 256;
    const nData = new Uint8Array(nSize * nSize * 4);
    const hash2 = (x: number, y: number, seed: number) => {
      const h = Math.sin((x * 127.1 + y * 311.7 + seed * 74.7)) * 43758.5453123;
      return h - Math.floor(h);
    };
    const vNoise = (x: number, y: number, period: number, seed: number) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const ux = xf * xf * (3 - 2 * xf), uy = yf * yf * (3 - 2 * yf);
      const x0 = ((xi % period) + period) % period, x1 = (x0 + 1) % period;
      const y0 = ((yi % period) + period) % period, y1 = (y0 + 1) % period;
      const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed);
      const c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
      return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
    };
    for (let y = 0; y < nSize; y++) {
      for (let x = 0; x < nSize; x++) {
        const u = x / nSize, v = y / nSize;
        const macro = vNoise(u * 6, v * 6, 6, 1) * 0.6 + vNoise(u * 12, v * 12, 12, 2) * 0.4;
        const med = vNoise(u * 20, v * 20, 20, 3) * 0.55 + vNoise(u * 40, v * 40, 40, 4) * 0.45;
        const grit = hash2(x, y, 5) * 0.65 + vNoise(u * 64, v * 64, 64, 6) * 0.35;
        const sp = hash2(x, y, 9) > 0.992 ? 1.0 : 0.0;
        const o = (y * nSize + x) * 4;
        nData[o + 0] = Math.round(macro * 255);
        nData[o + 1] = Math.round(med * 255);
        nData[o + 2] = Math.round(grit * 255);
        nData[o + 3] = Math.round(sp * 255);
      }
    }
    noiseTex = new THREE.DataTexture(nData, nSize, nSize, THREE.RGBAFormat);
    noiseTex.wrapS = THREE.RepeatWrapping;
    noiseTex.wrapT = THREE.RepeatWrapping;
    noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
    noiseTex.magFilter = THREE.LinearFilter;
    noiseTex.generateMipmaps = true;
    noiseTex.needsUpdate = true;
  }

  // Tracked TextureNodes swapped between rts[0]/rts[1] without recompiling any pipeline.
  const deformNodes: { value: THREE.Texture }[] = [];
  const decaySrcNodes: { value: THREE.Texture }[] = [];
  // Materials are built again in play too (another quality level): a new sample starts on the map that is current. On
  // `rts[0]`, whichever was current, the fading pass could read the map it was writing.
  const sampleTracked = (list: { value: THREE.Texture }[], uvAt: N) => {
    const base = texture(rts[activeIdx].texture, uvAt);
    const lvl = base.level(float(0));
    list.push(base, lvl);
    return lvl;
  };
  const uWinSize = uniform(windowSize);
  const uOriginWorld = uniform(new THREE.Vector2(-windowSize * 0.5, -windowSize * 0.5));
  const uRgEnabled = uniform(1);
  const uWetness = uniform(0.28);
  const uWaveFrontZ = uniform(30); // beach surf washes where worldZ > waveFrontZ on sand lane
  const uWaveActive = uniform(1);
  const uLooseSoft = uniform(uniformKind === 'sand' || uniformKind === 'snow' ? 1 : 0);
  const uUniformWeights = uniform(new THREE.Vector4(
    uniformKind === 'sand' ? 1 : 0,
    uniformKind === 'mud' ? 1 : 0,
    uniformKind === 'snow' ? 1 : 0,
    uniformKind === 'grass' ? 1 : 0,
  ));
  const uUniformGravel = uniform(uniformKind === 'gravel' ? 1 : 0);

  // Per-kind quantized decay amounts (multiple of 1/255 fired only when CPU accumulator reaches >= 1/255)
  const uDecay0 = uniform(new THREE.Vector4()); // sand
  const uDecay1 = uniform(new THREE.Vector4()); // mud
  const uDecay2 = uniform(new THREE.Vector4()); // snow
  const uDecay3 = uniform(new THREE.Vector4()); // grass
  const uDecay4 = uniform(new THREE.Vector4()); // gravel

  // Ground vertical scale uniforms (allow tweaking live without recompile)
  const uDepths = uniform(new THREE.Vector4(
    kindParams.sand.depthMax, kindParams.mud.depthMax, kindParams.snow.depthMax, kindParams.grass.depthMax,
  ));
  const uDepthGravel = uniform(kindParams.gravel.depthMax);
  const uRims = uniform(new THREE.Vector4(
    kindParams.sand.rimMax, kindParams.mud.rimMax, kindParams.snow.rimMax, kindParams.grass.rimMax,
  ));
  const uRimGravel = uniform(kindParams.gravel.rimMax);

  // Both WebGPU and WebGL 2 sample render targets with v=0 at top (three's `_flipYUniform` flips WebGL RT reads).
  const uvToClip = (uvCoord: N) => vec4(uvCoord.x.mul(2).sub(1), float(1).sub(uvCoord.y.mul(2)), 0, 1);

  // ---- Pass A: Thin strip clearer for toroidal scroll (NoBlending, draws 1–4 tiny quads when camera scrolls)
  const clearGeo = new THREE.InstancedBufferGeometry();
  const basePlane = new THREE.PlaneGeometry(1, 1);
  clearGeo.index = basePlane.index;
  clearGeo.setAttribute('position', basePlane.getAttribute('position'));
  const clearRectArr = new Float32Array(8 * 4);
  const clearRectAttr = new THREE.InstancedBufferAttribute(clearRectArr, 4);
  clearRectAttr.setUsage(THREE.DynamicDrawUsage);
  clearGeo.setAttribute('aRect', clearRectAttr);
  basePlane.dispose();

  const clearMat = new THREE.NodeMaterial();
  const aRect = attribute('aRect', 'vec4');
  const clearUv = mix(aRect.xy, aRect.zw, positionGeometry.xy.add(0.5));
  clearMat.vertexNode = uvToClip(clearUv);
  clearMat.fragmentNode = vec4(0, 0, 0, 0);
  Object.assign(clearMat, { blending: THREE.NoBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const clearMesh = new THREE.Mesh(clearGeo, clearMat);
  clearGeo.instanceCount = 0;
  clearMesh.frustumCulled = false;
  const clearScene = new THREE.Scene();
  clearScene.add(clearMesh);

  // ---- Pass B: Batched instanced stamp pass (1 draw call for ALL tires, feet, bodies, blasts, hulls!)
  const stampGeo = new THREE.InstancedBufferGeometry();
  const stampPlane = new THREE.PlaneGeometry(1, 1);
  stampGeo.index = stampPlane.index;
  stampGeo.setAttribute('position', stampPlane.getAttribute('position'));
  const aBoxArr = new Float32Array(maxStamps * 4);      // wrapped UV box (minU, minV, maxU, maxV)
  const aEndAArr = new Float32Array(maxStamps * 4);     // unwrapped local segment (ax, az, bx, bz) in metres
  const aParamsArr = new Float32Array(maxStamps * 4);   // (width, depthMul, rimMul, expose)
  const aMetaArr = new Float32Array(maxStamps * 4);     // (shape, phaseOrSide, slip, wet)
  const aShiftArr = new Float32Array(maxStamps * 4);    // (wrapShiftX, wrapShiftZ, 0, 0) in metres

  const aBoxAttr = new THREE.InstancedBufferAttribute(aBoxArr, 4);
  const aEndAAttr = new THREE.InstancedBufferAttribute(aEndAArr, 4);
  const aParamsAttr = new THREE.InstancedBufferAttribute(aParamsArr, 4);
  const aMetaAttr = new THREE.InstancedBufferAttribute(aMetaArr, 4);
  const aShiftAttr = new THREE.InstancedBufferAttribute(aShiftArr, 4);
  const stampAttrs = [aBoxAttr, aEndAAttr, aParamsAttr, aMetaAttr, aShiftAttr];
  for (const attr of stampAttrs) attr.setUsage(THREE.DynamicDrawUsage);
  stampGeo.setAttribute('aBox', aBoxAttr);
  stampGeo.setAttribute('aEndA', aEndAAttr);
  stampGeo.setAttribute('aParams', aParamsAttr);
  stampGeo.setAttribute('aMeta', aMetaAttr);
  stampGeo.setAttribute('aShift', aShiftAttr);
  stampPlane.dispose();

  const aBox = attribute('aBox', 'vec4');
  const aEndA = attribute('aEndA', 'vec4');
  const aParams = attribute('aParams', 'vec4');
  const aMeta = attribute('aMeta', 'vec4');
  const aShift = attribute('aShift', 'vec4');

  const vStampUv = varying(mix(aBox.xy, aBox.zw, positionGeometry.xy.add(0.5)));
  const vEndA = varying(aEndA);
  const vParams = varying(aParams);
  const vMeta = varying(aMeta);
  const vShift = varying(aShift);

  const stampMat = new THREE.NodeMaterial();
  stampMat.vertexNode = uvToClip(vStampUv);
  stampMat.fragmentNode = Fn(() => {
    // Convert wrapped UV back into the stamp's local metric plane (with wrapShift compensating seam splits).
    const p = vStampUv.mul(uWinSize).add(vShift.xy);
    const a = vEndA.xy;
    const b = vEndA.zw;
    const w = max(vParams.x, 0.02);
    const depthMul = vParams.y;
    const rimMul = vParams.z;
    const exposeIn = vParams.w;
    const shape = vMeta.x;
    const phase = vMeta.y;
    const slip = clamp(vMeta.z, 0, 1);
    const wetIn = clamp(vMeta.w, 0, 1);

    const press = float(0).toVar('rgPress');
    const rim = float(0).toVar('rgRim');
    const expose = float(0).toVar('rgExpose');
    const wet = float(0).toVar('rgWet');

    // Distance to segment AB (reused across tire / body / hull)
    const ab = b.sub(a);
    const abLen2 = max(ab.dot(ab), 1e-6);
    const tSeg = clamp(p.sub(a).dot(ab).div(abLen2), 0, 1);
    const proj = a.add(ab.mul(tSeg));
    const dSeg = length(p.sub(proj));
    const segLen = max(abLen2.sqrt(), 1e-4);
    const dir = ab.div(segLen);
    const perp = vec2(dir.y.negate(), dir.x);
    const lateral = p.sub(proj).dot(perp);

    // 0: Staggered 4-rib multi-block off-road tire tread (less regular, softer in sand/snow, slip smears it!).
    const wTire = w.mul(float(1).add(slip.mul(0.36)));
    const tirePressBase = smoothstep(wTire.mul(1.06), wTire.mul(0.58), dSeg);
    const along = tSeg.mul(segLen).add(phase);
    const uLat = clamp(lateral.div(max(wTire, 0.04)), -1.1, 1.1); // [-1..1] across tread width
    const absLat = abs(uLat);
    // 3 longitudinal circumferential grooves dividing 2 center ribs + 2 outer shoulder block rows
    const gCenter = smoothstep(0.03, 0.11, absLat);
    const gOuter = smoothstep(0.03, 0.10, abs(absLat.sub(0.52)));
    const sideMask = select(uLat.lessThan(0), float(0.0), float(1.0));
    const isShoulder = smoothstep(0.46, 0.56, absLat);
    // Chevron angled lug phase: center ribs & outer shoulders stagger independently (no equal teeth!)
    const angBias = absLat.mul(0.095).add(sideMask.mul(0.042)).add(isShoulder.mul(0.058));
    const pitch = mix(float(0.165), float(0.135), isShoulder);
    const cellCoord = along.add(angBias).div(pitch);
    const cellId = cellCoord.floor();
    const cellF = cellCoord.fract();
    const rowJitter = fxHash(vec2(cellId, sideMask.mul(3.1).add(isShoulder.mul(7.3)))).sub(0.5).mul(0.14);
    const blockMask = smoothstep(0.10, 0.24, cellF.add(rowJitter)).mul(float(1).sub(smoothstep(0.76, 0.90, cellF.add(rowJitter))));
    // Per-block depth jitter so neighboring tread blocks never look stamped identically
    const blkHeight = float(0.84).add(fxHash(vec2(cellId.mul(1.3), uLat.mul(3.0).floor().add(4.7))).mul(0.16));
    const treadSharp = clamp(blockMask.mul(gCenter).mul(gOuter).mul(blkHeight).mul(0.62).add(0.38), 0.32, 1.0);
    // Softer slumped blocks in loose sand & powder snow; sharp lugged bite in mud/grass/gravel
    let looseSoft: N;
    if (fiveLane) {
      const fracOrigS = fract(uOriginWorld.div(uWinSize));
      const relUvS = fract(vStampUv.sub(fracOrigS));
      const worldApprox = uOriginWorld.add(relUvS.mul(uWinSize));
      const lwS = buildLaneWeightsWarped(worldApprox, laneWidth);
      looseSoft = clamp(lwS.wSand.add(lwS.wSnow), 0, 1);
    } else {
      looseSoft = uLooseSoft;
    }
    const treadSoft = mix(treadSharp, mix(float(0.72), treadSharp, 0.42), looseSoft);
    // High lateral slip smears tread blocks flat into a sheared rut with heavier side shoulder berms
    const tread = mix(treadSoft, float(0.95), smoothstep(0.08, 0.65, slip));
    const tireRim = smoothstep(wTire.mul(2.18), wTire.mul(1.22), dSeg)
      .mul(float(1).sub(smoothstep(wTire.mul(1.12), wTire.mul(0.86), dSeg)))
      .mul(float(0.84).add(slip.mul(0.48)));
    const isTire = smoothstep(0.5, 0.1, abs(shape));
    press.assign(mix(press, tirePressBase.mul(tread), isTire));
    rim.assign(mix(rim, tireRim, isTire));
    expose.assign(mix(expose, tirePressBase.mul(exposeIn), isTire));
    wet.assign(mix(wet, tirePressBase.mul(wetIn), isTire));

    // 1: Boot / footprint (heel + wide rounded forefoot + subtle arch + sole lugs, toe-out from left/right phase)
    const isFoot = smoothstep(0.5, 0.1, abs(shape.sub(1)));
    const fDir = normalize(mix(vec2(0, 1), b.sub(a), smoothstep(1e-4, 0.01, length(b.sub(a)))));
    const fRight = vec2(fDir.y, fDir.x.negate());
    const relF = p.sub(a);
    const fy = relF.dot(fDir);
    const sideSign = select(phase.lessThan(0), float(-1), float(1));
    const fxLat = relF.dot(fRight).mul(sideSign); // mirror inner arch for left (-1) vs right (+1)
    const soleD = length(vec2(fxLat.div(max(w, 0.04)), fy.sub(w.mul(1.18)).div(max(w.mul(1.15), 0.05))));
    const heelD = length(vec2(fxLat.div(max(w.mul(0.76), 0.03)), fy.add(w.mul(1.05)).div(max(w.mul(0.78), 0.03))));
    const archD = length(vec2(fxLat.add(w.mul(0.18)).div(max(w.mul(0.62), 0.03)), fy.mul(0.95).div(max(w.mul(0.9), 0.04))));
    const bootD = min(min(soleD, heelD), archD.add(0.16));
    const lugF = float(0.78).add(sin(fy.mul(95.0)).mul(0.22));
    const footPress = smoothstep(1.08, 0.56, bootD).mul(lugF);
    const footRim = smoothstep(1.88, 1.12, bootD).mul(float(1).sub(smoothstep(1.10, 0.84, bootD))).mul(1.05);
    press.assign(mix(press, footPress, isFoot));
    rim.assign(mix(rim, footRim, isFoot));
    expose.assign(mix(expose, footPress.mul(exposeIn), isFoot));
    wet.assign(mix(wet, footPress.mul(wetIn), isFoot));

    // 2: Box / crate drag / falling body segment (steep wall + chunky rim)
    const isBody = smoothstep(0.5, 0.1, abs(shape.sub(2)));
    const boxPress = smoothstep(w.mul(1.02), w.mul(0.76), dSeg);
    const boxRim = smoothstep(w.mul(2.1), w.mul(1.18), dSeg)
      .mul(float(1).sub(smoothstep(w.mul(1.08), w.mul(0.88), dSeg))).mul(1.05);
    press.assign(mix(press, boxPress, isBody));
    rim.assign(mix(rim, boxRim, isBody));
    expose.assign(mix(expose, boxPress.mul(exposeIn), isBody));
    wet.assign(mix(wet, boxPress.mul(wetIn), isBody));

    // 3: Blast crater (bowl + jagged ejecta ring + dark scorch expose)
    const isBlast = smoothstep(0.5, 0.1, abs(shape.sub(3)));
    const rb = length(p.sub(a)).div(max(w, 0.2));
    const jag = fxNoise(p.mul(2.3).add(vec2(phase, phase.mul(0.7)))).sub(0.5).mul(0.26);
    const rn = rb.add(jag);
    const blastPress = smoothstep(0.95, 0.25, rn);
    const blastRim = smoothstep(1.48, 0.98, rn).mul(float(1).sub(smoothstep(0.92, 0.65, rn))).mul(1.15);
    const blastScorch = smoothstep(1.38, 0.35, rn).mul(exposeIn);
    press.assign(mix(press, blastPress, isBlast));
    rim.assign(mix(rim, blastRim, isBlast));
    expose.assign(mix(expose, blastScorch, isBlast));
    wet.assign(mix(wet, float(0), isBlast));

    // 4: Boat hull keel drag (smooth V-trough + twin broad side berms)
    const isHull = smoothstep(0.5, 0.1, abs(shape.sub(4)));
    const hullPress = smoothstep(w.mul(1.05), w.mul(0.2), dSeg);
    const hullRim = smoothstep(w.mul(1.85), w.mul(1.12), dSeg)
      .mul(float(1).sub(smoothstep(w.mul(1.02), w.mul(0.72), dSeg))).mul(1.1);
    press.assign(mix(press, hullPress, isHull));
    rim.assign(mix(rim, hullRim, isHull));
    expose.assign(mix(expose, hullPress.mul(exposeIn), isHull));
    wet.assign(mix(wet, hullPress.mul(wetIn), isHull));

    return vec4(
      clamp(press.mul(depthMul), 0, 1),
      clamp(rim.mul(rimMul), 0, 1),
      clamp(expose, 0, 1),
      clamp(wet, 0, 1),
    );
  })();
  Object.assign(stampMat, {
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    depthTest: false,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stampMesh = new THREE.Mesh(stampGeo, stampMat);
  stampGeo.instanceCount = 0;
  stampMesh.frustumCulled = false;
  const stampScene = new THREE.Scene();
  stampScene.add(stampMesh);

  // ---- Pass C: Ping-pong decay & sand wave wash pass (NoBlending, reads inactive RT, writes active RT)
  const decayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const decayMat = new THREE.NodeMaterial();
  const vDecUv = varying(positionGeometry.xy.add(0.5));
  decayMat.vertexNode = uvToClip(vDecUv);
  decayMat.fragmentNode = Fn(() => {
    const prev = sampleTracked(decaySrcNodes, vDecUv).toVar();
    if (!fiveLane) {
      const decayVec = uDecay0.mul(uUniformWeights.x)
        .add(uDecay1.mul(uUniformWeights.y))
        .add(uDecay2.mul(uUniformWeights.z))
        .add(uDecay3.mul(uUniformWeights.w))
        .add(uDecay4.mul(uUniformGravel));
      return max(prev.sub(decayVec), vec4(0, 0, 0, 0));
    }
    // Reconstruct exact world XZ from toroidal UV + snapped window origin.
    const fracOrig = fract(uOriginWorld.div(uWinSize));
    const relUv = fract(vDecUv.sub(fracOrig));
    const worldXZ = uOriginWorld.add(relUv.mul(uWinSize));
    const lw = buildLaneWeightsWarped(worldXZ, laneWidth);

    const decayVec = uDecay0.mul(lw.wSand)
      .add(uDecay1.mul(lw.wMud))
      .add(uDecay2.mul(lw.wSnow))
      .add(uDecay3.mul(lw.wGrass))
      .add(uDecay4.mul(lw.wGravel));
    const outC = max(prev.sub(decayVec), vec4(0, 0, 0, 0)).toVar('rgDecay');

    // Lapping wave wash on the Sand lane: smooths tracks where `worldZ > waveFrontZ` and raises receding wetness `A`.
    const waveEdgeNoise = sin(worldXZ.x.mul(0.75)).mul(0.38).add(sin(worldXZ.x.mul(1.9).add(2.1)).mul(0.18));
    const waveMask = smoothstep(uWaveFrontZ.sub(0.5), uWaveFrontZ.add(0.45), worldXZ.y.add(waveEdgeNoise))
      .mul(lw.wSand).mul(uWaveActive);
    outC.x.assign(mix(outC.x, float(0), waveMask.mul(0.32)));
    outC.y.assign(mix(outC.y, float(0), waveMask.mul(0.38)));
    outC.z.assign(mix(outC.z, float(0), waveMask.mul(0.28)));
    outC.w.assign(max(outC.w, waveMask.mul(0.92)));
    return outC;
  })();
  Object.assign(decayMat, { blending: THREE.NoBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const decayQuad = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), decayMat);
  decayQuad.frustumCulled = false;
  const decayScene = new THREE.Scene();
  decayScene.add(decayQuad);

  // ---- Moving snapped deformable ground surface (ONLY built when attachOverlay !== false)
  let geo: THREE.PlaneGeometry | null = null;
  let material: THREE.MeshStandardNodeMaterial | null = null;
  const uMeshSnap = uniform(new THREE.Vector2(0, 0));
  let mesh: THREE.Mesh;

  if (wantOverlay && noiseTex) {
    geo = new THREE.PlaneGeometry(windowSize, windowSize, gridSegments, gridSegments);
    geo.rotateX(-Math.PI / 2);
    material = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.9 });
    material.name = 'reactingGround';

    const sampleDeformOverlay = (uvAt: N) => sampleTracked(deformNodes, uvAt);
    const evalDepthRim = (worldXZ: N) => {
      const lw = buildLaneWeightsWarped(worldXZ, laneWidth);
      const dMax = uDepths.x.mul(lw.wSand).add(uDepths.y.mul(lw.wMud)).add(uDepths.z.mul(lw.wSnow)).add(uDepths.w.mul(lw.wGrass)).add(uDepthGravel.mul(lw.wGravel));
      const rMax = uRims.x.mul(lw.wSand).add(uRims.y.mul(lw.wMud)).add(uRims.z.mul(lw.wSnow)).add(uRims.w.mul(lw.wGrass)).add(uRimGravel.mul(lw.wGravel));
      return { lw, dMax, rMax };
    };
    const edgeFadeAt = (worldXZ: N) => {
      const center = uOriginWorld.add(uWinSize.mul(0.5));
      const dist = max(abs(worldXZ.x.sub(center.x)), abs(worldXZ.y.sub(center.y)));
      return smoothstep(uWinSize.mul(0.5), uWinSize.mul(0.5).sub(4.5), dist);
    };
    const heightAtNode = (worldXZ: N): N => {
      const d = sampleDeformOverlay(fract(worldXZ.div(uWinSize)));
      const { dMax, rMax } = evalDepthRim(worldXZ);
      const fade = edgeFadeAt(worldXZ);
      return d.r.mul(dMax.negate()).add(d.g.mul(rMax).mul(float(1).sub(d.r.mul(0.88)))).mul(fade).mul(0.62);
    };

    const fragWxz = positionWorld.xz;
    const fragDeform = sampleDeformOverlay(fract(fragWxz.div(uWinSize)));
    const fragNoise = texture(noiseTex, fragWxz.mul(0.11));
    const fragFade = edgeFadeAt(fragWxz);
    const fragLw = buildLaneWeightsWarped(fragWxz, laneWidth);

    fx(material).add({
      id: 'reactingGround',
      slots: {
        position: (p) => {
          const worldXZ = vec2(p.x.add(uMeshSnap.x), p.z.add(uMeshSnap.y));
          return p.add(vec3(0, heightAtNode(worldXZ), 0));
        },
        color: () => Fn(() => {
          const d = fragDeform;
          const fade = fragFade;
          const press = d.r.mul(fade);
          const rim = d.g.mul(fade);
          const expose = d.b.mul(fade);
          const waveWet = d.a.mul(fade);
          const lw = fragLw;

          const n1 = fragNoise.r;
          const n2 = fragNoise.g;
          const grit = fragNoise.b;
          const sparkle = fragNoise.a.mul(float(1).sub(press)).mul(0.35);
          const nFine = n1.mul(0.58).add(n2.mul(0.42));
          const wetAll = clamp(uWetness.mul(1.05).add(waveWet.mul(0.95)), 0, 1);

          const sandBase = mix(vec3(0.66, 0.54, 0.37), vec3(0.79, 0.68, 0.49), nFine);
          const sandCol = sandBase.mul(float(1).sub(press.mul(0.28)).sub(waveWet.mul(0.38)).sub(uWetness.mul(0.14))).add(vec3(0.035, 0.03, 0.02).mul(rim));

          const mudBase = mix(vec3(0.14, 0.088, 0.045), vec3(0.25, 0.165, 0.088), nFine);
          const mudPool = smoothstep(0.38, 0.72, press).mul(smoothstep(0.15, 0.52, wetAll));
          const mudDark = mudBase.mul(float(1).sub(wetAll.mul(0.32)).sub(press.mul(0.28)).sub(expose.mul(0.16)));
          const mudCol = mix(mudDark, vec3(0.028, 0.034, 0.044), mudPool.mul(0.86));

          const snowBase = mix(vec3(0.70, 0.76, 0.85), vec3(0.83, 0.88, 0.94), nFine);
          const snowTrackTint = mix(snowBase, vec3(0.30, 0.44, 0.64), clamp(press.mul(0.95), 0, 0.88));
          const snowCol = snowTrackTint.add(vec3(0.16, 0.18, 0.22).mul(sparkle));

          const grassBase = mix(vec3(0.11, 0.23, 0.055), vec3(0.24, 0.35, 0.095), nFine);
          const crushedSoil = mix(vec3(0.16, 0.11, 0.06), vec3(0.22, 0.16, 0.09), grit);
          const grassCol = mix(grassBase, crushedSoil, clamp(press.mul(0.96).add(expose.mul(0.42)), 0, 0.90))
            .mul(float(1).sub(wetAll.mul(0.16)));

          const gravBase = mix(vec3(0.26, 0.24, 0.21), vec3(0.46, 0.43, 0.38), grit.mul(0.55).add(n2.mul(0.45)));
          const gravCol = gravBase.mul(float(1).sub(press.mul(0.26)).sub(expose.mul(0.16)).sub(wetAll.mul(0.22)))
            .add(vec3(0.04, 0.036, 0.032).mul(rim));

          const scorchMask = smoothstep(0.76, 0.96, expose).mul(0.74);
          const col = sandCol.mul(lw.wSand)
            .add(mudCol.mul(lw.wMud))
            .add(snowCol.mul(lw.wSnow))
            .add(grassCol.mul(lw.wGrass))
            .add(gravCol.mul(lw.wGravel))
            .mul(float(1).sub(scorchMask));
          return vec4(col, 1);
        })(),
        roughness: () => Fn(() => {
          const press = fragDeform.r.mul(fragFade);
          const waveWet = fragDeform.a.mul(fragFade);
          const lw = fragLw;
          const wetAll = clamp(uWetness.mul(1.05).add(waveWet.mul(0.95)), 0, 1);
          const mudPool = smoothstep(0.38, 0.72, press).mul(smoothstep(0.15, 0.52, wetAll));

          const rSand = mix(float(0.86), float(0.20), clamp(waveWet.mul(0.92).add(uWetness.mul(0.18)), 0, 1));
          const rMud = mix(float(0.88).sub(wetAll.mul(0.28)), float(0.05), mudPool);
          const rSnow = mix(float(0.76), float(0.46), press);
          const rGrass = float(0.88).sub(wetAll.mul(0.20));
          const rGravel = float(0.90).sub(wetAll.mul(0.24));
          return rSand.mul(lw.wSand)
            .add(rMud.mul(lw.wMud))
            .add(rSnow.mul(lw.wSnow))
            .add(rGrass.mul(lw.wGrass))
            .add(rGravel.mul(lw.wGravel)) as N;
        })() as N,
        normal: () => Fn(() => {
          const wxz = fragWxz;
          const tx = (1.5 / resolution) * windowSize;
          const lw = fragLw;
          const dMax = uDepths.x.mul(lw.wSand).add(uDepths.y.mul(lw.wMud)).add(uDepths.z.mul(lw.wSnow)).add(uDepths.w.mul(lw.wGrass)).add(uDepthGravel.mul(lw.wGravel));
          const rMax = uRims.x.mul(lw.wSand).add(uRims.y.mul(lw.wMud)).add(uRims.z.mul(lw.wSnow)).add(uRims.w.mul(lw.wGrass)).add(uRimGravel.mul(lw.wGravel));
          const fade = fragFade;
          const d0 = fragDeform;
          const dx = sampleDeformOverlay(fract(wxz.add(vec2(tx, 0)).div(uWinSize)));
          const dz = sampleDeformOverlay(fract(wxz.add(vec2(0, tx)).div(uWinSize)));
          const evalLocalH = (d: N): N => d.r.mul(dMax.negate()).add(d.g.mul(rMax).mul(float(1).sub(d.r.mul(0.88)))).mul(fade);
          const h0 = evalLocalH(d0);
          const hx = evalLocalH(dx).sub(h0);
          const hz = evalLocalH(dz).sub(h0);
          const wetAll = clamp(uWetness.mul(1.05).add(d0.a.mul(0.95)), 0, 1);
          const mudPool = smoothstep(0.38, 0.72, d0.r).mul(smoothstep(0.15, 0.52, wetAll)).mul(lw.wMud);
          const gritAmp = float(0.05).mul(lw.wSand).add(float(0.07).mul(lw.wMud)).add(float(0.025).mul(lw.wSnow)).add(float(0.09).mul(lw.wGrass)).add(float(0.14).mul(lw.wGravel));
          const gx = fragNoise.g.sub(0.5).mul(gritAmp).mul(float(1).sub(mudPool));
          const gz = fragNoise.b.sub(0.5).mul(gritAmp).mul(float(1).sub(mudPool));
          const nw = normalize(vec3(hx.div(-tx).add(gx) as N, 1, hz.div(-tx).add(gz) as N));
          return normalize(cameraViewMatrix.mul(vec4(nw, 0)).xyz);
        })(),
      },
    });

    mesh = new THREE.Mesh(geo, material);
    mesh.position.set(0, groundY, 0);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    scene.add(mesh);
  } else {
    // Lightweight placeholder when external terrain/road shaders sample the deformation texture directly.
    mesh = new THREE.Mesh();
    mesh.visible = false;
  }

  // ---- CPU state: preallocated stamp pool (zero per-frame object alloc!), scroll tracking, per-kind RGBA8 accumulators
  const stampPool: {
    shapeId: number; ax: number; az: number; bx: number; bz: number;
    width: number; depth: number; rim: number; expose: number; phase: number; slip: number; wet: number;
  }[] = new Array(maxStamps);
  for (let i = 0; i < maxStamps; i++) {
    stampPool[i] = { shapeId: 0, ax: 0, az: 0, bx: 0, bz: 0, width: 0.16, depth: 1, rim: 1, expose: 0.7, phase: 0, slip: 0, wet: 0 };
  }
  let queueLen = 0;
  let prevTx0 = 0, prevTz0 = 0;
  let initialized = false;
  let disposed = false;
  let dirtyTimeRemaining = 0;

  const accum: Record<GroundKind, [number, number, number, number]> = {
    sand: [0, 0, 0, 0],
    mud: [0, 0, 0, 0],
    snow: [0, 0, 0, 0],
    grass: [0, 0, 0, 0],
    gravel: [0, 0, 0, 0],
  };

  const longestFadeSec = (): number => {
    if (!fiveLane) {
      const p = kindParams[uniformKind];
      return Math.max(p.depthFadeSec, p.rimFadeSec, p.exposeFadeSec, p.wetFadeSec) + 2;
    }
    let m = 0;
    for (const k of GROUND_KINDS) {
      const p = kindParams[k];
      const km = Math.max(p.depthFadeSec, p.rimFadeSec, p.exposeFadeSec, p.wetFadeSec);
      if (km > m) m = km;
    }
    return m + 2;
  };

  const scrollScratch = new Float32Array(16);
  const sampleDeform = (uvAt: N) => sampleTracked(deformNodes, uvAt);

  const stats: ReactingGroundStats = {
    resolution,
    windowSize,
    texelCm: (texelWorld * 100),
    gridSegments,
    stampsThisFrame: 0,
    wrapSplitsThisFrame: 0,
    scrollClearsThisFrame: 0,
    decayPassRan: false,
    originX: -windowSize * 0.5,
    originZ: -windowSize * 0.5,
    activeRtIndex: 0,
    rtBytes: resolution * resolution * 4 * 2,
  };

  const clearColorScratch = new THREE.Color();
  const clearRt = (rt: THREE.RenderTarget) => {
    const prev = renderer.getRenderTarget();
    const prevColor = renderer.getClearColor(clearColorScratch);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    renderer.setClearColor(prevColor, prevAlpha);
    renderer.setRenderTarget(prev);
  };

  const clearAll = () => {
    clearRt(rts[0]);
    clearRt(rts[1]);
    queueLen = 0;
    dirtyTimeRemaining = 0;
    for (const k of GROUND_KINDS) accum[k][0] = accum[k][1] = accum[k][2] = accum[k][3] = 0;
  };

  const updateDecayUniform = (k: GroundKind, target: THREE.Vector4, dt: number, snowRate: number): boolean => {
    const p = kindParams[k];
    const acc = accum[k];
    const step = 1 / 255;
    // Snow fills in rapidly while it snows; otherwise fades very slowly.
    const dSec = k === 'snow' && snowRate > 0.01 ? 14 / snowRate : p.depthFadeSec;
    const rSec = k === 'snow' && snowRate > 0.01 ? 11 / snowRate : p.rimFadeSec;
    const eSec = k === 'snow' && snowRate > 0.01 ? 16 / snowRate : p.exposeFadeSec;
    if (dSec > 0) acc[0] += dt / dSec;
    if (rSec > 0) acc[1] += dt / rSec;
    if (eSec > 0) acc[2] += dt / eSec;
    if (p.wetFadeSec > 0) acc[3] += dt / p.wetFadeSec;

    const qr = Math.floor(acc[0] / step);
    const qg = Math.floor(acc[1] / step);
    const qb = Math.floor(acc[2] / step);
    const qa = Math.floor(acc[3] / step);
    acc[0] -= qr * step;
    acc[1] -= qg * step;
    acc[2] -= qb * step;
    acc[3] -= qa * step;
    target.set(qr * step, qg * step, qb * step, qa * step);
    return (qr | qg | qb | qa) > 0;
  };

  let prevWaveFront = 30;
  let waveTickAccum = 0;
  let skipRtPasses = false;

  const compilePass = (r: THREE.WebGPURenderer, passScene: THREE.Scene, target: THREE.RenderTarget, instGeo?: THREE.InstancedBufferGeometry): Promise<void> => {
    const prevRt = r.getRenderTarget();
    const prevAuto = r.autoClear;
    const prevCount = instGeo ? instGeo.instanceCount : 0;
    if (instGeo && prevCount < 1) instGeo.instanceCount = 1;
    r.autoClear = false;
    r.setRenderTarget(target);
    try {
      return compileAhead(r, () => r.render(passScene, decayCam));
    } finally {
      if (instGeo) instGeo.instanceCount = prevCount;
      r.setRenderTarget(prevRt);
      r.autoClear = prevAuto;
    }
  };

  return {
    mesh,
    material: material as THREE.MeshStandardNodeMaterial,
    get resolution() { return resolution; },
    windowSize,
    get activeTexture() { return rts[activeIdx].texture; },
    get skipRtPasses() { return skipRtPasses; },
    set skipRtPasses(v: boolean) { skipRtPasses = v; },
    setEnabled(on: boolean) { uRgEnabled.value = on ? 1 : 0; },
    setUniformKind(kind: GroundKind) {
      if (uniformKind === kind) return;
      uniformKind = kind;
      uLooseSoft.value = kind === 'sand' || kind === 'snow' ? 1 : 0;
      uUniformWeights.value.set(
        kind === 'sand' ? 1 : 0,
        kind === 'mud' ? 1 : 0,
        kind === 'snow' ? 1 : 0,
        kind === 'grass' ? 1 : 0,
      );
      uUniformGravel.value = kind === 'gravel' ? 1 : 0;
    },
    prepareSteps(r: THREE.WebGPURenderer) {
      return [
        () => (disposed ? undefined : compilePass(r, clearScene, rts[activeIdx], clearGeo)),
        () => (disposed ? undefined : compilePass(r, stampScene, rts[activeIdx], stampGeo)),
        () => {
          if (disposed) return undefined;
          const srcTex = rts[activeIdx].texture;
          for (const n of decaySrcNodes) n.value = srcTex;
          return compilePass(r, decayScene, rts[activeIdx ^ 1]);
        },
      ];
    },
    async prepare(r: THREE.WebGPURenderer) {
      for (const step of this.prepareSteps(r)) {
        const p = step();
        if (p) await p;
      }
    },
    setResolution(nextResolution: number) {
      if (disposed || nextResolution === resolution || nextResolution < 64) return;
      rts[0].dispose();
      rts[1].dispose();
      resolution = nextResolution;
      texelWorld = windowSize / resolution;
      rts[0] = makeRt();
      rts[1] = makeRt();
      activeIdx = 0;
      const activeTex = rts[0].texture;
      for (const n of deformNodes) n.value = activeTex;
      for (const n of decaySrcNodes) n.value = activeTex;
      queueLen = 0;
      dirtyTimeRemaining = 0;
      clearRt(rts[0]);
      clearRt(rts[1]);
      initialized = false;
      stats.resolution = resolution;
      stats.texelCm = texelWorld * 100;
      stats.activeRtIndex = 0;
      stats.rtBytes = resolution * resolution * 4 * 2;
      stats.stampsThisFrame = 0;
      stats.scrollClearsThisFrame = 0;
    },
    sampleDeform(worldXZ: N) {
      const center = uOriginWorld.add(uWinSize.mul(0.5));
      const dist = max(abs(worldXZ.x.sub(center.x)), abs(worldXZ.y.sub(center.y)));
      const fade = smoothstep(uWinSize.mul(0.5), uWinSize.mul(0.5).sub(4.5), dist);
      const deform = sampleDeform(fract(worldXZ.div(uWinSize)));
      return { deform, fade, enabled: uRgEnabled };
    },
    stats,
    kindAt: kindFn,
    stamp(s) {
      if (disposed || queueLen >= maxStamps) return;
      const p = stampPool[queueLen++];
      p.shapeId = STAMP_SHAPE_ID[s.shape];
      p.ax = s.ax; p.az = s.az; p.bx = s.bx; p.bz = s.bz;
      p.width = s.width;
      p.depth = s.depth ?? 1;
      p.rim = s.rim ?? 1;
      p.expose = s.expose ?? 0.7;
      p.phase = s.phase ?? 0;
      p.slip = s.slip ?? 0;
      p.wet = s.wet ?? 0;
    },
    clear() {
      if (!disposed) clearAll();
    },
    setKindParams(kind, patch) {
      Object.assign(kindParams[kind], patch);
      uDepths.value.set(kindParams.sand.depthMax, kindParams.mud.depthMax, kindParams.snow.depthMax, kindParams.grass.depthMax);
      uDepthGravel.value = kindParams.gravel.depthMax;
      uRims.value.set(kindParams.sand.rimMax, kindParams.mud.rimMax, kindParams.snow.rimMax, kindParams.grass.rimMax);
      uRimGravel.value = kindParams.gravel.rimMax;
    },
    update(dt, focusX, focusZ, env) {
      if (disposed) return;
      const safeDt = Math.min(Math.max(dt, 0), 0.1);
      uWetness.value = env.wetness;
      uWaveFrontZ.value = env.waveFrontZ;
      uWaveActive.value = env.waveActive === false ? 0 : 1;

      if (wantOverlay) {
        const snapX = Math.round(focusX / meshStep) * meshStep;
        const snapZ = Math.round(focusZ / meshStep) * meshStep;
        mesh.position.set(snapX, groundY, snapZ);
        uMeshSnap.value.set(snapX, snapZ);
      }

      // Snap toroidal window origin to integer texel indices
      const tx0 = Math.floor((focusX - windowSize * 0.5) / texelWorld);
      const tz0 = Math.floor((focusZ - windowSize * 0.5) / texelWorld);
      const origX = tx0 * texelWorld;
      const origZ = tz0 * texelWorld;
      uOriginWorld.value.set(origX, origZ);
      stats.originX = origX;
      stats.originZ = origZ;

      const prevRt = renderer.getRenderTarget();
      const prevAuto = renderer.autoClear;
      renderer.autoClear = false;

      if (!initialized) {
        clearAll();
        prevTx0 = tx0;
        prevTz0 = tz0;
        initialized = true;
      }

      if (skipRtPasses) {
        queueLen = 0;
        stats.stampsThisFrame = 0;
        stats.scrollClearsThisFrame = 0;
        stats.decayPassRan = false;
        renderer.setRenderTarget(prevRt);
        renderer.autoClear = prevAuto;
        return;
      }

      // 1. Toroidal strip clearing on camera scroll (zero allocations, scalar helper into scrollScratch)
      const writeAxisRanges = (prevT: number, nextT: number, offset: number): number => {
        const delta = nextT - prevT;
        if (delta === 0) return 0;
        if (Math.abs(delta) >= resolution) {
          scrollScratch[offset] = 0; scrollScratch[offset + 1] = 1;
          return 1;
        }
        const start = delta > 0 ? prevT + resolution : nextT;
        const end = delta > 0 ? nextT + resolution : prevT;
        const sMod = ((start % resolution) + resolution) % resolution;
        const eMod = sMod + (end - start);
        if (eMod <= resolution) {
          scrollScratch[offset] = sMod / resolution; scrollScratch[offset + 1] = eMod / resolution;
          return 1;
        }
        scrollScratch[offset] = sMod / resolution; scrollScratch[offset + 1] = 1;
        scrollScratch[offset + 2] = 0; scrollScratch[offset + 3] = (eMod - resolution) / resolution;
        return 2;
      };
      const xRangeCount = writeAxisRanges(prevTx0, tx0, 0);
      const zRangeCount = writeAxisRanges(prevTz0, tz0, 8);
      prevTx0 = tx0;
      prevTz0 = tz0;
      let clearCount = 0;
      for (let i = 0; i < xRangeCount; i++) {
        clearRectArr[clearCount * 4 + 0] = scrollScratch[i * 2];
        clearRectArr[clearCount * 4 + 1] = 0;
        clearRectArr[clearCount * 4 + 2] = scrollScratch[i * 2 + 1];
        clearRectArr[clearCount * 4 + 3] = 1;
        clearCount++;
      }
      for (let i = 0; i < zRangeCount; i++) {
        clearRectArr[clearCount * 4 + 0] = 0;
        clearRectArr[clearCount * 4 + 1] = scrollScratch[8 + i * 2];
        clearRectArr[clearCount * 4 + 2] = 1;
        clearRectArr[clearCount * 4 + 3] = scrollScratch[8 + i * 2 + 1];
        clearCount++;
      }
      stats.scrollClearsThisFrame = clearCount;
      if (clearCount > 0) {
        clearRectAttr.needsUpdate = true;
        clearGeo.instanceCount = clearCount;
        renderer.setRenderTarget(rts[activeIdx]);
        renderer.render(clearScene, decayCam);
      }

      // 2. Integer-stepped per-ground ping-pong decay (rests completely once longest fade expires on empty map!)
      if (queueLen > 0) dirtyTimeRemaining = longestFadeSec();
      waveTickAccum += safeDt;
      const shouldStepDecay = waveTickAccum >= 0.125;
      let runDecay = false;
      if (shouldStepDecay) {
        const dtStep = waveTickAccum;
        waveTickAccum = 0;
        const waveMoved = (env.waveActive !== false) && Math.abs(env.waveFrontZ - prevWaveFront) > 0.08;
        if (waveMoved) {
          prevWaveFront = env.waveFrontZ;
          dirtyTimeRemaining = Math.max(dirtyTimeRemaining, kindParams.sand.wetFadeSec + 2);
        }
        if (dirtyTimeRemaining > 0 || waveMoved) {
          dirtyTimeRemaining = Math.max(0, dirtyTimeRemaining - dtStep);
          if (!fiveLane) {
            let dAny = false;
            if (uniformKind === 'sand') dAny = updateDecayUniform('sand', uDecay0.value, dtStep, env.snowRate);
            else if (uniformKind === 'mud') dAny = updateDecayUniform('mud', uDecay1.value, dtStep, env.snowRate);
            else if (uniformKind === 'snow') dAny = updateDecayUniform('snow', uDecay2.value, dtStep, env.snowRate);
            else if (uniformKind === 'grass') dAny = updateDecayUniform('grass', uDecay3.value, dtStep, env.snowRate);
            else dAny = updateDecayUniform('gravel', uDecay4.value, dtStep, env.snowRate);
            runDecay = dAny || waveMoved;
          } else {
            const d0 = updateDecayUniform('sand', uDecay0.value, dtStep, env.snowRate);
            const d1 = updateDecayUniform('mud', uDecay1.value, dtStep, env.snowRate);
            const d2 = updateDecayUniform('snow', uDecay2.value, dtStep, env.snowRate);
            const d3 = updateDecayUniform('grass', uDecay3.value, dtStep, env.snowRate);
            const d4 = updateDecayUniform('gravel', uDecay4.value, dtStep, env.snowRate);
            runDecay = d0 || d1 || d2 || d3 || d4 || waveMoved;
          }
        }
      }
      stats.decayPassRan = runDecay;
      if (runDecay) {
        const nextIdx = activeIdx ^ 1;
        const srcTex = rts[activeIdx].texture;
        for (const n of decaySrcNodes) n.value = srcTex;
        renderer.setRenderTarget(rts[nextIdx]);
        renderer.render(decayScene, decayCam);
        activeIdx = nextIdx;
        const activeTex = rts[activeIdx].texture;
        for (const n of deformNodes) n.value = activeTex;
        stats.activeRtIndex = activeIdx;
      }

      // 3. Batch ALL queued stamps into ONE instanced draw call (clip box to window BEFORE wrapping; zero allocs!)
      let instCount = 0;
      let wrapSplits = 0;
      const activeRt = rts[activeIdx];
      if (queueLen > 0) {
        const winInv = 1 / windowSize;
        for (let i = 0; i < queueLen && instCount < maxStamps; i++) {
          const s = stampPool[i];
          const shapeId = s.shapeId;
          const pad = shapeId === 3 ? s.width * 1.65 : shapeId === 1 ? s.width * 3.1 : s.width * 2.35;
          const rawMinWx = (s.ax < s.bx ? s.ax : s.bx) - pad;
          const rawMaxWx = (s.ax > s.bx ? s.ax : s.bx) + pad;
          const rawMinWz = (s.az < s.bz ? s.az : s.bz) - pad;
          const rawMaxWz = (s.az > s.bz ? s.az : s.bz) + pad;

          // Clip box strictly to the active window BEFORE wrapping so outside overhang never shows up 60 m away!
          const minWx = rawMinWx > origX ? rawMinWx : origX;
          const maxWx = rawMaxWx < origX + windowSize ? rawMaxWx : origX + windowSize;
          const minWz = rawMinWz > origZ ? rawMinWz : origZ;
          const maxWz = rawMaxWz < origZ + windowSize ? rawMaxWz : origZ + windowSize;
          if (maxWx <= minWx || maxWz <= minWz) continue;

          // Wrap clipped box into [0, 1) using integer tile base `tileX, tileZ`
          const tileX = Math.floor(minWx * winInv);
          const tileZ = Math.floor(minWz * winInv);
          const u0Raw = minWx * winInv - tileX;
          const u1Raw = maxWx * winInv - tileX;
          const v0Raw = minWz * winInv - tileZ;
          const v1Raw = maxWz * winInv - tileZ;

          const nx = u1Raw > 1 ? 2 : 1;
          const nz = v1Raw > 1 ? 2 : 1;
          if (nx > 1 || nz > 1) wrapSplits += nx * nz - 1;

          const localAx = s.ax - tileX * windowSize;
          const localAz = s.az - tileZ * windowSize;
          const localBx = s.bx - tileX * windowSize;
          const localBz = s.bz - tileZ * windowSize;

          for (let ix = 0; ix < nx; ix++) {
            const su0 = ix === 0 ? u0Raw : 0;
            const su1 = ix === 0 ? (nx > 1 ? 1 : u1Raw) : u1Raw - 1;
            const sx = ix === 0 ? 0 : windowSize;
            for (let iz = 0; iz < nz; iz++) {
              if (instCount >= maxStamps) break;
              const sv0 = iz === 0 ? v0Raw : 0;
              const sv1 = iz === 0 ? (nz > 1 ? 1 : v1Raw) : v1Raw - 1;
              const sz = iz === 0 ? 0 : windowSize;
              const o = instCount * 4;
              aBoxArr[o + 0] = su0;
              aBoxArr[o + 1] = sv0;
              aBoxArr[o + 2] = su1;
              aBoxArr[o + 3] = sv1;
              aEndAArr[o + 0] = localAx;
              aEndAArr[o + 1] = localAz;
              aEndAArr[o + 2] = localBx;
              aEndAArr[o + 3] = localBz;
              aParamsArr[o + 0] = s.width;
              aParamsArr[o + 1] = s.depth;
              aParamsArr[o + 2] = s.rim;
              aParamsArr[o + 3] = s.expose;
              aMetaArr[o + 0] = shapeId;
              aMetaArr[o + 1] = s.phase;
              aMetaArr[o + 2] = s.slip;
              aMetaArr[o + 3] = s.wet;
              aShiftArr[o + 0] = sx;
              aShiftArr[o + 1] = sz;
              aShiftArr[o + 2] = 0;
              aShiftArr[o + 3] = 0;
              instCount++;
            }
          }
        }
        queueLen = 0;
        if (instCount > 0) {
          // Only the stamps of this frame are sent, not the whole pool.
          for (const a of stampAttrs) {
            a.clearUpdateRanges();
            a.addUpdateRange(0, instCount * 4);
            a.needsUpdate = true;
          }
          stampGeo.instanceCount = instCount;
          renderer.setRenderTarget(activeRt);
          renderer.render(stampScene, decayCam);
        }
      }
      stats.stampsThisFrame = instCount;
      stats.wrapSplitsThisFrame = wrapSplits;

      renderer.setRenderTarget(prevRt);
      renderer.autoClear = prevAuto;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      mesh.removeFromParent();
      geo?.dispose();
      material?.dispose();
      rts[0].dispose();
      rts[1].dispose();
      noiseTex?.dispose();
      clearGeo.dispose();
      clearMat.dispose();
      stampGeo.dispose();
      stampMat.dispose();
      decayQuad.geometry.dispose();
      decayMat.dispose();
    },
  };
}
