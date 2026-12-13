/**
 * Moved: `PrintedConstruction` is WebGPU/TSL-native now (`src/webgpu/stylized/printedConstruction.ts`).
 * This path re-exports it for existing imports.
 */
export {
  PrintedConstruction,
  PRINT_CUT_FEATURE_ID,
  printCutFeature,
  createPrintWireMaterial,
  type PrintUniforms,
  type PrintedConstructionOptions,
} from '../../webgpu/stylized/printedConstruction';
