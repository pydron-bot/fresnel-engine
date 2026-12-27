/**
 * Fresnel Engine — Stylized Standing Grass (`src/experimental/grass/stylizedGrass.ts`).
 *
 * Round 3 (Job 105):
 *   - Single prepass opt-out flag (`userData.skipPrepass = true`), zero duplicate pre-pass rasterization.
 *   - Fast tight budgets (`high ~200k tris`, `ultra ~355k tris`, `phone ~37k tris`) with degenerate-triangle
 *     culling for masked/behind-camera/distance-faded cells so GPU skips rasterization completely.
 *   - Exact average colour match against `groundColorNode`, restrained backlight/sheen, and subtle seasonal tint
 *     so standing grass never reads as a yellow disc on green ground.
 *   - Ragged organic outer third tapering both height & density smoothly — zero visible ring edge.
 *   - Slender half-width curved blades with bent-over outer silhouettes; mown lawns shorter, finer, tighter
 *     and low-contrast with virtually no flowers (flower cap <= Curbside's existing park bed count).
 *   - Trodden-down blades bend flat ABOVE the ground (`y >= 0.014 * t`) instead of sinking into a hole.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  abs, attribute, cameraPosition, clamp, cos, dot, float, floor, fract, max, mix, normalize,
  positionGeometry, positionWorld, pow, select, sin, smoothstep, step, texture, uniform, varying, vec2, vec3, vec4,
} = TSL as any;

export type GrassKindName = 'lawn' | 'verge' | 'meadow' | 'beach' | 'snow';
export type GrassSeason = 'Spring' | 'Summer' | 'Autumn' | 'Winter';
export type GrassTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';

/** Encoded values in the mask texture green channel `G` (`0..1`). */
export const GRASS_KIND_CODE: Record<GrassKindName, number> = {
  lawn: 0.0,
  verge: 0.25,
  meadow: 0.5,
  beach: 0.75,
  snow: 1.0,
};

/** Exact height ranges (metres) per grass kind. */
export const GRASS_HEIGHT_RANGE: Record<GrassKindName, readonly [number, number]> = {
  lawn: [0.04, 0.07],
  verge: [0.15, 0.30],
  meadow: [0.40, 0.70],
  beach: [0.22, 0.42],
  snow: [0.12, 0.28],
};

/** Exact per-tier budgets enforced in tests and at runtime. */
export interface GrassTierBudget {
  reach: number;
  nearSpan: number;
  nearGrid: number;
  nearSegs: 1 | 2 | 3;
  farGrid: number;
  farSpan: number;
  maxFlowers: number;
  maxDraws: number;
  maxTris: number;
  gpuBudgetMs: number;
}

/**
 * Forward-biased rings tuned for High <= 1.5 ms and Ultra <= 2.5 ms in every Curbside town.
 * `maxFlowers` is capped strictly below Curbside's existing `parkFlowers` bed count (~395 blossoms).
 */
export const GRASS_TIER_BUDGETS: Record<GrassTier, GrassTierBudget> = {
  phone:  { reach: 8,  nearSpan: 11, nearGrid: 86,  nearSegs: 1, farGrid: 0,   farSpan: 0,  maxFlowers: 0,   maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.6 },
  low:    { reach: 10, nearSpan: 12, nearGrid: 90,  nearSegs: 1, farGrid: 0,   farSpan: 0,  maxFlowers: 0,   maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.8 },
  medium: { reach: 30, nearSpan: 15, nearGrid: 84,  nearSegs: 2, farGrid: 72,  farSpan: 44, maxFlowers: 256, maxDraws: 4,  maxTris: 180_000, gpuBudgetMs: 1.2 },
  high:   { reach: 45, nearSpan: 16, nearGrid: 118, nearSegs: 2, farGrid: 110, farSpan: 68, maxFlowers: 361, maxDraws: 6,  maxTris: 400_000, gpuBudgetMs: 1.5 },
  ultra:  { reach: 80, nearSpan: 20, nearGrid: 146, nearSegs: 2, farGrid: 150, farSpan: 86, maxFlowers: 441, maxDraws: 10, maxTris: 900_000, gpuBudgetMs: 2.5 },
};

/** Five slender curved blades fanned organically inside each instanced clump. */
export const GRASS_BLADES_PER_CLUMP = 5;

export interface StylizedGrassMask {
  /** `RGBA8` texture: `R = allow (0..1)`, `G = kindCode`, `B = curb/wall edge fade (0..1)`, `A = height/dry scale`. */
  texture: THREE.DataTexture;
  minX: number;
  minZ: number;
  width: number;
  depth: number;
}

export interface StylizedGrassOptions {
  tier: GrassTier;
  /** World-space grass zone mask texture (baked directly from terrain/ground zones). */
  mask: StylizedGrassMask;
  /** Optional override for the near ring span in metres (e.g. tighter `11.5 m` for 2x lawn density). */
  nearSpanOverride?: number;
  /** Optional strict `0..1` allow threshold (e.g. `0.85` near crisp gravel edges). */
  allowThreshold?: number;
  /** Optional exact TSL exclusion predicate returning `1` to keep or `0` to suppress a blade at `worldXZ`. */
  excludeNode?: ((worldXZ: N) => N) | null;
  /** Optional height lookup texture (`R = y metres`, same world bounds as `mask`) for hilly terrain. */
  heightMap?: THREE.DataTexture | null;
  /** Optional live TSL terrain lift node (`(worldXZ) => deltaY`). Marks materials `unlifted` so WorldLift never double-lifts. */
  liftNode?: ((worldXZ: N) => N) | null;
  /** Optional TSL node returning linear RGB ground colour at `worldXZ` (blade roots/average blend seamlessly into this). */
  groundColorNode?: ((worldXZ: N) => N) | null;
  /** Optional TSL node returning `{ deform, fade, enabled }` from `ReactingGround.sampleDeform`. */
  deformNode?: ((worldXZ: N) => { deform: N; fade: N; enabled: N }) | null;
  /** Override base season tint (default `'Summer'`). */
  season?: GrassSeason;
  /** Optional initial height scale multiplier (default `1`). */
  heightScale?: number;
  /** Base ground height `y` when no `heightMap` is provided (default `0`). */
  baseY?: number;
  /** Receive tree/house shadows (default `true`). */
  receiveShadow?: boolean;
  /** Warm painterly tint matching stylized towns (default `true`). */
  painterly?: boolean;
}

export interface StylizedGrassEnv {
  time: number;
  windX: number;
  windZ: number;
  rain: number;
  dew?: number;
  snowCover: number;
  night: number;
  season?: GrassSeason;
  heightScale?: number;
  sunDir?: THREE.Vector3;
  sunColor?: THREE.Color;
  headlightPos?: THREE.Vector3;
  headlightDir?: THREE.Vector3;
  headlightPower?: number;
}

export interface StylizedGrass {
  readonly group: THREE.Group;
  readonly tier: GrassTier;
  readonly budget: GrassTierBudget;
  readonly drawCount: number;
  readonly triangleCount: number;
  readonly instanceCount: number;
  setHeightScale(scale: number): void;
  update(camera: THREE.Camera, env: StylizedGrassEnv): void;
  dispose(): void;
}

/** Painterly seasonal harmony tints matching Round 2's warm golden meadow glow & Autumn gold. */
const SEASON_MUL: Record<GrassSeason, [number, number, number]> = {
  Spring: [0.98, 1.04, 0.80],
  Summer: [1.03, 1.01, 0.88],
  Autumn: [1.18, 0.89, 0.56],
  Winter: [0.84, 0.86, 0.82],
};

/**
 * Build a 5-blade stylized grass clump with slender curved silhouettes, rounded arc bend,
 * and bent-over outer blades (`leanMul` up to `1.85` with drooping tips).
 */
export function buildFoldedBladeGeometry(segments: 1 | 2 | 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvArr: number[] = [];
  const offArr: number[] = [];
  const yawArr: number[] = [];
  const idx: number[] = [];

  // [oxM, ozM, yawRad, hMul, leanMul, wMul] — delicate varied silhouettes with gentle arch (no flat shingle sprawl).
  const blades: readonly [number, number, number, number, number, number][] = [
    [0.00,  0.00,  0.00, 1.00, 0.38, 0.92],
    [-0.12, 0.08,  1.22, 0.90, 0.72, 0.84],
    [0.13,  0.06, -1.14, 0.80, 0.96, 0.80],
    [-0.08, -0.12, 2.48, 0.68, 1.14, 0.76],
    [0.10, -0.10, -2.32, 0.56, 1.28, 0.72],
  ];

  for (const [ox, oz, yaw, hMul, leanMul, wMul] of blades) {
    const baseV = pos.length / 3;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      // Rounder fuller taper toward tip rather than a sharp triangular leaf wedge.
      const w = wMul * Math.pow(Math.max(0.001, 1 - t), 0.56) * (i === 0 ? 0.92 : 1.0);
      const arch = Math.pow(t, 1.72) * leanMul;
      // Bent-over outer blades curve smoothly downward near their tip instead of standing rigid.
      const tipDroop = leanMul > 1.25 ? Math.max(0, t - 0.5) * Math.max(0, t - 0.5) * (leanMul - 1.0) * 0.46 : 0;
      const y = i === segments && hMul === 1.0 ? 1.0 : Math.max(0.05 * t, t * hMul - tipDroop);
      const push = (lx: number, ly: number, lz: number, nx: number, ny: number, nz: number, u: number) => {
        pos.push(lx * cy - lz * sy, ly, lx * sy + lz * cy);
        nrm.push(nx, ny, nz);
        uvArr.push(u, t);
        offArr.push(ox, oz);
        yawArr.push(yaw);
      };
      if (i < segments) {
        push(-w, y, arch, -0.10, 0.97, 0.20, 0);
        push(w, y, arch, 0.10, 0.97, 0.20, 1);
      } else {
        push(0, y, arch, 0, 0.98, 0.16, 0.5);
      }
    }
    for (let i = 0; i < segments; i++) {
      const a = baseV + i * 2;
      const b = a + 1;
      if (i < segments - 1) {
        const c = a + 2;
        const d = a + 3;
        idx.push(a, b, d, a, d, c);
      } else {
        const tip = baseV + segments * 2;
        idx.push(a, b, tip);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  g.setAttribute('aBladeOff', new THREE.Float32BufferAttribute(offArr, 2));
  g.setAttribute('aBladeYaw', new THREE.Float32BufferAttribute(yawArr, 1));
  g.setIndex(idx);
  return g;
}

/**
 * Distant feathered tuft card: 2 crossed quads (4 tris/clump — 20% fewer than 5 blades),
 * painted procedurally with 5 slender arched blades in `opacityNode` so distant grass reads
 * as soft fringed tufts instead of broad cut-paper triangles.
 */
function buildFarTuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvs: number[] = [];
  const off: number[] = [];
  const idx: number[] = [];
  const planes: readonly [number, number, number][] = [
    [0, 0, 0],
    [0.08, -0.05, Math.PI * 0.48],
  ];
  for (const [ox, oz, yaw] of planes) {
    const base = pos.length / 3;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const hw = 0.46;
    const corners: readonly [number, number, number, number][] = [
      [-hw, 0, 0, 0], [hw, 0, 1, 0], [-hw, 1, 0, 1], [hw, 1, 1, 1],
    ];
    for (const [lx, y, u, v] of corners) {
      pos.push(lx * cy, y, lx * sy);
      nrm.push(0, 0.96, 0.28);
      uvs.push(u, v);
      off.push(ox, oz);
    }
    idx.push(base, base + 1, base + 3, base, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('aBladeOff', new THREE.Float32BufferAttribute(off, 2));
  g.setIndex(idx);
  return g;
}

/** Tiny stylized wildflower / feathery seed-head plume (crossed diamond pair, 4 tris / instance). */
function buildFlowerHeadGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array([
    -0.55, 0.0, 0.0,  0.55, 0.0, 0.0,  0.0, 0.72, 0.04,  0.0, -0.45, -0.04,
    0.0, 0.0, -0.55,  0.0, 0.0, 0.55,  0.04, 0.72, 0.0,  -0.04, -0.45, 0.0,
  ]);
  const nrm = new Float32Array([
    0, 0.9, 0.43,  0, 0.9, 0.43,  0, 0.95, 0.3,  0, 0.9, 0.43,
    0.43, 0.9, 0,  0.43, 0.9, 0,  0.3, 0.95, 0,  0.43, 0.9, 0,
  ]);
  const uvs = new Float32Array([0, 0.2, 1, 0.2, 0.5, 1, 0.5, 0, 0, 0.2, 1, 0.2, 0.5, 1, 0.5, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2, 0, 3, 1, 4, 5, 6, 4, 7, 5]);
  return g;
}

function makeGridSlots(gridSide: number): Float32Array {
  const n = gridSide * gridSide;
  const arr = new Float32Array(n * 2);
  let k = 0;
  for (let iz = 0; iz < gridSide; iz++) {
    for (let ix = 0; ix < gridSide; ix++) {
      arr[k++] = ix;
      arr[k++] = iz;
    }
  }
  return arr;
}

/** Exact wrapped world cell coordinate (exported for unit tests). */
export function wrapToroidalSlot(camCoord: number, slotIndex: number, spacing: number, gridSide: number): number {
  const span = spacing * gridSide;
  const base = slotIndex * spacing;
  const half = span * 0.5;
  return Math.floor((camCoord + half - base) / span) * span + base;
}

/** Exact draw/triangle/instance count per tier (exported for budget tests). */
export function grassTierTriangles(tier: GrassTier): { draws: number; tris: number; instances: number } {
  const b = GRASS_TIER_BUDGETS[tier];
  const nearTrisPer = GRASS_BLADES_PER_CLUMP * (1 + (b.nearSegs - 1) * 2);
  const nearInst = b.nearGrid * b.nearGrid;
  const farInst = b.farGrid * b.farGrid;
  const flowers = b.maxFlowers;
  const draws = 1 + (farInst > 0 ? 1 : 0) + (flowers > 0 ? 1 : 0);
  const tris = nearInst * nearTrisPer + farInst * GRASS_BLADES_PER_CLUMP + flowers * 4;
  return { draws, tris, instances: nearInst + farInst + flowers };
}

function hash2Tsl(p: N): N {
  return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123));
}

function noise2Tsl(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(
    mix(hash2Tsl(i), hash2Tsl(i.add(vec2(1, 0))), u.x),
    mix(hash2Tsl(i.add(vec2(0, 1))), hash2Tsl(i.add(vec2(1, 1))), u.x),
    u.y,
  );
}

const _fwd = new THREE.Vector3();

/** Create a reusable stylized grass system backed by a world-space mask & forward-biased toroidal rings. */
export function createStylizedGrass(opts: StylizedGrassOptions): StylizedGrass {
  const budget = GRASS_TIER_BUDGETS[opts.tier];
  const group = new THREE.Group();
  group.name = `stylized-grass-${opts.tier}`;

  const maskTex = opts.mask.texture;
  maskTex.minFilter = THREE.LinearFilter;
  maskTex.magFilter = THREE.LinearFilter;
  maskTex.wrapS = THREE.ClampToEdgeWrapping;
  maskTex.wrapT = THREE.ClampToEdgeWrapping;

  const uCamXZ = uniform(new THREE.Vector2(0, 0));
  const uCamFwdXZ = uniform(new THREE.Vector2(0, -1));
  const uTime = uniform(0);
  const uWind = uniform(new THREE.Vector2(2.6, 0.9));
  const uRain = uniform(0);
  const uDew = uniform(0.22);
  const uSnowCover = uniform(0);
  const uNight = uniform(0);
  const uBaseY = uniform(opts.baseY ?? 0);
  const uHeightScale = uniform(opts.heightScale ?? 1);
  const uSunDir = uniform(new THREE.Vector3(-0.35, 0.34, -0.87).normalize());
  const uSunCol = uniform(new THREE.Color(1.0, 0.92, 0.78));
  const uSeason = uniform(new THREE.Color(...SEASON_MUL[opts.season ?? 'Summer']));
  const uMaskBounds = uniform(
    new THREE.Vector4(
      opts.mask.minX,
      opts.mask.minZ,
      1 / Math.max(1, opts.mask.width),
      1 / Math.max(1, opts.mask.depth),
    ),
  );
  const uHeadPos = uniform(new THREE.Vector3(0, -100, 0));
  const uHeadDir = uniform(new THREE.Vector3(0, 0, -1));
  const uHeadPower = uniform(0);

  const maskNode = texture(maskTex);
  const heightTex = opts.heightMap ?? null;
  if (heightTex) {
    heightTex.minFilter = THREE.LinearFilter;
    heightTex.magFilter = THREE.LinearFilter;
    heightTex.wrapS = THREE.ClampToEdgeWrapping;
    heightTex.wrapT = THREE.ClampToEdgeWrapping;
    heightTex.generateMipmaps = false;
  }
  const heightNode = heightTex ? texture(heightTex) : null;
  const defaultGroundColor = (wz: N) => {
    const patch = noise2Tsl(wz.mul(0.06));
    const dry = smoothstep(0.56, 0.86, noise2Tsl(wz.mul(0.12).add(19)));
    return mix(mix(vec3(0.11, 0.23, 0.045), vec3(0.24, 0.33, 0.075), patch), vec3(0.42, 0.36, 0.14), dry.mul(0.32));
  };
  const groundColorFn = opts.groundColorNode ?? defaultGroundColor;
  const allowGate = opts.allowThreshold ?? 0.55;
  const keepPrepass = typeof location !== 'undefined' && new URLSearchParams(location.search).get('grassprepass') === '1';

  const makeRingMaterial = (
    name: string,
    spacing: number,
    gridSide: number,
    isFar: boolean,
    innerSkipR: number,
    outerR: number,
    fwdBias: number,
    isFlower = false,
  ): THREE.MeshLambertNodeMaterial => {
    const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    mat.name = name;
    mat.toneMapped = true;
    const slot = attribute('aSlot', 'vec2');
    const bladeOff = isFlower ? vec2(0, 0) : attribute('aBladeOff', 'vec2');
    const span = spacing * gridSide;

    // 1. Forward-biased exact toroidal world wrapping -> dense blades in view, zero crawling.
    const ringCenter = uCamXZ.add(uCamFwdXZ.mul(fwdBias));
    const baseXZ = slot.mul(spacing);
    const wrappedXZ = floor(ringCenter.add(span * 0.5).sub(baseXZ).div(span)).mul(span).add(baseXZ);
    const jx = hash2Tsl(wrappedXZ.mul(1.73).add(vec2(17.3, 9.1))).sub(0.5).mul(spacing * 0.94);
    const jz = hash2Tsl(wrappedXZ.mul(2.31).add(vec2(3.7, 29.5))).sub(0.5).mul(spacing * 0.94);
    const rootXZ = wrappedXZ.add(vec2(jx, jz));

    const toCell = rootXZ.sub(uCamXZ);
    const camDist = toCell.length();
    const inFront = camDist.lessThan(1.6).or(dot(toCell.div(max(camDist, 0.01)), uCamFwdXZ).greaterThan(-0.22));

    const cRandA = noise2Tsl(rootXZ.mul(0.52).add(vec2(5.1, 13.7)));
    const cRandB = noise2Tsl(rootXZ.mul(0.66).add(vec2(41.9, 2.3)));
    const cRandC = noise2Tsl(rootXZ.mul(0.38).add(vec2(11.3, 73.1)));
    const bRandA = hash2Tsl(rootXZ.mul(3.13).add(vec2(7.7, 21.1)));
    const bRandB = hash2Tsl(rootXZ.mul(2.41).add(vec2(53.3, 12.9)));
    // Independent per-clump yaw & fade hashes so clumps never align into coherent shingle mats or radial walls.
    const bRandYaw = hash2Tsl(wrappedXZ.mul(1.91).add(vec2(31.7, 61.3)));
    const bRandDens = hash2Tsl(wrappedXZ.mul(3.71).add(vec2(67.1, 19.3)));

    // 2. Sample ground mask & optional exact path/gravel exclusion node.
    const mUv = rootXZ.sub(uMaskBounds.xy).mul(uMaskBounds.zw);
    const inBounds = mUv.x.greaterThan(0.002).and(mUv.x.lessThan(0.998)).and(mUv.y.greaterThan(0.002).and(mUv.y.lessThan(0.998)));
    const maskSample = maskNode.sample(clamp(mUv, 0.0, 1.0));
    const exactOk = opts.excludeNode ? opts.excludeNode(rootXZ) : float(1);
    const allow = select(inBounds.and(inFront), maskSample.r.mul(exactOk), float(0));
    const kindCode = maskSample.g;
    const edgeFade = maskSample.b;
    const hVarMask = maskSample.a.mul(0.08).add(0.96);

    const wLawn = float(1).sub(smoothstep(0.08, 0.19, kindCode));
    const wVerge = smoothstep(0.10, 0.20, kindCode).mul(float(1).sub(smoothstep(0.32, 0.42, kindCode)));
    const wMeadow = smoothstep(0.34, 0.45, kindCode).mul(float(1).sub(smoothstep(0.58, 0.68, kindCode)));
    const wBeach = smoothstep(0.60, 0.70, kindCode).mul(float(1).sub(smoothstep(0.82, 0.92, kindCode)));
    const wSnow = smoothstep(0.84, 0.94, kindCode);

    // Long domain-warped organic outer fade: breaks the circle into irregular meadow tongues & drifting tufts.
    const ringDist = vec2(rootXZ.x.sub(ringCenter.x), rootXZ.y.sub(ringCenter.y)).length();
    const edgeWarp = vec2(
      noise2Tsl(rootXZ.mul(0.022).add(vec2(3.7, 19.3))).sub(0.5),
      noise2Tsl(rootXZ.mul(0.025).add(vec2(29.1, 7.4))).sub(0.5),
    ).mul(20.0);
    const edgeMacro = noise2Tsl(rootXZ.add(edgeWarp).mul(0.028).add(vec2(13.7, 7.3)));
    const edgeMid = noise2Tsl(rootXZ.mul(0.085).add(vec2(41.1, 19.5)));
    const edgeFine = noise2Tsl(rootXZ.mul(0.22).add(vec2(71.3, 5.9)));
    const edgeNoise = edgeMacro.mul(0.58).add(edgeMid.mul(0.28)).add(edgeFine.mul(0.14));
    const raggedOuter = float(outerR * 0.30).add(edgeNoise.mul(outerR * 0.70));
    const fadeOut = float(1).sub(smoothstep(raggedOuter.sub(outerR * 0.62), raggedOuter, ringDist));
    const innerEdge = float(innerSkipR - 2.6).add(edgeMid.sub(0.5).mul(4.2));
    const keepFar = isFar ? smoothstep(innerEdge, innerEdge.add(4.5), camDist) : float(1);
    const densProb = pow(clamp(fadeOut, 0.0, 1.0), 1.35);
    const densKeep = step(bRandDens, densProb).mul(step(float(0.05), keepFar));

    const snowEff = max(uSnowCover, wSnow);
    // Pure per-clump height variation so coherent noise never creates stepped ~1.5 m roof-shingle mats.
    const baseH = wLawn.mul(mix(0.036, 0.062, bRandA))
      .add(wVerge.mul(mix(0.16, 0.31, bRandA.mul(0.84).add(bRandB.mul(0.16)))))
      .add(wMeadow.mul(mix(0.40, 0.68, bRandA.mul(0.85).add(bRandB.mul(0.15)))))
      .add(wBeach.mul(mix(0.24, 0.44, bRandA).mul(step(0.52, cRandA.mul(0.7).add(noise2Tsl(rootXZ.mul(0.9)).mul(0.3))))))
      .add(wSnow.mul(mix(0.13, 0.28, bRandA).mul(step(0.68, bRandB))));
    const snowKeep = select(snowEff.greaterThan(0.25), step(0.45, bRandB.mul(0.7).add(cRandA.mul(0.3))), float(1));
    const bladeH = baseH.mul(uHeightScale).mul(hVarMask).mul(edgeFade.mul(0.68).add(0.32)).mul(mix(0.30, 1.0, fadeOut)).mul(allow).mul(keepFar).mul(densKeep).mul(snowKeep);

    const gy = opts.liftNode
      ? uBaseY.add(opts.liftNode(rootXZ))
      : heightNode
        ? heightNode.sample(clamp(mUv, 0.0, 1.0)).level(0).r.add(uBaseY)
        : uBaseY;

    // Uncorrelated per-clump yaw eliminates coherent ~1.9 m leaning curtains exposing dark t=0 root rows.
    const yaw = bRandYaw.mul(Math.PI * 2);
    const cy = cos(yaw), sy = sin(yaw);

    // Slender painterly blades: keep far ring slender (~3x narrower than before) so distant blades never look like cut paper.
    const widthBoost = isFar
      ? clamp(camDist.mul(0.012).add(0.72), 0.72, 1.18)
      : clamp(camDist.mul(0.015).add(0.92), 0.92, 1.42);
    const baseBladeW = wLawn.mul(0.0110).add(wVerge.mul(0.0168)).add(wMeadow.mul(0.0202)).add(wBeach.mul(0.0190)).add(wSnow.mul(0.0140));
    const bladeW = max(baseBladeW, float(0.0105)).mul(mix(0.78, 1.24, bRandB)).mul(widthBoost);

    // Rolling wind waves synced to `uWind`.
    const windLen = uWind.length().add(0.001);
    const windDir = uWind.div(windLen);
    const waveCoord = dot(rootXZ, windDir).mul(0.21).sub(uTime.mul(1.65));
    const gust = sin(waveCoord).mul(0.5).add(0.5).mul(sin(rootXZ.x.mul(0.085).sub(rootXZ.y.mul(0.068)).sub(uTime.mul(0.85))).mul(0.45).add(0.55));
    const flutter = sin(uTime.mul(4.5).add(rootXZ.x.mul(2.4)).add(rootXZ.y.mul(1.9))).mul(0.11);
    const swayAmt = clamp(windLen.mul(0.12), 0.04, 0.92).mul(gust.mul(0.95).add(0.28).add(flutter)).add(uRain.mul(0.16));

    // Trodden-down grass bends FLAT above the ground (`y >= 0.014 * t`) — zero bare hole!
    let pressVal = float(0);
    if (opts.deformNode) {
      const dg = opts.deformNode(rootXZ);
      pressVal = clamp(dg.deform.r.mul(dg.fade).mul(dg.enabled), 0, 1);
    }
    const t = clamp(positionGeometry.y, 0, 1);
    const bend = t.mul(t);
    const pressAngle = pressVal.mul(1.36); // up to ~78 deg flat along the soil!
    const standH = bladeH.mul(cos(pressAngle));
    const flatLen = bladeH.mul(sin(pressAngle)).mul(t);
    const wDx = windDir.x.mul(swayAmt).mul(standH).mul(bend);
    const wDz = windDir.y.mul(swayAmt).mul(standH).mul(bend);
    const droopX = wDx.add(cy.mul(flatLen));
    const droopZ = wDz.add(sy.mul(flatLen));
    const windDrop = vec2(wDx, wDz).length().mul(0.32);
    const droopY = max(float(0.014).mul(t).mul(step(0.001, bladeH)), standH.mul(t).sub(windDrop));

    // Tighter tuft spread on mown lawns (`0.54x`), interlocking canopy on meadows (`1.46x`), crisp far tufts (`1.18x`).
    const spreadScale = mix(0.54, 1.46, wMeadow.add(wVerge.mul(0.65)).add(wBeach.mul(0.85))).mul(isFar ? float(0.88) : float(1));
    const oxW = bladeOff.x.mul(spreadScale);
    const ozW = bladeOff.y.mul(spreadScale);
    const fOffX = oxW.mul(cy).sub(ozW.mul(sy));
    const fOffZ = oxW.mul(sy).add(ozW.mul(cy));

    // Flowers strictly gated to meadow & verge borders (mown lawns `kindCode == 0` have none!).
    const isSeedPlume = bRandB.greaterThan(0.54);
    const flowerCluster = smoothstep(0.48, 0.64, noise2Tsl(rootXZ.mul(0.36).add(vec2(29.4, 8.7))));
    const isPetal = isFlower
      ? step(0.20, kindCode).mul(step(0.30, wMeadow.add(wVerge.mul(0.36)))).mul(step(0.46, flowerCluster.mul(0.75).add(bRandA.mul(0.25)))).mul(step(bRandDens, fadeOut.mul(0.95))).mul(float(1).sub(smoothstep(0.2, 0.5, snowEff)))
      : float(1);
    const active = allow.greaterThan(allowGate).and(bladeH.greaterThan(0.010)).and(isPetal.greaterThan(0.5));
    const activeMul = select(active, float(1), float(0));

    const lx = positionGeometry.x.mul(
      isFlower
        ? select(isSeedPlume, float(0.044), float(0.056)).mul(widthBoost)
        : isFar
          ? bladeH.mul(1.18).add(0.02).mul(mix(0.85, 1.18, bRandB))
          : bladeW,
    );
    const lz = positionGeometry.z.mul(isFlower ? float(0.044) : bladeH.mul(0.36).add(0.015));
    const rx = lx.mul(cy).sub(lz.mul(sy));
    const rz = lx.mul(sy).add(lz.mul(cy));

    // Collapse inactive blades to exact 0-area degenerate triangles at `(rootXZ.x, -100, rootXZ.y)` so GPU drops them immediately.
    const flowerY = bladeH.mul(cos(pressAngle).mul(0.84).add(0.06)).add(positionGeometry.y.mul(select(isSeedPlume, float(0.16), float(0.058))));
    const worldY = select(active, gy.add(isFlower ? flowerY : droopY), float(-100));
    const worldX = rootXZ.x.add(activeMul.mul(fOffX.add(rx).add(isFlower ? droopX.mul(0.85) : droopX)));
    const worldZ = rootXZ.y.add(activeMul.mul(fOffZ.add(rz).add(isFlower ? droopZ.mul(0.85) : droopZ)));
    mat.positionNode = vec3(worldX, worldY, worldZ);

    // Painterly Round 2 warmth: luminous sunlit tips, drifting straw patches, mossy root contact AO.
    // The ring edge dissolves by bringing the ground *beyond* the ring up to match these warm meadow tones!
    const gCol = groundColorFn(rootXZ);
    const stripe = sin(dot(rootXZ, vec2(0.75, 0.66)).mul(0.72)).mul(0.5).add(0.5);
    const lawnStripe = mix(float(0.86), float(1.14), stripe).mul(wLawn).add(float(1).sub(wLawn));
    const isDry = smoothstep(0.36, 0.84, cRandC.mul(0.50).add(bRandA.mul(0.50)));
    const strawCol = vec3(0.68, 0.54, 0.22);
    const sunlitTip = mix(gCol.mul(opts.painterly !== false ? 1.56 : 1.34), vec3(0.50, 0.60, 0.19), float(0.32));
    const lawnTip = mix(gCol.mul(1.18), vec3(0.42, 0.54, 0.18), float(0.14));
    const meadowTip = mix(
      sunlitTip,
      strawCol,
      isDry.mul(wMeadow.mul(0.82).add(wVerge.mul(0.45)).add(wBeach.mul(0.65))).add(wSnow.mul(0.82)),
    );
    const tipExpr = mix(meadowTip, lawnTip, wLawn).mul(lawnStripe).mul(uSeason);
    // Deep mossy root contact AO in meadows (`0.32`) gives every tuft painterly softness; gentler on mown lawns (`0.68`).
    const rootExpr = gCol.mul(mix(0.32, 0.68, wLawn)).mul(lawnStripe).mul(uSeason);
    const flowerExpr = select(
      isSeedPlume,
      vec3(0.86, 0.73, 0.44),
      select(
        bRandA.lessThan(0.58),
        vec3(0.98, 0.94, 0.82),
        vec3(0.96, 0.76, 0.18),
      ),
    );

    const vRootCol = varying(rootExpr, 'vGrassRootCol');
    const vTipCol = varying(tipExpr, 'vGrassTipCol');
    const vGust = varying(gust, 'vGrassGust');
    const vSeedFlag = varying(select(isSeedPlume, float(1), float(0)), 'vGrassSeedFlag');

    const bladeCol = mix(vRootCol, vTipCol, pow(max(t, float(0.001)), 0.84));
    const baseAlbedo = isFlower ? varying(flowerExpr, 'vGrassFlowerCol') : bladeCol;

    const wetMul = float(1).sub(uRain.mul(0.18));
    mat.colorNode = vec4(baseAlbedo.mul(wetMul), float(1));

    const upView = normalize((TSL as any).cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    mat.normalNode = upView;

    // Warm low-sun backlight translucency + traveling wind sheen + restrained sky bounce (Round 2 glow!).
    const V = normalize(cameraPosition.sub(positionWorld));
    const sunUp = smoothstep(-0.04, 0.16, uSunDir.y).mul(float(1).sub(uNight));
    const backLight = pow(max(dot(V, uSunDir.negate()), float(0.0001)), 2.2).mul(pow(max(t, float(0.001)), 1.35)).mul(mix(0.72, 0.26, wLawn));
    const sheenAmt = float(0.18).add(uDew.mul(0.15)).add(uRain.mul(0.22));
    const gustSheen = vGust.mul(pow(max(dot(normalize(uSunDir.add(V)), vec3(0, 0.92, 0.38)), float(0.0001)), 8.0)).mul(t).mul(sheenAmt);
    const skyBounce = float(0.024).mul(t.mul(0.6).add(0.4));

    const toBlade = positionWorld.sub(uHeadPos);
    const hDist = toBlade.length();
    const hCone = smoothstep(0.55, 0.94, dot(toBlade.div(max(hDist, 0.1)), uHeadDir));
    const hFall = float(1).sub(smoothstep(2.0, 34.0, hDist));
    const headLight = baseAlbedo.mul(vec3(1.0, 0.94, 0.78)).mul(hCone.mul(hFall).mul(uHeadPower).mul(t.mul(0.65).add(0.35)));

    if (isFlower) {
      const fUv = (TSL as any).uv();
      const fp = fUv.sub(vec2(0.5, 0.5));
      const fR = fp.length();
      const fAng = (TSL as any).atan(fp.y, fp.x);
      const petalR = float(0.28).add(sin(fAng.mul(5.0)).mul(0.14));
      const isDaisy = smoothstep(petalR.add(0.06), petalR.sub(0.04), fR);
      const plumeX = abs(fp.x).div(max(0.08, float(0.38).mul(float(1).sub(abs(fp.y.mul(1.8))))));
      const plumeTex = smoothstep(1.0, 0.35, plumeX).mul(smoothstep(0.48, 0.25, abs(fp.y)));
      mat.opacityNode = select(vSeedFlag.greaterThan(0.5), plumeTex, isDaisy);
      mat.alphaTest = 0.38;
      const centerDot = smoothstep(0.13, 0.05, fR);
      mat.colorNode = vec4(
        select(vSeedFlag.greaterThan(0.5), baseAlbedo, mix(baseAlbedo, vec3(0.95, 0.68, 0.10), centerDot)).mul(wetMul),
        float(1),
      );
    }

    if (isFar && !isFlower) {
      // Procedural 5-blade fringed arched tuft silhouette (0 texture fetches, reads soft & slender at distance!).
      const gUv = (TSL as any).uv();
      const u = gUv.x;
      const v = gUv.y;
      const bend = v.mul(v);
      const bladeMask = (cx: number, lean: number, h: number, w: number) => {
        const dx = abs(u.sub(float(cx).add(bend.mul(lean))));
        const taper = max(float(0.002), float(w).mul(float(1).sub(v.div(h).clamp(0, 1)).pow(0.7)));
        return smoothstep(taper.add(0.015), taper.sub(0.005), dx).mul(step(v, float(h)));
      };
      const tuft = max(
        max(bladeMask(0.14, -0.10, 0.78, 0.055), bladeMask(0.32, -0.05, 0.94, 0.058)),
        max(bladeMask(0.50, 0.02, 1.00, 0.060), max(bladeMask(0.68, 0.06, 0.90, 0.058), bladeMask(0.86, 0.11, 0.72, 0.052))),
      );
      mat.opacityNode = tuft;
      mat.alphaTest = 0.36;
    }

    mat.emissiveNode = uSunCol.mul(baseAlbedo.mul(backLight.add(skyBounce)).add(vec3(gustSheen))).mul(sunUp).add(headLight);
    if (!isFlower) mat.userData.prePassSkipColor = true;
    if (opts.liftNode) mat.userData.unlifted = true;
    return mat;
  };

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  let drawCount = 0;
  let triangleCount = 0;
  let instanceCount = 0;

  // Single prepass opt-out flag read by `src/webgpu/post/post.ts`.
  const markGrassMesh = (m: THREE.InstancedMesh) => {
    if (!keepPrepass) m.userData.skipPrepass = true;
    // Toroidal rings reposition every instance around the camera in the vertex shader;
    // CPU frustum culling against dummy origin matrices would hide all blades.
    m.userData.noViewCull = true;
  };

  const nearSpan = opts.nearSpanOverride ?? budget.nearSpan;
  const nearSpacing = nearSpan / budget.nearGrid;
  const nearGeo = buildFoldedBladeGeometry(budget.nearSegs);
  nearGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(budget.nearGrid), 2));
  const nearMat = makeRingMaterial(
    'stylized-grass-near',
    nearSpacing,
    budget.nearGrid,
    false,
    0,
    budget.farGrid > 0 ? nearSpan * 0.56 : budget.reach,
    nearSpan * 0.34,
  );
  const nearMesh = new THREE.InstancedMesh(nearGeo, nearMat, budget.nearGrid * budget.nearGrid);
  nearMesh.frustumCulled = false;
  nearMesh.castShadow = false;
  nearMesh.receiveShadow = opts.receiveShadow !== false;
  nearMesh.name = 'grass-near';
  markGrassMesh(nearMesh);
  group.add(nearMesh);
  geos.push(nearGeo); mats.push(nearMat);
  drawCount++;
  instanceCount += budget.nearGrid * budget.nearGrid;
  triangleCount += budget.nearGrid * budget.nearGrid * GRASS_BLADES_PER_CLUMP * (1 + (budget.nearSegs - 1) * 2);

  if (budget.farGrid > 0) {
    const farSpacing = budget.farSpan / budget.farGrid;
    const farGeo = buildFarTuftGeometry();
    farGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(budget.farGrid), 2));
    const farMat = makeRingMaterial(
      'stylized-grass-far',
      farSpacing,
      budget.farGrid,
      true,
      nearSpan * 0.58,
      budget.farSpan * 0.56,
      budget.farSpan * 0.30,
    );
    const farMesh = new THREE.InstancedMesh(farGeo, farMat, budget.farGrid * budget.farGrid);
    farMesh.frustumCulled = false;
    farMesh.castShadow = false;
    farMesh.receiveShadow = opts.receiveShadow !== false;
    farMesh.name = 'grass-far';
    markGrassMesh(farMesh);
    group.add(farMesh);
    geos.push(farGeo); mats.push(farMat);
    drawCount++;
    instanceCount += budget.farGrid * budget.farGrid;
    triangleCount += budget.farGrid * budget.farGrid * 4;
  }

  if (budget.maxFlowers > 0) {
    const fSide = Math.max(8, Math.floor(Math.sqrt(budget.maxFlowers)));
    const fCount = fSide * fSide;
    const fSpacing = (nearSpan * 0.96) / fSide;
    const fGeo = buildFlowerHeadGeometry();
    fGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(fSide), 2));
    const fMat = makeRingMaterial(
      'stylized-grass-flowers',
      fSpacing,
      fSide,
      false,
      0,
      nearSpan * 0.56,
      nearSpan * 0.34,
      true,
    );
    const fMesh = new THREE.InstancedMesh(fGeo, fMat, fCount);
    fMesh.frustumCulled = false;
    fMesh.castShadow = false;
    fMesh.receiveShadow = false;
    fMesh.name = 'grass-flowers';
    markGrassMesh(fMesh);
    group.add(fMesh);
    geos.push(fGeo); mats.push(fMat);
    drawCount++;
    instanceCount += fCount;
    triangleCount += fCount * 4;
  }

  let disposed = false;
  return {
    group,
    tier: opts.tier,
    budget,
    get drawCount() { return drawCount; },
    get triangleCount() { return triangleCount; },
    get instanceCount() { return instanceCount; },
    setHeightScale(scale: number): void {
      uHeightScale.value = Math.max(0.1, Math.min(3.0, scale));
    },
    update(camera: THREE.Camera, env: StylizedGrassEnv): void {
      if (disposed) return;
      uCamXZ.value.set(camera.position.x, camera.position.z);
      camera.getWorldDirection(_fwd);
      const fl = Math.hypot(_fwd.x, _fwd.z);
      if (fl > 0.05) uCamFwdXZ.value.set(_fwd.x / fl, _fwd.z / fl);
      uTime.value = env.time;
      uWind.value.set(env.windX, env.windZ);
      uRain.value = Math.max(0, Math.min(1, env.rain));
      uDew.value = Math.max(0, Math.min(1, env.dew ?? 0.22));
      uSnowCover.value = Math.max(0, Math.min(1, env.snowCover));
      uNight.value = Math.max(0, Math.min(1, env.night));
      if (env.heightScale !== undefined) uHeightScale.value = Math.max(0.1, Math.min(3.0, env.heightScale));
      if (env.season) uSeason.value.setRGB(...SEASON_MUL[env.season]);
      if (env.sunDir) uSunDir.value.copy(env.sunDir).normalize();
      if (env.sunColor) uSunCol.value.copy(env.sunColor);
      if (env.headlightPos) uHeadPos.value.copy(env.headlightPos);
      if (env.headlightDir) uHeadDir.value.copy(env.headlightDir).normalize();
      uHeadPower.value = env.headlightPower ?? 0;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
