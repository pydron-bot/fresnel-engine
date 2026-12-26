import {
  FIRE_VOLUME_DEFAULT_BUDGET,
  fireRainResponse,
  selectVolumetricFires,
  type VolumetricFireCandidate,
} from 'fresnel-engine/experimental';

/** Pick the nearest burning fires for the shared sparse voxel budget with hysteresis. */
export function fireVolumeBudget() {
  const fires: VolumetricFireCandidate[] = [
    { handle: 0, x: 0, y: 0, z: 4, intensity: 1, wasVolumetric: false },
    { handle: 1, x: 0, y: 0, z: 12, intensity: 1, wasVolumetric: true },
    { handle: 2, x: 0, y: 0, z: 13.5, intensity: 0.9, wasVolumetric: false },
    { handle: 3, x: 0, y: 0, z: 28, intensity: 0.8, wasVolumetric: false },
  ];
  const volumetric = [...selectVolumetricFires(fires, [0, 2, 0], 2, 2.5)];
  const dry = fireRainResponse(0);
  const storm = fireRainResponse(0.9);
  return {
    budget: FIRE_VOLUME_DEFAULT_BUDGET.maxVoxels,
    volumetric,
    fallbackCount: fires.length - volumetric.length,
    rainFlameDrop: Number((dry.flameMul - storm.flameMul).toFixed(2)),
    rainSteamBlend: Number(storm.steamBlend.toFixed(2)),
  };
}
