/** How the feature page sets its volume up (`scripts/fire-volume-counts.mjs` counts what that takes). */
export const FIRE_VOLUME_PAGE = {
  voxelSize: 0.12,
  brickSize: 8,
  maxVoxels: 256_000,
  maxVolumetricFires: 2,
  raySteps: 40,
  halfResolution: true,
} as const;
