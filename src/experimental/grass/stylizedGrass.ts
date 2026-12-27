/**
 * Fresnel Engine — Stylized Standing Grass (`src/experimental/grass/stylizedGrass.ts`).
 *
 * One reusable, world-snapped, zero-per-frame-allocation grass system for WebGPU and WebGL 2 (TSL).
 * Architectural inspiration (ideas only, original code): Ghost of Tsushima GDC 2021 clump/curve/LOD design
 * paired with Fresnel's width-compensated strand thinning and optional `ReactingGround` bending.
 *
 * Key properties:
 *  - **Zero CPU work & zero allocations per frame** when still or driving at 60 km/h: fixed toroidal grid slots
 *    wrap strictly to exact integer world cells inside the vertex shader, keyed to world-space hashes so blades
 *    never crawl, pop, slide, or form a visible camera-following ring.
 *  - **Curved folded blades in clumps**: per-clump direction, height, lean and shade; soft ±36° central fold
 *    normals for painterly sheen highlights; tapered tips.
 *  - **Five kinds**: `'lawn'` (4–7 cm mown stripes), `'verge'` (15–30 cm uneven), `'meadow'` (40–70 cm with
 *    wildflowers, seed heads and dry stalks), `'beach'` (tufts), `'snow'` (single dry stalks).
 *  - **Exact ground-mask & root colour hooks**: reads caller's mask texture (`R = allow, G = kind, B = edgeFade,
 *    A = heightScale`) and optional TSL `groundColorNode` so roots blend invisibly into the painted ground.
 *  - **Reacts to tires & feet** via optional `deformNode` hook (compatible with `ReactingGround.sampleDeform`).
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

/** Exact height ranges (metres) per grass kind (Job 99 spec). */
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
  nearGrid: number;   // nearGrid × nearGrid instances (curved folded blade)
  nearSegs: 1 | 2 | 3;
  farGrid: number;    // farGrid × farGrid instances (1-seg wider blade, 0 to skip)
  maxFlowers: number; // wildflowers / seed-head tufts (0 to skip)
  maxDraws: number;
  maxTris: number;
  gpuBudgetMs: number;
}

export const GRASS_TIER_BUDGETS: Record<GrassTier, GrassTierBudget> = {
  phone:  { reach: 18, nearSpan: 36, nearGrid: 100, nearSegs: 1, farGrid: 0,   maxFlowers: 0,    maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.6 },
  low:    { reach: 24, nearSpan: 44, nearGrid: 115, nearSegs: 1, farGrid: 0,   maxFlowers: 0,    maxDraws: 2,  maxTris: 45_000,  gpuBudgetMs: 0.8 },
  medium: { reach: 34, nearSpan: 32, nearGrid: 100, nearSegs: 2, farGrid: 140, maxFlowers: 900,  maxDraws: 4,  maxTris: 180_000, gpuBudgetMs: 1.2 },
  high:   { reach: 45, nearSpan: 42, nearGrid: 140, nearSegs: 2, farGrid: 240, maxFlowers: 2200, maxDraws: 6,  maxTris: 400_000, gpuBudgetMs: 1.5 },
  ultra:  { reach: 80, nearSpan: 56, nearGrid: 200, nearSegs: 2, farGrid: 380, maxFlowers: 4800, maxDraws: 10, maxTris: 900_000, gpuBudgetMs: 2.5 },
};

/** Number of slender curved blades combined per instanced clump geometry. */
export const GRASS_BLADES_PER_CLUMP = 3;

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
  /** Optional TSL node returning linear RGB ground colour at `worldXZ` (roots blend into this). */
  groundColorNode?: ((worldXZ: N) => N) | null;
  /** Optional TSL node returning `{ deform, fade, enabled }` from `ReactingGround.sampleDeform`. */
  deformNode?: ((worldXZ: N) => { deform: N; fade: N; enabled: N }) | null;
  /** Override base season tint (default `'Summer'`). */
  season?: GrassSeason;
  /** Base ground height `y` when no `heightMap` is provided (default `0`). */
  baseY?: number;
  /** Whether to cast shadows (never recommended for grass; default `false`) / receive shadows (default `true`). */
  receiveShadow?: boolean;
  /** Style hint: Curbside warm painterly tint boost (default `true`). */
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
  /** Car headlight world-space position, forward XZ unit dir, and brightness (`0` when off). */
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
  Spring: [0.92, 1.08, 0.78],
  Summer: [1.00, 1.00, 0.92],
  Autumn: [1.18, 0.86, 0.56],
  Winter: [0.78, 0.80, 0.74],
};

/**
 * Build a lush 3-blade stylized grass clump (1, 2, or 3 vertical segments per curved tapered blade).
 * `position.y` is normalized `0..1` (scaled in shader by exact world-cell kind height!).
 * `position.x` & `position.z` fan three slender curved blades organically around the clump root
 * so close-ups read as sculptural tufts instead of lone fat confetti triangles.
 * Vertex normals bias strongly upward so `DoubleSide` back-faces never turn pitch black in shade.
 */
export function buildFoldedBladeGeometry(segments: 1 | 2 | 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvArr: number[] = [];
  const idx: number[] = [];
  const blades: readonly [number, number, number, number, number, number][] = [
    // [ox, oz, yawRad, hMul, leanMul, wMul] — wide organic tuft spread with slender tapered ribbons!
    [0.0,   0.0,   0.00, 1.00, 0.28, 1.00],
    [-0.55, 0.42,  2.15, 0.84, 0.38, 0.88],
    [0.58, -0.34, -2.05, 0.68, 0.48, 0.82],
  ];
  for (const [ox, oz, yaw, hMul, leanMul, wMul] of blades) {
    const baseV = pos.length / 3;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const w = 0.20 * wMul * Math.pow(1 - t, 0.82);
      const arch = t * t * leanMul;
      const y = t * hMul;
      const push = (lx: number, ly: number, lz: number, nx: number, ny: number, nz: number, u: number) => {
        pos.push(ox + lx * cy - lz * sy, ly, oz + lx * sy + lz * cy);
        nrm.push(nx, ny, nz);
        uvArr.push(u, t);
      };
      if (i < segments) {
        push(-w, y, arch, -0.14, 0.97, 0.20, 0);
        push(w, y, arch, 0.14, 0.97, 0.20, 1);
      } else {
        push(0, hMul, arch, 0, 0.98, 0.18, 0.5);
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
  g.setIndex(idx);
  return g;
}

/** Tiny stylized wildflower / seed-head tuft (4-vertex cross-diamond, 2 tris per instance). */
function buildFlowerHeadGeometry(): THREE.BufferGeometry {
  const pos = new Float32Array([
    -0.5, 0.0, 0.0,  0.5, 0.0, 0.0,  0.0, 0.55, 0.08,  0.0, -0.45, -0.06,
  ]);
  const nrm = new Float32Array([0, 0.85, 0.52, 0, 0.85, 0.52, 0, 0.9, 0.43, 0, 0.9, 0.43]);
  const uvs = new Float32Array([0, 0, 1, 0, 0.5, 1, 0.5, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex([0, 1, 2, 0, 3, 1]);
  return g;
}

/** Deterministic integer-grid local slot attribute `aSlot = (ix, iz)` for toroidal world wrapping. */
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

/** Compute exact wrapped world cell coordinate (exported for unit tests). */
export function wrapToroidalSlot(camCoord: number, slotIndex: number, spacing: number, gridSide: number): number {
  const span = spacing * gridSide;
  const base = slotIndex * spacing;
  const half = span * 0.5;
  const wrapped = Math.floor((camCoord + half - base) / span) * span + base;
  return wrapped;
}

/** Compute exact triangle count for a given tier configuration (exported for budget tests). */
export function grassTierTriangles(tier: GrassTier): { draws: number; tris: number; instances: number } {
  const b = GRASS_TIER_BUDGETS[tier];
  const nearTrisPer = GRASS_BLADES_PER_CLUMP * (1 + (b.nearSegs - 1) * 2);
  const nearInst = b.nearGrid * b.nearGrid;
  const farInst = b.farGrid * b.farGrid;
  const flowers = b.maxFlowers;
  const draws = 1 + (farInst > 0 ? 1 : 0) + (flowers > 0 ? 1 : 0);
  const tris = nearInst * nearTrisPer + farInst * GRASS_BLADES_PER_CLUMP + flowers * 2;
  return { draws, tris, instances: nearInst + farInst + flowers };
}

/** Fast deterministic TSL 2D hash in `[0, 1)`. */
function hash2Tsl(p: N): N {
  const h = sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453123);
  return fract(h);
}

function noise2Tsl(p: N): N {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  const a = hash2Tsl(i);
  const b = hash2Tsl(i.add(vec2(1, 0)));
  const c = hash2Tsl(i.add(vec2(0, 1)));
  const d = hash2Tsl(i.add(vec2(1, 1)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/** Create a reusable stylized grass system backed by a world-space mask & toroidal zero-alloc GPU rings. */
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
  const uTime = uniform(0);
  const uWind = uniform(new THREE.Vector2(2.2, 0.8));
  const uRain = uniform(0);
  const uDew = uniform(0.15);
  const uSnowCover = uniform(0);
  const uNight = uniform(0);
  const uBaseY = uniform(opts.baseY ?? 0);
  const uSunDir = uniform(new THREE.Vector3(0.45, 0.72, 0.42).normalize());
  const uSunCol = uniform(new THREE.Color(1.0, 0.94, 0.82));
  const uSeason = uniform(new THREE.Color(...SEASON_MUL[opts.season ?? 'Summer']));
  const uMaskBounds = uniform(new THREE.Vector4(opts.mask.minX, opts.mask.minZ, 1 / Math.max(1, opts.mask.width), 1 / Math.max(1, opts.mask.depth)));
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
    const patch = noise2Tsl(wz.mul(0.055));
    const dry = smoothstep(0.55, 0.85, noise2Tsl(wz.mul(0.11).add(19)));
    return mix(mix(vec3(0.13, 0.28, 0.06), vec3(0.28, 0.36, 0.09), patch), vec3(0.42, 0.36, 0.16), dry.mul(0.45));
  };
  const groundColorFn = opts.groundColorNode ?? defaultGroundColor;

  const makeRingMaterial = (
    name: string,
    spacing: number,
    gridSide: number,
    isFar: boolean,
    innerSkipR: number,
    outerR: number,
    isFlower = false,
  ): THREE.MeshLambertNodeMaterial => {
    const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
    mat.name = name;
    mat.toneMapped = true;
    const slot = attribute('aSlot', 'vec2');
    const span = spacing * gridSide;

    // 1. Exact toroidal world wrapping -> zero CPU uploads, zero sliding/crawling!
    const baseXZ = slot.mul(spacing);
    const wrappedXZ = floor(uCamXZ.add(span * 0.5).sub(baseXZ).div(span)).mul(span).add(baseXZ);
    const jx = hash2Tsl(wrappedXZ.mul(1.37).add(vec2(17.3, 9.1))).sub(0.5).mul(spacing * 0.88);
    const jz = hash2Tsl(wrappedXZ.mul(1.91).add(vec2(3.7, 29.5))).sub(0.5).mul(spacing * 0.88);
    const rootXZ = wrappedXZ.add(vec2(jx, jz));

    // Deterministic clump coordinates (~1.6 m clumps sharing direction, height & shade!)
    const clumpXZ = floor(rootXZ.div(1.6));
    const cRandA = hash2Tsl(clumpXZ.add(vec2(5.1, 13.7)));
    const cRandB = hash2Tsl(clumpXZ.add(vec2(41.9, 2.3)));
    const cRandC = hash2Tsl(clumpXZ.add(vec2(11.3, 73.1)));
    const bRandA = hash2Tsl(rootXZ.mul(3.13).add(vec2(7.7, 21.1)));
    const bRandB = hash2Tsl(rootXZ.mul(2.41).add(vec2(53.3, 12.9)));

    // 2. Sample ground mask (R=allow, G=kind, B=edgeFade, A=heightScale)
    const mUv = rootXZ.sub(uMaskBounds.xy).mul(uMaskBounds.zw);
    const inBounds = mUv.x.greaterThan(0.002).and(mUv.x.lessThan(0.998)).and(mUv.y.greaterThan(0.002)).and(mUv.y.lessThan(0.998));
    const maskSample = maskNode.sample(clamp(mUv, 0.0, 1.0));
    const allow = select(inBounds, maskSample.r, float(0));
    const kindCode = maskSample.g;
    const edgeFade = maskSample.b;
    const hVarMask = maskSample.a.mul(0.5).add(0.75);

    // Kind weights (0=lawn, 0.25=verge, 0.5=meadow, 0.75=beach, 1.0=snow)
    const wLawn = float(1).sub(smoothstep(0.08, 0.19, kindCode));
    const wVerge = smoothstep(0.10, 0.20, kindCode).mul(float(1).sub(smoothstep(0.32, 0.42, kindCode)));
    const wMeadow = smoothstep(0.34, 0.45, kindCode).mul(float(1).sub(smoothstep(0.58, 0.68, kindCode)));
    const wBeach = smoothstep(0.60, 0.70, kindCode).mul(float(1).sub(smoothstep(0.82, 0.92, kindCode)));
    const wSnow = smoothstep(0.84, 0.94, kindCode);

    // Distance fade & near/far seamless overlap (randomized per-cell discard threshold -> ZERO ring edge!)
    const dCam = positionWorld.xz; void dCam;
    const camDist = vec2(rootXZ.x.sub(uCamXZ.x), rootXZ.y.sub(uCamXZ.y)).length();
    const fadeOut = float(1).sub(smoothstep(outerR * 0.62, outerR, camDist));
    const keepFar = isFar
      ? smoothstep(innerSkipR - 4.5, innerSkipR + 2.5, camDist.add(bRandB.sub(0.5).mul(4.5)))
      : float(1);
    const densKeep = step(bRandA.mul(0.85), fadeOut.mul(1.2));

    // Exact height per kind (metres) + clump/blade variation + snow cover stalks!
    const snowEff = max(uSnowCover, wSnow);
    const baseH = wLawn.mul(mix(0.04, 0.07, bRandA))
      .add(wVerge.mul(mix(0.15, 0.30, cRandB.mul(0.6).add(bRandA.mul(0.4)))))
      .add(wMeadow.mul(mix(0.40, 0.70, cRandB.mul(0.65).add(bRandA.mul(0.35)))))
      .add(wBeach.mul(mix(0.22, 0.42, cRandB).mul(step(0.58, cRandA.mul(0.7).add(noise2Tsl(rootXZ.mul(0.9)).mul(0.3))))))
      .add(wSnow.mul(mix(0.12, 0.28, bRandA).mul(step(0.72, bRandB))));
    // Also thin & flatten meadow slightly when dynamic snow cover falls
    const snowKeep = select(snowEff.greaterThan(0.25), step(0.45, bRandB.mul(0.7).add(cRandA.mul(0.3))), float(1));
    const bladeH = baseH.mul(hVarMask).mul(edgeFade.mul(0.75).add(0.25)).mul(fadeOut).mul(allow).mul(keepFar).mul(densKeep).mul(snowKeep);

    // Optional terrain height map lookup (sample mip 0 explicitly for WebGPU HalfFloat compatibility)
    const gy = heightNode ? heightNode.sample(clamp(mUv, 0.0, 1.0)).level(0).r.add(uBaseY) : uBaseY;

    // Clump shared direction + per-blade spread (never combed!)
    const yaw = cRandA.mul(Math.PI * 2).add(bRandB.sub(0.5).mul(0.95));
    const cy = cos(yaw), sy = sin(yaw);
    const widthBoost = isFar ? clamp(camDist.mul(0.032).add(1.18), 1.2, 2.2) : clamp(camDist.mul(0.012).add(1.0), 1.0, 1.45);
    // Slender tapered blades inside a wider 3-blade tuft footprint (zero fat confetti triangles!).
    const baseBladeW = wLawn.mul(0.052).add(wVerge.mul(0.068)).add(wMeadow.mul(0.082)).add(wBeach.mul(0.072)).add(wSnow.mul(0.048));
    const bladeW = max(baseBladeW, float(0.048)).mul(mix(0.82, 1.22, bRandB)).mul(widthBoost);

    // Shared rolling wind wave (same wave direction & speed as trees!)
    const windLen = uWind.length().add(0.001);
    const windDir = uWind.div(windLen);
    const waveCoord = dot(rootXZ, windDir).mul(0.19).sub(uTime.mul(1.85));
    const gust = sin(waveCoord).mul(0.5).add(0.5).mul(sin(rootXZ.x.mul(0.09).sub(rootXZ.y.mul(0.07)).sub(uTime.mul(0.95))).mul(0.45).add(0.55));
    const flutter = sin(uTime.mul(5.2).add(rootXZ.x.mul(2.1)).add(rootXZ.y.mul(1.7))).mul(0.12);
    const swayAmt = clamp(windLen.mul(0.065), 0.08, 0.55).mul(gust.mul(0.85).add(0.25).add(flutter)).add(uRain.mul(0.14));

    // Optional tire & foot reaction from `ReactingGround`!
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
    const droopY = standH.mul(t).sub(vec2(droopX, droopZ).length().mul(0.28));

    // Flower / seed-head placement sits only on top of tall meadow tufts (otherwise collapsed underground to -10!)
    // Strict `allow > 0.55` threshold keeps grass completely off concrete paths, roads, and sidewalks under LinearFilter.
    const isPetal = isFlower ? step(0.45, wMeadow).mul(step(0.66, cRandC)).mul(float(1).sub(smoothstep(0.2, 0.5, snowEff))) : float(1);
    const finalH = select(allow.greaterThan(0.55).and(standH.greaterThan(0.018)).and(isPetal.greaterThan(0.5)), standH, float(0));
    const lx = positionGeometry.x.mul(isFlower ? float(0.11).mul(widthBoost) : isFar ? bladeW.mul(1.28) : bladeW);
    const lz = positionGeometry.z.mul(isFlower ? float(0.08) : bladeH.mul(0.38).add(0.06));
    const rx = lx.mul(cy).sub(lz.mul(sy));
    const rz = lx.mul(sy).add(lz.mul(cy));

    const worldY = isFlower
      ? gy.add(select(finalH.greaterThan(0), finalH.add(positionGeometry.y.mul(0.08)), float(-10)))
      : gy.add(select(finalH.greaterThan(0), droopY, float(-10)));
    const worldX = rootXZ.x.add(rx).add(isFlower ? windDir.x.mul(swayAmt).mul(finalH) : droopX);
    const worldZ = rootXZ.y.add(rz).add(isFlower ? windDir.y.mul(swayAmt).mul(finalH) : droopZ);
    mat.positionNode = vec3(worldX, worldY, worldZ);

    // Explicitly pass per-instance colour & wind values to fragment (hoists 7-tap fBm ground colour out of
    // fragment shader — eliminates 14 texture fetches/pixel across prepass + main on WebGPU & WebGL 2!).
    const gCol = groundColorFn(rootXZ);
    const stripe = sin(dot(rootXZ, vec2(0.75, 0.66)).mul(0.95)).mul(0.5).add(0.5);
    const lawnStripe = mix(float(0.86), float(1.15), stripe).mul(wLawn).add(float(1).sub(wLawn));
    const isDry = smoothstep(0.66, 0.92, cRandC.mul(0.6).add(bRandA.mul(0.4)));
    const tipExpr = mix(
      gCol.mul(opts.painterly !== false ? 1.38 : 1.26),
      vec3(0.56, 0.49, 0.22),
      isDry.mul(wMeadow.mul(0.75).add(wBeach.mul(0.55))).add(wSnow.mul(0.85)),
    ).mul(lawnStripe).mul(uSeason);
    // Match roots tightly to the painted ground so borders vanish seamlessly!
    const rootExpr = gCol.mul(0.88).mul(lawnStripe).mul(uSeason);
    const flowerExpr = select(
      bRandA.lessThan(0.5),
      vec3(0.96, 0.92, 0.78),
      select(bRandA.lessThan(0.82), vec3(0.95, 0.76, 0.22), vec3(0.78, 0.64, 0.92)),
    );

    const vRootCol = varying(rootExpr, 'vGrassRootCol');
    const vTipCol = varying(tipExpr, 'vGrassTipCol');
    const vGust = varying(gust, 'vGrassGust');

    // ---- Painterly Lighting & Exact Ground-Matched Root Colour ----
    // Guard pow() base >= 0.001 so t == 0 never produces NaN/black specks in WGSL exp2(p * log2(0)).
    const bladeCol = mix(vRootCol, vTipCol, pow(max(t, float(0.001)), 0.72));
    const baseAlbedo = isFlower ? varying(flowerExpr, 'vGrassFlowerCol') : bladeCol;

    // Wet darkening from rain — MeshLambertNodeMaterial handles shadows of trees/houses + sun/ambient automatically!
    const wetMul = float(1).sub(uRain.mul(0.22));
    mat.colorNode = vec4(baseAlbedo.mul(wetMul), float(1));

    // Override view normal straight UP (`(0, 1, 0)`) so `DoubleSide` back-faces NEVER flip downward into black!
    const upView = normalize((TSL as any).cameraViewMatrix.mul(vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    mat.normalNode = upView;

    // Warm sun backlight translucency + travelling wind-gust sheen + dew/rain glint + gentle sky bounce + headlights!
    const V = normalize(cameraPosition.sub(positionWorld));
    const sunUp = smoothstep(-0.05, 0.22, uSunDir.y).mul(float(1).sub(uNight));
    const backLight = pow(max(dot(V, uSunDir.negate()), float(0.0001)), 3.2).mul(t).mul(0.48);
    const sheenAmt = float(0.22).add(uDew.mul(0.16)).add(uRain.mul(0.26));
    const gustSheen = vGust.mul(pow(max(dot(normalize(uSunDir.add(V)), vec3(0, 0.92, 0.38)), float(0.0001)), 10.0)).mul(t).mul(sheenAmt);
    const skyBounce = float(0.08).mul(t.mul(0.5).add(0.5));

    // Car headlights sweeping across blades at night (zero extra scene lights or recompiles!)
    const toBlade = positionWorld.sub(uHeadPos);
    const hDist = toBlade.length();
    const hCone = smoothstep(0.55, 0.94, dot(toBlade.div(max(hDist, 0.1)), uHeadDir));
    const hFall = float(1).sub(smoothstep(2.0, 34.0, hDist));
    const headLight = baseAlbedo.mul(vec3(1.0, 0.94, 0.78)).mul(hCone.mul(hFall).mul(uHeadPower).mul(t.mul(0.65).add(0.35)));

    mat.emissiveNode = uSunCol.mul(baseAlbedo.mul(backLight.add(skyBounce)).add(vec3(gustSheen))).mul(sunUp).add(headLight);
    return mat;
  };

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  let drawCount = 0;
  let triangleCount = 0;
  let instanceCount = 0;

  const nearSpacing = budget.nearSpan / budget.nearGrid;
  const nearGeo = buildFoldedBladeGeometry(budget.nearSegs);
  const nearSlots = makeGridSlots(budget.nearGrid);
  nearGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(nearSlots, 2));
  const nearMat = makeRingMaterial(
    'stylized-grass-near',
    nearSpacing,
    budget.nearGrid,
    false,
    0,
    budget.farGrid > 0 ? budget.nearSpan * 0.48 : budget.reach,
  );
  const nearMesh = new THREE.InstancedMesh(nearGeo, nearMat, budget.nearGrid * budget.nearGrid);
  nearMesh.frustumCulled = false;
  nearMesh.castShadow = false;
  nearMesh.receiveShadow = opts.receiveShadow !== false;
  nearMesh.name = 'grass-near';
  group.add(nearMesh);
  geos.push(nearGeo); mats.push(nearMat);
  drawCount++;
  instanceCount += budget.nearGrid * budget.nearGrid;
  triangleCount += budget.nearGrid * budget.nearGrid * GRASS_BLADES_PER_CLUMP * (1 + (budget.nearSegs - 1) * 2);

  if (budget.farGrid > 0) {
    const farSpan = budget.reach * 2;
    const farSpacing = farSpan / budget.farGrid;
    const farGeo = buildFoldedBladeGeometry(1);
    farGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(budget.farGrid), 2));
    const farMat = makeRingMaterial('stylized-grass-far', farSpacing, budget.farGrid, true, budget.nearSpan * 0.42, budget.reach);
    const farMesh = new THREE.InstancedMesh(farGeo, farMat, budget.farGrid * budget.farGrid);
    farMesh.frustumCulled = false;
    farMesh.castShadow = false;
    farMesh.receiveShadow = opts.receiveShadow !== false;
    farMesh.name = 'grass-far';
    group.add(farMesh);
    geos.push(farGeo); mats.push(farMat);
    drawCount++;
    instanceCount += budget.farGrid * budget.farGrid;
    triangleCount += budget.farGrid * budget.farGrid * GRASS_BLADES_PER_CLUMP;
  }

  if (budget.maxFlowers > 0) {
    const fSide = Math.max(8, Math.floor(Math.sqrt(budget.maxFlowers)));
    const fCount = fSide * fSide;
    const fSpacing = (budget.nearSpan * 0.9) / fSide;
    const fGeo = buildFlowerHeadGeometry();
    fGeo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(makeGridSlots(fSide), 2));
    const fMat = makeRingMaterial('stylized-grass-flowers', fSpacing, fSide, false, 0, budget.nearSpan * 0.45, true);
    const fMesh = new THREE.InstancedMesh(fGeo, fMat, fCount);
    fMesh.frustumCulled = false;
    fMesh.castShadow = false;
    fMesh.receiveShadow = false;
    fMesh.name = 'grass-flowers';
    group.add(fMesh);
    geos.push(fGeo); mats.push(fMat);
    drawCount++;
    instanceCount += fCount;
    triangleCount += fCount * 2;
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
      uTime.value = env.time;
      uWind.value.set(env.windX, env.windZ);
      uRain.value = Math.max(0, Math.min(1, env.rain));
      uDew.value = Math.max(0, Math.min(1, env.dew ?? 0.15));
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
