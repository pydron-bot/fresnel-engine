/**
 * Fresnel Engine — Liquids (`src/experimental/liquids/types.ts`).
 *
 * Shared configuration, material presets, tier budgets, and floating-body definitions
 * for the unified MLS-MPM solver (WebGPU compute + CPU/WebGL 2 fallback).
 */

export type LiquidMaterialId = 'water' | 'honey' | 'slime' | 'snow' | 'sand';
export type LiquidTier = 'phone' | 'low' | 'medium' | 'high' | 'ultra';
/** `lost`: the graphics chip was reset and the liquid waits. `back`: it runs again. `gone`: it will not come back. */
export type LiquidState = 'lost' | 'back' | 'gone';
export type FloaterKind = 'ball' | 'duck' | 'crate';

export interface LiquidMaterialPreset {
  readonly id: LiquidMaterialId;
  /** Uniform shader enum (`0=water, 1=honey, 2=slime, 3=snow, 4=sand`). */
  readonly kind: 0 | 1 | 2 | 3 | 4;
  readonly label: string;
  readonly hint: string;
  /** Bulk stiffness (dimensionless normalized MLS-MPM units). */
  readonly stiffness: number;
  /** Tait EOS exponent for fluids (`water`/`honey`) or Young's shear proxy. */
  readonly gamma: number;
  /** Shear modulus (`0` for pure liquids; positive for slime/snow/sand). */
  readonly mu: number;
  /** Velocity/affine damping / viscosity (`0..1`, applied per substep). */
  readonly viscosity: number;
  /** Cohesion pull toward grid density gradient (slime/wet snow). */
  readonly cohesion: number;
  /** Basin wall slip friction (`0` = smooth free-slip, `1` = sticky/high friction). */
  readonly wallFriction: number;
  /** Rest density multiplier for floating-object buoyancy (`1.0` = water). */
  readonly density: number;
  /** Snow singular-value clamp `[thetaC, thetaS]` or unused. */
  readonly thetaC: number;
  readonly thetaS: number;
  /** Drucker-Prager sand friction angle coefficient `alpha` (`sin(phi)`-like). */
  readonly frictionAngle: number;
  /** Beer-Lambert RGB absorption coefficients (higher = darker/richer per metre). */
  readonly absorption: readonly [number, number, number];
  /** Base diffuse/scatter RGB tint (linear). */
  readonly scatterColor: readonly [number, number, number];
  /** Surface Fresnel F0 (`0` for matte snow/sand; `0.02` water; `0.04` honey). */
  readonly f0: number;
  /** Specular roughness (`0..1`). */
  readonly roughness: number;
  /** `0..1` amount of clear background refraction (`0` = opaque/matte snow & sand). */
  readonly refract: number;
  /** `0..1` translucent subsurface backlight glow (honey/slime). */
  readonly glow: number;
  /** `0..1` micro-grain/sparkle strength (snow/sand). */
  readonly grain: number;
  /** `0..1` foam crest strength (water only). */
  readonly foam: number;
}

/** Five materials driven by ONE unified MLS-MPM solver (zero shader recompiles when switching!). */
export const LIQUID_MATERIALS: Record<LiquidMaterialId, LiquidMaterialPreset> = {
  water: {
    id: 'water',
    kind: 0,
    label: 'Water',
    hint: 'Clear blue-green aquarium, smooth sheet to the glass, crashing dam wave & spray.',
    stiffness: 112,
    gamma: 4,
    mu: 0,
    viscosity: 0.006,
    cohesion: 0,
    wallFriction: 0.004,
    density: 1.0,
    thetaC: 0.9,
    thetaS: 1.1,
    frictionAngle: 0,
    absorption: [2.15, 0.36, 0.16],
    scatterColor: [0.025, 0.42, 0.58],
    f0: 0.025,
    roughness: 0.03,
    refract: 1.0,
    glow: 0.08,
    grain: 0,
    foam: 0.85,
  },
  honey: {
    id: 'honey',
    kind: 1,
    label: 'Honey',
    hint: 'Coiling golden ribbons pouring from above with warm glow.',
    stiffness: 52,
    gamma: 3,
    mu: 1.4,
    viscosity: 0.76,
    cohesion: 0.52,
    wallFriction: 0.68,
    density: 1.42,
    thetaC: 0.9,
    thetaS: 1.1,
    frictionAngle: 0,
    absorption: [0.42, 2.35, 10.5],
    scatterColor: [0.98, 0.44, 0.02],
    f0: 0.045,
    roughness: 0.07,
    refract: 0.88,
    glow: 0.85,
    grain: 0,
    foam: 0,
  },
  slime: {
    id: 'slime',
    kind: 2,
    label: 'Slime',
    hint: 'Cloudy viscoelastic gel that wobbles and rebounds after impact.',
    stiffness: 52,
    gamma: 3,
    mu: 26,
    viscosity: 0.14,
    cohesion: 0.55,
    wallFriction: 0.32,
    density: 1.12,
    thetaC: 0.8,
    thetaS: 1.25,
    frictionAngle: 0,
    absorption: [2.6, 0.55, 3.4],
    scatterColor: [0.24, 0.86, 0.22],
    f0: 0.04,
    roughness: 0.14,
    refract: 0.36,
    glow: 0.68,
    grain: 0,
    foam: 0,
  },
  snow: {
    id: 'snow',
    kind: 3,
    label: 'Snow',
    hint: 'Drops as a packed snowball and fractures cleanly on impact.',
    stiffness: 60,
    gamma: 3,
    mu: 42,
    viscosity: 0.20,
    cohesion: 0.34,
    wallFriction: 0.78,
    density: 0.45,
    thetaC: 0.98,
    thetaS: 1.005,
    frictionAngle: 0,
    absorption: [4.5, 4.2, 3.6],
    scatterColor: [0.90, 0.94, 0.98],
    f0: 0.0,
    roughness: 0.92,
    refract: 0,
    glow: 0.18,
    grain: 0.72,
    foam: 0,
  },
  sand: {
    id: 'sand',
    kind: 4,
    label: 'Sand',
    hint: 'Runs from the funnel into a matte angle-of-repose cone.',
    stiffness: 68,
    gamma: 3,
    mu: 92,
    viscosity: 0.52,
    cohesion: 0,
    wallFriction: 0.98,
    density: 1.65,
    thetaC: 0.95,
    thetaS: 1.0,
    frictionAngle: 0.72,
    absorption: [5.5, 6.2, 8.0],
    scatterColor: [0.82, 0.65, 0.38],
    f0: 0.0,
    roughness: 0.96,
    refract: 0,
    glow: 0.04,
    grain: 1.0,
    foam: 0,
  },
};

export const LIQUID_MATERIAL_ORDER: readonly LiquidMaterialId[] = ['water', 'honey', 'slime', 'snow', 'sand'];

export interface LiquidTierBudget {
  readonly tier: LiquidTier;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly gpuParticles: number;
  readonly cpuParticles: number;
  readonly substeps: number;
  /** Render resolution scale for screen-space fluid depth/thickness (`0.5`..`1.0`). */
  readonly surfaceScale: number;
  /** Number of bilateral depth smoothing iterations (`1` on phone, `2` on desktop). */
  readonly smoothPasses: number;
  readonly smoothRadius: number;
  /** GPU budget target (ms) at 1080p on Quadro P1000. */
  readonly gpuBudgetMs: number;
}

/** Exact per-tier particle/grid budgets (High >= 60k, Ultra >= 150k, Phone 12k–20k). */
export const LIQUID_TIER_BUDGETS: Record<LiquidTier, LiquidTierBudget> = {
  phone:  { tier: 'phone',  nx: 40, ny: 24, nz: 25, gpuParticles: 16_384,  cpuParticles: 2_000, substeps: 1, surfaceScale: 0.45, smoothPasses: 1, smoothRadius: 5, gpuBudgetMs: 6.0 },
  low:    { tier: 'low',    nx: 36, ny: 22, nz: 22, gpuParticles: 12_288,  cpuParticles: 2_000, substeps: 1, surfaceScale: 0.45, smoothPasses: 1, smoothRadius: 4, gpuBudgetMs: 6.0 },
  medium: { tier: 'medium', nx: 52, ny: 30, nz: 32, gpuParticles: 32_768,  cpuParticles: 2_600, substeps: 1, surfaceScale: 0.50, smoothPasses: 1, smoothRadius: 5, gpuBudgetMs: 6.0 },
  high:   { tier: 'high',   nx: 56, ny: 34, nz: 34, gpuParticles: 65_536,  cpuParticles: 3_000, substeps: 1, surfaceScale: 0.42, smoothPasses: 1, smoothRadius: 6, gpuBudgetMs: 5.0 },
  ultra:  { tier: 'ultra',  nx: 72, ny: 42, nz: 44, gpuParticles: 163_840, cpuParticles: 3_400, substeps: 1, surfaceScale: 0.38, smoothPasses: 1, smoothRadius: 6, gpuBudgetMs: 10.0 },
};

/** Fixed physical glass basin interior dimensions (metres, Y-up, floor at `y = 0`). */
export const BASIN_DIMS = {
  halfW: 0.80, // total width 1.60 m
  height: 0.95,
  halfD: 0.50, // total depth 1.00 m
} as const;

export interface FloaterBody {
  id: number;
  kind: FloaterKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  radius: number;
  /** Effective density vs water (`< 1` floats, `> 1` sinks). */
  density: number;
  mass: number;
  color: [number, number, number];
}

export interface FloaterSpec {
  readonly radius: number;
  readonly density: number;
  readonly mass: number;
  readonly color: readonly [number, number, number];
}

export const FLOATER_SPECS: Record<FloaterKind, FloaterSpec> = {
  ball:  { radius: 0.125, density: 1.35, mass: 1.15, color: [0.92, 0.24, 0.16] }, // Heavy crimson ball -> splashes crown & sinks!
  duck:  { radius: 0.115, density: 0.36, mass: 0.24, color: [0.99, 0.82, 0.08] }, // Buoyant rubber duck -> bobs upright on surface!
  crate: { radius: 0.135, density: 0.62, mass: 0.68, color: [0.68, 0.45, 0.23] }, // Timber crate -> floats half-submerged!
};

export interface LiquidStats {
  backend: 'webgpu' | 'webgl2-cpu';
  tier: LiquidTier;
  material: LiquidMaterialId;
  particles: number;
  grid: [number, number, number];
  substeps: number;
  /** False until there are measured times: many devices do not let a page time their graphics chip. */
  timed: boolean;
  /** One tick of the liquid (ms). */
  simMs: number;
  surfaceMs: number;
  compositeMs: number;
  totalGpuMs: number;
  /** Pipelines made since the start: 0, or a change of material made the picture wait. */
  pipelinesCreatedOnSwitch: number;
  floaters: number;
  tiltDeg: [number, number];
  /** 1 when the liquid keeps its pace, less on a device that cannot follow. */
  timeScale: number;
  /** Pictures drawn. */
  frames: number;
}
