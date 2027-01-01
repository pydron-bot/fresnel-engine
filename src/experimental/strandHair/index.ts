/**
 * Real Strand Hair v2 (`src/experimental/strandHair/`).
 * ~220 elastic-rod guide hairs × 16 pieces (120 Hz fixed substeps, sleeps at rest at zero cost)
 * driving 10,000 (High) / 20,000 (Ultra) / <= 2,800 (Phone) camera-facing vertex-shader ribbons,
 * dual-melanin Beer-Lambert pigment, dual-lobe satin shine (extending `FurLightingModel`), and
 * soft 16 px screen-space depth self-shadowing (High/Ultra).
 */
export * from './types';
export * from './sim';
export * from './hairLight';
export * from './builder';
