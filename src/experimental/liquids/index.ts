/**
 * Fresnel Engine — Liquids (`src/experimental/liquids`).
 *
 * Unified MLS-MPM solver for water, honey, slime, snow, and sand:
 *   - WebGPU compute (`WebGpuLiquids`): 12k–164k particles, bilateral screen-space surface,
 *     refraction, Beer-Lambert absorption, caustics, foam, floating/sinking bodies, 0 play-compiles.
 *   - WebGL 2 CPU fallback (`WebGlLiquids` / `CpuLiquidSolver`): 2k–3.4k particles, honest badge.
 */
export * from './types';
export { CpuLiquidSolver } from './cpuSolver';
export { WebGpuLiquids } from './gpuLiquids';
export { WebGlLiquids } from './webglLiquids';
export type { LiquidInset } from './view';
