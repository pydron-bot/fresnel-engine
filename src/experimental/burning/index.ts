/**
 * Experimental scale-free burning sheets & folded flame skin (`src/experimental/burning`).
 * Zero bytes downloaded in games that don't import this module.
 */
export { BurnField, HEAT_RANGE, DIST_RANGE, PLUME_BLOCK, type BurnLightBlock, type BurnSmokeSpot } from './burnField';
export { BurnSheet, type DetachedBurnPiece } from './burnSheet';
export { BurningSheet, type BurningSheetOptions, type BurningSheetStats } from './burningSheet';
export { createBurnSheetMaterial, createFlipbookFlameMaterial, createScrapMaterial, createSmokeRibbonMaterial } from './burnMaterial';
export { BURN_PRESETS, BURN_SIZES, type BurnPreset, type BurnPresetId, type BurnSize, type BurnSizeId } from './presets';
