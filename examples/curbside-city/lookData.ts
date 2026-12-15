/**
 * `examples/curbside-city/lookData.ts` — 1:1 inventory of original Curbside's neon trim,
 * shopfront sign palettes, district neon odds, Low Key / Northridge roof signs, and CSS look
 * overlays, plus a structured comparison against what Fresnel's Curbside draws today.
 *
 * Source (read-only): `github.com/pydron-bot/curbside` (`src/world/districts.ts`,
 * `src/world/buildingPlans.ts`, `src/world/cityMesh.ts`, `src/world/lowKey.ts`,
 * `src/render/island/islandBuildings.ts`, `src/render/look.css`).
 */

export type CurbsideDistrictKey = 'downtown' | 'oldtown' | 'arts' | 'industrial' | 'residential';

/** Shopfront awning & neon probabilities per district (`src/world/districts.ts`). */
export const DISTRICT_SHOP_NEON: Readonly<Record<CurbsideDistrictKey, { readonly shops: number; readonly neon: number }>> = {
  downtown: { shops: 0.55, neon: 0.25 },
  oldtown: { shops: 0.75, neon: 0.2 },
  arts: { shops: 0.85, neon: 0.7 },
  industrial: { shops: 0.1, neon: 0 },
  residential: { shops: 0.18, neon: 0.1 },
};

/** Shopfront awning-edge neon tube palette (`src/world/buildingPlans.ts` `NEON_COLOURS`). */
export const SHOP_NEON_COLOURS: readonly string[] = [
  '#ff2d95', // hot neon pink
  '#22e4ff', // electric cyan
  '#b14bff', // violet
  '#ffd21f', // warm gold
  '#ff5a1f', // tangerine
  '#3dff8b', // mint green
];

/** Rooftop edge / sign / corner neon odds & palettes per district (`src/world/buildingPlans.ts` `ROOF_NEON`). */
export interface RoofNeonSpec {
  readonly edges: number;
  readonly sign: number;
  readonly corners: number;
  readonly colours: readonly string[];
}

export const ROOF_NEON_BY_DISTRICT: Readonly<Record<CurbsideDistrictKey, RoofNeonSpec>> = {
  arts: {
    edges: 0.55,
    sign: 0.45,
    corners: 0.4,
    colours: ['#ff2d95', '#22e4ff', '#b14bff', '#ff2d95', '#22e4ff', '#ffd21f', '#3dff8b'],
  },
  downtown: {
    edges: 0.32,
    sign: 0.35,
    corners: 0.3,
    colours: ['#22e4ff', '#b14bff', '#ff2d95', '#22e4ff', '#5a7bff'],
  },
  oldtown: {
    edges: 0.12,
    sign: 0.5,
    corners: 0.1,
    colours: ['#ff2d95', '#ffd21f', '#ff5a1f', '#22e4ff'],
  },
  residential: {
    edges: 0.04,
    sign: 0.3,
    corners: 0,
    colours: ['#ff2d95', '#22e4ff'],
  },
  industrial: {
    edges: 0.05,
    sign: 0.4,
    corners: 0,
    colours: ['#ff5a1f', '#ffd21f', '#22e4ff'],
  },
};

/** Share of rooftop signs that are painted billboards vs neon (`src/world/buildingPlans.ts` `PAINTED_SIGNS`). */
export const PAINTED_SIGN_ODDS: Readonly<Record<CurbsideDistrictKey, number>> = {
  downtown: 0.8,
  oldtown: 0.45,
  residential: 0.4,
  industrial: 0.35,
  arts: 0.25,
};

/** Exact geometry, glow & animation constants (`src/world/buildingPlans.ts` & `cityMesh.ts`). */
export const NEON_GEOMETRY_CONSTANTS = {
  awningHeight: 2.8,
  awningDepth: 1.1,
  signReach: 2.0,
  shopTubeThickness: 0.08,
  shopTubeGlow: 2.2,
  shopSidewalkHaloDepth: 4.2,
  shopSidewalkHaloY: 0.04,
  shopSidewalkHaloTint: 0.55,
  roofTubeThickness: 0.2,
  roofTubeGlow: 0.8,
  roofHaloPiece: 7,
  roofHaloTint: 0.2,
  cornerGroundHaloSize: 3.2,
  cornerGroundHaloY: 0.05,
  cornerGroundHaloTint: 0.25,
  roofSignHeight: 1.5,
  billboardHeight: 2.4,
  signLeanRad: 0.95,
  roofSignGlow: 0.7,
  roofSignHaloTint: 0.28,
  flickerOdds: 0.18,
  artsChaseOdds: 0.3,
} as const;

export const NEON_ANIM_MODES = {
  steady: 0,
  cycle: 1,
  chase: 2,
  sweep: 3,
  water: 4,
} as const;

/** Low Key / Northridge named roof sign neon palette (`src/world/lowKey.ts` & `islandBuildings.ts`). */
export const ISLAND_SIGN_NEON_PALETTE: readonly string[] = [
  '#ff5a7a', '#3fe0ff', '#ffd23f', '#ffb03f', '#8cf0ff', '#5dff9a', '#ff7b3f',
  '#ff4fd8', '#b6ff4f', '#ffe9a8', '#4fa8ff', '#ff9ad5', '#ff3b3b', '#c77dff',
  '#ff8a5c', '#7dffcf', '#ff4a5a', '#ffd98a', '#ff6a4f',
];

/** Optional CSS overlays from original `src/render/look.css`. */
export const CURBSIDE_LOOK_CSS = {
  vignette: 'radial-gradient(ellipse 72% 78% at 50% 50%, transparent 58%, rgba(6, 8, 18, 0.34) 100%)',
  neonFilter: [
    'radial-gradient(ellipse 90% 60% at 50% 115%, rgb(255 46 136 / 0.2), transparent 62%)',
    'radial-gradient(ellipse 90% 55% at 50% -15%, rgb(46 230 255 / 0.13), transparent 60%)',
    'radial-gradient(ellipse 70% 80% at 50% 50%, transparent 55%, rgb(40 8 60 / 0.28) 100%)',
  ].join(', '),
  neonScanlines: 'repeating-linear-gradient(0deg, rgb(255 255 255 / 0.03) 0 1px, rgb(0 0 0 / 0.05) 1px 2px, transparent 2px 3px)',
} as const;

/**
 * Side-by-side comparison of what Fresnel's Curbside draws today (`6.7.0`) vs. original Curbside.
 */
export const FRESNEL_VS_ORIGINAL_LOOK_DIFF = [
  {
    feature: 'Tone mapping & colour grade',
    fresnelToday: 'Stock Three.js AgX (`exposure = 1.08 * sky.exposure`); no dark/bright saturation split, violet shadows, rose highlights, or pink mids.',
    originalCurbside: 'Custom `_cbAgx` + 6-uniform Curbside grade (`darkSat 0.9`, `brightSat 1.24*1.06`, `contrast * 1.08`, violet shadow tint, rose highlight tint, pink mids).',
    replacement: 'src/webgpu/grade/agxGrade.ts (`agxGradeNode`, `createAgxGradeUniforms`)',
  },
  {
    feature: 'Energy bloom & day→night ramp',
    fresnelToday: 'Static `bloomStrength: 0.46` across day and night; no 2.9 → 0.82 threshold ramp.',
    originalCurbside: '6-mip 13-tap Karis-weighted `EnergyBloomPass` (`maxLuma=64`, `knee=0.45`, `radius=1.15`) with `threshold = 2.9 → 0.82` and `strength = (0.28 + 0.34*night)*bloom`.',
    replacement: 'src/webgpu/grade/curbsideBloom.ts (`CurbsideEnergyBloom`, `curbsideBloomForNight`)',
  },
  {
    feature: 'Wet-road neon reflections',
    fresnelToday: '2-colour sinusoidal puddle tint in `cityShading.ts` (`[0.08,0.28,0.45]` / `[0.38,0.1,0.36]`), unrelated to actual signs.',
    originalCurbside: 'Mirror-projected `GLOW.beam` streaks from every shopfront/rooftop/signal neon source, masked to roads (`neonReflect.ts`).',
    replacement: 'src/webgpu/grade/neonReflect.ts (`NeonReflectRenderer`, `packNeonSources`, `glintOf`)',
  },
  {
    feature: 'Building & shop neon trims',
    fresnelToday: '5-colour `NEON_TRIM_COLORS` (`0x38e8ff`, `0xff4fd8`, `0xffaa2b`, `0x3ef0a0`, `0x8b5cf6`), full-perimeter roof trim & vertical blade signs on arts/downtown/civic only.',
    originalCurbside: 'Per-district `ROOF_NEON` odds/palettes, street-facing roof/corner/awning tubes, leaning roof signs, flicker/chase/cycle/sweep animations, and additive sidewalk/roof halos.',
    replacement: 'examples/curbside-city/lookData.ts (`ROOF_NEON_BY_DISTRICT`, `SHOP_NEON_COLOURS`, `NEON_GEOMETRY_CONSTANTS`)',
  },
] as const;
