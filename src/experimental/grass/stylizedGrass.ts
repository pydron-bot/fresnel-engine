/**
 * Fresnel Engine — Stylized Standing Grass (`src/experimental/grass/stylizedGrass.ts`).
 *
 * Round 2 (Job 101): high-density forward-biased rings (`150–400+ blades/m²` near the eye),
 * 5-blade sculptural clumps with true metre tuft spread (separate from slender blade width),
 * behind-camera culling, depth-prepass opt-out, meadow wildflowers & feathery seed plumes,
 * low-sun warm translucency, deep root contact AO, wind waves, 5 grass kinds, and `ReactingGround` bending.
 *
 * Zero CPU work & zero allocations per frame: fixed toroidal slots snap strictly to integer world cells
 * inside the vertex shader, keyed to world-space hashes so blades never crawl or pop while driving.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  abs, attribute, cameraPosition, clamp, cos, dot, float, floor, fract, max, min, mix, normalize,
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
 * Forward-biased concentrated rings deliver `200–420+ blades/m²` right in front of the camera
 * within the exact triangle caps (`phone <= 45k`, `high <= 400k`, `ultra <= 900k`).
 * On `phone`, `8 m` of lush dense grass replaces `18 m` of sparse sticks.
 */
export const GRASS_TIER_BUDGETS: Record<GrassTier, GrassTierBudget> = {
  phone:  { reach: 8,  nearSpan: 11, nearGrid: 90,  nearSegs: 1, farGrid: 0,   farSpan: 0,  maxFlowers: 0,    maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.6 },
  low:    { reach: 10, nearSpan: 13, nearGrid: 94,  nearSegs: 1, farGrid: 0,   farSpan: 0,  maxFlowers: 0,    maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.8 },
  medium: { reach: 30, nearSpan: 15, nearGrid: 95,  nearSegs: 2, farGrid: 90,  farSpan: 44, maxFlowers: 900,  maxDraws: 4,  maxTris: 180_000, gpuBudgetMs: 1.2 },
  high:   { reach: 45, nearSpan: 16, nearGrid: 138, nearSegs: 2, farGrid: 145, farSpan: 56, maxFlowers: 2100, maxDraws: 6,  maxTris: 400_000, gpuBudgetMs: 1.5 },
  ultra:  { reach: 80, nearSpan: 20, nearGrid: 184, nearSegs: 2, farGrid: 270, farSpan: 86, maxFlowers: 4000, maxDraws: 10, maxTris: 900_000, gpuBudgetMs: 2.5 },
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
  /** Optional height lookup texture (`R = y metres`, same world bounds as `mask`) for hilly terrain. */
  heightMap?: THREE.DataTexture | null;
  /** Optional live TSL terrain lift node (`(worldXZ) => deltaY`) — e.g. `WorldLift.liftNode(w, true)`. Marks materials `unlifted` so WorldLift never double-lifts `positionLocal`. */
  liftNode?: ((worldXZ: N) => N) | null;
  /** Optional TSL node returning linear RGB ground colour at `worldXZ` (roots blend into this). */
  groundColorNode?: ((worldXZ: N) => N) | null;
  /** Optional TSL node returning `{ deform, fade, enabled }` from `ReactingGround.sampleDeform`. */
  deformNode?: ((worldXZ: N) => { deform: N; fade: N; enabled: N }) | null;
  /** Override base season tint (default `'Summer'`). */
  season?: GrassSeason;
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
  update(camera: THREE.Camera, env: StylizedGrassEnv): void;
  dispose(): void;
}

const SEASON_MUL: Record<GrassSeason, [number, number, number]> = {
  Spring: [0.94, 1.08, 0.76],
  Summer: [1.02, 1.00, 0.88],
  Autumn: [1.22, 0.86, 0.50],
  Winter: [0.76, 0.78, 0.72],
};

/**
 * Build a lush 5-blade stylized grass clump with SEPARATE metre-scale root offset (`aBladeOff`)
 * and slender tapered width/arch geometry (`position`), so all 5 blades fan organically across
 * a `~0.36 m` tuft footprint instead of collapsing onto one line.
 */
export function buildFoldedBladeGeometry(segments: 1 | 2 | 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvArr: number[] = [];
  const offArr: number[] = [];
  const yawArr: number[] = [];
  const idx: number[] = [];

  // [oxM, ozM, yawRad, hMul, leanMul, wMul] — graceful sweeping fountain arcs (not upright pickets!).
  const blades: readonly [number, number, number, number, number, number][] = [
    [0.00,  0.00,  0.00, 1.00, 0.58, 1.00],
    [-0.14, 0.09,  0.85, 0.88, 0.82, 0.90],
    [0.15,  0.07, -0.78, 0.78, 0.92, 0.86],
    [-0.09, -0.14, 2.35, 0.68, 1.05, 0.84],
    [0.11, -0.12, -2.18, 0.58, 1.15, 0.78],
  ];

  for (const [ox, oz, yaw, hMul, leanMul, wMul] of blades) {
    const baseV = pos.length / 3;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const w = wMul * Math.pow(Math.max(0.001, 1 - t), 0.78);
      const arch = t * t * leanMul;
      const y = t * hMul;
      const push = (lx: number, ly: number, lz: number, nx: number, ny: number, nz: number, u: number) => {
        pos.push(lx * cy - lz * sy, ly, lx * sy + lz * cy);
        nrm.push(nx, ny, nz);
        uvArr.push(u, t);
        offArr.push(ox, oz);
        yawArr.push(yaw);
      };
      if (i < segments) {
        push(-w, y, arch, -0.14, 0.96, 0.22, 0);
        push(w, y, arch, 0.14, 0.96, 0.22, 1);
      } else {
        push(0, y, arch, 0, 0.98, 0.18, 0.5);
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
 * Tiny stylized wildflower / feathery seed-head plume (crossed diamond pair, 4 tris / instance).
 * `uv.y` distinguishes stalk base (`0`) from glowing sunlit petal/plume head (`1`).
 */
function buildFlowerHeadGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array([
    // Quad A (X-plane)
    -0.55, 0.0, 0.0,  0.55, 0.0, 0.0,  0.0, 0.72, 0.04,  0.0, -0.45, -0.04,
    // Quad B (Z-plane crossed for full 360° silhouette!)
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
  const uSunDir = uniform(new THREE.Vector3(-0.35, 0.34, -0.87).normalize());
  const uSunCol = uniform(new THREE.Color(1.0, 0.91, 0.72));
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
    const dry = smoothstep(0.54, 0.84, noise2Tsl(wz.mul(0.12).add(19)));
    return mix(mix(vec3(0.11, 0.23, 0.045), vec3(0.26, 0.34, 0.075), patch), vec3(0.46, 0.37, 0.14), dry.mul(0.48));
  };
  const groundColorFn = opts.groundColorNode ?? defaultGroundColor;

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

    // 1. Forward-biased exact toroidal world wrapping -> ~2.6x more blades/m² inside the camera view, zero crawling!
    const ringCenter = uCamXZ.add(uCamFwdXZ.mul(fwdBias));
    const baseXZ = slot.mul(spacing);
    const wrappedXZ = floor(ringCenter.add(span * 0.5).sub(baseXZ).div(span)).mul(span).add(baseXZ);
    const jx = hash2Tsl(wrappedXZ.mul(1.73).add(vec2(17.3, 9.1))).sub(0.5).mul(spacing * 0.94);
    const jz = hash2Tsl(wrappedXZ.mul(2.31).add(vec2(3.7, 29.5))).sub(0.5).mul(spacing * 0.94);
    const rootXZ = wrappedXZ.add(vec2(jx, jz));

    // Skip cells strictly behind the camera (dot < -0.25 beyond 1.6 m) so GPU rasterizes only visible grass!
    const toCell = rootXZ.sub(uCamXZ);
    const camDist = toCell.length();
    const inFront = camDist.lessThan(1.6).or(dot(toCell.div(max(camDist, 0.01)), uCamFwdXZ).greaterThan(-0.25));

    // Smooth continuous organic clumps (eliminates 1.3 m square step blocks completely!).
    const cRandA = noise2Tsl(rootXZ.mul(0.55).add(vec2(5.1, 13.7)));
    const cRandB = noise2Tsl(rootXZ.mul(0.68).add(vec2(41.9, 2.3)));
    const cRandC = noise2Tsl(rootXZ.mul(0.42).add(vec2(11.3, 73.1)));
    const bRandA = hash2Tsl(rootXZ.mul(3.13).add(vec2(7.7, 21.1)));
    const bRandB = hash2Tsl(rootXZ.mul(2.41).add(vec2(53.3, 12.9)));

    // 2. Sample ground mask (R=allow, G=kind, B=edgeFade, A=heightScale)
    const mUv = rootXZ.sub(uMaskBounds.xy).mul(uMaskBounds.zw);
    const inBounds = mUv.x.greaterThan(0.002).and(mUv.x.lessThan(0.998)).and(mUv.y.greaterThan(0.002)).and(mUv.y.lessThan(0.998));
    const maskSample = maskNode.sample(clamp(mUv, 0.0, 1.0));
    const allow = select(inBounds.and(inFront), maskSample.r, float(0));
    const kindCode = maskSample.g;
    const edgeFade = maskSample.b;
    const hVarMask = maskSample.a.mul(0.5).add(0.75);

    const wLawn = float(1).sub(smoothstep(0.08, 0.19, kindCode));
    const wVerge = smoothstep(0.10, 0.20, kindCode).mul(float(1).sub(smoothstep(0.32, 0.42, kindCode)));
    const wMeadow = smoothstep(0.34, 0.45, kindCode).mul(float(1).sub(smoothstep(0.58, 0.68, kindCode)));
    const wBeach = smoothstep(0.60, 0.70, kindCode).mul(float(1).sub(smoothstep(0.82, 0.92, kindCode)));
    const wSnow = smoothstep(0.84, 0.94, kindCode);

    // Distance fade against ringCenter so forward-shifted rings never clip ahead of the camera!
    const ringDist = vec2(rootXZ.x.sub(ringCenter.x), rootXZ.y.sub(ringCenter.y)).length();
    const fadeOut = float(1).sub(smoothstep(outerR * 0.56, outerR, ringDist));
    const keepFar = isFar
      ? smoothstep(innerSkipR - 3.2, innerSkipR + 2.4, camDist.add(bRandB.sub(0.5).mul(3.0)))
      : float(1);
    const densKeep = step(bRandA.mul(0.88), fadeOut.mul(1.32));

    const snowEff = max(uSnowCover, wSnow);
    const baseH = wLawn.mul(mix(0.045, 0.075, bRandA))
      .add(wVerge.mul(mix(0.16, 0.34, cRandB.mul(0.55).add(bRandA.mul(0.45)))))
      .add(wMeadow.mul(mix(0.42, 0.72, cRandB.mul(0.60).add(bRandA.mul(0.40)))))
      .add(wBeach.mul(mix(0.24, 0.44, cRandB).mul(step(0.54, cRandA.mul(0.7).add(noise2Tsl(rootXZ.mul(0.9)).mul(0.3))))))
      .add(wSnow.mul(mix(0.14, 0.30, bRandA).mul(step(0.68, bRandB))));
    const snowKeep = select(snowEff.greaterThan(0.25), step(0.45, bRandB.mul(0.7).add(cRandA.mul(0.3))), float(1));
    const bladeH = baseH.mul(hVarMask).mul(edgeFade.mul(0.70).add(0.30)).mul(fadeOut).mul(allow).mul(keepFar).mul(densKeep).mul(snowKeep);

    const gy = opts.liftNode
      ? uBaseY.add(opts.liftNode(rootXZ))
      : heightNode
        ? heightNode.sample(clamp(mUv, 0.0, 1.0)).level(0).r.add(uBaseY)
        : uBaseY;

    // Clump shared direction + individual blade wobble so tufts sweep organically like windblown silk!
    const yaw = cRandA.mul(Math.PI * 2).add(bRandB.sub(0.5).mul(0.78));
    const cy = cos(yaw), sy = sin(yaw);

    // Slender sweeping ribbons near the eye; wider fuller blades farther out so coverage stays velvety!
    const widthBoost = isFar
      ? clamp(camDist.mul(0.042).add(1.35), 1.35, 2.75)
      : clamp(camDist.mul(0.016).add(0.92), 0.92, 1.48);
    const baseBladeW = wLawn.mul(0.018).add(wVerge.mul(0.020)).add(wMeadow.mul(0.022)).add(wBeach.mul(0.022)).add(wSnow.mul(0.017));
    const bladeW = max(baseBladeW, float(0.017)).mul(mix(0.78, 1.24, bRandB)).mul(widthBoost);

    // Shared rolling wind wave (sweeps graceful meadow clusters smoothly with the breeze!)
    const windLen = uWind.length().add(0.001);
    const windDir = uWind.div(windLen);
    const waveCoord = dot(rootXZ, windDir).mul(0.21).sub(uTime.mul(1.65));
    const gust = sin(waveCoord).mul(0.5).add(0.5).mul(sin(rootXZ.x.mul(0.085).sub(rootXZ.y.mul(0.068)).sub(uTime.mul(0.85))).mul(0.45).add(0.55));
    const flutter = sin(uTime.mul(4.5).add(rootXZ.x.mul(2.4)).add(rootXZ.y.mul(1.9))).mul(0.11);
    const swayAmt = clamp(windLen.mul(0.12), 0.24, 0.92).mul(gust.mul(0.95).add(0.32).add(flutter)).add(uRain.mul(0.18));

    // Optional tire & foot bending from `ReactingGround`
    let pressVal = float(0);
    if (opts.deformNode) {
      const dg = opts.deformNode(rootXZ);
      pressVal = clamp(dg.deform.r.mul(dg.fade).mul(dg.enabled), 0, 1);
    }
    const standH = bladeH.mul(float(1).sub(pressVal.mul(0.86)));
    const flatPush = pressVal.mul(bladeH).mul(0.85);

    const t = clamp(positionGeometry.y, 0, 1);
    const bend = t.mul(t);
    const droopX = windDir.x.mul(swayAmt).mul(standH).add(cy.mul(flatPush)).mul(bend);
    const droopZ = windDir.y.mul(swayAmt).mul(standH).add(sy.mul(flatPush)).mul(bend);
    const droopY = standH.mul(t).sub(vec2(droopX, droopZ).length().mul(0.38));

    // Separate metre-scale clump fan offset (`bladeOff`) from blade ribbon width (`bladeW`)!
    const spreadScale = mix(0.68, 1.48, wMeadow.add(wVerge.mul(0.65)).add(wBeach.mul(0.85))).mul(isFar ? float(1.45) : float(1));
    const oxW = bladeOff.x.mul(spreadScale);
    const ozW = bladeOff.y.mul(spreadScale);
    const fOffX = oxW.mul(cy).sub(ozW.mul(sy));
    const fOffZ = oxW.mul(sy).add(ozW.mul(cy));

    // Wildflowers (daisies/buttercups) & feathery golden seed plumes clustered naturally in drifting patches!
    const isSeedPlume = bRandB.greaterThan(0.52);
    const flowerCluster = smoothstep(0.46, 0.62, noise2Tsl(rootXZ.mul(0.38).add(vec2(29.4, 8.7))));
    const isPetal = isFlower
      ? step(0.38, wMeadow.add(wVerge.mul(0.45))).mul(step(0.42, flowerCluster.mul(0.75).add(bRandA.mul(0.25)))).mul(float(1).sub(smoothstep(0.2, 0.5, snowEff)))
      : float(1);
    const finalH = select(allow.greaterThan(0.55).and(standH.greaterThan(0.018)).and(isPetal.greaterThan(0.5)), standH, float(0));

    const lx = positionGeometry.x.mul(isFlower ? select(isSeedPlume, float(0.048), float(0.062)).mul(widthBoost) : isFar ? bladeW.mul(1.38) : bladeW);
    const lz = positionGeometry.z.mul(isFlower ? float(0.048) : bladeH.mul(0.48).add(0.05));
    const rx = lx.mul(cy).sub(lz.mul(sy));
    const rz = lx.mul(sy).add(lz.mul(cy));

    const worldY = isFlower
      ? gy.add(select(finalH.greaterThan(0), finalH.mul(0.82).add(positionGeometry.y.mul(select(isSeedPlume, float(0.18), float(0.065)))), float(-10)))
      : gy.add(select(finalH.greaterThan(0), droopY, float(-10)));
    const worldX = rootXZ.x.add(fOffX).add(rx).add(isFlower ? windDir.x.mul(swayAmt).mul(finalH).mul(0.9) : droopX);
    const worldZ = rootXZ.y.add(fOffZ).add(rz).add(isFlower ? windDir.y.mul(swayAmt).mul(finalH).mul(0.9) : droopZ);
    mat.positionNode = vec3(worldX, worldY, worldZ);

    // Hoist 7-tap fBm ground colour to vertex varyings (zero per-pixel fBm fetches!).
    const gCol = groundColorFn(rootXZ);
    const stripe = sin(dot(rootXZ, vec2(0.75, 0.66)).mul(0.72)).mul(0.5).add(0.5);
    const lawnStripe = mix(float(0.84), float(1.16), stripe).mul(wLawn).add(float(1).sub(wLawn));
    const isDry = smoothstep(0.44, 0.78, cRandC.mul(0.62).add(bRandA.mul(0.38)));
    const strawCol = vec3(0.68, 0.54, 0.22);
    const sunlitTip = mix(gCol.mul(opts.painterly !== false ? 1.62 : 1.38), vec3(0.48, 0.59, 0.18), float(0.34));
    const tipExpr = mix(
      sunlitTip,
      strawCol,
      isDry.mul(wMeadow.mul(0.85).add(wVerge.mul(0.45)).add(wBeach.mul(0.65))).add(wSnow.mul(0.85)),
    ).mul(lawnStripe).mul(uSeason);
    // Deep mossy contact AO at the root makes every sweeping tuft pop cleanly against sunlit tips!
    const rootExpr = gCol.mul(mix(0.30, 0.64, wLawn)).mul(lawnStripe).mul(uSeason);
    const flowerExpr = select(
      isSeedPlume,
      vec3(0.86, 0.73, 0.44),
      select(
        bRandA.lessThan(0.56),
        vec3(0.98, 0.94, 0.80),
        vec3(0.96, 0.76, 0.18),
      ),
    );

    const vRootCol = varying(rootExpr, 'vGrassRootCol');
    const vTipCol = varying(tipExpr, 'vGrassTipCol');
    const vGust = varying(gust, 'vGrassGust');
    const vSeedFlag = varying(select(isSeedPlume, float(1), float(0)), 'vGrassSeedFlag');

    // Guard pow() base >= 0.001 so t == 0 never yields NaN specks in WGSL.
    const bladeCol = mix(vRootCol, vTipCol, pow(max(t, float(0.001)), 0.85));
    const baseAlbedo = isFlower ? varying(flowerExpr, 'vGrassFlowerCol') : bladeCol;

    const wetMul = float(1).sub(uRain.mul(0.20));
    mat.colorNode = vec4(baseAlbedo.mul(wetMul), float(1));

    // Upward-biased view normal keeps DoubleSide back-faces bright & painterly!
    const upView = normalize((TSL as any).cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    mat.normalNode = upView;

    // Warm low-sun backlight translucency + traveling wind sheen + restrained sky bounce so tree shadows carve deep!
    const V = normalize(cameraPosition.sub(positionWorld));
    const sunUp = smoothstep(-0.04, 0.16, uSunDir.y).mul(float(1).sub(uNight));
    const backLight = pow(max(dot(V, uSunDir.negate()), float(0.0001)), 2.2).mul(pow(max(t, float(0.001)), 1.35)).mul(0.76);
    const sheenAmt = float(0.20).add(uDew.mul(0.16)).add(uRain.mul(0.24));
    const gustSheen = vGust.mul(pow(max(dot(normalize(uSunDir.add(V)), vec3(0, 0.92, 0.38)), float(0.0001)), 8.0)).mul(t).mul(sheenAmt);
    const skyBounce = float(0.025).mul(t.mul(0.6).add(0.4));

    const toBlade = positionWorld.sub(uHeadPos);
    const hDist = toBlade.length();
    const hCone = smoothstep(0.55, 0.94, dot(toBlade.div(max(hDist, 0.1)), uHeadDir));
    const hFall = float(1).sub(smoothstep(2.0, 34.0, hDist));
    const headLight = baseAlbedo.mul(vec3(1.0, 0.94, 0.78)).mul(hCone.mul(hFall).mul(uHeadPower).mul(t.mul(0.65).add(0.35)));

    // Delicate procedural alpha cutout for daisy/buttercup 5-petal rosettes & feathery seed-head plumes (zero extra tris!).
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
      // Golden pollen dot in the center of white daisies!
      const centerDot = smoothstep(0.13, 0.05, fR);
      mat.colorNode = vec4(
        select(vSeedFlag.greaterThan(0.5), baseAlbedo, mix(baseAlbedo, vec3(0.95, 0.68, 0.10), centerDot)).mul(wetMul),
        float(1),
      );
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

  const markNoPrepass = (m: THREE.InstancedMesh) => {
    m.userData.noDepthPrepass = true;
    m.userData.skipPrepass = true;
    m.userData.noPrepass = true;
    // Toroidal rings reposition every instance around the camera in the vertex shader;
    // per-instance CPU frustum culling against the origin dummy matrix would hide all blades!
    m.userData.noViewCull = true;
  };

  const nearSpacing = budget.nearSpan / budget.nearGrid;
  const nearGeo = buildFoldedBladeGeometry(budget.nearSegs);
  nearGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(budget.nearGrid), 2));
  const nearMat = makeRingMaterial(
    'stylized-grass-near',
    nearSpacing,
    budget.nearGrid,
    false,
    0,
    budget.farGrid > 0 ? budget.nearSpan * 0.56 : budget.reach,
    budget.nearSpan * 0.34,
  );
  const nearMesh = new THREE.InstancedMesh(nearGeo, nearMat, budget.nearGrid * budget.nearGrid);
  nearMesh.frustumCulled = false;
  nearMesh.castShadow = false;
  nearMesh.receiveShadow = opts.receiveShadow !== false;
  nearMesh.name = 'grass-near';
  markNoPrepass(nearMesh);
  group.add(nearMesh);
  geos.push(nearGeo); mats.push(nearMat);
  drawCount++;
  instanceCount += budget.nearGrid * budget.nearGrid;
  triangleCount += budget.nearGrid * budget.nearGrid * GRASS_BLADES_PER_CLUMP * (1 + (budget.nearSegs - 1) * 2);

  if (budget.farGrid > 0) {
    const farSpacing = budget.farSpan / budget.farGrid;
    const farGeo = buildFoldedBladeGeometry(1);
    farGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(budget.farGrid), 2));
    const farMat = makeRingMaterial(
      'stylized-grass-far',
      farSpacing,
      budget.farGrid,
      true,
      budget.nearSpan * 0.62,
      budget.farSpan * 0.52,
      budget.farSpan * 0.30,
    );
    const farMesh = new THREE.InstancedMesh(farGeo, farMat, budget.farGrid * budget.farGrid);
    farMesh.frustumCulled = false;
    farMesh.castShadow = false;
    farMesh.receiveShadow = opts.receiveShadow !== false;
    farMesh.name = 'grass-far';
    markNoPrepass(farMesh);
    group.add(farMesh);
    geos.push(farGeo); mats.push(farMat);
    drawCount++;
    instanceCount += budget.farGrid * budget.farGrid;
    triangleCount += budget.farGrid * budget.farGrid * GRASS_BLADES_PER_CLUMP;
  }

  if (budget.maxFlowers > 0) {
    const fSide = Math.max(8, Math.floor(Math.sqrt(budget.maxFlowers)));
    const fCount = fSide * fSide;
    const fSpacing = (budget.nearSpan * 0.96) / fSide;
    const fGeo = buildFlowerHeadGeometry();
    fGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(fSide), 2));
    const fMat = makeRingMaterial(
      'stylized-grass-flowers',
      fSpacing,
      fSide,
      false,
      0,
      budget.nearSpan * 0.56,
      budget.nearSpan * 0.34,
      true,
    );
    const fMesh = new THREE.InstancedMesh(fGeo, fMat, fCount);
    fMesh.frustumCulled = false;
    fMesh.castShadow = false;
    fMesh.receiveShadow = false;
    fMesh.name = 'grass-flowers';
    markNoPrepass(fMesh);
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
