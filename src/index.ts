export { EngineLoop, type EngineLoopOptions } from './core/loop';
export {
  QUALITY_PROFILES,
  detectDevice,
  computeSafePixelRatio,
  bindViewportResize,
  type QualityTier,
  type QualityProfile,
  type DeviceInfo,
} from './core/quality';
export { EnergyBloomPass, type EnergyBloomOptions } from './render/webgl/EnergyBloomPass';
export { AGX_GLSL } from './render/webgl/agxGlsl';
export {
  HEX_TILING_GLSL,
  SPECULAR_AA_GLSL,
  METAMATERIAL_CAR_GLSL,
  RETROREFLECT_GLSL,
  WET_PUDDLE_GLSL,
  SILHOUETTE_RIM_GLSL,
} from './render/webgl/surfaceGlsl';
export { bakeProceduralSkyIbl, type SkyIblPalette } from './render/webgl/skyIbl';
export {
  probeWebGpuLimits,
  holdShadows,
  disposeGpuDeferred,
  guardLensflareForRenderTarget,
  type WebGpuLimitsReport,
} from './render/webgpu/bootstrap';
