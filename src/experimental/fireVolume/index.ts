/**
 * Fresnel Engine — experimental WebGPU volumetric fire, smoke, and explosions (`fresnel-engine/experimental`).
 *
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
export {
  FireVolume,
  FIRE_VOLUME_DEFAULT_BUDGET,
  fireRainResponse,
  fireVoxelScale,
  selectVolumetricFires,
  type FireVolumeExplosionOptions,
  type FireVolumeFireOptions,
  type FireVolumeLayer,
  type FireVolumeOptions,
  type FireVolumeStats,
  type FireVolumeTimeMode,
  type VolumetricFireCandidate,
} from './fireVolume';
