/**
 * Fresnel Engine — Stylized Kit (`fresnel-engine/stylized`).
 *
 * Banded cel/rim shaders, welded outlines, planar reflections, dynamic flash lights,
 * VHS/CRT broadcast post-processing, printed construction effects, and formant voice synthesis.
 */

export {
  PrintedConstruction,
  printCutFeature,
  createPrintWireMaterial,
  PRINT_CUT_FEATURE_ID,
  type PrintUniforms,
  type PrintedConstructionOptions,
} from '../../webgpu/stylized/printedConstruction';
export {
  DynamicFlashLights,
  FLASH_SLOTS,
  FLASH_FEATURE_ID,
  type FlashFlicker,
  type FlashUniformBlock,
} from '../../webgpu/stylized/flashLights';
export {
  createStylizedRimController,
  applyBandedRimShader,
  BandedLambertLightingModel,
  BANDED_RIM_FEATURE_ID,
  setStylizedOutlineSize,
  computeWeldedOutlineNormals,
  outlineGeometryView,
  stylizedOutlineMaterial,
  addStylizedOutline,
  createReflectionPlane,
  addPlanarReflection,
  type StylizedRimController,
  type ReflectionPlane,
} from '../../webgpu/stylized/stylizedShaders';
export {
  BroadcastPost,
  BroadcastNode,
  BROADCAST_BLOOM_LEVELS,
  NEUTRAL_BROADCAST_GRADE,
  type BroadcastGrade,
  type BroadcastNodeOptions,
  type BroadcastUniforms,
  type BroadcastEffectContext,
} from '../../webgpu/stylized/broadcastPost';
export {
  FormantVoice,
  DEFAULT_VOICE_PROFILE,
  type VocalKind,
  type VoiceProfile,
} from '../../audio/formantVoice';
